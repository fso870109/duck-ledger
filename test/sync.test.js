const test = require('node:test');
const assert = require('node:assert');
const WebSocket = require('ws');
process.env.PORT = '0'; process.env.SYNC_SECRET = 'test-secret'; process.env.CREATE_LIMIT = '100';
delete process.env.REDIS_URL;
const { main, cleanCode } = require('../server.js'); const { storeOpts } = require('./storeopt');

let base, srv;
const call = async (p, body, tok) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', authorization: tok ? 'Bearer ' + tok : '' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
const E = (id, a, u, extra) => Object.assign({ id, d: '2026-12-03', t: '12:30', c: '餐飲美食', n: '午餐', a, by: 'x', u }, extra || {});

test.before(async () => { process.env.PORT = '0'; const { server } = await main(await storeOpts()); srv = server; base = 'http://127.0.0.1:' + server.address().port; });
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

test('擴充：新分類、舊分類、rt/dd、範本與分類記憶（r_ / k_）同步；舊版 App 不會收到範本', async () => {
  const A = (await call('/api/room/create', { deviceName: 'A' })).body;
  const B = (await call('/api/room/join', { code: A.code, deviceName: 'B' })).body;
  const tpl = { id: 'r_abc123', u: 5000, j: JSON.stringify({ n: '房屋稅', c: '稅費', f: 'y', m: 5, d: 31, lead: 30, on: true, s: '2026-12-03', src: 'house-tax' }) };
  const kw = { id: 'k_zz91', u: 5001, j: JSON.stringify({ w: '阿嬤', c: '人情往來' }) };
  const ents = [E('old001', 120, 6000, { c: '餐飲美食' }), E('new001', 6500, 6001, { c: '稅費', n: '房屋稅', rt: 'r_abc123', dd: '2026-05-31' }), E('new002', 23000, 6002, { c: '房貸／房租', n: '房貸' })];
  let r = await call('/api/sync', { rid: A.rid, did: A.did, since: 0, v: 2, changes: [tpl, kw, ...ents] }, A.token);
  assert.strictEqual(r.body.accepted, 5);
  r = await call('/api/sync', { rid: B.rid, did: B.did, since: 0, v: 2, changes: [] }, B.token);
  const by = Object.fromEntries(r.body.changes.map((x) => [x.id, x]));
  assert.strictEqual(by.old001.c, '餐飲美食'); assert.strictEqual(by.new001.c, '稅費'); assert.strictEqual(by.new001.rt, 'r_abc123'); assert.strictEqual(by.new001.dd, '2026-05-31');
  assert.strictEqual(by.new002.c, '房貸／房租'); assert.deepStrictEqual(JSON.parse(by.r_abc123.j).f, 'y'); assert.strictEqual(JSON.parse(by.k_zz91.j).c, '人情往來');
  // 舊版 App（沒帶 v）只拿到記帳資料
  r = await call('/api/sync', { rid: B.rid, did: B.did, since: 0, changes: [] }, B.token);
  assert.ok(r.body.changes.every((x) => !/^[rk]_/.test(x.id))); assert.strictEqual(r.body.changes.length, 3);
  // 範本最後寫入者勝、可刪除（墓碑）
  r = await call('/api/sync', { rid: B.rid, did: B.did, since: 0, v: 2, changes: [{ id: 'r_abc123', u: 9000, j: JSON.stringify({ n: '房屋稅', c: '稅費', f: 'y', m: 5, d: 31, a: 6500 }) }] }, B.token);
  assert.strictEqual(JSON.parse(r.body.changes.find((x) => x.id === 'r_abc123').j).a, 6500);
  r = await call('/api/sync', { rid: A.rid, did: A.did, since: 0, v: 2, changes: [{ id: 'r_abc123', u: 8000, j: JSON.stringify({ n: 'old' }) }] }, A.token);
  assert.strictEqual(r.body.accepted, 0);
  r = await call('/api/sync', { rid: A.rid, did: A.did, since: 0, v: 2, changes: [{ id: 'k_zz91', u: 9500, x: 1 }] }, A.token);
  assert.ok(r.body.changes.find((x) => x.id === 'k_zz91').x);
  // 壞的範本被拒
  r = await call('/api/sync', { rid: A.rid, did: A.did, since: 0, v: 2, changes: [{ id: 'r_bad111', u: 1, j: 'not json' }, { id: 'r_big111', u: 1, j: JSON.stringify({ n: 'x'.repeat(1000) }) }] }, A.token);
  assert.strictEqual(r.body.accepted, 0);
});

test('常用品項設定（q_）：v3 才收得到，舊版（v1／v2）不會收到', async () => {
  const A = (await call('/api/room/create', { deviceName: 'A' })).body;
  const q = { id: 'q_abcd12', u: 7000, j: JSON.stringify({ k: '午餐', n: '午餐', pin: 1 }) };
  let r = await call('/api/sync', { rid: A.rid, did: A.did, since: 0, v: 3, changes: [q, { id: 'r_tmpl77', u: 7001, j: JSON.stringify({ n: 'x' }) }, E('ent777', 100, 7002, { c: '餐飲美食' })] }, A.token);
  assert.strictEqual(r.body.accepted, 3);
  const ids = async (v) => (await call('/api/sync', { rid: A.rid, did: A.did, since: 0, v, changes: [] }, A.token)).body.changes.map((x) => x.id).sort();
  assert.deepStrictEqual(await ids(3), ['ent777', 'q_abcd12', 'r_tmpl77']);
  assert.deepStrictEqual(await ids(2), ['ent777', 'r_tmpl77']);
  assert.deepStrictEqual(await ids(undefined), ['ent777']);
});

test('預算／儲蓄目標／存入／分帳設定（b_ g_ h_ s_）：v4 才收得到，兩台會同步，舊版不會收到', async () => {
  const A = (await call('/api/room/create', { deviceName: 'A' })).body;
  const docs = [['b_main', { t: 30000, c: { 餐飲美食: 8000 } }], ['g_trip0001', { n: '旅行', t: 60000 }], ['h_trip0001_abc123', { g: 'g_trip0001', a: 3000, by: 'A', d: '2026-12-03' }], ['s_conf', { w: { A: 3 } }], ['s_m202612', { by: 'A', at: 1 }], ['s_n20261203', { by: 'A' }], ['s_i' + 'AB12345678', { e: 'x' }], ['s_v12345678', { n: '全聯', c: '生活購物' }]].map(([id, o], i) => ({ id, u: 8000 + i, j: JSON.stringify(o) }));
  let r = await call('/api/sync', { rid: A.rid, did: A.did, since: 0, v: 4, changes: docs.concat([E('ent888', 50, 8100, { c: '餐飲美食' })]) }, A.token);
  assert.strictEqual(r.body.accepted, 9);
  const ids = async (v) => (await call('/api/sync', { rid: A.rid, did: A.did, since: 0, v, changes: [] }, A.token)).body.changes.map((x) => x.id).sort();
  assert.strictEqual((await ids(4)).length, 9); assert.deepStrictEqual(await ids(3), ['ent888']); assert.deepStrictEqual(await ids(2), ['ent888']);
  // 刪除（墓碑）也會同步；最後寫入者勝
  r = await call('/api/sync', { rid: A.rid, did: A.did, since: 0, v: 4, changes: [{ id: 'g_trip0001', u: 9000, x: 1 }, { id: 'b_main', u: 1, j: JSON.stringify({ t: 1 }) }] }, A.token);
  const all = (await call('/api/sync', { rid: A.rid, did: A.did, since: 0, v: 4, changes: [] }, A.token)).body.changes;
  assert.strictEqual(all.find((x) => x.id === 'g_trip0001').x, 1); assert.strictEqual(JSON.parse(all.find((x) => x.id === 'b_main').j).t, 30000, '舊的修改不會蓋掉新的');
  r = await call('/api/sync', { rid: A.rid, did: A.did, since: 0, v: 4, changes: [{ id: 'x_nope1234', u: 5, j: '{}' }, { id: 'b_big1111', u: 5, j: JSON.stringify({ n: 'x'.repeat(1000) }) }] }, A.token);
  assert.strictEqual(r.body.accepted, 0);
});

test('代碼猜測鎖定', async () => {
  let last; for (let i = 0; i < 17; i++) last = await call('/api/room/join', { code: 'ABCDEFGHJKMN' });
  assert.ok([400, 429].includes(last.status)); assert.strictEqual(last.status, 429);
});

