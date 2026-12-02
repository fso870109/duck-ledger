/* 家庭記帳 語音／打字解析器（只記支出）
   「午餐 120」「午餐一百二」「超市六百八十」「捷運40」「昨天晚餐三百五」「午餐120 捷運30」
   瀏覽器（window.DuckParser）與 Node（require）共用，沒有任何相依套件。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DuckParser = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const CATS = ['餐飲美食', '交通出行', '生活購物', '娛樂休閒', '其他支出'];
  // 分類規則（先符合先用）。與 ledger-data/README.md、category_rules.json 相同。
  const RULES = [
    ['餐飲美食', ['午餐', '早餐', '晚餐', '宵夜', '早午餐', '下午茶', '點心', '咖啡', '飲料', '便當', '餐', '手搖', '奶茶', '麵', '飯']],
    ['交通出行', ['捷運', '公車', '加油', '油', '停車', '計程車', '高鐵', '悠遊卡', '火車', '台鐵', '客運', 'uber', 'UBER', 'Uber', '過路費', 'etc', 'ETC']],
    ['生活購物', ['超市', '日用品', '全聯', '家樂福', '好市多', 'costco', 'Costco', '衣', '褲', '鞋', '家用', '水電', '電費', '水費', '瓦斯', '蝦皮', '網購']],
    ['娛樂休閒', ['電影', '遊戲', '娛樂', 'KTV', 'ktv', '唱歌', '展覽', '演唱會']],
  ];
  function categorize(note) {
    const t = String(note || '');
    for (const [cat, kws] of RULES) for (const k of kws) if (t.includes(k)) return cat;
    return '其他支出';
  }

  /* ---------- 中文數字 ---------- */
  const CN_D = { 零: 0, 〇: 0, 一: 1, 二: 2, 兩: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  const CN_U = { 十: 10, 百: 100, 千: 1000, 萬: 10000, 万: 10000 };
  function cnToInt(s) {
    if (!s) return NaN;
    // 口語縮寫：一百二＝120、兩千五＝2500、一萬二＝12000
    let m = s.match(/^([一二兩两三四五六七八九])([百千萬万])([一二兩两三四五六七八九])$/);
    if (m) return CN_D[m[1]] * CN_U[m[2]] + (CN_D[m[3]] * CN_U[m[2]]) / 10;
    if (!/[十百千萬万]/.test(s)) { // 一二零 → 120
      let out = '';
      for (const c of s) { if (!(c in CN_D)) return NaN; out += CN_D[c]; }
      return Number(out);
    }
    let total = 0, sec = 0, num = 0;
    for (const c of s) {
      if (c in CN_D) num = CN_D[c];
      else if (c in CN_U) {
        const u = CN_U[c];
        if (u === 10000) { total += (sec + num || 1) * u; sec = 0; }
        else sec += (num || 1) * u;
        num = 0;
      } else return NaN;
    }
    return total + sec + num;
  }

  /* ---------- 聽錯字修正（台灣口音常見混淆） ---------- */
  const VFIX = [
    [/[丹擔担但蛋淡彈]價/g, '單價'],
    [/(\d|[零〇一二兩三四五六七八九十百千萬])\s*[快塊魁]/g, '$1塊'],
    [/塊錢/g, '塊'],
    [/[圓园]/g, '元'],
  ];
  const HOMO = ['午五武舞伍', '餐參蠶殘慘', '咖卡', '啡非飛妃', '捷結截節潔姐', '運雲韻暈', '晚碗', '早棗', '夜葉', '宵消銷小', '飲引印隱', '料廖', '便篇偏', '當檔擋', '超抄吵', '市是事世式', '日一', '用勇永', '品平評拼', '水睡', '電店店墊', '電影', '遊油郵由', '戲系細', '娛魚餘於', '樂勒', '計記既季', '程成城', '車扯', '公工功', '高告糕', '鐵貼', '停挺廷', '油遊由郵', '悠優憂', '加家佳嘉', '全泉', '聯連', '衣一依醫', '家加佳', '麵面', '飯犯範'];
  const HMAP = {};
  HOMO.forEach((g) => { const k = g[0]; for (const c of g) if (!(c in HMAP)) HMAP[c] = k; });
  const hk = (s) => Array.from(s).map((c) => HMAP[c] || c).join('');
  // 常聽到的詞（比對用）
  const VOCAB = ['午餐', '早餐', '晚餐', '宵夜', '早午餐', '下午茶', '咖啡', '飲料', '便當', '捷運', '公車', '加油', '停車', '計程車', '高鐵', '悠遊卡', '超市', '日用品', '水電', '電費', '水費', '瓦斯', '電影', '遊戲', '娛樂', '全聯', '衣服', '家用', '點心', '手搖', '奶茶'];
  function fixHeard(t) {
    if (!t) return t;
    VFIX.forEach(([re, s]) => { t = t.replace(re, s); });
    const V = VOCAB.slice().sort((a, b) => b.length - a.length).map((n) => [n, hk(n)]);
    const chars = Array.from(t);
    const H = chars.map((c) => HMAP[c] || c);
    let out = '';
    let i = 0;
    while (i < chars.length) {
      let hit = null;
      for (const [n, h] of V) {
        const L = Array.from(n).length;
        if (i + L > chars.length) continue;
        if (H.slice(i, i + L).join('') === h) { hit = [n, L]; break; }
      }
      if (hit) { out += hit[0]; i += hit[1]; } else { out += chars[i]; i += 1; }
    }
    return out;
  }

  /* ---------- 日期 ---------- */
  function addDays(ymd, delta) {
    const [y, m, d] = ymd.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d + delta)).toISOString().slice(0, 10);
  }
  function taipeiToday() {
    return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
  }
  const P = '\uE0D0', Q = '\uE0D1', PH = '\uE000';

  /* ---------- 解析 ---------- */
  const CN_NUM_CLS = '零〇一二兩两三四五六七八九十百千萬万';
  const NOT_AMOUNT_AFTER = /^(杯|個|个|份|碗|次|瓶|張|张|件|條|条|包|盒|公斤|斤|公里|km|公分|%|％|人|位|天|日|號|号|月|點|分|秒|小時|歲|樓|層|桶|顆|隻|罐|台|臺)/;
  const FILLER = /^(今天|昨天|前天|大前天|早上|早晨|中午|下午|晚上|剛剛|剛才|我|買了|買|花了|花|吃了|吃|付了|付|刷了|刷|記一下|幫我記|記帳|記|共|總共|一共|大概|大約|約|還有|跟|和|然後|再|的|是|為|在|去|\||\s)+/;
  const TAIL = /(元|塊|共|左右|的|了|\||\s)+$/;

  function parse(raw, opts) {
    opts = opts || {};
    const today = opts.today || taipeiToday();
    const result = { items: [], raw: String(raw || ''), error: null };
    let t = fixHeard(String(raw || ''));
    // 全形數字、貨幣符號
    t = t.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 65248)).replace(/[Ｎ][Ｔ]\$?/g, '');
    t = t.replace(/NT\$?|新台幣|台幣|\$|＄/gi, '').replace(/[，,。；;]/g, ' | ');
    // 保護含數字的店名
    const prot = [];
    t = t.replace(/7\s*[-－]?\s*(?:11|ELEVEN|eleven|Eleven)|7-?11|seven/gi, (m) => { prot.push('7-ELEVEN'); return PH + (prot.length - 1) + PH; });
    // 日期（M/D、M月D日、十一月二十五號）→ 標記
    const dateTok = (y, m, d) => {
      const yy = Number(today.slice(0, 4));
      let dt = `${yy}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      if (dt > today) dt = `${yy - 1}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`; // 未來日期 → 去年
      return P + dt + Q;
    };
    t = t.replace(new RegExp('([' + CN_NUM_CLS + ']{1,3})月([' + CN_NUM_CLS + ']{1,3})[日號号]', 'g'), (m, a, b) => {
      const mm = cnToInt(a), dd = cnToInt(b);
      return mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31 ? dateTok(0, mm, dd) : m;
    });
    t = t.replace(/(\d{1,2})\s*月\s*(\d{1,2})\s*[日號号]?/g, (m, a, b) => (+a >= 1 && +a <= 12 && +b >= 1 && +b <= 31 ? dateTok(0, +a, +b) : m));
    t = t.replace(/(\d{1,2})\s*[\/／]\s*(\d{1,2})(?!\d)/g, (m, a, b) => (+a >= 1 && +a <= 12 && +b >= 1 && +b <= 31 ? dateTok(0, +a, +b) : m));

    // 找金額
    const re = new RegExp(
      '(\\d+(?:\\.\\d+)?)(?:\\s*(?:元|塊|块))?' +
      '|([' + CN_NUM_CLS + ']+)(?:點([零〇一二三四五六七八九]+))?(?=\\s*(?:元|塊|块)|\\s*$|[\\s|、]|還有|跟|和|然後|再|加|\\+)',
      'g'
    );
    const hits = [];
    let m;
    while ((m = re.exec(t)) !== null) {
      const start = m.index, end = start + m[0].length;
      const prev = t.slice(Math.max(0, start - 2), start);
      const after = t.slice(end);
      // 日期標記、店名佔位符裡的數字不是金額
      const before = t.slice(0, start);
      const inTok = (before.lastIndexOf(P) > before.lastIndexOf(Q)) || (before.lastIndexOf(PH) >= 0 && (before.split(PH).length % 2 === 0));
      if (inTok) continue;
      if (m[1] !== undefined) {
        if (/\d$/.test(t.slice(Math.max(0, start - 1), start))) continue;
        if (NOT_AMOUNT_AFTER.test(after) && !/(元|塊|块)$/.test(m[0])) continue;
        const v = Number(m[1]);
        if (v > 0) hits.push({ start, end, amount: v });
      } else {
        if (/(星期|週|周|禮拜|礼拜|第)$/.test(prev)) continue;
        if (!/(元|塊|块)$/.test(m[0]) && NOT_AMOUNT_AFTER.test(after)) continue;
        let v = cnToInt(m[2]);
        if (m[3]) v = parseFloat(String(v) + '.' + Array.from(m[3]).map((c) => CN_D[c]).join(''));
        // 單獨一個「一」「二」…當名詞的一部分（如「一般」）不算：需 ≥2 字或有單位
        if (m[2].length === 1 && !/(元|塊|块)$/.test(m[0]) && !/\s*$/.test(after)) continue;
        if (Number.isFinite(v) && v > 0) hits.push({ start, end, amount: v });
      }
    }
    if (!hits.length) { result.error = '沒聽到金額'; return result; }

    let cursor = 0;
    let stickyDate = null;
    let trailing = t.slice(hits[hits.length - 1].end);
    hits.forEach((h, idx) => {
      let seg = t.slice(cursor, h.start);
      cursor = h.end;
      const dm = seg.match(new RegExp(P + '(\\d{4}-\\d{2}-\\d{2})' + Q));
      if (dm) { stickyDate = dm[1]; seg = seg.replace(new RegExp(P + '\\d{4}-\\d{2}-\\d{2}' + Q, 'g'), ' '); }
      const w = seg.match(/(大前天|前天|昨天|今天)/);
      if (w) stickyDate = addDays(today, { 大前天: -3, 前天: -2, 昨天: -1, 今天: 0 }[w[1]]);
      seg = seg.replace(/(大前天|前天|昨天|今天)/g, ' ');
      result.items.push({ seg, amount: h.amount, date: stickyDate });
    });
    // 「120 午餐」：金額在前、品名在後（只有一筆且前面沒有品名）
    if (result.items.length === 1) {
      const clean0 = result.items[0].seg.replace(FILLER, '').replace(TAIL, '').trim();
      const tr = trailing.replace(new RegExp(P + '\\d{4}-\\d{2}-\\d{2}' + Q, 'g'), ' ').replace(/(大前天|前天|昨天|今天)/g, ' ').replace(FILLER, '').replace(TAIL, '').trim();
      if (!clean0 && tr) result.items[0].seg = tr;
    }
    result.items = result.items
      .map((it) => {
        let note = it.seg.replace(FILLER, '').replace(TAIL, '').trim();
        note = note.replace(new RegExp(PH + '(\\d+)' + PH, 'g'), (mm, i) => prot[+i]);
        note = note.replace(/\s+/g, ' ');
        if (!note) note = '其他';
        if (Array.from(note).length > 20) note = Array.from(note).slice(0, 20).join('');
        const amount = Math.round(it.amount * 100) / 100;
        return { note, amount, category: categorize(note), date: it.date || null };
      })
      .filter((it) => it.amount > 0 && it.amount < 10000000);
    if (!result.items.length) result.error = '沒聽到金額';
    return result;
  }

  /* ---------- 語音辨識結果處理（沿用進銷存 App 的做法） ---------- */
  const srKey = (t) => String(t || '').replace(/[\s，,。、]/g, '');
  function srDedup(t) { const k = srKey(t); const m = k.match(/^(.+?)\1+$/); return m && m[1].length >= 2 ? m[1] : t; }
  function srJoin(arr) {
    let out = '';
    arr.forEach((t) => {
      t = srDedup(String(t || '').trim());
      if (!t) return;
      const a = srKey(out), b = srKey(t);
      if (!a) { out = t; return; }
      if (a.includes(b)) return;
      if (b.startsWith(a)) { out = t; return; }
      out += ' ' + t;
    });
    return srDedup(out);
  }
  function scoreParse(r) {
    if (!r || !r.items || !r.items.length) return -5;
    let s = 0;
    r.items.forEach((it) => {
      s += 2; // 有金額
      if (it.category !== '其他支出') s += 3;
      if (it.note !== '其他') s += 1;
      if (VOCAB.some((v) => it.note.includes(v))) s += 2;
      if (it.amount >= 5000) s -= 1;
    });
    return s;
  }
  /* 多個辨識候選各自解析，挑最像「品項＋金額」的那個 */
  function pickAlt(alts, opts) {
    if (!alts || !alts.length) return '';
    if (alts.length === 1) return alts[0];
    let best = alts[0], bs = -1e9;
    alts.forEach((a, i) => {
      let sc;
      try { sc = scoreParse(parse(a, opts)) - i * 0.1; } catch (e) { sc = -1e9; }
      if (sc > bs) { bs = sc; best = a; }
    });
    return best;
  }
  const CONFIRM_RE = /^(對|好|好的|確定|確認|存檔|儲存|沒錯|ok|OK|Ok)$/;
  const CANCEL_RE = /^(取消|不要|錯了|不對|算了)$/;
  const UNDO_RE = /^(復原|還原|撤銷|刪掉|刪除|刪掉上一筆|刪除上一筆)$/;

  return { CATS, RULES, categorize, cnToInt, fixHeard, parse, pickAlt, scoreParse, srKey, srDedup, srJoin, addDays, taipeiToday, CONFIRM_RE, CANCEL_RE, UNDO_RE };
});
