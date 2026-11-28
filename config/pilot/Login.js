// 這份登入部署以存取者身分執行，只要求 Google 提供電子郵件地址。
function doGet(event) {
  const page = HtmlService.createTemplate(
    '<!doctype html><html lang="zh-Hant"><body style="font:18px system-ui;padding:1rem;max-width:32rem">' +
    '<h1>消防器材需求管理系統登入</h1><p><?= message ?></p></body></html>');
  const request = event?.parameter?.request;
  const key = Session.getTemporaryActiveUserKey();
  const email = Session.getActiveUser().getEmail().trim().toLowerCase();
  const cache = CacheService.getScriptCache();
  if (!key || !email || email !== Session.getEffectiveUser().getEmail().trim().toLowerCase()) {
    page.message = '無法辨識 Google 帳號，請重新登入。';
  } else if (!/^[0-9a-f]{32}$/.test(request || '') || cache.get('pilot-request:' + request) !== key) {
    page.message = '請回到器材系統重新開始登入，並在兩個分頁選擇相同的 Google 帳號。';
  } else {
    cache.put('pilot-proof:' + request, JSON.stringify({ email, key }), 300);
    page.message = '已驗證 ' + email + '。請回到器材系統原分頁，按「完成登入」。';
  }
  return page.evaluate().setTitle('消防器材需求管理系統登入').addMetaTag('viewport', 'width=device-width, initial-scale=1');
}
