// 應用程式與雙人同步設定檔
// 若要部署給兩支手機「免手動輸入網址」直接使用，可在這裡直接填入預設 GAS_API_URL 與 TOKEN。
window.APP_CONFIG = {
  // 例如：'https://script.google.com/macros/s/AKfycbxxxx/exec'
  DEFAULT_GAS_API_URL: 'https://script.google.com/macros/s/AKfycbyQz2zZth1LRgIKvIzXhakXnL51ri9_638t68Ih13Tt8utNiSW-FiiYsLydBI-Ap9on/exec',
  // 選填：與 backend/Code.gs 中的 API_TOKEN 一致
  DEFAULT_GAS_TOKEN: '',
  // 預設日幣兌台幣匯率（可於 App 設定頁隨時修改）
  DEFAULT_JPY_RATE: 0.215,
  // localStorage 儲存鍵名
  STORAGE_KEYS: {
    ITEMS: 'newborn_checklist_items_v1',
    SETTINGS: 'newborn_checklist_settings_v1',
    META: 'newborn_checklist_meta_v1',
    PENDING_QUEUE: 'newborn_checklist_queue_v1'
  },
  // 切回前景時自動背景同步的間隔（毫秒）
  AUTO_SYNC_INTERVAL_MS: 60000
};
