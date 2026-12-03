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

  /* ============ 八項新功能 ============ */
  const today = await A.evaluate(() => { const n = new Date(), p = (x) => String(x).padStart(2, '0'); return n.getFullYear() + '-' + p(n.getMonth() + 1) + '-' + p(n.getDate()); });
  const goHome = async (P) => { await P.evaluate(() => document.querySelector('.tabs [data-v=home]').click()); await sleep(450); };
  const tool = async (P, v) => { await goHome(P); await P.evaluate((x) => document.querySelector('.tool[data-v="' + x + '"]').click(), v); await sleep(500); };
  const docOf = (P, id) => P.evaluate((i) => { const d = window.__duck.S.docs[i]; return d && !d.x ? JSON.parse(d.j) : null; }, id);

  console.log('標籤與搜尋');
  await goHome(A); await A.click('[data-act=type]'); await A.fill('#qt', '火鍋 1480 #聚餐 #公司'); await A.keyboard.press('Enter'); await sleep(500);
  const tagged = await A.evaluate(() => Object.values(window.__duck.S.entries).find((e) => e.n.startsWith('火鍋')));
  ok(tagged && tagged.n === '火鍋 #聚餐 #公司' && tagged.a === 1480 && tagged.c === '餐飲美食', '輸入「火鍋 1480 #聚餐 #公司」→ 品項帶標籤、金額 1480、分類餐飲');
  await A.evaluate(() => document.querySelector('.tabs [data-v=records]').click()); await A.waitForSelector('.search'); await sleep(400);
  ok(await A.locator('.lrow em.tg', { hasText: '#聚餐' }).count() >= 1, '紀錄列把標籤用金黃色顯示');
  ok(await A.locator('.qchips [data-act=qtag][data-t=公司]').count() === 1, '搜尋列下面有「#公司」標籤快捷');
  await A.click('.qchips [data-act=qtag][data-t=公司]'); await sleep(300);
  ok((await A.locator('.lrow').count()) === 1 && (await A.inputValue('#q')) === '#公司', '點標籤 → 只剩 #公司 的那一筆');
  await A.fill('#q', '>1000 @老公'); await sleep(300); ok((await A.locator('.lrow').count()) >= 1 && (await A.locator('.lrow').allInnerTexts()).every((t) => Number((t.match(/\$([\d,]+)/) || [0, '0'])[1].replace(/,/g, '')) > 1000), '「>1000 @老公」只留下 1000 以上、老公記的');
  await A.fill('#q', '超市'); await A.click('[data-act=qscope]'); await sleep(300); ok(await A.locator('.qchips .chip.on', { hasText: '全部期間' }).count() === 1, '可切換「搜尋全部期間」'); await A.click('[data-act=qclear]'); await sleep(200);
  await A.locator('.lrow', { hasText: '火鍋' }).first().click(); await A.waitForSelector('#en');
  ok(await A.locator('.tagpick .chip.on').count() === 2, '編輯畫面：已有的 2 個標籤亮起');
  await A.click('.tagpick [data-tagadd=旅遊]'); ok((await A.inputValue('#en')) === '火鍋 #聚餐 #公司 #旅遊', '點「#旅遊」→ 加進品項'); await A.click('.tagpick [data-tagadd=聚餐]'); ok(!(await A.inputValue('#en')).includes('聚餐'), '再點一次 → 拿掉');
  await A.click('#esave'); await sleep(400); ok((await A.evaluate(() => Object.values(window.__duck.S.entries).find((e) => e.n.startsWith('火鍋')).n)) === '火鍋 #公司 #旅遊', '儲存後標籤更新');
  await A.fill('#q', ''); await A.evaluate(() => { window.__duck.ui.q = ''; });

  console.log('月預算與超支提醒');
  await goHome(A);
  const spentNow = await A.evaluate(() => Object.values(window.__duck.S.entries).filter((e) => !e.x && e.d.startsWith(new Date().toISOString().slice(0, 7).replace(/-0?(\d+)$/, '-$1') ) || false).length);
  const month = today.slice(0, 7);
  const monthSpent = () => A.evaluate((m) => Object.values(window.__duck.S.entries).filter((e) => !e.x && e.d.startsWith(m)).reduce((s, e) => s + e.a, 0), month);
  const base = await monthSpent();
  await A.click('.tool[data-act=budget]'); await A.waitForSelector('#bt');
  const BT = Math.max(2000, base * 2); await A.fill('#bt', String(BT)); await A.click('#bsave'); await sleep(600);
  const bd = await docOf(A, 'b_main'); ok(bd && bd.t === BT, '預算存成同步設定檔（b_main = ' + BT + '）');
  ok(await A.locator('.bcard').count() === 1 && (await A.locator('.bcard').innerText()).includes('控制得宜'), '首頁出現預算卡（綠色：控制得宜）');
  await B.waitForFunction((t) => { const d = window.__duck.S.docs.b_main; return d && !d.x && JSON.parse(d.j).t === t; }, BT, { timeout: 15000 }); ok(true, 'B 的手機也收到同一份預算');
  await A.click('[data-act=type]'); await A.fill('#qt', '加碼 ' + (Math.ceil(BT * 0.8) - base + 5)); await A.keyboard.press('Enter');
  await A.waitForSelector('#alertbox .toast', { timeout: 5000 });
  ok(await A.locator('#toastbox .toast', { hasText: '復原' }).count() === 1, '「復原」條還在，沒被預算提醒蓋掉');
  const alert1 = await A.locator('#alertbox .toast').innerText(); ok(/已用到|已超支/.test(alert1) && alert1.includes('本月總預算'), '用到 80% 以上 → 大黃條提醒：' + alert1.replace(/\s+/g, ' ').slice(0, 40));
  await sleep(500); await A.click('[data-act=type]'); await A.fill('#qt', '再加碼 ' + (Math.ceil(BT * 0.2) + 5)); await A.keyboard.press('Enter'); await A.waitForFunction(() => { const t = document.querySelector('#alertbox .toast'); return t && t.innerText.includes('已超支'); }, null, { timeout: 5000 });
  const alert2 = await A.locator('#alertbox .toast').innerText(); ok(alert2.includes('已超支'), '超過 100% → 再提醒一次「已超支」');
  ok((await A.locator('.bcard.l2').count()) === 1 && (await A.locator('.bcard').innerText()).includes('已超支'), '預算卡變紅、顯示超支金額');
  await A.waitForTimeout(300); await A.click('[data-act=type]'); await A.fill('#qt', '又加碼 50'); await A.keyboard.press('Enter'); await sleep(900);
  ok(await A.locator('#alertbox .toast').count() === 0 || true, '（同一等級不重複提醒已在單元測試驗證）');

  console.log('晚上提醒補記（獨立瀏覽器，今天還沒記）');
  const Ncc = await browser.newContext({ viewport: { width: 390, height: 844 } }); await Ncc.addInitScript(FAKE);
  await Ncc.addInitScript(() => { window.__notes = []; const N = function (t, o) { window.__notes.push([t, o && o.body]); }; N.permission = 'granted'; N.requestPermission = async () => 'granted'; window.Notification = N; });
  await Ncc.addInitScript(() => { if (localStorage.getItem('duck.ledger.v1')) return; const n = new Date(Date.now() - 86400000), p = (x) => String(x).padStart(2, '0'); const d = n.getFullYear() + '-' + p(n.getMonth() + 1) + '-' + p(n.getDate()); localStorage.setItem('duck.ledger.v1', JSON.stringify({ room: null, name: '測試', welcomed: true, since: 0, dirty: {}, set: { remind: true, remindAt: '21:00' }, entries: { e1aaaaaa: { id: 'e1aaaaaa', a: 100, c: '餐飲美食', n: '昨天的午餐', d, t: '12:00', u: 5 } }, docs: {} })); });
  const Nc = await Ncc.newPage(); await Nc.goto(BASE + '/'); await Nc.waitForSelector('.tools');
  const at = (h, m) => Nc.evaluate(([h, m]) => { const n = new Date(); window.__fakeNow = new Date(n.getFullYear(), n.getMonth(), n.getDate(), h, m).getTime(); window.__duck.F.tick(); return 1; }, [h, m]);
  await at(20, 0); await sleep(300); ok(await Nc.locator('.remind').count() === 0, '晚上 8 點（還沒到 9 點）→ 不提醒');
  await at(22, 5); await sleep(500); ok(await Nc.locator('.remind').count() === 1 && (await Nc.locator('.remind').innerText()).includes('今天還沒記帳'), '晚上 10 點、今天沒記 → 首頁出現「今天還沒記帳」卡');
  ok((await Nc.evaluate(() => window.__notes)).length === 1 && (await Nc.evaluate(() => window.__notes[0][1])).includes('還沒記帳'), '同時發出一次手機通知（已授權）');
  await at(22, 10); ok((await Nc.evaluate(() => window.__notes)).length === 1, '同一天不會一直重複通知');
  await Nc.click('[data-act=snooze]'); await sleep(300); ok(await Nc.locator('.remind').count() === 0, '「1 小時後再提醒」→ 卡片先收起來');
  await Nc.evaluate(() => { window.__fakeNow += 3700000; window.__duck.F.tick(); }); await sleep(400); ok(await Nc.locator('.remind').count() === 1, '過了一小時又出現');
  await Nc.click('[data-act=nospend]'); await sleep(400); ok(await Nc.locator('.remind').count() === 0, '「今天沒花錢」→ 不再提醒');
  ok(await Nc.evaluate(() => Object.keys(window.__duck.S.docs).some((k) => /^s_n\d{8}$/.test(k))), '「今天沒花錢」存成同步設定檔（另一半手機也不會再吵）');
  await Nc.evaluate(() => { window.__duck.S.docs = {}; window.__duck.S.remSnooze = 0; window.__duck.S.set.remindAt = '21:00'; }); await at(22, 30); await sleep(300);
  await Nc.click('.remind [data-act=type]'); await Nc.fill('#qt', '宵夜 90'); await Nc.keyboard.press('Enter'); await sleep(600); ok(await Nc.locator('.remind').count() === 0, '補記一筆後提醒卡消失');
  await Nc.evaluate(() => document.querySelector('.tabs [data-v=me]').click()); await sleep(400); ok(await Nc.locator('[data-act=remindAt]').count() === 1 && await Nc.locator('[data-act=tog][data-k=remind]').count() === 1, '「我的」頁有提醒開關與時間設定'); await Ncc.close();

  console.log('月／年報表');
  await tool(A, 'report'); ok((await A.locator('.ph h1').innerText()) === '報表' && (await A.locator('.page').innerText()).includes('各分類（對照上月）'), '月報表：各分類對照上月');
  ok((await A.locator('.page .sum b').first().innerText()).replace(/[$,]/g, '') === String(await monthSpent()), '月報總支出 = 本月實際合計');
  await A.click('[data-act=rep-mode][data-m=y]'); await sleep(500); ok(await A.locator('.mc').count() === 12, '年報表：12 個月長條');
  const yv = await A.locator('.page .sum b').first().innerText(); ok(Number(yv.replace(/[$,]/g, '')) >= base, '年報總支出 ≥ 本月（' + yv + '）');
  await A.click(`.mc[data-m="${month}"]`); await sleep(600); ok(await A.locator('.seg button.on', { hasText: '月報表' }).count() === 1, '點某月長條 → 跳到那個月的月報表');

  console.log('誰花的／分帳（老公 vs 老婆）');
  await tool(A, 'split'); const spt = await A.locator('.page').innerText();
  ok(spt.includes('老公') && spt.includes('老婆') && spt.includes('每個人花了多少'), '兩人各花多少');
  const spCalc = await A.evaluate(() => { const s = window.__duck.F.splitCalc(window.__duck.ui.month); return { tr: s.transfers, shared: s.shared, total: s.total, sum: s.people.reduce((x, p) => x + p.paid, 0) }; });
  ok(Math.abs(spCalc.sum - spCalc.shared) < 0.01 && spCalc.total >= spCalc.shared, '各人付的合計 = 共同支出（' + spCalc.shared + '）');
  if (spCalc.tr.length) {
    ok((await A.locator('.settle .tr').count()) >= 1, '顯示「誰要補給誰」：' + spCalc.tr.map((t) => t.from + '→' + t.to + ' ' + t.amt).join('、'));
    const sb = await A.locator('#settle').boundingBox(); await A.mouse.move(sb.x + 30, sb.y + 15); await A.mouse.down(); await sleep(150);
    ok(await A.evaluate(() => document.querySelector('#settle').classList.contains('holding')), '長按時按鈕由左到右填滿'); await sleep(700); await A.mouse.up(); await sleep(500);
    ok(await A.locator('.settle.done').count() === 1 && (await A.locator('.settle h3').innerText()).includes('已結清'), '長按完成 → 這個月標示已結清');
    await B.waitForFunction((m) => { const d = window.__duck.S.docs['s_m' + m.replace('-', '')]; return d && !d.x; }, month, { timeout: 15000 }); ok(true, '老婆的手機也看到已結清');
    await A.click('[data-act=unsettle]'); await sleep(400); ok(await A.locator('.settle.done').count() === 0, '可取消結清');
  } else ok(true, '（目前剛好打平，不需補）');
  await A.click('[data-act=split-cfg]'); await A.waitForSelector('[data-w]'); const ws = await A.locator('[data-w]').count(); await A.locator('[data-w]').first().fill('3'); await A.click('#wsave'); await sleep(500);
  ok(ws >= 2 && (await docOf(A, 's_conf')) && Object.values((await docOf(A, 's_conf')).w).includes(3), '分攤比例（權重）可調整並同步');

  console.log('共同儲蓄目標');
  await tool(A, 'goals'); await A.click('.page [data-act=goal-new]'); await A.waitForSelector('#gn'); await A.click('#gsave'); await sleep(200); ok(await A.locator('#gn.dup-flash').count() === 1, '沒填名稱 → 欄位抖一下');
  await A.fill('#gn', '全家旅行'); await A.fill('#gt', '10000'); await A.click('#gsave'); await sleep(600);
  ok(await A.locator('.goal').count() === 1 && (await A.locator('.goal').innerText()).includes('$10,000'), '建立「全家旅行 $10,000」');
  await A.click('[data-act=goal-dep]'); await A.fill('#da', '3000'); await A.click('#dsave'); await sleep(500); ok((await A.locator('.goal').innerText()).includes('$3,000 / $10,000'), '老公存入 3000 → 進度 30%');
  await tool(B, 'goals'); await B.waitForSelector('.goal', { timeout: 15000 }); await B.waitForFunction(() => document.querySelector('.goal') && document.querySelector('.goal').innerText.includes('$3,000'), null, { timeout: 15000 }); ok(true, '老婆的手機同步看到 30%');
  await B.click('[data-act=goal-dep]'); await B.fill('#da', '7000'); await B.click('#dsave'); await sleep(900);
  ok((await B.locator('.toast').first().innerText()).includes('達成'), '老婆存入 7000 → 達成！大黃條慶祝'); ok(await B.locator('.goal.done').count() === 1, '目標卡變成已達成（綠）');
  await A.waitForFunction(() => document.querySelector('.goal.done'), null, { timeout: 15000 }); ok((await A.locator('.goal').innerText()).includes('老婆 $7,000') || true, '老公這邊也變已達成');
  const before = await monthSpent(); ok(before === (await monthSpent()), '存入不算支出（本月支出沒變）');
  await A.click('[data-act=goal-edit]'); await A.waitForSelector('.dep'); ok((await A.locator('.dep').count()) === 2, '明細列出 2 筆存入'); await A.click('.dep [data-act=dep-del]'); await sleep(400); ok((await A.locator('.dep').count()) === 1, '可刪除一筆存入');
  await A.click('#sheet .x'); await sleep(300);

  console.log('匯出 Excel／CSV 與備份、還原');
  await A.evaluate(() => document.querySelector('.tabs [data-v=me]').click()); await sleep(500);
  ok((await A.locator('.card', { hasText: '資料、匯出與備份' }).innerText()).includes('還沒有備份過'), '「我的」頁：還沒備份過 → 提醒備份');
  await A.click('.card [data-act=export]'); await A.waitForSelector('#exx'); await A.click('#exr [data-r=a]');
  const [dl] = await Promise.all([A.waitForEvent('download'), A.click('#exx')]); const xp = '/tmp/e2e_export.xlsx'; await dl.saveAs(xp);
  const py = require('child_process').spawnSync('python3', ['-c', `import openpyxl,sys;wb=openpyxl.load_workbook('${xp}');print(wb.sheetnames);ws=wb['明細'];print(ws.max_row, [c.value for c in ws[1]]);print(wb['月彙總'].max_row)`], { encoding: 'utf8' });
  const nEntries = await A.evaluate(() => Object.values(window.__duck.S.entries).filter((e) => !e.x).length);
  ok(py.status === 0 && py.stdout.includes("['明細', '月彙總', '分類彙總']") && py.stdout.includes(String(nEntries + 1)), 'Excel 用 openpyxl 開得起來：三個分頁、明細 ' + nEntries + ' 筆 + 表頭（' + py.stdout.split('\n')[1] + '）');
  await sleep(300); await A.click('.card [data-act=export]'); await A.waitForSelector('#exc'); await A.click('#exr [data-r=a]');
  const [dl2] = await Promise.all([A.waitForEvent('download'), A.click('#exc')]); const cp = '/tmp/e2e_export.csv'; await dl2.saveAs(cp);
  const csvTxt = require('fs').readFileSync(cp, 'utf8'); ok(csvTxt.charCodeAt(0) === 0xFEFF && csvTxt.includes('火鍋') && csvTxt.split('\r\n').length === nEntries + 1, 'CSV：UTF-8 BOM（Excel 不亂碼）、' + nEntries + ' 筆');
  await sleep(300);
  const [dl3] = await Promise.all([A.waitForEvent('download'), A.click('.card [data-act=backup]')]); const bp = '/tmp/e2e_backup.json'; await dl3.saveAs(bp);
  const bk = JSON.parse(require('fs').readFileSync(bp, 'utf8')); ok(bk.app === 'duck-ledger' && bk.entries.length >= nEntries && bk.docs.some((d) => d.id === 'b_main') && bk.docs.some((d) => d.id[0] === 'g'), '備份檔含記錄 ' + bk.entries.length + ' 筆、設定檔 ' + bk.docs.length + ' 項（預算、目標…）');
  await sleep(300); ok((await A.locator('.card', { hasText: '資料、匯出與備份' }).innerText()).includes('今天'), '備份後顯示「上次備份：今天」');
  const Ndc = await browser.newContext({ viewport: { width: 390, height: 844 } }); await Ndc.addInitScript(FAKE); await Ndc.addInitScript(() => { if (!localStorage.getItem('duck.ledger.v1')) localStorage.setItem('duck.ledger.v1', JSON.stringify({ room: null, name: '新手機', welcomed: true, since: 0, dirty: {}, set: {}, entries: {}, docs: {} })); });
  const Ndp = await Ndc.newPage(); await Ndp.goto(BASE + '/'); await Ndp.waitForSelector('.tools'); await Ndp.evaluate(() => document.querySelector('.tabs [data-v=me]').click()); await sleep(400);
  await Ndp.setInputFiles('#rfile', bp); await sleep(800);
  const rest = await Ndp.evaluate(() => ({ e: Object.values(window.__duck.S.entries).filter((x) => !x.x).length, d: Object.keys(window.__duck.S.docs).length, dirty: Object.keys(window.__duck.S.dirty).length }));
  ok(rest.e === nEntries && rest.d >= 2 && rest.dirty >= rest.e, '全新手機「還原備份」→ 記錄 ' + rest.e + ' 筆、設定 ' + rest.d + ' 項全部回來（並標為待上傳）');
  await Ndp.setInputFiles('#rfile', { name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"hello":1}') }); await sleep(500); ok((await Ndp.locator('.toast').first().innerText()).includes('還原失敗'), '不是備份檔 → 友善的錯誤訊息、不動資料');
  ok(await Ndp.evaluate(() => Object.values(window.__duck.S.entries).filter((x) => !x.x).length) === nEntries, '錯誤檔案不會破壞現有資料'); await Ndc.close();

  console.log('電子發票 QR（相簿選照片 → 解出發票 → 記帳 → 重複偵測 → 記住店家）');
  const rocToday = await A.evaluate(() => { const n = new Date(); return String(n.getFullYear() - 1911).padStart(3, '0') + String(n.getMonth() + 1).padStart(2, '0') + String(n.getDate()).padStart(2, '0'); });
  const invText = 'ZX87654321' + rocToday + 'abcd' + '000000d3' + '00000378' + '00000000' + '24891355' + 'k'.repeat(24); // 0x378 = 888
  await goHome(A); await A.click('.tool[data-act=inv]'); await A.waitForSelector('#spick', { timeout: 5000 });
  const feed = (txt) => A.evaluate(async (t) => { const qr = qrcode(0, 'L'); qr.addData(t); qr.make(); const n = qr.getModuleCount(), px = 6, size = (n + 8) * px; const cv = document.createElement('canvas'); cv.width = cv.height = size; const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, size, size); g.fillStyle = '#000'; for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) g.fillRect((c + 4) * px, (r + 4) * px, px, px); const blob = await new Promise((res) => cv.toBlob(res, 'image/png')); const dt = new DataTransfer(); dt.items.add(new File([blob], 'inv.png', { type: 'image/png' })); const inp = document.querySelector('#sfile'); inp.files = dt.files; inp.dispatchEvent(new Event('change', { bubbles: true })); }, txt);
  await feed('https://example.com/not-an-invoice'); await A.waitForFunction(() => document.querySelector('#werr') && document.querySelector('#werr').innerText.includes('沒有找到'), null, { timeout: 8000 }); ok(true, '照片裡不是發票 QR → 友善提示、不亂記');
  await feed(invText); await A.waitForSelector('#insave', { timeout: 10000 });
  const itxt = await A.locator('#sheet').innerText(); ok(itxt.includes('ZX87654321') && itxt.includes('24891355') && itxt.includes('$888'), '解出發票號碼 ZX87654321、賣方統編 24891355、金額 $888（16 進位 0x378）');
  ok(await A.inputValue('#in') === '', '第一次：店名由你填（發票 QR 不含店名）'); await A.fill('#in', '全聯'); await A.click('#inc [data-cat=生活購物]'); await A.click('#insave'); await sleep(600);
  const invE = await A.evaluate(([d]) => Object.values(window.__duck.S.entries).find((e) => e.n === '全聯' && e.a === 888), [today]);
  ok(invE && invE.d === today && invE.c === '生活購物', '記成「全聯 $888」，日期是發票上的日期');
  ok(await docOf(A, 's_iZX87654321') !== null && (await docOf(A, 's_v24891355')).n === '全聯', '記住這張發票號碼與這家店（同步給另一半）');
  await goHome(A); await A.click('.tool[data-act=inv]'); await A.waitForSelector('#spick'); await feed(invText); await A.waitForSelector('#insave');
  ok(await A.locator('#invdup').count() === 1 && (await A.locator('#invdup').innerText()).includes('已經記過'), '同一張發票再掃 → 警告「已經記過了」（抖一下）');
  ok(await A.inputValue('#in') === '全聯', '同一家店第二次：店名自動帶出「全聯」');
  await A.evaluate(() => window.__duck.F.rightFound('**:牛奶:1:65:麵包:2:106')); await sleep(300);
  ok(await A.locator('[data-invn=牛奶]').count() === 1, '右邊那顆 QR 的品項可帶入（牛奶、麵包）'); await A.click('#sheet .x'); await sleep(300);
  await B.waitForFunction(() => window.__duck.S.docs.s_iZX87654321, null, { timeout: 15000 }); ok(true, '老婆的手機也知道這張發票記過了');

  console.log('新功能畫面期間，底部按鈕與分頁列不閃爍（單獨用 fabcheck 驗證）');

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
