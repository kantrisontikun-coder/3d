import { ANATOMY_ZONES } from '../data/anatomyZones.js';
import { state } from '../state.js';
import { setZoneBookmark } from '../storage/modelStore.js';
import { captureStudyCardSnapshot } from '../features/studySnapshot.js';
import {
  initZoneNotesUI,
  syncZoneNoteUI,
  flushPendingZoneNote,
} from '../features/zoneNotes.js';
import {
  startPinRelocate,
  resetZonePinOverride,
  syncPinOverrideCardUI,
} from '../features/pinOverrides.js';
import {
  initMedicalTtsUI,
  syncExamPitfallUI,
} from '../features/studyHelpers.js';

let currentCardZoneId = null;
let onBookmarkChangedCb = null;

export function setBookmarkChangedHandler(fn) {
  onBookmarkChangedCb = fn;
}

export function getCurrentCardZoneId() {
  return currentCardZoneId;
}

export function initInfoCard({ showToast, onNotesChanged, onBeforePinRelocate } = {}) {
  initZoneNotesUI({ onNotesChanged });
  initMedicalTtsUI({ showToast });

  document.getElementById('btn-pin-override')?.addEventListener('click', () => {
    if (!currentCardZoneId) return;
    const zData = ANATOMY_ZONES[currentCardZoneId];
    startPinRelocate(currentCardZoneId, zData?.th || currentCardZoneId, {
      kind: 'zone',
      onBeforeStart: () => {
        hideInfoCard();
        if (onBeforePinRelocate) onBeforePinRelocate();
      },
    });
  });

  document.getElementById('btn-pin-override-reset')?.addEventListener('click', async () => {
    if (!currentCardZoneId) return;
    await resetZonePinOverride(currentCardZoneId);
  });

  document.getElementById('btn-bookmark-zone')?.addEventListener('click', async () => {
    if (!currentCardZoneId) return;
    const isNowBookmarked = !state.bookmarks.has(currentCardZoneId);
    if (isNowBookmarked) {
      state.bookmarks.add(currentCardZoneId);
    } else {
      state.bookmarks.delete(currentCardZoneId);
    }
    syncBookmarkButton();
    await setZoneBookmark(currentCardZoneId, isNowBookmarked);
    if (onBookmarkChangedCb) onBookmarkChangedCb(currentCardZoneId, isNowBookmarked);
  });

  const snapToggleBtn = document.getElementById('btn-snapshot-card');
  const snapBar = document.getElementById('snapshot-options-bar');
  snapToggleBtn?.addEventListener('click', () => {
    if (!snapBar) return;
    const willShow = snapBar.classList.contains('hidden');
    snapBar.classList.toggle('hidden', !willShow);
    snapToggleBtn.classList.toggle('is-active', willShow);
  });

  const runSnapshot = async (occlusion) => {
    if (!currentCardZoneId) return;
    const res = await captureStudyCardSnapshot(currentCardZoneId, { occlusion });
    if (!res.ok) {
      if (showToast) showToast(res.error || 'ไม่สามารถแคปการ์ดได้');
      return;
    }
    snapBar?.classList.add('hidden');
    snapToggleBtn?.classList.remove('is-active');
    if (showToast) {
      showToast(
        occlusion
          ? `บันทึกภาพปิดเฉลย (Occlusion) แล้ว -> ${res.filename}`
          : `บันทึกภาพการ์ดทบทวนแล้ว -> ${res.filename}`
      );
    }
  };

  document.getElementById('btn-snap-normal')?.addEventListener('click', () => runSnapshot(false));
  document.getElementById('btn-snap-occlusion')?.addEventListener('click', () => runSnapshot(true));
}

function syncBookmarkButton() {
  const btn = document.getElementById('btn-bookmark-zone');
  if (!btn || !currentCardZoneId) return;
  const active = state.bookmarks.has(currentCardZoneId);
  btn.classList.toggle('is-bookmarked', active);
  btn.textContent = active ? '★' : '☆';
  btn.title = active ? 'นำออกจากที่คั่นไว้' : 'คั่นหน้าโซนนี้ (Bookmark)';
}

export function showInfoCard(zoneId, result, depthBadge) {
  const data = ANATOMY_ZONES[zoneId];
  if (!data) return;
  currentCardZoneId = zoneId;

  document.getElementById('snapshot-options-bar')?.classList.add('hidden');
  document.getElementById('btn-snapshot-card')?.classList.remove('is-active');

  document.getElementById('card-orientation-badge').textContent = `${result.orientText} • ${result.sideLabel}`;
  const levelEl = document.getElementById('card-level-badge');
  if (data.level) {
    levelEl.textContent = data.level;
    levelEl.classList.remove('hidden');
  } else {
    levelEl.classList.add('hidden');
  }
  document.getElementById('card-depth-badge').textContent = depthBadge || 'พื้นผิวตรงจุด';

  document.getElementById('card-title-th').textContent = data.th;
  document.getElementById('card-title-en').textContent = data.en;
  document.getElementById('card-bones').textContent = data.bones;
  document.getElementById('card-muscles').textContent = data.muscles;
  document.getElementById('card-organs').textContent = data.organs;
  document.getElementById('card-pearl').textContent = data.pearl;

  syncBookmarkButton();
  syncZoneNoteUI(zoneId);
  syncPinOverrideCardUI(zoneId);
  syncExamPitfallUI(zoneId);

  const card = document.getElementById('info-card');
  card.classList.remove('card-hidden');
  card.classList.add('card-visible');
}

export function hideInfoCard() {
  flushPendingZoneNote();
  const card = document.getElementById('info-card');
  card.classList.remove('card-visible');
  card.classList.add('card-hidden');
  document.getElementById('snapshot-options-bar')?.classList.add('hidden');
  document.getElementById('btn-snapshot-card')?.classList.remove('is-active');
}
