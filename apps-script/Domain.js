const FEM = (() => {
  const schema = {
    Units: ['id', 'name', 'active', 'staffQuota', 'staffActual', 'parentId', 'lat', 'lng'],
    // pending：自行申請、等待管理員核准的帳號（此時 active 為 false，不能登入）。
    Users: ['email', 'role', 'unitId', 'active', 'pending', 'accountUnitId', 'pendingEmail', 'authEpoch', 'accountId', 'fullName', 'jobTitle'],
    UnitTransfers: ['id', 'accountId', 'fromUnitId', 'toUnitId', 'fromUnitName', 'toUnitName', 'status', 'requestedAt', 'reviewedAt', 'reviewedBy'],
    // consumables：耗材清單（JSON 陣列，每項 scope、name、measure、battery、accessory），accessory 為配件（平常隨主件購買，遺失時可單獨補買）；第一項的 scope 為 REFILL，其餘為 REFILL:2、REFILL:3…
    // ranking：教官團推薦的品項優先順序（品項 ID 以「、」串接，第一個為首選）；空白為未設定。
    Groups: ['id', 'name', 'measure', 'active', 'tag', 'note', 'baseName', 'perPerson', 'personalSet', 'variants', 'consumables', 'ranking'],
    // sizes：型號自己的尺寸清單（選填，以「、」分隔），同一器材的 A 廠牌可分 S／M／L、B 廠牌單一尺寸。
    // consumables：各耗材的品項設定（JSON，以耗材 scope 為鍵：price 參考單價、battery 電池種類 ID）；第一項耗材的單價仍存於 refillPrice。
    Equipment: ['id', 'groupId', 'name', 'brand', 'model', 'price', 'active', 'note', 'tag', 'colors', 'basePrice', 'refillPrice', 'category', 'spec', 'sizes', 'consumables'],
    Kits: ['id', 'name', 'active', 'tag', 'note', 'desc1', 'desc2', 'desc3'],
    // ranking：擇一組合各選項的推薦順序（選項 ID 以「、」串接），格式同 Groups.ranking。
    KitParts: ['id', 'kitId', 'groupId', 'name', 'q1', 'q2', 'q3', 'length', 'colorCoded', 'basis', 'perPeople', 'note', 'scope', 'unitAddon', 'size', 'ranking'],
    KitOptions: ['id', 'partId', 'name', 'active', 'note'],
    // scope：有耗材的器材在組合或選項中可指定全套（空白）、只算主件（BASE）或只算耗材（REFILL）。
    KitOptionItems: ['optionId', 'groupId', 'quantity', 'scope', 'length', 'colorCoded', 'size'],
    Recommendations: ['id', 'unitId', 'groupId', 'quantity', 'updatedAt', 'updatedBy', 'kitId', 'sets', 'addons'],
    Demands: ['id', 'year', 'unitId', 'groupId', 'quantity', 'recommendedQuantity', 'exceptionReason', 'note', 'updatedAt', 'updatedBy', 'kitId', 'choices', 'scope', 'owned', 'sets', 'onHand', 'addons'],
    Quotes: ['id', 'name', 'driveId', 'size', 'sha256', 'createdAt', 'createdBy', 'deletedAt'],
    // price：估價單上的單價（選填），填寫後即為該品項的最新價格。
    QuoteEquipment: ['quoteId', 'equipmentId', 'price'],
    Plans: ['id', 'year', 'name', 'budget', 'status', 'version', 'updatedAt'],
    // distribution：自訂配發分配（JSON，單位識別碼→應領數量），例如不是依系統建議量採購的器材由承辦人指定各單位數量；空白時依系統需要量。
    PlanItems: ['id', 'planId', 'groupId', 'equipmentId', 'quantity', 'unitPrice', 'itemLabel', 'measure', 'scope', 'spare', 'distribution', 'spareMode'],
    PlanKits: ['id', 'planId', 'kitId', 'level', 'choices', 'quantity', 'unitId', 'owned', 'partIds', 'personalNeeds', 'addons'],
    Allocations: ['id', 'planItemId', 'unitId', 'quantity', 'date', 'unitName', 'createdAt', 'createdBy', 'kind', 'stockKey', 'size', 'color'],
    // 各單位器材的最新數量：可按主件、耗材、長度、尺寸與顏色分開記錄。
    Stocks: ['unitId', 'groupId', 'length', 'quantity', 'updatedAt', 'updatedBy', 'source', 'size', 'color', 'scope'],
    // 調查：限定品項範圍（系統、器材），要求指定單位回報現有數量。
    Surveys: ['id', 'title', 'kits', 'groups', 'unitIds', 'dueDate', 'status', 'note', 'createdBy', 'createdAt', 'creatorUnitId'],
    SurveyReplies: ['surveyId', 'unitId', 'answeredAt', 'answeredBy'],
    Audit: ['id', 'action', 'entityId', 'by', 'at'],
    // 電池種類：統一清單（例如 3 號電池、Makita 18V），品項以下拉選單指定，避免人工輸入格式不一致；同種電池可互相支援。
    BatteryTypes: ['id', 'name', 'active'],
    // 系統設定（key／value），例如 signupApproval：自行申請的帳號是否需經管理員核准（預設需要）。
    Settings: ['key', 'value'],
    // 器材或品項的參考照片（JPEG），檔案存於附件資料夾；groupId 與 equipmentId 二擇一。
    Photos: ['id', 'groupId', 'equipmentId', 'name', 'driveId', 'size', 'sha256', 'createdAt', 'createdBy']
  };
  // 架構版 1 之後新增的欄位只能加在表格最後；舊試算表缺少這些欄位時以空白讀取，下次寫入該表時補上欄名。
  const addedColumns = { Users: ['pending', 'accountUnitId', 'pendingEmail', 'authEpoch', 'accountId', 'fullName', 'jobTitle'], Units: ['staffQuota', 'staffActual', 'parentId', 'lat', 'lng'], Groups: ['tag', 'note', 'baseName', 'perPerson', 'personalSet', 'variants', 'consumables', 'ranking'], Equipment: ['note', 'tag', 'colors', 'basePrice', 'refillPrice', 'category', 'spec', 'sizes', 'consumables'],
    Recommendations: ['kitId', 'sets', 'addons'], Demands: ['kitId', 'choices', 'scope', 'owned', 'sets', 'onHand', 'addons'], Kits: ['note', 'desc1', 'desc2', 'desc3'], KitParts: ['length', 'colorCoded', 'basis', 'perPeople', 'note', 'scope', 'unitAddon', 'size', 'ranking'], KitOptions: ['note'], PlanKits: ['unitId', 'owned', 'partIds', 'personalNeeds', 'addons'],
    Stocks: ['size', 'color', 'scope'], PlanItems: ['scope', 'spare', 'distribution', 'spareMode'], Allocations: ['kind', 'stockKey', 'size', 'color'], QuoteEquipment: ['price'], KitOptionItems: ['scope', 'length', 'colorCoded', 'size'] };
  // 配發用途：空白為一般配發（到分隊）；SPARE 備品發到分隊；STORE 備品存入局倉庫；TRANSFER 局倉庫備品調撥到分隊。
  const allocationKinds = ['', 'SPARE', 'STORE', 'TRANSFER'];
  const storeName = '局倉庫';
  // 有耗材的器材（例如膠帶台＋膠帶）可分開採購：空白為全套（主件＋耗材），REFILL 只買耗材，BASE 只買主件。
  const scopes = ['', 'REFILL', 'BASE'];
  // 品項種類：單價 1 萬元以上為財產（依單價自動判定）；未滿 1 萬元由使用者選物品－消耗品或物品－非消耗品；單價未填（0）時可先手動選。
  const propertyThreshold = 10000;
  const categories = ['', 'PROPERTY', 'CONSUMABLE', 'DURABLE'];
  const categoryNames = { PROPERTY: '財產', CONSUMABLE: '物品－消耗品', DURABLE: '物品－非消耗品' };
  const categoryOf = (item, price = item?.price) => Number(price) >= propertyThreshold ? 'PROPERTY' :
    item?.category === 'PROPERTY' && Number(price) > 0 ? '' : item?.category || '';
  const scopeNames = { '': '全套', REFILL: '只買耗材', BASE: '只買主件' };
  // 依人數配發的基準：編制人數或實際人數。
  const bases = { QUOTA: 'staffQuota', ACTUAL: 'staffActual' };
  // 架構版 1 之後新增的資料表；舊試算表缺少時視為空表，第一次寫入時建立工作表。
  // 器材可設定的分類：長度（每條長度，以條數計）、尺寸（例如 S／M／L）、顏色（顏色代號）。系統大清冊只顯示該群組啟用的分類。
  const variantKinds = ['LENGTH', 'SIZE', 'COLOR'];
  // 空白為依計量單位自動判斷（長度單位啟用長度與顏色）；NONE 為明確不使用任何分類。
  function variantValue(value) {
    const list = Array.isArray(value) ? value : String(value || '').split('、').filter(Boolean);
    if (list.length === 1 && list[0] === 'NONE') return 'NONE';
    ensure(list.every(item => variantKinds.includes(item)), '分類設定有誤。');
    return variantKinds.filter(item => list.includes(item)).join('、');
  }
  // 已停用的欄位：Groups 的 refillName、refillMeasure 原為第一項耗材名稱與計量單位的副本，改由 consumables 記錄。
  // 舊試算表或舊備份仍有這些欄位時，讀取時轉入 consumables，下次寫入該表時移除欄位。
  const retiredColumns = { Groups: ['refillName', 'refillMeasure'] };
  function adoptRetired(table, entry) {
    if (table === 'Groups') {
      const { refillName = '', refillMeasure = '', ...rest } = entry;
      if (rest.baseName && refillName && !rest.consumables) {
        rest.consumables = JSON.stringify([{ scope: 'REFILL', name: String(refillName), measure: String(refillMeasure || ''), battery: false }]);
      }
      return rest;
    }
    return entry;
  }
  const addedTables = ['UnitTransfers', 'Kits', 'KitParts', 'KitOptions', 'KitOptionItems', 'PlanKits', 'Stocks', 'Surveys', 'SurveyReplies', 'BatteryTypes', 'Settings', 'Photos'];
  // 最新數量的來源：現有數量填報（UNIT／ADMIN）、調查回報、配發，以及舊需求填報（DEMAND）。
  const stockSources = ['SURVEY', 'DEMAND', 'ALLOCATION', 'ADMIN', 'UNIT'];
  const levels = [1, 2, 3];
  const roles = ['ADMIN', 'INSTRUCTOR', 'PROCUREMENT', 'UNIT', 'VIEWER'];
  const staff = ['ADMIN', 'PROCUREMENT'];
  const report = ['ADMIN', 'PROCUREMENT', 'VIEWER'];
  const catalogers = ['ADMIN', 'INSTRUCTOR'];
  const maxAmount = 1000000000;
  const pdfLimit = 3 * 1024 * 1024;
  // 照片由瀏覽器先縮小成 JPEG 再上傳；每張上限 1 MiB，每個器材或品項最多 6 張。
  const photoLimit = 1024 * 1024;
  const photoMax = 6;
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

  function authorize(data, identity, allowed, view) {
    ensure(identity, '無法辨識登入身分，請使用已授權的 Google 帳號。');
    const address = typeof identity === 'string' ? identity.trim().toLowerCase() : identity.email;
    const user = data.Users.find(entry => entry.email === address);
    if (typeof identity !== 'string' && (!user || (user.authEpoch || '') !== identity.epoch)) {
      const error = new Error('登入已失效，請重新登入。');
      error.name = 'BusinessError';
      error.login = true;
      throw error;
    }
    ensure(user?.active, '此帳號無權限執行這項操作。');
    const effective = viewAs(data, user, view);
    ensure(allowed.includes(effective.role), effective.viewing ? '目前的「' + roleNames[effective.role] + '」視角無法執行這項操作，請切換視角。' : '此帳號無權限執行這項操作。');
    if (effective.role === 'UNIT') ensure(row(data.Units, effective.unitId, '填報單位').active, effective.viewing ? '視角單位已停用。' : '填報單位已停用。');
    return effective;
  }

  // 管理員可切換成其他角色的視角操作（例如代分隊填報）。權限與資料範圍依切換後的角色計算，異動紀錄仍記在管理員帳號。
  const roleNames = { ADMIN: '系統管理員', INSTRUCTOR: '教官團', PROCUREMENT: '採購承辦人', UNIT: '單位填報人', VIEWER: '唯讀查詢人' };
  function viewAs(data, user, view) {
    if (!view || view.role === undefined || view.role === 'ADMIN') return user;
    ensure(typeof view === 'object' && user.role === 'ADMIN', '只有系統管理員可以切換角色視角。');
    ensure(roles.includes(view.role), '視角角色有誤。');
    const unitId = view.role === 'UNIT' ? row(data.Units, view.unitId, '視角單位').id : '';
    return { ...user, role: view.role, unitId, viewing: true };
  }

  function active(value) {
    ensure(typeof value === 'boolean', '啟用狀態必須為布林值。');
    return value;
  }

  // 標籤可複選，以「、」串接存於同一欄。
  function tagList(value) {
    return String(value ?? '').split('、').map(item => item.trim()).filter(Boolean);
  }

  function tagValue(input) {
    const tags = [...new Set((Array.isArray(input) ? input : tagList(input)).map(item => label(item, '標籤', 60)))];
    ensure(tags.every(item => !item.includes('、')), '標籤名稱不可包含「、」。');
    ensure(tags.length <= 10, '每項最多 10 個標籤。');
    return tags.join('、');
  }

  // 各層級（系統、組合、選項、器材、品項）的選填備註。
  const noteOf = (input, old) => { const value = input.note ?? old?.note ?? ''; return value === '' ? '' : label(value, '備註', 500); };

  // 型號可選填顏色清單（依序為第 1、2、3…色），以「、」串接；可新增任意顏色名稱。
  function colorValue(input) {
    const colors = [...new Set((Array.isArray(input) ? input : tagList(input)).map(item => label(item, '顏色', 20)))];
    ensure(colors.every(item => !item.includes('、')), '顏色名稱不可包含「、」。');
    ensure(colors.length <= 20, '每個型號最多 20 種顏色。');
    return colors.join('、');
  }

  function sizeValue(input) {
    const sizes = [...new Set((Array.isArray(input) ? input : tagList(input)).map(item => label(item, '尺寸', 40)))];
    ensure(sizes.every(item => !item.includes('、')), '尺寸名稱不可包含「、」。');
    ensure(sizes.length <= 30, '每個型號最多 30 種尺寸。');
    return sizes.join('、');
  }

  // 職稱固定由選單選擇；Client.html 的 jobTitles 須保持相同。舊帳號原有的其他職稱可保留不變，但不能改成清單外的職稱。
  const jobTitles = ['秘書', '科長', '科員', '大隊長', '副大隊長', '分隊長', '小隊長', '隊員'];
  function jobTitleOf(value, previous = '', required = false) {
    const title = value === undefined || value === null ? '' : String(value).trim();
    if (!title) {
      ensure(!required, '請選擇職稱。');
      return '';
    }
    ensure(jobTitles.includes(title) || title === previous, '職稱請從選單選擇：' + jobTitles.join('、') + '。');
    return title;
  }
  const optionalText = (value, field, max) => value === undefined || value === null || String(value).trim() === '' ? '' : label(String(value), field, max);
  // 品項識別：有品牌與型號時以「品牌＋型號」為準，否則以名稱為準。
  const equipmentKey = item => item.brand && item.model ? 'B:' + item.brand + '\u0000' + item.model : item.name ? 'N:' + item.name : '';
  // 顯示用名稱：第一段為品牌＋型號（沒有時為名稱），另一項附在括號內。
  function equipmentText(item) {
    const brandModel = [item.brand, item.model].filter(Boolean).join(' ');
    const primary = item.brand && item.model ? brandModel : item.name || brandModel;
    const secondary = item.brand && item.model ? item.name : item.name ? brandModel : '';
    return primary + (secondary ? '（' + secondary + '）' : '');
  }
  const optionalPrice = (value, field) => value === '' || value === null || value === undefined ? '' : integer(value, field, 0, maxAmount);

  // 購買內容：只有設定主件與耗材的器材可選只買耗材或只買主件。
  const purchaseKey = (groupId, scope) => scope ? groupId + '|' + scope : groupId;
  // 一項器材可有多種耗材（例如軍刀鋸：鋸片、電池）。第一項耗材的購買內容為 REFILL（相容舊資料），其餘為 REFILL:2、REFILL:3…，刪除後編號不重用。
  function consumablesOf(group) {
    if (!group?.baseName) return [];
    if (group.consumables) {
      try {
        const list = JSON.parse(group.consumables);
        if (Array.isArray(list) && list.length) return list;
      } catch { /* 格式有誤時視為沒有耗材。 */ }
    }
    return [];
  }
  const consumableOf = (group, scope) => consumablesOf(group).find(item => item.scope === scope) || null;
  const isRefill = scope => /^REFILL(:\d+)?$/.test(scope || '');
  const scopesOf = group => group?.baseName ? ['', 'BASE', ...consumablesOf(group).map(item => item.scope)] : [''];
  const scopeMeasure = (group, scope) => (isRefill(scope) && consumableOf(group, scope)?.measure) || group.measure;
  const scopeName = (group, scope) => isRefill(scope) ? consumableOf(group, scope)?.name || '' : scope === 'BASE' ? group.baseName : group.name;
  const kitPartName = (data, part) => part.groupId ? scopeName(row(data.Groups, part.groupId, '器材'), part.scope) : part.name;
  function scopeOf(group, value) {
    const scope = value ?? '';
    ensure(scope === '' || scope === 'BASE' || isRefill(scope), '購買內容有誤。');
    ensure(!scope || group.baseName, '「' + group.name + '」沒有設定耗材，只能採購全套。');
    ensure(scopesOf(group).includes(scope), '「' + group.name + '」沒有這項耗材，請重新選擇。');
    return scope;
  }
  // 耗材清單中的配件（accessory）平常隨主件購買，遺失或損壞時才單獨補買，顯示為「配件」。
  const refillWord = (group, scope) => consumableOf(group, scope)?.accessory ? '配件' : '耗材';
  const scopeLabel = (group, scope) => !group?.baseName ? '' : isRefill(scope) ? '只買' + refillWord(group, scope) + '：' + scopeName(group, scope) : scope === 'BASE' ? '只買主件：' + group.baseName :
    '全套：' + group.baseName + '＋' + consumablesOf(group).map(item => item.name).join('＋');
  // 品項的耗材設定：{ "REFILL:2": { price, battery } }；第一項耗材（REFILL）的單價存於 refillPrice。
  function equipmentConsumables(equipment) {
    try {
      const value = JSON.parse(equipment?.consumables || '{}');
      return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    } catch { return {}; }
  }
  const batteryOf = (equipment, scope) => equipmentConsumables(equipment)[scope]?.battery || '';
  const batteryKey = name => String(name || '').normalize('NFKC').toLowerCase().replace(/\s+/g, '');

  // 單位隸屬：上級單位須存在，不可隸屬自己或自己的下轄單位（避免循環）。
  function unitParent(data, id, parentId) {
    if (!parentId) return '';
    const parent = row(data.Units, parentId, '上級單位');
    for (let cursor = parent, steps = 0; cursor; cursor = data.Units.find(unit => unit.id === cursor.parentId), steps++) {
      ensure(cursor.id !== id && steps <= data.Units.length, '上級單位不可是自己或自己的下轄單位。');
    }
    return parent.id;
  }

  // 消防單位排序：依送出的順序重排全部單位，畫面依此順序與隸屬關係顯示。
  // 拖拉到其他單位底下時一併送出 parents（{單位ID: 上級單位ID}），全部套用後再檢查是否形成循環。
  function saveUnitOrder(data, context, input) {
    ensure(context.user.role === 'ADMIN', '此角色無權維護消防單位。');
    const ids = input.ids;
    ensure(Array.isArray(ids) && ids.length === data.Units.length && new Set(ids).size === ids.length &&
      ids.every(id => data.Units.some(unit => unit.id === id)), '單位順序須包含全部單位且不可重複。');
    const parents = input.parents ?? {};
    ensure(parents && typeof parents === 'object' && !Array.isArray(parents), '單位隸屬格式有誤。');
    for (const [id, parentId] of Object.entries(parents)) {
      const unit = row(data.Units, id, '單位');
      ensure(typeof parentId === 'string' && (!parentId || data.Units.some(item => item.id === parentId)), '查無上級單位。');
      unit.parentId = parentId;
    }
    for (const unit of data.Units) unitParent(data, unit.id, unit.parentId);
    data.Units = ids.map(id => data.Units.find(unit => unit.id === id));
    audit(data, context, 'SORT_UNITS', String(ids.length));
    return { count: ids.length };
  }

  function moveCatalogGroup(data, context, input) {
    const group = row(data.Groups, input.id, '器材');
    const target = row(data.Groups, input.targetId, '目標器材');
    const tags = tagList(group.tag);
    const targetTags = tagList(target.tag);
    const sameSection = tags.length ? tags.some(tag => targetTags.includes(tag)) : !targetTags.length;
    ensure(group.id !== target.id && sameSection && ['before', 'after'].includes(input.position), '請在同一標籤區段內調整器材順序。');
    const groups = data.Groups.filter(entry => entry.id !== group.id);
    groups.splice(groups.indexOf(target) + (input.position === 'after' ? 1 : 0), 0, group);
    data.Groups = groups;
    audit(data, context, 'SORT_GROUPS', group.id);
    return { id: group.id };
  }

  const headcount = value => value === '' || value === null || value === undefined ? '' : integer(value, '人數', 0, 100000);
  // 地圖位置：緯度與經度須同時填寫或同時空白，限臺灣及離島範圍，存到小數第 5 位（約 1 公尺）。
  const coordRange = { lat: [21, 27, '緯度'], lng: [118, 123, '經度'] };
  function coordinate(value, axis) {
    if (value === '' || value === null || value === undefined) return '';
    const [min, max, name] = coordRange[axis];
    const number = Number(value);
    ensure(typeof value !== 'boolean' && Number.isFinite(number) && number >= min && number <= max, name + '須介於 ' + min + ' 至 ' + max + ' 度。');
    return Math.round(number * 100000) / 100000;
  }
  function location(input, old) {
    const lat = coordinate(input.lat === undefined ? old?.lat : input.lat, 'lat');
    const lng = coordinate(input.lng === undefined ? old?.lng : input.lng, 'lng');
    ensure((lat === '') === (lng === ''), '緯度與經度須同時填寫。');
    return { lat, lng };
  }

  // 耗材清單：input.consumables 為 [{ scope?, name, measure, battery }]；沒送時沿用舊清單。
  function consumableList(input, old, baseName) {
    if (!baseName) return '';
    const previous = consumablesOf(old);
    // 直接送回既有資料列時 consumables 為 JSON 字串。
    const given = typeof input.consumables === 'string' ? (input.consumables ? JSON.parse(input.consumables) : previous) : input.consumables ?? previous;
    if (!given.length) return '';
    ensure(Array.isArray(given) && given.length >= 1 && given.length <= 10, '每項器材的耗材為 1 至 10 項。');
    // 新增的耗材依序編號（REFILL:2、REFILL:3…），已刪除的編號不重用；第一項固定為 REFILL。
    let next = Math.max(1, ...previous.map(item => Number(item.scope.split(':')[1]) || 1), ...given.map(item => Number(String(item?.scope || '').split(':')[1]) || 1)) + 1;
    const list = given.map((item, index) => {
      const known = previous.find(entry => entry.scope === item?.scope);
      const scope = index === 0 ? 'REFILL' : known && known.scope !== 'REFILL' ? known.scope : 'REFILL:' + next++;
      const accessory = item?.accessory === true;
      ensure(!(accessory && item?.battery === true), '同一項不可同時是電池與配件。');
      return { scope, name: label(item?.name, '耗材名稱', 40), measure: optionalText(item?.measure ?? '', '耗材計量單位', 20), battery: item?.battery === true, ...(accessory ? { accessory } : {}) };
    });
    // 第一項換成別的耗材時，原第一項若仍保留，改用新編號。
    ensure(new Set(list.map(item => item.name)).size === list.length, '同一器材的耗材名稱不可重複。');
    return JSON.stringify(list);
  }
  // 電池種類名稱比對時忽略大小寫、全半形與空白，例如「MAKITA 40V」與「Makita40  V」視為同一種。
  function saveBatteryType(data, context, input, entry, old) {
    ensure(!data.BatteryTypes.some(item => item.id !== entry.id && batteryKey(item.name) === batteryKey(entry.name)),
      '已有相同的電池種類「' + (data.BatteryTypes.find(item => item.id !== entry.id && batteryKey(item.name) === batteryKey(entry.name))?.name || '') + '」，請直接選用。');
    return entry;
  }
  // 品項的耗材設定：價格與電池種類（只能選電池種類清單中的項目）。
  function equipmentConsumableValue(data, input, old) {
    const given = input.consumables === undefined || input.consumables === '' ? equipmentConsumables(old) :
      typeof input.consumables === 'string' ? equipmentConsumables({ consumables: input.consumables }) : input.consumables;
    ensure(given && typeof given === 'object' && !Array.isArray(given), '品項的耗材設定格式有誤。');
    const result = {};
    for (const [scope, value] of Object.entries(given)) {
      ensure(isRefill(scope) && value && typeof value === 'object', '品項的耗材設定格式有誤。');
      const item = {};
      if (scope !== 'REFILL' && value.price !== undefined && value.price !== '') item.price = integer(value.price, '耗材參考單價', 0, maxAmount);
      if (value.battery) item.battery = row(data.BatteryTypes, value.battery, '電池種類').id;
      if (Object.keys(item).length) result[scope] = item;
    }
    return Object.keys(result).length ? JSON.stringify(result) : '';
  }

  function saveCatalog(data, context, input) {
    const fields = { Units: '單位', Groups: '器材', Equipment: '品項', BatteryTypes: '電池種類' };
    const table = input.table;
    ensure(Object.prototype.hasOwnProperty.call(fields, table), '清冊資料類型有誤。');
    ensure(table === 'Units' ? context.user.role === 'ADMIN' : catalogers.includes(context.user.role), '此角色無權維護該類清冊。');
    const old = input.id ? row(data[table], input.id, fields[table]) : null;
    // 品項以「品牌＋型號」為主；副廠或沒有正式品牌型號時改填名稱，兩者擇一必填。
    const name = table === 'Equipment' ? optionalText(input.name, '名稱', 120) : label(input.name, fields[table] + '名稱');
    const entry = { id: old ? old.id : context.id(), name, active: active(input.active) };
    if (table === 'Groups') {
      entry.perPerson = old?.perPerson ?? '';
      entry.personalSet = old?.personalSet ?? '';
      entry.ranking = old?.ranking ?? '';
      entry.measure = label(input.measure, '計量單位', 20);
      entry.tag = tagValue(input.tags ?? input.tag);
      entry.note = noteOf(input, old);
      // 主件與耗材名稱須一起填或一起留白；已有分開採購的需求或選品時不可取消。
      const baseName = input.baseName ?? old?.baseName ?? '';
      entry.baseName = baseName ? label(baseName, '主件名稱', 40) : '';
      entry.consumables = consumableList(input, old, entry.baseName);
      const list = entry.consumables ? JSON.parse(entry.consumables) : [];
      ensure(!entry.baseName === !list.length, '有耗材的器材須同時填寫主件與耗材名稱。');
      entry.variants = variantValue(input.variants ?? old?.variants ?? '');
      const scopedRows = [...data.Demands, ...data.PlanItems, ...data.KitParts, ...data.KitOptionItems, ...data.Stocks];
      const used = scope => scopedRows.some(item => item.groupId === old?.id && (item.scope || '') === scope);
      ensure(entry.baseName || !old || !scopedRows.some(item => item.groupId === old.id && item.scope),
        '已有主件或耗材的系統品項、需求、選品或現況紀錄，無法取消耗材設定。');
      const removed = consumablesOf(old).filter(item => !list.some(next => next.scope === item.scope)).find(item => used(item.scope));
      ensure(!removed, '耗材「' + removed?.name + '」已用於系統、需求、採購或現況紀錄，無法移除，請先調整相關資料。');
    }
    if (table === 'Units') {
      entry.staffQuota = headcount(input.staffQuota ?? old?.staffQuota);
      entry.staffActual = headcount(input.staffActual ?? old?.staffActual);
      entry.parentId = unitParent(data, entry.id, input.parentId ?? old?.parentId ?? '');
      Object.assign(entry, location(input, old));
    }
    if (table === 'Equipment') {
      Object.assign(entry, { groupId: old ? old.groupId : '', brand: optionalText(input.brand, '品牌', 120), model: optionalText(input.model, '型號', 120),
        spec: optionalText(input.spec ?? old?.spec, '規格', 200), price: integer(input.price, '參考單價', 0, maxAmount),
        note: noteOf(input, old), tag: tagValue(input.tags ?? input.tag ?? old?.tag ?? ''), colors: colorValue(input.colors ?? old?.colors ?? ''), sizes: sizeValue(input.sizes ?? old?.sizes ?? ''),
        basePrice: optionalPrice(input.basePrice ?? old?.basePrice ?? '', '主件參考單價'), refillPrice: optionalPrice(input.refillPrice ?? old?.refillPrice ?? '', '耗材參考單價'),
        consumables: equipmentConsumableValue(data, input, old) });
      ensure(equipmentKey(entry), '請填寫品牌與型號；副廠或沒有正式品牌型號時，請填寫名稱。');
      const category = input.category ?? old?.category ?? '';
      ensure(categories.includes(category), '品項種類有誤。');
      ensure(category !== 'PROPERTY' || entry.price === 0 || entry.price >= propertyThreshold, '單價未滿 1 萬元，請選物品－消耗品或物品－非消耗品。');
      // 單價 1 萬元以上一律存為財產；原為財產的器材單價改為未滿 1 萬元時，須重新選物品種類。
      entry.category = entry.price >= propertyThreshold ? 'PROPERTY' : category;
      const ids = input.groupIds ?? (input.groupId === undefined ? groupsOf(old) : [input.groupId].filter(Boolean));
      placeEquipment(data, entry, ids);
    }
    if (table === 'BatteryTypes') saveBatteryType(data, context, input, entry, old);
    update(data[table], entry);
    if (table === 'Equipment' && old) {
      const allScopes = [...new Set(['', 'BASE', 'REFILL', ...Object.keys(equipmentConsumables(old)), ...Object.keys(equipmentConsumables(entry))])];
      const changed = allScopes.filter(scope => latestPrice(entry, scope) !== latestPrice(old, scope));
      if (changed.length) syncDraftPrices(data, context, entry, changed);
    }
    audit(data, context, 'SAVE_' + table.toUpperCase(), entry.id);
    return entry;
  }

  // 器材與品項大表整批儲存：依序套用每一列（器材先存），錯誤一次列出（例如「器材「破壞器材」：計量單位必填」）；
  // 任一列有誤即全部不儲存。新增的列以 ref 標記；新品項可用 groupRef 指向同批新增的器材。
  function saveCatalogBatch(data, context, input) {
    const entries = input.entries;
    ensure(Array.isArray(entries) && entries.length && entries.length <= 500, '沒有要儲存的修改，或一次超過 500 列。');
    for (const entry of entries) {
      ensure(entry && ['Groups', 'Equipment'].includes(entry.table), '整批儲存只能修改或新增器材與品項。');
      ensure(Boolean(entry.id) !== Boolean(entry.ref) && (!entry.ref || /^new-[\w-]{1,40}$/.test(entry.ref)), '整批儲存的資料列格式有誤。');
    }
    const ordered = [...entries.filter(entry => entry.table === 'Groups'), ...entries.filter(entry => entry.table === 'Equipment')];
    const errors = [];
    const created = {};
    for (const entry of ordered) {
      try {
        const { ref, groupRef, label: _label, ...fields } = entry;
        if (groupRef !== undefined) {
          ensure(created[groupRef], '所屬的新器材未建立');
          fields.groupIds = [...(fields.groupIds || []), created[groupRef]];
        }
        const saved = saveCatalog(data, context, fields);
        if (ref) created[ref] = saved.id;
      } catch (error) {
        if (error.name !== 'BusinessError') throw error;
        errors.push((entry.label ? String(entry.label).slice(0, 80) : '第 ' + (entries.indexOf(entry) + 1) + ' 列') + '：' + error.message.replace(/。$/, ''));
      }
    }
    ensure(!errors.length, '下列資料未儲存，請修正後再按「儲存」：' + errors.join('；') + '。');
    return { saved: ordered.length, created };
  }

  // 品項可先不設器材，之後再歸入群組；已用於採購選品的器材群組固定，以保留採購紀錄。
  // 一個品項可屬於多個器材，groupId 以「、」串接群組識別碼；空白代表未分組。
  const groupsOf = entry => tagList(entry?.groupId);

  // 已用於採購選品的器材不可移除，以保留採購紀錄；加入其他群組不受影響。
  function placeEquipment(data, entry, ids) {
    ensure(Array.isArray(ids) && ids.length <= 20, '每個品項最多屬於 20 個器材。');
    const groups = [...new Set(ids)].map(id => row(data.Groups, id, '器材'));
    const target = groups.map(group => group.id);
    const removed = groupsOf(entry).filter(id => !target.includes(id));
    const locked = data.PlanItems.find(item => item.equipmentId === entry.id && removed.includes(item.groupId));
    ensure(!locked, '品項已用於採購選品，無法移出「' + (data.Groups.find(group => group.id === locked?.groupId)?.name || '') + '」，請另建品項。');
    ensure(!entry.active || groups.every(group => group.active), '請先啟用對應器材，或將品項停用。');
    const clash = item => item.id !== entry.id && equipmentKey(item) === equipmentKey(entry) &&
      (target.length ? groupsOf(item).some(id => target.includes(id)) : !groupsOf(item).length);
    ensure(!data.Equipment.some(clash), target.length ? '該器材已有相同品牌及型號（或名稱）。' : '未分組品項已有相同品牌及型號（或名稱）。');
    entry.groupId = target.join('、');
    for (const id of removed) dropRanking(data.Groups.find(group => group.id === id), entry.id);
    return entry;
  }

  // 推薦順序：以「、」串接的品項或選項 ID，第一個為首選。品項移出器材或刪除時一併移除。
  const rankingOf = entry => tagList(entry?.ranking);
  function dropRanking(owner, id) {
    if (owner && rankingOf(owner).includes(id)) owner.ranking = rankingOf(owner).filter(item => item !== id).join('、');
  }

  // 教官團為同一器材的不同品牌（品項），或擇一組合的各選項，設定推薦優先順序；送出空陣列即清除。
  function saveRanking(data, context, input) {
    const order = input.order;
    ensure(Array.isArray(order) && order.length <= 100 && new Set(order).size === order.length, '推薦順序格式有誤。');
    let owner;
    if (input.groupId !== undefined) {
      owner = row(data.Groups, input.groupId, '器材');
      for (const id of order) ensure(groupsOf(row(data.Equipment, id, '品項')).includes(owner.id), '推薦順序只能包含這個器材的品項，請重新載入。');
    } else {
      owner = row(data.KitParts, input.partId, '組合');
      ensure(!owner.groupId && !owner.unitAddon, '只有擇一組合可以設定選項的推薦順序。');
      for (const id of order) ensure(row(data.KitOptions, id, '組合選項').partId === owner.id, '推薦順序只能包含這個組合的選項，請重新載入。');
    }
    owner.ranking = order.join('、');
    audit(data, context, 'SAVE_RANKING', owner.id);
    return { id: owner.id, ranking: owner.ranking };
  }

  // 拖拉分組：指定 from 時把品項從該群組移到目標群組（目標空白代表移出）；未指定 from 時以目標群組取代全部群組。
  function moveEquipment(data, context, input) {
    const entry = row(data.Equipment, input.id, '器材');
    const from = entry.groupId;
    const current = groupsOf(entry);
    const ids = input.from !== undefined ? [...current.filter(id => id !== input.from), input.groupId].filter(Boolean) : [input.groupId].filter(Boolean);
    placeEquipment(data, entry, ids);
    if (entry.groupId !== from) audit(data, context, 'MOVE_EQUIPMENT', entry.id);
    return entry;
  }

  // 只刪除沒有被其他資料使用的清冊列；已有紀錄的資料請停用，以保留歷史。
  function deleteCatalog(data, context, input) {
    const fields = { Units: '單位', Groups: '器材', Equipment: '品項', Kits: '系統', KitParts: '系統內容', KitOptions: '組合選項', BatteryTypes: '電池種類' };
    const table = input.table;
    ensure(Object.prototype.hasOwnProperty.call(fields, table), '清冊資料類型有誤。');
    ensure(table === 'Units' ? context.user.role === 'ADMIN' : catalogers.includes(context.user.role), '此角色無權維護該類清冊。');
    const entry = row(data[table], input.id, fields[table]);
    const references = {
      Units: [['下轄單位', data.Units, 'parentId'], ['帳號', data.Users, 'unitId'], ['帳號所屬單位', data.Users, 'accountUnitId'], ['待審核單位變更', data.UnitTransfers.filter(entry => entry.status === 'PENDING'), 'toUnitId'], ['建議配發量', data.Recommendations, 'unitId'], ['舊需求紀錄', data.Demands, 'unitId'], ['配發紀錄', data.Allocations, 'unitId'], ['採購案', data.PlanKits, 'unitId'], ['器材現況', data.Stocks, 'unitId']],
      Groups: [['品項', data.Equipment, 'groupId'], ['系統內容', data.KitParts, 'groupId'], ['組合選項', data.KitOptionItems, 'groupId'],
        ['建議配發量', data.Recommendations, 'groupId'], ['舊需求紀錄', data.Demands, 'groupId'], ['採購選品', data.PlanItems, 'groupId'], ['器材現況', data.Stocks, 'groupId']],
      Equipment: [['採購選品', data.PlanItems, 'equipmentId'], ['估價單', data.QuoteEquipment, 'equipmentId']],
      Kits: [['系統內容', data.KitParts, 'kitId'], ['建議配發量', data.Recommendations, 'kitId'], ['舊需求紀錄', data.Demands, 'kitId'], ['採購案', data.PlanKits, 'kitId']],
      KitParts: entry.unitAddon ? [] : [['組合選項', data.KitOptions, 'partId']],
      KitOptions: [],
      BatteryTypes: []
    }[table];
    if (table === 'BatteryTypes' && data.Equipment.some(item => Object.values(equipmentConsumables(item)).some(value => value.battery === entry.id))) {
      ensure(false, '電池種類已用於品項，無法刪除。請先改選其他電池種類，或改為停用。');
    }
    if (table === 'KitOptions') ensure(!data.KitParts.find(part => part.id === entry.partId)?.unitAddon, '請在加配組合列維護每組內容。');
    const used = references.filter(([, rows, column]) => rows.some(item => tagList(String(item[column] ?? '')).includes(entry.id))).map(([name]) => name);
    // 需求與採購案以 choices 記錄「組合→選項」，被選用的組合或選項不可刪除。
    if (table === 'KitParts' || table === 'KitOptions') {
      const picked = rows => rows.some(item => Object.entries(choiceMap(item.choices)).some(pair => pair.includes(entry.id)));
      if (picked(data.Demands)) used.push('舊需求紀錄');
      if (picked(data.PlanKits)) used.push('採購案');
    }
    if (table === 'KitParts' && [...data.Demands, ...data.PlanKits].some(line => Object.prototype.hasOwnProperty.call(choiceMap(line.owned), entry.id))) used.push('已有數量');
    if (table === 'KitParts' && data.PlanKits.some(line => planPartIds(line.partIds).includes(entry.id))) used.push('採購範圍');
    if (table === 'Groups' && data.PlanKits.some(line => Object.prototype.hasOwnProperty.call(choiceMap(line.personalNeeds), entry.id))) used.push('個人裝備採購');
    if (table === 'KitParts' && entry.unitAddon && [...data.Recommendations, ...data.Demands, ...data.PlanKits].some(line => choiceMap(line.addons)[entry.id])) used.push('單位加配');
    ensure(!used.length, fields[table] + '已用於' + used.join('、') + '，無法刪除。請先移除相關資料，或改為停用。');
    data[table] = data[table].filter(item => item.id !== entry.id);
    if (table === 'KitParts' && entry.unitAddon) {
      const ids = new Set(data.KitOptions.filter(option => option.partId === entry.id).map(option => option.id));
      data.KitOptions = data.KitOptions.filter(option => !ids.has(option.id));
      data.KitOptionItems = data.KitOptionItems.filter(item => !ids.has(item.optionId));
    }
    if (table === 'KitOptions') {
      data.KitOptionItems = data.KitOptionItems.filter(item => item.optionId !== entry.id);
      dropRanking(data.KitParts.find(part => part.id === entry.partId), entry.id);
    }
    if (table === 'Equipment') for (const id of groupsOf(entry)) dropRanking(data.Groups.find(group => group.id === id), entry.id);
    audit(data, context, 'DELETE_' + table.toUpperCase(), entry.id);
    return { id: entry.id };
  }

  // 系統（例如繩索救援系統）分三級，每級列出固定的器材數量，以及「組合」（擇一的器材組合，例如提拉組合）的組數。
  // 組合底下的選項各自列出每組需要的器材數量，例如選項一為電動上升器＋電鑽，選項二為滑輪＋咬繩器＋萬向滑輪。
  function saveKit(data, context, input) {
    const old = input.id ? row(data.Kits, input.id, '系統') : null;
    const entry = { id: old ? old.id : context.id(), name: label(input.name, '系統名稱'), active: active(input.active),
      tag: tagValue(input.tags ?? input.tag), note: noteOf(input, old), ...levelDescriptions(input.descriptions, old) };
    ensure(!data.Kits.some(item => item.id !== entry.id && item.name === entry.name), '已有相同名稱的系統。');
    update(data.Kits, entry);
    audit(data, context, 'SAVE_KIT', entry.id);
    return entry;
  }

  // 各級定義（例如第一級：可執行一般高處救援），每級選填、最多 500 字；未送出時保留原說明。
  function levelDescriptions(list, old) {
    ensure(list === undefined || (Array.isArray(list) && list.length === 3), '等級說明格式有誤。');
    return Object.fromEntries(levels.map((level, index) => ['desc' + level,
      list === undefined ? old?.['desc' + level] ?? '' : optionalText(list[index], '第' + level + '級說明', 500)]));
  }

  function placeKitPart(data, context, input, kitId) {
    const old = input?.id ? row(data.KitParts, input.id, '系統內容') : null;
    ensure(!old || !kitId || old.kitId === kitId, '系統內容不屬於這個系統，請重新載入。');
    const kit = row(data.Kits, old ? old.kitId : kitId || input.kitId, '系統');
    const choice = old ? !old.groupId : !input.groupId;
    const entry = { id: old ? old.id : context.id(), kitId: kit.id, groupId: '', name: '', length: '', colorCoded: false, note: noteOf(input, old), scope: '', unitAddon: input.unitAddon ?? old?.unitAddon ?? false, size: '', ranking: old?.ranking ?? '' };
    if (entry.unitAddon === '') entry.unitAddon = false;
    ensure(typeof entry.unitAddon === 'boolean' && (!entry.unitAddon || choice) &&
      (!old || Boolean(old.unitAddon) === entry.unitAddon), '單位加配須以獨立組合建立。');
    if (choice) {
      ensure(!input.scope, '組合請依每組內容設定。');
      entry.name = label(input.name ?? old?.name, '組合名稱');
      ensure(!data.KitParts.some(item => item.id !== entry.id && item.kitId === kit.id && !item.groupId && item.name === entry.name), '這個系統已有相同名稱的組合。');
    } else {
      const group = row(data.Groups, input.groupId || old?.groupId, '器材');
      entry.groupId = group.id;
      entry.scope = scopeOf(group, input.scope ?? old?.scope);
      ensure(!old || (old.scope || '') === entry.scope, '請新增一列來設定不同的購買內容。');
      // 以長度計量的器材（例如主繩以公尺採購）可設每條長度：各級數量改填條數，需要量換算為條數×長度，條數資訊保留給廠商與分隊。
      const length = input.length ?? old?.length ?? '';
      entry.length = length === '' || length === null || length === 0 ? '' : integer(length, '每條長度', 1, 100000);
      entry.colorCoded = (input.colorCoded ?? old?.colorCoded) === true;
      // 尺寸：同一器材可依尺寸分列（例如背心 M、L 各一列）。
      entry.size = optionalText(input.size ?? old?.size ?? '', '尺寸', 40);
      ensure(!entry.scope || (!entry.length && !entry.colorCoded && !entry.size), '主件或耗材單列按數量設定。');
      ensure(!data.KitParts.some(item => item.id !== entry.id && item.kitId === kit.id && item.groupId === entry.groupId && (item.scope || '') === entry.scope &&
        (item.length || '') === entry.length && (item.size || '') === entry.size),
        entry.length || entry.size ? '這個系統已有相同' + (entry.length ? '長度' : '') + (entry.length && entry.size ? '與' : '') + (entry.size ? '尺寸' : '') + '的此器材，請直接調整各級數量。' : '這個系統已有此器材，請直接調整各級數量。');
    }
    // 依人數配發：各級數量為「每 N 人配 M 個」，需要量為 M×人數÷N 無條件進位。
    const basis = input.basis ?? old?.basis ?? '';
    ensure(basis === '' || Object.prototype.hasOwnProperty.call(bases, basis), '人數基準有誤。');
    entry.basis = basis;
    entry.perPeople = basis ? integer(input.perPeople ?? (old?.perPeople || 1), '每幾人', 1, 1000) : '';
    for (const level of levels) entry['q' + level] = integer(input['q' + level], '第' + level + '級數量', 0, 10000);
    ensure(!entry.unitAddon || (!entry.basis && levels.every(level => entry['q' + level] === 0) && (old || input.items !== undefined)), '加配組合的數量由各單位設定，並須填寫每組內容。');
    const partGroup = data.Groups.find(group => group.id === entry.groupId);
    ensure(entry.unitAddon || levels.some(level => entry['q' + level] > 0), '「' + (entry.name || partGroup?.name + (entry.scope ? '｜' + scopeLabel(partGroup, entry.scope) : '')) + '」請至少為一個等級設定數量。');
    update(data.KitParts, entry);
    // 組合（只有一種內容的組合）：大清冊可直接送出每組內容，存成與組合同名的唯一選項；已有多個選項的組合須逐一編輯選項。
    if (choice && input.items !== undefined) {
      const options = data.KitOptions.filter(item => item.partId === entry.id);
      ensure(options.length <= 1, '「' + entry.name + '」已有多個選項，請用「編輯選項」調整各選項內容。');
      const option = { id: options[0]?.id || context.id(), partId: entry.id, name: entry.name, active: true, note: options[0]?.note || '' };
      const items = optionItems(data, option, input.items, '「' + entry.name + '」每組內容');
      update(data.KitOptions, option);
      data.KitOptionItems = data.KitOptionItems.filter(item => item.optionId !== option.id).concat(items);
    }
    // 組合與擇一組合在大清冊用同一種編輯方式：一次送出全部選項（只有一個時就是組合，選項名稱同組合名稱）。
    // 新選項建立、既有選項更新，沒有列出的既有選項刪除（已用於需求或採購的選項不可刪除，改為停用）。
    if (choice && input.options !== undefined) {
      ensure(input.items === undefined && !entry.unitAddon, '組合內容格式有誤，請重新載入。');
      const list = input.options;
      ensure(Array.isArray(list) && list.length >= 1 && list.length <= 20, '「' + entry.name + '」須有 1 至 20 個選項。');
      const existing = data.KitOptions.filter(item => item.partId === entry.id);
      const multi = list.length > 1;
      const saved = list.map((option, index) => {
        const prior = option?.id ? existing.find(item => item.id === option.id) : null;
        ensure(!option?.id || prior, '組合選項不屬於「' + entry.name + '」，請重新載入。');
        const name = multi ? label(option.name, '「' + entry.name + '」第 ' + (index + 1) + ' 個選項的名稱') : entry.name;
        const result = { id: prior?.id || context.id(), partId: entry.id, name, active: multi ? active(option.active ?? true) : true, note: noteOf(option, prior) };
        return [result, optionItems(data, result, option.items, '「' + (multi ? entry.name + '｜' + name : entry.name) + '」每組內容')];
      });
      ensure(new Set(saved.map(([option]) => option.name)).size === saved.length, '「' + entry.name + '」的選項名稱不可重複。');
      ensure(saved.some(([option]) => option.active), '「' + entry.name + '」至少要有一個啟用的選項。');
      for (const prior of existing.filter(item => !saved.some(([option]) => option.id === item.id))) {
        try { deleteCatalog(data, context, { table: 'KitOptions', id: prior.id }); } catch (error) {
          if (error.name !== 'BusinessError') throw error;
          ensure(false, '「' + entry.name + '」的選項「' + prior.name + '」' + error.message.replace(/^組合選項/, ''));
        }
      }
      for (const [option, items] of saved) {
        update(data.KitOptions, option);
        data.KitOptionItems = data.KitOptionItems.filter(item => item.optionId !== option.id).concat(items);
      }
    }
    return entry;
  }

  function saveKitPart(data, context, input) {
    const entry = placeKitPart(data, context, input);
    audit(data, context, 'SAVE_KIT_PART', entry.id);
    return entry;
  }

  // 大清冊一次儲存同一系統的所有內容與三級數量，並依送出的順序排列（試算表列順序即顯示順序）；
  // 未列出的既有內容保持不變並排在最後，刪除另以刪除按鈕處理。
  function saveKitLayout(data, context, input) {
    const kit = row(data.Kits, input.kitId, '系統');
    ensure(Array.isArray(input.parts) && input.parts.length <= 100, '系統內容最多 100 項。');
    if (input.descriptions !== undefined) Object.assign(kit, levelDescriptions(input.descriptions, kit));
    // 一併刪除的列（例如全套列改為主件、耗材分列），沿用刪除時的使用檢查，與新列同一次儲存。
    const removed = input.removed ?? [];
    ensure(Array.isArray(removed) && removed.length <= 100, '刪除的系統內容格式有誤。');
    for (const id of removed) {
      const part = row(data.KitParts, id, '系統內容');
      ensure(part.kitId === kit.id, '系統內容不屬於這個系統，請重新載入。');
      ensure(!input.parts.some(item => item?.id === id), '同一列不可同時儲存與刪除。');
      deleteCatalog(data, context, { table: 'KitParts', id });
    }
    const entries = input.parts.map(part => placeKitPart(data, context, part, kit.id));
    const listed = new Set(entries.map(entry => entry.id));
    ensure(listed.size === entries.length, '同一列內容不可重複送出。');
    data.KitParts = [...data.KitParts.filter(part => part.kitId !== kit.id), ...entries,
      ...data.KitParts.filter(part => part.kitId === kit.id && !listed.has(part.id))];
    audit(data, context, 'SAVE_KIT_LAYOUT', kit.id);
    return { kitId: kit.id, parts: entries.length };
  }

  function optionItems(data, option, list, caption) {
    ensure(Array.isArray(list) && list.length >= 1 && list.length <= 30, caption + '須包含 1 至 30 項器材。');
    const items = list.map(item => {
      const group = row(data.Groups, item?.groupId, '器材');
      ensure(!option.active || group.active, caption + '包含已停用的器材。');
      const scope = scopeOf(group, item.scope || '');
      // 組合內的器材可像系統內容一樣設每條長度、尺寸與顏色代號（例如每組 2 條 50 公尺主繩、依顏色區分）；主件或耗材按數量設定。
      const length = item.length === undefined || item.length === null || item.length === '' || item.length === 0 ? '' : integer(item.length, '每條長度', 1, 100000);
      const entry = { optionId: option.id, groupId: group.id, quantity: integer(item.quantity, '每組器材數量', 1, 10000), scope,
        length, colorCoded: item.colorCoded === true, size: optionalText(item.size, '尺寸', 40) };
      ensure(!scope || (!entry.length && !entry.colorCoded && !entry.size), caption + '的主件或耗材按數量設定，不可設每條長度、尺寸或顏色代號。');
      return entry;
    });
    ensure(new Set(items.map(item => [item.groupId, item.scope, item.length, item.size].join('|'))).size === items.length,
      caption + '的器材不可重複（同器材須以每條長度或尺寸區分），請合併數量。');
    return items;
  }

  function saveKitOption(data, context, input) {
    const old = input.id ? row(data.KitOptions, input.id, '組合選項') : null;
    const part = row(data.KitParts, old ? old.partId : input.partId, '組合');
    ensure(!part.groupId, '只有組合可以加入選項。');
    ensure(!part.unitAddon, '單位加配組合使用固定內容，請在大清冊編輯。');
    const entry = { id: old ? old.id : context.id(), partId: part.id, name: label(input.name, '選項名稱'), active: active(input.active), note: noteOf(input, old) };
    ensure(!data.KitOptions.some(item => item.id !== entry.id && item.partId === part.id && item.name === entry.name), '這個組合已有相同名稱的選項。');
    const items = optionItems(data, entry, input.items, '每個選項');
    update(data.KitOptions, entry);
    data.KitOptionItems = data.KitOptionItems.filter(item => item.optionId !== entry.id).concat(items);
    audit(data, context, 'SAVE_KIT_OPTION', entry.id);
    return entry;
  }

  function choiceMap(value) {
    if (!value) return {};
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch { return {}; }
  }

  function planPartIds(value) {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch { return []; }
  }

  function resolveAddons(data, kitId, input) {
    if (input === '' || input === undefined) return '';
    let given = input;
    if (typeof input === 'string') {
      try { given = JSON.parse(input); }
      catch { ensure(false, '加配組合格式有誤。'); }
    }
    ensure(given && typeof given === 'object' && !Array.isArray(given), '加配組合格式有誤。');
    const entries = Object.entries(given).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).filter(([id, count]) => {
      ensure(data.KitParts.some(part => part.id === id && part.kitId === kitId && part.unitAddon), '請選擇同一系統的加配組合。');
      return integer(count, '加配組數', 0, 99) > 0;
    });
    return entries.length ? JSON.stringify(Object.fromEntries(entries)) : '';
  }
  const defaultAddons = (data, kitId, unitId) => data.Recommendations.find(entry => entry.kitId === kitId && entry.unitId === unitId)?.addons || '';
  const partTotal = (part, level, unit, sets, addons) => part.unitAddon ? addons[part.id] || 0 : partCount(part, level, unit) * sets;
  const kitOptionId = (data, part, picked) => part.unitAddon ? data.KitOptions.find(option => option.partId === part.id && option.active)?.id : picked[part.id];

  // 依等級整理需要選擇的組合，回傳固定順序的 JSON，例如 {"提拉組合ID":"選項二ID"}；該級數量為 0 的組合不需選擇。
  function resolveChoices(data, kitId, level, input, partIds = []) {
    const given = input && typeof input === 'object' && !Array.isArray(input) ? input : choiceMap(input);
    const result = {};
    for (const part of data.KitParts.filter(item => item.kitId === kitId && !item.groupId && item['q' + level] > 0 && (!partIds.length || partIds.includes(item.id)))) {
      const usable = data.KitOptions.filter(item => item.partId === part.id && item.active);
      // 只有一個啟用選項（組合）時不必選擇，直接採用。
      const option = data.KitOptions.find(item => item.id === given[part.id]) || (!given[part.id] && usable.length === 1 ? usable[0] : null);
      ensure(option && option.partId === part.id && option.active, '請為「' + part.name + '」選擇一個啟用的選項。');
      result[part.id] = option.id;
    }
    return JSON.stringify(result);
  }

  // 依人數配發的列需要單位的人數才能計算；未指定單位時以 0 人計。
  function partCount(part, level, unit) {
    const count = part['q' + level] || 0;
    if (!part.basis) return count;
    const people = Number(unit?.[bases[part.basis]]) || 0;
    return Math.ceil(count * people / (part.perPeople || 1));
  }

  // 系統等級是配發標準；單位已有的數量以 {"系統內容ID":數量} 記錄（器材列為條數或個數，組合列為組數），實際需補＝標準－已有，最少 0。
  function resolveOwned(data, kitId, level, input, unitId, sets = 1, partIds = [], addons = {}) {
    const given = input && typeof input === 'object' && !Array.isArray(input) ? input : choiceMap(input);
    const unit = unitId ? data.Units.find(item => item.id === unitId) : null;
    const result = {};
    for (const [partId, value] of Object.entries(given)) {
      const part = data.KitParts.find(item => item.id === partId && item.kitId === kitId);
      ensure(part && (!partIds.length || partIds.includes(partId)), '已有數量對應的系統內容有誤。');
      const owned = integer(value, '「' + kitPartName(data, part) + '」已有數量', 0, 100000);
      ensure(owned <= partTotal(part, level, unit, sets, addons), '「' + kitPartName(data, part) + '」已有數量不可超過該級標準。');
      if (owned) result[partId] = owned;
    }
    return Object.keys(result).length ? JSON.stringify(result) : '';
  }

  // 需補數量以整批計：標準×套數－已有（已有為各套合計），最少 0。
  function kitNeeds(data, kitId, level, choices, unitId, owned, sets = 1, partIds = [], addons = {}) {
    const picked = choiceMap(choices);
    const have = choiceMap(owned);
    const unit = unitId ? data.Units.find(item => item.id === unitId) : null;
    const needs = {};
    const add = (groupId, quantity) => { if (quantity) needs[groupId] = (needs[groupId] || 0) + quantity; };
    for (const part of data.KitParts.filter(item => item.kitId === kitId && (!partIds.length || partIds.includes(item.id)))) {
      const count = Math.max(0, partTotal(part, level, unit, sets, addons) - (Number(have[part.id]) || 0));
      if (part.groupId) add(purchaseKey(part.groupId, part.scope), count * (part.length || 1));
      else if (count) {
        const optionId = kitOptionId(data, part, picked);
        for (const item of data.KitOptionItems.filter(entry => entry.optionId === optionId)) add(purchaseKey(item.groupId, item.scope), count * item.quantity * (item.length || 1));
      }
    }
    return needs;
  }

  // 建議量與需求的對象為器材或系統其中之一。
  function target(data, input) {
    ensure(Boolean(input.groupId) !== Boolean(input.kitId), '請選擇一個器材或系統。');
    if (input.kitId) {
      const kit = row(data.Kits, input.kitId, '系統');
      return { groupId: '', kitId: kit.id, active: kit.active };
    }
    const group = row(data.Groups, input.groupId, '器材');
    return { groupId: group.id, kitId: '', active: group.active };
  }
  const sameTarget = (entry, goal) => entry.groupId === goal.groupId && (entry.kitId || '') === goal.kitId;

  function saveUser(data, context, input) {
    const address = email(input.email);
    ensure(roles.includes(input.role), '角色有誤。');
    const enabled = active(input.active);
    const previous = data.Users.find(user => user.email === address);
    const unitId = input.role === 'UNIT' ? row(data.Units, input.unitId, '填報單位').id : '';
    const selectedUnit = input.accountUnitId ?? previous?.accountUnitId ?? '';
    const accountUnitId = unitId || (selectedUnit ? row(data.Units, selectedUnit, '帳號單位').id : '');
    ensure(previous || !data.Users.some(user => user.pendingEmail === address), '此信箱已有待核准的變更申請。');
    ensure(address !== context.user.email || (enabled && input.role === 'ADMIN'), '目前登入的管理員必須保持啟用。');
    // 管理員儲存帳號即視為已處理申請，清除待審核。
    const newScope = !previous || previous.active !== enabled || previous.role !== input.role ||
      (previous.unitId || '') !== unitId || membershipUnit(previous) !== accountUnitId;
    const entry = { email: address, role: input.role, unitId, active: enabled, pending: false, accountUnitId,
      pendingEmail: previous?.pendingEmail || '', authEpoch: newScope ? context.id() : previous.authEpoch || '',
      accountId: previous?.accountId || context.id(), fullName: optionalText(input.fullName ?? previous?.fullName, '姓名', 80),
      jobTitle: jobTitleOf(input.jobTitle ?? previous?.jobTitle, previous?.jobTitle) };
    if (previous && membershipUnit(previous) !== accountUnitId) {
      rejectOutstandingTransfer(data, entry, context);
      if (accountUnitId) {
        const transfer = newTransfer(data, context, entry, membershipUnit(previous), row(data.Units, accountUnitId, '所屬單位'));
        finishTransfer(transfer, context, 'APPROVED');
      }
    }
    const index = data.Users.findIndex(user => user.email === address);
    if (index < 0) data.Users.push(entry);
    else data.Users[index] = entry;
    audit(data, context, 'SAVE_USER', address);
    const { authEpoch, ...result } = entry;
    return result;
  }

  // 只移除名單列；歷史紀錄的建立者與異動帳號保留原文字。
  function deleteUser(data, context, input) {
    const address = email(input.email);
    ensure(address !== context.user.email, '無法刪除目前登入的管理員帳號。');
    const index = data.Users.findIndex(user => user.email === address);
    ensure(index >= 0, '查無此帳號。');
    rejectOutstandingTransfer(data, data.Users[index], context);
    data.Users.splice(index, 1);
    audit(data, context, 'DELETE_USER', address);
    return { email: address };
  }

  function saveRecommendation(data, context, input) {
    const unit = row(data.Units, input.unitId, '消防單位');
    const goal = target(data, input);
    ensure(unit.active && goal.active, '單位及建議項目必須為啟用狀態。');
    // 系統的建議值為等級 1 至 3。
    const quantity = goal.kitId ? integer(input.quantity, '建議等級', 1, 3) : integer(input.quantity, '建議配發數量', 0, 100000);
    const existing = data.Recommendations.find(entry => entry.unitId === unit.id && sameTarget(entry, goal));
    const entry = { id: existing ? existing.id : context.id(), unitId: unit.id, groupId: goal.groupId,
      quantity, updatedAt: context.now, updatedBy: context.user.email, kitId: goal.kitId,
      sets: goal.kitId ? integer(input.sets ?? existing?.sets ?? 1, '套數', 1, 99) : '',
      addons: goal.kitId ? resolveAddons(data, goal.kitId, input.addons ?? existing?.addons) : '' };
    update(data.Recommendations, entry);
    audit(data, context, 'SAVE_RECOMMENDATION', entry.id);
    return entry;
  }

  // 建議配發大清冊：一次儲存多個「單位×系統」的建議等級，0 代表不配發（刪除建議）；整批驗證後才套用。
  function saveKitRecommendations(data, context, input) {
    ensure(Array.isArray(input.changes) && input.changes.length >= 1 && input.changes.length <= 2000, '請送出 1 至 2000 筆建議等級。');
    ensure(new Set(input.changes.map(change => change?.unitId + '|' + change?.kitId)).size === input.changes.length, '同一單位與系統不可重複送出。');
    const plan = input.changes.map(change => {
      const unit = row(data.Units, change?.unitId, '消防單位');
      const kit = row(data.Kits, change.kitId, '系統');
      const level = integer(change.level, '建議等級', 0, 3);
      const sets = level ? integer(change.sets ?? 1, '「' + unit.name + '」套數', 1, 99) : '';
      ensure(!level || (unit.active && kit.active), '「' + unit.name + '」或「' + kit.name + '」已停用，無法設定建議等級。');
      const addons = level ? resolveAddons(data, kit.id, change.addons ?? defaultAddons(data, kit.id, unit.id)) : '';
      return { unit, kit, level, sets, addons };
    });
    let saved = 0, removed = 0;
    for (const { unit, kit, level, sets, addons } of plan) {
      const existing = data.Recommendations.find(entry => entry.unitId === unit.id && entry.kitId === kit.id && !entry.groupId);
      if (!level) {
        if (existing) { data.Recommendations = data.Recommendations.filter(entry => entry !== existing); removed++; }
        continue;
      }
      update(data.Recommendations, { id: existing ? existing.id : context.id(), unitId: unit.id, groupId: '', quantity: level,
        updatedAt: context.now, updatedBy: context.user.email, kitId: kit.id, sets, addons });
      saved++;
    }
    audit(data, context, 'SAVE_KIT_RECOMMENDATIONS', saved + '/' + removed);
    return { saved, removed };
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
    // 系統以等級填報（0 為取消），並為該級有數量的組合選擇選項；採購承辦人可改選選項。
    const period = year(input.year);
    const quantity = goal.kitId ? integer(input.quantity, '申請等級', 0, 3) : integer(input.quantity, '需求數量', 0, 100000);
    const choices = goal.kitId ? (quantity ? resolveChoices(data, goal.kitId, quantity, input.choices) : '{}') : '';
    // 套數：一般單位一套，訓練中心等可申請多套（1～99）。
    const sets = goal.kitId && quantity ? integer(input.sets ?? 1, '套數', 1, 99) : '';
    const scope = goal.kitId ? '' : scopeOf(row(data.Groups, goal.groupId, '器材'), input.scope);
    // 器材需求可選填現有數量（只限全套），寫入最新數量。
    const onHand = goal.kitId || scope || input.onHand === undefined || input.onHand === null || input.onHand === '' ? '' : integer(input.onHand, '現有數量', 0, 100000);
    const note = input.note ? label(input.note, '備註', 500) : '';
    // 建議配發量以全套計；只買耗材或主件的補充需求不受建議量限制。
    const recommendation = scope ? null : data.Recommendations.find(entry => entry.unitId === unit.id && sameTarget(entry, goal));
    const recommendedQuantity = recommendation ? recommendation.quantity : '';
    const exceeds = recommendation && (quantity > recommendation.quantity || (goal.kitId && quantity === recommendation.quantity && sets > (recommendation.sets || 1)));
    ensure(!exceeds || input.exceptionReason, goal.kitId ? '申請等級高於建議等級，請填寫理由。' : '需求超過建議配發量，請填寫超量理由。');
    const exceptionReason = exceeds ? label(input.exceptionReason, '超量理由', 500) : '';
    const old = data.Demands.find(item => item.year === period && item.unitId === unit.id && sameTarget(item, goal) && (item.scope || '') === scope);
    const addons = goal.kitId && quantity ? (old?.quantity ? old.addons || '' : recommendation?.addons || '') : '';
    const owned = goal.kitId && quantity ? resolveOwned(data, goal.kitId, quantity, input.owned, unit.id, sets, [], choiceMap(addons)) : '';
    const entry = { id: old ? old.id : context.id(), year: period, unitId: unit.id, groupId: goal.groupId, quantity, recommendedQuantity,
      exceptionReason, note, updatedAt: context.now, updatedBy: context.user.email, kitId: goal.kitId, choices, scope, owned, sets, onHand, addons };
    update(data.Demands, entry);
    // 填報即更新最新數量：系統依「已有」換算到各器材，單項器材依現有數量。
    if (goal.kitId && quantity) {
      for (const stock of kitStock(data, goal.kitId, quantity, choices, owned, unit, choiceMap(addons))) setStockTotal(data, context, unit.id, stock.groupId, stock.length, stock.quantity, 'DEMAND', stock.size);
    }
    if (onHand !== '') setStockTotal(data, context, unit.id, goal.groupId, '', onHand, 'DEMAND');
    audit(data, context, 'SAVE_DEMAND', entry.id);
    return entry;
  }

  function demandSummary(demands) {
    const totals = new Map();
    for (const demand of demands) {
      const key = demand.year + '|' + demand.groupId + '|' + (demand.kitId || '') + '|' + (demand.scope || '');
      if (!totals.has(key)) totals.set(key, { year: demand.year, groupId: demand.groupId, kitId: demand.kitId || '', scope: demand.scope || '', quantity: 0, units: 0, exceptions: 0, combos: {} });
      const total = totals.get(key);
      // 系統的需求以套計：每個單位一套，依「等級＋選項」分組統計。
      if (demand.kitId) {
        if (demand.quantity > 0) {
          total.quantity += demand.sets || 1;
          const combo = demand.quantity + '|' + demand.choices + (demand.addons ? '|' + demand.addons + '|' + (demand.sets || 1) : '');
          total.combos[combo] = (total.combos[combo] || 0) + 1;
        }
      } else total.quantity += demand.quantity;
      if (demand.quantity > 0) total.units++;
      if (demand.exceptionReason) total.exceptions++;
    }
    return [...totals.values()];
  }

  // 同一品項全系統只有一個價格：器材主清冊、採購選品或估價單任一處更新單價，就是該品項的最新價格，
  // 並同步所有草稿採購案中該品項的採購單價；已確認的採購案保留確認時的單價。
  const priceField = scope => scope === 'REFILL' ? 'refillPrice' : scope === 'BASE' ? 'basePrice' : 'price';
  function latestPrice(equipment, scope) {
    const value = isRefill(scope) && scope !== 'REFILL' ? equipmentConsumables(equipment)[scope]?.price : equipment?.[priceField(scope)];
    return Number.isSafeInteger(value) ? value : 0;
  }
  function syncDraftPrices(data, context, equipment, scopes) {
    const drafts = new Map(data.Plans.filter(plan => plan.status === 'DRAFT').map(plan => [plan.id, plan]));
    const touched = new Set();
    for (const item of data.PlanItems) {
      const scope = item.scope || '';
      const price = latestPrice(equipment, scope);
      if (item.equipmentId !== equipment.id || !drafts.has(item.planId) || !scopes.includes(scope) || !price || item.unitPrice === price) continue;
      item.unitPrice = price;
      touched.add(item.planId);
    }
    touched.forEach(id => touchPlan(drafts.get(id), context));
  }
  function setLatestPrice(data, context, equipment, scope, price) {
    if (!price) return;
    // 種類不改寫：顯示與匯出依單價判定（1 萬元以上為財產），單價回到 1 萬元以下時沿用原本選的物品種類。
    if (isRefill(scope) && scope !== 'REFILL') {
      const settings = equipmentConsumables(equipment);
      settings[scope] = { ...(settings[scope] || {}), price };
      equipment.consumables = JSON.stringify(settings);
    } else equipment[priceField(scope)] = price;
    syncDraftPrices(data, context, equipment, [scope]);
  }

  // 一次把草稿採購案的全部選品改為品項的最新價格（沒有參考單價的品項保留原單價）。
  function refreshPlanPrices(data, context, input) {
    const plan = draft(data, input);
    let changed = 0;
    for (const item of data.PlanItems.filter(entry => entry.planId === plan.id)) {
      const price = latestPrice(data.Equipment.find(entry => entry.id === item.equipmentId), item.scope || '');
      if (price && price !== item.unitPrice) { item.unitPrice = price; changed++; }
    }
    touchPlan(plan, context);
    audit(data, context, 'REFRESH_PLAN_PRICES', plan.id);
    return { ...plan, changed };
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
    const plan = existing || { id: context.id(), year: period, status: 'DRAFT', version: 0 };
    Object.assign(plan, { name: label(input.name, '採購案名稱'), budget });
    touchPlan(plan, context);
    update(data.Plans, plan);
    audit(data, context, 'SAVE_PLAN', plan.id);
    return plan;
  }

  // 草稿依應領量保留一般配發數量，超出部分才是備品。
  function syncPlanSpares(data, planId) {
    const items = data.PlanItems.filter(item => item.planId === planId);
    if (!items.some(item => item.spareMode !== 'MANUAL')) return;
    const needs = planNeeds(data, planId);
    const keyOf = item => purchaseKey(item.groupId, item.scope);
    const assigned = item => distributionTotal(item.distribution);
    const reserves = new Map();
    for (const pool of planBatteryPools(data, planId).filter(pool => pool.keys.length > 1)) {
      const members = items.filter(item => pool.keys.includes(keyOf(item))).sort((a, b) => a.id.localeCompare(b.id));
      let remaining = pool.shared - members.reduce((sum, item) => sum +
        (item.spareMode === 'MANUAL' ? item.quantity - (item.spare || 0) : assigned(item)), 0);
      for (const item of members.filter(item => item.spareMode !== 'MANUAL')) {
        const extra = Math.min(Math.max(remaining, 0), Math.max(item.quantity - assigned(item), 0));
        reserves.set(item.id, assigned(item) + extra);
        remaining -= extra;
      }
    }
    for (const item of items.filter(item => item.spareMode !== 'MANUAL')) {
      const target = reserves.get(item.id) ?? Math.max(needs[keyOf(item)] || 0, assigned(item));
      if (target || reserves.has(item.id)) {
        item.spare = Math.max(item.quantity - target, 0);
        item.spareMode = 'AUTO';
      } else if (item.spareMode === 'AUTO') item.spare = 0;
    }
  }

  function reorderPlanItems(data, context, input) {
    const plan = draft(data, input);
    const items = data.PlanItems.filter(item => item.planId === plan.id);
    ensure(Array.isArray(input.ids) && input.ids.length === items.length && new Set(input.ids).size === items.length,
      '選品順序不完整，請重新載入。');
    const byId = new Map(items.map(item => [item.id, item]));
    ensure(input.ids.every(id => byId.has(id)), '選品順序含其他採購案的資料。');
    const ordered = input.ids.map(id => byId.get(id));
    let index = 0;
    data.PlanItems = data.PlanItems.map(item => item.planId === plan.id ? ordered[index++] : item);
    touchPlan(plan, context);
    audit(data, context, 'REORDER_PLAN_ITEMS', plan.id);
    return plan;
  }

  function editPlanItems(data, context, input) {
    const plan = draft(data, input);
    ensure(Array.isArray(input.entries) && input.entries.length && input.entries.length <= 200 &&
      new Set(input.entries.map(entry => entry?.id)).size === input.entries.length, '請貼上 1 至 200 列不同的選品。');
    for (const entry of input.entries) {
      const item = row(data.PlanItems, entry?.id, '採購選品');
      ensure(item.planId === plan.id, '選品不屬於這個採購案。');
      if (entry.quantity !== undefined) integer(entry.quantity, '「' + item.itemLabel + '」採購數量', 1, 100000);
      selectItem(data, context, { planId: plan.id, version: plan.version, equipmentId: item.equipmentId, groupId: item.groupId,
        scope: item.scope, quantity: entry.quantity ?? item.quantity, unitPrice: entry.unitPrice ?? item.unitPrice });
    }
    return plan;
  }

  function selectItem(data, context, input) {
    const plan = draft(data, input);
    const quantity = integer(input.quantity, '採購數量', 0, 100000);
    const equipment = row(data.Equipment, input.equipmentId, '品項');
    const memberships = groupsOf(equipment);
    ensure(memberships.length, '請先將品項歸入器材，再加入採購。');
    const groupId = input.groupId || (memberships.length === 1 ? memberships[0] : '');
    ensure(memberships.includes(groupId), '這個品項屬於多個器材，請選擇要用在哪個器材。');
    const group = row(data.Groups, groupId, '器材');
    // 同一器材、同一購買內容限選一款；有耗材的群組可另選只買耗材或只買主件。
    const scope = scopeOf(group, input.scope);
    const existing = data.PlanItems.find(item => item.planId === plan.id && item.groupId === group.id && (item.scope || '') === scope);
    if (quantity) {
      ensure(group.active && equipment.active, '器材及品項必須為啟用狀態。');
      const unitPrice = integer(input.unitPrice, '採購單價', 0, maxAmount);
      // 備品是多買的數量，含在採購數量內；系統需要量只計非備品。
      const spareMode = input.spareMode === 'AUTO' ? 'AUTO' : input.spare !== undefined ? 'MANUAL' : existing?.spareMode || '';
      const spare = integer(input.spareMode === 'AUTO' ? 0 : input.spare ?? Math.min(existing?.spare || 0, quantity), '其中備品數量', 0, quantity);
      // 選品可超過預算（預算餘額顯示負數），確認採購時才須在預算內。
      // 選品時可一併送出各單位分配（distribution）；未送出時保留原分配。
      const capacity = spareMode === 'MANUAL' ? quantity - spare : quantity;
      const distribution = input.distribution === undefined ? existing?.distribution || '' : distributionValue(data, input.distribution, capacity);
      const assigned = distributionTotal(distribution);
      ensure(assigned <= capacity, '已自訂配發分配 ' + assigned + '，採購數量扣除備品後不可少於分配總數，請先調整配發分配。');
      update(data.PlanItems, { id: existing ? existing.id : context.id(), planId: plan.id, groupId: group.id, distribution,
        equipmentId: equipment.id, quantity, unitPrice, measure: scopeMeasure(group, scope), scope, spare, spareMode,
        itemLabel: equipmentText(equipment) + (scope ? '（' + scopeLabel(group, scope) + '）' : '') });
      // 採購單價即為該品項的最新價格，同步器材主清冊與其他草稿採購案。
      setLatestPrice(data, context, equipment, scope, unitPrice);
    } else {
      ensure(existing && existing.equipmentId === equipment.id, '請選擇目前已選品的品項刪除。');
      data.PlanItems = data.PlanItems.filter(item => item.id !== existing.id);
    }
    touchPlan(plan, context);
    audit(data, context, 'SELECT_ITEM', plan.id);
    return plan;
  }

  // 採購案以「系統＋等級＋組合選項」為一列並填套數，同一系統可混用不同等級或選項；系統只決定各器材需要量，廠牌型號仍由選品決定。
  function savePlanKit(data, context, input) {
    const plan = draft(data, input);
    if (input.lineId) {
      const line = row(data.PlanKits, input.lineId, '採購系統');
      ensure(line.planId === plan.id, '這個採購案沒有這一列系統。');
      data.PlanKits = data.PlanKits.filter(entry => entry.id !== line.id);
    } else {
      const kit = row(data.Kits, input.kitId, '系統');
      ensure(kit.active, '系統必須為啟用狀態。');
      placePlanKit(data, context, plan, kit, integer(input.level, '等級', 1, 3), input.choices, input.unitId || '', integer(input.quantity, '套數', 1, 100000), input.owned);
    }
    touchPlan(plan, context);
    audit(data, context, 'SAVE_PLAN_KIT', plan.id);
    return plan;
  }

  // 採購案的系統一律對應單位（分隊），才能依單位人數、已有數量與跨系統共用計算需要量。
  function placePlanKit(data, context, plan, kit, level, input, unitId, quantity, ownedInput, partIds = [], addonSnapshot, expectedAddons) {
    ensure(unitId, '請指定單位：採購案的系統須對應到分隊。');
    ensure(row(data.Units, unitId, '單位').active, '單位須為啟用狀態。');
    const partIdsText = partIds.length ? label(JSON.stringify(partIds), '採購品項', 50000) : '';
    const assigned = Object.entries(choiceMap(addonSnapshot ?? defaultAddons(data, kit.id, unitId)));
    const addons = resolveAddons(data, kit.id, Object.fromEntries(assigned.filter(([id]) => !partIds.length || partIds.includes(id))));
    const counts = choiceMap(addons);
    ensure(expectedAddons === undefined || resolveAddons(data, kit.id, expectedAddons) === addons, '單位加配已異動，請重新載入並核對採購數量。');
    ensure(!partIds.length || data.KitParts.some(part => partIds.includes(part.id) && (part['q' + level] > 0 || counts[part.id])), '所選品項在此單位沒有配發數量。');
    const choices = resolveChoices(data, kit.id, level, input, partIds);
    const owned = resolveOwned(data, kit.id, level, ownedInput, unitId, quantity, partIds, counts);
    const same = data.PlanKits.find(line => line.planId === plan.id && line.kitId === kit.id && line.level === level && line.choices === choices &&
      (line.unitId || '') === unitId && (line.owned || '') === owned && (line.partIds || '') === partIdsText);
    ensure(!Object.keys(counts).length || !data.PlanKits.some(line => line !== same && line.planId === plan.id && line.kitId === kit.id &&
      line.unitId === unitId && Object.keys(choiceMap(line.addons)).some(id => counts[id])), '這個單位的加配組合已在本採購案，請在選擇採購品項中取消重複勾選。');
    return update(data.PlanKits, { id: same ? same.id : context.id(), planId: plan.id, kitId: kit.id, level, choices, quantity, unitId, owned, partIds: partIdsText, personalNeeds: '', addons });
  }

  // 一次為多個單位加入同一系統：每個單位各一列，等級、套數、組合選項與已有數量可各不相同；整批驗證後才套用。
  function savePlanKits(data, context, input) {
    const plan = draft(data, input);
    ensure(Array.isArray(input.lines) && input.lines.length >= 1 && input.lines.length <= 500, '請選擇 1 至 500 個單位。');
    ensure(new Set(input.lines.map(line => line?.unitId)).size === input.lines.length, '同一單位不可重複。');
    if (input.personal === true) {
      const eligible = data.Groups.filter(group => group.perPerson > 0 && data.Equipment.some(item => personalModel(group, item)));
      const groupIds = selectedPlanIds(input.groupIds, eligible, '個人裝備');
      for (const line of input.lines) placePlanPersonal(data, context, plan, line.unitId, groupIds);
    } else {
      const kit = row(data.Kits, input.kitId, '系統');
      ensure(kit.active, '系統必須為啟用狀態。');
      const parts = data.KitParts.filter(part => part.kitId === kit.id);
      const ids = input.partIds === undefined ? [] : selectedPlanIds(input.partIds, parts, '系統品項');
      const partIds = ids.length === parts.length ? [] : ids;
      for (const line of input.lines) {
        placePlanKit(data, context, plan, kit, integer(line.level, '等級', 1, 3), line.choices, line.unitId, integer(line.quantity, '套數', 1, 100000), line.owned, partIds, undefined, line.addons);
      }
    }
    touchPlan(plan, context);
    audit(data, context, 'SAVE_PLAN_KITS', plan.id + '/' + input.lines.length);
    return { ...plan, added: input.lines.length };
  }

  function selectedPlanIds(ids, eligible, caption) {
    ensure(Array.isArray(ids) && ids.length > 0 && new Set(ids).size === ids.length &&
      ids.every(id => eligible.some(entry => entry.id === id)), '請勾選有效的' + caption + '。');
    return [...ids].sort();
  }

  function placePlanPersonal(data, context, plan, unitId, groupIds) {
    const unit = row(data.Units, unitId, '單位');
    ensure(unit.active, '單位須為啟用狀態。');
    const people = integer(unit.staffActual, '「' + unit.name + '」實際人數', 0, 100000);
    const needs = Object.fromEntries(groupIds.map(id => [id, people * row(data.Groups, id, '器材').perPerson]));
    const same = data.PlanKits.find(line => line.planId === plan.id && !line.kitId && line.unitId === unitId);
    update(data.PlanKits, { id: same?.id || context.id(), planId: plan.id, kitId: '', level: '', choices: '', quantity: 1,
      unitId, owned: '', partIds: '', addons: '', personalNeeds: label(JSON.stringify(needs), '個人裝備需要量', 50000) });
  }

  // 依當年度需求一次帶入：每個填報此系統的單位各一列、一套，保留各單位的等級與組合選項。
  function importPlanKits(data, context, input) {
    const plan = draft(data, input);
    const kit = row(data.Kits, input.kitId, '系統');
    ensure(kit.active, '系統必須為啟用狀態。');
    const demands = data.Demands.filter(demand => demand.kitId === kit.id && demand.year === plan.year && demand.quantity > 0);
    ensure(demands.length, plan.year + ' 年度沒有「' + kit.name + '」的需求。');
    for (const demand of demands) placePlanKit(data, context, plan, kit, demand.quantity, demand.choices, demand.unitId, demand.sets || 1, demand.owned, [], demand.addons || '');
    touchPlan(plan, context);
    audit(data, context, 'IMPORT_PLAN_KITS', plan.id);
    return { ...plan, imported: demands.length };
  }

  // 採購需要量：同一單位的多套系統共用同一器材時取最大值（同一系統的多列仍相加）；未指定單位的列各自相加。
  function planNeeds(data, planId) {
    const needs = {};
    for (const shared of planUnitNeeds(data, planId)) for (const [groupId, count] of Object.entries(shared)) needs[groupId] = (needs[groupId] || 0) + count;
    return needs;
  }
  // 電池通用性：電池耗材依選定品項（未選品時取該器材啟用品項一致的電池種類）歸為同一電池種類；
  // 同一單位的同種電池可互相支援，需要量取各器材的最大值（不同單位相加）。
  function planBatteryPools(data, planId) {
    const items = data.PlanItems.filter(entry => entry.planId === planId);
    const typeOf = key => {
      const [groupId, scope = ''] = key.split('|');
      const group = data.Groups.find(entry => entry.id === groupId);
      if (!isRefill(scope) || !consumableOf(group, scope)?.battery) return '';
      const item = items.find(entry => entry.groupId === groupId && (entry.scope || '') === scope);
      if (item) return batteryOf(data.Equipment.find(entry => entry.id === item.equipmentId), scope);
      const types = [...new Set(data.Equipment.filter(entry => entry.active && groupsOf(entry).includes(groupId)).map(entry => batteryOf(entry, scope)))];
      return types.length === 1 ? types[0] : '';
    };
    const pools = new Map();
    for (const shared of planUnitNeeds(data, planId)) {
      const best = {};
      for (const [key, count] of Object.entries(shared)) {
        const type = typeOf(key);
        if (!type || !count) continue;
        if (!pools.has(type)) pools.set(type, { type, keys: [], separate: 0, shared: 0 });
        const pool = pools.get(type);
        if (!pool.keys.includes(key)) pool.keys.push(key);
        pool.separate += count;
        best[type] = Math.max(best[type] || 0, count);
      }
      for (const [type, count] of Object.entries(best)) pools.get(type).shared += count;
    }
    return [...pools.values()];
  }
  function planUnitNeeds(data, planId) {
    const result = [];
    const units = new Map();
    for (const line of data.PlanKits.filter(entry => entry.planId === planId)) {
      const unitKey = line.unitId || 'line:' + line.id;
      if (!units.has(unitKey)) units.set(unitKey, new Map());
      const kits = units.get(unitKey);
      if (!kits.has(line.kitId)) kits.set(line.kitId, {});
      const sum = kits.get(line.kitId);
      const counts = line.personalNeeds ? choiceMap(line.personalNeeds) :
        kitNeeds(data, line.kitId, line.level, line.choices, line.unitId, line.owned, line.quantity, planPartIds(line.partIds), choiceMap(line.addons));
      for (const [key, count] of Object.entries(counts)) if (count) sum[key] = (sum[key] || 0) + count;
    }
    for (const kits of units.values()) {
      const shared = {};
      for (const sum of kits.values()) for (const [groupId, count] of Object.entries(sum)) shared[groupId] = Math.max(shared[groupId] || 0, count);
      result.push(shared);
    }
    return result;
  }

  function choiceText(data, choices) {
    // 組合只有一種內容，不必列出所選選項。
    const names = Object.entries(choiceMap(choices)).filter(([partId]) => data.KitOptions.filter(item => item.partId === partId).length > 1).map(([partId, optionId]) =>
      (data.KitParts.find(item => item.id === partId)?.name || '—') + '：' + (data.KitOptions.find(item => item.id === optionId)?.name || '—'));
    return names.length ? '（' + names.join('；') + '）' : '';
  }

  function ownedText(data, owned) {
    const names = Object.entries(choiceMap(owned)).map(([partId, count]) => {
      const part = data.KitParts.find(item => item.id === partId);
      return (part ? kitPartName(data, part) : '—') + ' ' + count;
    });
    return names.length ? '（已有：' + names.join('、') + '）' : '';
  }

  function confirmPlan(data, context, input) {
    const plan = draft(data, input);
    syncPlanSpares(data, plan.id);
    const items = data.PlanItems.filter(item => item.planId === plan.id);
    ensure(items.length, '請至少完成一項選品。');
    for (const item of items) {
      ensure(row(data.Equipment, item.equipmentId, '品項').active && row(data.Groups, item.groupId, '器材').active,
        '選品含已停用的品項或器材，請調整後再確認。');
    }
    // 同種電池互相支援：同一電池種類的各器材電池合計達到共用需要量即可。
    const pooled = new Set();
    for (const pool of planBatteryPools(data, plan.id).filter(entry => entry.keys.length > 1)) {
      pool.keys.forEach(key => pooled.add(key));
      const picked = pool.keys.reduce((sum, key) => {
        const [groupId, scope = ''] = key.split('|');
        const item = items.find(entry => entry.groupId === groupId && (entry.scope || '') === scope);
        return sum + (item ? item.quantity - (item.spare || 0) : 0);
      }, 0);
      const name = data.BatteryTypes.find(entry => entry.id === pool.type)?.name || '電池';
      ensure(picked >= pool.shared, '「' + name + '」各器材互相支援需要 ' + pool.shared + ' 顆，目前選品合計 ' + picked + ' 顆，請補足後再確認。');
    }
    for (const [key, need] of Object.entries(planNeeds(data, plan.id))) {
      if (pooled.has(key)) continue;
      const [groupId, scope = ''] = key.split('|');
      const group = row(data.Groups, groupId, '器材');
      const item = items.find(item => item.groupId === groupId && (item.scope || '') === scope);
      const picked = item ? item.quantity - (item.spare || 0) : 0;
      const measure = scopeMeasure(group, scope);
      ensure(picked >= need, '系統需要「' + scopeName(group, scope) + '」' + need + ' ' + measure + '，目前選品 ' + picked + ' ' + measure + (item?.spare ? '（已扣除備品）' : '') + '，請補足後再確認。');
    }
    const over = planTotal(data, plan.id) - plan.budget;
    ensure(over <= 0, '選品總額超過預算 ' + over.toLocaleString('en-US') + ' 元，請調整選品或預算後再確認。');
    plan.status = 'CONFIRMED';
    touchPlan(plan, context);
    audit(data, context, 'CONFIRM_PLAN', plan.id);
    return plan;
  }

  function deletePlan(data, context, input) {
    const plan = draft(data, input);
    data.PlanItems = data.PlanItems.filter(item => item.planId !== plan.id);
    data.PlanKits = data.PlanKits.filter(line => line.planId !== plan.id);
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

  // 每項選品的配發統計：一般配發、備品（發到分隊＋存入局倉庫）、局倉庫存入與調撥出去的數量。
  // ── 自訂配發分配：承辦人指定各單位應領數量，領取清冊依此列出，並可一次依分配登錄配發 ──
  function distributionOf(value) {
    if (!value) return {};
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch { return {}; }
  }
  const distributionTotal = value => Object.values(distributionOf(value)).reduce((sum, count) => sum + (Number(count) || 0), 0);

  // 分配內容：單位須存在且啟用，數量為 0 以上整數（0 不記錄），總數不可超過可配發數量（採購數量扣除備品）。
  function distributionValue(data, value, regular) {
    ensure(value && typeof value === 'object' && !Array.isArray(value), '配發分配格式有誤。');
    const entries = Object.entries(value).map(([unitId, count]) => [row(data.Units, unitId, '配發單位'), integer(count, '分配數量', 0, 100000)]).filter(([, count]) => count > 0);
    ensure(entries.length <= 200, '配發分配最多 200 個單位。');
    entries.forEach(([unit]) => ensure(unit.active, '「' + unit.name + '」已停用，無法分配。'));
    const total = entries.reduce((sum, [, count]) => sum + count, 0);
    ensure(total <= regular, '分配總數 ' + total + ' 超過可配發數量 ' + regular + '（備品另行配發）。');
    return entries.length ? JSON.stringify(Object.fromEntries(entries.map(([unit, count]) => [unit.id, count]))) : '';
  }

  function savePlanDistribution(data, context, input) {
    const item = row(data.PlanItems, input.planItemId, '採購選品');
    const plan = row(data.Plans, item.planId, '採購案');
    const spare = plan.status === 'CONFIRMED' || item.spareMode === 'MANUAL' ? item.spare || 0 : 0;
    item.distribution = distributionValue(data, input.distribution, item.quantity - spare);
    if (plan.status === 'DRAFT') touchPlan(plan, context);
    audit(data, context, 'SAVE_DISTRIBUTION', item.id);
    return { planItemId: item.id, total: distributionTotal(item.distribution) };
  }

  // 一次登錄多個單位的配發：數量預設帶入「分配數量－已發」，配發時可再修改；0 的單位略過。
  function allocateUnits(data, context, input) {
    const item = row(data.PlanItems, input.planItemId, '採購選品');
    ensure(typeof input.operationId === 'string' && /^[a-zA-Z0-9_-]{12,45}$/.test(input.operationId), '配發交易識別碼格式有誤。');
    ensure(Array.isArray(input.units) && input.units.length <= 200, '配發單位格式有誤。');
    ensure(new Set(input.units.map(entry => entry?.unitId)).size === input.units.length, '配發單位不可重複。');
    let total = 0;
    input.units.forEach((entry, index) => {
      const quantity = integer(entry.quantity, '配發數量', 0, 100000);
      if (!quantity) return;
      allocate(data, context, { operationId: input.operationId + '-' + index, planItemId: item.id, date: input.date, unitId: entry.unitId, quantity });
      total += quantity;
    });
    ensure(total > 0, '請至少為一個單位填配發數量。');
    audit(data, context, 'ALLOCATE_UNITS', item.id);
    return { quantity: total };
  }

  function allocationTotals(data, itemId) {
    const totals = { regular: 0, spare: 0, store: 0, transfer: 0 };
    for (const entry of data.Allocations.filter(item => item.planItemId === itemId)) {
      const kind = entry.kind || '';
      if (kind === '') totals.regular += entry.quantity;
      else if (kind === 'TRANSFER') totals.transfer += entry.quantity;
      else totals.spare += entry.quantity;
      if (kind === 'STORE') totals.store += entry.quantity;
    }
    return totals;
  }

  function deleteAllocation(data, context, input) {
    const entry = row(data.Allocations, input.id, '配發紀錄');
    if (entry.kind === 'STORE') {
      const totals = allocationTotals(data, entry.planItemId);
      ensure(totals.store - entry.quantity >= totals.transfer, '局倉庫的備品已調撥到分隊，請先刪除調撥紀錄。');
    }
    data.Allocations = data.Allocations.filter(item => item.id !== entry.id);
    // 刪除配發時扣回最新數量；之後若已有調查或填報覆寫，以覆寫後的數量為準，不再扣除。
    if (entry.stockKey && entry.unitId) {
      const item = data.PlanItems.find(planItem => planItem.id === entry.planItemId);
      const length = entry.stockKey === 'M' ? '' : Number(entry.stockKey);
      const stock = item && data.Stocks.find(row => sameStock(row, entry.unitId, item.groupId, length, entry.size || '', entry.color || ''));
      if (stock && !(stock.source !== 'ALLOCATION' && stock.updatedAt >= entry.createdAt)) {
        setStock(data, context, entry.unitId, item.groupId, length, Math.max(0, stock.quantity - (length ? entry.quantity / length : entry.quantity)), 'ALLOCATION', entry.size || '', entry.color || '');
      }
    }
    audit(data, context, 'DELETE_ALLOCATION', entry.id);
    return { id: entry.id };
  }

  function allocate(data, context, input) {
    const id = label(input.operationId, '配發交易識別碼', 60);
    ensure(/^[a-zA-Z0-9_-]{12,60}$/.test(id), '配發交易識別碼格式有誤。');
    const item = row(data.PlanItems, input.planItemId, '採購選品');
    const plan = row(data.Plans, item.planId, '採購案');
    const kind = input.kind ?? '';
    ensure(allocationKinds.includes(kind), '配發用途有誤。');
    // 備品存入局倉庫時不指定分隊，其餘用途都要指定配發單位。
    const unit = kind === 'STORE' ? null : row(data.Units, input.unitId, '配發單位');
    const quantity = integer(input.quantity, '配發數量', 1, 100000);
    const issueDate = date(input.date);
    // 配發可記尺寸與顏色，規格只限該器材在系統分級設定的尺寸與型號顏色清單。
    const group = row(data.Groups, item.groupId, '器材');
    const specs = groupSpecs(data, group);
    const size = item.scope ? '' : optionalText(input.size, '尺寸', 40);
    const color = item.scope ? '' : optionalText(input.color, '顏色', 40);
    // 型號有自己的尺寸或顏色清單時，只能選該型號的規格；沒有尺寸清單時只能選系統分級設定的尺寸（單一尺寸的型號不分尺寸）。
    const model = data.Equipment.find(entry => entry.id === item.equipmentId);
    const ownSizes = tagList(model?.sizes);
    const ownColors = tagList(model?.colors);
    ensure(!size || (ownSizes.length ? ownSizes : specs.partSizes).includes(size), '「' + (model ? equipmentText(model) : group.name) + '」沒有「' + size + '」這個尺寸。');
    ensure(!color || (ownColors.length && groupVariants(group).includes('COLOR') ? ownColors : specs.colors).includes(color), '「' + group.name + '」沒有「' + color + '」這個顏色。');
    const previous = data.Allocations.find(entry => entry.id === id);
    if (previous) {
      ensure(previous.planItemId === item.id && previous.unitId === (unit ? unit.id : '') && previous.quantity === quantity && previous.date === issueDate &&
        (previous.kind || '') === kind && (previous.size || '') === size && (previous.color || '') === color && previous.createdBy === context.user.email, '配發交易已存在，內容須一致。');
      return previous;
    }
    ensure(plan.status === 'CONFIRMED' && (!unit || unit.active), '採購案須已確認且配發單位須啟用。');
    const totals = allocationTotals(data, item.id);
    const spare = item.spare || 0;
    if (kind === '') ensure(totals.regular + quantity <= item.quantity - spare, '配發數量超過尚可配發數量（備品請選「備品」用途）。');
    else if (kind === 'TRANSFER') ensure(totals.transfer + quantity <= totals.store, '調撥數量超過局倉庫現有的備品。');
    else ensure(totals.spare + quantity <= spare, '備品數量超過這項選品的備品數。');
    const entry = { id, planItemId: item.id, unitId: unit ? unit.id : '', quantity, date: issueDate, unitName: unit ? unit.name : storeName,
      createdAt: context.now, createdBy: context.user.email, kind, stockKey: '', size, color };
    // 配發到單位時同步增加該單位的最新數量；系統標準中該器材只有一種每條長度且可整除時改以條數計。
    if (unit && !item.scope) {
      const length = allocationLength(data, unit.id, item.groupId, quantity);
      const current = data.Stocks.find(stock => sameStock(stock, unit.id, item.groupId, length, size, color));
      setStock(data, context, unit.id, item.groupId, length, (current ? current.quantity : 0) + (length ? quantity / length : quantity), 'ALLOCATION', size, color);
      entry.stockKey = length ? String(length) : 'M';
    }
    data.Allocations.push(entry);
    audit(data, context, 'ALLOCATE', entry.id);
    return entry;
  }

  // ── 最新數量、調查與缺額 ──
  const idList = value => String(value || '').split('、').filter(Boolean);
  // 依器材、主件或耗材、每條長度與尺寸計算缺額，各顏色合計。
  const stockKeyOf = (groupId, length, size = '', scope = '') => JSON.stringify([groupId, length || '', size || '', scope || '']);
  const sameStock = (entry, unitId, groupId, length, size, color, scope = '') => entry.unitId === unitId && entry.groupId === groupId &&
    (entry.scope || '') === scope &&
    (entry.length || '') === (length || '') && (entry.size || '') === (size || '') && (entry.color || '') === (color || '');
  function setStock(data, context, unitId, groupId, length, quantity, source, size = '', color = '', scope = '') {
    const key = { unitId, groupId, length: length || '', size: size || '', color: color || '', scope };
    const existing = data.Stocks.find(entry => sameStock(entry, unitId, groupId, key.length, key.size, key.color, scope));
    const entry = { ...key, quantity, updatedAt: context.now, updatedBy: context.user.email, source };
    if (existing) Object.assign(existing, entry);
    else data.Stocks.push(entry);
  }
  // 填報的「已有／現有數量」是合計：覆寫同一器材（同長度；未分尺寸時含各尺寸）各顏色的明細，改存一筆合計。
  // 直接修正最新數量時以各顏色合計登打；單位填報人只可修改本單位。
  function saveStocks(data, context, input) {
    const role = context.user.role;
    ensure(['ADMIN', 'UNIT'].includes(role), '此角色無權修正最新數量。');
    ensure(Array.isArray(input.entries) && input.entries.length >= 1 && input.entries.length <= 2000, '請至少修改一項數量。');
    for (const entry of input.entries) {
      ensure(role === 'ADMIN' || entry?.unitId === context.user.unitId, '只能修改所屬單位的器材數量。');
      const unit = row(data.Units, entry?.unitId, '單位');
      const group = row(data.Groups, entry?.groupId, '器材');
      const length = entry.length === '' || entry.length === undefined || entry.length === null ? '' : integer(entry.length, '每條長度', 1, 100000);
      const size = optionalText(entry.size ?? '', '尺寸', 40);
      const scope = scopeOf(group, entry.scope);
      ensure(!scope || (!length && !size), '主件與耗材請以各自的計量單位登打。');
      setStockTotal(data, context, unit.id, group.id, length,
        integer(entry.quantity, '「' + unit.name + '－' + scopeName(group, scope) + '」最新數量', 0, 100000), role, size, scope);
    }
    audit(data, context, 'SAVE_STOCKS', String(input.entries.length));
    return { count: input.entries.length };
  }

  const membershipUnit = user => user?.unitId || user?.accountUnitId || '';

  function newTransfer(data, context, user, fromUnitId, destination) {
    const unitPath = id => {
      const names = [], seen = new Set();
      for (let unit = data.Units.find(entry => entry.id === id); unit && !seen.has(unit.id);
        unit = data.Units.find(entry => entry.id === unit.parentId)) {
        seen.add(unit.id);
        names.unshift(unit.name);
      }
      return names.join('／');
    };
    const transfer = {
      id: context.id(), accountId: user.accountId, fromUnitId, toUnitId: destination.id,
      fromUnitName: unitPath(fromUnitId), toUnitName: unitPath(destination.id),
      status: 'PENDING', requestedAt: context.now, reviewedAt: '', reviewedBy: ''
    };
    data.UnitTransfers.push(transfer);
    return transfer;
  }

  function finishTransfer(transfer, context, status) {
    transfer.status = status;
    transfer.reviewedAt = context.now;
    transfer.reviewedBy = context.user.email;
  }

  function rejectOutstandingTransfer(data, user, context) {
    const transfer = data.UnitTransfers.find(entry => entry.accountId === user.accountId && entry.status === 'PENDING');
    if (transfer) {
      finishTransfer(transfer, context, 'REJECTED');
      audit(data, context, 'REJECT_UNIT_TRANSFER', transfer.id);
    }
  }

  function requestUnitTransfer(data, context, input) {
    const user = data.Users.find(entry => entry.email === context.user.email);
    const fromUnitId = membershipUnit(user);
    const destination = row(data.Units, input.unitId, '調任單位');
    ensure(destination.active, '調任單位已停用。');
    ensure(destination.id !== fromUnitId, '請選擇與目前不同的單位。');
    ensure(!data.UnitTransfers.some(entry => entry.accountId === user.accountId && entry.status === 'PENDING'), '已有單位變更申請待審核。');
    if (!user.accountId) user.accountId = context.id();
    const transfer = newTransfer(data, context, user, fromUnitId, destination);
    audit(data, context, 'REQUEST_UNIT_TRANSFER', transfer.id);
    // 系統管理員的所屬單位不影響權限，直接生效，不必再審核或重新登入。
    if (user.role === 'ADMIN') {
      user.accountUnitId = destination.id;
      finishTransfer(transfer, context, 'APPROVED');
      audit(data, context, 'APPROVE_UNIT_TRANSFER', transfer.id);
    }
    return transfer;
  }

  // 本人修改自己的姓名與職稱。切換視角時仍改管理員本人的帳號；角色、單位與信箱不在此變更。
  function saveProfile(data, context, input) {
    const user = data.Users.find(entry => entry.email === context.user.email);
    ensure(user, '查無此帳號。');
    user.fullName = label(input.fullName, '姓名', 80);
    user.jobTitle = jobTitleOf(input.jobTitle, user.jobTitle);
    if (!user.accountId) user.accountId = context.id();
    audit(data, context, 'SAVE_PROFILE', user.email);
    return { fullName: user.fullName, jobTitle: user.jobTitle };
  }

  function reviewUnitTransfer(data, context, input) {
    ensure(context.user.role === 'ADMIN', '只有管理員可審核單位變更。');
    const transfer = row(data.UnitTransfers, input.id, '單位變更申請');
    ensure(transfer.status === 'PENDING', '此申請已審核，請重新整理。');
    const approve = active(input.approve);
    const user = data.Users.find(entry => entry.accountId === transfer.accountId);
    if (approve) {
      const destination = row(data.Units, transfer.toUnitId, '調任單位');
      ensure(user?.active && destination.active && membershipUnit(user) === transfer.fromUnitId, '帳號或單位狀態已異動，請拒絕本次申請後重新申請。');
      user.accountUnitId = destination.id;
      if (user.role === 'UNIT') user.unitId = destination.id;
      user.authEpoch = context.id();
    }
    finishTransfer(transfer, context, approve ? 'APPROVED' : 'REJECTED');
    audit(data, context, approve ? 'APPROVE_UNIT_TRANSFER' : 'REJECT_UNIT_TRANSFER', transfer.id);
    return { relogin: approve && user.email === context.user.email };
  }

  function checkNewEmail(data, user, value) {
    const address = email(value);
    ensure(address !== user.email, '請輸入與目前不同的信箱。');
    ensure(!data.Users.some(entry => entry.email === address || (entry !== user && entry.pendingEmail === address)), '此信箱已有帳號或變更申請。');
    return address;
  }

  function reviewAccountEmail(data, context, input) {
    ensure(context.user.role === 'ADMIN', '只有管理員可審核信箱變更。');
    const user = data.Users.find(entry => entry.email === email(input.email));
    ensure(user?.pendingEmail && user.pendingEmail === email(input.newEmail), '信箱變更申請已異動，請重新整理。');
    const previous = user.email;
    const relogin = context.user.email === previous;
    const reviewer = { ...context, user: { ...context.user } };
    if (active(input.approve)) {
      ensure(user.active, '請先啟用此帳號，再核准信箱變更。');
      user.email = checkNewEmail(data, user, user.pendingEmail);
      user.authEpoch = context.id();
      if (!user.accountId) user.accountId = context.id();
    }
    user.pendingEmail = '';
    audit(data, reviewer, input.approve ? 'APPROVE_ACCOUNT_EMAIL' : 'REJECT_ACCOUNT_EMAIL', previous);
    return { relogin: input.approve && relogin };
  }
  // 自行申請是否需經管理員核准：未設定時預設需要。
  const settingOf = (data, key, fallback) => data.Settings.find(entry => entry.key === key)?.value ?? fallback;
  const signupApproval = data => settingOf(data, 'signupApproval', 'true') !== 'false';
  function saveSettings(data, context, input) {
    ensure(context.user.role === 'ADMIN', '只有系統管理員可以修改系統設定。');
    ensure(typeof input.signupApproval === 'boolean', '設定格式有誤。');
    data.Settings = data.Settings.filter(entry => entry.key !== 'signupApproval').concat({ key: 'signupApproval', value: String(input.signupApproval) });
    audit(data, context, 'SAVE_SETTINGS', 'signupApproval');
    return { signupApproval: input.signupApproval };
  }
  // 核准自行申請的帳號：啟用並清除待審核；拒絕則用刪除帳號。
  function approveUser(data, context, input) {
    const address = email(input.email);
    const user = data.Users.find(entry => entry.email === address);
    ensure(user, '查無此帳號。');
    ensure(user.pending === true, '這個帳號不在待審核名單中。');
    ensure(row(data.Units, user.unitId, '申請單位').active, '申請單位已停用，請重新確認所屬單位。');
    user.active = true;
    user.pending = false;
    audit(data, context, 'APPROVE_USER', address);
    const { authEpoch, ...result } = user;
    return result;
  }
  function signupCheck(data, input) {
    const address = email(input.email);
    ensure(!data.Users.some(user => user.email === address && user.pending === true), '此信箱的申請正在等待管理員核准，核准後即可登入。');
    ensure(!data.Users.some(user => user.email === address || user.pendingEmail === address), '此信箱已有帳號，請直接登入；帳號停用時請聯絡管理員。');
    const unit = row(data.Units, input.unitId, '申請單位');
    ensure(unit.active, '這個單位已停用，請選擇其他單位。');
    return { email: address, unitId: unit.id, unitName: unit.name };
  }

  // 自行申請只能取得「單位填報人」角色。使用者填寫的職稱供審核及辨識。
  function signup(data, context, input) {
    const { email: address, unitId, unitName } = signupCheck(data, input);
    const fullName = label(input.fullName, '姓名', 80);
    const jobTitle = jobTitleOf(input.jobTitle, '', true);
    const pending = signupApproval(data);
    const user = { email: address, role: 'UNIT', unitId, active: !pending, pending,
      authEpoch: context.id(), accountId: context.id(), fullName, jobTitle };
    data.Users.push(user);
    audit(data, context, 'SIGNUP', address);
    return { email: address, unitId, unitName, pending, epoch: user.authEpoch };
  }

  function setStockTotal(data, context, unitId, groupId, length, quantity, source, size = '', scope = '') {
    data.Stocks = data.Stocks.filter(entry => !(entry.unitId === unitId && entry.groupId === groupId && (entry.scope || '') === scope && (entry.length || '') === (length || '') &&
      (size ? (entry.size || '') === size : true) && ((entry.size || '') !== (size || '') || (entry.color || '') !== '')));
    setStock(data, context, unitId, groupId, length, quantity, source, size, '', scope);
  }
  // 器材啟用的分類：空白依計量單位自動判斷（長度單位啟用長度與顏色），NONE 為不分類。
  const lengthUnit = /^(公尺|米|公分|厘米|釐米|公厘|毫米|公里|尺|呎|英呎|吋|碼|m|cm|mm|km|ft|yd)$/i;
  function groupVariants(group) {
    if (!group || group.variants === 'NONE') return [];
    if (group.variants) return String(group.variants).split('、');
    return lengthUnit.test(String(group.measure || '').trim()) ? ['LENGTH', 'COLOR'] : [];
  }
  // 調查可回報的規格只限教官團開出的規格：長度與尺寸取系統分級中該器材設定的每條長度與尺寸，顏色取該群組啟用型號的顏色清單。
  function groupSpecs(data, group) {
    const variants = groupVariants(group);
    // 系統內容的器材列，加上組合內容中的此器材（各自的每條長度與尺寸）。
    const parts = [...data.KitParts, ...data.KitOptionItems].filter(part => part.groupId === group.id && !part.scope);
    const lengths = variants.includes('LENGTH') ? [...new Set(parts.map(part => part.length).filter(Boolean))].sort((a, b) => a - b) : [];
    // 尺寸：系統分級中該群組各列的尺寸（啟用尺寸分類時），加上各啟用型號自己的尺寸清單；
    // 有型號分尺寸、也有型號單一尺寸時，另列「不分尺寸」。
    const models = data.Equipment.filter(item => item.active && groupsOf(item).includes(group.id));
    const modelSizes = models.flatMap(item => tagList(item.sizes));
    const partSizes = [...new Set(variants.includes('SIZE') ? parts.map(part => part.size).filter(Boolean) : [])];
    const sizes = [...new Set([...partSizes, ...modelSizes])];
    if (modelSizes.length && models.some(item => !tagList(item.sizes).length) && !sizes.includes('')) sizes.push('');
    const colors = variants.includes('COLOR') ? [...new Set(models.flatMap(item => String(item.colors || '').split('、').filter(Boolean)))] : [];
    return { lengths: lengths.length ? lengths : [''], sizes: sizes.length ? sizes : [''], colors: colors.length ? colors : [''], partSizes };
  }
  // 系統「已有」換算為各器材的數量：器材列為條數或個數，組合列依所選選項換算（組數×每組數量）。
  function kitStock(data, kitId, level, choices, owned, unit, addons = {}) {
    const picked = choiceMap(choices);
    const have = choiceMap(owned);
    const totals = new Map();
    const add = (groupId, length, quantity, size = '') => {
      const key = stockKeyOf(groupId, length, size);
      if (!totals.has(key)) totals.set(key, { groupId, length: length || '', size: size || '', quantity: 0 });
      totals.get(key).quantity += quantity;
    };
    for (const part of data.KitParts.filter(item => item.kitId === kitId && !item.scope && partTotal(item, level, unit, 1, addons) > 0)) {
      const count = Number(have[part.id]) || 0;
      if (part.groupId) add(part.groupId, part.length, count, part.size);
      else {
        const optionId = kitOptionId(data, part, picked);
        // 既有需求的「已有」仍同步全套數量，分列的主件與耗材在器材現況登打。
        for (const item of data.KitOptionItems.filter(entry => entry.optionId === optionId && !entry.scope)) add(item.groupId, item.length, count * item.quantity, item.size);
      }
    }
    return [...totals.values()];
  }
  // 配發的數量以計量單位計；若該單位的系統標準中此器材只有一種每條長度且可整除，改記為條數。
  function allocationLength(data, unitId, groupId, quantity) {
    const kits = new Set(data.Recommendations.filter(entry => entry.unitId === unitId && entry.kitId).map(entry => entry.kitId));
    const parts = data.KitParts.filter(part => kits.has(part.kitId));
    const options = new Set(data.KitOptions.filter(option => parts.some(part => part.id === option.partId)).map(option => option.id));
    const lengths = [...new Set([...parts, ...data.KitOptionItems.filter(item => options.has(item.optionId))]
      .filter(part => part.groupId === groupId && part.length).map(part => part.length))];
    return lengths.length === 1 && quantity % lengths[0] === 0 ? lengths[0] : '';
  }
  const descendants = (data, unitId) => {
    const found = new Set();
    const walk = parent => data.Units.filter(unit => unit.parentId === parent && !found.has(unit.id)).forEach(unit => { found.add(unit.id); walk(unit.id); });
    walk(unitId);
    return found;
  };
  // 大隊：有下轄單位的單位；大隊帳號（單位填報人）可對轄下單位發起調查。
  const isBrigade = (data, unitId) => Boolean(unitId) && data.Units.some(unit => unit.parentId === unitId);
  // 調查範圍內的器材：系統內所有器材（含組合選項的器材）與指定器材；
  // 每個器材依啟用的分類展開為「長度×尺寸×顏色」，規格只限教官團開出的規格。
  function surveyItems(data, survey) {
    const groupIds = new Set();
    for (const kitId of idList(survey.kits)) {
      for (const part of data.KitParts.filter(item => item.kitId === kitId && !item.scope)) {
        if (part.groupId) groupIds.add(part.groupId);
        else for (const option of data.KitOptions.filter(entry => entry.partId === part.id && entry.active)) {
          for (const item of data.KitOptionItems.filter(entry => entry.optionId === option.id && !entry.scope)) groupIds.add(item.groupId);
        }
      }
    }
    for (const groupId of idList(survey.groups)) groupIds.add(groupId);
    const items = [];
    for (const groupId of groupIds) {
      const group = data.Groups.find(entry => entry.id === groupId);
      if (!group?.active) continue;
      const specs = groupSpecs(data, group);
      for (const length of specs.lengths) for (const size of specs.sizes) for (const color of specs.colors) items.push({ groupId, length, size, color });
    }
    return items;
  }
  function canManageSurvey(data, context, survey) {
    return context.user.role === 'ADMIN' || survey.createdBy === context.user.email;
  }
  function saveSurvey(data, context, input) {
    const role = context.user.role;
    const brigade = role === 'UNIT';
    ensure(['ADMIN', 'INSTRUCTOR', 'PROCUREMENT'].includes(role) || (brigade && isBrigade(data, context.user.unitId)), '此角色無權發起調查。');
    const old = input.id ? row(data.Surveys, input.id, '調查') : null;
    ensure(!old || (canManageSurvey(data, context, old) && old.status === 'OPEN'), '只有發起人或管理員可修改進行中的調查。');
    const kits = [...new Set(Array.isArray(input.kitIds) ? input.kitIds : [])];
    const groups = [...new Set(Array.isArray(input.groupIds) ? input.groupIds : [])];
    for (const id of kits) ensure(row(data.Kits, id, '系統').active, '調查範圍含已停用的系統。');
    for (const id of groups) ensure(row(data.Groups, id, '器材').active, '調查範圍含已停用的器材。');
    const unitIds = [...new Set(Array.isArray(input.unitIds) ? input.unitIds : [])];
    ensure(unitIds.length >= 1 && unitIds.length <= 500, '請選擇要調查的單位。');
    const allowed = brigade ? new Set([context.user.unitId, ...descendants(data, context.user.unitId)]) : null;
    for (const id of unitIds) {
      ensure(row(data.Units, id, '調查單位').active, '調查單位須為啟用狀態。');
      ensure(!allowed || allowed.has(id), '大隊只能調查轄下單位。');
    }
    const entry = { id: old ? old.id : context.id(), title: label(input.title, '調查名稱', 120), kits: kits.join('、'), groups: groups.join('、'), unitIds: unitIds.join('、'),
      dueDate: input.dueDate ? date(input.dueDate) : '', status: 'OPEN', note: optionalText(input.note, '說明', 500),
      createdBy: old ? old.createdBy : context.user.email, createdAt: old ? old.createdAt : context.now, creatorUnitId: old ? old.creatorUnitId : brigade ? context.user.unitId : '' };
    ensure(surveyItems(data, entry).length >= 1 && surveyItems(data, entry).length <= 300, '調查範圍須包含 1 至 300 項器材。');
    update(data.Surveys, entry);
    audit(data, context, 'SAVE_SURVEY', entry.id);
    return entry;
  }
  function closeSurvey(data, context, input) {
    const survey = row(data.Surveys, input.id, '調查');
    ensure(canManageSurvey(data, context, survey), '只有發起人或管理員可結束或重新開放調查。');
    survey.status = input.open ? 'OPEN' : 'CLOSED';
    audit(data, context, input.open ? 'REOPEN_SURVEY' : 'CLOSE_SURVEY', survey.id);
    return survey;
  }
  function deleteSurvey(data, context, input) {
    const survey = row(data.Surveys, input.id, '調查');
    ensure(canManageSurvey(data, context, survey), '只有發起人或管理員可刪除調查。');
    // 刪除調查只移除調查與回覆紀錄，已回報的最新數量保留。
    data.Surveys = data.Surveys.filter(entry => entry.id !== survey.id);
    data.SurveyReplies = data.SurveyReplies.filter(entry => entry.surveyId !== survey.id);
    audit(data, context, 'DELETE_SURVEY', survey.id);
    return { id: survey.id };
  }
  // 單位回報調查：須涵蓋調查範圍的每一項，寫入最新數量並記錄回覆；管理員可代單位回報。
  function answerSurvey(data, context, input) {
    const survey = row(data.Surveys, input.surveyId, '調查');
    ensure(survey.status === 'OPEN', '調查已結束。');
    const unitId = context.user.role === 'UNIT' ? context.user.unitId : input.unitId;
    const unit = row(data.Units, unitId, '回報單位');
    ensure(idList(survey.unitIds).includes(unit.id), '這個單位不在調查對象中。');
    const items = surveyItems(data, survey);
    ensure(Array.isArray(input.entries) && input.entries.length === items.length, '請填寫調查範圍內的每一項器材。');
    const full = entry => stockKeyOf(entry?.groupId, entry?.length, entry?.size) + '|' + (entry?.color || '');
    const given = new Map(input.entries.map(entry => [full(entry), entry]));
    ensure(given.size === items.length && items.every(item => given.has(full(item))), '調查品項與範圍不符，請重新載入。');
    const values = items.map(item => ({ ...item, quantity: integer(given.get(full(item)).quantity,
      '「' + row(data.Groups, item.groupId, '器材').name + '」現有數量', 0, 100000) }));
    // 調查涵蓋該器材所有規格，回報後以各規格數量取代該單位此群組原有的最新數量。
    const covered = new Set(values.map(item => item.groupId));
    data.Stocks = data.Stocks.filter(entry => !(entry.unitId === unit.id && !entry.scope && covered.has(entry.groupId)));
    for (const item of values) setStock(data, context, unit.id, item.groupId, item.length, item.quantity, 'SURVEY', item.size, item.color);
    const reply = { surveyId: survey.id, unitId: unit.id, answeredAt: context.now, answeredBy: context.user.email };
    const existing = data.SurveyReplies.find(entry => entry.surveyId === survey.id && entry.unitId === unit.id);
    if (existing) Object.assign(existing, reply);
    else data.SurveyReplies.push(reply);
    audit(data, context, 'ANSWER_SURVEY', survey.id + '/' + unit.id);
    return reply;
  }
  // 各單位的標準數量：系統建議等級×套數（組合依該單位最新填報的選項，沒有填報時用第一個啟用選項）、器材建議量、個人裝備每人配發量×實際人數。
  // 同一單位的同一器材可跨系統共用（例如水域與繩索救援系統都要 1 個軟式擔架，該單位共 1 個即可）：
  // 同一來源（一套系統、器材建議、個人裝備）內相加，不同來源之間取最大值。
  // 依欄位分組，例如各單位的最新數量；缺額總表一次建立，避免每個單位、每項器材都重新掃描整張表。
  function groupBy(list, keyOf) {
    const map = new Map();
    for (const entry of list) {
      const key = keyOf(entry);
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(entry);
    }
    return map;
  }
  function standardIndex(data) {
    return {
      recommendations: groupBy(data.Recommendations, entry => entry.unitId),
      demands: groupBy(data.Demands.filter(entry => entry.kitId && entry.quantity > 0), entry => entry.unitId + '|' + entry.kitId),
      parts: groupBy(data.KitParts, entry => entry.kitId),
      options: groupBy(data.KitOptions.filter(entry => entry.active), entry => entry.partId),
      optionItems: groupBy(data.KitOptionItems, entry => entry.optionId),
      personal: data.Groups.filter(group => group.perPerson > 0 && (tagList(group.tag).includes('個人裝備') || data.Equipment.some(item => personalModel(group, item)))),
      stocks: groupBy(data.Stocks, stock => stock.unitId)
    };
  }
  // 單位某項器材的最新數量（各顏色合計）：未分尺寸時合計各尺寸；有每條長度但沒有同長度紀錄時，以計量單位的紀錄換算條數（無條件捨去）。
  // 回傳 { current, own, base }，沒有任何紀錄時 current 為 null。
  function stockHave(byGroup, groupId, length, size, scope) {
    const groupStocks = byGroup.get(groupId + '|' + (scope || '')) || [];
    const own = groupStocks.filter(stock => (stock.length || '') === (length || '') && (!size || (stock.size || '') === size));
    const base = length && !own.length && !size ? groupStocks.filter(stock => stock.length === '') : [];
    const sum = list => list.reduce((total, stock) => total + stock.quantity, 0);
    return { own, base, current: own.length ? sum(own) : base.length ? Math.floor(sum(base) / length) : null };
  }
  // 擇一組合採用的選項：取依最新數量缺得最少（最接近備齊）的啟用選項；
  // 缺額相同時，依舊有填報指定的選項，再依教官團的推薦順序與建立順序。
  function pickOption(options, part, count, have, legacy) {
    const order = tagList(part.ranking);
    const rank = option => option.id === legacy ? -1 : order.includes(option.id) ? order.indexOf(option.id) : order.length;
    let best, bestShort = Infinity, bestRank = Infinity;
    options.forEach((option, index) => {
      const short = (option.items || []).reduce((total, item) => total + Math.max(0, count * item.quantity - (have(item) ?? 0)), 0);
      const position = rank(option) * 100000 + index;
      if (short < bestShort || (short === bestShort && position < bestRank)) { best = option; bestShort = short; bestRank = position; }
    });
    return best;
  }
  function unitStandards(data, unit, index = standardIndex(data), picks = {}) {
    const merged = new Map();
    let totals = new Map();
    let stockGroups;
    const byGroup = () => stockGroups || (stockGroups = groupBy(index.stocks.get(unit.id) || [], stock => stock.groupId + '|' + (stock.scope || '')));
    const add = (groupId, length, quantity, size = '', scope = '') => {
      if (!quantity) return;
      const key = stockKeyOf(groupId, length, size, scope);
      totals.set(key, (totals.get(key) || 0) + quantity);
    };
    const flush = () => {
      for (const [key, value] of totals) merged.set(key, Math.max(merged.get(key) || 0, value));
      totals = new Map();
    };
    const recommendations = index.recommendations.get(unit.id) || [];
    for (const rec of recommendations.filter(entry => !entry.kitId)) add(rec.groupId, '', rec.quantity);
    flush();
    for (const rec of recommendations.filter(entry => entry.kitId)) {
      const sets = rec.sets || 1;
      let latest;
      for (const entry of index.demands.get(unit.id + '|' + rec.kitId) || []) if (!latest || String(entry.updatedAt) > String(latest.updatedAt)) latest = entry;
      const picked = choiceMap(latest?.choices);
      const addons = choiceMap(rec.addons);
      for (const part of index.parts.get(rec.kitId) || []) {
        const count = partTotal(part, rec.quantity, unit, sets, addons);
        if (!count) continue;
        if (part.groupId) { add(part.groupId, part.length, count, part.size, part.scope); continue; }
        const options = (index.options.get(part.id) || []).map(option => ({ ...option, items: index.optionItems.get(option.id) || [] }));
        const option = options.length > 1 ? pickOption(options, part, count, item => stockHave(byGroup(), item.groupId, item.length, item.size, item.scope).current, picked[part.id]) : options[0];
        if (!option) continue;
        if (options.length > 1) picks[part.id] = option.id;
        for (const item of option.items) add(item.groupId, item.length, count * item.quantity, item.size, item.scope);
      }
      flush();
    }
    if (Number.isSafeInteger(unit.staffActual)) for (const group of index.personal) add(group.id, '', group.perPerson * unit.staffActual);
    flush();
    return merged;
  }
  // 缺額總表：每個單位每項器材（含長度、尺寸，各顏色合計）的標準、最新數量（未回報為 null）、更新時間與來源。
  // 未分尺寸的列合計各尺寸；有每條長度的列找不到同長度紀錄時，以計量單位的紀錄換算條數（無條件捨去）。
  // choices 由呼叫端提供時，填入各單位擇一組合採用的選項：{ 單位: { 組合列: 選項 } }。
  function inventory(data, choices = {}) {
    const rows = [];
    const index = standardIndex(data);
    const stocksOf = index.stocks;
    for (const unit of data.Units.filter(entry => entry.active || stocksOf.has(entry.id))) {
      const picks = {};
      const standards = unitStandards(data, unit, index, picks);
      if (Object.keys(picks).length) choices[unit.id] = picks;
      const stocks = stocksOf.get(unit.id) || [];
      const byGroup = groupBy(stocks, stock => stock.groupId + '|' + (stock.scope || ''));
      const keys = new Set([...standards.keys(), ...stocks.map(stock => stockKeyOf(stock.groupId, stock.length, stock.size, stock.scope))]);
      for (const key of keys) {
        const [groupId, length, size, scope] = JSON.parse(key);
        const { own, base, current } = stockHave(byGroup, groupId, length, size, scope);
        let latest;
        for (const stock of [...own, ...base]) if (!latest || String(stock.updatedAt) > String(latest.updatedAt)) latest = stock;
        rows.push({ unitId: unit.id, groupId, length, size: size || '', scope, standard: standards.get(key) || 0, current,
          updatedAt: latest ? latest.updatedAt : '', source: latest ? latest.source : '' });
      }
    }
    return rows;
  }

  function personalModel(group, item) {
    return group.active && item.active && groupsOf(item).includes(group.id) &&
      (tagList(group.tag).includes('個人裝備') || tagList(item.tag).includes('個人裝備'));
  }

  function savePersonalRate(data, context, input) {
    const group = row(data.Groups, input.groupId, '器材');
    ensure(group.active && (tagList(group.tag).includes('個人裝備') || data.Equipment.some(item => personalModel(group, item))), '請選擇個人裝備。');
    group.perPerson = integer(input.perPerson, '每人配發量', 0, 100000);
    audit(data, context, 'SAVE_PERSONAL_RATE', group.id);
    return group;
  }

  // 個人裝備配發標準一次儲存：每人配發量（空白為未設定）與所屬組合（例如半面罩、濾罐、濾棉同屬「呼吸防護組」）。
  function savePersonalStandards(data, context, input) {
    ensure(Array.isArray(input.entries) && input.entries.length >= 1 && input.entries.length <= 300, '請送出 1 至 300 項個人裝備。');
    ensure(new Set(input.entries.map(entry => entry?.groupId)).size === input.entries.length, '同一項個人裝備不可重複送出。');
    for (const entry of input.entries) {
      const group = row(data.Groups, entry?.groupId, '器材');
      ensure(group.active && (tagList(group.tag).includes('個人裝備') || data.Equipment.some(item => personalModel(group, item))), '「' + group.name + '」不是個人裝備。');
      group.perPerson = entry.perPerson === '' || entry.perPerson === null ? '' : integer(entry.perPerson, '「' + group.name + '」每人配發量', 0, 100000);
      group.personalSet = entry.personalSet ? label(entry.personalSet, '組合名稱', 40) : '';
    }
    audit(data, context, 'SAVE_PERSONAL_STANDARDS', String(input.entries.length));
    return { count: input.entries.length };
  }

  // 管理員在地圖上標定單位位置；緯度與經度皆空白時恢復預設位置。
  function saveUnitLocation(data, context, input) {
    ensure(context.user.role === 'ADMIN', '此角色無權維護消防單位。');
    const unit = row(data.Units, input.id, '單位');
    Object.assign(unit, location({ lat: input.lat ?? '', lng: input.lng ?? '' }, null));
    audit(data, context, 'SAVE_UNIT_LOCATION', unit.id);
    return unit;
  }

  function allocatePersonal(data, context, input) {
    const item = row(data.PlanItems, input.planItemId, '採購選品');
    const group = row(data.Groups, item.groupId, '器材');
    ensure(!item.scope && personalModel(group, row(data.Equipment, item.equipmentId, '品項')), '請選擇個人裝備的全套選品。');
    ensure(group.perPerson > 0 && group.perPerson === input.perPerson, '每人配發量已異動，請重新核對。');
    ensure(Array.isArray(input.units) && input.units.length && new Set(input.units.map(entry => entry.id)).size === input.units.length, '請選擇單位且不可重複。');
    ensure(typeof input.operationId === 'string' && /^[a-zA-Z0-9_-]{12,45}$/.test(input.operationId), '配發交易識別碼格式有誤。');
    let total = 0;
    input.units.forEach((entry, index) => {
      const unit = row(data.Units, entry.id, '配發單位');
      ensure(unit.active && Number.isSafeInteger(unit.staffActual) && unit.staffActual >= 0 && unit.staffActual === entry.people, '請核對「' + unit.name + '」的實際人數。');
      const quantity = unit.staffActual * group.perPerson;
      if (quantity) allocate(data, context, { operationId: input.operationId + '-' + index, planItemId: item.id, date: input.date, unitId: unit.id, quantity });
      total += quantity;
    });
    ensure(total > 0, '所選單位的總人數為 0。');
    return { quantity: total };
  }

  // 估價單關聯品項，可填各品項的估價單價；新填或改過的單價即為該品項的最新價格（重存相同單價不會覆蓋之後在別處更新的價格）。
  function quoteLinks(data, quoteId, equipmentIds, prices = {}, context = null) {
    ensure(Array.isArray(equipmentIds) && equipmentIds.length > 0 && equipmentIds.length <= 100, '每張估價單須關聯 1 至 100 項品項。');
    ensure(prices && typeof prices === 'object' && !Array.isArray(prices), '估價單價格式有誤。');
    const ids = [...new Set(equipmentIds)];
    const previous = new Map(data.QuoteEquipment.filter(link => link.quoteId === quoteId).map(link => [link.equipmentId, link.price]));
    const links = ids.map(id => {
      const equipment = row(data.Equipment, id, '品項');
      const given = prices[id];
      const price = given === undefined || given === '' || given === null || given === 0 ? '' : integer(given, '估價單價', 1, maxAmount);
      return { quoteId, equipmentId: equipment.id, price };
    });
    data.QuoteEquipment = data.QuoteEquipment.filter(link => link.quoteId !== quoteId).concat(links);
    for (const link of links) {
      if (link.price !== '' && previous.get(link.equipmentId) !== link.price) setLatestPrice(data, context, row(data.Equipment, link.equipmentId, '品項'), '', link.price);
    }
  }

  function quoteName(value) {
    const name = label(value, '估價單檔名', 180);
    ensure(/\.pdf$/i.test(name) && !/[\\/]/.test(name), '估價單檔名須為 PDF 且不得含路徑。');
    return name;
  }

  // 照片檔名統一存成 .jpg（瀏覽器已轉成 JPEG），只保留原檔名主體供辨識。
  function photoName(value) {
    const base = String(value ?? '').replace(/[\\/]/g, ' ').replace(/\.[^.]*$/, '').trim().slice(0, 100);
    return label(base || '照片', '照片檔名', 100) + '.jpg';
  }

  // 照片對應一個器材或一個品項（二擇一），回傳 { groupId, equipmentId, caption }。
  function photoTarget(data, input) {
    const groupId = input.groupId || '';
    const equipmentId = input.equipmentId || '';
    ensure(Boolean(groupId) !== Boolean(equipmentId), '請指定照片所屬的器材或品項。');
    const caption = groupId ? row(data.Groups, groupId, '器材').name : equipmentText(row(data.Equipment, equipmentId, '品項'));
    return { groupId, equipmentId, caption };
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
    if (plan.status === 'DRAFT') syncPlanSpares(data, plan.id);
    const items = data.PlanItems.filter(entry => entry.planId === plan.id);
    const rows = [['年度', '採購案', '狀態', '品項／品牌／型號', '單位', '數量', '採購單價（元）', '小計（元）', '預算（元）', '預算餘額（元）', '其中備品', '種類']];
    const remaining = plan.budget - planTotal(data, plan.id);
    const status = plan.status === 'CONFIRMED' ? '已確認' : '草稿';
    for (const line of data.PlanKits.filter(entry => entry.planId === plan.id)) {
      if (line.personalNeeds) {
        for (const [groupId, count] of Object.entries(choiceMap(line.personalNeeds))) {
          const group = row(data.Groups, groupId, '器材');
          rows.push([plan.year, plan.name, status, '個人裝備：' + group.name + '／' + row(data.Units, line.unitId, '單位').name, group.measure, count, '', '', plan.budget, remaining]);
        }
        continue;
      }
      const partIds = planPartIds(line.partIds);
      const selected = data.KitParts.filter(part => partIds.includes(part.id)).map(part => kitPartName(data, part) + (part.length ? '（每條 ' + part.length + '）' : ''));
      const scopeText = selected.length ? '／指定品項：' + selected.join('、') : '';
      const addonText = Object.entries(choiceMap(line.addons)).map(([id, count]) => '＋' + count + ' 組 ' + row(data.KitParts, id, '加配組合').name).join('');
      rows.push([plan.year, plan.name, status, '系統：' + row(data.Kits, line.kitId, '系統').name + '／第' + line.level + '級' + choiceText(data, line.choices) + addonText + scopeText + ownedText(data, line.owned) + (line.unitId ? '／' + (data.Units.find(unit => unit.id === line.unitId)?.name || '—') : ''), '套', line.quantity, '', '', plan.budget, remaining]);
    }
    for (const item of items) rows.push([plan.year, plan.name, status, item.itemLabel, item.measure, item.quantity, item.unitPrice, item.quantity * item.unitPrice, plan.budget, remaining, item.spare || 0,
      categoryNames[categoryOf(data.Equipment.find(entry => entry.id === item.equipmentId), item.unitPrice)] || '未分類']);
    if (!items.length) rows.push([plan.year, plan.name, status, '', '', '', '', '', plan.budget, remaining]);
    return csv(rows);
  }

  function seed(data, now, id) {
    // 模擬單位的位置為花蓮縣境內的虛構座標，僅供預覽地圖。
    data.Units.push({ id: 'unit-east', name: '模擬東區分隊', active: true, lat: 23.97, lng: 121.58 }, { id: 'unit-west', name: '模擬西區分隊', active: true, lat: 23.66, lng: 121.42 });
    data.Users.push({ email: 'instructor@example.invalid', role: 'INSTRUCTOR', unitId: '', active: true },
      { email: 'procurement@example.invalid', role: 'PROCUREMENT', unitId: '', active: true },
      { email: 'unit@example.invalid', role: 'UNIT', unitId: 'unit-east', active: true },
      { email: 'viewer@example.invalid', role: 'VIEWER', unitId: '', active: true });
    data.Groups.push({ id: 'group-light', name: '個人照明', measure: '支', active: true, tag: '照明' },
      { id: 'group-fan', name: '排煙通風', measure: '台', active: true, tag: '火場排煙' });
    data.Groups.push({ id: 'group-rope', name: '繩索救援繩', measure: '公尺', active: true, tag: '繩索救援' },
      { id: 'group-carabiner', name: '繩索救援鉤環', measure: '個', active: true, tag: '繩索救援' },
      { id: 'group-pulley', name: '繩索救援滑輪', measure: '個', active: true, tag: '繩索救援' });
    // 電池種類清單（模擬）：品項以下拉選單指定，同種電池可互相支援。
    data.BatteryTypes.push({ id: 'battery-aa', name: '3 號電池（AA）', active: true }, { id: 'battery-aaa', name: '4 號電池（AAA）', active: true },
      { id: 'battery-18v', name: '模擬甲牌 18V 鋰電池', active: true }, { id: 'battery-40v', name: '模擬甲牌 40V 鋰電池', active: true });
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

  return { equipmentKey, equipmentText, schema, addedColumns, addedTables, retiredColumns, adoptRetired, levels, bases, scopes, scopeNames, scopeLabel, categories, categoryNames, categoryOf, propertyThreshold, allocationKinds, allocationTotals, storeName, tagList, groupsOf, rankingOf, saveRanking, photoLimit, photoMax, photoName, photoTarget, roles, staff, report, catalogers, pdfLimit, backupLimit, maxAmount, ensure, label, integer, year, email, date, empty, row, audit,
    variantKinds, groupSpecs, authorize, personalModel, saveSurvey, closeSurvey, deleteSurvey, answerSurvey, surveyItems, isBrigade, inventory, stockSources, membershipUnit, requestUnitTransfer, saveProfile, jobTitles, reviewUnitTransfer, checkNewEmail, reviewAccountEmail, savePersonalRate, savePersonalStandards, saveUnitLocation, saveKitRecommendations, allocatePersonal, saveCatalog, saveCatalogBatch, saveUnitOrder, moveCatalogGroup, moveEquipment, deleteCatalog, saveKit, saveKitPart, saveKitLayout, saveKitOption, choiceMap, kitNeeds, choiceText, saveUser, deleteUser, saveRecommendation, deleteRecommendation, saveDemand, demandSummary,
    savePlan, deletePlan, savePlanKit, savePlanKits, importPlanKits, planPartIds, planNeeds, selectItem, reorderPlanItems, editPlanItems, syncPlanSpares, confirmPlan, reopenPlan, allocate, deleteAllocation, planTotal, quoteLinks, quoteName, exportPlan, refreshPlanPrices, savePlanDistribution, allocateUnits, distributionOf, saveStocks, signup, signupCheck, saveSettings, approveUser, signupApproval, consumablesOf, scopesOf, isRefill, equipmentConsumables, batteryKey, planBatteryPools, latestPrice, seed };
})();
