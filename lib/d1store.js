'use strict';
/* D1 儲存（Cloudflare）。接口與 memoryStore 相同。
   - 房間資料：rooms（meta JSON、rev、n=筆數）＋ entries（每筆記錄一列，索引 rid+r 供增量同步）
   - apply() 全程用 D1 batch（單一交易）＋ SQL 內判斷「最後寫入者勝」與配 rev，所以多個 Worker 同時寫也不會錯亂
   - 計費提醒：D1 以「讀／寫的列數」計（索引也算），所以：增量查詢走索引、不做 COUNT(*) 全掃 */
const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS rooms(rid TEXT PRIMARY KEY, created INTEGER NOT NULL, rev INTEGER NOT NULL DEFAULT 0, n INTEGER NOT NULL DEFAULT 0, meta TEXT NOT NULL DEFAULT \'{}\') WITHOUT ROWID',
  'CREATE TABLE IF NOT EXISTS entries(rid TEXT NOT NULL, id TEXT NOT NULL, u INTEGER NOT NULL, r INTEGER NOT NULL, j TEXT NOT NULL, PRIMARY KEY(rid,id)) WITHOUT ROWID',
  'CREATE INDEX IF NOT EXISTS entries_r ON entries(rid, r)',
  'CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT NOT NULL, exp INTEGER NOT NULL DEFAULT 0) WITHOUT ROWID',
  'CREATE TABLE IF NOT EXISTS kvs(k TEXT NOT NULL, v TEXT NOT NULL, PRIMARY KEY(k,v)) WITHOUT ROWID',
  'CREATE TABLE IF NOT EXISTS rl(k TEXT PRIMARY KEY, t INTEGER NOT NULL, n INTEGER NOT NULL) WITHOUT ROWID',
];
const CHUNK = 400; // 每個 INSERT 最多帶幾筆變更（參數字串 < 約 100KB）

function d1Store(db) {
  const q = (sql, ...a) => db.prepare(sql).bind(...a);
  const first = async (sql, ...a) => q(sql, ...a).first();
  const all = async (sql, ...a) => (await q(sql, ...a).all()).results || [];
  const run = (sql, ...a) => q(sql, ...a).run();
  return {
    kind: 'd1',
    schema: SCHEMA,
    async ensure(r, created) { await run('INSERT OR IGNORE INTO rooms(rid,created,rev,n,meta) VALUES(?,?,0,0,\'{}\')', r, created); },
    async has(r) { return !!(await first('SELECT 1 AS x FROM rooms WHERE rid=?', r)); },
    async meta(r) {
      const row = await first('SELECT created, rev, meta FROM rooms WHERE rid=?', r); if (!row) return null;
      let x = {}; try { x = JSON.parse(row.meta || '{}'); } catch (e) {}
      return Object.assign({ devices: {}, revoked: {} }, x, { created: Number(row.created), rev: Number(row.rev) });
    },
    async saveMeta(r, m) { const { created, rev, ...rest } = m; await run('UPDATE rooms SET meta=? WHERE rid=?', JSON.stringify(rest), r); },
    async count() { return Number((await first('SELECT COUNT(*) AS c FROM rooms')).c); },
    async apply(r, changes) {
      const stmts = []; const insIdx = [];
      for (let i = 0; i < changes.length; i += CHUNK) {
        const arr = JSON.stringify(changes.slice(i, i + CHUNK).map((c) => ({ id: c.id, u: c.u, j: JSON.stringify(c) })));
        // 先算「新 id」的數量加到 n（只用主鍵查詢），再寫入（只收 u 比現有更新的），再把 rev 追上最大的 r
        stmts.push(q('UPDATE rooms SET n = n + (SELECT COUNT(*) FROM json_each(?2) c WHERE NOT EXISTS (SELECT 1 FROM entries e WHERE e.rid=?1 AND e.id=json_extract(c.value,\'$.id\'))) WHERE rid=?1', r, arr));
        insIdx.push(stmts.length);
        stmts.push(q('INSERT INTO entries(rid,id,u,r,j) SELECT ?1, json_extract(c.value,\'$.id\'), json_extract(c.value,\'$.u\'), (SELECT rev FROM rooms WHERE rid=?1) + ROW_NUMBER() OVER (ORDER BY c.key), json_extract(c.value,\'$.j\') FROM json_each(?2) c WHERE NOT EXISTS (SELECT 1 FROM entries e WHERE e.rid=?1 AND e.id=json_extract(c.value,\'$.id\') AND e.u>=json_extract(c.value,\'$.u\')) ON CONFLICT(rid,id) DO UPDATE SET u=excluded.u, r=excluded.r, j=excluded.j', r, arr));
        stmts.push(q('UPDATE rooms SET rev = COALESCE((SELECT MAX(r) FROM entries WHERE rid=?1), rev) WHERE rid=?1', r));
      }
      stmts.push(q('SELECT rev, n FROM rooms WHERE rid=?', r));
      const res = await db.batch(stmts);
      let accepted = 0; for (const i of insIdx) accepted += Number((res[i].meta && res[i].meta.changes) || 0);
      const last = (res[res.length - 1].results || [])[0] || { rev: 0, n: 0 };
      return { rev: Number(last.rev), accepted, size: Number(last.n) };
    },
    async since(r, since) {
      const rows = await all('SELECT j, r FROM entries WHERE rid=? AND r>? ORDER BY r', r, since);
      return rows.map((x) => ({ ...JSON.parse(x.j), r: Number(x.r) }));
    },
    async deleteRoom(r) { await db.batch([q('DELETE FROM entries WHERE rid=?', r), q('DELETE FROM rooms WHERE rid=?', r)]); },
    async roomIds() { return (await all('SELECT rid FROM rooms')).map((x) => x.rid); },
    kv: {
      async get(k) { const x = await first('SELECT v, exp FROM kv WHERE k=?', k); if (!x) return null; if (x.exp && x.exp < Date.now()) { await run('DELETE FROM kv WHERE k=?', k); return null; } return x.v; },
      async set(k, v, ttl) { await run('INSERT INTO kv(k,v,exp) VALUES(?,?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v, exp=excluded.exp', k, String(v), ttl ? Date.now() + ttl * 1000 : 0); },
      async del(k) { await run('DELETE FROM kv WHERE k=?', k); },
      async sadd(k, v) { await run('INSERT OR IGNORE INTO kvs(k,v) VALUES(?,?)', k, v); },
      async srem(k, v) { await run('DELETE FROM kvs WHERE k=? AND v=?', k, v); },
      async smembers(k) { return (await all('SELECT v FROM kvs WHERE k=?', k)).map((x) => x.v); },
    },
    rl: {
      async hit(k, win) {
        const now = Date.now();
        const row = await first('INSERT INTO rl(k,t,n) VALUES(?1,?2,1) ON CONFLICT(k) DO UPDATE SET n = CASE WHEN ?2 - t > ?3 THEN 1 ELSE n + 1 END, t = CASE WHEN ?2 - t > ?3 THEN ?2 ELSE t END RETURNING n', k, now, win);
        return Number(row.n);
      },
      async peek(k, win) { const x = await first('SELECT t, n FROM rl WHERE k=?', k); return x && Date.now() - x.t <= win ? Number(x.n) : 0; },
      async clear(k) { await run('DELETE FROM rl WHERE k=?', k); },
    },
    async sweep() { await db.batch([q('DELETE FROM kv WHERE exp>0 AND exp<?', Date.now()), q('DELETE FROM rl WHERE t<?', Date.now() - 7200e3)]); },
  };
}
module.exports = { d1Store, SCHEMA };
