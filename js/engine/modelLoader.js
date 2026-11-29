import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

import { state } from '../state.js';
import {
  scene,
  clinicalOverlayGroup,
  getActiveModelGroup,
  setActiveModelGroup,
  hideSurfaceMarkers,
  clearGroupDeep,
  applyLightingProfile,
  enhanceTextureSharpness,
  computeModelVisualBounds,
  frameCameraToModel,
  requestRender,
} from './sceneManager.js';
import {
  normalizeModelToStandardHeight,
  extractValidatedSkeleton,
} from './skeletonEngine.js';
import { buildSilhouetteProfile } from './silhouetteProfiler.js';
import {
  computeBaseAnchors,
  detectAutoPreset,
  cancelManualCalibration,
} from './calibrationManager.js';
import { clearSurfaceLandmarks } from './landmarksOverlay.js';
import {
  buildInternalOrgansGroup,
  updateInternalOrgansTransform,
  clearOrganHighlights,
} from './internalOrgans.js';
import {
  translateLayerName,
  deduplicateEnglishNames,
} from '../data/materialNameTranslator.js';
import {
  saveModelFromBuffer,
  saveMmdBundle,
  getMmdBundle,
  touchModelMeta,
  getModelRecord,
  getModelCalibration,
} from '../storage/modelStore.js';
import {
  loadMMDFromBuffer,
  loadMMDFromUrl,
  fetchArrayBufferWithProgress,
  collectMmdBundleTextures,
  normalizeBundleTexKey,
  abortActiveOnlineLoad,
  createActiveLoadController,
  clearActiveLoadController,
} from './mmdLoader.js';

let activeModelLoadSeq = 0;
let activeOfflineBlobUrls = [];

export function revokeActiveOfflineBlobUrls() {
  if (activeOfflineBlobUrls.length === 0) return;
  for (const u of activeOfflineBlobUrls) {
    try {
      URL.revokeObjectURL(u);
    } catch {
      // ignore
    }
  }
  activeOfflineBlobUrls = [];
}

function beginLoadSeq() {
  abortActiveOnlineLoad();
  return ++activeModelLoadSeq;
}

const gltfLoader = new GLTFLoader();
const dracoLoader = new DRACOLoader();
dracoLoader.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
gltfLoader.setDRACOLoader(dracoLoader);
gltfLoader.setMeshoptDecoder(MeshoptDecoder);

const OUTER_CLOTHES_RE = /cloth|hair|bang|braid|ponytail|twintail|flower|petal|feather|metal|skirt|dress|cape|cloak|veil|ribbon|ornament|hat|jacket|coat|sleeve|wing|butterfly|shawl|scarf|bow|frill|lace|pouch|belt|weapon|prop|acc|deco|halo|fx|glow|armor|robe|shirt|hoodie|sweater|vest|outfit|shoe|boot|heel|stocking|glove|sock|horn|tail|apron|collar|earring|hairpin|toufa|yifu|qunzi|xiezi|服|衣|裙|袖|褲|裤|襪|袜|鞋|靴|帽|髪|髮|发|披风|披肩|斗篷|大衣|风衣|外套|马甲|衬衫|西装|领带|纽扣|领|帶|带|饰|飾|包|角|尾|羽|翼|武器|道具|金属|金屬|特效|蝴蝶|发卡|發卡|发饰|發飾|头饰|頭飾|眼镜|眼鏡|手套|襟|帯|リボン|スカート|ドレス|ブーツ|マント|ケープ/i;
const INNER_BODY_RE = /body|skin|face|head|torso|neck|arm|hand|leg|thigh|foot|ear|eye|hitomi|lash|brow|lip|mouth|teeth|tongue|kou|she|cheek|pants|tacet|bandage|tight|肌|膚|肤|素体|体|顔|臉|脸|面|首|脖子|颈|额头|下巴|手|足|脚|腿|耳|目|瞳|眉|口|舌|歯|齿|唇|頬/i;
const FACIAL_SAFEGUARD_RE = /face|head|facial|skull|ear|nose|chin|jaw|eye|hitomi|pupil|iris|sclera|cornea|highlight|lash|eyelash|brow|eyebrow|eyelid|lip|mouth|oral|tooth|teeth|tongue|kou|she|cheek|blush|\bmei\b|\bjie\b|zhouweng|顔|臉|脸|面|頭|头|耳|鼻|目|瞳|白目|黒目|ハイライト|眉|まつげ|睫|まぶた|瞼|口|口腔|唇|歯|齿|舌|頬|ほほ/i;
const FACIAL_EXCLUDE_RE = /weapon|fx|halo|armor|earring|hairpin|hat|hood|mask|headband|headwear|glasses|visor|helmet|ribbon|bow|hair|bang|braid|ponytail|twintail|cape|cloak|skirt|dress|cloth|outfit|coat|sleeve|shirt|shoe|boot|glove|髪|髮|发|帽|眼鏡|眼镜|发饰|發飾|头饰|頭飾|衣|服|裙|袖/i;
const TORSO_BODY_HINT_RE = /body|torso|chest|skin|素体|肌|膚|肤/i;

function isNameFacialProtected(labelCombo = '') {
  if (!labelCombo) return false;
  if (FACIAL_EXCLUDE_RE.test(labelCombo)) return false;
  if (!FACIAL_SAFEGUARD_RE.test(labelCombo)) return false;
  // If a material explicitly names whole-body skin without mentioning face/eye/mouth, allow body X-ray on it
  if (TORSO_BODY_HINT_RE.test(labelCombo) && !/face|eye|mouth|teeth|tongue|lip|lash|brow|顔|臉|脸|目|瞳|口|歯|齿|舌/i.test(labelCombo)) {
    return false;
  }
  return true;
}

export function classifyNameToRole(nameStr = '') {
  const s = (nameStr || '').trim();
  if (!s) return 'auto';
  // Keep facial parts (face/eyes/brows/mouth/teeth) solid inner unless explicitly headwear/hair/weapon/fx
  if (isNameFacialProtected(s)) {
    return 'inner';
  }
  if (OUTER_CLOTHES_RE.test(s)) return 'outer';
  if (INNER_BODY_RE.test(s)) return 'inner';
  return 'auto';
}

export function isOuterClothesMesh(mesh) {
  const n = (mesh.name || '').toLowerCase();
  const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  const mn = mats.map((m) => (m?.name || '').toLowerCase()).join(' ');
  return classifyNameToRole(`${n} ${mn}`) === 'outer';
}

export function isInnerBodyMesh(mesh) {
  const n = (mesh.name || '').toLowerCase();
  const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  const mn = mats.map((m) => (m?.name || '').toLowerCase()).join(' ');
  return classifyNameToRole(`${n} ${mn}`) === 'inner';
}

export function clearActiveModel() {
  cancelManualCalibration(null);
  clearSurfaceLandmarks();
  hideSurfaceMarkers();
  clearOrganHighlights();
  if (clinicalOverlayGroup) {
    clearGroupDeep(clinicalOverlayGroup);
  }

  const existing = getActiveModelGroup();
  if (existing) {
    scene.remove(existing);
    clearGroupDeep(existing);
    setActiveModelGroup(null);
  }

  // Release any offline Blob URLs & temporary online download buffer immediately
  revokeActiveOfflineBlobUrls();
  state.activeOnlineSession = null;

  state.innerMeshes = [];
  state.outerMeshes = [];
  state.allMeshes = [];
  state.meshRoleAuto.clear();
  state.meshOverrides.clear();
  state.meshDisplayNames.clear();
  state.outerOrigState.clear();

  state.hasMultiMaterialSlots = false;
  state.materialRoleAuto.clear();
  state.materialOverrides.clear();
  state.materialRoleEffective.clear();
  state.materialSlotList = [];
  state.matOrigState.clear();
  state.materialFixers.clear();

  state.joints = {};
  state.boneGroupMap.clear();
  state.rigTopology = null;
  state.silhouetteProfile = null;
  state.hasSkeleton = false;
  state.validatedBoneCount = 0;
  state.hasManualCalib = false;
  state.manualCalibMode = 'none';
  state.manualPoints = { neckY: null, xiphoidY: null, umbilicusY: null, pubisY: null };
  state.currentModelName = null;
  state.currentCalibKey = null;
  state.currentModelFormat = 'demo';
  state.currentModelIsDemo = false;
  state.calibBadgeText = 'Loading...';

  updateInternalOrgansTransform();
  requestRender('clear-model');
}

function registerMeshes(model) {
  const replacedOriginals = new Set();
  const meshDisplayEntries = [];

  model.traverse((child) => {
    if (!child.isMesh) return;
    const origMats = Array.isArray(child.material) ? child.material : [child.material];

    // Keep MMDToonMaterial instances intact (preserves PMX FrontSide/DoubleSide culling & cutout alpha);
    // clone standard GLTF/Demo materials so shared slots can toggle opacity independently.
    const preparedMats = origMats.map((m) => {
      if (!m) return null;
      if (m.isMMDToonMaterial) {
        return m;
      }
      replacedOriginals.add(m);
      const c = m.clone();
      c.side = THREE.DoubleSide;
      if (c.map) enhanceTextureSharpness(c.map, { isToon: false, isColor: true });
      if (c.emissiveMap) enhanceTextureSharpness(c.emissiveMap, { isToon: false, isColor: true });
      if (c.normalMap) enhanceTextureSharpness(c.normalMap, { isToon: false, isColor: false });
      if (c.roughnessMap) enhanceTextureSharpness(c.roughnessMap, { isToon: false, isColor: false });
      if (c.metalnessMap) enhanceTextureSharpness(c.metalnessMap, { isToon: false, isColor: false });
      if (c.aoMap) enhanceTextureSharpness(c.aoMap, { isToon: false, isColor: false });
      return c;
    }).filter(Boolean);

    child.material = preparedMats.length === 1 ? preparedMats[0] : preparedMats;

    preparedMats.forEach((m) => {
      m.userData = m.userData || {};
      const mmdMeta = m.userData.MMD || {};
      const labelCombo = `${child.name || ''} ${mmdMeta.rawName || m.name || ''} ${mmdMeta.englishName || ''}`;
      const facialByName = isNameFacialProtected(labelCombo);
      m.userData.isFacialFeature = facialByName;
      m.userData.isFacialProtected = facialByName;

      const snap = {
        transparent: Boolean(m.transparent),
        opacity: Number.isFinite(m.opacity) ? m.opacity : 1.0,
        depthWrite: m.depthWrite !== undefined ? Boolean(m.depthWrite) : true,
        visible: m.visible !== undefined ? Boolean(m.visible) : true,
        side: m.side ?? THREE.FrontSide,
        alphaTest: m.alphaTest ?? 0,
        isHiddenMorphOverlay: Boolean(mmdMeta.isHiddenMorphOverlay),
        matcap: m.matcap || null,
        envMap: m.envMap || null,
        emissiveHex: m.emissive ? m.emissive.getHex() : 0,
        emissiveIntensity: Number.isFinite(m.emissiveIntensity) ? m.emissiveIntensity : 1.0,
      };
      state.outerOrigState.set(m, snap);
      state.matOrigState.set(m, snap);
    });

    state.allMeshes.push(child);

    if (preparedMats.length > 1) {
      state.hasMultiMaterialSlots = true;
      let hasOuterSlot = false;
      let hasInnerSlot = false;

      preparedMats.forEach((m, idx) => {
        const mmdMeta = m.userData?.MMD || {};
        const rawName = (mmdMeta.rawName || m.name || '').trim() || `${child.name || 'Part'} [${idx + 1}]`;
        const englishHint = mmdMeta.englishName || '';
        const autoRole = classifyNameToRole(`${rawName} ${englishHint}`);
        const nameEn = translateLayerName(rawName, englishHint, autoRole);

        state.materialRoleAuto.set(m, autoRole);
        state.materialOverrides.set(m, 'auto');
        state.materialRoleEffective.set(m, autoRole);
        state.materialSlotList.push({
          index: idx,
          mesh: child,
          material: m,
          name: rawName,
          rawName,
          nameEn,
          autoRole,
        });
        if (autoRole === 'outer') hasOuterSlot = true;
        if (autoRole === 'inner') hasInnerSlot = true;
      });

      const meshRole = hasInnerSlot ? 'inner' : (hasOuterSlot ? 'outer' : 'auto');
      state.meshOverrides.set(child.uuid, 'auto');
      state.meshRoleAuto.set(child.uuid, meshRole);
      if (hasInnerSlot) state.innerMeshes.push(child);
      if (hasOuterSlot) state.outerMeshes.push(child);

      const rawMeshName = (child.name || '').trim() || 'Character Mesh';
      meshDisplayEntries.push({
        uuid: child.uuid,
        rawName: rawMeshName,
        nameEn: translateLayerName(rawMeshName, '', meshRole),
      });
    } else {
      const m0 = preparedMats[0];
      const mmdMeta = m0?.userData?.MMD || {};
      const meshRaw = (child.name || '').trim();
      const matRaw = (mmdMeta.rawName || m0?.name || '').trim();
      const rawName = (meshRaw && !/^(mesh|primitive|object|node)([_\s-]?\d+)?$/i.test(meshRaw))
        ? meshRaw
        : (matRaw || meshRaw || `Part_${state.allMeshes.length}`);
      const englishHint = mmdMeta.englishName || '';
      const role = classifyNameToRole(`${meshRaw} ${matRaw} ${englishHint}`);

      state.meshRoleAuto.set(child.uuid, role);
      state.meshOverrides.set(child.uuid, 'auto');
      if (role === 'outer') {
        state.outerMeshes.push(child);
      } else if (role === 'inner') {
        state.innerMeshes.push(child);
      }

      meshDisplayEntries.push({
        uuid: child.uuid,
        rawName,
        nameEn: translateLayerName(rawName, englishHint, role),
      });
    }
  });

  if (state.materialSlotList.length > 0) {
    deduplicateEnglishNames(state.materialSlotList);
  }
  deduplicateEnglishNames(meshDisplayEntries);
  meshDisplayEntries.forEach((entry) => {
    state.meshDisplayNames.set(entry.uuid, {
      nameEn: entry.nameEn,
      rawName: entry.rawName,
    });
  });

  // Dispose only replaced original GLTF material wrappers (textures remain referenced by clones)
  replacedOriginals.forEach((m) => {
    if (typeof m.dispose === 'function') m.dispose();
  });
}

/**
 * Geometry- & Bone-aware Facial Safeguard:
 * Protects unlabelled head/face/eye/mouth material groups (e.g. Mat_03) from becoming translucent
 * in Body X-Ray mode so teeth/mouth cavity never show through creepily.
 */
function markHeadAndFacialMaterials() {
  const yChinThresh = (state.anchors?.yChin ?? 1.50) - 0.02;
  const v = new THREE.Vector3();

  for (const mesh of state.allMeshes) {
    const posAttr = mesh.geometry?.attributes?.position;
    if (!posAttr) continue;
    const isSkinned = Boolean(mesh.isSkinnedMesh && typeof mesh.getVertexPosition === 'function');
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];

    if (mats.length > 1 && mesh.geometry?.groups?.length) {
      const idxAttr = mesh.geometry.index;
      for (const g of mesh.geometry.groups) {
        const m = mats[g.materialIndex];
        if (!m || m.userData?.isFacialProtected) continue;
        const role = state.materialRoleAuto.get(m) || 'auto';
        if (role === 'outer') continue;
        const mmdMeta = m.userData?.MMD || {};
        const label = `${mmdMeta.rawName || m.name || ''} ${mmdMeta.englishName || ''}`;
        if (FACIAL_EXCLUDE_RE.test(label)) continue;

        const step = Math.max(1, Math.floor(g.count / 90));
        let total = 0;
        let headCount = 0;
        for (let k = g.start; k < g.start + g.count; k += step) {
          const vi = idxAttr ? idxAttr.getX(k) : k;
          if (isSkinned) mesh.getVertexPosition(vi, v);
          else v.fromBufferAttribute(posAttr, vi);
          v.applyMatrix4(mesh.matrixWorld);
          if (!Number.isFinite(v.y)) continue;
          total++;
          if (v.y >= yChinThresh) headCount++;
        }
        if (total >= 8 && headCount / total >= 0.72) {
          m.userData.isFacialProtected = true;
        }
      }
    } else {
      const m = mats[0];
      if (!m || m.userData?.isFacialProtected) continue;
      if (state.outerMeshes.includes(mesh)) continue;
      const label = `${mesh.name || ''} ${m.name || ''}`;
      if (FACIAL_EXCLUDE_RE.test(label)) continue;

      const step = Math.max(1, Math.floor(posAttr.count / 90));
      let total = 0;
      let headCount = 0;
      for (let i = 0; i < posAttr.count; i += step) {
        if (isSkinned) mesh.getVertexPosition(i, v);
        else v.fromBufferAttribute(posAttr, i);
        v.applyMatrix4(mesh.matrixWorld);
        if (!Number.isFinite(v.y)) continue;
        total++;
        if (v.y >= yChinThresh) headCount++;
      }
      if (total >= 8 && headCount / total >= 0.72) {
        m.userData.isFacialProtected = true;
      }
    }
  }
}

export function recomputeMeshBuckets() {
  state.innerMeshes = [];
  state.outerMeshes = [];

  for (const mesh of state.allMeshes) {
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    if (mats.length > 1 && state.hasMultiMaterialSlots) {
      mesh.visible = true;
      let hasOuter = false;
      let hasInner = false;
      for (const m of mats) {
        if (!m) continue;
        const ov = state.materialOverrides.get(m) || 'auto';
        const effective = ov === 'auto' ? (state.materialRoleAuto.get(m) || 'auto') : ov;
        state.materialRoleEffective.set(m, effective);
        if (effective === 'outer') hasOuter = true;
        if (effective === 'inner') hasInner = true;
      }
      if (hasInner) state.innerMeshes.push(mesh);
      if (hasOuter) state.outerMeshes.push(mesh);
      continue;
    }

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

/**
 * Applies Pre-Export Fixer alphaMode & cleanHaze overrides to a material's baseline state.
 */
function applyBaselineWithFixer(m, orig) {
  const fixer = state.materialFixers.get(m);
  const alphaMode = fixer?.alphaMode || 'default';

  if (alphaMode === 'cutout') {
    m.transparent = false;
    m.alphaTest = 0.5;
    m.depthWrite = true;
  } else if (alphaMode === 'opaque') {
    m.transparent = false;
    m.alphaTest = 0;
    m.depthWrite = true;
  } else {
    m.transparent = orig.transparent;
    m.alphaTest = orig.alphaTest ?? 0;
    m.depthWrite = orig.depthWrite;
  }
  m.opacity = orig.opacity;

  if (fixer?.cleanHaze) {
    if ('matcap' in m) m.matcap = null;
    if ('envMap' in m) m.envMap = null;
    if (m.emissive) m.emissive.setHex(0x000000);
    if ('emissiveIntensity' in m) m.emissiveIntensity = 0;
  } else {
    if ('matcap' in m && orig.matcap !== undefined) m.matcap = orig.matcap;
    if ('envMap' in m && orig.envMap !== undefined) m.envMap = orig.envMap;
    if (m.emissive && orig.emissiveHex !== undefined) m.emissive.setHex(orig.emissiveHex);
    if ('emissiveIntensity' in m && orig.emissiveIntensity !== undefined) {
      m.emissiveIntensity = orig.emissiveIntensity;
    }
  }
}

export function applyClothesXray() {
  const mode = (state.xrayMode === 'clothes' || state.xrayMode === 'body') ? state.xrayMode : 'off';
  state.xrayMode = mode;
  state.xrayClothes = mode !== 'off';
  state.xrayBodyGlass = mode === 'body';

  if (!state.showInternalOrgans && state.directOrganPick) {
    state.directOrganPick = false;
  }

  const anyActive = mode !== 'off' || state.showInternalOrgans;
  const showSubbar = Boolean(state.xraySubbarOpen || anyActive);

  document.getElementById('btn-xray-clothes')?.classList.toggle('active-tool', anyActive);
  document.getElementById('xray-subbar')?.classList.toggle('hidden', !showSubbar);
  document.getElementById('btn-xray-mode-clothes')?.classList.toggle('active-tool', mode === 'clothes');
  document.getElementById('btn-xray-mode-body')?.classList.toggle('active-tool', mode === 'body');
  document.getElementById('btn-toggle-organs')?.classList.toggle('active-tool', state.showInternalOrgans);

  const pickBtn = document.getElementById('btn-toggle-organ-pick');
  if (pickBtn) {
    pickBtn.classList.toggle('active-tool', state.directOrganPick && state.showInternalOrgans);
    pickBtn.disabled = !state.showInternalOrgans;
  }

  const layersOrgansInd = document.getElementById('layers-organs-indicator');
  if (layersOrgansInd) {
    layersOrgansInd.textContent = state.showInternalOrgans ? 'เปิด' : 'ปิด';
    layersOrgansInd.classList.toggle('is-on', state.showInternalOrgans);
  }

  const bodyOpacity = Number.isFinite(state.bodyGlassOpacity) ? state.bodyGlassOpacity : 0.42;
  const outerOpacityInBody = Math.min(state.clothesOpacity, 0.18);

  for (const mesh of state.allMeshes) {
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];

    if (mats.length > 1 && state.hasMultiMaterialSlots) {
      mesh.visible = true;
      mats.forEach((m) => {
        if (!m) return;
        const orig = state.matOrigState.get(m) || state.outerOrigState.get(m);
        if (!orig) return;
        const role = state.materialRoleEffective.get(m) || state.materialRoleAuto.get(m) || 'auto';

        if (role === 'hidden' || orig.isHiddenMorphOverlay || orig.opacity <= 0.005) {
          m.visible = false;
          return;
        }
        m.visible = orig.visible !== false;

        const isProtectedFace = Boolean(m.userData?.isFacialProtected || m.userData?.isFacialFeature);
        applyBaselineWithFixer(m, orig);

        if (mode === 'clothes') {
          // Mode A: Clothes Only — fade ONLY outer clothes/accessories; body skin, face, eyes & mouth stay 100% untouched!
          if (role === 'outer') {
            m.transparent = true;
            m.opacity = state.clothesOpacity;
            m.depthWrite = false;
          }
        } else if (mode === 'body') {
          // Mode B: Body X-Ray — fade outer clothes + torso skin, while strictly protecting face/eyes/mouth!
          if (role === 'outer') {
            m.transparent = true;
            m.opacity = outerOpacityInBody;
            m.depthWrite = false;
          } else if (!isProtectedFace) {
            m.transparent = true;
            m.opacity = Math.min(orig.opacity, bodyOpacity);
            m.depthWrite = false;
          }
        }
        m.needsUpdate = true;
      });
      continue;
    }

    const override = state.meshOverrides.get(mesh.uuid) || 'auto';
    if (override === 'hidden') {
      mesh.visible = false;
      continue;
    }
    mesh.visible = true;

    const isOuter = state.outerMeshes.includes(mesh);
    mats.forEach((m) => {
      if (!m) return;
      const orig = state.matOrigState.get(m) || state.outerOrigState.get(m);
      if (!orig) return;

      if (orig.isHiddenMorphOverlay || orig.opacity <= 0.005) {
        m.visible = false;
        return;
      }
      m.visible = orig.visible !== false;

      const isProtectedFace = Boolean(m.userData?.isFacialProtected || m.userData?.isFacialFeature);
      applyBaselineWithFixer(m, orig);

      if (mode === 'clothes') {
        if (isOuter) {
          m.transparent = true;
          m.opacity = state.clothesOpacity;
          m.depthWrite = false;
        }
      } else if (mode === 'body') {
        if (isOuter) {
          m.transparent = true;
          m.opacity = outerOpacityInBody;
          m.depthWrite = false;
        } else if (!isProtectedFace) {
          m.transparent = true;
          m.opacity = Math.min(orig.opacity, bodyOpacity);
          m.depthWrite = false;
        }
      }
      m.needsUpdate = true;
    });
  }

  updateInternalOrgansTransform();
  requestRender('xray');
}

async function finalizeLoadedModel(
  pivotGroup,
  modelName,
  {
    calibKey = null,
    sourceType = 'local',
    lightingProfile = 'pbr_glb',
    isDemo = false,
    expectedSeq = null,
    showToast,
    onAfterFinalize,
    extraToastNote = '',
  }
) {
  if (expectedSeq !== null && expectedSeq !== activeModelLoadSeq) {
    return false;
  }

  state.currentModelName = modelName;
  state.currentCalibKey = calibKey || modelName;
  state.currentModelSource = isDemo ? 'demo' : sourceType;
  state.currentModelFormat = isDemo ? 'demo' : (lightingProfile === 'anime_mmd' ? 'pmx' : 'glb');
  state.currentModelIsDemo = isDemo;

  registerMeshes(pivotGroup);

  const { zTorsoMid } = normalizeModelToStandardHeight(pivotGroup, state.innerMeshes, state.allMeshes);
  state.zTorsoMid = zTorsoMid;

  const { joints, count, boneGroupMap, usedTopology, topologyCount } = extractValidatedSkeleton(pivotGroup);
  state.joints = joints;
  state.validatedBoneCount = count;
  state.hasSkeleton = count >= 6;
  state.boneGroupMap = boneGroupMap;
  state.rigTopology = { usedTopology, topologyCount };

  const profileMeshes = state.innerMeshes.length > 0 ? state.innerMeshes : state.allMeshes;
  state.silhouetteProfile = buildSilhouetteProfile(profileMeshes, state.boneGroupMap, 0.132, zTorsoMid);

  state.yOffset = 0;
  state.torsoScale = 1.0;
  const savedCalib = !isDemo ? await getModelCalibration(state.currentCalibKey) : null;
  if (expectedSeq !== null && expectedSeq !== activeModelLoadSeq) {
    return false;
  }

  if (savedCalib) {
    if (savedCalib.presetKey) state.presetKey = savedCalib.presetKey;
    state.yOffset = savedCalib.yOffset ?? 0;
    state.torsoScale = savedCalib.torsoScale ?? 1.0;
    if (savedCalib.hasManualCalib && savedCalib.manualPoints?.neckY && savedCalib.manualPoints?.pubisY) {
      state.hasManualCalib = true;
      state.manualCalibMode = savedCalib.manualCalibMode || '2tap';
      state.manualPoints = { ...savedCalib.manualPoints };
    }
  } else if (!isDemo) {
    // Smart auto-detection of anime vs realistic baseline for newly loaded models
    state.presetKey = detectAutoPreset(joints, state.silhouetteProfile);
  } else {
    state.presetKey = 'anime';
  }

  applyLightingProfile(lightingProfile);
  computeBaseAnchors();
  markHeadAndFacialMaterials();
  buildInternalOrgansGroup();
  applyClothesXray();

  computeModelVisualBounds(pivotGroup);
  frameCameraToModel('reset', { animate: false });

  document.getElementById('welcome-overlay')?.classList.add('hidden');

  if (onAfterFinalize) onAfterFinalize();
  requestRender('finalize-model');

  if (showToast) {
    const restoredTag = savedCalib ? ' • โหลดค่าปรับเทียบเดิม ✓' : '';
    const note = extraToastNote ? ` (${extraToastNote})` : '';
    showToast(`โหลด ${modelName} สำเร็จ (${state.calibBadgeText}${restoredTag})${note}`);
  }
  return true;
}

export async function loadCharacterFromBuffer(arrayBuffer, fileName, callbacks = {}) {
  const {
    showToast,
    onAfterFinalize,
    saveToStore = false,
    fileSize = null,
    calibKey = null,
    sourceType = saveToStore ? 'local' : 'indexeddb',
    _seq = null,
  } = callbacks;
  const mySeq = _seq ?? beginLoadSeq();

  const blob = new Blob([arrayBuffer], { type: 'model/gltf-binary' });
  const url = URL.createObjectURL(blob);
  if (showToast) showToast('กำลังโหลดและวิเคราะห์โครงสร้างโมเดล...');

  return new Promise((resolve) => {
    gltfLoader.load(
      url,
      async (gltf) => {
        URL.revokeObjectURL(url);
        if (mySeq !== activeModelLoadSeq) {
          const tmp = new THREE.Group();
          tmp.add(gltf.scene);
          clearGroupDeep(tmp);
          resolve(false);
          return;
        }

        if (saveToStore) {
          try {
            await saveModelFromBuffer(fileName, arrayBuffer, fileSize || arrayBuffer.byteLength);
          } catch (err) {
            if (err.code === 'QUOTA_EXCEEDED' && showToast) {
              showToast('พื้นที่บันทึกในเครื่องเต็ม — ลบโมเดลเก่าออกเพื่อเพิ่มที่ว่าง');
            }
          }
          if (mySeq !== activeModelLoadSeq) {
            const tmp = new THREE.Group();
            tmp.add(gltf.scene);
            clearGroupDeep(tmp);
            resolve(false);
            return;
          }
        }

        clearActiveModel();

        // Outer pivotGroup guarantees Z-up / pre-rotated scenes orient cleanly around world Y
        const pivotGroup = new THREE.Group();
        pivotGroup.add(gltf.scene);
        setActiveModelGroup(pivotGroup);
        scene.add(pivotGroup);

        const ok = await finalizeLoadedModel(pivotGroup, fileName, {
          calibKey: calibKey || fileName,
          sourceType,
          lightingProfile: 'pbr_glb',
          isDemo: false,
          expectedSeq: mySeq,
          showToast,
          onAfterFinalize,
        });
        if (!ok) {
          scene.remove(pivotGroup);
          clearGroupDeep(pivotGroup);
          if (getActiveModelGroup() === pivotGroup) setActiveModelGroup(null);
          resolve(false);
          return;
        }
        resolve(true);
      },
      undefined,
      (err) => {
        URL.revokeObjectURL(url);
        if (mySeq !== activeModelLoadSeq) {
          resolve(false);
          return;
        }
        console.error('GLTF load error:', err);
        if (showToast) showToast('ไม่สามารถเปิดไฟล์ .glb/.gltf นี้ได้');
        resolve(false);
      }
    );
  });
}

export async function loadCharacterGLB(file, callbacks = {}) {
  const mySeq = callbacks._seq ?? beginLoadSeq();
  // Single ArrayBuffer read prevents 2x-3x peak RAM spikes on mobile Safari/Chrome
  const buf = await file.arrayBuffer();
  if (mySeq !== activeModelLoadSeq) return false;
  return loadCharacterFromBuffer(buf, file.name, {
    ...callbacks,
    _seq: mySeq,
    saveToStore: true,
    sourceType: 'local',
    fileSize: file.size || buf.byteLength,
  });
}

export async function loadCharacterFile(file, callbacks = {}) {
  const { showToast, onAfterFinalize } = callbacks;
  if (!file) return false;
  const lowerName = file.name.toLowerCase();

  if (lowerName.endsWith('.pmx') || lowerName.endsWith('.pmd')) {
    const mySeq = beginLoadSeq();
    if (showToast) showToast('กำลังอ่านไฟล์ MMD (.pmx) ในเครื่อง...');
    try {
      const buf = await file.arrayBuffer();
      if (mySeq !== activeModelLoadSeq) return false;

      // Parse before clearing existing model so corrupted local .pmx leaves active scene safe
      const { rootGroup } = await loadMMDFromBuffer(buf, '', {
        displayName: file.name,
      });
      if (mySeq !== activeModelLoadSeq) {
        const tmp = new THREE.Group();
        tmp.add(rootGroup);
        clearGroupDeep(tmp);
        return false;
      }

      clearActiveModel();
      const pivotGroup = new THREE.Group();
      pivotGroup.add(rootGroup);
      setActiveModelGroup(pivotGroup);
      scene.add(pivotGroup);

      const ok = await finalizeLoadedModel(pivotGroup, file.name, {
        calibKey: file.name,
        sourceType: 'local',
        lightingProfile: 'anime_mmd',
        isDemo: false,
        expectedSeq: mySeq,
        showToast,
        onAfterFinalize,
        extraToastNote: 'PMX ในเครื่องไม่มีโฟลเดอร์ Texture — ใช้โครงร่าง 3D',
      });
      if (!ok) {
        scene.remove(pivotGroup);
        clearGroupDeep(pivotGroup);
        if (getActiveModelGroup() === pivotGroup) setActiveModelGroup(null);
        return false;
      }
      return true;
    } catch (err) {
      if (mySeq !== activeModelLoadSeq) return false;
      console.error('Local PMX load error:', err);
      if (showToast) showToast(err?.message || 'ไม่สามารถเปิดไฟล์ .pmx นี้ได้');
      return false;
    }
  }

  return loadCharacterGLB(file, callbacks);
}

export async function loadSavedRecord(metaOrRecord, callbacks = {}) {
  const { showToast, onAfterFinalize, onProgress } = callbacks;
  const mySeq = beginLoadSeq();

  // Route 1: Complete Offline PMX Bundle (model ArrayBuffer + all texture Blobs)
  const isKnownBundle = metaOrRecord?.format === 'pmx-bundle';
  let bundle = isKnownBundle ? await getMmdBundle(metaOrRecord.name) : null;
  if (mySeq !== activeModelLoadSeq) return false;

  if (!bundle && !isKnownBundle && !metaOrRecord?.data) {
    const glbRec = await getModelRecord(metaOrRecord.name);
    if (mySeq !== activeModelLoadSeq) return false;
    if (glbRec && glbRec.data) {
      await touchModelMeta(glbRec.name, glbRec.size || glbRec.data.byteLength);
      if (mySeq !== activeModelLoadSeq) return false;
      return loadCharacterFromBuffer(glbRec.data, glbRec.displayName || glbRec.name, {
        ...callbacks,
        calibKey: glbRec.calibKey || glbRec.name,
        _seq: mySeq,
        saveToStore: false,
        sourceType: 'indexeddb',
      });
    }
    // Fallback check in mmd_bundles in case metadata lacked format field
    bundle = await getMmdBundle(metaOrRecord.name);
    if (mySeq !== activeModelLoadSeq) return false;
  }

  if (bundle && bundle.pmxBuffer) {
    const displayName = bundle.displayName || metaOrRecord?.displayName || bundle.name;
    if (showToast) showToast(`กำลังเปิด ${displayName} จากโหมดออฟไลน์...`);

    const createdBlobUrls = [];
    const offlineBlobMap = new Map();
    for (const texItem of (bundle.textures || [])) {
      if (!texItem?.blob) continue;
      const key = texItem.key || normalizeBundleTexKey(texItem.relPath || '');
      if (!key) continue;
      const blobUrl = URL.createObjectURL(texItem.blob);
      createdBlobUrls.push(blobUrl);
      offlineBlobMap.set(key, blobUrl);
    }

    let modelContentGroup = null;
    try {
      const result = await loadMMDFromBuffer(bundle.pmxBuffer, '', {
        displayName,
        offlineBlobMap,
        onProgress,
      });
      modelContentGroup = result.rootGroup;

      if (mySeq !== activeModelLoadSeq) {
        createdBlobUrls.forEach((u) => { try { URL.revokeObjectURL(u); } catch {} });
        const tmp = new THREE.Group();
        tmp.add(modelContentGroup);
        clearGroupDeep(tmp);
        return false;
      }

      await touchModelMeta(bundle.name, bundle.size || bundle.pmxBuffer.byteLength);
      if (mySeq !== activeModelLoadSeq) {
        createdBlobUrls.forEach((u) => { try { URL.revokeObjectURL(u); } catch {} });
        const tmp = new THREE.Group();
        tmp.add(modelContentGroup);
        clearGroupDeep(tmp);
        return false;
      }

      clearActiveModel();
      // Keep createdBlobUrls tracked so they are guaranteed to be revoked on next model switch (or after GPU upload)
      activeOfflineBlobUrls = createdBlobUrls;

      const pivotGroup = new THREE.Group();
      pivotGroup.add(modelContentGroup);
      modelContentGroup = null;
      setActiveModelGroup(pivotGroup);
      scene.add(pivotGroup);

      const ok = await finalizeLoadedModel(pivotGroup, displayName, {
        calibKey: bundle.calibKey || bundle.name,
        sourceType: 'indexeddb',
        lightingProfile: 'anime_mmd',
        isDemo: false,
        expectedSeq: mySeq,
        showToast,
        onAfterFinalize,
        extraToastNote: `ออฟไลน์ • ${bundle.textures?.length || 0} พื้นผิว`,
      });

      // Textures have already been decoded into HTMLImageElement/ImageData -> safe to revoke temporary Blob URLs promptly
      setTimeout(() => {
        if (activeOfflineBlobUrls === createdBlobUrls) {
          revokeActiveOfflineBlobUrls();
        }
      }, 1500);

      if (!ok) {
        revokeActiveOfflineBlobUrls();
        scene.remove(pivotGroup);
        clearGroupDeep(pivotGroup);
        if (getActiveModelGroup() === pivotGroup) setActiveModelGroup(null);
        return false;
      }
      return true;
    } catch (err) {
      createdBlobUrls.forEach((u) => { try { URL.revokeObjectURL(u); } catch {} });
      if (modelContentGroup) {
        const tmp = new THREE.Group();
        tmp.add(modelContentGroup);
        clearGroupDeep(tmp);
      }
      if (mySeq !== activeModelLoadSeq) return false;
      console.error('Offline PMX bundle load error:', err);
      if (showToast) showToast(err?.message || `ไม่สามารถเปิดโมเดลออฟไลน์ ${displayName} ได้`);
      return false;
    }
  }

  // Route 2: Direct GLB Record passed with in-memory data
  let rec = metaOrRecord;
  if (!rec?.data) {
    rec = await getModelRecord(metaOrRecord.name);
  }
  if (mySeq !== activeModelLoadSeq) return false;
  if (!rec || !rec.data) {
    if (showToast) showToast(`ไม่พบข้อมูลโมเดล ${metaOrRecord?.name || ''} ในเครื่อง`);
    return false;
  }
  await touchModelMeta(rec.name, rec.size || rec.data.byteLength);
  if (mySeq !== activeModelLoadSeq) return false;
  return loadCharacterFromBuffer(rec.data, rec.displayName || rec.name, {
    ...callbacks,
    calibKey: rec.calibKey || rec.name,
    _seq: mySeq,
    saveToStore: false,
    sourceType: 'indexeddb',
  });
}

/**
 * Downloads & parses an online catalog character BEFORE calling clearActiveModel()
 * so network errors, timeouts, rate limits, or Abort cancellations preserve the active scene.
 */
export async function loadOnlineModelItem(item, callbacks = {}) {
  const { showToast, onAfterFinalize, onProgress } = callbacks;
  if (!item) return { ok: false, error: 'ไม่พบข้อมูลตัวละครที่เลือก' };

  if (!item.supported) {
    const msg = `ตัวละคร ${item.name} ใช้ไฟล์ .bpmx (ไม่รองรับบนเว็บในรุ่นนี้) และไม่มี .pmx ทดแทน`;
    if (showToast) showToast(msg);
    return { ok: false, error: msg };
  }

  const displayName = item.variant && item.isSkin
    ? `${item.name} (${item.variant})`
    : item.name;

  const mySeq = ++activeModelLoadSeq;
  const controller = createActiveLoadController();
  state.onlineLoading = true;
  let modelContentGroup = null;
  let sessionPayload = null;

  try {
    let extraNote = '';
    const isMmdFormat = item.format === 'pmx' || item.format === 'pmd';

    if (isMmdFormat) {
      const result = await loadMMDFromUrl(item.modelUrl, item.resourceBaseUrl, {
        displayName,
        signal: controller.signal,
        onProgress,
      });
      modelContentGroup = result.rootGroup;
      sessionPayload = {
        item,
        displayName,
        calibKey: item.calibKey || item.id,
        format: item.format,
        modelBuffer: result.rawBuffer,
        resourceBaseUrl: item.resourceBaseUrl || '',
        resolvedTextureUrls: result.resolvedTextureUrls || new Map(),
        parsedTexturePaths: result.parsedTexturePaths || [],
      };
      if (result.failedTextureCount > 0) {
        extraNote = `โหลดพื้นผิวไม่ครบ ${result.failedTextureCount} ไฟล์`;
      }
    } else if (item.format === 'glb' || item.format === 'gltf') {
      if (onProgress) onProgress({ stage: 'download', loaded: 0, total: 0, percent: 4 });
      const buf = await fetchArrayBufferWithProgress(item.modelUrl, {
        signal: controller.signal,
        timeoutMs: 45000,
        onProgress: (loaded, total) => {
          if (onProgress) {
            const pct = total > 0 ? Math.min(85, Math.max(5, Math.round((loaded / total) * 85))) : 45;
            onProgress({ stage: 'download', loaded, total, percent: pct });
          }
        },
      });
      if (controller.signal.aborted || mySeq !== activeModelLoadSeq) {
        throw new DOMException('ยกเลิกการโหลดโมเดลแล้ว', 'AbortError');
      }
      if (onProgress) onProgress({ stage: 'parse', loaded: buf.byteLength, total: buf.byteLength, percent: 90 });

      const gltf = await new Promise((resolve, reject) => {
        gltfLoader.parse(buf, item.resourceBaseUrl || '', resolve, reject);
      });
      modelContentGroup = gltf.scene;
      sessionPayload = {
        item,
        displayName,
        calibKey: item.calibKey || item.id,
        format: item.format,
        modelBuffer: buf,
        resourceBaseUrl: item.resourceBaseUrl || '',
        resolvedTextureUrls: new Map(),
        parsedTexturePaths: [],
      };
    } else {
      throw new Error(`ยังไม่รองรับฟอร์แมต .${item.format || 'unknown'}`);
    }

    if (controller.signal.aborted || mySeq !== activeModelLoadSeq) {
      if (modelContentGroup) {
        const tmp = new THREE.Group();
        tmp.add(modelContentGroup);
        clearGroupDeep(tmp);
        modelContentGroup = null;
      }
      throw new DOMException('ยกเลิกการโหลดโมเดลแล้ว', 'AbortError');
    }

    // Parse & texture preparation succeeded -> safely swap active 3D scene now
    clearActiveModel();
    state.activeOnlineSession = sessionPayload;

    const pivotGroup = new THREE.Group();
    pivotGroup.add(modelContentGroup);
    modelContentGroup = null;
    setActiveModelGroup(pivotGroup);
    scene.add(pivotGroup);

    const ok = await finalizeLoadedModel(pivotGroup, displayName, {
      calibKey: item.calibKey || item.id,
      sourceType: 'online',
      lightingProfile: isMmdFormat ? 'anime_mmd' : 'pbr_glb',
      isDemo: false,
      expectedSeq: mySeq,
      showToast,
      onAfterFinalize,
      extraToastNote: extraNote,
    });

    if (!ok) {
      state.activeOnlineSession = null;
      scene.remove(pivotGroup);
      clearGroupDeep(pivotGroup);
      if (getActiveModelGroup() === pivotGroup) setActiveModelGroup(null);
      return { ok: false, aborted: true };
    }

    if (onProgress) onProgress({ stage: 'done', loaded: 1, total: 1, percent: 100 });
    return { ok: true };
  } catch (err) {
    if (modelContentGroup) {
      const tmp = new THREE.Group();
      tmp.add(modelContentGroup);
      clearGroupDeep(tmp);
      modelContentGroup = null;
    }
    if (err?.name === 'AbortError' || mySeq !== activeModelLoadSeq) {
      if (showToast && mySeq === activeModelLoadSeq) showToast('ยกเลิกการโหลดโมเดลออนไลน์แล้ว');
      return { ok: false, aborted: true };
    }
    console.warn('Online model load failed:', err);
    const msg = err?.message || 'ไม่สามารถโหลดโมเดลออนไลน์ได้';
    if (showToast) showToast(msg);
    return { ok: false, error: msg };
  } finally {
    clearActiveLoadController(controller);
    if (mySeq === activeModelLoadSeq) {
      state.onlineLoading = false;
    }
  }
}

/**
 * Saves the currently active online character (.pmx + all texture/sphere/toon Blobs, or .glb)
 * into IndexedDB so it can be opened from "ในเครื่อง" without internet access.
 */
export async function saveCurrentOnlineModelOffline(callbacks = {}) {
  const { showToast, onProgress, onSaved } = callbacks;
  const session = state.activeOnlineSession;
  if (!session || !session.modelBuffer) {
    const msg = 'กรุณาเปิดโมเดลจากคลังออนไลน์ก่อนบันทึกใช้ออฟไลน์';
    if (showToast) showToast(msg);
    return { ok: false, error: msg };
  }

  const { item, displayName, calibKey, format, modelBuffer, resourceBaseUrl, resolvedTextureUrls, parsedTexturePaths } = session;
  const storeKey = calibKey || item?.id || displayName;

  try {
    if (format === 'glb' || format === 'gltf') {
      if (onProgress) onProgress({ stage: 'save', loaded: 1, total: 1, percent: 60 });
      await saveModelFromBuffer(storeKey, modelBuffer, modelBuffer.byteLength, {
        displayName,
        calibKey: storeKey,
        format: 'glb',
      });
      if (onProgress) onProgress({ stage: 'done', loaded: 1, total: 1, percent: 100 });
      const mb = (modelBuffer.byteLength / (1024 * 1024)).toFixed(1);
      if (showToast) showToast(`บันทึก ${displayName} (${mb} MB) ไว้ใช้ออฟไลน์แล้ว ✓`);
      if (onSaved) await onSaved();
      return { ok: true, size: modelBuffer.byteLength };
    }

    if (onProgress) onProgress({ stage: 'textures', loaded: 0, total: parsedTexturePaths?.length || 1, percent: 10 });

    const { textures, totalBytes, failedCount } = await collectMmdBundleTextures({
      pmxBuffer: modelBuffer,
      resourceBaseUrl,
      resolvedTextureUrls,
      parsedTexturePaths,
      onProgress,
    });

    if (onProgress) onProgress({ stage: 'save', loaded: textures.length, total: textures.length, percent: 97 });

    const totalSize = modelBuffer.byteLength + totalBytes;
    await saveMmdBundle({
      name: storeKey,
      displayName,
      calibKey: storeKey,
      pmxBuffer: modelBuffer,
      textures,
      size: totalSize,
      sourceId: item?.sourceId || 'online',
    });

    if (onProgress) onProgress({ stage: 'done', loaded: 1, total: 1, percent: 100 });
    const mb = (totalSize / (1024 * 1024)).toFixed(1);
    const missNote = failedCount > 0 ? ` (ข้าม ${failedCount} ไฟล์ที่ไม่พบ)` : '';
    if (showToast) showToast(`บันทึก ${displayName} (${mb} MB • ${textures.length} พื้นผิว) ใช้ออฟไลน์แล้ว ✓${missNote}`);
    if (onSaved) await onSaved();
    return { ok: true, size: totalSize, textureCount: textures.length };
  } catch (err) {
    console.warn('Save offline failed:', err);
    const msg = err?.code === 'QUOTA_EXCEEDED'
      ? 'พื้นที่เก็บข้อมูลในเครื่องเต็ม กรุณาลบโมเดลเก่าในแท็บ "ในเครื่อง" ก่อนบันทึก'
      : (err?.message || 'ไม่สามารถบันทึกโมเดลไว้ออฟไลน์ได้');
    if (showToast) showToast(msg);
    return { ok: false, error: msg };
  }
}

export async function loadDemoMannequin(callbacks = {}) {
  const { showToast, onAfterFinalize } = callbacks;
  const mySeq = beginLoadSeq();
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

  addMesh(new THREE.SphereGeometry(0.098, 28, 22), skinMat, 'body_head', [0, 1.635, 0], [0.86, 1.14, 0.96]);
  addMesh(new THREE.CylinderGeometry(0.040, 0.046, 0.105, 20), skinMat, 'body_neck', [0, 1.47, 0]);
  addMesh(new THREE.CapsuleGeometry(0.114, 0.21, 14, 24), skinMat, 'body_chest', [0, 1.26, 0], [1.06, 1.0, 0.68]);
  addMesh(new THREE.CylinderGeometry(0.090, 0.102, 0.14, 22), skinMat, 'body_waist', [0, 1.10, 0], [1.02, 1.0, 0.66]);
  addMesh(new THREE.CapsuleGeometry(0.112, 0.08, 12, 24), skinMat, 'body_pelvis', [0, 0.95, 0], [1.14, 0.94, 0.72]);

  [-1, 1].forEach((s) => {
    addMesh(new THREE.SphereGeometry(0.045, 16, 14), skinMat, `body_shoulder_${s}`, [s * 0.168, 1.38, 0]);
    addMesh(new THREE.CapsuleGeometry(0.034, 0.23, 10, 16), skinMat, `body_uarm_${s}`, [s * 0.245, 1.255, 0], [1, 1, 1], [0, 0, s * 0.52]);
    addMesh(new THREE.CapsuleGeometry(0.027, 0.24, 10, 16), skinMat, `body_farm_${s}`, [s * 0.375, 1.055, 0.015], [1, 1, 1], [0, 0, s * 0.54]);
    addMesh(new THREE.SphereGeometry(0.031, 14, 12), skinMat, `body_hand_${s}`, [s * 0.46, 0.915, 0.02], [0.85, 1.45, 0.55], [0, 0, s * 0.52]);
  });

  [-1, 1].forEach((s) => {
    addMesh(new THREE.CapsuleGeometry(0.060, 0.36, 12, 18), skinMat, `body_thigh_${s}`, [s * 0.082, 0.70, 0]);
    addMesh(new THREE.SphereGeometry(0.045, 16, 14), skinMat, `body_knee_${s}`, [s * 0.082, 0.495, 0.006]);
    addMesh(new THREE.CapsuleGeometry(0.042, 0.34, 12, 18), skinMat, `body_calf_${s}`, [s * 0.082, 0.27, -0.004]);
    addMesh(new THREE.BoxGeometry(0.066, 0.055, 0.17), skinMat, `body_foot_${s}`, [s * 0.082, 0.028, 0.04]);
  });

  addMesh(new THREE.CylinderGeometry(0.130, 0.235, 0.42, 28, 1, true), dressMat, 'clothes_skirt', [0, 0.92, 0], [1.0, 1.0, 0.78]);
  addMesh(new THREE.CylinderGeometry(0.126, 0.112, 0.25, 28, 1, true), dressMat, 'clothes_bodice', [0, 1.26, 0], [1.08, 1.0, 0.74]);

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

  const pivotGroup = new THREE.Group();
  pivotGroup.add(model);
  setActiveModelGroup(pivotGroup);
  scene.add(pivotGroup);

  await finalizeLoadedModel(pivotGroup, 'หุ่นตัวอย่าง (Demo)', {
    lightingProfile: 'pbr_glb',
    isDemo: true,
    expectedSeq: mySeq,
    showToast,
    onAfterFinalize,
  });
}
