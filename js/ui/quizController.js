import { state } from '../state.js';
import { ANATOMY_ZONES, QUIZ_CATEGORIES, QUIZ_POOL } from '../data/anatomyZones.js';
import { resolveZone3DPoint } from '../engine/anatomyClassifier.js';
import { placeSurfaceMarker, smoothCameraTo, hintPinGroup } from '../engine/sceneManager.js';
import { saveUserPrefs } from '../storage/modelStore.js';
import { showInfoCard, hideInfoCard } from './infoCard.js';

let lastTappedQuizZone = null;
let lastTappedQuizResult = null;
let quizNextTimer = null;

export function initQuizUI({ showToast }) {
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
        pickNextQuizQuestion();
      });
      catWrap.appendChild(btn);
    });
    updateQuizCategoryChips();
  }

  updateQuizStatsUI();

  document.getElementById('btn-quiz-skip')?.addEventListener('click', () => {
    pickNextQuizQuestion();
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
      fb.textContent = `เฉลย: "${zData.th}" (หมุดสีเขียวชี้ตำแหน่งที่ถูกต้อง)`;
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

export function pickNextQuizQuestion() {
  clearTimeout(quizNextTimer);
  if (hintPinGroup) hintPinGroup.visible = false;
  lastTappedQuizZone = null;
  lastTappedQuizResult = null;
  document.getElementById('btn-quiz-detail')?.classList.add('hidden');

  const pool = state.quizCategory === 'all'
    ? QUIZ_POOL
    : QUIZ_POOL.filter((q) => q.cat === state.quizCategory);
  const activePool = pool.length > 0 ? pool : QUIZ_POOL;

  let next;
  let guard = 0;
  do {
    next = activePool[Math.floor(Math.random() * activePool.length)];
    guard++;
  } while (state.quizTarget && next.zone === state.quizTarget.zone && activePool.length > 1 && guard < 10);

  state.quizTarget = next;
  const promptEl = document.getElementById('quiz-prompt');
  if (promptEl) promptEl.textContent = `ลองจิ้ม: ${next.ask}`;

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

  if (tappedResult.zone === state.quizTarget.zone) {
    state.quizScore += 1;
    state.quizHits += 1;
    state.quizStreak += 1;
    if (state.quizStreak > state.quizBestStreak) {
      state.quizBestStreak = state.quizStreak;
      saveUserPrefs({ quizBestStreak: state.quizBestStreak });
    }
    updateQuizStatsUI();
    if (fb) {
      fb.textContent = `ถูกต้อง! ตรงจุด "${tappedData.th}" เป๊ะเลย`;
      fb.className = 'quiz-feedback is-correct';
    }
    showToast('ถูกต้อง! +1 คะแนน');
    clearTimeout(quizNextTimer);
    quizNextTimer = setTimeout(() => {
      if (state.quizMode) pickNextQuizQuestion();
    }, 1350);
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
