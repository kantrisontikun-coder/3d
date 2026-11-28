import { state } from '../state.js';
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
      if (!state.xrayClothes && state.outerMeshes.length > 0) {
        state.xrayClothes = true;
      }
      applyClothesXray();
    });
  }

  document.getElementById('btn-layer-reset')?.addEventListener('click', () => {
    for (const mesh of state.allMeshes) {
      state.meshOverrides.set(mesh.uuid, 'auto');
    }
    recomputeMeshBuckets();
    refreshLayerInspector();
    showToast('รีเซ็ตการจัดเลเยอร์เป็นอัตโนมัติแล้ว');
  });
}

export function refreshLayerInspector() {
  const container = document.getElementById('layer-mesh-list');
  if (!container) return;
  container.innerHTML = '';

  if (state.allMeshes.length === 0) {
    container.innerHTML = '<div class="empty-note">ยังไม่ได้โหลดโมเดล</div>';
    return;
  }

  state.allMeshes.forEach((mesh, idx) => {
    const row = document.createElement('div');
    row.className = 'layer-row';

    const name = document.createElement('span');
    name.className = 'layer-name';
    name.textContent = mesh.name || `Mesh_${idx + 1}`;
    name.title = name.textContent;

    const select = document.createElement('select');
    select.className = 'layer-select';
    const autoRole = state.meshRoleAuto.get(mesh.uuid) || 'auto';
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

    select.value = state.meshOverrides.get(mesh.uuid) || 'auto';
    select.addEventListener('change', () => {
      state.meshOverrides.set(mesh.uuid, select.value);
      recomputeMeshBuckets();
    });

    row.append(name, select);
    container.appendChild(row);
  });
}
