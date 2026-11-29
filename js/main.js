import * as THREE from 'three';
import { state } from './state.js';
import {
  initScene,
  scene,
  camera,
  renderer,
  controls,
  clearGroupDeep,
  stepScene,
  requestRender,
  setRequestRenderCallback,
  getActiveModelGroup,
  getLastOrbitEndTime,
  placeSurfaceMarker,
  smoothCameraTo,
} from './engine/sceneManager.js';
import { performSmartRaycast, intersectVisibleSurfaces, computeTrueSkinnedNormal } from './engine/raycastEngine.js';
import { classifyTappedPoint, resolveZone3DPoint } from './engine/anatomyClassifier.js';
import { getTorsoMetricsAtY } from './engine/silhouetteProfiler.js';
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
import { initWorkspaceLayout } from './features/workspaceLayout.js';
import { initPwaUpdater } from './features/pwaUpdater.js';
import {
  updateFeatureOverlays2D,
  cacheFeatureOverlayDimensions,
  markFeatureOverlaysDirty,
  registerReferredPainLayerBuilder,
} from './features/clinicalOverlay.js';
import { createReferredPainLayerBuilder } from './features/referredPain.js';
import {
  configurePrecisionResolver,
  registerPinOverrideResolver,
  syncPrecisionFaceToAnchors,
} from './features/precisionAnchors.js';
import {
  isLandmarkWizardActive,
  handleWizardTap,
  restoreWizardExtrasForCurrentModel,
} from './features/landmarkWizard.js';
import {
  configurePinOverrideRuntime,
  resolveOverriddenZone3DPoint,
  loadPinOverridesForCurrentModel,
  isPinRelocateActive,
  handlePinRelocateTap,
} from './features/pinOverrides.js';
import {
  configureAnatomicalPlanesRuntime,
  updateOrientationGizmo,
  resetAnatomicalPlanesOnModelChange,
} from './features/anatomicalPlanes.js';
import {
  initSketchOverlayUI,
  isSketchModeActive,
} from './features/sketchOverlay.js';
import { hydrateSm2OntoStudyStats } from './features/studyHelpers.js';

const pointerMap = new Map();
let gestureWasMulti = false;
let rafId = null;

function onPointerDown(e) {
  if (isSketchModeActive()) return;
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
  if (isSketchModeActive()) return;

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
    if (!state.quizMode && state.manualCalibStep === 0 && !isLandmarkWizardActive() && !isPinRelocateActive()) {
      hideInfoCard();
      if (state.overlayMode !== 'referred') hideOverlayInfoCard();
    }
    return;
  }

  if (isPinRelocateActive()) {
    handlePinRelocateTap(pick.hit.point, pick.normal);
    return;
  }

  if (isLandmarkWizardActive()) {
    handleWizardTap(pick.hit.point, pick.normal);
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
  const depthText = result?.usedSkinWeight
    ? `${pick.depthBadge} • Skin Weight ✓`
    : pick.depthBadge;
  handleInspectionResult(result, depthText, pick.hit.point);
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
  if (typeof prefs.clothesOpacity === 'number') state.clothesOpacity = prefs.clothesOpacity;
  if (typeof prefs.xrayHair === 'boolean') state.xrayHair = prefs.xrayHair;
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
  updateLandmarks2D();
  updateFeatureOverlays2D();
  updateClinicalOverlays2D();
  updateOrientationGizmo();
  if (needsMoreFrames) {
    startRenderLoop();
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
  hydrateSm2OntoStudyStats(state.studyStats);
  state.bookmarks = bookmarks;

  const canvasWrap = document.getElementById('canvas-wrap');
  initScene(canvasWrap);

  applyBackgroundStudio({ persist: false });
  await restoreCustomWallpaper();

  configurePrecisionResolver({
    THREE,
    baseResolveZone3DPoint: resolveZone3DPoint,
    intersectVisibleSurfaces,
    computeTrueSkinnedNormal,
    getTorsoMetricsAtY,
    getActiveModelGroup,
  });
  configurePinOverrideRuntime({ THREE, getActiveModelGroup });
  registerPinOverrideResolver(resolveOverriddenZone3DPoint);
  configureAnatomicalPlanesRuntime({
    THREE,
    scene,
    camera,
    clearGroupDeep,
    getActiveModelGroup,
    requestRender,
  });
  registerReferredPainLayerBuilder(
    createReferredPainLayerBuilder({
      THREE,
      getTorsoMetricsAtY,
      placeSurfaceMarker,
      smoothCameraTo,
    })
  );

  setLandmarkSelectHandler(handleInspectionResult);
  setOnCalibrationChanged(() => {
    syncPrecisionFaceToAnchors();
    refreshActiveOverlays();
  });
  bindUI();
  syncBackgroundStudioUI();
  initWorkspaceLayout();
  initSketchOverlayUI({
    getControls: () => controls,
    showToast,
  });

  renderer.domElement.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', resetPointerState);

  const handleUiRectResize = () => {
    cacheLandmarkDimensions();
    cacheClinicalOverlayDimensions();
    cacheFeatureOverlayDimensions();
    markFeatureOverlaysDirty();
    state.landmarksDirty = true;
    state.overlaysDirty = true;
    requestRender('ui-resize');
  };
  window.addEventListener('resize', handleUiRectResize);
  window.visualViewport?.addEventListener('resize', handleUiRectResize);

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stopRenderLoop();
    } else {
      markFeatureOverlaysDirty();
      state.landmarksDirty = true;
      state.overlaysDirty = true;
      startRenderLoop();
    }
  });

  startRenderLoop();
  initPwaUpdater({ showToast });

  // Auto-load most recently used GLB model via lightweight metadata list first
  const list = await refreshSavedModelsUI();
  if (list.length > 0) {
    await loadSavedRecord(list[0], {
      showToast,
      onAfterFinalize: async () => {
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
  }
}

window.addEventListener('DOMContentLoaded', () => {
  bootstrap().catch((err) => console.error('Bootstrap error:', err));
});
