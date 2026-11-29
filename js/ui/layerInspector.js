import { state } from '../state.js';
import { translateLayerName } from '../data/materialNameTranslator.js';
import {
  applyClothesXray,
  recomputeMeshBuckets,
} from '../engine/modelLoader.js';

const ALPHA_CYCLE = ['default', 'cutout', 'opaque'];
const ALPHA_LABELS = {
  default: 'Alpha: เดิม',
  cutout: 'Alpha: ตัดขอบคม',
  opaque: 'Alpha: ทึบสนิท',
};

function getMaterialFixer(mat) {
  let fx = state.materialFixers.get(mat);
  if (!fx) {
    fx = { alphaMode: 'default', cleanHaze: false };
    state.materialFixers.set(mat, fx);
  }
  return fx;
}

export function syncUnlitExportUI() {
  const pill = document.getElementById('unlit-export-indicator');
  if (pill) {
    const on = Boolean(state.exportUnlit);
    pill.textContent = on ? 'เปิด' : 'ปิด';
    pill.classList.toggle('is-on', on);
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
      const hasOuterTargets = state.outerMeshes.length > 0 || state.materialSlotList.length > 0;
      if (state.xrayMode === 'off' && hasOuterTargets) {
        state.xrayMode = 'clothes';
        state.xraySubbarOpen = true;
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
      if (state.xrayMode !== 'body') {
        state.xrayMode = 'body';
        state.xraySubbarOpen = true;
      }
      applyClothesXray();
    });
  }

  document.getElementById('btn-toggle-unlit-export')?.addEventListener('click', () => {
    state.exportUnlit = !state.exportUnlit;
    syncUnlitExportUI();
    showToast(state.exportUnlit
      ? 'เปิด Unlit Export: ส่งออก .glb สีสดคมชัดแบบอนิเมะ (KHR_materials_unlit)'
      : 'ปิด Unlit Export: ส่งออก .glb เป็นวัสดุ PBR มาตรฐาน');
  });

  document.getElementById('btn-layer-reset')?.addEventListener('click', () => {
    for (const mesh of state.allMeshes) {
      state.meshOverrides.set(mesh.uuid, 'auto');
    }
    for (const mat of state.materialOverrides.keys()) {
      state.materialOverrides.set(mat, 'auto');
    }
    state.materialFixers.clear();
    recomputeMeshBuckets();
    refreshLayerInspector();
    showToast('รีเซ็ตเลเยอร์และการแก้บั๊กวัสดุทั้งหมดเป็นค่าอัตโนมัติแล้ว');
  });

  syncUnlitExportUI();
}

function buildRoleSelect(autoRole, currentVal, onChange) {
  const select = document.createElement('select');
  select.className = 'layer-select';
  const autoLabel = autoRole === 'outer' ? 'ชุด' : autoRole === 'inner' ? 'ผิวตัว' : 'ทั่วไป';

  const opts = [
    { v: 'auto', t: `อัตโนมัติ (${autoLabel})` },
    { v: 'outer', t: 'จัดเป็นชุด (โปร่งได้)' },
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

/**
 * Builds the compact per-material Pre-Export Fixer toolbar:
 * (a) ซ่อนถาวร (Hide), (b) โหมด Alpha (เดิม / ตัดขอบคม / ทึบสนิท), (c) ล้างเอฟเฟกต์ขุ่น
 */
function buildFixerRow({
  material,
  isHidden,
  onToggleHide,
  onFixerChanged,
}) {
  const fixerBar = document.createElement('div');
  fixerBar.className = 'layer-fixer-row';

  const fx = material ? (state.materialFixers.get(material) || { alphaMode: 'default', cleanHaze: false }) : { alphaMode: 'default', cleanHaze: false };

  // (a) Hide Toggle
  const hideBtn = document.createElement('button');
  hideBtn.type = 'button';
  hideBtn.className = 'fixer-chip is-hide';
  hideBtn.textContent = isHidden ? 'ซ่อนอยู่ (Hide)' : 'ซ่อนถาวร';
  hideBtn.title = 'ซ่อนชิ้นส่วนนี้และตัดออกจากไฟล์ .glb ตอนส่งออก';
  hideBtn.classList.toggle('is-active', isHidden);
  hideBtn.addEventListener('click', () => {
    onToggleHide();
  });

  // (b) Alpha Mode 3-state cycle: default -> cutout (alphaTest 0.5) -> opaque (alphaTest 0)
  const alphaBtn = document.createElement('button');
  alphaBtn.type = 'button';
  alphaBtn.className = 'fixer-chip is-alpha';
  const updateAlphaBtn = (mode) => {
    alphaBtn.textContent = ALPHA_LABELS[mode] || ALPHA_LABELS.default;
    alphaBtn.classList.toggle('is-active', mode !== 'default');
  };
  updateAlphaBtn(fx.alphaMode || 'default');
  alphaBtn.title = 'สลับโหมด Alpha: ค่าเดิม / ตัดขอบคม (Cutout 0.5) / ทึบสนิท (Opaque)';
  alphaBtn.addEventListener('click', () => {
    if (!material) return;
    const cur = getMaterialFixer(material);
    const nextIdx = (ALPHA_CYCLE.indexOf(cur.alphaMode || 'default') + 1) % ALPHA_CYCLE.length;
    cur.alphaMode = ALPHA_CYCLE[nextIdx];
    updateAlphaBtn(cur.alphaMode);
    onFixerChanged();
  });

  // (c) Clean Haze (strip matcap / sphere / envMap / emissive)
  const cleanBtn = document.createElement('button');
  cleanBtn.type = 'button';
  cleanBtn.className = 'fixer-chip is-clean';
  const updateCleanBtn = (active) => {
    cleanBtn.textContent = active ? 'ล้างขุ่น ✓' : 'ล้างขุ่น';
    cleanBtn.classList.toggle('is-active', Boolean(active));
  };
  updateCleanBtn(fx.cleanHaze);
  cleanBtn.title = 'ลบ sphere/matcap/emissive ที่ทำให้พื้นผิวดูเทาหม่นหรือสีเพี้ยน';
  cleanBtn.addEventListener('click', () => {
    if (!material) return;
    const cur = getMaterialFixer(material);
    cur.cleanHaze = !cur.cleanHaze;
    updateCleanBtn(cur.cleanHaze);
    onFixerChanged();
  });

  fixerBar.append(hideBtn, alphaBtn, cleanBtn);
  return { fixerBar, hideBtn };
}

export function refreshLayerInspector() {
  syncUnlitExportUI();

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
    hint.textContent = `Pre-Export Fixer • แยกตามวัสดุ PMX (${state.materialSlotList.length} ชิ้นส่วน)`;
    container.appendChild(hint);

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
      });

      const { fixerBar, hideBtn } = buildFixerRow({
        material: slot.material,
        isHidden: isHiddenInit,
        onToggleHide: () => {
          const cur = state.materialOverrides.get(slot.material) || 'auto';
          const next = cur === 'hidden' ? 'auto' : 'hidden';
          state.materialOverrides.set(slot.material, next);
          select.value = next;
          const nowHidden = next === 'hidden';
          card.classList.toggle('is-hidden-layer', nowHidden);
          hideBtn.classList.toggle('is-active', nowHidden);
          hideBtn.textContent = nowHidden ? 'ซ่อนอยู่ (Hide)' : 'ซ่อนถาวร';
          recomputeMeshBuckets();
        },
        onFixerChanged: () => {
          applyClothesXray();
        },
      });
      hideBtnRef = hideBtn;

      topRow.append(nameWrap, select);
      card.append(topRow, fixerBar);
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
    const mat0 = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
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
    });

    const { fixerBar, hideBtn } = buildFixerRow({
      material: mat0,
      isHidden: isHiddenInit,
      onToggleHide: () => {
        const cur = state.meshOverrides.get(mesh.uuid) || 'auto';
        const next = cur === 'hidden' ? 'auto' : 'hidden';
        state.meshOverrides.set(mesh.uuid, next);
        select.value = next;
        const nowHidden = next === 'hidden';
        card.classList.toggle('is-hidden-layer', nowHidden);
        hideBtn.classList.toggle('is-active', nowHidden);
        hideBtn.textContent = nowHidden ? 'ซ่อนอยู่ (Hide)' : 'ซ่อนถาวร';
        recomputeMeshBuckets();
      },
      onFixerChanged: () => {
        applyClothesXray();
      },
    });
    hideBtnRef = hideBtn;

    topRow.append(nameWrap, select);
    card.append(topRow, fixerBar);
    container.appendChild(card);
  });
}
