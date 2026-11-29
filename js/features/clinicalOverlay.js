import * as THREE from 'three';
import { state } from '../state.js';
import {
  scene,
  camera,
  getActiveModelGroup,
  placeSurfaceMarker,
  smoothCameraTo,
  clearGroupDeep,
  requestRender,
} from '../engine/sceneManager.js';
import { resolveZone3DPoint as baseResolveZone3DPoint } from '../engine/anatomyClassifier.js';
import { resolveSmartZone3DPoint } from './precisionAnchors.js';
import { getTorsoMetricsAtY } from '../engine/silhouetteProfiler.js';
import { computeTrueSkinnedNormal, intersectVisibleSurfaces } from '../engine/raycastEngine.js';

function resolveZone3DPoint(zoneId) {
  return resolveSmartZone3DPoint(zoneId) || baseResolveZone3DPoint(zoneId);
}

export const CLINICAL_LANDMARK_GROUPS = {
  cardiac: { label: 'หัวใจ/ปอด', color: '#f43f5e', hex: 0xf43f5e },
  pulse: { label: 'ชีพจรหลัก', color: '#38bdf8', hex: 0x38bdf8 },
  procedure: { label: 'ฉีดยา/กดเจ็บ', color: '#10b981', hex: 0x10b981 },
};

export const CLINICAL_LANDMARKS = [
  // 4 Cardiac Auscultation Sites
  {
    id: 'lm_aortic',
    group: 'cardiac',
    label: 'Aortic (2R)',
    title: 'Aortic Valve Area — จุดฟังลิ้นเอออร์ติก',
    side: 'front',
    zone: 'heart_aortic',
    landmark: 'ช่องซี่โครงที่ 2 ด้านขวา ชิดขอบขวาของกระดูกสันอก (2nd Right ICS, RSB) ระดับเดียวกับ Sternal Angle of Louis',
    technique: 'คลำปุ่ม Sternal Angle (มุมหลุยส์) แล้วเลื่อนนิ้วออกขวาจะตรงซี่โครงที่ 2 จากนั้นเลื่อนลง 1 ช่องเข้า 2nd R ICS วาง Diaphragm ของหูฟัง',
    caution: 'เสียง Systolic ejection murmur ที่จุดนี้และร้าวขึ้นหลอดเลือด Carotid บ่งชี้ Aortic Stenosis (AS) — ระวังสับสนกับ Pulmonic area ฝั่งซ้าย',
  },
  {
    id: 'lm_pulmonic',
    group: 'cardiac',
    label: 'Pulmonic (2L)',
    title: 'Pulmonic Valve Area — จุดฟังลิ้นพัลโมนิก',
    side: 'front',
    zone: 'heart_pulmonic',
    landmark: 'ช่องซี่โครงที่ 2 ด้านซ้าย ชิดขอบซ้ายของกระดูกสันอก (2nd Left ICS, LSB)',
    technique: 'จาก Sternal Angle เลื่อนนิ้วออกซ้ายลงสู่ 2nd L ICS ฟังเสียง S2 splitting (A2–P2) ขณะผู้ป่วยหายใจเข้าช้าๆ',
    caution: 'หากได้ยิน Fixed wide splitting ของ S2 ตลอดทั้งหายใจเข้า-ออก เป็นลักษณะเด่นของ Atrial Septal Defect (ASD)',
  },
  {
    id: 'lm_tricuspid',
    group: 'cardiac',
    label: 'Tricuspid (4-5L)',
    title: 'Tricuspid Valve Area — จุดฟังลิ้นไตรคัสปิด',
    side: 'front',
    zone: 'heart_tricuspid',
    landmark: 'ช่องซี่โครงที่ 4–5 ด้านซ้าย ชิดขอบล่างซ้ายของกระดูกสันอก (Lower Left Sternal Border)',
    technique: 'วางหูฟังชิดขอบซ้ายส่วนล่างของ Sternum เหนือลิ้นปี่เล็กน้อย และสังเกตการเปลี่ยนแปลงเสียงเมื่อหายใจเข้า (Carvallo\'s sign)',
    caution: 'เสียงฟู่จากลิ้นฝั่งขวา (Tricuspid Regurgitation) จะดังขึ้นเวลาหายใจเข้าเพราะเลือดไหลกลับเข้าหัวใจห้องขวาเพิ่มขึ้น',
  },
  {
    id: 'lm_mitral',
    group: 'cardiac',
    label: 'Mitral / PMI (5L)',
    title: 'Mitral Valve Area / PMI — ยอดหัวใจ',
    side: 'front',
    zone: 'heart_mitral',
    landmark: 'ช่องซี่โครงที่ 5 ด้านซ้าย ตัดกับแนวกึ่งกลางกระดูกไหปลาร้า (5th Left ICS, Mid-Clavicular Line)',
    technique: 'คลำหาแรงกระแทกยอดหัวใจ (PMI) ก่อน แล้วฟังด้วยทั้ง Diaphragm (S1/MR) และ Bell เบาๆ ในท่านอนตะแคงซ้าย (S3/S4/MS)',
    caution: 'หาก PMI เลื่อนออกด้านข้างเกิน MCL หรือลงต่ำกว่า 5th ICS บ่งชี้ภาวะหัวใจโต (Left Ventricular Enlargement / Cardiomegaly)',
  },

  // 4 Key Arterial Pulse Sites
  {
    id: 'lm_carotid',
    group: 'pulse',
    label: 'Carotid Pulse',
    title: 'Carotid Pulse — จุดคลำชีพจรคอ',
    side: 'front',
    zone: 'neck_carotid',
    landmark: 'ร่องหน้ากล้ามเนื้อ Sternocleidomastoid (SCM) ระดับขอบบนกระดูกอ่อนไทรอยด์ (C4)',
    technique: 'ใช้นิ้วชี้และนิ้วกลางกดเบาๆ เข้าด้านในและด้านหลังบริเวณครึ่งล่างของลำคอทีละข้างเพื่อประเมินแรงและจังหวะชีพจร',
    caution: 'ห้ามคลำพร้อมกันทั้งสองข้างเด็ดขาด และหลีกเลี่ยงการนวด Carotid Sinus (ระดับมุมขากรรไกร) เพราะอาจกระตุ้น Vagal reflex ทำให้หัวใจเต้นช้าหรือหมดสติ',
  },
  {
    id: 'lm_brachial',
    group: 'pulse',
    label: 'Brachial Pulse',
    title: 'Brachial Pulse — จุดคลำชีพจรข้อพับแขน',
    side: 'front',
    zone: 'cubital_fossa',
    landmark: 'แอ่งข้อพับแขน (Cubital Fossa) ด้านในชิดเอ็นกล้ามเนื้อ Biceps brachii',
    technique: 'ให้ผู้ป่วยงอข้อศอกเล็กน้อย คลำเอ็น Biceps ตรงกลางข้อพับแล้วเลื่อนนิ้วเข้าด้านใน (Medial) กดลงเบาๆ ชิดกระดูก Humerus',
    caution: 'เป็นจุดวางหูฟังวัดความดันโลหิตและคลำชีพจรหลักในทารก ระวังเส้นประสาท Median nerve ที่วิ่งขนาบอยู่ด้านในติดกันเวลาเจาะเลือด',
  },
  {
    id: 'lm_radial',
    group: 'pulse',
    label: 'Radial Pulse',
    title: 'Radial Pulse — จุดคลำชีพจรข้อมือ',
    side: 'front',
    zone: 'wrist_hand',
    landmark: 'ด้านฝ่ามือของข้อมือฝั่งนิ้วโป้ง ระหว่างเอ็น Flexor Carpi Radialis (FCR) กับปุ่มปลายกระดูก Radius',
    technique: 'วางปลายนิ้วชี้-กลาง-นางเรียงตามแนวหลอดเลือดเหนือรอยพับข้อมือเล็กน้อย กดพอสัมผัสแรงเต้น',
    caution: 'หลีกเลี่ยงการใช้นิ้วหัวแม่มือผู้ตรวจคลำเพราะอาจสับสนกับชีพจรตัวเอง และควรทำ Allen\'s test ก่อนเจาะ ABG เสมอ',
  },
  {
    id: 'lm_femoral',
    group: 'pulse',
    label: 'Femoral Pulse',
    title: 'Femoral Pulse — จุดคลำชีพจรขาหนีบ',
    side: 'front',
    zone: 'inguinal_femoral',
    landmark: 'จุดกึ่งกลางระหว่าง ASIS กับ Pubic Symphysis (Mid-Inguinal Point) ใต้เอ็นขาหนีบเล็กน้อย',
    technique: 'กดลึกด้วยปลายนิ้ว 2–3 นิ้วในแนวตั้งฉากลงบนหัวกระดูก Femur (จำลำดับจากนอกเข้าใน: NAVEL = Nerve, Artery, Vein)',
    caution: 'หลอดเลือดแดงอยู่ด้านในต่อ Femoral nerve และด้านนอกต่อ Femoral vein — ใช้ประเมินภาวะช็อกหรือ Coarctation of Aorta (เทียบกับ Radial)',
  },

  // 3 Injection & Clinical Tenderness Sites
  {
    id: 'lm_deltoid_im',
    group: 'procedure',
    label: 'Deltoid IM',
    title: 'Deltoid IM Injection Site — จุดฉีดยาต้นแขน',
    side: 'left',
    zone: 'shoulder_deltoid',
    landmark: 'สามเหลี่ยมกลับหัว ใต้ขอบล่างปุ่มกระดูก Acromion ลงมา 2–3 นิ้วมือ (3–5 ซม.) และเหนือแนวรักแร้',
    technique: 'คลำขอบล่าง Acromion process วางนิ้ว 2–3 นิ้วทาบลงมา จุดฉีดอยู่กลางมัดกล้ามเนื้อ Deltoid แทงเข็มตั้งฉาก 90° (ปริมาตรไม่เกิน 1–2 mL)',
    caution: 'ห้ามฉีดสูงเกินไป (เสี่ยงบาดเจ็บ Subacromial bursa / SIRVA) หรือต่ำเกินไปบริเวณแนวรักแร้ (เสี่ยงโดน Axillary nerve และ Radial nerve)',
  },
  {
    id: 'lm_ventrogluteal',
    group: 'procedure',
    label: 'Ventrogluteal IM',
    title: 'Ventrogluteal IM Site — จุดฉีดยาสะโพกปลอดภัย',
    side: 'left',
    zone: 'thigh_lat',
    probeType: 'ventrogluteal',
    landmark: 'สามเหลี่ยมรูปตัว V ระหว่าง Anterior Superior Iliac Spine (ASIS), Iliac Crest และ Greater Trochanter',
    technique: 'วางสันมือตรงข้ามบน Greater Trochanter ชี้นิ้วหัวแม่มือไปขาหนีบ นิ้วชี้แตะ ASIS กางนิ้วกลางตาม Iliac Crest — ฉีดกลางรูปตัว V (กล้ามเนื้อ Gluteus medius/minimus)',
    caution: 'เป็นจุดฉีดยา IM ที่ปลอดภัยที่สุดสำหรับปริมาตรสูง (2–3 mL) เพราะห่างจาก Sciatic nerve และหลอดเลือด Superior gluteal artery',
  },
  {
    id: 'lm_mcburney',
    group: 'procedure',
    label: "McBurney's Pt",
    title: "McBurney's Point — จุดกดเจ็บไส้ติ่ง",
    side: 'front',
    zone: 'right_iliac',
    probeType: 'mcburney',
    landmark: 'รอยต่อ 1/3 ด้านนอก กับ 2/3 ด้านใน ของเส้นตรงที่ลากจาก ASIS ขวาไปยังสะดือ (Umbilicus)',
    technique: 'กดช้าๆ ลึกๆ เพื่อตรวจ Localized tenderness และปล่อยมือเร็วเพื่อประเมิน Rebound tenderness รวมถึงตรวจ Rovsing\'s sign ฝั่งซ้าย',
    caution: 'ระวังตำแหน่งไส้ติ่งแบบ Retrocecal ที่อาจกดหน้าท้องไม่เจ็บมากแต่ปวดร้าวด้านหลังหรือทดสอบ Psoas sign ให้ผลบวกแทน',
  },
];

export const ABDOMEN_9_REGIONS = [
  { id: 'right_hypochondriac', short: 'RHC (ชายโครงขวา)', row: 0, col: -1, color: '#fb7185' },
  { id: 'epigastric', short: 'Epigastric (ลิ้นปี่)', row: 0, col: 0, color: '#f43f5e' },
  { id: 'left_hypochondriac', short: 'LHC (ชายโครงซ้าย)', row: 0, col: 1, color: '#fb7185' },
  { id: 'right_lumbar', short: 'R. Lumbar (เอวขวา)', row: 1, col: -1, color: '#f59e0b' },
  { id: 'umbilical', short: 'Umbilical (สะดือ)', row: 1, col: 0, color: '#fbbf24' },
  { id: 'left_lumbar', short: 'L. Lumbar (เอวซ้าย)', row: 1, col: 1, color: '#f59e0b' },
  { id: 'right_iliac', short: 'R. Iliac / RLQ', row: 2, col: -1, color: '#34d399' },
  { id: 'hypogastric', short: 'Hypogastric (ท้องน้อย)', row: 2, col: 0, color: '#10b981' },
  { id: 'left_iliac', short: 'L. Iliac / LLQ', row: 2, col: 1, color: '#34d399' },
];

export const ABDOMEN_4_QUADRANTS = [
  {
    id: 'quad_ruq',
    short: 'RUQ (ขวาบน)',
    zone: 'right_hypochondriac',
    normX: -0.45,
    yT: 0.28,
    color: '#fb7185',
    title: 'Right Upper Quadrant (RUQ) — ช่องท้องขวาบน',
    site: 'เหนือแนวสะดือ ฝั่งขวาของแนวกึ่งกลางลำตัว (Midline)',
    body: 'อวัยวะสำคัญ: ตับกลีบขวา, ถุงน้ำดีและท่อน้ำดี, ลำไส้เล็กส่วนต้น (Duodenum), หัวตับอ่อน, ขั้วบนไตขวา และลำไส้ใหญ่ Hepatic flexure',
    pearl: 'ตรวจ Murphy\'s sign (หยุดหายใจเข้ากลางคันเพราะเจ็บชายโครงขวา) สำหรับ Acute Cholecystitis และคลำขอบตับใต้ชายโครง',
  },
  {
    id: 'quad_luq',
    short: 'LUQ (ซ้ายบน)',
    zone: 'left_hypochondriac',
    normX: 0.45,
    yT: 0.28,
    color: '#38bdf8',
    title: 'Left Upper Quadrant (LUQ) — ช่องท้องซ้ายบน',
    site: 'เหนือแนวสะดือ ฝั่งซ้ายของแนวกึ่งกลางลำตัว (Midline)',
    body: 'อวัยวะสำคัญ: กระเพาะอาหาร, ม้าม (Spleen), ตัวและหางตับอ่อน, ขั้วบนไตซ้าย และลำไส้ใหญ่ Splenic flexure',
    pearl: 'อุบัติเหตุกระแทกซี่โครงซ้ายล่างร่วมกับปวดยอดไหล่ซ้าย (Kehr\'s sign) ต้องรีบประเมินภาวะม้ามแตก (Splenic rupture)',
  },
  {
    id: 'quad_rlq',
    short: 'RLQ (ขวาล่าง)',
    zone: 'right_iliac',
    normX: -0.45,
    yT: 0.74,
    color: '#10b981',
    title: 'Right Lower Quadrant (RLQ) — ช่องท้องขวาล่าง',
    site: 'ใต้แนวสะดือ ฝั่งขวาของแนวกึ่งกลางลำตัว (Midline)',
    body: 'อวัยวะสำคัญ: ไส้ติ่ง (Appendix), ลำไส้ใหญ่ส่วนต้น (Cecum), ปลายลำไส้เล็ก (Terminal ileum), ท่อไตขวา และปีกมดลูก/รังไข่ขวา',
    pearl: 'ตำแหน่งคลาสสิกของ McBurney\'s point — ในผู้หญิงวัยเจริญพันธุ์ต้องแยก Ectopic pregnancy และ Ovarian torsion เสมอ',
  },
  {
    id: 'quad_llq',
    short: 'LLQ (ซ้ายล่าง)',
    zone: 'left_iliac',
    normX: 0.45,
    yT: 0.74,
    color: '#a78bfa',
    title: 'Left Lower Quadrant (LLQ) — ช่องท้องซ้ายล่าง',
    site: 'ใต้แนวสะดือ ฝั่งซ้ายของแนวกึ่งกลางลำตัว (Midline)',
    body: 'อวัยวะสำคัญ: ลำไส้ใหญ่ส่วนคด (Sigmoid colon), ลำไส้ใหญ่ขาลง (Descending colon), ท่อไตซ้าย และปีกมดลูก/รังไข่ซ้าย',
    pearl: 'ผู้สูงอายุปวดท้องน้อยซ้ายร่วมกับมีไข้และกดเจ็บชัดเจนมักนึกถึง Acute Diverticulitis (ไส้ติ่งฝั่งซ้าย)',
  },
];

export const ENHANCED_DERMATOMES = [
  {
    level: 'C4',
    group: 'C4',
    color: '#38bdf8',
    hex: 0x38bdf8,
    kind: 'torso_ring',
    title: 'C4 — ไหปลาร้าและบ่า (Collar / Cape)',
    landmark: 'แนวฐานคอ บ่าบน และขอบบนกระดูกไหปลาร้า',
    clinical: 'รับสัญญาณประสาท Phrenic nerve (C3–C5); อาการปวดร้าวขึ้นบ่าจากกะบังลมระคายเคือง (Kehr\'s sign / ถุงน้ำดีอักเสบ) ส่งมาแนวนี้',
  },
  {
    level: 'T4',
    group: 'T4',
    color: '#fb7185',
    hex: 0xfb7185,
    kind: 'torso_ring',
    title: 'T4 — แนวหัวนม / ทรวงอกระดับที่ 4',
    landmark: 'แนวราวนม (Nipple Line / 4th Intercostal Space)',
    clinical: 'ระดับอ้างอิงสำคัญสำหรับการตรวจระดับชาจากไขสันหลังบาดเจ็บ และระดับชาที่เหมาะสมสำหรับการผ่าตัดคลอด (Spinal Block T4)',
  },
  {
    level: 'T6',
    group: 'T6',
    color: '#f97316',
    hex: 0xf97316,
    kind: 'torso_ring',
    title: 'T6 — ระดับลิ้นปี่ (Xiphoid Process)',
    landmark: 'แนวปลายกระดูกสันอก (Xiphoid / Inframammary Fold)',
    clinical: 'จุดแบ่งสำคัญระหว่างทรวงอกและช่องท้องส่วนบน — งูสวัด (Herpes Zoster) มักขึ้นเป็นตุ่มน้ำพาดตามแนว Dermatome ซีกเดียวไม่ข้ามกึ่งกลาง',
  },
  {
    level: 'T10',
    group: 'T10',
    color: '#f59e0b',
    hex: 0xf59e0b,
    kind: 'torso_ring',
    title: 'T10 — ระดับสะดือ (Umbilicus)',
    landmark: 'แนวกึ่งกลางรอบสะดือ (Transumbilical Plane)',
    clinical: 'รับความรู้สึก Visceral pain ของไส้ติ่งอักเสบระยะแรก (ปวดตื้อรอบสะดือก่อนย้ายไป RLQ)',
  },
  {
    level: 'T12/L1',
    group: 'L1',
    color: '#10b981',
    hex: 0x10b981,
    kind: 'torso_ring',
    title: 'T12/L1 — แนวขาหนีบและหัวหน่าว (Inguinal Band)',
    landmark: 'ตามแนวเอ็นขาหนีบ (Inguinal Ligament) ถึงเหนือหัวหน่าว',
    clinical: 'ควบคุมโดย Iliohypogastric และ Ilioinguinal nerves — เสี่ยงชา/ปวดแสบหลังผ่าตัดซ่อมไส้เลื่อนขาหนีบ',
  },
  {
    level: 'L3',
    group: 'L3',
    color: '#a78bfa',
    hex: 0xa78bfa,
    kind: 'knee_ring',
    title: 'L3 — หน้าต้นขาล่างและหัวเข่าด้านหน้า/ใน',
    landmark: 'ด้านหน้าและด้านในของหัวเข่า (Anterior / Medial Knee)',
    clinical: 'Myotome: เหยียดเข่า (Quadriceps femoris L2–L4) | Reflex: Patellar Knee Jerk (L3–L4)',
  },
  {
    level: 'C6',
    group: 'arm',
    color: '#22d3ee',
    hex: 0x22d3ee,
    kind: 'arm_strip',
    armOffset: { x: 0.0, y: 0.015, z: 1.0 },
    title: 'C6 — แขนท่อนล่างด้านนอกและนิ้วโป้ง',
    landmark: 'ขอบนอกปลายแขน (Lateral Forearm) จนถึงนิ้วหัวแม่มือ (Thumb)',
    clinical: 'Myotome: กระดกข้อมือ / งอศอก (Biceps & ECRL) | Reflex: Brachioradialis (C5–C6) — ถูกกดบ่อยในหมอนรองกระดูกคอ C5–C6',
  },
  {
    level: 'C7',
    group: 'arm',
    color: '#60a5fa',
    hex: 0x60a5fa,
    kind: 'arm_strip',
    armOffset: { x: 0.0, y: 0.0, z: -1.0 },
    title: 'C7 — ด้านหลังแขนและนิ้วกลาง',
    landmark: 'หลังต้นแขน-ปลายแขนลงสู่นิ้วกลาง (Middle Finger)',
    clinical: 'Myotome: เหยียดศอก (Triceps) | Reflex: Triceps Reflex (C7) — รากประสาทคอที่ถูกกดจากหมอนรองกระดูกเคลื่อนบ่อยที่สุด (C6–C7)',
  },
  {
    level: 'C8/T1',
    group: 'arm',
    color: '#e879f9',
    hex: 0xe879f9,
    kind: 'arm_strip',
    armOffset: { x: 0.0, y: -0.025, z: 0.35 },
    title: 'C8–T1 — ด้านในแขนและนิ้วก้อย',
    landmark: 'ด้านในต้นแขน (T1) ต่อเนื่องถึงปลายแขนด้านในและนิ้วนาง-นิ้วก้อย (C8)',
    clinical: 'C8 ควบคุมการกำมือ (Finger flexors), T1 ควบคุมกล้ามเนื้อมัดเล็กในมือ (Interossei) — ระวัง Pancoast tumor กดราก T1 (Horner\'s syndrome)',
  },
];

const projVec = new THREE.Vector3();
let featureMapGroup = null;
let clinicalLandmarksGroup = null;
let activeFeaturePins = [];
let onFeatureSelectCb = null;

function ensureSceneGroups() {
  if (!scene) return;
  if (!featureMapGroup) {
    featureMapGroup = new THREE.Group();
    featureMapGroup.name = 'FeatureMultiLayerMapGroup';
    scene.add(featureMapGroup);
  }
  if (!clinicalLandmarksGroup) {
    clinicalLandmarksGroup = new THREE.Group();
    clinicalLandmarksGroup.name = 'FeatureClinicalLandmarksGroup';
    scene.add(clinicalLandmarksGroup);
  }
}

function ensureDomLayers() {
  let svg = document.getElementById('feature-overlay-lines');
  if (!svg) {
    svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.id = 'feature-overlay-lines';
    svg.setAttribute('class', 'feature-overlay-lines hidden');
    svg.setAttribute('aria-hidden', 'true');
    document.body.appendChild(svg);
  }
  let layer = document.getElementById('feature-overlay-pins');
  if (!layer) {
    layer = document.createElement('div');
    layer.id = 'feature-overlay-pins';
    layer.className = 'feature-overlay-pins hidden';
    document.body.appendChild(layer);
  }
  return { svg, layer };
}

function getRaycastMeshes() {
  const inner = state.innerMeshes.filter((m) => m.visible);
  return inner.length > 0 ? inner : state.allMeshes.filter((m) => m.visible);
}

function projectSurfaceRay(origin, dir, fallbackPt, fallbackN) {
  const ray = new THREE.Raycaster(origin, dir.clone().normalize());
  const hits = intersectVisibleSurfaces(ray, getRaycastMeshes());
  if (hits.length > 0) {
    return {
      point: hits[0].point.clone(),
      normal: computeTrueSkinnedNormal(hits[0], origin),
    };
  }
  return {
    point: fallbackPt.clone(),
    normal: fallbackN.clone().normalize(),
  };
}

function addSurfacePinMesh(group, point, normal, colorHex, radius = 0.017) {
  if (!group) return;
  const grp = new THREE.Group();
  const n = normal.clone().normalize();
  const pos = point.clone().addScaledVector(n, 0.0045);
  grp.position.copy(pos);
  grp.lookAt(pos.clone().add(n));

  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(radius, 24),
    new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.36,
      side: THREE.DoubleSide,
      depthTest: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(radius * 0.78, radius * 1.06, 28),
    new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.94,
      side: THREE.DoubleSide,
      depthTest: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    })
  );
  const core = new THREE.Mesh(
    new THREE.CircleGeometry(radius * 0.32, 16),
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false,
    })
  );
  ring.position.z = 0.0005;
  core.position.z = 0.0009;
  core.renderOrder = 980;
  grp.add(disc, ring, core);
  group.add(grp);
}

function addContourLine(group, points, colorHex, opacity = 0.92) {
  if (!group || points.length < 2) return;
  const geo = new THREE.BufferGeometry().setFromPoints(points);
  const mat = new THREE.LineBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity,
  });
  group.add(new THREE.Line(geo, mat));
}

function sampleAnteriorCurveHorizontal(y, normXStart, normXEnd, steps = 16) {
  const a = state.anchors;
  const m = getTorsoMetricsAtY(state.silhouetteProfile, y, a.torsoHalfWidth, a.zTorsoMid);
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const nx = THREE.MathUtils.lerp(normXStart, normXEnd, i / steps);
    const x = m.centerX + nx * m.halfWidth;
    const origin = new THREE.Vector3(x, y, m.centerZ + 0.85);
    const rz = Math.max(0.055, (m.frontZ - m.backZ) * 0.52);
    const fbZ = m.centerZ + Math.sqrt(Math.max(0.04, 1 - Math.min(0.95, nx * nx))) * rz;
    const hit = projectSurfaceRay(
      origin,
      new THREE.Vector3(0, 0, -1),
      new THREE.Vector3(x, y, fbZ),
      new THREE.Vector3(0, 0, 1)
    );
    pts.push(hit.point.addScaledVector(hit.normal, 0.005));
  }
  return pts;
}

function sampleAnteriorCurveVertical(normX, yTop, yBottom, steps = 18) {
  const a = state.anchors;
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const y = THREE.MathUtils.lerp(yTop, yBottom, i / steps);
    const m = getTorsoMetricsAtY(state.silhouetteProfile, y, a.torsoHalfWidth, a.zTorsoMid);
    const x = m.centerX + normX * m.halfWidth;
    const origin = new THREE.Vector3(x, y, m.centerZ + 0.85);
    const rz = Math.max(0.055, (m.frontZ - m.backZ) * 0.52);
    const fbZ = m.centerZ + Math.sqrt(Math.max(0.04, 1 - Math.min(0.95, normX * normX))) * rz;
    const hit = projectSurfaceRay(
      origin,
      new THREE.Vector3(0, 0, -1),
      new THREE.Vector3(x, y, fbZ),
      new THREE.Vector3(0, 0, 1)
    );
    pts.push(hit.point.addScaledVector(hit.normal, 0.005));
  }
  return pts;
}

function sampleTorsoFullRing(y, bandOffset = 0.005) {
  const a = state.anchors;
  const m = getTorsoMetricsAtY(state.silhouetteProfile, y, a.torsoHalfWidth, a.zTorsoMid);
  const center = new THREE.Vector3(m.centerX, y, m.centerZ);
  const targetMeshes = getRaycastMeshes();
  const ray = new THREE.Raycaster();
  const pts = [];
  const segs = 36;

  for (let i = 0; i <= segs; i++) {
    const th = (i / segs) * Math.PI * 2;
    const radial = new THREE.Vector3(Math.cos(th), 0, Math.sin(th));
    const origin = center.clone().addScaledVector(radial, Math.min(m.halfWidth + 0.06, 0.24));
    ray.set(origin, radial.clone().negate());
    const hits = intersectVisibleSurfaces(ray, targetMeshes);
    if (hits.length > 0 && hits[0].point.distanceTo(center) <= m.halfWidth * 1.48) {
      pts.push(hits[0].point.clone().addScaledVector(radial, bandOffset));
    } else {
      const rx = m.halfWidth * 1.04;
      const rz = Math.max(0.055, (m.frontZ - m.backZ) * 0.54);
      pts.push(new THREE.Vector3(m.centerX + Math.cos(th) * rx, y, m.centerZ + Math.sin(th) * rz));
    }
  }
  const frontHit = projectSurfaceRay(
    new THREE.Vector3(m.centerX, y, m.centerZ + 0.6),
    new THREE.Vector3(0, 0, -1),
    pts[Math.floor(segs / 4)],
    new THREE.Vector3(0, 0, 1)
  );
  return { pts, anchorPt: frontHit.point };
}

function sampleKneeRing(y, bandOffset = 0.005) {
  const a = state.anchors;
  const j = state.joints;
  const center = j.calfL
    ? new THREE.Vector3(j.calfL.x, j.calfL.y + 0.02, j.calfL.z)
    : new THREE.Vector3(0.085, y + 0.02, a.zTorsoMid);
  const targetMeshes = getRaycastMeshes();
  const ray = new THREE.Raycaster();
  const pts = [];
  const segs = 24;
  for (let i = 0; i <= segs; i++) {
    const th = (i / segs) * Math.PI * 2;
    const radial = new THREE.Vector3(Math.cos(th), 0, Math.sin(th));
    const origin = center.clone().addScaledVector(radial, 0.14);
    ray.set(origin, radial.clone().negate());
    const hits = intersectVisibleSurfaces(ray, targetMeshes);
    if (hits.length > 0 && hits[0].point.distanceTo(center) <= 0.11) {
      pts.push(hits[0].point.clone().addScaledVector(radial, bandOffset));
    } else {
      pts.push(center.clone().addScaledVector(radial, 0.058));
    }
  }
  const frontHit = projectSurfaceRay(
    new THREE.Vector3(center.x, center.y, center.z + 0.4),
    new THREE.Vector3(0, 0, -1),
    new THREE.Vector3(center.x, center.y, center.z + 0.06),
    new THREE.Vector3(0, 0, 1)
  );
  return { pts, anchorPt: frontHit.point };
}

function sampleArmDermatomeStrip(armOffset) {
  const a = state.anchors;
  const j = state.joints;
  const pSh = j.upperArmL
    ? j.upperArmL.clone()
    : new THREE.Vector3(a.shoulderHalfWidth * 1.12, a.yClavicle - 0.04, a.zTorsoMid);
  const pElb = j.forearmL
    ? j.forearmL.clone()
    : new THREE.Vector3(a.shoulderHalfWidth * 1.55, a.ySubcostal, a.zTorsoMid);
  const pWri = j.handL
    ? j.handL.clone()
    : new THREE.Vector3(a.shoulderHalfWidth * 2.05, a.yPubis + 0.04, a.zTorsoMid);

  const dir = new THREE.Vector3(
    armOffset.x || 0.25,
    armOffset.y || 0.1,
    armOffset.z || 0.9
  ).normalize();

  const waypoints = [pSh, pElb, pWri];
  const pts = [];
  const targetMeshes = getRaycastMeshes();
  const ray = new THREE.Raycaster();

  for (let i = 0; i < waypoints.length - 1; i++) {
    for (let s = 0; s <= 5; s++) {
      const base = new THREE.Vector3().lerpVectors(waypoints[i], waypoints[i + 1], s / 5);
      const origin = base.clone().addScaledVector(dir, 0.35);
      ray.set(origin, dir.clone().negate());
      const hits = intersectVisibleSurfaces(ray, targetMeshes);
      if (hits.length > 0 && hits[0].point.distanceTo(base) <= 0.12) {
        pts.push(hits[0].point.clone().addScaledVector(dir, 0.005));
      } else {
        pts.push(base.clone().addScaledVector(dir, 0.038));
      }
    }
  }
  const anchorPt = pts[Math.floor(pts.length * 0.62)] || pElb;
  return { pts, anchorPt, isFront: (armOffset.z ?? 1) >= 0 };
}

function createFeaturePin({ label, color, pos3D, isFront = true, side = 'front', onClick }) {
  const { svg, layer } = ensureDomLayers();
  const el = document.createElement('button');
  el.type = 'button';
  el.className = 'landmark-dot overlay-pin feature-pin';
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

  activeFeaturePins.push({
    el,
    lineEl,
    dotEl,
    pos3D,
    isFront,
    side,
    w: 84,
    h: 22,
    visible: false,
  });
}

function resolveClinicalLandmark3D(item) {
  const customOverride = item.id ? resolveSmartZone3DPoint(item.id) : null;
  if (customOverride?.isUserOverride) {
    return customOverride;
  }

  const a = state.anchors;
  const j = state.joints;

  if (item.probeType === 'mcburney') {
    // 1/3 lateral from Right ASIS toward Umbilicus
    const y = THREE.MathUtils.lerp(a.yIntertubercular, a.yPubis, 0.34);
    const m = getTorsoMetricsAtY(state.silhouetteProfile, y, a.torsoHalfWidth, a.zTorsoMid);
    const x = m.centerX - 0.56 * m.halfWidth;
    const hit = projectSurfaceRay(
      new THREE.Vector3(x, y, m.centerZ + 1.2),
      new THREE.Vector3(0, 0, -1),
      new THREE.Vector3(x, y, m.centerZ + 0.085),
      new THREE.Vector3(0, 0, 1)
    );
    return {
      point: hit.point,
      normal: hit.normal,
      cameraTarget: hit.point.clone(),
      cameraPos: hit.point.clone().add(new THREE.Vector3(-0.18, 0.06, 1.05)),
    };
  }

  if (item.probeType === 'ventrogluteal') {
    const y = THREE.MathUtils.lerp(a.yIntertubercular, a.yPubis, 0.76);
    const m = getTorsoMetricsAtY(state.silhouetteProfile, y, a.torsoHalfWidth, a.zTorsoMid);
    const lateralX = j.thighL ? Math.max(j.thighL.x + 0.08, m.centerX + m.halfWidth) : m.centerX + m.halfWidth;
    const hit = projectSurfaceRay(
      new THREE.Vector3(lateralX + 0.75, y, m.centerZ + 0.03),
      new THREE.Vector3(-1, 0, -0.05),
      new THREE.Vector3(lateralX, y, m.centerZ),
      new THREE.Vector3(1, 0, 0)
    );
    return {
      point: hit.point,
      normal: hit.normal,
      cameraTarget: hit.point.clone(),
      cameraPos: hit.point.clone().add(new THREE.Vector3(1.12, 0.08, 0.32)),
    };
  }

  return resolveZone3DPoint(item.zone);
}

function buildAbdomenRegionsLayer() {
  const a = state.anchors;
  const subMode = state.abdomenMapStyle || '9regions';

  if (subMode === '4quadrants') {
    // Transumbilical horizontal + Midline vertical
    const hLine = sampleAnteriorCurveHorizontal(a.yUmbilicus, -0.92, 0.92, 18);
    const vLine = sampleAnteriorCurveVertical(0, a.yXiphoid, a.yPubis, 18);
    const topLine = sampleAnteriorCurveHorizontal(a.yXiphoid, -0.82, 0.82, 14);
    const botLine = sampleAnteriorCurveHorizontal(a.yPubis, -0.78, 0.78, 14);

    addContourLine(featureMapGroup, hLine, 0x38bdf8, 0.95);
    addContourLine(featureMapGroup, vLine, 0x38bdf8, 0.95);
    addContourLine(featureMapGroup, topLine, 0x94a3b8, 0.42);
    addContourLine(featureMapGroup, botLine, 0x94a3b8, 0.42);

    for (const q of ABDOMEN_4_QUADRANTS) {
      const y = THREE.MathUtils.lerp(a.yXiphoid, a.yPubis, q.yT);
      const m = getTorsoMetricsAtY(state.silhouetteProfile, y, a.torsoHalfWidth, a.zTorsoMid);
      const x = m.centerX + q.normX * m.halfWidth;
      const hit = projectSurfaceRay(
        new THREE.Vector3(x, y, m.centerZ + 0.9),
        new THREE.Vector3(0, 0, -1),
        new THREE.Vector3(x, y, m.centerZ + 0.085),
        new THREE.Vector3(0, 0, 1)
      );
      addSurfacePinMesh(featureMapGroup, hit.point, hit.normal, new THREE.Color(q.color).getHex(), 0.014);
      createFeaturePin({
        label: q.short,
        color: q.color,
        pos3D: hit.point,
        isFront: true,
        side: 'front',
        onClick: () => {
          placeSurfaceMarker(hit.point, hit.normal);
          smoothCameraTo(hit.point.clone().add(new THREE.Vector3(0, 0.05, 1.08)), hit.point.clone(), 420);
          if (onFeatureSelectCb) onFeatureSelectCb('abdomen_quadrant', q);
        },
      });
    }
    return;
  }

  // 9 Abdominal Regions: Subcostal + Intertubercular horizontal, Right/Left MCL vertical
  const subcostalLine = sampleAnteriorCurveHorizontal(a.ySubcostal, -0.92, 0.92, 18);
  const intertubLine = sampleAnteriorCurveHorizontal(a.yIntertubercular, -0.92, 0.92, 18);
  const xiphoidLine = sampleAnteriorCurveHorizontal(a.yXiphoid, -0.82, 0.82, 14);
  const pubisLine = sampleAnteriorCurveHorizontal(a.yPubis, -0.78, 0.78, 14);
  const leftMclLine = sampleAnteriorCurveVertical(0.34, a.yXiphoid, a.yPubis, 18);
  const rightMclLine = sampleAnteriorCurveVertical(-0.34, a.yXiphoid, a.yPubis, 18);

  addContourLine(featureMapGroup, subcostalLine, 0xf59e0b, 0.95);
  addContourLine(featureMapGroup, intertubLine, 0xf59e0b, 0.95);
  addContourLine(featureMapGroup, leftMclLine, 0x38bdf8, 0.95);
  addContourLine(featureMapGroup, rightMclLine, 0x38bdf8, 0.95);
  addContourLine(featureMapGroup, xiphoidLine, 0xf43f5e, 0.55);
  addContourLine(featureMapGroup, pubisLine, 0x34d399, 0.55);

  const rowYs = [
    THREE.MathUtils.lerp(a.yXiphoid, a.ySubcostal, 0.50),
    THREE.MathUtils.lerp(a.ySubcostal, a.yIntertubercular, 0.50),
    THREE.MathUtils.lerp(a.yIntertubercular, a.yPubis, 0.50),
  ];

  for (const reg of ABDOMEN_9_REGIONS) {
    const y = rowYs[reg.row];
    const normX = reg.col * 0.60;
    const m = getTorsoMetricsAtY(state.silhouetteProfile, y, a.torsoHalfWidth, a.zTorsoMid);
    const x = m.centerX + normX * m.halfWidth;
    const hit = projectSurfaceRay(
      new THREE.Vector3(x, y, m.centerZ + 0.9),
      new THREE.Vector3(0, 0, -1),
      new THREE.Vector3(x, y, m.centerZ + 0.085),
      new THREE.Vector3(0, 0, 1)
    );
    addSurfacePinMesh(featureMapGroup, hit.point, hit.normal, new THREE.Color(reg.color).getHex(), 0.011);
    createFeaturePin({
      label: reg.short,
      color: reg.color,
      pos3D: hit.point,
      isFront: true,
      side: 'front',
      onClick: () => {
        placeSurfaceMarker(hit.point, hit.normal);
        smoothCameraTo(hit.point.clone().add(new THREE.Vector3(normX * 0.25, 0.04, 1.05)), hit.point.clone(), 420);
        if (onFeatureSelectCb) onFeatureSelectCb('abdomen_zone', { zoneId: reg.id, hit });
      },
    });
  }
}

function buildEnhancedDermatomesLayer() {
  const a = state.anchors;
  const filter = state.dermatomeFilter || 'all';
  const yMap = {
    C4: THREE.MathUtils.lerp(a.yNeckBase, a.yClavicle, 0.45),
    T4: a.yMidChest,
    T6: a.yXiphoid,
    T10: a.yUmbilicus,
    'T12/L1': a.yPubis - 0.01,
  };

  const items = filter === 'all'
    ? ENHANCED_DERMATOMES
    : ENHANCED_DERMATOMES.filter((d) => d.level === filter || d.group === filter);

  for (const d of items) {
    let sampled;
    let isFront = true;
    if (d.kind === 'torso_ring') {
      sampled = sampleTorsoFullRing(yMap[d.level]);
    } else if (d.kind === 'knee_ring') {
      sampled = sampleKneeRing(a.yKnee);
    } else if (d.kind === 'arm_strip') {
      sampled = sampleArmDermatomeStrip(d.armOffset);
      isFront = sampled.isFront;
    }

    if (!sampled) continue;
    addContourLine(featureMapGroup, sampled.pts, d.hex, 0.95);
    createFeaturePin({
      label: d.level,
      color: d.color,
      pos3D: sampled.anchorPt,
      isFront,
      side: isFront ? 'front' : 'back',
      onClick: () => {
        if (onFeatureSelectCb) onFeatureSelectCb('dermatome', d);
      },
    });
  }
}

function buildClinicalLandmarksLayer() {
  const filter = state.clinicalLandmarkFilter || 'all';
  const items = filter === 'all'
    ? CLINICAL_LANDMARKS
    : CLINICAL_LANDMARKS.filter((lm) => lm.group === filter);

  for (const item of items) {
    const resolved = resolveClinicalLandmark3D(item);
    if (!resolved) continue;
    const grpMeta = CLINICAL_LANDMARK_GROUPS[item.group] || CLINICAL_LANDMARK_GROUPS.cardiac;

    addSurfacePinMesh(clinicalLandmarksGroup, resolved.point, resolved.normal, grpMeta.hex, 0.015);
    createFeaturePin({
      label: item.label,
      color: grpMeta.color,
      pos3D: resolved.point,
      isFront: item.side !== 'back',
      side: item.side || 'front',
      onClick: () => {
        placeSurfaceMarker(resolved.point, resolved.normal);
        smoothCameraTo(resolved.cameraPos, resolved.cameraTarget, 440);
        if (onFeatureSelectCb) onFeatureSelectCb('clinical_landmark', item);
      },
    });
  }
}

export function setFeatureOverlaySelectHandler(fn) {
  onFeatureSelectCb = fn;
}

export function cacheFeatureOverlayDimensions() {
  for (const p of activeFeaturePins) {
    const rect = p.el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      p.w = rect.width;
      p.h = rect.height;
    }
  }
}

/**
 * Explicitly disposes every Geometry, Material, and DOM element created by feature overlays
 * to guarantee zero WebGL / RAM leaks on toggle-off or model switch.
 */
export function clearFeatureOverlays() {
  if (featureMapGroup) {
    clearGroupDeep(featureMapGroup);
    featureMapGroup.visible = false;
  }
  if (clinicalLandmarksGroup) {
    clearGroupDeep(clinicalLandmarksGroup);
    clinicalLandmarksGroup.visible = false;
  }

  const layer = document.getElementById('feature-overlay-pins');
  const svg = document.getElementById('feature-overlay-lines');
  if (layer) {
    layer.innerHTML = '';
    layer.classList.add('hidden');
  }
  if (svg) {
    svg.innerHTML = '';
    svg.classList.add('hidden');
  }
  activeFeaturePins = [];
  requestRender('feature-overlay-clear');
}

let customLayerBuilder = null;

let referredPainLayerBuilder = null;

/**
 * Extension hook for Phase 2 Mastery Heatmap layer so it shares the same clean disposal & projection pipeline.
 */
export function registerHeatmapLayerBuilder(fn) {
  customLayerBuilder = fn;
}

/**
 * Extension hook for Package C Referred Pain 3D layer so it shares clean disposal & projection pipeline.
 */
export function registerReferredPainLayerBuilder(fn) {
  referredPainLayerBuilder = fn;
}

let featureOverlaysDirty = true;
let lastFeatureCamSig = '';

/**
 * Rebuilds active Multi-Layer 3D Maps (9 Abdominal Regions, Enhanced Dermatomes, Referred Pain, Mastery Heatmap)
 * and/or the independent Clinical Landmarks overlay from current Calibration Anchors.
 */
export function rebuildFeatureOverlays() {
  clearFeatureOverlays();
  if (!getActiveModelGroup()) return;

  ensureSceneGroups();
  const mode = state.overlayMode;
  const showMap =
    mode === 'abdomen9' ||
    mode === 'dermatomes_pro' ||
    mode === 'heatmap' ||
    (mode === 'referred' && Boolean(referredPainLayerBuilder));
  const showLandmarks = Boolean(state.showClinicalLandmarks);

  if (!showMap && !showLandmarks) return;

  const { svg, layer } = ensureDomLayers();
  svg.classList.remove('hidden');
  layer.classList.remove('hidden');

  if (showMap) {
    featureMapGroup.visible = true;
    if (mode === 'abdomen9') {
      buildAbdomenRegionsLayer();
    } else if (mode === 'dermatomes_pro') {
      buildEnhancedDermatomesLayer();
    } else if (mode === 'referred' && referredPainLayerBuilder) {
      referredPainLayerBuilder({
        group: featureMapGroup,
        addSurfacePinMesh,
        createFeaturePin,
        projectSurfaceRay,
        resolveZone3DPoint,
        onSelect: onFeatureSelectCb,
      });
    } else if (mode === 'heatmap' && customLayerBuilder) {
      customLayerBuilder({
        group: featureMapGroup,
        addSurfacePinMesh,
        createFeaturePin,
        onSelect: onFeatureSelectCb,
      });
    }
  }

  if (showLandmarks) {
    clinicalLandmarksGroup.visible = true;
    buildClinicalLandmarksLayer();
  }

  cacheFeatureOverlayDimensions();
  featureOverlaysDirty = true;
  lastFeatureCamSig = '';
  state.overlaysDirty = true;
  updateFeatureOverlays2D();
  requestRender('feature-overlay-rebuild');
}

/**
 * Marks feature overlay 2D projection as dirty (e.g. on viewport resize).
 */
export function markFeatureOverlaysDirty() {
  featureOverlaysDirty = true;
  lastFeatureCamSig = '';
}

/**
 * GPU-composited 2D projection & anti-overlap pass for feature overlay pins.
 * Tracks camera projection signature independently so it works alongside any base overlay.
 */
export function updateFeatureOverlays2D() {
  if (activeFeaturePins.length === 0 || !camera) return;

  const pe = camera.projectionMatrix.elements;
  const we = camera.matrixWorld.elements;
  const camSig = `${pe[0].toFixed(4)}:${pe[8].toFixed(4)}:${we[12].toFixed(4)}:${we[13].toFixed(4)}:${we[14].toFixed(4)}:${we[0].toFixed(4)}:${we[10].toFixed(4)}:${window.innerWidth}x${window.innerHeight}`;

  if (!featureOverlaysDirty && !state.overlaysDirty && !state.isCameraDragging && camSig === lastFeatureCamSig) {
    return;
  }
  featureOverlaysDirty = false;
  lastFeatureCamSig = camSig;

  const w = window.innerWidth;
  const h = window.innerHeight;
  const zMid = state.anchors?.zTorsoMid || 0;
  const camSideFront = camera.position.z >= zMid;
  const camSideRight = camera.position.x < -0.5;
  const camSideLeft = camera.position.x > 0.5;

  const visibleItems = [];
  for (const m of activeFeaturePins) {
    let sideVisible = m.isFront === camSideFront;
    if (m.side === 'left') {
      sideVisible = camSideLeft || camSideFront;
    } else if (m.side === 'right') {
      sideVisible = camSideRight || camSideFront;
    } else if (m.side === 'all') {
      sideVisible = true;
    }

    if (!sideVisible) {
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

  // 4-pass fast AABB separation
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

  const rightMargin = w <= 560 ? 44 : 12;
  for (const item of visibleItems) {
    const cx = THREE.MathUtils.clamp(item.x, item.w * 0.5 + 8, w - item.w * 0.5 - rightMargin);
    const cy = THREE.MathUtils.clamp(item.y, 108, h - 54);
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
      m.lineEl.style.opacity = '0.72';
      m.dotEl.setAttribute('cx', item.origX.toFixed(1));
      m.dotEl.setAttribute('cy', item.origY.toFixed(1));
      m.dotEl.style.opacity = '0.95';
    } else {
      m.lineEl.style.opacity = '0';
      m.dotEl.style.opacity = '0';
    }
  }
}
