const test = require('node:test'); const assert = require('node:assert');
const L = require('../public/logic.js'); const P = require('../public/parser.js');
const E = (d, c, a, n, by, extra) => Object.assign({ id: 'e' + Math.random().toString(36).slice(2, 9), d, t: '12:00', c, n: n || c, a, by: by || '', u: 1 }, extra || {});

test('標籤：輸入拆出 #標籤、不影響金額與分類', () => {
  const r = P.parse('午餐 120 #公司', { today: '2026-12-03' });
  assert.deepEqual(r.items.map((i) => [i.note, i.amount, i.category]), [['午餐 #公司', 120, '餐飲美食']]); assert.equal(r.warn.length, 0);
  const m = P.parse('早餐50 咖啡85 #私人 #早餐', { today: '2026-12-03' });
  assert.deepEqual(m.items.map((i) => i.note), ['早餐 #私人 #早餐', '咖啡 #私人 #早餐']);
  assert.equal(P.parse('超市 680#家用', { today: '2026-12-03' }).items[0].amount, 680);
  assert.equal(P.parse('#2024 午餐 120', { today: '2026-12-03' }).items[0].amount, 120, '標籤裡的數字不是金額');
  assert.deepEqual(L.tagsOf('火鍋 #聚餐 #公司'), ['聚餐', '公司']); assert.equal(L.baseName('火鍋 #聚餐 #公司'), '火鍋');
  assert.equal(L.withTags('火鍋 #聚餐', ['公司']), '火鍋 #公司'); assert.ok(L.withTags('a'.repeat(50), ['旅遊']).length <= 40);
});

test('預算：用量、80%/100% 等級、每天可花、提醒只在新跨過時出現', () => {
  const es = [E('2026-12-01', '餐飲美食', 2500), E('2026-12-02', '交通出行', 500), E('2026-11-30', '餐飲美食', 9999)];
  const b = { t: 4000, c: { '餐飲美食': 2000 } };
  let s = L.budgetStat(es, b, '2026-12', '2026-12-10');
  assert.equal(s.total.spent, 3000); assert.equal(Math.round(s.total.pct), 75); assert.equal(s.total.level, 0);
  assert.equal(s.cats[0].level, 2); assert.equal(s.level, 2);
  assert.equal(s.total.daysLeft, 22); assert.equal(Math.round(s.total.perDay), Math.round(1000 / 22));
  const last = {}; let al = L.budgetAlerts(s, last); assert.deepEqual(al.map((x) => [x.key, x.level]), [['餐飲美食', 2]]);
  assert.deepEqual(L.budgetAlerts(s, last), [], '同一等級不重複提醒');
  es.push(E('2026-12-03', '生活購物', 300)); s = L.budgetStat(es, b, '2026-12', '2026-12-10'); assert.equal(s.total.level, 1); // 3300 = 82%
  assert.deepEqual(L.budgetAlerts(s, last).map((x) => [x.key, x.level]), [['ALL', 1]]);
  es.push(E('2026-12-04', '生活購物', 800)); s = L.budgetStat(es, b, '2026-12', '2026-12-10'); assert.equal(s.total.level, 2);
  assert.deepEqual(L.budgetAlerts(s, last).map((x) => [x.key, x.level]), [['ALL', 2]]);
  assert.equal(L.budgetStat(es, {}, '2026-12', '2026-12-10').has, false);
  const pace = L.budgetStat([E('2026-12-01', '餐飲美食', 3000)], { t: 10000 }, '2026-12', '2026-12-06'); assert.ok(pace.total.projOver > 0, '照速度會超支的預告');
});

test('搜尋：#標籤 @人 金額範圍 日期 與一般字，全部要符合', () => {
  const es = [E('2026-12-01', '餐飲美食', 120, '午餐 #公司', '老公'), E('2026-12-02', '餐飲美食', 480, '晚餐', '老婆'), E('2026-11-05', '生活購物', 2680, '超市 #家用', '老婆')];
  const f = (q) => es.filter((e) => L.matchEntry(e, L.parseQuery(q))).map((e) => e.a);
  assert.deepEqual(f('#公司'), [120]); assert.deepEqual(f('@老婆'), [480, 2680]); assert.deepEqual(f('>200'), [480, 2680]);
  assert.deepEqual(f('100-500'), [120, 480]); assert.deepEqual(f('<=120'), [120]); assert.deepEqual(f('2026-11'), [2680]);
  assert.deepEqual(f('餐飲 @老婆'), [480]); assert.deepEqual(f('午餐'), [120]); assert.deepEqual(f('公司'), [120], '一般字也會找到標籤文字');
  assert.deepEqual(f('餐飲美食 >200 #公司'), []); assert.ok(L.isEmptyQuery(L.parseQuery('  ')));
  assert.deepEqual(L.tagCounts(es).map((t) => t.tag).sort(), ['公司', '家用']);
});

test('報表：月報（對照上月、各分類、每日）與年報（12 個月、與去年比）', () => {
  const es = [E('2026-12-01', '餐飲美食', 300), E('2026-12-15', '交通出行', 100), E('2026-11-10', '餐飲美食', 200), E('2025-12-01', '餐飲美食', 1000), E('2026-01-31', '生活購物', 50)];
  const m = L.monthReport(es, '2026-12', ['餐飲美食', '交通出行', '生活購物']);
  assert.equal(m.total, 400); assert.equal(m.prevTotal, 200); assert.equal(Math.round(m.change), 100); assert.equal(m.count, 2); assert.equal(m.activeDays, 2); assert.equal(m.days, 31);
  assert.deepEqual(m.byCat.map((c) => [c.name, c.amount, c.prev, c.diff]), [['餐飲美食', 300, 200, 100], ['交通出行', 100, 0, 100]]);
  const y = L.yearReport(es, 2026, ['餐飲美食', '交通出行', '生活購物'], '2026-12-03');
  assert.equal(y.months.length, 12); assert.equal(y.total, 650); assert.equal(y.months[11], 400); assert.equal(y.months[0], 50); assert.equal(y.maxMonth, 12); assert.equal(y.prevTotal, 1000); assert.equal(Math.round(y.change), -35); assert.equal(Math.round(y.avg), Math.round(650 / 12));
  assert.deepEqual(L.yearsList(es, '2026-12-03'), [2026, 2025]);
});

test('分帳：各付各的差額、#私人不分攤、權重、最少轉帳、不平均的零頭', () => {
  const es = [E('2026-12-01', '餐飲美食', 3000, '火鍋', '老公'), E('2026-12-02', '生活購物', 1000, '超市', '老婆'), E('2026-12-03', '娛樂休閒', 800, '電影 #私人', '老公'), E('2026-11-30', '餐飲美食', 99999, '舊的', '老婆')];
  const s = L.splitCalc(es, '2026-12', {});
  assert.equal(s.shared, 4000); assert.equal(s.priv, 800); assert.equal(s.total, 4800);
  const gh = s.people.find((p) => p.name === '老公'), wf = s.people.find((p) => p.name === '老婆');
  assert.equal(gh.paid, 3000); assert.equal(gh.share, 2000); assert.equal(gh.bal, 1000); assert.equal(wf.bal, -1000); assert.equal(gh.priv, 800);
  assert.deepEqual(s.transfers, [{ from: '老婆', to: '老公', amt: 1000 }]);
  const w = L.splitCalc(es, '2026-12', { w: { 老公: 3, 老婆: 2 } }); assert.equal(w.people.find((p) => p.name === '老公').share, 2400); assert.deepEqual(w.transfers, [{ from: '老婆', to: '老公', amt: 600 }]);
  const three = L.splitCalc([E('2026-12-01', '餐飲美食', 900, 'a', 'A'), E('2026-12-01', '餐飲美食', 0.01 + 99, 'b', 'B')], '2026-12', { names: ['C'] });
  assert.equal(three.people.length, 3); const net = three.transfers.reduce((x, t) => x + t.amt, 0); assert.ok(net > 0);
  assert.deepEqual(L.splitCalc([E('2026-12-01', '餐飲美食', 500, 'x', '老公')], '2026-12', {}).transfers, [], '只有一個人沒有轉帳');
  assert.equal(L.splitCalc(es, '2026-12', { ex: '' }).shared, 4800, '不設排除標籤就全部分攤');
});

test('儲蓄目標：進度、每月要存多少、各人貢獻、取出（負數）', () => {
  const g = { n: '旅行', t: 60000, dl: '2027-06' }; const ds = [{ a: 12000, by: '老公' }, { a: 8000, by: '老婆' }, { a: -2000, by: '老公' }];
  const s = L.goalStat(g, ds, '2026-12-03'); assert.equal(s.saved, 18000); assert.equal(s.left, 42000); assert.equal(Math.round(s.pct), 30); assert.equal(s.monthsLeft, 7); assert.equal(s.perMonth, 6000); assert.equal(s.done, false);
  assert.deepEqual(s.byPerson.map((p) => [p.name, p.amount]), [['老婆', 8000], ['老公', 10000]].sort((a, b) => b[1] - a[1]));
  const d = L.goalStat({ n: 'x', t: 100 }, [{ a: 150, by: 'a' }], '2026-12-03'); assert.equal(d.done, true); assert.equal(d.pct, 100); assert.equal(d.over, 50);
  assert.equal(L.goalStat({ n: 'x', t: 100, dl: '2026-11' }, [], '2026-12-03').late, true);
});

test('匯出：CSV（BOM、跳脫）、Excel 是合法的 zip/OOXML（CRC 正確、可解析）', () => {
  const es = [E('2026-12-01', '餐飲美食', 120.5, '午餐 "好吃" #公司', '老公'), E('2026-11-05', '生活購物', 2680, '超市,全聯', '老婆')];
  const csv = L.csv(es); assert.ok(csv.startsWith('\ufeff"日期"')); assert.ok(csv.includes('"午餐 ""好吃"""')); assert.ok(csv.includes('"公司"')); assert.equal(csv.split('\r\n').length, 3); assert.ok(csv.indexOf('2026-11-05') < csv.indexOf('2026-12-01'));
  const sh = L.sheets(es, ['餐飲美食', '生活購物']); assert.deepEqual(sh.map((x) => x.name), ['明細', '月彙總', '分類彙總']);
  assert.deepEqual(sh[1].rows[sh[1].rows.length - 1], ['合計', 2, 2800.5]); assert.deepEqual(sh[2].rows[0], ['月份', '餐飲美食', '生活購物', '合計']);
  const z = L.xlsx(sh); assert.equal(z[0], 0x50); assert.equal(z[1], 0x4b);
  // 逐一解析 local header，驗證 CRC
  let p = 0, n = 0; const names = []; const dv = new DataView(z.buffer, z.byteOffset, z.byteLength);
  while (dv.getUint32(p, true) === 0x04034b50) { const crc = dv.getUint32(p + 14, true), sz = dv.getUint32(p + 18, true), nl = dv.getUint16(p + 26, true); const nm = Buffer.from(z.slice(p + 30, p + 30 + nl)).toString(); const data = z.slice(p + 30 + nl, p + 30 + nl + sz); assert.equal(L.crc32(data), crc, nm + ' CRC'); names.push(nm); p += 30 + nl + sz; n++; }
  assert.equal(n, 8); assert.ok(names.includes('xl/worksheets/sheet3.xml')); assert.equal(dv.getUint32(p, true), 0x02014b50, '接著是中央目錄');
  const xml = Buffer.from(z.slice(0)).toString('utf8'); assert.ok(xml.includes('午餐 &quot;好吃&quot; #公司') === false, '標籤已拆開、品項不含標籤'); assert.ok(xml.includes('2680'));
  assert.equal(L.crc32(Buffer.from('123456789')), 0xCBF43926, 'CRC32 標準測試向量');
});

test('備份／還原：合併、較新的贏、壞資料略過、不會刪掉現有資料', () => {
  const S = { entries: { e1aaaaaa: E('2026-12-01', '餐飲美食', 100, 'a', '', { id: 'e1aaaaaa', u: 10 }) }, docs: { b_main: { id: 'b_main', u: 5, j: '{"t":1}' } }, dirty: {}, name: 'x' };
  const bk = L.backup(S, '2026-12-03T00:00:00Z'); assert.equal(bk.app, 'duck-ledger'); assert.equal(bk.entries.length, 1);
  const T = { entries: { e2bbbbbb: E('2026-12-02', '交通出行', 40, 'm', '', { id: 'e2bbbbbb', u: 3 }), e1aaaaaa: E('2026-12-01', '餐飲美食', 999, 'old', '', { id: 'e1aaaaaa', u: 4 }) }, docs: {}, dirty: {} };
  const r = L.mergeBackup(T, JSON.parse(JSON.stringify(bk)));
  assert.equal(r.entries, 1); assert.equal(r.docs, 1); assert.equal(T.entries.e1aaaaaa.a, 100, '備份較新→覆蓋'); assert.ok(T.entries.e2bbbbbb, '原有資料還在'); assert.ok(T.dirty.e1aaaaaa && T.dirty.b_main, '會重新上傳');
  const r2 = L.mergeBackup(T, { app: 'duck-ledger', entries: [{ id: 'bad', d: 'x', a: -1, u: 1 }, { id: 'e3cccccc', d: '2026-12-03', a: 5, u: 9, n: 'k', c: '其他支出' }], docs: [{ id: 'zz', u: 1, j: '{}' }] });
  assert.equal(r2.bad, 2); assert.equal(r2.entries, 1);
  assert.throws(() => L.mergeBackup(T, { foo: 1 }), /不是小鴨記帳本的備份檔/);
  const T2 = { entries: { e1aaaaaa: E('2026-12-01', '餐飲美食', 100, 'a', '', { id: 'e1aaaaaa', u: 10 }) }, docs: {}, dirty: {} };
  const tomb = L.mergeBackup(T2, { app: 'duck-ledger', entries: [{ id: 'e1aaaaaa', d: '2026-12-01', u: 20, x: 1 }] }); assert.equal(tomb.entries, 1); assert.equal(T2.entries.e1aaaaaa.x, 1, '刪除記號也能還原');
});

test('電子發票 QR：發票號碼／民國日期／16 進位總額／賣方統編／品項（UTF-8、Base64）', () => {
  const head = (no, ymd, rnd, sales, total, buyer, seller) => no + ymd + rnd + sales + total + buyer + seller + 'k'.repeat(24);
  const q = head('AB12345678', '1151203', 'wxyz', '000000c8', '00000115', '00000000', '12345678'); // 0x115 = 277
  const i = L.parseInvoice(q); assert.deepEqual([i.no, i.date, i.total, i.sales, i.seller], ['AB12345678', '2026-12-03', 277, 200, '12345678']); assert.deepEqual(i.items, []);
  const q2 = q + ':2:2:1:牛奶:1:65:麵包:2:106'; assert.deepEqual(L.parseInvoice(q2).items, [{ n: '牛奶', q: 1, p: 65 }, { n: '麵包', q: 2, p: 106 }]);
  assert.deepEqual(L.parseInvoice(q + ':1:1:2:' + Buffer.from('豆漿').toString('base64') + ':1:30').items, [{ n: '豆漿', q: 1, p: 30 }]);
  assert.deepEqual(L.parseInvoiceItems('**:雞排:1:70:珍奶:1:50'), [{ n: '雞排', q: 1, p: 70 }, { n: '珍奶', q: 1, p: 50 }]); assert.ok(L.isRightInvoice('**:x'));
  assert.equal(L.parseInvoice('https://duck-ledger.onrender.com/?room=ABCD'), null); assert.equal(L.parseInvoice(head('AB12345678', '1151303', 'wxyz', '000000c8', '00000115', '00000000', '12345678')), null, '月份不合法');
  assert.equal(L.parseInvoice(head('AB12345678', '1151203', 'wxyz', '00000000', '00000000', '00000000', '12345678')), null, '總額 0 不算');
});
