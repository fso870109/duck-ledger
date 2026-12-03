/* 小鴨記帳本：新功能畫面（預算／晚間提醒／報表／分帳／搜尋標籤／匯出備份／儲蓄目標／電子發票）。
   純計算在 logic.js；這裡只做畫面與同步設定檔。由 app.js 傳入 A（狀態與小工具）。動態效果一律走 DuckFX（拍賣場移植）。 */
(function () {
  'use strict';
  const L = window.DuckLogic, FX = window.DuckFX;
  window.DuckFeat = function (A) {
    const { S, ui, esc, money, todayStr, ymd, CATS, catIdx, catIcon, live, putDoc, delDoc, openSheet, closeSheet, toast, P } = A;
    const $ = (s) => document.querySelector(s);
    const F = {};
    const now = () => (window.__fakeNow ? new Date(window.__fakeNow) : new Date());
    const num = (v) => { const x = parseFloat(String(v).replace(/[,，\s]/g, '')); return isFinite(x) ? x : NaN; };
    const catNames = () => CATS.map((c) => c.name);
    const docs = (p) => Object.values(S.docs).filter((d) => d.id[0] === p && !d.x).map((d) => { try { return Object.assign(JSON.parse(d.j), { id: d.id }); } catch (e) { return null; } }).filter(Boolean);
    const doc = (id) => { const d = S.docs[id]; if (!d || d.x) return null; try { return JSON.parse(d.j); } catch (e) { return null; } };
    const rid = (n) => Math.random().toString(36).slice(2, 2 + n).padEnd(n, 'x');
    const bad = (el) => { if (!el) return; el.classList.remove('dup-flash'); void el.offsetWidth; el.classList.add('dup-flash'); FX.buzz([30, 40, 30]); try { el.focus(); } catch (e) {} };
    const pctTxt = (p) => Math.round(p) + '%';
    const tagify = (n) => esc(n).replace(/[#＃]([^\s#＃,，。;；|、&]{1,12})/g, '<em class="tg">#$1</em>');
    F.tagify = tagify;
    F.subviews = { report: 'rank', split: 'rank', goals: 'home' };
    const back = (t, right) => `<div class="ph"><h1>${t}</h1>${right || ''}</div>`;
    const monthPill = () => { const opts = A.monthsList().map((m) => `<option value="${m}" ${m === ui.month ? 'selected' : ''}>${m.replace('-', ' 年 ')} 月</option>`).join(''); return `<div class="mpill">${A.mLabel(ui.month)} ▾<select data-act="month">${opts}</select></div>`; };
    const bar = (pct, lvl) => `<div class="pg l${lvl || 0}"><i style="width:${Math.max(0, Math.min(100, pct))}%"></i></div>`;
    const diffTxt = (d) => (d > 0 ? `<b class="up">▲ ${money(d)}</b>` : d < 0 ? `<b class="dn">▼ ${money(-d)}</b>` : '<b>—</b>');

    /* ================= 1. 月預算 ================= */
    const budget = () => doc('b_main');
    F.budgetStat = (month) => L.budgetStat(live(), budget(), month || todayStr().slice(0, 7), todayStr());
    function budgetCard() {
      const st = F.budgetStat(ui.month); if (!st.has) return '';
      const t = st.total; const lvl = st.level;
      const worst = st.cats.filter((c) => c.level > 0).sort((a, b) => b.pct - a.pct).slice(0, 2);
      return `<button class="card bcard l${lvl}" data-act="budget"><div class="bh"><b>💰 ${ui.month === todayStr().slice(0, 7) ? '本月' : Number(ui.month.slice(5)) + '月'}預算</b><span>${t && t.level === 2 ? `<em class="bad">已超支 ${money(-t.left)}</em>` : t && t.level === 1 ? '<em class="warn">快用完了</em>' : lvl === 2 ? '<em class="bad">有分類超支</em>' : lvl === 1 ? '<em class="warn">有分類快用完</em>' : '<em class="ok">控制得宜</em>'}</span></div>
${t ? `${bar(t.pct, t.level)}<div class="bl"><span>已花 ${money(t.spent)} / ${money(t.limit)}（${pctTxt(t.pct)}）</span><span>${t.left >= 0 ? `剩 ${money(t.left)}${t.perDay ? ` · 每天可花 ${money(Math.round(t.perDay))}` : ''}` : ''}</span></div>${t.projOver ? `<div class="bp">照目前的速度，月底會超支約 ${money(t.projOver)}</div>` : ''}` : ''}
${worst.map((c) => `<div class="bl c"><span>${esc(c.name)} ${money(c.spent)} / ${money(c.limit)}</span><span class="${c.level === 2 ? 'bad' : 'warn'}">${c.level === 2 ? '超支 ' + money(-c.left) : pctTxt(c.pct)}</span></div>`).join('')}</button>`;
    }
    function budgetSheet() {
      const b = budget() || { t: 0, c: {} }; const cur = todayStr().slice(0, 7); const pm = L.prevMonth(cur);
      const prevTotal = live().filter((e) => e.d.startsWith(pm)).reduce((s, e) => s + e.a, 0);
      openSheet(`<h2>每月預算<button class="x" data-act="close">✕</button></h2>
<div class="lbl">每月總預算（元）</div><input class="inp" id="bt" inputmode="numeric" placeholder="例如 30000" value="${b.t || ''}">
${prevTotal > 0 ? `<div class="row" style="margin-top:6px"><button class="btn alt" id="bprev" style="height:30px;font-size:12px">用上個月實際支出 ${money(Math.round(prevTotal))}</button></div>` : ''}
<details class="bdet" ${Object.keys(b.c || {}).length ? 'open' : ''}><summary>各分類預算（可不填，超過會另外提醒）</summary>
${CATS.map((c) => `<div class="brow"><span>${catIcon(c, 'rec', 26)}</span><b>${esc(c.name)}</b><input class="inp" data-bc="${esc(c.name)}" inputmode="numeric" placeholder="不限" value="${(b.c && b.c[c.name]) || ''}"></div>`).join('')}</details>
<div class="hint">用到 80% 會提醒一次，超過 100% 再提醒一次（每個月各一次）。預算存在房間裡，兩支手機看到同一份。</div>
<div class="row" style="margin-top:12px">${budget() ? '<button class="btn danger hold-btn" id="bclr">長按清除</button>' : ''}<div class="sp"></div><button class="btn alt" data-act="close">取消</button><button class="btn" id="bsave" style="min-width:100px">儲存</button></div>`);
      const pv = $('#bprev'); if (pv) pv.onclick = () => { $('#bt').value = Math.round(prevTotal); };
      $('#bsave').onclick = () => {
        const t = num($('#bt').value) || 0; const c = {};
        document.querySelectorAll('[data-bc]').forEach((i) => { const v = num(i.value); if (v > 0) c[i.dataset.bc] = Math.round(v); });
        if ($('#bt').value.trim() && !(t > 0)) { bad($('#bt')); return; }
        if (!(t > 0) && !Object.keys(c).length) { if (budget()) delDoc('b_main'); closeSheet(); toast('已清除預算'); return; }
        putDoc('b_main', { t: Math.round(t), c }); S.alertLv = {}; A.saveNow(); closeSheet(); toast('預算已儲存', null, null, 2500); A.rerender(); F.checkBudget(false);
      };
      const cl = $('#bclr'); if (cl) cl.dataset.hold = '1';
    }
    // 存檔／同步之後檢查：新跨過 80%、100% 就用大黃條提醒（每個等級每月每台手機一次）
    // 預算提醒用自己的大黃條（放在「復原」條下面），不會把剛記完的「復原」蓋掉
    let alertT = 0;
    function alertToast(msg, label, act, ms, over) {
      let box = $('#alertbox'); if (!box) { box = document.createElement('div'); box.id = 'alertbox'; document.body.appendChild(box); }
      clearTimeout(alertT); box.innerHTML = `<div class="toast has-action alert${over ? ' over' : ''}"><span>${esc(msg)}</span><button id="aact">${esc(label)}</button><button id="aclose" class="aclose" aria-label="關閉">✕</button></div>`;
      $('#aact').onclick = () => { box.innerHTML = ''; act(); }; $('#aclose').onclick = () => { box.innerHTML = ''; };
      alertT = setTimeout(() => { box.innerHTML = ''; }, ms || 9000);
    }
    F.checkBudget = (announce) => {
      const month = todayStr().slice(0, 7); const st = F.budgetStat(month); if (!st.has) return [];
      S.alertLv = S.alertLv || {}; if (S.alertLv._m !== month) S.alertLv = { _m: month };
      const al = L.budgetAlerts(st, S.alertLv); A.save();
      if (announce !== false && al.length) {
        const a = al.sort((x, y) => y.level - x.level)[0];
        const msg = a.level === 2 ? `⚠️ ${a.name}已超支！已花 ${money(a.spent)}，預算 ${money(a.limit)}` : `🔔 ${a.name}已用到 ${pctTxt((a.spent / a.limit) * 100)}（${money(a.spent)} / ${money(a.limit)}）`;
        setTimeout(() => { alertToast(msg, '看預算', budgetSheet, 9000, a.level === 2); FX.buzz(a.level === 2 ? [80, 50, 80, 50, 120] : [60, 40, 60]); }, 350);
      }
      return al;
    };

    /* ================= 7. 晚間提醒補記 ================= */
    const hhmm = (d) => String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    const noSpendId = (d) => 's_n' + d.replace(/-/g, '');
    F.remindDue = (at) => {
      if (!S.set.remind) return false; const d = at || now(); const today = ymd(d);
      if (hhmm(d) < (S.set.remindAt || '21:00')) return false;
      if (!live().length) return false;
      if (live().some((e) => e.d === today)) return false;
      if (doc(noSpendId(today))) return false;
      if (S.remSnooze && S.remSnooze > d.getTime()) return false;
      return true;
    };
    function remindCard() {
      if (!F.remindDue()) return '';
      return `<div class="card remind"><div class="rt"><b>🌙 今天還沒記帳</b><small>${esc(S.set.remindAt || '21:00')} 了，花了什麼補記一下？</small></div><div class="row wrap" style="margin-top:8px"><button class="btn" data-act="type">補記一筆</button><button class="btn alt" data-act="nospend">今天沒花錢</button><button class="btn alt" data-act="snooze">1 小時後再提醒</button></div></div>`;
    }
    F.notified = [];
    async function notify(title, body) {
      F.notified.push(body);
      try { const reg = navigator.serviceWorker && (await navigator.serviceWorker.getRegistration()); if (reg && reg.showNotification) { await reg.showNotification(title, { body, tag: 'duck-remind', icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', data: { url: '/' } }); return true; } } catch (e) {}
      try { new Notification(title, { body, tag: 'duck-remind' }); return true; } catch (e) { return false; }
    }
    F.tick = () => {
      const d = now(); const due = F.remindDue(d);
      if (due && typeof Notification !== 'undefined' && Notification.permission === 'granted' && S.remNotified !== ymd(d)) { S.remNotified = ymd(d); A.saveNow(); notify('小鴨記帳本', '今天還沒記帳喔～花了什麼？點一下補記'); }
      if (ui.view === 'home' && !document.hidden && !$('#mask').classList.contains('show') && (!!document.querySelector('.remind')) !== due) A.rerender();
    };
    function remindSettings() {
      const times = []; for (let h = 18; h <= 23; h++) { times.push(String(h).padStart(2, '0') + ':00', String(h).padStart(2, '0') + ':30'); }
      const perm = typeof Notification === 'undefined' ? 'na' : Notification.permission;
      return `<div class="card pad" style="margin-top:10px"><h3>晚上提醒補記</h3>
<div class="set"><span>每天晚上提醒我補記</span><button class="sw ${S.set.remind ? 'on' : ''}" data-act="tog" data-k="remind" aria-label="晚間提醒"></button></div>
<div class="set"><span>提醒時間</span><select data-act="remindAt">${times.map((t) => `<option ${t === (S.set.remindAt || '21:00') ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
<div class="set"><span>手機通知${perm === 'granted' ? '（已開啟）' : perm === 'denied' ? '（已被封鎖，請到瀏覽器設定開啟）' : perm === 'na' ? '（此瀏覽器不支援）' : ''}</span>${perm === 'default' ? '<button class="btn" style="height:30px;font-size:12px" data-act="notif-on">開啟</button>' : ''}</div>
<div class="hint">到了時間、這天還沒有任何記錄時，打開 App 首頁會出現提醒卡（「今天沒花錢」按一下就不再提醒，另一支手機也同步）。通知只在 App 開著或剛用過時會跳出；免費主機會休眠，無法在 App 完全關閉時主動推播。</div></div>`;
    }

    /* ================= 3. 月／年報表 ================= */
    ui.rep = ui.rep || { mode: 'm', year: Number(todayStr().slice(0, 4)) };
    function reportHTML() {
      const R = ui.rep, entries = live(); const seg = `<div class="seg"><button class="${R.mode === 'm' ? 'on' : ''}" data-act="rep-mode" data-m="m">月報表</button><button class="${R.mode === 'y' ? 'on' : ''}" data-act="rep-mode" data-m="y">年報表</button></div>`;
      if (R.mode === 'y') {
        const ys = L.yearsList(entries, todayStr()); const y = L.yearReport(entries, R.year, catNames(), todayStr()); const mx = Math.max(1, ...y.months);
        const yopts = ys.map((v) => `<option value="${v}" ${v === R.year ? 'selected' : ''}>${v} 年</option>`).join('');
        return `${back('報表', `<div class="mpill">${R.year} 年 ▾<select data-act="rep-year">${yopts}</select></div>`)}<div class="page">${seg}
<div class="sum"><div class="card"><small>${R.year} 年總支出</small><b>${money(y.total)}</b></div><div class="card"><small>平均每月</small><b>${money(Math.round(y.avg))}</b></div></div>
<div class="card pad rcard"><div class="gh" style="padding:0 0 6px"><span>每月支出</span><span>${y.maxMonth ? `最高 ${y.maxMonth} 月` : ''}</span></div><div class="mcol">${y.months.map((v, i) => `<button class="mc" data-act="rep-pick" data-m="${R.year}-${String(i + 1).padStart(2, '0')}" aria-label="${i + 1}月 ${money(v)}"><i style="height:${Math.max(3, (v / mx) * 100)}%;${v ? '' : 'background:#EEF0F4'}"></i><small>${i + 1}</small></button>`).join('')}</div><div class="hint" style="margin-top:4px">點一個月份看那個月的報表。</div></div>
<div class="card pad rcard"><h3>與去年比</h3><div class="cmp"><span>${R.year - 1} 年</span><b>${money(y.prevTotal)}</b></div><div class="cmp"><span>${R.year} 年</span><b>${money(y.total)}</b></div><div class="cmp"><span>差額</span>${y.prevTotal > 0 ? diffTxt(y.total - y.prevTotal) : '<b>—</b>'}</div></div>
<div class="card pad rcard"><h3>分類占比</h3>${y.byCat.length ? y.byCat.map((c) => { const k = CATS[catIdx(c.name)]; return `<div class="cr"><span>${catIcon(k, 'rec', 26)}</span><div><div class="cn"><b>${esc(c.name)}</b><span>${money(c.amount)} · ${c.pct.toFixed(1)}%</span></div>${bar(c.pct * 1.4)}</div></div>`; }).join('') : '<div class="empty">這一年還沒有記錄</div>'}</div>
<div class="card pad rcard"><h3>逐月明細</h3><table class="tbl"><tr><th>月份</th><th>筆數</th><th>支出</th></tr>${y.months.map((v, i) => `<tr data-act="rep-pick" data-m="${R.year}-${String(i + 1).padStart(2, '0')}"><td>${i + 1} 月</td><td>${y.counts[i]}</td><td>${v ? money(v) : '—'}</td></tr>`).join('')}<tr class="tot"><td>合計</td><td>${y.count}</td><td>${money(y.total)}</td></tr></table></div>
<div class="row wrap" style="margin:8px 0"><button class="btn alt" data-act="export">匯出 Excel／CSV</button></div></div>`;
      }
      const m = L.monthReport(entries, ui.month, catNames()); const mx = Math.max(1, m.maxDay); const bst = L.budgetStat(entries, budget(), ui.month, todayStr());
      return `${back('報表', monthPill())}<div class="page">${seg}
<div class="sum"><div class="card"><small>${A.mLabel(ui.month)}總支出</small><b>${money(m.total)}</b></div><div class="card"><small>較上月</small><b>${m.change === null ? '—' : `<span class="${m.change > 0 ? 'up' : 'dn'}">${m.change > 0 ? '▲' : '▼'} ${Math.abs(Math.round(m.change))}%</span>`}</b></div></div>
<div class="sum" style="margin-top:0"><div class="card"><small>筆數</small><b>${m.count}</b></div><div class="card"><small>有花錢的天數</small><b>${m.activeDays}／${m.days}</b></div><div class="card"><small>每筆平均</small><b>${m.count ? money(Math.round(m.total / m.count)) : '—'}</b></div></div>
${bst.total ? `<div class="card pad rcard"><h3>預算</h3>${bar(bst.total.pct, bst.total.level)}<div class="bl"><span>${money(bst.total.spent)} / ${money(bst.total.limit)}（${pctTxt(bst.total.pct)}）</span><span class="${bst.total.level === 2 ? 'bad' : ''}">${bst.total.left >= 0 ? '剩 ' + money(bst.total.left) : '超支 ' + money(-bst.total.left)}</span></div></div>` : ''}
<div class="card pad rcard"><h3>各分類（對照上月）</h3>${m.byCat.length ? m.byCat.map((c) => { const k = CATS[catIdx(c.name)]; return `<div class="cr"><span>${catIcon(k, 'rec', 26)}</span><div><div class="cn"><b>${esc(c.name)}</b><span>${money(c.amount)} · ${c.pct.toFixed(1)}%</span></div>${bar(c.pct * 1.4)}<div class="cd2">上月 ${money(c.prev)} ${c.diff ? (c.diff > 0 ? `<b class="up">▲ ${money(c.diff)}</b>` : `<b class="dn">▼ ${money(-c.diff)}</b>`) : ''}</div></div></div>`; }).join('') : '<div class="empty">這個月還沒有記錄</div>'}</div>
<div class="card pad rcard"><div class="gh" style="padding:0 0 6px"><span>每日支出</span><span>最高 ${money(m.maxDay)}</span></div><div class="dcol" style="padding:0">${m.per.map((x) => `<i style="height:${Math.max(2, (x / mx) * 100)}%;${x ? '' : 'background:#EEF0F4'}"></i>`).join('')}</div><div class="dax" style="padding:3px 0 0"><span>1</span><span>${Math.ceil(m.days / 2)}</span><span>${m.days}</span></div></div>
${m.byPerson.length > 1 || (m.byPerson[0] && m.byPerson[0].name !== '未標記') ? `<div class="card pad rcard"><h3>誰花的</h3>${m.byPerson.map((p) => `<div class="cn" style="padding:3px 0"><b>${esc(p.name)}</b><span>${money(p.amount)} · ${m.total ? ((p.amount / m.total) * 100).toFixed(0) : 0}%</span></div>`).join('')}</div>` : ''}
<div class="card lc rcard"><div class="gh"><span>單筆最高 TOP 5</span></div>${m.top.length ? m.top.map((e, i) => A.rowHTML(e, i === m.top.length - 1, A.multiUser())).join('') : '<div class="empty">這個月還沒有記錄</div>'}</div>
<div class="row wrap" style="margin:8px 0"><button class="btn alt" data-act="export">匯出 Excel／CSV</button></div></div>`;
    }

    /* ================= 4. 誰花的／分帳 ================= */
    const splitCfg = () => doc('s_conf') || {};
    const personNames = () => { const o = []; if (S.name) o.push(S.name); (ui.devices || []).forEach((d) => { if (d.name && o.indexOf(d.name) < 0 && d.name !== '裝置' && !/記帳助理|bot/i.test(d.name)) o.push(d.name); }); return o; };
    F.splitCalc = (month) => L.splitCalc(live(), month, { w: splitCfg().w, names: splitCfg().names || [], ex: '私人' });
    const stId = (m) => 's_m' + m.replace('-', '');
    function splitHTML() {
      const sp = F.splitCalc(ui.month); const st = doc(stId(ui.month)); const hasMany = sp.people.length >= 2;
      const tops = (name) => { const t = {}; live().filter((e) => e.d.startsWith(ui.month) && (e.by || '未標記') === name).forEach((e) => { t[e.c] = (t[e.c] || 0) + e.a; }); return Object.keys(t).map((k) => [k, t[k]]).sort((a, b) => b[1] - a[1]).slice(0, 3); };
      const mx = Math.max(1, ...sp.people.map((p) => Math.max(p.paid, p.share)));
      return `${back('誰花的・分帳', monthPill())}<div class="page">
<div class="sum"><div class="card"><small>${A.mLabel(ui.month)}共同支出</small><b>${money(sp.shared)}</b></div><div class="card"><small>私人（不分攤）</small><b>${money(sp.priv)}</b></div></div>
${sp.people.length ? `<div class="card pad rcard"><h3>每個人花了多少</h3>${sp.people.map((p) => `<div class="prow"><div class="cn"><b>${esc(p.name)}</b><span>${money(p.paid)}${hasMany ? ` · 應分攤 ${money(Math.round(p.share))}` : ''}</span></div><div class="pg l0"><i style="width:${(p.paid / mx) * 100}%"></i></div>${hasMany ? `<div class="pg l1 sh"><i style="width:${(p.share / mx) * 100}%"></i></div>` : ''}<div class="cd2">${tops(p.name).map((t) => esc(t[0]) + ' ' + money(t[1])).join('　')}${p.priv ? `　<span class="mut">私人 ${money(p.priv)}</span>` : ''}</div></div>`).join('')}</div>` : '<div class="card"><div class="empty">這個月還沒有記錄</div></div>'}
${hasMany ? `<div class="card pad rcard settle ${st ? 'done' : ''}"><h3>${st ? '✔ 這個月已結清' : '誰要補給誰'}</h3>${sp.transfers.length ? sp.transfers.map((t) => `<div class="tr"><span>${esc(t.from)}</span><i>→</i><span>${esc(t.to)}</span><b>${money(t.amt)}</b></div>`).join('') : '<div class="hint" style="margin:0">這個月各付各的剛好打平，不用互相補。</div>'}
${st ? `<div class="hint">${esc(st.by || '')} 於 ${new Date(st.at).toLocaleDateString('zh-TW')} 標示結清</div><div class="row" style="margin-top:8px"><button class="btn alt" data-act="unsettle">取消結清</button></div>` : sp.transfers.length ? `<div class="row" style="margin-top:10px"><button class="btn hold-btn" data-act="settle" id="settle">長按「已補給對方」</button></div>` : ''}</div>` : (sp.people.length ? '<div class="card pad rcard"><div class="hint" style="margin:0">目前只有一個人記帳。另一半加入房間並記帳後，這裡會算出誰該補給誰。</div></div>' : '')}
<div class="card pad rcard"><h3>分攤設定</h3><div class="hint" style="margin:0 0 8px">預設兩人平均分攤。記帳時加上 <b>#私人</b>（例如「剪髮 #私人」）就不列入分攤。</div><div class="row wrap"><button class="btn alt" data-act="split-cfg">調整分攤比例</button></div></div></div>`;
    }
    function splitCfgSheet() {
      const sp = F.splitCalc(ui.month); const names = sp.people.map((p) => p.name); personNames().forEach((n) => { if (names.indexOf(n) < 0) names.push(n); });
      const w = splitCfg().w || {};
      openSheet(`<h2>分攤比例<button class="x" data-act="close">✕</button></h2><div class="hint" style="margin:0 0 6px">填「權重」：兩人 1 和 1 = 各一半；薪水比例 3 和 2 = 六四分。</div>
${names.map((n) => `<div class="brow"><b style="flex:1">${esc(n)}</b><input class="inp" data-w="${esc(n)}" inputmode="decimal" value="${w[n] || 1}" style="max-width:90px"></div>`).join('')}
<div class="row" style="margin-top:12px"><div class="sp"></div><button class="btn alt" data-act="close">取消</button><button class="btn" id="wsave">儲存</button></div>`);
      $('#wsave').onclick = () => { const nw = {}; document.querySelectorAll('[data-w]').forEach((i) => { const v = num(i.value); if (v > 0) nw[i.dataset.w] = v; }); putDoc('s_conf', { w: nw, names }); closeSheet(); toast('分攤比例已儲存'); A.rerender(); };
    }

    /* ================= 8. 搜尋與標籤 ================= */
    ui.qAll = false;
    F.filter = (list, q) => { const o = L.parseQuery(q); return L.isEmptyQuery(o) ? list : list.filter((e) => L.matchEntry(e, o)); };
    function recordsHTML() {
      const q = ui.q.trim(); const pool = ui.qAll ? live() : live().filter((e) => e.d.startsWith(ui.month));
      let list = F.filter(pool, q).sort(A.byTime);
      const groups = []; list.forEach((e) => { const g = groups[groups.length - 1]; if (g && g.d === e.d) g.l.push(e); else groups.push({ d: e.d, l: [e] }); });
      const wd = '日一二三四五六', sb = A.multiUser();
      const tags = L.tagCounts(pool).slice(0, 10);
      const cur = L.parseQuery(q);
      const label = ui.qAll ? '全部期間' : A.mLabel(ui.month);
      const head = A.pageHead('紀錄');
      return `${head}<div class="page">
<div class="sum"><div class="card"><small>${label}${q ? '（符合）' : ''}支出</small><b>${money(list.reduce((s, e) => s + e.a, 0))}</b></div><div class="card"><small>筆數</small><b>${list.length}</b></div></div>
<input class="search" id="q" placeholder="搜尋：品項、#標籤、@人、&gt;500、100-300…" value="${esc(ui.q)}" enterkeyhint="search" autocomplete="off">
<div class="chips qchips"><button class="chip ${ui.qAll ? 'on' : ''}" data-act="qscope">${ui.qAll ? '✓ ' : ''}搜尋全部期間</button>${q ? '<button class="chip" data-act="qclear">✕ 清除搜尋</button>' : ''}${tags.map((t) => `<button class="chip tgc ${cur.tags.indexOf(t.tag) >= 0 ? 'on' : ''}" data-act="qtag" data-t="${esc(t.tag)}">#${esc(t.tag)} <small>${t.n}</small></button>`).join('')}</div>
${groups.length ? groups.map((g) => { const dt = new Date(g.d + 'T00:00:00'); return `<div class="card lc" style="margin-bottom:10px"><div class="gh"><span>${ui.qAll ? g.d.slice(0, 4) + '/' : ''}${g.d.slice(5).replace('-', '/')}（${wd[dt.getDay()]}）</span><span>${money(g.l.reduce((s, e) => s + e.a, 0))}</span></div>${g.l.map((e, i) => A.rowHTML(e, i === g.l.length - 1, sb)).join('')}</div>`; }).join('') : `<div class="card"><div class="empty">${q ? '找不到符合的記錄' + (ui.qAll ? '' : '<br><small>試試「搜尋全部期間」</small>') : '這個月還沒有記錄'}</div></div>`}</div>`;
    }
    F.tagChips = (inputSel) => { const common = ['私人', '公司', '旅遊', '報帳']; const have = L.tagCounts(live()).map((t) => t.tag); const all = [...new Set(have.concat(common))].slice(0, 10); return `<div class="chips tagpick" data-for="${inputSel}">${all.map((t) => `<button type="button" class="chip tgc" data-tagadd="${esc(t)}">#${esc(t)}</button>`).join('')}</div>`; };
    function toggleTag(inpSel, t) { const inp = $(inpSel); if (!inp) return; const cur = L.tagsOf(inp.value); const next = cur.indexOf(t) >= 0 ? cur.filter((x) => x !== t) : cur.concat([t]); inp.value = L.withTags(inp.value, next); inp.dispatchEvent(new Event('input')); markTags(inpSel); }
    function markTags(inpSel) { const inp = $(inpSel); const has = inp ? L.tagsOf(inp.value) : []; document.querySelectorAll(`.tagpick[data-for="${inpSel}"] [data-tagadd]`).forEach((b) => b.classList.toggle('on', has.indexOf(b.dataset.tagadd) >= 0)); }
    F.markTags = markTags;

    /* ================= 5. 匯出 CSV/Excel + 備份 ================= */
    const rangeEntries = (r) => { const t = todayStr(); return r === 'm' ? live().filter((e) => e.d.startsWith(ui.month)) : r === 'y' ? live().filter((e) => e.d.startsWith(t.slice(0, 4))) : live(); };
    async function saveFile(name, blob, type) {
      try { const f = new File([blob], name, { type }); if (navigator.canShare && navigator.canShare({ files: [f] }) && /iPhone|iPad|Android/i.test(navigator.userAgent)) { await navigator.share({ files: [f], title: name }); return 'share'; } } catch (e) { if (e && e.name === 'AbortError') return 'cancel'; }
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); return 'download';
    }
    F.exportNow = async (kind, range) => {
      const es = rangeEntries(range); const tag = range === 'a' ? '全部' : range === 'y' ? todayStr().slice(0, 4) : ui.month;
      if (kind === 'xlsx') return saveFile('家庭記帳-' + tag + '.xlsx', new Blob([L.xlsx(L.sheets(es, catNames()))], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      return saveFile('家庭記帳-' + tag + '.csv', new Blob([L.csv(es)], { type: 'text/csv;charset=utf-8' }), 'text/csv');
    };
    F.backupNow = async () => { const b = L.backup(S); const r = await saveFile('小鴨記帳本備份-' + todayStr() + '.json', new Blob([JSON.stringify(b)], { type: 'application/json' }), 'application/json'); if (r !== 'cancel') { S.lastBackup = Date.now(); A.saveNow(); A.rerender(); toast('已備份 ' + b.entries.filter((e) => !e.x).length + ' 筆' + (r === 'share' ? '（請選「儲存到檔案」）' : '，檔案在下載資料夾')); } return r; };
    F.restoreText = (txt) => { let obj; try { obj = JSON.parse(txt); } catch (e) { throw new Error('檔案格式不對（不是備份檔）'); } const r = L.mergeBackup(S, obj); A.saveNow(); A.schedulePush(); A.rerender(); return r; };
    function exportSheet() {
      ui.exRange = ui.exRange || 'm';
      openSheet(`<h2>匯出資料<button class="x" data-act="close">✕</button></h2>
<div class="lbl">範圍</div><div class="chips" id="exr">${[['m', A.mLabel(ui.month) + '（' + ui.month + '）'], ['y', todayStr().slice(0, 4) + ' 全年'], ['a', '全部']].map(([k, l]) => `<button class="chip ${ui.exRange === k ? 'on' : ''}" data-r="${k}">${l}</button>`).join('')}</div>
<div class="hint" id="exn"></div>
<div class="row wrap" style="margin-top:10px"><button class="btn" id="exx">Excel（.xlsx）</button><button class="btn alt" id="exc">CSV</button></div>
<div class="hint">Excel 檔有三個分頁：「明細」每一筆、「月彙總」每月合計、「分類彙總」每月×分類。手機上會跳出分享選單，選「儲存到檔案」。</div>`);
      const cnt = () => { const es = rangeEntries(ui.exRange); $('#exn').textContent = `${es.length} 筆，合計 ${money(es.reduce((s, e) => s + e.a, 0))}`; };
      $('#exr').onclick = (ev) => { const b = ev.target.closest('[data-r]'); if (!b) return; ui.exRange = b.dataset.r; [...$('#exr').children].forEach((x) => x.classList.toggle('on', x === b)); cnt(); };
      $('#exx').onclick = async () => { await F.exportNow('xlsx', ui.exRange); closeSheet(); }; $('#exc').onclick = async () => { await F.exportNow('csv', ui.exRange); closeSheet(); }; cnt();
    }
    function dataCard() {
      const n = live().length; const days = S.lastBackup ? Math.floor((Date.now() - S.lastBackup) / 86400000) : null;
      const stale = n > 0 && (days === null || days >= 14);
      return `<div class="card pad" style="margin:10px 0"><h3>資料、匯出與備份</h3>
<div class="hint" style="margin:0 0 8px">共 ${n} 筆。資料同時存在：① 這支手機 ② 另一支手機 ③ 伺服器（Cloudflare 資料庫；萬一資料不見，兩支手機會自動補回）④ 你下載的備份檔。<b>最保險的是定期下載備份檔。</b></div>
<div class="bk ${stale ? 'stale' : ''}">${S.lastBackup ? `上次備份：${days === 0 ? '今天' : days + ' 天前'}` : '還沒有備份過'}${stale ? '　⚠️ 建議現在備份一份' : ''}</div>
<div class="row wrap" style="margin-top:8px"><button class="btn" data-act="backup">下載備份檔</button><button class="btn alt" data-act="restore">還原備份</button><button class="btn alt" data-act="export">匯出 Excel／CSV</button></div>
<input type="file" id="rfile" accept=".json,application/json" style="display:none">
<div class="hint">備份檔是 .json（含所有記錄、固定支出、預算、目標）。還原時是「合併」：不會刪掉現有資料，同一筆以較新的為準。</div></div>`;
    }

    /* ================= 6. 共同儲蓄目標 ================= */
    const goals = () => docs('g').sort((a, b) => (a.id < b.id ? -1 : 1));
    const deposits = (gid) => Object.values(S.docs).filter((d) => d.id[0] === 'h' && !d.x).map((d) => { try { return Object.assign(JSON.parse(d.j), { id: d.id }); } catch (e) { return null; } }).filter((x) => x && x.g === gid);
    F.goalStat = (g) => L.goalStat(g, deposits(g.id), todayStr());
    function goalCard(g) {
      const s = F.goalStat(g);
      return `<div class="card pad goal ${s.done ? 'done' : ''}"><div class="gt"><b>${s.done ? '🎉' : '🎯'} ${esc(g.n)}</b><button class="more" style="position:static" data-act="goal-edit" data-id="${g.id}">明細</button></div>
${bar(s.pct, s.done ? 0 : s.pct >= 80 ? 1 : 0)}<div class="bl"><span>${money(s.saved)} / ${money(s.target)}（${pctTxt(s.pct)}）</span><span>${s.done ? '已達成！' : '還差 ' + money(s.left)}</span></div>
${g.dl && !s.done ? `<div class="hint" style="margin:2px 0 0">${g.dl.replace('-', ' 年 ')} 月前${s.late ? '：<b class="bad">已過期</b>' : `，每月存 <b>${money(s.perMonth)}</b> 可達成（還有 ${s.monthsLeft} 個月）`}</div>` : ''}
${s.byPerson.length > 1 ? `<div class="hint" style="margin:2px 0 0">${s.byPerson.map((p) => esc(p.name) + ' ' + money(p.amount)).join('　')}</div>` : ''}
<div class="row" style="margin-top:8px"><button class="btn" data-act="goal-dep" data-id="${g.id}">＋ 存入</button><button class="btn alt" data-act="goal-out" data-id="${g.id}">取出</button></div></div>`;
    }
    function goalsHTML() {
      const gs = goals();
      return `${back('儲蓄目標', '<button class="mpill" data-act="goal-new" style="padding:0 14px">＋ 新目標</button>')}<div class="page">
${gs.length ? gs.map(goalCard).join('<div style="height:10px"></div>') : '<div class="card pad"><div class="empty" style="padding:8px">還沒有目標。<br>例如「全家旅行 60000」「緊急預備金 100000」，兩個人一起存，進度兩支手機同步。</div><div class="row" style="justify-content:center;margin-bottom:6px"><button class="btn" data-act="goal-new">＋ 建立第一個目標</button></div></div>'}
<div class="hint" style="padding:10px 4px">儲蓄不算支出：存入不會增加「本月總支出」。</div></div>`;
    }
    function goalHomeCard() {
      const gs = goals().map((g) => [g, F.goalStat(g)]).filter(([, s]) => !s.done).slice(0, 2); if (!gs.length) return '';
      return `<button class="card gcard" data-act="tab" data-v="goals">${gs.map(([g, s]) => `<div class="gm"><div class="bl" style="margin:0 0 3px"><b>🎯 ${esc(g.n)}</b><span>${money(s.saved)} / ${money(s.target)}</span></div>${bar(s.pct, s.pct >= 80 ? 1 : 0)}</div>`).join('')}</button>`;
    }
    function goalSheet(g) {
      const isNew = !g.id;
      openSheet(`<h2>${isNew ? '新增儲蓄目標' : '編輯目標'}<button class="x" data-act="close">✕</button></h2>
<div class="lbl">目標名稱</div><input class="inp" id="gn" maxlength="14" placeholder="例如：全家旅行" value="${esc(g.n || '')}">
<div class="lbl">目標金額（元）</div><input class="inp" id="gt" inputmode="numeric" placeholder="例如 60000" value="${g.t || ''}">
<div class="lbl">希望達成的月份（可不填）</div><input class="inp" id="gd" type="month" value="${g.dl || ''}">
${isNew ? '' : `<div class="lbl">存入紀錄</div><div id="gdeps">${depList(g.id)}</div>`}
<div class="row" style="margin-top:14px">${isNew ? '' : '<button class="btn danger hold-btn" data-act="goal-del" data-id="' + g.id + '">長按刪除目標</button>'}<div class="sp"></div><button class="btn alt" data-act="close">取消</button><button class="btn" id="gsave">儲存</button></div>`);
      $('#gsave').onclick = () => {
        const n = $('#gn').value.trim(), t = num($('#gt').value);
        if (!n) { bad($('#gn')); return; } if (!(t > 0)) { bad($('#gt')); return; }
        const id = g.id || 'g_' + rid(8); putDoc(id, { n, t: Math.round(t), dl: $('#gd').value || '' }); closeSheet(); toast(isNew ? '目標建立了！' : '已儲存', null, null, 2500); A.rerender();
      };
    }
    function depList(gid) { const ds = deposits(gid).sort((a, b) => (a.d + a.id < b.d + b.id ? 1 : -1)).slice(0, 12); return ds.length ? ds.map((d) => `<div class="dep"><span>${d.d.slice(5).replace('-', '/')} ${esc(d.by || '')}${d.n ? ' · ' + esc(d.n) : ''}</span><b class="${d.a < 0 ? 'up' : 'dn'}">${d.a < 0 ? '- ' : '+ '}${money(Math.abs(d.a))}</b><button class="x" data-act="dep-del" data-id="${d.id}" aria-label="刪除這筆存入">✕</button></div>`).join('') : '<div class="hint" style="margin:0">還沒有存入。</div>'; }
    function depSheet(gid, out) {
      const g = goals().find((x) => x.id === gid); if (!g) return; const s = F.goalStat(g);
      openSheet(`<h2>${out ? '取出' : '存入'}「${esc(g.n)}」<button class="x" data-act="close">✕</button></h2>
<div class="lbl">金額（元）${out ? '' : s.left > 0 ? '　還差 ' + money(s.left) : ''}</div><input class="inp" id="da" inputmode="numeric" placeholder="例如 3000">
<div class="lbl">備註（可不填）</div><input class="inp" id="dn" maxlength="16" placeholder="例如：十二月紅包">
<div class="hint">記在「${esc(S.name || '未標記')}」名下，目標頁會看到兩人各存了多少。</div>
<div class="row" style="margin-top:12px"><div class="sp"></div><button class="btn alt" data-act="close">取消</button><button class="btn" id="dsave" style="min-width:110px">${out ? '取出' : '存入'}</button></div>`);
      setTimeout(() => $('#da') && $('#da').focus(), 250);
      $('#dsave').onclick = () => {
        let a = num($('#da').value); if (!(a > 0)) { bad($('#da')); return; } a = Math.round(a * 100) / 100; if (out) a = -a;
        const before = s.done; putDoc('h_' + gid.slice(2) + '_' + rid(6), { g: gid, a, by: S.name || '', d: todayStr(), n: $('#dn').value.trim() });
        closeSheet(); A.rerender(); const after = F.goalStat(g);
        if (!before && after.done) { setTimeout(() => { toast(`🎉 「${g.n}」達成了！一共存了 ${money(after.saved)}`, null, null, 7000); FX.buzz([80, 40, 80, 40, 160]); const el = document.querySelector('.goal.done'); if (el) { el.classList.add('dup-flash'); } }, 300); } else toast((out ? '已取出 ' : '已存入 ') + money(Math.abs(a)));
      };
    }

    /* ================= 2. 電子發票 QR ================= */
    const sellerDoc = (s) => doc('s_v' + s);
    function invoiceSheet(inv, extra) {
      const dupDoc = doc('s_i' + inv.no); const mem = sellerDoc(inv.seller);
      const itemNames = inv.items.map((i) => i.n);
      const note0 = (mem && mem.n) || (itemNames.length ? itemNames.slice(0, 2).join('、').slice(0, 30) : '');
      let cat = (mem && mem.c) || (note0 ? P.categorize(note0, A.learned()) : '生活購物'); if (cat === '其他支出' && !note0) cat = '生活購物';
      openSheet(`<h2>🧾 電子發票<button class="x" data-act="close">✕</button></h2>
<div class="pv ${dupDoc ? 'wr' : ''}"><div><span>發票號碼</span><b style="color:var(--navy)">${esc(inv.no)}</b></div><div><span>開立日期</span><b style="color:var(--navy)">${inv.date}</b></div><div><span>賣方統編</span><b style="color:var(--navy)">${esc(inv.seller)}</b></div><div><span>總金額</span><b>- ${money(inv.total)}</b></div></div>
${dupDoc ? '<div class="hint" id="invdup" style="color:#C0301F;font-weight:700">⚠️ 這張發票已經記過了。要重複記請確認。</div>' : ''}
<div class="lbl">品項（發票不會寫店名，第一次請自己填，下次同一家店會自動帶出）</div><input class="inp" id="in" maxlength="30" placeholder="例如：全聯、7-ELEVEN" value="${esc(note0)}">
${itemNames.length ? `<div class="chips" style="margin-top:6px">${itemNames.slice(0, 6).map((n) => `<button class="chip" data-invn="${esc(n)}">${esc(n)}</button>`).join('')}</div>` : ''}
<div class="lbl">分類</div><div class="chips" id="inc">${CATS.map((c) => `<button class="chip ${c.name === cat ? 'on' : ''}" data-cat="${esc(c.name)}">${esc(c.name)}</button>`).join('')}</div>
${itemNames.length ? '' : '<div class="row" style="margin-top:8px"><button class="btn alt" data-act="inv-right" style="height:32px;font-size:12px">再掃右邊那顆 QR 帶入品項</button></div>'}
<div class="row" style="margin-top:14px"><div class="sp"></div><button class="btn alt" data-act="close">取消</button><button class="btn" id="insave" style="min-width:120px">${dupDoc ? '仍要記一筆' : '記下來'}</button></div>`);
      $('#inc').onclick = (ev) => { const b = ev.target.closest('[data-cat]'); if (!b) return; cat = b.dataset.cat; [...$('#inc').children].forEach((x) => x.classList.toggle('on', x === b)); };
      document.querySelectorAll('[data-invn]').forEach((b) => { b.onclick = () => { $('#in').value = b.dataset.invn; }; });
      if (dupDoc) { const h = $('#invdup'); h.classList.add('dup-flash'); FX.buzz([30, 40, 30]); }
      $('#insave').onclick = () => {
        const note = ($('#in').value.trim() || '發票消費').slice(0, 30);
        const ids = A.addEntries([{ note, amount: inv.total, category: cat, date: inv.date }]); putDoc('s_i' + inv.no, { e: ids[0] });
        if ($('#in').value.trim()) putDoc('s_v' + inv.seller, { n: note, c: cat });
        closeSheet(); A.undoToast(ids, '已記：' + note + ' ' + money(inv.total));
      };
    }
    F.invoiceFound = (text) => { const inv = L.parseInvoice(text); if (!inv) return false; F.lastInv = inv; invoiceSheet(inv); return true; };
    F.rightFound = (text) => { if (!L.isRightInvoice(text) || !F.lastInv) return false; const items = L.parseInvoiceItems(text); if (!items.length) return false; F.lastInv.items = items; invoiceSheet(F.lastInv); return true; };
    function invoiceScan(right) {
      A.scanWith(right ? '掃發票右邊的 QR' : '掃電子發票', right ? '對準發票「右邊」那顆 QR（品項明細）' : '對準發票「左邊」那顆 QR 碼（有發票號碼那顆）', (text) => { if (right) return F.rightFound(text); return F.invoiceFound(text); }, { photo: true, extra: '<div class="hint" style="text-align:center">只讀電子發票 QR（金額、日期、發票號碼）。一般紙本收據請直接用 ✏️ 輸入；拍照辨識文字目前沒有提供。</div>' });
    }

    /* ================= 首頁／我的頁／點擊 ================= */
    F.homeExtra = () => {
      const tools = `<div class="tools">${[['report', '📊', '報表'], ['split', '⚖️', '分帳'], ['goals', '🎯', '目標'], ['budget', '💰', '預算'], ['inv', '🧾', '掃發票']].map(([k, ic, t]) => `<button class="tool" data-act="${k === 'budget' || k === 'inv' ? k : 'tab'}" ${k === 'budget' || k === 'inv' ? '' : `data-v="${k}"`}><span>${ic}</span><small>${t}</small></button>`).join('')}</div>`;
      return remindCard() + budgetCard() + goalHomeCard() + tools;
    };
    F.meCards = () => remindSettings() + `<div class="card pad" style="margin-top:10px"><h3>預算、目標與分帳</h3><div class="row wrap"><button class="btn" data-act="budget">每月預算</button><button class="btn alt" data-act="tab" data-v="goals">儲蓄目標</button><button class="btn alt" data-act="tab" data-v="split">分帳</button><button class="btn alt" data-act="tab" data-v="report">報表</button></div></div>`;
    F.dataCard = dataCard;
    F.views = { report: reportHTML, split: splitHTML, goals: goalsHTML };
    F.records = recordsHTML;
    F.afterSave = () => { F.checkBudget(true); };
    F.afterSync = () => { F.checkBudget(true); };
    F.afterRender = () => { const f = $('#rfile'); if (f && !f._b) { f._b = 1; f.onchange = async () => { const file = f.files && f.files[0]; if (!file) return; try { const r = F.restoreText(await file.text()); toast(`已還原：新增／更新 ${r.entries} 筆記錄、${r.docs} 項設定${r.bad ? '，略過 ' + r.bad + ' 筆壞資料' : ''}`, null, null, 6000); } catch (e) { toast('還原失敗：' + e.message, null, null, 6000); } f.value = ''; }; } };
    F.click = (a, el) => {
      switch (a) {
        case 'budget': budgetSheet(); return true;
        case 'nospend': putDoc(noSpendId(ymd(now())), { by: S.name || '', at: Date.now() }); toast('好，今天不再提醒', null, null, 2500); A.rerender(); return true;
        case 'snooze': S.remSnooze = now().getTime() + 3600000; A.saveNow(); A.rerender(); toast('1 小時後再提醒你', null, null, 2500); return true;
        case 'notif-on': if (typeof Notification !== 'undefined') Notification.requestPermission().then((p) => { A.render(); if (p === 'granted') { toast('通知已開啟'); notify('小鴨記帳本', '通知測試成功 🦆'); } }); return true;
        case 'remindAt': return true;
        case 'rep-mode': ui.rep.mode = el.dataset.m; FX.pageTransition(() => A.render()); return true;
        case 'rep-pick': ui.month = el.dataset.m; ui.rep.mode = 'm'; FX.pageTransition(() => { A.render(); window.scrollTo(0, 0); }); return true;
        case 'rep-year': return true;
        case 'qscope': ui.qAll = !ui.qAll; A.render(); return true;
        case 'qclear': ui.q = ''; A.render(); return true;
        case 'qtag': { const t = el.dataset.t; const o = L.parseQuery(ui.q); const toks = ui.q.trim().split(/\s+/).filter(Boolean); const has = o.tags.indexOf(t) >= 0; ui.q = has ? toks.filter((x) => x !== '#' + t).join(' ') : toks.concat(['#' + t]).join(' '); A.render(); return true; }
        case 'export': exportSheet(); return true;
        case 'backup': F.backupNow(); return true;
        case 'restore': { const f = $('#rfile'); if (f) f.click(); return true; }
        case 'split-cfg': splitCfgSheet(); return true;
        case 'settle': if (!FX.holdFired()) toast('請長按約 0.7 秒，避免誤按'); return true;
        case 'unsettle': delDoc(stId(ui.month)); A.rerender(); return true;
        case 'goal-new': goalSheet({}); return true;
        case 'goal-edit': { const g = goals().find((x) => x.id === el.dataset.id); if (g) goalSheet(g); return true; }
        case 'goal-dep': depSheet(el.dataset.id, false); return true;
        case 'goal-out': depSheet(el.dataset.id, true); return true;
        case 'goal-del': if (!FX.holdFired()) toast('請長按約 0.7 秒才會刪除'); return true;
        case 'dep-del': { const id = el.dataset.id; const d = doc(id); delDoc(id); const gid = d && d.g; const box = $('#gdeps'); if (box && gid) box.innerHTML = depList(gid); A.rerender(); return true; }
        case 'inv': invoiceScan(false); return true;
        case 'inv-right': closeSheet(); setTimeout(() => invoiceScan(true), 280); return true;
      }
      const tg = el.dataset && el.dataset.tagadd; if (tg !== undefined) return false;
      return false;
    };
    // 標籤選擇鈕（沒有 data-act）
    document.addEventListener('click', (ev) => { const b = ev.target.closest && ev.target.closest('[data-tagadd]'); if (!b) return; const box = b.closest('.tagpick'); toggleTag(box.dataset.for, b.dataset.tagadd); });
    F.change = (el) => {
      if (el.dataset.act === 'remindAt') { S.set.remindAt = el.value; A.save(); toast('提醒時間：' + el.value, null, null, 2000); return true; }
      if (el.dataset.act === 'rep-year') { ui.rep.year = Number(el.value); FX.pageTransition(() => A.render()); return true; }
      return false;
    };
    FX.bindHold('.hold-btn[data-act=settle]', 700, () => { const sp = F.splitCalc(ui.month); putDoc(stId(ui.month), { by: S.name || '', at: Date.now(), amt: sp.transfers.reduce((x, t) => x + t.amt, 0) }); FX.buzz([40, 30, 80]); toast('已標示結清 ✔'); A.rerender(); });
    FX.bindHold('.hold-btn[data-act=goal-del]', 700, (btn) => { const id = btn.dataset.id; Object.values(S.docs).filter((d) => d.id[0] === 'h' && !d.x).forEach((d) => { try { if (JSON.parse(d.j).g === id) delDoc(d.id); } catch (e) {} }); delDoc(id); closeSheet(); toast('已刪除目標'); A.rerender(); });
    FX.bindHold('#bclr', 700, () => { delDoc('b_main'); S.alertLv = {}; closeSheet(); toast('已清除預算'); A.rerender(); });
    setInterval(F.tick, 30000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(F.tick, 400); });
    return F;
  };
})();
