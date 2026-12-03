const test = require('node:test'); const assert = require('node:assert');
const { d1Shim } = require('./d1shim'); const { d1Store, SCHEMA } = require('../lib/d1store'); const { memoryStore } = require('../lib/memstore');
async function mk() { const db = d1Shim(); for (const s of SCHEMA) await db.exec(s); return d1Store(db); }
const E = (id, u, a = 10) => ({ id, d: '2026-12-03', t: '12:00', c: '餐飲美食', n: 'x', a, by: 'y', u });

test('D1 儲存：最後寫入者勝、rev 連號、筆數 n 只算新 id、增量查詢', async () => {
  const s = await mk(); await s.ensure('r1', 1); await s.ensure('r1', 2);
  let x = await s.apply('r1', [E('aaaaaa', 10), E('bbbbbb', 10)]); assert.deepStrictEqual(x, { rev: 2, accepted: 2, size: 2 });
  x = await s.apply('r1', [E('aaaaaa', 9, 99), E('bbbbbb', 10, 99), E('cccccc', 5)]); assert.deepStrictEqual(x, { rev: 3, accepted: 1, size: 3 }, '舊的與同時間的不收');
  x = await s.apply('r1', [E('aaaaaa', 11, 55)]); assert.deepStrictEqual(x, { rev: 4, accepted: 1, size: 3 });
  const all = await s.since('r1', 0); assert.strictEqual(all.length, 3); assert.strictEqual(all.find((e) => e.id === 'aaaaaa').a, 55);
  assert.deepStrictEqual((await s.since('r1', 3)).map((e) => e.id), ['aaaaaa']);
  assert.strictEqual((await s.meta('r1')).rev, 4);
  x = await s.apply('r1', []); assert.strictEqual(x.rev, 4);
  assert.strictEqual(await s.has('nope'), false); assert.strictEqual(await s.meta('nope'), null);
});
test('D1 儲存：一次 3000 筆（分塊）、同房多批同時寫入不亂 rev', async () => {
  const s = await mk(); await s.ensure('r2', 1);
  const big = Array.from({ length: 3000 }, (_, i) => E('e' + String(i).padStart(5, '0'), 100 + i));
  const x = await s.apply('r2', big); assert.deepStrictEqual(x, { rev: 3000, accepted: 3000, size: 3000 });
  const par = await Promise.all([1, 2, 3, 4].map((k) => s.apply('r2', [E('p' + k + 'aaaaa', 5000 + k), E('p' + k + 'bbbbb', 5000 + k)])));
  assert.strictEqual(par.reduce((n, p) => n + p.accepted, 0), 8);
  const revs = (await s.since('r2', 3000)).map((e) => e.r).sort((a, b) => a - b); assert.deepStrictEqual(revs, [3001, 3002, 3003, 3004, 3005, 3006, 3007, 3008]);
  assert.strictEqual((await s.meta('r2')).rev, 3008);
});
test('D1 儲存：meta 存取、kv 到期、集合、限流、刪房', async () => {
  const s = await mk(); await s.ensure('r3', 7); const m = await s.meta('r3'); m.devices.d1 = { name: 'a' }; m.owner = 'u1'; await s.saveMeta('r3', m);
  const m2 = await s.meta('r3'); assert.strictEqual(m2.owner, 'u1'); assert.strictEqual(m2.created, 7); assert.ok(m2.devices.d1);
  await s.kv.set('k', 'v'); assert.strictEqual(await s.kv.get('k'), 'v'); await s.kv.set('t', 'v', 1); await new Promise((r) => setTimeout(r, 1100)); assert.strictEqual(await s.kv.get('t'), null);
  await s.kv.sadd('s', 'a'); await s.kv.sadd('s', 'a'); await s.kv.sadd('s', 'b'); assert.deepStrictEqual((await s.kv.smembers('s')).sort(), ['a', 'b']); await s.kv.srem('s', 'a'); assert.deepStrictEqual(await s.kv.smembers('s'), ['b']);
  assert.strictEqual(await s.rl.hit('x', 1000), 1); assert.strictEqual(await s.rl.hit('x', 1000), 2); assert.strictEqual(await s.rl.peek('x', 1000), 2); await s.rl.clear('x'); assert.strictEqual(await s.rl.peek('x', 1000), 0);
  await s.rl.hit('w', 50); await new Promise((r) => setTimeout(r, 80)); assert.strictEqual(await s.rl.hit('w', 50), 1, '視窗過了重算');
  await s.apply('r3', [E('zzzzzz', 1)]); await s.deleteRoom('r3'); assert.strictEqual(await s.has('r3'), false); assert.deepStrictEqual(await s.roomIds(), []);
  await s.sweep();
});
