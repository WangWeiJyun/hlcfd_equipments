const FEM = (() => {
  const schema = {
    Units: ['id', 'name', 'active'],
    Users: ['email', 'role', 'unitId', 'active'],
    Groups: ['id', 'name', 'measure', 'active', 'tag'],
    Equipment: ['id', 'groupId', 'name', 'brand', 'model', 'price', 'active'],
    Kits: ['id', 'name', 'active', 'tag'],
    KitSets: ['id', 'kitId', 'name', 'active'],
    KitSetItems: ['setId', 'groupId', 'quantity'],
    Recommendations: ['id', 'unitId', 'groupId', 'quantity', 'updatedAt', 'updatedBy', 'kitId'],
    Demands: ['id', 'year', 'unitId', 'groupId', 'quantity', 'recommendedQuantity', 'exceptionReason', 'note', 'updatedAt', 'updatedBy', 'kitId', 'setId'],
    Quotes: ['id', 'name', 'driveId', 'size', 'sha256', 'createdAt', 'createdBy', 'deletedAt'],
    QuoteEquipment: ['quoteId', 'equipmentId'],
    Plans: ['id', 'year', 'name', 'budget', 'status', 'version', 'updatedAt'],
    PlanItems: ['id', 'planId', 'groupId', 'equipmentId', 'quantity', 'unitPrice', 'itemLabel', 'measure'],
    PlanSets: ['id', 'planId', 'setId', 'quantity'],
    Allocations: ['id', 'planItemId', 'unitId', 'quantity', 'date', 'unitName', 'createdAt', 'createdBy'],
    Audit: ['id', 'action', 'entityId', 'by', 'at']
  };
  // 架構版 1 之後新增的欄位只能加在表格最後；舊試算表缺少這些欄位時以空白讀取，下次寫入該表時補上欄名。
  const addedColumns = { Groups: ['tag'], Recommendations: ['kitId'], Demands: ['kitId', 'setId'] };
  // 架構版 1 之後新增的資料表；舊試算表缺少時視為空表，第一次寫入時建立工作表。
  const addedTables = ['Kits', 'KitSets', 'KitSetItems', 'PlanSets'];
  const roles = ['ADMIN', 'INSTRUCTOR', 'PROCUREMENT', 'UNIT', 'VIEWER'];
  const staff = ['ADMIN', 'PROCUREMENT'];
  const report = ['ADMIN', 'PROCUREMENT', 'VIEWER'];
  const catalogers = ['ADMIN', 'INSTRUCTOR'];
  const maxAmount = 1000000000;
  const pdfLimit = 3 * 1024 * 1024;
  const backupLimit = 10 * 1024 * 1024;

  function ensure(condition, message) {
    if (condition) return;
    const error = new Error(message);
    error.name = 'BusinessError';
    throw error;
  }

  function label(value, field, max = 120) {
    ensure(typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max && !/[\u0000-\u001f]/.test(value),
      field + '必須為 1 至 ' + max + ' 個字元，且不得包含控制字元。');
    return value.trim();
  }

  function integer(value, field, min, max) {
    ensure(Number.isSafeInteger(value) && value >= min && value <= max, field + '必須為 ' + min + ' 至 ' + max + ' 的整數。');
    return value;
  }

  function year(value) {
    return integer(value, '年度（西元）', 2000, 2100);
  }

  function email(value) {
    const result = label(value, '電子郵件', 254).toLowerCase();
    ensure(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result), '電子郵件格式有誤。');
    return result;
  }

  function date(value) {
    ensure(typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value), '配發日期格式有誤。');
    const parsed = new Date(value);
    ensure(Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value, '配發日期不存在。');
    return value;
  }

  function empty() {
    return Object.fromEntries(Object.keys(schema).map(name => [name, []]));
  }

  function row(rows, id, field) {
    const result = rows.find(entry => entry.id === id);
    ensure(result, '查無' + field + '。');
    return result;
  }

  function update(rows, entry) {
    const index = rows.findIndex(item => item.id === entry.id);
    if (index < 0) rows.push(entry);
    else rows[index] = entry;
    return entry;
  }

  function audit(data, context, action, id) {
    data.Audit.push({ id: context.id(), action, entityId: id, by: context.user.email, at: context.now });
  }

  function authorize(data, identity, allowed) {
    ensure(identity, '無法辨識登入身分，請使用已授權的 Google 帳號。');
    const user = data.Users.find(entry => entry.email === identity.trim().toLowerCase() && entry.active);
    ensure(user && allowed.includes(user.role), '此帳號無權限執行這項操作。');
    if (user.role === 'UNIT') ensure(row(data.Units, user.unitId, '填報單位').active, '填報單位已停用。');
    return user;
  }

  function active(value) {
    ensure(typeof value === 'boolean', '啟用狀態必須為布林值。');
    return value;
  }

  function saveCatalog(data, context, input) {
    const fields = { Units: '單位', Groups: '功能群組', Equipment: '器材' };
    const table = input.table;
    ensure(Object.prototype.hasOwnProperty.call(fields, table), '清冊資料類型有誤。');
    ensure(table === 'Units' ? context.user.role === 'ADMIN' : catalogers.includes(context.user.role), '此角色無權維護該類清冊。');
    const old = input.id ? row(data[table], input.id, fields[table]) : null;
    const entry = { id: old ? old.id : context.id(), name: label(input.name, fields[table] + '名稱'), active: active(input.active) };
    if (table === 'Groups') {
      entry.measure = label(input.measure, '計量單位', 20);
      entry.tag = input.tag ? label(input.tag, '標籤', 60) : '';
    }
    if (table === 'Equipment') {
      Object.assign(entry, { groupId: old ? old.groupId : '', brand: label(input.brand, '品牌'), model: label(input.model, '型號'), price: integer(input.price, '參考單價', 0, maxAmount) });
      placeEquipment(data, entry, input.groupId);
    }
    update(data[table], entry);
    audit(data, context, 'SAVE_' + table.toUpperCase(), entry.id);
    return entry;
  }

  // 器材可先不設功能群組，之後再歸入群組；已用於採購選品的器材群組固定，以保留採購紀錄。
  function placeEquipment(data, entry, groupId) {
    const group = groupId ? row(data.Groups, groupId, '功能群組') : null;
    const target = group ? group.id : '';
    if (entry.groupId !== target) {
      ensure(!data.PlanItems.some(item => item.equipmentId === entry.id), '器材已用於採購選品，無法變更功能群組，請另建器材。');
    }
    ensure(!entry.active || !group || group.active, '請先啟用對應功能群組，或將器材停用。');
    ensure(!data.Equipment.some(item => item.id !== entry.id && item.groupId === target && item.brand === entry.brand && item.model === entry.model),
      target ? '該功能群組已有相同品牌及型號。' : '未分組器材已有相同品牌及型號。');
    entry.groupId = target;
    return entry;
  }

  function moveEquipment(data, context, input) {
    const entry = row(data.Equipment, input.id, '器材');
    const from = entry.groupId;
    placeEquipment(data, entry, input.groupId);
    if (entry.groupId !== from) audit(data, context, 'MOVE_EQUIPMENT', entry.id);
    return entry;
  }

  // 只刪除沒有被其他資料使用的清冊列；已有紀錄的資料請停用，以保留歷史。
  function deleteCatalog(data, context, input) {
    const fields = { Units: '單位', Groups: '功能群組', Equipment: '器材', Kits: '功能需求', KitSets: '方案' };
    const table = input.table;
    ensure(Object.prototype.hasOwnProperty.call(fields, table), '清冊資料類型有誤。');
    ensure(table === 'Units' ? context.user.role === 'ADMIN' : catalogers.includes(context.user.role), '此角色無權維護該類清冊。');
    const entry = row(data[table], input.id, fields[table]);
    const references = {
      Units: [['帳號', data.Users, 'unitId'], ['建議配發量', data.Recommendations, 'unitId'], ['需求填報', data.Demands, 'unitId'], ['配發紀錄', data.Allocations, 'unitId']],
      Groups: [['器材型號', data.Equipment, 'groupId'], ['功能需求方案', data.KitSetItems, 'groupId'], ['建議配發量', data.Recommendations, 'groupId'],
        ['需求填報', data.Demands, 'groupId'], ['採購選品', data.PlanItems, 'groupId']],
      Equipment: [['採購選品', data.PlanItems, 'equipmentId'], ['估價單', data.QuoteEquipment, 'equipmentId']],
      Kits: [['方案', data.KitSets, 'kitId'], ['建議配發量', data.Recommendations, 'kitId'], ['需求填報', data.Demands, 'kitId']],
      KitSets: [['需求填報', data.Demands, 'setId'], ['採購案', data.PlanSets, 'setId']]
    }[table];
    const used = references.filter(([, rows, column]) => rows.some(item => item[column] === entry.id)).map(([name]) => name);
    ensure(!used.length, fields[table] + '已用於' + used.join('、') + '，無法刪除。請先移除相關資料，或改為停用。');
    data[table] = data[table].filter(item => item.id !== entry.id);
    if (table === 'KitSets') data.KitSetItems = data.KitSetItems.filter(item => item.setId !== entry.id);
    audit(data, context, 'DELETE_' + table.toUpperCase(), entry.id);
    return { id: entry.id };
  }

  // 功能需求代表一種任務能力（以「套」計），底下的方案是可互相替代的器材組合，例如電動上升器＋電鑽，或滑輪＋咬繩器。
  function saveKit(data, context, input) {
    const old = input.id ? row(data.Kits, input.id, '功能需求') : null;
    const entry = { id: old ? old.id : context.id(), name: label(input.name, '功能需求名稱'), active: active(input.active),
      tag: input.tag ? label(input.tag, '標籤', 60) : '' };
    ensure(!data.Kits.some(item => item.id !== entry.id && item.name === entry.name), '已有相同名稱的功能需求。');
    update(data.Kits, entry);
    audit(data, context, 'SAVE_KIT', entry.id);
    return entry;
  }

  function saveKitSet(data, context, input) {
    const old = input.id ? row(data.KitSets, input.id, '方案') : null;
    ensure(!old || !input.kitId || input.kitId === old.kitId, '既有方案所屬的功能需求固定，請另建方案。');
    const kit = row(data.Kits, old ? old.kitId : input.kitId, '功能需求');
    const entry = { id: old ? old.id : context.id(), kitId: kit.id, name: label(input.name, '方案名稱'), active: active(input.active) };
    ensure(!entry.active || kit.active, '請先啟用功能需求。');
    ensure(!data.KitSets.some(item => item.id !== entry.id && item.kitId === kit.id && item.name === entry.name), '這個功能需求已有相同名稱的方案。');
    ensure(Array.isArray(input.items) && input.items.length >= 1 && input.items.length <= 30, '每個方案須包含 1 至 30 項器材。');
    const items = input.items.map(item => {
      const group = row(data.Groups, item?.groupId, '功能群組');
      ensure(!entry.active || group.active, '方案包含已停用的功能群組。');
      return { setId: entry.id, groupId: group.id, quantity: integer(item.quantity, '方案器材數量', 1, 10000) };
    });
    ensure(new Set(items.map(item => item.groupId)).size === items.length, '同一個方案的功能群組不可重複，請合併數量。');
    const shape = rows => JSON.stringify(rows.map(item => [item.groupId, item.quantity]).sort());
    if (old && shape(items) !== shape(data.KitSetItems.filter(item => item.setId === old.id))) {
      ensure(!data.PlanSets.some(line => line.setId === old.id), '方案已用於採購案，不能更改器材內容，請另建方案。');
    }
    update(data.KitSets, entry);
    data.KitSetItems = data.KitSetItems.filter(item => item.setId !== entry.id).concat(items);
    audit(data, context, 'SAVE_KIT_SET', entry.id);
    return entry;
  }

  // 建議量與需求的對象為功能群組或功能需求其中之一。
  function target(data, input) {
    ensure(Boolean(input.groupId) !== Boolean(input.kitId), '請選擇一個功能群組或功能需求。');
    if (input.kitId) {
      const kit = row(data.Kits, input.kitId, '功能需求');
      return { groupId: '', kitId: kit.id, active: kit.active };
    }
    const group = row(data.Groups, input.groupId, '功能群組');
    return { groupId: group.id, kitId: '', active: group.active };
  }
  const sameTarget = (entry, goal) => entry.groupId === goal.groupId && (entry.kitId || '') === goal.kitId;

  function saveUser(data, context, input) {
    const address = email(input.email);
    ensure(roles.includes(input.role), '角色有誤。');
    const enabled = active(input.active);
    const unitId = input.role === 'UNIT' ? row(data.Units, input.unitId, '填報單位').id : '';
    ensure(address !== context.user.email || (enabled && input.role === 'ADMIN'), '目前登入的管理員必須保持啟用。');
    const entry = { email: address, role: input.role, unitId, active: enabled };
    const index = data.Users.findIndex(user => user.email === address);
    if (index < 0) data.Users.push(entry);
    else data.Users[index] = entry;
    audit(data, context, 'SAVE_USER', address);
    return entry;
  }

  // 只移除名單列；歷史紀錄的建立者與異動帳號保留原文字。
  function deleteUser(data, context, input) {
    const address = email(input.email);
    ensure(address !== context.user.email, '無法刪除目前登入的管理員帳號。');
    const index = data.Users.findIndex(user => user.email === address);
    ensure(index >= 0, '查無此帳號。');
    data.Users.splice(index, 1);
    audit(data, context, 'DELETE_USER', address);
    return { email: address };
  }

  function saveRecommendation(data, context, input) {
    const unit = row(data.Units, input.unitId, '消防單位');
    const goal = target(data, input);
    ensure(unit.active && goal.active, '單位及建議項目必須為啟用狀態。');
    const quantity = integer(input.quantity, '建議配發數量', 0, 100000);
    const existing = data.Recommendations.find(entry => entry.unitId === unit.id && sameTarget(entry, goal));
    const entry = { id: existing ? existing.id : context.id(), unitId: unit.id, groupId: goal.groupId,
      quantity, updatedAt: context.now, updatedBy: context.user.email, kitId: goal.kitId };
    update(data.Recommendations, entry);
    audit(data, context, 'SAVE_RECOMMENDATION', entry.id);
    return entry;
  }

  // 刪除後回到「未設定建議值」；既有填報保留當時的建議量快照。
  function deleteRecommendation(data, context, input) {
    const entry = row(data.Recommendations, input.id, '建議配發量');
    data.Recommendations = data.Recommendations.filter(item => item.id !== entry.id);
    audit(data, context, 'DELETE_RECOMMENDATION', entry.id);
    return { id: entry.id };
  }

  function saveDemand(data, context, input) {
    const unit = row(data.Units, context.user.role === 'UNIT' ? context.user.unitId : input.unitId, '填報單位');
    const goal = target(data, input);
    ensure(unit.active && goal.active, '單位及填報項目必須為啟用狀態。');
    // 功能需求須選方案；分隊先選，採購承辦人可依採購需要改選同一功能需求的其他方案。
    let setId = '';
    if (goal.kitId) {
      const set = row(data.KitSets, input.setId, '方案');
      ensure(set.kitId === goal.kitId && set.active, '請選擇這個功能需求的啟用方案。');
      setId = set.id;
    }
    const period = year(input.year);
    const quantity = integer(input.quantity, '需求數量', 0, 100000);
    const note = input.note ? label(input.note, '備註', 500) : '';
    const recommendation = data.Recommendations.find(entry => entry.unitId === unit.id && sameTarget(entry, goal));
    const recommendedQuantity = recommendation ? recommendation.quantity : '';
    const exceeds = recommendation && quantity > recommendation.quantity;
    ensure(!exceeds || input.exceptionReason, '需求超過建議配發量，請填寫超量理由。');
    const exceptionReason = exceeds ? label(input.exceptionReason, '超量理由', 500) : '';
    const old = data.Demands.find(item => item.year === period && item.unitId === unit.id && sameTarget(item, goal));
    const entry = { id: old ? old.id : context.id(), year: period, unitId: unit.id, groupId: goal.groupId, quantity, recommendedQuantity,
      exceptionReason, note, updatedAt: context.now, updatedBy: context.user.email, kitId: goal.kitId, setId };
    update(data.Demands, entry);
    audit(data, context, 'SAVE_DEMAND', entry.id);
    return entry;
  }

  function demandSummary(demands) {
    const totals = new Map();
    for (const demand of demands) {
      const key = demand.year + '|' + demand.groupId + '|' + (demand.kitId || '');
      if (!totals.has(key)) totals.set(key, { year: demand.year, groupId: demand.groupId, kitId: demand.kitId || '', quantity: 0, units: 0, exceptions: 0, sets: {} });
      const total = totals.get(key);
      total.quantity += demand.quantity;
      if (demand.setId && demand.quantity > 0) total.sets[demand.setId] = (total.sets[demand.setId] || 0) + demand.quantity;
      if (demand.quantity > 0) total.units++;
      if (demand.exceptionReason) total.exceptions++;
    }
    return [...totals.values()];
  }

  function planTotal(data, planId) {
    return data.PlanItems.filter(item => item.planId === planId).reduce((total, item) => total + item.quantity * item.unitPrice, 0);
  }

  function draft(data, input) {
    const plan = row(data.Plans, input.planId, '採購案');
    ensure(plan.status === 'DRAFT', '採購案已確認，選品與預算已鎖定。');
    ensure(plan.version === input.version, '採購案已更新，請重新載入後再操作。');
    return plan;
  }

  function touchPlan(plan, context) {
    plan.version++;
    plan.updatedAt = context.now;
  }

  function savePlan(data, context, input) {
    const existing = input.planId ? draft(data, input) : null;
    const budget = integer(input.budget, '預算金額', 0, maxAmount);
    const period = year(input.year);
    ensure(!existing || period === existing.year, '既有採購案的年度固定。');
    ensure(!existing || planTotal(data, existing.id) <= budget, '預算不得低於目前選品總額。');
    const plan = existing || { id: context.id(), year: period, status: 'DRAFT', version: 0 };
    Object.assign(plan, { name: label(input.name, '採購案名稱'), budget });
    touchPlan(plan, context);
    update(data.Plans, plan);
    audit(data, context, 'SAVE_PLAN', plan.id);
    return plan;
  }

  function selectItem(data, context, input) {
    const plan = draft(data, input);
    const quantity = integer(input.quantity, '採購數量', 0, 100000);
    const equipment = row(data.Equipment, input.equipmentId, '器材');
    ensure(equipment.groupId, '請先將器材歸入功能群組，再加入採購。');
    const group = row(data.Groups, equipment.groupId, '功能群組');
    const existing = data.PlanItems.find(item => item.planId === plan.id && item.groupId === group.id);
    const otherTotal = planTotal(data, plan.id) - (existing ? existing.quantity * existing.unitPrice : 0);
    if (quantity) {
      ensure(group.active && equipment.active, '功能群組及器材必須為啟用狀態。');
      const unitPrice = integer(input.unitPrice, '採購單價', 0, maxAmount);
      ensure(otherTotal + quantity * unitPrice <= plan.budget, '選品超過採購預算。');
      update(data.PlanItems, { id: existing ? existing.id : context.id(), planId: plan.id, groupId: group.id,
        equipmentId: equipment.id, quantity, unitPrice, itemLabel: [equipment.name, equipment.brand, equipment.model].join('／'), measure: group.measure });
    } else {
      ensure(existing && existing.equipmentId === equipment.id, '請選擇目前已選品的器材刪除。');
      data.PlanItems = data.PlanItems.filter(item => item.id !== existing.id);
    }
    touchPlan(plan, context);
    audit(data, context, 'SELECT_ITEM', plan.id);
    return plan;
  }

  // 同一採購案可混用同一功能需求的不同方案；方案只決定各功能群組需要的數量，廠牌型號仍由選品決定。
  function savePlanSet(data, context, input) {
    const plan = draft(data, input);
    const set = row(data.KitSets, input.setId, '方案');
    const quantity = integer(input.quantity, '方案套數', 0, 100000);
    const existing = data.PlanSets.find(line => line.planId === plan.id && line.setId === set.id);
    if (quantity) {
      ensure(set.active && row(data.Kits, set.kitId, '功能需求').active, '方案及功能需求必須為啟用狀態。');
      update(data.PlanSets, { id: existing ? existing.id : context.id(), planId: plan.id, setId: set.id, quantity });
    } else {
      ensure(existing, '這個採購案沒有選用此方案。');
      data.PlanSets = data.PlanSets.filter(line => line.id !== existing.id);
    }
    touchPlan(plan, context);
    audit(data, context, 'SAVE_PLAN_SET', plan.id);
    return plan;
  }

  function planNeeds(data, planId) {
    const needs = {};
    for (const line of data.PlanSets.filter(entry => entry.planId === planId)) {
      for (const item of data.KitSetItems.filter(entry => entry.setId === line.setId)) {
        needs[item.groupId] = (needs[item.groupId] || 0) + item.quantity * line.quantity;
      }
    }
    return needs;
  }

  function confirmPlan(data, context, input) {
    const plan = draft(data, input);
    const items = data.PlanItems.filter(item => item.planId === plan.id);
    ensure(items.length, '請至少完成一項選品。');
    for (const item of items) {
      ensure(row(data.Equipment, item.equipmentId, '器材').active && row(data.Groups, item.groupId, '功能群組').active,
        '選品含已停用的器材或功能群組，請調整後再確認。');
    }
    for (const [groupId, need] of Object.entries(planNeeds(data, plan.id))) {
      const group = row(data.Groups, groupId, '功能群組');
      const picked = items.find(item => item.groupId === groupId)?.quantity || 0;
      ensure(picked >= need, '方案需要「' + group.name + '」' + need + ' ' + group.measure + '，目前選品 ' + picked + ' ' + group.measure + '，請補足後再確認。');
    }
    ensure(planTotal(data, plan.id) <= plan.budget, '選品超過採購預算。');
    plan.status = 'CONFIRMED';
    touchPlan(plan, context);
    audit(data, context, 'CONFIRM_PLAN', plan.id);
    return plan;
  }

  function deletePlan(data, context, input) {
    const plan = draft(data, input);
    data.PlanItems = data.PlanItems.filter(item => item.planId !== plan.id);
    data.PlanSets = data.PlanSets.filter(line => line.planId !== plan.id);
    data.Plans = data.Plans.filter(item => item.id !== plan.id);
    audit(data, context, 'DELETE_PLAN', plan.id);
    return { id: plan.id };
  }

  // 已確認但尚未配發的採購案可退回草稿，重新調整預算與選品。
  function reopenPlan(data, context, input) {
    const plan = row(data.Plans, input.planId, '採購案');
    ensure(plan.status === 'CONFIRMED', '採購案仍為草稿。');
    ensure(plan.version === input.version, '採購案已更新，請重新載入後再操作。');
    const items = new Set(data.PlanItems.filter(item => item.planId === plan.id).map(item => item.id));
    ensure(!data.Allocations.some(entry => items.has(entry.planItemId)), '採購案已有配發紀錄，請先刪除配發後再退回草稿。');
    plan.status = 'DRAFT';
    touchPlan(plan, context);
    audit(data, context, 'REOPEN_PLAN', plan.id);
    return plan;
  }

  function deleteAllocation(data, context, input) {
    const entry = row(data.Allocations, input.id, '配發紀錄');
    data.Allocations = data.Allocations.filter(item => item.id !== entry.id);
    audit(data, context, 'DELETE_ALLOCATION', entry.id);
    return { id: entry.id };
  }

  function allocate(data, context, input) {
    const id = label(input.operationId, '配發交易識別碼', 60);
    ensure(/^[a-zA-Z0-9_-]{12,60}$/.test(id), '配發交易識別碼格式有誤。');
    const item = row(data.PlanItems, input.planItemId, '採購選品');
    const plan = row(data.Plans, item.planId, '採購案');
    const unit = row(data.Units, input.unitId, '配發單位');
    const quantity = integer(input.quantity, '配發數量', 1, 100000);
    const issueDate = date(input.date);
    const previous = data.Allocations.find(entry => entry.id === id);
    if (previous) {
      ensure(previous.planItemId === item.id && previous.unitId === unit.id && previous.quantity === quantity && previous.date === issueDate &&
        previous.createdBy === context.user.email, '配發交易已存在，內容須一致。');
      return previous;
    }
    ensure(plan.status === 'CONFIRMED' && unit.active, '採購案須已確認且配發單位須啟用。');
    const issued = data.Allocations.filter(entry => entry.planItemId === item.id).reduce((total, entry) => total + entry.quantity, 0);
    ensure(issued + quantity <= item.quantity, '配發數量超過尚可配發數量。');
    const entry = { id, planItemId: item.id, unitId: unit.id, quantity, date: issueDate, unitName: unit.name, createdAt: context.now, createdBy: context.user.email };
    data.Allocations.push(entry);
    audit(data, context, 'ALLOCATE', entry.id);
    return entry;
  }

  function quoteLinks(data, quoteId, equipmentIds) {
    ensure(Array.isArray(equipmentIds) && equipmentIds.length > 0 && equipmentIds.length <= 100, '每張估價單須關聯 1 至 100 項器材。');
    const ids = [...new Set(equipmentIds)];
    const links = ids.map(id => ({ quoteId, equipmentId: row(data.Equipment, id, '器材').id }));
    data.QuoteEquipment = data.QuoteEquipment.filter(link => link.quoteId !== quoteId).concat(links);
  }

  function quoteName(value) {
    const name = label(value, '估價單檔名', 180);
    ensure(/\.pdf$/i.test(name) && !/[\\/]/.test(name), '估價單檔名須為 PDF 且不得含路徑。');
    return name;
  }

  function csv(rows) {
    return '\uFEFF' + rows.map(entry => entry.map(value => {
      let cell = String(value ?? '');
      if (typeof value === 'string' && /^[\s\uFEFF]*[=+\-@\t\r\n]/.test(cell)) cell = "'" + cell;
      return '"' + cell.replace(/"/g, '""') + '"';
    }).join(',')).join('\r\n');
  }

  function exportPlan(data, planId) {
    const plan = row(data.Plans, planId, '採購案');
    const items = data.PlanItems.filter(entry => entry.planId === plan.id);
    const rows = [['年度', '採購案', '狀態', '器材／品牌／型號', '單位', '數量', '採購單價（元）', '小計（元）', '預算（元）', '預算餘額（元）']];
    const remaining = plan.budget - planTotal(data, plan.id);
    const status = plan.status === 'CONFIRMED' ? '已確認' : '草稿';
    for (const line of data.PlanSets.filter(entry => entry.planId === plan.id)) {
      const set = row(data.KitSets, line.setId, '方案');
      rows.push([plan.year, plan.name, status, '方案：' + row(data.Kits, set.kitId, '功能需求').name + '／' + set.name, '套', line.quantity, '', '', plan.budget, remaining]);
    }
    for (const item of items) rows.push([plan.year, plan.name, status, item.itemLabel, item.measure, item.quantity, item.unitPrice, item.quantity * item.unitPrice, plan.budget, remaining]);
    if (!items.length) rows.push([plan.year, plan.name, status, '', '', '', '', '', plan.budget, remaining]);
    return csv(rows);
  }

  function seed(data, now, id) {
    data.Units.push({ id: 'unit-east', name: '模擬東區分隊', active: true }, { id: 'unit-west', name: '模擬西區分隊', active: true });
    data.Users.push({ email: 'instructor@example.invalid', role: 'INSTRUCTOR', unitId: '', active: true },
      { email: 'procurement@example.invalid', role: 'PROCUREMENT', unitId: '', active: true },
      { email: 'unit@example.invalid', role: 'UNIT', unitId: 'unit-east', active: true },
      { email: 'viewer@example.invalid', role: 'VIEWER', unitId: '', active: true });
    data.Groups.push({ id: 'group-light', name: '個人照明', measure: '支', active: true, tag: '照明' },
      { id: 'group-fan', name: '排煙通風', measure: '台', active: true, tag: '火場排煙' });
    data.Groups.push({ id: 'group-rope', name: '繩索救援繩', measure: '條', active: true, tag: '繩索救援' },
      { id: 'group-carabiner', name: '繩索救援鉤環', measure: '個', active: true, tag: '繩索救援' },
      { id: 'group-pulley', name: '繩索救援滑輪', measure: '個', active: true, tag: '繩索救援' });
    data.Equipment.push({ id: 'equipment-light-a', groupId: 'group-light', name: '頭燈', brand: '模擬甲牌', model: 'L-100', price: 1800, active: true },
      { id: 'equipment-light-b', groupId: 'group-light', name: '頭燈', brand: '模擬乙牌', model: 'L-200', price: 2100, active: true },
      { id: 'equipment-fan', groupId: 'group-fan', name: '排煙機', brand: '模擬丙牌', model: 'F-100', price: 42000, active: true },
      { id: 'equipment-rope-a', groupId: 'group-rope', name: '救援繩', brand: '模擬甲牌', model: 'R-100', price: 9500, active: true },
      { id: 'equipment-rope-b', groupId: 'group-rope', name: '救援繩', brand: '模擬乙牌', model: 'R-200', price: 10200, active: true },
      { id: 'equipment-carabiner', groupId: 'group-carabiner', name: '鉤環', brand: '模擬甲牌', model: 'C-100', price: 1200, active: true },
      { id: 'equipment-pulley', groupId: 'group-pulley', name: '滑輪', brand: '模擬丙牌', model: 'P-100', price: 2500, active: true });
    const user = authorize(data, 'instructor@example.invalid', ['INSTRUCTOR']);
    const context = { user, now, id };
    for (const [groupId, quantity] of [['group-rope', 2], ['group-carabiner', 6], ['group-pulley', 1]]) {
      saveRecommendation(data, context, { unitId: 'unit-east', groupId, quantity });
    }
  }

  return { schema, addedColumns, addedTables, roles, staff, report, catalogers, pdfLimit, backupLimit, maxAmount, ensure, label, integer, year, email, date, empty, row, audit,
    authorize, saveCatalog, moveEquipment, deleteCatalog, saveKit, saveKitSet, saveUser, deleteUser, saveRecommendation, deleteRecommendation, saveDemand, demandSummary,
    savePlan, deletePlan, savePlanSet, planNeeds, selectItem, confirmPlan, reopenPlan, allocate, deleteAllocation, planTotal, quoteLinks, quoteName, exportPlan, seed };
})();
