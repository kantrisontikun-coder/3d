import * as THREE from 'three';
import { isBlacklistedBone } from './skeletonEngine.js';

function computeBoneInfluenceMap(root) {
  const influence = new Map();
  root.traverse((obj) => {
    if (!obj.isSkinnedMesh || !obj.skeleton) return;
    const si = obj.geometry?.attributes?.skinIndex;
    const sw = obj.geometry?.attributes?.skinWeight;
    if (!si || !sw) return;

    const bones = obj.skeleton.bones;
    const stride = Math.max(1, Math.floor(si.count / 6000));
    for (let i = 0; i < si.count; i += stride) {
      const idxs = [si.getX(i), si.getY(i), si.getZ(i), si.getW(i)];
      const wgts = [sw.getX(i), sw.getY(i), sw.getZ(i), sw.getW(i)];
      for (let k = 0; k < 4; k++) {
        const w = wgts[k];
        if (w <= 0.01) continue;
        const b = bones[idxs[k]];
        if (!b) continue;
        influence.set(b.uuid, (influence.get(b.uuid) || 0) + w);
      }
    }
  });
  return influence;
}

function buildBoneSubtreeIndex(bones, wp) {
  const boneSet = new Set(bones);
  const childrenMap = new Map();
  const posMap = new Map();

  for (const b of bones) {
    posMap.set(b.uuid, wp(b));
    childrenMap.set(b.uuid, []);
  }
  for (const b of bones) {
    if (b.parent && boneSet.has(b.parent)) {
      childrenMap.get(b.parent.uuid).push(b);
    }
  }
  return { boneSet, childrenMap, posMap };
}

function collectSubtreeMetrics(startBone, childrenMap, posMap, influenceMap) {
  const stack = [startBone];
  const visited = new Set();
  const nodes = [];
  let minY = Infinity;
  let maxY = -Infinity;
  let minX = Infinity;
  let maxX = -Infinity;
  let totalInf = 0;

  while (stack.length > 0) {
    const b = stack.pop();
    if (visited.has(b.uuid)) continue;
    visited.add(b.uuid);
    const p = posMap.get(b.uuid);
    if (!p) continue;
    nodes.push({ bone: b, pos: p, inf: influenceMap.get(b.uuid) || 0 });
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    totalInf += influenceMap.get(b.uuid) || 0;
    const ch = childrenMap.get(b.uuid) || [];
    for (const c of ch) stack.push(c);
  }
  return { nodes, minY, maxY, minX, maxX, totalInf };
}

function unwrapMainChain(startBone, childrenMap, posMap, influenceMap, { minStep = 0.03, preferDir = null } = {}) {
  const chain = [];
  let cur = startBone;
  const visited = new Set();

  while (cur && !visited.has(cur.uuid)) {
    visited.add(cur.uuid);
    const pCur = posMap.get(cur.uuid);
    if (!pCur) break;

    if (chain.length === 0 || pCur.distanceTo(chain[chain.length - 1].pos) >= minStep) {
      chain.push({ bone: cur, pos: pCur });
    }

    const ch = (childrenMap.get(cur.uuid) || []).filter((c) => !isBlacklistedBone(c.name || ''));
    if (ch.length === 0) break;
    if (ch.length === 1) {
      cur = ch[0];
      continue;
    }

    // Pick child with longest anatomical span & influence (avoids small finger/skirt offshoots)
    let bestChild = null;
    let bestScore = -Infinity;
    for (const c of ch) {
      const m = collectSubtreeMetrics(c, childrenMap, posMap, influenceMap);
      const span = (m.maxY - m.minY) + (m.maxX - m.minX);
      let dirBonus = 0;
      const pc = posMap.get(c.uuid);
      if (preferDir === 'up' && pc.y > pCur.y) dirBonus = 0.35;
      if (preferDir === 'down' && pc.y < pCur.y) dirBonus = 0.35;
      const score = span + Math.min(m.totalInf * 0.01, 0.5) + dirBonus + m.nodes.length * 0.02;
      if (score > bestScore) {
        bestScore = score;
        bestChild = c;
      }
    }
    cur = bestChild;
  }
  return chain;
}

function tagSubtree(startBone, groupName, childrenMap, topologyGroupMap) {
  if (!startBone) return;
  const stack = [startBone];
  const visited = new Set();
  while (stack.length > 0) {
    const b = stack.pop();
    if (visited.has(b.uuid)) continue;
    visited.add(b.uuid);
    if (!isBlacklistedBone(b.name || '') && !topologyGroupMap.has(b.uuid)) {
      topologyGroupMap.set(b.uuid, groupName);
    }
    const ch = childrenMap.get(b.uuid) || [];
    for (const c of ch) stack.push(c);
  }
}

/**
 * Topology-Based Rig Analyzer:
 * Detects Pelvis Hub, Spine/Upper-Chest Hub, Neck/Head, and Left/Right Arm & Leg chains
 * strictly from 3D bone tree branching + vertex skin weights (works even if bones are named Bone_001..N!).
 */
export function analyzeRigTopology(model, allBones) {
  const empty = {
    joints: {},
    topologyGroupMap: new Map(),
    count: 0,
    confidence: 0,
  };
  if (!allBones || allBones.length < 6) return empty;

  const wp = (b) => new THREE.Vector3().setFromMatrixPosition(b.matrixWorld);
  const validBones = allBones.filter((b) => !isBlacklistedBone(b.name || ''));
  if (validBones.length < 6) return empty;

  const influenceMap = computeBoneInfluenceMap(model);
  const { childrenMap, posMap } = buildBoneSubtreeIndex(validBones, wp);

  // 1. Find Pelvis Hub: central bone (h in [0.42, 0.65], |x| < 0.09) with >=3 distinct branches (up + left-down + right-down)
  let pelvisHub = null;
  let bestPelvisScore = -Infinity;

  for (const b of validBones) {
    const p = posMap.get(b.uuid);
    const h = p.y / 1.75;
    if (h < 0.42 || h > 0.65 || Math.abs(p.x) > 0.09) continue;

    const ch = childrenMap.get(b.uuid) || [];
    if (ch.length < 2) continue;

    let upBranch = null;
    let leftLegBranch = null;
    let rightLegBranch = null;

    // Inspect direct children AND 1-hop grandchildren (handles MMD 腰 -> 下半身 -> 左足/右足!)
    const branchCandidates = [];
    for (const c of ch) {
      const pc = posMap.get(c.uuid);
      const m = collectSubtreeMetrics(c, childrenMap, posMap, influenceMap);
      branchCandidates.push({ bone: c, pos: pc, m });

      if (Math.abs(pc.x) < 0.09) {
        const grandChildren = childrenMap.get(c.uuid) || [];
        for (const gc of grandChildren) {
          const mg = collectSubtreeMetrics(gc, childrenMap, posMap, influenceMap);
          branchCandidates.push({ bone: gc, pos: posMap.get(gc.uuid), m: mg });
        }
      }
    }

    for (const bc of branchCandidates) {
      if (bc.m.maxY > p.y + 0.25 && Math.abs(bc.pos.x) < 0.09) {
        if (!upBranch || bc.m.maxY > upBranch.m.maxY) upBranch = bc;
      } else if (bc.m.minY < p.y - 0.30) {
        if (bc.pos.x > 0.025 && (!leftLegBranch || bc.pos.x > leftLegBranch.pos.x)) {
          leftLegBranch = bc;
        } else if (bc.pos.x < -0.025 && (!rightLegBranch || bc.pos.x < rightLegBranch.pos.x)) {
          rightLegBranch = bc;
        }
      }
    }

    if (upBranch && leftLegBranch && rightLegBranch) {
      const symDiff = Math.abs(leftLegBranch.pos.x + rightLegBranch.pos.x);
      const score = 2.0 - symDiff + (influenceMap.get(b.uuid) || 0) * 0.001;
      if (score > bestPelvisScore) {
        bestPelvisScore = score;
        pelvisHub = { bone: b, pos: p, upBranch, leftLegBranch, rightLegBranch };
      }
    }
  }

  if (!pelvisHub) return empty;

  const joints = {
    pelvis: pelvisHub.pos.clone(),
  };
  const topologyGroupMap = new Map();
  topologyGroupMap.set(pelvisHub.bone.uuid, 'torso');

  // 2. Unwrap Left & Right Legs from Pelvis Hub
  const unwrapLeg = (legStartBone, side) => {
    const chain = unwrapMainChain(legStartBone, childrenMap, posMap, influenceMap, { minStep: 0.05, preferDir: 'down' });
    const thighNode = chain.find((n) => n.pos.y / 1.75 >= 0.42 && n.pos.y / 1.75 <= 0.60);
    const calfNode = chain.find((n) => n.pos.y / 1.75 >= 0.20 && n.pos.y / 1.75 <= 0.38);
    const footNode = chain.find((n) => n.pos.y / 1.75 >= 0.01 && n.pos.y / 1.75 <= 0.16);

    if (thighNode) {
      joints[`thigh${side}`] = thighNode.pos.clone();
      tagSubtree(thighNode.bone, `thigh${side}`, childrenMap, topologyGroupMap);
    }
    if (calfNode) {
      joints[`calf${side}`] = calfNode.pos.clone();
      // Override distal subtree starting at calfNode
      const stack = [calfNode.bone];
      while (stack.length) {
        const cb = stack.pop();
        if (!isBlacklistedBone(cb.name || '')) topologyGroupMap.set(cb.uuid, `calf${side}`);
        (childrenMap.get(cb.uuid) || []).forEach((x) => stack.push(x));
      }
    }
    if (footNode) {
      joints[`foot${side}`] = footNode.pos.clone();
      const stack = [footNode.bone];
      while (stack.length) {
        const fb = stack.pop();
        if (!isBlacklistedBone(fb.name || '')) topologyGroupMap.set(fb.uuid, `foot${side}`);
        (childrenMap.get(fb.uuid) || []).forEach((x) => stack.push(x));
      }
    }
  };

  unwrapLeg(pelvisHub.leftLegBranch.bone, 'L');
  unwrapLeg(pelvisHub.rightLegBranch.bone, 'R');

  // 3. Walk Up Spine to Locate Upper-Chest Hub (Arms + Neck/Head fork)
  let curSpine = pelvisHub.upBranch.bone;
  const spineChain = [];
  let upperChestHub = null;
  const visitedSpine = new Set();

  while (curSpine && !visitedSpine.has(curSpine.uuid)) {
    visitedSpine.add(curSpine.uuid);
    const p = posMap.get(curSpine.uuid);
    spineChain.push({ bone: curSpine, pos: p });
    topologyGroupMap.set(curSpine.uuid, 'torso');

    const ch = (childrenMap.get(curSpine.uuid) || []).filter((c) => !isBlacklistedBone(c.name || ''));
    let upHeadBranch = null;
    let leftArmBranch = null;
    let rightArmBranch = null;

    for (const c of ch) {
      const m = collectSubtreeMetrics(c, childrenMap, posMap, influenceMap);
      const cp = posMap.get(c.uuid);
      if (m.maxY > 1.44 && Math.abs(cp.x) < 0.08) {
        if (!upHeadBranch || m.maxY > upHeadBranch.m.maxY) upHeadBranch = { bone: c, pos: cp, m };
      } else if (m.maxX > 0.16 && cp.x > 0.02) {
        if (!leftArmBranch || m.maxX > leftArmBranch.m.maxX) leftArmBranch = { bone: c, pos: cp, m };
      } else if (m.minX < -0.16 && cp.x < -0.02) {
        if (!rightArmBranch || m.minX < rightArmBranch.m.minX) rightArmBranch = { bone: c, pos: cp, m };
      }
    }

    if (upHeadBranch && leftArmBranch && rightArmBranch) {
      upperChestHub = { bone: curSpine, pos: p, upHeadBranch, leftArmBranch, rightArmBranch };
      break;
    }

    // Advance upward along highest central spine child
    let nextCentral = null;
    let bestUpScore = -Infinity;
    for (const c of ch) {
      const cp = posMap.get(c.uuid);
      if (Math.abs(cp.x) > 0.09 || cp.y < p.y - 0.01) continue;
      const m = collectSubtreeMetrics(c, childrenMap, posMap, influenceMap);
      const score = m.maxY + (m.maxX - m.minX);
      if (score > bestUpScore) {
        bestUpScore = score;
        nextCentral = c;
      }
    }
    curSpine = nextCentral;
  }

  if (spineChain.length >= 2) {
    joints.spine = spineChain[0].pos.clone();
    joints.chest = spineChain[spineChain.length - 1].pos.clone();
  } else if (spineChain.length === 1) {
    joints.chest = spineChain[0].pos.clone();
  }

  // 4. Unwrap Neck -> Head & Left/Right Arms from Upper-Chest Hub
  if (upperChestHub) {
    const headChain = unwrapMainChain(upperChestHub.upHeadBranch.bone, childrenMap, posMap, influenceMap, {
      minStep: 0.03,
      preferDir: 'up',
    });
    const neckNode = headChain.find((n) => n.pos.y / 1.75 >= 0.75 && n.pos.y / 1.75 <= 0.87);
    const headNode = headChain.find((n) => n.pos.y / 1.75 >= 0.82 && n.pos.y / 1.75 <= 0.96 && (!neckNode || n.pos.y > neckNode.pos.y + 0.03));

    if (neckNode) {
      joints.neck = neckNode.pos.clone();
      topologyGroupMap.set(neckNode.bone.uuid, 'neck');
    }
    if (headNode) {
      joints.head = headNode.pos.clone();
      tagSubtree(headNode.bone, 'head', childrenMap, topologyGroupMap);
    }

    const unwrapArm = (armStartBone, side) => {
      const chain = unwrapMainChain(armStartBone, childrenMap, posMap, influenceMap, { minStep: 0.035 });
      if (chain.length === 0) return;

      let clavNode = null;
      let upperNode = null;
      let foreNode = null;
      let handNode = null;

      if (chain.length >= 4 && Math.abs(chain[0].pos.x) < 0.115) {
        clavNode = chain[0];
        upperNode = chain[1];
        foreNode = chain[2];
        handNode = chain[3];
      } else if (chain.length >= 3) {
        upperNode = chain[0];
        foreNode = chain[1];
        handNode = chain[2];
      } else if (chain.length === 2) {
        upperNode = chain[0];
        foreNode = chain[1];
      }

      if (clavNode) {
        joints[`clavicle${side}`] = clavNode.pos.clone();
        topologyGroupMap.set(clavNode.bone.uuid, `clavicle${side}`);
      }
      if (upperNode) {
        joints[`upperArm${side}`] = upperNode.pos.clone();
        tagSubtree(upperNode.bone, `upperArm${side}`, childrenMap, topologyGroupMap);
      }
      if (foreNode) {
        joints[`forearm${side}`] = foreNode.pos.clone();
        const stack = [foreNode.bone];
        while (stack.length) {
          const fb = stack.pop();
          if (!isBlacklistedBone(fb.name || '')) topologyGroupMap.set(fb.uuid, `forearm${side}`);
          (childrenMap.get(fb.uuid) || []).forEach((x) => stack.push(x));
        }
      }
      if (handNode) {
        joints[`hand${side}`] = handNode.pos.clone();
        const stack = [handNode.bone];
        while (stack.length) {
          const hb = stack.pop();
          if (!isBlacklistedBone(hb.name || '')) topologyGroupMap.set(hb.uuid, `hand${side}`);
          (childrenMap.get(hb.uuid) || []).forEach((x) => stack.push(x));
        }
      }
    };

    unwrapArm(upperChestHub.leftArmBranch.bone, 'L');
    unwrapArm(upperChestHub.rightArmBranch.bone, 'R');
  }

  // Enforce Left = +X, Right = -X symmetry sanity
  const checkSidePair = (kL, kR, minSep) => {
    const L = joints[kL];
    const R = joints[kR];
    if (!L || !R || Math.abs(L.x - R.x) < minSep || L.x * R.x > 0.002) {
      delete joints[kL];
      delete joints[kR];
      return;
    }
    if (L.x < R.x) {
      joints[kL] = R;
      joints[kR] = L;
    }
  };
  checkSidePair('clavicleL', 'clavicleR', 0.03);
  checkSidePair('upperArmL', 'upperArmR', 0.14);
  checkSidePair('forearmL', 'forearmR', 0.16);
  checkSidePair('handL', 'handR', 0.18);
  checkSidePair('thighL', 'thighR', 0.05);
  checkSidePair('calfL', 'calfR', 0.04);
  checkSidePair('footL', 'footR', 0.03);

  const coreKeys = [
    'head', 'neck', 'chest', 'spine', 'pelvis',
    'upperArmL', 'upperArmR', 'forearmL', 'forearmR', 'handL', 'handR',
    'thighL', 'thighR', 'calfL', 'calfR', 'footL', 'footR',
  ];
  let count = 0;
  coreKeys.forEach((k) => { if (joints[k]) count++; });

  return {
    joints,
    topologyGroupMap,
    count,
    confidence: count / 17,
  };
}
