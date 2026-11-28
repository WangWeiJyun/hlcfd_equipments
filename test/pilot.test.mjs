import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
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
const loginId = 'mock-login-deployment';
const read = (dir, file) => readFileSync(join(dir, 'source', file), 'utf8');

test('Google 登入部署僅取本人信箱；試用版逐次依名單檢查角色、單位與停權狀態', () => {
  const loginFiles = pilotSource();
  const webFiles = pilotSource(loginId);
  assert.deepEqual(Object.keys(loginFiles).sort(), ['Login.js', 'appsscript.json']);
  const loginManifest = JSON.parse(loginFiles['appsscript.json']);
  assert.deepEqual(loginManifest.oauthScopes, ['https://www.googleapis.com/auth/userinfo.email']);
  assert.deepEqual(loginManifest.webapp, { access: 'ANYONE', executeAs: 'USER_ACCESSING' });
  assert.deepEqual(JSON.parse(webFiles['appsscript.json']).webapp, { access: 'ANYONE', executeAs: 'USER_DEPLOYING' });
  assert.throws(() => pilotSource(''), /識別碼/);
  const cache = new Map();
  const cached = {
    put(k, v, ttl) { assert.ok([300, 21600].includes(ttl)); cache.set(k, v); },
    get: k => cache.get(k), remove: k => cache.delete(k), removeAll: keys => keys.forEach(k => cache.delete(k))
  };
  const data = FEM.empty();
  FEM.seed(data, new Date().toISOString(), randomUUID);
  let active = '', browser = 'browser-one', mode = 'DEV';
  let loginEmail;
  const base = { CacheService: { getScriptCache: () => cached }, Utilities: { getUuid: randomUUID } };
  const login = runInNewContext(loginFiles['Login.js'] + '\ndoGet', {
    ...base, Session: { getTemporaryActiveUserKey: () => 'browser-one',
      getActiveUser: () => ({ getEmail: () => loginEmail }), getEffectiveUser: () => ({ getEmail: () => loginEmail }) },
    HtmlService: { createTemplate: () => ({ evaluate() { return { setTitle: () => ({ addMetaTag: () => this.message }) }; } }) }
  });
  const api = runInNewContext(webFiles['Session.js'] + webFiles['Code.js'] + `
    config_ = () => ({ environment: mode_() });
    lock_ = fn => fn();
    read_ = () => data;
    runtime_ = config => ({environment: config.environment, read: read_, lock: lock_});
    api
  `, { ...base, data, FEM, mode_: () => mode, console, Session: {
    getTemporaryActiveUserKey: () => browser, getActiveUser: () => ({ getEmail: () => active })
  }, createFEMApp_: () => ({dispatch: (_rt, identity) => FEM.authorize(data, identity, FEM.roles)}) });
  function signIn(email, extra = {}) {
    loginEmail = email;
    const { request } = api('dashboard');
    assert.match(api('pilotSignIn', { request }).error, /完成驗證/);
    assert.match(login({ parameter: { request } }), /已驗證/);
    const result = api('pilotSignIn', { request, ...extra });
    assert.match(api('pilotSignIn', { request }).error, /已失效/);
    return result;
  }
  assert.match(api('dashboard', {email:owner}).loginUrl, /\/exec\?request=[0-9a-f]{32}$/);
  assert.match(signIn('unknown@example.invalid').error, /無權/);
  active = owner;
  assert.match(signIn('instructor@example.invalid').error, /帳號不同/);
  active = '';
  browser = 'browser-two';
  const otherRequest = api('dashboard').request;
  assert.match(login({ parameter: { request: otherRequest } }), /相同的 Google 帳號/);
  assert.match(api('pilotSignIn', { request: otherRequest }).error, /完成驗證/);
  browser = 'browser-one';
  const token = signIn('unit@example.invalid', {email:owner}).value;
  const account = api('dashboard', {}, token).value;
  assert.equal(account.role, 'UNIT');
  assert.equal(account.unitId, 'unit-east');
  browser = 'browser-two';
  assert.equal(api('dashboard', {}, token).ok, false);
  browser = 'browser-one';
  account.active = false;
  assert.match(api('dashboard', {}, token).error, /無權/);
  const instructor = signIn('instructor@example.invalid').value;
  assert.equal(api('dashboard', {}, instructor).value.role, 'INSTRUCTOR');
  assert.equal(api('pilotSignOut', {}, instructor).ok, true);
  assert.equal(api('dashboard', {}, instructor).ok, false);
  mode = 'PROD';
  const prod = signIn('instructor@example.invalid').value;
  assert.equal(api('dashboard', {}, prod).value.role, 'INSTRUCTOR');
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
    if (loseReply && deployments.length===2) {loseReply=false;throw new Error('模擬回應中斷');}
    return current;
  }
  const publish = () => releasePilot({staging, project, owner, run});
  assert.throws(publish,/模擬回應中斷/);
  assert.deepEqual(head,original);
  const released = publish();
  assert.equal(released.deploymentId,deployments[1].deploymentId);
  assert.equal(versions.length,3);
  versions[released.versionNumber] = {...versions[released.versionNumber], 'Client.html':'舊版本'};
  assert.equal(publish().deploymentId,released.deploymentId);
  assert.equal(versions.length,4);
  assert.equal(deployments.length,2);
  assert.deepEqual(head,original);
  head['appsscript.json'] = JSON.stringify({webapp:{access:'DOMAIN'}});
  assert.throws(publish,/已綁定的私人 DEV/);
  assert.equal(versions.length,4);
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
  assert.deepEqual(deployments.map(entry => entry.description), ['FEM PROD Google 登入', 'FEM PROD 正式版']);
  assert.equal(released.description, 'FEM PROD 正式版');
  assert.deepEqual(head, original);
});
