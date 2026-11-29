export const SKETCH_COLORS = [
  { id: 'red', label: 'แดง', hex: '#f43f5e' },
  { id: 'blue', label: 'ฟ้า', hex: '#38bdf8' },
  { id: 'yellow', label: 'เหลือง', hex: '#fbbf24' },
  { id: 'white', label: 'ขาว', hex: '#f8fafc' },
];

export const SKETCH_SIZES = [
  { id: 'sm', label: 'เล็ก', px: 2.5 },
  { id: 'md', label: 'กลาง', px: 4.5 },
  { id: 'lg', label: 'หนา', px: 8.0 },
];

const MAX_UNDO_STROKES = 80;

let runtime = {
  getControls: null,
  showToast: null,
};

let sketchState = {
  active: false, // drawing mode enabled (OrbitControls locked)
  visible: true, // keep strokes visible even after closing draw mode
  color: '#f43f5e',
  size: 4.5,
  eraser: false,
  strokes: [], // Array<{ points: [{nx, ny, p}], color, size, eraser }>
};

let canvasEl = null;
let ctx = null;
let activePointerId = null;
let activeStroke = null;
let uiBound = false;
let resizeHandler = null;

export function configureSketchRuntime(deps = {}) {
  runtime = { ...runtime, ...deps };
}

export function isSketchModeActive() {
  return sketchState.active;
}

export function hasVisibleSketchStrokes() {
  return Boolean(sketchState.visible && sketchState.strokes.length > 0);
}

export function getSketchOverlayCanvas() {
  if (!hasVisibleSketchStrokes()) return null;
  return canvasEl;
}

function getCanvasMetrics() {
  const w = window.innerWidth || 1024;
  const h = window.visualViewport?.height || window.innerHeight || 768;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  return { w, h, dpr };
}

function renderStroke(targetCtx, stroke, w, h) {
  const pts = stroke.points;
  if (!pts || pts.length === 0) return;

  targetCtx.save();
  targetCtx.lineCap = 'round';
  targetCtx.lineJoin = 'round';
  if (stroke.eraser) {
    targetCtx.globalCompositeOperation = 'destination-out';
    targetCtx.strokeStyle = 'rgba(0,0,0,1)';
    targetCtx.fillStyle = 'rgba(0,0,0,1)';
  } else {
    targetCtx.globalCompositeOperation = 'source-over';
    targetCtx.strokeStyle = stroke.color;
    targetCtx.fillStyle = stroke.color;
    targetCtx.shadowColor = 'rgba(0, 0, 0, 0.45)';
    targetCtx.shadowBlur = 2.5;
  }

  const baseW = stroke.eraser ? stroke.size * 3.2 : stroke.size;

  if (pts.length === 1) {
    const x = pts[0].nx * w;
    const y = pts[0].ny * h;
    targetCtx.beginPath();
    targetCtx.arc(x, y, baseW * 0.5, 0, Math.PI * 2);
    targetCtx.fill();
    targetCtx.restore();
    return;
  }

  targetCtx.beginPath();
  let prevX = pts[0].nx * w;
  let prevY = pts[0].ny * h;
  targetCtx.moveTo(prevX, prevY);

  for (let i = 1; i < pts.length; i++) {
    const currX = pts[i].nx * w;
    const currY = pts[i].ny * h;
    const midX = (prevX + currX) * 0.5;
    const midY = (prevY + currY) * 0.5;
    const pressureFactor = pts[i].p > 0 ? (0.65 + pts[i].p * 0.7) : 1;
    targetCtx.lineWidth = Math.max(1.5, baseW * pressureFactor);
    targetCtx.quadraticCurveTo(prevX, prevY, midX, midY);
    prevX = currX;
    prevY = currY;
  }
  targetCtx.lineTo(prevX, prevY);
  targetCtx.stroke();
  targetCtx.restore();
}

export function redrawSketchCanvas() {
  if (!canvasEl || !ctx) return;
  const { w, h, dpr } = getCanvasMetrics();
  const targetW = Math.round(w * dpr);
  const targetH = Math.round(h * dpr);
  if (canvasEl.width !== targetW || canvasEl.height !== targetH) {
    canvasEl.width = targetW;
    canvasEl.height = targetH;
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  if (!sketchState.visible) return;
  for (const stroke of sketchState.strokes) {
    renderStroke(ctx, stroke, w, h);
  }
  if (activeStroke) {
    renderStroke(ctx, activeStroke, w, h);
  }
}

function getNormalizedPoint(e) {
  const rect = canvasEl.getBoundingClientRect();
  const w = Math.max(1, rect.width);
  const h = Math.max(1, rect.height);
  const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / w));
  const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / h));
  const p = e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 0;
  return { nx, ny, p };
}

function onSketchPointerDown(e) {
  if (!sketchState.active) return;
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  if (activePointerId !== null) return;

  e.preventDefault();
  e.stopPropagation();
  activePointerId = e.pointerId;
  try {
    canvasEl.setPointerCapture(e.pointerId);
  } catch {
    // ignore on older browsers
  }

  if (!sketchState.visible) {
    sketchState.visible = true;
    syncSketchUI();
  }

  activeStroke = {
    color: sketchState.color,
    size: sketchState.size,
    eraser: sketchState.eraser,
    points: [getNormalizedPoint(e)],
  };
  redrawSketchCanvas();
}

function onSketchPointerMove(e) {
  if (!sketchState.active || activePointerId !== e.pointerId || !activeStroke) return;
  e.preventDefault();

  const pt = getNormalizedPoint(e);
  const last = activeStroke.points[activeStroke.points.length - 1];
  const dist = Math.hypot(pt.nx - last.nx, pt.ny - last.ny);
  if (dist < 0.0018) return;

  activeStroke.points.push(pt);
  redrawSketchCanvas();
}

function onSketchPointerEnd(e) {
  if (activePointerId !== e.pointerId) return;
  activePointerId = null;
  if (activeStroke) {
    sketchState.strokes.push(activeStroke);
    if (sketchState.strokes.length > MAX_UNDO_STROKES) {
      sketchState.strokes.shift();
    }
    activeStroke = null;
    redrawSketchCanvas();
    syncSketchUI();
  }
}

function syncOrbitLock() {
  const controls = runtime.getControls ? runtime.getControls() : null;
  if (controls) {
    controls.enabled = !sketchState.active;
  }
  if (canvasEl) {
    canvasEl.classList.toggle('is-drawing', sketchState.active);
    canvasEl.classList.toggle('hidden', !sketchState.active && !hasVisibleSketchStrokes());
  }
}

export function syncSketchUI() {
  const toggleBtn = document.getElementById('btn-sketch-toggle');
  const toolbar = document.getElementById('sketch-toolbar');
  const eraserBtn = document.getElementById('btn-sketch-eraser');
  const undoBtn = document.getElementById('btn-sketch-undo');
  const clearBtn = document.getElementById('btn-sketch-clear');
  const visBtn = document.getElementById('btn-sketch-visibility');

  if (toggleBtn) {
    toggleBtn.classList.toggle('is-active', sketchState.active);
    toggleBtn.classList.toggle('has-ink', !sketchState.active && hasVisibleSketchStrokes());
  }
  if (toolbar) toolbar.classList.toggle('hidden', !sketchState.active);
  if (eraserBtn) eraserBtn.classList.toggle('is-active', sketchState.eraser);
  if (undoBtn) undoBtn.disabled = sketchState.strokes.length === 0;
  if (clearBtn) clearBtn.disabled = sketchState.strokes.length === 0;
  if (visBtn) {
    visBtn.textContent = sketchState.visible ? 'ซ่อนเส้น' : 'แสดงเส้น';
    visBtn.classList.toggle('is-active', !sketchState.visible);
  }

  document.querySelectorAll('[data-sketch-color]').forEach((btn) => {
    btn.classList.toggle('is-active', !sketchState.eraser && btn.dataset.sketchColor === sketchState.color);
  });
  document.querySelectorAll('[data-sketch-size]').forEach((btn) => {
    btn.classList.toggle('is-active', Number(btn.dataset.sketchSize) === sketchState.size);
  });

  syncOrbitLock();
}

export function setSketchMode(active, { notify = true } = {}) {
  const next = Boolean(active);
  if (sketchState.active === next) return;
  sketchState.active = next;
  activePointerId = null;
  activeStroke = null;
  if (next) {
    sketchState.visible = true;
  }
  syncSketchUI();
  redrawSketchCanvas();
  if (notify && runtime.showToast) {
    if (next) {
      runtime.showToast('เปิดโหมดปากกาวาดแล้ว (ล็อกมุมกล้องชั่วคราว — วาดด้วยนิ้วหรือ Apple Pencil ได้เลย)');
    } else if (hasVisibleSketchStrokes()) {
      runtime.showToast('ปิดโหมดวาดแล้ว (หมุนหุ่นได้ปกติ • คงลายเส้นไว้สำหรับแคปการ์ด)');
    } else {
      runtime.showToast('ปิดโหมดปากกาวาดแล้ว');
    }
  }
}

export function toggleSketchMode(options = {}) {
  setSketchMode(!sketchState.active, options);
}

export function undoSketchStroke() {
  if (sketchState.strokes.length === 0) return false;
  sketchState.strokes.pop();
  redrawSketchCanvas();
  syncSketchUI();
  return true;
}

export function clearAllSketchStrokes(notify = true) {
  sketchState.strokes = [];
  activeStroke = null;
  activePointerId = null;
  redrawSketchCanvas();
  syncSketchUI();
  if (notify && runtime.showToast) {
    runtime.showToast('ล้างลายเส้นทั้งหมดแล้ว');
  }
}

export function initSketchOverlayUI({ getControls, showToast } = {}) {
  configureSketchRuntime({ getControls, showToast });
  if (uiBound) return;
  uiBound = true;

  canvasEl = document.getElementById('sketch-canvas');
  if (canvasEl) {
    ctx = canvasEl.getContext('2d');
    canvasEl.addEventListener('pointerdown', onSketchPointerDown);
    canvasEl.addEventListener('pointermove', onSketchPointerMove);
    canvasEl.addEventListener('pointerup', onSketchPointerEnd);
    canvasEl.addEventListener('pointercancel', onSketchPointerEnd);
  }

  document.getElementById('btn-sketch-toggle')?.addEventListener('click', () => {
    toggleSketchMode({ notify: true });
  });

  document.querySelectorAll('[data-sketch-color]').forEach((btn) => {
    btn.addEventListener('click', () => {
      sketchState.color = btn.dataset.sketchColor;
      sketchState.eraser = false;
      syncSketchUI();
    });
  });

  document.querySelectorAll('[data-sketch-size]').forEach((btn) => {
    btn.addEventListener('click', () => {
      sketchState.size = Number(btn.dataset.sketchSize) || 4.5;
      syncSketchUI();
    });
  });

  document.getElementById('btn-sketch-eraser')?.addEventListener('click', () => {
    sketchState.eraser = !sketchState.eraser;
    syncSketchUI();
  });

  document.getElementById('btn-sketch-undo')?.addEventListener('click', () => {
    undoSketchStroke();
  });

  document.getElementById('btn-sketch-clear')?.addEventListener('click', () => {
    clearAllSketchStrokes(true);
  });

  document.getElementById('btn-sketch-visibility')?.addEventListener('click', () => {
    sketchState.visible = !sketchState.visible;
    redrawSketchCanvas();
    syncSketchUI();
  });

  document.getElementById('btn-sketch-done')?.addEventListener('click', () => {
    setSketchMode(false, { notify: true });
  });

  resizeHandler = () => redrawSketchCanvas();
  window.addEventListener('resize', resizeHandler);
  window.visualViewport?.addEventListener('resize', resizeHandler);

  redrawSketchCanvas();
  syncSketchUI();
}

export function disposeSketchOverlay() {
  if (resizeHandler) {
    window.removeEventListener('resize', resizeHandler);
    window.visualViewport?.removeEventListener('resize', resizeHandler);
    resizeHandler = null;
  }
  if (canvasEl) {
    canvasEl.removeEventListener('pointerdown', onSketchPointerDown);
    canvasEl.removeEventListener('pointermove', onSketchPointerMove);
    canvasEl.removeEventListener('pointerup', onSketchPointerEnd);
    canvasEl.removeEventListener('pointercancel', onSketchPointerEnd);
  }
  sketchState.active = false;
  sketchState.strokes = [];
  syncOrbitLock();
}
