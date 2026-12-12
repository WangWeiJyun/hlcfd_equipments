import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { FEM, demoEnvironment, demoPdf, demoRoles, memoryEnvironment } from '../scripts/model.mjs';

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
  assert.throws(() => act('deleteCatalog', { table: 'Groups', id: group.id }), /品項、建議配發量，無法刪除/);
  assert.throws(() => act('deleteRecommendation', { id: advice.id }, role.UNIT), /無權/);
  const demand = act('saveDemand', { year, unitId: unit.id, groupId: group.id, quantity: 1 });
  act('deleteRecommendation', { id: advice.id });
  assert.equal(act('dashboard').recommendations.some(entry => entry.id === advice.id), false);
  assert.equal(act('dashboard').demands.find(entry => entry.id === demand.id).recommendedQuantity, 2);
  assert.throws(() => act('deleteCatalog', { table: 'Units', id: unit.id }), /舊需求紀錄/);
  act('deleteCatalog', { table: 'Equipment', id: product.id }, role.INSTRUCTOR);
  assert.throws(() => act('deleteCatalog', { table: 'Groups', id: group.id }), /舊需求紀錄/);
  const spare = act('saveCatalog', { table: 'Groups', name: '模擬未用群組', measure: '個', active: true });
  act('deleteCatalog', { table: 'Groups', id: spare.id });
  const board = act('dashboard');
  assert.equal(board.equipment.some(entry => entry.id === product.id), false);
  assert.equal(board.groups.some(entry => entry.id === spare.id), false);
  assert.equal(board.audit[0].action, 'DELETE_GROUPS');
  assert.throws(() => act('deleteCatalog', { table: 'Users', id: 'x' }), /類型有誤/);
});

test('器材可加標籤；器材可先不分組，之後再移入群組', () => {
  const { act } = fresh();
  const rope = act('saveCatalog', { table: 'Groups', name: '主繩', measure: '條', active: true, tag: '繩索救援' }, role.INSTRUCTOR);
  assert.equal(rope.tag, '繩索救援');
  assert.equal(act('saveCatalog', { table: 'Groups', name: '模擬無標籤', measure: '個', active: true }).tag, '');
  assert.throws(() => act('saveCatalog', { table: 'Groups', name: '模擬長標籤', measure: '個', active: true, tag: '長'.repeat(61) }), /標籤/);
  const loose = act('saveCatalog', { table: 'Equipment', name: '模擬主繩', brand: '模擬丁牌', model: 'K-11', price: 8000, active: true }, role.INSTRUCTOR);
  assert.equal(loose.groupId, '');
  assert.throws(() => act('saveCatalog', { table: 'Equipment', name: '模擬主繩', brand: '模擬丁牌', model: 'K-11', price: 8000, active: true }), /未分組品項已有相同/);
  const plan = act('savePlan', { year, name: '模擬分組採購', budget: 100000 }, role.PROCUREMENT);
  assert.throws(() => act('selectItem', { planId: plan.id, version: plan.version, equipmentId: loose.id, quantity: 1, unitPrice: 8000 }), /歸入器材/);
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

test('系統分三級，含固定器材與擇一方案；分隊依建議等級填報，採購案可混用等級與選項並檢查數量', () => {
  const { act } = fresh();
  assert.throws(() => act('saveKit', { name: '模擬繩索救援系統', active: true }, role.PROCUREMENT), /無權/);
  const kit = act('saveKit', { name: '模擬繩索救援系統', active: true, tag: '繩索救援' }, role.INSTRUCTOR);
  const levels = (q1, q2, q3) => ({ q1, q2, q3 });
  const rope = act('saveKitPart', { kitId: kit.id, groupId: 'group-rope', ...levels(2, 2, 4) }, role.INSTRUCTOR);
  assert.throws(() => act('saveKitPart', { kitId: kit.id, groupId: 'group-rope', ...levels(1, 1, 1) }, role.INSTRUCTOR), /已有此器材/);
  assert.throws(() => act('saveKitPart', { kitId: kit.id, groupId: 'group-light', ...levels(0, 0, 0) }, role.INSTRUCTOR), /至少為一個等級/);
  act('saveKitPart', { kitId: kit.id, groupId: 'group-carabiner', ...levels(6, 10, 20) }, role.INSTRUCTOR);
  const lift = act('saveKitPart', { kitId: kit.id, name: '提拉方案', ...levels(0, 1, 2) }, role.INSTRUCTOR);
  assert.throws(() => act('saveKitPart', { kitId: kit.id, groupId: 'group-pulley', ...levels(1, 1, 1) }, role.PROCUREMENT), /無權/);
  assert.throws(() => act('saveKitOption', { partId: rope.id, name: '錯誤', active: true, items: [{ groupId: 'group-fan', quantity: 1 }] }), /只有組合/);
  const powered = act('saveKitOption', { partId: lift.id, name: '選項一', active: true,
    items: [{ groupId: 'group-fan', quantity: 1 }, { groupId: 'group-light', quantity: 1 }] }, role.INSTRUCTOR);
  const manual = act('saveKitOption', { partId: lift.id, name: '選項二', active: true,
    items: [{ groupId: 'group-pulley', quantity: 2 }, { groupId: 'group-carabiner', quantity: 2 }] }, role.INSTRUCTOR);

  assert.throws(() => act('saveRecommendation', { unitId, kitId: kit.id, quantity: 4 }, role.INSTRUCTOR), /建議等級/);
  act('saveRecommendation', { unitId, kitId: kit.id, quantity: 3 }, role.INSTRUCTOR);
  act('saveRecommendation', { unitId: 'unit-west', kitId: kit.id, quantity: 2 }, role.INSTRUCTOR);
  assert.throws(() => act('saveDemand', { year, kitId: kit.id, quantity: 3 }, role.UNIT), /請為「提拉方案」選擇/);
  const east = act('saveDemand', { year, kitId: kit.id, quantity: 3, choices: { [lift.id]: manual.id } }, role.UNIT);
  assert.equal(east.recommendedQuantity, 3);
  assert.equal(east.choices, JSON.stringify({ [lift.id]: manual.id }));
  assert.equal(act('saveDemand', { year, kitId: kit.id, quantity: 1, choices: {} }, role.UNIT).choices, '{}');
  act('saveDemand', { year, kitId: kit.id, quantity: 3, choices: { [lift.id]: manual.id } }, role.UNIT);
  assert.throws(() => act('saveDemand', { year, unitId: 'unit-west', kitId: kit.id, quantity: 3, choices: { [lift.id]: powered.id } }, role.PROCUREMENT), /高於建議等級/);
  act('saveDemand', { year, unitId: 'unit-west', kitId: kit.id, quantity: 2, choices: { [lift.id]: powered.id } }, role.PROCUREMENT);
  const changed = act('saveDemand', { year, unitId, kitId: kit.id, quantity: 3, choices: { [lift.id]: powered.id } }, role.PROCUREMENT);
  assert.equal(changed.id, east.id);
  const summary = act('dashboard').demandSummary.find(entry => entry.kitId === kit.id);
  assert.equal(summary.quantity, 2);
  assert.equal(summary.combos['3|' + JSON.stringify({ [lift.id]: powered.id })], 1);
  assert.equal(summary.combos['2|' + JSON.stringify({ [lift.id]: powered.id })], 1);

  const plan = act('savePlan', { year, name: '模擬系統採購', budget: 1000000 }, role.PROCUREMENT);
  let current = act('savePlanKit', { planId: plan.id, version: plan.version, kitId: kit.id, level: 3, choices: { [lift.id]: manual.id }, quantity: 1, unitId });
  current = act('savePlanKit', { planId: plan.id, version: current.version, kitId: kit.id, level: 2, choices: { [lift.id]: powered.id }, quantity: 1, unitId });
  current = act('savePlanKit', { planId: plan.id, version: current.version, kitId: kit.id, level: 2, choices: { [lift.id]: powered.id }, quantity: 2, unitId });
  const lines = act('dashboard').planKits.filter(line => line.planId === plan.id);
  assert.equal(lines.length, 2);
  assert.throws(() => act('savePlanKit', { planId: plan.id, version: plan.version, kitId: kit.id, level: 1, quantity: 1, unitId }), /已更新/);
  // 採購案的系統一律要指定單位。
  assert.throws(() => act('savePlanKit', { planId: plan.id, version: current.version, kitId: kit.id, level: 1, choices: {}, quantity: 1 }), /請指定單位/);
  const extra = act('savePlanKit', { planId: plan.id, version: current.version, kitId: kit.id, level: 1, choices: {}, quantity: 1, unitId });
  const extraLine = act('dashboard').planKits.find(line => line.planId === plan.id && line.level === 1);
  current = act('savePlanKit', { planId: plan.id, version: extra.version, lineId: extraLine.id });
  // 需要量：主繩 4×1＋2×2＝8；鉤環 20×1＋10×2＋選項二（2×2）×1＝44；滑輪 2×2×1＝4；排煙機、頭燈各 1×1×2＝2。
  const pick = (equipmentId, quantity, unitPrice) => { current = act('selectItem', { planId: plan.id, version: current.version, equipmentId, quantity, unitPrice }); };
  pick('equipment-rope-a', 8, 9500);
  pick('equipment-carabiner', 43, 1200);
  pick('equipment-pulley', 4, 2500);
  pick('equipment-fan', 2, 42000);
  pick('equipment-light-a', 2, 1800);
  assert.throws(() => act('confirmPlan', { planId: plan.id, version: current.version }), /繩索救援鉤環」44 個，目前選品 43 個/);
  pick('equipment-carabiner', 44, 1200);
  assert.match(act('exportPlan', { planId: plan.id }), /"系統：模擬繩索救援系統／第3級（提拉方案：選項二）／模擬東區分隊","套","1"/);
  assert.throws(() => act('deleteCatalog', { table: 'KitOptions', id: powered.id }), /舊需求紀錄/);
  assert.throws(() => act('deleteCatalog', { table: 'KitParts', id: lift.id }), /組合選項/);
  assert.throws(() => act('deleteCatalog', { table: 'Groups', id: 'group-pulley' }), /組合選項/);
  assert.throws(() => act('deleteCatalog', { table: 'Kits', id: kit.id }), /系統內容/);
  assert.equal(act('confirmPlan', { planId: plan.id, version: current.version }).status, 'CONFIRMED');

  const spare = act('saveKitOption', { partId: lift.id, name: '選項三', active: true, items: [{ groupId: 'group-rope', quantity: 1 }] });
  act('deleteCatalog', { table: 'KitOptions', id: spare.id }, role.INSTRUCTOR);
  assert.equal(act('dashboard').kitOptionItems.some(item => item.optionId === spare.id), false);
  const draft = act('savePlan', { year, name: '模擬待刪系統', budget: 1000 });
  const withKit = act('savePlanKit', { planId: draft.id, version: draft.version, kitId: kit.id, level: 1, quantity: 1, unitId });
  act('deletePlan', { planId: draft.id, version: withKit.version });
  assert.equal(act('dashboard').planKits.some(line => line.planId === draft.id), false);

  const { content } = act('exportBackup');
  const target = memoryEnvironment({ admin: 'newadmin@example.invalid' });
  target.act('restoreBackup', { content });
  const restored = target.act('dashboard');
  assert.equal(restored.kitParts.length, 3);
  assert.equal(restored.planKits.length, 2);
  assert.equal(restored.demands.find(entry => entry.id === east.id).choices, JSON.stringify({ [lift.id]: powered.id }));
  const tampered = JSON.parse(content);
  tampered.data.Demands.find(entry => entry.id === east.id).choices = '{}';
  assert.throws(() => memoryEnvironment({ admin: 'x@example.invalid' }).act('restoreBackup', { content: JSON.stringify(tampered) }), /組合選項/);
  const legacy = JSON.parse(content);
  for (const table of ['Kits', 'KitParts', 'KitOptions', 'KitOptionItems', 'PlanKits']) delete legacy.data[table];
  legacy.data.Recommendations = legacy.data.Recommendations.filter(entry => !entry.kitId).map(({ kitId, ...entry }) => entry);
  legacy.data.Demands = legacy.data.Demands.filter(entry => !entry.kitId).map(({ kitId, choices, ...entry }) => entry);
  const older = memoryEnvironment({ admin: 'olderadmin@example.invalid' });
  older.act('restoreBackup', { content: JSON.stringify(legacy) });
  assert.equal(older.act('dashboard').kits.length, 0);
});

test('系統大清冊一次儲存所有內容與三級數量', () => {
  const { act } = fresh();
  const kit = act('saveKit', { name: '模擬繩索救援系統', active: true }, role.INSTRUCTOR);
  const other = act('saveKit', { name: '模擬其他系統', active: true });
  const stray = act('saveKitPart', { kitId: other.id, groupId: 'group-fan', q1: 1, q2: 1, q3: 1 });
  assert.throws(() => act('saveKitLayout', { kitId: kit.id, parts: [] }, role.PROCUREMENT), /無權/);
  assert.equal(act('saveKitLayout', { kitId: kit.id, parts: [
    { groupId: 'group-rope', q1: 2, q2: 2, q3: 4 },
    { groupId: 'group-carabiner', q1: 6, q2: 10, q3: 20 },
    { name: '提拉方案', q1: 0, q2: 1, q3: 2 }] }, role.INSTRUCTOR).parts, 3);
  const parts = () => act('dashboard').kitParts.filter(part => part.kitId === kit.id);
  const rope = parts().find(part => part.groupId === 'group-rope');
  const lift = parts().find(part => part.name === '提拉方案');
  act('saveKitLayout', { kitId: kit.id, parts: [{ id: rope.id, q1: 3, q2: 3, q3: 6 }, { id: lift.id, name: '提拉組', q1: 0, q2: 2, q3: 3 },
    { groupId: 'group-pulley', q1: 0, q2: 0, q3: 1 }] });
  assert.equal(parts().length, 4);
  assert.deepEqual([rope.id, lift.id].map(id => { const part = parts().find(entry => entry.id === id); return [part.name, part.q1, part.q2, part.q3]; }),
    [['', 3, 3, 6], ['提拉組', 0, 2, 3]]);
  assert.throws(() => act('saveKitLayout', { kitId: kit.id, parts: [{ id: stray.id, q1: 1, q2: 1, q3: 1 }] }), /不屬於這個系統/);
  assert.throws(() => act('saveKitLayout', { kitId: kit.id, parts: [{ groupId: 'group-rope', q1: 1, q2: 1, q3: 1 }] }), /已有此器材/);
  assert.throws(() => act('saveKitLayout', { kitId: kit.id, parts: [{ groupId: 'group-light', q1: 0, q2: 0, q3: 0 }] }), /「個人照明」請至少/);
  assert.equal(parts().some(part => part.groupId === 'group-light'), false);
  assert.equal(act('dashboard').audit[0].action, 'SAVE_KIT_LAYOUT');
  const pulley = parts().find(part => part.groupId === 'group-pulley');
  const carabiner = parts().find(part => part.groupId === 'group-carabiner');
  act('saveKitLayout', { kitId: kit.id, parts: [pulley, lift, rope].map(part => ({ id: part.id, q1: part.q1, q2: part.q2, q3: part.q3 })) });
  assert.deepEqual(parts().map(part => part.id), [pulley.id, lift.id, rope.id, carabiner.id]);
  assert.equal(act('dashboard').kitParts.find(part => part.kitId === other.id).id, stray.id);
  assert.throws(() => act('saveKitLayout', { kitId: kit.id, parts: [{ id: rope.id, q1: 1, q2: 1, q3: 1 }, { id: rope.id, q1: 1, q2: 1, q3: 1 }] }), /不可重複/);
});

test('組合直接在大清冊設定每組內容，填報時不必選擇；新增替代選項後才需擇一', () => {
  const { act } = fresh();
  const kit = act('saveKit', { name: '模擬個人行進系統', active: true }, role.INSTRUCTOR);
  act('saveKitLayout', { kitId: kit.id, parts: [{ name: '個人行進組合', q1: 2, q2: 2, q3: 4,
    items: [{ groupId: 'group-carabiner', quantity: 5 }, { groupId: 'group-pulley', quantity: 1 }] }] }, role.INSTRUCTOR);
  const data = () => act('dashboard');
  const set = data().kitParts.find(part => part.kitId === kit.id);
  const options = () => data().kitOptions.filter(option => option.partId === set.id);
  assert.deepEqual(options().map(option => [option.name, option.active]), [['個人行進組合', true]]);
  const only = options()[0];
  assert.deepEqual(data().kitOptionItems.filter(item => item.optionId === only.id).map(item => [item.groupId, item.quantity]),
    [['group-carabiner', 5], ['group-pulley', 1]]);
  // 改名稱與內容時沿用同一個選項。
  act('saveKitLayout', { kitId: kit.id, parts: [{ id: set.id, name: '行進組', q1: 2, q2: 2, q3: 4, items: [{ groupId: 'group-carabiner', quantity: 4 }] }] });
  assert.deepEqual(options().map(option => [option.id, option.name]), [[only.id, '行進組']]);
  assert.deepEqual(data().kitOptionItems.filter(item => item.optionId === only.id).map(item => [item.groupId, item.quantity]), [['group-carabiner', 4]]);
  assert.throws(() => act('saveKitLayout', { kitId: kit.id, parts: [{ id: set.id, q1: 2, q2: 2, q3: 4, items: [] }] }), /每組內容須包含 1 至 30 項器材/);
  assert.throws(() => act('saveKitLayout', { kitId: kit.id, parts: [{ id: set.id, q1: 2, q2: 2, q3: 4,
    items: [{ groupId: 'group-carabiner', quantity: 1 }, { groupId: 'group-carabiner', quantity: 2 }] }] }), /不可重複/);
  // 填報時組合自動帶入唯一內容，需要量與匯出不重複列出選項。
  act('saveRecommendation', { unitId, kitId: kit.id, quantity: 3 }, role.INSTRUCTOR);
  const demand = act('saveDemand', { year, kitId: kit.id, quantity: 3 }, role.UNIT);
  assert.equal(demand.choices, JSON.stringify({ [set.id]: only.id }));
  const plan = act('savePlan', { year, name: '模擬組合採購', budget: 100000 }, role.PROCUREMENT);
  act('importPlanKits', { planId: plan.id, version: plan.version, kitId: kit.id }, role.PROCUREMENT);
  assert.equal(act('dashboard').planKits.find(line => line.planId === plan.id).choices, JSON.stringify({ [set.id]: only.id }));
  assert.match(act('exportPlan', { planId: plan.id }), /"系統：模擬個人行進系統／第3級／模擬東區分隊","套","1"/);
  // 新增第二個選項後改為擇一組合，必須選擇，大清冊也不能再直接改組合內容。
  const second = act('saveKitOption', { partId: set.id, name: '簡易組', active: true, items: [{ groupId: 'group-pulley', quantity: 1 }] }, role.INSTRUCTOR);
  assert.throws(() => act('saveDemand', { year, kitId: kit.id, quantity: 3 }, role.UNIT), /請為「行進組」選擇/);
  assert.equal(act('saveDemand', { year, kitId: kit.id, quantity: 3, choices: { [set.id]: second.id } }, role.UNIT).choices, JSON.stringify({ [set.id]: second.id }));
  assert.throws(() => act('saveKitLayout', { kitId: kit.id, parts: [{ id: set.id, q1: 2, q2: 2, q3: 4, items: [{ groupId: 'group-carabiner', quantity: 1 }] }] }), /已有多個選項/);
});

test('以長度計量的器材可設每條長度與顏色代號，採購需要量換算為總長度', () => {
  const { act } = fresh();
  const kit = act('saveKit', { name: '模擬主繩系統', active: true }, role.INSTRUCTOR);
  act('saveKitLayout', { kitId: kit.id, parts: [
    { groupId: 'group-rope', length: 50, colorCoded: true, q1: 2, q2: 2, q3: 4 },
    { groupId: 'group-rope', length: 100, q1: 0, q2: 0, q3: 1 }] }, role.INSTRUCTOR);
  assert.throws(() => act('saveKitLayout', { kitId: kit.id, parts: [{ groupId: 'group-rope', length: 50, q1: 1, q2: 1, q3: 1 }] }), /相同長度/);
  assert.throws(() => act('saveKitLayout', { kitId: kit.id, parts: [{ groupId: 'group-rope', length: -5, q1: 1, q2: 1, q3: 1 }] }), /每條長度/);
  const parts = act('dashboard').kitParts.filter(part => part.kitId === kit.id);
  assert.deepEqual(parts.map(part => [part.length, part.colorCoded]), [[50, true], [100, false]]);
  const plan = act('savePlan', { year, name: '模擬主繩採購', budget: 1000000 }, role.PROCUREMENT);
  let current = act('savePlanKit', { planId: plan.id, version: plan.version, kitId: kit.id, level: 3, quantity: 1, unitId });
  current = act('selectItem', { planId: plan.id, version: current.version, equipmentId: 'equipment-rope-a', quantity: 299, unitPrice: 100 });
  assert.throws(() => act('confirmPlan', { planId: plan.id, version: current.version }), /繩索救援繩」300 公尺，目前選品 299 公尺/);
  current = act('selectItem', { planId: plan.id, version: current.version, equipmentId: 'equipment-rope-a', quantity: 300, unitPrice: 100 });
  assert.equal(act('confirmPlan', { planId: plan.id, version: current.version }).status, 'CONFIRMED');
  const target = memoryEnvironment({ admin: 'newadmin@example.invalid' });
  target.act('restoreBackup', { content: act('exportBackup').content });
  assert.equal(target.act('dashboard').kitParts.find(part => part.length === 50).colorCoded, true);
});

test('組合與擇一組合在大清冊一次儲存全部選項：新組合可直接加替代選項，未列出的選項刪除，已使用的不可刪除', () => {
  const { act } = fresh();
  const kit = act('saveKit', { name: '模擬提拉系統', active: true }, role.INSTRUCTOR);
  const power = [{ groupId: 'group-pulley', quantity: 1 }];
  const manual = [{ groupId: 'group-pulley', quantity: 2 }, { groupId: 'group-carabiner', quantity: 4 }];
  // 尚未儲存的新組合可一次帶兩個選項（擇一）。
  act('saveKitLayout', { kitId: kit.id, parts: [{ name: '提拉組合', q1: 1, q2: 1, q3: 2, options: [{ name: '電動上升器組', items: power }, { name: '手動滑輪組', items: manual }] }] }, role.INSTRUCTOR);
  let board = act('dashboard');
  const part = board.kitParts.find(entry => entry.kitId === kit.id);
  const options = board.kitOptions.filter(option => option.partId === part.id);
  same(options.map(option => option.name), ['電動上升器組', '手動滑輪組']);
  const layout = list => ({ kitId: kit.id, parts: [{ id: part.id, name: '提拉組合', q1: 1, q2: 1, q3: 2, options: list }] });
  assert.throws(() => act('saveKitLayout', layout([{ name: '甲', items: power }, { name: '甲', items: manual }]), role.INSTRUCTOR), /選項名稱不可重複/);
  assert.throws(() => act('saveKitLayout', layout([{ name: '', items: power }, { name: '乙', items: manual }]), role.INSTRUCTOR), /第 1 個選項的名稱/);
  assert.throws(() => act('saveKitLayout', layout([{ name: '甲', active: false, items: power }, { name: '乙', active: false, items: manual }]), role.INSTRUCTOR), /至少要有一個啟用/);
  assert.throws(() => act('saveKitLayout', layout([{ id: 'other-option', name: '甲', items: power }, { name: '乙', items: manual }]), role.INSTRUCTOR), /不屬於/);
  // 需求選用了手動滑輪組，該選項不可刪除，並指出是哪個選項。
  act('saveKitRecommendations', { changes: [{ unitId, kitId: kit.id, level: 3 }] }, role.INSTRUCTOR);
  act('saveDemand', { year, kitId: kit.id, quantity: 3, choices: { [part.id]: options[1].id } }, role.UNIT);
  assert.throws(() => act('saveKitLayout', layout([{ id: options[0].id, name: '電動上升器組', items: power }]), role.INSTRUCTOR), /「提拉組合」的選項「手動滑輪組」已用於舊需求紀錄/);
  // 刪掉沒用到的選項後只剩一個：回到組合，選項名稱同組合名稱，選項 ID 保留。
  act('saveKitLayout', layout([{ id: options[1].id, name: '手動滑輪組', items: manual }]), role.INSTRUCTOR);
  board = act('dashboard');
  same(board.kitOptions.filter(option => option.partId === part.id).map(option => [option.id, option.name]), [[options[1].id, '提拉組合']]);
  same(board.kitOptionItems.filter(item => item.optionId === options[1].id).map(item => [item.groupId, item.quantity]), [['group-pulley', 2], ['group-carabiner', 4]]);
});

test('組合內容可設每條長度、尺寸與顏色代號：需要量換算總長度，標準與調查依長度分列，備份保留', () => {
  const { act } = fresh();
  const kit = act('saveKit', { name: '模擬垂直救援系統', active: true }, role.INSTRUCTOR);
  const layout = items => ({ kitId: kit.id, parts: [{ name: '模擬垂直救援組', q1: 1, q2: 1, q3: 2, items }] });
  assert.throws(() => act('saveKitLayout', layout([{ groupId: 'group-rope', quantity: 1, length: 50 }, { groupId: 'group-rope', quantity: 2, length: 50 }]), role.INSTRUCTOR), /不可重複/);
  assert.throws(() => act('saveKitLayout', layout([{ groupId: 'group-rope', quantity: 1, length: -5 }]), role.INSTRUCTOR), /每條長度/);
  // 同一器材可依每條長度分列：每組 2 條 50 公尺（顏色代號）＋1 條 100 公尺＋鉤環 4 個。
  act('saveKitLayout', layout([{ groupId: 'group-rope', quantity: 2, length: 50, colorCoded: true }, { groupId: 'group-rope', quantity: 1, length: 100, size: '11 mm' },
    { groupId: 'group-carabiner', quantity: 4 }]), role.INSTRUCTOR);
  let board = act('dashboard');
  const set = board.kitParts.find(part => part.kitId === kit.id);
  const option = board.kitOptions.find(entry => entry.partId === set.id);
  same(board.kitOptionItems.filter(item => item.optionId === option.id).map(item => [item.groupId, item.quantity, item.length, item.colorCoded, item.size]),
    [['group-rope', 2, 50, true, ''], ['group-rope', 1, 100, false, '11 mm'], ['group-carabiner', 4, '', false, '']]);
  // 標準依長度與尺寸分列：第三級 2 組 → 50 公尺 4 條、100 公尺 2 條。
  act('saveKitRecommendations', { changes: [{ unitId, kitId: kit.id, level: 3 }] }, role.INSTRUCTOR);
  board = act('dashboard');
  same([row(board, unitId, 'group-rope', 50).standard, board.inventory.find(entry => entry.unitId === unitId && entry.groupId === 'group-rope' && entry.length === 100 && entry.size === '11 mm').standard], [4, 2]);
  // 採購需要量換算總長度：2 組 ×（2×50＋1×100）＝400 公尺。
  const plan = act('savePlan', { year, name: '模擬組合主繩採購', budget: 100000000 }, role.PROCUREMENT);
  let current = act('savePlanKit', { planId: plan.id, version: plan.version, kitId: kit.id, level: 3, quantity: 1, unitId });
  current = act('selectItem', { planId: plan.id, version: current.version, equipmentId: 'equipment-carabiner', quantity: 8, unitPrice: 100 });
  current = act('selectItem', { planId: plan.id, version: current.version, equipmentId: 'equipment-rope-a', quantity: 399, unitPrice: 100 });
  assert.throws(() => act('confirmPlan', { planId: plan.id, version: current.version }), /400 公尺，目前選品 399 公尺/);
  // 調查依組合內容的每條長度分列。
  const survey = act('saveSurvey', { title: '模擬主繩調查', groupIds: ['group-rope'], unitIds: [unitId] }, role.PROCUREMENT);
  const lengths = act('dashboard').surveyItems[survey.id].map(item => item.length);
  assert.ok(lengths.includes(50) && lengths.includes(100));
  // 備份還原保留組合內容的長度、尺寸與顏色代號；缺少新欄位的舊備份以空白讀取。
  const backup = act('exportBackup').content;
  const target = memoryEnvironment({ admin: 'newadmin@example.invalid' });
  target.act('restoreBackup', { content: backup });
  same(target.act('dashboard').kitOptionItems.filter(item => item.optionId === option.id).map(item => [item.length, item.colorCoded, item.size]), [[50, true, ''], [100, false, '11 mm'], ['', false, '']]);
});

test('系統等級是配發標準；分隊填已有數量後只申請需補的數量，採購依需補計算', () => {
  const { act } = fresh();
  const kit = act('saveKit', { name: '模擬繩索系統', active: true }, role.INSTRUCTOR);
  act('saveKitLayout', { kitId: kit.id, parts: [
    { groupId: 'group-rope', length: 50, q1: 4, q2: 4, q3: 6 },
    { groupId: 'group-carabiner', q1: 6, q2: 8, q3: 12 }] }, role.INSTRUCTOR);
  const [rope, carabiner] = act('dashboard').kitParts.filter(part => part.kitId === kit.id);
  // 一級標準主繩 4 條，已有 2 條只需補 2 條（100 公尺）；鉤環已有 0。
  assert.throws(() => act('saveDemand', { year, kitId: kit.id, quantity: 1, owned: { [rope.id]: 5 } }, role.UNIT), /不可超過該級標準/);
  assert.throws(() => act('saveDemand', { year, kitId: kit.id, quantity: 1, owned: { other: 1 } }, role.UNIT), /系統內容有誤/);
  const demand = act('saveDemand', { year, kitId: kit.id, quantity: 1, owned: { [rope.id]: 2, [carabiner.id]: 0 } }, role.UNIT);
  assert.equal(demand.owned, JSON.stringify({ [rope.id]: 2 }));
  let plan = act('savePlan', { year, name: '模擬補足採購', budget: 1000000 }, role.PROCUREMENT);
  plan = act('importPlanKits', { planId: plan.id, version: plan.version, kitId: kit.id });
  const line = act('dashboard').planKits.find(entry => entry.planId === plan.id);
  assert.equal(line.owned, demand.owned);
  plan = act('selectItem', { planId: plan.id, version: plan.version, equipmentId: 'equipment-carabiner', quantity: 6, unitPrice: 100 });
  plan = act('selectItem', { planId: plan.id, version: plan.version, equipmentId: 'equipment-rope-a', quantity: 99, unitPrice: 100 });
  assert.throws(() => act('confirmPlan', { planId: plan.id, version: plan.version }), /繩索救援繩」100 公尺，目前選品 99 公尺/);
  assert.match(act('exportPlan', { planId: plan.id }), /已有：繩索救援繩 2/);
  // 全部已有時需補為 0；備份還原保留已有數量。
  act('saveDemand', { year, kitId: kit.id, quantity: 1, owned: { [rope.id]: 4, [carabiner.id]: 6 } }, role.UNIT);
  const target = memoryEnvironment({ admin: 'newadmin@example.invalid' });
  target.act('restoreBackup', { content: act('exportBackup').content });
  assert.equal(target.act('dashboard').demands.find(entry => entry.kitId === kit.id).owned, JSON.stringify({ [rope.id]: 4, [carabiner.id]: 6 }));
});

test('標籤可複選；系統內容可依編制或實際人數配發，採購依各單位人數計算並可依需求帶入', () => {
  const { act } = fresh();
  const group = act('saveCatalog', { table: 'Groups', name: '模擬吊帶', measure: '條', active: true, tags: ['繩索救援', '高處救援', '繩索救援'] }, role.INSTRUCTOR);
  assert.equal(group.tag, '繩索救援、高處救援');
  assert.equal(act('saveCatalog', { table: 'Groups', id: group.id, name: '模擬吊帶', measure: '條', active: true, tag: '高處救援、水域救援' }).tag, '高處救援、水域救援');
  assert.throws(() => act('saveCatalog', { table: 'Groups', name: '模擬錯誤', measure: '個', active: true, tags: ['甲、乙'] }), /不可包含/);
  assert.throws(() => act('saveCatalog', { table: 'Groups', name: '模擬過多', measure: '個', active: true, tags: Array.from({ length: 11 }, (_, i) => '標籤' + i) }), /最多 10 個/);
  const kit = act('saveKit', { name: '模擬人數系統', active: true, tags: ['繩索救援', '人員裝備'] }, role.INSTRUCTOR);
  assert.equal(kit.tag, '繩索救援、人員裝備');

  assert.throws(() => act('saveCatalog', { table: 'Units', id: unitId, name: '模擬東區分隊', active: true, staffQuota: -1 }), /人數/);
  act('saveCatalog', { table: 'Units', id: unitId, name: '模擬東區分隊', active: true, staffQuota: 30, staffActual: 25 });
  act('saveCatalog', { table: 'Units', id: 'unit-west', name: '模擬西區分隊', active: true, staffQuota: 12, staffActual: 10 });
  assert.equal(act('dashboard').units.find(unit => unit.id === unitId).staffActual, 25);
  assert.throws(() => act('saveKitLayout', { kitId: kit.id, parts: [{ groupId: 'group-light', basis: 'HEAD', q1: 1, q2: 1, q3: 1 }] }), /人數基準/);
  act('saveKitLayout', { kitId: kit.id, parts: [
    { groupId: 'group-light', basis: 'ACTUAL', perPeople: 2, q1: 1, q2: 1, q3: 1 },
    { groupId: 'group-carabiner', basis: 'QUOTA', q1: 0, q2: 1, q3: 2 },
    { groupId: 'group-rope', q1: 1, q2: 1, q3: 2 }] }, role.INSTRUCTOR);
  const parts = act('dashboard').kitParts.filter(part => part.kitId === kit.id);
  assert.deepEqual(parts.map(part => [part.basis, part.perPeople]), [['ACTUAL', 2], ['QUOTA', 1], ['', '']]);

  act('saveDemand', { year, kitId: kit.id, quantity: 3, choices: {} }, role.UNIT);
  act('saveDemand', { year, unitId: 'unit-west', kitId: kit.id, quantity: 2, choices: {} }, role.PROCUREMENT);
  const plan = act('savePlan', { year, name: '模擬人數採購', budget: 10000000 }, role.PROCUREMENT);
  assert.throws(() => act('savePlanKit', { planId: plan.id, version: plan.version, kitId: kit.id, level: 3, quantity: 1 }), /請指定單位/);
  const imported = act('importPlanKits', { planId: plan.id, version: plan.version, kitId: kit.id });
  assert.equal(imported.imported, 2);
  const lines = act('dashboard').planKits.filter(line => line.planId === plan.id);
  assert.deepEqual(lines.map(line => [line.unitId, line.level, line.quantity]).sort(), [['unit-east', 3, 1], ['unit-west', 2, 1]]);
  assert.equal(act('importPlanKits', { planId: plan.id, version: imported.version, kitId: kit.id }).imported, 2);
  assert.equal(act('dashboard').planKits.filter(line => line.planId === plan.id).length, 2);
  // 頭燈：東區實際 25 人每 2 人 1 支→13、西區實際 10 人→5，共 18；鉤環：東區編制 30×2＝60、西區編制 12×1＝12，共 72；主繩 2＋1＝3。
  let current = act('dashboard').plans.find(entry => entry.id === plan.id);
  const pick = (equipmentId, quantity) => { current = act('selectItem', { planId: plan.id, version: current.version, equipmentId, quantity, unitPrice: 1 }); };
  pick('equipment-light-a', 18);
  pick('equipment-carabiner', 71);
  pick('equipment-rope-a', 3);
  assert.throws(() => act('confirmPlan', { planId: plan.id, version: current.version }), /繩索救援鉤環」72 個，目前選品 71 個/);
  pick('equipment-light-a', 17);
  pick('equipment-carabiner', 72);
  assert.throws(() => act('confirmPlan', { planId: plan.id, version: current.version }), /個人照明」18 支，目前選品 17 支/);
  pick('equipment-light-a', 18);
  assert.match(act('exportPlan', { planId: plan.id }), /第3級／模擬東區分隊/);
  assert.equal(act('confirmPlan', { planId: plan.id, version: current.version }).status, 'CONFIRMED');
  const target = memoryEnvironment({ admin: 'newadmin@example.invalid' });
  target.act('restoreBackup', { content: act('exportBackup').content });
  const restored = target.act('dashboard');
  assert.equal(restored.units.find(unit => unit.id === unitId).staffQuota, 30);
  assert.equal(restored.kitParts.find(part => part.basis === 'ACTUAL').perPeople, 2);
  assert.equal(restored.planKits.filter(line => line.unitId).length, 2);
});

test('系統、組合、選項、器材與品項都有選填備註', () => {
  const { act } = fresh();
  const group = act('saveCatalog', { table: 'Groups', name: '模擬主繩', measure: '公尺', active: true, note: '靜力繩' }, role.INSTRUCTOR);
  assert.equal(group.note, '靜力繩');
  assert.equal(act('saveCatalog', { table: 'Groups', id: group.id, name: '模擬主繩', measure: '公尺', active: true }).note, '靜力繩');
  assert.equal(act('saveCatalog', { table: 'Groups', id: group.id, name: '模擬主繩', measure: '公尺', active: true, note: '' }).note, '');
  assert.throws(() => act('saveCatalog', { table: 'Groups', id: group.id, name: '模擬主繩', measure: '公尺', active: true, note: '長'.repeat(501) }), /備註/);
  const item = act('saveCatalog', { table: 'Equipment', groupId: group.id, name: '主繩', brand: '模擬甲牌', model: 'S-11', price: 100, active: true, note: '11 mm' });
  assert.equal(item.note, '11 mm');
  const kit = act('saveKit', { name: '模擬備註系統', active: true, note: '常年訓練用' });
  act('saveKitLayout', { kitId: kit.id, parts: [{ groupId: group.id, q1: 1, q2: 1, q3: 1, note: '主確保分開' }, { name: '提拉組合', q1: 0, q2: 1, q3: 1, note: '擇一' }] });
  const lift = act('dashboard').kitParts.find(part => part.name === '提拉組合');
  const option = act('saveKitOption', { partId: lift.id, name: '選項一', active: true, note: '需充電', items: [{ groupId: 'group-fan', quantity: 1 }] });
  const target = memoryEnvironment({ admin: 'newadmin@example.invalid' });
  target.act('restoreBackup', { content: act('exportBackup').content });
  const restored = target.act('dashboard');
  assert.deepEqual([restored.kits.find(entry => entry.id === kit.id).note, restored.kitParts.map(part => part.note).join('／'),
    restored.kitOptions.find(entry => entry.id === option.id).note, restored.equipment.find(entry => entry.id === item.id).note], ['常年訓練用', '主確保分開／擇一', '需充電', '11 mm']);
});

test('品項可設標籤與顏色清單，顏色依序對應第 1、2、3…色', () => {
  const { act } = fresh();
  const item = act('saveCatalog', { table: 'Equipment', groupId: 'group-rope', name: '模擬主繩', brand: '模擬甲牌', model: 'K-50', price: 100, active: true,
    tags: ['靜力繩', '高處救援'], colors: ['紅', '藍', '黃', '紅', '螢光綠'] }, role.INSTRUCTOR);
  assert.deepEqual([item.tag, item.colors], ['靜力繩、高處救援', '紅、藍、黃、螢光綠']);
  const kept = act('saveCatalog', { table: 'Equipment', id: item.id, name: '模擬主繩', brand: '模擬甲牌', model: 'K-50', price: 120, active: true });
  assert.deepEqual([kept.tag, kept.colors, kept.price], ['靜力繩、高處救援', '紅、藍、黃、螢光綠', 120]);
  assert.equal(act('saveCatalog', { table: 'Equipment', id: item.id, name: '模擬主繩', brand: '模擬甲牌', model: 'K-50', price: 120, active: true, colors: [] }).colors, '');
  assert.throws(() => act('saveCatalog', { table: 'Equipment', id: item.id, name: '模擬主繩', brand: '模擬甲牌', model: 'K-50', price: 120, active: true, colors: ['紅、藍'] }), /顏色名稱/);
  assert.throws(() => act('saveCatalog', { table: 'Equipment', id: item.id, name: '模擬主繩', brand: '模擬甲牌', model: 'K-50', price: 120, active: true, colors: Array.from({ length: 21 }, (_, i) => '色' + i) }), /最多 20 種/);
  act('saveCatalog', { table: 'Equipment', id: item.id, name: '模擬主繩', brand: '模擬甲牌', model: 'K-50', price: 120, active: true, colors: ['橘', '黑'] });
  const target = memoryEnvironment({ admin: 'newadmin@example.invalid' });
  target.act('restoreBackup', { content: act('exportBackup').content });
  const restored = target.act('dashboard').equipment.find(entry => entry.id === item.id);
  assert.deepEqual([restored.tag, restored.colors], ['靜力繩、高處救援', '橘、黑']);
});

test('一個品項可屬於多個器材，採購時指定群組，已採購的群組不可移除', () => {
  const { act } = fresh();
  const item = act('saveCatalog', { table: 'Equipment', groupIds: ['group-rope', 'group-carabiner', 'group-rope'], name: '模擬多用途繩', brand: '模擬丁牌', model: 'M-1', price: 100, active: true }, role.INSTRUCTOR);
  assert.equal(item.groupId, 'group-rope、group-carabiner');
  assert.equal(act('saveCatalog', { table: 'Equipment', id: item.id, name: '模擬多用途繩', brand: '模擬丁牌', model: 'M-1', price: 120, active: true }).groupId, 'group-rope、group-carabiner');
  assert.throws(() => act('saveCatalog', { table: 'Equipment', groupIds: ['group-pulley', 'group-carabiner'], name: '模擬重複', brand: '模擬丁牌', model: 'M-1', price: 1, active: true }), /相同品牌及型號/);
  assert.throws(() => act('deleteCatalog', { table: 'Groups', id: 'group-carabiner' }), /品項/);
  const plan = act('savePlan', { year, name: '模擬多群組採購', budget: 100000 }, role.PROCUREMENT);
  assert.throws(() => act('selectItem', { planId: plan.id, version: plan.version, equipmentId: item.id, quantity: 2, unitPrice: 100 }), /屬於多個器材/);
  assert.throws(() => act('selectItem', { planId: plan.id, version: plan.version, equipmentId: item.id, groupId: 'group-pulley', quantity: 2, unitPrice: 100 }), /屬於多個器材/);
  const picked = act('selectItem', { planId: plan.id, version: plan.version, equipmentId: item.id, groupId: 'group-carabiner', quantity: 2, unitPrice: 100 });
  assert.equal(act('dashboard').items.find(entry => entry.planId === plan.id).groupId, 'group-carabiner');
  assert.throws(() => act('moveEquipment', { id: item.id, from: 'group-carabiner', groupId: '' }), /已用於採購選品，無法移出「繩索救援鉤環」/);
  assert.equal(act('moveEquipment', { id: item.id, from: 'group-rope', groupId: 'group-pulley' }).groupId, 'group-carabiner、group-pulley');
  assert.equal(act('moveEquipment', { id: item.id, from: '', groupId: 'group-light' }).groupId, 'group-carabiner、group-pulley、group-light');
  assert.equal(act('dashboard', {}, role.UNIT).equipment.some(entry => entry.id === item.id), true);
  act('selectItem', { planId: plan.id, version: picked.version, equipmentId: item.id, groupId: 'group-carabiner', quantity: 0 });
  assert.equal(act('saveCatalog', { table: 'Equipment', id: item.id, groupIds: [], name: '模擬多用途繩', brand: '模擬丁牌', model: 'M-1', price: 120, active: true }).groupId, '');
  act('saveCatalog', { table: 'Equipment', id: item.id, groupIds: ['group-rope', 'group-pulley'], name: '模擬多用途繩', brand: '模擬丁牌', model: 'M-1', price: 120, active: true });
  const target = memoryEnvironment({ admin: 'newadmin@example.invalid' });
  target.act('restoreBackup', { content: act('exportBackup').content });
  assert.equal(target.act('dashboard').equipment.find(entry => entry.id === item.id).groupId, 'group-rope、group-pulley');
});

test('有耗材的器材可分開採購全套、只買耗材或只買主件', () => {
  const { act } = fresh();
  assert.throws(() => act('saveCatalog', { table: 'Groups', name: '模擬膠帶', measure: '個', active: true, baseName: '膠帶台', consumables: [] }, role.INSTRUCTOR), /同時填寫主件與耗材/);
  const tape = act('saveCatalog', { table: 'Groups', name: '模擬膠帶', measure: '個', active: true, baseName: '膠帶台', consumables: [{ name: '膠帶' }] }, role.INSTRUCTOR);
  const item = act('saveCatalog', { table: 'Equipment', groupIds: [tape.id], name: '封箱膠帶組', brand: '模擬戊牌', model: 'T-1', price: 300, basePrice: 220, refillPrice: 80, active: true }, role.INSTRUCTOR);
  assert.equal(item.refillPrice, 80);
  assert.throws(() => act('saveCatalog', { table: 'Equipment', groupIds: [tape.id], name: '封箱膠帶組', brand: '模擬戊牌', model: 'T-2', price: 1, refillPrice: -1, active: true }), /耗材參考單價/);
  // 同一單位同年可分別填全套與只買耗材；沒有耗材設定的群組不能只買耗材。
  act('saveRecommendation', { unitId, groupId: tape.id, quantity: 1 }, role.INSTRUCTOR);
  assert.throws(() => act('saveDemand', { year, groupId: tape.id, quantity: 2 }, role.UNIT), /超量理由/);
  act('saveDemand', { year, groupId: tape.id, quantity: 1 }, role.UNIT);
  const refill = act('saveDemand', { year, groupId: tape.id, quantity: 10, scope: 'REFILL' }, role.UNIT);
  assert.equal(refill.recommendedQuantity, '');
  act('saveDemand', { year, groupId: tape.id, quantity: 12, scope: 'REFILL' }, role.UNIT);
  assert.throws(() => act('saveDemand', { year, groupId, quantity: 1, scope: 'REFILL' }, role.UNIT), /沒有設定耗材/);
  assert.throws(() => act('saveDemand', { year, groupId: tape.id, quantity: 1, scope: 'ALL' }, role.UNIT), /購買內容有誤/);
  const summary = act('dashboard').demandSummary.filter(entry => entry.groupId === tape.id);
  assert.equal(JSON.stringify(summary.map(entry => [entry.scope, entry.quantity]).sort()), JSON.stringify([['', 1], ['REFILL', 12]]));
  // 採購時同一群組可分別選全套、只買耗材與只買主件；系統需要量只計全套。
  let plan = act('savePlan', { year, name: '模擬耗材採購', budget: 100000 }, role.PROCUREMENT);
  plan = act('selectItem', { planId: plan.id, version: plan.version, equipmentId: item.id, quantity: 1, unitPrice: 300 });
  plan = act('selectItem', { planId: plan.id, version: plan.version, equipmentId: item.id, quantity: 12, unitPrice: 80, scope: 'REFILL' });
  plan = act('selectItem', { planId: plan.id, version: plan.version, equipmentId: item.id, quantity: 2, unitPrice: 220, scope: 'BASE' });
  const items = act('dashboard').items.filter(entry => entry.planId === plan.id);
  assert.equal(items.length, 3);
  assert.equal(items.find(entry => entry.scope === 'REFILL').itemLabel, '模擬戊牌 T-1（封箱膠帶組）（只買耗材：膠帶）');
  assert.match(act('exportPlan', { planId: plan.id }), /只買主件：膠帶台/);
  assert.throws(() => act('saveCatalog', { table: 'Groups', id: tape.id, name: '模擬膠帶', measure: '個', active: true, baseName: '' }, role.INSTRUCTOR), /無法取消耗材設定/);
  plan = act('selectItem', { planId: plan.id, version: plan.version, equipmentId: item.id, quantity: 0, scope: 'BASE' });
  assert.equal(act('dashboard').items.filter(entry => entry.planId === plan.id).length, 2);
  // 備份還原保留主件、耗材設定與購買內容。
  const target = memoryEnvironment({ admin: 'newadmin@example.invalid' });
  target.act('restoreBackup', { content: act('exportBackup').content });
  const restored = target.act('dashboard');
  assert.equal(JSON.parse(restored.groups.find(entry => entry.id === tape.id).consumables)[0].name, '膠帶');
  assert.equal(restored.equipment.find(entry => entry.id === item.id).basePrice, 220);
  assert.equal(restored.items.filter(entry => entry.planId === plan.id && entry.scope === 'REFILL').length, 1);
});

test('品項種類：單價 1 萬元以上自動為財產，未滿 1 萬元選物品－消耗品或非消耗品', () => {
  const { act } = fresh();
  const base = { table: 'Equipment', groupIds: [groupId], name: '模擬種類器材', brand: '模擬庚牌', active: true };
  // 單價 1 萬元以上不論選什麼都存為財產。
  const property = act('saveCatalog', { ...base, model: 'K-1', price: 10000, category: 'CONSUMABLE' }, role.INSTRUCTOR);
  assert.equal(property.category, 'PROPERTY');
  const consumable = act('saveCatalog', { ...base, model: 'K-2', price: 9999, category: 'CONSUMABLE' }, role.INSTRUCTOR);
  assert.equal(consumable.category, 'CONSUMABLE');
  assert.throws(() => act('saveCatalog', { ...base, model: 'K-3', price: 500, category: 'PROPERTY' }, role.INSTRUCTOR), /未滿 1 萬元/);
  assert.throws(() => act('saveCatalog', { ...base, model: 'K-3', price: 500, category: 'ASSET' }, role.INSTRUCTOR), /品項種類有誤/);
  // 單價未填（0）時可先手動標為財產；之後填未滿 1 萬元的單價須改選物品種類。
  const unknown = act('saveCatalog', { ...base, model: 'K-4', price: 0, category: 'PROPERTY' }, role.INSTRUCTOR);
  assert.equal(unknown.category, 'PROPERTY');
  assert.throws(() => act('saveCatalog', { ...base, id: unknown.id, model: 'K-4', price: 800 }, role.INSTRUCTOR), /未滿 1 萬元/);
  assert.equal(act('saveCatalog', { ...base, id: unknown.id, model: 'K-4', price: 800, category: 'DURABLE' }, role.INSTRUCTOR).category, 'DURABLE');
  // 原有器材不帶種類時保留舊值；採購 CSV 以實際採購單價判斷是否為財產。
  assert.equal(act('saveCatalog', { ...base, id: consumable.id, model: 'K-2', price: 9000 }, role.INSTRUCTOR).category, 'CONSUMABLE');
  let plan = act('savePlan', { year, name: '模擬種類採購', budget: 1000000 }, role.PROCUREMENT);
  plan = act('selectItem', { planId: plan.id, version: plan.version, equipmentId: consumable.id, quantity: 1, unitPrice: 12000 });
  assert.match(act('exportPlan', { planId: plan.id }), /"財產"\r?$/m);
  plan = act('selectItem', { planId: plan.id, version: plan.version, equipmentId: consumable.id, quantity: 1, unitPrice: 9000 });
  assert.match(act('exportPlan', { planId: plan.id }), /"物品－消耗品"\r?$/m);
  const target = memoryEnvironment({ admin: 'newadmin@example.invalid' });
  target.act('restoreBackup', { content: act('exportBackup').content });
  assert.equal(target.act('dashboard').equipment.find(entry => entry.id === property.id).category, 'PROPERTY');
});

test('器材以品牌＋型號為主，副廠可只填名稱，規格選填', () => {
  const { act } = fresh();
  const base = { table: 'Equipment', groupIds: [groupId], price: 100, active: true };
  // 品牌＋型號即可，不必填名稱；規格選填。
  const branded = act('saveCatalog', { ...base, brand: '模擬辛牌', model: 'S-1', spec: '10.5 mm × 50 m' }, role.INSTRUCTOR);
  assert.equal(branded.name, '');
  assert.equal(branded.spec, '10.5 mm × 50 m');
  // 副廠沒有品牌型號時只填名稱；兩者都沒有時拒絕。
  const generic = act('saveCatalog', { ...base, name: '副廠防滑繩套' }, role.INSTRUCTOR);
  assert.equal(generic.brand + generic.model, '');
  assert.throws(() => act('saveCatalog', { ...base, brand: '只有品牌' }, role.INSTRUCTOR), /品牌與型號；副廠/);
  assert.throws(() => act('saveCatalog', { ...base, spec: '只有規格' }, role.INSTRUCTOR), /品牌與型號；副廠/);
  assert.throws(() => act('saveCatalog', { ...base, brand: '模擬辛牌', model: 'S-1', name: '另一個名稱' }, role.INSTRUCTOR), /相同品牌及型號/);
  assert.throws(() => act('saveCatalog', { ...base, name: '副廠防滑繩套' }, role.INSTRUCTOR), /相同品牌及型號（或名稱）/);
  assert.throws(() => act('saveCatalog', { ...base, brand: '模擬辛牌', model: 'S-2', spec: 'x'.repeat(201) }, role.INSTRUCTOR), /規格/);
  // 兩筆只填名稱的器材名稱不同時可並存；編輯時不帶規格則保留。
  act('saveCatalog', { ...base, name: '副廠水帶套' }, role.INSTRUCTOR);
  assert.equal(act('saveCatalog', { ...base, id: branded.id, brand: '模擬辛牌', model: 'S-1', name: '主繩' }, role.INSTRUCTOR).spec, '10.5 mm × 50 m');
  // 採購品項名稱以品牌＋型號為主、名稱附在括號；只有名稱時直接用名稱。
  let plan = act('savePlan', { year, name: '模擬名稱採購', budget: 100000 }, role.PROCUREMENT);
  plan = act('selectItem', { planId: plan.id, version: plan.version, equipmentId: branded.id, quantity: 1, unitPrice: 100 });
  assert.equal(act('dashboard').items.find(entry => entry.planId === plan.id).itemLabel, '模擬辛牌 S-1（主繩）');
  plan = act('selectItem', { planId: plan.id, version: plan.version, equipmentId: generic.id, quantity: 1, unitPrice: 100 });
  assert.equal(act('dashboard').items.find(entry => entry.planId === plan.id).itemLabel, '副廠防滑繩套');
  const target = memoryEnvironment({ admin: 'newadmin@example.invalid' });
  target.act('restoreBackup', { content: act('exportBackup').content });
  const restored = target.act('dashboard').equipment;
  assert.equal(restored.find(entry => entry.id === generic.id).name, '副廠防滑繩套');
  assert.equal(restored.find(entry => entry.id === branded.id).spec, '10.5 mm × 50 m');
});

test('消防單位可設上級單位（大隊轄下分隊）並由管理員拖拉排序', () => {
  const { act } = fresh();
  const unit = (name, parentId = '') => act('saveCatalog', { table: 'Units', name, active: true, parentId });
  const brigade = unit('模擬第一大隊');
  const squad = unit('模擬一大隊甲分隊', brigade.id);
  assert.equal(squad.parentId, brigade.id);
  // 既有單位改隸屬大隊；編輯時未帶上級單位則保留。
  assert.equal(act('saveCatalog', { table: 'Units', id: unitId, name: '模擬東區分隊', active: true, parentId: brigade.id }).parentId, brigade.id);
  assert.equal(act('saveCatalog', { table: 'Units', id: unitId, name: '模擬東區分隊', active: true }).parentId, brigade.id);
  // 不可隸屬自己、自己的下轄單位或不存在的單位。
  assert.throws(() => act('saveCatalog', { table: 'Units', id: brigade.id, name: '模擬第一大隊', active: true, parentId: brigade.id }), /自己或自己的下轄單位/);
  assert.throws(() => act('saveCatalog', { table: 'Units', id: brigade.id, name: '模擬第一大隊', active: true, parentId: squad.id }), /自己或自己的下轄單位/);
  assert.throws(() => unit('模擬孤兒分隊', 'missing'), /查無上級單位/);
  // 有下轄單位的大隊不可刪除；可清空上級單位。
  assert.throws(() => act('deleteCatalog', { table: 'Units', id: brigade.id }), /下轄單位/);
  assert.equal(act('saveCatalog', { table: 'Units', id: squad.id, name: '模擬一大隊甲分隊', active: true, parentId: '' }).parentId, '');
  // 排序：只有管理員，須包含全部單位。
  const ids = act('dashboard').units.map(entry => entry.id);
  const reversed = [...ids].reverse();
  assert.throws(() => act('saveUnitOrder', { ids: reversed }, role.INSTRUCTOR), /無權/);
  assert.throws(() => act('saveUnitOrder', { ids: reversed.slice(1) }), /全部單位/);
  assert.throws(() => act('saveUnitOrder', { ids: [...reversed.slice(1), reversed[1]] }), /不可重複/);
  act('saveUnitOrder', { ids: reversed });
  assert.equal(JSON.stringify(act('dashboard').units.map(entry => entry.id)), JSON.stringify(reversed));
  // 拖到其他單位底下：排序時一併改隸屬；形成循環或上級不存在時整批不套用。
  assert.throws(() => act('saveUnitOrder', { ids: reversed, parents: { [brigade.id]: unitId } }), /自己或自己的下轄單位/);
  assert.throws(() => act('saveUnitOrder', { ids: reversed, parents: { [squad.id]: 'missing' } }), /查無上級單位/);
  assert.throws(() => act('saveUnitOrder', { ids: reversed, parents: [squad.id] }), /隸屬格式/);
  assert.equal(act('dashboard').units.find(entry => entry.id === squad.id).parentId, '');
  act('saveUnitOrder', { ids: reversed, parents: { [squad.id]: brigade.id, 'unit-west': brigade.id } });
  const moved = act('dashboard').units;
  assert.equal(moved.find(entry => entry.id === squad.id).parentId, brigade.id);
  assert.equal(moved.find(entry => entry.id === 'unit-west').parentId, brigade.id);
  // 備份還原保留順序與隸屬。
  const target = memoryEnvironment({ admin: 'newadmin@example.invalid' });
  target.act('restoreBackup', { content: act('exportBackup').content });
  const restored = target.act('dashboard').units;
  assert.equal(JSON.stringify(restored.map(entry => entry.id)), JSON.stringify(reversed));
  assert.equal(restored.find(entry => entry.id === unitId).parentId, brigade.id);
  assert.equal(restored.find(entry => entry.id === squad.id).parentId, brigade.id);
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
  // 選品可超過預算，預算餘額為負數；確認採購時才須在預算內。
  const over = act('selectItem', { planId: plan.id, version: first.version, equipmentId: alternative, quantity: 4, unitPrice: 10200 });
  assert.match(act('exportPlan', { planId: plan.id }), /"40800","40000","-800"/);
  assert.throws(() => act('confirmPlan', { planId: plan.id, version: over.version }), /超過預算 800 元/);
  assert.throws(() => act('confirmPlan', { planId: plan.id, version: plan.version }), /已更新/);
  const second = act('selectItem', { planId: plan.id, version: over.version, equipmentId: alternative, quantity: 3, unitPrice: 10200 });
  assert.equal(act('dashboard').items.length, 1);
  assert.equal(act('dashboard').items[0].equipmentId, alternative);
  const lowered = act('savePlan', { planId: plan.id, version: second.version, year, name: '=模擬公式', budget: 30000 });
  assert.throws(() => act('confirmPlan', { planId: plan.id, version: lowered.version }), /超過預算 600 元/);
  const restored = act('savePlan', { planId: plan.id, version: lowered.version, year, name: '=模擬公式', budget: 40000 });
  const csv = act('exportPlan', { planId: plan.id }, role.VIEWER);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.match(csv, /"'=模擬公式"/);
  assert.match(csv, /"30600","40000","9400"/);
  assert.throws(() => act('exportPlan', { planId: plan.id }, role.UNIT), /無權/);
  const confirmed = act('confirmPlan', { planId: plan.id, version: restored.version });
  assert.equal(confirmed.status, 'CONFIRMED');
  assert.throws(() => act('selectItem', { planId: plan.id, version: confirmed.version, equipmentId: alternative, quantity: 0 }), /鎖定/);
});

test('同一器材全系統只有一個最新價格：主清冊、採購選品與估價單互相同步，已確認的採購案保留原單價', () => {
  const { act } = fresh();
  const price = () => act('dashboard').equipment.find(entry => entry.id === equipmentId).price;
  const itemPrice = planId => act('dashboard').items.find(item => item.planId === planId).unitPrice;
  let a = act('savePlan', { year, name: '模擬甲案', budget: 1000000 }, role.PROCUREMENT);
  let b = act('savePlan', { year, name: '模擬乙案', budget: 1000000 });
  let done = act('savePlan', { year, name: '模擬已確認案', budget: 1000000 });
  a = act('selectItem', { planId: a.id, version: a.version, equipmentId, quantity: 2, unitPrice: 9500 });
  b = act('selectItem', { planId: b.id, version: b.version, equipmentId, quantity: 1, unitPrice: 9500 });
  done = act('selectItem', { planId: done.id, version: done.version, equipmentId, quantity: 1, unitPrice: 9500 });
  done = act('confirmPlan', { planId: done.id, version: done.version });
  // 採購選品改單價：主清冊與其他草稿採購案同步。
  a = act('selectItem', { planId: a.id, version: a.version, equipmentId, quantity: 2, unitPrice: 9800 });
  assert.equal(price(), 9800);
  assert.equal(itemPrice(b.id), 9800);
  assert.equal(itemPrice(done.id), 9500);
  // 主清冊改單價：草稿採購案同步。
  const model = act('dashboard').equipment.find(entry => entry.id === equipmentId);
  act('saveCatalog', { table: 'Equipment', ...model, groupIds: [groupId], price: 9900 }, role.INSTRUCTOR);
  assert.equal(itemPrice(a.id), 9900);
  // 估價單新填單價為最新價格；重存相同單價不覆蓋之後的更新。
  const pdf = Buffer.from('%PDF-1.4\n模擬估價單\n').toString('base64');
  const quote = act('uploadQuote', { name: '模擬估價單.pdf', base64: pdf, equipmentIds: [equipmentId], prices: { [equipmentId]: 9700 }, operationId: 'quote-price-0001' }, role.PROCUREMENT);
  assert.equal(price(), 9700);
  assert.equal(itemPrice(b.id), 9700);
  assert.equal(act('dashboard').quoteLinks.find(link => link.quoteId === quote.id).price, 9700);
  b = act('dashboard').plans.find(plan => plan.id === b.id);
  act('selectItem', { planId: b.id, version: b.version, equipmentId, quantity: 1, unitPrice: 9600 });
  act('linkQuote', { quoteId: quote.id, equipmentIds: [equipmentId], prices: { [equipmentId]: 9700 } });
  assert.equal(price(), 9600);
  assert.throws(() => act('linkQuote', { quoteId: quote.id, equipmentIds: [equipmentId], prices: { [equipmentId]: -1 } }), /估價單價/);
  // 帶入最新價格：沒有同步過的舊選品一次改為最新價格。
  let current = act('dashboard').plans.find(plan => plan.id === a.id);
  const target = act('dashboard').equipment.find(entry => entry.id === equipmentId);
  assert.equal(itemPrice(a.id), 9600);
  const restored = memoryEnvironment({ admin: 'newadmin@example.invalid' }).act;
  restored('restoreBackup', { content: act('exportBackup').content });
  assert.equal(restored('dashboard').quoteLinks[0].price, 9700);
  current = act('refreshPlanPrices', { planId: current.id, version: current.version });
  assert.equal(current.changed, 0);
  assert.equal(target.price, 9600);
  // 單價留 0 不會覆蓋最新價格；按「帶入最新價格」後改為最新價格。
  b = act('dashboard').plans.find(plan => plan.id === b.id);
  b = act('selectItem', { planId: b.id, version: b.version, equipmentId, quantity: 1, unitPrice: 0 });
  assert.equal(price(), 9600);
  assert.equal(itemPrice(b.id), 0);
  assert.equal(act('refreshPlanPrices', { planId: b.id, version: b.version }).changed, 1);
  assert.equal(itemPrice(b.id), 9600);
});

test('不依系統建議量採購的器材可在選品時分配各單位數量，配發時帶入並可再修改', () => {
  const { act } = fresh();
  let plan = act('savePlan', { year, name: '模擬保護毯採購', budget: 1000000 }, role.PROCUREMENT);
  const pick = { equipmentId: 'equipment-pulley', unitPrice: 2500, spare: 2 };
  assert.throws(() => act('selectItem', { planId: plan.id, version: plan.version, ...pick, quantity: 26, distribution: { 'unit-east': 20, 'unit-west': 5 } }), /超過可配發數量 24/);
  assert.throws(() => act('selectItem', { planId: plan.id, version: plan.version, ...pick, quantity: 26, distribution: { 'unit-none': 1 } }), /配發單位/);
  // 選品時一併分配；之後調整數量但未送分配時保留原分配。
  plan = act('selectItem', { planId: plan.id, version: plan.version, ...pick, quantity: 26, distribution: { 'unit-east': 20, 'unit-west': 4 } });
  const item = act('dashboard').items.find(entry => entry.planId === plan.id);
  assert.deepEqual(JSON.parse(item.distribution), { 'unit-east': 20, 'unit-west': 4 });
  assert.throws(() => act('selectItem', { planId: plan.id, version: plan.version, ...pick, quantity: 20 }), /不可少於分配總數/);
  plan = act('selectItem', { planId: plan.id, version: plan.version, ...pick, quantity: 22, distribution: { 'unit-east': 16, 'unit-west': 4 } });
  plan = act('selectItem', { planId: plan.id, version: plan.version, ...pick, quantity: 26 });
  assert.deepEqual(JSON.parse(act('dashboard').items.find(entry => entry.id === item.id).distribution), { 'unit-east': 16, 'unit-west': 4 });
  act('savePlanDistribution', { planItemId: item.id, distribution: { 'unit-east': 20, 'unit-west': 4 } });
  plan = act('dashboard').plans.find(entry => entry.id === plan.id);
  const units = [{ unitId: 'unit-east', quantity: 18 }, { unitId: 'unit-west', quantity: 4 }];
  assert.throws(() => act('allocateUnits', { planItemId: item.id, date: '2026-12-01', operationId: 'dist-op-000001', units }), /須已確認/);
  plan = act('confirmPlan', { planId: plan.id, version: plan.version });
  // 配發時可修改帶入的數量（東區先發 18）；重送同一交易不重複配發。
  assert.equal(act('allocateUnits', { planItemId: item.id, date: '2026-12-01', operationId: 'dist-op-000001', units }).quantity, 22);
  assert.equal(act('allocateUnits', { planItemId: item.id, date: '2026-12-01', operationId: 'dist-op-000001', units }).quantity, 22);
  assert.equal(act('dashboard').history.filter(entry => entry.planItemId === item.id).reduce((sum, entry) => sum + entry.quantity, 0), 22);
  assert.throws(() => act('allocateUnits', { planItemId: item.id, date: '2026-12-01', operationId: 'dist-op-000002', units: [{ unitId: 'unit-east', quantity: 3 }] }), /超過尚可配發/);
  assert.throws(() => act('allocateUnits', { planItemId: item.id, date: '2026-12-01', operationId: 'dist-op-000003', units: [{ unitId: 'unit-east', quantity: 0 }] }), /至少為一個單位/);
  // 備份保留分配；清空分配即改回依系統需要量。
  const target = memoryEnvironment({ admin: 'newadmin@example.invalid' });
  target.act('restoreBackup', { content: act('exportBackup').content });
  assert.deepEqual(JSON.parse(target.act('dashboard').items.find(entry => entry.id === item.id).distribution), { 'unit-east': 20, 'unit-west': 4 });
  act('savePlanDistribution', { planItemId: item.id, distribution: {} });
  assert.equal(act('dashboard').items.find(entry => entry.id === item.id).distribution, '');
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

test('草稿依系統需要及分配重算備品，選品能整批編輯與排序', () => {
  const { act } = fresh();
  const kit = act('saveKit', { name: '模擬分配矩陣', active: true });
  act('saveKitLayout', { kitId: kit.id, parts: [{ groupId, q1: 3, q2: 3, q3: 3 }] });
  let plan = act('savePlan', { year, name: '模擬工作表採購', budget: 100000 });
  const request = () => ({ planId: plan.id, version: plan.version });
  plan = act('selectItem', { ...request(), equipmentId, quantity: 10, unitPrice: 100, spareMode: 'AUTO' });
  const items = () => act('dashboard').items.filter(item => item.planId === plan.id);
  assert.equal(items()[0].spare, 0);
  plan = act('savePlanKit', { ...request(), kitId: kit.id, level: 1, quantity: 2, unitId });
  assert.equal(items()[0].spare, 4);
  plan = act('selectItem', { ...request(), equipmentId: 'equipment-pulley', quantity: 8, unitPrice: 2500, distribution: { 'unit-west': 5 } });
  assert.equal(items()[1].spare, 3);
  const [rope, pulley] = items();
  assert.throws(() => act('editPlanItems', { ...request(), entries: [{ id: rope.id, quantity: 9 }, { id: pulley.id, quantity: 4 }] }), /不可少於分配總數/);
  assert.deepEqual(items().map(item => item.quantity), [10, 8]);
  plan = act('editPlanItems', { ...request(), entries: [{ id: rope.id, quantity: 9, unitPrice: 110 }, { id: pulley.id, quantity: 7 }] });
  assert.deepEqual(items().map(item => [item.quantity, item.spare, item.unitPrice]), [[9, 3, 110], [7, 2, 2500]]);
  assert.throws(() => act('reorderPlanItems', { ...request(), ids: [rope.id, 'outside'] }), /其他採購案/);
  plan = act('reorderPlanItems', { ...request(), ids: [pulley.id, rope.id] });
  assert.deepEqual(items().map(item => item.id), [pulley.id, rope.id]);
  const target = memoryEnvironment({ admin: 'newadmin@example.invalid' });
  target.act('restoreBackup', { content: act('exportBackup').content });
  assert.deepEqual(target.act('dashboard').items.filter(item => item.planId === plan.id).map(item => item.id), [pulley.id, rope.id]);
  plan = act('confirmPlan', request());
  assert.throws(() => act('reorderPlanItems', { ...request(), ids: [rope.id, pulley.id] }), /已確認/);
});

test('備品可多買，記錄發到分隊或存入局倉庫，倉庫備品可再調撥到分隊', () => {
  const { act } = fresh();
  const kit = act('saveKit', { name: '模擬備品系統', active: true }, role.INSTRUCTOR);
  act('saveKitLayout', { kitId: kit.id, parts: [{ groupId, q1: 2, q2: 2, q3: 2 }] }, role.INSTRUCTOR);
  let plan = act('savePlan', { year, name: '模擬備品採購', budget: 1000000 }, role.PROCUREMENT);
  plan = act('savePlanKit', { planId: plan.id, version: plan.version, kitId: kit.id, level: 1, quantity: 1, unitId });
  assert.throws(() => act('selectItem', { planId: plan.id, version: plan.version, equipmentId, quantity: 3, unitPrice: 100, spare: 4 }), /其中備品數量/);
  // 系統需要 2 條；採購 3 條其中備品 2 條時，非備品只有 1 條，不足。
  plan = act('selectItem', { planId: plan.id, version: plan.version, equipmentId, quantity: 3, unitPrice: 100, spare: 2 });
  assert.throws(() => act('confirmPlan', { planId: plan.id, version: plan.version }), /目前選品 1 公尺（已扣除備品）/);
  plan = act('selectItem', { planId: plan.id, version: plan.version, equipmentId, quantity: 5, unitPrice: 100, spare: 3 });
  assert.match(act('exportPlan', { planId: plan.id }), /"500","1000000","999500","3"/);
  plan = act('confirmPlan', { planId: plan.id, version: plan.version });
  const item = act('dashboard').items.find(entry => entry.planId === plan.id);
  const give = (kind, quantity, unit, id) => act('allocate', { planItemId: item.id, kind, unitId: unit, quantity, date, operationId: 'mock-spare-' + id });
  // 一般配發只能用非備品的 2 條；備品 3 條可發到分隊或存入局倉庫。
  give('', 2, unitId, 'regular');
  assert.throws(() => give('', 1, unitId, 'regular-more'), /超過尚可配發數量/);
  give('SPARE', 1, 'unit-west', 'spare-unit');
  assert.throws(() => give('TRANSFER', 1, unitId, 'too-early'), /局倉庫現有的備品/);
  const stored = give('STORE', 2, undefined, 'store');
  assert.equal(stored.unitId, '');
  assert.equal(stored.unitName, '局倉庫');
  assert.throws(() => give('SPARE', 1, unitId, 'spare-more'), /超過這項選品的備品數/);
  assert.throws(() => give('BORROW', 1, unitId, 'bad'), /配發用途有誤/);
  // 局倉庫的備品再調撥到東區分隊；有調撥時不能刪除存入紀錄。
  const transfer = give('TRANSFER', 1, unitId, 'transfer');
  assert.throws(() => give('TRANSFER', 2, unitId, 'transfer-more'), /局倉庫現有的備品/);
  assert.throws(() => act('deleteAllocation', { id: stored.id }), /先刪除調撥紀錄/);
  const unitHistory = act('dashboard', {}, role.UNIT).history;
  assert.equal(JSON.stringify(unitHistory.map(entry => [entry.kind, entry.quantity]).sort()), JSON.stringify([['', 2], ['TRANSFER', 1]]));
  // 備份還原保留備品數與配發用途。
  const target = memoryEnvironment({ admin: 'newadmin@example.invalid' });
  target.act('restoreBackup', { content: act('exportBackup').content });
  const restored = target.act('dashboard');
  assert.equal(restored.items.find(entry => entry.id === item.id).spare, 3);
  assert.equal(restored.history.find(entry => entry.id === stored.id).unitName, '局倉庫');
  act('deleteAllocation', { id: transfer.id });
  assert.equal(act('deleteAllocation', { id: stored.id }).id, stored.id);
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
  assert.deepEqual(to.act('dashboard').recommendations.length, from.act('dashboard').recommendations.length);
  assert.deepEqual(to.act('dashboard').stocks, from.act('dashboard').stocks);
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

test('個人裝備依所選單位實際人數配發，權限、庫存及紀錄整批一致', () => {
  const { act } = fresh();
  act('saveCatalog', { table: 'Groups', id: groupId, name: '模擬手套', measure: '雙', active: true, tags: ['個人裝備'] });
  const standard = { groupId, perPerson: 2 };
  assert.throws(() => act('savePersonalRate', standard, role.UNIT), /無權/);
  act('savePersonalRate', standard, role.INSTRUCTOR);
  const units = [{ id: unitId, people: 2 }, { id: 'unit-west', people: 3 }];
  for (const unit of units) act('saveCatalog', { table: 'Units', id: unit.id, name: '模擬' + unit.id, active: true, staffActual: unit.people });
  const plan = act('savePlan', { year, name: '模擬個裝', budget: 1000 });
  const next = act('selectItem', { planId: plan.id, version: plan.version, equipmentId, quantity: 10, unitPrice: 10 });
  act('confirmPlan', { planId: plan.id, version: next.version });
  const payload = { planItemId: act('dashboard').items[0].id, perPerson: 2, units, date, operationId: 'mock-personal-batch' };
  assert.throws(() => act('allocatePersonal', payload, role.INSTRUCTOR), /無權/);
  assert.throws(() => act('allocatePersonal', { ...payload, units: [units[0], units[0]] }), /不可重複/);
  assert.throws(() => act('allocatePersonal', { ...payload, units: [units[0], { ...units[1], people: 9 }] }), /核對/);
  assert.equal(act('dashboard').history.length, 0);
  assert.equal(act('allocatePersonal', payload).quantity, 10);
  act('allocatePersonal', payload);
  assert.deepEqual(Array.from(act('dashboard').history, entry => entry.quantity), [4, 6]);
  assert.throws(() => act('allocatePersonal', { ...payload, operationId: 'second-personal-batch' }), /超過尚可/);
});

// 應用程式在獨立環境執行，回傳物件以 JSON 比較內容。
const same = (actual, expected) => assert.equal(JSON.stringify(actual), JSON.stringify(expected));

test('建議配發大清冊一次儲存多個單位與系統的等級，0 代表不配發', () => {
  const { act } = fresh();
  const rope = act('saveKit', { name: '模擬繩索系統', active: true }, role.INSTRUCTOR);
  const car = act('saveKit', { name: '模擬車禍系統', active: true }, role.INSTRUCTOR);
  const changes = [{ unitId: 'unit-east', kitId: rope.id, level: 2 }, { unitId: 'unit-west', kitId: rope.id, level: 3 }, { unitId: 'unit-east', kitId: car.id, level: 1 }];
  assert.throws(() => act('saveKitRecommendations', { changes }, role.PROCUREMENT), /無權/);
  same(act('saveKitRecommendations', { changes }, role.INSTRUCTOR), { saved: 3, removed: 0 });
  const levels = () => act('dashboard').recommendations.filter(entry => entry.kitId).map(entry => [entry.unitId, entry.kitId, entry.quantity]).sort().join(';');
  assert.equal(levels(), [['unit-east', car.id, 1], ['unit-east', rope.id, 2], ['unit-west', rope.id, 3]].sort().join(';'));
  // 改等級沿用同一筆建議；0 刪除建議；整批驗證失敗時都不套用。
  const before = act('dashboard').recommendations.find(entry => entry.unitId === 'unit-east' && entry.kitId === rope.id).id;
  same(act('saveKitRecommendations', { changes: [{ unitId: 'unit-east', kitId: rope.id, level: 3 }, { unitId: 'unit-west', kitId: rope.id, level: 0 }, { unitId: 'unit-west', kitId: car.id, level: 0 }] }),
    { saved: 1, removed: 1 });
  assert.equal(act('dashboard').recommendations.find(entry => entry.unitId === 'unit-east' && entry.kitId === rope.id).id, before);
  assert.equal(levels(), [['unit-east', car.id, 1], ['unit-east', rope.id, 3]].sort().join(';'));
  assert.throws(() => act('saveKitRecommendations', { changes: [{ unitId: 'unit-west', kitId: car.id, level: 2 }, { unitId: 'unit-west', kitId: car.id, level: 1 }] }), /不可重複/);
  assert.throws(() => act('saveKitRecommendations', { changes: [{ unitId: 'unit-west', kitId: car.id, level: 2 }, { unitId: 'unit-west', kitId: rope.id, level: 4 }] }), /建議等級/);
  assert.equal(act('dashboard').recommendations.some(entry => entry.unitId === 'unit-west' && entry.kitId === car.id), false);
  assert.equal(act('dashboard').audit[0].action, 'SAVE_KIT_RECOMMENDATIONS');
  // 分隊以等級填報時沿用大清冊設定的建議等級。
  assert.equal(act('saveDemand', { year, kitId: car.id, quantity: 1 }, role.UNIT).recommendedQuantity, 1);
});

test('個人裝備配發標準可設組合並一次儲存，管理員可標定單位地圖位置，備份保留兩者', () => {
  const { act } = fresh();
  const mask = act('saveCatalog', { table: 'Groups', name: '模擬半面罩', measure: '個', active: true, tags: ['個人裝備'] });
  const filter = act('saveCatalog', { table: 'Groups', name: '模擬濾罐', measure: '組', active: true, tags: ['個人裝備'] });
  const entries = [{ groupId: mask.id, perPerson: 1, personalSet: '呼吸防護組' }, { groupId: filter.id, perPerson: '', personalSet: '呼吸防護組' }];
  assert.throws(() => act('savePersonalStandards', { entries }, role.PROCUREMENT), /無權/);
  assert.throws(() => act('savePersonalStandards', { entries: [{ groupId: 'group-rope', perPerson: 1, personalSet: '' }] }, role.INSTRUCTOR), /不是個人裝備/);
  same(act('savePersonalStandards', { entries }, role.INSTRUCTOR), { count: 2 });
  const groups = () => act('dashboard').groups.filter(group => [mask.id, filter.id].includes(group.id)).map(group => [group.perPerson, group.personalSet]);
  same(groups(), [[1, '呼吸防護組'], ['', '呼吸防護組']]);
  // 修改群組名稱等清冊資料時保留每人配發量與組合。
  act('saveCatalog', { table: 'Groups', id: mask.id, name: '模擬半面罩A', measure: '個', active: true, tags: ['個人裝備'] });
  same(groups()[0], [1, '呼吸防護組']);

  assert.throws(() => act('saveUnitLocation', { id: 'unit-east', lat: 23.99, lng: 121.6 }, role.INSTRUCTOR), /無權/);
  assert.throws(() => act('saveUnitLocation', { id: 'unit-east', lat: 23.99, lng: '' }), /同時填寫/);
  assert.throws(() => act('saveUnitLocation', { id: 'unit-east', lat: 40, lng: 121.6 }), /緯度/);
  act('saveUnitLocation', { id: 'unit-east', lat: 23.9812345, lng: 121.6075 });
  const east = () => act('dashboard').units.find(unit => unit.id === 'unit-east');
  same([east().lat, east().lng], [23.98123, 121.6075]);
  // 編輯單位其他欄位時保留位置；清空後恢復預設。
  act('saveCatalog', { table: 'Units', id: 'unit-east', name: '模擬東區分隊', active: true, staffActual: 8 });
  same([east().lat, east().lng], [23.98123, 121.6075]);
  const target = memoryEnvironment({ admin: 'restoreadmin@example.invalid' });
  target.act('restoreBackup', { content: act('exportBackup').content });
  same(target.act('dashboard').units.find(unit => unit.id === 'unit-east').lat, 23.98123);
  same(target.act('dashboard').groups.find(group => group.id === mask.id).personalSet, '呼吸防護組');
  const tampered = JSON.parse(act('exportBackup').content);
  tampered.data.Units.find(unit => unit.id === 'unit-east').lng = '';
  assert.throws(() => memoryEnvironment({ admin: 'x@example.invalid' }).act('restoreBackup', { content: JSON.stringify(tampered) }), /同時填寫/);
  act('saveUnitLocation', { id: 'unit-east', lat: '', lng: '' });
  same([east().lat, east().lng], ['', '']);
});

test('系統各級定義隨大清冊儲存，改名稱或只調整順序時保留，備份一併還原', () => {
  const { act } = fresh();
  const kit = act('saveKit', { name: '模擬繩索系統', active: true }, role.INSTRUCTOR);
  const parts = [{ groupId: 'group-rope', q1: 1, q2: 2, q3: 3 }];
  act('saveKitLayout', { kitId: kit.id, parts, descriptions: ['模擬一般救援', '', '模擬複合救援'] }, role.INSTRUCTOR);
  const stored = () => { const entry = act('dashboard').kits.find(item => item.id === kit.id); return [entry.desc1, entry.desc2, entry.desc3]; };
  same(stored(), ['模擬一般救援', '', '模擬複合救援']);
  const rope = act('dashboard').kitParts.find(part => part.kitId === kit.id);
  act('saveKitLayout', { kitId: kit.id, parts: [{ id: rope.id, q1: 1, q2: 2, q3: 3 }] });
  act('saveKit', { id: kit.id, name: '模擬繩索救援系統', active: true });
  same(stored(), ['模擬一般救援', '', '模擬複合救援']);
  assert.throws(() => act('saveKitLayout', { kitId: kit.id, parts: [], descriptions: ['x'.repeat(501), '', ''] }), /第1級說明/);
  assert.throws(() => act('saveKitLayout', { kitId: kit.id, parts: [], descriptions: ['只有一級'] }), /等級說明格式/);
  const target = memoryEnvironment({ admin: 'restoreadmin@example.invalid' });
  target.act('restoreBackup', { content: act('exportBackup').content });
  assert.equal(target.act('dashboard').kits.find(item => item.id === kit.id).desc3, '模擬複合救援');
});

// 調查、最新數量與缺額共用的模擬系統：主繩每條 50 公尺、鉤環、提拉組合。
function surveyFixture() {
  const env = fresh();
  const { act } = env;
  const kit = act('saveKit', { name: '模擬繩索系統', active: true }, role.INSTRUCTOR);
  act('saveKitLayout', { kitId: kit.id, parts: [
    { groupId: 'group-rope', q1: 1, q2: 2, q3: 4, length: 50 },
    { groupId: 'group-carabiner', q1: 6, q2: 10, q3: 20 },
    { name: '提拉組合', q1: 0, q2: 1, q3: 2, items: [{ groupId: 'group-pulley', quantity: 2 }] }] }, role.INSTRUCTOR);
  const parts = act('dashboard').kitParts.filter(part => part.kitId === kit.id);
  return { ...env, kit, rope: parts.find(part => part.groupId === 'group-rope'), carabiner: parts.find(part => part.groupId === 'group-carabiner'), lift: parts.find(part => !part.groupId) };
}
const row = (board, unitId, groupId, length = '') => board.inventory.find(entry => entry.unitId === unitId && entry.groupId === groupId && entry.length === length);

test('調查限定品項範圍：教官團、採購承辦人與大隊可發起，單位回報現有數量即更新最新數量', () => {
  const { act, kit } = surveyFixture();
  const scope = { title: '模擬繩索器材調查', kitIds: [kit.id], groupIds: ['group-light'], unitIds: ['unit-east', 'unit-west'], dueDate: '2026-12-31' };
  assert.throws(() => act('saveSurvey', scope, role.VIEWER), /無權/);
  assert.throws(() => act('saveSurvey', scope, role.UNIT), /無權發起調查/);
  const survey = act('saveSurvey', scope, role.INSTRUCTOR);
  const items = act('dashboard').surveyItems[survey.id];
  same(items.map(item => item.groupId + '|' + item.length).sort(), ['group-carabiner|', 'group-light|', 'group-pulley|', 'group-rope|50']);
  // 回報須涵蓋所有品項；單位只能回報自己。
  const entries = [{ groupId: 'group-rope', length: 50, quantity: 1 }, { groupId: 'group-carabiner', length: '', quantity: 4 },
    { groupId: 'group-pulley', length: '', quantity: 0 }, { groupId: 'group-light', length: '', quantity: 7 }];
  assert.throws(() => act('answerSurvey', { surveyId: survey.id, entries: entries.slice(1) }, role.UNIT), /每一項/);
  assert.throws(() => act('answerSurvey', { surveyId: survey.id, entries }, role.PROCUREMENT), /無權/);
  act('answerSurvey', { surveyId: survey.id, entries }, role.UNIT);
  let board = act('dashboard');
  assert.equal(board.surveyReplies.length, 1);
  assert.equal(row(board, 'unit-east', 'group-rope', 50).current, 1);
  assert.equal(row(board, 'unit-east', 'group-light').source, 'SURVEY');
  // 管理員可代未回報的單位填寫；結束後不可再回報，重新開放後可以。
  act('answerSurvey', { surveyId: survey.id, unitId: 'unit-west', entries: entries.map(entry => ({ ...entry, quantity: 2 })) });
  act('closeSurvey', { id: survey.id }, role.INSTRUCTOR);
  assert.throws(() => act('answerSurvey', { surveyId: survey.id, entries }, role.UNIT), /調查已結束/);
  assert.throws(() => act('closeSurvey', { id: survey.id, open: true }, role.PROCUREMENT), /發起人或管理員/);
  act('closeSurvey', { id: survey.id, open: true }, role.INSTRUCTOR);
  act('answerSurvey', { surveyId: survey.id, entries }, role.UNIT);

  // 大隊帳號只能對轄下單位發起調查。
  const brigade = act('saveCatalog', { table: 'Units', name: '模擬第一大隊', active: true });
  act('saveCatalog', { table: 'Units', id: 'unit-east', name: '模擬東區分隊', active: true, parentId: brigade.id });
  act('saveUser', { email: 'brigade@example.invalid', role: 'UNIT', unitId: brigade.id, active: true });
  assert.throws(() => act('saveSurvey', { ...scope, unitIds: ['unit-east', 'unit-west'] }, 'brigade@example.invalid'), /轄下單位/);
  const local = act('saveSurvey', { ...scope, title: '模擬大隊調查', unitIds: ['unit-east'] }, 'brigade@example.invalid');
  assert.equal(local.creatorUnitId, brigade.id);
  // 單位只看到以自己為對象或自己發起的調查；西區看不到大隊對東區的調查。
  act('saveUser', { email: 'west@example.invalid', role: 'UNIT', unitId: 'unit-west', active: true });
  same(act('dashboard', {}, 'west@example.invalid').surveys.map(entry => entry.id), [survey.id]);
  same(act('dashboard', {}, 'brigade@example.invalid').surveys.map(entry => entry.id).sort(), [local.id].sort());
  // 刪除調查只移除調查與回覆，最新數量保留；備份一併還原。
  const target = memoryEnvironment({ admin: 'restoreadmin@example.invalid' });
  target.act('restoreBackup', { content: act('exportBackup').content });
  assert.equal(target.act('dashboard').surveys.length, 2);
  act('deleteSurvey', { id: survey.id }, role.INSTRUCTOR);
  board = act('dashboard');
  assert.equal(board.surveys.length, 1);
  assert.equal(board.surveyReplies.some(entry => entry.surveyId === survey.id), false);
  assert.equal(row(board, 'unit-east', 'group-light').current, 7);
});

test('缺額依建議等級×套數計算；需求填報的已有與現有數量、配發都會更新最新數量', () => {
  const { act, kit, rope, carabiner, lift } = surveyFixture();
  // 訓練中心等單位可設多套：東區第三級 3 套。
  act('saveKitRecommendations', { changes: [{ unitId: 'unit-east', kitId: kit.id, level: 3, sets: 3 }, { unitId: 'unit-west', kitId: kit.id, level: 2 }] }, role.INSTRUCTOR);
  assert.throws(() => act('saveKitRecommendations', { changes: [{ unitId: 'unit-east', kitId: kit.id, level: 3, sets: 100 }] }), /套數/);
  let board = act('dashboard');
  assert.equal(board.recommendations.find(entry => entry.unitId === 'unit-east' && entry.kitId === kit.id).sets, 3);
  // 標準：主繩 4 條×3、鉤環 20×3、滑輪 2 組×3×2；模擬資料原有的器材建議（鉤環 6、滑輪 1）與系統共用，取較大值。尚未回報時最新數量為 null。
  same([row(board, 'unit-east', 'group-rope', 50).standard, row(board, 'unit-east', 'group-carabiner').standard, row(board, 'unit-east', 'group-pulley').standard], [12, 60, 12]);
  assert.equal(row(board, 'unit-east', 'group-rope', 50).current, null);
  // 分隊填報第三級 3 套，已有主繩 5 條、提拉 1 組：需補依整批計算，並寫入最新數量。
  const options = board.kitOptions.filter(option => option.partId === lift.id);
  const demand = act('saveDemand', { year, kitId: kit.id, quantity: 3, sets: 3, owned: { [rope.id]: 5, [lift.id]: 1 } }, role.UNIT);
  assert.equal(demand.sets, 3);
  assert.throws(() => act('saveDemand', { year, kitId: kit.id, quantity: 3, sets: 3, owned: { [rope.id]: 13 } }, role.UNIT), /不可超過/);
  assert.throws(() => act('saveDemand', { year, kitId: kit.id, quantity: 3, sets: 4 }, role.UNIT), /理由/);
  board = act('dashboard');
  same([row(board, 'unit-east', 'group-rope', 50).current, row(board, 'unit-east', 'group-carabiner').current, row(board, 'unit-east', 'group-pulley').current], [5, 0, 2]);
  assert.equal(row(board, 'unit-east', 'group-pulley').source, 'DEMAND');
  // 依需求帶入採購：一列 3 套，主繩需補 12－5＝7 條×50。
  const plan = act('savePlan', { year, name: '模擬缺額採購', budget: 100000000 }, role.PROCUREMENT);
  let current = act('importPlanKits', { planId: plan.id, version: plan.version, kitId: kit.id });
  const line = act('dashboard').planKits.find(entry => entry.planId === plan.id && entry.unitId === 'unit-east');
  assert.equal(line.quantity, 3);
  current = act('selectItem', { planId: plan.id, version: current.version, equipmentId: 'equipment-rope-a', quantity: 349, unitPrice: 100 });
  for (const [equipmentId, quantity] of [['equipment-carabiner', 60], ['equipment-pulley', 10]]) current = act('selectItem', { planId: plan.id, version: current.version, equipmentId, quantity, unitPrice: 100 });
  assert.throws(() => act('confirmPlan', { planId: plan.id, version: current.version }), /350 公尺，目前選品 349/);
  current = act('selectItem', { planId: plan.id, version: current.version, equipmentId: 'equipment-rope-a', quantity: 350, unitPrice: 100 });
  current = act('confirmPlan', { planId: plan.id, version: current.version });
  // 配發同步：主繩 100（2 條×50）記為條數；鉤環記為個數。刪除配發扣回。
  const items = act('dashboard').items.filter(item => item.planId === plan.id);
  const ropeItem = items.find(item => item.groupId === 'group-rope');
  const hookItem = items.find(item => item.groupId === 'group-carabiner');
  const ropeIssue = act('allocate', { operationId: 'stock-rope-0001', planItemId: ropeItem.id, unitId: 'unit-east', quantity: 100, date });
  act('allocate', { operationId: 'stock-hook-0001', planItemId: hookItem.id, unitId: 'unit-east', quantity: 30, date });
  assert.equal(ropeIssue.stockKey, '50');
  board = act('dashboard');
  same([row(board, 'unit-east', 'group-rope', 50).current, row(board, 'unit-east', 'group-carabiner').current], [7, 30]);
  assert.equal(row(board, 'unit-east', 'group-carabiner').source, 'ALLOCATION');
  act('deleteAllocation', { id: ropeIssue.id });
  assert.equal(row(act('dashboard'), 'unit-east', 'group-rope', 50).current, 5);
  // 調查覆寫後再刪除較早的配發，不再扣除。
  const hookIssue = act('dashboard').history.find(entry => entry.id === 'stock-hook-0001');
  const env2 = act('saveSurvey', { title: '模擬鉤環盤點', groupIds: ['group-carabiner'], unitIds: ['unit-east'] }, role.PROCUREMENT);
  act('answerSurvey', { surveyId: env2.id, entries: [{ groupId: 'group-carabiner', length: '', quantity: 25 }] }, role.UNIT);
  act('deleteAllocation', { id: hookIssue.id });
  assert.equal(row(act('dashboard'), 'unit-east', 'group-carabiner').current, 25);
  // 器材需求可填現有數量；未填時不覆寫。
  act('saveDemand', { year, groupId: 'group-light', quantity: 3, onHand: 9 }, role.UNIT);
  assert.equal(row(act('dashboard'), 'unit-east', 'group-light').current, 9);
  act('saveDemand', { year, groupId: 'group-light', quantity: 4 }, role.UNIT);
  assert.equal(row(act('dashboard'), 'unit-east', 'group-light').current, 9);
  // 備份還原保留最新數量、套數與配發紀錄的同步標記。
  const target = memoryEnvironment({ admin: 'restoreadmin@example.invalid' });
  target.act('restoreBackup', { content: act('exportBackup').content });
  assert.equal(row(target.act('dashboard'), 'unit-east', 'group-light').current, 9);
  void options;
});

test('同一單位的多套系統共用同一器材：標準與採購需要量取各系統的最大值；採購案的系統須指定單位，可一次加入多個單位', () => {
  const { act } = fresh();
  // 以「排煙通風」代表軟式擔架：水域與繩索系統各需要 1 個，繩索系統另需鉤環 10 個（系統內相加：單獨 6＋組合 2 組×2）。
  const water = act('saveKit', { name: '模擬水域系統', active: true }, role.INSTRUCTOR);
  const rope = act('saveKit', { name: '模擬繩索系統', active: true }, role.INSTRUCTOR);
  act('saveKitLayout', { kitId: water.id, parts: [{ groupId: 'group-fan', q1: 1, q2: 1, q3: 1 }, { groupId: 'group-carabiner', q1: 4, q2: 4, q3: 4 }] }, role.INSTRUCTOR);
  act('saveKitLayout', { kitId: rope.id, parts: [{ groupId: 'group-fan', q1: 1, q2: 1, q3: 1 }, { groupId: 'group-carabiner', q1: 6, q2: 6, q3: 6 },
    { name: '模擬固定組', q1: 2, q2: 2, q3: 2, items: [{ groupId: 'group-carabiner', quantity: 2 }] }] }, role.INSTRUCTOR);
  act('saveKitRecommendations', { changes: [{ unitId: 'unit-west', kitId: water.id, level: 1 }, { unitId: 'unit-west', kitId: rope.id, level: 1 }] }, role.INSTRUCTOR);
  const board = act('dashboard');
  same([row(board, 'unit-west', 'group-fan').standard, row(board, 'unit-west', 'group-carabiner').standard], [1, 10]);
  // 同一單位兩套系統各一列：擔架只需 1 個；未指定單位的兩列各自相加為 2 個。
  const plan = act('savePlan', { year, name: '模擬共用採購', budget: 100000000 }, role.PROCUREMENT);
  let current = act('savePlanKit', { planId: plan.id, version: plan.version, kitId: water.id, level: 1, unitId: 'unit-west', quantity: 1, choices: {} });
  current = act('savePlanKit', { planId: plan.id, version: current.version, kitId: rope.id, level: 1, unitId: 'unit-west', quantity: 1, choices: {} });
  current = act('selectItem', { planId: plan.id, version: current.version, equipmentId: 'equipment-carabiner', quantity: 10, unitPrice: 100 });
  current = act('selectItem', { planId: plan.id, version: current.version, equipmentId: 'equipment-fan', quantity: 1, unitPrice: 100 });
  const confirmed = act('confirmPlan', { planId: plan.id, version: current.version });
  assert.equal(confirmed.status, 'CONFIRMED');
  // 不可不指定單位；一次加入多個單位時每個單位各一列，不同單位的需要量相加。
  const other = act('savePlan', { year, name: '模擬多單位採購', budget: 100000000 }, role.PROCUREMENT);
  assert.throws(() => act('savePlanKit', { planId: other.id, version: other.version, kitId: water.id, level: 1, quantity: 1, choices: {} }), /請指定單位/);
  assert.throws(() => act('savePlanKits', { planId: other.id, version: other.version, kitId: water.id, lines: [{ unitId: 'unit-west', level: 1, quantity: 1 }, { unitId: 'unit-west', level: 2, quantity: 1 }] }), /不可重複/);
  assert.throws(() => act('savePlanKits', { planId: other.id, version: other.version, kitId: water.id, lines: [{ unitId: 'unit-west', level: 1, quantity: 1 }] }, role.INSTRUCTOR), /無權/);
  const added = act('savePlanKits', { planId: other.id, version: other.version, kitId: water.id,
    lines: [{ unitId: 'unit-west', level: 1, quantity: 1 }, { unitId: 'unit-east', level: 2, quantity: 2, owned: {} }] });
  assert.equal(added.added, 2);
  same(act('dashboard').planKits.filter(line => line.planId === other.id).map(line => [line.unitId, line.level, line.quantity]).sort(), [['unit-east', 2, 2], ['unit-west', 1, 1]]);
  current = act('selectItem', { planId: other.id, version: added.version, equipmentId: 'equipment-carabiner', quantity: 12, unitPrice: 100 });
  current = act('selectItem', { planId: other.id, version: current.version, equipmentId: 'equipment-fan', quantity: 2, unitPrice: 100 });
  assert.throws(() => act('confirmPlan', { planId: other.id, version: current.version }), /排煙通風」3 台，目前選品 2 台/);
});

test('採購可指定系統品項與個人裝備，備份還原後仍按所選範圍確認', () => {
  const { act } = fresh();
  const kit = act('saveKit', { name: '模擬分項採購系統', active: true });
  const rope = act('saveKitPart', { kitId: kit.id, groupId: 'group-rope', length: 50, q1: 2, q2: 0, q3: 0 });
  act('saveKitPart', { kitId: kit.id, name: '本次不買的組合', q1: 1, q2: 1, q3: 1 });
  const personal = act('saveCatalog', { table: 'Groups', name: '模擬個人裝備手套', tags: ['個人裝備'], measure: '雙', active: true });
  const item = act('saveCatalog', { table: 'Equipment', groupId: personal.id, name: '模擬手套', price: 10, active: true });
  act('savePersonalRate', { groupId: personal.id, perPerson: 2 });
  act('saveCatalog', { table: 'Units', id: unitId, name: '模擬東區分隊', active: true, staffActual: 2 });
  const plan = act('savePlan', { year, name: '模擬分項採購案', budget: 100000 });
  const regular = { planId: plan.id, version: plan.version, kitId: kit.id,
    lines: [{ unitId, level: 1, quantity: 1, owned: { [rope.id]: 1 } }] };
  assert.throws(() => act('savePlanKits', { ...regular, partIds: [] }), /勾選有效/);
  assert.throws(() => act('savePlanKits', { ...regular, partIds: ['其他系統'] }), /勾選有效/);
  const partial = act('savePlanKits', { ...regular, partIds: [rope.id] });
  const personalInput = { planId: plan.id, version: partial.version, personal: true, groupIds: [personal.id] };
  assert.throws(() => act('savePlanKits', { ...personalInput, lines: [{ unitId }, { unitId: 'unit-west' }] }), /實際人數/);
  assert.equal(act('dashboard').planKits.filter(line => line.planId === plan.id).length, 1);
  act('saveCatalog', { table: 'Units', id: 'unit-west', name: '模擬西區分隊', active: true, staffActual: 3 });
  let current = act('savePlanKits', { ...personalInput, lines: [{ unitId }, { unitId: 'unit-west' }] });
  const sameUnit = act('savePlanKits', { ...personalInput, version: current.version, lines: [{ unitId }] });
  const rows = act('dashboard').planKits.filter(line => line.planId === plan.id);
  assert.equal(rows.length, 3);
  assert.equal(rows.find(line => line.kitId === kit.id).partIds, JSON.stringify([rope.id]));
  same(rows.filter(line => line.personalNeeds).map(line => JSON.parse(line.personalNeeds)[personal.id]).sort(), [4, 6]);

  const restored = memoryEnvironment({ admin: 'newadmin@example.invalid' }).act;
  restored('restoreBackup', { content: act('exportBackup').content });
  assert.match(restored('exportPlan', { planId: plan.id }), /指定品項：繩索救援繩/);
  assert.match(restored('exportPlan', { planId: plan.id }), /個人裝備：模擬個人裝備手套/);
  current = restored('selectItem', { planId: plan.id, version: sameUnit.version, equipmentId: 'equipment-rope-a', quantity: 50, unitPrice: 2 });
  current = restored('selectItem', { planId: plan.id, version: current.version, equipmentId: item.id, quantity: 9, unitPrice: 10 });
  assert.throws(() => restored('confirmPlan', { planId: plan.id, version: current.version }), /手套」10 雙/);
  current = restored('selectItem', { planId: plan.id, version: current.version, equipmentId: item.id, quantity: 10, unitPrice: 10 });
  assert.equal(restored('confirmPlan', { planId: plan.id, version: current.version }).status, 'CONFIRMED');
});

test('器材順序由教官團調整並保留於備份，禁止跨標籤移動', () => {
  const { act } = fresh();
  const move = { id: 'group-rope', targetId: 'group-carabiner', position: 'after' };
  const ids = () => act('dashboard').groups.map(group => group.id);
  const original = ids();
  assert.throws(() => act('moveCatalogGroup', move, role.PROCUREMENT), /無權/);
  assert.throws(() => act('moveCatalogGroup', { ...move, targetId: 'group-light' }, role.INSTRUCTOR), /同一標籤/);
  same(ids(), original);
  act('moveCatalogGroup', move, role.INSTRUCTOR);
  const sorted = ids();
  assert.equal(sorted.indexOf(move.id), sorted.indexOf(move.targetId) + 1);
  same(sorted.filter(id => id !== move.id), original.filter(id => id !== move.id));
  const restored = memoryEnvironment({ admin: 'newadmin@example.invalid' }).act;
  restored('restoreBackup', { content: act('exportBackup').content });
  same(restored('dashboard').groups.map(group => group.id), sorted);
});

test('系統的主件與耗材各自計量，分項採購可只確認耗材', () => {
  const { act } = fresh();
  const group = act('saveCatalog', { table: 'Groups', name: '模擬膠帶組', measure: '台', active: true,
    baseName: '膠帶台', consumables: [{ name: '膠帶', measure: '捲' }] }, role.INSTRUCTOR);
  const equipment = act('saveCatalog', { table: 'Equipment', groupId: group.id, name: '模擬膠帶', price: 300,
    basePrice: 200, refillPrice: 50, active: true }, role.INSTRUCTOR);
  const kit = act('saveKit', { name: '模擬耗材系統', active: true }, role.INSTRUCTOR);
  act('saveKitLayout', { kitId: kit.id, parts: [
    { groupId: group.id, scope: 'BASE', q1: 1, q2: 2, q3: 3 },
    { groupId: group.id, scope: 'REFILL', q1: 8, q2: 12, q3: 16 }
  ] }, role.INSTRUCTOR);
  const refill = act('dashboard').kitParts.find(part => part.scope === 'REFILL');
  assert.throws(() => act('saveKitPart', { kitId: kit.id, groupId: 'group-rope', scope: 'REFILL', q1: 1, q2: 1, q3: 1 }), /沒有設定耗材/);
  assert.throws(() => act('saveCatalog', { table: 'Groups', id: group.id, name: group.name, measure: group.measure, active: true, baseName: '' }), /無法取消耗材設定/);
  act('saveDemand', { year, kitId: kit.id, unitId, quantity: 2, owned: { [refill.id]: 3 } }, role.PROCUREMENT);
  assert.ok(!act('dashboard').inventory.some(entry => entry.groupId === group.id && entry.current !== null));

  const plan = act('savePlan', { year, name: '模擬只買耗材', budget: 10000 }, role.PROCUREMENT);
  let current = act('savePlanKits', { planId: plan.id, version: plan.version, kitId: kit.id, partIds: [refill.id],
    lines: [{ unitId, level: 2, quantity: 1, owned: { [refill.id]: 3 } }] });
  const pick = { planId: plan.id, equipmentId: equipment.id, unitPrice: 50 };
  current = act('selectItem', { ...pick, version: current.version, scope: 'REFILL', quantity: 8 });
  assert.throws(() => act('confirmPlan', { planId: plan.id, version: current.version }), /膠帶」9 捲，目前選品 8 捲/);
  current = act('selectItem', { ...pick, version: current.version, scope: 'REFILL', quantity: 9 });
  assert.equal(act('confirmPlan', { planId: plan.id, version: current.version }).status, 'CONFIRMED');
  const restored = memoryEnvironment({ admin: 'newadmin@example.invalid' }).act;
  restored('restoreBackup', { content: act('exportBackup').content });
  assert.equal(restored('dashboard').kitParts.find(part => part.id === refill.id).scope, 'REFILL');
  assert.match(restored('exportPlan', { planId: plan.id }), /只買耗材：膠帶）","捲","9","50","450"/);
});

test('全套列可改為主件、耗材兩列，原列與新列同一次儲存；已使用的列不可刪除', () => {
  const { act } = fresh();
  const group = act('saveCatalog', { table: 'Groups', name: '模擬貼膜組', measure: '台', active: true }, role.INSTRUCTOR);
  const kit = act('saveKit', { name: '模擬破壞系統', active: true }, role.INSTRUCTOR);
  act('saveKitLayout', { kitId: kit.id, parts: [{ groupId: group.id, q1: 1, q2: 1, q3: 2 }] }, role.INSTRUCTOR);
  const full = act('dashboard').kitParts.find(part => part.kitId === kit.id);
  act('saveCatalog', { table: 'Groups', id: group.id, name: group.name, measure: group.measure, tags: '', active: true,
    baseName: '貼膜台', consumables: [{ name: '貼膜', measure: '捲' }] }, role.INSTRUCTOR);
  assert.throws(() => act('saveKitLayout', { kitId: kit.id, parts: [{ id: full.id, groupId: group.id, q1: 1, q2: 1, q3: 2 }], removed: [full.id] }), /同時儲存與刪除/);
  act('saveKitLayout', { kitId: kit.id, removed: [full.id], parts: [
    { groupId: group.id, scope: 'BASE', q1: 1, q2: 1, q3: 1 },
    { groupId: group.id, scope: 'REFILL', q1: 2, q2: 4, q3: 6 }
  ] }, role.INSTRUCTOR);
  const parts = act('dashboard').kitParts.filter(part => part.kitId === kit.id);
  assert.deepEqual(parts.map(part => [part.scope, part.q3]), [['BASE', 1], ['REFILL', 6]]);
  const refill = parts.find(part => part.scope === 'REFILL');
  act('saveDemand', { year, kitId: kit.id, unitId, quantity: 1, owned: { [refill.id]: 1 } }, role.PROCUREMENT);
  const base = parts.find(part => part.scope === 'BASE');
  assert.throws(() => act('saveKitLayout', { kitId: kit.id, parts: [{ id: base.id, groupId: group.id, scope: 'BASE', q1: 1, q2: 1, q3: 1 }], removed: [refill.id] }, role.INSTRUCTOR), /已有數量/);
  assert.equal(act('dashboard').kitParts.filter(part => part.kitId === kit.id).length, 2);
});

test('組合內容可指定只算主件或耗材，需要量分開計算', () => {
  const { act } = fresh();
  const film = act('saveCatalog', { table: 'Groups', name: '模擬玻璃覆蓋貼膜', measure: '個', active: true, baseName: '底座', consumables: [{ name: '貼膜捲', measure: '捲' }] }, role.INSTRUCTOR);
  const kit = act('saveKit', { name: '模擬破窗系統', active: true }, role.INSTRUCTOR);
  assert.throws(() => act('saveKitLayout', { kitId: kit.id, parts: [{ name: '模擬貼膜組', q1: 1, q2: 1, q3: 2, items: [{ groupId: 'group-rope', scope: 'REFILL', quantity: 1 }] }] }), /沒有設定耗材/);
  assert.throws(() => act('saveKitLayout', { kitId: kit.id, parts: [{ name: '模擬貼膜組', q1: 1, q2: 1, q3: 2, items: [
    { groupId: film.id, scope: 'REFILL', quantity: 1 }, { groupId: film.id, scope: 'REFILL', quantity: 2 }] }] }), /不可重複/);
  act('saveKitLayout', { kitId: kit.id, parts: [{ name: '模擬貼膜組', q1: 1, q2: 1, q3: 2, items: [
    { groupId: film.id, scope: 'BASE', quantity: 1 }, { groupId: film.id, scope: 'REFILL', quantity: 2 }, { groupId: 'group-carabiner', quantity: 3 }] }] });
  const items = act('dashboard').kitOptionItems;
  same(items.map(item => [item.scope, item.quantity]).sort(), [['', 3], ['BASE', 1], ['REFILL', 2]].sort());
  // 內容順序依大清冊送出的順序保存（組合內可調整順序）。
  same(items.map(item => item.scope || item.groupId), ['BASE', 'REFILL', 'group-carabiner']);
  // 採購需要量：主件與耗材分開計算（第三級 2 組 → 底座 2、貼膜捲 4）。
  let plan = act('savePlan', { year, name: '模擬貼膜採購', budget: 1000000 }, role.PROCUREMENT);
  plan = act('savePlanKits', { planId: plan.id, version: plan.version, kitId: kit.id, lines: [{ unitId, level: 3, quantity: 1 }] });
  const pick = (equipmentId, scope, quantity, unitPrice) => { plan = act('selectItem', { planId: plan.id, version: plan.version, equipmentId, scope, quantity, unitPrice }); };
  const model = act('saveCatalog', { table: 'Equipment', groupIds: [film.id], brand: '模擬牌', model: 'G-1', price: 900, basePrice: 600, refillPrice: 150, category: 'CONSUMABLE', active: true }, role.INSTRUCTOR);
  pick('equipment-carabiner', '', 6, 1200);
  pick(model.id, 'BASE', 2, 600);
  pick(model.id, 'REFILL', 3, 150);
  assert.throws(() => act('confirmPlan', { planId: plan.id, version: plan.version }), /貼膜捲」4 捲，目前選品 3 捲/);
  pick(model.id, 'REFILL', 4, 150);
  assert.equal(act('confirmPlan', { planId: plan.id, version: plan.version }).status, 'CONFIRMED');
  // 已用於組合主件或耗材時不可取消耗材設定；備份保留內容的購買內容。
  assert.throws(() => act('saveCatalog', { table: 'Groups', id: film.id, name: film.name, measure: film.measure, active: true, baseName: '' }, role.INSTRUCTOR), /無法取消耗材設定/);
  const target = memoryEnvironment({ admin: 'newadmin@example.invalid' });
  target.act('restoreBackup', { content: act('exportBackup').content });
  assert.ok(target.act('dashboard').kitOptionItems.some(item => item.groupId === film.id && item.scope === 'REFILL' && item.quantity === 2));
});

test('一項器材可有多種耗材；電池耗材由品項以下拉清單指定種類，同一單位的同種電池互相支援', () => {
  const { act } = fresh();
  // 電池種類比對忽略大小寫、全半形與空白。
  assert.throws(() => act('saveCatalog', { table: 'BatteryTypes', name: '模擬甲牌18v  鋰電池', active: true }, role.INSTRUCTOR), /已有相同的電池種類「模擬甲牌 18V 鋰電池」/);
  assert.throws(() => act('saveCatalog', { table: 'BatteryTypes', name: '模擬乙牌 12V', active: true }, role.UNIT), /無權/);
  const saw = act('saveCatalog', { table: 'Groups', name: '模擬軍刀鋸', measure: '支', active: true, baseName: '鋸機',
    consumables: [{ name: '鋸片', measure: '片' }, { name: '電池', measure: '顆', battery: true }] }, role.INSTRUCTOR);
  same(JSON.parse(saw.consumables).map(item => [item.scope, item.name, item.battery]), [['REFILL', '鋸片', false], ['REFILL:2', '電池', true]]);
  assert.equal(JSON.parse(saw.consumables)[0].name, '鋸片');
  assert.throws(() => act('saveCatalog', { table: 'Groups', name: '模擬重複耗材', measure: '支', active: true, baseName: '主機',
    consumables: [{ name: '電池', measure: '顆' }, { name: '電池', measure: '顆' }] }), /耗材名稱不可重複/);
  const drill = act('saveCatalog', { table: 'Groups', name: '模擬電鑽', measure: '支', active: true, baseName: '電鑽',
    consumables: [{ name: '電池', measure: '顆', battery: true }] });
  const light = act('saveCatalog', { table: 'Groups', name: '模擬工作燈', measure: '支', active: true, baseName: '燈具',
    consumables: [{ name: '電池', measure: '顆', battery: true }] });
  // 品項指定各耗材的單價與電池種類（只能選清單中的電池種類）。
  const model = (group, name, battery, extra = {}) => act('saveCatalog', { table: 'Equipment', groupIds: [group.id], brand: '模擬甲牌', model: name, price: 9000, basePrice: 7000, refillPrice: 300,
    category: 'CONSUMABLE', active: true, consumables: { [JSON.parse(group.consumables).at(-1).scope]: { battery, ...extra } } });
  assert.throws(() => model(saw, 'S-0', 'battery-none'), /電池種類/);
  const sawModel = model(saw, 'S-1', 'battery-18v', { price: 2400 });
  const drillModel = model(drill, 'D-1', 'battery-18v');
  const lightModel = model(light, 'W-1', 'battery-aa');
  assert.deepEqual(JSON.parse(sawModel.consumables), { 'REFILL:2': { price: 2400, battery: 'battery-18v' } });
  assert.throws(() => act('deleteCatalog', { table: 'BatteryTypes', id: 'battery-18v' }), /已用於品項/);
  // 系統：軍刀鋸、電鑽各需 2 顆 18V 電池，工作燈 2 顆 AA 電池；軍刀鋸另需鋸片 5 片。
  const kit = act('saveKit', { name: '模擬破壞系統', active: true });
  act('saveKitLayout', { kitId: kit.id, parts: [
    { groupId: saw.id, scope: 'BASE', q1: 1, q2: 1, q3: 1 }, { groupId: saw.id, scope: 'REFILL', q1: 5, q2: 5, q3: 5 }, { groupId: saw.id, scope: 'REFILL:2', q1: 2, q2: 2, q3: 2 },
    { groupId: drill.id, scope: 'REFILL', q1: 2, q2: 2, q3: 2 }, { groupId: light.id, scope: 'REFILL', q1: 2, q2: 2, q3: 2 }] });
  assert.throws(() => act('saveKitLayout', { kitId: kit.id, parts: [{ groupId: drill.id, scope: 'REFILL:9', q1: 1, q2: 1, q3: 1 }] }), /沒有這項耗材/);
  // 已用於系統的耗材不可移除。
  assert.throws(() => act('saveCatalog', { table: 'Groups', id: saw.id, name: saw.name, measure: saw.measure, active: true, baseName: '鋸機', consumables: [{ scope: 'REFILL', name: '鋸片', measure: '片' }] }), /耗材「電池」已用於/);
  let plan = act('savePlan', { year, name: '模擬電池採購', budget: 1000000 }, role.PROCUREMENT);
  plan = act('savePlanKits', { planId: plan.id, version: plan.version, kitId: kit.id, lines: [{ unitId, level: 1, quantity: 1 }, { unitId: 'unit-west', level: 1, quantity: 1 }] });
  const pick = (equipmentId, scope, quantity, unitPrice = 300) => { plan = act('selectItem', { planId: plan.id, version: plan.version, equipmentId, scope, quantity, unitPrice }); };
  pick(sawModel.id, 'BASE', 2, 7000);
  pick(sawModel.id, 'REFILL', 10);
  // 18V 電池：兩個單位各需 max(2, 2) = 2 顆，共 4 顆（各自配發為 8 顆），可全部記在其中一項器材。
  pick(sawModel.id, 'REFILL:2', 4, 2400);
  pick(lightModel.id, 'REFILL', 3);
  assert.throws(() => act('confirmPlan', { planId: plan.id, version: plan.version }), /工作燈|貼膜|電池」4/);
  pick(lightModel.id, 'REFILL', 4);
  assert.equal(act('confirmPlan', { planId: plan.id, version: plan.version }).status, 'CONFIRMED');
  // 最新價格同步到品項的耗材設定。
  assert.equal(JSON.parse(act('dashboard').equipment.find(entry => entry.id === sawModel.id).consumables)['REFILL:2'].price, 2400);
  const target = memoryEnvironment({ admin: 'newadmin@example.invalid' });
  target.act('restoreBackup', { content: act('exportBackup').content });
  assert.equal(target.act('dashboard').batteryTypes.length, 4);
  assert.equal(JSON.parse(target.act('dashboard').groups.find(entry => entry.id === saw.id).consumables).length, 2);
});

test('配件平常隨主件購買，遺失時可單獨補買；不可同時是電池與配件', () => {
  const { act } = fresh();
  assert.throws(() => act('saveCatalog', { table: 'Groups', name: '模擬錯誤配件', measure: '組', active: true, baseName: '主機',
    consumables: [{ name: '電池', battery: true, accessory: true }] }, role.INSTRUCTOR), /同時是電池與配件/);
  const tool = act('saveCatalog', { table: 'Groups', name: '模擬油壓三合一', measure: '組', active: true, baseName: '本體',
    consumables: [{ name: '延長管', measure: '支', accessory: true }] }, role.INSTRUCTOR);
  same(JSON.parse(tool.consumables).map(item => [item.scope, item.name, item.battery, item.accessory]), [['REFILL', '延長管', false, true]]);
  assert.equal(FEM.scopeLabel(tool, 'REFILL'), '只買配件：延長管');
  assert.equal(FEM.scopeLabel(tool, 'BASE'), '只買主件：本體');
  // 一般耗材不存 accessory 欄位，舊資料與備份不受影響。
  const saw = act('saveCatalog', { table: 'Groups', name: '模擬軍刀鋸', measure: '支', active: true, baseName: '鋸機',
    consumables: [{ name: '鋸片', measure: '片' }, { name: '收納箱', measure: '個', accessory: true }] }, role.INSTRUCTOR);
  same(JSON.parse(saw.consumables).map(item => 'accessory' in item), [false, true]);
  assert.equal(FEM.scopeLabel(saw, 'REFILL'), '只買耗材：鋸片');
  // 系統以全套配發；延長管遺失時，需求與採購可「只買配件」。
  const kit = act('saveKit', { name: '模擬破壞系統', active: true });
  act('saveKitLayout', { kitId: kit.id, parts: [{ groupId: tool.id, scope: '', q1: 1, q2: 1, q3: 1 }] });
  const model = act('saveCatalog', { table: 'Equipment', groupIds: [tool.id], brand: '模擬甲牌', model: 'H-1', price: 90000, basePrice: 85000, refillPrice: 6000, active: true });
  let plan = act('savePlan', { year, name: '模擬配件補買', budget: 1000000 }, role.PROCUREMENT);
  plan = act('selectItem', { planId: plan.id, version: plan.version, equipmentId: model.id, scope: 'REFILL', quantity: 1, unitPrice: 6000 });
  assert.match(act('dashboard').items.find(item => item.planId === plan.id).itemLabel, /只買配件：延長管/);
  const target = memoryEnvironment({ admin: 'newadmin@example.invalid' });
  target.act('restoreBackup', { content: act('exportBackup').content });
  assert.equal(JSON.parse(target.act('dashboard').groups.find(entry => entry.id === tool.id).consumables)[0].accessory, true);
});

test('器材與品項大表整批儲存：多列一次存檔、可新增器材與品項，任一列有誤則全部不存並一次列出錯誤', () => {
  const { act } = fresh();
  const before = act('dashboard');
  const group = before.groups.find(entry => entry.id === 'group-light');
  const [first, second] = before.equipment.filter(entry => entry.groupId.split('、').includes(group.id));
  const item = entry => ({ table: 'Equipment', id: entry.id, brand: entry.brand, model: entry.model, name: entry.name, spec: entry.spec, price: entry.price, category: entry.category, tags: entry.tag, note: entry.note, active: entry.active });
  act('saveCatalog', { ...item(first), colors: ['模擬紅', '模擬黑'] }, role.INSTRUCTOR);
  // 第二列品牌、型號、名稱全空，加上器材計量單位空白：兩個錯誤一起列出，第一列的修改也不保存。
  assert.throws(() => act('saveCatalogBatch', { entries: [
    { table: 'Groups', id: group.id, name: group.name, measure: '', tags: group.tag, note: '', active: true, label: '器材「' + group.name + '」' },
    { ...item(first), spec: '模擬整批規格' },
    { ...item(second), brand: '', model: '', name: '', label: '品項「模擬空白」' }
  ] }, role.INSTRUCTOR), error => /器材「.+」：計量單位/.test(error.message) && /品項「模擬空白」：請填寫品牌與型號/.test(error.message));
  assert.notEqual(act('dashboard').equipment.find(entry => entry.id === first.id).spec, '模擬整批規格');
  const result = act('saveCatalogBatch', { entries: [
    { table: 'Groups', id: group.id, name: group.name, measure: '把', tags: ['模擬標籤', group.tag].filter(Boolean), note: '模擬備註', active: true },
    { ...item(first), spec: '模擬整批規格', price: 12000, category: '' },
    { ...item(second), note: '模擬品項備註' }
  ] }, role.INSTRUCTOR);
  assert.equal(result.saved, 3);
  const after = act('dashboard');
  const saved = after.groups.find(entry => entry.id === group.id);
  assert.equal(saved.measure, '把');
  assert.match(saved.tag, /模擬標籤/);
  // 未送出的欄位（耗材、顏色、所屬器材）保留原值；單價 1 萬元以上自動改為財產。
  const model = after.equipment.find(entry => entry.id === first.id);
  same([model.spec, model.category, model.groupId, model.colors], ['模擬整批規格', 'PROPERTY', first.groupId, '模擬紅、模擬黑']);
  assert.equal(after.equipment.find(entry => entry.id === second.id).note, '模擬品項備註');
  assert.throws(() => act('saveCatalogBatch', { entries: [{ ...item(first), table: 'Units' }] }, role.INSTRUCTOR), /只能修改或新增器材與品項/);
  // 新增列：器材先存（即使排在後面），新品項以 groupRef 歸入同批新增的器材，或以 groupIds 歸入既有器材。
  const made = act('saveCatalogBatch', { entries: [
    { table: 'Equipment', ref: 'new-b', groupRef: 'new-a', brand: '模擬新牌', model: 'N-1', price: 500, category: 'DURABLE', tags: [], note: '', active: true },
    { table: 'Groups', ref: 'new-a', name: '模擬新器材', measure: '組', tags: ['模擬標籤'], note: '', active: true },
    { table: 'Equipment', ref: 'new-c', groupIds: [group.id], name: '模擬新品項', spec: '', price: 0, category: '', tags: [], note: '', active: true }
  ] }, role.INSTRUCTOR);
  const created = act('dashboard');
  same([created.groups.find(entry => entry.id === made.created['new-a']).name, created.equipment.find(entry => entry.id === made.created['new-b']).groupId,
    created.equipment.find(entry => entry.id === made.created['new-c']).groupId], ['模擬新器材', made.created['new-a'], group.id]);
  // 新器材有誤時，掛在它下面的新品項也一起列出，整批不存。
  assert.throws(() => act('saveCatalogBatch', { entries: [
    { table: 'Groups', ref: 'new-x', name: '模擬失敗器材', measure: '', tags: [], active: true, label: '新器材「模擬失敗器材」' },
    { table: 'Equipment', ref: 'new-y', groupRef: 'new-x', name: '模擬孤兒品項', price: 0, category: '', tags: [], active: true, label: '新品項「模擬孤兒品項」' }
  ] }, role.INSTRUCTOR), error => /新器材「模擬失敗器材」：計量單位/.test(error.message) && /新品項「模擬孤兒品項」：所屬的新器材未建立/.test(error.message));
  assert.equal(act('dashboard').groups.some(entry => entry.name === '模擬失敗器材'), false);
  assert.throws(() => act('saveCatalogBatch', { entries: [{ ...item(first), ref: 'new-z' }] }, role.INSTRUCTOR), /格式有誤/);
  assert.throws(() => act('saveCatalogBatch', { entries: [item(first)] }, role.UNIT), /無權/);
});

test('指定單位在基礎分級外加配固定組合，需求與採購保留組數快照', () => {
  const { act } = fresh();
  const kit = act('saveKit', { name: '模擬火災搶救系統', active: true }, role.INSTRUCTOR);
  act('saveKitLayout', { kitId: kit.id, parts: [
    { groupId: 'group-light', q1: 1, q2: 1, q3: 1 },
    { name: '模擬 RIT 組合', unitAddon: true, q1: 0, q2: 0, q3: 0, items: [{ groupId: 'group-fan', quantity: 2 }] }
  ] }, role.INSTRUCTOR);
  const addon = act('dashboard').kitParts.find(part => part.unitAddon);
  const change = { unitId, kitId: kit.id, level: 3, sets: 2, addons: { [addon.id]: 1 } };
  assert.throws(() => act('saveKitRecommendations', { changes: [change] }, role.PROCUREMENT), /無權/);
  assert.throws(() => act('saveKitRecommendations', { changes: [{ ...change, addons: { 'other-kit': 1 } }] }, role.INSTRUCTOR), /同一系統/);
  act('saveKitRecommendations', { changes: [change, { unitId: 'unit-west', kitId: kit.id, level: 3 }] }, role.INSTRUCTOR);
  let board = act('dashboard');
  assert.equal(row(board, unitId, 'group-fan').standard, 2);
  assert.ok(!board.inventory.some(entry => entry.unitId === 'unit-west' && entry.groupId === 'group-fan'));
  const demand = act('saveDemand', { year, kitId: kit.id, quantity: 3, sets: 2, owned: { [addon.id]: 0 } }, role.UNIT);
  assert.equal(demand.addons, JSON.stringify({ [addon.id]: 1 }));
  assert.equal(act('dashboard').demandSummary.find(entry => entry.kitId === kit.id).combos['3|{}|' + demand.addons + '|2'], 1);

  const currentPlan = act('savePlan', { year, name: '模擬建議帶入', budget: 100000 });
  const add = { planId: currentPlan.id, version: currentPlan.version, kitId: kit.id, partIds: [addon.id] };
  assert.throws(() => act('savePlanKits', { ...add, lines: [{ unitId, level: 3, quantity: 2, addons: {} }] }), /加配已異動/);
  let draft = act('savePlanKits', { ...add, lines: [{ unitId, level: 3, quantity: 2, addons: change.addons }] });
  assert.throws(() => act('savePlanKits', { ...add, version: draft.version, lines: [{ unitId, level: 2, quantity: 1 }] }), /已在本採購案/);
  draft = act('selectItem', { planId: currentPlan.id, version: draft.version, equipmentId: 'equipment-fan', quantity: 2, unitPrice: 100 });
  assert.equal(act('confirmPlan', { planId: currentPlan.id, version: draft.version }).status, 'CONFIRMED');

  act('saveKitRecommendations', { changes: [{ ...change, addons: { [addon.id]: 2 } }] }, role.INSTRUCTOR);
  const importTarget = act('savePlan', { year, name: '模擬需求帶入', budget: 100000 });
  act('importPlanKits', { planId: importTarget.id, version: importTarget.version, kitId: kit.id });
  board = act('dashboard');
  assert.equal(board.planKits.find(line => line.planId === importTarget.id).addons, demand.addons);
  assert.equal(row(board, unitId, 'group-fan').standard, 4);
  assert.throws(() => act('deleteCatalog', { table: 'KitParts', id: addon.id }), /單位加配/);
  const restored = memoryEnvironment({ admin: 'newadmin@example.invalid' }).act;
  restored('restoreBackup', { content: act('exportBackup').content });
  assert.match(restored('exportPlan', { planId: importTarget.id }), /第3級＋1 組 模擬 RIT 組合/);
});

test('器材可設定分類（長度、尺寸、顏色）；系統內容可依尺寸分列', () => {
  const { act } = fresh();
  const vest = act('saveCatalog', { table: 'Groups', name: '模擬背心', measure: '件', active: true, variants: ['SIZE', 'COLOR'] }, role.INSTRUCTOR);
  assert.equal(vest.variants, 'SIZE、COLOR');
  assert.throws(() => act('saveCatalog', { table: 'Groups', id: vest.id, name: '模擬背心', measure: '件', active: true, variants: ['WEIGHT'] }), /分類設定有誤/);
  // 修改其他欄位時保留分類；明確全部取消存為 NONE，空白代表依計量單位自動判斷。
  assert.equal(act('saveCatalog', { table: 'Groups', id: vest.id, name: '模擬背心A', measure: '件', active: true }).variants, 'SIZE、COLOR');
  assert.equal(act('saveCatalog', { table: 'Groups', id: vest.id, name: '模擬背心A', measure: '件', active: true, variants: ['NONE'] }).variants, 'NONE');
  act('saveCatalog', { table: 'Groups', id: vest.id, name: '模擬背心', measure: '件', active: true, variants: ['SIZE'] });
  const kit = act('saveKit', { name: '模擬尺寸系統', active: true }, role.INSTRUCTOR);
  act('saveKitLayout', { kitId: kit.id, parts: [{ groupId: vest.id, size: 'M', q1: 1, q2: 2, q3: 2 }, { groupId: vest.id, size: 'L', q1: 1, q2: 1, q3: 3 }] }, role.INSTRUCTOR);
  same(act('dashboard').kitParts.filter(part => part.kitId === kit.id).map(part => [part.size, part.q3]), [['M', 2], ['L', 3]]);
  assert.throws(() => act('saveKitLayout', { kitId: kit.id, parts: [{ groupId: vest.id, size: 'M', q1: 1, q2: 1, q3: 1 }] }), /相同尺寸/);
  // 採購需要量仍以器材合計（M＋L）。
  const plan = act('savePlan', { year, name: '模擬尺寸採購', budget: 1000000 }, role.PROCUREMENT);
  const current = act('savePlanKit', { planId: plan.id, version: plan.version, kitId: kit.id, level: 3, quantity: 1, unitId, choices: {} });
  assert.throws(() => act('confirmPlan', { planId: plan.id, version: current.version }), /請至少完成一項選品/);
  const target = memoryEnvironment({ admin: 'restoreadmin@example.invalid' });
  target.act('restoreBackup', { content: act('exportBackup').content });
  same(target.act('dashboard').kitParts.filter(part => part.kitId === kit.id).map(part => part.size), ['M', 'L']);
  assert.equal(target.act('dashboard').groups.find(group => group.id === vest.id).variants, 'SIZE');
});

test('調查依器材的分類分規格回報，規格只限教官團開出的長度、尺寸與顏色；缺額依尺寸計、顏色合計', () => {
  const { act } = fresh();
  const vest = act('saveCatalog', { table: 'Groups', name: '模擬背心', measure: '件', active: true, variants: ['SIZE', 'COLOR'] }, role.INSTRUCTOR);
  act('saveCatalog', { table: 'Equipment', groupIds: [vest.id], name: '模擬背心款', brand: '模擬牌', model: 'V-1', price: 3000, active: true, colors: ['黑', '橘'] }, role.INSTRUCTOR);
  const kit = act('saveKit', { name: '模擬背心系統', active: true }, role.INSTRUCTOR);
  act('saveKitLayout', { kitId: kit.id, parts: [{ groupId: vest.id, size: 'M', q1: 2, q2: 2, q3: 2 }, { groupId: vest.id, size: 'L', q1: 3, q2: 3, q3: 3 }] }, role.INSTRUCTOR);
  act('saveKitRecommendations', { changes: [{ unitId: 'unit-east', kitId: kit.id, level: 1 }] }, role.INSTRUCTOR);
  const survey = act('saveSurvey', { title: '模擬背心盤點', kitIds: [kit.id], unitIds: ['unit-east'] }, role.INSTRUCTOR);
  const items = act('dashboard').surveyItems[survey.id];
  same(items.map(item => item.size + item.color), ['M黑', 'M橘', 'L黑', 'L橘']);
  const entries = [{ size: 'M', color: '黑', quantity: 1 }, { size: 'M', color: '橘', quantity: 0 }, { size: 'L', color: '黑', quantity: 2 }, { size: 'L', color: '橘', quantity: 2 }]
    .map(entry => ({ groupId: vest.id, length: '', ...entry }));
  // 不在規格內的顏色或尺寸不可回報。
  assert.throws(() => act('answerSurvey', { surveyId: survey.id, entries: entries.map((entry, index) => index ? entry : { ...entry, color: '紅' }) }, role.UNIT), /範圍不符/);
  act('answerSurvey', { surveyId: survey.id, entries }, role.UNIT);
  let board = act('dashboard');
  const vestRow = size => board.inventory.find(entry => entry.unitId === 'unit-east' && entry.groupId === vest.id && entry.size === size);
  same([vestRow('M').standard, vestRow('M').current, vestRow('L').standard, vestRow('L').current], [2, 1, 3, 4]);
  assert.equal(board.stocks.filter(entry => entry.unitId === 'unit-east' && entry.groupId === vest.id).length, 4);
  // 需求填報的「已有」是各尺寸的合計：覆寫該尺寸各顏色的明細（畫面會先帶入最新數量）。
  const sized = size => board.kitParts.find(entry => entry.kitId === kit.id && entry.size === size);
  act('saveDemand', { year, kitId: kit.id, quantity: 1, owned: { [sized('M').id]: 2, [sized('L').id]: 3 } }, role.UNIT);
  board = act('dashboard');
  same([vestRow('M').current, vestRow('L').current], [2, 3]);
  same(board.stocks.filter(entry => entry.unitId === 'unit-east' && entry.groupId === vest.id && entry.size === 'M').map(entry => [entry.color, entry.quantity]), [['', 2]]);
  // 再次回報調查時，以各規格數量取代該群組原有的紀錄。
  act('answerSurvey', { surveyId: survey.id, entries }, role.UNIT);
  assert.equal(act('dashboard').stocks.filter(entry => entry.unitId === 'unit-east' && entry.groupId === vest.id).length, 4);
  const target = memoryEnvironment({ admin: 'restoreadmin@example.invalid' });
  target.act('restoreBackup', { content: act('exportBackup').content });
  assert.equal(target.act('dashboard').stocks.filter(entry => entry.groupId === vest.id && entry.color === '橘').length, 2);
});

test('型號可設自己的尺寸：同一器材 A 廠牌分尺寸、B 廠牌單一尺寸，調查與配發依型號規格', () => {
  const { act } = fresh();
  const film = act('saveCatalog', { table: 'Groups', name: '模擬銳角保護貼膜', measure: '捲', active: true }, role.INSTRUCTOR);
  const sized = act('saveCatalog', { table: 'Equipment', groupIds: [film.id], brand: '模擬甲牌', model: 'F-1', price: 500, category: 'CONSUMABLE', active: true, sizes: ['S', 'M', 'L'] }, role.INSTRUCTOR);
  const single = act('saveCatalog', { table: 'Equipment', groupIds: [film.id], brand: '模擬乙牌', model: 'F-2', price: 450, category: 'CONSUMABLE', active: true }, role.INSTRUCTOR);
  assert.equal(sized.sizes, 'S、M、L');
  assert.equal(single.sizes, '');
  assert.throws(() => act('saveCatalog', { table: 'Equipment', id: single.id, groupIds: [film.id], brand: '模擬乙牌', model: 'F-2', price: 450, category: 'CONSUMABLE', active: true, sizes: ['甲、乙'] }, role.INSTRUCTOR), /尺寸名稱/);
  // 修改其他欄位未送尺寸時保留原尺寸。
  assert.equal(act('saveCatalog', { table: 'Equipment', id: sized.id, groupIds: [film.id], brand: '模擬甲牌', model: 'F-1', price: 520, category: 'CONSUMABLE', active: true }, role.INSTRUCTOR).sizes, 'S、M、L');
  // 調查依各型號的尺寸分列，另有單一尺寸型號時列「不分尺寸」。
  const survey = act('saveSurvey', { title: '模擬貼膜盤點', groupIds: [film.id], unitIds: ['unit-east'] }, role.INSTRUCTOR);
  same(act('dashboard').surveyItems[survey.id].map(item => item.size), ['S', 'M', 'L', '']);
  // 配發依型號的尺寸：分尺寸的型號只能選自己的尺寸，單一尺寸的型號不可選尺寸。
  let plan = act('savePlan', { year, name: '模擬貼膜採購', budget: 100000 }, role.PROCUREMENT);
  plan = act('selectItem', { planId: plan.id, version: plan.version, equipmentId: sized.id, quantity: 10, unitPrice: 520 });
  plan = act('confirmPlan', { planId: plan.id, version: plan.version });
  const item = act('dashboard').items.find(entry => entry.planId === plan.id);
  assert.throws(() => act('allocate', { operationId: 'film-alloc-0001', planItemId: item.id, unitId, quantity: 1, date: '2026-12-01', size: 'XL' }), /F-1.*沒有「XL」/);
  act('allocate', { operationId: 'film-alloc-0002', planItemId: item.id, unitId, quantity: 2, date: '2026-12-01', size: 'M' });
  assert.ok(act('dashboard').stocks.some(entry => entry.unitId === unitId && entry.groupId === film.id && entry.size === 'M' && entry.quantity === 2));
  let other = act('savePlan', { year, name: '模擬貼膜採購二', budget: 100000 });
  other = act('selectItem', { planId: other.id, version: other.version, equipmentId: single.id, quantity: 5, unitPrice: 450 });
  other = act('confirmPlan', { planId: other.id, version: other.version });
  const plain = act('dashboard').items.find(entry => entry.planId === other.id);
  assert.throws(() => act('allocate', { operationId: 'film-alloc-0003', planItemId: plain.id, unitId, quantity: 1, date: '2026-12-01', size: 'M' }), /沒有「M」/);
  // 備份保留型號尺寸。
  const target = memoryEnvironment({ admin: 'newadmin@example.invalid' });
  target.act('restoreBackup', { content: act('exportBackup').content });
  assert.equal(target.act('dashboard').equipment.find(entry => entry.id === sized.id).sizes, 'S、M、L');
});

test('自行申請預設需管理員核准：待審核帳號不能使用，核准後啟用；開關只有管理員能改，備份保留', () => {
  const { act, runtime } = fresh();
  assert.throws(() => act('saveSettings', { signupApproval: false }, role.INSTRUCTOR), /無權/);
  assert.equal(act('dashboard', {}, role.ADMIN).settings.signupApproval, true);
  assert.equal(JSON.stringify(act('dashboard', {}, role.INSTRUCTOR).settings), '{}');
  const data = runtime.read();
  const ctx = { user: { email: 'pending@example.invalid', role: 'SIGNUP' }, now: new Date().toISOString(), id: () => 'signup-' + Math.random().toString(36).slice(2) };
  assert.equal(FEM.signup(data, ctx, { email: 'pending@example.invalid', unitId: 'unit-west', fullName: '模擬同仁', jobTitle: '科員' }).pending, true);
  runtime.write(null, data);
  assert.throws(() => act('dashboard', {}, 'pending@example.invalid'), /無權/);
  assert.throws(() => act('approveUser', { email: 'pending@example.invalid' }, role.INSTRUCTOR), /無權/);
  assert.throws(() => act('approveUser', { email: 'unit@example.invalid' }, role.ADMIN), /不在待審核/);
  act('approveUser', { email: 'pending@example.invalid' }, role.ADMIN);
  assert.equal(act('dashboard', {}, 'pending@example.invalid').user.unitId, 'unit-west');
  act('saveSettings', { signupApproval: false }, role.ADMIN);
  assert.equal(act('dashboard', {}, role.ADMIN).settings.signupApproval, false);
  const target = memoryEnvironment({ admin: 'newadmin@example.invalid' });
  target.act('restoreBackup', { content: act('exportBackup').content });
  assert.equal(target.act('dashboard').settings.signupApproval, false);
  assert.equal(target.act('dashboard').users.find(user => user.email === 'pending@example.invalid').pending, false);
});

test('系統管理員可直接修正各單位最新數量；超出標準的數量即為備品，所有角色都看得到', () => {
  const { act } = fresh();
  const kit = act('saveKit', { name: '模擬備品系統', active: true }, role.INSTRUCTOR);
  act('saveKitLayout', { kitId: kit.id, parts: [{ groupId: 'group-carabiner', q1: 2, q2: 2, q3: 2 }] });
  act('saveKitRecommendations', { changes: [{ unitId: 'unit-east', kitId: kit.id, level: 1 }, { unitId: 'unit-west', kitId: kit.id, level: 1 }] });
  const entries = [{ unitId: 'unit-east', groupId: 'group-carabiner', length: '', size: '', quantity: 8 }, { unitId: 'unit-west', groupId: 'group-carabiner', length: '', size: '', quantity: 1 }];
  assert.throws(() => act('saveStocks', { entries }, role.INSTRUCTOR), /無權/);
  assert.throws(() => act('saveStocks', { entries: [{ ...entries[0], quantity: -1 }] }, role.ADMIN), /最新數量/);
  act('saveStocks', { entries }, role.ADMIN);
  // 單位填報人也看得到其他單位的最新數量與標準（東區標準 6 個、有 8 個，備品 2 個；西區缺 1 個）。
  const board = act('dashboard', {}, role.UNIT);
  const row = unit => board.inventory.find(entry => entry.unitId === unit && entry.groupId === 'group-carabiner');
  same([row('unit-east').standard, row('unit-east').current, row('unit-west').standard, row('unit-west').current], [6, 8, 2, 1]);
  assert.equal(board.stocks.find(entry => entry.unitId === 'unit-east' && entry.groupId === 'group-carabiner').source, 'ADMIN');
  const target = memoryEnvironment({ admin: 'newadmin@example.invalid' });
  target.act('restoreBackup', { content: act('exportBackup').content });
  assert.equal(target.act('dashboard').stocks.find(entry => entry.unitId === 'unit-east').quantity, 8);
});

test('器材現況分開計算主件與各耗材，管理員登打後可備份還原', () => {
  const { act } = fresh();
  const film = act('saveCatalog', { table: 'Groups', name: '模擬玻璃覆蓋組', measure: '個', active: true,
    baseName: '底座', consumables: [{ name: '玻璃膠膜', measure: '捲' }, { name: '銳角保護膠膜', measure: '張' }] });
  const kit = act('saveKit', { name: '模擬車禍救援系統', active: true });
  act('saveKitLayout', { kitId: kit.id, parts: [
    { groupId: film.id, scope: 'BASE', q1: 2, q2: 0, q3: 0 },
    { groupId: film.id, scope: 'REFILL', q1: 6, q2: 0, q3: 0 },
    { name: '模擬防護組', q1: 2, q2: 0, q3: 0, items: [{ groupId: film.id, scope: 'REFILL:2', quantity: 4 }] }
  ] });
  act('saveKitRecommendations', { changes: [{ unitId, kitId: kit.id, level: 1 }] });
  const inventory = dashboard => dashboard.inventory.filter(entry => entry.groupId === film.id && entry.unitId === unitId);
  const counts = dashboard => Object.fromEntries(inventory(dashboard).map(entry => [entry.scope, [entry.standard, entry.current]]));
  same(counts(act('dashboard')), { BASE: [2, null], REFILL: [6, null], 'REFILL:2': [8, null] });

  const entry = (scope, quantity) => ({ unitId, groupId: film.id, scope, quantity });
  const entries = [entry('BASE', 3), entry('REFILL', 0), entry('REFILL:2', 5)];
  assert.throws(() => act('saveStocks', { entries }, role.INSTRUCTOR), /無權/);
  assert.throws(() => act('saveStocks', { entries: [...entries, entry('REFILL:8', 1)] }), /沒有這項耗材/);
  same(counts(act('dashboard')), { BASE: [2, null], REFILL: [6, null], 'REFILL:2': [8, null] });
  act('saveStocks', { entries });
  const survey = act('saveSurvey', { title: '模擬全套盤點', groupIds: [film.id], unitIds: [unitId] });
  act('answerSurvey', { surveyId: survey.id, unitId, entries: [{ groupId: film.id, quantity: 4 }] });
  const expected = { BASE: [2, 3], REFILL: [6, 0], 'REFILL:2': [8, 5], '': [0, 4] };
  same(counts(act('dashboard', {}, role.UNIT)), expected);
  const target = memoryEnvironment({ admin: 'newadmin@example.invalid' });
  const backup = act('exportBackup');
  target.act('restoreBackup', { content: backup.content });
  same(counts(target.act('dashboard')), expected);

  const legacy = JSON.parse(backup.content);
  legacy.data.Stocks = legacy.data.Stocks.filter(stock => !stock.scope);
  for (const stock of legacy.data.Stocks) delete stock.scope;
  const upgraded = memoryEnvironment({ admin: 'newadmin@example.invalid' });
  upgraded.act('restoreBackup', { content: JSON.stringify(legacy) });
  same(counts(upgraded.act('dashboard')), { BASE: [2, null], REFILL: [6, null], 'REFILL:2': [8, null], '': [0, 4] });
});

test('配發可依尺寸與顏色記錄，規格只限教官團開出的規格，並同步該規格的最新數量', () => {
  const { act } = fresh();
  const vest = act('saveCatalog', { table: 'Groups', name: '模擬背心', measure: '件', active: true, variants: ['SIZE', 'COLOR'] }, role.INSTRUCTOR);
  const model = act('saveCatalog', { table: 'Equipment', groupIds: [vest.id], name: '模擬背心款', brand: '模擬牌', model: 'V-2', price: 3000, active: true, colors: ['黑', '橘'] }, role.INSTRUCTOR);
  const kit = act('saveKit', { name: '模擬背心系統', active: true }, role.INSTRUCTOR);
  act('saveKitLayout', { kitId: kit.id, parts: [{ groupId: vest.id, size: 'M', q1: 2, q2: 2, q3: 2 }, { groupId: vest.id, size: 'L', q1: 1, q2: 1, q3: 1 }] }, role.INSTRUCTOR);
  let plan = act('savePlan', { year, name: '模擬背心採購', budget: 100000 }, role.PROCUREMENT);
  plan = act('savePlanKit', { planId: plan.id, version: plan.version, kitId: kit.id, level: 1, quantity: 1, unitId, choices: {} });
  plan = act('selectItem', { planId: plan.id, version: plan.version, equipmentId: model.id, quantity: 3, unitPrice: 3000 });
  plan = act('confirmPlan', { planId: plan.id, version: plan.version });
  const item = act('dashboard').items.find(entry => entry.planId === plan.id);
  const base = { planItemId: item.id, unitId, date };
  assert.throws(() => act('allocate', { ...base, operationId: 'spec-alloc-bad01', quantity: 1, size: 'XL', color: '黑' }), /沒有「XL」這個尺寸/);
  assert.throws(() => act('allocate', { ...base, operationId: 'spec-alloc-bad02', quantity: 1, size: 'M', color: '紅' }), /沒有「紅」這個顏色/);
  const issued = act('allocate', { ...base, operationId: 'spec-alloc-0001', quantity: 2, size: 'M', color: '黑' });
  same([issued.size, issued.color], ['M', '黑']);
  act('allocate', { ...base, operationId: 'spec-alloc-0002', quantity: 1, size: 'L', color: '橘' });
  // 重送同一交易須內容一致（含規格）。
  assert.throws(() => act('allocate', { ...base, operationId: 'spec-alloc-0001', quantity: 2, size: 'L', color: '黑' }), /內容須一致/);
  let board = act('dashboard');
  const vestRow = size => board.inventory.find(entry => entry.unitId === unitId && entry.groupId === vest.id && entry.size === size);
  same([vestRow('M').current, vestRow('L').current], [2, 1]);
  same(board.history.filter(entry => entry.planItemId === item.id).map(entry => entry.size + entry.color).sort(), ['L橘', 'M黑']);
  act('deleteAllocation', { id: issued.id });
  board = act('dashboard');
  assert.equal(vestRow('M').current, 0);
  const target = memoryEnvironment({ admin: 'restoreadmin@example.invalid' });
  target.act('restoreBackup', { content: act('exportBackup').content });
  assert.equal(target.act('dashboard').history.find(entry => entry.planItemId === item.id).color, '橘');
});

test('系統管理員可切換角色視角：權限與資料範圍比照該角色，異動記在管理員帳號；其他角色不可切換', () => {
  const { act } = fresh();
  const asUnit = { viewAs: { role: 'UNIT', unitId: 'unit-west' } };
  const board = act('dashboard', asUnit);
  same([board.user.role, board.user.unitId, board.user.viewing, board.user.email], ['UNIT', 'unit-west', true, role.ADMIN]);
  assert.equal(board.units.length, 1);
  assert.equal(board.users.length, 0);
  // 以分隊視角填報需求，只能填自己視角的單位，紀錄在管理員帳號。
  const demand = act('saveDemand', { year, groupId, quantity: 2, note: '', unitId: 'unit-east', ...asUnit });
  same([demand.unitId, demand.updatedBy], ['unit-west', role.ADMIN]);
  assert.throws(() => act('saveUser', { email: 'coach@example.invalid', active: true, role: 'INSTRUCTOR', ...asUnit }), /視角無法執行/);
  assert.throws(() => act('savePlan', { year, name: '模擬視角採購', budget: 1000, ...asUnit }), /視角無法執行/);
  const plan = act('savePlan', { year, name: '模擬視角採購', budget: 1000, viewAs: { role: 'PROCUREMENT' } });
  assert.equal(plan.name, '模擬視角採購');
  // 回到管理員：不帶視角或視角為管理員時恢復完整權限。
  same([act('dashboard', { viewAs: { role: 'ADMIN' } }).user.viewing, act('dashboard').users.length > 0], [undefined, true]);
  assert.throws(() => act('dashboard', { viewAs: { role: 'UNIT', unitId: 'absent' } }), /查無視角單位/);
  assert.throws(() => act('dashboard', { viewAs: { role: 'OWNER' } }), /視角角色有誤/);
  assert.throws(() => act('dashboard', { viewAs: { role: 'PROCUREMENT' } }, role.UNIT), /只有系統管理員/);
  assert.throws(() => act('saveDemand', { year, groupId, quantity: 1, note: '', viewAs: { role: 'UNIT', unitId: 'unit-west' } }, role.PROCUREMENT), /只有系統管理員/);
  assert.equal(act('dashboard', { viewAs: { role: 'ADMIN' } }, role.UNIT).user.role, 'UNIT');
});

test('系統管理員可直接變更自己的所屬單位，不必審核也不必重新登入', () => {
  const { act } = fresh();
  const transfer = act('requestUnitTransfer', { unitId: 'unit-west' });
  assert.equal(transfer.status, 'APPROVED');
  const board = act('dashboard');
  same([board.user.membershipUnitId, board.pendingUnitTransfers.length, board.myUnitTransfers[0].status], ['unit-west', 0, 'APPROVED']);
  // 切換視角時，個人帳號仍顯示管理員自己的所屬單位。
  assert.equal(act('dashboard', { viewAs: { role: 'UNIT', unitId: 'unit-east' } }).user.membershipUnitId, 'unit-west');
  assert.throws(() => act('requestUnitTransfer', { unitId: 'unit-west' }), /不同的單位/);
});

test('每個帳號可自行設定姓名與職稱，只改自己的帳號', () => {
  const { act } = fresh();
  assert.throws(() => act('saveProfile', { fullName: '  ', jobTitle: '' }, role.UNIT), /姓名必須為 1 至 80 個字元/);
  assert.throws(() => act('saveProfile', { fullName: '模'.repeat(81) }, role.VIEWER), /姓名/);
  // 職稱只能從選單選擇。
  assert.throws(() => act('saveProfile', { fullName: '模擬隊員', jobTitle: '技正' }, role.UNIT), /職稱請從選單選擇：秘書、科長、科員、大隊長、副大隊長、分隊長、小隊長、隊員/);
  same([act('saveProfile', { fullName: ' 模擬隊員 ', jobTitle: '科員' }, role.UNIT)], [{ fullName: '模擬隊員', jobTitle: '科員' }]);
  same([act('dashboard', {}, role.UNIT).user.fullName, act('dashboard', {}, role.UNIT).user.jobTitle], ['模擬隊員', '科員']);
  // 職稱可清空；角色與單位不受影響，其他帳號不變。
  act('saveProfile', { fullName: '模擬隊員', jobTitle: '', role: 'ADMIN', unitId: 'unit-west' }, role.UNIT);
  const users = act('dashboard').users;
  const unit = users.find(user => user.email === role.UNIT);
  same([unit.jobTitle, unit.role, unit.unitId, users.find(user => user.email === role.INSTRUCTOR).fullName || ''], ['', 'UNIT', 'unit-east', '']);
  // 系統管理員切換視角時，仍只改自己的帳號。
  act('saveProfile', { fullName: '模擬管理員' }, role.ADMIN);
  act('saveProfile', { fullName: '模擬管理員（視角）', viewAs: { role: 'UNIT', unitId: 'unit-west' } });
  same([act('dashboard').user.fullName, act('dashboard', {}, role.UNIT).user.fullName], ['模擬管理員（視角）', '模擬隊員']);
  assert.equal(act('dashboard').audit[0].action, 'SAVE_PROFILE');
});

test('職稱由選單選擇，舊帳號的清單外職稱可原樣保留', () => {
  const { act, runtime } = fresh();
  assert.deepEqual([...FEM.jobTitles], ['秘書', '科長', '科員', '大隊長', '副大隊長', '分隊長', '小隊長', '隊員']);
  const client = readFileSync(new URL('../apps-script/Client.html', import.meta.url), 'utf8');
  assert.match(client, /const jobTitles = \['秘書', '科長', '科員', '大隊長', '副大隊長', '分隊長', '小隊長', '隊員'\];/);
  assert.throws(() => act('saveUser', { email: 'coach@example.invalid', active: true, role: 'INSTRUCTOR', jobTitle: '教官' }), /職稱請從選單選擇/);
  assert.equal(act('saveUser', { email: 'coach@example.invalid', active: true, role: 'INSTRUCTOR', jobTitle: '大隊長' }).jobTitle, '大隊長');
  // 選單改版前填的職稱：未變更時保留，改成其他清單外職稱則拒絕。
  const data = runtime.read();
  Object.assign(data.Users.find(user => user.email === role.UNIT), { fullName: '模擬舊帳號', jobTitle: '技正' });
  runtime.write(null, data);
  assert.equal(act('saveProfile', { fullName: '模擬舊帳號改名', jobTitle: '技正' }, role.UNIT).jobTitle, '技正');
  assert.equal(act('saveUser', { email: role.UNIT, active: true, role: 'UNIT', unitId: 'unit-east', jobTitle: '技正' }).jobTitle, '技正');
  assert.throws(() => act('saveProfile', { fullName: '模擬舊帳號', jobTitle: '技士' }, role.UNIT), /職稱請從選單選擇/);
  assert.equal(act('saveProfile', { fullName: '模擬舊帳號', jobTitle: '科長' }, role.UNIT).jobTitle, '科長');
});

// 最小的 JPEG 檔頭；伺服器只核對檔頭與大小，影像內容由瀏覽器產生。
const demoJpeg = () => Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), Buffer.from('mock photo'), Buffer.from([0xFF, 0xD9])]);

test('教官團可設定同一器材不同品牌與擇一組合選項的推薦順序', () => {
  const { act } = fresh();
  const order = ['equipment-rope-b', equipmentId];
  assert.throws(() => act('saveRanking', { groupId, order }, role.PROCUREMENT), /無權/);
  assert.equal(act('saveRanking', { groupId, order }, role.INSTRUCTOR).ranking, 'equipment-rope-b、' + equipmentId);
  assert.throws(() => act('saveRanking', { groupId, order: ['equipment-pulley'] }), /只能包含這個器材的品項/);
  assert.throws(() => act('saveRanking', { groupId, order: [equipmentId, equipmentId] }), /格式有誤/);
  // 修改器材其他欄位時保留推薦順序；品項移出器材後自動從順序移除。
  const group = act('dashboard').groups.find(entry => entry.id === groupId);
  act('saveCatalog', { table: 'Groups', id: groupId, name: group.name, measure: group.measure, active: true, tag: group.tag }, role.INSTRUCTOR);
  assert.equal(act('dashboard').groups.find(entry => entry.id === groupId).ranking, 'equipment-rope-b、' + equipmentId);
  act('moveEquipment', { id: 'equipment-rope-b', from: groupId, groupId: 'group-pulley' }, role.INSTRUCTOR);
  assert.equal(act('dashboard').groups.find(entry => entry.id === groupId).ranking, equipmentId);
  // 擇一組合：選項依推薦順序排列，刪除選項時一併移除。
  const kit = act('saveKit', { name: '模擬排序系統', active: true }, role.INSTRUCTOR);
  const part = act('saveKitPart', { kitId: kit.id, name: '模擬提拉組合', q1: 1, q2: 1, q3: 1 }, role.INSTRUCTOR);
  const first = act('saveKitOption', { partId: part.id, name: '選項一', active: true, items: [{ groupId, quantity: 1 }] }, role.INSTRUCTOR);
  const second = act('saveKitOption', { partId: part.id, name: '選項二', active: true, items: [{ groupId: 'group-pulley', quantity: 2 }] }, role.INSTRUCTOR);
  assert.equal(act('saveRanking', { partId: part.id, order: [second.id, first.id] }, role.INSTRUCTOR).ranking, second.id + '、' + first.id);
  assert.throws(() => act('saveRanking', { partId: part.id, order: [equipmentId] }), /查無/);
  act('saveKitPart', { id: part.id, kitId: kit.id, name: '模擬提拉組合', q1: 1, q2: 2, q3: 2 }, role.INSTRUCTOR);
  assert.equal(act('dashboard').kitParts.find(entry => entry.id === part.id).ranking, second.id + '、' + first.id);
  act('deleteCatalog', { table: 'KitOptions', id: second.id }, role.INSTRUCTOR);
  assert.equal(act('dashboard').kitParts.find(entry => entry.id === part.id).ranking, first.id);
  // 備份保留推薦順序。
  const target = memoryEnvironment({ admin: 'restoreadmin@example.invalid' });
  target.act('restoreBackup', { content: act('exportBackup').content });
  assert.equal(target.act('dashboard').groups.find(entry => entry.id === groupId).ranking, equipmentId);
});

test('器材與品項可上傳照片，所有角色可檢視，刪除品項時一併移除照片並納入備份', () => {
  const { act, files } = fresh();
  const base64 = demoJpeg().toString('base64');
  const payload = { groupId, name: '主繩 外觀.HEIC', base64, operationId: 'mock-photo-group-1' };
  assert.throws(() => act('uploadPhoto', payload, role.PROCUREMENT), /無權/);
  assert.throws(() => act('uploadPhoto', { ...payload, base64: demoPdf().toString('base64') }), /僅接受 JPEG/);
  assert.throws(() => act('uploadPhoto', { ...payload, equipmentId }), /器材或品項/);
  const { id } = act('uploadPhoto', payload, role.INSTRUCTOR);
  assert.equal(act('uploadPhoto', payload, role.INSTRUCTOR).id, id);
  const board = act('dashboard', {}, role.UNIT);
  assert.equal(board.photos.length, 1);
  assert.equal(board.photos[0].name, '主繩 外觀.jpg');
  assert.equal(board.photos[0].driveId, undefined);
  assert.equal(act('viewPhoto', { photoIds: [id] }, role.VIEWER)[0].base64, base64);
  for (let index = 2; index <= 6; index++) act('uploadPhoto', { ...payload, operationId: 'mock-photo-group-' + index });
  assert.throws(() => act('uploadPhoto', { ...payload, operationId: 'mock-photo-group-7' }), /已有 6 張照片/);
  assert.equal(act('deletePhoto', { photoId: id }, role.INSTRUCTOR).id, id);
  assert.equal(act('dashboard').photos.length, 5);
  assert.equal([...files.values()].filter(file => file.trashed).length, 1);
  // 備份含照片檔案，還原後重建 Drive 檔案。
  const backup = JSON.parse(act('exportBackup').content);
  assert.equal(Object.keys(backup.photos).length, 5);
  const target = memoryEnvironment({ admin: 'restoreadmin@example.invalid' });
  target.act('restoreBackup', { content: JSON.stringify(backup) });
  const restored = target.act('dashboard').photos[0];
  assert.equal(target.act('viewPhoto', { photoIds: [restored.id] })[0].base64, base64);
  const tampered = structuredClone(backup);
  delete tampered.photos;
  assert.throws(() => memoryEnvironment({ admin: 'other@example.invalid' }).act('restoreBackup', { content: JSON.stringify(tampered) }), /照片數量/);
  // 刪除品項時一併移除照片並把檔案移到垃圾桶。
  const item = act('saveCatalog', { table: 'Equipment', groupId, brand: '模擬丁牌', model: 'R-300', price: 100, active: true, category: 'DURABLE' }, role.INSTRUCTOR);
  act('uploadPhoto', { equipmentId: item.id, name: 'item.jpg', base64, operationId: 'mock-photo-item-1' }, role.INSTRUCTOR);
  act('deleteCatalog', { table: 'Equipment', id: item.id }, role.INSTRUCTOR);
  assert.equal(act('dashboard').photos.some(photo => photo.equipmentId === item.id), false);
  assert.equal([...files.values()].filter(file => file.trashed).length, 2);
});

test('舊備份的器材仍有 refillName、refillMeasure 欄位時，還原後轉入耗材清單', () => {
  const { act } = fresh();
  const tape = act('saveCatalog', { table: 'Groups', name: '模擬膠帶', measure: '個', active: true, baseName: '膠帶台', consumables: [{ name: '膠帶', measure: '捲' }] }, role.INSTRUCTOR);
  const backup = JSON.parse(act('exportBackup').content);
  backup.data.Groups = backup.data.Groups.map(group => {
    const { consumables, ...rest } = group;
    return group.id === tape.id ? { ...rest, refillName: '膠帶', refillMeasure: '捲', consumables: '' } : { ...rest, refillName: '', refillMeasure: '', consumables };
  });
  const to = memoryEnvironment();
  to.act('restoreBackup', { content: JSON.stringify(backup) });
  const groups = to.act('dashboard').groups;
  assert.deepEqual(JSON.parse(groups.find(group => group.id === tape.id).consumables), [{ scope: 'REFILL', name: '膠帶', measure: '捲', battery: false }]);
  assert.ok(groups.every(group => !('refillName' in group) && !('refillMeasure' in group)));
});

test('現有數量填報：單位只填自己的現有數量，擇一組合依現有數量自動採用最接近備齊的選項並重算缺額', () => {
  const { act } = fresh();
  const kit = act('saveKit', { name: '模擬提拉系統', active: true }, role.INSTRUCTOR);
  const lift = act('saveKitPart', { kitId: kit.id, name: '提拉方案', q1: 1, q2: 1, q3: 2 }, role.INSTRUCTOR);
  const powered = act('saveKitOption', { partId: lift.id, name: '選項一', active: true,
    items: [{ groupId: 'group-fan', quantity: 1 }, { groupId: 'group-light', quantity: 1 }] }, role.INSTRUCTOR);
  const manual = act('saveKitOption', { partId: lift.id, name: '選項二', active: true, items: [{ groupId: 'group-pulley', quantity: 2 }] }, role.INSTRUCTOR);
  act('saveRecommendation', { unitId, kitId: kit.id, quantity: 3 }, role.INSTRUCTOR);
  const row = (board, groupId) => board.inventory.find(entry => entry.unitId === unitId && entry.groupId === groupId && !entry.scope);
  // 都未填報時兩個選項缺額相同，依選項順序採用選項一。
  let board = act('dashboard', {}, role.UNIT);
  assert.equal(board.unitChoices[unitId][lift.id], powered.id);
  assert.equal(row(board, 'group-fan').standard, 2);
  assert.equal(row(board, 'group-fan').current, null);
  const seeded = row(board, 'group-pulley')?.standard || 0;
  assert.ok(seeded < 4);
  // 分隊只能填自己的單位；填報後選項二已備齊，改以選項二計算，選項一的器材不再列入標準。
  assert.throws(() => act('saveStocks', { entries: [{ unitId: 'unit-west', groupId: 'group-pulley', quantity: 4 }] }, role.UNIT), /無權|只能/);
  act('saveStocks', { entries: [{ unitId, groupId: 'group-pulley', quantity: 3 }] }, role.UNIT);
  board = act('dashboard', {}, role.UNIT);
  assert.equal(board.unitChoices[unitId][lift.id], manual.id);
  assert.deepEqual([row(board, 'group-pulley').standard, row(board, 'group-pulley').current, row(board, 'group-pulley').source], [4, 3, 'UNIT']);
  assert.ok((row(board, 'group-fan')?.standard || 0) < 2);
  // 推薦順序只在缺額相同時決定採用哪個選項。
  act('saveStocks', { entries: [{ unitId, groupId: 'group-pulley', quantity: 2 }, { unitId, groupId: 'group-fan', quantity: 1 }, { unitId, groupId: 'group-light', quantity: 1 }] });
  assert.equal(act('dashboard').unitChoices[unitId][lift.id], powered.id);
  act('saveRanking', { partId: lift.id, order: [manual.id, powered.id] }, role.INSTRUCTOR);
  assert.equal(act('dashboard').unitChoices[unitId][lift.id], manual.id);
});
