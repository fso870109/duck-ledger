/* 小鴨家庭記帳本 — 前端（離線優先、房間同步、語音記帳） */
(function () {
  'use strict';
  const P = window.DuckParser;
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const CATS = [
    { name: '餐飲美食', color: '#FE9F30', icon: 'cat_fork', rec: 'rec_fork' },
    { name: '交通出行', color: '#5FACFA', icon: 'cat_car', rec: 'cat_car' },
    { name: '生活購物', color: '#7BBF6C', icon: 'cat_house', rec: 'rec_cart' },
    { name: '娛樂休閒', color: '#9D89D4', icon: 'cat_game', rec: 'cat_game' },
    { name: '其他支出', color: '#5CCAC3', icon: 'cat_dots', rec: 'cat_dots' },
  ];
  const catIdx = (n) => { const i = CATS.findIndex((c) => c.name === n); return i < 0 ? 4 : i; };
  const money = (n) => '$' + (Math.round(n * 100) / 100).toLocaleString('en-US');
  const pad2 = (n) => String(n).padStart(2, '0');
  const ymd = (d) => d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  const hm = (d) => pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  const todayStr = () => ymd(new Date());
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const fmtCode = (c) => String(c || '').replace(/(.{4})(?=.)/g, '$1-');

  /* ---------- 狀態 ---------- */
  const LS = 'duck.ledger.v1';
  let S;
  try { S = JSON.parse(localStorage.getItem(LS) || 'null'); } catch (e) { S = null; }
  S = Object.assign({ room: null, name: '', entries: {}, since: 0, dirty: {}, set: {}, welcomed: false }, S || {});
  S.set = Object.assign({ readback: true, auto: 3, cont: false, cmd: true }, S.set || {});
  let saveT = 0;
  const save = () => { clearTimeout(saveT); saveT = setTimeout(() => { try { localStorage.setItem(LS, JSON.stringify(S)); } catch (e) {} }, 60); };
  const saveNow = () => { try { localStorage.setItem(LS, JSON.stringify(S)); } catch (e) {} };
  const ui = { view: 'home', month: todayStr().slice(0, 7), q: '', sync: 'off', syncMsg: '', devices: null };
  window.__duck = { S, ui }; // 測試用

  const live = () => Object.values(S.entries).filter((e) => !e.x);
  const monthsList = () => { const set = new Set(live().map((e) => e.d.slice(0, 7))); set.add(todayStr().slice(0, 7)); return [...set].sort().reverse(); };
  const prevMonthOf = (m) => { let [y, mm] = m.split('-').map(Number); mm -= 1; if (mm === 0) { mm = 12; y -= 1; } return y + '-' + pad2(mm); };
  const mLabel = (m) => { const cur = todayStr().slice(0, 7); if (m === cur) return '本月'; const [y, mm] = m.split('-'); return (y !== cur.slice(0, 4) ? y + '年' : '') + Number(mm) + '月'; };
  const byTime = (a, b) => (a.d + a.t + a.u < b.d + b.t + b.u ? 1 : -1);

  function calc(month) {
    const all = live();
    const sum = (l) => l.reduce((s, e) => s + e.a, 0);
    const cur = all.filter((e) => e.d.startsWith(month));
    const prev = all.filter((e) => e.d.startsWith(prevMonthOf(month)));
    const total = sum(cur), prevTotal = sum(prev);
    const change = prevTotal > 0 ? ((total - prevTotal) / prevTotal) * 100 : null;
    const byCat = CATS.map((c, i) => { const amount = sum(cur.filter((e) => catIdx(e.c) === i)); return Object.assign({}, c, { amount, pct: total > 0 ? (amount / total) * 100 : 0, i }); });
    const ranked = byCat.slice(0, 4).sort((a, b) => b.amount - a.amount).concat([byCat[4]]); // 其他支出固定最後
    return { cur, total, prevTotal, change, byCat, ranked, sorted: all.slice().sort(byTime) };
  }

  /* ---------- 小元件 ---------- */
  const img = (n, w, alt) => `<img src="/img/${n}.png" width="${w}" alt="${esc(alt || '')}" draggable="false">`;
  const rowHTML = (e, last, showBy) => {
    const c = CATS[catIdx(e.c)];
    const by = showBy && e.by ? ' · ' + esc(e.by) : '';
    return `<button class="lrow" data-act="edit" data-id="${e.id}"><span class="abs ic">${img(c.rec, 36, e.c)}</span><span class="abs t1">${esc(e.n || e.c)}</span><span class="abs t2">${e.d.slice(5).replace('-', '/')} ${e.t}${by}</span><span class="abs am">- ${money(e.a)}</span>${last ? '' : '<span class="abs dv"></span>'}</button>`;
  };
  const multiUser = () => !!(ui.devices && ui.devices.length > 1) || new Set(live().map((e) => e.by).filter(Boolean)).size > 1;

  /* ---------- 首頁 ---------- */
  function homeHTML() {
    const v = calc(ui.month);
    const up = v.change !== null && v.change > 0, dc = up ? '#F04632' : '#4BB46E';
    const R = 41.6, C = 2 * Math.PI * R; let acc = 0;
    const segs = v.byCat.filter((c) => c.amount > 0).map((c) => { const len = (c.amount / v.total) * C; const s = `<circle cx="52" cy="52" r="${R}" fill="none" stroke="${c.color}" stroke-width="18.1" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-acc}" transform="rotate(-90 52 52)"/>`; acc += len; return s; }).join('');
    const label = ui.month === todayStr().slice(0, 7) ? '本月總支出' : Number(ui.month.slice(5)) + '月總支出';
    const showBy = multiUser();
    const rows = v.sorted.slice(0, 5);
    const optionsM = monthsList().map((m) => `<option value="${m}" ${m === ui.month ? 'selected' : ''}>${m.replace('-', ' 年 ')} 月</option>`).join('');
    return `
<div class="hero"><img class="bg" src="/img/header.png" alt="黃色小鴨抱著金幣" draggable="false">
<svg viewBox="0 0 851 410" aria-hidden="true">
<text x="73" y="225" font-size="31" font-weight="700" fill="#18243C">${label}</text>
<text x="68" y="302" font-size="80" font-weight="800" fill="#1E2F4A">$ ${Math.round(v.total).toLocaleString('en-US')}</text>
${v.change === null ? `<text x="72" y="360" font-size="28" font-weight="500" fill="#66728A">較上月 —</text>` : `<polygon points="${up ? '72,359 101,359 86.5,338' : '72,339 101,339 86.5,359'}" fill="${dc}"/><text x="108" y="361" font-size="35" font-weight="800" fill="${dc}">${Math.abs(Math.round(v.change))}%</text><text x="194" y="360" font-size="26" font-weight="500" fill="#66728A">較上月 ${Math.round(v.prevTotal).toLocaleString('en-US')}</text>`}
</svg>
<button class="abs" data-act="tab" data-v="me" aria-label="設定" style="left:87%;top:10%;width:10%;height:20%;border:0;background:none"></button></div>
<div class="body">
<div class="card rank">
<span class="abs" style="left:10px;top:9px">${img('trophy', 30, '獎盃')}</span><span class="abs ttl">支出排行榜</span>
<div class="abs sel">${mLabel(ui.month)}<i>▼</i><select data-act="month" aria-label="選擇月份">${optionsM}</select></div>
${v.ranked.map((c, i) => `<div class="rrow" style="top:${45.4 + i * 40.2}px">
<span class="abs" style="left:16px;top:6px">${i < 3 ? img('medal' + (i + 1), 28, '第' + (i + 1) + '名') : `<div class="num">${i + 1}</div>`}</span>
<span class="abs" style="left:60.5px;top:.6px">${img(c.icon, 38, c.name)}</span>
<div class="abs nm"><b>${c.name}</b><span>$ ${Math.round(c.amount).toLocaleString('en-US')}</span></div>
<div class="abs bar"><div style="width:${Math.min(100, c.pct * 1.7)}%;background:${c.color}"></div></div>
<div class="abs pct">${c.pct.toFixed(1)}%</div></div>`).join('')}
</div>
<div class="mid">
<div class="card ratio"><span class="abs" style="left:11px;top:9.5px">${img('bars', 22, '長條圖')}</span><span class="abs ttl">支出比例</span>
<svg viewBox="0 0 104 104" width="104" height="104" style="position:absolute;left:9.6px;top:39px"><circle cx="52" cy="52" r="${R}" fill="none" stroke="#EEF0F4" stroke-width="18.1"/>${segs}
<text x="52" y="49.5" text-anchor="middle" font-size="13.6" font-weight="800" fill="#18243C" font-family="inherit">${money(v.total)}</text><text x="52" y="63" text-anchor="middle" font-size="8.8" fill="#4C5870" font-family="inherit">${ui.month === todayStr().slice(0, 7) ? '本月總支出' : Number(ui.month.slice(5)) + '月總支出'}</text></svg>
${v.byCat.map((c, i) => `<div class="leg" style="top:${38 + i * 23}px"><s style="background:${c.color}"></s><b>${c.name}</b><span>${c.pct.toFixed(1)}%</span></div>`).join('')}
</div>
<div style="flex:0 0 113px;width:113px">${img('cream', 113, '精打細算，讓每一分錢都更有價值')}</div>
</div>
<div class="card recent"><span class="abs" style="left:10px;top:8px">${img('clock', 23, '時鐘')}</span><span class="abs ttl">最近記錄</span>
${v.sorted.length ? `<button class="more" data-act="tab" data-v="records">查看更多<svg viewBox="0 0 8 12" width="6" height="9" fill="none" stroke="#5A667E" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M1.5 1.5L6.5 6 1.5 10.5"/></svg></button>` : ''}
<div style="padding-top:31px">${rows.length ? rows.map((e, i) => rowHTML(e, i === rows.length - 1, showBy)).join('') : `<div class="empty">還沒有記錄<br>按右下角 🎤 說「午餐一百二」，或 ✏️ 輸入「午餐 120」</div>`}</div></div>
</div>`;
  }

  /* ---------- 排行榜頁 ---------- */
  function rankHTML() {
    const v = calc(ui.month);
    const days = new Date(Number(ui.month.slice(0, 4)), Number(ui.month.slice(5)), 0).getDate();
    const per = Array(days).fill(0); v.cur.forEach((e) => { per[Number(e.d.slice(8)) - 1] += e.a; });
    const mx = Math.max(1, ...per);
    const top = v.cur.slice().sort((a, b) => b.a - a.a).slice(0, 5);
    const nowM = todayStr().slice(0, 7) === ui.month;
    const elapsed = nowM ? new Date().getDate() : days;
    const avg = v.total / Math.max(1, elapsed);
    return `${pageHead('排行榜')}<div class="page">
<div class="sum"><div class="card"><small>${mLabel(ui.month)}總支出</small><b>${money(v.total)}</b></div><div class="card"><small>每日平均</small><b>${money(Math.round(avg))}</b></div><div class="card"><small>筆數</small><b>${v.cur.length}</b></div></div>
<div class="card" style="height:${40.2 * 5 + 20}px;margin-bottom:10px">${v.ranked.map((c, i) => `<div class="rrow" style="top:${10 + i * 40.2}px" data-act="cat" data-i="${c.i}">
<span class="abs" style="left:16px;top:6px">${i < 3 ? img('medal' + (i + 1), 28) : `<div class="num">${i + 1}</div>`}</span><span class="abs" style="left:60.5px;top:.6px">${img(c.icon, 38, c.name)}</span>
<div class="abs nm"><b>${c.name}</b><span>$ ${Math.round(c.amount).toLocaleString('en-US')}</span></div><div class="abs bar"><div style="width:${Math.min(100, c.pct * 1.7)}%;background:${c.color}"></div></div><div class="abs pct">${c.pct.toFixed(1)}%</div></div>`).join('')}</div>
<div class="card" style="margin-bottom:10px"><div class="gh"><span>每日支出</span><span>最高 ${money(mx === 1 && !v.total ? 0 : mx)}</span></div>
<div class="dcol">${per.map((x) => `<i style="height:${Math.max(2, (x / mx) * 100)}%;${x ? '' : 'background:#EEF0F4'}"></i>`).join('')}</div><div class="dax"><span>1</span><span>${Math.ceil(days / 2)}</span><span>${days}</span></div></div>
<div class="card lc"><div class="gh"><span>單筆最高 TOP 5</span></div>${top.length ? top.map((e, i) => rowHTML(e, i === top.length - 1, multiUser())).join('') : '<div class="empty">這個月還沒有記錄</div>'}</div></div>`;
  }

  /* ---------- 紀錄頁 ---------- */
  function recordsHTML() {
    const v = calc(ui.month);
    const q = ui.q.trim();
    let list = v.cur.slice().sort(byTime);
    if (q) list = list.filter((e) => (e.n + e.c + e.a + (e.by || '')).includes(q));
    const groups = []; list.forEach((e) => { const g = groups[groups.length - 1]; if (g && g.d === e.d) g.l.push(e); else groups.push({ d: e.d, l: [e] }); });
    const wd = '日一二三四五六';
    const sb = multiUser();
    return `${pageHead('紀錄')}<div class="page">
<div class="sum"><div class="card"><small>${mLabel(ui.month)}${q ? '（符合）' : ''}支出</small><b>${money(list.reduce((s, e) => s + e.a, 0))}</b></div><div class="card"><small>筆數</small><b>${list.length}</b></div></div>
<input class="search" id="q" placeholder="搜尋品項、分類、金額…" value="${esc(ui.q)}" enterkeyhint="search">
${groups.length ? groups.map((g) => { const dt = new Date(g.d + 'T00:00:00'); return `<div class="card lc" style="margin-bottom:10px"><div class="gh"><span>${g.d.slice(5).replace('-', '/')}（${wd[dt.getDay()]}）</span><span>${money(g.l.reduce((s, e) => s + e.a, 0))}</span></div>${g.l.map((e, i) => rowHTML(e, i === g.l.length - 1, sb)).join('')}</div>`; }).join('') : `<div class="card"><div class="empty">${q ? '找不到符合的記錄' : '這個月還沒有記錄'}</div></div>`}</div>`;
  }
  function pageHead(t) {
    const opts = monthsList().map((m) => `<option value="${m}" ${m === ui.month ? 'selected' : ''}>${m.replace('-', ' 年 ')} 月</option>`).join('');
    return `<div class="ph"><h1>${t}</h1><div class="mpill">${mLabel(ui.month)} ▾<select data-act="month">${opts}</select></div></div>`;
  }

  /* ---------- 我的頁 ---------- */
  function meHTML() {
    const r = S.room;
    const st = { ok: '已同步', syncing: '同步中…', wake: '伺服器喚醒中，請稍候…', off: r ? '離線（稍後自動同步）' : '尚未加入房間', bad: ui.syncMsg || '同步失敗' }[ui.sync] || '';
    const dirty = Object.keys(S.dirty).length;
    return `<div class="ph"><h1>我的</h1><div class="status"><span class="dot ${ui.sync === 'ok' ? 'ok' : ui.sync === 'bad' ? 'bad' : 'warn'}"></span>${st}${dirty ? `（${dirty} 筆待上傳）` : ''}</div></div><div class="page">
<div class="card pad"><h3>我的稱呼</h3><div class="row"><input class="inp" id="myname" maxlength="10" placeholder="例如：老公、老婆" value="${esc(S.name)}"><button class="btn" data-act="savename">儲存</button></div><div class="hint">記錄會標上是誰記的。</div></div>
<div class="card pad" style="margin-top:10px"><h3>家庭房間（兩支手機共用同一本帳）</h3>
${r ? `<div class="hint" style="margin:0 0 6px">房間代碼（也可以手動輸入加入）</div><div class="codebox">${fmtCode(r.code)}</div>
<div class="qr"><canvas id="qrc" width="200" height="200"></canvas></div>
<div class="hint" style="text-align:center;margin:0 0 10px">另一支手機：打開本頁 →「我的」→ 掃描 QR 加入，或直接用相機掃這個 QR。</div>
<div class="row wrap"><button class="btn" data-act="share">分享邀請連結</button><button class="btn alt" data-act="copylink">複製連結</button><button class="btn alt" data-act="copycode">複製代碼</button></div>
<div class="lbl" style="margin-top:14px">已加入的裝置</div><div id="devs">${devHTML()}</div>`
        : `<div class="hint" style="margin:0 0 10px">目前是單機模式，資料只在這支手機。建立或加入房間後，兩支手機就會即時同步。</div><div class="row wrap"><button class="btn" data-act="create">建立新房間</button><button class="btn alt" data-act="scan">掃描 QR 加入</button><button class="btn alt" data-act="joincode">輸入代碼</button></div>`}
${r ? `<div class="row wrap" style="margin-top:12px"><button class="btn alt" data-act="scan">掃描他人的 QR</button><button class="btn alt" data-act="joincode">輸入其他代碼</button><button class="btn danger" data-act="leave">離開房間</button></div>` : ''}
</div>
<div class="card pad" style="margin-top:10px"><h3>語音記帳設定</h3>
<div class="set"><span>念出內容（讀回確認）</span><button class="sw ${S.set.readback ? 'on' : ''}" data-act="tog" data-k="readback" aria-label="讀回"></button></div>
<div class="set"><span>自動儲存</span><select data-act="auto"><option value="0" ${S.set.auto === 0 ? 'selected' : ''}>不自動，要按儲存</option><option value="3" ${S.set.auto === 3 ? 'selected' : ''}>3 秒</option><option value="5" ${S.set.auto === 5 ? 'selected' : ''}>5 秒</option></select></div>
<div class="set"><span>連續聆聽（存完繼續聽）</span><button class="sw ${S.set.cont ? 'on' : ''}" data-act="tog" data-k="cont" aria-label="連續"></button></div>
<div class="set"><span>確認時可說「對／取消」</span><button class="sw ${S.set.cmd ? 'on' : ''}" data-act="tog" data-k="cmd" aria-label="語音指令"></button></div>
<div class="hint">語音辨識使用瀏覽器內建（Chrome／Safari），說「午餐一百二」「超市六百八十」「捷運四十」。說完會念一遍，3 秒後自動儲存；說「取消」不儲存；連續模式下說「復原」刪掉上一筆。</div></div>
<div class="card pad" style="margin:10px 0"><h3>資料</h3><div class="row wrap"><button class="btn alt" data-act="csv">匯出 CSV</button></div><div class="hint">只記支出；資料存在你的房間與這支手機，與其他系統（進銷存、拍賣場）完全分開。共 ${live().length} 筆。</div></div>
<div class="hint" style="text-align:center;padding-bottom:10px">小鴨家庭記帳本 v1</div></div>`;
  }
  function devHTML() {
    if (!ui.devices) return '<div class="hint">讀取中…</div>';
    const me = S.room && S.room.did;
    return ui.devices.map((d) => `<div class="dev"><div>${esc(d.name)}${d.id === me ? ' （這支手機）' : ''}<br><small>加入於 ${new Date(d.joined).toLocaleDateString('zh-TW')}</small></div>${d.id === me ? '' : `<button class="btn alt" style="height:30px;font-size:12px" data-act="rmdev" data-id="${d.id}">移除</button>`}</div>`).join('');
  }

  /* ---------- 版面 ---------- */
  const TABS = [['home', '首頁', 't_home'], ['rank', '排行榜', 't_bars'], ['records', '紀錄', 't_cal'], ['me', '我的', 't_user']];
  function render() {
    const app = $('#app');
    const body = { home: homeHTML, rank: rankHTML, records: recordsHTML, me: meHTML }[ui.view]();
    app.innerHTML = body + `
<div class="fabs"><button class="fab pen" data-act="type" aria-label="輸入記帳"><svg viewBox="0 0 24 24" fill="none" stroke="#18243C" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z"/></svg></button>
<button class="fab" data-act="voice" aria-label="語音記帳"><svg viewBox="0 0 24 24" fill="none" stroke="#18243C" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0014 0M12 18v4"/></svg></button></div>
<nav class="tabs">${TABS.map(([k, t, ic]) => `<button class="tab ${ui.view === k ? 'on' : ''}" data-act="tab" data-v="${k}" aria-label="${t}"><span class="in"><span class="ti" style="-webkit-mask-image:url(/img/${ic}.png);mask-image:url(/img/${ic}.png)"></span><small>${t}</small></span></button>`).join('')}</nav>`;
    if (ui.view === 'me' && S.room) drawQR($('#qrc'), inviteLink());
  }
  let rT = 0; const rerender = () => { clearTimeout(rT); rT = setTimeout(() => { if (document.activeElement && document.activeElement.id === 'q') return; if (ui.view === 'me' && document.activeElement && /INPUT|SELECT/.test(document.activeElement.tagName)) return; const y = window.scrollY; render(); window.scrollTo(0, y); }, 30); };

  /* ---------- QR ---------- */
  const inviteLink = () => location.origin + '/?room=' + S.room.code;
  function drawQR(cv, text) {
    if (!cv || typeof qrcode !== 'function') return;
    const qr = qrcode(0, 'M'); qr.addData(text); qr.make();
    const n = qr.getModuleCount(), px = Math.floor(200 / (n + 2)), size = px * (n + 2);
    cv.width = cv.height = size; const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, size, size); g.fillStyle = '#18243C';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) g.fillRect((c + 1) * px, (r + 1) * px, px, px);
  }

  /* ---------- 提示、對話框 ---------- */
  let toastT = 0;
  function toast(msg, actLabel, act, ms) {
    const box = $('#toastbox'); clearTimeout(toastT);
    box.innerHTML = `<div class="toast"><span>${esc(msg)}</span>${actLabel ? `<button id="tact">${esc(actLabel)}</button>` : ''}</div>`;
    if (actLabel) $('#tact').onclick = () => { box.innerHTML = ''; act(); };
    toastT = setTimeout(() => { box.innerHTML = ''; }, ms || 6000);
  }
  let onSheetClose = null;
  function openSheet(html, onClose) { $('#sheet').innerHTML = html; $('#mask').classList.add('show'); requestAnimationFrame(() => $('#sheet').classList.add('show')); onSheetClose = onClose || null; }
  function closeSheet() { $('#sheet').classList.remove('show'); $('#mask').classList.remove('show'); const f = onSheetClose; onSheetClose = null; if (f) f(); }
  $('#mask').addEventListener('click', () => closeSheet());

  /* ---------- 記帳資料 ---------- */
  function addEntries(items, source) {
    const now = new Date(); const ids = [];
    items.forEach((it, k) => {
      const e = { id: uid() + k, d: it.date || todayStr(), t: it.time || hm(now), c: it.category || P.categorize(it.note), n: String(it.note || '').slice(0, 40), a: Number(it.amount), by: S.name || '', u: Date.now() + k };
      S.entries[e.id] = e; S.dirty[e.id] = 1; ids.push(e.id);
    });
    save(); schedulePush(); rerender(); return ids;
  }
  function putEntry(e) { e.u = Math.max(Date.now(), (S.entries[e.id] && S.entries[e.id].u + 1) || 0); S.entries[e.id] = e; S.dirty[e.id] = 1; save(); schedulePush(); rerender(); }
  function delEntries(ids) { ids.forEach((id) => { const e = S.entries[id]; if (!e) return; S.entries[id] = Object.assign({}, e, { x: 1, u: Math.max(Date.now(), e.u + 1) }); S.dirty[id] = 1; }); save(); schedulePush(); rerender(); }
  const undoToast = (ids, msg) => toast(msg, '復原', () => delEntries(ids), 8000);
  const summary = (items) => items.map((i) => `${i.note} ${money(i.amount)}`).join('、');

  /* ---------- 輸入記帳（打字） ---------- */
  function typeSheet(prefill) {
    openSheet(`<h2>記一筆<button class="x" data-act="close">✕</button></h2>
<input class="inp" id="qt" placeholder="例如：午餐 120、捷運40、昨天超市六百八" autocomplete="off" enterkeyhint="done" value="${esc(prefill || '')}">
<div id="qpv"></div>
<div class="hint">可一次輸入多筆：「早餐50 咖啡85」。分類會自動判斷，記完可改。${window.SpeechRecognition || window.webkitSpeechRecognition ? '' : '<br>此瀏覽器不支援語音辨識：請用鍵盤上的 🎤 聽寫。'}</div>
<div class="row" style="margin-top:12px"><button class="btn alt" data-act="close">取消</button><div class="sp"></div><button class="btn" id="qgo" style="min-width:120px">記下來</button></div>`);
    const inp = $('#qt'), pv = $('#qpv');
    const upd = () => {
      const r = P.parse(inp.value, { today: todayStr() });
      pv.innerHTML = inp.value.trim() && !r.error ? `<div class="pv">${r.items.map((i) => `<div><span>${esc(i.note)}　<small style="color:#66728A">${i.category}${i.date ? ' · ' + i.date.slice(5).replace('-', '/') : ''}</small></span><b>- ${money(i.amount)}</b></div>`).join('')}</div>` : inp.value.trim() ? `<div class="hint" style="color:#C0301F">${r.error}（要有金額，例如 午餐 120）</div>` : '';
      return r;
    };
    const go = () => { const r = upd(); if (r.error) { inp.focus(); return; } const ids = addEntries(r.items.map((i) => Object.assign({}, i))); closeSheet(); undoToast(ids, '已記：' + summary(r.items)); };
    inp.addEventListener('input', upd); inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); }); $('#qgo').onclick = go;
    upd(); setTimeout(() => inp.focus(), 250);
  }

  /* ---------- 編輯 / 刪除 ---------- */
  function editSheet(id) {
    const e = S.entries[id]; if (!e || e.x) return;
    openSheet(`<h2>編輯記錄<button class="x" data-act="close">✕</button></h2>
<div class="lbl">品項</div><input class="inp" id="en" value="${esc(e.n)}" maxlength="40">
<div class="lbl">金額</div><input class="inp" id="ea" inputmode="decimal" value="${e.a}">
<div class="lbl">分類</div><div class="chips" id="ec">${CATS.map((c) => `<button class="chip ${c.name === e.c ? 'on' : ''}" data-cat="${c.name}">${c.name}</button>`).join('')}</div>
<div class="row" style="margin-top:6px"><div class="sp"><div class="lbl">日期</div><input class="inp" id="ed" type="date" value="${e.d}"></div><div class="sp"><div class="lbl">時間</div><input class="inp" id="et" type="time" value="${e.t}"></div></div>
${e.by ? `<div class="hint">由「${esc(e.by)}」記錄</div>` : ''}
<div class="row" style="margin-top:14px"><button class="btn danger" id="edel">刪除</button><div class="sp"></div><button class="btn" id="esave" style="min-width:120px">儲存</button></div>`);
    let cat = e.c;
    $('#ec').onclick = (ev) => { const b = ev.target.closest('[data-cat]'); if (!b) return; cat = b.dataset.cat; [...$('#ec').children].forEach((x) => x.classList.toggle('on', x === b)); };
    $('#esave').onclick = () => {
      const a = parseFloat($('#ea').value);
      if (!(a > 0)) { $('#ea').focus(); return; }
      const n = $('#en').value.trim() || '其他';
      putEntry(Object.assign({}, e, { n, a, c: cat, d: $('#ed').value || e.d, t: $('#et').value || e.t })); closeSheet();
    };
    $('#edel').onclick = () => { delEntries([id]); closeSheet(); toast('已刪除', '復原', () => { const cur = S.entries[id]; const r = Object.assign({}, cur); delete r.x; putEntry(r); }, 8000); };
  }

  /* ---------- 語音 ---------- */
  const SRC = window.SpeechRecognition || window.webkitSpeechRecognition;
  const V = { active: false, rec: null, kind: '', finals: [], heard: '', pending: null, timer: null, lastKey: '', lastAt: 0, lastSaved: [], err: '', started: 0, state: 'listen', msg: '' };
  const speak = (text, cb) => {
    if (!S.set.readback || !window.speechSynthesis) return cb();
    let done = false; const fin = () => { if (!done) { done = true; clearTimeout(tm); cb(); } };
    const tm = setTimeout(fin, 4500);
    try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.lang = 'zh-TW'; u.rate = 1.05; u.onend = fin; u.onerror = fin; speechSynthesis.speak(u); } catch (e) { fin(); }
  };
  const readback = (items) => items.map((i) => `${i.note}，${i.amount}元`).join('，');

  function voiceOpen() {
    if (!SRC) { typeSheet(''); toast('這個瀏覽器不支援語音辨識，請改用鍵盤的 🎤 聽寫', null, null, 5000); return; }
    V.active = true; V.pending = null; V.heard = ''; V.msg = ''; V.err = ''; V.state = 'listen'; V.started = Date.now();
    renderVoice(); openSheet($('#sheet').innerHTML, voiceCleanup); startListen('main');
  }
  function voiceCleanup() { V.active = false; stopRec(); clearTimeout(V.timer); V.pending = null; try { speechSynthesis.cancel(); } catch (e) {} }
  function stopRec() { const r = V.rec; V.rec = null; if (r) { try { r.onresult = r.onend = r.onerror = null; r.abort(); } catch (e) {} } }
  function startListen(kind) {
    stopRec(); if (!V.active) return;
    const rec = new SRC(); V.rec = rec; V.kind = kind; V.finals = []; V.err = ''; if (kind === 'main') V.heard = '';
    rec.lang = 'zh-TW'; rec.interimResults = true; rec.maxAlternatives = 5; rec.continuous = false;
    rec.onresult = (e) => {
      let interim = ''; const finals = [];
      for (let i = 0; i < e.results.length; i++) {
        const r = e.results[i]; const alts = []; for (let k = 0; k < r.length; k++) alts.push(r[k].transcript);
        if (r.isFinal) finals.push(P.pickAlt(alts, { today: todayStr() })); else interim += alts[0];
      }
      V.finals = finals; V.heard = P.srJoin(finals.concat(interim ? [interim] : []));
      const h = $('#heard'); if (h && kind === 'main') h.textContent = V.heard || '';
    };
    rec.onerror = (e) => { V.err = e.error || 'error'; };
    rec.onend = () => { if (V.rec !== rec) return; V.rec = null; onRecEnd(kind); };
    try { rec.start(); setMic(true); } catch (e) { V.err = 'start'; onRecEnd(kind); }
  }
  function setMic(on) { const m = $('#micbig'); if (m) m.classList.toggle('on', on); }
  function onRecEnd(kind) {
    setMic(false); if (!V.active) return;
    if (/not-allowed|service-not-allowed/.test(V.err)) { V.state = 'listen'; V.msg = '麥克風沒有開放權限，請到瀏覽器／系統設定允許麥克風，或改用 ✏️ 打字。'; renderVoice(); return; }
    const text = P.srJoin(V.finals.length ? V.finals : V.heard ? [V.heard] : []);
    if (text) return handleText(text, kind);
    if (kind === 'cmd') { if (V.pending && V.cdEnd - Date.now() > 900) startListen('cmd'); return; }
    if (S.set.cont && Date.now() - V.started < 45000 && !/aborted/.test(V.err)) { setTimeout(() => startListen('main'), 250); return; }
    V.msg = '沒聽到聲音，按麥克風再說一次'; renderVoice();
  }
  function handleText(text, kind) {
    const key = P.srKey(text);
    if (key === V.lastKey && Date.now() - V.lastAt < 5000) { // Android 會重送同一句
      if (kind === 'cmd') { if (V.pending && V.cdEnd - Date.now() > 900) startListen('cmd'); } else if (S.set.cont) startListen('main');
      return;
    }
    V.lastKey = key; V.lastAt = Date.now(); V.started = Date.now();
    if (V.pending) {
      if (P.CONFIRM_RE.test(key)) return savePending();
      if (P.CANCEL_RE.test(key)) return cancelPending();
      const r = P.parse(text, { today: todayStr() });
      if (!r.error) return setPending(r.items, text);
      if (kind === 'cmd' && V.cdEnd - Date.now() > 900) startListen('cmd'); return;
    }
    if (P.UNDO_RE.test(key)) { if (V.lastSaved.length) { delEntries(V.lastSaved); toast('已復原上一筆', null, null, 3000); V.lastSaved = []; speak('已復原', () => {}); } else toast('沒有可復原的記錄', null, null, 2500); return resume(); }
    if (P.CONFIRM_RE.test(key) || P.CANCEL_RE.test(key)) return resume();
    const r = P.parse(text, { today: todayStr() });
    if (r.error) { V.heard = text; V.msg = '沒聽到金額，請再說一次，例如「午餐一百二」'; renderVoice(); return resume(); }
    setPending(r.items, text);
  }
  function resume() { if (!V.active) return; if (S.set.cont) startListen('main'); else { V.state = 'listen'; renderVoice(); } }
  function setPending(items, text) {
    stopRec(); clearTimeout(V.timer);
    V.pending = items.map((i) => ({ note: i.note, amount: i.amount, category: i.category, date: i.date }));
    V.state = 'confirm'; V.heard = text; V.cdEnd = Infinity; renderVoice();
    const go = () => { if (!V.active || !V.pending) return; startCountdown(); if (S.set.cmd) startListen('cmd'); };
    speak(readback(V.pending), go);
  }
  function startCountdown() {
    clearTimeout(V.timer); const sec = S.set.auto; const bar = $('#cdbar');
    if (!sec) { V.cdEnd = Infinity; if (bar) bar.parentNode.classList.add('hidden'); return; }
    V.cdEnd = Date.now() + sec * 1000;
    if (bar) { bar.parentNode.classList.remove('hidden'); bar.style.transition = 'none'; bar.style.width = '100%'; void bar.offsetWidth; bar.style.transition = `width ${sec}s linear`; bar.style.width = '0%'; }
    V.timer = setTimeout(savePending, sec * 1000);
  }
  function pauseCountdown() { clearTimeout(V.timer); V.cdEnd = Infinity; stopRec(); const bar = $('#cdbar'); if (bar) bar.parentNode.classList.add('hidden'); }
  function savePending() {
    if (!V.pending) return; clearTimeout(V.timer); stopRec();
    const items = V.pending.filter((i) => i.amount > 0); V.pending = null;
    if (!items.length) return resume();
    const ids = addEntries(items); V.lastSaved = ids;
    undoToast(ids, '已記：' + summary(items));
    if (V.active && S.set.cont) { V.state = 'listen'; V.msg = ''; renderVoice(); setTimeout(() => startListen('main'), 300); } else closeSheet();
  }
  function cancelPending() {
    V.pending = null; clearTimeout(V.timer); stopRec(); toast('已取消，沒有記錄', null, null, 2500);
    if (V.active && S.set.cont) { V.state = 'listen'; V.msg = ''; renderVoice(); setTimeout(() => startListen('main'), 300); } else closeSheet();
  }
  function renderVoice() {
    const h = V.state === 'confirm' && V.pending ? `<h2>確認這筆？<button class="x" data-act="close">✕</button></h2>
<div class="heard" style="font-size:13px;color:#66728A;min-height:0">聽到：${esc(V.heard)}</div>
${V.pending.map((p, i) => `<div class="pv" style="margin-top:8px"><div class="row"><input class="inp vp" data-i="${i}" data-k="note" value="${esc(p.note)}" style="height:38px;font-size:15px"><input class="inp vp" data-i="${i}" data-k="amount" inputmode="decimal" value="${p.amount}" style="height:38px;font-size:15px;width:96px;text-align:right"></div>
<div class="chips" style="margin-top:6px">${CATS.map((c) => `<button class="chip vc ${c.name === p.category ? 'on' : ''}" data-i="${i}" data-cat="${c.name}">${c.name}</button>`).join('')}</div></div>`).join('')}
<div class="cd ${S.set.auto ? '' : 'hidden'}"><div id="cdbar"></div></div>
<div class="row"><button class="btn alt" data-act="vcancel" style="flex:1">取消</button><button class="btn" data-act="vsave" style="flex:2">${S.set.auto ? '對，現在存' : '儲存'}</button></div>
<div class="hint" style="text-align:center">${S.set.auto ? S.set.auto + ' 秒後自動儲存；' : ''}說「對」立刻存、「取消」不存；點欄位可修改。</div>`
      : `<h2>語音記帳<button class="x" data-act="close">✕</button></h2>
<div class="micbig ${V.rec ? 'on' : ''}" id="micbig" data-act="vmic"><svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#18243C" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0014 0M12 18v4"/></svg></div>
<div class="heard" id="heard">${esc(V.heard)}</div>
<div class="hint" style="text-align:center;color:${V.msg ? '#C0301F' : '#66728A'}">${esc(V.msg) || '說「午餐一百二」「超市六百八十」「捷運四十」，可一次說多筆'}</div>
<div class="set" style="margin-top:8px"><span>連續聆聽</span><button class="sw ${S.set.cont ? 'on' : ''}" data-act="tog" data-k="cont" aria-label="連續"></button></div>
<div class="row" style="margin-top:8px"><button class="btn alt" data-act="type">改用打字</button><div class="sp"></div><button class="btn alt" data-act="close">關閉</button></div>`;
    $('#sheet').innerHTML = h;
    if (V.state === 'confirm' && V.pending && V.cdEnd !== Infinity && S.set.auto) { /* 倒數條在 startCountdown 時啟動 */ }
  }
  // 確認面板內的編輯
  document.addEventListener('input', (ev) => { const t = ev.target; if (t.classList && t.classList.contains('vp') && V.pending) { const p = V.pending[+t.dataset.i]; if (t.dataset.k === 'note') { p.note = t.value; p.category = P.categorize(t.value) === '其他支出' ? p.category : P.categorize(t.value); } else p.amount = parseFloat(t.value) || 0; } });
  document.addEventListener('click', (ev) => { const b = ev.target.closest && ev.target.closest('.vc'); if (!b || !V.pending) return; pauseCountdown(); V.pending[+b.dataset.i].category = b.dataset.cat; [...b.parentNode.children].forEach((x) => x.classList.toggle('on', x === b)); });
  document.addEventListener('focusin', (ev) => { const t = ev.target; if (t.classList && t.classList.contains('vp')) pauseCountdown(); });

  /* ---------- 同步 ---------- */
  let ws = null, wsT = 0, pushT = 0, syncing = false, again = false, backoff = 0, pollT = 0;
  const apiUrl = (p) => p;
  async function post(path, body, timeout) {
    const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), timeout || 25000);
    try {
      const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json', authorization: S.room ? 'Bearer ' + S.room.token : '' }, body: JSON.stringify(body), signal: ctl.signal });
      const j = await res.json().catch(() => ({}));
      return { status: res.status, body: j };
    } finally { clearTimeout(tm); }
  }
  function schedulePush() { clearTimeout(pushT); if (S.room) pushT = setTimeout(sync, 350); }
  async function sync() {
    if (!S.room) { ui.sync = 'off'; return; }
    if (syncing) { again = true; return; }
    syncing = true; again = false;
    const r = S.room;
    try {
      ui.sync = 'syncing'; if (ui.view === 'me') rerender();
      const ids = Object.keys(S.dirty);
      const chunk = ids.slice(0, 500);
      const sent = {}; chunk.forEach((id) => { sent[id] = S.entries[id] && S.entries[id].u; });
      const changes = chunk.map((id) => S.entries[id]).filter(Boolean).map((e) => ({ id: e.id, d: e.d, t: e.t, c: e.c, n: e.n, a: e.a, by: e.by, u: e.u, x: e.x ? 1 : undefined }));
      let slowT = setTimeout(() => { ui.sync = 'wake'; if (ui.view === 'me') rerender(); }, 6000);
      let res; try { res = await post('/api/sync', { rid: r.rid, did: r.did, since: S.since, changes, deviceName: S.name || '裝置' }); } finally { clearTimeout(slowT); }
      if (res.status === 401) { ui.sync = 'bad'; ui.syncMsg = '房間已失效，請重新加入'; rerender(); return; }
      if (res.status !== 200) throw new Error('http ' + res.status);
      const b = res.body;
      if (b.reset) { // 伺服器資料被清空（免費方案重啟）：把本機全部資料重新上傳
        Object.keys(S.entries).forEach((id) => { S.dirty[id] = 1; }); S.since = 0; again = true;
      } else {
        chunk.forEach((id) => { if (S.entries[id] && S.entries[id].u === sent[id]) delete S.dirty[id]; });
        S.since = b.rev;
      }
      (b.changes || []).forEach((c) => {
        const cur = S.entries[c.id];
        if (cur && S.dirty[c.id] && cur.u > c.u) return; // 本機較新，等上傳
        if (cur && cur.u > c.u) return;
        const e = { id: c.id, d: c.d, t: c.t, c: c.c, n: c.n, a: c.a, by: c.by, u: c.u }; if (c.x) e.x = 1;
        S.entries[c.id] = e; if (!(S.dirty[c.id] && cur && cur.u === c.u)) delete S.dirty[c.id];
      });
      if (Object.keys(S.dirty).length) again = true;
      saveNow(); backoff = 0; ui.sync = 'ok'; ui.syncMsg = ''; rerender();
    } catch (e) {
      ui.sync = 'off'; backoff = Math.min(60000, (backoff || 2000) * 2); setTimeout(sync, backoff); rerender();
    } finally { syncing = false; if (again) setTimeout(sync, 80); }
  }
  function connectWS() {
    clearTimeout(wsT); if (ws) { try { ws.onclose = null; ws.close(); } catch (e) {} ws = null; }
    if (!S.room || document.hidden) return;
    const r = S.room;
    try {
      ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws?rid=' + r.rid + '&did=' + encodeURIComponent(r.did) + '&token=' + encodeURIComponent(r.token));
      ws.onmessage = (m) => { try { const d = JSON.parse(m.data); if (d.type === 'rev' && d.rev > S.since) sync(); } catch (e) {} };
      ws.onclose = () => { ws = null; wsT = setTimeout(connectWS, 4000); };
      ws.onopen = () => sync();
    } catch (e) { wsT = setTimeout(connectWS, 5000); }
  }
  function startSync() {
    clearInterval(pollT); if (!S.room) { ui.sync = 'off'; return; }
    updateManifest(); sync(); connectWS(); pollT = setInterval(() => { if (!document.hidden) sync(); }, 30000);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && S.room) { sync(); if (!ws) connectWS(); } else if (document.hidden && ws) { try { ws.onclose = null; ws.close(); } catch (e) {} ws = null; } });
  window.addEventListener('online', () => sync());
  function updateManifest() { const l = $('#mf'); if (l && S.room) l.href = '/m/' + S.room.code + '.webmanifest'; }

  async function joinWith(code, createNew) {
    const name = S.name || '裝置';
    const same = S.room && S.room.code === String(code || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    const res = createNew ? await post('/api/room/create', { deviceName: name }) : await post('/api/room/join', { code, deviceName: name, did: same ? S.room.did : undefined, token: same ? S.room.token : undefined });
    if (res.status !== 200) {
      const m = { bad_code: '代碼不正確，請檢查是否輸入錯誤', locked: '嘗試次數過多，請 15 分鐘後再試', room_full: '這個房間裝置已滿', too_many: '建立太頻繁，請稍後再試', full: '伺服器房間已滿' }[res.body.error] || '失敗（' + res.status + '）';
      throw new Error(m);
    }
    const b = res.body; S.room = { code: b.code, rid: b.rid, did: b.did, token: b.token }; S.since = 0; S.welcomed = true;
    Object.keys(S.entries).forEach((id) => { S.dirty[id] = 1; }); saveNow(); ui.devices = null; startSync(); render();
    return b;
  }

  /* ---------- 加入 / 建立 / 掃描 ---------- */
  function nameField() { return `<div class="lbl">你的稱呼（記錄會標上是誰記的）</div><input class="inp" id="wn" maxlength="10" placeholder="例如：老公、老婆" value="${esc(S.name)}">`; }
  function readName() { const el = $('#wn'); if (el) { S.name = el.value.trim().slice(0, 10); save(); } }
  function welcomeSheet() {
    openSheet(`<div class="welcome"><img src="/icons/icon-192.png" alt="小鴨"><h2>歡迎使用小鴨記帳本</h2><div class="hint" style="margin:0 0 8px">只記家庭支出。建立房間後，另一半掃 QR 就能共用同一本帳，兩支手機即時同步。</div></div>${nameField()}
<button class="btn big" data-act="wcreate" style="margin-top:14px">建立新房間（我先建立）</button>
<button class="btn big alt" data-act="scan" style="margin-top:8px">掃描 QR 加入（另一半已建立）</button>
<button class="btn big alt" data-act="joincode" style="margin-top:8px">輸入房間代碼加入</button>
<button class="btn big alt" data-act="solo" style="margin-top:8px;background:none;color:#66728A;font-weight:500;height:38px;font-size:13px">先單機使用，晚點再說</button><div id="werr" class="hint" style="color:#C0301F;text-align:center"></div>`);
  }
  function joinConfirm(code, fromLink) {
    openSheet(`<h2>加入家庭房間<button class="x" data-act="close">✕</button></h2><div class="hint" style="margin:0 0 6px">要加入的房間代碼</div><div class="codebox">${fmtCode(code)}</div>${nameField()}
${Object.keys(S.entries).length ? `<div class="hint">這支手機已有 ${live().length} 筆記錄，加入後會一併放進房間。</div>` : ''}${S.room && S.room.code !== code ? '<div class="hint" style="color:#C0301F">注意：你已在另一個房間，加入後會切換到新房間（舊房間資料仍在該房間）。</div>' : ''}
<div id="werr" class="hint" style="color:#C0301F"></div><div class="row" style="margin-top:12px"><button class="btn alt" data-act="close">取消</button><div class="sp"></div><button class="btn" id="jgo" style="min-width:130px">加入</button></div>`);
    $('#jgo').onclick = async () => {
      readName(); $('#jgo').disabled = true; $('#werr').textContent = '連線中…（第一次可能要等 30 秒喚醒伺服器）';
      try { await joinWith(code); closeSheet(); toast('已加入房間，開始同步', null, null, 3000); if (fromLink) history.replaceState(null, '', '/'); } catch (e) { $('#werr').textContent = e.message; $('#jgo').disabled = false; }
    };
  }
  function codeSheet() {
    openSheet(`<h2>輸入房間代碼<button class="x" data-act="close">✕</button></h2><input class="inp" id="jc" placeholder="XXXX-XXXX-XXXX" autocapitalize="characters" autocomplete="off" style="text-align:center;letter-spacing:2px;font-weight:800"><div id="werr" class="hint" style="color:#C0301F"></div><div class="row" style="margin-top:12px"><button class="btn alt" data-act="close">取消</button><div class="sp"></div><button class="btn" id="jnext" style="min-width:120px">下一步</button></div>`);
    $('#jnext').onclick = () => { const c = $('#jc').value.replace(/[^A-Za-z0-9]/g, '').toUpperCase(); if (c.length !== 12) { $('#werr').textContent = '代碼是 12 個字母或數字'; return; } joinConfirm(c); };
    setTimeout(() => $('#jc') && $('#jc').focus(), 250);
  }
  let scanStop = null;
  function extractCode(text) {
    try { const u = new URL(text); const c = u.searchParams.get('room'); if (c) return c.replace(/[^A-Za-z0-9]/g, '').toUpperCase(); } catch (e) {}
    const c = String(text).replace(/[^A-Za-z0-9]/g, '').toUpperCase(); return c.length === 12 ? c : null;
  }
  function loadScript(src) { return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s); }); }
  function scanSheet() {
    openSheet(`<h2>掃描房間 QR<button class="x" data-act="close">✕</button></h2><video class="scanv" id="sv" playsinline muted></video><div id="werr" class="hint" style="text-align:center">把另一支手機「我的」頁的 QR 對準框框</div><div class="row" style="margin-top:10px"><button class="btn alt" data-act="joincode">改輸入代碼</button><div class="sp"></div><button class="btn alt" data-act="close">取消</button></div>`, () => { if (scanStop) scanStop(); });
    runScan();
  }
  async function runScan() {
    const v = $('#sv'); let stream, stop = false, det = null;
    scanStop = () => { stop = true; scanStop = null; try { stream && stream.getTracks().forEach((t) => t.stop()); } catch (e) {} };
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('nomedia');
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false }); v.srcObject = stream; await v.play();
      if ('BarcodeDetector' in window) { try { det = new BarcodeDetector({ formats: ['qr_code'] }); } catch (e) { det = null; } }
      if (!det && typeof jsQR !== 'function') await loadScript('/jsqr.js');
      const cv = document.createElement('canvas'), g = cv.getContext('2d', { willReadFrequently: true });
      const tick = async () => {
        if (stop) return;
        try {
          let text = null;
          if (det) { const r = await det.detect(v); if (r && r[0]) text = r[0].rawValue; }
          else if (v.videoWidth) { const w = 360, h = Math.round((360 * v.videoHeight) / v.videoWidth); cv.width = w; cv.height = h; g.drawImage(v, 0, 0, w, h); const d = g.getImageData(0, 0, w, h); const q = jsQR(d.data, w, h, { inversionAttempts: 'attemptBoth' }); if (q) text = q.data; }
          const code = text && extractCode(text);
          if (code) { scanStop && scanStop(); closeSheet(); setTimeout(() => joinConfirm(code), 300); return; }
        } catch (e) {}
        setTimeout(tick, 200);
      };
      tick();
    } catch (e) { const el = $('#werr'); if (el) el.textContent = '無法使用相機（請允許相機權限），可以改用「輸入代碼」。'; }
  }

  /* ---------- 其他動作 ---------- */
  function csv() {
    const rows = [['日期', '時間', '分類', '品項', '金額', '記錄者']].concat(live().sort(byTime).reverse().map((e) => [e.d, e.t, e.c, e.n, e.a, e.by || '']));
    const t = '\ufeff' + rows.map((r) => r.map((c) => '"' + String(c).replace(/"/g, '""') + '"').join(',')).join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([t], { type: 'text/csv;charset=utf-8' })); a.download = '家庭記帳-' + todayStr() + '.csv'; document.body.appendChild(a); a.click(); a.remove();
  }
  async function loadDevices() { if (!S.room) return; try { const r = await post('/api/room/devices', { rid: S.room.rid, did: S.room.did, deviceName: S.name || '裝置' }, 15000); if (r.status === 200) { ui.devices = r.body.devices; const el = $('#devs'); if (el) el.innerHTML = devHTML(); } } catch (e) {} }

  document.addEventListener('click', async (ev) => {
    const el = ev.target.closest('[data-act]'); if (!el || el.tagName === 'SELECT') return;
    const a = el.dataset.act;
    switch (a) {
      case 'tab': ui.view = el.dataset.v; ui.q = ''; render(); window.scrollTo(0, 0); if (ui.view === 'me') loadDevices(); break;
      case 'edit': editSheet(el.dataset.id); break;
      case 'close': closeSheet(); break;
      case 'type': if (V.active) { voiceCleanup(); } typeSheet(''); break;
      case 'voice': voiceOpen(); break;
      case 'vmic': if (!V.rec) { V.msg = ''; V.started = Date.now(); renderVoice(); startListen('main'); } else { try { V.rec.stop(); } catch (e) {} } break;
      case 'vsave': savePending(); break;
      case 'vcancel': cancelPending(); break;
      case 'tog': { const k = el.dataset.k; S.set[k] = !S.set[k]; save(); if (V.active) renderVoice(); else render(); break; }
      case 'create': case 'wcreate': {
        readName(); if (a === 'create') { el.disabled = true; el.textContent = '建立中…'; }
        try { await joinWith('', true); closeSheet(); toast('房間建立完成！到「我的」頁讓另一半掃 QR', null, null, 5000); ui.view = 'me'; render(); loadDevices(); } catch (e) { const w = $('#werr'); if (w) w.textContent = e.message; else toast(e.message); if (a === 'create') { el.disabled = false; el.textContent = '建立新房間'; } }
        break;
      }
      case 'scan': readName(); closeSheet(); setTimeout(scanSheet, 280); break;
      case 'joincode': readName(); closeSheet(); setTimeout(codeSheet, 280); break;
      case 'solo': readName(); S.welcomed = true; saveNow(); closeSheet(); break;
      case 'savename': { const n = $('#myname').value.trim().slice(0, 10); S.name = n; saveNow(); toast('已儲存稱呼'); if (S.room) sync(); break; }
      case 'share': { const url = inviteLink(); if (navigator.share) { try { await navigator.share({ title: '小鴨家庭記帳本', text: '加入我們的家庭記帳房間', url }); } catch (e) {} } else { await copyText(url); toast('已複製邀請連結'); } break; }
      case 'copylink': await copyText(inviteLink()); toast('已複製邀請連結'); break;
      case 'copycode': await copyText(S.room.code); toast('已複製房間代碼'); break;
      case 'rmdev': if (confirm('移除這支裝置？它之後無法再同步。')) { await post('/api/room/remove-device', { rid: S.room.rid, did: S.room.did, target: el.dataset.id }); loadDevices(); } break;
      case 'leave': if (confirm('離開房間後，這支手機不再同步（手機上的記錄會保留）。確定？')) { try { await post('/api/room/leave', { rid: S.room.rid, did: S.room.did }, 8000); } catch (e) {} S.room = null; S.since = 0; S.dirty = {}; saveNow(); if (ws) { ws.onclose = null; ws.close(); ws = null; } clearInterval(pollT); ui.sync = 'off'; ui.devices = null; render(); } break;
      case 'csv': csv(); break;
      case 'cat': ui.view = 'records'; ui.q = CATS[+el.dataset.i].name; render(); window.scrollTo(0, 0); break;
    }
  });
  document.addEventListener('change', (ev) => {
    const el = ev.target; if (!el.dataset) return;
    if (el.dataset.act === 'month') { ui.month = el.value; render(); }
    if (el.dataset.act === 'auto') { S.set.auto = Number(el.value); save(); }
  });
  document.addEventListener('input', (ev) => { if (ev.target.id === 'q') { ui.q = ev.target.value; const pos = ev.target.selectionStart; render(); const q = $('#q'); q.focus(); q.setSelectionRange(pos, pos); } });
  async function copyText(t) { try { await navigator.clipboard.writeText(t); } catch (e) { const ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); } catch (e2) {} ta.remove(); } }

  /* ---------- 啟動 ---------- */
  render();
  if ('serviceWorker' in navigator && location.protocol === 'https:' || location.hostname === 'localhost') { navigator.serviceWorker.register('/sw.js').catch(() => {}); }
  const qp = new URLSearchParams(location.search).get('room');
  const qcode = qp ? qp.replace(/[^A-Za-z0-9]/g, '').toUpperCase() : '';
  if (S.room) startSync();
  if (qcode && !(S.room && S.room.code === qcode)) setTimeout(() => joinConfirm(qcode, true), 200);
  else if (qcode) history.replaceState(null, '', '/');
  else if (!S.room && !S.welcomed) setTimeout(welcomeSheet, 300);
})();
