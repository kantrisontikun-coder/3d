import { ANATOMY_ZONES } from '../data/anatomyZones.js';
import { state } from '../state.js';
import { setZoneBookmark } from '../storage/modelStore.js';

let currentCardZoneId = null;
let onBookmarkChangedCb = null;

export function setBookmarkChangedHandler(fn) {
  onBookmarkChangedCb = fn;
}

export function initInfoCard() {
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

  const card = document.getElementById('info-card');
  card.classList.remove('card-hidden');
  card.classList.add('card-visible');
}

export function hideInfoCard() {
  const card = document.getElementById('info-card');
  if (!card) return;
  card.classList.remove('card-visible');
  card.classList.add('card-hidden');
}
