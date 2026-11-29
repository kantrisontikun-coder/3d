import { state } from '../state.js';
import { DARK_THEMES, BG_PATTERNS } from '../data/themes.js';
import { KEY_DERMATOMES } from '../data/clinicalOverlays.js';
import {
  getAllSavedModelsMeta,
  getStorageEstimate,
  deleteSavedModel,
  getAllCalibratedModelNames,
  getAllCalibrations,
  getLegacyPmxCacheSummary,
  clearLegacyPmxCache,
} from '../storage/modelStore.js';
import {
  guideGroup,
  getActiveModelGroup,
  setCameraPreset,
  applyPerformanceMode,
  placeSurfaceMarker,
  smoothCameraTo,
  requestRender,
} from '../engine/sceneManager.js';
import { resolveZone3DPoint } from '../engine/anatomyClassifier.js';
import {
  applyClothesXray,
  recomputeMeshBuckets,
  loadCharacterFile,
  loadSavedRecord,
  loadDemoMannequin,
} from '../engine/modelLoader.js';
import {
  computeBaseAnchors,
  applyOffsetsAndRebuild,
  persistCurrentCalibration,
  startManualCalibration,
  cancelManualCalibration,
} from '../engine/calibrationManager.js';
import {
  applyBackgroundStudio,
  setCustomWallpaperFile,
  removeCustomWallpaper,
} from '../engine/backgroundStudio.js';
import { cacheLandmarkDimensions, updateLandmarks2D } from '../engine/landmarksOverlay.js';
import {
  buildClinicalOverlay,
  clearClinicalOverlays,
  setOverlaySelectHandler,
} from '../engine/clinicalOverlays.js';
import { showInfoCard, hideInfoCard, initInfoCard, setBookmarkChangedHandler } from './infoCard.js';
import { initQuizUI, handleQuizAttempt, setQuizActive, setQuizStatsUpdatedHandler } from './quizController.js';
import { initAtlasPanel, renderAtlasList } from './atlasPanel.js';
import { initLayerInspector, refreshLayerInspector } from './layerInspector.js';
import { initProfileSync } from '../features/profileSync.js';
import {
  ENHANCED_DERMATOMES,
  CLINICAL_LANDMARK_GROUPS,
  rebuildFeatureOverlays,
  clearFeatureOverlays,
  setFeatureOverlaySelectHandler,
  registerHeatmapLayerBuilder,
} from '../features/clinicalOverlay.js';
import {
  createMasteryHeatmapBuilder,
  summarizeMasteryHeatmap,
} from '../features/quizEnhanced.js';
import {
  initMatteClayUI,
  disableMatteClayMode,
  resetMatteClayOnModelChange,
} from '../features/matteClayMode.js';
import {
  reloadZoneNotesFromStorage,
  syncZoneNoteUI,
} from '../features/zoneNotes.js';
import {
  syncPrecisionFaceToAnchors,
  resolveSmartZone3DPoint,
} from '../features/precisionAnchors.js';
import {
  initLandmarkWizardUI,
  cancelLandmarkWizard,
  restoreWizardExtrasForCurrentModel,
} from '../features/landmarkWizard.js';
import {
  initPinOverridesUI,
  loadPinOverridesForCurrentModel,
  startPinRelocate,
  cancelPinRelocate,
  resetZonePinOverride,
  hasPinOverride,
  syncPinOverrideCardUI,
} from '../features/pinOverrides.js';
import { getCurrentCardZoneId } from './infoCard.js';
import { getReferredPainPattern } from '../features/referredPain.js';
import {
  initAnatomicalPlanesUI,
  hasAnyAnatomicalPlaneActive,
  rebuildAnatomicalPlanes,
  resetAnatomicalPlanesOnModelChange,
} from '../features/anatomicalPlanes.js';
import {
  toggleSketchMode,
  setSketchMode,
  isSketchModeActive,
} from '../features/sketchOverlay.js';
import {
  initKeyboardShortcuts,
  syncDueTodayBadgeUI,
} from '../features/studyHelpers.js';

const DRAWER_IDS = ['saved-models-panel', 'offset-panel', 'bg-panel', 'atlas-panel', 'overlay-menu-panel'];

let toastTimer = null;

export function showToast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.remove('is-visible');
  }, 2400);
}

export function closeAllDrawers(exceptId = null) {
  DRAWER_IDS.forEach((id) => {
    if (id !== exceptId) {
      document.getElementById(id)?.classList.add('hidden');
    }
  });
  document.getElementById('btn-atlas')?.classList.toggle(
    'active-tool',
    exceptId === 'atlas-panel' && !document.getElementById('atlas-panel')?.classList.contains('hidden')
  );
}

function toggleDrawer(id) {
  const el = document.getElementById(id);
  if (!el) return;
  const willOpen = el.classList.contains('hidden');
  closeAllDrawers(willOpen ? id : null);
  el.classList.toggle('hidden', !willOpen);

  if (id === 'atlas-panel') {
    document.getElementById('btn-atlas')?.classList.toggle('active-tool', willOpen);
    if (willOpen) {
      setTimeout(() => document.getElementById('atlas-search')?.focus(), 60);
    }
  }
  if (id === 'offset-panel' && willOpen) {
    refreshLayerInspector();
  }
  if (id === 'saved-models-panel' && willOpen) {
    refreshSavedModelsUI();
  }
}

export function hideOverlayInfoCard() {
  document.getElementById('overlay-info-card')?.classList.add('hidden');
}

export function showOverlayInfoCard(kind, data) {
  const card = document.getElementById('overlay-info-card');
  if (!card || !data) return;

  hideInfoCard();

  const kicker = document.getElementById('overlay-card-kicker');
  const title = document.getElementById('overlay-card-title');
  const meta = document.getElementById('overlay-card-meta');
  const body = document.getElementById('overlay-card-body');
  const pearlWrap = document.getElementById('overlay-card-pearl-wrap');
  const pearlLabel = document.getElementById('overlay-card-pearl-label');
  const pearl = document.getElementById('overlay-card-pearl');

  if (kind === 'exam') {
    const groupLabels = { heart: 'ฟังเสียงหัวใจ', pulse: 'คลำชีพจรหลัก', tender: 'จุดกดเจ็บ / เคาะเจ็บ' };
    if (kicker) kicker.textContent = `Physical Exam • ${groupLabels[data.group] || 'ตรวจร่างกาย'}`;
    if (title) title.textContent = data.title;
    if (meta) meta.textContent = `ตำแหน่ง: ${data.site}`;
    if (body) body.textContent = `วิธีตรวจ: ${data.technique}`;
    if (pearlWrap && pearlLabel && pearl) {
      pearlWrap.classList.remove('hidden');
      pearlLabel.textContent = 'สิ่งที่ตรวจพบสำคัญ: ';
      pearl.textContent = data.finding;
    }
  } else if (kind === 'referred_pro') {
    if (kicker) kicker.textContent = `Referred Pain • ${data.spinalLevel}`;
    if (title) title.textContent = data.name;
    if (meta) {
      meta.textContent = `${data.primaryLabel} → ร้าวไป: ${data.referredLabels.join(' • ')}`;
    }
    if (body) body.textContent = data.mechanism;
    if (pearlWrap && pearlLabel && pearl) {
      pearlWrap.classList.remove('hidden');
      pearlLabel.textContent = 'Clinical Pearl: ';
      pearl.textContent = data.pearl;
    }
  } else if (kind === 'referred') {
    if (kicker) kicker.textContent = 'Referred Pain Map';
    if (title) title.textContent = data.name;
    if (meta) {
      meta.textContent = `ปวดหลัก: ${data.primary.label} → ร้าวไป: ${data.referred.map((r) => r.label).join(' • ')}`;
    }
    if (body) body.textContent = data.mechanism;
    if (pearlWrap && pearlLabel && pearl) {
      pearlWrap.classList.remove('hidden');
      pearlLabel.textContent = 'Clinical Pearl: ';
      pearl.textContent = data.pearl;
    }
  } else if (kind === 'dermatome') {
    if (kicker) kicker.textContent = `Dermatome Level ${data.level}`;
    if (title) title.textContent = data.title;
    if (meta) meta.textContent = `แนวอ้างอิง: ${data.landmark}`;
    if (body) body.textContent = data.clinical;
    if (pearlWrap) pearlWrap.classList.add('hidden');
  } else if (kind === 'clinical_landmark') {
    const gLabel = CLINICAL_LANDMARK_GROUPS[data.group]?.label || 'จุดคลินิก';
    if (kicker) kicker.textContent = `Clinical Landmark • ${gLabel}`;
    if (title) title.textContent = data.title;
    if (meta) meta.textContent = `ตำแหน่งกระดูกอ้างอิง: ${data.landmark}`;
    if (body) body.textContent = `วิธีคลำ/ตรวจ: ${data.technique}`;
    if (pearlWrap && pearlLabel && pearl) {
      pearlWrap.classList.remove('hidden');
      pearlLabel.textContent = 'ข้อควรระวังทางคลินิก: ';
      pearl.textContent = data.caution;
    }
  } else if (kind === 'abdomen_quadrant') {
    if (kicker) kicker.textContent = 'Abdominal 4 Quadrants';
    if (title) title.textContent = data.title;
    if (meta) meta.textContent = `ขอบเขต: ${data.site}`;
    if (body) body.textContent = data.body;
    if (pearlWrap && pearlLabel && pearl) {
      pearlWrap.classList.remove('hidden');
      pearlLabel.textContent = 'Clinical Pearl: ';
      pearl.textContent = data.pearl;
    }
  }

  const overlayPinBar = document.getElementById('overlay-pin-actions');
  const overlayPinReset = document.getElementById('btn-overlay-pin-reset');
  if (kind === 'clinical_landmark' && data.id) {
    state._activeOverlayLandmark = data;
    overlayPinBar?.classList.remove('hidden');
    overlayPinReset?.classList.toggle('hidden', !hasPinOverride(data.id));
  } else {
    state._activeOverlayLandmark = null;
    overlayPinBar?.classList.add('hidden');
  }

  card.classList.remove('hidden');
}

export function syncOverlayMenuUI() {
  const mode = state.overlayMode;
  const anyOverlayActive = mode !== 'none' || Boolean(state.showClinicalLandmarks) || hasAnyAnatomicalPlaneActive();
  document.getElementById('btn-overlays')?.classList.toggle('active-tool', anyOverlayActive);

  document.querySelectorAll('[data-overlay-mode]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.overlayMode === mode);
  });

  document.getElementById('heatmap-legend-bar')?.classList.toggle('hidden', mode !== 'heatmap');
  if (mode === 'heatmap') {
    const sumEl = document.getElementById('heatmap-summary-text');
    if (sumEl) {
      const { counts } = summarizeMasteryHeatmap(state.studyStats);
      const done = counts.mastered + counts.learning + counts.weak;
      const total = done + counts.unseen;
      sumEl.textContent = `ทำแล้ว ${done}/${total} • อ่อน ${counts.weak}`;
    }
  }
  document.getElementById('abdomen-style-bar')?.classList.toggle('hidden', mode !== 'abdomen9');
  document.getElementById('exam-filter-bar')?.classList.toggle('hidden', mode !== 'exam');
  document.getElementById('referred-organ-bar')?.classList.toggle('hidden', mode !== 'referred');
  document.getElementById('dermatome-filter-bar')?.classList.toggle('hidden', mode !== 'dermatomes_pro' && mode !== 'dermatomes');

  document.querySelectorAll('[data-abdomen-style]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.abdomenStyle === (state.abdomenMapStyle || '9regions'));
  });
  document.querySelectorAll('[data-exam-filter]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.examFilter === state.examFilter);
  });
  document.querySelectorAll('[data-referred-organ]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.referredOrgan === state.referredOrgan);
  });
  document.querySelectorAll('[data-dermatome]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.dermatome === state.dermatomeFilter);
  });

  const clInd = document.getElementById('clinical-landmarks-indicator');
  if (clInd) {
    clInd.textContent = state.showClinicalLandmarks ? 'เปิด' : 'ปิด';
    clInd.classList.toggle('is-on', Boolean(state.showClinicalLandmarks));
  }
  document.getElementById('clinical-landmarks-filter-bar')?.classList.toggle('hidden', !state.showClinicalLandmarks);
  document.querySelectorAll('[data-landmark-group]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.landmarkGroup === (state.clinicalLandmarkFilter || 'all'));
  });
}

export function refreshActiveOverlays() {
  if (state.overlayMode === 'landmarks') {
    state.landmarksDirty = true;
    cacheLandmarkDimensions();
    updateLandmarks2D();
  } else if (state.overlayMode === 'exam' || state.overlayMode === 'dermatomes') {
    buildClinicalOverlay();
  }
  if (
    state.overlayMode === 'abdomen9' ||
    state.overlayMode === 'dermatomes_pro' ||
    state.overlayMode === 'referred' ||
    state.overlayMode === 'heatmap' ||
    state.showClinicalLandmarks
  ) {
    rebuildFeatureOverlays();
  } else {
    clearFeatureOverlays();
  }
  if (hasAnyAnatomicalPlaneActive()) {
    rebuildAnatomicalPlanes();
  }
}

export function setOverlayMode(mode, { silent = false } = {}) {
  state.overlayMode = mode;
  state.showLandmarks = mode === 'landmarks';

  if (state.showLandmarks) {
    if (state.quizMode) setQuizActive(false);
    clearClinicalOverlays();
    document.getElementById('overlay-pins-layer')?.classList.add('hidden');
    document.getElementById('overlay-lines')?.classList.add('hidden');
    hideOverlayInfoCard();

    document.getElementById('landmarks-layer')?.classList.remove('hidden');
    document.getElementById('landmarks-lines')?.classList.remove('hidden');
    state.landmarksDirty = true;
    cacheLandmarkDimensions();
    updateLandmarks2D();
    if (!silent) showToast('แสดงจุดอ้างอิงพื้นฐาน 16 จุด (หมุนดูหน้า-หลังได้)');
  } else if (mode === 'exam' || mode === 'dermatomes') {
    if (state.quizMode) setQuizActive(false);
    document.getElementById('landmarks-layer')?.classList.add('hidden');
    document.getElementById('landmarks-lines')?.classList.add('hidden');
    hideOverlayInfoCard();
    buildClinicalOverlay();
    if (!silent) {
      if (mode === 'exam') showToast('เปิดแผนที่จุดตรวจร่างกาย 15 จุด (กดที่หมุดเพื่ออ่านวิธีตรวจ)');
      else showToast('เปิดแผนที่แนวประสาทไขสันหลังสำคัญ (Dermatomes)');
    }
  } else if (mode === 'abdomen9' || mode === 'dermatomes_pro' || mode === 'referred' || mode === 'heatmap') {
    if (state.quizMode) setQuizActive(false);
    document.getElementById('landmarks-layer')?.classList.add('hidden');
    document.getElementById('landmarks-lines')?.classList.add('hidden');
    clearClinicalOverlays();
    document.getElementById('overlay-pins-layer')?.classList.add('hidden');
    document.getElementById('overlay-lines')?.classList.add('hidden');
    if (mode === 'referred') {
      showOverlayInfoCard('referred_pro', getReferredPainPattern(state.referredOrgan));
    } else {
      hideOverlayInfoCard();
    }
    if (!silent) {
      if (mode === 'abdomen9') {
        showToast(state.abdomenMapStyle === '4quadrants'
          ? 'เปิดแผนที่แบ่งช่องท้อง 4 ส่วน (4 Quadrants)'
          : 'เปิดแผนที่แบ่งช่องท้อง 9 ส่วน (9 Abdominal Regions)');
      } else if (mode === 'dermatomes_pro') {
        showToast('เปิดแผนที่ Dermatomes ระดับสำคัญ (C4–L3 + C6–T1 แขน)');
      } else if (mode === 'referred') {
        showToast('เปิดแผนที่อาการปวดร้าว 6 ระบบ (แตะโซนเพื่อดูกลไกเส้นประสาท)');
      } else {
        showToast('เปิดแผนที่จุดอ่อน (Mastery Heatmap)');
      }
    }
  } else {
    document.getElementById('landmarks-layer')?.classList.add('hidden');
    document.getElementById('landmarks-lines')?.classList.add('hidden');
    clearClinicalOverlays();
    document.getElementById('overlay-pins-layer')?.classList.add('hidden');
    document.getElementById('overlay-lines')?.classList.add('hidden');
    hideOverlayInfoCard();
    if (!silent) showToast('กลับสู่โหมดแผนที่กายวิภาคพื้นฐานแล้ว');
  }

  if (
    mode === 'abdomen9' ||
    mode === 'dermatomes_pro' ||
    mode === 'referred' ||
    mode === 'heatmap' ||
    state.showClinicalLandmarks
  ) {
    rebuildFeatureOverlays();
  } else {
    clearFeatureOverlays();
  }

  syncOverlayMenuUI();
}

export function setGuidesVisible(visible) {
  state.showGuides = visible;
  if (guideGroup) guideGroup.visible = visible;
  const pill = document.getElementById('guide-pill-indicator');
  const legend = document.getElementById('guide-legend');
  if (pill) {
    pill.textContent = visible ? 'เปิด' : 'ปิด';
    pill.classList.toggle('is-on', visible);
  }
  legend?.classList.toggle('hidden', !visible);
  requestRender('guides-toggle');
}

export function updatePresetButtons() {
  const bAnime = document.getElementById('btn-preset-anime');
  const bReal = document.getElementById('btn-preset-real');
  bAnime?.classList.toggle('is-active', state.presetKey === 'anime');
  bReal?.classList.toggle('is-active', state.presetKey === 'realistic');
}

export function syncCalibrationSlidersUI() {
  const offsetSlider = document.getElementById('offset-slider');
  const offsetVal = document.getElementById('offset-val');
  const scaleSlider = document.getElementById('scale-slider');
  const scaleVal = document.getElementById('scale-val');
  if (offsetSlider) offsetSlider.value = String(state.yOffset);
  if (offsetVal) offsetVal.textContent = `${(state.yOffset * 100).toFixed(1)} cm`;
  if (scaleSlider) scaleSlider.value = String(state.torsoScale);
  if (scaleVal) scaleVal.textContent = `${state.torsoScale.toFixed(2)}×`;
  updatePresetButtons();
}

export async function refreshSavedModelsUI() {
  const panelList = document.getElementById('saved-models-list');
  const countEl = document.getElementById('saved-models-count');
  const usageEl = document.getElementById('storage-usage-text');
  if (!panelList || !countEl) return [];

  const [list, calibratedSet, allCalibs, storageEst, legacyPmx] = await Promise.all([
    getAllSavedModelsMeta(),
    getAllCalibratedModelNames(),
    getAllCalibrations(),
    getStorageEstimate(),
    getLegacyPmxCacheSummary(),
  ]);

  const verifiedSet = new Set();
  for (const c of allCalibs || []) {
    if (c && (c.wizardVerified || c.manualCalibMode === '7tap')) {
      verifiedSet.add(c.modelName);
    }
  }

  countEl.textContent = String(list.length);

  // Show "ล้างแคช PMX เก่า" only when old PMX offline bundles remain in IndexedDB
  const purgeBox = document.getElementById('pmx-cache-purge-box');
  const purgeSummary = document.getElementById('pmx-cache-summary');
  if (purgeBox) {
    const hasLegacy = legacyPmx.count > 0;
    purgeBox.classList.toggle('hidden', !hasLegacy);
    if (hasLegacy && purgeSummary) {
      const mbStr = legacyPmx.totalBytes > 0
        ? ` (~${(legacyPmx.totalBytes / (1024 * 1024)).toFixed(1)} MB)`
        : '';
      purgeSummary.textContent = `พบแคช PMX เก่าค้างอยู่ ${legacyPmx.count} รายการ${mbStr} — ลบคืนพื้นที่ได้โดยไม่กระทบไฟล์ .glb`;
    }
  }

  if (usageEl) {
    const modelMb = list.reduce((acc, item) => acc + (item.size || 0), 0) / (1024 * 1024);
    if (storageEst?.quotaBytes > 0) {
      const usedMb = storageEst.usedBytes / (1024 * 1024);
      const quotaMb = storageEst.quotaBytes / (1024 * 1024);
      const quotaStr = quotaMb >= 1024 ? `${(quotaMb / 1024).toFixed(1)} GB` : `${quotaMb.toFixed(0)} MB`;
      const pct = Math.min(100, Math.round((storageEst.usedBytes / storageEst.quotaBytes) * 100));
      usageEl.textContent = `โมเดล .glb ${modelMb.toFixed(1)} MB • แคช ${usedMb.toFixed(1)} MB / ${quotaStr} (${pct}%)`;
    } else {
      usageEl.textContent = `พื้นที่โมเดล .glb ในเครื่อง: ${modelMb.toFixed(1)} MB`;
    }
  }

  panelList.innerHTML = '';

  if (list.length === 0) {
    panelList.innerHTML = '<div class="empty-note">ยังไม่มีไฟล์ .glb ที่บันทึกไว้ในเครื่อง</div>';
    return list;
  }

  list.forEach((rec) => {
    const row = document.createElement('div');
    row.className = 'saved-model-row';
    const displayTitle = (rec.displayName || rec.name || '').replace(/\.(glb|gltf)$/i, '');
    const matchKey = rec.calibKey || rec.name;
    if (
      state.currentModelName === rec.name ||
      state.currentModelName === displayTitle ||
      (state.currentCalibKey && state.currentCalibKey === matchKey)
    ) {
      row.classList.add('is-current');
    }

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'saved-model-btn';
    const sizeMb = ((rec.size || 0) / (1024 * 1024)).toFixed(1);
    const isVerified = verifiedSet.has(matchKey) || verifiedSet.has(rec.name);
    const isCalibrated = calibratedSet.has(matchKey) || calibratedSet.has(rec.name);
    const calTag = isVerified ? ' • 7-Point Wizard' : (isCalibrated ? ' • Calibrated ✓' : '');

    const titleWrap = document.createElement('span');
    titleWrap.className = 'saved-model-title-row';
    const nameEl = document.createElement('span');
    nameEl.className = 'saved-model-name';
    nameEl.textContent = displayTitle;
    const fmtEl = document.createElement('span');
    fmtEl.className = 'saved-format-badge is-glb';
    fmtEl.textContent = 'GLB';
    titleWrap.append(nameEl, fmtEl);
    if (isVerified) {
      const verEl = document.createElement('span');
      verEl.className = 'saved-format-badge is-verified';
      verEl.textContent = 'Verified ✓';
      titleWrap.appendChild(verEl);
    }

    const metaEl = document.createElement('span');
    metaEl.className = 'saved-model-meta';
    metaEl.textContent = `${sizeMb} MB${calTag}`;

    btn.append(titleWrap, metaEl);

    btn.addEventListener('click', async () => {
      closeAllDrawers();
      if (isSketchModeActive()) setSketchMode(false, { notify: false });
      if (state.quizMode) setQuizActive(false);
      cancelLandmarkWizard(false);
      cancelPinRelocate(false);
      disableMatteClayMode({ rerender: false });
      await loadSavedRecord(rec, {
        showToast,
        onAfterFinalize: async () => {
          resetMatteClayOnModelChange();
          syncPrecisionFaceToAnchors();
          await Promise.all([
            restoreWizardExtrasForCurrentModel(),
            loadPinOverridesForCurrentModel(),
          ]);
          syncCalibrationSlidersUI();
          refreshLayerInspector();
          refreshSavedModelsUI();
          refreshActiveOverlays();
          resetAnatomicalPlanesOnModelChange();
        },
      });
    });

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'saved-model-del';
    del.textContent = '✕';
    del.title = 'ลบโมเดลนี้';
    del.addEventListener('click', async (e) => {
      e.stopPropagation();
      await deleteSavedModel(rec.name);
      await refreshSavedModelsUI();
      showToast(`ลบ ${displayTitle} ออกจากหน่วยความจำแล้ว`);
    });

    row.append(btn, del);
    panelList.appendChild(row);
  });

  return list;
}

function initBackgroundStudioUI() {
  const themeGrid = document.getElementById('bg-theme-grid');
  if (themeGrid) {
    themeGrid.innerHTML = '';
    Object.values(DARK_THEMES).forEach((t) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.theme = t.id;
      btn.className = 'bg-theme-btn';
      btn.innerHTML = `
        <span class="bg-swatch" style="background:${t.swatch}"></span>
        <span class="bg-theme-meta">
          <span class="bg-theme-name">${t.name}</span>
          <span class="bg-theme-desc">${t.desc}</span>
        </span>
      `;
      btn.addEventListener('click', () => {
        state.bgTheme = t.id;
        syncBackgroundStudioUI();
        applyBackgroundStudio();
      });
      themeGrid.appendChild(btn);
    });
  }

  const patGrid = document.getElementById('bg-pattern-grid');
  if (patGrid) {
    patGrid.innerHTML = '';
    Object.values(BG_PATTERNS).forEach((p) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.pattern = p.id;
      btn.className = 'seg-btn';
      btn.textContent = p.label;
      btn.addEventListener('click', () => {
        state.bgPattern = p.id;
        syncBackgroundStudioUI();
        applyBackgroundStudio({ persist: true, cssOnly: true });
      });
      patGrid.appendChild(btn);
    });
  }

  const patOpacity = document.getElementById('bg-pattern-opacity');
  patOpacity?.addEventListener('input', (e) => {
    state.bgPatternOpacity = parseInt(e.target.value, 10) / 100;
    document.getElementById('bg-pattern-opacity-val').textContent = `${e.target.value}%`;
    applyBackgroundStudio({ persist: false, cssOnly: true });
  });
  patOpacity?.addEventListener('change', () => {
    applyBackgroundStudio({ persist: true, cssOnly: true });
  });

  document.querySelectorAll('[data-floor-style]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.bgFloorStyle = btn.dataset.floorStyle;
      syncBackgroundStudioUI();
      applyBackgroundStudio();
    });
  });

  document.getElementById('btn-bg-sync-lights')?.addEventListener('click', () => {
    state.bgSyncLights = !state.bgSyncLights;
    syncBackgroundStudioUI();
    applyBackgroundStudio();
  });

  // Custom Wallpaper
  const bgImgInput = document.getElementById('bg-image-input');
  document.getElementById('btn-bg-upload')?.addEventListener('click', () => bgImgInput?.click());
  bgImgInput?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      await setCustomWallpaperFile(file);
      syncBackgroundStudioUI();
      showToast('ตั้งค่าภาพพื้นหลังโทนมืดแล้ว');
    } catch {
      showToast('บันทึกภาพพื้นหลังไม่สำเร็จ (ไฟล์อาจใหญ่เกินไป)');
    }
    e.target.value = '';
  });

  document.getElementById('btn-bg-clear-img')?.addEventListener('click', async () => {
    await removeCustomWallpaper();
    syncBackgroundStudioUI();
    showToast('ลบภาพพื้นหลังที่อัปโหลดแล้ว');
  });

  const dimSlider = document.getElementById('bg-dim-slider');
  dimSlider?.addEventListener('input', (e) => {
    state.bgCustomDim = parseInt(e.target.value, 10) / 100;
    document.getElementById('bg-dim-val').textContent = `${e.target.value}%`;
    applyBackgroundStudio({ persist: false, cssOnly: true });
  });
  dimSlider?.addEventListener('change', () => {
    applyBackgroundStudio({ persist: true, cssOnly: true });
  });

  const blurSlider = document.getElementById('bg-blur-slider');
  blurSlider?.addEventListener('input', (e) => {
    state.bgCustomBlur = parseInt(e.target.value, 10);
    document.getElementById('bg-blur-val').textContent = `${e.target.value}px`;
    applyBackgroundStudio({ persist: false, cssOnly: true });
  });
  blurSlider?.addEventListener('change', () => {
    applyBackgroundStudio({ persist: true, cssOnly: true });
  });

  document.querySelectorAll('[data-perf-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      applyPerformanceMode(btn.dataset.perfMode);
      syncBackgroundStudioUI();
      applyBackgroundStudio();
      showToast(`โหมดประสิทธิภาพ: ${btn.textContent}`);
    });
  });

  syncBackgroundStudioUI();
}

export function syncBackgroundStudioUI() {
  document.querySelectorAll('.bg-theme-btn').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.theme === state.bgTheme);
  });
  document.querySelectorAll('[data-pattern]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.pattern === state.bgPattern);
  });
  document.querySelectorAll('[data-floor-style]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.floorStyle === state.bgFloorStyle);
  });
  document.querySelectorAll('[data-perf-mode]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.perfMode === state.perfMode);
  });

  const patSlider = document.getElementById('bg-pattern-opacity');
  const patVal = document.getElementById('bg-pattern-opacity-val');
  if (patSlider && patVal) {
    const pct = Math.round(state.bgPatternOpacity * 100);
    patSlider.value = String(pct);
    patVal.textContent = `${pct}%`;
  }

  const syncInd = document.getElementById('bg-sync-indicator');
  if (syncInd) {
    syncInd.textContent = state.bgSyncLights ? 'เปิด' : 'ปิด';
    syncInd.classList.toggle('is-on', state.bgSyncLights);
  }

  const customBox = document.getElementById('bg-custom-controls');
  const customName = document.getElementById('bg-custom-name');
  if (customBox) customBox.classList.toggle('hidden', !state.bgCustomImageDataUrl);
  if (customName) customName.textContent = state.bgCustomImageName || 'Custom Image';

  const dimSlider = document.getElementById('bg-dim-slider');
  const dimVal = document.getElementById('bg-dim-val');
  if (dimSlider && dimVal) {
    const pct = Math.round(state.bgCustomDim * 100);
    dimSlider.value = String(pct);
    dimVal.textContent = `${pct}%`;
  }
  const blurSlider = document.getElementById('bg-blur-slider');
  const blurVal = document.getElementById('bg-blur-val');
  if (blurSlider && blurVal) {
    blurSlider.value = String(state.bgCustomBlur);
    blurVal.textContent = `${state.bgCustomBlur}px`;
  }
}

export function handleInspectionResult(result, depthBadge, hitPoint = null) {
  if (state.quizMode) {
    handleQuizAttempt(result, showToast, hitPoint);
    return;
  }
  hideOverlayInfoCard();
  showInfoCard(result.zone, result, depthBadge);
}

export function bindUI() {
  const fileInput = document.getElementById('glb-input');
  const openPicker = () => fileInput?.click();

  const onAfterFinalize = async () => {
    resetMatteClayOnModelChange();
    syncPrecisionFaceToAnchors();
    await Promise.all([
      restoreWizardExtrasForCurrentModel(),
      loadPinOverridesForCurrentModel(),
    ]);
    syncCalibrationSlidersUI();
    refreshLayerInspector();
    refreshSavedModelsUI();
    refreshActiveOverlays();
    resetAnatomicalPlanesOnModelChange();
  };

  document.getElementById('btn-upload')?.addEventListener('click', openPicker);
  document.getElementById('btn-welcome-upload')?.addEventListener('click', openPicker);
  document.getElementById('btn-saved-upload')?.addEventListener('click', () => {
    closeAllDrawers();
    openPicker();
  });

  const runDemo = () => {
    closeAllDrawers();
    if (isSketchModeActive()) setSketchMode(false, { notify: false });
    if (state.quizMode) setQuizActive(false);
    cancelLandmarkWizard(false);
    cancelPinRelocate(false);
    disableMatteClayMode({ rerender: false });
    loadDemoMannequin({ showToast, onAfterFinalize });
  };
  document.getElementById('btn-welcome-demo')?.addEventListener('click', runDemo);
  document.getElementById('btn-saved-demo')?.addEventListener('click', runDemo);

  fileInput?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (file) {
      const sizeMb = file.size / (1024 * 1024);
      if (sizeMb > 60) {
        const proceed = window.confirm(
          `ไฟล์ "${file.name}" มีขนาด ${sizeMb.toFixed(1)} MB (เกิน 60 MB)\nการเปิดไฟล์ขนาดใหญ่มากบนมือถือหรือ iPad อาจทำให้หน่วยความจำเต็มหรือแอปค้างได้\n\nต้องการโหลดไฟล์นี้ต่อหรือไม่?`
        );
        if (!proceed) {
          e.target.value = '';
          showToast('ยกเลิกการโหลดไฟล์ขนาดใหญ่แล้ว');
          return;
        }
      }
      closeAllDrawers();
      if (isSketchModeActive()) setSketchMode(false, { notify: false });
      if (state.quizMode) setQuizActive(false);
      cancelLandmarkWizard(false);
      cancelPinRelocate(false);
      disableMatteClayMode({ rerender: false });
      await loadCharacterFile(file, { showToast, onAfterFinalize });
    }
    e.target.value = '';
  });

  // Top Bar: Clothes-Only X-Ray Toggle (keeps Body Skin, Face/Eye/Mouth, and Hair opaque by default)
  document.getElementById('btn-xray-clothes')?.addEventListener('click', () => {
    if (state.allMeshes.length === 0) return;
    if (state.matteClayMode) {
      disableMatteClayMode({ rerender: false });
    }
    state.xrayClothes = !state.xrayClothes;
    applyClothesXray();
    if (state.xrayClothes) {
      showToast(state.xrayHair
        ? 'เปิดโหมดโปร่งชุด + โปร่งผมแล้ว (ผิวตัวและใบหน้าทึบปกติ)'
        : 'เปิดโหมดโปร่งชุดแล้ว (โปร่งเฉพาะชุด/เครื่องประดับ ผิวตัว ใบหน้า และผมทึบปกติ)');
    } else {
      showToast('ปิดโหมดโปร่งชุดแล้ว');
    }
  });

  // Top Bar: 3D Clinical Overlays Menu
  document.getElementById('btn-overlays')?.addEventListener('click', () => {
    toggleDrawer('overlay-menu-panel');
  });
  document.getElementById('btn-overlay-menu-close')?.addEventListener('click', () => {
    closeAllDrawers();
  });
  document.getElementById('btn-close-overlay-card')?.addEventListener('click', () => {
    hideOverlayInfoCard();
  });

  document.querySelectorAll('[data-overlay-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setOverlayMode(btn.dataset.overlayMode);
    });
  });

  document.querySelectorAll('[data-exam-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.examFilter = btn.dataset.examFilter;
      if (state.overlayMode !== 'exam') {
        setOverlayMode('exam');
      } else {
        syncOverlayMenuUI();
        buildClinicalOverlay();
      }
    });
  });

  document.querySelectorAll('[data-referred-organ]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.referredOrgan = btn.dataset.referredOrgan;
      if (state.overlayMode !== 'referred') {
        setOverlayMode('referred');
      } else {
        syncOverlayMenuUI();
        rebuildFeatureOverlays();
        showOverlayInfoCard('referred_pro', getReferredPainPattern(state.referredOrgan));
      }
    });
  });

  document.querySelectorAll('[data-abdomen-style]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.abdomenMapStyle = btn.dataset.abdomenStyle;
      if (state.overlayMode !== 'abdomen9') {
        setOverlayMode('abdomen9');
      } else {
        syncOverlayMenuUI();
        rebuildFeatureOverlays();
        showToast(state.abdomenMapStyle === '4quadrants'
          ? 'สลับเป็นแผนที่แบ่งช่องท้อง 4 ส่วน (4 Quadrants)'
          : 'สลับเป็นแผนที่แบ่งช่องท้อง 9 ส่วน (9 Regions)');
      }
    });
  });

  document.querySelectorAll('[data-dermatome]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.dermatomeFilter = btn.dataset.dermatome;
      if (state.overlayMode !== 'dermatomes_pro') {
        setOverlayMode('dermatomes_pro');
      } else {
        syncOverlayMenuUI();
        rebuildFeatureOverlays();
        if (state.dermatomeFilter !== 'all') {
          const hit = ENHANCED_DERMATOMES.find(
            (d) => d.level === state.dermatomeFilter || d.group === state.dermatomeFilter
          );
          if (hit) showOverlayInfoCard('dermatome', hit);
        }
      }
    });
  });

  document.getElementById('btn-toggle-clinical-landmarks')?.addEventListener('click', () => {
    state.showClinicalLandmarks = !state.showClinicalLandmarks;
    if (state.showClinicalLandmarks && state.quizMode) {
      setQuizActive(false);
    }
    syncOverlayMenuUI();
    rebuildFeatureOverlays();
    showToast(
      state.showClinicalLandmarks
        ? 'เปิดหมุดจุดคลินิก 11 จุด (หัวใจ • ชีพจร • ฉีดยา/กดเจ็บ)'
        : 'ปิดหมุดจุดคลินิกแล้ว'
    );
  });

  document.querySelectorAll('[data-landmark-group]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.clinicalLandmarkFilter = btn.dataset.landmarkGroup;
      if (!state.showClinicalLandmarks) {
        state.showClinicalLandmarks = true;
      }
      syncOverlayMenuUI();
      rebuildFeatureOverlays();
    });
  });

  // Top Bar: Atlas 55 Zones
  document.getElementById('btn-atlas')?.addEventListener('click', () => {
    toggleDrawer('atlas-panel');
  });
  document.getElementById('btn-atlas-close')?.addEventListener('click', () => closeAllDrawers());

  // Top Bar: Quiz Mode
  document.getElementById('btn-quiz')?.addEventListener('click', () => {
    if (isSketchModeActive()) setSketchMode(false, { notify: false });
    if (state.manualCalibStep > 0) cancelManualCalibration(null);
    cancelLandmarkWizard(false);
    cancelPinRelocate(false);
    closeAllDrawers();
    const next = !state.quizMode;
    if (next) {
      if (state.showClinicalLandmarks) {
        state.showClinicalLandmarks = false;
        clearFeatureOverlays();
      }
      if (state.overlayMode !== 'none') {
        setOverlayMode('none', { silent: true });
      } else {
        syncOverlayMenuUI();
      }
    }
    setQuizActive(next);
  });

  document.getElementById('btn-close-card')?.addEventListener('click', () => {
    hideInfoCard();
  });

  // Quick Camera Strip
  document.querySelectorAll('[data-cam-view]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!getActiveModelGroup()) return;
      setCameraPreset(btn.dataset.camView);
    });
  });

  // Saved Models Drawer (Offline Cache)
  document.getElementById('btn-saved-models')?.addEventListener('click', () => {
    toggleDrawer('saved-models-panel');
  });

  // Safe 1-Click Purge for Legacy PMX Offline Bundles (never deletes .glb models or calibrations)
  document.getElementById('btn-purge-pmx-cache')?.addEventListener('click', async () => {
    const summary = await getLegacyPmxCacheSummary();
    if (!summary.hasLegacy) {
      await refreshSavedModelsUI();
      showToast('ไม่พบแคช PMX เก่าค้างอยู่ในเครื่อง');
      return;
    }
    const mb = (summary.totalBytes / (1024 * 1024)).toFixed(1);
    const ok = window.confirm(
      `พบแคชโมเดล PMX เก่า ${summary.count} รายการ (ประมาณ ${mb} MB)\nการล้างจะลบเฉพาะข้อมูล PMX เก่าเท่านั้น — ไฟล์ .glb และค่า Calibration เดิมจะยังคงอยู่ครบ 100%\n\nต้องการล้างพื้นที่เลยหรือไม่?`
    );
    if (!ok) return;

    const btn = document.getElementById('btn-purge-pmx-cache');
    if (btn) btn.disabled = true;
    try {
      const result = await clearLegacyPmxCache();
      await refreshSavedModelsUI();
      const freedMb = (result.freedBytes / (1024 * 1024)).toFixed(1);
      showToast(`ล้างแคช PMX เก่าแล้ว ${result.removedCount} รายการ (~${freedMb} MB) • ไฟล์ .glb และ Calibration อยู่ครบ`);
    } catch (err) {
      console.error('Purge legacy PMX cache error:', err);
      showToast('ไม่สามารถล้างแคช PMX เก่าได้ในขณะนี้');
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  // Background Studio Drawer
  document.getElementById('btn-bg-toggle')?.addEventListener('click', () => {
    toggleDrawer('bg-panel');
  });
  document.getElementById('btn-bg-close')?.addEventListener('click', () => closeAllDrawers());

  // Calibration & Layers Drawer
  document.getElementById('btn-offset-toggle')?.addEventListener('click', () => {
    toggleDrawer('offset-panel');
  });

  // Tabs inside Calibration Drawer
  document.querySelectorAll('[data-calib-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetTab = btn.dataset.calibTab;
      document.querySelectorAll('[data-calib-tab]').forEach((b) => {
        b.classList.toggle('is-active', b.dataset.calibTab === targetTab);
      });
      document.getElementById('tab-calib-body')?.classList.toggle('hidden', targetTab !== 'calib');
      document.getElementById('tab-layers-body')?.classList.toggle('hidden', targetTab !== 'layers');
      if (targetTab === 'layers') refreshLayerInspector();
    });
  });

  const beforeCalibStart = () => {
    closeAllDrawers();
    hideInfoCard();
    hideOverlayInfoCard();
    if (isSketchModeActive()) setSketchMode(false, { notify: false });
    cancelLandmarkWizard(false);
    cancelPinRelocate(false);
    if (state.manualCalibStep > 0) cancelManualCalibration(null);
    if (state.quizMode) setQuizActive(false);
  };

  document.getElementById('btn-two-tap')?.addEventListener('click', () => {
    if (!startManualCalibration('2tap', beforeCalibStart)) {
      showToast('กรุณาโหลดโมเดลก่อนตั้งจุด');
    }
  });
  document.getElementById('btn-four-tap')?.addEventListener('click', () => {
    if (!startManualCalibration('4tap', beforeCalibStart)) {
      showToast('กรุณาโหลดโมเดลก่อนตั้งจุด');
    }
  });
  document.getElementById('btn-calib-cancel')?.addEventListener('click', () => {
    cancelManualCalibration(showToast);
  });

  document.getElementById('btn-preset-anime')?.addEventListener('click', () => {
    state.presetKey = 'anime';
    state.hasManualCalib = false;
    state.wizardVerified = false;
    updatePresetButtons();
    computeBaseAnchors();
    persistCurrentCalibration();
    refreshActiveOverlays();
    showToast('สลับเป็นสัดส่วน Anime / เกม');
  });

  document.getElementById('btn-preset-real')?.addEventListener('click', () => {
    state.presetKey = 'realistic';
    state.hasManualCalib = false;
    state.wizardVerified = false;
    updatePresetButtons();
    computeBaseAnchors();
    persistCurrentCalibration();
    refreshActiveOverlays();
    showToast('สลับเป็นสัดส่วนมนุษย์จริง');
  });

  document.getElementById('btn-toggle-guides')?.addEventListener('click', () => {
    setGuidesVisible(!state.showGuides);
  });

  document.getElementById('offset-slider')?.addEventListener('input', (e) => {
    state.yOffset = parseFloat(e.target.value);
    document.getElementById('offset-val').textContent = `${(state.yOffset * 100).toFixed(1)} cm`;
    applyOffsetsAndRebuild();
    refreshActiveOverlays();
  });
  document.getElementById('offset-slider')?.addEventListener('change', () => {
    persistCurrentCalibration();
  });

  document.getElementById('scale-slider')?.addEventListener('input', (e) => {
    state.torsoScale = parseFloat(e.target.value);
    document.getElementById('scale-val').textContent = `${state.torsoScale.toFixed(2)}×`;
    applyOffsetsAndRebuild();
    refreshActiveOverlays();
  });
  document.getElementById('scale-slider')?.addEventListener('change', () => {
    persistCurrentCalibration();
  });

  document.getElementById('btn-offset-reset')?.addEventListener('click', () => {
    state.hasManualCalib = false;
    state.wizardVerified = false;
    state.manualCalibMode = 'none';
    state.manualPoints = {
      neckY: null,
      xiphoidY: null,
      umbilicusY: null,
      pubisY: null,
      nasionY: null,
      acromionX: null,
      patellaY: null,
    };
    state.yOffset = 0;
    state.torsoScale = 1.0;
    syncCalibrationSlidersUI();
    computeBaseAnchors();
    syncPrecisionFaceToAnchors();
    persistCurrentCalibration();
    refreshActiveOverlays();
    refreshSavedModelsUI();
    showToast('รีเซ็ตเป็นค่าอัตโนมัติแล้ว');
  });

  // Initialize sub-panels & callbacks
  initInfoCard({
    showToast,
    onNotesChanged: () => {
      renderAtlasList({ onClosePanels: () => closeAllDrawers(), showToast });
    },
    onBeforePinRelocate: () => {
      closeAllDrawers();
      cancelLandmarkWizard(false);
      if (state.manualCalibStep > 0) cancelManualCalibration(null);
      if (state.quizMode) setQuizActive(false);
    },
  });

  document.getElementById('btn-overlay-pin-move')?.addEventListener('click', () => {
    const lm = state._activeOverlayLandmark;
    if (!lm?.id) return;
    startPinRelocate(lm.id, lm.label || lm.title, {
      kind: 'clinical_landmark',
      onBeforeStart: () => {
        closeAllDrawers();
        hideOverlayInfoCard();
        cancelLandmarkWizard(false);
        if (state.manualCalibStep > 0) cancelManualCalibration(null);
        if (state.quizMode) setQuizActive(false);
      },
    });
  });

  document.getElementById('btn-overlay-pin-reset')?.addEventListener('click', async () => {
    const lm = state._activeOverlayLandmark;
    if (!lm?.id) return;
    await resetZonePinOverride(lm.id);
    document.getElementById('btn-overlay-pin-reset')?.classList.add('hidden');
  });

  initPinOverridesUI({
    showToast,
    onPinUpdated: ({ targetId, kind, worldPoint, worldNormal }) => {
      placeSurfaceMarker(worldPoint, worldNormal);
      if (kind === 'clinical_landmark') {
        rebuildFeatureOverlays();
        if (state._activeOverlayLandmark?.id === targetId) {
          showOverlayInfoCard('clinical_landmark', state._activeOverlayLandmark);
        }
      } else {
        const resolved = resolveSmartZone3DPoint(targetId) || resolveZone3DPoint(targetId);
        showInfoCard(
          targetId,
          {
            zone: targetId,
            orientText: resolved?.orientText || 'ด้านหน้า',
            sideLabel: resolved?.sideLabel || 'แนวกึ่งกลาง',
          },
          'ปรับหมุดเฉพาะตัว ✓'
        );
        if (state.overlayMode === 'heatmap' || state.showClinicalLandmarks) {
          rebuildFeatureOverlays();
        }
      }
    },
    onPinReset: (targetId) => {
      const resolved = resolveSmartZone3DPoint(targetId) || resolveZone3DPoint(targetId);
      if (resolved) {
        placeSurfaceMarker(resolved.point, resolved.normal);
        smoothCameraTo(resolved.cameraPos, resolved.cameraTarget, 420);
      }
      if (state.showClinicalLandmarks || state.overlayMode === 'heatmap') {
        rebuildFeatureOverlays();
      }
    },
  });
  setOverlaySelectHandler((kind, data) => showOverlayInfoCard(kind, data));
  setFeatureOverlaySelectHandler((kind, data) => {
    if (kind === 'abdomen_zone' && data?.zoneId) {
      hideOverlayInfoCard();
      showInfoCard(
        data.zoneId,
        { zone: data.zoneId, orientText: 'ด้านหน้า', sideLabel: 'ช่องท้อง 9 ส่วน' },
        'แผนที่ช่องท้อง 9 ส่วน'
      );
      return;
    }
    showOverlayInfoCard(kind, data);
  });
  setBookmarkChangedHandler(() => {
    renderAtlasList({ onClosePanels: () => closeAllDrawers(), showToast });
  });
  registerHeatmapLayerBuilder(
    createMasteryHeatmapBuilder({
      getStudyStats: () => state.studyStats,
      resolveZone3DPoint: (id) => resolveSmartZone3DPoint(id) || resolveZone3DPoint(id),
      placeSurfaceMarker,
      smoothCameraTo,
      showInfoCard,
      showToast,
    })
  );
  setQuizStatsUpdatedHandler(() => {
    renderAtlasList({ onClosePanels: () => closeAllDrawers(), showToast });
    if (state.overlayMode === 'heatmap') {
      syncOverlayMenuUI();
      rebuildFeatureOverlays();
    }
  });
  initQuizUI({ showToast });
  initAtlasPanel({ onClosePanels: () => closeAllDrawers(), showToast });
  initLayerInspector({ showToast });
  initMatteClayUI({ showToast });
  initAnatomicalPlanesUI({ showToast });
  initLandmarkWizardUI({
    showToast,
    onBeforeStart: beforeCalibStart,
    setGuidesVisible,
    syncCalibrationSlidersUI,
    refreshActiveOverlays,
    refreshSavedModelsUI,
  });
  initBackgroundStudioUI();
  syncOverlayMenuUI();

  initProfileSync({
    showToast,
    onProfileImported: async ({ merged, imported }) => {
      const p = merged.preferences || {};
      if (p.bgTheme) state.bgTheme = p.bgTheme;
      if (p.bgPattern) state.bgPattern = p.bgPattern;
      if (typeof p.bgPatternOpacity === 'number') state.bgPatternOpacity = p.bgPatternOpacity;
      if (p.bgFloorStyle) state.bgFloorStyle = p.bgFloorStyle;
      if (typeof p.bgSyncLights === 'boolean') state.bgSyncLights = p.bgSyncLights;
      if (typeof p.bgCustomDim === 'number') state.bgCustomDim = p.bgCustomDim;
      if (typeof p.bgCustomBlur === 'number') state.bgCustomBlur = p.bgCustomBlur;
      if (p.perfMode) state.perfMode = p.perfMode;
      if (typeof p.quizBestStreak === 'number') state.quizBestStreak = p.quizBestStreak;
      if (typeof p.clothesOpacity === 'number') {
        state.clothesOpacity = p.clothesOpacity;
        const opSlider = document.getElementById('clothes-opacity-slider');
        const opVal = document.getElementById('clothes-opacity-val');
        const pct = Math.round(p.clothesOpacity * 100);
        if (opSlider) opSlider.value = String(pct);
        if (opVal) opVal.textContent = `${pct}%`;
      }
      if (typeof p.xrayHair === 'boolean') state.xrayHair = p.xrayHair;

      applyPerformanceMode(state.perfMode);
      applyBackgroundStudio({ persist: false });
      syncBackgroundStudioUI();

      reloadZoneNotesFromStorage();
      await loadPinOverridesForCurrentModel();
      const openZone = getCurrentCardZoneId();
      if (openZone) {
        syncZoneNoteUI(openZone);
        syncPinOverrideCardUI(openZone);
      }

      // Re-apply calibration & layer overrides immediately if active model matches an imported profile
      const activeKey = state.currentCalibKey || state.currentModelName;
      if (activeKey && !state.currentModelIsDemo && getActiveModelGroup()) {
        const importedCalib = imported.calibrations?.[activeKey] || imported.calibrations?.[state.currentModelName];
        if (importedCalib) {
          state.presetKey = importedCalib.presetKey || state.presetKey;
          state.yOffset = importedCalib.yOffset ?? 0;
          state.torsoScale = importedCalib.torsoScale ?? 1.0;
          state.hasManualCalib = Boolean(importedCalib.hasManualCalib);
          state.manualCalibMode = importedCalib.manualCalibMode || 'none';
          state.wizardVerified = Boolean(importedCalib.wizardVerified || importedCalib.manualCalibMode === '7tap');
          state.manualPoints = { ...importedCalib.manualPoints };
          computeBaseAnchors();
          await restoreWizardExtrasForCurrentModel();
          syncCalibrationSlidersUI();
          refreshActiveOverlays();
        }

        const mergedLayerRec = merged.layerOverrides?.[activeKey] || merged.layerOverrides?.[state.currentModelName];
        if (mergedLayerRec?.overrides) {
          const ovMap = mergedLayerRec.overrides;
          const validRoles = new Set(['outer', 'hair', 'inner', 'hidden']);
          if (state.hasMultiMaterialSlots && state.materialSlotList.length > 1) {
            for (const slot of state.materialSlotList) {
              const v = slot.layerKey ? ovMap[slot.layerKey] : null;
              if (validRoles.has(v)) state.materialOverrides.set(slot.material, v);
            }
          } else {
            for (const mesh of state.allMeshes) {
              const k = state.meshLayerKey.get(mesh.uuid);
              const v = k ? ovMap[k] : null;
              if (validRoles.has(v)) state.meshOverrides.set(mesh.uuid, v);
            }
          }
          recomputeMeshBuckets();
          refreshLayerInspector();
        } else {
          applyClothesXray();
        }
      }

      if (state.overlayMode === 'heatmap') {
        syncOverlayMenuUI();
        rebuildFeatureOverlays();
      }
      syncDueTodayBadgeUI(state.studyStats);
      renderAtlasList({ onClosePanels: () => closeAllDrawers(), showToast });
      await refreshSavedModelsUI();
    },
  });

  // iPad Hardware Keyboard & Desktop Shortcuts (ignored while typing in inputs/textareas)
  initKeyboardShortcuts({
    onCameraPreset: (view) => {
      if (!getActiveModelGroup()) return;
      setCameraPreset(view);
    },
    onToggleXray: () => {
      document.getElementById('btn-xray-clothes')?.click();
    },
    onToggleMatteClay: () => {
      document.getElementById('btn-toggle-matte-clay')?.click();
    },
    onToggleSketch: () => {
      toggleSketchMode({ notify: true });
    },
    onEscape: () => {
      if (isSketchModeActive()) {
        setSketchMode(false, { notify: true });
        return;
      }
      cancelPinRelocate(false);
      cancelLandmarkWizard(false);
      if (state.manualCalibStep > 0) cancelManualCalibration(null);
      if (state.quizMode) setQuizActive(false);
      closeAllDrawers();
      hideInfoCard();
      hideOverlayInfoCard();
    },
  });
}
