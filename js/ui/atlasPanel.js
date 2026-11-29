import { state } from '../state.js';
import { ATLAS_CATEGORIES } from '../data/anatomyZones.js';
import { resolveZone3DPoint } from '../engine/anatomyClassifier.js';
import { resolveSmartZone3DPoint } from '../features/precisionAnchors.js';
import {
  getActiveModelGroup,
  placeSurfaceMarker,
  smoothCameraTo,
} from '../engine/sceneManager.js';
import { setZoneBookmark } from '../storage/modelStore.js';
import { exportAnkiDeckFile } from '../features/ankiExport.js';
import { showInfoCard } from './infoCard.js';
import {
  deepSearchAnatomyZones,
  buildHighlightedSnippet,
  escapeHtml,
  navigateToAnatomyZone,
  bindTocSearchClear,
} from '../features/tocNavigator.js';
import { hasZoneNote } from '../features/zoneNotes.js';

let selectedCat = 'all';
let searchQuery = '';

export function initAtlasPanel({ onClosePanels, showToast }) {
  const catWrap = document.getElementById('atlas-cats');
  const searchInput = document.getElementById('atlas-search');
  const clearBtn = document.getElementById('btn-atlas-search-clear');

  const extraFilters = [
    { id: 'bookmarked', label: '★ ที่คั่นไว้' },
    { id: 'weak', label: '! ผิดบ่อย' },
  ];

  if (catWrap) {
    catWrap.innerHTML = '';
    [...ATLAS_CATEGORIES, ...extraFilters].forEach((c) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.cat = c.id;
      btn.className = 'atlas-cat-chip';
      btn.textContent = c.label;
      btn.addEventListener('click', () => {
        selectedCat = c.id;
        updateCatButtons();
        renderAtlasList({ onClosePanels, showToast });
      });
      catWrap.appendChild(btn);
    });
    updateCatButtons();
  }

  searchInput?.addEventListener('input', (e) => {
    searchQuery = (e.target.value || '').trim();
    renderAtlasList({ onClosePanels, showToast });
  });

  bindTocSearchClear(searchInput, clearBtn, () => {
    searchQuery = '';
    renderAtlasList({ onClosePanels, showToast });
  });

  document.getElementById('btn-anki-export')?.addEventListener('click', () => {
    const scopeEl = document.getElementById('anki-scope-select');
    const scope = scopeEl ? scopeEl.value : 'bookmarked';
    const res = exportAnkiDeckFile(scope);
    if (!res.ok) {
      if (scope === 'bookmarked') showToast('ยังไม่มีโซนที่กดคั่นหน้า ★ ไว้');
      else if (scope === 'weak') showToast('ยังไม่มีประวัติจุดที่ตอบผิด');
      else showToast('ไม่พบข้อมูลสำหรับส่งออก');
      return;
    }
    showToast(`ส่งออก Anki (${res.count} การ์ด) -> ${res.filename}`);
  });

  renderAtlasList({ onClosePanels, showToast });
}

function updateCatButtons() {
  document.querySelectorAll('.atlas-cat-chip').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.cat === selectedCat);
  });
}

export function renderAtlasList({ onClosePanels, showToast } = {}) {
  const listEl = document.getElementById('atlas-list');
  const countEl = document.getElementById('atlas-result-count');
  if (!listEl) return;

  const scoredEntries = deepSearchAnatomyZones(searchQuery, {
    category: selectedCat,
    bookmarks: state.bookmarks,
    studyStats: state.studyStats,
  });

  if (countEl) countEl.textContent = `${scoredEntries.length} โซน`;
  listEl.innerHTML = '';

  if (scoredEntries.length === 0) {
    const msg = selectedCat === 'bookmarked'
      ? 'ยังไม่มีโซนที่คั่นหน้า ★ (กดดาวบนการ์ดข้อมูลหรือในรายการนี้เพื่อคั่นหน้า)'
      : selectedCat === 'weak'
        ? 'ยังไม่มีประวัติจุดที่ตอบผิดในโหมดควิซ'
        : 'ไม่พบโซนกายวิภาคที่ตรงกับคำค้น';
    listEl.innerHTML = `<div class="empty-note">${msg}</div>`;
    return;
  }

  scoredEntries.forEach(({ zoneId, z, wrong, matchFieldLabel, snippetHtml, tokens }) => {
    const row = document.createElement('div');
    row.className = 'atlas-item-wrap';

    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'atlas-item';
    const weakBadge = wrong > 0 ? `<span class="atlas-weak-badge">ผิด ${wrong}</span>` : '';
    const noteBadge = hasZoneNote(zoneId)
      ? '<span class="atlas-note-badge" title="มีช็อตโน้ตส่วนตัว">✎ โน้ต</span>'
      : '';
    const thHtml = tokens?.length ? buildHighlightedSnippet(z.th, tokens, 140) : escapeHtml(z.th);
    const enHtml = tokens?.length ? buildHighlightedSnippet(z.en, tokens, 140) : escapeHtml(z.en);
    const snippetBlock = matchFieldLabel && snippetHtml
      ? `<div class="atlas-item-snippet"><span class="atlas-snippet-field">${escapeHtml(matchFieldLabel)}</span>${snippetHtml}</div>`
      : '';

    item.innerHTML = `
      <div class="atlas-item-top">
        <span class="atlas-item-th">${thHtml}</span>
        <span class="atlas-item-level">${noteBadge}${weakBadge}${escapeHtml(z.level)}</span>
      </div>
      <div class="atlas-item-en">${enHtml}</div>
      ${snippetBlock}
    `;
    item.addEventListener('click', () => {
      navigateToAnatomyZone(zoneId, {
        getActiveModelGroup,
        resolveZone3DPoint: (id) => resolveSmartZone3DPoint(id) || resolveZone3DPoint(id),
        placeSurfaceMarker,
        smoothCameraTo,
        showInfoCard,
        onClosePanels,
        showToast,
      });
    });

    const starBtn = document.createElement('button');
    starBtn.type = 'button';
    const isStarred = state.bookmarks.has(zoneId);
    starBtn.className = `atlas-star-btn${isStarred ? ' is-bookmarked' : ''}`;
    starBtn.textContent = isStarred ? '★' : '☆';
    starBtn.title = isStarred ? 'นำออกจากที่คั่นไว้' : 'คั่นหน้า';
    starBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const next = !state.bookmarks.has(zoneId);
      if (next) state.bookmarks.add(zoneId);
      else state.bookmarks.delete(zoneId);
      await setZoneBookmark(zoneId, next);
      renderAtlasList({ onClosePanels, showToast });
    });

    row.append(item, starBtn);
    listEl.appendChild(row);
  });
}
