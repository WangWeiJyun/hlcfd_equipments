// 名單成員以個人登記信箱的驗證碼登入。網頁部署允許匿名開啟並以擁有者身分執行，因此不依賴瀏覽器的 Google 登入狀態，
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

function sendAccountCode_(config, key, address, subject, record = {}) {
  const cache = CacheService.getScriptCache();
  const waitKey = key.replace('-code:', '-wait:');
  FEM.ensure(!cache.get(waitKey), '驗證碼已寄出，請稍候 1 分鐘再重新寄送。');
  cache.put(waitKey, '1', mailLogin_.resendSeconds);
  if (!address) return;
  FEM.ensure(MailApp.getRemainingDailyQuota() > 0, '今日寄信額度已用完，請明天再試或聯絡管理員。');
  const code = loginCode_();
  const expires = Date.now() + mailLogin_.codeSeconds * 1000;
  const title = config.environment === 'PROD' ? '消防器材需求管理系統' : '消防器材需求管理系統（開發版）';
  MailApp.sendEmail({ to: address, name: title, subject: title + subject + ' ' + code,
    body: subject + '：' + code + '\n\n10 分鐘內有效。若不是您本人操作，請忽略這封信。' });
  cache.put(key, JSON.stringify({ ...record, hash: loginDigest_(key + '|' + code), tries: 0, expires }), mailLogin_.codeSeconds);
}

function verifyAccountCode_(key, value) {
  const cache = CacheService.getScriptCache();
  const raw = cache.get(key);
  FEM.ensure(raw, '驗證碼已失效，請重新寄送。');
  const pending = JSON.parse(raw);
  const remaining = Math.floor((pending.expires - Date.now()) / 1000);
  if (remaining < 1) {
    cache.remove(key);
    FEM.ensure(false, '驗證碼已失效，請重新寄送。');
  }
  const code = String(value ?? '').trim();
  if (!/^\d{6}$/.test(code) || loginDigest_(key + '|' + code) !== pending.hash) {
    if (++pending.tries >= mailLogin_.attempts) {
      cache.remove(key);
      FEM.ensure(false, '驗證碼錯誤次數過多，請重新寄送。');
    }
    cache.put(key, JSON.stringify(pending), remaining);
    FEM.ensure(false, '驗證碼錯誤，請再確認。');
  }
  return pending;
}

function mailLoginSend_(config, input) {
  const address = FEM.email(input?.email);
  return lock_(() => {
    const data = read_(config);
    const user = data.Users.find(entry => entry.active && entry.email === address &&
      (!entry.unitId || data.Units.some(unit => unit.id === entry.unitId && unit.active)));
    sendAccountCode_(config, 'login-code:' + address, user?.email, '登入驗證碼',
      { email: user?.email, epoch: user?.authEpoch || '' });
    return true;
  });
}

function mailLoginVerify_(config, input) {
  return lock_(() => {
    const key = 'login-code:' + FEM.email(input?.email);
    const pending = verifyAccountCode_(key, input?.code);
    const runtime = runtime_(config);
    const before = runtime.read();
    const user = FEM.authorize(before, pending, FEM.roles);
    // 舊名單首次驗證登入時配置永久帳號 ID。後續改信箱或調任沿用同一個 ID。
    if (!user.accountId) {
      const data = JSON.parse(JSON.stringify(before));
      data.Users.find(entry => entry.email === user.email).accountId = runtime.id();
      runtime.write(before, data);
    }
    CacheService.getScriptCache().remove(key);
    return mailNewSession_(user.email, pending.epoch);
  });
}

// 掃碼配對只存在目前 Apps Script 專案快取。配對碼可放進網址，換取登入的憑證只傳給發起的分頁。
const qrLogin_ = { seconds: 180, startsPerMinute: 60, expired: '配對已失效，請在電腦重新產生 QR Code。' };
const qrCacheKey_ = code => 'qr-login:' + code;
const qrPairingCode_ = value => String(value || '').replace(/[\s-]/g, '').toLowerCase();
const qrRandomId_ = () => Utilities.getUuid().replace(/-/g, '');

function qrRead_(cache, code) {
  const raw = /^[a-f0-9]{12}$/.test(code) ? cache.get(qrCacheKey_(code)) : null;
  if (!raw) return null;
  const pair = JSON.parse(raw);
  return pair.expires > Date.now() ? pair : null;
}

function qrStart_(input) {
  const entryUrl = input?.direct === true ? ScriptApp.getService().getUrl() || '' : '';
  return lock_(() => {
    const cache = CacheService.getScriptCache();
    const bucket = 'qr-start:' + Math.floor(Date.now() / 60000);
    const starts = Number(cache.get(bucket)) || 0;
    FEM.ensure(starts < qrLogin_.startsPerMinute, '目前同時有較多登入請求，請稍候再產生 QR Code。');
    let code;
    do { code = qrRandomId_().slice(0, 12); } while (cache.get(qrCacheKey_(code)));
    const secret = qrRandomId_() + qrRandomId_();
    cache.put(bucket, String(starts + 1), 60);
    cache.put(qrCacheKey_(code), JSON.stringify({ verifier: loginDigest_(secret), expires: Date.now() + qrLogin_.seconds * 1000,
      status: 'pending' }), qrLogin_.seconds);
    return { code, secret, seconds: qrLogin_.seconds, entryUrl };
  });
}

function qrInspect_(config, input, identity) {
  const code = qrPairingCode_(input?.code);
  const pair = qrRead_(CacheService.getScriptCache(), code);
  FEM.ensure(pair?.status === 'pending', qrLogin_.expired);
  const user = FEM.authorize(read_(config, { accountsOnly: true }), identity, FEM.roles);
  return { code, email: user.email, name: user.fullName || '', role: user.role, environment: config.environment };
}

function qrDecide_(config, input, phoneToken) {
  const code = qrPairingCode_(input?.code);
  FEM.ensure(typeof input?.approve === 'boolean', '請選擇是否核准登入。');
  return lock_(() => {
    const phoneSessionKey = mailSessionKey_(phoneToken);
    const identity = mailSessionAt_(phoneSessionKey);
    FEM.ensure(identity, '手機登入已失效，請重新登入後再核准。');
    FEM.authorize(read_(config, { accountsOnly: true }), identity, FEM.roles);
    const cache = CacheService.getScriptCache();
    const pair = qrRead_(cache, code);
    FEM.ensure(pair?.status === 'pending', qrLogin_.expired);
    const status = input.approve ? 'approved' : 'declined';
    const remaining = Math.ceil((pair.expires - Date.now()) / 1000);
    FEM.ensure(remaining > 0, qrLogin_.expired);
    cache.put(qrCacheKey_(code), JSON.stringify({ ...pair, status, phoneSessionKey: input.approve ? phoneSessionKey : '' }), remaining);
    return { status };
  });
}

function qrRedeem_(config, input, cancel = false) {
  const code = qrPairingCode_(input?.code);
  const secret = input?.secret;
  const cache = CacheService.getScriptCache();
  const verifier = typeof secret === 'string' && /^[a-f0-9]{64}$/.test(secret) ? loginDigest_(secret) : '';
  const ownedPair = () => {
    const pair = qrRead_(cache, code);
    return pair && pair.verifier === verifier ? pair : null;
  };
  const pair = ownedPair();
  if (!pair) return { status: 'expired' };
  if (!cancel && pair.status !== 'approved') return { status: pair.status };
  return lock_(() => {
    const current = ownedPair();
    if (!current) return { status: 'expired' };
    if (cancel) {
      cache.remove(qrCacheKey_(code));
      return { status: 'cancelled' };
    }
    if (current.status !== 'approved') return { status: current.status };
    const identity = mailSessionAt_(current.phoneSessionKey);
    if (!identity) {
      cache.remove(qrCacheKey_(code));
      return { status: 'expired' };
    }
    let user;
    try {
      user = FEM.authorize(read_(config, { accountsOnly: true }), identity, FEM.roles);
    } catch (error) {
      if (error.name !== 'BusinessError') throw error;
      cache.remove(qrCacheKey_(code));
      return { status: 'expired' };
    }
    // 先取走配對再建立登入。重送或兩個分頁同時交換都只會取得一次。
    cache.remove(qrCacheKey_(code));
    if (current.expires <= Date.now() || !mailSessionAt_(current.phoneSessionKey)) return { status: 'expired' };
    return { status: 'complete', token: mailNewSession_(user.email, identity.epoch) };
  });
}

function mailEmailChange_(config, identity, input, verify) {
  return lock_(() => {
    const runtime = runtime_(config);
    const before = runtime.read();
    const data = JSON.parse(JSON.stringify(before));
    const user = FEM.authorize(data, identity, FEM.roles);
    const address = FEM.checkNewEmail(data, user, input?.newEmail);
    const nonce = loginDigest_(user.email + '|' + address + '|' + (user.authEpoch || ''));
    const oldKey = 'email-current-code:' + nonce;
    const newKey = 'email-new-code:' + nonce;
    if (!verify) {
      FEM.ensure(MailApp.getRemainingDailyQuota() >= 2, '今日寄信額度不足，請稍後再試。');
      const cache = CacheService.getScriptCache();
      FEM.ensure(!cache.get('email-change-wait:' + user.email), '驗證碼已寄出，請稍候 1 分鐘再重新寄送。');
      cache.put('email-change-wait:' + user.email, '1', mailLogin_.resendSeconds);
      sendAccountCode_(config, oldKey, user.email, '原信箱變更驗證碼');
      sendAccountCode_(config, newKey, address, '新信箱變更驗證碼');
    } else {
      verifyAccountCode_(oldKey, input?.currentCode);
      verifyAccountCode_(newKey, input?.newCode);
      user.pendingEmail = address;
      FEM.audit(data, { user, id: runtime.id, now: runtime.now() }, 'REQUEST_ACCOUNT_EMAIL', user.email);
      runtime.write(before, data);
      const cache = CacheService.getScriptCache();
      cache.remove(oldKey);
      cache.remove(newKey);
    }
    return true;
  });
}

// 建立登入憑證（驗證碼確認後使用），順便清除過期的憑證。
function mailNewSession_(email, epoch = '') {
  const store = PropertiesService.getScriptProperties();
  const now = Date.now();
  for (const [name, value] of Object.entries(store.getProperties())) {
    if (name.startsWith('session:') && !(JSON.parse(value).expires > now)) store.deleteProperty(name);
  }
  const token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  store.setProperty('session:' + loginDigest_(token), JSON.stringify({ email, epoch, expires: now + mailLogin_.sessionDays * 86400000 }));
  return token;
}

// 驗證信箱後發出一次性申請憑證。建立帳號時從憑證讀取信箱與單位。
function mailSignupUnits_(config) {
  return createFEMApp_().signupUnits(runtime_(config));
}

function mailSignupSend_(config, input) {
  return lock_(() => {
    const checked = createFEMApp_().signupCheck(runtime_(config), input);
    sendAccountCode_(config, 'signup-code:' + checked.email, checked.email, '申請「' + checked.unitName + '」的驗證碼', checked);
    return { email: checked.email, unitName: checked.unitName };
  });
}

function mailSignupVerify_(input) {
  return lock_(() => {
    const cache = CacheService.getScriptCache();
    const key = 'signup-code:' + FEM.email(input?.email);
    const { email, unitId, unitName } = verifyAccountCode_(key, input?.code);
    const ticket = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
    const expires = Date.now() + mailLogin_.codeSeconds * 1000;
    cache.put('signup-ticket:' + loginDigest_(ticket), JSON.stringify({ email, unitId, expires }), mailLogin_.codeSeconds);
    cache.remove(key);
    return { ticket, unitName };
  });
}

function mailSignupRegister_(config, input) {
  const expired = '申請驗證已失效，請重新寄送驗證碼。';
  FEM.ensure(typeof input?.ticket === 'string' && /^[0-9a-f]{64}$/.test(input.ticket), expired);
  const key = 'signup-ticket:' + loginDigest_(input.ticket);
  const cache = CacheService.getScriptCache();
  const raw = cache.get(key);
  FEM.ensure(raw, expired);
  const { email, unitId, expires } = JSON.parse(raw);
  FEM.ensure(expires > Date.now(), expired);
  const app = createFEMApp_();
  // register 會在寫入鎖內再次檢查信箱與單位，同一個信箱只能完成一次申請。
  const result = app.register(runtime_(config), { email, unitId, fullName: input.fullName, jobTitle: input.jobTitle });
  cache.remove(key);
  if (!result.pending) return mailNewSession_(email, result.epoch || '');

  // 寄信通知失敗時，申請仍保留在管理員的待審核清單。
  try {
    const admins = app.adminEmails(runtime_(config)).slice(0, Math.min(50, MailApp.getRemainingDailyQuota()));
    if (admins.length) {
      const title = config.environment === 'PROD' ? '消防器材需求管理系統' : '消防器材需求管理系統（開發版）';
      MailApp.sendEmail({ to: admins.join(','), name: title, subject: title + '有新的帳號申請待審核',
        body: email + ' 申請「' + result.unitName + '」的單位填報人帳號。\n\n請登入系統，在「帳號與備份」的待審核帳號按「核准」或「拒絕」。' });
    }
  } catch (error) {
    console.error(error);
  }
  return { pending: true, unitName: result.unitName };
}

const mailSessionKey_ = token => typeof token === 'string' && /^[a-f0-9]{64}$/.test(token) ? 'session:' + loginDigest_(token) : '';

function mailSessionAt_(key) {
  const raw = key && PropertiesService.getScriptProperties().getProperty(key);
  if (!raw) return '';
  const { email, epoch = '', expires } = JSON.parse(raw);
  return expires > Date.now() ? { email, epoch } : '';
}

function mailSession_(token) {
  return mailSessionAt_(mailSessionKey_(token));
}

function mailLogout_(token) {
  const key = mailSessionKey_(token);
  if (key) PropertiesService.getScriptProperties().deleteProperty(key);
}
