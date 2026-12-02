/* 固定支出（帳單、貸款、稅費…）的週期計算與建議範本。App 與命令列共用。
   範本只預設「已查證」的官方時間；沒查證的留空，要使用者自行填（UI 標「請自行確認」）。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DuckRecur = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const FREQ = { m: '每月', b: '每雙月（每 2 個月）', q: '每季（每 3 個月）', y: '每年' };
  const pad = (n) => String(n).padStart(2, '0');
  const dim = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
  const addDays = (ymd, n) => { const [y, m, d] = ymd.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
  const diffDays = (a, b) => Math.round((Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) / 86400000);

  // 建議範本（金額一律不預填）。src 是官方來源；verified=false 的欄位保持 null。
  const SUGGESTED = [
    { key: 'mortgage', n: '房貸', c: '房貸／房租', f: 'm', d: null, lead: 5, hint: '每月扣款日依貸款契約，請自行確認' },
    { key: 'water', n: '水費', c: '居家帳單', f: 'b', d: null, m: null, lead: 7, hint: '一般住家多為每 2 個月抄表收費一次（台水／北水處，已查證）；單月或雙月與繳費期限依你的帳單，請自行確認',
      src: '臺北自來水事業處、台灣自來水公司《營業章程》第23條' },
    { key: 'electric', n: '電費', c: '居家帳單', f: 'b', d: null, m: null, lead: 7, hint: '台電一般住宅隔月（每 2 個月）抄表收費（已查證）；約半數用戶單月、半數雙月，繳費期限依你的帳單，請自行確認',
      src: '台灣電力公司「電價小常識」' },
    { key: 'gas', n: '瓦斯', c: '居家帳單', f: null, d: null, lead: 7, hint: '依瓦斯公司帳單週期，請自行確認' },
    { key: 'internet', n: '網路費', c: '居家帳單', f: 'm', d: null, lead: 5, hint: '依電信業者帳單，請自行確認' },
    { key: 'phone', n: '手機費', c: '居家帳單', f: 'm', d: null, lead: 5, hint: '依電信業者帳單，請自行確認' },
    { key: 'mgmt', n: '管理費', c: '房貸／房租', f: null, d: null, lead: 7, hint: '依社區規定（月繳／季繳不一），請自行確認' },
    { key: 'house-tax', n: '房屋稅', c: '稅費', f: 'y', m: 5, d: 31, lead: 30, hint: '每年 5/1–5/31 繳納（5/31 遇假日順延）',
      src: '財政部稅務入口網「房屋稅、地價稅及使用牌照稅於每年何時開徵」', url: 'https://www.etax.nat.gov.tw/etwmain/tax-info/understanding/tax-q-and-a/local/house-tax/xGV5jMN' },
    { key: 'land-tax', n: '地價稅', c: '稅費', f: 'y', m: 11, d: 30, lead: 29, hint: '每年 11/1–11/30 繳納（11/30 遇假日順延）',
      src: '財政部稅務入口網（同上）', url: 'https://www.etax.nat.gov.tw/etwmain/tax-info/understanding/tax-q-and-a/local/house-tax/xGV5jMN' },
    { key: 'license-tax', n: '牌照稅', c: '稅費', f: 'y', m: 4, d: 30, lead: 29, hint: '自用汽車與 151cc 以上機車：每年 4/1–4/30 繳納（營業用車另有 10 月下期）',
      src: '財政部稅務入口網（同上）；桃園市稅務局使用牌照稅 Q&A', url: 'https://www.etax.nat.gov.tw/etwmain/tax-info/understanding/tax-q-and-a/local/house-tax/xGV5jMN' },
    { key: 'fuel-fee', n: '燃料使用費', c: '稅費', f: 'y', m: 7, d: 31, lead: 30, hint: '2026 起正式名稱為「公路使用養護安全管理費」（俗稱燃料費／汽燃費）；自用汽車與機車每年 7/1–7/31 一次徵收；營業車為 3、6、9、12 月',
      src: '《公路使用養護安全管理費徵收及分配辦法》第6條（115.5.21 修正）；交通部公路局／中央社 2026-06-18', url: 'https://law.moj.gov.tw/LawClass/LawAll.aspx?PCODE=K0040007' },
    { key: 'income-tax', n: '所得稅', c: '稅費', f: 'y', m: 5, d: 31, lead: 30, hint: '綜合所得稅結算申報與繳納：每年 5/1–5/31（遇假日順延；2026 年順延至 6/1）',
      src: '財政部稅務入口網「綜合所得稅應於何時辦理結算申報」', url: 'https://www.etax.nat.gov.tw/etwmain/tax-info/understanding/tax-q-and-a/national/individual-income-tax/file-procedure/jR3zAG1' },
    { key: 'insurance', n: '保險費', c: '保險', f: null, d: null, m: null, lead: 14, hint: '依保單繳費日（月繳／季繳／年繳不同），請自行確認' },
  ];

  function valid(t) {
    if (!t || !FREQ[t.f]) return false;
    const d = Number(t.d); if (!(d >= 1 && d <= 31)) return false;
    const m = Number(t.m);
    if (t.f === 'y') return m >= 1 && m <= 12;
    if (t.f === 'q') return m >= 1 && m <= 3;
    if (t.f === 'b') return m >= 1 && m <= 2;
    return true;
  }
  // 在 [from, to]（含）之間的所有到期日
  function occurrences(t, from, to) {
    if (!valid(t)) return [];
    const out = []; let [y, m] = from.split('-').map(Number); const [ty, tm] = to.split('-').map(Number);
    while (y < ty || (y === ty && m <= tm)) {
      const hit = t.f === 'm' || (t.f === 'y' && m === Number(t.m)) || (t.f === 'q' && (((m - Number(t.m)) % 3) + 3) % 3 === 0) || (t.f === 'b' && (((m - Number(t.m)) % 2) + 2) % 2 === 0);
      if (hit) { const ds = `${y}-${pad(m)}-${pad(Math.min(Number(t.d), dim(y, m)))}`; if (ds >= from && ds <= to) out.push(ds); }
      m++; if (m > 12) { m = 1; y++; }
    }
    return out;
  }
  const WIN = { m: [12, 17], b: [20, 30], q: [25, 40], y: [40, 60] };
  function isPaid(t, due, entries) {
    const [wb, wa] = WIN[t.f] || [12, 17];
    return entries.some((e) => {
      if (e.x) return false;
      if (e.rt === t.id) return e.dd === due;
      const note = String(e.n || ''); const tn = String(t.n || '');
      if (!note || !tn) return false;
      if (!(note.includes(tn) || (note.length >= 2 && tn.includes(note)))) return false;
      const k = diffDays(e.d, due); return k >= -wb && k <= wa;
    });
  }
  // 需要提醒的項目：未繳且（已逾期，最多回溯 60 天，且不早於建立日）或（在提前提醒天數內）
  function dueList(templates, entries, today) {
    const out = [];
    templates.forEach((t) => {
      if (!t.on || !valid(t)) return;
      const lead = Number.isFinite(Number(t.lead)) ? Number(t.lead) : 7;
      const from = addDays(today, -60), to = addDays(today, lead);
      occurrences(t, from, to).forEach((due) => {
        if (t.s && due < t.s) return;
        if ((t.sk || []).includes(due)) return;
        if (isPaid(t, due, entries)) return;
        out.push({ t, due, days: diffDays(due, today), overdue: due < today });
      });
    });
    return out.sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : 0));
  }
  function nextDue(t, today) { if (!valid(t)) return null; const r = occurrences(t, today, addDays(today, 400)); return r[0] || null; }
  function describe(t) {
    if (!valid(t)) return '週期未設定（請自行確認）';
    const d = Number(t.d);
    if (t.f === 'm') return `每月 ${d} 日`;
    if (t.f === 'y') return `每年 ${t.m} 月 ${d} 日`;
    if (t.f === 'q') return `每季：${[0, 1, 2, 3].map((i) => ((Number(t.m) - 1 + i * 3) % 12) + 1).join('、')} 月的 ${d} 日`;
    return `每雙月：${Number(t.m) === 1 ? '單月（1、3、5、7、9、11）' : '雙月（2、4、6、8、10、12）'}的 ${d} 日`;
  }
  return { FREQ, SUGGESTED, valid, occurrences, isPaid, dueList, nextDue, describe, addDays, diffDays };
});
