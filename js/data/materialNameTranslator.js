// Dictionary-driven MMD & GLB Mesh/Material name translator (CN / JP / Pinyin -> Clean English)

const EXACT_PHRASE_MAP = new Map([
  // Face, eyes, mouth, head details
  ['颜', 'Face'],
  ['顔', 'Face'],
  ['顏', 'Face'],
  ['脸', 'Face'],
  ['臉', 'Face'],
  ['脸部', 'Face'],
  ['面部', 'Face'],
  ['颜+', 'Blush / Face Overlay'],
  ['顔+', 'Blush / Face Overlay'],
  ['顏+', 'Blush / Face Overlay'],
  ['照れ', 'Blush Overlay'],
  ['赤面', 'Blush Overlay'],
  ['颜赤', 'Blush Overlay'],
  ['腮红', 'Cheek Blush'],
  ['cheek', 'Cheek Blush'],
  ['biaoq', 'Expression'],
  ['表情', 'Expression'],
  ['zhouweng', 'Face Lines'],
  ['白目', 'Sclera'],
  ['眼白', 'Sclera'],
  ['目光', 'Eye Highlight'],
  ['眼高光', 'Eye Highlight'],
  ['eye hi', 'Eye Highlight'],
  ['eye+', 'Eye Highlight'],
  ['目影', 'Eye Shadow'],
  ['眼影', 'Eye Shadow'],
  ['眉睫', 'Brows & Lashes'],
  ['眉', 'Eyebrows'],
  ['まゆ', 'Eyebrows'],
  ['まゆげ', 'Eyebrows'],
  ['mei', 'Eyebrows'],
  ['mei xia', 'Lower Lashes'],
  ['まつげ', 'Eyelashes'],
  ['睫', 'Eyelashes'],
  ['睫毛', 'Eyelashes'],
  ['jie', 'Eyelashes'],
  ['瞳', 'Iris / Eyes'],
  ['眼', 'Eyes'],
  ['目', 'Eyes'],
  ['口', 'Mouth'],
  ['くち', 'Mouth'],
  ['嘴', 'Mouth'],
  ['kou', 'Mouth'],
  ['舌', 'Tongue'],
  ['she', 'Tongue'],
  ['歯', 'Teeth'],
  ['齿', 'Teeth'],
  ['齒', 'Teeth'],
  ['唇', 'Lips'],
  ['耳', 'Ears'],
  ['耳朵', 'Ears'],

  // Hair
  ['前发', 'Front Hair'],
  ['前髪', 'Front Hair'],
  ['后发', 'Back Hair'],
  ['後ろ髪', 'Back Hair'],
  ['後髪', 'Back Hair'],
  ['侧发', 'Side Hair'],
  ['横髪', 'Side Hair'],
  ['髪羽', 'Hair Feather'],
  ['发羽', 'Hair Feather'],
  ['头发', 'Hair'],
  ['髪', 'Hair'],
  ['髮', 'Hair'],
  ['发', 'Hair'],
  ['toufa', 'Hair'],
  ['辫', 'Braid'],
  ['辮', 'Braid'],
  ['马尾', 'Ponytail'],
  ['双马尾', 'Twin Tails'],
  ['呆毛', 'Ahoge Hair'],

  // Body parts
  ['体肌', 'Body Skin'],
  ['身体肌', 'Body Skin'],
  ['肌', 'Body Skin'],
  ['皮肤', 'Body Skin'],
  ['皮膚', 'Body Skin'],
  ['肌肤', 'Body Skin'],
  ['素体', 'Body Base'],
  ['身体', 'Body'],
  ['体', 'Body'],
  ['首', 'Neck'],
  ['脖子', 'Neck'],
  ['颈', 'Neck'],
  ['頸', 'Neck'],
  ['肩', 'Shoulders'],
  ['毛肩', 'Fur Collar'],
  ['腕', 'Wrists / Arms'],
  ['手', 'Hands'],
  ['指甲', 'Fingernails'],
  ['足', 'Legs / Feet'],
  ['脚', 'Feet'],
  ['腿', 'Legs'],
  ['腰', 'Waist'],
  ['胸', 'Chest'],

  // Clothing & accessories
  ['上衣边', 'Top Trim'],
  ['上衣', 'Top Outfit'],
  ['下装', 'Bottom Outfit'],
  ['内着', 'Innerwear'],
  ['內著', 'Innerwear'],
  ['紧身衣', 'Bodysuit'],
  ['身体紧身衣', 'Bodysuit'],
  ['裙摆', 'Skirt'],
  ['裙擺', 'Skirt'],
  ['裙', 'Skirt'],
  ['qunzi', 'Skirt'],
  ['连衣裙', 'Dress'],
  ['ドレス', 'Dress'],
  ['服', 'Clothes'],
  ['衣', 'Outfit'],
  ['衣装', 'Outfit'],
  ['yifu', 'Outfit'],
  ['披肩带', 'Shawl Strap'],
  ['披肩帶', 'Shawl Strap'],
  ['披肩', 'Shawl'],
  ['披风', 'Cape'],
  ['披風', 'Cape'],
  ['斗篷', 'Cloak'],
  ['マント', 'Cape'],
  ['ケープ', 'Cape'],
  ['外套', 'Coat'],
  ['大衣', 'Overcoat'],
  ['风衣', 'Trench Coat'],
  ['马甲', 'Vest'],
  ['衬衫', 'Shirt'],
  ['手套', 'Gloves'],
  ['袖', 'Sleeves'],
  ['袜', 'Stockings'],
  ['襪', 'Stockings'],
  ['タイツ', 'Tights'],
  ['鞋', 'Shoes'],
  ['靴', 'Boots'],
  ['xiezi', 'Shoes'],
  ['银饰', 'Silver Trim'],
  ['金饰', 'Gold Trim'],
  ['金飾', 'Gold Trim'],
  ['金属', 'Metal'],
  ['金屬', 'Metal'],
  ['项链', 'Necklace'],
  ['項鏈', 'Necklace'],
  ['耳环流苏', 'Earring Tassels'],
  ['耳環流苏', 'Earring Tassels'],
  ['耳环', 'Earrings'],
  ['耳環', 'Earrings'],
  ['流苏', 'Tassels'],
  ['发饰', 'Hair Accessory'],
  ['發飾', 'Hair Accessory'],
  ['头饰', 'Headpiece'],
  ['頭飾', 'Headpiece'],
  ['发卡', 'Hairpin'],
  ['蝴蝶结', 'Ribbon Bow'],
  ['リボン', 'Ribbon'],
  ['饰', 'Accessories'],
  ['飾', 'Accessories'],
  ['花', 'Flower Acc'],
  ['武器', 'Weapon'],
  ['羽', 'Feather'],
  ['眼镜', 'Glasses'],
  ['眼鏡', 'Glasses'],

  // Effects / misc
  ['透明', 'Transparent Layer'],
  ['光', 'Glow Effect'],
  ['特效', 'Effect Overlay'],
  ['星星', 'Star Acc'],
  ['星', 'Star Acc'],
  ['心', 'Heart Acc'],
  ['hou', 'Back Head'],
  ['bai', 'White Accent'],
]);

// Ordered longest-first keys for compound Chinese/Japanese phrase matching
const TOKEN_DICTIONARY = [
  ['耳环流苏', 'Earring Tassels'],
  ['耳環流苏', 'Earring Tassels'],
  ['身体紧身衣', 'Bodysuit'],
  ['上衣边', 'Top Trim'],
  ['披肩带', 'Shawl Strap'],
  ['披肩帶', 'Shawl Strap'],
  ['连衣裙', 'Dress'],
  ['後ろ髪', 'Back Hair'],
  ['前髪', 'Front Hair'],
  ['前发', 'Front Hair'],
  ['后发', 'Back Hair'],
  ['後髪', 'Back Hair'],
  ['侧发', 'Side Hair'],
  ['横髪', 'Side Hair'],
  ['双马尾', 'Twin Tails'],
  ['马尾', 'Ponytail'],
  ['髪羽', 'Hair Feather'],
  ['发羽', 'Hair Feather'],
  ['头发', 'Hair'],
  ['白目', 'Sclera'],
  ['眼白', 'Sclera'],
  ['目光', 'Eye Highlight'],
  ['眼高光', 'Eye Highlight'],
  ['目影', 'Eye Shadow'],
  ['眼影', 'Eye Shadow'],
  ['眉睫', 'Brows & Lashes'],
  ['睫毛', 'Eyelashes'],
  ['指甲', 'Nails'],
  ['緊身衣', 'Bodysuit'],
  ['紧身衣', 'Bodysuit'],
  ['内着', 'Innerwear'],
  ['內著', 'Innerwear'],
  ['裙摆', 'Skirt'],
  ['裙擺', 'Skirt'],
  ['银饰', 'Silver Trim'],
  ['金饰', 'Gold Trim'],
  ['金飾', 'Gold Trim'],
  ['金属', 'Metal'],
  ['金屬', 'Metal'],
  ['项链', 'Necklace'],
  ['項鏈', 'Necklace'],
  ['耳环', 'Earrings'],
  ['耳環', 'Earrings'],
  ['流苏', 'Tassels'],
  ['蝴蝶结', 'Ribbon Bow'],
  ['蝴蝶', 'Butterfly'],
  ['头饰', 'Headpiece'],
  ['頭飾', 'Headpiece'],
  ['发饰', 'Hair Accessory'],
  ['發飾', 'Hair Accessory'],
  ['発飾', 'Hair Accessory'],
  ['披肩', 'Shawl'],
  ['披风', 'Cape'],
  ['披風', 'Cape'],
  ['斗篷', 'Cloak'],
  ['手套', 'Gloves'],
  ['外套', 'Coat'],
  ['上衣', 'Top'],
  ['下装', 'Bottoms'],
  ['体肌', 'Body Skin'],
  ['皮肤', 'Skin'],
  ['皮膚', 'Skin'],
  ['素体', 'Body Base'],
  ['身体', 'Body'],
  ['脖子', 'Neck'],
  ['颜赤', 'Blush'],
  ['顔', 'Face'],
  ['颜', 'Face'],
  ['脸', 'Face'],
  ['顏', 'Face'],
  ['臉', 'Face'],
  ['はだ', 'Skin'],
  ['肌', 'Skin'],
  ['体', 'Body'],
  ['首', 'Neck'],
  ['毛肩', 'Fur Shoulder'],
  ['肩', 'Shoulder'],
  ['腕', 'Wrist'],
  ['手', 'Hand'],
  ['足', 'Leg'],
  ['脚', 'Foot'],
  ['腿', 'Leg'],
  ['髪', 'Hair'],
  ['髮', 'Hair'],
  ['发', 'Hair'],
  ['辮', 'Braid'],
  ['辫', 'Braid'],
  ['まつげ', 'Eyelashes'],
  ['まゆげ', 'Eyebrows'],
  ['まゆ', 'Eyebrows'],
  ['眉', 'Eyebrow'],
  ['睫', 'Eyelash'],
  ['瞳', 'Iris'],
  ['眼', 'Eye'],
  ['目', 'Eye'],
  ['口', 'Mouth'],
  ['舌', 'Tongue'],
  ['歯', 'Teeth'],
  ['齿', 'Teeth'],
  ['齒', 'Teeth'],
  ['唇', 'Lip'],
  ['耳', 'Ear'],
  ['裙', 'Skirt'],
  ['服', 'Clothes'],
  ['衣', 'Outfit'],
  ['袖', 'Sleeve'],
  ['袜', 'Stockings'],
  ['襪', 'Stockings'],
  ['鞋', 'Shoes'],
  ['靴', 'Boots'],
  ['饰', 'Trim'],
  ['飾', 'Trim'],
  ['帯', 'Belt'],
  ['带', 'Strap'],
  ['边', 'Trim'],
  ['羽', 'Feather'],
  ['花', 'Flower'],
  ['星', 'Star'],
  ['心', 'Heart'],
  ['光', 'Glow'],
];

const HAS_CJK_RE = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7af]/;
const GENERIC_EN_RE = /^(?:mat(?:erial)?|mesh|node|primitive|surface|group|object|slot|part)[_\s-]*\d*$/i;
const PINYIN_OR_ALIAS_RE = /^(?:biaoq|zhouweng|toufa|yifu|qunzi|xiezi|mei|jie|kou|she|hou|bai)(?:[\s_-]*\d+|\s+xia)?$/i;

function toTitleCase(str) {
  return String(str || '')
    .replace(/[_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b([a-z])/g, (m) => m.toUpperCase());
}

/**
 * Checks if an English hint string is genuinely descriptive (non-CJK, non-empty, not generic Mat_0).
 */
export function isUsefulEnglishName(name) {
  const s = String(name || '').trim();
  if (!s) return false;
  if (HAS_CJK_RE.test(s)) return false;
  if (GENERIC_EN_RE.test(s)) return false;
  if (PINYIN_OR_ALIAS_RE.test(s)) return false;
  if (/^[0-9\s._+\-()]+$/.test(s)) return false;
  return true;
}

/**
 * Translates any CJK / JP / Pinyin / Mixed MMD or GLB layer name into clean English.
 */
export function translateLayerName(rawName, englishHint = '', autoRole = 'auto') {
  const raw = String(rawName || '').trim();
  const hint = String(englishHint || '').trim();

  // Prefer genuine English metadata if supplied (e.g. PMX englishName)
  if (isUsefulEnglishName(hint)) {
    return toTitleCase(hint);
  }
  if (isUsefulEnglishName(raw)) {
    return toTitleCase(raw);
  }

  // Exact match lookup first (stripping trailing numbers & '+' first)
  let work = raw;
  const hasPlus = /\+$/.test(work);
  if (hasPlus) work = work.slice(0, -1).trim();

  const numMatch = work.match(/^(.*?)(\d+)$/);
  const baseWork = numMatch ? numMatch[1].trim() : work;
  const trailingNum = numMatch ? numMatch[2] : '';

  const exactDirect = EXACT_PHRASE_MAP.get(raw.toLowerCase()) || EXACT_PHRASE_MAP.get(raw);
  if (exactDirect) return exactDirect;

  const exactBase = EXACT_PHRASE_MAP.get(baseWork.toLowerCase()) || EXACT_PHRASE_MAP.get(baseWork);
  if (exactBase) {
    let label = exactBase;
    if (trailingNum) label = `${label} ${trailingNum}`;
    if (hasPlus && !/overlay/i.test(label)) label = `${label} Overlay`;
    return label;
  }

  // Longest-match compound translation across remaining CJK tokens
  let translated = baseWork;
  const foundParts = [];
  let cursor = 0;
  while (cursor < translated.length) {
    let matched = false;
    for (const [token, en] of TOKEN_DICTIONARY) {
      if (translated.startsWith(token, cursor)) {
        if (foundParts[foundParts.length - 1] !== en) {
          foundParts.push(en);
        }
        cursor += token.length;
        matched = true;
        break;
      }
    }
    if (!matched) {
      const ch = translated[cursor];
      if (!HAS_CJK_RE.test(ch) && /[A-Za-z0-9]/.test(ch)) {
        // Collect contiguous ASCII chunk
        let end = cursor + 1;
        while (end < translated.length && /[A-Za-z0-9_-]/.test(translated[end])) end++;
        const ascii = translated.slice(cursor, end).replace(/[_-]+/g, ' ').trim();
        if (ascii) foundParts.push(toTitleCase(ascii));
        cursor = end;
      } else {
        cursor += 1;
      }
    }
  }

  let result = foundParts.join(' ').replace(/\s+/g, ' ').trim();

  if (!result || HAS_CJK_RE.test(result)) {
    result = autoRole === 'inner'
      ? 'Body Layer'
      : autoRole === 'hair'
        ? 'Hair Layer'
        : autoRole === 'outer'
          ? 'Outfit Layer'
          : 'Mesh Layer';
  }

  if (trailingNum && !result.endsWith(trailingNum)) {
    result = `${result} ${trailingNum}`;
  }
  if (hasPlus && !/overlay|highlight|blush/i.test(result)) {
    result = `${result} Overlay`;
  }

  return result;
}

/**
 * Deduplicates translated English names across a model's layers (e.g., Clothes -> Clothes 1, Clothes 2).
 */
export function deduplicateEnglishNames(items) {
  const totals = new Map();
  for (const item of items) {
    const key = item.nameEn;
    totals.set(key, (totals.get(key) || 0) + 1);
  }
  const seen = new Map();
  for (const item of items) {
    const base = item.nameEn;
    if ((totals.get(base) || 0) > 1) {
      const idx = (seen.get(base) || 0) + 1;
      seen.set(base, idx);
      // Avoid double numbering if name already ends with a standalone index
      item.nameEn = `${base} (${idx})`;
    }
  }
  return items;
}
