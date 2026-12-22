import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { targetFrom, targets } from './targets.mjs';
import { entryLines } from './account-entry.mjs';
import { qrScript } from './qr-library.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFileSync(path, 'utf8');
const json = path => JSON.parse(read(path));
const writeJson = (path, value) => writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
const app = join(root, 'apps-script');
const pilot = join(root, 'config/pilot');
const validId = value => typeof value === 'string' && /^[\w-]{15,}$/.test(value);
const url = id => 'https://script.google.com/macros/s/' + id + '/exec';

// 對外網頁允許匿名開啟、以擁有者身分執行，登入改由 Session.js 的信箱驗證碼處理。
export function pilotSource() {
  const manifest = json(join(app, 'appsscript.json'));
  manifest.webapp = { access: 'ANYONE_ANONYMOUS', executeAs: 'USER_DEPLOYING' };
  const files = Object.fromEntries(['Index.html', 'Styles.html', 'MapData.html', 'Client.html', 'Code.js', 'Domain.js', 'Application.js']
    .map(name => [name, read(join(app, name))]));
  files['QrCode.html'] = qrScript();
  files['Session.js'] = read(join(pilot, 'Session.js'));
  files['appsscript.json'] = JSON.stringify(manifest);
  return files;
}

function sortedJson(value) {
  if (Array.isArray(value)) return value.map(sortedJson);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, sortedJson(value[key])]));
  return value;
}

function fingerprint(files) {
  const normalized = Object.entries(files).sort(([a], [b]) => a.localeCompare(b)).map(([name, value]) =>
    [name, name === 'appsscript.json' ? sortedJson(JSON.parse(value)) : value.replace(/\r\n/g, '\n').trimEnd()]);
  return createHash('sha256').update(JSON.stringify(normalized)).digest('hex');
}

function clasp(dir, args, asJson = false) {
  const bin = join(root, 'node_modules/@google/clasp/build/src/index.js');
  const prefix = ['-P', dir, '--user', 'fem-dev'];
  if (asJson) prefix.push('--json');
  const result = spawnSync(process.execPath, [bin, ...prefix, ...args], {
    cwd: dir, stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8', maxBuffer: 8 * 1024 * 1024
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('clasp ' + args[0] + ' 未完成。');
  return asJson ? JSON.parse(result.stdout) : result.stdout;
}

function sourceFiles(dir) {
  const source = join(dir, 'source');
  const files = {};
  for (const name of readdirSync(source, { recursive: true, withFileTypes: true })) {
    if (!name.isFile()) continue;
    const path = join(name.parentPath, name.name);
    files[path.slice(source.length + 1)] = read(path);
  }
  return files;
}

// 同步等待（部署清單更新可能稍有延遲）。
const pause = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

export function releasePilot({ staging, project, owner, run = clasp, log = () => {}, target = targets.DEV, wait = pause }) {
  const original = join(staging, 'original');
  const journal = join(staging, 'restore.json');
  const marker = join(staging, 'project.txt');
  function stage(files = {}) {
    const dir = mkdtempSync(join(staging, 'stage-'));
    mkdirSync(join(dir, 'source'));
    writeJson(join(dir, '.clasp.json'), { scriptId: project.scriptId, rootDir: 'source' });
    for (const [name, value] of Object.entries(files)) writeFileSync(join(dir, 'source', name), value);
    return dir;
  }
  function fetchFiles(version) {
    const dir = stage();
    try {
      run(dir, version ? ['pull', '--versionNumber', String(version)] : ['pull']);
      return sourceFiles(dir);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
  const deployments = () => run(original, ['list-deployments'], true);
  const expectPrivate = files => {
    const binding = JSON.parse(/^const personalDev = (.+);$/m.exec(files['Initialize.js'] || '')?.[1] || 'null');
    const web = JSON.parse(files['appsscript.json']).webapp;
    if (binding?.owner !== owner || binding.scriptId !== project.scriptId || binding.sheetId !== project.parentId ||
        web?.access !== 'MYSELF' || web.executeAs !== 'USER_ACCESSING' || (binding.environment || 'DEV') !== target.environment) {
      throw new Error('遠端原始碼與已綁定的' + target.label + '不符。');
    }
  };
  mkdirSync(staging, { recursive: true });
  if (readdirSync(staging).length && (!existsSync(marker) || read(marker) !== project.scriptId)) {
    throw new Error('發版暫存目錄已有其他檔案，請先核對。');
  }
  function restore() {
    const state = json(journal);
    const backup = sourceFiles(original);
    expectPrivate(backup);
    if (state.original !== fingerprint(backup)) throw new Error(target.label + '原始碼備份檢查失敗。');
    const live = fingerprint(fetchFiles());
    if (live === state.original) return;
    if (!state.allowed.includes(live)) throw new Error('發現其他來源的遠端修改，已保留現場供核對。');
    log('正在還原' + target.label + '編輯器的原始碼…');
    run(original, ['push', '--force']);
    if (fingerprint(fetchFiles()) !== state.original) throw new Error(target.label + '原始碼還原待確認。');
  }
  if (existsSync(journal)) restore();
  rmSync(staging, { recursive: true, force: true });
  mkdirSync(join(original, 'source'), { recursive: true });
  writeFileSync(marker, project.scriptId);
  writeJson(join(original, '.clasp.json'), { scriptId: project.scriptId, rootDir: 'source' });
  run(original, ['pull']);
  const backup = sourceFiles(original);
  expectPrivate(backup);
  const state = { original: fingerprint(backup), allowed: [] };
  function record() {
    const next = journal + '.new';
    writeJson(next, state);
    renameSync(next, journal);
  }
  record();
  function publish(label, files) {
    log('正在核對並發布「' + label + '」…');
    const hash = fingerprint(files);
    const find = () => {
      const matches = deployments().filter(entry => entry.description === label && entry.versionNumber > 0);
      if (matches.length > 1) throw new Error(label + ' 有多筆同名部署，請核對部署清單。');
      return matches[0];
    };
    const previous = find();
    if (previous && fingerprint(fetchFiles(previous.versionNumber)) === hash) return previous;
    const live = fingerprint(fetchFiles());
    if (live !== state.original && !state.allowed.includes(live)) throw new Error('遠端原始碼已變更，請先核對。');
    state.allowed.push(hash);
    record();
    const dir = stage(files);
    run(dir, ['push', '--force']);
    const { versionNumber } = run(dir, ['create-version', label + ' ' + hash.slice(0, 10)], true);
    if (!(versionNumber > 0) || fingerprint(fetchFiles(versionNumber)) !== hash) throw new Error('已建立的版本與預期原始碼不符。');
    const args = ['create-deployment', '-V', String(versionNumber), '-d', label];
    if (previous) args.push('-i', previous.deploymentId);
    const deployed = run(dir, args, true);
    // Google 的部署清單更新後可能短暫回傳舊版本，最多重查 10 次（間隔 6 秒）再判定失敗。
    const matches = entry => entry && validId(entry.deploymentId) && entry.deploymentId === deployed.deploymentId && entry.versionNumber === versionNumber;
    let verified = find();
    for (let attempt = 1; attempt < 10 && !matches(verified); attempt++) {
      wait(6000);
      verified = find();
    }
    if (!verified || !validId(verified.deploymentId) || verified.deploymentId !== deployed.deploymentId ||
        verified.versionNumber !== versionNumber) throw new Error('部署結果尚未確認，請從同一個 Codespace 重跑。');
    return verified;
  }
  try {
    return publish(target.web, pilotSource());
  } finally {
    restore();
    rmSync(staging, { recursive: true, force: true });
  }
}

// 同時輸出先選帳號的一般瀏覽器試用入口與原始 /exec 網址，兩者都指向同一個部署 ID。
export function releaseMessage(target, result) {
  const name = target.environment === 'PROD' ? '正式版' : '教官與分隊試用版';
  return [name + ' v' + result.versionNumber + ' 已部署。', ...entryLines(url(result.deploymentId))].join('\n');
}

function main() {
  const { target, args } = targetFrom(process.argv.slice(2));
  const local = join(root, target.dir);
  const owner = (args[0] || '').trim().toLowerCase();
  if (!/^[^\s@]+@gmail\.com$/.test(owner)) throw new Error('請提供已選定的' + target.label + '擁有者 Gmail。');
  if (!existsSync(join(local, 'owner.json'))) throw new Error('請先完成' + target.label + '的建立與初始化。');
  const binding = json(join(local, 'owner.json'));
  const project = json(join(local, '.clasp.json'));
  if (binding.owner !== owner || !validId(project.scriptId) || !validId(project.parentId) ||
      binding.scriptId !== project.scriptId || binding.sheetId !== project.parentId || project.rootDir !== 'source') {
    throw new Error('本機帳號或' + target.label + '綁定不符。');
  }
  const identity = clasp(local, ['show-authorized-user'], true);
  if (!identity.loggedIn || identity.email?.toLowerCase() !== owner) throw new Error('請用已綁定的擁有者帳號登入 clasp fem-dev。');
  const result = releasePilot({ staging: join(local, 'pilot-release'), project, owner, log: console.log, target });
  console.log(releaseMessage(target, result));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
