/* 測試用：只實作 server.js 用到的 redis 指令，讓 redisStore 這條路徑也能在沒有 Redis 的機器上跑測試 */
const hs = new Map(), ss = new Map(), kvs = new Map();
const H = (k) => { if (!hs.has(k)) hs.set(k, new Map()); return hs.get(k); };
const S = (k) => { if (!ss.has(k)) ss.set(k, new Set()); return ss.get(k); };
const client = {
  on() {}, async connect() {},
  async hSetNX(k, f, v) { const h = H(k); if (h.has(f)) return 0; h.set(f, String(v)); return 1; },
  async sAdd(k, v) { S(k).add(v); return 1; }, async sRem(k, v) { S(k).delete(v); return 1; }, async sMembers(k) { return [...S(k)]; }, async sCard(k) { return S(k).size; },
  async exists(k) { return hs.has(k) || kvs.has(k) ? 1 : 0; },
  async hGetAll(k) { return Object.fromEntries(H(k)); },
  async hSet(k, a, b) { const h = H(k); if (typeof a === 'object') for (const [f, v] of Object.entries(a)) h.set(f, String(v)); else h.set(a, String(b)); return 1; },
  async hGet(k, f) { return H(k).get(f) ?? null; },
  async hmGet(k, fs) { return fs.map((f) => H(k).get(f) ?? null); },
  async hIncrBy(k, f, n) { const v = Number(H(k).get(f) || 0) + n; H(k).set(f, String(v)); return v; },
  async hLen(k) { return H(k).size; },
  async del(ks) { for (const k of [].concat(ks)) { hs.delete(k); kvs.delete(k); } return 1; },
  async get(k) { const x = kvs.get(k); if (!x) return null; if (x.exp && x.exp < Date.now()) { kvs.delete(k); return null; } return x.v; },
  async set(k, v, o) { kvs.set(k, { v, exp: o && o.EX ? Date.now() + o.EX * 1000 : 0 }); return 'OK'; },
};
module.exports = { createClient: () => client };
