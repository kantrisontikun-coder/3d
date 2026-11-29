import { state } from '../state.js';
import {
  getAllCalibrations,
  saveModelCalibration,
  getAllLayerOverrides,
  saveModelLayerOverrides,
  getAllBookmarks,
  setZoneBookmark,
  getAllStudyStats,
  saveStudyStatRecord,
  loadUserPrefs,
  saveUserPrefs,
} from '../storage/modelStore.js';
import {
  getAllPinOverrides,
  saveModelPinOverrides,
  sanitizeModelPinOverridesMap,
} from './pinOverrides.js';
import {
  loadSm2ScheduleMap,
  saveAllSm2ScheduleMap,
} from './studyHelpers.js';

export const PROFILE_SCHEMA_VERSION = 1;
const USER_NOTES_KEY = 'AnatomyProbeUserNotes_v1';
const MAX_IMPORT_BYTES = 5 * 1024 * 1024; // 5 MB guard (JSON only, never .glb binary)
const SAFARI_REVOKE_DELAY_MS = 30000; // 30s delay for iPad Safari Blob download reliability

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const VALID_LAYER_ROLES = new Set(['outer', 'hair', 'inner', 'hidden']);
const VALID_PRESETS = new Set(['anime', 'realistic']);
const VALID_CALIB_MODES = new Set(['none', '2tap', '4tap', '7tap']);
const VALID_PERF_MODES = new Set(['lite', 'auto', 'high']);
const VALID_FLOOR_STYLES = new Set(['rings', 'grid', 'minimal']);

function isPlainObject(val) {
  return val !== null && typeof val === 'object' && !Array.isArray(val);
}

function isSafeKey(k) {
  return typeof k === 'string' && k.length > 0 && k.length <= 256 && !FORBIDDEN_KEYS.has(k);
}

function clampFinite(val, min, max, fallback) {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, val));
}

function sanitizeManualPoints(raw) {
  const base = {
    neckY: null,
    xiphoidY: null,
    umbilicusY: null,
    pubisY: null,
    nasionY: null,
    acromionX: null,
    patellaY: null,
  };
  if (!isPlainObject(raw)) return base;
  for (const key of ['neckY', 'xiphoidY', 'umbilicusY', 'pubisY', 'nasionY', 'patellaY']) {
    const v = raw[key];
    if (typeof v === 'number' && Number.isFinite(v)) {
      base[key] = clampFinite(v, 0.2, 2.2, null);
    }
  }
  if (typeof raw.acromionX === 'number' && Number.isFinite(raw.acromionX)) {
    base.acromionX = clampFinite(raw.acromionX, 0.08, 0.45, null);
  }
  return base;
}

function sanitizeCalibrationEntry(raw) {
  if (!isPlainObject(raw)) return null;
  const presetKey = VALID_PRESETS.has(raw.presetKey) ? raw.presetKey : 'anime';
  const manualCalibMode = VALID_CALIB_MODES.has(raw.manualCalibMode) ? raw.manualCalibMode : 'none';
  const manualPoints = sanitizeManualPoints(raw.manualPoints);
  const hasManualCalib = Boolean(
    raw.hasManualCalib && manualPoints.neckY !== null && manualPoints.pubisY !== null
  );
  const wizardVerified = Boolean(raw.wizardVerified || manualCalibMode === '7tap');
  const yOffset = clampFinite(raw.yOffset, -0.25, 0.25, 0);
  const torsoScale = clampFinite(raw.torsoScale, 0.6, 1.5, 1.0);
  const updatedAt =
    typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) && raw.updatedAt > 0
      ? Math.floor(raw.updatedAt)
      : Date.now();

  return {
    presetKey,
    hasManualCalib,
    manualCalibMode: hasManualCalib ? (manualCalibMode === 'none' ? '2tap' : manualCalibMode) : 'none',
    wizardVerified,
    manualPoints,
    yOffset,
    torsoScale,
    updatedAt,
  };
}

function sanitizeLayerOverrideEntry(raw) {
  if (!isPlainObject(raw)) return null;
  const sourceMap = isPlainObject(raw.overrides) ? raw.overrides : raw;
  const overrides = {};
  let validCount = 0;

  for (const [k, v] of Object.entries(sourceMap)) {
    if (!isSafeKey(k)) continue;
    if (k === 'modelKey' || k === 'updatedAt' || k === 'overrides') continue;
    if (typeof v === 'string' && VALID_LAYER_ROLES.has(v)) {
      overrides[k] = v;
      validCount++;
    }
  }

  if (validCount === 0) return null;
  const updatedAt =
    typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) && raw.updatedAt > 0
      ? Math.floor(raw.updatedAt)
      : Date.now();

  return { overrides, updatedAt };
}

function sanitizePreferences(raw) {
  if (!isPlainObject(raw)) return {};
  const out = {};

  if (typeof raw.bgTheme === 'string' && raw.bgTheme.length > 0 && raw.bgTheme.length <= 64) {
    out.bgTheme = raw.bgTheme;
  }
  if (typeof raw.bgPattern === 'string' && raw.bgPattern.length > 0 && raw.bgPattern.length <= 64) {
    out.bgPattern = raw.bgPattern;
  }
  if (typeof raw.bgPatternOpacity === 'number' && Number.isFinite(raw.bgPatternOpacity)) {
    out.bgPatternOpacity = clampFinite(raw.bgPatternOpacity, 0, 1, 0.45);
  }
  if (typeof raw.bgFloorStyle === 'string' && VALID_FLOOR_STYLES.has(raw.bgFloorStyle)) {
    out.bgFloorStyle = raw.bgFloorStyle;
  }
  if (typeof raw.bgSyncLights === 'boolean') {
    out.bgSyncLights = raw.bgSyncLights;
  }
  if (typeof raw.bgCustomDim === 'number' && Number.isFinite(raw.bgCustomDim)) {
    out.bgCustomDim = clampFinite(raw.bgCustomDim, 0.2, 0.95, 0.65);
  }
  if (typeof raw.bgCustomBlur === 'number' && Number.isFinite(raw.bgCustomBlur)) {
    out.bgCustomBlur = Math.round(clampFinite(raw.bgCustomBlur, 0, 24, 4));
  }
  if (typeof raw.perfMode === 'string' && VALID_PERF_MODES.has(raw.perfMode)) {
    out.perfMode = raw.perfMode;
  }
  if (typeof raw.quizBestStreak === 'number' && Number.isFinite(raw.quizBestStreak) && raw.quizBestStreak >= 0) {
    out.quizBestStreak = Math.floor(raw.quizBestStreak);
  }
  if (typeof raw.clothesOpacity === 'number' && Number.isFinite(raw.clothesOpacity)) {
    out.clothesOpacity = clampFinite(raw.clothesOpacity, 0.05, 0.85, 0.22);
  }
  if (typeof raw.xrayHair === 'boolean') {
    out.xrayHair = raw.xrayHair;
  }

  return out;
}

function sanitizeQuizStats(raw) {
  if (!isPlainObject(raw)) return {};
  const out = {};
  for (const [zoneId, rec] of Object.entries(raw)) {
    if (!isSafeKey(zoneId) || !isPlainObject(rec)) continue;
    const attempts = Math.max(0, Math.floor(Number(rec.attempts) || 0));
    const wrongCount = Math.max(0, Math.floor(Number(rec.wrongCount) || 0));
    const correctCount = Math.max(0, Math.floor(Number(rec.correctCount) || 0));
    const lastWrongAt = Math.max(0, Math.floor(Number(rec.lastWrongAt) || 0));
    const lastSeen = Math.max(0, Math.floor(Number(rec.lastSeen) || 0));
    const clean = { attempts, wrongCount, correctCount, lastWrongAt, lastSeen };

    // Optional SM-2 Lite fields (backward-compatible with older .json profiles)
    if (typeof rec.repetitions === 'number' && Number.isFinite(rec.repetitions)) {
      clean.repetitions = Math.max(0, Math.floor(rec.repetitions));
    }
    if (typeof rec.interval === 'number' && Number.isFinite(rec.interval)) {
      clean.interval = Math.max(1, Math.min(365, Math.round(rec.interval)));
    }
    if (typeof rec.easeFactor === 'number' && Number.isFinite(rec.easeFactor)) {
      clean.easeFactor = Number(clampFinite(rec.easeFactor, 1.3, 3.0, 2.5).toFixed(2));
    }
    if (typeof rec.nextReviewAt === 'number' && Number.isFinite(rec.nextReviewAt) && rec.nextReviewAt > 0) {
      clean.nextReviewAt = Math.floor(rec.nextReviewAt);
    }

    out[zoneId] = clean;
  }
  return out;
}

function sanitizeUserNotes(raw) {
  if (!isPlainObject(raw)) return {};
  const out = {};
  for (const [zoneId, text] of Object.entries(raw)) {
    if (!isSafeKey(zoneId) || typeof text !== 'string') continue;
    out[zoneId] = text.slice(0, 4000);
  }
  return out;
}

/**
 * Pure builder creating a schemaVersion 1 export payload (JSON-serializable, zero binary .glb data).
 */
export function buildProfileExportPayload({
  calibrations = {},
  layerOverrides = {},
  pinOverrides = {},
  favorites = [],
  preferences = {},
  quizStats = {},
  userNotes = {},
  exportedAt = new Date().toISOString(),
} = {}) {
  return {
    app: 'SurfaceAnatomyProbe3D',
    schemaVersion: PROFILE_SCHEMA_VERSION,
    exportedAt,
    calibrations,
    layerOverrides,
    pinOverrides,
    favorites: Array.from(new Set(favorites.filter((z) => isSafeKey(z)))),
    preferences: sanitizePreferences(preferences),
    quizStats: sanitizeQuizStats(quizStats),
    userNotes: sanitizeUserNotes(userNotes),
  };
}

/**
 * Pure schema validator & sanitizer for incoming .json sync files.
 */
export function validateProfilePayload(raw) {
  if (!isPlainObject(raw)) {
    return { ok: false, error: 'โครงสร้างไฟล์ JSON ไม่ถูกต้อง (ต้องเป็น Object)' };
  }

  if (typeof raw.schemaVersion !== 'number' || !Number.isInteger(raw.schemaVersion)) {
    return { ok: false, error: 'ไฟล์นี้ไม่มี schemaVersion ที่รองรับ (ไม่ใช่ไฟล์การตั้งค่าของ Anatomy 3D)' };
  }

  if (raw.schemaVersion < 1 || raw.schemaVersion > PROFILE_SCHEMA_VERSION) {
    return {
      ok: false,
      error: `ไม่รองรับ schemaVersion ${raw.schemaVersion} (แอปรองรับสูงสุดเวอร์ชัน ${PROFILE_SCHEMA_VERSION})`,
    };
  }

  if (raw.exportedAt !== undefined && typeof raw.exportedAt !== 'string') {
    return { ok: false, error: 'ฟิลด์ exportedAt ไม่ถูกต้อง' };
  }

  const warnings = [];

  const calibrations = {};
  if (raw.calibrations !== undefined) {
    if (!isPlainObject(raw.calibrations)) {
      return { ok: false, error: 'ฟิลด์ calibrations ไม่ถูกต้อง' };
    }
    for (const [modelKey, entry] of Object.entries(raw.calibrations)) {
      if (!isSafeKey(modelKey)) continue;
      const clean = sanitizeCalibrationEntry(entry);
      if (clean) calibrations[modelKey] = clean;
      else warnings.push(`ข้าม calibration ที่ไม่สมบูรณ์: ${modelKey}`);
    }
  }

  const layerOverrides = {};
  if (raw.layerOverrides !== undefined) {
    if (!isPlainObject(raw.layerOverrides)) {
      return { ok: false, error: 'ฟิลด์ layerOverrides ไม่ถูกต้อง' };
    }
    for (const [modelKey, entry] of Object.entries(raw.layerOverrides)) {
      if (!isSafeKey(modelKey)) continue;
      const clean = sanitizeLayerOverrideEntry(entry);
      if (clean) layerOverrides[modelKey] = clean;
    }
  }

  const pinOverrides = {};
  if (raw.pinOverrides !== undefined) {
    if (!isPlainObject(raw.pinOverrides)) {
      return { ok: false, error: 'ฟิลด์ pinOverrides ไม่ถูกต้อง' };
    }
    for (const [modelKey, entry] of Object.entries(raw.pinOverrides)) {
      if (!isSafeKey(modelKey)) continue;
      const cleanPins = sanitizeModelPinOverridesMap(entry);
      if (Object.keys(cleanPins).length > 0) {
        pinOverrides[modelKey] = {
          pins: cleanPins,
          updatedAt:
            typeof entry?.updatedAt === 'number' && Number.isFinite(entry.updatedAt) && entry.updatedAt > 0
              ? Math.floor(entry.updatedAt)
              : Date.now(),
        };
      }
    }
  }

  const favorites = [];
  if (raw.favorites !== undefined) {
    if (!Array.isArray(raw.favorites)) {
      return { ok: false, error: 'ฟิลด์ favorites ต้องเป็นรายการ (Array)' };
    }
    const seen = new Set();
    for (const item of raw.favorites) {
      if (isSafeKey(item) && !seen.has(item)) {
        seen.add(item);
        favorites.push(item);
      }
    }
  }

  if (raw.preferences !== undefined && !isPlainObject(raw.preferences)) {
    return { ok: false, error: 'ฟิลด์ preferences ไม่ถูกต้อง' };
  }
  const preferences = sanitizePreferences(raw.preferences);

  if (raw.quizStats !== undefined && !isPlainObject(raw.quizStats)) {
    return { ok: false, error: 'ฟิลด์ quizStats ไม่ถูกต้อง' };
  }
  const quizStats = sanitizeQuizStats(raw.quizStats);

  if (raw.userNotes !== undefined && !isPlainObject(raw.userNotes)) {
    return { ok: false, error: 'ฟิลด์ userNotes ไม่ถูกต้อง' };
  }
  const userNotes = sanitizeUserNotes(raw.userNotes);

  return {
    ok: true,
    warnings,
    data: {
      schemaVersion: raw.schemaVersion,
      exportedAt: raw.exportedAt || null,
      calibrations,
      layerOverrides,
      pinOverrides,
      favorites,
      preferences,
      quizStats,
      userNotes,
    },
  };
}

/**
 * Pure non-destructive merge of incoming validated profile data into existing device data.
 * Never drops unrelated models, existing bookmarks, or binary .glb data.
 */
export function mergeProfileData(existing = {}, incoming = {}) {
  const curCalibs = isPlainObject(existing.calibrations) ? existing.calibrations : {};
  const curLayers = isPlainObject(existing.layerOverrides) ? existing.layerOverrides : {};
  const curPins = isPlainObject(existing.pinOverrides) ? existing.pinOverrides : {};
  const curFavs = Array.isArray(existing.favorites) ? existing.favorites : [];
  const curPrefs = isPlainObject(existing.preferences) ? existing.preferences : {};
  const curStats = isPlainObject(existing.quizStats) ? existing.quizStats : {};
  const curNotes = isPlainObject(existing.userNotes) ? existing.userNotes : {};

  const inCalibs = isPlainObject(incoming.calibrations) ? incoming.calibrations : {};
  const inLayers = isPlainObject(incoming.layerOverrides) ? incoming.layerOverrides : {};
  const inPins = isPlainObject(incoming.pinOverrides) ? incoming.pinOverrides : {};
  const inFavs = Array.isArray(incoming.favorites) ? incoming.favorites : [];
  const inPrefs = isPlainObject(incoming.preferences) ? incoming.preferences : {};
  const inStats = isPlainObject(incoming.quizStats) ? incoming.quizStats : {};
  const inNotes = isPlainObject(incoming.userNotes) ? incoming.userNotes : {};

  // 1. Merge Calibrations (preserve untouched characters, upsert imported characters)
  const mergedCalibrations = { ...curCalibs };
  const importedCalibKeys = [];
  for (const [k, v] of Object.entries(inCalibs)) {
    mergedCalibrations[k] = { ...v };
    importedCalibKeys.push(k);
  }

  // 2. Merge Layer Overrides per character (merge individual layer keys non-destructively)
  const mergedLayerOverrides = {};
  for (const [k, v] of Object.entries(curLayers)) {
    mergedLayerOverrides[k] = {
      overrides: { ...(v?.overrides || {}) },
      updatedAt: v?.updatedAt || Date.now(),
    };
  }
  const importedLayerKeys = [];
  for (const [k, v] of Object.entries(inLayers)) {
    const prevMap = mergedLayerOverrides[k]?.overrides || {};
    mergedLayerOverrides[k] = {
      overrides: { ...prevMap, ...(v?.overrides || {}) },
      updatedAt: Math.max(mergedLayerOverrides[k]?.updatedAt || 0, v?.updatedAt || Date.now()),
    };
    importedLayerKeys.push(k);
  }

  // 2b. Merge Direct Pin Overrides per character (non-destructive per-zone merge)
  const mergedPinOverrides = {};
  for (const [k, v] of Object.entries(curPins)) {
    mergedPinOverrides[k] = {
      pins: { ...(v?.pins || {}) },
      updatedAt: v?.updatedAt || Date.now(),
    };
  }
  const importedPinKeys = [];
  for (const [k, v] of Object.entries(inPins)) {
    const prevPins = mergedPinOverrides[k]?.pins || {};
    mergedPinOverrides[k] = {
      pins: { ...prevPins, ...(v?.pins || {}) },
      updatedAt: Math.max(mergedPinOverrides[k]?.updatedAt || 0, v?.updatedAt || Date.now()),
    };
    importedPinKeys.push(k);
  }

  // 3. Union Favorites
  const favSet = new Set(curFavs);
  let newFavCount = 0;
  for (const z of inFavs) {
    if (!favSet.has(z)) newFavCount++;
    favSet.add(z);
  }
  const mergedFavorites = Array.from(favSet);

  // 4. Merge Preferences (keep higher quizBestStreak)
  const mergedPreferences = { ...curPrefs, ...inPrefs };
  if (typeof curPrefs.quizBestStreak === 'number' || typeof inPrefs.quizBestStreak === 'number') {
    mergedPreferences.quizBestStreak = Math.max(
      curPrefs.quizBestStreak || 0,
      inPrefs.quizBestStreak || 0
    );
  }

  // 5. Merge Quiz Stats (keep higher cumulative progress per zone + newer SM-2 schedule)
  const mergedQuizStats = { ...curStats };
  let importedStatsCount = 0;
  for (const [zoneId, rec] of Object.entries(inStats)) {
    const prev = mergedQuizStats[zoneId];
    if (!prev) {
      mergedQuizStats[zoneId] = { ...rec };
    } else {
      const mergedRec = {
        attempts: Math.max(prev.attempts || 0, rec.attempts || 0),
        correctCount: Math.max(prev.correctCount || 0, rec.correctCount || 0),
        wrongCount: Math.max(prev.wrongCount || 0, rec.wrongCount || 0),
        lastWrongAt: Math.max(prev.lastWrongAt || 0, rec.lastWrongAt || 0),
        lastSeen: Math.max(prev.lastSeen || 0, rec.lastSeen || 0),
      };
      const recHasSm2 = Number.isFinite(rec.nextReviewAt) && rec.nextReviewAt > 0;
      const prevHasSm2 = Number.isFinite(prev.nextReviewAt) && prev.nextReviewAt > 0;
      const sm2Src =
        recHasSm2 && (!prevHasSm2 || (rec.lastSeen || 0) >= (prev.lastSeen || 0))
          ? rec
          : prevHasSm2
            ? prev
            : null;
      if (sm2Src) {
        mergedRec.repetitions = sm2Src.repetitions ?? 0;
        mergedRec.interval = sm2Src.interval ?? 1;
        mergedRec.easeFactor = sm2Src.easeFactor ?? 2.5;
        mergedRec.nextReviewAt = sm2Src.nextReviewAt;
      }
      mergedQuizStats[zoneId] = mergedRec;
    }
    importedStatsCount++;
  }

  // 6. Merge User Notes
  const mergedUserNotes = { ...curNotes, ...inNotes };
  const importedNotesCount = Object.keys(inNotes).length;

  const uniqueProfileKeys = new Set([...importedCalibKeys, ...importedLayerKeys, ...importedPinKeys]);

  return {
    merged: {
      calibrations: mergedCalibrations,
      layerOverrides: mergedLayerOverrides,
      pinOverrides: mergedPinOverrides,
      favorites: mergedFavorites,
      preferences: mergedPreferences,
      quizStats: mergedQuizStats,
      userNotes: mergedUserNotes,
    },
    summary: {
      profileCount: uniqueProfileKeys.size,
      calibrationCount: importedCalibKeys.length,
      layerProfileCount: importedLayerKeys.length,
      pinOverrideModelCount: importedPinKeys.length,
      favoritesImported: inFavs.length,
      favoritesAdded: newFavCount,
      hasPreferences: Object.keys(inPrefs).length > 0,
      quizStatsCount: importedStatsCount,
      userNotesCount: importedNotesCount,
    },
  };
}

function loadStoredUserNotes() {
  try {
    const raw = window.localStorage.getItem(USER_NOTES_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return sanitizeUserNotes(parsed);
  } catch {
    return {};
  }
}

function saveStoredUserNotes(notesObj) {
  try {
    window.localStorage.setItem(USER_NOTES_KEY, JSON.stringify(sanitizeUserNotes(notesObj)));
  } catch {
    // ignore storage blocked
  }
}

async function readCurrentDeviceSnapshot() {
  const [calibList, layerList, pinOverrides, bookmarksSet, statsMap] = await Promise.all([
    getAllCalibrations(),
    getAllLayerOverrides(),
    getAllPinOverrides(),
    getAllBookmarks(),
    getAllStudyStats(),
  ]);

  const calibrations = {};
  for (const rec of calibList) {
    if (!rec || !isSafeKey(rec.modelName)) continue;
    const clean = sanitizeCalibrationEntry(rec);
    if (clean) calibrations[rec.modelName] = clean;
  }

  const layerOverrides = {};
  for (const rec of layerList) {
    if (!rec || !isSafeKey(rec.modelKey)) continue;
    const clean = sanitizeLayerOverrideEntry(rec);
    if (clean) layerOverrides[rec.modelKey] = clean;
  }

  const favorites = Array.from(bookmarksSet);

  const storedPrefs = loadUserPrefs();
  const preferences = sanitizePreferences({
    ...storedPrefs,
    bgTheme: state.bgTheme,
    bgPattern: state.bgPattern,
    bgPatternOpacity: state.bgPatternOpacity,
    bgFloorStyle: state.bgFloorStyle,
    bgSyncLights: state.bgSyncLights,
    bgCustomDim: state.bgCustomDim,
    bgCustomBlur: state.bgCustomBlur,
    perfMode: state.perfMode,
    quizBestStreak: state.quizBestStreak,
    clothesOpacity: state.clothesOpacity,
    xrayHair: state.xrayHair,
  });

  const sm2Map = loadSm2ScheduleMap();
  const quizStats = {};
  for (const [zoneId, rec] of statsMap.entries()) {
    if (!isSafeKey(zoneId)) continue;
    const sm2 = sm2Map[zoneId];
    quizStats[zoneId] = {
      attempts: rec.attempts || 0,
      wrongCount: rec.wrongCount || 0,
      correctCount: rec.correctCount || 0,
      lastWrongAt: rec.lastWrongAt || 0,
      lastSeen: rec.lastSeen || 0,
      ...(sm2 && Number.isFinite(sm2.nextReviewAt)
        ? {
            repetitions: sm2.repetitions || 0,
            interval: sm2.interval || 1,
            easeFactor: sm2.easeFactor || 2.5,
            nextReviewAt: sm2.nextReviewAt,
          }
        : {}),
    };
  }

  const userNotes = loadStoredUserNotes();

  return {
    calibrations,
    layerOverrides,
    pinOverrides,
    favorites,
    preferences,
    quizStats,
    userNotes,
  };
}

/**
 * Exports all settings (without heavy .glb binaries) as a .json download.
 * Uses Blob + 30s delayed URL.revokeObjectURL for iPad Safari compatibility.
 */
export async function exportSettingsProfile() {
  const snapshot = await readCurrentDeviceSnapshot();
  const payload = buildProfileExportPayload(snapshot);
  const jsonText = JSON.stringify(payload, null, 2);

  const stamp = new Date().toISOString().slice(0, 10);
  const filename = `SurfaceAnatomy_Profile_${stamp}.json`;

  const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  // Keep Blob URL alive for 30s so iPadOS Safari finishes asynchronous file download handoff
  setTimeout(() => URL.revokeObjectURL(url), SAFARI_REVOKE_DELAY_MS);

  const profileKeys = new Set([
    ...Object.keys(payload.calibrations),
    ...Object.keys(payload.layerOverrides),
    ...Object.keys(payload.pinOverrides),
  ]);

  return {
    ok: true,
    filename,
    profileCount: profileKeys.size,
    calibrationCount: Object.keys(payload.calibrations).length,
    layerProfileCount: Object.keys(payload.layerOverrides).length,
    favoritesCount: payload.favorites.length,
  };
}

/**
 * Validates and merges an imported .json settings file into IndexedDB + localStorage
 * without deleting or touching any binary .glb models.
 */
export async function importSettingsProfileFile(file) {
  if (!file) {
    return { ok: false, error: 'ไม่ได้เลือกไฟล์' };
  }
  if (file.size > MAX_IMPORT_BYTES) {
    return { ok: false, error: 'ไฟล์มีขนาดใหญ่เกิน 5 MB (กรุณาเลือกไฟล์การตั้งค่า .json เท่านั้น)' };
  }

  let rawText;
  try {
    rawText = await file.text();
  } catch {
    return { ok: false, error: 'ไม่สามารถอ่านไฟล์ได้' };
  }

  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, error: 'ไฟล์ไม่ใช่รูปแบบ JSON ที่ถูกต้อง' };
  }

  const validation = validateProfilePayload(parsed);
  if (!validation.ok) {
    return { ok: false, error: validation.error };
  }

  const existing = await readCurrentDeviceSnapshot();
  const { merged, summary } = mergeProfileData(existing, validation.data);

  // Persist ONLY imported/merged settings stores — NEVER touches STORE_MODELS (.glb binaries)
  const writeTasks = [];

  for (const [modelName, calib] of Object.entries(validation.data.calibrations)) {
    writeTasks.push(saveModelCalibration(modelName, calib));
  }

  for (const modelKey of Object.keys(validation.data.layerOverrides)) {
    const mergedEntry = merged.layerOverrides[modelKey];
    if (mergedEntry?.overrides) {
      writeTasks.push(saveModelLayerOverrides(modelKey, mergedEntry.overrides));
    }
  }

  for (const modelKey of Object.keys(validation.data.pinOverrides)) {
    const mergedEntry = merged.pinOverrides[modelKey];
    if (mergedEntry?.pins) {
      writeTasks.push(saveModelPinOverrides(modelKey, mergedEntry.pins));
    }
  }

  for (const zoneId of validation.data.favorites) {
    state.bookmarks.add(zoneId);
    writeTasks.push(setZoneBookmark(zoneId, true));
  }

  const nextSm2Map = loadSm2ScheduleMap();
  let sm2Updated = false;
  for (const zoneId of Object.keys(validation.data.quizStats)) {
    const rec = merged.quizStats[zoneId];
    if (rec) {
      state.studyStats.set(zoneId, { zoneId, ...rec });
      writeTasks.push(saveStudyStatRecord(zoneId, rec));
      if (Number.isFinite(rec.nextReviewAt) && rec.nextReviewAt > 0) {
        nextSm2Map[zoneId] = {
          repetitions: rec.repetitions || 0,
          interval: rec.interval || 1,
          easeFactor: rec.easeFactor || 2.5,
          nextReviewAt: rec.nextReviewAt,
        };
        sm2Updated = true;
      }
    }
  }

  await Promise.all(writeTasks);
  if (sm2Updated) {
    saveAllSm2ScheduleMap(nextSm2Map);
  }

  if (Object.keys(merged.preferences).length > 0) {
    saveUserPrefs(merged.preferences);
  }

  if (Object.keys(validation.data.userNotes).length > 0) {
    saveStoredUserNotes(merged.userNotes);
  }

  return {
    ok: true,
    summary,
    merged,
    imported: validation.data,
    warnings: validation.warnings,
  };
}

let syncBound = false;

/**
 * Binds Export/Import JSON profile buttons inside the Saved Models drawer.
 */
export function initProfileSync({ showToast, onProfileImported } = {}) {
  if (syncBound) return;
  syncBound = true;

  const exportBtn = document.getElementById('btn-profile-export');
  const importBtn = document.getElementById('btn-profile-import');
  const fileInput = document.getElementById('profile-json-input');

  exportBtn?.addEventListener('click', async () => {
    try {
      exportBtn.disabled = true;
      const res = await exportSettingsProfile();
      if (showToast) {
        showToast(
          `ส่งออกการตั้งค่าแล้ว (${res.profileCount} โปรไฟล์ตัวละคร, ★ ${res.favoritesCount} รายการโปรด) -> ${res.filename}`
        );
      }
    } catch (err) {
      console.error('Export profile error:', err);
      if (showToast) showToast('ส่งออกไฟล์การตั้งค่าไม่สำเร็จ');
    } finally {
      exportBtn.disabled = false;
    }
  });

  importBtn?.addEventListener('click', () => {
    fileInput?.click();
  });

  fileInput?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      if (importBtn) importBtn.disabled = true;
      const res = await importSettingsProfileFile(file);
      if (!res.ok) {
        if (showToast) showToast(`นำเข้าไม่สำเร็จ: ${res.error}`);
        return;
      }

      if (onProfileImported) {
        await onProfileImported(res);
      }

      const s = res.summary;
      const parts = [];
      if (s.profileCount > 0) parts.push(`${s.profileCount} โปรไฟล์ตัวละคร`);
      if (s.favoritesImported > 0) parts.push(`★ ${s.favoritesImported} รายการโปรด`);
      if (s.hasPreferences) parts.push('ธีม/คุณภาพภาพ');
      if (s.quizStatsCount > 0) parts.push(`สถิติควิซ ${s.quizStatsCount} โซน`);
      const detail = parts.length > 0 ? parts.join(', ') : 'การตั้งค่าพื้นฐาน';
      if (showToast) {
        showToast(`นำเข้าสำเร็จ (${detail}) • โมเดล .glb เดิมอยู่ครบ 100%`);
      }
    } catch (err) {
      console.error('Import profile error:', err);
      if (showToast) showToast('เกิดข้อผิดพลาดระหว่างนำเข้าไฟล์ .json');
    } finally {
      if (importBtn) importBtn.disabled = false;
    }
  });
}
