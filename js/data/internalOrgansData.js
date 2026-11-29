// Stylized Medical 3D Internal Organs Metadata & 55-Zone Bi-Directional Sync Mapping

export const INTERNAL_ORGANS_DATA = {
  heart: {
    id: 'heart',
    en: 'Heart',
    th: 'หัวใจ',
    primaryZone: 'heart_mitral',
    linkedZones: [
      'heart_aortic',
      'heart_pulmonic',
      'heart_tricuspid',
      'heart_mitral',
      'sternal_angle',
      'clavicular_suprasternal',
    ],
    colorHex: 0xe11d48,
    emissiveHex: 0x4c0519,
    summary: 'ห้องหัวใจทั้ง 4 ห้องและขั้วเอออร์ตา อยู่หลังกระดูกอกค่อนไปทางซ้าย ยอดหัวใจ (PMI) ตรงช่องซี่โครงซ้ายที่ 5',
    pearl: 'เสียงลิ้นหัวใจทั้ง 4 จุด (Aortic, Pulmonic, Tricuspid, Mitral) ใช้ฟังแยกความผิดปกติของลิ้นหัวใจและอาการปวดร้าวหัวใจไปแขนซ้าย/กราม',
  },
  lung_right: {
    id: 'lung_right',
    en: 'Right Lung (3 Lobes)',
    th: 'ปอดขวา (3 พู)',
    primaryZone: 'chest_right_lung',
    linkedZones: [
      'chest_right_lung',
      'back_lung_base',
      'back_scapular',
      'back_interscapular',
      'chest_lateral',
    ],
    colorHex: 0xfb7185,
    emissiveHex: 0x4c0519,
    summary: 'ปอดข้างขวามีขนาดใหญ่กว่าข้างซ้ายเล็กน้อย แบ่งเป็น 3 พู (บน กลาง ล่าง) ฐานปอดวางอยู่บนกระบังลมเหนือตับ',
    pearl: 'หลอดลมขวาตั้งชันและกว้างกว่าข้างซ้าย จึงเป็นตำแหน่งที่มักพบการสำลักสิ่งแปลกปลอมหรือปอดอักเสบจากการสำลักได้บ่อย',
  },
  lung_left: {
    id: 'lung_left',
    en: 'Left Lung (2 Lobes)',
    th: 'ปอดซ้าย (2 พู)',
    primaryZone: 'chest_left_lung',
    linkedZones: [
      'chest_left_lung',
      'back_lung_base',
      'back_scapular',
      'back_interscapular',
      'chest_lateral',
    ],
    colorHex: 0xfb7185,
    emissiveHex: 0x4c0519,
    summary: 'ปอดข้างซ้ายแบ่งเป็น 2 พู (บนและล่าง) และมีรอยเว้า Cardiac Notch ด้านในเพื่อโอบรับตำแหน่งหัวใจ',
    pearl: 'การเคาะและฟังปอดด้านหน้า-ด้านข้างควรเทียบซ้าย-ขวาทุกระดับ รวมถึงแนว Safe Triangle บริเวณรักแร้สำหรับเจาะระบายลม/น้ำ',
  },
  liver_gallbladder: {
    id: 'liver_gallbladder',
    en: 'Liver & Gallbladder',
    th: 'ตับและถุงน้ำดี',
    primaryZone: 'right_hypochondriac',
    linkedZones: ['right_hypochondriac', 'epigastric'],
    colorHex: 0x9a3412,
    emissiveHex: 0x431407,
    accentHex: 0x10b981,
    summary: 'ตับวางตัวใต้ชายโครงขวาพาดข้ามลิ้นปี่ มีถุงน้ำดี (สีเขียว) ซ่อนอยู่ใต้ขอบล่างของตับกลีบขวาในแนว Mid-Clavicular Line',
    pearl: 'กดลึกใต้ชายโครงขวาขณะผู้ป่วยหายใจเข้าลึกแล้วสะดุดหยุดหายใจ (Murphy’s Sign) บ่งชี้ถุงน้ำดีอักเสบเฉียบพลัน',
  },
  stomach: {
    id: 'stomach',
    en: 'Stomach',
    th: 'กระเพาะอาหาร',
    primaryZone: 'epigastric',
    linkedZones: ['epigastric', 'left_hypochondriac', 'umbilical'],
    colorHex: 0xea580c,
    emissiveHex: 0x431407,
    summary: 'อวัยวะรูปตัว J วางอยู่ใต้กะบังลมด้านซ้าย พาดจากลิ้นปี่ (Pylorus) ไปชายโครงซ้าย (Fundus)',
    pearl: 'แผลในกระเพาะหรือกรดไหลย้อนมักปวดแสบยอดอกใต้ลิ้นปี่ คล้ายอาการเจ็บหน้าอกจากหัวใจขาดเลือด ต้องซักประวัติแยกโรคเสมอ',
  },
  spleen: {
    id: 'spleen',
    en: 'Spleen',
    th: 'ม้าม',
    primaryZone: 'left_hypochondriac',
    linkedZones: ['left_hypochondriac'],
    colorHex: 0x9333ea,
    emissiveHex: 0x3b0764,
    summary: 'อวัยวะน้ำเหลืองขนาดใหญ่ที่สุด วางอยู่ใต้ซี่โครงซ้ายซี่ที่ 9–11 แนวค่อนไปทางด้านหลังของช่องท้องซ้ายบน (LUQ)',
    pearl: 'แรงกระแทกที่ซี่โครงซ้ายล่างเสี่ยงต่อม้ามแตกเลือดออกในช่องท้อง และอาจปวดร้าวขึ้นหัวไหล่ซ้าย (Kehr’s Sign)',
  },
  kidney_right: {
    id: 'kidney_right',
    en: 'Right Kidney',
    th: 'ไตขวา',
    primaryZone: 'cva_right',
    linkedZones: ['cva_right', 'right_lumbar'],
    colorHex: 0xb91c1c,
    emissiveHex: 0x450a0a,
    summary: 'ไตข้างขวาอยู่หลังเยื่อบุช่องท้อง (Retroperitoneal) ระดับ T12–L3 โดยวางต่ำกว่าไตซ้ายเล็กน้อยเพราะถูกตับดันลง',
    pearl: 'เคาะมุมซี่โครง-สันหลังขวา (Right CVA Punch) หากสะดุ้งปวดลึกมากบ่งชี้กรวยไตอักเสบหรือนิ่วอุดตันท่อไตขวา',
  },
  kidney_left: {
    id: 'kidney_left',
    en: 'Left Kidney',
    th: 'ไตซ้าย',
    primaryZone: 'cva_left',
    linkedZones: ['cva_left', 'left_lumbar'],
    colorHex: 0xdc2626,
    emissiveHex: 0x450a0a,
    summary: 'ไตข้างซ้ายอยู่ระดับ T11–L2 (สูงกว่าไตขวาเล็กน้อยตามกายวิภาคจริง) ใต้ม้ามและห่างจากตับ',
    pearl: 'อาการปวดบีบจากนิ่วไตมักเริ่มจากเอวซ้ายหลัง (Left CVA) แล้วร้าวเฉียงลงมาที่หน้าท้องข้างและขาหนีบ',
  },
  cecum_appendix: {
    id: 'cecum_appendix',
    en: 'Cecum & Appendix',
    th: 'ลำไส้ใหญ่ส่วนต้นและไส้ติ่ง',
    primaryZone: 'right_iliac',
    linkedZones: ['right_iliac', 'umbilical'],
    colorHex: 0xd97706,
    emissiveHex: 0x451a03,
    summary: 'ลำไส้ใหญ่ส่วนต้น (Cecum) พร้อมไส้ติ่งวางอยู่บริเวณท้องน้อยขวา (RLQ) ตรงตำแหน่งจุด McBurney',
    pearl: 'ไส้ติ่งอักเสบมักเริ่มปวดหน่วงรอบสะดือก่อนจะย้ายมาเจ็บเฉพาะจุดและกดปล่อยเจ็บ (Rebound Tenderness) ที่ท้องน้อยขวา',
  },
  urinary_bladder: {
    id: 'urinary_bladder',
    en: 'Urinary Bladder',
    th: 'กระเพาะปัสสาวะ',
    primaryZone: 'hypogastric',
    linkedZones: ['hypogastric'],
    colorHex: 0xeab308,
    emissiveHex: 0x422006,
    summary: 'อวัยวะเก็บปัสสาวะวางอยู่แนวกึ่งกลางอุ้งเชิงกรานด้านหลังกระดูกหัวหน่าว (Pubic Symphysis)',
    pearl: 'เมื่อปัสสาวะคั่งเต็มกระเพาะปัสสาวะจะคลำได้เป็นก้อนตึงเหนือหัวหน่าวและเคาะทึบ (Suprapubic Dullness)',
  },
};

export const ORGAN_ORDER = [
  'heart',
  'lung_right',
  'lung_left',
  'liver_gallbladder',
  'stomach',
  'spleen',
  'kidney_right',
  'kidney_left',
  'cecum_appendix',
  'urinary_bladder',
];

export function getOrgansForZone(zoneId) {
  if (!zoneId) return [];
  const matches = [];
  for (const id of ORGAN_ORDER) {
    const item = INTERNAL_ORGANS_DATA[id];
    if (item && item.linkedZones.includes(zoneId)) {
      matches.push(item);
    }
  }
  return matches;
}
