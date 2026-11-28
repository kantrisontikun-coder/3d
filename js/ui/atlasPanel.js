import { state } from '../state.js';
import { ANATOMY_ZONES, ATLAS_CATEGORIES } from '../data/anatomyZones.js';
import { resolveZone3DPoint } from '../engine/anatomyClassifier.js';
import {
  getActiveModelGroup,
  placeSurfaceMarker,
  smoothCameraTo,
} from '../engine/sceneManager.js';
import { setZoneBookmark } from '../storage/modelStore.js';
import { downloadAnkiDeck } from '../storage/ankiExport.js';
import { showInfoCard } from './infoCard.js';

let selectedCat = 'all';
let searchQuery = '';

export function initAtlasPanel({ onClosePanels, showToast }) {
  const catWrap = document.getElementById('atlas-cats');
  const searchInput = document.getElementById('atlas-search');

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
    searchQuery = (e.target.value || '').trim().toLowerCase();
    renderAtlasList({ onClosePanels, showToast });
  });

  document.getElementById('btn-anki-export')?.addEventListener('click', () => {
    const scopeEl = document.getElementById('anki-scope-select');
    const scope = scopeEl ? scopeEl.value : 'bookmarked';
    const res = downloadAnkiDeck(scope);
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

  const scoredEntries = [];
  for (const [zoneId, z] of Object.entries(ANATOMY_ZONES)) {
    const st = state.studyStats.get(zoneId);
    const isBookmarked = state.bookmarks.has(zoneId);

    if (selectedCat === 'bookmarked' && !isBookmarked) continue;
    else if (selectedCat === 'weak' && !(st && st.wrongCount > 0)) continue;
    else if (selectedCat !== 'all' && selectedCat !== 'bookmarked' && selectedCat !== 'weak' && z.cat !== selectedCat) continue;

    if (!searchQuery) {
      scoredEntries.push({ zoneId, z, score: 1, wrong: st?.wrongCount || 0 });
      continue;
    }
    const th = z.th.toLowerCase();
    const en = z.en.toLowerCase();
    const lv = z.level.toLowerCase();
    const body = `${z.bones} ${z.muscles} ${z.organs}`.toLowerCase();
    const pr = z.pearl.toLowerCase();
    let score = 0;
    if (th.includes(searchQuery) || en.includes(searchQuery)) score = 4;
    else if (lv.includes(searchQuery)) score = 3;
    else if (body.includes(searchQuery)) score = 2;
    else if (pr.includes(searchQuery)) score = 1;
    if (score > 0) scoredEntries.push({ zoneId, z, score, wrong: st?.wrongCount || 0 });
  }

  if (selectedCat === 'weak') {
    scoredEntries.sort((a, b) => b.wrong - a.wrong || b.score - a.score);
  } else {
    scoredEntries.sort((a, b) => b.score - a.score);
  }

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

  scoredEntries.forEach(({ zoneId, z, wrong }) => {
    const row = document.createElement('div');
    row.className = 'atlas-item-wrap';

    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'atlas-item';
    const weakBadge = wrong > 0 ? `<span class="atlas-weak-badge">ผิด ${wrong}</span>` : '';
    item.innerHTML = `
      <div class="atlas-item-top">
        <span class="atlas-item-th">${z.th}</span>
        <span class="atlas-item-level">${weakBadge}${z.level}</span>
      </div>
      <div class="atlas-item-en">${z.en}</div>
    `;
    item.addEventListener('click', () => {
      if (!getActiveModelGroup()) {
        if (showToast) showToast('กรุณาโหลดโมเดลหรือกดใช้หุ่นตัวอย่างก่อน');
        return;
      }
      const resolved = resolveZone3DPoint(zoneId);
      if (!resolved) return;

      if (onClosePanels) onClosePanels();
      placeSurfaceMarker(resolved.point, resolved.normal);
      smoothCameraTo(resolved.cameraPos, resolved.cameraTarget, 450);
      showInfoCard(zoneId, {
        zone: zoneId,
        orientText: resolved.orientText,
        sideLabel: resolved.sideLabel,
      }, 'จากสารบัญ 55 โซน');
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
