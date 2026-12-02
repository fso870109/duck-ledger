#!/usr/bin/env node
// 命令列記帳（給聊天記帳用）：以「裝置」身分加入同一個房間，和手機 App 共用同一本帳。
// 設定檔（含房間代碼與裝置權杖，權限 600）：LEDGER_PRIVATE_DIR/room.json，預設 /workspace/ledger-data/private
// 用法：
//   ledgerctl.mjs init  [--url https://duck-ledger.onrender.com]   建立新房間，存設定檔（只需一次）
//   ledgerctl.mjs join  <房間代碼> [--url ...]                     加入既有房間
//   ledgerctl.mjs add   "午餐 120"  [--date YYYY-MM-DD]            記一筆或多筆（可說「昨天」「11/25」）
//   ledgerctl.mjs list  [--month YYYY-MM] [--limit 20]
//   ledgerctl.mjs del   <id前綴|last>                               刪除一筆
//   ledgerctl.mjs mirror                                             拉最新資料寫到 ledger.json（備份／離線查看）
//   ledgerctl.mjs invite                                             印出邀請連結（含代碼；只在需要時使用）
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const P = require(path.join(here, '../public/parser.js'));
const DIR = process.env.LEDGER_PRIVATE_DIR || '/workspace/ledger-data/private';
const CFG = path.join(DIR, 'room.json');
const CACHE = path.join(DIR, 'cache.json');
const MIRROR = process.env.LEDGER_MIRROR || '/workspace/ledger-data/ledger.json';
const DEFAULT_URL = 'https://duck-ledger.onrender.com';
const BOT = '聊天記帳';

const args = process.argv.slice(2); const cmd = args.shift();
const flag = (n, d) => { const i = args.indexOf('--' + n); if (i < 0) return d; const v = args[i + 1]; args.splice(i, 2); return v; };
const wr = (f, o) => { fs.mkdirSync(DIR, { recursive: true, mode: 0o700 }); fs.writeFileSync(f, JSON.stringify(o, null, 1), { mode: 0o600 }); fs.chmodSync(f, 0o600); };
const rd = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pad = (n) => String(n).padStart(2, '0');
const nowTW = () => new Date(Date.now() + 8 * 3600e3);
const money = (n) => '$' + Number(n).toLocaleString('en-US');

async function post(url, p, body, token, tries = 5) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url + p, { method: 'POST', headers: { 'content-type': 'application/json', authorization: token ? 'Bearer ' + token : '' }, body: JSON.stringify(body), signal: AbortSignal.timeout(45000) });
      const j = await r.json().catch(() => ({}));
      if (r.status >= 500 || r.status === 502 || r.status === 503) throw new Error('http ' + r.status + '（伺服器可能在喚醒）');
      return { status: r.status, body: j };
    } catch (e) { last = e; if (i < tries - 1) await sleep(5000 * (i + 1)); }
  }
  throw new Error('連線失敗：' + (last && last.message));
}
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

async function sync(cfg, changes = []) {
  const cache = rd(CACHE, { since: 0, entries: {} });
  if (cache.rid !== cfg.rid) { cache.since = 0; cache.entries = {}; cache.rid = cfg.rid; }
  const send = changes.map((c) => ({ ...c }));
  let res = await post(cfg.url, '/api/sync', { rid: cfg.rid, did: cfg.did, since: cache.since, changes: send, deviceName: BOT }, cfg.token);
  if (res.status === 401) throw new Error('房間權杖無效（可能被移除或伺服器金鑰變更），請重新 join');
  if (res.body.reset) { // 伺服器資料遺失：把快取的資料補傳
    res = await post(cfg.url, '/api/sync', { rid: cfg.rid, did: cfg.did, since: 0, changes: Object.values(cache.entries).concat(send), deviceName: BOT }, cfg.token);
    cache.entries = {};
  }
  for (const c of res.body.changes || []) { const cur = cache.entries[c.id]; if (!cur || cur.u <= c.u) cache.entries[c.id] = c; }
  send.forEach((c) => { if (!cache.entries[c.id] || cache.entries[c.id].u < c.u) cache.entries[c.id] = { ...c, r: res.body.rev }; });
  cache.since = res.body.rev; wr(CACHE, cache);
  return { cache, res };
}
function writeMirror(cache) {
  const entries = Object.values(cache.entries).filter((e) => !e.x).sort((a, b) => (a.d + a.t + a.u < b.d + b.t + b.u ? -1 : 1)).map((e) => ({ id: e.id, date: e.d, time: e.t, category: e.c, note: e.n, amount: e.a, by: e.by || '' }));
  fs.writeFileSync(MIRROR, JSON.stringify({ _note: '鏡像備份：資料以雲端房間為準（ledgerctl.mjs mirror 更新）', entries }, null, 1), { mode: 0o600 });
  return entries.length;
}
function needCfg() { const c = rd(CFG, null); if (!c) { console.error('尚未設定房間：先執行 init 或 join'); process.exit(2); } return c; }

try {
  if (cmd === 'init' || cmd === 'join') {
    const url = (flag('url', DEFAULT_URL) || DEFAULT_URL).replace(/\/$/, '');
    if (fs.existsSync(CFG) && !flag('force')) { console.error('已有設定檔 ' + CFG + '（加 --force 覆蓋）'); process.exit(2); }
    const r = cmd === 'init' ? await post(url, '/api/room/create', { deviceName: BOT }) : await post(url, '/api/room/join', { code: args[0], deviceName: BOT });
    if (r.status !== 200) { console.error('失敗：', r.status, JSON.stringify(r.body)); process.exit(1); }
    wr(CFG, { url, code: r.body.code, rid: r.body.rid, did: r.body.did, token: r.body.token, created: new Date().toISOString() });
    console.log('房間已設定，設定檔：' + CFG + '（權限 600，內含代碼與權杖，請勿貼出）');
  } else if (cmd === 'add') {
    const cfg = needCfg(); const text = args.join(' ').trim(); const forced = flag('date');
    const r = P.parse(text.replace(/--date.*/, ''), { today: nowTW().toISOString().slice(0, 10) });
    if (r.error) { console.error('解析失敗：' + r.error + '（格式：品項 金額，例如「午餐 120」）'); process.exit(3); }
    const t = nowTW(); const hm = pad(t.getUTCHours()) + ':' + pad(t.getUTCMinutes());
    const base = Date.now();
    const changes = r.items.map((it, i) => ({ id: uid() + i, d: forced || it.date || t.toISOString().slice(0, 10), t: hm, c: it.category, n: it.note, a: it.amount, by: BOT, u: base + i }));
    const { res } = await sync(cfg, changes);
    if (res.body.accepted < changes.length) console.error('警告：只有 ' + res.body.accepted + '/' + changes.length + ' 筆被伺服器接受');
    changes.forEach((c) => console.log(`已記：${c.d.slice(5).replace('-', '/')} ${c.t}｜${c.c}｜${c.n}｜- ${money(c.a)}｜id ${c.id.slice(-6)}`));
    const m = c => c.d.slice(0, 7); const cache = rd(CACHE, { entries: {} });
    const mo = changes[0].d.slice(0, 7); const tot = Object.values(cache.entries).filter((e) => !e.x && e.d.startsWith(mo)).reduce((s, e) => s + e.a, 0);
    console.log(`${mo} 月累計：${money(tot)}`);
    writeMirror(cache);
  } else if (cmd === 'list') {
    const cfg = needCfg(); const mo = flag('month', nowTW().toISOString().slice(0, 7)); const lim = Number(flag('limit', '20'));
    const { cache } = await sync(cfg);
    const all = Object.values(cache.entries).filter((e) => !e.x && e.d.startsWith(mo)).sort((a, b) => (a.d + a.t < b.d + b.t ? 1 : -1));
    all.slice(0, lim).forEach((e) => console.log(`${e.d.slice(5).replace('-', '/')} ${e.t}｜${e.c}｜${e.n}｜- ${money(e.a)}｜${e.by || ''}｜id ${e.id.slice(-6)}`));
    const by = {}; all.forEach((e) => { by[e.c] = (by[e.c] || 0) + e.a; });
    console.log(`—— ${mo} 共 ${all.length} 筆，合計 ${money(all.reduce((s, e) => s + e.a, 0))}｜` + Object.entries(by).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${money(v)}`).join('、'));
    writeMirror(cache);
  } else if (cmd === 'del') {
    const cfg = needCfg(); const { cache } = await sync(cfg); const key = args[0];
    const list = Object.values(cache.entries).filter((e) => !e.x).sort((a, b) => (a.u < b.u ? 1 : -1));
    const e = key === 'last' ? list[0] : list.find((x) => (x.id.endsWith(key) || x.id.startsWith(key)));
    if (!e) { console.error('找不到這筆'); process.exit(3); }
    await sync(cfg, [{ ...e, x: 1, u: Math.max(Date.now(), e.u + 1) }]);
    console.log(`已刪除：${e.d} ${e.n} - ${money(e.a)}`); writeMirror(rd(CACHE, { entries: {} }));
  } else if (cmd === 'mirror') {
    const cfg = needCfg(); const { cache } = await sync(cfg); console.log('已寫入 ' + MIRROR + '：' + writeMirror(cache) + ' 筆');
  } else if (cmd === 'invite') {
    const cfg = needCfg(); console.log(cfg.url + '/?room=' + cfg.code);
  } else { console.error(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 13).join('\n')); process.exit(1); }
} catch (e) { console.error(e.message); process.exit(1); }
