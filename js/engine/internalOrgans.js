import * as THREE from 'three';
import { state } from '../state.js';
import { INTERNAL_ORGANS_DATA } from '../data/internalOrgansData.js';
import {
  organsGroup,
  getActiveModelGroup,
  clearGroupDeep,
  requestRender,
} from './sceneManager.js';
import { getTorsoMetricsAtY } from './silhouetteProfiler.js';

const organHolders = new Map(); // organId -> { group, meshes, baseScale, zoneScaleFn }
let organPulseStart = 0;
const ORGAN_PULSE_MS = 1600;

function makeOrganMat(colorHex, emissiveHex, roughness = 0.42) {
  return new THREE.MeshStandardMaterial({
    color: colorHex,
    emissive: emissiveHex,
    emissiveIntensity: 0.28,
    roughness,
    metalness: 0.06,
    transparent: false,
    opacity: 1.0,
  });
}

function addTagMesh(parent, geo, mat, organId) {
  const m = new THREE.Mesh(geo, mat);
  m.userData.organId = organId;
  m.renderOrder = 2;
  parent.add(m);
  return m;
}

function buildHeartMesh(id, data) {
  const grp = new THREE.Group();
  const mat = makeOrganMat(data.colorHex, data.emissiveHex, 0.36);
  const body = addTagMesh(grp, new THREE.SphereGeometry(0.036, 20, 16), mat, id);
  body.scale.set(0.86, 1.18, 0.78);
  body.rotation.z = 0.32;

  // Aortic arch & pulmonary trunk curve
  const archPts = [
    new THREE.Vector3(0, 0.025, 0),
    new THREE.Vector3(0.004, 0.056, -0.003),
    new THREE.Vector3(-0.012, 0.052, -0.012),
    new THREE.Vector3(-0.014, 0.010, -0.018),
  ];
  const archCurve = new THREE.CatmullRomCurve3(archPts);
  addTagMesh(grp, new THREE.TubeGeometry(archCurve, 14, 0.0085, 8, false), mat, id);

  return { group: grp, meshes: grp.children };
}

function buildLungMesh(id, data, isLeft) {
  const grp = new THREE.Group();
  const mat = makeOrganMat(data.colorHex, data.emissiveHex, 0.52);

  // Main upper/mid dome tapered cleanly toward apex
  const lobeMain = addTagMesh(grp, new THREE.CapsuleGeometry(0.034, 0.065, 10, 18), mat, id);
  lobeMain.scale.set(isLeft ? 0.92 : 1.05, 1.08, 0.76);
  lobeMain.rotation.z = isLeft ? -0.10 : 0.10;

  // Diaphragmatic wider lung base
  const baseGeo = new THREE.CylinderGeometry(0.034, 0.044, 0.042, 18);
  const base = addTagMesh(grp, baseGeo, mat, id);
  base.position.set(isLeft ? 0.006 : -0.004, -0.034, 0);
  base.scale.set(isLeft ? 0.92 : 1.04, 1.0, 0.74);

  return { group: grp, meshes: grp.children };
}

function buildLiverGallbladderMesh(id, data) {
  const grp = new THREE.Group();
  const liverMat = makeOrganMat(data.colorHex, data.emissiveHex, 0.44);
  const gbMat = makeOrganMat(data.accentHex || 0x10b981, 0x064e3b, 0.30);

  // Right wedge lobe
  const rightLobe = addTagMesh(grp, new THREE.SphereGeometry(0.046, 20, 16), liverMat, id);
  rightLobe.scale.set(1.25, 0.74, 0.72);
  rightLobe.position.set(-0.022, 0.004, 0);
  rightLobe.rotation.z = 0.24;

  // Left tapering lobe crossing midline under xiphoid
  const leftLobe = addTagMesh(grp, new THREE.SphereGeometry(0.030, 16, 14), liverMat, id);
  leftLobe.scale.set(1.45, 0.56, 0.56);
  leftLobe.position.set(0.028, 0.012, 0.004);
  leftLobe.rotation.z = 0.14;

  // Gallbladder nestled beneath inferior right lobe margin
  const gb = addTagMesh(grp, new THREE.CapsuleGeometry(0.0085, 0.016, 6, 12), gbMat, id);
  gb.position.set(-0.024, -0.025, 0.022);
  gb.rotation.set(0.45, 0, -0.35);

  return { group: grp, meshes: grp.children };
}

function buildStomachMesh(id, data) {
  const grp = new THREE.Group();
  const mat = makeOrganMat(data.colorHex, data.emissiveHex, 0.42);

  // Classic J-curve from fundus (LUQ) through body to pylorus (epigastric)
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.016, 0.036, -0.004),
    new THREE.Vector3(0.026, 0.004, 0.006),
    new THREE.Vector3(0.014, -0.026, 0.012),
    new THREE.Vector3(-0.016, -0.018, 0.010),
  ]);
  const jTube = addTagMesh(grp, new THREE.TubeGeometry(curve, 18, 0.019, 12, false), mat, id);
  jTube.scale.set(1.0, 1.0, 0.72);

  const fundus = addTagMesh(grp, new THREE.SphereGeometry(0.023, 14, 12), mat, id);
  fundus.position.set(0.020, 0.032, -0.002);
  fundus.scale.set(1.05, 1.05, 0.78);

  return { group: grp, meshes: grp.children };
}

function buildSpleenMesh(id, data) {
  const grp = new THREE.Group();
  const mat = makeOrganMat(data.colorHex, data.emissiveHex, 0.40);
  const bean = addTagMesh(grp, new THREE.CapsuleGeometry(0.016, 0.022, 8, 14), mat, id);
  bean.scale.set(0.75, 1.15, 0.95);
  bean.rotation.set(0.30, 0.20, -0.45);
  return { group: grp, meshes: grp.children };
}

function buildKidneyMesh(id, data, isLeft) {
  const grp = new THREE.Group();
  const mat = makeOrganMat(data.colorHex, data.emissiveHex, 0.38);

  const kidney = addTagMesh(grp, new THREE.CapsuleGeometry(0.0155, 0.024, 8, 14), mat, id);
  kidney.scale.set(0.84, 1.12, 0.65);
  kidney.rotation.z = isLeft ? -0.18 : 0.18;

  // Tiny adrenal cap on superior pole
  const adrenalMat = makeOrganMat(0xf59e0b, 0x451a03, 0.45);
  const adrenal = addTagMesh(grp, new THREE.ConeGeometry(0.010, 0.011, 10), adrenalMat, id);
  adrenal.position.set(isLeft ? -0.003 : 0.003, 0.024, 0);

  return { group: grp, meshes: grp.children };
}

function buildCecumAppendixMesh(id, data) {
  const grp = new THREE.Group();
  const mat = makeOrganMat(data.colorHex, data.emissiveHex, 0.48);

  // Ascending colon start + cecum pouch
  const cecum = addTagMesh(grp, new THREE.CapsuleGeometry(0.018, 0.032, 8, 14), mat, id);
  cecum.position.set(0, 0.010, 0);
  cecum.rotation.z = -0.12;

  // Vermiform appendix curving medially/downward
  const appCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.002, -0.012, 0.006),
    new THREE.Vector3(0.015, -0.026, 0.008),
    new THREE.Vector3(0.024, -0.036, 0.002),
  ]);
  const appMat = makeOrganMat(0xf43f5e, 0x4c0519, 0.35);
  addTagMesh(grp, new THREE.TubeGeometry(appCurve, 12, 0.0048, 8, false), appMat, id);

  return { group: grp, meshes: grp.children };
}

function buildBladderMesh(id, data) {
  const grp = new THREE.Group();
  const mat = makeOrganMat(data.colorHex, data.emissiveHex, 0.40);
  const dome = addTagMesh(grp, new THREE.SphereGeometry(0.026, 18, 14), mat, id);
  dome.scale.set(1.08, 0.92, 0.82);
  return { group: grp, meshes: grp.children };
}

export function buildInternalOrgansGroup() {
  if (!organsGroup) return;
  clearGroupDeep(organsGroup);
  organHolders.clear();

  const builders = {
    heart: () => buildHeartMesh('heart', INTERNAL_ORGANS_DATA.heart),
    lung_right: () => buildLungMesh('lung_right', INTERNAL_ORGANS_DATA.lung_right, false),
    lung_left: () => buildLungMesh('lung_left', INTERNAL_ORGANS_DATA.lung_left, true),
    liver_gallbladder: () => buildLiverGallbladderMesh('liver_gallbladder', INTERNAL_ORGANS_DATA.liver_gallbladder),
    stomach: () => buildStomachMesh('stomach', INTERNAL_ORGANS_DATA.stomach),
    spleen: () => buildSpleenMesh('spleen', INTERNAL_ORGANS_DATA.spleen),
    kidney_right: () => buildKidneyMesh('kidney_right', INTERNAL_ORGANS_DATA.kidney_right, false),
    kidney_left: () => buildKidneyMesh('kidney_left', INTERNAL_ORGANS_DATA.kidney_left, true),
    cecum_appendix: () => buildCecumAppendixMesh('cecum_appendix', INTERNAL_ORGANS_DATA.cecum_appendix),
    urinary_bladder: () => buildBladderMesh('urinary_bladder', INTERNAL_ORGANS_DATA.urinary_bladder),
  };

  for (const [id, buildFn] of Object.entries(builders)) {
    const built = buildFn();
    organsGroup.add(built.group);
    organHolders.set(id, {
      id,
      group: built.group,
      meshes: Array.from(built.meshes),
      highlighted: false,
      baseScaleVec: new THREE.Vector3(1, 1, 1),
    });
  }

  updateInternalOrgansTransform();
}

/**
 * Anchors and ellipsoid-clamps every organ cleanly inside the calibrated torso cavity
 * so organs follow Calibration Sliders / Manual Taps and never protrude outside slender anime models.
 */
export function updateInternalOrgansTransform() {
  if (!organsGroup) return;
  const active = Boolean(state.showInternalOrgans && getActiveModelGroup());
  organsGroup.visible = active;
  if (organHolders.size === 0) return;

  const a = state.anchors;
  const thoraxSpan = Math.max(0.10, a.yClavicle - a.yXiphoid);
  const abdomenSpan = Math.max(0.14, a.yXiphoid - a.yPubis);
  const thoraxScaleY = THREE.MathUtils.clamp(thoraxSpan / 0.165, 0.60, 1.24);
  const abdomenScaleY = THREE.MathUtils.clamp(abdomenSpan / 0.33, 0.64, 1.26);

  // Target anchors along anatomical axis (+X = Left, -X = Right, +Z = Anterior)
  // Lungs & Heart are anchored strictly inside the thoracic cage (yClavicle..yXiphoid)
  const specs = {
    heart: {
      y: THREE.MathUtils.lerp(a.ySternalAngle, a.yXiphoid, 0.56),
      normX: 0.16,
      normZ: 0.24,
      rApprox: 0.038,
      rx: 0.96, ry: 0.96, rz: 0.96,
      region: 'thorax',
    },
    lung_right: {
      y: THREE.MathUtils.lerp(a.yClavicle, a.yXiphoid, 0.44),
      normX: -0.44,
      normZ: 0.02,
      rApprox: 0.042,
      rx: 0.90, ry: 0.92, rz: 0.86,
      region: 'thorax',
    },
    lung_left: {
      y: THREE.MathUtils.lerp(a.yClavicle, a.yXiphoid, 0.43),
      normX: 0.46,
      normZ: -0.02,
      rApprox: 0.040,
      rx: 0.88, ry: 0.92, rz: 0.86,
      region: 'thorax',
    },
    liver_gallbladder: {
      y: THREE.MathUtils.lerp(a.yXiphoid, a.ySubcostal, 0.36),
      normX: -0.22,
      normZ: 0.18,
      rApprox: 0.045,
      rx: 0.94, ry: 0.90, rz: 0.86,
      region: 'abdomen',
    },
    stomach: {
      y: THREE.MathUtils.lerp(a.yXiphoid, a.ySubcostal, 0.54),
      normX: 0.24,
      normZ: 0.14,
      rApprox: 0.035,
      rx: 0.90, ry: 0.90, rz: 0.84,
      region: 'abdomen',
    },
    spleen: {
      y: THREE.MathUtils.lerp(a.yXiphoid, a.ySubcostal, 0.40),
      normX: 0.54,
      normZ: -0.24,
      rApprox: 0.024,
      rx: 0.88, ry: 0.88, rz: 0.88,
      region: 'abdomen',
    },
    // Right kidney is slightly LOWER than left kidney due to the right hepatic lobe
    kidney_right: {
      y: THREE.MathUtils.lerp(a.ySubcostal, a.yUmbilicus, 0.50),
      normX: -0.38,
      normZ: -0.36,
      rApprox: 0.024,
      rx: 0.90, ry: 0.94, rz: 0.88,
      region: 'abdomen',
    },
    kidney_left: {
      y: THREE.MathUtils.lerp(a.ySubcostal, a.yUmbilicus, 0.20),
      normX: 0.38,
      normZ: -0.36,
      rApprox: 0.024,
      rx: 0.90, ry: 0.94, rz: 0.88,
      region: 'abdomen',
    },
    cecum_appendix: {
      y: THREE.MathUtils.lerp(a.yIntertubercular, a.yPubis, 0.46),
      normX: -0.44,
      normZ: 0.16,
      rApprox: 0.025,
      rx: 0.90, ry: 0.90, rz: 0.86,
      region: 'abdomen',
    },
    urinary_bladder: {
      y: THREE.MathUtils.lerp(a.yIntertubercular, a.yPubis, 0.80),
      normX: 0,
      normZ: 0.22,
      rApprox: 0.025,
      rx: 0.88, ry: 0.86, rz: 0.84,
      region: 'abdomen',
    },
  };

  for (const [id, spec] of Object.entries(specs)) {
    const holder = organHolders.get(id);
    if (!holder) continue;

    const m = getTorsoMetricsAtY(state.silhouetteProfile, spec.y, a.torsoHalfWidth, a.zTorsoMid);
    // Guard against flared skirts/coats inflating PMX slice halfWidth or shifting centerZ
    const safeHalfW = Math.min(m.halfWidth, a.torsoHalfWidth * 1.15);
    const cavityHalfW = Math.max(0.052, safeHalfW * 0.72);
    const rawDepth = THREE.MathUtils.clamp(m.frontZ - m.backZ, 0.075, safeHalfW * 1.9);
    const cavityHalfZ = Math.max(0.036, rawDepth * 0.36);

    const widthScale = THREE.MathUtils.clamp(cavityHalfW / 0.095, 0.60, 1.28);
    const depthScale = THREE.MathUtils.clamp(cavityHalfZ / 0.058, 0.60, 1.24);
    const regionScaleY = spec.region === 'thorax' ? thoraxScaleY : abdomenScaleY;

    const sx = spec.rx * widthScale;
    const sy = spec.ry * regionScaleY;
    const sz = spec.rz * depthScale;

    let lx = spec.normX * cavityHalfW;
    let lz = spec.normZ * cavityHalfZ;

    // Anti-protrusion ellipsoid clamp keeping organ radius cleanly inside torso wall
    const usableW = Math.max(0.02, cavityHalfW - spec.rApprox * sx * 0.45);
    const usableZ = Math.max(0.018, cavityHalfZ - spec.rApprox * sz * 0.45);
    const ellipNorm = (lx / usableW) ** 2 + (lz / usableZ) ** 2;
    if (ellipNorm > 0.82) {
      const k = Math.sqrt(0.82 / ellipNorm);
      lx *= k;
      lz *= k;
    }

    const safeCenterZ = Math.abs(m.centerZ - a.zTorsoMid) > 0.07 ? a.zTorsoMid : m.centerZ;
    holder.group.position.set(m.centerX + lx, spec.y, safeCenterZ + lz);
    holder.baseScaleVec.set(sx, sy, sz);
    holder.group.scale.copy(holder.baseScaleVec);
  }

  requestRender('organs-transform');
}

function applyOrganVisualState(selectedIds) {
  const hasSelection = selectedIds.length > 0;
  const selectedSet = new Set(selectedIds);

  for (const holder of organHolders.values()) {
    const isSel = selectedSet.has(holder.id);
    holder.highlighted = isSel;
    const mult = isSel ? 1.09 : 1.0;
    holder.group.scale.copy(holder.baseScaleVec).multiplyScalar(mult);

    for (const m of holder.meshes) {
      const mat = m.material;
      if (!mat) continue;
      if (isSel) {
        mat.emissiveIntensity = 0.85;
        mat.transparent = false;
        mat.opacity = 1.0;
        mat.depthWrite = true;
      } else if (hasSelection) {
        mat.emissiveIntensity = 0.14;
        mat.transparent = true;
        mat.opacity = 0.46;
        mat.depthWrite = true;
      } else {
        mat.emissiveIntensity = 0.28;
        mat.transparent = false;
        mat.opacity = 1.0;
        mat.depthWrite = true;
      }
      mat.needsUpdate = true;
    }
  }
}

export function highlightOrgansForZone(zoneId) {
  if (!zoneId) {
    clearOrganHighlights();
    return [];
  }
  const matched = [];
  for (const [id, data] of Object.entries(INTERNAL_ORGANS_DATA)) {
    if (data.linkedZones.includes(zoneId)) {
      matched.push(id);
    }
  }
  state.activeHighlightedOrganIds = matched;
  applyOrganVisualState(matched);
  if (matched.length > 0) {
    organPulseStart = performance.now();
  }
  requestRender('organ-highlight');
  return matched;
}

export function highlightOrganById(organId) {
  if (!organId || !INTERNAL_ORGANS_DATA[organId]) {
    clearOrganHighlights();
    return [];
  }
  state.activeHighlightedOrganIds = [organId];
  applyOrganVisualState([organId]);
  organPulseStart = performance.now();
  requestRender('organ-highlight-id');
  return [organId];
}

export function clearOrganHighlights() {
  if (state.activeHighlightedOrganIds.length === 0) return;
  state.activeHighlightedOrganIds = [];
  applyOrganVisualState([]);
  requestRender('organ-clear');
}

export function updateOrganPulse(now) {
  if (!organsGroup?.visible || state.activeHighlightedOrganIds.length === 0) {
    return false;
  }
  const elapsed = now - organPulseStart;
  if (elapsed >= ORGAN_PULSE_MS) {
    // End gently in crisp highlighted state
    for (const id of state.activeHighlightedOrganIds) {
      const holder = organHolders.get(id);
      if (holder) {
        holder.group.scale.copy(holder.baseScaleVec).multiplyScalar(1.08);
        holder.meshes.forEach((m) => {
          if (m.material) m.material.emissiveIntensity = 0.72;
        });
      }
    }
    return false;
  }
  const wave = 0.5 + 0.5 * Math.sin(elapsed * 0.012);
  for (const id of state.activeHighlightedOrganIds) {
    const holder = organHolders.get(id);
    if (holder) {
      holder.group.scale.copy(holder.baseScaleVec).multiplyScalar(1.05 + wave * 0.07);
      holder.meshes.forEach((m) => {
        if (m.material) m.material.emissiveIntensity = 0.52 + wave * 0.55;
      });
    }
  }
  return true;
}

export function getOrganRaycastMeshes() {
  if (!organsGroup?.visible) return [];
  const out = [];
  for (const holder of organHolders.values()) {
    holder.meshes.forEach((m) => out.push(m));
  }
  return out;
}
