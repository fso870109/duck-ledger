/* 小鴨記帳本：純計算（預算／搜尋／報表／分帳／儲蓄目標／匯出／備份／電子發票）。
   瀏覽器與 Node 測試共用（window.DuckLogic / require）。不碰 DOM。 */
(function (root, factory) { if (typeof module === 'object' && module.exports) module.exports = factory(); else root.DuckLogic = factory(); })(this, function () {
  const L = {};
  const pad2 = (n) => String(n).padStart(2, '0');
  const sum = (l, f) => l.reduce((s, x) => s + (f ? f(x) : x), 0);
  const TAG_RE = /[#＃]([^\s#＃,，。;；|、]{1,12})/g;
  L.tagsOf = (n) => { const o = []; String(n || '').replace(TAG_RE, (m, t) => { if (o.indexOf(t) < 0) o.push(t); return m; }); return o; };
  L.baseName = (n) => String(n || '').replace(TAG_RE, ' ').replace(/\s+/g, ' ').trim();
  L.withTags = (n, tags) => { const b = L.baseName(n); const suf = tags.map((t) => ' #' + t).join(''); return (b.slice(0, Math.max(1, 40 - suf.length)) + suf).trim(); };
  L.tagCounts = (entries) => { const m = {}; entries.forEach((e) => L.tagsOf(e.n).forEach((t) => { m[t] = (m[t] || 0) + 1; })); return Object.keys(m).map((t) => ({ tag: t, n: m[t] })).sort((a, b) => b.n - a.n || (a.tag < b.tag ? -1 : 1)); };
  L.daysIn = (month) => new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate();
  L.prevMonth = (m) => { let y = Number(m.slice(0, 4)), mm = Number(m.slice(5, 7)) - 1; if (mm === 0) { mm = 12; y -= 1; } return y + '-' + pad2(mm); };

  /* ---------- 月預算 ---------- */
  // budget = { t: 月總預算, c: { 分類: 金額 } }；回傳整體與各分類的使用狀況
  L.budgetStat = (entries, budget, month, today) => {
    const b = budget || {}; const cur = entries.filter((e) => e.d.startsWith(month));
    const spent = sum(cur, (e) => e.a);
    const days = L.daysIn(month), isNow = today.slice(0, 7) === month;
    const elapsed = isNow ? Number(today.slice(8)) : month < today.slice(0, 7) ? days : 0;
    const daysLeft = isNow ? days - elapsed + 1 : month > today.slice(0, 7) ? days : 0;
    const lvl = (s, lim) => (lim > 0 ? (s > lim ? 2 : s >= lim * 0.8 ? 1 : 0) : 0);
    const res = { has: !!(b.t > 0 || (b.c && Object.keys(b.c).some((k) => b.c[k] > 0))), spent, month };
    if (b.t > 0) {
      const left = b.t - spent;
      res.total = { limit: b.t, spent, pct: (spent / b.t) * 100, left, level: lvl(spent, b.t), perDay: daysLeft > 0 && left > 0 ? left / daysLeft : 0, daysLeft };
      if (isNow && elapsed >= 5 && res.total.level === 0) { const proj = (spent / elapsed) * days; if (proj > b.t) res.total.projOver = Math.round(proj - b.t); }
    }
    res.cats = Object.keys(b.c || {}).filter((k) => b.c[k] > 0).map((k) => { const s = sum(cur.filter((e) => e.c === k), (e) => e.a); return { name: k, limit: b.c[k], spent: s, pct: (s / b.c[k]) * 100, left: b.c[k] - s, level: lvl(s, b.c[k]) }; });
    res.level = Math.max(res.total ? res.total.level : 0, ...res.cats.map((c) => c.level), 0);
    return res;
  };
  // 這次存檔後有沒有新跨過 80% / 100%？lastLevels 是這台手機已提醒過的 { 'ALL':n, 分類:n }，回傳要提醒的清單並更新它
  L.budgetAlerts = (stat, lastLevels) => {
    const out = [];
    const chk = (key, name, level, x) => { if (level > (lastLevels[key] || 0)) out.push({ key, name, level, spent: x.spent, limit: x.limit }); if (level !== (lastLevels[key] || 0)) lastLevels[key] = level; };
    if (stat.total) chk('ALL', '本月總預算', stat.total.level, stat.total);
    stat.cats.forEach((c) => chk(c.name, c.name, c.level, c));
    return out;
  };

  /* ---------- 搜尋 ---------- */
  // 空白分隔、全部要符合：#標籤  @記錄者  >500  <=100  100-300  2026-11（或 2026-11-05）  其他字 = 品項／分類／金額／記錄者
  L.parseQuery = (q) => {
    const o = { words: [], tags: [], by: [], min: null, max: null, date: [] };
    String(q || '').trim().split(/\s+/).filter(Boolean).forEach((tk) => {
      let m;
      if ((m = tk.match(/^[#＃](.+)$/))) o.tags.push(m[1]);
      else if ((m = tk.match(/^[@＠](.+)$/))) o.by.push(m[1]);
      else if ((m = tk.match(/^(>=?|＞=?|≥)(\d+(?:\.\d+)?)$/))) o.min = Math.max(o.min == null ? 0 : o.min, Number(m[2]) + (/=|≥/.test(m[1]) ? 0 : 0.0001));
      else if ((m = tk.match(/^(<=?|＜=?|≤)(\d+(?:\.\d+)?)$/))) { const v = Number(m[2]) - (/=|≤/.test(m[1]) ? 0 : 0.0001); o.max = o.max == null ? v : Math.min(o.max, v); }
      else if ((m = tk.match(/^(\d+)[-~](\d+)$/)) && !/^\d{4}-\d{2}$/.test(tk)) { o.min = Math.min(Number(m[1]), Number(m[2])); o.max = Math.max(Number(m[1]), Number(m[2])); }
      else if (/^\d{4}-\d{2}(-\d{2})?$/.test(tk)) o.date.push(tk);
      else o.words.push(tk.toLowerCase());
    });
    return o;
  };
  L.isEmptyQuery = (o) => !o.words.length && !o.tags.length && !o.by.length && o.min == null && o.max == null && !o.date.length;
  L.matchEntry = (e, o) => {
    if (o.min != null && !(e.a >= o.min)) return false;
    if (o.max != null && !(e.a <= o.max)) return false;
    if (o.date.length && !o.date.every((d) => e.d.startsWith(d))) return false;
    const tg = L.tagsOf(e.n);
    if (o.tags.length && !o.tags.every((t) => tg.some((x) => x.toLowerCase().includes(t.toLowerCase())))) return false;
    if (o.by.length && !o.by.every((b) => String(e.by || '').toLowerCase().includes(b.toLowerCase()))) return false;
    const hay = (L.baseName(e.n) + ' ' + e.c + ' ' + e.a + ' ' + (e.by || '') + ' ' + tg.join(' ')).toLowerCase();
    return o.words.every((w) => hay.includes(w));
  };

  /* ---------- 報表 ---------- */
  L.monthReport = (entries, month, catNames) => {
    const cur = entries.filter((e) => e.d.startsWith(month)), pm = L.prevMonth(month), prev = entries.filter((e) => e.d.startsWith(pm));
    const total = sum(cur, (e) => e.a), prevTotal = sum(prev, (e) => e.a);
    const names = catNames.slice(); cur.concat(prev).forEach((e) => { if (names.indexOf(e.c) < 0) names.push(e.c); });
    const byCat = names.map((n) => { const a = sum(cur.filter((e) => e.c === n), (e) => e.a), p = sum(prev.filter((e) => e.c === n), (e) => e.a); return { name: n, amount: a, prev: p, diff: a - p, pct: total > 0 ? (a / total) * 100 : 0 }; }).filter((c) => c.amount > 0 || c.prev > 0).sort((a, b) => b.amount - a.amount);
    const days = L.daysIn(month); const per = Array(days).fill(0); cur.forEach((e) => { per[Number(e.d.slice(8)) - 1] += e.a; });
    const bp = {}; cur.forEach((e) => { const k = e.by || '未標記'; bp[k] = (bp[k] || 0) + e.a; });
    const activeDays = per.filter((x) => x > 0).length;
    return { month, total, count: cur.length, prevTotal, change: prevTotal > 0 ? ((total - prevTotal) / prevTotal) * 100 : null, diff: total - prevTotal, byCat, per, days, activeDays, maxDay: per.length ? Math.max(0, ...per) : 0, top: cur.slice().sort((a, b) => b.a - a.a).slice(0, 5), byPerson: Object.keys(bp).map((k) => ({ name: k, amount: bp[k] })).sort((a, b) => b.amount - a.amount), prevMonth: pm };
  };
  L.yearReport = (entries, year, catNames, today) => {
    const y = String(year), cur = entries.filter((e) => e.d.startsWith(y + '-')), prev = entries.filter((e) => e.d.startsWith((year - 1) + '-'));
    const months = Array.from({ length: 12 }, (_, i) => sum(cur.filter((e) => e.d.slice(5, 7) === pad2(i + 1)), (e) => e.a));
    const counts = Array.from({ length: 12 }, (_, i) => cur.filter((e) => e.d.slice(5, 7) === pad2(i + 1)).length);
    const total = sum(months), prevTotal = sum(prev, (e) => e.a);
    const nowY = today && today.slice(0, 4) === y; const upto = nowY ? Number(today.slice(5, 7)) : (months.some((x) => x > 0) ? 12 : 0);
    const names = catNames.slice(); cur.forEach((e) => { if (names.indexOf(e.c) < 0) names.push(e.c); });
    const byCat = names.map((n) => ({ name: n, amount: sum(cur.filter((e) => e.c === n), (e) => e.a) })).filter((c) => c.amount > 0).sort((a, b) => b.amount - a.amount).map((c) => Object.assign(c, { pct: total > 0 ? (c.amount / total) * 100 : 0 }));
    let mx = 0; months.forEach((v, i) => { if (v > months[mx]) mx = i; });
    return { year: Number(year), months, counts, total, count: cur.length, avg: upto > 0 ? total / upto : 0, upto, maxMonth: total > 0 ? mx + 1 : 0, byCat, prevTotal, change: prevTotal > 0 ? ((total - prevTotal) / prevTotal) * 100 : null };
  };
  L.yearsList = (entries, today) => { const s = new Set(entries.map((e) => Number(e.d.slice(0, 4)))); s.add(Number(today.slice(0, 4))); return [...s].sort((a, b) => b - a); };

  /* ---------- 誰花的／分帳 ---------- */
  // cfg = { w: { 名字: 權重 }, ex: '私人' }；標了 #私人 的不分攤。回傳每人付了多少、應分攤多少、差額，以及最少的轉帳
  L.splitCalc = (entries, month, cfg) => {
    cfg = cfg || {}; const ex = cfg.ex === undefined ? '私人' : cfg.ex;
    const cur = entries.filter((e) => e.d.startsWith(month));
    const isPriv = (e) => ex && L.tagsOf(e.n).indexOf(ex) >= 0;
    const shared = cur.filter((e) => !isPriv(e)), priv = cur.filter(isPriv);
    const names = []; cur.forEach((e) => { const k = e.by || '未標記'; if (names.indexOf(k) < 0) names.push(k); });
    (cfg.names || []).forEach((n) => { if (n && names.indexOf(n) < 0) names.push(n); });
    const w = (n) => { const x = Number(cfg.w && cfg.w[n]); return x > 0 ? x : 1; };
    const totalShared = sum(shared, (e) => e.a), W = sum(names, w) || 1;
    const people = names.map((n) => { const paid = sum(shared.filter((e) => (e.by || '未標記') === n), (e) => e.a); const share = (totalShared * w(n)) / W; return { name: n, paid, share, bal: paid - share, weight: w(n), priv: sum(priv.filter((e) => (e.by || '未標記') === n), (e) => e.a), all: sum(cur.filter((e) => (e.by || '未標記') === n), (e) => e.a) }; }).sort((a, b) => b.paid - a.paid);
    const cr = people.filter((p) => p.bal > 0.5).map((p) => ({ n: p.name, v: Math.round(p.bal) })), de = people.filter((p) => p.bal < -0.5).map((p) => ({ n: p.name, v: Math.round(-p.bal) }));
    cr.sort((a, b) => b.v - a.v); de.sort((a, b) => b.v - a.v);
    const transfers = []; let i = 0, j = 0;
    while (i < de.length && j < cr.length) { const t = Math.min(de[i].v, cr[j].v); if (t > 0) transfers.push({ from: de[i].n, to: cr[j].n, amt: t }); de[i].v -= t; cr[j].v -= t; if (de[i].v <= 0) i++; if (cr[j].v <= 0) j++; }
    return { month, people, total: sum(cur, (e) => e.a), shared: totalShared, priv: sum(priv, (e) => e.a), transfers, count: shared.length };
  };

  /* ---------- 儲蓄目標 ---------- */
  // goal = { n, t, dl: 'YYYY-MM' }；deposits = [{a,by,d}]
  L.goalStat = (goal, deposits, today) => {
    const saved = sum(deposits, (d) => d.a), t = Number(goal.t) || 0; const left = Math.max(0, t - saved);
    const r = { saved, target: t, left, pct: t > 0 ? Math.min(100, (saved / t) * 100) : 0, done: t > 0 && saved >= t, over: Math.max(0, saved - t) };
    if (goal.dl && !r.done) { const [y, m] = goal.dl.split('-').map(Number); const [ty, tm] = [Number(today.slice(0, 4)), Number(today.slice(5, 7))]; const n = (y - ty) * 12 + (m - tm) + 1; r.monthsLeft = n; r.perMonth = n > 0 ? Math.ceil(left / n) : left; r.late = n <= 0; }
    const bp = {}; deposits.forEach((d) => { const k = d.by || '未標記'; bp[k] = (bp[k] || 0) + d.a; }); r.byPerson = Object.keys(bp).map((k) => ({ name: k, amount: bp[k] })).sort((a, b) => b.amount - a.amount);
    return r;
  };

  /* ---------- 匯出 ---------- */
  L.csv = (entries) => '\ufeff' + [['日期', '時間', '分類', '品項', '標籤', '金額', '記錄者']].concat(entries.slice().sort((a, b) => (a.d + a.t < b.d + b.t ? -1 : 1)).map((e) => [e.d, e.t, e.c, L.baseName(e.n), L.tagsOf(e.n).join(' '), e.a, e.by || ''])).map((r) => r.map((c) => '"' + String(c).replace(/"/g, '""') + '"').join(',')).join('\r\n');
  // 分頁：明細／月彙總／分類彙總（每月×分類）
  L.sheets = (entries, catNames) => {
    const es = entries.slice().sort((a, b) => (a.d + a.t < b.d + b.t ? -1 : 1));
    const detail = [['日期', '時間', '分類', '品項', '標籤', '金額', '記錄者']].concat(es.map((e) => [e.d, e.t, e.c, L.baseName(e.n), L.tagsOf(e.n).join(' '), e.a, e.by || '']));
    const months = [...new Set(es.map((e) => e.d.slice(0, 7)))].sort();
    const cats = catNames.slice(); es.forEach((e) => { if (cats.indexOf(e.c) < 0) cats.push(e.c); });
    const bymonth = [['月份', '筆數', '總支出']].concat(months.map((m) => { const l = es.filter((e) => e.d.startsWith(m)); return [m, l.length, sum(l, (e) => e.a)]; }));
    if (months.length) bymonth.push(['合計', es.length, sum(es, (e) => e.a)]);
    const matrix = [['月份'].concat(cats, ['合計'])].concat(months.map((m) => { const l = es.filter((e) => e.d.startsWith(m)); return [m].concat(cats.map((c) => sum(l.filter((e) => e.c === c), (e) => e.a)), [sum(l, (e) => e.a)]); }));
    if (months.length) matrix.push(['合計'].concat(cats.map((c) => sum(es.filter((e) => e.c === c), (e) => e.a)), [sum(es, (e) => e.a)]));
    return [{ name: '明細', rows: detail }, { name: '月彙總', rows: bymonth }, { name: '分類彙總', rows: matrix }];
  };
  const crcT = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  L.crc32 = (u8) => { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = crcT[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  const enc = (s) => (typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(s) : Uint8Array.from(Buffer.from(s, 'utf8')));
  L.zip = (files) => { // files: [{name, data: Uint8Array}]，不壓縮（store），Excel／LibreOffice 都能開
    const parts = [], cen = []; let off = 0;
    const u16 = (n) => [n & 255, (n >> 8) & 255], u32 = (n) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
    files.forEach((f) => {
      const nm = enc(f.name), crc = L.crc32(f.data), sz = f.data.length;
      const lh = Uint8Array.from([0x50, 0x4b, 3, 4, 20, 0, 0, 8, 0, 0, 0, 0, 0x21, 0, ...u32(crc), ...u32(sz), ...u32(sz), ...u16(nm.length), 0, 0]); // 旗標 bit11 = 檔名 UTF-8
      parts.push(lh, nm, f.data);
      cen.push(Uint8Array.from([0x50, 0x4b, 1, 2, 20, 0, 20, 0, 0, 8, 0, 0, 0, 0, 0x21, 0, ...u32(crc), ...u32(sz), ...u32(sz), ...u16(nm.length), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...u32(off)]), nm);
      off += lh.length + nm.length + sz;
    });
    const cl = cen.reduce((s, x) => s + x.length, 0);
    const end = Uint8Array.from([0x50, 0x4b, 5, 6, 0, 0, 0, 0, ...u16(files.length), ...u16(files.length), ...u32(cl), ...u32(off), 0, 0]);
    const all = parts.concat(cen, [end]); const out = new Uint8Array(all.reduce((s, x) => s + x.length, 0)); let p = 0; all.forEach((x) => { out.set(x, p); p += x.length; }); return out;
  };
  const xe = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
  const colName = (i) => { let s = ''; i += 1; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
  L.xlsx = (sheets) => {
    const safe = (n, i) => xe(String(n).replace(/[\\\/?*\[\]:]/g, '').slice(0, 31) || 'Sheet' + (i + 1));
    const sheetXml = (sh) => {
      const rows = sh.rows.map((r, ri) => `<row r="${ri + 1}">` + r.map((v, ci) => { const ref = colName(ci) + (ri + 1); if (typeof v === 'number' && isFinite(v)) return `<c r="${ref}"${ri === 0 ? ' s="1"' : ''}><v>${v}</v></c>`; return `<c r="${ref}" t="inlineStr"${ri === 0 ? ' s="1"' : ''}><is><t xml:space="preserve">${xe(v)}</t></is></c>`; }).join('') + '</row>').join('');
      const widths = (sh.rows[0] || []).map((_, ci) => Math.min(40, Math.max(8, ...sh.rows.slice(0, 200).map((r) => String(r[ci] == null ? '' : r[ci]).length * 1.6 + 2))));
      return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w.toFixed(1)}" customWidth="1"/>`).join('')}</cols><sheetData>${rows}</sheetData></worksheet>`;
    };
    const N = sheets.length; const H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
    const files = [
      { name: '[Content_Types].xml', data: enc(H + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' + sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') + '</Types>') },
      { name: '_rels/.rels', data: enc(H + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>') },
      { name: 'xl/workbook.xml', data: enc(H + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' + sheets.map((s, i) => `<sheet name="${safe(s.name, i)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') + '</sheets></workbook>') },
      { name: 'xl/_rels/workbook.xml.rels', data: enc(H + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') + `<Relationship Id="rId${N + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`) },
      { name: 'xl/styles.xml', data: enc(H + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFEE58E"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>') },
    ].concat(sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: enc(sheetXml(s)) })));
    return L.zip(files);
  };

  /* ---------- 備份／還原 ---------- */
  L.backup = (S, now) => ({ app: 'duck-ledger', v: 1, at: now || new Date().toISOString(), name: S.name || '', entries: Object.values(S.entries), docs: Object.values(S.docs || {}) });
  // 合併：同一筆以 u（最後修改時間）較新的為準；回傳新增／更新筆數。被合併進來的都標成待上傳
  L.mergeBackup = (S, b) => {
    if (!b || b.app !== 'duck-ledger' || !Array.isArray(b.entries)) throw new Error('這不是小鴨記帳本的備份檔');
    let ne = 0, nd = 0, bad = 0;
    b.entries.forEach((e) => {
      if (!e || !/^[A-Za-z0-9_-]{6,40}$/.test(e.id || '') || !/^\d{4}-\d{2}-\d{2}$/.test(e.d || '') || !(Number(e.u) > 0)) { bad++; return; }
      if (!e.x && !(Number(e.a) > 0 && Number(e.a) < 1e9)) { bad++; return; }
      const cur = S.entries[e.id]; if (cur && cur.u >= e.u) return;
      S.entries[e.id] = { id: e.id, d: e.d, t: e.t || '00:00', c: String(e.c || '其他支出').slice(0, 12), n: String(e.n || '').slice(0, 40), a: Number(e.a) || 0, by: String(e.by || '').slice(0, 20), u: e.u, ...(e.rt ? { rt: e.rt, dd: e.dd } : {}), ...(e.x ? { x: 1 } : {}) }; S.dirty[e.id] = 1; ne++;
    });
    (b.docs || []).forEach((d) => {
      if (!d || !/^[rkqbghs]_[A-Za-z0-9_-]{4,38}$/.test(d.id || '') || !(Number(d.u) > 0)) { bad++; return; }
      const cur = S.docs[d.id]; if (cur && cur.u >= d.u) return;
      S.docs[d.id] = { id: d.id, u: d.u, j: d.x ? '' : String(d.j || ''), ...(d.x ? { x: 1 } : {}) }; S.dirty[d.id] = 1; nd++;
    });
    return { entries: ne, docs: nd, bad };
  };

  /* ---------- 台灣電子發票 QR（左邊那顆） ---------- */
  // 前 77 碼：發票字軌號碼10＋開立日期(民國yyymmdd)7＋隨機碼4＋銷售額(16進位)8＋總計額(16進位)8＋買方統編8＋賣方統編8＋加密24
  const INV_RE = /^([A-Z]{2}\d{8})(\d{3})(\d{2})(\d{2})([0-9A-Za-z]{4})([0-9A-Fa-f]{8})([0-9A-Fa-f]{8})(\d{8})(\d{8})/;
  L.parseInvoice = (text) => {
    const s = String(text || ''); const m = s.match(INV_RE); if (!m) return null;
    const y = Number(m[2]) + 1911, mo = Number(m[3]), d = Number(m[4]); const total = parseInt(m[7], 16);
    if (!(mo >= 1 && mo <= 12 && d >= 1 && d <= 31) || !(total > 0 && total < 1e9)) return null;
    return { no: m[1], date: y + '-' + pad2(mo) + '-' + pad2(d), total, sales: parseInt(m[6], 16), seller: m[9], buyer: m[8], items: L.parseInvoiceItems(s.slice(77)) };
  };
  // 品項：左碼後面 ":完整品目數:總品目數:編碼:品名:數量:單價…"；右碼 "**:品名:數量:單價…"。編碼 1=UTF-8、2=Base64（Big5 看不到原始位元組，略過）
  L.parseInvoiceItems = (rest) => {
    let s = String(rest || ''); if (!s) return [];
    let parts;
    if (s.startsWith('**')) parts = s.slice(2).split(':').slice(1);
    else if (s.startsWith(':')) { const p = s.split(':'); if (p[3] === '2') { try { const b = (typeof atob === 'function' ? atob : (x) => Buffer.from(x, 'base64').toString('binary')); parts = p.slice(4).map((x, i) => { if (i % 3) return x; try { return decodeURIComponent(escape(b(x))); } catch (e) { return x; } }); } catch (e) { return []; } } else if (p[3] === '1') parts = p.slice(4); else return []; }
    else return [];
    const out = []; for (let i = 0; i + 2 < parts.length; i += 3) { const q = Number(parts[i + 1]), p = Number(parts[i + 2]); if (parts[i] && isFinite(q) && isFinite(p)) out.push({ n: parts[i].trim(), q, p }); }
    return out;
  };
  L.isRightInvoice = (t) => /^\*\*/.test(String(t || ''));
  return L;
});
