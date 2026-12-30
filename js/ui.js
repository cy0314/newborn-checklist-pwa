// UI 渲染模組：儀表板統計、卡片清單、日本採購提醒標籤、底部詳情抽屜、Toast
window.UIRenderer = (function () {
  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function isCompletedStatus(status) {
    return status === '已購買' || status === '恩典牌或免買';
  }

  function formatMoney(num, currency) {
    const val = Math.round(Number(num) || 0);
    if (currency === 'JPY') return `¥ ${val.toLocaleString('en-US')}`;
    return `NT$ ${val.toLocaleString('en-US')}`;
  }

  function formatShortTime(isoStr) {
    if (!isoStr) return '';
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return '';
    const m = d.getMonth() + 1;
    const day = d.getDate();
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${m}/${day} ${hh}:${mm}`;
  }

  function extractJapanWarnings(text) {
    const warnings = [];
    const t = text || '';
    if (/100V/.test(t)) warnings.push('⚡ 100V 電壓');
    if (/無.*保固/.test(t)) warnings.push('🛠 留意台灣無保固');
    if (/醫療器材/.test(t)) warnings.push('🏥 醫療器材入境限制');
    if (/退稅/.test(t)) warnings.push('🧾 可退稅');
    if (/70×120/.test(t)) warnings.push('📏 日本尺寸 70×120cm');
    if (/託運|行李空間|體積大|體積龐大|體積重/.test(t)) warnings.push('🧳 留意體積/託運');
    if (/CNS 11497|轉售/.test(t)) warnings.push('⚠️ 無台灣標章不可轉售');
    return warnings;
  }

  function getCategoryDisplay(cat) {
    if (cat === '居家環境') return '居家環境與其他';
    return cat || '未分類';
  }

  function getJapanTag(item) {
    if (item.japan_tag) return item.japan_tag;
    const txt = (item.japan_models || '').trim();
    if (txt.startsWith('【不建議】')) return 'not_recommended';
    if (txt.startsWith('【參考】')) return 'reference';
    if (item.japan_available) return 'recommended';
    return 'not_recommended';
  }

  function updateDashboard(items, jpyRate) {
    const reqItems = items.filter((i) => i.is_required === '必買');
    const reqDone = reqItems.filter((i) => isCompletedStatus(i.status)).length;
    const reqPct = reqItems.length ? Math.round((reqDone / reqItems.length) * 100) : 0;

    const p1Items = items.filter((i) => i.priority === 'P1');
    const p1Done = p1Items.filter((i) => isCompletedStatus(i.status)).length;
    const p1Pct = p1Items.length ? Math.round((p1Done / p1Items.length) * 100) : 0;

    let totalTwd = 0;
    let totalJpy = 0;
    items.forEach((i) => {
      const price = parseFloat(i.actual_price);
      if (isNaN(price) || price <= 0) return;
      if (i.currency === 'JPY') totalJpy += price;
      else totalTwd += price;
    });

    const combined = totalTwd + totalJpy * jpyRate;

    document.getElementById('reqPercent').textContent = `${reqPct}%`;
    document.getElementById('reqCount').textContent = `${reqDone} / ${reqItems.length}`;
    document.getElementById('reqBar').style.width = `${reqPct}%`;

    document.getElementById('p1Percent').textContent = `${p1Pct}%`;
    document.getElementById('p1Count').textContent = `${p1Done} / ${p1Items.length}`;
    document.getElementById('p1Bar').style.width = `${p1Pct}%`;

    document.getElementById('totalTwd').textContent = formatMoney(totalTwd, 'TWD');
    document.getElementById('totalJpy').textContent = formatMoney(totalJpy, 'JPY');
    document.getElementById('rateLabel').textContent = jpyRate;
    document.getElementById('totalCombined').textContent = formatMoney(combined, 'TWD');
  }

  function renderStatusButton(status, id) {
    let cls = 'status-toggle';
    let symbol = '';
    if (status === '已購買') {
      cls += ' st-bought';
      symbol = '✓';
    } else if (status === '考慮中') {
      cls += ' st-considering';
      symbol = '…';
    } else if (status === '恩典牌或免買') {
      cls += ' st-gift';
      symbol = '🎁';
    }
    return `<button class="${cls}" type="button" data-action="cycle-status" data-id="${escapeHtml(id)}" aria-label="切換採購狀態（目前：${escapeHtml(status)}）" title="點擊切換狀態">${symbol}</button>`;
  }

  function renderCards(items, { isJapanMode }) {
    const container = document.getElementById('itemList');
    const emptyState = document.getElementById('emptyState');
    const resultCount = document.getElementById('resultCount');

    resultCount.textContent = `共 ${items.length} 項`;

    if (items.length === 0) {
      container.innerHTML = '';
      emptyState.classList.remove('hidden');
      return;
    }
    emptyState.classList.add('hidden');

    container.innerHTML = items.map((item) => {
      const isReq = item.is_required === '必買';
      const cardCls = [
        'card',
        isReq ? 'is-required' : 'is-optional',
        item.status === '已購買' ? 'status-bought' : '',
        item.status === '恩典牌或免買' ? 'status-gift' : ''
      ].filter(Boolean).join(' ');

      const priCls = item.priority === 'P1' ? 'badge-p1' : (item.priority === 'P2' ? 'badge-p2' : 'badge-p3');
      const priLabel = item.priority === 'P1' ? 'P1 產前必備' : (item.priority === 'P2' ? 'P2 滿月前' : 'P3 有需求再買');

      const jpTag = getJapanTag(item);
      let jpBadge = '';
      if (item.japan_available) {
        jpBadge = jpTag === 'reference'
          ? '<span class="badge badge-jp-ref">🇯🇵 日本參考</span>'
          : '<span class="badge badge-jp-rec">🇯🇵 日本推薦</span>';
      }

      let statusBadge = '';
      if (item.status === '已購買') statusBadge = '<span class="badge badge-status-bought">已購買</span>';
      else if (item.status === '考慮中') statusBadge = '<span class="badge badge-status-considering">考慮中</span>';
      else if (item.status === '恩典牌或免買') statusBadge = '<span class="badge badge-status-gift">恩典牌/免買</span>';

      const hasPrice = item.actual_price !== '' && Number(item.actual_price) > 0;
      const metaParts = [];
      if (hasPrice) {
        metaParts.push(`<span class="meta-price">${formatMoney(item.actual_price, item.currency)}</span>`);
      }
      if (item.buy_location) {
        metaParts.push(`<span>📍 ${escapeHtml(item.buy_location)}</span>`);
      }
      if (item.notes) {
        metaParts.push(`<span class="meta-note">📝 ${escapeHtml(item.notes)}</span>`);
      }

      let jpPreviewHtml = '';
      if (isJapanMode && item.japan_models) {
        const warns = extractJapanWarnings(item.japan_models);
        jpPreviewHtml = `
          <div class="jp-preview-box">
            <div>${escapeHtml(item.japan_models)}</div>
            ${warns.length ? `<div class="jp-warn-chips">${warns.map((w) => `<span class="warn-chip">${escapeHtml(w)}</span>`).join('')}</div>` : ''}
          </div>
        `;
      }

      return `
        <article class="${cardCls}" data-action="open-detail" data-id="${escapeHtml(item.id)}">
          ${renderStatusButton(item.status, item.id)}
          <div class="card-main">
            <div class="card-title-row">
              <h3 class="card-title">${escapeHtml(item.item_name)}</h3>
              ${item.qty ? `<span class="card-qty">${escapeHtml(item.qty)}</span>` : ''}
            </div>
            <div class="badge-row">
              ${isReq ? '<span class="badge badge-req">★ 必買</span>' : '<span class="badge badge-opt">選購</span>'}
              <span class="badge ${priCls}">${priLabel}</span>
              ${statusBadge}
              ${jpBadge}
              <span class="badge badge-cat">${escapeHtml(getCategoryDisplay(item.category))}</span>
            </div>
            ${metaParts.length ? `<div class="card-meta-line">${metaParts.join('')}</div>` : ''}
            ${jpPreviewHtml}
          </div>
        </article>
      `;
    }).join('');
  }

  function renderDetailSheet(item) {
    const isReq = item.is_required === '必買';
    const priCls = item.priority === 'P1' ? 'badge-p1' : (item.priority === 'P2' ? 'badge-p2' : 'badge-p3');
    const jpTag = getJapanTag(item);
    const warns = extractJapanWarnings(item.japan_models);

    const badges = [
      isReq ? '<span class="badge badge-req">★ 必買</span>' : '<span class="badge badge-opt">選購</span>',
      `<span class="badge ${priCls}">${escapeHtml(item.priority)}</span>`,
      `<span class="badge badge-cat">${escapeHtml(getCategoryDisplay(item.category))}</span>`,
      item.japan_available
        ? (jpTag === 'reference'
          ? '<span class="badge badge-jp-ref">🇯🇵 日本參考</span>'
          : '<span class="badge badge-jp-rec">🇯🇵 日本推薦</span>')
        : ''
    ].join('');

    document.getElementById('detailBadges').innerHTML = badges;
    document.getElementById('detailTitle').textContent = item.item_name;

    const statuses = ['未購買', '考慮中', '已購買', '恩典牌或免買'];
    const statusButtons = statuses.map((st) => `
      <button type="button" class="st-btn ${item.status === st ? `active-${st}` : ''}" data-action="set-detail-status" data-id="${escapeHtml(item.id)}" data-status="${st}">
        ${st === '恩典牌或免買' ? '恩典牌/免買' : st}
      </button>
    `).join('');

    const hasPrice = item.actual_price !== '' && Number(item.actual_price) > 0;
    const priceDisplay = hasPrice ? formatMoney(item.actual_price, item.currency) : '尚未填寫';

    document.getElementById('detailBody').innerHTML = `
      <div class="detail-status-grid">${statusButtons}</div>

      <div class="detail-kv-grid">
        <div class="kv-box">
          <div class="kv-label">建議數量</div>
          <div class="kv-val">${escapeHtml(item.qty || '未填寫')}</div>
        </div>
        <div class="kv-box">
          <div class="kv-label">實購金額</div>
          <div class="kv-val">${escapeHtml(priceDisplay)}</div>
        </div>
      </div>

      ${item.buy_location || item.notes ? `
      <div class="detail-section">
        <div class="detail-sec-label">📍 購買地點與個人備註</div>
        <div class="detail-sec-text">${item.buy_location ? `地點：${escapeHtml(item.buy_location)}\n` : ''}${escapeHtml(item.notes || '')}</div>
      </div>` : ''}

      <div class="detail-section">
        <div class="detail-sec-label">🏷 常見品牌（國家）與代表型號</div>
        <div class="detail-sec-text">${escapeHtml(item.brands_and_models || '尚未填寫')}</div>
      </div>

      <div class="detail-section jp-sec">
        <div class="detail-sec-label">🇯🇵 日本阿卡醬 / 百貨推薦採購與注意事項</div>
        <div class="detail-sec-text">${escapeHtml(item.japan_models || '尚未填寫')}</div>
        ${warns.length ? `<div class="jp-warn-chips" style="margin-top:8px;">${warns.map((w) => `<span class="warn-chip">${escapeHtml(w)}</span>`).join('')}</div>` : ''}
      </div>

      <div class="detail-section cert-sec">
        <div class="detail-sec-label">🛡 選購重點與國際檢驗 / 評比標準</div>
        <div class="detail-sec-text">${escapeHtml(item.selection_criteria || '尚未填寫')}</div>
      </div>

      ${item.updated_at ? `<div class="updated-stamp">最後更新：${escapeHtml(formatShortTime(item.updated_at))}</div>` : ''}
    `;
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.add('hidden');
    }, 2400);
  }

  function updateSyncBadge(mode, text) {
    const dot = document.getElementById('syncDot');
    const label = document.getElementById('syncText');
    dot.className = 'sync-dot';
    if (mode === 'online') dot.classList.add('online');
    else if (mode === 'syncing') dot.classList.add('syncing');
    else if (mode === 'error') dot.classList.add('error');
    label.textContent = text;
  }

  return {
    updateDashboard,
    renderCards,
    renderDetailSheet,
    showToast,
    updateSyncBadge,
    formatShortTime
  };
})();
