function doGet(e) {
  const page = HtmlService.createTemplateFromFile('Index');
  page.styles = HtmlService.createHtmlOutputFromFile('Styles').getContent();
  // 地圖底圖資料（MapData）放在主程式之前，供戰力地圖使用。
  const signup = e?.parameter?.signup !== undefined ? '<script>window.FEM_SIGNUP = true;</script>' : '';
  const mailMode = typeof mailLogin_ !== 'undefined';
  const code = mailMode && /^[a-f0-9]{12}$/.test(e?.parameter?.qr || '') ? e.parameter.qr : '';
  const qr = mailMode ? HtmlService.createHtmlOutputFromFile('QrCode').getContent() : '';
  const pairing = code ? '<script>window.FEM_QR_CODE = ' + JSON.stringify(code) + ';</script>' : '';
  page.client = signup + pairing + qr + HtmlService.createHtmlOutputFromFile('MapData').getContent() + HtmlService.createHtmlOutputFromFile('Client').getContent();
  return page.evaluate().setTitle('消防局器材需求管理系統')
    .setFaviconUrl('https://wangweijyun.github.io/hlcfd_equipments/favicon.png')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function api(action, input, sessionToken) {
  try {
    let identity;
    const mailMode = typeof mailLogin_ !== 'undefined';
    if (mailMode) {
      const config = config_(true);
      if (action === 'loginSend') return { ok: true, value: mailLoginSend_(config, input) };
      if (action === 'loginVerify') return { ok: true, value: mailLoginVerify_(config, input) };
      if (action === 'qrStart') return { ok: true, value: qrStart_(input) };
      if (action === 'qrRedeem' || action === 'qrCancel') return { ok: true, value: qrRedeem_(config, input, action === 'qrCancel') };
      if (action === 'signupUnits') return { ok: true, value: mailSignupUnits_(config) };
      if (action === 'signupSend') return { ok: true, value: mailSignupSend_(config, input) };
      if (action === 'signupVerify') return { ok: true, value: mailSignupVerify_(input) };
      if (action === 'signupRegister') return { ok: true, value: mailSignupRegister_(config, input) };
      identity = mailSession_(sessionToken);
      if (!identity) return { ok: false, login: true, error: '請使用登記信箱的驗證碼登入。' };
      if (action === 'qrInspect') return { ok: true, value: qrInspect_(config, input, identity) };
      if (action === 'qrDecide') return { ok: true, value: qrDecide_(config, input, sessionToken) };
      if (action === 'emailChangeSend' || action === 'emailChangeVerify') {
        return { ok: true, value: mailEmailChange_(config, identity, input, action === 'emailChangeVerify') };
      }
      if (action === 'logout') {
        mailLogout_(sessionToken);
        return { ok: true, value: true };
      }
    } else {
      identity = Session.getActiveUser().getEmail();
    }
    FEM.ensure(identity, '無法辨識登入身分，請使用已授權的 Google 帳號。');
    const reply = {};
    const value = createFEMApp_().dispatch(runtime_(config_(true)), identity, action, input, reply);
    return { ok: true, pilot: mailMode, value, board: reply.board };
  } catch (error) {
    if (error.name === 'BusinessError') return { ok: false, login: error.login || undefined, error: error.message };
    console.error(error);
    return { ok: false, error: '系統操作失敗，請稍後重試或請管理員查看執行記錄。' };
  }
}

// 網頁以 google.script.run 呼叫：回傳 JSON 字串（比讓 Apps Script 轉換大型物件快），
// 並只傳送前端尚未有的畫面資料項目（known 為前端已有項目的內容摘要）。
function apiText(action, input, sessionToken, known) {
  return transport_(api(action, input, sessionToken), action, known);
}

function transport_(result, action, known) {
  const digest = content => Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, content, Utilities.Charset.UTF_8));
  return createFEMApp_().transport(result, action, known, digest);
}

// 外部網頁入口（例如 GitHub Pages）以 fetch 呼叫，不帶 Google 帳號 Cookie，因此 Chrome 同時登入多個 Google 帳號時也能使用。
// 只在信箱驗證碼登入的部署開放；身分一律以請求內的登入憑證判斷。
function doPost(e) {
  let result;
  if (typeof mailLogin_ === 'undefined') {
    result = { ok: false, error: '此部署不提供外部網頁登入。' };
  } else {
    let body = null;
    try { body = JSON.parse(e?.postData?.contents || ''); } catch (error) { body = null; }
    const valid = body && typeof body === 'object' && !Array.isArray(body) && typeof body.action === 'string' &&
      (body.input === undefined || (body.input && typeof body.input === 'object' && !Array.isArray(body.input)));
    result = valid ? api(body.action, body.input || {}, typeof body.token === 'string' ? body.token : '') : { ok: false, error: '請求格式有誤。' };
    // 送出 known 的新版網頁才使用精簡格式；舊版網頁（例如瀏覽器快取的頁面）仍收到原本的格式。
    if (valid && body.known && typeof body.known === 'object' && !Array.isArray(body.known)) return ContentService.createTextOutput(transport_(result, body.action, body.known)).setMimeType(ContentService.MimeType.JSON);
  }
  return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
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
      keepBook_(config, null);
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

// 工作表清單與格線大小很少變動，存在指令碼快取中，讀寫時各省下一次 Sheets API 呼叫。
// 有人手動刪除工作表或列時快取會過時，Sheets API 拒絕後重新取得再試一次。
const bookKey_ = config => 'fem-book:' + config.binding;

function cachedBook_(config) {
  try {
    const raw = CacheService.getScriptCache().get(bookKey_(config));
    return raw ? JSON.parse(raw) : null;
  } catch (error) {
    return null;
  }
}

function keepBook_(config, sheets) {
  try {
    if (sheets) CacheService.getScriptCache().put(bookKey_(config), JSON.stringify(sheets), 21600);
    else CacheService.getScriptCache().remove(bookKey_(config));
  } catch (error) {
    console.error(error);
  }
}

function freshBook_(config) {
  const sheets = sheetMap_(workbook_(config));
  keepBook_(config, sheets);
  return sheets;
}

function withBook_(config, task) {
  const cached = cachedBook_(config);
  if (cached) {
    try {
      return task(cached);
    } catch (error) {
      if (error.name === 'BusinessError') throw error;
      console.error(error);
    }
  }
  return task(freshBook_(config));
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
    const value = entry[column] ?? '';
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

// 讀取時記下各表在工作表上的位置：offset 為略過的資料列數（稽核紀錄只讀最後一段），used 為實際占用的資料列數，
// gaps 表示中間有空白列，rewrite 表示表頭含停用欄位；後兩者下次寫入該表時整張改寫，讓資料列、欄位與工作表重新對齊。
let sheetRows_ = {};

// 稽核紀錄只會新增，平時只讀最後 auditTail_ 列（畫面只顯示最近 50 筆）；完整備份與還原才讀整張表。
const auditTail_ = 100;
const auditKey_ = config => 'fem-audit-rows:' + config.binding;

function auditRows_(config, value) {
  try {
    const cache = CacheService.getScriptCache();
    if (value === undefined) {
      const raw = cache.get(auditKey_(config));
      return raw ? Number(raw) : null;
    }
    if (value === null) cache.remove(auditKey_(config));
    else cache.put(auditKey_(config), String(value), 21600);
  } catch (error) {
    console.error(error);
  }
  return null;
}

// 依欄名對應：欄位依架構順序排列（後來新增的欄位可缺少），已停用的欄位（FEM.retiredColumns）可夾在其中；
// 架構欄位之後的其他欄位不讀取。
function headerLayout_(name, header, columns) {
  const retired = FEM.retiredColumns[name] || [];
  const positions = [];
  const legacy = {};
  let width = 0;
  for (let cell = 0; cell < header.length; cell++) {
    if (positions.length < columns.length && header[cell] === columns[positions.length]) positions.push(cell);
    else if (retired.includes(header[cell]) && !(header[cell] in legacy)) legacy[header[cell]] = cell;
    else break;
    width = cell + 1;
  }
  const required = columns.length - (FEM.addedColumns[name]?.length || 0);
  FEM.ensure(positions.length >= required && (positions.length === columns.length || header.slice(width).every(cell => cell === '')),
    '資料表欄位不符，請聯絡管理員。');
  return { positions, legacy, width };
}

function tableRows_(name, columns, layout, values) {
  const rows = values.map(entry => entry.slice(0, layout.width)).filter(entry => entry.some(value => value !== ''));
  return { gaps: rows.length !== values.length, rows: rows.map(entry => {
    const item = Object.fromEntries(columns.map((column, index) => [column, layout.positions[index] === undefined ? '' : entry[layout.positions[index]] ?? '']));
    for (const [column, cell] of Object.entries(layout.legacy)) item[column] = entry[cell] ?? '';
    return Object.keys(layout.legacy).length ? FEM.adoptRetired(name, item) : item;
  }) };
}

function read_(config, options = {}) {
  return withBook_(config, existing => {
    sheetRows_ = {};
    // 後來新增的資料表在舊試算表可能尚未建立，視為空表，第一次寫入時再建立。
    const tables = Object.entries(FEM.schema).filter(([name]) => {
      if (options.accountsOnly && name !== 'Users' && name !== 'Units') return false;
      FEM.ensure(existing[name] || FEM.addedTables.includes(name), '資料表欄位不符，請聯絡管理員。');
      return existing[name];
    });
    // 讀整張工作表再依欄名對應，避免舊試算表欄數少於目前架構時超出格線範圍。
    // 環境綁定標記與資料表同一次讀取；稽核紀錄另讀表頭與最後一段。
    const known = options.full || options.accountsOnly ? null : auditRows_(config);
    const auditOffset = known === null ? 0 : Math.max(0, known - auditTail_);
    const rangeOf = name => name === 'Audit' && auditOffset ? ["'Audit'!1:1", "'Audit'!A" + (auditOffset + 2) + ':E'] : ["'" + name + "'"];
    const ranges = ["'_FEM'!A1:B1", ...tables.flatMap(([name]) => rangeOf(name))];
    const response = Sheets.Spreadsheets.Values.batchGet(config.spreadsheet, { ranges, valueRenderOption: 'UNFORMATTED_VALUE' });
    const marker = response.valueRanges?.[0]?.values || [];
    FEM.ensure(marker[0]?.[0] === 1 && marker[0]?.[1] === config.binding, '試算表屬於其他環境或資料庫版本不符。');
    const result = Object.fromEntries(Object.keys(FEM.schema).map(name => [name, []]));
    let next = 1;
    for (const [name, columns] of tables) {
      const tail = name === 'Audit' && auditOffset > 0;
      const head = response.valueRanges?.[next++]?.values || [];
      const body = tail ? response.valueRanges?.[next++]?.values || [] : head.slice(1);
      const layout = headerLayout_(name, head[0] || [], columns);
      const { rows, gaps } = tableRows_(name, columns, layout, body);
      const offset = tail ? auditOffset : 0;
      sheetRows_[name] = { offset, used: offset + body.length, gaps, rewrite: Object.keys(layout.legacy).length ? layout.width : 0 };
      result[name] = rows;
    }
    // 稽核紀錄的列數估計過時（例如有人手動刪列）而讀不到資料時，改讀整張表。
    if (auditOffset && !result.Audit.length) {
      auditRows_(config, null);
      return read_(config, { full: true });
    }
    if (sheetRows_.Audit) auditRows_(config, sheetRows_.Audit.used);
    return result;
  });
}

// 只寫入有變動的列：從第一個不同的列寫到最後一個不同的列（列數不變時），或寫到表尾並清除多出的舊列。
// 稽核紀錄等只新增列的表只送出新列，不再每次重寫整張表。
function changedSpan_(before, after, columns, layout) {
  const cells = entry => JSON.stringify(columns.map(column => entry[column] ?? ''));
  const end = Math.max(before.length, after.length, (layout?.used || 0) - (layout?.offset || 0));
  if (layout?.gaps || layout?.rewrite) return { start: 0, end };
  let start = 0;
  while (start < before.length && start < after.length && cells(before[start]) === cells(after[start])) start++;
  if (before.length !== after.length) return { start, end };
  let last = after.length;
  while (last > start && cells(before[last - 1]) === cells(after[last - 1])) last--;
  return { start, end: last };
}

function write_(config, before, data) {
  // 沒用到的表與讀取時是同一個陣列，不必逐表序列化比對。
  const changes = Object.entries(FEM.schema).filter(([name]) => before[name] !== data[name] && JSON.stringify(before[name]) !== JSON.stringify(data[name]));
  if (!changes.length) return;
  withBook_(config, cached => {
    const sheets = JSON.parse(JSON.stringify(cached));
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
      const grid = sheet.gridProperties;
      const layout = sheetRows_[name] || { offset: 0, used: 0 };
      const span = changedSpan_(before[name], data[name], columns, layout);
      const rowCount = layout.offset + span.end + 1;
      // 表頭含停用欄位時，連同停用欄位的位置一起改寫（多出的欄清空）。
      const width = Math.max(columns.length, layout.rewrite || 0);
      if (rowCount > grid.rowCount) {
        requests.push({ appendDimension: { sheetId: sheet.sheetId, dimension: 'ROWS', length: rowCount - grid.rowCount } });
        grid.rowCount = rowCount;
      }
      if (columns.length > grid.columnCount) {
        requests.push({ appendDimension: { sheetId: sheet.sheetId, dimension: 'COLUMNS', length: columns.length - grid.columnCount } });
        grid.columnCount = columns.length;
      }
      // 舊試算表可能缺少新增欄位的欄名，寫入資料時一併補齊。
      requests.push({ updateCells: { range: { sheetId: sheet.sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: width },
        rows: values_([Object.fromEntries(columns.map(column => [column, column]))], columns), fields: 'userEnteredValue' } });
      if (span.end > span.start) requests.push({ updateCells: {
        range: { sheetId: sheet.sheetId, startRowIndex: layout.offset + span.start + 1, endRowIndex: rowCount, startColumnIndex: 0, endColumnIndex: width },
        rows: values_(data[name].slice(span.start, span.end), columns),
        fields: 'userEnteredValue'
      } });
    }
    // batchUpdate 全部成功或全部不套用，快取過時被拒絕後可安全重試。
    Sheets.Spreadsheets.batchUpdate({ requests }, config.spreadsheet);
    for (const [name] of changes) {
      const offset = sheetRows_[name]?.offset || 0;
      sheetRows_[name] = { offset, used: offset + data[name].length, gaps: false, rewrite: 0 };
    }
    if (changes.some(([name]) => name === 'Audit')) auditRows_(config, sheetRows_.Audit.used);
    keepBook_(config, sheets);
  });
}

function managedFile_(config, id) {
  const file = DriveApp.getFileById(id);
  if (file.isTrashed()) return file;
  const parents = file.getParents();
  while (parents.hasNext()) if (parents.next().getId() === config.folder) return file;
  FEM.ensure(false, '附件不在此環境的附件資料夾。');
}

function runtime_(config) {
  return {
    environment: config.environment,
    lock: lock_,
    read: options => read_(config, options),
    write: (before, data) => write_(config, before, data),
    now: () => new Date().toISOString(),
    id: () => Utilities.getUuid(),
    encode: bytes => Utilities.base64Encode(bytes),
    decode: value => Utilities.base64Decode(value),
    byteLength: content => Utilities.newBlob(content).getBytes().length,
    hash: bytes => Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytes)
      .map(value => (value & 255).toString(16).padStart(2, '0')).join(''),
    create: (name, bytes, mime = 'application/pdf') => DriveApp.getFolderById(config.folder).createFile(Utilities.newBlob(bytes, mime, name)).getId(),
    bytes: id => {
      const file = managedFile_(config, id);
      FEM.ensure(!file.isTrashed(), '附件已移至垃圾桶。');
      return file.getBlob().getBytes();
    },
    trash: id => {
      const file = managedFile_(config, id);
      if (!file.isTrashed()) file.setTrashed(true);
    },
    log: error => console.error(error)
  };
}
