import { ANATOMY_ZONES } from '../data/anatomyZones.js';

const SEARCH_FIELDS = [
  { key: 'th', label: 'ชื่อไทย', weight: 10 },
  { key: 'en', label: 'ชื่ออังกฤษ', weight: 9 },
  { key: 'level', label: 'ระดับไขสันหลัง / Dermatome', weight: 8 },
  { key: 'bones', label: 'กระดูก/จุดคลำ', weight: 6 },
  { key: 'muscles', label: 'กล้ามเนื้อ', weight: 6 },
  { key: 'organs', label: 'อวัยวะ/หลอดเลือด/ประสาท', weight: 6 },
  { key: 'pearl', label: 'Clinical Pearl', weight: 4 },
];

export function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Extracts a compact snippet around the first matched token in a text field
 * and returns HTML with safely escaped `<mark>` highlights.
 */
export function buildHighlightedSnippet(text, tokens, maxLen = 96) {
  const raw = String(text || '').trim();
  if (!raw) return '';

  const lower = raw.toLowerCase();
  let firstIdx = -1;
  for (const tok of tokens) {
    const idx = lower.indexOf(tok);
    if (idx !== -1 && (firstIdx === -1 || idx < firstIdx)) {
      firstIdx = idx;
    }
  }

  let slice = raw;
  let prefix = '';
  let suffix = '';
  if (raw.length > maxLen) {
    const start = firstIdx > 24 ? Math.max(0, firstIdx - 24) : 0;
    const end = Math.min(raw.length, start + maxLen);
    slice = raw.slice(start, end).trim();
    if (start > 0) prefix = '…';
    if (end < raw.length) suffix = '…';
  }

  const safeTokens = tokens
    .filter((t) => t.length > 0)
    .sort((a, b) => b.length - a.length)
    .map(escapeRegExp);

  if (safeTokens.length === 0) {
    return `${prefix}${escapeHtml(slice)}${suffix}`;
  }

  const re = new RegExp(`(${safeTokens.join('|')})`, 'gi');
  const parts = slice.split(re);
  const highlighted = parts
    .map((part, idx) =>
      idx % 2 === 1
        ? `<mark class="atlas-mark">${escapeHtml(part)}</mark>`
        : escapeHtml(part)
    )
    .join('');

  return `${prefix}${highlighted}${suffix}`;
}

/**
 * Pure Global Deep Search across all fields of ANATOMY_ZONES.
 * Returns ranked matches with snippet metadata showing which field matched.
 */
export function deepSearchAnatomyZones(
  query,
  {
    zones = ANATOMY_ZONES,
    category = 'all',
    bookmarks = new Set(),
    studyStats = new Map(),
  } = {}
) {
  const cleanQuery = String(query || '').trim().toLowerCase();
  const tokens = cleanQuery ? cleanQuery.split(/\s+/).filter(Boolean) : [];
  const results = [];

  for (const [zoneId, z] of Object.entries(zones)) {
    const st = studyStats instanceof Map ? studyStats.get(zoneId) : studyStats?.[zoneId];
    const isBookmarked = bookmarks instanceof Set ? bookmarks.has(zoneId) : Boolean(bookmarks?.[zoneId]);
    const wrong = st?.wrongCount || 0;

    if (category === 'bookmarked' && !isBookmarked) continue;
    if (category === 'weak' && !(wrong > 0)) continue;
    if (category !== 'all' && category !== 'bookmarked' && category !== 'weak' && z.cat !== category) continue;

    if (tokens.length === 0) {
      results.push({
        zoneId,
        z,
        score: 1,
        wrong,
        matchField: null,
        matchFieldLabel: null,
        snippetHtml: '',
      });
      continue;
    }

    // Build combined searchable corpus across every field
    const fieldValues = {};
    let combinedLower = '';
    for (const f of SEARCH_FIELDS) {
      const val = String(z[f.key] || '');
      fieldValues[f.key] = val.toLowerCase();
      combinedLower += ` ${fieldValues[f.key]}`;
    }

    // Multi-token AND match across all fields
    const allTokensFound = tokens.every((tok) => combinedLower.includes(tok));
    if (!allTokensFound) continue;

    let totalScore = 0;
    let bestSnippetField = null;
    let bestSnippetRank = -1;

    for (const f of SEARCH_FIELDS) {
      const fv = fieldValues[f.key];
      if (!fv) continue;

      let fieldHits = 0;
      for (const tok of tokens) {
        if (fv.includes(tok)) fieldHits++;
      }
      if (fieldHits === 0) continue;

      const exactPhraseBonus = fv.includes(cleanQuery) ? f.weight * 0.6 : 0;
      totalScore += f.weight * fieldHits + exactPhraseBonus;

      // Prefer showing a snippet from deep fields (level/bones/muscles/organs/pearl)
      // when they match, or fall back to title match if only title matched
      const isDeepField = f.key !== 'th' && f.key !== 'en';
      const rank = fieldHits * 100 + (isDeepField ? 50 : 0) + f.weight;
      if (rank > bestSnippetRank) {
        bestSnippetRank = rank;
        bestSnippetField = f;
      }
    }

    const showSnippet = bestSnippetField && bestSnippetField.key !== 'th' && bestSnippetField.key !== 'en';
    const snippetHtml = showSnippet
      ? buildHighlightedSnippet(z[bestSnippetField.key], tokens)
      : '';

    results.push({
      zoneId,
      z,
      score: totalScore,
      wrong,
      matchField: bestSnippetField?.key || null,
      matchFieldLabel: showSnippet ? bestSnippetField.label : null,
      snippetHtml,
      tokens,
    });
  }

  if (category === 'weak') {
    results.sort((a, b) => b.wrong - a.wrong || b.score - a.score);
  } else {
    results.sort((a, b) => b.score - a.score);
  }

  return results;
}

function normalizeVec3(v) {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

/**
 * Computes a well-framed camera position & target for a resolved 3D anatomy point,
 * oriented to the correct anatomical side (front/back/left/right/top) and comfortable zoom distance.
 */
export function computeAutoFocusCameraPose(
  resolved,
  zoneData,
  { viewportWidth = 1024, viewportHeight = 768 } = {}
) {
  if (!resolved || !resolved.point) return null;

  const pt = resolved.point;
  const view = zoneData?.view || 'front';
  const cat = zoneData?.cat || 'thorax';

  // Base zoom distance tuned by anatomical region
  let baseDist = 1.22;
  if (cat === 'head') baseDist = 0.84;
  else if (cat === 'neck') baseDist = 0.92;
  else if (cat === 'thorax') baseDist = 1.12;
  else if (cat === 'abdomen') baseDist = 1.18;
  else if (cat === 'back') baseDist = 1.26;
  else if (cat === 'upper_limb') baseDist = 1.22;
  else if (cat === 'lower_limb') baseDist = 1.32;

  // Slightly increase distance on very narrow portrait screens so lateral zones stay comfortably inside frame
  const aspect = viewportWidth / Math.max(1, viewportHeight);
  if (aspect < 0.65) {
    baseDist *= 1.12;
  }

  // Compute viewing direction facing the proper anatomical side with gentle lateral angle
  const xBias = Math.max(-0.26, Math.min(0.26, pt.x * 0.9));
  let dir;
  if (view === 'back') {
    dir = normalizeVec3({ x: xBias, y: 0.08, z: -1 });
  } else if (view === 'left') {
    dir = normalizeVec3({ x: 0.94, y: 0.08, z: 0.32 });
  } else if (view === 'right') {
    dir = normalizeVec3({ x: -0.94, y: 0.08, z: 0.32 });
  } else if (view === 'top') {
    dir = normalizeVec3({ x: 0, y: 0.78, z: 0.62 });
  } else {
    dir = normalizeVec3({ x: xBias, y: 0.08, z: 1 });
  }

  const camX = pt.x + dir.x * baseDist;
  const camY = Math.max(0.24, pt.y + dir.y * baseDist);
  const camZ = pt.z + dir.z * baseDist;

  return {
    cameraPos: { x: camX, y: camY, z: camZ },
    cameraTarget: { x: pt.x, y: pt.y, z: pt.z },
    durationMs: 520,
  };
}

/**
 * Executes TOC Auto-Focus Camera flight:
 * resolves 3D coordinates from current Calibration Anchors, places pin,
 * flies camera smoothly (cancels instantly if user touches OrbitControls),
 * and opens the zone's anatomy info card simultaneously.
 */
export function navigateToAnatomyZone(
  zoneId,
  {
    getActiveModelGroup,
    resolveZone3DPoint,
    placeSurfaceMarker,
    smoothCameraTo,
    showInfoCard,
    onClosePanels,
    showToast,
  }
) {
  if (!getActiveModelGroup || !getActiveModelGroup()) {
    if (showToast) showToast('กรุณาโหลดโมเดลหรือกดใช้หุ่นตัวอย่างก่อน');
    return false;
  }

  const zoneData = ANATOMY_ZONES[zoneId];
  const resolved = resolveZone3DPoint(zoneId);
  if (!resolved || !zoneData) return false;

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
  const vh = typeof window !== 'undefined' ? (window.visualViewport?.height || window.innerHeight) : 768;

  // On spacious iPad Pro landscape / Desktop (>= 1100px), keep TOC left side-panel open
  // while Info Card opens on the right; on narrower screens, close TOC so viewport is clear.
  const keepTocOpen = vw >= 1100;
  if (!keepTocOpen && onClosePanels) {
    onClosePanels();
  }

  const pose = computeAutoFocusCameraPose(resolved, zoneData, {
    viewportWidth: vw,
    viewportHeight: vh,
  });

  placeSurfaceMarker(resolved.point, resolved.normal);

  if (pose && resolved.cameraPos && typeof resolved.cameraPos.set === 'function') {
    const posVec = resolved.cameraPos.clone().set(pose.cameraPos.x, pose.cameraPos.y, pose.cameraPos.z);
    const tgtVec = resolved.cameraTarget.clone().set(pose.cameraTarget.x, pose.cameraTarget.y, pose.cameraTarget.z);
    smoothCameraTo(posVec, tgtVec, pose.durationMs);
  } else {
    smoothCameraTo(resolved.cameraPos, resolved.cameraTarget, 500);
  }

  if (typeof document !== 'undefined') {
    document.getElementById('overlay-info-card')?.classList.add('hidden');
  }

  showInfoCard(
    zoneId,
    {
      zone: zoneId,
      orientText: resolved.orientText,
      sideLabel: resolved.sideLabel,
    },
    'จากสารบัญ 55 โซน'
  );
  return true;
}

/**
 * Binds quick-clear button & Escape shortcut for the TOC search input.
 */
export function bindTocSearchClear(searchInput, clearBtn, onCleared) {
  if (!searchInput || !clearBtn) return;

  const syncClearVisibility = () => {
    const hasText = Boolean((searchInput.value || '').trim());
    clearBtn.classList.toggle('hidden', !hasText);
  };

  searchInput.addEventListener('input', syncClearVisibility);

  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && searchInput.value) {
      e.preventDefault();
      searchInput.value = '';
      syncClearVisibility();
      if (onCleared) onCleared();
    }
  });

  clearBtn.addEventListener('click', () => {
    searchInput.value = '';
    syncClearVisibility();
    if (onCleared) onCleared();
    searchInput.focus();
  });

  syncClearVisibility();
}
