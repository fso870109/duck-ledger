#!/usr/bin/env node
// 命令列記帳（給聊天記帳用）：以「裝置」身分加入同一個房間，和手機 App 共用同一本帳。
// 設定檔（含房間代碼與裝置權杖，權限 600）：LEDGER_PRIVATE_DIR/room.json，預設 /workspace/ledger-data/private
// 用法：
//   ledgerctl.mjs init  [--url https://duck-ledger.gokidsouting.workers.dev]   建立新房間，存設定檔（只需一次）
//   ledgerctl.mjs join  <房間代碼> [--url ...]                     加入既有房間
//   ledgerctl.mjs add   "房屋稅 六千五" [--date YYYY-MM-DD]       記一筆或多筆（15 類自動分類，可說「昨天」「11/25」）
//        一次多筆：add "午餐 120 咖啡 60 捷運 40"，或「午餐一百二 咖啡六十 還有 捷運四十」，或多個參數 add "午餐 120" "咖啡 60"
//        不確定時（有品項沒金額、重複、合計對不上…）預設不寫入、列出解析結果並結束(代碼 4)；確認無誤後加 --yes 才寫入；--dry 只預覽
//   ledgerctl.mjs due                                                列出待繳的固定支出（含逾期）
//   ledgerctl.mjs fixed                                              列出所有固定支出範本
//   ledgerctl.mjs paid  <範本名稱|id> [金額] [--date YYYY-MM-DD]     記錄「已繳」（記在到期日，並標記為該期已繳）
//   ledgerctl.mjs learn <品項> <分類名稱>                            教系統：以後這個品項歸這一類（全家共用）
//   ledgerctl.mjs cats                                               印出 15 個分類與說明
//   ledgerctl.mjs list  [--month YYYY-MM] [--limit 20]
//   ledgerctl.mjs del   <id前綴|last>                               刪除一筆
//   ledgerctl.mjs mirror                                             拉最新資料寫到 ledger.json（備份／離線查看）
//   ledgerctl.mjs report [--month YYYY-MM]                          月報表（對照上月、各分類）；report --year 2026 = 年報表
//   ledgerctl.mjs budget [set <總額> | cat <分類> <金額> | clear]   看／設定每月預算（兩支手機同步）；超支會標出來
//   ledgerctl.mjs split [--month YYYY-MM]                           誰花的、誰要補給誰（標 #私人 的不分攤）
//   ledgerctl.mjs goals | goal add <名稱> <目標金額> | goal save <名稱> <金額> [--out]   共同儲蓄目標
//   ledgerctl.mjs search <關鍵字 #標籤 @人 >500 100-300 …> [--all]  搜尋（預設只找本月，--all 全部期間）
//   ledgerctl.mjs export xlsx|csv|backup [路徑] [--month YYYY-MM|--all]  匯出 Excel／CSV／可還原的備份檔（mirror 也會順便存一份備份）
//   ledgerctl.mjs invite                                             印出邀請連結（含代碼；只在需要時使用）
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const P = require(path.join(here, '../public/parser.js'));
const RC = require(path.join(here, '../public/recur.js'));
const L = require(path.join(here, '../public/logic.js'));
const DIR = process.env.LEDGER_PRIVATE_DIR || '/workspace/ledger-data/private';
const CFG = path.join(DIR, 'room.json');
const CACHE = path.join(DIR, 'cache.json');
const MIRROR = process.env.LEDGER_MIRROR || '/workspace/ledger-data/ledger.json';
const DEFAULT_URL = 'https://duck-ledger.gokidsouting.workers.dev';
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
  const cache = rd(CACHE, { since: 0, entries: {}, docs: {} }); cache.docs = cache.docs || {};
  if (cache.rid !== cfg.rid) { cache.since = 0; cache.entries = {}; cache.docs = {}; cache.rid = cfg.rid; }
  const isDoc = (id) => /^[rkqbghs]_/.test(id); const store = (c) => (isDoc(c.id) ? cache.docs : cache.entries);
  const send = changes.map((c) => ({ ...c }));
  let res = await post(cfg.url, '/api/sync', { rid: cfg.rid, did: cfg.did, since: cache.since, changes: send, deviceName: BOT, v: 4 }, cfg.token);
  if (res.status === 401) throw new Error('房間權杖無效（可能被移除或伺服器金鑰變更），請重新 join');
  if (res.body.reset) { // 伺服器資料遺失：把快取的資料補傳
    res = await post(cfg.url, '/api/sync', { rid: cfg.rid, did: cfg.did, since: 0, changes: Object.values(cache.entries).concat(Object.values(cache.docs), send), deviceName: BOT, v: 4 }, cfg.token);
    cache.entries = {}; cache.docs = {};
  }
  for (const c of res.body.changes || []) { const st = store(c); const cur = st[c.id]; if (!cur || cur.u <= c.u) st[c.id] = c; }
  send.forEach((c) => { const st = store(c); if (!st[c.id] || st[c.id].u < c.u) st[c.id] = { ...c, r: res.body.rev }; });
  cache.since = res.body.rev; wr(CACHE, cache);
  return { cache, res };
}
function writeMirror(cache) {
  const entries = Object.values(cache.entries).filter((e) => !e.x).sort((a, b) => (a.d + a.t + a.u < b.d + b.t + b.u ? -1 : 1)).map((e) => ({ id: e.id, date: e.d, time: e.t, category: e.c, note: e.n, amount: e.a, by: e.by || '' }));
  fs.writeFileSync(MIRROR, JSON.stringify({ _note: '鏡像備份：資料以雲端房間為準（ledgerctl.mjs mirror 更新）', entries }, null, 1), { mode: 0o600 });
  return entries.length;
}
const docsOf = (cache, k) => Object.values(cache.docs || {}).filter((d) => d.id[0] === k && !d.x).map((d) => { try { return Object.assign(JSON.parse(d.j), { id: d.id }); } catch { return null; } }).filter(Boolean);
const docOne = (cache, id) => { const d = (cache.docs || {})[id]; if (!d || d.x) return null; try { return JSON.parse(d.j); } catch { return null; } };
const learnedOf = (cache) => docsOf(cache, 'k').filter((x) => x.w && x.c);
const hash36 = (str) => { let h = 5381; for (const ch of String(str).toLowerCase()) h = ((h * 33) ^ ch.codePointAt(0)) >>> 0; return h.toString(36); };
const today = () => nowTW().toISOString().slice(0, 10);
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
    const cfg = needCfg(); const forced = flag('date'); const yes = args.includes('--yes'); const dry = args.includes('--dry');
    const text = args.filter((a) => a !== '--yes' && a !== '--dry').join(' ').trim();
    const { cache: c0 } = await sync(cfg); // 先拉最新的「分類記憶」
    const r = P.parse(text, { today: today(), learned: learnedOf(c0) });
    if (r.error) { console.error('解析失敗：' + r.error + '（格式：品項 金額，例如「午餐 120」；一次多筆：「午餐 120 咖啡 60」）'); process.exit(3); }
    if (dry || (r.uncertain && !yes)) {
      console.log((dry ? '【預覽，沒有寫入】' : '【有不確定的地方，沒有寫入】') + '解析成 ' + r.items.length + ' 筆：');
      r.items.forEach((it, i) => console.log(`  ${i + 1}. ${it.category}｜${it.note}｜- ${money(it.amount)}${it.date ? '｜' + it.date : ''}${it.warn ? '｜⚠ ' + it.warn.join(',') : ''}`));
      (r.warn || []).forEach((w) => console.log('  ⚠ ' + w.text));
      if (r.uncertain && !dry) console.log('確認無誤後，在同一句後面加 --yes 才會寫入（有缺金額的品項不會被寫入）。');
      process.exit(dry ? 0 : 4);
    }
    const t = nowTW(); const hm = pad(t.getUTCHours()) + ':' + pad(t.getUTCMinutes());
    const base = Date.now();
    const changes = r.items.map((it, i) => ({ id: uid() + i, d: forced || it.date || t.toISOString().slice(0, 10), t: hm, c: it.category, n: it.note, a: it.amount, by: BOT, u: base + i }));
    const { res } = await sync(cfg, changes);
    if (res.body.accepted < changes.length) console.error('警告：只有 ' + res.body.accepted + '/' + changes.length + ' 筆被伺服器接受');
    changes.forEach((c) => console.log(`已記：${c.d.slice(5).replace('-', '/')} ${c.t}｜${c.c}｜${c.n}｜- ${money(c.a)}｜id ${c.id.slice(-6)}`));
    const cache = rd(CACHE, { entries: {} });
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
  } else if (cmd === 'cats') {
    P.CATS.forEach((c) => console.log(c));
  } else if (cmd === 'learn') {
    const cfg = needCfg(); const [w, c] = args; if (!w || !P.CATS.includes(c)) { console.error('用法：learn <品項> <分類>；分類必須是：' + P.CATS.join('、')); process.exit(3); }
    const { cache } = await sync(cfg); const id = 'k_' + hash36(w); const old = cache.docs[id];
    await sync(cfg, [{ id, u: Math.max(Date.now(), old ? old.u + 1 : 0), j: JSON.stringify({ w, c }) }]); console.log(`已記住：「${w}」→ ${c}（全家共用）`);
  } else if (cmd === 'fixed' || cmd === 'due') {
    const cfg = needCfg(); const { cache } = await sync(cfg); const ts = docsOf(cache, 'r'); const live = Object.values(cache.entries).filter((e) => !e.x);
    if (cmd === 'fixed') {
      if (!ts.length) console.log('還沒有固定支出。到 App「我的 → 固定支出」從建議範本加入。');
      ts.forEach((t) => console.log(`${t.on && RC.valid(t) ? '●' : '○'} ${t.n}｜${t.c}｜${RC.describe(t)}｜${t.a ? money(t.a) : '金額未設'}｜id ${t.id.slice(-6)}`));
    } else {
      const l = RC.dueList(ts, live, today());
      if (!l.length) console.log('目前沒有待繳項目。');
      l.forEach((x) => console.log(`${x.due.slice(5).replace('-', '/')}｜${x.t.n}｜${x.overdue ? '已逾期 ' + -x.days + ' 天' : x.days === 0 ? '今天到期' : x.days + ' 天後到期'}｜${x.t.a ? money(x.t.a) : '金額未設'}｜id ${x.t.id.slice(-6)}`));
    }
  } else if (cmd === 'paid') {
    const cfg = needCfg(); const forced = flag('date'); const key = args.shift(); const amt = args.length ? Number(String(args[0]).replace(/,/g, '')) : null;
    const { cache } = await sync(cfg); const ts = docsOf(cache, 'r'); const live = Object.values(cache.entries).filter((e) => !e.x);
    const t = ts.find((x) => x.id.endsWith(key || '#') || x.n === key) || ts.find((x) => key && x.n.includes(key));
    if (!t) { console.error('找不到這個固定支出：' + key + '（先用 fixed 查看）'); process.exit(3); }
    const due = forced || (RC.dueList([{ ...t, on: true }], live, today())[0] || {}).due;
    if (!due) { console.error('這個固定支出目前沒有待繳的期別'); process.exit(3); }
    const a = amt || t.a; if (!(a > 0)) { console.error('請提供金額，例如：paid ' + t.n + ' 6500'); process.exit(3); }
    const now = nowTW(); const e = { id: uid(), d: due, t: due === today() ? pad(now.getUTCHours()) + ':' + pad(now.getUTCMinutes()) : '12:00', c: t.c, n: t.n, a, by: BOT, u: Date.now(), rt: t.id, dd: due };
    await sync(cfg, [e]); console.log(`已記（已繳）：${due.slice(5).replace('-', '/')}｜${e.c}｜${e.n}｜- ${money(a)}｜id ${e.id.slice(-6)}`);
    writeMirror(rd(CACHE, { entries: {} }));
  } else if (cmd === 'report') {
    const cfg = needCfg(); const { cache } = await sync(cfg); const es = Object.values(cache.entries).filter((e) => !e.x); const yr = flag('year');
    if (yr) {
      const y = L.yearReport(es, Number(yr), P.CATS, today()); console.log(`${yr} 年：總支出 ${money(y.total)}｜${y.count} 筆｜平均每月 ${money(Math.round(y.avg))}｜最高 ${y.maxMonth || '—'} 月${y.change === null ? '' : `｜較去年 ${y.change > 0 ? '+' : ''}${Math.round(y.change)}%`}`);
      y.months.forEach((v, i) => { if (v) console.log(`  ${i + 1} 月  ${money(v)}（${y.counts[i]} 筆）`); }); y.byCat.forEach((c) => console.log(`  ${c.name}  ${money(c.amount)}（${c.pct.toFixed(1)}%）`));
    } else {
      const mo = flag('month', today().slice(0, 7)); const m = L.monthReport(es, mo, P.CATS);
      console.log(`${mo}：總支出 ${money(m.total)}｜${m.count} 筆｜${m.change === null ? '上月無資料' : `較上月 ${m.change > 0 ? '▲' : '▼'}${Math.abs(Math.round(m.change))}%（${money(m.prevTotal)}）`}｜有花錢 ${m.activeDays}/${m.days} 天`);
      m.byCat.forEach((c) => console.log(`  ${c.name}  ${money(c.amount)}（${c.pct.toFixed(1)}%）｜上月 ${money(c.prev)} ${c.diff > 0 ? '▲' : c.diff < 0 ? '▼' : ''}${c.diff ? money(Math.abs(c.diff)) : ''}`));
      if (m.byPerson.length) console.log('  誰花的：' + m.byPerson.map((p) => `${p.name} ${money(p.amount)}`).join('、'));
      const b = L.budgetStat(es, docOne(cache, 'b_main'), mo, today()); if (b.total) console.log(`  預算：${money(b.total.spent)} / ${money(b.total.limit)}（${Math.round(b.total.pct)}%）${b.total.left < 0 ? '⚠ 超支 ' + money(-b.total.left) : '剩 ' + money(b.total.left)}`);
    }
  } else if (cmd === 'budget') {
    const cfg = needCfg(); const { cache } = await sync(cfg); const old = cache.docs['b_main']; const cur = docOne(cache, 'b_main') || { t: 0, c: {} }; const sub = args.shift();
    const put = async (o) => { const empty = !(o.t > 0) && !Object.keys(o.c).length; await sync(cfg, [empty ? { id: 'b_main', u: Math.max(Date.now(), old ? old.u + 1 : 0), x: 1 } : { id: 'b_main', u: Math.max(Date.now(), old ? old.u + 1 : 0), j: JSON.stringify(o) }]); };
    if (sub === 'set') { const t = Number(String(args[0]).replace(/,/g, '')); if (!(t > 0)) { console.error('用法：budget set <每月總額>'); process.exit(3); } cur.t = Math.round(t); await put(cur); console.log('已設定每月總預算 ' + money(cur.t)); }
    else if (sub === 'cat') { const n = args[0], v = Number(String(args[1]).replace(/,/g, '')); if (!P.CATS.includes(n)) { console.error('分類必須是：' + P.CATS.join('、')); process.exit(3); } if (v > 0) cur.c[n] = Math.round(v); else delete cur.c[n]; await put(cur); console.log(v > 0 ? `已設定「${n}」每月預算 ${money(v)}` : `已移除「${n}」的預算`); }
    else if (sub === 'clear') { await put({ t: 0, c: {} }); console.log('已清除預算'); }
    else { const b = L.budgetStat(Object.values(cache.entries).filter((e) => !e.x), docOne(cache, 'b_main'), today().slice(0, 7), today()); if (!b.has) console.log('還沒有設定預算。budget set 30000'); else { if (b.total) console.log(`總預算：${money(b.total.spent)} / ${money(b.total.limit)}（${Math.round(b.total.pct)}%）${b.total.left < 0 ? '⚠ 已超支 ' + money(-b.total.left) : '，剩 ' + money(b.total.left) + (b.total.perDay ? '，每天可花 ' + money(Math.round(b.total.perDay)) : '')}`); b.cats.forEach((c) => console.log(`  ${c.name}：${money(c.spent)} / ${money(c.limit)}（${Math.round(c.pct)}%）${c.level === 2 ? ' ⚠ 超支' : c.level === 1 ? ' 快用完' : ''}`)); } }
  } else if (cmd === 'split') {
    const cfg = needCfg(); const { cache } = await sync(cfg); const mo = flag('month', today().slice(0, 7)); const cf = docOne(cache, 's_conf') || {};
    const sp = L.splitCalc(Object.values(cache.entries).filter((e) => !e.x), mo, { w: cf.w, names: cf.names || [], ex: '私人' });
    console.log(`${mo}：共同支出 ${money(sp.shared)}｜私人（不分攤）${money(sp.priv)}`); sp.people.forEach((p) => console.log(`  ${p.name}：付了 ${money(p.paid)}｜應分攤 ${money(Math.round(p.share))}｜${p.bal >= 0 ? '多付' : '少付'} ${money(Math.abs(Math.round(p.bal)))}`));
    console.log(sp.transfers.length ? sp.transfers.map((t) => `→ ${t.from} 補給 ${t.to} ${money(t.amt)}`).join('\n') : '→ 不需要互相補');
    const st = docOne(cache, 's_m' + mo.replace('-', '')); if (st) console.log('（這個月已標示結清）');
  } else if (cmd === 'goals' || cmd === 'goal') {
    const cfg = needCfg(); const { cache } = await sync(cfg); const gs = docsOf(cache, 'g'); const dep = (gid) => docsOf(cache, 'h').filter((h) => h.g === gid); const sub = cmd === 'goal' ? args.shift() : 'list';
    if (sub === 'add') { const n = args[0], t = Number(String(args[1]).replace(/,/g, '')); if (!n || !(t > 0)) { console.error('用法：goal add <名稱> <目標金額>'); process.exit(3); } const id = 'g_' + uid().slice(-8); await sync(cfg, [{ id, u: Date.now(), j: JSON.stringify({ n, t: Math.round(t), dl: flag('by', '') }) }]); console.log(`已建立目標「${n}」${money(t)}`); }
    else if (sub === 'save') { const g = gs.find((x) => x.n === args[0]) || gs.find((x) => x.n.includes(args[0] || '\u0000')); const a = Number(String(args[1]).replace(/,/g, '')); if (!g || !(a > 0)) { console.error('用法：goal save <目標名稱> <金額> [--out]；先用 goals 查看'); process.exit(3); } const out = args.includes('--out'); await sync(cfg, [{ id: 'h_' + g.id.slice(2) + '_' + uid().slice(-6), u: Date.now(), j: JSON.stringify({ g: g.id, a: out ? -a : a, by: BOT, d: today(), n: '' }) }]); const s = L.goalStat(g, dep(g.id).concat([{ a: out ? -a : a }]), today()); console.log(`${out ? '取出' : '存入'} ${money(a)}：「${g.n}」${money(s.saved)} / ${money(s.target)}（${Math.round(s.pct)}%）${s.done ? ' 🎉 達成！' : ''}`); }
    else { if (!gs.length) console.log('還沒有儲蓄目標。goal add 全家旅行 60000'); gs.forEach((g) => { const s = L.goalStat(g, dep(g.id), today()); console.log(`${s.done ? '✔' : '○'} ${g.n}：${money(s.saved)} / ${money(s.target)}（${Math.round(s.pct)}%）${s.done ? '' : '還差 ' + money(s.left) + (s.perMonth ? '，每月存 ' + money(s.perMonth) + ' 可在 ' + g.dl + ' 達成' : '')}${s.byPerson.length ? '｜' + s.byPerson.map((p) => p.name + ' ' + money(p.amount)).join('、') : ''}`); }); }
  } else if (cmd === 'search') {
    const cfg = needCfg(); const all = args.includes('--all'); const q = args.filter((a) => a !== '--all').join(' '); const { cache } = await sync(cfg); const o = L.parseQuery(q); const mo = today().slice(0, 7);
    const l = Object.values(cache.entries).filter((e) => !e.x && (all || e.d.startsWith(mo)) && L.matchEntry(e, o)).sort((a, b) => (a.d + a.t < b.d + b.t ? 1 : -1));
    l.slice(0, 50).forEach((e) => console.log(`${e.d.slice(5).replace('-', '/')}｜${e.c}｜${e.n}｜- ${money(e.a)}｜${e.by || ''}｜id ${e.id.slice(-6)}`)); console.log(`—— ${all ? '全部期間' : mo} 符合 ${l.length} 筆，合計 ${money(l.reduce((s, e) => s + e.a, 0))}`);
  } else if (cmd === 'export') {
    const cfg = needCfg(); const kind = args.shift() || 'xlsx'; const mo = flag('month', ''); const all = args.includes('--all') || !mo; const { cache } = await sync(cfg); const es = Object.values(cache.entries).filter((e) => !e.x && (all || e.d.startsWith(mo)));
    const out = args.find((a) => !a.startsWith('--')) || path.join(DIR, '..', 'export-' + today() + (kind === 'backup' ? '.json' : '.' + kind));
    if (kind === 'xlsx') fs.writeFileSync(out, L.xlsx(L.sheets(es, P.CATS))); else if (kind === 'csv') fs.writeFileSync(out, L.csv(es)); else if (kind === 'backup') fs.writeFileSync(out, JSON.stringify(L.backup({ entries: cache.entries, docs: cache.docs, name: BOT }))); else { console.error('格式：xlsx | csv | backup'); process.exit(3); }
    fs.chmodSync(out, 0o600); console.log(`已匯出 ${es.length} 筆 → ${out}`);
  } else if (cmd === 'mirror') {
    const cfg = needCfg(); const { cache } = await sync(cfg); console.log('已寫入 ' + MIRROR + '：' + writeMirror(cache) + ' 筆'); const bd = process.env.LEDGER_BACKUP_DIR || path.join(path.dirname(MIRROR), 'backups'); fs.mkdirSync(bd, { recursive: true, mode: 0o700 }); const bf = path.join(bd, 'ledger-backup-' + today() + '.json'); fs.writeFileSync(bf, JSON.stringify(L.backup({ entries: cache.entries, docs: cache.docs, name: BOT })), { mode: 0o600 }); fs.readdirSync(bd).filter((f) => /^ledger-backup-.*\.json$/.test(f)).sort().slice(0, -14).forEach((f) => fs.unlinkSync(path.join(bd, f))); console.log('可還原的備份檔（最近 14 份）：' + bf + '（App「我的 → 還原備份」可直接選這個檔）');
  } else if (cmd === 'invite') {
    const cfg = needCfg(); console.log(cfg.url + '/?room=' + cfg.code);
  } else { console.error(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 13).join('\n')); process.exit(1); }
} catch (e) { console.error(e.message); process.exit(1); }
