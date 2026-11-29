import * as THREE from 'three';
import { state } from '../state.js';
import { camera } from './sceneManager.js';

const raycaster = new THREE.Raycaster();

function getWorldTriangleVertices(obj, face, vA, vB, vC) {
  const posAttr = obj.geometry?.attributes?.position;
  if (!posAttr) return false;

  if (obj.isSkinnedMesh && typeof obj.getVertexPosition === 'function') {
    obj.getVertexPosition(face.a, vA);
    obj.getVertexPosition(face.b, vB);
    obj.getVertexPosition(face.c, vC);
  } else {
    vA.fromBufferAttribute(posAttr, face.a);
    vB.fromBufferAttribute(posAttr, face.b);
    vC.fromBufferAttribute(posAttr, face.c);
  }

  vA.applyMatrix4(obj.matrixWorld);
  vB.applyMatrix4(obj.matrixWorld);
  vC.applyMatrix4(obj.matrixWorld);
  return true;
}

/**
 * Computes raw outward triangle normal in world space from actual posed/skinned triangle vertices,
 * compensating for negative-determinant mirrored transforms so front/back sign stays accurate.
 */
function computeRawOutwardNormal(hit) {
  const obj = hit?.object;
  const face = hit?.face;
  if (!obj || !face) return null;

  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  if (!getWorldTriangleVertices(obj, face, vA, vB, vC)) return null;

  const ab = vB.clone().sub(vA);
  const ac = vC.clone().sub(vA);
  const n = new THREE.Vector3().crossVectors(ab, ac);
  if (n.lengthSq() < 1e-12) return null;
  n.normalize();

  // Negative-determinant mirror flips triangle winding order -> restore outward orientation
  if (obj.matrixWorld.determinant() < 0) {
    n.negate();
  }
  return n;
}

export function computeTrueSkinnedNormal(hit, cameraPos) {
  const raw = computeRawOutwardNormal(hit);
  const toCam = cameraPos.clone().sub(hit.point).normalize();
  if (raw) {
    const display = raw.clone();
    if (display.dot(toCam) < 0) display.negate();
    return display;
  }
  return toCam;
}

export function sampleHitBoneGroup(hit) {
  const obj = hit?.object;
  const face = hit?.face;
  if (!obj || !face || !obj.isSkinnedMesh || !obj.skeleton || state.boneGroupMap.size === 0) {
    return null;
  }
  const si = obj.geometry?.attributes?.skinIndex;
  const sw = obj.geometry?.attributes?.skinWeight;
  const posAttr = obj.geometry?.attributes?.position;
  if (!si || !sw || !posAttr) return null;

  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  getWorldTriangleVertices(obj, face, vA, vB, vC);

  const bary = new THREE.Vector3();
  THREE.Triangle.getBarycoord(hit.point, vA, vB, vC, bary);
  if (!Number.isFinite(bary.x)) bary.set(0.34, 0.33, 0.33);

  const bones = obj.skeleton.bones;
  const accum = {};
  const vertIndices = [face.a, face.b, face.c];
  const vertWeights = [
    THREE.MathUtils.clamp(bary.x, 0, 1),
    THREE.MathUtils.clamp(bary.y, 0, 1),
    THREE.MathUtils.clamp(bary.z, 0, 1),
  ];

  for (let v = 0; v < 3; v++) {
    const idx = vertIndices[v];
    const vw = vertWeights[v];
    if (vw <= 0.001) continue;

    const bIdx = [si.getX(idx), si.getY(idx), si.getZ(idx), si.getW(idx)];
    const bWgt = [sw.getX(idx), sw.getY(idx), sw.getZ(idx), sw.getW(idx)];

    for (let k = 0; k < 4; k++) {
      const w = bWgt[k] * vw;
      if (w <= 0.005) continue;
      const bone = bones[bIdx[k]];
      if (!bone) continue;
      const grp = state.boneGroupMap.get(bone.uuid);
      if (!grp) continue;
      accum[grp] = (accum[grp] || 0) + w;
    }
  }

  let bestGroup = null;
  let bestWeight = 0;
  let totalValidWeight = 0;
  for (const [grp, w] of Object.entries(accum)) {
    totalValidWeight += w;
    if (w > bestWeight) {
      bestWeight = w;
      bestGroup = grp;
    }
  }

  if (!bestGroup || totalValidWeight <= 0.05) return null;
  return {
    group: bestGroup,
    confidence: bestWeight / totalValidWeight,
    rawWeight: bestWeight,
  };
}

function getHitMaterial(hit) {
  const obj = hit?.object;
  if (!obj) return null;
  const mat = obj.material;
  if (Array.isArray(mat)) {
    const idx = hit.face?.materialIndex ?? 0;
    return mat[idx] || mat[0] || null;
  }
  return mat || null;
}

function getHitMaterialRole(hit) {
  const obj = hit?.object;
  if (!obj) return 'auto';
  if (Array.isArray(obj.material) && obj.material.length > 1 && state.hasMultiMaterialSlots) {
    const mat = getHitMaterial(hit);
    if (!mat) return 'auto';
    return state.materialRoleEffective.get(mat) || state.materialRoleAuto.get(mat) || 'auto';
  }
  if (state.innerMeshes.includes(obj)) return 'inner';
  if (state.outerMeshes.includes(obj)) return 'outer';
  return 'auto';
}

function isHitInnerSurface(hit) {
  return getHitMaterialRole(hit) === 'inner';
}

function hasAnyInnerTarget() {
  if (state.innerMeshes.length > 0) return true;
  if (state.hasMultiMaterialSlots) {
    for (const role of state.materialRoleEffective.values()) {
      if (role === 'inner') return true;
    }
  }
  return false;
}

function makePickResult(hit, depthBadge) {
  const rawNormal = computeRawOutwardNormal(hit);
  const toCam = camera.position.clone().sub(hit.point).normalize();
  const displayNormal = rawNormal ? rawNormal.clone() : toCam.clone();
  if (displayNormal.dot(toCam) < 0) displayNormal.negate();

  const hitRole = getHitMaterialRole(hit);
  const boneInfo = sampleHitBoneGroup(hit);
  if (boneInfo) {
    boneInfo.hitRole = hitRole;
    boneInfo.isOuterAccessory = hitRole === 'outer';
  }

  return {
    hit,
    hitRole,
    normal: displayNormal,
    anatomicalNormal: rawNormal || displayNormal,
    boneInfo,
    depthBadge,
  };
}

/**
 * Shared visibility filter: skips meshes with `visible === false` AND
 * multi-material face groups whose slot material is hidden.
 */
export function intersectVisibleSurfaces(rc, meshes) {
  if (!rc || !Array.isArray(meshes) || meshes.length === 0) return [];
  const visibleMeshes = meshes.filter((m) => m && m.visible);
  if (visibleMeshes.length === 0) return [];
  const rawHits = rc.intersectObjects(visibleMeshes, false);
  return rawHits.filter((h) => {
    const m = getHitMaterial(h);
    return !m || m.visible !== false;
  });
}

/**
 * Single-Pass Non-Piercing Smart Raycast:
 * - Prevents hollow/open-back clothes from piercing through empty space to hit the inner back wall,
 *   even when X-Ray Clothes mode is enabled!
 * - Compensates negative-determinant mirrored transforms when verifying camera-facing outward normals.
 * - Filters hidden multi-material face groups (`material.visible === false`) ignored by Mesh.raycast().
 */
export function performSmartRaycast(ndc) {
  raycaster.setFromCamera(ndc, camera);
  const allHits = intersectVisibleSurfaces(raycaster, state.allMeshes);
  if (allHits.length === 0) return null;

  const frontHit = allHits[0];
  const dFront = frontHit.distance;
  const frontIsInner = isHitInnerSurface(frontHit);

  if (frontIsInner) {
    return makePickResult(frontHit, 'ผิวหนังโดยตรง');
  }

  // Probe inner skin behind frontmost clothing within strict ceiling (6.0cm in X-Ray, 5.5cm normal)
  const maxDepthDelta = state.xrayClothes ? 0.060 : 0.055;
  if (hasAnyInnerTarget()) {
    for (let i = 1; i < allHits.length; i++) {
      const cand = allHits[i];
      const delta = cand.distance - dFront;
      if (delta > maxDepthDelta) break;
      if (!isHitInnerSurface(cand)) continue;

      const rawN = computeRawOutwardNormal(cand);
      const toCam = camera.position.clone().sub(cand.point).normalize();
      const rawDot = rawN ? rawN.dot(toCam) : 1;

      if (rawDot > 0.12) {
        return makePickResult(cand, 'ทะลุชุดลงผิวตัว');
      }
    }
  }

  // Fallback: stay safely on the frontmost visible surface (never pierce to rear inner wall!)
  return makePickResult(frontHit, 'พื้นผิวตรงจุด');
}
