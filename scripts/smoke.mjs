import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { once } from 'node:events';
import { chromium } from 'playwright-core';
import { demoPdf } from './model.mjs';
import { previewServer } from './preview.mjs';

async function open(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return 'http://127.0.0.1:' + server.address().port;
}

const source = previewServer();
const target = previewServer({ fresh: true });
let browser;
try {
  const [url, emptyUrl] = await Promise.all([open(source), open(target)]);
  const executablePath = process.env.FEM_CHROMIUM || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);
  // 未設定 UTF-8 語系時，Chromium 會把中文下載檔名改成 download，因此預設使用 C.UTF-8。
  const utf8 = /utf-?8/i.test(process.env.LC_ALL || process.env.LC_CTYPE || process.env.LANG || '');
  const env = utf8 ? process.env : { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' };
  browser = await chromium.launch({ executablePath, env, args: ['--no-sandbox'] });
  const desktop = await browser.newContext({ viewport: { width: 1366, height: 900 }, acceptDownloads: true });
  const page = await desktop.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('dialog', dialog => dialog.accept());
  const nav = name => page.getByRole('navigation').getByRole('button', { name, exact: true }).click();
  const status = message => page.getByRole('status').getByText(message, { exact: true }).waitFor();

  await page.goto(url + '/?role=INSTRUCTOR');
  await nav('器材主清冊');
  await page.getByRole('heading', { name: '新增清冊資料' }).waitFor();
  await page.locator('#catalog-form').getByLabel('資料類型').selectOption('Groups');
  await page.locator('#catalog-form').getByLabel('名稱').fill('模擬備用鉤環');
  await page.locator('#catalog-form').getByLabel('計量單位').fill('個');
  await page.locator('#catalog-form').locator('[name="tag"]').fill('繩索救援');
  await page.locator('#catalog-form').getByRole('button', { name: '儲存', exact: true }).click();
  await status('清冊已儲存。');
  await page.getByRole('row').filter({ hasText: '模擬備用鉤環' }).getByText('繩索救援', { exact: true }).waitFor();
  await page.locator('#catalog-form').getByLabel('資料類型').selectOption('Equipment');
  assert.equal(await page.locator('#catalog-form [name="groupId"]').inputValue(), '');
  await page.locator('#catalog-form [name="name"]').fill('模擬拖曳器材');
  await page.locator('#catalog-form [name="brand"]').fill('模擬己牌');
  await page.locator('#catalog-form [name="model"]').fill('D-1');
  await page.locator('#catalog-form').getByRole('button', { name: '儲存', exact: true }).click();
  await status('清冊已儲存。');
  await page.locator('.zone[data-group=""]').getByText('模擬拖曳器材／模擬己牌／D-1').waitFor();
  await page.locator('.chip', { hasText: '模擬拖曳器材' }).locator('[data-drag]').hover();
  await page.mouse.down();
  const dropZone = await page.locator('.zone[data-group="group-carabiner"]').boundingBox();
  await page.mouse.move(dropZone.x + 40, dropZone.y + 30, { steps: 8 });
  await page.mouse.up();
  await status('器材已移至「繩索救援鉤環」。');
  await page.locator('.zone[data-group="group-carabiner"]').getByText('模擬拖曳器材／模擬己牌／D-1').waitFor();
  await nav('系統分級');
  const kitForm = page.locator('#kit-form');
  await kitForm.locator('[name="name"]').fill('模擬繩索救援系統');
  await kitForm.getByRole('button', { name: '新增系統' }).click();
  await status('系統已儲存。');
  const kitGrid = page.locator('form[id^="grid-"]');
  await kitGrid.locator('[data-add-group]').selectOption('group-rope');
  const ropeRow = kitGrid.locator('tr[data-group="group-rope"]');
  for (const [level, value] of [['q1', '2'], ['q2', '2'], ['q3', '4']]) await ropeRow.locator('[name="' + level + '"]').fill(value);
  await kitGrid.getByRole('button', { name: '＋ 加入方案（擇一的器材組合）' }).click();
  const liftRow = kitGrid.locator('tr.choice-row');
  await liftRow.locator('[name="name"]').fill('提拉方案');
  for (const [level, value] of [['q1', '0'], ['q2', '1'], ['q3', '2']]) await liftRow.locator('[name="' + level + '"]').fill(value);
  await kitGrid.getByRole('button', { name: '儲存大清冊' }).click();
  await status('大清冊已儲存。');
  assert.equal(await page.locator('tr[data-group="group-rope"] [name="q3"]').inputValue(), '4');
  await page.getByRole('button', { name: '＋ 新增「提拉方案」的選項' }).click();
  const optionForm = page.locator('#option-form');
  await optionForm.locator('[name="name"]').fill('選項二');
  await optionForm.locator('[name="partGroup"]').first().selectOption('group-pulley');
  await optionForm.locator('[name="partQty"]').first().fill('2');
  await optionForm.getByRole('button', { name: '新增器材' }).click();
  await optionForm.locator('[name="partGroup"]').nth(1).selectOption('group-carabiner');
  await optionForm.locator('[name="partQty"]').nth(1).fill('2');
  await optionForm.getByRole('button', { name: '儲存選項' }).click();
  await status('方案選項已儲存。');
  const optionRow = page.locator('tr.option-row', { hasText: '選項二' });
  assert.equal(await optionRow.locator('[data-level="3"]').textContent(), '繩索救援滑輪 4、繩索救援鉤環 4');
  await page.locator('tr.choice-row [name="q3"]').fill('3');
  assert.equal(await optionRow.locator('[data-level="3"]').textContent(), '繩索救援滑輪 6、繩索救援鉤環 6');
  await page.locator('tr.choice-row [name="q3"]').fill('2');
  await nav('建議配發量');
  const rec = page.locator('#recommendation-form');
  await rec.getByLabel('消防單位').selectOption('unit-east');
  await rec.locator('[name="target"]').selectOption('group:group-rope');
  await rec.getByLabel('建議配發量').fill('3');
  await rec.getByRole('button', { name: '儲存建議量' }).click();
  await status('建議配發量已儲存。');
  assert.equal(await page.getByRole('button', { name: '帳號與備份' }).count(), 0);

  await page.getByLabel('預覽角色').selectOption('UNIT');
  await nav('需求填報');
  const demand = page.locator('#demand-form');
  await demand.locator('[name="target"]').selectOption('group:group-rope');
  await page.getByText('教官團建議配發量 3', { exact: true }).waitFor();
  await demand.getByRole('button', { name: '帶入建議' }).click();
  assert.equal(await demand.getByLabel('需求數量').inputValue(), '3');
  await demand.getByLabel('需求數量').fill('4');
  assert.equal(await demand.getByLabel('超量理由').getAttribute('required'), '');
  await demand.getByLabel('超量理由').fill('模擬額外演訓');
  await demand.getByRole('button', { name: '儲存填報' }).click();
  await status('需求已儲存。');
  await page.getByText('模擬額外演訓', { exact: false }).waitFor();
  assert.equal(await page.locator('#demand-level').isHidden(), true);
  await demand.locator('[name="target"]').selectOption({ label: '模擬繩索救援系統（系統）' });
  assert.equal(await page.locator('#demand-level').isHidden(), false);
  assert.equal(await page.locator('#demand-quantity').isHidden(), true);
  await demand.locator('[name="level"]').selectOption('1');
  assert.equal(await page.locator('#demand-kit').isHidden(), true);
  await demand.locator('[name="level"]').selectOption('3');
  await demand.locator('[name="choice"]').selectOption({ index: 1 });
  await demand.getByRole('button', { name: '儲存填報' }).click();
  await status('需求已儲存。');
  await page.getByRole('cell', { name: '提拉方案：選項二', exact: true }).waitFor();
  assert.equal(await page.getByRole('navigation').getByRole('button', { name: '採購選品' }).count(), 0);

  await page.getByLabel('預覽角色').selectOption('PROCUREMENT');
  await nav('採購選品');
  const plan = page.locator('#plan-form');
  await plan.getByLabel('採購案名稱').fill('模擬瀏覽器採購');
  await plan.getByLabel('預算金額（元）').fill('40000');
  await plan.getByRole('button', { name: '建立採購案' }).click();
  await status('採購案已儲存。');
  const item = page.locator('#item-form');
  await item.locator('[name="equipmentId"]').selectOption('equipment-rope-a');
  await item.getByLabel('採購數量').fill('2');
  await item.getByRole('button', { name: '儲存選品' }).click();
  await status('選品已儲存。');
  await item.locator('[name="equipmentId"]').selectOption('equipment-rope-b');
  await item.getByLabel('採購數量').fill('4');
  await item.getByRole('button', { name: '儲存選品' }).click();
  await status('選品超過採購預算。');
  await item.getByLabel('採購數量').fill('3');
  await item.getByRole('button', { name: '儲存選品' }).click();
  await status('選品已儲存。');
  assert.equal(await page.getByRole('cell', { name: '救援繩／模擬甲牌／R-100' }).count(), 0);
  const csv = page.waitForEvent('download');
  await page.getByRole('button', { name: '匯出 CSV' }).click();
  assert.match((await csv).suggestedFilename(), /\.csv$/);
  await page.getByRole('button', { name: '確認採購' }).click();
  await status('採購案已確認，可開始配發。');
  const allocation = page.locator('#allocate-form');
  await allocation.getByLabel('器材').selectOption({ index: 1 });
  await allocation.getByLabel('配發單位').selectOption('unit-east');
  await allocation.getByRole('button', { name: '登錄配發' }).click();
  await status('配發已登錄。');
  await nav('配發紀錄');
  await page.getByRole('cell', { name: '模擬瀏覽器採購' }).waitFor();

  await nav('PDF 估價單');
  const quote = page.locator('#quote-form');
  const filename = '模擬瀏覽器估價單.pdf';
  await quote.locator('input[type="file"]').setInputFiles({ name: filename, mimeType: 'application/pdf', buffer: demoPdf() });
  await quote.getByLabel('救援繩／模擬甲牌／R-100').check();
  await quote.getByLabel('救援繩／模擬乙牌／R-200').check();
  await quote.getByRole('button', { name: '上傳並關聯' }).click();
  await status('估價單已上傳並關聯器材。');
  const row = page.getByRole('row').filter({ hasText: filename });
  await row.getByRole('button', { name: '編輯關聯' }).click();
  await quote.getByLabel('救援繩／模擬乙牌／R-200').uncheck();
  await quote.getByRole('button', { name: '儲存關聯' }).click();
  await status('估價單關聯已儲存。');
  const pdf = page.waitForEvent('download');
  await row.getByRole('button', { name: '下載 PDF' }).click();
  assert.equal((await pdf).suggestedFilename(), filename);
  await row.getByRole('button', { name: '刪除' }).click();
  await status('估價單已移除。');

  await page.getByLabel('預覽角色').selectOption('ADMIN');
  await nav('器材主清冊');
  await page.getByRole('heading', { name: '新增清冊資料' }).waitFor();
  await page.locator('[data-action="deleteGroups"][data-id="group-rope"]').click();
  await page.getByRole('status').getByText(/已用於器材型號.*無法刪除/).waitFor();
  await page.getByRole('row').filter({ hasText: '模擬備用鉤環' }).getByRole('button', { name: '刪除' }).click();
  await status('功能群組已刪除。');
  assert.equal(await page.getByRole('row').filter({ hasText: '模擬備用鉤環' }).count(), 0);
  await nav('帳號與備份');
  const backup = page.waitForEvent('download');
  await page.getByRole('button', { name: '下載備份 JSON' }).click();
  const backupFile = await (await backup).path();
  const accounts = page.locator('table').filter({ has: page.getByRole('columnheader', { name: '所屬單位' }) });
  assert.equal(await accounts.getByRole('row').filter({ hasText: 'admin@example.invalid' }).getByRole('button', { name: '刪除' }).count(), 0);
  await accounts.getByRole('row').filter({ hasText: 'viewer@example.invalid' }).getByRole('button', { name: '刪除' }).click();
  await status('帳號已刪除。');
  assert.equal(await accounts.getByRole('row').filter({ hasText: 'viewer@example.invalid' }).count(), 0);
  await nav('配發紀錄');
  await page.getByRole('row').filter({ hasText: '模擬瀏覽器採購' }).getByRole('button', { name: '刪除' }).click();
  await status('配發紀錄已刪除。');
  assert.equal(await page.getByRole('row').filter({ hasText: '模擬瀏覽器採購' }).count(), 0);
  await nav('採購選品');
  const planChooser = page.locator('[name="planChooser"]');
  await planChooser.selectOption(await planChooser.locator('option', { hasText: '模擬瀏覽器採購' }).getAttribute('value'));
  await page.getByRole('button', { name: '退回草稿' }).click();
  await status('採購案已退回草稿。');
  await page.locator('#item-form').waitFor();
  await page.locator('.title-row').getByRole('button', { name: '刪除' }).click();
  await status('採購案已刪除。');
  assert.equal(await planChooser.locator('option', { hasText: '模擬瀏覽器採購' }).count(), 0);
  const kitPlan = page.locator('#plan-form');
  await kitPlan.getByLabel('採購案名稱').fill('模擬方案採購');
  await kitPlan.getByLabel('預算金額（元）').fill('100000');
  await kitPlan.getByRole('button', { name: '建立採購案' }).click();
  await status('採購案已儲存。');
  await page.getByRole('row').filter({ hasText: '第三級（提拉方案：選項二）' }).getByRole('button', { name: '帶入' }).click();
  const planKit = page.locator('#plan-kit-form');
  assert.equal(await planKit.locator('[name="level"]').inputValue(), '3');
  await planKit.getByLabel('套數').fill('1');
  await planKit.getByRole('button', { name: '儲存系統套數' }).click();
  await status('系統套數已儲存。');
  const pulleyNeed = page.getByRole('row').filter({ hasText: '繩索救援滑輪' }).filter({ hasText: '尚未選品' });
  await pulleyNeed.getByRole('button', { name: '帶入選品' }).click();
  assert.equal(await page.locator('#item-form [name="quantity"]').inputValue(), '4');
  await page.locator('#item-form').getByRole('button', { name: '儲存選品' }).click();
  await status('選品已儲存。');
  await page.getByRole('row').filter({ hasText: '繩索救援滑輪' }).getByText('足夠').waitFor();
  await page.getByRole('row').filter({ hasText: '繩索救援鉤環' }).getByText('尚未選品').waitFor();
  await page.locator('.title-row').getByRole('button', { name: '確認採購' }).click();
  await page.getByRole('status').getByText(/系統需要「繩索救援繩」4 條/).waitFor();
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, deviceScaleFactor: 2 });
  const phone = await mobile.newPage();
  phone.on('pageerror', error => errors.push(error.message));
  phone.on('dialog', dialog => dialog.accept());
  await phone.goto(emptyUrl);
  await phone.getByRole('navigation').getByRole('button', { name: '帳號與備份' }).click();
  const restore = phone.locator('#backup-form');
  await restore.locator('input[type="file"]').setInputFiles(backupFile);
  await restore.getByRole('button', { name: '驗證並還原' }).click();
  await phone.getByRole('status').getByText('備份已還原。', { exact: true }).waitFor();
  await phone.getByRole('navigation').getByRole('button', { name: '建議配發量' }).click();
  await phone.getByRole('cell', { name: '繩索救援繩', exact: true }).waitFor();
  assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);

  // 模擬 Apps Script 的 RPC 介面，驗證信箱驗證碼登入、重新整理後保持登入與登出。
  const pilotPage = await desktop.newPage();
  pilotPage.setDefaultTimeout(8000);
  const session = 'a'.repeat(64);
  const dashboard = await page.evaluate(async () => {
    const response = await fetch('/api', {method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({name: 'dashboard', role: 'INSTRUCTOR'})});
    return (await response.json()).value;
  });
  let signedIn = false;
  const sent = [];
  await pilotPage.exposeFunction('mockPilotApi', (name, input, token) => {
    if (name === 'loginSend') { sent.push(input.email); return {ok: true, value: {email: input.email}}; }
    if (name === 'loginVerify') {
      if (input.code !== '123456') return {ok: false, error: '驗證碼錯誤，請再確認。'};
      signedIn = true;
      return {ok: true, value: session};
    }
    if (!signedIn || token !== session) return {ok: false, login: true, error: '請以名單上的信箱登入。'};
    if (name === 'logout') signedIn = false;
    return {ok: true, pilot: true, value: dashboard};
  });
  await pilotPage.addInitScript(() => {
    window.google = {script: {run: {withSuccessHandler: done => ({
      withFailureHandler: fail => ({api: (...args) => window.mockPilotApi(...args).then(done, fail)})
    })}}};
  });
  await pilotPage.goto(url);
  assert.equal(await pilotPage.locator('#notice').isHidden(), true);
  await pilotPage.getByLabel('電子信箱').fill('Instructor@Example.invalid');
  await pilotPage.getByRole('button', {name: '寄送驗證碼'}).click();
  await pilotPage.getByRole('status').getByText('若此信箱在名單上，驗證碼已寄出。').waitFor();
  assert.deepEqual(sent, ['instructor@example.invalid']);
  await pilotPage.getByLabel('6 位數驗證碼').fill('000000');
  await pilotPage.getByRole('button', {name: '登入', exact: true}).click();
  await pilotPage.getByRole('status').getByText('驗證碼錯誤，請再確認。').waitFor();
  await pilotPage.getByLabel('6 位數驗證碼').fill('123456');
  await pilotPage.getByRole('button', {name: '登入', exact: true}).click();
  await pilotPage.getByRole('button', {name: '登出系統'}).waitFor();
  await pilotPage.reload();
  await pilotPage.getByRole('button', {name: '登出系統'}).click();
  await pilotPage.getByRole('button', {name: '寄送驗證碼'}).waitFor();
  assert.equal(await pilotPage.getByLabel('電子信箱').inputValue(), 'instructor@example.invalid');
  assert.equal(await pilotPage.getByRole('button', {name: '器材主清冊'}).count(), 0);

  const forged = await fetch(url + '/api', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: 'fem-demo=' + randomBytes(18).toString('hex') },
    body: JSON.stringify({ name: 'dashboard' })
  });
  assert.equal(forged.status, 401);
  assert.deepEqual(errors, []);
  console.log('Chromium 桌機與 390px 手機流程通過，含教官團、超量填報、採購、配發、PDF 與跨預覽備份還原。');
} finally {
  await browser?.close();
  source.close();
  target.close();
}
