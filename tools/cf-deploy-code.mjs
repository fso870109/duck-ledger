// 產生「用 Cloudflare MCP execute 部署」要貼的程式碼：node tools/cf-deploy-code.mjs <out.js> [--secrets <secrets.json>] [--redeploy]（沒給 secrets 就沿用線上既有的密鑰）
// 內容：上傳 public/ 靜態檔（Workers Assets）＋ dist/worker.js ＋ 綁定（D1、Durable Objects、變數）。secrets.json 的值只寫進輸出檔，不會印出。
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';
const out = process.argv[2]; const si = process.argv.indexOf('--secrets'); const secrets = si > 0 ? JSON.parse(fs.readFileSync(process.argv[si + 1], 'utf8')) : null;
const cfg = JSON.parse(fs.readFileSync('wrangler.jsonc', 'utf8').replace(/^\s*\/\/.*$/gm, ''));
const DB_ID = process.env.D1_ID || '39dcded5-6af4-4da3-a3aa-37c67de51fbc';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.txt': 'text/plain' };
const files = []; (function walk(d) { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); fs.statSync(p).isDirectory() ? walk(p) : files.push(p); } })('public');
const manifest = {}; const data = {}; let headers = '';
for (const f of files) {
  const rel = '/' + path.relative('public', f).split(path.sep).join('/');
  if (rel === '/_headers') { headers = fs.readFileSync(f, 'utf8'); continue; }
  const buf = fs.readFileSync(f); const b64 = buf.toString('base64'); const ext = path.extname(f).slice(1);
  const hash = crypto.createHash('sha256').update(b64 + ext).digest('hex').slice(0, 32);
  manifest[rel] = { hash, size: buf.length }; data[hash] = { b64, mime: MIME[path.extname(f)] || 'application/octet-stream' };
}
const worker = fs.readFileSync('dist/worker.js', 'utf8');
const plain = { ...cfg.vars, DURABLE_STORE: '1', FEEDBACK_TO: 'fso870109@gmail.com', CONTACT_EMAIL: 'fso870109@gmail.com' };
const bindings = [
  { type: 'd1', name: 'DB', id: DB_ID },
  { type: 'durable_object_namespace', name: 'ROOM', class_name: 'Room' }, { type: 'durable_object_namespace', name: 'HASHER', class_name: 'Hasher' },
  { type: 'assets', name: 'ASSETS' },
  ...Object.entries(plain).map(([name, text]) => ({ type: 'plain_text', name, text })),
  ...Object.entries(secrets || {}).map(([name, text]) => ({ type: 'secret_text', name, text })),
];
const meta = { main_module: 'worker.js', compatibility_date: cfg.compatibility_date, compatibility_flags: cfg.compatibility_flags, bindings, keep_bindings: ['secret_text'] };
if (!process.argv.includes('--redeploy')) meta.migrations = { new_tag: 'v1', new_sqlite_classes: ['Room', 'Hasher'] }; // 第一次部署才需要建立 Durable Object 類別；之後用 --redeploy
const code = `async () => {
  const NAME = ${JSON.stringify(cfg.name)};
  const manifest = ${JSON.stringify(manifest)};
  const DATA = ${JSON.stringify(data)};
  const config = ${JSON.stringify({ ...cfg.assets && { html_handling: cfg.assets.html_handling, not_found_handling: cfg.assets.not_found_handling, run_worker_first: cfg.assets.run_worker_first }, _headers: headers })};
  const meta = ${JSON.stringify(meta)};
  const WORKER = ${JSON.stringify(worker)};
  const base = \`/accounts/\${accountId}/workers\`;
  const sess = await cloudflare.request({ method: 'POST', path: \`\${base}/scripts/\${NAME}/assets-upload-session\`, body: { manifest } });
  let jwt = sess.result.jwt; const buckets = sess.result.buckets || []; const uploaded = [];
  for (const b of buckets) {
    const form = new FormData(); for (const h of b) form.append(h, new Blob([DATA[h].b64], { type: DATA[h].mime }), h);
    const r = await cloudflare.request({ method: 'POST', path: \`\${base}/assets/upload\`, query: { base64: true }, headers: { Authorization: 'Bearer ' + jwt }, body: form });
    uploaded.push(b.length); if (r.result && r.result.jwt) jwt = r.result.jwt;
  }
  meta.assets = { jwt, config };
  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(meta)], { type: 'application/json' }));
  form.append('worker.js', new Blob([WORKER], { type: 'application/javascript+module' }), 'worker.js');
  const r = await cloudflare.request({ method: 'PUT', path: \`\${base}/scripts/\${NAME}\`, body: form });
  return { uploaded, files: Object.keys(manifest).length, id: r.result && r.result.id, etag: r.result && r.result.etag, modified: r.result && r.result.modified_on, startup: r.result && r.result.startup_time_ms };
}`;
fs.writeFileSync(out, code, { mode: 0o600 }); console.log('wrote', out, code.length, 'bytes;', Object.keys(manifest).length, 'assets; secrets:', secrets ? Object.keys(secrets).join(',') : '(keep existing)');
