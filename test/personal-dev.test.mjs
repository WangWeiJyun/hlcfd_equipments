import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import { preparePersonalDev } from '../scripts/personal-dev.mjs';
import { targets } from '../scripts/targets.mjs';
import { FEM } from '../scripts/model.mjs';

const binary = fileURLToPath(new URL('../node_modules/@google/clasp/build/src/index.js', import.meta.url));
const owner = 'dev-owner@example.invalid';
const project = { scriptId: 'mock-private-script', parentId: 'mock-private-spreadsheet', rootDir: 'source' };

test('個人 DEV 建置限定擁有者及存取者身分，clasp 收錄 9 個應用程式檔案', t => {
  const directory = mkdtempSync(join(tmpdir(), 'fem-personal-build-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  preparePersonalDev(directory, owner, project);
  const source = join(directory, 'source');
  assert.deepEqual(JSON.parse(readFileSync(join(source, 'appsscript.json'))).webapp, { access: 'MYSELF', executeAs: 'USER_ACCESSING' });
  writeFileSync(join(directory, '.clasp.json'), JSON.stringify(project));
  writeFileSync(join(source, 'Code.gs'), '// clasp placeholder');
  const result = spawnSync(process.execPath, [binary, '-P', directory, 'status'], { cwd: directory, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  const tracked = result.stdout.split('Untracked files:')[0];
  for (const name of ['Initialize.js', 'Domain.js', 'Application.js', 'Code.js', 'MapData.html', 'Client.html', 'Styles.html', 'Index.html', 'appsscript.json']) assert.ok(tracked.includes(name), tracked);
  assert.ok(!tracked.includes('Code.gs'));
});

test('個人 DEV 初始化先核對帳號及專案，重跑沿用同一份試算表及附件資料夾', t => {
  const directory = mkdtempSync(join(tmpdir(), 'fem-personal-init-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  preparePersonalDev(directory, owner, project);
  let actor = 'other@example.invalid';
  let scriptId = project.scriptId;
  let folderCount = 0;
  let initialized = 0;
  const props = {};
  const context = {
    FEM, console: { log() {} }, lock_: run => run(), initializeEnvironment: () => ++initialized,
    ScriptApp: { getScriptId: () => scriptId },
    Session: { getActiveUser: () => ({ getEmail: () => actor }), getEffectiveUser: () => ({ getEmail: () => owner }) },
    PropertiesService: { getScriptProperties: () => ({ getProperties: () => ({ ...props }), setProperties: values => Object.assign(props, values) }) },
    DriveApp: { getRootFolder: () => ({
      getFoldersByName: () => ({ hasNext: () => false }),
      createFolder: () => { folderCount++; return { getId: () => 'mock-private-folder' }; }
    }) },
    Sheets: { Spreadsheets: { batchUpdate: (request, id) => {
      assert.equal(request.requests[0].updateSpreadsheetProperties.properties.timeZone, 'Asia/Taipei');
      assert.equal(id, project.parentId);
    } } }
  };
  const init = runInNewContext(readFileSync(join(directory, 'source', 'Initialize.js'), 'utf8') + '\ninitializePersonalDev', context);
  assert.throws(init, /選定的帳號/);
  actor = owner;
  scriptId = 'other-script';
  assert.throws(init, /專案/);
  scriptId = project.scriptId;
  props.ENVIRONMENT = 'PROD';
  assert.throws(init, /綁定/);
  assert.equal(folderCount, 0);
  assert.equal(initialized, 0);
  delete props.ENVIRONMENT;
  init();
  init();
  assert.equal(initialized, 2);
  assert.equal(folderCount, 1);
  assert.deepEqual(props, { ENVIRONMENT: 'DEV', BOOTSTRAP_ADMIN_EMAIL: owner, SPREADSHEET_ID: project.parentId, ATTACHMENT_FOLDER_ID: 'mock-private-folder', SEED_DEMO: 'true' });
});

test('個人正式版初始化設為 PROD、不載入模擬資料，附件資料夾與 DEV 分開', t => {
  const directory = mkdtempSync(join(tmpdir(), 'fem-personal-prod-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  preparePersonalDev(directory, owner, project, targets.PROD);
  const source = readFileSync(join(directory, 'source', 'Initialize.js'), 'utf8');
  assert.match(source, /"environment":"PROD"/);
  const props = {};
  let folderName;
  const context = {
    FEM, console: { log() {} }, lock_: run => run(), initializeEnvironment: () => '已完成 PROD 環境初始化。',
    ScriptApp: { getScriptId: () => project.scriptId },
    Session: { getActiveUser: () => ({ getEmail: () => owner }), getEffectiveUser: () => ({ getEmail: () => owner }) },
    PropertiesService: { getScriptProperties: () => ({ getProperties: () => ({ ...props }), setProperties: values => Object.assign(props, values) }) },
    DriveApp: { getRootFolder: () => ({
      getFoldersByName: name => { folderName = name; return { hasNext: () => false }; },
      createFolder: () => ({ getId: () => 'mock-prod-folder' })
    }) },
    Sheets: { Spreadsheets: { batchUpdate: () => {} } }
  };
  const init = runInNewContext(source + '\ninitializePersonalDev', context);
  props.ENVIRONMENT = 'DEV';
  assert.throws(init, /綁定/);
  delete props.ENVIRONMENT;
  init();
  assert.match(folderName, /^FireEquipmentManagement PROD 估價單 /);
  assert.deepEqual(props, { ENVIRONMENT: 'PROD', BOOTSTRAP_ADMIN_EMAIL: owner, SPREADSHEET_ID: project.parentId, ATTACHMENT_FOLDER_ID: 'mock-prod-folder', SEED_DEMO: 'false' });
});
