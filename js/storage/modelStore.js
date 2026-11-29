const DB_NAME = 'AnatomyProbeSavedModels';
const DB_VERSION = 5;
const STORE_MODELS = 'models';
const STORE_MODELS_META = 'models_meta';
const STORE_MMD_BUNDLES = 'mmd_bundles';
const STORE_CALIB = 'calibrations';
const STORE_LAYER_OVERRIDES = 'layer_overrides';
const STORE_BG = 'backgrounds';
const STORE_STATS = 'study_stats';
const STORE_BOOKMARKS = 'bookmarks';
const PREFS_KEY = 'AnatomyProbeStudioPrefs_v2';

let dbPromise = null;
let onDbBlockedCallback = null;

export function setDbBlockedHandler(fn) {
  onDbBlockedCallback = fn;
}

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!window.indexedDB) {
      reject(new Error('IndexedDB is not supported'));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (event) => {
      const db = event.target.result;
      // Preserve existing v1/v2/v3/v4 stores cleanly (strictly additive & non-destructive)
      if (!db.objectStoreNames.contains(STORE_MODELS)) {
        db.createObjectStore(STORE_MODELS, { keyPath: 'name' });
      }
      if (!db.objectStoreNames.contains(STORE_CALIB)) {
        db.createObjectStore(STORE_CALIB, { keyPath: 'modelName' });
      }
      if (!db.objectStoreNames.contains(STORE_BG)) {
        db.createObjectStore(STORE_BG, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_MODELS_META)) {
        db.createObjectStore(STORE_MODELS_META, { keyPath: 'name' });
      }
      if (!db.objectStoreNames.contains(STORE_STATS)) {
        db.createObjectStore(STORE_STATS, { keyPath: 'zoneId' });
      }
      if (!db.objectStoreNames.contains(STORE_BOOKMARKS)) {
        db.createObjectStore(STORE_BOOKMARKS, { keyPath: 'zoneId' });
      }
      // v4 additive store: legacy offline PMX bundle store (kept for safe purge)
      if (!db.objectStoreNames.contains(STORE_MMD_BUNDLES)) {
        db.createObjectStore(STORE_MMD_BUNDLES, { keyPath: 'name' });
      }
      // v5 additive store: per-character mesh/material layer category overrides
      if (!db.objectStoreNames.contains(STORE_LAYER_OVERRIDES)) {
        db.createObjectStore(STORE_LAYER_OVERRIDES, { keyPath: 'modelKey' });
      }
    };
    req.onblocked = () => {
      if (onDbBlockedCallback) onDbBlockedCallback();
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      dbPromise = null;
      reject(req.error);
    };
  });
  return dbPromise;
}

function wrapTxError(err, reject) {
  if (err && (err.name === 'QuotaExceededError' || err.code === 22)) {
    const quotaErr = new Error('QUOTA_EXCEEDED');
    quotaErr.code = 'QUOTA_EXCEEDED';
    reject(quotaErr);
  } else {
    reject(err);
  }
}

export async function saveModelFromBuffer(name, arrayBuffer, size = null, extraMeta = {}) {
  const byteSize = size || arrayBuffer.byteLength;
  const now = Date.now();
  const db = await openDB();
  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction([STORE_MODELS, STORE_MODELS_META], 'readwrite');
      tx.objectStore(STORE_MODELS).put({
        name,
        data: arrayBuffer,
        size: byteSize,
        calibKey: extraMeta.calibKey || name,
        displayName: extraMeta.displayName || name,
        lastUsed: now,
      });
      tx.objectStore(STORE_MODELS_META).put({
        name,
        displayName: extraMeta.displayName || name,
        calibKey: extraMeta.calibKey || name,
        format: extraMeta.format || 'glb',
        size: byteSize,
        lastUsed: now,
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => wrapTxError(tx.error, reject);
      tx.onabort = () => wrapTxError(tx.error, reject);
    } catch (err) {
      wrapTxError(err, reject);
    }
  });
}

export async function saveModelRecord(file) {
  const data = await file.arrayBuffer();
  return saveModelFromBuffer(file.name, data, file.size || data.byteLength);
}

/**
 * Detects any legacy PMX offline bundles left over in IndexedDB from earlier versions
 * without loading heavy binary buffers into RAM.
 */
export async function getLegacyPmxCacheSummary() {
  try {
    const db = await openDB();
    const metaList = await new Promise((resolve) => {
      const req = db.transaction(STORE_MODELS_META, 'readonly').objectStore(STORE_MODELS_META).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => resolve([]);
    });

    const pmxMetas = metaList.filter((m) => m && m.format === 'pmx-bundle');
    let bundleStoreCount = 0;
    if (db.objectStoreNames.contains(STORE_MMD_BUNDLES)) {
      bundleStoreCount = await new Promise((resolve) => {
        const req = db.transaction(STORE_MMD_BUNDLES, 'readonly').objectStore(STORE_MMD_BUNDLES).count();
        req.onsuccess = () => resolve(req.result || 0);
        req.onerror = () => resolve(0);
      });
    }

    const totalBytes = pmxMetas.reduce((acc, item) => acc + (item.size || 0), 0);
    const count = Math.max(pmxMetas.length, bundleStoreCount);
    return { count, totalBytes };
  } catch {
    return { count: 0, totalBytes: 0 };
  }
}

/**
 * Safely removes ONLY legacy PMX offline bundles & online catalog localStorage caches
 * to reclaim ~180–200 MB while leaving ALL user .glb models and calibrations 100% intact.
 */
export async function clearLegacyPmxCache() {
  const summaryBefore = await getLegacyPmxCacheSummary();
  const db = await openDB();

  await new Promise((resolve, reject) => {
    const stores = db.objectStoreNames.contains(STORE_MMD_BUNDLES)
      ? [STORE_MMD_BUNDLES, STORE_MODELS_META]
      : [STORE_MODELS_META];
    const tx = db.transaction(stores, 'readwrite');

    if (db.objectStoreNames.contains(STORE_MMD_BUNDLES)) {
      tx.objectStore(STORE_MMD_BUNDLES).clear();
    }

    const metaStore = tx.objectStore(STORE_MODELS_META);
    const getAllReq = metaStore.getAll();
    getAllReq.onsuccess = () => {
      const list = getAllReq.result || [];
      for (const item of list) {
        if (item && item.format === 'pmx-bundle') {
          metaStore.delete(item.name);
        }
      }
    };

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  // Clean up legacy online catalog/texture caches from localStorage safely
  try {
    const legacyKeys = [
      'AnatomyProbeOnlineCatalog_v1',
      'AnatomyProbeTexDirCache_v1',
      'AnatomyProbeCustomRepos_v1',
    ];
    legacyKeys.forEach((k) => window.localStorage.removeItem(k));
  } catch {
    // ignore
  }

  return summaryBefore;
}

/**
 * Lightweight metadata-only touch (never rewrites the 50MB GLB blob!).
 */
export async function touchModelMeta(name, size = 0) {
  if (!name) return;
  try {
    const db = await openDB();
    await new Promise((resolve) => {
      const tx = db.transaction(STORE_MODELS_META, 'readwrite');
      const store = tx.objectStore(STORE_MODELS_META);
      const getReq = store.get(name);
      getReq.onsuccess = () => {
        const existing = getReq.result || {};
        store.put({
          ...existing,
          name,
          size: existing.size || size,
          lastUsed: Date.now(),
        });
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // non-fatal
  }
}

export async function getModelRecord(name) {
  if (!name) return null;
  try {
    const db = await openDB();
    return await new Promise((resolve) => {
      const req = db.transaction(STORE_MODELS, 'readonly').objectStore(STORE_MODELS).get(name);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

/**
 * Reads lightweight metadata only (`models_meta`) for saved .glb/.gltf models
 * so opening the app never loads every saved .glb ArrayBuffer into RAM simultaneously!
 * Auto-backfills `models_meta` seamlessly from legacy v1/v2 `models` via cursor.
 */
export async function getAllSavedModelsMeta() {
  try {
    const db = await openDB();
    const metaList = await new Promise((resolve, reject) => {
      const req = db.transaction(STORE_MODELS_META, 'readonly').objectStore(STORE_MODELS_META).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });

    const glbOnly = metaList.filter((m) => m && m.format !== 'pmx-bundle');
    if (glbOnly.length > 0) {
      return glbOnly.sort((a, b) => (b.lastUsed || 0) - (a.lastUsed || 0));
    }

    // Check if legacy `models` has items to backfill one-by-one via cursor (low RAM)
    const keys = await new Promise((resolve) => {
      const req = db.transaction(STORE_MODELS, 'readonly').objectStore(STORE_MODELS).getAllKeys();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => resolve([]);
    });
    if (keys.length === 0) return [];

    const backfilled = [];
    for (const key of keys) {
      const rec = await getModelRecord(key);
      if (!rec) continue;
      const item = {
        name: rec.name,
        format: 'glb',
        size: rec.size || rec.data?.byteLength || 0,
        lastUsed: rec.lastUsed || Date.now(),
      };
      backfilled.push(item);
      await new Promise((resolve) => {
        const tx = db.transaction(STORE_MODELS_META, 'readwrite');
        tx.objectStore(STORE_MODELS_META).put(item);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    }
    return backfilled.sort((a, b) => (b.lastUsed || 0) - (a.lastUsed || 0));
  } catch {
    return [];
  }
}

// Legacy alias kept for compatibility if anything calls it
export async function getAllSavedModels() {
  return getAllSavedModelsMeta();
}

export async function deleteSavedModel(name) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const stores = db.objectStoreNames.contains(STORE_LAYER_OVERRIDES)
      ? [STORE_MODELS, STORE_MODELS_META, STORE_CALIB, STORE_LAYER_OVERRIDES]
      : [STORE_MODELS, STORE_MODELS_META, STORE_CALIB];
    const tx = db.transaction(stores, 'readwrite');
    tx.objectStore(STORE_MODELS).delete(name);
    tx.objectStore(STORE_MODELS_META).delete(name);
    tx.objectStore(STORE_CALIB).delete(name);
    if (db.objectStoreNames.contains(STORE_LAYER_OVERRIDES)) {
      tx.objectStore(STORE_LAYER_OVERRIDES).delete(name);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getStorageEstimate() {
  try {
    if (navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      return {
        usedBytes: est.usage || 0,
        quotaBytes: est.quota || 0,
      };
    }
  } catch {
    // ignore
  }
  return { usedBytes: 0, quotaBytes: 0 };
}

export async function saveModelCalibration(modelName, calibData) {
  if (!modelName) return;
  try {
    const db = await openDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_CALIB, 'readwrite');
      tx.objectStore(STORE_CALIB).put({
        modelName,
        ...calibData,
        updatedAt: Date.now(),
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => wrapTxError(tx.error, reject);
    });
  } catch (err) {
    console.warn('Could not persist calibration:', err);
  }
}

export async function getModelCalibration(modelName) {
  if (!modelName) return null;
  try {
    const db = await openDB();
    return await new Promise((resolve) => {
      const req = db.transaction(STORE_CALIB, 'readonly').objectStore(STORE_CALIB).get(modelName);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function getAllCalibratedModelNames() {
  try {
    const db = await openDB();
    return await new Promise((resolve) => {
      const req = db.transaction(STORE_CALIB, 'readonly').objectStore(STORE_CALIB).getAllKeys();
      req.onsuccess = () => resolve(new Set(req.result || []));
      req.onerror = () => resolve(new Set());
    });
  } catch {
    return new Set();
  }
}

export async function getAllCalibrations() {
  try {
    const db = await openDB();
    return await new Promise((resolve) => {
      const req = db.transaction(STORE_CALIB, 'readonly').objectStore(STORE_CALIB).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

export async function saveModelLayerOverrides(modelKey, overridesObj) {
  if (!modelKey) return;
  try {
    const db = await openDB();
    if (!db.objectStoreNames.contains(STORE_LAYER_OVERRIDES)) return;
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_LAYER_OVERRIDES, 'readwrite');
      const store = tx.objectStore(STORE_LAYER_OVERRIDES);
      const entries = overridesObj && typeof overridesObj === 'object' ? Object.keys(overridesObj) : [];
      if (entries.length === 0) {
        store.delete(modelKey);
      } else {
        store.put({
          modelKey,
          overrides: overridesObj,
          updatedAt: Date.now(),
        });
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => wrapTxError(tx.error, reject);
    });
  } catch (err) {
    console.warn('Could not persist layer overrides:', err);
  }
}

export async function getModelLayerOverrides(modelKey) {
  if (!modelKey) return null;
  try {
    const db = await openDB();
    if (!db.objectStoreNames.contains(STORE_LAYER_OVERRIDES)) return null;
    return await new Promise((resolve) => {
      const req = db
        .transaction(STORE_LAYER_OVERRIDES, 'readonly')
        .objectStore(STORE_LAYER_OVERRIDES)
        .get(modelKey);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function getAllLayerOverrides() {
  try {
    const db = await openDB();
    if (!db.objectStoreNames.contains(STORE_LAYER_OVERRIDES)) return [];
    return await new Promise((resolve) => {
      const req = db
        .transaction(STORE_LAYER_OVERRIDES, 'readonly')
        .objectStore(STORE_LAYER_OVERRIDES)
        .getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

export async function clearModelLayerOverrides(modelKey) {
  if (!modelKey) return;
  try {
    const db = await openDB();
    if (!db.objectStoreNames.contains(STORE_LAYER_OVERRIDES)) return;
    await new Promise((resolve) => {
      const tx = db.transaction(STORE_LAYER_OVERRIDES, 'readwrite');
      tx.objectStore(STORE_LAYER_OVERRIDES).delete(modelKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
}

export async function saveCustomBackground(dataUrl, name) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(STORE_BG, 'readwrite');
      tx.objectStore(STORE_BG).put({
        id: 'custom_wallpaper',
        dataUrl,
        name: name || 'Custom Background',
        updatedAt: Date.now(),
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => wrapTxError(tx.error, reject);
    } catch (err) {
      wrapTxError(err, reject);
    }
  });
}

export async function loadCustomBackground() {
  try {
    const db = await openDB();
    return await new Promise((resolve) => {
      const req = db.transaction(STORE_BG, 'readonly').objectStore(STORE_BG).get('custom_wallpaper');
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function clearCustomBackground() {
  try {
    const db = await openDB();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_BG, 'readwrite');
      tx.objectStore(STORE_BG).delete('custom_wallpaper');
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
}

// =========================================================================
// STUDY STATS & BOOKMARKS (v3)
// =========================================================================
export async function getAllStudyStats() {
  try {
    const db = await openDB();
    const list = await new Promise((resolve) => {
      const req = db.transaction(STORE_STATS, 'readonly').objectStore(STORE_STATS).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => resolve([]);
    });
    const map = new Map();
    for (const item of list) {
      map.set(item.zoneId, item);
    }
    return map;
  } catch {
    return new Map();
  }
}

export async function recordZoneStudyResult(zoneId, isCorrect) {
  if (!zoneId) return null;
  try {
    const db = await openDB();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_STATS, 'readwrite');
      const store = tx.objectStore(STORE_STATS);
      const getReq = store.get(zoneId);
      let updated = null;
      getReq.onsuccess = () => {
        const cur = getReq.result || {
          zoneId,
          attempts: 0,
          wrongCount: 0,
          correctCount: 0,
          lastWrongAt: 0,
          lastSeen: 0,
        };
        const nowTs = Date.now();
        cur.attempts += 1;
        cur.lastSeen = nowTs;
        if (isCorrect) {
          cur.correctCount += 1;
        } else {
          cur.wrongCount += 1;
          cur.lastWrongAt = nowTs;
        }
        updated = cur;
        store.put(cur);
      };
      tx.oncomplete = () => resolve(updated);
      tx.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function saveStudyStatRecord(zoneId, record) {
  if (!zoneId || !record) return;
  try {
    const db = await openDB();
    await new Promise((resolve) => {
      const tx = db.transaction(STORE_STATS, 'readwrite');
      tx.objectStore(STORE_STATS).put({
        zoneId,
        attempts: record.attempts || 0,
        wrongCount: record.wrongCount || 0,
        correctCount: record.correctCount || 0,
        lastWrongAt: record.lastWrongAt || 0,
        lastSeen: record.lastSeen || 0,
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
}

export async function getAllBookmarks() {
  try {
    const db = await openDB();
    const keys = await new Promise((resolve) => {
      const req = db.transaction(STORE_BOOKMARKS, 'readonly').objectStore(STORE_BOOKMARKS).getAllKeys();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => resolve([]);
    });
    return new Set(keys);
  } catch {
    return new Set();
  }
}

export async function setZoneBookmark(zoneId, bookmarked) {
  if (!zoneId) return;
  try {
    const db = await openDB();
    await new Promise((resolve) => {
      const tx = db.transaction(STORE_BOOKMARKS, 'readwrite');
      const store = tx.objectStore(STORE_BOOKMARKS);
      if (bookmarked) {
        store.put({ zoneId, createdAt: Date.now() });
      } else {
        store.delete(zoneId);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
}

export function loadUserPrefs() {
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function saveUserPrefs(partial) {
  try {
    const current = loadUserPrefs();
    const merged = { ...current, ...partial };
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(merged));
  } catch {
    // ignore storage blocked
  }
}
