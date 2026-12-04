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
    runtime_ = config => ({environment: config.environment, read: read_, lock: lock_, id: Utilities.getUuid,
      write: (_before, next) => Object.assign(data, next)});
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

test('自行申請帳號須先驗證信箱，再以一次性憑證確認單位及姓名職稱', () => {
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
    runtime_ = config => ({environment: config.environment, read: read_, lock: lock_, id: Utilities.getUuid,
      write: (_before, next) => Object.assign(data, next)});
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
  const verified = api('signupVerify', { email: 'new@example.invalid', code: lastCode() }).value;
  assert.match(verified.ticket, /^[0-9a-f]{64}$/);
  assert.equal(verified.unitName, '模擬西區分隊');
  assert.equal(data.Users.some(user => user.email === 'new@example.invalid'), false);
  assert.match(api('signupRegister', { ticket: 'a'.repeat(64), fullName: '模擬同仁', jobTitle: '隊員' }).error, /已失效/);
  assert.match(api('signupRegister', { ticket: verified.ticket, fullName: '模擬同仁' }).error, /職稱/);
  const signup = { ticket: verified.ticket, fullName: ' 模擬同仁 ', jobTitle: '隊員' };
  const queued = api('signupRegister', { ...signup, unitId: 'unit-east', role: 'ADMIN' }).value;
  assert.match(api('signupRegister', signup).error, /已失效/);
  assert.equal(queued.pending, true);
  assert.equal(queued.unitName, '模擬西區分隊');
  assert.match(mails.at(-1).subject, /待審核/);
  assert.ok(mails.at(-1).to.includes('admin@example.invalid'));
  assert.match(mails.at(-1).body, /new@example\.invalid/);
  const pendingUser = data.Users.find(user => user.email === 'new@example.invalid');
  assert.equal(pendingUser.active, false);
  assert.equal(pendingUser.pending, true);
  assert.equal(pendingUser.fullName, '模擬同仁');
  assert.equal(pendingUser.jobTitle, '隊員');
  assert.equal(pendingUser.unitId, 'unit-west');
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
  // 管理員關閉核准時，填妥資料後可立即登入。
  FEM.saveSettings(data, { user: { email: 'admin@example.invalid', role: 'ADMIN' }, now: new Date().toISOString(), id: randomUUID }, { signupApproval: false });
  assert.match(api('signupSend', { email: 'second@example.invalid', unitName: '模擬新分隊' }).error, /單位/);
  assert.equal(data.Units.length, 2);
  api('signupSend', { email: 'second@example.invalid', unitId: 'unit-west' });
  const second = api('signupVerify', { email: 'second@example.invalid', code: lastCode() }).value;
  const enabled = api('signupRegister', { ticket: second.ticket, fullName: '模擬第二位', jobTitle: '小隊長' }).value;
  assert.match(enabled, /^[0-9a-f]{64}$/);
  assert.equal(api('dashboard', {}, enabled).value.unitId, 'unit-west');
});

test('發布固定部署可重跑、保留私人原始碼，並從更新後回應中斷復原', t => {
  const staging = mkdtempSync(join(tmpdir(), 'fem-pilot-test-'));
  t.after(() => rmSync(staging, {recursive:true,force:true}));
  const original = { 'Initialize.js': 'const personalDev = ' + JSON.stringify({owner, scriptId:project.scriptId, sheetId:project.parentId}) + ';',
    'appsscript.json': JSON.stringify({webapp:{access:'MYSELF',executeAs:'USER_ACCESSING'}}), 'OwnerNote.js':'// 模擬線上編輯\n' };
  let head = {...original}, loseReply = true, staleReads = 0, snapshot = null, waits = 0;
  const versions = [null], deployments = [];
  function run(dir, [command, ...args]) {
    const value = flag => args[args.indexOf(flag)+1];
    // 模擬 Google 部署清單更新延遲：更新後的前幾次查詢仍回傳舊版本。
    if (command === 'list-deployments' && staleReads > 0 && snapshot) { staleReads--; return structuredClone(snapshot); }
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
    snapshot = structuredClone(deployments);
    const id = args.includes('-i') ? value('-i') : 'mock-deployment-' + (deployments.length + 1);
    const current = deployments.find(d=>d.deploymentId===id) || {};
    Object.assign(current,{deploymentId:id,versionNumber:Number(value('-V')),description:value('-d')});
    if (!deployments.includes(current)) deployments.push(current);
    if (loseReply && deployments.length===1) {loseReply=false;throw new Error('模擬回應中斷');}
    return current;
  }
  const publish = () => releasePilot({staging, project, owner, run, wait: () => { waits++; }});
  assert.throws(publish,/模擬回應中斷/);
  assert.deepEqual(head,original);
  const released = publish();
  assert.equal(released.deploymentId,deployments[0].deploymentId);
  assert.equal(released.description,'FEM DEV 教官分隊試用');
  assert.equal(versions.length,2);
  versions[released.versionNumber] = {...versions[released.versionNumber], 'Client.html':'舊版本'};
  snapshot = null; staleReads = 2;
  assert.equal(publish().deploymentId,released.deploymentId);
  assert.equal(waits,2);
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

test('個人信箱驗證碼登入、調任及換信箱審核沿用同一帳號，既有需求保留原單位', () => {
  const files = pilotSource();
  const cache = new Map(), properties = new Map(), mail = [];
  let data = FEM.empty();
  FEM.seed(data, new Date().toISOString(), randomUUID);
  const adminAddress = 'admin@example.invalid';
  const oldAddress = 'unit@example.invalid';
  const newAddress = 'new-unit@example.invalid';
  data.Users.push({ email: adminAddress, role: 'ADMIN', unitId: '', active: true });
  const runtime = {
    environment: 'DEV',
    lock: fn => fn(),
    id: randomUUID,
    now: () => new Date().toISOString(),
    read: () => structuredClone(data),
    write: (_before, next) => { data = structuredClone(next); },
    byteLength: Buffer.byteLength
  };
  const sources = ['Domain.js', 'Application.js', 'Session.js', 'Code.js'];
  const api = runInNewContext(sources.map(name => files[name]).join('\n') + `
    config_ = () => ({ environment: runtime.environment });
    lock_ = runtime.lock;
    read_ = runtime.read;
    runtime_ = () => runtime;
    api
  `, {
    runtime, console,
    CacheService: { getScriptCache: () => ({ put: (k, v) => cache.set(k, v), get: k => cache.get(k) ?? null, remove: k => cache.delete(k) }) },
    PropertiesService: { getScriptProperties: () => ({
      getProperties: () => Object.fromEntries(properties), getProperty: k => properties.get(k) ?? null,
      setProperty: (k, v) => properties.set(k, v), deleteProperty: k => properties.delete(k) }) },
    MailApp: { getRemainingDailyQuota: () => 100, sendEmail: message => mail.push(message) },
    Utilities: { getUuid: randomUUID, DigestAlgorithm: { SHA_256: 'sha256' },
      computeDigest: (_algorithm, value) => [...createHash('sha256').update(value).digest()] }
  });
  const ok = (action, input, token) => {
    const result = api(action, input, token);
    assert.equal(result.ok, true, result.error);
    return result.value;
  };
  const code = (address = mail.at(-1).to) => /([0-9]{6})$/.exec(mail.findLast(message => message.to === address).subject)[1];
  const anotherCode = right => right === '000000' ? '111111' : '000000';
  const signin = email => {
    cache.clear();
    ok('loginSend', { email });
    return ok('loginVerify', { email, code: code(email) });
  };
  const unitToken = signin(oldAddress);
  const initial = ok('dashboard', {}, unitToken);
  const accountId = initial.user.accountId;
  assert.match(accountId, /^[0-9a-f-]{36}$/);
  assert.equal(initial.user.membershipUnitId, 'unit-east');
  const adminToken = signin(adminAddress);
  const brigade = ok('saveCatalog', { table: 'Units', name: '模擬特搜大隊', active: true }, adminToken);
  const unit = ok('saveCatalog', { table: 'Units', name: '模擬調任分隊', parentId: brigade.id, active: true }, adminToken);
  assert.equal(api('saveCatalog', { table: 'Units', name: '未授權分隊', active: true }, unitToken).ok, false);
  const groupId = data.Groups[0].id;
  ok('saveDemand', { year: 2026, unitId: 'unit-east', groupId, quantity: 1 }, unitToken);

  // 同一分隊的十位同仁各自申請、核准與登入，寫入相同的分隊紀錄。
  let firstMemberToken = '', lastMemberToken = '';
  const sharedStock = { unitId: unit.id, groupId };
  for (let index = 1; index <= 10; index++) {
    const email = 'member-' + index + '@example.invalid';
    ok('signupSend', { email, unitId: unit.id });
    const { ticket } = ok('signupVerify', { email, code: code(email) });
    assert.equal(ok('signupRegister', { ticket, fullName: '模擬隊員 ' + index, jobTitle: '隊員' }).pending, true);
    ok('approveUser', { email }, adminToken);
    const token = signin(email);
    firstMemberToken ||= token;
    lastMemberToken = token;
    assert.equal(ok('dashboard', {}, token).user.unitId, unit.id);
    ok('saveStocks', { entries: [{ ...sharedStock, quantity: index }] }, token);
    ok('saveDemand', { year: 2026, groupId, quantity: index }, token);
  }
  const sharedBoard = ok('dashboard', {}, firstMemberToken);
  assert.equal(sharedBoard.demands.length, 1);
  assert.equal(sharedBoard.demands[0].quantity, 10);
  assert.equal(sharedBoard.demands[0].updatedBy, 'member-10@example.invalid');
  assert.equal(sharedBoard.users.length, 0);
  const sharedRows = sharedBoard.stocks.filter(entry => entry.unitId === unit.id && entry.groupId === groupId);
  assert.equal(sharedRows.length, 1);
  assert.equal(sharedRows[0].quantity, 10);
  assert.equal(sharedRows[0].source, 'UNIT');
  assert.equal(sharedRows[0].updatedBy, 'member-10@example.invalid');
  assert.match(api('saveStocks', { entries: [
    { ...sharedStock, quantity: 11 }, { ...sharedStock, unitId: 'unit-west', quantity: 99 }
  ] }, firstMemberToken).error, /所屬單位/);
  assert.equal(ok('dashboard', {}, firstMemberToken).stocks.find(entry => entry.unitId === unit.id && entry.groupId === groupId).quantity, 10);
  assert.equal(ok('dashboard', {}, firstMemberToken).stocks.some(entry => entry.unitId === 'unit-west' && entry.groupId === groupId), false);

  const survey = ok('saveSurvey', { title: '模擬同隊調查', unitIds: [unit.id], groupIds: ['group-carabiner'] }, adminToken);
  const reply = { surveyId: survey.id, entries: [{ groupId: 'group-carabiner', quantity: 4 }] };
  ok('answerSurvey', reply, firstMemberToken);
  ok('answerSurvey', { ...reply, entries: [{...reply.entries[0], quantity: 7}] }, lastMemberToken);
  const replies = ok('dashboard', {}, firstMemberToken).surveyReplies;
  assert.equal(replies.length, 1);
  assert.equal(replies[0].answeredBy, 'member-10@example.invalid');
  assert.equal(replies[0].unitId, unit.id);

  assert.match(api('requestUnitTransfer', { unitId: 'unit-east' }, unitToken).error, /不同的單位/);
  const rejected = ok('requestUnitTransfer', { unitId: unit.id }, unitToken);
  assert.equal(rejected.status, 'PENDING');
  assert.equal(rejected.toUnitName, '模擬特搜大隊／模擬調任分隊');
  assert.equal(ok('dashboard', {}, unitToken).user.unitId, 'unit-east');
  assert.deepEqual(Array.from(ok('dashboard', {}, unitToken).pendingUnitTransfers), []);
  assert.equal(ok('dashboard', {}, adminToken).pendingUnitTransfers[0].id, rejected.id);
  assert.match(api('requestUnitTransfer', { unitId: 'unit-west' }, unitToken).error, /待審核/);
  assert.match(api('reviewUnitTransfer', { id: rejected.id, approve: true }, unitToken).error, /無權/);
  assert.match(api('deleteCatalog', { table: 'Units', id: unit.id }, adminToken).error, /待審核單位變更/);
  ok('reviewUnitTransfer', { id: rejected.id, approve: false }, adminToken);
  assert.equal(ok('dashboard', {}, unitToken).myUnitTransfers[0].status, 'REJECTED');
  const approved = ok('requestUnitTransfer', { unitId: unit.id }, unitToken);
  ok('reviewUnitTransfer', { id: approved.id, approve: true }, adminToken);
  assert.equal(api('dashboard', {}, unitToken).login, true);
  assert.match(api('reviewUnitTransfer', { id: approved.id, approve: true }, adminToken).error, /已審核/);

  const session = signin(oldAddress);
  const moved = ok('dashboard', {}, session);
  assert.equal(moved.user.accountId, accountId);
  assert.equal(moved.user.unitId, unit.id);
  assert.equal(moved.user.role, 'UNIT');
  assert.equal(moved.myUnitTransfers[0].status, 'APPROVED');
  assert.equal(moved.demands[0].quantity, 10);
  assert.equal(ok('dashboard', {}, adminToken).demands[0].unitId, 'unit-east');
  const demand = ok('saveDemand', { year: 2026, unitId: 'unit-east', groupId, quantity: 2 }, session);
  assert.equal(demand.unitId, unit.id);
  assert.equal(ok('dashboard', {}, adminToken).demands.find(entry => entry.unitId === 'unit-east').quantity, 1);

  const review = { email: oldAddress, newEmail: newAddress };
  ok('emailChangeSend', { newEmail: newAddress }, session);
  const verify = { newEmail: newAddress, currentCode: code(oldAddress), newCode: code(newAddress) };
  assert.match(api('emailChangeVerify', { ...verify, newCode: anotherCode(verify.newCode) }, session).error, /驗證碼錯誤/);
  ok('emailChangeVerify', verify, session);
  assert.equal(ok('dashboard', {}, session).user.pendingEmail, newAddress);
  assert.match(api('reviewAccountEmail', { ...review, approve: true }, session).error, /無權/);
  ok('reviewAccountEmail', { ...review, approve: true }, adminToken);
  assert.equal(api('dashboard', {}, session).login, true);
  const updated = ok('dashboard', {}, signin(newAddress));
  assert.equal(updated.user.accountId, accountId);
  assert.equal(updated.user.unitId, unit.id);
  assert.equal(updated.myUnitTransfers[0].id, approved.id);
  assert.equal(updated.demands[0].unitId, unit.id);
  assert.match(api('passwordLogin', { email: newAddress }).error, /請使用登記信箱/);
  assert.doesNotMatch(JSON.stringify(ok('dashboard', {}, adminToken)), /authEpoch/);

  const backup = JSON.parse(ok('exportBackup', {}, adminToken).content);
  assert.equal(backup.data.Users.find(user => user.email === newAddress).accountId, accountId);
  assert.ok(backup.data.Users.every(user => !user.pendingEmail && !user.authEpoch));
  assert.equal(backup.data.UnitTransfers.length, 2);
  data = FEM.empty();
  data.Users.push({ email: adminAddress, role: 'ADMIN', unitId: '', active: true });
  // 模擬另一個專案的登入驗證，沿用原始帳號 ID 和調任紀錄。
  const destinationOwner = signin(adminAddress);
  ok('restoreBackup', { content: JSON.stringify(backup) }, destinationOwner);
  assert.equal(ok('dashboard', {}, destinationOwner).user.role, 'ADMIN');
  assert.equal(ok('dashboard', {}, signin(newAddress)).myUnitTransfers[0].id, approved.id);
  assert.equal(ok('dashboard', {}, signin('member-10@example.invalid')).user.fullName, '模擬隊員 10');
});
