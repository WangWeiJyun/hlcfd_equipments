// 名單成員以單位名稱搭配密碼或信箱驗證碼登入。網頁部署允許匿名開啟並以擁有者身分執行，因此不依賴瀏覽器的 Google 登入狀態，
// 手機同時登入多個 Google 帳號或瀏覽器阻擋跨網站資料時也能使用。每次業務操作仍依名單核對角色與單位。
const mailLogin_ = { codeSeconds: 600, resendSeconds: 60, attempts: 5, sessionDays: 30 };
const passwordCost_ = 12;
const missingPasswordHash_ = '$2b$12$fkHu2Fdyn0Km10SYLLYje.5QxUNQxbw5J49pQKSschQOoNBfjUBt2';

function loginDigest_(value) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, value)
    .map(byte => (byte & 255).toString(16).padStart(2, '0')).join('');
}

function loginCode_() {
  const random = parseInt(Utilities.getUuid().replace(/-/g, '').slice(0, 12), 16);
  return String(random % 1000000).padStart(6, '0');
}

// 單位同時有多個帳號時，須用已登記信箱識別本人；沒有匹配時仍回應相同訊息。
function mailAccountUser_(data, input) {
  const address = input?.email ? FEM.email(input.email) : '';
  const account = input?.account ? FEM.accountKey(FEM.label(input.account, '單位帳號', 120)) : '';
  FEM.ensure(account || address, '請輸入單位帳號。');
  const matches = data.Users.filter(user => user.active && (!account || FEM.accountKey(FEM.accountName(data, user)) === account) &&
    (!address || user.email === address) && (!user.unitId || data.Units.some(unit => unit.id === user.unitId && unit.active)));
  return matches.length === 1 ? matches[0] : null;
}

function mailCodeKey_(purpose, input) {
  return input?.account
    ? purpose + '-code:' + loginDigest_(FEM.accountKey(input.account) + '|' + String(input.email || '').trim().toLowerCase())
    : purpose + '-code:' + FEM.email(input?.email);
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

function mailLoginSend_(config, input, purpose = 'login') {
  return lock_(() => {
    const user = mailAccountUser_(read_(config), input);
    sendAccountCode_(config, mailCodeKey_(purpose, input), user?.email, purpose === 'login' ? '登入驗證碼' : '密碼重設驗證碼',
      { email: user?.email, epoch: user?.authEpoch || '' });
    return true;
  });
}

function mailLoginVerify_(config, input) {
  return lock_(() => {
    const key = mailCodeKey_('login', input);
    const pending = verifyAccountCode_(key, input?.code);
    const data = read_(config);
    const matched = mailAccountUser_(data, input);
    FEM.ensure(matched?.email === pending.email, '驗證碼已失效，請重新寄送。');
    FEM.authorize(data, pending, FEM.roles);
    CacheService.getScriptCache().remove(key);
    return mailNewSession_(pending.email, pending.epoch);
  });
}

function validatePassword_(value) {
  FEM.ensure(typeof value === 'string' && [...value].length >= 12 && value.length <= 72 && !bcrypt.truncates(value),
    '密碼須至少 12 字元，且不得超過 72 個 UTF-8 位元組。');
  return value;
}

function mailPasswordLogin_(config, input) {
  const rejected = '帳號或密碼有誤。若同一單位有多人，請加填已登記的信箱。';
  const value = input?.password;
  FEM.ensure(typeof value === 'string' && value.length <= 72 && !bcrypt.truncates(value), rejected);
  const account = FEM.accountKey(FEM.label(input?.account, '單位帳號', 120));
  const cache = CacheService.getScriptCache();
  const challenge = lock_(() => {
    const data = read_(config);
    const user = mailAccountUser_(data, input);
    const key = 'password-attempts:' + loginDigest_(user?.email || account);
    const tries = Number(cache.get(key)) || 0;
    FEM.ensure(tries < mailLogin_.attempts, '密碼嘗試次數過多，請稍後再試，或改用信箱驗證碼登入。');
    cache.put(key, String(tries + 1), mailLogin_.codeSeconds);
    return { key, email: user?.email, epoch: user?.authEpoch || '', hash: data.Credentials.find(row => row.email === user?.email)?.passwordHash };
  });
  const matches = bcrypt.compareSync(value, challenge.hash || missingPasswordHash_);
  FEM.ensure(challenge.hash && matches, rejected);
  return lock_(() => {
    const data = read_(config);
    const user = FEM.authorize(data, challenge, FEM.roles);
    FEM.ensure(data.Credentials.some(row => row.email === user.email && row.passwordHash === challenge.hash), rejected);
    cache.remove(challenge.key);
    return mailNewSession_(user.email, challenge.epoch);
  });
}

function mailPasswordReset_(config, input) {
  const value = validatePassword_(input?.password);
  const key = mailCodeKey_('password', input);
  const pending = lock_(() => {
    const pending = verifyAccountCode_(key, input?.code);
    const data = read_(config);
    const matched = mailAccountUser_(data, input);
    FEM.ensure(matched?.email === pending.email, '驗證碼已失效，請重新寄送。');
    FEM.authorize(data, pending, FEM.roles);
    CacheService.getScriptCache().remove(key);
    return pending;
  });
  bcrypt.setRandomFallback(length => {
    let hex = '';
    while (hex.length < length * 2) hex += Utilities.getUuid().slice(0, 8);
    return Array.from({ length }, (_, index) => parseInt(hex.slice(index * 2, index * 2 + 2), 16));
  });
  const passwordHash = bcrypt.hashSync(value, passwordCost_);
  return lock_(() => {
    const runtime = runtime_(config);
    const before = runtime.read();
    const data = JSON.parse(JSON.stringify(before));
    const user = FEM.authorize(data, pending, FEM.roles);
    user.authEpoch = runtime.id();
    const existing = data.Credentials.find(row => row.email === user.email);
    if (existing) existing.passwordHash = passwordHash;
    else data.Credentials.push({ email: user.email, passwordHash });
    FEM.audit(data, { user, id: runtime.id, now: runtime.now() }, 'RESET_PASSWORD', user.email);
    runtime.write(before, data);
    return true;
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
  if (!result.pending) return mailNewSession_(email, result.epoch || '');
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
  const { email, epoch = '', expires } = JSON.parse(raw);
  return expires > Date.now() ? { email, epoch } : '';
}

function mailLogout_(token) {
  if (typeof token === 'string' && /^[0-9a-f]{64}$/.test(token)) {
    PropertiesService.getScriptProperties().deleteProperty('session:' + loginDigest_(token));
  }
}
