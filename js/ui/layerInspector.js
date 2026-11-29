import { state } from '../state.js';
import { translateLayerName } from '../data/materialNameTranslator.js';
import {
  applyClothesXray,
  recomputeMeshBuckets,
  persistCurrentLayerOverrides,
  resetCurrentLayerOverrides,
} from '../engine/modelLoader.js';
import { applyMatteClayMode, syncMatteClayUI } from '../features/matteClayMode.js';

function syncXrayHairSwitchUI() {
  const ind = document.getElementById('xray-hair-indicator');
  if (ind) {
    ind.textContent = state.xrayHair ? 'เปิด' : 'ปิด';
    ind.classList.toggle('is-on', state.xrayHair);
  }
}

export function initLayerInspector({ showToast }) {
  const opacitySlider = document.getElementById('clothes-opacity-slider');
  const opacityVal = document.getElementById('clothes-opacity-val');

  if (opacitySlider && opacityVal) {
    opacitySlider.value = String(Math.round(state.clothesOpacity * 100));
    opacityVal.textContent = `${Math.round(state.clothesOpacity * 100)}%`;

    opacitySlider.addEventListener('input', (e) => {
      state.clothesOpacity = parseInt(e.target.value, 10) / 100;
      opacityVal.textContent = `${e.target.value}%`;
      const hasFadeTargets =
        state.outerMeshes.length > 0 ||
        (state.xrayHair && state.hairMeshes.length > 0) ||
        state.materialSlotList.length > 0;
      if (!state.xrayClothes && hasFadeTargets) {
        state.xrayClothes = true;
      }
      applyClothesXray();
    });
  }

  syncXrayHairSwitchUI();
  document.getElementById('btn-toggle-xray-hair')?.addEventListener('click', () => {
    state.xrayHair = !state.xrayHair;
    syncXrayHairSwitchUI();
    applyClothesXray();
    if (showToast) {
      if (state.xrayHair) {
        showToast(state.xrayClothes
          ? 'เปิด "โปร่งผมด้วย" แล้ว (สำหรับดูโซนท้ายทอย/กระดูกคอ)'
          : 'เปิด "โปร่งผมด้วย" แล้ว (จะมีผลเมื่อเปิดโหมดโปร่งชุด)');
      } else {
        showToast('ปิด "โปร่งผมด้วย" แล้ว (ผมจะคงความทึบ 100% ตลอดเวลา)');
      }
    }
  });

  document.getElementById('btn-layer-reset')?.addEventListener('click', () => {
    for (const mesh of state.allMeshes) {
      state.meshOverrides.set(mesh.uuid, 'auto');
    }
    for (const mat of state.materialOverrides.keys()) {
      state.materialOverrides.set(mat, 'auto');
    }
    recomputeMeshBuckets();
    if (state.matteClayMode) applyMatteClayMode();
    refreshLayerInspector();
    resetCurrentLayerOverrides();
    showToast('รีเซ็ตการจัดเลเยอร์เป็นค่าอัตโนมัติแล้ว');
  });
}

function buildRoleSelect(autoRole, currentVal, onChange) {
  const select = document.createElement('select');
  select.className = 'layer-select';
  const autoLabel =
    autoRole === 'outer'
      ? 'ชุด'
      : autoRole === 'hair'
        ? 'ผม'
        : autoRole === 'inner'
          ? 'ผิวตัว'
          : 'ทั่วไป';

  const opts = [
    { v: 'auto', t: `อัตโนมัติ (${autoLabel})` },
    { v: 'outer', t: 'จัดเป็นชุด (โปร่งได้)' },
    { v: 'hair', t: 'จัดเป็นผม (Hair)' },
    { v: 'inner', t: 'จัดเป็นตัว (ผิวหนัง)' },
    { v: 'hidden', t: 'ซ่อนถาวร (Hide)' },
  ];
  opts.forEach((o) => {
    const optEl = document.createElement('option');
    optEl.value = o.v;
    optEl.textContent = o.t;
    select.appendChild(optEl);
  });

  select.value = currentVal || 'auto';
  select.addEventListener('change', () => onChange(select.value));
  return select;
}

function makeLayerNameNode(nameEn, rawName) {
  const wrap = document.createElement('div');
  wrap.className = 'layer-name-wrap';

  const primary = document.createElement('span');
  primary.className = 'layer-name-en';
  primary.textContent = nameEn || rawName || 'Part';
  wrap.appendChild(primary);

  const cleanRaw = (rawName || '').trim();
  const cleanEn = (nameEn || '').trim();
  if (cleanRaw && cleanRaw !== cleanEn) {
    const sub = document.createElement('span');
    sub.className = 'layer-name-raw';
    sub.textContent = cleanRaw;
    wrap.appendChild(sub);
    wrap.title = `${cleanEn} • Original: ${cleanRaw}`;
  } else {
    wrap.title = cleanEn || cleanRaw || 'Part';
  }
  return wrap;
}

function buildHideButton(isHidden, onToggle) {
  const hideBtn = document.createElement('button');
  hideBtn.type = 'button';
  hideBtn.className = 'fixer-chip is-hide';
  hideBtn.textContent = isHidden ? 'ซ่อนอยู่ (Hide)' : 'ซ่อนถาวร';
  hideBtn.title = 'ซ่อนพร็อพหรือชิ้นส่วนนี้ชั่วคราว/ถาวรบนโมเดล .glb';
  hideBtn.classList.toggle('is-active', isHidden);
  hideBtn.addEventListener('click', onToggle);
  return hideBtn;
}

export function refreshLayerInspector() {
  syncXrayHairSwitchUI();
  syncMatteClayUI();
  const container = document.getElementById('layer-mesh-list');
  if (!container) return;
  container.innerHTML = '';

  if (state.allMeshes.length === 0) {
    container.innerHTML = '<div class="empty-note">ยังไม่ได้โหลดโมเดล</div>';
    return;
  }

  if (state.hasMultiMaterialSlots && state.materialSlotList.length > 1) {
    state.materialSlotList.forEach((slot) => {
      const card = document.createElement('div');
      card.className = 'layer-card';

      const currentOv = state.materialOverrides.get(slot.material) || 'auto';
      const isHiddenInit = currentOv === 'hidden';
      card.classList.toggle('is-hidden-layer', isHiddenInit);

      const topRow = document.createElement('div');
      topRow.className = 'layer-row-top';
      const nameWrap = makeLayerNameNode(slot.nameEn || slot.name, slot.rawName || slot.name);
      let hideBtnRef = null;

      const select = buildRoleSelect(slot.autoRole, currentOv, (val) => {
        state.materialOverrides.set(slot.material, val);
        const nowHidden = val === 'hidden';
        card.classList.toggle('is-hidden-layer', nowHidden);
        if (hideBtnRef) {
          hideBtnRef.classList.toggle('is-active', nowHidden);
          hideBtnRef.textContent = nowHidden ? 'ซ่อนอยู่ (Hide)' : 'ซ่อนถาวร';
        }
        recomputeMeshBuckets();
        if (state.matteClayMode) applyMatteClayMode();
        persistCurrentLayerOverrides();
      });

      const hideBtn = buildHideButton(isHiddenInit, () => {
        const cur = state.materialOverrides.get(slot.material) || 'auto';
        const next = cur === 'hidden' ? 'auto' : 'hidden';
        state.materialOverrides.set(slot.material, next);
        select.value = next;
        const nowHidden = next === 'hidden';
        card.classList.toggle('is-hidden-layer', nowHidden);
        hideBtn.classList.toggle('is-active', nowHidden);
        hideBtn.textContent = nowHidden ? 'ซ่อนอยู่ (Hide)' : 'ซ่อนถาวร';
        recomputeMeshBuckets();
        if (state.matteClayMode) applyMatteClayMode();
        persistCurrentLayerOverrides();
      });
      hideBtnRef = hideBtn;

      const actionRow = document.createElement('div');
      actionRow.className = 'layer-fixer-row';
      actionRow.appendChild(hideBtn);

      topRow.append(nameWrap, select);
      card.append(topRow, actionRow);
      container.appendChild(card);
    });
    return;
  }

  state.allMeshes.forEach((mesh, idx) => {
    const card = document.createElement('div');
    card.className = 'layer-card';

    const autoRole = state.meshRoleAuto.get(mesh.uuid) || 'auto';
    const currentOv = state.meshOverrides.get(mesh.uuid) || 'auto';
    const isHiddenInit = currentOv === 'hidden';
    card.classList.toggle('is-hidden-layer', isHiddenInit);

    const disp = state.meshDisplayNames.get(mesh.uuid) || {
      rawName: mesh.name || `Mesh_${idx + 1}`,
      nameEn: translateLayerName(mesh.name || `Part_${idx + 1}`, '', autoRole),
    };

    const topRow = document.createElement('div');
    topRow.className = 'layer-row-top';
    const nameWrap = makeLayerNameNode(disp.nameEn, disp.rawName);
    let hideBtnRef = null;

    const select = buildRoleSelect(autoRole, currentOv, (val) => {
      state.meshOverrides.set(mesh.uuid, val);
      const nowHidden = val === 'hidden';
      card.classList.toggle('is-hidden-layer', nowHidden);
      if (hideBtnRef) {
        hideBtnRef.classList.toggle('is-active', nowHidden);
        hideBtnRef.textContent = nowHidden ? 'ซ่อนอยู่ (Hide)' : 'ซ่อนถาวร';
      }
      recomputeMeshBuckets();
      if (state.matteClayMode) applyMatteClayMode();
      persistCurrentLayerOverrides();
    });

    const hideBtn = buildHideButton(isHiddenInit, () => {
      const cur = state.meshOverrides.get(mesh.uuid) || 'auto';
      const next = cur === 'hidden' ? 'auto' : 'hidden';
      state.meshOverrides.set(mesh.uuid, next);
      select.value = next;
      const nowHidden = next === 'hidden';
      card.classList.toggle('is-hidden-layer', nowHidden);
      hideBtn.classList.toggle('is-active', nowHidden);
      hideBtn.textContent = nowHidden ? 'ซ่อนอยู่ (Hide)' : 'ซ่อนถาวร';
      recomputeMeshBuckets();
      if (state.matteClayMode) applyMatteClayMode();
      persistCurrentLayerOverrides();
    });
    hideBtnRef = hideBtn;

    const actionRow = document.createElement('div');
    actionRow.className = 'layer-fixer-row';
    actionRow.appendChild(hideBtn);

    topRow.append(nameWrap, select);
    card.append(topRow, actionRow);
    container.appendChild(card);
  });
}
