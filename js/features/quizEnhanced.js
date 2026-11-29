import { ANATOMY_ZONES } from '../data/anatomyZones.js';

export const MASTERY_TIERS = {
  mastered: {
    id: 'mastered',
    label: 'แม่น (≥80%)',
    color: '#10b981',
    hex: 0x10b981,
  },
  learning: {
    id: 'learning',
    label: 'พอใช้ (50–79%)',
    color: '#f59e0b',
    hex: 0xf59e0b,
  },
  weak: {
    id: 'weak',
    label: 'จุดอ่อน (<50%)',
    color: '#f43f5e',
    hex: 0xf43f5e,
  },
  unseen: {
    id: 'unseen',
    label: 'ยังไม่เคยทำ',
    color: '#71717a',
    hex: 0x71717a,
  },
};

export const CLINICAL_QUIZ_TARGETS = [
  { id: 'cq_aortic', zone: 'heart_aortic', cat: 'thorax', ask: 'Aortic Valve Area (2nd Right ICS — จุดฟังลิ้นเอออร์ติก)', radius: 0.075 },
  { id: 'cq_pulmonic', zone: 'heart_pulmonic', cat: 'thorax', ask: 'Pulmonic Valve Area (2nd Left ICS — จุดฟังลิ้นพัลโมนิก)', radius: 0.075 },
  { id: 'cq_tricuspid', zone: 'heart_tricuspid', cat: 'thorax', ask: 'Tricuspid Valve Area (4th–5th Left ICS — ลิ้นไตรคัสปิด)', radius: 0.075 },
  { id: 'cq_mitral', zone: 'heart_mitral', cat: 'thorax', ask: 'Mitral Valve Area / PMI (5th Left ICS, MCL — ยอดหัวใจ)', radius: 0.08 },
  { id: 'cq_carotid', zone: 'neck_carotid', cat: 'neck', ask: 'Carotid Pulse (จุดคลำชีพจรคอ ขอบหน้า SCM)', radius: 0.08 },
  { id: 'cq_brachial', zone: 'cubital_fossa', cat: 'upper_limb', ask: 'Brachial Pulse (จุดคลำชีพจรข้อพับแขน)', radius: 0.085 },
  { id: 'cq_radial', zone: 'wrist_hand', cat: 'upper_limb', ask: 'Radial Pulse (จุดคลำชีพจรข้อมือฝั่งนิ้วโป้ง)', radius: 0.085 },
  { id: 'cq_femoral', zone: 'inguinal_femoral', cat: 'lower_limb', ask: 'Femoral Pulse (จุดคลำชีพจรขาหนีบ Mid-Inguinal)', radius: 0.085 },
  { id: 'cq_deltoid', zone: 'shoulder_deltoid', cat: 'upper_limb', ask: 'Deltoid IM Site (จุดฉีดยาต้นแขน ใต้ Acromion 2–3 นิ้ว)', radius: 0.09 },
  { id: 'cq_mcburney', zone: 'right_iliac', cat: 'abdomen', ask: "McBurney's Point (จุดกดเจ็บไส้ติ่ง RLQ)", radius: 0.085 },
];

/**
 * Classifies a zone's quiz record into Mastery Heatmap tiers:
 * - mastered (green): accuracy >= 80%
 * - learning (yellow): accuracy 50%..79%
 * - weak (red): accuracy < 50% (or frequent mistakes)
 * - unseen (gray): never attempted
 */
export function classifyMasteryTier(stat) {
  if (!stat) {
    return { tier: MASTERY_TIERS.unseen, accuracy: null, attempts: 0 };
  }
  const correct = Math.max(0, Number(stat.correctCount ?? stat.correct ?? 0));
  const wrong = Math.max(0, Number(stat.wrongCount ?? stat.wrong ?? 0));
  const attempts = Math.max(correct + wrong, Number(stat.attempts ?? 0));

  if (attempts === 0) {
    return { tier: MASTERY_TIERS.unseen, accuracy: null, attempts: 0 };
  }

  const accuracy = Math.round((correct / attempts) * 100);
  if (accuracy >= 80) {
    return { tier: MASTERY_TIERS.mastered, accuracy, attempts };
  }
  if (accuracy >= 50) {
    return { tier: MASTERY_TIERS.learning, accuracy, attempts };
  }
  return { tier: MASTERY_TIERS.weak, accuracy, attempts };
}

/**
 * Pure immutable stat updater tracking correctCount, wrongCount, attempts, lastSeen, lastWrongAt.
 */
export function updateZoneMasteryStat(prevStat, zoneId, isCorrect, now = Date.now()) {
  const base = prevStat || {
    zoneId,
    attempts: 0,
    correctCount: 0,
    wrongCount: 0,
    lastWrongAt: 0,
    lastSeen: 0,
  };
  const nextCorrect = (base.correctCount || 0) + (isCorrect ? 1 : 0);
  const nextWrong = (base.wrongCount || 0) + (isCorrect ? 0 : 1);
  return {
    zoneId,
    attempts: Math.max((base.attempts || 0) + 1, nextCorrect + nextWrong),
    correctCount: nextCorrect,
    wrongCount: nextWrong,
    lastWrongAt: isCorrect ? (base.lastWrongAt || 0) : now,
    lastSeen: now,
  };
}

/**
 * Evaluates a "Find on Model" (Name-to-Point) tap against target zone ID and/or 3D radius tolerance.
 */
export function evaluateFindOnModelAttempt({
  targetZoneId,
  tappedZoneId,
  targetPoint = null,
  tappedPoint = null,
  toleranceRadius = 0.075,
}) {
  if (targetZoneId && tappedZoneId && tappedZoneId === targetZoneId) {
    return { isCorrect: true, reason: 'zone_exact', distance: 0 };
  }

  if (targetPoint && tappedPoint) {
    const dx = (tappedPoint.x || 0) - (targetPoint.x || 0);
    const dy = (tappedPoint.y || 0) - (targetPoint.y || 0);
    const dz = (tappedPoint.z || 0) - (targetPoint.z || 0);
    const dist = Math.hypot(dx, dy, dz);
    if (Number.isFinite(dist) && dist <= toleranceRadius) {
      return { isCorrect: true, reason: 'radius_hit', distance: dist };
    }
    return { isCorrect: false, reason: 'miss', distance: dist };
  }

  return { isCorrect: false, reason: 'zone_mismatch', distance: null };
}

/**
 * Builds 4 multiple-choice options for Point-to-Name ("ชี้จุด -> ทายชื่อ") mode.
 * Prioritizes distractors from the same anatomical category for realistic clinical challenge.
 */
export function buildPointToNameChoices(targetZoneId, zones = ANATOMY_ZONES, count = 4, rng = Math.random) {
  const target = zones[targetZoneId];
  if (!target) return [];

  const sameCat = [];
  const otherCat = [];
  for (const [id, z] of Object.entries(zones)) {
    if (id === targetZoneId) continue;
    if (z.cat === target.cat) sameCat.push(id);
    else otherCat.push(id);
  }

  const shuffle = (arr) => {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  };

  const picked = [targetZoneId];
  for (const id of [...shuffle(sameCat), ...shuffle(otherCat)]) {
    if (picked.length >= count) break;
    picked.push(id);
  }

  return shuffle(picked).map((id) => ({
    zoneId: id,
    th: zones[id].th,
    en: zones[id].en,
    isCorrect: id === targetZoneId,
  }));
}

/**
 * Returns zones sorted by weakest mastery first (wrongCount > 0 or accuracy < 80%).
 */
export function buildWeakSpotZoneIds(studyStats, zones = ANATOMY_ZONES, category = 'all') {
  const entries = [];
  const iter = studyStats instanceof Map
    ? Array.from(studyStats.entries())
    : Object.entries(studyStats || {});

  for (const [zoneId, st] of iter) {
    const z = zones[zoneId];
    if (!z) continue;
    if (category !== 'all' && z.cat !== category) continue;
    const wrong = Number(st?.wrongCount || 0);
    const { tier, accuracy } = classifyMasteryTier(st);
    if (wrong > 0 || tier.id === 'weak') {
      entries.push({
        zoneId,
        wrong,
        accuracy: accuracy ?? 0,
        lastWrongAt: Number(st?.lastWrongAt || 0),
      });
    }
  }

  entries.sort((a, b) => a.accuracy - b.accuracy || b.wrong - a.wrong || b.lastWrongAt - a.lastWrongAt);
  return entries.map((e) => e.zoneId);
}

/**
 * Summarizes overall mastery counts across all zones for Mastery Heatmap UI & legend.
 */
export function summarizeMasteryHeatmap(studyStats, zones = ANATOMY_ZONES) {
  const counts = { mastered: 0, learning: 0, weak: 0, unseen: 0 };
  const items = [];

  for (const [zoneId, z] of Object.entries(zones)) {
    const stat = studyStats instanceof Map ? studyStats.get(zoneId) : studyStats?.[zoneId];
    const res = classifyMasteryTier(stat);
    counts[res.tier.id] += 1;
    items.push({
      zoneId,
      z,
      tier: res.tier,
      accuracy: res.accuracy,
      attempts: res.attempts,
    });
  }

  return { counts, items };
}

/**
 * Creates the 3D Mastery Heatmap builder compatible with `registerHeatmapLayerBuilder`
 * in js/features/clinicalOverlay.js.
 */
export function createMasteryHeatmapBuilder({
  getStudyStats,
  resolveZone3DPoint,
  placeSurfaceMarker,
  smoothCameraTo,
  showInfoCard,
  showToast,
}) {
  return ({ group, addSurfacePinMesh, createFeaturePin }) => {
    const stats = getStudyStats ? getStudyStats() : new Map();
    const { items } = summarizeMasteryHeatmap(stats);

    // Show all attempted zones first, plus representative unseen zones if few attempted
    const attempted = items.filter((it) => it.attempts > 0);
    const displayList = attempted.length > 0
      ? items
      : items.filter((_, idx) => idx % 2 === 0);

    for (const item of displayList) {
      const resolved = resolveZone3DPoint(item.zoneId);
      if (!resolved) continue;

      const radius = item.tier.id === 'weak' ? 0.020 : item.tier.id === 'unseen' ? 0.010 : 0.015;
      addSurfacePinMesh(group, resolved.point, resolved.normal, item.tier.hex, radius);

      // Only attach 2D clickable label pins for attempted zones (keeps screen uncluttered while showing 3D dots for all!)
      if (item.attempts > 0) {
        const pctTag = `${item.accuracy}%`;
        const isBack = item.z.view === 'back';
        createFeaturePin({
          label: `${item.z.th.slice(0, 14)} (${pctTag})`,
          color: item.tier.color,
          pos3D: resolved.point,
          isFront: !isBack,
          side: item.z.view === 'left' ? 'left' : (isBack ? 'back' : 'front'),
          onClick: () => {
            placeSurfaceMarker(resolved.point, resolved.normal);
            smoothCameraTo(resolved.cameraPos, resolved.cameraTarget, 440);
            showInfoCard(
              item.zoneId,
              {
                zone: item.zoneId,
                orientText: resolved.orientText,
                sideLabel: resolved.sideLabel,
              },
              `Mastery ${pctTag} (${item.attempts} ครั้ง)`
            );
            if (showToast) {
              showToast(`${item.z.th}: แม่นยำ ${pctTag} (${item.tier.label})`);
            }
          },
        });
      }
    }
  };
}
