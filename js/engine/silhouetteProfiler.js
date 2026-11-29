import * as THREE from 'three';
import { state } from '../state.js';

const SLICE_STEP = 0.025; // 2.5 cm slices
const Y_MIN = 0.72;
const Y_MAX = 1.72;

function getDominantVertexTag(mesh, vertIdx, boneGroupMap) {
  if (!mesh.isSkinnedMesh || !mesh.skeleton || boneGroupMap.size === 0) return null;
  const si = mesh.geometry?.attributes?.skinIndex;
  const sw = mesh.geometry?.attributes?.skinWeight;
  if (!si || !sw) return null;

  const bones = mesh.skeleton.bones;
  const accum = {};
  const idxArr = [si.getX(vertIdx), si.getY(vertIdx), si.getZ(vertIdx), si.getW(vertIdx)];
  const wgtArr = [sw.getX(vertIdx), sw.getY(vertIdx), sw.getZ(vertIdx), sw.getW(vertIdx)];

  for (let k = 0; k < 4; k++) {
    const w = wgtArr[k];
    if (w <= 0.01) continue;
    const bone = bones[idxArr[k]];
    if (!bone) continue;
    const grp = boneGroupMap.get(bone.uuid);
    if (!grp) continue;
    accum[grp] = (accum[grp] || 0) + w;
  }

  let bestGrp = null;
  let bestW = 0;
  for (const [g, w] of Object.entries(accum)) {
    if (w > bestW) {
      bestW = w;
      bestGrp = g;
    }
  }
  return bestW >= 0.35 ? bestGrp : null;
}

function isArmGroup(tag) {
  return tag && (tag.startsWith('upperArm') || tag.startsWith('forearm') || tag.startsWith('hand'));
}

function isLegGroup(tag) {
  return tag && (tag.startsWith('thigh') || tag.startsWith('calf') || tag.startsWith('foot'));
}

/**
 * Extracts central connected cluster around X near 0, stripping detached arms.
 */
function extractCentralCluster(pts) {
  if (pts.length < 4) return pts;
  const sorted = [...pts].sort((a, b) => a.x - b.x);
  // Find vertex closest to x = 0 as seed
  let seedIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < sorted.length; i++) {
    const d = Math.abs(sorted[i].x);
    if (d < bestDist) {
      bestDist = d;
      seedIdx = i;
    }
  }
  // Only accept seed if reasonably near midline
  if (bestDist > 0.12) return pts;

  const GAP = 0.042;
  let left = seedIdx;
  while (left > 0 && (Math.abs(sorted[left - 1].x) <= 0.075 || sorted[left].x - sorted[left - 1].x <= GAP)) {
    left--;
  }
  let right = seedIdx;
  while (right < sorted.length - 1 && (Math.abs(sorted[right + 1].x) <= 0.075 || sorted[right + 1].x - sorted[right].x <= GAP)) {
    right++;
  }
  return sorted.slice(left, right + 1);
}

function getProfileVertexList(mesh) {
  const mats = mesh.material;
  const groups = mesh.geometry?.groups;
  if (!Array.isArray(mats) || mats.length <= 1 || !groups || groups.length === 0 || !state.hasMultiMaterialSlots) {
    return null;
  }
  const indexAttr = mesh.geometry.index;
  const innerSet = new Set();
  const nonOuterSet = new Set();

  for (const g of groups) {
    const mat = mats[g.materialIndex];
    if (!mat) continue;
    const role = state.materialRoleEffective.get(mat) || state.materialRoleAuto.get(mat) || 'auto';
    if (role === 'outer' || role === 'hidden') continue;
    const target = role === 'inner' ? innerSet : nonOuterSet;
    const end = g.start + g.count;
    for (let j = g.start; j < end; j++) {
      target.add(indexAttr ? indexAttr.getX(j) : j);
    }
  }
  if (innerSet.size >= 150) return Array.from(innerSet);
  if (nonOuterSet.size >= 150) return Array.from(nonOuterSet);
  if (innerSet.size > 0) return Array.from(innerSet);
  return null;
}

/**
 * Builds a 3D cross-sectional torso & neck silhouette profile from posed mesh vertices.
 */
export function buildSilhouetteProfile(targetMeshes, boneGroupMap, fallbackHalfWidth = 0.132, fallbackZ = 0) {
  const numSlices = Math.floor((Y_MAX - Y_MIN) / SLICE_STEP) + 1;
  const bins = Array.from({ length: numSlices }, (_, idx) => ({
    y: Y_MIN + idx * SLICE_STEP,
    torsoPts: [],
    allNoArmPts: [],
  }));

  let totalVerts = 0;
  const meshData = targetMeshes.map((m) => {
    const posAttr = m.geometry?.attributes?.position;
    if (!posAttr) return { m, posAttr: null, allowed: null };
    const allowed = getProfileVertexList(m);
    totalVerts += allowed ? allowed.length : posAttr.count;
    return { m, posAttr, allowed };
  });
  const stride = Math.max(1, Math.floor(totalVerts / 24000));
  const v = new THREE.Vector3();

  for (const { m: mesh, posAttr, allowed } of meshData) {
    if (!posAttr) continue;
    const isSkinned = Boolean(mesh.isSkinnedMesh && typeof mesh.getVertexPosition === 'function');
    if (!isSkinned && /uarm|farm|hand|upperarm|forearm|shoulder/i.test(mesh.name || '')) {
      continue;
    }
    const hasWeights = isSkinned && boneGroupMap && boneGroupMap.size > 0;
    const len = allowed ? allowed.length : posAttr.count;

    for (let idx = 0; idx < len; idx += stride) {
      const i = allowed ? allowed[idx] : idx;
      if (isSkinned) {
        mesh.getVertexPosition(i, v);
      } else {
        v.fromBufferAttribute(posAttr, i);
      }
      v.applyMatrix4(mesh.matrixWorld);
      if (!Number.isFinite(v.y) || v.y < Y_MIN || v.y > Y_MAX) continue;

      const binIdx = Math.min(numSlices - 1, Math.max(0, Math.floor((v.y - Y_MIN) / SLICE_STEP)));
      const tag = hasWeights ? getDominantVertexTag(mesh, i, boneGroupMap) : null;

      if (isArmGroup(tag)) continue;

      const pt = { x: v.x, y: v.y, z: v.z, tag };
      bins[binIdx].allNoArmPts.push(pt);

      if (!tag || tag === 'torso' || tag === 'neck' || tag === 'head' || tag.startsWith('clavicle')) {
        if (hasWeights && !tag) {
          // Untagged vertices on rigged PMX are often cloth/skirt/hair physics bones; keep in fallback pool only
        } else {
          bins[binIdx].torsoPts.push(pt);
        }
      }
    }
  }

  const slices = [];
  for (const bin of bins) {
    // Prefer explicitly tagged torso/neck/head vertices, fallback to central gap-clustered pts
    const rawPool = bin.torsoPts.length >= 8 ? bin.torsoPts : bin.allNoArmPts;
    if (rawPool.length < 6) {
      slices.push({
        y: bin.y,
        valid: false,
        centerX: 0,
        centerZ: fallbackZ,
        halfWidth: fallbackHalfWidth,
        frontZ: fallbackZ + 0.08,
        backZ: fallbackZ - 0.08,
        hasCrotchGap: false,
      });
      continue;
    }

    const central = extractCentralCluster(rawPool);
    const xs = central.map((p) => p.x).sort((a, b) => a - b);
    const zs = central.map((p) => p.z).sort((a, b) => a - b);

    const minX = xs[Math.floor(xs.length * 0.03)];
    const maxX = xs[Math.min(xs.length - 1, Math.floor(xs.length * 0.97))];
    const minZ = zs[Math.floor(zs.length * 0.03)];
    const maxZ = zs[Math.min(zs.length - 1, Math.floor(zs.length * 0.97))];

    const centerX = (minX + maxX) * 0.5;
    const centerZ = (minZ + maxZ) * 0.5;
    const maxSliceW = bin.torsoPts.length >= 8 ? 0.21 : Math.min(0.20, fallbackHalfWidth * 1.45);
    const halfWidth = THREE.MathUtils.clamp((maxX - minX) * 0.5, 0.032, maxSliceW);

    // Check crotch gap in allNoArmPts (useful in [0.70, 0.96])
    let hasCrotchGap = false;
    if (bin.y >= 0.72 && bin.y <= 0.96 && bin.allNoArmPts.length >= 12) {
      const leftN = bin.allNoArmPts.filter((p) => p.x > 0.024 && p.x < 0.22).length;
      const rightN = bin.allNoArmPts.filter((p) => p.x < -0.024 && p.x > -0.22).length;
      const centerN = bin.allNoArmPts.filter((p) => Math.abs(p.x) <= 0.014).length;
      if (leftN >= 4 && rightN >= 4 && centerN <= 1) {
        hasCrotchGap = true;
      }
    }

    slices.push({
      y: bin.y,
      valid: true,
      centerX,
      centerZ,
      halfWidth,
      frontZ: maxZ,
      backZ: minZ,
      hasCrotchGap,
    });
  }

  // Smooth valid slices lightly across neighbors
  const validSlices = slices.filter((s) => s.valid);
  let detectedNeckY = null;
  let minNeckW = Infinity;
  let detectedWaistY = null;
  let minWaistW = Infinity;
  let detectedCrotchY = null;

  for (const s of slices) {
    if (s.valid && s.y >= 1.34 && s.y <= 1.54) {
      if (s.halfWidth < minNeckW) {
        minNeckW = s.halfWidth;
        detectedNeckY = s.y;
      }
    }
    if (s.valid && s.y >= 0.98 && s.y <= 1.24) {
      if (s.halfWidth < minWaistW) {
        minWaistW = s.halfWidth;
        detectedWaistY = s.y;
      }
    }
    if (s.hasCrotchGap && s.y >= 0.74 && s.y <= 0.94) {
      detectedCrotchY = Math.max(detectedCrotchY || 0, s.y + SLICE_STEP * 0.5);
    }
  }

  return {
    slices,
    validCount: validSlices.length,
    detectedNeckY,
    detectedWaistY,
    detectedCrotchY,
    fallbackHalfWidth,
    fallbackZ,
  };
}

/**
 * Smoothly queries measured torso centerX, centerZ, halfWidth, frontZ, backZ at any Y.
 */
export function getTorsoMetricsAtY(profile, y, fallbackHalfWidth = 0.132, fallbackZ = 0) {
  if (!profile || !profile.slices || profile.validCount < 3) {
    return {
      centerX: 0,
      centerZ: fallbackZ,
      halfWidth: fallbackHalfWidth,
      frontZ: fallbackZ + 0.08,
      backZ: fallbackZ - 0.08,
    };
  }

  const valid = profile.slices.filter((s) => s.valid && s.y >= 0.88);
  if (valid.length === 0) {
    return {
      centerX: 0,
      centerZ: fallbackZ,
      halfWidth: fallbackHalfWidth,
      frontZ: fallbackZ + 0.08,
      backZ: fallbackZ - 0.08,
    };
  }
  if (y <= valid[0].y) return valid[0];
  if (y >= valid[valid.length - 1].y) return valid[valid.length - 1];

  // Binary search / linear scan (only ~40 slices)
  for (let i = 0; i < valid.length - 1; i++) {
    const a = valid[i];
    const b = valid[i + 1];
    if (y >= a.y && y <= b.y) {
      const span = Math.max(1e-5, b.y - a.y);
      const t = (y - a.y) / span;
      return {
        centerX: THREE.MathUtils.lerp(a.centerX, b.centerX, t),
        centerZ: THREE.MathUtils.lerp(a.centerZ, b.centerZ, t),
        halfWidth: THREE.MathUtils.lerp(a.halfWidth, b.halfWidth, t),
        frontZ: THREE.MathUtils.lerp(a.frontZ, b.frontZ, t),
        backZ: THREE.MathUtils.lerp(a.backZ, b.backZ, t),
      };
    }
  }

  return {
    centerX: 0,
    centerZ: fallbackZ,
    halfWidth: fallbackHalfWidth,
    frontZ: fallbackZ + 0.08,
    backZ: fallbackZ - 0.08,
  };
}
