import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chooserBase, chooserUrl, entryLines, execUrl } from '../scripts/account-entry.mjs';
import { pilotSource, releaseMessage } from '../scripts/deploy-pilot.mjs';
import { targets } from '../scripts/targets.mjs';

// 教學與測試一律使用模擬部署 ID，真實網址不寫入 Git。
const simulated = 'AKfycbSIMULATED-deployment_ID0000000000';
const raw = 'https://script.google.com/macros/s/' + simulated + '/exec';

test('試用入口先開 Google 帳號選擇頁，返回網址完整編碼且解碼後與原始 /exec 網址相同', () => {
  const link = chooserUrl(raw);
  assert.ok(link.startsWith(chooserBase + '?continue='));
  const parsed = new URL(link);
  assert.equal(parsed.origin + parsed.pathname, chooserBase);
  assert.deepEqual([...parsed.searchParams.keys()], ['continue']);
  assert.equal(parsed.searchParams.get('continue'), raw);
  // 返回網址中的 : / 等字元都經過編碼，不會被當成帳號選擇頁本身的路徑或參數。
  assert.equal(link.slice(link.indexOf('=') + 1), 'https%3A%2F%2Fscript.google.com%2Fmacros%2Fs%2F' + simulated + '%2Fexec');
  // Workspace 網域的 /exec 網址同樣保留完整路徑。
  const workspace = 'https://script.google.com/a/macros/fire.example.invalid/s/' + simulated + '/exec';
  assert.equal(new URL(chooserUrl(workspace)).searchParams.get('continue'), workspace);
  assert.equal(new URL(chooserUrl('  ' + raw + '\n')).searchParams.get('continue'), raw);
});

test('只接受 Google Apps Script 的 HTTPS /exec 網址', () => {
  for (const bad of ['', simulated, raw.replace('https:', 'http:'), raw.replace('/exec', '/dev'), raw + '?page=1', raw + '#x', raw + '/',
    'https://script.google.com.evil.example/macros/s/' + simulated + '/exec', 'https://evil.example/https://script.google.com/macros/s/' + simulated + '/exec',
    'https://script.google.com@evil.example/macros/s/' + simulated + '/exec', 'https://accounts.google.com/AccountChooser?continue=' + encodeURIComponent(raw),
    'https://script.google.com/macros/s/short/exec', 'javascript:alert(1)//https://script.google.com/macros/s/' + simulated + '/exec']) {
    assert.throws(() => chooserUrl(bad), /HTTPS \/exec 網址/, bad);
  }
  assert.equal(execUrl(raw), raw);
});

test('發布工具同時輸出試用入口與原始 /exec 網址，沿用同一個部署 ID，原始網址不變', () => {
  for (const [target, name] of [[targets.DEV, '教官與分隊試用版'], [targets.PROD, '正式版']]) {
    const lines = releaseMessage(target, { versionNumber: 7, deploymentId: simulated }).split('\n');
    assert.equal(lines[0], name + ' v7 已部署。');
    assert.match(lines[1], /試用入口/);
    assert.equal(lines[2], chooserUrl(raw));
    assert.match(lines[3], /原始 \/exec 網址/);
    assert.equal(lines[4], raw);
  }
  assert.deepEqual(entryLines(raw).filter(line => line.startsWith('https://')), [chooserUrl(raw), raw]);
  // 原始網址仍是同一個允許匿名開啟、以擁有者身分執行的網頁部署，登入仍由信箱驗證碼與名單控管。
  const manifest = JSON.parse(pilotSource()['appsscript.json']);
  assert.deepEqual(manifest.webapp, { access: 'ANYONE_ANONYMOUS', executeAs: 'USER_DEPLOYING' });
  assert.ok(pilotSource()['Session.js'].includes('mailLoginVerify_'));
});
