// 產生外部網頁入口（例如 GitHub Pages）：與 Apps Script 相同的畫面，改以 fetch 呼叫部署網址，不帶 Google 帳號 Cookie。
// 網頁本身不含任何部署網址；使用者以「網頁網址#api=部署網址」開啟一次，之後這台裝置會記住。
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = file => readFileSync(join(root, 'apps-script', file), 'utf8');

// 只接受 Apps Script 部署網址或部署 ID，避免登入憑證被送到其他網站。
export const apiPattern = /^https:\/\/script\.google\.com\/macros\/s\/[\w-]{20,}\/exec$/;

const bootstrap = `<script>
'use strict';
(() => {
  window.FEM_STATIC = true;
  const pattern = ${apiPattern};
  const given = new URLSearchParams(location.hash.slice(1)).get('api') || '';
  const url = /^[\\w-]{20,}$/.test(given) ? 'https://script.google.com/macros/s/' + given + '/exec' : given;
  let api = '';
  try {
    if (pattern.test(url)) localStorage.setItem('fem-api', url);
    api = localStorage.getItem('fem-api') || '';
  } catch {
    api = url;
  }
  if (pattern.test(api)) window.FEM_API = api;
  if (given) history.replaceState(null, '', location.pathname + location.search);
  // 已開著的分頁貼上新的完整連結時，重新載入以套用。
  window.addEventListener('hashchange', () => { if (new URLSearchParams(location.hash.slice(1)).get('api')) location.reload(); });
})();
</script>`;

export function webPage() {
  return read('Index.html')
    .replace('<head>', '<head><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer">')
    .replace('<base target="_top">', '')
    .replace('<?!= styles ?>', () => read('Styles.html'))
    .replace('<?!= client ?>', () => bootstrap + read('Client.html'));
}

export function buildWeb(out = join(root, 'dist', 'web')) {
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'index.html'), webPage());
  writeFileSync(join(out, '.nojekyll'), '');
  return join(out, 'index.html');
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) console.log('外部網頁入口已產生：' + buildWeb());
