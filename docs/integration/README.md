# 小鴨家庭記帳本 — 整合總覽（一頁）

> 文件版本：2026-12-04（台北時間）｜只有文件，沒有改線上程式／設定｜對象：Frank 與「App整合」
> 其他文件：`02-room-sync-protocol.md`（同步協議）、`03-capacitor-google-play.md`（上架）、`04-privacy-data-isolation.md`（隱私）、`05-custom-domain.md`（網域）、`06-decisions-for-frank.md`（要 Frank 決定的事）

## 1. 一句話
純前端網頁程式（手機本機先存、離線可用；以 Capacitor 包成 App 上架，見 03）＋ 一支 Cloudflare Worker（API／帳號／同步）＋ D1（雲端資料）＋ Durable Objects（只做即時推播與密碼雜湊）。家人用「12 碼房間代碼／QR」共用同一本帳；Email 帳號是**選用**的（用來找回家庭、管理成員、方案旗標）。

## 2. 各部分
| 部分 | 是什麼 | 在哪 |
|---|---|---|
| 前端 | 純 HTML/JS（`public/`）：記帳、語音、固定支出、預算、報表…；`sw.js` 離線；資料先存 localStorage；Workers Assets 供應，**靜態檔不算 Worker 請求** | `public/` |
| Worker | `worker/index.js`：路由 `/api/*`、`/ws`、`/healthz`、`/m/*.webmanifest`；核心邏輯在 `lib/core.js`（與執行環境無關，Node 版 `server.js` 共用，供測試） | `worker/`、`lib/` |
| D1 | 資料庫 `duck-ledger`（亞太）：`rooms`（房間 meta、rev、筆數）、`entries`（每筆記錄一列，索引 `rid+r` 做增量同步）、`kv`（帳號、驗證碼雜湊、登入狀態）、`rl`（限流計數） | `lib/d1store.js` |
| Durable Objects | `Room`：每房間一個，只收 WebSocket（Hibernation）並廣播「有新版本」；`Hasher`：做 scrypt 密碼雜湊（免費方案 Worker CPU 只有 10ms，DO 有 30 秒）。**資料不在 DO 裡，在 D1** | `worker/index.js` |
| Cron | 每日 04:17（台北）清理過期驗證碼／限流／未驗證帳號 | `wrangler.jsonc` |
| 現行網址 | https://duck-ledger.gokidsouting.workers.dev（自訂網域未綁，見 05） | |

## 3. 房間同步／QR 流程（細節見 02）
1. 手機 A 按「建立」→ `POST /api/room/create` → 伺服器回 12 碼代碼（9 隨機＋3 檢查碼）、`did`（裝置 id）、`token`。
2. 邀請 = 連結 `https://<網域>/?room=<12碼>`（QR 就是這個連結；也可手動輸入 12 碼）。
3. 手機 B 開連結／掃 QR／輸入代碼 → `POST /api/room/join` → 拿到自己的 `did`＋`token`。
4. 之後每次修改：本機先存 → `POST /api/sync`（送變更、收別人的增量；最後寫入者勝）→ 伺服器廣播 `{"type":"rev"}` 給同房間的 WebSocket → 別的手機收到就立刻 sync。每 30 秒也會輪詢一次當備援。
5. 移除裝置／刪除家庭：伺服器以 WebSocket close code 4001（被移除）／4002（家庭已刪）通知。

## 4. Email 登入與 Resend 寄信
- 帳號：Email＋密碼（scrypt，只存雜湊）＋6 位數驗證碼（15 分鐘，只存雜湊）；登入權杖只存雜湊。註冊、驗證、忘記密碼、刪帳號通知、意見回饋通知、（選用）自動備份信，**全部靠寄信**。
- 寄信走 **Resend**：`lib/mailer.js` 在有 `RESEND_API_KEY`（Worker secret）時呼叫 `https://api.resend.com/emails`，寄件人預設 `小鴨記帳本 <noreply@tansuper.com>`（`MAIL_FROM` 可改）；沒設金鑰 ＝ 寄信關閉 ＝ **無法註冊**（API 回 503，避免產生無法驗證的帳號）。單機與房間代碼不受影響。
- **現況（2026-12-04 01:36 起）：寄信已啟用。** Worker secret `RESEND_API_KEY` 已設為新建的「只能寄信（sending_access）、限定網域 tansuper.com」金鑰（Resend 金鑰名稱 `duck-ledger-worker-2026-12-04`；值不在任何文件或 git）。寄件人 `小鴨記帳本 <noreply@tansuper.com>`（Resend 網域 tansuper.com 狀態 verified、寄信 enabled，追蹤關閉）。
- **已實測（線上）**：用 bot 信箱註冊 → 驗證碼信寄出並收到 → 驗證成功登入 → 忘記密碼寄碼 → 重設成功（舊登入失效）→ 刪除帳號；測試帳號已清除，伺服器回到 0 個帳號。
- 注意：Resend 免費額度與 tansuper.com 其他用途共用（每月 3,000／每日 100 封，2026-12-03 查）；舊的 Render 用金鑰 `duck-ledger-sending-2026-12-03` 仍在 Resend，舊站刪除後可到 Resend 移除（需 Frank 同意）。
- 換金鑰：`node tools/cf-deploy-code.mjs <輸出檔> --redeploy --secrets <只含 RESEND_API_KEY 的 json>` → Cloudflare MCP `execute` 送出 → 刪除暫存檔。

## 5. 舊 Render 站現況與去留
| 項目 | 現況（2026-12-04 01:xx 查） |
|---|---|
| Render 服務 `duck-ledger`（free） | **Frank 已決定刪除，但 Render MCP 沒有刪除工具，尚待 Frank 在後台按刪除**（見 06 #3）。目前仍運作，部署版本 commit `bea0d3d`（2026-12-03 10:24 台北，手動部署；**之後的 GitHub push 不會自動部署**，因為部署觸發是 API）。資料是空的（Frank 房間 0 筆）。免費方案閒置 15 分鐘休眠，今天實測喚醒約 16 秒 |
| 儲存 | 它用的是 Render 免費 Key Value，**只存記憶體、重啟即清空** |
| ⚠️ **Key Value `auction-bid-sync-kv`** | **這是「拍賣標貨助手」(`auction-bid-sync`) 的資料庫，不是小鴨專用**（Render 免費方案每個工作區只能有 1 個 Key Value，小鴨當初是共用它，資料用 `duck:` 前綴隔開）。**刪掉它會讓拍賣標貨助手壞掉。** 刪小鴨舊站時**只能刪 `duck-ledger` 服務，不能刪這個 Key Value**（若要清小鴨資料：只刪 `duck:` 前綴的 key，Frank 房間是空的，其實不需要） |
| 去留選項 | **A. 刪掉 `duck-ledger` 服務（建議，仍需 Frank 明確授權；Key Value 保留）**：省事、避免兩邊分叉；需先確認 App 內／聊天端沒有指向舊網址。**B. 停用（suspend）**：可回復、不刪，但 Render MCP 沒有 suspend 工具，要到後台操作。**C. 保留不動**：免費、無害，但手機若還開著舊網址，資料會寫到舊站（會被重啟清空）→ 容易混亂。 |
| Render MCP 能力 | 沒有刪除工具；刪除要在 Render 後台由 Frank 操作 |
| 最後一點 | 網頁版的本機資料是「以網址為單位」：想從舊網址搬到新網址，要在新網址用同一組房間代碼重新加入（代碼沿用）。目前舊站是空的。**之後以 App 上架（Capacitor），網頁版不再提供「加到主畫面」引導（2026-12-04 已從程式移除，見 03）** |

## 6. 免費額度（Cloudflare Free，UTC 00:00＝台北 08:00 重置）
Workers 10 萬請求／天（超過回 1027，同步／帳號失敗，App 仍可本機記帳）、D1 讀 500 萬／寫 10 萬列／天、DO 10 萬請求／天。詳見 `/workspace/ledger-data/INFRA_COSTS.md`、`README.md` 的額度表。

## 7. 測試
`npm test`（71 個）、`npm run test:d1`、`E2E_BASE=<網址> node test/ui/e2e.cjs`、`test/live-ws.cjs`（兩端 WebSocket）、`npm run fabcheck`。
