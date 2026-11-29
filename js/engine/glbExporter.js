import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { state } from '../state.js';
import { getActiveModelGroup } from './sceneManager.js';

/**
 * Returns true when the currently displayed character model is a PMX/PMD (MMD) model.
 */
export function isCurrentModelPMX() {
  if (!getActiveModelGroup() || state.currentModelIsDemo) return false;
  if (state.currentModelFormat === 'pmx' || state.currentModelFormat === 'pmd') return true;
  if (state.lightingProfile === 'anime_mmd') return true;
  const n = (state.currentModelName || '').toLowerCase();
  return n.endsWith('.pmx') || n.endsWith('.pmd');
}

function sanitizeFilename(rawName = 'character') {
  const base = String(rawName)
    .replace(/\.(pmx|pmd|glb|gltf)$/i, '')
    .replace(/[\\/:*?"<>|]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  return base || 'character';
}

/**
 * Converts DataTexture (e.g. TGALoader output) or ImageBitmap onto an HTMLCanvasElement-backed
 * THREE.Texture so GLTFExporter embeds 100% of textures into the binary .glb without dropping them.
 */
function prepareExportTexture(origTex, texCache, createdTextures) {
  if (!origTex || !origTex.image) return null;
  if (texCache.has(origTex)) return texCache.get(origTex);

  const img = origTex.image;
  const isDataTex = Boolean(
    origTex.isDataTexture ||
    (img.data && Number.isFinite(img.width) && Number.isFinite(img.height))
  );
  const isBitmap = typeof ImageBitmap !== 'undefined' && img instanceof ImageBitmap;

  let outTex = null;

  if (isDataTex && img.width > 0 && img.height > 0) {
    const w = img.width;
    const h = img.height;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    const src = img.data;
    let rgba;
    if (src.length === w * h * 4) {
      rgba = src instanceof Uint8ClampedArray ? src : new Uint8ClampedArray(src.buffer, src.byteOffset, src.byteLength);
    } else if (src.length === w * h * 3) {
      rgba = new Uint8ClampedArray(w * h * 4);
      for (let i = 0, j = 0; i < src.length; i += 3, j += 4) {
        rgba[j] = src[i];
        rgba[j + 1] = src[i + 1];
        rgba[j + 2] = src[i + 2];
        rgba[j + 3] = 255;
      }
    }
    if (rgba && ctx) {
      const imageData = new ImageData(new Uint8ClampedArray(rgba), w, h);
      ctx.putImageData(imageData, 0, 0);
      outTex = new THREE.Texture(canvas);
      outTex.colorSpace = THREE.SRGBColorSpace;
      outTex.wrapS = origTex.wrapS;
      outTex.wrapT = origTex.wrapT;
      outTex.repeat.copy(origTex.repeat);
      outTex.offset.copy(origTex.offset);
      outTex.flipY = origTex.flipY;
      outTex.magFilter = THREE.LinearFilter;
      outTex.minFilter = THREE.LinearMipmapLinearFilter;
      outTex.needsUpdate = true;
    }
  } else if (isBitmap && img.width > 0 && img.height > 0) {
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(img, 0, 0);
      outTex = new THREE.Texture(canvas);
      outTex.colorSpace = THREE.SRGBColorSpace;
      outTex.wrapS = origTex.wrapS;
      outTex.wrapT = origTex.wrapT;
      outTex.repeat.copy(origTex.repeat);
      outTex.offset.copy(origTex.offset);
      outTex.flipY = origTex.flipY;
      outTex.needsUpdate = true;
    }
  } else if ((img.naturalWidth || img.width) > 0 && (img.naturalHeight || img.height) > 0) {
    outTex = origTex.clone();
    outTex.colorSpace = THREE.SRGBColorSpace;
    outTex.needsUpdate = true;
  }

  if (outTex) {
    createdTextures.push(outTex);
  }
  texCache.set(origTex, outTex);
  return outTex;
}

/**
 * Converts an MMDToonMaterial / MeshToonMaterial into a clean PBR MeshStandardMaterial
 * restoring 100% original (pre-X-Ray) opacity & alpha settings and preserving English layer names.
 */
function convertMaterialForGLB(origMat, matIndex, slotNameMap, texCache, createdTextures, createdMaterials) {
  if (!origMat) return null;

  const origSnap = state.matOrigState.get(origMat) || state.outerOrigState.get(origMat) || {};
  const isHiddenOverlay = Boolean(origSnap.isHiddenMorphOverlay || origMat.userData?.MMD?.isHiddenMorphOverlay);

  const restoredOpacity = Number.isFinite(origSnap.opacity)
    ? origSnap.opacity
    : (Number.isFinite(origMat.opacity) ? origMat.opacity : 1.0);
  const restoredTransparent = origSnap.transparent !== undefined
    ? Boolean(origSnap.transparent)
    : Boolean(origMat.transparent);
  const restoredAlphaTest = origSnap.alphaTest !== undefined
    ? origSnap.alphaTest
    : (origMat.alphaTest ?? 0);
  const restoredDepthWrite = origSnap.depthWrite !== undefined
    ? Boolean(origSnap.depthWrite)
    : !restoredTransparent;
  const restoredSide = origSnap.side !== undefined
    ? origSnap.side
    : (origMat.side ?? THREE.FrontSide);
  const restoredVisible = origSnap.visible !== undefined
    ? Boolean(origSnap.visible)
    : (origMat.visible !== false);

  const enName =
    slotNameMap.get(origMat) ||
    (origMat.userData?.MMD?.englishName || '').trim() ||
    (origMat.name || '').trim() ||
    `Material_${matIndex + 1}`;

  const mapTex = prepareExportTexture(origMat.map, texCache, createdTextures);
  const baseColor = origMat.color ? origMat.color.clone() : new THREE.Color(0xffffff);

  const stdMat = new THREE.MeshStandardMaterial({
    name: enName,
    color: baseColor,
    roughness: 1.0,
    metalness: 0.0,
    map: mapTex,
    transparent: isHiddenOverlay ? true : restoredTransparent,
    opacity: isHiddenOverlay ? 0.0 : restoredOpacity,
    alphaTest: isHiddenOverlay ? 0.0 : restoredAlphaTest,
    depthWrite: isHiddenOverlay ? false : restoredDepthWrite,
    side: restoredSide,
    visible: isHiddenOverlay ? false : restoredVisible,
  });
  stdMat.userData = {};

  createdMaterials.push(stdMat);
  return stdMat;
}

/**
 * Clones ONLY the active character model (never pins, guide rings, floor stage, or 3D organs),
 * converts MMD/Toon materials to clean MeshStandardMaterial with embedded canvas-safe textures,
 * restores 100% pre-X-Ray opacity, exports binary .glb, triggers mobile download, and frees memory.
 */
export async function exportCurrentModelToGLB({ showToast } = {}) {
  const activeGroup = getActiveModelGroup();
  if (!activeGroup) {
    if (showToast) showToast('ยังไม่มีโมเดลเปิดอยู่บนฉาก');
    return { ok: false, error: 'NO_MODEL' };
  }

  const fileBase = sanitizeFilename(state.currentModelName || 'character');
  const fileName = `${fileBase}.glb`;

  // Map original Material instance -> translated English layer name
  const slotNameMap = new Map();
  for (const slot of (state.materialSlotList || [])) {
    if (slot?.material && slot?.nameEn) {
      slotNameMap.set(slot.material, slot.nameEn);
    }
  }

  const origMeshes = [];
  activeGroup.traverse((obj) => {
    if (obj.isMesh) origMeshes.push(obj);
  });

  const texCache = new Map();
  const createdTextures = [];
  const createdMaterials = [];
  let clonedRoot = null;

  try {
    // SkeletonUtils.clone preserves SkinnedMesh -> Skeleton -> Bone bindings cleanly
    clonedRoot = SkeletonUtils.clone(activeGroup);
    clonedRoot.name = fileBase;

    const clonedMeshes = [];
    clonedRoot.traverse((obj) => {
      // Strip internal non-serializable MMD/app userData so GLTFExporter JSON stays clean
      obj.userData = {};
      if (obj.isMesh) clonedMeshes.push(obj);
    });

    for (let i = 0; i < clonedMeshes.length; i++) {
      const clonedMesh = clonedMeshes[i];
      const origMesh = origMeshes[i];
      if (!origMesh) continue;

      // Preserve English translated mesh name
      const meshMeta = state.meshDisplayNames.get(origMesh.uuid);
      if (meshMeta?.nameEn) {
        clonedMesh.name = meshMeta.nameEn;
      }

      // Restore visibility on meshes that may have been hidden in Layer Inspector
      clonedMesh.visible = true;

      const origMats = Array.isArray(origMesh.material) ? origMesh.material : [origMesh.material];
      const converted = origMats.map((m, idx) =>
        convertMaterialForGLB(m, idx, slotNameMap, texCache, createdTextures, createdMaterials)
      );

      clonedMesh.material = Array.isArray(origMesh.material)
        ? converted
        : (converted[0] || clonedMesh.material);
    }

    clonedRoot.updateMatrixWorld(true);

    const exporter = new GLTFExporter();
    const glbArrayBuffer = await exporter.parseAsync(clonedRoot, {
      binary: true,
      onlyVisible: false,
    });

    const blob = new Blob([glbArrayBuffer], { type: 'model/gltf-binary' });
    const downloadUrl = URL.createObjectURL(blob);

    const a = document.createElement('a');
    a.href = downloadUrl;
    a.download = fileName;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();

    // Give mobile browsers enough time to initiate file save before revoking the Blob URL
    setTimeout(() => {
      try {
        URL.revokeObjectURL(downloadUrl);
      } catch {
        // ignore
      }
    }, 10000);

    const mb = (glbArrayBuffer.byteLength / (1024 * 1024)).toFixed(1);
    if (showToast) showToast(`ส่งออก ${fileName} (${mb} MB) สำเร็จแล้ว ✓`);
    return { ok: true, fileName, byteLength: glbArrayBuffer.byteLength };
  } catch (err) {
    console.error('[GLBExporter] export failed:', err);
    const msg = err?.message || 'ไม่สามารถแปลงโมเดลเป็น .glb ได้';
    if (showToast) showToast(`แปลง .glb ไม่สำเร็จ: ${msg}`);
    return { ok: false, error: msg };
  } finally {
    // Dispose ONLY newly created materials, textures, and cloned skeletons —
    // NEVER dispose shared BufferGeometry that still belongs to the live activeModelGroup!
    if (clonedRoot) {
      clonedRoot.traverse((obj) => {
        if (obj.isSkinnedMesh && obj.skeleton && typeof obj.skeleton.dispose === 'function') {
          obj.skeleton.dispose();
        }
      });
      clonedRoot.clear();
      clonedRoot = null;
    }
    for (const tex of createdTextures) {
      try {
        tex.dispose();
      } catch {
        // ignore
      }
    }
    for (const mat of createdMaterials) {
      try {
        mat.dispose();
      } catch {
        // ignore
      }
    }
    texCache.clear();
  }
}
