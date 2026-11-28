function pilotStart_() {
  const key = Session.getTemporaryActiveUserKey();
  FEM.ensure(key, '無法辨識 Google 帳號，請重新登入。');
  const request = Utilities.getUuid().replace(/-/g, '');
  CacheService.getScriptCache().put('pilot-request:' + request, key, 300);
  return { ok: false, request, loginUrl: pilotLoginUrl_ + '?request=' + request, error: '請使用自己的 Google 帳號登入。' };
}

function pilotSignIn_(config, input) {
  const request = input?.request;
  FEM.ensure(typeof request === 'string' && /^[0-9a-f]{32}$/.test(request), '請重新整理網頁並登入。');
  return lock_(() => {
    const cache = CacheService.getScriptCache();
    const key = Session.getTemporaryActiveUserKey();
    FEM.ensure(key && key === cache.get('pilot-request:' + request), '登入要求已失效，請重新整理網頁並登入。');
    const proof = cache.get('pilot-proof:' + request);
    FEM.ensure(proof, '請先在 Google 登入分頁完成驗證。');
    cache.removeAll(['pilot-request:' + request, 'pilot-proof:' + request]);
    const verified = JSON.parse(proof);
    const current = Session.getActiveUser().getEmail().trim().toLowerCase();
    FEM.ensure(verified.key === key && (!current || current === verified.email),
      '兩個分頁的 Google 帳號不同，請重新整理並選擇同一個帳號。');
    FEM.authorize(read_(config), verified.email, FEM.roles);
    const token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
    cache.put('pilot-session:' + token, proof, 21600);
    return token;
  });
}

function pilotSession_(token) {
  if (typeof token !== 'string' || !/^[0-9a-f]{64}$/.test(token)) return '';
  const raw = CacheService.getScriptCache().get('pilot-session:' + token);
  if (!raw) return '';
  const { email, key } = JSON.parse(raw);
  return key && key === Session.getTemporaryActiveUserKey() ? email : '';
}
