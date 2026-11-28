import { ANATOMY_ZONES } from '../data/anatomyZones.js';

export function showInfoCard(zoneId, result, depthBadge) {
  const data = ANATOMY_ZONES[zoneId];
  if (!data) return;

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
