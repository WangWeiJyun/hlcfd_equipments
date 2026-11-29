import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { targetFrom, targets } from './targets.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const binary = join(root, 'node_modules/@google/clasp/build/src/index.js');
const read = path => readFileSync(path, 'utf8');
const filenames = ['Domain.js', 'Application.js', 'Code.js', 'Index.html', 'Styles.html', 'MapData.html', 'Client.html'];

export function preparePersonalDev(directory, owner, project, target = targets.DEV) {
  for (const id of [project.scriptId, project.parentId]) {
    if (!/^[\w-]{15,}$/.test(id || '')) throw new Error('缺少 DEV 專案或容器試算表的識別碼。');
  }
  if (project.rootDir !== 'source') throw new Error('個人 DEV 專案的 rootDir 必須為 source。');
  const source = join(directory, 'source');
  mkdirSync(source, { recursive: true });
  for (const name of filenames) writeFileSync(join(source, name), read(join(root, 'apps-script', name)));
  const manifest = JSON.parse(read(join(root, 'apps-script/appsscript.json')));
  manifest.webapp = { access: 'MYSELF', executeAs: 'USER_ACCESSING' };
  writeFileSync(join(source, 'appsscript.json'), JSON.stringify(manifest, null, 2) + '\n');
  const setup = read(join(root, 'config/personal-dev/Initialize.js'));
  const binding = JSON.stringify({ owner, scriptId: project.scriptId, sheetId: project.parentId, environment: target.environment });
  writeFileSync(join(source, 'Initialize.js'), 'const personalDev = ' + binding + ';\n' + setup);
  // 僅同步此產生器建立的檔案，包括排除 clasp 建立專案時下載的其他副檔名。
  const rules = ['**/**', ...[...filenames, 'Initialize.js', 'appsscript.json'].map(name => '!' + name)];
  writeFileSync(join(directory, '.claspignore'), rules.join('\n') + '\n');
}

function setup(email, target) {
  const owner = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]+@gmail\.com$/.test(owner)) throw new Error('請輸入本次' + target.label + '資源擁有者的完整 Gmail 地址。');
  const directory = join(root, target.dir);
  mkdirSync(directory, { recursive: true });
  const clasp = (args, capture = false) => {
    const result = spawnSync(process.execPath, [binary, '-P', directory, '--user', 'fem-dev', ...args], {
      cwd: directory, stdio: capture ? ['ignore', 'pipe', 'inherit'] : 'inherit', encoding: 'utf8'
    });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error('clasp 未完成。請查看上方訊息，再從同一個 Codespace 重跑。');
    return capture ? JSON.parse(result.stdout) : undefined;
  };

  let identity = clasp(['--json', 'show-authorized-user'], true);
  if (!identity.loggedIn) {
    console.log('請在 Google 授權頁選擇 ' + owner + '。授權後，即使瀏覽器顯示 localhost 拒絕連線，也請將該頁的完整網址貼回下方 clasp 提示。網址含一次性授權碼，僅貼回這個終端機。');
    clasp(['login', '--no-localhost']);
    identity = clasp(['--json', 'show-authorized-user'], true);
  }
  if (identity.email?.toLowerCase() !== owner) {
    throw new Error('實際登入帳號與指定 Gmail 不符。請執行 npx clasp --user fem-dev login --no-localhost 重新選擇，再重跑本指令。');
  }
  const configPath = join(directory, '.clasp.json');
  const bindingPath = join(directory, 'owner.json');
  if (!existsSync(configPath)) {
    mkdirSync(join(directory, 'source'), { recursive: true });
    // 先記錄建立意圖。若遠端成功後回應中斷，重跑時避免建立第二份試算表。
    if (existsSync(bindingPath)) throw new Error('上次建立尚未取得專案設定。請依個人 Gmail 設定文件核對先前的試算表。');
    writeFileSync(bindingPath, JSON.stringify({ owner }), { flag: 'wx' });
    clasp(['create-script', '--type', 'sheets', '--title', target.title, '--rootDir', 'source']);
  }
  if (!existsSync(bindingPath)) throw new Error('找不到' + target.label + '帳號綁定。請依文件核對這份本機設定。');
  const saved = JSON.parse(read(bindingPath));
  const project = JSON.parse(read(configPath));
  if (saved.owner !== owner || (saved.scriptId && (saved.scriptId !== project.scriptId || saved.sheetId !== project.parentId))) throw new Error('本機綁定與選定帳號或專案不符。');
  preparePersonalDev(directory, owner, project, target);
  writeFileSync(bindingPath, JSON.stringify({ owner, scriptId: project.scriptId, sheetId: project.parentId }));
  clasp(['push', '--force']);
  console.log('請以選定帳號開啟下列' + target.label + '編輯器，執行 initializePersonalDev 並完成授權。重跑同步時不必再執行。');
  console.log('https://script.google.com/d/' + project.scriptId + '/edit');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try { const { target, args } = targetFrom(process.argv.slice(2)); setup(args[0], target); }
  catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
