/*
 * Lịch sử chỉnh sửa của một dự án — bấm một bước là quay về đúng lúc đó.
 *
 * Trước 1.3.25 chỗ này chỉ là một dải "điễn biến cập nhật": ba dòng chữ nói đã
 * xảy ra chuyện gì, nhưng không có cách nào quay lại. Lỡ tay một thao tác trên
 * bàn mapping là phải dựng lại bằng tay.
 *
 * Nay mỗi bước mang theo **ảnh chụp phần cấu hình người dùng sửa được**. Bấm
 * vào bước nào thì cấu hình trở về đúng ảnh chụp ấy. Việc quay về **cũng là một
 * bước mới**, nên không có đường nào mất: quay nhầm thì quay tiếp về bước trước
 * đó. Đây là chỗ khác Photoshop một cách cố ý — Photoshop cắt cụt nhánh tương
 * lai khi anh làm tiếp từ giữa lịch sử, còn hồ sơ vật liệu thì mất một nhánh là
 * mất công của cả buổi.
 *
 * Ảnh chụp **không** gồm file nguồn, ảnh nhúng hay kết quả xuất — chỉ gồm quyết
 * định. Quay về một bước không bao giờ làm mất file đã nạp.
 */

/* Những khoá người dùng sửa được. Đúng bằng này, không hơn. */
export const TRACKED = [
  'sheet', 'headerRow',
  'zones', 'mapping', 'mappingPinned', 'groupingConfirmedAt',
  'canvas', 'mappingRules', 'mappingPreset',
  'edits', 'editMeta', 'rowOps', 'mergeOps',
  'slotFields', 'slotRecipes', 'customFields',
];

/* Khoá nào thuộc việc gì — quyết định tên của bước. */
const KINDS = [
  { kind: 'nguon', title: 'Nguồn đọc', keys: ['sheet', 'headerRow'] },
  { kind: 'nhom', title: 'Phân nhóm cột', keys: ['zones', 'mapping', 'mappingPinned', 'groupingConfirmedAt'] },
  { kind: 'ban', title: 'Bàn mapping', keys: ['canvas', 'mappingRules', 'mappingPreset'] },
  { kind: 'o', title: 'Sửa ô trong sheet', keys: ['edits', 'editMeta'] },
  { kind: 'dong', title: 'Dòng và ô gộp', keys: ['rowOps', 'mergeOps'] },
  { kind: 'truong', title: 'Trường của form', keys: ['slotFields', 'slotRecipes', 'customFields'] },
];

export const STEP_CAP = 40;
/* Ảnh chụp bàn mapping nặng nhất (~20–150 KB/bản), nên chặn cả theo dung lượng. */
export const BYTE_CAP = 1_500_000;
/* Hai lần sửa cùng một việc, cách nhau dưới ngần này thì gộp làm một bước. */
export const MERGE_MS = 12_000;

const stable = (value) => JSON.stringify(value ?? null);

export function snapshot(extract = {}) {
  const out = {};
  TRACKED.forEach((key) => {
    if (extract?.[key] !== undefined) out[key] = extract[key];
  });
  return out;
}

export function sameSnapshot(a, b) {
  return TRACKED.every((key) => stable(a?.[key]) === stable(b?.[key]));
}

const countOf = (value) => {
  if (Array.isArray(value)) return value.length;
  if (value && typeof value === 'object') return Object.keys(value).length;
  return null;
};

/*
 * Bước này là việc gì, và đổi bao nhiêu. Nói "17 ô sửa tay" có ích hơn hẳn
 * "edits đã đổi" — người dùng nhận ra việc của mình chứ không nhận ra tên khoá.
 */
export function describe(before, after) {
  const changed = TRACKED.filter((key) => stable(before?.[key]) !== stable(after?.[key]));
  if (!changed.length) return null;
  const group = KINDS.find((item) => item.keys.some((key) => changed.includes(key))) || KINDS[0];

  const parts = [];
  if (changed.includes('zones')) {
    const z = after?.zones || {};
    parts.push(`ranh giới vùng: chung hết cột ${Number(z.commonEnd ?? 0) + 1}, đệ trình từ cột ${Number(z.proposalStart ?? 0) + 1}`);
  }
  if (changed.includes('mapping')) {
    const fields = Object.values(after?.mapping || {}).reduce((sum, zone) => sum + Object.keys(zone || {}).length, 0);
    parts.push(`${fields} trường đã gán cột`);
  }
  if (changed.includes('mappingPinned')) parts.push(`${countOf(after?.mappingPinned) || 0} ô ghim`);
  if (changed.includes('mappingRules')) {
    const r = after?.mappingRules || {};
    parts.push(`${r.added?.length || 0} nối thêm · ${r.removed?.length || 0} cắt · ${r.tuned?.length || 0} sửa quy tắc`);
  }
  if (changed.includes('canvas')) {
    const n = after?.canvas?.nodes?.length;
    const e = after?.canvas?.edges?.length;
    if (n !== undefined) parts.push(`bàn có ${n} bảng, ${e ?? 0} dây`);
  }
  if (changed.includes('mappingPreset')) parts.push(`theo đơn “${after?.mappingPreset || '—'}”`);
  if (changed.includes('edits')) {
    const total = Object.values(after?.edits || {}).reduce((sum, sheet) => sum + Object.keys(sheet || {}).length, 0);
    parts.push(`${total} ô sửa tay`);
  }
  if (changed.includes('rowOps') || changed.includes('mergeOps')) parts.push('dòng hoặc ô gộp đã đổi');
  if (changed.includes('slotFields') || changed.includes('slotRecipes')) parts.push('cách lấy chữ cho ô form đã đổi');
  if (changed.includes('customFields')) parts.push(`${countOf(after?.customFields) || 0} trường tự thêm`);
  if (changed.includes('sheet')) parts.push(`sheet “${after?.sheet || '—'}”`);
  if (changed.includes('headerRow')) parts.push(`dòng tiêu đề ${Number(after?.headerRow ?? 0) + 1}`);

  return { kind: group.kind, title: group.title, detail: parts.join(' · '), keys: changed };
}

/* Cắt bớt cho vừa trần: trước theo số bước, rồi theo dung lượng. */
function trim(steps) {
  let out = steps.slice(0, STEP_CAP);
  while (out.length > 1 && JSON.stringify(out).length > BYTE_CAP) out = out.slice(0, -1);
  return out;
}

/*
 * Thêm một bước. Trả về mảng cũ y nguyên nếu không có gì đổi — gọi hàm này sau
 * mỗi lần ghi cấu hình là an toàn, nó tự biết lúc nào không cần ghi gì.
 *
 * `mốc` (`mark`) là bước do việc lớn sinh ra (nạp file, đồng bộ Tracking); nó
 * không bao giờ bị gộp vào bước trước.
 */
export function pushStep(history = [], before = {}, after = {}, extra = {}) {
  const described = extra.title ? { kind: extra.kind || 'moc', title: extra.title, detail: extra.detail || '', keys: [] } : describe(before, after);
  if (!described) return history;

  const at = extra.at || new Date().toISOString();
  const step = {
    id: `h-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    at,
    kind: described.kind,
    title: described.title,
    detail: described.detail,
    level: extra.level || 'info',
    mark: !!extra.mark,
    snapshot: snapshot(after),
  };

  const last = history[0];
  const mergeable = last
    && !step.mark && !last.mark
    && last.kind === step.kind
    && Date.parse(at) - Date.parse(last.at) < MERGE_MS;
  if (mergeable) {
    return trim([{ ...last, at, detail: step.detail, snapshot: step.snapshot }, ...history.slice(1)]);
  }
  return trim([step, ...history]);
}

/*
 * Bản vá đưa cấu hình về đúng một bước. Khoá nào bước ấy không có thì phải được
 * **xoá**, không phải để nguyên — nếu không thì quay về một bước trước khi ghim
 * cột vẫn còn nguyên ghim, và màn hình nói một đằng dữ liệu một nẻo.
 */
export function restorePatch(step) {
  const patch = {};
  TRACKED.forEach((key) => { patch[key] = step?.snapshot?.[key]; });
  return patch;
}

export function stepTime(step) {
  if (!step?.at) return '';
  return new Date(step.at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
}
