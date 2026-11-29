import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { state } from '../state.js';

export const TEXTURE_KEYS = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'emissiveMap',
  'aoMap',
  'alphaMap',
  'bumpMap',
  'displacementMap',
  'lightMap',
  'envMap',
  'specularMap',
  'specularIntensityMap',
  'specularColorMap',
  'clearcoatMap',
  'clearcoatRoughnessMap',
  'clearcoatNormalMap',
  'sheenColorMap',
  'sheenRoughnessMap',
  'transmissionMap',
  'thicknessMap',
  'iridescenceMap',
  'iridescenceThicknessMap',
  'anisotropyMap',
  'gradientMap',
  'matcap',
];

export let scene = null;
export let camera = null;
export let renderer = null;
export let controls = null;
export let hemiLight = null;
export let keyLight = null;
export let rimLight = null;
export let fillLight = null;
export let floorGroup = null;
export let guideGroup = null;
export let clinicalOverlayGroup = null;
export let organsGroup = null;
export let pinGroup = null;
export let hintPinGroup = null;
export let rippleRingMesh = null;
export let hintRippleMesh = null;
export let tempCalibRing = null;

let pulseStartTime = 0;
let hintPulseStartTime = 0;
let activeModelGroup = null;
let lastCamPos = new THREE.Vector3();
let lastCamTarget = new THREE.Vector3();
let lastOrbitEndTime = 0;
let onNeedsRenderCb = null;
let postRenderFrames = 0;
let dprRestoreTimer = null;

const PULSE_BURST_MS = 2400;

const camAnim = {
  active: false,
  startTime: 0,
  duration: 420,
  fromPos: new THREE.Vector3(),
  toPos: new THREE.Vector3(),
  fromTarget: new THREE.Vector3(),
  toTarget: new THREE.Vector3(),
};

export function setRequestRenderCallback(fn) {
  onNeedsRenderCb = fn;
}

export function requestRender(_reason = 'update') {
  if (onNeedsRenderCb) onNeedsRenderCb();
}

export function schedulePostTextureFrames(count = 2) {
  postRenderFrames = Math.max(postRenderFrames, count);
  requestRender('texture-settle');
}

export function disposeMaterialDeep(mat, disposedMats = null, disposedTex = null) {
  if (!mat) return;
  if (disposedMats) {
    if (disposedMats.has(mat)) return;
    disposedMats.add(mat);
  }
  for (const key of TEXTURE_KEYS) {
    const tex = mat[key];
    if (tex && typeof tex.dispose === 'function') {
      if (!disposedTex || !disposedTex.has(tex)) {
        disposedTex?.add(tex);
        tex.dispose();
      }
    }
  }
  if (typeof mat.dispose === 'function') {
    mat.dispose();
  }
}

export function clearGroupDeep(group) {
  if (!group) return;
  const disposedGeos = new Set();
  const disposedMats = new Set();
  const disposedTex = new Set();

  while (group.children.length > 0) {
    const ch = group.children[0];
    group.remove(ch);
    ch.traverse((obj) => {
      if (obj.isSkinnedMesh && obj.skeleton && typeof obj.skeleton.dispose === 'function') {
        obj.skeleton.dispose();
      }
      if (obj.geometry && !disposedGeos.has(obj.geometry)) {
        disposedGeos.add(obj.geometry);
        obj.geometry.dispose();
      }
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach((m) => disposeMaterialDeep(m, disposedMats, disposedTex));
      }
    });
  }
}

export function getActiveModelGroup() {
  return activeModelGroup;
}

export function setActiveModelGroup(grp) {
  activeModelGroup = grp;
}

export function getLastOrbitEndTime() {
  return lastOrbitEndTime;
}

/**
 * Applies crisp texture filtering & hardware Anisotropy while preserving Toon NearestFilter ramps.
 */
export function enhanceTextureSharpness(tex, { isToon = false, isColor = false } = {}) {
  if (!tex) return tex;
  if (isToon) {
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    tex.anisotropy = 1;
    tex.needsUpdate = true;
    return tex;
  }

  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }

  const maxAniso = renderer?.capabilities?.getMaxAnisotropy
    ? renderer.capabilities.getMaxAnisotropy()
    : 4;
  const cap = state.perfMode === 'lite' ? 4 : (state.perfMode === 'high' ? 16 : 8);
  tex.anisotropy = Math.max(1, Math.min(cap, maxAniso || 4));
  // Ensure mipmaps are actually generated (critical for TGALoader DataTextures & async PMX textures!)
  tex.generateMipmaps = true;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function getEffectiveDpr(mode, isDragging) {
  const rawDpr = window.devicePixelRatio || 1;
  if (mode === 'lite') {
    return isDragging ? 1.0 : Math.min(rawDpr, 1.25);
  }
  if (mode === 'high') {
    return isDragging ? Math.min(rawDpr, 1.75) : Math.min(rawDpr, 2.5);
  }
  // Balanced ('auto' default): sharp while still, fast during finger drag
  return isDragging ? Math.min(rawDpr, 1.25) : Math.min(rawDpr, 2.0);
}

function applyCurrentDpr() {
  if (!renderer) return;
  const targetDpr = getEffectiveDpr(state.perfMode || 'auto', state.isCameraDragging);
  if (Math.abs(renderer.getPixelRatio() - targetDpr) > 0.01) {
    renderer.setPixelRatio(targetDpr);
    renderer.setSize(window.innerWidth, window.innerHeight, false);
  }
}

export function applyLightingProfile(profile = 'pbr_glb') {
  state.lightingProfile = profile;
  if (!renderer || !hemiLight || !keyLight || !fillLight || !rimLight) return;

  if (profile === 'anime_mmd') {
    // Neutral ToneMapping + crisp key/hemi contrast reduces flat emissive haze on PMX textures
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1.02;
    hemiLight.color.setHex(0xffffff);
    hemiLight.groundColor.setHex(0xc8d0e0);
    hemiLight.intensity = 0.56;
    keyLight.color.setHex(0xffffff);
    keyLight.intensity = 1.04;
    fillLight.color.setHex(0xf8fafc);
    fillLight.intensity = 0.28;
    rimLight.intensity = 0.28;
  } else {
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1.04;
    hemiLight.color.setHex(0xfafafa);
    hemiLight.groundColor.setHex(0x18181f);
    hemiLight.intensity = 0.88;
    keyLight.color.setHex(0xffffff);
    keyLight.intensity = 1.26;
    fillLight.color.setHex(0xe0f2fe);
    fillLight.intensity = 0.42;
    rimLight.intensity = 0.62;
  }
  requestRender('lighting-profile');
}

export function initScene(container) {
  scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x09090d, 0.048);

  camera = new THREE.PerspectiveCamera(38, window.innerWidth / window.innerHeight, 0.04, 40);
  camera.position.set(0, 1.08, 2.60);

  renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance',
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  applyPerformanceMode(state.perfMode);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.04;
  container.appendChild(renderer.domElement);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const roomEnv = new RoomEnvironment();
  scene.environment = pmrem.fromScene(roomEnv, 0.04).texture;
  roomEnv.dispose();
  pmrem.dispose();

  hemiLight = new THREE.HemisphereLight(0xfafafa, 0x18181f, 0.88);
  scene.add(hemiLight);

  keyLight = new THREE.DirectionalLight(0xffffff, 1.26);
  keyLight.position.set(2.2, 3.8, 3.2);
  scene.add(keyLight);

  rimLight = new THREE.DirectionalLight(0xf43f5e, 0.62);
  rimLight.position.set(-2.4, 2.2, -2.8);
  scene.add(rimLight);

  fillLight = new THREE.DirectionalLight(0xe0f2fe, 0.42);
  fillLight.position.set(-2.5, 1.6, 2.0);
  scene.add(fillLight);

  controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 0.92, 0);
  controls.enableDamping = true;
  controls.dampingFactor = 0.075;
  controls.minDistance = 0.34;
  controls.maxDistance = 6.5;
  controls.maxPolarAngle = Math.PI * 0.94;
  controls.update();

  const camStartPos = new THREE.Vector3();
  const camStartTarget = new THREE.Vector3();
  controls.addEventListener('start', () => {
    camAnim.active = false;
    camStartPos.copy(camera.position);
    camStartTarget.copy(controls.target);
    clearTimeout(dprRestoreTimer);
    state.isCameraDragging = true;
    applyCurrentDpr();
    requestRender('orbit-start');
  });
  controls.addEventListener('change', () => {
    requestRender('orbit-change');
  });
  controls.addEventListener('end', () => {
    if (
      camera.position.distanceToSquared(camStartPos) > 1e-6 ||
      controls.target.distanceToSquared(camStartTarget) > 1e-6
    ) {
      lastOrbitEndTime = performance.now();
    }
    clearTimeout(dprRestoreTimer);
    dprRestoreTimer = setTimeout(() => {
      state.isCameraDragging = false;
      applyCurrentDpr();
      requestRender('dpr-settle');
    }, 160);
    requestRender('orbit-end');
  });

  floorGroup = new THREE.Group();
  scene.add(floorGroup);
  updateFloorStage(state.bgFloorStyle, 0xf43f5e, 0x3f3f46);

  organsGroup = new THREE.Group();
  organsGroup.visible = false;
  scene.add(organsGroup);

  pinGroup = createProbeMarker(0xf43f5e, 0xfda4af, (r) => { rippleRingMesh = r; });
  scene.add(pinGroup);

  hintPinGroup = createProbeMarker(0x10b981, 0x6ee7b7, (r) => { hintRippleMesh = r; });
  scene.add(hintPinGroup);

  guideGroup = new THREE.Group();
  guideGroup.visible = false;
  scene.add(guideGroup);

  clinicalOverlayGroup = new THREE.Group();
  clinicalOverlayGroup.visible = false;
  scene.add(clinicalOverlayGroup);

  lastCamPos.copy(camera.position);
  lastCamTarget.copy(controls.target);

  window.addEventListener('resize', onResize);
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', onResize);
  }
}

export function applyPerformanceMode(mode) {
  const validMode = (mode === 'lite' || mode === 'high' || mode === 'auto') ? mode : 'auto';
  state.perfMode = validMode;
  document.documentElement.dataset.perf = validMode;
  if (!renderer) return;

  const targetDpr = getEffectiveDpr(validMode, state.isCameraDragging);
  renderer.setPixelRatio(targetDpr);
  renderer.setSize(window.innerWidth, window.innerHeight);

  // Refresh texture anisotropy cap to match quality preset
  if (activeModelGroup) {
    const maxAniso = renderer.capabilities?.getMaxAnisotropy
      ? renderer.capabilities.getMaxAnisotropy()
      : 4;
    const cap = validMode === 'lite' ? 4 : (validMode === 'high' ? 16 : 8);
    const targetAniso = Math.max(1, Math.min(cap, maxAniso || 4));
    activeModelGroup.traverse((child) => {
      if (!child.isMesh || !child.material) return;
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      mats.forEach((m) => {
        if (!m) return;
        for (const k of TEXTURE_KEYS) {
          const t = m[k];
          if (t && k !== 'gradientMap' && t.anisotropy !== targetAniso) {
            t.anisotropy = targetAniso;
            t.needsUpdate = true;
          }
        }
      });
    });
  }

  state.landmarksDirty = true;
  state.overlaysDirty = true;
  requestRender('perf-mode');
}

export function updateFloorStage(style, primaryColor, secondaryColor) {
  if (!floorGroup) return;
  clearGroupDeep(floorGroup);

  if (style === 'minimal') {
    const discGeo = new THREE.CircleGeometry(0.42, 48);
    const discMat = new THREE.MeshBasicMaterial({
      color: primaryColor,
      transparent: true,
      opacity: 0.08,
      depthWrite: false,
    });
    const disc = new THREE.Mesh(discGeo, discMat);
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = 0.001;
    floorGroup.add(disc);
    requestRender('floor-stage');
    return;
  }

  if (style === 'grid') {
    const grid = new THREE.GridHelper(3.2, 20, primaryColor, secondaryColor);
    const mats = Array.isArray(grid.material) ? grid.material : [grid.material];
    mats.forEach((m, idx) => {
      m.transparent = true;
      m.opacity = idx === 0 ? 0.34 : 0.16;
      m.depthWrite = false;
    });
    grid.position.y = 0.001;
    floorGroup.add(grid);

    const centerRing = new THREE.Mesh(
      new THREE.RingGeometry(0.355, 0.362, 64),
      new THREE.MeshBasicMaterial({ color: primaryColor, transparent: true, opacity: 0.45, side: THREE.DoubleSide })
    );
    centerRing.rotation.x = -Math.PI / 2;
    centerRing.position.y = 0.002;
    floorGroup.add(centerRing);
    requestRender('floor-stage');
    return;
  }

  const rings = [
    { r: 0.36, color: primaryColor, op: 0.44 },
    { r: 0.78, color: secondaryColor, op: 0.22 },
    { r: 1.25, color: secondaryColor, op: 0.12 },
  ];
  rings.forEach(({ r, color, op }) => {
    const mesh = new THREE.Mesh(
      new THREE.RingGeometry(r - 0.003, r + 0.003, 64),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op, side: THREE.DoubleSide })
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = 0.001;
    floorGroup.add(mesh);
  });
  requestRender('floor-stage');
}

function createProbeMarker(innerHex, outerHex, assignRipple) {
  const grp = new THREE.Group();
  grp.visible = false;
  grp.renderOrder = 990;

  const makeFlushMat = (color, opacity = 1, depthTest = true) => new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    side: THREE.DoubleSide,
    depthTest,
    depthWrite: false,
    polygonOffset: depthTest,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });

  // Layer A: Surface-aligned flush outer rings (respect depth for natural 3D grounding)
  const outerRing = new THREE.Mesh(new THREE.RingGeometry(0.0125, 0.0158, 36), makeFlushMat(outerHex, 0.92, true));
  outerRing.position.z = 0.0002;
  outerRing.renderOrder = 990;
  grp.add(outerRing);

  const ripple = new THREE.Mesh(new THREE.RingGeometry(0.016, 0.0195, 36), makeFlushMat(innerHex, 0.85, true));
  ripple.position.z = 0.0001;
  ripple.renderOrder = 991;
  grp.add(ripple);

  // Layer B: Always-visible Anti-Sink Core & Ghost Halo (never buried under chest ornaments or layered clothes!)
  const ghostOuterRing = new THREE.Mesh(new THREE.RingGeometry(0.0125, 0.0155, 36), makeFlushMat(outerHex, 0.36, false));
  ghostOuterRing.position.z = 0.0003;
  ghostOuterRing.renderOrder = 997;
  grp.add(ghostOuterRing);

  const coreRing = new THREE.Mesh(new THREE.RingGeometry(0.0050, 0.0090, 28), makeFlushMat(innerHex, 0.96, false));
  coreRing.position.z = 0.0004;
  coreRing.renderOrder = 998;
  grp.add(coreRing);

  const centerDot = new THREE.Mesh(new THREE.CircleGeometry(0.0038, 20), makeFlushMat(0xffffff, 1.0, false));
  centerDot.position.z = 0.0006;
  centerDot.renderOrder = 999;
  grp.add(centerDot);

  grp.userData.parts = { centerDot, coreRing, outerRing, ghostOuterRing, ripple };
  assignRipple(ripple);
  return grp;
}

export function setProbeMarkerColor(innerHex) {
  const parts = pinGroup?.userData?.parts;
  if (!parts) return;
  parts.coreRing.material.color.setHex(innerHex);
  parts.ripple.material.color.setHex(innerHex);
  requestRender('marker-color');
}

export function placeSurfaceMarker(worldPoint, worldNormal, { isHint = false } = {}) {
  const grp = isHint ? hintPinGroup : pinGroup;
  if (!grp) return;
  const n = worldNormal.clone().normalize();
  const toCam = camera
    ? camera.position.clone().sub(worldPoint).normalize()
    : n.clone();
  if (n.dot(toCam) < 0) n.negate();

  // Offset gently along BOTH camera-facing surface normal and view-ray so pin stays crisp above ornaments/creases
  const pos = worldPoint.clone()
    .addScaledVector(n, 0.0035)
    .addScaledVector(toCam, 0.0045);
  grp.position.copy(pos);
  grp.lookAt(pos.clone().add(n));
  grp.visible = true;
  if (isHint) {
    hintPulseStartTime = performance.now();
  } else {
    pulseStartTime = performance.now();
  }
  requestRender('place-marker');
}

export function hideSurfaceMarkers() {
  if (pinGroup) pinGroup.visible = false;
  if (hintPinGroup) hintPinGroup.visible = false;
  requestRender('hide-markers');
}

export function showTempCalibRing(y, color = 0x38bdf8) {
  clearTempCalibRing();
  const a = state.anchors;
  const pts = [];
  for (let i = 0; i <= 48; i++) {
    const th = (i / 48) * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(th) * 0.14, y, a.zTorsoMid + Math.sin(th) * 0.10));
  }
  tempCalibRing = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(pts),
    new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.95 })
  );
  scene.add(tempCalibRing);
  requestRender('calib-ring');
}

export function clearTempCalibRing() {
  if (tempCalibRing) {
    scene.remove(tempCalibRing);
    tempCalibRing.geometry?.dispose();
    tempCalibRing.material?.dispose();
    tempCalibRing = null;
    requestRender('clear-calib-ring');
  }
}

export function smoothCameraTo(toPos, toTarget, duration = 420) {
  if (!camera || !controls) return;
  camAnim.fromPos.copy(camera.position);
  camAnim.toPos.copy(toPos);
  camAnim.fromTarget.copy(controls.target);
  camAnim.toTarget.copy(toTarget);
  camAnim.startTime = performance.now();
  camAnim.duration = duration;
  camAnim.active = true;
  requestRender('cam-anim');
}

/**
 * Samples actual visible geometry vertices to measure true visual bounds (including hats, ears, footwear)
 * with safe outlier clamping so stray particle/weapon bones don't distort framing.
 */
export function computeModelVisualBounds(modelGroup) {
  const zMid = state.anchors?.zTorsoMid ?? state.zTorsoMid ?? 0;
  const fallback = {
    minY: 0,
    maxY: 1.75,
    minX: -0.35,
    maxX: 0.35,
    minZ: zMid - 0.20,
    maxZ: zMid + 0.20,
    width: 0.70,
    height: 1.75,
    depth: 0.40,
    centerX: 0,
    centerY: 0.875,
    centerZ: zMid,
  };
  if (!modelGroup) {
    state.modelBounds = fallback;
    return fallback;
  }

  modelGroup.updateMatrixWorld(true);
  let totalVerts = 0;
  const meshes = [];
  modelGroup.traverse((c) => {
    if (c.isMesh && c.visible && c.geometry?.attributes?.position) {
      meshes.push(c);
      totalVerts += c.geometry.attributes.position.count;
    }
  });
  if (totalVerts === 0) {
    state.modelBounds = fallback;
    return fallback;
  }

  const stride = Math.max(1, Math.floor(totalVerts / 4500));
  const v = new THREE.Vector3();
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (const m of meshes) {
    const posAttr = m.geometry.attributes.position;
    const isSkinned = Boolean(m.isSkinnedMesh && typeof m.getVertexPosition === 'function');
    for (let i = 0; i < posAttr.count; i += stride) {
      if (isSkinned) m.getVertexPosition(i, v);
      else v.fromBufferAttribute(posAttr, i);
      v.applyMatrix4(m.matrixWorld);
      if (!Number.isFinite(v.x) || !Number.isFinite(v.y) || !Number.isFinite(v.z)) continue;
      // Soft outlier rejection for far-flung detached weapon/effect meshes
      if (v.y < -0.15 || v.y > 2.45 || Math.abs(v.x) > 1.25 || Math.abs(v.z - zMid) > 1.05) continue;
      if (v.x < minX) minX = v.x;
      if (v.x > maxX) maxX = v.x;
      if (v.y < minY) minY = v.y;
      if (v.y > maxY) maxY = v.y;
      if (v.z < minZ) minZ = v.z;
      if (v.z > maxZ) maxZ = v.z;
    }
  }

  if (!Number.isFinite(minY) || !Number.isFinite(maxY)) {
    state.modelBounds = fallback;
    return fallback;
  }

  // Ensure feet & top of head are always generously framed
  minY = THREE.MathUtils.clamp(minY, -0.05, 0.12);
  maxY = THREE.MathUtils.clamp(Math.max(maxY, state.anchors?.yHeadTop || 1.75), 1.70, 2.35);
  minX = THREE.MathUtils.clamp(minX, -1.05, -0.18);
  maxX = THREE.MathUtils.clamp(maxX, 0.18, 1.05);
  minZ = THREE.MathUtils.clamp(minZ, zMid - 0.85, zMid - 0.12);
  maxZ = THREE.MathUtils.clamp(maxZ, zMid + 0.12, zMid + 0.85);

  const bounds = {
    minX,
    maxX,
    minY,
    maxY,
    minZ,
    maxZ,
    width: Math.max(0.42, maxX - minX),
    height: Math.max(1.55, maxY - minY),
    depth: Math.max(0.28, maxZ - minZ),
    centerX: (minX + maxX) * 0.5,
    centerY: (minY + maxY) * 0.5,
    centerZ: (minZ + maxZ) * 0.5,
  };
  state.modelBounds = bounds;
  return bounds;
}

function getSafeViewportInsets() {
  const vw = window.innerWidth || 360;
  const vh = window.visualViewport?.height || window.innerHeight || 640;

  const topHeader = document.querySelector('.top-header');
  const bottomLeft = document.querySelector('.bottom-left-wrap');
  const bottomRight = document.querySelector('.bottom-right-wrap');
  const camStrip = document.querySelector('.cam-strip');

  const topBottom = topHeader?.getBoundingClientRect().bottom || 54;
  const blTop = bottomLeft?.getBoundingClientRect().top || vh - 46;
  const brTop = bottomRight?.getBoundingClientRect().top || vh - 46;
  const csRect = camStrip?.getBoundingClientRect();

  const topPad = Math.max(54, Math.min(vh * 0.25, topBottom + 10));
  const bottomPad = Math.max(46, Math.min(vh * 0.22, (vh - Math.min(blTop, brTop)) + 12));
  const rightPad = (vw <= 600 && csRect && csRect.width > 0) ? (vw - csRect.left + 8) : 16;
  const leftPad = 14;

  return { vw, vh, topPad, bottomPad, leftPad, rightPad };
}

/**
 * Frames full character from head crest/hat to feet inside visible safe area between Top Bar & Bottom Pills.
 */
export function frameCameraToModel(preset = 'front', { animate = true } = {}) {
  if (!camera || !controls) return;

  const b = state.modelBounds || computeModelVisualBounds(activeModelGroup);
  const { vw, vh, topPad, bottomPad, leftPad, rightPad } = getSafeViewportInsets();

  const usableH = THREE.MathUtils.clamp((vh - topPad - bottomPad) / vh, 0.45, 0.90);
  const usableW = THREE.MathUtils.clamp((vw - leftPad - rightPad) / vw, 0.55, 0.95);

  const vFov = THREE.MathUtils.degToRad(camera.fov);
  const tanHalfV = Math.tan(vFov * 0.5);
  const tanHalfH = tanHalfV * (camera.aspect || (vw / vh));

  const isSideView = preset === 'left' || preset === 'right';
  const spanHoriz = isSideView ? b.depth : b.width;
  const spanDepth = isSideView ? b.width : b.depth;

  const distV = (b.height * 0.5) / (tanHalfV * usableH * 0.92);
  const distH = (spanHoriz * 0.5) / (tanHalfH * usableW * 0.88);
  const dist = THREE.MathUtils.clamp(Math.max(distV, distH) + spanDepth * 0.42, 1.55, 5.4);

  // Shift camera target asymmetrically so the full body centers cleanly inside the safe viewport band
  const asymShiftY = ((topPad - bottomPad) / vh) * dist * tanHalfV;
  const asymShiftHoriz = ((rightPad - leftPad) / vw) * dist * tanHalfH * 0.45;

  const target = new THREE.Vector3(b.centerX, b.centerY + asymShiftY, b.centerZ);
  let pos;

  switch (preset) {
    case 'back':
      target.x -= asymShiftHoriz;
      pos = new THREE.Vector3(target.x, b.centerY + 0.04 + asymShiftY, b.centerZ - dist);
      break;
    case 'left':
      target.z -= asymShiftHoriz;
      pos = new THREE.Vector3(b.centerX + dist, b.centerY + 0.04 + asymShiftY, target.z);
      break;
    case 'right':
      target.z += asymShiftHoriz;
      pos = new THREE.Vector3(b.centerX - dist, b.centerY + 0.04 + asymShiftY, target.z);
      break;
    case 'head': {
      const yHead = THREE.MathUtils.lerp(state.anchors?.yNeckBase || 1.42, b.maxY, 0.56);
      target.set(b.centerX, yHead, b.centerZ);
      pos = new THREE.Vector3(b.centerX, yHead + 0.02, b.centerZ + 0.88);
      break;
    }
    case 'front':
    case 'reset':
    default:
      target.x += asymShiftHoriz;
      pos = new THREE.Vector3(target.x, b.centerY + 0.04 + asymShiftY, b.centerZ + dist);
      break;
  }

  controls.maxDistance = Math.max(6.5, dist * 1.9);

  if (animate) {
    smoothCameraTo(pos, target, 400);
  } else {
    camAnim.active = false;
    camera.position.copy(pos);
    controls.target.copy(target);
    controls.update();
    lastCamPos.copy(camera.position);
    lastCamTarget.copy(controls.target);
    state.landmarksDirty = true;
    state.overlaysDirty = true;
    requestRender('frame-instant');
  }
}

export function setCameraPreset(preset) {
  frameCameraToModel(preset || 'front', { animate: true });
}

export function onResize() {
  if (!camera || !renderer) return;
  const h = window.visualViewport?.height || window.innerHeight;
  const w = window.innerWidth;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  applyCurrentDpr();
  renderer.setSize(w, h);
  state.landmarksDirty = true;
  state.overlaysDirty = true;
  requestRender('resize');
}

export function stepScene(now) {
  let needsMoreFrames = false;

  if (camAnim.active) {
    const rawT = Math.min(1, (now - camAnim.startTime) / camAnim.duration);
    const t = 1 - Math.pow(1 - rawT, 3);
    camera.position.lerpVectors(camAnim.fromPos, camAnim.toPos, t);
    controls.target.lerpVectors(camAnim.fromTarget, camAnim.toTarget, t);
    if (rawT >= 1) camAnim.active = false;
    else needsMoreFrames = true;
  }

  controls.update();

  if (pinGroup?.visible && rippleRingMesh) {
    const elapsed = now - pulseStartTime;
    if (elapsed < PULSE_BURST_MS) {
      const p = (elapsed * 0.001 / 1.2) % 1;
      rippleRingMesh.scale.setScalar(1.0 + p * 2.1);
      rippleRingMesh.material.opacity = (1.0 - p) * 0.85;
      needsMoreFrames = true;
    } else {
      rippleRingMesh.scale.setScalar(1.05);
      rippleRingMesh.material.opacity = 0.45;
    }
  }

  if (hintPinGroup?.visible && hintRippleMesh) {
    const elapsed = now - hintPulseStartTime;
    if (elapsed < PULSE_BURST_MS) {
      const p = (elapsed * 0.001 / 1.1) % 1;
      hintRippleMesh.scale.setScalar(1.0 + p * 2.3);
      hintRippleMesh.material.opacity = (1.0 - p) * 0.90;
      needsMoreFrames = true;
    } else {
      hintRippleMesh.scale.setScalar(1.08);
      hintRippleMesh.material.opacity = 0.50;
    }
  }

  const camMoved =
    lastCamPos.distanceToSquared(camera.position) > 1e-7 ||
    lastCamTarget.distanceToSquared(controls.target) > 1e-7;
  if (camMoved || state.isCameraDragging) {
    lastCamPos.copy(camera.position);
    lastCamTarget.copy(controls.target);
    state.landmarksDirty = true;
    state.overlaysDirty = true;
    if (camMoved) needsMoreFrames = true;
  }

  if (postRenderFrames > 0) {
    postRenderFrames -= 1;
    needsMoreFrames = true;
  }

  renderer.render(scene, camera);
  return { needsMoreFrames };
}
