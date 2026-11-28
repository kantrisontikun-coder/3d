import * as THREE from 'three';
import { state } from '../state.js';
import { camera } from './sceneManager.js';

const raycaster = new THREE.Raycaster();

function getWorldTriangleVertices(obj, face, vA, vB, vC) {
  if (obj.isSkinnedMesh && typeof obj.getVertexPosition === 'function') {
    obj.getVertexPosition(face.a, vA);
    obj.getVertexPosition(face.b, vB);
    obj.getVertexPosition(face.c, vC);
  } else {
    const pos = obj.geometry.attributes.position;
    vA.fromBufferAttribute(pos, face.a);
    vB.fromBufferAttribute(pos, face.b);
    vC.fromBufferAttribute(pos, face.c);
  }
  vA.applyMatrix4(obj.matrixWorld);
  vB.applyMatrix4(obj.matrixWorld);
  vC.applyMatrix4(obj.matrixWorld);
}

export function computeTrueSkinnedNormal(hit, cameraPos) {
  const obj = hit.object;
  const face = hit.face;
  if (face && obj.geometry?.attributes?.position) {
    const vA = new THREE.Vector3();
    const vB = new THREE.Vector3();
    const vC = new THREE.Vector3();
    getWorldTriangleVertices(obj, face, vA, vB, vC);

    const n = vB.sub(vA).cross(vC.sub(vA));
    if (n.lengthSq() > 1e-12) {
      n.normalize();
      const toCam = cameraPos.clone().sub(hit.point).normalize();
      if (n.dot(toCam) < 0) n.negate();
      return n;
    }
  }
  const fallback = face
    ? face.normal.clone().transformDirection(obj.matrixWorld).normalize()
    : cameraPos.clone().sub(hit.point).normalize();
  const toCam = cameraPos.clone().sub(hit.point).normalize();
  if (fallback.dot(toCam) < 0) fallback.negate();
  return fallback;
}

/**
 * Samples barycentric-interpolated skin weights at the exact hit triangle
 * to identify whether the tapped triangle belongs to head, neck, torso, arm, or leg.
 */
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

/**
 * Non-Piercing Smart Raycast:
 * - When X-Ray Clothes mode is active and visible non-outer meshes exist, picks skin directly.
 * - Otherwise picks frontmost hit, or inner skin within 5.5 cm behind outer clothes if truly camera-facing.
 */
export function performSmartRaycast(ndc) {
  raycaster.setFromCamera(ndc, camera);
  const visibleAll = state.allMeshes.filter((m) => m.visible);
  if (visibleAll.length === 0) return null;

  // If X-Ray clothes is ON, allow tapping directly through translucent clothes onto inner body
  if (state.xrayClothes && state.innerMeshes.length > 0) {
    const visibleInner = state.innerMeshes.filter((m) => m.visible);
    if (visibleInner.length > 0) {
      const innerHits = raycaster.intersectObjects(visibleInner, false);
      if (innerHits.length > 0) {
        const hit = innerHits[0];
        return {
          hit,
          normal: computeTrueSkinnedNormal(hit, camera.position),
          boneInfo: sampleHitBoneGroup(hit),
          depthBadge: 'ทะลุชุดลงผิวตัว',
        };
      }
    }
  }

  const allHits = raycaster.intersectObjects(visibleAll, false);
  if (allHits.length === 0) return null;

  const frontHit = allHits[0];
  const dFront = frontHit.distance;
  const frontIsInner = state.innerMeshes.includes(frontHit.object);

  if (frontIsInner) {
    return {
      hit: frontHit,
      normal: computeTrueSkinnedNormal(frontHit, camera.position),
      boneInfo: sampleHitBoneGroup(frontHit),
      depthBadge: 'ผิวหนังโดยตรง',
    };
  }

  // Probe inner surface strictly within 5.5 cm behind outer clothing/hair
  const visibleInner = state.innerMeshes.filter((m) => m.visible);
  if (visibleInner.length > 0) {
    const innerHits = raycaster.intersectObjects(visibleInner, false);
    for (const cand of innerHits) {
      const delta = cand.distance - dFront;
      if (delta < -0.001) continue;
      if (delta > 0.055) break;

      const obj = cand.object;
      const face = cand.face;
      const toCam = camera.position.clone().sub(cand.point).normalize();
      let rawDot = 1;
      if (face && obj.geometry?.attributes?.position) {
        const vA = new THREE.Vector3();
        const vB = new THREE.Vector3();
        const vC = new THREE.Vector3();
        getWorldTriangleVertices(obj, face, vA, vB, vC);
        const rawN = vB.sub(vA).cross(vC.sub(vA));
        if (rawN.lengthSq() > 1e-12) {
          rawDot = rawN.normalize().dot(toCam);
        }
      }

      if (rawDot > 0.12) {
        return {
          hit: cand,
          normal: computeTrueSkinnedNormal(cand, camera.position),
          boneInfo: sampleHitBoneGroup(cand),
          depthBadge: 'ทะลุชุดลงผิวตัว',
        };
      }
    }
  }

  return {
    hit: frontHit,
    normal: computeTrueSkinnedNormal(frontHit, camera.position),
    boneInfo: sampleHitBoneGroup(frontHit),
    depthBadge: 'พื้นผิวตรงจุด',
  };
}
