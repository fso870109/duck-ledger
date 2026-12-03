'use strict';
/* 記憶體儲存：本機測試與 Node 版使用（重啟即清空） */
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
function memRL() {
  const hits = new Map();
  const t = setInterval(() => { const n = Date.now(); for (const [k, b] of hits) if (n - b.t > 7200e3) hits.delete(k); }, 600e3); if (t.unref) t.unref();
  return {
    async hit(k, win) { const n = Date.now(); let b = hits.get(k); if (!b || n - b.t > win) { b = { t: n, n: 0 }; hits.set(k, b); } b.n++; return b.n; },
    async peek(k, win) { const b = hits.get(k); return b && Date.now() - b.t <= win ? b.n : 0; },
    async clear(k) { hits.delete(k); },
  };
}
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
    rl: memRL(),
  };
}
module.exports = { memoryStore };
