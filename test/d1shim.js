'use strict';
/* 用 node:sqlite 假裝成 D1（只給測試用）：prepare().bind().first()/all()/run() 與 batch()（交易） */
const { DatabaseSync } = require('node:sqlite');
function d1Shim() {
  const db = new DatabaseSync(':memory:');
  const isRows = (sql) => /^\s*(SELECT|WITH)\b/i.test(sql) || /\bRETURNING\b/i.test(sql);
  function exec(sql, params) {
    const st = db.prepare(sql);
    if (isRows(sql)) { const results = st.all(...params); return { results, meta: { changes: 0 } }; }
    const r = st.run(...params); return { results: [], meta: { changes: Number(r.changes) } };
  }
  const mk = (sql, params = []) => ({
    sql, params,
    bind: (...p) => mk(sql, p),
    async first() { return (exec(sql, params).results || [])[0] || null; },
    async all() { return exec(sql, params); },
    async run() { return exec(sql, params); },
  });
  return {
    prepare: (sql) => mk(sql),
    async batch(stmts) { db.exec('BEGIN'); try { const out = stmts.map((s) => exec(s.sql, s.params)); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; } },
    async exec(sql) { db.exec(sql); },
    raw: db,
  };
}
module.exports = { d1Shim };
