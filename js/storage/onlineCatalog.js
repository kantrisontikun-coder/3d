import {
  PHOSHCO_SOURCES,
  buildRawGitHubUrl,
  parseGitHubRepoInput,
} from '../data/onlineSources.js';

const CATALOG_CACHE_KEY = 'AnatomyProbeOnlineCatalog_v1';
const CUSTOM_REPOS_KEY = 'AnatomyProbeCustomRepos_v1';
const CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours

function readJsonStore(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJsonStore(key, value) {
  const payload = JSON.stringify(value);
  try {
    window.localStorage.setItem(key, payload);
  } catch {
    // Evict oldest catalog cache entries first if quota exceeded (never touch user studio prefs)
    if (key === CATALOG_CACHE_KEY && value && typeof value === 'object') {
      try {
        const entries = Object.entries(value).sort(
          (a, b) => (a[1]?.updatedAt || 0) - (b[1]?.updatedAt || 0)
        );
        const trimmed = { ...value };
        while (entries.length > 1) {
          const [oldestKey] = entries.shift();
          delete trimmed[oldestKey];
          try {
            window.localStorage.setItem(key, JSON.stringify(trimmed));
            return;
          } catch {
            // Keep evicting older entries
          }
        }
      } catch {
        // Ignore fallback failure
      }
    }
  }
}

function getAllCatalogCache() {
  return readJsonStore(CATALOG_CACHE_KEY, {});
}

function setSourceCatalogCache(sourceId, items, unsupportedBpmxCount = 0) {
  const all = getAllCatalogCache();
  all[sourceId] = {
    updatedAt: Date.now(),
    items,
    unsupportedBpmxCount,
  };
  writeJsonStore(CATALOG_CACHE_KEY, all);
}

export function getCustomRepos() {
  const list = readJsonStore(CUSTOM_REPOS_KEY, []);
  return Array.isArray(list) ? list : [];
}

function saveCustomRepos(list) {
  writeJsonStore(CUSTOM_REPOS_KEY, list);
}

function stripRepoPrefix(path, prefix) {
  const s = String(path || '').replace(/^\/+/, '');
  if (prefix && s.toLowerCase().startsWith(prefix.toLowerCase())) {
    return s.slice(prefix.length);
  }
  return s;
}

function deriveSkinLabel(dirPath, isSkinManifest) {
  if (!isSkinManifest) return 'Default';
  const parts = String(dirPath || '').replace(/\/+$/, '').split('/').filter(Boolean);
  const last = parts[parts.length - 1] || 'Skin';
  return `${last} (สกิน)`;
}

function normalizePhoshcoEntries(rawList, src, isSkinManifest) {
  if (!Array.isArray(rawList)) return [];
  const out = [];

  for (const row of rawList) {
    const rawPmx = String(row?.pmx || '').trim();
    const rawDir = stripRepoPrefix(row?.directory || '', src.prefixStrip).replace(/\/+$/, '');
    if (!rawPmx || !rawDir) continue;

    // Verified: all .bpmx entries in Phoshco repos have a sibling .pmx file of the exact same base name
    const isBpmx = /\.bpmx$/i.test(rawPmx);
    const resolvedPmx = isBpmx ? rawPmx.replace(/\.bpmx$/i, '.pmx') : rawPmx;
    if (!/\.(pmx|glb|gltf)$/i.test(resolvedPmx)) continue;

    const ext = resolvedPmx.split('.').pop().toLowerCase();
    const modelRelPath = `${rawDir}/${resolvedPmx}`;
    const resourceDir = `${rawDir}/`;
    const imgRelPath = row?.image ? stripRepoPrefix(row.image, src.prefixStrip) : '';

    out.push({
      id: `${src.id}:${isSkinManifest ? 'skin:' : ''}${row.id ?? modelRelPath}`,
      calibKey: `online:${src.id}/${modelRelPath}`,
      sourceId: src.id,
      sourceLabel: src.label,
      name: String(row.name || resolvedPmx.replace(/\.(pmx|glb|gltf)$/i, '')),
      variant: deriveSkinLabel(rawDir, isSkinManifest),
      isSkin: isSkinManifest,
      element: row.element || '',
      weaponType: row.weaponType || '',
      rarity: row.rarity || 0,
      gender: row.gender || '',
      format: ext,
      supported: true,
      resolvedFromBpmx: isBpmx,
      modelUrl: buildRawGitHubUrl(src.owner, src.repo, src.branch, modelRelPath),
      resourceBaseUrl: buildRawGitHubUrl(src.owner, src.repo, src.branch, resourceDir),
      thumbUrl: imgRelPath ? buildRawGitHubUrl(src.owner, src.repo, src.branch, imgRelPath) : null,
    });
  }
  return out;
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 12000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    return res;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchPhoshcoCatalog(sourceId, { forceRefresh = false } = {}) {
  const src = PHOSHCO_SOURCES[sourceId];
  if (!src) throw new Error(`ไม่พบแหล่งข้อมูล ${sourceId}`);

  const cached = getAllCatalogCache()[sourceId];
  const cacheFresh = cached && Array.isArray(cached.items) && (Date.now() - cached.updatedAt < CACHE_TTL_MS);
  if (!forceRefresh && cacheFresh) {
    return {
      items: cached.items,
      unsupportedBpmxCount: cached.unsupportedBpmxCount || 0,
      fromCache: true,
      stale: false,
      error: null,
    };
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    if (cached?.items?.length) {
      return {
        items: cached.items,
        unsupportedBpmxCount: cached.unsupportedBpmxCount || 0,
        fromCache: true,
        stale: true,
        error: 'ไม่มีการเชื่อมต่ออินเทอร์เน็ต — แสดงรายชื่อจากแคชชั่วคราว',
      };
    }
    return {
      items: [],
      unsupportedBpmxCount: 0,
      fromCache: false,
      stale: false,
      error: 'ขณะนี้อยู่ในโหมดออฟไลน์ กรุณาต่ออินเทอร์เน็ตหรือใช้ไฟล์ .glb ในเครื่อง',
    };
  }

  try {
    const results = await Promise.all(
      src.manifests.map(async (mf, idx) => {
        const url = buildRawGitHubUrl(src.owner, src.repo, src.branch, mf);
        const res = await fetchWithTimeout(url, { cache: forceRefresh ? 'no-cache' : 'default' }, 14000);
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} จาก ${mf}`);
        }
        const json = await res.json();
        return normalizePhoshcoEntries(json, src, idx > 0 || mf === 'skins.json');
      })
    );

    const merged = [];
    const seenIds = new Set();
    for (const list of results) {
      for (const item of list) {
        if (seenIds.has(item.modelUrl)) continue;
        seenIds.add(item.modelUrl);
        merged.push(item);
      }
    }

    setSourceCatalogCache(sourceId, merged, 0);
    return {
      items: merged,
      unsupportedBpmxCount: 0,
      fromCache: false,
      stale: false,
      error: null,
    };
  } catch (err) {
    if (cached?.items?.length) {
      return {
        items: cached.items,
        unsupportedBpmxCount: cached.unsupportedBpmxCount || 0,
        fromCache: true,
        stale: true,
        error: `ดึงข้อมูลล่าสุดไม่สำเร็จ (${err.message || 'Network Error'}) — ใช้รายชื่อจากแคชเดิม`,
      };
    }
    return {
      items: [],
      unsupportedBpmxCount: 0,
      fromCache: false,
      stale: false,
      error: err.name === 'AbortError'
        ? 'การเชื่อมต่อหมดเวลา (Timeout) กรุณาลองใหม่หรือสลับไปโหมดออฟไลน์'
        : `ไม่สามารถเชื่อมต่อคลัง ${src.fullName} ได้ (${err.message || 'Offline'})`,
    };
  }
}

function guessNameFromTreePath(path) {
  const segs = path.split('/').filter(Boolean);
  const file = segs[segs.length - 1] || path;
  const base = file.replace(/\.(pmx|bpmx|glb|gltf)$/i, '');
  if (segs.length >= 2) {
    const parent = segs[segs.length - 2];
    if (parent && parent.toLowerCase() !== 'chars' && parent !== base) {
      return { name: parent, variant: base };
    }
  }
  return { name: base, variant: 'Custom Repo' };
}

export async function fetchCustomRepoCatalog(repoMeta, { forceRefresh = false } = {}) {
  const sourceId = repoMeta.id;
  const cached = getAllCatalogCache()[sourceId];
  const cacheFresh = cached && Array.isArray(cached.items) && (Date.now() - cached.updatedAt < CACHE_TTL_MS);
  if (!forceRefresh && cacheFresh) {
    return {
      items: cached.items,
      unsupportedBpmxCount: cached.unsupportedBpmxCount || 0,
      fromCache: true,
      stale: false,
      error: null,
    };
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    if (cached?.items) {
      return {
        items: cached.items,
        unsupportedBpmxCount: cached.unsupportedBpmxCount || 0,
        fromCache: true,
        stale: true,
        error: 'ออฟไลน์ — แสดงรายการจากแคชชั่วคราว',
      };
    }
    return {
      items: [],
      unsupportedBpmxCount: 0,
      fromCache: false,
      stale: false,
      error: 'ขณะนี้ออฟไลน์ ไม่สามารถสแกน GitHub Repo ได้',
    };
  }

  try {
    let branch = repoMeta.branch;
    if (!branch) {
      const metaRes = await fetchWithTimeout(
        `https://api.github.com/repos/${encodeURIComponent(repoMeta.owner)}/${encodeURIComponent(repoMeta.repo)}`,
        { headers: { Accept: 'application/vnd.github+json' } },
        12000
      );
      if (metaRes.status === 403 || metaRes.status === 429) {
        throw new Error('ติดโควตา GitHub API (60 req/hr) กรุณารอสักครู่แล้วลองใหม่');
      }
      if (!metaRes.ok) {
        throw new Error(`ไม่พบ Repo (${metaRes.status})`);
      }
      const metaJson = await metaRes.json();
      branch = metaJson.default_branch || 'main';
      // Persist detected branch
      const saved = getCustomRepos().map((r) => (r.id === sourceId ? { ...r, branch } : r));
      saveCustomRepos(saved);
    }

    const treeRes = await fetchWithTimeout(
      `https://api.github.com/repos/${encodeURIComponent(repoMeta.owner)}/${encodeURIComponent(repoMeta.repo)}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
      { headers: { Accept: 'application/vnd.github+json' } },
      16000
    );
    if (treeRes.status === 403 || treeRes.status === 429) {
      throw new Error('ติดโควตา GitHub REST API (60 req/hr) — ใช้รายชื่อจากแคชหรือลองใหม่ภายหลัง');
    }
    if (!treeRes.ok) {
      throw new Error(`อ่านโครงสร้างไฟล์ Repo ไม่สำเร็จ (HTTP ${treeRes.status})`);
    }

    const treeJson = await treeRes.json();
    const blobs = (treeJson.tree || []).filter((n) => n.type === 'blob');

    const pathSet = new Set(blobs.map((b) => b.path.toLowerCase()));
    const imageMap = new Map();
    for (const b of blobs) {
      if (/\.(png|jpg|jpeg|webp)$/i.test(b.path)) {
        const dir = b.path.includes('/') ? b.path.slice(0, b.path.lastIndexOf('/')) : '';
        if (!imageMap.has(dir)) imageMap.set(dir, b.path);
      }
    }

    const items = [];
    let unsupportedBpmxCount = 0;

    for (const b of blobs) {
      const lower = b.path.toLowerCase();
      if (lower.endsWith('.bpmx')) {
        const siblingPmx = `${lower.slice(0, -5)}.pmx`;
        if (!pathSet.has(siblingPmx)) {
          unsupportedBpmxCount++;
        }
        continue;
      }
      if (!/\.(pmx|glb|gltf)$/i.test(lower)) continue;

      const ext = lower.split('.').pop();
      const dirPath = b.path.includes('/') ? b.path.slice(0, b.path.lastIndexOf('/') + 1) : '';
      const dirClean = dirPath.replace(/\/$/, '');
      const { name, variant } = guessNameFromTreePath(b.path);
      const isWeapon = /武器|weapon/i.test(b.path);
      const thumbPath = imageMap.get(dirClean) || null;

      items.push({
        id: `${sourceId}:${b.path}`,
        calibKey: `online:${sourceId}/${b.path}`,
        sourceId,
        sourceLabel: `${repoMeta.owner}/${repoMeta.repo}`,
        name,
        variant: isWeapon ? `${variant} • พร็อพ/อาวุธ` : variant,
        isSkin: false,
        element: ext.toUpperCase(),
        weaponType: '',
        rarity: 0,
        gender: '',
        format: ext,
        supported: true,
        modelUrl: buildRawGitHubUrl(repoMeta.owner, repoMeta.repo, branch, b.path),
        resourceBaseUrl: buildRawGitHubUrl(repoMeta.owner, repoMeta.repo, branch, dirPath),
        thumbUrl: thumbPath ? buildRawGitHubUrl(repoMeta.owner, repoMeta.repo, branch, thumbPath) : null,
      });
    }

    items.sort((a, b) => a.name.localeCompare(b.name));
    setSourceCatalogCache(sourceId, items, unsupportedBpmxCount);

    return {
      items,
      unsupportedBpmxCount,
      resolvedBranch: branch,
      fromCache: false,
      stale: false,
      error: null,
    };
  } catch (err) {
    if (cached?.items) {
      return {
        items: cached.items,
        unsupportedBpmxCount: cached.unsupportedBpmxCount || 0,
        resolvedBranch: repoMeta.branch || 'main',
        fromCache: true,
        stale: true,
        error: err.message,
      };
    }
    return {
      items: [],
      unsupportedBpmxCount: 0,
      resolvedBranch: repoMeta.branch || 'main',
      fromCache: false,
      stale: false,
      error: err.message || 'สแกน Public GitHub Repo ไม่สำเร็จ',
    };
  }
}

export async function addCustomGitHubRepo(inputStr) {
  const parsed = parseGitHubRepoInput(inputStr);
  if (!parsed) {
    return { ok: false, error: 'รูปแบบไม่ถูกต้อง — ใส่เป็น owner/repo หรือ URL GitHub เช่น Phoshco/ww' };
  }
  const id = `custom:${parsed.owner.toLowerCase()}/${parsed.repo.toLowerCase()}`;
  const repos = getCustomRepos();
  const existing = repos.find((r) => r.id === id);
  const entry = existing || {
    id,
    owner: parsed.owner,
    repo: parsed.repo,
    branch: parsed.branch,
    label: parsed.repo,
  };

  const scan = await fetchCustomRepoCatalog(entry, { forceRefresh: true });
  if (scan.error && scan.items.length === 0) {
    return { ok: false, error: scan.error };
  }

  const savedEntry = {
    ...entry,
    branch: scan.resolvedBranch || entry.branch || 'main',
  };
  const latestList = getCustomRepos().filter((r) => r.id !== id);
  latestList.push(savedEntry);
  saveCustomRepos(latestList);

  return {
    ok: true,
    repo: savedEntry,
    count: scan.items.length,
    unsupportedBpmxCount: scan.unsupportedBpmxCount,
  };
}

export function removeCustomGitHubRepo(sourceId) {
  const next = getCustomRepos().filter((r) => r.id !== sourceId);
  saveCustomRepos(next);
  const all = getAllCatalogCache();
  delete all[sourceId];
  writeJsonStore(CATALOG_CACHE_KEY, all);
}
