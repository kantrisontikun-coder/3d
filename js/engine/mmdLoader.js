import * as THREE from 'three';
import { MMDLoader } from 'three/addons/loaders/MMDLoader.js';
import { TGALoader } from 'three/addons/loaders/TGALoader.js';
import { disposeMaterialDeep } from './sceneManager.js';

let activeAbortController = null;

// Neutral 1x1 PNG used when loading standalone local .pmx without texture folder
const FALLBACK_1X1_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';

export function abortActiveOnlineLoad() {
  if (activeAbortController) {
    activeAbortController.abort();
    activeAbortController = null;
  }
}

export function createActiveLoadController() {
  abortActiveOnlineLoad();
  activeAbortController = new AbortController();
  return activeAbortController;
}

export function clearActiveLoadController(controller) {
  if (!controller || activeAbortController === controller) {
    activeAbortController = null;
  }
}

function decodeURIComponentSafe(str) {
  try {
    return decodeURIComponent(str);
  } catch {
    return str;
  }
}

/**
 * Normalizes a PMX relative texture path (with `\`, `./`, `../`, CJK/Unicode, `#`, spaces)
 * against a remote resourceBaseUrl. Preserves `data:` and `blob:` URIs.
 */
export function normalizeRemoteResourceUrl(rawPath, resourceBaseUrl = '') {
  if (!rawPath || typeof rawPath !== 'string') return '';
  const trimmed = rawPath.trim();
  if (!trimmed) return '';

  if (
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://')
  ) {
    return trimmed;
  }

  // Standalone local .pmx without remote base URL: return neutral texture instead of broken 404 URL
  if (!resourceBaseUrl) {
    return FALLBACK_1X1_PNG;
  }

  const normalizedRel = trimmed
    .replace(/\\/g, '/')
    .replace(/^\/+/, '');

  try {
    const base = new URL(resourceBaseUrl.endsWith('/') ? resourceBaseUrl : `${resourceBaseUrl}/`);
    const baseParts = base.pathname
      .split('/')
      .filter((s) => s.length > 0)
      .map((s) => decodeURIComponentSafe(s));

    // Preserve repo anchor (/owner/repo/branch/) when resolving '../' on raw.githubusercontent.com
    const minRootLen = base.hostname === 'raw.githubusercontent.com' ? Math.min(3, baseParts.length) : 0;

    const relParts = normalizedRel.split('/');
    for (const part of relParts) {
      if (!part || part === '.') continue;
      if (part === '..') {
        if (baseParts.length > minRootLen) {
          baseParts.pop();
        }
      } else {
        baseParts.push(decodeURIComponentSafe(part));
      }
    }

    const encodedPath = baseParts.map((seg) => encodeURIComponent(seg)).join('/');
    return `${base.origin}/${encodedPath}`;
  } catch {
    const fallbackBase = resourceBaseUrl.endsWith('/') ? resourceBaseUrl : `${resourceBaseUrl}/`;
    const encodedRel = normalizedRel
      .split('/')
      .filter(Boolean)
      .map((seg) => encodeURIComponent(decodeURIComponentSafe(seg)))
      .join('/');
    return `${fallbackBase}${encodedRel}`;
  }
}

/**
 * Fetches binary ArrayBuffer with byte-level streaming progress, timeout, and AbortSignal.
 */
export async function fetchArrayBufferWithProgress(
  url,
  { signal, timeoutMs = 45000, onProgress } = {}
) {
  const controller = new AbortController();
  let timedOut = false;

  const onParentAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) {
      throw new DOMException('การโหลดถูกยกเลิก', 'AbortError');
    }
    signal.addEventListener('abort', onParentAbort, { once: true });
  }

  const timerId = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    const res = await fetch(url, {
      mode: 'cors',
      credentials: 'omit',
      signal: controller.signal,
    });

    if (!res.ok) {
      if (res.status === 404) {
        throw new Error('ไม่พบไฟล์โมเดลบนเซิร์ฟเวอร์ (404)');
      }
      if (res.status === 403 || res.status === 429) {
        throw new Error('เซิร์ฟเวอร์จำกัดอัตราการดาวน์โหลดชั่วคราว (Rate Limit) กรุณารอสักครู่');
      }
      throw new Error(`ดาวน์โหลดโมเดลไม่สำเร็จ (HTTP ${res.status})`);
    }

    const totalHeader = res.headers.get('content-length');
    const total = totalHeader ? Number(totalHeader) : 0;

    if (!res.body || !res.body.getReader) {
      const buf = await res.arrayBuffer();
      if (onProgress) onProgress(buf.byteLength, buf.byteLength || total);
      return buf;
    }

    const reader = res.body.getReader();
    const chunks = [];
    let received = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      received += value.byteLength;
      if (onProgress) {
        onProgress(received, total);
      }
    }

    const out = new Uint8Array(received);
    let offset = 0;
    for (const chunk of chunks) {
      out.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return out.buffer;
  } catch (err) {
    if (err?.name === 'AbortError') {
      if (timedOut) {
        throw new Error('การดาวน์โหลดโมเดลใช้เวลานานเกินกำหนด (Timeout) กรุณาลองใหม่');
      }
      throw new DOMException('ยกเลิกการโหลดโมเดลแล้ว', 'AbortError');
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new Error('ไม่มีการเชื่อมต่ออินเทอร์เน็ต กรุณาสลับไปใช้โหมดออฟไลน์หรือหุ่นตัวอย่าง');
    }
    throw new Error(err?.message || 'ไม่สามารถเชื่อมต่อคลังโมเดลออนไลน์ได้');
  } finally {
    clearTimeout(timerId);
    if (signal) {
      signal.removeEventListener('abort', onParentAbort);
    }
  }
}

function detectMMDFormat(buffer) {
  if (!buffer || buffer.byteLength < 4) return null;
  const bytes = new Uint8Array(buffer, 0, 4);
  if (bytes[0] === 0x50 && bytes[1] === 0x4d && bytes[2] === 0x58) {
    return 'pmx'; // "PMX "
  }
  if (bytes[0] === 0x50 && bytes[1] === 0x6d && bytes[2] === 0x64) {
    return 'pmd'; // "Pmd"
  }
  return null;
}

function disposeTempMesh(mesh) {
  if (!mesh) return;
  mesh.traverse((child) => {
    if (child.isMesh) {
      if (child.geometry) child.geometry.dispose();
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      for (const m of mats) {
        if (m) disposeMaterialDeep(m);
      }
    }
  });
}

/**
 * Builds an MMD SkinnedMesh wrapped in a THREE.Group from an in-memory .pmx/.pmd ArrayBuffer.
 * Waits briefly for initial textures to settle cleanly while tracking failures non-fatally.
 */
export async function loadMMDFromBuffer(
  buffer,
  resourceBaseUrl = '',
  { displayName = 'MMD Character', signal, onProgress } = {}
) {
  if (signal?.aborted) {
    throw new DOMException('ยกเลิกการโหลดโมเดลแล้ว', 'AbortError');
  }

  const ext = detectMMDFormat(buffer);
  if (ext !== 'pmx' && ext !== 'pmd') {
    throw new Error('ไฟล์นี้ไม่ใช่โมเดล MMD (.pmx/.pmd) ที่รองรับ');
  }

  let itemsStarted = 0;
  let itemsFinished = 0;
  const finalFailedUrls = new Set();
  let managerSettled = false;
  let resolveTextures = null;

  const texturesDonePromise = new Promise((resolve) => {
    resolveTextures = resolve;
  });

  const settleIfDone = () => {
    if (!managerSettled && resolveTextures) {
      managerSettled = true;
      resolveTextures();
    }
  };

  const normalizedBaseUrl = resourceBaseUrl
    ? (resourceBaseUrl.endsWith('/') ? resourceBaseUrl : `${resourceBaseUrl}/`)
    : '';

  const buildLowercaseDirFallbackUrl = (resolvedUrl) => {
    if (!normalizedBaseUrl || !resolvedUrl.startsWith(normalizedBaseUrl)) return null;
    const rel = resolvedUrl.slice(normalizedBaseUrl.length);
    const slashIdx = rel.lastIndexOf('/');
    if (slashIdx <= 0) return null;
    const dirPart = rel.slice(0, slashIdx);
    const filePart = rel.slice(slashIdx + 1);
    const lowerDir = dirPart.toLowerCase();
    if (dirPart === lowerDir) return null;
    return `${normalizedBaseUrl}${lowerDir}/${filePart}`;
  };

  const manager = new THREE.LoadingManager();
  manager.setURLModifier((url) => normalizeRemoteResourceUrl(url, resourceBaseUrl));

  const wrapCaseFallback = (texLoader) => {
    const origLoad = texLoader.load.bind(texLoader);
    texLoader.load = (url, onLoad, onProgressCb, onErrorCb) => {
      const resolved = manager.resolveURL(url);
      const altUrl = buildLowercaseDirFallbackUrl(resolved);
      let primaryTex = null;

      primaryTex = origLoad(
        url,
        onLoad,
        onProgressCb,
        (err) => {
          if (!altUrl) {
            finalFailedUrls.add(resolved);
            if (onErrorCb) onErrorCb(err);
            return;
          }
          origLoad(
            altUrl,
            (altTex) => {
              if (primaryTex && altTex) {
                primaryTex.image = altTex.image;
                if (altTex.format) primaryTex.format = altTex.format;
                if (altTex.type) primaryTex.type = altTex.type;
                primaryTex.needsUpdate = true;
              }
              if (onLoad) onLoad(primaryTex || altTex);
            },
            undefined,
            (err2) => {
              finalFailedUrls.add(altUrl);
              if (onErrorCb) onErrorCb(err2 || err);
            }
          );
        }
      );
      return primaryTex;
    };
    return texLoader;
  };

  const tgaLoader = wrapCaseFallback(new TGALoader(manager));
  manager.addHandler(/\.tga(\?.*)?$/i, tgaLoader);

  manager.onStart = (_url, _loaded, total) => {
    itemsStarted = Math.max(itemsStarted, total || 1);
  };

  manager.onProgress = (_url, loaded, total) => {
    itemsFinished = loaded;
    const denom = Math.max(total || itemsStarted || 1, 1);
    if (onProgress) {
      onProgress({
        stage: 'textures',
        loaded,
        total: denom,
        percent: Math.min(99, Math.round(85 + (loaded / denom) * 14)),
      });
    }
  };

  manager.onLoad = () => {
    settleIfDone();
  };

  const loader = new MMDLoader(manager);
  loader.setCrossOrigin('anonymous');
  wrapCaseFallback(loader.meshBuilder.materialBuilder.textureLoader);

  const parser = loader._getParser();
  const data = ext === 'pmd' ? parser.parsePmd(buffer, true) : parser.parsePmx(buffer, true);

  let mesh;
  try {
    mesh = loader.meshBuilder
      .setCrossOrigin('anonymous')
      .build(data, '', undefined, (err) => {
        if (err) console.warn('[MMDLoader] resource error:', err);
      });
  } catch (err) {
    throw new Error(`ไม่สามารถสร้างโครงสร้างโมเดล PMX ได้ (${err?.message || 'parse error'})`);
  }

  if (!mesh || !mesh.geometry || mesh.geometry.attributes?.position?.count === 0) {
    disposeTempMesh(mesh);
    throw new Error('ไม่พบข้อมูลตาข่าย 3 มิติ (Geometry) ในไฟล์โมเดลนี้');
  }

  // Wrap SkinnedMesh in a Group so model transforms never collide with skeleton matrices
  const rootGroup = new THREE.Group();
  rootGroup.name = displayName;
  rootGroup.add(mesh);

  // Give queued remote textures up to 12s to finish decoding before revealing scene
  if (itemsStarted > 0 && !managerSettled) {
    await new Promise((resolve, reject) => {
      let aborted = false;
      const onAbort = () => {
        aborted = true;
        clearTimeout(graceTimer);
        disposeTempMesh(rootGroup);
        reject(new DOMException('ยกเลิกการโหลดโมเดลแล้ว', 'AbortError'));
      };
      if (signal) {
        if (signal.aborted) {
          onAbort();
          return;
        }
        signal.addEventListener('abort', onAbort, { once: true });
      }

      const graceTimer = setTimeout(() => {
        if (signal) signal.removeEventListener('abort', onAbort);
        settleIfDone();
        resolve();
      }, 12000);

      texturesDonePromise.then(() => {
        if (aborted) return;
        clearTimeout(graceTimer);
        if (signal) signal.removeEventListener('abort', onAbort);
        resolve();
      });
    });
  }

  if (signal?.aborted) {
    disposeTempMesh(rootGroup);
    throw new DOMException('ยกเลิกการโหลดโมเดลแล้ว', 'AbortError');
  }

  return {
    rootGroup,
    failedTextureCount: finalFailedUrls.size,
    materialCount: Array.isArray(mesh.material) ? mesh.material.length : 1,
    boneCount: mesh.skeleton?.bones?.length || 0,
  };
}

/**
 * Downloads an online .pmx model with live progress and parses it before replacing scene.
 */
export async function loadMMDFromUrl(
  modelUrl,
  resourceBaseUrl,
  { displayName = 'MMD Character', signal, onProgress } = {}
) {
  if (onProgress) {
    onProgress({ stage: 'download', loaded: 0, total: 0, percent: 2 });
  }

  const buffer = await fetchArrayBufferWithProgress(modelUrl, {
    signal,
    timeoutMs: 45000,
    onProgress: (loaded, total) => {
      if (onProgress) {
        const pct = total > 0 ? Math.min(82, Math.max(4, Math.round((loaded / total) * 82))) : 45;
        onProgress({ stage: 'download', loaded, total, percent: pct });
      }
    },
  });

  if (onProgress) {
    onProgress({ stage: 'parse', loaded: buffer.byteLength, total: buffer.byteLength, percent: 84 });
  }

  return loadMMDFromBuffer(buffer, resourceBaseUrl, {
    displayName,
    signal,
    onProgress,
  });
}
