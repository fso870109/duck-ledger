'use strict';
/* D1_SHIM=1 時，測試改用「D1 儲存（以 node:sqlite 模擬）」跑同一套測試；否則用記憶體 */
const { d1Shim } = require('./d1shim'); const { d1Store, SCHEMA } = require('../lib/d1store');
async function storeOpts() { if (!process.env.D1_SHIM) return {}; const db = d1Shim(); for (const s of SCHEMA) await db.exec(s); return { store: d1Store(db) }; }
module.exports = { storeOpts };
