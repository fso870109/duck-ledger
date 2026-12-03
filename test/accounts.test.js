const test = require('node:test');
const assert = require('node:assert');
process.env.PORT = '0'; process.env.SYNC_SECRET = 'test-secret'; process.env.CREATE_LIMIT = '1000';
process.env.MAIL_MODE = 'memory'; process.env.ADMIN_TOKEN = 'admin-token-for-tests-0123456789'; process.env.FEEDBACK_TO = 'frank@example.test';
delete process.env.PLANS_ENFORCED;
if (process.env.FAKE_REDIS) { process.env.REDIS_URL = 'redis://fake'; require.cache[require.resolve('redis')] = { id: 'redis', filename: require.resolve('redis'), loaded: true, exports: require('./fakeredis.js') }; } else delete process.env.REDIS_URL;
const { main } = require('../server.js');

let base, srv, mailer, store, accts;
const call = async (p, body, tok, ip) => { const h = { 'content-type': 'application/json', authorization: tok ? 'Bearer ' + tok : '' }; if (ip) h['x-forwarded-for'] = ip; const r = await fetch(base + p, { method: 'POST', headers: h, body: JSON.stringify(body || {}) }); return { status: r.status, body: await r.json().catch(() => ({})) }; };
const E = (id, a, u) => ({ id, d: '2026-12-03', t: '12:30', c: '餐飲美食', n: '午餐', a, by: 'x', u });
let ipn = 1; const freshIp = () => '10.9.' + (ipn >> 8) + '.' + (ipn++ & 255);
const lastCode = (to, kind) => { const m = [...mailer.outbox].reverse().find((x) => x.to === to && (!kind || x.subject.includes(kind))); assert.ok(m, '應有寄給 ' + to + ' 的信'); return m.text.match(/\b(\d{6})\b/)[1]; };
const PW = 'duck-Pass-2026';
async function signup(email, name, ip) {
  ip = ip || freshIp();
  let r = await call('/api/auth/register', { email, password: PW, name, consent: true }, null, ip); assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  r = await call('/api/auth/verify', { email, code: lastCode(email, '驗證碼') }, null, ip); assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  return { email, token: r.body.token, ip };
}

test.before(async () => { const x = await main(); srv = x.server; mailer = x.mailer; store = x.store; accts = x.accounts; base = 'http://127.0.0.1:' + srv.address().port; });
test.after(() => srv.close());

test('註冊→驗證碼→登入；弱密碼、沒同意條款、重複註冊（不洩漏帳號是否存在）', async () => {
  const ip = freshIp(); const email = 'a1@example.test';
  assert.strictEqual((await call('/api/auth/register', { email, password: '12345678', consent: true }, null, ip)).body.error, 'weak_password');
  assert.strictEqual((await call('/api/auth/register', { email, password: 'short' }, null, ip)).body.error, 'weak_password');
  assert.strictEqual((await call('/api/auth/register', { email, password: PW }, null, ip)).body.error, 'need_consent');
  assert.strictEqual((await call('/api/auth/register', { email: 'not-an-email', password: PW, consent: true }, null, ip)).body.error, 'bad_email');
  let r = await call('/api/auth/register', { email, password: PW, name: '小明', consent: true }, null, ip); assert.deepStrictEqual(r.body, { ok: true, need: 'verify' });
  // 未驗證不能登入（但要正確密碼才會知道「未驗證」）
  assert.strictEqual((await call('/api/auth/login', { email, password: 'wrong-pass-123' }, null, ip)).body.error, 'bad_credentials');
  assert.strictEqual((await call('/api/auth/login', { email, password: PW }, null, ip)).body.error, 'unverified');
  // 錯的驗證碼
  assert.strictEqual((await call('/api/auth/verify', { email, code: '000000' }, null, ip)).body.error, 'bad_code');
  const code = lastCode(email, '驗證碼');
  r = await call('/api/auth/verify', { email, code }, null, ip); assert.strictEqual(r.status, 200); assert.match(r.body.token, /^ds_/); assert.strictEqual(r.body.account.verified, true);
  assert.strictEqual((await call('/api/auth/verify', { email, code }, null, ip)).body.error, 'bad_code', '驗證碼只能用一次');
  // 已有帳號再註冊：回應與全新註冊完全相同，另寄「已註冊」通知
  const n = mailer.outbox.length;
  r = await call('/api/auth/register', { email, password: 'another-Pass-9', consent: true }, null, ip); assert.deepStrictEqual(r.body, { ok: true, need: 'verify' });
  assert.ok(mailer.outbox.length === n + 1 && mailer.outbox[n].subject.includes('已經註冊'));
  // 密碼沒被覆蓋
  const l = await call('/api/auth/login', { email, password: PW }, null, ip); assert.strictEqual(l.status, 200);
  const me = await call('/api/auth/me', {}, l.body.token); assert.strictEqual(me.body.account.email, email); assert.strictEqual(me.body.account.name, '小明');
  assert.ok(!JSON.stringify(me.body).includes('scrypt'), '不回傳密碼雜湊');
  assert.strictEqual((await call('/api/auth/me', {}, 'ds_' + 'x'.repeat(43))).status, 401);
  assert.strictEqual((await call('/api/auth/me', {})).status, 401);
  // 驗證碼 5 次錯誤就作廢
  const e2 = 'a2@example.test'; await call('/api/auth/register', { email: e2, password: PW, consent: true }, null, ip);
  const c2 = lastCode(e2); for (let i = 0; i < 5; i++) await call('/api/auth/verify', { email: e2, code: c2 === '111111' ? '222222' : '111111' }, null, ip);
  assert.strictEqual((await call('/api/auth/verify', { email: e2, code: c2 }, null, ip)).body.error, 'bad_code');
});

test('密碼在伺服器端只存 scrypt 雜湊；登入錯誤達上限會鎖定（連正確密碼也先鎖）', async () => {
  const u = await signup('b1@example.test', 'B');
  const a = await (async () => JSON.parse(await store.kv.get('a:' + (await store.kv.get('ae:' + require('crypto').createHash('sha256').update('b1@example.test').digest('hex'))))))();
  assert.match(a.hash, /^scrypt\$16384\$8\$1\$/); assert.ok(!JSON.stringify(a).includes(PW));
  for (let i = 0; i < 8; i++) assert.strictEqual((await call('/api/auth/login', { email: u.email, password: 'bad-pass-' + i }, null, freshIp())).status, 401);
  assert.strictEqual((await call('/api/auth/login', { email: u.email, password: PW }, null, freshIp())).status, 429, '換 IP 也鎖（以 Email 計）');
});

test('忘記密碼：不洩漏帳號是否存在；驗證碼重設後舊登入全失效、舊密碼不能用', async () => {
  const u = await signup('c1@example.test', 'C'); const ip = freshIp();
  const n = mailer.outbox.length;
  assert.deepStrictEqual((await call('/api/auth/reset-request', { email: 'nobody@example.test' }, null, ip)).body, { ok: true });
  assert.strictEqual(mailer.outbox.length, n, '不存在的帳號不寄信');
  assert.deepStrictEqual((await call('/api/auth/reset-request', { email: u.email }, null, ip)).body, { ok: true });
  const code = lastCode(u.email, '重設密碼');
  assert.strictEqual((await call('/api/auth/reset-confirm', { email: u.email, code: '123456', password: 'New-pass-2026x' }, null, ip)).body.error, 'bad_code');
  assert.strictEqual((await call('/api/auth/reset-confirm', { email: u.email, code, password: '12345678' }, null, ip)).body.error, 'weak_password');
  assert.strictEqual((await call('/api/auth/reset-confirm', { email: u.email, code, password: 'New-pass-2026x' }, null, ip)).status, 200);
  assert.strictEqual((await call('/api/auth/me', {}, u.token)).status, 401, '舊登入已失效');
  assert.strictEqual((await call('/api/auth/login', { email: u.email, password: PW }, null, ip)).status, 401);
  assert.strictEqual((await call('/api/auth/login', { email: u.email, password: 'New-pass-2026x' }, null, ip)).status, 200);
  assert.strictEqual((await call('/api/auth/reset-confirm', { email: u.email, code, password: 'Other-pass-2026' }, null, ip)).body.error, 'bad_code', '碼只能用一次');
  // 重設請求有頻率限制
  for (let i = 0; i < 3; i++) await call('/api/auth/reset-request', { email: u.email }, null, freshIp());
  assert.strictEqual((await call('/api/auth/reset-request', { email: u.email }, null, freshIp())).status, 429);
});

test('登出、全部登出、改密碼（其他裝置登出）', async () => {
  const u = await signup('d1@example.test', 'D'); const t2 = (await call('/api/auth/login', { email: u.email, password: PW }, null, u.ip)).body.token;
  assert.strictEqual((await call('/api/auth/logout', {}, t2)).status, 200); assert.strictEqual((await call('/api/auth/me', {}, t2)).status, 401);
  const t3 = (await call('/api/auth/login', { email: u.email, password: PW }, null, u.ip)).body.token;
  assert.strictEqual((await call('/api/auth/change-password', { old: 'nope-nope-1', password: 'Brand-new-2026' }, t3)).body.error, 'bad_password');
  assert.strictEqual((await call('/api/auth/change-password', { old: PW, password: 'Brand-new-2026' }, t3)).status, 200);
  assert.strictEqual((await call('/api/auth/me', {}, u.token)).status, 401); assert.strictEqual((await call('/api/auth/me', {}, t3)).status, 200);
  const t4 = (await call('/api/auth/login', { email: u.email, password: 'Brand-new-2026' }, null, u.ip)).body.token;
  await call('/api/auth/logout-all', {}, t4); assert.strictEqual((await call('/api/auth/me', {}, t3)).status, 401);
});

test('兩個帳號嚴格隔離：看不到、猜不到、動不了對方的家庭', async () => {
  const A = await signup('iso-a@example.test', 'A'); const B = await signup('iso-b@example.test', 'B');
  const ha = (await call('/api/hh/create', { name: 'A 的家', deviceName: 'A 手機' }, A.token, A.ip)).body; assert.ok(ha.rid && ha.token);
  const hb = (await call('/api/hh/create', { name: 'B 的家', deviceName: 'B 手機' }, B.token, B.ip)).body;
  await call('/api/sync', { rid: ha.rid, did: ha.did, since: 0, changes: [E('secretA1', 123, 1000)] }, ha.token);
  await call('/api/sync', { rid: hb.rid, did: hb.did, since: 0, changes: [E('secretB1', 456, 1000)] }, hb.token);
  // 清單只有自己的
  assert.deepStrictEqual((await call('/api/hh/list', {}, B.token)).body.households.map((h) => h.rid), [hb.rid]);
  assert.deepStrictEqual((await call('/api/auth/me', {}, A.token)).body.households.map((h) => h.rid), [ha.rid]);
  // B 對 A 的家庭做任何事：一律 404（與「不存在」無法區分）
  for (const [p, extra] of [['members'], ['open'], ['rename', { name: 'x' }], ['invite', { open: false }], ['remove-member', { account: 'x' }], ['leave'], ['delete', { confirm: 'DELETE', password: PW }]]) {
    const r = await call('/api/hh/' + p, { rid: ha.rid, ...(extra || {}) }, B.token, B.ip); assert.strictEqual(r.status, 404, p + ' → ' + r.status);
  }
  assert.strictEqual((await call('/api/hh/members', { rid: '0'.repeat(32) }, B.token)).status, 404, '不存在的也是 404');
  // B 的裝置權杖打 A 的房間 → 401；B 的帳號登入權杖當裝置權杖 → 401
  assert.strictEqual((await call('/api/sync', { rid: ha.rid, did: hb.did, since: 0, changes: [] }, hb.token)).status, 401);
  assert.strictEqual((await call('/api/sync', { rid: ha.rid, did: ha.did, since: 0, changes: [] }, B.token)).status, 401);
  assert.strictEqual((await call('/api/sync', { rid: ha.rid, did: ha.did, since: 0, changes: [] })).status, 401);
  // 用 B 的 session 偽造「認領」A 的家庭：沒代碼 → 403；A 的 rid 配 B 的代碼 → 403；已有主人 → 即使持有權杖＋代碼的別人也 409
  assert.strictEqual((await call('/api/hh/claim', { rid: ha.rid, did: hb.did, token: hb.token, code: hb.code }, B.token)).status, 403);
  assert.strictEqual((await call('/api/hh/claim', { rid: ha.rid, did: ha.did, token: ha.token }, B.token)).status, 403);
  assert.strictEqual((await call('/api/hh/claim', { rid: ha.rid, did: ha.did, token: ha.token, code: ha.code }, B.token)).status, 409, '持有者以外的帳號不能搶走已有主人的家庭');
  // 各自同步只拿得到自己的資料
  const sa = (await call('/api/sync', { rid: ha.rid, did: ha.did, since: 0, changes: [] }, ha.token)).body.changes.map((e) => e.id);
  const sb = (await call('/api/sync', { rid: hb.rid, did: hb.did, since: 0, changes: [] }, hb.token)).body.changes.map((e) => e.id);
  assert.deepStrictEqual(sa, ['secretA1']); assert.deepStrictEqual(sb, ['secretB1']);
  // 暴力猜代碼：連續猜錯會被鎖
  const ip = freshIp(); let last;
  for (let i = 0; i < 17; i++) last = await call('/api/room/join', { code: 'ABCDEFGHJKMN'.slice(0, 11) + String.fromCharCode(65 + (i % 20)) }, null, ip);
  assert.strictEqual(last.status, 429);
  // B 看不到 A 的任何資訊：回應內不含 A 的 Email／代碼
  const dump = JSON.stringify([(await call('/api/auth/me', {}, B.token)).body, (await call('/api/hh/list', {}, B.token)).body]);
  assert.ok(!dump.includes('iso-a') && !dump.includes(ha.code) && !dump.includes(ha.rid));
});

test('舊房間（匿名）→ 認領成帳號家庭：資料不動、舊裝置照常、換手機登入可領新權杖', async () => {
  const legacy = (await call('/api/room/create', { deviceName: '老公' })).body; const wife = (await call('/api/room/join', { code: legacy.code, deviceName: '老婆' })).body;
  await call('/api/sync', { rid: legacy.rid, did: legacy.did, since: 0, changes: [E('old111', 100, 1000), E('old222', 200, 1001)] }, legacy.token);
  const U = await signup('mig@example.test', '老公');
  // 沒有代碼或權杖不能認領
  assert.strictEqual((await call('/api/hh/claim', { rid: legacy.rid, did: legacy.did, token: 'bad', code: legacy.code }, U.token)).status, 403);
  const cl = await call('/api/hh/claim', { rid: legacy.rid, did: legacy.did, token: legacy.token, code: legacy.code, name: '我們家' }, U.token); assert.strictEqual(cl.status, 200);
  // 舊裝置（含老婆的）token 仍有效，資料仍在
  let r = await call('/api/sync', { rid: legacy.rid, did: wife.did, since: 0, changes: [] }, wife.token); assert.deepStrictEqual(r.body.changes.map((e) => e.id).sort(), ['old111', 'old222']);
  // 另一個帳號不能再搶
  const V = await signup('mig2@example.test', 'V');
  assert.strictEqual((await call('/api/hh/claim', { rid: legacy.rid, did: wife.did, token: wife.token, code: legacy.code }, V.token)).status, 409);
  // 換手機：登入後 open → 新的 did／token，拿得到全部資料與邀請代碼
  const l = (await call('/api/auth/login', { email: U.email, password: PW }, null, U.ip)).body; assert.strictEqual(l.households.length, 1); assert.strictEqual(l.households[0].name, '我們家');
  const o = (await call('/api/hh/open', { rid: legacy.rid, deviceName: '新手機' }, l.token)).body; assert.strictEqual(o.code, legacy.code); assert.notStrictEqual(o.did, legacy.did);
  r = await call('/api/sync', { rid: o.rid, did: o.did, since: 0, changes: [] }, o.token); assert.strictEqual(r.body.changes.length, 2);
  // 房間內任一台裝置不能再亂移除別台（有主人後只有主人帳號的裝置可以）
  assert.strictEqual((await call('/api/room/remove-device', { rid: legacy.rid, did: wife.did, target: legacy.did }, wife.token)).status, 403);
  assert.strictEqual((await call('/api/room/remove-device', { rid: o.rid, did: o.did, target: wife.did }, o.token)).status, 200);
  assert.strictEqual((await call('/api/sync', { rid: legacy.rid, did: wife.did, since: 0, changes: [] }, wife.token)).status, 401);
});

test('成員：邀請加入、掛上帳號、擁有者移除、關閉邀請、成員自行離開', async () => {
  const O = await signup('own@example.test', 'Owner'); const M = await signup('mem@example.test', 'Member'); const N = await signup('mem2@example.test', 'M2');
  const h = (await call('/api/hh/create', { name: '共同家庭' }, O.token, O.ip)).body;
  // M 用邀請代碼加入並掛上帳號
  const j = (await call('/api/room/join', { code: h.code, deviceName: 'M 手機' })).body;
  assert.strictEqual((await call('/api/hh/attach', { rid: j.rid, did: j.did, token: j.token }, M.token)).status, 200);
  assert.strictEqual((await call('/api/hh/list', {}, M.token)).body.households[0].role, 'member');
  // 成員看得到成員清單但看不到別人的 Email／id；也不能改名、刪除、移除別人
  const ml = (await call('/api/hh/members', { rid: h.rid }, M.token)).body; assert.strictEqual(ml.owner, false); assert.ok(!JSON.stringify(ml).includes('@'));
  assert.strictEqual((await call('/api/hh/rename', { rid: h.rid, name: 'x' }, M.token)).status, 403);
  assert.strictEqual((await call('/api/hh/delete', { rid: h.rid, confirm: 'DELETE', password: PW }, M.token)).status, 403);
  assert.strictEqual((await call('/api/hh/remove-member', { rid: h.rid, device: h.did }, M.token)).status, 403);
  assert.strictEqual((await call('/api/hh/leave', { rid: h.rid }, O.token)).body.error, 'owner_cannot_leave');
  // 擁有者看得到遮罩後的 Email
  const ol = (await call('/api/hh/members', { rid: h.rid }, O.token)).body; assert.strictEqual(ol.accounts.length, 2); assert.ok(ol.accounts.some((a) => a.email === 'm***@example.test'));
  const target = ol.accounts.find((a) => !a.you);
  // 移除成員：其裝置立刻失效，且不能再用帳號掛回來
  const rm = await call('/api/hh/remove-member', { rid: h.rid, account: target.id }, O.token); assert.strictEqual(rm.status, 200);
  assert.strictEqual((await call('/api/sync', { rid: j.rid, did: j.did, since: 0, changes: [] }, j.token)).status, 401);
  assert.strictEqual((await call('/api/hh/list', {}, M.token)).body.households.length, 0);
  assert.strictEqual((await call('/api/hh/open', { rid: h.rid }, M.token)).status, 404);
  const j2 = (await call('/api/room/join', { code: h.code, deviceName: 'M 再來' })).body; // 代碼還開著：匿名仍可再加入（所以要能關閉邀請）
  assert.strictEqual((await call('/api/hh/attach', { rid: j2.rid, did: j2.did, token: j2.token }, M.token)).body.error, 'removed');
  // 關閉邀請後：新裝置無法用代碼加入，既有裝置不受影響；匿名裝置可由擁有者移除
  assert.strictEqual((await call('/api/hh/invite', { rid: h.rid, open: false }, O.token)).body.inviteOpen, false);
  assert.strictEqual((await call('/api/room/join', { code: h.code, deviceName: '陌生人' })).body.error, 'invite_closed');
  assert.strictEqual((await call('/api/room/join', { code: h.code, deviceName: 'M 再來', did: j2.did, token: j2.token })).status, 200, '已知裝置不受影響');
  const dl = (await call('/api/hh/members', { rid: h.rid }, O.token)).body.devices.find((d) => d.name === 'M 再來');
  assert.strictEqual((await call('/api/hh/remove-member', { rid: h.rid, device: dl.id }, O.token)).status, 200);
  assert.strictEqual((await call('/api/sync', { rid: j2.rid, did: j2.did, since: 0, changes: [] }, j2.token)).status, 401);
  // 成員自行離開
  await call('/api/hh/invite', { rid: h.rid, open: true }, O.token);
  const j3 = (await call('/api/room/join', { code: h.code, deviceName: 'N 手機' })).body; await call('/api/hh/attach', { rid: j3.rid, did: j3.did, token: j3.token }, N.token);
  assert.strictEqual((await call('/api/hh/leave', { rid: h.rid }, N.token)).status, 200);
  assert.strictEqual((await call('/api/sync', { rid: j3.rid, did: j3.did, since: 0, changes: [] }, j3.token)).status, 401);
});

test('刪除家庭：要密碼＋確認字樣；刪後資料清空、舊裝置收到 410、不能被「復原」、不能再用代碼加入', async () => {
  const O = await signup('delh@example.test', 'O'); const h = (await call('/api/hh/create', { name: '要刪的' }, O.token, O.ip)).body;
  await call('/api/sync', { rid: h.rid, did: h.did, since: 0, changes: [E('gone01', 50, 1000)] }, h.token);
  assert.strictEqual((await call('/api/hh/delete', { rid: h.rid, confirm: 'DELETE', password: 'wrong-pass-0' }, O.token)).body.error, 'bad_password');
  assert.strictEqual((await call('/api/hh/delete', { rid: h.rid, password: PW }, O.token)).body.error, 'need_confirm');
  assert.strictEqual((await call('/api/hh/delete', { rid: h.rid, confirm: 'DELETE', password: PW }, O.token)).status, 200);
  assert.strictEqual((await call('/api/sync', { rid: h.rid, did: h.did, since: 0, changes: [E('gone02', 1, 2000)] }, h.token)).status, 410);
  assert.strictEqual((await call('/api/room/join', { code: h.code })).status, 410);
  assert.strictEqual(await store.has(h.rid), false, '房間資料已從儲存空間移除');
  assert.strictEqual((await call('/api/hh/list', {}, O.token)).body.households.length, 0);
});

test('刪除帳號與資料：帳號、登入、擁有的家庭全清；加入別人家庭的資料留給對方；同 Email 可重新註冊', async () => {
  const O = await signup('dela@example.test', 'O'); const P = await signup('delp@example.test', 'P');
  const mine = (await call('/api/hh/create', { name: '我的' }, O.token, O.ip)).body; const theirs = (await call('/api/hh/create', { name: 'P 的' }, P.token, P.ip)).body;
  const j = (await call('/api/room/join', { code: theirs.code, deviceName: 'O 手機' })).body; await call('/api/hh/attach', { rid: j.rid, did: j.did, token: j.token }, O.token);
  await call('/api/sync', { rid: mine.rid, did: mine.did, since: 0, changes: [E('mine01', 11, 1000)] }, mine.token);
  await call('/api/sync', { rid: theirs.rid, did: theirs.did, since: 0, changes: [E('thr001', 22, 1000)] }, theirs.token);
  await call('/api/feedback', { message: '這是我的意見', kind: '其他' }, O.token, freshIp());
  assert.strictEqual((await call('/api/auth/delete', { password: PW }, O.token)).body.error, 'need_confirm');
  assert.strictEqual((await call('/api/auth/delete', { password: 'nope-nope-1', confirm: 'DELETE' }, O.token)).body.error, 'bad_password');
  assert.strictEqual((await call('/api/auth/delete', { password: PW, confirm: 'DELETE' }, O.token)).status, 200);
  assert.strictEqual((await call('/api/auth/me', {}, O.token)).status, 401);
  assert.strictEqual((await call('/api/auth/login', { email: O.email, password: PW }, null, freshIp())).status, 401);
  assert.strictEqual((await call('/api/sync', { rid: mine.rid, did: mine.did, since: 0, changes: [] }, mine.token)).status, 410, '擁有的家庭已刪');
  assert.strictEqual(await store.has(mine.rid), false);
  assert.strictEqual((await call('/api/sync', { rid: j.rid, did: j.did, since: 0, changes: [] }, j.token)).status, 401, '他在別人家庭的裝置被移除');
  const still = (await call('/api/sync', { rid: theirs.rid, did: theirs.did, since: 0, changes: [] }, theirs.token)).body.changes.map((e) => e.id); assert.deepStrictEqual(still, ['thr001'], 'P 的資料不受影響');
  assert.strictEqual((await call('/api/hh/members', { rid: theirs.rid }, P.token)).body.accounts.length, 1);
  const st = (await call('/api/admin/feedback', {}, 'admin-token-for-tests-0123456789')).body.feedback; assert.ok(!st.some((f) => f.message === '這是我的意見'), '帳號關聯的意見也已刪除');
  const again = await signup('dela@example.test', 'O2'); assert.ok(again.token);
});

test('方案旗標：預設全部免費開放；PLANS_ENFORCED=1 時雲端家庭需要 Plus（管理員可手動開通）；沒有任何付款功能', async () => {
  const P0 = (await fetch(base + '/api/plans').then((r) => r.json())); assert.strictEqual(P0.enforced, false); assert.deepStrictEqual(P0.plans.map((p) => p.id), ['free', 'plus']);
  const U = await signup('plan0@example.test', 'F'); const me = (await call('/api/auth/me', {}, U.token)).body.account; assert.strictEqual(me.plan, 'free'); assert.strictEqual(me.ent.cloudSync, true, '未啟用旗標：免費帳號也能用');
  process.env.PLANS_ENFORCED = '1'; const x = await main(); const b2 = 'http://127.0.0.1:' + x.server.address().port;
  try {
    const c2 = async (p, body, tok) => { const r = await fetch(b2 + p, { method: 'POST', headers: { 'content-type': 'application/json', authorization: tok ? 'Bearer ' + tok : '', 'x-forwarded-for': freshIp() }, body: JSON.stringify(body || {}) }); return { status: r.status, body: await r.json().catch(() => ({})) }; };
    const em = 'plan1@example.test'; await c2('/api/auth/register', { email: em, password: PW, consent: true });
    const code = x.mailer.outbox.at(-1).text.match(/\b(\d{6})\b/)[1]; const v = await c2('/api/auth/verify', { email: em, code });
    assert.strictEqual(v.body.account.ent.cloudSync, false);
    assert.strictEqual((await c2('/api/hh/create', { name: 'x' }, v.body.token)).status, 402);
    const AT = 'admin-token-for-tests-0123456789';
    assert.strictEqual((await c2('/api/admin/set-plan', { email: em, plan: 'plus' }, 'wrong')).status, 404);
    assert.strictEqual((await c2('/api/admin/set-plan', { email: em, plan: 'plus' }, AT)).status, 200);
    assert.strictEqual((await c2('/api/hh/create', { name: 'x' }, v.body.token)).status, 200);
    // 舊的匿名房間完全不受方案影響（沿用）
    assert.strictEqual((await c2('/api/room/create', { deviceName: 'a' })).status, 200);
  } finally { x.server.close(); delete process.env.PLANS_ENFORCED; }
});

test('意見回饋：免登入可送、有頻率限制、通知寄給站長；管理介面只有計數與意見，看不到帳本內容', async () => {
  const ip = freshIp(); const n = mailer.outbox.length;
  assert.strictEqual((await call('/api/feedback', { message: '' }, null, ip)).body.error, 'too_short');
  const r = await call('/api/feedback', { kind: '功能建議', message: '希望可以新增圖表 <script>alert(1)</script>', contact: 'me@example.test', ver: 'v2' }, null, ip); assert.strictEqual(r.status, 200);
  assert.ok(mailer.outbox.length === n + 1 && mailer.outbox[n].to === 'frank@example.test' && mailer.outbox[n].subject.includes('功能建議'));
  for (let i = 0; i < 4; i++) await call('/api/feedback', { message: '第 ' + i + ' 則' }, null, ip);
  assert.strictEqual((await call('/api/feedback', { message: '太多了' }, null, ip)).status, 429);
  const AT = 'admin-token-for-tests-0123456789';
  assert.strictEqual((await call('/api/admin/stats', {})).status, 404); assert.strictEqual((await call('/api/admin/stats', {}, 'x'.repeat(30))).status, 404);
  const O = await signup('stat@example.test', 'S'); const h = (await call('/api/hh/create', { name: '機密家庭名' }, O.token, O.ip)).body;
  await call('/api/sync', { rid: h.rid, did: h.did, since: 0, changes: [{ ...E('priv01', 777, 1000), n: '超級機密品項' }] }, h.token);
  const st = await call('/api/admin/stats', {}, AT); assert.strictEqual(st.status, 200);
  assert.ok(st.body.accounts.total >= 1 && st.body.households.total >= 1 && typeof st.body.feedback.total === 'number');
  const dump = JSON.stringify(st.body) + JSON.stringify((await call('/api/admin/feedback', {}, AT)).body);
  for (const secret of ['超級機密品項', '777', '機密家庭名', 'stat@example.test', h.code, h.rid]) assert.ok(!dump.includes(secret), '管理介面不得含 ' + secret);
  const fb = (await call('/api/admin/feedback', {}, AT)).body.feedback; assert.ok(fb.some((f) => f.message.includes('圖表') && f.contact === 'me@example.test'));
  // 管理權杖鎖定
  const ip2 = freshIp(); for (let i = 0; i < 10; i++) await call('/api/admin/stats', {}, 'bad-token-' + i, ip2);
  assert.strictEqual((await call('/api/admin/stats', {}, AT, ip2)).status, 404, '猜錯太多次後連正確權杖都先鎖');
});

test('自動備份（Plus／預設全開放，使用者自己開啟）：同步時寄出含帳本資料的 JSON 附件，7 天內只寄一次', async () => {
  const O = await signup('bk@example.test', 'BK'); const h = (await call('/api/hh/create', { name: '備份家' }, O.token, O.ip)).body;
  await call('/api/sync', { rid: h.rid, did: h.did, since: 0, changes: [E('bk0001', 99, 1000)] }, h.token);
  await new Promise((r) => setTimeout(r, 80)); assert.ok(!mailer.outbox.some((m) => m.to === 'bk@example.test' && m.attachments), '預設不寄');
  await call('/api/auth/settings', { backupEmail: true }, O.token);
  await call('/api/sync', { rid: h.rid, did: h.did, since: 0, changes: [E('bk0002', 5, 1001)] }, h.token);
  await new Promise((r) => setTimeout(r, 120));
  const m = mailer.outbox.filter((x) => x.to === 'bk@example.test' && x.attachments); assert.strictEqual(m.length, 1); assert.match(m[0].attachments[0].filename, /^duck-ledger-backup-.*\.json$/);
  await call('/api/sync', { rid: h.rid, did: h.did, since: 0, changes: [E('bk0003', 6, 1002)] }, h.token); await new Promise((r) => setTimeout(r, 120));
  assert.strictEqual(mailer.outbox.filter((x) => x.to === 'bk@example.test' && x.attachments).length, 1);
});

test('超過 7 天沒驗證的帳號會被清掉；已驗證的不受影響', async () => {
  const email = 'stale@example.test'; const ip = freshIp();
  await call('/api/auth/register', { email, password: PW, consent: true }, null, ip);
  const crypto = require('crypto'); const id = await store.kv.get('ae:' + crypto.createHash('sha256').update(email).digest('hex'));
  const a = JSON.parse(await store.kv.get('a:' + id)); a.created = Date.now() - 8 * 86400e3; await store.kv.set('a:' + id, JSON.stringify(a));
  const keep = await signup('keep@example.test', 'K');
  const n = await accts.purgeStale(); assert.ok(n >= 1);
  assert.strictEqual(await store.kv.get('a:' + id), null);
  assert.strictEqual((await call('/api/auth/me', {}, keep.token)).status, 200);
});
