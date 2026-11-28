const DB_NAME = 'AnatomyProbeSavedModels';
const DB_VERSION = 2;
const STORE_MODELS = 'models';
const STORE_CALIB = 'calibrations';
const STORE_BG = 'backgrounds';
const PREFS_KEY = 'AnatomyProbeStudioPrefs_v2';

let dbPromise = null;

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
      if (!db.objectStoreNames.contains(STORE_MODELS)) {
        db.createObjectStore(STORE_MODELS, { keyPath: 'name' });
      }
      if (!db.objectStoreNames.contains(STORE_CALIB)) {
        db.createObjectStore(STORE_CALIB, { keyPath: 'modelName' });
      }
      if (!db.objectStoreNames.contains(STORE_BG)) {
        db.createObjectStore(STORE_BG, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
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

export async function saveModelRecord(file) {
  const data = await file.arrayBuffer();
  const db = await openDB();
  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(STORE_MODELS, 'readwrite');
      tx.objectStore(STORE_MODELS).put({
        name: file.name,
        data,
        size: file.size || data.byteLength,
        lastUsed: Date.now(),
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => wrapTxError(tx.error, reject);
      tx.onabort = () => wrapTxError(tx.error, reject);
    } catch (err) {
      wrapTxError(err, reject);
    }
  });
}

export async function touchModelRecord(rec) {
  try {
    const db = await openDB();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_MODELS, 'readwrite');
      tx.objectStore(STORE_MODELS).put({
        name: rec.name,
        data: rec.data,
        size: rec.size || (rec.data ? rec.data.byteLength : 0),
        lastUsed: Date.now(),
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Non-fatal
  }
}

export async function getAllSavedModels() {
  try {
    const db = await openDB();
    return await new Promise((resolve, reject) => {
      const req = db.transaction(STORE_MODELS, 'readonly').objectStore(STORE_MODELS).getAll();
      req.onsuccess = () => {
        const list = (req.result || []).sort((a, b) => (b.lastUsed || 0) - (a.lastUsed || 0));
        resolve(list);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function deleteSavedModel(name) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_MODELS, STORE_CALIB], 'readwrite');
    tx.objectStore(STORE_MODELS).delete(name);
    tx.objectStore(STORE_CALIB).delete(name);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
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
