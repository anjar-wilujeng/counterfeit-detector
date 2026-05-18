(() => {
  if (window.__cdBridgeInstalled) return;
  window.__cdBridgeInstalled = true;

  const origFetch = window.fetch?.bind(window);
  if (!origFetch) {
    console.warn('[CD/Bridge] window.fetch tidak tersedia');
    return;
  }

  const INTERESTING = /\/api\/v\d+\/(search|recommend|item|shop)\//;
  const TAG = '__cd_api_response';

  window.fetch = async function (input, init) {
    const url = typeof input === 'string' ? input : input?.url || '';
    const response = await origFetch(input, init);

    if (INTERESTING.test(url)) {
      response
        .clone()
        .text()
        .then((text) => {
          try {
            document.dispatchEvent(
              new CustomEvent(TAG, { detail: { url, payload: text, ts: Date.now() } }),
            );
          } catch {}
        })
        .catch(() => {});
    }

    return response;
  };

  console.log('[CD/Bridge] window.fetch patched');
})();
