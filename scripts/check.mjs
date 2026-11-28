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
const client = read('Client.html').match(/^<script>\s*([\s\S]*)<\/script>\s*$/)?.[1];
assert.ok(client, 'Client.html 的 script 標籤有誤');
new Script(client, { filename: 'Client.html' });
assert.ok(read('Index.html').includes('<?!= styles ?>') && read('Index.html').includes('<?!= client ?>'));
assert.ok(Object.values(FEM.schema).every(columns => columns.length <= 26));
console.log('Apps Script 語法、網頁範本、部署宣告與資料欄位檢查通過。');
