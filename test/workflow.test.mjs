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

test('教官團與管理員維護清冊及建議量，管理員維護組織及角色', () => {
  const { act } = fresh();
  const catalog = { table: 'Groups', name: '模擬拋繩裝備', measure: '組', active: true };
  assert.throws(() => act('saveCatalog', catalog, role.PROCUREMENT), /無權/);
  assert.equal(act('saveCatalog', { ...catalog, name: '模擬管理員群組' }).name, '模擬管理員群組');
  const group = act('saveCatalog', catalog, role.INSTRUCTOR);
  const product = act('saveCatalog', { table: 'Equipment', groupId: group.id, name: '模擬拋繩包',
    brand: '模擬甲牌', model: 'T-200', price: 2500, active: true }, role.INSTRUCTOR);
  assert.equal(act('saveCatalog', { ...product, table: 'Equipment', groupId }, role.INSTRUCTOR).groupId, groupId);
  assert.throws(() => act('saveCatalog', { table: 'Units', name: '模擬救助隊', active: true }, role.INSTRUCTOR), /無權/);
  const unit = act('saveCatalog', { table: 'Units', name: '模擬救助隊', active: true });
  assert.equal(act('saveUser', { email: 'coach@example.invalid', active: true, role: 'INSTRUCTOR' }).role, 'INSTRUCTOR');
  assert.throws(() => act('saveUser', { email: role.ADMIN, active: false, role: 'VIEWER' }), /管理員/);
  assert.equal(act('saveRecommendation', { unitId, groupId, quantity: 3 }).quantity, 3);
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

test('介面可刪除未使用的清冊與建議量，已使用的資料須先移除或停用', () => {
  const { act } = fresh();
  const unit = act('saveCatalog', { table: 'Units', name: '模擬暫時單位', active: true });
  const group = act('saveCatalog', { table: 'Groups', name: '模擬暫時群組', measure: '組', active: true }, role.INSTRUCTOR);
  const product = act('saveCatalog', { table: 'Equipment', groupId: group.id, name: '模擬器材', brand: '模擬丁牌', model: 'X-1', price: 100, active: true });
  const advice = act('saveRecommendation', { unitId: unit.id, groupId: group.id, quantity: 2 }, role.INSTRUCTOR);
  assert.throws(() => act('deleteCatalog', { table: 'Units', id: unit.id }, role.INSTRUCTOR), /無權/);
  assert.throws(() => act('deleteCatalog', { table: 'Groups', id: group.id }, role.PROCUREMENT), /無權/);
  assert.throws(() => act('deleteCatalog', { table: 'Groups', id: group.id }), /器材型號、建議配發量，無法刪除/);
  assert.throws(() => act('deleteRecommendation', { id: advice.id }, role.UNIT), /無權/);
  const demand = act('saveDemand', { year, unitId: unit.id, groupId: group.id, quantity: 1 });
  act('deleteRecommendation', { id: advice.id });
  assert.equal(act('dashboard').recommendations.some(entry => entry.id === advice.id), false);
  assert.equal(act('dashboard').demands.find(entry => entry.id === demand.id).recommendedQuantity, 2);
  assert.throws(() => act('deleteCatalog', { table: 'Units', id: unit.id }), /需求填報/);
  act('deleteCatalog', { table: 'Equipment', id: product.id }, role.INSTRUCTOR);
  assert.throws(() => act('deleteCatalog', { table: 'Groups', id: group.id }), /需求填報/);
  const spare = act('saveCatalog', { table: 'Groups', name: '模擬未用群組', measure: '個', active: true });
  act('deleteCatalog', { table: 'Groups', id: spare.id });
  const board = act('dashboard');
  assert.equal(board.equipment.some(entry => entry.id === product.id), false);
  assert.equal(board.groups.some(entry => entry.id === spare.id), false);
  assert.equal(board.audit[0].action, 'DELETE_GROUPS');
  assert.throws(() => act('deleteCatalog', { table: 'Users', id: 'x' }), /類型有誤/);
});

test('功能群組可加標籤；器材可先不分組，之後再移入群組', () => {
  const { act } = fresh();
  const rope = act('saveCatalog', { table: 'Groups', name: '主繩', measure: '條', active: true, tag: '繩索救援' }, role.INSTRUCTOR);
  assert.equal(rope.tag, '繩索救援');
  assert.equal(act('saveCatalog', { table: 'Groups', name: '模擬無標籤', measure: '個', active: true }).tag, '');
  assert.throws(() => act('saveCatalog', { table: 'Groups', name: '模擬長標籤', measure: '個', active: true, tag: '長'.repeat(61) }), /標籤/);
  const loose = act('saveCatalog', { table: 'Equipment', name: '模擬主繩', brand: '模擬丁牌', model: 'K-11', price: 8000, active: true }, role.INSTRUCTOR);
  assert.equal(loose.groupId, '');
  assert.throws(() => act('saveCatalog', { table: 'Equipment', name: '模擬主繩', brand: '模擬丁牌', model: 'K-11', price: 8000, active: true }), /未分組器材已有相同/);
  const plan = act('savePlan', { year, name: '模擬分組採購', budget: 100000 }, role.PROCUREMENT);
  assert.throws(() => act('selectItem', { planId: plan.id, version: plan.version, equipmentId: loose.id, quantity: 1, unitPrice: 8000 }), /歸入功能群組/);
  assert.throws(() => act('moveEquipment', { id: loose.id, groupId: rope.id }, role.PROCUREMENT), /無權/);
  const idle = act('saveCatalog', { table: 'Groups', name: '模擬停用群組', measure: '條', active: false });
  assert.throws(() => act('moveEquipment', { id: loose.id, groupId: idle.id }), /請先啟用/);
  assert.equal(act('moveEquipment', { id: loose.id, groupId: rope.id }, role.INSTRUCTOR).groupId, rope.id);
  assert.equal(act('dashboard').audit[0].action, 'MOVE_EQUIPMENT');
  assert.equal(act('moveEquipment', { id: loose.id, groupId: '' }).groupId, '');
  act('moveEquipment', { id: loose.id, groupId: rope.id });
  const picked = act('selectItem', { planId: plan.id, version: plan.version, equipmentId: loose.id, quantity: 1, unitPrice: 8000 });
  assert.equal(picked.status, 'DRAFT');
  assert.throws(() => act('moveEquipment', { id: loose.id, groupId: '' }), /已用於採購選品/);
  assert.throws(() => act('saveCatalog', { table: 'Equipment', id: loose.id, name: '模擬主繩', brand: '模擬丁牌', model: 'K-11', price: 8000, active: true, groupId: '' }), /已用於採購選品/);
  assert.equal(act('saveCatalog', { table: 'Equipment', id: loose.id, name: '模擬主繩', brand: '模擬丁牌', model: 'K-11', price: 8500, active: true, groupId: rope.id }).price, 8500);
  act('saveCatalog', { table: 'Equipment', name: '模擬備用繩', brand: '模擬戊牌', model: 'K-22', price: 100, active: true });
  const { content } = act('exportBackup');
  const target = memoryEnvironment({ admin: 'newadmin@example.invalid' });
  target.act('restoreBackup', { content });
  const restored = target.act('dashboard');
  assert.equal(restored.groups.find(group => group.id === rope.id).tag, '繩索救援');
  assert.equal(restored.equipment.find(item => item.model === 'K-22').groupId, '');
  const legacy = JSON.parse(content);
  for (const group of legacy.data.Groups) delete group.tag;
  const older = memoryEnvironment({ admin: 'olderadmin@example.invalid' });
  older.act('restoreBackup', { content: JSON.stringify(legacy) });
  assert.equal(older.act('dashboard').groups.find(group => group.id === rope.id).tag, '');
});

test('功能需求可有多個器材方案：分隊選方案、採購可改方案，採購案可混用方案並檢查數量', () => {
  const { act } = fresh();
  assert.throws(() => act('saveKit', { name: '模擬繩索提升系統', active: true }, role.PROCUREMENT), /無權/);
  const kit = act('saveKit', { name: '模擬繩索提升系統', active: true, tag: '繩索救援' }, role.INSTRUCTOR);
  assert.throws(() => act('saveKit', { name: '模擬繩索提升系統', active: true }), /相同名稱/);
  assert.throws(() => act('saveKitSet', { kitId: kit.id, name: '空方案', active: true, items: [] }, role.INSTRUCTOR), /1 至 30/);
  assert.throws(() => act('saveKitSet', { kitId: kit.id, name: '重複', active: true,
    items: [{ groupId: 'group-pulley', quantity: 1 }, { groupId: 'group-pulley', quantity: 2 }] }, role.INSTRUCTOR), /不可重複/);
  const powered = act('saveKitSet', { kitId: kit.id, name: '方案一', active: true,
    items: [{ groupId: 'group-fan', quantity: 1 }, { groupId: 'group-light', quantity: 1 }] }, role.INSTRUCTOR);
  const manual = act('saveKitSet', { kitId: kit.id, name: '方案二', active: true,
    items: [{ groupId: 'group-pulley', quantity: 2 }, { groupId: 'group-carabiner', quantity: 2 }] }, role.INSTRUCTOR);
  const other = act('saveKit', { name: '模擬其他系統', active: true });
  const foreign = act('saveKitSet', { kitId: other.id, name: '他案', active: true, items: [{ groupId: 'group-rope', quantity: 1 }] });
  assert.throws(() => act('saveRecommendation', { unitId, groupId, kitId: kit.id, quantity: 1 }, role.INSTRUCTOR), /一個功能群組或功能需求/);
  assert.equal(act('saveRecommendation', { unitId, kitId: kit.id, quantity: 1 }, role.INSTRUCTOR).kitId, kit.id);
  assert.throws(() => act('saveDemand', { year, kitId: kit.id, quantity: 1 }, role.UNIT), /方案/);
  assert.throws(() => act('saveDemand', { year, kitId: kit.id, setId: foreign.id, quantity: 1 }, role.UNIT), /這個功能需求的啟用方案/);
  assert.throws(() => act('saveDemand', { year, kitId: kit.id, setId: manual.id, quantity: 2 }, role.UNIT), /超量理由/);
  const demand = act('saveDemand', { year, kitId: kit.id, setId: manual.id, quantity: 2, exceptionReason: '模擬雙隊出勤' }, role.UNIT);
  assert.equal(demand.recommendedQuantity, 1);
  act('saveDemand', { year, unitId: 'unit-west', kitId: kit.id, setId: powered.id, quantity: 3 }, role.PROCUREMENT);
  const changed = act('saveDemand', { year, unitId, kitId: kit.id, setId: powered.id, quantity: 2, exceptionReason: '模擬雙隊出勤' }, role.PROCUREMENT);
  assert.equal(changed.id, demand.id);
  assert.equal(changed.setId, powered.id);
  const summary = act('dashboard').demandSummary.find(entry => entry.kitId === kit.id);
  assert.equal(summary.quantity, 5);
  assert.equal(summary.sets[powered.id], 5);
  assert.equal(act('dashboard', {}, role.UNIT).kitSets.length >= 2, true);

  const plan = act('savePlan', { year, name: '模擬方案採購', budget: 500000 }, role.PROCUREMENT);
  let current = act('savePlanSet', { planId: plan.id, version: plan.version, setId: powered.id, quantity: 3 });
  current = act('savePlanSet', { planId: plan.id, version: current.version, setId: manual.id, quantity: 2 });
  assert.throws(() => act('savePlanSet', { planId: plan.id, version: plan.version, setId: manual.id, quantity: 1 }), /已更新/);
  assert.deepEqual({ ...act('dashboard').planSets.filter(line => line.planId === plan.id).reduce((all, line) => ({ ...all, [line.setId]: line.quantity }), {}) },
    { [powered.id]: 3, [manual.id]: 2 });
  current = act('selectItem', { planId: plan.id, version: current.version, equipmentId: 'equipment-fan', quantity: 3, unitPrice: 42000 });
  current = act('selectItem', { planId: plan.id, version: current.version, equipmentId: 'equipment-light-a', quantity: 3, unitPrice: 1800 });
  current = act('selectItem', { planId: plan.id, version: current.version, equipmentId: 'equipment-pulley', quantity: 4, unitPrice: 2500 });
  current = act('selectItem', { planId: plan.id, version: current.version, equipmentId: 'equipment-carabiner', quantity: 3, unitPrice: 1200 });
  assert.throws(() => act('confirmPlan', { planId: plan.id, version: current.version }), /繩索救援鉤環」4 個，目前選品 3 個/);
  current = act('selectItem', { planId: plan.id, version: current.version, equipmentId: 'equipment-carabiner', quantity: 4, unitPrice: 1200 });
  const csv = act('exportPlan', { planId: plan.id });
  assert.match(csv, /"方案：模擬繩索提升系統／方案二","套","2"/);
  assert.throws(() => act('saveKitSet', { id: manual.id, name: '方案二', active: true, items: [{ groupId: 'group-pulley', quantity: 3 }] }, role.INSTRUCTOR), /已用於採購案/);
  assert.equal(act('saveKitSet', { id: manual.id, name: '方案二（手動）', active: true,
    items: [{ groupId: 'group-carabiner', quantity: 2 }, { groupId: 'group-pulley', quantity: 2 }] }, role.INSTRUCTOR).name, '方案二（手動）');
  assert.throws(() => act('deleteCatalog', { table: 'KitSets', id: manual.id }), /需求填報|採購案/);
  assert.throws(() => act('deleteCatalog', { table: 'Groups', id: 'group-pulley' }), /功能需求方案/);
  assert.equal(act('confirmPlan', { planId: plan.id, version: current.version }).status, 'CONFIRMED');

  const spare = act('saveKitSet', { kitId: other.id, name: '備用', active: true, items: [{ groupId: 'group-rope', quantity: 2 }] });
  act('deleteCatalog', { table: 'KitSets', id: spare.id }, role.INSTRUCTOR);
  assert.equal(act('dashboard').kitSetItems.some(item => item.setId === spare.id), false);
  const draft = act('savePlan', { year, name: '模擬待刪方案', budget: 1000 });
  const withSet = act('savePlanSet', { planId: draft.id, version: draft.version, setId: foreign.id, quantity: 1 });
  act('deletePlan', { planId: draft.id, version: withSet.version });
  assert.equal(act('dashboard').planSets.some(line => line.planId === draft.id), false);

  const { content } = act('exportBackup');
  const target = memoryEnvironment({ admin: 'newadmin@example.invalid' });
  target.act('restoreBackup', { content });
  const restored = target.act('dashboard');
  assert.equal(restored.kits.length, 2);
  assert.equal(restored.planSets.length, 2);
  assert.equal(restored.demands.find(entry => entry.id === demand.id).setId, powered.id);
  const legacy = JSON.parse(content);
  for (const table of ['Kits', 'KitSets', 'KitSetItems', 'PlanSets']) delete legacy.data[table];
  legacy.data.Recommendations = legacy.data.Recommendations.filter(entry => !entry.kitId).map(({ kitId, ...entry }) => entry);
  legacy.data.Demands = legacy.data.Demands.filter(entry => !entry.kitId).map(({ kitId, setId, ...entry }) => entry);
  const older = memoryEnvironment({ admin: 'olderadmin@example.invalid' });
  older.act('restoreBackup', { content: JSON.stringify(legacy) });
  assert.equal(older.act('dashboard').kits.length, 0);
});

test('草稿採購案可刪除，已確認案刪除配發後可退回草稿', () => {
  const { act } = fresh();
  const draft = act('savePlan', { year, name: '模擬待刪採購', budget: 20000 }, role.PROCUREMENT);
  const picked = act('selectItem', { planId: draft.id, version: draft.version, equipmentId, quantity: 1, unitPrice: 9500 });
  assert.throws(() => act('deletePlan', { planId: draft.id, version: draft.version }), /已更新/);
  assert.throws(() => act('deletePlan', { planId: draft.id, version: picked.version }, role.VIEWER), /無權/);
  act('deletePlan', { planId: draft.id, version: picked.version });
  assert.equal(act('dashboard').plans.length, 0);
  assert.equal(act('dashboard').items.length, 0);
  const plan = act('savePlan', { year, name: '模擬採購', budget: 30000 });
  const next = act('selectItem', { planId: plan.id, version: plan.version, equipmentId, quantity: 2, unitPrice: 9500 });
  const confirmed = act('confirmPlan', { planId: plan.id, version: next.version });
  assert.throws(() => act('deletePlan', { planId: plan.id, version: confirmed.version }), /鎖定/);
  const item = act('dashboard').items[0];
  const issued = act('allocate', { operationId: 'allocation-delete-01', planItemId: item.id, unitId, quantity: 2, date });
  assert.throws(() => act('reopenPlan', { planId: plan.id, version: confirmed.version }), /已有配發紀錄/);
  assert.throws(() => act('deleteAllocation', { id: issued.id }, role.UNIT), /無權/);
  act('deleteAllocation', { id: issued.id }, role.PROCUREMENT);
  assert.equal(act('dashboard').history.length, 0);
  assert.throws(() => act('reopenPlan', { planId: plan.id, version: next.version }), /已更新/);
  const reopened = act('reopenPlan', { planId: plan.id, version: confirmed.version });
  assert.equal(reopened.status, 'DRAFT');
  assert.throws(() => act('reopenPlan', { planId: plan.id, version: reopened.version }), /仍為草稿/);
  assert.equal(act('selectItem', { planId: plan.id, version: reopened.version, equipmentId, quantity: 3, unitPrice: 9500 }).status, 'DRAFT');
  assert.equal(act('dashboard').audit.some(entry => entry.action === 'REOPEN_PLAN'), true);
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
