// 名單成員以信箱驗證碼登入。網頁部署允許匿名開啟並以擁有者身分執行，因此不依賴瀏覽器的 Google 登入狀態，
// 手機同時登入多個 Google 帳號或瀏覽器阻擋跨網站資料時也能使用。每次業務操作仍依名單核對角色與單位。
const mailLogin_ = { codeSeconds: 600, resendSeconds: 60, attempts: 5, sessionDays: 30 };

function loginDigest_(value) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, value)
    .map(byte => (byte & 255).toString(16).padStart(2, '0')).join('');
}

function loginCode_() {
  const random = parseInt(Utilities.getUuid().replace(/-/g, '').slice(0, 12), 16);
  return String(random % 1000000).padStart(6, '0');
}

// 不論信箱是否在名單上都回應相同結果，避免由畫面推知名單。
function mailLoginSend_(config, input) {
  const email = FEM.email(input?.email);
  return lock_(() => {
    const cache = CacheService.getScriptCache();
    FEM.ensure(!cache.get('login-wait:' + email), '驗證碼已寄出，請稍候 1 分鐘再重新寄送。');
    cache.put('login-wait:' + email, '1', mailLogin_.resendSeconds);
    const user = read_(config).Users.find(entry => entry.email === email && entry.active);
    if (user) {
      FEM.ensure(MailApp.getRemainingDailyQuota() > 0, '今日寄信額度已用完，請明天再試或聯絡管理員。');
      const code = loginCode_();
      const expires = Date.now() + mailLogin_.codeSeconds * 1000;
      cache.put('login-code:' + email, JSON.stringify({ hash: loginDigest_(code), tries: 0, expires }), mailLogin_.codeSeconds);
      const title = config.environment === 'PROD' ? '消防器材需求管理系統' : '消防器材需求管理系統（開發版）';
      MailApp.sendEmail({ to: email, name: title, subject: title + '登入驗證碼 ' + code,
        body: '您的登入驗證碼：' + code + '\n\n10 分鐘內有效。若不是您本人操作，請忽略這封信。' });
    }
    return { email };
  });
}

function mailLoginVerify_(config, input) {
  const email = FEM.email(input?.email);
  const code = String(input?.code ?? '').trim();
  return lock_(() => {
    const cache = CacheService.getScriptCache();
    const key = 'login-code:' + email;
    const raw = cache.get(key);
    FEM.ensure(raw, '驗證碼已失效，請重新寄送。');
    const pending = JSON.parse(raw);
    if (!/^\d{6}$/.test(code) || loginDigest_(code) !== pending.hash) {
      pending.tries++;
      const remaining = Math.floor((pending.expires - Date.now()) / 1000);
      if (pending.tries >= mailLogin_.attempts || remaining < 1) {
        cache.remove(key);
        FEM.ensure(false, '驗證碼錯誤次數過多，請重新寄送。');
      }
      cache.put(key, JSON.stringify(pending), remaining);
      FEM.ensure(false, '驗證碼錯誤，請再確認。');
    }
    cache.remove(key);
    FEM.authorize(read_(config), email, FEM.roles);
    return mailNewSession_(email);
  });
}

// 建立登入憑證（驗證碼確認後使用），順便清除過期的憑證。
function mailNewSession_(email) {
  const store = PropertiesService.getScriptProperties();
  const now = Date.now();
  for (const [name, value] of Object.entries(store.getProperties())) {
    if (name.startsWith('session:') && !(JSON.parse(value).expires > now)) store.deleteProperty(name);
  }
  const token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  store.setProperty('session:' + loginDigest_(token), JSON.stringify({ email, expires: now + mailLogin_.sessionDays * 86400000 }));
  return token;
}

// 自行申請帳號：選擇身分別（單位）並填信箱，寄送驗證碼確認信箱屬於本人後建立單位填報人帳號並登入。
function mailSignupUnits_(config) {
  return createFEMApp_().signupUnits(runtime_(config));
}

function mailSignupSend_(config, input) {
  const request = { email: input?.email, unitId: String(input?.unitId || ''), unitName: String(input?.unitName || '') };
  const checked = createFEMApp_().signupCheck(runtime_(config), request);
  return lock_(() => {
    const cache = CacheService.getScriptCache();
    FEM.ensure(!cache.get('signup-wait:' + checked.email), '驗證碼已寄出，請稍候 1 分鐘再重新寄送。');
    cache.put('signup-wait:' + checked.email, '1', mailLogin_.resendSeconds);
    FEM.ensure(MailApp.getRemainingDailyQuota() > 0, '今日寄信額度已用完，請明天再試或聯絡管理員。');
    const code = loginCode_();
    const expires = Date.now() + mailLogin_.codeSeconds * 1000;
    cache.put('signup-code:' + checked.email, JSON.stringify({ hash: loginDigest_(code), tries: 0, expires, unitId: request.unitId, unitName: request.unitName }), mailLogin_.codeSeconds);
    const title = config.environment === 'PROD' ? '消防器材需求管理系統' : '消防器材需求管理系統（開發版）';
    MailApp.sendEmail({ to: checked.email, name: title, subject: title + '申請帳號驗證碼 ' + code,
      body: '您正在申請「' + checked.unitName + '」的帳號，驗證碼：' + code + '\n\n10 分鐘內有效。若不是您本人操作，請忽略這封信。' });
    return { email: checked.email, unitName: checked.unitName };
  });
}

function mailSignupVerify_(config, input) {
  const email = FEM.email(input?.email);
  const code = String(input?.code ?? '').trim();
  const pending = lock_(() => {
    const cache = CacheService.getScriptCache();
    const key = 'signup-code:' + email;
    const raw = cache.get(key);
    FEM.ensure(raw, '驗證碼已失效，請重新寄送。');
    const entry = JSON.parse(raw);
    if (!/^\d{6}$/.test(code) || loginDigest_(code) !== entry.hash) {
      entry.tries++;
      const remaining = Math.floor((entry.expires - Date.now()) / 1000);
      if (entry.tries >= mailLogin_.attempts || remaining < 1) {
        cache.remove(key);
        FEM.ensure(false, '驗證碼錯誤次數過多，請重新寄送。');
      }
      cache.put(key, JSON.stringify(entry), remaining);
      FEM.ensure(false, '驗證碼錯誤，請再確認。');
    }
    cache.remove(key);
    return entry;
  });
  const app = createFEMApp_();
  const result = app.register(runtime_(config), { email, unitId: pending.unitId, unitName: pending.unitName });
  if (!result.pending) return mailNewSession_(email);
  // 需經核准：通知管理員，申請者等核准後再以信箱驗證碼登入。
  const admins = app.adminEmails(runtime_(config));
  if (admins.length && MailApp.getRemainingDailyQuota() > 0) {
    const title = config.environment === 'PROD' ? '消防器材需求管理系統' : '消防器材需求管理系統（開發版）';
    MailApp.sendEmail({ to: admins.join(','), name: title, subject: title + '有新的帳號申請待審核',
      body: email + ' 申請「' + result.unitName + '」的單位填報人帳號。\n\n請登入系統，在「帳號與備份」的待審核帳號按「核准」或「拒絕」。' });
  }
  return { pending: true, unitName: result.unitName };
}

function mailSession_(token) {
  if (typeof token !== 'string' || !/^[0-9a-f]{64}$/.test(token)) return '';
  const store = PropertiesService.getScriptProperties();
  const raw = store.getProperty('session:' + loginDigest_(token));
  if (!raw) return '';
  const { email, expires } = JSON.parse(raw);
  return expires > Date.now() ? email : '';
}

function mailLogout_(token) {
  if (typeof token === 'string' && /^[0-9a-f]{64}$/.test(token)) {
    PropertiesService.getScriptProperties().deleteProperty('session:' + loginDigest_(token));
  }
}
