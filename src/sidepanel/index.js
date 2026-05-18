import { loadConfig, updateDefaults, updateKeywordConfig } from './storage.js';
import { applyFilter } from './filter.js';

console.log('[CD] side panel loaded');

const $ = (sel) => document.querySelector(sel);
const app = $('#app');
const statusBar = $('#status');
const filtersBox = $('#filters');
const controls = $('#controls');
const btnScan = $('#btn-scan');
const btnInspect = $('#btn-inspect');
const meta = $('#meta');
const curKeywordEl = $('#cur-keyword');

const fMall = $('#f-mall');
const fCities = $('#f-cities');
const fShopIds = $('#f-shopids');
const fMaxPrice = $('#f-maxprice');

let currentTabId = null;
let currentKeyword = null;
let currentConfig = null;
let lastScanItems = null;
let lastScanDebug = null;

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab || null;
}

function setStatus(html, kind) {
  statusBar.className = 'status-bar' + (kind ? ` ${kind}` : '');
  statusBar.innerHTML = html;
}

async function refreshContext() {
  const tab = await getActiveTab();
  if (!tab?.url || !tab.id) {
    setStatus('Tidak ada tab aktif.', 'warn');
    controls.hidden = true;
    filtersBox.hidden = true;
    renderEmpty('Tidak ada tab aktif yang bisa dibaca.');
    return;
  }

  currentTabId = tab.id;

  let isShopee = false;
  let isSearch = false;
  let keyword = null;
  try {
    const u = new URL(tab.url);
    isShopee = /(^|\.)shopee\.co\.id$/.test(u.hostname);
    isSearch = u.pathname === '/search' || u.searchParams.has('keyword');
    keyword = u.searchParams.get('keyword');
  } catch {}

  if (!isShopee) {
    setStatus('Tab aktif bukan Shopee.', 'warn');
    controls.hidden = true;
    filtersBox.hidden = true;
    renderEmpty(`Buka <strong>shopee.co.id</strong> untuk mulai.<br><code>${escapeHtml(tab.url)}</code>`);
    return;
  }

  if (!isSearch) {
    setStatus('Shopee terdeteksi — bukan halaman pencarian.', 'warn');
    controls.hidden = true;
    filtersBox.hidden = true;
    renderEmpty(`Buka halaman pencarian Shopee (URL berisi <code>?keyword=...</code>).<br><code>${escapeHtml(tab.url)}</code>`);
    return;
  }

  currentKeyword = keyword || '';
  curKeywordEl.textContent = currentKeyword || '(kosong)';
  setStatus(`<span class="badge ok">Siap scan</span> Keyword: <strong>${escapeHtml(currentKeyword || '(kosong)')}</strong>`);

  await loadAndRenderFilters();

  filtersBox.hidden = false;
  controls.hidden = false;
  meta.textContent = '';
  lastScanItems = null;
  renderEmpty('Klik <strong>Scan halaman ini</strong> untuk mengambil produk.');
}

async function loadAndRenderFilters() {
  currentConfig = await loadConfig();
  const defaults = currentConfig.shopee.defaults;
  const kw = currentConfig.shopee.keywords[currentKeyword] || {};

  fMall.checked = !!defaults.excludeMall;
  fCities.value = (defaults.excludeCities || []).join('\n');
  fShopIds.value = (defaults.excludeShopIds || []).join('\n');
  fMaxPrice.value = kw.maxPrice ?? '';
}

function parseLines(str) {
  return String(str || '')
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
}

async function saveDefaultsFromForm() {
  await updateDefaults('shopee', {
    excludeMall: fMall.checked,
    excludeCities: parseLines(fCities.value),
    excludeShopIds: parseLines(fShopIds.value),
  });
  currentConfig = await loadConfig();
  reapplyFilters();
}

async function saveKeywordFromForm() {
  const raw = fMaxPrice.value.trim();
  const maxPrice = raw === '' ? null : parseInt(raw, 10);
  await updateKeywordConfig('shopee', currentKeyword, {
    maxPrice: Number.isFinite(maxPrice) ? maxPrice : null,
  });
  currentConfig = await loadConfig();
  reapplyFilters();
}

function reapplyFilters() {
  if (!lastScanItems) return;
  renderResults(lastScanItems);
}

function renderEmpty(html) {
  app.innerHTML = `<div class="empty-state">${html}</div>`;
}

function renderError(msg) {
  app.innerHTML = `<div class="error-state"><strong>Error:</strong> ${escapeHtml(msg)}</div>`;
}

function renderResults(items) {
  const { kept, dropped } = applyFilter(items, 'shopee', currentKeyword, currentConfig);

  const src = lastScanDebug?.source === 'api' ? '<span class="src-api">API</span>' : '<span class="src-dom">DOM</span>';
  meta.innerHTML = `${src} <strong>${kept.length}</strong> ditampilkan · <span class="dim">${dropped.length} ter-filter</span> · ${items.length} total`;

  if (kept.length === 0) {
    renderEmpty(
      `Semua ${items.length} produk ter-filter.<br><small>Coba longgarkan filter (uncheck Mall, kosongkan kota, dll).</small>`,
    );
    return;
  }

  const rows = kept.map(renderRow).join('');

  app.innerHTML = `
    <div class="result-table">
      <div class="result-table-head">
        <span>Foto</span>
        <span>Produk</span>
        <span>Lokasi</span>
      </div>
      ${rows}
    </div>
  `;
}

function renderRow(it) {
  const priceTxt = it.priceText ? `<strong>${escapeHtml(it.priceText)}</strong>` : '<em>?</em>';
  const discount = it.discount ? `<span class="pill pill-red">${escapeHtml(it.discount)}</span>` : '';
  const mall = it.isMall ? `<span class="pill pill-mall">Mall</span>` : '';
  const rating = it.rating != null ? `★ ${it.rating}` : '';
  const sold = it.soldText ? ` · ${escapeHtml(it.soldText)}` : '';
  const loc = it.location ? escapeHtml(it.location) : '<em>?</em>';
  const shopIdHint = it.shopId ? `<div class="row-line muted shopid">shop ${escapeHtml(it.shopId)}</div>` : '';
  const name = it.name ? escapeHtml(it.name) : '<em>(nama tidak terdeteksi)</em>';
  const img = it.image
    ? `<img src="${escapeAttr(it.image)}" alt="" loading="lazy" />`
    : '<div class="img-placeholder"></div>';

  return `
    <a class="result-row" href="${escapeAttr(it.url)}" target="_blank" rel="noopener">
      <div class="cell-img">${img}</div>
      <div class="cell-main">
        <div class="row-title">${name}</div>
        <div class="row-line">${priceTxt} ${discount} ${mall}</div>
        <div class="row-line muted">${rating}${sold}</div>
      </div>
      <div class="cell-loc">
        <div>${loc}</div>
        ${shopIdHint}
      </div>
    </a>
  `;
}

async function handleScan() {
  if (!currentTabId) return;

  btnScan.disabled = true;
  btnScan.textContent = 'Memindai...';
  renderEmpty('Memindai produk di halaman aktif...');

  try {
    const response = await chrome.tabs.sendMessage(currentTabId, { type: 'SCAN_PAGE' });
    if (!response) {
      renderError('Tidak ada respons dari content script. Reload tab Shopee, lalu coba lagi.');
      return;
    }
    if (!response.ok) {
      renderError(response.error || 'Unknown error');
      return;
    }
    lastScanItems = response.items || [];
    lastScanDebug = response.debug || null;
    renderResults(lastScanItems);
  } catch (e) {
    renderError(`Gagal komunikasi: ${e?.message || e}. Reload tab Shopee, lalu coba lagi.`);
  } finally {
    btnScan.disabled = false;
    btnScan.textContent = 'Scan halaman ini';
  }
}

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
function escapeAttr(s) {
  return escapeHtml(s).replace(/'/g, '&#39;');
}

async function handleInspect() {
  if (!currentTabId) return;
  btnInspect.disabled = true;
  renderEmpty('Mengambil struktur card pertama...');
  try {
    const response = await chrome.tabs.sendMessage(currentTabId, { type: 'INSPECT_FIRST_CARD' });
    if (!response?.ok) {
      renderError(response?.error || 'Inspect gagal');
      return;
    }
    const d = response.data;
    if (d?.error) {
      renderError(d.error);
      return;
    }
    app.innerHTML = `
      <div class="debug-box">
        <h3>Inspect — card pertama</h3>
        <p><strong>URL:</strong> <code>${escapeHtml(d.href)}</code></p>
        <p><strong>Card tag:</strong> <code>${escapeHtml(d.cardTag)}</code></p>
        <p><strong>Card class:</strong> <code>${escapeHtml(d.cardClass)}</code></p>

        <h4>Mall-suspects (${d.mallSuspects.length})</h4>
        <pre>${escapeHtml(JSON.stringify(d.mallSuspects, null, 2))}</pre>

        <h4>Images (${d.imgs.length})</h4>
        <pre>${escapeHtml(JSON.stringify(d.imgs, null, 2))}</pre>

        <h4>Text elements (${d.textElems.length})</h4>
        <pre>${escapeHtml(JSON.stringify(d.textElems, null, 2))}</pre>

        <h4>textContent (potongan)</h4>
        <pre>${escapeHtml(d.textContent)}</pre>

        <h4>outerHTML (potongan)</h4>
        <pre class="html-dump">${escapeHtml(d.outerHTML)}</pre>
      </div>
    `;
  } catch (e) {
    renderError(`Gagal: ${e?.message || e}`);
  } finally {
    btnInspect.disabled = false;
  }
}

btnScan.addEventListener('click', handleScan);
btnInspect.addEventListener('click', handleInspect);

fMall.addEventListener('change', saveDefaultsFromForm);
fCities.addEventListener('blur', saveDefaultsFromForm);
fShopIds.addEventListener('blur', saveDefaultsFromForm);
fMaxPrice.addEventListener('blur', saveKeywordFromForm);

chrome.tabs.onActivated.addListener(refreshContext);
chrome.tabs.onUpdated.addListener((_, info) => {
  if (info.status === 'complete') refreshContext();
});

refreshContext();
