# 新生兒採買清單 PWA（雙人同步版）

專為手機單手操作設計的 **Mobile-First PWA（Progressive Web App）**，內建由 `newborn_shopping_checklist.csv` 匯入的 **41 項**完整新生兒採買清單（含 25 項★必買、16 項選購、P1/P2/P3 優先順序、國際檢驗標準與日本阿卡醬/百貨採購建議）。

支援：
- 📱 **iOS Safari / Android Chrome「加入主畫面」全螢幕操作**
- 📴 **完全離線瀏覽**（Service Worker 快取靜態資源 + localStorage 離線儲存與待同步佇列）
- 👫 **Google Sheets + Apps Script 雙人雲端同步**（免費、免維護伺服器、試算表也可直接檢視）
- 🇯🇵 **日本採購模式**（集中檢視日本推薦/參考品項、自動標示 `100V 電壓`、`台灣無保固`、`醫療器材`、`70×120cm` 等提醒）
- 💱 **雙幣別金額統計**（TWD 與 JPY 分開統計，並可自訂匯率顯示台幣預估合計）
- 📦 **CSV 匯出 / 匯入備份**（UTF-8 BOM，Excel 開啟不亂碼）

---

## 一、專案結構

```text
newborn-checklist-pwa/
├── index.html                           # PWA 主畫面、儀表板、篩選列、底部抽屜與設定彈窗
├── manifest.json                        # Web App Manifest（standalone、主題色、圖示）
├── sw.js                                # Service Worker（離線快取 + Stale-While-Revalidate）
├── css/
│   └── styles.css                       # 暖粉/象牙白 Mobile-First 樣式系統
├── js/
│   ├── config.js                        # 預設 API 網址、Token 與匯率設定
│   ├── data.js                          # 由 CSV 解析產生的 41 項初始資料
│   ├── csv.js                           # CSV 匯出與匯入解析（兼容中/英表頭）
│   ├── storage.js                       # Offline-First 儲存與雙人同步層
│   ├── ui.js                            # 儀表板、卡片、日本提醒標籤與 Bottom Sheet 渲染
│   └── app.js                           # 主控制器（篩選、搜尋、CRUD、自動同步、SW 註冊）
├── icons/
│   ├── icon-192.png                     # Android 主畫面圖示
│   ├── icon-512.png                     # PWA 啟動畫面 / maskable 圖示
│   ├── apple-touch-icon.png             # iOS Safari 主畫面圖示（180×180）
│   └── favicon.svg                      # 向量 favicon
├── data/
│   └── newborn_shopping_checklist.csv   # 整理完成的 41 項完整 CSV 原始檔
├── backend/
│   └── Code.gs                          # Google Apps Script 後端 API（支援併發鎖定 LockService）
└── README.md                            # 部署與使用說明
```

> **為什麼採用零建置（Zero-Build）純前端架構？**
> 無論您的電腦 Node 版本為何，都可以直接將資料夾部署到 GitHub Pages、Netlify Drop 或 Cloudflare Pages，2 分鐘就能產生 HTTPS PWA 網址在手機上安裝。

---

## 二、雙人同步方案（Google Sheets + Apps Script）

```text
手機 A（妻子）──┐
                ├─> localStorage (即時離線寫入 + 排隊佇列)
                ├─> Google Apps Script Web App (LockService 防止同時寫入衝突)
手機 B（先生）──┘        │
                         ▼
                  Google 試算表（「清單」工作表）
```

- **衝突處理**：以每筆資料的 `updated_at`（ISO 時間戳）較新者為準進行合併。
- **CORS 處理**：前端 `POST` 使用 `text/plain;charset=utf-8`，避免觸發 Google Apps Script 不支援的 `OPTIONS` 預檢請求。
- **離線安全**：在日本商場或地下室沒網路時仍可勾選、記價、填備註，變更會先存入佇列，恢復連線後自動補上傳。

---

## 三、Google Sheets 雙人後端設定步驟（約 3 分鐘）

1. 開啟 Google 雲端硬碟，新增一個空白 **Google 試算表**（例如命名為 `新生兒採買清單DB`）。
2. 將下方工作表分頁重新命名為 `清單`。
3. 上方選單點選 **「擴充功能」→「Apps Script」**。
4. 刪除編輯器內預設的 `myFunction`，將本專案 [backend/Code.gs](backend/Code.gs) 的內容完整貼上。
5. （選填）若想加一層簡易保護，可在 `Code.gs` 中修改：
   ```javascript
   const API_TOKEN = 'baby2026'; // 自行設定密碼
   ```
6. 點選右上角 **「部署」→「新增部署作業」**：
   - 齒輪選取類型：**網頁應用程式**
   - 執行身分：**我**
   - 誰可以存取：**所有人**
7. 點選「部署」並完成 Google 授權（若出現未驗證應用程式警告，點「進階」→「前往專案（不安全）」允許自己建立的腳本）。
8. 複製產生的 **網頁應用程式網址**（格式如 `https://script.google.com/macros/s/AKfycb.../exec`）。
9. 打開手機上的 PWA → 點右上角齒輪 ⚙️ → 貼上該網址（與選填 Token）→ 點 **「儲存並連線同步」**。
   - 第一次連線時，若試算表是空的，App 會自動將 41 項初始清單整批上傳初始化！
   - 之後第二支手機只需填入同一個網址即可同步。

> 小技巧：也可以直接把網址填寫在 `js/config.js` 的 `DEFAULT_GAS_API_URL` 後再部署網站，這樣另一半打開網址就免貼設定！

---

## 四、部署靜態 PWA 到 HTTPS 網址（推薦擇一）

PWA 與 Service Worker 需要 **HTTPS** 環境才能完整啟用「加入主畫面」與離線快取。

### 方案 A：Netlify Drop（最簡單，免安裝工具）
1. 打開 [https://app.netlify.com/drop](https://app.netlify.com/drop)
2. 將整個 `newborn-checklist-pwa` 資料夾拖曳進去。
3. 幾秒後即獲得專屬的 `https://xxxx.netlify.app` 網址！

### 方案 B：GitHub Pages（免費永久）
1. 在 GitHub 建立新 Repository（例如 `newborn-checklist`）。
2. 上傳 `newborn-checklist-pwa` 資料夾內的所有檔案（`index.html`、`manifest.json`、`sw.js`、`css/`、`js/`、`icons/`、`data/`）。
3. 到 Repository 的 **Settings → Pages → Branch** 選擇 `main` / `root` → Save。
4. 取得 `https://<您的帳號>.github.io/newborn-checklist/`。

---

## 五、手機「加入主畫面」教學

### iPhone（iOS Safari）
1. 用 **Safari** 開啟您的 PWA 網址。
2. 點擊底部工具列的 **「分享」圖示**（正方形向上箭頭）。
3. 往下滑選擇 **「加入主畫面」** → 點「新增」。
4. 回到桌面點開圖示，即為全螢幕 App 體驗！

### Android（Chrome）
1. 用 **Chrome** 開啟您的 PWA 網址。
2. 點擊右上角 **「⋮」選單** → **「安裝應用程式」** 或 **「加到主畫面」**。

---

## 六、本機預覽測試

在專案資料夾執行簡易靜態伺服器（請勿直接雙擊 `index.html`，因為 `file://` 協定不會啟用 Service Worker）：

```bash
# 若電腦有安裝 Python
python -m http.server 8080

# 或使用 npx serve
npx serve .
```
接著用瀏覽器打開 `http://localhost:8080` 即可測試。
