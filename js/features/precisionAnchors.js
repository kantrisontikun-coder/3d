import { state } from '../state.js';
import { ANATOMY_ZONES } from '../data/anatomyZones.js';

const EYE_EXCLUDE_RE = /(?:^|[^a-z])(?:brow|eyebrow|lash|eyelash|lid|eyelid|patch|eyepatch|shadow|glass|glasses|visor|goggle|mask)(?=$|[^a-z])|眉|まつげ|睫|まぶた|瞼|眼帯|眼罩|眼镜|眼鏡/i;
const EYE_MATCH_RE = /(?:^|[^a-z])(?:eye|eyes|iris|pupil|eyeball|cornea|sclera|hitomi|eye_l|eye_r)(?=$|[^a-z])|目|眼|瞳|眼球|白目|黒目/i;

const HEADWEAR_HAIR_EXCLUDE_RE = /(?:^|[^a-z])(?:hair|bang|bangs|fringe|ponytail|twintail|braid|ahoge|tuft|sideburn|hat|cap|beret|helmet|hood|crown|tiara|ribbon|bow|hairpin|hairclip|headband|headpiece|glasses|visor|mask|eyepatch|earring|horn|halo|acc|accessory|cloth|dress|shirt|coat|jacket|scarf|collar|prop|weapon|wing)(?=$|[^a-z])|髪|髮|发|刘海|劉海|马尾|馬尾|帽|贝雷|貝雷|头饰|頭飾|发饰|發飾|眼镜|眼鏡|眼罩|眼帯|衣|服|裙|领|領/i;

const FACE_MATCH_RE = /(?:^|[^a-z])(?:face|head|facial|skin|cheek|nose|jaw|chin|body|torso)(?=$|[^a-z])|顔|臉|脸|面|肌|膚|肤|素体|頭|头/i;

const BONE_EXCLUDE_RE = /hair|cloth|skirt|dress|cape|ribbon|wing|breast|boob|twist|helper|pole|target|dummy|ik|ＩＫ|髪|スカート|リボン|捩|補助|操作中心|全ての親/i;

function normalizeName(raw = '') {
  return String(raw || '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/[_\-./\\|:]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isEyeMaterialOrMeshName(raw = '') {
  const s = normalizeName(raw);
  if (!s) return false;
  if (EYE_EXCLUDE_RE.test(s)) return false;
  return EYE_MATCH_RE.test(s);
}

export function isExcludedHeadwearOrHairName(raw = '') {
  const s = normalizeName(raw);
  if (!s) return false;
  return HEADWEAR_HAIR_EXCLUDE_RE.test(s);
}

export function isFaceMaterialOrMeshName(raw = '') {
  const s = normalizeName(raw);
  if (!s) return false;
  if (HEADWEAR_HAIR_EXCLUDE_RE.test(s)) return false;
  if (EYE_MATCH_RE.test(s) || EYE_EXCLUDE_RE.test(s)) return false;
  return FACE_MATCH_RE.test(s);
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function normalize3(v) {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

/**
 * Pure Eye-Anchored Face Ruler formula (immune to hats, hair buns, ahoge, or ears).
 * Uses `yEye` (Nasion / eye center) and `yChin` (face bottom / neck junction) to derive
 * medically scaled facial landmarks, strictly placing Forehead above eye level:
 *   yForehead in [yEye + 0.45 * faceUnit, yEye + 0.80 * faceUnit].
 */
export function computeFaceRuler({
  yEye = null,
  yChin = null,
  yHeadBone = null,
  yNeckBone = null,
  yNeckBase = 1.425,
  sourceHint = null,
} = {}) {
  let resolvedEye = Number.isFinite(yEye) ? yEye : null;
  let resolvedChin = Number.isFinite(yChin) ? yChin : null;
  let source = sourceHint || 'fallback';

  // Fallback 1: Skeleton Head & Neck bones (never relies on box.max.y of hat/hair!)
  if (resolvedEye === null) {
    if (Number.isFinite(yHeadBone) && Number.isFinite(yNeckBone)) {
      const neckToHead = Math.max(0.035, Math.min(0.11, yHeadBone - yNeckBone));
      resolvedChin = resolvedChin ?? clamp(lerp(yNeckBone, yHeadBone, 0.58), yNeckBase + 0.04, 1.62);
      resolvedEye = clamp(yHeadBone + Math.max(0.055, neckToHead * 1.15), resolvedChin + 0.055, 1.72);
      source = 'head_neck_bone';
    } else if (Number.isFinite(yHeadBone)) {
      resolvedChin = resolvedChin ?? clamp(yHeadBone - 0.02, yNeckBase + 0.04, 1.62);
      resolvedEye = clamp(yHeadBone + 0.068, resolvedChin + 0.055, 1.72);
      source = 'head_neck_bone';
    } else if (Number.isFinite(yNeckBone)) {
      resolvedChin = resolvedChin ?? clamp(yNeckBone + 0.055, yNeckBase + 0.04, 1.62);
      resolvedEye = clamp(resolvedChin + 0.095, resolvedChin + 0.055, 1.72);
      source = 'head_neck_bone';
    } else {
      resolvedChin = resolvedChin ?? clamp(yNeckBase + 0.075, 1.38, 1.60);
      resolvedEye = clamp(resolvedChin + 0.095, resolvedChin + 0.055, 1.72);
      source = 'fallback';
    }
  } else {
    if (resolvedChin === null) {
      if (Number.isFinite(yNeckBone)) {
        resolvedChin = clamp(lerp(yNeckBone, resolvedEye, 0.36), yNeckBase + 0.035, resolvedEye - 0.05);
      } else {
        resolvedChin = clamp(resolvedEye - 0.095, yNeckBase + 0.035, resolvedEye - 0.05);
      }
    }
    if (source === 'fallback') source = 'eye_mesh';
  }

  // Ensure yChin is strictly below yEye with realistic faceUnit [0.05m .. 0.19m]
  const rawUnit = resolvedEye - resolvedChin;
  const faceUnit = clamp(Math.max(0.05, rawUnit), 0.05, 0.19);
  if (rawUnit < 0.05) {
    resolvedChin = resolvedEye - faceUnit;
  }

  const yGlabella = resolvedEye + 0.14 * faceUnit;
  const yForeheadMin = resolvedEye + 0.45 * faceUnit;
  const yForeheadMax = resolvedEye + 0.80 * faceUnit;
  const yForehead = resolvedEye + 0.62 * faceUnit;
  const yVertex = resolvedEye + 1.02 * faceUnit;
  const yTemporal = resolvedEye + 0.22 * faceUnit;
  const yOccipital = resolvedEye + 0.08 * faceUnit;
  const yOrbit = resolvedEye;
  const yMaxilla = resolvedEye - 0.38 * faceUnit;
  const yMandible = resolvedChin + 0.18 * faceUnit;

  return {
    source,
    yEye: resolvedEye,
    yChin: resolvedChin,
    faceUnit,
    yGlabella,
    yForeheadMin,
    yForehead,
    yForeheadMax,
    yVertex,
    yTemporal,
    yOccipital,
    yOrbit,
    yMaxilla,
    yMandible,
  };
}

/**
 * Detects standardized limb/head bone roles across Mixamo, VRM, Unreal, Blender & converted MMD rigs.
 */
export function matchLimbBoneRole(rawName = '') {
  const s = String(rawName || '').trim();
  if (!s || BONE_EXCLUDE_RE.test(s)) return null;

  const hasLeft =
    /(?:^|[\s._:-])(l|left)(?:[\s._:-]|$)/i.test(s) ||
    /[._:-]l$/i.test(s) ||
    /^l[._:-]/i.test(s) ||
    /mixamorig\d*left/i.test(s) ||
    /Left(?=[A-Z0-9_.\s:-]|$)/.test(s) ||
    /j_bip_l|bip001[\s_-]?l\b/i.test(s) ||
    /左/.test(s);

  const hasRight =
    /(?:^|[\s._:-])(r|right)(?:[\s._:-]|$)/i.test(s) ||
    /[._:-]r$/i.test(s) ||
    /^r[._:-]/i.test(s) ||
    /mixamorig\d*right/i.test(s) ||
    /Right(?=[A-Z0-9_.\s:-]|$)/.test(s) ||
    /j_bip_r|bip001[\s_-]?r\b/i.test(s) ||
    /右/.test(s);

  const side = hasLeft && !hasRight ? 'L' : hasRight && !hasLeft ? 'R' : null;

  const clean = s
    .toLowerCase()
    .replace(/mixamorig\d*[:_]?/g, '')
    .replace(/j_bip_?/g, '')
    .replace(/bip001[\s_-]?/g, '')
    .replace(/cc_base_?/g, '')
    .replace(/(?:^|[\s._:-])(left|right|l|r)(?=[\s._:-]|$)/g, '')
    .replace(/^(left|right)/g, '')
    .replace(/(left|right)$/g, '')
    .replace(/[左|右]/g, '')
    .replace(/^[\s._:-]+|[\s._:-]+$/g, '');

  if (!side) {
    if (/^head$|頭部|頭|头/.test(clean)) return 'head';
    if (/^neck$|首|颈/.test(clean)) return 'neck';
    return null;
  }

  if (/clavicle|shoulder|collar|肩/.test(clean) && !/upper|arm/.test(clean)) return `clavicle${side}`;
  if (/upper[\s_-]?arm|uparm|^arm$|arm_01|腕/.test(clean) && !/fore|lower|elbow|hand|wrist/.test(clean)) {
    return `upperArm${side}`;
  }
  if (/fore[\s_-]?arm|lower[\s_-]?arm|elbow|ひじ|肘/.test(clean)) return `forearm${side}`;
  if (/^hand$|wrist|手首|手/.test(clean) && !/finger|thumb|index|middle|ring|pinky/.test(clean)) {
    return `hand${side}`;
  }
  if (/thigh|up[\s_-]?leg|upper[\s_-]?leg|^leg$|^足$|太もも/.test(clean) && !/lower|calf|shin|knee|foot|ankle/.test(clean)) {
    return `thigh${side}`;
  }
  if (/calf|shin|lower[\s_-]?leg|knee|ひざ|膝|すね/.test(clean)) return `shin${side}`;
  if (/^foot$|ankle|足首/.test(clean) && !/toe|tip|ball/.test(clean)) return `foot${side}`;

  return null;
}

/**
 * Pure Bone-Anchored Limb Point Calculator.
 * Computes exact anatomical target coordinates & outward directions directly along skeleton segments
 * so Deltoid, Biceps, Cubital Fossa, Radial Pulse, Femoral, and Patella stay accurate in A-pose or T-pose.
 */
export function computeBoneAnchoredLimbTarget(zoneId, limbBones = {}) {
  const uL = limbBones.upperArmL || null;
  const fL = limbBones.forearmL || null;
  const hL = limbBones.handL || null;
  const tL = limbBones.thighL || null;
  const sL = limbBones.shinL || limbBones.calfL || null;
  const ftL = limbBones.footL || null;

  const segPt = (a, b, t) => ({
    x: lerp(a.x, b.x, t),
    y: lerp(a.y, b.y, t),
    z: lerp(a.z, b.z, t),
  });

  // Compute outward lateral/superior direction perpendicular to the actual upper-arm axis (A-pose or T-pose safe!)
  const armOutDir = (a, b, zBias = 0.25) => {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    // Perpendicular pointing upward/outward on character's left (+X) arm
    const perpX = -dy;
    const perpY = dx;
    const sign = perpX >= 0 ? 1 : -1;
    return normalize3({ x: perpX * sign * 0.85 + 0.35, y: Math.abs(perpY) * 0.45 + 0.12, z: zBias });
  };

  switch (zoneId) {
    case 'shoulder_deltoid':
      if (uL && fL) {
        return {
          point: segPt(uL, fL, 0.18),
          outDir: armOutDir(uL, fL, 0.22),
          focusDist: 1.12,
        };
      }
      return null;
    case 'upper_arm_ant':
      if (uL && fL) {
        return { point: segPt(uL, fL, 0.50), outDir: normalize3({ x: 0.28, y: 0.05, z: 0.96 }), focusDist: 1.15 };
      }
      return null;
    case 'upper_arm_post':
      if (uL && fL) {
        return { point: segPt(uL, fL, 0.50), outDir: normalize3({ x: 0.28, y: 0.05, z: -0.96 }), focusDist: 1.15 };
      }
      return null;
    case 'cubital_fossa':
      if (fL && hL) {
        return { point: segPt(fL, hL, 0.04), outDir: normalize3({ x: 0.12, y: 0.04, z: 0.99 }), focusDist: 1.08 };
      }
      if (fL) {
        return { point: { ...fL }, outDir: normalize3({ x: 0.12, y: 0.04, z: 0.99 }), focusDist: 1.08 };
      }
      return null;
    case 'elbow_post':
      if (fL) {
        return { point: { ...fL }, outDir: normalize3({ x: 0.15, y: 0.02, z: -0.98 }), focusDist: 1.08 };
      }
      return null;
    case 'forearm':
      if (fL && hL) {
        return { point: segPt(fL, hL, 0.48), outDir: normalize3({ x: 0.20, y: 0.05, z: 0.97 }), focusDist: 1.12 };
      }
      return null;
    case 'wrist_hand':
      if (fL && hL) {
        return { point: segPt(fL, hL, 0.94), outDir: normalize3({ x: 0.18, y: 0.05, z: 0.98 }), focusDist: 1.05 };
      }
      if (hL) {
        return { point: { ...hL }, outDir: normalize3({ x: 0.18, y: 0.05, z: 0.98 }), focusDist: 1.05 };
      }
      return null;
    case 'inguinal_femoral':
      if (tL && sL) {
        return { point: segPt(tL, sL, 0.07), outDir: normalize3({ x: 0.05, y: 0.04, z: 0.99 }), focusDist: 1.18 };
      }
      return null;
    case 'thigh_ant':
      if (tL && sL) {
        return { point: segPt(tL, sL, 0.48), outDir: normalize3({ x: 0.05, y: 0.04, z: 0.99 }), focusDist: 1.28 };
      }
      return null;
    case 'thigh_lat':
      if (tL && sL) {
        return { point: segPt(tL, sL, 0.48), outDir: normalize3({ x: 0.98, y: 0.02, z: 0.18 }), focusDist: 1.28 };
      }
      return null;
    case 'thigh_post':
      if (tL && sL) {
        return { point: segPt(tL, sL, 0.48), outDir: normalize3({ x: 0.05, y: 0.02, z: -0.99 }), focusDist: 1.28 };
      }
      return null;
    case 'knee_ant':
      if (sL) {
        return { point: { ...sL }, outDir: normalize3({ x: 0.04, y: 0.04, z: 0.99 }), focusDist: 1.12 };
      }
      return null;
    case 'popliteal':
      if (sL) {
        return { point: { ...sL }, outDir: normalize3({ x: 0.04, y: 0.02, z: -0.99 }), focusDist: 1.12 };
      }
      return null;
    case 'shin_ant':
      if (sL && ftL) {
        return { point: segPt(sL, ftL, 0.48), outDir: normalize3({ x: 0.04, y: 0.04, z: 0.99 }), focusDist: 1.22 };
      }
      return null;
    case 'calf_post':
      if (sL && ftL) {
        return { point: segPt(sL, ftL, 0.45), outDir: normalize3({ x: 0.04, y: 0.02, z: -0.99 }), focusDist: 1.22 };
      }
      return null;
    case 'ankle_foot':
      if (ftL) {
        return { point: { ...ftL }, outDir: normalize3({ x: 0.04, y: 0.28, z: 0.96 }), focusDist: 1.10 };
      }
      return null;
    default:
      return null;
  }
}

function sampleMeshGroupYStats(mesh, allowedIndices = null, yFloor = 1.25) {
  const posAttr = mesh.geometry?.attributes?.position;
  if (!posAttr) return null;

  const isSkinned = Boolean(mesh.isSkinnedMesh && typeof mesh.getVertexPosition === 'function');
  const v = mesh.position.clone();
  const count = allowedIndices ? allowedIndices.length : posAttr.count;
  const stride = Math.max(1, Math.floor(count / 1200));

  let minY = Infinity;
  let maxY = -Infinity;
  let sumY = 0;
  let sumX = 0;
  let sumZ = 0;
  let n = 0;

  for (let idx = 0; idx < count; idx += stride) {
    const vi = allowedIndices ? allowedIndices[idx] : idx;
    if (isSkinned) mesh.getVertexPosition(vi, v);
    else v.fromBufferAttribute(posAttr, vi);
    v.applyMatrix4(mesh.matrixWorld);
    if (!Number.isFinite(v.y) || v.y < yFloor || v.y > 2.2) continue;
    if (v.y < minY) minY = v.y;
    if (v.y > maxY) maxY = v.y;
    sumY += v.y;
    sumX += v.x;
    sumZ += v.z;
    n++;
  }

  if (n < 3) return null;
  return { minY, maxY, avgY: sumY / n, avgX: sumX / n, avgZ: sumZ / n, count: n };
}

function collectGroupVertexIndices(geometry, materialIndex) {
  const groups = geometry?.groups;
  if (!groups || groups.length === 0) return null;
  const indexAttr = geometry.index;
  const indices = [];
  for (const g of groups) {
    if (g.materialIndex !== materialIndex) continue;
    const end = g.start + g.count;
    for (let i = g.start; i < end; i++) {
      indices.push(indexAttr ? indexAttr.getX(i) : i);
    }
  }
  return indices.length > 0 ? indices : null;
}

/**
 * Scans the active normalized 3D model to extract:
 * 1. Eye-Anchored Face Ruler (`yEye`, `yChin`, `faceUnit`, `yForehead`, etc.) excluding Hair/Hat/Accessories.
 * 2. Bone-Anchored Limb coordinates (Mixamo / VRM / Unreal / MMD rigs).
 * 3. Face-First mesh & material-slot lookup for accurate facial raycast projection.
 */
export function scanModelPrecisionAnchors(modelGroup) {
  const yNeckBase = state.anchors?.yNeckBase || 1.425;
  const limbBones = {};

  // 1. Collect skeleton bones (merging with already-validated state.joints)
  if (state.joints) {
    for (const [k, v] of Object.entries(state.joints)) {
      if (v && Number.isFinite(v.y)) {
        limbBones[k] = { x: v.x, y: v.y, z: v.z };
      }
    }
    if (limbBones.calfL && !limbBones.shinL) limbBones.shinL = limbBones.calfL;
    if (limbBones.calfR && !limbBones.shinR) limbBones.shinR = limbBones.calfR;
  }

  if (modelGroup) {
    modelGroup.updateMatrixWorld(true);
    const seenBones = new Set();
    const tmp = modelGroup.position.clone();
    modelGroup.traverse((obj) => {
      const registerBone = (b) => {
        if (!b || seenBones.has(b)) return;
        seenBones.add(b);
        const role = matchLimbBoneRole(b.name);
        if (!role || limbBones[role]) return;
        b.getWorldPosition(tmp);
        if (Number.isFinite(tmp.x) && Number.isFinite(tmp.y) && Number.isFinite(tmp.z)) {
          limbBones[role] = { x: tmp.x, y: tmp.y, z: tmp.z };
        }
      };
      if (obj.isBone) registerBone(obj);
      if (obj.isSkinnedMesh && obj.skeleton?.bones) {
        obj.skeleton.bones.forEach(registerBone);
      }
    });
  }

  // 2. Scan Eye & Face meshes / multi-material slots (strictly ignoring Hair/Hat/Accessories!)
  const yFloor = Math.max(1.15, yNeckBase - 0.04);
  let eyeWeightedY = 0;
  let eyeTotalN = 0;
  let eyeCenterX = 0;
  let eyeCenterZ = 0;
  let faceMinY = Infinity;
  let faceCenterX = 0;
  let faceCenterZ = 0;
  let faceTotalN = 0;

  const faceMeshSet = new Set();
  const faceSlotIndices = new Map(); // mesh.uuid -> Set<materialIndex>

  for (const mesh of state.allMeshes) {
    if (!mesh || !mesh.visible || !mesh.geometry) continue;
    const meshOverride = state.meshOverrides.get(mesh.uuid) || 'auto';
    if (meshOverride === 'hidden') continue;

    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const isMulti = Array.isArray(mesh.material) && mats.length > 1 && mesh.geometry.groups?.length > 0;

    if (isMulti) {
      mats.forEach((m, idx) => {
        if (!m || m.visible === false) return;
        const slotOv = state.materialOverrides.get(m) || 'auto';
        if (slotOv === 'hidden' || slotOv === 'hair' || slotOv === 'outer') return;
        const combo = `${m.name || ''}`;
        if (isExcludedHeadwearOrHairName(combo)) return;

        if (isEyeMaterialOrMeshName(combo)) {
          const idxs = collectGroupVertexIndices(mesh.geometry, idx);
          const st = sampleMeshGroupYStats(mesh, idxs, yFloor);
          if (st) {
            eyeWeightedY += st.avgY * st.count;
            eyeCenterX += st.avgX * st.count;
            eyeCenterZ += st.avgZ * st.count;
            eyeTotalN += st.count;
          }
        } else if (isFaceMaterialOrMeshName(combo)) {
          faceMeshSet.add(mesh);
          if (!faceSlotIndices.has(mesh.uuid)) faceSlotIndices.set(mesh.uuid, new Set());
          faceSlotIndices.get(mesh.uuid).add(idx);

          const idxs = collectGroupVertexIndices(mesh.geometry, idx);
          const st = sampleMeshGroupYStats(mesh, idxs, yFloor);
          if (st) {
            if (st.minY < faceMinY) faceMinY = st.minY;
            faceCenterX += st.avgX * st.count;
            faceCenterZ += st.avgZ * st.count;
            faceTotalN += st.count;
          }
        }
      });
    } else {
      const m0 = mats[0];
      const autoRole = state.meshRoleAuto.get(mesh.uuid) || 'auto';
      if (meshOverride === 'hair' || meshOverride === 'outer') continue;
      if (meshOverride === 'auto' && (autoRole === 'hair' || autoRole === 'outer')) continue;

      const combo = `${mesh.name || ''} ${m0?.name || ''}`;
      if (isExcludedHeadwearOrHairName(combo)) continue;

      if (isEyeMaterialOrMeshName(combo)) {
        const st = sampleMeshGroupYStats(mesh, null, yFloor);
        if (st) {
          eyeWeightedY += st.avgY * st.count;
          eyeCenterX += st.avgX * st.count;
          eyeCenterZ += st.avgZ * st.count;
          eyeTotalN += st.count;
        }
      } else if (isFaceMaterialOrMeshName(combo)) {
        faceMeshSet.add(mesh);
        const st = sampleMeshGroupYStats(mesh, null, yFloor);
        if (st) {
          if (st.minY < faceMinY) faceMinY = st.minY;
          faceCenterX += st.avgX * st.count;
          faceCenterZ += st.avgZ * st.count;
          faceTotalN += st.count;
        }
      }
    }
  }

  // Check if 7-Point Wizard saved an explicit Nasion (eye level) override in state.manualPoints
  const wizardNasionY = Number.isFinite(state.manualPoints?.nasionY) ? state.manualPoints.nasionY : null;
  const detectedEyeY = wizardNasionY !== null
    ? wizardNasionY
    : (eyeTotalN > 0 ? eyeWeightedY / eyeTotalN : null);

  const detectedChinY = Number.isFinite(faceMinY) && faceMinY > yNeckBase + 0.015 && faceMinY < (detectedEyeY ?? 1.72) - 0.035
    ? faceMinY
    : null;

  const faceRuler = computeFaceRuler({
    yEye: detectedEyeY,
    yChin: detectedChinY,
    yHeadBone: limbBones.head?.y ?? null,
    yNeckBone: limbBones.neck?.y ?? null,
    yNeckBase,
    sourceHint: wizardNasionY !== null ? 'wizard_nasion' : (eyeTotalN > 0 ? 'eye_mesh' : null),
  });

  const headCenterX = eyeTotalN > 0
    ? eyeCenterX / eyeTotalN
    : (faceTotalN > 0 ? faceCenterX / faceTotalN : (limbBones.head?.x ?? 0));
  const headCenterZ = eyeTotalN > 0
    ? eyeCenterZ / eyeTotalN
    : (faceTotalN > 0 ? faceCenterZ / faceTotalN : (limbBones.head?.z ?? state.anchors?.zTorsoMid ?? 0));

  const precision = {
    faceRuler,
    headCenterX,
    headCenterZ,
    limbBones,
    faceMeshes: Array.from(faceMeshSet),
    faceSlotIndices,
  };

  state.precisionAnchors = precision;
  return precision;
}

/**
 * Face-First Raycast helper: prioritizes pure Face/Skin meshes & material slots
 * (skipping Hair, Bangs, Hats, and Accessories) before falling back to body meshes.
 */
function faceFirstRaycast(
  origin,
  dir,
  fallbackPt,
  fallbackN,
  { THREE, intersectVisibleSurfaces, computeTrueSkinnedNormal, allowEyes = false }
) {
  const prec = state.precisionAnchors;
  const ray = new THREE.Raycaster(origin, dir.clone().normalize());

  const filterHitsForFace = (hits) => {
    for (const h of hits) {
      const m = h.object;
      if (!m || !m.visible) continue;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      const matIdx = h.face?.materialIndex ?? 0;
      const hitMat = mats[matIdx] || mats[0];

      // Skip Hair / Hat / Outer Accessories
      if (Array.isArray(m.material) && state.hasMultiMaterialSlots) {
        const effRole = state.materialRoleEffective.get(hitMat) || state.materialRoleAuto.get(hitMat) || 'auto';
        if (effRole === 'hair' || effRole === 'outer' || effRole === 'hidden') continue;
      } else {
        const ov = state.meshOverrides.get(m.uuid) || 'auto';
        const auto = state.meshRoleAuto.get(m.uuid) || 'auto';
        const eff = ov === 'auto' ? auto : ov;
        if (eff === 'hair' || eff === 'outer' || eff === 'hidden') continue;
      }

      const label = `${m.name || ''} ${hitMat?.name || ''}`;
      if (isExcludedHeadwearOrHairName(label)) continue;
      if (!allowEyes && isEyeMaterialOrMeshName(label)) continue;
      return h;
    }
    return null;
  };

  // Pass 1: Dedicated Face meshes
  const faceMeshes = (prec?.faceMeshes || []).filter((m) => m.visible);
  if (faceMeshes.length > 0) {
    const hits = intersectVisibleSurfaces(ray, faceMeshes);
    const cleanHit = filterHitsForFace(hits);
    if (cleanHit) {
      return {
        point: cleanHit.point.clone(),
        normal: computeTrueSkinnedNormal(cleanHit, origin),
      };
    }
  }

  // Pass 2: Inner body meshes filtered to exclude Hair/Hat/Accessories
  const innerMeshes = state.innerMeshes.filter((m) => m.visible);
  if (innerMeshes.length > 0) {
    const hits = intersectVisibleSurfaces(ray, innerMeshes);
    const cleanHit = filterHitsForFace(hits);
    if (cleanHit) {
      return {
        point: cleanHit.point.clone(),
        normal: computeTrueSkinnedNormal(cleanHit, origin),
      };
    }
  }

  // Pass 3: Fallback to any visible mesh
  const allVis = state.allMeshes.filter((m) => m.visible);
  if (allVis.length > 0) {
    const hits = intersectVisibleSurfaces(ray, allVis);
    if (hits.length > 0) {
      return {
        point: hits[0].point.clone(),
        normal: computeTrueSkinnedNormal(hits[0], origin),
      };
    }
  }

  return {
    point: fallbackPt.clone(),
    normal: fallbackN.clone().normalize(),
  };
}

/**
 * Precision 3D point resolver upgrading Head/Face zones (with Eye-Anchored Face Ruler + Face-First Raycast)
 * and Limb zones (with Bone-Anchored Skeleton segments), while falling back cleanly to base `resolveZone3DPoint`.
 */
export function resolvePrecisionZone3DPoint(
  zoneId,
  {
    THREE,
    baseResolveZone3DPoint,
    intersectVisibleSurfaces,
    computeTrueSkinnedNormal,
    getTorsoMetricsAtY,
    getActiveModelGroup,
  }
) {
  const info = ANATOMY_ZONES[zoneId];
  if (!info) return null;

  const modelGroup = getActiveModelGroup ? getActiveModelGroup() : null;
  if (!state.precisionAnchors && modelGroup) {
    scanModelPrecisionAnchors(modelGroup);
  }
  const prec = state.precisionAnchors;

  // 1. HEAD & FACE ZONES -> Eye-Anchored Face Ruler + Face-First Raycast (skips Hair/Bangs/Hat!)
  if (info.cat === 'head' && prec?.faceRuler) {
    const fr = prec.faceRuler;
    const cx = prec.headCenterX || 0;
    const cz = prec.headCenterZ || state.anchors?.zTorsoMid || 0;
    const halfHeadW = Math.max(0.055, fr.faceUnit * 0.68);

    let y = fr.yOrbit;
    let normX = 0;
    let dir = new THREE.Vector3(0, 0, -1); // Front ray (+Z -> -Z)
    let focusDist = 0.80;
    let allowEyes = false;

    switch (zoneId) {
      case 'cranium_frontal':
        y = fr.yForehead; // Strictly above eye line [yEye + 0.45..0.80 * faceUnit]
        normX = 0;
        dir = new THREE.Vector3(0, 0, -1);
        focusDist = 0.80;
        break;
      case 'cranium_vertex':
        y = fr.yVertex;
        normX = 0;
        dir = new THREE.Vector3(0, -1, 0.12).normalize();
        focusDist = 0.84;
        break;
      case 'cranium_temporal':
        y = fr.yTemporal;
        normX = 0.85;
        dir = new THREE.Vector3(-1, 0, 0);
        focusDist = 0.80;
        break;
      case 'cranium_occipital':
        y = fr.yOccipital;
        normX = 0;
        dir = new THREE.Vector3(0, 0, 1);
        focusDist = 0.84;
        break;
      case 'face_orbit':
        y = fr.yOrbit;
        normX = 0.36;
        dir = new THREE.Vector3(0, 0, -1);
        focusDist = 0.76;
        allowEyes = true;
        break;
      case 'face_maxilla':
        y = fr.yMaxilla;
        normX = 0.42;
        dir = new THREE.Vector3(0, 0, -1);
        focusDist = 0.76;
        break;
      case 'face_mandible':
        y = fr.yMandible;
        normX = 0;
        dir = new THREE.Vector3(0, 0, -1);
        focusDist = 0.76;
        break;
      default:
        break;
    }

    const x = cx + normX * halfHeadW;
    const origin = new THREE.Vector3(x - dir.x * 1.1, y - dir.y * 1.1, cz - dir.z * 1.1);
    const fbPt = new THREE.Vector3(x, y, cz + (dir.z < 0 ? 0.08 : dir.z > 0 ? -0.08 : 0));
    const hit = faceFirstRaycast(origin, dir, fbPt, dir.clone().negate(), {
      THREE,
      intersectVisibleSurfaces,
      computeTrueSkinnedNormal,
      allowEyes,
    });

    const target = hit.point.clone();
    let viewDir = new THREE.Vector3(0, 0.05, 1).normalize();
    if (info.view === 'back') viewDir = new THREE.Vector3(0, 0.06, -1).normalize();
    else if (info.view === 'left') viewDir = new THREE.Vector3(0.95, 0.06, 0.30).normalize();
    else if (info.view === 'top') viewDir = new THREE.Vector3(0, 0.78, 0.62).normalize();

    const camPos = target.clone().addScaledVector(viewDir, focusDist);
    camPos.y = Math.max(0.25, camPos.y);

    const relX = hit.point.x - cx;
    const orientText = info.view === 'back' ? 'ด้านหลัง' : info.view === 'left' ? 'ด้านข้าง' : info.view === 'top' ? 'ด้านบน' : 'ด้านหน้า';
    const sideLabel = Math.abs(relX) < halfHeadW * 0.28
      ? 'แนวกึ่งกลาง'
      : (relX < 0 ? 'ขวาของร่างกาย' : 'ซ้ายของร่างกาย');

    return {
      point: hit.point,
      normal: hit.normal,
      cameraPos: camPos,
      cameraTarget: target,
      orientText,
      sideLabel,
      precisionSource: fr.source,
    };
  }

  // 2. UPPER & LOWER LIMB ZONES -> Bone-Anchored Skeleton Segment Projection (A-pose & T-pose accurate!)
  if ((info.cat === 'upper_limb' || info.cat === 'lower_limb') && prec?.limbBones) {
    const limbTarget = computeBoneAnchoredLimbTarget(zoneId, prec.limbBones);
    if (limbTarget) {
      const basePt = new THREE.Vector3(limbTarget.point.x, limbTarget.point.y, limbTarget.point.z);
      const outVec = new THREE.Vector3(limbTarget.outDir.x, limbTarget.outDir.y, limbTarget.outDir.z).normalize();
      const origin = basePt.clone().addScaledVector(outVec, 0.65);

      const targetMeshes = state.innerMeshes.length > 0
        ? state.innerMeshes.filter((m) => m.visible)
        : state.allMeshes.filter((m) => m.visible);
      const ray = new THREE.Raycaster(origin, outVec.clone().negate());
      let hits = intersectVisibleSurfaces(ray, targetMeshes);
      if (hits.length === 0) {
        hits = intersectVisibleSurfaces(ray, state.allMeshes.filter((m) => m.visible));
      }

      const hitPt = hits.length > 0 ? hits[0].point.clone() : basePt;
      const hitNorm = hits.length > 0 ? computeTrueSkinnedNormal(hits[0], origin) : outVec.clone();
      const target = hitPt.clone();
      const camPos = target.clone().addScaledVector(outVec, limbTarget.focusDist);
      camPos.y = Math.max(0.25, camPos.y);

      const orientText = info.view === 'back' ? 'ด้านหลัง' : info.view === 'left' ? 'ด้านข้าง' : 'ด้านหน้า';
      const a = state.anchors;
      const m = getTorsoMetricsAtY ? getTorsoMetricsAtY(state.silhouetteProfile, hitPt.y, a.torsoHalfWidth, a.zTorsoMid) : { centerX: 0, halfWidth: 0.13 };
      const relX = hitPt.x - m.centerX;
      const sideLabel = Math.abs(relX) < m.halfWidth * 0.28
        ? 'แนวกึ่งกลาง'
        : (relX < 0 ? 'ขวาของร่างกาย' : 'ซ้ายของร่างกาย');

      return {
        point: hitPt,
        normal: hitNorm,
        cameraPos: camPos,
        cameraTarget: target,
        orientText,
        sideLabel,
        precisionSource: 'bone_anchored_limb',
      };
    }
  }

  // 3. Fallback to standard core resolver for torso / neck / unrigged limbs
  return baseResolveZone3DPoint ? baseResolveZone3DPoint(zoneId) : null;
}

let runtimeDeps = null;
let pinOverrideResolver = null;

/**
 * Configures Three.js & core engine helpers once during app bootstrap so
 * TOC, Quiz, Clinical Overlays, and Study Snapshot share one unified precision resolver.
 */
export function configurePrecisionResolver(deps) {
  runtimeDeps = deps;
}

/**
 * Extension hook for Phase 3 Per-Zone Pin Overrides (highest priority).
 */
export function registerPinOverrideResolver(fn) {
  pinOverrideResolver = fn;
}

/**
 * Applies Eye-Anchored Face Ruler (`yChin` & true skull `yVertex`) onto `state.anchors`
 * so direct finger taps on faces with tall hats/hair also classify accurately without touching core classifier math.
 */
export function syncPrecisionFaceToAnchors(modelGroup = null) {
  const grp = modelGroup || runtimeDeps?.getActiveModelGroup?.() || null;
  if (!grp) return null;
  const prec = scanModelPrecisionAnchors(grp);
  if (prec?.faceRuler && state.anchors) {
    state.anchors.yChin = prec.faceRuler.yChin;
    state.anchors.yHeadTop = prec.faceRuler.yVertex;
    state.anchors.yEye = prec.faceRuler.yEye;
    state.anchors.faceUnit = prec.faceRuler.faceUnit;
  }
  return prec;
}

/**
 * Unified 3D Zone Resolver Priority:
 * 1. Direct Per-Zone Pin Override (Phase 3 user-adjusted pin)
 * 2. Precision Anchors (Eye-Anchored Face Ruler + Face-First Raycast + Bone-Anchored Limbs)
 * 3. Standard Core `resolveZone3DPoint` fallback
 */
export function resolveSmartZone3DPoint(zoneId) {
  if (!zoneId) return null;

  if (pinOverrideResolver) {
    const overridden = pinOverrideResolver(zoneId);
    if (overridden) return overridden;
  }

  if (runtimeDeps) {
    return resolvePrecisionZone3DPoint(zoneId, runtimeDeps);
  }

  return null;
}

