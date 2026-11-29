import { state } from '../state.js';
import { ANATOMY_ZONES } from '../data/anatomyZones.js';

const PIN_DB_NAME = 'AnatomyProbePinOverrides_v1';
const PIN_DB_VERSION = 1;
const STORE_PINS = 'pin_overrides';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

let pinDbPromise = null;
// In-memory cache for active model: { [zoneOrLandmarkId]: { pos: [x,y,z], normal: [nx,ny,nz], updatedAt } }
let activePinsMap = {};
let activePinsModelKey = null;

let relocateTargetId = null;
let relocateTargetLabel = '';
let relocateKind = 'zone'; // 'zone' | 'clinical_landmark'
let relocateCallbacks = {};
let runtimeThree = null;
let runtimeGetModelGroup = null;

function isSafeKey(k) {
  return typeof k === 'string' && k.length > 0 && k.length <= 256 && !FORBIDDEN_KEYS.has(k);
}

function isValidVec3Array(arr) {
  return (
    Array.isArray(arr) &&
    arr.length === 3 &&
    arr.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 20)
  );
}

export function sanitizePinOverrideEntry(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (!isValidVec3Array(raw.pos) || !isValidVec3Array(raw.normal)) return null;
  const nLen = Math.hypot(raw.normal[0], raw.normal[1], raw.normal[2]);
  if (nLen < 1e-5) return null;
  return {
    pos: [Number(raw.pos[0]), Number(raw.pos[1]), Number(raw.pos[2])],
    normal: [raw.normal[0] / nLen, raw.normal[1] / nLen, raw.normal[2] / nLen],
    updatedAt:
      typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) && raw.updatedAt > 0
        ? Math.floor(raw.updatedAt)
        : Date.now(),
  };
}

export function sanitizeModelPinOverridesMap(rawMap) {
  if (!rawMap || typeof rawMap !== 'object' || Array.isArray(rawMap)) return {};
  const source = rawMap.pins && typeof rawMap.pins === 'object' ? rawMap.pins : rawMap;
  const out = {};
  for (const [zoneId, entry] of Object.entries(source)) {
    if (!isSafeKey(zoneId)) continue;
    const clean = sanitizePinOverrideEntry(entry);
    if (clean) out[zoneId] = clean;
  }
  return out;
}

function openPinDB() {
  if (pinDbPromise) return pinDbPromise;
  pinDbPromise = new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = window.indexedDB.open(PIN_DB_NAME, PIN_DB_VERSION);
    req.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(STORE_PINS)) {
        db.createObjectStore(STORE_PINS, { keyPath: 'modelKey' });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        pinDbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      pinDbPromise = null;
      reject(req.error);
    };
  });
  return pinDbPromise;
}

export async function getModelPinOverrides(modelKey) {
  if (!modelKey) return {};
  try {
    const db = await openPinDB();
    const rec = await new Promise((resolve) => {
      const req = db.transaction(STORE_PINS, 'readonly').objectStore(STORE_PINS).get(modelKey);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
    return sanitizeModelPinOverridesMap(rec?.pins || {});
  } catch {
    return {};
  }
}

export async function getAllPinOverrides() {
  try {
    const db = await openPinDB();
    const rows = await new Promise((resolve) => {
      const req = db.transaction(STORE_PINS, 'readonly').objectStore(STORE_PINS).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => resolve([]);
    });
    const out = {};
    for (const row of rows) {
      if (!row || !isSafeKey(row.modelKey)) continue;
      const clean = sanitizeModelPinOverridesMap(row.pins);
      if (Object.keys(clean).length > 0) {
        out[row.modelKey] = { pins: clean, updatedAt: row.updatedAt || Date.now() };
      }
    }
    return out;
  } catch {
    return {};
  }
}

export async function saveModelPinOverrides(modelKey, pinsObj) {
  if (!modelKey) return;
  try {
    const db = await openPinDB();
    const clean = sanitizeModelPinOverridesMap(pinsObj);
    await new Promise((resolve) => {
      const tx = db.transaction(STORE_PINS, 'readwrite');
      const store = tx.objectStore(STORE_PINS);
      if (Object.keys(clean).length === 0) {
        store.delete(modelKey);
      } else {
        store.put({ modelKey, pins: clean, updatedAt: Date.now() });
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore storage blocked
  }
}

function getActiveModelKey() {
  return state.currentCalibKey || state.currentModelName || (state.currentModelIsDemo ? '__demo__' : null);
}

/**
 * Loads saved per-zone pin overrides for the newly activated model into memory.
 */
export async function loadPinOverridesForCurrentModel() {
  const key = getActiveModelKey();
  activePinsModelKey = key;
  if (!key || state.currentModelIsDemo) {
    activePinsMap = {};
    return activePinsMap;
  }
  activePinsMap = await getModelPinOverrides(key);
  return activePinsMap;
}

export function hasPinOverride(targetId) {
  return Boolean(targetId && activePinsMap[targetId]);
}

export function isPinRelocateActive() {
  return Boolean(relocateTargetId);
}

export function configurePinOverrideRuntime({ THREE, getActiveModelGroup }) {
  runtimeThree = THREE;
  runtimeGetModelGroup = getActiveModelGroup;
}

/**
 * Converts a stored local-space pin override into world-space point, normal, and ideal camera focus.
 * Registered as Priority 1 inside `precisionAnchors.js` (`registerPinOverrideResolver`).
 */
export function resolveOverriddenZone3DPoint(targetId) {
  if (!targetId || !runtimeThree || !runtimeGetModelGroup) return null;
  const currentKey = getActiveModelKey();
  if (!currentKey || currentKey !== activePinsModelKey) return null;

  const entry = activePinsMap[targetId];
  if (!entry) return null;

  const modelGroup = runtimeGetModelGroup();
  if (!modelGroup) return null;
  modelGroup.updateMatrixWorld(true);

  const worldPos = new runtimeThree.Vector3(entry.pos[0], entry.pos[1], entry.pos[2])
    .applyMatrix4(modelGroup.matrixWorld);
  const worldNorm = new runtimeThree.Vector3(entry.normal[0], entry.normal[1], entry.normal[2])
    .transformDirection(modelGroup.matrixWorld)
    .normalize();

  const info = ANATOMY_ZONES[targetId];
  const cat = info?.cat || 'thorax';
  const focusDist = cat === 'head' ? 0.80 : cat === 'neck' ? 0.90 : 1.15;

  const viewDir = worldNorm.clone();
  viewDir.y = Math.max(-0.2, Math.min(0.45, viewDir.y + 0.06));
  viewDir.normalize();

  const camPos = worldPos.clone().addScaledVector(viewDir, focusDist);
  camPos.y = Math.max(0.24, camPos.y);

  const orientText = Math.abs(worldNorm.x) > 0.65
    ? 'ด้านข้าง'
    : (worldNorm.z >= 0 ? 'ด้านหน้า' : 'ด้านหลัง');
  const sideLabel = Math.abs(worldPos.x) < 0.035
    ? 'แนวกึ่งกลาง'
    : (worldPos.x < 0 ? 'ขวาของร่างกาย' : 'ซ้ายของร่างกาย');

  return {
    point: worldPos,
    normal: worldNorm,
    cameraPos: camPos,
    cameraTarget: worldPos.clone(),
    orientText,
    sideLabel,
    isUserOverride: true,
  };
}

export function syncPinOverrideCardUI(zoneId) {
  const bar = document.getElementById('pin-override-status-bar');
  const editBtn = document.getElementById('btn-pin-override');
  const hasOv = hasPinOverride(zoneId);
  if (bar) bar.classList.toggle('hidden', !hasOv);
  if (editBtn) editBtn.classList.toggle('is-active', hasOv || relocateTargetId === zoneId);
}

export function startPinRelocate(targetId, label, { kind = 'zone', onBeforeStart } = {}) {
  const modelGroup = runtimeGetModelGroup ? runtimeGetModelGroup() : null;
  if (!modelGroup || !targetId) {
    if (relocateCallbacks.showToast) relocateCallbacks.showToast('กรุณาโหลดโมเดลก่อนปรับตำแหน่งจุด');
    return false;
  }

  if (onBeforeStart) onBeforeStart();
  relocateTargetId = targetId;
  relocateTargetLabel = label || ANATOMY_ZONES[targetId]?.th || targetId;
  relocateKind = kind;

  const banner = document.getElementById('pin-override-banner');
  const textEl = document.getElementById('pin-override-banner-text');
  if (textEl) {
    textEl.textContent = `แตะตำแหน่งที่ถูกต้องของ "${relocateTargetLabel}" บนพื้นผิวโมเดล`;
  }
  banner?.classList.remove('hidden');
  return true;
}

export function cancelPinRelocate(notify = true) {
  if (!relocateTargetId) return;
  relocateTargetId = null;
  relocateTargetLabel = '';
  document.getElementById('pin-override-banner')?.classList.add('hidden');
  if (notify && relocateCallbacks.showToast) {
    relocateCallbacks.showToast('ยกเลิกการย้ายหมุดแล้ว');
  }
}

export async function handlePinRelocateTap(worldPoint, worldNormal) {
  if (!relocateTargetId || !runtimeThree || !runtimeGetModelGroup) return false;
  const modelGroup = runtimeGetModelGroup();
  if (!modelGroup) return false;

  const targetId = relocateTargetId;
  const targetLabel = relocateTargetLabel;
  const kind = relocateKind;

  modelGroup.updateMatrixWorld(true);
  const invMat = modelGroup.matrixWorld.clone().invert();
  const localPos = worldPoint.clone().applyMatrix4(invMat);
  const localNorm = worldNormal.clone().transformDirection(invMat).normalize();

  const key = getActiveModelKey();
  activePinsModelKey = key;
  activePinsMap[targetId] = {
    pos: [localPos.x, localPos.y, localPos.z],
    normal: [localNorm.x, localNorm.y, localNorm.z],
    updatedAt: Date.now(),
  };

  if (key && !state.currentModelIsDemo) {
    await saveModelPinOverrides(key, activePinsMap);
  }

  relocateTargetId = null;
  relocateTargetLabel = '';
  document.getElementById('pin-override-banner')?.classList.add('hidden');

  if (relocateCallbacks.onPinUpdated) {
    relocateCallbacks.onPinUpdated({ targetId, kind, worldPoint, worldNormal });
  }
  if (relocateCallbacks.showToast) {
    relocateCallbacks.showToast(`บันทึกตำแหน่งหมุดใหม่ของ "${targetLabel}" แล้ว ✓`);
  }
  return true;
}

export async function resetZonePinOverride(targetId) {
  if (!targetId || !activePinsMap[targetId]) return false;
  delete activePinsMap[targetId];

  const key = getActiveModelKey();
  if (key && !state.currentModelIsDemo) {
    await saveModelPinOverrides(key, activePinsMap);
  }

  syncPinOverrideCardUI(targetId);
  if (relocateCallbacks.onPinReset) {
    relocateCallbacks.onPinReset(targetId);
  }
  if (relocateCallbacks.showToast) {
    relocateCallbacks.showToast('รีเซ็ตตำแหน่งหมุดจุดนี้กลับเป็นค่าอัตโนมัติแล้ว');
  }
  return true;
}

let pinUiBound = false;

export function initPinOverridesUI(callbacks = {}) {
  relocateCallbacks = { ...relocateCallbacks, ...callbacks };
  if (pinUiBound) return;
  pinUiBound = true;

  document.getElementById('btn-pin-override-cancel')?.addEventListener('click', () => {
    cancelPinRelocate(true);
  });
}
