import { state } from '../state.js';
import { DARK_THEMES, BG_PATTERNS } from '../data/themes.js';
import {
  getAllSavedModels,
  deleteSavedModel,
  getAllCalibratedModelNames,
} from '../storage/modelStore.js';
import {
  guideGroup,
  getActiveModelGroup,
  setCameraPreset,
  applyPerformanceMode,
} from '../engine/sceneManager.js';
import {
  applyClothesXray,
  loadCharacterGLB,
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
import { showInfoCard, hideInfoCard } from './infoCard.js';
import { initQuizUI, handleQuizAttempt, setQuizActive } from './quizController.js';
import { initAtlasPanel } from './atlasPanel.js';
import { initLayerInspector, refreshLayerInspector } from './layerInspector.js';

const DRAWER_IDS = ['saved-models-panel', 'offset-panel', 'bg-panel', 'atlas-panel'];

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
  if (!panelList || !countEl) return [];

  const [list, calibratedSet] = await Promise.all([
    getAllSavedModels(),
    getAllCalibratedModelNames(),
  ]);

  countEl.textContent = String(list.length);
  panelList.innerHTML = '';

  if (list.length === 0) {
    panelList.innerHTML = '<div class="empty-note">ยังไม่มีโมเดลที่บันทึกไว้ในเครื่อง</div>';
    return list;
  }

  list.forEach((rec) => {
    const row = document.createElement('div');
    row.className = 'saved-model-row';
    if (state.currentModelName === rec.name) {
      row.classList.add('is-current');
    }

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'saved-model-btn';
    const cleanName = rec.name.replace(/\.(glb|gltf)$/i, '');
    const sizeMb = ((rec.size || rec.data?.byteLength || 0) / (1024 * 1024)).toFixed(1);
    const calTag = calibratedSet.has(rec.name) ? ' • Calibrated ✓' : '';
    btn.innerHTML = `<span class="saved-model-name">${cleanName}</span><span class="saved-model-meta">${sizeMb} MB${calTag}</span>`;

    btn.addEventListener('click', async () => {
      closeAllDrawers();
      await loadSavedRecord(rec, {
        showToast,
        onAfterFinalize: () => {
          syncCalibrationSlidersUI();
          refreshLayerInspector();
          refreshSavedModelsUI();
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
      showToast(`ลบ ${cleanName} ออกจากหน่วยความจำแล้ว`);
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
        applyBackgroundStudio();
      });
      patGrid.appendChild(btn);
    });
  }

  const patOpacity = document.getElementById('bg-pattern-opacity');
  patOpacity?.addEventListener('input', (e) => {
    state.bgPatternOpacity = parseInt(e.target.value, 10) / 100;
    document.getElementById('bg-pattern-opacity-val').textContent = `${e.target.value}%`;
    applyBackgroundStudio();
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

  document.getElementById('bg-dim-slider')?.addEventListener('input', (e) => {
    state.bgCustomDim = parseInt(e.target.value, 10) / 100;
    document.getElementById('bg-dim-val').textContent = `${e.target.value}%`;
    applyBackgroundStudio();
  });

  document.getElementById('bg-blur-slider')?.addEventListener('input', (e) => {
    state.bgCustomBlur = parseInt(e.target.value, 10);
    document.getElementById('bg-blur-val').textContent = `${e.target.value}px`;
    applyBackgroundStudio();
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

export function handleInspectionResult(result, depthBadge) {
  if (state.quizMode) {
    handleQuizAttempt(result, showToast);
    return;
  }
  showInfoCard(result.zone, result, depthBadge);
}

export function bindUI() {
  const fileInput = document.getElementById('glb-input');
  const openPicker = () => fileInput?.click();

  const onAfterFinalize = () => {
    syncCalibrationSlidersUI();
    refreshLayerInspector();
    refreshSavedModelsUI();
  };

  document.getElementById('btn-upload')?.addEventListener('click', openPicker);
  document.getElementById('btn-welcome-upload')?.addEventListener('click', openPicker);
  document.getElementById('btn-saved-upload')?.addEventListener('click', () => {
    closeAllDrawers();
    openPicker();
  });

  const runDemo = () => {
    closeAllDrawers();
    loadDemoMannequin({ showToast, onAfterFinalize });
  };
  document.getElementById('btn-welcome-demo')?.addEventListener('click', runDemo);
  document.getElementById('btn-saved-demo')?.addEventListener('click', runDemo);

  fileInput?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (file) {
      closeAllDrawers();
      await loadCharacterGLB(file, { showToast, onAfterFinalize });
    }
    e.target.value = '';
  });

  // Top Bar: X-Ray Clothes
  document.getElementById('btn-xray-clothes')?.addEventListener('click', () => {
    if (state.outerMeshes.length === 0) {
      showToast('โมเดลนี้ไม่พบเลเยอร์ชุดแยก — ตั้งค่าเองได้ใน "ปรับระดับ > เลเยอร์ชุด"');
      return;
    }
    state.xrayClothes = !state.xrayClothes;
    applyClothesXray();
    showToast(state.xrayClothes ? 'เปิดโหมดโปร่งชุดแล้ว (จิ้มทะลุถึงผิวตัวได้)' : 'ปิดโหมดโปร่งชุดแล้ว');
  });

  // Top Bar: Floating Landmarks
  document.getElementById('btn-landmarks')?.addEventListener('click', () => {
    state.showLandmarks = !state.showLandmarks;
    state.landmarksDirty = true;
    document.getElementById('btn-landmarks')?.classList.toggle('active-tool', state.showLandmarks);
    document.getElementById('landmarks-layer')?.classList.toggle('hidden', !state.showLandmarks);
    document.getElementById('landmarks-lines')?.classList.toggle('hidden', !state.showLandmarks);
    if (state.showLandmarks) {
      cacheLandmarkDimensions();
      updateLandmarks2D();
      showToast('แสดงจุดอ้างอิง 16 จุด (หมุนดูหน้า-หลังได้)');
    }
  });

  // Top Bar: Atlas 55 Zones
  document.getElementById('btn-atlas')?.addEventListener('click', () => {
    toggleDrawer('atlas-panel');
  });
  document.getElementById('btn-atlas-close')?.addEventListener('click', () => closeAllDrawers());

  // Top Bar: Quiz Mode
  document.getElementById('btn-quiz')?.addEventListener('click', () => {
    if (state.manualCalibStep > 0) cancelManualCalibration(null);
    closeAllDrawers();
    const next = !state.quizMode;
    if (next && state.showLandmarks) {
      state.showLandmarks = false;
      document.getElementById('btn-landmarks')?.classList.remove('active-tool');
      document.getElementById('landmarks-layer')?.classList.add('hidden');
      document.getElementById('landmarks-lines')?.classList.add('hidden');
    }
    setQuizActive(next);
  });

  document.getElementById('btn-close-card')?.addEventListener('click', hideInfoCard);

  // Quick Camera Strip
  document.querySelectorAll('[data-cam-view]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!getActiveModelGroup()) return;
      setCameraPreset(btn.dataset.camView);
    });
  });

  // Saved Models Drawer
  document.getElementById('btn-saved-models')?.addEventListener('click', () => {
    toggleDrawer('saved-models-panel');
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
    updatePresetButtons();
    computeBaseAnchors();
    persistCurrentCalibration();
    showToast('สลับเป็นสัดส่วน Anime / เกม');
  });

  document.getElementById('btn-preset-real')?.addEventListener('click', () => {
    state.presetKey = 'realistic';
    state.hasManualCalib = false;
    updatePresetButtons();
    computeBaseAnchors();
    persistCurrentCalibration();
    showToast('สลับเป็นสัดส่วนมนุษย์จริง');
  });

  document.getElementById('btn-toggle-guides')?.addEventListener('click', () => {
    setGuidesVisible(!state.showGuides);
  });

  document.getElementById('offset-slider')?.addEventListener('input', (e) => {
    state.yOffset = parseFloat(e.target.value);
    document.getElementById('offset-val').textContent = `${(state.yOffset * 100).toFixed(1)} cm`;
    applyOffsetsAndRebuild();
  });
  document.getElementById('offset-slider')?.addEventListener('change', () => {
    persistCurrentCalibration();
  });

  document.getElementById('scale-slider')?.addEventListener('input', (e) => {
    state.torsoScale = parseFloat(e.target.value);
    document.getElementById('scale-val').textContent = `${state.torsoScale.toFixed(2)}×`;
    applyOffsetsAndRebuild();
  });
  document.getElementById('scale-slider')?.addEventListener('change', () => {
    persistCurrentCalibration();
  });

  document.getElementById('btn-offset-reset')?.addEventListener('click', () => {
    state.hasManualCalib = false;
    state.manualCalibMode = 'none';
    state.manualPoints = { neckY: null, xiphoidY: null, umbilicusY: null, pubisY: null };
    state.yOffset = 0;
    state.torsoScale = 1.0;
    syncCalibrationSlidersUI();
    computeBaseAnchors();
    persistCurrentCalibration();
    showToast('รีเซ็ตเป็นค่าอัตโนมัติแล้ว');
  });

  // Initialize sub-panels
  initQuizUI({ showToast });
  initAtlasPanel({ onClosePanels: () => closeAllDrawers(), showToast });
  initLayerInspector({ showToast });
  initBackgroundStudioUI();
}
