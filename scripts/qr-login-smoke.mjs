import assert from 'node:assert/strict';
import jsQR from 'jsqr';
import { webPage } from './build-web.mjs';
import { demoEnvironment, demoRoles } from './model.mjs';
import { qrTestFixture, simulatedDeployment, simulatedExec } from './qr-test-fixture.mjs';

export async function checkQrLogin(browser) {
  const entry = 'https://fire-entry.example.invalid/';
  const sameSite = entry + '#api=' + simulatedDeployment;
  const account = demoEnvironment().act('dashboard', {}, demoRoles.UNIT);
  const fixture = qrTestFixture(account);
  const desktop = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const rpc = [];
  try {
    for (const context of [desktop, mobile]) {
      await context.route(url => url.origin === new URL(entry).origin && url.pathname === '/', route =>
        route.fulfill({ contentType: 'text/html; charset=utf-8', body: webPage() }));
      await context.route(url => url.hostname === 'script.google.com', route => {
        const { action, input, token } = JSON.parse(route.request().postData());
        rpc.push({ context, url: route.request().url() });
        return route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
          body: JSON.stringify(fixture.api(action, input, token)) });
      });
    }
    const computer = await desktop.newPage();
    const phone = await mobile.newPage();
    computer.setDefaultTimeout(8000);
    phone.setDefaultTimeout(8000);
    await phone.goto(sameSite);
    await phone.getByLabel('登記信箱').fill('unit@example.invalid');
    await phone.getByRole('button', { name: '寄送驗證碼' }).click();
    await phone.getByLabel('6 位數驗證碼').fill(fixture.mail.at(-1).body.match(/\d{6}/)[0]);
    await phone.getByRole('button', { name: '登入', exact: true }).click();
    await phone.locator('#account [data-logout]').waitFor();

    await computer.goto(sameSite);
    await computer.getByRole('button', { name: '用手機掃碼登入' }).click();
    const image = computer.getByRole('img', { name: '核准這台電腦登入的 QR Code' });
    const pixels = await image.evaluate(async img => {
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const context = canvas.getContext('2d');
      context.drawImage(img, 0, 0);
      return { width: canvas.width, height: canvas.height,
        data: [...context.getImageData(0, 0, canvas.width, canvas.height).data] };
    });
    const decoded = jsQR(Uint8ClampedArray.from(pixels.data), pixels.width, pixels.height);
    assert.ok(decoded);
    const code = (await computer.locator('.qr-code').innerText()).replaceAll(' ', '').toLowerCase();
    assert.equal(decoded.data, sameSite + '&qr=' + code);

    // 掃到其他部署時，不能寄出目前的登入憑證，也不能覆蓋手機已設定的連結。
    const phoneCalls = () => rpc.filter(call => call.context === mobile).length;
    const count = phoneCalls();
    await phone.goto(entry + '?other=1#api=AKfycbSIMULATED_OTHER_DEPLOYMENT&qr=' + code);
    await phone.getByRole('heading', { name: '請從已登入的手機頁面核准' }).waitFor();
    assert.equal(phoneCalls(), count);
    assert.ok(rpc.every(call => call.url === simulatedExec));
    assert.equal(await phone.evaluate(() => localStorage.getItem('fem-api')), simulatedExec);

    await phone.goto(decoded.data);
    const approval = phone.getByRole('dialog', { name: '核准電腦登入' });
    await approval.getByText('登入帳號 unit@example.invalid').waitFor();
    assert.equal(await approval.locator('.qr-code').innerText(), await computer.locator('.qr-code').innerText());
    await computer.getByText('等待手機核准…').waitFor();
    await approval.getByRole('button', { name: '核准登入', exact: true }).click();
    await computer.getByText('已透過手機核准並登入。').waitFor();
    await computer.getByRole('button', { name: '登出系統' }).waitFor();
    assert.equal(fixture.mail.length, 1);
    assert.equal(new URL(phone.url()).hash, '#api=' + simulatedDeployment);
    await computer.reload();
    await computer.getByRole('button', { name: '登出系統' }).click();

    // 無法用手機相機開啟原本的瀏覽器時，可在既有登入中手動輸入配對碼。
    await computer.getByRole('button', { name: '用手機掃碼登入' }).click();
    const screenCode = await computer.locator('.qr-code').innerText();
    await phone.getByRole('navigation').getByRole('button', { name: '我的帳號' }).click();
    await phone.getByRole('button', { name: '核准電腦登入' }).click();
    await approval.getByLabel('電腦畫面上的配對碼').fill('0000');
    await approval.getByRole('button', { name: '查詢配對' }).click();
    await approval.getByRole('alert').getByText('請輸入電腦畫面上的 12 碼配對碼。').waitFor();
    await approval.getByLabel('電腦畫面上的配對碼').fill(screenCode);
    await approval.getByRole('button', { name: '查詢配對' }).click();
    await approval.getByRole('button', { name: '拒絕登入' }).click();
    await computer.getByText('手機已拒絕這次登入。').waitFor();
    await computer.getByRole('button', { name: '重新產生 QR Code' }).click();
    await computer.getByRole('button', { name: '返回信箱登入' }).click();
    await computer.getByRole('button', { name: '寄送驗證碼' }).waitFor();
    assert.equal(await phone.locator('#account [data-logout]').count(), 1);
  } finally {
    await Promise.all([desktop.close(), mobile.close()]);
  }
}
