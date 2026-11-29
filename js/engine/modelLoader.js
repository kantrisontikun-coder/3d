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
  translateLayerName,
  deduplicateEnglishNames,
} from '../data/materialNameTranslator.js';
import {
  saveModelFromBuffer,
  touchModelMeta,
  getModelRecord,
  getModelCalibration,
  saveModelLayerOverrides,
  getModelLayerOverrides,
  clearModelLayerOverrides,
} from '../storage/modelStore.js';

let activeModelLoadSeq = 0;

function beginLoadSeq() {
  return ++activeModelLoadSeq;
}

const gltfLoader = new GLTFLoader();
const dracoLoader = new DRACOLoader();
dracoLoader.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
gltfLoader.setDRACOLoader(dracoLoader);
gltfLoader.setMeshoptDecoder(MeshoptDecoder);

const VALID_LAYER_OVERRIDES = new Set(['outer', 'hair', 'inner', 'hidden']);

function normalizeClassificationName(raw = '') {
  return String(raw || '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/[_\-./\\|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Hair accessories belong to Clothes/Acc ('outer'), NOT Hair ('hair')
const HAIR_ACC_RE = /(?:^|[^a-z])(?:hair\s*(?:pin|clip|band|acc|accessory|accessories|ornament|ribbon|bow|flower|tie|ring|deco|piece|jewel|gem|comb|crown|tiara|bell|tassel)|hairpin|hairclip|hairband|headband|headpiece|head\s*wear|headwear)(?=$|[^a-z])|发卡|發卡|发饰|發飾|发夹|髮夾|发带|髮帶|发圈|髮圈|发箍|髮箍|发簪|髮簪|髪飾り|头饰|頭飾/i;

// Dedicated Hair category ('hair') — stays 100% opaque during Clothes X-Ray unless xrayHair is enabled
const HAIR_RE = /(?:^|[^a-z])(?:hair|bang|bangs|fringe|ponytail|pony\s*tail|twintail|twin\s*tail|braid|braids|ahoge|tuft|tufts|sideburn|sideburns|forelock|hairlock|toufa)(?=$|[^a-z])|前髪|後ろ髪|後髪|横髪|髪|髮|前发|后发|侧发|头发|頭髮|发丝|髮絲|刘海|劉海|马尾|馬尾|双马尾|雙馬尾|辫|辮|呆毛|发尾|髮尾|(?:^|\s)发(?=$|\s|\d)/i;

// Expanded Clothes & Accessories ('outer') — EN + CN + JP
const OUTER_CLOTHES_RE = /(?:^|[^a-z])(?:hat|hats|cap|caps|beret|headwear|head\s*wear|headpiece|helmet|hood|veil|crown|tiara|visor|glasses|eyepatch|eye\s*patch|mask|belt|belts|strap|straps|buckle|buckles|waist|waistband|ribbon|ribbons|bow|bows|flower|flowers|petal|brooch|tassel|tassels|frill|frills|lace|tulle|trim|ornament|ornaments|pouch|bag|chain|scarf|shawl|cape|cloak|coat|overcoat|jacket|sleeve|sleeves|cuff|cuffs|glove|gloves|bikini|swimsuit|swim\s*suit|swimwear|bra|top|tops|tank\s*top|crop\s*top|shirt|blouse|sweater|hoodie|vest|bodysuit|body\s*suit|corset|apron|collar|robe|armor|armour|suit|outfit|cloth|clothes|clothing|fabric|garment|dress|uniform|kimono|cheongsam|qipao|lingerie|underwear|innerwear|shorts|pants|panties|trousers|jeans|skirt|legging|leggings|tight|tights|stocking|stockings|sock|socks|thigh|thighs|thighhigh|thigh\s*high|garter|garters|shoe|shoes|boot|boots|heel|heels|sandal|slipper|bandage|bandages|choker|necklace|earring|earrings|bracelet|ring|amulet|pendant|jewel|gem|metal|gold|silver|acc|accessory|accessories|deco|prop|props|weapon|wing|wings|feather|butterfly|horn|tail|halo|fx|glow|effect|badge|emblem|yifu|qunzi|xiezi)(?=$|[^a-z])|帽|贝雷帽|貝雷帽|头饰|頭飾|面具|眼罩|眼镜|眼鏡|头纱|頭紗|皇冠|腰带|腰帶|腰饰|腰飾|皮带|皮帶|绑带|綁帶|肩带|肩帶|纽扣|紐扣|扣|蝴蝶结|蝴蝶結|丝带|絲帶|缎带|緞帶|花|胸针|胸針|流苏|流蘇|蕾丝|蕾絲|薄纱|薄紗|荷叶边|荷葉邊|围巾|圍巾|披肩|披风|披風|斗篷|外套|大衣|风衣|風衣|夹克|夾克|袖口|袖|手套|比基尼|泳衣|泳装|泳裝|胸衣|文胸|内衣|內衣|内着|內著|上衣|衬衫|襯衫|毛衣|卫衣|衛衣|马甲|馬甲|紧身衣|緊身衣|束腰|围裙|圍裙|领带|領帶|领|領|袍|甲|铠|鎧|衣装|衣裝|服|衣|布料|织物|織物|连衣裙|連衣裙|裙摆|裙擺|裙|短裤|短褲|内裤|內褲|安全裤|安全褲|裤|褲|丝袜|絲襪|长袜|長襪|袜|襪|腿环|腿環|腿带|腿帶|吊袜带|吊襪帶|鞋|靴|高跟|绷带|繃帶|项圈|項圈|颈环|頸環|项链|項鏈|耳环|耳環|耳饰|耳飾|手链|手鏈|手环|手環|戒指|配饰|配飾|配件|装饰|裝飾|饰|飾|道具|武器|羽|翼|蝴蝶|角|尾|金属|金屬|银饰|銀飾|金饰|金飾|特效|包|带|帶|ベルト|ストラップ|バックル|リボン|ブローチ|レース|チュール|フリル|マフラー|ショール|マント|ケープ|コート|ジャケット|カフス|手袋|グローブ|ビキニ|水着|ブラ|トップス|シャツ|コルセット|ショートパンツ|パンツ|ズボン|スカート|ドレス|ストッキング|ソックス|靴下|タイツ|ガーター|シューズ|ブーツ|包帯|眼帯|チョーカー|ネックレス|イヤリング|ピアス|アクセサリー|小物|ベレー|襟|帯/i;

// Unmistakable garment words used to prevent body-skin guard from hijacking e.g. "body_suit" or "body_dress"
const HARD_GARMENT_RE = /(?:^|[^a-z])(?:cloth|clothes|outfit|dress|skirt|shirt|jacket|coat|pant|pants|short|shorts|bikini|swimsuit|swimwear|bra|corset|belt|strap|buckle|ribbon|bow|lace|tulle|stocking|sock|garter|shoe|boot|glove|sleeve|cuff|bandage|choker|necklace|acc|accessory|armor|suit|bodysuit|tight|tights|wear|robe|cape|cloak|shawl|scarf|vest|apron|eyepatch|hat|cap|beret|prop|weapon)(?=$|[^a-z])|衣|服|裙|裤|褲|袜|襪|鞋|靴|带|帶|饰|飾|绷带|繃帶|包帯|水着|ドレス|スカート|コート|ジャケット|パンツ/i;

const EXPLICIT_BODY_SKIN_RE = /(?:^|[^a-z])(?:body|skin|torso)(?=$|[^a-z])|素体|体肌|身体肌|皮肤|皮膚|肌肤|肌|膚|肤/i;

const INNER_BODY_RE = /(?:^|[^a-z])(?:body|skin|face|head|torso|neck|arm|hand|leg|foot|ear|eye|hitomi|lash|brow|lip|mouth|teeth|tongue|kou|she|cheek|tacet|shoulder|chest|pelvis|calf|knee|uarm|farm)(?=$|[^a-z])|肌|膚|肤|素体|身体|体|顔|臉|脸|面|首|脖子|颈|额头|下巴|手|足|脚|腿|耳|目|瞳|眉|口|舌|歯|齿|唇|頬/i;

const FACIAL_SAFEGUARD_RE = /(?:^|[^a-z])(?:face|head|facial|skull|ear|nose|chin|jaw|eye|hitomi|pupil|iris|sclera|cornea|highlight|lash|eyelash|brow|eyebrow|eyelid|lip|mouth|oral|tooth|teeth|tongue|kou|she|cheek|blush|mei|jie|zhouweng)(?=$|[^a-z])|顔|臉|脸|面|頭|头|耳|鼻|目|瞳|白目|黒目|ハイライト|眉|まつげ|睫|まぶた|瞼|口|口腔|唇|歯|齿|舌|頬|ほほ/i;

const FACIAL_EXCLUDE_RE = /(?:^|[^a-z])(?:weapon|fx|halo|armor|earring|hairpin|hairclip|hairband|hat|cap|beret|hood|mask|eyepatch|eye\s*patch|headband|headpiece|headwear|head\s*wear|glasses|visor|helmet|ribbon|bow|hair|bang|bangs|fringe|braid|ponytail|twintail|ahoge|tuft|cape|cloak|skirt|dress|cloth|outfit|coat|sleeve|shirt|shoe|boot|glove|choker|necklace|brooch)(?=$|[^a-z])|髪|髮|发|帽|眼鏡|眼镜|眼罩|眼帯|发饰|發飾|头饰|頭飾|衣|服|裙|袖|耳环|耳環|耳饰|耳飾/i;

const TORSO_BODY_HINT_RE = /(?:^|[^a-z])(?:body|torso|chest|skin)(?=$|[^a-z])|素体|肌|膚|肤/i;

function isNameFacialProtected(labelCombo = '') {
  const s = normalizeClassificationName(labelCombo);
  if (!s) return false;
  if (FACIAL_EXCLUDE_RE.test(s)) return false;
  if (!FACIAL_SAFEGUARD_RE.test(s)) return false;
  if (
    TORSO_BODY_HINT_RE.test(s) &&
    !/(?:^|[^a-z])(?:face|eye|mouth|teeth|tongue|lip|lash|brow)(?=$|[^a-z])|顔|臉|脸|目|瞳|口|歯|齿|舌/i.test(s)
  ) {
    return false;
  }
  return true;
}

export function classifyNameToRole(nameStr = '') {
  const s = normalizeClassificationName(nameStr);
  if (!s) return 'auto';
  // 1. Keep facial parts (face/eyes/brows/mouth/teeth) strictly inner
  if (isNameFacialProtected(s)) {
    return 'inner';
  }
  // 2. Hair accessories (hairpins, headpieces, hair ribbons) -> Clothes/Acc ('outer')
  if (HAIR_ACC_RE.test(s)) {
    return 'outer';
  }
  // 3. Dedicated Hair category ('hair') — stays opaque by default on Clothes X-Ray
  if (HAIR_RE.test(s)) {
    return 'hair';
  }
  // 4. Explicit body skin meshes (e.g. body_waist, body_thigh, skin_body) without garment words -> 'inner'
  if (EXPLICIT_BODY_SKIN_RE.test(s) && !HARD_GARMENT_RE.test(s)) {
    return 'inner';
  }
  // 5. Clothes & Accessories -> 'outer'
  if (OUTER_CLOTHES_RE.test(s)) {
    return 'outer';
  }
  // 6. Remaining anatomical body parts -> 'inner'
  if (INNER_BODY_RE.test(s)) {
    return 'inner';
  }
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
  if (clinicalOverlayGroup) {
    clearGroupDeep(clinicalOverlayGroup);
  }

  const existing = getActiveModelGroup();
  if (existing) {
    scene.remove(existing);
    clearGroupDeep(existing);
    setActiveModelGroup(null);
  }

  state.innerMeshes = [];
  state.hairMeshes = [];
  state.outerMeshes = [];
  state.allMeshes = [];
  state.meshRoleAuto.clear();
  state.meshOverrides.clear();
  state.meshLayerKey.clear();
  state.meshOrigRenderOrder.clear();
  state.meshDisplayNames.clear();
  state.outerOrigState.clear();

  state.hasMultiMaterialSlots = false;
  state.materialRoleAuto.clear();
  state.materialOverrides.clear();
  state.materialRoleEffective.clear();
  state.materialSlotList = [];
  state.matOrigState.clear();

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
  state.currentModelIsDemo = false;
  state.calibBadgeText = 'Loading...';

  requestRender('clear-model');
}

function registerMeshes(model) {
  const replacedOriginals = new Set();
  const meshDisplayEntries = [];

  model.traverse((child) => {
    if (!child.isMesh) return;
    const origMats = Array.isArray(child.material) ? child.material : [child.material];

    // Clone GLTF/Demo materials so shared slots can toggle clothes opacity independently
    const preparedMats = origMats.map((m) => {
      if (!m) return null;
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

    const origRenderOrder = Number.isFinite(child.renderOrder) ? child.renderOrder : 0;
    state.meshOrigRenderOrder.set(child.uuid, origRenderOrder);

    preparedMats.forEach((m) => {
      m.userData = m.userData || {};
      const labelCombo = `${child.name || ''} ${m.name || ''}`;
      const facialByName = isNameFacialProtected(labelCombo);
      m.userData.isFacialFeature = facialByName;
      m.userData.isFacialProtected = facialByName;

      // Snapshot every original render property BEFORE any X-Ray modification
      const snap = {
        originalTransparent: Boolean(m.transparent),
        originalOpacity: Number.isFinite(m.opacity) ? m.opacity : 1.0,
        originalDepthWrite: m.depthWrite !== undefined ? Boolean(m.depthWrite) : true,
        originalRenderOrder: origRenderOrder,
        originalAlphaTest: Number.isFinite(m.alphaTest) ? m.alphaTest : 0,
        originalVisible: m.visible !== undefined ? Boolean(m.visible) : true,
        originalSide: m.side ?? THREE.DoubleSide,
      };
      state.outerOrigState.set(m, snap);
      state.matOrigState.set(m, snap);
    });

    const meshIndex = state.allMeshes.length;
    state.allMeshes.push(child);

    if (preparedMats.length > 1) {
      state.hasMultiMaterialSlots = true;
      let hasOuterSlot = false;
      let hasHairSlot = false;
      let hasInnerSlot = false;

      preparedMats.forEach((m, idx) => {
        const rawName = (m.name || '').trim() || `${child.name || 'Part'} [${idx + 1}]`;
        const autoRole = classifyNameToRole(rawName);
        const nameEn = translateLayerName(rawName, '', autoRole);
        const layerKey = `slot:${meshIndex}:${idx}:${rawName}`;

        state.materialRoleAuto.set(m, autoRole);
        state.materialOverrides.set(m, 'auto');
        state.materialRoleEffective.set(m, autoRole);
        state.materialSlotList.push({
          index: idx,
          meshIndex,
          layerKey,
          mesh: child,
          material: m,
          name: rawName,
          rawName,
          nameEn,
          autoRole,
        });
        if (autoRole === 'outer') hasOuterSlot = true;
        if (autoRole === 'hair') hasHairSlot = true;
        if (autoRole === 'inner') hasInnerSlot = true;
      });

      const meshRole = hasInnerSlot ? 'inner' : (hasHairSlot ? 'hair' : (hasOuterSlot ? 'outer' : 'auto'));
      const rawMeshName = (child.name || '').trim() || 'Character Mesh';
      state.meshLayerKey.set(child.uuid, `mesh:${meshIndex}:${rawMeshName}`);
      state.meshOverrides.set(child.uuid, 'auto');
      state.meshRoleAuto.set(child.uuid, meshRole);
      if (hasInnerSlot) state.innerMeshes.push(child);
      if (hasHairSlot) state.hairMeshes.push(child);
      if (hasOuterSlot) state.outerMeshes.push(child);

      meshDisplayEntries.push({
        uuid: child.uuid,
        rawName: rawMeshName,
        nameEn: translateLayerName(rawMeshName, '', meshRole),
      });
    } else {
      const m0 = preparedMats[0];
      const meshRaw = (child.name || '').trim();
      const matRaw = (m0?.name || '').trim();
      const rawName = (meshRaw && !/^(mesh|primitive|object|node)([_\s-]?\d+)?$/i.test(meshRaw))
        ? meshRaw
        : (matRaw || meshRaw || `Part_${state.allMeshes.length}`);
      const role = classifyNameToRole(`${meshRaw} ${matRaw}`);

      state.meshLayerKey.set(child.uuid, `mesh:${meshIndex}:${rawName}`);
      state.meshRoleAuto.set(child.uuid, role);
      state.meshOverrides.set(child.uuid, 'auto');
      if (role === 'outer') {
        state.outerMeshes.push(child);
      } else if (role === 'hair') {
        state.hairMeshes.push(child);
      } else if (role === 'inner') {
        state.innerMeshes.push(child);
      }

      meshDisplayEntries.push({
        uuid: child.uuid,
        rawName,
        nameEn: translateLayerName(rawName, '', role),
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

export function recomputeMeshBuckets() {
  state.innerMeshes = [];
  state.hairMeshes = [];
  state.outerMeshes = [];

  for (const mesh of state.allMeshes) {
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    if (mats.length > 1 && state.hasMultiMaterialSlots) {
      mesh.visible = true;
      let hasOuter = false;
      let hasHair = false;
      let hasInner = false;
      for (const m of mats) {
        if (!m) continue;
        const ov = state.materialOverrides.get(m) || 'auto';
        const effective = ov === 'auto' ? (state.materialRoleAuto.get(m) || 'auto') : ov;
        state.materialRoleEffective.set(m, effective);
        if (effective === 'outer') hasOuter = true;
        if (effective === 'hair') hasHair = true;
        if (effective === 'inner') hasInner = true;
      }
      if (hasInner) state.innerMeshes.push(mesh);
      if (hasHair) state.hairMeshes.push(mesh);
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
    } else if (effective === 'hair') {
      state.hairMeshes.push(mesh);
    } else if (effective === 'inner') {
      state.innerMeshes.push(mesh);
    }
  }
  applyClothesXray();
}

function getEffectiveMeshRole(mesh) {
  const override = state.meshOverrides.get(mesh.uuid) || 'auto';
  if (override !== 'auto') return override;
  return state.meshRoleAuto.get(mesh.uuid) || 'auto';
}

function shouldFadeMaterialRole(role, isProtectedFace) {
  if (!state.xrayClothes) return false;
  if (isProtectedFace) return false;
  if (role === 'outer') return true;
  if (role === 'hair' && state.xrayHair) return true;
  return false;
}

function restoreMaterialFromSnapshot(m, orig) {
  m.transparent = orig.originalTransparent;
  m.opacity = orig.originalOpacity;
  m.depthWrite = orig.originalDepthWrite;
  m.alphaTest = orig.originalAlphaTest;
}

/**
 * Clothes X-Ray with Hair Separation & Alpha-Sorting / Depth-Clipping Protection:
 * - Hair, Body Skin, and Face/Eye/Mouth stay 100% opaque by default (optional xrayHair toggle).
 * - Faded clothes: transparent = true, depthWrite = false, renderOrder = 10, scaled alphaTest.
 * - Non-faded skin/face/hair during X-Ray: renderOrder = 0, solid depthWrite = true.
 * - When X-Ray is OFF: restores every original material & mesh render property 100% verbatim.
 */
export function applyClothesXray() {
  document.getElementById('btn-xray-clothes')?.classList.toggle('active-tool', state.xrayClothes);
  const hairInd = document.getElementById('xray-hair-indicator');
  if (hairInd) {
    hairInd.textContent = state.xrayHair ? 'เปิด' : 'ปิด';
    hairInd.classList.toggle('is-on', state.xrayHair);
  }

  for (const mesh of state.allMeshes) {
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const origMeshOrder = state.meshOrigRenderOrder.get(mesh.uuid) ?? 0;

    if (mats.length > 1 && state.hasMultiMaterialSlots) {
      mesh.visible = true;
      let hasAnyFaded = false;
      let hasAnyOpaque = false;

      mats.forEach((m) => {
        if (!m) return;
        const orig = state.matOrigState.get(m) || state.outerOrigState.get(m);
        if (!orig) return;
        const role = state.materialRoleEffective.get(m) || state.materialRoleAuto.get(m) || 'auto';

        if (role === 'hidden' || orig.originalOpacity <= 0.005) {
          m.visible = false;
          return;
        }
        m.visible = orig.originalVisible !== false;

        if (!state.xrayClothes) {
          restoreMaterialFromSnapshot(m, orig);
          m.needsUpdate = true;
          return;
        }

        const isProtectedFace = Boolean(m.userData?.isFacialProtected || m.userData?.isFacialFeature);
        if (shouldFadeMaterialRole(role, isProtectedFace)) {
          hasAnyFaded = true;
          m.transparent = true;
          m.opacity = state.clothesOpacity;
          m.depthWrite = false;
          m.alphaTest = orig.originalAlphaTest > 0
            ? Math.min(orig.originalAlphaTest, Math.max(0.01, orig.originalAlphaTest * state.clothesOpacity))
            : 0;
        } else {
          hasAnyOpaque = true;
          m.transparent = orig.originalTransparent;
          m.opacity = orig.originalOpacity;
          m.depthWrite = orig.originalTransparent ? orig.originalDepthWrite : true;
          m.alphaTest = orig.originalAlphaTest;
        }
        m.needsUpdate = true;
      });

      if (!state.xrayClothes) {
        mesh.renderOrder = origMeshOrder;
      } else {
        mesh.renderOrder = (hasAnyFaded && !hasAnyOpaque) ? 10 : 0;
      }
      continue;
    }

    const effectiveRole = getEffectiveMeshRole(mesh);
    if (effectiveRole === 'hidden') {
      mesh.visible = false;
      mesh.renderOrder = origMeshOrder;
      continue;
    }
    mesh.visible = true;

    let meshFaded = false;
    mats.forEach((m) => {
      if (!m) return;
      const orig = state.matOrigState.get(m) || state.outerOrigState.get(m);
      if (!orig) return;

      if (orig.originalOpacity <= 0.005) {
        m.visible = false;
        return;
      }
      m.visible = orig.originalVisible !== false;

      if (!state.xrayClothes) {
        restoreMaterialFromSnapshot(m, orig);
        m.needsUpdate = true;
        return;
      }

      const isProtectedFace = Boolean(m.userData?.isFacialProtected || m.userData?.isFacialFeature);
      if (shouldFadeMaterialRole(effectiveRole, isProtectedFace)) {
        meshFaded = true;
        m.transparent = true;
        m.opacity = state.clothesOpacity;
        m.depthWrite = false;
        m.alphaTest = orig.originalAlphaTest > 0
          ? Math.min(orig.originalAlphaTest, Math.max(0.01, orig.originalAlphaTest * state.clothesOpacity))
          : 0;
      } else {
        m.transparent = orig.originalTransparent;
        m.opacity = orig.originalOpacity;
        m.depthWrite = orig.originalTransparent ? orig.originalDepthWrite : true;
        m.alphaTest = orig.originalAlphaTest;
      }
      m.needsUpdate = true;
    });

    if (!state.xrayClothes) {
      mesh.renderOrder = origMeshOrder;
    } else {
      mesh.renderOrder = meshFaded ? 10 : 0;
    }
  }

  requestRender('xray');
}

export async function persistCurrentLayerOverrides() {
  if (state.currentModelIsDemo) return;
  const modelKey = state.currentCalibKey || state.currentModelName;
  if (!modelKey) return;

  const overridesObj = {};
  if (state.hasMultiMaterialSlots && state.materialSlotList.length > 1) {
    for (const slot of state.materialSlotList) {
      const ov = state.materialOverrides.get(slot.material) || 'auto';
      if (VALID_LAYER_OVERRIDES.has(ov) && slot.layerKey) {
        overridesObj[slot.layerKey] = ov;
      }
    }
  } else {
    for (const mesh of state.allMeshes) {
      const ov = state.meshOverrides.get(mesh.uuid) || 'auto';
      const key = state.meshLayerKey.get(mesh.uuid);
      if (VALID_LAYER_OVERRIDES.has(ov) && key) {
        overridesObj[key] = ov;
      }
    }
  }

  await saveModelLayerOverrides(modelKey, overridesObj);
}

export async function resetCurrentLayerOverrides() {
  if (state.currentModelIsDemo) return;
  const modelKey = state.currentCalibKey || state.currentModelName;
  if (!modelKey) return;
  await clearModelLayerOverrides(modelKey);
}

function applySavedLayerOverrides(savedRecord) {
  const map = savedRecord?.overrides;
  if (!map || typeof map !== 'object') return 0;

  let appliedCount = 0;
  if (state.hasMultiMaterialSlots && state.materialSlotList.length > 1) {
    for (const slot of state.materialSlotList) {
      const savedVal = slot.layerKey ? map[slot.layerKey] : null;
      if (VALID_LAYER_OVERRIDES.has(savedVal)) {
        state.materialOverrides.set(slot.material, savedVal);
        appliedCount++;
      }
    }
  } else {
    for (const mesh of state.allMeshes) {
      const key = state.meshLayerKey.get(mesh.uuid);
      const savedVal = key ? map[key] : null;
      if (VALID_LAYER_OVERRIDES.has(savedVal)) {
        state.meshOverrides.set(mesh.uuid, savedVal);
        appliedCount++;
      }
    }
  }
  return appliedCount;
}

async function finalizeLoadedModel(
  pivotGroup,
  modelName,
  {
    calibKey = null,
    sourceType = 'local',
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
  const [savedCalib, savedLayers] = !isDemo
    ? await Promise.all([
        getModelCalibration(state.currentCalibKey),
        getModelLayerOverrides(state.currentCalibKey),
      ])
    : [null, null];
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

  const restoredLayerCount = applySavedLayerOverrides(savedLayers);
  if (restoredLayerCount > 0) {
    recomputeMeshBuckets();
  }

  applyLightingProfile('pbr_glb');
  computeBaseAnchors();
  applyClothesXray();

  computeModelVisualBounds(pivotGroup);
  frameCameraToModel('reset', { animate: false });

  document.getElementById('welcome-overlay')?.classList.add('hidden');

  if (onAfterFinalize) onAfterFinalize();
  requestRender('finalize-model');

  if (showToast) {
    const restoredTag = savedCalib ? ' • โหลดค่าปรับเทียบเดิม ✓' : '';
    const layerTag = restoredLayerCount > 0 ? ` • เลเยอร์ที่จำไว้ ${restoredLayerCount} ชิ้น` : '';
    const note = extraToastNote ? ` (${extraToastNote})` : '';
    showToast(`โหลด ${modelName} สำเร็จ (${state.calibBadgeText}${restoredTag}${layerTag})${note}`);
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
  const { showToast } = callbacks;
  if (!file) return false;
  const lowerName = file.name.toLowerCase();
  if (!lowerName.endsWith('.glb') && !lowerName.endsWith('.gltf')) {
    if (showToast) showToast('กรุณาเลือกไฟล์โมเดลนามสกุล .glb หรือ .gltf เท่านั้น');
    return false;
  }
  return loadCharacterGLB(file, callbacks);
}

export async function loadSavedRecord(metaOrRecord, callbacks = {}) {
  const { showToast } = callbacks;
  const mySeq = beginLoadSeq();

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
    isDemo: true,
    expectedSeq: mySeq,
    showToast,
    onAfterFinalize,
  });
}
