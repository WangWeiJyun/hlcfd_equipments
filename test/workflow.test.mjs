import assert from 'node:assert/strict';
import { test } from 'node:test';
import { demoEnvironment, demoPdf, demoRoles, memoryEnvironment } from '../scripts/model.mjs';

const year = 2026;
const date = '2026-11-28';
const groupId = 'group-rope';
const unitId = 'unit-east';
const equipmentId = 'equipment-rope-a';
const role = demoRoles;
const fresh = () => memoryEnvironment({ seed: true, now: () => date + 'T06:30:00.000Z' });

test('教官團獨立維護清冊及建議量，管理員維護組織及角色', () => {
  const { act } = fresh();
  const catalog = { table: 'Groups', name: '模擬拋繩裝備', measure: '組', active: true };
  assert.throws(() => act('saveCatalog', catalog), /無權/);
  const group = act('saveCatalog', catalog, role.INSTRUCTOR);
  const product = act('saveCatalog', { table: 'Equipment', groupId: group.id, name: '模擬拋繩包',
    brand: '模擬甲牌', model: 'T-200', price: 2500, active: true }, role.INSTRUCTOR);
  assert.throws(() => act('saveCatalog', { ...product, table: 'Equipment', groupId }, role.INSTRUCTOR), /功能群組固定/);
  assert.throws(() => act('saveCatalog', { table: 'Units', name: '模擬救助隊', active: true }, role.INSTRUCTOR), /無權/);
  const unit = act('saveCatalog', { table: 'Units', name: '模擬救助隊', active: true });
  assert.equal(act('saveUser', { email: 'coach@example.invalid', active: true, role: 'INSTRUCTOR' }).role, 'INSTRUCTOR');
  assert.throws(() => act('saveUser', { email: role.ADMIN, active: false, role: 'VIEWER' }), /管理員/);
  assert.throws(() => act('saveRecommendation', { unitId, groupId, quantity: 2 }), /無權/);
  assert.throws(() => act('saveRecommendation', { unitId, groupId, quantity: 2 }, role.PROCUREMENT), /無權/);
  assert.equal(act('saveRecommendation', { unitId: unit.id, groupId: group.id, quantity: 2 }, role.INSTRUCTOR).quantity, 2);
  assert.throws(() => act('dashboard', {}, 'absent@example.invalid'), /無權/);
  assert.throws(() => act('dashboard', {}, ''), /無法辨識/);
  assert.throws(() => act('constructor'), /查無此操作/);
});

test('管理員可刪除示範帳號，歷史紀錄保留原帳號且備份仍可還原', () => {
  const { act } = fresh();
  const demand = act('saveDemand', { year, groupId, quantity: 1, note: '' }, role.UNIT);
  assert.throws(() => act('deleteUser', { email: role.VIEWER }, role.INSTRUCTOR), /無權/);
  assert.throws(() => act('deleteUser', { email: role.ADMIN }), /目前登入的管理員/);
  assert.throws(() => act('deleteUser', { email: 'absent@example.invalid' }), /查無此帳號/);
  assert.equal(act('deleteUser', { email: role.UNIT.toUpperCase() }).email, role.UNIT);
  const board = act('dashboard');
  assert.equal(board.users.some(user => user.email === role.UNIT), false);
  assert.equal(board.demands.find(entry => entry.id === demand.id).updatedBy, role.UNIT);
  assert.equal(board.audit[0].action, 'DELETE_USER');
  assert.equal(board.audit[0].entityId, role.UNIT);
  assert.throws(() => act('dashboard', {}, role.UNIT), /無權/);
  for (const email of [role.INSTRUCTOR, role.PROCUREMENT, role.VIEWER]) act('deleteUser', { email });
  assert.equal(JSON.stringify(act('dashboard').users.map(user => user.email)), JSON.stringify([role.ADMIN]));
  const { content } = act('exportBackup');
  const to = memoryEnvironment({ admin: 'newadmin@example.invalid' });
  to.act('restoreBackup', { content });
  assert.equal(to.act('dashboard').demands.length, 1);
});

test('單位隔離、建議量共用與超量理由會在伺服器端執行', () => {
  const { act } = fresh();
  const entry = act('saveRecommendation', { unitId, groupId, quantity: 2 }, role.INSTRUCTOR);
  assert.equal(act('saveRecommendation', { unitId, groupId, quantity: 2 }, role.INSTRUCTOR).id, entry.id);
  act('saveRecommendation', { unitId: 'unit-west', groupId, quantity: 9 }, role.INSTRUCTOR);
  const ownRecommendations = act('dashboard', {}, role.UNIT).recommendations;
  assert.equal(ownRecommendations.length, 3);
  assert.ok(ownRecommendations.every(entry => entry.unitId === unitId));
  assert.equal(act('dashboard', {}, role.UNIT).equipment.filter(item => item.groupId === groupId).length, 2);
  assert.throws(() => act('saveDemand', { year, unitId: 'unit-west', groupId, quantity: 3 }, role.UNIT), /超量理由/);
  const completed = act('saveDemand', { year, unitId: 'unit-west', groupId, quantity: 3, exceptionReason: '模擬跨區支援' }, role.UNIT);
  assert.equal(completed.unitId, unitId);
  assert.equal(completed.recommendedQuantity, 2);
  act('saveRecommendation', { unitId, groupId, quantity: 4 }, role.INSTRUCTOR);
  assert.equal(act('dashboard', {}, role.UNIT).demands[0].recommendedQuantity, 2);
  const updated = act('saveDemand', { year, groupId, quantity: 4 }, role.UNIT);
  assert.equal(updated.id, completed.id);
  assert.equal(updated.exceptionReason, '');
  act('saveDemand', { year, unitId: 'unit-west', groupId, quantity: 10, exceptionReason: '模擬演訓' }, role.PROCUREMENT);
  const summary = act('dashboard', {}, role.VIEWER).demandSummary[0];
  assert.equal(summary.quantity, 14);
  assert.equal(summary.units, 2);
  assert.equal(summary.exceptions, 1);
  assert.equal(act('dashboard', {}, role.UNIT).demands.length, 1);
  assert.throws(() => act('saveDemand', { year, unitId, groupId, quantity: 1 }, role.VIEWER), /無權/);
  act('saveRecommendation', { unitId, groupId, quantity: 0 }, role.INSTRUCTOR);
  assert.throws(() => act('saveDemand', { year, groupId, quantity: 1 }, role.UNIT), /超量理由/);
  assert.equal(act('saveDemand', { year, groupId, quantity: 0 }, role.UNIT).recommendedQuantity, 0);
});

test('同群組換品牌、數量調整、預算、CSV 及狀態鎖定', () => {
  const { act } = fresh();
  const plan = act('savePlan', { year, name: '=模擬公式', budget: 40000 }, role.PROCUREMENT);
  const first = act('selectItem', { planId: plan.id, version: plan.version, equipmentId, quantity: 2, unitPrice: 9500 }, role.PROCUREMENT);
  const alternative = 'equipment-rope-b';
  assert.throws(() => act('selectItem', { planId: plan.id, version: first.version, equipmentId: alternative, quantity: 4, unitPrice: 10200 }), /超過採購預算/);
  assert.throws(() => act('confirmPlan', { planId: plan.id, version: plan.version }), /已更新/);
  const second = act('selectItem', { planId: plan.id, version: first.version, equipmentId: alternative, quantity: 3, unitPrice: 10200 });
  assert.equal(act('dashboard').items.length, 1);
  assert.equal(act('dashboard').items[0].equipmentId, alternative);
  assert.throws(() => act('savePlan', { planId: plan.id, version: second.version, year, name: '模擬', budget: 30000 }), /預算不得低於/);
  const csv = act('exportPlan', { planId: plan.id }, role.VIEWER);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.match(csv, /"'=模擬公式"/);
  assert.match(csv, /"30600","40000","9400"/);
  assert.throws(() => act('exportPlan', { planId: plan.id }, role.UNIT), /無權/);
  const confirmed = act('confirmPlan', { planId: plan.id, version: second.version });
  assert.equal(confirmed.status, 'CONFIRMED');
  assert.throws(() => act('selectItem', { planId: plan.id, version: confirmed.version, equipmentId: alternative, quantity: 0 }), /鎖定/);
});

test('採購配發會防止超發及重複登錄，歷史留存當時名稱', () => {
  const { act } = fresh();
  const plan = act('savePlan', { year, name: '模擬採購', budget: 30000 });
  const next = act('selectItem', { planId: plan.id, version: plan.version, equipmentId, quantity: 3, unitPrice: 9500 });
  const item = act('dashboard').items[0];
  const payload = { planItemId: item.id, unitId, quantity: 2, date, operationId: 'mock-operation-a' };
  assert.throws(() => act('allocate', payload), /須已確認/);
  act('confirmPlan', { planId: plan.id, version: next.version });
  assert.throws(() => act('allocate', { ...payload, date: '2026-02-30' }), /日期不存在/);
  assert.equal(act('allocate', payload).id, act('allocate', payload).id);
  assert.throws(() => act('allocate', { ...payload, quantity: 1 }), /內容須一致/);
  assert.throws(() => act('allocate', { ...payload, unitId: 'unit-west', operationId: 'mock-operation-b' }), /超過尚可/);
  act('allocate', { ...payload, unitId: 'unit-west', quantity: 1, operationId: 'mock-operation-b' });
  act('saveCatalog', { table: 'Units', id: unitId, name: '改名的模擬分隊', active: true });
  const history = act('dashboard', {}, role.UNIT).history;
  assert.equal(history.length, 1);
  assert.equal(history[0].unitName, '模擬東區分隊');
  assert.match(history[0].itemLabel, /R-100/);
});

test('估價單多對多、檔案檢查、下載和可重試刪除', () => {
  const { act, files, runtime } = fresh();
  const payload = { name: '模擬估價單.pdf', base64: demoPdf().toString('base64'), equipmentIds: [equipmentId, 'equipment-rope-b'], operationId: 'mock-attachment-a' };
  assert.throws(() => act('uploadQuote', { ...payload, base64: 'dGVzdA==' }), /PDF 檔頭/);
  assert.throws(() => act('uploadQuote', { ...payload, name: '../private.pdf' }), /不得含路徑/);
  const { id } = act('uploadQuote', payload, role.PROCUREMENT);
  assert.equal(act('uploadQuote', payload, role.PROCUREMENT).id, id);
  const other = act('uploadQuote', { ...payload, operationId: 'mock-attachment-b', equipmentIds: [equipmentId] });
  assert.equal(act('dashboard').quoteLinks.length, 3);
  assert.equal(act('dashboard').quotes[0].driveId, undefined);
  assert.equal(act('dashboard', {}, role.UNIT).quotes.length, 0);
  assert.throws(() => act('downloadQuote', { quoteId: id }, role.VIEWER), /無權/);
  assert.equal(act('downloadQuote', { quoteId: id }).base64, payload.base64);
  act('linkQuote', { quoteId: id, equipmentIds: [equipmentId] });
  assert.equal(act('dashboard').quoteLinks.length, 2);
  const trash = runtime.trash;
  runtime.trash = () => { throw new Error('mock Drive failure'); };
  assert.equal(act('deleteQuote', { quoteId: id }).cleanupPending, true);
  assert.throws(() => act('downloadQuote', { quoteId: id }), /已刪除/);
  assert.equal(act('dashboard').quoteLinks[0].quoteId, other.id);
  runtime.trash = trash;
  assert.equal(act('deleteQuote', { quoteId: id }).cleanupPending, false);
  assert.equal([...files.values()].filter(file => file.trashed).length, 1);
});

test('備份跨帳號保留業務 ID、重建附件 ID、驗證內容及禁止跨環境覆寫', () => {
  const from = demoEnvironment();
  const to = memoryEnvironment({ admin: 'newadmin@example.invalid' });
  const prod = memoryEnvironment({ environment: 'PROD' });
  const { content } = from.act('exportBackup');
  const parsed = JSON.parse(content);
  const quoteId = parsed.data.Quotes[0].id;
  assert.equal(parsed.data.Quotes[0].driveId, '');
  assert.throws(() => from.act('restoreBackup', { content }), /空白專案/);
  assert.throws(() => prod.act('restoreBackup', { content }), /環境類型不符/);
  assert.throws(() => from.act('exportBackup', {}, role.INSTRUCTOR), /無權/);
  const tampered = JSON.parse(content);
  tampered.data.Quotes[0].sha256 = '0'.repeat(64);
  assert.throws(() => to.act('restoreBackup', { content: JSON.stringify(tampered) }), /驗證失敗/);
  assert.equal(to.files.size, 0);
  assert.equal(to.act('restoreBackup', { content }).attachments, 1);
  assert.notEqual([...to.files.keys()][0], [...from.files.keys()][0]);
  assert.equal(to.act('dashboard').user.email, 'newadmin@example.invalid');
  assert.equal(to.act('dashboard').recommendations.length, 3);
  assert.equal(to.act('downloadQuote', { quoteId }).base64, parsed.files[quoteId]);
});

test('試算表寫入失敗時回收孤兒附件，且保留可能已提交的附件', () => {
  const { act, files, runtime } = fresh();
  const payload = { name: '模擬估價.pdf', base64: demoPdf().toString('base64'), equipmentIds: [equipmentId], operationId: 'mock-attachment-c' };
  const write = runtime.write;
  runtime.write = () => { throw new Error('mock Sheets rejected'); };
  assert.throws(() => act('uploadQuote', payload), /mock Sheets rejected/);
  assert.equal([...files.values()][0].trashed, true);
  runtime.write = (before, data) => {
    write(before, data);
    throw new Error('mock response lost');
  };
  assert.throws(() => act('uploadQuote', payload), /mock response lost/);
  assert.equal([...files.values()][1].trashed, false);
  runtime.write = write;
  assert.equal(act('uploadQuote', payload).id, payload.operationId);
});
