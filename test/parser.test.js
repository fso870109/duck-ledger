const test = require('node:test');
const assert = require('node:assert');
const P = require('../public/parser.js');
const T = { today: '2026-12-03' };
const one = (s) => { const r = P.parse(s, T); assert.strictEqual(r.error, null, s + ' → ' + r.error); return r.items; };

test('cnToInt', () => {
  const c = P.cnToInt;
  assert.strictEqual(c('一百二'), 120); assert.strictEqual(c('六百八十'), 680); assert.strictEqual(c('八十五'), 85);
  assert.strictEqual(c('四十'), 40); assert.strictEqual(c('一百零五'), 105); assert.strictEqual(c('兩百'), 200);
  assert.strictEqual(c('兩千五'), 2500); assert.strictEqual(c('一千二'), 1200); assert.strictEqual(c('一萬二'), 12000);
  assert.strictEqual(c('十五'), 15); assert.strictEqual(c('二十'), 20); assert.strictEqual(c('一百二十五'), 125);
  assert.strictEqual(c('三萬五千'), 35000); assert.strictEqual(c('十'), 10); assert.strictEqual(c('一二零'), 120);
});
test('基本：午餐 120', () => {
  const [a] = one('午餐 120'); assert.deepStrictEqual([a.note, a.amount, a.category], ['午餐', 120, '餐飲美食']);
  const [b] = one('午餐120'); assert.deepStrictEqual([b.note, b.amount], ['午餐', 120]);
  const [c] = one('午餐 $120'); assert.strictEqual(c.amount, 120);
  const [d] = one('午餐 120元'); assert.strictEqual(d.amount, 120);
});
test('語音句子', () => {
  let [a] = one('午餐一百二'); assert.deepStrictEqual([a.note, a.amount, a.category], ['午餐', 120, '餐飲美食']);
  [a] = one('超市六百八十'); assert.deepStrictEqual([a.note, a.amount, a.category], ['超市', 680, '生活購物']);
  [a] = one('捷運40'); assert.deepStrictEqual([a.note, a.amount, a.category], ['捷運', 40, '交通出行']);
  [a] = one('咖啡八十五塊'); assert.deepStrictEqual([a.note, a.amount, a.category], ['咖啡', 85, '餐飲美食']);
  [a] = one('加油一千二'); assert.deepStrictEqual([a.note, a.amount, a.category], ['加油', 1200, '交通出行']);
  [a] = one('電影兩百八十元'); assert.deepStrictEqual([a.amount, a.category], [280, '娛樂休閒']);
  [a] = one('水電費兩千五'); assert.deepStrictEqual([a.amount, a.category], [2500, '居家帳單']);
  [a] = one('停車費五十'); assert.deepStrictEqual([a.amount, a.category], [50, '交通出行']);
  [a] = one('買衣服一千五百'); assert.deepStrictEqual([a.note, a.amount, a.category], ['衣服', 1500, '生活購物']);
  [a] = one('公車15'); assert.strictEqual(a.amount, 15);
  [a] = one('醫藥費三百五'); assert.deepStrictEqual([a.note, a.amount, a.category], ['醫藥費', 350, '醫療保健']);
});
test('金額在前', () => { const [a] = one('120 午餐'); assert.deepStrictEqual([a.note, a.amount], ['午餐', 120]); });
test('一次說多筆', () => {
  const r = one('午餐120 捷運30');
  assert.deepStrictEqual(r.map((x) => [x.note, x.amount]), [['午餐', 120], ['捷運', 30]]);
  const r2 = one('早餐五十 咖啡八十五 還有 計程車兩百');
  assert.deepStrictEqual(r2.map((x) => [x.note, x.amount, x.category]), [['早餐', 50, '餐飲美食'], ['咖啡', 85, '餐飲美食'], ['計程車', 200, '交通出行']]);
});
test('日期詞', () => {
  assert.strictEqual(one('昨天晚餐三百五')[0].date, '2026-12-02');
  assert.strictEqual(one('前天超市680')[0].date, '2026-12-01');
  assert.strictEqual(one('午餐120')[0].date, null);
  const [a] = one('11/25 超市 680'); assert.deepStrictEqual([a.date, a.note, a.amount], ['2025-11-25'.replace('2025', '2026'), '超市', 680]);
  const [b] = one('十一月二十五號 加油 九百'); assert.deepStrictEqual([b.date, b.amount], ['2026-11-25', 900]);
});
test('同音字／聽錯字', () => {
  assert.strictEqual(one('五餐一百二')[0].note, '午餐');
  assert.strictEqual(one('結運40')[0].category, '交通出行');
  assert.strictEqual(one('咖啡八十五快')[0].amount, 85);
  assert.strictEqual(one('超是六百八十')[0].category, '生活購物');
});
test('名詞裡的數字不當金額', () => {
  const [a] = one('三明治 80'); assert.deepStrictEqual([a.note, a.amount], ['三明治', 80]);
  const [b] = one('7-11 咖啡 55'); assert.deepStrictEqual([b.note, b.amount, b.category], ['7-ELEVEN 咖啡', 55, '餐飲美食']);
  const [c] = one('咖啡兩杯一百'); assert.deepStrictEqual([c.note, c.amount], ['咖啡兩杯', 100]);
  const [d] = one('星期五晚餐 500'); assert.strictEqual(d.amount, 500);
  const [e] = one('晚餐3個便當150'); assert.strictEqual(e.amount, 150);
});
test('沒有金額 → 錯誤', () => {
  assert.ok(P.parse('午餐', T).error); assert.ok(P.parse('', T).error);
});
test('分類規則', () => {
  const c = P.categorize;
  assert.strictEqual(c('午餐'), '餐飲美食'); assert.strictEqual(c('飲料'), '餐飲美食'); assert.strictEqual(c('餐廳'), '餐飲美食');
  assert.strictEqual(c('捷運'), '交通出行'); assert.strictEqual(c('高鐵'), '交通出行'); assert.strictEqual(c('超市'), '生活購物');
  assert.strictEqual(c('日用品'), '生活購物'); assert.strictEqual(c('電影'), '娛樂休閒'); assert.strictEqual(c('遊戲'), '娛樂休閒');
  assert.strictEqual(c('醫院'), '醫療保健'); assert.strictEqual(c('學費'), '孩子教育'); assert.strictEqual(c('隨便'), '其他支出');
});
test('辨識結果去重（Android 重送）', () => {
  assert.strictEqual(P.srJoin(['午餐120', '午餐120']), '午餐120');
  assert.strictEqual(P.srJoin(['午餐', '午餐120']), '午餐120');
  assert.strictEqual(P.srDedup('午餐120午餐120'), '午餐120');
  assert.strictEqual(P.srJoin(['午餐120', '捷運30']), '午餐120 捷運30');
});
test('多候選挑最像的', () => {
  assert.strictEqual(P.pickAlt(['五山 一百二', '午餐一百二', '午餐 120'], T), '午餐一百二');
  assert.strictEqual(P.pickAlt(['哈囉', '捷運40'], T), '捷運40');
});
test('指令詞', () => {
  assert.ok(P.CONFIRM_RE.test('對')); assert.ok(P.CANCEL_RE.test('取消')); assert.ok(P.UNDO_RE.test('復原'));
});

/* ---------- 擴充分類（家庭帳單、貸款、稅費…） ---------- */
test('指定句子：房屋稅 六千五／房貸 兩萬三／水費 四百五十／保費 一萬兩千', () => {
  let [a] = one('房屋稅 六千五'); assert.deepStrictEqual([a.note, a.amount, a.category], ['房屋稅', 6500, '稅費']);
  [a] = one('房貸 兩萬三'); assert.deepStrictEqual([a.note, a.amount, a.category], ['房貸', 23000, '房貸／房租']);
  [a] = one('水費 四百五十'); assert.deepStrictEqual([a.note, a.amount, a.category], ['水費', 450, '居家帳單']);
  [a] = one('保費 一萬兩千'); assert.deepStrictEqual([a.note, a.amount, a.category], ['保費', 12000, '保險']);
});
test('中文數字（萬／千縮寫與一般寫法）', () => {
  const c = P.cnToInt;
  assert.strictEqual(c('兩萬三千五'), 23500); assert.strictEqual(c('一萬兩千五'), 12500); assert.strictEqual(c('六千五'), 6500);
  assert.strictEqual(c('三萬'), 30000); assert.strictEqual(c('一萬零五百'), 10500); assert.strictEqual(c('一千零五'), 1005);
  assert.strictEqual(c('一百零五'), 105); assert.strictEqual(c('兩萬三千'), 23000); assert.strictEqual(c('十二萬'), 120000);
  assert.strictEqual(c('五萬五'), 55000); assert.strictEqual(c('八千'), 8000); assert.strictEqual(c('九百九十九'), 999);
});
test('千分位逗號不拆成兩筆', () => {
  const r = one('房屋稅 6,500'); assert.strictEqual(r.length, 1); assert.strictEqual(r[0].amount, 6500);
  assert.strictEqual(one('房貸 23,000')[0].amount, 23000);
  assert.strictEqual(one('午餐120，捷運30').length, 2);
});
const CASES = [
  ['房屋稅 6500', '稅費'], ['地價稅 一萬二', '稅費'], ['牌照稅 七千二', '稅費'], ['燃料費 四千三', '稅費'], ['燃料使用費 4800', '稅費'], ['所得稅 三萬', '稅費'], ['健保補充保費 六百', '稅費'], ['公路養管費 4800', '稅費'],
  ['房貸 23000', '房貸／房租'], ['房租 一萬五', '房貸／房租'], ['管理費 兩千五', '房貸／房租'], ['車位費 兩千', '房貸／房租'],
  ['車貸 一萬', '貸款／分期'], ['信貸 八千', '貸款／分期'], ['學貸 三千', '貸款／分期'], ['卡費 兩萬', '貸款／分期'], ['信用卡 一萬二', '貸款／分期'], ['分期 3000', '貸款／分期'],
  ['水費 450', '居家帳單'], ['電費 一千八', '居家帳單'], ['瓦斯 六百', '居家帳單'], ['網路費 599', '居家帳單'], ['電信費 一千', '居家帳單'], ['手機費 八百', '居家帳單'], ['第四台 五百', '居家帳單'], ['手機 999', '居家帳單'],
  ['保費 12000', '保險'], ['車險 一萬五', '保險'], ['機車險 九百', '保險'], ['壽險 三千', '保險'], ['醫療險 兩千', '保險'], ['國民年金 一千', '保險'], ['勞保 九百', '保險'], ['健保費 826', '保險'],
  ['學費 三萬', '孩子教育'], ['安親班 六千', '孩子教育'], ['補習 四千', '孩子教育'], ['才藝 兩千', '孩子教育'], ['幼兒園 八千', '孩子教育'],
  ['看診 150', '醫療保健'], ['掛號費 150', '醫療保健'], ['藥局 兩百', '醫療保健'], ['牙醫 一千', '醫療保健'], ['健檢 三千', '醫療保健'],
  ['紅包 兩千', '人情往來'], ['禮金 兩千兩百', '人情往來'], ['孝親費 一萬', '人情往來'], ['捐款 五百', '人情往來'], ['奠儀 一千', '人情往來'],
  ['寵物飼料 九百', '寵物'], ['貓砂 三百', '寵物'], ['獸醫 兩千', '寵物'],
  ['Netflix 390', '訂閱服務'], ['訂閱 一百五', '訂閱服務'], ['Spotify 149', '訂閱服務'],
  ['午餐 120', '餐飲美食'], ['捷運 40', '交通出行'], ['停車 50', '交通出行'], ['加油 一千', '交通出行'], ['超市 680', '生活購物'], ['尿布 九百', '生活購物'], ['電影 280', '娛樂休閒'],
  ['uber eats 300', '餐飲美食'], ['Uber 250', '交通出行'], ['營養午餐 七百', '孩子教育'], ['隨便 100', '其他支出'],
];
test('分類對照表（' + CASES.length + ' 句）', () => {
  const bad = []; CASES.forEach(([s, cat]) => { const r = P.parse(s, T); if (r.error || r.items[0].category !== cat) bad.push(s + ' → ' + (r.error || r.items[0].category) + '（應為 ' + cat + '）'); });
  assert.deepStrictEqual(bad, []);
});
test('別名正規化', () => {
  assert.strictEqual(one('汽燃費 4800')[0].note, '燃料使用費'); assert.strictEqual(one('房稅 6500')[0].note, '房屋稅'); assert.strictEqual(one('房稅 6500')[0].category, '稅費');
  assert.strictEqual(one('牌稅 七千二')[0].note, '牌照稅'); assert.strictEqual(one('孝親 一萬')[0].note, '孝親費');
});
test('同音／聽錯字（新詞）', () => {
  assert.strictEqual(one('房屋睡六千五')[0].note, '房屋稅'); assert.strictEqual(one('房屋睡六千五')[0].amount, 6500);
  assert.strictEqual(one('地價睡一萬二')[0].category, '稅費'); assert.strictEqual(one('排照稅七千二')[0].note, '牌照稅');
  assert.strictEqual(one('房代兩萬三')[0].category, '房貸／房租'); assert.strictEqual(one('車代一萬')[0].category, '貸款／分期');
  assert.strictEqual(one('寶費一萬兩千')[0].category, '保險'); assert.strictEqual(one('水肺四百五十')[0].category, '居家帳單');
  assert.strictEqual(one('洪包兩千')[0].category, '人情往來'); assert.strictEqual(one('笑親費一萬')[0].category, '人情往來');
  assert.strictEqual(one('卦號費150')[0].category, '醫療保健'); assert.strictEqual(one('安清班六千')[0].category, '孩子教育');
});
test('一次說多筆（帳單）', () => {
  const r = one('水費450 電費一千八 網路費599');
  assert.deepStrictEqual(r.map((x) => [x.note, x.amount, x.category]), [['水費', 450, '居家帳單'], ['電費', 1800, '居家帳單'], ['網路費', 599, '居家帳單']]);
});
test('學習：使用者改過的分類優先', () => {
  const learned = [{ w: '阿嬤', c: '人情往來' }, { w: '蝦皮', c: '寵物' }];
  assert.strictEqual(P.parse('阿嬤 三千', Object.assign({ learned }, T)).items[0].category, '人情往來');
  assert.strictEqual(P.parse('蝦皮 五百', Object.assign({ learned }, T)).items[0].category, '寵物');
  assert.strictEqual(P.parse('蝦皮 五百', T).items[0].category, '生活購物');
  assert.strictEqual(P.categorize('超市', [{ w: '超市', c: '其他支出' }]), '其他支出');
});
test('類別清單完整且舊類別名稱都還在', () => {
  ['餐飲美食', '交通出行', '生活購物', '娛樂休閒', '其他支出'].forEach((n) => assert.ok(P.CATS.includes(n), n));
  assert.strictEqual(P.CATS.length, 15); assert.strictEqual(new Set(P.CATS).size, 15);
  P.RULES.forEach(([c]) => assert.ok(P.CATS.includes(c), c));
});
