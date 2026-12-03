// WebSocket 即時推播驗證（兩個裝置、閒置後再推一次＝Durable Object hibernation 喚醒）：E2E_BASE=https://… node test/live-ws.cjs [閒置秒數=40]
const BASE = process.env.E2E_BASE || 'http://127.0.0.1:18801'; const IDLE = Number(process.argv[2] || 40);
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✖', m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const call = async (p, body, tok) => { const r = await fetch(BASE + p, { method: 'POST', headers: { 'content-type': 'application/json', authorization: tok ? 'Bearer ' + tok : '' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => ({})) }; };
const E = (id, a, u) => ({ id, d: '2026-12-03', t: '12:30', c: '餐飲美食', n: 'ws測試', a, by: 'ws', u });
const open = (d) => new Promise((res, rej) => { const ws = new WebSocket(BASE.replace(/^http/, 'ws') + '/ws?rid=' + d.rid + '&did=' + encodeURIComponent(d.did) + '&token=' + encodeURIComponent(d.token)); ws.msgs = []; ws.onmessage = (m) => ws.msgs.push(JSON.parse(m.data)); ws.onopen = () => res(ws); ws.onerror = () => rej(new Error('ws error')); ws.onclose = (e) => { ws.closed = e.code; }; });
(async () => {
  const a = (await call('/api/room/create', { deviceName: 'WS-A' })).body; ok(a.rid && a.token, '建立暫時房間');
  const b = (await call('/api/room/join', { code: a.code, deviceName: 'WS-B' })).body; ok(b.did && b.did !== a.did, '第二台加入');
  const bad = await new Promise((res) => { const w = new WebSocket(BASE.replace(/^http/, 'ws') + '/ws?rid=' + a.rid + '&did=' + a.did + '&token=wrong'); w.onopen = () => res('open'); w.onerror = () => res('rejected'); w.onclose = () => res('rejected'); }); ok(bad === 'rejected', '錯誤權杖的 WebSocket 被拒絕');
  const wa = await open(a), wb = await open(b); await sleep(600);
  ok(wa.msgs[0] && wa.msgs[0].type === 'hello' && wb.msgs[0] && wb.msgs[0].type === 'hello', '兩端都收到 hello');
  let r = await call('/api/sync', { rid: a.rid, did: a.did, since: 0, changes: [E('wstest01', 100, Date.now())] }, a.token); ok(r.status === 200 && r.body.accepted === 1, 'A 寫入一筆');
  await sleep(1500); ok(wa.msgs.some((m) => m.type === 'rev' && m.rev === r.body.rev) && wb.msgs.some((m) => m.type === 'rev' && m.rev === r.body.rev), 'A、B 兩端都即時收到 rev=' + r.body.rev + ' 的推播');
  r = await call('/api/sync', { rid: b.rid, did: b.did, since: 0, changes: [] }, b.token); ok(r.body.changes.length === 1 && r.body.changes[0].id === 'wstest01', 'B 增量同步拿到那一筆');
  console.log('閒置 ' + IDLE + ' 秒（讓 Durable Object 進入 hibernation）…'); await sleep(IDLE * 1000);
  ok(!wa.closed && !wb.closed, '閒置後連線仍開著'); const n0 = wb.msgs.length;
  r = await call('/api/sync', { rid: b.rid, did: b.did, since: r.body.rev, changes: [E('wstest02', 200, Date.now())] }, b.token); ok(r.body.accepted === 1, 'B 寫入第二筆（喚醒 DO）');
  await sleep(1500); ok(wa.msgs.some((m) => m.type === 'rev' && m.rev === r.body.rev) && wb.msgs.length > n0, '閒置後 A、B 仍即時收到推播');
  const tgt = await call('/api/room/remove-device', { rid: a.rid, did: a.did, target: b.did }, a.token); await sleep(1200); ok(tgt.status === 200 && wb.readyState >= 2, '移除裝置 → B 的連線被伺服器關閉（Node 的 WebSocket 只會停在 CLOSING；Chrome 實測收到 close 4001 revoked）');
  const c = (await call('/api/room/join', { code: a.code, deviceName: 'WS-C' })).body; ok(c.did, '第三台加入（新裝置）');
  wa.close(); await sleep(300);
  console.log(`\n${pass} 通過，${fail} 失敗`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
