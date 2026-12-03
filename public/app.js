/* 小鴨家庭記帳本 — 前端（離線優先、房間同步、語音記帳） */
(function () {
  'use strict';
  const P = window.DuckParser;
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const RC = window.DuckRecur;
  const CATS = [
    { name: '餐飲美食', color: '#FE9F30', icon: 'cat_fork', rec: 'rec_fork', desc: '三餐、飲料、點心、外送' },
    { name: '交通出行', color: '#5FACFA', icon: 'cat_car', rec: 'cat_car', desc: '捷運公車、加油停車、高鐵、保養' },
    { name: '生活購物', color: '#7BBF6C', icon: 'cat_house', rec: 'rec_cart', desc: '超市日用品、衣物、家用、尿布奶粉' },
    { name: '居家帳單', color: '#F2C230', g: 'bolt', desc: '水費、電費、瓦斯、網路、手機、第四台' },
    { name: '房貸／房租', color: '#E8685A', g: 'building', desc: '房貸、房租、社區管理費、車位費' },
    { name: '貸款／分期', color: '#C36BA8', g: 'card', desc: '車貸、信貸、學貸、卡費、分期' },
    { name: '稅費', color: '#6B7FB0', g: 'receipt', desc: '房屋稅、地價稅、牌照稅、燃料使用費、所得稅、補充保費' },
    { name: '保險', color: '#3FB5C9', g: 'shield', desc: '壽險、醫療險、車險、機車險、國民年金、勞保' },
    { name: '孩子教育', color: '#FF8FB1', g: 'cap', desc: '學費、安親、補習、才藝、幼兒園' },
    { name: '醫療保健', color: '#E5534B', g: 'cross', desc: '看診掛號、藥、牙醫、健檢、保健食品' },
    { name: '娛樂休閒', color: '#9D89D4', icon: 'cat_game', rec: 'cat_game', desc: '電影遊戲、旅遊住宿、健身、KTV' },
    { name: '人情往來', color: '#C9954A', g: 'gift', desc: '紅包禮金、孝親費、奠儀、捐款' },
    { name: '寵物', color: '#8D7B68', g: 'paw', desc: '飼料貓砂、獸醫、寵物美容' },
    { name: '訂閱服務', color: '#5B6CF0', g: 'repeat', desc: 'Netflix、Spotify、iCloud、各種會員月費' },
    { name: '其他支出', color: '#5CCAC3', icon: 'cat_dots', rec: 'cat_dots', desc: '不屬於以上的支出' },
  ];
  const GLYPH = {
    bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
    building: '<rect x="5" y="3" width="14" height="18" rx="1.5"/><path d="M9 7h2M13 7h2M9 11h2M13 11h2M10 21v-4h4v4"/>',
    card: '<rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="M2.5 10h19M6 15h4"/>',
    receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
    shield: '<path d="M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
    cap: '<path d="M2 9l10-5 10 5-10 5z"/><path d="M6 11.5V16c0 1.5 3 3 6 3s6-1.5 6-3v-4.5"/>',
    cross: '<path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z"/>',
    gift: '<rect x="3" y="8" width="18" height="5" rx="1"/><path d="M5 13v8h14v-8M12 8v13M12 8c-2-4-6-3-5 0 .5 1.5 3 1 5 0zM12 8c2-4 6-3 5 0-.5 1.5-3 1-5 0z"/>',
    paw: '<circle cx="7" cy="10" r="2"/><circle cx="12" cy="6.5" r="2"/><circle cx="17" cy="10" r="2"/><path d="M12 12c-3 0-5 3-5 5.5 0 1.5 1.5 2 3 1.5 1-.3 1.5-.5 2-.5s1 .2 2 .5c1.5.5 3-.1 3-1.5C17 15 15 12 12 12z"/>',
    repeat: '<path d="M17 2l4 4-4 4"/><path d="M3 11V9a3 3 0 013-3h15"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v2a3 3 0 01-3 3H3"/>',
  };
  // 圖示：原本 5 類用設計圖裁出的圖，新類別用同風格的淡色圓底＋線條圖示
  const FX = window.DuckFX;
  const catIcon = (c, kind, w) => c.g
    ? `<span class="gi" style="width:${w}px;height:${w}px;background:${c.color}2B"><svg viewBox="0 0 24 24" width="${Math.round(w * 0.54)}" height="${Math.round(w * 0.54)}" fill="none" stroke="${c.color}" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">${GLYPH[c.g]}</svg></span>`
    : img(c[kind], w, c.name);
  const catIdx = (n) => { const i = CATS.findIndex((c) => c.name === n); return i < 0 ? CATS.length - 1 : i; }; // 舊資料／未知名稱 → 其他支出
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
  S = Object.assign({ room: null, acct: null, name: '', entries: {}, docs: {}, since: 0, dirty: {}, set: {}, welcomed: false }, S || {});
  S.set = Object.assign({ readback: true, auto: 3, cont: false, cmd: true, listen: true, vibrate: true, remind: true, remindAt: '21:00' }, S.set || {});
  let saveT = 0;
  const save = () => { clearTimeout(saveT); saveT = setTimeout(() => { try { localStorage.setItem(LS, JSON.stringify(S)); } catch (e) {} }, 60); };
  const saveNow = () => { try { localStorage.setItem(LS, JSON.stringify(S)); } catch (e) {} };
  const ui = { view: 'home', month: todayStr().slice(0, 7), q: '', sync: 'off', syncMsg: '', devices: null };
  window.__duck = { S, ui }; // 測試用

  const isDocId = (id) => /^[rkqbghs]_/.test(id);
  const templates = () => Object.values(S.docs).filter((d) => d.id[0] === 'r' && !d.x).map((d) => { try { return Object.assign(JSON.parse(d.j), { id: d.id }); } catch (e) { return null; } }).filter(Boolean);
  const learned = () => Object.values(S.docs).filter((d) => d.id[0] === 'k' && !d.x).map((d) => { try { return Object.assign(JSON.parse(d.j), { id: d.id }); } catch (e) { return null; } }).filter((x) => x && x.w && x.c);
  const popts = () => ({ today: todayStr(), learned: learned() });
  function putDoc(id, obj) { const old = S.docs[id]; S.docs[id] = { id, u: Math.max(Date.now(), (old ? old.u + 1 : 0)), j: JSON.stringify(obj) }; S.dirty[id] = 1; save(); schedulePush(); }
  function delDoc(id) { const old = S.docs[id]; if (!old) return; S.docs[id] = { id, u: Math.max(Date.now(), old.u + 1), j: '', x: 1 }; S.dirty[id] = 1; save(); schedulePush(); }
  const hash36 = (str) => { let h = 5381; for (const ch of String(str).toLowerCase()) h = ((h * 33) ^ ch.codePointAt(0)) >>> 0; return h.toString(36); };
  // 使用者改了某個品項的分類 → 記住（同步給整個房間）。改回內建規則的結果就把記憶刪掉。
  function learnCategory(note, cat) {
    const w = P.baseName(note).slice(0, 16); if (!w || w === '其他') return;
    const id = 'k_' + hash36(w);
    if (P.categorize(w) === cat) { if (S.docs[id] && !S.docs[id].x) delDoc(id); return; }
    putDoc(id, { w, c: cat });
  }
  const live = () => Object.values(S.entries).filter((e) => !e.x);
  const monthsList = () => { const set = new Set(live().map((e) => e.d.slice(0, 7))); set.add(todayStr().slice(0, 7)); return [...set].sort().reverse(); };
  const prevMonthOf = (m) => { let [y, mm] = m.split('-').map(Number); mm -= 1; if (mm === 0) { mm = 12; y -= 1; } return y + '-' + pad2(mm); };
  const mLabel = (m) => { const cur = todayStr().slice(0, 7); if (m === cur) return '本月'; const [y, mm] = m.split('-'); return (y !== cur.slice(0, 4) ? y + '年' : '') + Number(mm) + '月'; };
  const byTime = (a, b) => (a.d + a.t + a.u < b.d + b.t + b.u ? 1 : -1);

  const FILL = ['餐飲美食', '交通出行', '生活購物', '娛樂休閒'];
  function calc(month) {
    const all = live();
    const sum = (l) => l.reduce((s, e) => s + e.a, 0);
    const cur = all.filter((e) => e.d.startsWith(month));
    const prev = all.filter((e) => e.d.startsWith(prevMonthOf(month)));
    const total = sum(cur), prevTotal = sum(prev);
    const change = prevTotal > 0 ? ((total - prevTotal) / prevTotal) * 100 : null;
    const byCat = CATS.map((c, i) => { const amount = sum(cur.filter((e) => catIdx(e.c) === i)); return Object.assign({}, c, { amount, pct: total > 0 ? (amount / total) * 100 : 0, i }); });
    const OTHER = CATS.length - 1;
    // 首頁排行榜只放 5 列：金額最高的 4 類 + 「其他」（其餘各類合計）。不足 4 類時用常用類別補齊（金額 0）
    const head = byCat.filter((c) => c.amount > 0 && c.i !== OTHER).sort((a, b) => b.amount - a.amount).slice(0, 4);
    for (const n of FILL.concat(CATS.map((c) => c.name))) { if (head.length >= 4) break; const c = byCat[catIdx(n)]; if (c.i !== OTHER && !head.includes(c)) head.push(c); }
    const rest = byCat.filter((c) => !head.includes(c));
    const restAmt = rest.reduce((s, c) => s + c.amount, 0);
    const extra = rest.filter((c) => c.amount > 0 && c.i !== OTHER).length;
    const other = Object.assign({}, byCat[OTHER], { name: extra > 0 ? `其他 ${extra} 類` : '其他支出', amount: restAmt, pct: total > 0 ? (restAmt / total) * 100 : 0, i: -1 });
    const ranked = head.concat([other]);
    const full = byCat.filter((c) => c.amount > 0).sort((a, b) => b.amount - a.amount); // 排行榜頁：全部類別
    return { cur, total, prevTotal, change, byCat, ranked, full, sorted: all.slice().sort(byTime) };
  }

  /* ---------- 小元件 ---------- */
  const img = (n, w, alt) => `<img src="/img/${n}.png" width="${w}" alt="${esc(alt || '')}" draggable="false">`;
  const rowHTML = (e, last, showBy) => {
    const c = CATS[catIdx(e.c)];
    const by = showBy && e.by ? ' · ' + esc(e.by) : '';
    return `<button class="lrow${FX.hasFlash(e.id) ? ' remote-flash' : ''}" data-act="edit" data-id="${e.id}"><span class="abs ic">${catIcon(c, 'rec', 36)}</span><span class="abs t1">${F.tagify(e.n || e.c)}</span><span class="abs t2">${e.d.slice(5).replace('-', '/')} ${e.t}${by}</span><span class="abs am">- ${money(e.a)}</span>${last ? '' : '<span class="abs dv"></span>'}</button>`;
  };
  const multiUser = () => !!(ui.devices && ui.devices.length > 1) || new Set(live().map((e) => e.by).filter(Boolean)).size > 1;

  /* ---------- 首頁 ---------- */
  function homeHTML() {
    const v = calc(ui.month);
    const up = v.change !== null && v.change > 0, dc = up ? '#F04632' : '#4BB46E';
    const R = 41.6, C = 2 * Math.PI * R; let acc = 0;
    const segs = v.ranked.filter((c) => c.amount > 0).map((c) => { const len = (c.amount / v.total) * C; const s = `<circle cx="52" cy="52" r="${R}" fill="none" stroke="${c.color}" stroke-width="18.1" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-acc}" transform="rotate(-90 52 52)"/>`; acc += len; return s; }).join('');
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
${dueCardHTML()}
${quickHTML()}
${F.homeExtra()}
<div class="card rank">
<span class="abs" style="left:10px;top:9px">${img('trophy', 30, '獎盃')}</span><span class="abs ttl">支出排行榜</span>
<div class="abs sel">${mLabel(ui.month)}<i>▼</i><select data-act="month" aria-label="選擇月份">${optionsM}</select></div>
${v.ranked.map((c, i) => `<div class="rrow" style="top:${45.4 + i * 40.2}px">
<span class="abs" style="left:16px;top:6px">${i < 3 ? img('medal' + (i + 1), 28, '第' + (i + 1) + '名') : `<div class="num">${i + 1}</div>`}</span>
<span class="abs" style="left:60.5px;top:.6px">${catIcon(c, 'icon', 38)}</span>
<div class="abs nm"><b>${c.name}</b><span>$ ${Math.round(c.amount).toLocaleString('en-US')}</span></div>
<div class="abs bar"><div style="width:${Math.min(100, c.pct * 1.7)}%;background:${c.color}"></div></div>
<div class="abs pct">${c.pct.toFixed(1)}%</div></div>`).join('')}
</div>
<div class="mid">
<div class="card ratio"><span class="abs" style="left:11px;top:9.5px">${img('bars', 22, '長條圖')}</span><span class="abs ttl">支出比例</span>
<svg viewBox="0 0 104 104" width="104" height="104" style="position:absolute;left:9.6px;top:39px"><circle cx="52" cy="52" r="${R}" fill="none" stroke="#EEF0F4" stroke-width="18.1"/>${segs}
<text x="52" y="49.5" text-anchor="middle" font-size="13.6" font-weight="800" fill="#18243C" font-family="inherit">${money(v.total)}</text><text x="52" y="63" text-anchor="middle" font-size="8.8" fill="#4C5870" font-family="inherit">${ui.month === todayStr().slice(0, 7) ? '本月總支出' : Number(ui.month.slice(5)) + '月總支出'}</text></svg>
${v.ranked.map((c, i) => `<div class="leg" style="top:${38 + i * 23}px"><s style="background:${c.color}"></s><b>${c.name}</b><span>${c.pct.toFixed(1)}%</span></div>`).join('')}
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
<div class="card" style="height:${40.2 * (v.full.length || 5) + 20}px;margin-bottom:10px">${(v.full.length ? v.full : v.ranked).map((c, i) => `<div class="rrow" style="top:${10 + i * 40.2}px" ${c.i >= 0 ? `data-act="cat" data-i="${c.i}"` : ''}>
<span class="abs" style="left:16px;top:6px">${i < 3 ? img('medal' + (i + 1), 28) : `<div class="num">${i + 1}</div>`}</span><span class="abs" style="left:60.5px;top:.6px">${catIcon(c, 'icon', 38)}</span>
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
    return `<div class="ph"><h1>我的</h1><div class="status"><span class="dot ${ui.sync === 'ok' ? 'ok' : ui.sync === 'bad' ? 'bad' : 'warn'}${ui.sync === 'syncing' || ui.sync === 'wake' ? ' pulse' : ''}"></span>${st}${dirty ? `（${dirty} 筆待上傳）` : ''}</div></div><div class="page">
<div class="card pad"><h3>我的稱呼</h3><div class="row"><input class="inp" id="myname" maxlength="10" placeholder="例如：老公、老婆" value="${esc(S.name)}"><button class="btn" data-act="savename">儲存</button></div><div class="hint">記錄會標上是誰記的。</div></div>
${AC.meCard()}
<div class="card pad" style="margin-top:10px"><h3>家庭房間（兩支手機共用同一本帳）</h3>
${r ? `<div class="hint" style="margin:0 0 6px">房間代碼（也可以手動輸入加入）</div><div class="codebox">${fmtCode(r.code)}</div>
<div class="qr"><canvas id="qrc" width="200" height="200"></canvas></div>
<div class="hint" style="text-align:center;margin:0 0 10px">另一支手機：打開本頁 →「我的」→ 掃描 QR 加入，或直接用相機掃這個 QR。</div>
<div class="row wrap"><button class="btn" data-act="share">分享邀請連結</button><button class="btn alt" data-act="copylink">複製連結</button><button class="btn alt" data-act="copycode">複製代碼</button></div>
<div class="lbl" style="margin-top:14px">已加入的裝置</div><div id="devs">${devHTML()}</div>`
        : `<div class="hint" style="margin:0 0 10px">目前是單機模式，資料只在這支手機。建立或加入房間後，兩支手機就會即時同步。</div><div class="row wrap"><button class="btn" data-act="create">建立新房間</button><button class="btn alt" data-act="scan">掃描 QR 加入</button><button class="btn alt" data-act="joincode">輸入代碼</button></div>`}
${r ? `<div class="row wrap" style="margin-top:12px"><button class="btn alt" data-act="scan">掃描他人的 QR</button><button class="btn alt" data-act="joincode">輸入其他代碼</button><button class="btn danger" data-act="leave">離開房間</button></div>` : ''}
</div>
<div class="card pad" style="margin-top:10px"><h3>固定支出與提醒</h3><div class="hint" style="margin:0 0 8px">房貸、水電、稅費、保險…設定一次，到期前在首頁提醒，一鍵「已繳」記帳。${dueItems().length ? `<b style="color:#C0301F">目前 ${dueItems().length} 項待繳</b>` : ''}</div><div class="row wrap"><button class="btn" data-act="tab" data-v="fixed">固定支出</button><button class="btn alt" data-act="cats">分類說明與學習記憶</button></div></div>
${F.meCards()}
<div class="card pad" style="margin-top:10px"><h3>語音記帳設定</h3>
<div class="set"><span>開啟即聽（打開 App 就直接開始說）</span><button class="sw ${S.set.listen ? 'on' : ''}" data-act="tog" data-k="listen" aria-label="開啟即聽"></button></div>
<div class="set"><span>震動回饋（點常用品項、存檔時）</span><button class="sw ${S.set.vibrate ? 'on' : ''}" data-act="tog" data-k="vibrate" aria-label="震動回饋"></button></div>
<div class="set"><span>念出內容（讀回確認）</span><button class="sw ${S.set.readback ? 'on' : ''}" data-act="tog" data-k="readback" aria-label="讀回"></button></div>
<div class="set"><span>自動儲存</span><select data-act="auto"><option value="0" ${S.set.auto === 0 ? 'selected' : ''}>不自動，要按儲存</option><option value="3" ${S.set.auto === 3 ? 'selected' : ''}>3 秒</option><option value="5" ${S.set.auto === 5 ? 'selected' : ''}>5 秒</option></select></div>
<div class="set"><span>連續聆聽（存完繼續聽）</span><button class="sw ${S.set.cont ? 'on' : ''}" data-act="tog" data-k="cont" aria-label="連續"></button></div>
<div class="set"><span>確認時可說「對／取消」</span><button class="sw ${S.set.cmd ? 'on' : ''}" data-act="tog" data-k="cmd" aria-label="語音指令"></button></div>
<div class="hint">語音辨識使用瀏覽器內建（Chrome／Safari），說「午餐一百二」「超市六百八十」「捷運四十」。說完會念一遍，3 秒後自動儲存；說「取消」不儲存；連續模式下說「復原」刪掉上一筆。</div></div>
${F.dataCard()}
${AC.footer()}<div class="hint" style="text-align:center;padding-bottom:10px">小鴨家庭記帳本 v2</div></div>`;
  }
  function devHTML() {
    if (!ui.devices) return '<div class="hint">讀取中…</div>';
    const me = S.room && S.room.did;
    return ui.devices.map((d) => `<div class="dev"><div>${esc(d.name)}${d.id === me ? ' （這支手機）' : ''}<br><small>加入於 ${new Date(d.joined).toLocaleDateString('zh-TW')}</small></div>${d.id === me ? '' : `<button class="btn alt" style="height:30px;font-size:12px" data-act="rmdev" data-id="${d.id}">移除</button>`}</div>`).join('');
  }

  /* ---------- 固定支出 / 提醒 ---------- */
  const dueItems = () => RC.dueList(templates(), live(), todayStr());
  const mdLabel = (ymd) => ymd.slice(5).replace('-', '/');
  function dueRow(x) {
    const c = CATS[catIdx(x.t.c)];
    const when = x.overdue ? `已逾期 ${-x.days} 天` : x.days === 0 ? '今天到期' : `${x.days} 天後到期`;
    return `<div class="drow"><span>${catIcon(c, 'rec', 32)}</span><div class="dm"><b>${esc(x.t.n)}</b><small class="${x.overdue ? 'od' : ''}">${mdLabel(x.due)} · ${when}${x.t.a ? ' · ' + money(x.t.a) : ''}</small></div><button class="btn paid" data-act="paid" data-tid="${x.t.id}" data-due="${x.due}">已繳</button></div>`;
  }
  function dueCardHTML() {
    const l = dueItems(); if (!l.length) return '';
    return `<div class="card duecard"><div class="dh"><b>🔔 待繳提醒</b><button class="more" style="top:11px" data-act="tab" data-v="fixed">全部 ${l.length} 項<svg viewBox="0 0 8 12" width="6" height="9" fill="none" stroke="#5A667E" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M1.5 1.5L6.5 6 1.5 10.5"/></svg></button></div>${l.slice(0, 3).map(dueRow).join('')}</div>`;
  }
  function fixedHTML() {
    const ts = templates(), due = dueItems(), today = todayStr();
    const sug = RC.SUGGESTED.filter((sg) => !ts.some((t) => t.src === sg.key));
    const tplRow = (t) => { const c = CATS[catIdx(t.c)]; const ok = RC.valid(t); const nx = ok ? RC.nextDue(t, today) : null;
      return `<div class="trow"><span>${catIcon(c, 'rec', 32)}</span><div class="dm"><b>${esc(t.n)}</b><small>${esc(RC.describe(t))}${t.a ? ' · ' + money(t.a) : ' · 金額未設'}${nx ? ' · 下次 ' + mdLabel(nx) : ''}</small></div><button class="sw ${t.on && ok ? 'on' : ''}" ${ok ? '' : 'disabled style="opacity:.4"'} data-act="tpl-on" data-id="${t.id}" aria-label="啟用提醒"></button><button class="btn alt" style="height:30px;font-size:12px;padding:0 12px" data-act="tpl-edit" data-id="${t.id}">編輯</button></div>`; };
    const sugRow = (sg) => { const c = CATS[catIdx(sg.c)]; const ok = RC.valid(sg);
      return `<div class="srow"><div class="row" style="align-items:flex-start"><span>${catIcon(c, 'rec', 32)}</span><div class="dm"><b>${esc(sg.n)}</b> <small style="color:${ok ? '#2E8B57' : '#C0301F'}">${ok ? '已查證：' + esc(RC.describe(sg)) : '請自行確認'}</small><div class="hint" style="margin-top:2px">${esc(sg.hint)}${sg.url ? ` <a href="${sg.url}" target="_blank" rel="noopener">來源</a>` : sg.src ? '（' + esc(sg.src) + '）' : ''}</div></div><button class="btn" style="height:32px;font-size:13px;padding:0 14px" data-act="tpl-add" data-key="${sg.key}">加入</button></div></div>`; };
    return `<div class="ph"><h1>固定支出</h1><button class="mpill" data-act="tab" data-v="me" style="padding:0 14px">‹ 返回</button></div><div class="page">
<div class="card pad"><h3>待繳提醒</h3>${due.length ? due.map(dueRow).join('') : '<div class="hint" style="margin:0">目前沒有要繳的項目。加入下面的範本或自訂後，到期前會在首頁提醒。</div>'}</div>
<div class="card pad" style="margin-top:10px"><h3>我的固定支出</h3>${ts.length ? ts.map(tplRow).join('') : '<div class="hint" style="margin:0">還沒有。從下方建議範本加入，或自訂。</div>'}<div class="row" style="margin-top:10px"><button class="btn" data-act="tpl-new">＋ 自訂固定支出</button></div></div>
<div class="card pad" style="margin:10px 0"><h3>建議範本</h3>${sug.map(sugRow).join('') || '<div class="hint" style="margin:0">建議範本都加入了。</div>'}<div class="hint">金額一律由你填，不預設。已查證的繳納期間會直接帶入並附官方來源；沒查證的標「請自行確認」。繳款日若遇假日，以官方公告順延為準。</div></div></div>`;
  }
  const monthOpts = (f, m) => (f === 'y' ? Array.from({ length: 12 }, (_, i) => [i + 1, (i + 1) + ' 月']) : f === 'q' ? [[1, '1、4、7、10 月'], [2, '2、5、8、11 月'], [3, '3、6、9、12 月']] : f === 'b' ? [[1, '單月（1、3、5、7、9、11 月）'], [2, '雙月（2、4、6、8、10、12 月）']] : [])
    .map(([v, l]) => `<option value="${v}" ${Number(m) === v ? 'selected' : ''}>${l}</option>`).join('');
  function tplSheet(t) {
    const sg = t.src && RC.SUGGESTED.find((x) => x.key === t.src);
    const isNew = !t.id;
    openSheet(`<h2>${isNew ? '加入固定支出' : '編輯固定支出'}<button class="x" data-act="close">✕</button></h2>
${sg ? `<div class="hint" style="margin:0 0 6px">${esc(sg.hint)}${sg.url ? ` <a href="${sg.url}" target="_blank" rel="noopener">官方來源</a>` : ''}</div>` : ''}
<div class="lbl">名稱（記帳時會當品項顯示）</div><input class="inp" id="tn" maxlength="20" value="${esc(t.n || '')}" placeholder="例如：房貸">
<div class="row"><div class="sp"><div class="lbl">每期金額（可留空，繳時再填）</div><input class="inp" id="ta" inputmode="decimal" value="${t.a || ''}" placeholder="不預設"></div><div class="sp"><div class="lbl">分類</div><select class="inp" id="tc">${CATS.map((c) => `<option ${c.name === t.c ? 'selected' : ''}>${c.name}</option>`).join('')}</select></div></div>
<div class="lbl">週期 ${t.f ? '' : '<b style="color:#C0301F">請自行確認</b>'}</div><select class="inp" id="tf"><option value="">— 請選擇 —</option>${Object.entries(RC.FREQ).map(([k, l]) => `<option value="${k}" ${t.f === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
<div class="row"><div class="sp" id="tmw"><div class="lbl">月份</div><select class="inp" id="tm">${monthOpts(t.f, t.m)}</select></div><div class="sp"><div class="lbl">到期日（幾號）${t.d ? '' : ' <b style="color:#C0301F">請自行確認</b>'}</div><input class="inp" id="td" type="number" min="1" max="31" inputmode="numeric" value="${t.d || ''}" placeholder="1–31（月底填 31）"></div></div>
<div class="lbl">提前幾天開始提醒</div><input class="inp" id="tl" type="number" min="0" max="60" inputmode="numeric" value="${Number.isFinite(Number(t.lead)) ? t.lead : 7}">
<div id="terr" class="hint" style="color:#C0301F"></div>
<div class="row" style="margin-top:12px">${isNew ? '' : '<button class="btn danger" id="tdel">刪除</button>'}<div class="sp"></div><button class="btn" id="tsave" style="min-width:120px">儲存</button></div>`);
    const fsel = $('#tf'), mw = $('#tmw');
    const sync_ = () => { const f = fsel.value; mw.style.display = f && f !== 'm' ? '' : 'none'; if (f && f !== 'm') { const cur = $('#tm').value; $('#tm').innerHTML = monthOpts(f, cur || t.m); } };
    fsel.onchange = sync_; sync_();
    $('#tsave').onclick = () => {
      const f = fsel.value, name = $('#tn').value.trim(); if (!name) { $('#terr').textContent = '請輸入名稱'; return; }
      const obj = { n: name, a: parseFloat($('#ta').value) > 0 ? parseFloat($('#ta').value) : 0, c: $('#tc').value, f: f || null, d: parseInt($('#td').value, 10) || null, m: f && f !== 'm' ? Number($('#tm').value) || null : null, lead: Math.max(0, Math.min(60, parseInt($('#tl').value, 10) || 0)), s: t.s || todayStr(), sk: t.sk || [], src: t.src || '' };
      obj.on = RC.valid(obj) && (t.id ? t.on !== false : true);
      putDoc(t.id || 'r_' + uid(), obj); closeSheet();
      toast(RC.valid(obj) ? '已儲存，到期前會提醒' : '已存起來，週期還沒填完整，所以先不提醒', null, null, 4000);
    };
    if (!isNew) $('#tdel').onclick = () => { delDoc(t.id); closeSheet(); toast('已刪除固定支出（已記的帳不受影響）'); };
  }
  function paidSheet(tid, due) {
    const t = templates().find((x) => x.id === tid); if (!t) return;
    openSheet(`<h2>${esc(t.n)} 已繳<button class="x" data-act="close">✕</button></h2>
<div class="hint" style="margin:0 0 6px">這期到期日 ${due}；會用這一天記進帳本。</div>
<div class="lbl">實際繳了多少</div><input class="inp" id="pa" inputmode="decimal" value="${t.a || ''}" placeholder="輸入金額">
<label class="hint" style="display:flex;gap:6px;align-items:center;margin-top:10px"><input type="checkbox" id="pr" ${t.a ? '' : 'checked'}> 下次沿用這個金額</label>
<div id="perr" class="hint" style="color:#C0301F"></div>
<div class="row" style="margin-top:12px"><button class="btn alt" id="pskip">這期略過</button><div class="sp"></div><button class="btn" id="psave" style="min-width:130px">記錄已繳</button></div>`);
    setTimeout(() => { if (!t.a) $('#pa').focus(); }, 250);
    $('#psave').onclick = () => {
      const a = parseFloat($('#pa').value); if (!(a > 0)) { $('#perr').textContent = '請輸入金額'; return; }
      const ids = addEntries([{ note: t.n, amount: a, category: t.c, date: due, time: due === todayStr() ? hm(new Date()) : '12:00', rt: t.id, dd: due }]);
      if ($('#pr').checked && a !== t.a) { const { id, ...rest } = t; putDoc(id, Object.assign(rest, { a })); }
      closeSheet(); undoToast(ids, `已記：${t.n} ${money(a)}（${mdLabel(due)}）`);
    };
    $('#pskip').onclick = () => { const { id, ...rest } = t; rest.sk = (rest.sk || []).concat([due]).slice(-8); putDoc(id, rest); closeSheet(); toast('已略過這一期'); };
  }
  function catsSheet() {
    const ls = learned();
    openSheet(`<h2>分類說明<button class="x" data-act="close">✕</button></h2>
${CATS.map((c) => `<div class="drow" style="padding:5px 0"><span>${catIcon(c, 'rec', 30)}</span><div class="dm"><b>${c.name}</b><small>${esc(c.desc)}</small></div></div>`).join('')}
<h3 style="margin:14px 0 4px;font-size:14px">我教過的分類（全家共用）</h3>
${ls.length ? ls.map((l) => `<div class="dev"><div>「${esc(l.w)}」→ ${esc(l.c)}</div><button class="btn alt" style="height:28px;font-size:12px" data-act="forget" data-id="${l.id}">忘記</button></div>`).join('') : '<div class="hint" style="margin:0">還沒有。在記錄裡改一次分類，之後同樣品項就會自動歸到你選的分類。</div>'}`);
  }

  /* ---------- 版面 ---------- */
  const TABS = [['home', '首頁', 't_home'], ['rank', '排行榜', 't_bars'], ['records', '紀錄', 't_cal'], ['me', '我的', 't_user']];
  /* 底部「記帳／語音」按鈕與分頁列：只在啟動時建一次（放在 #app 外面），換頁／同步重畫時完全不動，只更新哪個分頁亮起來 */
  const FABS_HTML = `<button class="fab pen" data-act="type" aria-label="輸入記帳"><svg viewBox="0 0 24 24" fill="none" stroke="#18243C" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z"/></svg></button>
<button class="fab" data-act="voice" aria-label="語音記帳"><svg viewBox="0 0 24 24" fill="none" stroke="#18243C" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0014 0M12 18v4"/></svg></button>`;
  const TAB_ICON = (k, t, ic) => `<button class="tab" data-act="tab" data-v="${k}" aria-label="${t}"><span class="in"><span class="ti" style="-webkit-mask-image:url(/img/${ic}.png);mask-image:url(/img/${ic}.png)"></span><small>${t}</small></span></button>`;
  function updateChrome() {
    const f = $('#fabs'), n = $('#tabs');
    if (!f.firstChild) f.innerHTML = FABS_HTML;
    if (!n.firstChild) n.innerHTML = TABS.map(([k, t, ic]) => TAB_ICON(k, t, ic)).join('');
    [...n.children].forEach((b) => b.classList.toggle('on', ui.view === b.dataset.v || (b.dataset.v === (ui.view === 'fixed' ? 'me' : F.subviews[ui.view]))));
  }
  function render() {
    const app = $('#app');
    const body = Object.assign({ home: homeHTML, rank: rankHTML, records: F.records, me: meHTML, fixed: fixedHTML }, F.views)[ui.view]();
    app.innerHTML = body;
    updateChrome(); F.afterRender();
    if (ui.view === 'me' && S.room) drawQR($('#qrc'), inviteLink());
  }
  FX.onFlashExpire = () => rerender();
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
    box.innerHTML = `<div class="toast${actLabel ? ' has-action' : ''}"><span>${esc(msg)}</span>${actLabel ? `<button id="tact">${esc(actLabel)}</button>` : ''}</div>`;
    if (actLabel) $('#tact').onclick = () => { box.innerHTML = ''; act(); };
    toastT = setTimeout(() => { box.innerHTML = ''; }, ms || 6000);
  }
  let onSheetClose = null;
  function openSheet(html, onClose) { $('#sheet').innerHTML = html; $('#mask').classList.add('show'); requestAnimationFrame(() => { if ($('#mask').classList.contains('show')) $('#sheet').classList.add('show'); }); onSheetClose = onClose || null; }
  function closeSheet() { $('#sheet').classList.remove('show'); $('#mask').classList.remove('show'); const f = onSheetClose; onSheetClose = null; if (f) f(); }
  $('#mask').addEventListener('click', () => closeSheet());

  /* ---------- 記帳資料 ---------- */
  function addEntries(items, source) {
    const now = new Date(); const ids = [];
    items.forEach((it, k) => {
      const e = { id: uid() + k, d: it.date || todayStr(), t: it.time || hm(now), c: it.category || P.categorize(P.baseName(it.note), learned()), n: String(it.note || '').slice(0, 40), a: Number(it.amount), by: S.name || '', u: Date.now() + k };
      if (it.rt) { e.rt = it.rt; e.dd = it.dd; }
      S.entries[e.id] = e; S.dirty[e.id] = 1; ids.push(e.id);
    });
    save(); schedulePush(); rerender(); F.afterSave(ids); return ids;
  }
  function putEntry(e) { e.u = Math.max(Date.now(), (S.entries[e.id] && S.entries[e.id].u + 1) || 0); S.entries[e.id] = e; S.dirty[e.id] = 1; save(); schedulePush(); rerender(); F.afterSave([e.id]); }
  function delEntries(ids) { ids.forEach((id) => { const e = S.entries[id]; if (!e) return; S.entries[id] = Object.assign({}, e, { x: 1, u: Math.max(Date.now(), e.u + 1) }); S.dirty[id] = 1; }); save(); schedulePush(); rerender(); }
  const undoToast = (ids, msg) => toast(msg, '復原', () => delEntries(ids), 8000);
  const summary = (items) => items.map((i) => `${i.note} ${money(i.amount)}`).join('、');


  /* ---------- 常用品項一鍵記 ---------- */
  const STARTERS = ['午餐', '咖啡', '捷運', '超市'];
  const qkey = (n) => String(n || '').trim().toLowerCase();
  FX.setVibrate(() => !!S.set.vibrate);
  const haptic = () => FX.buzz(24);
  function qdocs() { const m = {}; Object.values(S.docs).filter((d) => d.id[0] === 'q' && !d.x).forEach((d) => { try { const o = JSON.parse(d.j); if (o && o.k) m[o.k] = o; } catch (e) {} }); return m; }
  function quickItems() {
    const st = {};
    live().filter((e) => !e.rt && e.n && e.n !== '其他').sort((a, b) => (a.d + a.t + a.u < b.d + b.t + b.u ? -1 : 1)).forEach((e) => {
      const bn = P.baseName(e.n) || e.n; const k = qkey(bn); const o = st[k] || (st[k] = { k, n: bn, cnt: 0, amts: [] });
      o.cnt++; o.n = bn; o.c = e.c; o.last = e.a; o.at = e.d + e.t + e.u; o.amts.push(e.a);
    });
    const qd = qdocs();
    const all = Object.values(st).map((o) => {
      const recent = o.amts.slice(-10), f = {}; recent.forEach((a) => { f[a] = (f[a] || 0) + 1; });
      let best = o.last, bc = 0; Object.keys(f).forEach((a) => { const c = f[a]; if (c > bc || (c === bc && recent.lastIndexOf(+a) > recent.lastIndexOf(best))) { best = +a; bc = c; } });
      const q = qd[o.k] || {};
      return Object.assign({}, o, { a: q.a > 0 ? q.a : best, pin: !!q.pin, hide: !!q.hide });
    });
    const rank = (a, b) => b.cnt - a.cnt || (a.at < b.at ? 1 : -1);
    const solid = all.filter((x) => x.cnt >= 2 || x.pin), few = solid.filter((x) => !x.hide).length < 4;
    const pool = all.filter((x) => !x.hide && (x.cnt >= 2 || x.pin || few));
    let vis = pool.filter((x) => x.pin).sort(rank).concat(pool.filter((x) => !x.pin).sort(rank)).slice(0, 8);
    // 這一次停在首頁期間順序固定（點了不會整排跳動）；離開再回首頁、置頂／隱藏後才重排
    if (ui.qOrder) { const ix = (x) => { const i = ui.qOrder.indexOf(x.k); return i < 0 ? 99 : i; }; if (vis.every((x) => ui.qOrder.includes(x.k)) || vis.length >= 1) { const keep = vis.slice().sort((a, b) => ix(a) - ix(b)); vis = keep; } }
    else ui.qOrder = vis.map((x) => x.k);
    return { vis, hidden: all.filter((x) => x.hide).sort(rank), all };
  }
  function quickHTML() {
    const { vis, hidden } = quickItems();
    const tile = (it, starter) => {
      const c = CATS[catIdx(starter ? P.categorize(it.n, learned()) : it.c)];
      const on = ui.flashK === it.k;
      return `<div class="qa hold-btn ${on ? 'done' : ''} ${it.pin ? 'pin' : ''}" role="button" tabindex="0" data-act="${starter ? 'qa-start' : 'qa'}" data-k="${esc(it.k)}" data-n="${esc(it.n)}">${starter ? '' : `<i class="qe" data-act="qa-edit" data-k="${esc(it.k)}" aria-label="調整">⋯</i>`}<span class="qi">${on ? '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="#2E8B57" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>' : catIcon(c, 'rec', 34)}</span><b>${esc(it.n)}</b><small>${starter ? '輸入金額' : money(it.a)}</small></div>`;
    };
    if (!vis.length) return `<div class="card quick"><div class="qh2"><b>⚡ 常用品項</b>${hidden.length ? '<button class="more" data-act="qa-manage">已隱藏 ' + hidden.length + '</button>' : ''}</div><div class="qgrid">${STARTERS.map((n) => tile({ n, k: qkey(n) }, true)).join('')}</div><div class="hint" style="margin:6px 2px 2px">記幾筆之後，這裡會自動變成你最常記的品項，一點就記。</div></div>`;
    return `<div class="card quick"><div class="qh2"><b>⚡ 常用品項</b><span class="hint" style="margin:0">點一下就記・長按可調整</span>${hidden.length ? '<button class="more" data-act="qa-manage">已隱藏 ' + hidden.length + '</button>' : ''}</div><div class="qgrid">${vis.map((it) => tile(it, false)).join('')}</div></div>`;
  }
  const qFind = (k) => quickItems().all.find((x) => x.k === k);
  function quickTap(k) {
    const it = qFind(k); if (!it) return;
    if (ui.flashK === k) return; // 防連點
    if (!(it.a > 0)) return qaSheet(it);
    const ids = addEntries([{ note: it.n, amount: it.a, category: it.c }]); haptic();
    ui.flashK = k; render();
    setTimeout(() => { if (ui.flashK === k) { ui.flashK = null; if (ui.view === 'home') render(); } }, 800);
    toast(`已記：${it.n} ${money(it.a)}`, '復原', () => delEntries(ids), 3000);
  }
  function qPut(it, patch) {
    ui.qOrder = null;
    const id = 'q_' + hash36(it.k); const old = qdocs()[it.k] || { k: it.k, n: it.n };
    putDoc(id, Object.assign({}, old, { n: it.n }, patch));
  }
  function qaSheet(it) {
    const cat = CATS[catIdx(it.starter ? P.categorize(it.n, learned()) : it.c)];
    let amt = it.a > 0 ? String(it.a) : '';
    openSheet(`<h2><span style="display:inline-flex;vertical-align:middle;margin-right:8px">${catIcon(cat, 'rec', 30)}</span>${esc(it.n)}<button class="x" data-act="close">✕</button></h2>
<div class="qamt"><small>金額</small><b id="qd"></b></div>
<div class="kp" id="kp">${['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0', '⌫'].map((k) => `<button data-kp="${k}">${k}</button>`).join('')}</div>
${it.starter ? '' : '<label class="hint ck"><input type="checkbox" id="qdef"> 以後這個金額當預設</label>'}
<div class="row"><button class="btn" id="qgo" style="flex:1">記一筆</button></div>
${it.starter ? '' : `<div class="row" style="margin-top:8px"><button class="btn alt" id="qpin">${it.pin ? '取消置頂' : '📌 置頂'}</button><div class="sp"></div><button class="btn alt" id="qhide">從首頁隱藏</button></div>`}`);
    const show = () => { $('#qd').textContent = amt ? money(Number(amt)) : '$ 0'; };
    show();
    $('#kp').onclick = (ev) => { const b = ev.target.closest('[data-kp]'); if (!b) return; const k = b.dataset.kp; if (k === '⌫') amt = amt.slice(0, -1); else if (amt.length < 8 && !(amt === '' && (k === '0' || k === '00'))) amt += k; show(); FX.buzz(12); };
    $('#qgo').onclick = () => {
      const a = Number(amt); if (!(a > 0)) { const bx = $('#qd').parentNode; bx.classList.remove('dup-flash'); void bx.offsetWidth; bx.classList.add('dup-flash'); FX.buzz([40, 50, 40, 50, 40]); FX.holdBuzz(500); return; }
      const ids = addEntries([{ note: it.n, amount: a, category: it.starter ? P.categorize(it.n, learned()) : it.c }]);
      if (!it.starter && $('#qdef') && $('#qdef').checked) qPut(it, { a });
      closeSheet(); haptic(); toast(`已記：${it.n} ${money(a)}`, '復原', () => delEntries(ids), 3000);
    };
    if (!it.starter) {
      $('#qpin').onclick = () => { qPut(it, { pin: it.pin ? 0 : 1 }); closeSheet(); toast(it.pin ? '已取消置頂' : '已置頂（全家共用）', null, null, 2500); };
      $('#qhide').onclick = () => { qPut(it, { hide: 1, pin: 0 }); closeSheet(); toast('已從首頁隱藏「' + it.n + '」', '復原', () => qPut(it, { hide: 0 }), 5000); };
    }
  }
  function qaManage() {
    const { hidden } = quickItems();
    openSheet(`<h2>已隱藏的常用品項<button class="x" data-act="close">✕</button></h2>${hidden.length ? hidden.map((it) => `<div class="dev"><div>${esc(it.n)}　<small style="color:#66728A">${money(it.a)}・記過 ${it.cnt} 次</small></div><button class="btn alt" style="height:28px;font-size:12px" data-act="qa-show" data-k="${esc(it.k)}">顯示</button></div>`).join('') : '<div class="hint">沒有隱藏的品項。</div>'}`);
  }
  // 長按調整：沿用拍賣場的長按填滿（armHoldFill）＋計時
  FX.bindHold('.qa[data-act=qa]', 500, (btn) => { FX.buzz(20); const it = qFind(btn.dataset.k); if (it) qaSheet(it); });
  document.addEventListener('contextmenu', (ev) => { if (ev.target.closest && ev.target.closest('.qa')) ev.preventDefault(); });

  /* ---------- 輸入記帳（打字） ---------- */
  function typeSheet(prefill) {
    openSheet(`<h2>記一筆<button class="x" data-act="close">✕</button></h2>
<input class="inp" id="qt" placeholder="例如：午餐 120、捷運40、昨天超市六百八" autocomplete="off" enterkeyhint="done" value="${esc(prefill || '')}">
${F.tagChips('#qt')}<div id="qpv"></div>
<div class="hint">可一次輸入多筆：「早餐50 咖啡85」。分類會自動判斷，記完可改。${window.SpeechRecognition || window.webkitSpeechRecognition ? '' : '<br>此瀏覽器不支援語音辨識：請用鍵盤上的 🎤 聽寫。'}</div>
<div class="row" style="margin-top:12px"><button class="btn alt" data-act="close">取消</button><div class="sp"></div><button class="btn" id="qgo" style="min-width:120px">記下來</button></div>`);
    const inp = $('#qt'), pv = $('#qpv');
    const upd = () => {
      const r = P.parse(inp.value, popts());
      pv.innerHTML = inp.value.trim() && !r.error ? `<div class="pv ${r.uncertain ? 'wr' : ''}">${r.items.map((i) => `<div><span>${esc(i.note)}　<small style="color:#66728A">${i.category}${i.date ? ' · ' + i.date.slice(5).replace('-', '/') : ''}</small></span><b>- ${money(i.amount)}</b></div>`).join('')}${r.items.length > 1 ? `<div style="border-top:1px dashed #E1E5EC;margin-top:4px;padding-top:4px;color:#66728A"><span>共 ${r.items.length} 筆</span><b>- ${money(r.items.reduce((a, x) => a + x.amount, 0))}</b></div>` : ''}</div>${r.uncertain ? `<div class="hint" style="color:#C0301F">⚠ ${r.warn.map((w) => esc(w.text)).join('；')}。按「記下來」會先讓你確認。</div>` : ''}` : inp.value.trim() ? `<div class="hint" style="color:#C0301F">${r.error}（要有金額，例如 午餐 120）</div>` : '';
      return r;
    };
    const go = () => {
      const r = upd(); if (r.error) { inp.focus(); return; }
      if (r.uncertain) { // 不確定 → 進確認畫面（可逐筆修改／刪除），不直接存
        openSheet('', voiceCleanup); V.active = false; V.typed = true; V.heard = inp.value; V.state = 'confirm'; V.cdEnd = Infinity;
        V.pending = r.items.map((i) => ({ note: i.note, amount: i.amount, category: i.category, autoCat: i.category, date: i.date, warn: i.warn || null })); V.warn = r.warn.map((w) => w.text);
        r.warn.filter((w) => w.type === 'noamount' && w.note).forEach((w) => V.pending.push({ note: w.note, amount: 0, category: P.categorize(w.note, learned()), autoCat: P.categorize(w.note, learned()), date: null, warn: ['noamount'] }));
        renderVoice(); return;
      }
      const ids = addEntries(r.items.map((i) => Object.assign({}, i))); closeSheet(); undoToast(ids, '已記：' + summary(r.items));
    };
    inp.addEventListener('input', upd); inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); }); $('#qgo').onclick = go;
    upd(); F.markTags('#qt'); inp.addEventListener('input', () => F.markTags('#qt')); setTimeout(() => inp.focus(), 250);
  }

  /* ---------- 編輯 / 刪除 ---------- */
  function editSheet(id) {
    const e = S.entries[id]; if (!e || e.x) return;
    openSheet(`<h2>編輯記錄<button class="x" data-act="close">✕</button></h2>
<div class="lbl">品項（可加 #標籤）</div><input class="inp" id="en" value="${esc(e.n)}" maxlength="40">${F.tagChips('#en')}
<div class="lbl">金額</div><input class="inp" id="ea" inputmode="decimal" value="${e.a}">
<div class="lbl">分類</div><div class="chips" id="ec">${CATS.map((c) => `<button class="chip ${c.name === e.c ? 'on' : ''}" data-cat="${c.name}">${c.name}</button>`).join('')}</div>
<div class="row" style="margin-top:6px"><div class="sp"><div class="lbl">日期</div><input class="inp" id="ed" type="date" value="${e.d}"></div><div class="sp"><div class="lbl">時間</div><input class="inp" id="et" type="time" value="${e.t}"></div></div>
${e.by ? `<div class="hint">由「${esc(e.by)}」記錄</div>` : ''}
<div class="row" style="margin-top:14px"><button class="btn danger" id="edel">刪除</button><div class="sp"></div><button class="btn" id="esave" style="min-width:120px">儲存</button></div>`);
    let cat = e.c; F.markTags('#en'); $('#en').addEventListener('input', () => F.markTags('#en'));
    $('#ec').onclick = (ev) => { const b = ev.target.closest('[data-cat]'); if (!b) return; cat = b.dataset.cat; [...$('#ec').children].forEach((x) => x.classList.toggle('on', x === b)); };
    $('#esave').onclick = () => {
      const a = parseFloat($('#ea').value);
      if (!(a > 0)) { $('#ea').focus(); return; }
      const n = $('#en').value.trim() || '其他';
      if (cat !== e.c) learnCategory(n, cat);
      putEntry(Object.assign({}, e, { n, a, c: cat, d: $('#ed').value || e.d, t: $('#et').value || e.t })); closeSheet();
    };
    $('#edel').onclick = () => { delEntries([id]); closeSheet(); toast('已刪除', '復原', () => { const cur = S.entries[id]; const r = Object.assign({}, cur); delete r.x; putEntry(r); }, 8000); };
  }

  /* ---------- 語音 ---------- */
  const SRC = window.SpeechRecognition || window.webkitSpeechRecognition;
  const V = { active: false, rec: null, kind: '', finals: [], heard: '', pending: null, timer: null, lastKey: '', lastAt: 0, lastSaved: [], err: '', started: 0, state: 'listen', msg: '' };
  window.__duck.V = V;
  const speak = (text, cb) => {
    if (!S.set.readback || !window.speechSynthesis) return cb();
    let done = false; const fin = () => { if (!done) { done = true; clearTimeout(tm); cb(); } };
    const tm = setTimeout(fin, 4500);
    try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.lang = 'zh-TW'; u.rate = 1.05; u.onend = fin; u.onerror = fin; speechSynthesis.speak(u); } catch (e) { fin(); }
  };
  const readback = (items) => items.map((i) => `${i.note}，${i.amount}元`).join('，');

  const ENV = { line: /\bLine\//i.test(navigator.userAgent), ios: /iPhone|iPad|iPod/.test(navigator.userAgent), secure: window.isSecureContext !== false };
  const isStandalone = () => { try { if (window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform()) return true; return (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true; } catch (e) { return false; } };
  const KB_HINT = ENV.ios ? 'iPhone：按「改用打字」，再點鍵盤右下角的 🎤 聽寫，一樣能用說的。' : '也可以按「改用打字」，用鍵盤上的 🎤 聽寫。';
  function voiceBlock() {
    if (ENV.line) return ['LINE 內建瀏覽器不能用語音辨識', '請點右上角「⋯」→「用其他瀏覽器開啟」（Safari／Chrome）。'];
    if (!ENV.secure) return ['這個網址不是 https，瀏覽器不開放麥克風', '請用 https 網址（' + location.host + '）開啟。'];
    if (!SRC) return ['這個瀏覽器不支援語音辨識', '建議改用 Chrome（Android）或 Safari（iPhone）。'];
    return null;
  }
  function blockedSheet(b) {
    openSheet(`<h2>語音記帳<button class="x" data-act="close">✕</button></h2><div class="heard" style="min-height:0;font-size:16px;font-weight:800;color:#C0301F">${esc(b[0])}</div><div class="hint">${esc(b[1])}</div><div class="hint">${esc(KB_HINT)}</div><div class="row" style="margin-top:12px"><button class="btn alt" data-act="close">關閉</button><div class="sp"></div><button class="btn" data-act="type" style="min-width:130px">改用打字</button></div>`);
  }
  function voiceOpen(opts) {
    opts = opts || {};
    const b = voiceBlock(); if (b) { blockedSheet(b); return; }
    V.active = true; V.pending = null; V.typed = false; V.warn = []; V.heard = ''; V.msg = ''; V.err = ''; V.state = 'listen'; V.started = Date.now(); V.auto = !!opts.auto; V.userStarted = !opts.auto;
    renderVoice(); openSheet($('#sheet').innerHTML, voiceCleanup); startListen('main');
  }
  function voiceCleanup() { V.active = false; stopRec(); clearTimeout(V.timer); V.pending = null; try { speechSynthesis.cancel(); } catch (e) {} }
  function stopRec() { const r = V.rec; V.rec = null; if (r) { try { r.onresult = r.onend = r.onerror = null; r.abort(); } catch (e) {} } }
  function startListen(kind) {
    stopRec(); if (!V.active) return;
    const rec = new SRC(); V.rec = rec; V.kind = kind; V.finals = []; V.err = ''; if (kind === 'main') V.heard = '';
    V.t0 = Date.now(); rec.lang = 'zh-TW'; rec.interimResults = true; rec.maxAlternatives = 5; rec.continuous = false;
    rec.onresult = (e) => {
      let interim = ''; const finals = [];
      for (let i = 0; i < e.results.length; i++) {
        const r = e.results[i]; const alts = []; for (let k = 0; k < r.length; k++) alts.push(r[k].transcript);
        if (r.isFinal) finals.push(P.pickAlt(alts, popts())); else interim += alts[0];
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
    // 開啟即聽被瀏覽器擋住（需要手勢）：改成一個大大的「開始講」
    if (V.auto && !V.userStarted && !V.finals.length && !V.heard && (/not-allowed|service-not-allowed|start/.test(V.err) || Date.now() - V.t0 < 900)) { V.state = 'tap'; V.msg = ''; renderVoice(); return; }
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
      const r = P.parse(text, popts());
      if (!r.error) return setPending(r.items, text, r);
      if (kind === 'cmd' && V.cdEnd - Date.now() > 900) startListen('cmd'); return;
    }
    if (P.UNDO_RE.test(key)) { if (V.lastSaved.length) { delEntries(V.lastSaved); toast('已復原上一筆', null, null, 3000); V.lastSaved = []; speak('已復原', () => {}); } else toast('沒有可復原的記錄', null, null, 2500); return resume(); }
    if (P.CONFIRM_RE.test(key) || P.CANCEL_RE.test(key)) return resume();
    const r = P.parse(text, popts());
    if (r.error) { V.heard = text; V.msg = '沒聽到金額，請再說一次，例如「午餐一百二」'; renderVoice(); return resume(); }
    setPending(r.items, text, r);
  }
  function resume() { if (!V.active) return; if (S.set.cont) startListen('main'); else { V.state = 'listen'; renderVoice(); } }
  function setPending(items, text, r) {
    stopRec(); clearTimeout(V.timer);
    V.pending = items.map((i) => ({ note: i.note, amount: i.amount, category: i.category, autoCat: i.category, date: i.date, warn: i.warn || null }));
    V.warn = [];
    if (r && r.uncertain) { // 有不確定的地方：不自動儲存。有品項沒金額的，補一列讓使用者填
      V.warn = r.warn.map((w) => w.text);
      r.warn.filter((w) => w.type === 'noamount' && w.note).forEach((w) => V.pending.push({ note: w.note, amount: 0, category: P.categorize(w.note, learned()), autoCat: P.categorize(w.note, learned()), date: null, warn: ['noamount'] }));
    }
    V.state = 'confirm'; V.heard = text; V.cdEnd = Infinity; renderVoice();
    const sure = !V.warn.length;
    const go = () => { if (!V.active || !V.pending) return; if (sure) startCountdown(); else { V.cdEnd = Infinity; const bar = $('#cdbar'); if (bar) bar.parentNode.classList.add('hidden'); } if (S.set.cmd) startListen('cmd'); };
    speak((V.pending.length > 1 ? '一共 ' + V.pending.length + ' 筆，' : '') + readback(V.pending.filter((i) => i.amount > 0)) + (sure ? '' : '。有幾處我不確定，請看一下再按儲存'), go);
  }
  function startCountdown() {
    clearTimeout(V.timer); const sec = V.warn && V.warn.length ? 0 : S.set.auto; const bar = $('#cdbar');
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
    items.forEach((i) => { if (i.manual && i.category !== i.autoCat) learnCategory(i.note, i.category); });
    const ids = addEntries(items); V.lastSaved = ids;
    undoToast(ids, '已記：' + summary(items));
    if (V.active && S.set.cont) { V.state = 'listen'; V.msg = ''; renderVoice(); setTimeout(() => startListen('main'), 300); } else closeSheet();
  }
  function cancelPending() {
    V.pending = null; clearTimeout(V.timer); stopRec(); toast('已取消，沒有記錄', null, null, 2500);
    if (V.active && S.set.cont) { V.state = 'listen'; V.msg = ''; renderVoice(); setTimeout(() => startListen('main'), 300); } else closeSheet();
  }
  function renderVoice() {
    const sure = !(V.warn && V.warn.length), autoOn = S.set.auto && sure && !V.typed;
    const rowH = (p, i) => `<div class="pv ${p.warn && p.warn.length ? 'wr' : ''}" style="margin-top:8px"><div class="row"><input class="inp vp" data-i="${i}" data-k="note" value="${esc(p.note)}" placeholder="品項" style="height:38px;font-size:15px"><input class="inp vp" data-i="${i}" data-k="amount" inputmode="decimal" value="${p.amount || ''}" placeholder="金額" style="height:38px;font-size:15px;width:96px;text-align:right"><button class="rm" data-act="vdel" data-i="${i}" aria-label="刪除這筆">✕</button></div>
<select class="inp vs" data-i="${i}" style="height:36px;font-size:14px;margin-top:6px">${CATS.map((c) => `<option ${c.name === p.category ? 'selected' : ''}>${c.name}</option>`).join('')}</select></div>`;
    let h;
    if (V.state === 'confirm' && V.pending) {
      const n = V.pending.length;
      h = `<h2>${sure ? (n > 1 ? '確認這 ' + n + ' 筆？' : '確認這筆？') : '請確認這 ' + n + ' 筆'}<button class="x" data-act="close">✕</button></h2>
<div class="heard" style="font-size:13px;color:#66728A;min-height:0">${V.typed ? '輸入' : '聽到'}：${esc(V.heard)}</div>
${sure ? '' : `<div class="warnbox"><b>⚠ 有 ${V.warn.length} 處不確定，所以沒有自動儲存</b>${V.warn.map((w) => '<div>・' + esc(w) + '</div>').join('')}</div>`}
${V.pending.map(rowH).join('')}
<div class="row" style="margin-top:8px"><button class="btn alt" data-act="vadd" style="height:32px;font-size:13px;padding:0 14px">＋ 加一筆</button></div>
<div class="cd ${autoOn ? '' : 'hidden'}"><div id="cdbar"></div></div>
<div class="row"><button class="btn alt" data-act="vcancel" style="flex:1">取消</button><button class="btn" data-act="vsave" style="flex:2">${autoOn ? '對，現在存' : '儲存'}</button></div>
<div class="hint" style="text-align:center">${autoOn ? S.set.auto + ' 秒後自動儲存；' : ''}${V.typed ? '' : '說「對」立刻存、「取消」不存；'}點欄位可修改，✕ 刪掉那一筆。</div>`;
    } else if (V.state === 'tap') {
      h = `<h2>語音記帳<button class="x" data-act="close">✕</button></h2>
<div class="micbig" id="micbig" data-act="vmic"><svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#18243C" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0014 0M12 18v4"/></svg></div>
<button class="btn big" data-act="vmic" style="width:100%;height:52px;font-size:18px;margin-top:6px">開始講</button>
<div class="hint" style="text-align:center">手機的安全規定：要點一下才能開麥克風。按「開始講」，再說「午餐一百二 咖啡六十」。</div>
<div class="hint" style="text-align:center">${esc(KB_HINT)}</div>
<div class="row" style="margin-top:8px"><button class="btn alt" data-act="type">改用打字</button><div class="sp"></div><button class="btn alt" data-act="close">關閉</button></div>`;
    } else {
      h = `<h2>語音記帳<button class="x" data-act="close">✕</button></h2>
<div class="micbig ${V.rec ? 'on' : ''}" id="micbig" data-act="vmic"><svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#18243C" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0014 0M12 18v4"/></svg></div>
<div class="heard" id="heard">${esc(V.heard)}</div>
<div class="hint" style="text-align:center;color:${V.msg ? '#C0301F' : '#66728A'}">${esc(V.msg) || '說「午餐一百二」「超市六百八十」「捷運四十」，可一次說多筆：「午餐一百二 咖啡六十 捷運四十」'}</div>
<div class="set" style="margin-top:8px"><span>連續聆聽</span><button class="sw ${S.set.cont ? 'on' : ''}" data-act="tog" data-k="cont" aria-label="連續"></button></div>
<div class="row" style="margin-top:8px"><button class="btn alt" data-act="type">改用打字</button><div class="sp"></div><button class="btn alt" data-act="close">關閉</button></div>`;
    }
    $('#sheet').innerHTML = h;
  }
  // 確認面板內的編輯
  document.addEventListener('input', (ev) => { const t = ev.target; if (t.classList && t.classList.contains('vp') && V.pending) { const p = V.pending[+t.dataset.i]; if (t.dataset.k === 'note') { p.note = t.value; if (!p.manual) { const c2 = P.categorize(t.value, learned()); if (c2 !== '其他支出') { p.category = c2; p.autoCat = c2; } } } else p.amount = parseFloat(t.value) || 0; } });
  document.addEventListener('change', (ev) => { const t = ev.target; if (!t.classList || !t.classList.contains('vs') || !V.pending) return; pauseCountdown(); const p = V.pending[+t.dataset.i]; p.category = t.value; p.manual = true; });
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
      const rec = (id) => (isDocId(id) ? S.docs[id] : S.entries[id]);
      const sent = {}; chunk.forEach((id) => { sent[id] = rec(id) && rec(id).u; });
      const changes = chunk.map(rec).filter(Boolean).map((e) => (isDocId(e.id) ? { id: e.id, u: e.u, j: e.j, x: e.x ? 1 : undefined } : { id: e.id, d: e.d, t: e.t, c: e.c, n: e.n, a: e.a, by: e.by, u: e.u, rt: e.rt, dd: e.dd, x: e.x ? 1 : undefined }));
      let slowT = setTimeout(() => { ui.sync = 'wake'; if (ui.view === 'me') rerender(); }, 6000);
      let res; try { res = await post('/api/sync', { rid: r.rid, did: r.did, since: S.since, changes, v: 4, deviceName: S.name || '裝置' }); } finally { clearTimeout(slowT); }
      if (res.status === 410) { AC.dropped('deleted'); return; }
      if (res.status === 401) { ui.sync = 'bad'; ui.syncMsg = '房間已失效，請重新加入'; rerender(); return; }
      if (res.status !== 200) throw new Error('http ' + res.status);
      const b = res.body;
      if (b.reset) { // 伺服器資料被清空（或遺失）：把本機全部資料重新上傳
        Object.keys(S.entries).concat(Object.keys(S.docs)).forEach((id) => { S.dirty[id] = 1; }); S.since = 0; again = true;
      } else {
        chunk.forEach((id) => { if (rec(id) && rec(id).u === sent[id]) delete S.dirty[id]; });
        S.since = b.rev;
      }
      (b.changes || []).forEach((c) => {
        if (isDocId(c.id)) { const cd = S.docs[c.id]; if (cd && cd.u > c.u) return; S.docs[c.id] = Object.assign({ id: c.id, u: c.u, j: c.j || '' }, c.x ? { x: 1 } : {}); delete S.dirty[c.id]; return; }
        const cur = S.entries[c.id];
        if (cur && S.dirty[c.id] && cur.u > c.u) return; // 本機較新，等上傳
        if (cur && cur.u > c.u) return;
        if (S.since > 0 && !c.x && c.by !== S.name && !(cur && cur.u >= c.u)) FX.flashRemote(c.id); // 對方寫進來的 → 閃一下
        const e = { id: c.id, d: c.d, t: c.t, c: c.c, n: c.n, a: c.a, by: c.by, u: c.u }; if (c.rt) { e.rt = c.rt; e.dd = c.dd; } if (c.x) e.x = 1;
        S.entries[c.id] = e; if (!(S.dirty[c.id] && cur && cur.u === c.u)) delete S.dirty[c.id];
      });
      if (Object.keys(S.dirty).length) again = true;
      saveNow(); backoff = 0; ui.sync = 'ok'; ui.syncMsg = ''; rerender(); F.afterSync();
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
    const b = res.body; adoptRoom(b); AC.afterJoin(b);
    return b;
  }
  function adoptRoom(b) {
    S.room = { code: b.code, rid: b.rid, did: b.did, token: b.token }; S.since = 0; S.welcomed = true;
    Object.keys(S.entries).concat(Object.keys(S.docs)).forEach((id) => { S.dirty[id] = 1; }); saveNow(); ui.devices = null; startSync(); render();
  }
  function dropRoom() { S.room = null; S.since = 0; S.dirty = {}; saveNow(); if (ws) { ws.onclose = null; ws.close(); ws = null; } clearInterval(pollT); ui.sync = 'off'; ui.devices = null; render(); }
  const deviceLabel = () => (/iPhone|iPad/.test(navigator.userAgent) ? 'iPhone' : /Android/.test(navigator.userAgent) ? 'Android' : '電腦') + (S.name ? '・' + S.name : '');

  /* ---------- 加入 / 建立 / 掃描 ---------- */
  function nameField() { return `<div class="lbl">你的稱呼（記錄會標上是誰記的）</div><input class="inp" id="wn" maxlength="10" placeholder="例如：老公、老婆" value="${esc(S.name)}">`; }
  function readName() { const el = $('#wn'); if (el) { S.name = el.value.trim().slice(0, 10); save(); } }
  function welcomeSheet() {
    openSheet(`<div class="welcome"><img src="/icons/icon-192.png" alt="小鴨"><h2>歡迎使用小鴨記帳本</h2><div class="hint" style="margin:0 0 8px">只記家庭支出。建立房間後，另一半掃 QR 就能共用同一本帳，兩支手機即時同步。</div></div>${nameField()}
<button class="btn big" data-act="wcreate" style="margin-top:14px">建立新房間（我先建立）</button>
<button class="btn big alt" data-act="scan" style="margin-top:8px">掃描 QR 加入（另一半已建立）</button>
<button class="btn big alt" data-act="joincode" style="margin-top:8px">輸入房間代碼加入</button>
${AC.welcomeLink()}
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
  // 通用掃描：title/hint 顯示在畫面上；handler(text) 回傳 true 代表這顆碼用掉了（會關掉相機）。opts.photo = 可從相簿選照片
  async function decodeImage(file) {
    let bmp; try { bmp = await createImageBitmap(file); } catch (e) { bmp = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = URL.createObjectURL(file); }); }
    const W0 = bmp.width, H0 = bmp.height, out = [];
    const cv = document.createElement('canvas'), g = cv.getContext('2d', { willReadFrequently: true });
    let det = null; if ('BarcodeDetector' in window) { try { det = new BarcodeDetector({ formats: ['qr_code'] }); } catch (e) { det = null; } }
    if (typeof jsQR !== 'function') await loadScript('/jsqr.js');
    for (const maxW of [1000, 640, 1600]) {
      const sc = Math.min(1, maxW / W0); cv.width = Math.round(W0 * sc); cv.height = Math.round(H0 * sc); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(bmp, 0, 0, cv.width, cv.height);
      if (det) { try { (await det.detect(cv)).forEach((r) => { if (r.rawValue && out.indexOf(r.rawValue) < 0) out.push(r.rawValue); }); } catch (e) {} }
      for (let k = 0; k < 3; k++) { // 一張收據有兩顆 QR：解出一顆就把它塗白，再找下一顆
        const d = g.getImageData(0, 0, cv.width, cv.height); const q = jsQR(d.data, cv.width, cv.height, { inversionAttempts: 'attemptBoth' }); if (!q) break;
        if (out.indexOf(q.data) < 0) out.push(q.data);
        const L = q.location, xs = [L.topLeftCorner.x, L.topRightCorner.x, L.bottomLeftCorner.x, L.bottomRightCorner.x], ys = [L.topLeftCorner.y, L.topRightCorner.y, L.bottomLeftCorner.y, L.bottomRightCorner.y];
        g.fillStyle = '#fff'; g.fillRect(Math.min(...xs) - 6, Math.min(...ys) - 6, Math.max(...xs) - Math.min(...xs) + 12, Math.max(...ys) - Math.min(...ys) + 12);
      }
      if (out.length >= 2) break;
    }
    return out;
  }
  function scanWith(title, hint, handler, opts) {
    opts = opts || {};
    openSheet(`<h2>${esc(title)}<button class="x" data-act="close">✕</button></h2><video class="scanv" id="sv" playsinline muted></video><div id="werr" class="hint" style="text-align:center">${esc(hint)}</div>${opts.extra || ''}<div class="row" style="margin-top:10px">${opts.photo ? '<button class="btn alt" id="spick">從相簿選照片</button><input type="file" id="sfile" accept="image/*" style="display:none">' : ''}<div class="sp"></div><button class="btn alt" data-act="close">取消</button></div>`, () => { if (scanStop) scanStop(); });
    runScan(handler);
    if (opts.photo) {
      $('#spick').onclick = () => $('#sfile').click();
      $('#sfile').onchange = async (ev) => {
        const f = ev.target.files && ev.target.files[0]; if (!f) return; const el = $('#werr'); if (el) el.textContent = '讀取照片中…';
        let texts = []; try { texts = await decodeImage(f); } catch (e) {}
        let ok = false; for (const t of texts) { if (handler(t)) { ok = true; break; } }
        if (ok) { if (scanStop) scanStop(); } else { const e2 = $('#werr'); if (e2) e2.textContent = '這張照片裡沒有找到可用的 QR（請拍清楚、對焦、整張發票入鏡）'; }
      };
    }
  }
  async function runScan(handler) {
    handler = handler || ((text) => { const code = extractCode(text); if (code) { scanStop && scanStop(); closeSheet(); setTimeout(() => joinConfirm(code), 300); return true; } return false; });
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
          let texts = [];
          if (det) { const r = await det.detect(v); texts = (r || []).map((x) => x.rawValue); }
          else if (v.videoWidth) { const w = 360, h = Math.round((360 * v.videoHeight) / v.videoWidth); cv.width = w; cv.height = h; g.drawImage(v, 0, 0, w, h); const d = g.getImageData(0, 0, w, h); const q = jsQR(d.data, w, h, { inversionAttempts: 'attemptBoth' }); if (q) texts = [q.data]; }
          for (const text of texts) { if (text && handler(text)) { scanStop && scanStop(); return; } }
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
      case 'tab': ui.view = el.dataset.v; ui.q = ''; ui.qOrder = null; FX.pageTransition(() => { render(); window.scrollTo(0, 0); }); if (ui.view === 'me') { loadDevices(); AC.onMe(); } break;
      case 'edit': editSheet(el.dataset.id); break;
      case 'close': closeSheet(); break;
      case 'type': if (V.active) { voiceCleanup(); } typeSheet(''); break;
      case 'voice': voiceOpen(); break;
      case 'vmic': if (!V.rec) { V.msg = ''; V.userStarted = true; V.state = 'listen'; V.started = Date.now(); renderVoice(); startListen('main'); } else { try { V.rec.stop(); } catch (e) {} } break;
      case 'qa': if (FX.holdFired()) break; quickTap(el.dataset.k); break;
      case 'qa-edit': { const it = qFind(el.dataset.k); if (it) qaSheet(it); break; }
      case 'qa-start': qaSheet({ n: el.dataset.n, k: el.dataset.k, a: 0, starter: true }); break;
      case 'qa-manage': qaManage(); break;
      case 'qa-show': { const it = qFind(el.dataset.k); if (it) { qPut(it, { hide: 0 }); } qaManage(); break; }
      case 'vdel': { pauseCountdown(); if (V.pending) { V.pending.splice(+el.dataset.i, 1); if (!V.pending.length) cancelPending(); else renderVoice(); } break; }
      case 'vadd': { pauseCountdown(); if (V.pending) { V.pending.push({ note: '', amount: 0, category: '其他支出', autoCat: '其他支出', date: null }); renderVoice(); setTimeout(() => { const ins = document.querySelectorAll('.vp[data-k=note]'); ins[ins.length - 1] && ins[ins.length - 1].focus(); }, 30); } break; }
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
      case 'csv': F.click('export', el); break;
      case 'cats': catsSheet(); break;
      case 'forget': delDoc(el.dataset.id); catsSheet(); break;
      case 'paid': paidSheet(el.dataset.tid, el.dataset.due); break;
      case 'tpl-new': tplSheet({ c: '其他支出', lead: 7, f: null }); break;
      case 'tpl-edit': { const t = templates().find((x) => x.id === el.dataset.id); if (t) tplSheet(t); break; }
      case 'tpl-add': { const sg = RC.SUGGESTED.find((x) => x.key === el.dataset.key); if (sg) tplSheet({ n: sg.n, c: sg.c, f: sg.f, d: sg.d, m: sg.m, lead: sg.lead, src: sg.key }); break; }
      case 'tpl-on': { const t = templates().find((x) => x.id === el.dataset.id); if (t && RC.valid(t)) { const { id, ...rest } = t; rest.on = !t.on; if (rest.on && !rest.s) rest.s = todayStr(); putDoc(id, rest); render(); } break; }
      case 'cat': ui.view = 'records'; ui.q = CATS[+el.dataset.i].name; ui.qAll = false; render(); window.scrollTo(0, 0); break;
      default: if (!AC.click(a, el, ev)) F.click(a, el, ev);
    }
  });
  document.addEventListener('change', (ev) => {
    const el = ev.target; if (!el.dataset) return;
    if (el.dataset.act === 'month') { ui.month = el.value; render(); return; }
    if (F.change(el)) return;
    if (el.dataset.act === 'auto') { S.set.auto = Number(el.value); save(); }
  });
  document.addEventListener('input', (ev) => { if (ev.target.id === 'q') { ui.q = ev.target.value; const pos = ev.target.selectionStart; render(); const q = $('#q'); q.focus(); q.setSelectionRange(pos, pos); } });
  async function copyText(t) { try { await navigator.clipboard.writeText(t); } catch (e) { const ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); } catch (e2) {} ta.remove(); } }

  const AC = window.DuckAccount({ S, ui, esc, openSheet, closeSheet, toast, live, save, saveNow, render: () => render(), rerender: () => rerender(), adoptRoom, dropRoom, deviceLabel });
  const F = window.DuckFeat({ S, ui, esc, money, todayStr, ymd, CATS, catIdx, catIcon, live, putDoc, delDoc, openSheet, closeSheet, toast, P, monthsList, mLabel, byTime, rowHTML, multiUser, pageHead, addEntries, undoToast, learned, save, saveNow, schedulePush, render: () => render(), rerender: () => rerender(), scanWith });
  window.__duck.F = F; window.__duck.AC = AC;

  /* ---------- 啟動 ---------- */
  render();
  if ('serviceWorker' in navigator && location.protocol === 'https:' || location.hostname === 'localhost') { navigator.serviceWorker.register('/sw.js').catch(() => {}); }
  const qp = new URLSearchParams(location.search).get('room');
  const qcode = qp ? qp.replace(/[^A-Za-z0-9]/g, '').toUpperCase() : '';
  if (S.room) startSync();
  if (qcode && !(S.room && S.room.code === qcode)) setTimeout(() => joinConfirm(qcode, true), 200);
  else if (qcode) history.replaceState(null, '', '/');
  else if (!S.room && !S.welcomed) setTimeout(welcomeSheet, 300);
  // 開啟即聽：?voice=1 一定啟動；以 App（Capacitor 原生殼）或獨立視窗（standalone）打開時看「開啟即聽」設定；?voice=0 關掉
  const vq = new URLSearchParams(location.search).get('voice');
  const joining = qcode && !(S.room && S.room.code === qcode);
  const canAuto = () => !joining && (S.room || S.welcomed) && !$('#mask').classList.contains('show') && !V.active;
  if (vq !== null) history.replaceState(null, '', '/');
  if (vq === '1' || (vq !== '0' && S.set.listen && isStandalone())) setTimeout(() => { if (canAuto()) voiceOpen({ auto: true }); }, 450);
  // 從背景回到前景（手機 App 常是「喚醒」而不是重開）：放久了就再自動開聽
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    if (hiddenAt && Date.now() - hiddenAt > 30000 && S.set.listen && isStandalone() && canAuto()) setTimeout(() => { if (canAuto()) voiceOpen({ auto: true }); }, 300);
    hiddenAt = 0;
  });
})();
