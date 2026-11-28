import { state } from '../state.js';
import { DARK_THEMES, BG_PATTERNS } from '../data/themes.js';
import {
  scene,
  rimLight,
  updateFloorStage,
  setProbeMarkerColor,
} from './sceneManager.js';
import {
  saveUserPrefs,
  saveCustomBackground,
  clearCustomBackground,
  loadCustomBackground,
} from '../storage/modelStore.js';

export function applyBackgroundStudio({ persist = true } = {}) {
  const theme = DARK_THEMES[state.bgTheme] || DARK_THEMES.obsidian_crimson;
  const pattern = BG_PATTERNS[state.bgPattern] || BG_PATTERNS.dots;

  const root = document.documentElement;
  root.style.setProperty('--accent', theme.accentHex);
  root.style.setProperty('--accent-soft', theme.accentSoft);
  root.style.setProperty('--accent-border', theme.accentBorder);
  root.style.setProperty('--accent-text', theme.accentText);
  root.style.setProperty('--bg-base-color', theme.baseColor);

  const bgBaseEl = document.getElementById('bg-base');
  const bgPatternEl = document.getElementById('bg-pattern');
  const bgCustomEl = document.getElementById('bg-custom');
  const bgVignetteEl = document.getElementById('bg-vignette');

  if (bgBaseEl) {
    bgBaseEl.style.background = theme.bgGradient;
  }

  if (bgPatternEl) {
    if (pattern.id === 'none' || state.bgPatternOpacity <= 0.01) {
      bgPatternEl.style.backgroundImage = 'none';
      bgPatternEl.style.opacity = '0';
    } else {
      bgPatternEl.style.backgroundImage = pattern.css;
      bgPatternEl.style.backgroundSize = pattern.size;
      bgPatternEl.style.opacity = String(state.bgPatternOpacity);
    }
  }

  if (bgCustomEl && bgVignetteEl) {
    if (state.bgCustomImageDataUrl) {
      bgCustomEl.style.backgroundImage = `url("${state.bgCustomImageDataUrl}")`;
      bgCustomEl.style.filter = state.bgCustomBlur > 0 ? `blur(${state.bgCustomBlur}px)` : 'none';
      bgCustomEl.style.transform = state.bgCustomBlur > 0 ? 'scale(1.04)' : 'scale(1)';
      bgCustomEl.style.opacity = '1';
      bgVignetteEl.style.background = `radial-gradient(circle at 50% 42%, rgba(5,5,8,${Math.max(0.25, state.bgCustomDim - 0.15).toFixed(2)}) 0%, rgba(5,5,8,${Math.min(0.96, state.bgCustomDim + 0.18).toFixed(2)}) 85%)`;
    } else {
      bgCustomEl.style.backgroundImage = 'none';
      bgCustomEl.style.opacity = '0';
      bgVignetteEl.style.background = 'radial-gradient(circle at 50% 45%, transparent 40%, rgba(0,0,0,0.45) 100%)';
    }
  }

  // Synchronize Three.js atmosphere (fog, rimLight, floor stage, surface marker)
  if (scene?.fog) {
    scene.fog.color.setHex(theme.fogColor);
  }
  if (rimLight) {
    rimLight.color.setHex(state.bgSyncLights ? theme.rimColor : 0xf43f5e);
  }
  const floorAccent = state.bgSyncLights ? theme.floorPrimary : 0xf43f5e;
  updateFloorStage(state.bgFloorStyle, floorAccent, theme.floorSecondary);
  setProbeMarkerColor(state.bgSyncLights ? theme.rimColor : 0xf43f5e);

  if (persist) {
    saveUserPrefs({
      bgTheme: state.bgTheme,
      bgPattern: state.bgPattern,
      bgPatternOpacity: state.bgPatternOpacity,
      bgFloorStyle: state.bgFloorStyle,
      bgSyncLights: state.bgSyncLights,
      bgCustomDim: state.bgCustomDim,
      bgCustomBlur: state.bgCustomBlur,
      perfMode: state.perfMode,
    });
  }
}

export async function restoreCustomWallpaper() {
  const rec = await loadCustomBackground();
  if (rec?.dataUrl) {
    state.bgCustomImageDataUrl = rec.dataUrl;
    state.bgCustomImageName = rec.name || 'Custom Dark BG';
    applyBackgroundStudio({ persist: false });
  }
}

export async function setCustomWallpaperFile(file) {
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

  await saveCustomBackground(dataUrl, file.name);
  state.bgCustomImageDataUrl = dataUrl;
  state.bgCustomImageName = file.name;
  applyBackgroundStudio({ persist: true });
}

export async function removeCustomWallpaper() {
  await clearCustomBackground();
  state.bgCustomImageDataUrl = null;
  state.bgCustomImageName = null;
  applyBackgroundStudio({ persist: true });
}
