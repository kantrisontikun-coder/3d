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
export let rimLight = null;
export let floorGroup = null;
export let guideGroup = null;
export let clinicalOverlayGroup = null;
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

const camAnim = {
  active: false,
  startTime: 0,
  duration: 420,
  fromPos: new THREE.Vector3(),
  toPos: new THREE.Vector3(),
  fromTarget: new THREE.Vector3(),
  toTarget: new THREE.Vector3(),
};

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

export function initScene(container) {
  scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x09090d, 0.062);

  camera = new THREE.PerspectiveCamera(38, window.innerWidth / window.innerHeight, 0.04, 40);
  camera.position.set(0, 1.08, 2.38);

  renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance',
  });
  applyPerformanceMode(state.perfMode);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  container.appendChild(renderer.domElement);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const roomEnv = new RoomEnvironment();
  scene.environment = pmrem.fromScene(roomEnv, 0.04).texture;
  roomEnv.dispose();
  pmrem.dispose();

  scene.add(new THREE.HemisphereLight(0xfafafa, 0x18181f, 0.92));

  const keyLight = new THREE.DirectionalLight(0xffffff, 1.32);
  keyLight.position.set(2.2, 3.8, 3.2);
  scene.add(keyLight);

  rimLight = new THREE.DirectionalLight(0xf43f5e, 0.65);
  rimLight.position.set(-2.4, 2.2, -2.8);
  scene.add(rimLight);

  const fillLight = new THREE.DirectionalLight(0xe0f2fe, 0.45);
  fillLight.position.set(-2.5, 1.6, 2.0);
  scene.add(fillLight);

  controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 1.02, 0);
  controls.enableDamping = true;
  controls.dampingFactor = 0.075;
  controls.minDistance = 0.34;
  controls.maxDistance = 5.4;
  controls.maxPolarAngle = Math.PI * 0.94;
  controls.update();

  const camStartPos = new THREE.Vector3();
  const camStartTarget = new THREE.Vector3();
  controls.addEventListener('start', () => {
    camAnim.active = false;
    camStartPos.copy(camera.position);
    camStartTarget.copy(controls.target);
  });
  controls.addEventListener('end', () => {
    if (
      camera.position.distanceToSquared(camStartPos) > 1e-6 ||
      controls.target.distanceToSquared(camStartTarget) > 1e-6
    ) {
      lastOrbitEndTime = performance.now();
    }
  });

  floorGroup = new THREE.Group();
  scene.add(floorGroup);
  updateFloorStage(state.bgFloorStyle, 0xf43f5e, 0x3f3f46);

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
}

export function applyPerformanceMode(mode) {
  state.perfMode = mode;
  document.documentElement.dataset.perf = mode;
  if (!renderer) return;
  const rawDpr = window.devicePixelRatio || 1;
  let targetDpr = Math.min(rawDpr, 1.6);
  if (mode === 'high') targetDpr = Math.min(rawDpr, 2);
  else if (mode === 'lite') targetDpr = 1;
  renderer.setPixelRatio(targetDpr);
  renderer.setSize(window.innerWidth, window.innerHeight);
  state.landmarksDirty = true;
  state.overlaysDirty = true;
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
}

function createProbeMarker(innerHex, outerHex, assignRipple) {
  const grp = new THREE.Group();
  grp.visible = false;

  const makeFlushMat = (color, opacity = 1) => new THREE.MeshBasicMaterial({
    color,
    transparent: opacity < 1,
    opacity,
    side: THREE.DoubleSide,
    depthTest: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const centerDot = new THREE.Mesh(new THREE.CircleGeometry(0.0036, 20), makeFlushMat(0xffffff, 0.98));
  centerDot.position.z = 0.0005;
  grp.add(centerDot);

  const innerRing = new THREE.Mesh(new THREE.RingGeometry(0.0052, 0.0086, 28), makeFlushMat(innerHex, 0.96));
  innerRing.position.z = 0.0003;
  grp.add(innerRing);

  const outerRing = new THREE.Mesh(new THREE.RingGeometry(0.0125, 0.0155, 36), makeFlushMat(outerHex, 0.9));
  outerRing.position.z = 0.0002;
  grp.add(outerRing);

  const ripple = new THREE.Mesh(new THREE.RingGeometry(0.016, 0.0195, 36), makeFlushMat(innerHex, 0.85));
  ripple.position.z = 0.0001;
  grp.add(ripple);

  assignRipple(ripple);
  return grp;
}

export function setProbeMarkerColor(innerHex) {
  if (!pinGroup || pinGroup.children.length < 4) return;
  pinGroup.children[1].material.color.setHex(innerHex);
  pinGroup.children[3].material.color.setHex(innerHex);
}

export function placeSurfaceMarker(worldPoint, worldNormal, { isHint = false } = {}) {
  const grp = isHint ? hintPinGroup : pinGroup;
  if (!grp) return;
  const n = worldNormal.clone().normalize();
  const pos = worldPoint.clone().addScaledVector(n, 0.003);
  grp.position.copy(pos);
  grp.lookAt(pos.clone().add(n));
  grp.visible = true;
  if (isHint) {
    hintPulseStartTime = performance.now();
  } else {
    pulseStartTime = performance.now();
  }
}

export function hideSurfaceMarkers() {
  if (pinGroup) pinGroup.visible = false;
  if (hintPinGroup) hintPinGroup.visible = false;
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
}

export function clearTempCalibRing() {
  if (tempCalibRing) {
    scene.remove(tempCalibRing);
    tempCalibRing.geometry?.dispose();
    tempCalibRing.material?.dispose();
    tempCalibRing = null;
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
}

export function setCameraPreset(preset) {
  if (!camera || !controls) return;
  const zMid = state.anchors?.zTorsoMid || 0;
  const target = new THREE.Vector3(0, 1.04, zMid);
  let pos;
  switch (preset) {
    case 'front':
      pos = new THREE.Vector3(0, 1.08, zMid + 2.38);
      break;
    case 'back':
      pos = new THREE.Vector3(0, 1.08, zMid - 2.38);
      break;
    case 'left':
      pos = new THREE.Vector3(2.35, 1.08, zMid);
      break;
    case 'right':
      pos = new THREE.Vector3(-2.35, 1.08, zMid);
      break;
    case 'head':
      target.set(0, 1.48, zMid);
      pos = new THREE.Vector3(0, 1.50, zMid + 0.85);
      break;
    case 'reset':
    default:
      target.set(0, 1.02, zMid);
      pos = new THREE.Vector3(0, 1.08, zMid + 2.38);
      break;
  }
  smoothCameraTo(pos, target, 400);
}

export function onResize() {
  if (!camera || !renderer) return;
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  state.landmarksDirty = true;
  state.overlaysDirty = true;
}

export function stepScene(now) {
  if (camAnim.active) {
    const rawT = Math.min(1, (now - camAnim.startTime) / camAnim.duration);
    const t = 1 - Math.pow(1 - rawT, 3);
    camera.position.lerpVectors(camAnim.fromPos, camAnim.toPos, t);
    controls.target.lerpVectors(camAnim.fromTarget, camAnim.toTarget, t);
    if (rawT >= 1) camAnim.active = false;
  }

  controls.update();

  if (pinGroup?.visible && rippleRingMesh) {
    const dt = ((now - pulseStartTime) * 0.001) % 1.45;
    const p = dt / 1.45;
    rippleRingMesh.scale.setScalar(1.0 + p * 2.1);
    rippleRingMesh.material.opacity = (1.0 - p) * 0.85;
  }

  if (hintPinGroup?.visible && hintRippleMesh) {
    const dt = ((now - hintPulseStartTime) * 0.001) % 1.25;
    const p = dt / 1.25;
    hintRippleMesh.scale.setScalar(1.0 + p * 2.3);
    hintRippleMesh.material.opacity = (1.0 - p) * 0.90;
  }

  const camMoved =
    lastCamPos.distanceToSquared(camera.position) > 1e-7 ||
    lastCamTarget.distanceToSquared(controls.target) > 1e-7;
  if (camMoved) {
    lastCamPos.copy(camera.position);
    lastCamTarget.copy(controls.target);
    state.landmarksDirty = true;
    state.overlaysDirty = true;
  }

  renderer.render(scene, camera);
}
