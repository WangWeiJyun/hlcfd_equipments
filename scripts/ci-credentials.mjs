// 在 Codespace 匯出 GitHub Actions 部署個人 DEV 或正式版所需的 clasp 授權與綁定，並在 Actions 中還原。
// 匯出內容含 Google 長效授權，只能存入 GitHub Secrets，不可提交或貼到對話。
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { targetFrom } from './targets.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const user = 'fem-dev';
const validId = value => typeof value === 'string' && /^[\w-]{15,}$/.test(value);
const gmail = value => typeof value === 'string' && /^[^\s@]+@gmail\.com$/.test(value);

function check(bundle) {
  const token = bundle?.token;
  if (!gmail(bundle?.owner) || !validId(bundle.scriptId) || !validId(bundle.sheetId)) throw new Error('部署設定缺少擁有者或專案識別碼。');
  if (token?.type !== 'authorized_user' || !token.refresh_token || !token.client_id || !token.client_secret) {
    throw new Error('部署設定缺少 clasp fem-dev 的 Google 授權。');
  }
  return bundle;
}

export function exportBundle({ home = homedir(), local = join(root, '.personal-dev') } = {}) {
  const rc = join(home, '.clasprc.json');
  const ownerPath = join(local, 'owner.json');
  if (!existsSync(rc) || !existsSync(ownerPath)) throw new Error('請在已完成個人專案設定並登入 clasp fem-dev 的原 Codespace 執行。');
  const stored = JSON.parse(readFileSync(rc, 'utf8')).tokens?.[user];
  const { owner, scriptId, sheetId } = JSON.parse(readFileSync(ownerPath, 'utf8'));
  const { type, client_id, client_secret, refresh_token } = stored || {};
  return check({ owner, scriptId, sheetId, token: { type, client_id, client_secret, refresh_token } });
}

export function restoreBundle(raw, { home = homedir(), local = join(root, '.personal-dev') } = {}) {
  let bundle;
  try { bundle = JSON.parse(raw || ''); } catch { throw new Error('部署 Secret 不是有效的 JSON，請重新匯出。'); }
  const { owner, scriptId, sheetId, token } = check(bundle);
  mkdirSync(local, { recursive: true, mode: 0o700 });
  const rc = join(home, '.clasprc.json');
  writeFileSync(rc, JSON.stringify({ tokens: { [user]: token } }), { mode: 0o600 });
  chmodSync(rc, 0o600);
  writeFileSync(join(local, 'owner.json'), JSON.stringify({ owner, scriptId, sheetId }));
  writeFileSync(join(local, '.clasp.json'), JSON.stringify({ scriptId, parentId: sheetId, rootDir: 'source' }));
  return { owner, scriptId, sheetId };
}

function main(argv) {
  const { target, args: [mode] } = targetFrom(argv);
  const local = join(root, target.dir);
  if (mode === 'export') {
    const bundle = exportBundle({ local });
    const file = join(local, 'github-secret.txt');
    writeFileSync(file, JSON.stringify(bundle) + '\n', { mode: 0o600 });
    console.log('已寫入 ' + target.dir + '/github-secret.txt（Git 已忽略）。');
    console.log('請開啟該檔，複製整行內容，存成 GitHub 儲存庫的 Actions Secret「' + target.secret + '」，完成後刪除該檔。');
    return;
  }
  if (mode === 'restore') {
    const { owner, scriptId, sheetId } = restoreBundle(process.env[target.secret], { local });
    if (process.env.GITHUB_ACTIONS === 'true') {
      for (const value of [owner, scriptId, sheetId]) console.log('::add-mask::' + value);
      appendFileSync(process.env.GITHUB_ENV, 'FEM_OWNER=' + owner + '\n');
    }
    console.log('已還原 clasp fem-dev 授權及' + target.label + '綁定。');
    return;
  }
  throw new Error('用法：node scripts/ci-credentials.mjs export|restore [--prod]');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { main(process.argv.slice(2)); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
