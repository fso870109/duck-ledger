const test = require('node:test');
const assert = require('node:assert');
const R = require('../public/recur.js');
const T = (o) => Object.assign({ id: 'r_t1', n: '房貸', c: '房貸／房租', f: 'm', d: 5, on: true, lead: 7 }, o);

test('每月／每年／每季／每雙月 的到期日', () => {
  assert.deepStrictEqual(R.occurrences(T({ d: 31 }), '2026-01-01', '2026-04-30'), ['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
  assert.deepStrictEqual(R.occurrences(T({ f: 'y', m: 5, d: 31 }), '2025-01-01', '2027-12-31'), ['2025-05-31', '2026-05-31', '2027-05-31']);
  assert.deepStrictEqual(R.occurrences(T({ f: 'q', m: 2, d: 10 }), '2026-01-01', '2026-12-31'), ['2026-02-10', '2026-05-10', '2026-08-10', '2026-11-10']);
  assert.deepStrictEqual(R.occurrences(T({ f: 'b', m: 2, d: 20 }), '2026-01-01', '2026-07-31'), ['2026-02-20', '2026-04-20', '2026-06-20']);
  assert.deepStrictEqual(R.occurrences(T({ f: 'b', m: 1, d: 20 }), '2026-01-01', '2026-07-31'), ['2026-01-20', '2026-03-20', '2026-05-20', '2026-07-20']);
});
test('未設定週期的範本不會產生提醒', () => {
  assert.strictEqual(R.valid({ f: null, d: null }), false); assert.strictEqual(R.valid({ f: 'y', d: 31, m: null }), false);
  assert.deepStrictEqual(R.dueList([T({ f: null, d: null })], [], '2026-12-03'), []);
});
test('提醒：提前天數、逾期、已繳、略過、建立日之前不補', () => {
  const t = T({ d: 10, lead: 7, s: '2026-01-01' });
  const dec = (today) => R.dueList([t], [], today).filter((x) => x.due === '2026-12-10').length;
  assert.strictEqual(dec('2026-12-02'), 0); // lead=7：12/03 起才提醒 12/10
  assert.strictEqual(dec('2026-12-03'), 1);
  assert.strictEqual(R.dueList([t], [], '2026-11-30').filter((x) => x.due === '2026-12-10').length, 0);
  const l = R.dueList([t], [], '2026-12-15'); assert.ok(l.some((x) => x.due === '2026-12-10' && x.overdue));
  // 已繳（明確標記）
  assert.ok(!R.dueList([t], [{ id: 'e1', d: '2026-12-09', n: '房貸', a: 23000, rt: 'r_t1', dd: '2026-12-10' }], '2026-12-08').some((x) => x.due === '2026-12-10'));
  // 已繳（聊天打了「房貸 23000」，品名相符且在期限附近）
  assert.ok(!R.dueList([t], [{ id: 'e2', d: '2026-12-08', n: '房貸', a: 23000 }], '2026-12-08').some((x) => x.due === '2026-12-10'));
  // 別的月份的房貸不會抵這一期
  assert.ok(R.dueList([t], [{ id: 'e3', d: '2026-10-08', n: '房貸', a: 23000 }], '2026-12-08').some((x) => x.due === '2026-12-10'));
  // 略過
  assert.ok(!R.dueList([Object.assign({}, t, { sk: ['2026-12-10'] })], [], '2026-12-08').some((x) => x.due === '2026-12-10'));
  // 建立日之後才開始算（不補以前的）
  assert.strictEqual(R.dueList([Object.assign({}, t, { s: '2026-12-05' })], [], '2026-12-08').filter((x) => x.due < '2026-12-05').length, 0);
  // 已刪除的記錄不算已繳
  assert.ok(R.dueList([t], [{ id: 'e4', d: '2026-12-08', n: '房貸', a: 1, x: 1 }], '2026-12-08').some((x) => x.due === '2026-12-10'));
});
test('建議範本：已查證的稅費有日期、未查證的留空；不預填金額', () => {
  const by = Object.fromEntries(R.SUGGESTED.map((s) => [s.key, s]));
  assert.deepStrictEqual([by['house-tax'].f, by['house-tax'].m, by['house-tax'].d], ['y', 5, 31]);
  assert.deepStrictEqual([by['land-tax'].f, by['land-tax'].m, by['land-tax'].d], ['y', 11, 30]);
  assert.deepStrictEqual([by['license-tax'].f, by['license-tax'].m, by['license-tax'].d], ['y', 4, 30]);
  assert.deepStrictEqual([by['fuel-fee'].f, by['fuel-fee'].m, by['fuel-fee'].d], ['y', 7, 31]);
  assert.strictEqual(by.water.f, 'b'); assert.strictEqual(by.electric.f, 'b'); assert.strictEqual(by.water.m, null);
  ['mortgage', 'internet', 'phone', 'mgmt', 'insurance', 'gas'].forEach((k) => assert.strictEqual(by[k].d, null, k));
  R.SUGGESTED.forEach((s) => assert.ok(!('a' in s), s.key + ' 不可預填金額'));
  ['house-tax', 'land-tax', 'license-tax', 'fuel-fee', 'income-tax', 'water', 'electric'].forEach((k) => assert.ok(by[k].src, k + ' 要有來源'));
});
