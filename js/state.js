export const state = {
  // Display & mode flags (.glb only)
  xrayClothes: false,
  xrayHair: false,
  clothesOpacity: 0.22,
  matteClayMode: false,
  matteClayScope: 'body_keep_face', // 'body_keep_face' | 'clothes_only'
  overlayMode: 'none', // 'none' | 'landmarks' | 'exam' | 'referred' | 'dermatomes'
  showLandmarks: false,
  showGuides: false,
  quizMode: false,

  // Clinical Overlays state
  examFilter: 'all', // 'all' | 'heart' | 'pulse' | 'tender'
  referredOrgan: 'cardiac', // 'cardiac' | 'gallbladder' | 'appendix' | 'renal' | 'diaphragm' | 'pancreas'
  dermatomeFilter: 'all', // 'all' | 'C4' | 'T4' | 'T6' | 'T10' | 'L1' | 'L3' | 'arm'
  abdomenMapStyle: '9regions', // '9regions' | '4quadrants'
  showClinicalLandmarks: false,
  clinicalLandmarkFilter: 'all', // 'all' | 'cardiac' | 'pulse' | 'procedure'

  // Quiz & Study state
  quizDirection: 'find_on_model', // 'find_on_model' | 'point_to_name' | 'bell_ringer'
  quizType: 'direct', // 'direct' | 'vignette' | 'referred_case' | 'weak' | 'due_today'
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
  manualCalibMode: 'none', // 'none' | '2tap' | '4tap' | '7tap'
  manualCalibStep: 0,
  manualPoints: {
    neckY: null,
    xiphoidY: null,
    umbilicusY: null,
    pubisY: null,
    nasionY: null,
    acromionX: null,
    patellaY: null,
  },
  hasManualCalib: false,
  wizardVerified: false,

  // Model & skeleton state
  currentModelName: null,
  currentCalibKey: null,
  currentModelSource: 'demo', // 'demo' | 'local' | 'indexeddb'
  currentModelIsDemo: false,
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
  precisionAnchors: null,
  zTorsoMid: 0,
  calibBadgeText: 'Ready',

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
  hairMeshes: [],
  outerMeshes: [],
  allMeshes: [],
  meshRoleAuto: new Map(),        // mesh.uuid -> 'inner' | 'hair' | 'outer' | 'auto'
  meshOverrides: new Map(),       // mesh.uuid -> 'auto' | 'inner' | 'hair' | 'outer' | 'hidden'
  meshLayerKey: new Map(),        // mesh.uuid -> deterministic persistence key
  meshOrigRenderOrder: new Map(), // mesh.uuid -> originalRenderOrder
  meshDisplayNames: new Map(),    // mesh.uuid -> { nameEn, rawName }
  outerOrigState: new Map(),      // material -> { originalTransparent, originalOpacity, originalDepthWrite, originalRenderOrder, originalAlphaTest, originalVisible, originalSide }

  // Multi-material slot support (for GLB meshes containing Material[])
  hasMultiMaterialSlots: false,
  materialRoleAuto: new Map(),      // Material -> 'inner' | 'hair' | 'outer' | 'auto'
  materialOverrides: new Map(),     // Material -> 'auto' | 'inner' | 'hair' | 'outer' | 'hidden'
  materialRoleEffective: new Map(), // Material -> 'inner' | 'hair' | 'outer' | 'auto' | 'hidden'
  materialSlotList: [],             // [{ index, meshIndex, layerKey, mesh, material, name, nameEn, rawName, autoRole }]
  matOrigState: new Map(),          // Material -> { originalTransparent, originalOpacity, originalDepthWrite, originalRenderOrder, originalAlphaTest, originalVisible, originalSide }

  // Projected overlays cache
  landmarkMarkers: [],
  landmarksDirty: true,
  overlayMarkers: [],
  overlaysDirty: true,

  // Dark Background Studio & Performance state
  bgTheme: 'obsidian_crimson',
  bgPattern: 'dots',
  bgPatternOpacity: 0.45,
  bgFloorStyle: 'rings',
  bgSyncLights: true,
  bgCustomDataUrl: null,
  bgCustomName: '',
  bgCustomDim: 0.65,
  bgCustomBlur: 4,
  perfMode: 'auto', // 'lite' | 'auto' | 'high'
  isCameraDragging: false,
};
