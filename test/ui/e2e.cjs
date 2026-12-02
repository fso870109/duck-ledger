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
window.__speech = { queue: [], started: 0 };
class FakeSR { constructor(){ this.lang=''; } start(){ window.__speech.started++; const self=this; setTimeout(()=>{ const next=window.__speech.queue.shift(); if(next){ const alts=next.map(t=>({transcript:t,confidence:.9})); const r=Object.assign(alts,{isFinal:true}); const list=Object.assign([r],{}); self.onresult&&self.onresult({results:list,resultIndex:0}); } setTimeout(()=>{ self.onend&&self.onend(); }, 120); }, 350); } abort(){ this.onend=null; } stop(){ const f=this.onend; this.onend=null; f&&f(); } }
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
  await A.click('[data-act=tab][data-v=me]'); await A.click('[data-act=tab][data-v=fixed]');
  ok(await A.locator('.srow').count() >= 8, '建議範本列表顯示（' + await A.locator('.srow').count() + ' 筆）');
  ok(await A.locator('.srow', { hasText: '房屋稅' }).innerText().then((t) => t.includes('已查證')), '房屋稅：已查證期間');
  ok(await A.locator('.srow', { hasText: '房貸' }).first().innerText().then((t) => t.includes('請自行確認')), '房貸：請自行確認（未預設）');
  await A.click('[data-act=tpl-new]'); await A.waitForSelector('#tn');
  const day = await A.evaluate(() => new Date().getDate());
  await A.fill('#tn', '管理費'); await A.fill('#ta', '2500'); await A.selectOption('#tc', '居家帳單'); await A.selectOption('#tf', 'm'); await A.fill('#td', String(day)); await A.fill('#tl', '3'); await A.click('#tsave');
  await A.waitForFunction(() => document.body.innerText.includes('待繳提醒') && document.body.innerText.includes('今天到期'), null, { timeout: 5000 });
  ok(true, '今天到期 → 顯示在待繳提醒');
  await B.waitForFunction(() => Object.values(window.__duck.S.docs || {}).some((d) => !d.x && /^r_/.test(d.id)), null, { timeout: 8000 }); ok(true, 'B 也收到這個固定支出');
  await A.click('[data-act=tab][data-v=home]');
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
