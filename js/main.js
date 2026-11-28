import * as THREE from 'three';
import { state } from './state.js';
import {
  initScene,
  renderer,
  stepScene,
  getActiveModelGroup,
  placeSurfaceMarker,
} from './engine/sceneManager.js';
import { performSmartRaycast } from './engine/raycastEngine.js';
import { classifyTappedPoint } from './engine/anatomyClassifier.js';
import { handleManualCalibrationTap } from './engine/calibrationManager.js';
import {
  updateLandmarks2D,
  cacheLandmarkDimensions,
  setLandmarkSelectHandler,
} from './engine/landmarksOverlay.js';
import {
  applyBackgroundStudio,
  restoreCustomWallpaper,
} from './engine/backgroundStudio.js';
import { loadSavedRecord } from './engine/modelLoader.js';
import { loadUserPrefs } from './storage/modelStore.js';
import { hideInfoCard } from './ui/infoCard.js';
import { refreshLayerInspector } from './ui/layerInspector.js';
import {
  bindUI,
  showToast,
  setGuidesVisible,
  syncCalibrationSlidersUI,
  syncBackgroundStudioUI,
  refreshSavedModelsUI,
  handleInspectionResult,
  closeAllDrawers,
} from './ui/uiController.js';

const pointerDownPos = new THREE.Vector2();
let pointerDownTime = 0;
let activePointerCount = 0;
let hadMultiTouch = false;

function onPointerDown(e) {
  activePointerCount++;
  if (activePointerCount > 1) {
    hadMultiTouch = true;
    return;
  }
  hadMultiTouch = false;
  pointerDownPos.set(e.clientX, e.clientY);
  pointerDownTime = performance.now();
}

function onPointerUp(e) {
  activePointerCount = Math.max(0, activePointerCount - 1);
  if (hadMultiTouch || activePointerCount > 0) {
    if (activePointerCount === 0) hadMultiTouch = false;
    return;
  }
  if (!getActiveModelGroup()) return;
  if (e.button && e.button !== 0) return;

  const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
  const elapsed = performance.now() - pointerDownTime;
  if (dist >= 8 || elapsed >= 380) return;

  // Dismiss any open floating drawer when tapping directly onto 3D viewport
  closeAllDrawers();

  const rect = renderer.domElement.getBoundingClientRect();
  const ndc = new THREE.Vector2(
    ((e.clientX - rect.left) / rect.width) * 2 - 1,
    -((e.clientY - rect.top) / rect.height) * 2 + 1
  );

  const pick = performSmartRaycast(ndc);
  if (!pick) {
    if (!state.quizMode && state.manualCalibStep === 0) hideInfoCard();
    return;
  }

  if (state.manualCalibStep > 0) {
    placeSurfaceMarker(pick.hit.point, pick.normal);
    handleManualCalibrationTap(pick.hit.point, { showToast, setGuidesVisible });
    return;
  }

  placeSurfaceMarker(pick.hit.point, pick.normal);
  const result = classifyTappedPoint(pick.hit.point, pick.normal, pick.boneInfo);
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
  if (prefs.perfMode) state.perfMode = prefs.perfMode;
  if (typeof prefs.quizBestStreak === 'number') state.quizBestStreak = prefs.quizBestStreak;
}

function animate(now) {
  requestAnimationFrame(animate);
  stepScene(now);
  updateLandmarks2D();
}

async function bootstrap() {
  applyStoredPreferences();

  const canvasWrap = document.getElementById('canvas-wrap');
  initScene(canvasWrap);

  applyBackgroundStudio({ persist: false });
  await restoreCustomWallpaper();

  setLandmarkSelectHandler(handleInspectionResult);
  bindUI();
  syncBackgroundStudioUI();

  renderer.domElement.addEventListener('pointerdown', onPointerDown);
  renderer.domElement.addEventListener('pointerup', onPointerUp);
  renderer.domElement.addEventListener('pointercancel', () => {
    activePointerCount = 0;
    hadMultiTouch = false;
  });

  window.addEventListener('resize', () => {
    cacheLandmarkDimensions();
    state.landmarksDirty = true;
  });

  requestAnimationFrame(animate);

  // Auto-load most recently used GLB model cleanly with zero race condition!
  const list = await refreshSavedModelsUI();
  if (list.length > 0) {
    await loadSavedRecord(list[0], {
      showToast,
      onAfterFinalize: () => {
        syncCalibrationSlidersUI();
        refreshLayerInspector();
        refreshSavedModelsUI();
      },
    });
  }
}

window.addEventListener('DOMContentLoaded', () => {
  bootstrap().catch((err) => console.error('Bootstrap error:', err));
});
