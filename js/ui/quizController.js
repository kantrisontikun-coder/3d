import { state } from '../state.js';
import { ANATOMY_ZONES, QUIZ_CATEGORIES, QUIZ_POOL } from '../data/anatomyZones.js';
import { CLINICAL_VIGNETTES } from '../data/clinicalVignettes.js';
import { resolveZone3DPoint } from '../engine/anatomyClassifier.js';
import { placeSurfaceMarker, smoothCameraTo, hintPinGroup } from '../engine/sceneManager.js';
import { saveUserPrefs, recordZoneStudyResult } from '../storage/modelStore.js';
import { showInfoCard, hideInfoCard } from './infoCard.js';

let lastTappedQuizZone = null;
let lastTappedQuizResult = null;
let quizNextTimer = null;
let onStatsUpdatedCb = null;

export function setQuizStatsUpdatedHandler(fn) {
  onStatsUpdatedCb = fn;
}

export function initQuizUI({ showToast }) {
  // Quiz mode type toggle (direct / vignette / weak)
  document.querySelectorAll('[data-quiz-type]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.quizType = btn.dataset.quizType;
      updateQuizTypeButtons();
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
      fb.textContent = `เฉลย: "${zData.th}"${reason}`;
      fb.className = 'quiz-feedback is-hint';
    }
    showToast('แสดงตำแหน่งเฉลยบนหุ่นแล้ว');
  });

  document.getElementById('btn-quiz-detail')?.addEventListener('click', () => {
    if (lastTappedQuizZone && lastTappedQuizResult) {
      showInfoCard(lastTappedQuizZone, lastTappedQuizResult, 'จากโหมดควิซ');
    }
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
  if (state.quizType === 'weak') {
    const weakEntries = [];
    for (const [zoneId, st] of state.studyStats.entries()) {
      if (st.wrongCount > 0 && ANATOMY_ZONES[zoneId]) {
        // Prefer clinical vignette if available for that zone, else direct pool, else synthesize from zone
        const vig = CLINICAL_VIGNETTES.find((v) => v.zone === zoneId);
        const dir = QUIZ_POOL.find((q) => q.zone === zoneId);
        const item = vig
          ? { zone: zoneId, cat: vig.cat, ask: vig.stem, reasoning: vig.reasoning, isVignette: true }
          : dir
            ? { ...dir, isVignette: false }
            : { zone: zoneId, cat: 'all', ask: `${ANATOMY_ZONES[zoneId].th} (${ANATOMY_ZONES[zoneId].en})`, isVignette: false };
        // Weight by wrongCount
        for (let w = 0; w < Math.min(5, st.wrongCount); w++) {
          weakEntries.push(item);
        }
      }
    }
    if (weakEntries.length > 0) {
      return weakEntries;
    }
    if (showToast) {
      showToast('ยังไม่มีสถิติจุดที่ตอบผิด — สลับไปโหมดเคสจำลองให้ชั่วคราว');
    }
  }

  const baseSource = state.quizType === 'vignette'
    ? CLINICAL_VIGNETTES.map((v) => ({
      zone: v.zone,
      cat: v.cat,
      ask: v.stem,
      reasoning: v.reasoning,
      isVignette: true,
    }))
    : QUIZ_POOL.map((q) => ({ ...q, isVignette: false }));

  const filtered = state.quizCategory === 'all'
    ? baseSource
    : baseSource.filter((q) => q.cat === state.quizCategory);

  return filtered.length > 0 ? filtered : baseSource;
}

export function pickNextQuizQuestion(showToast = null) {
  clearTimeout(quizNextTimer);
  if (hintPinGroup) hintPinGroup.visible = false;
  lastTappedQuizZone = null;
  lastTappedQuizResult = null;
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
  if (promptEl) {
    promptEl.textContent = next.isVignette ? next.ask : `ลองจิ้ม: ${next.ask}`;
  }

  const fb = document.getElementById('quiz-feedback');
  if (fb) {
    fb.textContent = 'แตะบนตัวโมเดลเพื่อตอบ (หมุนดูหน้า-หลังได้)';
    fb.className = 'quiz-feedback';
  }
}

export function handleQuizAttempt(tappedResult, showToast) {
  if (!state.quizMode || !state.quizTarget) return false;
  const tappedData = ANATOMY_ZONES[tappedResult.zone];
  if (!tappedData) return false;

  lastTappedQuizZone = tappedResult.zone;
  lastTappedQuizResult = tappedResult;
  document.getElementById('btn-quiz-detail')?.classList.remove('hidden');

  state.quizAttempts += 1;
  const fb = document.getElementById('quiz-feedback');
  const isCorrect = tappedResult.zone === state.quizTarget.zone;
  const targetZoneId = state.quizTarget.zone;

  // Synchronous optimistic stats update so Weak Spots filter/tab reflects immediately
  const prevStat = state.studyStats.get(targetZoneId) || {
    zoneId: targetZoneId,
    attempts: 0,
    wrongCount: 0,
    correctCount: 0,
    lastWrongAt: 0,
  };
  const nextStat = {
    ...prevStat,
    attempts: prevStat.attempts + 1,
    wrongCount: prevStat.wrongCount + (isCorrect ? 0 : 1),
    correctCount: prevStat.correctCount + (isCorrect ? 1 : 0),
    lastWrongAt: isCorrect ? prevStat.lastWrongAt : Date.now(),
  };
  state.studyStats.set(targetZoneId, nextStat);
  if (onStatsUpdatedCb) onStatsUpdatedCb();

  // Persist per-zone study stats to IndexedDB
  recordZoneStudyResult(targetZoneId, isCorrect).then((updated) => {
    if (updated) {
      state.studyStats.set(targetZoneId, updated);
    }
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
      const reason = state.quizTarget.reasoning ? ` • ${state.quizTarget.reasoning}` : '';
      fb.textContent = `ถูกต้อง! "${tappedData.th}"${reason}`;
      fb.className = 'quiz-feedback is-correct';
    }
    showToast('ถูกต้อง! +1 คะแนน');
    clearTimeout(quizNextTimer);
    quizNextTimer = setTimeout(() => {
      if (state.quizMode) pickNextQuizQuestion();
    }, state.quizTarget.isVignette ? 2100 : 1350);
  } else {
    state.quizStreak = 0;
    updateQuizStatsUI();
    if (fb) {
      fb.textContent = `ยังไม่ใช่ — จุดที่จิ้มคือ "${tappedData.th}" ลองใหม่หรือกดดูเฉลย`;
      fb.className = 'quiz-feedback is-wrong';
    }
  }
  return true;
}

export function setQuizActive(active) {
  state.quizMode = active;
  clearTimeout(quizNextTimer);
  if (hintPinGroup) hintPinGroup.visible = false;

  document.getElementById('btn-quiz')?.classList.toggle('active-tool', active);
  document.getElementById('quiz-banner')?.classList.toggle('hidden', !active);

  if (active) {
    hideInfoCard();
    pickNextQuizQuestion();
  }
}
