function createFEMApp_() {
  const readRoles = FEM.roles;
  const admin = ['ADMIN'];
  const actions = {
    dashboard: readRoles,
    savePersonalRate: FEM.catalogers,
    savePersonalStandards: FEM.catalogers,
    saveKitRecommendations: FEM.catalogers,
    saveUnitLocation: admin,
    // 調查：教官團、採購承辦人、管理員及大隊帳號（單位填報人且單位有下轄單位，伺服器另行檢查）可發起；單位回報，管理員可代回報。
    saveSurvey: ['ADMIN', 'INSTRUCTOR', 'PROCUREMENT', 'UNIT'],
    closeSurvey: ['ADMIN', 'INSTRUCTOR', 'PROCUREMENT', 'UNIT'],
    deleteSurvey: ['ADMIN', 'INSTRUCTOR', 'PROCUREMENT', 'UNIT'],
    answerSurvey: ['ADMIN', 'UNIT'],
    allocatePersonal: FEM.staff,
    saveCatalog: FEM.catalogers,
    saveCatalogBatch: FEM.catalogers,
    saveUnitOrder: admin,
    moveCatalogGroup: FEM.catalogers,
    deleteCatalog: FEM.catalogers,
    moveEquipment: FEM.catalogers,
    saveKit: FEM.catalogers,
    saveKitPart: FEM.catalogers,
    saveKitLayout: FEM.catalogers,
    saveKitOption: FEM.catalogers,
    saveRanking: FEM.catalogers,
    uploadPhoto: FEM.catalogers,
    deletePhoto: FEM.catalogers,
    viewPhoto: readRoles,
    saveRecommendation: FEM.catalogers,
    deleteRecommendation: FEM.catalogers,
    saveUser: admin,
    saveStocks: ['ADMIN', 'UNIT'],
    saveSettings: admin,
    approveUser: admin,
    reviewAccountEmail: admin,
    requestUnitTransfer: readRoles,
    saveProfile: readRoles,
    reviewUnitTransfer: admin,
    deleteUser: admin,
    saveDemand: [...FEM.staff, 'UNIT'],
    savePlan: FEM.staff,
    deletePlan: FEM.staff,
    savePlanKit: FEM.staff,
    savePlanKits: FEM.staff,
    importPlanKits: FEM.staff,
    selectItem: FEM.staff,
    reorderPlanItems: FEM.staff,
    editPlanItems: FEM.staff,
    refreshPlanPrices: FEM.staff,
    confirmPlan: FEM.staff,
    reopenPlan: FEM.staff,
    allocate: FEM.staff,
    savePlanDistribution: FEM.staff,
    allocateUnits: FEM.staff,
    deleteAllocation: FEM.staff,
    exportPlan: FEM.report,
    uploadQuote: FEM.staff,
    linkQuote: FEM.staff,
    downloadQuote: FEM.staff,
    deleteQuote: FEM.staff,
    exportBackup: admin,
    restoreBackup: admin
  };
  const writers = { saveSurvey: FEM.saveSurvey, closeSurvey: FEM.closeSurvey, deleteSurvey: FEM.deleteSurvey, answerSurvey: FEM.answerSurvey, savePersonalRate: FEM.savePersonalRate, savePersonalStandards: FEM.savePersonalStandards, saveKitRecommendations: FEM.saveKitRecommendations, saveUnitLocation: FEM.saveUnitLocation, allocatePersonal: FEM.allocatePersonal, saveCatalog: FEM.saveCatalog, saveCatalogBatch: FEM.saveCatalogBatch, saveUnitOrder: FEM.saveUnitOrder, moveCatalogGroup: FEM.moveCatalogGroup, deleteCatalog: FEM.deleteCatalog, moveEquipment: FEM.moveEquipment, saveKit: FEM.saveKit, saveKitPart: FEM.saveKitPart, saveKitLayout: FEM.saveKitLayout, saveKitOption: FEM.saveKitOption, saveRanking: FEM.saveRanking, saveUser: FEM.saveUser, deleteUser: FEM.deleteUser,
    saveRecommendation: FEM.saveRecommendation, deleteRecommendation: FEM.deleteRecommendation, saveDemand: FEM.saveDemand,
    savePlan: FEM.savePlan, deletePlan: FEM.deletePlan, savePlanKit: FEM.savePlanKit, savePlanKits: FEM.savePlanKits, importPlanKits: FEM.importPlanKits, selectItem: FEM.selectItem, reorderPlanItems: FEM.reorderPlanItems, editPlanItems: FEM.editPlanItems, refreshPlanPrices: FEM.refreshPlanPrices, confirmPlan: FEM.confirmPlan, reopenPlan: FEM.reopenPlan,
    allocate: FEM.allocate, deleteAllocation: FEM.deleteAllocation, savePlanDistribution: FEM.savePlanDistribution, allocateUnits: FEM.allocateUnits, saveStocks: FEM.saveStocks, saveSettings: FEM.saveSettings, approveUser: FEM.approveUser, reviewAccountEmail: FEM.reviewAccountEmail,
    requestUnitTransfer: FEM.requestUnitTransfer, saveProfile: FEM.saveProfile, reviewUnitTransfer: FEM.reviewUnitTransfer };
  const readOnly = new Set(['dashboard', 'exportPlan', 'viewPhoto']);
  const backupVersion = 1;

  function dashboard(data, user, environment) {
    const scoped = user.role === 'UNIT';
    const staff = FEM.staff.includes(user.role);
    const canReport = FEM.report.includes(user.role);
    const demands = scoped ? data.Demands.filter(entry => entry.unitId === user.unitId) : data.Demands;
    const allocations = scoped ? data.Allocations.filter(entry => entry.unitId === user.unitId) : canReport ? data.Allocations : [];
    const history = allocations.map(entry => {
      const item = FEM.row(data.PlanItems, entry.planItemId, '採購選品');
      const plan = FEM.row(data.Plans, item.planId, '採購案');
      return { ...entry, year: plan.year, planName: plan.name, itemLabel: item.itemLabel, measure: item.measure };
    });
    // 調查：單位只看到以自己為對象或自己（大隊）發起的調查。
    const surveys = scoped ? data.Surveys.filter(entry => String(entry.unitIds).split('、').includes(user.unitId) || entry.creatorUnitId === user.unitId) : data.Surveys;
    const surveyIds = new Set(surveys.map(entry => entry.id));
    const planItems = canReport ? data.PlanItems.map(item => ({ ...item })) : [];
    if (canReport) for (const plan of data.Plans.filter(plan => plan.status === 'DRAFT')) {
      FEM.syncPlanSpares({ ...data, PlanItems: planItems }, plan.id);
    }
    const publicAccount = ({ authEpoch, ...entry }) => ({ ...entry, membershipUnitId: entry.viewing ? entry.accountUnitId || '' : FEM.membershipUnit(entry) });
    const unitTransfers = [...data.UnitTransfers].reverse();
    // 各單位擇一組合採用的選項（依最新數量取最接近備齊者），由缺額總表一併算出。
    const unitChoices = {};
    // 紀錄填寫人的顯示名稱（單位-姓名），只列畫面上會出現的信箱。
    const authorEmails = new Set([...data.Stocks.map(entry => entry.updatedBy), ...allocations.map(entry => entry.createdBy), ...surveys.map(entry => entry.createdBy),
      ...data.SurveyReplies.filter(entry => surveyIds.has(entry.surveyId)).map(entry => entry.answeredBy), ...(user.role === 'ADMIN' ? data.Audit.slice(-50).map(entry => entry.by) : [])].filter(Boolean));
    const authors = Object.fromEntries([...authorEmails].map(email => [email, FEM.authorName(data, email)]));
    return { authors, environment, user: publicAccount(user), history, demands, surveys,
      myUnitTransfers: user.accountId ? unitTransfers.filter(transfer => transfer.accountId === user.accountId).slice(0, 20) : [],
      pendingUnitTransfers: user.role === 'ADMIN' ? unitTransfers.filter(transfer => transfer.status === 'PENDING') : [],
      surveyReplies: data.SurveyReplies.filter(entry => surveyIds.has(entry.surveyId)),
      // 最新數量與缺額所有角色都可查閱；單位名錄供依大隊篩選。
      inventory: FEM.inventory(data, unitChoices), unitChoices, stocks: data.Stocks, directory: data.Units.map(({ id, name, parentId, active, lat, lng }) => ({ id, name, parentId, active, lat, lng })),
      // 戰力地圖：所有角色都看得到全部單位的系統建議等級與套數（單位填報人的 recommendations 只有自己的單位）。
      kitLevels: scoped ? data.Recommendations.filter(entry => entry.kitId).map(({ unitId, kitId, quantity, sets }) => ({ unitId, kitId, quantity, sets })) : [],
      surveyItems: Object.fromEntries(surveys.map(entry => [entry.id, FEM.surveyItems(data, entry)])),
      recommendations: scoped ? data.Recommendations.filter(entry => entry.unitId === user.unitId) : data.Recommendations,
      units: scoped ? data.Units.filter(entry => entry.id === user.unitId) : data.Units,
      groups: scoped ? data.Groups.filter(entry => entry.active || demands.some(demand => demand.groupId === entry.id)) : data.Groups,
      equipment: scoped ? data.Equipment.filter(entry => entry.active && FEM.groupsOf(entry).some(id => data.Groups.some(group => group.id === id && group.active))) : data.Equipment,
      kits: scoped ? data.Kits.filter(entry => entry.active || demands.some(demand => demand.kitId === entry.id)) : data.Kits,
      kitParts: data.KitParts,
      kitOptions: data.KitOptions,
      kitOptionItems: data.KitOptionItems,
      batteryTypes: data.BatteryTypes,
      // 照片只回傳清單，影像內容由 viewPhoto 按需讀取。
      photos: data.Photos.map(({ driveId, sha256, ...entry }) => entry),
      users: user.role === 'ADMIN' ? data.Users.map(publicAccount) : [],
      settings: user.role === 'ADMIN' ? { signupApproval: FEM.signupApproval(data) } : {},
      demandSummary: scoped ? [] : FEM.demandSummary(demands),
      plans: canReport ? data.Plans : [],
      items: planItems,
      planKits: canReport ? data.PlanKits : [],
      quotes: staff ? data.Quotes.map(({ driveId, sha256, ...entry }) => ({ ...entry, cleanupPending: Boolean(entry.deletedAt && driveId) })) : [],
      quoteLinks: staff ? data.QuoteEquipment : [],
      audit: user.role === 'ADMIN' ? data.Audit.slice(-50).reverse() : []
    };
  }

  function pdf(runtime, base64) {
    FEM.ensure(typeof base64 === 'string' && base64.length <= Math.ceil(FEM.pdfLimit / 3) * 4 &&
      /^[A-Za-z0-9+/]+={0,2}$/.test(base64) && base64.length % 4 === 0, 'PDF 內容格式有誤或超過 3 MiB。');
    const bytes = runtime.decode(base64);
    const signature = [37, 80, 68, 70, 45];
    FEM.ensure(bytes.length > signature.length && bytes.length <= FEM.pdfLimit &&
      signature.every((value, index) => bytes[index] === value), '僅接受含 PDF 檔頭的檔案，上限為 3 MiB。');
    return { bytes, sha256: runtime.hash(bytes) };
  }

  // 瀏覽器已縮小並轉成 JPEG；伺服器只核對 JPEG 檔頭與大小。
  function jpeg(runtime, base64) {
    FEM.ensure(typeof base64 === 'string' && base64.length <= Math.ceil(FEM.photoLimit / 3) * 4 &&
      /^[A-Za-z0-9+/]+={0,2}$/.test(base64) && base64.length % 4 === 0, '照片格式有誤或超過 1 MiB。');
    const bytes = runtime.decode(base64);
    FEM.ensure(bytes.length > 3 && bytes.length <= FEM.photoLimit && (bytes[0] & 255) === 0xFF && (bytes[1] & 255) === 0xD8 && (bytes[2] & 255) === 0xFF,
      '僅接受 JPEG 照片，上限為 1 MiB。');
    return { bytes, sha256: runtime.hash(bytes) };
  }

  function cleanUnlinked(runtime, created) {
    try {
      const current = runtime.read();
      const linked = new Set([...current.Quotes, ...current.Photos].map(entry => entry.driveId));
      for (const id of created) {
        if (!linked.has(id)) {
          try { runtime.trash(id); } catch (error) { runtime.log(error); }
        }
      }
    } catch (error) {
      runtime.log(error);
    }
  }

  function uploadQuote(runtime, before, data, context, input) {
    const name = FEM.quoteName(input.name);
    const content = pdf(runtime, input.base64);
    const id = FEM.label(input.operationId, '上傳交易識別碼', 60);
    FEM.ensure(/^[a-zA-Z0-9_-]{12,60}$/.test(id), '上傳交易識別碼格式有誤。');
    const prior = data.Quotes.find(entry => entry.id === id);
    if (prior) {
      const links = data.QuoteEquipment.filter(link => link.quoteId === id).map(link => link.equipmentId).sort();
      FEM.ensure(Array.isArray(input.equipmentIds) && !prior.deletedAt && prior.createdBy === context.user.email &&
        prior.name === name && prior.sha256 === content.sha256 &&
        JSON.stringify(links) === JSON.stringify([...new Set(input.equipmentIds)].sort()), '上傳交易已存在，內容須一致。');
      return { id };
    }
    FEM.quoteLinks(data, id, input.equipmentIds, input.prices, context);
    const driveId = runtime.create(name, content.bytes);
    try {
      data.Quotes.push({ id, name, driveId, size: content.bytes.length, sha256: content.sha256, createdAt: context.now, createdBy: context.user.email, deletedAt: '' });
      FEM.audit(data, context, 'UPLOAD_QUOTE', id);
      runtime.write(before, data);
    } catch (error) {
      cleanUnlinked(runtime, [driveId]);
      throw error;
    }
    return { id };
  }

  function uploadPhoto(runtime, before, data, context, input) {
    const target = FEM.photoTarget(data, input);
    const name = FEM.photoName(input.name);
    const content = jpeg(runtime, input.base64);
    const id = FEM.label(input.operationId, '上傳交易識別碼', 60);
    FEM.ensure(/^[a-zA-Z0-9_-]{12,60}$/.test(id), '上傳交易識別碼格式有誤。');
    const prior = data.Photos.find(entry => entry.id === id);
    if (prior) {
      FEM.ensure(prior.sha256 === content.sha256 && prior.groupId === target.groupId && prior.equipmentId === target.equipmentId, '上傳交易已存在，內容須一致。');
      return { id };
    }
    const count = data.Photos.filter(entry => entry.groupId === target.groupId && entry.equipmentId === target.equipmentId).length;
    FEM.ensure(count < FEM.photoMax, '「' + target.caption + '」已有 ' + FEM.photoMax + ' 張照片，請先刪除不需要的照片。');
    const driveId = runtime.create(name, content.bytes, 'image/jpeg');
    try {
      data.Photos.push({ id, groupId: target.groupId, equipmentId: target.equipmentId, name, driveId, size: content.bytes.length, sha256: content.sha256, createdAt: context.now, createdBy: context.user.email });
      FEM.audit(data, context, 'UPLOAD_PHOTO', id);
      runtime.write(before, data);
    } catch (error) {
      cleanUnlinked(runtime, [driveId]);
      throw error;
    }
    return { id };
  }

  // 先移除資料列，再把 Drive 檔案移到垃圾桶；移除失敗只記錄，不影響資料。
  function trashFiles(runtime, ids) {
    for (const id of ids.filter(Boolean)) {
      try { runtime.trash(id); } catch (error) { runtime.log(error); }
    }
  }

  function deletePhoto(runtime, before, data, context, input) {
    const photo = FEM.row(data.Photos, input.photoId, '照片');
    data.Photos = data.Photos.filter(entry => entry.id !== photo.id);
    FEM.audit(data, context, 'DELETE_PHOTO', photo.id);
    runtime.write(before, data);
    trashFiles(runtime, [photo.driveId]);
    return { id: photo.id };
  }

  function photoBytes(runtime, photo) {
    const bytes = runtime.bytes(photo.driveId);
    FEM.ensure(bytes.length === photo.size && runtime.hash(bytes) === photo.sha256, '照片內容不符，請檢查 Drive 附件。');
    return bytes;
  }

  function deleteQuote(runtime, before, data, context, quote) {
    if (!quote.deletedAt) {
      quote.deletedAt = context.now;
      data.QuoteEquipment = data.QuoteEquipment.filter(link => link.quoteId !== quote.id);
      FEM.audit(data, context, 'DELETE_QUOTE', quote.id);
      runtime.write(before, data);
    }
    if (!quote.driveId) return { cleanupPending: false };
    try {
      runtime.trash(quote.driveId);
      const cleanupBefore = structuredCopy(data);
      quote.driveId = '';
      runtime.write(cleanupBefore, data);
      return { cleanupPending: false };
    } catch (error) {
      runtime.log(error);
      return { cleanupPending: true };
    }
  }

  function exportBackup(runtime, data, context) {
    const contents = structuredCopy(data);
    contents.Users = contents.Users.map(entry => ({ ...entry, authEpoch: '', pendingEmail: '' }));
    const files = {};
    let total = 0;
    for (const quote of contents.Quotes) {
      if (!quote.deletedAt) {
        total += quote.size;
        FEM.ensure(total <= FEM.backupLimit, '附件總量超過單次備份上限。');
        const bytes = runtime.bytes(quote.driveId);
        FEM.ensure(bytes.length === quote.size && runtime.hash(bytes) === quote.sha256, '估價單內容不符，請先檢查 Drive 附件。');
        files[quote.id] = runtime.encode(bytes);
      }
      quote.driveId = '';
    }
    const photos = {};
    for (const photo of contents.Photos) {
      total += photo.size;
      FEM.ensure(total <= FEM.backupLimit, '附件總量超過單次備份上限。');
      photos[photo.id] = runtime.encode(photoBytes(runtime, photo));
      photo.driveId = '';
    }
    const content = JSON.stringify({ version: backupVersion, environment: runtime.environment, createdAt: context.now, data: contents, files, photos });
    FEM.ensure(runtime.byteLength(content) <= FEM.backupLimit, '備份 JSON 超過 10 MiB。');
    return { filename: 'backup-' + runtime.environment.toLowerCase() + '-' + context.now.slice(0, 10) + '.json', content };
  }

  function unique(rows, key) {
    FEM.ensure(new Set(rows.map(key)).size === rows.length, '備份資料包含重複鍵值。');
  }

  // 舊備份缺少後來新增的欄位時補上空白，再進行完整驗證。
  function upgradeTables(data) {
    if (!data || typeof data !== 'object') return;
    for (const table of FEM.addedTables) if (!(table in data)) data[table] = [];
    for (const [table, columns] of Object.entries(FEM.retiredColumns)) {
      if (Array.isArray(data[table])) data[table] = data[table].map(entry => entry && typeof entry === 'object' && columns.some(column => column in entry) ? FEM.adoptRetired(table, entry) : entry);
    }
    for (const [table, columns] of Object.entries(FEM.addedColumns)) {
      for (const entry of Array.isArray(data?.[table]) ? data[table] : []) {
        for (const column of columns) if (entry && typeof entry === 'object' && !(column in entry)) entry[column] = '';
      }
    }
  }

  function validateTables(data) {
    const numeric = ['price', 'year', 'quantity', 'size', 'budget', 'version', 'unitPrice', 'q1', 'q2', 'q3', 'level', 'length', 'staffQuota', 'staffActual', 'perPeople', 'basePrice', 'refillPrice', 'spare', 'perPerson', 'sets', 'onHand'];
    const optional = ['unitId', 'note', 'driveId', 'deletedAt', 'recommendedQuantity', 'exceptionReason', 'tag', 'groupId', 'kitId', 'choices', 'length', 'colorCoded', 'staffQuota', 'staffActual', 'basis', 'perPeople', 'colors',
      'baseName', 'basePrice', 'refillPrice', 'scope', 'owned', 'spare', 'kind', 'category', 'spec', 'parentId', 'perPerson', 'personalSet', 'lat', 'lng', 'desc1', 'desc2', 'desc3', 'sets', 'onHand', 'stockKey', 'kits', 'groups', 'dueDate', 'creatorUnitId', 'unitAddon', 'variants', 'size', 'color', 'sizes', 'pending', 'spareMode', 'accountUnitId', 'pendingEmail', 'authEpoch', 'fromUnitId', 'fromUnitName', 'reviewedAt', 'reviewedBy'];
    const ranges = { lat: [21, 27], lng: [118, 123] };
    FEM.ensure(data && Object.keys(data).length === Object.keys(FEM.schema).length, '備份資料表不完整。');
    for (const [table, columns] of Object.entries(FEM.schema)) {
      FEM.ensure(Array.isArray(data[table]), '備份缺少資料表 ' + table + '。');
      for (const entry of data[table]) {
        FEM.ensure(entry && Object.keys(entry).length === columns.length, '備份資料欄位數量有誤。');
        for (const column of columns) {
          const value = entry[column];
          if ((table === 'PlanKits' && ['partIds', 'personalNeeds'].includes(column)) || column === 'addons' || column === 'distribution' || column === 'consumables' || column === 'ranking') {
            if (value !== '') FEM.label(value, column, 50000);
            continue;
          }
          if (table === 'PlanKits' && column === 'level' && value === '' && entry.personalNeeds) continue;
          if (table === 'Users' && ['accountId', 'fullName', 'jobTitle'].includes(column)) {
            if (value !== '') FEM.label(value, column, column === 'accountId' ? 60 : 80);
            continue;
          }
          if ((optional.includes(column) || (table === 'QuoteEquipment' && column === 'price') || (table === 'Photos' && column === 'equipmentId') || (table === 'KitParts' && column === 'name') || (table === 'Equipment' && ['name', 'brand', 'model'].includes(column))) && value === '') continue;
          if (table === 'Units' && ranges[column]) FEM.ensure(typeof value === 'number' && value >= ranges[column][0] && value <= ranges[column][1], '備份單位位置有誤。');
          else if ((numeric.includes(column) && !(['KitParts', 'KitOptionItems', 'Stocks', 'Allocations'].includes(table) && column === 'size')) || column === 'recommendedQuantity') FEM.integer(value, column, 0, FEM.maxAmount);
          else if (column === 'active' || column === 'colorCoded' || column === 'unitAddon' || column === 'pending') FEM.ensure(typeof value === 'boolean', '備份啟用狀態有誤。');
          else FEM.label(value, column, 600);
        }
      }
      if (columns.includes('id')) {
        unique(data[table], entry => entry.id);
        FEM.ensure(data[table].every(entry => /^[a-zA-Z0-9_-]{1,60}$/.test(entry.id) && entry.id !== '__proto__'), '備份識別碼格式有誤。');
      }
    }
    const maps = Object.fromEntries(['Units', 'Groups', 'Equipment', 'Kits', 'KitParts', 'KitOptions', 'Quotes', 'Plans', 'PlanItems']
      .map(table => [table, new Map(data[table].map(entry => [entry.id, entry]))]));
    unique(data.Users, entry => entry.email);
    unique(data.Recommendations, entry => JSON.stringify([entry.unitId, entry.groupId, entry.kitId]));
    unique(data.Demands, entry => JSON.stringify([entry.year, entry.unitId, entry.groupId, entry.kitId, entry.scope]));
    unique(data.KitOptionItems, entry => JSON.stringify([entry.optionId, entry.groupId, entry.scope || '', entry.length || '', entry.size || '']));
    unique(data.PlanKits, entry => JSON.stringify([entry.planId, entry.kitId, entry.level, entry.choices, entry.unitId, entry.owned, entry.partIds]));
    // 已有數量須對應該系統的內容。單位人數之後可能調整，因此不比對當時的標準，計算需補時最少為 0。
    const ownedOk = (kitId, owned) => {
      if (owned === '') return true;
      const have = FEM.choiceMap(owned);
      return Object.keys(have).length > 0 && Object.entries(have).every(([partId, count]) =>
        maps.KitParts.get(partId)?.kitId === kitId && Number.isSafeInteger(count) && count >= 1 && count <= 100000);
    };
    const addonsOk = (entry, ids = []) => {
      if (entry.addons === '') return true;
      const addons = Object.entries(FEM.choiceMap(entry.addons));
      return Boolean(entry.kitId) && addons.length > 0 && addons.every(([id, count]) => {
        const part = maps.KitParts.get(id);
        return part?.kitId === entry.kitId && part.unitAddon && (!ids.length || ids.includes(id)) &&
          Number.isSafeInteger(count) && count >= 1 && count <= 99;
      });
    };
    const targetOk = entry => entry.groupId ? entry.kitId === '' && maps.Groups.has(entry.groupId) : maps.Kits.has(entry.kitId);
    // 選項紀錄須剛好涵蓋該系統該等級需要選擇的組合。
    const choicesOk = (kitId, level, choices, ids = []) => {
      const picked = FEM.choiceMap(choices);
      const parts = data.KitParts.filter(part => part.kitId === kitId && part.groupId === '' && part['q' + level] > 0 && (!ids.length || ids.includes(part.id)));
      return Object.keys(picked).length === parts.length &&
        parts.every(part => maps.KitOptions.get(picked[part.id])?.partId === part.id);
    };
    for (const group of data.Groups) if (group.perPerson !== '') FEM.integer(group.perPerson, '每人配發量', 0, 100000);
    for (const part of data.KitParts) {
      if (part.size !== '') FEM.label(part.size, '尺寸', 40);
      FEM.ensure(maps.Kits.has(part.kitId) && (part.groupId ? maps.Groups.has(part.groupId) && part.name === '' : part.name !== '' && part.length === '') &&
        FEM.levels.every(level => part['q' + level] <= 10000) &&
        (part.basis === '' ? part.perPeople === '' : Object.prototype.hasOwnProperty.call(FEM.bases, part.basis) && part.perPeople >= 1), '備份系統內容有誤。');
      FEM.ensure((!part.scope || FEM.scopesOf(maps.Groups.get(part.groupId)).includes(part.scope)) && (!part.scope ||
        (maps.Groups.get(part.groupId)?.baseName && part.length === '' && !part.colorCoded)), '備份系統內容的購買範圍有誤。');
      if (part.unitAddon) {
        const options = data.KitOptions.filter(option => option.partId === part.id);
        FEM.ensure(!part.groupId && !part.basis && FEM.levels.every(level => part['q' + level] === 0) &&
          options.length === 1 && options[0].active && data.KitOptionItems.some(item => item.optionId === options[0].id), '備份單位加配組合有誤。');
      }
      if (part.name) FEM.label(part.name, '組合名稱');
    }
    for (const option of data.KitOptions) FEM.ensure(maps.KitParts.get(option.partId)?.groupId === '', '備份組合選項關聯有誤。');
    for (const item of data.KitOptionItems) {
      FEM.integer(item.quantity, '選項器材數量', 1, 10000);
      FEM.ensure(maps.KitOptions.has(item.optionId) && maps.Groups.has(item.groupId), '備份選項器材關聯有誤。');
      if (item.length !== '') FEM.integer(item.length, '選項器材每條長度', 1, 100000);
      if (item.size !== '') FEM.label(item.size, '尺寸', 40);
      FEM.ensure(!item.scope || (item.length === '' && !item.colorCoded && item.size === ''), '備份選項器材的購買範圍有誤。');
    }
    const planAddons = new Set();
    for (const line of data.PlanKits) {
      if (line.personalNeeds) {
        const needs = Object.entries(FEM.choiceMap(line.personalNeeds));
        FEM.ensure(maps.Plans.has(line.planId) && maps.Units.has(line.unitId) && line.kitId === '' && line.level === '' &&
          line.quantity === 1 && !line.partIds && !line.choices && !line.owned && !line.addons && needs.length > 0 &&
          needs.every(([id, count]) => maps.Groups.has(id) && Number.isSafeInteger(count) && count >= 0 && count <= 100000 ** 2), '備份個人裝備採購有誤。');
        continue;
      }
      const ids = FEM.planPartIds(line.partIds);
      FEM.ensure(line.partIds === '' || (ids.length > 0 && JSON.stringify([...new Set(ids)].sort()) === line.partIds &&
        ids.every(id => maps.KitParts.get(id)?.kitId === line.kitId) &&
        Object.keys(FEM.choiceMap(line.owned)).every(id => ids.includes(id))), '備份採購品項有誤。');
      FEM.integer(line.level, '等級', 1, 3);
      FEM.integer(line.quantity, '套數', 1, 100000);
      FEM.ensure(maps.Plans.has(line.planId) && maps.Kits.has(line.kitId) && choicesOk(line.kitId, line.level, line.choices, ids) &&
        (line.unitId === '' || maps.Units.has(line.unitId)) && ownedOk(line.kitId, line.owned) && addonsOk(line, ids), '備份採購系統有誤。');
      for (const id of Object.keys(FEM.choiceMap(line.addons))) {
        const key = JSON.stringify([line.planId, line.unitId, id]);
        FEM.ensure(line.unitId && !planAddons.has(key), '備份採購加配組合重複或缺少單位。');
        planAddons.add(key);
      }
    }
    unique(data.QuoteEquipment, entry => JSON.stringify([entry.quoteId, entry.equipmentId]));
    unique(data.PlanItems, entry => JSON.stringify([entry.planId, entry.groupId, entry.scope]));
    // 只買耗材或只買主件僅限設定主件與耗材名稱的器材。
    const scopeOk = entry => !entry.scope || (entry.groupId && FEM.scopesOf(maps.Groups.get(entry.groupId)).includes(entry.scope));
    for (const group of data.Groups) {
      const list = FEM.consumablesOf(group);
      FEM.ensure((group.baseName === '') === !group.consumables && group.baseName.length <= 40, '備份器材的主件與耗材名稱有誤。');
      FEM.ensure(!group.consumables || (list.length && list.length <= 10 && list[0].scope === 'REFILL' &&
        (list[0].measure === undefined || (typeof list[0].measure === 'string' && list[0].measure.length <= 20)) &&
        list.every(item => FEM.isRefill(item.scope) && typeof item.name === 'string' && item.name && item.name.length <= 40 && typeof item.battery === 'boolean' &&
          (item.accessory === undefined || (typeof item.accessory === 'boolean' && !(item.accessory && item.battery)))) &&
        new Set(list.map(item => item.scope)).size === list.length), '備份器材的耗材清單有誤。');
    }
    const batteries = new Set(data.BatteryTypes.map(entry => entry.id));
    unique(data.BatteryTypes, entry => FEM.batteryKey(entry.name));
    for (const item of data.Equipment) {
      FEM.ensure(Object.entries(FEM.equipmentConsumables(item)).every(([scope, value]) => FEM.isRefill(scope) && (!value.battery || batteries.has(value.battery)) &&
        (value.price === undefined || Number.isSafeInteger(value.price))), '備份品項的耗材設定有誤。');
    }
    FEM.ensure([...data.Demands, ...data.PlanItems].every(scopeOk), '備份的購買內容有誤。');
    const accountIdValid = value => /^[A-Za-z0-9_-]{1,60}$/.test(value) && value !== '__proto__';
    const identified = data.Users.filter(user => user.accountId);
    unique(identified, user => user.accountId);
    const accounts = new Map(identified.map(user => [user.accountId, user]));
    const pending = data.UnitTransfers.filter(transfer => transfer.status === 'PENDING');
    unique(pending, transfer => transfer.accountId);
    for (const transfer of data.UnitTransfers) {
      FEM.ensure(accountIdValid(transfer.accountId) && ['PENDING', 'APPROVED', 'REJECTED'].includes(transfer.status) &&
        transfer.fromUnitId !== transfer.toUnitId && Number.isFinite(Date.parse(transfer.requestedAt)), '備份單位變更資料有誤。');
      FEM.ensure(transfer.status === 'PENDING' ?
        accounts.has(transfer.accountId) && maps.Units.has(transfer.toUnitId) && !transfer.reviewedAt && !transfer.reviewedBy :
        (Number.isFinite(Date.parse(transfer.reviewedAt)) && Boolean(FEM.email(transfer.reviewedBy))), '備份單位變更審核資料有誤。');
    }
    for (const user of data.Users) {
      FEM.ensure(FEM.email(user.email) === user.email && FEM.roles.includes(user.role) &&
        (user.role === 'UNIT' ? maps.Units.has(user.unitId) : user.unitId === '') &&
        (!user.accountUnitId || maps.Units.has(user.accountUnitId)) && (!user.accountId || accountIdValid(user.accountId)) && !user.pendingEmail && !user.authEpoch, '備份角色或帳號單位有誤。');
    }
    // 單位隸屬：上級單位須存在且不可形成循環。
    for (const unit of data.Units) {
      FEM.ensure((unit.lat === '') === (unit.lng === ''), '備份單位位置的緯度與經度須同時填寫。');
      const seen = new Set([unit.id]);
      for (let parent = unit.parentId; parent; parent = maps.Units.get(parent)?.parentId) {
        FEM.ensure(maps.Units.has(parent) && !seen.has(parent), '備份單位的上級單位有誤。');
        seen.add(parent);
      }
    }
    for (const item of data.Equipment) FEM.ensure(FEM.groupsOf(item).every(id => maps.Groups.has(id)) && FEM.categories.includes(item.category) && FEM.equipmentKey(item), '備份品項的器材、種類或品牌型號有誤。');
    for (const group of data.Groups) if (group.tag !== '') FEM.label(group.tag, '標籤', 60);
    for (const entry of data.Recommendations) {
      if (entry.kitId) FEM.integer(entry.quantity, '建議等級', 1, 3);
      else FEM.integer(entry.quantity, '建議配發數量', 0, 100000);
      FEM.ensure(targetOk(entry) && maps.Units.has(entry.unitId) && addonsOk(entry), '備份建議配發量缺少單位或建議項目。');
      FEM.ensure(entry.sets === '' || (entry.kitId && entry.sets >= 1 && entry.sets <= 99), '備份建議套數有誤。');
    }
    for (const demand of data.Demands) {
      FEM.year(demand.year);
      FEM.integer(demand.quantity, '需求數量', 0, 100000);
      if (demand.recommendedQuantity !== '') FEM.integer(demand.recommendedQuantity, '建議配發數量', 0, 100000);
      const exceeds = demand.recommendedQuantity !== '' && demand.quantity > demand.recommendedQuantity && !demand.scope;
      // 系統等級與建議相同但套數較多時也須填理由（建議套數未留快照，只檢查有理由）。
      const moreSets = demand.kitId && demand.recommendedQuantity !== '' && demand.quantity === demand.recommendedQuantity && (demand.sets || 1) > 1;
      FEM.ensure((Boolean(demand.exceptionReason) === exceeds || (moreSets && demand.exceptionReason)) && demand.exceptionReason.length <= 500, '備份需求的超量理由有誤。');
      FEM.ensure(demand.kitId && demand.quantity ? Number.isSafeInteger(demand.sets) && demand.sets >= 1 && demand.sets <= 99 || demand.sets === '' : demand.sets === '', '備份需求套數有誤。');
      FEM.ensure(demand.quantity ? addonsOk(demand) : demand.addons === '', '備份需求的加配組合有誤。');
      FEM.ensure(demand.onHand === '' || (!demand.kitId && !demand.scope), '備份需求現有數量有誤。');
      FEM.ensure(targetOk(demand) && maps.Units.has(demand.unitId) && (demand.kitId
        ? demand.quantity <= 3 && (demand.quantity ? choicesOk(demand.kitId, demand.quantity, demand.choices) : demand.choices === '{}')
        : demand.choices === '') && (demand.kitId && demand.quantity ? ownedOk(demand.kitId, demand.owned) : demand.owned === ''),
        '備份需求缺少單位、填報項目或組合選項。');
    }
    for (const quote of data.Quotes) {
      FEM.quoteName(quote.name);
      FEM.ensure(quote.driveId === '' && /^[a-f0-9]{64}$/.test(quote.sha256), '備份估價單資料有誤。');
      FEM.integer(quote.size, '附件大小', 6, FEM.pdfLimit);
      const links = data.QuoteEquipment.filter(link => link.quoteId === quote.id).length;
      FEM.ensure(quote.deletedAt ? links === 0 : links > 0 && links <= 100, '備份估價單關聯數量有誤。');
    }
    for (const photo of data.Photos) {
      FEM.ensure(photo.driveId === '' && /^[a-f0-9]{64}$/.test(photo.sha256) && /\.jpg$/.test(photo.name) &&
        (photo.groupId ? photo.equipmentId === '' && maps.Groups.has(photo.groupId) : maps.Equipment.has(photo.equipmentId)), '備份照片資料有誤。');
      FEM.integer(photo.size, '照片大小', 4, FEM.photoLimit);
    }
    // 推薦順序只能列出所屬的品項或選項。
    for (const group of data.Groups) {
      const list = FEM.rankingOf(group);
      FEM.ensure(new Set(list).size === list.length && list.every(id => FEM.groupsOf(maps.Equipment.get(id)).includes(group.id)), '備份器材的推薦順序有誤。');
    }
    for (const part of data.KitParts) {
      const list = FEM.rankingOf(part);
      FEM.ensure(new Set(list).size === list.length && list.every(id => maps.KitOptions.get(id)?.partId === part.id), '備份組合的推薦順序有誤。');
    }
    for (const link of data.QuoteEquipment) {
      const quote = maps.Quotes.get(link.quoteId);
      FEM.ensure(quote && !quote.deletedAt && maps.Equipment.has(link.equipmentId), '備份估價單關聯有誤。');
    }
    for (const plan of data.Plans) {
      FEM.year(plan.year);
      FEM.ensure(['DRAFT', 'CONFIRMED'].includes(plan.status) && plan.version >= 1 && (plan.status === 'DRAFT' || FEM.planTotal(data, plan.id) <= plan.budget) &&
        (plan.status === 'DRAFT' || data.PlanItems.some(item => item.planId === plan.id)), '備份採購案狀態或預算有誤。');
    }
    for (const item of data.PlanItems) {
      FEM.integer(item.quantity, '採購數量', 1, 100000);
      FEM.ensure(['', 'AUTO', 'MANUAL'].includes(item.spareMode), '備份備品計算方式有誤。');
      if (item.spare !== '') FEM.integer(item.spare, '其中備品數量', 0, item.quantity);
      FEM.ensure(maps.Plans.has(item.planId) && maps.Groups.has(item.groupId) && FEM.groupsOf(maps.Equipment.get(item.equipmentId)).includes(item.groupId), '備份選品關聯有誤。');
      const shares = Object.entries(FEM.distributionOf(item.distribution));
      FEM.ensure(!item.distribution || (shares.length && shares.every(([unitId, count]) => maps.Units.has(unitId) && Number.isSafeInteger(count) && count > 0) &&
        shares.reduce((sum, [, count]) => sum + count, 0) <= item.quantity - (item.spare || 0)), '備份配發分配有誤。');
    }
    for (const allocation of data.Allocations) {
      const item = maps.PlanItems.get(allocation.planItemId);
      FEM.date(allocation.date);
      FEM.integer(allocation.quantity, '配發數量', 1, 100000);
      FEM.ensure(FEM.allocationKinds.includes(allocation.kind) && item && maps.Plans.get(item.planId).status === 'CONFIRMED' &&
        (allocation.kind === 'STORE' ? allocation.unitId === '' : maps.Units.has(allocation.unitId)), '備份配發關聯有誤。');
    }
    for (const allocation of data.Allocations) FEM.ensure(['', 'M'].includes(allocation.stockKey) || /^[1-9]\d{0,5}$/.test(allocation.stockKey), '備份配發的最新數量紀錄有誤。');
    // 最新數量、調查與回覆的關聯。
    unique(data.Stocks, entry => JSON.stringify([entry.unitId, entry.groupId, entry.length, entry.size, entry.color, entry.scope]));
    for (const stock of data.Stocks) {
      FEM.integer(stock.quantity, '最新數量', 0, 100000);
      const group = maps.Groups.get(stock.groupId);
      FEM.ensure(maps.Units.has(stock.unitId) && group && FEM.stockSources.includes(stock.source) &&
        FEM.scopesOf(group).includes(stock.scope) && (!stock.scope || (!stock.length && !stock.size && !stock.color)), '備份最新數量關聯有誤。');
    }
    const surveyIds = new Set(data.Surveys.map(entry => entry.id));
    for (const survey of data.Surveys) {
      const units = String(survey.unitIds).split('、');
      FEM.ensure(['OPEN', 'CLOSED'].includes(survey.status) && units.every(id => maps.Units.has(id)) &&
        String(survey.kits).split('、').filter(Boolean).every(id => maps.Kits.has(id)) && String(survey.groups).split('、').filter(Boolean).every(id => maps.Groups.has(id)) &&
        (survey.creatorUnitId === '' || maps.Units.has(survey.creatorUnitId)) && (survey.dueDate === '' || FEM.date(survey.dueDate)), '備份調查資料有誤。');
    }
    unique(data.SurveyReplies, entry => JSON.stringify([entry.surveyId, entry.unitId]));
    for (const reply of data.SurveyReplies) FEM.ensure(surveyIds.has(reply.surveyId) && maps.Units.has(reply.unitId), '備份調查回覆關聯有誤。');
    // 一般配發不超過非備品數量，備品不超過備品數，局倉庫調撥不超過存入量。
    for (const item of data.PlanItems) {
      const totals = FEM.allocationTotals(data, item.id);
      const spare = item.spare || 0;
      FEM.ensure(totals.regular <= item.quantity - spare && totals.spare <= spare && totals.transfer <= totals.store, '備份的配發量超過採購量或備品數。');
    }
  }

  function restoreBackup(runtime, before, context, input) {
    const fresh = Object.keys(FEM.schema).every(table => table === 'Users' ? before.Users.length === 1 : before[table].length === 0);
    FEM.ensure(fresh, '請將備份還原至同環境類型的全新空白專案。');
    FEM.ensure(typeof input.content === 'string' && input.content.length <= FEM.backupLimit &&
      runtime.byteLength(input.content) <= FEM.backupLimit, '備份 JSON 超過 10 MiB 或格式有誤。');
    let bundle;
    try { bundle = JSON.parse(input.content); } catch { FEM.ensure(false, '無法解析備份 JSON。'); }
    FEM.ensure(bundle && bundle.version === backupVersion && bundle.environment === runtime.environment, '備份版本或環境類型不符。');
    upgradeTables(bundle.data);
    validateTables(bundle.data);
    const available = bundle.data.Quotes.filter(quote => !quote.deletedAt);
    FEM.ensure(bundle.files && Object.keys(bundle.files).length === available.length, '備份附件數量有誤。');
    const contents = available.map(quote => {
      FEM.ensure(Object.prototype.hasOwnProperty.call(bundle.files, quote.id), '備份缺少估價單附件。');
      const content = pdf(runtime, bundle.files[quote.id]);
      FEM.ensure(content.bytes.length === quote.size && content.sha256 === quote.sha256, '備份估價單檔案驗證失敗。');
      return { quote, bytes: content.bytes };
    });
    // 舊備份沒有照片時可省略 photos。
    const photoFiles = bundle.photos ?? {};
    FEM.ensure(photoFiles && typeof photoFiles === 'object' && Object.keys(photoFiles).length === bundle.data.Photos.length, '備份照片數量有誤。');
    const pictures = bundle.data.Photos.map(photo => {
      FEM.ensure(Object.prototype.hasOwnProperty.call(photoFiles, photo.id), '備份缺少照片檔案。');
      const content = jpeg(runtime, photoFiles[photo.id]);
      FEM.ensure(content.bytes.length === photo.size && content.sha256 === photo.sha256, '備份照片檔案驗證失敗。');
      return { photo, bytes: content.bytes };
    });
    const data = bundle.data;
    const users = data.Users.filter(entry => entry.email !== context.user.email).map(user => ({ ...user, authEpoch: context.id() }));
    const originalOwner = data.Users.find(user => user.email === context.user.email);
    data.Users = [...users, { ...context.user, accountUnitId: FEM.membershipUnit(originalOwner) || FEM.membershipUnit(context.user),
      accountId: originalOwner?.accountId || context.user.accountId || context.id() }];
    FEM.audit(data, context, 'RESTORE_BACKUP', runtime.environment);
    const created = [];
    try {
      for (const { quote, bytes } of contents) {
        quote.driveId = runtime.create(quote.name, bytes);
        created.push(quote.driveId);
      }
      for (const { photo, bytes } of pictures) {
        photo.driveId = runtime.create(photo.name, bytes, 'image/jpeg');
        created.push(photo.driveId);
      }
      runtime.write(before, data);
    } catch (error) {
      cleanUnlinked(runtime, created);
      throw error;
    }
    return { attachments: created.length };
  }

  function structuredCopy(data) {
    return JSON.parse(JSON.stringify(data));
  }
  // 異動時只複製用到的資料表：多數操作只讀寫幾張表，不必每次複製整份資料（數萬列）。
  // settle 回傳一般物件：用到的表為複本，沒用到的表沿用讀取時的同一個陣列，寫入時據此略過未變動的表。
  function copyOnRead(before) {
    const copies = {};
    const own = name => typeof name === 'string' && Object.prototype.hasOwnProperty.call(before, name);
    const data = new Proxy(copies, {
      get(target, name) {
        if (!(name in target) && own(name)) target[name] = structuredCopy(before[name]);
        return target[name];
      },
      has: (target, name) => name in target || own(name),
      ownKeys: target => [...new Set([...Reflect.ownKeys(before), ...Reflect.ownKeys(target)])],
      getOwnPropertyDescriptor(target, name) {
        if (!(name in target) && !own(name)) return undefined;
        return { value: data[name], writable: true, enumerable: true, configurable: true };
      }
    });
    const settle = value => value === data ? { ...before, ...copies } : value;
    return { data, settle };
  }

  // reply 由呼叫端提供時，異動成功後一併放入更新後的畫面資料，前端不必再讀一次整份試算表。
  function dispatch(runtime, identity, action, input = {}, reply = {}) {
    FEM.ensure(Object.prototype.hasOwnProperty.call(actions, action), '查無此操作。');
    FEM.ensure(input && typeof input === 'object' && !Array.isArray(input), '請求格式有誤。');
    // viewAs：管理員切換的角色視角，不屬於各操作的輸入內容。
    const { viewAs, ...payload } = input;
    input = payload;
    // 只讀取的操作不必等候指令碼鎖：Sheets 的批次讀取與批次寫入都是整批生效，讀到的是寫入前或寫入後的完整資料。
    // 多人同時開啟畫面時不再排隊，也不會因等候逾時而出現「系統忙碌中」。
    const guarded = readOnly.has(action) ? task => task() : runtime.lock;
    return guarded(() => {
      // 完整備份與還原讀整張稽核紀錄，其他操作只讀最近一段。
      const before = runtime.read(action === 'exportBackup' || action === 'restoreBackup' ? { full: true } : undefined);
      const user = FEM.authorize(before, identity, actions[action], viewAs);
      const context = { user, now: runtime.now(), id: runtime.id };
      if (action === 'dashboard') return dashboard(before, user, runtime.environment);
      if (action === 'exportPlan') return FEM.exportPlan(before, input.planId);
      if (action === 'exportBackup') return exportBackup(runtime, before, context);
      if (action === 'restoreBackup') return restoreBackup(runtime, before, context, input);
      if (action === 'downloadQuote') {
        const quote = FEM.row(before.Quotes, input.quoteId, '估價單');
        FEM.ensure(!quote.deletedAt, '這張估價單已刪除。');
        const bytes = runtime.bytes(quote.driveId);
        FEM.ensure(bytes.length === quote.size && runtime.hash(bytes) === quote.sha256, '估價單內容不符，請檢查 Drive 附件。');
        return { name: quote.name, base64: runtime.encode(bytes) };
      }
      if (action === 'viewPhoto') {
        const ids = input.photoIds;
        FEM.ensure(Array.isArray(ids) && ids.length >= 1 && ids.length <= FEM.photoMax, '照片清單有誤。');
        return ids.map(id => {
          const photo = FEM.row(before.Photos, id, '照片');
          return { id: photo.id, name: photo.name, base64: runtime.encode(photoBytes(runtime, photo)) };
        });
      }
      const { data, settle } = copyOnRead(before);
      const result = change({ ...runtime, write: (base, after) => runtime.write(base, settle(after)) }, before, data, context, action, input);
      const after = settle(data);
      try {
        reply.board = dashboard(after, FEM.authorize(after, identity, readRoles, viewAs), runtime.environment);
      } catch (error) {
        // 例如管理員停用自己的帳號：異動已完成，畫面資料改由前端重新讀取並顯示權限訊息。
        if (error.name !== 'BusinessError') throw error;
      }
      return result;
    });
  }

  function change(runtime, before, data, context, action, input) {
    if (action === 'uploadQuote') return uploadQuote(runtime, before, data, context, input);
    if (action === 'uploadPhoto') return uploadPhoto(runtime, before, data, context, input);
    if (action === 'deletePhoto') return deletePhoto(runtime, before, data, context, input);
    if (Object.prototype.hasOwnProperty.call(writers, action)) {
      const result = writers[action](data, context, input);
      // 刪除器材或品項時，一併移除其照片，寫入後再把檔案移到垃圾桶。
      const orphans = data.Photos.filter(photo => photo.groupId ? !data.Groups.some(group => group.id === photo.groupId) : !data.Equipment.some(item => item.id === photo.equipmentId));
      data.Photos = data.Photos.filter(photo => !orphans.includes(photo));
      if (['selectItem', 'editPlanItems', 'savePlanKit', 'savePlanKits', 'importPlanKits', 'savePlanDistribution', 'reopenPlan'].includes(action)) {
        const planId = input.planId || data.PlanItems.find(item => item.id === input.planItemId)?.planId;
        if (data.Plans.some(plan => plan.id === planId && plan.status === 'DRAFT')) FEM.syncPlanSpares(data, planId);
      }
      runtime.write(before, data);
      trashFiles(runtime, orphans.map(photo => photo.driveId));
      return result;
    }
    const quote = FEM.row(data.Quotes, input.quoteId, '估價單');
    if (action === 'deleteQuote') return deleteQuote(runtime, before, data, context, quote);
    FEM.ensure(!quote.deletedAt, '這張估價單已刪除。');
    FEM.quoteLinks(data, quote.id, input.equipmentIds, input.prices, context);
    FEM.audit(data, context, 'LINK_QUOTE', quote.id);
    runtime.write(before, data);
    return { id: quote.id };
  }

  // 自行申請帳號只會加入清冊中的單位。
  function signupUnits(runtime) {
    const data = runtime.read();
    return data.Units.filter(unit => unit.active).map(({ id, name, parentId }) => ({ id, name, parentId }));
  }
  function signupCheck(runtime, input) {
    return FEM.signupCheck(runtime.read(), input || {});
  }
  function register(runtime, input) {
    return runtime.lock(() => {
      const before = runtime.read();
      const data = structuredCopy(before);
      const result = FEM.signup(data, { user: { email: FEM.email(input?.email), role: 'SIGNUP' }, now: runtime.now(), id: runtime.id }, input || {});
      runtime.write(before, data);
      return result;
    });
  }
  // 待審核的申請通知：回傳啟用中管理員的信箱，由寄信程式通知。
  function adminEmails(runtime) {
    return runtime.read().Users.filter(user => user.role === 'ADMIN' && user.active).map(user => user.email);
  }
  // 傳輸格式：畫面資料（board）每一項附上內容摘要，前端已有相同摘要的項目不再傳送；
  // 同欄位的物件陣列改以欄名＋值陣列傳送，省去重複的欄名。前端的 unpackBoard 還原。
  function packRows(list) {
    if (!Array.isArray(list) || list.length < 2 || !list.every(entry => entry && typeof entry === 'object' && !Array.isArray(entry))) return list;
    const columns = Object.keys(list[0]);
    const same = list.every(entry => {
      const keys = Object.keys(entry);
      return keys.length === columns.length && keys.every((key, index) => key === columns[index] && entry[key] !== undefined);
    });
    return same ? { $columns: columns, $rows: list.map(entry => columns.map(key => entry[key])) } : list;
  }
  function transport(result, action, known, digest) {
    const reply = { ...result };
    const board = action === 'dashboard' && reply.ok ? reply.value : reply.board;
    if (!board || typeof board !== 'object') return JSON.stringify(reply);
    if (action === 'dashboard' && reply.ok) {
      delete reply.value;
      reply.boardValue = true;
    }
    const have = known && typeof known === 'object' ? known : {};
    const parts = {};
    const hashes = {};
    for (const [key, value] of Object.entries(board)) {
      const content = JSON.stringify(value === undefined ? null : value);
      hashes[key] = digest(content);
      if (have[key] !== hashes[key]) parts[key] = packRows(value);
    }
    reply.board = { hashes, parts };
    return JSON.stringify(reply);
  }
  return { dispatch, signupUnits, signupCheck, register, adminEmails, transport };
}
