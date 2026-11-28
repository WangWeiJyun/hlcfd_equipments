import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { randomUUID } from 'node:crypto';
import { demoRoles } from '../scripts/model.mjs';

function googleFixture() {
  const properties = { ENVIRONMENT: 'DEV', SPREADSHEET_ID: 'simulated-sheet-id', ATTACHMENT_FOLDER_ID: 'simulated-folder-id',
    BOOTSTRAP_ADMIN_EMAIL: demoRoles.ADMIN, SEED_DEMO: 'true' };
  let email = demoRoles.ADMIN;
  let locked = false;
  let batches = 0;
  let bound = '';
  const sheets = new Map([['Sheet1', { properties: { sheetId: 0, title: 'Sheet1' }, entries: [] }]]);
  const iter = items => {
    const values = items.values();
    let next = values.next();
    return { hasNext: () => !next.done, next: () => { const value = next.value; next = values.next(); return value; } };
  };
  function values(range, request) {
    const title = /^'([^']+)'/.exec(range)?.[1].replaceAll("''", "'");
    const items = sheets.get(title).entries;
    const unformatted = request?.valueRenderOption === 'UNFORMATTED_VALUE';
    return { values: unformatted ? items : items.map(row => row.map(value => typeof value === 'number' ? String(value) : value)) };
  }
  const context = {
    console: { error: () => {} },
    PropertiesService: { getScriptProperties: () => ({
      getProperties: () => ({ ...properties }), setProperty: (name, value) => { properties[name] = value; }
    }) },
    Session: { getActiveUser: () => ({ getEmail: () => email }), getEffectiveUser: () => ({ getEmail: () => demoRoles.ADMIN }) },
    ScriptApp: { getScriptId: () => 'simulated-script-id' },
    LockService: { getScriptLock: () => ({
      tryLock: () => { assert.equal(locked, false); locked = true; return true; },
      releaseLock: () => { assert.equal(locked, true); locked = false; }
    }) },
    DriveApp: { getFolderById: () => ({
      getFilesByName: () => iter(bound ? [{ getBlob: () => ({ getDataAsString: () => bound }) }] : []),
      getFiles: () => iter([]),
      getFolders: () => iter([]),
      createFile: (_name, content) => { bound = content; }
    }) },
    Utilities: { getUuid: randomUUID },
    Sheets: { Spreadsheets: {
      get: () => ({ sheets: [...sheets.values()] }),
      Values: { get: (_id, range, request) => values(range, request),
        batchGet: (_id, request) => ({ valueRanges: request.ranges.map(range => values(range, request)) }) },
      batchUpdate: ({ requests }) => {
        assert.equal(locked, true);
        batches++;
        for (const request of requests) {
          if (request.addSheet) {
            const { properties } = request.addSheet;
            sheets.set(properties.title, { properties, entries: [] });
          } else if (request.appendDimension) {
            const { sheetId, length } = request.appendDimension;
            const sheet = [...sheets.values()].find(entry => entry.properties.sheetId === sheetId);
            sheet.properties.gridProperties.rowCount += length;
          } else {
            const { start, range, rows } = request.updateCells;
            const { sheetId } = start || range;
            const sheet = [...sheets.values()].find(entry => entry.properties.sheetId === sheetId);
            const rowIndex = start?.rowIndex ?? range.startRowIndex;
            const end = range?.endRowIndex ?? rowIndex + rows.length;
            const entries = rows.map(row => row.values.map(cell => {
              const value = cell.userEnteredValue;
              assert.ok(value?.formulaValue === undefined);
              return value?.boolValue ?? value?.numberValue ?? value?.stringValue ?? '';
            }));
            sheet.entries.splice(rowIndex, end - rowIndex, ...entries);
          }
        }
      }
    } }
  };
  // Deliberately load the Apps Script files in a different order from clasp.
  const code = ['Code.js', 'Application.js', 'Domain.js'].map(file => readFileSync(new URL('../apps-script/' + file, import.meta.url), 'utf8')).join('\n');
  const { initializeEnvironment, api } = runInNewContext(code + '\n({ initializeEnvironment, api })', context);
  return { initializeEnvironment, api, sheets, properties, setEmail: value => { email = value; }, countBatches: () => batches };
}

test('Apps Script 介接初始化、環境綁定、Sheets 類型、異動批次及實際入口角色檢查', () => {
  const { api, initializeEnvironment, sheets, properties, setEmail, countBatches } = googleFixture();
  assert.match(api('dashboard').error, /尚未初始化/);
  assert.match(initializeEnvironment(), /已完成 DEV/);
  assert.equal(countBatches(), 1);
  assert.match(initializeEnvironment(), /已完成 DEV/);
  assert.equal(countBatches(), 1);
  assert.equal(api('dashboard').value.user.role, 'ADMIN');
  setEmail(demoRoles.INSTRUCTOR);
  const before = countBatches();
  assert.equal(api('saveRecommendation', { unitId: 'unit-east', groupId: 'group-rope', quantity: 2 }).ok, true);
  assert.equal(countBatches(), before + 1);
  assert.equal(sheets.get('Recommendations').entries[1][3], 2);
  assert.equal(sheets.get('Audit').entries.at(-1)[1], 'SAVE_RECOMMENDATION');
  setEmail(demoRoles.UNIT);
  assert.equal(api('saveDemand', { year: 2026, groupId: 'group-rope', quantity: 1, note: '=模擬' }).ok, true);
  assert.equal(sheets.get('Demands').entries[1][7], '=模擬');
  assert.equal(sheets.get('Equipment').entries[1][6], true);
  assert.match(api('saveCatalog', { table: 'Groups' }).error, /無權/);
  setEmail('');
  assert.match(api('dashboard').error, /無法辨識/);
  setEmail(demoRoles.ADMIN);
  properties.ENVIRONMENT = 'PROD';
  properties.SEED_DEMO = 'false';
  assert.match(api('dashboard').error, /資源已綁定/);
});

test('指定管理員才可初始化，DEV 建議量可重跑且保留教官團修改', () => {
  const { api, initializeEnvironment, sheets, properties, setEmail, countBatches } = googleFixture();
  properties.BOOTSTRAP_ADMIN_EMAIL = 'chosen@example.invalid';
  assert.throws(initializeEnvironment, /請由設定的初始管理員初始化/);
  setEmail(properties.BOOTSTRAP_ADMIN_EMAIL);
  assert.throws(initializeEnvironment, /僅執行帳號本人可初始化/);
  assert.equal(countBatches(), 0);
  assert.equal(sheets.size, 1);
  assert.equal(properties.FEM_BINDING, undefined);

  properties.BOOTSTRAP_ADMIN_EMAIL = demoRoles.ADMIN;
  setEmail(demoRoles.ADMIN);
  initializeEnvironment();
  const recommendations = () => Object.fromEntries(api('dashboard').value.recommendations.map(entry => [entry.groupId, entry.quantity]));
  assert.deepEqual(recommendations(), { 'group-rope': 2, 'group-carabiner': 6, 'group-pulley': 1 });
  setEmail(demoRoles.INSTRUCTOR);
  assert.equal(api('saveRecommendation', { unitId: 'unit-east', groupId: 'group-rope', quantity: 4 }).ok, true);
  setEmail(demoRoles.ADMIN);
  initializeEnvironment();
  assert.equal(recommendations()['group-rope'], 4);
});

test('空白 DEV 搬遷目標僅初始化管理員', () => {
  const { initializeEnvironment, api, properties } = googleFixture();
  properties.SEED_DEMO = 'false';
  initializeEnvironment();
  const { value } = api('dashboard');
  assert.equal(value.users.length, 1);
  assert.equal(value.recommendations.length, 0);
  assert.equal(value.equipment.length, 0);
});
