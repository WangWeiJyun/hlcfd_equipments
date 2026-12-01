import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { pilotSource, releasePilot } from '../scripts/deploy-pilot.mjs';
import { FEM } from '../scripts/model.mjs';
import { targets } from '../scripts/targets.mjs';

const project = { scriptId: 'mock-private-script', parentId: 'mock-private-sheet' };
const owner = 'owner@example.invalid';
const read = (dir, file) => readFileSync(join(dir, 'source', file), 'utf8');

test('網頁允許匿名開啟，名單成員以信箱驗證碼登入，逐次依名單檢查角色與停權', () => {
  const files = pilotSource();
  assert.ok(!('Login.js' in files));
  const manifest = JSON.parse(files['appsscript.json']);
  assert.deepEqual(manifest.webapp, { access: 'ANYONE_ANONYMOUS', executeAs: 'USER_DEPLOYING' });
  assert.ok(manifest.oauthScopes.includes('https://www.googleapis.com/auth/script.send_mail'));
  const cache = new Map();
  const properties = new Map();
  const mails = [];
  let quota = 100, mode = 'DEV';
  const data = FEM.empty();
  FEM.seed(data, new Date().toISOString(), randomUUID);
  const api = runInNewContext(files['Session.js'] + files['Code.js'] + `
    config_ = () => ({ environment: mode_() });
    lock_ = fn => fn();
    read_ = () => data;
    runtime_ = config => ({environment: config.environment, read: read_, lock: lock_});
    api
  `, { data, FEM, mode_: () => mode, console,
    CacheService: { getScriptCache: () => ({ put: (k, v) => cache.set(k, v), get: k => cache.get(k) ?? null, remove: k => cache.delete(k) }) },
    PropertiesService: { getScriptProperties: () => ({
      getProperties: () => Object.fromEntries(properties), getProperty: k => properties.get(k) ?? null,
      setProperty: (k, v) => properties.set(k, v), deleteProperty: k => properties.delete(k) }) },
    MailApp: { getRemainingDailyQuota: () => quota, sendEmail: message => mails.push(message) },
    Utilities: { getUuid: randomUUID, DigestAlgorithm: { SHA_256: 'sha256' },
      computeDigest: (_algorithm, value) => [...createHash('sha256').update(value).digest()].map(byte => byte > 127 ? byte - 256 : byte) },
    Session: { getActiveUser: () => ({ getEmail: () => '' }) },
    createFEMApp_: () => ({ dispatch: (_rt, identity) => FEM.authorize(data, identity, FEM.roles) }) });
  const send = email => { cache.delete('login-wait:' + email); return api('loginSend', { email }); };
  const lastCode = () => /(\d{6})$/.exec(mails.at(-1).subject)[1];

  assert.equal(api('dashboard').login, true);
  assert.match(api('loginSend', { email: 'not-an-email' }).error, /電子郵件/);
  assert.equal(send('absent@example.invalid').ok, true);
  assert.equal(mails.length, 0);
  assert.match(api('loginSend', { email: 'absent@example.invalid' }).error, /稍候/);
  assert.equal(send('UNIT@example.invalid').ok, true);
  assert.equal(mails.length, 1);
  assert.equal(mails[0].to, 'unit@example.invalid');
  assert.match(mails[0].subject, /開發版/);
  assert.ok(mails[0].body.includes(lastCode()));
  assert.match(api('loginVerify', { email: 'unit@example.invalid', code: '12345' }).error, /錯誤/);
  const token = api('loginVerify', { email: 'unit@example.invalid', code: lastCode() }).value;
  assert.match(token, /^[0-9a-f]{64}$/);
  assert.ok([...properties.keys()].every(key => !key.includes(token)));
  assert.match(api('loginVerify', { email: 'unit@example.invalid', code: lastCode() }).error, /已失效/);
  const session = api('dashboard', {}, token);
  assert.equal(session.pilot, true);
  assert.equal(session.value.role, 'UNIT');
  assert.equal(session.value.unitId, 'unit-east');

  send('instructor@example.invalid');
  const right = lastCode();
  const wrong = right === '000000' ? '111111' : '000000';
  for (let i = 0; i < 4; i++) assert.match(api('loginVerify', { email: 'instructor@example.invalid', code: wrong }).error, /錯誤，請再確認/);
  assert.match(api('loginVerify', { email: 'instructor@example.invalid', code: wrong }).error, /次數過多/);
  assert.match(api('loginVerify', { email: 'instructor@example.invalid', code: right }).error, /已失效/);

  data.Users.find(user => user.email === 'unit@example.invalid').active = false;
  assert.match(api('dashboard', {}, token).error, /無權/);
  data.Users.find(user => user.email === 'unit@example.invalid').active = true;
  assert.equal(api('logout', {}, token).ok, true);
  assert.equal(api('dashboard', {}, token).login, true);

  mode = 'PROD';
  quota = 0;
  assert.match(send('viewer@example.invalid').error, /額度/);
  quota = 10;
  send('viewer@example.invalid');
  assert.doesNotMatch(mails.at(-1).subject, /開發版/);
  const viewer = api('loginVerify', { email: 'viewer@example.invalid', code: lastCode() }).value;
  assert.equal(api('dashboard', {}, viewer).value.role, 'VIEWER');
  for (const [key, value] of properties) properties.set(key, JSON.stringify({ ...JSON.parse(value), expires: Date.now() - 1 }));
  assert.equal(api('dashboard', {}, viewer).login, true);
});

test('自行申請帳號：選擇單位或自行輸入新單位，以信箱驗證碼確認；需核准時待管理員核准後才能登入，關閉核准則立即登入', () => {
  const files = pilotSource();
  const cache = new Map();
  const properties = new Map();
  const mails = [];
  const data = FEM.empty();
  FEM.seed(data, new Date().toISOString(), randomUUID);
  data.Users.push({ email: 'admin@example.invalid', role: 'ADMIN', unitId: '', active: true });
  const context = email => ({ user: { email, role: 'SIGNUP' }, now: new Date().toISOString(), id: randomUUID });
  const api = runInNewContext(files['Session.js'] + files['Code.js'] + `
    config_ = () => ({ environment: 'DEV' });
    lock_ = fn => fn();
    read_ = () => data;
    runtime_ = config => ({environment: config.environment, read: read_, lock: lock_});
    api
  `, { data, FEM, console,
    CacheService: { getScriptCache: () => ({ put: (k, v) => cache.set(k, v), get: k => cache.get(k) ?? null, remove: k => cache.delete(k) }) },
    PropertiesService: { getScriptProperties: () => ({
      getProperties: () => Object.fromEntries(properties), getProperty: k => properties.get(k) ?? null,
      setProperty: (k, v) => properties.set(k, v), deleteProperty: k => properties.delete(k) }) },
    MailApp: { getRemainingDailyQuota: () => 10, sendEmail: message => mails.push(message) },
    Utilities: { getUuid: randomUUID, DigestAlgorithm: { SHA_256: 'sha256' },
      computeDigest: (_algorithm, value) => [...createHash('sha256').update(value).digest()].map(byte => byte > 127 ? byte - 256 : byte) },
    Session: { getActiveUser: () => ({ getEmail: () => '' }) },
    createFEMApp_: () => ({
      dispatch: (_rt, identity) => FEM.authorize(data, identity, FEM.roles),
      signupUnits: () => data.Units.filter(unit => unit.active).map(({ id, name, parentId }) => ({ id, name, parentId })),
      signupCheck: (_rt, input) => FEM.signupCheck(data, input),
      register: (_rt, input) => FEM.signup(data, context(input.email), input),
      adminEmails: () => data.Users.filter(user => user.role === 'ADMIN' && user.active).map(user => user.email) }) });
  const lastCode = () => /(\d{6})$/.exec(mails.at(-1).subject)[1];
  // 不需登入即可取得單位清單（下拉選單）。
  assert.equal(api('signupUnits').value.map(unit => unit.id).join(','), 'unit-east,unit-west');
  assert.match(api('signupSend', { email: 'unit@example.invalid', unitId: 'unit-east' }).error, /已有帳號/);
  assert.match(api('signupSend', { email: 'new@example.invalid', unitId: 'unit-none' }).error, /單位/);
  assert.equal(api('signupSend', { email: 'New@example.invalid', unitId: 'unit-west' }).value.unitName, '模擬西區分隊');
  assert.match(mails.at(-1).body, /模擬西區分隊/);
  assert.match(api('signupSend', { email: 'new@example.invalid', unitId: 'unit-west' }).error, /稍候/);
  assert.match(api('signupVerify', { email: 'new@example.invalid', code: '000000' === lastCode() ? '111111' : '000000' }).error, /錯誤/);
  // 預設需經核准：驗證後為待審核帳號，通知管理員；核准前收不到登入驗證碼。
  const queued = api('signupVerify', { email: 'new@example.invalid', code: lastCode() }).value;
  assert.equal(queued.pending, true);
  assert.equal(queued.unitName, '模擬西區分隊');
  assert.match(mails.at(-1).subject, /待審核/);
  assert.ok(mails.at(-1).to.includes('admin@example.invalid'));
  assert.match(mails.at(-1).body, /new@example\.invalid/);
  const pendingUser = data.Users.find(user => user.email === 'new@example.invalid');
  assert.equal(pendingUser.active, false);
  assert.equal(pendingUser.pending, true);
  assert.match(api('signupSend', { email: 'new@example.invalid', unitId: 'unit-west' }).error, /等待管理員核准/);
  const before = mails.length;
  cache.delete('login-wait:new@example.invalid');
  api('loginSend', { email: 'new@example.invalid' });
  assert.equal(mails.length, before);
  FEM.approveUser(data, context('admin@example.invalid'), { email: 'new@example.invalid' });
  assert.equal(pendingUser.active, true);
  assert.equal(pendingUser.pending, false);
  cache.delete('login-wait:new@example.invalid');
  api('loginSend', { email: 'new@example.invalid' });
  const token = api('loginVerify', { email: 'new@example.invalid', code: lastCode() }).value;
  assert.match(token, /^[0-9a-f]{64}$/);
  const session = api('dashboard', {}, token).value;
  assert.equal(session.role, 'UNIT');
  assert.equal(session.unitId, 'unit-west');
  // 管理員關閉核准：驗證後立即建立啟用帳號並登入。
  FEM.saveSettings(data, { user: { email: 'admin@example.invalid', role: 'ADMIN' }, now: new Date().toISOString(), id: randomUUID }, { signupApproval: false });
  // 自行輸入清冊沒有的單位名稱時新增該單位；名稱與現有單位相同（忽略空白）時沿用現有單位。
  api('signupSend', { email: 'brand-new@example.invalid', unitName: '模擬北區分隊' });
  assert.match(api('signupVerify', { email: 'brand-new@example.invalid', code: lastCode() }).value, /^[0-9a-f]{64}$/);
  const north = data.Units.find(unit => unit.name === '模擬北區分隊');
  assert.ok(north?.active);
  assert.equal(data.Users.find(user => user.email === 'brand-new@example.invalid').unitId, north.id);
  api('signupSend', { email: 'same@example.invalid', unitName: '模擬 東區 分隊' });
  api('signupVerify', { email: 'same@example.invalid', code: lastCode() });
  assert.equal(data.Users.find(user => user.email === 'same@example.invalid').unitId, 'unit-east');
  assert.equal(data.Units.length, 3);
});

test('發布固定部署可重跑、保留私人原始碼，並從更新後回應中斷復原', t => {
  const staging = mkdtempSync(join(tmpdir(), 'fem-pilot-test-'));
  t.after(() => rmSync(staging, {recursive:true,force:true}));
  const original = { 'Initialize.js': 'const personalDev = ' + JSON.stringify({owner, scriptId:project.scriptId, sheetId:project.parentId}) + ';',
    'appsscript.json': JSON.stringify({webapp:{access:'MYSELF',executeAs:'USER_ACCESSING'}}), 'OwnerNote.js':'// 模擬線上編輯\n' };
  let head = {...original}, loseReply = true;
  const versions = [null], deployments = [];
  function run(dir, [command, ...args]) {
    const value = flag => args[args.indexOf(flag)+1];
    if (command === 'list-deployments') return structuredClone(deployments);
    if (command === 'pull') {
      const files = args.length ? versions[Number(value('--versionNumber'))] : head;
      for (const [name, body] of Object.entries(files)) writeFileSync(join(dir,'source',name),body);
      return;
    }
    if (command === 'push') {
      head = Object.fromEntries(readdirSync(join(dir,'source')).map(n => [n,read(dir,n)]));
      return;
    }
    if (command === 'create-version') return {versionNumber:versions.push({...head})-1};
    assert.equal(command,'create-deployment');
    const id = args.includes('-i') ? value('-i') : 'mock-deployment-' + (deployments.length + 1);
    const current = deployments.find(d=>d.deploymentId===id) || {};
    Object.assign(current,{deploymentId:id,versionNumber:Number(value('-V')),description:value('-d')});
    if (!deployments.includes(current)) deployments.push(current);
    if (loseReply && deployments.length===1) {loseReply=false;throw new Error('模擬回應中斷');}
    return current;
  }
  const publish = () => releasePilot({staging, project, owner, run});
  assert.throws(publish,/模擬回應中斷/);
  assert.deepEqual(head,original);
  const released = publish();
  assert.equal(released.deploymentId,deployments[0].deploymentId);
  assert.equal(released.description,'FEM DEV 教官分隊試用');
  assert.equal(versions.length,2);
  versions[released.versionNumber] = {...versions[released.versionNumber], 'Client.html':'舊版本'};
  assert.equal(publish().deploymentId,released.deploymentId);
  assert.equal(versions.length,3);
  assert.equal(deployments.length,1);
  assert.deepEqual(head,original);
  head['appsscript.json'] = JSON.stringify({webapp:{access:'DOMAIN'}});
  assert.throws(publish,/已綁定的私人 DEV/);
  assert.equal(versions.length,3);
});

test('正式版以獨立部署名稱發布，並拒絕綁定 DEV 的專案', t => {
  const staging = mkdtempSync(join(tmpdir(), 'fem-prod-release-'));
  t.after(() => rmSync(staging, {recursive:true,force:true}));
  const binding = environment => ({ 'Initialize.js': 'const personalDev = ' + JSON.stringify({owner, scriptId:project.scriptId, sheetId:project.parentId, environment}) + ';',
    'appsscript.json': JSON.stringify({webapp:{access:'MYSELF',executeAs:'USER_ACCESSING'}}) });
  let head = binding('DEV');
  const versions = [null], deployments = [];
  function run(dir, [command, ...args]) {
    const value = flag => args[args.indexOf(flag)+1];
    if (command === 'list-deployments') return structuredClone(deployments);
    if (command === 'pull') {
      for (const [name, body] of Object.entries(args.length ? versions[Number(value('--versionNumber'))] : head)) writeFileSync(join(dir,'source',name),body);
      return;
    }
    if (command === 'push') { head = Object.fromEntries(readdirSync(join(dir,'source')).map(n => [n,read(dir,n)])); return; }
    if (command === 'create-version') return {versionNumber:versions.push({...head})-1};
    const deployment = {deploymentId:'mock-prod-deployment-' + (deployments.length + 1), versionNumber:Number(value('-V')), description:value('-d')};
    deployments.push(deployment);
    return deployment;
  }
  const publish = () => releasePilot({staging, project, owner, run, target: targets.PROD});
  assert.throws(publish, /已綁定的私人正式版/);
  assert.equal(deployments.length, 0);
  head = binding('PROD');
  const original = {...head};
  const released = publish();
  assert.deepEqual(deployments.map(entry => entry.description), ['FEM PROD 正式版']);
  assert.equal(released.description, 'FEM PROD 正式版');
  assert.deepEqual(head, original);
});

test('外部網頁入口以 POST 呼叫，只在信箱驗證碼登入的部署開放並檢查請求格式', () => {
  const code = readFileSync(new URL('../apps-script/Code.js', import.meta.url), 'utf8');
  const ContentService = { MimeType: { JSON: 'json' }, createTextOutput: text => ({ setMimeType: type => ({ text, type }) }) };
  const run = (mail, contents) => {
    const context = { ContentService, console };
    const doPost = runInNewContext((mail ? 'const mailLogin_ = {};\n' : '') + code + '\napi = (action, input, token) => ({ ok: true, value: [action, input, token] });\ndoPost', context);
    const output = doPost({ postData: { contents } });
    assert.equal(output.type, 'json');
    return JSON.parse(output.text);
  };
  assert.match(run(false, JSON.stringify({ action: 'dashboard' })).error, /不提供外部網頁登入/);
  assert.deepEqual(run(true, JSON.stringify({ action: 'loginSend', input: { email: 'unit@example.invalid' } })).value, ['loginSend', { email: 'unit@example.invalid' }, '']);
  assert.deepEqual(run(true, JSON.stringify({ action: 'dashboard', token: 'a'.repeat(64) })).value, ['dashboard', {}, 'a'.repeat(64)]);
  for (const bad of ['', '{', '[]', JSON.stringify({ action: 1 }), JSON.stringify({ action: 'dashboard', input: [] }), JSON.stringify({ action: 'dashboard', input: 'x' })]) {
    assert.match(run(true, bad).error, /請求格式有誤/);
  }
  assert.ok(pilotSource()['Code.js'].includes('function doPost('));
});
