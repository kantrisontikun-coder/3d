import { ANATOMY_ZONES } from '../data/anatomyZones.js';
import { buildPointToNameChoices } from './quizEnhanced.js';
import { exportAnkiDeckFile } from './ankiExport.js';

export const BELL_RINGER_STATION_COUNTS = [10, 15, 20];
export const BELL_RINGER_TIME_LIMITS = [30, 45, 60];

let audioCtx = null;
let isMuted = false;

// Runtime hooks injected from quizController / uiController (keeps module Node-testable without bare 'three' imports)
let runtimeHooks = {
  resolveZone3DPoint: null,
  placeSurfaceMarker: null,
  smoothCameraTo: null,
  getActiveModelGroup: null,
  recordAttemptStat: null,
  showInfoCard: null,
  showToast: null,
  onExamStateChange: null,
};

let examState = {
  active: false,
  phase: 'config', // 'config' | 'running' | 'summary'
  stationCount: 10,
  secondsPerStation: 45,
  stations: [],
  currentIndex: 0,
  remainingSec: 45,
  stationStartMs: 0,
  results: [],
  locked: false,
  timerId: null,
  advanceTimerId: null,
};

export function configureBellRingerRuntime(hooks = {}) {
  runtimeHooks = { ...runtimeHooks, ...hooks };
}

export function isBellRingerActive() {
  return examState.active;
}

export function isBellRingerRunning() {
  return examState.active && examState.phase === 'running';
}

/**
 * Unlocks Web Audio API on user gesture (required by iPadOS Safari).
 */
export function unlockBellAudio() {
  if (typeof window === 'undefined') return null;
  const AudioCtor = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtor) return null;
  try {
    if (!audioCtx) {
      audioCtx = new AudioCtor();
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  } catch {
    return null;
  }
}

/**
 * Synthesizes a soft practical-lab bell chime using Web Audio API (0 KB, no MP3).
 */
export function playBellChime(kind = 'station') {
  if (isMuted || typeof window === 'undefined') return false;
  const ctx = unlockBellAudio();
  if (!ctx) return false;
  try {
    const now = ctx.currentTime;
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, now);
    master.gain.exponentialRampToValueAtTime(kind === 'finish' ? 0.18 : 0.14, now + 0.012);
    master.gain.exponentialRampToValueAtTime(0.0001, now + (kind === 'finish' ? 0.95 : 0.62));
    master.connect(ctx.destination);

    const freqs = kind === 'finish' ? [880, 1318.5, 1760] : [987.77, 1975.53, 2963.3];
    const gains = [1.0, 0.42, 0.18];

    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = idx === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(f, now);
      g.gain.setValueAtTime(gains[idx], now);
      osc.connect(g);
      g.connect(master);
      osc.start(now);
      osc.stop(now + (kind === 'finish' ? 1.0 : 0.68));
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Pure station deck builder mixing anatomy zones + clinical landmarks without duplicates.
 */
export function buildBellRingerStations({
  count = 10,
  zones = ANATOMY_ZONES,
  clinicalLandmarks = [],
  rng = Math.random,
} = {}) {
  const safeCount = Math.max(1, Math.min(40, Math.floor(Number(count) || 10)));
  const pool = [];

  for (const [zoneId, z] of Object.entries(zones || {})) {
    pool.push({
      id: `zone:${zoneId}`,
      zoneId,
      kind: 'zone',
      th: z.th,
      en: z.en,
      cat: z.cat || 'general',
      prompt: 'สถานีนี้ปักหมุดที่โครงสร้าง / โซนกายวิภาคใด?',
    });
  }

  for (const lm of clinicalLandmarks || []) {
    if (!lm?.zone || !zones[lm.zone]) continue;
    pool.push({
      id: `lm:${lm.id}`,
      zoneId: lm.zone,
      landmarkId: lm.id,
      kind: 'clinical_landmark',
      th: lm.title || lm.label,
      en: zones[lm.zone].en,
      cat: zones[lm.zone].cat || 'clinical',
      prompt: `สถานีจุดคลินิก: หมุดนี้ตรงกับจุดตรวจ / โซนใด?`,
    });
  }

  // Fisher-Yates shuffle
  const shuffled = pool.slice();
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }

  // Deduplicate by zoneId so a single exam never asks the exact same zone twice
  const chosen = [];
  const seenZones = new Set();
  for (const item of shuffled) {
    if (seenZones.has(item.zoneId)) continue;
    seenZones.add(item.zoneId);
    chosen.push(item);
    if (chosen.length >= safeCount) break;
  }

  return chosen.map((station, idx) => ({
    ...station,
    stationNumber: idx + 1,
    choices: buildPointToNameChoices(station.zoneId, zones, 4, rng),
  }));
}

/**
 * Pure answer evaluator supporting both multiple-choice click and typed Thai/English text.
 */
export function evaluateBellRingerAnswer(station, { selectedZoneId = null, typedText = '' } = {}, zones = ANATOMY_ZONES) {
  if (!station) return { isCorrect: false, matchedBy: 'none' };

  if (selectedZoneId) {
    return {
      isCorrect: selectedZoneId === station.zoneId,
      matchedBy: 'choice',
    };
  }

  const raw = String(typedText || '').trim().toLowerCase();
  if (!raw || raw.length < 2) {
    return { isCorrect: false, matchedBy: 'empty' };
  }

  const z = zones[station.zoneId];
  const candidates = [
    station.zoneId,
    station.th,
    station.en,
    z?.th,
    z?.en,
  ]
    .filter(Boolean)
    .map((s) => String(s).toLowerCase());

  const normalizedRaw = raw.replace(/[^a-z0-9\u0E00-\u0E7F\s]/g, '').trim();
  if (normalizedRaw.length < 2) return { isCorrect: false, matchedBy: 'short' };

  for (const cand of candidates) {
    const normCand = cand.replace(/[^a-z0-9\u0E00-\u0E7F\s]/g, '').trim();
    if (!normCand) continue;
    if (normCand === normalizedRaw) {
      return { isCorrect: true, matchedBy: 'text_exact' };
    }
    // Accept meaningful substring match (e.g. "epigastric", "ลิ้นปี่", "deltoid", "mcburney")
    if (normalizedRaw.length >= 3 && (normCand.includes(normalizedRaw) || normalizedRaw.includes(normCand))) {
      return { isCorrect: true, matchedBy: 'text_partial' };
    }
  }

  return { isCorrect: false, matchedBy: 'text_miss' };
}

/**
 * Pure summary aggregator for Bell-Ringer exam completion report.
 */
export function summarizeBellRingerSession(results = []) {
  const total = results.length;
  const correct = results.filter((r) => r.isCorrect).length;
  const timedOut = results.filter((r) => r.timedOut).length;
  const percent = total > 0 ? Math.round((correct / total) * 100) : 0;
  const totalSec = results.reduce((sum, r) => sum + (Number.isFinite(r.elapsedSec) ? r.elapsedSec : 0), 0);
  const avgSec = total > 0 ? Number((totalSec / total).toFixed(1)) : 0;
  const wrongItems = results.filter((r) => !r.isCorrect);
  const wrongZoneIds = Array.from(new Set(wrongItems.map((r) => r.zoneId).filter(Boolean)));

  return {
    total,
    correct,
    wrong: total - correct,
    timedOut,
    percent,
    avgSec,
    wrongItems,
    wrongZoneIds,
  };
}

function clearTimers() {
  if (examState.timerId !== null) {
    clearInterval(examState.timerId);
    examState.timerId = null;
  }
  if (examState.advanceTimerId !== null) {
    clearTimeout(examState.advanceTimerId);
    examState.advanceTimerId = null;
  }
}

function formatClock(sec) {
  const s = Math.max(0, Math.ceil(sec));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

function syncMuteButtonUI() {
  const btn = document.getElementById('btn-bell-mute');
  if (!btn) return;
  btn.textContent = isMuted ? '🔇 ปิดเสียงกริ๊ง' : '🔔 เสียงกริ๊ง: เปิด';
  btn.classList.toggle('is-muted', isMuted);
}

function syncConfigButtonsUI() {
  document.querySelectorAll('[data-bell-count]').forEach((btn) => {
    btn.classList.toggle('is-active', Number(btn.dataset.bellCount) === examState.stationCount);
  });
  document.querySelectorAll('[data-bell-time]').forEach((btn) => {
    btn.classList.toggle('is-active', Number(btn.dataset.bellTime) === examState.secondsPerStation);
  });
  syncMuteButtonUI();
}

function setBellPhaseVisible(phase) {
  examState.phase = phase;
  document.getElementById('bell-config-view')?.classList.toggle('hidden', phase !== 'config');
  document.getElementById('bell-active-view')?.classList.toggle('hidden', phase !== 'running');
  document.getElementById('bell-summary-view')?.classList.toggle('hidden', phase !== 'summary');
}

function renderTimerBadge() {
  const el = document.getElementById('bell-timer-val');
  if (!el) return;
  el.textContent = formatClock(examState.remainingSec);
  el.classList.toggle('is-warn', examState.remainingSec <= 10 && examState.remainingSec > 5);
  el.classList.toggle('is-danger', examState.remainingSec <= 5);
}

function flyToStation(station) {
  if (!station) return;
  const modelReady = runtimeHooks.getActiveModelGroup ? Boolean(runtimeHooks.getActiveModelGroup()) : false;
  if (!modelReady || !runtimeHooks.resolveZone3DPoint) return;

  // Priority: landmark-specific pin override -> zone pin override -> Precision Anchors -> base resolver
  const resolved =
    (station.landmarkId ? runtimeHooks.resolveZone3DPoint(station.landmarkId) : null) ||
    runtimeHooks.resolveZone3DPoint(station.zoneId);

  if (resolved) {
    if (runtimeHooks.placeSurfaceMarker) {
      runtimeHooks.placeSurfaceMarker(resolved.point, resolved.normal);
    }
    if (runtimeHooks.smoothCameraTo) {
      runtimeHooks.smoothCameraTo(resolved.cameraPos, resolved.cameraTarget, 460);
    }
  }
}

function finalizeStationAnswer({ isCorrect, timedOut = false, chosenLabel = '' }) {
  if (examState.locked || examState.phase !== 'running') return;
  examState.locked = true;
  clearTimers();

  const station = examState.stations[examState.currentIndex];
  const elapsedSec = Math.min(
    examState.secondsPerStation,
    Math.max(0.2, (Date.now() - examState.stationStartMs) / 1000)
  );

  examState.results.push({
    stationNumber: station.stationNumber,
    zoneId: station.zoneId,
    landmarkId: station.landmarkId || null,
    th: station.th,
    en: station.en,
    isCorrect,
    timedOut,
    chosenLabel,
    elapsedSec,
  });

  if (runtimeHooks.recordAttemptStat) {
    runtimeHooks.recordAttemptStat(station.zoneId, isCorrect);
  }

  const fb = document.getElementById('bell-feedback');
  const grid = document.getElementById('bell-choices-grid');
  grid?.querySelectorAll('.quiz-choice-btn').forEach((b) => {
    b.disabled = true;
    if (b.dataset.zoneId === station.zoneId) b.classList.add('is-correct');
  });

  const inputEl = document.getElementById('bell-text-input');
  if (inputEl) inputEl.disabled = true;

  if (fb) {
    if (isCorrect) {
      fb.textContent = `✓ ถูกต้อง! ${station.th} (${station.en})`;
      fb.className = 'quiz-feedback is-correct';
    } else if (timedOut) {
      fb.textContent = `⏰ หมดเวลา — เฉลย: ${station.th} (${station.en})`;
      fb.className = 'quiz-feedback is-wrong';
    } else {
      fb.textContent = `✕ เฉลย: ${station.th} (${station.en})`;
      fb.className = 'quiz-feedback is-wrong';
    }
  }

  const isLast = examState.currentIndex + 1 >= examState.stations.length;
  playBellChime(isLast ? 'finish' : 'station');

  examState.advanceTimerId = setTimeout(() => {
    if (!examState.active || examState.phase !== 'running') return;
    if (isLast) {
      renderBellSummary();
    } else {
      examState.currentIndex += 1;
      loadCurrentStation();
    }
  }, isCorrect ? 1050 : 1650);
}

function loadCurrentStation() {
  clearTimers();
  const station = examState.stations[examState.currentIndex];
  if (!station) {
    renderBellSummary();
    return;
  }

  examState.locked = false;
  examState.remainingSec = examState.secondsPerStation;
  examState.stationStartMs = Date.now();

  const progressEl = document.getElementById('bell-station-progress');
  if (progressEl) {
    progressEl.textContent = `สถานี ${station.stationNumber} / ${examState.stations.length}`;
  }
  const promptEl = document.getElementById('bell-station-prompt');
  if (promptEl) promptEl.textContent = station.prompt;

  const fb = document.getElementById('bell-feedback');
  if (fb) {
    fb.textContent = 'เลือกตัวเลือกหรือพิมพ์ชื่อโครงสร้างก่อนหมดเวลา';
    fb.className = 'quiz-feedback';
  }

  const inputEl = document.getElementById('bell-text-input');
  if (inputEl) {
    inputEl.value = '';
    inputEl.disabled = false;
  }

  const grid = document.getElementById('bell-choices-grid');
  if (grid) {
    grid.innerHTML = '';
    station.choices.forEach((opt) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'quiz-choice-btn';
      btn.dataset.zoneId = opt.zoneId;
      btn.innerHTML = `<span class="quiz-choice-th">${opt.th}</span><span class="quiz-choice-en">${opt.en}</span>`;
      btn.addEventListener('click', () => {
        if (examState.locked) return;
        const evalRes = evaluateBellRingerAnswer(station, { selectedZoneId: opt.zoneId });
        if (!evalRes.isCorrect) btn.classList.add('is-wrong');
        finalizeStationAnswer({ isCorrect: evalRes.isCorrect, chosenLabel: opt.th });
      });
      grid.appendChild(btn);
    });
  }

  renderTimerBadge();
  flyToStation(station);

  examState.timerId = setInterval(() => {
    if (!examState.active || examState.phase !== 'running' || examState.locked) {
      clearTimers();
      return;
    }
    examState.remainingSec -= 1;
    renderTimerBadge();
    if (examState.remainingSec <= 0) {
      finalizeStationAnswer({ isCorrect: false, timedOut: true });
    }
  }, 1000);
}

function renderBellSummary() {
  clearTimers();
  setBellPhaseVisible('summary');
  const sum = summarizeBellRingerSession(examState.results);

  const scoreEl = document.getElementById('bell-sum-score');
  const pctEl = document.getElementById('bell-sum-pct');
  const avgEl = document.getElementById('bell-sum-avg');
  const wrongWrap = document.getElementById('bell-wrong-list');
  const ankiBtn = document.getElementById('btn-bell-export-anki');

  if (scoreEl) scoreEl.textContent = `${sum.correct}/${sum.total}`;
  if (pctEl) pctEl.textContent = `${sum.percent}%`;
  if (avgEl) avgEl.textContent = `${sum.avgSec} วิ/ข้อ`;

  if (ankiBtn) {
    ankiBtn.classList.toggle('hidden', sum.wrongZoneIds.length === 0);
  }

  if (wrongWrap) {
    wrongWrap.innerHTML = '';
    if (sum.wrongItems.length === 0) {
      wrongWrap.innerHTML = '<div class="bell-perfect-note">ยอดเยี่ยม! ตอบถูกครบทุกสถานี (100%)</div>';
    } else {
      sum.wrongItems.forEach((item) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'bell-wrong-item';
        const tag = item.timedOut ? 'หมดเวลา' : 'ตอบผิด';
        btn.innerHTML = `
          <span class="bell-wrong-main"><b>#${item.stationNumber}</b> ${item.th} <small>(${item.en})</small></span>
          <span class="bell-wrong-tag">${tag} • ดูจุด</span>
        `;
        btn.addEventListener('click', () => {
          const resolved = runtimeHooks.resolveZone3DPoint
            ? runtimeHooks.resolveZone3DPoint(item.zoneId)
            : null;
          if (resolved) {
            runtimeHooks.placeSurfaceMarker?.(resolved.point, resolved.normal);
            runtimeHooks.smoothCameraTo?.(resolved.cameraPos, resolved.cameraTarget, 440);
          }
          runtimeHooks.showInfoCard?.(
            item.zoneId,
            {
              zone: item.zoneId,
              orientText: resolved?.orientText || 'ด้านหน้า',
              sideLabel: resolved?.sideLabel || 'ทบทวนแล็บกริ๊ง',
            },
            `ทบทวนข้อที่ผิด #${item.stationNumber}`
          );
        });
        wrongWrap.appendChild(btn);
      });
    }
  }
}

export function openBellRingerConfig() {
  clearTimers();
  examState.active = true;
  examState.results = [];
  examState.stations = [];
  examState.currentIndex = 0;
  examState.locked = false;

  document.getElementById('bell-ringer-panel')?.classList.remove('hidden');
  setBellPhaseVisible('config');
  syncConfigButtonsUI();
  runtimeHooks.onExamStateChange?.(true);
}

export function stopBellRingerExam() {
  clearTimers();
  const wasActive = examState.active;
  examState.active = false;
  examState.phase = 'config';
  examState.locked = false;
  document.getElementById('bell-ringer-panel')?.classList.add('hidden');
  if (wasActive) {
    runtimeHooks.onExamStateChange?.(false);
  }
}

export function startBellRingerSession({ clinicalLandmarks = [] } = {}) {
  if (runtimeHooks.getActiveModelGroup && !runtimeHooks.getActiveModelGroup()) {
    runtimeHooks.showToast?.('กรุณาโหลดโมเดล 3D ก่อนเริ่มสอบแล็บกริ๊ง');
    return false;
  }

  unlockBellAudio();
  examState.active = true;
  examState.results = [];
  examState.currentIndex = 0;
  examState.stations = buildBellRingerStations({
    count: examState.stationCount,
    zones: ANATOMY_ZONES,
    clinicalLandmarks,
  });

  if (examState.stations.length === 0) {
    runtimeHooks.showToast?.('ไม่พบข้อมูลสถานีสำหรับสอบ');
    return false;
  }

  setBellPhaseVisible('running');
  syncMuteButtonUI();
  playBellChime('station');
  loadCurrentStation();
  return true;
}

let bellUiBound = false;

export function initBellRingerUI({ clinicalLandmarks = [] } = {}) {
  if (bellUiBound) return;
  bellUiBound = true;

  document.querySelectorAll('[data-bell-count]').forEach((btn) => {
    btn.addEventListener('click', () => {
      examState.stationCount = Number(btn.dataset.bellCount) || 10;
      syncConfigButtonsUI();
    });
  });

  document.querySelectorAll('[data-bell-time]').forEach((btn) => {
    btn.addEventListener('click', () => {
      examState.secondsPerStation = Number(btn.dataset.bellTime) || 45;
      syncConfigButtonsUI();
    });
  });

  document.getElementById('btn-bell-mute')?.addEventListener('click', () => {
    isMuted = !isMuted;
    if (!isMuted) unlockBellAudio();
    syncMuteButtonUI();
  });

  document.getElementById('btn-bell-start')?.addEventListener('click', () => {
    startBellRingerSession({ clinicalLandmarks });
  });

  document.getElementById('btn-bell-stop')?.addEventListener('click', () => {
    clearTimers();
    if (examState.results.length > 0) {
      renderBellSummary();
    } else {
      setBellPhaseVisible('config');
    }
  });

  document.getElementById('btn-bell-retry')?.addEventListener('click', () => {
    setBellPhaseVisible('config');
    syncConfigButtonsUI();
  });

  document.getElementById('btn-bell-text-submit')?.addEventListener('click', () => {
    if (examState.locked || examState.phase !== 'running') return;
    const inputEl = document.getElementById('bell-text-input');
    const txt = inputEl?.value || '';
    if (!txt.trim()) return;
    const station = examState.stations[examState.currentIndex];
    const evalRes = evaluateBellRingerAnswer(station, { typedText: txt });
    finalizeStationAnswer({ isCorrect: evalRes.isCorrect, chosenLabel: txt.trim() });
  });

  document.getElementById('bell-text-input')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      document.getElementById('btn-bell-text-submit')?.click();
    }
  });

  document.getElementById('btn-bell-export-anki')?.addEventListener('click', () => {
    const sum = summarizeBellRingerSession(examState.results);
    if (sum.wrongZoneIds.length === 0) {
      runtimeHooks.showToast?.('ไม่มีข้อที่ตอบผิดสำหรับส่งออก');
      return;
    }
    const res = exportAnkiDeckFile('custom', {
      zoneIds: sum.wrongZoneIds,
      customSlug: 'BellRinger_Wrong',
    });
    if (res.ok) {
      runtimeHooks.showToast?.(`ส่งออกข้อที่ผิด ${res.count} ข้อเป็น Anki แล้ว -> ${res.filename}`);
    }
  });

  syncConfigButtonsUI();
}
