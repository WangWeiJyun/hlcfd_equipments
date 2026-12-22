// 產生外部網頁入口（例如 GitHub Pages）：與 Apps Script 相同的畫面，改以 fetch 呼叫部署網址，不帶 Google 帳號 Cookie。
// 網頁本身不含任何部署網址；使用者以「網頁網址#api=部署網址」開啟一次，之後這台裝置會記住。
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { qrScript } from './qr-library.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = file => readFileSync(join(root, 'apps-script', file), 'utf8');

// 只接受 Apps Script 部署網址或部署 ID，避免登入憑證被送到其他網站。
export const apiPattern = /^https:\/\/script\.google\.com\/macros\/s\/[\w-]{20,}\/exec$/;

const bootstrap = `<script>
'use strict';
(() => {
  window.FEM_STATIC = true;
  const pattern = ${apiPattern};
  const params = () => new URLSearchParams(location.hash.slice(1));
  const given = params().get('api') || '';
  const scan = params().get('qr') || '';
  if (/^[a-f0-9]{12}$/.test(scan)) window.FEM_QR_CODE = scan;
  const url = /^[\\w-]{20,}$/.test(given) ? 'https://script.google.com/macros/s/' + given + '/exec' : given;
  let api = '', id = '';
  // 已開著的分頁貼上其他完整連結時，重新載入以套用。
  window.addEventListener('hashchange', () => {
    const next = params();
    if (next.has('qr') || (next.get('api') && next.get('api') !== id)) location.reload();
  });

  try {
    // 掃碼必須使用這個瀏覽器原先已設定的部署，不能把現有的登入憑證交給掃碼網址指定的其他部署。
    const remembered = localStorage.getItem('fem-api') || '';
    if (window.FEM_QR_CODE && (!pattern.test(remembered) || url !== remembered)) return;
    if (pattern.test(url)) localStorage.setItem('fem-api', url);
    api = localStorage.getItem('fem-api') || '';
  } catch {
    if (window.FEM_QR_CODE) return;
    api = url;
  }
  id = pattern.test(api) ? api.split('/')[5] : '';
  if (!id) return;
  window.FEM_API = api;
  // 網址保留 #api=部署ID：書籤、分享及手機「加入主畫面」（iPhone 主畫面捷徑不共用 Safari 的儲存）都能直接開啟。
  if (given !== id || window.FEM_QR_CODE) history.replaceState(null, '', location.pathname + location.search + '#api=' + id);
})();
</script>`;

const favicon = '<link rel="icon" type="image/png" sizes="64x64" href="./favicon.png">';
const mobileMeta = '<meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes">' +
  '<meta name="apple-mobile-web-app-title" content="器材系統"><meta name="theme-color" content="#112d2b"><meta name="format-detection" content="telephone=no">';

export function webPage() {
  return read('Index.html')
    .replace('<head>', '<head><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer">' + favicon + mobileMeta)
    .replace('<base target="_top">', '')
    .replace('<?!= styles ?>', () => read('Styles.html'))
    .replace('<?!= client ?>', () => bootstrap + qrScript() + read('MapData.html') + read('Client.html'));
}

export function buildWeb(out = join(root, 'dist', 'web')) {
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'index.html'), webPage());
  copyFileSync(join(root, 'assets', 'favicon.png'), join(out, 'favicon.png'));
  writeFileSync(join(out, '.nojekyll'), '');
  return join(out, 'index.html');
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) console.log('外部網頁入口已產生：' + buildWeb());
