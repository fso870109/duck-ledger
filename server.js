'use strict';
/* 小鴨家庭記帳本：Node 版伺服器（本機開發／測試用；正式環境是 Cloudflare Worker，見 worker/）
   邏輯全在 lib/core.js（與 Worker 共用）；這裡只負責 HTTP、靜態檔、WebSocket（ws）與記憶體儲存。 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const { createMailer } = require('./lib/mailer');
const { memoryStore } = require('./lib/memstore');
const { createCore, cleanEntry, makeCodes } = require('./lib/core');

const PORT = Number(process.env.PORT || 10000);
const PUBLIC = path.join(__dirname, 'public');
let SECRET = process.env.SYNC_SECRET || '';
if (!SECRET) { SECRET = crypto.randomBytes(32).toString('hex'); console.warn('[warn] SYNC_SECRET 未設定：使用暫時金鑰，重啟後裝置需重新加入'); }
const { cleanCode, newCode } = makeCodes(SECRET);

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
const ipOf = (req) => String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();

async function main(opts = {}) {
  const store = opts.store || memoryStore();
  console.log('[store]', store.kind);
  const hubs = new Map(); // rid -> Set<ws>
  const hub = {
    async notify(r, rev) { const set = hubs.get(r); if (!set) return; const msg = JSON.stringify({ type: 'rev', rev }); for (const ws of set) if (ws.readyState === 1) ws.send(msg); },
    async closeRoom(r) { for (const ws of hubs.get(r) || []) { try { ws.close(4002, 'deleted'); } catch (e) {} } hubs.delete(r); },
    async kick(r, did) { for (const ws of hubs.get(r) || []) if (ws.did === did) { try { ws.close(4001, 'revoked'); } catch (e) {} } },
  };
  const mailer = opts.mailer || createMailer(process.env);
  const core = createCore({ env: process.env, store, mailer, hub, secret: SECRET });
  const timers = [setTimeout(() => core.maintenance().catch(() => {}), 30e3), setInterval(() => core.maintenance().catch(() => {}), 6 * 3600e3)]; timers.forEach((t) => t.unref());
  console.log('[mail]', mailer.mode, process.env.PLANS_ENFORCED === '1' ? '[plans enforced]' : '[plans: all free]');

  function readRaw(req, max = 1.6e6) {
    return new Promise((resolve, reject) => {
      let n = 0; const chunks = [];
      req.on('data', (c) => { n += c.length; if (n > max) { reject(new Error('too_large')); req.destroy(); } else chunks.push(c); });
      req.on('end', () => resolve(Buffer.concat(chunks)));
      req.on('error', reject);
    });
  }
  async function serveApi(req, res, url) {
    let raw = null; if (req.method === 'POST') { try { raw = await readRaw(req); } catch (e) { res.writeHead(413, { 'content-type': 'application/json' }); return res.end('{"error":"too_large"}'); } }
    const request = new Request('http://x' + req.url, { method: req.method, headers: req.headers, body: raw && raw.length ? raw : undefined });
    const r = await core.api(request, url, { ip: ipOf(req) });
    const h = {}; r.headers.forEach((v, k) => { h[k] = v; });
    res.writeHead(r.status, h); res.end(Buffer.from(await r.arrayBuffer()));
  }

  function serveStatic(req, res, url) {
    let p = decodeURIComponent(url.pathname);
    const m = p.match(/^\/m\/([A-Za-z0-9-]{12,16})\.webmanifest$/);
    if (m) {
      const code = cleanCode(m[1]);
      const mf = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'manifest.webmanifest'), 'utf8'));
      mf.start_url = code ? '/?room=' + code : '/'; mf.id = mf.start_url;
      res.writeHead(200, { 'content-type': MIME['.webmanifest'], 'cache-control': 'no-store' });
      return res.end(JSON.stringify(mf));
    }
    if (p === '/') p = '/index.html';
    const f = path.normalize(path.join(PUBLIC, p));
    if (!f.startsWith(PUBLIC + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile() || path.basename(f) === '_headers') { res.writeHead(404); return res.end('not found'); }
    const ext = path.extname(f);
    const noCache = /sw\.js$|index\.html$|manifest/.test(f);
    res.writeHead(200, { 'content-type': MIME[ext] || 'application/octet-stream', 'cache-control': noCache ? 'no-cache' : 'public, max-age=86400', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'permissions-policy': 'microphone=(self), camera=(self)' });
    fs.createReadStream(f).pipe(res);
  }

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/healthz') { res.writeHead(200); return res.end('ok'); }
    if (url.pathname.startsWith('/api/')) return serveApi(req, res, url).catch((e) => { console.error(e); if (!res.headersSent) { res.writeHead(500, { 'content-type': 'application/json' }); res.end('{"error":"server"}'); } });
    return serveStatic(req, res, url);
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });
  server.on('upgrade', async (req, sock, head) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname !== '/ws') return sock.destroy();
    const a = await core.wsAuth(url, req.headers);
    if (!a) { sock.write('HTTP/1.1 401 Unauthorized\r\n\r\n'); return sock.destroy(); }
    wss.handleUpgrade(req, sock, head, (ws) => {
      ws.r = a.r; ws.did = a.did; ws.alive = true;
      if (!hubs.has(a.r)) hubs.set(a.r, new Set());
      hubs.get(a.r).add(ws);
      ws.on('pong', () => { ws.alive = true; });
      ws.on('message', () => {});
      ws.on('close', () => { const s = hubs.get(a.r); if (s) { s.delete(ws); if (!s.size) hubs.delete(a.r); } });
      ws.send(JSON.stringify({ type: 'hello' }));
    });
  });
  setInterval(() => { for (const set of hubs.values()) for (const ws of set) { if (!ws.alive) { ws.terminate(); continue; } ws.alive = false; try { ws.ping(); } catch (e) {} } }, 25e3).unref();

  await new Promise((r) => server.listen(PORT, '0.0.0.0', r));
  console.log('[duck-ledger] listening on', PORT);
  return { server, store, mailer, accounts: core.accounts };
}
module.exports = { main, cleanCode, newCode, cleanEntry };
if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
