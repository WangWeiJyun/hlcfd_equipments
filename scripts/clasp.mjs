import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const absolute = relative => fileURLToPath(new URL(relative, import.meta.url));
const binary = absolute('../node_modules/@google/clasp/build/src/index.js');
const project = absolute('../apps-script/.clasp.dev.json');
const result = spawnSync(process.execPath, [binary, '-P', project, ...process.argv.slice(2)], { stdio: 'inherit' });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
