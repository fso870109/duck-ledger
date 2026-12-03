# ledger.tansuper.com 綁定：還缺什麼

> 2026-12-04（台北）。未做任何綁定，未用變通手法。**Frank 已決定暫時不綁，繼續用 workers.dev**；下列內容保留給之後（上架 Play 前）使用。

## 現況
- Worker `duck-ledger` 目前在 **https://duck-ledger.gokidsouting.workers.dev**（Cloudflare 帳號 id `2473290cc68e0f604d698d411fd22251`；`whoami` 回傳登入者 `fso870109@gmail.com`）。
- 目前連接的 Cloudflare MCP 帳號（名稱 tansuper）**只有一個 zone：`nearbytoilet.com`**（2026-12-03 查過）。
- **`tansuper.com` 的 DNS 區在另一個 Cloudflare 帳號**（NS 指向別的帳號）。Workers 的自訂網域／路由**必須和 zone 在同一個 Cloudflare 帳號**，所以現在綁不了。

## 缺的東西（要 Frank 補，擇一）
### 方案 A（建議，風險最小）：用「擁有 tansuper.com 的那個帳號」重新連接 MCP
需要該帳號的 API 權限（Token／OAuth 範圍）至少包含：
1. **Account → Workers Scripts：Edit**（部署 Worker、設定 secrets、Cron）
2. **Account → D1：Edit**（建立 `duck-ledger` 資料庫並套用 schema）
3. **Account → Workers Routes／Custom Domains（Zone → Workers Routes：Edit）**
4. **Zone → DNS：Edit**（建立 `ledger` 的 DNS／自訂網域記錄）
5. **Zone → Zone：Read** 與 **Account → Account Settings：Read**
6. Durable Objects 與 Workers Assets 不另需權限（含在 Workers Scripts 內）；該帳號必須是 Workers **免費或付費皆可**，但要**能建立 SQLite 版 Durable Objects**（免費方案可）。
做法：資料還是空的（Frank 房間 0 筆），所以**在新帳號重建 D1＋Worker（約 30 分鐘）即可**，沿用同一組 `SYNC_SECRET`（房間代碼不變），再補 `RESEND_API_KEY`；完成後舊 workers.dev（在目前帳號）停用或保留。
### 方案 B：把 `tansuper.com` 搬進目前這個帳號
需 Frank 先在舊帳號匯出 DNS、**把所有既有記錄（含 Resend 的 SPF／DKIM／MX、網站、其他子網域）完整搬過來**，再改網域註冊商的 NS。**風險高**：tansuper.com 上有哪些服務我沒查過，搬錯會讓信件或網站中斷。不建議。
### 方案 C：不綁網域，維持 workers.dev（$0、最簡單）
缺點：網址較醜；App Links／`app-ads.txt` 都綁在 workers.dev 上，**日後換網域要重做**（App 已上架後換網址代價很大）。若要上架 Play，**建議在送測前就定案網域**。

## 其他注意
- 寄件人網域 `noreply@tansuper.com` 與 Worker 網域無關（Resend 驗證的是 tansuper.com 的 DNS）。
- 綁網域後要更新：`tools/ledgerctl.mjs`／`tools/adminctl.mjs`／`test/live-account.cjs` 預設網址、`/workspace/ledger-data/private/room.json`、`admin.json` 的 url、邀請卡 QR、`assetlinks.json`、`app-ads.txt`、各文件網址。
- 不建議的做法（會被當成變通）：在目前帳號用 Worker 去反向代理 tansuper.com 的網址、改 DNS 指到 workers.dev（Cloudflare 以 Host 路由，且請求數會翻倍）。
