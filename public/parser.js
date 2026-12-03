/* 家庭記帳 語音／打字解析器（只記支出）
   「午餐 120」「午餐一百二」「超市六百八十」「捷運40」「昨天晚餐三百五」「午餐120 捷運30」
   瀏覽器（window.DuckParser）與 Node（require）共用，沒有任何相依套件。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DuckParser = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const CATS = ['餐飲美食', '交通出行', '生活購物', '居家帳單', '房貸／房租', '貸款／分期', '稅費', '保險', '孩子教育', '醫療保健', '娛樂休閒', '人情往來', '寵物', '訂閱服務', '其他支出'];
  // 分類規則：由上到下，先符合者先用（比較具體的類別排前面）。與 ledger-data/README.md 相同。
  const RULES = [
    ['稅費', ['房屋稅', '地價稅', '牌照稅', '燃料稅', '燃料費', '燃料使用費', '養管費', '公路養護', '所得稅', '綜所稅', '報稅', '補充保費', '二代健保', '契稅', '印花稅', '土地增值稅', '遺產稅', '贈與稅', '滯納金', '稅金', '稅費', '繳稅', '稅']],
    ['房貸／房租', ['房貸', '房屋貸款', '房租', '租金', '租屋', '管理費', '管委會', '車位費', '車位']],
    ['貸款／分期', ['車貸', '機車貸', '信貸', '學貸', '就學貸款', '助學貸款', '貸款', '卡費', '信用卡', '刷卡費', '卡債', '分期', '循環利息', '還款', '利息']],
    ['居家帳單', ['水費', '電費', '瓦斯', '水電', '電信', '網路', '寬頻', '光世代', '第四台', '有線電視', '電話費', '市話', '手機費', '手機月租', '行動電話', '帳單', '自來水', '台電', '中華電信', '遠傳', '台灣大哥大', '台哥大', '垃圾費']],
    ['保險', ['保費', '保險', '壽險', '醫療險', '車險', '機車險', '強制險', '任意險', '產險', '意外險', '旅平險', '國民年金', '國保', '勞保', '勞健保', '健保費', '團保', '保單']],
    ['孩子教育', ['學費', '學雜費', '註冊', '安親', '補習', '才藝', '課後', '幼兒園', '幼稚園', '托嬰', '托育', '保母', '家教', '營隊', '教材', '課本', '代辦費', '營養午餐']],
    ['寵物', ['寵物', '貓砂', '貓糧', '狗糧', '飼料', '獸醫', '動物醫院', '貓咪', '狗狗', '毛小孩', '罐罐', '貓罐', '狗罐', '貓']],
    ['醫療保健', ['看診', '掛號', '藥', '醫院', '診所', '門診', '牙醫', '洗牙', '看醫生', '醫藥', '醫療', '健檢', '眼科', '中醫', '針灸', '復健', '住院', '急診', '疫苗', '保健', '維他命', '部分負擔', '醫師', '物理治療']],
    ['人情往來', ['紅包', '禮金', '孝親', '孝敬', '奠儀', '白包', '喜帖', '捐款', '捐', '贊助', '婚禮', '喜酒', '滿月', '送禮', '賀禮', '禮物', '生日禮', '份子錢', '紅白', '回禮', '伴手禮']],
    ['訂閱服務', ['訂閱', 'netflix', 'spotify', 'youtube', 'icloud', 'disney', 'chatgpt', 'apple music', 'google one', 'hbo', 'prime', '串流', '會員費', '年費', '月費', 'kkbox', 'line音樂', 'app store']],
    ['娛樂休閒', ['電影', '遊戲', '娛樂', 'ktv', '唱歌', '展覽', '演唱會', '健身', '運動', '打球', '保齡球', '高爾夫', '游泳', '旅遊', '旅行', '住宿', '飯店', '民宿', '機票', '露營', '按摩', 'spa', '泡湯', '樂園', '門票', '桌遊', '網咖']],
    ['交通出行', ['捷運', '公車', '加油', '油錢', '油資', '汽油', '柴油', '停車', '計程車', '高鐵', '悠遊卡', '火車', '台鐵', '客運', 'uber', '過路費', 'etc', 'etag', '保養', '洗車', '驗車', '修車', '輪胎', '機油', 'ubike', 'youbike', '租車']],
    ['餐飲美食', ['午餐', '早餐', '晚餐', '宵夜', '早午餐', '下午茶', '點心', '咖啡', '飲料', '便當', '餐', '手搖', '奶茶', '麵', '飯', '吃', '火鍋', '小吃', '早點', '外送']],
    ['生活購物', ['超市', '日用品', '全聯', '家樂福', '好市多', 'costco', '衣', '褲', '鞋', '家用', '家電', '蝦皮', '網購', 'momo', 'pchome', '買菜', '菜市場', '市場', '雜貨', '洗衣', '清潔用品', '衛生紙', '尿布', '奶粉', '嬰兒', '玩具', '書', '美妝', '化妝品', '理髮', '剪髮', '美髮', '家具', 'ikea', '五金', '文具']],
  ];
  // 單字／短詞只有「整句剛好等於」才算（避免誤判，例如「手機」可能是買手機）
  const EXACT = { 油: '交通出行', 手機: '居家帳單', 健保: '保險', 房: '房貸／房租', 車: '交通出行' };
  // 先判斷的特例（含有 uber 字樣但其實是外送）
  const PRE = [['餐飲美食', ['uber eats', 'ubereats', 'foodpanda', '外送']]];
  // 別名 → 正式品項名（整句完全相同才換）
  const ALIAS = { 汽燃費: '燃料使用費', 燃料費: '燃料使用費', 汽車燃料費: '燃料使用費', 養管費: '公路養管費', 房子稅: '房屋稅', 房稅: '房屋稅', 土地稅: '地價稅', 車牌稅: '牌照稅', 牌稅: '牌照稅', 手機帳單: '手機費', 電話帳單: '電信費', 網路帳單: '網路費', 保險費: '保費', 信用卡費: '卡費', 刷卡費: '卡費', 孝親: '孝親費', 管委會費: '管理費', 水電費: '水電費' };
  const lc = (x) => String(x || '').toLowerCase();
  function categorize(note, learned) {
    const t = String(note || '').trim(); const l = lc(t);
    if (learned && learned.length) { // 使用者改過分類的詞：最長的優先
      let best = null;
      for (const r of learned) { const w = lc(r.w); if (w && (l === w || l.includes(w)) && (!best || w.length > lc(best.w).length)) best = r; }
      if (best) return best.c;
    }
    if (EXACT[t]) return EXACT[t];
    for (const [cat, kws] of PRE) for (const k of kws) if (l.includes(k)) return cat;
    for (const [cat, kws] of RULES) for (const k of kws) if (l.includes(k)) return cat;
    return '其他支出';
  }

  /* ---------- 中文數字 ---------- */
  const CN_D = { 零: 0, 〇: 0, 一: 1, 二: 2, 兩: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  const CN_U = { 十: 10, 百: 100, 千: 1000, 萬: 10000, 万: 10000 };
  function cnToInt(s) {
    if (!s) return NaN;
    if (!/[十百千萬万]/.test(s)) { // 一二零 → 120
      let out = '';
      for (const c of s) { if (!(c in CN_D)) return NaN; out += CN_D[c]; }
      return Number(out);
    }
    let total = 0, sec = 0, num = 0, lastUnit = 0, prevWasUnit = false;
    const chars = Array.from(s);
    for (let i = 0; i < chars.length; i++) {
      const c = chars[i];
      if (c in CN_D) {
        num = CN_D[c];
        // 口語縮寫：一百二＝120、六千五＝6500、兩萬三＝23000、兩萬三千五＝23500（結尾單一數字接在百／千／萬後面）
        if (i === chars.length - 1 && prevWasUnit && lastUnit >= 100 && c !== '零' && c !== '〇') { sec += (num * lastUnit) / 10; num = 0; }
        prevWasUnit = false;
      } else if (c in CN_U) {
        const u = CN_U[c];
        if (u === 10000) { total += (sec + num || 1) * u; sec = 0; } else sec += (num || 1) * u;
        num = 0; lastUnit = u; prevWasUnit = true;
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
  // 同音／近音字群（只在「整個詞」都對得上時才換成正確詞）
  const HOMO = ['午五武舞伍', '餐參蠶殘慘', '咖卡', '啡非飛妃', '捷結截節潔姐', '運雲韻暈', '晚碗', '早棗', '宵消銷小', '飲引印隱', '便篇偏', '當檔擋', '超抄吵', '市是事世式', '用勇永', '品平評拼', '水睡', '電店墊', '遊油郵由', '戲系細', '娛魚餘於', '樂勒', '計記既季', '程成城', '公工功', '高告糕', '鐵貼', '停挺廷', '悠優憂', '加家佳嘉', '全泉', '聯連', '衣依醫', '麵面',
    '稅睡歲說', '房防仿', '屋烏', '地第弟', '價家假嫁架', '牌排派', '照招', '燃然', '費肺沸肥', '貸代待袋帶戴', '車扯', '信新心', '卡咖', '保寶飽堡', '險顯', '學雪', '親青清輕', '補布', '習洗席', '掛卦', '號好浩', '看砍', '診珍針真陣', '紅洪宏虹', '包胞', '孝笑校效', '禮李里裡理', '金今巾', '訂定', '閱越悅', '寵蟲', '瓦華', '斯思司私', '管館', '理里', '網往', '路陸', '租組', '安案', '藥要'];
  const HMAP = {}; // 字 → 所屬的字群（一個字可屬於多個群）
  HOMO.forEach((g, gi) => { for (const c of g) (HMAP[c] = HMAP[c] || []).push(gi); });
  const sameSound = (a, b) => a === b || (HMAP[a] && HMAP[b] && HMAP[a].some((x) => HMAP[b].includes(x)));
  // 常聽到的詞（比對用）
  const VOCAB = ['午餐', '早餐', '晚餐', '宵夜', '早午餐', '下午茶', '咖啡', '飲料', '便當', '捷運', '公車', '加油', '停車', '計程車', '高鐵', '悠遊卡', '超市', '日用品', '水電', '電費', '水費', '瓦斯', '電影', '遊戲', '娛樂', '全聯', '衣服', '家用', '點心', '手搖', '奶茶',
    '房屋稅', '地價稅', '牌照稅', '燃料費', '燃料使用費', '所得稅', '房貸', '房租', '車貸', '信貸', '學貸', '卡費', '管理費', '電信費', '網路費', '保費', '壽險', '車險', '學費', '安親', '補習', '才藝', '看診', '掛號', '藥局', '紅包', '禮金', '孝親', '孝親費', '寵物', '訂閱', '第四台', '手機費', '保險', '稅金'];
  const VSORT = VOCAB.slice().sort((x, y) => y.length - x.length).map((n) => Array.from(n));
  function fixHeard(t) {
    if (!t) return t;
    VFIX.forEach(([re, s]) => { t = t.replace(re, s); });
    const chars = Array.from(t);
    let out = ''; let i = 0;
    while (i < chars.length) {
      let hit = null;
      for (const n of VSORT) {
        if (i + n.length > chars.length) continue;
        let ok = true;
        for (let j = 0; j < n.length; j++) if (!sameSound(chars[i + j], n[j])) { ok = false; break; }
        if (ok) { hit = n; break; }
      }
      if (hit) { out += hit.join(''); i += hit.length; } else { out += chars[i]; i += 1; }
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
  const FILLER = /^(今天|昨天|前天|大前天|早上|早晨|中午|下午|晚上|剛剛|剛才|我|買了|買|花了|花|吃了|吃|付了|付|刷了|刷|記一下|幫我記|記帳|記|共|總共|一共|大概|大約|約|還有|以及|另外|外加|跟|和|及|與|然後|再|\+|＋|、|&|的|是|為|在|去|\||\s)+/;
  const TAIL = /(元|塊|共|左右|的|了|\||\s)+$/;

  function parseCore(raw, opts) {
    opts = opts || {};
    const today = opts.today || taipeiToday();
    const result = { items: [], raw: String(raw || ''), error: null };
    let t = fixHeard(String(raw || ''));
    // 全形數字、貨幣符號
    t = t.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 65248)).replace(/[Ｎ][Ｔ]\$?/g, '');
    t = t.replace(/(\d),(?=\d{3}(?!\d))/g, '$1');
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
      '|([' + CN_NUM_CLS + ']+)(?:點([零〇一二三四五六七八九]+))?(?![' + CN_NUM_CLS + '])',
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
        const unit = /(元|塊|块)$/.test(m[0]);
        if (!unit && NOT_AMOUNT_AFTER.test(after)) continue;
        // 中文數字後面直接接字（沒有空格的語音結果，如「午餐一百二咖啡六十」）：要像金額才算
        const strictEnd = /^(\s|\||、|$|還有|跟|和|然後|再|加|\+|元|塊|块)/.test(after);
        if (!strictEnd && !unit && !(m[2].length >= 2 && /[十百千萬万]/.test(m[2]))) continue;
        let v = cnToInt(m[2]);
        if (m[3]) v = parseFloat(String(v) + '.' + Array.from(m[3]).map((c) => CN_D[c]).join(''));
        // 單獨一個「一」「二」…當名詞的一部分（如「一般」）不算：需 ≥2 字或有單位
        if (m[2].length === 1 && !unit && !strictEnd) continue;
        if (Number.isFinite(v) && v > 0) hits.push({ start, end, amount: v });
      }
    }
    if (!hits.length) { result.error = '沒聽到金額'; return result; }

    let cursor = 0;
    let stickyDate = null;
    let trailing = t.slice(hits[hits.length - 1].end);
    const warn = [];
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
    // 「…共 110」：合計金額若等於前面各筆總和就當作合計（不重複記）；不相符就請使用者確認
    if (result.items.length >= 2) {
      const last = result.items[result.items.length - 1];
      if (/^[\s|]*(共|總共|一共|合計|總計|總額|加起來|一起)/.test(last.seg)) {
        const sum = result.items.slice(0, -1).reduce((a, x) => a + x.amount, 0);
        if (Math.abs(sum - last.amount) < 0.005) { result.items.pop(); result.total = sum; } else warn.push({ type: 'total', text: '最後的「共 ' + last.amount + '」跟前面加起來 ' + sum + ' 不一樣' });
      }
    }
    // 最後一個金額後面還有字（有品項沒有金額，如「午餐 120 咖啡」）
    if (!(hits.length === 1 && !t.slice(0, hits[0].start).replace(new RegExp(P + '\\d{4}-\\d{2}-\\d{2}' + Q, 'g'), ' ').replace(FILLER, '').replace(TAIL, '').trim())) {
      const tr2 = trailing.replace(new RegExp(P + '\\d{4}-\\d{2}-\\d{2}' + Q, 'g'), ' ').replace(/(大前天|前天|昨天|今天)/g, ' ').replace(FILLER, '').replace(TAIL, '').trim();
      if (tr2 && /[A-Za-z0-9\u4e00-\u9fff]/.test(tr2)) warn.push({ type: 'noamount', note: tr2.replace(/\s+/g, ' ').slice(0, 20), text: '「' + tr2.replace(/\s+/g, ' ') + '」沒有金額' });
    }
    result.items = result.items
      .map((it) => {
        let note = it.seg.replace(FILLER, '').replace(TAIL, '').trim();
        note = note.replace(new RegExp(PH + '(\\d+)' + PH, 'g'), (mm, i) => prot[+i]);
        note = note.replace(/\s+/g, ' ');
        if (!note) note = '其他';
        if (ALIAS[note]) note = ALIAS[note];
        if (Array.from(note).length > 20) note = Array.from(note).slice(0, 20).join('');
        const amount = Math.round(it.amount * 100) / 100;
        return { note, amount, category: categorize(note, opts.learned), date: it.date || null };
      })
      .filter((it) => it.amount > 0 && it.amount < 10000000);
    if (!result.items.length) { result.error = '沒聽到金額'; return result; }
    // 不確定的地方：不要自動儲存，交給使用者確認
    const multi = result.items.length >= 2;
    result.items.forEach((it, i) => {
      const w = [];
      if (multi && it.note === '其他') w.push({ type: 'noname', text: '第 ' + (i + 1) + ' 筆 $' + it.amount + ' 沒有品項' });
      const toks = it.note.split(/\s+/).filter((x) => x.length >= 2 && categorize(x) !== '其他支出');
      if (it.note.indexOf(' ') > 0 && toks.length >= 2) w.push({ type: 'multiword', text: '「' + it.note + '」像是兩個品項，其中有沒有漏掉金額？' });
      const pv = result.items[i - 1];
      if (pv && pv.note === it.note && pv.amount === it.amount) w.push({ type: 'dup', text: '「' + it.note + ' ' + it.amount + '」連續出現兩次' });
      if (it.amount >= 500000) w.push({ type: 'big', text: '「' + it.note + '」金額 ' + it.amount + ' 很大' });
      if (w.length) { it.warn = w.map((x) => x.type); w.forEach((x) => warn.push(x)); }
    });
    result.warn = warn; result.uncertain = warn.length > 0;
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

  /* 標籤：輸入裡的 #公司 #旅遊 不是品名也不是金額——先拿掉，記帳時接在品名後面（「午餐 #公司」） */
  const TAG_RE = /[#＃]([^\s#＃,，。;；|、]{1,12})/g;
  const tagsOf = (n) => { const out = []; String(n || '').replace(TAG_RE, (m, t) => { if (out.indexOf(t) < 0) out.push(t); return m; }); return out; };
  const baseName = (n) => String(n || '').replace(TAG_RE, ' ').replace(/\s+/g, ' ').trim();
  function parse(raw, opts) {
    const tags = []; const text = String(raw || '').replace(TAG_RE, (m, t) => { if (tags.indexOf(t) < 0) tags.push(t); return ' '; });
    const r = parseCore(tags.length ? text : raw, opts);
    if (tags.length && r.items) r.items.forEach((i) => { const suf = tags.map((t) => ' #' + t).join(''); i.note = (String(i.note || '').slice(0, Math.max(1, 40 - suf.length)) + suf).trim(); i.tags = tags.slice(); });
    return r;
  }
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

  return { parseMulti: parse, tagsOf, baseName, TAG_RE, CATS, RULES, EXACT, ALIAS, categorize, cnToInt, fixHeard, parse, pickAlt, scoreParse, srKey, srDedup, srJoin, addDays, taipeiToday, CONFIRM_RE, CANCEL_RE, UNDO_RE };
});
