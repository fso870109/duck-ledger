/* 小鴨記帳本：帳號（選用）、雲端家庭、方案、意見回饋與常見問題。
   不登入照常使用（單機／房間代碼）；登入後多了：換手機登入就找回、家庭成員管理、（開啟後）自動備份到自己的 Email。 */
(function () {
  'use strict';
  window.DuckAccount = function (A) {
    const { S, ui, esc, openSheet, closeSheet, toast, live } = A;
    const $ = (s) => document.querySelector(s);
    const AC = {}; AC.info = null;
    fetch('/api/plans').then((r) => r.json()).then((j) => { AC.info = j; if (A.ui.view === 'me') A.rerender(); }).catch(() => {});
    const warn = () => (AC.info && AC.info.durable ? '' : '<div class="warnbox">⚠ 帳號與雲端家庭目前是<b>測試階段</b>：伺服器使用免費等級，可能暫停或遺失資料（家人手機開著 App 會自動補傳）。請定期「下載備份檔」。</div>');
    const ERR = {
      bad_email: 'Email 格式不正確', need_consent: '請先勾選「同意服務條款與隱私權政策」', too_many: '操作太頻繁，請稍後再試', locked: '嘗試次數過多，請 15 分鐘後再試',
      bad_code: '驗證碼不正確或已過期（可按「重寄」）', bad_credentials: 'Email 或密碼不正確', unverified: '這個 Email 還沒完成驗證，已重新寄出驗證碼',
      mail_off: '目前無法寄送驗證信，請稍後再試', mail_failed: '驗證信寄送失敗，請稍後再試', bad_password: '密碼不正確', need_confirm: '請先勾選確認',
      plus_required: '這項功能需要 Plus 方案（目前尚未開放購買）', too_many_households: '家庭數量已達上限', owner_only: '只有家庭擁有者可以這樣做', not_found: '找不到這個家庭（可能已被刪除，或你已不是成員）',
      already_owned: '這個房間已經綁定在別的帳號底下', deleted: '這個家庭已被刪除', removed: '你已被移出這個家庭', invite_closed: '這個家庭目前不接受新成員加入', owner_cannot_leave: '擁有者不能離開，只能刪除家庭', forbidden: '驗證失敗，請確認這支手機仍在這個房間內', room_full: '這個家庭裝置已滿', full: '伺服器暫時額滿，請稍後再試', unauthorized: '登入已過期，請重新登入',
    };
    const errText = (b) => (b && b.error === 'weak_password' ? b.hint || '密碼強度不夠' : ERR[b && b.error] || '發生錯誤，請稍後再試');
    const LEGAL = '<a href="/terms.html" target="_blank" rel="noopener">服務條款</a>與<a href="/privacy.html" target="_blank" rel="noopener">隱私權政策</a>';

    async function api(path, body, opts) {
      opts = opts || {}; const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), opts.timeout || 25000);
      try {
        const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json', authorization: S.acct && !opts.anon ? 'Bearer ' + S.acct.token : '' }, body: JSON.stringify(body || {}), signal: ctl.signal });
        const b = await res.json().catch(() => ({}));
        if (res.status === 401 && S.acct && !opts.anon && /^\/api\/(auth\/(me|settings)|hh\/)/.test(path)) { S.acct = null; ui.hh = null; A.saveNow(); A.render(); toast('登入已過期，請重新登入'); }
        return { status: res.status, body: b };
      } catch (e) { return { status: 0, body: { error: 'net' } }; } finally { clearTimeout(tm); }
    }
    const setMsg = (t, good) => { const el = $('#acmsg'); if (el) { el.textContent = t || ''; el.style.color = good ? '#2E8B57' : '#C0301F'; } };
    const val = (id) => { const el = $('#' + id); return el ? el.value.trim() : ''; };
    const busy = (el, on, txt) => { if (!el) return; if (on) { el.dataset.t = el.textContent; el.textContent = txt || '處理中…'; el.disabled = true; } else { el.textContent = el.dataset.t || el.textContent; el.disabled = false; } };
    const planName = (a) => (a.plan === 'plus' ? 'Plus' : '免費');
    const fld = (label, id, o) => `<div class="lbl">${label}</div><input class="inp" id="${id}" ${o || ''}>`;
    const head = (t) => `<h2>${t}<button class="x" data-act="close" aria-label="關閉">✕</button></h2>`;

    /* ================= 登入／註冊／忘記密碼 ================= */
    let st = { mode: 'login', email: '' };
    AC.authSheet = (mode, email) => {
      st = { mode: mode || 'login', email: email || st.email || '' };
      const E = (x) => esc(x);
      let h;
      if (st.mode === 'register') h = `${head('建立帳號')}<div class="hint" style="margin:0 0 4px">帳號是選用的，不註冊也能完整記帳。註冊後可換手機登入找回家庭、管理成員，之後也能啟用自動備份。</div>${warn()}
${fld('稱呼（選填，家人看得到）', 'ac_name', 'maxlength="20" placeholder="例如：老公" autocomplete="nickname" value="' + E(S.name) + '"')}${fld('Email（會寄驗證碼）', 'ac_email', 'type="email" inputmode="email" autocomplete="email" autocapitalize="off" value="' + E(st.email) + '"')}${fld('密碼（至少 8 個字）', 'ac_pw', 'type="password" autocomplete="new-password"')}
<label class="chk"><input type="checkbox" id="ac_ok"> <span>我已閱讀並同意${LEGAL}</span></label><div id="acmsg" class="hint" style="color:#C0301F;min-height:18px"></div>
<button class="btn big" id="ac_go">寄驗證碼</button><div class="hint" style="text-align:center;margin-top:8px">已經有帳號？<a href="#" data-act="ac-mode" data-m="login">登入</a></div>`;
      else if (st.mode === 'verify') h = `${head('輸入驗證碼')}<div class="hint" style="margin:0 0 4px">已寄 6 位數驗證碼到 <b>${E(st.email)}</b>（15 分鐘內有效）。沒收到請看垃圾郵件匣。</div>
${fld('驗證碼', 'ac_code', 'inputmode="numeric" maxlength="6" autocomplete="one-time-code" style="text-align:center;letter-spacing:8px;font-weight:800;font-size:22px"')}<div id="acmsg" class="hint" style="min-height:18px"></div>
<button class="btn big" id="ac_go">完成註冊</button><div class="hint" style="text-align:center;margin-top:8px"><a href="#" data-act="ac-resend">重寄驗證碼</a>　<a href="#" data-act="ac-mode" data-m="register">改 Email</a></div>`;
      else if (st.mode === 'forgot') h = `${head('忘記密碼')}<div class="hint" style="margin:0 0 4px">輸入註冊的 Email，我們會寄一組 6 位數驗證碼讓你重設密碼。</div>${fld('Email', 'ac_email', 'type="email" inputmode="email" autocomplete="email" autocapitalize="off" value="' + E(st.email) + '"')}<div id="acmsg" class="hint" style="min-height:18px"></div><button class="btn big" id="ac_go">寄驗證碼</button><div class="hint" style="text-align:center;margin-top:8px"><a href="#" data-act="ac-mode" data-m="login">回登入</a></div>`;
      else if (st.mode === 'reset') h = `${head('設定新密碼')}<div class="hint" style="margin:0 0 4px">驗證碼已寄到 <b>${E(st.email)}</b>。設定完成後，所有手機上的登入都會被登出。</div>${fld('驗證碼', 'ac_code', 'inputmode="numeric" maxlength="6" autocomplete="one-time-code" style="text-align:center;letter-spacing:8px;font-weight:800;font-size:22px"')}${fld('新密碼（至少 8 個字）', 'ac_pw', 'type="password" autocomplete="new-password"')}<div id="acmsg" class="hint" style="min-height:18px"></div><button class="btn big" id="ac_go">重設密碼</button>`;
      else h = `${head('登入')}<div class="hint" style="margin:0 0 4px">登入後可在新手機找回你的家庭。不登入也能繼續使用。</div>${fld('Email', 'ac_email', 'type="email" inputmode="email" autocomplete="email" autocapitalize="off" value="' + E(st.email) + '"')}${fld('密碼', 'ac_pw', 'type="password" autocomplete="current-password"')}<div id="acmsg" class="hint" style="color:#C0301F;min-height:18px"></div><button class="btn big" id="ac_go">登入</button><div class="hint" style="text-align:center;margin-top:8px"><a href="#" data-act="ac-mode" data-m="forgot">忘記密碼</a>　<a href="#" data-act="ac-mode" data-m="register">建立帳號</a></div>`;
      openSheet(h);
      const go = $('#ac_go'); if (go) go.onclick = submit;
      document.querySelectorAll('#sheet .inp').forEach((i) => i.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); }));
    };
    async function submit() {
      const go = $('#ac_go'); const m = st.mode; setMsg('');
      if (m === 'register') {
        const email = val('ac_email'), pw = $('#ac_pw').value; if (!$('#ac_ok').checked) return setMsg(ERR.need_consent);
        busy(go, true, '寄送中…'); const r = await api('/api/auth/register', { email, password: pw, name: val('ac_name'), consent: true }, { anon: true }); busy(go, false);
        if (r.status !== 200) return setMsg(r.body.error === 'net' ? '連不上伺服器，請稍後再試' : errText(r.body));
        return AC.authSheet('verify', email);
      }
      if (m === 'verify') {
        busy(go, true, '驗證中…'); const r = await api('/api/auth/verify', { email: st.email, code: val('ac_code'), deviceLabel: A.deviceLabel() }, { anon: true }); busy(go, false);
        if (r.status !== 200) return setMsg(errText(r.body)); return loggedIn(r.body, true);
      }
      if (m === 'forgot') {
        const email = val('ac_email'); busy(go, true, '寄送中…'); const r = await api('/api/auth/reset-request', { email }, { anon: true }); busy(go, false);
        if (r.status !== 200) return setMsg(errText(r.body)); return AC.authSheet('reset', email);
      }
      if (m === 'reset') {
        busy(go, true, '設定中…'); const r = await api('/api/auth/reset-confirm', { email: st.email, code: val('ac_code'), password: $('#ac_pw').value }, { anon: true }); busy(go, false);
        if (r.status !== 200) return setMsg(errText(r.body)); AC.authSheet('login', st.email); toast('密碼已更新，請用新密碼登入', null, null, 4000); return;
      }
      const email = val('ac_email'); busy(go, true, '登入中…'); const r = await api('/api/auth/login', { email, password: $('#ac_pw').value, deviceLabel: A.deviceLabel() }, { anon: true }); busy(go, false);
      if (r.status === 403 && r.body.error === 'unverified') { AC.authSheet('verify', email); return setMsg(ERR.unverified, true); }
      if (r.status !== 200) return setMsg(r.body.error === 'net' ? '連不上伺服器，請稍後再試' : errText(r.body));
      loggedIn(r.body, false);
    }
    async function loggedIn(b, fresh) {
      S.acct = { token: b.token, ...b.account }; ui.hh = b.households; A.saveNow(); closeSheet();
      toast(fresh ? '註冊完成，已登入 🦆' : '登入成功', null, null, 3000);
      // 新手機：還沒有任何房間、帳號底下只有一個家庭 → 直接帶進來
      if (!S.room && b.households.length === 1) { await AC.openHH(b.households[0].rid, true); } else A.render();
    }

    /* ================= 我的頁：帳號卡 ================= */
    AC.meCard = () => {
      const a = S.acct;
      if (!a) return `<div class="card pad" style="margin-top:10px"><h3>我的帳號（選用）</h3><div class="hint" style="margin:0 0 10px">不登入也能完整使用。註冊帳號後，換手機登入就能找回家庭、管理成員，之後也可選擇自動備份。</div>${warn()}<div class="row wrap"><button class="btn" data-act="ac-login">登入</button><button class="btn alt" data-act="ac-register">註冊</button></div></div>`;
      const hh = ui.hh;
      const cur = S.room && S.room.rid; const claimed = hh && hh.some((h) => h.rid === cur);
      const rows = hh === null || hh === undefined ? '<div class="hint">讀取中…</div>' : hh.length ? hh.map((h) => `<div class="dev"><div><b>${esc(h.name)}</b>${h.rid === cur ? ' <small>（這支手機使用中）</small>' : ''}<br><small>${h.role === 'owner' ? '擁有者' : '成員'}・${h.members} 位成員・${h.devices} 支裝置</small></div><div class="row" style="gap:6px">${h.rid === cur ? '' : `<button class="btn alt" style="height:30px;font-size:12px" data-act="ac-open" data-rid="${h.rid}">使用</button>`}<button class="btn alt" style="height:30px;font-size:12px" data-act="ac-members" data-rid="${h.rid}">管理</button></div></div>`).join('') : '<div class="hint">還沒有雲端家庭。</div>';
      return `<div class="card pad" style="margin-top:10px"><h3>我的帳號</h3>
<div class="dev" style="border:0;padding-top:0"><div>${esc(a.email)}<br><small>${a.name ? esc(a.name) + '・' : ''}${a.verified ? '已驗證' : '未驗證'}</small></div><span class="acc-badge ${a.plan === 'plus' ? 'plus' : ''}">${planName(a)}</span></div>
<div class="lbl">我的雲端家庭</div>${rows}${warn()}
<div class="row wrap" style="margin-top:8px">${S.room && !claimed ? '<button class="btn" data-act="ac-claim">把目前的房間綁到帳號</button>' : ''}<button class="btn alt" data-act="ac-newhh">建立新的雲端家庭</button></div>
${S.room && !claimed ? '<div class="hint">綁定後資料不會變動，房間代碼與家人手機照常使用；之後換手機登入就能找回。</div>' : ''}
<div class="set" style="margin-top:6px"><span>自動備份到我的 Email<br><small style="color:#66728A">每週至多一封，附上帳本檔（未加密）</small></span><button class="sw ${a.backupEmail ? 'on' : ''}" data-act="ac-backup" aria-label="自動備份"></button></div>
<div class="row wrap" style="margin-top:6px"><button class="btn alt" data-act="ac-plans">方案說明</button><button class="btn alt" data-act="ac-pw">改密碼</button><button class="btn alt" data-act="ac-logout">登出</button><button class="btn danger" data-act="ac-delacct">刪除帳號與資料</button></div></div>`;
    };
    AC.footer = () => `<div class="hint" style="text-align:center;padding:4px 0 2px"><a href="#" data-act="ac-faq">常見問題</a>・<a href="#" data-act="ac-feedback">意見回饋／聯絡我們</a></div><div class="hint" style="text-align:center;padding-bottom:4px"><a href="/privacy.html" target="_blank" rel="noopener">隱私權政策</a>・<a href="/terms.html" target="_blank" rel="noopener">服務條款</a>・<a href="/deletion.html" target="_blank" rel="noopener">資料刪除說明</a></div>`;
    AC.welcomeLink = () => '<button class="btn big alt" data-act="ac-login" style="margin-top:8px">我已有帳號，登入找回家庭</button>';
    async function refresh() {
      if (!S.acct) return; const r = await api('/api/auth/me', {}); if (r.status === 200) { S.acct = { token: S.acct.token, ...r.body.account }; ui.hh = r.body.households; A.save(); if (ui.view === 'me') A.rerender(); }
    }
    AC.onMe = () => { if (S.acct) refresh(); };

    /* ================= 家庭：使用、認領、建立、成員 ================= */
    AC.openHH = async (rid, silent) => {
      const same = S.room && S.room.rid === rid;
      const r = await api('/api/hh/open', { rid, did: same ? S.room.did : undefined, token: same ? S.room.token : undefined, deviceName: S.name || '裝置' });
      if (r.status !== 200) { toast(errText(r.body)); return; }
      const n = live().length;
      if (!silent && !same && n > 0 && !confirm(`這支手機已有 ${n} 筆記錄，切換後會一併放進「${r.body.name}」。確定？`)) return;
      A.adoptRoom(r.body); toast(`已切換到「${r.body.name}」`, null, null, 3000); refresh();
    };
    AC.claim = async () => {
      if (!S.room) return; const name = prompt('幫這個家庭取個名字（家人看得到）', '我們家'); if (name === null) return;
      const r = await api('/api/hh/claim', { rid: S.room.rid, did: S.room.did, token: S.room.token, code: S.room.code, name });
      if (r.status !== 200) return toast(errText(r.body)); toast('已綁定到你的帳號', null, null, 3000); refresh();
    };
    AC.newHH = async () => {
      const n = live().length;
      if (S.room && !confirm('建立新的雲端家庭後，這支手機會改用新家庭' + (n ? `，並把手機上的 ${n} 筆記錄放進去` : '') + '（原本的房間資料仍保留在原房間）。確定？')) return;
      const name = prompt('家庭名稱', '我們家'); if (name === null) return;
      const r = await api('/api/hh/create', { name, deviceName: S.name || '裝置' }); if (r.status !== 200) return toast(errText(r.body));
      A.adoptRoom(r.body); toast('雲端家庭建立完成！到上方讓家人掃 QR', null, null, 4000); refresh();
    };
    AC.afterJoin = async (b) => { if (S.acct) { const r = await api('/api/hh/attach', { rid: b.rid, did: b.did, token: b.token }); if (r.status === 200) refresh(); } };
    AC.dropped = (why) => { // 同步被伺服器拒絕：家庭已刪除、或這支手機被移除
      A.dropRoom(); toast(why === 'deleted' ? '這個家庭已被擁有者刪除。手機上的記錄還在，可重新建立或加入房間。' : '這支手機已被移出家庭。手機上的記錄還在。', null, null, 7000); refresh();
    };

    async function membersSheet(rid) {
      openSheet(`${head('家庭管理')}<div class="hint">讀取中…</div>`);
      const r = await api('/api/hh/members', { rid }); if (r.status !== 200) { closeSheet(); return toast(errText(r.body)); }
      const m = r.body; const cur = S.room && S.room.rid === rid;
      const acc = m.accounts.map((x) => `<div class="dev"><div>${esc(x.name)}${x.you ? '（你）' : ''}<br><small>${x.role === 'owner' ? '擁有者' : '成員'}${x.email ? '・' + esc(x.email) : ''}</small></div>${m.owner && !x.you ? `<button class="btn alt" style="height:30px;font-size:12px" data-act="ac-rm" data-rid="${rid}" data-acc="${esc(x.id)}">移除</button>` : ''}</div>`).join('');
      const devs = m.devices.map((x) => `<div class="dev"><div>${esc(x.name)}<br><small>${x.linked ? '已登入帳號' : '用代碼加入（未登入帳號）'}・最近 ${new Date(x.last).toLocaleDateString('zh-TW')}</small></div>${m.owner && x.id && !x.linked ? `<button class="btn alt" style="height:30px;font-size:12px" data-act="ac-rmdev" data-rid="${rid}" data-dev="${esc(x.id)}">移除</button>` : ''}</div>`).join('');
      openSheet(`${head(esc(m.name))}<div class="lbl">帳號成員</div>${acc}<div class="lbl">裝置</div>${devs}
${m.owner ? `<div class="set"><span>允許用代碼／QR 加入新成員<br><small style="color:#66728A">移除成員後，建議先關閉再重新邀請</small></span><button class="sw ${m.inviteOpen ? 'on' : ''}" data-act="ac-invite" data-rid="${rid}" aria-label="邀請開關"></button></div>
<div class="row wrap" style="margin-top:8px"><button class="btn alt" data-act="ac-rename" data-rid="${rid}">改名稱</button><button class="btn danger" data-act="ac-delhh" data-rid="${rid}" data-name="${esc(m.name)}">刪除這個家庭</button></div>` : `<div class="row wrap" style="margin-top:8px"><button class="btn danger" data-act="ac-leave" data-rid="${rid}">離開這個家庭</button></div>`}
<div class="hint" style="margin-top:8px">${cur ? '這支手機目前使用這個家庭。' : ''}${m.owner ? '被移除的帳號與裝置會立刻失效；刪除家庭會永久刪除雲端上的全部帳本資料，各手機本機上的記錄不受影響。' : ''}</div>`);
    }
    function delHHSheet(rid, name) {
      openSheet(`${head('刪除家庭')}<div class="hint" style="margin:0 0 6px;color:#C0301F"><b>「${esc(name)}」</b>在雲端的全部記帳資料會被永久刪除，所有成員的裝置都會斷開，無法復原。各手機上已存的記錄不受影響。建議先到「我的 → 下載備份檔」。</div>
<label class="chk"><input type="checkbox" id="dh_ok"> <span>我了解刪除後無法復原</span></label>${fld('再輸入一次密碼確認', 'dh_pw', 'type="password" autocomplete="current-password"')}<div id="acmsg" class="hint" style="min-height:18px"></div>
<div class="row" style="margin-top:8px"><button class="btn alt" data-act="close">取消</button><div class="sp"></div><button class="btn danger" id="dh_go" disabled>永久刪除</button></div>`);
      $('#dh_ok').onchange = (e) => { $('#dh_go').disabled = !e.target.checked; };
      $('#dh_go').onclick = async () => {
        const go = $('#dh_go'); busy(go, true, '刪除中…'); const r = await api('/api/hh/delete', { rid, confirm: 'DELETE', password: $('#dh_pw').value }); busy(go, false);
        if (r.status !== 200) return setMsg(errText(r.body));
        if (S.room && S.room.rid === rid) A.dropRoom(); closeSheet(); toast('家庭已刪除', null, null, 3000); refresh();
      };
    }
    function delAcctSheet() {
      openSheet(`${head('刪除帳號與資料')}<div class="hint" style="margin:0 0 4px">會永久刪除：</div><ul class="dl"><li>你的帳號（Email、稱呼、密碼）與所有登入狀態</li><li>你<b>擁有</b>的所有雲端家庭與其中全部記帳資料（其他成員也會失去這份雲端資料）</li><li>你在別人家庭中的成員身分與這些裝置的連線</li><li>你送出且關聯到帳號的意見回饋</li></ul><div class="hint">不會刪除：這支手機本機上的記錄（可先到「我的 → 下載備份檔」）；已寄到你信箱的備份信件。</div>
<label class="chk"><input type="checkbox" id="da_ok"> <span>我了解刪除後無法復原</span></label>${fld('再輸入一次密碼確認', 'da_pw', 'type="password" autocomplete="current-password"')}<div id="acmsg" class="hint" style="min-height:18px"></div>
<div class="row" style="margin-top:8px"><button class="btn alt" data-act="close">取消</button><div class="sp"></div><button class="btn danger" id="da_go" disabled>永久刪除帳號</button></div>`);
      $('#da_ok').onchange = (e) => { $('#da_go').disabled = !e.target.checked; };
      $('#da_go').onclick = async () => {
        const go = $('#da_go'); busy(go, true, '刪除中，請稍候…'); const r = await api('/api/auth/delete', { password: $('#da_pw').value, confirm: 'DELETE' }); busy(go, false);
        if (r.status !== 200) return setMsg(errText(r.body));
        const own = (ui.hh || []).filter((h) => h.role === 'owner').map((h) => h.rid); if (S.room && own.includes(S.room.rid)) A.dropRoom();
        S.acct = null; ui.hh = null; A.saveNow(); closeSheet(); A.render(); toast('帳號與雲端資料已刪除。手機上的記錄還在。', null, null, 6000);
      };
    }
    function pwSheet() {
      openSheet(`${head('改密碼')}${fld('目前密碼', 'cp_old', 'type="password" autocomplete="current-password"')}${fld('新密碼（至少 8 個字）', 'cp_new', 'type="password" autocomplete="new-password"')}<div id="acmsg" class="hint" style="min-height:18px"></div><div class="hint">改完後，其他手機上的登入會被登出。</div><button class="btn big" id="cp_go" style="margin-top:8px">更新密碼</button>`);
      $('#cp_go').onclick = async () => { const go = $('#cp_go'); busy(go, true); const r = await api('/api/auth/change-password', { old: $('#cp_old').value, password: $('#cp_new').value }); busy(go, false); if (r.status !== 200) return setMsg(errText(r.body)); closeSheet(); toast('密碼已更新', null, null, 3000); };
    }
    async function plansSheet() {
      let p = null; try { p = await (await fetch('/api/plans')).json(); } catch (e) {}
      const plans = (p && p.plans) || []; const cur = S.acct ? S.acct.plan : 'free';
      openSheet(`${head('方案說明')}<div class="hint" style="margin:0 0 8px">${p && p.enforced ? '' : '<b>目前所有功能都免費開放</b>，不需要付費。'}未來若調整，會提前公告；不會自動扣款，也不會在你不知情時升級。</div>
${plans.map((x) => `<div class="card pad plan ${x.id === cur ? 'cur' : ''}" style="margin-top:8px;box-shadow:none;border:1.5px solid ${x.id === cur ? '#F2C94C' : '#E1E5EC'}"><div class="row"><b style="font-size:16px">${esc(x.name)}</b><div class="sp"></div>${x.id === cur ? '<span class="acc-badge">目前方案</span>' : ''}</div><ul class="dl">${x.features.map((f) => `<li>${esc(f)}</li>`).join('')}</ul><div class="hint" style="margin:0">${x.id === 'plus' ? '價格尚未公布，目前無法購買。' : '$0'}</div></div>`).join('')}`);
    }

    /* ================= 意見回饋、常見問題 ================= */
    AC.feedbackSheet = () => {
      openSheet(`${head('意見回饋／聯絡我們')}<div class="hint" style="margin:0 0 4px">遇到問題、想要的功能、帳號或資料刪除的疑問都可以寫在這裡，開發者會親自看。<b>請不要寫密碼或帳本細節。</b></div>
<div class="lbl">類型</div><select class="inp" id="fb_kind"><option>問題回報</option><option>功能建議</option><option>帳號問題</option><option>其他</option></select>
<div class="lbl">內容（最多 1500 字）</div><textarea class="inp" id="fb_msg" rows="5" maxlength="1500" style="height:120px;padding:10px 14px;resize:none" placeholder="請描述發生什麼事、用的手機與瀏覽器"></textarea>
${S.acct ? `<label class="chk"><input type="checkbox" id="fb_acc" checked> <span>讓開發者用我的帳號 Email（${esc(S.acct.email)}）回覆我</span></label>` : fld('聯絡 Email（選填，想要回覆才填）', 'fb_contact', 'type="email" inputmode="email" maxlength="120" autocapitalize="off"')}
<div id="acmsg" class="hint" style="min-height:18px"></div><button class="btn big" id="fb_go">送出</button><div class="hint" style="text-align:center;margin-top:6px"><a href="#" data-act="ac-faq">先看看常見問題</a></div>`);
      $('#fb_go').onclick = async () => {
        const go = $('#fb_go'); const message = val('fb_msg'); if (message.length < 3) return setMsg('請寫一下內容');
        busy(go, true, '送出中…'); const r = await api('/api/feedback', { kind: $('#fb_kind').value, message, contact: val('fb_contact'), useAccountEmail: !!($('#fb_acc') && $('#fb_acc').checked), ver: 'v2' }); busy(go, false);
        if (r.status !== 200) return setMsg(r.body.error === 'too_many' ? '送太多次了，請一小時後再試' : errText(r.body));
        closeSheet(); toast('已收到，謝謝你 🦆', null, null, 4000);
      };
    };
    const FAQ = [
      ['要註冊才能用嗎？', '不用。不註冊也能完整記帳，資料先存在你的手機。註冊是選用的，用來換手機登入找回家庭、管理成員，之後也能選擇自動備份。'],
      ['語音記帳的聲音會被上傳嗎？', '語音辨識是用你手機瀏覽器內建的功能（Chrome 通常會把聲音送到 Google 轉成文字、Safari 會送到 Apple）。小鴨記帳本自己不錄音、不儲存聲音，只收到辨識後的文字。不想用語音可直接打字。'],
      ['我的帳本存在哪裡？誰看得到？', '記錄先存在你的手機。如果你建立或加入房間，記錄會同步到伺服器，讓家人的手機看到同一本帳；只有持有房間代碼／已加入的裝置與帳號成員能讀取。開發者的管理頁只看得到人數等統計，看不到你的記帳內容。'],
      ['換手機怎麼把帳本帶過去？', '有帳號：新手機登入就會把你的家庭帶回來。沒有帳號：在舊手機「我的」頁分享邀請連結／QR，或下載備份檔，到新手機還原。'],
      ['雲端資料會不會不見？', '雲端資料存放在 Cloudflare 的資料庫（有持久儲存、重啟不會清空）。但目前是免費等級，用量超過額度時同步會暫停；萬一伺服器資料不見，只要家人的手機有開著 App，會自動把本機資料重新傳上去。仍建議定期「下載備份檔」，或開啟自動備份。'],
      ['怎麼把家人移除？', '帳號擁有者在「我的 → 我的帳號 → 管理」可移除成員或裝置，被移除的立刻失效。建議同時關閉「允許用代碼加入」。'],
      ['怎麼刪除帳號和資料？', '「我的 → 我的帳號 → 刪除帳號與資料」。會刪除帳號與你擁有的雲端家庭資料；手機本機記錄不會被刪。也可以用「意見回饋」聯絡我們協助刪除。'],
      ['忘記密碼怎麼辦？', '登入畫面按「忘記密碼」，輸入 Email 取得驗證碼後設定新密碼。'],
      ['要收費嗎？', '目前全部免費。未來可能推出「Plus」（雲端同步與自動備份），基本記帳會維持免費；任何收費都會提前公告，不會自動扣款。'],
      ['App 裡的圖示或資料需要網路嗎？', '記帳本身離線可用，連上網路後才同步。第一次開啟需要連網載入。'],
    ];
    AC.faqSheet = () => openSheet(`${head('常見問題')}${FAQ.map(([q, a]) => `<details class="faq"><summary>${esc(q)}</summary><div class="hint" style="margin:6px 0 10px">${esc(a)}</div></details>`).join('')}<div class="row" style="margin-top:8px"><button class="btn alt" data-act="ac-feedback">找不到答案？聯絡我們</button></div>`);

    /* ================= 點擊分派 ================= */
    AC.click = (a, el, ev) => { if (!/^ac-/.test(a)) return false; if (el.tagName === 'A') ev.preventDefault(); run(a, el, ev); return true; };
    async function run(a, el, ev) {
      switch (a) {
        case 'ac-login': AC.authSheet('login'); return true;
        case 'ac-register': AC.authSheet('register'); return true;
        case 'ac-mode': ev.preventDefault(); AC.authSheet(el.dataset.m, val('ac_email') || st.email); return true;
        case 'ac-resend': { ev.preventDefault(); const r = await api('/api/auth/resend', { email: st.email }, { anon: true }); setMsg(r.status === 200 ? '已重新寄出' : errText(r.body), r.status === 200); return true; }
        case 'ac-logout': await api('/api/auth/logout', {}); S.acct = null; ui.hh = null; A.saveNow(); A.render(); toast('已登出（手機上的記錄與房間不受影響）', null, null, 3500); return true;
        case 'ac-open': AC.openHH(el.dataset.rid); return true;
        case 'ac-claim': AC.claim(); return true;
        case 'ac-newhh': AC.newHH(); return true;
        case 'ac-members': membersSheet(el.dataset.rid); return true;
        case 'ac-rm': if (confirm('移除這位成員？他的裝置會立刻失效。')) { const r = await api('/api/hh/remove-member', { rid: el.dataset.rid, account: el.dataset.acc }); if (r.status === 200) { membersSheet(el.dataset.rid); refresh(); if (r.body.inviteOpen) toast('已移除。提醒：代碼仍開放，建議關閉「允許用代碼加入」', null, null, 5000); } else toast(errText(r.body)); } return true;
        case 'ac-rmdev': if (confirm('移除這支裝置？')) { const r = await api('/api/hh/remove-member', { rid: el.dataset.rid, device: el.dataset.dev }); if (r.status === 200) membersSheet(el.dataset.rid); else toast(errText(r.body)); } return true;
        case 'ac-invite': { const on = !el.classList.contains('on'); const r = await api('/api/hh/invite', { rid: el.dataset.rid, open: on }); if (r.status === 200) el.classList.toggle('on', r.body.inviteOpen); else toast(errText(r.body)); return true; }
        case 'ac-rename': { const n = prompt('家庭名稱', ''); if (n) { const r = await api('/api/hh/rename', { rid: el.dataset.rid, name: n }); if (r.status === 200) { membersSheet(el.dataset.rid); refresh(); } else toast(errText(r.body)); } return true; }
        case 'ac-delhh': delHHSheet(el.dataset.rid, el.dataset.name); return true;
        case 'ac-leave': if (confirm('離開後，這個家庭的資料不會再同步到你的手機（手機上已有的記錄保留）。確定？')) { const r = await api('/api/hh/leave', { rid: el.dataset.rid }); if (r.status === 200) { if (S.room && S.room.rid === el.dataset.rid) A.dropRoom(); closeSheet(); refresh(); toast('已離開', null, null, 2500); } else toast(errText(r.body)); } return true;
        case 'ac-backup': { const on = !(S.acct && S.acct.backupEmail); const r = await api('/api/auth/settings', { backupEmail: on }); if (r.status === 200) { S.acct = { token: S.acct.token, ...r.body.account }; A.save(); A.render(); toast(on ? '已開啟：每週至多寄一封備份到你的 Email' : '已關閉自動備份', null, null, 3500); } else toast(errText(r.body)); return true; }
        case 'ac-pw': pwSheet(); return true;
        case 'ac-delacct': delAcctSheet(); return true;
        case 'ac-plans': plansSheet(); return true;
        case 'ac-feedback': AC.feedbackSheet(); return true;
        case 'ac-faq': ev.preventDefault(); AC.faqSheet(); return true;
      }
    }
    return AC;
  };
})();
