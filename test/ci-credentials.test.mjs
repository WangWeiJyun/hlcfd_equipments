import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { exportBundle, restoreBundle } from '../scripts/ci-credentials.mjs';

const binary = fileURLToPath(new URL('../node_modules/@google/clasp/build/src/index.js', import.meta.url));
const owner = 'mock-dev-owner@gmail.com';
const ids = { scriptId: 'mock-private-script', sheetId: 'mock-private-spreadsheet' };
const token = { type: 'authorized_user', client_id: 'mock-client', client_secret: 'mock-secret', refresh_token: 'mock-refresh' };

test('GitHub 部署設定只匯出 fem-dev 授權，並可在乾淨環境還原給 clasp 使用', t => {
  const source = mkdtempSync(join(tmpdir(), 'fem-ci-source-'));
  const target = mkdtempSync(join(tmpdir(), 'fem-ci-target-'));
  t.after(() => { rmSync(source, { recursive: true, force: true }); rmSync(target, { recursive: true, force: true }); });
  const local = join(source, '.personal-dev');
  assert.throws(() => exportBundle({ home: source, local }), /原 Codespace/);
  mkdirSync(local);
  writeFileSync(join(local, 'owner.json'), JSON.stringify({ owner, ...ids }));
  writeFileSync(join(source, '.clasprc.json'), JSON.stringify({ tokens: {
    default: { ...token, refresh_token: 'mock-personal-account' },
    'fem-dev': { ...token, access_token: 'mock-short-lived', expiry_date: 1 }
  } }));
  const bundle = exportBundle({ home: source, local });
  assert.deepEqual(bundle, { owner, ...ids, token });
  assert.ok(!JSON.stringify(bundle).includes('mock-personal-account'));

  const restored = join(target, '.personal-dev');
  assert.throws(() => restoreBundle('', { home: target, local: restored }), /不是有效的 JSON/);
  assert.throws(() => restoreBundle(JSON.stringify({ ...bundle, token: { ...token, refresh_token: '' } }), { home: target, local: restored }), /授權/);
  assert.throws(() => restoreBundle(JSON.stringify({ ...bundle, owner: 'someone@example.invalid' }), { home: target, local: restored }), /擁有者/);
  assert.deepEqual(restoreBundle(JSON.stringify(bundle), { home: target, local: restored }), { owner, ...ids });
  const rc = join(target, '.clasprc.json');
  assert.equal(statSync(rc).mode & 0o777, 0o600);
  assert.deepEqual(JSON.parse(readFileSync(rc)), { tokens: { 'fem-dev': token } });
  assert.deepEqual(JSON.parse(readFileSync(join(restored, '.clasp.json'))), { scriptId: ids.scriptId, parentId: ids.sheetId, rootDir: 'source' });
  assert.deepEqual(JSON.parse(readFileSync(join(restored, 'owner.json'))), { owner, ...ids });
  const result = spawnSync(process.execPath, [binary, '-A', rc, '--user', 'fem-dev', '--json', 'show-authorized-user'], { cwd: restored, encoding: 'utf8' });
  assert.equal(JSON.parse(result.stdout).loggedIn, true, result.stderr);
});
