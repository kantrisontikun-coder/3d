import { state } from '../state.js';

let runtime = {
  THREE: null,
  scene: null,
  camera: null,
  clearGroupDeep: null,
  getActiveModelGroup: null,
  requestRender: null,
};

let planesGroup = null;
let planesState = {
  sagittal: false,
  coronal: false,
  transverse: false,
  transverseT: 0.52, // 0 = pelvis/pubis -> 1 = neck base/clavicle
  showGizmo: true,
};

let lastGizmoQuatSig = '';
let gizmoDomReady = false;

export function configureAnatomicalPlanesRuntime(deps = {}) {
  runtime = { ...runtime, ...deps };
}

export function getAnatomicalPlanesState() {
  return { ...planesState };
}

export function hasAnyAnatomicalPlaneActive() {
  return Boolean(planesState.sagittal || planesState.coronal || planesState.transverse);
}

/**
 * Pure helper mapping normalized transverse plane slider `t` (0=pelvis..1=neck)
 * into calibrated world Y and a human-readable anatomical level label.
 */
export function computeTransversePlaneInfo(t, anchors = state.anchors) {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(t) ? t : 0.52));
  const yLow = Number.isFinite(anchors?.yPubis) ? anchors.yPubis : 0.90;
  const yHigh = Number.isFinite(anchors?.yNeckBase) ? anchors.yNeckBase : 1.43;
  const y = yLow + (yHigh - yLow) * clamped;

  let label = 'ระดับสะดือ (Transumbilical • T10)';
  if (clamped >= 0.88) label = 'ระดับฐานคอ / ไหปลาร้า (C7–T1)';
  else if (clamped >= 0.72) label = 'ระดับมุมกระดูกสันอก (Sternal Angle • T4)';
  else if (clamped >= 0.57) label = 'ระดับลิ้นปี่ (Xiphoid • T6–T7)';
  else if (clamped >= 0.43) label = 'ระดับชายโครงล่าง (Subcostal • L2–L3)';
  else if (clamped >= 0.27) label = 'ระดับสะดือ (Umbilicus • T10 / L3–L4)';
  else if (clamped >= 0.13) label = 'ระดับสันสะโพก (Intertubercular • L5)';
  else label = 'ระดับเชิงกราน / หัวหน่าว (Pubic Symphysis)';

  return { t: clamped, y, label };
}

/**
 * Pure quaternion projection helper for the 6 anatomical directions (Sup/Inf/Ant/Post/Med/Lat)
 * rotated into camera view space using `inv(camera.quaternion)` so it is 100% Node-testable.
 */
export function projectGizmoAxesFromQuaternion(q) {
  // Inverse of unit quaternion (x, y, z, w) is (-x, -y, -z, w)
  const ix = -(q?.x || 0);
  const iy = -(q?.y || 0);
  const iz = -(q?.z || 0);
  const iw = Number.isFinite(q?.w) ? q.w : 1;

  const rotateVec = (vx, vy, vz) => {
    // v' = q_inv * v * q
    const tx = 2 * (iy * vz - iz * vy);
    const ty = 2 * (iz * vx - ix * vz);
    const tz = 2 * (ix * vy - iy * vx);
    return {
      x: vx + iw * tx + (iy * tz - iz * ty),
      y: vy + iw * ty + (iz * tx - ix * tz),
      z: vz + iw * tz + (ix * ty - iy * tx),
    };
  };

  // World axes: +Y = Sup, -Y = Inf, +Z = Ant, -Z = Post, +X = Lat (Left side), -X = Med/R
  const defs = [
    { id: 'sup', label: 'Sup', color: '#38bdf8', vec: [0, 1, 0], primary: true },
    { id: 'inf', label: 'Inf', color: '#64748b', vec: [0, -1, 0], primary: false },
    { id: 'ant', label: 'Ant', color: '#fb7185', vec: [0, 0, 1], primary: true },
    { id: 'post', label: 'Post', color: '#a78bfa', vec: [0, 0, -1], primary: false },
    { id: 'lat', label: 'Lat', color: '#34d399', vec: [1, 0, 0], primary: true },
    { id: 'med', label: 'Med', color: '#fbbf24', vec: [-1, 0, 0], primary: false },
  ];

  const projected = defs.map((d) => {
    const r = rotateVec(d.vec[0], d.vec[1], d.vec[2]);
    return {
      ...d,
      sx: r.x,
      sy: -r.y, // screen Y grows downward
      depth: r.z,
    };
  });

  // Sort back-to-front so front labels render on top cleanly
  projected.sort((a, b) => a.depth - b.depth);
  return projected;
}

function ensurePlanesGroup() {
  const { THREE, scene } = runtime;
  if (!THREE || !scene) return null;
  if (!planesGroup) {
    planesGroup = new THREE.Group();
    planesGroup.name = 'AnatomicalPlanesGroup';
    scene.add(planesGroup);
  }
  return planesGroup;
}

/**
 * Cleanly disposes all 3D anatomical plane geometries and materials (zero memory leaks).
 */
export function clearAnatomicalPlanes() {
  if (planesGroup && runtime.clearGroupDeep) {
    runtime.clearGroupDeep(planesGroup);
    planesGroup.visible = false;
  }
}

function addFramedPlane(group, width, height, colorHex, position, rotation) {
  const { THREE } = runtime;
  const sub = new THREE.Group();
  sub.position.set(position.x, position.y, position.z);
  if (rotation) {
    sub.rotation.set(rotation.x || 0, rotation.y || 0, rotation.z || 0);
  }

  const planeGeo = new THREE.PlaneGeometry(width, height);
  const planeMat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.14,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(planeGeo, planeMat);
  mesh.renderOrder = 600;

  const edgesGeo = new THREE.EdgesGeometry(planeGeo);
  const edgesMat = new THREE.LineBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
  });
  const frame = new THREE.LineSegments(edgesGeo, edgesMat);
  frame.renderOrder = 601;

  // Subtle central crosshairs inside the plane for clear anatomical orientation
  const crossPts = [
    new THREE.Vector3(-width * 0.5, 0, 0),
    new THREE.Vector3(width * 0.5, 0, 0),
    new THREE.Vector3(0, -height * 0.5, 0),
    new THREE.Vector3(0, height * 0.5, 0),
  ];
  const crossGeo = new THREE.BufferGeometry().setFromPoints(crossPts);
  const crossMat = new THREE.LineBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
  });
  const cross = new THREE.LineSegments(crossGeo, crossMat);
  cross.renderOrder = 601;

  sub.add(mesh, frame, cross);
  group.add(sub);
}

/**
 * Rebuilds enabled anatomical planes (Sagittal / Coronal / Transverse) centered on model calibration anchors.
 */
export function rebuildAnatomicalPlanes() {
  clearAnatomicalPlanes();
  if (!hasAnyAnatomicalPlaneActive()) {
    runtime.requestRender?.('planes-clear');
    return;
  }
  if (!runtime.THREE || !runtime.getActiveModelGroup?.()) return;

  const group = ensurePlanesGroup();
  if (!group) return;
  group.visible = true;

  const a = state.anchors || {};
  const b = state.modelBounds || {};
  const cx = Number.isFinite(b.centerX) ? b.centerX : 0;
  const cz = Number.isFinite(a.zTorsoMid) ? a.zTorsoMid : (b.centerZ || 0);
  const yMin = Number.isFinite(b.minY) ? b.minY : 0;
  const yMax = Number.isFinite(b.maxY) ? b.maxY : 1.75;
  const fullH = Math.max(1.2, yMax - yMin + 0.08);
  const midY = (yMin + yMax) * 0.5;
  const spanX = Math.max(0.58, (a.shoulderHalfWidth || 0.18) * 3.1);
  const spanZ = Math.max(0.52, (b.depth || 0.36) * 1.65);

  // 1. Sagittal Plane (YZ plane dividing Left / Right)
  if (planesState.sagittal) {
    addFramedPlane(
      group,
      spanZ,
      fullH,
      0x10b981,
      { x: cx, y: midY, z: cz },
      { x: 0, y: Math.PI / 2, z: 0 }
    );
  }

  // 2. Coronal / Frontal Plane (XY plane dividing Anterior / Posterior)
  if (planesState.coronal) {
    addFramedPlane(
      group,
      spanX,
      fullH,
      0x38bdf8,
      { x: cx, y: midY, z: cz },
      { x: 0, y: 0, z: 0 }
    );
  }

  // 3. Transverse / Axial Plane (XZ plane dividing Superior / Inferior — slidable)
  if (planesState.transverse) {
    const info = computeTransversePlaneInfo(planesState.transverseT, a);
    addFramedPlane(
      group,
      spanX,
      spanZ,
      0xf59e0b,
      { x: cx, y: info.y, z: cz },
      { x: Math.PI / 2, y: 0, z: 0 }
    );
  }

  runtime.requestRender?.('planes-rebuild');
}

function ensureGizmoElement() {
  if (typeof document === 'undefined') return null;
  const el = document.getElementById('orientation-gizmo');
  if (!el) return null;
  if (!gizmoDomReady) {
    gizmoDomReady = true;
    el.innerHTML = `
      <svg id="orientation-gizmo-svg" viewBox="-40 -40 80 80" aria-hidden="true"></svg>
      <div class="gizmo-caption">เข็มทิศ 3D</div>
    `;
  }
  return el;
}

/**
 * Updates the compact SVG Live Orientation Gizmo synced to `camera.quaternion`.
 * Strictly zero DOM mutation when camera is stationary (Render-on-Demand safe!).
 */
export function updateOrientationGizmo(force = false) {
  if (!planesState.showGizmo) return;
  const cam = runtime.camera;
  if (!cam) return;

  const q = cam.quaternion;
  const sig = `${q.x.toFixed(3)}:${q.y.toFixed(3)}:${q.z.toFixed(3)}:${q.w.toFixed(3)}`;
  if (!force && sig === lastGizmoQuatSig) return;
  lastGizmoQuatSig = sig;

  const el = ensureGizmoElement();
  const svg = document.getElementById('orientation-gizmo-svg');
  if (!el || !svg) return;

  const axes = projectGizmoAxesFromQuaternion(q);
  const armLen = 22;
  const labelLen = 30.5;
  const parts = ['<circle cx="0" cy="0" r="2.6" fill="rgba(255,255,255,0.8)" />'];

  for (const ax of axes) {
    const x2 = (ax.sx * armLen).toFixed(1);
    const y2 = (ax.sy * armLen).toFixed(1);
    const lx = (ax.sx * labelLen).toFixed(1);
    const ly = (ax.sy * labelLen + 3).toFixed(1);
    const opacity = ax.depth >= -0.15 ? '0.96' : '0.42';
    const strokeW = ax.primary ? '2.1' : '1.4';
    const dotR = ax.primary ? '2.7' : '1.9';

    parts.push(
      `<line x1="0" y1="0" x2="${x2}" y2="${y2}" stroke="${ax.color}" stroke-width="${strokeW}" stroke-linecap="round" opacity="${opacity}" />`,
      `<circle cx="${x2}" cy="${y2}" r="${dotR}" fill="${ax.color}" opacity="${opacity}" />`,
      `<text x="${lx}" y="${ly}" fill="${ax.color}" font-size="${ax.primary ? '8.4' : '7.4'}" font-weight="700" text-anchor="middle" opacity="${opacity}">${ax.label}</text>`
    );
  }

  svg.innerHTML = parts.join('');
}

export function syncAnatomicalPlanesUI() {
  document.querySelectorAll('[data-anat-plane]').forEach((btn) => {
    const key = btn.dataset.anatPlane;
    btn.classList.toggle('is-active', Boolean(planesState[key]));
  });

  const sliderWrap = document.getElementById('transverse-slider-wrap');
  const slider = document.getElementById('transverse-y-slider');
  const levelLabel = document.getElementById('transverse-level-label');
  if (sliderWrap) sliderWrap.classList.toggle('hidden', !planesState.transverse);
  if (slider) slider.value = String(Math.round(planesState.transverseT * 100));
  if (levelLabel) {
    const info = computeTransversePlaneInfo(planesState.transverseT, state.anchors);
    levelLabel.textContent = info.label;
  }

  const gizmoInd = document.getElementById('gizmo-pill-indicator');
  if (gizmoInd) {
    gizmoInd.textContent = planesState.showGizmo ? 'เปิด' : 'ปิด';
    gizmoInd.classList.toggle('is-on', planesState.showGizmo);
  }
  const gizmoEl = ensureGizmoElement();
  if (gizmoEl) {
    gizmoEl.classList.toggle('hidden', !planesState.showGizmo);
  }
}

export function resetAnatomicalPlanesOnModelChange() {
  if (hasAnyAnatomicalPlaneActive()) {
    rebuildAnatomicalPlanes();
  } else {
    clearAnatomicalPlanes();
  }
  syncAnatomicalPlanesUI();
  updateOrientationGizmo(true);
}

let planesBound = false;

export function initAnatomicalPlanesUI({ showToast } = {}) {
  if (planesBound) return;
  planesBound = true;

  document.querySelectorAll('[data-anat-plane]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.anatPlane;
      if (!(key in planesState)) return;
      planesState[key] = !planesState[key];
      syncAnatomicalPlanesUI();
      rebuildAnatomicalPlanes();
      const names = {
        sagittal: 'ระนาบ Sagittal (แบ่งซ้าย-ขวา)',
        coronal: 'ระนาบ Coronal / Frontal (แบ่งหน้า-หลัง)',
        transverse: 'ระนาบ Transverse / Axial (แบ่งบน-ล่าง)',
      };
      showToast?.(`${planesState[key] ? 'เปิด' : 'ปิด'}${names[key] || key}`);
    });
  });

  document.getElementById('transverse-y-slider')?.addEventListener('input', (e) => {
    planesState.transverseT = parseInt(e.target.value, 10) / 100;
    syncAnatomicalPlanesUI();
    if (planesState.transverse) {
      rebuildAnatomicalPlanes();
    }
  });

  document.getElementById('btn-toggle-gizmo')?.addEventListener('click', () => {
    planesState.showGizmo = !planesState.showGizmo;
    syncAnatomicalPlanesUI();
    if (planesState.showGizmo) {
      updateOrientationGizmo(true);
    }
    showToast?.(planesState.showGizmo ? 'เปิดเข็มทิศกายวิภาค 3D แล้ว' : 'ซ่อนเข็มทิศกายวิภาคแล้ว');
  });

  syncAnatomicalPlanesUI();
  updateOrientationGizmo(true);
}
