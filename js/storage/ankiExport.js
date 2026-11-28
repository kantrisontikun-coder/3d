import { ANATOMY_ZONES } from '../data/anatomyZones.js';
import { state } from '../state.js';

function cleanField(str) {
  return String(str || '-')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\t+/g, ' ')
    .replace(/[\r\n]+/g, '<br>');
}

export function buildAnkiDeckTSV(scope = 'bookmarked') {
  const entries = Object.entries(ANATOMY_ZONES).filter(([zoneId]) => {
    if (scope === 'bookmarked') return state.bookmarks.has(zoneId);
    if (scope === 'weak') {
      const st = state.studyStats.get(zoneId);
      return st && st.wrongCount > 0;
    }
    return true;
  });

  if (entries.length === 0) {
    return { tsv: null, count: 0, filename: null };
  }

  const lines = [
    '#separator:tab',
    '#html:true',
    '#tags column:3',
  ];

  for (const [zoneId, z] of entries) {
    const st = state.studyStats.get(zoneId);
    const front = [
      `<div style="font-size:18px;font-weight:700">${cleanField(z.th)}</div>`,
      `<div style="color:#888;margin-top:4px">${cleanField(z.en)}</div>`,
      `<div style="font-size:12px;color:#0ea5e9;margin-top:4px">${cleanField(z.level)}</div>`,
    ].join('');

    const backParts = [
      `<b>กระดูก/จุดคลำ:</b> ${cleanField(z.bones)}`,
      `<b>กล้ามเนื้อ:</b> ${cleanField(z.muscles)}`,
      `<b>อวัยวะ/หลอดเลือด/ประสาท:</b> ${cleanField(z.organs)}`,
      `<b>✦ Clinical Pearl:</b> ${cleanField(z.pearl)}`,
    ];
    if (st && st.wrongCount > 0) {
      backParts.push(`<i style="color:#f43f5e">(ตอบผิดสะสม ${st.wrongCount} ครั้ง)</i>`);
    }
    const back = backParts.join('<br><br>');

    const tags = ['SurfaceAnatomy', `cat::${z.cat}`];
    if (state.bookmarks.has(zoneId)) tags.push('bookmarked');
    if (st && st.wrongCount > 0) tags.push('weak_spot');

    lines.push(`${front}\t${back}\t${tags.join(' ')}`);
  }

  // UTF-8 BOM guarantees Thai characters import cleanly into Anki Desktop / AnkiDroid / AnkiMobile
  const tsv = `\uFEFF${lines.join('\n')}\n`;
  const scopeSlug = scope === 'bookmarked' ? 'Bookmarked' : scope === 'weak' ? 'WeakSpots' : 'All55Zones';
  const filename = `SurfaceAnatomy_Anki_${scopeSlug}.txt`;

  return { tsv, count: entries.length, filename };
}

export function downloadAnkiDeck(scope = 'bookmarked') {
  const { tsv, count, filename } = buildAnkiDeckTSV(scope);
  if (!tsv || count === 0) {
    return { ok: false, count: 0 };
  }

  const blob = new Blob([tsv], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);

  return { ok: true, count, filename };
}
