// Offline-First 資料儲存與 Google Apps Script 雙人同步層
window.StorageService = (function () {
  const { STORAGE_KEYS, DEFAULT_GAS_API_URL, DEFAULT_GAS_TOKEN, DEFAULT_JPY_RATE } = window.APP_CONFIG;

  function loadSettings() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEYS.SETTINGS) || '{}');
      return {
        gasUrl: (saved.gasUrl !== undefined ? saved.gasUrl : DEFAULT_GAS_API_URL) || '',
        gasToken: (saved.gasToken !== undefined ? saved.gasToken : DEFAULT_GAS_TOKEN) || '',
        jpyRate: Number(saved.jpyRate) > 0 ? Number(saved.jpyRate) : DEFAULT_JPY_RATE
      };
    } catch (_) {
      return {
        gasUrl: DEFAULT_GAS_API_URL,
        gasToken: DEFAULT_GAS_TOKEN,
        jpyRate: DEFAULT_JPY_RATE
      };
    }
  }

  function saveSettings(settings) {
    localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(settings));
  }

  function loadMeta() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEYS.META) || '{}');
    } catch (_) {
      return {};
    }
  }

  function saveMeta(meta) {
    localStorage.setItem(STORAGE_KEYS.META, JSON.stringify(meta));
  }

  function loadItems() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.ITEMS);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length >= 0) {
          return parsed;
        }
      }
    } catch (_) {
      // Fallback to initial data
    }
    const seed = (window.INITIAL_ITEMS || []).map((item) => ({ ...item }));
    saveItems(seed);
    return seed;
  }

  function saveItems(items) {
    localStorage.setItem(STORAGE_KEYS.ITEMS, JSON.stringify(items));
  }

  function resetToDefault() {
    const now = new Date().toISOString();
    const seed = (window.INITIAL_ITEMS || []).map((item) => ({
      ...item,
      updated_at: now
    }));
    saveItems(seed);
    return seed;
  }

  function loadQueue() {
    try {
      const q = JSON.parse(localStorage.getItem(STORAGE_KEYS.PENDING_QUEUE) || '[]');
      return Array.isArray(q) ? q : [];
    } catch (_) {
      return [];
    }
  }

  function saveQueue(q) {
    localStorage.setItem(STORAGE_KEYS.PENDING_QUEUE, JSON.stringify(q));
  }

  function enqueueOp(op) {
    const settings = loadSettings();
    if (!settings.gasUrl) return;
    const q = loadQueue();
    q.push({ ...op, queued_at: new Date().toISOString() });
    saveQueue(q);
  }

  // 以 updated_at 較新者勝出的合併邏輯（簡單可靠的雙人協作）
  function mergeLists(localItems, remoteItems) {
    const map = new Map();
    localItems.forEach((it) => map.set(it.id, it));

    remoteItems.forEach((remote) => {
      if (!remote || !remote.id) return;
      const local = map.get(remote.id);
      if (!local) {
        map.set(remote.id, remote);
      } else {
        const localTime = Date.parse(local.updated_at || 0) || 0;
        const remoteTime = Date.parse(remote.updated_at || 0) || 0;
        if (remoteTime >= localTime) {
          map.set(remote.id, remote);
        }
      }
    });

    return Array.from(map.values());
  }

  async function postToGas(payload) {
    const { gasUrl, gasToken } = loadSettings();
    if (!gasUrl) throw new Error('尚未設定 Google Apps Script URL');

    // 使用 text/plain 避免觸發 GAS 不支援的 CORS preflight (OPTIONS)
    const res = await fetch(gasUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        token: gasToken || '',
        ...payload
      })
    });

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const json = await res.json();
    if (json.ok === false) {
      throw new Error(json.error || '同步 API 回傳錯誤');
    }
    return json;
  }

  async function fetchRemoteItems() {
    const { gasUrl, gasToken } = loadSettings();
    if (!gasUrl) return null;

    const url = new URL(gasUrl);
    url.searchParams.set('action', 'list');
    if (gasToken) url.searchParams.set('token', gasToken);
    url.searchParams.set('_ts', String(Date.now()));

    const res = await fetch(url.toString(), { method: 'GET' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    if (json.ok === false) throw new Error(json.error || '讀取雲端資料失敗');
    return Array.isArray(json.items) ? json.items : [];
  }

  async function pushUpsert(item) {
    const settings = loadSettings();
    if (!settings.gasUrl) return { skipped: true };
    try {
      await postToGas({ action: 'upsert', item });
      saveMeta({ ...loadMeta(), lastSyncAt: new Date().toISOString(), lastError: '' });
      return { ok: true };
    } catch (err) {
      enqueueOp({ action: 'upsert', item });
      saveMeta({ ...loadMeta(), lastError: err.message });
      return { ok: false, error: err.message };
    }
  }

  async function pushDelete(id) {
    const settings = loadSettings();
    if (!settings.gasUrl) return { skipped: true };
    try {
      await postToGas({ action: 'delete', id });
      saveMeta({ ...loadMeta(), lastSyncAt: new Date().toISOString(), lastError: '' });
      return { ok: true };
    } catch (err) {
      enqueueOp({ action: 'delete', id });
      saveMeta({ ...loadMeta(), lastError: err.message });
      return { ok: false, error: err.message };
    }
  }

  async function syncAll(localItems) {
    const settings = loadSettings();
    if (!settings.gasUrl) {
      return { ok: false, localOnly: true, items: localItems };
    }

    // 1. 先重送離線期間排隊的異動
    const queue = loadQueue();
    if (queue.length > 0) {
      const remaining = [];
      for (const op of queue) {
        try {
          await postToGas(op);
        } catch (_) {
          remaining.push(op);
        }
      }
      saveQueue(remaining);
    }

    // 2. 抓回雲端清單
    const remoteItems = await fetchRemoteItems();

    // 3. 若雲端完全空白（第一次初始化），把本機 41 項整批上傳
    if (remoteItems.length === 0 && localItems.length > 0) {
      await postToGas({ action: 'bulk_replace', items: localItems });
      const now = new Date().toISOString();
      saveMeta({ lastSyncAt: now, lastError: '' });
      return { ok: true, items: localItems, pushedSeed: true, syncedAt: now };
    }

    // 4. 合併雲端與本機
    const merged = mergeLists(localItems, remoteItems);
    saveItems(merged);
    const now = new Date().toISOString();
    saveMeta({ lastSyncAt: now, lastError: '' });
    return { ok: true, items: merged, syncedAt: now };
  }

  async function pushBulkReplace(items) {
    const settings = loadSettings();
    if (!settings.gasUrl) return { skipped: true };
    await postToGas({ action: 'bulk_replace', items });
    saveMeta({ ...loadMeta(), lastSyncAt: new Date().toISOString(), lastError: '' });
    return { ok: true };
  }

  return {
    loadSettings,
    saveSettings,
    loadMeta,
    saveMeta,
    loadItems,
    saveItems,
    resetToDefault,
    loadQueue,
    pushUpsert,
    pushDelete,
    syncAll,
    pushBulkReplace
  };
})();
