import * as THREE from 'three';
import { state } from './state.js';
import {
  initScene,
  renderer,
  stepScene,
  requestRender,
  setRequestRenderCallback,
  getActiveModelGroup,
  getLastOrbitEndTime,
  placeSurfaceMarker,
} from './engine/sceneManager.js';
import { performSmartRaycast } from './engine/raycastEngine.js';
import { classifyTappedPoint } from './engine/anatomyClassifier.js';
import { updateOrganPulse, clearOrganHighlights } from './engine/internalOrgans.js';
import {
  handleManualCalibrationTap,
  setOnCalibrationChanged,
} from './engine/calibrationManager.js';
import {
  updateLandmarks2D,
  cacheLandmarkDimensions,
  setLandmarkSelectHandler,
} from './engine/landmarksOverlay.js';
import {
  updateClinicalOverlays2D,
  cacheClinicalOverlayDimensions,
} from './engine/clinicalOverlays.js';
import {
  applyBackgroundStudio,
  restoreCustomWallpaper,
} from './engine/backgroundStudio.js';
import { loadSavedRecord } from './engine/modelLoader.js';
import {
  loadUserPrefs,
  getAllStudyStats,
  getAllBookmarks,
  setDbBlockedHandler,
} from './storage/modelStore.js';
import { hideInfoCard } from './ui/infoCard.js';
import { refreshLayerInspector } from './ui/layerInspector.js';
import { updateConnectivityUI } from './ui/onlineCatalogUI.js';
import {
  bindUI,
  showToast,
  setGuidesVisible,
  syncCalibrationSlidersUI,
  syncBackgroundStudioUI,
  refreshSavedModelsUI,
  refreshActiveOverlays,
  handleInspectionResult,
  closeAllDrawers,
  hideOverlayInfoCard,
} from './ui/uiController.js';

const pointerMap = new Map();
let gestureWasMulti = false;
let rafId = null;

function onPointerDown(e) {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  pointerMap.set(e.pointerId, {
    startX: e.clientX,
    startY: e.clientY,
    maxDist: 0,
    startTime: performance.now(),
  });
  if (pointerMap.size > 1) {
    gestureWasMulti = true;
  }
}

function onPointerMove(e) {
  const rec = pointerMap.get(e.pointerId);
  if (!rec) return;
  const dist = Math.hypot(e.clientX - rec.startX, e.clientY - rec.startY);
  if (dist > rec.maxDist) {
    rec.maxDist = dist;
  }
}

function resetPointerState(e) {
  pointerMap.delete(e.pointerId);
  if (pointerMap.size === 0) {
    gestureWasMulti = false;
  }
}

function onPointerUp(e) {
  const rec = pointerMap.get(e.pointerId);
  if (!rec) return;
  pointerMap.delete(e.pointerId);

  if (gestureWasMulti || pointerMap.size > 0) {
    if (pointerMap.size === 0) gestureWasMulti = false;
    return;
  }

  // Reject pointer releases outside canvas (e.g. dragged onto HUD/drawer/offscreen)
  if (!renderer || e.target !== renderer.domElement) return;
  if (!getActiveModelGroup()) return;
  if (e.pointerType === 'mouse' && e.button !== 0) return;

  const finalDist = Math.hypot(e.clientX - rec.startX, e.clientY - rec.startY);
  const maxTravel = Math.max(rec.maxDist, finalDist);
  const elapsed = performance.now() - rec.startTime;
  if (maxTravel >= 8 || elapsed >= 380) return;

  // Reject accidental stray taps immediately after finishing a real orbit/zoom gesture
  const now = performance.now();
  const orbitEnd = getLastOrbitEndTime();
  if (orbitEnd > 0 && now - orbitEnd < 180) return;

  // Dismiss any open floating drawer when tapping directly onto 3D viewport
  closeAllDrawers();

  const rect = renderer.domElement.getBoundingClientRect();
  const ndc = new THREE.Vector2(
    ((e.clientX - rect.left) / rect.width) * 2 - 1,
    -((e.clientY - rect.top) / rect.height) * 2 + 1
  );

  const pick = performSmartRaycast(ndc);
  if (!pick) {
    if (!state.quizMode && state.manualCalibStep === 0) {
      clearOrganHighlights();
      hideInfoCard();
      if (state.overlayMode !== 'referred') hideOverlayInfoCard();
    }
    return;
  }

  if (pick.isOrganPick) {
    if (state.manualCalibStep > 0) {
      placeSurfaceMarker(pick.point, pick.normal);
      handleManualCalibrationTap(pick.point, { showToast, setGuidesVisible });
      return;
    }
    placeSurfaceMarker(pick.point, pick.normal);
    const org = pick.organData;
    const primaryZone = org.primaryZone;
    const isBack = primaryZone.startsWith('back_') || primaryZone.startsWith('cva_');
    const result = {
      zone: primaryZone,
      orientText: isBack ? 'ด้านหลัง' : 'ด้านหน้า',
      sideLabel: org.id.includes('right') ? 'ซีกขวา' : org.id.includes('left') ? 'ซีกซ้าย' : 'ช่องท้อง/ทรวงอก',
      organId: org.id,
    };
    handleInspectionResult(result, pick.depthBadge);
    return;
  }

  if (state.manualCalibStep > 0) {
    placeSurfaceMarker(pick.hit.point, pick.normal);
    handleManualCalibrationTap(pick.hit.point, { showToast, setGuidesVisible });
    return;
  }

  placeSurfaceMarker(pick.hit.point, pick.normal);
  const anatNormal = pick.anatomicalNormal || pick.normal;
  const result = classifyTappedPoint(pick.hit.point, anatNormal, pick.boneInfo);
  const depthText = pick.boneInfo && pick.boneInfo.confidence >= 0.54
    ? `${pick.depthBadge} • Skin Weight ✓`
    : pick.depthBadge;
  handleInspectionResult(result, depthText);
}

function applyStoredPreferences() {
  const prefs = loadUserPrefs();
  if (prefs.bgTheme) state.bgTheme = prefs.bgTheme;
  if (prefs.bgPattern) state.bgPattern = prefs.bgPattern;
  if (typeof prefs.bgPatternOpacity === 'number') state.bgPatternOpacity = prefs.bgPatternOpacity;
  if (prefs.bgFloorStyle) state.bgFloorStyle = prefs.bgFloorStyle;
  if (typeof prefs.bgSyncLights === 'boolean') state.bgSyncLights = prefs.bgSyncLights;
  if (typeof prefs.bgCustomDim === 'number') state.bgCustomDim = prefs.bgCustomDim;
  if (typeof prefs.bgCustomBlur === 'number') state.bgCustomBlur = prefs.bgCustomBlur;
  if (prefs.perfMode === 'lite' || prefs.perfMode === 'auto' || prefs.perfMode === 'high') {
    state.perfMode = prefs.perfMode;
  }
  if (typeof prefs.quizBestStreak === 'number') state.quizBestStreak = prefs.quizBestStreak;
}

function startRenderLoop() {
  if (rafId !== null || document.hidden) return;
  rafId = requestAnimationFrame(animate);
}

function stopRenderLoop() {
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
}

function animate(now) {
  rafId = null;
  if (document.hidden) return;
  const { needsMoreFrames } = stepScene(now);
  const organBusy = updateOrganPulse(now);
  updateLandmarks2D();
  updateClinicalOverlays2D();
  if (needsMoreFrames || organBusy) {
    startRenderLoop();
  }
}

async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  try {
    await navigator.serviceWorker.register('./sw.js');
  } catch (err) {
    console.warn('Service Worker registration skipped:', err);
  }
}

async function bootstrap() {
  applyStoredPreferences();
  setRequestRenderCallback(startRenderLoop);

  setDbBlockedHandler(() => {
    showToast('กรุณาปิดแท็บอื่นของแอปนี้ชั่วคราวเพื่อให้ฐานข้อมูลอัปเดตสำเร็จ');
  });

  const [studyStats, bookmarks] = await Promise.all([
    getAllStudyStats(),
    getAllBookmarks(),
  ]);
  state.studyStats = studyStats;
  state.bookmarks = bookmarks;

  const canvasWrap = document.getElementById('canvas-wrap');
  initScene(canvasWrap);

  applyBackgroundStudio({ persist: false });
  await restoreCustomWallpaper();

  setLandmarkSelectHandler(handleInspectionResult);
  setOnCalibrationChanged(() => refreshActiveOverlays());
  bindUI();
  syncBackgroundStudioUI();

  renderer.domElement.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', resetPointerState);

  const handleUiRectResize = () => {
    cacheLandmarkDimensions();
    cacheClinicalOverlayDimensions();
    state.landmarksDirty = true;
    state.overlaysDirty = true;
    requestRender('ui-resize');
  };
  window.addEventListener('resize', handleUiRectResize);
  window.visualViewport?.addEventListener('resize', handleUiRectResize);

  const handleNetStatusChange = () => {
    updateConnectivityUI();
    if (!navigator.onLine) {
      showToast('ขณะนี้ออฟไลน์ — ยังใช้งานโมเดลในเครื่องและหุ่นตัวอย่างได้ปกติ');
    } else {
      showToast('กลับมาออนไลน์แล้ว — พร้อมใช้งานคลังโมเดลออนไลน์');
    }
  };
  window.addEventListener('online', handleNetStatusChange);
  window.addEventListener('offline', handleNetStatusChange);

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stopRenderLoop();
    } else {
      state.landmarksDirty = true;
      state.overlaysDirty = true;
      startRenderLoop();
    }
  });

  startRenderLoop();
  registerServiceWorker();

  // Auto-load most recently used GLB model via lightweight metadata list first
  const list = await refreshSavedModelsUI();
  if (list.length > 0) {
    await loadSavedRecord(list[0], {
      showToast,
      onAfterFinalize: () => {
        syncCalibrationSlidersUI();
        refreshLayerInspector();
        refreshSavedModelsUI();
        refreshActiveOverlays();
      },
    });
  }
}

window.addEventListener('DOMContentLoaded', () => {
  bootstrap().catch((err) => console.error('Bootstrap error:', err));
});
