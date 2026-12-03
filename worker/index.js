/* 小鴨家庭記帳本：Cloudflare Worker 入口
   - 靜態檔：Workers Assets（不算 Worker 請求、不吃每日 10 萬次額度）；只有 /api/*、/ws、/healthz、/m/* 會進到這支程式
   - 資料：D1（lib/d1store.js）
   - 即時同步：每個房間一個 Durable Object（SQLite 後端、WebSocket Hibernation API）；只負責推播「有新版本」
   - 密碼雜湊（scrypt，一次要幾十毫秒 CPU）：丟給 Hasher Durable Object 做——免費方案的 Worker 每次請求 CPU 只有 10ms，DO 是 30 秒 */
import { DurableObject } from 'cloudflare:workers';
import { createCore } from '../lib/core.js';
import { createMailer } from '../lib/mailer.js';
import { d1Store } from '../lib/d1store.js';
import { SCHEMA } from '../lib/d1store.js';
import { hashPw, checkPw } from '../lib/accounts.js';

const J = (status, obj) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
let CORE = null, READY = null;

function getCore(env) {
  if (CORE) return CORE;
  const roomStub = (r) => env.ROOM.get(env.ROOM.idFromName(r));
  const hasher = () => env.HASHER.get(env.HASHER.idFromName('h' + Math.floor(Math.random() * 4)));
  CORE = createCore({
    env, secret: env.SYNC_SECRET,
    store: d1Store(env.DB), mailer: createMailer(env),
    hub: { notify: (r, rev) => roomStub(r).notify(rev), closeRoom: (r) => roomStub(r).closeAll(), kick: (r, did) => roomStub(r).kick(did) },
    pw: { hash: (p) => hasher().hash(p), check: (p, s) => hasher().check(p, s) },
  });
  return CORE;
}
async function ensureSchema(env) {
  if (!READY) READY = env.DB.prepare('SELECT 1 AS x FROM rooms LIMIT 1').first().catch(() => env.DB.batch(SCHEMA.map((s) => env.DB.prepare(s)))).catch((e) => { READY = null; throw e; });
  return READY;
}

export default {
  async fetch(request, env, ctx) {
    try {
      const url = new URL(request.url);
      if (url.pathname === '/healthz') return new Response('ok');
      if (url.pathname === '/') { /* 首頁不需要資料庫，先放行 */ return env.ASSETS.fetch(new Request(new URL('/index.html', url), request)); }
      if (!env.SYNC_SECRET || env.SYNC_SECRET.length < 16) return J(500, { error: 'not_configured' });
      await ensureSchema(env);
      const core = getCore(env);
      const ip = request.headers.get('cf-connecting-ip') || '';
      if (url.pathname === '/ws') {
        if (request.headers.get('upgrade') !== 'websocket') return new Response('expected websocket', { status: 426 });
        const a = await core.wsAuth(url, Object.fromEntries(request.headers));
        if (!a) return new Response('unauthorized', { status: 401 });
        return env.ROOM.get(env.ROOM.idFromName(a.r)).fetch(request);
      }
      if (url.pathname.startsWith('/api/')) return await core.api(request, url, { ip, waitUntil: (p) => ctx.waitUntil(p) });
      const m = url.pathname.match(/^\/m\/([A-Za-z0-9-]{12,16})\.webmanifest$/);
      if (m) {
        const code = core.cleanCode(m[1]);
        const mf = await (await env.ASSETS.fetch(new Request(new URL('/manifest.webmanifest', url)))).json();
        mf.start_url = code ? '/?room=' + code : '/'; mf.id = mf.start_url;
        return new Response(JSON.stringify(mf), { headers: { 'content-type': 'application/manifest+json; charset=utf-8', 'cache-control': 'no-store' } });
      }
      return env.ASSETS.fetch(request);
    } catch (e) {
      console.error('[worker]', e && e.stack || e);
      return J(500, { error: 'server' });
    }
  },
  async scheduled(event, env, ctx) {
    await ensureSchema(env);
    ctx.waitUntil(getCore(env).maintenance().catch((e) => console.error('[cron]', e && e.message)));
  },
};

/* 一個房間一個 Durable Object：接 WebSocket（Hibernation：沒有訊息時不計運算時間）、收到 notify 就廣播 */
export class Room extends DurableObject {
  async fetch(request) {
    if (request.headers.get('upgrade') !== 'websocket') return new Response('expected websocket', { status: 426 });
    const did = new URL(request.url).searchParams.get('did') || '';
    const pair = new WebSocketPair(); const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server, [did]);
    server.send(JSON.stringify({ type: 'hello' }));
    return new Response(null, { status: 101, webSocket: client });
  }
  async notify(rev) { const msg = JSON.stringify({ type: 'rev', rev }); for (const ws of this.ctx.getWebSockets()) { try { ws.send(msg); } catch (e) {} } }
  async kick(did) { for (const ws of this.ctx.getWebSockets(did)) { try { ws.close(4001, 'revoked'); } catch (e) {} } }
  async closeAll() { for (const ws of this.ctx.getWebSockets()) { try { ws.close(4002, 'deleted'); } catch (e) {} } }
  webSocketMessage() {}
  webSocketClose(ws, code) { try { ws.close(code >= 1000 && code < 5000 && ![1005, 1006, 1015].includes(code) ? code : 1000); } catch (e) {} }
  webSocketError(ws) { try { ws.close(1011); } catch (e) {} }
}

/* 密碼雜湊專用：DO 單次請求的 CPU 上限是 30 秒（Worker 免費方案是 10ms，放不下 scrypt） */
export class Hasher extends DurableObject {
  async hash(pw) { return hashPw(pw); }
  async check(pw, stored) { return checkPw(pw, stored); }
}
