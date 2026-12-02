// 一句話記多筆：拆句、中文數字、連接詞、不確定情況
const test = require('node:test');
const assert = require('node:assert');
const P = require('../public/parser.js');
const T = { today: '2026-12-03' };
const flat = (s) => { const r = P.parse(s, T); return r.error ? 'ERR:' + r.error : r.items.map((i) => i.note + ':' + i.amount).join('|'); };
const sure = (s) => { const r = P.parse(s, T); assert.ok(!r.error, s); assert.ok(!r.uncertain, s + ' 不該不確定：' + JSON.stringify(r.warn)); return r; };

test('阿拉伯數字、空格分隔', () => {
  assert.strictEqual(flat('午餐 120 咖啡 60 捷運 40'), '午餐:120|咖啡:60|捷運:40');
  assert.strictEqual(flat('早餐50 咖啡85'), '早餐:50|咖啡:85');
  sure('午餐 120 咖啡 60 捷運 40');
});
test('中文數字（含沒有空格的語音結果）', () => {
  assert.strictEqual(flat('午餐一百二 咖啡六十 捷運四十'), '午餐:120|咖啡:60|捷運:40');
  assert.strictEqual(flat('午餐一百二咖啡六十捷運四十'), '午餐:120|咖啡:60|捷運:40');
  assert.strictEqual(flat('午餐一百二十咖啡六十'), '午餐:120|咖啡:60');
  assert.strictEqual(flat('加油一千兩百停車六十'), '加油:1200|停車:60');
  sure('午餐一百二咖啡六十捷運四十');
});
test('大額與稅費', () => {
  assert.strictEqual(flat('房屋稅 六千五 水費 四百五'), '房屋稅:6500|水費:450');
  assert.strictEqual(flat('房貸兩萬三房屋稅六千五'), '房貸:23000|房屋稅:6500');
  const r = sure('房屋稅 六千五 水費 四百五');
  assert.deepStrictEqual(r.items.map((i) => i.category), ['稅費', '居家帳單']);
});
test('單筆照舊：午餐 120、120 午餐', () => {
  assert.strictEqual(flat('午餐 120'), '午餐:120'); sure('午餐 120');
  assert.strictEqual(flat('120 午餐'), '午餐:120'); sure('120 午餐');
});
test('數字寫法：三百五十、一千兩百、四百五十', () => {
  assert.strictEqual(flat('午餐三百五十'), '午餐:350');
  assert.strictEqual(flat('便當一千兩百'), '便當:1200');
  assert.strictEqual(flat('水費 四百五十 超市 三百五十'), '水費:450|超市:350');
  assert.strictEqual(flat('咖啡 一千兩百 午餐 三百五十'), '咖啡:1200|午餐:350');
});
test('連接詞：還有、然後、跟、和、加號、頓號', () => {
  assert.strictEqual(flat('午餐120還有咖啡60然後捷運40'), '午餐:120|咖啡:60|捷運:40');
  assert.strictEqual(flat('午餐一百二跟咖啡六十和捷運四十'), '午餐:120|咖啡:60|捷運:40');
  assert.strictEqual(flat('午餐一百二還有咖啡六十還有捷運四十'), '午餐:120|咖啡:60|捷運:40');
  assert.strictEqual(flat('午餐 120 + 咖啡 60'), '午餐:120|咖啡:60');
  assert.strictEqual(flat('午餐 120、咖啡 60、捷運 40'), '午餐:120|咖啡:60|捷運:40');
});
test('日期詞套用到後面的各筆；品名裡的中文字不被當成金額', () => {
  const r = P.parse('昨天午餐120咖啡60', T); assert.deepStrictEqual(r.items.map((i) => i.date), ['2026-12-02', '2026-12-02']);
  assert.strictEqual(flat('三明治 50 十全大補湯 500'), '三明治:50|十全大補湯:500');
  assert.strictEqual(flat('買了三杯咖啡一百八'), '三杯咖啡:180');
});
test('有品項沒有金額 → 不確定（不自動存），並指出是哪個', () => {
  let r = P.parse('午餐 120 咖啡', T); assert.strictEqual(r.items.length, 1); assert.ok(r.uncertain); assert.strictEqual(r.warn[0].type, 'noamount'); assert.strictEqual(r.warn[0].note, '咖啡');
  r = P.parse('午餐 120 咖啡 60 房貸', T); assert.strictEqual(r.items.length, 2); assert.ok(r.uncertain); assert.strictEqual(r.warn[0].note, '房貸');
  r = P.parse('咖啡 兩百五 午餐', T); assert.ok(r.uncertain); assert.strictEqual(r.warn[0].note, '午餐');
});
test('兩個品項只有一個金額（午餐 咖啡 60）→ 不確定', () => {
  const r = P.parse('午餐 咖啡 60', T); assert.ok(r.uncertain); assert.strictEqual(r.warn[0].type, 'multiword');
});
test('沒有品名的金額、重複的整筆、合計', () => {
  let r = P.parse('咖啡 85 85', T); assert.ok(r.uncertain); assert.ok(r.warn.some((w) => w.type === 'noname'));
  r = P.parse('午餐 一百 二十', T); assert.ok(r.uncertain);
  r = P.parse('便當 80 飲料 30 共 110', T); assert.ok(!r.uncertain); assert.strictEqual(r.items.length, 2); assert.strictEqual(r.total, 110);
  r = P.parse('便當 80 飲料 30 共 120', T); assert.ok(r.uncertain); assert.ok(r.warn.some((w) => w.type === 'total'));
  r = P.parse('咖啡 60 咖啡 60', T); assert.ok(r.uncertain); assert.ok(r.warn.some((w) => w.type === 'dup'));
});
test('單獨一個數字、沒有金額', () => {
  let r = P.parse('三百五十', T); assert.strictEqual(r.items.length, 1); assert.strictEqual(r.items[0].amount, 350); assert.ok(!r.uncertain);
  r = P.parse('午餐 咖啡', T); assert.ok(r.error);
});
test('分類與學習記憶照常套用在每一筆', () => {
  const learned = [{ w: '小花', c: '寵物' }];
  const r = P.parse('小花 100 午餐 120', { ...T, learned });
  assert.deepStrictEqual(r.items.map((i) => i.category), ['寵物', '餐飲美食']);
});
test('Android 重複送出同一句：srJoin 去重後仍是正確的多筆', () => {
  const t = P.srJoin(['午餐一百二咖啡六十', '午餐一百二咖啡六十']);
  assert.strictEqual(flat(t), '午餐:120|咖啡:60');
  assert.strictEqual(flat(P.srJoin(['午餐一百二', '午餐一百二咖啡六十'])), '午餐:120|咖啡:60');
});
