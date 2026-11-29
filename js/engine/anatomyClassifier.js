import * as THREE from 'three';
import { state } from '../state.js';
import { ANATOMY_ZONES } from '../data/anatomyZones.js';
import { getTorsoMetricsAtY } from './silhouetteProfiler.js';
import { computeTrueSkinnedNormal, intersectVisibleSurfaces } from './raycastEngine.js';

export function pointToSegment(P, A, B) {
  const AB = B.clone().sub(A);
  const lenSq = AB.lengthSq();
  if (lenSq < 1e-8) return { dist: P.distanceTo(A), t: 0 };
  const t = THREE.MathUtils.clamp(P.clone().sub(A).dot(AB) / lenSq, 0, 1);
  const closest = A.clone().addScaledVector(AB, t);
  return { dist: P.distanceTo(closest), t };
}

function classifyByBoneGroup(boneInfo, worldPoint, worldNormal, isFront, isLateral, a, j, guard = {}) {
  if (!boneInfo || boneInfo.confidence < 0.54) return null;
  const grp = boneInfo.group;
  const y = worldPoint.y;

  const {
    inCalibratedTorsoBox = false,
    isOuterAccessory = false,
    relZ = 0,
    torsoHalfDepth = 0.075,
  } = guard;

  // Rule 1: Inside the calibrated torso core box, outer clothes/ornaments (peacock brooch, cape, shawl, puffy sleeves)
  // MUST NOT hijack chest/abdomen zones into limbs via skin weights!
  if (inCalibratedTorsoBox && isOuterAccessory) {
    return null;
  }

  // Rule 2: Even on inner skin, upperArm / clavicle weights inside the calibrated torso core belong to the thorax,
  // while forearm / hand are only allowed if visibly extended well in front of the torso wall (crossed arms).
  if (inCalibratedTorsoBox) {
    if (grp === 'upperArmL' || grp === 'upperArmR' || grp === 'clavicleL' || grp === 'clavicleR') {
      return null;
    }
    if ((grp === 'forearmL' || grp === 'forearmR' || grp === 'handL' || grp === 'handR') && relZ <= torsoHalfDepth + 0.045) {
      return null;
    }
  }

  // Hands & Feet are unambiguous outside torso box
  if (grp === 'handL' || grp === 'handR') {
    const sideLabel = grp === 'handR' ? 'ขวาของร่างกาย' : 'ซ้ายของร่างกาย';
    return { zone: 'wrist_hand', orientText: isFront ? 'ด้านหน้า' : 'ด้านหลัง', sideLabel, usedSkinWeight: true };
  }
  if (grp === 'footL' || grp === 'footR') {
    const sideLabel = grp === 'footR' ? 'ขวาของร่างกาย' : 'ซ้ายของร่างกาย';
    return { zone: 'ankle_foot', orientText: isFront ? 'ด้านหน้า' : 'ด้านหลัง', sideLabel, usedSkinWeight: true };
  }

  // Forearm
  if (grp === 'forearmL' || grp === 'forearmR') {
    const isRight = grp === 'forearmR';
    const sideLabel = isRight ? 'ขวาของร่างกาย' : 'ซ้ายของร่างกาย';
    const f = isRight ? j.forearmR : j.forearmL;
    const h = isRight ? j.handR : j.handL;
    const orientText = isLateral ? 'ด้านข้าง' : (isFront ? 'ด้านหน้า' : 'ด้านหลัง');
    if (f && h) {
      const { t } = pointToSegment(worldPoint, f, h);
      if (t < 0.16) return { zone: isFront ? 'cubital_fossa' : 'elbow_post', orientText, sideLabel, usedSkinWeight: true };
      if (t >= 0.80) return { zone: 'wrist_hand', orientText, sideLabel, usedSkinWeight: true };
    }
    return { zone: 'forearm', orientText, sideLabel, usedSkinWeight: true };
  }

  // Upper Arm
  if (grp === 'upperArmL' || grp === 'upperArmR') {
    const isRight = grp === 'upperArmR';
    const sideLabel = isRight ? 'ขวาของร่างกาย' : 'ซ้ายของร่างกาย';
    const u = isRight ? j.upperArmR : j.upperArmL;
    const f = isRight ? j.forearmR : j.forearmL;
    const orientText = isLateral ? 'ด้านข้าง' : (isFront ? 'ด้านหน้า' : 'ด้านหลัง');
    if (u && f) {
      const { t } = pointToSegment(worldPoint, u, f);
      if (t < 0.28) {
        const metrics = getTorsoMetricsAtY(state.silhouetteProfile, y, a.torsoHalfWidth, a.zTorsoMid);
        const absRelX = Math.abs(worldPoint.x - metrics.centerX);
        if (y < a.ySternalAngle - 0.01 && absRelX < metrics.halfWidth * 1.38 && worldNormal.y < -0.1) {
          return { zone: 'axilla', orientText: 'ด้านข้าง', sideLabel, usedSkinWeight: true };
        }
        return { zone: 'shoulder_deltoid', orientText, sideLabel, usedSkinWeight: true };
      }
      if (t >= 0.84) return { zone: isFront ? 'cubital_fossa' : 'elbow_post', orientText, sideLabel, usedSkinWeight: true };
      return { zone: isFront ? 'upper_arm_ant' : 'upper_arm_post', orientText, sideLabel, usedSkinWeight: true };
    }
    return { zone: isFront ? 'upper_arm_ant' : 'upper_arm_post', orientText, sideLabel, usedSkinWeight: true };
  }

  // Calf
  if (grp === 'calfL' || grp === 'calfR') {
    const isRight = grp === 'calfR';
    const sideLabel = isRight ? 'ขวาของร่างกาย' : 'ซ้ายของร่างกาย';
    const ca = isRight ? j.calfR : j.calfL;
    const fo = isRight ? j.footR : j.footL;
    const orientText = isLateral ? 'ด้านข้าง' : (isFront ? 'ด้านหน้า' : 'ด้านหลัง');
    if (ca && fo) {
      const { t } = pointToSegment(worldPoint, ca, fo);
      if (t < 0.16) return { zone: isFront ? 'knee_ant' : 'popliteal', orientText, sideLabel, usedSkinWeight: true };
      if (t >= 0.84) return { zone: 'ankle_foot', orientText, sideLabel, usedSkinWeight: true };
    }
    return { zone: isFront ? 'shin_ant' : 'calf_post', orientText, sideLabel, usedSkinWeight: true };
  }

  // Thigh (protect gluteal posterior region above gluteal fold!)
  if (grp === 'thighL' || grp === 'thighR') {
    if (!isFront && y >= a.yCrotch - 0.05) {
      return null; // Let posterior pelvis classify as gluteal / sacral
    }
    if (isFront && y >= a.yPubis - 0.025) {
      return null; // Let pelvis / inguinal handle above groin
    }
    const isRight = grp === 'thighR';
    const sideSign = isRight ? -1 : 1;
    const sideLabel = isRight ? 'ขวาของร่างกาย' : 'ซ้ายของร่างกาย';
    const th = isRight ? j.thighR : j.thighL;
    const ca = isRight ? j.calfR : j.calfL;
    const orientText = isLateral ? 'ด้านข้าง' : (isFront ? 'ด้านหน้า' : 'ด้านหลัง');
    if (th && ca) {
      const { t } = pointToSegment(worldPoint, th, ca);
      if (isFront && t < 0.16 && worldNormal.x * sideSign < 0.45) {
        return { zone: 'inguinal_femoral', orientText: 'ด้านหน้า', sideLabel, usedSkinWeight: true };
      }
      if (t >= 0.85) return { zone: isFront ? 'knee_ant' : 'popliteal', orientText, sideLabel, usedSkinWeight: true };
      if (worldNormal.x * sideSign > 0.52 && Math.abs(worldNormal.z) < 0.65) {
        return { zone: 'thigh_lat', orientText: 'ด้านข้าง', sideLabel, usedSkinWeight: true };
      }
      return { zone: isFront ? 'thigh_ant' : 'thigh_post', orientText, sideLabel, usedSkinWeight: true };
    }
  }

  return null;
}

/**
 * High-Precision 55-Zone Multi-Signal Surface Anatomy Classifier
 * Priority Hierarchy (v4):
 * (1) Calibrated Torso Core Box (x, y, z relative to yNeck..yPubis, real shoulder boundary, zTorsoMid)
 * (2) High-Confidence Limb Skin-Weight (outside torso box & non-accessory)
 * (3) Validated Skeleton Limb Segments + Geometric Fallback
 * (4) Calibrated Clinical Planes (Anterior / Lateral / Posterior)
 */
export function classifyTappedPoint(worldPoint, worldNormal, hitBoneInfo = null) {
  const a = state.anchors;
  const j = state.joints;
  const x = worldPoint.x;
  const y = worldPoint.y;

  const metrics = getTorsoMetricsAtY(state.silhouetteProfile, y, a.torsoHalfWidth, a.zTorsoMid);
  const relX = x - metrics.centerX;
  const absRelX = Math.abs(relX);
  const sliceHalfW = Math.max(0.055, Math.min(metrics.halfWidth, a.torsoHalfWidth * 1.25));
  const normX = relX / sliceHalfW;
  const absNormX = Math.abs(normX);
  const relZ = worldPoint.z - metrics.centerZ;
  const torsoHalfDepth = Math.max(0.055, Math.min(0.14, (metrics.frontZ - metrics.backZ) * 0.5));

  const isAnatRight = relX < 0; // Facing +Z => Anatomical Right = -X, Anatomical Left = +X
  const sideSign = isAnatRight ? -1 : 1;

  // Real arm boundary starts at the glenohumeral shoulder joint (never cutting into the chest!)
  const armGateHalfW = Math.max(sliceHalfW, a.torsoHalfWidth);
  const shoulderJoint = isAnatRight ? j.upperArmR : j.upperArmL;
  const shoulderJointAbsX = shoulderJoint ? Math.abs(shoulderJoint.x - metrics.centerX) : null;
  const fallbackShoulderX = Math.max(a.shoulderHalfWidth || (a.torsoHalfWidth * 1.22), armGateHalfW * 1.12);
  const realArmStartX = shoulderJointAbsX
    ? Math.max(shoulderJointAbsX * 0.96, armGateHalfW * 1.05)
    : fallbackShoulderX;

  const inCalibratedTorsoBox =
    y >= a.yPubis - 0.025 &&
    y <= a.yNeckBase + 0.015 &&
    absRelX <= realArmStartX * 0.96;

  // Anterior / Posterior / Lateral classification:
  // Calibrated relZ beats tilted accessory micro-normals on front/back of torso!
  const isFront = Math.abs(relZ) > torsoHalfDepth * 0.25
    ? relZ >= 0
    : (Math.abs(worldNormal.z) > 0.20 ? worldNormal.z >= 0 : relZ >= -0.004);

  // True Lateral requires BOTH outward X position near torso flank AND lateral normal (prevents chest brooches from triggering axilla/lateral!)
  const hasLateralNormal = Math.abs(worldNormal.x) > 0.56 && Math.abs(worldNormal.z) < 0.56;
  const atLateralFlank = absNormX >= 0.78 || (absNormX >= 0.68 && Math.abs(relZ) < torsoHalfDepth * 0.45);
  const isLateral = hasLateralNormal && (y >= a.yChin || atLateralFlank);

  const sideLabel = absNormX < 0.28
    ? 'แนวกึ่งกลาง'
    : (isAnatRight ? 'ขวาของร่างกาย' : 'ซ้ายของร่างกาย');
  const orientText = isLateral ? 'ด้านข้าง' : (isFront ? 'ด้านหน้า' : 'ด้านหลัง');

  // -------------------------------------------------------------------------
  // 0. HIGH-CONFIDENCE SKIN-WEIGHT LIMB SEPARATION (Guarded by Calibrated Torso Core)
  // -------------------------------------------------------------------------
  const boneClassified = classifyByBoneGroup(
    hitBoneInfo,
    worldPoint,
    worldNormal,
    isFront,
    isLateral,
    a,
    j,
    {
      inCalibratedTorsoBox,
      isOuterAccessory: Boolean(hitBoneInfo?.isOuterAccessory),
      relZ,
      torsoHalfDepth,
    }
  );
  if (boneClassified) {
    return boneClassified;
  }

  // -------------------------------------------------------------------------
  // A. HEAD & FACE (7 Zones — Strictly Above yChin)
  // -------------------------------------------------------------------------
  if (y >= a.yChin) {
    const headSpan = Math.max(0.15, a.yHeadTop - a.yChin);
    const hy = (y - a.yChin) / headSpan;

    if (hy >= 0.84 || (hy >= 0.76 && worldNormal.y > 0.55)) {
      return { zone: 'cranium_vertex', orientText: 'ด้านบน', sideLabel };
    }
    if (!isFront && !isLateral) {
      return { zone: 'cranium_occipital', orientText: 'ด้านหลัง', sideLabel };
    }
    if (isLateral && hy >= 0.34) {
      return { zone: 'cranium_temporal', orientText: 'ด้านข้าง', sideLabel };
    }
    if (hy >= 0.62) {
      return { zone: 'cranium_frontal', orientText: 'ด้านหน้า', sideLabel };
    }
    if (hy >= 0.43) {
      return { zone: 'face_orbit', orientText: 'ด้านหน้า', sideLabel };
    }
    if (hy >= 0.22) {
      return { zone: 'face_maxilla', orientText: isLateral ? 'ด้านข้าง' : 'ด้านหน้า', sideLabel };
    }
    return { zone: 'face_mandible', orientText: 'ด้านหน้า', sideLabel };
  }

  // -------------------------------------------------------------------------
  // B. NECK (5 Zones — Between yNeckBase and yChin)
  // -------------------------------------------------------------------------
  if (y >= a.yNeckBase) {
    const neckMetrics = getTorsoMetricsAtY(state.silhouetteProfile, (a.yNeckBase + a.yChin) * 0.5, 0.055, a.zTorsoMid);
    const neckRadius = THREE.MathUtils.clamp(neckMetrics.halfWidth, 0.042, 0.085);
    const neckRelX = Math.abs(x - neckMetrics.centerX);

    // Sloping lateral shoulders/trapezius edge at neck height
    if (neckRelX > Math.max(a.torsoHalfWidth * 0.96, neckRadius * 2.1)) {
      return { zone: 'shoulder_deltoid', orientText, sideLabel: isAnatRight ? 'ขวาของร่างกาย' : 'ซ้ายของร่างกาย' };
    }

    const neckFrac = (y - a.yNeckBase) / Math.max(0.03, a.yChin - a.yNeckBase);
    if (!isFront) {
      if (neckFrac > 0.64) {
        return { zone: 'neck_suboccipital', orientText: 'ด้านหลัง', sideLabel };
      }
      return { zone: 'neck_posterior', orientText: 'ด้านหลัง', sideLabel };
    }
    if (neckFrac < 0.32 && neckRelX >= neckRadius * 0.66) {
      return { zone: 'neck_supraclavicular', orientText: 'ด้านหน้า', sideLabel };
    }
    if (neckRelX >= neckRadius * 0.48 || isLateral) {
      return { zone: 'neck_carotid', orientText: isLateral ? 'ด้านข้าง' : 'ด้านหน้า', sideLabel };
    }
    return { zone: 'neck_thyroid', orientText: 'ด้านหน้า', sideLabel: 'แนวกึ่งกลาง' };
  }

  // -------------------------------------------------------------------------
  // C. UPPER LIMB — Validated Bone Segments + Geometric Fallback (Strictly outside realArmStartX!)
  // -------------------------------------------------------------------------
  const spineTop = new THREE.Vector3(metrics.centerX, a.yNeckBase, metrics.centerZ);
  const spineBot = new THREE.Vector3(metrics.centerX, a.yPubis, metrics.centerZ);
  const distToSpine = pointToSegment(worldPoint, spineTop, spineBot).dist;

  if (absRelX > realArmStartX && y > a.yKnee + 0.14) {
    const armSide = isAnatRight ? 'ขวาของร่างกาย' : 'ซ้ายของร่างกาย';

    const armChains = [
      { u: j.upperArmL, f: j.forearmL, h: j.handL, tip: j.handTipL },
      { u: j.upperArmR, f: j.forearmR, h: j.handR, tip: j.handTipR },
    ];
    let bestArm = null;
    for (const ch of armChains) {
      if (!ch.u || !ch.f) continue;
      const segs = [
        { kind: 'upper', info: pointToSegment(worldPoint, ch.u, ch.f), maxR: 0.12 },
        ch.h ? { kind: 'forearm', info: pointToSegment(worldPoint, ch.f, ch.h), maxR: 0.10 } : null,
        (ch.h && ch.tip) ? { kind: 'hand', info: pointToSegment(worldPoint, ch.h, ch.tip), maxR: 0.095 } : null,
      ].filter(Boolean);
      for (const s of segs) {
        if (s.info.dist < s.maxR && (!bestArm || s.info.dist < bestArm.info.dist)) {
          bestArm = s;
        }
      }
    }

    if (bestArm && bestArm.info.dist < distToSpine) {
      const t = bestArm.info.t;
      if (bestArm.kind === 'upper') {
        if (t < 0.28 && y < a.ySternalAngle - 0.01 && absRelX < realArmStartX * 1.28) {
          return { zone: 'axilla', orientText, sideLabel: armSide };
        }
        if (t < 0.28) return { zone: 'shoulder_deltoid', orientText, sideLabel: armSide };
        if (t >= 0.80) return { zone: isFront ? 'cubital_fossa' : 'elbow_post', orientText, sideLabel: armSide };
        return { zone: isFront ? 'upper_arm_ant' : 'upper_arm_post', orientText, sideLabel: armSide };
      }
      if (bestArm.kind === 'forearm') {
        if (t < 0.20) return { zone: isFront ? 'cubital_fossa' : 'elbow_post', orientText, sideLabel: armSide };
        if (t >= 0.78) return { zone: 'wrist_hand', orientText, sideLabel: armSide };
        return { zone: 'forearm', orientText, sideLabel: armSide };
      }
      return { zone: 'wrist_hand', orientText, sideLabel: armSide };
    }

    // Geometric fallback for unrigged models (strictly outside torso/hips width!)
    if (!bestArm && absRelX > armGateHalfW * 1.24 && y >= a.yCrotch - 0.05) {
      if (y >= a.ySternalAngle && absRelX < a.torsoHalfWidth * 1.65) {
        return { zone: 'shoulder_deltoid', orientText, sideLabel: armSide };
      }
      if (y >= a.yMidChest && absRelX < a.torsoHalfWidth * 1.48) {
        return { zone: 'axilla', orientText, sideLabel: armSide };
      }
      if (y >= a.ySubcostal && absRelX < a.torsoHalfWidth * 2.35) {
        return { zone: isFront ? 'upper_arm_ant' : 'upper_arm_post', orientText, sideLabel: armSide };
      }
      if (absRelX < a.torsoHalfWidth * 2.65 && y >= a.yUmbilicus - 0.04) {
        return { zone: isFront ? 'cubital_fossa' : 'elbow_post', orientText, sideLabel: armSide };
      }
      if (absRelX < a.torsoHalfWidth * 3.55) {
        return { zone: 'forearm', orientText, sideLabel: armSide };
      }
      return { zone: 'wrist_hand', orientText, sideLabel: armSide };
    }
  }

  // -------------------------------------------------------------------------
  // D. LOWER LIMB (9 Zones — Protect Posterior Gluteal Fold above yCrotch - 0.05)
  // -------------------------------------------------------------------------
  const isGlutealFoldZone = !isFront && y >= a.yCrotch - 0.048 && absNormX <= 1.18;
  if (y < a.yCrotch && !isGlutealFoldZone) {
    const legSide = isAnatRight ? 'ขวาของร่างกาย' : 'ซ้ายของร่างกาย';

    const legChains = [
      { sign: 1, th: j.thighL, ca: j.calfL, fo: j.footL, tip: j.footTipL },
      { sign: -1, th: j.thighR, ca: j.calfR, fo: j.footR, tip: j.footTipR },
    ];
    let bestLeg = null;
    for (const ch of legChains) {
      if (!ch.th || !ch.ca) continue;
      const segs = [
        { kind: 'thigh', info: pointToSegment(worldPoint, ch.th, ch.ca), maxR: 0.16, sign: ch.sign },
        ch.fo ? { kind: 'calf', info: pointToSegment(worldPoint, ch.ca, ch.fo), maxR: 0.13, sign: ch.sign } : null,
        (ch.fo && ch.tip) ? { kind: 'foot', info: pointToSegment(worldPoint, ch.fo, ch.tip), maxR: 0.12, sign: ch.sign } : null,
      ].filter(Boolean);
      for (const s of segs) {
        if (s.info.dist < s.maxR && (!bestLeg || s.info.dist < bestLeg.info.dist)) {
          bestLeg = s;
        }
      }
    }

    if (bestLeg) {
      const t = bestLeg.info.t;
      if (bestLeg.kind === 'thigh') {
        if (isFront && t < 0.16 && worldNormal.x * bestLeg.sign < 0.45) {
          return { zone: 'inguinal_femoral', orientText: 'ด้านหน้า', sideLabel: legSide };
        }
        if (t >= 0.85) return { zone: isFront ? 'knee_ant' : 'popliteal', orientText, sideLabel: legSide };
        if (worldNormal.x * bestLeg.sign > 0.54 && Math.abs(worldNormal.z) < 0.62) {
          return { zone: 'thigh_lat', orientText: 'ด้านข้าง', sideLabel: legSide };
        }
        return { zone: isFront ? 'thigh_ant' : 'thigh_post', orientText, sideLabel: legSide };
      }
      if (bestLeg.kind === 'calf') {
        if (t < 0.16) return { zone: isFront ? 'knee_ant' : 'popliteal', orientText, sideLabel: legSide };
        if (t >= 0.85) return { zone: 'ankle_foot', orientText, sideLabel: legSide };
        return { zone: isFront ? 'shin_ant' : 'calf_post', orientText, sideLabel: legSide };
      }
      return { zone: 'ankle_foot', orientText, sideLabel: legSide };
    }

    // Geometric fallback for unrigged lower limbs
    if (y <= a.yAnkle + 0.045) return { zone: 'ankle_foot', orientText, sideLabel: legSide };
    if (y < a.yKnee - 0.055) return { zone: isFront ? 'shin_ant' : 'calf_post', orientText, sideLabel: legSide };
    if (y <= a.yKnee + 0.06) return { zone: isFront ? 'knee_ant' : 'popliteal', orientText, sideLabel: legSide };
    if (isFront && y >= a.yCrotch - 0.06) return { zone: 'inguinal_femoral', orientText: 'ด้านหน้า', sideLabel: legSide };
    if (worldNormal.x * sideSign > 0.54 && Math.abs(worldNormal.z) < 0.62) {
      return { zone: 'thigh_lat', orientText: 'ด้านข้าง', sideLabel: legSide };
    }
    return { zone: isFront ? 'thigh_ant' : 'thigh_post', orientText, sideLabel: legSide };
  }

  // -------------------------------------------------------------------------
  // E. TORSO — ANTERIOR & LATERAL (9 Thorax + 9 Abdomen = 18 Zones)
  // -------------------------------------------------------------------------
  if (isFront || isLateral) {
    // Lateral Thoracic Wall (between Xiphoid and Clavicle)
    if (isLateral && y >= a.yXiphoid - 0.01 && y < a.yClavicle) {
      if (y >= a.yMidChest + 0.02) {
        return { zone: 'axilla', orientText: 'ด้านข้าง', sideLabel };
      }
      return { zone: 'chest_lateral', orientText: 'ด้านข้าง', sideLabel };
    }

    // 1. Clavicular / Suprasternal Notch
    const yClavSplit = THREE.MathUtils.lerp(a.yClavicle, a.ySternalAngle, 0.30);
    if (y >= yClavSplit) {
      if (absNormX >= 0.52 && y >= a.yClavicle - 0.005) {
        return { zone: 'neck_supraclavicular', orientText: 'ด้านหน้า', sideLabel };
      }
      return { zone: 'clavicular_suprasternal', orientText: 'ด้านหน้า', sideLabel };
    }

    // 2. Upper Thorax: Sternal Angle T4, Aortic (2nd R ICS), Pulmonic (2nd L ICS), Right/Left Upper Lungs
    // FIXED: proper lerp instead of broken (a+b)*0.52!
    const yUpperChestSplit = THREE.MathUtils.lerp(a.ySternalAngle, a.yMidChest, 0.62);
    if (y >= yUpperChestSplit) {
      if (absNormX < 0.24) {
        return { zone: 'sternal_angle', orientText: 'ด้านหน้า', sideLabel: 'แนวกึ่งกลาง' };
      }
      if (absNormX < 0.56) {
        return {
          zone: isAnatRight ? 'heart_aortic' : 'heart_pulmonic',
          orientText: 'ด้านหน้า',
          sideLabel,
        };
      }
      if (absNormX > 0.90) {
        return { zone: 'chest_lateral', orientText: 'ด้านข้าง', sideLabel };
      }
      return {
        zone: isAnatRight ? 'chest_right_lung' : 'chest_left_lung',
        orientText: 'ด้านหน้า',
        sideLabel,
      };
    }

    // 3. Lower Thorax: Tricuspid/Erb's, Mitral/PMI, Right Anterior Lung, Lateral Chest
    if (y >= a.yXiphoid) {
      if (absNormX > 0.90) {
        return { zone: 'chest_lateral', orientText: 'ด้านข้าง', sideLabel };
      }
      if (isAnatRight) {
        if (absNormX < 0.22) {
          return { zone: 'heart_tricuspid', orientText: 'ด้านหน้า', sideLabel: 'แนวกึ่งกลาง' };
        }
        return { zone: 'chest_right_lung', orientText: 'ด้านหน้า', sideLabel };
      }
      if (absNormX < 0.36) {
        return {
          zone: 'heart_tricuspid',
          orientText: 'ด้านหน้า',
          sideLabel: absNormX < 0.16 ? 'แนวกึ่งกลาง' : 'ซ้ายของร่างกาย',
        };
      }
      return { zone: 'heart_mitral', orientText: 'ด้านหน้า', sideLabel: 'ซ้ายของร่างกาย' };
    }

    // 4. Upper Abdomen (3 Zones): Epigastric / Right Hypochondriac / Left Hypochondriac
    const abdMidNorm = 0.34;
    if (y >= a.ySubcostal) {
      if (absNormX < abdMidNorm) return { zone: 'epigastric', orientText: 'ด้านหน้า', sideLabel: 'แนวกึ่งกลาง' };
      return { zone: isAnatRight ? 'right_hypochondriac' : 'left_hypochondriac', orientText, sideLabel };
    }

    // 5. Middle Abdomen (3 Zones): Umbilical / Right Lumbar / Left Lumbar
    if (y >= a.yIntertubercular) {
      if (absNormX < abdMidNorm) return { zone: 'umbilical', orientText: 'ด้านหน้า', sideLabel: 'แนวกึ่งกลาง' };
      return { zone: isAnatRight ? 'right_lumbar' : 'left_lumbar', orientText, sideLabel };
    }

    // 6. Lower Abdomen / Pelvis (3 Zones): Hypogastric / Right Iliac (RLQ) / Left Iliac (LLQ)
    if (y >= a.yPubis - 0.012) {
      if (absNormX < abdMidNorm) return { zone: 'hypogastric', orientText: 'ด้านหน้า', sideLabel: 'แนวกึ่งกลาง' };
      return { zone: isAnatRight ? 'right_iliac' : 'left_iliac', orientText, sideLabel };
    }

    return { zone: 'inguinal_femoral', orientText: 'ด้านหน้า', sideLabel };
  }

  // -------------------------------------------------------------------------
  // F. TORSO — POSTERIOR (8 Zones)
  // -------------------------------------------------------------------------
  if (y >= a.yXiphoid) {
    if (absNormX < 0.30) {
      return { zone: 'back_interscapular', orientText: 'ด้านหลัง', sideLabel: 'แนวกึ่งกลาง' };
    }
    return { zone: 'back_scapular', orientText: 'ด้านหลัง', sideLabel };
  }

  if (y >= a.ySubcostal + 0.015) {
    return { zone: 'back_lung_base', orientText: 'ด้านหลัง', sideLabel };
  }

  // Lumbar spine (L1–L5) vs CVA (12th rib/flank kidneys)
  const yLumbarSacralSplit = THREE.MathUtils.lerp(a.yIntertubercular, a.yPubis, 0.38);
  if (y >= yLumbarSacralSplit) {
    if (absNormX < 0.30) {
      return { zone: 'back_lumbar', orientText: 'ด้านหลัง', sideLabel: 'แนวกึ่งกลาง' };
    }
    if (y >= a.yIntertubercular - 0.025) {
      return { zone: isAnatRight ? 'cva_right' : 'cva_left', orientText: 'ด้านหลัง', sideLabel };
    }
    return { zone: 'gluteal', orientText: 'ด้านหลัง', sideLabel };
  }

  if (absNormX < 0.28) {
    return { zone: 'back_sacral', orientText: 'ด้านหลัง', sideLabel: 'แนวกึ่งกลาง' };
  }
  return { zone: 'gluteal', orientText: 'ด้านหลัง', sideLabel };
}

/**
 * Resolves the exact 3D surface point, outward normal, and ideal camera focus
 * for ANY of the 55 anatomy zones (used by Atlas, Landmarks, and Quiz Show Answer).
 */
export function resolveZone3DPoint(zoneId) {
  const a = state.anchors;
  const j = state.joints;
  const info = ANATOMY_ZONES[zoneId];
  if (!info) return null;

  const targetMeshes = state.innerMeshes.length > 0
    ? state.innerMeshes.filter((m) => m.visible)
    : state.allMeshes.filter((m) => m.visible);
  const fallbackMeshes = state.allMeshes.filter((m) => m.visible);

  const probeRay = new THREE.Raycaster();
  const raycastSurface = (origin, dir, fallbackPt, fallbackN) => {
    probeRay.set(origin, dir.clone().normalize());
    let hits = intersectVisibleSurfaces(probeRay, targetMeshes);
    if (hits.length === 0 && fallbackMeshes.length > 0) {
      hits = intersectVisibleSurfaces(probeRay, fallbackMeshes);
    }
    if (hits.length > 0) {
      return {
        point: hits[0].point.clone(),
        normal: computeTrueSkinnedNormal(hits[0], origin),
      };
    }
    return {
      point: fallbackPt.clone(),
      normal: fallbackN.clone().normalize(),
    };
  };

  // Helper for torso/head/neck slice raycast
  const torsoSurface = (y, normX, dirVec) => {
    const m = getTorsoMetricsAtY(state.silhouetteProfile, y, a.torsoHalfWidth, a.zTorsoMid);
    const x = m.centerX + normX * m.halfWidth;
    const d = dirVec.clone().normalize();
    const origin = new THREE.Vector3(x - d.x * 1.4, y - d.y * 1.4, m.centerZ - d.z * 1.4);
    const fbPt = new THREE.Vector3(
      x + d.x * 0.08,
      y,
      m.centerZ + (d.z < 0 ? 0.085 : d.z > 0 ? -0.085 : 0)
    );
    return raycastSurface(origin, d, fbPt, d.clone().negate());
  };

  // Helper for bone segment midpoint raycast
  const limbSurface = (pA, pB, t, outDir, fbPt) => {
    const base = (pA && pB) ? new THREE.Vector3().lerpVectors(pA, pB, t) : fbPt.clone();
    const d = outDir.clone().normalize();
    const origin = base.clone().addScaledVector(d, 0.75);
    return raycastSurface(origin, d.clone().negate(), base, d);
  };

  const FRONT = new THREE.Vector3(0, 0, -1); // Ray from +Z toward -Z
  const BACK = new THREE.Vector3(0, 0, 1);   // Ray from -Z toward +Z
  const LEFT = new THREE.Vector3(-1, 0, 0);  // Ray from +X toward -X (character's Left)
  const TOP = new THREE.Vector3(0, -1, 0.15);

  let hit;
  let focusDist = 1.35;

  switch (zoneId) {
    // HEAD & FACE
    case 'cranium_vertex':
      hit = torsoSurface(a.yHeadTop - 0.02, 0, TOP);
      focusDist = 0.85;
      break;
    case 'cranium_frontal':
      hit = torsoSurface(THREE.MathUtils.lerp(a.yChin, a.yHeadTop, 0.72), 0, FRONT);
      focusDist = 0.82;
      break;
    case 'cranium_temporal':
      hit = torsoSurface(THREE.MathUtils.lerp(a.yChin, a.yHeadTop, 0.56), 0.7, LEFT);
      focusDist = 0.82;
      break;
    case 'cranium_occipital':
      hit = torsoSurface(THREE.MathUtils.lerp(a.yChin, a.yHeadTop, 0.50), 0, BACK);
      focusDist = 0.85;
      break;
    case 'face_orbit':
      hit = torsoSurface(THREE.MathUtils.lerp(a.yChin, a.yHeadTop, 0.51), 0.25, FRONT);
      focusDist = 0.78;
      break;
    case 'face_maxilla':
      hit = torsoSurface(THREE.MathUtils.lerp(a.yChin, a.yHeadTop, 0.32), 0.30, FRONT);
      focusDist = 0.78;
      break;
    case 'face_mandible':
      hit = torsoSurface(THREE.MathUtils.lerp(a.yChin, a.yHeadTop, 0.11), 0, FRONT);
      focusDist = 0.78;
      break;

    // NECK
    case 'neck_thyroid':
      hit = torsoSurface(THREE.MathUtils.lerp(a.yNeckBase, a.yChin, 0.50), 0, FRONT);
      focusDist = 0.88;
      break;
    case 'neck_carotid':
      hit = torsoSurface(THREE.MathUtils.lerp(a.yNeckBase, a.yChin, 0.52), 0.65, new THREE.Vector3(-0.7, 0, -0.7));
      focusDist = 0.88;
      break;
    case 'neck_supraclavicular':
      hit = torsoSurface(a.yNeckBase + 0.01, 0.72, FRONT);
      focusDist = 0.95;
      break;
    case 'neck_posterior':
      hit = torsoSurface(THREE.MathUtils.lerp(a.yNeckBase, a.yChin, 0.38), 0, BACK);
      focusDist = 0.90;
      break;
    case 'neck_suboccipital':
      hit = torsoSurface(THREE.MathUtils.lerp(a.yNeckBase, a.yChin, 0.80), 0, BACK);
      focusDist = 0.88;
      break;

    // THORAX
    case 'clavicular_suprasternal':
      hit = torsoSurface(a.yClavicle, 0, FRONT);
      focusDist = 1.05;
      break;
    case 'sternal_angle':
      hit = torsoSurface(a.ySternalAngle, 0, FRONT);
      focusDist = 1.05;
      break;
    case 'heart_aortic':
      hit = torsoSurface(a.ySternalAngle - 0.01, -0.36, FRONT);
      focusDist = 1.05;
      break;
    case 'heart_pulmonic':
      hit = torsoSurface(a.ySternalAngle - 0.01, 0.36, FRONT);
      focusDist = 1.05;
      break;
    case 'heart_tricuspid':
      hit = torsoSurface(THREE.MathUtils.lerp(a.yMidChest, a.yXiphoid, 0.55), 0.16, FRONT);
      focusDist = 1.05;
      break;
    case 'heart_mitral':
      hit = torsoSurface(THREE.MathUtils.lerp(a.yMidChest, a.yXiphoid, 0.62), 0.56, FRONT);
      focusDist = 1.05;
      break;
    case 'chest_right_lung':
      hit = torsoSurface(a.yMidChest, -0.48, FRONT);
      focusDist = 1.15;
      break;
    case 'chest_left_lung':
      hit = torsoSurface(THREE.MathUtils.lerp(a.ySternalAngle, a.yMidChest, 0.35), 0.56, FRONT);
      focusDist = 1.15;
      break;
    case 'chest_lateral': {
      const ly = THREE.MathUtils.lerp(a.yMidChest, a.yXiphoid, 0.65);
      const lm = getTorsoMetricsAtY(state.silhouetteProfile, ly, a.torsoHalfWidth, a.zTorsoMid);
      const origin = new THREE.Vector3(lm.centerX + lm.halfWidth + 0.045, ly, lm.centerZ + 0.01);
      const targetPt = new THREE.Vector3(lm.centerX, ly, lm.centerZ);
      hit = raycastSurface(origin, targetPt.clone().sub(origin), new THREE.Vector3(lm.centerX + lm.halfWidth, ly, lm.centerZ), new THREE.Vector3(1, 0, 0));
      focusDist = 1.25;
      break;
    }

    // ABDOMEN
    case 'epigastric':
      hit = torsoSurface(THREE.MathUtils.lerp(a.yXiphoid, a.ySubcostal, 0.48), 0, FRONT);
      focusDist = 1.15;
      break;
    case 'right_hypochondriac':
      hit = torsoSurface(THREE.MathUtils.lerp(a.yXiphoid, a.ySubcostal, 0.50), -0.60, FRONT);
      focusDist = 1.15;
      break;
    case 'left_hypochondriac':
      hit = torsoSurface(THREE.MathUtils.lerp(a.yXiphoid, a.ySubcostal, 0.50), 0.60, FRONT);
      focusDist = 1.15;
      break;
    case 'umbilical':
      hit = torsoSurface(a.yUmbilicus, 0, FRONT);
      focusDist = 1.15;
      break;
    case 'right_lumbar':
      hit = torsoSurface(a.yUmbilicus, -0.62, FRONT);
      focusDist = 1.15;
      break;
    case 'left_lumbar':
      hit = torsoSurface(a.yUmbilicus, 0.62, FRONT);
      focusDist = 1.15;
      break;
    case 'hypogastric':
      hit = torsoSurface(THREE.MathUtils.lerp(a.yIntertubercular, a.yPubis, 0.56), 0, FRONT);
      focusDist = 1.15;
      break;
    case 'right_iliac':
      hit = torsoSurface(THREE.MathUtils.lerp(a.yIntertubercular, a.yPubis, 0.52), -0.58, FRONT);
      focusDist = 1.15;
      break;
    case 'left_iliac':
      hit = torsoSurface(THREE.MathUtils.lerp(a.yIntertubercular, a.yPubis, 0.52), 0.58, FRONT);
      focusDist = 1.15;
      break;

    // BACK
    case 'back_interscapular':
      hit = torsoSurface(THREE.MathUtils.lerp(a.ySternalAngle, a.yMidChest, 0.5), 0, BACK);
      focusDist = 1.25;
      break;
    case 'back_scapular':
      hit = torsoSurface(THREE.MathUtils.lerp(a.ySternalAngle, a.yMidChest, 0.6), -0.56, BACK);
      focusDist = 1.25;
      break;
    case 'back_lung_base':
      hit = torsoSurface(THREE.MathUtils.lerp(a.yXiphoid, a.ySubcostal, 0.5), 0.45, BACK);
      focusDist = 1.25;
      break;
    case 'cva_right':
      hit = torsoSurface(THREE.MathUtils.lerp(a.ySubcostal, a.yIntertubercular, 0.50), -0.50, BACK);
      focusDist = 1.25;
      break;
    case 'cva_left':
      hit = torsoSurface(THREE.MathUtils.lerp(a.ySubcostal, a.yIntertubercular, 0.50), 0.50, BACK);
      focusDist = 1.25;
      break;
    case 'back_lumbar':
      hit = torsoSurface(a.yIntertubercular, 0, BACK);
      focusDist = 1.25;
      break;
    case 'back_sacral':
      hit = torsoSurface(THREE.MathUtils.lerp(a.yIntertubercular, a.yPubis, 0.68), 0, BACK);
      focusDist = 1.25;
      break;
    case 'gluteal':
      hit = torsoSurface(a.yPubis - 0.015, -0.56, BACK);
      focusDist = 1.25;
      break;

    // UPPER LIMB (default Left arm = +X side)
    case 'shoulder_deltoid':
      hit = limbSurface(j.upperArmL, j.forearmL, 0.14, new THREE.Vector3(1, 0.15, 0.25), new THREE.Vector3(a.torsoHalfWidth * 1.4, a.yClavicle - 0.04, a.zTorsoMid));
      focusDist = 1.20;
      break;
    case 'axilla': {
      const ay = THREE.MathUtils.lerp(a.ySternalAngle, a.yMidChest, 0.52);
      const am = getTorsoMetricsAtY(state.silhouetteProfile, ay, a.torsoHalfWidth, a.zTorsoMid);
      const origin = new THREE.Vector3(am.centerX + am.halfWidth + 0.04, ay, am.centerZ + 0.01);
      const targetPt = new THREE.Vector3(am.centerX, ay, am.centerZ);
      hit = raycastSurface(origin, targetPt.clone().sub(origin), new THREE.Vector3(am.centerX + am.halfWidth, ay, am.centerZ), new THREE.Vector3(0.98, 0, 0.15));
      focusDist = 1.20;
      break;
    }
    case 'upper_arm_ant':
      hit = limbSurface(j.upperArmL, j.forearmL, 0.52, new THREE.Vector3(0.3, 0, 1), new THREE.Vector3(a.torsoHalfWidth * 1.85, a.yMidChest, a.zTorsoMid));
      focusDist = 1.20;
      break;
    case 'upper_arm_post':
      hit = limbSurface(j.upperArmL, j.forearmL, 0.52, new THREE.Vector3(0.3, 0, -1), new THREE.Vector3(a.torsoHalfWidth * 1.85, a.yMidChest, a.zTorsoMid));
      focusDist = 1.20;
      break;
    case 'cubital_fossa':
      hit = limbSurface(j.forearmL, j.handL, 0.04, new THREE.Vector3(0, 0, 1), new THREE.Vector3(a.torsoHalfWidth * 2.25, a.ySubcostal, a.zTorsoMid));
      focusDist = 1.15;
      break;
    case 'elbow_post':
      hit = limbSurface(j.forearmL, j.handL, 0.04, new THREE.Vector3(0, 0, -1), new THREE.Vector3(a.torsoHalfWidth * 2.25, a.ySubcostal, a.zTorsoMid));
      focusDist = 1.15;
      break;
    case 'forearm':
      hit = limbSurface(j.forearmL, j.handL, 0.48, new THREE.Vector3(0.2, 0, 1), new THREE.Vector3(a.torsoHalfWidth * 2.75, a.yIntertubercular, a.zTorsoMid));
      focusDist = 1.20;
      break;
    case 'wrist_hand':
      hit = limbSurface(j.handL, j.handTipL, 0.25, new THREE.Vector3(0.2, 0, 1), new THREE.Vector3(a.torsoHalfWidth * 3.25, a.yPubis, a.zTorsoMid));
      focusDist = 1.15;
      break;

    // LOWER LIMB (default Left leg = +X side)
    case 'inguinal_femoral':
      hit = limbSurface(j.thighL, j.calfL, 0.08, new THREE.Vector3(0, 0, 1), new THREE.Vector3(0.08, a.yPubis - 0.02, a.zTorsoMid));
      focusDist = 1.25;
      break;
    case 'thigh_ant':
      hit = limbSurface(j.thighL, j.calfL, 0.48, new THREE.Vector3(0, 0, 1), new THREE.Vector3(0.09, THREE.MathUtils.lerp(a.yCrotch, a.yKnee, 0.5), a.zTorsoMid));
      focusDist = 1.35;
      break;
    case 'thigh_lat':
      hit = limbSurface(j.thighL, j.calfL, 0.48, new THREE.Vector3(1, 0, 0.1), new THREE.Vector3(0.14, THREE.MathUtils.lerp(a.yCrotch, a.yKnee, 0.5), a.zTorsoMid));
      focusDist = 1.35;
      break;
    case 'thigh_post':
      hit = limbSurface(j.thighL, j.calfL, 0.50, new THREE.Vector3(0, 0, -1), new THREE.Vector3(0.09, THREE.MathUtils.lerp(a.yCrotch, a.yKnee, 0.5), a.zTorsoMid));
      focusDist = 1.35;
      break;
    case 'knee_ant':
      hit = limbSurface(j.thighL, j.calfL, 0.96, new THREE.Vector3(0, 0, 1), new THREE.Vector3(0.085, a.yKnee, a.zTorsoMid));
      focusDist = 1.20;
      break;
    case 'popliteal':
      hit = limbSurface(j.thighL, j.calfL, 0.96, new THREE.Vector3(0, 0, -1), new THREE.Vector3(0.085, a.yKnee, a.zTorsoMid));
      focusDist = 1.20;
      break;
    case 'shin_ant':
      hit = limbSurface(j.calfL, j.footL, 0.48, new THREE.Vector3(0, 0, 1), new THREE.Vector3(0.085, THREE.MathUtils.lerp(a.yKnee, a.yAnkle, 0.48), a.zTorsoMid));
      focusDist = 1.30;
      break;
    case 'calf_post':
      hit = limbSurface(j.calfL, j.footL, 0.45, new THREE.Vector3(0, 0, -1), new THREE.Vector3(0.085, THREE.MathUtils.lerp(a.yKnee, a.yAnkle, 0.45), a.zTorsoMid));
      focusDist = 1.30;
      break;
    case 'ankle_foot':
      hit = limbSurface(j.calfL, j.footL, 0.96, new THREE.Vector3(0, 0.25, 1), new THREE.Vector3(0.085, a.yAnkle * 0.5, a.zTorsoMid + 0.04));
      focusDist = 1.15;
      break;
    default:
      hit = torsoSurface(a.yUmbilicus, 0, FRONT);
  }

  // Compute ideal camera position facing the zone's surface normal
  const target = hit.point.clone();
  let viewDir = hit.normal.clone();
  if (info.view === 'back') viewDir = new THREE.Vector3(0, 0.06, -1).normalize();
  else if (info.view === 'front') viewDir = new THREE.Vector3(0, 0.06, 1).normalize();
  else if (info.view === 'left') viewDir = new THREE.Vector3(0.95, 0.08, 0.30).normalize();
  else if (info.view === 'top') viewDir = new THREE.Vector3(0, 0.75, 0.66).normalize();

  const camPos = target.clone().addScaledVector(viewDir, focusDist);
  camPos.y = Math.max(0.25, camPos.y);

  const hitMetrics = getTorsoMetricsAtY(state.silhouetteProfile, hit.point.y, a.torsoHalfWidth, a.zTorsoMid);
  const relHitX = hit.point.x - hitMetrics.centerX;
  const orientText = info.view === 'back' ? 'ด้านหลัง' : info.view === 'left' ? 'ด้านข้าง' : info.view === 'top' ? 'ด้านบน' : 'ด้านหน้า';
  const sideLabel = Math.abs(relHitX) < hitMetrics.halfWidth * 0.28
    ? 'แนวกึ่งกลาง'
    : (relHitX < 0 ? 'ขวาของร่างกาย' : 'ซ้ายของร่างกาย');

  return {
    point: hit.point,
    normal: hit.normal,
    cameraPos: camPos,
    cameraTarget: target,
    orientText,
    sideLabel,
  };
}
