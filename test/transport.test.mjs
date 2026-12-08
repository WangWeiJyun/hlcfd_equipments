import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { FEMApp, demoRoles, memoryEnvironment } from '../scripts/model.mjs';

const digest = content => createHash('md5').update(content).digest('base64');
// 與 Client.html 的 unpackRows 相同的還原方式。
const unpack = value => value && Array.isArray(value.$columns) ? value.$rows.map(row => Object.fromEntries(value.$columns.map((key, index) => [key, row[index]]))) : value;

test('傳輸格式：同欄位的列以欄名＋值陣列傳送，前端已有相同內容的項目不再傳送，還原後與原資料相同', () => {
  const { act } = memoryEnvironment({ seed: true, now: () => '2026-11-28T06:30:00.000Z' });
  const board = act('dashboard', {}, demoRoles.ADMIN);
  const first = JSON.parse(FEMApp.transport({ ok: true, value: board }, 'dashboard', {}, digest));
  assert.equal(first.boardValue, true);
  assert.equal(first.value, undefined);
  assert.deepEqual(Object.keys(first.board.hashes), Object.keys(board));
  assert.ok(Array.isArray(first.board.parts.groups.$columns));
  const restored = Object.fromEntries(Object.entries(first.board.parts).map(([key, value]) => [key, unpack(value)]));
  assert.deepEqual(JSON.parse(JSON.stringify(restored)), JSON.parse(JSON.stringify(board)));

  const reply = {};
  const value = act('saveCatalog', { table: 'Groups', id: 'group-rope', name: '模擬主繩', measure: '條', active: true }, demoRoles.ADMIN, reply);
  const second = JSON.parse(FEMApp.transport({ ok: true, value, board: reply.board }, 'saveCatalog', first.board.hashes, digest));
  assert.equal(second.value.name, '模擬主繩');
  assert.ok(second.board.parts.groups);
  assert.equal(second.board.parts.units, undefined);
  assert.equal(second.board.hashes.units, first.board.hashes.units);
  assert.notEqual(second.board.hashes.groups, first.board.hashes.groups);

  // 欄位不一致或含 undefined 的陣列維持原樣，錯誤回應不含畫面資料。
  const mixed = [{ id: 'a', note: 'x' }, { id: 'b' }];
  const third = JSON.parse(FEMApp.transport({ ok: true, value: { list: mixed, empty: [] } }, 'dashboard', {}, digest));
  assert.deepEqual(third.board.parts.list, mixed);
  assert.deepEqual(JSON.parse(FEMApp.transport({ ok: false, error: '無權' }, 'saveCatalog', {}, digest)), { ok: false, error: '無權' });
});

test('異動只複製用到的資料表：未用到的表沿用讀取時的陣列，讀取的原資料不被改動', () => {
  const { runtime } = memoryEnvironment({ seed: true, now: () => '2026-11-28T06:30:00.000Z' });
  let snapshot;
  let written;
  const spy = { ...runtime,
    read: options => (snapshot = runtime.read(options)),
    write: (before, after) => { written = { before, after }; runtime.write(before, after); } };
  const original = JSON.stringify(runtime.read());
  const group = runtime.read().Groups[0];
  const reply = {};
  FEMApp.dispatch(spy, demoRoles.ADMIN, 'saveCatalogBatch', { entries: [{ table: 'Groups', id: group.id, name: group.name, tags: [], note: '改備註', active: true, measure: group.measure }] }, reply);
  assert.equal(written.before, snapshot);
  assert.equal(JSON.stringify(snapshot), original, '讀取的原資料不可被異動改到');
  assert.equal(written.after.Units, snapshot.Units, '未用到的表沿用同一個陣列');
  assert.equal(written.after.Recommendations, snapshot.Recommendations);
  assert.equal(written.after.Allocations, snapshot.Allocations);
  assert.notEqual(written.after.Groups, snapshot.Groups);
  assert.equal(written.after.Groups.find(entry => entry.id === group.id).note, '改備註');
  assert.equal(reply.board.groups.find(entry => entry.id === group.id).note, '改備註');
  assert.equal(runtime.read().Groups.find(entry => entry.id === group.id).note, '改備註');
});
