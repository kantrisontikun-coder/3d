import { state } from '../state.js';
import {
  getActiveModelGroup,
  placeSurfaceMarker,
  hideSurfaceMarkers,
  showTempCalibRing,
  clearTempCalibRing,
  hintPinGroup,
  requestRender,
} from '../engine/sceneManager.js';
import {
  computeBaseAnchors,
  applyOffsetsAndRebuild,
  rebuildVisualGuides,
} from '../engine/calibrationManager.js';
import { buildSurfaceLandmarks } from '../engine/landmarksOverlay.js';
import { saveModelCalibration, getModelCalibration } from '../storage/modelStore.js';
import { syncPrecisionFaceToAnchors } from './precisionAnchors.js';

export const WIZARD_STEPS = [
  {
    key: 'nasionY',
    title: 'แตะที่ "หว่างคิ้ว / สันจมูก (ระดับกึ่งกลางตา — Nasion)"',
    hint: 'ใช้ล็อกไม้บรรทัดใบหน้าและระดับหน้าผากให้แม่นยำ (ไม่โดนผมหรือหมวกหลอก)',
    ringColor: 0x10b981,
    kind: 'y',
    min: 1.32,
    max: 1.74,
  },
  {
    key: 'neckY',
    title: 'แตะที่ "รอยบุ๋มคอเหนือกระดูกอก (Suprasternal / Jugular Notch)"',
    hint: 'แอ่งตรงกลางระหว่างกระดูกไหปลาร้าซ้าย-ขวา (ฐานลำคอ)',
    ringColor: 0x38bdf8,
    kind: 'y',
    min: 1.15,
    max: 1.62,
  },
  {
    key: 'xiphoidY',
    title: 'แตะที่ "ลิ้นปี่ (Xiphoid Process)"',
    hint: 'ปลายล่างสุดของกระดูกสันอก ใต้หน้าอกตรงกลาง',
    ringColor: 0xf43f5e,
    kind: 'y',
    min: 0.95,
    max: 1.50,
  },
  {
    key: 'umbilicusY',
    title: 'แตะที่ "สะดือ (Umbilicus)"',
    hint: 'กึ่งกลางหน้าท้องระดับแนว Dermatome T10',
    ringColor: 0xf59e0b,
    kind: 'y',
    min: 0.80,
    max: 1.38,
  },
  {
    key: 'pubisY',
    title: 'แตะที่ "หัวหน่าว (Pubic Symphysis)"',
    hint: 'ขอบบนกระดูกหัวหน่าว / เหนือเป้ากางเกงเล็กน้อย',
    ringColor: 0x34d399,
    kind: 'y',
    min: 0.65,
    max: 1.18,
  },
  {
    key: 'acromionX',
    title: 'แตะที่ "ปุ่มกระดูกหัวไหล่ด้านนอกข้างใดข้างหนึ่ง (Acromion)"',
    hint: 'ขอบนอกสุดของหัวไหล่ (ระบบจะคำนวณความกว้างไหล่และสะท้อนแกน X ให้อีกข้างอัตโนมัติ)',
    ringColor: 0xa78bfa,
    kind: 'acromion',
    min: 0.09,
    max: 0.34,
  },
  {
    key: 'patellaY',
    title: 'แตะที่ "กึ่งกลางสะบ้าหัวเข่าข้างใดข้างหนึ่ง (Patella)"',
    hint: 'จุดกึ่งกลางหัวเข่าด้านหน้า เพื่อสเกลช่วงต้นขา-หน้าแข้ง-ข้อเท้าให้ตรงจริง',
    ringColor: 0x22d3ee,
    kind: 'y',
    min: 0.28,
    max: 0.72,
  },
];

let wizardActive = false;
let wizardStepIndex = 0;
let collected = {};
let wizardCallbacks = {};

export function isLandmarkWizardActive() {
  return wizardActive;
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

/**
 * Pure helper applying 7-Point Wizard extra anchors (Nasion, Acromion mirror X, Patella knee Y)
 * onto current `state.baseAnchors` and `state.anchors` cleanly.
 */
export function applyWizardExtrasToAnchors() {
  const mp = state.manualPoints;
  if (!mp || !state.anchors) return;

  if (Number.isFinite(mp.acromionX) && mp.acromionX >= 0.09 && mp.acromionX <= 0.34) {
    const shHalf = clamp(mp.acromionX, 0.11, 0.28);
    state.anchors.shoulderHalfWidth = shHalf;
    state.anchors.torsoHalfWidth = clamp(shHalf * 0.78, 0.095, 0.20);
    if (state.baseAnchors) {
      state.baseAnchors.shoulderHalfWidth = shHalf;
      state.baseAnchors.torsoHalfWidth = state.anchors.torsoHalfWidth;
    }
  }

  if (Number.isFinite(mp.patellaY) && mp.patellaY >= 0.28 && mp.patellaY <= 0.72) {
    const kneeY = clamp(mp.patellaY, 0.32, 0.68);
    state.anchors.yKnee = kneeY + (state.yOffset || 0);
    if (state.baseAnchors) {
      state.baseAnchors.yKnee = kneeY;
    }
    if (state.joints?.calfL) state.joints.calfL.y = kneeY;
    if (state.joints?.calfR) state.joints.calfR.y = kneeY;
    if (state.precisionAnchors?.limbBones?.shinL) state.precisionAnchors.limbBones.shinL.y = kneeY;
    if (state.precisionAnchors?.limbBones?.shinR) state.precisionAnchors.limbBones.shinR.y = kneeY;
  }

  // Re-run Eye-Anchored Face Ruler so Nasion Y locks forehead/orbit/chin immediately
  syncPrecisionFaceToAnchors();

  if (state.manualCalibMode === '7tap' || state.wizardVerified) {
    state.calibBadgeText = 'Verified 7-Point ✓';
    const statusEl = document.getElementById('calib-status');
    if (statusEl) statusEl.textContent = state.calibBadgeText;
  }
}

/**
 * Restores saved 7-Point Wizard extras after a model finishes loading from IndexedDB.
 */
export async function restoreWizardExtrasForCurrentModel() {
  if (state.currentModelIsDemo) {
    state.wizardVerified = false;
    return;
  }
  const calibKey = state.currentCalibKey || state.currentModelName;
  if (!calibKey) return;
  const saved = await getModelCalibration(calibKey);
  if (!saved) {
    state.wizardVerified = false;
    return;
  }
  state.wizardVerified = Boolean(saved.wizardVerified || saved.manualCalibMode === '7tap');
  if (saved.manualPoints) {
    state.manualPoints = {
      ...state.manualPoints,
      ...saved.manualPoints,
    };
  }
  if (state.wizardVerified || saved.manualPoints?.nasionY || saved.manualPoints?.acromionX || saved.manualPoints?.patellaY) {
    applyWizardExtrasToAnchors();
    rebuildVisualGuides();
    buildSurfaceLandmarks();
  }
}

function renderWizardStepUI() {
  const banner = document.getElementById('wizard-banner');
  const badge = document.getElementById('wizard-step-badge');
  const titleEl = document.getElementById('wizard-step-text');
  const subEl = document.getElementById('wizard-step-sub');
  const backBtn = document.getElementById('btn-wizard-back');
  if (!banner) return;

  const step = WIZARD_STEPS[wizardStepIndex];
  if (!step) return;

  if (badge) {
    badge.textContent = `ตั้งจุดไว 7 จุด • ขั้นตอน ${wizardStepIndex + 1}/${WIZARD_STEPS.length}`;
  }
  if (titleEl) titleEl.textContent = step.title;
  if (subEl) subEl.textContent = step.hint;
  if (backBtn) backBtn.disabled = wizardStepIndex === 0;

  banner.classList.remove('hidden');
}

function showPreviewForStep(step, hitPoint, hitNormal) {
  if (hitPoint && hitNormal) {
    placeSurfaceMarker(hitPoint, hitNormal, { isHint: true });
  }
  if (hitPoint && Number.isFinite(hitPoint.y)) {
    showTempCalibRing(hitPoint.y, step.ringColor || 0x10b981);
  }
}

async function finishWizard() {
  wizardActive = false;
  clearTempCalibRing();
  if (hintPinGroup) hintPinGroup.visible = false;
  document.getElementById('wizard-banner')?.classList.add('hidden');

  const curA = state.anchors;
  const neckY = Number.isFinite(collected.neckY) ? collected.neckY : curA.yNeckBase;
  const pubisY = Number.isFinite(collected.pubisY) ? collected.pubisY : curA.yPubis;
  const xiphoidY = Number.isFinite(collected.xiphoidY) ? collected.xiphoidY : null;
  const umbilicusY = Number.isFinite(collected.umbilicusY) ? collected.umbilicusY : null;
  const nasionY = Number.isFinite(collected.nasionY) ? collected.nasionY : null;
  const acromionX = Number.isFinite(collected.acromionX) ? collected.acromionX : null;
  const patellaY = Number.isFinite(collected.patellaY) ? collected.patellaY : null;

  const tappedCount = Object.values(collected).filter((v) => Number.isFinite(v)).length;
  if (tappedCount === 0) {
    if (wizardCallbacks.showToast) {
      wizardCallbacks.showToast('ข้ามครบทุกจุด — คงค่าปรับเทียบเดิมไว้');
    }
    return;
  }

  state.manualPoints = {
    neckY,
    xiphoidY,
    umbilicusY,
    pubisY,
    nasionY,
    acromionX,
    patellaY,
  };
  state.hasManualCalib = true;
  state.manualCalibMode = '7tap';
  state.wizardVerified = true;
  state.yOffset = 0;
  state.torsoScale = 1.0;

  computeBaseAnchors();
  applyOffsetsAndRebuild();
  applyWizardExtrasToAnchors();
  rebuildVisualGuides();
  buildSurfaceLandmarks();

  const calibKey = state.currentCalibKey || state.currentModelName;
  if (calibKey && !state.currentModelIsDemo) {
    await saveModelCalibration(calibKey, {
      presetKey: state.presetKey,
      hasManualCalib: true,
      manualCalibMode: '7tap',
      wizardVerified: true,
      manualPoints: { ...state.manualPoints },
      yOffset: 0,
      torsoScale: 1.0,
    });
  }

  if (wizardCallbacks.syncCalibrationSlidersUI) wizardCallbacks.syncCalibrationSlidersUI();
  if (wizardCallbacks.setGuidesVisible && !state.showGuides) {
    wizardCallbacks.setGuidesVisible(true);
  }
  if (wizardCallbacks.refreshActiveOverlays) wizardCallbacks.refreshActiveOverlays();
  if (wizardCallbacks.refreshSavedModelsUI) await wizardCallbacks.refreshSavedModelsUI();

  requestRender('wizard-complete');
  if (wizardCallbacks.showToast) {
    wizardCallbacks.showToast(`ตั้งจุดไว 7 จุดสำเร็จ (${tappedCount}/7 จุด) • บันทึกสถานะ Verified ✓ แล้ว!`);
  }
}

export function startLandmarkWizard(callbacks = {}) {
  if (!getActiveModelGroup()) {
    if (callbacks.showToast) callbacks.showToast('กรุณาโหลดโมเดลก่อนเริ่มตั้งจุด 7 จุด');
    return false;
  }

  wizardCallbacks = callbacks;
  if (callbacks.onBeforeStart) callbacks.onBeforeStart();

  wizardActive = true;
  wizardStepIndex = 0;
  collected = {};
  clearTempCalibRing();
  hideSurfaceMarkers();

  renderWizardStepUI();
  return true;
}

export function cancelLandmarkWizard(notify = true) {
  if (!wizardActive) return;
  wizardActive = false;
  wizardStepIndex = 0;
  collected = {};
  clearTempCalibRing();
  if (hintPinGroup) hintPinGroup.visible = false;
  document.getElementById('wizard-banner')?.classList.add('hidden');
  if (notify && wizardCallbacks.showToast) {
    wizardCallbacks.showToast('ยกเลิกการตั้งจุด 7 จุดแล้ว');
  }
}

export function handleWizardTap(hitPoint, hitNormal) {
  if (!wizardActive || !hitPoint) return false;
  const step = WIZARD_STEPS[wizardStepIndex];
  if (!step) return false;

  if (step.kind === 'acromion') {
    const centerX = state.modelBounds?.centerX || 0;
    const rawHalfW = Math.abs(hitPoint.x - centerX);
    if (rawHalfW < 0.08) {
      if (wizardCallbacks.showToast) {
        wizardCallbacks.showToast('กรุณาแตะที่ขอบนอกของหัวไหล่ (ปุ่ม Acromion) ไม่ใช่กลางลำตัว');
      }
      return true;
    }
    collected.acromionX = clamp(rawHalfW, step.min, step.max);
  } else {
    const y = hitPoint.y;
    // Gentle monotonic ordering guard for torso points if previous torso step was tapped
    if (step.key === 'xiphoidY' && Number.isFinite(collected.neckY) && collected.neckY - y < 0.05) {
      if (wizardCallbacks.showToast) wizardCallbacks.showToast('จุดลิ้นปี่ต้องอยู่ต่ำกว่ารอยบุ๋มคอ ลองแตะใหม่');
      return true;
    }
    if (step.key === 'umbilicusY' && Number.isFinite(collected.xiphoidY) && collected.xiphoidY - y < 0.04) {
      if (wizardCallbacks.showToast) wizardCallbacks.showToast('จุดสะดือต้องอยู่ต่ำกว่าลิ้นปี่ ลองแตะใหม่');
      return true;
    }
    if (step.key === 'pubisY') {
      const upperRef = Number.isFinite(collected.umbilicusY)
        ? collected.umbilicusY
        : (Number.isFinite(collected.neckY) ? collected.neckY - 0.22 : null);
      if (upperRef !== null && upperRef - y < 0.04) {
        if (wizardCallbacks.showToast) wizardCallbacks.showToast('จุดหัวหน่าวต้องอยู่ต่ำกว่าสะดือ ลองแตะใหม่');
        return true;
      }
    }
    collected[step.key] = clamp(y, step.min, step.max);
  }

  showPreviewForStep(step, hitPoint, hitNormal);

  wizardStepIndex += 1;
  if (wizardStepIndex >= WIZARD_STEPS.length) {
    finishWizard();
  } else {
    renderWizardStepUI();
    if (wizardCallbacks.showToast) {
      wizardCallbacks.showToast(`บันทึกจุดที่ ${wizardStepIndex}/7 แล้ว`);
    }
  }
  return true;
}

let wizardBound = false;

export function initLandmarkWizardUI(callbacks = {}) {
  wizardCallbacks = { ...wizardCallbacks, ...callbacks };
  if (wizardBound) return;
  wizardBound = true;

  document.getElementById('btn-seven-tap')?.addEventListener('click', () => {
    startLandmarkWizard(wizardCallbacks);
  });

  document.getElementById('btn-wizard-skip')?.addEventListener('click', () => {
    if (!wizardActive) return;
    const step = WIZARD_STEPS[wizardStepIndex];
    if (step) delete collected[step.key];
    wizardStepIndex += 1;
    if (wizardStepIndex >= WIZARD_STEPS.length) {
      finishWizard();
    } else {
      renderWizardStepUI();
    }
  });

  document.getElementById('btn-wizard-back')?.addEventListener('click', () => {
    if (!wizardActive || wizardStepIndex <= 0) return;
    wizardStepIndex -= 1;
    renderWizardStepUI();
  });

  document.getElementById('btn-wizard-cancel')?.addEventListener('click', () => {
    cancelLandmarkWizard(true);
  });
}
