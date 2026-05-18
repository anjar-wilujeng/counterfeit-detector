(function () {
  const PRODUCT_URL_RE = /^\/[^/?#]+-i\.(\d+)\.(\d+)(?:[?#]|$)/;

  function getKeyword() {
    try {
      return new URL(location.href).searchParams.get('keyword') || null;
    } catch {
      return null;
    }
  }

  function isOnSearchPage() {
    return location.pathname === '/search' || location.search.includes('keyword=');
  }

  function scrapeSearchPage() {
    const startTime = Date.now();

    const apiResult = scrapeFromApi();
    if (apiResult?.items?.length > 0) {
      console.log('[CD/Shopee] using API source:', apiResult.items.length, 'items');
      return {
        items: apiResult.items,
        debug: { ...apiResult.debug, durationMs: Date.now() - startTime },
      };
    }

    console.log('[CD/Shopee] API cache kosong, fallback ke DOM');
    const domResult = scrapeFromDom();
    return {
      items: domResult.items,
      debug: { ...domResult.debug, source: 'dom', durationMs: Date.now() - startTime },
    };
  }

  // ============================================================
  //  API source (intercepted via window.fetch bridge)
  // ============================================================

  function scrapeFromApi() {
    const cache = window.__cdAdapters?._apiCache;
    if (!cache?.length) return null;

    const matches = cache
      .filter((e) => /\/search\/search_items/.test(e.url) || /\/search\/items/.test(e.url))
      .slice()
      .reverse();

    if (matches.length === 0) return null;

    const recent = matches[0];
    const data = recent.data;
    const rawItems = data?.items || data?.data?.items || [];
    if (!Array.isArray(rawItems) || rawItems.length === 0) return null;

    const items = [];
    let mallCount = 0;
    for (const raw of rawItems) {
      try {
        const item = parseApiItem(raw);
        if (item) {
          items.push(item);
          if (item.isMall) mallCount++;
        }
      } catch {}
    }

    return {
      items,
      debug: {
        source: 'api',
        apiUrl: recent.url.slice(0, 120),
        captured: items.length,
        mallDetected: mallCount,
      },
    };
  }

  function parseApiItem(raw) {
    const b = raw?.item_basic || raw;
    if (!b || !b.itemid || !b.shopid) return null;

    const isMall = !!(
      b.is_official_shop ||
      b.show_official_shop_label ||
      b.shop_official_shop_type === 1 ||
      b.is_preferred_plus_seller
    );

    const price = normalizePrice(b.price ?? b.price_min);
    const priceMax = normalizePrice(b.price_max);

    const ratingStar = b.item_rating?.rating_star;
    const rating =
      typeof ratingStar === 'number' ? Math.round(ratingStar * 10) / 10 : null;

    const sold = typeof b.historical_sold === 'number' ? b.historical_sold : null;

    return {
      id: `${b.shopid}.${b.itemid}`,
      shopId: String(b.shopid),
      itemId: String(b.itemid),
      url: `https://shopee.co.id/${slugify(b.name)}-i.${b.shopid}.${b.itemid}`,
      image: b.image ? `https://down-id.img.susercontent.com/file/${b.image}` : null,
      name: b.name || null,
      price,
      priceText:
        price != null
          ? priceMax && priceMax !== price
            ? `Rp ${formatRp(price)} - Rp ${formatRp(priceMax)}`
            : `Rp ${formatRp(price)}`
          : null,
      discount: b.raw_discount ? `-${b.raw_discount}%` : null,
      location: b.shop_location || null,
      rating,
      sold,
      soldText: sold != null ? `${formatRp(sold)} Terjual` : null,
      isMall,
    };
  }

  function normalizePrice(p) {
    if (typeof p !== 'number') return null;
    return p > 1e6 ? Math.round(p / 100000) : p;
  }

  function formatRp(n) {
    return Number(n).toLocaleString('id-ID');
  }

  function slugify(s) {
    return String(s || '')
      .replace(/[^\w\s-]/g, '')
      .trim()
      .replace(/\s+/g, '-')
      .slice(0, 100);
  }

  // ============================================================
  //  DOM source (fallback when API tidak ter-capture)
  // ============================================================

  function getAllProductAnchors() {
    return Array.from(document.querySelectorAll('a[href]')).filter((a) => {
      try {
        const u = new URL(a.href, location.origin);
        return u.hostname.endsWith('shopee.co.id') && PRODUCT_URL_RE.test(u.pathname);
      } catch {
        return false;
      }
    });
  }

  function scrapeFromDom() {
    const debug = { anchorsFound: 0, uniqueItems: 0, mallDetected: 0, errors: [] };
    const anchors = getAllProductAnchors();
    debug.anchorsFound = anchors.length;

    const seen = new Set();
    const items = [];

    for (const a of anchors) {
      let m;
      try {
        m = new URL(a.href, location.origin).pathname.match(PRODUCT_URL_RE);
      } catch {
        continue;
      }
      if (!m) continue;
      const shopId = m[1];
      const itemIdNum = m[2];
      const itemId = `${shopId}.${itemIdNum}`;
      if (seen.has(itemId)) continue;
      seen.add(itemId);

      const card = findCardContainer(a);
      if (!card) {
        debug.errors.push({ itemId, stage: 'findCard' });
        continue;
      }

      try {
        const item = extractFromCard(card, a, itemId, shopId);
        if (item) {
          items.push(item);
          if (item.isMall) debug.mallDetected++;
        }
      } catch (e) {
        debug.errors.push({ itemId, stage: 'extract', msg: e.message });
      }
    }

    debug.uniqueItems = items.length;
    return { items, debug };
  }

  function findCardContainer(anchor) {
    let el = anchor;
    for (let i = 0; i < 12 && el; i++) {
      if (el.querySelector('img') && /Rp\s*[\d.,]+/.test(el.textContent || '')) {
        return el;
      }
      el = el.parentElement;
    }
    return null;
  }

  function extractFromCard(card, anchor, itemId, shopId) {
    const text = card.textContent || '';

    const img = card.querySelector('img');
    const imageUrl = img?.src || img?.getAttribute('data-src') || null;

    const name = extractName(card);

    const priceMatch = text.match(/Rp\s*([\d.,]+)/);
    const priceText = priceMatch ? `Rp ${priceMatch[1]}` : null;
    const price = priceMatch ? parseInt(priceMatch[1].replace(/[.,]/g, ''), 10) : null;

    const discountMatch = text.match(/-(\d+)%/);
    const discount = discountMatch ? `-${discountMatch[1]}%` : null;

    const loc = extractLocation(card);

    const ratingMatch = text.match(/(?<![\d.])([0-5]\.\d)(?!\d)/);
    const rating = ratingMatch ? parseFloat(ratingMatch[1]) : null;

    const soldMatch = text.match(/([\d.,]+\s*(?:rb|RB|Rb)?)\s*Terjual/);
    let sold = null;
    let soldText = null;
    if (soldMatch) {
      soldText = soldMatch[0].trim();
      let n = soldMatch[1].trim();
      const isRb = /rb/i.test(n);
      n = n.replace(/rb/i, '').replace(',', '.').trim();
      sold = isRb ? Math.round(parseFloat(n) * 1000) : parseInt(n.replace(/\./g, ''), 10);
    }

    let url;
    try {
      url = new URL(anchor.getAttribute('href'), location.origin).href;
    } catch {
      url = anchor.href;
    }

    return {
      id: itemId,
      shopId,
      url,
      image: imageUrl,
      name,
      price,
      priceText,
      discount,
      location: loc,
      rating,
      sold,
      soldText,
      isMall: false, // DOM detection unreliable — rely on API
    };
  }

  const NAME_SKIP_PATTERNS = [
    /^Rp\s/,
    /^-?\d+%$/,
    /^[\d.,]+\s*rb$/i,
    /^Pilih\s+\d+,?\s*diskon/i,
    /^Hadiah\s+Gratis/i,
    /^Cicilan/i,
    /^Promo\s+Xtra/i,
    /^Pilih\s+Lokal/i,
    /^Besok\s+\d/i,
    /^\d+-\d+\s*Hari/i,
    /^Star\+?$/i,
    /^Mall\s*\|?\s*ORI?$/i,
    /^COD$/i,
    /^Xtra$/i,
    /^Pengiriman/i,
    /^Voucher/i,
    /^Gratis\s+Ongkir/i,
    /^Bayar\s+di\s+Tempat/i,
  ];

  function extractName(card) {
    const allCandidates = [];
    card.querySelectorAll('*').forEach((el) => {
      const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (text.length < 15 || text.length > 250) return;
      if (NAME_SKIP_PATTERNS.some((p) => p.test(text))) return;
      if (/Rp\s*\d/.test(text)) return;
      if (/\bTerjual\b/i.test(text)) return;
      if (/-\d+%/.test(text)) return;
      allCandidates.push({ text, el, size: el.querySelectorAll('*').length });
    });

    if (allCandidates.length === 0) return null;

    const byText = new Map();
    for (const c of allCandidates) {
      const existing = byText.get(c.text);
      if (!existing || c.size < existing.size) byText.set(c.text, c);
    }
    const unique = Array.from(byText.values());
    unique.sort((a, b) => b.text.length - a.text.length);
    return unique[0]?.text || null;
  }

  function extractLocation(card) {
    const knownPrefix = /^(Kab\.|Kota|DKI|Kabupaten)\s+/;
    const knownCity =
      /^(Jakarta|Bandung|Surabaya|Yogyakarta|Bekasi|Tangerang|Depok|Semarang|Medan|Makassar|Denpasar|Bogor|Malang|Solo|Palembang|Sidoarjo|Bantul|Sleman)\b/;

    const els = card.querySelectorAll('div, span');
    for (const el of els) {
      if (el.children.length > 0) continue;
      const t = (el.textContent || '').trim();
      if (!t || t.length > 60) continue;
      if (knownPrefix.test(t) || knownCity.test(t)) return t;
    }
    return null;
  }

  // ============================================================
  //  Inspect (debug aid)
  // ============================================================

  function inspectFirstCard() {
    const anchors = getAllProductAnchors();
    if (anchors.length === 0) return { error: 'no product anchors found' };

    const card = findCardContainer(anchors[0]);
    if (!card) return { error: 'no card container' };

    const imgs = Array.from(card.querySelectorAll('img')).map((img) => ({
      src: (img.src || '').slice(0, 200),
      alt: img.alt || '',
      title: img.title || '',
      w: img.width,
      h: img.height,
      cls: (img.className || '').toString().slice(0, 100),
    }));

    const cache = window.__cdAdapters?._apiCache || [];
    const apiSummary = cache.map((e) => ({
      url: e.url.slice(0, 120),
      items: Array.isArray(e.data?.items) ? e.data.items.length : 'n/a',
      ts: new Date(e.ts).toISOString(),
    }));

    return {
      href: anchors[0].href,
      cardTag: card.tagName,
      cardClass: (card.className || '').toString().slice(0, 200),
      imgs,
      apiCacheSummary: apiSummary,
      textContent: (card.textContent || '').slice(0, 600),
      outerHTML: (card.outerHTML || '').slice(0, 4000),
    };
  }

  window.__cdAdapters = window.__cdAdapters || {};
  window.__cdAdapters.shopee = {
    scrapeSearchPage,
    isOnSearchPage,
    getKeyword,
    inspectFirstCard,
  };
})();
