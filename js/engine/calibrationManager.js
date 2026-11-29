import * as THREE from 'three';
import { state } from '../state.js';
import { PROPORTION_PRESETS } from '../data/themes.js';
import {
  guideGroup,
  getActiveModelGroup,
  showTempCalibRing,
  clearTempCalibRing,
  requestRender,
} from './sceneManager.js';
import { getTorsoMetricsAtY } from './silhouetteProfiler.js';
import { buildSurfaceLandmarks } from './landmarksOverlay.js';
import { updateInternalOrgansTransform } from './internalOrgans.js';
import { saveModelCalibration } from '../storage/modelStore.js';

let onCalibrationChangedCb = null;

export function setOnCalibrationChanged(fn) {
  onCalibrationChangedCb = fn;
}

/**
 * Automatically chooses 'anime' vs 'realistic' baseline proportions for brand-new models
 * based on measured leg/head ratios when no saved calibration exists.
 */
export function detectAutoPreset(joints, sil) {
  const avgY = (a, b) => (a && b) ? (a.y + b.y) * 0.5 : null;
  const thighY = avgY(joints.thighL, joints.thighR);
  const pubisEst = thighY !== null
    ? thighY + 0.008
    : (joints.pelvis ? joints.pelvis.y - 0.045 : (sil?.detectedCrotchY ? sil.detectedCrotchY + 0.042 : null));
  const neckEst = joints.neck?.y ?? (sil?.detectedNeckY ? sil.detectedNeckY - 0.025 : null);

  if (pubisEst !== null && pubisEst >= 0.896) return 'anime';
  if (neckEst !== null && (1.75 - neckEst) >= 0.322) return 'anime';
  if (pubisEst !== null && pubisEst < 0.888) return 'realistic';
  return state.presetKey || 'anime';
}

/**
 * Multi-Signal Anatomical Plane Solver:
 * Priority 1: Manual Calibration (2-Tap or 4-Tap)
 * Priority 2: Validated Skeleton Bones + Topology Graph + Silhouette Slices
 * Priority 3: Unrigged Silhouette Auto-Fit + Proportion Preset
 */
export function computeBaseAnchors() {
  const preset = PROPORTION_PRESETS[state.presetKey] || PROPORTION_PRESETS.anime;
  const planes = preset.planes;
  const j = state.joints;
  const sil = state.silhouetteProfile;
  const avgY = (a, b) => (a && b) ? (a.y + b.y) * 0.5 : null;

  let yNeckBase = preset.yNeckBase;
  let yPubis = preset.yPubis;
  let yCrotch = preset.yCrotch;
  let yKnee = preset.yKnee;
  let yAnkle = preset.yAnkle;
  let torsoHalfWidth = preset.torsoHalfWidth;
  let zTorsoMid = state.zTorsoMid;

  let xiphoidOverride = null;
  let umbilicusOverride = null;
  let subcostalOverride = null;
  let intertubercularOverride = null;

  const mp = state.manualPoints;
  if (state.hasManualCalib && mp.neckY !== null && mp.pubisY !== null) {
    yNeckBase = THREE.MathUtils.clamp(mp.neckY, 1.15, 1.60);
    yPubis = THREE.MathUtils.clamp(mp.pubisY, 0.65, yNeckBase - 0.30);
    yCrotch = yPubis - 0.04;

    if (mp.xiphoidY !== null && mp.umbilicusY !== null) {
      xiphoidOverride = THREE.MathUtils.clamp(mp.xiphoidY, yPubis + 0.16, yNeckBase - 0.08);
      umbilicusOverride = THREE.MathUtils.clamp(mp.umbilicusY, yPubis + 0.06, xiphoidOverride - 0.06);
      state.calibBadgeText = 'Manual 4-Tap ✓';
    } else {
      state.calibBadgeText = 'Manual 2-Tap ✓';
    }
  } else {
    let usedSkelTorso = false;

    const clavY = avgY(j.clavicleL, j.clavicleR);
    if (j.neck && clavY !== null) {
      yNeckBase = THREE.MathUtils.clamp(THREE.MathUtils.lerp(clavY, j.neck.y, 0.35), 1.28, 1.55);
      usedSkelTorso = true;
    } else if (j.neck) {
      yNeckBase = THREE.MathUtils.clamp(j.neck.y - 0.01, 1.28, 1.55);
      usedSkelTorso = true;
    } else if (sil?.detectedNeckY) {
      yNeckBase = THREE.MathUtils.clamp(sil.detectedNeckY - 0.025, 1.28, 1.55);
    }

    const thighY = avgY(j.thighL, j.thighR);
    if (thighY !== null) {
      yPubis = THREE.MathUtils.clamp(thighY + 0.008, 0.76, 1.04);
      yCrotch = THREE.MathUtils.clamp(thighY - 0.04, 0.71, 0.99);
      usedSkelTorso = true;
    } else if (j.pelvis) {
      yPubis = THREE.MathUtils.clamp(j.pelvis.y - 0.045, 0.76, 1.04);
      yCrotch = yPubis - 0.04;
      usedSkelTorso = true;
    } else if (sil?.detectedCrotchY) {
      yCrotch = THREE.MathUtils.clamp(sil.detectedCrotchY, 0.72, 0.98);
      yPubis = yCrotch + 0.042;
    }

    const kneeY = avgY(j.calfL, j.calfR);
    if (kneeY !== null) yKnee = THREE.MathUtils.clamp(kneeY, 0.36, 0.66);
    const footY = avgY(j.footL, j.footR);
    if (footY !== null) yAnkle = THREE.MathUtils.clamp(footY, 0.04, 0.24);

    const span = Math.max(0.36, yNeckBase - yPubis);
    const nominalXiphoid = yNeckBase - planes.xiphoid * span;
    const nominalSubcostal = yNeckBase - planes.subcostal * span;
    const nominalUmbilicus = yNeckBase - planes.umbilicus * span;

    let xiphoidShift = 0;
    if (j.chest) {
      const chestFrac = (yNeckBase - j.chest.y) / span;
      xiphoidShift = THREE.MathUtils.clamp((chestFrac - 0.28) * 0.45, -0.045, 0.045);
    }
    xiphoidOverride = nominalXiphoid - xiphoidShift * span;

    if (sil?.detectedWaistY) {
      const waistClamp = THREE.MathUtils.clamp(sil.detectedWaistY, nominalSubcostal - 0.045, nominalSubcostal + 0.045);
      subcostalOverride = THREE.MathUtils.lerp(nominalSubcostal, waistClamp, 0.55);
      umbilicusOverride = THREE.MathUtils.lerp(nominalUmbilicus, subcostalOverride - 0.045, 0.45);
    }

    if (j.pelvis || j.spine) {
      zTorsoMid = (j.pelvis || j.spine).z;
    }

    if (state.validatedBoneCount >= 6 && usedSkelTorso) {
      const prefix = state.rigTopology?.usedTopology ? 'Topology' : 'Skeleton';
      state.calibBadgeText = `${prefix} + Mesh Fit (${state.validatedBoneCount} ข้อต่อ)`;
    } else if (sil && sil.validCount >= 8 && (sil.detectedNeckY || sil.detectedCrotchY)) {
      state.calibBadgeText = `${preset.label} • Auto Silhouette`;
    } else {
      state.calibBadgeText = preset.label;
    }
  }

  // Keep limb joints and torsoHalfWidth measured from skeleton + chest silhouette
  if (state.hasManualCalib) {
    const kneeY = avgY(j.calfL, j.calfR);
    if (kneeY !== null) yKnee = THREE.MathUtils.clamp(kneeY, 0.36, 0.66);
    const footY = avgY(j.footL, j.footR);
    if (footY !== null) yAnkle = THREE.MathUtils.clamp(footY, 0.04, 0.24);
  }

  const midChestProbeY = THREE.MathUtils.lerp(yNeckBase, yPubis, planes.midChest);
  const chestSlice = getTorsoMetricsAtY(sil, midChestProbeY, preset.torsoHalfWidth, zTorsoMid);
  let shoulderHalfWidth = preset.torsoHalfWidth * 1.25;
  if (j.upperArmL && j.upperArmR) {
    const rawShoulderHalf = Math.abs(j.upperArmL.x - j.upperArmR.x) * 0.5;
    shoulderHalfWidth = THREE.MathUtils.clamp(rawShoulderHalf, 0.115, 0.24);
    const armHalf = rawShoulderHalf * 0.78;
    const blended = sil?.validCount >= 5 ? THREE.MathUtils.lerp(armHalf, chestSlice.halfWidth, 0.5) : armHalf;
    torsoHalfWidth = THREE.MathUtils.clamp(blended, 0.095, 0.18);
  } else if (sil?.validCount >= 5) {
    torsoHalfWidth = THREE.MathUtils.clamp(chestSlice.halfWidth, 0.095, 0.18);
    shoulderHalfWidth = torsoHalfWidth * 1.22;
  }

  // Chin position: fixed improper * 0.51 bug -> exact lerp!
  const headY = j.head ? j.head.y : null;
  const yChin = THREE.MathUtils.clamp(
    headY ? THREE.MathUtils.lerp(yNeckBase, headY, 0.46) : yNeckBase + 0.08,
    yNeckBase + 0.05,
    1.62
  );

  const torsoSpan = THREE.MathUtils.clamp(yNeckBase - yPubis, 0.32, 0.70);
  const finalPubis = yNeckBase - torsoSpan;
  const finalCrotch = Math.min(yCrotch, finalPubis - 0.032);

  // Convert overrides into normalized fractions [0..1] along torsoSpan
  const toFrac = (val, fallback) =>
    val !== null ? THREE.MathUtils.clamp((yNeckBase - val) / torsoSpan, 0.05, 0.95) : fallback;

  const fXiphoid = toFrac(xiphoidOverride, planes.xiphoid);
  const fSubcostal = toFrac(subcostalOverride, Math.max(fXiphoid + 0.14, planes.subcostal));
  const fUmbilicus = toFrac(umbilicusOverride, Math.max(fSubcostal + 0.06, planes.umbilicus));
  const fIntertubercular = toFrac(intertubercularOverride, Math.max(fUmbilicus + 0.08, planes.intertubercular));

  state.baseAnchors = {
    yHeadTop: 1.75,
    yChin,
    yNeckBase,
    yPubis: finalPubis,
    yCrotch: finalCrotch,
    yKnee,
    yAnkle,
    torsoSpan,
    torsoHalfWidth,
    shoulderHalfWidth,
    zTorsoMid,
    planeFracs: {
      clavicle: Math.min(0.05, fXiphoid * 0.10),
      sternalAngle: fXiphoid * 0.33,
      midChest: fXiphoid * 0.72,
      xiphoid: fXiphoid,
      subcostal: fSubcostal,
      umbilicus: fUmbilicus,
      intertubercular: fIntertubercular,
      pubis: 1.0,
    },
  };

  applyOffsetsAndRebuild();
}

export function applyOffsetsAndRebuild() {
  if (!state.baseAnchors) return;
  const b = state.baseAnchors;
  const dy = state.yOffset;
  const sc = state.torsoScale;
  const pf = b.planeFracs;

  const midTorso = (b.yNeckBase + b.yPubis) * 0.5;
  const halfSpan = THREE.MathUtils.clamp((b.torsoSpan * sc) * 0.5, 0.16, 0.38);
  const yNeckBase = midTorso + halfSpan + dy;
  const torsoSpan = halfSpan * 2;
  const planeY = (f) => yNeckBase - f * torsoSpan;

  const yPubis = planeY(pf.pubis);
  const yCrotch = yPubis - 0.040;
  const yChin = THREE.MathUtils.clamp(b.yChin + dy, yNeckBase + 0.05, 1.64);

  state.anchors = {
    yHeadTop: 1.75 + dy,
    yChin,
    yNeckBase,
    yClavicle: planeY(pf.clavicle),
    ySternalAngle: planeY(pf.sternalAngle),
    yMidChest: planeY(pf.midChest),
    yXiphoid: planeY(pf.xiphoid),
    ySubcostal: planeY(pf.subcostal),
    yUmbilicus: planeY(pf.umbilicus),
    yIntertubercular: planeY(pf.intertubercular),
    yPubis,
    yCrotch,
    yKnee: b.yKnee + dy,
    yAnkle: b.yAnkle + dy,
    torsoSpan,
    torsoHalfWidth: b.torsoHalfWidth,
    shoulderHalfWidth: b.shoulderHalfWidth ?? b.torsoHalfWidth * 1.22,
    zTorsoMid: b.zTorsoMid,
  };

  const statusEl = document.getElementById('calib-status');
  if (statusEl) statusEl.textContent = state.calibBadgeText;

  rebuildVisualGuides();
  buildSurfaceLandmarks();
  updateInternalOrgansTransform();
  if (onCalibrationChangedCb) onCalibrationChangedCb();
  requestRender('calib-rebuild');
}

export function persistCurrentCalibration() {
  const calibKey = state.currentCalibKey || state.currentModelName;
  if (!calibKey) return;
  saveModelCalibration(calibKey, {
    presetKey: state.presetKey,
    hasManualCalib: state.hasManualCalib,
    manualCalibMode: state.manualCalibMode,
    manualPoints: { ...state.manualPoints },
    yOffset: state.yOffset,
    torsoScale: state.torsoScale,
  });
}

/**
 * Draws torso-hugging 3D horizontal plane rings (Neck, SternalAngle, Xiphoid, Umbilicus, Pubis)
 * PLUS anterior midline & Mid-Clavicular vertical abdominal grid lines!
 */
export function rebuildVisualGuides() {
  if (!guideGroup) return;
  while (guideGroup.children.length > 0) {
    const ch = guideGroup.children[0];
    ch.geometry?.dispose();
    ch.material?.dispose();
    guideGroup.remove(ch);
  }
  if (!getActiveModelGroup()) {
    requestRender('guides-clear');
    return;
  }

  const a = state.anchors;
  const rings = [
    { y: a.yNeckBase, color: 0x38bdf8, op: 0.90 },
    { y: a.ySternalAngle, color: 0xe4e4e7, op: 0.45 },
    { y: a.yXiphoid, color: 0xf43f5e, op: 0.90 },
    { y: a.yUmbilicus, color: 0xf59e0b, op: 0.90 },
    { y: a.yPubis, color: 0x34d399, op: 0.90 },
  ];

  rings.forEach(({ y, color, op }) => {
    const m = getTorsoMetricsAtY(state.silhouetteProfile, y, a.torsoHalfWidth, a.zTorsoMid);
    const rx = m.halfWidth * 1.04;
    const rz = Math.max(0.055, (m.frontZ - m.backZ) * 0.54);
    const pts = [];
    const segs = 56;
    for (let i = 0; i <= segs; i++) {
      const th = (i / segs) * Math.PI * 2;
      pts.push(new THREE.Vector3(m.centerX + Math.cos(th) * rx, y, m.centerZ + Math.sin(th) * rz));
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color, transparent: true, opacity: op }));
    guideGroup.add(line);
  });

  // Anterior Vertical Clinical Grid (Midline + Right/Left Mid-Clavicular Lines from Xiphoid to Pubis)
  const vNormXs = [-0.34, 0, 0.34];
  const steps = 12;
  vNormXs.forEach((nx) => {
    const pts = [];
    for (let i = 0; i <= steps; i++) {
      const y = THREE.MathUtils.lerp(a.yXiphoid, a.yPubis, i / steps);
      const m = getTorsoMetricsAtY(state.silhouetteProfile, y, a.torsoHalfWidth, a.zTorsoMid);
      const x = m.centerX + nx * m.halfWidth;
      // Elliptical front surface depth at normalized X
      const rz = Math.max(0.055, (m.frontZ - m.backZ) * 0.52);
      const zCurve = Math.sqrt(Math.max(0.05, 1 - nx * nx)) * rz;
      pts.push(new THREE.Vector3(x, y, m.centerZ + zCurve + 0.004));
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const line = new THREE.Line(
      geo,
      new THREE.LineBasicMaterial({
        color: nx === 0 ? 0xfda4af : 0xfbbf24,
        transparent: true,
        opacity: nx === 0 ? 0.55 : 0.42,
      })
    );
    guideGroup.add(line);
  });

  guideGroup.visible = state.showGuides;
  requestRender('guides-rebuild');
}

export function startManualCalibration(mode = '2tap', onBeforeStart = null) {
  if (!getActiveModelGroup()) return false;
  if (onBeforeStart) onBeforeStart();

  state.manualCalibMode = mode;
  state.manualCalibStep = 1;
  state.manualPoints = { neckY: null, xiphoidY: null, umbilicusY: null, pubisY: null };
  clearTempCalibRing();

  const totalSteps = mode === '4tap' ? 4 : 2;
  document.getElementById('calib-step-badge').textContent = `ตั้งจุด ${totalSteps} คลิก • ขั้นตอน 1/${totalSteps}`;
  document.getElementById('calib-step-text').textContent = 'แตะที่ "ฐานคอ (แอ่งไหปลาร้า)" บนตัวโมเดล';
  document.getElementById('calib-banner').classList.remove('hidden');
  return true;
}

export function cancelManualCalibration(notifyFn = null) {
  state.manualCalibStep = 0;
  state.manualCalibMode = 'none';
  clearTempCalibRing();
  document.getElementById('calib-banner')?.classList.add('hidden');
  if (notifyFn) notifyFn('ยกเลิกการตั้งจุดแล้ว');
}

export function handleManualCalibrationTap(hitPoint, { showToast, setGuidesVisible }) {
  const mode = state.manualCalibMode;
  const total = mode === '4tap' ? 4 : 2;
  const step = state.manualCalibStep;

  if (step === 1) {
    state.manualPoints.neckY = THREE.MathUtils.clamp(hitPoint.y, 1.15, 1.60);
    showTempCalibRing(state.manualPoints.neckY, 0x38bdf8);
    state.manualCalibStep = 2;
    document.getElementById('calib-step-badge').textContent = `ตั้งจุด ${total} คลิก • ขั้นตอน 2/${total}`;
    if (mode === '4tap') {
      document.getElementById('calib-step-text').textContent = 'แตะที่ "ลิ้นปี่ (ใต้หน้าอกตรงกลาง)" บนตัวโมเดล';
      showToast('ล็อกฐานคอแล้ว — แตะจุดที่ 2 ที่ลิ้นปี่');
    } else {
      document.getElementById('calib-step-text').textContent = 'แตะที่ "หัวหน่าว / เหนือเป้ากางเกง" บนตัวโมเดล';
      showToast('ล็อกฐานคอแล้ว — แตะจุดที่ 2 ที่หัวหน่าว');
    }
    return;
  }

  if (mode === '4tap' && step === 2) {
    if (state.manualPoints.neckY - hitPoint.y < 0.08) {
      showToast('จุดลิ้นปี่ต้องอยู่ต่ำกว่าฐานคอ ลองแตะใหม่');
      return;
    }
    state.manualPoints.xiphoidY = hitPoint.y;
    showTempCalibRing(hitPoint.y, 0xf43f5e);
    state.manualCalibStep = 3;
    document.getElementById('calib-step-badge').textContent = 'ตั้งจุด 4 คลิก • ขั้นตอน 3/4';
    document.getElementById('calib-step-text').textContent = 'แตะที่ "สะดือ (กลางหน้าท้อง)" บนตัวโมเดล';
    showToast('ล็อกลิ้นปี่แล้ว — แตะจุดที่ 3 ที่สะดือ');
    return;
  }

  if (mode === '4tap' && step === 3) {
    if (state.manualPoints.xiphoidY - hitPoint.y < 0.05) {
      showToast('จุดสะดือต้องอยู่ต่ำกว่าลิ้นปี่ ลองแตะใหม่');
      return;
    }
    state.manualPoints.umbilicusY = hitPoint.y;
    showTempCalibRing(hitPoint.y, 0xf59e0b);
    state.manualCalibStep = 4;
    document.getElementById('calib-step-badge').textContent = 'ตั้งจุด 4 คลิก • ขั้นตอน 4/4';
    document.getElementById('calib-step-text').textContent = 'แตะที่ "หัวหน่าว / เหนือเป้ากางเกง" บนตัวโมเดล';
    showToast('ล็อกสะดือแล้ว — แตะจุดสุดท้ายที่หัวหน่าว');
    return;
  }

  // Final step (step === 2 in 2tap, or step === 4 in 4tap)
  const prevY = mode === '4tap' ? state.manualPoints.umbilicusY : state.manualPoints.neckY;
  const minDiff = mode === '4tap' ? 0.05 : 0.24;
  if (prevY - hitPoint.y < minDiff) {
    showToast('จุดหัวหน่าวต้องอยู่ต่ำกว่าจุดก่อนหน้า ลองแตะใหม่อีกครั้ง');
    return;
  }

  state.manualPoints.pubisY = THREE.MathUtils.clamp(hitPoint.y, 0.65, state.manualPoints.neckY - 0.30);
  state.hasManualCalib = true;
  state.manualCalibStep = 0;
  clearTempCalibRing();
  document.getElementById('calib-banner').classList.add('hidden');

  state.yOffset = 0;
  state.torsoScale = 1.0;
  const offsetSlider = document.getElementById('offset-slider');
  const scaleSlider = document.getElementById('scale-slider');
  if (offsetSlider) offsetSlider.value = '0';
  if (scaleSlider) scaleSlider.value = '1';
  const offsetVal = document.getElementById('offset-val');
  const scaleVal = document.getElementById('scale-val');
  if (offsetVal) offsetVal.textContent = '0.0 cm';
  if (scaleVal) scaleVal.textContent = '1.00×';

  computeBaseAnchors();
  persistCurrentCalibration();
  if (!state.showGuides && setGuidesVisible) {
    setGuidesVisible(true);
  }
  showToast(`ปรับเทียบ ${total} จุดสำเร็จและบันทึกไว้ให้โมเดลนี้แล้ว!`);
}
