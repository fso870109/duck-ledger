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
