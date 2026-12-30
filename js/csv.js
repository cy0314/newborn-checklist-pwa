// CSV 匯出（含 UTF-8 BOM，Excel 開啟不亂碼）與匯入解析模組
window.CSVUtils = (function () {
  const HEADERS = [
    'id',
    'category',
    'item_name',
    'is_required',
    'priority',
    'qty',
    'status',
    'brands_and_models',
    'japan_available',
    'japan_models',
    'selection_criteria',
    'actual_price',
    'currency',
    'buy_location',
    'notes',
    'updated_at'
  ];

  function escapeCell(value) {
    const str = value == null ? '' : String(value);
    if (/[",\n\r]/.test(str)) {
      return '"' + str.replace(/"/g, '""') + '"';
    }
    return str;
  }

  function exportItems(items) {
    const lines = [HEADERS.join(',')];
    items.forEach((item) => {
      const row = HEADERS.map((h) => {
        if (h === 'japan_available') return escapeCell(item.japan_available ? 'true' : 'false');
        return escapeCell(item[h]);
      });
      lines.push(row.join(','));
    });

    const csvText = '\uFEFF' + lines.join('\r\n') + '\r\n';
    const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const dateStr = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `newborn_shopping_checklist_${dateStr}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function parseCSV(text) {
    const clean = text.replace(/^\uFEFF/, '');
    const rows = [];
    let row = [];
    let cell = '';
    let inQuotes = false;

    for (let i = 0; i < clean.length; i++) {
      const ch = clean[i];
      if (ch === '"') {
        if (inQuotes && clean[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        row.push(cell);
        cell = '';
      } else if ((ch === '\n' || ch === '\r') && !inQuotes) {
        if (ch === '\r' && clean[i + 1] === '\n') i++;
        row.push(cell);
        if (row.some((c) => c.trim() !== '')) {
          rows.push(row);
        }
        row = [];
        cell = '';
      } else {
        cell += ch;
      }
    }
    row.push(cell);
    if (row.some((c) => c.trim() !== '')) {
      rows.push(row);
    }
    return rows;
  }

  function inferJapanTag(modelsText, explicitAvailable) {
    const txt = (modelsText || '').trim();
    if (txt.startsWith('【不建議】')) return { available: false, tag: 'not_recommended' };
    if (txt.startsWith('【參考】')) return { available: true, tag: 'reference' };
    if (txt.startsWith('【推薦】')) return { available: true, tag: 'recommended' };
    if (explicitAvailable === true) return { available: true, tag: 'recommended' };
    if (explicitAvailable === false) return { available: false, tag: 'not_recommended' };
    return { available: txt.length > 0, tag: txt.length > 0 ? 'recommended' : 'not_recommended' };
  }

  function parseImportedItems(text) {
    const rows = parseCSV(text);
    if (rows.length < 2) return [];

    const header = rows[0].map((h) => h.trim());
    const isStandardFormat = header.includes('item_name') || header.includes('category');
    const nowIso = new Date().toISOString();

    return rows.slice(1).map((cols, idx) => {
      const obj = {};
      header.forEach((h, i) => {
        obj[h] = (cols[i] || '').trim();
      });

      if (isStandardFormat) {
        const rawAvail = (obj.japan_available || '').toLowerCase();
        const explicitAvail = rawAvail === 'true' || rawAvail === '1' || rawAvail === 'yes' || rawAvail === '是'
          ? true
          : (rawAvail === 'false' || rawAvail === '0' || rawAvail === 'no' || rawAvail === '否' ? false : null);
        const jp = inferJapanTag(obj.japan_models, explicitAvail);

        return {
          id: obj.id || `imp_${Date.now()}_${idx}`,
          category: obj.category || '居家環境',
          item_name: obj.item_name || '未命名品項',
          is_required: (obj.is_required || '').includes('必買') ? '必買' : '選購',
          priority: ['P1', 'P2', 'P3'].includes(obj.priority) ? obj.priority : 'P2',
          qty: obj.qty || '1',
          status: ['未購買', '考慮中', '已購買', '恩典牌或免買'].includes(obj.status) ? obj.status : '未購買',
          brands_and_models: obj.brands_and_models || '',
          japan_available: jp.available,
          japan_tag: jp.tag,
          japan_models: obj.japan_models || '',
          selection_criteria: obj.selection_criteria || '',
          actual_price: obj.actual_price || '',
          currency: obj.currency === 'JPY' ? 'JPY' : 'TWD',
          buy_location: obj.buy_location || '',
          notes: obj.notes || '',
          updated_at: obj.updated_at || nowIso
        };
      }

      // 兼容原始中文表頭 CSV（分類, 購買狀態(可填V), 物品名稱, 必買/選購, 優先順序, ...）
      const category = cols[0] || '居家環境';
      const rawStatus = (cols[1] || '').trim();
      const item_name = (cols[2] || '').trim();
      const rawReq = (cols[3] || '').trim();
      const priority = (cols[4] || 'P2').trim();
      const qty = (cols[5] || '').trim();
      const brands = (cols[6] || '').trim();
      const jpModels = (cols[7] || '').trim();
      const criteria = cols.slice(8).join(',').trim();
      const jp = inferJapanTag(jpModels, null);

      return {
        id: `item_${String(idx + 1).padStart(3, '0')}`,
        category: category.trim(),
        item_name: item_name || '未命名品項',
        is_required: rawReq.includes('必買') ? '必買' : '選購',
        priority: ['P1', 'P2', 'P3'].includes(priority) ? priority : 'P2',
        qty,
        status: rawStatus === 'V' || rawStatus === 'v' ? '已購買' : '未購買',
        brands_and_models: brands,
        japan_available: jp.available,
        japan_tag: jp.tag,
        japan_models: jpModels,
        selection_criteria: criteria,
        actual_price: '',
        currency: 'TWD',
        buy_location: '',
        notes: '',
        updated_at: nowIso
      };
    }).filter((it) => it.item_name && it.item_name !== '未命名品項');
  }

  return {
    exportItems,
    parseImportedItems
  };
})();
