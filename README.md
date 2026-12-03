# 小鴨家庭記帳本（duck-ledger）

家庭生活開銷記帳（**只記支出**），小鴨主題 UI。以「App」方式上架（Google Play 優先、Capacitor 包裝，見 `docs/integration/`）；網頁版僅供開發與測試，不提供「加到主畫面」引導。
- 房間 + QR 加入：一人建立房間，另一半掃 QR／點連結／輸入 12 碼代碼即加入，兩支手機即時同步。
- 語音記帳：瀏覽器內建語音辨識（zh-TW），念出讀回、3 秒自動儲存、「對／取消／復原」、連續聆聽。
- 打字快速記：「午餐 120」「捷運40」「昨天超市六百八」。
- 15 類家庭分類（含房貸／房租、貸款／分期、稅費、保險、居家帳單、孩子教育…）＋ 關鍵字／別名／同音字規則；改分類會記住（全房間同步）。
- 固定支出：房貸、水電、稅費、保險等範本，到期前提醒、一鍵「已繳」記帳（詳見 `/workspace/ledger-data/README.md`）。
- 常用品項一鍵記、開啟即聽（`?voice=1`／桌面圖示／manifest 捷徑）、一句話記多筆（不確定不自動存）。
- 動態效果（按下光暈、長按填滿、換頁、對方寫入閃爍、復原條、震動）沿用拍賣場交貨助手的程式，見 `public/fx.js`。
- 離線優先：沒網路也能記，連線後自動補上傳；伺服器資料遺失時由手機重新補回。

資料與「進銷存」「拍賣場交貨助手」完全分開（獨立專案、獨立 D1 資料庫 `duck-ledger`）。

## 架構（2026-12-03 起：Cloudflare）
正式環境 = **Cloudflare Worker**（`worker/index.js`）＋ **D1**（資料）＋ **Durable Objects**（房間即時同步，SQLite 後端＋WebSocket Hibernation）＋ **Workers Assets**（`public/` 靜態檔，不計請求、不吃每日額度）。
- `lib/core.js`：與執行環境無關的核心（同步 API、房間、裝置權杖、限流），輸入輸出是標準 Request／Response。
- `lib/accounts.js`、`lib/mailer.js`：帳號（Email＋scrypt 密碼、驗證碼、登入權杖）、雲端家庭、方案旗標、意見回饋、管理統計；寄信走 Resend（`noreply@tansuper.com`）。
- `lib/d1store.js`：D1 儲存（`apply()` 用 D1 batch＋SQL 內判斷「最後寫入者勝」與配 rev，同房同時寫入也不會亂）；`lib/memstore.js`：記憶體儲存（測試用）。
- `worker/index.js`：Worker 入口＋ `Room`（每房間一個 DO，只負責 WebSocket 推播）＋ `Hasher`（DO；scrypt 密碼雜湊要幾十毫秒 CPU，免費方案 Worker 每次請求只有 10ms CPU，所以丟給 CPU 上限 30 秒的 DO）。
- `server.js`：Node 版（本機開發／單元測試；與 Worker 共用 `lib/core.js`，儲存用記憶體）。
- `public/`：前端（`app.js`、`parser.js`、`recur.js`、`sw.js`、manifest、圖片）；`public/_headers`＝靜態檔安全標頭。
- `tools/ledgerctl.mjs`（聊天記帳／鏡像）、`tools/adminctl.mjs`（站長管理）、`tools/build-worker.mjs`（打包 → `dist/worker.js`）、`tools/cf-deploy-code.mjs`（產生用 Cloudflare MCP 部署的程式碼）。
- `test/`：`npm test`（解析器、多筆拆句、固定支出、同步、帳號、D1 儲存）；`D1_SHIM=1 npm test` 用 D1 儲存（node:sqlite 模擬）再跑一次同一組；`E2E_BASE=<網址> node test/ui/e2e.cjs`／`e2e-account.cjs`（兩台瀏覽器端到端，可對 `wrangler dev`）；`test/live-ws.cjs`（兩端 WebSocket 推播＋閒置喚醒）；`npm run fabcheck`。

## 免費額度與超額時的行為（Cloudflare Free，用量以 UTC 00:00＝台北 08:00 重置）
| 項目 | 免費上限 | 超過會怎樣 |
|---|---|---|
| Worker 請求（只有 `/`、`/api/*`、`/ws`、`/healthz`、`/m/*` 會算；靜態檔免費無上限） | 100,000／天 | 回 Cloudflare **1027** 錯誤，API／同步全部失敗，直到重置；**App 本機照常能記帳**（離線優先，連線後自動補傳），靜態檔仍可載入 |
| D1 | 讀 5,000,000 列／天、寫 100,000 列／天、儲存 5GB | 查詢直接報錯（同步失敗），直到重置；儲存超過 5GB 時寫入失敗 |
| Durable Objects（SQLite） | 100,000 請求／天、13,000 GB-s／天 | 該類操作失敗（即時推播失效），App 仍會每 30 秒輪詢同步 |
| Workers CPU | 每次請求 10ms（DO 為 30 秒） | 超過回 1102 錯誤；所以密碼雜湊放在 DO |
- 估算：每筆新增記錄約寫 3～4 列（含索引）→ 每天約可新增 2.5 萬筆；每次同步約讀 5 列；「最近連線」時間 5 分鐘才更新一次以省寫入。約 100 個家庭以內免費額度夠用；要到上千家庭或要收費時改 Workers Paid（$5/月起，不會被擋、超過才計費，見 `/workspace/ledger-data/INFRA_COSTS.md`）。
- 不要升級付費，除非用量真的逼近；可在 Cloudflare 看 Workers／D1 的 Metrics。

## 環境變數／綁定（Worker 的 vars 與 secrets）
| 名稱 | 說明 |
|---|---|
| `SYNC_SECRET`（secret） | 必填。產生房間代碼檢查碼與裝置權杖，換掉＝所有裝置需重新加入 |
| `ADMIN_TOKEN`（secret，≥24 字） | 站長管理 API／`tools/adminctl.mjs`；沒設＝關閉。只回傳統計與使用者送出的意見 |
| `RESEND_API_KEY`（secret）／`MAIL_FROM` | 寄驗證碼、重設密碼、意見通知（Resend，網域 tansuper.com 已驗證）。沒設＝寄信關閉、無法註冊帳號（單機與房間代碼不受影響） |
| `FEEDBACK_TO`、`CONTACT_EMAIL` | 意見回饋通知收件人、聯絡信箱 |
| `MAX_ROOMS`（預設 5000）、`MAX_DEVICES`（8）、`CREATE_LIMIT`（每 IP 每小時建房 6） | 上限 |
| `PLANS_ENFORCED` | `1`＝啟用 Free/Plus 限制；預設關＝全部免費（沒有任何付款功能） |
| `DURABLE_STORE` | 正式環境（D1）設 `1`；否則 App 會標示「測試階段」 |
| `MAIL_MODE=memory`、`TEST_OUTBOX=1` | 只給測試用（信放記憶體、可由 `/api/_outbox` 讀） |
| 綁定 `DB`（D1）、`ROOM`／`HASHER`（Durable Objects）、`ASSETS` | 見 `wrangler.jsonc` |

## 本機執行與部署
```
npm install
node server.js                         # Node 版（記憶體儲存），PORT 預設 10000
npx wrangler dev --local --port 18801  # Worker 版（本機 D1／DO；密鑰放 .dev.vars，已 gitignore）
node tools/build-worker.mjs            # 打包 dist/worker.js
node tools/cf-deploy-code.mjs /tmp/deploy.js [--redeploy] [--secrets s.json]   # 產生部署程式碼，貼進 Cloudflare MCP execute
```
正式站目前在 `https://duck-ledger.gokidsouting.workers.dev`（D1 資料庫 `duck-ledger`，每日 04:17 台北時間的 Cron 清理過期資料與未驗證帳號）。已綁自訂網域與否見 `/workspace/ledger-data/README.md`。
