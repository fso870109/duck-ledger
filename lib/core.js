'use strict';
/* 小鴨家庭記帳本：與執行環境無關的核心（Node 版 server.js 與 Cloudflare Worker 共用）
   - 輸入是標準 Request、輸出是標準 Response；儲存（store）、即時推播（hub）、密碼雜湊（pw）由外面注入
   - 房間代碼（含檢查碼）= 邀請；裝置權杖由 HMAC 產生（無狀態）
   - HTTP /api/sync（增量、最後寫入者勝）＋ WebSocket 即時通知（由 hub 負責） */
const crypto = require('crypto');
const { createAccounts } = require('./accounts');

const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'.replace(/[^A-Z2-9]/g, ''); // 31 字，無 0 O 1 I L
const str = (v, n) => String(v == null ? '' : v).slice(0, n);
const isDoc = (id) => /^[rkqbghs]_[A-Za-z0-9_-]{4,38}$/.test(id);
// 各種同步設定檔要多新的 App 才看得懂：r/k=v2、q=v3、b(預算)/g(儲蓄目標)/h(存入)/s(分帳·設定·發票)=v4
const DOC_MIN_V = { r: 2, k: 2, q: 3, b: 4, g: 4, h: 4, s: 4 };

function makeCodes(SECRET) {
  const hmac = (s, n) => crypto.createHmac('sha256', SECRET).update(s).digest().subarray(0, n);
  function enc(buf, len) { let out = ''; for (let i = 0; out.length < len; i++) out += ALPHA[buf[i % buf.length] % ALPHA.length]; return out; }
  const codeTag = (body) => enc(hmac('code:' + body, 8), 3);
  function newCode() { const b = crypto.randomBytes(9); let body = ''; for (const x of b) body += ALPHA[x % ALPHA.length]; return body + codeTag(body); }
  function cleanCode(s) {
    s = String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    return s.length === 12 && [...s].every((c) => ALPHA.includes(c)) && codeTag(s.slice(0, 9)) === s.slice(9) ? s : null;
  }
  const rid = (code) => crypto.createHash('sha256').update('duck-room:' + code).digest('hex').slice(0, 32);
  const tokenFor = (r, did) => hmac('dev:' + r + ':' + did, 24).toString('base64url');
  const okToken = (r, did, tok) => { try { const a = Buffer.from(tokenFor(r, did)), b = Buffer.from(String(tok || '')); return a.length === b.length && crypto.timingSafeEqual(a, b); } catch (e) { return false; } };
  return { newCode, cleanCode, rid, tokenFor, okToken };
}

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

const json = (status, obj, extra) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...(extra || {}) } });

/* opts: { env, store, mailer, hub, pw?, secret } — hub: { notify(r, rev), closeRoom(r), kick(r, did) }（全部 async、錯誤自行吞掉） */
function createCore(opts) {
  const { env, store, mailer, hub } = opts;
  const SECRET = opts.secret;
  const codes = makeCodes(SECRET);
  const { newCode, cleanCode, rid, tokenFor, okToken } = codes;
  const MAX_DEVICES = Number(env.MAX_DEVICES || 8);
  const MAX_ROOMS = Number(env.MAX_ROOMS || 300);
  const MAX_ENTRIES = 50000;
  const QUIET = (p) => Promise.resolve(p).catch((e) => console.error('[bg]', e && e.message));

  const limited = async (key, max, windowMs, consume = true) => {
    const n = consume ? await store.rl.hit(key, windowMs) : await store.rl.peek(key, windowMs);
    return n > max;
  };
  const accounts = createAccounts({
    store, mailer, secret: SECRET, rid, newCode, cleanCode, okToken, tokenFor, limited, MAX_ROOMS, MAX_DEVICES, pw: opts.pw,
    cfg: { plansEnforced: env.PLANS_ENFORCED === '1', adminToken: env.ADMIN_TOKEN || '', feedbackTo: env.FEEDBACK_TO || '', contactEmail: env.CONTACT_EMAIL || '', durable: env.DURABLE_STORE === '1', createLimit: Number(env.CREATE_LIMIT || 6) },
    hooks: { closeRoom: (r) => QUIET(hub.closeRoom(r)), kick: (r, did) => QUIET(hub.kick(r, did)) },
  });

  const lock = new Map();
  const serial = (r, fn) => { const prev = lock.get(r) || Promise.resolve(); const p = prev.catch(() => {}).then(fn); lock.set(r, p); p.finally(() => { if (lock.get(r) === p) lock.delete(r); }); return p; };

  async function authed(headers, body) {
    const r = str(body.rid, 40), did = str(body.did, 40);
    const tok = String(headers.authorization || '').replace(/^Bearer\s+/i, '') || body.token;
    if (!/^[0-9a-f]{32}$/.test(r) || !/^[A-Za-z0-9_-]{6,40}$/.test(did) || !okToken(r, did, tok)) return null;
    if (await store.kv.get('dead:' + r)) return { gone: true }; // 已被擁有者刪除的家庭：不可被舊裝置「復原」
    let meta = await store.meta(r);
    if (!meta) { await store.ensure(r, Date.now()); meta = await store.meta(r); } // 儲存資料遺失時，由持有有效權杖的裝置復原房間
    if (meta.revoked[did]) return null;
    return { r, did, meta };
  }
  async function touchDevice(a, name) {
    const d = a.meta.devices[a.did];
    if (!d || (name && d.name !== name) || Date.now() - d.last > 300e3) { // 「最近連線」以 5 分鐘為單位更新（省資料庫寫入）
      a.meta.devices[a.did] = { name: str(name || (d && d.name) || '裝置', 20), joined: (d && d.joined) || Date.now(), last: Date.now() };
      await store.saveMeta(a.r, a.meta);
    }
  }

  async function readBody(request, max = 1.5e6) {
    const len = Number(request.headers.get('content-length') || 0); if (len > max) throw new Error('too_large');
    const text = await request.text(); if (text.length > max) throw new Error('too_large');
    try { return text ? JSON.parse(text) : {}; } catch (e) { throw new Error('bad_json'); }
  }

  /* ctx: { ip, waitUntil?(promise) } */
  async function api(request, url, ctx) {
    const ip = ctx.ip || '';
    const bg = (p) => { const q = QUIET(p); if (ctx.waitUntil) ctx.waitUntil(q); return q; };
    const headers = Object.fromEntries(request.headers); const rq = { headers };
    const method = request.method;
    if (method === 'GET' && url.pathname === '/api/ping') return json(200, { ok: true, store: store.kind, t: Date.now() });
    if (method === 'GET' && url.pathname === '/api/plans') { const r = await accounts.handle('/api/plans', {}, rq, ip); return json(r.status, r.body); }
    if (method === 'GET' && url.pathname === '/api/_outbox' && env.TEST_OUTBOX === '1' && mailer.mode === 'memory') return json(200, { outbox: mailer.outbox });
    if (method !== 'POST') return json(404, { error: 'not_found' });
    let body; try { body = await readBody(request); } catch (e) { return json(e.message === 'too_large' ? 413 : 400, { error: e.message }); }

    if (!/^\/api\/(room|sync)/.test(url.pathname)) {
      const r = await accounts.handle(url.pathname, body, rq, ip);
      if (r) return json(r.status, r.body);
    }
    if (url.pathname === '/api/room/create') {
      if (await limited('create:' + ip, Number(env.CREATE_LIMIT || 6), 3600e3)) return json(429, { error: 'too_many' });
      if ((await store.count()) >= MAX_ROOMS) return json(503, { error: 'full' });
      const code = newCode(); const r = rid(code); const did = crypto.randomBytes(9).toString('base64url');
      await store.ensure(r, Date.now());
      const meta = await store.meta(r); meta.devices[did] = { name: str(body.deviceName || '建立者', 20), joined: Date.now(), last: Date.now() };
      await store.saveMeta(r, meta);
      return json(200, { code, rid: r, did, token: tokenFor(r, did) });
    }
    if (url.pathname === '/api/room/join') {
      if (await limited('joinfail:' + ip, 15, 15 * 60e3, false)) return json(429, { error: 'locked' });
      const code = cleanCode(body.code);
      if (!code) { await limited('joinfail:' + ip, 15, 15 * 60e3); return json(400, { error: 'bad_code' }); }
      const r = rid(code);
      if (await store.kv.get('dead:' + r)) return json(410, { error: 'deleted' });
      await store.ensure(r, Date.now());
      const meta = await store.meta(r);
      const known = body.did && okToken(r, str(body.did, 40), body.token) && !meta.revoked[body.did];
      if (!known && meta.owner && meta.inviteOpen === false) return json(403, { error: 'invite_closed' });
      if (!known && Object.keys(meta.devices).length >= MAX_DEVICES) return json(403, { error: 'room_full' });
      const did = known ? body.did : crypto.randomBytes(9).toString('base64url');
      meta.devices[did] = { name: str(body.deviceName || '裝置', 20), joined: (meta.devices[did] && meta.devices[did].joined) || Date.now(), last: Date.now() };
      await store.saveMeta(r, meta);
      return json(200, { code, rid: r, did, token: tokenFor(r, did) });
    }
    const a = await authed(headers, body);
    if (a && a.gone) return json(410, { error: 'deleted' });
    if (!a) return json(401, { error: 'unauthorized' });
    if (url.pathname === '/api/sync') {
      const since = Math.max(0, Number(body.since) || 0);
      let changes = (Array.isArray(body.changes) ? body.changes.slice(0, 3000) : []).map(cleanEntry).filter(Boolean);
      { const best = new Map(); for (const c of changes) { const o = best.get(c.id); if (!o || c.u > o.u) best.set(c.id, c); } changes = [...best.values()]; } // 同一筆在同一批出現多次：只收最新的
      await touchDevice(a, body.deviceName);
      const out = await serial(a.r, async () => {
        let result = { rev: Number(a.meta.rev) || 0, accepted: 0, size: 0 };
        const fresh = await store.meta(a.r); result.rev = fresh.rev;
        const reset = since > fresh.rev;
        if (changes.length) {
          { const r2 = await store.apply(a.r, changes); result = { ...r2 }; if (result.size > MAX_ENTRIES) throw new Error('room_overflow'); }
        }
        const rev = changes.length ? result.rev : fresh.rev;
        let list = reset ? await store.since(a.r, 0) : rev > since ? await store.since(a.r, since) : [];
        { const cv = Number(body.v) || 1; list = list.filter((e) => !isDoc(e.id) || cv >= (DOC_MIN_V[e.id[0]] || 2)); } // 舊版 App 看不懂範本／規則／設定檔，不下發
        return { rev, changes: list, reset, accepted: result.accepted };
      }).catch((e) => ({ error: e.message }));
      if (out.error) return json(400, out);
      if (out.accepted) bg(hub.notify(a.r, out.rev));
      if (a.meta.owner) bg(accounts.maybeBackup(a.r));
      return json(200, out);
    }
    if (url.pathname === '/api/room/devices') {
      await touchDevice(a, body.deviceName);
      return json(200, { me: a.did, devices: Object.entries(a.meta.devices).map(([id, d]) => ({ id, name: d.name, joined: d.joined, last: d.last })) });
    }
    if (url.pathname === '/api/room/remove-device') {
      const t = str(body.target, 40);
      if (a.meta.owner && (a.meta.devices[a.did] || {}).acct !== a.meta.owner) return json(403, { error: 'owner_only' }); // 有主人的家庭：只有主人的帳號可以移除裝置
      if (t && t !== a.did) { delete a.meta.devices[t]; a.meta.revoked[t] = Date.now(); await store.saveMeta(a.r, a.meta); bg(hub.kick(a.r, t)); }
      return json(200, { ok: true });
    }
    if (url.pathname === '/api/room/leave') {
      delete a.meta.devices[a.did]; await store.saveMeta(a.r, a.meta); return json(200, { ok: true });
    }
    return json(404, { error: 'not_found' });
  }

  /* WebSocket 升級前的驗證：回傳 { r, did } 或 null */
  async function wsAuth(url, headers) {
    const a = await authed(headers || {}, { rid: url.searchParams.get('rid'), did: url.searchParams.get('did'), token: url.searchParams.get('token') }).catch(() => null);
    return !a || a.gone ? null : { r: a.r, did: a.did };
  }
  /* 每日清理（Worker 的 Cron；Node 版用 setInterval） */
  async function maintenance() { const n = await accounts.purgeStale(); if (store.sweep) await store.sweep(); return n; }

  return { api, wsAuth, maintenance, accounts, cleanCode, newCode, rid, codes, authed };
}
module.exports = { createCore, cleanEntry, makeCodes, json, str };
