// 主應用程式控制層：狀態管理、篩選搜尋、CRUD、雙人同步、CSV 匯入匯出、Service Worker
(function () {
  const STATUS_CYCLE = ['未購買', '已購買', '考慮中', '恩典牌或免買'];

  const state = {
    items: [],
    settings: {},
    category: '全部',
    quickFilter: 'all', // all | required | p1 | japan | pending
    search: '',
    activeDetailId: null,
    isSyncing: false
  };

  function getFilteredItems() {
    const q = state.search.trim().toLowerCase();
    return state.items.filter((item) => {
      if (state.category !== '全部' && item.category !== state.category) {
        return false;
      }

      if (state.quickFilter === 'required' && item.is_required !== '必買') return false;
      if (state.quickFilter === 'p1' && item.priority !== 'P1') return false;
      if (state.quickFilter === 'japan' && !item.japan_available) return false;
      if (state.quickFilter === 'pending' && item.status !== '未購買') return false;

      if (q) {
        const haystack = [
          item.item_name,
          item.category,
          item.brands_and_models,
          item.japan_models,
          item.selection_criteria,
          item.buy_location,
          item.notes
        ].join(' ').toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });
  }

  function renderAll() {
    const isJapanMode = state.quickFilter === 'japan';
    UIRenderer.updateDashboard(state.items, state.settings.jpyRate);
    UIRenderer.renderCards(getFilteredItems(), { isJapanMode });

    document.getElementById('jpBanner').classList.toggle('hidden', !isJapanMode);
    document.getElementById('jpModeTopBtn').classList.toggle('active-jp', isJapanMode);

    const hasFilter = state.category !== '全部' || state.quickFilter !== 'all' || state.search.trim() !== '';
    document.getElementById('resetFiltersBtn').classList.toggle('hidden', !hasFilter);
    document.getElementById('clearSearchBtn').classList.toggle('hidden', state.search.trim() === '');

    document.querySelectorAll('#quickFilterRow .chip-quick').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.quick === state.quickFilter);
    });
    document.querySelectorAll('#categoryRow .cat-pill').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.cat === state.category);
    });
  }

  function updateSyncStatusDisplay() {
    const { gasUrl } = state.settings;
    const meta = StorageService.loadMeta();
    const queueLen = StorageService.loadQueue().length;
    const metaEl = document.getElementById('syncMetaInfo');

    if (!gasUrl) {
      UIRenderer.updateSyncBadge('local', '本機離線模式');
      if (metaEl) metaEl.textContent = '目前使用本機離線儲存（localStorage）。填入 GAS 網址後即可雙人雲端同步。';
      return;
    }

    if (state.isSyncing) {
      UIRenderer.updateSyncBadge('syncing', '同步中…');
      return;
    }

    if (queueLen > 0) {
      UIRenderer.updateSyncBadge('error', `待同步 ${queueLen} 筆`);
      if (metaEl) metaEl.textContent = `有 ${queueLen} 筆離線變更等待上傳。網路恢復後點「立即同步」。`;
      return;
    }

    if (meta.lastSyncAt) {
      const t = UIRenderer.formatShortTime(meta.lastSyncAt);
      UIRenderer.updateSyncBadge('online', `已同步 ${t}`);
      if (metaEl) metaEl.textContent = `已連線至 Google Sheets，最後同步時間：${t}`;
    } else {
      UIRenderer.updateSyncBadge('online', '已設定雲端');
      if (metaEl) metaEl.textContent = '已填入 GAS 網址，點「立即同步」以更新資料。';
    }
  }

  async function runSync(silent = false) {
    if (!state.settings.gasUrl || state.isSyncing) return;
    state.isSyncing = true;
    updateSyncStatusDisplay();
    try {
      const res = await StorageService.syncAll(state.items);
      if (res.ok) {
        state.items = res.items;
        renderAll();
        if (state.activeDetailId) {
          const updated = state.items.find((i) => i.id === state.activeDetailId);
          if (updated) UIRenderer.renderDetailSheet(updated);
        }
        if (!silent) {
          UIRenderer.showToast(res.pushedSeed ? '已初始化雲端試算表並上傳清單' : '雲端同步完成');
        }
      }
    } catch (err) {
      UIRenderer.updateSyncBadge('error', '同步失敗');
      const metaEl = document.getElementById('syncMetaInfo');
      if (metaEl) metaEl.textContent = `同步失敗：${err.message}（請確認 GAS 網址、權限與 Token）`;
      if (!silent) UIRenderer.showToast(`同步失敗：${err.message}`);
    } finally {
      state.isSyncing = false;
      updateSyncStatusDisplay();
    }
  }

  function openSheet(id) {
    const el = document.getElementById(id);
    el.classList.remove('hidden');
    el.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
  }

  function closeSheet(id) {
    const el = document.getElementById(id);
    el.classList.add('hidden');
    el.setAttribute('aria-hidden', 'true');
    if (id === 'detailOverlay') state.activeDetailId = null;
    if (!document.querySelector('.sheet-overlay:not(.hidden)')) {
      document.body.style.overflow = '';
    }
  }

  async function setItemStatus(id, newStatus) {
    const idx = state.items.findIndex((i) => i.id === id);
    if (idx === -1) return;
    const updated = {
      ...state.items[idx],
      status: newStatus,
      updated_at: new Date().toISOString()
    };
    state.items[idx] = updated;
    StorageService.saveItems(state.items);
    renderAll();

    if (state.activeDetailId === id) {
      UIRenderer.renderDetailSheet(updated);
    }

    UIRenderer.showToast(`已更新為「${newStatus}」`);
    await StorageService.pushUpsert(updated);
    updateSyncStatusDisplay();
  }

  function openDetail(id) {
    const item = state.items.find((i) => i.id === id);
    if (!item) return;
    state.activeDetailId = id;
    UIRenderer.renderDetailSheet(item);
    openSheet('detailOverlay');
  }

  function openForm(item = null) {
    document.getElementById('formTitle').textContent = item ? '編輯品項' : '新增品項';
    document.getElementById('fieldId').value = item ? item.id : '';
    document.getElementById('fieldName').value = item ? item.item_name : '';
    document.getElementById('fieldCategory').value = item ? item.category : (state.category !== '全部' ? state.category : '餵養用品');
    document.getElementById('fieldQty').value = item ? item.qty : '1';
    document.getElementById('fieldRequired').value = item ? item.is_required : '必買';
    document.getElementById('fieldPriority').value = item ? item.priority : 'P1';
    document.getElementById('fieldStatus').value = item ? item.status : '未購買';
    document.getElementById('fieldPrice').value = item ? item.actual_price : '';
    document.getElementById('fieldCurrency').value = item ? (item.currency || 'TWD') : (state.quickFilter === 'japan' ? 'JPY' : 'TWD');
    document.getElementById('fieldLocation').value = item ? item.buy_location : (state.quickFilter === 'japan' ? '日本阿卡醬 (Akachan Honpo)' : '');
    document.getElementById('fieldNotes').value = item ? item.notes : '';
    document.getElementById('fieldJapanAvail').checked = item ? Boolean(item.japan_available) : (state.quickFilter === 'japan');
    document.getElementById('fieldJapanModels').value = item ? item.japan_models : '';
    document.getElementById('fieldBrands').value = item ? item.brands_and_models : '';
    document.getElementById('fieldCriteria').value = item ? item.selection_criteria : '';

    openSheet('formOverlay');
  }

  async function handleFormSubmit(e) {
    e.preventDefault();
    const idInput = document.getElementById('fieldId').value.trim();
    const name = document.getElementById('fieldName').value.trim();
    if (!name) return;

    const jpModels = document.getElementById('fieldJapanModels').value.trim();
    const jpAvail = document.getElementById('fieldJapanAvail').checked;
    let jpTag = 'not_recommended';
    if (jpAvail) {
      jpTag = jpModels.startsWith('【參考】') ? 'reference' : 'recommended';
    }

    const record = {
      id: idInput || `item_${Date.now()}`,
      category: document.getElementById('fieldCategory').value,
      item_name: name,
      is_required: document.getElementById('fieldRequired').value,
      priority: document.getElementById('fieldPriority').value,
      qty: document.getElementById('fieldQty').value.trim(),
      status: document.getElementById('fieldStatus').value,
      brands_and_models: document.getElementById('fieldBrands').value.trim(),
      japan_available: jpAvail,
      japan_tag: jpTag,
      japan_models: jpModels,
      selection_criteria: document.getElementById('fieldCriteria').value.trim(),
      actual_price: document.getElementById('fieldPrice').value.trim(),
      currency: document.getElementById('fieldCurrency').value,
      buy_location: document.getElementById('fieldLocation').value.trim(),
      notes: document.getElementById('fieldNotes').value.trim(),
      updated_at: new Date().toISOString()
    };

    const existingIdx = state.items.findIndex((i) => i.id === record.id);
    if (existingIdx >= 0) {
      state.items[existingIdx] = record;
    } else {
      state.items.unshift(record);
    }

    StorageService.saveItems(state.items);
    closeSheet('formOverlay');
    renderAll();

    if (state.activeDetailId === record.id) {
      UIRenderer.renderDetailSheet(record);
    }

    UIRenderer.showToast(existingIdx >= 0 ? '已儲存變更' : '已新增品項');
    await StorageService.pushUpsert(record);
    updateSyncStatusDisplay();
  }

  async function handleDeleteItem(id) {
    const item = state.items.find((i) => i.id === id);
    if (!item) return;
    if (!window.confirm(`確定要刪除「${item.item_name}」嗎？`)) return;

    state.items = state.items.filter((i) => i.id !== id);
    StorageService.saveItems(state.items);
    closeSheet('detailOverlay');
    renderAll();
    UIRenderer.showToast('已刪除品項');
    await StorageService.pushDelete(id);
    updateSyncStatusDisplay();
  }

  function resetFilters() {
    state.category = '全部';
    state.quickFilter = 'all';
    state.search = '';
    document.getElementById('searchInput').value = '';
    renderAll();
  }

  function openSettings() {
    document.getElementById('gasUrlInput').value = state.settings.gasUrl || '';
    document.getElementById('gasTokenInput').value = state.settings.gasToken || '';
    document.getElementById('jpyRateInput').value = state.settings.jpyRate;
    updateSyncStatusDisplay();
    openSheet('settingsOverlay');
  }

  function bindEvents() {
    // Search
    const searchInput = document.getElementById('searchInput');
    searchInput.addEventListener('input', (e) => {
      state.search = e.target.value;
      renderAll();
    });
    document.getElementById('clearSearchBtn').addEventListener('click', () => {
      state.search = '';
      searchInput.value = '';
      renderAll();
    });

    // Quick filters
    document.getElementById('quickFilterRow').addEventListener('click', (e) => {
      const btn = e.target.closest('.chip-quick');
      if (!btn) return;
      state.quickFilter = btn.dataset.quick;
      renderAll();
    });

    // Category tabs
    document.getElementById('categoryRow').addEventListener('click', (e) => {
      const btn = e.target.closest('.cat-pill');
      if (!btn) return;
      state.category = btn.dataset.cat;
      renderAll();
    });

    // Japan Mode shortcut in header
    document.getElementById('jpModeTopBtn').addEventListener('click', () => {
      state.quickFilter = state.quickFilter === 'japan' ? 'all' : 'japan';
      renderAll();
      if (state.quickFilter === 'japan') {
        UIRenderer.showToast('已開啟日本採購模式 🇯🇵');
      }
    });

    // Reset filters
    document.getElementById('resetFiltersBtn').addEventListener('click', resetFilters);
    document.getElementById('emptyResetBtn').addEventListener('click', resetFilters);

    // Card list delegation
    document.getElementById('itemList').addEventListener('click', (e) => {
      const toggleBtn = e.target.closest('[data-action="cycle-status"]');
      if (toggleBtn) {
        e.stopPropagation();
        const id = toggleBtn.dataset.id;
        const item = state.items.find((i) => i.id === id);
        if (!item) return;
        const nextIdx = (STATUS_CYCLE.indexOf(item.status) + 1) % STATUS_CYCLE.length;
        setItemStatus(id, STATUS_CYCLE[nextIdx]);
        return;
      }

      const card = e.target.closest('[data-action="open-detail"]');
      if (card) {
        openDetail(card.dataset.id);
      }
    });

    // Detail sheet actions
    document.getElementById('detailBody').addEventListener('click', (e) => {
      const stBtn = e.target.closest('[data-action="set-detail-status"]');
      if (stBtn) {
        setItemStatus(stBtn.dataset.id, stBtn.dataset.status);
      }
    });

    document.getElementById('detailEditBtn').addEventListener('click', () => {
      const item = state.items.find((i) => i.id === state.activeDetailId);
      if (item) openForm(item);
    });

    document.getElementById('detailDeleteBtn').addEventListener('click', () => {
      if (state.activeDetailId) handleDeleteItem(state.activeDetailId);
    });

    // FAB Add
    document.getElementById('addItemFab').addEventListener('click', () => openForm(null));

    // Form submit
    document.getElementById('itemForm').addEventListener('submit', handleFormSubmit);

    // Settings
    document.getElementById('settingsBtn').addEventListener('click', openSettings);
    document.getElementById('syncStatusBtn').addEventListener('click', openSettings);

    document.getElementById('saveSyncConfigBtn').addEventListener('click', async () => {
      state.settings.gasUrl = document.getElementById('gasUrlInput').value.trim();
      state.settings.gasToken = document.getElementById('gasTokenInput').value.trim();
      StorageService.saveSettings(state.settings);
      updateSyncStatusDisplay();
      if (state.settings.gasUrl) {
        await runSync(false);
      } else {
        UIRenderer.showToast('已切換回本機離線模式');
      }
    });

    document.getElementById('manualSyncBtn').addEventListener('click', async () => {
      if (!state.settings.gasUrl) {
        UIRenderer.showToast('請先填入 Google Apps Script URL');
        return;
      }
      await runSync(false);
    });

    document.getElementById('saveRateBtn').addEventListener('click', () => {
      const val = parseFloat(document.getElementById('jpyRateInput').value);
      if (!val || val <= 0) {
        UIRenderer.showToast('請輸入有效的匯率數值');
        return;
      }
      state.settings.jpyRate = val;
      StorageService.saveSettings(state.settings);
      renderAll();
      UIRenderer.showToast(`已更新匯率：1 JPY = ${val} TWD`);
    });

    document.getElementById('exportCsvBtn').addEventListener('click', () => {
      CSVUtils.exportItems(state.items);
      UIRenderer.showToast('已下載 CSV 備份檔');
    });

    document.getElementById('importCsvInput').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          const imported = CSVUtils.parseImportedItems(String(reader.result || ''));
          if (imported.length === 0) {
            UIRenderer.showToast('CSV 沒有可匯入的資料');
            return;
          }
          // 依 id 或品名合併更新
          const map = new Map(state.items.map((it) => [it.id, it]));
          const byName = new Map(state.items.map((it) => [it.item_name, it.id]));
          imported.forEach((imp) => {
            if (map.has(imp.id)) {
              map.set(imp.id, { ...map.get(imp.id), ...imp });
            } else if (byName.has(imp.item_name)) {
              const targetId = byName.get(imp.item_name);
              map.set(targetId, { ...map.get(targetId), ...imp, id: targetId });
            } else {
              map.set(imp.id, imp);
            }
          });
          state.items = Array.from(map.values());
          StorageService.saveItems(state.items);
          renderAll();
          UIRenderer.showToast(`成功匯入／更新 ${imported.length} 筆資料`);
          if (state.settings.gasUrl) {
            await StorageService.pushBulkReplace(state.items);
            updateSyncStatusDisplay();
          }
        } catch (err) {
          UIRenderer.showToast(`匯入失敗：${err.message}`);
        } finally {
          e.target.value = '';
        }
      };
      reader.readAsText(file, 'utf-8');
    });

    document.getElementById('resetDefaultBtn').addEventListener('click', async () => {
      if (!window.confirm('確定要恢復預設的 41 項新生兒採買清單嗎？目前的價格與備註會被重設。')) return;
      state.items = StorageService.resetToDefault();
      renderAll();
      UIRenderer.showToast('已恢復預設 41 項資料');
      if (state.settings.gasUrl) {
        await StorageService.pushBulkReplace(state.items);
        updateSyncStatusDisplay();
      }
    });

    // Close overlays (button or backdrop)
    document.querySelectorAll('[data-close]').forEach((btn) => {
      btn.addEventListener('click', () => closeSheet(btn.dataset.close));
    });
    document.querySelectorAll('.sheet-overlay').forEach((overlay) => {
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) closeSheet(overlay.id);
      });
    });

    // Auto sync when returning to tab/app or coming back online
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && state.settings.gasUrl) {
        const meta = StorageService.loadMeta();
        const last = Date.parse(meta.lastSyncAt || 0) || 0;
        if (Date.now() - last > window.APP_CONFIG.AUTO_SYNC_INTERVAL_MS) {
          runSync(true);
        }
      }
    });
    window.addEventListener('online', () => {
      if (state.settings.gasUrl) runSync(true);
    });
  }

  function registerSW() {
    if ('serviceWorker' in navigator && location.protocol !== 'file:') {
      navigator.serviceWorker.register('./sw.js').catch((err) => {
        console.warn('SW registration failed:', err);
      });
    }
  }

  function init() {
    state.settings = StorageService.loadSettings();
    state.items = StorageService.loadItems();
    renderAll();
    updateSyncStatusDisplay();
    bindEvents();
    registerSW();

    if (state.settings.gasUrl) {
      runSync(true);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
