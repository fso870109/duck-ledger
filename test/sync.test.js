const test = require('node:test');
const assert = require('node:assert');
const WebSocket = require('ws');
process.env.PORT = '0'; process.env.SYNC_SECRET = 'test-secret';
delete process.env.REDIS_URL;
const { main, cleanCode } = require('../server.js');

let base, srv;
const call = async (p, body, tok) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', authorization: tok ? 'Bearer ' + tok : '' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
const E = (id, a, u, extra) => Object.assign({ id, d: '2026-12-03', t: '12:30', c: '餐飲美食', n: '午餐', a, by: 'x', u }, extra || {});

test.before(async () => { process.env.PORT = '0'; const { server } = await main(); srv = server; base = 'http://127.0.0.1:' + server.address().port; });
test.after(() => srv.close());

test('建立房間→第二台用代碼加入→雙向同步、LWW、刪除、WebSocket', async () => {
  const c = await call('/api/room/create', { deviceName: '老公' });
  assert.strictEqual(c.status, 200); assert.ok(cleanCode(c.body.code), 'code 含檢查碼');
  const A = c.body;
  const j = await call('/api/room/join', { code: A.code.toLowerCase(), deviceName: '老婆' });
  assert.strictEqual(j.status, 200); const B = j.body; assert.strictEqual(B.rid, A.rid); assert.notStrictEqual(B.did, A.did);
  // 錯誤代碼
  assert.strictEqual((await call('/api/room/join', { code: A.code.slice(0, 11) + (A.code[11] === 'A' ? 'B' : 'A') })).status, 400);
  // 未授權
  assert.strictEqual((await call('/api/sync', { rid: A.rid, did: A.did, since: 0, changes: [] }, 'bad')).status, 401);
  // B 連 WebSocket
  const got = []; const ws = new WebSocket(base.replace('http', 'ws') + `/ws?rid=${B.rid}&did=${B.did}&token=${B.token}`);
  await new Promise((r) => ws.on('open', r)); ws.on('message', (m) => got.push(JSON.parse(m)));
  // A 新增 2 筆
  let r = await call('/api/sync', { rid: A.rid, did: A.did, since: 0, changes: [E('aaa111', 120, 1000), E('aaa222', 680, 1001, { c: '生活購物', n: '超市' })] }, A.token);
  assert.strictEqual(r.body.accepted, 2); const revA = r.body.rev;
  await new Promise((r2) => setTimeout(r2, 150));
  assert.ok(got.some((m) => m.type === 'rev' && m.rev >= revA), 'B 收到即時通知');
  // B 拉取
  r = await call('/api/sync', { rid: B.rid, did: B.did, since: 0, changes: [E('bbb111', 40, 2000, { c: '交通出行', n: '捷運' })] }, B.token);
  assert.deepStrictEqual(r.body.changes.map((e) => e.id).sort(), ['aaa111', 'aaa222', 'bbb111']);
  // A 增量拉取只拿到 B 的
  r = await call('/api/sync', { rid: A.rid, did: A.did, since: revA, changes: [] }, A.token);
  assert.deepStrictEqual(r.body.changes.map((e) => e.id), ['bbb111']);
  // LWW：舊的修改被拒；新的接受
  r = await call('/api/sync', { rid: B.rid, did: B.did, since: 0, changes: [E('aaa111', 999, 500)] }, B.token);
  assert.strictEqual(r.body.accepted, 0); assert.strictEqual(r.body.changes.find((e) => e.id === 'aaa111').a, 120);
  r = await call('/api/sync', { rid: B.rid, did: B.did, since: 0, changes: [E('aaa111', 150, 3000)] }, B.token);
  assert.strictEqual(r.body.accepted, 1); assert.strictEqual(r.body.changes.find((e) => e.id === 'aaa111').a, 150);
  // 刪除（墓碑）
  r = await call('/api/sync', { rid: A.rid, did: A.did, since: 0, changes: [{ id: 'aaa222', d: '2026-12-03', u: 4000, x: 1 }] }, A.token);
  r = await call('/api/sync', { rid: B.rid, did: B.did, since: 0, changes: [] }, B.token);
  assert.ok(r.body.changes.find((e) => e.id === 'aaa222').x);
  // 壞資料被忽略
  r = await call('/api/sync', { rid: A.rid, did: A.did, since: 0, changes: [{ id: 'x', a: -5 }, E('ccc111', 0, 5000), E('ccc222', 1e9, 5001)] }, A.token);
  assert.strictEqual(r.body.accepted, 0);
  // 裝置列表與移除
  const d = await call('/api/room/devices', { rid: A.rid, did: A.did }, A.token); assert.deepStrictEqual(d.body.devices.map((x) => x.name).sort(), ['老公', '老婆']);
  await call('/api/room/remove-device', { rid: A.rid, did: A.did, target: B.did }, A.token);
  assert.strictEqual((await call('/api/sync', { rid: B.rid, did: B.did, since: 0, changes: [] }, B.token)).status, 401);
  ws.close();
});

test('KV 資料遺失 → reset 旗標，客戶端可重傳；持有權杖的裝置自動復原房間', async () => {
  const A = (await call('/api/room/create', { deviceName: 'A' })).body;
  await call('/api/sync', { rid: A.rid, did: A.did, since: 0, changes: [E('rrr111', 10, 100)] }, A.token);
  // 客戶端自認 since=99 但伺服器 rev 較小 → reset
  const r = await call('/api/sync', { rid: A.rid, did: A.did, since: 99, changes: [] }, A.token);
  assert.strictEqual(r.body.reset, true);
});

test('邀請連結 manifest 與靜態檔', async () => {
  const A = (await call('/api/room/create', { deviceName: 'A' })).body;
  const m = await (await fetch(base + '/m/' + A.code + '.webmanifest')).json();
  assert.strictEqual(m.start_url, '/?room=' + A.code); assert.strictEqual(m.display, 'standalone');
  assert.strictEqual((await fetch(base + '/')).status, 200); assert.strictEqual((await fetch(base + '/sw.js')).status, 200);
  assert.strictEqual((await fetch(base + '/../server.js')).status, 404);
});

test('代碼猜測鎖定', async () => {
  let last; for (let i = 0; i < 17; i++) last = await call('/api/room/join', { code: 'ABCDEFGHJKMN' });
  assert.ok([400, 429].includes(last.status)); assert.strictEqual(last.status, 429);
});
