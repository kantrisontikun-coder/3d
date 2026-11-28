import { ANATOMY_ZONES, ATLAS_CATEGORIES } from '../data/anatomyZones.js';
import { resolveZone3DPoint } from '../engine/anatomyClassifier.js';
import {
  getActiveModelGroup,
  placeSurfaceMarker,
  smoothCameraTo,
} from '../engine/sceneManager.js';
import { showInfoCard } from './infoCard.js';

let selectedCat = 'all';
let searchQuery = '';

export function initAtlasPanel({ onClosePanels, showToast }) {
  const catWrap = document.getElementById('atlas-cats');
  const searchInput = document.getElementById('atlas-search');

  if (catWrap) {
    catWrap.innerHTML = '';
    ATLAS_CATEGORIES.forEach((c) => {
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

  renderAtlasList({ onClosePanels, showToast });
}

function updateCatButtons() {
  document.querySelectorAll('.atlas-cat-chip').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.cat === selectedCat);
  });
}

export function renderAtlasList({ onClosePanels, showToast }) {
  const listEl = document.getElementById('atlas-list');
  const countEl = document.getElementById('atlas-result-count');
  if (!listEl) return;

  const scoredEntries = [];
  for (const [zoneId, z] of Object.entries(ANATOMY_ZONES)) {
    if (selectedCat !== 'all' && z.cat !== selectedCat) continue;
    if (!searchQuery) {
      scoredEntries.push({ zoneId, z, score: 1 });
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
    if (score > 0) scoredEntries.push({ zoneId, z, score });
  }
  scoredEntries.sort((a, b) => b.score - a.score);

  if (countEl) countEl.textContent = `${scoredEntries.length} โซน`;
  listEl.innerHTML = '';

  if (scoredEntries.length === 0) {
    listEl.innerHTML = '<div class="empty-note">ไม่พบโซนกายวิภาคที่ตรงกับคำค้น</div>';
    return;
  }

  scoredEntries.forEach(({ zoneId, z }) => {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'atlas-item';
    item.innerHTML = `
      <div class="atlas-item-top">
        <span class="atlas-item-th">${z.th}</span>
        <span class="atlas-item-level">${z.level}</span>
      </div>
      <div class="atlas-item-en">${z.en}</div>
    `;
    item.addEventListener('click', () => {
      if (!getActiveModelGroup()) {
        showToast('กรุณาโหลดโมเดลหรือกดใช้หุ่นตัวอย่างก่อน');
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
    listEl.appendChild(item);
  });
}
