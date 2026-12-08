import { normalize } from './tracking.js';
import { buildAnswer, contractorEvaluation, specValueFor, NA } from './matForm.js';
import { specRowsFor } from './slotForm.js';
import { compareValues } from './valueCheck.js';

/*
 * Đánh giá theo từng dòng của MAT (quyết định user 19/09).
 *
 * Trước đây cột EVALUATION là **một câu** người dùng nhập, lặp xuống mọi dòng
 * có nội dung. MAT mẫu SA-TL04 gửi chủ đầu tư thì mỗi dòng đầu mục có câu
 * riêng: dòng trùng khớp ghi "Tuân thủ spec gốc…", dòng nhà cung cấp đổi ghi
 * "Thay đổi nhà cung cấp…". Nên giờ Ti-MAT so **từng dòng**:
 *
 *   trùng khớp            → tự áp mẫu "Tuân thủ" (so chữ, không đoán)
 *   hai bên trống          → N/A, như form mẫu
 *   khớp một luật sai lệch → đề xuất mẫu của luật, CHỜ người dùng xác nhận
 *   dòng ảnh               → đề xuất "Tuân thủ", chờ xác nhận (máy không so ảnh)
 *   lệch khác              → chưa có mẫu câu, chờ người dùng chọn
 *
 * Câu chữ lấy từ **mẫu câu người dùng sửa được** — Ti-MAT không tự soạn lời.
 * Chưa xác nhận thì vẫn ghi đề xuất nhưng chữ đỏ đậm khi xuất, như form RFA:
 * do dự thì tô cảnh báo, không tự chọn.
 *
 * Mở rộng: thêm một phần tử vào `RULES` (và một mẫu câu mặc định) là có thêm
 * một loại cảnh báo. Hiện có kiểm soát ở đúng hai trường hợp user yêu cầu.
 */

export const DEFAULT_TEMPLATES = [
  {
    id: 'comply',
    label: 'Tuân thủ spec gốc',
    text: 'Tuân thủ spec gốc.\nComply with the original specification\n\n{approved}',
  },
  /*
   * Cú pháp cảnh báo (user 19/09): "Thay đổi [tiêu đề tiếng Việt của dòng] so
   * với Spec." + dòng tiếng Anh (phần sau "/"), rồi kết luận in đậm.
   */
  {
    id: 'supplierChange',
    label: 'Thay đổi nhà cung cấp',
    text: 'Thay đổi {vi} so với Spec.\n{en} change from the Specification.\n\n{approved}',
  },
  {
    id: 'rowChange',
    label: 'Thay đổi theo dòng MAT',
    text: 'Thay đổi {vi} so với Spec.\n{en} change from the Specification.\n\n{approved}',
  },
  {
    id: 'conclusion',
    label: 'Kết luận (in đậm, thay cho {approved})',
    text: 'ĐẠT / APPROVED',
    meta: true,
  },
];

/** Mẫu câu đang dùng: mặc định, đè bằng bản người dùng đã sửa, cộng mẫu người dùng tự thêm. */
export function mergeTemplates(saved = []) {
  const byId = new Map(DEFAULT_TEMPLATES.map((t) => [t.id, { ...t, builtIn: true }]));
  (saved || []).forEach((t) => {
    if (!t?.id) return;
    byId.set(t.id, { ...(byId.get(t.id) || {}), ...t, builtIn: byId.get(t.id)?.builtIn || false });
  });
  return [...byId.values()];
}

export const templateText = (templates, id) => templates.find((t) => t.id === id)?.text || '';

/*
 * Kết luận cuối câu đánh giá (user 19/09): mặc định "ĐẠT / APPROVED", sửa được
 * ở mẫu câu (mục "Kết luận"), và luôn in đậm khi xuất — đoạn sau dòng trống cuối.
 */
export const CONCLUSION_ID = 'conclusion';
export const DEFAULT_CONCLUSION = 'ĐẠT / APPROVED';
export const conclusionOf = (templates) => String(templates?.find((t) => t.id === CONCLUSION_ID)?.text || '').trim() || DEFAULT_CONCLUSION;

/** Tách câu đánh giá thành thân câu và kết luận (đoạn cuối sau dòng trống). */
export function splitConclusion(text) {
  const value = String(text || '');
  const at = value.lastIndexOf('\n\n');
  if (at < 0) return { body: value, conclusion: '' };
  return { body: value.slice(0, at), conclusion: value.slice(at + 2) };
}

/* ------------------------------------------------------------ so khớp */

/* Chuẩn để so: bỏ dấu, bỏ chữ hoa, bỏ dấu câu và khoảng trắng thừa. */
const canon = (text) => normalize(text).replace(/[^a-z0-9]+/g, ' ').trim();

const EQUIV = [
  ['viet nam', 'vietnam'],
  ['trung quoc', 'china'],
  ['han quoc', 'korea'],
  ['nhat ban', 'japan'],
  ['duc', 'germany'],
  ['y', 'italy'],
  ['my', 'usa'],
  ['loai', 'type'],
  ['kich thuoc', 'size'],
  ['chung loai', 'series'],
  ['do day', 'thickness'],
  ['nha san xuat', 'manufacturer'],
  ['nha cung cap', 'supplier'],
  ['xuat xu', 'origin'],
  ['noi xuat xu', 'origin'],
  ['thuong hieu', 'brand'],
  ['thong so ki thuat', 'technical data'],
  ['thong so ky thuat', 'technical data'],
  ['hinh anh tham khao', 'image for reference'],
];

function semanticCanon(text) {
  let out = canon(text);
  EQUIV.forEach(([vi, en]) => {
    out = out.replace(new RegExp(`\\b${canon(vi)}\\b`, 'g'), canon(en));
  });
  return out;
}

/*
 * Bỏ nhãn đầu dòng ("Kích thước/chủng loại: 1220x…" → "1220x…"): hai bên hay
 * ghi cùng giá trị dưới nhãn khác nhau, so cả nhãn thì báo lệch oan.
 */
const valuesOnly = (text) => String(text || '').split(/\r?\n/)
  .map((line) => {
    const m = /^\s*([^:\n]{1,40}?)\s*:\s*(.+)$/.exec(line);
    /* "0.7mm: …" không phải nhãn — nhãn không kết thúc bằng số. */
    return m && !/\d$/.test(m[1]) ? m[2] : line;
  })
  .join('\n');

/*
 * Kích thước viết thưa hay viết khít vẫn là một kích thước: "600 x 600 mm" =
 * "600x600mm". Spec gốc và Tracking hầu như luôn khác nhau đúng chỗ khoảng
 * trắng ấy — tính nó là sai lệch thì bảng nào cũng đỏ, và cái đỏ thật sẽ chìm.
 */
const sizeCanon = (text) => canon(text)
  .replace(/(\d)\s*[x]\s*(\d)/g, '$1x$2')
  .replace(/(\d)\s+(mm|cm|m)\b/g, '$1$2');

/**
 * Hai bên có cùng giá trị không — không phân biệt hoa/thường, có dấu/không dấu,
 * Anh/Việt (bảng EQUIV), và nhãn đầu dòng.
 */
export const sameText = (a, b) => {
  const x = semanticCanon(a);
  if (!x) return false;
  if (x === semanticCanon(b)) return true;
  const y = semanticCanon(valuesOnly(a));
  if (y && y === semanticCanon(valuesOnly(b))) return true;
  /* Song ngữ "Bronze/ Đồng" ↔ "Bronze": một vế của bên này là cả bên kia. */
  const parts = (text) => String(text || '').split('/').map(semanticCanon).filter(Boolean);
  const pa = parts(a);
  const pb = parts(b);
  return (pa.length > 1 && pa.includes(semanticCanon(b))) || (pb.length > 1 && pb.includes(x));
};

/*
 * So theo **nội dung** (1.3.1, user 19/09: "Type: Strip tile mosaic" ↔ "gạch
 * mosaic" là cùng một mã gạch mosaic mà bị báo "Thay đổi thương hiệu").
 *
 * Mỗi bên → tập từ nội dung: bỏ nhãn đầu dòng, bỏ dấu/hoa, dịch từ vật liệu
 * Việt → Anh (bảng VOCAB), bỏ từ khung ("type", "loại", "mã"…). Kết luận cùng
 * nội dung chỉ khi:
 *   - mọi **mã / số** (từ có chữ số: LK 1189T, 1220x2440…) hai bên y hệt nhau;
 *   - tập nhỏ nằm trọn trong tập lớn, và chiếm ≥ 60% tập lớn (thêm một chữ tả
 *     như "strip" vẫn là cùng thứ; thêm nửa đoạn thông số thì không).
 * Trả về câu giải thích, hoặc null. Không đoán: thiếu điều kiện nào là lệch.
 */
const VOCAB = [
  ['gach', 'tile'], ['da', 'stone'], ['da hoa cuong', 'granite'], ['da cam thach', 'marble'], ['kinh', 'glass'],
  ['guong', 'mirror'], ['go', 'wood'], ['van', 'board'], ['son', 'paint'], ['thep', 'steel'], ['nhom', 'aluminium'],
  ['inox', 'stainless steel'], ['vai', 'fabric'], ['da thuoc', 'leather'], ['giay dan tuong', 'wallpaper'],
  ['tham', 'carpet'], ['rem', 'curtain'], ['tran', 'ceiling'], ['san', 'floor'], ['tuong', 'wall'], ['mau', 'color'],
  ['trang', 'white'], ['den', 'black'], ['xam', 'grey'], ['vang', 'yellow'], ['do', 'red'], ['xanh', 'green'],
  ['cuong luc', 'tempered'], ['bong', 'gloss'], ['mo', 'matt'], ['nham', 'rough'], ['aluminum', 'aluminium'], ['gray', 'grey'], ['colour', 'color'],
];
const FILLER = new Set(['type', 'code', 'ma', 'model', 'series', 'the', 'of', 'and', 'va', 'cua', 'la', 'loai', 'kieu', 'dang', 'hieu', 'no', 'so']);
function contentWords(text) {
  let s = ` ${canon(valuesOnly(text))} `;
  /* Cụm dài trước ("do day" = thickness trước "do" = red; "da thuoc" trước "da"). */
  [...EQUIV.map(([vi, en]) => [canon(vi), canon(en)]), ...VOCAB]
    .sort((p, q) => q[0].length - p[0].length)
    .forEach(([vi, en]) => { s = s.split(` ${vi} `).join(` ${en} `); });
  const words = s.trim().split(/\s+/).filter((w) => w && !FILLER.has(w));
  return { words: new Set(words.filter((w) => !/\d/.test(w))), codes: new Set(words.filter((w) => /\d/.test(w))) };
}
export function similarContent(a, b) {
  const x = contentWords(a);
  const y = contentWords(b);
  const sameCodes = x.codes.size === y.codes.size && [...x.codes].every((c) => y.codes.has(c));
  if (!sameCodes) return null;
  const [small, large] = x.words.size <= y.words.size ? [x.words, y.words] : [y.words, x.words];
  if (!small.size && !x.codes.size) return null;
  if (![...small].every((w) => large.has(w))) return null;
  /* Cùng mã (vd. "LAMINATE LK 1189T" ↔ "LK 1189T") thì chữ tả thêm không làm lệch; không có mã thì phải phủ ≥ 60%. */
  if (!x.codes.size && large.size && small.size / large.size < 0.6) return null;
  const shared = [...x.codes, ...small].join(' ');
  return `“${String(a).split('\n')[0].trim()}” ≈ “${String(b).split('\n')[0].trim()}” (chung: ${shared})`;
}

/* "N/A", "-", "—" nghĩa là không ghi gì — không phải một giá trị để so. */
export const blankValue = (text) => /^(n a|na|none|khong co|)$/.test(canon(text));

/*
 * Tiêu đề dòng lấy từ **chính ô ITEM của form** ("Thương hiệu/ Brand"): phần
 * trước "/" đầu tiên là tiếng Việt, phần sau là tiếng Anh (có thể còn "/").
 */
export function rowTitles(row) {
  const parts = String(row?.label || '').replace(/\s+/g, ' ').split('/').map((part) => part.trim()).filter(Boolean);
  const vi = parts[0] || 'nội dung';
  const en = parts.slice(1).join('/ ') || vi;
  /* "Thương hiệu" → "thương hiệu" giữa câu; chữ viết tắt ("CO / CQ") giữ nguyên. */
  const lower = /^\p{Lu}\p{Ll}/u.test(vi) ? vi.charAt(0).toLocaleLowerCase('vi') + vi.slice(1) : vi;
  return { vi: lower, en };
}

export function fillTemplate(text, row, templates = null) {
  const title = rowTitles(row);
  return String(text || '')
    .replace(/\{vi\}/g, title.vi)
    .replace(/\{en\}/g, title.en)
    .replace(/\{approved\}/g, conclusionOf(templates));
}

/** Dòng này có đang báo sai lệch không — tô vàng / chữ đỏ khi xuất. */
export const isDeviation = (result) => !!result && result.template !== 'comply'
  && (result.kind === 'deviation' || RULES.some((r) => r.id === result.kind))
  && ['confirmed', 'pending', 'stale'].includes(result.state);

const DEFERRAL = /propose(d)? by contractor|\bby (art |interior )?(contractor|consultant|designer|owner|id|architect)\b|to be proposed|nha thau de xuat|de xuat boi nha thau|theo de xuat|to be confirmed|\btbc\b/;

/*
 * Ô ghi chung chung, không phải tên một công ty: "Nhà cung cấp trong nước",
 * "Nhập khẩu", "TTT" (nhà thầu tự gia công), "Tương đương". Đo trên 8412:
 * coi những ô này là tên thì 29 mã bị báo đổi nhà cung cấp, trong khi cột NOTE
 * của chính Tracking chỉ ghi đổi nhà cung cấp cho 1 mã (SA-LM01).
 */
const GENERIC = /^(nha cung cap |ncc |supplier )?(trong nuoc|nhap khau|noi dia|local|import(ed)?)$|^(ttt|ttt corporation|nha thau|contractor|by contractor|tbc|tuong duong|equivalent|n a|na|khong co)$/;
const isGeneric = (name) => GENERIC.test(canon(name));

/*
 * Tên nhà cung cấp của một bên, bỏ phần liên hệ.
 *
 * Tracking 8412 ghi cột Manufacturer thành một khối "Formica / Ms. Trang /
 * 0934931637"; 8400 ghi "Firm/ Thương hiệu: Jotun Việt Nam OR EQUIVALENT
 * Contact/…". Thứ để so là **tên công ty**, không phải người liên hệ hay số
 * điện thoại — đổi người liên hệ không phải đổi nhà cung cấp.
 */
export function supplierName(side) {
  const fromFirm = side?.supplierFields?.brand || side?.supplierFields?.firm || '';
  const raw = fromFirm || String(side?.manufacturer || '');
  const lines = raw.split(/\r?\n/).map((line) => line.trim()).filter((line) => {
    const n = normalize(line);
    if (!n) return false;
    if (/@|\d[\d .\-]{6,}/.test(line)) return false;
    if (/^(ms|mr|mrs|miss|anh|chi|a|c|co|ong|ba)\b\.?/.test(n) && n.split(' ').length <= 4) return false;
    if (/^(tel|sdt|dt|phone|mobile|contact|lien he|email|hotline)\b/.test(n)) return false;
    return true;
  });
  return lines.join(' ')
    .replace(/\s+(or|hoac)\s+(equivalent|tuong duong)\b.*$/i, '')
    .replace(/\s*\(?hoặc tương đương\)?/i, '')
    .trim();
}

/*
 * Cùng một tên, khác chính tả: "Lepplus" ↔ "LEPLUS", "Eurotile" ↔ "EUROTILES".
 * So chuỗi đã bỏ dấu, bỏ khoảng trắng; lệch ≤ 15% số ký tự (tối thiểu 1) là cùng tên.
 */
function closeSpelling(a, b) {
  const x = canon(a).replace(/ /g, '');
  const y = canon(b).replace(/ /g, '');
  if (!x || !y) return false;
  if (x.includes(y) || y.includes(x)) return Math.min(x.length, y.length) >= 4;
  const limit = Math.max(1, Math.floor(Math.max(x.length, y.length) * 0.15));
  if (Math.abs(x.length - y.length) > limit) return false;
  let prev = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i += 1) {
    const cur = [i];
    for (let j = 1; j <= y.length; j += 1) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[y.length] <= limit;
}

const nameTokens = (text) => new Set(canon(text).split(' ').filter((w) => w.length > 1
  && !['co', 'ltd', 'jsc', 'cong', 'ty', 'tnhh', 'cp', 'company', 'corp', 'corporation', 'viet', 'nam', 'vn'].includes(w)));

/** Nhà cung cấp hai bên có khác nhau không. Thiếu một bên, hay HĐ để nhà thầu đề xuất → không kết luận. */
export function supplierChange(record) {
  const contract = supplierName(record?.contract);
  const proposal = supplierName(record?.proposal);
  const base = { contract, proposal, changed: false, same: false };
  if (!contract || !proposal) return base;
  if (DEFERRAL.test(normalize(contract)) || isGeneric(contract) || isGeneric(proposal)) return base;
  const a = nameTokens(contract);
  const b = nameTokens(proposal);
  if (!a.size || !b.size) {
    const same = canon(contract) === canon(proposal);
    return { ...base, changed: !same, same };
  }
  const shared = [...a].filter((w) => b.has(w)).length;
  const same = shared / Math.min(a.size, b.size) >= 0.5 || closeSpelling(contract, proposal);
  return { ...base, changed: !same, same };
}

/*
 * Luật sai lệch. Mỗi luật: dòng MAT nó áp vào, mẫu câu đề xuất, và điều kiện
 * trên cả vật liệu. Luật chỉ chạy khi dòng ấy **không trùng khớp** — dòng
 * trùng thì vẫn là Tuân thủ dù vật liệu có đổi gì ở dòng khác.
 */
export const RULES = [
  {
    id: 'supplierChange',
    label: 'Thay đổi nhà cung cấp',
    template: 'supplierChange',
    rows: ['supplier', 'manufacturer'],
    detect: (record) => supplierChange(record),
    explain: (hit) => `Đề bài: “${hit.contract}” → đệ trình: “${hit.proposal}”`,
  },
];

/* ------------------------------------------------------------ một dòng */

/**
 * Nội dung hai bên của một dòng form — **cùng thứ tự nguồn với bộ xuất**:
 * dựng sẵn < bàn mapping < người duyệt sửa tay.
 */
export function rowCells(row, record, { specText = '', specFields = {}, specRow = null, formEdits = {}, graphValues = {} } = {}) {
  const override = formEdits?.[record.key]?.[row.key] || {};
  const wired = graphValues?.[record.key]?.[row.key] || {};
  const requirement = requirementOf(row, record, { specText, specFields, specRow, override, wired });
  const { tracking, combined } = buildAnswer(row, record, specText, specFields, specRow);
  return {
    requirement: requirement.text,
    answer: override.answer ?? wired.answer ?? combined,
    tracking: override.answer ?? wired.answer ?? tracking,
    requirementImages: row.contractImages?.(record) || [],
    answerImages: row.proposalImages?.(record) || [],
    contractRef: override.contractRef ?? wired.contractRef ?? row.contractRef?.(record) ?? '',
    evaluation: override.evaluation ?? wired.evaluation,
    /* Đề bài này đến từ đâu, và Spec gốc có đang ghi khác Tracking không. */
    requirementFrom: requirement.from,
    specRequirement: requirement.spec,
    trackingRequirement: requirement.tracking,
    specOverride: requirement.specOverride,
  };
}

/**
 * Hàng bảng Spec gốc dùng cho một mã.
 *
 * **Một mã, một hàng.** Spec có nhiều hàng cùng mang mã ấy (bản REV cũ còn
 * nằm lại, hay ô Tracking gom nhiều mã nằm rải ở các hàng spec khác nhau) thì
 * Ti-MAT không tự chọn hàng nào — đề bài giữ nguyên theo Tracking và màn hình
 * nói rõ lý do. Tự chọn một hàng là đoán, mà đoán ở ô đề bài thì cả hồ sơ đi
 * theo cái đoán ấy.
 */
export function specRowFor(record, specRows = {}) {
  const rows = specRowsFor(record, specRows);
  return rows.length === 1 ? rows[0] : null;
}

/**
 * Ô **đề bài** của một dòng — Spec gốc là đề bài, Tracking chỉ là bản chép lại
 * (1.3.13, user 26/09).
 *
 * Thứ tự nguồn: người duyệt sửa tay < bàn mapping < **Spec gốc** < cột hợp
 * đồng của Tracking. Spec gốc đứng trên Tracking vì nó là đề bài chủ đầu tư
 * phát ra; Tracking là bảng do nhà thầu chép lại, chép sai thì hồ sơ đi sai
 * theo. Nhưng nó đứng **dưới** bàn mapping và bản sửa tay: hai thứ ấy là quyết
 * định người dùng đã nói rõ, máy không được đè.
 *
 * `specOverride` bật khi Spec gốc thật sự nói khác cột hợp đồng — đó là chỗ
 * bản xuất tô cam để người duyệt biết mình vừa đọc theo spec chứ không theo
 * Tracking. So bằng `sameText` nên khác hoa/thường, dấu, Anh–Việt không tính.
 */
const sameValue = (a, b) => sameText(a, b) || (!!sizeCanon(a) && sizeCanon(a) === sizeCanon(b));

export function requirementOf(row, record, { specText = '', specFields = {}, specRow = null, override = {}, wired = {} } = {}) {
  const tracking = (row.contract(record, specText) || '').trim();
  const { text: spec, from: specFrom } = specValueFor(row, { specText, specFields, specRow });
  /* Bản máy dựng, chưa tính sửa tay — màn hình cần nó để hiện "bản gốc" và hoàn tác. */
  const auto = wired.requirement ?? (spec || tracking);
  const from = override.requirement !== undefined ? 'edit'
    : wired.requirement !== undefined ? 'graph'
      : spec ? `spec:${specFrom}`
        : tracking ? 'tracking' : '';
  return {
    text: override.requirement ?? auto,
    auto,
    spec,
    tracking,
    from,
    specOverride: from.startsWith('spec') && !!tracking && !sameValue(spec, tracking),
  };
}

/** Khoá nội dung của dòng: xác nhận chỉ còn hiệu lực khi hai bên y như lúc xác nhận. */
export function rowBasis(cells) {
  const text = `${canon(cells.requirement)}|${canon(cells.tracking)}|${cells.requirementImages.length}|${cells.answerImages.length}`;
  let h = 5381;
  for (let i = 0; i < text.length; i += 1) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

export const KIND_LABEL = {
  comply: 'Trùng khớp → Tuân thủ',
  na: 'Hai bên trống → N/A',
  image: 'Hình ảnh — cần nhìn',
  deviation: 'Lệch — chưa có mẫu câu',
  inRange: 'Số liệu đạt đề bài → đề xuất Tuân thủ',
  missing: 'Đề bài có, chưa đệ trình',
  extra: 'Đệ trình ngoài đề bài',
  ...Object.fromEntries(RULES.map((r) => [r.id, r.label])),
};

/**
 * Phân loại một dòng, chưa xét xác nhận.
 * @returns {{ kind, proposed: string|null, auto: boolean, why: string }}
 */
export function classifyRow(row, cells, record) {
  const req = blankValue(cells.requirement) ? '' : String(cells.requirement || '').trim();
  const ans = blankValue(cells.tracking) ? '' : String(cells.tracking || '').trim();
  const reqImg = cells.requirementImages.length;
  const ansImg = cells.answerImages.length;

  if (!req && !ans && !reqImg && !ansImg) return { kind: 'na', proposed: null, auto: true, why: 'Hai bên đều trống.' };
  if (row.key === 'image' && (reqImg || ansImg || req || ans)) {
    if (reqImg && ansImg) return { kind: 'image', proposed: 'comply', auto: false, why: `Đề bài ${reqImg} ảnh, đệ trình ${ansImg} ảnh — so ảnh phải do người nhìn.` };
    if (!ansImg && !ans) return { kind: 'missing', proposed: null, auto: false, why: 'Đề bài có ảnh, đệ trình chưa có.' };
    if (!reqImg && !req) return { kind: 'extra', proposed: null, auto: false, why: 'Chỉ đệ trình có ảnh.' };
  }
  if (req && ans && sameText(req, ans)) return { kind: 'comply', proposed: 'comply', auto: true, why: 'Hai bên ghi trùng khớp.' };
  /* 1.3.1: khác chữ nhưng cùng nội dung ("Type: Strip tile mosaic" ↔ "gạch mosaic") → Tuân thủ, nói rõ lý do. */
  const alike = req && ans ? similarContent(req, ans) : null;
  if (alike) return { kind: 'comply', proposed: 'comply', auto: true, why: `Cùng nội dung: ${alike}.` };

  for (const rule of RULES) {
    if (!rule.rows.includes(row.key)) continue;
    const hit = rule.detect(record);
    if (hit?.changed) return { kind: rule.id, proposed: rule.template, auto: false, why: rule.explain(hit) };
    /* Cùng một nhà cung cấp, chỉ khác phần liên hệ ("Formica" ↔ "Formica / Ms. Trang / 09…"): trùng khớp theo trường. */
    if (hit?.same && (req || ans)) return { kind: 'comply', proposed: 'comply', auto: true, why: `Cùng nhà cung cấp: “${hit.proposal}”.` };
  }
  if (req && !ans) return { kind: 'missing', proposed: null, auto: false, why: 'Đề bài có yêu cầu, đệ trình trống.' };
  if (!req && ans) return { kind: 'extra', proposed: null, auto: false, why: 'Đề bài không ghi, đệ trình có nội dung.' };
  /*
   * 2.0.04 (8423 GR-GL "Độ dày: 5-12mm" ↔ "10mm"): đệ trình nằm trong khoảng /
   * cận đề bài → ĐỀ XUẤT Tuân thủ, chờ người dùng xác nhận (không tự áp — số
   * đúng khoảng chưa chắc đúng vật liệu). Ngoài khoảng → cảnh báo, nói rõ số.
   */
  const so = compareValues(req, ans);
  if (so?.ok) return { kind: 'inRange', proposed: 'comply', auto: false, why: so.note };
  if (so) return { kind: 'deviation', proposed: 'rowChange', auto: false, why: `${so.label}: ${so.note}` };
  return { kind: 'deviation', proposed: 'rowChange', auto: false, why: 'Hai bên ghi khác nhau, cần xác nhận cảnh báo theo dòng MAT.' };
}

/**
 * Câu đánh giá của một dòng, sau khi xét xác nhận của người dùng.
 *
 * state: `auto` (trùng khớp / N/A) · `confirmed` · `pending` (có đề xuất, chưa
 * xác nhận) · `open` (chưa có mẫu câu) · `stale` (đã xác nhận nhưng Tracking đổi).
 * `warn` = ghi chữ đỏ đậm khi xuất.
 */
export function resolveRow(row, cells, record, { templates, decision = null, fallback = '' } = {}) {
  const c = classifyRow(row, cells, record);
  const basis = rowBasis(cells);
  if (c.kind === 'na') return { ...c, basis, state: 'auto', text: NA, warn: false };
  /*
   * 1.2.9 (user 19/09, SA-LM02a "LK 1189T" ↔ "MS 996FR" ra "Tuân thủ"): hai
   * bên **khác giá trị** thì không được kết luận Tuân thủ. Xác nhận "Tuân thủ"
   * cũ (bảng lô trước 1.2.7 mặc định chọn Tuân thủ cho dòng lệch) bị bỏ qua —
   * dòng quay về cảnh báo "Thay đổi …"; muốn câu khác thì chọn mẫu khác / tự viết.
   */
  const differs = c.kind === 'deviation' || c.kind === 'missing' || c.kind === 'extra' || RULES.some((r) => r.id === c.kind);
  /*
   * 1.3.1: xác nhận **không có câu tự viết** chỉ là đồng ý với đề xuất của máy
   * lúc ấy. So sánh nay nói khác thì theo so sánh mới: dòng thiếu đệ trình
   * không được "Tuân thủ"; dòng giờ nhận ra cùng nội dung ("Strip tile mosaic"
   * ↔ "gạch mosaic") không còn giữ "Thay đổi …". Câu người dùng tự viết thì giữ.
   */
  /*
   * 1.3.2: xác nhận bấm từ bản này trở đi (`v: 2`) là quyết định của người
   * dùng trên đúng kết quả so sánh hiện tại → luôn giữ. Trước đây bấm "Xác
   * nhận 16 mã" (Tuân thủ cho dòng đệ trình chưa có ảnh) báo đã xác nhận mà
   * nhóm vẫn nằm nguyên, vì luật 1.3.1 bỏ qua mọi Tuân thủ trên dòng thiếu.
   */
  const complyOnDeviation = !decision?.v && !decision?.text && (
    (differs && decision?.template === 'comply')
    || (c.kind === 'comply' && ['rowChange', ...RULES.map((r) => r.template)].includes(decision?.template))
  );
  if (decision && decision.basis === basis && !complyOnDeviation) {
    const text = decision.text ?? templateText(templates, decision.template);
    if (text) return { ...c, basis, state: 'confirmed', template: decision.template, text: fillTemplate(text, row, templates), warn: false };
  }
  const stale = !!decision && decision.basis !== basis;
  if (c.kind === 'comply') return { ...c, basis, state: 'auto', template: 'comply', text: fillTemplate(templateText(templates, 'comply'), row, templates) || NA, warn: false };
  if (c.proposed) {
    return { ...c, basis, state: stale ? 'stale' : 'pending', template: c.proposed, text: fillTemplate(templateText(templates, c.proposed) || NA, row, templates), warn: true };
  }
  return { ...c, basis, state: stale ? 'stale' : 'open', template: null, text: String(fallback || '').trim() || NA, warn: true };
}

/**
 * Đánh giá mọi dòng của mọi vật liệu — màn hình và bộ xuất dùng chung.
 * @returns {Array<{ record, row, cells, result }>}
 */
export function evaluateAll(records, rows, ctx) {
  const out = [];
  records.forEach((record) => {
    const specText = ctx.specTexts?.[record.key]?.text || '';
    const specFields = ctx.specFields?.[record.key] || {};
    /* Hàng bảng spec gốc của mã này — nguồn đề bài đứng trên cột hợp đồng Tracking. */
    const specRow = specRowFor(record, ctx.specRows);
    rows.forEach((row) => {
      const cells = rowCells(row, record, { specText, specFields, specRow, formEdits: ctx.formEdits, graphValues: ctx.graphValues });
      const result = resolveRow(row, cells, record, {
        templates: ctx.templates,
        decision: ctx.decisions?.[record.key]?.[row.key] || null,
        fallback: contractorEvaluation(record, ctx.evaluations?.[record.key]),
      });
      out.push({ record, row, cells, result });
    });
  });
  return out;
}

/** Gom theo loại × dòng MAT cho bảng xác nhận theo lô. */
export function groupForReview(items) {
  const groups = new Map();
  items.forEach((item) => {
    const { result, row } = item;
    if (result.state === 'auto') return;
    const key = `${result.kind}|${row.key}`;
    if (!groups.has(key)) groups.set(key, { key, kind: result.kind, row, items: [] });
    groups.get(key).items.push(item);
  });
  const order = [...RULES.map((r) => r.id), 'image', 'inRange', 'deviation', 'missing', 'extra'];
  return [...groups.values()].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || a.row.label.localeCompare(b.row.label));
}

/** Thống kê cho thông báo xuất và thanh tóm tắt. */
export function evaluationStats(items) {
  const s = { rows: items.length, comply: 0, na: 0, confirmed: 0, pending: 0, open: 0, stale: 0, byKind: {} };
  items.forEach(({ result }) => {
    if (result.kind === 'comply' && result.state === 'auto') s.comply += 1;
    else if (result.kind === 'na') s.na += 1;
    else s[result.state] = (s[result.state] || 0) + 1;
    s.byKind[result.kind] = (s.byKind[result.kind] || 0) + 1;
  });
  return s;
}
