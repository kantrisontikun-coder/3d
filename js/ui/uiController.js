import { state } from '../state.js';
import { DARK_THEMES, BG_PATTERNS } from '../data/themes.js';
import { KEY_DERMATOMES } from '../data/clinicalOverlays.js';
import {
  getAllSavedModelsMeta,
  getStorageEstimate,
  deleteSavedModel,
  getAllCalibratedModelNames,
} from '../storage/modelStore.js';
import {
  guideGroup,
  getActiveModelGroup,
  setCameraPreset,
  applyPerformanceMode,
  requestRender,
} from '../engine/sceneManager.js';
import {
  highlightOrgansForZone,
  highlightOrganById,
  clearOrganHighlights,
} from '../engine/internalOrgans.js';
import {
  applyClothesXray,
  loadCharacterFile,
  loadSavedRecord,
  loadDemoMannequin,
} from '../engine/modelLoader.js';
import {
  exportCurrentModelToGLB,
  isCurrentModelPMX,
} from '../engine/glbExporter.js';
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
import { initOnlineCatalogUI, loadActiveTabCatalog, refreshOnlineCatalogBadges } from './onlineCatalogUI.js';

const DRAWER_IDS = ['saved-models-panel', 'online-catalog-panel', 'offset-panel', 'bg-panel', 'atlas-panel', 'overlay-menu-panel'];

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
  document.getElementById('btn-online-catalog')?.classList.toggle(
    'active-tool',
    exceptId === 'online-catalog-panel' && !document.getElementById('online-catalog-panel')?.classList.contains('hidden')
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
  if (id === 'online-catalog-panel') {
    document.getElementById('btn-online-catalog')?.classList.toggle('active-tool', willOpen);
    if (willOpen) {
      loadActiveTabCatalog({ forceRefresh: false });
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
  }

  card.classList.remove('hidden');
}

export function syncOverlayMenuUI() {
  const mode = state.overlayMode;
  document.getElementById('btn-overlays')?.classList.toggle('active-tool', mode !== 'none');

  document.querySelectorAll('[data-overlay-mode]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.overlayMode === mode);
  });

  document.getElementById('exam-filter-bar')?.classList.toggle('hidden', mode !== 'exam');
  document.getElementById('referred-organ-bar')?.classList.toggle('hidden', mode !== 'referred');
  document.getElementById('dermatome-filter-bar')?.classList.toggle('hidden', mode !== 'dermatomes');

  document.querySelectorAll('[data-exam-filter]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.examFilter === state.examFilter);
  });
  document.querySelectorAll('[data-referred-organ]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.referredOrgan === state.referredOrgan);
  });
  document.querySelectorAll('[data-dermatome]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.dermatome === state.dermatomeFilter);
  });
}

export function refreshActiveOverlays() {
  if (state.overlayMode === 'landmarks') {
    state.landmarksDirty = true;
    cacheLandmarkDimensions();
    updateLandmarks2D();
  } else if (state.overlayMode === 'exam' || state.overlayMode === 'referred' || state.overlayMode === 'dermatomes') {
    buildClinicalOverlay();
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
  } else if (mode === 'exam' || mode === 'referred' || mode === 'dermatomes') {
    if (state.quizMode) setQuizActive(false);
    document.getElementById('landmarks-layer')?.classList.add('hidden');
    document.getElementById('landmarks-lines')?.classList.add('hidden');

    if (mode !== 'referred') {
      hideOverlayInfoCard();
    }
    buildClinicalOverlay();
    if (!silent) {
      if (mode === 'exam') showToast('เปิดแผนที่จุดตรวจร่างกาย 15 จุด (กดที่หมุดเพื่ออ่านวิธีตรวจ)');
      else if (mode === 'referred') showToast('เปิดแผนที่อาการปวดร้าวจากอวัยวะภายใน (Referred Pain)');
      else showToast('เปิดแผนที่แนวประสาทไขสันหลังสำคัญ (Dermatomes)');
    }
  } else {
    document.getElementById('landmarks-layer')?.classList.add('hidden');
    document.getElementById('landmarks-lines')?.classList.add('hidden');
    clearClinicalOverlays();
    document.getElementById('overlay-pins-layer')?.classList.add('hidden');
    document.getElementById('overlay-lines')?.classList.add('hidden');
    hideOverlayInfoCard();
    if (!silent) showToast('ปิดแผนที่ 3D Overlay แล้ว');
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

export function syncExportGlbButton() {
  const box = document.getElementById('export-glb-box');
  if (!box) return;
  const show = isCurrentModelPMX();
  box.classList.toggle('hidden', !show);
  const targetSize = String(state.exportMaxTextureSize === 2048 ? 2048 : 1024);
  box.querySelectorAll('[data-export-size]').forEach((b) => {
    b.classList.toggle('is-active', b.dataset.exportSize === targetSize);
  });
}

export async function refreshSavedModelsUI() {
  syncExportGlbButton();
  const panelList = document.getElementById('saved-models-list');
  const countEl = document.getElementById('saved-models-count');
  const usageEl = document.getElementById('storage-usage-text');
  if (!panelList || !countEl) return [];

  const [list, calibratedSet, storageEst] = await Promise.all([
    getAllSavedModelsMeta(),
    getAllCalibratedModelNames(),
    getStorageEstimate(),
  ]);

  countEl.textContent = String(list.length);

  if (usageEl) {
    const modelMb = list.reduce((acc, item) => acc + (item.size || 0), 0) / (1024 * 1024);
    if (storageEst?.quotaBytes > 0) {
      const usedMb = storageEst.usedBytes / (1024 * 1024);
      const quotaMb = storageEst.quotaBytes / (1024 * 1024);
      const quotaStr = quotaMb >= 1024 ? `${(quotaMb / 1024).toFixed(1)} GB` : `${quotaMb.toFixed(0)} MB`;
      const pct = Math.min(100, Math.round((storageEst.usedBytes / storageEst.quotaBytes) * 100));
      usageEl.textContent = `โมเดล ${modelMb.toFixed(1)} MB • แคช ${usedMb.toFixed(1)} MB / ${quotaStr} (${pct}%)`;
    } else {
      usageEl.textContent = `พื้นที่โมเดลในเครื่อง: ${modelMb.toFixed(1)} MB`;
    }
  }

  panelList.innerHTML = '';

  if (list.length === 0) {
    panelList.innerHTML = '<div class="empty-note">ยังไม่มีโมเดลที่บันทึกไว้ในเครื่อง</div>';
    return list;
  }

  list.forEach((rec) => {
    const row = document.createElement('div');
    row.className = 'saved-model-row';
    const isBundle = rec.format === 'pmx-bundle';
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
    const isCalibrated = calibratedSet.has(matchKey) || calibratedSet.has(rec.name);
    const calTag = isCalibrated ? ' • Calibrated ✓' : '';
    const texNote = isBundle && rec.textureCount ? ` • ${rec.textureCount} พื้นผิว` : '';
    const badgeClass = isBundle ? 'is-pmx' : 'is-glb';
    const badgeText = isBundle ? 'PMX ออฟไลน์' : 'GLB';

    const titleWrap = document.createElement('span');
    titleWrap.className = 'saved-model-title-row';
    const nameEl = document.createElement('span');
    nameEl.className = 'saved-model-name';
    nameEl.textContent = displayTitle;
    const fmtEl = document.createElement('span');
    fmtEl.className = `saved-format-badge ${badgeClass}`;
    fmtEl.textContent = badgeText;
    titleWrap.append(nameEl, fmtEl);

    const metaEl = document.createElement('span');
    metaEl.className = 'saved-model-meta';
    metaEl.textContent = `${sizeMb} MB${texNote}${calTag}`;

    btn.append(titleWrap, metaEl);

    btn.addEventListener('click', async () => {
      closeAllDrawers();
      await loadSavedRecord(rec, {
        showToast,
        onAfterFinalize: () => {
          syncCalibrationSlidersUI();
          refreshLayerInspector();
          refreshSavedModelsUI();
          refreshActiveOverlays();
          refreshOnlineCatalogBadges();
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
      await deleteSavedModel(rec.name, { isBundle });
      await refreshSavedModelsUI();
      await refreshOnlineCatalogBadges();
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

export function handleInspectionResult(result, depthBadge) {
  if (state.quizMode) {
    handleQuizAttempt(result, showToast);
    return;
  }
  hideOverlayInfoCard();
  if (state.showInternalOrgans) {
    if (result.organId) {
      highlightOrganById(result.organId);
    } else {
      highlightOrgansForZone(result.zone);
    }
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
    refreshActiveOverlays();
    refreshOnlineCatalogBadges();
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

  document.getElementById('btn-welcome-online')?.addEventListener('click', () => {
    document.getElementById('welcome-overlay')?.classList.add('hidden');
    const panel = document.getElementById('online-catalog-panel');
    if (panel?.classList.contains('hidden')) {
      toggleDrawer('online-catalog-panel');
    }
  });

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
      await loadCharacterFile(file, { showToast, onAfterFinalize });
    }
    e.target.value = '';
  });

  // Top Bar: X-Ray Toolbar & Quick Toggle (never force-enables 3D internal organs!)
  document.getElementById('btn-xray-clothes')?.addEventListener('click', () => {
    if (state.allMeshes.length === 0) return;

    if (state.xrayMode === 'off' && !state.xraySubbarOpen) {
      state.xraySubbarOpen = true;
      state.xrayMode = 'clothes';
      applyClothesXray();
      showToast('เปิดโหมดโปร่งชุดแล้ว (เลือกโปร่งทั้งตัวหรืออวัยวะ 3D ได้จากแถบด้านบน)');
    } else if (state.xrayMode !== 'off') {
      state.xrayMode = 'off';
      state.xraySubbarOpen = state.showInternalOrgans;
      applyClothesXray();
      showToast('ปิดโหมดความโปร่งแสงแล้ว');
    } else {
      state.xraySubbarOpen = !state.xraySubbarOpen;
      applyClothesXray();
    }
  });

  // Mode A: Clothes Only (outer clothes/accessories only; skin/face/eyes/mouth remain 100% opaque)
  document.getElementById('btn-xray-mode-clothes')?.addEventListener('click', () => {
    if (state.allMeshes.length === 0) return;
    state.xraySubbarOpen = true;
    state.xrayMode = state.xrayMode === 'clothes' ? 'off' : 'clothes';
    applyClothesXray();
    showToast(state.xrayMode === 'clothes'
      ? 'โปร่งชุด: โปร่งเฉพาะเสื้อผ้า/เครื่องประดับ (ผิวและหน้าทึบปกติ)'
      : 'ปิดโหมดโปร่งชุดแล้ว');
  });

  // Mode B: Body X-Ray (clothes + torso skin translucent; face/eyes/mouth protected opaque)
  document.getElementById('btn-xray-mode-body')?.addEventListener('click', () => {
    if (state.allMeshes.length === 0) return;
    state.xraySubbarOpen = true;
    state.xrayMode = state.xrayMode === 'body' ? 'off' : 'body';
    applyClothesXray();
    showToast(state.xrayMode === 'body'
      ? 'โปร่งทั้งตัว: โปร่งชุดและผิวลำตัว (ใบหน้า/ตา/ปากยังทึบปกติ)'
      : 'ปิดโหมดโปร่งทั้งตัวแล้ว');
  });

  // Independent 3D Internal Organs Switch (Subbar + Layers tab)
  const toggleInternalOrgans = () => {
    if (state.allMeshes.length === 0) return;
    state.showInternalOrgans = !state.showInternalOrgans;
    if (state.showInternalOrgans) {
      state.xraySubbarOpen = true;
    } else {
      state.directOrganPick = false;
      clearOrganHighlights();
    }
    applyClothesXray();
    showToast(state.showInternalOrgans
      ? 'เปิดอวัยวะภายใน 3 มิติแล้ว (กด "โปร่งทั้งตัว" เพื่อดูชัดขึ้น)'
      : 'ปิดอวัยวะภายใน 3 มิติแล้ว');
  };

  document.getElementById('btn-toggle-organs')?.addEventListener('click', toggleInternalOrgans);
  document.getElementById('btn-layers-toggle-organs')?.addEventListener('click', toggleInternalOrgans);

  document.getElementById('btn-toggle-organ-pick')?.addEventListener('click', () => {
    if (!state.showInternalOrgans) return;
    state.directOrganPick = !state.directOrganPick;
    applyClothesXray();
    showToast(state.directOrganPick
      ? 'โหมดจิ้มอวัยวะ 3D โดยตรง: เปิด'
      : 'โหมดจิ้มผิวภายนอกตามโซนปกติ');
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
        buildClinicalOverlay();
      }
    });
  });

  document.querySelectorAll('[data-dermatome]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.dermatomeFilter = btn.dataset.dermatome;
      if (state.overlayMode !== 'dermatomes') {
        setOverlayMode('dermatomes');
      } else {
        syncOverlayMenuUI();
        buildClinicalOverlay();
        if (state.dermatomeFilter !== 'all' && KEY_DERMATOMES) {
          const hit = KEY_DERMATOMES.find((d) => d.level === state.dermatomeFilter);
          if (hit) showOverlayInfoCard('dermatome', hit);
        }
      }
    });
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
    if (next && state.overlayMode !== 'none') {
      setOverlayMode('none', { silent: true });
    }
    setQuizActive(next);
  });

  document.getElementById('btn-close-card')?.addEventListener('click', () => {
    clearOrganHighlights();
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
    syncExportGlbButton();
    toggleDrawer('saved-models-panel');
  });

  // Export .glb texture resolution selector (1024px mobile/iPad default vs 2048px high)
  document.querySelectorAll('[data-export-size]').forEach((resBtn) => {
    resBtn.addEventListener('click', () => {
      const sz = parseInt(resBtn.dataset.exportSize, 10) === 2048 ? 2048 : 1024;
      state.exportMaxTextureSize = sz;
      syncExportGlbButton();
      showToast(`ตั้งค่าความละเอียดส่งออก .glb เป็น ${sz}px แล้ว`);
    });
  });

  // Temporary Export PMX -> .glb button inside "ในเครื่อง" drawer
  let isExportingGlb = false;
  document.getElementById('btn-export-glb')?.addEventListener('click', async () => {
    if (isExportingGlb || !isCurrentModelPMX()) return;
    const btn = document.getElementById('btn-export-glb');
    const labelEl = document.getElementById('btn-export-glb-label');
    isExportingGlb = true;
    if (btn) btn.disabled = true;
    if (labelEl) labelEl.textContent = `กำลังแปลง .glb (${state.exportMaxTextureSize}px)...`;
    showToast(`กำลังแปลงโมเดลเป็น .glb (${state.exportMaxTextureSize}px) กรุณารอสักครู่...`);

    // Yield one frame so the button loading label paints before heavy GLTFExporter serialization
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 30)));
    try {
      await exportCurrentModelToGLB({
        showToast,
        maxTextureSize: state.exportMaxTextureSize,
      });
    } finally {
      isExportingGlb = false;
      if (btn) btn.disabled = false;
      if (labelEl) labelEl.textContent = 'แปลง .glb';
      syncExportGlbButton();
    }
  });

  // Online Character Catalog Drawer
  document.getElementById('btn-online-catalog')?.addEventListener('click', () => {
    toggleDrawer('online-catalog-panel');
  });
  document.getElementById('btn-online-close')?.addEventListener('click', () => {
    closeAllDrawers();
  });

  initOnlineCatalogUI({
    showToast,
    onAfterFinalize,
    closeAllDrawers,
    refreshSavedModels: refreshSavedModelsUI,
    openOfflinePanel: () => {
      closeAllDrawers();
      if (!getActiveModelGroup()) {
        runDemo();
      }
      toggleDrawer('saved-models-panel');
    },
    runDemoFallback: runDemo,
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
    refreshActiveOverlays();
    showToast('สลับเป็นสัดส่วน Anime / เกม');
  });

  document.getElementById('btn-preset-real')?.addEventListener('click', () => {
    state.presetKey = 'realistic';
    state.hasManualCalib = false;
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
    state.manualCalibMode = 'none';
    state.manualPoints = { neckY: null, xiphoidY: null, umbilicusY: null, pubisY: null };
    state.yOffset = 0;
    state.torsoScale = 1.0;
    syncCalibrationSlidersUI();
    computeBaseAnchors();
    persistCurrentCalibration();
    refreshActiveOverlays();
    refreshOnlineCatalogBadges();
    showToast('รีเซ็ตเป็นค่าอัตโนมัติแล้ว');
  });

  // Initialize sub-panels & callbacks
  initInfoCard({ showToast });
  setOverlaySelectHandler((kind, data) => showOverlayInfoCard(kind, data));
  setBookmarkChangedHandler(() => {
    renderAtlasList({ onClosePanels: () => closeAllDrawers(), showToast });
  });
  setQuizStatsUpdatedHandler(() => {
    renderAtlasList({ onClosePanels: () => closeAllDrawers(), showToast });
  });
  initQuizUI({ showToast });
  initAtlasPanel({ onClosePanels: () => closeAllDrawers(), showToast });
  initLayerInspector({ showToast });
  initBackgroundStudioUI();
  syncOverlayMenuUI();
}
