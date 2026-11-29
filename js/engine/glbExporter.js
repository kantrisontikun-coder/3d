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
 * Draws ANY DataTexture (TGA), BMP, ImageBitmap, or HTMLImageElement onto a clean HTMLCanvasElement
 * backed THREE.Texture with SRGBColorSpace so GLTFExporter embeds 100% of textures into the .glb!
 */
function prepareExportTexture(origTex, texCache, createdTextures) {
  if (!origTex || !origTex.image) return null;
  if (texCache.has(origTex)) return texCache.get(origTex);

  const img = origTex.image;
  const isDataTex = Boolean(
    origTex.isDataTexture ||
    (img.data && Number.isFinite(img.width) && Number.isFinite(img.height))
  );
  const w = img.naturalWidth || img.width || 0;
  const h = img.naturalHeight || img.height || 0;

  let outTex = null;

  if (isDataTex && w > 0 && h > 0) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    const src = img.data;
    let rgba = null;

    if (src.length === w * h * 4) {
      rgba = src instanceof Uint8ClampedArray
        ? new Uint8ClampedArray(src)
        : new Uint8ClampedArray(src.buffer, src.byteOffset, src.byteLength);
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
  } else if (w > 0 && h > 0) {
    // Draw HTMLImageElement (PNG/JPG/BMP/WebP), ImageBitmap, or Canvas onto a fresh HTMLCanvasElement
    // so BMP/blob/TGA-derived textures are always embedded reliably as PNG inside binary .glb.
    try {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, w, h);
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
    } catch {
      outTex = origTex.clone();
      outTex.colorSpace = THREE.SRGBColorSpace;
      outTex.needsUpdate = true;
    }
  }

  if (outTex) {
    createdTextures.push(outTex);
  }
  texCache.set(origTex, outTex);
  return outTex;
}

function isMaterialSlotHidden(origMat) {
  if (!origMat) return true;
  const role = state.materialRoleEffective.get(origMat) || state.materialOverrides.get(origMat) || 'auto';
  if (role === 'hidden') return true;
  const origSnap = state.matOrigState.get(origMat) || state.outerOrigState.get(origMat);
  if (origSnap?.isHiddenMorphOverlay || origMat.userData?.MMD?.isHiddenMorphOverlay) return true;
  if (origSnap && origSnap.opacity <= 0.005) return true;
  return false;
}

/**
 * Converts an MMDToonMaterial / MeshToonMaterial into either:
 * - MeshBasicMaterial (when `state.exportUnlit === true`, exporting KHR_materials_unlit for vivid Phoshco anime look)
 * - MeshStandardMaterial (roughness: 1, metalness: 0 when Unlit is OFF)
 * Always resets clothes/body X-Ray translucency back to 100% original opacity,
 * applies user Pre-Export Fixer alphaMode & cleanHaze choices, and preserves English layer names & DoubleSide.
 */
function convertMaterialForGLB(origMat, matIndex, slotNameMap, texCache, createdTextures, createdMaterials) {
  if (!origMat) return null;

  const origSnap = state.matOrigState.get(origMat) || state.outerOrigState.get(origMat) || {};
  const fixer = state.materialFixers.get(origMat) || {};
  const alphaMode = fixer.alphaMode || 'default';

  const restoredOpacity = Number.isFinite(origSnap.opacity)
    ? origSnap.opacity
    : (Number.isFinite(origMat.opacity) ? origMat.opacity : 1.0);

  let transparent;
  let alphaTest;
  let depthWrite;
  if (alphaMode === 'cutout') {
    transparent = false;
    alphaTest = 0.5;
    depthWrite = true;
  } else if (alphaMode === 'opaque') {
    transparent = false;
    alphaTest = 0;
    depthWrite = true;
  } else {
    transparent = origSnap.transparent !== undefined
      ? Boolean(origSnap.transparent)
      : Boolean(origMat.transparent);
    alphaTest = origSnap.alphaTest !== undefined
      ? origSnap.alphaTest
      : (origMat.alphaTest ?? 0);
    depthWrite = origSnap.depthWrite !== undefined
      ? Boolean(origSnap.depthWrite)
      : !transparent;
  }

  const side = origSnap.side !== undefined ? origSnap.side : THREE.DoubleSide;

  const enName =
    slotNameMap.get(origMat) ||
    (origMat.userData?.MMD?.englishName || '').trim() ||
    (origMat.name || '').trim() ||
    `Material_${matIndex + 1}`;

  const mapTex = prepareExportTexture(origMat.map, texCache, createdTextures);
  const baseColor = origMat.color ? origMat.color.clone() : new THREE.Color(0xffffff);

  let outMat;
  if (state.exportUnlit) {
    // MeshBasicMaterial exports as KHR_materials_unlit in Three.js GLTFExporter -> crisp, vivid anime shading
    outMat = new THREE.MeshBasicMaterial({
      name: enName,
      color: baseColor,
      map: mapTex,
      transparent,
      opacity: restoredOpacity,
      alphaTest,
      depthWrite,
      side,
    });
  } else {
    outMat = new THREE.MeshStandardMaterial({
      name: enName,
      color: baseColor,
      roughness: 1.0,
      metalness: 0.0,
      map: mapTex,
      transparent,
      opacity: restoredOpacity,
      alphaTest,
      depthWrite,
      side,
    });
  }
  outMat.userData = {};

  createdMaterials.push(outMat);
  return outMat;
}

/**
 * Clones ONLY the active character model (never pins, guide rings, floor stage, or 3D organs),
 * strips all meshes & multi-material groups marked "Hide", resets X-Ray opacity to 100%,
 * converts materials (Unlit KHR_materials_unlit or Standard PBR) + canvas-backed textures,
 * exports binary .glb, downloads `<name>.glb`, and frees all cloned memory.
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
  const createdGeometries = [];
  let clonedRoot = null;
  let strippedCount = 0;

  try {
    // SkeletonUtils.clone preserves SkinnedMesh -> Skeleton -> Bone bindings cleanly
    clonedRoot = SkeletonUtils.clone(activeGroup);
    clonedRoot.name = fileBase;

    const clonedMeshes = [];
    clonedRoot.traverse((obj) => {
      obj.userData = {};
      if (obj.isMesh) clonedMeshes.push(obj);
    });

    const meshesToRemove = [];

    for (let i = 0; i < clonedMeshes.length; i++) {
      const clonedMesh = clonedMeshes[i];
      const origMesh = origMeshes[i];
      if (!origMesh) continue;

      // Preserve English translated mesh name
      const meshMeta = state.meshDisplayNames.get(origMesh.uuid);
      if (meshMeta?.nameEn) {
        clonedMesh.name = meshMeta.nameEn;
      }

      // Case A: Single-material mesh marked hidden -> strip mesh entirely from .glb
      const isMultiMat = Array.isArray(origMesh.material) && origMesh.material.length > 1;
      if (!isMultiMat) {
        const meshOv = state.meshOverrides.get(origMesh.uuid) || 'auto';
        const singleMat = Array.isArray(origMesh.material) ? origMesh.material[0] : origMesh.material;
        if (meshOv === 'hidden' || isMaterialSlotHidden(singleMat)) {
          meshesToRemove.push(clonedMesh);
          strippedCount++;
          continue;
        }
        clonedMesh.visible = true;
        const conv = convertMaterialForGLB(singleMat, 0, slotNameMap, texCache, createdTextures, createdMaterials);
        if (conv) clonedMesh.material = conv;
        continue;
      }

      // Case B: Multi-material PMX SkinnedMesh -> strip hidden groups & compact material indices!
      const origMats = origMesh.material;
      const oldToNewIdx = new Map();
      const compactedMats = [];

      for (let mIdx = 0; mIdx < origMats.length; mIdx++) {
        const origMat = origMats[mIdx];
        if (isMaterialSlotHidden(origMat)) {
          strippedCount++;
          continue;
        }
        const conv = convertMaterialForGLB(origMat, mIdx, slotNameMap, texCache, createdTextures, createdMaterials);
        if (!conv) continue;
        oldToNewIdx.set(mIdx, compactedMats.length);
        compactedMats.push(conv);
      }

      if (compactedMats.length === 0) {
        meshesToRemove.push(clonedMesh);
        continue;
      }

      clonedMesh.visible = true;

      if (compactedMats.length < origMats.length && origMesh.geometry?.groups?.length) {
        // Clone BufferGeometry ONLY when stripping hidden groups so live scene geometry is never mutated
        const exportGeo = origMesh.geometry.clone();
        const keptGroups = [];
        for (const g of exportGeo.groups) {
          const newIdx = oldToNewIdx.get(g.materialIndex);
          if (newIdx !== undefined) {
            keptGroups.push({ start: g.start, count: g.count, materialIndex: newIdx });
          }
        }
        exportGeo.clearGroups();
        for (const kg of keptGroups) {
          exportGeo.addGroup(kg.start, kg.count, kg.materialIndex);
        }
        createdGeometries.push(exportGeo);
        clonedMesh.geometry = exportGeo;
      }

      clonedMesh.material = compactedMats.length === 1 ? compactedMats[0] : compactedMats;
    }

    for (const deadMesh of meshesToRemove) {
      deadMesh.parent?.remove(deadMesh);
    }

    clonedRoot.updateMatrixWorld(true);

    const exporter = new GLTFExporter();
    const glbArrayBuffer = await exporter.parseAsync(clonedRoot, {
      binary: true,
      onlyVisible: true,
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

    setTimeout(() => {
      try {
        URL.revokeObjectURL(downloadUrl);
      } catch {
        // ignore
      }
    }, 10000);

    const mb = (glbArrayBuffer.byteLength / (1024 * 1024)).toFixed(1);
    const modeTag = state.exportUnlit ? 'Unlit' : 'PBR';
    const stripNote = strippedCount > 0 ? ` • ตัดชิ้นซ่อน ${strippedCount} ชิ้น` : '';
    if (showToast) showToast(`ส่งออก ${fileName} (${mb} MB • ${modeTag}${stripNote}) สำเร็จ ✓`);
    return { ok: true, fileName, byteLength: glbArrayBuffer.byteLength, strippedCount };
  } catch (err) {
    console.error('[GLBExporter] export failed:', err);
    const msg = err?.message || 'ไม่สามารถแปลงโมเดลเป็น .glb ได้';
    if (showToast) showToast(`แปลง .glb ไม่สำเร็จ: ${msg}`);
    return { ok: false, error: msg };
  } finally {
    // Dispose ONLY newly created geometries/materials/textures & cloned skeletons (never live scene geometries!)
    if (clonedRoot) {
      clonedRoot.traverse((obj) => {
        if (obj.isSkinnedMesh && obj.skeleton && typeof obj.skeleton.dispose === 'function') {
          obj.skeleton.dispose();
        }
      });
      clonedRoot.clear();
      clonedRoot = null;
    }
    for (const geo of createdGeometries) {
      try {
        geo.dispose();
      } catch {
        // ignore
      }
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
