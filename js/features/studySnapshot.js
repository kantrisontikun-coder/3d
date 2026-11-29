import * as THREE from 'three';
import { state } from '../state.js';
import { ANATOMY_ZONES } from '../data/anatomyZones.js';
import { DARK_THEMES } from '../data/themes.js';
import {
  scene,
  camera,
  renderer,
  pinGroup,
  getActiveModelGroup,
} from '../engine/sceneManager.js';
import { resolveZone3DPoint as baseResolveZone3DPoint } from '../engine/anatomyClassifier.js';
import { resolveSmartZone3DPoint } from './precisionAnchors.js';
import { getSketchOverlayCanvas } from './sketchOverlay.js';

function resolveZone3DPoint(zoneId) {
  return resolveSmartZone3DPoint(zoneId) || baseResolveZone3DPoint(zoneId);
}

const SAFARI_REVOKE_DELAY_MS = 30000;

function drawRoundedRectPath(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function wrapLines(ctx, text, maxWidth, maxLines = 2) {
  const raw = String(text || '').trim();
  if (!raw) return [];
  const words = raw.split(/\s+/);
  const lines = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length >= maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  // Character-level trim for long Thai strings without spaces
  return lines.map((line) => {
    if (ctx.measureText(line).width <= maxWidth) return line;
    let out = line;
    while (out.length > 4 && ctx.measureText(`${out}…`).width > maxWidth) {
      out = out.slice(0, -1);
    }
    return `${out}…`;
  });
}

function getPinScreenPosition(zoneId, width, height) {
  let worldPt = null;
  if (pinGroup && pinGroup.visible) {
    worldPt = pinGroup.position.clone();
  } else if (zoneId) {
    const resolved = resolveZone3DPoint(zoneId);
    if (resolved?.point) worldPt = resolved.point.clone();
  }

  if (!worldPt || !camera) {
    return { x: width * 0.5, y: height * 0.45, valid: false };
  }

  const ndc = worldPt.project(camera);
  if (ndc.z < -1 || ndc.z > 1) {
    return { x: width * 0.5, y: height * 0.45, valid: false };
  }

  const sx = (ndc.x * 0.5 + 0.5) * width;
  const sy = (-ndc.y * 0.5 + 0.5) * height;
  return {
    x: Math.max(24, Math.min(width - 24, sx)),
    y: Math.max(24, Math.min(height - 24, sy)),
    valid: true,
  };
}

function triggerPngDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), SAFARI_REVOKE_DELAY_MS);
}

/**
 * Captures a high-resolution Study Card PNG directly from the active WebGL viewport:
 * - Forces a fresh synchronous `renderer.render(scene, camera)` so capture works even
 *   with Render-on-Demand and `preserveDrawingBuffer: false`.
 * - Draws studio backdrop + 3D frame + Callout Leader Line to the pin + Label Box.
 * - Supports `occlusion: true` to mask structure names for Anki Image Occlusion / self-testing.
 */
export async function captureStudyCardSnapshot(zoneId, { occlusion = false } = {}) {
  if (!renderer || !scene || !camera || !getActiveModelGroup()) {
    return { ok: false, error: 'กรุณาโหลดโมเดล 3D ก่อนแคปการ์ด' };
  }

  const zoneData = ANATOMY_ZONES[zoneId];
  if (!zoneData) {
    return { ok: false, error: 'ไม่พบข้อมูลโซนกายวิภาคที่เลือก' };
  }

  // Render a fresh frame synchronously right before reading the WebGL drawing buffer
  renderer.render(scene, camera);

  const srcCanvas = renderer.domElement;
  const srcW = srcCanvas.width || window.innerWidth || 1024;
  const srcH = srcCanvas.height || window.innerHeight || 768;

  // High-res output capped safely at 1600px on longest edge to keep iPad Safari RAM light
  const maxEdge = 1600;
  const scale = Math.min(1, maxEdge / Math.max(srcW, srcH));
  const outW = Math.max(640, Math.round(srcW * scale));
  const outH = Math.max(480, Math.round(srcH * scale));

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const ctx = outCanvas.getContext('2d');
  if (!ctx) {
    return { ok: false, error: 'ไม่สามารถสร้าง Canvas สำหรับบันทึกภาพได้' };
  }

  const theme = DARK_THEMES[state.bgTheme] || DARK_THEMES.obsidian_crimson;
  const accentHex = theme.accentHex || '#f43f5e';
  const baseColor = theme.baseColor || '#09090d';

  // 1. Studio dark radial background behind transparent WebGL canvas
  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, outW, outH);
  const grad = ctx.createRadialGradient(
    outW * 0.5,
    outH * 0.4,
    outW * 0.05,
    outW * 0.5,
    outH * 0.45,
    Math.max(outW, outH) * 0.72
  );
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.06)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0.48)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, outW, outH);

  // 2. Draw crisp 3D WebGL frame
  ctx.drawImage(srcCanvas, 0, 0, outW, outH);

  // 2b. Composite visible iPad/Desktop Sketch Overlay strokes if present
  const sketchCanvas = getSketchOverlayCanvas();
  if (sketchCanvas && sketchCanvas.width > 0 && sketchCanvas.height > 0) {
    ctx.drawImage(sketchCanvas, 0, 0, outW, outH);
  }

  // 3. Project active surface pin coordinate onto output canvas
  const pin = getPinScreenPosition(zoneId, outW, outH);
  const uiScale = Math.max(0.85, Math.min(1.4, outW / 1100));

  // Choose label box placement on the side with more free horizontal space
  const boxW = Math.round(Math.min(outW * 0.44, 410 * uiScale));
  const boxH = Math.round((occlusion ? 112 : 124) * uiScale);
  const margin = Math.round(28 * uiScale);
  const placeOnRight = pin.x < outW * 0.52;
  const boxX = placeOnRight ? outW - boxW - margin : margin;
  const boxY = Math.max(
    margin + Math.round(28 * uiScale),
    Math.min(outH - boxH - margin - Math.round(26 * uiScale), pin.y - boxH * 0.5)
  );

  // 4. Draw callout leader line + pin target reticle
  const anchorX = placeOnRight ? boxX : boxX + boxW;
  const anchorY = boxY + boxH * 0.5;
  const elbowX = placeOnRight
    ? Math.max(pin.x + 26 * uiScale, anchorX - 38 * uiScale)
    : Math.min(pin.x - 26 * uiScale, anchorX + 38 * uiScale);

  ctx.save();
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = Math.max(2, 2.5 * uiScale);
  ctx.shadowColor = 'rgba(0, 0, 0, 0.75)';
  ctx.shadowBlur = 8 * uiScale;
  ctx.beginPath();
  ctx.moveTo(pin.x, pin.y);
  ctx.lineTo(elbowX, anchorY);
  ctx.lineTo(anchorX, anchorY);
  ctx.stroke();

  // Outer reticle ring on pin
  ctx.beginPath();
  ctx.arc(pin.x, pin.y, 11 * uiScale, 0, Math.PI * 2);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2.2 * uiScale;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(pin.x, pin.y, 5 * uiScale, 0, Math.PI * 2);
  ctx.fillStyle = accentHex;
  ctx.fill();
  ctx.restore();

  // 5. Draw Callout Structure Card Box
  ctx.save();
  drawRoundedRectPath(ctx, boxX, boxY, boxW, boxH, 16 * uiScale);
  ctx.fillStyle = 'rgba(12, 11, 18, 0.90)';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
  ctx.shadowBlur = 22 * uiScale;
  ctx.fill();
  ctx.lineWidth = 2 * uiScale;
  ctx.strokeStyle = accentHex;
  ctx.stroke();
  ctx.restore();

  const padX = Math.round(16 * uiScale);
  const padY = Math.round(14 * uiScale);
  const innerW = boxW - padX * 2;

  if (occlusion) {
    // Occlusion mode: draw bold opaque mask hiding structure name for Image Occlusion practice
    ctx.font = `600 ${Math.round(12 * uiScale)}px Prompt, Inter, sans-serif`;
    ctx.fillStyle = '#7dd3fc';
    ctx.fillText('IMAGE OCCLUSION • ทายชื่อโครงสร้างนี้', boxX + padX, boxY + padY + Math.round(11 * uiScale));

    const maskX = boxX + padX;
    const maskY = boxY + padY + Math.round(22 * uiScale);
    const maskW = innerW;
    const maskH = boxH - padY * 2 - Math.round(24 * uiScale);

    ctx.save();
    drawRoundedRectPath(ctx, maskX, maskY, maskW, maskH, 10 * uiScale);
    ctx.fillStyle = accentHex;
    ctx.fill();
    ctx.setLineDash([6 * uiScale, 5 * uiScale]);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.lineWidth = 1.6 * uiScale;
    ctx.stroke();
    ctx.restore();

    ctx.font = `700 ${Math.round(22 * uiScale)}px Inter, Prompt, sans-serif`;
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('?  [ ปิดเฉลย ]', maskX + maskW * 0.5, maskY + maskH * 0.5);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  } else {
    // Normal study card: show spinal level + Thai title + English title
    ctx.font = `600 ${Math.round(12 * uiScale)}px Inter, Prompt, sans-serif`;
    ctx.fillStyle = '#7dd3fc';
    const levelText = zoneData.level || 'Surface Anatomy';
    ctx.fillText(wrapLines(ctx, levelText, innerW, 1)[0] || levelText, boxX + padX, boxY + padY + Math.round(12 * uiScale));

    ctx.font = `700 ${Math.round(20 * uiScale)}px Prompt, Inter, sans-serif`;
    ctx.fillStyle = '#ffffff';
    const thLines = wrapLines(ctx, zoneData.th, innerW, 2);
    let textY = boxY + padY + Math.round(40 * uiScale);
    thLines.forEach((line) => {
      ctx.fillText(line, boxX + padX, textY);
      textY += Math.round(24 * uiScale);
    });

    ctx.font = `500 ${Math.round(13.5 * uiScale)}px Inter, Prompt, sans-serif`;
    ctx.fillStyle = theme.accentText || '#fda4af';
    const enLine = wrapLines(ctx, zoneData.en, innerW, 1)[0] || zoneData.en;
    ctx.fillText(enLine, boxX + padX, Math.min(boxY + boxH - padY, textY + Math.round(4 * uiScale)));
  }

  // 6. Subtle corner watermark
  ctx.font = `500 ${Math.round(11 * uiScale)}px Inter, Prompt, sans-serif`;
  ctx.fillStyle = 'rgba(244, 244, 245, 0.55)';
  ctx.textAlign = 'right';
  const tag = occlusion ? 'Surface Anatomy Probe 3D • Occlusion Card' : 'Surface Anatomy Probe 3D • Study Card';
  ctx.fillText(tag, outW - margin, outH - Math.round(14 * uiScale));
  ctx.textAlign = 'left';

  const blob = await new Promise((resolve) => outCanvas.toBlob(resolve, 'image/png'));
  if (!blob) {
    return { ok: false, error: 'ไม่สามารถแปลงภาพเป็นไฟล์ PNG ได้' };
  }

  const slug = String(zoneId).replace(/[^a-z0-9_-]+/gi, '_');
  const modeSlug = occlusion ? 'Occlusion' : 'StudyCard';
  const filename = `Anatomy_${slug}_${modeSlug}.png`;
  triggerPngDownload(blob, filename);

  return { ok: true, filename, occlusion };
}
