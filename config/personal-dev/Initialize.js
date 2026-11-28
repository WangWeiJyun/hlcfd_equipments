// 個人專案建立時，會在此檔案前方寫入 personalDev 的本機綁定資訊，environment 為 DEV 或 PROD。
function initializePersonalDev() {
  const environment = personalDev.environment || 'DEV';
  const actor = FEM.email(Session.getActiveUser().getEmail());
  FEM.ensure(actor === personalDev.owner && actor === FEM.email(Session.getEffectiveUser().getEmail()),
    '請以建立這個專案時選定的帳號執行。');
  FEM.ensure(ScriptApp.getScriptId() === personalDev.scriptId, '目前專案與個人 DEV 設定不符。');
  lock_(() => {
    const store = PropertiesService.getScriptProperties();
    const props = store.getProperties();
    if (props.ENVIRONMENT || props.FEM_BINDING || props.SPREADSHEET_ID || props.ATTACHMENT_FOLDER_ID || props.BOOTSTRAP_ADMIN_EMAIL) {
      FEM.ensure(props.ENVIRONMENT === environment && props.SPREADSHEET_ID === personalDev.sheetId &&
        props.BOOTSTRAP_ADMIN_EMAIL === actor && props.ATTACHMENT_FOLDER_ID, '既有的資源綁定與個人專案設定不符。');
      return;
    }
    const root = DriveApp.getRootFolder();
    const folderName = 'FireEquipmentManagement ' + environment + ' 估價單 ' + personalDev.scriptId;
    const matches = root.getFoldersByName(folderName);
    const folder = matches.hasNext() ? matches.next() : root.createFolder(folderName);
    FEM.ensure(!matches.hasNext(), '雲端硬碟有多個同名附件資料夾，請先確認資源。');
    Sheets.Spreadsheets.batchUpdate({ requests: [{ updateSpreadsheetProperties: {
      properties: { timeZone: 'Asia/Taipei' }, fields: 'timeZone'
    } }] }, personalDev.sheetId);
    store.setProperties({ ENVIRONMENT: environment, BOOTSTRAP_ADMIN_EMAIL: actor, SPREADSHEET_ID: personalDev.sheetId,
      ATTACHMENT_FOLDER_ID: folder.getId(), SEED_DEMO: environment === 'DEV' ? 'true' : 'false' });
  });
  const message = initializeEnvironment();
  console.log(message);
  return message;
}
