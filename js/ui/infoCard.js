import { ANATOMY_ZONES } from '../data/anatomyZones.js';
import { getOrgansForZone, INTERNAL_ORGANS_DATA } from '../data/internalOrgansData.js';
import { state } from '../state.js';
import { setZoneBookmark } from '../storage/modelStore.js';
import { applyClothesXray } from '../engine/modelLoader.js';
import { highlightOrganById } from '../engine/internalOrgans.js';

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

function renderOrganPills(zoneId, focusOrganId = null) {
  const pillsEl = document.getElementById('card-organs-pills');
  if (!pillsEl) return;
  pillsEl.innerHTML = '';

  const organs = getOrgansForZone(zoneId);
  if (focusOrganId && INTERNAL_ORGANS_DATA[focusOrganId] && !organs.some((o) => o.id === focusOrganId)) {
    organs.unshift(INTERNAL_ORGANS_DATA[focusOrganId]);
  }

  if (organs.length === 0) {
    pillsEl.classList.add('hidden');
    return;
  }
  pillsEl.classList.remove('hidden');

  organs.forEach((org) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'organ-chip';
    const isActive = state.showInternalOrgans &&
      (focusOrganId === org.id || state.activeHighlightedOrganIds.includes(org.id));
    if (isActive) chip.classList.add('is-active');

    const dot = document.createElement('span');
    dot.className = 'organ-chip-dot';
    dot.style.background = `#${org.colorHex.toString(16).padStart(6, '0')}`;

    const label = document.createElement('span');
    label.textContent = `${org.th} (${org.en})`;

    chip.append(dot, label);
    chip.addEventListener('click', () => {
      let changed = false;
      if (!state.showInternalOrgans) {
        state.showInternalOrgans = true;
        state.xraySubbarOpen = true;
        changed = true;
      }
      if (state.xrayMode === 'off') {
        state.xrayMode = 'body';
        changed = true;
      }
      if (changed) applyClothesXray();
      highlightOrganById(org.id);
      pillsEl.querySelectorAll('.organ-chip').forEach((el) => el.classList.remove('is-active'));
      chip.classList.add('is-active');
    });

    pillsEl.appendChild(chip);
  });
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

  renderOrganPills(zoneId, result.organId || null);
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
