import { state } from '../state.js';
import { resolveSmartZone3DPoint } from './precisionAnchors.js';

/**
 * 6 Classic Visceral-Somatic Referred Pain Patterns (Clinical Reasoning v3.0).
 * Coordinates are anchored strictly to live Calibration Anchors + Silhouette Profile
 * (and Bone-Anchored Limbs / Pin Overrides via `resolveSmartZone3DPoint`).
 */
export const REFERRED_PAIN_PATTERNS = {
  cardiac: {
    id: 'cardiac',
    shortLabel: 'หัวใจ / Angina',
    name: 'Cardiac / Angina Pectoris — อาการปวดร้าวจากหัวใจขาดเลือด',
    spinalLevel: 'T1–T5 (Sympathetic Cardiac Afferents) ± C3–C4 / C8–T1',
    color: '#f43f5e',
    hex: 0xf43f5e,
    primaryLabel: 'กลางอกหลังกระดูกสันอก (Retrosternal / Substernal)',
    referredLabels: ['ไหล่ซ้าย (Left Shoulder)', 'ต้นแขน/ปลายแขนซ้ายด้านใน (C8–T1)', 'ขากรรไกรล่าง/คอ (Jaw/Neck)'],
    mechanism:
      'Visceral-Somatic Convergence: เส้นใยรับความเจ็บปวดจากกล้ามเนื้อหัวใจ (Visceral afferents) วิ่งตามเส้นประสาท Sympathetic เข้าสู่ Dorsal Horn ระดับไขสันหลัง T1–T5 ร่วมกับเส้นประสาทผิวหนัง (Somatic afferents) ของหน้าอก ไหล่ซ้าย และแขนซ้ายด้านใน (T1/C8) ทำให้สมองแปลผลว่าปวดร้าวไปตามแนวเหล่านั้น',
    pearl:
      'ปวดแน่นหน้าอกเหมือนมีของหนักทับ (Levine\'s sign) ร้าวขึ้นกราม ไหล่ซ้าย หรือแขนซ้ายด้านใน มักสัมพันธ์กับ Acute Coronary Syndrome (ACS) — ในผู้ป่วยเบาหวานหรือผู้สูงอายุอาจมาด้วยจุกลิ้นปี่หรือเหนื่อยแทน (Silent MI)',
    primaryZone: 'sternal_angle',
    sites: [
      { id: 'cardiac_primary', label: 'ปวดหลัก: กลางอก', role: 'primary', anchor: 'chest_center', side: 'front', radius: 0.042 },
      { id: 'cardiac_lshoulder', label: 'ร้าว: ไหล่ซ้าย', role: 'referred', zoneId: 'shoulder_deltoid', side: 'front', radius: 0.032 },
      { id: 'cardiac_larm', label: 'ร้าว: แขนซ้ายด้านใน (T1/C8)', role: 'referred', zoneId: 'upper_arm_ant', side: 'front', radius: 0.028 },
      { id: 'cardiac_jaw', label: 'ร้าว: กราม/ลำคอ', role: 'referred', zoneId: 'face_mandible', side: 'front', radius: 0.026 },
    ],
  },

  gallbladder: {
    id: 'gallbladder',
    shortLabel: 'ถุงน้ำดี / ตับ',
    name: 'Gallbladder / Biliary Colic — อาการปวดร้าวจากถุงน้ำดีและทางเดินน้ำดี',
    spinalLevel: 'T7–T9 (Greater Splanchnic) + Phrenic Nerve (C3–C5)',
    color: '#f59e0b',
    hex: 0xf59e0b,
    primaryLabel: 'ชายโครงขวา (RUQ / Murphy\'s Area) และลิ้นปี่',
    referredLabels: ['มุมล่างสะบักขวา (Right Infrascapular — Boas\' Sign)', 'ยอดไหล่ขวา (C4 / Phrenic)'],
    mechanism:
      'Visceral-Somatic Convergence: ความเจ็บปวดจากถุงน้ำดีส่งผ่าน Celiac plexus และ Greater splanchnic nerve เข้าสู่ไขสันหลังระดับ T7–T9 จึงร้าวทะลุไปมุมล่างสะบักขวา (Boas\' sign) และหากการอักเสบระคายเคืองใต้กะบังลมขวา จะส่งสัญญาณผ่าน Phrenic nerve (C3–C5) ทำให้ปวดร้าวขึ้นยอดไหล่ขวา (Dermatome C4)',
    pearl:
      'ปวดจุกชายโครงขวาหลังกินอาหารมัน ร้าวไปสะบักขวาหรือไหล่ขวา ร่วมกับ Murphy\'s sign ให้ผลบวก เป็นภาพจำคลาสสิกของ Acute Cholecystitis',
    primaryZone: 'right_hypochondriac',
    sites: [
      { id: 'gb_primary', label: 'ปวดหลัก: ชายโครงขวา (RUQ)', role: 'primary', zoneId: 'right_hypochondriac', side: 'front', radius: 0.038 },
      { id: 'gb_epigastric', label: 'ร่วมกับ: ลิ้นปี่', role: 'referred', zoneId: 'epigastric', side: 'front', radius: 0.028 },
      { id: 'gb_scapula', label: 'ร้าว: มุมสะบักขวา (Boas)', role: 'referred', anchor: 'right_scapula_inf', side: 'back', radius: 0.034 },
      { id: 'gb_rshoulder', label: 'ร้าว: ไหล่ขวา (C4 Phrenic)', role: 'referred', anchor: 'right_shoulder_top', side: 'front', radius: 0.028 },
    ],
  },

  appendix: {
    id: 'appendix',
    shortLabel: 'ไส้ติ่ง (T10→RLQ)',
    name: 'Acute Appendicitis — ปวดรอบสะดือ (T10) ย้ายลงขวาล่าง (McBurney)',
    spinalLevel: 'ระยะแรก: T10 (Visceral Midgut) → ระยะหลัง: T12–L1 (Parietal Peritoneum)',
    color: '#10b981',
    hex: 0x10b981,
    primaryLabel: 'ระยะแรก: ปวดตื้อรอบสะดือ (Periumbilical / T10)',
    referredLabels: ['ระยะหลัง: ย้ายลงขวาล่างชัดเจนที่ McBurney\'s Point (RLQ)'],
    mechanism:
      'Visceral-to-Somatic Migration: ไส้ติ่งเจริญมาจาก Midgut ในระยะตัวอ่อน เมื่ออุดตันระยะแรกสัญญาณ Visceral pain ส่งเข้าไขสันหลัง T10 จึงปวดตื้อไม่ชัดรอบสะดือ ต่อมาเมื่อการอักเสบทะลุถึงเยื่อบุช่องท้องชั้นนอก (Parietal peritoneum) เส้นประสาท Somatic ระดับ T12–L1 จะถูกกระตุ้น ทำให้ปวดแปลบเฉพาะจุดที่ RLQ / McBurney\'s point',
    pearl:
      'ลักษณะ "Migration of pain" จากรอบสะดือย้ายลง RLQ เป็นเกณฑ์สำคัญใน Alvarado Score ร่วมกับ Rebound tenderness และ Rovsing\'s sign',
    primaryZone: 'right_iliac',
    sites: [
      { id: 'app_umbilicus', label: 'ระยะแรก: รอบสะดือ (T10)', role: 'primary', zoneId: 'umbilical', side: 'front', radius: 0.035 },
      { id: 'app_mcburney', label: 'ย้ายลง: McBurney (RLQ)', role: 'referred', anchor: 'mcburney_rlq', side: 'front', radius: 0.038 },
    ],
  },

  renal: {
    id: 'renal',
    shortLabel: 'ไต / ท่อไต (Renal)',
    name: 'Renal Colic / Ureteric Stone — ปวดบั้นเอว/สีข้างร้าวลงขาหนีบ',
    spinalLevel: 'T10–L2 (Least Splanchnic, Ilioinguinal & Genitofemoral Nerves)',
    color: '#38bdf8',
    hex: 0x38bdf8,
    primaryLabel: 'มุมชายโครงหลัง-บั้นเอว (CVA / Flank)',
    referredLabels: ['สีข้างเอวด้านหน้า (Lumbar/Flank)', 'ขาหนีบและหัวหน่าว (Groin / Loin-to-Groin)'],
    mechanism:
      'Visceral-Somatic Convergence: การบีบเกร็งของกรวยไตและท่อไตส่งสัญญาณผ่าน T10–L2 ซึ่งตรงกับแนวเส้นประสาท Subcostal (T12), Iliohypogastric และ Ilioinguinal / Genitofemoral (L1–L2) ทำให้ปวดบิดรุนแรงเป็นพักๆ จากสีข้างด้านหลังร้าวเฉียงลงขาหนีบและอวัยวะเพศ ("Loin to Groin")',
    pearl:
      'ผู้ป่วยนิ่วในท่อไตมักกระสับกระส่าย นอนนิ่งไม่ได้ (ต่างจากเยื่อบุช่องท้องอักเสบที่ต้องนอนนิ่ง) และเคาะมุม Costovertebral Angle (CVA tenderness) ด้านหลังแล้วสะดุ้ง',
    primaryZone: 'cva_right',
    sites: [
      { id: 'renal_cva', label: 'ปวดหลัก: บั้นเอว/CVA หลัง', role: 'primary', anchor: 'right_cva_back', side: 'back', radius: 0.038 },
      { id: 'renal_flank', label: 'ร้าว: สีข้าง (Flank)', role: 'referred', zoneId: 'right_lumbar', side: 'front', radius: 0.030 },
      { id: 'renal_groin', label: 'ร้าวลง: ขาหนีบ (L1–L2)', role: 'referred', anchor: 'right_groin', side: 'front', radius: 0.032 },
    ],
  },

  diaphragm: {
    id: 'diaphragm',
    shortLabel: 'กะบังลม (Phrenic)',
    name: 'Diaphragmatic Irritation / Phrenic Nerve — ปวดร้าวปลายไหล่ (Kehr\'s Sign)',
    spinalLevel: 'C3–C5 (Phrenic Nerve → Supraclavicular Nerves C3–C4)',
    color: '#a78bfa',
    hex: 0xa78bfa,
    primaryLabel: 'ใต้ชายโครง / กะบังลม (Subdiaphragmatic)',
    referredLabels: ['ปลายไหล่ / บ่าบน (Shoulder Tip — Dermatome C4)'],
    mechanism:
      'Visceral-Somatic Convergence (Phrenic-Supraclavicular): ตรงกลางกะบังลมรับความรู้สึกผ่านเส้นประสาท Phrenic nerve (C3–C5) ซึ่งมีจุดกำเนิดไขสันหลังเดียวกับ Supraclavicular nerves (C3–C4) ที่เลี้ยงผิวหนังบริเวณบ่าและปลายไหล่ เมื่อมีเลือด หนอง หรือลมใต้กะบังลม จึงเกิดอาการปวดร้าวขึ้นปลายไหล่',
    pearl:
      'อาการปวดปลายไหล่ซ้ายหลังอุบัติเหตุกระแทกท้องซ้ายบนเรียกว่า Kehr\'s sign เป็นสัญญาณเตือนภัยภาวะม้ามแตก (Splenic Rupture) หรือเลือดออกในช่องท้อง',
    primaryZone: 'left_hypochondriac',
    sites: [
      { id: 'dia_subcostal', label: 'จุดระคายเคือง: ใต้กะบังลมซ้าย', role: 'primary', zoneId: 'left_hypochondriac', side: 'front', radius: 0.036 },
      { id: 'dia_tip', label: 'ร้าวขึ้น: ปลายไหล่ซ้าย (Kehr / C4)', role: 'referred', anchor: 'left_shoulder_top', side: 'front', radius: 0.034 },
      { id: 'dia_collar', label: 'แนว Dermatome C4 (บ่า)', role: 'referred', zoneId: 'neck_supraclavicular', side: 'front', radius: 0.026 },
    ],
  },

  pancreas: {
    id: 'pancreas',
    shortLabel: 'ตับอ่อน / แผลกระเพาะ',
    name: 'Pancreas / Posterior Peptic Ulcer — ปวดลิ้นปี่ร้าวทะลุกลางหลัง',
    spinalLevel: 'T6–T9 (Celiac Plexus & Greater Splanchnic Nerve)',
    color: '#fb923c',
    hex: 0xfb923c,
    primaryLabel: 'ลิ้นปี่ (Epigastric Region)',
    referredLabels: ['กลางหลังระดับ T6–T9 (Mid-Thoracic / Upper Lumbar Back)'],
    mechanism:
      'Retroperitoneal Convergence: ตับอ่อนและผนังหลังของกระเพาะ/ดูโอดีนัมวางตัวติดผนังหลังช่องท้อง (Retroperitoneal) รับความเจ็บปวดผ่าน Celiac plexus เข้าสู่ไขสันหลังระดับ T6–T9 จึงมักเกิดอาการปวดลึกเหมือนมีดแทงจากลิ้นปี่ทะลุไปกลางหลัง ("Boring epigastric pain radiating to the back")',
    pearl:
      'ปวดลิ้นปี่ร้าวทะลุหลังที่บรรเทาลงเมื่อโน้มตัวไปข้างหน้า (Leaning forward) เป็นลักษณะเด่นของ Acute Pancreatitis — ควรแยกออกจาก Perforated posterior duodenal ulcer และ AAA',
    primaryZone: 'epigastric',
    sites: [
      { id: 'pan_epi', label: 'ปวดหลัก: ลิ้นปี่ (Epigastrium)', role: 'primary', zoneId: 'epigastric', side: 'front', radius: 0.040 },
      { id: 'pan_back', label: 'ร้าวทะลุ: กลางหลัง (T6–T9)', role: 'referred', anchor: 'mid_back_t8', side: 'back', radius: 0.038 },
    ],
  },
};

/**
 * Short Clinical Reasoning Quiz Cases linked to Referred Pain patterns.
 * Used inside Quiz mode when user selects "เคสคลินิก (ปวดร้าว)".
 */
export const REFERRED_PAIN_QUIZ_CASES = [
  {
    id: 'rp_case_cardiac_chest',
    patternId: 'cardiac',
    zone: 'sternal_angle',
    cat: 'thorax',
    ask: '[เคสปวดร้าว] ชาย 58 ปี แน่นหน้าอกร้าวขึ้นกรามและแขนซ้ายด้านใน (T1–T5) — แตะจุดปวดหลักของภาวะ Angina/ACS',
    reasoning: 'Cardiac visceral afferents (T1–T5) ทำให้ปวดหลักหลังกระดูกสันอก (Retrosternal) และร้าวไปไหล่-แขนซ้าย-กราม',
    radius: 0.09,
    isVignette: true,
    isReferredCase: true,
  },
  {
    id: 'rp_case_cardiac_arm',
    patternId: 'cardiac',
    zone: 'shoulder_deltoid',
    cat: 'upper_limb',
    ask: '[เคสปวดร้าว] ผู้ป่วยหัวใจขาดเลือด (ACS) เกิด Visceral-Somatic Convergence ระดับ T1–T5 — แตะบริเวณไหล่/ต้นแขนที่มักปวดร้าวไปถึง',
    reasoning: 'สัญญาณจากหัวใจรวมกับ Somatic afferent ระดับ T1–T5 จึงร้าวออกไหล่ซ้ายและแขนซ้ายด้านใน',
    radius: 0.10,
    isVignette: true,
    isReferredCase: true,
  },
  {
    id: 'rp_case_gb_ruq',
    patternId: 'gallbladder',
    zone: 'right_hypochondriac',
    cat: 'abdomen',
    ask: '[เคสปวดร้าว] หญิง 45 ปี ปวดหลังมื้ออาหารมัน ร้าวไปมุมล่างสะบักขวา (Boas\' sign) — แตะตำแหน่งกดตรวจ Murphy\'s sign',
    reasoning: 'ถุงน้ำดีอักเสบปวดหลักที่ชายโครงขวา (RUQ / Right Hypochondriac) และร้าวผ่าน T7–T9 ไปสะบักขวา',
    radius: 0.09,
    isVignette: true,
    isReferredCase: true,
  },
  {
    id: 'rp_case_gb_scapula',
    patternId: 'gallbladder',
    zone: 'back_scapular',
    cat: 'back',
    ask: '[เคสปวดร้าว] ถุงน้ำดีอักเสบ (T7–T9) ทำให้เกิด Boas\' sign — แตะบริเวณด้านหลังที่มักเกิดอาการปวดร้าว (มุมสะบัก)',
    reasoning: 'Greater splanchnic nerve (T7–T9) ส่งอาการปวดร้าวจากถุงน้ำดีไปที่มุมล่างสะบักขวา (Infrascapular)',
    radius: 0.10,
    isVignette: true,
    isReferredCase: true,
  },
  {
    id: 'rp_case_app_early',
    patternId: 'appendix',
    zone: 'umbilical',
    cat: 'abdomen',
    ask: '[เคสปวดร้าว] ไส้ติ่งอักเสบระยะแรก (Visceral Midgut T10) ก่อนย้ายลง RLQ — แตะตำแหน่งที่ผู้ป่วยเริ่มรู้สึกปวดตื้อจุดแรก',
    reasoning: 'ระยะแรก Visceral pain ของไส้ติ่งส่งเข้าไขสันหลังระดับ T10 จึงปวดรอบสะดือ (Umbilical region) ก่อน',
    radius: 0.085,
    isVignette: true,
    isReferredCase: true,
  },
  {
    id: 'rp_case_app_late',
    patternId: 'appendix',
    zone: 'right_iliac',
    cat: 'abdomen',
    ask: '[เคสปวดร้าว] 8 ชั่วโมงต่อมา ไส้ติ่งอักเสบระคายเคือง Parietal Peritoneum — แตะจุดที่อาการปวดย้ายมาชัดเจน (McBurney\'s point)',
    reasoning: 'เมื่อเยื่อบุช่องท้องชั้นนอกอักเสบ อาการปวดจะย้ายมาที่ Right Iliac / RLQ (McBurney\'s point)',
    radius: 0.09,
    isVignette: true,
    isReferredCase: true,
  },
  {
    id: 'rp_case_renal_flank',
    patternId: 'renal',
    zone: 'cva_right',
    cat: 'back',
    ask: '[เคสปวดร้าว] ชาย 36 ปี ปวดบิดรุนแรง "Loin-to-Groin" ร้าวลงขาหนีบ ปัสสาวะเป็นเลือด — แตะตำแหน่งเคาะตรวจ CVA tenderness ด้านหลัง',
    reasoning: 'นิ่วในไต/ท่อไต (T10–L2) เคาะเจ็บที่ Costovertebral Angle (CVA / บั้นเอวด้านหลัง) และร้าวลงขาหนีบ',
    radius: 0.10,
    isVignette: true,
    isReferredCase: true,
  },
  {
    id: 'rp_case_renal_groin',
    patternId: 'renal',
    zone: 'inguinal_femoral',
    cat: 'lower_limb',
    ask: '[เคสปวดร้าว] นิ่วเคลื่อนลงท่อไตส่วนล่างกระตุ้นเส้นประสาท L1–L2 (Ilioinguinal/Genitofemoral) — แตะจุดปลายทางที่ปวดร้าวลงไปถึง',
    reasoning: 'อาการ Renal colic จะร้าวจากสีข้างลงสู่แนวขาหนีบ (Inguinal/Groin region)',
    radius: 0.095,
    isVignette: true,
    isReferredCase: true,
  },
  {
    id: 'rp_case_diaphragm_kehr',
    patternId: 'diaphragm',
    zone: 'neck_supraclavicular',
    cat: 'neck',
    ask: '[เคสปวดร้าว] หลังรถชนกระแทกชายโครงซ้าย ผู้ป่วยปวดร้าวขึ้นบ่า/ปลายไหล่ซ้าย (Kehr\'s sign ผ่าน Phrenic C3–C5) — แตะแนวบ่า/ไหปลาร้า (Dermatome C4)',
    reasoning: 'เลือดใต้กะบังลมกระตุ้น Phrenic nerve (C3–C5) ทำให้ปวดร้าวตาม Dermatome C4 บริเวณบ่าและปลายไหล่ซ้าย',
    radius: 0.10,
    isVignette: true,
    isReferredCase: true,
  },
  {
    id: 'rp_case_pancreas_epi',
    patternId: 'pancreas',
    zone: 'epigastric',
    cat: 'abdomen',
    ask: '[เคสปวดร้าว] ชาย 48 ปี ดื่มสุราจัด ปวดลึกทะลุกลางหลัง ดีขึ้นเมื่อโน้มตัวไปข้างหน้า (Acute Pancreatitis T6–T9) — แตะจุดปวดหลักด้านหน้า',
    reasoning: 'ตับอ่อนอักเสบเฉียบพลันปวดหลักที่ลิ้นปี่ (Epigastrium) และร้าวทะลุไปกลางหลังระดับ T6–T9',
    radius: 0.09,
    isVignette: true,
    isReferredCase: true,
  },
];

export function getReferredPainPattern(patternId) {
  return REFERRED_PAIN_PATTERNS[patternId] || REFERRED_PAIN_PATTERNS.cardiac;
}

/**
 * Resolves a custom anchor or zone site onto the active calibrated 3D model surface.
 */
function resolveReferredSitePosition(site, { THREE, getTorsoMetricsAtY, projectSurfaceRay, resolveZone3DPoint }) {
  const a = state.anchors;
  if (!a) return null;

  if (site.zoneId) {
    const resolved = resolveSmartZone3DPoint(site.zoneId) || (resolveZone3DPoint ? resolveZone3DPoint(site.zoneId) : null);
    if (resolved?.point && resolved?.normal) {
      return { point: resolved.point.clone(), normal: resolved.normal.clone() };
    }
  }

  const mAt = (y) => getTorsoMetricsAtY(state.silhouetteProfile, y, a.torsoHalfWidth, a.zTorsoMid);

  if (site.anchor === 'chest_center') {
    const y = THREE.MathUtils.lerp(a.ySternalAngle, a.yXiphoid, 0.42);
    const m = mAt(y);
    return projectSurfaceRay(
      new THREE.Vector3(m.centerX, y, m.centerZ + 0.9),
      new THREE.Vector3(0, 0, -1),
      new THREE.Vector3(m.centerX, y, m.frontZ),
      new THREE.Vector3(0, 0, 1)
    );
  }

  if (site.anchor === 'right_scapula_inf') {
    const y = THREE.MathUtils.lerp(a.yMidChest, a.yXiphoid, 0.35);
    const m = mAt(y);
    const x = m.centerX - m.halfWidth * 0.48; // character's anatomical right (-X)
    return projectSurfaceRay(
      new THREE.Vector3(x, y, m.centerZ - 0.9),
      new THREE.Vector3(0, 0, 1),
      new THREE.Vector3(x, y, m.backZ),
      new THREE.Vector3(0, 0, -1)
    );
  }

  if (site.anchor === 'right_shoulder_top' || site.anchor === 'left_shoulder_top') {
    const sign = site.anchor === 'left_shoulder_top' ? 1 : -1;
    const y = a.yClavicle + 0.012;
    const m = mAt(a.yClavicle);
    const shHalf = a.shoulderHalfWidth || m.halfWidth * 1.18;
    const x = m.centerX + sign * shHalf * 0.88;
    return projectSurfaceRay(
      new THREE.Vector3(x, y + 0.32, m.centerZ + 0.55),
      new THREE.Vector3(0, -0.5, -0.86),
      new THREE.Vector3(x, y, m.centerZ + 0.03),
      new THREE.Vector3(sign * 0.35, 0.72, 0.6)
    );
  }

  if (site.anchor === 'mcburney_rlq') {
    const y = THREE.MathUtils.lerp(a.yUmbilicus, a.yPubis, 0.48);
    const m = mAt(y);
    const x = m.centerX - m.halfWidth * 0.52; // anatomical right (-X)
    return projectSurfaceRay(
      new THREE.Vector3(x, y, m.centerZ + 0.9),
      new THREE.Vector3(0, 0, -1),
      new THREE.Vector3(x, y, m.frontZ),
      new THREE.Vector3(0, 0, 1)
    );
  }

  if (site.anchor === 'right_cva_back') {
    const y = THREE.MathUtils.lerp(a.ySubcostal, a.yUmbilicus, 0.38);
    const m = mAt(y);
    const x = m.centerX - m.halfWidth * 0.45;
    return projectSurfaceRay(
      new THREE.Vector3(x, y, m.centerZ - 0.9),
      new THREE.Vector3(0, 0, 1),
      new THREE.Vector3(x, y, m.backZ),
      new THREE.Vector3(0, 0, -1)
    );
  }

  if (site.anchor === 'right_groin') {
    const y = THREE.MathUtils.lerp(a.yIntertubercular, a.yPubis, 0.74);
    const m = mAt(y);
    const x = m.centerX - m.halfWidth * 0.42;
    return projectSurfaceRay(
      new THREE.Vector3(x, y, m.centerZ + 0.9),
      new THREE.Vector3(0, 0, -1),
      new THREE.Vector3(x, y, m.frontZ),
      new THREE.Vector3(0, 0, 1)
    );
  }

  if (site.anchor === 'mid_back_t8') {
    const y = THREE.MathUtils.lerp(a.yMidChest, a.yXiphoid, 0.62);
    const m = mAt(y);
    return projectSurfaceRay(
      new THREE.Vector3(m.centerX, y, m.centerZ - 0.9),
      new THREE.Vector3(0, 0, 1),
      new THREE.Vector3(m.centerX, y, m.backZ),
      new THREE.Vector3(0, 0, -1)
    );
  }

  return null;
}

/**
 * Creates a clean 3D Referred Pain layer builder pluggable into `clinicalOverlay.js`.
 * All meshes/lines are added into `group` which is disposed via `clearGroupDeep` automatically.
 */
export function createReferredPainLayerBuilder({ THREE, getTorsoMetricsAtY, placeSurfaceMarker, smoothCameraTo }) {
  return ({ group, addSurfacePinMesh, createFeaturePin, projectSurfaceRay, resolveZone3DPoint, onSelect }) => {
    const pattern = getReferredPainPattern(state.referredOrgan);
    if (!pattern || !group) return;

    const resolvedSites = [];
    for (const site of pattern.sites) {
      const hit = resolveReferredSitePosition(site, { THREE, getTorsoMetricsAtY, projectSurfaceRay, resolveZone3DPoint });
      if (!hit) continue;
      resolvedSites.push({ site, hit });

      const isPrimary = site.role === 'primary';
      const colorHex = isPrimary ? pattern.hex : 0xfbbf24;
      addSurfacePinMesh(group, hit.point, hit.normal, colorHex, site.radius || (isPrimary ? 0.036 : 0.028));

      // Subtle translucent glow halo for referred pain zone
      const haloGrp = new THREE.Group();
      const n = hit.normal.clone().normalize();
      const pos = hit.point.clone().addScaledVector(n, 0.0052);
      haloGrp.position.copy(pos);
      haloGrp.lookAt(pos.clone().add(n));
      const halo = new THREE.Mesh(
        new THREE.CircleGeometry((site.radius || 0.032) * 1.42, 28),
        new THREE.MeshBasicMaterial({
          color: pattern.hex,
          transparent: true,
          opacity: isPrimary ? 0.24 : 0.16,
          side: THREE.DoubleSide,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -2,
          polygonOffsetUnits: -2,
        })
      );
      haloGrp.add(halo);
      group.add(haloGrp);

      createFeaturePin({
        label: site.label,
        color: isPrimary ? pattern.color : '#fbbf24',
        pos3D: hit.point,
        isFront: site.side !== 'back',
        side: site.side || 'front',
        onClick: () => {
          if (placeSurfaceMarker) placeSurfaceMarker(hit.point, hit.normal);
          if (smoothCameraTo) {
            const camDir = site.side === 'back' ? new THREE.Vector3(0, 0.08, -1) : new THREE.Vector3(0, 0.08, 1);
            const camPos = hit.point.clone().addScaledVector(camDir.normalize(), 1.35);
            smoothCameraTo(camPos, hit.point.clone(), 420);
          }
          if (onSelect) onSelect('referred_pro', pattern);
        },
      });
    }

    // Draw smooth 3D radiation arcs from primary site -> each referred site
    const primaryEntry = resolvedSites.find((r) => r.site.role === 'primary') || resolvedSites[0];
    if (primaryEntry && resolvedSites.length > 1) {
      for (const entry of resolvedSites) {
        if (entry === primaryEntry) continue;
        const p0 = primaryEntry.hit.point.clone().addScaledVector(primaryEntry.hit.normal, 0.012);
        const p2 = entry.hit.point.clone().addScaledVector(entry.hit.normal, 0.012);
        const mid = p0.clone().lerp(p2, 0.5);

        // Bow arc slightly outward from torso center so radiation path stays visible outside mesh
        const sameFace = primaryEntry.site.side === entry.site.side;
        if (sameFace) {
          const avgN = primaryEntry.hit.normal.clone().add(entry.hit.normal).normalize();
          mid.addScaledVector(avgN, 0.065);
        } else {
          // Wrap around lateral torso flank when radiating front <-> back (e.g. Gallbladder / Pancreas / Renal)
          const flankSign = entry.hit.point.x < 0 || primaryEntry.hit.point.x < 0 ? -1 : 1;
          const halfW = (state.anchors?.torsoHalfWidth || 0.14) + 0.055;
          mid.x = (state.modelBounds?.centerX || 0) + flankSign * halfW;
          mid.z = state.anchors?.zTorsoMid || 0;
        }

        const curve = new THREE.QuadraticBezierCurve3(p0, mid, p2);
        const pts = curve.getPoints(24);
        const geo = new THREE.BufferGeometry().setFromPoints(pts);
        const mat = new THREE.LineDashedMaterial({
          color: pattern.hex,
          dashSize: 0.022,
          gapSize: 0.012,
          transparent: true,
          opacity: 0.88,
        });
        const line = new THREE.Line(geo, mat);
        line.computeLineDistances();
        group.add(line);
      }
    }
  };
}
