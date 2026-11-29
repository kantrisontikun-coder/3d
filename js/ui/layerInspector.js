import { state } from '../state.js';
import { translateLayerName } from '../data/materialNameTranslator.js';
import {
  applyClothesXray,
  recomputeMeshBuckets,
} from '../engine/modelLoader.js';

export function initLayerInspector({ showToast }) {
  const opacitySlider = document.getElementById('clothes-opacity-slider');
  const opacityVal = document.getElementById('clothes-opacity-val');

  if (opacitySlider && opacityVal) {
    opacitySlider.value = String(Math.round(state.clothesOpacity * 100));
    opacityVal.textContent = `${Math.round(state.clothesOpacity * 100)}%`;

    opacitySlider.addEventListener('input', (e) => {
      state.clothesOpacity = parseInt(e.target.value, 10) / 100;
      opacityVal.textContent = `${e.target.value}%`;
      const hasOuterTargets = state.outerMeshes.length > 0 || state.materialSlotList.length > 0;
      if (!state.xrayClothes && hasOuterTargets) {
        state.xrayClothes = true;
      }
      applyClothesXray();
    });
  }

  const glassSlider = document.getElementById('body-glass-slider');
  const glassVal = document.getElementById('body-glass-val');
  if (glassSlider && glassVal) {
    const pct = Math.round((state.bodyGlassOpacity ?? 0.42) * 100);
    glassSlider.value = String(pct);
    glassVal.textContent = `${pct}%`;

    glassSlider.addEventListener('input', (e) => {
      state.bodyGlassOpacity = parseInt(e.target.value, 10) / 100;
      glassVal.textContent = `${e.target.value}%`;
      if (!state.xrayClothes) state.xrayClothes = true;
      if (!state.showInternalOrgans) state.showInternalOrgans = true;
      if (!state.xrayBodyGlass) state.xrayBodyGlass = true;
      applyClothesXray();
    });
  }

  document.getElementById('btn-layer-reset')?.addEventListener('click', () => {
    for (const mesh of state.allMeshes) {
      state.meshOverrides.set(mesh.uuid, 'auto');
    }
    for (const mat of state.materialOverrides.keys()) {
      state.materialOverrides.set(mat, 'auto');
    }
    recomputeMeshBuckets();
    refreshLayerInspector();
    showToast('รีเซ็ตการจัดเลเยอร์เป็นอัตโนมัติแล้ว');
  });
}

function buildRoleSelect(autoRole, currentVal, onChange) {
  const select = document.createElement('select');
  select.className = 'layer-select';
  const autoLabel = autoRole === 'outer' ? 'ชุด' : autoRole === 'inner' ? 'ผิวตัว' : 'ทั่วไป';

  const opts = [
    { v: 'auto', t: `อัตโนมัติ (${autoLabel})` },
    { v: 'outer', t: 'จัดเป็นชุด (โปร่งได้)' },
    { v: 'inner', t: 'จัดเป็นตัว (ผิวหนัง)' },
    { v: 'hidden', t: 'ซ่อนชิ้นนี้' },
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

export function refreshLayerInspector() {
  const container = document.getElementById('layer-mesh-list');
  if (!container) return;
  container.innerHTML = '';

  const glassSlider = document.getElementById('body-glass-slider');
  const glassVal = document.getElementById('body-glass-val');
  if (glassSlider && glassVal) {
    const pct = Math.round((state.bodyGlassOpacity ?? 0.42) * 100);
    glassSlider.value = String(pct);
    glassVal.textContent = `${pct}%`;
  }

  if (state.allMeshes.length === 0) {
    container.innerHTML = '<div class="empty-note">ยังไม่ได้โหลดโมเดล</div>';
    return;
  }

  if (state.hasMultiMaterialSlots && state.materialSlotList.length > 1) {
    const hint = document.createElement('div');
    hint.className = 'layer-multi-hint';
    hint.textContent = `โมเดล PMX แยกเลเยอร์ตามวัสดุ (${state.materialSlotList.length} ชิ้นส่วน)`;
    container.appendChild(hint);

    state.materialSlotList.forEach((slot) => {
      const row = document.createElement('div');
      row.className = 'layer-row';

      const nameWrap = makeLayerNameNode(slot.nameEn || slot.name, slot.rawName || slot.name);
      const select = buildRoleSelect(
        slot.autoRole,
        state.materialOverrides.get(slot.material) || 'auto',
        (val) => {
          state.materialOverrides.set(slot.material, val);
          recomputeMeshBuckets();
        }
      );

      row.append(nameWrap, select);
      container.appendChild(row);
    });
    return;
  }

  state.allMeshes.forEach((mesh, idx) => {
    const row = document.createElement('div');
    row.className = 'layer-row';

    const autoRole = state.meshRoleAuto.get(mesh.uuid) || 'auto';
    const disp = state.meshDisplayNames.get(mesh.uuid) || {
      rawName: mesh.name || `Mesh_${idx + 1}`,
      nameEn: translateLayerName(mesh.name || `Part_${idx + 1}`, '', autoRole),
    };
    const nameWrap = makeLayerNameNode(disp.nameEn, disp.rawName);

    const select = buildRoleSelect(
      autoRole,
      state.meshOverrides.get(mesh.uuid) || 'auto',
      (val) => {
        state.meshOverrides.set(mesh.uuid, val);
        recomputeMeshBuckets();
      }
    );

    row.append(nameWrap, select);
    container.appendChild(row);
  });
}
