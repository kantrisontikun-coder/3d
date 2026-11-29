import { state } from '../state.js';
import { camera, requestRender } from '../engine/sceneManager.js';

const LEFT_PANEL_IDS = ['atlas-panel', 'saved-models-panel'];
const RIGHT_PANEL_IDS = [
  'info-card',
  'overlay-info-card',
  'offset-panel',
  'bg-panel',
  'overlay-menu-panel',
];

const SIDE_PANEL_MEDIA_QUERY = '(min-width: 768px) and (orientation: landscape), (min-width: 900px)';

let initialized = false;
let observer = null;
let mql = null;
let currentOffsetX = 0;
let targetOffsetX = 0;
let animFromOffsetX = 0;
let animStartTime = 0;
let animRafId = null;
const ANIM_DURATION_MS = 260;

/**
 * Returns true when viewport matches iPad landscape or desktop side-panel mode.
 */
export function isSidePanelLayout() {
  if (typeof window === 'undefined') return false;
  if (typeof window.matchMedia === 'function') {
    return window.matchMedia(SIDE_PANEL_MEDIA_QUERY).matches;
  }
  return window.innerWidth >= 900 || (window.innerWidth >= 768 && window.innerWidth > window.innerHeight);
}

function isPanelOpen(id) {
  const el = document.getElementById(id);
  if (!el) return false;
  if (id === 'info-card') {
    return el.classList.contains('card-visible') && !el.classList.contains('card-hidden');
  }
  return !el.classList.contains('hidden');
}

function measurePanelWidth(ids) {
  let maxW = 0;
  for (const id of ids) {
    if (!isPanelOpen(id)) continue;
    const el = document.getElementById(id);
    if (!el) continue;
    const rect = el.getBoundingClientRect();
    const w = rect.width > 0 ? rect.width : 350;
    if (w > maxW) maxW = w;
  }
  return maxW;
}

/**
 * Returns current logical left/right side-panel occupied widths (0 on mobile portrait).
 */
export function getWorkspaceInsets() {
  if (!isSidePanelLayout()) {
    return { leftWidth: 0, rightWidth: 0, isSidePanel: false };
  }
  const leftWidth = measurePanelWidth(LEFT_PANEL_IDS);
  const rightWidth = measurePanelWidth(RIGHT_PANEL_IDS);
  return { leftWidth, rightWidth, isSidePanel: true };
}

function applyCameraViewOffset(offsetX) {
  if (!camera) return;
  const w = window.innerWidth || 1;
  const h = window.visualViewport?.height || window.innerHeight || 1;

  if (Math.abs(offsetX) < 0.5) {
    if (camera.view && camera.view.enabled) {
      camera.clearViewOffset();
      state.landmarksDirty = true;
      state.overlaysDirty = true;
      requestRender('workspace-offset-clear');
    }
    return;
  }

  camera.setViewOffset(w, h, offsetX, 0, w, h);
  state.landmarksDirty = true;
  state.overlaysDirty = true;
  requestRender('workspace-offset');
}

function cancelOffsetAnim() {
  if (animRafId !== null) {
    cancelAnimationFrame(animRafId);
    animRafId = null;
  }
}

function stepOffsetAnim(now) {
  animRafId = null;
  if (document.hidden) {
    currentOffsetX = targetOffsetX;
    applyCameraViewOffset(currentOffsetX);
    return;
  }

  const rawT = Math.min(1, (now - animStartTime) / ANIM_DURATION_MS);
  const eased = 1 - Math.pow(1 - rawT, 3);
  currentOffsetX = animFromOffsetX + (targetOffsetX - animFromOffsetX) * eased;
  applyCameraViewOffset(currentOffsetX);

  if (rawT < 1) {
    animRafId = requestAnimationFrame(stepOffsetAnim);
  } else {
    currentOffsetX = targetOffsetX;
    applyCameraViewOffset(currentOffsetX);
  }
}

/**
 * Synchronizes body side-panel state classes and smoothly shifts camera framing
 * so the 3D character stays centered in the unobstructed viewport area.
 */
export function syncWorkspaceLayout({ immediate = false } = {}) {
  const { leftWidth, rightWidth, isSidePanel } = getWorkspaceInsets();
  const hasLeft = isSidePanel && leftWidth > 0;
  const hasRight = isSidePanel && rightWidth > 0;

  document.body.classList.toggle('is-sidepanel-layout', isSidePanel);
  document.body.classList.toggle('has-left-sidepanel', hasLeft);
  document.body.classList.toggle('has-right-sidepanel', hasRight);

  const blWrap = document.querySelector('.bottom-left-wrap');
  const brWrap = document.querySelector('.bottom-right-wrap');
  blWrap?.classList.toggle('has-open-drawer', isPanelOpen('saved-models-panel'));
  brWrap?.classList.toggle('has-open-drawer', isPanelOpen('offset-panel') || isPanelOpen('bg-panel'));

  const vw = window.innerWidth || 1024;
  // Positive offsetX shifts frustum right -> model shifts LEFT on screen (away from right panel)
  const rawOffset = isSidePanel ? (rightWidth - leftWidth) * 0.5 : 0;
  const maxSafeOffset = vw * 0.28;
  const nextTarget = Math.max(-maxSafeOffset, Math.min(maxSafeOffset, rawOffset));

  const shiftPx = isSidePanel ? Math.round(-nextTarget) : 0;
  document.documentElement.style.setProperty('--workspace-shift-x', `${shiftPx}px`);

  const delta = Math.abs(nextTarget - targetOffsetX);
  targetOffsetX = nextTarget;

  if (immediate || delta < 1) {
    cancelOffsetAnim();
    currentOffsetX = targetOffsetX;
    applyCameraViewOffset(currentOffsetX);
    return;
  }

  cancelOffsetAnim();
  animFromOffsetX = currentOffsetX;
  animStartTime = performance.now();
  animRafId = requestAnimationFrame(stepOffsetAnim);
}

/**
 * Initializes responsive side-panel tracking and camera auto-framing hooks.
 * Safe to call once during app bootstrap.
 */
export function initWorkspaceLayout() {
  if (initialized) return;
  initialized = true;

  const allPanelIds = [...LEFT_PANEL_IDS, ...RIGHT_PANEL_IDS];
  observer = new MutationObserver(() => {
    syncWorkspaceLayout({ immediate: false });
  });

  for (const id of allPanelIds) {
    const el = document.getElementById(id);
    if (el) {
      observer.observe(el, { attributes: true, attributeFilter: ['class'] });
    }
  }

  const onViewportChange = () => {
    syncWorkspaceLayout({ immediate: true });
  };

  window.addEventListener('resize', onViewportChange);
  window.visualViewport?.addEventListener('resize', onViewportChange);

  if (typeof window.matchMedia === 'function') {
    mql = window.matchMedia(SIDE_PANEL_MEDIA_QUERY);
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', onViewportChange);
    }
  }

  syncWorkspaceLayout({ immediate: true });
}
