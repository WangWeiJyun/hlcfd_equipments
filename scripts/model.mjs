import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const load = name => readFileSync(new URL('../apps-script/' + name, import.meta.url), 'utf8');
export const { FEM, FEMApp } = runInNewContext(load('Domain.js') + '\n' + load('Application.js') + '\n({ FEM, FEMApp: createFEMApp_() });');
export const demoAdmin = 'admin@example.invalid';
export const demoRoles = {
  ADMIN: demoAdmin,
  INSTRUCTOR: 'instructor@example.invalid',
  PROCUREMENT: 'procurement@example.invalid',
  UNIT: 'unit@example.invalid',
  VIEWER: 'viewer@example.invalid'
};

export function memoryEnvironment({ seed = false, admin = demoAdmin, environment = 'DEV', now = () => new Date().toISOString() } = {}) {
  let data = FEM.empty();
  data.Users.push({ email: admin, role: 'ADMIN', unitId: '', active: true });
  if (seed) FEM.seed(data, now(), randomUUID);
  const files = new Map();
  const runtime = {
    environment, now, id: randomUUID,
    lock: task => task(),
    read: () => structuredClone(data),
    write: (_before, after) => { data = structuredClone(after); },
    decode: base64 => Buffer.from(base64, 'base64'),
    encode: bytes => Buffer.from(bytes).toString('base64'),
    byteLength: content => Buffer.byteLength(content),
    hash: bytes => createHash('sha256').update(bytes).digest('hex'),
    create: (name, bytes) => {
      const id = randomUUID();
      files.set(id, { name, bytes: Buffer.from(bytes), trashed: false });
      return id;
    },
    bytes: id => {
      const file = files.get(id);
      FEM.ensure(file && !file.trashed, '估價單附件已移至垃圾桶或不存在。');
      return file.bytes;
    },
    trash: id => { files.get(id).trashed = true; },
    log: () => {}
  };
  const act = (action, input, identity = admin, reply) => FEMApp.dispatch(runtime, identity, action, input, reply);
  return { act, files, runtime };
}

export function demoPdf() {
  const stream = 'BT /F1 18 Tf 50 750 Td (Fictional Fire Equipment Quote) Tj ET\n';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + stream.length + ' >>\nstream\n' + stream + 'endstream'
  ];
  let content = '%PDF-1.4\n';
  const offsets = ['0000000000 65535 f '];
  for (const [index, object] of objects.entries()) {
    offsets.push(String(content.length).padStart(10, '0') + ' 00000 n ');
    content += (index + 1) + ' 0 obj\n' + object + '\nendobj\n';
  }
  const xref = content.length;
  content += 'xref\n0 ' + offsets.length + '\n' + offsets.join('\n') + '\ntrailer\n<< /Size ' + offsets.length + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
  return Buffer.from(content);
}

export function demoEnvironment(options) {
  const store = memoryEnvironment({ seed: true, ...options });
  const { act, runtime } = store;
  const date = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(runtime.now()));
  const year = Number(date.slice(0, 4));
  // 教官團設定建議配發量，西區分隊已填報現有數量；東區分隊尚未填報（配發後自動更新）。
  act('saveRecommendation', { unitId: 'unit-east', groupId: 'group-light', quantity: 12 }, demoRoles.INSTRUCTOR);
  act('saveRecommendation', { unitId: 'unit-west', groupId: 'group-light', quantity: 8 }, demoRoles.INSTRUCTOR);
  act('saveRecommendation', { unitId: 'unit-west', groupId: 'group-fan', quantity: 1 }, demoRoles.INSTRUCTOR);
  act('saveStocks', { entries: [{ unitId: 'unit-west', groupId: 'group-light', quantity: 5 }, { unitId: 'unit-west', groupId: 'group-fan', quantity: 1 }] });
  const plan = act('savePlan', { year, name: '模擬個人照明汰換案', budget: 30000 });
  const selected = act('selectItem', { planId: plan.id, version: plan.version, equipmentId: 'equipment-light-a', quantity: 10, unitPrice: 1800 });
  act('confirmPlan', { planId: selected.id, version: selected.version });
  const item = act('dashboard').items[0];
  act('allocate', { planItemId: item.id, unitId: 'unit-east', quantity: 4, date, operationId: runtime.id() });
  act('uploadQuote', { name: '模擬頭燈估價單.pdf', base64: demoPdf().toString('base64'), equipmentIds: ['equipment-light-a', 'equipment-light-b'], operationId: runtime.id() });
  return store;
}
