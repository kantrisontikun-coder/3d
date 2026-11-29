import * as THREE from 'three';
import { state } from '../state.js';
import {
  PHYSICAL_EXAM_POINTS,
  REFERRED_PAIN_ORGANS,
  KEY_DERMATOMES,
} from '../data/clinicalOverlays.js';
import {
  camera,
  clinicalOverlayGroup,
  getActiveModelGroup,
  placeSurfaceMarker,
  smoothCameraTo,
  clearGroupDeep,
  requestRender,
} from './sceneManager.js';
import { resolveZone3DPoint } from './anatomyClassifier.js';
import { getTorsoMetricsAtY } from './silhouetteProfiler.js';
import { computeTrueSkinnedNormal, intersectVisibleSurfaces } from './raycastEngine.js';

const projVec = new THREE.Vector3();
let activeOverlayPins = [];
let onOverlaySelectCb = null;

export function setOverlaySelectHandler(fn) {
  onOverlaySelectCb = fn;
}

export function clearClinicalOverlays() {
  if (clinicalOverlayGroup) {
    clearGroupDeep(clinicalOverlayGroup);
    clinicalOverlayGroup.visible = false;
  }
  const layer = document.getElementById('overlay-pins-layer');
  const svg = document.getElementById('overlay-lines');
  if (layer) layer.innerHTML = '';
  if (svg) svg.innerHTML = '';
  activeOverlayPins = [];
  requestRender('clinical-overlay-clear');
}

function getRaycastTargetMeshes() {
  const inner = state.innerMeshes.filter((m) => m.visible);
  return inner.length > 0 ? inner : state.allMeshes.filter((m) => m.visible);
}

function resolveExamPoint3D(item) {
  if (item.probe) {
    const a = state.anchors;
    const y = item.probe.plane === 'erbs'
      ? THREE.MathUtils.lerp(a.ySternalAngle, a.yMidChest, 0.72)
      : THREE.MathUtils.lerp(a.yMidChest, a.yXiphoid, 0.60);
    const m = getTorsoMetricsAtY(state.silhouetteProfile, y, a.torsoHalfWidth, a.zTorsoMid);
    const x = m.centerX + item.probe.normX * m.halfWidth;
    const origin = new THREE.Vector3(x, y, m.centerZ + 1.3);
    const dir = new THREE.Vector3(0, 0, -1);
    const ray = new THREE.Raycaster(origin, dir);
    const hits = intersectVisibleSurfaces(ray, getRaycastTargetMeshes());
    if (hits.length > 0) {
      const pt = hits[0].point.clone();
      const norm = computeTrueSkinnedNormal(hits[0], origin);
      const target = pt.clone();
      const camPos = target.clone().add(new THREE.Vector3(0, 0.05, 1.05));
      return { point: pt, normal: norm, cameraPos: camPos, cameraTarget: target };
    }
  }
  return resolveZone3DPoint(item.zone);
}

function resolveZoneWithOverride(zoneId, customNormX = null) {
  const base = resolveZone3DPoint(zoneId);
  if (!base || customNormX === null) return base;
  const y = base.point.y;
  const a = state.anchors;
  const m = getTorsoMetricsAtY(state.silhouetteProfile, y, a.torsoHalfWidth, a.zTorsoMid);
  const x = m.centerX + customNormX * m.halfWidth;
  const origin = new THREE.Vector3(x, y, m.centerZ + 1.3);
  const ray = new THREE.Raycaster(origin, new THREE.Vector3(0, 0, -1));
  const hits = intersectVisibleSurfaces(ray, getRaycastTargetMeshes());
  if (hits.length > 0) {
    return {
      ...base,
      point: hits[0].point.clone(),
      normal: computeTrueSkinnedNormal(hits[0], origin),
    };
  }
  return base;
}

function addSurfaceGlowPatch(point, normal, colorHex, radius = 0.028) {
  if (!clinicalOverlayGroup) return;
  const grp = new THREE.Group();
  const n = normal.clone().normalize();
  const pos = point.clone().addScaledVector(n, 0.004);
  grp.position.copy(pos);
  grp.lookAt(pos.clone().add(n));

  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(radius, 28),
    new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.34,
      side: THREE.DoubleSide,
      depthTest: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(radius * 0.85, radius * 1.05, 32),
    new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.90,
      side: THREE.DoubleSide,
      depthTest: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    })
  );
  ring.position.z = 0.0005;
  grp.add(disc, ring);
  clinicalOverlayGroup.add(grp);
}

function add3DReferralArc(pFrom, pTo, colorHex = 0xf59e0b) {
  if (!clinicalOverlayGroup) return;
  const mid = new THREE.Vector3().lerpVectors(pFrom, pTo, 0.5);
  // Push curve outward away from torso center so arc hovers clearly over skin
  const zMid = state.anchors?.zTorsoMid || 0;
  const out = new THREE.Vector3(mid.x, 0.04, (mid.z - zMid) >= 0 ? 0.14 : -0.14).normalize();
  mid.addScaledVector(out, 0.09);

  const curve = new THREE.QuadraticBezierCurve3(pFrom.clone().addScaledVector(out, 0.008), mid, pTo.clone().addScaledVector(out, 0.008));
  const pts = curve.getPoints(24);
  const geo = new THREE.BufferGeometry().setFromPoints(pts);
  const mat = new THREE.LineBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.88,
  });
  clinicalOverlayGroup.add(new THREE.Line(geo, mat));
}

function addTorsoContourRing(y, colorHex, bandOffset = 0.004) {
  if (!clinicalOverlayGroup) return;
  const a = state.anchors;
  const m = getTorsoMetricsAtY(state.silhouetteProfile, y, a.torsoHalfWidth, a.zTorsoMid);
  const targetMeshes = getRaycastTargetMeshes();
  const ray = new THREE.Raycaster();
  const center = new THREE.Vector3(m.centerX, y, m.centerZ);
  const pts = [];
  const segs = 32;

  for (let i = 0; i <= segs; i++) {
    const th = (i / segs) * Math.PI * 2;
    const radialDir = new THREE.Vector3(Math.cos(th), 0, Math.sin(th));
    // Cast inward from 0.45m out (limited radius avoids outer flared arms when near torso)
    const origin = center.clone().addScaledVector(radialDir, Math.min(m.halfWidth + 0.05, 0.22));
    ray.set(origin, radialDir.clone().negate());
    const hits = intersectVisibleSurfaces(ray, targetMeshes);
    if (hits.length > 0 && hits[0].point.distanceTo(center) <= m.halfWidth * 1.45) {
      pts.push(hits[0].point.clone().addScaledVector(radialDir, bandOffset));
    } else {
      const rx = m.halfWidth * 1.04;
      const rz = Math.max(0.055, (m.frontZ - m.backZ) * 0.54);
      pts.push(new THREE.Vector3(m.centerX + Math.cos(th) * rx, y, m.centerZ + Math.sin(th) * rz));
    }
  }

  const geo = new THREE.BufferGeometry().setFromPoints(pts);
  const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity: 0.94 }));
  clinicalOverlayGroup.add(line);

  // Return anterior center projection point for label placement
  const frontOrigin = new THREE.Vector3(m.centerX, y, m.centerZ + 0.5);
  ray.set(frontOrigin, new THREE.Vector3(0, 0, -1));
  const fHits = intersectVisibleSurfaces(ray, targetMeshes);
  return fHits.length > 0 ? fHits[0].point.clone() : pts[Math.floor(segs / 4)];
}

function addLegDermatomeStrip(isPosterior, colorHex) {
  if (!clinicalOverlayGroup) return null;
  const a = state.anchors;
  const j = state.joints;
  const targetMeshes = getRaycastTargetMeshes();
  const ray = new THREE.Raycaster();

  const pHip = j.thighL ? j.thighL.clone() : new THREE.Vector3(0.082, a.yCrotch, a.zTorsoMid);
  const pKnee = j.calfL ? j.calfL.clone() : new THREE.Vector3(0.082, a.yKnee, a.zTorsoMid);
  const pAnkle = j.footL ? j.footL.clone() : new THREE.Vector3(0.082, a.yAnkle, a.zTorsoMid);
  const pFoot = j.footTipL ? j.footTipL.clone() : new THREE.Vector3(0.082, 0.03, a.zTorsoMid + 0.12);

  const waypoints = isPosterior
    ? [pHip, pKnee, pAnkle, pFoot]
    : [pKnee.clone().lerp(pHip, 0.25), pKnee, pAnkle, pFoot];

  const dir = isPosterior ? new THREE.Vector3(0.25, 0, -1).normalize() : new THREE.Vector3(-0.22, 0, 1).normalize();
  const curvePts = [];
  for (let i = 0; i < waypoints.length - 1; i++) {
    for (let s = 0; s < 5; s++) {
      const p = new THREE.Vector3().lerpVectors(waypoints[i], waypoints[i + 1], s / 5);
      const origin = p.clone().addScaledVector(dir, 0.45);
      ray.set(origin, dir.clone().negate());
      const hits = intersectVisibleSurfaces(ray, targetMeshes);
      if (hits.length > 0) {
        curvePts.push(hits[0].point.clone().addScaledVector(dir, 0.005));
      } else {
        curvePts.push(p.clone().addScaledVector(dir, 0.055));
      }
    }
  }

  if (curvePts.length >= 2) {
    const geo = new THREE.BufferGeometry().setFromPoints(curvePts);
    clinicalOverlayGroup.add(new THREE.Line(geo, new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity: 0.95 })));
    return curvePts[Math.floor(curvePts.length * 0.45)];
  }
  return pKnee;
}

function createProjectedPin({ label, color, pos3D, isFront, onClick }) {
  const layer = document.getElementById('overlay-pins-layer');
  const svg = document.getElementById('overlay-lines');
  if (!layer || !svg) return;

  const el = document.createElement('button');
  el.type = 'button';
  el.className = 'landmark-dot overlay-pin';
  el.style.borderColor = color;
  el.innerHTML = `<span class="overlay-color-dot" style="background:${color}"></span><span>${label}</span>`;
  el.addEventListener('click', (e) => {
    e.stopPropagation();
    if (onClick) onClick();
  });

  const lineEl = document.createElementNS('http://www.w3.org/2000/svg', 'line');
  lineEl.setAttribute('class', 'landmark-leader-line');
  lineEl.style.stroke = color;
  lineEl.style.opacity = '0';

  const dotEl = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  dotEl.setAttribute('r', '2.8');
  dotEl.setAttribute('class', 'landmark-leader-dot');
  dotEl.style.fill = color;
  dotEl.style.opacity = '0';

  svg.appendChild(lineEl);
  svg.appendChild(dotEl);
  layer.appendChild(el);

  activeOverlayPins.push({
    el,
    lineEl,
    dotEl,
    pos3D,
    isFront,
    w: 76,
    h: 22,
    visible: false,
  });
}

export function cacheClinicalOverlayDimensions() {
  for (const p of activeOverlayPins) {
    const rect = p.el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      p.w = rect.width;
      p.h = rect.height;
    }
  }
}

export function buildClinicalOverlay() {
  clearClinicalOverlays();
  if (!getActiveModelGroup()) return;

  const mode = state.overlayMode;
  const layer = document.getElementById('overlay-pins-layer');
  const svg = document.getElementById('overlay-lines');

  const showOverlayDom = mode === 'exam' || mode === 'referred' || mode === 'dermatomes';
  layer?.classList.toggle('hidden', !showOverlayDom);
  svg?.classList.toggle('hidden', !showOverlayDom);

  if (!showOverlayDom) return;
  if (clinicalOverlayGroup) clinicalOverlayGroup.visible = true;

  if (mode === 'exam') {
    const items = state.examFilter === 'all'
      ? PHYSICAL_EXAM_POINTS
      : PHYSICAL_EXAM_POINTS.filter((x) => x.group === state.examFilter);

    items.forEach((item) => {
      const resolved = resolveExamPoint3D(item);
      if (!resolved) return;
      addSurfaceGlowPatch(resolved.point, resolved.normal, new THREE.Color(item.color).getHex(), 0.016);
      createProjectedPin({
        label: item.label,
        color: item.color,
        pos3D: resolved.point,
        isFront: item.side !== 'back',
        onClick: () => {
          placeSurfaceMarker(resolved.point, resolved.normal);
          smoothCameraTo(resolved.cameraPos, resolved.cameraTarget, 420);
          if (onOverlaySelectCb) onOverlaySelectCb('exam', item);
        },
      });
    });
  } else if (mode === 'referred') {
    const org = REFERRED_PAIN_ORGANS[state.referredOrgan] || REFERRED_PAIN_ORGANS.heart;
    const priRes = resolveZone3DPoint(org.primary.zone);
    if (priRes) {
      addSurfaceGlowPatch(priRes.point, priRes.normal, 0xf43f5e, 0.036);
      createProjectedPin({
        label: `หลัก: ${org.primary.label}`,
        color: '#f43f5e',
        pos3D: priRes.point,
        isFront: org.id !== 'kidney',
        onClick: () => {
          placeSurfaceMarker(priRes.point, priRes.normal);
          smoothCameraTo(priRes.cameraPos, priRes.cameraTarget, 420);
        },
      });
    }

    org.referred.forEach((ref) => {
      const rRes = resolveZoneWithOverride(ref.zone, ref.normX ?? null);
      if (!rRes) return;
      addSurfaceGlowPatch(rRes.point, rRes.normal, 0xf59e0b, 0.030);
      if (priRes) {
        add3DReferralArc(priRes.point, rRes.point, 0xf59e0b);
      }
      const isBack = ref.zone.startsWith('back_') || ref.zone.startsWith('cva_');
      createProjectedPin({
        label: `ร้าว: ${ref.label}`,
        color: '#f59e0b',
        pos3D: rRes.point,
        isFront: !isBack,
        onClick: () => {
          placeSurfaceMarker(rRes.point, rRes.normal);
          smoothCameraTo(rRes.cameraPos, rRes.cameraTarget, 420);
        },
      });
    });

    if (onOverlaySelectCb) onOverlaySelectCb('referred', org);
  } else if (mode === 'dermatomes') {
    const a = state.anchors;
    const yMap = {
      C4: THREE.MathUtils.lerp(a.yNeckBase, a.yClavicle, 0.45),
      T4: a.yMidChest,
      T10: a.yUmbilicus,
      L1: a.yPubis - 0.015,
    };

    const items = state.dermatomeFilter === 'all'
      ? KEY_DERMATOMES
      : KEY_DERMATOMES.filter((d) => d.level === state.dermatomeFilter);

    items.forEach((d) => {
      let anchorPt;
      let isFront = true;
      if (d.kind === 'torso_ring') {
        anchorPt = addTorsoContourRing(yMap[d.level], d.hex);
      } else if (d.kind === 'leg_strip') {
        anchorPt = addLegDermatomeStrip(false, d.hex);
      } else {
        anchorPt = addLegDermatomeStrip(true, d.hex);
        isFront = false;
      }

      if (anchorPt) {
        createProjectedPin({
          label: `${d.level}`,
          color: d.color,
          pos3D: anchorPt,
          isFront,
          onClick: () => {
            if (onOverlaySelectCb) onOverlaySelectCb('dermatome', d);
          },
        });
      }
    });
  }

  cacheClinicalOverlayDimensions();
  state.overlaysDirty = true;
  updateClinicalOverlays2D();
  requestRender('clinical-overlay-build');
}

export function updateClinicalOverlays2D() {
  const showDom = state.overlayMode === 'exam' || state.overlayMode === 'referred' || state.overlayMode === 'dermatomes';
  if (!showDom || activeOverlayPins.length === 0 || !state.overlaysDirty) {
    return;
  }
  state.overlaysDirty = false;

  const w = window.innerWidth;
  const h = window.innerHeight;
  const zMid = state.anchors?.zTorsoMid || 0;
  const camSideFront = camera.position.z >= zMid;

  const visibleItems = [];
  for (const m of activeOverlayPins) {
    // Referred pain pins show across angles if facing camera Z side; S1 shows on back
    const sideMatches = state.overlayMode === 'referred'
      ? (Math.abs(camera.position.x) > 1.0 ? true : m.isFront === camSideFront)
      : m.isFront === camSideFront;

    if (!sideMatches) {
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
    visibleItems.push({ m, origX: sx, origY: sy, x: sx, y: sy, w: m.w, h: m.h });
  }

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

  const rightMargin = w <= 560 ? 44 : 10;
  for (const item of visibleItems) {
    const cx = THREE.MathUtils.clamp(item.x, item.w * 0.5 + 8, w - item.w * 0.5 - rightMargin);
    const cy = THREE.MathUtils.clamp(item.y, 112, h - 54);
    const tx = (cx - item.w * 0.5).toFixed(1);
    const ty = (cy - item.h * 0.5).toFixed(1);

    const { m } = item;
    m.el.style.transform = `translate3d(${tx}px, ${ty}px, 0)`;
    m.el.style.opacity = '0.96';
    m.el.style.pointerEvents = 'auto';
    m.visible = true;

    const disp = Math.hypot(cx - item.origX, cy - item.origY);
    if (disp > 9) {
      m.lineEl.setAttribute('x1', item.origX.toFixed(1));
      m.lineEl.setAttribute('y1', item.origY.toFixed(1));
      m.lineEl.setAttribute('x2', cx.toFixed(1));
      m.lineEl.setAttribute('y2', cy.toFixed(1));
      m.lineEl.style.opacity = '0.70';
      m.dotEl.setAttribute('cx', item.origX.toFixed(1));
      m.dotEl.setAttribute('cy', item.origY.toFixed(1));
      m.dotEl.style.opacity = '0.95';
    } else {
      m.lineEl.style.opacity = '0';
      m.dotEl.style.opacity = '0';
    }
  }
}
