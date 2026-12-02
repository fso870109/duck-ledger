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
  [a] = one('水電費兩千五'); assert.deepStrictEqual([a.amount, a.category], [2500, '生活購物']);
  [a] = one('停車費五十'); assert.deepStrictEqual([a.amount, a.category], [50, '交通出行']);
  [a] = one('買衣服一千五百'); assert.deepStrictEqual([a.note, a.amount, a.category], ['衣服', 1500, '生活購物']);
  [a] = one('公車15'); assert.strictEqual(a.amount, 15);
  [a] = one('醫藥費三百五'); assert.deepStrictEqual([a.note, a.amount, a.category], ['醫藥費', 350, '其他支出']);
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
  assert.strictEqual(c('醫院'), '其他支出'); assert.strictEqual(c('學費'), '其他支出');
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
