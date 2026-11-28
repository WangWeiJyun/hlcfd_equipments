function doGet() {
  const page = HtmlService.createTemplateFromFile('Index');
  page.styles = HtmlService.createHtmlOutputFromFile('Styles').getContent();
  page.client = HtmlService.createHtmlOutputFromFile('Client').getContent();
  return page.evaluate().setTitle('消防局器材需求管理系統').addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function api(action, input, sessionToken) {
  try {
    let identity;
    const mailMode = typeof mailLogin_ !== 'undefined';
    if (mailMode) {
      const config = config_(true);
      if (action === 'loginSend') return { ok: true, value: mailLoginSend_(config, input) };
      if (action === 'loginVerify') return { ok: true, value: mailLoginVerify_(config, input) };
      identity = mailSession_(sessionToken);
      if (!identity) return { ok: false, login: true, error: '請以名單上的信箱登入。' };
      if (action === 'logout') {
        mailLogout_(sessionToken);
        return { ok: true, value: true };
      }
    } else {
      identity = Session.getActiveUser().getEmail();
    }
    FEM.ensure(identity, '無法辨識登入身分，請使用已授權的 Google 帳號。');
    return { ok: true, pilot: mailMode,
      value: createFEMApp_().dispatch(runtime_(config_(true)), identity, action, input) };
  } catch (error) {
    if (error.name === 'BusinessError') return { ok: false, error: error.message };
    console.error(error);
    return { ok: false, error: '系統操作失敗，請稍後重試或請管理員查看執行記錄。' };
  }
}

function initializeEnvironment() {
  FEM.ensure(typeof mailLogin_ === 'undefined', '請由擁有者在私人專案編輯器初始化。');
  const actor = FEM.email(Session.getActiveUser().getEmail());
  FEM.ensure(actor === Session.getEffectiveUser().getEmail().toLowerCase(), '僅執行帳號本人可初始化環境。');
  return lock_(() => {
    const config = config_(false);
    FEM.ensure(actor === config.admin, '請由設定的初始管理員初始化。');
    const properties = PropertiesService.getScriptProperties();
    const book = workbook_(config);
    const sheets = sheetMap_(book);
    if (!sheets._FEM) {
      for (const name of Object.keys(FEM.schema)) FEM.ensure(!sheets[name], '試算表已有保留的工作表名稱，請提供空白試算表。');
      const ranges = Object.keys(sheets).map(name => "'" + name.replace(/'/g, "''") + "'");
      const values = Sheets.Spreadsheets.Values.batchGet(config.spreadsheet, { ranges }).valueRanges || [];
      FEM.ensure(values.every(range => !(range.values || []).length), '請提供空白試算表。');
      bindFolder_(config, true);
      createTables_(config, sheets);
    } else {
      checkBookBinding_(config);
      bindFolder_(config, false);
    }
    properties.setProperty('FEM_BINDING', config.binding);
    return '已完成 ' + config.environment + ' 環境初始化。';
  });
}

function config_(requireBinding) {
  const properties = PropertiesService.getScriptProperties().getProperties();
  const { ENVIRONMENT: environment, SPREADSHEET_ID: spreadsheet, ATTACHMENT_FOLDER_ID: folder } = properties;
  FEM.ensure(['DEV', 'PROD'].includes(environment) && /^[\w-]{15,}$/.test(spreadsheet || '') &&
    /^[\w-]{15,}$/.test(folder || ''), '環境未設定，請由管理員完成初始化。');
  const admin = FEM.email(properties.BOOTSTRAP_ADMIN_EMAIL);
  const seed = properties.SEED_DEMO === 'true';
  FEM.ensure(!seed || environment === 'DEV', '模擬資料僅供開發環境初始化。');
  const binding = JSON.stringify([environment, spreadsheet, folder, ScriptApp.getScriptId()]);
  FEM.ensure(!properties.FEM_BINDING || properties.FEM_BINDING === binding, '環境資源已綁定，請建立獨立專案。');
  FEM.ensure(!requireBinding || properties.FEM_BINDING === binding, '環境尚未初始化。');
  return { environment, spreadsheet, folder, admin, seed, binding };
}

function lock_(run) {
  const lock = LockService.getScriptLock();
  FEM.ensure(lock.tryLock(10000), '系統忙碌中，請稍後重試。');
  try { return run(); } finally { lock.releaseLock(); }
}

function workbook_(config) {
  return Sheets.Spreadsheets.get(config.spreadsheet, { fields: 'sheets(properties(sheetId,title,gridProperties(rowCount,columnCount)))' });
}

function sheetMap_(book) {
  return Object.fromEntries(book.sheets.map(({ properties }) => [properties.title, properties]));
}

function checkBookBinding_(config) {
  const sheet = Sheets.Spreadsheets.Values.get(config.spreadsheet, "'_FEM'!A1:B1", { valueRenderOption: 'UNFORMATTED_VALUE' }).values || [];
  FEM.ensure(sheet[0]?.[0] === 1 && sheet[0]?.[1] === config.binding, '試算表屬於其他環境或資料庫版本不符。');
}

function bindFolder_(config, create) {
  const folder = DriveApp.getFolderById(config.folder);
  const name = '_FEM_BINDING.json';
  const markers = folder.getFilesByName(name);
  if (markers.hasNext()) {
    const marker = markers.next();
    FEM.ensure(!markers.hasNext() && marker.getBlob().getDataAsString() === config.binding, '附件資料夾屬於其他環境。');
    return;
  }
  FEM.ensure(create && !folder.getFiles().hasNext() && !folder.getFolders().hasNext(), '請提供獨立的空白附件資料夾。');
  folder.createFile(name, config.binding, 'application/json');
}

function values_(entries, columns) {
  return entries.map(entry => ({ values: columns.map(column => {
    const value = entry[column];
    if (value === '') return {};
    const type = typeof value;
    const field = type === 'boolean' ? 'boolValue' : type === 'number' ? 'numberValue' : 'stringValue';
    return { userEnteredValue: { [field]: value } };
  }) }));
}

function createTables_(config, sheets) {
  const data = FEM.empty();
  data.Users.push({ email: config.admin, role: 'ADMIN', unitId: '', active: true });
  if (config.seed) FEM.seed(data, new Date().toISOString(), () => Utilities.getUuid());
  const requests = [];
  const used = new Set(Object.values(sheets).map(sheet => sheet.sheetId));
  let nextId = 1000;
  for (const [name, columns] of [['_FEM', ['version', 'binding']], ...Object.entries(FEM.schema)]) {
    while (used.has(nextId)) nextId++;
    const sheetId = nextId++;
    const gridProperties = { rowCount: 100, columnCount: columns.length, frozenRowCount: name === '_FEM' ? 0 : 1 };
    const header = Object.fromEntries(columns.map(column => [column, column]));
    const entries = name === '_FEM' ? [{ version: 1, binding: config.binding }] : [header, ...data[name]];
    requests.push({ addSheet: { properties: { sheetId, title: name, gridProperties, hidden: name === '_FEM' } } });
    requests.push({ updateCells: { start: { sheetId, rowIndex: 0, columnIndex: 0 }, rows: values_(entries, columns), fields: 'userEnteredValue' } });
  }
  Sheets.Spreadsheets.batchUpdate({ requests }, config.spreadsheet);
}

function read_(config) {
  checkBookBinding_(config);
  // 後來新增的資料表在舊試算表可能尚未建立，視為空表，第一次寫入時再建立。
  const existing = sheetMap_(workbook_(config));
  const tables = Object.entries(FEM.schema).filter(([name]) => {
    FEM.ensure(existing[name] || FEM.addedTables.includes(name), '資料表欄位不符，請聯絡管理員。');
    return existing[name];
  });
  // 讀整張工作表再截取已知欄位，避免舊試算表欄數少於目前架構時超出格線範圍。
  const ranges = tables.map(([name]) => "'" + name + "'");
  const response = Sheets.Spreadsheets.Values.batchGet(config.spreadsheet, { ranges, valueRenderOption: 'UNFORMATTED_VALUE' });
  const result = Object.fromEntries(Object.keys(FEM.schema).map(name => [name, []]));
  return Object.assign(result, Object.fromEntries(tables.map(([name, columns], index) => {
    const values = response.valueRanges?.[index]?.values || [];
    const header = (values[0] || []).slice(0, columns.length);
    const required = columns.length - (FEM.addedColumns[name]?.length || 0);
    FEM.ensure(header.length >= required && header.length <= columns.length && header.every((column, cell) => column === columns[cell]),
      '資料表欄位不符，請聯絡管理員。');
    const rows = values.slice(1).map(entry => entry.slice(0, columns.length)).filter(entry => entry.some(value => value !== ''));
    return [name, rows.map(entry => Object.fromEntries(columns.map((column, cell) => [column, entry[cell] ?? ''])))];
  })));
}

function write_(config, before, data) {
  const changes = Object.entries(FEM.schema).filter(([name]) => JSON.stringify(before[name]) !== JSON.stringify(data[name]));
  if (!changes.length) return;
  const sheets = sheetMap_(workbook_(config));
  const requests = [];
  const used = new Set(Object.values(sheets).map(sheet => sheet.sheetId));
  let nextId = 1000;
  for (const [name, columns] of changes) {
    if (!sheets[name]) {
      while (used.has(nextId)) nextId++;
      used.add(nextId);
      const gridProperties = { rowCount: Math.max(100, data[name].length + 1), columnCount: columns.length, frozenRowCount: 1 };
      sheets[name] = { sheetId: nextId, title: name, gridProperties };
      requests.push({ addSheet: { properties: sheets[name] } });
    }
    const sheet = sheets[name];
    const rowCount = Math.max(before[name].length, data[name].length) + 1;
    if (rowCount > sheet.gridProperties.rowCount) {
      requests.push({ appendDimension: { sheetId: sheet.sheetId, dimension: 'ROWS', length: rowCount - sheet.gridProperties.rowCount } });
    }
    if (columns.length > sheet.gridProperties.columnCount) {
      requests.push({ appendDimension: { sheetId: sheet.sheetId, dimension: 'COLUMNS', length: columns.length - sheet.gridProperties.columnCount } });
    }
    // 舊試算表可能缺少新增欄位的欄名，寫入資料時一併補齊。
    requests.push({ updateCells: { start: { sheetId: sheet.sheetId, rowIndex: 0, columnIndex: 0 },
      rows: values_([Object.fromEntries(columns.map(column => [column, column]))], columns), fields: 'userEnteredValue' } });
    requests.push({ updateCells: {
      range: { sheetId: sheet.sheetId, startRowIndex: 1, endRowIndex: rowCount, startColumnIndex: 0, endColumnIndex: columns.length },
      rows: values_(data[name], columns),
      fields: 'userEnteredValue'
    } });
  }
  Sheets.Spreadsheets.batchUpdate({ requests }, config.spreadsheet);
}

function managedFile_(config, id) {
  const file = DriveApp.getFileById(id);
  if (file.isTrashed()) return file;
  const parents = file.getParents();
  while (parents.hasNext()) if (parents.next().getId() === config.folder) return file;
  FEM.ensure(false, '估價單不在此環境的附件資料夾。');
}

function runtime_(config) {
  return {
    environment: config.environment,
    lock: lock_,
    read: () => read_(config),
    write: (before, data) => write_(config, before, data),
    now: () => new Date().toISOString(),
    id: () => Utilities.getUuid(),
    encode: bytes => Utilities.base64Encode(bytes),
    decode: value => Utilities.base64Decode(value),
    byteLength: content => Utilities.newBlob(content).getBytes().length,
    hash: bytes => Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytes)
      .map(value => (value & 255).toString(16).padStart(2, '0')).join(''),
    create: (name, bytes) => DriveApp.getFolderById(config.folder).createFile(Utilities.newBlob(bytes, 'application/pdf', name)).getId(),
    bytes: id => {
      const file = managedFile_(config, id);
      FEM.ensure(!file.isTrashed(), '估價單附件已移至垃圾桶。');
      return file.getBlob().getBytes();
    },
    trash: id => {
      const file = managedFile_(config, id);
      if (!file.isTrashed()) file.setTrashed(true);
    },
    log: error => console.error(error)
  };
}
