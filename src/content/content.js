console.log('[CD] content script loaded on', location.href);

const apiCache = [];
const MAX_CACHE = 12;

document.addEventListener('__cd_api_response', (e) => {
  try {
    const { url, payload, ts } = e.detail || {};
    if (!url || !payload) return;
    let data;
    try {
      data = JSON.parse(payload);
    } catch {
      return;
    }
    apiCache.push({ url, data, ts: ts || Date.now() });
    if (apiCache.length > MAX_CACHE) apiCache.shift();
    console.log('[CD] cached API response:', url.slice(0, 100), 'items?', Array.isArray(data?.items) ? data.items.length : 'n/a');
  } catch {}
});

window.__cdAdapters = window.__cdAdapters || {};
window.__cdAdapters._apiCache = apiCache;

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  const adapter = window.__cdAdapters?.shopee;

  if (msg?.type === 'SCAN_PAGE') {
    try {
      if (!adapter) {
        sendResponse({ ok: false, error: 'Shopee adapter not loaded' });
        return false;
      }
      const result = adapter.scrapeSearchPage();
      sendResponse({
        ok: true,
        keyword: adapter.getKeyword(),
        url: location.href,
        ...result,
      });
    } catch (e) {
      sendResponse({ ok: false, error: e?.message || String(e) });
    }
    return false;
  }

  if (msg?.type === 'INSPECT_FIRST_CARD') {
    try {
      if (!adapter) {
        sendResponse({ ok: false, error: 'Shopee adapter not loaded' });
        return false;
      }
      const data = adapter.inspectFirstCard();
      sendResponse({ ok: true, data });
    } catch (e) {
      sendResponse({ ok: false, error: e?.message || String(e) });
    }
    return false;
  }

  if (msg?.type === 'PING') {
    sendResponse({ ok: true, url: location.href, cacheSize: apiCache.length });
    return false;
  }

  return false;
});
