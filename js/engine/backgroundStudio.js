import { state } from '../state.js';
import { DARK_THEMES, BG_PATTERNS } from '../data/themes.js';
import {
  scene,
  rimLight,
  updateFloorStage,
  setProbeMarkerColor,
  requestRender,
} from './sceneManager.js';
import {
  saveUserPrefs,
  saveCustomBackground,
  clearCustomBackground,
  loadCustomBackground,
} from '../storage/modelStore.js';

let lastAppliedFloorKey = null;

function downscaleImageFile(file, maxDim = 1920, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        const scale = maxDim / Math.max(width, height);
        width = Math.max(1, Math.round(width * scale));
        height = Math.max(1, Math.round(height * scale));
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, width, height);
      let out = canvas.toDataURL('image/webp', quality);
      if (!out.startsWith('data:image/webp')) {
        out = canvas.toDataURL('image/jpeg', quality);
      }
      resolve(out);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

export function applyBackgroundStudio({ persist = true, cssOnly = false } = {}) {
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

  if (!cssOnly) {
    if (scene?.fog) {
      scene.fog.color.setHex(theme.fogColor);
    }
    if (rimLight) {
      rimLight.color.setHex(state.bgSyncLights ? theme.rimColor : 0xf43f5e);
      rimLight.intensity = state.lightingProfile === 'anime_mmd' ? 0.20 : 0.62;
    }
    const floorAccent = state.bgSyncLights ? theme.floorPrimary : 0xf43f5e;
    const floorKey = `${state.bgFloorStyle}:${floorAccent}:${theme.floorSecondary}`;
    if (floorKey !== lastAppliedFloorKey) {
      lastAppliedFloorKey = floorKey;
      updateFloorStage(state.bgFloorStyle, floorAccent, theme.floorSecondary);
    }
    setProbeMarkerColor(state.bgSyncLights ? theme.rimColor : 0xf43f5e);
    requestRender('bg-studio');
  }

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
    applyBackgroundStudio({ persist: false, cssOnly: true });
  }
}

export async function setCustomWallpaperFile(file) {
  const dataUrl = await downscaleImageFile(file, 1920, 0.82);
  await saveCustomBackground(dataUrl, file.name);
  state.bgCustomImageDataUrl = dataUrl;
  state.bgCustomImageName = file.name;
  applyBackgroundStudio({ persist: true, cssOnly: true });
}

export async function removeCustomWallpaper() {
  await clearCustomBackground();
  state.bgCustomImageDataUrl = null;
  state.bgCustomImageName = null;
  applyBackgroundStudio({ persist: true, cssOnly: true });
}
