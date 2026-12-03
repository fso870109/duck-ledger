# 以 App 上架：Capacitor → Google Play（第一階段）／iOS（第二階段）

> 方針（Frank 2026-12-04 確認）：**全部以「App」上架**；網頁版不再有「加到主畫面／安裝」引導（程式已移除，見文末「已改的程式」）。**Google Play 優先，iOS 第二階段。**
> 本文件**不送審、不開任何帳號、不花錢**。參考做法：「廁靈靈」`/workspace/wcf-app`（`docs/android-app.md`：Capacitor 8.6.2＋`@capacitor-community/admob` 8.4.2、targetSdk 36、App ID `com.nearbytoilet.app`、已進入封閉測試）與其對話紀錄（已滿 12 人、14 天倒數中）。
> 價格與規定查證日 2026-12-04；送審前請再核對。

## 1. 目前缺什麼（記帳本 → App）
| # | 缺口 | 說明 | 工作量（粗估，未壓測） |
|---|---|---|---|
| 1 | **沒有 Capacitor 專案** | repo 沒有 `capacitor.config`、`android/`；`public/` 是純靜態檔，可直接當 `webDir` | 0.5 天 |
| 2 | **API／WebSocket 位址是相對路徑** | 網頁版用 `/api/...`、`/ws`；包成 App 後頁面來源是 `https://localhost`（或自訂 hostname），要改成「App 內用絕對網址（正式網域）」，Worker 要加 **CORS**（允許 Capacitor 來源）。廁靈靈沒有後端所以沒遇到這題 | 0.5–1 天 |
| 3 | **語音記帳在 App 內不能用**（最大風險） | 現在用瀏覽器 `webkitSpeechRecognition`；**Android WebView 看起來有這個 API 但實際不運作**（Chromium 長年問題；Capacitor 社群文章也證實）。要改用原生外掛 `@capacitor-community/speech-recognition`（Android 走系統 `SpeechRecognizer`，需 `RECORD_AUDIO`）；有已知小 bug（連按每兩次失敗，需 patch）。朗讀（`speechSynthesis`）、震動、QR 掃描（相機）要實機測 | 2–3 天（含實機測試）|
| 4 | **邀請連結要能開 App** | 現在邀請是網頁連結 `/?room=CODE`。上架後需 **Android App Links**（網域根目錄放 `/.well-known/assetlinks.json`＋`intent-filter autoVerify`），連結才會直接開 App；沒綁自訂網域前 workers.dev 也可放，但**網域一換，App Links、AdMob app-ads.txt 都要跟著換** → 先決定網域（見 05） | 0.5 天（網域就緒後）|
| 5 | **Service Worker** | App 內檔案已打包，離線不需要 SW；建議在原生環境不註冊 SW（避免新舊快取打架）。我已加好 `Capacitor.isNativePlatform()` 判斷給「開啟即聽」用（見文末），SW 註冊判斷還沒改 | 0.2 天 |
| 6 | 圖示／商店素材 | 現有 `icons/` 有 192／512；缺：自適應圖示（前景＋背景）、Play 商店圖示 512、**精選圖片 1024×500**、手機截圖（至少 2 張）、短／長描述（zh-TW）。可比照 `/workspace/play-listing/` | 1 天 |
| 7 | 簽署金鑰 | 要產生**上傳金鑰（keystore）**，密碼只存在 `/home/box/.secrets/` 並備份到 bot store，**不進 git**（廁靈靈做法）；Play 端開 **Play App Signing** | 0.2 天（需 Frank 同意產生）|
| 8 | 政策頁／隱私 | 已有 `/privacy.html`、`/terms.html`、`/deletion.html`（草稿，**需律師審閱**）；**目前寫「沒有廣告、沒有第三方追蹤」，加 AdMob 後必須改**（見 04） | 0.5 天＋律師 |
| 9 | 帳號刪除網址 | Play 要求有「App 內＋網頁」刪除帳號與資料的說明（已有 `/deletion.html`、App 內刪除）→ 確認符合 | 0.2 天 |
| 10 | 開發環境 | `/workspace/android` 已有 JDK 與 Android SDK（`env.sh`），可本機建 AAB（廁靈靈已用同法）；Gradle 要 `compileSdk/targetSdk 36`、minSdk 24 | — |

## 2. Google Play 上架步驟（按順序；★＝要 Frank 本人或授權）
1. **決定**：套件名稱（建議 `com.tansuper.ledger`，**一旦上架不能改**）、App 名稱、網域、第一版要不要含廣告／訂閱（見 06）。★
2. 建 Capacitor 專案（`npm i @capacitor/core @capacitor/android @capacitor/cli`；`npx cap init 小鴨家庭記帳本 com.tansuper.ledger --web-dir public`；`npx cap add android`）；設 `targetSdk 36`、`minSdk 24`。
3. 改 API 位址＋CORS、換原生語音、App Links、關 SW（第 1 節 #2–#5）。
4. **debug 版在實機測**（語音、朗讀、相機掃發票／房間 QR、兩台手機同步、被移除裝置的提示）。★ 需要一支 Android 手機（廁靈靈是 Frank 自己的手機）。
5. 產生上傳金鑰、建 `release` 簽署設定；`./gradlew bundleRelease` 產出 `.aab`（`source /workspace/android/env.sh`）。★ 金鑰
6. **Play Console（個人帳號，Frank 已有；開發者費 US$25 已付過一次，不會再收）**：建立 App（免費、zh-TW、App）；填 **隱私權政策網址、資料安全性、內容分級、目標對象（18 歲以上）、廣告聲明、財務功能聲明、帳號刪除**。★
   - **財務功能聲明**：依 Play 官方說明與社群說明，**只讓使用者自己記帳、沒有銀行連線／貸款／支付／投資建議** → 選「My app doesn't provide any financial features」；這是我讀官方文件後的判斷，**不是 Google 的保證**，送出前請 Frank 再看一次選項。
   - **Data safety**：見 04（記帳資料屬「財務資訊 → 其他財務資訊」）。
7. **內部測試**上傳 `.aab`（第一次選 Google 管理簽署金鑰）；再把 **App signing 的 SHA-256** 填進 `assetlinks.json`（部署到網域根目錄）。★
8. **封閉測試：至少 12 位測試者連續 14 天**（個人帳號 2023-11-13 後建立者適用；**每個新 App 各自要做一次**，不是整個帳號一次）。招募方式與合規清單見 `/workspace/nearbytoilet-compliance/tester_recruit_compliance.md`（不要給獎勵換評論、不要公開收 Gmail、成人招募）。可沿用廁靈靈的測試者名單，但**對方要各自選擇加入新 App 的測試並連續 14 天**。★
9. 14 天滿、人數仍 ≥12 → Console 儀表板「申請正式版」→ 回答問卷 → Google 審查（官方說通常 7 天或更短，可能更久）→ 正式上架。★（這一步是「送審」，本文件不做。）

## 3. AdMob：開啟 App 就有廣告
- 套件：`@capacitor-community/admob`（廁靈靈用 8.4.2）。AdMob 帳號 Frank 已有（廁靈靈在用，發行商 ID 在 `/workspace/wcf-app/docs/android-app.md`）；需在 AdMob **新增「小鴨家庭記帳本」Android 應用程式**，取得 App ID 與廣告單元 ID（橫幅，或開啟 App 的「開啟式廣告 App Open」）。★（要 Frank 在 AdMob 後台操作或授權）
- 開發階段**一律用 Google 官方測試廣告 ID**（廁靈靈的做法：debug＝測試 ID＋`isTesting: true`，release＝正式 ID）。**不要用正式 ID 在自己手機上亂點**（會被判無效流量）。
- **「開啟 App 就有廣告」**：Google 官方有 **App Open 廣告格式**；規範是「不得遮擋或誤導點擊」。**記帳 App 建議只在「冷啟動」顯示，不要在按語音鈕、輸入金額、確認儲存時彈出，語音辨識期間更不能有任何廣告**。橫幅則固定在底部、避開底部分頁與浮動按鈕（廁靈靈用 `--wc-ad-h` 預留高度的做法可直接沿用）。
- **歐盟／英國／瑞士**使用者要 UMP 同意流程（台灣不強制，但要做否則歐盟使用者無廣告）；廁靈靈已呼叫 UMP。AdMob 後台「隱私權與訊息」要建立並發布訊息。★
- `app-ads.txt`：要放在 Play 商店頁填的「開發者網站」網域根目錄；Workers Assets 可直接放 `public/app-ads.txt`。**放在哪個網域待決定**（廁靈靈放 nearbytoilet.com；記帳本若用 ledger.tansuper.com，要確認 Play 開發者網站欄位指向誰，見 06）。
- 隱私政策與資料安全表衝突點見 04。

## 4. Play Billing：月費訂閱（去廣告＋雲端同步）
- **費用（官方，2026-06-30 起）**：訂閱（自動續訂）服務費 10%＋Play 帳單處理費 5%（美、英、歐洲經濟區）；**台灣屬「其餘市場」＝訂閱 15%**。換句話說，每收 100 元，Google 抽約 15 元（稅另計）。
- **Billing Library**：新 App 與更新必須用 **PBL 8（含）以上**（PBL 7 的期限是 2026-08-31）。
- **兩種做法（簡單優先，請 Frank 決定）**：
  - **A. RevenueCat 外掛 `@revenuecat/purchases-capacitor`**（MIT，支援 Capacitor 8；一個外掛同時包 Google Play 與 iOS StoreKit，自帶收據驗證與到期同步）。優點：**最少程式碼、之後 iOS 直接共用**；缺點：多一個第三方服務（要開 RevenueCat 帳號；**收費方式我這次沒查證**，免費額度也沒查），訂閱狀態經第三方，隱私政策／Data safety 要揭露；Android 要把 Activity `launchMode` 改成 `standard` 或 `singleTop`。
  - **B. 直接用 Play Billing 外掛＋自己驗證**：App 取得購買權杖 → Worker 呼叫 Google Play Developer API（要建 Google Cloud 服務帳號並在 Play Console 授權）驗證 → 更新帳號 `plan`（後端已有 Free／Plus 旗標：`PLANS_ENFORCED`、`/api/admin/set-plan`）；還要處理續訂／取消／退款（Pub/Sub 即時通知或定期重查）。優點：沒有第三方；缺點：要寫與維護的東西多很多。
- **產品設計要先決定**：目前「房間代碼同步」對所有人免費。若改成「**雲端同步＝付費**」就是**拿掉現有免費功能**（需 Frank 決定是否合理、現有使用者怎麼辦）。「訂閱＝去廣告＋雲端同步」需要**帳號（Email）才能跨裝置確認訂閱**，所以付費者必須註冊 → **前提是補好寄信金鑰（README §4）**。
- Play Console 要做的（★ Frank）：付款資料（收款帳戶／稅務）、建立訂閱產品與基本方案（月費價格由 Frank 定）、設定 License testers 測試購買。Play 對訂閱的要求：價格與續訂條件清楚、可輕鬆取消、「回復購買」。
- 台灣稅務與發票：見 `/workspace/ledger-data/PAYMENTS.md`。

## 5. 第二階段：iOS（Google Play 上線後再做，這份只列重點）
- 需 **Apple Developer Program（US$99／年，Frank 付）**；Capacitor 可產 iOS 專案，但**打包送審需要 Mac／Xcode**——我的主機是 Linux，只能用雲端 Mac／CI（如 Codemagic、Xcode Cloud；廁靈靈對話裡也是這樣評估）。
- Apple 規則重點：訂閱必須用 **App 內購買（StoreKit）**（RevenueCat 方案可一併處理）；要有原生價值（語音、本機通知等，避免被當成「網站包裝」）；AdMob 個人化廣告需 **App Tracking Transparency 提示**；隱私營養標籤。這些規則細節我這次沒逐條查證，到第二階段再查。

## 6. 時程與費用（粗估）
- 開發（含實機測試）約 5–8 個工作天（語音原生化與 API/CORS 是大頭）；封閉測試最短 14 天；審查數天。
- 新增費用：**US$0**（Play 開發者帳號、AdMob 帳號已有）；訂閱成交後 Google 抽 15%。RevenueCat 若採用，費用另查。
- 網域費用：ledger.tansuper.com 用既有網域，無額外費用。

## 7. 已改的程式（2026-12-04，已部署，commit `a99e1ab`）
網頁版**本來就沒有**「加到主畫面」橫幅或 `beforeinstallprompt`（沒有安裝引導元件），只有幾處文字提到主畫面／桌面圖示，已移除或改寫：
- `public/app.js`：LINE 內建瀏覽器提示不再說「再加到主畫面」；設定「開啟即聽」說明改成「打開 App 就直接開始說」；`isStandalone()` 加上 `Capacitor.isNativePlatform()`（App 內視同獨立視窗，讓「開啟即聽」在 App 內有效）；兩處註解改寫。
- `public/sw.js`、`public/index.html`：快取版本 v9 → v10（讓舊使用者拿到新檔）。
- `README.md`：改成以 App 上架的說法。
- **刻意沒動**：`manifest.webmanifest` 與 `/m/<代碼>.webmanifest`（它們讓瀏覽器「能」安裝，但不會主動提示；Capacitor 內不使用）。若 Frank 連瀏覽器選單裡的「安裝應用程式」也要關掉，就要移除 `<link rel="manifest">`，這會同時失去 PWA 能力與 `?room=` 專屬啟動網址 → 列在 06 待決定。
