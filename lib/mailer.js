'use strict';
/* 寄信：RESEND_API_KEY 有設定 → 用 Resend；MAIL_MODE=memory → 只放在記憶體（測試）；否則關閉（不能註冊，避免產生無法驗證的帳號） */
function createMailer(env = process.env) {
  const key = env.RESEND_API_KEY || '';
  const from = env.MAIL_FROM || '小鴨記帳本 <noreply@tansuper.com>';
  const mode = env.MAIL_MODE === 'memory' ? 'memory' : key ? 'resend' : 'off';
  const outbox = [];
  return {
    mode, outbox, from,
    get ready() { return mode !== 'off'; },
    async send({ to, subject, text, html, attachments }) {
      if (mode === 'memory') { outbox.push({ to, subject, text, html, attachments: attachments && attachments.map((a) => ({ filename: a.filename, size: a.content.length })), at: Date.now() }); if (outbox.length > 200) outbox.shift(); return true; }
      if (mode !== 'resend') return false;
      try {
        const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' }, body: JSON.stringify({ from, to: [].concat(to), subject, text, html, attachments }), signal: AbortSignal.timeout(15000) });
        if (!r.ok) { console.error('[mail] resend 失敗 HTTP', r.status); return false; }
        return true;
      } catch (e) { console.error('[mail] 寄送例外', e.message); return false; }
    },
  };
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function shell(title, bodyHtml) {
  return `<div style="font-family:-apple-system,'Noto Sans TC',sans-serif;max-width:480px;margin:0 auto;padding:20px;color:#25314D"><div style="font-size:22px;font-weight:800">🦆 小鴨家庭記帳本</div><h2 style="font-size:18px;margin:14px 0 8px">${esc(title)}</h2>${bodyHtml}<hr style="border:none;border-top:1px solid #E4EAF3;margin:18px 0"><div style="font-size:12px;color:#66728A">這是系統自動寄出的信。如果不是你本人操作，請忽略這封信，你的帳號不會有任何變動。</div></div>`;
}
const codeBox = (c) => `<div style="font-size:32px;letter-spacing:8px;font-weight:800;background:#F1F7FE;border-radius:12px;padding:14px;text-align:center">${esc(c)}</div>`;
const T = {
  verify: (code) => ({ subject: `小鴨記帳本驗證碼：${code}`, text: `你的小鴨記帳本驗證碼是 ${code}，15 分鐘內有效。\n如果不是你本人操作，請忽略這封信。`, html: shell('請輸入驗證碼完成註冊', `<p>回到 App 輸入下面 6 位數字（15 分鐘內有效）：</p>${codeBox(code)}`) }),
  reset: (code) => ({ subject: `小鴨記帳本重設密碼驗證碼：${code}`, text: `你的重設密碼驗證碼是 ${code}，15 分鐘內有效。\n如果不是你本人操作，請忽略這封信，密碼不會被更改。`, html: shell('重設密碼', `<p>回到 App 輸入下面 6 位數字（15 分鐘內有效），再設定新密碼：</p>${codeBox(code)}`) }),
  already: () => ({ subject: '小鴨記帳本：這個 Email 已經註冊過了', text: '有人用這個 Email 嘗試註冊小鴨記帳本，但它已經有帳號了。\n如果是你本人，請直接登入；忘記密碼可在登入畫面按「忘記密碼」。\n如果不是你本人，請忽略這封信。', html: shell('這個 Email 已經註冊過了', '<p>有人用這個 Email 嘗試註冊，但它已經有帳號了。如果是你本人，請直接登入；忘記密碼可在登入畫面按「忘記密碼」。</p>') }),
  deleted: () => ({ subject: '小鴨記帳本：你的帳號與雲端資料已刪除', text: '你的小鴨記帳本帳號與存在雲端的家庭資料已刪除。手機上的本機記錄不受影響。\n如果不是你本人操作，請立刻回信告訴我們。', html: shell('帳號與雲端資料已刪除', '<p>你的帳號與存在雲端的家庭資料已刪除。手機上的本機記錄不受影響。</p>') }),
  feedback: (f) => ({ subject: `【小鴨記帳本意見回饋】${f.kind}：${String(f.message).replace(/\s+/g, ' ').slice(0, 30)}`, text: `類型：${f.kind}\n版本：${f.ver || '-'}\n聯絡：${f.contact || '（未留）'}\n帳號：${f.acct ? '有' : '無'}\n\n${f.message}`, html: shell('收到新的意見回饋', `<p><b>${esc(f.kind)}</b>　版本 ${esc(f.ver || '-')}　聯絡：${esc(f.contact || '（未留）')}</p><pre style="white-space:pre-wrap;font:inherit">${esc(f.message)}</pre>`) }),
  backup: (n) => ({ subject: '小鴨記帳本：自動備份（附件為你的帳本資料）', text: `附件是你家庭「${n}」目前的帳本備份（JSON）。請妥善保管，信中資料未加密。\n可在 App「我的 → 備份與還原」選擇還原。想停止自動備份，到「我的 → 我的帳號」關閉即可。`, html: shell('自動備份', `<p>附件是你家庭「${esc(n)}」目前的帳本備份（JSON）。<b>信中資料未加密</b>，請妥善保管。想停止自動備份，到「我的 → 我的帳號」關閉即可。</p>`) }),
};
module.exports = { createMailer, T };
