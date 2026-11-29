import { ANATOMY_ZONES } from '../data/anatomyZones.js';
import { state } from '../state.js';

const USER_NOTES_STORAGE_KEY = 'AnatomyProbeUserNotes_v1';
const SAFARI_REVOKE_DELAY_MS = 30000;

/**
 * Escapes HTML entities and replaces any raw tabs / line breaks so TSV rows
 * never break column alignment when imported into Anki Desktop / AnkiMobile / AnkiDroid.
 */
export function sanitizeAnkiField(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/\t+/g, ' ')
    .replace(/\r\n|\r|\n/g, '<br>')
    .trim();
}

export function sanitizeAnkiTag(tag) {
  return String(tag || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_:-]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function readStoredUserNotes() {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(USER_NOTES_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * Pure TSV generator producing clean UTF-8 (no BOM) 3-column Anki notes:
 * Col 1: Front (Zone name + level + palpation prompt)
 * Col 2: Back (Bones & landmarks + Muscles + Organs/Vessels/Nerves + Pearl + User Short Note)
 * Col 3: Tags (space-separated, always including `surface_anatomy`)
 */
export function buildAnkiTsvContent(
  scope = 'bookmarked',
  {
    zones = ANATOMY_ZONES,
    bookmarks = state.bookmarks,
    studyStats = state.studyStats,
    userNotes = null,
    zoneIds = null,
    customSlug = 'Custom',
  } = {}
) {
  const notesMap = userNotes || readStoredUserNotes();
  const customSet = Array.isArray(zoneIds) ? new Set(zoneIds) : null;

  const entries = Object.entries(zones).filter(([zoneId]) => {
    if (scope === 'custom' && customSet) {
      return customSet.has(zoneId);
    }
    if (scope === 'bookmarked') {
      return bookmarks instanceof Set ? bookmarks.has(zoneId) : Boolean(bookmarks?.[zoneId]);
    }
    if (scope === 'weak') {
      const st = studyStats instanceof Map ? studyStats.get(zoneId) : studyStats?.[zoneId];
      return Boolean(st && Number(st.wrongCount || 0) > 0);
    }
    return true;
  });

  if (entries.length === 0) {
    return { tsv: null, count: 0, filename: null };
  }

  const lines = [
    '#separator:tab',
    '#html:true',
    '#tags column:3',
  ];

  for (const [zoneId, z] of entries) {
    const st = studyStats instanceof Map ? studyStats.get(zoneId) : studyStats?.[zoneId];
    const isFav = bookmarks instanceof Set ? bookmarks.has(zoneId) : Boolean(bookmarks?.[zoneId]);
    const personalNote = typeof notesMap?.[zoneId] === 'string' ? notesMap[zoneId].trim() : '';

    const frontParts = [
      `<div style="font-size:18px;font-weight:700">${sanitizeAnkiField(z.th)}</div>`,
      `<div style="color:#888;margin-top:4px">${sanitizeAnkiField(z.en)}</div>`,
      `<div style="font-size:12px;color:#0ea5e9;margin-top:4px">${sanitizeAnkiField(z.level)}</div>`,
      '<div style="font-size:11px;color:#a1a1aa;margin-top:6px">ระบุจุดคลำอ้างอิง กล้ามเนื้อ และโครงสร้างสำคัญใต้ตำแหน่งนี้</div>',
    ];
    const front = frontParts.join('');

    const backParts = [
      `<b>กระดูกและจุดอ้างอิง:</b> ${sanitizeAnkiField(z.bones || '-')}`,
      `<b>กล้ามเนื้อ:</b> ${sanitizeAnkiField(z.muscles || '-')}`,
      `<b>อวัยวะ หลอดเลือด และเส้นประสาท:</b> ${sanitizeAnkiField(z.organs || '-')}`,
      `<b>Clinical Pearl:</b> ${sanitizeAnkiField(z.pearl || '-')}`,
    ];

    if (personalNote) {
      backParts.push(`<b>ช็อตโน้ตส่วนตัว:</b> ${sanitizeAnkiField(personalNote)}`);
    }
    if (st && Number(st.wrongCount || 0) > 0) {
      const attempts = Number(st.attempts || 0);
      const wrongCount = Number(st.wrongCount || 0);
      backParts.push(`<i>(สถิติควิซ: ผิด ${wrongCount} จาก ${attempts} ครั้ง)</i>`);
    }

    const back = backParts.join('<br><br>');

    const tagSet = new Set(['surface_anatomy']);
    const catTag = sanitizeAnkiTag(`cat_${z.cat || 'general'}`);
    if (catTag) tagSet.add(catTag);
    if (isFav) tagSet.add('favorite');
    if (st && Number(st.wrongCount || 0) > 0) tagSet.add('weak_spot');
    if (personalNote) tagSet.add('has_note');

    const tags = Array.from(tagSet).join(' ');
    lines.push(`${front}\t${back}\t${tags}`);
  }

  // Clean UTF-8 without BOM so Anki headers (#separator:tab) parse cleanly on every OS
  const tsv = `${lines.join('\n')}\n`;
  const scopeSlug =
    scope === 'custom'
      ? String(customSlug || 'Custom').replace(/[^a-z0-9_-]+/gi, '_')
      : scope === 'bookmarked'
        ? 'Favorites'
        : scope === 'weak'
          ? 'WeakSpots'
          : 'All55Zones';
  const filename = `SurfaceAnatomy_Anki_${scopeSlug}.txt`;

  return { tsv, count: entries.length, filename };
}

/**
 * Downloads the generated Anki TSV .txt file with iPad Safari 30s Blob URL revoke delay.
 */
export function exportAnkiDeckFile(scope = 'bookmarked', options = {}) {
  const { tsv, count, filename } = buildAnkiTsvContent(scope, options);
  if (!tsv || count === 0) {
    return { ok: false, count: 0, filename: null };
  }

  const blob = new Blob([tsv], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  // 30s revoke delay ensures iPadOS Safari finishes saving the file reliably
  setTimeout(() => URL.revokeObjectURL(url), SAFARI_REVOKE_DELAY_MS);

  return { ok: true, count, filename };
}
