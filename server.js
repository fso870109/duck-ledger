'use strict';
/* 小鴨家庭記帳本：房間同步伺服器（獨立於拍賣場助手／進銷存，資料各自分開）
   - 房間代碼（含檢查碼）= 邀請；QR / 連結 / 手動輸入三種加入方式
   - 裝置權杖由 HMAC 產生（無狀態），KV 資料遺失時裝置可自動復原房間
   - HTTP /api/sync（增量、最後寫入者勝）＋ WebSocket /ws 即時通知
   - 儲存：REDIS_URL（Render Key Value）；未設定則用記憶體（測試用）*/
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const { createMailer } = require('./lib/mailer');
const { createAccounts } = require('./lib/accounts');

const PORT = Number(process.env.PORT || 10000);
const PUBLIC = path.join(__dirname, 'public');
const MAX_DEVICES = Number(process.env.MAX_DEVICES || 8);
const MAX_ROOMS = Number(process.env.MAX_ROOMS || 300);
const MAX_ENTRIES = 50000;
let SECRET = process.env.SYNC_SECRET || '';
if (!SECRET) { SECRET = crypto.randomBytes(32).toString('hex'); console.warn('[warn] SYNC_SECRET 未設定：使用暫時金鑰，重啟後裝置需重新加入'); }

/* ---------- 代碼 / 權杖 ---------- */
const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'.replace(/[^A-Z2-9]/g, ''); // 31 字，無 0 O 1 I L
const hmac = (s, n) => crypto.createHmac('sha256', SECRET).update(s).digest().subarray(0, n);
function enc(buf, len) { let out = ''; for (let i = 0; out.length < len; i++) out += ALPHA[buf[i % buf.length] % ALPHA.length]; return out; }
function codeTag(body) { return enc(hmac('code:' + body, 8), 3); }
function newCode() { const b = crypto.randomBytes(9); let body = ''; for (const x of b) body += ALPHA[x % ALPHA.length]; return body + codeTag(body); }
function cleanCode(s) {
  s = String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return s.length === 12 && [...s].every((c) => ALPHA.includes(c)) && codeTag(s.slice(0, 9)) === s.slice(9) ? s : null;
}
const rid = (code) => crypto.createHash('sha256').update('duck-room:' + code).digest('hex').slice(0, 32);
const tokenFor = (r, did) => hmac('dev:' + r + ':' + did, 24).toString('base64url');
const okToken = (r, did, tok) => { try { const a = Buffer.from(tokenFor(r, did)), b = Buffer.from(String(tok || '')); return a.length === b.length && crypto.timingSafeEqual(a, b); } catch (e) { return false; } };

/* ---------- 儲存 ---------- */
function memoryStore() {
  const rooms = new Map();
  return {
    kind: 'memory',
    async ensure(r, created) { if (!rooms.has(r)) rooms.set(r, { meta: { created, rev: 0, devices: {}, revoked: {} }, e: new Map() }); },
    async has(r) { return rooms.has(r); },
    async meta(r) { const x = rooms.get(r); return x ? x.meta : null; },
    async saveMeta(r, m) { const x = rooms.get(r); if (x) x.meta = m; },
    async count() { return rooms.size; },
    async apply(r, changes) {
      const x = rooms.get(r); let acc = 0;
      for (const c of changes) {
        const cur = x.e.get(c.id);
        if (cur && cur.u >= c.u) continue;
        x.meta.rev += 1; x.e.set(c.id, { ...c, r: x.meta.rev }); acc++;
      }
      return { rev: x.meta.rev, accepted: acc, size: x.e.size };
    },
    async since(r, since) { const x = rooms.get(r); return [...x.e.values()].filter((e) => e.r > since); },
    async deleteRoom(r) { rooms.delete(r); },
    async roomIds() { return [...rooms.keys()]; },
    kv: memKV(),
  };
}
/* 帳號／意見回饋用的簡單鍵值（含到期時間與集合） */
function memKV() {
  const m = new Map(), sets = new Map();
  const live = (k) => { const x = m.get(k); if (!x) return null; if (x.exp && x.exp < Date.now()) { m.delete(k); return null; } return x; };
  return {
    async get(k) { const x = live(k); return x ? x.v : null; },
    async set(k, v, ttl) { m.set(k, { v: String(v), exp: ttl ? Date.now() + ttl * 1000 : 0 }); },
    async del(k) { m.delete(k); },
    async sadd(k, v) { if (!sets.has(k)) sets.set(k, new Set()); sets.get(k).add(v); },
    async srem(k, v) { const x = sets.get(k); if (x) { x.delete(v); if (!x.size) sets.delete(k); } },
    async smembers(k) { return [...(sets.get(k) || [])]; },
  };
}
async function redisStore(url) {
  const { createClient } = require('redis');
  const cli = createClient({ url });
  cli.on('error', (e) => console.error('[redis]', e.message));
  await cli.connect();
  const K = (r, k) => 'duck:' + r + ':' + k;
  return {
    kind: 'redis',
    async ensure(r, created) { await cli.hSetNX(K(r, 'meta'), 'created', String(created)); await cli.hSetNX(K(r, 'meta'), 'rev', '0'); await cli.sAdd('duck:rooms', r); },
    async has(r) { return (await cli.exists(K(r, 'meta'))) === 1; },
    async meta(r) {
      const h = await cli.hGetAll(K(r, 'meta'));
      if (!h || h.created === undefined) return null;
      const base = { created: Number(h.created), rev: Number(h.rev || 0), devices: JSON.parse(h.devices || '{}'), revoked: JSON.parse(h.revoked || '{}') };
      return Object.assign(base, h.x ? JSON.parse(h.x) : {});
    },
    async saveMeta(r, m) {
      const { created, rev, devices, revoked, ...extra } = m;
      await cli.hSet(K(r, 'meta'), { devices: JSON.stringify(devices), revoked: JSON.stringify(revoked), x: JSON.stringify(extra) });
    },
    async count() { return cli.sCard('duck:rooms'); },
    async apply(r, changes) {
      let acc = 0; let rev = Number(await cli.hGet(K(r, 'meta'), 'rev') || 0);
      const cur = changes.length ? await cli.hmGet(K(r, 'e'), changes.map((c) => c.id)) : [];
      for (let i = 0; i < changes.length; i++) {
        const c = changes[i]; const old = cur[i] ? JSON.parse(cur[i]) : null;
        if (old && old.u >= c.u) continue;
        rev = await cli.hIncrBy(K(r, 'meta'), 'rev', 1);
        await cli.hSet(K(r, 'e'), c.id, JSON.stringify({ ...c, r: rev })); acc++;
      }
      return { rev, accepted: acc, size: await cli.hLen(K(r, 'e')) };
    },
    async since(r, since) {
      const all = await cli.hGetAll(K(r, 'e')); const out = [];
      for (const v of Object.values(all)) { const e = JSON.parse(v); if (e.r > since) out.push(e); }
      return out;
    },
    async deleteRoom(r) { await cli.del([K(r, 'meta'), K(r, 'e')]); await cli.sRem('duck:rooms', r); },
    async roomIds() { return cli.sMembers('duck:rooms'); },
    kv: {
      async get(k) { return cli.get('duck:kv:' + k); },
      async set(k, v, ttl) { if (ttl) await cli.set('duck:kv:' + k, String(v), { EX: ttl }); else await cli.set('duck:kv:' + k, String(v)); },
      async del(k) { await cli.del('duck:kv:' + k); },
      async sadd(k, v) { await cli.sAdd('duck:kvs:' + k, v); },
      async srem(k, v) { await cli.sRem('duck:kvs:' + k, v); },
      async smembers(k) { return cli.sMembers('duck:kvs:' + k); },
    },
  };
}

/* ---------- 工具 ---------- */
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
const ipOf = (req) => String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
const buckets = new Map();
function limited(key, max, windowMs, consume = true) {
  const now = Date.now(); let b = buckets.get(key);
  if (!b || now - b.t > windowMs) { b = { t: now, n: 0 }; buckets.set(key, b); }
  if (consume) b.n++;
  return b.n > max;
}
setInterval(() => { const n = Date.now(); for (const [k, b] of buckets) if (n - b.t > 3600e3) buckets.delete(k); }, 600e3).unref();

function send(res, code, obj, extra) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...(extra || {}) });
  res.end(body);
}
function readBody(req, max = 1.5e6) {
  return new Promise((resolve, reject) => {
    let n = 0; const chunks = [];
    req.on('data', (c) => { n += c.length; if (n > max) { reject(new Error('too_large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch (e) { reject(new Error('bad_json')); } });
    req.on('error', reject);
  });
}
const str = (v, n) => String(v == null ? '' : v).slice(0, n);
const isDoc = (id) => /^[rkqbghs]_[A-Za-z0-9_-]{4,38}$/.test(id);
// 各種同步設定檔要多新的 App 才看得懂：r/k=v2、q=v3、b(預算)/g(儲蓄目標)/h(存入)/s(分帳·設定·發票)=v4
const DOC_MIN_V = { r: 2, k: 2, q: 3, b: 4, g: 4, h: 4, s: 4 };
function cleanEntry(c) {
  if (!c || typeof c !== 'object') return null;
  const id = str(c.id, 40);
  const u = Number(c.u); if (!Number.isFinite(u) || u <= 0) return null;
  if (isDoc(id)) { // 固定支出範本（r_）、「改過分類的詞」（k_）、常用品項設定（q_）：以 JSON 字串存放，同樣最後寫入者勝
    const d = { id, u: Math.floor(u) };
    if (c.x) { d.x = 1; d.j = ''; return d; }
    const j = typeof c.j === 'string' ? c.j : ''; if (!j || j.length > 900) return null;
    try { const o = JSON.parse(j); if (!o || typeof o !== 'object') return null; } catch (e) { return null; }
    d.j = j; return d;
  }
  if (!/^[A-Za-z0-9_-]{6,40}$/.test(id)) return null;
  const e = { id, u: Math.floor(u) };
  if (c.x) { e.x = 1; e.d = /^\d{4}-\d{2}-\d{2}$/.test(c.d || '') ? c.d : '2000-01-01'; e.t = '00:00'; e.c = '其他支出'; e.n = ''; e.a = 0; e.by = str(c.by, 20); return e; }
  const a = Number(c.a); if (!Number.isFinite(a) || a <= 0 || a >= 1e9) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(c.d || '')) return null;
  e.d = c.d; e.t = /^\d{2}:\d{2}$/.test(c.t || '') ? c.t : '00:00';
  e.c = str(c.c, 12) || '其他支出'; e.n = str(c.n, 40); e.a = Math.round(a * 100) / 100; e.by = str(c.by, 20);
  if (c.rt && /^[A-Za-z0-9_-]{4,40}$/.test(String(c.rt))) e.rt = String(c.rt);
  if (c.dd && /^\d{4}-\d{2}-\d{2}$/.test(String(c.dd))) e.dd = c.dd;
  return e;
}

/* ---------- 伺服器 ---------- */
async function main(opts = {}) {
  const store = process.env.REDIS_URL ? await redisStore(process.env.REDIS_URL) : memoryStore();
  console.log('[store]', store.kind);
  const hubs = new Map(); // rid -> Set<ws>
  const mailer = opts.mailer || createMailer();
  const accounts = createAccounts({
    store, mailer, secret: SECRET, rid, newCode, cleanCode, okToken, tokenFor, limited, MAX_ROOMS, MAX_DEVICES,
    cfg: { plansEnforced: process.env.PLANS_ENFORCED === '1', adminToken: process.env.ADMIN_TOKEN || '', feedbackTo: process.env.FEEDBACK_TO || '', contactEmail: process.env.CONTACT_EMAIL || '', durable: process.env.DURABLE_STORE === '1' && store.kind === 'redis' },
    hooks: {
      closeRoom: (r) => { for (const ws of hubs.get(r) || []) { try { ws.close(4002, 'deleted'); } catch (e) {} } hubs.delete(r); },
      kick: (r, did) => { for (const ws of hubs.get(r) || []) if (ws.did === did) { try { ws.close(4001, 'revoked'); } catch (e) {} } },
    },
  });
  setTimeout(() => accounts.purgeStale().catch(() => {}), 30e3).unref(); setInterval(() => accounts.purgeStale().catch(() => {}), 6 * 3600e3).unref();
  console.log('[mail]', mailer.mode, process.env.PLANS_ENFORCED === '1' ? '[plans enforced]' : '[plans: all free]');
  const notify = (r, rev, except) => {
    const set = hubs.get(r); if (!set) return;
    const msg = JSON.stringify({ type: 'rev', rev });
    for (const ws of set) if (ws !== except && ws.readyState === 1) ws.send(msg);
  };
  const lock = new Map();
  const serial = (r, fn) => { const prev = lock.get(r) || Promise.resolve(); const p = prev.catch(() => {}).then(fn); lock.set(r, p); p.finally(() => { if (lock.get(r) === p) lock.delete(r); }); return p; };

  async function authed(req, body) {
    const r = str(body.rid, 40), did = str(body.did, 40);
    const tok = (req.headers.authorization || '').replace(/^Bearer\s+/i, '') || body.token;
    if (!/^[0-9a-f]{32}$/.test(r) || !/^[A-Za-z0-9_-]{6,40}$/.test(did) || !okToken(r, did, tok)) return null;
    if (await store.kv.get('dead:' + r)) return { gone: true }; // 已被擁有者刪除的家庭：不可被舊裝置「復原」
    await store.ensure(r, Date.now()); // KV 遺失時，由持有有效權杖的裝置復原房間
    const meta = await store.meta(r);
    if (meta.revoked[did]) return null;
    return { r, did, meta };
  }
  async function touchDevice(a, name) {
    const d = a.meta.devices[a.did];
    if (!d || (name && d.name !== name) || Date.now() - d.last > 60e3) {
      a.meta.devices[a.did] = { name: str(name || (d && d.name) || '裝置', 20), joined: (d && d.joined) || Date.now(), last: Date.now() };
      await store.saveMeta(a.r, a.meta);
    }
  }

  async function api(req, res, url) {
    const ip = ipOf(req);
    if (req.method === 'GET' && url.pathname === '/api/ping') return send(res, 200, { ok: true, store: store.kind, t: Date.now() });
    if (req.method === 'GET' && url.pathname === '/api/plans') { const r = await accounts.handle('/api/plans', {}, req, ip); return send(res, r.status, r.body); }
    if (req.method === 'GET' && url.pathname === '/api/_outbox' && process.env.TEST_OUTBOX === '1' && mailer.mode === 'memory') return send(res, 200, { outbox: mailer.outbox });
    if (req.method !== 'POST') return send(res, 404, { error: 'not_found' });
    let body; try { body = await readBody(req); } catch (e) { return send(res, e.message === 'too_large' ? 413 : 400, { error: e.message }); }

    if (!/^\/api\/(room|sync)/.test(url.pathname)) {
      const r = await accounts.handle(url.pathname, body, req, ip);
      if (r) return send(res, r.status, r.body);
    }
    if (url.pathname === '/api/room/create') {
      if (limited('create:' + ip, Number(process.env.CREATE_LIMIT || 6), 3600e3)) return send(res, 429, { error: 'too_many' });
      if ((await store.count()) >= MAX_ROOMS) return send(res, 503, { error: 'full' });
      const code = newCode(); const r = rid(code); const did = crypto.randomBytes(9).toString('base64url');
      await store.ensure(r, Date.now());
      const meta = await store.meta(r); meta.devices[did] = { name: str(body.deviceName || '建立者', 20), joined: Date.now(), last: Date.now() };
      await store.saveMeta(r, meta);
      return send(res, 200, { code, rid: r, did, token: tokenFor(r, did) });
    }
    if (url.pathname === '/api/room/join') {
      if (limited('joinfail:' + ip, 15, 15 * 60e3, false)) return send(res, 429, { error: 'locked' });
      const code = cleanCode(body.code);
      if (!code) { limited('joinfail:' + ip, 15, 15 * 60e3); return send(res, 400, { error: 'bad_code' }); }
      const r = rid(code);
      if (await store.kv.get('dead:' + r)) return send(res, 410, { error: 'deleted' });
      await store.ensure(r, Date.now());
      const meta = await store.meta(r);
      const known = body.did && okToken(r, str(body.did, 40), body.token) && !meta.revoked[body.did];
      if (!known && meta.owner && meta.inviteOpen === false) return send(res, 403, { error: 'invite_closed' });
      if (!known && Object.keys(meta.devices).length >= MAX_DEVICES) return send(res, 403, { error: 'room_full' });
      const did = known ? body.did : crypto.randomBytes(9).toString('base64url');
      meta.devices[did] = { name: str(body.deviceName || '裝置', 20), joined: (meta.devices[did] && meta.devices[did].joined) || Date.now(), last: Date.now() };
      await store.saveMeta(r, meta);
      return send(res, 200, { code, rid: r, did, token: tokenFor(r, did) });
    }
    const a = await authed(req, body);
    if (a && a.gone) return send(res, 410, { error: 'deleted' });
    if (!a) return send(res, 401, { error: 'unauthorized' });
    if (url.pathname === '/api/sync') {
      const since = Math.max(0, Number(body.since) || 0);
      const changes = (Array.isArray(body.changes) ? body.changes.slice(0, 3000) : []).map(cleanEntry).filter(Boolean);
      await touchDevice(a, body.deviceName);
      const out = await serial(a.r, async () => {
        let result = { rev: Number(a.meta.rev) || 0, accepted: 0, size: 0 };
        const fresh = await store.meta(a.r); result.rev = fresh.rev;
        const reset = since > fresh.rev;
        if (changes.length) {
          { const r2 = await store.apply(a.r, changes); result = { ...r2 }; if (result.size > MAX_ENTRIES) throw new Error('room_overflow'); }
        }
        const rev = (await store.meta(a.r)).rev;
        let list = reset ? await store.since(a.r, 0) : rev > since ? await store.since(a.r, since) : [];
        { const cv = Number(body.v) || 1; list = list.filter((e) => !isDoc(e.id) || cv >= (DOC_MIN_V[e.id[0]] || 2)); } // 舊版 App 看不懂範本／規則／設定檔，不下發
        return { rev, changes: list, reset, accepted: result.accepted };
      }).catch((e) => ({ error: e.message }));
      if (out.error) return send(res, 400, out);
      if (out.accepted) notify(a.r, out.rev);
      if (a.meta.owner) accounts.maybeBackup(a.r);
      return send(res, 200, out);
    }
    if (url.pathname === '/api/room/devices') {
      await touchDevice(a, body.deviceName);
      return send(res, 200, { me: a.did, devices: Object.entries(a.meta.devices).map(([id, d]) => ({ id, name: d.name, joined: d.joined, last: d.last })) });
    }
    if (url.pathname === '/api/room/remove-device') {
      const t = str(body.target, 40);
      if (a.meta.owner && (a.meta.devices[a.did] || {}).acct !== a.meta.owner) return send(res, 403, { error: 'owner_only' }); // 有主人的家庭：只有主人的帳號可以移除裝置
      if (t && t !== a.did) { delete a.meta.devices[t]; a.meta.revoked[t] = Date.now(); await store.saveMeta(a.r, a.meta); for (const ws of hubs.get(a.r) || []) if (ws.did === t) ws.close(4001, 'revoked'); }
      return send(res, 200, { ok: true });
    }
    if (url.pathname === '/api/room/leave') {
      delete a.meta.devices[a.did]; await store.saveMeta(a.r, a.meta); return send(res, 200, { ok: true });
    }
    return send(res, 404, { error: 'not_found' });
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
    if (!f.startsWith(PUBLIC + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404); return res.end('not found'); }
    const ext = path.extname(f);
    const noCache = /sw\.js$|index\.html$|manifest/.test(f);
    res.writeHead(200, { 'content-type': MIME[ext] || 'application/octet-stream', 'cache-control': noCache ? 'no-cache' : 'public, max-age=86400', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'permissions-policy': 'microphone=(self), camera=(self)' });
    fs.createReadStream(f).pipe(res);
  }

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/healthz') { res.writeHead(200); return res.end('ok'); }
    if (url.pathname.startsWith('/api/')) return api(req, res, url).catch((e) => { console.error(e); if (!res.headersSent) send(res, 500, { error: 'server' }); });
    return serveStatic(req, res, url);
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });
  server.on('upgrade', async (req, sock, head) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname !== '/ws') return sock.destroy();
    const a = await authed(req, { rid: url.searchParams.get('rid'), did: url.searchParams.get('did'), token: url.searchParams.get('token') }).catch(() => null);
    if (!a || a.gone) { sock.write('HTTP/1.1 401 Unauthorized\r\n\r\n'); return sock.destroy(); }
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
  return { server, store, mailer, accounts };
}
module.exports = { main, cleanCode, newCode, cleanEntry };
if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
