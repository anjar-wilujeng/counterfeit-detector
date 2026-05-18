const KEY = 'cd:filter:config';

const DEFAULT_CONFIG = {
  shopee: {
    defaults: {
      excludeShopIds: [],
      excludeCities: [],
      excludeMall: true,
    },
    keywords: {},
  },
};

export async function loadConfig() {
  const result = await chrome.storage.local.get(KEY);
  const stored = result[KEY] || {};
  const cfg = { ...DEFAULT_CONFIG, ...stored };
  cfg.shopee = {
    defaults: { ...DEFAULT_CONFIG.shopee.defaults, ...(stored.shopee?.defaults || {}) },
    keywords: { ...(stored.shopee?.keywords || {}) },
  };
  return cfg;
}

export async function saveConfig(cfg) {
  await chrome.storage.local.set({ [KEY]: cfg });
}

export async function updateDefaults(marketplace, patch) {
  const cfg = await loadConfig();
  cfg[marketplace] = cfg[marketplace] || { defaults: {}, keywords: {} };
  cfg[marketplace].defaults = { ...cfg[marketplace].defaults, ...patch };
  await saveConfig(cfg);
  return cfg;
}

export async function updateKeywordConfig(marketplace, keyword, patch) {
  const cfg = await loadConfig();
  cfg[marketplace] = cfg[marketplace] || { defaults: {}, keywords: {} };
  const current = cfg[marketplace].keywords[keyword] || {};
  const merged = { ...current, ...patch };
  for (const k of Object.keys(merged)) {
    if (merged[k] == null || merged[k] === '') delete merged[k];
  }
  if (Object.keys(merged).length === 0) {
    delete cfg[marketplace].keywords[keyword];
  } else {
    cfg[marketplace].keywords[keyword] = merged;
  }
  await saveConfig(cfg);
  return cfg;
}
