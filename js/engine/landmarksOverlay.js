import * as THREE from 'three';
import { state } from '../state.js';
import { LANDMARK_PRESETS } from '../data/anatomyZones.js';
import { camera, getActiveModelGroup, placeSurfaceMarker } from './sceneManager.js';
import { resolveZone3DPoint } from './anatomyClassifier.js';

let onLandmarkSelectCallback = null;
const projVec = new THREE.Vector3();

export function setLandmarkSelectHandler(fn) {
  onLandmarkSelectCallback = fn;
}

export function clearSurfaceLandmarks() {
  const layer = document.getElementById('landmarks-layer');
  const svg = document.getElementById('landmarks-lines');
  if (layer) layer.innerHTML = '';
  if (svg) svg.innerHTML = '';
  state.landmarkMarkers = [];
  state.landmarksDirty = true;
}

export function buildSurfaceLandmarks() {
  const layer = document.getElementById('landmarks-layer');
  const svg = document.getElementById('landmarks-lines');
  if (!layer || !svg) return;

  layer.innerHTML = '';
  svg.innerHTML = '';
  state.landmarkMarkers = [];

  if (!getActiveModelGroup()) return;

  LANDMARK_PRESETS.forEach((lm) => {
    const resolved = resolveZone3DPoint(lm.zone);
    if (!resolved) return;

    const pos3D = resolved.point;
    const normal3D = resolved.normal;
    const isFront = lm.side === 'front';

    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'landmark-dot';
    el.innerHTML = `<span class="landmark-dot-pulse"><span class="dot-ping"></span><span class="dot-core"></span></span><span>${lm.label}</span>`;

    el.addEventListener('click', (e) => {
      e.stopPropagation();
      if (state.manualCalibStep > 0) return;
      placeSurfaceMarker(pos3D, normal3D);
      if (onLandmarkSelectCallback) {
        onLandmarkSelectCallback({
          zone: lm.zone,
          orientText: resolved.orientText,
          sideLabel: resolved.sideLabel,
        }, 'จุดอ้างอิง');
      }
    });

    // SVG leader line & surface pin dot
    const lineEl = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    lineEl.setAttribute('class', 'landmark-leader-line');
    lineEl.style.opacity = '0';

    const dotEl = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    dotEl.setAttribute('r', '2.5');
    dotEl.setAttribute('class', 'landmark-leader-dot');
    dotEl.style.opacity = '0';

    svg.appendChild(lineEl);
    svg.appendChild(dotEl);
    layer.appendChild(el);

    state.landmarkMarkers.push({
      el,
      lineEl,
      dotEl,
      pos3D,
      isFront,
      w: 72,
      h: 22,
      visible: false,
    });
  });

  // Single batch measurement pass outside the animation loop (prevents layout thrashing!)
  cacheLandmarkDimensions();
  state.landmarksDirty = true;
}

export function cacheLandmarkDimensions() {
  if (state.landmarkMarkers.length === 0) return;
  for (const m of state.landmarkMarkers) {
    const rect = m.el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      m.w = rect.width;
      m.h = rect.height;
    }
  }
}

/**
 * Zero-Reflow GPU-Composited 2D Projection + AABB De-Overlap + SVG Leader Lines.
 * Only recomputes when camera or anchors changed (`state.landmarksDirty`).
 */
export function updateLandmarks2D() {
  if (!state.showLandmarks || state.landmarkMarkers.length === 0 || !state.landmarksDirty) {
    return;
  }
  state.landmarksDirty = false;

  const w = window.innerWidth;
  const h = window.innerHeight;
  const zMid = state.anchors?.zTorsoMid || 0;
  const camSideFront = camera.position.z >= zMid;

  const visibleItems = [];
  for (const m of state.landmarkMarkers) {
    if (m.isFront !== camSideFront) {
      if (m.visible) {
        m.el.style.opacity = '0';
        m.el.style.pointerEvents = 'none';
        m.lineEl.style.opacity = '0';
        m.dotEl.style.opacity = '0';
        m.visible = false;
      }
      continue;
    }

    projVec.copy(m.pos3D).project(camera);
    if (projVec.z > 1 || projVec.z < -1) {
      if (m.visible) {
        m.el.style.opacity = '0';
        m.el.style.pointerEvents = 'none';
        m.lineEl.style.opacity = '0';
        m.dotEl.style.opacity = '0';
        m.visible = false;
      }
      continue;
    }

    const sx = (projVec.x * 0.5 + 0.5) * w;
    const sy = (-projVec.y * 0.5 + 0.5) * h;
    visibleItems.push({
      m,
      origX: sx,
      origY: sy,
      x: sx,
      y: sy,
      w: m.w,
      h: m.h,
    });
  }

  // 4-pass fast AABB separation nudging using cached dimensions (zero DOM reads!)
  const padX = 5;
  const padY = 4;
  for (let iter = 0; iter < 4; iter++) {
    for (let i = 0; i < visibleItems.length; i++) {
      for (let k = i + 1; k < visibleItems.length; k++) {
        const a = visibleItems[i];
        const b = visibleItems[k];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const minX = (a.w + b.w) * 0.5 + padX;
        const minY = (a.h + b.h) * 0.5 + padY;
        const ox = minX - Math.abs(dx);
        const oy = minY - Math.abs(dy);
        if (ox > 0 && oy > 0) {
          if (oy <= ox * 1.15) {
            const dir = dy >= 0 ? 1 : -1;
            a.y -= dir * oy * 0.52;
            b.y += dir * oy * 0.52;
          } else {
            const dir = dx >= 0 ? 1 : -1;
            a.x -= dir * ox * 0.52;
            b.x += dir * ox * 0.52;
          }
        }
      }
    }
  }

  // Apply GPU translate3d transforms & leader lines
  const rightMargin = w <= 560 ? 44 : 10;
  for (const item of visibleItems) {
    const cx = THREE.MathUtils.clamp(item.x, item.w * 0.5 + 8, w - item.w * 0.5 - rightMargin);
    const cy = THREE.MathUtils.clamp(item.y, 68, h - 46);
    const tx = (cx - item.w * 0.5).toFixed(1);
    const ty = (cy - item.h * 0.5).toFixed(1);

    const { m } = item;
    m.el.style.transform = `translate3d(${tx}px, ${ty}px, 0)`;
    m.el.style.opacity = '0.96';
    m.el.style.pointerEvents = 'auto';
    m.visible = true;

    // Leader line only when nudged > 9px from exact 3D projection
    const disp = Math.hypot(cx - item.origX, cy - item.origY);
    if (disp > 9) {
      m.lineEl.setAttribute('x1', item.origX.toFixed(1));
      m.lineEl.setAttribute('y1', item.origY.toFixed(1));
      m.lineEl.setAttribute('x2', cx.toFixed(1));
      m.lineEl.setAttribute('y2', cy.toFixed(1));
      m.lineEl.style.opacity = '0.65';
      m.dotEl.setAttribute('cx', item.origX.toFixed(1));
      m.dotEl.setAttribute('cy', item.origY.toFixed(1));
      m.dotEl.style.opacity = '0.9';
    } else {
      m.lineEl.style.opacity = '0';
      m.dotEl.style.opacity = '0';
    }
  }
}
