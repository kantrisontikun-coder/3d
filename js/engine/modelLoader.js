import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

import { state } from '../state.js';
import {
  scene,
  camera,
  controls,
  getActiveModelGroup,
  setActiveModelGroup,
  hideSurfaceMarkers,
} from './sceneManager.js';
import {
  normalizeModelToStandardHeight,
  extractValidatedSkeleton,
} from './skeletonEngine.js';
import { buildSilhouetteProfile } from './silhouetteProfiler.js';
import {
  computeBaseAnchors,
  cancelManualCalibration,
} from './calibrationManager.js';
import { clearSurfaceLandmarks } from './landmarksOverlay.js';
import {
  saveModelRecord,
  touchModelRecord,
  getModelCalibration,
} from '../storage/modelStore.js';

const TEXTURE_KEYS = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'emissiveMap',
  'aoMap',
  'alphaMap',
  'bumpMap',
  'displacementMap',
  'lightMap',
  'envMap',
  'specularMap',
];

const gltfLoader = new GLTFLoader();
const dracoLoader = new DRACOLoader();
dracoLoader.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
gltfLoader.setDRACOLoader(dracoLoader);
gltfLoader.setMeshoptDecoder(MeshoptDecoder);

export function isOuterClothesMesh(mesh) {
  const n = (mesh.name || '').toLowerCase();
  const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  const mn = mats.map((m) => (m?.name || '').toLowerCase()).join(' ');
  const s = `${n} ${mn}`;
  return /cloth|hair|bang|braid|ponytail|flower|petal|feather|metal|skirt|dress|cape|cloak|veil|ribbon|ornament|hat|jacket|coat|sleeve|wing|butterfly|shawl|scarf|bow|frill|lace|pouch|belt|weapon|prop|acc|deco|halo|fx|glow|armor|robe|shirt|hoodie|sweater|vest|outfit/i.test(s);
}

export function isInnerBodyMesh(mesh) {
  if (isOuterClothesMesh(mesh)) return false;
  const n = (mesh.name || '').toLowerCase();
  const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  const mn = mats.map((m) => (m?.name || '').toLowerCase()).join(' ');
  const s = `${n} ${mn}`;
  return /body|skin|face|head|torso|neck|arm|hand|leg|thigh|foot|ear|eye|mouth|pants|tacet|bandage|stocking|tight/i.test(s);
}

function disposeMaterialAndTextures(mat) {
  if (!mat) return;
  for (const key of TEXTURE_KEYS) {
    const tex = mat[key];
    if (tex && typeof tex.dispose === 'function') {
      tex.dispose();
    }
  }
  if (typeof mat.dispose === 'function') {
    mat.dispose();
  }
}

export function clearActiveModel() {
  cancelManualCalibration(null);
  clearSurfaceLandmarks();
  hideSurfaceMarkers();

  const existing = getActiveModelGroup();
  if (existing) {
    scene.remove(existing);
    const disposedGeos = new Set();
    const disposedMats = new Set();
    existing.traverse((c) => {
      if (c.isMesh) {
        if (c.geometry && !disposedGeos.has(c.geometry)) {
          disposedGeos.add(c.geometry);
          c.geometry.dispose();
        }
        const mats = Array.isArray(c.material) ? c.material : [c.material];
        mats.forEach((m) => {
          if (m && !disposedMats.has(m)) {
            disposedMats.add(m);
            disposeMaterialAndTextures(m);
          }
        });
      }
    });
    setActiveModelGroup(null);
  }

  state.innerMeshes = [];
  state.outerMeshes = [];
  state.allMeshes = [];
  state.meshRoleAuto.clear();
  state.meshOverrides.clear();
  state.outerOrigState.clear();
  state.joints = {};
  state.boneGroupMap.clear();
  state.silhouetteProfile = null;
  state.hasSkeleton = false;
  state.validatedBoneCount = 0;
  state.hasManualCalib = false;
  state.manualCalibMode = 'none';
  state.manualPoints = { neckY: null, xiphoidY: null, umbilicusY: null, pubisY: null };
  state.currentModelName = null;
  state.currentModelIsDemo = false;
  state.calibBadgeText = 'Loading...';
}

function registerMeshes(model) {
  model.traverse((child) => {
    if (!child.isMesh) return;
    const origMats = Array.isArray(child.material) ? child.material : [child.material];
    const cloned = origMats.map((m) => {
      const c = m.clone();
      c.side = THREE.DoubleSide;
      return c;
    });
    child.material = cloned.length === 1 ? cloned[0] : cloned;

    cloned.forEach((m) => {
      state.outerOrigState.set(m, {
        transparent: m.transparent,
        opacity: m.opacity,
        depthWrite: m.depthWrite,
      });
    });

    state.allMeshes.push(child);
    if (isOuterClothesMesh(child)) {
      state.meshRoleAuto.set(child.uuid, 'outer');
      state.outerMeshes.push(child);
    } else if (isInnerBodyMesh(child)) {
      state.meshRoleAuto.set(child.uuid, 'inner');
      state.innerMeshes.push(child);
    } else {
      state.meshRoleAuto.set(child.uuid, 'auto');
    }
    state.meshOverrides.set(child.uuid, 'auto');
  });
}

export function recomputeMeshBuckets() {
  state.innerMeshes = [];
  state.outerMeshes = [];

  for (const mesh of state.allMeshes) {
    const override = state.meshOverrides.get(mesh.uuid) || 'auto';
    if (override === 'hidden') {
      mesh.visible = false;
      continue;
    }
    mesh.visible = true;

    const effective = override === 'auto' ? (state.meshRoleAuto.get(mesh.uuid) || 'auto') : override;
    if (effective === 'outer') {
      state.outerMeshes.push(mesh);
    } else if (effective === 'inner') {
      state.innerMeshes.push(mesh);
    }
  }
  applyClothesXray();
}

export function applyClothesXray() {
  const btn = document.getElementById('btn-xray-clothes');
  if (btn) {
    btn.classList.toggle('active-tool', state.xrayClothes);
  }

  for (const mesh of state.allMeshes) {
    const override = state.meshOverrides.get(mesh.uuid) || 'auto';
    if (override === 'hidden') {
      mesh.visible = false;
      continue;
    }
    mesh.visible = true;

    const isOuter = state.outerMeshes.includes(mesh);
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    mats.forEach((m) => {
      const orig = state.outerOrigState.get(m);
      if (!orig) return;
      if (isOuter && state.xrayClothes) {
        m.transparent = true;
        m.opacity = state.clothesOpacity;
        m.depthWrite = false;
      } else {
        m.transparent = orig.transparent;
        m.opacity = orig.opacity;
        m.depthWrite = orig.depthWrite;
      }
      m.needsUpdate = true;
    });
  }
}

async function finalizeLoadedModel(model, modelName, { isDemo = false, showToast, onAfterFinalize }) {
  state.currentModelName = modelName;
  state.currentModelIsDemo = isDemo;

  registerMeshes(model);

  const { zTorsoMid } = normalizeModelToStandardHeight(model, state.innerMeshes, state.allMeshes);
  state.zTorsoMid = zTorsoMid;

  const { joints, count, boneGroupMap } = extractValidatedSkeleton(model);
  state.joints = joints;
  state.validatedBoneCount = count;
  state.hasSkeleton = count >= 6;
  state.boneGroupMap = boneGroupMap;

  // Build Cross-Sectional Silhouette Profile
  const profileMeshes = state.innerMeshes.length > 0 ? state.innerMeshes : state.allMeshes;
  state.silhouetteProfile = buildSilhouetteProfile(profileMeshes, state.boneGroupMap, 0.132, zTorsoMid);

  // Restore saved calibration for this model if present
  state.yOffset = 0;
  state.torsoScale = 1.0;
  const savedCalib = !isDemo ? await getModelCalibration(modelName) : null;
  if (savedCalib) {
    if (savedCalib.presetKey) state.presetKey = savedCalib.presetKey;
    state.yOffset = savedCalib.yOffset ?? 0;
    state.torsoScale = savedCalib.torsoScale ?? 1.0;
    if (savedCalib.hasManualCalib && savedCalib.manualPoints?.neckY && savedCalib.manualPoints?.pubisY) {
      state.hasManualCalib = true;
      state.manualCalibMode = savedCalib.manualCalibMode || '2tap';
      state.manualPoints = { ...savedCalib.manualPoints };
    }
  }

  computeBaseAnchors();
  applyClothesXray();

  camera.position.set(0, 1.08, zTorsoMid + 2.38);
  controls.target.set(0, 1.02, zTorsoMid);
  controls.update();

  document.getElementById('welcome-overlay')?.classList.add('hidden');

  if (onAfterFinalize) onAfterFinalize();

  if (showToast) {
    const restoredTag = savedCalib ? ' • โหลดค่าปรับเทียบเดิม ✓' : '';
    showToast(`โหลด ${modelName} สำเร็จ (${state.calibBadgeText}${restoredTag})`);
  }
}

export async function loadCharacterFromBuffer(arrayBuffer, fileName, callbacks = {}) {
  const { showToast, onAfterFinalize, saveToStore = false, fileObj = null } = callbacks;
  const blob = new Blob([arrayBuffer], { type: 'model/gltf-binary' });
  const url = URL.createObjectURL(blob);
  if (showToast) showToast('กำลังโหลดและวิเคราะห์โครงสร้างโมเดล...');

  return new Promise((resolve) => {
    gltfLoader.load(
      url,
      async (gltf) => {
        URL.revokeObjectURL(url);
        clearActiveModel();

        const model = gltf.scene;
        const grp = new THREE.Group();
        grp.add(model);
        setActiveModelGroup(grp);
        scene.add(grp);

        if (saveToStore && fileObj) {
          try {
            await saveModelRecord(fileObj);
          } catch (err) {
            if (err.code === 'QUOTA_EXCEEDED' && showToast) {
              showToast('พื้นที่บันทึกในเครื่องเต็ม (โมเดลยังเปิดใช้งานได้ปกติ)');
            }
          }
        }

        await finalizeLoadedModel(model, fileName, {
          isDemo: false,
          showToast,
          onAfterFinalize,
        });
        resolve(true);
      },
      undefined,
      (err) => {
        URL.revokeObjectURL(url);
        console.error('GLTF load error:', err);
        if (showToast) showToast('ไม่สามารถเปิดไฟล์ .glb/.gltf นี้ได้');
        resolve(false);
      }
    );
  });
}

export async function loadCharacterGLB(file, callbacks = {}) {
  const buf = await file.arrayBuffer();
  return loadCharacterFromBuffer(buf, file.name, {
    ...callbacks,
    saveToStore: true,
    fileObj: file,
  });
}

export async function loadSavedRecord(rec, callbacks = {}) {
  await touchModelRecord(rec);
  return loadCharacterFromBuffer(rec.data, rec.name, {
    ...callbacks,
    saveToStore: false,
  });
}

export async function loadDemoMannequin(callbacks = {}) {
  const { showToast, onAfterFinalize } = callbacks;
  clearActiveModel();

  const model = new THREE.Group();
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xe6d6d2, roughness: 0.48, metalness: 0.05 });
  const dressMat = new THREE.MeshStandardMaterial({ color: 0x451829, roughness: 0.62, metalness: 0.08, side: THREE.DoubleSide });

  const addMesh = (geo, mat, name, pos, scale = [1, 1, 1], rot = [0, 0, 0]) => {
    const m = new THREE.Mesh(geo, mat);
    m.name = name;
    m.position.set(...pos);
    m.scale.set(...scale);
    m.rotation.set(...rot);
    model.add(m);
    return m;
  };

  // Stylized Proportional Mannequin (H = 1.75m, Anime/Game proportion)
  addMesh(new THREE.SphereGeometry(0.098, 28, 22), skinMat, 'body_head', [0, 1.635, 0], [0.86, 1.14, 0.96]);
  addMesh(new THREE.CylinderGeometry(0.040, 0.046, 0.105, 20), skinMat, 'body_neck', [0, 1.47, 0]);
  addMesh(new THREE.CapsuleGeometry(0.114, 0.21, 14, 24), skinMat, 'body_chest', [0, 1.26, 0], [1.06, 1.0, 0.68]);
  addMesh(new THREE.CylinderGeometry(0.090, 0.102, 0.14, 22), skinMat, 'body_waist', [0, 1.10, 0], [1.02, 1.0, 0.66]);
  addMesh(new THREE.CapsuleGeometry(0.112, 0.08, 12, 24), skinMat, 'body_pelvis', [0, 0.95, 0], [1.14, 0.94, 0.72]);

  // Arms (A-Pose)
  [-1, 1].forEach((s) => {
    addMesh(new THREE.SphereGeometry(0.045, 16, 14), skinMat, `body_shoulder_${s}`, [s * 0.168, 1.38, 0]);
    addMesh(new THREE.CapsuleGeometry(0.034, 0.23, 10, 16), skinMat, `body_uarm_${s}`, [s * 0.245, 1.255, 0], [1, 1, 1], [0, 0, s * 0.52]);
    addMesh(new THREE.CapsuleGeometry(0.027, 0.24, 10, 16), skinMat, `body_farm_${s}`, [s * 0.375, 1.055, 0.015], [1, 1, 1], [0, 0, s * 0.54]);
    addMesh(new THREE.SphereGeometry(0.031, 14, 12), skinMat, `body_hand_${s}`, [s * 0.46, 0.915, 0.02], [0.85, 1.45, 0.55], [0, 0, s * 0.52]);
  });

  // Legs
  [-1, 1].forEach((s) => {
    addMesh(new THREE.CapsuleGeometry(0.060, 0.36, 12, 18), skinMat, `body_thigh_${s}`, [s * 0.082, 0.70, 0]);
    addMesh(new THREE.SphereGeometry(0.045, 16, 14), skinMat, `body_knee_${s}`, [s * 0.082, 0.495, 0.006]);
    addMesh(new THREE.CapsuleGeometry(0.042, 0.34, 12, 18), skinMat, `body_calf_${s}`, [s * 0.082, 0.27, -0.004]);
    addMesh(new THREE.BoxGeometry(0.066, 0.055, 0.17), skinMat, `body_foot_${s}`, [s * 0.082, 0.028, 0.04]);
  });

  // Outer Dress Shell (for testing X-Ray Clothes & Layer Inspector)
  addMesh(new THREE.CylinderGeometry(0.130, 0.235, 0.42, 28, 1, true), dressMat, 'clothes_skirt', [0, 0.92, 0], [1.0, 1.0, 0.78]);
  addMesh(new THREE.CylinderGeometry(0.126, 0.112, 0.25, 28, 1, true), dressMat, 'clothes_bodice', [0, 1.26, 0], [1.08, 1.0, 0.74]);

  // Humanoid Bone Hierarchy
  const makeBone = (name, pos, parent) => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(...pos);
    (parent || model).add(b);
    return b;
  };
  const pelvis = makeBone('Pelvis', [0, 0.95, 0]);
  const spine = makeBone('Spine', [0, 0.12, 0], pelvis);
  const chest = makeBone('Spine2', [0, 0.20, 0], spine);
  const neck = makeBone('Neck', [0, 0.155, 0], chest);
  makeBone('Head', [0, 0.125, 0], neck);

  [{ tag: 'L', s: 1 }, { tag: 'R', s: -1 }].forEach(({ tag, s }) => {
    const uArm = makeBone(`UpperArm_${tag}`, [s * 0.17, 0.11, 0], chest);
    const fArm = makeBone(`Forearm_${tag}`, [s * 0.145, -0.22, 0.01], uArm);
    makeBone(`Hand_${tag}`, [s * 0.13, -0.21, 0.01], fArm);

    const thigh = makeBone(`Thigh_${tag}`, [s * 0.082, -0.045, 0], pelvis);
    const calf = makeBone(`Calf_${tag}`, [0, -0.41, 0], thigh);
    makeBone(`Foot_${tag}`, [0, -0.37, 0], calf);
  });

  const grp = new THREE.Group();
  grp.add(model);
  setActiveModelGroup(grp);
  scene.add(grp);

  await finalizeLoadedModel(model, 'หุ่นตัวอย่าง (Demo)', {
    isDemo: true,
    showToast,
    onAfterFinalize,
  });
}
