// 一般瀏覽器試用入口：先開 Google 官方帳號選擇頁，選好 Gmail 後返回同一個 Apps Script /exec 網址。
// Chrome 同時登入多個 Google 帳號時，有時在系統載入前就顯示「無法打開這個檔案」；先選帳號是待實機驗證的改善方式，
// Google 不一定採用所選帳號。原始 /exec 網址維持不變，可照常使用。
import { pathToFileURL } from 'node:url';

// 只接受 Google Apps Script 的 HTTPS /exec 網址：一般帳號為 /macros/s/<部署ID>/exec，Workspace 網域為 /a/macros/<網域>/s/<部署ID>/exec。
export const execPattern = /^https:\/\/script\.google\.com\/(?:a\/macros\/[a-z0-9.-]+|macros)\/s\/[\w-]{20,}\/exec$/;
export const chooserBase = 'https://accounts.google.com/AccountChooser';

export function execUrl(value) {
  const text = String(value ?? '').trim();
  if (!execPattern.test(text)) {
    throw new Error('請提供 Google Apps Script 的 HTTPS /exec 網址，例如 https://script.google.com/macros/s/<部署ID>/exec，不含查詢參數。');
  }
  return text;
}

// 返回網址放在 continue 參數，完整編碼，避免其中的字元被當成帳號選擇頁自己的參數。
export function chooserUrl(value) {
  return chooserBase + '?continue=' + encodeURIComponent(execUrl(value));
}

export function entryLines(value) {
  const raw = execUrl(value);
  return ['一般瀏覽器試用入口（先選 Google 帳號，再進入系統）：', chooserUrl(raw), '原始 /exec 網址（無痕視窗或已能正常開啟時使用）：', raw];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(entryLines(process.argv[2]).join('\n'));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
