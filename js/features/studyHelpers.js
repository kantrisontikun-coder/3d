import { ANATOMY_ZONES } from '../data/anatomyZones.js';

export const SM2_STORAGE_KEY = 'AnatomyProbeSm2Schedule_v1';
export const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Curated High-Yield "Often-Confused / Exam Pitfalls" comparison callouts
 * keyed directly to exact ANATOMY_ZONES IDs.
 */
export const EXAM_PITFALLS = {
  heart_aortic: {
    pair: 'Aortic (2nd R ICS) vs Pulmonic (2nd L ICS)',
    compare:
      'Aortic area อยู่ฝั่ง "ขวา" ของกระดูกสันอก (2nd Right ICS) แม้ลิ้นเอออร์ติกจริงจะอยู่กลางอก เพราะเสียงไหลตามทิศทาง Ascending Aorta ส่วนฝั่ง "ซ้าย" (2nd Left ICS) คือ Pulmonic area — จำง่ายว่า "Ape To Man" (A=2R, P=2L, E=3L, T=4L, M=5L MCL)',
    tip: 'ข้อสอบชอบสลับซ้าย-ขวาที่ช่องซี่โครงที่ 2 ระดับ Sternal Angle of Louis!',
  },
  heart_pulmonic: {
    pair: 'Pulmonic (2nd L ICS) vs Aortic (2nd R ICS)',
    compare:
      'Pulmonic area อยู่ช่องซี่โครงที่ 2 "ซ้าย" ชิดขอบ Sternum (2nd Left ICS) ใช้ฟัง S2 splitting ขณะหายใจเข้า ต่างจาก Aortic area ที่อยู่ฝั่ง "ขวา" (2nd Right ICS)',
    tip: 'คลำ Sternal Angle (ซี่โครงที่ 2) แล้วเลื่อนลง 1 ช่องไปทางซ้ายเสมอ',
  },
  heart_tricuspid: {
    pair: 'Tricuspid (4th–5th L Sternal Border) vs Mitral / PMI (5th L ICS, MCL)',
    compare:
      'Tricuspid area อยู่ชิดขอบซ้ายส่วนล่างของ Sternum (4th–5th L ICS) ส่วน Mitral / PMI ขยับออกไปด้านข้างที่แนวกึ่งกลางไหปลาร้า (5th L ICS, Mid-Clavicular Line)',
    tip: 'เสียงฟู่ฝั่งขวา (Tricuspid) ดังขึ้นตอนหายใจเข้า (Carvallo\'s sign) ส่วน Mitral มักร้าวไปรักแร้ซ้าย',
  },
  heart_mitral: {
    pair: 'Mitral / PMI (5th L ICS, MCL) vs Tricuspid (4th–5th L LSB)',
    compare:
      'Mitral area อยู่ที่ยอดหัวใจ (Apex / PMI) ตรง 5th Left ICS ตัดแนว Mid-Clavicular Line (ห่างจาก Sternum ออกมาประมาณ 7–9 ซม.) ไม่ใช่ชิดขอบ Sternum เหมือน Tricuspid',
    tip: 'หาก PMI เลื่อนออกนอก MCL ไปทาง Mid-Axillary Line แสดงว่าหัวใจห้องล่างซ้ายโต (Cardiomegaly)',
  },
  wrist_hand: {
    pair: 'Radial Side (ฝั่งนิ้วโป้ง / Lateral) vs Ulnar Side (ฝั่งนิ้วก้อย / Medial)',
    compare:
      'ในท่ากายวิภาคมาตรฐาน (Anatomical Position หงายฝ่ามือ) กระดูก Radius และชีพจร Radial อยู่ด้านนอกฝั่ง "นิ้วหัวแม่มือ" (Lateral) ส่วน Ulna และชีพจร Ulnar อยู่ด้านในฝั่ง "นิ้วก้อย" (Medial)',
    tip: 'จำว่า "Radial = Thumb (นิ้วโป้ง)" และอย่าใช้นิ้วโป้งผู้ตรวจคลำชีพจรผู้ป่วยเพราะจะสับสนกับชีพจรตัวเอง',
  },
  forearm: {
    pair: 'Radial (Lateral / Thumb) vs Ulnar (Medial / Pinky) & C6 vs C8',
    compare:
      'ขอบนอกปลายแขนฝั่งนิ้วโป้งคือแนว Radial (Dermatome C6) ส่วนขอบในฝั่งนิ้วก้อยคือแนว Ulnar (Dermatome C8) ระวังสับสนเวลาคว่ำมือ (Pronation) เพราะกระดูก Radius จะไขว้ทับ Ulna',
    tip: 'อ้างอิง Medial/Lateral จากท่าหงายฝ่ามือ (Supination) เสมอ!',
  },
  neck_carotid: {
    pair: 'Carotid Artery Pulse vs Internal Jugular Vein (JVP)',
    compare:
      'Carotid artery อยู่ลึกกว่า คลำได้แรงเต้นชัด 1 ยอด (Monophasic) กดเบาๆ ไม่ยุบ และไม่เปลี่ยนตามการหายใจ ส่วน Internal Jugular Vein (JVP) มองเห็นคลื่น 2 ยอด (Biphasic a-v) คลำไม่รู้สึกเต้น กดเบาๆ ยุบได้ และลดระดับลงเวลาหายใจเข้า',
    tip: 'ห้ามคลำ Carotid พร้อมกันทั้งสองข้าง และอย่ากดสูงถึงมุมกราม (Carotid Sinus)',
  },
  neck_supraclavicular: {
    pair: 'Dermatome C4 (บ่า/ไหปลาร้า) vs T4 (ราวนม) vs T10 (สะดือ)',
    compare:
      'C4 ปกคลุมแนวบ่าและเหนือกระดูกไหปลาร้า (รับสัญญาณปวดร้าวจาก Phrenic nerve C3–C5 ด้วย) ส่วนใต้ไหปลาร้าลงมาจะข้าม C5–T1 (ที่ไปเลี้ยงแขน) แล้วต่อด้วย T2 ทันที! ระวังข้อสอบหลอกว่าระดับอกบนคือ C5/C6',
    tip: 'จำจุดเช็กหลัก: C4 = ไหปลาร้า/บ่า, T4 = ราวนม, T10 = สะดือ',
  },
  chest_right_lung: {
    pair: 'Mid-Clavicular Line (MCL) vs Mid-Axillary Line (MAL) & Dermatome T4',
    compare:
      'แนวราวนม (T4) ตรงกับ 4th ICS ด้านหน้าตัดกับ Mid-Clavicular Line (MCL) ส่วนการใส่สายระบายทรวงอก (Chest Tube) จะทำที่ด้านข้างแนว Mid-Axillary Line (4th–5th ICS Triangle of Safety) ไม่ใช่ด้านหน้า',
    tip: 'ข้อสอบมักถามความต่างระหว่างจุดเจาะ Needle Decompression (2nd ICS MCL หรือ 4–5th ICS AAL/MAL) กับ Chest Tube (4–5th ICS MAL)',
  },
  chest_left_lung: {
    pair: 'Mid-Clavicular Line (MCL) vs Mid-Axillary Line (MAL)',
    compare:
      'Mid-Clavicular Line ลากดิ่งลงจากกึ่งกลางไหปลาร้าผ่านแนวนม/PMI (5th ICS) ส่วน Mid-Axillary Line ลากดิ่งลงจากจุดกึ่งกลางรักแร้ด้านข้าง (จุดใส่ Chest Tube)',
    tip: 'แทงเข็ม/ใส่สายเหนือ "ขอบบนของซี่โครงล่าง" เสมอ เพื่อหลบเส้นประสาท-หลอดเลือด Intercostal VAN ใต้ขอบล่างซี่โครง',
  },
  chest_lateral: {
    pair: 'Mid-Axillary Line (MAL) vs Mid-Clavicular Line (MCL)',
    compare:
      'Triangle of Safety (ขอบหน้า Pectoralis major, ขอบหลัง Latissimus dorsi, ฐานระดับ 5th ICS) อยู่ที่แนว Mid-Axillary / Anterior Axillary Line ด้านข้าง ไม่ใช่แนว MCL ด้านหน้า',
    tip: 'ระดับซี่โครงที่ 5 ด้านข้างปลอดภัยจากตับ/ม้ามและหลอดเลือด Internal thoracic ด้านหน้า',
  },
  right_iliac: {
    pair: "McBurney's Point (RLQ) vs Umbilicus (T10)",
    compare:
      "ไส้ติ่งอักเสบระยะแรกปวดตื้อรอบสะดือ (Umbilicus — Visceral T10) ก่อนจะย้ายมากดเจ็บชัดเจนที่ McBurney's point (1/3 นอกของเส้น ASIS ขวา–สะดือ — Parietal Somatic T12/L1)",
    tip: "อย่าสับสนกับ Murphy's point (ชายโครงขวา RUQ ของถุงน้ำดี) — McBurney อยู่ขวาล่าง RLQ!",
  },
  umbilical: {
    pair: "Umbilicus (T10) vs McBurney's Point (RLQ) & T4 vs T10 Dermatomes",
    compare:
      'ระดับสะดือคือ Dermatome T10 (หมอนรองกระดูก L3–L4) และเป็นจุดปวดระยะแรกของไส้ติ่งอักเสบ ส่วนจุดกดเจ็บระยะหลังคือ McBurney (RLQ) — ระวังสับสนลำดับ Dermatome: C4 (บ่า) → T4 (ราวนม) → T10 (สะดือ)',
    tip: 'คำจำง่าย: "T4 at the Teat (ราวนม), T10 at the Belly Button (สะดือ)"',
  },
  inguinal_femoral: {
    pair: 'ลำดับโครงสร้างขาหนีบ NAVEL (Lateral → Medial) vs Mid-Inguinal Point',
    compare:
      'เรียงจากด้านนอกเข้าด้านใน (Lateral → Medial): Nerve → Artery → Vein → Empty space → Lymphatics (NAVEL) — หลอดเลือดแดง Femoral อยู่กึ่งกลางระหว่าง ASIS กับ Pubic Symphysis และอยู่ "ด้านนอก" ต่อ Femoral Vein เสมอ',
    tip: 'เวลาเจาะเลือดดำ Femoral Vein ให้คลำชีพจรแดงก่อน แล้วแทงเข็มชิด "ด้านใน (Medial)" ต่อชีพจร!',
  },
  cubital_fossa: {
    pair: 'ลำดับโครงสร้างข้อพับแขน (Lateral → Medial: Radial N. – Biceps – Brachial A. – Median N.)',
    compare:
      'คลำเอ็น Biceps ตรงกลางข้อพับเป็นหลัก: ชีพจร Brachial artery อยู่ชิด "ด้านใน (Medial)" ต่อเอ็น Biceps และถัดเข้าด้านในอีกนิดคือ Median nerve (จำว่า "MBBR" จากในออกนอก)',
    tip: 'เจาะเลือดที่ Median cubital vein ระวังแทงลึกทะลุ Bicipital aponeurosis โดน Brachial artery หรือ Median nerve',
  },
  shoulder_deltoid: {
    pair: 'Deltoid IM (ใต้ Acromion 2–3 นิ้ว) vs Axillary Nerve Danger Zone',
    compare:
      'จุดฉีดยา Deltoid ที่ปลอดภัยอยู่ต่ำกว่าขอบล่าง Acromion 2–3 นิ้วมือ (3–5 ซม.) หากฉีด "สูงเกิน" เสี่ยงโดน Subacromial bursa (SIRVA) แต่ถ้าฉีด "ต่ำเกิน" ใกล้แนวรักแร้เสี่ยงบาดเจ็บ Axillary nerve และ Radial nerve',
    tip: 'จำกรอบสามเหลี่ยมกลับหัวใต้ Acromion และเหนือแนวรักแร้เสมอ',
  },
  gluteal: {
    pair: 'Ventrogluteal (ปลอดภัยสุด) vs Dorsogluteal (เสี่ยง Sciatic Nerve)',
    compare:
      'Dorsogluteal (สะโพกหลัง) ต้องแบ่งก้นเป็น 4 ส่วนแล้วฉีดเฉพาะ Upper Outer Quadrant เท่านั้นเพื่อหลบ Sciatic nerve แต่ปัจจุบันแนะนำ Ventrogluteal (ด้านข้างสะโพก ระหว่าง ASIS–Iliac crest–Greater trochanter) เพราะปลอดภัยกว่า',
    tip: 'ห้ามฉีดยาเข้า Lower Inner หรือ Lower Outer ของก้นเด็ดขาด!',
  },
  cranium_frontal: {
    pair: 'Frontal / Glabella vs Supraorbital Notch (CN V1)',
    compare:
      'หน้าผาก (Frontal bone) อยู่เหนือสันคิ้วและรับความรู้สึกผ่านแขนง Ophthalmic nerve (CN V1 — Supraorbital / Supratrochlear) ต่างจากโหนกแก้มใต้ตาที่เป็น Maxillary nerve (CN V2)',
    tip: 'งูสวัดขึ้นหน้าผากถึงปลายจมูก (Hutchinson\'s sign) บ่งชี้การติดเชื้อ CN V1 เสี่ยงกระจกตาอักเสบ',
  },
  cva_right: {
    pair: 'CVA (มุมซี่โครงที่ 12 + กล้ามเนื้อหลัง — ไต) vs Lumbar Paraspinal (กล้ามเนื้อหลัง)',
    compare:
      'Costovertebral Angle (CVA) อยู่สูงกว่าเอวเล็กน้อยตรงมุมระหว่างซี่โครงซี่ที่ 12 กับขอบนอก Erector spinae เคาะเจ็บลึกใน Pyelonephritis/Renal colic ต่างจากปวดหลังล่างระดับ L4–S1 จากกล้ามเนื้อหรือหมอนรองกระดูก',
    tip: 'วางฝ่ามือซ้ายแนบมุมซี่โครงที่ 12 แล้วใช้สันหมัดขวาเคาะเบาๆ (Fist Percussion) เทียบสองข้าง',
  },
  cva_left: {
    pair: 'CVA ซ้าย (ไตซ้ายระดับ T12–L2) vs ม้าม/ชายโครงซ้าย',
    compare:
      'ไตซ้ายวางตัวสูงกว่าไตขวาเล็กน้อย (ระดับ T11–L2) เคาะตรวจที่มุมซี่โครงที่ 12 ด้านหลัง (CVA) ต่างจากม้ามที่ตรวจคลำ/เคาะบริเวณชายโครงซ้ายด้านหน้า-ข้าง (Traube\'s space)',
    tip: 'เทียบแรงเคาะ CVA ทั้งฝั่งซ้ายและขวาทุกครั้งเพื่อแยกความเจ็บเฉพาะข้าง',
  },
};

export function getExamPitfallForZone(zoneId) {
  return EXAM_PITFALLS[zoneId] || null;
}

/**
 * Pure SM-2 Lite spaced-repetition update built on top of existing `studyStats`.
 * - Correct: repetitions += 1; interval = 1d -> 6d -> round(prev * easeFactor); easeFactor += 0.10 (max 3.0)
 * - Wrong: repetitions = 0; interval = 1d; easeFactor -= 0.22 (min 1.3); nextReviewAt = now (due immediately!)
 */
export function computeSm2ReviewUpdate(prevStat, isCorrect, now = Date.now()) {
  const prevReps = Math.max(0, Math.floor(Number(prevStat?.repetitions || 0)));
  const prevInterval = Math.max(0, Number(prevStat?.interval || 0));
  const prevEase = Number.isFinite(Number(prevStat?.easeFactor))
    ? Math.max(1.3, Math.min(3.0, Number(prevStat.easeFactor)))
    : 2.5;

  let repetitions;
  let interval;
  let easeFactor;
  let nextReviewAt;

  if (isCorrect) {
    repetitions = prevReps + 1;
    if (repetitions === 1) interval = 1;
    else if (repetitions === 2) interval = 6;
    else interval = Math.max(1, Math.round(Math.max(1, prevInterval) * prevEase));

    easeFactor = Number(Math.min(3.0, Math.max(1.3, prevEase + 0.1)).toFixed(2));
    nextReviewAt = now + interval * DAY_MS;
  } else {
    repetitions = 0;
    interval = 1;
    easeFactor = Number(Math.max(1.3, prevEase - 0.22).toFixed(2));
    // Due immediately for review today
    nextReviewAt = now;
  }

  return {
    repetitions,
    interval,
    easeFactor,
    nextReviewAt,
  };
}

/**
 * Returns zone IDs that are "Due Today" (nextReviewAt <= now, or previously wrong without schedule).
 * Sorted most-overdue / weakest first.
 */
export function getDueTodayZoneIds(studyStats, zones = ANATOMY_ZONES, { category = 'all', now = Date.now() } = {}) {
  const entries = [];
  const iter = studyStats instanceof Map
    ? Array.from(studyStats.entries())
    : Object.entries(studyStats || {});

  for (const [zoneId, st] of iter) {
    const z = zones[zoneId];
    if (!z) continue;
    if (category !== 'all' && z.cat !== category) continue;

    const attempts = Number(st?.attempts || 0);
    if (attempts <= 0) continue;

    const nextRev = Number(st?.nextReviewAt);
    const hasSchedule = Number.isFinite(nextRev) && nextRev > 0;
    const isDue = hasSchedule
      ? nextRev <= now
      : Number(st?.wrongCount || 0) > 0;

    if (isDue) {
      entries.push({
        zoneId,
        overdueMs: hasSchedule ? now - nextRev : DAY_MS,
        wrongCount: Number(st?.wrongCount || 0),
        easeFactor: Number(st?.easeFactor || 2.5),
      });
    }
  }

  entries.sort(
    (a, b) =>
      b.overdueMs - a.overdueMs ||
      a.easeFactor - b.easeFactor ||
      b.wrongCount - a.wrongCount
  );
  return entries.map((e) => e.zoneId);
}

export function countDueTodayZones(studyStats, zones = ANATOMY_ZONES, now = Date.now()) {
  return getDueTodayZoneIds(studyStats, zones, { category: 'all', now }).length;
}

export function loadSm2ScheduleMap() {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(SM2_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function saveSm2ScheduleEntry(zoneId, sm2) {
  if (!zoneId || !sm2 || typeof window === 'undefined' || !window.localStorage) return;
  try {
    const map = loadSm2ScheduleMap();
    map[zoneId] = {
      repetitions: sm2.repetitions || 0,
      interval: sm2.interval || 1,
      easeFactor: sm2.easeFactor || 2.5,
      nextReviewAt: sm2.nextReviewAt || 0,
    };
    window.localStorage.setItem(SM2_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota issues
  }
}

export function saveAllSm2ScheduleMap(map) {
  if (!map || typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(SM2_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

/**
 * Merges persisted SM-2 fields from localStorage onto in-memory `state.studyStats` Map cleanly.
 */
export function hydrateSm2OntoStudyStats(studyStatsMap) {
  if (!(studyStatsMap instanceof Map)) return;
  const sm2Map = loadSm2ScheduleMap();
  for (const [zoneId, sm2] of Object.entries(sm2Map)) {
    const existing = studyStatsMap.get(zoneId);
    if (!existing) continue;
    studyStatsMap.set(zoneId, {
      ...existing,
      repetitions: Number(sm2.repetitions || 0),
      interval: Number(sm2.interval || 1),
      easeFactor: Number(sm2.easeFactor || 2.5),
      nextReviewAt: Number(sm2.nextReviewAt || 0),
    });
  }
}

/**
 * Updates the "ถึงเวลาทวนวันนี้ (Due)" badge counter inside the Quiz banner.
 */
export function syncDueTodayBadgeUI(studyStatsMap) {
  if (typeof document === 'undefined') return;
  const count = countDueTodayZones(studyStatsMap);
  const badge = document.getElementById('quiz-due-count');
  if (badge) {
    badge.textContent = String(count);
    badge.classList.toggle('has-due', count > 0);
  }
}

/**
 * Renders the collapsible "จุดที่มักจำสลับ (Exam Pitfalls)" callout inside Info Card.
 */
export function syncExamPitfallUI(zoneId) {
  if (typeof document === 'undefined') return;
  const box = document.getElementById('exam-pitfall-box');
  if (!box) return;
  const pitfall = getExamPitfallForZone(zoneId);
  if (!pitfall) {
    box.classList.add('hidden');
    box.open = false;
    return;
  }
  const pairEl = document.getElementById('exam-pitfall-pair');
  const compareEl = document.getElementById('exam-pitfall-compare');
  const tipEl = document.getElementById('exam-pitfall-tip');
  if (pairEl) pairEl.textContent = pitfall.pair;
  if (compareEl) compareEl.textContent = pitfall.compare;
  if (tipEl) tipEl.textContent = pitfall.tip;
  box.open = false;
  box.classList.remove('hidden');
}

/**
 * Offline 0 KB Medical English Pronunciation via Web Speech API (`en-US`, rate `0.9`).
 */
export function isMedicalTtsSupported() {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance === 'function';
}

export function speakMedicalTerm(text, { showToast } = {}) {
  const clean = String(text || '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[\/•—–]+/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return false;

  if (!isMedicalTtsSupported()) {
    showToast?.('เบราว์เซอร์นี้ไม่รองรับเสียงอ่านศัพท์อัตโนมัติ (SpeechSynthesis)');
    return false;
  }

  try {
    window.speechSynthesis.cancel();
    const utter = new window.SpeechSynthesisUtterance(clean);
    utter.lang = 'en-US';
    utter.rate = 0.9;
    utter.pitch = 1.0;

    const voices = window.speechSynthesis.getVoices ? window.speechSynthesis.getVoices() : [];
    const enVoice =
      voices.find((v) => /en[-_]US/i.test(v.lang) && /samantha|ava|alex|google|natural/i.test(v.name)) ||
      voices.find((v) => /en[-_]US/i.test(v.lang)) ||
      voices.find((v) => /^en/i.test(v.lang));
    if (enVoice) utter.voice = enVoice;

    window.speechSynthesis.speak(utter);
    return true;
  } catch {
    showToast?.('ไม่สามารถเล่นเสียงอ่านศัพท์ในขณะนี้');
    return false;
  }
}

let ttsBound = false;

export function initMedicalTtsUI({ showToast } = {}) {
  const btn = document.getElementById('btn-tts-pronounce');
  if (!btn) return;
  if (!isMedicalTtsSupported()) {
    btn.classList.add('hidden');
    return;
  }
  if (ttsBound) return;
  ttsBound = true;

  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const enText = document.getElementById('card-title-en')?.textContent || '';
    if (!enText.trim()) return;
    btn.classList.add('is-speaking');
    speakMedicalTerm(enText, { showToast });
    setTimeout(() => btn.classList.remove('is-speaking'), 900);
  });
}

let shortcutsBound = false;
let keydownListener = null;

function isTypingTarget(target) {
  if (!target) return false;
  const tag = (target.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
  if (target.isContentEditable) return true;
  return false;
}

/**
 * Keyboard Shortcuts for iPad Hardware Keyboard & Desktop:
 * - 1..5: Camera presets (Front / Back / Left / Right / Reset)
 * - Space: Toggle Clothes X-Ray
 * - M: Toggle Matte Clay mode
 * - D: Toggle Sketch Drawing mode
 * - Esc: Close open panels / exit active modes
 * Strictly disabled while focus is inside `<input>`, `<textarea>`, or `<select>`.
 */
export function initKeyboardShortcuts({
  onCameraPreset,
  onToggleXray,
  onToggleMatteClay,
  onToggleSketch,
  onEscape,
} = {}) {
  if (shortcutsBound || typeof window === 'undefined') return;
  shortcutsBound = true;

  keydownListener = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (isTypingTarget(e.target)) return;

    const key = e.key;
    if (key === '1') {
      e.preventDefault();
      onCameraPreset?.('front');
    } else if (key === '2') {
      e.preventDefault();
      onCameraPreset?.('back');
    } else if (key === '3') {
      e.preventDefault();
      onCameraPreset?.('left');
    } else if (key === '4') {
      e.preventDefault();
      onCameraPreset?.('right');
    } else if (key === '5') {
      e.preventDefault();
      onCameraPreset?.('reset');
    } else if (key === ' ' || e.code === 'Space') {
      e.preventDefault();
      onToggleXray?.();
    } else if (key === 'm' || key === 'M') {
      e.preventDefault();
      onToggleMatteClay?.();
    } else if (key === 'd' || key === 'D') {
      e.preventDefault();
      onToggleSketch?.();
    } else if (key === 'Escape') {
      onEscape?.();
    }
  };

  window.addEventListener('keydown', keydownListener);
}

export function disposeKeyboardShortcuts() {
  if (keydownListener && typeof window !== 'undefined') {
    window.removeEventListener('keydown', keydownListener);
    keydownListener = null;
  }
  shortcutsBound = false;
}
