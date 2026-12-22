import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { once } from 'node:events';
import { chromium } from 'playwright-core';
import { demoPdf } from './model.mjs';
import { previewServer } from './preview.mjs';
import { webPage } from './build-web.mjs';
import { checkQrLogin } from './qr-login-smoke.mjs';
import { auditLayout } from './layout-audit.mjs';

// 組合內容的「＋ 加入器材（可複選）」：勾選一或多個器材（ID 或名稱）後按「加入勾選」。
async function pickItems(picker, ...names) {
  if (!await picker.evaluate(node => node.open)) await picker.locator('summary').click();
  for (const name of names) {
    const byId = picker.locator('[data-pick-group="' + name + '"]');
    await (await byId.count() ? byId : picker.getByRole('checkbox', { name, exact: true })).first().check();
  }
  await picker.getByRole('button', { name: '加入勾選（' + names.length + '）' }).click();
}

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
  const pageSearch = (tab, context = page) => context.locator('input[data-equipment-query="' + tab + '"]');
  const status = message => page.getByRole('status').getByText(message, { exact: true }).waitFor();

  await page.goto(url + '/?role=INSTRUCTOR');
  await nav('器材主清冊');
  // 器材搜尋支援多個關鍵字、英文字母大小寫及全半形型號。
  const catalogSearch = pageSearch('catalog');
  await catalogSearch.fill('救援繩 ｒ－１００');
  // 品項列在器材的品項清單內；搜尋時符合的品項自動顯示，收合的器材也看得到。
  const catalogMatches = page.locator('.group-table tr.model-row:visible');
  assert.equal(await catalogMatches.count(), 1);
  assert.match(await catalogMatches.first().innerText(), /R-100/);
  await catalogSearch.fill('無此模擬器材');
  await page.locator('#screen > .search-box > [data-search-empty]').waitFor();
  const clearCatalog = catalogSearch.locator('xpath=../..').getByRole('button', { name: '清除搜尋' });
  await clearCatalog.click();
  assert.equal(await catalogSearch.inputValue(), '');
  // 清除搜尋後品項清單回到收合。
  assert.equal(await catalogMatches.count(), 0);
  // 已有資料時新增區預設收合；表格標題列的「＋ 新增器材」一鍵展開並帶入資料類型。
  assert.equal(await page.locator('#catalog-form').isVisible(), false);
  await page.getByRole('button', { name: '＋ 新增器材' }).click();
  await page.getByRole('heading', { name: '新增清冊資料' }).waitFor();
  assert.equal(await page.locator('#catalog-form').getByLabel('資料類型').inputValue(), 'Groups');
  await page.locator('#catalog-form').getByLabel('資料類型').selectOption('Groups');
  await page.locator('#catalog-form').getByLabel('名稱').fill('模擬備用鉤環');
  await page.locator('#catalog-form').getByLabel('計量單位', { exact: true }).fill('個');
  await page.locator('#catalog-form [name="tagNew"]').fill('繩索救援、高處救援');
  // 器材可設定分類：這個群組啟用「尺寸」。
  await page.locator('#catalog-form').getByLabel(/^尺寸/).check();
  await page.locator('#catalog-form').getByRole('button', { name: '新增', exact: true }).click();
  await status('清冊已儲存。');
  // 有兩個標籤的群組會同時出現在「繩索救援」與「高處救援」兩段。
  const groupTable = page.locator('table').filter({ has: page.getByRole('columnheader', { name: '計量單位' }) });
  const spareRows = groupTable.getByRole('row').filter({ hasText: '模擬備用鉤環' });
  const spareRow = spareRows.first();
  assert.equal(await spareRows.count(), 2);
  assert.deepEqual(await groupTable.locator('.section-row').allTextContents().then(rows => rows.map(row => row.replace(/\s*\d+$/, ''))).then(names => names.filter(name => /救援/.test(name))),
    ['高處救援', '繩索救援']);
  await spareRow.getByText('高處救援', { exact: true }).waitFor();
  await page.locator('.tag-filter').getByRole('button', { name: '高處救援' }).click();
  const groupRows = groupTable.locator('tbody tr[data-catalog-group]');
  assert.equal(await groupRows.count(), 2);
  assert.equal((await groupRows.allTextContents()).every(row => row.includes('模擬備用鉤環')), true);
  await catalogSearch.fill('R-100');
  assert.equal(await catalogMatches.count(), 0);
  await page.getByRole('button', { name: '清除篩選' }).click();
  assert.equal(await catalogSearch.inputValue(), 'R-100');
  assert.equal(await catalogMatches.count(), 1);
  await clearCatalog.click();
  assert.equal(await groupRows.count() > 2, true);
  // 器材表的標籤篩選列就在表格上方。
  assert.ok(await page.locator('.catalog-panel > .tag-filter').isVisible());
  const ropeSection = groupTable.locator('tbody', { has: page.locator('.section-row', { hasText: '繩索救援' }) });
  const ropeGroups = ropeSection.locator('tr[data-catalog-group]');
  const groupOrder = () => ropeGroups.evaluateAll(rows => rows.map(row => row.dataset.catalogGroup));
  const originalGroupOrder = await groupOrder();
  const firstGroupHandle = ropeGroups.first().locator('[data-group-drag]');
  await firstGroupHandle.evaluate(handle => handle.scrollIntoView({ block: 'center' }));
  const sourceGroupBox = await firstGroupHandle.boundingBox();
  const nextGroupBox = await ropeGroups.nth(1).boundingBox();
  await page.mouse.move(sourceGroupBox.x + sourceGroupBox.width / 2, sourceGroupBox.y + sourceGroupBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(nextGroupBox.x + 16, nextGroupBox.y + nextGroupBox.height * .8, { steps: 6 });
  await page.mouse.up();
  await status('器材順序已儲存。');
  assert.deepEqual(await groupOrder(), [originalGroupOrder[1], originalGroupOrder[0], ...originalGroupOrder.slice(2)]);
  await ropeGroups.nth(1).locator('[data-group-drag]').press('ArrowUp');
  await status('器材順序已儲存。');
  assert.deepEqual(await groupOrder(), originalGroupOrder);
  await spareRow.getByRole('button', { name: '更多設定' }).click();
  const editRow = page.locator('tr', { has: page.locator('[form="row-edit"][name="measure"]') });
  await editRow.locator('[name="measure"]').fill('組');
  await editRow.locator('[name="note"]').fill('模擬備註');
  await editRow.getByRole('button', { name: '儲存' }).click();
  await status('清冊已儲存。');
  await spareRow.getByRole('cell', { name: '模擬備註' }).waitFor();
  await spareRow.getByRole('cell', { name: '組', exact: true }).waitFor();
  await spareRow.getByText('高處救援', { exact: true }).waitFor();
  await page.locator('#catalog-form').getByLabel('資料類型').selectOption('Equipment');
  assert.equal(await page.locator('#catalog-form [name="groupIds"]:checked').count(), 0);
  assert.equal(await page.locator('#catalog-form [name="groupIds"]:visible').count(), 0);
  await page.locator('#catalog-form [name="name"]').fill('模擬拖曳器材');
  await page.locator('#catalog-form [name="brand"]').fill('模擬己牌');
  await page.locator('#catalog-form [name="model"]').fill('D-1');
  await page.locator('#catalog-form').getByRole('button', { name: '新增', exact: true }).click();
  await status('清冊已儲存。');
  // 未分組品項列在表格最上方；拖曳品項列的 ⠿ 到器材列即歸入。
  const dragRow = page.locator('.group-table tr[data-equipment]', { hasText: '模擬拖曳器材' });
  await page.locator('tr.model-row[data-parent=""]', { hasText: '模擬拖曳器材' }).waitFor();
  // 拖曳的起點與目標都必須在畫面內；版面高度會因字型與欄位而不同，先放大視窗並把器材表捲到畫面中。
  await page.setViewportSize({ width: 1366, height: 1800 });
  await page.locator('.group-table').evaluate(board => board.scrollIntoView({ block: 'start' }));
  // 伺服器回應慢時，放開後畫面立即移動，前一筆尚未存完也能接著拖曳，兩筆依序儲存。
  await page.route('**/api', async route => { await new Promise(done => setTimeout(done, 600)); await route.continue(); });
  const dragTo = async group => {
    await dragRow.locator('[data-drag]').hover();
    await page.mouse.down();
    // 放在器材列上（品項收合時也可以），品項移到該器材。
    const dropZone = await page.locator('.group-table tr[data-catalog-group="' + group + '"]').first().boundingBox();
    assert.ok(dropZone.y + 30 < 1800, '拖曳目標不在畫面內');
    await page.mouse.move(dropZone.x + 40, dropZone.y + 30, { steps: 8 });
    await page.mouse.up();
  };
  await dragTo('group-pulley');
  assert.equal(await page.locator('tr.model-row[data-parent="group-pulley"]', { hasText: '模擬拖曳器材' }).count(), 1);
  assert.equal(await page.locator('tr.model-row[data-parent=""]', { hasText: '模擬拖曳器材' }).count(), 0);
  assert.equal(await page.locator('[data-model-fold="group-pulley"] .count').first().textContent(), '2');
  await page.locator('[data-model-fold="group-pulley"]').first().click();
  assert.equal(await page.locator('[data-model-fold="group-pulley"]').first().getAttribute('aria-expanded'), 'true');
  await dragTo('group-carabiner');
  assert.equal(await page.locator('tr.model-row[data-parent="group-pulley"]', { hasText: '模擬拖曳器材' }).count(), 0);
  await status('品項已移至「繩索救援鉤環」。');
  await page.unroute('**/api');
  assert.equal(await page.locator('tr.model-row[data-parent="group-pulley"]', { hasText: '模擬拖曳器材' }).count(), 0);
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.locator('[data-model-fold="group-carabiner"]').first().click();
  await page.locator('tr.model-row[data-parent="group-carabiner"]', { hasText: '模擬拖曳器材' }).waitFor();
  // 品項列的「更多設定」就地展開；按 Esc 取消後回到原本的位置。
  // 先把按鈕捲到畫面中間再以 DOM 點擊，避免測試工具點擊前自動捲動（捲動量依瀏覽器字型與版面而異，Chromium 與 Google Chrome 不同）。
  const boardEdit = dragRow.first().getByRole('button', { name: '更多設定' });
  await boardEdit.evaluate(button => button.scrollIntoView({ block: 'center' }));
  const boardY = await page.evaluate(() => window.scrollY);
  await boardEdit.evaluate(button => button.click());
  assert.equal(await page.locator('[form="row-edit"][name="brand"]').inputValue(), '模擬己牌');
  assert.equal(await page.locator('[form="row-edit"][name="brand"]').evaluate(field => field === document.activeElement), true);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('tr.edit-row').count(), 0);
  const restoredY = await page.evaluate(() => window.scrollY);
  assert.ok(Math.abs(restoredY - boardY) < 5, '取消編輯後應回到原本位置（點擊前 ' + boardY + '，取消後 ' + restoredY + '）');
  const dragModel = dragRow.first();
  await dragModel.getByRole('button', { name: '更多設定' }).click();
  const picker = page.locator('.row-editor [data-group-picker]');
  const ropeCategory = picker.getByRole('button', { name: /繩索救援/ });
  const heightCategory = picker.getByRole('button', { name: /高處救援/ });
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await ropeCategory.getAttribute('aria-pressed'), 'true');
  await heightCategory.click();
  assert.equal(await picker.locator('[value="group-carabiner"]').isVisible(), false);
  await picker.getByLabel('模擬備用鉤環').check();
  await ropeCategory.click();
  assert.equal(await picker.getByLabel('模擬備用鉤環').isChecked(), true);
  assert.equal(await ropeCategory.textContent(), '繩索救援（2）');
  await picker.getByLabel('模擬備用鉤環').uncheck();
  await heightCategory.click();
  assert.equal(await picker.getByLabel('模擬備用鉤環').isChecked(), false);
  await page.getByRole('button', { name: '取消', exact: true }).last().click();
  await dragModel.getByRole('button', { name: '更多設定' }).click();
  assert.equal(await ropeCategory.textContent(), '繩索救援（1）');
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.locator('[form="row-edit"][name="groupIds"][value="group-pulley"]').check();
  await heightCategory.click();
  await page.locator('tr', { has: page.locator('[form="row-edit"][name="brand"]') }).getByRole('button', { name: '儲存' }).click();
  await status('清冊已儲存。');
  // 同一品項屬於兩個器材時，兩個器材的品項清單都列出它。
  await page.locator('tr.model-row[data-parent="group-pulley"]', { hasText: '模擬拖曳器材' }).waitFor();
  await page.locator('tr.model-row[data-parent="group-carabiner"]', { hasText: '模擬拖曳器材' }).waitFor();
  // 整張表編輯時，同一品項的兩列格子同步修改；取消後不保存。
  await page.getByRole('button', { name: '編輯整張表' }).click();
  const dragNotes = page.locator('.group-table [data-edit="Equipment"][data-key="note"][aria-label^="模擬己牌 D-1"]');
  assert.equal(await dragNotes.count(), 2);
  await dragNotes.first().fill('模擬同步備註');
  assert.equal(await dragNotes.nth(1).inputValue(), '模擬同步備註');
  await page.getByText('已修改 1 列，尚未儲存').waitFor();
  await page.getByRole('button', { name: '取消', exact: true }).click();
  await status('已取消，表格維持原本的資料。');
  assert.equal(await page.getByText('模擬同步備註').count(), 0);
  await nav('系統分級');
  // 頁首右側：「個人裝備配發」與「使用說明」；說明展開在頁首下方整列，篩選列只留標籤。
  const guideToggle = page.locator('.header-tools').getByRole('button', { name: '使用說明' });
  assert.equal(await page.locator('.toolbar').first().getByRole('button').filter({ hasText: /個人裝備配發|使用說明/ }).count(), 0);
  await guideToggle.click();
  assert.equal(await guideToggle.getAttribute('aria-expanded'), 'true');
  await page.locator('#page-guide').getByText('每套系統是一張大清冊', { exact: false }).waitFor();
  await guideToggle.click();
  assert.equal(await page.locator('#page-guide').isHidden(), true);
  const kitForm = page.locator('#kit-form');
  await kitForm.locator('[name="name"]').fill('模擬繩索救援系統');
  await kitForm.getByLabel('繩索救援', { exact: true }).check();
  await kitForm.getByRole('button', { name: '新增系統' }).click();
  await status('系統已儲存。');
  await page.locator('details.kit-grid-card > summary').getByText('繩索救援', { exact: true }).waitFor();
  const kitGrid = page.locator('form[id^="grid-"]');
  // 加入器材可複選（依識別碼或名稱勾選），有耗材的群組加入主件、耗材兩列。
  const openPicker = async scope => {
    const picker = scope.locator('[data-group-picker]');
    if (!await picker.evaluate(node => node.open)) await picker.locator('summary').click();
    return picker;
  };
  const pickGroups = async (scope, ...names) => {
    const picker = await openPicker(scope);
    for (const name of names) await (name.startsWith('group-') ? picker.locator('[data-pick-group="' + name + '"]') : picker.getByRole('checkbox', { name, exact: true })).first().check();
    await picker.getByRole('button', { name: '加入勾選（' + names.length + '）' }).click();
  };
  // 系統分級可直接新增器材（加入大清冊）與品項，不必先到器材主清冊；未儲存的內容保留。
  await (await openPicker(kitGrid)).getByRole('button', { name: '＋ 新增器材…' }).click();
  const quick = page.locator('#quick-dialog');
  await quick.getByLabel('名稱（例如軟式擔架）').fill('模擬軟式擔架');
  await quick.getByLabel('計量單位（例如個、件、公尺）').fill('個');
  await quick.getByLabel('繩索救援', { exact: true }).uncheck();
  await quick.getByRole('button', { name: '建立器材' }).click();
  await status('已新增器材「模擬軟式擔架」。已加入 1 列，填好各級數量後按「儲存大清冊」。');
  const stretcherRow = kitGrid.locator('tr[data-row]').filter({ hasText: '模擬軟式擔架' });
  await stretcherRow.locator('[name="q1"]').fill('1');
  await stretcherRow.getByRole('button', { name: '＋ 新增品項' }).click();
  await quick.getByLabel('品牌', { exact: true }).fill('模擬庚牌');
  await quick.getByLabel('型號', { exact: true }).fill('S-1');
  await quick.getByLabel('參考單價（元）').fill('8000');
  await quick.getByRole('button', { name: '建立品項' }).click();
  await status('已新增品項「模擬庚牌 S-1」。');
  await stretcherRow.getByText('品項：模擬庚牌 S-1').waitFor();
  assert.equal(await stretcherRow.locator('[name="q1"]').inputValue(), '1');
  // 在大清冊直接設定耗材：該列改為主件、耗材兩列，沿用原數量並可分開調整。
  await stretcherRow.getByRole('button', { name: '＋ 設定耗材（主件與耗材分開設數量）' }).click();
  await quick.getByLabel('主件', { exact: true }).fill('模擬擔架本體');
  await quick.getByLabel('耗材／配件項目').fill('模擬固定帶');
  await quick.getByLabel('耗材／配件計量單位').fill('條');
  await quick.getByRole('button', { name: '儲存耗材設定' }).click();
  await status('已改為主件、耗材分列，請調整各級數量後按「儲存大清冊」。');
  const stretcherBase = kitGrid.locator('tr[data-row][data-scope="BASE"]').filter({ hasText: '模擬軟式擔架｜主件：模擬擔架本體' });
  const stretcherRefill = kitGrid.locator('tr[data-row][data-scope="REFILL"]').filter({ hasText: '模擬軟式擔架｜耗材：模擬固定帶' });
  assert.equal(await stretcherBase.locator('[name="q1"]').inputValue(), '1');
  assert.equal(await stretcherRefill.locator('[name="q1"]').inputValue(), '1');
  await stretcherRefill.locator('[name="q3"]').fill('6');
  assert.equal(await stretcherBase.locator('[name="q3"]').inputValue(), '0');
  await stretcherBase.getByRole('button', { name: '移除' }).click();
  await stretcherRefill.getByRole('button', { name: '移除' }).click();
  // 有耗材的器材直接選取時，一次加入主件與耗材兩列。
  await pickGroups(kitGrid, '模擬軟式擔架');
  assert.equal(await kitGrid.locator('tr[data-row]').filter({ hasText: '模擬軟式擔架｜' }).count(), 2);
  await stretcherBase.getByRole('button', { name: '移除' }).click();
  await stretcherRefill.getByRole('button', { name: '移除' }).click();
  // 一次複選多個器材加入；不是以長度計量的器材（例如鉤環以「個」計）不出現每條長度與顏色代號。
  const searchPicker = await openPicker(kitGrid);
  await searchPicker.getByRole('searchbox', { name: '搜尋器材' }).fill('備用');
  assert.deepEqual([...new Set(await searchPicker.locator('[data-pick-name]:visible').evaluateAll(entries => entries.map(entry => entry.dataset.pickName)))], ['模擬備用鉤環']);
  await searchPicker.getByRole('searchbox', { name: '搜尋器材' }).fill('');
  await pickGroups(kitGrid, 'group-carabiner', '模擬備用鉤環');
  await status('已加入 2 列，填好各級數量後按「儲存大清冊」。');
  const hookRow = kitGrid.locator('tr[data-group="group-carabiner"]');
  await hookRow.getByRole('button', { name: '＋ 進階設定（依人數、備註）' }).click();
  assert.equal(await hookRow.locator('[name="length"], [name="colorCoded"]').count(), 0);
  await hookRow.locator('[name="basis"]').waitFor();
  await hookRow.getByRole('button', { name: '移除' }).click();
  // 啟用「尺寸」的群組只出現尺寸，沒有每條長度與顏色代號；同一群組可依尺寸分列。
  const sizeRow = kitGrid.locator('tr[data-row]').filter({ hasText: '模擬備用鉤環' });
  await sizeRow.getByRole('button', { name: '＋ 進階設定（尺寸、依人數、備註）' }).click();
  assert.equal(await sizeRow.locator('[name="length"], [name="colorCoded"]').count(), 0);
  await sizeRow.getByLabel('尺寸').fill('L');
  await sizeRow.getByRole('button', { name: '移除' }).click();
  await pickGroups(kitGrid, 'group-rope');
  const ropeRow = kitGrid.locator('tr[data-group="group-rope"]');
  for (const [level, value] of [['q1', '2'], ['q2', '2'], ['q3', '4']]) await ropeRow.locator('[name="' + level + '"]').fill(value);
  await ropeRow.getByRole('button', { name: '＋ 進階設定（每條長度、顏色代號、依人數、備註）' }).click();
  await ropeRow.locator('[name="basis"]').selectOption('ACTUAL');
  assert.match(await ropeRow.locator('td[data-level="1"] .basis-note').textContent(), /每 1 人 2 公尺/);
  await ropeRow.locator('[name="basis"]').selectOption('');
  await ropeRow.locator('[name="length"]').fill('50');
  await ropeRow.locator('[name="colorCoded"]').check();
  assert.equal(await ropeRow.locator('td[data-level="3"] .code-chip').allTextContents().then(codes => codes.join('')), '1234');
  assert.match(await ropeRow.locator('td[data-level="1"] .piece-note').textContent(), /50 公尺 × 2 條＝100 公尺/);
  // 組合：一個組合只有一種內容時，直接在大清冊列出每組內容，不必另建選項。
  await kitGrid.getByRole('button', { name: '＋ 加入組合' }).click();
  const liftRow = kitGrid.locator('tr.set-row');
  await liftRow.locator('[name="name"]').fill('提拉組合');
  for (const [level, value] of [['q1', '0'], ['q2', '1'], ['q3', '2']]) await liftRow.locator('[name="' + level + '"]').fill(value);
  // 每組內容只有一個共用的「＋ 加入器材（可複選）」，勾選後加入，列上只顯示器材名稱。
  assert.equal(await liftRow.locator('[data-equipment-search]').count(), 1);
  const liftPicker = liftRow.locator('[data-item-picker]');
  await pickItems(liftPicker, 'group-pulley');
  assert.equal(await liftRow.locator('.set-list .part-row-name').innerText(), '繩索救援滑輪\n個');
  assert.equal(await liftPicker.evaluate(node => node.open), false);
  assert.equal(await page.evaluate(() => document.activeElement?.name), 'setQty');
  await liftRow.locator('[name="setQty"]').fill('3');
  await liftPicker.locator('summary').click();
  await liftPicker.locator('[data-pick-group="group-pulley"]').first().locator('xpath=..').getByText('已在清單').waitFor();
  await pickItems(liftPicker, 'group-pulley');
  await status('已在清單中：繩索救援滑輪，請直接修改數量。');
  assert.equal(await liftRow.locator('.set-list .part-row').count(), 1);
  const liftDetail = liftRow.locator('td[data-level="3"] .kit-item-list li');
  assert.deepEqual(await liftDetail.allTextContents(), ['繩索救援滑輪 ×6']);
  // 組合內容選有耗材的器材時，主件、耗材分開兩個數量；可改為全套。
  await pickItems(liftPicker, '模擬軟式擔架');
  assert.equal(await liftRow.locator('[data-equipment-search]').count(), 1);
  await liftRow.getByLabel('模擬軟式擔架｜耗材：模擬固定帶每組數量').fill('3');
  assert.deepEqual(await liftDetail.allTextContents(), ['繩索救援滑輪 ×6', '模擬軟式擔架｜主件：模擬擔架本體 ×2', '模擬軟式擔架｜耗材：模擬固定帶 ×6']);
  await liftRow.getByRole('button', { name: '改為全套（同一數量）' }).click();
  assert.deepEqual(await liftDetail.allTextContents(), ['繩索救援滑輪 ×6', '模擬軟式擔架 ×6']);
  await liftRow.locator('.set-list .part-row').last().getByRole('button', { name: '移除' }).click();
  // 器材列可用右鍵（手機長按、或「⋯」按鈕）選單併入組合；每組數量依各級數量÷組合組數換算。
  await pickGroups(kitGrid, 'group-carabiner');
  const hookRow2 = kitGrid.locator('tr[data-group="group-carabiner"]');
  await hookRow2.locator('[name="q2"]').fill('2');
  await hookRow2.locator('[name="q3"]').fill('4');
  await hookRow2.locator('.row-title').click({ button: 'right' });
  await page.getByRole('menuitem', { name: '併入組合「提拉組合」' }).click();
  await status('已將「繩索救援鉤環」併入組合「提拉組合」，按「儲存大清冊」後生效。');
  assert.equal(await hookRow2.count(), 0);
  const mergedHook = liftRow.locator('.set-list .part-row').filter({ has: page.locator('[data-item-group][value="group-carabiner"]') });
  assert.equal(await mergedHook.getByRole('spinbutton', { name: '數量' }).inputValue(), '2');
  // 組合內容可調整順序：↑ ↓ 按鈕或在 ⠿ 上按上下鍵。
  const setOrder = () => liftRow.locator('.set-list [data-item-group]').evaluateAll(fields => fields.map(field => field.value));
  assert.deepEqual(await setOrder(), ['group-pulley', 'group-carabiner']);
  await mergedHook.getByRole('button', { name: '上移' }).click();
  assert.deepEqual(await setOrder(), ['group-carabiner', 'group-pulley']);
  await mergedHook.locator('[data-item-drag]').press('ArrowDown');
  assert.deepEqual(await setOrder(), ['group-pulley', 'group-carabiner']);
  await mergedHook.getByRole('button', { name: '移除' }).click();
  // 等級定義：說明各級代表的能力，隨大清冊一起儲存。
  await kitGrid.getByLabel('第三級定義').fill('模擬：可執行長距離橫渡');
  // 複選加入後未填數量（各級皆為 0）的新列略過不存，其他內容照常儲存。
  await pickGroups(kitGrid, 'group-carabiner');
  await kitGrid.getByRole('button', { name: '儲存大清冊' }).click();
  await status('大清冊已儲存。未填數量的 1 列沒有加入：繩索救援鉤環。');
  // 儲存後回到檢視模式：精簡列表，沒有輸入欄位、拖曳把手與刪除按鈕。
  const kitCard = page.locator('details.kit-grid-card');
  assert.equal(await kitCard.locator('input, select, [data-row-drag]').count(), 0);
  assert.equal(await kitCard.getByRole('button', { name: '刪除' }).count(), 0);
  const viewSet = page.locator('tr.set-row', { hasText: '提拉組合' });
  await viewSet.locator('.set-items li').getByText('繩索救援滑輪').waitFor();
  assert.deepEqual(await viewSet.locator('.set-items .kit-item-quantity').allTextContents(), ['×3']);
  assert.equal(await viewSet.locator('.tag', { hasText: '擇一' }).count(), 0);
  assert.equal((await viewSet.locator('td[data-level="3"]').innerText()).replace(/\s+/g, ' '), '2 組 繩索救援滑輪 ×6');
  assert.equal(await page.locator('tr.option-row').count(), 0);
  assert.match(await page.locator('tr[data-group="group-rope"] td[data-level="3"]').innerText(), /^4 條/);
  await page.locator('details.kit-grid-card > summary').click();
  assert.equal(await page.locator('form[id^="grid-"]').isVisible(), false);
  await page.locator('details.kit-grid-card > summary').click();
  assert.equal(await page.locator('form[id^="grid-"]').isVisible(), true);
  assert.equal(await kitCard.locator('tr.level-def td[data-level="3"]').textContent(), '模擬：可執行長距離橫渡');
  // 每套估算價格：主繩 2 條 × 50 = 100 公尺，單價 9,500～10,200 元；第一級不含提拉組合。
  assert.equal(await kitCard.locator('tr.price-row td[data-level="1"] .price-range').textContent(), 'NT$ 950,000～1,020,000');
  // 第三級：主繩 200 公尺 ×（9,500～10,200）＋提拉組合 2 組 × 滑輪 3 個 × 2,500 元。
  assert.equal(await kitCard.locator('tr.price-row td[data-level="3"] .price-range').textContent(), 'NT$ 1,915,000～2,055,000');
  await kitCard.getByRole('button', { name: '編輯', exact: true }).click();
  // 編輯模式各列預設收合，只顯示名稱、摘要與數量；點列名才展開該列。
  const ropeGridRow = page.locator('tr[data-group="group-rope"]');
  assert.equal(await ropeGridRow.locator('[name="length"]').isVisible(), false);
  assert.equal(await ropeGridRow.locator('.level-value').first().textContent(), '2 條');
  assert.match(await ropeGridRow.locator('.row-summary').textContent(), /每條 50 公尺・顏色代號/);
  await ropeGridRow.locator('[data-row-toggle]').click();
  assert.equal(await ropeGridRow.locator('[name="length"]').isVisible(), true);
  assert.equal(await page.locator('tr.set-row [name="setQty"]').isVisible(), false);
  await ropeGridRow.locator('[data-row-toggle]').click();
  assert.equal(await ropeGridRow.locator('[name="length"]').isVisible(), false);
  // 點收合列的數量直接展開並選取該級輸入框。
  await ropeGridRow.locator('td[data-level="2"]').click();
  assert.equal(await ropeGridRow.locator('[name="q2"]').evaluate(field => field === document.activeElement), true);
  assert.equal(await page.locator('tr[data-group="group-rope"] [name="q3"]').inputValue(), '4');
  assert.equal(await page.locator('tr[data-group="group-rope"] [name="length"]').inputValue(), '50');
  assert.equal(await page.locator('tr.set-row [name="setQty"]').inputValue(), '3');
  // 有每條長度、顏色代號的器材列也能併入組合：設定隨器材帶進組合內容，每組 1 條、組數沿用各級條數。
  await ropeGridRow.locator('.row-title').click({ button: 'right' });
  await page.getByRole('menuitem', { name: '＋ 建立新組合（含此項）' }).click();
  const ropeSet = page.locator('tr.set-row').filter({ has: page.locator('.set-list [data-item-group][value="group-rope"]') });
  assert.equal(await ropeSet.locator('[name="setLength"]').inputValue(), '50');
  assert.equal(await ropeSet.locator('[name="setColor"]').isChecked(), true);
  assert.deepEqual(await ropeSet.locator('td[data-level="3"] .kit-item-list li').allTextContents(), ['繩索救援繩（每條 50 公尺、顏色代號） ×4 條']);
  await ropeSet.locator('[name="setLength"]').fill('100');
  assert.deepEqual(await ropeSet.locator('td[data-level="3"] .kit-item-list li').allTextContents(), ['繩索救援繩（每條 100 公尺、顏色代號） ×4 條']);
  // 依人數配發的器材列仍不能併入，並指出是哪一列、該怎麼改。
  await page.getByRole('button', { name: '取消', exact: true }).last().click();
  await kitCard.getByRole('button', { name: '編輯', exact: true }).click();
  await ropeGridRow.locator('[data-row-toggle]').click();
  await ropeGridRow.locator('[name="basis"]').selectOption('ACTUAL');
  await ropeGridRow.locator('.row-title').click({ button: 'right' });
  await page.getByRole('menuitem', { name: '＋ 建立新組合（含此項）' }).click();
  await page.getByRole('status').getByText('「繩索救援繩」設了依人數配發，無法併入組合。', { exact: false }).waitFor();
  // 錯誤提示點一下即關閉，不擋住下方按鈕。
  await page.locator('#notice').click();
  assert.equal(await page.locator('#notice').isHidden(), true);
  await page.getByRole('button', { name: '取消', exact: true }).last().click();
  await kitCard.getByRole('button', { name: '編輯', exact: true }).click();
  // 組合與擇一組合同一種編輯方式：按「＋ 新增替代選項（改為擇一）」在同一列多一個選項區塊，加入器材的方式與每組內容相同，隨大清冊一起儲存。
  const liftEdit = page.locator('tr.set-row');
  await liftEdit.locator('[data-row-toggle]').click();
  await liftEdit.getByRole('button', { name: '＋ 新增替代選項（改為擇一）' }).click();
  const optionBlocks = liftEdit.locator('[data-option-block]');
  assert.equal(await optionBlocks.count(), 2);
  assert.equal(await optionBlocks.first().locator('[name="optionName"]').inputValue(), '提拉組合');
  assert.equal(await liftEdit.locator('.row-title .tag.kind').textContent(), '擇一');
  assert.equal(await page.evaluate(() => document.activeElement?.name), 'optionName');
  await optionBlocks.first().locator('[name="optionName"]').fill('選項一');
  const second = optionBlocks.nth(1);
  await second.locator('[name="optionName"]').fill('選項二');
  // 一次勾選多個器材加入選項內容，依勾選先後加入。
  await pickItems(second.locator('[data-item-picker]'), 'group-pulley', 'group-carabiner');
  await status('已加入 2 項器材，請填每組數量。');
  assert.deepEqual(await second.locator('[data-item-group]').evaluateAll(fields => fields.map(field => field.value)), ['group-pulley', 'group-carabiner']);
  await second.locator('[name="setQty"]').first().fill('2');
  await second.locator('[name="setQty"]').nth(1).fill('2');
  // 選項內容也可直接新增清單中沒有的器材，已填的內容保留。
  await second.locator('[data-item-picker] summary').click();
  await second.getByRole('button', { name: '＋ 新增器材…' }).click();
  await quick.getByLabel('名稱（例如軟式擔架）').fill('模擬選項新器材');
  await quick.getByLabel('計量單位（例如個、件、公尺）').fill('條');
  await quick.getByRole('button', { name: '建立器材' }).click();
  const createdItem = second.locator('.part-row', { hasText: '模擬選項新器材' });
  await createdItem.waitFor();
  assert.equal(await second.locator('[name="optionName"]').inputValue(), '選項二');
  assert.deepEqual(await second.locator('[name="setQty"]').evaluateAll(fields => fields.map(field => field.value)), ['2', '2', '1']);
  assert.equal(await page.evaluate(() => document.activeElement?.name), 'setQty');
  await createdItem.getByRole('button', { name: '移除' }).click();
  // 各級明細依選項分列，改組數即時更新。
  const liftLevel = () => liftEdit.locator('td[data-level="3"] .set-detail').innerText().then(value => value.replace(/\s+/g, ' ').trim());
  assert.match(await liftLevel(), /選項二 繩索救援滑輪 ×4 繩索救援鉤環 ×4$/);
  await liftEdit.locator('[name="q3"]').fill('3');
  assert.match(await liftLevel(), /選項二 繩索救援滑輪 ×6 繩索救援鉤環 ×6$/);
  await liftEdit.locator('[name="q3"]').fill('2');
  await kitGrid.getByRole('button', { name: '儲存大清冊' }).click();
  await status('大清冊已儲存。');
  const optionRow = page.locator('tr.option-row', { hasText: '選項二' });
  const optionLevel = optionRow.locator('[data-level="3"] .kit-item-list li');
  assert.deepEqual(await optionLevel.allTextContents(), ['繩索救援滑輪 ×4', '繩索救援鉤環 ×4']);
  await page.locator('tr.choice-row .tag', { hasText: '擇一' }).waitFor();
  // 再次編輯：擇一組合同樣以選項區塊編輯（不另開選項表單）。
  await kitCard.getByRole('button', { name: '編輯', exact: true }).click();
  assert.deepEqual(await page.locator('tr.set-row [name="optionName"]').evaluateAll(fields => fields.map(field => field.value)), ['選項一', '選項二']);
  const order = () => page.locator('form[id^="grid-"] tr[data-row]').evaluateAll(rows => rows.map(row => row.dataset.group || 'choice'));
  assert.deepEqual(await order(), ['group-rope', 'choice']);
  await page.locator('tr[data-group="group-rope"] [data-row-drag]').hover();
  await page.mouse.down();
  const tableEnd = await page.locator('form[id^="grid-"] tbody tr').last().boundingBox();
  await page.mouse.move(tableEnd.x + 60, tableEnd.y + tableEnd.height - 4, { steps: 10 });
  await page.mouse.up();
  await status('新的順序已儲存。');
  assert.deepEqual(await order(), ['choice', 'group-rope']);
  await page.locator('tr[data-group="group-rope"] [data-row-drag]').focus();
  await page.keyboard.press('ArrowUp');
  await status('新的順序已儲存。');
  assert.deepEqual(await order(), ['group-rope', 'choice']);
  await kitCard.getByRole('button', { name: '取消', exact: true }).click();
  await page.locator('tr.choice-row .tag', { hasText: '擇一' }).waitFor();
  assert.equal(await kitCard.locator('input, select').count(), 0);
  assert.deepEqual(await optionLevel.allTextContents(), ['繩索救援滑輪 ×4', '繩索救援鉤環 ×4']);
  // 有耗材的器材：一個群組設定主件與耗材，器材另填主件與耗材單價。
  await nav('器材主清冊');
  await page.getByRole('button', { name: '＋ 新增器材' }).click();
  const catalogForm = page.locator('#catalog-form');
  await catalogForm.getByLabel('名稱').fill('模擬封箱膠帶');
  await catalogForm.getByLabel('計量單位', { exact: true }).fill('個');
  assert.equal(await catalogForm.locator('.refill-area').isHidden(), true);
  await catalogForm.locator('[name="hasRefill"]').check();
  await catalogForm.getByLabel('主件', { exact: true }).fill('膠帶台');
  await catalogForm.getByLabel('耗材／配件項目').fill('膠帶');
  await catalogForm.getByLabel('耗材／配件計量單位').fill('捲');
  await catalogForm.getByRole('button', { name: '新增', exact: true }).click();
  await status('清冊已儲存。');
  await page.getByText('主件：膠帶台；耗材：膠帶', { exact: true }).waitFor();
  // 一項器材可有多種耗材（例如軍刀鋸：鋸片、電池）；電池類耗材由品項以下拉選單指定電池種類。
  await page.getByRole('button', { name: '＋ 新增器材' }).click();
  await catalogForm.getByLabel('名稱').fill('模擬軍刀鋸');
  await catalogForm.getByLabel('計量單位', { exact: true }).fill('支');
  await catalogForm.locator('[name="hasRefill"]').check();
  await catalogForm.getByLabel('主件', { exact: true }).fill('鋸機');
  await catalogForm.getByLabel('耗材／配件項目').fill('鋸片');
  await catalogForm.getByRole('button', { name: '＋ 新增耗材或配件' }).click();
  await catalogForm.getByLabel('耗材／配件項目').nth(1).fill('電池');
  await catalogForm.getByLabel('耗材／配件計量單位').nth(1).fill('顆');
  await catalogForm.locator('[name="consumableBattery"]').nth(1).selectOption('1');
  await catalogForm.getByRole('button', { name: '新增', exact: true }).click();
  await status('清冊已儲存。');
  await page.getByText('主件：鋸機；耗材：鋸片、電池', { exact: true }).waitFor();
  // 配件：平常隨主件購買，遺失時可單獨補買（例如油壓三合一的延長管）。
  await page.getByRole('button', { name: '＋ 新增器材' }).click();
  await catalogForm.getByLabel('名稱').fill('模擬油壓三合一');
  await catalogForm.getByLabel('計量單位', { exact: true }).fill('組');
  await catalogForm.locator('[name="hasRefill"]').check();
  await catalogForm.getByLabel('主件', { exact: true }).fill('本體');
  await catalogForm.getByLabel('耗材／配件項目').fill('延長管');
  await catalogForm.locator('[name="consumableBattery"]').selectOption('A');
  await catalogForm.getByRole('button', { name: '新增', exact: true }).click();
  await status('清冊已儲存。');
  await page.getByText('主件：本體；配件：延長管', { exact: true }).waitFor();
  // 整張表編輯：按「編輯整張表」後格子都可輸入；Enter 跳到下一列同一欄、Esc 還原；錯誤一次列出且不送出；「儲存」一次存檔。
  const expandAll = async (context = page) => { const button = context.getByRole('button', { name: '全部展開品項' }); if (await button.count()) await button.click(); };
  await expandAll();
  await page.getByRole('button', { name: '編輯整張表' }).click();
  const sheetRows = page.locator('tr.model-row[data-parent="group-light"]');
  const firstSpec = sheetRows.nth(0).locator('[data-key="spec"]');
  const originalSpec = await firstSpec.inputValue();
  const secondSpec = sheetRows.nth(1).locator('[data-key="spec"]');
  const secondOriginal = await secondSpec.inputValue();
  await firstSpec.fill('模擬表格規格');
  await firstSpec.press('Enter');
  assert.equal(await secondSpec.evaluate(field => field === document.activeElement), true);
  assert.equal(await sheetRows.nth(0).locator('td.changed').count(), 1);
  await secondSpec.fill('暫時的值');
  await secondSpec.press('Escape');
  assert.equal(await secondSpec.inputValue(), secondOriginal);
  // 群組名稱也在同一張表直接修改。
  const lightName = page.locator('.group-table [data-edit="Groups"][data-entity="group-light"][data-key="note"]');
  await lightName.fill('模擬表格備註');
  const sheetFields = ['brand', 'model', 'name'].map(key => sheetRows.nth(0).locator('[data-key="' + key + '"]'));
  const sheetOriginals = await Promise.all(sheetFields.map(field => field.inputValue()));
  for (const field of sheetFields) await field.fill('');
  await sheetFields[2].press('Tab');
  await page.getByRole('status').getByText(/請填品牌與型號/).waitFor();
  assert.equal(await sheetRows.nth(0).locator('[aria-invalid="true"]').count(), 3);
  await page.getByRole('button', { name: '儲存', exact: true }).click();
  await page.getByRole('status').getByText(/^請先修正：品項「.+」請填品牌與型號/).waitFor();
  assert.equal(await page.locator('[data-edit-count]').textContent(), '已修改 2 列，尚未儲存');
  for (const [index, field] of sheetFields.entries()) await field.fill(sheetOriginals[index]);
  await page.getByRole('button', { name: '儲存', exact: true }).click();
  await status('已儲存 2 列修改。');
  await page.getByText('模擬表格規格', { exact: true }).waitFor();
  await page.getByText('模擬表格備註', { exact: true }).waitFor();
  assert.equal(await page.locator('.group-table [data-edit]').count(), 0);
  await page.getByRole('button', { name: '編輯整張表' }).click();
  await firstSpec.fill(originalSpec);
  await lightName.fill('');
  await page.getByRole('button', { name: '儲存', exact: true }).click();
  await status('已儲存 2 列修改。');
  // 整張表編輯時直接插入新列：新增器材與它的品項；Enter 在最後一個新列再加一列；錯誤一次列出；空白的新列不儲存。
  await page.getByRole('button', { name: '編輯整張表' }).click();
  await page.getByRole('button', { name: '＋ 在「照明」新增器材列' }).click();
  await page.locator(':focus').fill('模擬表格新器材');
  const newGroupRow = page.locator('.group-table tr.new-row[data-catalog-group]');
  await newGroupRow.locator('[data-key="measure"]').fill('具');
  assert.equal(await newGroupRow.locator('[data-key="tag"]').inputValue(), '照明');
  await page.getByRole('button', { name: '在「新器材」新增品項列' }).click();
  await page.locator(':focus').fill('模擬表格牌');
  const newItems = page.locator('tr.model-row.new-row[data-parent^="new-"]');
  await newItems.nth(0).locator('[data-key="model"]').fill('NT-1');
  await newItems.nth(0).locator('[data-key="price"]').fill('500');
  await newItems.nth(0).locator('[data-key="price"]').press('Enter');
  assert.equal(await newItems.count(), 2);
  assert.equal(await newItems.nth(1).locator('[data-key="price"]').evaluate(field => field === document.activeElement), true);
  await page.locator(':focus').fill('600');
  await page.getByRole('button', { name: '＋ 新增器材列' }).click();
  await page.getByText('已修改 3 列（新增 3 列），尚未儲存').waitFor();
  await page.getByRole('button', { name: '儲存', exact: true }).click();
  await page.getByRole('status').getByText(/新品項「未填名稱」請填品牌與型號/).waitFor();
  await newItems.nth(1).getByRole('button', { name: '移除這一列新增的資料' }).click();
  await page.getByRole('button', { name: '儲存', exact: true }).click();
  await status('已儲存 2 列（新增 2 列）。');
  await page.locator('.group-table tr[data-equipment]', { hasText: '模擬表格牌 NT-1' }).waitFor();
  assert.equal(await page.locator('.group-table tr[data-catalog-group]', { hasText: '模擬表格新器材' }).count(), 1);
  await page.getByRole('button', { name: '＋ 新增品項' }).click();
  await catalogForm.getByRole('button', { name: '未設標籤' }).click();
  await catalogForm.getByLabel('模擬封箱膠帶').check();
  await catalogForm.locator('[name="name"]').fill('模擬膠帶組');
  await catalogForm.locator('[name="brand"]').fill('模擬戊牌');
  await catalogForm.locator('[name="model"]').fill('T-1');
  // 種類：單價 1 萬元以上自動為財產並鎖定選單；未滿 1 萬元不能選財產。
  await catalogForm.locator('[name="price"]').fill('12000');
  assert.equal(await catalogForm.locator('[name="category"]').inputValue(), 'PROPERTY');
  assert.equal(await catalogForm.locator('[name="category"]').isDisabled(), true);
  await catalogForm.locator('[name="price"]').fill('300');
  assert.equal(await catalogForm.locator('[name="category"]').isDisabled(), false);
  assert.equal(await catalogForm.locator('[name="category"] option[value="PROPERTY"]').evaluate(option => option.disabled), true);
  await catalogForm.locator('[name="category"]').selectOption('CONSUMABLE');
  await catalogForm.locator('[name="basePrice"]').fill('220');
  await catalogForm.locator('[name="refillPrice"]').fill('80');
  await catalogForm.getByRole('button', { name: '新增', exact: true }).click();
  await status('清冊已儲存。');
  await page.getByText('主件 NT$ 220　膠帶 NT$ 80').waitFor();
  // 軍刀鋸品項：編輯時各耗材分開填單價，電池以下拉選單選種類；名稱寫法不同但相同的電池種類不可重複新增。
  await page.getByRole('button', { name: '＋ 新增品項' }).click();
  await catalogForm.getByRole('button', { name: '未設標籤' }).click();
  await catalogForm.getByLabel('模擬軍刀鋸').check();
  await catalogForm.locator('[name="brand"]').fill('模擬戊牌');
  await catalogForm.locator('[name="model"]').fill('SAW-1');
  await catalogForm.locator('[name="price"]').fill('9000');
  await catalogForm.locator('[name="category"]').selectOption('DURABLE');
  await catalogForm.getByRole('button', { name: '新增', exact: true }).click();
  await status('清冊已儲存。');
  const sawModel = page.locator('.group-table tr[data-equipment]', { hasText: 'SAW-1' });
  await sawModel.getByRole('button', { name: '更多設定' }).click();
  const sawEdit = page.locator('tr', { has: page.locator('[form="row-edit"][name="brand"]') });
  await sawEdit.getByLabel('鋸片參考單價（元，選填）').fill('300');
  await sawEdit.getByLabel('電池參考單價（元，選填）').fill('2400');
  await sawEdit.getByLabel('電池種類').selectOption('__new_battery__');
  await quick.getByLabel('電池種類名稱').fill('模擬甲牌18v  鋰電池');
  await quick.getByRole('button', { name: '新增電池種類' }).click();
  await quick.getByText('已有相同的電池種類「模擬甲牌 18V 鋰電池」，請直接選用。').waitFor();
  await quick.getByRole('button', { name: '取消' }).click();
  await sawEdit.getByLabel('電池種類').selectOption({ label: '模擬甲牌 18V 鋰電池' });
  await sawEdit.getByRole('button', { name: '儲存' }).click();
  await status('清冊已儲存。');
  await sawModel.getByText('鋸片 NT$ 300　電池 NT$ 2,400（模擬甲牌 18V 鋰電池）').waitFor();
  const batteryFold = page.locator('details[data-fold="batteries"]');
  if (!await batteryFold.evaluate(node => node.open)) await batteryFold.locator('summary').click();
  await batteryFold.getByRole('row').filter({ hasText: '模擬甲牌 18V 鋰電池' }).getByText('模擬戊牌 SAW-1').waitFor();
  // 副廠器材只填名稱與規格；品牌型號與名稱都沒填時拒絕。
  await page.getByRole('button', { name: '＋ 新增品項' }).click();
  await catalogForm.locator('[name="spec"]').fill('48 mm × 40 m');
  await catalogForm.getByRole('button', { name: '新增', exact: true }).click();
  await status('請填寫品牌與型號；副廠或沒有正式品牌型號時，請填寫名稱。');
  await catalogForm.locator('[name="name"]').fill('模擬副廠膠帶');
  await catalogForm.getByRole('button', { name: '新增', exact: true }).click();
  await status('清冊已儲存。');
  const genericRow = page.locator('.group-table tr[data-equipment]', { hasText: '模擬副廠膠帶' });
  assert.equal(await genericRow.locator('.item-name').textContent(), '模擬副廠膠帶');
  await genericRow.getByText('48 mm × 40 m').waitFor();
  const tapeRow = page.locator('.group-table tr[data-equipment]', { hasText: '模擬膠帶組' });
  // 有品牌型號時第一行為品牌＋型號，名稱在第二行。
  assert.equal(await tapeRow.locator('.item-name').textContent(), '模擬戊牌 T-1');
  await tapeRow.locator('.tag', { hasText: '物品－消耗品' }).waitFor();
  // 型號名稱與「廠商＋型號」分兩行。
  const nameBox = await tapeRow.locator('.item-name').boundingBox();
  const specBox = await tapeRow.locator('.item-spec').first().boundingBox();
  assert.ok(specBox.y >= nameBox.y + nameBox.height - 1, '型號名稱與廠商型號應分兩行');
  // 器材表上方的標籤篩選：只顯示該標籤的器材。
  const groupPanel = page.locator('section.panel', { has: page.getByRole('heading', { name: '器材與品項', exact: true }) });
  await groupPanel.getByRole('button', { name: '照明', exact: true }).click();
  const filteredTags = await groupPanel.locator('tr[data-catalog-group]').evaluateAll(rows => rows.map(row => row.cells[1].textContent));
  assert.ok(filteredTags.length && filteredTags.every(value => value.includes('照明')), '篩選後只顯示照明器材：' + filteredTags.join('／'));
  // 在器材列展開品項並直接新增品項。
  const lightFold = groupPanel.locator('[data-model-fold="group-light"]');
  const lightCount = Number(await lightFold.locator('.count').textContent());
  if (await lightFold.getAttribute('aria-expanded') !== 'true') await lightFold.click();
  await groupPanel.getByRole('button', { name: '新增「個人照明」的品項' }).click();
  await page.locator('#quick-form [name="brand"]').fill('模擬器材表牌');
  await page.locator('#quick-form [name="model"]').fill('Q-1');
  await page.locator('#quick-form').getByRole('button', { name: '建立品項' }).click();
  await status('已新增品項「模擬器材表牌 Q-1」。');
  const quickRow = groupPanel.locator('tr.model-row[data-parent="group-light"]', { hasText: '模擬器材表牌 Q-1' });
  await quickRow.waitFor();
  assert.equal(Number(await lightFold.locator('.count').textContent()), lightCount + 1);
  await quickRow.getByRole('button', { name: '刪除' }).click();
  await status('品項已刪除。');
  await groupPanel.getByRole('button', { name: '清除篩選' }).click();
  await nav('建議配發量');
  const rec = page.locator('#recommendation-form');
  await rec.getByLabel('消防單位').selectOption('unit-east');
  await rec.locator('[name="target"]').selectOption('group:group-rope');
  await rec.getByLabel('建議配發量').fill('3');
  await rec.getByRole('button', { name: '儲存建議量' }).click();
  await status('建議配發量已儲存。');
  // 建議配發大清冊：單位為列、系統為欄，編輯模式改等級後一次儲存；系統不出現在下方器材表單。
  assert.equal(await rec.locator('[name="target"] option[value^="kit:"]').count(), 0);
  const recBoard = page.locator('.rec-board-panel');
  assert.equal(await recBoard.locator('select').count(), 0);
  await pageSearch('recommendations').fill('提拉組合');
  await recBoard.getByRole('columnheader', { name: '模擬繩索救援系統' }).waitFor();
  await pageSearch('recommendations').clear();
  await recBoard.getByRole('button', { name: '編輯等級' }).click();
  const eastLevel = recBoard.getByLabel('模擬東區分隊－模擬繩索救援系統建議等級');
  await eastLevel.selectOption('3');
  assert.equal(await eastLevel.evaluate(field => field.closest('td').dataset.level), '3');
  await recBoard.getByLabel('模擬西區分隊－模擬繩索救援系統建議等級').selectOption('1');
  // 多套：西區第一級 2 套（例如訓練中心可分配多組）。
  await recBoard.getByLabel('模擬西區分隊－模擬繩索救援系統套數').fill('2');
  // 表尾單位數隨編輯即時更新；各系統欄等寬，不隨系統名稱長短改變。
  assert.equal(await recBoard.locator('tfoot td').first().textContent(), '1／0／1');
  const kitWidths = await recBoard.locator('thead th:not(:first-child)').evaluateAll(cells => cells.map(cell => Math.round(cell.getBoundingClientRect().width)));
  assert.ok(kitWidths.every(width => Math.abs(width - kitWidths[0]) <= 1), '系統欄應等寬：' + kitWidths.join(','));
  await recBoard.getByRole('button', { name: '儲存建議等級' }).click();
  await status('建議等級已儲存。');
  assert.deepEqual(await recBoard.locator('tbody tr').evaluateAll(rows => rows.map(row => row.querySelector('th').textContent + ':' + row.querySelector('.lv').textContent)),
    ['模擬東區分隊:3', '模擬西區分隊:1×2']);
  assert.equal(await recBoard.locator('tfoot td').first().textContent(), '1／0／1');
  // 戰力地圖：依所選系統的建議等級顯示不同顏色圓點，可縮放。
  await nav('戰力地圖');
  await page.locator('[name="mapKit"]').selectOption({ label: '模擬繩索救援系統' });
  await page.locator('#fire-map [data-marker="unit-east"][data-level="3"]').waitFor();
  await page.locator('#fire-map [data-marker="unit-west"][data-level="1"]').waitFor();
  assert.equal(await page.locator('#fire-map .map-towns path').count(), 13);
  assert.ok(await page.locator('#fire-map .map-roads path.major').count() >= 3);
  const riverLayer = page.locator('#fire-map [data-map-overlay="river"]');
  const railLayer = page.locator('#fire-map [data-map-overlay="rail"]');
  assert.ok(await riverLayer.locator('path').count() > 10);
  assert.ok(await railLayer.locator('path').count() > 0);
  assert.equal(await riverLayer.isVisible(), true);
  assert.equal(await railLayer.isVisible(), true);
  await page.getByLabel('河流', { exact: true }).uncheck();
  assert.equal(await riverLayer.isVisible(), false);
  assert.equal(await railLayer.isVisible(), true);
  await page.getByLabel('鐵路', { exact: true }).uncheck();
  assert.equal(await railLayer.isVisible(), false);
  const fullBox = await page.locator('#fire-map').getAttribute('viewBox');
  await page.getByRole('button', { name: '花蓮市區' }).click();
  const cityBox = await page.locator('#fire-map').getAttribute('viewBox');
  assert.notEqual(cityBox, fullBox);
  await page.getByLabel('河流', { exact: true }).check();
  assert.equal(await riverLayer.isVisible(), true);
  assert.equal(await railLayer.isVisible(), false);
  assert.equal(await page.locator('#fire-map').getAttribute('viewBox'), cityBox);
  await page.locator('.map-side').getByRole('button', { name: /模擬西區分隊/ }).click();
  await page.locator('.map-info').getByText('模擬西區分隊').waitFor();
  assert.equal(await railLayer.isVisible(), false);
  await page.getByLabel('鐵路', { exact: true }).check();
  assert.equal(await railLayer.isVisible(), true);
  await page.getByRole('button', { name: '全縣' }).click();
  await nav('建議配發量');
  assert.equal(await page.getByRole('button', { name: '帳號與備份' }).count(), 0);

  await page.getByLabel('預覽角色').selectOption('UNIT');
  await nav('現有數量填報');
  // 單位逐項填寫現有數量，系統依建議配發量即時算出缺額。
  await page.getByRole('heading', { name: '填報現有數量：模擬東區分隊' }).waitFor();
  const holding = page.locator('.holding-table');
  const holdingRow = name => holding.getByRole('row').filter({ has: page.locator('th[scope="row"]', { hasText: name }) });
  const pulleyHave = page.getByLabel('繩索救援滑輪現有數量', { exact: true });
  const pulleyGap = holdingRow('繩索救援滑輪選項一（計算中）').locator('[data-holding-gap]');
  assert.equal(await pulleyGap.innerText(), '缺 6\n未填，以 0 計');
  // 擇一組合：每個選項列出自己的應備量；同一器材在各選項都可填寫，數值同步，只算一項修改。
  assert.match(await holdingRow('繩索救援滑輪選項二').innerText(), /4 個\s*此選項差 4/);
  assert.equal(await page.getByText('同一項，在', { exact: false }).count(), 0);
  const pulleyMirror = page.getByLabel('繩索救援滑輪（選項二）現有數量', { exact: true });
  await pulleyMirror.fill('2');
  assert.equal(await pulleyHave.inputValue(), '2');
  assert.equal(await pulleyGap.innerText(), '缺 4');
  await page.getByText('已修改 1 項，尚未儲存').waitFor();
  await page.getByLabel('繩索救援鉤環現有數量', { exact: true }).fill('4');
  await holdingRow('繩索救援鉤環選項二').getByText('此選項已備齊').waitFor();
  // 輸入時即提示錯誤；儲存時一次列出所有錯誤欄位。
  const ropeHave = page.getByLabel('繩索救援繩（每條 50 公尺）現有數量', { exact: true });
  await ropeHave.fill('-1');
  assert.equal(await ropeHave.getAttribute('aria-invalid'), 'true');
  await holdingRow('繩索救援繩（每條 50 公尺）').getByText('請填 0 至 100000 的整數').waitFor();
  await page.getByRole('button', { name: '儲存現有數量' }).click();
  await status('請填 0 至 100000 的整數（沒有請填 0）：繩索救援繩（每條 50 公尺）。');
  await ropeHave.fill('');
  assert.equal(await ropeHave.getAttribute('aria-invalid'), null);
  await page.getByRole('button', { name: '儲存現有數量' }).click();
  await status('已儲存 2 項現有數量，缺額已重新計算。');
  // 選項二較接近備齊（差 2 個滑輪），缺額改以選項二計算。
  await holding.getByText('缺額以目前最接近備齊的「選項二」計算', { exact: false }).waitFor();
  assert.equal(await holdingRow('繩索救援滑輪選項二（計算中）').locator('[data-holding-gap]').innerText(), '缺 2');
  assert.equal(await page.getByLabel('繩索救援滑輪現有數量', { exact: true }).inputValue(), '2');
  await page.getByText('尚未修改').waitFor();
  assert.equal(await page.getByRole('navigation').getByRole('button', { name: '採購選品' }).count(), 0);

  await page.getByLabel('預覽角色').selectOption('PROCUREMENT');
  await nav('採購選品');
  const plan = page.locator('#plan-form');
  await plan.getByLabel('採購案名稱').fill('模擬瀏覽器採購');
  await plan.getByLabel('預算金額（元）').fill('40000');
  await plan.getByRole('button', { name: '建立採購案' }).click();
  await status('採購案已儲存。');
  const item = page.locator('#item-form');
  await item.locator('[name="equipmentId"]').selectOption('group-rope|equipment-rope-a');
  await item.getByLabel('採購數量').fill('2');
  await item.getByRole('button', { name: '儲存選品' }).click();
  await status('選品已儲存。');
  await item.locator('[name="equipmentId"]').selectOption('group-rope|equipment-rope-b');
  await item.getByLabel('採購數量').fill('4');
  await item.getByRole('button', { name: '儲存選品' }).click();
  // 選品可超過預算：預算餘額顯示負數，不阻擋。
  await status('選品已儲存。');
  await page.locator('.metric.over-budget', { hasText: '-NT$ 800' }).waitFor();
  // 選品明細直接修改數量與採購單價；單價留 0 時可一鍵帶入最新價格。
  const ropeQty = page.getByLabel('模擬乙牌 R-200（救援繩）數量');
  await ropeQty.fill('3');
  await ropeQty.press('Enter');
  await status('數量已更新。');
  assert.equal(await page.locator('.metric.over-budget').count(), 0);
  const ropePrice = page.getByLabel('模擬乙牌 R-200（救援繩）採購單價');
  await ropePrice.fill('0');
  await ropePrice.press('Enter');
  await status('採購單價已更新。');
  await page.getByText('最新價格 NT$ 10,200').waitFor();
  await page.getByRole('button', { name: '帶入最新價格', exact: true }).click();
  await status('已帶入最新價格 NT$ 10,200。');
  assert.equal(await page.getByLabel('模擬乙牌 R-200（救援繩）採購單價').inputValue(), '10200');
  await item.locator('[name="equipmentId"]').selectOption('group-rope|equipment-rope-b');
  await item.getByLabel('採購數量').fill('3');
  // 多買 1 條當備品（含在採購數量內）。
  await item.getByLabel('其中備品（多買的部分）').fill('1');
  await item.getByRole('button', { name: '儲存選品' }).click();
  await status('選品已儲存。');
  await page.getByText('其中備品 1', { exact: true }).waitFor();
  assert.equal(await page.locator('section', { has: page.getByRole('heading', { name: /選品明細/ }) }).getByRole('cell', { name: '模擬甲牌 R-100（救援繩）' }).count(), 0);
  // 同一器材可另選只買耗材，單價自動帶入耗材參考單價。
  const tapeOption = await item.locator('[name="equipmentId"] option', { hasText: '模擬膠帶組' }).getAttribute('value');
  await item.locator('[name="equipmentId"]').selectOption(tapeOption);
  assert.equal(await item.getByLabel('採購單價（元）').inputValue(), '300');
  await item.locator('[name="scope"]').selectOption('REFILL');
  assert.equal(await item.getByLabel('採購單價（元）').inputValue(), '80');
  await item.getByLabel('採購數量').fill('10');
  // 採購時即可分配到各單位；分配合計超過採購數量時自動補足。
  await item.locator('#item-dist > summary').click();
  await item.getByLabel('模擬東區分隊數量').fill('6');
  await item.getByLabel('模擬西區分隊數量').fill('5');
  assert.equal(await item.getByLabel('採購數量').inputValue(), '11');
  await item.getByLabel('模擬西區分隊數量').fill('4');
  await item.getByLabel('採購數量').fill('10');
  await item.getByRole('button', { name: '儲存選品' }).click();
  await status('選品已儲存，已分配 2 個單位。');
  await page.locator('.data-table').getByText('模擬戊牌 T-1（模擬膠帶組）（只買耗材：膠帶）').waitFor();
  const purchaseMatrix = page.getByRole('region', { name: '採購分配矩陣' });
  assert.deepEqual(await purchaseMatrix.getByRole('columnheader').allTextContents(), ['採購項目', '模擬東區分隊', '模擬西區分隊']);
  const tapeDistribution = purchaseMatrix.getByRole('row').filter({ hasText: '只買耗材：膠帶' });
  assert.deepEqual(await tapeDistribution.getByRole('cell').allTextContents(), ['6 捲', '4 捲']);
  const matrixSummary = page.locator('details[data-fold="procurement-matrix"] > summary');
  await matrixSummary.click();
  assert.equal(await purchaseMatrix.isVisible(), false);
  await matrixSummary.click();
  const csv = page.waitForEvent('download');
  await page.getByRole('button', { name: '匯出 CSV' }).click();
  assert.match((await csv).suggestedFilename(), /\.csv$/);
  await page.getByRole('button', { name: '確認採購' }).click();
  await status('採購案已確認，可開始配發。');
  const allocation = page.locator('#allocate-form');
  await allocation.locator('[name="planItemId"]').selectOption({ index: 1 });
  await allocation.getByLabel('配發單位').selectOption('unit-east');
  await allocation.getByRole('button', { name: '登錄配發' }).click();
  await status('配發已登錄。');
  // 備品存入局倉庫：不需選分隊，備品去向列出局倉庫現存。
  const spareOption = await allocation.locator('[name="planItemId"]').locator('option', { hasText: 'R-200' }).getAttribute('value');
  await allocation.locator('[name="planItemId"]').selectOption(spareOption);
  await allocation.getByLabel('用途').selectOption('STORE');
  assert.equal(await page.locator('#allocate-unit').isHidden(), true);
  await allocation.getByRole('button', { name: '登錄配發' }).click();
  await status('配發已登錄。');
  const spareTrail = page.locator('section.panel', { has: page.getByRole('heading', { name: '備品去向' }) }).getByRole('row').filter({ hasText: 'R-200' });
  assert.equal(await spareTrail.locator('td').nth(3).textContent(), '局倉庫現存1');
  assert.equal(await spareTrail.locator('td').nth(4).textContent(), '尚未分配0');
  // 多單位配發：帶入採購時的分配（扣除已發），配發時可再修改。
  const distBox = page.locator('#distribution-box');
  const tapeItem = await distBox.locator('[name="distributionItem"]').locator('option', { hasText: '只買耗材' }).getAttribute('value');
  await distBox.locator('[name="distributionItem"]').selectOption(tapeItem);
  const unitsAllocate = page.locator('#units-allocate');
  assert.equal(await unitsAllocate.getByLabel('模擬東區分隊數量').inputValue(), '6');
  assert.equal(await unitsAllocate.getByLabel('模擬西區分隊數量').inputValue(), '4');
  await unitsAllocate.getByLabel('模擬東區分隊數量').fill('5');
  await unitsAllocate.getByText('尚餘 1').waitFor();
  await unitsAllocate.getByRole('button', { name: '登錄配發' }).click();
  await status('已登錄 2 個單位的配發。');
  await page.locator('#units-allocate').getByText('分配 6・已發 5').waitFor();
  assert.equal(await page.locator('#units-allocate').getByLabel('模擬東區分隊數量').inputValue(), '1');
  // 領取清冊：簽收總表（核銷用）所有單位在同一張表；各單位領取明細每個單位一份。
  await page.getByRole('button', { name: '領取清冊', exact: true }).click();
  const receipt = page.locator('.receipt-panel');
  const eastReceipt = receipt.locator('.receipt-unit', { hasText: '模擬東區分隊' });
  assert.match(await eastReceipt.locator('summary .muted').textContent(), /^應領 \d+ 項・已發 \d+／\d+$/);
  await eastReceipt.locator('summary b').click();
  assert.match(await eastReceipt.innerText(), /模擬乙牌 R-200（救援繩）\t—\t—\t1$/);
  const readDownload = async (button, pattern) => {
    const file = page.waitForEvent('download');
    await button.click();
    const saved = await file;
    assert.match(saved.suggestedFilename(), pattern);
    return (await import('node:fs/promises')).readFile(await saved.path(), 'utf8');
  };
  const signoffFile = page.waitForEvent('download');
  await receipt.getByRole('button', { name: '下載簽收總表 XLS' }).click();
  const workbook = await signoffFile;
  assert.match(workbook.suggestedFilename(), /簽收總表\.xls$/);
  const xls = await (await import('node:fs/promises')).readFile(await workbook.path());
  assert.equal(xls.subarray(0, 8).toString('hex'), 'd0cf11e0a1b11ae1');
  for (const label of ['簽收總表', '模擬東區分隊', '領取人簽章', '合計']) assert.ok(xls.includes(Buffer.from(label, 'utf16le')));
  const signoffPopup = page.waitForEvent('popup');
  await receipt.getByRole('button', { name: '匯出簽收總表 PDF' }).click();
  const signoffPrint = await signoffPopup;
  await signoffPrint.getByRole('heading', { name: /器材簽收總表/ }).waitFor();
  assert.match(await signoffPrint.locator('body').innerText(), /領取單位[\s\S]*模擬乙牌 R-200（救援繩）[\s\S]*領取人簽章[\s\S]*模擬東區分隊[\s\S]*合計[\s\S]*發放人（簽章）/);
  assert.equal((await signoffPrint.pdf({ preferCSSPageSize: true })).subarray(0, 5).toString(), '%PDF-');
  await signoffPrint.close();
  const unitSheet = await readDownload(eastReceipt.getByRole('button', { name: '下載本單位明細' }), /模擬東區分隊領取明細\.html$/);
  assert.match(unitSheet, /領取單位：<b>模擬東區分隊<\/b>[\s\S]*實領數量[\s\S]*點收/);
  assert.equal((unitSheet.match(/class="sheet"/g) || []).length, 1);
  await receipt.getByRole('button', { name: '關閉' }).click();
  await nav('配發紀錄');
  await page.locator('section.panel', { has: page.getByRole('heading', { name: '局倉庫備品庫存' }) }).getByText('1 公尺').waitFor();
  await page.getByRole('cell', { name: '局倉庫' }).first().waitFor();
  await page.getByRole('cell', { name: '模擬瀏覽器採購' }).first().waitFor();

  await nav('PDF 估價單');
  const quote = page.locator('#quote-form');
  const filename = '模擬瀏覽器估價單.pdf';
  await quote.locator('input[type="file"]').setInputFiles({ name: filename, mimeType: 'application/pdf', buffer: demoPdf() });
  const quoteSearch = quote.getByRole('searchbox', { name: '搜尋估價單關聯品項' });
  await quoteSearch.fill('R-100');
  await quote.getByRole('checkbox', { name: /^模擬甲牌 R-100（救援繩）/ }).check();
  // 先填第一個品項的價格，搜尋第二個時保留已勾選及價格。
  await quote.getByLabel('模擬甲牌 R-100（救援繩）估價單價').fill('9600');
  await quoteSearch.fill('R-200');
  assert.equal(await quote.locator('.quote-item:visible').count(), 1);
  await quote.getByRole('checkbox', { name: /^模擬乙牌 R-200（救援繩）/ }).check();
  assert.equal(await quote.locator('[name="equipmentIds"]:checked').count(), 2);
  await quote.getByRole('button', { name: '上傳並關聯' }).click();
  await status('估價單已上傳並關聯品項。');
  const row = page.getByRole('row').filter({ hasText: filename });
  await pageSearch('quotes').fill('R-100');
  await row.getByText('模擬甲牌 R-100（救援繩）（NT$ 9,600）').waitFor();
  await row.getByText('模擬乙牌 R-200（救援繩）', { exact: false }).waitFor();
  assert.equal(await page.getByRole('row').filter({ hasText: '模擬頭燈估價單.pdf' }).count(), 0);
  await pageSearch('quotes').clear();
  await quote.getByRole('checkbox', { name: /^模擬甲牌 R-100（救援繩）\s*目前價格 NT\$ 9,600/ }).waitFor();
  await row.getByRole('button', { name: '編輯關聯' }).click();
  await quote.getByRole('checkbox', { name: /^模擬乙牌 R-200（救援繩）/ }).uncheck();
  await quote.getByRole('button', { name: '儲存關聯' }).click();
  await status('估價單關聯已儲存。');
  const pdf = page.waitForEvent('download');
  await row.getByRole('button', { name: '下載 PDF' }).click();
  assert.equal((await pdf).suggestedFilename(), filename);
  await row.getByRole('button', { name: '刪除' }).click();
  await status('估價單已移除。');

  await page.getByLabel('預覽角色').selectOption('ADMIN');
  await nav('器材主清冊');
  await page.getByRole('heading', { name: '器材與品項', exact: true }).waitFor();
  await expandAll();
  await page.locator('[data-action="deleteGroups"][data-id="group-rope"]').click();
  await page.getByRole('status').getByText(/已用於品項.*無法刪除/).waitFor();
  await page.getByRole('row').filter({ hasText: '模擬備用鉤環' }).first().getByRole('button', { name: '刪除' }).click();
  await status('器材已刪除。');
  assert.equal(await page.getByRole('row').filter({ hasText: '模擬備用鉤環' }).count(), 0);
  const ropeModel = page.locator('.group-table tr[data-equipment]', { hasText: 'R-100' });
  await ropeModel.getByRole('button', { name: '更多設定' }).click();
  const ropeEdit = page.locator('tr', { has: page.locator('[form="row-edit"][name="brand"]') });
  await ropeEdit.locator('[name="hasColors"]').check();
  await ropeEdit.getByLabel('紅', { exact: true }).check();
  await ropeEdit.getByLabel('藍', { exact: true }).check();
  await ropeEdit.locator('[name="tagNew"]').fill('靜力繩、繩索救援');
  await ropeEdit.getByRole('button', { name: '儲存' }).click();
  await status('清冊已儲存。');
  assert.equal(await ropeModel.locator('.color-chip').allTextContents().then(names => names.join('、')), '紅、藍');
  await ropeModel.getByText('靜力繩', { exact: true }).waitFor();
  // 型號標籤與器材標籤相同時只顯示一次。
  assert.equal(await ropeModel.locator('.tag', { hasText: '繩索救援' }).count(), 1);
  // 型號可設自己的尺寸（同群組其他型號可為單一尺寸）；取消勾選即改回單一尺寸。
  const lightModel = page.locator('.group-table tr[data-equipment]', { hasText: 'L-100' });
  await lightModel.getByRole('button', { name: '更多設定' }).click();
  const lightEdit = page.locator('tr', { has: page.locator('[form="row-edit"][name="brand"]') });
  assert.equal(await lightEdit.locator('.size-area').isHidden(), true);
  await lightEdit.getByLabel('這個型號有分尺寸').check();
  await lightEdit.getByLabel('尺寸清單（以「、」分隔）').fill('S、M');
  await lightEdit.getByRole('button', { name: '儲存' }).click();
  await status('清冊已儲存。');
  assert.equal(await lightModel.locator('.size-chip').textContent(), '尺寸 S／M');
  await lightModel.getByRole('button', { name: '更多設定' }).click();
  assert.equal(await lightEdit.getByLabel('尺寸清單（以「、」分隔）').inputValue(), 'S、M');
  await lightEdit.getByLabel('這個型號有分尺寸').uncheck();
  await lightEdit.getByRole('button', { name: '儲存' }).click();
  await status('清冊已儲存。');
  assert.equal(await lightModel.locator('.size-chip').count(), 0);
  await nav('帳號與備份');
  async function checkSettingsAlignment(view) {
    const edges = await view.locator('.settings-page .settings-actions > button:last-child').evaluateAll(buttons =>
      buttons.map(button => Math.round(button.getBoundingClientRect().right)));
    assert.equal(edges.length, 4);
    assert.ok(Math.max(...edges) - Math.min(...edges) <= 1, '帳號、單位、備份與還原操作列須對齊右緣：' + edges);
    const edits = await view.locator('.settings-page td.actions button:first-child').evaluateAll(buttons =>
      buttons.map(button => Math.round(button.getBoundingClientRect().left)));
    assert.ok(Math.max(...edits) - Math.min(...edits) <= 1, '各列編輯按鈕須對齊：' + edits);
  }
  await checkSettingsAlignment(page);
  // 自行申請帳號預設需經管理員核准；管理員可關閉或開啟，並在待審核名單核准或拒絕。
  const approvalToggle = page.getByLabel('自行申請的帳號需經管理員核准');
  assert.equal(await approvalToggle.isChecked(), true);
  await page.getByText('目前沒有待審核的申請。').waitFor();
  await approvalToggle.uncheck();
  await status('已關閉核准：完成自行申請後帳號立即啟用。');
  assert.equal(await page.getByLabel('自行申請的帳號需經管理員核准').isChecked(), false);
  await page.getByLabel('自行申請的帳號需經管理員核准').check();
  await status('已開啟：自行申請的帳號需經管理員核准。');
  const backup = page.waitForEvent('download');
  await page.getByRole('button', { name: '下載備份 JSON' }).click();
  const backupFile = await (await backup).path();
  const unitsTable = page.locator('table').filter({ has: page.getByRole('columnheader', { name: '編制人數' }) });
  // 單位在清單內直接編輯。
  await unitsTable.getByRole('row').filter({ hasText: '模擬東區分隊' }).getByRole('button', { name: '編輯' }).click();
  const unitEditor = page.locator('#unit-table tr.edit-row');
  await unitEditor.getByLabel('編制人數').fill('30');
  await unitEditor.getByLabel('實際人數').fill('25');
  await unitEditor.getByRole('button', { name: '儲存' }).click();
  await status('消防單位已儲存。');
  await unitsTable.getByRole('row').filter({ hasText: '模擬東區分隊' }).getByRole('cell', { name: '25', exact: true }).waitFor();
  // 新增大隊；在清單內把西區分隊設為隸屬大隊，表格縮排顯示。
  const unitForm = page.locator('#unit-form');
  await unitForm.getByLabel('單位名稱').fill('模擬第一大隊');
  await unitForm.getByRole('button', { name: '新增單位' }).click();
  await status('消防單位已儲存。');
  await unitsTable.getByRole('row').filter({ hasText: '模擬西區分隊' }).getByRole('button', { name: '編輯' }).click();
  const brigadeId = await page.locator('#unit-table tr[data-unit]:not(.edit-row)', { hasText: '模擬第一大隊' }).getAttribute('data-unit');
  await unitEditor.getByLabel('上級單位').selectOption(brigadeId);
  await unitEditor.getByRole('button', { name: '儲存' }).click();
  await status('消防單位已儲存。');
  const unitOrder = () => page.locator('#unit-table tr[data-unit]:not(.edit-row)').evaluateAll(rows => rows.map(row => row.dataset.depth + ':' + row.querySelector('.unit-name b').textContent));
  assert.deepEqual(await unitOrder(), ['0:模擬東區分隊', '0:模擬第一大隊', '1:模擬西區分隊']);
  // 大隊不可選自己或下轄分隊為上級；按 Esc 取消編輯。
  await unitsTable.getByRole('row').filter({ hasText: '模擬第一大隊' }).getByRole('button', { name: '編輯' }).click();
  assert.deepEqual(await unitEditor.getByLabel('上級單位').locator('option').allTextContents(), ['（無，最上層）', '模擬東區分隊']);
  await unitEditor.getByLabel('單位名稱').press('Escape');
  assert.equal(await unitEditor.count(), 0);
  const dragUnit = async (name, targetName, position) => {
    await page.locator('#unit-table tr[data-unit]:not(.edit-row)', { hasText: name }).locator('[data-unit-drag]').hover();
    await page.mouse.down();
    const box = await page.locator('#unit-table tr[data-unit]:not(.edit-row)', { hasText: targetName }).boundingBox();
    await page.mouse.move(box.x + 120, box.y + box.height * position, { steps: 8 });
    await page.mouse.up();
  };
  // 拖曳大隊到東區分隊上緣：排到最前面，下轄分隊一起移動。
  await dragUnit('模擬第一大隊', '模擬東區分隊', .1);
  await status('單位順序已儲存。');
  assert.deepEqual(await unitOrder(), ['0:模擬第一大隊', '1:模擬西區分隊', '0:模擬東區分隊']);
  // 把東區分隊拖到大隊中間：成為大隊的下轄單位，排在最後。
  await dragUnit('模擬東區分隊', '模擬第一大隊', .5);
  await status('已移到「模擬第一大隊」底下並儲存。');
  assert.deepEqual(await unitOrder(), ['0:模擬第一大隊', '1:模擬西區分隊', '1:模擬東區分隊']);
  // 鍵盤 ← 把東區分隊移出到上一層。
  await page.locator('#unit-table tr[data-unit]:not(.edit-row)', { hasText: '模擬東區分隊' }).locator('[data-unit-drag]').focus();
  await page.keyboard.press('ArrowLeft');
  await status('單位順序已儲存。');
  assert.deepEqual(await unitOrder(), ['0:模擬第一大隊', '1:模擬西區分隊', '0:模擬東區分隊']);
  // 帳號、單位與異動紀錄表格的「狀態」「操作」欄對齊同一位置。
  const columnX = name => page.locator('.fixed-table thead th', { hasText: name }).evaluateAll(cells => cells.map(cell => Math.round(cell.getBoundingClientRect().left)));
  const statusX = await columnX('狀態');
  assert.ok(statusX.length >= 2 && statusX.every(x => x === statusX[0]), '狀態欄應對齊');
  // 其他頁面的單位選單依樹狀順序並縮排。
  await nav('現有數量填報');
  assert.deepEqual((await page.getByLabel('填報單位').locator('option').allTextContents()).slice(1), ['模擬第一大隊', '└ 模擬西區分隊', '模擬東區分隊']);
  // 各單位填報進度：東區已填 2 項，可直接開啟該單位的填報表。
  const eastProgress = page.locator('.panel', { has: page.getByRole('heading', { name: '各單位填報進度' }) }).getByRole('row').filter({ hasText: '模擬東區分隊' });
  await eastProgress.getByRole('button', { name: '填報' }).click();
  await page.getByRole('heading', { name: '填報現有數量：模擬東區分隊' }).waitFor();
  assert.equal(await page.getByLabel('繩索救援鉤環現有數量', { exact: true }).inputValue(), '4');
  // 調查：限定範圍（個人照明）請東區回報現有數量，回報後更新器材現況。
  await page.locator('details[data-fold="survey"] > summary').click();
  const surveyForm = page.locator('#survey-form');
  await surveyForm.getByLabel('調查名稱').fill('模擬照明盤點');
  await surveyForm.getByLabel('截止日期（選填）').fill('2026-12-31');
  const surveySearch = surveyForm.getByRole('searchbox', { name: '搜尋器材', exact: true });
  await surveySearch.fill('個人照明');
  await surveyForm.getByLabel('個人照明').check();
  await surveyForm.locator('[data-group-filter]', { hasText: '照明' }).click();
  await surveySearch.fill('滑輪');
  assert.equal(await surveyForm.locator('[name="groupIds"]:visible').count(), 0);
  assert.equal(await surveyForm.locator('[name="groupIds"]:checked').count(), 1);
  await surveySearch.press('Enter');
  await surveyForm.getByRole('button', { name: '全選', exact: true }).click();
  assert.equal(await surveyForm.locator('[name="unitIds"]:checked').count(), 3);
  await surveyForm.getByRole('button', { name: '全不選', exact: true }).click();
  await surveyForm.getByLabel('模擬東區分隊').check();
  await surveyForm.getByRole('button', { name: '發起調查' }).click();
  await status('調查已發起。');
  const surveyRow = page.locator('.survey-panel').getByRole('row').filter({ hasText: '模擬照明盤點' });
  await surveyRow.getByText('0／1 已回覆').waitFor();
  await surveyRow.getByRole('cell', { name: '2026-12-31', exact: true }).waitFor();
  await page.getByLabel('預覽角色').selectOption('UNIT');
  await nav('現有數量填報');
  await page.locator('.survey-panel .tag', { hasText: '1 份待填' }).waitFor();
  await page.locator('.survey-panel').getByRole('button', { name: '填寫' }).click();
  await pageSearch('holdings').fill('個人照明');
  await page.getByLabel('個人照明現有數量').fill('5');
  await page.locator('#survey-answer').getByRole('button', { name: '送出回報' }).click();
  await status('調查已回報，最新數量已更新。');
  await page.locator('.survey-panel').getByRole('button', { name: '修改回報' }).waitFor();
  // 器材現況：所有角色都看得到各單位最新數量與缺額。
  await nav('器材現況');
  const lightRank = page.getByRole('row').filter({ hasText: '個人照明' });
  // 東區回報 5 支，加上模擬資料中西區已填報的 5 支。
  assert.equal((await lightRank.locator('td').allTextContents())[2].replace('最新數量合計', ''), '10');
  await page.getByRole('button', { name: '單位明細', exact: true }).click();
  await page.locator('.stock-board').getByRole('row').filter({ hasText: '模擬東區分隊' }).locator('td.stock-cell', { hasText: '5' }).first().waitFor();
  await page.getByLabel('預覽角色').selectOption('ADMIN');
  // 器材現況可依種類篩選；系統管理員可在單位明細直接修正最新數量，超出標準的部分列為備品（所有人都看得到）。
  await nav('器材現況');
  await page.locator('[name="stockCategory"]').waitFor();
  if (!await page.locator('.stock-board').count()) await page.getByRole('button', { name: '單位明細', exact: true }).click();
  await page.getByRole('button', { name: '編輯最新數量' }).click();
  const lightInput = page.getByLabel('模擬東區分隊－個人照明最新數量');
  const lightStandard = Number((await lightInput.locator('xpath=..').locator('small').textContent().catch(() => '／0')).replace(/[^\d]/g, '')) || 0;
  await lightInput.fill(String(lightStandard + 2));
  await page.getByRole('button', { name: '儲存最新數量' }).click();
  await status('已更新 1 筆最新數量。');
  await page.locator('.stock-board').getByRole('row').filter({ hasText: '模擬東區分隊' }).getByText('備品 2').first().waitFor();
  await page.getByRole('button', { name: '缺額排行', exact: true }).click();
  await page.getByRole('row').filter({ hasText: '個人照明' }).getByText('模擬東區分隊 2').waitFor();
  await nav('帳號與備份');
  const accounts = page.locator('table').filter({ has: page.getByRole('columnheader', { name: '所屬單位' }) });
  assert.equal(await accounts.getByRole('row').filter({ hasText: 'admin@example.invalid' }).getByRole('button', { name: '刪除' }).count(), 0);
  await accounts.getByRole('row').filter({ hasText: 'viewer@example.invalid' }).getByRole('button', { name: '刪除' }).click();
  await status('帳號已刪除。');
  assert.equal(await accounts.getByRole('row').filter({ hasText: 'viewer@example.invalid' }).count(), 0);
  await nav('配發紀錄');
  // 一般配發、備品存入局倉庫各一筆，加上依分配配發的兩筆，都刪除後局倉庫庫存也清空。
  for (let left = 4; left > 0; left--) {
    const before = await page.locator('[data-action="deleteAllocation"]').count();
    await page.getByRole('row').filter({ hasText: '模擬瀏覽器採購' }).getByRole('button', { name: '刪除' }).first().click();
    await page.waitForFunction(count => document.querySelectorAll('[data-action="deleteAllocation"]').length === count - 1, before);
  }
  assert.equal(await page.getByRole('row').filter({ hasText: '模擬瀏覽器採購' }).count(), 0);
  await page.getByText('局倉庫目前沒有備品。').waitFor();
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
  // 缺額清冊可依種類篩選：選「財產」只列有財產型號的器材（救援繩乙牌 10,200 元），單價只取該種類。
  const shortage = page.locator('section.panel', { has: page.getByRole('heading', { name: '缺額清冊' }) });
  await shortage.locator('[name="stockCategory"]').selectOption('PROPERTY');
  assert.match(await shortage.getByRole('row').filter({ hasText: '繩索救援繩（每條 50 公尺）' }).innerText(), /模擬乙牌 R-200[\s\S]*NT\$ 10,200\s/);
  assert.equal(await shortage.getByRole('row').filter({ hasText: '模擬甲牌 R-100' }).count(), 0);
  assert.equal(await shortage.getByRole('row').filter({ hasText: '繩索救援鉤環' }).count(), 0);
  const itemSelect = page.locator('#item-form [name="equipmentId"]');
  const pickValues = () => itemSelect.locator('option[value]:not([value=""])').evaluateAll(options => options.map(entry => entry.value));
  const itemSearch = pageSearch('purchase-picker');
  await itemSearch.fill('ｒ－１００');
  assert.deepEqual([...new Set(await pickValues())], ['group-rope|equipment-rope-a']);
  await pageSearch('procurement').fill('R-200');
  assert.equal(await shortage.getByRole('row').filter({ hasText: '繩索救援繩（每條 50 公尺）' }).count(), 1);
  await shortage.getByRole('row').filter({ hasText: '繩索救援繩（每條 50 公尺）' }).getByRole('button', { name: '帶入選品' }).click();
  assert.deepEqual([...new Set(await pickValues())], ['group-rope|equipment-rope-b']);
  assert.equal(await itemSelect.inputValue(), 'group-rope|equipment-rope-b');
  await pageSearch('procurement').clear();
  await page.locator('#item-form').getByRole('button', { name: '取消帶入，顯示全部品項' }).click();
  assert.equal(await itemSelect.inputValue(), '');
  assert.ok((await pickValues()).includes('group-carabiner|equipment-carabiner'));
  await page.locator('section.panel', { has: page.getByRole('heading', { name: '缺額清冊' }) }).locator('[name="stockCategory"]').selectOption('');
  // 加入系統一律對應單位（可複選）：自動帶入各單位建議等級，依最新數量扣除已有（東區已有提拉組合 1 組），即時顯示預算。
  const kitAdd = page.locator('#plan-kit-form');
  assert.equal(await page.getByText('不指定單位').count(), 0);
  await kitAdd.locator('[name="kitId"]').selectOption({ label: '模擬繩索救援系統' });
  await kitAdd.getByRole('button', { name: '全選', exact: true }).click();
  assert.equal(await kitAdd.locator('[name="unitIds"]:checked').count(), 3);
  await kitAdd.locator('#plan-kit-preview').getByText('未設建議等級，請指定等級').waitFor();
  await kitAdd.getByRole('button', { name: '全不選', exact: true }).click();
  await kitAdd.getByLabel('模擬東區分隊').check();
  const eastLine = kitAdd.locator('#plan-kit-preview').getByRole('row').filter({ hasText: '模擬東區分隊' });
  await eastLine.getByText('第三級').waitFor();
  assert.match(await eastLine.innerText(), /繩索救援繩 200 公尺[\s\S]*繩索救援滑輪 2 個/);
  assert.match(await kitAdd.locator('.budget-box').innerText(), /本次加入估算\s*NT\$ [\d,]+～[\d,]+[\s\S]*採購案預算\s*NT\$ 100,000/);
  const partPicker = kitAdd.locator('#plan-item-picker');
  await partPicker.locator('summary').click();
  await partPicker.getByRole('button', { name: '清除品項勾選' }).click();
  await eastLine.getByText('請勾選至少一項器材').waitFor();
  await partPicker.getByLabel(/繩索救援繩/).check();
  await eastLine.getByText(/繩索救援繩 200 公尺/).waitFor();
  assert.doesNotMatch(await eastLine.innerText(), /滑輪|鉤環/);
  assert.equal(await kitAdd.locator('#plan-kit-choices select').count(), 0);
  await partPicker.getByRole('button', { name: '全勾選品項' }).click();
  await eastLine.getByText(/繩索救援滑輪 2 個/).waitFor();
  // 改套數即時更新需補數量。
  await kitAdd.getByLabel('套數（空白＝依各單位建議）').fill('2');
  await page.waitForFunction(() => /繩索救援繩 400 公尺/.test(document.querySelector('#plan-kit-preview').textContent));
  await kitAdd.getByLabel('套數（空白＝依各單位建議）').fill('');
  await page.waitForFunction(() => /繩索救援繩 200 公尺/.test(document.querySelector('#plan-kit-preview').textContent));
  await kitAdd.getByRole('button', { name: '加入採購案' }).click();
  await status('已為 1 個單位加入「模擬繩索救援系統」。');
  await page.getByRole('row').filter({ hasText: '模擬東區分隊' }).filter({ hasText: '第三級' }).waitFor();
  const pulleyNeed = page.getByRole('row').filter({ hasText: '繩索救援滑輪' }).filter({ hasText: '尚未選品' });
  await pulleyNeed.getByRole('button', { name: '帶入選品' }).click();
  assert.ok((await pickValues()).length > 0);
  assert.ok((await pickValues()).every(value => value.startsWith('group-pulley|')));
  // 第三級標準 2 組提拉組合，分隊已有 1 組，只需補 1 組：滑輪 2 個（原本 4 個）。
  assert.equal(await page.locator('#item-form [name="quantity"]').inputValue(), '2');
  await page.getByText('扣除已有：提拉組合 1').waitFor();
  await page.locator('#item-form').getByRole('button', { name: '儲存選品' }).click();
  await status('選品已儲存。');
  await page.getByRole('row').filter({ hasText: '繩索救援滑輪' }).getByText('足夠').waitFor();
  assert.ok((await pickValues()).includes('group-carabiner|equipment-carabiner'));
  await page.getByRole('row').filter({ hasText: '繩索救援鉤環' }).getByText('尚未選品').waitFor();
  await page.getByRole('row').filter({ hasText: '繩索救援繩' }).filter({ hasText: '尚未選品' }).getByRole('button', { name: '帶入選品' }).click();
  assert.deepEqual([...new Set(await pickValues())].sort(), ['group-rope|equipment-rope-a', 'group-rope|equipment-rope-b']);
  assert.equal(await itemSelect.inputValue(), 'group-rope|equipment-rope-a');
  assert.equal(await page.locator('#item-form [name="quantity"]').inputValue(), '200');
  await page.locator('#item-form [name="unitPrice"]').fill('100');
  await page.locator('#item-form').getByRole('button', { name: '儲存選品' }).click();
  await status('選品已儲存。');
  await page.getByRole('row').filter({ hasText: '繩索救援繩' }).getByText(/紅 1、藍 1、第 3 色 1、第 4 色 1）［型號只設定 2 種顏色］/).waitFor();
  await page.locator('.title-row').getByRole('button', { name: '確認採購' }).click();
  await page.getByRole('status').getByText(/系統需要「繩索救援鉤環」2 個/).waitFor();
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const phone = await mobile.newPage();
  phone.on('pageerror', error => errors.push(error.message));
  phone.on('dialog', dialog => dialog.accept());
  await phone.goto(emptyUrl);
  await phone.getByRole('navigation').getByRole('button', { name: '帳號與備份' }).click();
  const restore = phone.locator('#backup-form');
  await restore.locator('input[type="file"]').setInputFiles(backupFile);
  await restore.getByRole('button', { name: '驗證並還原' }).click();
  await phone.getByRole('status').getByText('備份已還原。', { exact: true }).waitFor();
  await checkSettingsAlignment(phone);
  await phone.locator('#unit-form [name="name"]').fill('模擬手機大隊');
  await phone.getByRole('button', { name: '新增單位' }).click();
  const brigade = phone.locator('#unit-table tr[data-unit]', { hasText: '模擬手機大隊' });
  const east = phone.locator('#unit-table tr[data-unit]', { hasText: '模擬東區分隊' });
  await brigade.waitFor();
  await brigade.evaluate(row => row.scrollIntoView({ block: 'center' }));
  const start = await east.locator('.unit-grip b').boundingBox();
  const dest = await brigade.locator('.unit-grip b').boundingBox();
  const touch = await mobile.newCDPSession(phone);
  const center = box => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [center(start)] });
  await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [center(dest)] });
  await phone.locator('#unit-table tr.drop-into', { hasText: '模擬手機大隊' }).waitFor();
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await phone.getByRole('status').getByText('已移到「模擬手機大隊」底下並儲存。').waitFor();
  await phone.reload();
  await phone.getByRole('navigation').getByRole('button', { name: '帳號與備份' }).click();
  await brigade.waitFor();
  assert.equal(await east.getAttribute('data-parent'), await brigade.getAttribute('data-unit'));
  await phone.getByRole('navigation').getByRole('button', { name: '建議配發量' }).click();
  await phone.getByRole('cell', { name: '繩索救援繩', exact: true }).waitFor();
  assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  // 版面檢查：每個分頁在手機寬度都不能出現整頁左右捲動；表格改成卡片後不會把中文擠成一字一行。
  for (const tab of await phone.getByRole('navigation').getByRole('button').allTextContents()) {
    await phone.getByRole('navigation').getByRole('button', { name: tab, exact: true }).click();
    assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, tab + ' 出現整頁左右捲動');
    // 被擠壓的欄位會又窄又高（中文一字一行）；卡片內並排的短欄位只有一行，不算擠壓。
    const squeezed = await phone.locator('.data-table td').evaluateAll(cells => cells.filter(cell => {
      if (!cell.offsetParent) return false;
      const box = cell.getBoundingClientRect();
      const line = parseFloat(getComputedStyle(cell).lineHeight) || 24;
      return box.width < 80 && box.height > line * 3;
    }).length);
    assert.equal(squeezed, 0, tab + ' 有表格欄位被擠窄');
  }
  // 手機專用排版：導覽在底部且位於畫面內；輸入框字級 16px，iPhone 點選時不會自動放大。
  const bar = await phone.locator('#navigation').boundingBox();
  assert.ok(bar.y + bar.height <= 844 && bar.y > 844 - 120, '手機導覽列不在畫面底部');
  await phone.getByRole('navigation').getByRole('button', { name: '器材主清冊', exact: true }).click();
  assert.equal(await phone.locator('main input, main select').evaluateAll(fields => fields.filter(field => field.offsetParent && field.type !== 'checkbox' && parseFloat(getComputedStyle(field).fontSize) < 16).length), 0);
  await phone.locator('.group-table').getByRole('button', { name: '更多設定' }).first().click();
  const editor = phone.locator('tr.edit-row .row-editor');
  assert.ok((await editor.boundingBox()).width > 300, '手機就地編輯區太窄');
  await phone.locator('[form="row-edit"][name="name"]').press('Escape');
  assert.equal(await editor.count(), 0);

  const mobileGroups = phone.locator('.group-table tbody', { has: phone.locator('.section-row', { hasText: '繩索救援' }) }).locator('tr[data-catalog-group]');
  const startingGroup = await mobileGroups.first().getAttribute('data-catalog-group');
  const touchHandle = mobileGroups.first().locator('[data-group-drag]');
  await touchHandle.evaluate(handle => window.scrollBy(0, handle.getBoundingClientRect().top - 100));
  const touchGroupBox = await touchHandle.boundingBox();
  const touchNextBox = await mobileGroups.nth(1).boundingBox();
  const groupTouch = await mobile.newCDPSession(phone);
  await groupTouch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: touchGroupBox.x + 10, y: touchGroupBox.y + 10 }] });
  await groupTouch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: touchNextBox.x + 16, y: touchNextBox.y + touchNextBox.height * .7 }] });
  await groupTouch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await phone.getByRole('status').getByText('器材順序已儲存。').waitFor();
  assert.equal(await mobileGroups.nth(1).getAttribute('data-catalog-group'), startingGroup);

  const mobileSearch = pageSearch('catalog', phone);
  await mobileSearch.fill('R-100');
  assert.equal(await phone.locator('.group-table tr.model-row:visible').count(), 1);
  const mobileClear = mobileSearch.locator('xpath=../..').getByRole('button', { name: '清除搜尋' });
  assert.ok((await mobileSearch.boundingBox()).height >= 44 && (await mobileClear.boundingBox()).height >= 44);
  assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await mobileClear.click();

  // 發起調查：手機三個欄位需各自占一行，空白日期與帶日期時都不能撐出。
  await phone.getByRole('navigation').getByRole('button', { name: '現有數量填報', exact: true }).click();
  await phone.locator('details[data-fold="survey"] > summary').click();
  const phoneSurvey = phone.locator('#survey-form');
  const dateField = phoneSurvey.getByLabel('截止日期（選填）');
  await phoneSurvey.locator('label.tag-option').first().evaluate(label => {
    label.append(document.createTextNode('模擬長名稱'.repeat(12)));
  });
  const surveyFits = () => phoneSurvey.evaluate(form => {
    const fields = form.querySelector('.fields').getBoundingClientRect();
    const inputs = Array.from(form.querySelectorAll('.fields input'), input => input.getBoundingClientRect());
    const card = form.closest('details').getBoundingClientRect();
    const controls = [...form.querySelectorAll('label, input, button')].filter(element => element.getClientRects().length);
    return inputs.length === 3 && inputs.every((box, index) => box.left === fields.left && box.right === fields.right &&
      box.height >= 44 && (!index || box.top >= inputs[index - 1].bottom)) &&
      controls.every(control => {
        const box = control.getBoundingClientRect();
        return box.left >= card.left && box.right <= card.right;
      }) && document.documentElement.scrollWidth <= window.innerWidth;
  });
  for (const width of [320, 390]) {
    await phone.setViewportSize({ width, height: 844 });
    await dateField.fill('');
    assert.equal(await surveyFits(), true, width + 'px 空白日期');
    await dateField.fill('2026-12-31');
    assert.equal(await surveyFits(), true, width + 'px 已填日期');
  }
  await dateField.clear();
  assert.equal(await dateField.inputValue(), '');


  // 模擬 Apps Script 的 RPC 介面，驗證信箱驗證碼登入、重新整理後保持登入與登出。
  const pilotPage = await desktop.newPage();
  pilotPage.setDefaultTimeout(8000);
  const session = 'a'.repeat(64);
  const dashboard = await page.evaluate(async () => {
    const response = await fetch('/api', {method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({name: 'dashboard', role: 'INSTRUCTOR'})});
    return (await response.json()).value;
  });
  const adminBoard = await page.evaluate(async () => {
    const response = await fetch('/api', {method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({name: 'dashboard', role: 'ADMIN'})});
    return (await response.json()).value;
  });
  const transferAccount = adminBoard.users.find(user => user.role === 'INSTRUCTOR');
  transferAccount.accountId = 'mock-transfer-account';
  let signedIn = false, adminSession = false;
  const sent = [];
  await pilotPage.exposeFunction('mockPilotApi', (name, input, token) => {
    if (name === 'loginSend') { sent.push(input.email); return {ok: true, value: {email: input.email}}; }
    if (name === 'signupUnits') return {ok: true, value: [{id: 'unit-east', name: '模擬東區分隊', parentId: ''}, {id: 'unit-west', name: '模擬西區分隊', parentId: ''}]};
    if (name === 'signupSend') {
      sent.push('signup:' + input.email + ':' + input.unitId);
      return {ok: true, value: {email: input.email, unitName: input.unitId === 'unit-east' ? '模擬東區分隊' : '模擬西區分隊'}};
    }
    if (name === 'signupVerify') {
      if (input.code !== '654321') return {ok: false, error: '驗證碼錯誤，請再確認。'};
      return {ok: true, value: {ticket: input.email, unitName: input.email.startsWith('wait') ? '模擬東區分隊' : '模擬西區分隊'}};
    }
    if (name === 'signupRegister') {
      assert.equal(input.fullName, '模擬同仁');
      assert.equal(input.jobTitle, '隊員');
      if (input.ticket.startsWith('wait')) return {ok: true, value: {pending: true, unitName: '模擬東區分隊'}};
      signedIn = true;
      return {ok: true, value: session};
    }
    if (name === 'loginVerify') {
      if (input.code !== '123456') return {ok: false, error: '驗證碼錯誤，請再確認。'};
      adminSession = input.email === 'admin@example.invalid';
      signedIn = true;
      return {ok: true, value: session};
    }
    if (!signedIn || token !== session) return {ok: false, login: true, error: '請使用登記信箱的驗證碼登入。'};
    if (name === 'saveProfile') {
      assert.equal(input.fullName, '模擬教官');
      assert.equal(input.jobTitle, '科長');
      Object.assign(dashboard.user, {fullName: input.fullName, jobTitle: input.jobTitle});
      return {ok: true, value: {fullName: input.fullName, jobTitle: input.jobTitle}, board: dashboard};
    }
    if (name === 'requestUnitTransfer') {
      assert.equal(input.unitId, 'unit-west');
      const transfer = {id: 'mock-transfer', accountId: transferAccount.accountId,
        fromUnitName: '', toUnitName: '模擬西區分隊', requestedAt: new Date().toISOString(), status: 'PENDING'};
      dashboard.myUnitTransfers = [transfer];
      adminBoard.pendingUnitTransfers = [transfer];
      return {ok: true, value: true, board: dashboard};
    }
    if (name === 'reviewUnitTransfer') {
      assert.equal(adminSession, true);
      assert.equal(input.id, 'mock-transfer');
      assert.equal(input.approve, true);
      adminBoard.pendingUnitTransfers = [];
      return {ok: true, value: {relogin: false}, board: adminBoard};
    }
    if (name === 'emailChangeSend') {
      sent.push('change:' + input.newEmail);
      return {ok: true, value: true};
    }
    if (name === 'emailChangeVerify') {
      assert.equal(input.currentCode, '121212');
      assert.equal(input.newCode, '343434');
      dashboard.user.pendingEmail = input.newEmail;
      return {ok: true, value: true, board: dashboard};
    }
    if (name === 'logout') signedIn = false;
    return {ok: true, pilot: true, value: adminSession ? adminBoard : dashboard};
  });
  await pilotPage.addInitScript(() => {
    window.google = {script: {run: {withSuccessHandler: done => ({
      withFailureHandler: fail => ({apiText: (...args) => window.mockPilotApi(...args).then(result => done(JSON.stringify(result)), fail)})
    })}}};
  });
  await pilotPage.goto(url);
  assert.equal(await pilotPage.locator('#notice').isHidden(), true);
  await pilotPage.getByLabel(/登記信箱/).fill('Instructor@Example.invalid');
  await pilotPage.getByRole('button', {name: '寄送驗證碼'}).click();
  await pilotPage.getByRole('status').getByText('若帳號資料相符，驗證碼已寄出。').waitFor();
  assert.deepEqual(sent, ['instructor@example.invalid']);
  await pilotPage.getByLabel('6 位數驗證碼').fill('000000');
  await pilotPage.getByRole('button', {name: '登入', exact: true}).click();
  await pilotPage.getByRole('status').getByText('驗證碼錯誤，請再確認。').waitFor();
  await pilotPage.getByLabel('6 位數驗證碼').fill('123456');
  await pilotPage.getByRole('button', {name: '登入', exact: true}).click();
  await pilotPage.getByRole('button', {name: '登出系統'}).waitFor();
  await pilotPage.reload();
  await pilotPage.getByRole('button', {name: '我的帳號'}).click();
  // 本人設定姓名與職稱後，頁首改顯示姓名。
  await pilotPage.getByText('尚未設定姓名。').waitFor();
  await pilotPage.getByLabel('姓名', {exact: true}).fill('模擬教官');
  const titleSelect = pilotPage.locator('#profile-name select[name="jobTitle"]');
  assert.deepEqual(await titleSelect.locator('option').allTextContents(), ['（未設定）', '秘書', '科長', '科員', '大隊長', '副大隊長', '分隊長', '小隊長', '隊員']);
  await titleSelect.selectOption('科長');
  await pilotPage.getByRole('button', {name: '儲存姓名與職稱'}).click();
  await pilotPage.getByRole('status').getByText('姓名與職稱已儲存。').waitFor();
  assert.equal(await pilotPage.locator('#identity').getByText('模擬教官').count(), 1);
  assert.equal(await pilotPage.getByText('尚未設定姓名。').count(), 0);
  await pilotPage.getByLabel('調任單位').selectOption('unit-west');
  await pilotPage.getByRole('button', {name: '送出單位變更'}).click();
  await pilotPage.getByText('單位變更已送出，正等候管理員審核。').waitFor();
  await pilotPage.getByLabel('新信箱', {exact: true}).fill('changed@example.invalid');
  await pilotPage.getByRole('button', {name: '寄送新舊信箱驗證碼'}).click();
  await pilotPage.getByLabel('原信箱驗證碼').fill('121212');
  await pilotPage.getByLabel('新信箱驗證碼').fill('343434');
  await pilotPage.getByRole('button', {name: '送出變更申請'}).click();
  await pilotPage.getByText('新信箱 changed@example.invalid 正等候管理員審核。').waitFor();
  assert.equal(sent.at(-1), 'change:changed@example.invalid');
  await pilotPage.getByRole('button', {name: '登出系統'}).click();
  await pilotPage.getByRole('button', {name: '寄送驗證碼'}).waitFor();
  assert.equal(await pilotPage.getByLabel(/登記信箱/).inputValue(), 'instructor@example.invalid');
  assert.equal(await pilotPage.getByRole('button', {name: '器材主清冊'}).count(), 0);
  await pilotPage.getByLabel('登記信箱').fill('admin@example.invalid');
  await pilotPage.getByRole('button', {name: '寄送驗證碼'}).click();
  await pilotPage.getByLabel('6 位數驗證碼').fill('123456');
  await pilotPage.getByRole('button', {name: '登入', exact: true}).click();
  await pilotPage.getByRole('button', {name: '帳號與備份'}).click();
  await pilotPage.getByRole('button', {name: '核准調任'}).click();
  await pilotPage.getByRole('status').getByText('已核准調任。').waitFor();
  assert.equal(await pilotPage.getByRole('button', {name: '核准調任'}).count(), 0);
  await pilotPage.getByRole('button', {name: '登出系統'}).click();
  // 一般系統網址可選「申請帳號」。含 ?signup 的網址會直接進入申請。
  await pilotPage.getByRole('button', {name: '申請帳號'}).click();
  await pilotPage.getByRole('heading', {name: '申請帳號'}).waitFor();
  await pilotPage.getByRole('button', {name: '返回登入'}).click();
  const register = async (unitId, email, unitName) => {
    await pilotPage.goto(url + '?signup');
    const unit = pilotPage.getByLabel('所屬單位');
    await unit.waitFor();
    assert.deepEqual(await unit.locator('option').allTextContents(), ['請選擇消防單位', '模擬東區分隊', '模擬西區分隊']);
    await unit.selectOption(unitId);
    await pilotPage.getByLabel('電子信箱').fill(email);
    await pilotPage.getByRole('button', {name: '寄送驗證碼'}).click();
    await pilotPage.getByRole('status').getByText('驗證碼已寄出，請到信箱查看。').waitFor();
    assert.equal(sent.at(-1), 'signup:' + email.toLowerCase() + ':' + unitId);
    assert.equal(await pilotPage.getByLabel('姓名', {exact: true}).count(), 0);
    await pilotPage.getByLabel('6 位數驗證碼').fill('654321');
    await pilotPage.getByRole('button', {name: '驗證信箱'}).click();
    await pilotPage.getByRole('heading', {name: '確認單位與個人資料'}).waitFor();
    await pilotPage.getByText(unitName, {exact: true}).waitFor();
    await pilotPage.getByLabel('姓名', {exact: true}).fill('模擬同仁');
    assert.deepEqual(await pilotPage.locator('#signup-profile select[name="jobTitle"]').locator('option').allTextContents(), ['請選擇職稱', '秘書', '科長', '科員', '大隊長', '副大隊長', '分隊長', '小隊長', '隊員']);
    await pilotPage.locator('#signup-profile select[name="jobTitle"]').selectOption('隊員');
    await pilotPage.getByRole('button', {name: '確認並送出申請'}).click();
  };
  await register('unit-east', 'wait@example.invalid', '模擬東區分隊');
  await pilotPage.getByRole('heading', {name: '申請已送出'}).waitFor();
  await pilotPage.getByText('已收到 wait@example.invalid 申請「模擬東區分隊」的帳號，正在等待管理員核准。').waitFor();
  await pilotPage.getByRole('button', {name: '返回登入'}).click();
  await register('unit-west', 'Member@Example.invalid', '模擬西區分隊');
  await pilotPage.getByRole('button', {name: '登出系統'}).waitFor();
  assert.equal(new URL(pilotPage.url()).search, '');

  const member = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  member.setDefaultTimeout(8000);
  member.on('pageerror', error => errors.push(error.message));
  await member.goto(url + '?role=UNIT');
  await member.getByRole('navigation').getByRole('button', { name: '器材現況' }).click();
  await member.getByRole('button', { name: '單位明細', exact: true }).click();
  await member.locator('[name="stockUnit"]').selectOption('unit-west');
  await member.getByRole('button', { name: '編輯本單位最新數量' }).click();
  assert.equal(await member.locator('[name="stockUnit"]').count(), 0);
  const scope = await member.locator('.stock-input').evaluateAll(fields => [...new Set(fields.map(field => field.dataset.unit))]);
  assert.deepEqual(scope, ['unit-east']);
  const stockField = member.locator('.stock-input[data-group="group-carabiner"]');
  await stockField.fill('29');
  await member.getByRole('button', { name: '儲存最新數量' }).click();
  await member.getByRole('status').getByText('已更新 1 筆最新數量。').waitFor();
  await member.locator('[name="stockUnit"]').selectOption('unit-east');
  await member.getByRole('button', { name: '編輯本單位最新數量' }).click();
  assert.equal(await stockField.inputValue(), '29');
  await member.close();

  // 外部網頁入口（GitHub Pages）：網頁不在 Google 網域，呼叫部署網址時不帶 Google 帳號 Cookie。
  // 桌機 Chrome、iPhone Safari 與 Android Chrome 各跑一次；瀏覽器先放入 Google 帳號 Cookie，確認不會送出。
  const webUrl = 'https://pages.example.invalid/hlcfd_equipments/';
  const favicon = readFileSync(new URL('../assets/favicon.png', import.meta.url));
  const deployment = 'AKfy' + 'c'.repeat(40);
  const devices = [
    ['桌機 Chrome', { viewport: { width: 1366, height: 900 } }],
    ['iPhone Safari', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3,
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' }],
    ['Android Chrome', { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2.6,
      userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36' }]
  ];
  for (const [deviceName, options] of devices) {
    const webContext = await browser.newContext(options);
    await webContext.addCookies([{ name: 'SID', value: 'simulated-google-account', domain: '.google.com', path: '/', secure: true }]);
    const web = await webContext.newPage();
    web.setDefaultTimeout(8000);
    web.on('pageerror', error => errors.push(deviceName + '：' + error.message));
    await web.route(webUrl, route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: webPage() }));
    await web.route(webUrl + 'favicon.png', route => route.fulfill({ contentType: 'image/png', body: favicon }));
    let webSignedIn = false;
    const cookies = [];
    await web.route('https://script.google.com/macros/s/' + deployment + '/exec', async route => {
      const request = route.request();
      cookies.push(request.headers().cookie || '');
      const { action, input, token } = JSON.parse(request.postData());
      let value;
      if (action === 'loginSend') value = { ok: true, value: { email: input.email } };
      else if (action === 'loginVerify') { webSignedIn = input.code === '123456'; value = webSignedIn ? { ok: true, value: session } : { ok: false, error: '驗證碼錯誤，請再確認。' }; }
      else if (!webSignedIn || token !== session) value = { ok: false, login: true, error: '請以名單上的信箱登入。' };
      else { if (action === 'logout') webSignedIn = false; value = { ok: true, pilot: true, value: dashboard }; }
      await route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify(value) });
    });
    await web.goto(webUrl);
    const icon = web.locator('link[rel="icon"]');
    assert.equal(await icon.getAttribute('href'), './favicon.png');
    assert.deepEqual(await icon.evaluate(async entry => {
      const image = new Image();
      image.src = entry.href;
      await image.decode();
      return [image.naturalWidth, image.naturalHeight];
    }), [64, 64]);
    await web.getByRole('heading', { name: '請使用完整連結開啟' }).waitFor();
    await web.goto(webUrl + '#api=https://evil.example.invalid/steal');
    await web.getByRole('heading', { name: '請使用完整連結開啟' }).waitFor();
    await web.goto(webUrl + '#api=https://script.google.com/macros/s/' + deployment + '/exec');
    await web.getByLabel('登記信箱').fill('instructor@example.invalid');
    await web.getByRole('button', { name: '寄送驗證碼' }).click();
    await web.getByLabel('6 位數驗證碼').fill('123456');
    await web.getByRole('button', { name: '登入', exact: true }).click();
    const logout = options.isMobile ? web.locator('#account [data-logout]') : web.getByRole('button', { name: '登出系統' });
    await logout.waitFor();
    // 網址保留部署 ID，書籤與手機「加入主畫面」都能直接開啟。
    assert.equal(new URL(web.url()).hash, '#api=' + deployment, deviceName);
    if (options.isMobile) {
      const bar = await web.locator('#navigation').boundingBox();
      assert.ok(bar.y + bar.height <= options.viewport.height, deviceName + ' 導覽列不在畫面內');
      assert.equal(await web.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, deviceName + ' 出現左右捲動');
    }
    await web.goto(webUrl);
    assert.equal(new URL(web.url()).hash, '#api=' + deployment, deviceName);
    await logout.click();
    await web.getByRole('button', { name: '寄送驗證碼' }).waitFor();
    assert.ok(cookies.length >= 4 && cookies.every(cookie => cookie === ''), deviceName + ' 不應送出 Google Cookie');
    await webContext.close();
  }

  await checkQrLogin(browser);

  // 獨立模擬工作階段，以兩個單位驗證手機上的個裝配發。
  const issuePage = await browser.newPage({ viewport: { width: 390, height: 844 } });
  issuePage.setDefaultTimeout(8000);
  issuePage.on('pageerror', error => errors.push(error.message));
  await issuePage.goto(url);
  const fixture = async (name, input) => {
    const response = await issuePage.request.post(url + '/api', { data: { name, input } });
    const body = await response.json();
    assert.ok(body.ok, body.error);
    return body.value;
  };
  const personalGroup = await fixture('saveCatalog', { table: 'Groups', name: '模擬救助手套', measure: '雙', active: true, tags: ['個人裝備'] });
  const personalItem = await fixture('saveCatalog', { table: 'Equipment', groupIds: [personalGroup.id], name: '模擬手套', active: true, price: 10 });
  const brigadeUnit = await fixture('saveCatalog', { table: 'Units', name: '模擬第一大隊', active: true, staffActual: 0 });
  for (const [id, staffActual] of [['unit-east', 2], ['unit-west', 3]]) {
    await fixture('saveCatalog', { table: 'Units', id, name: id, active: true, staffActual, parentId: brigadeUnit.id });
  }
  let issuePlan = await fixture('savePlan', { year: 2026, name: '模擬手套採購', budget: 200 });
  issuePlan = await fixture('selectItem', { planId: issuePlan.id, version: issuePlan.version, equipmentId: personalItem.id, quantity: 10, unitPrice: 10 });
  await fixture('confirmPlan', { planId: issuePlan.id, version: issuePlan.version });
  await issuePage.reload();
  await issuePage.getByRole('navigation').getByRole('button', { name: '系統分級' }).click();
  await issuePage.getByRole('button', { name: '個人裝備配發', exact: true }).click();
  const issueForm = issuePage.locator('#personal-form');
  // 單位依大隊分區：可全選、全不選，或勾選大隊連同下轄單位。
  const checkedUnits = () => issueForm.locator('[name="unitId"]:checked').count();
  await issueForm.getByRole('button', { name: '全選', exact: true }).click();
  assert.equal(await checkedUnits(), 3);
  await issueForm.getByRole('button', { name: '全不選', exact: true }).click();
  assert.equal(await checkedUnits(), 0);
  const brigadeAll = issueForm.locator('.brigade-card', { hasText: '模擬第一大隊' }).locator('[data-brigade-all]');
  await brigadeAll.check();
  assert.equal(await checkedUnits(), 3);
  await issueForm.getByLabel(/unit-west/).uncheck();
  assert.equal(await brigadeAll.evaluate(box => box.indeterminate), true);
  await issueForm.getByLabel(/unit-west/).check();
  assert.equal(await brigadeAll.evaluate(box => box.checked && !box.indeterminate), true);
  // 配發標準以編輯模式一次儲存，可把品項歸入組合。
  await issuePage.getByRole('button', { name: '編輯配發標準' }).click();
  await issuePage.locator('#personal-standards [name="rate"]').fill('2');
  await issuePage.locator('#personal-standards [name="set"]').fill('模擬防護組');
  await issuePage.getByRole('button', { name: '儲存配發標準' }).click();
  await issuePage.getByRole('status').getByText('個人裝備配發標準已儲存。').waitFor();
  await pageSearch('personal', issuePage).fill('模擬防護組');
  await issuePage.locator('.personal-table .set-head', { hasText: '模擬防護組' }).waitFor();
  await issuePage.getByText('10 雙', { exact: true }).waitFor();
  await pageSearch('personal', issuePage).clear();
  await issueForm.getByLabel('已確認的採購選品').selectOption({ index: 1 });
  assert.match(await issuePage.locator('#personal-issue-detail').textContent(), /unit-east 4 雙、unit-west 6 雙/);
  await issueForm.getByRole('button', { name: '登錄所選單位配發' }).click();
  await issuePage.getByRole('status').getByText('個人裝備已依各單位人數登錄配發。').waitFor();
  await issuePage.getByRole('navigation').getByRole('button', { name: '採購選品' }).click();
  const personalPlan = issuePage.locator('#plan-form');
  await personalPlan.getByLabel('採購案名稱').fill('模擬個人裝備分項採購');
  await personalPlan.getByLabel('預算金額（元）').fill('200');
  await personalPlan.getByRole('button', { name: '建立採購案' }).click();
  await issuePage.getByRole('status').getByText('採購案已儲存。').waitFor();
  const personalAdd = issuePage.locator('#plan-kit-form');
  await personalAdd.locator('[name="kitId"]').selectOption({ label: '個人裝備' });
  assert.equal(await personalAdd.locator('[name="level"]').isVisible(), false);
  await personalAdd.locator('#plan-item-picker summary').click();
  assert.equal(await personalAdd.getByLabel(/模擬救助手套/).isChecked(), true);
  await personalAdd.getByLabel(/unit-east/).check();
  await personalAdd.getByLabel(/unit-west/).check();
  await personalAdd.locator('#plan-kit-preview').getByText('模擬救助手套 4 雙').waitFor();
  await personalAdd.locator('#plan-kit-preview').getByText('模擬救助手套 6 雙').waitFor();
  await personalAdd.getByRole('button', { name: '加入採購案' }).click();
  await issuePage.getByRole('status').getByText('已為 2 個單位加入「個人裝備」。').waitFor();
  const gloveNeed = issuePage.getByRole('row').filter({ hasText: '模擬救助手套' }).filter({ hasText: '尚未選品' });
  await gloveNeed.getByText('10 雙').waitFor();
  // 系統大清冊複選帶入兩個組合，保留原本的未儲存修改，儲存後各組合獨立。
  const copySource = await fixture('saveKit', { name: '模擬組合來源', active: true });
  const copyTarget = await fixture('saveKit', { name: '模擬組合目標', active: true });
  const tapeGroup = await fixture('saveCatalog', { table: 'Groups', name: '模擬系統膠帶', measure: '台',
    active: true, baseName: '模擬膠帶台', consumables: [{ name: '模擬膠帶', measure: '捲' }] });
  await fixture('saveKitLayout', { kitId: copySource.id, parts: [
    { name: '模擬行進組', q1: 1, q2: 2, q3: 3, items: [{ groupId: 'group-carabiner', quantity: 2 }] },
    { name: '模擬提拉組', q1: 0, q2: 1, q3: 2, basis: 'ACTUAL', perPeople: 3, note: '模擬備註', items: [{ groupId: 'group-pulley', quantity: 4 }] }
  ] });
  const longGrid = await fixture('saveKit', { name: '模擬長清冊', active: true });
  await fixture('saveKitLayout', { kitId: longGrid.id,
    descriptions: ['說明'.repeat(30), '', ''],
    parts: Array.from({ length: 22 }, (_, index) => ({ groupId: 'group-rope', length: index + 1, q1: 1, q2: 2, q3: 3 }))
  });
  const stockKit = await fixture('saveKit', { name: '模擬車禍救援現況', active: true });
  const cornerGuard = await fixture('saveCatalog', { table: 'Groups', name: '模擬銳角保護貼膜', measure: '組', active: true,
    baseName: '模擬貼膜主體', consumables: [{ name: '模擬貼膜捲', measure: '捲' }, { name: '模擬貼膜片', measure: '張' }] });
  await fixture('saveKitLayout', { kitId: stockKit.id, parts: [
    ...Array.from({ length: 30 }, (_, index) => ({ groupId: 'group-rope', length: index + 1, q1: 1, q2: 0, q3: 0 })),
    { groupId: tapeGroup.id, scope: 'BASE', q1: 2, q2: 0, q3: 0 },
    { groupId: tapeGroup.id, scope: 'REFILL', q1: 6, q2: 0, q3: 0 },
    { groupId: cornerGuard.id, q1: 0, q2: 2, q3: 0 }
  ] });
  await fixture('saveKitRecommendations', { changes: [
    { unitId: 'unit-east', kitId: stockKit.id, level: 1 },
    { unitId: 'unit-west', kitId: stockKit.id, level: 1, sets: 5 }
  ] });
  await issuePage.reload();
  const issueNav = issuePage.getByRole('navigation');
  await issueNav.getByRole('button', { name: '器材現況' }).click();
  const issueStockSearch = pageSearch('stock', issuePage);
  await issuePage.getByRole('button', { name: '單位明細', exact: true }).click();
  const beyondDefault = issuePage.locator('.stock-board th[data-search-default-hidden]').first();
  const beyondName = (await beyondDefault.textContent()).replace(/\s+（[^（）]+）$/, '').trim();
  assert.equal(await beyondDefault.isVisible(), false);
  await issueStockSearch.fill(beyondName);
  assert.equal(await beyondDefault.isVisible(), true);
  await issueStockSearch.clear();
  assert.equal(await beyondDefault.isVisible(), false);
  await issuePage.getByRole('button', { name: '缺額排行', exact: true }).click();
  await issuePage.locator('[name="stockKit"]').selectOption(stockKit.id);
  await issuePage.locator('[name="stockUnit"]').selectOption('unit-east');
  const cornerRank = issuePage.getByRole('row').filter({ hasText: '模擬銳角保護貼膜' });
  assert.match(await cornerRank.locator('td').nth(2).textContent(), /未回報$/);
  await issuePage.getByRole('button', { name: '單位明細', exact: true }).click();
  const stockBoard = issuePage.locator('.stock-board');
  assert.equal(await stockBoard.getByRole('columnheader').count(), 37);
  const stockHeaders = await stockBoard.getByRole('columnheader').allTextContents();
  const tapeHeader = stockHeaders.findIndex(name => name.includes('主件：模擬膠帶台'));
  assert.ok(tapeHeader > 0);
  assert.match(stockHeaders[tapeHeader + 1], /耗材：模擬膠帶\s*（捲）/);
  const cornerHeader = stockHeaders.findIndex(name => name.includes('主件：模擬貼膜主體'));
  assert.ok(cornerHeader > 0);
  assert.match(stockHeaders[cornerHeader + 1], /耗材：模擬貼膜捲\s*（捲）/);
  assert.match(stockHeaders[cornerHeader + 2], /耗材：模擬貼膜片\s*（張）/);
  const stockUnit = issuePage.locator('[name="stockUnit"]');
  await stockUnit.selectOption('');
  await issuePage.getByRole('button', { name: '編輯最新數量' }).click();
  for (const width of [1366, 390]) {
    await issuePage.setViewportSize({ width, height: 844 });
    const alignment = await stockBoard.evaluate(table => {
      const scroller = table.parentElement;
      scroller.scrollLeft = 80;
      const headers = [...table.tHead.rows[0].cells];
      const center = element => {
        const bounds = element.getBoundingClientRect();
        return bounds.left + bounds.width / 2;
      };
      const inputs = [...table.querySelectorAll('.stock-input')];
      return {
        standards: [...new Set([...table.querySelectorAll('.stock-standard')].map(node => node.textContent))],
        maximumOffset: Math.max(...inputs.map(input => Math.abs(center(input) - center(headers[input.closest('td').cellIndex])))),
        minimumWidth: Math.min(...inputs.map(input => input.getBoundingClientRect().width)),
        scrollsInsideTable: scroller.scrollLeft > 0 && document.documentElement.scrollWidth <= innerWidth,
        frozenUnitColumn: Math.abs(headers[0].getBoundingClientRect().left - scroller.getBoundingClientRect().left) <= 2
      };
    });
    for (const standard of ['標準 —', '標準 2', '標準 10']) assert.ok(alignment.standards.includes(standard));
    assert.ok(alignment.maximumOffset <= 1, `寬度 ${width}px 的數量輸入框偏移 ${alignment.maximumOffset}px`);
    assert.ok(alignment.minimumWidth >= 80, `寬度 ${width}px 的數量輸入框被壓縮`);
    assert.ok(alignment.scrollsInsideTable && alignment.frozenUnitColumn);
  }
  await stockUnit.selectOption('unit-east');
  const tapeBase = stockBoard.getByLabel(/模擬膠帶台最新數量/);
  const tapeRefill = stockBoard.getByLabel(/耗材：模擬膠帶最新數量/);
  const cornerSet = stockBoard.getByLabel(/模擬銳角保護貼膜最新數量/);
  const cornerBase = stockBoard.getByLabel(/主件：模擬貼膜主體最新數量/);
  const cornerRoll = stockBoard.getByLabel(/耗材：模擬貼膜捲最新數量/);
  const cornerSheet = stockBoard.getByLabel(/耗材：模擬貼膜片最新數量/);
  assert.deepEqual(await Promise.all([cornerBase.inputValue(), cornerRoll.inputValue(), cornerSheet.inputValue()]), ['', '', '']);
  await tapeBase.fill('2');
  await tapeRefill.fill('0');
  await issueStockSearch.fill('模擬貼膜');
  assert.equal(await tapeBase.isVisible(), false);
  await cornerBase.fill('3');
  await cornerRoll.fill('7');
  await issuePage.getByRole('button', { name: '儲存最新數量' }).click();
  await issuePage.getByRole('status').getByText('已更新 4 筆最新數量。').waitFor();
  await issueStockSearch.clear();
  await issuePage.getByRole('button', { name: '編輯最新數量' }).click();
  assert.deepEqual(await Promise.all([tapeBase.inputValue(), tapeRefill.inputValue(), cornerSet.inputValue(),
    cornerBase.inputValue(), cornerRoll.inputValue(), cornerSheet.inputValue()]), ['2', '0', '', '3', '7', '']);
  await issuePage.getByRole('button', { name: '取消', exact: true }).click();
  // 缺額清冊依分項扣庫存、比價及帶入，採購主件和耗材可分開儲存。
  const shortageKit = await fixture('saveKit', { name: '模擬車禍救援採購', active: true });
  await fixture('saveKitLayout', { kitId: shortageKit.id, parts: [
    { groupId: tapeGroup.id, scope: 'BASE', q1: 5, q2: 0, q3: 0 },
    { groupId: tapeGroup.id, scope: 'REFILL', q1: 6, q2: 0, q3: 0 },
    { groupId: cornerGuard.id, scope: 'BASE', q1: 5, q2: 0, q3: 0 },
    { groupId: cornerGuard.id, scope: 'REFILL', q1: 12, q2: 0, q3: 0 },
    { groupId: cornerGuard.id, scope: 'REFILL:2', q1: 4, q2: 0, q3: 0 }
  ] });
  await fixture('saveKitRecommendations', { changes: [{ unitId: 'unit-east', kitId: shortageKit.id, level: 1 }] });
  await fixture('saveCatalog', { table: 'Equipment', groupIds: [tapeGroup.id], name: '模擬膠帶品項', price: 600, basePrice: 400, refillPrice: 200, active: true });
  const filmBaseModel = await fixture('saveCatalog', { table: 'Equipment', groupIds: [cornerGuard.id], name: '模擬貼膜甲款', price: 600, basePrice: 200, refillPrice: 90, active: true,
    consumables: { 'REFILL:2': { price: 70 } } });
  const filmRollModel = await fixture('saveCatalog', { table: 'Equipment', groupIds: [cornerGuard.id], name: '模擬貼膜乙款', price: 700, basePrice: 350, refillPrice: 40, active: true,
    consumables: { 'REFILL:2': { price: 50 } } });
  const shortagePlan = await fixture('savePlan', { year: 2026, name: '模擬分項缺額採購案', budget: 10000 });
  await issuePage.reload();
  await issueNav.getByRole('button', { name: '採購選品' }).click();
  await issuePage.locator('[name="planChooser"]').selectOption(shortagePlan.id);
  const componentForm = issuePage.locator('#item-form');
  const itemKitFilter = componentForm.locator('[name="itemKit"]');
  const filteredItems = componentForm.locator('[name="equipmentId"]');
  await itemKitFilter.selectOption(stockKit.id);
  const selectable = await filteredItems.locator('option:not([disabled])').evaluateAll(entries => entries.map(entry => entry.value));
  assert.ok(selectable.some(value => value.startsWith(tapeGroup.id + '|')));
  assert.ok(selectable.includes(cornerGuard.id + '|' + filmRollModel.id));
  assert.ok(!selectable.includes('group-carabiner|equipment-carabiner'));
  await filteredItems.selectOption(selectable.find(value => value.startsWith(tapeGroup.id + '|')));
  await componentForm.locator('[name="scope"]').selectOption('BASE');
  assert.equal(await componentForm.locator('[name="unitPrice"]').inputValue(), '400');
  await filteredItems.selectOption(cornerGuard.id + '|' + filmRollModel.id);
  await componentForm.locator('[name="scope"]').selectOption('REFILL');
  assert.equal(await componentForm.locator('[name="unitPrice"]').inputValue(), '40');

  const componentShortages = issuePage.locator('section.panel', { has: issuePage.getByRole('heading', { name: '缺額清冊' }) });
  await componentShortages.locator('[name="stockKit"]').selectOption(shortageKit.id);
  await componentShortages.locator('[name="stockUnit"]').selectOption('unit-east');
  const componentRow = name => componentShortages.getByRole('row').filter({ hasText: name });
  const shortageAmount = async row => (await row.locator('td').nth(1).textContent()).replace(/^缺額/, '');
  assert.equal(await shortageAmount(componentRow('主件：模擬膠帶台')), '3 台');
  assert.equal(await shortageAmount(componentRow('耗材：模擬膠帶')), '6 捲');
  for (const [name, scope, count, unit, price, model] of [
    ['主件：模擬貼膜主體', 'BASE', '2', '組', '200', filmBaseModel],
    ['耗材：模擬貼膜捲', 'REFILL', '5', '捲', '40', filmRollModel],
    ['耗材：模擬貼膜片', 'REFILL:2', '4', '張', '50', filmRollModel]
  ]) {
    const row = componentRow(name);
    assert.equal(await shortageAmount(row), count + ' ' + unit);
    await row.getByRole('button', { name: '帶入選品' }).click();
    assert.equal(await componentForm.locator('[name="equipmentId"]').inputValue(), cornerGuard.id + '|' + model.id);
    assert.equal(await componentForm.locator('[name="scope"]').inputValue(), scope);
    assert.equal(await componentForm.locator('[name="quantity"]').inputValue(), count);
    assert.equal(await componentForm.locator('[name="unitPrice"]').inputValue(), price);
    await componentForm.getByRole('button', { name: '儲存選品' }).click();
    await issuePage.getByRole('status').getByText('選品已儲存。').waitFor();
  }
  const savedComponents = issuePage.locator('section.panel', { has: issuePage.getByRole('heading', { name: '選品明細' }) });
  for (const component of ['模擬貼膜主體', '模擬貼膜捲', '模擬貼膜片']) {
    await savedComponents.getByRole('row').filter({ hasText: component }).waitFor();
  }
  const purchaseTable = issuePage.locator('.purchase-detail');
  const purchaseOrder = () => purchaseTable.locator('[data-purchase-drag]').evaluateAll(handles => handles.map(handle => handle.dataset.purchaseDrag));
  const originalPurchaseOrder = await purchaseOrder();
  assert.equal(await purchaseTable.getByRole('button', { name: /^(上移|下移) / }).count(), 0);
  for (const width of [1366, 390]) {
    await issuePage.setViewportSize({ width, height: 844 });
    const scroll = await purchaseTable.evaluate(async table => {
      const box = table.parentElement;
      const th = table.tHead.rows[0].cells[0];
      box.style.maxHeight = '90px';
      box.scrollTop = 60;
      await new Promise(resolve => requestAnimationFrame(resolve));
      const result = { top: box.scrollTop, offset: th.getBoundingClientRect().top - box.getBoundingClientRect().top };
      box.style.removeProperty('max-height');
      box.scrollTop = 0;
      return result;
    });
    assert.ok(scroll.top > 0 && Math.abs(scroll.offset) <= 1, `寬度 ${width}px 的表頭應保持固定`);
  }
  await purchaseTable.locator('[data-purchase-drag]').first().click();
  const moveDialog = issuePage.getByRole('dialog');
  await moveDialog.getByLabel('移到第幾列').fill('2');
  await moveDialog.getByRole('button', { name: '移動', exact: true }).click();
  await issuePage.getByRole('status').getByText('選品順序已儲存。').waitFor();
  const reordered = [originalPurchaseOrder[1], originalPurchaseOrder[0], originalPurchaseOrder[2]];
  assert.deepEqual(await purchaseOrder(), reordered);
  const lastHandle = purchaseTable.locator('[data-purchase-drag]').last();
  await lastHandle.scrollIntoViewIfNeeded();
  const origin = await lastHandle.boundingBox();
  const targetRow = await purchaseTable.locator('tbody tr').nth(1).boundingBox();
  await issuePage.mouse.move(origin.x + origin.width / 2, origin.y + origin.height / 2);
  await issuePage.mouse.down();
  await issuePage.mouse.move(origin.x + origin.width / 2, targetRow.y + 8, { steps: 5 });
  await issuePage.mouse.up();
  await issuePage.getByRole('status').getByText('選品順序已儲存。').waitFor();
  assert.deepEqual(await purchaseOrder(), [reordered[0], reordered[2], reordered[1]]);
  const firstQty = purchaseTable.locator('[data-item-qty]').first();
  await firstQty.evaluate(field => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', '7\t40\n4\t50');
    field.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  });
  await issuePage.getByRole('status').getByText('已儲存 2 列選品。').waitFor();
  assert.equal(await firstQty.inputValue(), '7');
  const printable = issuePage.waitForEvent('popup');
  await issuePage.getByRole('button', { name: '匯出 PDF', exact: true }).click();
  const printPage = await printable;
  await printPage.getByRole('heading', { name: '模擬分項缺額採購案－選品明細' }).waitFor();
  assert.equal(await printPage.getByRole('columnheader', { name: '備品' }).count(), 1);
  await printPage.close();
  const completionKit = await fixture('saveKit', { name: '模擬補齊後成套', active: true });
  await fixture('saveKitLayout', { kitId: completionKit.id, parts: [
    { groupId: cornerGuard.id, scope: 'BASE', q1: 3, q2: 3, q3: 3 },
    { groupId: cornerGuard.id, scope: 'REFILL', q1: 4, q2: 4, q3: 4 }
  ] });
  const completionBoard = await fixture('dashboard');
  const completionPart = completionBoard.kitParts.find(part => part.kitId === completionKit.id && part.scope === 'BASE');
  const completionPlan = completionBoard.plans.find(plan => plan.id === shortagePlan.id);
  await fixture('savePlanKit', { planId: completionPlan.id, version: completionPlan.version, kitId: completionKit.id, level: 1, quantity: 1, unitId: 'unit-east', owned: { [completionPart.id]: 1 } });
  await issuePage.reload();
  await issueNav.getByRole('button', { name: '採購選品' }).click();
  await issuePage.locator('[name="planChooser"]').selectOption(shortagePlan.id);
  const completionMatrix = issuePage.getByRole('region', { name: '採購分配矩陣' });
  assert.equal(await purchaseTable.evaluate(element =>
    Boolean(element.compareDocumentPosition(document.querySelector('.procurement-matrix')) & Node.DOCUMENT_POSITION_FOLLOWING)), true);
  const systemToggle = completionMatrix.getByRole('button', { name: '模擬補齊後成套', exact: true });
  await completionMatrix.getByText('第一級 · 採購後成套').waitFor();
  const kitRows = completionMatrix.locator('.matrix-components tr');
  assert.equal(await kitRows.count(), 2);
  assert.equal(await systemToggle.getAttribute('aria-expanded'), 'false');
  assert.equal(await kitRows.first().isVisible(), false);
  assert.equal(await kitRows.last().isVisible(), false);
  await pageSearch('procurement', issuePage).fill('模擬貼膜主體');
  assert.equal(await systemToggle.getAttribute('aria-expanded'), 'true');
  assert.equal(await kitRows.first().isVisible(), true);
  assert.equal(await kitRows.last().isVisible(), false);
  await pageSearch('procurement', issuePage).clear();
  assert.equal(await systemToggle.getAttribute('aria-expanded'), 'false');
  const looseItem = completionMatrix.getByRole('row').filter({ hasText: '模擬貼膜片' });
  await looseItem.waitFor();
  await systemToggle.click();
  assert.equal(await systemToggle.getAttribute('aria-expanded'), 'true');
  await kitRows.first().getByText('標準 3 組・已有 1・需補 2').waitFor();
  await kitRows.last().getByText('標準 4 捲・已有 0・需補 4').waitFor();
  assert.equal(await completionMatrix.getByRole('row').filter({ hasText: '模擬貼膜主體' }).count(), 1);
  await systemToggle.press('Enter');
  assert.equal(await kitRows.first().isVisible(), false);
  assert.equal(await kitRows.last().isVisible(), false);
  await looseItem.waitFor();
  await issuePage.locator('[name="planChooser"]').selectOption('');
  await issueNav.getByRole('button', { name: '系統分級' }).click();
  const widths = () => issuePage.locator('.kit-grid-scroll thead tr:first-child').evaluateAll(headers =>
    headers.map(row => Array.from(row.cells, cell => cell.getBoundingClientRect().width)));
  await issuePage.setViewportSize({ width: 1366, height: 900 });
  const desktopWidths = await widths();
  assert.ok(desktopWidths.length >= 3);
  for (const row of desktopWidths) assert.deepEqual(row, desktopWidths[0]);
  await issuePage.setViewportSize({ width: 390, height: 844 });
  const mobileWidths = await widths();
  for (const row of mobileWidths) assert.deepEqual(row, mobileWidths[0]);
  const frozenGrid = issuePage.getByRole('region', { name: '模擬長清冊 分級清冊' });
  await pageSearch('kits', issuePage).fill('模擬長清冊');
  await frozenGrid.waitFor();
  assert.equal(await issuePage.locator('details.kit-grid-card:visible').count(), 1);
  await pageSearch('kits', issuePage).clear();
  await frozenGrid.evaluate(region => region.scrollIntoView({ block: 'center' }));
  const frozen = await frozenGrid.evaluate(async region => {
    const header = region.querySelector('thead tr:first-child');
    const lastRow = region.querySelector('tbody tr:last-child');
    region.scrollTop = region.scrollHeight;
    region.scrollLeft = region.scrollWidth;
    await new Promise(resolve => requestAnimationFrame(resolve));
    const bounds = region.getBoundingClientRect();
    return { top: header.cells[2].getBoundingClientRect().top - bounds.top,
      corner: header.cells[0].getBoundingClientRect().left - bounds.left,
      left: lastRow.cells[0].getBoundingClientRect().left - bounds.left,
      scrolled: region.scrollTop > 0 && region.scrollLeft > 0,
      noPageOverflow: document.documentElement.scrollWidth <= window.innerWidth };
  });
  assert.deepEqual(frozen, { top: 0, corner: 0, left: 0, scrolled: true, noPageOverflow: true });
  // 窄螢幕上的組合逐項列出主件、各耗材和數量；編輯控制不跨進等級欄。
  const mobileKit = await fixture('saveKit', { name: '模擬手機組合', active: true });
  await fixture('saveKitLayout', { kitId: mobileKit.id, parts: [{
    name: '模擬保護套組', q1: 2, q2: 3, q3: 0, items: [
      { groupId: cornerGuard.id, scope: 'BASE', quantity: 1 },
      { groupId: cornerGuard.id, scope: 'REFILL', quantity: 2 },
      { groupId: cornerGuard.id, scope: 'REFILL:2', quantity: 3 },
      { groupId: 'group-carabiner', quantity: 5 }
    ]
  }] });
  const kitPhone = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    storageState: await issuePage.context().storageState() });
  kitPhone.setDefaultTimeout(8000);
  kitPhone.on('pageerror', error => errors.push(error.message));
  await kitPhone.goto(url);
  await kitPhone.getByRole('navigation').getByRole('button', { name: '系統分級' }).click();
  const mobileCard = kitPhone.locator('details[data-kit="' + mobileKit.id + '"]');
  const mobileSet = mobileCard.locator('tr[data-set]').first();
  await mobileSet.waitFor();
  const setQuantities = (scope, selector) => scope.locator(selector + ' .kit-item-quantity').allTextContents();
  const secondLevel = '[data-level="2"]';
  assert.deepEqual(await setQuantities(mobileSet, '.set-items'), ['×1', '×2', '×3', '×5']);
  assert.deepEqual(await setQuantities(mobileSet, secondLevel), ['×3', '×6', '×9', '×15']);
  assert.equal(await mobileSet.locator('[data-level="3"] .kit-item-list').count(), 0);
  await mobileCard.getByRole('button', { name: '編輯', exact: true }).click();
  await mobileSet.locator('[data-row-toggle]').click();
  const editorFits = fieldset => fieldset.evaluate(node => {
    const fieldBounds = node.getBoundingClientRect();
    const column = node.closest('th').getBoundingClientRect();
    // 收合的 details 內容在 Chromium 仍有版面方框，以 checkVisibility() 排除看不到的控制項。
    const controls = [...node.querySelectorAll('input, select, button')].filter(field => field.getClientRects().length && field.checkVisibility());
    return fieldBounds.right <= column.right && document.documentElement.scrollWidth <= innerWidth &&
      controls.every(field => {
        const bounds = field.getBoundingClientRect();
        return bounds.left >= fieldBounds.left && bounds.right <= fieldBounds.right && bounds.height >= 44 &&
          (!field.matches('input, select') || getComputedStyle(field).fontSize === '16px');
      });
  });
  for (const width of [320, 390]) {
    await kitPhone.setViewportSize({ width, height: 844 });
    await mobileCard.getByRole('button', { name: '＋ 加入組合', exact: true }).click();
    const newSet = mobileCard.locator('tr[data-set]').last();
    assert.equal(await editorFits(newSet.locator('fieldset.set-items-edit')), true);
    await pickItems(newSet.locator('[data-item-picker]'), cornerGuard.id);
    assert.equal(await editorFits(newSet.locator('fieldset.set-items-edit')), true);
    assert.equal(await editorFits(mobileSet.locator('fieldset.set-items-edit')), true);
    await newSet.locator('[data-remove-row]').click();
  }
  await mobileSet.getByLabel(/模擬貼膜捲每組數量/).fill('4');
  await mobileSet.getByLabel('第二級套數').fill('2');
  assert.deepEqual(await setQuantities(mobileSet, secondLevel), ['×2', '×8', '×6', '×10']);
  await mobileSet.locator('[data-row-toggle]').click();
  assert.deepEqual(await setQuantities(mobileSet, '.set-items'), ['×1', '×4', '×3', '×5']);
  await mobileCard.getByRole('button', { name: '儲存大清冊' }).click();
  await kitPhone.getByRole('status').getByText('大清冊已儲存。').waitFor();
  assert.deepEqual(await setQuantities(mobileSet, secondLevel), ['×2', '×8', '×6', '×10']);
  await kitPhone.close();
  const targetCard = issuePage.locator('details[data-kit="' + copyTarget.id + '"]');
  await targetCard.getByRole('button', { name: '編輯', exact: true }).click();
  assert.deepEqual(await widths(), mobileWidths);
  await targetCard.getByLabel('第一級定義').fill('編輯中的定義');
  await pickGroups(targetCard, tapeGroup.name);
  for (const [scope, quantity] of [['BASE', '2'], ['REFILL', '12']]) await targetCard.locator('tr[data-scope="' + scope + '"] [name="q1"]').fill(quantity);
  const copyPicker = targetCard.locator('[data-copy-set-picker]');
  await copyPicker.locator('summary').click();
  await copyPicker.getByLabel(/模擬行進組/).check();
  await copyPicker.getByLabel(/模擬提拉組/).check();
  await copyPicker.getByRole('button', { name: '加入勾選組合' }).click();
  const copiedRows = targetCard.locator('tr.set-row');
  assert.deepEqual(await copiedRows.locator('[name="name"]').evaluateAll(fields => fields.map(field => field.value)), ['模擬行進組', '模擬提拉組']);
  assert.equal(await copiedRows.nth(1).locator('[name="q3"]').inputValue(), '2');
  assert.equal(await copiedRows.nth(1).locator('[name="perPeople"]').inputValue(), '3');
  assert.equal(await copiedRows.nth(1).locator('[name="setQty"]').inputValue(), '4');
  assert.equal(await targetCard.getByLabel('第一級定義').inputValue(), '編輯中的定義');
  await copyPicker.locator('summary').click();
  await copyPicker.getByLabel(/模擬行進組/).check();
  await copyPicker.getByRole('button', { name: '加入勾選組合' }).click();
  await copyPicker.getByRole('alert').getByText(/已有同名的組合/).waitFor();
  assert.equal(await copiedRows.count(), 2);
  await copyPicker.locator('summary').press('Enter');
  await copiedRows.first().locator('[name="setQty"]').fill('5');
  await targetCard.getByRole('button', { name: '儲存大清冊' }).press('Enter');
  await issuePage.getByRole('status').getByText('大清冊已儲存。').waitFor();
  const copied = await fixture('dashboard');
  assert.deepEqual(copied.kitParts.filter(part => part.kitId === copyTarget.id && part.groupId === tapeGroup.id)
    .map(part => [part.scope, part.q1]), [['BASE', 2], ['REFILL', 12]]);
  const sourceSet = copied.kitParts.find(part => part.kitId === copySource.id && part.name === '模擬行進組');
  const targetSet = copied.kitParts.find(part => part.kitId === copyTarget.id && part.name === '模擬行進組');
  assert.notEqual(sourceSet.id, targetSet.id);
  const setQuantity = part => copied.kitOptionItems.find(item => item.optionId === copied.kitOptions.find(opt => opt.partId === part.id).id).quantity;
  assert.deepEqual([setQuantity(sourceSet), setQuantity(targetSet)], [2, 5]);
  await targetCard.getByRole('button', { name: '編輯', exact: true }).click();
  await targetCard.getByRole('button', { name: '＋ 加入單位加配組合' }).click();
  const addonRow = targetCard.locator('tr[data-unit-addon]');
  await addonRow.getByLabel('組合名稱').fill('模擬 RIT 組合');
  await pickItems(addonRow.locator('[data-item-picker]'), 'group-fan');
  await addonRow.locator('[name="setQty"]').fill('2');
  await targetCard.getByRole('button', { name: '儲存大清冊' }).press('Enter');
  await issuePage.getByRole('status').getByText('大清冊已儲存。').waitFor();
  await issuePage.getByRole('navigation').getByRole('button', { name: '建議配發量', exact: true }).click();
  await issuePage.getByRole('button', { name: '編輯等級', exact: true }).click();
  const eastKitLevel = issuePage.locator('.lv-select[data-unit="unit-east"][data-kit="' + copyTarget.id + '"]');
  await eastKitLevel.selectOption('3');
  const eastKitCell = issuePage.locator('td.lv-cell', { has: eastKitLevel });
  await eastKitCell.locator('.lv-addons summary').press('Enter');
  await eastKitCell.getByLabel(/模擬 RIT 組合加配組數/).fill('1');
  await issuePage.getByRole('button', { name: '儲存建議等級', exact: true }).press('Enter');
  await issuePage.locator('.lv-addon-summary').getByText('＋1 組 模擬 RIT 組合').waitFor();
  await issuePage.getByRole('navigation').getByRole('button', { name: '系統分級', exact: true }).click();
  await targetCard.locator('.kit-addon-units summary').press('Enter');
  await targetCard.getByText('unit-east 第三級 × 1 套 ＋1 組 模擬 RIT 組合').waitFor();
  await issuePage.getByRole('navigation').getByRole('button', { name: '採購選品', exact: true }).click();
  const addonPlanForm = issuePage.locator('#plan-form');
  await addonPlanForm.getByLabel('採購案名稱').fill('模擬加配組合採購');
  await addonPlanForm.getByLabel('預算金額（元）').fill('100000');
  await addonPlanForm.getByRole('button', { name: '建立採購案' }).press('Enter');
  await issuePage.getByRole('status').getByText('採購案已儲存。').waitFor();
  const planAddonForm = issuePage.locator('#plan-kit-form');
  await planAddonForm.locator('[name="kitId"]').selectOption(copyTarget.id);
  await planAddonForm.locator('#plan-item-picker summary').press('Enter');
  await planAddonForm.getByRole('button', { name: '清除品項勾選' }).click();
  await planAddonForm.getByLabel(/模擬 RIT 組合/).check();
  await planAddonForm.getByLabel('unit-east', { exact: true }).check();
  const addonPreview = planAddonForm.locator('#plan-kit-preview');
  await addonPreview.getByText(/第三級 ＋1 組 模擬 RIT 組合/).waitFor();
  await addonPreview.getByText('排煙通風 2 台').waitFor();
  await planAddonForm.getByRole('button', { name: '加入採購案' }).press('Enter');
  await issuePage.getByRole('status').getByText('已為 1 個單位加入「模擬組合目標」。').waitFor();
  await issuePage.close();

  // 系統管理員切換角色視角：桌機在側欄、手機在頁首開啟；切換中常駐提示，可一鍵回到管理員。
  const viewPage = await browser.newPage({ viewport: { width: 1366, height: 900 } });
  viewPage.on('pageerror', error => errors.push(error.message));
  await viewPage.goto(url + '/?role=ADMIN');
  const viewNav = viewPage.getByRole('navigation');
  await viewNav.getByRole('button', { name: '帳號與備份', exact: true }).waitFor();
  const sideSwitch = viewPage.locator('#identity [data-view-open]');
  await sideSwitch.click();
  const viewForm = viewPage.locator('#view-form');
  assert.equal(await viewPage.evaluate(() => document.activeElement?.name), 'viewRole');
  assert.equal(await viewForm.locator('[name="viewUnit"]').isVisible(), false);
  await viewForm.getByRole('button', { name: '取消' }).click();
  assert.equal(await viewPage.locator('#view-bar').isVisible(), false);
  assert.equal(await viewPage.evaluate(() => document.activeElement?.matches('#identity [data-view-open]')), true);
  await sideSwitch.click();
  await viewForm.locator('[name="viewRole"]').selectOption('UNIT');
  await viewForm.locator('[name="viewUnit"]').selectOption('unit-west');
  await viewForm.getByRole('button', { name: '套用視角' }).click();
  await viewPage.getByRole('status').getByText('已切換為「模擬西區分隊・單位填報人」視角。').waitFor();
  await viewPage.locator('#view-bar').getByText('目前以「模擬西區分隊・單位填報人」視角操作').waitFor();
  assert.equal(await viewNav.getByRole('button', { name: '帳號與備份', exact: true }).count(), 0);
  assert.match(await viewPage.locator('#identity b').innerText(), /單位填報人視角/);
  // 重新整理後仍維持視角；手機頁首也有切換按鈕與回到管理員。
  await viewPage.setViewportSize({ width: 390, height: 844 });
  await viewPage.reload();
  await viewPage.locator('#view-bar').getByText('目前以「模擬西區分隊・單位填報人」視角操作').waitFor();
  const headerSwitch = viewPage.locator('#account [data-view-open]');
  assert.ok((await headerSwitch.boundingBox()).height >= 38);
  const back = viewPage.locator('#view-bar').getByRole('button', { name: '回到系統管理員' });
  assert.ok((await back.boundingBox()).height >= 38);
  assert.equal(await viewPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  await back.click();
  await viewPage.getByRole('status').getByText('已回到系統管理員。').waitFor();
  assert.equal(await viewPage.locator('#view-bar').isVisible(), false);
  await viewNav.getByRole('button', { name: '帳號與備份', exact: true }).waitFor();
  await viewPage.close();

  // 教官團以上移／下移排定同一器材不同品牌的推薦順序，並為器材上傳照片；單位可看照片、不能刪除。
  const rankPage = await browser.newPage({ viewport: { width: 1366, height: 900 } });
  rankPage.on('pageerror', error => errors.push(error.message));
  rankPage.on('dialog', dialog => dialog.accept());
  await rankPage.goto(url + '/?role=INSTRUCTOR');
  await rankPage.getByRole('navigation').getByRole('button', { name: '器材主清冊', exact: true }).click();
  const rankRow = rankPage.locator('tr[data-catalog-group="group-rope"]');
  await rankRow.getByRole('button', { name: '推薦順序' }).click();
  const rankDialog = rankPage.locator('.rank-form');
  assert.deepEqual(await rankDialog.locator('.rank-caption').allInnerTexts(), ['模擬甲牌 R-100（救援繩）', '模擬乙牌 R-200（救援繩）']);
  await rankDialog.getByRole('button', { name: '下移「模擬甲牌 R-100（救援繩）」' }).click();
  assert.equal(await rankPage.evaluate(() => document.activeElement?.textContent), '上移');
  await rankDialog.getByRole('button', { name: '儲存推薦順序' }).click();
  await rankPage.getByRole('status').getByText('推薦順序已儲存。').waitFor();
  assert.equal(await rankRow.locator('.rank-line').innerText(), '推薦：1. 模擬乙牌 R-200（救援繩）　2. 模擬甲牌 R-100（救援繩）');
  await rankRow.getByRole('button', { name: '照片', exact: true }).click();
  const shot = await rankPage.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 3000;
    canvas.height = 2000;
    canvas.getContext('2d').fillRect(0, 0, 3000, 2000);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await rankPage.locator('[data-photo-upload]').setInputFiles({ name: '主繩外觀.png', mimeType: 'image/png', buffer: Buffer.from(shot, 'base64') });
  await rankPage.locator('.photo-frame img').waitFor();
  assert.equal(await rankPage.locator('.photo-card figcaption span').innerText(), '主繩外觀.jpg');
  // 上傳前縮小成長邊 1600 像素。
  assert.deepEqual(await rankPage.locator('.photo-frame img').evaluate(image => [image.naturalWidth, image.naturalHeight]), [1600, 1067]);
  await rankPage.getByRole('button', { name: '關閉' }).click();
  await rankRow.getByRole('button', { name: '照片（1）' }).waitFor();
  await rankPage.goto(url + '/?role=UNIT');
  await rankPage.getByRole('navigation').getByRole('button', { name: '器材主清冊', exact: true }).click();
  await rankPage.locator('tr[data-catalog-group="group-rope"]').getByRole('button', { name: '照片（1）' }).click();
  await rankPage.locator('.photo-frame img').waitFor();
  assert.equal(await rankPage.locator('[data-photo-remove], [data-photo-upload]').count(), 0);
  await rankPage.close();

  // 長清冊分段顯示：配發明細先列 100 筆，可再顯示或全部顯示；搜尋時比對尚未顯示的列。
  const longPage = await browser.newPage({ viewport: { width: 1366, height: 900 } });
  longPage.on('pageerror', error => errors.push(error.message));
  await longPage.goto(url + '/?role=ADMIN');
  await longPage.evaluate(async () => {
    const act = async (name, input) => {
      const reply = await (await fetch('/api', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, input, role: 'ADMIN' }) })).json();
      if (!reply.ok) throw new Error(name + '：' + reply.error);
      return reply.value;
    };
    let plan = await act('savePlan', { year: 2026, name: '模擬長清冊配發', budget: 300000 });
    plan = await act('selectItem', { planId: plan.id, version: plan.version, equipmentId: 'equipment-light-a', quantity: 65, unitPrice: 1800 });
    plan = await act('selectItem', { planId: plan.id, version: plan.version, equipmentId: 'equipment-carabiner', quantity: 65, unitPrice: 1200 });
    await act('confirmPlan', { planId: plan.id, version: plan.version });
    const items = (await act('dashboard')).items.filter(item => item.planId === plan.id);
    for (const item of items) for (let index = 0; index < 65; index++) {
      await act('allocate', { planItemId: item.id, unitId: index % 2 ? 'unit-east' : 'unit-west', quantity: 1, date: '2026-01-01', operationId: crypto.randomUUID() });
    }
  });
  await longPage.reload();
  await longPage.getByRole('navigation').getByRole('button', { name: '配發紀錄', exact: true }).click();
  const historyRows = longPage.locator('.panel', { hasText: '配發明細' }).locator('tbody tr');
  assert.equal(await historyRows.count(), 100);
  const more = longPage.locator('.table-more');
  assert.equal(await more.getByRole('status').innerText(), '已顯示 100 筆，共 131 筆');
  await more.getByRole('button', { name: '再顯示 31 筆' }).click();
  assert.equal(await historyRows.count(), 131);
  assert.equal(await longPage.locator('.table-more').count(), 0);
  await longPage.reload();
  await longPage.getByRole('navigation').getByRole('button', { name: '配發紀錄', exact: true }).click();
  await longPage.locator('input[data-equipment-query="history"]').fill('C-100');
  await longPage.locator('.panel', { hasText: '配發明細' }).locator('tbody tr:visible').first().waitFor();
  assert.equal(await historyRows.count(), 131);
  assert.equal(await longPage.locator('.panel', { hasText: '配發明細' }).locator('tbody tr:visible').count(), 65);
  await longPage.close();

  // 現有數量填報：同一器材出現在多個組合與系統時只列一次（例如鉤環），在該列註明用於哪些組合與其他系統。
  const sharedPage = await browser.newPage({ viewport: { width: 1366, height: 900 } });
  sharedPage.on('pageerror', error => errors.push(error.message));
  await sharedPage.goto(url + '/?role=ADMIN');
  await sharedPage.evaluate(async () => {
    const act = async (name, input) => {
      const reply = await (await fetch('/api', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, input, role: 'ADMIN' }) })).json();
      if (!reply.ok) throw new Error(name + '：' + reply.error);
      return reply.value;
    };
    const rope = await act('saveKit', { name: '模擬共用繩索系統', active: true });
    await act('saveKitLayout', { kitId: rope.id, parts: [
      { name: '模擬行進組', q1: 1, q2: 1, q3: 1, items: [{ groupId: 'group-carabiner', quantity: 2 }] },
      { name: '模擬提拉組', q1: 1, q2: 1, q3: 1, items: [{ groupId: 'group-pulley', quantity: 1 }, { groupId: 'group-carabiner', quantity: 3 }] },
      { name: '模擬確保組', q1: 1, q2: 1, q3: 1, items: [{ groupId: 'group-carabiner', quantity: 4 }] }] });
    const water = await act('saveKit', { name: '模擬共用水域系統', active: true });
    await act('saveKitLayout', { kitId: water.id, parts: [
      { name: '模擬拋繩組', q1: 1, q2: 1, q3: 1, items: [{ groupId: 'group-carabiner', quantity: 1 }, { groupId: 'group-rope', quantity: 1 }] }] });
    await act('saveKitRecommendations', { changes: [{ unitId: 'unit-east', kitId: rope.id, level: 1 }, { unitId: 'unit-east', kitId: water.id, level: 1 }] });
  });
  await sharedPage.goto(url + '/?role=UNIT');
  await sharedPage.getByRole('navigation').getByRole('button', { name: '現有數量填報' }).click();
  const sharedTable = sharedPage.locator('.holding-table');
  const carabinerRows = sharedTable.getByRole('row').filter({ has: sharedPage.locator('th[scope="row"]', { hasText: '繩索救援鉤環' }) });
  await carabinerRows.first().waitFor();
  assert.equal(await carabinerRows.count(), 1);
  assert.equal(await sharedPage.getByLabel('繩索救援鉤環現有數量', { exact: true }).count(), 1);
  assert.match(await carabinerRows.innerText(), /模擬行進組、模擬提拉組、模擬確保組\s*其他系統也需要：模擬共用水域系統/);
  assert.equal(await sharedTable.getByText('同一項，在', { exact: false }).count(), 0);
  await sharedTable.getByRole('rowgroup').filter({ hasText: '模擬共用水域系統' }).getByText('繩索救援繩').waitFor();
  await sharedPage.close();

  const forged = await fetch(url + '/api', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: 'fem-demo=' + randomBytes(18).toString('hex') },
    body: JSON.stringify({ name: 'dashboard' })
  });
  assert.equal(forged.status, 401);
  // 版面對齊稽核：建立含系統、組合、採購案與調查的模擬資料，逐一檢查所有角色、分頁與編輯表單。
  const misaligned = await auditLayout(browser, url);
  assert.equal(misaligned.length, 0, '版面對齊稽核發現不對齊：\n' + misaligned.join('\n'));
  console.log('版面對齊稽核通過：' + misaligned.checked.length + ' 個畫面。');
  if (process.env.FEM_AUDIT_LIST) console.log(misaligned.checked.join('\n'));
  assert.deepEqual(errors, []);
  console.log('Chromium 桌機與 390px 手機流程通過，含教官團、現有數量填報、採購、配發、PDF 與跨預覽備份還原。');
} finally {
  await browser?.close();
  source.close();
  target.close();
}
