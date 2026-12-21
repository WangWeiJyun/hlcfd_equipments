import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { once } from 'node:events';
import { chromium } from 'playwright-core';
import { previewServer } from './preview.mjs';

// 版面對齊稽核：逐一開啟各角色的每個分頁（展開所有收合區塊）、登入及申請帳號畫面，
// 在桌機寬螢幕、一般桌機、手機與窄手機寬度檢查容器是否對齊。任何一處不符就失敗並列出位置。
// 規則見 docs/ux-guidelines.md「7. 對齊」。

const widths = [1920, 1366, 390, 320];
const roles = ['ADMIN', 'INSTRUCTOR', 'PROCUREMENT', 'UNIT', 'VIEWER'];
// 只開啟畫面、不異動資料的按鈕：逐一按下後稽核展開的編輯表單與對話區塊。
const openers = ['answerSurvey', 'editEquipment', 'editCatalogTable', 'editGrid', 'editGroups', 'editItem', 'editKit', 'editPersonal',
  'editQuote', 'editRecBoard', 'editRecommendation', 'editUnit', 'editUser', 'newCatalog', 'newKit', 'newQuote', 'newUser', 'openHolding', 'openPersonal', 'openPhotos', 'openReceipt', 'placeUnit', 'rankModels', 'rankOptions', 'toggleAllModels'];
const editWidths = [1366, 390, 320];

// 在頁面內執行：回傳所有不對齊的位置。
function inspect() {
  const tolerance = 1.5;
  const issues = new Set();
  const shown = element => {
    if (!element.isConnected) return false;
    const box = element.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) return false;
    for (let node = element; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.display === 'none' || style.visibility === 'hidden' || node.hidden) return false;
      if (node.tagName === 'DETAILS' && !node.open && node !== element && !element.closest('summary')) return false;
    }
    return true;
  };
  const describe = element => {
    const classes = typeof element.className === 'string' && element.className.trim() ? '.' + element.className.trim().split(/\s+/).join('.') : '';
    const words = (element.getAttribute('aria-label') || element.textContent || element.getAttribute('name') || '').replace(/\s+/g, ' ').trim().slice(0, 24);
    const panel = element.closest('.panel')?.querySelector('h2')?.textContent.trim().slice(0, 20);
    return (panel ? '［' + panel + '］' : '') + element.tagName.toLowerCase() + classes + (words ? '「' + words + '」' : '');
  };
  const controlSelector = 'input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]):not([type="color"]), select, textarea';
  // 同一列的項目：按鈕本身，或包住輸入欄的 label（以輸入欄的位置比較）。
  const rowItem = element => {
    if (element.matches('.btn')) return element;
    if (element.matches(controlSelector)) return element;
    if (element.matches('label:not(.inline)')) {
      const control = element.querySelector(':scope > ' + controlSelector.split(', ').join(', :scope > '));
      return control || null;
    }
    return null;
  };

  // 1. 同一列的按鈕與輸入欄：高度相同、上下緣對齊。
  const containers = new Set([...document.querySelectorAll('.btn, ' + controlSelector)].map(element => element.closest('label:not(.inline)') ? element.closest('label').parentElement : element.parentElement));
  for (const container of containers) {
    if (!container || !shown(container)) continue;
    const display = getComputedStyle(container).display;
    if (!/flex|grid/.test(display)) continue;
    const items = [...container.children].map(child => [child, rowItem(child)]).filter(([child, item]) => item && shown(child) && shown(item));
    const rows = [];
    for (const [child, item] of items) {
      const box = item.getBoundingClientRect();
      const row = rows.find(entry => box.top < entry.bottom - 4 && box.bottom > entry.top + 4);
      if (row) { row.items.push([child, item, box]); row.top = Math.min(row.top, box.top); row.bottom = Math.max(row.bottom, box.bottom); }
      else rows.push({ top: box.top, bottom: box.bottom, items: [[child, item, box]] });
    }
    for (const row of rows) {
      if (row.items.length < 2) continue;
      const [, first, base] = row.items[0];
      for (const [, item, box] of row.items.slice(1)) {
        if (Math.abs(box.height - base.height) > tolerance || Math.abs(box.top - base.top) > tolerance) {
          issues.add('同一列高度或上下緣不一致：' + describe(first) + ' ' + Math.round(base.height) + 'px／' + describe(item) + ' ' + Math.round(box.height) + 'px');
        }
      }
    }
  }

  // 2. 標題在上的欄位：輸入欄填滿整個欄位寬度，左右緣與同欄其他欄位對齊。
  for (const label of document.querySelectorAll('label:not(.inline)')) {
    if (!shown(label) || getComputedStyle(label).display !== 'grid') continue;
    const control = label.querySelector(':scope > ' + controlSelector.split(', ').join(', :scope > '));
    if (!control || !shown(control)) continue;
    const outer = label.getBoundingClientRect(), inner = control.getBoundingClientRect();
    if (Math.abs(outer.left - inner.left) > tolerance || Math.abs(outer.right - inner.right) > tolerance) {
      issues.add('輸入欄沒有填滿欄位寬度：' + describe(label) + ' 欄寬 ' + Math.round(outer.width) + 'px、輸入欄 ' + Math.round(inner.width) + 'px');
    }
  }

  // 3. 並排的欄位：同一列各欄位的輸入欄底緣對齊（標題換行時也一樣）。
  for (const fields of document.querySelectorAll('.fields')) {
    if (!shown(fields)) continue;
    const labels = [...fields.children].filter(child => child.matches('label:not(.inline)') && shown(child));
    const rows = new Map();
    for (const label of labels) {
      const control = label.querySelector(':scope > ' + controlSelector.split(', ').join(', :scope > '));
      if (!control || !shown(control)) continue;
      const top = Math.round(label.getBoundingClientRect().top);
      const key = [...rows.keys()].find(value => Math.abs(value - top) <= 4) ?? top;
      rows.set(key, [...(rows.get(key) || []), control]);
    }
    for (const controls of rows.values()) {
      const bottoms = controls.map(control => control.getBoundingClientRect().bottom);
      if (Math.max(...bottoms) - Math.min(...bottoms) > tolerance) issues.add('並排欄位的輸入欄沒有對齊：' + controls.map(describe).join('、'));
    }
  }

  // 4. 表格列：同一列各格的輸入欄（每格一個時）高度與上下緣一致（避免展開鈕把輸入欄擠到上一行）；未合併的列各格與表頭欄位左右對齊。
  for (const table of document.querySelectorAll('table')) {
    if (!shown(table)) continue;
    const heads = [...(table.tHead?.rows[0]?.cells || [])].map(cell => cell.getBoundingClientRect());
    for (const tr of table.tBodies.length ? [...table.tBodies].flatMap(body => [...body.rows]) : []) {
      // 手機版把列改成卡片（非 table-row）時，欄位本來就上下排列，不檢查。
      if (!shown(tr) || getComputedStyle(tr).display !== 'table-row') continue;
      // 只比較「一格一個輸入欄」的格子（試算表式的列）；格子裡本身是小表單（多個輸入欄上下排）的不比較。
      const controls = [...tr.cells].map(cell => [...cell.querySelectorAll(controlSelector)].filter(control => shown(control) && control.closest('tr') === tr && !control.closest('.row-editor, [data-layout-free]')))
        .filter(list => list.length === 1).map(([control]) => control);
      const [first, ...rest] = controls;
      const base = first?.getBoundingClientRect();
      for (const control of rest) {
        const box = control.getBoundingClientRect();
        if (Math.abs(box.top - base.top) > tolerance || Math.abs(box.height - base.height) > tolerance) {
          issues.add('表格同一列的輸入欄沒有對齊：' + describe(first) + '／' + describe(control));
          break;
        }
      }
      const cells = [...tr.cells];
      if (heads.length && cells.length === heads.length) {
        cells.forEach((cell, index) => {
          if (!shown(cell)) return;
          const box = cell.getBoundingClientRect();
          if (Math.abs(box.left - heads[index].left) > tolerance || Math.abs(box.width - heads[index].width) > tolerance) {
            issues.add('表格欄位沒有對齊表頭：' + describe(cell) + ' 第 ' + (index + 1) + ' 欄');
          }
        });
      }
    }
  }

  // 4b. 系統分級大清冊：同一列左欄每組內容與各級明細的第 n 項在同一水平線（例如咬繩器各欄同一行）；數量為 0 顯示「—」的格子不比較。
  for (const tr of document.querySelectorAll('table.grid-table tbody > tr')) {
    if (!shown(tr) || getComputedStyle(tr).display !== 'table-row') continue;
    const cells = [...tr.cells].map(cell => [...cell.querySelectorAll('.kit-item-list')].filter(list => list.closest('tr') === tr && shown(list)));
    const count = Math.max(0, ...cells.map(lists => lists.length));
    const peers = cells.filter(lists => count && lists.length === count);
    for (let index = 0; index < count && peers.length > 1; index++) {
      const lists = peers.map(entry => entry[index]);
      const length = Math.min(...lists.map(list => list.children.length));
      for (let line = 0; line < length; line++) {
        const tops = lists.map(list => list.children[line].getBoundingClientRect().top);
        if (Math.max(...tops) - Math.min(...tops) > tolerance) {
          issues.add('大清冊配發項目與各級明細沒有逐項對齊：' + describe(lists[0].children[line]) + ' 相差 ' + Math.round(Math.max(...tops) - Math.min(...tops)) + 'px');
          break;
        }
      }
    }
  }

  // 5. 不超出容器：元素不得超出所屬面板或捲動容器，整頁不得橫向捲動。
  const clipOf = element => {
    for (let node = element.parentElement; node && node !== document.body; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (/(auto|scroll|hidden|clip)/.test(style.overflowX) || node.matches('.panel, #view-bar, .topline, nav')) return node;
    }
    return null;
  };
  const candidates = document.querySelectorAll('#screen *, #view-bar *, .topline *');
  for (const element of candidates) {
    if (element.closest('svg, [data-layout-free]') || !shown(element)) continue;
    const position = getComputedStyle(element).position;
    if (position === 'absolute' || position === 'fixed') continue;
    const clip = clipOf(element);
    if (!clip) continue;
    const outer = clip.getBoundingClientRect(), inner = element.getBoundingClientRect();
    const scroller = /(auto|scroll)/.test(getComputedStyle(clip).overflowX);
    if (scroller) continue;
    const exceeds = box => box.right > outer.right + tolerance || box.left < outer.left - tolerance;
    // 只回報最外層超出的元素，內層跟著超出的不重複列出。
    const parent = element.parentElement;
    if (exceeds(inner) && parent && parent !== clip && clipOf(parent) === clip && shown(parent) && exceeds(parent.getBoundingClientRect())) continue;
    if (exceeds(inner)) {
      issues.add('超出容器：' + describe(element) + ' 超出 ' + describe(clip) + ' ' + Math.round(Math.max(inner.right - outer.right, outer.left - inner.left)) + 'px');
    }
  }
  if (document.documentElement.scrollWidth > window.innerWidth + 1) issues.add('整頁橫向捲動：頁寬 ' + document.documentElement.scrollWidth + 'px，視窗 ' + window.innerWidth + 'px');

  // 以下為人因工程規則（docs/ux-guidelines.md「1. 看得到、點得到」）。
  const interactive = 'button, a[href], input:not([type="hidden"]), select, textarea, summary, [role="button"], [tabindex]:not([tabindex="-1"])';
  const targets = [...document.querySelectorAll(interactive)].filter(element => shown(element) && !element.closest('[inert], [aria-hidden="true"]') && !element.closest('svg'));
  // 6. 觸控目標：手機寬度下按鈕、輸入欄與勾選項至少 44px 高（勾選框以包住它的 label 計算；文字段落中的連結除外）。
  if (window.innerWidth <= 720 || matchMedia('(pointer: coarse)').matches) {
    for (const element of targets) {
      if (element.matches('[tabindex]:not(button, a, input, select, textarea, summary)') && !element.matches('[role="button"]')) continue;
      if (element.matches('a') && element.closest('p, li, small, .help')) continue;
      let target = element;
      if (element.matches('input[type="checkbox"], input[type="radio"]')) target = element.closest('label') || element;
      if (element.matches('input[type="file"]')) target = element.closest('label') || element;
      // 外觀精簡、以 ::before 延伸點擊範圍的按鈕（例如列上的「⋯」）。
      const extended = getComputedStyle(target, '::before');
      if (extended.content !== 'none' && extended.position === 'absolute' && parseFloat(extended.height) >= 44) continue;
      const box = target.getBoundingClientRect();
      if (box.height < 44 - tolerance) issues.add('觸控目標小於 44px：' + describe(target) + ' 高 ' + Math.round(box.height) + 'px');
    }
  }
  // 7. 名稱：輸入欄要有標題（label、aria-label 或 title），按鈕要有文字或 aria-label。
  const named = element => Boolean((element.getAttribute('aria-label') || '').trim() || element.getAttribute('aria-labelledby') || (element.getAttribute('title') || '').trim() ||
    (element.labels && [...element.labels].some(label => label.textContent.trim())));
  for (const element of targets) {
    if (element.matches('input, select, textarea') && !named(element)) issues.add('輸入欄沒有標題：' + describe(element) + (element.name ? '（name=' + element.name + '）' : ''));
    if (element.matches('button, [role="button"], a[href]') && !element.textContent.trim() && !named(element) && !element.querySelector('img[alt]:not([alt=""])')) issues.add('按鈕沒有文字或名稱：' + describe(element));
  }
  // 8. 對比：文字與背景對比至少 4.5:1（18.66px 粗體或 24px 以上的大字 3:1）；停用的控制項除外。
  const rgba = value => { const match = /rgba?\(([^)]+)\)/.exec(value); if (!match) return null; const [r, g, b, a = 1] = match[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [r, g, b, a]; };
  const blend = (top, bottom) => [0, 1, 2].map(index => top[index] * top[3] + bottom[index] * (1 - top[3])).concat(1);
  const luminance = ([r, g, b]) => { const channel = value => { value /= 255; return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4; }; return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b); };
  const backgroundOf = element => {
    const layers = [];
    for (let node = element; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.backgroundImage !== 'none' && !/gradient/.test(style.backgroundImage)) return null;
      const color = rgba(style.backgroundColor);
      if (color && color[3] > 0) { layers.push(color); if (color[3] >= 1) break; }
    }
    return layers.reverse().reduce((under, layer) => blend(layer, under), [255, 255, 255, 1]);
  };
  const checked = new Set();
  for (const node of document.querySelectorAll('#screen *, #notice, .header *, nav *, #account *, dialog *, .dialog *')) {
    if (checked.has(node) || !shown(node) || node.closest('svg, [aria-hidden="true"]')) continue;
    checked.add(node);
    if (![...node.childNodes].some(child => child.nodeType === 3 && child.textContent.trim())) continue;
    if (node.closest(':disabled, [aria-disabled="true"], option')) continue;
    const style = getComputedStyle(node);
    if (parseFloat(style.opacity) < 1) continue;
    const color = rgba(style.color);
    const background = backgroundOf(node);
    if (!color || !background) continue;
    const foreground = blend(color, background);
    const [light, dark] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
    const ratio = (light + 0.05) / (dark + 0.05);
    const size = parseFloat(style.fontSize);
    const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
    if (ratio < (large ? 3 : 4.5) - 0.05) issues.add('文字對比不足 ' + ratio.toFixed(2) + ':1：' + describe(node) + ' 色 ' + style.color + ' 底 rgb(' + background.slice(0, 3).map(Math.round).join(',') + ')');
  }
  return [...issues];
}

// 建立稽核用的模擬資料：含器材、組合與擇一組合的系統、建議配發量與現有數量、採購案（含系統與選品）、調查。
async function seed(page) {
  await page.evaluate(async () => {
    const act = async (name, input) => {
      const reply = await (await fetch('/api', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, input, role: 'ADMIN' }) })).json();
      if (!reply.ok) throw new Error(name + '：' + reply.error);
      return reply.value;
    };
    const kit = await act('saveKit', { name: '版面稽核模擬系統', active: true, tag: '繩索救援' });
    await act('saveKitPart', { kitId: kit.id, groupId: 'group-rope', q1: 2, q2: 3, q3: 4 });
    const set = await act('saveKitPart', { kitId: kit.id, name: '版面稽核固定組合', q1: 1, q2: 2, q3: 2 });
    await act('saveKitOption', { partId: set.id, name: '內容', active: true, items: [{ groupId: 'group-carabiner', quantity: 4 }, { groupId: 'group-pulley', quantity: 2 }, { groupId: 'group-rope', quantity: 2, length: 50, colorCoded: true }] });
    const choice = await act('saveKitPart', { kitId: kit.id, name: '版面稽核擇一組合', q1: 0, q2: 1, q3: 2 });
    const first = await act('saveKitOption', { partId: choice.id, name: '選項一', active: true, items: [{ groupId: 'group-fan', quantity: 1 }, { groupId: 'group-light', quantity: 2 }] });
    await act('saveKitOption', { partId: choice.id, name: '選項二', active: true, items: [{ groupId: 'group-pulley', quantity: 2 }] });
    await act('saveRecommendation', { unitId: 'unit-east', kitId: kit.id, quantity: 3 });
    await act('saveStocks', { entries: [{ unitId: 'unit-east', groupId: 'group-pulley', quantity: 2 }, { unitId: 'unit-east', groupId: 'group-light', quantity: 1 }] });
    const plan = await act('savePlan', { year: new Date().getFullYear(), name: '版面稽核採購案', budget: 5000000 });
    await act('savePlanKit', { planId: plan.id, version: plan.version, kitId: kit.id, level: 3, choices: { [choice.id]: first.id }, quantity: 1, unitId: 'unit-east' });
    await act('saveSurvey', { title: '版面稽核調查', kitIds: [kit.id], groupIds: ['group-light'], unitIds: ['unit-east', 'unit-west'], dueDate: '2099-12-31' });
    // 推薦順序與照片：照片以瀏覽器畫出的 JPEG 上傳，檢查照片對話框的版面。
    await act('saveRanking', { groupId: 'group-rope', order: ['equipment-rope-b', 'equipment-rope-a'] });
    await act('saveRanking', { partId: choice.id, order: [first.id] });
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 480;
    canvas.getContext('2d').fillRect(0, 0, 640, 480);
    const base64 = canvas.toDataURL('image/jpeg', .8).split(',')[1];
    for (const [index, target] of [{ groupId: 'group-rope' }, { equipmentId: 'equipment-rope-a' }, { groupId: 'group-light' }].entries()) {
      await act('uploadPhoto', { ...target, name: '版面稽核照片-' + index + '-長檔名測試用的照片名稱.jpg', base64, operationId: 'layout-audit-photo-' + index });
    }
  });
}

// 各分頁另外要開啟的狀態：選定採購案、器材現況的編輯模式。
async function extraStates(page, tab) {
  if (tab === 'procurement') {
    const chosen = await page.evaluate(() => {
      const chooser = document.querySelector('[name="planChooser"]');
      const value = [...(chooser?.options || [])].find(option => option.value)?.value;
      if (!value) return false;
      chooser.value = value;
      chooser.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    });
    return chosen ? ['選定採購案'] : [];
  }
  const click = selector => page.evaluate(selector => { const button = [...document.querySelectorAll(selector)].find(entry => entry.offsetParent); button?.click(); return Boolean(button); }, selector);
  if (tab === 'stock') {
    const states = [];
    if (await click('[data-stock-view="matrix"]')) states.push('單位明細');
    await page.waitForTimeout(100);
    if (await click('[data-stock-edit="on"]')) states.push('編輯最新數量');
    return states.length ? [states.join('／')] : [];
  }
  if (tab === 'kits') {
    const states = [];
    // 頁首「使用說明」展開的說明列。
    if (await click('#screen [data-guide-toggle]')) states.push('使用說明');
    if (!await click('#screen [data-action="editGrid"]')) return states;
    await page.waitForTimeout(100);
    await click('#screen [data-rows="open"]');
    await page.waitForTimeout(100);
    // 編輯模式全部展開後先稽核一次（擇一組合以選項區塊編輯），再在組合列新增替代選項。
    await openAll(page);
    states.push('編輯大清冊（全部展開）');
    return states;
  }
  return [];
}

async function openAll(page) {
  await page.evaluate(() => {
    for (const details of document.querySelectorAll('#screen details:not([open])')) details.open = true;
    for (const button of document.querySelectorAll('#screen [data-spec-open]')) button.click();
  });
  await page.waitForTimeout(50);
}

export async function auditLayout(browser, url) {
  const found = [];
  found.checked = [];
  const record = (where, issues) => {
    found.checked.push(where);
    for (const issue of issues) found.push(where + '：' + issue);
  };
  for (const width of widths) {
    // 手機寬度以觸控螢幕模擬（pointer: coarse），與實際手機相同。
    const phone = width <= 720;
    const context = await browser.newContext({ viewport: { width, height: 900 }, hasTouch: phone, isMobile: phone });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    // 預覽伺服器每個瀏覽器工作階段各有一份模擬資料，所以在同一工作階段建立稽核資料。
    await page.goto(url + '/?role=ADMIN');
    await seed(page);
    for (const role of roles) {
      await page.goto(url + '/?role=' + role);
      const tabs = await page.locator('#navigation [data-tab]').evaluateAll(buttons => buttons.map(button => [button.dataset.tab, button.textContent.trim()]));
      const visit = async tab => {
        await page.locator('#navigation [data-tab="' + tab + '"]').evaluate(button => button.click());
        await page.locator('#screen[data-tab="' + tab + '"]').waitFor();
        await openAll(page);
      };
      for (const [tab, title] of tabs) {
        await visit(tab);
        record(width + 'px ' + role + '／' + title, await page.evaluate(inspect));
        for (const extra of await extraStates(page, tab)) {
          await page.waitForTimeout(150);
          await openAll(page);
          record(width + 'px ' + role + '／' + title + '／' + extra, await page.evaluate(inspect));
          if (tab === 'kits' && await page.evaluate(() => { const button = [...document.querySelectorAll('#screen [data-option-add]')].find(entry => entry.offsetParent); button?.click(); return Boolean(button); })) {
            await page.waitForTimeout(150);
            record(width + 'px ' + role + '／' + title + '／編輯大清冊／新增替代選項', await page.evaluate(inspect));
          }
        }
        if (role !== 'ADMIN' || !editWidths.includes(width)) continue;
        const found = await page.evaluate(list => [...new Set([...document.querySelectorAll('#screen [data-action]')]
          .filter(button => button.offsetParent && list.includes(button.dataset.action)).map(button => button.dataset.action))], openers);
        for (const name of found) {
          // 照片對話框挑已有照片的按鈕，等影像讀取後再稽核。
          await page.evaluate(name => [...document.querySelectorAll('#screen [data-action="' + name + '"]')].find(button => button.offsetParent && (name !== 'openPhotos' || button.textContent.includes('（')))?.click(), name);
          await page.waitForTimeout(150);
          if (name === 'openPhotos') await page.locator('.photo-frame img').first().waitFor();
          await openAll(page);
          record(width + 'px ' + role + '／' + title + '／' + name, await page.evaluate(inspect));
          if (name === 'toggleAllModels') {
            // 展開後的品項區可直接新增品項。
            await page.evaluate(() => [...document.querySelectorAll('.group-table [data-action="newModel"]')].find(button => button.offsetParent)?.click());
            await page.locator('#quick-form').waitFor();
            record(width + 'px ' + role + '／' + title + '／toggleAllModels／newModel', await page.evaluate(inspect));
          }
          if (name === 'toggleAllModels') {
            // 展開後品項列的「更多設定」。
            await page.keyboard.press('Escape');
            await page.waitForTimeout(150);
            await page.evaluate(() => [...document.querySelectorAll('.group-table tr[data-equipment] [data-action="editEquipment"]')].find(button => button.offsetParent)?.click());
            await page.waitForTimeout(150);
            record(width + 'px ' + role + '／' + title + '／toggleAllModels／editEquipment', await page.evaluate(inspect));
          }
          if (name === 'editCatalogTable') {
            // 整張表編輯中展開所有品項，品項的編輯格也要對齊。
            await page.evaluate(() => document.querySelector('#screen [data-action="toggleAllModels"]')?.click());
            await page.waitForTimeout(150);
            record(width + 'px ' + role + '／' + title + '／editCatalogTable／全部展開', await page.evaluate(inspect));
            // 插入新的器材列與品項列。
            await page.evaluate(() => document.querySelector('#screen [data-action="addCatalogGroup"]')?.click());
            await page.waitForTimeout(150);
            await page.evaluate(() => [...document.querySelectorAll('#screen [data-action="addCatalogItem"]')].find(button => button.offsetParent && button.dataset.id.startsWith('new-'))?.click());
            await page.waitForTimeout(150);
            record(width + 'px ' + role + '／' + title + '／editCatalogTable／新增列', await page.evaluate(inspect));
          }
          await page.goto(url + '/?role=' + role);
          await visit(tab);
        }
        // 擇一組合的「推薦順序」只在檢視模式出現（上面已進入編輯模式），重新開啟分頁後另外檢查。
        if (tab === 'kits') {
          await page.evaluate(() => [...document.querySelectorAll('#screen [data-action="rankOptions"]')].find(button => button.offsetParent)?.click());
          await page.locator('.rank-list').waitFor();
          record(width + 'px ' + role + '／' + title + '／rankOptions', await page.evaluate(inspect));
          await page.goto(url + '/?role=' + role);
          await visit(tab);
        }
      }
      if (role === 'ADMIN') {
        await page.locator('[data-view-open]:visible').first().click();
        record(width + 'px ADMIN／切換視角', await page.evaluate(inspect));
      }
    }
    // 登入、申請帳號與我的帳號（信箱驗證碼登入時才有）以模擬的 Apps Script 介面開啟。
    const pilot = await context.newPage();
    const board = await page.evaluate(async () => (await (await fetch('/api', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'dashboard', role: 'ADMIN' }) })).json()).value);
    let signed = false;
    await pilot.exposeFunction('mockLayoutApi', (name, input) => {
      if (name === 'signupUnits') return { ok: true, value: [{ id: 'unit-east', name: '模擬東區分隊', parentId: '' }, { id: 'unit-west', name: '模擬西區分隊', parentId: '' }] };
      if (name === 'loginSend') return { ok: true, value: true };
      if (name === 'qrStart') return { ok: true, value: { code: '1a2b3c4d5e6f', secret: 'a'.repeat(64),
        entryUrl: 'https://script.google.com/macros/s/AKfycbSIMULATED_QR_0123456789ABCDE/exec', seconds: 180 } };
      if (name === 'qrRedeem') return { ok: true, value: { status: 'pending' } };
      if (name === 'qrCancel') return { ok: true, value: { status: 'cancelled' } };
      if (name === 'qrInspect') return { ok: true, value: { code: input.code, email: 'layout@example.invalid',
        name: '模擬管理員', role: 'ADMIN', environment: 'DEV' } };
      return signed ? { ok: true, pilot: true, value: board } : { ok: false, login: true, error: '請使用登記信箱的驗證碼登入。' };
    });
    await pilot.addInitScript(() => {
      window.google = { script: { run: { withSuccessHandler: done => ({ withFailureHandler: fail => ({ apiText: (...args) => window.mockLayoutApi(...args).then(result => done(JSON.stringify(result)), fail) }) }) } } };
    });
    await pilot.goto(url);
    await pilot.locator('#account-login').waitFor();
    record(width + 'px 登入', await pilot.evaluate(inspect));
    await pilot.getByRole('button', { name: '用手機掃碼登入' }).click();
    await pilot.locator('#qr-figure img').waitFor();
    record(width + 'px 電腦掃碼登入', await pilot.evaluate(inspect));
    await pilot.getByRole('button', { name: '返回信箱登入' }).click();
    await pilot.locator('#account-login [name="email"]').fill('layout@example.invalid');
    await pilot.locator('#account-login .btn.primary').click();
    await pilot.locator('#account-login [name="code"]').waitFor();
    record(width + 'px 登入驗證碼', await pilot.evaluate(inspect));
    await pilot.goto(url + '/?signup');
    await pilot.locator('#signup-form').waitFor();
    record(width + 'px 申請帳號', await pilot.evaluate(inspect));
    signed = true;
    await pilot.goto(url);
    await pilot.locator('#navigation [data-tab="profile"]').evaluate(button => button.click());
    await pilot.locator('#screen[data-tab="profile"]').waitFor();
    record(width + 'px 我的帳號', await pilot.evaluate(inspect));
    await pilot.getByRole('button', { name: '核准電腦登入' }).click();
    await pilot.locator('#qr-lookup [name="pairing"]').fill('1a2b 3c4d 5e6f');
    record(width + 'px 手機查詢配對', await pilot.evaluate(inspect));
    await pilot.getByRole('button', { name: '查詢配對' }).click();
    await pilot.getByRole('button', { name: '核准登入', exact: true }).waitFor();
    record(width + 'px 手機核准電腦登入', await pilot.evaluate(inspect));
    await context.close();
  }
  return found;
}

if (import.meta.url === 'file://' + process.argv[1]) {
  const server = previewServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const executablePath = process.env.FEM_CHROMIUM || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);
  const browser = await chromium.launch({ executablePath, args: ['--no-sandbox'] });
  try {
    const found = await auditLayout(browser, 'http://127.0.0.1:' + server.address().port);
    if (process.env.FEM_AUDIT_LIST) console.log(found.checked.join('\n'));
    if (found.length) console.log(found.join('\n'));
    assert.equal(found.length, 0, '版面對齊稽核發現 ' + found.length + ' 處不對齊，見上方清單。');
    console.log('版面對齊稽核通過：' + found.checked.length + ' 個畫面（' + roles.length + ' 種角色的所有分頁與編輯表單、登入、申請帳號、我的帳號），寬度 ' + widths.join('、') + 'px。');
  } finally {
    await browser.close();
    server.close();
  }
}
