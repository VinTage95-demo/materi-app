import {
  materialCodes, splitCodeCell, isLabelList, pairFields, inlineFields, supplierFields, splitBilingual,
} from './fieldParse.js';

/*
 * Zone colours.
 *
 * The Tracking sheet paints its own layout: orange for the shared identity
 * block, red for the owner's brief, green for the contractor's submission,
 * blue for the review block. That is the sheet telling us where its zones are,
 * and it beats any guess made from header wording.
 *
 * Colours are classified by hue rather than matched exactly, because the same
 * zone is painted a slightly different orange from one workbook to the next —
 * and a theme colour resolves to whatever that workbook's theme happens to say.
 */
const ZONE_HUES = [
  { key: 'common', test: (r, g, b) => r > 150 && g >= r * 0.4 && g < r * 0.9 && b < r * 0.6 },
  { key: 'contract', test: (r, g, b) => r > 120 && g < r * 0.35 && b < r * 0.35 },
  { key: 'agreement', test: (r, g, b) => r > 150 && g > 120 && b < Math.min(r, g) * 0.55 },
  { key: 'proposal', test: (r, g, b) => g > 100 && r < g * 0.85 && b < g * 0.85 },
  { key: 'review', test: (r, g, b) => b > 120 && r < b * 0.8 && g >= b * 0.4 },
];

export function zoneOfColour(rgb) {
  const hex = String(rgb || '').replace('#', '').slice(-6);
  if (!/^[0-9A-Fa-f]{6}$/.test(hex)) return null;
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  // Greys and near-whites carry no zone meaning.
  if (Math.max(r, g, b) - Math.min(r, g, b) < 40) return null;
  return ZONE_HUES.find((hue) => hue.test(r, g, b))?.key || null;
}

/**
 * Zone boundaries read off the header's own colours.
 *
 * Boundaries, not a per-column map: the sheet lays its zones out left to right,
 * so the first green column opens the submission block and the first blue one
 * opens the review block. A blank spacer column painted like the identity block
 * sits between the brief and the submission in the real sheet; taking only the
 * *leading* run of identity colour keeps that spacer out of it.
 *
 * Returns null when the header is not colour-coded, so the wording heuristics
 * stay in charge of older sheets.
 */
export function zonesFromColours(headerColours, columns) {
  if (!headerColours?.length) return null;
  const zoneAt = columns.map((column) => zoneOfColour(headerColours[column.index]));
  if (!zoneAt.some((zone) => zone === 'proposal') || !zoneAt.some((zone) => zone === 'contract')) return null;

  /*
   * Khoi nhan dang keo dai toi ngay truoc vung mau dau tien.
   *
   * Sheet that de No./ITEMS/Location/CODE **khong to mau** roi moi bat dau to
   * do o DETAILS: do van la khoi chung, chi la khong ai to no. Chi nhan dung
   * nhung cot to mau chung se cat commonEnd ve 0 va nem ba cot nhan dang sang
   * phan de bai — do chinh la cach 8412 bi doc sai.
   */
  let commonEnd = -1;
  while (commonEnd + 1 < zoneAt.length
    && (zoneAt[commonEnd + 1] === 'common' || zoneAt[commonEnd + 1] === null)) commonEnd += 1;
  if (commonEnd < 0) commonEnd = 0;

  const proposalStart = zoneAt.findIndex((zone) => zone === 'proposal');
  const firstAgreement = zoneAt.findIndex((zone, index) => zone === 'agreement' && index > commonEnd && index < proposalStart);
  const firstReview = zoneAt.findIndex((zone, index) => zone === 'review' && index > proposalStart);
  const reviewStart = firstReview >= 0 ? firstReview : columns.length;

  if (proposalStart <= commonEnd) return null;
  return {
    commonEnd,
    ...(firstAgreement >= 0 ? { agreementStart: firstAgreement } : {}),
    proposalStart,
    reviewStart,
  };
}

/*
 * Tracking sheet model.
 *
 * A Tracking sheet is not a flat table. It is four zones side by side, and the
 * sheet paints each of them a colour of its own:
 *
 *   COMMON    identity of the material, shared by both sides
 *             (No., ITEMS, Location, CODE)
 *   CONTRACT  "đề bài" — the original spec the owner asked for
 *             (DETAILS, Manufacturer, IMAGE REFERENCE)
 *   PROPOSAL  "đệ trình" — what the contractor actually submitted, to be
 *             compared against the contract side
 *             (Details, Manufacturer, Image)
 *   REVIEW    "đánh giá" — how the submission is being handled: shared values
 *             that the reviewer keeps editing as work proceeds
 *             (Leadtime, CO&CQ, REMARKS, NOTE/ĐÁNH GIÁ)
 *
 * The two sides share comparable dimensions (details / manufacturer / image),
 * which is what makes a row answerable: for each material we can put the
 * requirement next to the submission and judge whether it matches.
 *
 * Zones are read from the header's fill colours where the sheet has them, and
 * fall back to the banner row above the header — real sheets label the proposal
 * block with something like "Danh mục vật tư nhà thầu đệ trình". Every boundary
 * stays user-adjustable, because no heuristic should be the final word on
 * someone else's workbook.
 */

export const ZONES = [
  { key: 'common', label: 'Chung', hint: 'Nhận dạng vật liệu, dùng cho cả hai bên', required: true },
  { key: 'contract', label: 'Đề bài', hint: 'Spec gốc, yêu cầu của chủ đầu tư', required: true },
  { key: 'agreement', label: 'Hợp đồng', hint: 'BOQ, hợp đồng hoặc căn cứ pháp lý để đối chiếu', optional: true },
  { key: 'proposal', label: 'Đệ trình', hint: 'Mẫu nhà thầu trình để so sánh', required: true },
  { key: 'review', label: 'Khác', hint: 'Leadtime, CO&CQ, ghi chú và đánh giá — khối cột cuối của Tracking' },
];

/* Fields of each zone. `compare` links a contract field to its proposal twin. */
export const zoneFields = {
  common: [
    { key: 'code', label: 'Mã vật liệu', match: ['code', 'ma vat lieu', 'ma hieu'], keyField: true },
    { key: 'item', label: 'Tên vật liệu', match: ['items', 'item', 'ten vat lieu', 'material', 'mo ta chung', 'mo ta', 'ten goi'] },
    { key: 'location', label: 'Vị trí', match: ['location', 'vi tri', 'khu vuc'] },
    { key: 'no', label: 'STT', match: ['no.', 'no', 'stt', 'tt'] },
  ],
  /*
   * `detailsValues` không có chữ nào để khớp tiêu đề: Tracking 8400 ghi nhãn
   * (Description / Finished / Size…) ở cột Details và giá trị ở cột ngay bên
   * phải — thường không tiêu đề. Nó chỉ được nhận từ nội dung, trong
   * `guessZoneMapping`, khi cột Details đúng là một cột toàn nhãn.
   */
  contract: [
    /*
     * "THÔNG TIN THEO HỢP ĐỒNG", "THÔNG TIN THEO SPEC GỐC" (1.3.29): tên cột của
     * motip chuẩn. Dùng cụm **dài** chứ không phải "de trinh"/"hop dong" trần,
     * để cột "NCC ĐỆ TRÌNH" bên cạnh không bị bắt nhầm làm cột khối chữ.
     */
    { key: 'details', label: 'Yêu cầu kỹ thuật', match: ['details', 'detail', 'yeu cau', 'spec', 'thong tin theo', 'thong tin hop dong', 'thong tin ky thuat'], compare: 'details', required: true },
    { key: 'detailsValues', label: 'Giá trị cạnh cột nhãn', match: [] },
    { key: 'manufacturer', label: 'Nhà sản xuất', match: ['manufacturer', 'nha san xuat', 'hang', 'supplier', 'nha cung cap', 'ncc'], compare: 'manufacturer', required: true },
    { key: 'imageRef', label: 'Ảnh tham chiếu', match: ['image reference', 'image', 'hinh anh'], compare: 'image' },
  ],
  agreement: [
    { key: 'details', label: 'Nội dung hợp đồng', match: ['details', 'detail', 'hop dong', 'hd', 'boq', 'contract', 'thong tin theo'], compare: 'details' },
    { key: 'detailsValues', label: 'Giá trị cạnh cột nhãn', match: [] },
    { key: 'manufacturer', label: 'Nhà sản xuất / NCC HĐ', match: ['manufacturer', 'nha san xuat', 'hang', 'supplier', 'nha cung cap'], compare: 'manufacturer' },
    { key: 'imageRef', label: 'Ảnh / hồ sơ HĐ', match: ['image reference', 'image', 'hinh anh'], compare: 'image' },
  ],
  proposal: [
    /* "THÔNG TIN ĐỆ TRÌNH" — cả khối nhà thầu trình (1.3.29). */
    { key: 'details', label: 'Chi tiết đệ trình', match: ['details', 'detail', 'chi tiet', 'thong tin de trinh', 'thong tin nha thau', 'contractor proposal', 'noi dung de trinh'], compare: 'details', required: true },
    { key: 'detailsValues', label: 'Giá trị cạnh cột nhãn', match: [] },
    { key: 'manufacturer', label: 'Nhà cung cấp', match: ['manufacturer', 'nha cung cap', 'ncc', 'supplier'], compare: 'manufacturer', required: true },
    { key: 'image', label: 'Ảnh mẫu trình', match: ['image', 'hinh anh', 'anh'], compare: 'image' },
  ],
  /*
   * The review block. These are not part of the submission itself — they are
   * how the submission is being handled, and the reviewer keeps editing them
   * while the dossier is in progress. REMARKS is the running note; NOTE/ĐÁNH
   * GIÁ is the sentence that goes to the owner, which Ti-MAT never writes for
   * itself.
   */
  review: [
    { key: 'leadtime', label: 'Leadtime', match: ['leadtime', 'lead time', 'thoi gian'] },
    { key: 'coCq', label: 'CO & CQ', match: ['co&cq', 'co & cq', 'cocq', 'chung chi'] },
    { key: 'remarks', label: 'Ghi chú', match: ['remarks', 'ghi chu', 'comment', 'chu thich'] },
    /*
     * 1.3.19: "NOTE" một mình mới là câu đánh giá của nhà thầu. Tracking 8091 có
     * cột "NOTE TIẾN ĐỘ TRÌNH MẪU" — một cột theo dõi tiến độ — và nó khớp chữ
     * "note", nên câu "- ĐÃ TRÌNH FULL MẪU SAO (SAM), MAT" chui thẳng vào cột
     * ĐÁNH GIÁ của form gửi chủ đầu tư.
     */
    { key: 'evaluation', label: 'Note / Đánh giá', match: ['note', 'danh gia', 'evaluation', 'nhan xet'], exclude: ['tien do', 'trinh mau', 'status', 'tinh trang', 'ngay', 'date'] },
    /* Người dùng tự điền trong Tracking (quyết định 12/09); Ti-MAT chỉ chép sang form. */
    { key: 'boq', label: 'Theo HĐ & BOQ', match: ['theo hd', 'boq'] },
    { key: 'origin', label: 'Xuất xứ', match: ['origin', 'xuat xu'] },
  ],
};

/* Dimensions on which the two sides are directly comparable. */
export const comparePairs = [
  { key: 'details', label: 'Yêu cầu kỹ thuật' },
  { key: 'manufacturer', label: 'Nhà sản xuất / cung cấp' },
  { key: 'image', label: 'Hình ảnh' },
];

export function normalize(value) {
  return String(value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/đ/g, 'd')
    .replace(/\s+/g, ' ')
    .trim();
}

const COMMON_HEADER_HINTS = ['no.', 'no', 'stt', 'tt', 'items', 'item', 'location', 'vi tri', 'code', 'ma vat lieu'];
const PROPOSAL_BANNER_HINTS = ['de trinh', 'nha thau', 'contractor', 'proposal', 'submit'];

/**
 * Find the banner row above the header — the row that labels the zones.
 * It holds very few cells, each with long descriptive text.
 */
export function findBannerRow(rows, headerRow) {
  for (let index = headerRow - 1; index >= Math.max(0, headerRow - 4); index -= 1) {
    const filled = (rows[index] || []).filter((cell) => cell && cell.trim());
    if (filled.length >= 1 && filled.length <= 3 && filled.some((cell) => cell.length > 15)) return index;
  }
  return -1;
}

/**
 * Guess where the proposal zone starts.
 *
 * Preference order: a banner cell that names the contractor submission, then a
 * blank separator column, then the midpoint of the non-common columns.
 */
function guessProposalStart(rows, headerRow, columns, commonEnd) {
  const bannerRow = findBannerRow(rows, headerRow);
  if (bannerRow >= 0) {
    const banner = rows[bannerRow] || [];
    for (let index = commonEnd + 1; index < columns.length; index += 1) {
      const text = normalize(banner[index]);
      if (text && PROPOSAL_BANNER_HINTS.some((hint) => text.includes(hint))) return index;
    }
  }

  // A fully blank column between the two blocks is the usual visual divider.
  const blank = columns.findIndex((column, index) => index > commonEnd + 1
    && column.blank
    && rows.slice(headerRow + 1).every((row) => !(row[index] || '').trim()));
  if (blank > 0) return blank + 1;

  return Math.min(columns.length, commonEnd + 1 + Math.ceil((columns.length - commonEnd - 1) / 2));
}

/** Guess the last column of the common/identity block from header wording. */
function guessCommonEnd(columns) {
  let last = -1;
  columns.forEach((column, index) => {
    const label = normalize(column.label);
    if (!label) return;
    if (COMMON_HEADER_HINTS.some((hint) => label === hint || label.startsWith(`${hint} `))) last = index;
  });
  return last >= 0 ? last : Math.min(3, columns.length - 1);
}

/**
 * Propose zone boundaries for a sheet. Both are column indices:
 * common is [0..commonEnd], contract is (commonEnd..proposalStart-1),
 * proposal is [proposalStart..end].
 */
export function guessZones(rows, headerRow, columns, headerColours = null, banners = null) {
  // Chữ của người lập bảng trước, rồi màu, rồi mới đoán theo tên cột.
  const named = zonesFromBanners(banners, columns);
  if (named) return named;
  const painted = zonesFromColours(headerColours, columns);
  if (painted) return painted;

  const commonEnd = guessCommonEnd(columns);
  const proposalStart = guessProposalStart(rows, headerRow, columns, commonEnd);
  return { commonEnd, proposalStart, reviewStart: guessReviewStart(columns, proposalStart) };
}

/*
 * Vùng đọc từ băng-rôn phía trên tiêu đề (quyết định 12/09).
 *
 * Tracking 8400 tô A–K màu xanh lam và tím, L–Y màu xanh lá: theo màu thì
 * không có vùng đề bài nào, còn khối đánh giá lại thành "đệ trình". Nhưng
 * chính người lập bảng đã viết tên vùng: "ORIGINAL SPECIFICATION" trùm A–F,
 * "TTT SUBMIT" trùm H–K. Chữ ấy thắng màu.
 *
 * Băng-rôn đề bài trùm cả mấy cột nhận dạng (No., Code, Location) nên không
 * dùng mép trái của nó: khối chung là **dãy cột nhận dạng đầu bảng**, đọc theo
 * tên cột. Khối đệ trình là băng-rôn đệ trình; khối "Khác" bắt đầu ngay sau nó
 * — trừ khi tên cột cho thấy khối "Khác" bắt đầu sớm hơn (băng-rôn kéo dài quá).
 */
const PROPOSAL_BANNER = /submit|de trinh|proposal|nha thau|contractor/;
const AGREEMENT_BANNER = /boq|hop dong|muc hop dong|contract ref|contract reference|theo hd/;
const CONTRACT_BANNER = /original|specification|de bai|yeu cau|chu dau tu|owner/;

export function bannerZone(text) {
  const n = normalize(text);
  if (PROPOSAL_BANNER.test(n)) return 'proposal';
  if (AGREEMENT_BANNER.test(n)) return 'agreement';
  if (CONTRACT_BANNER.test(n)) return 'contract';
  return null;
}

const IDENTITY_HINTS = [...COMMON_HEADER_HINTS, 'ma', 'ma hieu', 'ten vat lieu'];
const isIdentityHeader = (label) => normalize(label).split(/[/\n]/).map((part) => part.trim())
  .some((part) => part && IDENTITY_HINTS.some((hint) => part === hint || part.startsWith(`${hint} `)));

function zonesFromBanners(banners, columns) {
  if (!banners?.length || !columns?.length) return null;
  const proposal = banners.find((banner) => bannerZone(banner.text) === 'proposal');
  if (!proposal) return null;
  const agreement = banners.find((banner) => bannerZone(banner.text) === 'agreement' && banner.start > 0 && banner.start < proposal.start);
  let commonEnd = -1;
  while (commonEnd + 1 < columns.length && isIdentityHeader(columns[commonEnd + 1].label)) commonEnd += 1;
  if (commonEnd < 0 || proposal.start <= commonEnd + 1) return null;
  const byWording = guessReviewStart(columns, proposal.start);
  const reviewStart = Math.min(columns.length, proposal.end + 1, byWording);
  return {
    commonEnd,
    ...(agreement ? { agreementStart: agreement.start } : {}),
    proposalStart: proposal.start,
    reviewStart,
  };
}

/*
 * Khối "Khác" của một sheet không tô màu, đoán theo tên cột.
 *
 * Trước đây không màu thì khối này rỗng, và Leadtime / CO&CQ / REMARKS /
 * NOTE-ĐÁNH GIÁ rơi hết vào Đệ trình — không cột nào được gán, nên ô Đánh giá
 * của mọi sheet xuất ra ghi N/A. Đúng cái lỗi `healZones` vá cho 8412, nhưng
 * với CSV thì màu không bao giờ có, nên phải nhận được từ chữ.
 *
 * Khối bắt đầu ở cột đầu tiên sau phần đệ trình mang tên một trường của khối
 * Khác. Hai điều kiện để khỏi cắt nhầm phần đệ trình: cột ấy không được mang
 * tên trường đệ trình ("Details / Ghi chú" là đệ trình, dù có chữ ghi chú), và
 * từ đó về phải không còn cột đệ trình nào — còn thì trả về như cũ, không đoán.
 */
const PROPOSAL_ANCHORS = ['detail', 'chi tiet', 'manufacturer', 'nha cung cap', 'supplier', 'image', 'hinh anh'];

function guessReviewStart(columns, proposalStart) {
  const labelOf = (column) => (column.blank ? '' : normalize(column.label));
  const isProposal = (label) => PROPOSAL_ANCHORS.some((needle) => label.includes(needle));
  const isReview = (label) => zoneFields.review.some((field) => field.match.some((needle) => label.includes(normalize(needle))));

  const start = columns.findIndex((column) => column.index > proposalStart
    && isReview(labelOf(column)) && !isProposal(labelOf(column)));
  if (start < 0) return columns.length;
  if (columns.slice(start).some((column) => isProposal(labelOf(column)))) return columns.length;
  return start;
}

/**
 * Vá một cấu hình vùng đã lưu từ trước khi khối cuối được tách ra.
 *
 * Cấu hình cũ của 8412 ghi `reviewStart: 15` trên một sheet rộng đúng 15 cột —
 * nghĩa là khối cuối **không tồn tại**, và bốn cột L:O rơi hết vào Đệ trình.
 * Hậu quả không nhìn thấy được ở màn hình Tracking nhưng thấy rất rõ ở bản
 * xuất: cột NOTE/ĐÁNH GIÁ không map vào đâu cả, nên ô Đánh giá của mọi sheet
 * MAT ra trắng.
 *
 * Chỉ vá đúng trường hợp ấy — vùng chưa từng được tách và màu của chính sheet
 * nói được nó bắt đầu ở đâu. Ranh giới người dùng đã tự đặt thì không đụng vào.
 */
export function healZones(saved, columns, colours) {
  if (!saved || !columns?.length) return saved;
  const max = columns.length - 1;
  const painted = zonesFromColours(colours, columns);
  if (!painted) return saved;

  const next = { ...saved };
  let changed = false;
  const proposalStart = Number(saved.proposalStart ?? painted.proposalStart ?? 0);

  /*
   * Cấu hình lưu trước 1.3.7 chưa biết vùng Hợp đồng, nên vùng vàng H:J bị
   * nhập chung vào Đề bài. Chỉ tự vá khi file thật có vùng vàng nằm trước đúng
   * ranh Đệ trình đang dùng; ranh người dùng đã đặt tay vẫn được giữ.
   */
  if (next.agreementStart === undefined
    && painted.agreementStart !== undefined
    && painted.agreementStart > Number(saved.commonEnd ?? -1)
    && painted.agreementStart < painted.proposalStart) {
    next.agreementStart = painted.agreementStart;
    if (painted.proposalStart !== proposalStart) next.proposalStart = painted.proposalStart;
    changed = true;
  }

  const nextProposalStart = Number(next.proposalStart ?? proposalStart);
  if (Number(next.reviewStart ?? max + 1) > max
    && painted.reviewStart <= max
    && painted.reviewStart > nextProposalStart) {
    next.reviewStart = painted.reviewStart;
    changed = true;
  }

  return changed ? next : saved;
}

export function normalizeZones(zones, columns) {
  const max = Math.max(0, columns.length - 1);
  const commonEnd = Math.min(max, Math.max(0, Number(zones?.commonEnd ?? 0)));
  const proposalStart = Math.min(max + 1, Math.max(commonEnd + 1, Number(zones?.proposalStart ?? commonEnd + 1)));
  const rawAgreement = zones?.agreementStart;
  const agreementStart = rawAgreement === undefined || rawAgreement === null
    ? proposalStart
    : Math.min(proposalStart, Math.max(commonEnd + 1, Number(rawAgreement)));
  // A sheet saved before the review zone existed has none: it starts past the
  // last column, which leaves the other three exactly where they were.
  const reviewStart = Math.min(max + 1, Math.max(proposalStart + 1, Number(zones?.reviewStart ?? (max + 1))));
  return {
    commonEnd,
    ...(agreementStart < proposalStart ? { agreementStart } : {}),
    proposalStart,
    reviewStart,
  };
}

export function zoneRange(columns, zones, zoneKey) {
  if (!columns.length) return { start: 0, end: -1, columns: [], label: '—' };
  const safe = normalizeZones(zones, columns);
  const starts = {
    common: 0,
    contract: safe.commonEnd + 1,
    agreement: safe.agreementStart ?? safe.proposalStart,
    proposal: safe.proposalStart,
    review: safe.reviewStart,
  };
  const ends = {
    common: safe.commonEnd,
    contract: (safe.agreementStart ?? safe.proposalStart) - 1,
    agreement: safe.proposalStart - 1,
    proposal: safe.reviewStart - 1,
    review: columns.length - 1,
  };
  const start = starts[zoneKey];
  const end = ends[zoneKey];
  const rangeColumns = columns.filter((column) => column.index >= start && column.index <= end);
  const label = rangeColumns.length ? `${rangeColumns[0].label} → ${rangeColumns[rangeColumns.length - 1].label}` : '—';
  return { start, end, columns: rangeColumns, label };
}

/*
/*
 * Đổi **một mép** của một vùng (1.3.23, user 15/10).
 *
 * Bốn vùng của Tracking nằm liền nhau nên chúng chỉ có 3–4 con số ranh giới.
 * Trước đây màn hình bắt người dùng nghĩ bằng chính mấy con số ấy — "vùng
 * chung kết thúc ở cột", "vùng đệ trình bắt đầu ở cột" — tức là phải tự suy
 * ra vùng Đề bài nằm ở đâu. Excel thì không ai nói vậy; người ta nói "E:G".
 *
 * Hàm này nhận đúng cách nói đó: vùng nào, mép nào (`start` / `end`), cột nào.
 * Sửa mép phải của Chung và sửa mép trái của Đề bài là **cùng một việc** — hai
 * ô nhập khác nhau, một con số `commonEnd`.
 *
 * Mép vừa sửa là **chuẩn**: ranh giới phía sau bị đẩy sang phải, ranh giới
 * phía trước bị kéo về trái, và chỉ theo hướng ấy. Bản đầu lan cả hai chiều
 * nên kéo mép phải của Chung sang cột O lại làm chính Chung co về cột H —
 * người dùng bấm một đằng, màn hình nhảy một nẻo.
 */
export function setZoneBound(zones, columns, zoneKey, edge, value) {
  const n = columns.length;
  if (!n) return normalizeZones(zones, columns);
  const at = Math.min(n - 1, Math.max(0, Number(value)));
  const safe = normalizeZones(zones, columns);
  const hasAgreement = safe.agreementStart !== undefined;

  /*
   * Bốn ranh giới thành một dãy, mỗi khoảng là khoảng cách nhỏ nhất bắt buộc:
   * Hợp đồng được rỗng (0) nhưng Đệ trình phải còn ít nhất một cột (1).
   */
  const v = [safe.commonEnd, safe.agreementStart ?? safe.proposalStart, safe.proposalStart, safe.reviewStart];
  const gap = [1, 0, 1];

  const edited = (() => {
    if (zoneKey === 'common' && edge === 'end') { v[0] = at; return 0; }
    if (zoneKey === 'contract' && edge === 'start') { v[0] = at - 1; return 0; }
    if (zoneKey === 'contract' && edge === 'end') {
      if (hasAgreement) { v[1] = at + 1; return 1; }
      v[2] = at + 1; return 2;
    }
    if (zoneKey === 'agreement' && edge === 'start') { v[1] = at; return 1; }
    if (zoneKey === 'agreement' && edge === 'end') { v[2] = at + 1; return 2; }
    if (zoneKey === 'proposal' && edge === 'start') { v[2] = at; return 2; }
    if (zoneKey === 'proposal' && edge === 'end') { v[3] = at + 1; return 3; }
    if (zoneKey === 'review' && edge === 'start') { v[3] = at; return 3; }
    return -1; // mép ngoài cùng: cột A và cột cuối sheet, không ai đổi được
  })();
  if (edited < 0) return safe;

  const push = (start) => { for (let i = start; i < 4; i += 1) v[i] = Math.max(v[i], v[i - 1] + gap[i - 1]); };
  const pull = (start) => { for (let i = start; i >= 0; i -= 1) v[i] = Math.min(v[i], v[i + 1] - gap[i]); };
  push(edited + 1);
  pull(edited - 1);
  // Rồi mới ép vào trong sheet: lệch ra ngoài thì cả dãy dồn lại, không ai âm.
  v[0] = Math.max(0, v[0]);
  push(1);
  v[3] = Math.min(n, v[3]);
  pull(2);
  v[0] = Math.max(0, v[0]);

  const out = normalizeZones({ commonEnd: v[0], agreementStart: v[1], proposalStart: v[2], reviewStart: v[3] }, columns);
  if (!hasAgreement) delete out.agreementStart;
  // Vùng Hợp đồng chỉ mất đi khi người dùng tự tắt, không phải vì bị kéo rỗng.
  else if (out.agreementStart === undefined) out.agreementStart = out.proposalStart;
  return out;
}

/*
 * Bật / tắt vùng Hợp đồng. Tắt = không có ranh giới `agreementStart`, nên vùng
 * Đề bài chạy liền tới trước Đệ trình — đúng dạng Tracking hai khối thường gặp.
 */
export function toggleAgreementZone(zones, columns, on) {
  const safe = normalizeZones(zones, columns);
  if (!on) {
    const { agreementStart, ...rest } = safe;
    return normalizeZones(rest, columns);
  }
  if (safe.agreementStart !== undefined) return safe;
  // Mở vùng mới bằng đúng cột cuối của Đề bài; Đề bài một cột thì không còn chỗ.
  const start = safe.proposalStart - 1;
  if (start < safe.commonEnd + 2) return safe;
  return normalizeZones({ ...safe, agreementStart: start }, columns);
}

export function zoneOfColumn(index, zones) {
  if (index <= zones.commonEnd) return 'common';
  if (zones.agreementStart !== undefined && index >= zones.agreementStart && index < zones.proposalStart) return 'agreement';
  if (index < zones.proposalStart) return 'contract';
  if (zones.reviewStart !== undefined && index >= zones.reviewStart) return 'review';
  return 'proposal';
}

export function columnsInZone(columns, zones, zoneKey) {
  return columns.filter((column) => zoneOfColumn(column.index, zones) === zoneKey);
}

export function auditZoneMapping(columns, zones, mapping) {
  const issues = [];
  const safe = normalizeZones(zones, columns);

  ZONES.forEach((zone) => {
    const range = zoneRange(columns, safe, zone.key);
    if (zone.required && range.columns.length === 0) {
      issues.push({ level: 'error', zone: zone.key, text: `Nhóm ${zone.label} chưa có range cột.` });
    }

    const used = new Map();
    Object.entries(mapping?.[zone.key] || {}).forEach(([fieldKey, columnIndex]) => {
      const col = Number(columnIndex);
      const field = zoneFields[zone.key].find((item) => item.key === fieldKey);
      if (col < range.start || col > range.end) {
        issues.push({
          level: 'error',
          zone: zone.key,
          field: fieldKey,
          text: `${zone.label} / ${field?.label || fieldKey} đang lấy ngoài range nhóm (${columns[col]?.label || `cột ${col + 1}`}).`,
        });
      }
      if (!used.has(col)) used.set(col, []);
      used.get(col).push(field?.label || fieldKey);
    });

    used.forEach((labels, col) => {
      if (labels.length > 1) {
        issues.push({
          level: 'warn',
          zone: zone.key,
          text: `${zone.label}: ${columns[col]?.label || `cột ${col + 1}`} đang gán lặp cho ${labels.join(', ')}.`,
        });
      }
    });

    zoneFields[zone.key].filter((field) => field.required || field.keyField).forEach((field) => {
      if (mapping?.[zone.key]?.[field.key] === undefined) {
        issues.push({ level: 'warn', zone: zone.key, field: field.key, text: `${zone.label} thiếu trường bắt buộc: ${field.label}.` });
      }
    });
  });

  return issues;
}

/**
 * Pre-select a column for each field of each zone, searching only inside that
 * zone. This is what stops "Manufacturer" on the contract side from stealing
 * the identically-named column on the proposal side.
 */
export function guessZoneMapping(columns, zones, rows = null, headerRow = null, keep = null) {
  const mapping = { common: {}, contract: {}, agreement: {}, proposal: {}, review: {} };
  /*
   * Ô người dùng đã tự chốt thì máy **không được đoán lại** (1.3.14).
   *
   * Trước đây mỗi lần kéo ranh giới vùng là `guessZoneMapping` dựng lại từ
   * đầu, xoá sạch mọi gán tay. Người dùng chốt "Mã vật liệu = cột C" rồi nhích
   * ranh giới một cái là mất, mà không có gì báo — nên cảm giác là "gán lại
   * không điều chỉnh được". Nay gán tay đứng trên mọi phỏng đoán, và cột đã
   * chốt cũng không bị trường khác giành.
   */
  const pinned = pinnedEntries(keep);
  const reserved = new Set(pinned.map(({ column }) => column));
  pinned.forEach(({ zone, field, column }) => {
    if (!mapping[zone]) mapping[zone] = {};
    mapping[zone][field] = column;
  });
  const isPinned = (zone, field) => pinned.some((item) => item.zone === zone && item.field === field);

  ZONES.forEach(({ key }) => {
    const pool = columnsInZone(columns, zones, key);
    const taken = new Set(reserved);
    zoneFields[key].forEach((field) => {
      if (isPinned(key, field.key)) return;
      const hit = pool.find((column) => {
        if (column.blank || taken.has(column.index)) return false;
        const label = normalize(column.label);
        /* Chữ trong `exclude` biến một tiêu đề na ná thành không khớp — xem `evaluation`. */
        if ((field.exclude || []).some((needle) => label.includes(normalize(needle)))) return false;
        return field.match.some((needle) => label.includes(normalize(needle)));
      });
      if (hit) {
        mapping[key][field.key] = hit.index;
        taken.add(hit.index);
      }
    });
  });
  if (rows && headerRow !== null && headerRow !== undefined) refineByContent(mapping, columns, zones, rows, headerRow, isPinned, reserved);
  return mapping;
}

/**
 * Những ô mapping người dùng đã tự chốt: `[{ zone, field, column }]`.
 *
 * `pinned` là danh sách khoá `"vung.truong"` lưu trong dự án; giá trị lấy từ
 * chính mapping đang dùng, nên không có hai nguồn sự thật cho cùng một ô.
 */
export function pinnedEntries(keep) {
  const mapping = keep?.mapping || {};
  const list = keep?.pinned || [];
  return list
    .map((key) => {
      const [zone, field] = String(key).split('.');
      const column = mapping?.[zone]?.[field];
      return zone && field && column !== undefined && column !== '' ? { zone, field, column: Number(column) } : null;
    })
    .filter(Boolean);
}

/**
 * Soát lại việc phân nhóm cột trước khi mapping (1.3.14, user 26/09).
 *
 * Ti-MAT đoán ranh giới vùng rồi gán cột cho từng trường. Đoán đúng thì không
 * ai phải biết; đoán sai thì **cả hồ sơ đi theo cái sai ấy** mà màn hình vẫn
 * xanh. Đo trên Tracking RNSVN 23/09: ranh giới đoán ra "Chung = mỗi cột A",
 * nên cột mã thật (C, 99% ô là mã vật liệu) không nằm trong vùng để được xét,
 * và mã vật liệu thành "PT" — tên nhóm sơn.
 *
 * Hàm này không sửa gì. Nó **nói ra** từng chỗ đáng ngờ kèm bằng chứng đếm
 * được, và đề nghị đúng một cách sửa (`fix`) để màn hình bấm một nút là xong.
 * Quyết định vẫn là của người dùng — đó là chỗ mà "phân nhóm lại" thuộc về họ.
 *
 * @returns {Array<{ id, level, zone, field, text, fix? }>}
 */
export function reviewGrouping({ columns = [], zones, mapping = {}, pinned = [], rows = null, headerRow = 0 } = {}) {
  const columnLetter = (index) => {
    let n = Number(index);
    let out = '';
    while (n >= 0) { out = String.fromCharCode(65 + (n % 26)) + out; n = Math.floor(n / 26) - 1; }
    return out;
  };
  const issues = [];
  const safe = normalizeZones(zones, columns);
  const pins = new Set(pinned);
  const nameOf = (index) => {
    const column = columns.find((c) => c.index === Number(index));
    return `${columnLetter(Number(index))}${column?.label ? ` (${String(column.label).replace(/\s+/g, ' ').trim()})` : ''}`;
  };
  const profiles = rows
    ? new Map(columns.map((column) => [column.index, columnProfile(rows, headerRow, column.index)]))
    : new Map();

  /* 1. Cột mã: nội dung có đúng là mã vật liệu không, và cột nào đúng hơn. */
  if (profiles.size) {
    const codeAt = mapping?.common?.code;
    const now = codeAt === undefined ? null : profiles.get(Number(codeAt));
    const better = columns
      .map((column) => ({ index: column.index, ...(profiles.get(column.index) || {}) }))
      .filter((p) => p.filled >= 3 && p.code >= 0.7 && p.index !== Number(codeAt))
      .sort((a, b) => b.code - a.code)[0];
    if (codeAt === undefined) {
      issues.push({
        id: 'code-missing',
        level: 'error',
        zone: 'common',
        field: 'code',
        text: 'Chưa chọn cột Mã vật liệu — mỗi mã một sheet, thiếu cột này thì không dựng được bản ghi nào.',
        fix: better ? { zone: 'common', field: 'code', column: better.index, label: `Dùng ${nameOf(better.index)} làm Mã vật liệu` } : null,
      });
    } else if (now && now.filled >= 3 && now.code < 0.3 && !pins.has('common.code')) {
      const why = now.number >= 0.6 ? 'gần như toàn số thứ tự' : 'hầu như không có ô nào giống mã vật liệu';
      issues.push({
        id: 'code-suspect',
        level: 'error',
        zone: 'common',
        field: 'code',
        text: `Cột mã đang là ${nameOf(codeAt)} nhưng ${Math.round((now.number >= 0.6 ? now.number : 1 - now.code) * 100)}% ô ${why}.`
          + (better ? ` Cột ${nameOf(better.index)} có ${Math.round(better.code * 100)}% ô là mã vật liệu.` : ''),
        fix: better ? { zone: 'common', field: 'code', column: better.index, label: `Dùng ${nameOf(better.index)} làm Mã vật liệu` } : null,
      });
    }
  }

  /* 2. Vùng bắt buộc mà không có trường nào: hồ sơ sẽ trống một bên. */
  ZONES.filter((zone) => zone.required).forEach((zone) => {
    const filled = Object.values(mapping?.[zone.key] || {}).filter((v) => v !== undefined && v !== '').length;
    if (filled) return;
    const range = zoneRange(columns, safe, zone.key);
    issues.push({
      id: `zone-empty-${zone.key}`,
      level: 'error',
      zone: zone.key,
      text: `Khối ${zone.label} chưa có cột nào được gán (${range.columns.length} cột trong ranh giới: ${range.label}).`
        + ' Mọi ô lấy từ khối này sẽ trống.',
    });
  });

  /* 3. Trường bắt buộc còn thiếu trong một khối đã có cột khác. */
  ZONES.forEach((zone) => {
    const map = mapping?.[zone.key] || {};
    if (!Object.keys(map).length) return;
    zoneFields[zone.key].filter((field) => field.required || field.keyField).forEach((field) => {
      if (map[field.key] !== undefined && map[field.key] !== '') return;
      issues.push({
        id: `field-missing-${zone.key}-${field.key}`,
        level: 'warn',
        zone: zone.key,
        field: field.key,
        text: `${zone.label} thiếu ${field.label} — những ô lấy trường này sẽ trống.`,
      });
    });
  });

  /* 4. Hai khối dùng chung một cột: một bên đang đọc dữ liệu của bên kia. */
  const owner = new Map();
  ZONES.forEach((zone) => {
    Object.entries(mapping?.[zone.key] || {}).forEach(([field, column]) => {
      if (column === undefined || column === '') return;
      const at = Number(column);
      const before = owner.get(at);
      if (before && before.zone !== zone.key) {
        issues.push({
          id: `column-shared-${at}`,
          level: 'warn',
          zone: zone.key,
          field,
          text: `${nameOf(at)} đang dùng cho cả ${ZONES.find((z) => z.key === before.zone)?.label} và ${ZONES.find((z) => z.key === zone.key)?.label}`
            + ' — hai bên sẽ ra cùng một chữ, so ra lúc nào cũng trùng khớp.',
        });
      }
      if (!before) owner.set(at, { zone: zone.key, field });
    });
  });

  /* 5. Dòng ngay dưới tiêu đề không phải dữ liệu (dòng thống kê, dòng %). */
  if (rows && rows[headerRow + 1]) {
    const first = rows[headerRow + 1].map((v) => String(v ?? '').trim()).filter(Boolean);
    const numeric = first.filter((v) => /^[\d.,%]+$/.test(v)).length;
    if (first.length >= 3 && numeric / first.length >= 0.6) {
      issues.push({
        id: 'header-row',
        level: 'warn',
        text: `Dòng ${headerRow + 2} ngay dưới tiêu đề gần như toàn số (${numeric}/${first.length} ô) — trông như dòng thống kê chứ không phải vật liệu.`
          + ' Kiểm lại dòng tiêu đề trước khi mapping.',
      });
    }
  }

  return issues;
}

/*
 * Hồ sơ nội dung một cột: bao nhiêu ô là mã vật liệu, là số thứ tự, là danh
 * sách nhãn. Tính trên các ô có chữ bên dưới dòng tiêu đề.
 */
export function columnProfile(rows, headerRow, index) {
  const values = rows.slice(headerRow + 1).map((row) => String(row?.[index] ?? '').trim()).filter(Boolean);
  const share = (test) => (values.length ? values.filter(test).length / values.length : 0);
  return {
    filled: values.length,
    code: share((v) => materialCodes(v).length > 0 && !/^\d+$/.test(v)),
    number: share((v) => /^\d+$/.test(v)),
    labels: share(isLabelList),
  };
}

/*
 * Sửa những gì tiêu đề nói sai, bằng nội dung cột (quyết định 12/09).
 *
 * Tracking 8400 đặt tiêu đề "Code" cho cột số thứ tự A và "Code/Mã" cho cột
 * mã thật B. Theo tiêu đề thì A thắng, và 1.0.0 đã lấy 1, 2, 3… làm mã — tab
 * Spec đi tìm "1" và cắt đúng ô số thứ tự. Nội dung thì không nói dối: 100%
 * ô cột B là mã, 100% ô cột A là số.
 */
function refineByContent(mapping, columns, zones, rows, headerRow, isPinned = () => false, reserved = new Set()) {
  const profiles = new Map(columns.map((column) => [column.index, columnProfile(rows, headerRow, column.index)]));
  const common = columnsInZone(columns, zones, 'common');
  const codeAt = mapping.common.code;
  const current = codeAt === undefined ? 0 : profiles.get(codeAt)?.code || 0;
  const best = common
    .map((column) => ({ index: column.index, ...profiles.get(column.index) }))
    /* Cột người dùng đã chốt cho trường khác thì không giành lại. */
    .filter((p) => p.filled >= 3 && p.code >= 0.5 && !reserved.has(p.index))
    .sort((a, b) => b.code - a.code)[0];
  if (isPinned('common', 'code')) {
    /* Người dùng đã chốt cột mã — không sửa, kể cả khi nội dung nói khác. */
  } else if (best && best.index !== codeAt && current < 0.3) {
    mapping.common.code = best.index;
    if (codeAt !== undefined && (profiles.get(codeAt)?.number || 0) >= 0.6
      && (mapping.common.no === undefined || mapping.common.no === best.index)) mapping.common.no = codeAt;
  }
  if (mapping.common.no === mapping.common.code) delete mapping.common.no;

  /* Cặp nhãn–giá trị: cột Details toàn nhãn, giá trị ở cột kế bên cùng vùng. */
  ['contract', 'agreement', 'proposal'].forEach((zone) => {
    const at = mapping[zone].details;
    if (at === undefined || mapping[zone].detailsValues !== undefined || isPinned(zone, 'detailsValues')) return;
    if ((profiles.get(at)?.labels || 0) < 0.6) return;
    const next = at + 1;
    const used = Object.values(mapping[zone]).includes(next);
    const p = profiles.get(next);
    if (!used && !reserved.has(next) && p && p.filled && p.labels < 0.3 && zoneOfColumn(next, normalizeZones(zones, columns)) === zone) {
      mapping[zone].detailsValues = next;
    }
  });
}

/*
 * Cột trạng thái dùng để lọc khi xuất (user 13/09: "chỉ xuất những mã có
 * trạng thái APPROVED…"). Theo tiêu đề trước: "SAMPLE STATUS / TÌNH TRẠNG MẪU"
 * — không lấy cột có chữ ngày ("SAMPLE SUBMISSION DATE STATUS"). Không có thì
 * cột nào có tiêu đề trạng thái / duyệt; cuối cùng là cột chứa nhiều chữ
 * APPROVED / REJECT nhất. Người dùng đổi được trên màn hình.
 */
export function guessStatusColumn(columns = [], rows = [], headerRow = 0) {
  const label = (c) => normalize(c.label);
  const exact = columns.find((c) => /sample status|tinh trang mau/.test(label(c)) && !/date|ngay/.test(label(c)));
  if (exact) return exact.index;
  const named = columns.find((c) => /status|trang thai|tinh trang|approval|phe duyet/.test(label(c)) && !/date|ngay/.test(label(c)));
  if (named) return named.index;
  let best = null;
  let most = 0;
  columns.forEach((c) => {
    const n = rows.slice(headerRow + 1).filter((row) => /approved|reject|pending|da duyet/.test(normalize(row?.[c.index]))).length;
    if (n > most) { most = n; best = c.index; }
  });
  return best;
}

/** Giá trị trạng thái của một bản ghi ở cột đã chọn: chữ gốc và khoá để so. */
export function recordStatus(record, column) {
  const raw = column === undefined || column === null || column === ''
    ? '' : String(record?.cells?.[Number(column)] ?? '').replace(/\s+/g, ' ').trim();
  return { raw, key: normalize(raw) };
}

/**
 * Cấu hình đã lưu đang lấy nhầm cột mã?
 *
 * Không tự sửa cấu hình người dùng đã có (có thể họ cố ý chọn). Chỉ nói ra,
 * kèm cột Ti-MAT thấy đúng hơn, để người dùng bấm "Nhận lại theo tiêu đề".
 */
export function codeColumnProblem(rows, headerRow, mapping, columns) {
  const at = mapping?.common?.code;
  const now = at === undefined ? { code: 0, number: 0, filled: 0 } : columnProfile(rows, headerRow, at);
  if (now.code >= 0.3) return null;
  const best = columns
    .map((column) => ({ index: column.index, label: column.label, ...columnProfile(rows, headerRow, column.index) }))
    .filter((p) => p.filled >= 3 && p.code >= 0.5)
    .sort((a, b) => b.code - a.code)[0];
  if (!best || best.index === at) return null;
  return {
    current: at,
    currentLabel: at === undefined ? '' : columns.find((c) => c.index === at)?.label || '',
    numberShare: Math.round(now.number * 100),
    better: best.index,
    betterLabel: best.label,
    codeShare: Math.round(best.code * 100),
  };
}

/**
 * A row that only carries a group caption (e.g. "GL — GLASS / MIRROR") is a
 * section header, not a material. It has no code and almost nothing filled.
 */
/*
 * A group banner: "ST — STONE (ĐÁ)", "GL — GLASS / MIRROR (KÍNH)".
 *
 * Having no code and few filled cells is not enough on its own. Tracking also
 * carries continuation rows — a second option, a supplier's contact block —
 * which have no code either, and those sit out in the contract and submission
 * columns. Measured on 8412: without the zone test, "OPT2: Marble / Barocco"
 * and a fabric's OPT03 block became the family name for 11 of the 70
 * materials. A banner lives in the common columns, so that is what is checked.
 */
function isSectionRow(cells, mapping) {
  const codeColumn = mapping.common?.code;
  const codeText = codeColumn !== undefined ? (cells[codeColumn] || '').trim() : '';
  /*
   * Dòng nhóm của Tracking 8400: "PT" ở cột số thứ tự, "165" (số vật liệu của
   * nhóm) ở cột mã. Một con số trơn trong cột mã, cạnh một chữ ở cột số thứ tự,
   * là dòng đếm của nhóm — không phải vật liệu tên "165".
   */
  const noText = mapping.common?.no !== undefined ? (cells[mapping.common.no] || '').trim() : '';
  if (/^\d+$/.test(codeText) && noText && !/^\d+$/.test(noText)) return true;
  if (codeText) return false;

  const filled = [];
  cells.forEach((cell, index) => { if (cell && cell.trim()) filled.push(index); });
  if (!filled.length) return false;

  const commonColumns = Object.values(mapping.common || {}).filter((index) => index !== undefined);
  if (!commonColumns.length) return filled.length <= 2;
  const lastCommon = Math.max(...commonColumns);

  /*
   * A numbered row is a material, whatever else it lacks.
   *
   * The accessories at the foot of the sheet — LED strip, adapters, an
   * aluminium bar — carry a number and a name and no code at all, which looks
   * exactly like a banner if you only count how many cells are filled. The
   * number is what tells them apart: a banner names its group, it does not
   * take a place in the numbering.
   */
  const noColumn = mapping.common?.no;
  if (noColumn !== undefined && /^\d+$/.test((cells[noColumn] || '').trim())) return false;

  /*
   * Otherwise it is where the text sits, not how much of it there is. A banner
   * names the group in the common columns; a continuation row leaves them empty
   * and speaks from the contract or submission side. A banner may still carry a
   * note further right — "WP — WALLPAPER" has one spanning I64:N64 — and
   * demanding silence outside the common columns dropped that banner, which
   * handed four wallpapers the timber group above them.
   */
  const inCommon = filled.filter((index) => index <= lastCommon);
  return inCommon.length > 0 && inCommon.length <= 2;
}

function pick(cells, columnIndex) {
  if (columnIndex === undefined) return '';
  return (cells[columnIndex] || '').trim();
}

/* Pictures anchored on this row, inside the column mapped to a field. */
function pickImages(imageRow, columnIndex) {
  if (!imageRow || columnIndex === undefined) return [];
  return imageRow.get(columnIndex) || [];
}

/**
 * Turn mapped rows into unified material records.
 *
 * Every record carries a shared `key` (the material code where present) so the
 * Spec stage and the Form stage can attach to the same material.
 */
export function buildRecords(rows, mapping, imageMap = new Map(), custom = {}, options = {}) {
  const customFields = custom.fields || [];
  const customMapping = custom.mapping || {};
  const records = [];
  let section = '';

  rows.forEach(({ sheetRow, cells }) => {
    if (isSectionRow(cells, mapping)) {
      section = cells.find((cell) => cell && cell.trim())?.trim() || section;
      return;
    }

    const codeCell = pick(cells, mapping.common?.code);
    const item = pick(cells, mapping.common?.item);
    if (!codeCell && !item) return;

    const imageRow = imageMap.get(sheetRow);
    const contract = readSide(cells, mapping, 'contract');
    contract.images = pickImages(imageRow, mapping.contract?.imageRef);

    const agreement = mapping.agreement ? readSide(cells, mapping, 'agreement') : {};
    agreement.images = pickImages(imageRow, mapping.agreement?.imageRef);

    const proposal = readSide(cells, mapping, 'proposal');
    proposal.images = pickImages(imageRow, mapping.proposal?.image);

    /*
     * The review block. It travels on the record but never into the submission
     * columns of the delivered form — leadtime, CO&CQ and the running note are
     * how the work is being handled, not what the contractor submitted.
     */
    const review = {};
    zoneFields.review.forEach((field) => { review[field.key] = pick(cells, mapping.review?.[field.key]); });

    /*
     * User-defined fields are real extracted data, so they belong on the record
     * even though the MAT form has no slot for them yet.
     */
    const extra = {};
    customFields.forEach((field) => {
      const columnIndex = customMapping[field.id];
      if (columnIndex === undefined) return;
      extra[field.id] = { label: field.label, zoneKey: field.zoneKey, value: pick(cells, columnIndex) };
    });

    /*
     * Một ô gom nhiều mã (7 mã sơn cùng một quy cách).
     *
     * Mặc định (user 13/09: "các hạng mục cùng 1 cell phải thể hiện đủ, sao
     * tách ra"): **một bản ghi, một sheet**, mang đủ danh sách mã ở `codeGroup`
     * để ô Mã vật liệu ghi đủ và spec đối chiếu được theo mọi mã. Bật
     * `splitCodes` thì mỗi mã một bản ghi như 1.1.0. Chỉ nhận là nhóm khi ô
     * **chỉ gồm mã** — "SA-LM01.1" hay "PR-TL-01 (option)" là một mã.
     */
    const location = pick(cells, mapping.common?.location);
    const group = splitCodeCell(codeCell);
    const split = !!(group && options.splitCodes);
    (split ? group : [codeCell]).forEach((code) => {
      records.push({
        key: code || `row-${sheetRow + 1}`,
        custom: extra,
        code,
        codeGroup: group,
        split,
        item,
        location,
        locationParts: splitBilingual(location),
        no: pick(cells, mapping.common?.no),
        section,
        contract: split ? { ...contract } : contract,
        agreement: split ? { ...agreement } : agreement,
        proposal: split ? { ...proposal } : proposal,
        review,
        cells,
        sourceRow: sheetRow,
      });
    });
  });

  return records;
}

/*
 * Một bên (đề bài / đệ trình) của một dòng.
 *
 * `details` vẫn là chữ để so và điền form MAT. Khi Tracking tách nhãn và giá
 * trị ra hai cột, `details` được ghép lại thành "Nhãn: giá trị" từng dòng — và
 * chỉ có nhãn mà không có giá trị thì coi như **chưa có** (bên đệ trình chưa
 * trình gì, dù cột nhãn đã in sẵn).
 */
function readSide(cells, mapping, zone) {
  const side = {};
  zoneFields[zone].forEach((field) => { side[field.key] = pick(cells, mapping[zone]?.[field.key]); });
  if (mapping[zone]?.detailsValues !== undefined) {
    const pair = pairFields(side.details, side.detailsValues);
    side.labels = side.details;
    side.fields = pair.fields;
    side.parse = pair.how;
    side.details = pair.how === 'trong' ? '' : pair.text;
  } else {
    side.fields = inlineFields(side.details);
    side.parse = Object.keys(side.fields).length ? 'khop' : 'trong';
  }
  side.supplierFields = supplierFields(side.manufacturer);
  return side;
}

/**
 * Per-record completeness against the required fields of both sides.
 * Missing required data is a fact to surface, not something to paper over.
 */
export function recordGaps(record) {
  const gaps = [];
  if (!record.code) gaps.push('Thiếu mã vật liệu');
  zoneFields.contract.filter((field) => field.required).forEach((field) => {
    if (!record.contract[field.key]) gaps.push(`Đề bài thiếu ${field.label.toLowerCase()}`);
  });
  zoneFields.proposal.filter((field) => field.required).forEach((field) => {
    if (!record.proposal[field.key]) gaps.push(`Đệ trình thiếu ${field.label.toLowerCase()}`);
  });
  return gaps;
}

/** Summary of a record set: how much of the two sides is actually answerable. */
export function recordStats(records) {
  const withCode = records.filter((record) => record.code).length;
  const bothSides = records.filter((record) => record.contract.details && record.proposal.details).length;
  const contractOnly = records.filter((record) => record.contract.details && !record.proposal.details).length;
  const gaps = records.reduce((sum, record) => sum + recordGaps(record).length, 0);
  const images = records.reduce((sum, record) => sum + record.contract.images.length + record.proposal.images.length, 0);
  return { total: records.length, withCode, bothSides, contractOnly, gaps, images };
}

/** Content of one side for a comparable dimension: text, pictures, or both. */
export function sideValue(record, side, pairKey) {
  const zone = record[side];
  if (pairKey === 'image') return { text: '', images: zone.images || [] };
  if (pairKey === 'manufacturer') return { text: zone.manufacturer || '', images: [] };
  return { text: zone.details || '', images: [] };
}

export function hasSide(record, side, pairKey) {
  const value = sideValue(record, side, pairKey);
  return !!value.text.trim() || value.images.length > 0;
}

/*
 * Which material a spec file belongs to.
 *
 * The convention on this project is that the file is named after the code:
 * `SA-ST02.jpg` is the spec sheet for SA-ST02. Longest code wins so `SA-LM02A`
 * is not swallowed by `SA-LM02`, and the match is anchored on a boundary so
 * `SA-ST02` never claims `SA-ST021`.
 */
export function materialForFileName(fileName, records) {
  const base = String(fileName || '').replace(/\.[^.]+$/, '').toUpperCase();
  if (!base) return null;
  const candidates = records
    .filter((record) => record.code)
    .sort((a, b) => b.code.length - a.code.length);
  return candidates.find((record) => {
    const code = record.code.toUpperCase();
    const at = base.indexOf(code);
    if (at < 0) return false;
    const next = base[at + code.length];
    return next === undefined || !/[A-Z0-9]/.test(next);
  }) || null;
}
