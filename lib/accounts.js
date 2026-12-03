'use strict';
/* 帳號／家庭（household）／方案／意見回饋／管理統計
   設計原則（沿用「龍運金殿」的作法並依本專案調整）：
   - 帳號是「選用」的：沒有帳號仍可單機或用房間代碼使用（匿名優先）；有帳號才多出雲端家庭管理、換手機登入找回、自動備份。
   - 刪除帳號＝分步驟、要再次輸入密碼確認（對應龍運金殿的 re-auth ＋確認勾選），全部伺服器端資料一併刪除。
   - 家庭＝既有的「房間」（同一份資料、同一個 rid），多了 owner／members。舊房間不動、可由持有裝置權杖者「認領」，不遷移資料。
   - 帳號管理者看不到帳本內容：管理介面只回傳計數與使用者主動送出的意見。 */
const crypto = require('crypto');
const { promisify } = require('util');
const { T } = require('./mailer');
const scrypt = promisify(crypto.scrypt);

const LEGAL_V = '2026-12-03-draft';
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const rnd = (n) => crypto.randomBytes(n).toString('base64url');
const SCRYPT = { N: 16384, r: 8, p: 1 };
const DAY = 86400e3;
const COMMON = new Set(['12345678', '123456789', '1234567890', 'password', 'password1', 'qwertyui', 'qwerty123', 'iloveyou', '11111111', '00000000', '88888888', '12341234', 'abcd1234', 'abc12345', 'a1234567', 'asdfghjk', 'zxcvbnm1', '1q2w3e4r', 'qazwsxedc', 'letmein1', 'welcome1', 'admin123', 'monkey123', 'dragon123', 'baseball', 'football', 'superman', 'sunshine', 'princess', '987654321', '147258369', '123123123', '5201314520', 'aaaaaaaa', 'a12345678', 'q1w2e3r4']);
const PLANS = {
  free: { id: 'free', name: '免費', price: 0, cloud: false, autoBackup: false, features: ['本機記帳（語音／打字）', '手動備份與匯出', '用房間代碼與家人同步（目前開放）'] },
  plus: { id: 'plus', name: 'Plus', price: null, cloud: true, autoBackup: true, features: ['帳號雲端家庭同步', '換手機登入就能找回', '自動備份到你的 Email', '最多 5 個家庭'] },
};

const normEmail = (e) => { e = String(e || '').trim().toLowerCase(); return e.length <= 254 && /^[^\s@<>()",;:\\]+@[^\s@<>()",;:\\]+\.[a-z0-9-]{2,}$/.test(e) ? e : null; };
const maskEmail = (e) => { const [u, d] = String(e).split('@'); return (u.slice(0, 1) || '*') + '***@' + d; };
const tEq = (a, b) => { a = Buffer.from(String(a)); b = Buffer.from(String(b)); return a.length === b.length && crypto.timingSafeEqual(a, b); };
const strn = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, n);

async function hashPw(pw) {
  const salt = crypto.randomBytes(16); const h = await scrypt(pw.normalize('NFKC'), salt, 32, { ...SCRYPT, maxmem: 64 << 20 });
  return ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString('base64'), h.toString('base64')].join('$');
}
async function checkPw(pw, stored) {
  const p = String(stored || '').split('$'); if (p[0] !== 'scrypt' || p.length !== 6) return false;
  const h = await scrypt(String(pw).normalize('NFKC'), Buffer.from(p[4], 'base64'), 32, { N: +p[1], r: +p[2], p: +p[3], maxmem: 64 << 20 });
  return tEq(h.toString('base64'), p[5]);
}
let DUMMY = null;
function pwProblem(pw, email) {
  if (typeof pw !== 'string' || pw.length < 8) return '密碼至少要 8 個字';
  if (pw.length > 128) return '密碼太長（最多 128 字）';
  if (COMMON.has(pw.toLowerCase())) return '這個密碼太常見了，請換一個';
  if (/^(.)\1+$/.test(pw)) return '密碼不能全是同一個字';
  if (email && pw.toLowerCase().includes(email.split('@')[0]) && email.split('@')[0].length >= 4) return '密碼不要包含你的 Email 帳號';
  return null;
}

function createAccounts(d) {
  const { store, mailer, hooks, cfg, secret } = d;
  const kv = store.kv;
  const J = (s) => { try { return JSON.parse(s); } catch (e) { return null; } };
  /* ----- 限流（記憶體；重啟後歸零，足以擋一般的暴力嘗試） ----- */
  const hits = new Map();
  const hit = (k, win) => { const n = Date.now(); let b = hits.get(k); if (!b || n - b.t > win) { b = { t: n, n: 0 }; hits.set(k, b); } b.n++; return b.n; };
  const peek = (k, win) => { const b = hits.get(k); return b && Date.now() - b.t <= win ? b.n : 0; };
  const over = (k, max, win) => hit(k, win) > max;           // 計一次並判斷
  const locked = (k, max, win) => peek(k, win) >= max;        // 只看不計
  const clear = (k) => hits.delete(k);
  setInterval(() => { const n = Date.now(); for (const [k, b] of hits) if (n - b.t > 7200e3) hits.delete(k); }, 600e3).unref();

  const ckey = crypto.createHash('sha256').update('duck-code-key:' + secret).digest();
  const encCode = (c) => { const iv = crypto.randomBytes(12); const ci = crypto.createCipheriv('aes-256-gcm', ckey, iv); const ct = Buffer.concat([ci.update(c, 'utf8'), ci.final()]); return Buffer.concat([iv, ci.getAuthTag(), ct]).toString('base64url'); };
  const decCode = (s) => { try { const b = Buffer.from(s, 'base64url'); const de = crypto.createDecipheriv('aes-256-gcm', ckey, b.subarray(0, 12)); de.setAuthTag(b.subarray(12, 28)); return Buffer.concat([de.update(b.subarray(28)), de.final()]).toString('utf8'); } catch (e) { return null; } };
  const chash = (id, kind, code) => crypto.createHmac('sha256', secret).update(`code:${kind}:${id}:${code}`).digest('hex');

  /* ----- 帳號存取 ----- */
  const getA = async (id) => (id ? J(await kv.get('a:' + id)) : null);
  const putA = (a) => kv.set('a:' + a.id, JSON.stringify(a));
  const idByEmail = (e) => kv.get('ae:' + sha(e));
  const locks = new Map();
  const withA = (id, fn) => { const prev = locks.get(id) || Promise.resolve(); const p = prev.catch(() => {}).then(fn); locks.set(id, p); p.finally(() => { if (locks.get(id) === p) locks.delete(id); }); return p; };

  function ent(a) {
    const plan = a.plan === 'plus' && (!a.planUntil || a.planUntil > Date.now()) ? 'plus' : 'free'; const p = PLANS[plan]; const on = cfg.plansEnforced;
    return { plan, enforced: on, cloudSync: !on || p.cloud, autoBackup: !on || p.autoBackup, maxHouseholds: on ? (p.cloud ? 5 : 0) : 5 };
  }
  const pub = (a) => ({ email: a.email, name: a.name || '', verified: !!a.verified, plan: ent(a).plan, ent: ent(a), backupEmail: !!a.backupEmail, created: a.created, legal: a.consent && a.consent.v });

  /* ----- 驗證碼 ----- */
  async function putCode(id, kind) {
    const code = String(crypto.randomInt(0, 1e6)).padStart(6, '0');
    await kv.set(`c:${kind}:${id}`, JSON.stringify({ h: chash(id, kind, code), exp: Date.now() + 15 * 60e3, t: 0 }), 900);
    return code;
  }
  async function useCode(id, kind, code) {
    const c = J(await kv.get(`c:${kind}:${id}`)); if (!c) return false;
    if (Date.now() > c.exp || c.t >= 5) { await kv.del(`c:${kind}:${id}`); return false; }
    if (!tEq(chash(id, kind, String(code || '').replace(/\D/g, '')), c.h)) { c.t++; await kv.set(`c:${kind}:${id}`, JSON.stringify(c), 900); return false; }
    await kv.del(`c:${kind}:${id}`); return true;
  }

  /* ----- 登入狀態（隨機權杖，伺服器只存雜湊） ----- */
  async function newSession(a, label) {
    const token = 'ds_' + rnd(32); const h = sha(token); const n = Date.now();
    await kv.set('s:' + h, JSON.stringify({ a: a.id, exp: n + 60 * DAY, created: n, label: strn(label, 30) }), 60 * 86400);
    await kv.sadd('as:' + a.id, h);
    const all = await kv.smembers('as:' + a.id); const live = [];
    for (const x of all) { const s = J(await kv.get('s:' + x)); if (!s || s.exp < n) await kv.srem('as:' + a.id, x); else live.push({ x, c: s.created }); }
    live.sort((p, q) => p.c - q.c); while (live.length > 10) { const o = live.shift(); await kv.del('s:' + o.x); await kv.srem('as:' + a.id, o.x); }
    return token;
  }
  async function dropSessions(id, keep) { for (const x of await kv.smembers('as:' + id)) { if (x === keep) continue; await kv.del('s:' + x); await kv.srem('as:' + id, x); } }
  async function auth(req) {
    const t = (req.headers.authorization || '').replace(/^Bearer\s+/i, ''); if (!/^ds_[A-Za-z0-9_-]{40,50}$/.test(t)) return null;
    const h = sha(t); const s = J(await kv.get('s:' + h)); if (!s || s.exp < Date.now()) return null;
    const a = await getA(s.a); if (!a) return null;
    if (s.exp - Date.now() < 30 * DAY) { s.exp = Date.now() + 60 * DAY; await kv.set('s:' + h, JSON.stringify(s), 60 * 86400); }
    return { a, h };
  }

  /* ----- 家庭（房間）輔助 ----- */
  const R = d.rid, isOwner = (m, id) => m && m.owner === id, isMember = (m, id) => m && m.members && m.members[id];
  async function hhInfo(a) {
    const out = [];
    for (const r of a.hh || []) { const m = await store.meta(r); if (!m || !isMember(m, a.id)) continue; out.push({ rid: r, name: m.name || '我的家庭', role: isOwner(m, a.id) ? 'owner' : 'member', devices: Object.keys(m.devices).length, members: Object.keys(m.members || {}).length, inviteOpen: m.inviteOpen !== false }); }
    return out;
  }
  const addHH = (id, r) => withA(id, async () => { const a = await getA(id); if (a && !(a.hh || []).includes(r)) { a.hh = (a.hh || []).concat(r); await putA(a); } });
  const delHH = (id, r) => withA(id, async () => { const a = await getA(id); if (a) { a.hh = (a.hh || []).filter((x) => x !== r); await putA(a); } });
  async function destroyRoom(r) {
    const m = await store.meta(r);
    hooks.closeRoom(r);
    await store.deleteRoom(r); await kv.set('dead:' + r, String(Date.now()));
    if (m && m.members) for (const id of Object.keys(m.members)) await delHH(id, r);
  }
  async function dropMember(r, accId) {
    const m = await store.meta(r); if (!m) return;
    if (m.members) delete m.members[accId];
    m.banned = Object.assign(m.banned || {}, { [accId]: Date.now() });
    for (const [did, dv] of Object.entries(m.devices)) if (dv.acct === accId) { delete m.devices[did]; m.revoked[did] = Date.now(); hooks.kick(r, did); }
    await store.saveMeta(r, m); await delHH(accId, r);
  }

  const bad = (status, error, extra) => ({ status, body: Object.assign({ error }, extra || {}) });
  const ok = (b) => ({ status: 200, body: Object.assign({ ok: true }, b || {}) });

  /* ===================== 路由 ===================== */
  const H = {};
  H['/api/auth/register'] = async (b, req, ip) => {
    if (over('reg:' + ip, 10, 3600e3)) return bad(429, 'too_many');
    if (!mailer.ready) return bad(503, 'mail_off');
    const email = normEmail(b.email); if (!email) return bad(400, 'bad_email');
    const pr = pwProblem(b.password, email); if (pr) return bad(400, 'weak_password', { hint: pr });
    if (b.consent !== true) return bad(400, 'need_consent');
    if (over('regm:' + email, 5, 3600e3)) return bad(429, 'too_many');
    const hash = await hashPw(b.password); const name = strn(b.name, 20);
    const exId = await idByEmail(email);
    if (exId) {
      const ex = await getA(exId);
      if (ex && ex.verified) { await mailer.send({ to: email, ...T.already() }); return ok({ need: 'verify' }); }
      if (ex) { await withA(ex.id, async () => { const a = await getA(ex.id); a.hash = hash; a.name = name; a.consent = { v: LEGAL_V, at: Date.now() }; await putA(a); }); await mailer.send({ to: email, ...T.verify(await putCode(ex.id, 'verify')) }); return ok({ need: 'verify' }); }
    }
    const id = 'u' + rnd(10).replace(/[-_]/g, 'x');
    const a = { id, email, name, hash, verified: false, created: Date.now(), plan: 'free', hh: [], consent: { v: LEGAL_V, at: Date.now() } };
    await putA(a); await kv.set('ae:' + sha(email), id); await kv.sadd('accts', id);
    const sent = await mailer.send({ to: email, ...T.verify(await putCode(id, 'verify')) });
    if (!sent) return bad(502, 'mail_failed');
    return ok({ need: 'verify' });
  };
  H['/api/auth/resend'] = async (b, req, ip) => {
    const email = normEmail(b.email); if (!email) return bad(400, 'bad_email');
    if (over('rs:' + ip, 10, 3600e3) || over('rsm:' + email, 4, 3600e3)) return bad(429, 'too_many');
    const id = await idByEmail(email); const a = await getA(id);
    if (a && !a.verified) await mailer.send({ to: email, ...T.verify(await putCode(a.id, 'verify')) });
    return ok();
  };
  H['/api/auth/verify'] = async (b, req, ip) => {
    const email = normEmail(b.email); if (!email) return bad(400, 'bad_email');
    if (over('ver:' + email, 10, 900e3) || over('verip:' + ip, 30, 900e3)) return bad(429, 'locked');
    const a = await getA(await idByEmail(email));
    if (!a || !(await useCode(a.id, 'verify', b.code))) return bad(400, 'bad_code');
    await withA(a.id, async () => { const x = await getA(a.id); x.verified = true; await putA(x); a.verified = true; });
    return ok({ token: await newSession(a, b.deviceLabel), account: pub(a), households: await hhInfo(a) });
  };
  H['/api/auth/login'] = async (b, req, ip) => {
    const email = normEmail(b.email);
    if (locked('lgip:' + ip, 20, 900e3) || (email && locked('lgem:' + email, 8, 900e3))) return bad(429, 'locked');
    const a = email ? await getA(await idByEmail(email)) : null;
    if (!DUMMY) DUMMY = await hashPw('dummy-password-for-timing');
    const good = await checkPw(String(b.password || ''), a ? a.hash : DUMMY);
    if (!a || !good) { hit('lgip:' + ip, 900e3); if (email) hit('lgem:' + email, 900e3); return bad(401, 'bad_credentials'); }
    clear('lgem:' + email);
    if (!a.verified) { await mailer.send({ to: email, ...T.verify(await putCode(a.id, 'verify')) }); return bad(403, 'unverified'); }
    return ok({ token: await newSession(a, b.deviceLabel), account: pub(a), households: await hhInfo(a) });
  };
  H['/api/auth/reset-request'] = async (b, req, ip) => {
    const email = normEmail(b.email); if (!email) return bad(400, 'bad_email');
    if (!mailer.ready) return bad(503, 'mail_off');
    if (over('rq:' + ip, 10, 3600e3) || over('rqm:' + email, 3, 3600e3)) return bad(429, 'too_many');
    const a = await getA(await idByEmail(email));
    if (a) await mailer.send({ to: email, ...T.reset(await putCode(a.id, 'reset')) });
    return ok();
  };
  H['/api/auth/reset-confirm'] = async (b, req, ip) => {
    const email = normEmail(b.email); if (!email) return bad(400, 'bad_email');
    if (over('rc:' + email, 10, 900e3) || over('rcip:' + ip, 30, 900e3)) return bad(429, 'locked');
    const pr = pwProblem(b.password, email); if (pr) return bad(400, 'weak_password', { hint: pr });
    const a = await getA(await idByEmail(email));
    if (!a || !(await useCode(a.id, 'reset', b.code))) return bad(400, 'bad_code');
    const hash = await hashPw(b.password);
    await withA(a.id, async () => { const x = await getA(a.id); x.hash = hash; x.verified = true; await putA(x); });
    await dropSessions(a.id); clear('lgem:' + email);
    return ok();
  };

  /* ----- 需要登入 ----- */
  const S = {};
  S['/api/auth/me'] = async (b, s) => ok({ account: pub(s.a), households: await hhInfo(s.a) });
  S['/api/auth/logout'] = async (b, s) => { await kv.del('s:' + s.h); await kv.srem('as:' + s.a.id, s.h); return ok(); };
  S['/api/auth/logout-all'] = async (b, s) => { await dropSessions(s.a.id); return ok(); };
  S['/api/auth/change-password'] = async (b, s, ip) => {
    if (over('cp:' + s.a.id, 10, 900e3)) return bad(429, 'locked');
    if (!(await checkPw(b.old, s.a.hash))) return bad(403, 'bad_password');
    const pr = pwProblem(b.password, s.a.email); if (pr) return bad(400, 'weak_password', { hint: pr });
    const hash = await hashPw(b.password);
    await withA(s.a.id, async () => { const x = await getA(s.a.id); x.hash = hash; await putA(x); });
    await dropSessions(s.a.id, s.h); return ok();
  };
  S['/api/auth/settings'] = async (b, s) => {
    await withA(s.a.id, async () => { const x = await getA(s.a.id); if (typeof b.backupEmail === 'boolean') x.backupEmail = b.backupEmail; if (b.name !== undefined) x.name = strn(b.name, 20); await putA(x); s.a = x; });
    return ok({ account: pub(s.a) });
  };
  /* 刪除帳號與資料：要再輸入一次密碼＋明確確認字樣（對應龍運金殿的 re-auth ＋勾選確認） */
  S['/api/auth/delete'] = async (b, s) => {
    if (over('del:' + s.a.id, 5, 900e3)) return bad(429, 'locked');
    if (b.confirm !== 'DELETE') return bad(400, 'need_confirm');
    if (!(await checkPw(b.password, s.a.hash))) return bad(403, 'bad_password');
    const a = s.a;
    for (const r of a.hh || []) { const m = await store.meta(r); if (!m) continue; if (isOwner(m, a.id)) await destroyRoom(r); else await dropMember(r, a.id); }
    await dropSessions(a.id);
    for (const k of ['verify', 'reset']) await kv.del(`c:${k}:${a.id}`);
    for (const id of await kv.smembers('fbs')) { const f = J(await kv.get('f:' + id)); if (f && f.acct === a.id) { await kv.del('f:' + id); await kv.srem('fbs', id); } }
    await kv.del('a:' + a.id); await kv.del('ae:' + sha(a.email)); await kv.srem('accts', a.id); await kv.del('as:' + a.id);
    mailer.send({ to: a.email, ...T.deleted() }).catch(() => {});
    return ok();
  };

  /* ----- 家庭 ----- */
  const needHH = async (b, s, owner) => {
    const r = /^[0-9a-f]{32}$/.test(String(b.rid || '')) ? b.rid : null; if (!r) return { err: bad(400, 'bad_rid') };
    const m = await store.meta(r);
    // 不存在與「不是成員」一律回 404，避免被拿來探測別人的家庭
    if (!m || !isMember(m, s.a.id)) return { err: bad(404, 'not_found') };
    if (owner && !isOwner(m, s.a.id)) return { err: bad(403, 'owner_only') };
    return { r, m };
  };
  S['/api/hh/list'] = async (b, s) => ok({ households: await hhInfo(s.a) });
  S['/api/hh/create'] = async (b, s, ip) => {
    const e = ent(s.a); if (!e.cloudSync) return bad(402, 'plus_required');
    if (!s.a.verified) return bad(403, 'unverified');
    if ((s.a.hh || []).length >= e.maxHouseholds) return bad(403, 'too_many_households');
    if (d.limited('create:' + ip, Number(process.env.CREATE_LIMIT || 6), 3600e3)) return bad(429, 'too_many');
    if ((await store.count()) >= d.MAX_ROOMS) return bad(503, 'full');
    const code = d.newCode(); const r = R(code); const did = crypto.randomBytes(9).toString('base64url');
    await store.ensure(r, Date.now()); const m = await store.meta(r);
    Object.assign(m, { owner: s.a.id, name: strn(b.name, 20) || '我的家庭', members: { [s.a.id]: { role: 'owner', at: Date.now() } }, inviteOpen: true, code: encCode(code) });
    m.devices[did] = { name: strn(b.deviceName, 20) || '建立者', joined: Date.now(), last: Date.now(), acct: s.a.id };
    await store.saveMeta(r, m); await addHH(s.a.id, r);
    return ok({ code, rid: r, did, token: d.tokenFor(r, did), name: m.name });
  };
  /* 認領舊房間：必須同時持有這個房間的有效裝置權杖與房間代碼；已被別人認領的不能再認領 */
  S['/api/hh/claim'] = async (b, s) => {
    const e = ent(s.a); if (!e.cloudSync) return bad(402, 'plus_required');
    if (!s.a.verified) return bad(403, 'unverified');
    if (over('claim:' + s.a.id, 10, 3600e3)) return bad(429, 'too_many');
    const code = d.cleanCode(b.code); const r = code ? R(code) : null;
    if (!r || r !== b.rid || !d.okToken(r, String(b.did || ''), b.token)) return bad(403, 'forbidden');
    if (await kv.get('dead:' + r)) return bad(410, 'deleted');
    const m = await store.meta(r); if (!m || m.revoked[b.did]) return bad(403, 'forbidden');
    if (m.owner && m.owner !== s.a.id) return bad(409, 'already_owned');
    if ((s.a.hh || []).length >= e.maxHouseholds && !(s.a.hh || []).includes(r)) return bad(403, 'too_many_households');
    if (!m.owner) { Object.assign(m, { owner: s.a.id, name: strn(b.name, 20) || '我的家庭', members: { [s.a.id]: { role: 'owner', at: Date.now() } }, inviteOpen: true, code: encCode(code) }); }
    if (m.devices[b.did]) m.devices[b.did].acct = s.a.id;
    await store.saveMeta(r, m); await addHH(s.a.id, r);
    return ok({ rid: r, name: m.name });
  };
  /* 用代碼加入已有主人的家庭後，把「這個帳號」登記成成員（換手機登入時才找得到） */
  S['/api/hh/attach'] = async (b, s) => {
    const r = String(b.rid || ''); if (!/^[0-9a-f]{32}$/.test(r) || !d.okToken(r, String(b.did || ''), b.token)) return bad(403, 'forbidden');
    const m = await store.meta(r); if (!m || m.revoked[b.did] || !m.owner) return bad(404, 'not_found');
    if (m.banned && m.banned[s.a.id]) return bad(403, 'removed');
    if (!isMember(m, s.a.id)) { if ((s.a.hh || []).length >= 20) return bad(403, 'too_many_households'); m.members[s.a.id] = { role: 'member', at: Date.now() }; }
    if (m.devices[b.did]) m.devices[b.did].acct = s.a.id;
    await store.saveMeta(r, m); await addHH(s.a.id, r);
    return ok({ rid: r, name: m.name });
  };
  /* 換手機：登入後替「這支手機」領一組該家庭的裝置權杖 */
  S['/api/hh/open'] = async (b, s) => {
    const h = await needHH(b, s, false); if (h.err) return h.err;
    const { r, m } = h; const code = decCode(m.code || ''); if (!code) return bad(500, 'no_code');
    let did = String(b.did || '');
    const known = did && d.okToken(r, did, b.token) && !m.revoked[did] && m.devices[did];
    if (!known) { if (Object.keys(m.devices).length >= d.MAX_DEVICES) return bad(403, 'room_full'); did = crypto.randomBytes(9).toString('base64url'); }
    m.devices[did] = { name: strn(b.deviceName, 20) || (m.devices[did] && m.devices[did].name) || '裝置', joined: (m.devices[did] && m.devices[did].joined) || Date.now(), last: Date.now(), acct: s.a.id };
    await store.saveMeta(r, m);
    return ok({ code, rid: r, did, token: d.tokenFor(r, did), name: m.name });
  };
  S['/api/hh/members'] = async (b, s) => {
    const h = await needHH(b, s, false); if (h.err) return h.err; const { m } = h; const own = isOwner(m, s.a.id);
    const accounts = [];
    for (const [id, mm] of Object.entries(m.members || {})) { const a = await getA(id); accounts.push({ id: own ? id : undefined, role: mm.role, you: id === s.a.id, name: (a && a.name) || '成員', email: own && a ? maskEmail(a.email) : undefined, at: mm.at }); }
    return ok({ name: m.name, owner: own, inviteOpen: m.inviteOpen !== false, accounts, devices: Object.entries(m.devices).map(([id, dv]) => ({ id: own ? id : undefined, name: dv.name, last: dv.last, linked: !!dv.acct })) });
  };
  S['/api/hh/rename'] = async (b, s) => { const h = await needHH(b, s, true); if (h.err) return h.err; h.m.name = strn(b.name, 20) || h.m.name; await store.saveMeta(h.r, h.m); return ok({ name: h.m.name }); };
  S['/api/hh/invite'] = async (b, s) => { const h = await needHH(b, s, true); if (h.err) return h.err; h.m.inviteOpen = !!b.open; await store.saveMeta(h.r, h.m); return ok({ inviteOpen: h.m.inviteOpen }); };
  S['/api/hh/remove-member'] = async (b, s) => {
    const h = await needHH(b, s, true); if (h.err) return h.err; const { r, m } = h;
    if (b.account) { const id = String(b.account); if (id === s.a.id || !m.members[id]) return bad(400, 'bad_target'); await dropMember(r, id); }
    else if (b.device) { const did = String(b.device); const dv = m.devices[did]; if (!dv || dv.acct === s.a.id) return bad(400, 'bad_target'); delete m.devices[did]; m.revoked[did] = Date.now(); await store.saveMeta(r, m); hooks.kick(r, did); }
    else return bad(400, 'bad_target');
    return ok({ inviteOpen: (await store.meta(r)).inviteOpen !== false });
  };
  S['/api/hh/leave'] = async (b, s) => { const h = await needHH(b, s, false); if (h.err) return h.err; if (isOwner(h.m, s.a.id)) return bad(400, 'owner_cannot_leave'); await dropMember(h.r, s.a.id); return ok(); };
  S['/api/hh/delete'] = async (b, s) => {
    const h = await needHH(b, s, true); if (h.err) return h.err;
    if (over('hdel:' + s.a.id, 5, 900e3)) return bad(429, 'locked');
    if (b.confirm !== 'DELETE') return bad(400, 'need_confirm');
    if (!(await checkPw(b.password, s.a.hash))) return bad(403, 'bad_password');
    await destroyRoom(h.r); return ok();
  };

  /* ----- 意見回饋（免登入也可） ----- */
  H['/api/feedback'] = async (b, req, ip) => {
    if (over('fb:' + ip, 5, 3600e3)) return bad(429, 'too_many');
    const message = strn(b.message, 1500); if (message.length < 3) return bad(400, 'too_short');
    const sess = await auth(req).catch(() => null);
    const kind = ['問題回報', '功能建議', '帳號問題', '其他'].includes(b.kind) ? b.kind : '其他';
    let contact = strn(b.contact, 120); if (b.useAccountEmail && sess) contact = sess.a.email;
    if (contact && !normEmail(contact)) contact = strn(contact, 60);
    const f = { id: 'f' + rnd(8).replace(/[-_]/g, 'x'), at: Date.now(), kind, message, contact, ver: strn(b.ver, 12), acct: sess ? sess.a.id : null, plan: sess ? ent(sess.a).plan : null };
    await kv.set('f:' + f.id, JSON.stringify(f)); await kv.sadd('fbs', f.id);
    const all = await kv.smembers('fbs'); if (all.length > 2000) { const rows = []; for (const x of all) { const y = J(await kv.get('f:' + x)); rows.push({ x, at: y ? y.at : 0 }); } rows.sort((p, q) => p.at - q.at); for (const o of rows.slice(0, rows.length - 2000)) { await kv.del('f:' + o.x); await kv.srem('fbs', o.x); } }
    if (cfg.feedbackTo) mailer.send({ to: cfg.feedbackTo, ...T.feedback(f) }).catch(() => {});
    return ok({ id: f.id });
  };

  /* ----- 管理（只有計數與使用者主動送出的意見；沒有帳本內容） ----- */
  const adminOk = (req, ip) => {
    if (!cfg.adminToken || cfg.adminToken.length < 24) return false;
    if (locked('adm:' + ip, 10, 900e3)) return false;
    const t = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (!tEq(sha(t), sha(cfg.adminToken))) { hit('adm:' + ip, 900e3); return false; }
    return true;
  };
  const A = {};
  A['/api/admin/stats'] = async () => {
    const ids = await kv.smembers('accts'); const n = Date.now(); const st = { total: ids.length, verified: 0, unverified: 0, plus: 0, new7d: 0, backupOn: 0 };
    for (const id of ids.slice(0, 20000)) { const a = await getA(id); if (!a) continue; a.verified ? st.verified++ : st.unverified++; if (ent(a).plan === 'plus') st.plus++; if (n - a.created < 7 * DAY) st.new7d++; if (a.backupEmail) st.backupOn++; }
    let owned = 0, legacy = 0; const rooms = await store.roomIds();
    for (const r of rooms.slice(0, 20000)) { const m = await store.meta(r); if (!m) continue; m.owner ? owned++ : legacy++; }
    const fids = await kv.smembers('fbs');
    return ok({ accounts: st, households: { total: rooms.length, accountOwned: owned, legacyRooms: legacy }, feedback: { total: fids.length }, plansEnforced: cfg.plansEnforced, store: store.kind, mail: mailer.mode, durable: !!cfg.durable, at: n });
  };
  A['/api/admin/feedback'] = async (b) => {
    const rows = []; for (const id of await kv.smembers('fbs')) { const f = J(await kv.get('f:' + id)); if (f) rows.push({ id: f.id, at: f.at, kind: f.kind, message: f.message, contact: f.contact, ver: f.ver, hasAccount: !!f.acct, plan: f.plan }); }
    rows.sort((p, q) => q.at - p.at); return ok({ feedback: rows.slice(0, Math.min(200, Number(b.limit) || 50)) });
  };
  A['/api/admin/feedback-del'] = async (b) => { const id = strn(b.id, 20); await kv.del('f:' + id); await kv.srem('fbs', id); return ok(); };
  A['/api/admin/set-plan'] = async (b) => {
    const email = normEmail(b.email); const a = email ? await getA(await idByEmail(email)) : null; if (!a) return bad(404, 'not_found');
    if (!['free', 'plus'].includes(b.plan)) return bad(400, 'bad_plan');
    await withA(a.id, async () => { const x = await getA(a.id); x.plan = b.plan; x.planUntil = b.until ? Number(b.until) : undefined; await putA(x); });
    return ok({ plan: b.plan });
  };

  /* ----- 自動備份（Plus、使用者自己開啟）：家庭有人同步時順便檢查，距上次超過 7 天就寄一份 JSON 到帳號 Email ----- */
  async function maybeBackup(r) {
    try {
      const m = await store.meta(r); if (!m || !m.owner) return;
      if (Date.now() - (m.lastBackup || 0) < 7 * DAY) return;
      const a = await getA(m.owner); if (!a || !a.verified || !a.backupEmail || !ent(a).autoBackup || !mailer.ready) return;
      m.lastBackup = Date.now(); await store.saveMeta(r, m);
      const all = await store.since(r, 0); const strip = (e) => { const { r: _r, ...x } = e; return x; };
      const body = JSON.stringify({ app: 'duck-ledger', v: 1, at: new Date().toISOString(), name: '', entries: all.filter((e) => !/^[rkqbghs]_/.test(e.id)).map(strip), docs: all.filter((e) => /^[rkqbghs]_/.test(e.id)).map(strip) });
      if (body.length > 4e6) return;
      await mailer.send({ to: a.email, ...T.backup(m.name || '我的家庭'), attachments: [{ filename: 'duck-ledger-backup-' + new Date().toISOString().slice(0, 10) + '.json', content: Buffer.from(body).toString('base64') }] });
    } catch (e) { console.error('[backup]', e.message); }
  }

  /* 超過 7 天仍未驗證 Email 的帳號自動刪除（隱私權政策有寫） */
  async function purgeStale() {
    let n = 0;
    for (const id of await kv.smembers('accts')) {
      const a = await getA(id);
      if (!a) { await kv.srem('accts', id); continue; }
      if (!a.verified && Date.now() - a.created > 7 * DAY) { await kv.del('a:' + id); await kv.del('ae:' + sha(a.email)); await kv.srem('accts', id); await dropSessions(id); await kv.del('as:' + id); n++; }
    }
    return n;
  }

  async function handle(path, body, req, ip) {
    if (path === '/api/plans') return ok({ enforced: cfg.plansEnforced, plans: Object.values(PLANS), legal: LEGAL_V, contact: cfg.contactEmail, durable: !!cfg.durable });
    if (path.startsWith('/api/admin/')) { if (!A[path]) return bad(404, 'not_found'); if (!adminOk(req, ip)) return bad(404, 'not_found'); return A[path](body); }
    if (H[path]) return H[path](body, req, ip);
    if (S[path]) { const s = await auth(req); if (!s) return bad(401, 'unauthorized'); return S[path](body, s, ip); }
    return null;
  }
  return { handle, maybeBackup, purgeStale, LEGAL_V, PLANS, hashPw, checkPw, ent, getA, idByEmail };
}
module.exports = { createAccounts, LEGAL_V, PLANS, normEmail, pwProblem };
