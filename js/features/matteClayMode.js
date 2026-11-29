import * as THREE from 'three';
import { state } from '../state.js';
import { requestRender } from '../engine/sceneManager.js';
import { applyClothesXray } from '../engine/modelLoader.js';

// Tracks swapped meshes -> original Material or Material[] reference (never mutates or disposes originals)
const swappedOriginalMaterials = new Map();
// Tracks temporary MeshStandardMaterial instances created for Matte Clay so every single one is disposed on disable
const tempClayMaterials = new Set();

function isMaterialFacial(mat) {
  return Boolean(mat?.userData?.isFacialProtected || mat?.userData?.isFacialFeature);
}

function getEffectiveRoleForMesh(mesh) {
  const ov = state.meshOverrides.get(mesh.uuid) || 'auto';
  if (ov !== 'auto') return ov;
  return state.meshRoleAuto.get(mesh.uuid) || 'auto';
}

function getEffectiveRoleForSlot(mat) {
  const ov = state.materialOverrides.get(mat) || 'auto';
  if (ov !== 'auto') return ov;
  return state.materialRoleAuto.get(mat) || 'auto';
}

function createClayMaterial({ isClothes = false, isHidden = false } = {}) {
  const clayMat = new THREE.MeshStandardMaterial({
    color: isClothes ? 0xcbd5e1 : 0xd6d3cd,
    roughness: 1.0,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  clayMat.visible = !isHidden;
  clayMat.userData = { isTempMatteClay: true };
  tempClayMaterials.add(clayMat);
  return clayMat;
}

function disposeTempClayMaterials() {
  for (const mat of tempClayMaterials) {
    if (mat && typeof mat.dispose === 'function') {
      mat.dispose();
    }
  }
  tempClayMaterials.clear();
}

/**
 * Restores 100% of original mesh materials verbatim and disposes every temporary clay material.
 */
export function disableMatteClayMode({ rerender = true } = {}) {
  for (const [mesh, origMaterial] of swappedOriginalMaterials.entries()) {
    if (mesh && origMaterial) {
      mesh.material = origMaterial;
    }
  }
  swappedOriginalMaterials.clear();
  disposeTempClayMaterials();
  state.matteClayMode = false;

  syncMatteClayUI();
  if (rerender) {
    applyClothesXray();
    requestRender('matte-clay-off');
  }
}

/**
 * Applies temporary Matte Clay MeshStandardMaterial (roughness: 1, metalness: 0)
 * according to `state.matteClayScope`:
 * - 'body_keep_face' (default): swaps all non-facial meshes/slots (clothes + body) so 3D maps & landmarks stand out cleanly.
 * - 'clothes_only': swaps only clothes ('outer') category to neutral matte clay.
 */
export function applyMatteClayMode() {
  // First restore any prior swapped references cleanly so toggling scope never nests clay materials
  for (const [mesh, origMaterial] of swappedOriginalMaterials.entries()) {
    if (mesh && origMaterial) {
      mesh.material = origMaterial;
    }
  }
  swappedOriginalMaterials.clear();
  disposeTempClayMaterials();

  if (!state.matteClayMode || state.allMeshes.length === 0) {
    syncMatteClayUI();
    applyClothesXray();
    requestRender('matte-clay-inactive');
    return;
  }

  const scope = state.matteClayScope || 'body_keep_face';

  for (const mesh of state.allMeshes) {
    if (!mesh || !mesh.material) continue;

    if (Array.isArray(mesh.material) && state.hasMultiMaterialSlots) {
      const origMats = mesh.material;
      let changedAny = false;
      const nextMats = origMats.map((m) => {
        if (!m) return m;
        const role = getEffectiveRoleForSlot(m);
        if (role === 'hidden') return m;
        if (isMaterialFacial(m)) return m;
        if (scope === 'clothes_only' && role !== 'outer') return m;
        changedAny = true;
        return createClayMaterial({ isClothes: role === 'outer', isHidden: false });
      });
      if (changedAny) {
        swappedOriginalMaterials.set(mesh, origMats);
        mesh.material = nextMats;
      }
      continue;
    }

    const role = getEffectiveRoleForMesh(mesh);
    if (role === 'hidden') continue;

    const singleMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    if (isMaterialFacial(singleMat)) continue;
    if (scope === 'clothes_only' && role !== 'outer') continue;

    swappedOriginalMaterials.set(mesh, mesh.material);
    const clay = createClayMaterial({ isClothes: role === 'outer', isHidden: false });
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(() => clay) : clay;
  }

  syncMatteClayUI();
  requestRender('matte-clay-on');
}

/**
 * Cleans up Matte Clay state safely when a new model is loaded (disposes old temp clay materials).
 */
export function resetMatteClayOnModelChange() {
  swappedOriginalMaterials.clear();
  disposeTempClayMaterials();
  state.matteClayMode = false;
  syncMatteClayUI();
}

export function syncMatteClayUI() {
  const ind = document.getElementById('matte-clay-indicator');
  if (ind) {
    ind.textContent = state.matteClayMode ? 'เปิด' : 'ปิด';
    ind.classList.toggle('is-on', Boolean(state.matteClayMode));
  }
  const scopeBar = document.getElementById('matte-clay-scope-bar');
  if (scopeBar) {
    scopeBar.classList.toggle('hidden', !state.matteClayMode);
  }
  document.querySelectorAll('[data-clay-scope]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.clayScope === (state.matteClayScope || 'body_keep_face'));
  });
}

let clayBound = false;

export function initMatteClayUI({ showToast } = {}) {
  if (clayBound) return;
  clayBound = true;

  syncMatteClayUI();

  document.getElementById('btn-toggle-matte-clay')?.addEventListener('click', () => {
    if (state.allMeshes.length === 0) {
      if (showToast) showToast('กรุณาโหลดโมเดลก่อนเปิดโหมดหุ่นปูน');
      return;
    }
    const next = !state.matteClayMode;
    if (next) {
      state.matteClayMode = true;
      applyMatteClayMode();
      if (showToast) {
        showToast('เปิดโหมดหุ่นปูน (Matte Clay) — เส้นแผนที่ 3D และหมุดคลินิกเด่นชัดขึ้น');
      }
    } else {
      disableMatteClayMode({ rerender: true });
      if (showToast) showToast('ปิดโหมดหุ่นปูนและคืนค่าพื้นผิวเดิม 100% แล้ว');
    }
  });

  document.querySelectorAll('[data-clay-scope]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.matteClayScope = btn.dataset.clayScope;
      if (state.matteClayMode) {
        applyMatteClayMode();
        if (showToast) {
          showToast(
            state.matteClayScope === 'clothes_only'
              ? 'หุ่นปูน: เฉพาะหมวดชุด'
              : 'หุ่นปูน: ทั้งตัว (เว้นใบหน้า/ตา)'
          );
        }
      } else {
        syncMatteClayUI();
      }
    });
  });
}
