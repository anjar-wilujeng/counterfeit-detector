export function shouldExclude(item, marketplace, keyword, config) {
  const defaults = config[marketplace]?.defaults || {};
  const kwCfg = config[marketplace]?.keywords?.[keyword] || {};

  if (defaults.excludeMall && item.isMall) {
    return { excluded: true, reason: 'Mall / Official Store' };
  }

  if (defaults.excludeShopIds?.length && item.shopId) {
    const shopIdStr = String(item.shopId);
    if (defaults.excludeShopIds.map(String).includes(shopIdStr)) {
      return { excluded: true, reason: `Shop ID: ${shopIdStr}` };
    }
  }

  if (defaults.excludeCities?.length && item.location) {
    const loc = item.location.toLowerCase().trim();
    for (const city of defaults.excludeCities) {
      const c = (city || '').toLowerCase().trim();
      if (c && loc.includes(c)) {
        return { excluded: true, reason: `Kota: ${city}` };
      }
    }
  }

  if (kwCfg.maxPrice && item.price && item.price > kwCfg.maxPrice) {
    return { excluded: true, reason: `Harga > Rp ${formatRp(kwCfg.maxPrice)}` };
  }

  return { excluded: false };
}

export function applyFilter(items, marketplace, keyword, config) {
  const kept = [];
  const dropped = [];
  for (const item of items) {
    const result = shouldExclude(item, marketplace, keyword, config);
    if (result.excluded) {
      dropped.push({ ...item, _reason: result.reason });
    } else {
      kept.push(item);
    }
  }
  return { kept, dropped };
}

function formatRp(n) {
  return Number(n).toLocaleString('id-ID');
}
