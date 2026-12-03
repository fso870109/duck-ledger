// 底部「記帳／語音」按鈕與分頁列在換頁動畫期間不可閃爍：用 CDP screencast 抓合成後的每一格畫面，
// 比較按鈕區域與分頁列（沒變的部分）在整個動畫期間的像素差。用法：node test/ui/fabcheck.cjs [網址] [輸出目錄]
// 另外附帶：views = 逗號分隔要輪流切換的分頁（預設 home,records,rank,me）
const { chromium } = require('playwright-core');
const { spawn, execFileSync } = require('child_process');
const fs = require('fs'), path = require('path');
const BASE = process.argv[2] || '';
const OUT = process.argv[3] || '/tmp/fabcheck';
const PORT = 18795;
(async () => {
  let srv;
  if (!BASE) { srv = spawn('node', [path.join(__dirname, '../../server.js')], { env: Object.assign({}, process.env, { PORT: String(PORT), SYNC_SECRET: 'x' }), stdio: 'ignore' }); await new Promise((r) => setTimeout(r, 1200)); }
  const url = BASE || 'http://127.0.0.1:' + PORT;
  fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const c = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  await c.addInitScript(() => {
    if (localStorage.getItem('duck.ledger.v1')) return;
    const n = new Date(), d = n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0') + '-' + String(n.getDate()).padStart(2, '0'); const E = {}; let i = 0;
    const add = (c, nm, a, k) => { for (let j = 0; j < k; j++) { i++; E['e' + i] = { id: 'e' + i, a, c, n: nm, d, t: '12:' + String(i % 60).padStart(2, '0'), u: i }; } };
    add('餐飲美食', '午餐', 120, 5); add('餐飲美食', '咖啡', 60, 4); add('交通出行', '捷運', 40, 3); add('生活購物', '超市', 680, 2);
    const J = JSON.stringify; const docs = { b_main: { id: 'b_main', u: 5, j: J({ t: 6000, c: { '餐飲美食': 1000 } }) }, g_trip0001: { id: 'g_trip0001', u: 6, j: J({ n: '全家旅行', t: 60000 }) }, h_trip0001_aaaaaa: { id: 'h_trip0001_aaaaaa', u: 7, j: J({ g: 'g_trip0001', a: 12000, by: '老公', d }) } };
    localStorage.setItem('duck.ledger.v1', JSON.stringify({ room: null, name: '老公', welcomed: true, since: 0, dirty: {}, set: { remind: true, remindAt: '00:00' }, entries: E, docs }));
  });
  await c.addInitScript(() => { window.__fl = []; document.addEventListener('pointerdown', (e) => window.__fl.push([Math.round(performance.now()), 'PD', e.target.tagName, e.target.className, e.clientX, e.clientY, e.pointerType]), true); new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => { if (n.nodeType === 1) window.__fl.push([Math.round(performance.now()), n.tagName, n.className, n.id, n.style && n.style.left, n.style && n.style.top, (n.textContent || '').slice(0, 20)]); }))).observe(document, { childList: true, subtree: true }); });
  const p = await c.newPage(); await p.goto(url + '/'); await p.waitForSelector('.tabs'); await p.waitForTimeout(800);
  const cdp = await c.newCDPSession(p);
  const frames = [];
  cdp.on('Page.screencastFrame', (f) => { frames.push({ t: f.metadata.timestamp, data: f.data }); cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {}); });
  await cdp.send('Page.startScreencast', { format: 'png', maxWidth: 780, maxHeight: 1688, everyNthFrame: 1 });
  const views = (process.env.VIEWS || 'home,records,rank,me,home,report,home,split,home,goals,home,records,rank,me,home').split(',');
  const boxes = await p.evaluate(() => { const r = (s) => { const e = document.querySelector(s); if (!e) return null; const q = e.getBoundingClientRect(); return [q.x, q.y, q.width, q.height]; }; return { pen: r('.fab.pen'), mic: r('.fab:not(.pen)'), tabs: r('.tabs') }; });
  await p.waitForTimeout(400);
  const marks = [];
  const SUB = ['report', 'split', 'goals'];
  for (const v of views) { marks.push(frames.length); if (SUB.includes(v)) await p.click(`.tool[data-v=${v}]`); else await p.click(`.tabs [data-v=${v}]`); await p.waitForTimeout(650); }
  await p.waitForTimeout(300);
  await cdp.send('Page.stopScreencast');
  if (process.env.FL) console.log(JSON.stringify((await p.evaluate(() => window.__fl)).filter((x) => !/^(BUTTON|SPAN|SMALL|DIV|svg|path|circle|rect|IMG|H3|B|I|P|LABEL|INPUT|CANVAS|SECTION)$/.test(x[1]) || /flash|toast/.test(String(x[2])) || x[1] === 'PD')));
  frames.forEach((f, i) => fs.writeFileSync(path.join(OUT, String(i).padStart(4, '0') + '.png'), Buffer.from(f.data, 'base64')));
  fs.writeFileSync(path.join(OUT, 'meta.json'), JSON.stringify({ boxes, marks, n: frames.length }));
  await b.close(); if (srv) srv.kill();
  console.log('frames', frames.length);
})();
