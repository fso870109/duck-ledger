# 小鴨家庭記帳本（duck-ledger）

家庭生活開銷記帳（**只記支出**），小鴨主題 UI，可安裝到手機桌面（PWA）。
- 房間 + QR 加入：一人建立房間，另一半掃 QR／點連結／輸入 12 碼代碼即加入，兩支手機即時同步。
- 語音記帳：瀏覽器內建語音辨識（zh-TW），念出讀回、3 秒自動儲存、「對／取消／復原」、連續聆聽。
- 打字快速記：「午餐 120」「捷運40」「昨天超市六百八」。
- 離線優先：沒網路也能記，連線後自動補上傳；伺服器資料遺失時由手機重新補回。

資料與「進銷存」「拍賣場交貨助手」完全分開（獨立專案、獨立資料庫 key 前綴 `duck:`）。

## 結構
- `server.js`：HTTP + WebSocket 同步伺服器（Render 免費 Node web service + Key Value；沒設 `REDIS_URL` 時用記憶體）
- `public/`：前端（`app.js`、`parser.js` 語音／打字解析、`sw.js`、manifest、圖片）
- `tools/ledgerctl.mjs`：命令列（記帳、列出、鏡像），給聊天記帳用
- `test/`：`node --test test/`（解析器、同步）、`node test/ui/e2e.cjs`（兩台瀏覽器端到端，假語音）

## 環境變數
| 名稱 | 說明 |
|---|---|
| `SYNC_SECRET` | 必填（正式環境）。用來產生房間代碼檢查碼與裝置權杖，換掉＝所有裝置需重新加入 |
| `REDIS_URL` | Render Key Value 內部連線字串；未設定則記憶體 |
| `MAX_DEVICES` | 每房間裝置上限，預設 8 |

## 本機執行
```
npm install
PORT=8080 node server.js
```
