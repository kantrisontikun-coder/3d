import { state } from '../state.js';
import { ANATOMY_ZONES, QUIZ_CATEGORIES, QUIZ_POOL } from '../data/anatomyZones.js';
import { CLINICAL_VIGNETTES } from '../data/clinicalVignettes.js';
import { resolveZone3DPoint as baseResolveZone3DPoint } from '../engine/anatomyClassifier.js';
import { resolveSmartZone3DPoint } from '../features/precisionAnchors.js';
import {
  placeSurfaceMarker,
  smoothCameraTo,
  hintPinGroup,
  getActiveModelGroup,
} from '../engine/sceneManager.js';
import { saveUserPrefs, recordZoneStudyResult } from '../storage/modelStore.js';
import { showInfoCard, hideInfoCard } from './infoCard.js';
import {
  CLINICAL_QUIZ_TARGETS,
  evaluateFindOnModelAttempt,
  buildPointToNameChoices,
  buildWeakSpotZoneIds,
  updateZoneMasteryStat,
} from '../features/quizEnhanced.js';
import { CLINICAL_LANDMARKS } from '../features/clinicalOverlay.js';
import { REFERRED_PAIN_QUIZ_CASES } from '../features/referredPain.js';
import {
  configureBellRingerRuntime,
  initBellRingerUI,
  openBellRingerConfig,
  stopBellRingerExam,
  isBellRingerActive,
} from '../features/bellRingerExam.js';
import {
  computeSm2ReviewUpdate,
  getDueTodayZoneIds,
  saveSm2ScheduleEntry,
  syncDueTodayBadgeUI,
} from '../features/studyHelpers.js';

function resolveZone3DPoint(zoneId) {
  return resolveSmartZone3DPoint(zoneId) || baseResolveZone3DPoint(zoneId);
}

let lastTappedQuizZone = null;
let lastTappedQuizResult = null;
let quizNextTimer = null;
let onStatsUpdatedCb = null;
let pointToNameLocked = false;

export function setQuizStatsUpdatedHandler(fn) {
  onStatsUpdatedCb = fn;
}

function toggleStandardQuizView(showStandard) {
  document.getElementById('quiz-standard-body')?.classList.toggle('hidden', !showStandard);
}

export function initQuizUI({ showToast }) {
  configureBellRingerRuntime({
    resolveZone3DPoint,
    placeSurfaceMarker,
    smoothCameraTo,
    getActiveModelGroup,
    recordAttemptStat,
    showInfoCard,
    showToast,
  });
  initBellRingerUI({ clinicalLandmarks: CLINICAL_LANDMARKS });

  // Mode toggle: Find on Model (Name->Point) vs Point-to-Name (Pin->4 Choices) vs Bell-Ringer Lab Exam
  document.querySelectorAll('[data-quiz-direction]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.quizDirection = btn.dataset.quizDirection;
      updateQuizDirectionButtons();
      if (state.quizDirection === 'bell_ringer') {
        clearTimeout(quizNextTimer);
        if (hintPinGroup) hintPinGroup.visible = false;
        toggleStandardQuizView(false);
        openBellRingerConfig();
      } else {
        stopBellRingerExam();
        toggleStandardQuizView(true);
        pickNextQuizQuestion(showToast);
      }
    });
  });
  updateQuizDirectionButtons();

  // Quiz source filter toggle (direct / vignette / referred_case / weak / due_today)
  document.querySelectorAll('[data-quiz-type]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.quizType = btn.dataset.quizType;
      updateQuizTypeButtons();
      if (state.quizDirection === 'bell_ringer') {
        state.quizDirection = 'find_on_model';
        updateQuizDirectionButtons();
        stopBellRingerExam();
        toggleStandardQuizView(true);
      }
      pickNextQuizQuestion(showToast);
    });
  });
  updateQuizTypeButtons();

  const catWrap = document.getElementById('quiz-cat-bar');
  if (catWrap) {
    catWrap.innerHTML = '';
    QUIZ_CATEGORIES.forEach((c) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.cat = c.id;
      btn.className = 'quiz-cat-chip';
      btn.textContent = c.label;
      btn.addEventListener('click', () => {
        state.quizCategory = c.id;
        updateQuizCategoryChips();
        pickNextQuizQuestion(showToast);
      });
      catWrap.appendChild(btn);
    });
    updateQuizCategoryChips();
  }

  updateQuizStatsUI();
  syncDueTodayBadgeUI(state.studyStats);

  document.getElementById('btn-quiz-skip')?.addEventListener('click', () => {
    pickNextQuizQuestion(showToast);
  });

  document.getElementById('btn-quiz-hint')?.addEventListener('click', () => {
    if (!state.quizTarget) return;
    const resolved = resolveZone3DPoint(state.quizTarget.zone);
    if (!resolved) return;
    placeSurfaceMarker(resolved.point, resolved.normal, { isHint: true });
    smoothCameraTo(resolved.cameraPos, resolved.cameraTarget, 450);
    const zData = ANATOMY_ZONES[state.quizTarget.zone];
    const fb = document.getElementById('quiz-feedback');
    if (fb && zData) {
      const reason = state.quizTarget.reasoning ? ` — ${state.quizTarget.reasoning}` : '';
      fb.textContent = `เฉลย: "${zData.th}" (${zData.en})${reason}`;
      fb.className = 'quiz-feedback is-hint';
    }
    showToast('แสดงตำแหน่งเฉลยบนหุ่นแล้ว');
  });

  document.getElementById('btn-quiz-detail')?.addEventListener('click', () => {
    if (lastTappedQuizZone && lastTappedQuizResult) {
      showInfoCard(lastTappedQuizZone, lastTappedQuizResult, 'จากโหมดควิซ');
    } else if (state.quizTarget && ANATOMY_ZONES[state.quizTarget.zone]) {
      const resolved = resolveZone3DPoint(state.quizTarget.zone);
      showInfoCard(
        state.quizTarget.zone,
        {
          zone: state.quizTarget.zone,
          orientText: resolved?.orientText || 'ด้านหน้า',
          sideLabel: resolved?.sideLabel || 'แนวกึ่งกลาง',
        },
        'จากโหมดควิซ'
      );
    }
  });
}

function updateQuizDirectionButtons() {
  document.querySelectorAll('[data-quiz-direction]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.quizDirection === state.quizDirection);
  });
}

function updateQuizTypeButtons() {
  document.querySelectorAll('[data-quiz-type]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.quizType === state.quizType);
  });
}

function updateQuizCategoryChips() {
  document.querySelectorAll('.quiz-cat-chip').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.cat === state.quizCategory);
  });
}

export function updateQuizStatsUI() {
  const scoreEl = document.getElementById('quiz-score');
  const streakEl = document.getElementById('quiz-streak');
  const bestEl = document.getElementById('quiz-best');
  const accEl = document.getElementById('quiz-acc');
  if (scoreEl) scoreEl.textContent = String(state.quizScore);
  if (streakEl) streakEl.textContent = String(state.quizStreak);
  if (bestEl) bestEl.textContent = String(state.quizBestStreak);
  if (accEl) {
    const pct = state.quizAttempts > 0
      ? Math.round((state.quizHits / state.quizAttempts) * 100)
      : 100;
    accEl.textContent = `${pct}%`;
  }
}

function getCandidatePool(showToast = null) {
  if (state.quizType === 'due_today') {
    const dueZoneIds = getDueTodayZoneIds(state.studyStats, ANATOMY_ZONES, {
      category: state.quizCategory,
    });
    const dueEntries = [];
    for (const zoneId of dueZoneIds) {
      const vig = CLINICAL_VIGNETTES.find((v) => v.zone === zoneId);
      const dir = QUIZ_POOL.find((q) => q.zone === zoneId);
      const clin = CLINICAL_QUIZ_TARGETS.find((c) => c.zone === zoneId);
      const item = (state.quizDirection === 'find_on_model' && vig)
        ? { zone: zoneId, cat: vig.cat, ask: vig.stem, reasoning: vig.reasoning, isVignette: true }
        : clin
          ? { zone: zoneId, cat: clin.cat, ask: clin.ask, radius: clin.radius, isVignette: false }
          : dir
            ? { ...dir, isVignette: false }
            : { zone: zoneId, cat: ANATOMY_ZONES[zoneId].cat, ask: `${ANATOMY_ZONES[zoneId].th} (${ANATOMY_ZONES[zoneId].en})`, isVignette: false };
      dueEntries.push(item);
    }
    if (dueEntries.length > 0) {
      return dueEntries;
    }
    if (showToast) {
      showToast('ยังไม่มีข้อที่ถึงรอบทวนวันนี้ (SM-2) — สลับไปชุดรวมให้ชั่วคราว');
    }
  }

  if (state.quizType === 'weak') {
    const weakZoneIds = buildWeakSpotZoneIds(state.studyStats, ANATOMY_ZONES, state.quizCategory);
    const weakEntries = [];
    for (const zoneId of weakZoneIds) {
      const st = state.studyStats.get(zoneId);
      const vig = CLINICAL_VIGNETTES.find((v) => v.zone === zoneId);
      const dir = QUIZ_POOL.find((q) => q.zone === zoneId);
      const clin = CLINICAL_QUIZ_TARGETS.find((c) => c.zone === zoneId);
      const item = (state.quizDirection === 'find_on_model' && vig)
        ? { zone: zoneId, cat: vig.cat, ask: vig.stem, reasoning: vig.reasoning, isVignette: true }
        : clin
          ? { zone: zoneId, cat: clin.cat, ask: clin.ask, radius: clin.radius, isVignette: false }
          : dir
            ? { ...dir, isVignette: false }
            : { zone: zoneId, cat: ANATOMY_ZONES[zoneId].cat, ask: `${ANATOMY_ZONES[zoneId].th} (${ANATOMY_ZONES[zoneId].en})`, isVignette: false };

      const weight = Math.max(1, Math.min(4, st?.wrongCount || 1));
      for (let w = 0; w < weight; w++) weakEntries.push(item);
    }

    if (weakEntries.length > 0) {
      return weakEntries;
    }
    if (showToast) {
      showToast('ยังไม่มีสถิติจุดที่ตอบผิด — สลับไปโหมดรวมให้ชั่วคราว');
    }
  }

  let baseSource;
  if (state.quizType === 'referred_case') {
    baseSource = REFERRED_PAIN_QUIZ_CASES.map((c) => ({ ...c }));
  } else if (state.quizType === 'vignette' && state.quizDirection === 'find_on_model') {
    baseSource = CLINICAL_VIGNETTES.map((v) => ({
      zone: v.zone,
      cat: v.cat,
      ask: v.stem,
      reasoning: v.reasoning,
      isVignette: true,
    }));
  } else {
    const combinedDirect = [
      ...QUIZ_POOL.map((q) => ({ ...q, isVignette: false })),
      ...CLINICAL_QUIZ_TARGETS.map((c) => ({ ...c, isVignette: false })),
    ];
    baseSource = combinedDirect;
  }

  const filtered = state.quizCategory === 'all'
    ? baseSource
    : baseSource.filter((q) => q.cat === state.quizCategory);

  return filtered.length > 0 ? filtered : baseSource;
}

function recordAttemptStat(targetZoneId, isCorrect) {
  const now = Date.now();
  const prevStat = state.studyStats.get(targetZoneId);
  const baseStat = updateZoneMasteryStat(prevStat, targetZoneId, isCorrect, now);
  const sm2 = computeSm2ReviewUpdate(prevStat, isCorrect, now);
  const nextStat = { ...baseStat, ...sm2 };

  state.studyStats.set(targetZoneId, nextStat);
  saveSm2ScheduleEntry(targetZoneId, sm2);
  syncDueTodayBadgeUI(state.studyStats);
  if (onStatsUpdatedCb) onStatsUpdatedCb();

  recordZoneStudyResult(targetZoneId, isCorrect).then((updated) => {
    if (updated) {
      state.studyStats.set(targetZoneId, { ...updated, ...sm2 });
    }
  });
}

function renderPointToNameChoices(targetZoneId, showToast) {
  const grid = document.getElementById('quiz-choices-grid');
  if (!grid) return;
  grid.innerHTML = '';

  const choices = buildPointToNameChoices(targetZoneId, ANATOMY_ZONES, 4);
  pointToNameLocked = false;

  choices.forEach((opt) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'quiz-choice-btn';
    btn.dataset.zoneId = opt.zoneId;
    btn.innerHTML = `<span class="quiz-choice-th">${opt.th}</span><span class="quiz-choice-en">${opt.en}</span>`;

    btn.addEventListener('click', () => {
      if (pointToNameLocked || !state.quizMode || !state.quizTarget) return;
      pointToNameLocked = true;

      state.quizAttempts += 1;
      const isCorrect = opt.isCorrect;
      recordAttemptStat(targetZoneId, isCorrect);

      document.getElementById('btn-quiz-detail')?.classList.remove('hidden');
      const fb = document.getElementById('quiz-feedback');

      grid.querySelectorAll('.quiz-choice-btn').forEach((b) => {
        b.disabled = true;
        if (b.dataset.zoneId === targetZoneId) b.classList.add('is-correct');
        else if (b === btn && !isCorrect) b.classList.add('is-wrong');
      });

      if (isCorrect) {
        state.quizScore += 1;
        state.quizHits += 1;
        state.quizStreak += 1;
        if (state.quizStreak > state.quizBestStreak) {
          state.quizBestStreak = state.quizStreak;
          saveUserPrefs({ quizBestStreak: state.quizBestStreak });
        }
        updateQuizStatsUI();
        if (fb) {
          fb.textContent = `ถูกต้อง! "${opt.th}" (${opt.en})`;
          fb.className = 'quiz-feedback is-correct';
        }
        if (showToast) showToast('ถูกต้อง! +1 คะแนน');
        clearTimeout(quizNextTimer);
        quizNextTimer = setTimeout(() => {
          if (state.quizMode) pickNextQuizQuestion(showToast);
        }, 1250);
      } else {
        state.quizStreak = 0;
        updateQuizStatsUI();
        const ans = ANATOMY_ZONES[targetZoneId];
        if (fb && ans) {
          fb.textContent = `เฉลยคือ "${ans.th}" (${ans.en}) — กด "ดูข้อมูล" เพื่อทบทวน`;
          fb.className = 'quiz-feedback is-wrong';
        }
        clearTimeout(quizNextTimer);
        quizNextTimer = setTimeout(() => {
          if (state.quizMode) pickNextQuizQuestion(showToast);
        }, 2300);
      }
    });

    grid.appendChild(btn);
  });

  grid.classList.remove('hidden');
}

export function pickNextQuizQuestion(showToast = null) {
  clearTimeout(quizNextTimer);
  if (hintPinGroup) hintPinGroup.visible = false;
  lastTappedQuizZone = null;
  lastTappedQuizResult = null;
  pointToNameLocked = false;
  document.getElementById('btn-quiz-detail')?.classList.add('hidden');

  const activePool = getCandidatePool(showToast);
  let next;
  let guard = 0;
  do {
    next = activePool[Math.floor(Math.random() * activePool.length)];
    guard++;
  } while (state.quizTarget && next.zone === state.quizTarget.zone && activePool.length > 1 && guard < 12);

  state.quizTarget = next;
  const promptEl = document.getElementById('quiz-prompt');
  const choicesGrid = document.getElementById('quiz-choices-grid');
  const fb = document.getElementById('quiz-feedback');
  const hintBtn = document.getElementById('btn-quiz-hint');

  if (state.quizDirection === 'point_to_name') {
    if (hintBtn) hintBtn.classList.add('hidden');
    if (getActiveModelGroup()) {
      const resolved = resolveZone3DPoint(next.zone);
      if (resolved) {
        placeSurfaceMarker(resolved.point, resolved.normal);
        smoothCameraTo(resolved.cameraPos, resolved.cameraTarget, 460);
      }
    }
    if (promptEl) {
      promptEl.textContent = 'ตำแหน่งที่ปักหมุดบนหุ่นนี้ คือโซน/โครงสร้างใด?';
    }
    renderPointToNameChoices(next.zone, showToast);
    if (fb) {
      fb.textContent = 'หมุนดูตำแหน่งหมุดแล้วเลือกคำตอบที่ถูกต้อง';
      fb.className = 'quiz-feedback';
    }
  } else {
    if (hintBtn) hintBtn.classList.remove('hidden');
    if (choicesGrid) {
      choicesGrid.classList.add('hidden');
      choicesGrid.innerHTML = '';
    }
    if (promptEl) {
      promptEl.textContent = next.isVignette ? next.ask : `หาจุดบนหุ่น: ${next.ask}`;
    }
    if (fb) {
      fb.textContent = 'หมุนหุ่นแล้วแตะตำแหน่งที่ถูกต้องบนตัวโมเดล';
      fb.className = 'quiz-feedback';
    }
  }
}

export function handleQuizAttempt(tappedResult, showToast, tappedPoint = null) {
  if (!state.quizMode) return false;
  if (isBellRingerActive()) {
    if (showToast) showToast('โหมดแล็บกริ๊ง: ตอบผ่านตัวเลือกหรือพิมพ์คำตอบด้านบน');
    return true;
  }
  if (!state.quizTarget) return false;

  // In Point-to-Name mode, answers are selected from the 4-choice buttons
  if (state.quizDirection === 'point_to_name') {
    if (showToast) showToast('โหมดชี้จุด → ทายชื่อ: กดเลือกคำตอบจากตัวเลือกด้านบน');
    return true;
  }

  const tappedData = ANATOMY_ZONES[tappedResult.zone];
  if (!tappedData) return false;

  lastTappedQuizZone = tappedResult.zone;
  lastTappedQuizResult = tappedResult;
  document.getElementById('btn-quiz-detail')?.classList.remove('hidden');

  state.quizAttempts += 1;
  const fb = document.getElementById('quiz-feedback');
  const targetZoneId = state.quizTarget.zone;
  const resolvedTarget = resolveZone3DPoint(targetZoneId);

  const evalRes = evaluateFindOnModelAttempt({
    targetZoneId,
    tappedZoneId: tappedResult.zone,
    targetPoint: resolvedTarget?.point || null,
    tappedPoint,
    toleranceRadius: state.quizTarget.radius || 0.075,
  });

  const isCorrect = evalRes.isCorrect;
  recordAttemptStat(targetZoneId, isCorrect);

  if (isCorrect) {
    state.quizScore += 1;
    state.quizHits += 1;
    state.quizStreak += 1;
    if (state.quizStreak > state.quizBestStreak) {
      state.quizBestStreak = state.quizStreak;
      saveUserPrefs({ quizBestStreak: state.quizBestStreak });
    }
    updateQuizStatsUI();
    const targetData = ANATOMY_ZONES[targetZoneId] || tappedData;
    if (fb) {
      const reason = state.quizTarget.reasoning ? ` • ${state.quizTarget.reasoning}` : '';
      fb.textContent = `ถูกต้อง! "${targetData.th}"${reason}`;
      fb.className = 'quiz-feedback is-correct';
    }
    if (showToast) showToast('ถูกต้อง! +1 คะแนน');
    clearTimeout(quizNextTimer);
    quizNextTimer = setTimeout(() => {
      if (state.quizMode) pickNextQuizQuestion(showToast);
    }, state.quizTarget.isVignette ? 2100 : 1350);
  } else {
    state.quizStreak = 0;
    updateQuizStatsUI();
    const targetData = ANATOMY_ZONES[targetZoneId];
    // Immediately place green hint pin at the exact correct spot and smoothly zoom to show it
    if (resolvedTarget) {
      placeSurfaceMarker(resolvedTarget.point, resolvedTarget.normal, { isHint: true });
      smoothCameraTo(resolvedTarget.cameraPos, resolvedTarget.cameraTarget, 480);
    }
    if (fb) {
      const targetName = targetData ? targetData.th : targetZoneId;
      fb.textContent = `ยังไม่ใช่ (แตะโดน "${tappedData.th}") — หมุดสีเขียวคือเฉลย "${targetName}"`;
      fb.className = 'quiz-feedback is-wrong';
    }
    if (showToast) showToast('ปักหมุดสีเขียวแสดงตำแหน่งเฉลยแล้ว');
  }
  return true;
}

export function setQuizActive(active) {
  state.quizMode = active;
  clearTimeout(quizNextTimer);
  if (hintPinGroup) hintPinGroup.visible = false;

  document.getElementById('btn-quiz')?.classList.toggle('active-tool', active);
  document.getElementById('quiz-banner')?.classList.toggle('hidden', !active);

  if (!active) {
    stopBellRingerExam();
    toggleStandardQuizView(true);
    return;
  }

  hideInfoCard();
  if (state.quizDirection === 'bell_ringer') {
    toggleStandardQuizView(false);
    openBellRingerConfig();
  } else {
    stopBellRingerExam();
    toggleStandardQuizView(true);
    pickNextQuizQuestion();
  }
}
