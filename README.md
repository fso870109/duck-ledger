# 小鴨家庭記帳本（duck-ledger）

家庭生活開銷記帳（**只記支出**），小鴨主題 UI，可安裝到手機桌面（PWA）。
- 房間 + QR 加入：一人建立房間，另一半掃 QR／點連結／輸入 12 碼代碼即加入，兩支手機即時同步。
- 語音記帳：瀏覽器內建語音辨識（zh-TW），念出讀回、3 秒自動儲存、「對／取消／復原」、連續聆聽。
- 打字快速記：「午餐 120」「捷運40」「昨天超市六百八」。
- 15 類家庭分類（含房貸／房租、貸款／分期、稅費、保險、居家帳單、孩子教育…）＋ 關鍵字／別名／同音字規則；改分類會記住（全房間同步）。
- 固定支出：房貸、水電、稅費、保險等範本，到期前提醒、一鍵「已繳」記帳（詳見 `/workspace/ledger-data/README.md`）。
- 常用品項一鍵記、開啟即聽（`?voice=1`／桌面圖示／manifest 捷徑）、一句話記多筆（不確定不自動存）。
- 動態效果（按下光暈、長按填滿、換頁、對方寫入閃爍、復原條、震動）沿用拍賣場交貨助手的程式，見 `public/fx.js`。
- 離線優先：沒網路也能記，連線後自動補上傳；伺服器資料遺失時由手機重新補回。

資料與「進銷存」「拍賣場交貨助手」完全分開（獨立專案、獨立資料庫 key 前綴 `duck:`）。

## 結構
- `server.js`：HTTP + WebSocket 同步伺服器（Render 免費 Node web service + Key Value；沒設 `REDIS_URL` 時用記憶體）
- `public/`：前端（`app.js`、`parser.js` 語音／打字解析與分類、`recur.js` 固定支出提醒、`sw.js`、manifest、圖片）
- `tools/ledgerctl.mjs`：命令列（記帳、列出、待繳、已繳、學習分類、鏡像），給聊天記帳用
- `lib/accounts.js`、`lib/mailer.js`：帳號（Email＋scrypt 密碼、驗證碼、登入權杖）、雲端家庭（擁有者／成員）、方案旗標、意見回饋、管理統計；`public/account.js`：對應畫面；`public/privacy.html`、`terms.html`、`deletion.html`：隱私權／條款／刪除說明（草稿）
- `test/`：`npm test` 含 `accounts.test.js`（帳號、隔離、刪除）、`npm run test:redis`（用假 Redis 跑同一組）、`node test/ui/e2e-account.cjs`；`npm test`（解析器、多筆拆句、固定支出、同步）、`node test/ui/e2e.cjs`（兩台瀏覽器端到端，假語音）

## 環境變數
| 名稱 | 說明 |
|---|---|
| `SYNC_SECRET` | 必填（正式環境）。用來產生房間代碼檢查碼與裝置權杖，換掉＝所有裝置需重新加入 |
| `REDIS_URL` | Render Key Value 內部連線字串；未設定則記憶體 |
| `MAX_DEVICES` | 每房間裝置上限，預設 8 |
| `RESEND_API_KEY` / `MAIL_FROM` | 寄驗證碼、重設密碼、意見通知用（Resend）。沒設＝寄信關閉、無法註冊帳號（單機與房間代碼不受影響） |
| `ADMIN_TOKEN`（≥24 字） | 站長管理 API／`tools/adminctl.mjs`；沒設＝關閉。只回傳統計與使用者送出的意見 |
| `FEEDBACK_TO`、`CONTACT_EMAIL` | 意見回饋通知收件人、聯絡信箱 |
| `PLANS_ENFORCED` | `1`＝啟用 Free/Plus 限制；預設關＝全部免費（沒有任何付款功能） |
| `DURABLE_STORE` | `REDIS_URL` 指到持久 Redis 後設 `1`；否則 App 會標示「測試階段」 |
| `MAIL_MODE=memory`、`TEST_OUTBOX=1` | 只給測試用（信放記憶體、可由 `/api/_outbox` 讀） |

## 本機執行
```
npm install
PORT=8080 node server.js
```
