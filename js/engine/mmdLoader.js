import * as THREE from 'three';
import { MMDLoader } from 'three/addons/loaders/MMDLoader.js';
import { TGALoader } from 'three/addons/loaders/TGALoader.js';
import {
  disposeMaterialDeep,
  enhanceTextureSharpness,
  schedulePostTextureFrames,
} from './sceneManager.js';

let activeAbortController = null;

// Neutral 1x1 PNG used when loading standalone local .pmx without texture folder
const FALLBACK_1X1_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';

const TEX_DIR_CACHE_KEY = 'AnatomyProbeTexDirCache_v1';
const TEX_DIR_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const memDirCache = new Map();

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

function readTexDirCache() {
  try {
    const raw = window.localStorage.getItem(TEX_DIR_CACHE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeTexDirCacheEntry(cacheKey, filesMapObj) {
  try {
    const all = readTexDirCache();
    all[cacheKey] = { updatedAt: Date.now(), files: filesMapObj };
    const entries = Object.entries(all);
    if (entries.length > 40) {
      entries.sort((a, b) => (b[1]?.updatedAt || 0) - (a[1]?.updatedAt || 0));
      const trimmed = Object.fromEntries(entries.slice(0, 40));
      window.localStorage.setItem(TEX_DIR_CACHE_KEY, JSON.stringify(trimmed));
    } else {
      window.localStorage.setItem(TEX_DIR_CACHE_KEY, JSON.stringify(all));
    }
  } catch {
    // Ignore localStorage quota failures
  }
}

/**
 * Tier 3 Lazy Lookup: queries GitHub Contents API ONCE per character folder (cached 24h)
 * to resolve true case-sensitive filenames when upstream Windows PMX paths differ in casing.
 */
async function resolveRepoFileCaseInsensitive(rawUrl, signal) {
  try {
    const u = new URL(rawUrl);
    if (u.hostname !== 'raw.githubusercontent.com') return null;
    const segs = u.pathname.split('/').filter(Boolean).map(decodeURIComponentSafe);
    if (segs.length < 5) return null;

    const owner = segs[0];
    const repo = segs[1];
    const branch = segs[2];
    const fileNameLower = segs[segs.length - 1].toLowerCase();
    const dirSegs = segs.slice(3, -1);
    const dirRel = dirSegs.join('/');
    const cacheKey = `${owner}/${repo}@${branch}/${dirRel.toLowerCase()}`;

    let fileMap = memDirCache.get(cacheKey);
    if (!fileMap) {
      const stored = readTexDirCache()[cacheKey];
      if (stored && stored.files && (Date.now() - stored.updatedAt < TEX_DIR_TTL_MS)) {
        fileMap = stored.files;
        memDirCache.set(cacheKey, fileMap);
      }
    }

    if (!fileMap) {
      // Check parent directory too if subfolder casing differed (e.g. 'Tex' vs 'tex')
      const apiUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${dirSegs.map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(branch)}`;
      const res = await fetch(apiUrl, {
        headers: { Accept: 'application/vnd.github+json' },
        signal,
      });
      if (!res.ok) return null;
      const items = await res.json();
      if (!Array.isArray(items)) return null;
      fileMap = {};
      for (const it of items) {
        if (it?.type === 'file' && it.name) {
          fileMap[it.name.toLowerCase()] = it.name;
        }
      }
      memDirCache.set(cacheKey, fileMap);
      writeTexDirCacheEntry(cacheKey, fileMap);
    }

    const actualName = fileMap[fileNameLower];
    if (!actualName) return null;
    const encodedParts = [owner, repo, branch, ...dirSegs, actualName].map((s) => encodeURIComponent(s));
    return `https://raw.githubusercontent.com/${encodedParts.join('/')}`;
  } catch {
    return null;
  }
}

/**
 * Normalizes a raw PMX relative texture path (with `\`, `./`, `../`, CJK/Unicode, `#`, `+`, `%`, spaces)
 * against a remote resourceBaseUrl. Never decodes raw PMX strings so literal `%` signs survive safely.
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
    // Base URL pathname comes pre-encoded from buildRawGitHubUrl, so decode ONLY base parts safely
    const baseParts = base.pathname
      .split('/')
      .filter((s) => s.length > 0)
      .map((s) => decodeURIComponentSafe(s));

    const minRootLen = base.hostname === 'raw.githubusercontent.com' ? Math.min(3, baseParts.length) : 0;

    const relParts = normalizedRel.split('/');
    for (const part of relParts) {
      if (!part || part === '.') continue;
      if (part === '..') {
        if (baseParts.length > minRootLen) {
          baseParts.pop();
        }
      } else {
        // Raw filesystem name from PMX: NEVER call decodeURIComponent here
        baseParts.push(part);
      }
    }

    const encodedPath = baseParts.map((seg) => encodeURIComponent(seg)).join('/');
    return `${base.origin}/${encodedPath}`;
  } catch {
    const fallbackBase = resourceBaseUrl.endsWith('/') ? resourceBaseUrl : `${resourceBaseUrl}/`;
    const encodedRel = normalizedRel
      .split('/')
      .filter((seg) => seg.length > 0 && seg !== '.')
      .map((seg) => encodeURIComponent(seg))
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
  if (bytes[0] === 0x50 && bytes[1] === 0x4d && bytes[2] === 0x58) return 'pmx';
  if (bytes[0] === 0x50 && bytes[1] === 0x6d && bytes[2] === 0x64) return 'pmd';
  return null;
}

function disposeTempMesh(mesh) {
  if (!mesh) return;
  mesh.traverse((child) => {
    if (child.isSkinnedMesh && child.skeleton && typeof child.skeleton.dispose === 'function') {
      child.skeleton.dispose();
    }
    if (child.isMesh) {
      if (child.geometry) child.geometry.dispose();
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      for (const m of mats) {
        if (m) disposeMaterialDeep(m);
      }
    }
  });
}

const EYE_OVERLAY_RE = /highlight|eye[\s_-]?hi|eye[\s_-]?light|eye[\s_-]?star|eye[\s_-]?shadow|cornea|tear|blush|sparkle|shine|lens|glass|ハイライト|瞳光|目光|眼影|涙|頬染|照れ|赤面/i;
const ADDITIVE_FX_RE = /highlight|eye[\s_-]?hi|eye[\s_-]?light|eye[\s_-]?star|sparkle|shine|glow|fx|effect|halo|star|light|ハイライト|瞳光|目光|星|光/i;

/**
 * Normalizes any PMX/MMD relative texture path (`Tex\Eye_Hi.PNG`, `./tex/a.png`, `sub/../tex/a.png`)
 * into a canonical lowercase forward-slash key for reliable offline Blob Map lookups.
 */
export function normalizeBundleTexKey(rawPath = '') {
  if (!rawPath || typeof rawPath !== 'string') return '';
  let s = rawPath.trim().split('?')[0].split('#')[0];
  if (!s) return '';
  s = s.replace(/\\/g, '/').replace(/^\/+/, '');
  const parts = s.split('/');
  const stack = [];
  for (const seg of parts) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      if (stack.length > 0) stack.pop();
    } else {
      stack.push(seg);
    }
  }
  return stack.join('/').toLowerCase();
}

function getBasenameKey(normPath) {
  const idx = normPath.lastIndexOf('/');
  return idx >= 0 ? normPath.slice(idx + 1) : normPath;
}

/**
 * Inspects UV pixels mapped by a material slot to distinguish:
 * - Opaque (`transparent: false, alphaTest: 0, depthWrite: true`)
 * - Cutout (`transparent: false, alphaTest: 0.42, depthWrite: true` for crisp lace/lashes/feathers)
 * - Semi-transparent / Eye Overlay (`transparent: true, alphaTest: 0.008, depthWrite: false`)
 * Properly respects WebGL `tex.flipY` (1 - v) so top/bottom UV regions are never sampled upside down!
 */
export function classifyMaterialAlphaFromTexture(mat, tex, geometry, groupIndex) {
  if (!mat || !tex || !tex.image || mat.userData?.MMD?.isHiddenMorphOverlay) return;
  const baseOpacity = Number.isFinite(mat.userData?.MMD?.diffuseAlpha)
    ? mat.userData.MMD.diffuseAlpha
    : mat.opacity;

  if (baseOpacity <= 0.005) {
    mat.visible = false;
    mat.transparent = true;
    mat.opacity = 0;
    mat.depthWrite = false;
    return;
  }

  const mmdMeta = mat.userData?.MMD || {};
  const matLabel = `${mmdMeta.rawName || mat.name || ''} ${mmdMeta.englishName || ''}`;
  const isEyeOverlay = EYE_OVERLAY_RE.test(matLabel);
  const envFlag = mmdMeta.envFlag ?? 0;

  let imgData = null;
  const img = tex.image;
  if (img.data && img.width && img.height) {
    imgData = img;
  } else if (img.width && img.height && typeof document !== 'undefined') {
    try {
      const canvas = tex._cachedSampleCanvas || document.createElement('canvas');
      if (!tex._cachedSampleCtx) {
        // Downsample huge 4096px textures onto 512px canvas once for ultra-fast alpha probing
        const maxSide = 512;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        tex._cachedSampleCanvas = canvas;
        tex._cachedSampleCtx = ctx;
        tex._cachedSampleData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      }
      imgData = tex._cachedSampleData;
    } catch {
      imgData = null;
    }
  }

  if (!imgData || !imgData.data || !geometry?.groups?.[groupIndex]) {
    if (baseOpacity < 0.99 || isEyeOverlay) {
      mat.transparent = true;
      mat.alphaTest = 0.008;
      mat.depthWrite = false;
    }
    return;
  }

  const uvs = geometry.attributes?.uv?.array;
  const idxArr = geometry.index?.array;
  const group = geometry.groups[groupIndex];
  if (!uvs || !idxArr || !group || group.count === 0) return;

  const W = imgData.width;
  const H = imgData.height;
  const px = imgData.data;
  if (px.length !== W * H * 4) return;

  // WebGL TextureLoader sets flipY=true (v=0 is bottom), whereas 2D Canvas ImageData has y=0 at top!
  const flipY = tex.flipY !== false;
  const wrap01 = (val) => ((val % 1) + 1) % 1;

  let sampled = 0;
  let cutoutZero = 0;
  let semiTrans = 0;
  let nearBlackOpaque = 0;
  const triCount = Math.floor(group.count / 3);
  const denseSample = isEyeOverlay || triCount <= 80;
  const stepTri = denseSample ? 1 : Math.max(1, Math.floor(triCount / 160));

  const probeUV = (u, v) => {
    const su = wrap01(u);
    const sv = flipY ? (1 - wrap01(v)) : wrap01(v);
    const x = Math.min(W - 1, Math.max(0, Math.floor(su * W)));
    const y = Math.min(H - 1, Math.max(0, Math.floor(sv * H)));
    const pOff = (y * W + x) * 4;
    const r = px[pOff];
    const g = px[pOff + 1];
    const b = px[pOff + 2];
    const a = px[pOff + 3];
    sampled++;
    if (a < 18) cutoutZero++;
    else if (a < 238) semiTrans++;
    else if (Math.max(r, g, b) < 22) nearBlackOpaque++;
  };

  for (let t = 0; t < triCount; t += stepTri) {
    const baseI = group.start + t * 3;
    const i0 = idxArr[baseI];
    const i1 = idxArr[baseI + 1];
    const i2 = idxArr[baseI + 2];
    const u0 = uvs[i0 * 2];
    const v0 = uvs[i0 * 2 + 1];
    const u1 = uvs[i1 * 2];
    const v1 = uvs[i1 * 2 + 1];
    const u2 = uvs[i2 * 2];
    const v2 = uvs[i2 * 2 + 1];

    probeUV((u0 + u1 + u2) / 3, (v0 + v1 + v2) / 3);
    if (denseSample) {
      // Sample mid-edges as well so small eye-highlight quads never miss transparent margins
      probeUV((u0 + u1) * 0.5, (v0 + v1) * 0.5);
      probeUV((u1 + u2) * 0.5, (v1 + v2) * 0.5);
      probeUV((u2 + u0) * 0.5, (v2 + v0) * 0.5);
    }
  }

  if (sampled === 0) return;

  if (isEyeOverlay) {
    if (semiTrans > 0 || cutoutZero > 0 || baseOpacity < 0.99) {
      mat.transparent = true;
      mat.alphaTest = 0.008;
      mat.depthWrite = false;
      mat.polygonOffset = true;
      mat.polygonOffsetFactor = -1;
      mat.polygonOffsetUnits = -1;
    } else if (nearBlackOpaque / sampled >= 0.25 || envFlag === 2) {
      // RGB black-background eye sparkle/highlight overlay -> Additive blending so it never turns the eye solid white!
      mat.transparent = true;
      mat.alphaTest = 0.004;
      mat.depthWrite = false;
      mat.blending = THREE.AdditiveBlending;
      mat.polygonOffset = true;
      mat.polygonOffsetFactor = -1;
      mat.polygonOffsetUnits = -1;
    } else {
      // Fallback: prevent opaque white plane from occluding iris behind it
      mat.transparent = true;
      mat.alphaTest = 0.01;
      mat.depthWrite = false;
    }
    mat.needsUpdate = true;
    return;
  }

  if (baseOpacity < 0.99) {
    mat.transparent = true;
    mat.alphaTest = 0.01;
    mat.depthWrite = false;
  } else if (semiTrans / sampled >= 0.05) {
    mat.transparent = true;
    mat.alphaTest = 0.01;
    mat.depthWrite = false;
  } else if (cutoutZero > 0) {
    // Crisp cutout (lashes, lace, bangs, filigree) without transparency depth artifacts
    mat.transparent = false;
    mat.alphaTest = 0.42;
    mat.depthWrite = true;
  } else {
    mat.transparent = false;
    mat.alphaTest = 0;
    mat.depthWrite = true;
  }
  mat.needsUpdate = true;
}

/**
 * Extracts all unique relative texture/sphere/toon paths referenced inside a parsed PMX/PMD object.
 */
function extractPmxTexturePaths(data) {
  const paths = new Set();
  if (Array.isArray(data?.textures)) {
    for (const p of data.textures) {
      if (typeof p === 'string' && p.trim()) paths.add(p.trim());
    }
  }
  if (Array.isArray(data?.materials)) {
    for (const m of data.materials) {
      if (typeof m?.fileName === 'string' && m.fileName.trim()) paths.add(m.fileName.trim());
      if (typeof m?.envFileName === 'string' && m.envFileName.trim()) paths.add(m.envFileName.trim());
      if (m?.toonFlag === 0 && typeof m?.toonFileName === 'string' && m.toonFileName.trim()) {
        paths.add(m.toonFileName.trim());
      }
    }
  }
  return Array.from(paths);
}

/**
 * Builds an MMD SkinnedMesh wrapped in a THREE.Group from an in-memory .pmx/.pmd ArrayBuffer.
 * Supports both online remote base URLs (with 3-tier case fallback) and fully offline `offlineBlobMap` bundles.
 */
export async function loadMMDFromBuffer(
  buffer,
  resourceBaseUrl = '',
  { displayName = 'MMD Character', offlineBlobMap = null, signal, onProgress } = {}
) {
  if (signal?.aborted) {
    throw new DOMException('ยกเลิกการโหลดโมเดลแล้ว', 'AbortError');
  }

  const ext = detectMMDFormat(buffer);
  if (ext !== 'pmx' && ext !== 'pmd') {
    throw new Error('ไฟล์นี้ไม่ใช่โมเดล MMD (.pmx/.pmd) ที่รองรับ');
  }

  const isOfflineBundle = Boolean(offlineBlobMap && offlineBlobMap.size > 0);
  const offlineBaseLookup = new Map();
  if (isOfflineBundle) {
    for (const [k, v] of offlineBlobMap.entries()) {
      const base = getBasenameKey(k);
      if (base && !offlineBaseLookup.has(base)) {
        offlineBaseLookup.set(base, v);
      }
    }
  }

  let itemsStarted = 0;
  const finalFailedUrls = new Set();
  const resolvedTextureUrls = new Map(); // normalizedKey -> final working remote URL
  const texRecoveryHooks = new WeakMap(); // Texture -> Array<() => void>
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

  const buildFastFallbackUrls = (resolvedUrl) => {
    if (!normalizedBaseUrl || !resolvedUrl.startsWith(normalizedBaseUrl)) return [];
    const rel = resolvedUrl.slice(normalizedBaseUrl.length);
    const slashIdx = rel.lastIndexOf('/');
    const cands = [];
    if (slashIdx > 0) {
      const dirPart = rel.slice(0, slashIdx);
      const filePart = rel.slice(slashIdx + 1);
      const lowerDir = dirPart.toLowerCase();
      if (lowerDir !== dirPart) {
        cands.push(`${normalizedBaseUrl}${lowerDir}/${filePart}`);
      }
      const lowerFile = filePart.toLowerCase();
      if (lowerFile !== filePart) {
        cands.push(`${normalizedBaseUrl}${lowerDir}/${lowerFile}`);
      }
    } else {
      const lowerRel = rel.toLowerCase();
      if (lowerRel !== rel) {
        cands.push(`${normalizedBaseUrl}${lowerRel}`);
      }
    }
    return Array.from(new Set(cands));
  };

  const resolveOfflineBlobUrl = (rawUrl) => {
    if (!isOfflineBundle) return null;
    if (typeof rawUrl !== 'string') return null;
    if (rawUrl.startsWith('blob:') || rawUrl.startsWith('data:')) return rawUrl;
    const key = normalizeBundleTexKey(rawUrl);
    if (key && offlineBlobMap.has(key)) return offlineBlobMap.get(key);
    const base = getBasenameKey(key);
    if (base && offlineBaseLookup.has(base)) return offlineBaseLookup.get(base);
    return FALLBACK_1X1_PNG;
  };

  const manager = new THREE.LoadingManager();
  manager.setURLModifier((url) => {
    if (isOfflineBundle) {
      return resolveOfflineBlobUrl(url);
    }
    return normalizeRemoteResourceUrl(url, resourceBaseUrl);
  });

  const wrapCaseFallback = (texLoader, isTga = false) => {
    const origLoad = texLoader.load.bind(texLoader);
    texLoader.load = (url, onLoad, onProgressCb, onErrorCb) => {
      const normKey = normalizeBundleTexKey(url);
      const resolved = manager.resolveURL(url);
      let primaryTex = null;

      const handleSuccess = (tex, finalUrl = resolved) => {
        if (normKey && finalUrl && /^https?:\/\//i.test(finalUrl)) {
          resolvedTextureUrls.set(normKey, finalUrl);
        }
        // Ensure sRGB color space, mipmaps & sharpness on every async-loaded texture
        enhanceTextureSharpness(tex, { isToon: false, isColor: true });
        if (onLoad) onLoad(tex);
        const hooks = texRecoveryHooks.get(tex);
        if (hooks) hooks.forEach((fn) => fn(tex));
        schedulePostTextureFrames(3);
      };

      const finishWithRecoveredTex = (altTex, finalUrl) => {
        if (primaryTex && altTex) {
          primaryTex.image = altTex.image;
          if (altTex.format) primaryTex.format = altTex.format;
          if (altTex.type) primaryTex.type = altTex.type;
          primaryTex._loadFailed = false;
          enhanceTextureSharpness(primaryTex, { isToon: false, isColor: true });
          // Dispose duplicate Texture shell cleanly without dropping shared .image
          altTex.image = null;
          altTex.dispose();
        }
        handleSuccess(primaryTex || altTex, finalUrl);
      };

      primaryTex = origLoad(
        url,
        (tex) => handleSuccess(tex, resolved),
        onProgressCb,
        async (err) => {
          if (signal?.aborted) return;

          // Offline bundle mode: never hit external network or GitHub API
          if (isOfflineBundle) {
            if (primaryTex) primaryTex._loadFailed = true;
            finalFailedUrls.add(url);
            if (onErrorCb) onErrorCb(err);
            return;
          }

          // Tier 2: Fast local guess variants (Tex/ -> tex/, Upper.PNG -> lower.png)
          const fastCands = buildFastFallbackUrls(resolved);
          for (const altUrl of fastCands) {
            if (signal?.aborted) return;
            const ok = await new Promise((res) => {
              origLoad(
                altUrl,
                (altTex) => {
                  finishWithRecoveredTex(altTex, altUrl);
                  res(true);
                },
                undefined,
                () => res(false)
              );
            });
            if (ok) return;
          }

          // Tier 3: Lazy GitHub Contents API case-insensitive directory scan (cached 24h)
          if (resolved.startsWith('https://raw.githubusercontent.com/')) {
            const exactCaseUrl = await resolveRepoFileCaseInsensitive(resolved, signal);
            if (exactCaseUrl && exactCaseUrl !== resolved && !fastCands.includes(exactCaseUrl)) {
              const targetLoader = !isTga && /\.tga(\?.*)?$/i.test(exactCaseUrl)
                ? manager.getHandler('.tga') || texLoader
                : texLoader;
              const ok3 = await new Promise((res) => {
                (targetLoader === texLoader ? origLoad : targetLoader.load.bind(targetLoader))(
                  exactCaseUrl,
                  (altTex) => {
                    finishWithRecoveredTex(altTex, exactCaseUrl);
                    res(true);
                  },
                  undefined,
                  () => res(false)
                );
              });
              if (ok3) return;
            }
          }

          if (primaryTex) primaryTex._loadFailed = true;
          finalFailedUrls.add(resolved);
          if (onErrorCb) onErrorCb(err);
        }
      );
      return primaryTex;
    };
    return texLoader;
  };

  const tgaLoader = wrapCaseFallback(new TGALoader(manager), true);
  manager.addHandler(/\.tga(\?.*)?$/i, tgaLoader);

  manager.onStart = (_url, _loaded, total) => {
    itemsStarted = Math.max(itemsStarted, total || 1);
  };

  manager.onProgress = (_url, loaded, total) => {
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
  wrapCaseFallback(loader.meshBuilder.materialBuilder.textureLoader, false);

  const parser = loader._getParser();
  const data = ext === 'pmd' ? parser.parsePmd(buffer, true) : parser.parsePmx(buffer, true);
  const parsedTexturePaths = extractPmxTexturePaths(data);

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

  // Apply Phase 3 MMD Material, Eye Overlay & Crispness Fidelity using parsed binary metadata
  const rawMatsMeta = data.materials || [];
  const matsArr = Array.isArray(mesh.material) ? mesh.material : [mesh.material];

  matsArr.forEach((mat, idx) => {
    if (!mat) return;
    const pmxMat = rawMatsMeta[idx];
    mat.userData = mat.userData || {};
    mat.userData.MMD = mat.userData.MMD || {};

    const diffuseAlpha = pmxMat?.diffuse ? pmxMat.diffuse[3] : (Number.isFinite(mat.opacity) ? mat.opacity : 1.0);
    const matFlag = pmxMat?.flag ?? 0;
    const envFlag = pmxMat?.envFlag ?? 0;
    const rawName = pmxMat?.name || mat.name || '';
    const englishName = pmxMat?.englishName || '';
    const labelCombo = `${rawName} ${englishName}`;

    mat.userData.MMD.materialIndex = idx;
    mat.userData.MMD.rawName = rawName;
    mat.userData.MMD.englishName = englishName;
    mat.userData.MMD.flag = matFlag;
    mat.userData.MMD.diffuseAlpha = diffuseAlpha;
    mat.userData.MMD.envFlag = envFlag;
    mat.userData.MMD.toonFlag = pmxMat?.toonFlag ?? 0;

    // Crucial Fidelity Fix: Respect PMX DoubleSide flag (bit 0) so co-planar linings (e.g. 裙擺+) never overwrite outer skirt!
    if (ext === 'pmx') {
      mat.side = (matFlag & 0x01) === 1 ? THREE.DoubleSide : THREE.FrontSide;
    }

    // Preserve AdditiveBlending on additive sphere (.spa) highlight/FX layers; use NormalBlending on regular surfaces
    const isAdditiveOverlay = envFlag === 2 && ADDITIVE_FX_RE.test(labelCombo);
    if (isAdditiveOverlay) {
      mat.blending = THREE.AdditiveBlending;
      mat.transparent = true;
      mat.depthWrite = false;
    } else {
      mat.blending = THREE.NormalBlending;
      mat.blendSrc = THREE.SrcAlphaFactor;
      mat.blendDst = THREE.OneMinusSrcAlphaFactor;
    }

    // Reduce flat ambient-as-emissive haze so PMX fabric & face lines look sharp like GLB / babylon-mmd
    if (mat.emissive && mat.map) {
      mat.emissiveIntensity = 0.30;
    }
    if (mat.specular && typeof mat.shininess === 'number' && !/metal|armor|gem|gold|silver|glass|eye|金属|金屬|瞳|目/i.test(labelCombo)) {
      mat.specular.multiplyScalar(0.45);
    }

    // Zero-alpha morph overlay materials (e.g. blush / blush+ overlays) stay hidden until needed
    if (diffuseAlpha <= 0.005) {
      mat.visible = false;
      mat.transparent = true;
      mat.opacity = 0;
      mat.depthWrite = false;
      mat.userData.MMD.isHiddenMorphOverlay = true;
    }

    if (mat.gradientMap) {
      enhanceTextureSharpness(mat.gradientMap, { isToon: true });
    }
    if (mat.matcap) {
      enhanceTextureSharpness(mat.matcap, { isToon: false, isColor: true });
    }
    if (mat.map) {
      enhanceTextureSharpness(mat.map, { isToon: false, isColor: true });
      const reclassify = (loadedTex) => {
        enhanceTextureSharpness(loadedTex, { isToon: false, isColor: true });
        classifyMaterialAlphaFromTexture(mat, loadedTex, mesh.geometry, idx);
      };
      const existingHooks = texRecoveryHooks.get(mat.map) || [];
      existingHooks.push(reclassify);
      texRecoveryHooks.set(mat.map, existingHooks);

      if (Array.isArray(mat.map.readyCallbacks)) {
        mat.map.readyCallbacks.push(reclassify);
      }
      // If image already cached synchronously, classify immediately
      if (mat.map.image) {
        classifyMaterialAlphaFromTexture(mat, mat.map, mesh.geometry, idx);
      }
    }
  });

  // Wrap SkinnedMesh in a Group so model transforms never collide with skeleton matrices
  const rootGroup = new THREE.Group();
  rootGroup.name = displayName;
  rootGroup.add(mesh);

  // Wait up to 12s for textures to settle cleanly before revealing model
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

  // Final alpha, eye-overlay 404 guard & sharpness sweep once initial textures settle
  matsArr.forEach((mat, idx) => {
    if (!mat) return;
    const mmdMeta = mat.userData?.MMD || {};
    const labelCombo = `${mmdMeta.rawName || mat.name || ''} ${mmdMeta.englishName || ''}`;

    if (mat.map && mat.map._loadFailed && EYE_OVERLAY_RE.test(labelCombo)) {
      // Prevent missing eye-highlight / cornea texture from rendering as a solid white rectangle covering the iris!
      mat.visible = false;
      mat.transparent = true;
      mat.opacity = 0;
      mat.depthWrite = false;
      mmdMeta.isHiddenMorphOverlay = true;
      mat.needsUpdate = true;
      return;
    }

    if (mat.map && mat.map.image) {
      enhanceTextureSharpness(mat.map, { isToon: false, isColor: true });
      classifyMaterialAlphaFromTexture(mat, mat.map, mesh.geometry, idx);
      // Clean temporary offscreen sample buffer so RAM stays minimal
      delete mat.map._cachedSampleCanvas;
      delete mat.map._cachedSampleCtx;
      delete mat.map._cachedSampleData;
    }
  });

  if (signal?.aborted) {
    disposeTempMesh(rootGroup);
    throw new DOMException('ยกเลิกการโหลดโมเดลแล้ว', 'AbortError');
  }

  return {
    rootGroup,
    failedTextureCount: finalFailedUrls.size,
    materialCount: matsArr.length,
    boneCount: mesh.skeleton?.bones?.length || 0,
    resolvedTextureUrls,
    parsedTexturePaths,
    rawBuffer: buffer,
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

/**
 * Collects every texture/sphere/toon file referenced by a PMX/PMD buffer as bit-exact Blobs
 * for complete Offline Bundle storage in IndexedDB (uses resolved URLs + browser HTTP cache).
 */
export async function collectMmdBundleTextures({
  pmxBuffer,
  resourceBaseUrl = '',
  resolvedTextureUrls = null,
  parsedTexturePaths = null,
  signal,
  onProgress,
}) {
  let texPaths = Array.isArray(parsedTexturePaths) && parsedTexturePaths.length > 0
    ? parsedTexturePaths
    : null;

  if (!texPaths) {
    const ext = detectMMDFormat(pmxBuffer);
    const tmpLoader = new MMDLoader();
    const parser = tmpLoader._getParser();
    const data = ext === 'pmd' ? parser.parsePmd(pmxBuffer, true) : parser.parsePmx(pmxBuffer, true);
    texPaths = extractPmxTexturePaths(data);
  }

  // Deduplicate by normalized lowercase relative path
  const uniqueMap = new Map();
  for (const raw of texPaths) {
    const key = normalizeBundleTexKey(raw);
    if (!key || raw.startsWith('data:') || raw.startsWith('blob:')) continue;
    if (!uniqueMap.has(key)) uniqueMap.set(key, raw);
  }

  const entries = Array.from(uniqueMap.entries());
  const total = entries.length;
  const textures = [];
  let totalBytes = 0;
  let failedCount = 0;
  let completed = 0;

  const normalizedBaseUrl = resourceBaseUrl
    ? (resourceBaseUrl.endsWith('/') ? resourceBaseUrl : `${resourceBaseUrl}/`)
    : '';

  const fetchOne = async ([key, rawPath]) => {
    if (signal?.aborted) throw new DOMException('ยกเลิกการบันทึกแล้ว', 'AbortError');
    const cands = [];
    const knownUrl = resolvedTextureUrls instanceof Map ? resolvedTextureUrls.get(key) : null;
    if (knownUrl) cands.push(knownUrl);

    const primaryUrl = normalizeRemoteResourceUrl(rawPath, resourceBaseUrl);
    if (primaryUrl && !cands.includes(primaryUrl) && /^https?:\/\//i.test(primaryUrl)) {
      cands.push(primaryUrl);
    }

    // Add fast lowercase directory/file fallback candidates if primary wasn't pre-resolved
    if (!knownUrl && primaryUrl && normalizedBaseUrl && primaryUrl.startsWith(normalizedBaseUrl)) {
      const rel = primaryUrl.slice(normalizedBaseUrl.length);
      const slashIdx = rel.lastIndexOf('/');
      if (slashIdx > 0) {
        const d = rel.slice(0, slashIdx);
        const f = rel.slice(slashIdx + 1);
        cands.push(`${normalizedBaseUrl}${d.toLowerCase()}/${f}`);
        cands.push(`${normalizedBaseUrl}${d.toLowerCase()}/${f.toLowerCase()}`);
      } else {
        cands.push(`${normalizedBaseUrl}${rel.toLowerCase()}`);
      }
    }

    const tried = new Set();
    let blob = null;

    for (const url of cands) {
      if (!url || tried.has(url)) continue;
      tried.add(url);
      try {
        const res = await fetch(url, { mode: 'cors', cache: 'force-cache', signal });
        if (res.ok) {
          blob = await res.blob();
          break;
        }
      } catch (err) {
        if (err?.name === 'AbortError') throw err;
      }
    }

    // Tier 3 GitHub case-insensitive fallback if needed
    if (!blob && primaryUrl && primaryUrl.startsWith('https://raw.githubusercontent.com/')) {
      const exactUrl = await resolveRepoFileCaseInsensitive(primaryUrl, signal);
      if (exactUrl && !tried.has(exactUrl)) {
        try {
          const res = await fetch(exactUrl, { mode: 'cors', cache: 'force-cache', signal });
          if (res.ok) blob = await res.blob();
        } catch (err) {
          if (err?.name === 'AbortError') throw err;
        }
      }
    }

    if (blob && blob.size > 0) {
      textures.push({ key, relPath: rawPath, blob });
      totalBytes += blob.size;
    } else {
      failedCount++;
    }

    completed++;
    if (onProgress) {
      onProgress({
        stage: 'textures',
        loaded: completed,
        total,
        percent: total > 0 ? Math.min(96, Math.round(15 + (completed / total) * 80)) : 95,
      });
    }
  };

  // Run with bounded concurrency (4) to stay responsive on mobile
  const CONCURRENCY = 4;
  let cursor = 0;
  const workers = Array.from({ length: Math.min(CONCURRENCY, Math.max(1, entries.length)) }, async () => {
    while (cursor < entries.length) {
      const item = entries[cursor++];
      await fetchOne(item);
    }
  });
  await Promise.all(workers);

  return { textures, totalBytes, failedCount };
}
