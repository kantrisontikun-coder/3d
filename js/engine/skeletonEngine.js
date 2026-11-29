import * as THREE from 'three';
import { state } from '../state.js';
import { analyzeRigTopology } from './rigTopology.js';

const BLACKLIST_LONG_RE = /hair|cloth|skirt|dress|cape|ribbon|wing|breast|boob|oppai|chest_l|chest_r|brow|lash|mouth|tongue|jaw|weapon|prop|flower|feather|sleeve|coat|finger|thumb|twist|helper|pole|target|dummy|髪|スカート|リボン|マント|袖|胸|おっぱい|ＩＫ|操作中心|全ての親|グルーブ|センター先|キャンセル|捩|両目|左目|右目|歯|齿|舌/i;
const BLACKLIST_TOKENS = new Set([
  'eye', 'lip', 'ear', 'tail', 'hat', 'acc', 'index', 'middle', 'ring', 'pinky',
  'toe', 'toes', 'nub', 'end', 'ik', 'pole', 'dummy',
]);

export function isBlacklistedBone(rawName) {
  const s = rawName || '';
  if (!s) return false;
  if (BLACKLIST_LONG_RE.test(s)) return true;
  if (/(?:^|[^a-z])ik(?:[^a-z]|$)/i.test(s)) return true;
  if (/(?:肩|足|ひざ|膝|ひじ|肘|足首|腕)[PCD]$/i.test(s)) return true;
  // Split on delimiters and camelCase boundaries (e.g., ForeArm -> Fore + Arm, LeftEar -> Left + Ear)
  const spaced = s.replace(/([a-z0-9])([A-Z])/g, '$1 $2');
  const tokens = spaced.toLowerCase().split(/[^a-z]+/).filter(Boolean);
  return tokens.some((t) => BLACKLIST_TOKENS.has(t));
}

export const BONE_BLACKLIST_RE = { test: isBlacklistedBone };

export function percentile(sortedArr, p) {
  if (!sortedArr.length) return 0;
  const idx = THREE.MathUtils.clamp(Math.floor(sortedArr.length * p), 0, sortedArr.length - 1);
  return sortedArr[idx];
}

export function updateAllSkeletons(root) {
  root.updateMatrixWorld(true);
  root.traverse((c) => {
    if (c.isSkinnedMesh && c.skeleton) {
      c.skeleton.update();
    }
  });
}

function getAllowedVertexIndicesForMesh(mesh) {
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

    const end = g.start + g.count;
    const targetSet = role === 'inner' ? innerSet : nonOuterSet;
    for (let j = g.start; j < end; j++) {
      const vi = indexAttr ? indexAttr.getX(j) : j;
      targetSet.add(vi);
    }
  }

  if (innerSet.size >= 150) return Array.from(innerSet);
  if (nonOuterSet.size >= 150) return Array.from(nonOuterSet);
  if (innerSet.size > 0) return Array.from(innerSet);
  return null;
}

export function sampleWorldVertices(meshes, maxSamples = 20000, { onlyInnerGroups = false } = {}) {
  let totalVerts = 0;
  const meshLists = meshes.map((m) => {
    const attr = m.geometry?.attributes?.position;
    if (!attr) return { m, attr: null, allowed: null };
    const allowed = onlyInnerGroups ? getAllowedVertexIndicesForMesh(m) : null;
    totalVerts += allowed ? allowed.length : attr.count;
    return { m, attr, allowed };
  });

  const stride = Math.max(1, Math.floor(totalVerts / maxSamples));
  const pts = [];
  const v = new THREE.Vector3();

  meshLists.forEach(({ m, attr, allowed }) => {
    if (!attr) return;
    const isSkinned = Boolean(m.isSkinnedMesh && typeof m.getVertexPosition === 'function');
    if (allowed) {
      for (let idx = 0; idx < allowed.length; idx += stride) {
        const i = allowed[idx];
        if (isSkinned) m.getVertexPosition(i, v);
        else v.fromBufferAttribute(attr, i);
        v.applyMatrix4(m.matrixWorld);
        if (Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z)) {
          pts.push(v.clone());
        }
      }
    } else {
      for (let i = 0; i < attr.count; i += stride) {
        if (isSkinned) m.getVertexPosition(i, v);
        else v.fromBufferAttribute(attr, i);
        v.applyMatrix4(m.matrixWorld);
        if (Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z)) {
          pts.push(v.clone());
        }
      }
    }
  });
  return pts;
}

export function collectAllBones(root) {
  const set = new Set();
  root.traverse((obj) => {
    if (obj.isBone) set.add(obj);
    if (obj.isSkinnedMesh && obj.skeleton) {
      obj.skeleton.bones.forEach((b) => set.add(b));
    }
  });
  return Array.from(set);
}

/**
 * Robust Left/Right detection supporting:
 * - Standard separators (_L, .L, -L, L_, left_, _left)
 * - CamelCase (mixamorigLeftArm, LeftUpLeg, RightForeArm)
 * - VRM / Bip001 (J_Bip_L_UpperArm, Bip001 L UpperArm)
 * - Japanese MMD (左腕, 右足)
 * Avoids false positives in words like Pelvis, Clavicle, LowerArm_R.
 */
export function parseBoneSide(raw) {
  const s = raw || '';

  const hasLeft =
    /(?:^|[\s._:-])(l|left)(?:[\s._:-]|$)/i.test(s) ||
    /[._:-]l$/i.test(s) ||
    /^l[._:-]/i.test(s) ||
    /(?:^|mixamorig\d*|[^a-z])left/i.test(s) ||
    /Left(?=[A-Z0-9_.\s:-]|$)/.test(s) ||
    /bip001[\s_-]?l\b|j_bip_l/i.test(s) ||
    /左/.test(s);

  const hasRight =
    /(?:^|[\s._:-])(r|right)(?:[\s._:-]|$)/i.test(s) ||
    /[._:-]r$/i.test(s) ||
    /^r[._:-]/i.test(s) ||
    /(?:^|mixamorig\d*|[^a-z])right/i.test(s) ||
    /Right(?=[A-Z0-9_.\s:-]|$)/.test(s) ||
    /bip001[\s_-]?r\b|j_bip_r/i.test(s) ||
    /右/.test(s);

  if (hasLeft && !hasRight) return 'L';
  if (hasRight && !hasLeft) return 'R';
  return null;
}

export function cleanBoneName(raw) {
  return (raw || '')
    .toLowerCase()
    .replace(/mixamorig\d*[:_]?/g, '')
    .replace(/j_bip_?/g, '')
    .replace(/j_sec_?/g, '')
    .replace(/bip001[\s_-]?/g, '')
    .replace(/cc_base_?/g, '')
    .replace(/^valvebiped[\s_-]?/g, '')
    .replace(/^def[\s_-]?/g, '')
    .replace(/^bone[\s_-]?/g, '')
    .replace(/(?:^|[\s._-])(left|right|l|r)(?=[\s._-]|$)/g, '')
    .replace(/^(left|right)/g, '')
    .replace(/(left|right)$/g, '')
    .replace(/[左|右]/g, '')
    .replace(/^[\s._-]+|[\s._-]+$/g, '');
}

/**
 * Ensures character faces +Z.
 */
export function autoOrientToPlusZ(model, bones, bodyPts) {
  let shouldFlip = false;
  let decided = false;

  if (bones.length > 0) {
    const wp = (b) => new THREE.Vector3().setFromMatrixPosition(b.matrixWorld);
    const footBones = bones.filter((b) => /\bfoot\b|lfoot|rfoot|_foot|足首/i.test(b.name) && !/ik|ＩＫ|target|pole|[pcd]$/i.test(b.name));
    const toeBones = bones.filter((b) => /toe|つま先/i.test(b.name) && !/ik|ＩＫ|target|pole|end|nub|[pcd]$/i.test(b.name));
    if (footBones.length > 0 && toeBones.length > 0) {
      const avgFootZ = footBones.reduce((s, b) => s + wp(b).z, 0) / footBones.length;
      const avgToeZ = toeBones.reduce((s, b) => s + wp(b).z, 0) / toeBones.length;
      if (Math.abs(avgToeZ - avgFootZ) > 0.005) {
        shouldFlip = avgToeZ < avgFootZ;
        decided = true;
      }
    }

    if (!decided) {
      const cands = bones.filter((b) => /upper[\s_-]?arm|uparm|arm_01|^arm$|thigh|upleg|^腕$|^足$/i.test(cleanBoneName(b.name)) && !BONE_BLACKLIST_RE.test(b.name));
      const L = cands.find((b) => parseBoneSide(b.name) === 'L');
      const R = cands.find((b) => parseBoneSide(b.name) === 'R');
      if (L && R) {
        const lx = wp(L).x;
        const rx = wp(R).x;
        if (Math.abs(lx - rx) > 0.05) {
          // Facing +Z => Anatomical Left is +X, Anatomical Right is -X
          shouldFlip = lx < rx;
          decided = true;
        }
      }
    }
  }

  // Fallback for unrigged GLBs: compare foot protrusion vs calf
  if (!decided && bodyPts.length > 80) {
    const ys = bodyPts.map((p) => p.y).sort((a, b) => a - b);
    const y0 = percentile(ys, 0.005);
    const y1 = percentile(ys, 0.99);
    const span = Math.max(0.1, y1 - y0);
    let footZ = 0, footN = 0, calfZ = 0, calfN = 0;
    for (const p of bodyPts) {
      const ry = (p.y - y0) / span;
      if (ry < 0.055) { footZ += p.z; footN++; }
      else if (ry > 0.09 && ry < 0.18) { calfZ += p.z; calfN++; }
    }
    if (footN > 10 && calfN > 10) {
      shouldFlip = (footZ / footN) < (calfZ / calfN) - 0.005;
    }
  }

  if (shouldFlip) {
    model.rotateOnWorldAxis(new THREE.Vector3(0, 1, 0), Math.PI);
    updateAllSkeletons(model);
  }
}

/**
 * Normalize model to standard height H = 1.75m, feet at Y = 0, centered at X = 0, Z = 0.
 * Returns { zTorsoMid, sampledBodyPts }.
 */
export function normalizeModelToStandardHeight(model, innerMeshes, allMeshes) {
  updateAllSkeletons(model);
  const bones = collectAllBones(model);

  const innerPts = innerMeshes.length > 0 ? sampleWorldVertices(innerMeshes, 16000, { onlyInnerGroups: true }) : [];
  const allPts = sampleWorldVertices(allMeshes, 20000);
  const useInner = innerPts.length >= 400;
  const refPts = useInner ? innerPts : allPts;

  autoOrientToPlusZ(model, bones, refPts);

  const ptsAfterFlip = useInner
    ? sampleWorldVertices(innerMeshes, 16000, { onlyInnerGroups: true })
    : sampleWorldVertices(allMeshes, 20000);
  const allPtsAfterFlip = sampleWorldVertices(allMeshes, 20000);

  const allYs = allPtsAfterFlip.map((p) => p.y).sort((a, b) => a - b);
  const refYs = ptsAfterFlip.map((p) => p.y).sort((a, b) => a - b);
  const allSpanRough = Math.max(0.05, percentile(allYs, 0.995) - percentile(allYs, 0.005));
  const refSpanRough = Math.max(0.05, percentile(refYs, 0.995) - percentile(refYs, 0.005));

  // Trust inner body feet if inner body covers at least 65% of vertical height (avoids trailing capes pulling Y down)
  const yFeetRaw = (useInner && refSpanRough >= allSpanRough * 0.65)
    ? percentile(refYs, 0.005)
    : Math.min(percentile(allYs, 0.005), percentile(refYs, 0.005));

  const roughMaxY = percentile(allYs, 0.995);
  const roughSpan = Math.max(0.05, roughMaxY - yFeetRaw);

  const torsoXs = [];
  const torsoZs = [];
  for (const p of ptsAfterFlip) {
    const ry = (p.y - yFeetRaw) / roughSpan;
    if (ry >= 0.52 && ry <= 0.82) {
      torsoXs.push(p.x);
      torsoZs.push(p.z);
    }
  }
  torsoXs.sort((a, b) => a - b);
  torsoZs.sort((a, b) => a - b);
  const medX = torsoXs.length ? percentile(torsoXs, 0.5) : 0;
  const medZ = torsoZs.length ? percentile(torsoZs, 0.5) : 0;

  // Central horizontal column ignores wide hats, hair ornaments, and wings
  const colRadius = roughSpan * 0.11;
  const centralYs = [];
  const headPool = useInner ? ptsAfterFlip : allPtsAfterFlip;
  for (const p of headPool) {
    if (Math.abs(p.x - medX) <= colRadius && Math.abs(p.z - medZ) <= colRadius * 1.15) {
      centralYs.push(p.y);
    }
  }
  centralYs.sort((a, b) => a - b);
  let yHeadTopRaw = centralYs.length >= 30 ? percentile(centralYs, 0.99) : percentile(refYs, 0.99);
  let yFeetSafe = yFeetRaw;

  // Bone-assisted sanity guard: prevents tall hair/ahoge/crowns or trailing capes on single-mesh PMX from distorting scale
  if (bones.length >= 6) {
    const wp = (b) => new THREE.Vector3().setFromMatrixPosition(b.matrixWorld);
    const validPreBones = bones.filter((b) => !BONE_BLACKLIST_RE.test(b.name || ''));
    const headBones = validPreBones.filter((b) => !parseBoneSide(b.name || '') && /^(head|頭|c_head)$|\bhead\b/.test(cleanBoneName(b.name || '')));
    const footBones = validPreBones.filter((b) => parseBoneSide(b.name || '') && /foot|ankle|足首/.test(cleanBoneName(b.name || '')));

    if (headBones.length > 0) {
      const headY = Math.max(...headBones.map((b) => wp(b).y));
      const maxAllowedHeadTop = headY + roughSpan * 0.145;
      const minAllowedHeadTop = headY + roughSpan * 0.055;
      if (Number.isFinite(headY) && headY > yFeetSafe + roughSpan * 0.65) {
        if (yHeadTopRaw > maxAllowedHeadTop) {
          yHeadTopRaw = maxAllowedHeadTop;
        } else if (yHeadTopRaw < minAllowedHeadTop) {
          yHeadTopRaw = minAllowedHeadTop;
        }
      }
    }
    if (footBones.length > 0) {
      const footY = Math.min(...footBones.map((b) => wp(b).y));
      const minAllowedFeet = footY - roughSpan * 0.095;
      if (Number.isFinite(footY) && footY < yHeadTopRaw - roughSpan * 0.65 && yFeetSafe < minAllowedFeet) {
        yFeetSafe = minAllowedFeet;
      }
    }
  }

  const measuredHeight = Math.max(0.05, yHeadTopRaw - yFeetSafe);
  const scaleFactor = 1.75 / measuredHeight;
  model.scale.multiplyScalar(scaleFactor);
  updateAllSkeletons(model);

  // Post-scale centering (keep onlyInnerGroups: true so single-mesh PMX skirts/capes/hair never skew postFeetY!)
  const postRefPts = useInner
    ? sampleWorldVertices(innerMeshes, 14000, { onlyInnerGroups: true })
    : sampleWorldVertices(allMeshes, 16000);
  const postAllPts = sampleWorldVertices(allMeshes, 16000);

  const postAllYs = postAllPts.map((p) => p.y).sort((a, b) => a - b);
  const postRefYs = postRefPts.map((p) => p.y).sort((a, b) => a - b);
  const postAllSpan = Math.max(0.2, percentile(postAllYs, 0.99) - percentile(postAllYs, 0.005));
  const postRefSpan = Math.max(0.2, percentile(postRefYs, 0.99) - percentile(postRefYs, 0.005));

  let postFeetY = (useInner && postRefSpan >= postAllSpan * 0.65)
    ? percentile(postRefYs, 0.005)
    : Math.min(percentile(postAllYs, 0.005), percentile(postRefYs, 0.005));

  // Clamp postFeetY against ankle/foot bones if a trailing dress/cape dropped below the shoes
  if (bones.length >= 6) {
    const wp = (b) => new THREE.Vector3().setFromMatrixPosition(b.matrixWorld);
    const footBones = bones.filter((b) => !BONE_BLACKLIST_RE.test(b.name || '') && parseBoneSide(b.name || '') && /foot|ankle|足首/.test(cleanBoneName(b.name || '')));
    if (footBones.length > 0) {
      const footY = Math.min(...footBones.map((b) => wp(b).y));
      if (Number.isFinite(footY) && postFeetY < footY - 0.17) {
        postFeetY = footY - 0.12;
      }
    }
  }

  const postTopY = percentile(postRefYs, 0.99);
  const postSpan = Math.max(0.5, postTopY - postFeetY);

  const cXs = [];
  const cZs = [];
  for (const p of postRefPts) {
    const ry = (p.y - postFeetY) / postSpan;
    if (ry >= 0.52 && ry <= 0.82) {
      cXs.push(p.x);
      cZs.push(p.z);
    }
  }
  cXs.sort((a, b) => a - b);
  cZs.sort((a, b) => a - b);
  const centerX = cXs.length ? percentile(cXs, 0.5) : 0;
  const centerZ = cZs.length ? percentile(cZs, 0.5) : 0;

  model.position.x -= centerX;
  model.position.z -= centerZ;
  model.position.y -= postFeetY;
  updateAllSkeletons(model);

  const finalPts = postRefPts.map((p) => new THREE.Vector3(p.x - centerX, p.y - postFeetY, p.z - centerZ));
  const fZs = finalPts.filter((p) => p.y >= 0.90 && p.y <= 1.42).map((p) => p.z).sort((a, b) => a - b);
  const zTorsoMid = fZs.length ? percentile(fZs, 0.5) : 0;

  return { zTorsoMid, sampledBodyPts: finalPts };
}

/**
 * Maps any skeleton bone to a coarse anatomical group for vertex skin-weight classification.
 */
function classifyBoneNameToGroup(rawName) {
  if (BONE_BLACKLIST_RE.test(rawName || '')) return null;
  const side = parseBoneSide(rawName);
  const n = cleanBoneName(rawName);

  if (!side) {
    if (/^(head|頭)$|\bhead\b/.test(n)) return 'head';
    if (/^(neck|neck1|首)$|\bneck\b/.test(n)) return 'neck';
    if (/chest|spine|waist|torso|pelvis|hip|rib|sternum|上半身|下半身|腰/.test(n)) return 'torso';
    return null;
  }

  if (/clavicle|collar|shoulder|^肩$/.test(n)) return `clavicle${side}`;
  if (/fore[\s_-]?arm|lower[\s_-]?arm|elbow|arm_02|arm_lower|^ひじ$|^肘$/.test(n)) return `forearm${side}`;
  if (/^(hand|wrist|手首|手)$|hand|wrist/.test(n)) return `hand${side}`;
  if (/upper[\s_-]?arm|uparm|arm_upper|arm_01|^(arm|腕)$/.test(n)) return `upperArm${side}`;
  if (/thigh|upper[\s_-]?leg|upleg|femur|leg_01|^(足|太もも)$/.test(n)) return `thigh${side}`;
  if (/calf|lower[\s_-]?leg|shin|knee|leg_02|leg_lower|^ひざ$|^膝$|^leg$/.test(n)) return `calf${side}`;
  if (/foot|ankle|足首/.test(n)) return `foot${side}`;
  return null;
}

/**
 * Step 2: Validated Skeleton Bone Reading + Bone-Group Map for Skin-Weight Lookup.
 */
export function extractValidatedSkeleton(model) {
  updateAllSkeletons(model);
  const bones = collectAllBones(model);
  const boneGroupMap = new Map();

  // Build boneGroupMap first for SkinnedMesh lookup (including MMD fingers, toes, twist, and D deformation bones!)
  for (const b of bones) {
    const raw = b.name || '';
    const side = parseBoneSide(raw);
    if (side) {
      if (/finger|thumb|index|middle|ring|pinky|親|指/.test(raw.toLowerCase())) {
        boneGroupMap.set(b.uuid, `hand${side}`);
        continue;
      }
      if (/toe|つま先|足先ex/i.test(raw.toLowerCase())) {
        boneGroupMap.set(b.uuid, `foot${side}`);
        continue;
      }
      if (/腕捩/.test(raw)) {
        boneGroupMap.set(b.uuid, `upperArm${side}`);
        continue;
      }
      if (/手捩/.test(raw)) {
        boneGroupMap.set(b.uuid, `forearm${side}`);
        continue;
      }
      if (/肩[pc]$/i.test(raw)) {
        boneGroupMap.set(b.uuid, `clavicle${side}`);
        continue;
      }
      if (/足[d]$/i.test(raw)) {
        boneGroupMap.set(b.uuid, `thigh${side}`);
        continue;
      }
      if (/(?:ひざ|膝)[d]$/i.test(raw)) {
        boneGroupMap.set(b.uuid, `calf${side}`);
        continue;
      }
      if (/足首[d]$/i.test(raw)) {
        boneGroupMap.set(b.uuid, `foot${side}`);
        continue;
      }
    }
    const g = classifyBoneNameToGroup(raw);
    if (g) boneGroupMap.set(b.uuid, g);
  }

  if (bones.length < 6) return { joints: {}, count: 0, boneGroupMap };

  const wp = (b) => new THREE.Vector3().setFromMatrixPosition(b.matrixWorld);
  const validBones = bones.filter((b) => !BONE_BLACKLIST_RE.test(b.name || ''));

  function findCenterJoint(patterns, minH, maxH, preferHighest = false) {
    const cands = [];
    for (const b of validBones) {
      const raw = b.name || '';
      if (parseBoneSide(raw)) continue;
      const n = cleanBoneName(raw);
      const pos = wp(b);
      const h = pos.y / 1.75;
      if (h < minH || h > maxH) continue;
      if (Math.abs(pos.x) > 0.16) continue;
      for (let i = 0; i < patterns.length; i++) {
        if (patterns[i].test(n)) {
          cands.push({ pos, prio: i, y: pos.y });
          break;
        }
      }
    }
    if (!cands.length) return null;
    cands.sort((a, b) => a.prio - b.prio || (preferHighest ? b.y - a.y : a.y - b.y));
    return cands[0].pos;
  }

  function findSidedPair(patterns, minH, maxH, minSepX) {
    const lefts = [];
    const rights = [];
    for (const b of validBones) {
      const raw = b.name || '';
      const side = parseBoneSide(raw);
      if (!side) continue;
      const n = cleanBoneName(raw);
      const pos = wp(b);
      const h = pos.y / 1.75;
      if (h < minH || h > maxH) continue;
      for (let i = 0; i < patterns.length; i++) {
        if (patterns[i].test(n)) {
          const item = { pos, prio: i };
          if (side === 'L') lefts.push(item);
          else rights.push(item);
          break;
        }
      }
    }
    lefts.sort((a, b) => a.prio - b.prio);
    rights.sort((a, b) => a.prio - b.prio);
    let L = lefts[0]?.pos || null;
    let R = rights[0]?.pos || null;

    if (L && R) {
      if (Math.abs(L.x - R.x) < minSepX || L.x * R.x > 0.002) {
        return { L: null, R: null };
      }
      if (L.x < R.x) {
        const tmp = L; L = R; R = tmp;
      }
      return { L, R };
    }
    return { L: null, R: null };
  }

  const head = findCenterJoint([/^head$/, /^頭$/, /\bhead\b/, /c_head/, /head_0?1/], 0.78, 0.98, true);
  const neck = findCenterJoint([/^neck$/, /^neck_?0?1$/, /^首$/, /c_neck/, /\bneck\b/], 0.72, 0.90, false);
  const chest = findCenterJoint([/upper[\s_-]?chest/, /^chest$/, /^上半身3$/, /^上半身2$/, /spine[\s_-]?0?3/, /spine[\s_-]?0?2/, /spine1/], 0.58, 0.85, true);
  const spine = findCenterJoint([/^spine$/, /^上半身$/, /spine[\s_-]?0?1/, /spine0/, /waist/, /^腰$/], 0.48, 0.77, false);
  const pelvis = findCenterJoint([/^pelvis$/, /^pelvis_?0?1$/, /^hips?$/, /^下半身$/, /^腰$/, /c_hips/, /\bpelvis\b/, /\bhip\b/], 0.42, 0.66, false);

  const clavicle = findSidedPair([/clavicle/, /collar/, /shoulder/, /^肩$/], 0.70, 0.88, 0.04);
  let upperArm = findSidedPair([/upper[\s_-]?arm/, /uparm/, /arm_upper/, /arm_01/, /^arm$/, /^腕$/], 0.68, 0.86, 0.14);
  if (!upperArm.L && clavicle.L && Math.abs(clavicle.L.x - clavicle.R.x) >= 0.22) {
    // Simple rig used "Shoulder" as actual glenohumeral joint
    upperArm = clavicle;
  }

  const forearm = findSidedPair([/fore[\s_-]?arm/, /lower[\s_-]?arm/, /elbow/, /arm_02/, /arm_lower/, /^ひじ$/, /^肘$/], 0.42, 0.86, 0.16);
  const hand = findSidedPair([/^hand$/, /^手首$/, /^手$/, /hand/, /wrist/], 0.32, 0.88, 0.18);

  const thigh = findSidedPair([/thigh/, /upper[\s_-]?leg/, /upleg/, /femur/, /leg_01/, /^leg$/, /^足$/, /^太もも$/], 0.40, 0.64, 0.06);
  const calf = findSidedPair([/calf/, /lower[\s_-]?leg/, /shin/, /knee/, /leg_02/, /leg_lower/, /^ひざ$/, /^膝$/, /^leg$/], 0.19, 0.40, 0.05);
  const foot = findSidedPair([/^foot$/, /^足首$/, /foot/, /ankle/], 0.01, 0.18, 0.04);

  const joints = {
    head, neck, chest, spine, pelvis,
    clavicleL: clavicle.L, clavicleR: clavicle.R,
    upperArmL: upperArm.L, upperArmR: upperArm.R,
    forearmL: forearm.L, forearmR: forearm.R,
    handL: hand.L, handR: hand.R,
    thighL: thigh.L, thighR: thigh.R,
    calfL: calf.L, calfR: calf.R,
    footL: foot.L, footR: foot.R,
  };

  // Run Topology-Based Rig Graph Analysis & fill any missing joints/boneGroupMap entries
  const topo = analyzeRigTopology(model, bones);
  let nameCount = 0;
  const jointKeys = [
    'head', 'neck', 'chest', 'spine', 'pelvis',
    'clavicleL', 'clavicleR', 'upperArmL', 'upperArmR', 'forearmL', 'forearmR', 'handL', 'handR',
    'thighL', 'thighR', 'calfL', 'calfR', 'footL', 'footR',
  ];
  jointKeys.forEach((k) => { if (joints[k]) nameCount++; });

  let filledByTopology = 0;
  for (const k of jointKeys) {
    if (!joints[k] && topo.joints[k]) {
      joints[k] = topo.joints[k];
      filledByTopology++;
    }
  }
  for (const [uuid, grp] of topo.topologyGroupMap.entries()) {
    if (!boneGroupMap.has(uuid)) {
      boneGroupMap.set(uuid, grp);
    }
  }

  // Strict vertical ordering guards
  const avgY = (a, b) => (a && b) ? (a.y + b.y) * 0.5 : null;

  if (joints.head && joints.neck && joints.head.y <= joints.neck.y + 0.02) {
    joints.head = null;
  }
  const yUpperArm = avgY(joints.upperArmL, joints.upperArmR);
  if (joints.neck && yUpperArm !== null && yUpperArm >= joints.neck.y + 0.02) {
    joints.upperArmL = null;
    joints.upperArmR = null;
  }
  if (joints.chest && joints.neck && joints.chest.y >= joints.neck.y) {
    joints.chest = null;
  }
  if (joints.spine && joints.chest && joints.spine.y >= joints.chest.y + 0.01) {
    joints.spine = null;
  }
  const yThigh = avgY(joints.thighL, joints.thighR);
  if (joints.pelvis && joints.neck && joints.pelvis.y >= joints.neck.y - 0.25) {
    joints.pelvis = null;
  }
  if (joints.pelvis && yThigh !== null && yThigh > joints.pelvis.y + 0.045) {
    joints.thighL = null;
    joints.thighR = null;
  }
  const yKnee = avgY(joints.calfL, joints.calfR);
  const refHipY = yThigh ?? joints.pelvis?.y ?? 0.90;
  if (yKnee !== null && yKnee >= refHipY - 0.18) {
    joints.calfL = null;
    joints.calfR = null;
  }
  const yFoot = avgY(joints.footL, joints.footR);
  if (yFoot !== null && yKnee !== null && yFoot >= yKnee - 0.14) {
    joints.footL = null;
    joints.footR = null;
  }

  // Extrapolate tips for hand & foot segments
  const extendTip = (pPrev, pEnd, len, fallbackDir) => {
    if (!pEnd) return null;
    const dir = pPrev ? pEnd.clone().sub(pPrev) : fallbackDir.clone();
    if (dir.lengthSq() < 1e-6) dir.copy(fallbackDir);
    return pEnd.clone().add(dir.normalize().multiplyScalar(len));
  };
  joints.handTipL = extendTip(joints.forearmL, joints.handL, 0.13, new THREE.Vector3(1, -0.5, 0));
  joints.handTipR = extendTip(joints.forearmR, joints.handR, 0.13, new THREE.Vector3(-1, -0.5, 0));
  joints.footTipL = extendTip(null, joints.footL, 0.14, new THREE.Vector3(0, -0.25, 1));
  joints.footTipR = extendTip(null, joints.footR, 0.14, new THREE.Vector3(0, -0.25, 1));

  const coreKeys = [
    'head', 'neck', 'chest', 'spine', 'pelvis',
    'upperArmL', 'upperArmR', 'forearmL', 'forearmR', 'handL', 'handR',
    'thighL', 'thighR', 'calfL', 'calfR', 'footL', 'footR',
  ];
  let count = 0;
  coreKeys.forEach((k) => { if (joints[k]) count++; });

  return {
    joints,
    count,
    boneGroupMap,
    usedTopology: filledByTopology > 0,
    topologyCount: topo.count,
  };
}
