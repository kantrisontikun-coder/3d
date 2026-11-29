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
 * Computes aspect-preserving target dimensions clamped to `maxSize` (never upscales).
 */
function computeTargetSize(w, h, maxSize) {
  const longest = Math.max(w, h);
  if (longest <= maxSize) return { targetW: w, targetH: h };
  const scale = maxSize / longest;
  return {
    targetW: Math.max(1, Math.round(w * scale)),
    targetH: Math.max(1, Math.round(h * scale)),
  };
}

/**
 * Scans RGBA pixel buffer to determine whether the texture contains any real transparency (alpha < 250).
 */
function canvasHasTransparency(ctx, w, h) {
  try {
    const data = ctx.getImageData(0, 0, w, h).data;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] < 250) return true;
    }
    return false;
  } catch {
    return true; // Safe fallback to PNG if pixels cannot be inspected
  }
}

/**
 * Deduplicates by source/uuid, resizes to <= maxSize, handles DataTexture/TGA/BMP/HTMLImageElement
 * with mathematically exact flipY preservation (zero upside-down textures on GLB reload),
 * keeps SRGBColorSpace, and tags opaque textures as `image/jpeg` (quality 0.88) vs alpha as `image/png`.
 */
async function prepareExportTexture(origTex, maxSize, texCache, createdTextures, createdCanvases) {
  if (!origTex || !origTex.image) return null;

  const cacheKey = origTex.source?.uuid || origTex.uuid;
  if (texCache.has(cacheKey)) return texCache.get(cacheKey);

  const img = origTex.image;
  const isDataTex = Boolean(
    origTex.isDataTexture ||
    (img.data && Number.isFinite(img.width) && Number.isFinite(img.height))
  );
  const srcW = img.naturalWidth || img.width || 0;
  const srcH = img.naturalHeight || img.height || 0;

  if (srcW <= 0 || srcH <= 0) {
    texCache.set(cacheKey, null);
    return null;
  }

  const { targetW, targetH } = computeTargetSize(srcW, srcH, maxSize);
  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    texCache.set(cacheKey, null);
    return null;
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  let drewOk = false;

  if (isDataTex) {
    // DataTexture (e.g., TGALoader): putImageData writes row 0 -> canvas y=0, matching gl.texImage2D's row 0!
    // Preserving `outTex.flipY = Boolean(origTex.flipY)` keeps orientation 100% identical after GLB round-trip.
    const src = img.data;
    let rgba = null;
    if (src.length === srcW * srcH * 4) {
      rgba = src instanceof Uint8ClampedArray
        ? new Uint8ClampedArray(src)
        : new Uint8ClampedArray(src.buffer, src.byteOffset, src.byteLength);
    } else if (src.length === srcW * srcH * 3) {
      rgba = new Uint8ClampedArray(srcW * srcH * 4);
      for (let i = 0, j = 0; i < src.length; i += 3, j += 4) {
        rgba[j] = src[i];
        rgba[j + 1] = src[i + 1];
        rgba[j + 2] = src[i + 2];
        rgba[j + 3] = 255;
      }
    }
    if (rgba) {
      if (targetW === srcW && targetH === srcH) {
        ctx.putImageData(new ImageData(new Uint8ClampedArray(rgba), srcW, srcH), 0, 0);
      } else {
        const tmp = document.createElement('canvas');
        tmp.width = srcW;
        tmp.height = srcH;
        const tmpCtx = tmp.getContext('2d');
        if (tmpCtx) {
          tmpCtx.putImageData(new ImageData(new Uint8ClampedArray(rgba), srcW, srcH), 0, 0);
          ctx.drawImage(tmp, 0, 0, targetW, targetH);
        }
        tmp.width = 0;
        tmp.height = 0;
      }
      drewOk = true;
    }
  } else {
    try {
      ctx.drawImage(img, 0, 0, targetW, targetH);
      drewOk = true;
    } catch {
      drewOk = false;
    }
  }

  let outTex = null;

  if (drewOk) {
    const hasAlpha = canvasHasTransparency(ctx, targetW, targetH);
    const mimeType = hasAlpha ? 'image/png' : 'image/jpeg';

    createdCanvases.push(canvas);
    outTex = new THREE.Texture(canvas);
    outTex.colorSpace = THREE.SRGBColorSpace;
    outTex.wrapS = origTex.wrapS;
    outTex.wrapT = origTex.wrapT;
    outTex.repeat.copy(origTex.repeat);
    outTex.offset.copy(origTex.offset);
    // Exact flipY invariant:
    // - HTMLImageElement/Canvas from TextureLoader has flipY=true -> GLTFExporter flips once to glTF top-left.
    // - DataTexture from TGALoader has flipY=false (row 0 = bottom) -> putImageData puts row 0 at canvas top -> GLTFExporter keeps as-is!
    outTex.flipY = Boolean(origTex.flipY);
    outTex.magFilter = THREE.LinearFilter;
    outTex.minFilter = THREE.LinearMipmapLinearFilter;
    outTex.userData = { mimeType };
    outTex.needsUpdate = true;
  } else {
    canvas.width = 0;
    canvas.height = 0;
    outTex = origTex.clone();
    outTex.colorSpace = THREE.SRGBColorSpace;
    outTex.userData = { mimeType: 'image/png' };
    outTex.needsUpdate = true;
  }

  if (outTex) {
    createdTextures.push(outTex);
  }
  texCache.set(cacheKey, outTex);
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
 * Converts MeshToonMaterial / MMDToonMaterial into MeshBasicMaterial (Unlit -> KHR_materials_unlit)
 * or MeshStandardMaterial (roughness: 1, metalness: 0), resetting clothes opacity to 100%,
 * keeping English layer names, Pre-Export Fixer alphaMode, and DoubleSide.
 */
async function convertMaterialForGLB(
  origMat,
  matIndex,
  slotNameMap,
  maxSize,
  texCache,
  createdTextures,
  createdCanvases,
  createdMaterials
) {
  if (!origMat) return null;

  const origSnap = state.matOrigState.get(origMat) || state.outerOrigState.get(origMat) || {};
  const fixer = state.materialFixers.get(origMat) || {};
  const alphaMode = fixer.alphaMode || 'default';

  // Always restore pre-X-Ray opacity (never leak preview 22% clothes/42% body translucency into the .glb!)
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

  const enName =
    slotNameMap.get(origMat) ||
    (origMat.userData?.MMD?.englishName || '').trim() ||
    (origMat.name || '').trim() ||
    `Material_${matIndex + 1}`;

  const mapTex = await prepareExportTexture(origMat.map, maxSize, texCache, createdTextures, createdCanvases);
  const baseColor = origMat.color ? origMat.color.clone() : new THREE.Color(0xffffff);

  // Use THREE.DoubleSide so hair, skirts, and sleeves never appear hollow from behind
  const side = THREE.DoubleSide;

  let outMat;
  if (state.exportUnlit) {
    // Exports as KHR_materials_unlit in Three.js r170 GLTFExporter (vivid anime look & light on mobile GPU)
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
 * Strips morph targets from a cloned geometry & mesh so blendshapes never bloat the .glb.
 */
function stripMorphTargets(clonedMesh, exportGeo) {
  if (exportGeo) {
    exportGeo.morphAttributes = {};
    exportGeo.morphTargetsRelative = false;
  }
  delete clonedMesh.morphTargetInfluences;
  delete clonedMesh.morphTargetDictionary;
}

/**
 * Safe, compact, iPad Safari-compatible PMX -> binary .glb exporter:
 * - SkeletonUtils.clone() preserves full skeleton hierarchy for Auto-Calibration without touching live scene
 * - Strips morph targets, animations, hidden meshes, and hidden multi-material geometry.groups
 * - Deduplicates, resizes (1024/2048px), flipY-safely converts TGA/BMP/PNG, and encodes opaque textures as JPEG
 * - Disposes all cloned geometries/materials/textures/canvases immediately and delays Blob URL revoke 30s for iPad Safari
 */
export async function exportCurrentModelToGLB({ showToast, maxTextureSize } = {}) {
  const activeGroup = getActiveModelGroup();
  if (!activeGroup) {
    if (showToast) showToast('ยังไม่มีโมเดลเปิดอยู่บนฉาก');
    return { ok: false, error: 'NO_MODEL' };
  }

  const selectedSize = (maxTextureSize === 2048 || state.exportMaxTextureSize === 2048) ? 2048 : 1024;
  const fileBase = sanitizeFilename(state.currentModelName || 'character');
  const fileName = `${fileBase}.glb`;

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
  const createdCanvases = [];
  const createdMaterials = [];
  const createdGeometries = [];
  let clonedRoot = null;
  let strippedCount = 0;

  try {
    // 1. Safe skeleton-preserving clone of ONLY the character model (no pins, guides, floor, or 3D organs)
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

      const meshMeta = state.meshDisplayNames.get(origMesh.uuid);
      if (meshMeta?.nameEn) {
        clonedMesh.name = meshMeta.nameEn;
      }

      const isMultiMat = Array.isArray(origMesh.material) && origMesh.material.length > 1;

      // Case A: Single-material mesh
      if (!isMultiMat) {
        const meshOv = state.meshOverrides.get(origMesh.uuid) || 'auto';
        const singleMat = Array.isArray(origMesh.material) ? origMesh.material[0] : origMesh.material;
        if (meshOv === 'hidden' || isMaterialSlotHidden(singleMat)) {
          meshesToRemove.push(clonedMesh);
          strippedCount++;
          continue;
        }

        // Always clone geometry before stripping morph targets so live scene stays untouched
        const exportGeo = origMesh.geometry.clone();
        stripMorphTargets(clonedMesh, exportGeo);
        createdGeometries.push(exportGeo);
        clonedMesh.geometry = exportGeo;
        clonedMesh.visible = true;

        const conv = await convertMaterialForGLB(
          singleMat,
          0,
          slotNameMap,
          selectedSize,
          texCache,
          createdTextures,
          createdCanvases,
          createdMaterials
        );
        if (conv) clonedMesh.material = conv;
        continue;
      }

      // Case B: Multi-material PMX SkinnedMesh -> strip hidden groups, remap materialIndex, strip morph targets
      const origMats = origMesh.material;
      const oldToNewIdx = new Map();
      const compactedMats = [];

      for (let mIdx = 0; mIdx < origMats.length; mIdx++) {
        const origMat = origMats[mIdx];
        if (isMaterialSlotHidden(origMat)) {
          strippedCount++;
          continue;
        }
        const conv = await convertMaterialForGLB(
          origMat,
          mIdx,
          slotNameMap,
          selectedSize,
          texCache,
          createdTextures,
          createdCanvases,
          createdMaterials
        );
        if (!conv) continue;
        oldToNewIdx.set(mIdx, compactedMats.length);
        compactedMats.push(conv);
      }

      if (compactedMats.length === 0) {
        meshesToRemove.push(clonedMesh);
        continue;
      }

      const exportGeo = origMesh.geometry.clone();
      stripMorphTargets(clonedMesh, exportGeo);

      if (exportGeo.groups?.length) {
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
      }

      createdGeometries.push(exportGeo);
      clonedMesh.geometry = exportGeo;
      clonedMesh.visible = true;
      clonedMesh.material = compactedMats.length === 1 ? compactedMats[0] : compactedMats;
    }

    for (const deadMesh of meshesToRemove) {
      deadMesh.parent?.remove(deadMesh);
    }

    clonedRoot.updateMatrixWorld(true);

    // 5. Export binary .glb (no animations, maxTextureSize enforced, onlyVisible: true)
    // Scope JPEG quality=0.88 cleanly for GLTFExporter r170's internal canvas.toBlob(cb, 'image/jpeg')
    const exporter = new GLTFExporter();
    const origToBlob = HTMLCanvasElement.prototype.toBlob;
    let glbArrayBuffer;
    try {
      HTMLCanvasElement.prototype.toBlob = function scopedJpegQualityToBlob(cb, type, quality) {
        if (type === 'image/jpeg' && quality === undefined) {
          return origToBlob.call(this, cb, type, 0.88);
        }
        return origToBlob.call(this, cb, type, quality);
      };
      glbArrayBuffer = await exporter.parseAsync(clonedRoot, {
        binary: true,
        maxTextureSize: selectedSize,
        onlyVisible: true,
      });
    } finally {
      HTMLCanvasElement.prototype.toBlob = origToBlob;
    }

    const blob = new Blob([glbArrayBuffer], { type: 'model/gltf-binary' });
    const downloadUrl = URL.createObjectURL(blob);

    const a = document.createElement('a');
    a.href = downloadUrl;
    a.download = fileName;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();

    // Delay revoke by 30 seconds so iPad Safari finishes downloading larger .glb files cleanly
    setTimeout(() => {
      try {
        URL.revokeObjectURL(downloadUrl);
      } catch {
        // ignore
      }
    }, 30000);

    const mb = (glbArrayBuffer.byteLength / (1024 * 1024)).toFixed(1);
    const modeTag = state.exportUnlit ? 'Unlit' : 'PBR';
    const stripNote = strippedCount > 0 ? ` • ตัดชิ้นซ่อน ${strippedCount}` : '';
    if (showToast) {
      showToast(`ส่งออก ${fileName} (${mb} MB • ${selectedSize}px • ${modeTag}${stripNote}) สำเร็จ ✓`);
    }
    return { ok: true, fileName, byteLength: glbArrayBuffer.byteLength, strippedCount };
  } catch (err) {
    console.error('[GLBExporter] export failed:', err);
    const msg = err?.message || 'ไม่สามารถแปลงโมเดลเป็น .glb ได้';
    if (showToast) showToast(`แปลง .glb ไม่สำเร็จ: ${msg}`);
    return { ok: false, error: msg };
  } finally {
    // Immediately free all cloned geometries, materials, textures, skeletons & iOS Safari canvas buffers!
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
      try { geo.dispose(); } catch {}
    }
    for (const tex of createdTextures) {
      try { tex.dispose(); } catch {}
    }
    for (const mat of createdMaterials) {
      try { mat.dispose(); } catch {}
    }
    for (const c of createdCanvases) {
      try {
        c.width = 0;
        c.height = 0;
      } catch {}
    }
    texCache.clear();
  }
}
