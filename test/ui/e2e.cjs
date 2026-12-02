// 端到端 UI 測試：本機伺服器（記憶體儲存）＋兩個瀏覽器 context ＋ 假的語音辨識／語音合成
// 執行：node test/ui/e2e.cjs   （需要 playwright 與 /usr/bin/google-chrome）
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright-core');
const PORT = Number(process.env.E2E_PORT || 18791), REMOTE = process.env.E2E_BASE || '', BASE = REMOTE || 'http://127.0.0.1:' + PORT;
const ENV = Object.assign({}, process.env, { PORT: String(PORT), SYNC_SECRET: 'e2e-secret' }); delete ENV.REDIS_URL;
let srv;
const startSrv = () => new Promise((res) => { if (REMOTE) return res(); srv = spawn('node', [path.join(__dirname, '../../server.js')], { env: ENV, stdio: ['ignore', 'pipe', 'inherit'] }); srv.stdout.on('data', (d) => { if (String(d).includes('listening')) res(); }); });
const stopSrv = () => new Promise((res) => { if (REMOTE || !srv) return res(); srv.on('exit', res); srv.kill(); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✖', m); } };

const FAKE = `
window.__speech = { queue: [], started: 0 }; document.addEventListener('pointerdown', ()=>{ window.__speech.gesture = true; }, true);
class FakeSR { constructor(){ this.lang=''; } start(){ window.__speech.started++; const self=this; if(window.__speech.denyAuto && !window.__speech.gesture){ setTimeout(()=>{ self.onerror&&self.onerror({error:'not-allowed'}); self.onend&&self.onend(); },40); return; } setTimeout(()=>{ if(self.aborted) return; const next=window.__speech.queue.shift(); if(next){ const alts=next.map(t=>({transcript:t,confidence:.9})); const r=Object.assign(alts,{isFinal:true}); const list=Object.assign([r],{}); self.onresult&&self.onresult({results:list,resultIndex:0}); } setTimeout(()=>{ self.onend&&self.onend(); }, 120); }, 350); } abort(){ this.aborted=true; this.onend=null; } stop(){ this.aborted=true; const f=this.onend; this.onend=null; f&&f(); } }
window.webkitSpeechRecognition = FakeSR; window.SpeechRecognition = FakeSR;
window.__spoken=[];
window.SpeechSynthesisUtterance = function(t){ this.text=t; };
Object.defineProperty(window,'speechSynthesis',{value:{speak(u){ window.__spoken.push(u.text); setTimeout(()=>u.onend&&u.onend(),150); },cancel(){}},configurable:true});
`;

(async () => {
  await startSrv();
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const mk = async () => { const c = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 }); await c.addInitScript(FAKE); const p = await c.newPage(); p.on('pageerror', (e) => { fail++; console.log('  ✖ pageerror', e.message); }); return p; };
  const A = await mk(); await A.goto(BASE + '/');
  console.log('A：首次開啟、建立房間');
  await A.waitForSelector('#sheet.show');
  ok(await A.locator('#sheet').innerText().then((t) => t.includes('歡迎使用小鴨記帳本')), '顯示歡迎畫面');
  await A.fill('#wn', '老公'); await A.click('[data-act=wcreate]');
  await A.waitForSelector('.codebox', { timeout: 8000 });
  const code = (await A.locator('.codebox').innerText()).replace(/[^A-Z0-9]/g, '');
  ok(code.length === 12, '取得房間代碼（' + code.length + ' 碼）');
  ok(await A.locator('#qrc').count() === 1, '顯示 QR');
  console.log('B：用邀請連結加入');
  const B = await mk(); await B.goto(BASE + '/?room=' + code);
  await B.waitForSelector('#jgo'); await B.fill('#wn', '老婆'); await B.click('#jgo');
  await B.waitForFunction(() => window.__duck.S.room, null, { timeout: 8000 });
  ok(true, 'B 加入成功'); await sleep(500);
  ok((await B.evaluate(() => location.search)) === '', '邀請參數已從網址移除');

  console.log('打字記帳 A → B 即時同步');
  await A.click('[data-act=tab][data-v=home]'); await A.click('[data-act=type]'); await A.fill('#qt', '午餐 120'); await A.keyboard.press('Enter');
  await B.click('[data-act=tab][data-v=home]');
  await B.waitForFunction(() => document.body.innerText.includes('午餐') && document.body.innerText.includes('- $120'), null, { timeout: 8000 });
  ok(true, 'B 看到「午餐 - $120」'); 
  ok(await B.evaluate(() => Object.values(window.__duck.S.entries)[0].by) === '老公', '標記記錄者=老公');

  console.log('語音記帳 B（自動儲存）→ A 同步');
  await B.evaluate(() => { window.__speech.queue.push(['五是六百八十', '超市六百八十', '超是 680']); });
  await B.click('[data-act=voice]'); await B.waitForSelector('.vp', { timeout: 5000 });
  const noteVal = await B.inputValue('.vp[data-k=note]'); const amtVal = await B.inputValue('.vp[data-k=amount]');
  ok(noteVal === '超市' && amtVal === '680', '多候選挑到「超市 680」（得到 ' + noteVal + ' ' + amtVal + '）');
  ok((await B.evaluate(() => window.__spoken)).some((t) => t.includes('超市') && t.includes('680')), '有念出讀回確認');
  const t0 = Date.now(); await B.waitForFunction(() => !document.querySelector('#sheet.show'), null, { timeout: 9000 });
  ok(Date.now() - t0 > 1500, '約 3 秒後自動儲存（等了 ' + (Date.now() - t0) + 'ms）');
  await A.waitForFunction(() => document.body.innerText.includes('超市'), null, { timeout: 8000 }); ok(true, 'A 看到「超市」');
  ok(await A.evaluate(() => Object.values(window.__duck.S.entries).find((e) => e.n === '超市').c) === '生活購物', '自動分類：生活購物');

  console.log('語音：說「對」立刻存、「取消」不存、復原');
  await B.evaluate(() => { window.__speech.queue.push(['捷運四十'], ['對']); });
  await B.click('[data-act=voice]'); await B.waitForSelector('.vp', { timeout: 5000 });
  await B.waitForFunction(() => !document.querySelector('#sheet.show'), null, { timeout: 5000 });
  ok(await B.evaluate(() => Object.values(window.__duck.S.entries).some((e) => e.n === '捷運' && e.a === 40 && e.c === '交通出行')), '「對」→ 已存「捷運 40」');
  const nBefore = await B.evaluate(() => Object.values(window.__duck.S.entries).filter((e) => !e.x).length);
  await B.evaluate(() => { window.__speech.queue.push(['午餐五十'], ['取消']); });
  await B.click('[data-act=voice]'); await B.waitForSelector('.vp', { timeout: 5000 });
  await B.waitForFunction(() => !document.querySelector('#sheet.show'), null, { timeout: 5000 });
  ok(await B.evaluate(() => Object.values(window.__duck.S.entries).filter((e) => !e.x).length) === nBefore, '「取消」→ 沒有新增');
  console.log('語音：連續聆聽＋「復原」');
  await B.evaluate(() => { window.__duck.S.set.cont = true; window.__duck.S.set.auto = 0; window.__speech.queue.push(['咖啡八十五塊'], ['對'], ['復原']); });
  await B.click('[data-act=voice]'); await B.waitForSelector('.vp', { timeout: 5000 });
  await B.waitForFunction(() => Object.values(window.__duck.S.entries).some((e) => e.n === '咖啡' && !e.x), null, { timeout: 6000 }); ok(true, '連續模式：「咖啡 85」已存，沒有關閉面板');
  ok(await B.locator('#micbig').count() === 1, '存完回到聆聽狀態');
  await B.waitForFunction(() => !Object.values(window.__duck.S.entries).some((e) => e.n === '咖啡' && !e.x), null, { timeout: 8000 }); ok(true, '說「復原」→ 咖啡已刪除');
  await B.click('[data-act=close]'); await B.evaluate(() => { window.__duck.S.set.cont = false; window.__duck.S.set.auto = 3; });

  console.log('編輯／刪除 同步');
  await A.click('[data-act=tab][data-v=records]'); await A.locator('.lrow', { hasText: '午餐' }).first().click(); await A.waitForSelector('#ea');
  await A.fill('#ea', '150'); await A.click('#esave');
  await B.click('[data-act=tab][data-v=records]');
  await B.waitForFunction(() => document.body.innerText.includes('- $150'), null, { timeout: 8000 }); ok(true, '編輯金額 → B 看到 $150');
  await A.locator('.lrow', { hasText: '超市' }).first().click(); await A.waitForSelector('#edel'); await A.click('#edel');
  try { await B.waitForFunction(() => !document.querySelector('#app').innerText.includes('超市'), null, { timeout: 8000 }); ok(true, '刪除 → B 的列表消失'); } catch (e) { console.log(JSON.stringify(await A.evaluate(() => ({ e: Object.values(window.__duck.S.entries), d: window.__duck.S.dirty, ui: window.__duck.ui }))), JSON.stringify(await B.evaluate(() => ({ e: Object.values(window.__duck.S.entries), d: window.__duck.S.dirty, s: window.__duck.S.since }))), await B.evaluate(() => document.body.innerText)); throw e; }

  console.log('新分類：說「房屋稅 六千五」等句子 → 正確分類');
  const typeIt = async (P, txt) => { try { await P.click('[data-act=type]', { timeout: 4000 }); } catch (e) { console.log('SHEET:', await P.evaluate(() => document.querySelector('#sheet').className + ' | ' + document.querySelector('#sheet').innerText)); throw e; } await P.fill('#qt', txt); await P.keyboard.press('Enter'); };
  for (const [txt, note, amt, cat] of [['房屋稅 六千五', '房屋稅', 6500, '稅費'], ['房貸 兩萬三', '房貸', 23000, '房貸／房租'], ['水費 四百五十', '水費', 450, '居家帳單'], ['保費 一萬兩千', '保費', 12000, '保險']]) {
    await typeIt(A, txt);
    await B.waitForFunction((n) => Object.values(window.__duck.S.entries).some((e) => e.n === n && !e.x), note, { timeout: 8000 });
    const e = await B.evaluate((n) => Object.values(window.__duck.S.entries).find((e) => e.n === n && !e.x), note);
    ok(e.a === amt && e.c === cat, `「${txt}」→ ${note} ${amt} ${cat}（B 端同步看到）`);
  }
  console.log('自訂品項 → 改分類 → 系統記住（全家共用）');
  await typeIt(A, '小明家 500');
  await A.waitForFunction(() => Object.values(window.__duck.S.entries).some((e) => e.n === '小明家'), null, { timeout: 5000 });
  ok(await A.evaluate(() => Object.values(window.__duck.S.entries).find((e) => e.n === '小明家').c) === '其他支出', '未知品項先歸「其他支出」');
  await A.click('[data-act=tab][data-v=records]'); await A.locator('.lrow', { hasText: '小明家' }).first().click(); await A.waitForSelector('#ea');
  await A.locator('#ec [data-cat=人情往來]').click(); await A.click('#esave');
  await B.waitForFunction(() => Object.values(window.__duck.S.docs || {}).some((d) => !d.x && /^k_/.test(d.id)), null, { timeout: 8000 });
  ok(true, 'B 收到同步的分類記憶');
  await typeIt(B, '小明家 300');
  await B.waitForFunction(() => Object.values(window.__duck.S.entries).some((e) => e.n === '小明家' && e.a === 300), null, { timeout: 5000 });
  ok(await B.evaluate(() => Object.values(window.__duck.S.entries).find((e) => e.n === '小明家' && e.a === 300).c) === '人情往來', 'B 下次輸入「小明家」自動歸「人情往來」');

  console.log('固定支出：建立 → 首頁提醒 → 已繳 → 提醒消失 → 兩台同步');
  await A.click('[data-act=tab][data-v=me]'); await A.click('[data-act=tab][data-v=fixed]'); await A.waitForSelector('.srow');
  ok(await A.locator('.srow').count() >= 8, '建議範本列表顯示（' + await A.locator('.srow').count() + ' 筆）');
  ok(await A.locator('.srow', { hasText: '房屋稅' }).innerText().then((t) => t.includes('已查證')), '房屋稅：已查證期間');
  ok(await A.locator('.srow', { hasText: '房貸' }).first().innerText().then((t) => t.includes('請自行確認')), '房貸：請自行確認（未預設）');
  await A.click('[data-act=tpl-new]'); await A.waitForSelector('#tn');
  const day = await A.evaluate(() => new Date().getDate());
  await A.fill('#tn', '管理費'); await A.fill('#ta', '2500'); await A.selectOption('#tc', '居家帳單'); await A.selectOption('#tf', 'm'); await A.fill('#td', String(day)); await A.fill('#tl', '3'); await A.click('#tsave');
  await A.waitForFunction(() => document.body.innerText.includes('待繳提醒') && document.body.innerText.includes('今天到期'), null, { timeout: 5000 });
  ok(true, '今天到期 → 顯示在待繳提醒');
  await B.waitForFunction(() => Object.values(window.__duck.S.docs || {}).some((d) => !d.x && /^r_/.test(d.id)), null, { timeout: 8000 }); ok(true, 'B 也收到這個固定支出');
  await A.click('[data-act=tab][data-v=home]'); await A.waitForSelector('.duecard');
  ok(await A.locator('.duecard').count() === 1, '首頁出現提醒卡');
  await A.locator('.duecard [data-act=paid]').first().click(); await A.waitForSelector('#psave'); await A.click('#psave');
  await B.waitForFunction(() => Object.values(window.__duck.S.entries).some((e) => e.n === '管理費' && e.a === 2500 && e.rt && e.dd && !e.x), null, { timeout: 8000 });
  const pe = await B.evaluate(() => Object.values(window.__duck.S.entries).find((e) => e.n === '管理費'));
  ok(pe.c === '居家帳單' && pe.rt.startsWith('r_') && /^\d{4}-\d\d-\d\d$/.test(pe.dd), '已繳 → 記了「管理費 2500 居家帳單」，帶 rt/dd，B 同步看到');
  await A.waitForFunction(() => !document.querySelector('.duecard'), null, { timeout: 5000 }); ok(true, '已繳後 A 的提醒消失');
  await B.click('[data-act=tab][data-v=home]'); await sleep(300);
  ok(await B.locator('.duecard').count() === 0, 'B 的提醒也消失');

  console.log('舊版資料（舊分類、沒有範本欄位）→ 直接可用');
  const Cc = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await Cc.addInitScript(() => { if (!localStorage.getItem('duck.ledger.v1')) { const dd = (() => { const n = new Date(); return n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0') + '-' + String(n.getDate()).padStart(2, '0'); })(); localStorage.setItem('duck.ledger.v1', JSON.stringify({ room: null, name: '', welcomed: true, since: 0, dirty: {}, set: {}, entries: { o1: { id: 'o1', a: 120, c: '餐飲美食', n: '午餐', d: dd, t: '12:00', u: 1 }, o2: { id: 'o2', a: 300, c: '娛樂休閒', n: '電影', d: dd, t: '13:00', u: 2 }, o3: { id: 'o3', a: 99, c: '不存在的分類', n: '怪', d: dd, t: '14:00', u: 3 } } })); } });
  const C = await Cc.newPage(); let cerr = 0; C.on('pageerror', () => cerr++); await C.goto(BASE + '/'); await C.waitForFunction(() => document.body.innerText.includes('本月總支出'));
  ok(cerr === 0 && (await C.locator('body').innerText()).includes('$519'), '舊資料載入、總額 $519 正確、沒有錯誤');
  await C.click('[data-act=tab][data-v=records]'); ok((await C.locator('body').innerText()).includes('午餐') && (await C.locator('body').innerText()).includes('怪'), '舊記錄（含未知分類）都顯示');
  await Cc.close();

  console.log('一句話記多筆：打字（清楚的直接存、不確定的先確認）');
  const cntE = (P) => P.evaluate(() => Object.values(window.__duck.S.entries).filter((e) => !e.x).length);
  const hasE = (P, n, a) => P.evaluate(([n, a]) => Object.values(window.__duck.S.entries).some((e) => !e.x && e.n === n && e.a === a), [n, a]);
  await A.click('[data-act=tab][data-v=home]');
  await typeIt(A, '早餐 50 豆漿 三十 還有 蛋餅 四十');
  await A.waitForFunction(() => Object.values(window.__duck.S.entries).filter((e) => !e.x && ['早餐', '豆漿', '蛋餅'].includes(e.n)).length === 3, null, { timeout: 5000 });
  ok(true, '「早餐 50 豆漿 三十 還有 蛋餅 四十」→ 一次記 3 筆');
  await B.waitForFunction(() => Object.values(window.__duck.S.entries).filter((e) => !e.x && ['早餐', '豆漿', '蛋餅'].includes(e.n)).length === 3, null, { timeout: 8000 }); ok(true, 'B 同步看到 3 筆');
  const n0 = await cntE(A);
  await typeIt(A, '午餐 120 咖啡');
  await A.waitForSelector('.warnbox', { timeout: 3000 });
  ok(await cntE(A) === n0, '有品項沒金額 → 不存，顯示確認畫面');
  ok((await A.locator('.warnbox').innerText()).includes('咖啡'), '警告指出「咖啡」沒有金額');
  ok(await A.locator('.pv').count() === 2, '列出 2 列（午餐 120、咖啡 待填）');
  await A.waitForTimeout(3600); ok(await A.locator('.warnbox').count() === 1 && await cntE(A) === n0, '等超過 3 秒也不會自動存');
  await A.locator('.vp[data-k=amount]').nth(1).fill('65'); await A.click('[data-act=vsave]');
  await A.waitForFunction(() => Object.values(window.__duck.S.entries).some((e) => !e.x && e.n === '咖啡' && e.a === 65), null, { timeout: 4000 });
  ok(await hasE(A, '午餐', 120) && await cntE(A) === n0 + 2, '補上金額後存下 2 筆');

  console.log('一句話記多筆：語音（讀回清單、逐筆刪除、不確定不自動存）');
  await A.evaluate(() => { window.__duck.S.set.auto = 0; window.__speech.queue.push(['午餐一百二咖啡六十捷運四十']); });
  await A.click('[data-act=voice]'); await A.waitForSelector('.vp', { timeout: 5000 });
  ok(await A.locator('.vp[data-k=note]').count() === 3, '一句話拆成 3 列');
  ok((await A.evaluate(() => window.__spoken)).some((t) => t.includes('一共 3 筆') && t.includes('午餐，120元') && t.includes('捷運，40元')), '讀回整份清單');
  await A.locator('[data-act=vdel]').nth(1).click();
  ok(await A.locator('.vp[data-k=note]').count() === 2, '✕ 刪掉中間那筆（咖啡）');
  const n1 = await cntE(A); await A.click('[data-act=vsave]');
  await A.waitForFunction((n) => Object.values(window.__duck.S.entries).filter((e) => !e.x).length === n + 2, n1, { timeout: 4000 }); ok(true, '儲存剩下的 2 筆');
  await A.evaluate(() => { window.__duck.S.set.auto = 3; window.__speech.queue.push(['麵包五十 牛奶']); });
  const n2 = await cntE(A);
  await A.click('[data-act=voice]'); try { await A.waitForSelector('.warnbox', { timeout: 5000 }); } catch (e) { console.log('DBG', await A.evaluate(() => JSON.stringify({ v: { a: window.__duck.V.active, s: window.__duck.V.state, m: window.__duck.V.msg, h: window.__duck.V.heard, e: window.__duck.V.err }, t: document.querySelector('#sheet').innerText }))); throw e; }
  await A.waitForTimeout(4200);
  ok(await A.locator('.warnbox').count() === 1 && await cntE(A) === n2, '語音有品項沒金額 → 3 秒倒數不會自動存');
  await A.click('[data-act=vcancel]'); ok(await cntE(A) === n2, '取消 → 沒有新增');

  console.log('常用品項一鍵記');
  await A.click('[data-act=tab][data-v=home]');
  for (let i = 0; i < 2; i++) { await typeIt(A, '咖啡 60'); await sleep(250); }
  await A.waitForSelector('.qa[data-k=咖啡]', { timeout: 4000 });
  ok(await A.locator('.qa[data-k=咖啡]').innerText().then((t) => t.includes('$60')), '常用品項出現「咖啡 $60」');
  const nq = await cntE(A);
  await A.click('.qa[data-k=咖啡]');
  await A.waitForFunction((n) => Object.values(window.__duck.S.entries).filter((e) => !e.x).length === n + 1, nq, { timeout: 3000 });
  ok(await A.locator('.qa.done').count() === 1, '點一下立刻記下，並出現打勾的視覺回饋');
  ok(await A.locator('#toastbox').innerText().then((t) => t.includes('已記：咖啡') && t.includes('復原')), '顯示 3 秒復原提示');
  await B.waitForFunction((n) => Object.values(window.__duck.S.entries).filter((e) => !e.x).length === n + 1, nq, { timeout: 8000 }); ok(true, 'B 同步看到');
  await A.click('#tact'); await A.waitForFunction((n) => Object.values(window.__duck.S.entries).filter((e) => !e.x).length === n, nq, { timeout: 3000 }); ok(true, '按「復原」→ 刪掉剛記的');
  await A.waitForTimeout(900);
  // 長按調整金額
  const box = await A.locator('.qa[data-k=咖啡]').boundingBox();
  await A.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await A.mouse.down(); await A.waitForTimeout(750); await A.mouse.up();
  await A.waitForSelector('#kp', { timeout: 3000 }); ok(true, '長按 → 開金額鍵盤');
  await A.click('[data-kp="⌫"]'); await A.click('[data-kp="⌫"]'); await A.click('[data-kp="9"]'); await A.click('[data-kp="0"]'); await A.check('#qdef'); await A.click('#qgo');
  await A.waitForFunction(() => Object.values(window.__duck.S.entries).some((e) => !e.x && e.n === '咖啡' && e.a === 90), null, { timeout: 3000 }); ok(true, '改成 90 記一筆（這次）');
  await A.waitForTimeout(500);
  ok(await A.locator('.qa[data-k=咖啡]').innerText().then((t) => t.includes('$90')), '勾「以後當預設」→ 按鈕變 $90');
  await B.waitForFunction(() => document.querySelector('.qa[data-k=咖啡]') && document.querySelector('.qa[data-k=咖啡]').innerText.includes('$90'), null, { timeout: 8000 }); ok(true, 'B 的按鈕也同步變 $90（設定全房間共用）');
  // 置頂／隱藏
  await A.click('.qa[data-k=咖啡] .qe'); await A.waitForSelector('#qhide'); await A.click('#qhide');
  await A.waitForFunction(() => !document.querySelector('.qa[data-k=咖啡]'), null, { timeout: 3000 }); ok(true, '從首頁隱藏「咖啡」');
  await B.waitForFunction(() => !document.querySelector('.qa[data-k=咖啡]'), null, { timeout: 8000 }); ok(true, 'B 也看不到（同步）');
  await A.click('[data-act=qa-manage]'); await A.click('[data-act=qa-show]'); await A.click('[data-act=close]');
  await A.waitForSelector('.qa[data-k=咖啡]', { timeout: 3000 }); ok(true, '「已隱藏」可恢復顯示');
  // 空狀態：全新單機裝置
  const Dc = await browser.newContext({ viewport: { width: 390, height: 844 } }); await Dc.addInitScript(FAKE);
  const D = await Dc.newPage(); await D.goto(BASE + '/'); await D.waitForSelector('[data-act=solo]'); await D.click('[data-act=solo]'); await D.waitForTimeout(400);
  ok(await D.locator('.qa').count() === 4 && (await D.locator('.quick').innerText()).includes('午餐') && (await D.locator('.quick').innerText()).includes('輸入金額'), '沒有歷史 → 只顯示 4 顆起手式（午餐／咖啡／捷運／超市），沒有預設金額');
  await D.click('.qa[data-k=捷運]'); await D.waitForSelector('#kp'); for (const k of ['5', '5']) await D.click(`[data-kp="${k}"]`); await D.click('#qgo');
  await D.waitForFunction(() => Object.values(window.__duck.S.entries).some((e) => e.n === '捷運' && e.a === 55 && e.c === '交通出行'), null, { timeout: 3000 }); ok(true, '起手式 → 金額鍵盤 → 記「捷運 55」');
  await Dc.close();

  console.log('打開就直接聽（?voice=1、桌面圖示、被擋時的「開始講」、LINE）');
  const LS = await A.evaluate(() => localStorage.getItem('duck.ledger.v1'));
  const clone = async (extra, url, ua) => {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 }, userAgent: ua });
    await c.addInitScript(FAKE); await c.addInitScript((ls) => { if (!localStorage.getItem('duck.ledger.v1')) localStorage.setItem('duck.ledger.v1', ls); }, LS);
    if (extra) await c.addInitScript(extra);
    const p = await c.newPage(); p.on('pageerror', (e) => { fail++; console.log('  ✖ pageerror', e.message); }); await p.goto(BASE + url); return { c, p };
  };
  { // ?voice=1
    const { c, p } = await clone(() => { window.__speech.queue.push(['麵包五十 牛奶三十']); }, '/?voice=1');
    await p.waitForSelector('.vp', { timeout: 6000 }); ok(true, '?voice=1 → 自動開始聽，直接進入讀回清單');
    ok(await p.locator('.vp[data-k=note]').count() === 2 && !(await p.evaluate(() => location.search)), '2 筆；網址參數已清掉');
    const t0 = Date.now(); await p.waitForFunction(() => !document.querySelector('#sheet.show'), null, { timeout: 9000 });
    ok(Date.now() - t0 > 1800 && await hasE(p, '牛奶', 30), '約 3 秒倒數後自動存下 2 筆（等了 ' + (Date.now() - t0) + 'ms）');
    await c.close();
  }
  { // 桌面圖示（standalone）＋設定開啟
    const SA = () => { const mm = window.matchMedia.bind(window); window.matchMedia = (q) => (/standalone/.test(q) ? { matches: true, media: q, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} } : mm(q)); window.__speech.queue.push(['橘子八十']); };
    const { c, p } = await clone(SA, '/');
    await p.waitForSelector('.vp', { timeout: 6000 }); ok(true, '從桌面圖示（standalone）開啟 + 「開啟即聽」預設開 → 自動聽');
    await p.click('[data-act=vcancel]'); await c.close();
    const LS2 = JSON.parse(LS); LS2.set = Object.assign(LS2.set || {}, { listen: false });
    const c2 = await browser.newContext({ viewport: { width: 390, height: 844 } }); await c2.addInitScript(FAKE); await c2.addInitScript((ls) => { localStorage.setItem('duck.ledger.v1', ls); }, JSON.stringify(LS2)); await c2.addInitScript(SA);
    const p2 = await c2.newPage(); await p2.goto(BASE + '/'); await p2.waitForTimeout(2200);
    ok(!(await p2.evaluate(() => window.__duck.V ? window.__duck.V.active : false)) && await p2.locator('.vp').count() === 0 && await p2.locator('#micbig').count() === 0, '「開啟即聽」關掉 → 從桌面圖示開啟不會自動聽');
    await c2.close();
  }
  { // 被瀏覽器擋住（需要手勢）→ 大大的「開始講」
    const { c, p } = await clone(() => { window.__speech.denyAuto = true; window.__speech.queue.push(['橘子八十']); }, '/?voice=1');
    try { await p.waitForSelector('.btn.big', { timeout: 6000 }); } catch (e) { console.log('DBG', await p.evaluate(() => JSON.stringify({ v: { a: window.__duck.V.active, s: window.__duck.V.state, m: window.__duck.V.msg, e: window.__duck.V.err, au: window.__duck.V.auto, us: window.__duck.V.userStarted }, ua: navigator.userActivation && navigator.userActivation.isActive, t: document.querySelector('#sheet').innerText }))); throw e; }
    const tx = await p.locator('#sheet').innerText(); ok(tx.includes('開始講') && tx.includes('點一下') && tx.includes('🎤'), '自動被擋 → 顯示「開始講」＋原因＋鍵盤 🎤 提示');
    await p.click('.btn.big'); await p.waitForSelector('.vp', { timeout: 5000 }); ok(true, '按「開始講」→ 開始辨識，進入讀回');
    await p.click('[data-act=vcancel]'); await c.close();
  }
  { // LINE 內建瀏覽器
    const { c, p } = await clone(() => {}, '/?voice=1', 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Line/14.0.0');
    await p.waitForFunction(() => document.querySelector('#sheet.show') && document.querySelector('#sheet').innerText.includes('LINE'), null, { timeout: 5000 });
    ok((await p.locator('#sheet').innerText()).includes('Safari') && (await p.locator('#sheet').innerText()).includes('聽寫'), 'LINE 內建瀏覽器 → 說明要換 Safari／Chrome，並提示鍵盤 🎤 聽寫');
    await c.close();
  }

  console.log('動態效果（沿用拍賣場的 press-flash／長按填滿／換頁／對方寫入閃爍／復原條）');
  await A.click('[data-act=tab][data-v=home]'); await A.waitForSelector('.qa');
  await sleep(2600);
  const tilePos = await A.locator('.qa').first().boundingBox();
  await A.mouse.move(tilePos.x + 20, tilePos.y + 20); await A.mouse.down();
  await A.waitForTimeout(120);
  ok(await A.locator('.press-flash').count() >= 1, '按下去出現金色光暈（press-flash）');
  ok(await A.locator('.qa.holding').count() === 1, '按住時按鈕開始由左到右填滿（hold-btn holding）');
  await A.mouse.up(); await A.waitForTimeout(500);
  ok(await A.locator('.press-flash').count() === 0, '放開後光暈淡出並移除');
  ok(await A.locator('.qa.holding').count() === 0, '提早放開 → 填滿取消、不會開啟調整');
  await A.evaluate(() => { document.__vt = 0; const o = document.startViewTransition && document.startViewTransition.bind(document); if (o) document.startViewTransition = (f) => { document.__vt++; return o(f); }; });
  await A.click('[data-act=tab][data-v=records]'); await A.waitForSelector('.search');
  ok(await A.evaluate(() => !document.startViewTransition || document.__vt === 1), '換頁走 View Transition（淡入＋微滑）');
  await A.click('[data-act=tab][data-v=home]'); await A.waitForSelector('.qa');
  const nFlash = await B.evaluate(() => 0);
  await typeIt(A, '鴨鴨測試 77');
  await B.waitForFunction(() => document.querySelector('.lrow.remote-flash'), null, { timeout: 8000 }).catch(() => {});
  await B.click('[data-act=tab][data-v=records]');
  await typeIt(A, '閃爍測試 88');
  try { await B.waitForSelector('.lrow.remote-flash', { timeout: 8000 }); ok(true, 'A 記一筆 → B 的列表那一列閃一下（remote-flash）'); } catch (e) { ok(false, 'B 沒看到 remote-flash'); }
  await A.click('[data-act=tab][data-v=records]'); await A.waitForSelector('.lrow');
  await A.locator('.lrow', { hasText: '鴨鴨測試' }).first().click(); await A.waitForSelector('#edel'); await A.click('#edel'); await sleep(300);
  await A.locator('.lrow', { hasText: '閃爍測試' }).first().click(); await A.waitForSelector('#edel'); await A.click('#edel');
  ok(await A.evaluate(() => { const t = document.querySelector('.toast.has-action'); return !!t && getComputedStyle(t).backgroundColor === 'rgb(255, 212, 59)' && t.querySelector('button').innerText === '復原'; }), '「復原」提示是又大又亮的黃色條（拍賣場樣式、小鴨黃）');
  await A.click('[data-act=tab][data-v=home]'); await A.waitForSelector('.qa');
  // 減少動態效果：不放光暈、換頁直接切
  const Rc = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' }); await Rc.addInitScript(FAKE);
  await Rc.addInitScript((ls) => { localStorage.setItem('duck.ledger.v1', ls); }, JSON.stringify({ room: null, name: '', welcomed: true, since: 0, dirty: {}, set: {}, entries: {} }));
  const R = await Rc.newPage(); await R.goto(BASE + '/'); await R.waitForSelector('.quick');
  const rb = await R.locator('.qa').first().boundingBox(); await R.mouse.move(rb.x + 10, rb.y + 10); await R.mouse.down(); await R.waitForTimeout(100);
  ok(await R.locator('.press-flash').count() === 0, '「減少動態效果」開啟 → 不放按下光暈'); await R.mouse.up(); await Rc.close();

  if (!REMOTE) {
  console.log('伺服器資料遺失（模擬免費方案重啟）→ 自動補回');
  await stopSrv(); await startSrv(); await sleep(300);
  await A.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await A.click('[data-act=type]'); await A.fill('#qt', '加油 一千二'); await A.keyboard.press('Enter');
  await B.waitForFunction(() => Object.values(window.__duck.S.entries).some((e) => e.n === '加油' && e.a === 1200), null, { timeout: 40000 });
  ok(true, '重啟後仍同步新記錄');
  const cnt = await B.evaluate(() => Object.values(window.__duck.S.entries).filter((e) => !e.x).length);
  const cntA = await A.evaluate(() => Object.values(window.__duck.S.entries).filter((e) => !e.x).length);
  ok(cnt === cntA && cnt >= 3, '兩台資料一致（各 ' + cnt + '/' + cntA + ' 筆），舊資料已重新上傳');
  const res = await (await fetch(BASE + '/api/sync', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + (await A.evaluate(() => window.__duck.S.room.token)) }, body: JSON.stringify({ rid: await A.evaluate(() => window.__duck.S.room.rid), did: await A.evaluate(() => window.__duck.S.room.did), since: 0, changes: [] }) })).json();
  ok(res.changes.filter((e) => !e.x).length === cnt, '伺服器上的筆數 = ' + cnt);
  }

  await browser.close(); await stopSrv();
  console.log(`\n${pass} 通過，${fail} 失敗`); process.exit(fail ? 1 : 0);
})().catch(async (e) => { console.error(e); await stopSrv(); process.exit(1); });
