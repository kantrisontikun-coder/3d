const USER_NOTES_KEY = 'AnatomyProbeUserNotes_v1';
const DEBOUNCE_MS = 400;

let notesCache = null;
let saveTimer = null;
let pendingZoneId = null;
let pendingText = null;
let onNotesChangedCb = null;

function loadNotesMap() {
  if (notesCache !== null) return notesCache;
  if (typeof window === 'undefined' || !window.localStorage) {
    notesCache = {};
    return notesCache;
  }
  try {
    const raw = window.localStorage.getItem(USER_NOTES_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    notesCache = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    notesCache = {};
  }
  return notesCache;
}

function persistNotesMap(map) {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(USER_NOTES_KEY, JSON.stringify(map));
  } catch {
    // ignore storage blocked
  }
}

export function reloadZoneNotesFromStorage() {
  notesCache = null;
  return loadNotesMap();
}

export function getZoneNote(zoneId) {
  if (!zoneId) return '';
  const map = loadNotesMap();
  return typeof map[zoneId] === 'string' ? map[zoneId] : '';
}

export function hasZoneNote(zoneId) {
  return getZoneNote(zoneId).trim().length > 0;
}

export function setZoneNoteImmediate(zoneId, text) {
  if (!zoneId) return;
  const map = loadNotesMap();
  const clean = String(text ?? '').slice(0, 4000);
  const hadBefore = Boolean((map[zoneId] || '').trim());
  const hasNow = clean.trim().length > 0;

  if (hasNow) {
    map[zoneId] = clean;
  } else {
    delete map[zoneId];
  }
  persistNotesMap(map);

  if (onNotesChangedCb && (hadBefore !== hasNow || hasNow)) {
    onNotesChangedCb(zoneId, hasNow);
  }
}

export function flushPendingZoneNote() {
  if (saveTimer !== null) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  if (pendingZoneId !== null) {
    const zid = pendingZoneId;
    const txt = pendingText;
    pendingZoneId = null;
    pendingText = null;
    setZoneNoteImmediate(zid, txt);
  }
}

export function setZoneNotesChangedHandler(fn) {
  onNotesChangedCb = fn;
}

/**
 * Syncs the Info Card's personal short-note textarea to the currently displayed zone.
 */
export function syncZoneNoteUI(zoneId) {
  flushPendingZoneNote();
  const textarea = document.getElementById('zone-note-input');
  const statusEl = document.getElementById('zone-note-status');
  if (!textarea) return;

  const val = getZoneNote(zoneId);
  textarea.dataset.zoneId = zoneId || '';
  textarea.value = val;
  if (statusEl) {
    statusEl.textContent = val.trim() ? 'บันทึกแล้ว ✓' : 'บันทึกอัตโนมัติ';
    statusEl.classList.toggle('is-saved', Boolean(val.trim()));
  }
}

let bound = false;

/**
 * Binds auto-saving (400ms debounce + flush on blur) personal notes UI inside #info-card.
 */
export function initZoneNotesUI({ onNotesChanged } = {}) {
  if (onNotesChanged) onNotesChangedCb = onNotesChanged;
  if (bound) return;
  bound = true;

  const textarea = document.getElementById('zone-note-input');
  const statusEl = document.getElementById('zone-note-status');
  if (!textarea) return;

  textarea.addEventListener('input', () => {
    const zoneId = textarea.dataset.zoneId;
    if (!zoneId) return;

    pendingZoneId = zoneId;
    pendingText = textarea.value;
    if (statusEl) {
      statusEl.textContent = 'กำลังบันทึก...';
      statusEl.classList.remove('is-saved');
    }

    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      flushPendingZoneNote();
      if (statusEl && textarea.dataset.zoneId === zoneId) {
        const saved = hasZoneNote(zoneId);
        statusEl.textContent = saved ? 'บันทึกแล้ว ✓' : 'ลบโน้ตแล้ว';
        statusEl.classList.toggle('is-saved', saved);
      }
    }, DEBOUNCE_MS);
  });

  textarea.addEventListener('blur', () => {
    const zoneId = textarea.dataset.zoneId;
    if (!zoneId) return;
    flushPendingZoneNote();
    if (statusEl) {
      const saved = hasZoneNote(zoneId);
      statusEl.textContent = saved ? 'บันทึกแล้ว ✓' : 'บันทึกอัตโนมัติ';
      statusEl.classList.toggle('is-saved', saved);
    }
  });
}
