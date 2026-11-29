export const state = {
  // Display & mode flags
  xrayMode: 'off', // 'off' | 'clothes' | 'body'
  xraySubbarOpen: false,
  xrayClothes: false, // kept in sync with xrayMode !== 'off' for backward compatibility
  clothesOpacity: 0.22,
  showInternalOrgans: false, // independent 3D internal organs switch (defaults OFF)
  xrayBodyGlass: false, // kept in sync with xrayMode === 'body'
  bodyGlassOpacity: 0.42,
  directOrganPick: false,
  activeHighlightedOrganIds: [],
  overlayMode: 'none', // 'none' | 'landmarks' | 'exam' | 'referred' | 'dermatomes'
  showLandmarks: false,
  showGuides: false,
  quizMode: false,

  // Clinical Overlays state
  examFilter: 'all', // 'all' | 'heart' | 'pulse' | 'tender'
  referredOrgan: 'heart', // 'heart' | 'gallbladder' | 'pancreas' | 'spleen' | 'kidney' | 'appendix'
  dermatomeFilter: 'all', // 'all' | 'C4' | 'T4' | 'T10' | 'L1' | 'L4' | 'S1'

  // Quiz & Study state
  quizType: 'direct', // 'direct' | 'vignette' | 'weak'
  quizCategory: 'all',
  quizScore: 0,
  quizStreak: 0,
  quizBestStreak: 0,
  quizAttempts: 0,
  quizHits: 0,
  quizTarget: null,
  studyStats: new Map(), // zoneId -> { attempts, wrongCount, correctCount, lastWrongAt }
  bookmarks: new Set(),  // Set<zoneId>

  // Calibration & proportion state
  presetKey: 'anime',
  yOffset: 0,
  torsoScale: 1.0,
  manualCalibMode: 'none', // 'none' | '2tap' | '4tap'
  manualCalibStep: 0,
  manualPoints: {
    neckY: null,
    xiphoidY: null,
    umbilicusY: null,
    pubisY: null,
  },
  hasManualCalib: false,

  // Model & skeleton state
  currentModelName: null,
  currentCalibKey: null,
  currentModelSource: 'demo', // 'demo' | 'local' | 'indexeddb' | 'online'
  currentModelFormat: 'demo', // 'demo' | 'glb' | 'pmx' | 'pmd'
  currentModelIsDemo: false,
  lightingProfile: 'pbr_glb', // 'pbr_glb' | 'anime_mmd'
  modelBounds: {
    minY: 0,
    maxY: 1.75,
    minX: -0.35,
    maxX: 0.35,
    minZ: -0.20,
    maxZ: 0.20,
    width: 0.70,
    height: 1.75,
    depth: 0.40,
    centerX: 0,
    centerY: 0.875,
    centerZ: 0,
  },
  hasSkeleton: false,
  validatedBoneCount: 0,
  joints: {},
  boneGroupMap: new Map(), // bone.uuid -> anatomical group string
  rigTopology: null,
  silhouetteProfile: null,
  zTorsoMid: 0,
  calibBadgeText: 'Ready',

  // Online Character Catalog & Offline Save Session state
  isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
  onlineActiveTab: 'ww',
  onlineIncludeSkins: true,
  onlineLoading: false,
  activeOnlineSession: null, // { item, displayName, calibKey, format, modelBuffer, resourceBaseUrl, resolvedTextureUrls, parsedTexturePaths }

  // Base anchors & live calibrated planes (normalized height = 1.75m)
  baseAnchors: null,
  anchors: {
    yHeadTop: 1.75,
    yChin: 1.505,
    yNeckBase: 1.425,
    yClavicle: 1.410,
    ySternalAngle: 1.366,
    yMidChest: 1.295,
    yXiphoid: 1.249,
    ySubcostal: 1.137,
    yUmbilicus: 1.093,
    yIntertubercular: 1.032,
    yPubis: 0.915,
    yCrotch: 0.875,
    yKnee: 0.505,
    yAnkle: 0.115,
    torsoSpan: 0.51,
    torsoHalfWidth: 0.132,
    shoulderHalfWidth: 0.165,
    zTorsoMid: 0,
  },

  // Mesh classification & layer overrides
  innerMeshes: [],
  outerMeshes: [],
  allMeshes: [],
  meshRoleAuto: new Map(),     // mesh.uuid -> 'inner' | 'outer'
  meshOverrides: new Map(),    // mesh.uuid -> 'auto' | 'inner' | 'outer' | 'hidden'
  meshDisplayNames: new Map(), // mesh.uuid -> { nameEn, rawName }
  outerOrigState: new Map(),   // material -> { transparent, opacity, depthWrite, visible, side }

  // Multi-material slot support (e.g., PMX single-SkinnedMesh with Material[])
  hasMultiMaterialSlots: false,
  materialRoleAuto: new Map(),      // Material -> 'inner' | 'outer'
  materialOverrides: new Map(),     // Material -> 'auto' | 'inner' | 'outer' | 'hidden'
  materialRoleEffective: new Map(), // Material -> 'inner' | 'outer' | 'hidden'
  materialSlotList: [],             // [{ index, mesh, material, name, nameEn, rawName, autoRole }]
  matOrigState: new Map(),          // Material -> { transparent, opacity, depthWrite, visible, side, alphaTest, isHiddenMorphOverlay, matcap, envMap, emissiveHex, emissiveIntensity }
  materialFixers: new Map(),        // Material -> { alphaMode: 'default' | 'cutout' | 'opaque', cleanHaze: boolean }
  exportUnlit: true,                // Unlit anime export (MeshBasicMaterial -> KHR_materials_unlit)
  exportMaxTextureSize: 1024,       // 1024 (default mobile/iPad) | 2048 (high detail)

  // Projected overlays cache
  landmarkMarkers: [],
  landmarksDirty: true,
  examMarkers: [],
  overlaysDirty: true,

  // Background Studio & Performance preferences
  bgTheme: 'obsidian_crimson',
  bgPattern: 'dots',
  bgPatternOpacity: 0.45,
  bgFloorStyle: 'rings', // 'rings' | 'grid' | 'minimal'
  bgSyncLights: true,
  bgCustomImageDataUrl: null,
  bgCustomImageName: null,
  bgCustomDim: 0.65,
  bgCustomBlur: 4,
  perfMode: 'auto', // 'lite' | 'auto' | 'high'
  isCameraDragging: false,
};
