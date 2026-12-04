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
  let reads = 0;
  let lastRequests = [];
  let lastRanges = [];
  const cache = new Map();
  const sheets = new Map([['Sheet1', { properties: { sheetId: 0, title: 'Sheet1' }, entries: [] }]]);
  const iter = items => {
    const values = items.values();
    let next = values.next();
    return { hasNext: () => !next.done, next: () => { const value = next.value; next = values.next(); return value; } };
  };
  function values(range, request) {
    const title = /^'([^']+)'/.exec(range)?.[1].replaceAll("''", "'");
    const sheet = sheets.get(title);
    if (!sheet) throw new Error('Unable to parse range: ' + range);
    // 與 Sheets API 相同：範圍超出工作表欄數時拒絕讀取。
    const last = /![A-Z]+\d*:([A-Z]+)/.exec(range)?.[1];
    const columns = sheet.properties.gridProperties?.columnCount;
    if (last && columns && last.charCodeAt(0) - 64 > columns) throw new Error('Range exceeds grid limits');
    // 與 Sheets API 相同：可只讀部分列（例如 'Audit'!1:1、'Audit'!A102:E），結尾的空白列不回傳。
    const rows = /!(?:[A-Z]+)?(\d+):(?:[A-Z]+)?(\d*)$/.exec(range);
    let items = sheet.entries;
    if (rows) {
      items = items.slice(Number(rows[1]) - 1, rows[2] ? Number(rows[2]) : undefined);
      while (items.length && !items.at(-1).some(value => value !== '')) items = items.slice(0, -1);
    }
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
    Utilities: { getUuid: randomUUID, newBlob: content => ({ getBytes: () => [...Buffer.from(content)] }) },
    CacheService: { getScriptCache: () => ({ get: key => cache.get(key) ?? null, put: (key, value) => cache.set(key, value), remove: key => cache.delete(key) }) },
    Sheets: { Spreadsheets: {
      get: () => { reads++; return { sheets: structuredClone([...sheets.values()].map(({ properties }) => ({ properties }))) }; },
      Values: { get: (_id, range, request) => values(range, request),
        batchGet: (_id, request) => { reads++; lastRanges = request.ranges; return { valueRanges: request.ranges.map(range => values(range, request)) }; } },
      batchUpdate: ({ requests }) => {
        assert.equal(locked, true);
        lastRequests = requests;
        // 與 Sheets API 相同：任一請求失敗時整批不套用。
        const snapshot = structuredClone([...sheets]);
        try {
          apply(requests);
        } catch (error) {
          sheets.clear();
          for (const [name, sheet] of snapshot) sheets.set(name, sheet);
          throw error;
        }
        batches++;
      }
    } }
  };
  function apply(requests) {
        for (const request of requests) {
          if (request.addSheet) {
            const { properties } = request.addSheet;
            if (sheets.has(properties.title)) throw new Error('A sheet with the name already exists');
            sheets.set(properties.title, { properties: structuredClone(properties), entries: [] });
          } else if (request.appendDimension) {
            const { sheetId, length, dimension } = request.appendDimension;
            const sheet = [...sheets.values()].find(entry => entry.properties.sheetId === sheetId);
            sheet.properties.gridProperties[dimension === 'COLUMNS' ? 'columnCount' : 'rowCount'] += length;
          } else {
            const { start, range, rows } = request.updateCells;
            const { sheetId } = start || range;
            const sheet = [...sheets.values()].find(entry => entry.properties.sheetId === sheetId);
            if (!sheet) throw new Error('No grid with id: ' + sheetId);
            const rowIndex = start?.rowIndex ?? range.startRowIndex;
            const end = range?.endRowIndex ?? rowIndex + rows.length;
            const grid = sheet.properties.gridProperties;
            if (end > grid.rowCount || rows.some(row => row.values.length > grid.columnCount)) throw new Error('Range exceeds grid limits');
            const entries = rows.map(row => row.values.map(cell => {
              const value = cell.userEnteredValue;
              assert.ok(value?.formulaValue === undefined);
              return value?.boolValue ?? value?.numberValue ?? value?.stringValue ?? '';
            }));
            sheet.entries.splice(rowIndex, end - rowIndex, ...entries);
          }
        }
  }
  // Deliberately load the Apps Script files in a different order from clasp.
  const code = ['Code.js', 'Application.js', 'Domain.js'].map(file => readFileSync(new URL('../apps-script/' + file, import.meta.url), 'utf8')).join('\n');
  const { initializeEnvironment, api } = runInNewContext(code + '\n({ initializeEnvironment, api })', context);
  return { initializeEnvironment, api, sheets, properties, setEmail: value => { email = value; }, countBatches: () => batches, countReads: () => reads, lastRequests: () => lastRequests, lastRanges: () => lastRanges };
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

test('舊試算表缺少器材標籤欄時照常讀取，寫入時自動補上欄位', () => {
  const { api, initializeEnvironment, sheets } = googleFixture();
  initializeEnvironment();
  const groups = sheets.get('Groups');
  groups.entries = groups.entries.map(row => row.slice(0, 4));
  groups.properties.gridProperties.columnCount = 4;
  groups.entries.push(['', '', '', '', '', '', '', '', '外部備註']);
  const board = api('dashboard').value;
  assert.equal(board.groups.find(group => group.id === 'group-rope').tag, '');
  assert.equal(board.groups.length, 5);
  groups.entries.pop();
  sheets.get('Units').entries[0] = ['id', 'name'];
  assert.match(api('dashboard').error, /欄位不符/);
  sheets.get('Units').entries[0] = ['id', 'name', 'active'];
  assert.equal(api('saveCatalog', { table: 'Groups', id: 'group-rope', name: '主繩', measure: '條', active: true, tag: '繩索救援' }).ok, true);
  assert.equal(groups.properties.gridProperties.columnCount, 12);
  assert.equal(JSON.stringify(groups.entries[0]), JSON.stringify(['id', 'name', 'measure', 'active', 'tag', 'note', 'baseName', 'perPerson', 'personalSet', 'variants', 'consumables', 'ranking']));
  assert.equal(JSON.stringify(groups.entries.find(row => row[0] === 'group-rope')), JSON.stringify(['group-rope', '主繩', '條', true, '繩索救援', '', '', '', '', '', '', '']));
  assert.equal(groups.entries.find(row => row[0] === 'group-fan')[4] ?? '', '');
  assert.equal(api('dashboard').value.groups.find(group => group.id === 'group-rope').tag, '繩索救援');
});


test('舊試算表缺少系統相關工作表與欄位時照常讀取，第一次寫入時自動建立', () => {
  const { api, initializeEnvironment, sheets } = googleFixture();
  initializeEnvironment();
  for (const name of ['Kits', 'KitParts', 'KitOptions', 'KitOptionItems', 'PlanKits']) sheets.delete(name);
  const recommendations = sheets.get('Recommendations');
  recommendations.entries = recommendations.entries.map(row => row.slice(0, 6));
  recommendations.properties.gridProperties.columnCount = 6;
  const board = api('dashboard').value;
  assert.equal(board.kits.length, 0);
  assert.equal(board.recommendations.every(entry => entry.kitId === ''), true);
  const kit = api('saveKit', { name: '模擬繩索救援系統', active: true });
  assert.equal(kit.ok, true);
  assert.equal(JSON.stringify(sheets.get('Kits').entries[0]), JSON.stringify(['id', 'name', 'active', 'tag', 'note', 'desc1', 'desc2', 'desc3']));
  assert.equal(sheets.get('Kits').entries[1][1], '模擬繩索救援系統');
  assert.equal(sheets.has('KitParts'), false);
  assert.equal(api('saveKitPart', { kitId: kit.value.id, groupId: 'group-rope', q1: 2, q2: 2, q3: 4 }).ok, true);
  assert.equal(JSON.stringify(sheets.get('KitParts').entries[1].slice(4, 7)), JSON.stringify([2, 2, 4]));
  assert.equal(api('saveRecommendation', { unitId: 'unit-east', kitId: kit.value.id, quantity: 3 }).ok, true);
  assert.equal(recommendations.properties.gridProperties.columnCount, 9);
  assert.equal(recommendations.entries[0][6], 'kitId');
  assert.equal(recommendations.entries[0][7], 'sets');
  assert.equal(recommendations.entries[0][8], 'addons');
  assert.equal(api('dashboard').value.recommendations.find(entry => entry.kitId === kit.value.id).quantity, 3);
});

test('異動回應附上更新後的畫面資料，快取工作表資訊後每次讀寫各只呼叫一次 Sheets API', () => {
  const { api, initializeEnvironment, sheets, countReads, countBatches } = googleFixture();
  initializeEnvironment();
  api('dashboard');
  let reads = countReads();
  assert.equal(api('dashboard').board, undefined);
  assert.equal(countReads() - reads, 1);
  reads = countReads();
  let batches = countBatches();
  const saved = api('saveCatalog', { table: 'Groups', id: 'group-rope', name: '模擬主繩', measure: '條', active: true });
  assert.equal(saved.ok, true);
  assert.equal(countReads() - reads, 1);
  assert.equal(countBatches() - batches, 1);
  assert.equal(saved.board.groups.find(group => group.id === 'group-rope').name, '模擬主繩');
  assert.equal(saved.board.user.role, 'ADMIN');

  // 有人手動刪掉工作表的列或整張工作表時快取會過時，重新取得工作表資訊後照常讀寫。
  const groups = sheets.get('Groups');
  groups.entries = groups.entries.slice(0, 3);
  groups.properties.gridProperties.rowCount = 3;
  sheets.delete('Kits');
  const board = api('dashboard').value;
  assert.equal(board.groups.length, 2);
  assert.equal(board.kits.length, 0);
  assert.equal(api('saveCatalog', { table: 'Groups', name: '模擬新群組', measure: '個', active: true }).board.groups.length, 3);
  assert.equal(groups.entries.length, 4);
  assert.equal(api('saveKit', { name: '模擬系統', active: true }).board.kits.length, 1);
  assert.equal(sheets.get('Kits').entries.length, 2);

});

test('寫入只送出變動的列：新增列只寫新列，修改只寫該列，刪除時清除表尾，工作表中間有空白列時整張重寫', () => {
  const { api, initializeEnvironment, sheets, lastRequests } = googleFixture();
  initializeEnvironment();
  const sheetId = name => sheets.get(name).properties.sheetId;
  const writes = name => lastRequests().filter(request => request.updateCells?.range?.sheetId === sheetId(name) && request.updateCells.range.startRowIndex > 0).map(request => request.updateCells);
  const audit = sheets.get('Audit').entries.length;
  assert.equal(api('saveCatalog', { table: 'Groups', id: 'group-rope', name: '模擬主繩', measure: '條', active: true }).ok, true);
  const [groupWrite] = writes('Groups');
  const ropeRow = sheets.get('Groups').entries.findIndex(row => row[0] === 'group-rope');
  assert.equal(groupWrite.range.startRowIndex, ropeRow);
  assert.equal(groupWrite.range.endRowIndex, ropeRow + 1);
  assert.equal(groupWrite.rows.length, 1);
  const [auditWrite] = writes('Audit');
  assert.equal(auditWrite.range.startRowIndex, audit);
  assert.equal(auditWrite.rows.length, 1);
  assert.equal(sheets.get('Audit').entries.length, audit + 1);

  const created = api('saveCatalog', { table: 'Groups', name: '模擬暫時器材', measure: '個', active: true }).value;
  const total = sheets.get('Groups').entries.length;
  assert.equal(writes('Groups')[0].rows.length, 1);
  assert.equal(api('deleteCatalog', { table: 'Groups', id: created.id }).ok, true);
  assert.equal(sheets.get('Groups').entries.filter(row => row.some(value => value !== '')).length, total - 1);
  assert.equal(api('dashboard').value.groups.some(group => group.id === created.id), false);

  // 有人在工作表中間清空一列：讀取時略過空白列，下次寫入整張重寫並清除原本的最後一列，資料不重複。
  const groups = sheets.get('Groups');
  groups.entries.splice(2, 0, Array(12).fill(''));
  const names = api('dashboard').value.groups.map(group => group.name);
  assert.equal(api('saveCatalog', { table: 'Groups', id: 'group-rope', name: '模擬主繩二', measure: '條', active: true }).ok, true);
  assert.equal(writes('Groups')[0].range.startRowIndex, 1);
  const after = api('dashboard').value.groups.map(group => group.name);
  assert.equal(after.length, names.length);
  assert.equal(new Set(after).size, after.length);
  assert.equal(groups.entries.filter(row => row.some(value => value !== '')).length, names.length + 1);
});

test('稽核紀錄平時只讀最後一段並接在表尾，完整備份讀整張表', () => {
  const { api, initializeEnvironment, sheets, lastRequests, lastRanges } = googleFixture();
  initializeEnvironment();
  const audit = sheets.get('Audit');
  for (let index = 0; index < 300; index++) audit.entries.push(['audit-' + index, 'SAVE_DEMAND', 'x', demoRoles.UNIT, '2026-01-01T00:00:00.000Z']);
  audit.properties.gridProperties.rowCount = audit.entries.length + 20;
  assert.equal(api('dashboard').value.audit.length, 50);
  assert.equal(api('saveCatalog', { table: 'Groups', id: 'group-rope', name: '模擬主繩', measure: '條', active: true }).ok, true);
  const write = lastRequests().find(request => request.updateCells?.range?.sheetId === audit.properties.sheetId && request.updateCells.range.startRowIndex > 0).updateCells;
  assert.equal(write.range.startRowIndex, audit.entries.length - 1);
  assert.equal(write.rows.length, 1);
  assert.equal(audit.entries.at(-1)[1], 'SAVE_GROUPS');
  assert.equal(audit.entries.at(-2)[0], 'audit-299');
  const board = api('dashboard').value;
  assert.ok(lastRanges().includes("'Audit'!A" + (audit.entries.length - 100 + 1) + ':E'));
  assert.equal(board.audit[0].action, 'SAVE_GROUPS');
  assert.equal(board.audit[1].id, 'audit-299');
  const exported = api('exportBackup');
  assert.equal(exported.ok, true, exported.error);
  const backup = JSON.parse(exported.value.content);
  assert.ok(lastRanges().includes("'Audit'"));
  assert.equal(backup.data.Audit.length, audit.entries.length - 1);
  // 有人手動刪掉大部分稽核列時，最後一段讀不到資料，改讀整張表。
  audit.entries = audit.entries.slice(0, 5);
  assert.equal(api('dashboard').value.audit.length, 4);
  assert.equal(api('saveCatalog', { table: 'Groups', id: 'group-rope', name: '模擬主繩二', measure: '條', active: true }).ok, true);
  assert.equal(audit.entries.length, 6);
});

test('Groups 的 refillName、refillMeasure 已停用：舊表頭照常讀取並轉入耗材清單，下次寫入時改為目前欄位', () => {
  const { api, initializeEnvironment, sheets } = googleFixture();
  initializeEnvironment();
  const groups = sheets.get('Groups');
  const oldHeader = ['id', 'name', 'measure', 'active', 'tag', 'note', 'baseName', 'refillName', 'perPerson', 'personalSet', 'refillMeasure', 'variants', 'consumables', 'ranking'];
  const current = groups.entries[0];
  groups.entries = [oldHeader, ...groups.entries.slice(1).map(row => {
    const entry = Object.fromEntries(current.map((column, index) => [column, row[index] ?? '']));
    return oldHeader.map(column => entry[column] ?? '');
  })];
  groups.properties.gridProperties.columnCount = oldHeader.length;
  // 早期資料只有 refillName、refillMeasure，沒有耗材清單。
  groups.entries.push(['group-tape', '模擬膠帶', '個', true, '', '', '膠帶台', '膠帶', '', '', '捲', '', '', '']);
  const tape = api('dashboard').value.groups.find(group => group.id === 'group-tape');
  assert.equal('refillName' in tape, false);
  assert.deepEqual(JSON.parse(tape.consumables), [{ scope: 'REFILL', name: '膠帶', measure: '捲', battery: false }]);
  assert.equal(api('saveCatalog', { table: 'Groups', id: 'group-rope', name: '模擬主繩', measure: '條', active: true }).ok, true);
  assert.deepEqual(groups.entries[0].slice(0, 12), current);
  assert.ok(groups.entries.every(row => row.slice(12).every(value => value === '')));
  const after = api('dashboard').value.groups;
  assert.equal(after.length, 6);
  assert.deepEqual(JSON.parse(after.find(group => group.id === 'group-tape').consumables)[0].name, '膠帶');
  assert.equal(after.find(group => group.id === 'group-rope').name, '模擬主繩');
});
