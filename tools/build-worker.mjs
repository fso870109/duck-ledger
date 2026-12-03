// 打包 Worker：node tools/build-worker.mjs → dist/worker.js（單一 ES module；node:crypto / node:util 由 nodejs_compat 提供）
import { build } from 'esbuild';
const banner = "import __c from 'node:crypto'; import __u from 'node:util'; const require = (m) => (m === 'crypto' || m === 'node:crypto') ? __c : (m === 'util' || m === 'node:util') ? __u : (() => { throw new Error('require ' + m); })();";
const r = await build({ entryPoints: ['worker/index.js'], bundle: true, format: 'esm', platform: 'node', target: 'es2022', outfile: 'dist/worker.js', external: ['cloudflare:workers', 'node:*'], banner: { js: banner }, minify: false, legalComments: 'none', logLevel: 'warning', metafile: true });
const out = Object.values(r.metafile.outputs)[0]; console.log('dist/worker.js', out.bytes, 'bytes');
