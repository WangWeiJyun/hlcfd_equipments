import { createServer } from 'node:http';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { FEMApp, demoEnvironment, demoRoles, memoryEnvironment } from './model.mjs';
import { qrScript } from './qr-library.mjs';

const read = file => readFileSync(new URL('../apps-script/' + file, import.meta.url), 'utf8');
const page = () => read('Index.html').replace('<head>', '<head><meta name="viewport" content="width=device-width, initial-scale=1">').replace('<?!= styles ?>', () => read('Styles.html')).replace('<?!= client ?>', () => qrScript() + read('MapData.html') + read('Client.html'));
const idle = 60 * 60 * 1000;

export function previewServer({ fresh = false } = {}) {
  const sessions = new Map();
  const cleanup = setInterval(() => {
    for (const [id, session] of sessions) if (Date.now() - session.access > idle) sessions.delete(id);
  }, idle);
  cleanup.unref();

  function respond(response, status, body, type = 'application/json; charset=utf-8', raw = false) {
    response.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    response.end(type.startsWith('application/json') && !raw ? JSON.stringify(body) : body);
  }

  const server = createServer(async (request, response) => {
    const path = new URL(request.url, 'http://localhost').pathname;
    const sessionId = /(?:^|;\s*)fem-demo=([0-9a-f-]{36})(?:;|$)/.exec(request.headers.cookie || '')?.[1];
    let session = sessions.get(sessionId);
    if (request.method === 'GET' && path === '/') {
      if (!session) {
        if (sessions.size >= 40) {
          respond(response, 503, { ok: false, error: '預覽使用中，請稍後重試。' });
          return;
        }
        const id = randomUUID();
        session = { store: fresh ? memoryEnvironment() : demoEnvironment(), access: Date.now() };
        sessions.set(id, session);
        const secure = request.socket.encrypted || request.headers['x-forwarded-proto'] === 'https';
        response.setHeader('Set-Cookie', 'fem-demo=' + id + '; Path=/; SameSite=Strict; HttpOnly' + (secure ? '; Secure' : ''));
      }
      session.access = Date.now();
      respond(response, 200, page(), 'text/html; charset=utf-8');
      return;
    }
    if (request.method !== 'POST' || path !== '/api') {
      respond(response, 404, { ok: false, error: '找不到頁面。' });
      return;
    }
    if (!session) {
      respond(response, 401, { ok: false, error: '預覽已逾時，請重新整理。' });
      return;
    }
    if (request.headers['content-type'] !== 'application/json') {
      respond(response, 415, { ok: false, error: '請求格式有誤。' });
      return;
    }
    session.access = Date.now();
    try {
      let size = 0;
      const chunks = [];
      for await (const chunk of request) {
        size += chunk.length;
        if (size > 21 * 1024 * 1024) {
          respond(response, 413, { ok: false, error: '預覽請求超過大小上限。' });
          return;
        }
        chunks.push(chunk);
      }
      const { name, input, role, known } = JSON.parse(Buffer.concat(chunks).toString());
      const identity = Object.prototype.hasOwnProperty.call(demoRoles, role) ? demoRoles[role] : demoRoles.ADMIN;
      const reply = {};
      const value = session.store.act(name, input, identity, reply);
      const digest = content => createHash('md5').update(content).digest('base64');
      if (!known || typeof known !== 'object') respond(response, 200, { ok: true, value, board: reply.board });
      else respond(response, 200, FEMApp.transport({ ok: true, value, board: reply.board }, name, known, digest), 'application/json; charset=utf-8', true);
    } catch (error) {
      if (error.name === 'BusinessError' || error instanceof SyntaxError) {
        respond(response, 400, { ok: false, error: error.message });
        return;
      }
      console.error(error);
      respond(response, 500, { ok: false, error: '預覽操作失敗。' });
    }
  });
  server.on('close', () => clearInterval(cleanup));
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const host = process.env.FEM_HOST || '127.0.0.1';
  const port = Number(process.env.FEM_PORT || 3000);
  previewServer({ fresh: process.env.FEM_EMPTY === '1' }).listen(port, host, () => {
    console.log('模擬資料預覽已啟動 http://' + host + ':' + port);
  });
}
