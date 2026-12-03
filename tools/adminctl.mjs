#!/usr/bin/env node
// 站長用管理工具：只看得到「人數統計」與「使用者主動送出的意見」，看不到任何帳本內容。
// 管理權杖（ADMIN_TOKEN）放在 LEDGER_PRIVATE_DIR/admin.json（權限 600），或環境變數 DUCK_ADMIN_TOKEN；伺服器端環境變數 ADMIN_TOKEN 要與它相同。
//   adminctl.mjs stats                      帳號數、已驗證、Plus 數、本週新增、家庭數（帳號家庭／舊房間）、意見數、儲存空間類型
//   adminctl.mjs feedback [--limit 30]      最近的使用者意見（含使用者選填的聯絡方式）
//   adminctl.mjs feedback-del <id>          刪除一則意見
//   adminctl.mjs set-plan <email> <free|plus> [--days 30]   手動調整某帳號方案（測試／贈送；不會收費）
//   adminctl.mjs init-token                 產生新的管理權杖存到 admin.json 並印出「設定到伺服器」的提示（不印出權杖本身）
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
const DIR = process.env.LEDGER_PRIVATE_DIR || '/workspace/ledger-data/private';
const CFG = path.join(DIR, 'admin.json');
const args = process.argv.slice(2); const cmd = args[0];
const flag = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d; };
const rd = () => { try { return JSON.parse(fs.readFileSync(CFG, 'utf8')); } catch (e) { return {}; } };
if (cmd === 'init-token') {
  fs.mkdirSync(DIR, { recursive: true, mode: 0o700 }); const c = rd(); c.token = crypto.randomBytes(24).toString('base64url'); c.url = c.url || 'https://duck-ledger.gokidsouting.workers.dev';
  fs.writeFileSync(CFG, JSON.stringify(c, null, 2), { mode: 0o600 }); console.log('已產生新權杖並存到 ' + CFG + '（權限 600）。請把同一個值設成伺服器的 ADMIN_TOKEN。'); process.exit(0);
}
const cfg = rd(); const token = process.env.DUCK_ADMIN_TOKEN || cfg.token; const url = (process.env.DUCK_URL || flag('url') || cfg.url || 'https://duck-ledger.gokidsouting.workers.dev').replace(/\/$/, '');
if (!token) { console.error('找不到管理權杖。先執行 init-token，或設定 DUCK_ADMIN_TOKEN。'); process.exit(2); }
async function call(p, body) {
  const r = await fetch(url + p, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token }, body: JSON.stringify(body || {}), signal: AbortSignal.timeout(60000) });
  const j = await r.json().catch(() => ({})); if (r.status !== 200) { console.error('失敗 HTTP ' + r.status + (r.status === 404 ? '（權杖不對、被暫時鎖定、或伺服器尚未設定 ADMIN_TOKEN）' : '')); process.exit(1); } return j;
}
const T = (t) => new Date(t).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false });
if (cmd === 'stats') {
  const j = await call('/api/admin/stats');
  console.log(`帳號：共 ${j.accounts.total}（已驗證 ${j.accounts.verified}、未驗證 ${j.accounts.unverified}）　Plus ${j.accounts.plus}　本週新增 ${j.accounts.new7d}　開啟自動備份 ${j.accounts.backupOn}`);
  console.log(`家庭：共 ${j.households.total}（帳號家庭 ${j.households.accountOwned}、舊的房間代碼房 ${j.households.legacyRooms}）`);
  console.log(`意見：${j.feedback.total} 則　收費旗標：${j.plansEnforced ? '已啟用' : '關閉（全部免費）'}　儲存：${j.store}（${j.store === 'd1' ? 'Cloudflare D1，持久' : '重啟即清空'}）　寄信：${j.mail}`);
  console.log('（統計時間 ' + T(j.at) + ' 台北）');
} else if (cmd === 'feedback') {
  const j = await call('/api/admin/feedback', { limit: Number(flag('limit', 30)) });
  if (!j.feedback.length) console.log('目前沒有意見。');
  for (const f of j.feedback) console.log(`[${f.id}] ${T(f.at)}　${f.kind}　${f.hasAccount ? '帳號' : '匿名'}${f.plan ? '/' + f.plan : ''}　v${f.ver || '-'}　聯絡：${f.contact || '（未留）'}\n    ${f.message.replace(/\n/g, '\n    ')}\n`);
} else if (cmd === 'feedback-del') { await call('/api/admin/feedback-del', { id: args[1] }); console.log('已刪除'); }
else if (cmd === 'set-plan') {
  const days = Number(flag('days', 0)); const j = await call('/api/admin/set-plan', { email: args[1], plan: args[2], until: days ? Date.now() + days * 864e5 : undefined }); console.log('已設定 ' + args[1] + ' → ' + j.plan + (days ? '（' + days + ' 天）' : ''));
} else { console.log(fs.readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(1, 9).join('\n').replace(/^\/\/ ?/gm, '')); }
