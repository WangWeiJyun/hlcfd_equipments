import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Script } from 'node:vm';
import { FEM } from './model.mjs';

const root = new URL('../apps-script/', import.meta.url);
const read = file => readFileSync(new URL(file, root), 'utf8');
const manifest = JSON.parse(read('appsscript.json'));
assert.equal(manifest.timeZone, 'Asia/Taipei');
assert.equal(manifest.webapp.access, 'DOMAIN');
assert.equal(manifest.webapp.executeAs, 'USER_DEPLOYING');
assert.ok(manifest.dependencies.enabledAdvancedServices.some(service => service.userSymbol === 'Sheets'));
for (const file of ['Domain.js', 'Application.js', 'Code.js']) new Script(read(file), { filename: file });
for (const file of ['Bcrypt.js', 'Session.js']) {
  new Script(readFileSync(new URL('../config/pilot/' + file, import.meta.url), 'utf8'), { filename: file });
}
const client = read('Client.html').match(/^<script>\s*([\s\S]*)<\/script>\s*$/)?.[1];
assert.ok(client, 'Client.html 的 script 標籤有誤');
new Script(client, { filename: 'Client.html' });
// 地圖底圖資料：只宣告 FEM_MAP，內容為公開的行政區界、省道、河流、鐵路與消防單位位置。
const mapScript = read('MapData.html').match(/^<script>\s*([\s\S]*)<\/script>\s*$/)?.[1];
assert.ok(mapScript, 'MapData.html 的 script 標籤有誤');
const map = new Script(mapScript + ';FEM_MAP', { filename: 'MapData.html' }).runInNewContext({});
assert.ok(map.towns.length === 13 && map.roads.length > 0 && map.stations.length > 0 && map.width > 0 && map.height > 0, 'MapData.html 的地圖資料不完整');
for (const layer of ['river', 'rail']) {
  assert.ok(map.overlays[layer].length > 0 && map.overlays[layer].every(entry => /^M[0-9.ML -]+$/.test(entry.d)), layer + ' 圖層資料不完整');
}
assert.ok(read('Index.html').includes('<?!= styles ?>') && read('Index.html').includes('<?!= client ?>'));
assert.ok(Object.values(FEM.schema).every(columns => columns.length <= 26));
console.log('Apps Script 語法、網頁範本、部署宣告與資料欄位檢查通過。');
