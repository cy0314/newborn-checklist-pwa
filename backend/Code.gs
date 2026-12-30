/**
 * 新生兒採買清單 PWA — Google Sheets + Google Apps Script 雙人同步 API
 *
 * 使用方式：
 * 1. 建立一個新的 Google 試算表，將第一張工作表命名為「清單」
 * 2. 點選「擴充功能」→「Apps Script」，將此檔案內容完整貼上並儲存
 * 3. （選填）下方設定 API_TOKEN，與前端設定頁填入相同密碼即可簡易保護
 * 4. 點選「部署」→「新增部署作業」→ 類型選擇「網頁應用程式」
 *    - 執行身分：我（您的 Google 帳號）
 *    - 誰可以存取：所有人（Anyone）
 * 5. 複製產生的 Web App 網址（https://script.google.com/macros/s/.../exec）
 *    貼到兩支手機的 PWA「設定 → Google Apps Script API URL」即可雙人同步！
 */

const SHEET_NAME = '清單';
const API_TOKEN = ''; // 選填，例如 'baby2026'；留空表示不驗證

const COLUMNS = [
  'id',
  'category',
  'item_name',
  'is_required',
  'priority',
  'qty',
  'status',
  'brands_and_models',
  'japan_available',
  'japan_tag',
  'japan_models',
  'selection_criteria',
  'actual_price',
  'currency',
  'buy_location',
  'notes',
  'updated_at'
];

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function checkToken(token) {
  if (!API_TOKEN) return true;
  return String(token || '') === API_TOKEN;
}

function getSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
  }
  const firstRow = sheet.getRange(1, 1, 1, COLUMNS.length).getValues()[0];
  if (firstRow[0] !== 'id') {
    sheet.getRange(1, 1, 1, COLUMNS.length).setValues([COLUMNS]);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function rowToItem(row) {
  const item = {};
  COLUMNS.forEach((col, i) => {
    let val = row[i];
    if (col === 'japan_available') {
      val = val === true || String(val).toLowerCase() === 'true';
    } else if (col === 'actual_price') {
      val = val === '' || val == null ? '' : String(val);
    } else if (col === 'updated_at' && val instanceof Date) {
      val = val.toISOString();
    } else {
      val = val == null ? '' : String(val);
    }
    item[col] = val;
  });
  return item;
}

function itemToRow(item) {
  return COLUMNS.map((col) => {
    if (col === 'japan_available') return item.japan_available ? 'true' : 'false';
    if (col === 'updated_at') return item.updated_at || new Date().toISOString();
    return item[col] == null ? '' : String(item[col]);
  });
}

function doGet(e) {
  try {
    const params = (e && e.parameter) || {};
    if (!checkToken(params.token)) {
      return jsonResponse({ ok: false, error: 'Token 驗證失敗' });
    }

    const sheet = getSheet();
    const lastRow = sheet.getLastRow();
    if (lastRow <= 1) {
      return jsonResponse({ ok: true, items: [] });
    }

    const values = sheet.getRange(2, 1, lastRow - 1, COLUMNS.length).getValues();
    const items = values
      .filter((row) => String(row[0] || '').trim() !== '')
      .map(rowToItem);

    return jsonResponse({ ok: true, items: items });
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message });
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);

    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (!checkToken(body.token)) {
      return jsonResponse({ ok: false, error: 'Token 驗證失敗' });
    }

    const action = body.action || '';
    const sheet = getSheet();

    if (action === 'upsert') {
      const item = body.item;
      if (!item || !item.id) {
        return jsonResponse({ ok: false, error: '缺少 item.id' });
      }
      const rowData = itemToRow(item);
      const lastRow = sheet.getLastRow();

      if (lastRow > 1) {
        const ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues().map((r) => String(r[0]));
        const foundIdx = ids.indexOf(String(item.id));
        if (foundIdx >= 0) {
          sheet.getRange(foundIdx + 2, 1, 1, COLUMNS.length).setValues([rowData]);
          return jsonResponse({ ok: true, mode: 'updated', id: item.id });
        }
      }
      sheet.appendRow(rowData);
      return jsonResponse({ ok: true, mode: 'inserted', id: item.id });
    }

    if (action === 'delete') {
      const targetId = String(body.id || '');
      if (!targetId) {
        return jsonResponse({ ok: false, error: '缺少 id' });
      }
      const lastRow = sheet.getLastRow();
      if (lastRow > 1) {
        const ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues().map((r) => String(r[0]));
        const foundIdx = ids.indexOf(targetId);
        if (foundIdx >= 0) {
          sheet.deleteRow(foundIdx + 2);
          return jsonResponse({ ok: true, deleted: true, id: targetId });
        }
      }
      return jsonResponse({ ok: true, deleted: false, id: targetId });
    }

    if (action === 'bulk_replace') {
      const items = Array.isArray(body.items) ? body.items : [];
      const lastRow = sheet.getLastRow();
      if (lastRow > 1) {
        sheet.getRange(2, 1, lastRow - 1, COLUMNS.length).clearContent();
      }
      if (items.length > 0) {
        const rows = items.map(itemToRow);
        sheet.getRange(2, 1, rows.length, COLUMNS.length).setValues(rows);
      }
      return jsonResponse({ ok: true, count: items.length });
    }

    return jsonResponse({ ok: false, error: '未知的 action: ' + action });
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message });
  } finally {
    try { lock.releaseLock(); } catch (_) {}
  }
}
