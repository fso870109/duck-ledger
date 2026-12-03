const { chromium } = require('playwright-core');
// Chrome 驗證「移除裝置 → 伺服器關閉 WebSocket（4001）」：node test/live-ws-chrome.cjs <BASE>
const BASE=process.argv[2];
const call = async (p, body, tok) => { const r = await fetch(BASE + p, { method: 'POST', headers: { 'content-type': 'application/json', authorization: tok ? 'Bearer ' + tok : '' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => ({})) }; };
(async()=>{
 const a=(await call('/api/room/create',{deviceName:'A'})).body; const b=(await call('/api/room/join',{code:a.code,deviceName:'B'})).body;
 const br=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox']}); const p=await br.newPage(); await p.goto(BASE+'/healthz');
 await p.evaluate(({u})=>{ window.ev=[]; const ws=new WebSocket(u); ws.onopen=()=>ev.push('open'); ws.onclose=(e)=>ev.push('close '+e.code+' '+e.reason); ws.onmessage=(m)=>ev.push(m.data); }, {u: BASE.replace(/^http/,'ws')+'/ws?rid='+b.rid+'&did='+b.did+'&token='+b.token});
 await new Promise(r=>setTimeout(r,1000));
 await call('/api/room/remove-device',{rid:a.rid,did:a.did,target:b.did},a.token);
 await new Promise(r=>setTimeout(r,2500)); console.log(await p.evaluate(()=>ev)); await br.close();
})();
