import JSZip from 'jszip';
import { readDelimited, delimiterLabel } from './delimited.js';

/*
 * .xlsx reader.
 *
 * Reads everything a Tracking sheet actually carries, not just cell text:
 *
 *   - shared strings, inline strings and cached formula results
 *   - merged ranges, with the anchor value propagated across the range so no
 *     text is lost just because Excel stores it once
 *   - date-formatted numbers rendered as dd/mm/yyyy instead of raw serials
 *   - embedded pictures, resolved to the cell they are anchored over
 *
 * The pictures matter: in a real Tracking sheet the IMAGE REFERENCE and Image
 * columns hold anchored drawings, not cell values, so a text-only reader
 * reports them as empty and the two sides can never be compared on appearance.
 *
 * `.xls`/`.xlsb` go through SheetJS (values only) and `.csv`/`.tsv` through
 * `delimited.js` (text only); both come back in this same sheet shape. PDF is
 * reported as unreadable rather than silently returning nothing.
 */

const MAIN_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const XDR_NS = 'http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing';
const A_NS = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
/* theme1.xml is DrawingML, not SpreadsheetML — a different namespace. */
const DRAWING_NS = 'http://schemas.openxmlformats.org/drawingml/2006/main';

/* Built-in number formats that mean "date". */
const BUILTIN_DATE_FORMATS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);

const IMAGE_MIME = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  bmp: 'image/bmp',
  webp: 'image/webp',
};

function parseXml(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('XML trong workbook không đọc được.');
  return doc;
}

function tagged(node, name, ns = MAIN_NS) {
  return [...node.getElementsByTagNameNS(ns, name)];
}

/** `<si>` can be a plain `<t>` or a run of `<r><t>` fragments. */
function sharedStringText(node) {
  return tagged(node, 't').map((t) => t.textContent).join('');
}

export function columnIndex(ref) {
  const letters = String(ref).replace(/\d+$/, '');
  return [...letters].reduce((acc, char) => acc * 26 + (char.charCodeAt(0) - 64), 0) - 1;
}

function rowIndex(ref) {
  return Number(String(ref).replace(/^[A-Z]+/, '')) - 1;
}

function resolvePart(base, target) {
  if (target.startsWith('/')) return target.slice(1);
  const stack = base.split('/').slice(0, -1);
  target.split('/').forEach((piece) => {
    if (piece === '.') return;
    if (piece === '..') stack.pop();
    else stack.push(piece);
  });
  return stack.join('/');
}

async function readRels(zip, partPath) {
  const relPath = partPath.replace(/([^/]+)$/, '_rels/$1.rels');
  const file = zip.file(relPath);
  if (!file) return new Map();
  const doc = parseXml(await file.async('string'));
  return new Map([...doc.getElementsByTagName('Relationship')].map((rel) => [rel.getAttribute('Id'), rel.getAttribute('Target')]));
}

/* Which style indexes render as dates, from styles.xml. */
/*
 * Cell fill colours.
 *
 * The Tracking sheet marks its zones by colour: the header of every column is
 * painted orange for the shared identity block, red for the owner's brief,
 * green for the contractor's submission and blue for the review block. Reading
 * those colours is how Ti-MAT can follow the sheet's own layout instead of
 * guessing boundaries from header wording.
 *
 * A fill can name its colour three ways — a literal `rgb`, a `theme` index into
 * the workbook theme, or an `indexed` index into the legacy 56-colour palette —
 * so all three are resolved to plain RRGGBB here and nowhere else.
 */

/* The order Excel indexes theme colours in, which swaps the first two pairs. */
const THEME_ORDER = ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'];

/* The legacy palette, for the handful of files that still use indexed colours. */
const INDEXED_PALETTE = [
  '000000', 'FFFFFF', 'FF0000', '00FF00', '0000FF', 'FFFF00', 'FF00FF', '00FFFF',
  '000000', 'FFFFFF', 'FF0000', '00FF00', '0000FF', 'FFFF00', 'FF00FF', '00FFFF',
  '800000', '008000', '000080', '808000', '800080', '008080', 'C0C0C0', '808080',
  '9999FF', '993366', 'FFFFCC', 'CCFFFF', '660066', 'FF8080', '0066CC', 'CCCCFF',
  '000080', 'FF00FF', 'FFFF00', '00FFFF', '800080', '800000', '008080', '0000FF',
  '00CCFF', 'CCFFFF', 'CCFFCC', 'FFFF99', '99CCFF', 'FF99CC', 'CC99FF', 'FFCC99',
  '3366FF', '33CCCC', '99CC00', 'FFCC00', 'FF9900', 'FF6600', '666699', '969696',
  '003366', '339966', '003300', '333300', '993300', '993366', '333399', '333333',
];

async function readThemeColours(zip) {
  const file = zip.file('xl/theme/theme1.xml');
  if (!file) return [];
  const doc = parseXml(await file.async('string'));
  const scheme = tagged(doc, 'clrScheme', DRAWING_NS)[0];
  if (!scheme) return [];

  const byName = new Map();
  [...scheme.children].forEach((slot) => {
    // `localName` drops the namespace prefix without assuming it is "a:".
    const name = slot.localName || slot.nodeName.replace(/^\w+:/, '');
    const srgb = tagged(slot, 'srgbClr', DRAWING_NS)[0]?.getAttribute('val');
    const sys = tagged(slot, 'sysClr', DRAWING_NS)[0]?.getAttribute('lastClr');
    if (srgb || sys) byName.set(name, (srgb || sys).toUpperCase());
  });
  return THEME_ORDER.map((name) => byName.get(name) || null);
}

/** styleId -> RRGGBB of that style's foreground fill, for styles that have one. */
async function readFillColours(zip) {
  const file = zip.file('xl/styles.xml');
  if (!file) return new Map();
  const doc = parseXml(await file.async('string'));
  const theme = await readThemeColours(zip);

  const fillsNode = tagged(doc, 'fills')[0];
  if (!fillsNode) return new Map();

  const fillColour = tagged(fillsNode, 'fill').map((fill) => {
    const pattern = tagged(fill, 'patternFill')[0];
    // `none` and `gray125` are Excel's two default fills: no colour of their own.
    if (!pattern || pattern.getAttribute('patternType') === 'none') return null;
    const fg = tagged(pattern, 'fgColor')[0];
    if (!fg) return null;

    const rgb = fg.getAttribute('rgb');
    if (rgb) return rgb.slice(-6).toUpperCase();
    const themeIndex = fg.getAttribute('theme');
    if (themeIndex !== null) return theme[Number(themeIndex)] || null;
    const indexed = fg.getAttribute('indexed');
    if (indexed !== null) return INDEXED_PALETTE[Number(indexed)] || null;
    return null;
  });

  /*
   * Màu ghi thẳng bằng mã rgb, đúng cách bộ xuất (`lockedCellRefs`) nhận ô tô
   * cam "giữ theo mẫu": nó chỉ đọc `fgColor rgb`, không đọc màu theme. Giữ riêng
   * để bàn mapping nhận ô giữ theo mẫu y như bộ xuất, không rộng hơn.
   */
  const literalColour = tagged(fillsNode, 'fill').map((fill) => {
    const fg = tagged(fill, 'fgColor')[0];
    const rgb = fg?.getAttribute('rgb');
    return rgb ? rgb.slice(-6).toUpperCase() : null;
  });

  const cellXfs = tagged(doc, 'cellXfs')[0];
  if (!cellXfs) return new Map();
  const byStyle = new Map();
  byStyle.literal = new Map();
  tagged(cellXfs, 'xf').forEach((xf, index) => {
    const fillId = Number(xf.getAttribute('fillId') || 0);
    const colour = fillColour[fillId];
    if (colour) byStyle.set(index, colour);
    if (literalColour[fillId]) byStyle.literal.set(index, literalColour[fillId]);
  });
  return byStyle;
}

/**
 * styleId → cạnh nào của ô ấy có kẻ viền, dạng `{l, r, t, b}`.
 *
 * Người làm mẫu **vẽ khung** để chừa chỗ dán ảnh — khung ấy không phải ô gộp
 * (đo trên `SPEC_TEMPLATE.xlsx`: `MASTER_TEMPLATE` không có ô gộp nào), nên
 * cách duy nhất đọc được nó là theo viền. Có viền hay không là đủ; kiểu viền
 * (mảnh, đậm, nét đứt) không nói thêm điều gì về chỗ dán ảnh.
 */
async function readBorders(zip) {
  const file = zip.file('xl/styles.xml');
  if (!file) return new Map();
  const doc = parseXml(await file.async('string'));
  const bordersNode = tagged(doc, 'borders')[0];
  if (!bordersNode) return new Map();

  const co = (border, ten) => {
    const canh = tagged(border, ten)[0];
    return !!canh && !!canh.getAttribute('style');
  };
  const canhCua = tagged(bordersNode, 'border').map((border) => ({
    l: co(border, 'left'), r: co(border, 'right'), t: co(border, 'top'), b: co(border, 'bottom'),
  }));

  const cellXfs = tagged(doc, 'cellXfs')[0];
  if (!cellXfs) return new Map();
  const byStyle = new Map();
  tagged(cellXfs, 'xf').forEach((xf, index) => {
    const canh = canhCua[Number(xf.getAttribute('borderId') || 0)];
    if (canh && (canh.l || canh.r || canh.t || canh.b)) byStyle.set(index, canh);
  });
  return byStyle;
}

/*
 * Pictures placed *in* a cell, rather than floating over the grid.
 *
 * Excel's "Place in Cell" stores the picture through `xl/richData` and leaves
 * the cell holding a cached `#VALUE!` with a `vm` index. A reader that knows
 * only about drawings sees no picture and prints that error into the grid —
 * which is exactly what a Tracking sheet looked like here until this existed.
 *
 * The chain runs: cell `vm` (1-based) -> `xl/metadata.xml` valueMetadata ->
 * rich value index -> `rdrichvalue.xml` -> local image id -> `richValueRel.xml`
 * -> relationship id -> the media part.
 */
const RICHDATA_NS = 'http://schemas.microsoft.com/office/spreadsheetml/2017/richdata';

async function readRichValueMedia(zip) {
  const metadataFile = zip.file('xl/metadata.xml');
  const valuesFile = zip.file('xl/richData/rdrichvalue.xml');
  const relListFile = zip.file('xl/richData/richValueRel.xml');
  if (!metadataFile || !valuesFile || !relListFile) return new Map();

  // vm (1-based) -> rich value index
  const metadata = parseXml(await metadataFile.async('string'));
  const valueMetadata = tagged(metadata, 'valueMetadata')[0];
  const richIndexOfVm = new Map();
  if (valueMetadata) {
    tagged(valueMetadata, 'bk').forEach((bk, index) => {
      const rc = tagged(bk, 'rc')[0];
      if (rc) richIndexOfVm.set(index + 1, Number(rc.getAttribute('v')));
    });
  }
  if (!richIndexOfVm.size) return new Map();

  // rich value index -> local image id (the first <v> of the rich value)
  const values = parseXml(await valuesFile.async('string'));
  const localImageOf = tagged(values, 'rv', RICHDATA_NS)
    .map((rv) => Number(tagged(rv, 'v', RICHDATA_NS)[0]?.textContent ?? -1));

  // local image id -> relationship id -> media part
  const relList = parseXml(await relListFile.async('string'));
  const relIds = [...relList.documentElement.children]
    .map((rel) => rel.getAttributeNS(REL_NS, 'id') || rel.getAttribute('r:id'))
    .filter(Boolean);
  const rels = await readRels(zip, 'xl/richData/richValueRel.xml');

  const byVm = new Map();
  richIndexOfVm.forEach((richIndex, vm) => {
    const relId = relIds[localImageOf[richIndex]];
    const target = relId && rels.get(relId);
    if (target) byVm.set(vm, resolvePart('xl/richData/richValueRel.xml', target));
  });
  return byVm;
}

/** In-cell pictures of one sheet, in the same shape as the floating ones. */
/*
 * Đọc ảnh có thể **hoãn phần nặng nhất lại**.
 *
 * Một workbook 81MB với 130 ảnh mất hơn 90 giây chỉ để giải nén hết ảnh ra
 * blob — trong khi việc cần làm sau đó chỉ dùng đến vài chục tấm của đúng một
 * cột. Vị trí ảnh (dòng, cột, tên file) đọc được từ phần XML rất nhẹ; bytes thì
 * để dành, ai cần tấm nào thì gọi `load()` tấm ấy.
 *
 * Chế độ mặc định vẫn giải nén ngay, vì lưới Tracking hiển thị mọi ảnh.
 */
async function readInCellImages(zip, sheetDoc, mediaByVm, lazy = false) {
  if (!mediaByVm.size) return [];
  const out = [];
  for (const row of tagged(sheetDoc, 'row')) {
    const rowIndex = Number(row.getAttribute('r') || 0) - 1;
    for (const cell of tagged(row, 'c')) {
      const vm = cell.getAttribute('vm');
      if (!vm) continue;
      const path = mediaByVm.get(Number(vm));
      const part = path && zip.file(path);
      if (!part) continue;

      const ext = (path.split('.').pop() || '').toLowerCase();
      const mime = IMAGE_MIME[ext];
      const record = {
        row: rowIndex,
        col: columnIndex(cell.getAttribute('r') || 'A1'),
        name: path.split('/').pop(),
        ext,
        renderable: !!mime,
        inCell: true,
        url: '',
        bytes: part?._data?.uncompressedSize ?? 0,
      };
      if (mime && lazy) {
        record.load = async () => {
          if (record.blob) return record;
          record.blob = new Blob([await part.async('arraybuffer')], { type: mime });
          record.url = URL.createObjectURL(record.blob);
          return record;
        };
      } else if (mime) {
        const blob = new Blob([await part.async('arraybuffer')], { type: mime });
        record.url = URL.createObjectURL(blob);
        record.blob = blob;
      }
      out.push(record);
    }
  }
  return out;
}

async function readDateStyles(zip) {
  const file = zip.file('xl/styles.xml');
  if (!file) return new Set();
  const doc = parseXml(await file.async('string'));

  const customDate = new Set();
  tagged(doc, 'numFmt').forEach((fmt) => {
    const code = (fmt.getAttribute('formatCode') || '').toLowerCase();
    // Strip quoted literals and colour tokens before looking for date letters.
    const bare = code.replace(/"[^"]*"/g, '').replace(/\[[^\]]*\]/g, '');
    if (/[dmy]/.test(bare) && !/[#0]/.test(bare)) customDate.add(Number(fmt.getAttribute('numFmtId')));
  });

  const cellXfs = tagged(doc, 'cellXfs')[0];
  if (!cellXfs) return new Set();
  const dateStyles = new Set();
  tagged(cellXfs, 'xf').forEach((xf, index) => {
    const id = Number(xf.getAttribute('numFmtId') || 0);
    if (BUILTIN_DATE_FORMATS.has(id) || customDate.has(id)) dateStyles.add(index);
  });
  return dateStyles;
}

function serialToDate(serial) {
  const value = Number(serial);
  if (!Number.isFinite(value) || value <= 0) return null;
  // Excel's epoch is 1899-12-30 (its 1900 leap-year bug included).
  const ms = Math.round((value - 25569) * 86400000);
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return null;
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(date.getUTCDate())}/${pad(date.getUTCMonth() + 1)}/${date.getUTCFullYear()}`;
}

/** Ô mang ảnh trong ô, cho những chỗ chỉ đọc được chữ (lưới, đối chiếu, xuất CSV). */
export const IN_CELL_IMAGE_CAPTION = 'Ảnh trong ô — mở bằng Excel để xem / In-cell image — open in Excel to view';

function cellText(cell, sharedStrings, dateStyles) {
  const type = cell.getAttribute('t');
  if (type === 'inlineStr') {
    const is = tagged(cell, 'is')[0];
    return is ? tagged(is, 't').map((t) => t.textContent).join('') : '';
  }
  const value = tagged(cell, 'v')[0];
  if (!value) return '';
  if (type === 's') return sharedStrings[Number(value.textContent)] ?? '';
  /*
   * Ô ảnh-trong-ô (Place in Cell): Excel ghi `t="e"` + `#VALUE!` và giữ ảnh ở
   * `vm`. Bộ đọc nào không hiểu richData sẽ hiện "#VALUE!" như một ô lỗi — đọc
   * lên tưởng hồ sơ hỏng. Ti-MAT nói thẳng ô ấy là ảnh (1.3.4).
   */
  if (type === 'e' && cell.getAttribute('vm') && (value.textContent || '').includes('#VALUE!')) return IN_CELL_IMAGE_CAPTION;
  if (type === 'str' || type === 'e') return value.textContent ?? '';

  const styleIndex = Number(cell.getAttribute('s') || -1);
  if (dateStyles.has(styleIndex)) {
    const formatted = serialToDate(value.textContent);
    if (formatted) return formatted;
  }
  return value.textContent ?? '';
}

/*
 * Excel column widths are in "characters"; rows are in points. Convert both to
 * CSS pixels so the grid opens at the same proportions as the file.
 */
const DEFAULT_COL_WIDTH = 8.43;
const DEFAULT_ROW_HEIGHT = 15;

export function colWidthToPx(width) {
  return Math.round((Number(width) || DEFAULT_COL_WIDTH) * 7 + 5);
}

export function rowHeightToPx(points) {
  return Math.round((Number(points) || DEFAULT_ROW_HEIGHT) * (96 / 72));
}

/** Per-column widths declared in `<cols>`, expanded to individual indexes. */
function readColumnWidths(doc) {
  const widths = new Map();
  tagged(doc, 'col').forEach((col) => {
    const min = Number(col.getAttribute('min') || 1);
    const max = Number(col.getAttribute('max') || min);
    const width = Number(col.getAttribute('width'));
    if (!width) return;
    // A single `<col>` can span a huge range; only keep a sane window.
    for (let index = min; index <= Math.min(max, min + 200); index += 1) {
      widths.set(index - 1, colWidthToPx(width));
    }
  });
  const sheetFormat = tagged(doc, 'sheetFormatPr')[0];
  const defaultWidth = colWidthToPx(sheetFormat?.getAttribute('defaultColWidth'));
  const defaultHeight = rowHeightToPx(sheetFormat?.getAttribute('defaultRowHeight'));
  return { widths, defaultWidth, defaultHeight };
}

/** Excel stores a merged value once; every cell of the range shows it. */
function applyMerges(rows, merges) {
  merges.forEach(({ startRow, endRow, startCol, endCol }) => {
    const value = rows[startRow]?.[startCol];
    if (!value) return;
    for (let r = startRow; r <= endRow; r += 1) {
      if (!rows[r]) rows[r] = [];
      for (let c = startCol; c <= endCol; c += 1) {
        if (!rows[r][c]) rows[r][c] = value;
      }
    }
  });
}

/**
 * Pull every picture on a sheet and note the cell it starts on.
 *
 * Both anchor kinds carry a `<from>` cell, which is what ties a picture to the
 * material row it illustrates.
 */
async function readSheetImages(zip, sheetPath, lazy = false) {
  const sheetRels = await readRels(zip, sheetPath);
  const doc = parseXml(await zip.file(sheetPath).async('string'));
  const drawingTag = tagged(doc, 'drawing')[0];
  if (!drawingTag) return [];
  const relId = drawingTag.getAttributeNS(REL_NS, 'id') || drawingTag.getAttribute('r:id');
  const target = sheetRels.get(relId);
  if (!target) return [];

  const drawingPath = resolvePart(sheetPath, target);
  const drawingFile = zip.file(drawingPath);
  if (!drawingFile) return [];
  const drawing = parseXml(await drawingFile.async('string'));
  const drawingRels = await readRels(zip, drawingPath);

  const images = [];
  const anchors = [
    ...tagged(drawing, 'twoCellAnchor', XDR_NS),
    ...tagged(drawing, 'oneCellAnchor', XDR_NS),
  ];

  for (const anchor of anchors) {
    const from = tagged(anchor, 'from', XDR_NS)[0];
    const blip = tagged(anchor, 'blip', A_NS)[0];
    if (!from || !blip) continue;
    const embed = blip.getAttributeNS(REL_NS, 'embed') || blip.getAttribute('r:embed');
    const mediaTarget = drawingRels.get(embed);
    if (!mediaTarget) continue;

    const mediaPath = resolvePart(drawingPath, mediaTarget);
    const mediaFile = zip.file(mediaPath);
    if (!mediaFile) continue;

    const ext = mediaPath.split('.').pop().toLowerCase();
    const row = Number(tagged(from, 'row', XDR_NS)[0]?.textContent ?? -1);
    const col = Number(tagged(from, 'col', XDR_NS)[0]?.textContent ?? -1);
    if (row < 0 || col < 0) continue;

    const mime = IMAGE_MIME[ext];
    /* Cỡ byte đọc sẵn trong mục lục gói — biết trước mà không phải giải nén. */
    const record = {
      row, col, name: mediaPath.split('/').pop(), ext, renderable: !!mime, url: '',
      bytes: mediaFile?._data?.uncompressedSize ?? 0,
    };
    if (mime && lazy) {
      record.load = async () => {
        if (record.blob) return record;
        record.blob = new Blob([await mediaFile.async('arraybuffer')], { type: mime });
        record.url = URL.createObjectURL(record.blob);
        return record;
      };
    } else if (mime) {
      const blob = new Blob([await mediaFile.async('arraybuffer')], { type: mime });
      record.url = URL.createObjectURL(blob);
      record.blob = blob;
    }
    images.push(record);
  }

  return images;
}

/**
 * Read a workbook.
 *
 * @param {ArrayBuffer} buffer
 * @returns {Promise<{sheets: Array<{name, rows, images, merges}>, imageCount, unreadableImages}>}
 */
/*
 * Sheet nào của Tracking **không đọc** (user 28/10: "khi import file thì theo
 * nguyên tắc sẽ không hiển thị những sheet ẩn. Chỉ hiện đúng nội dung người
 * dùng chọn trước & để giảm tải dữ liệu đầu vào").
 *
 * Bỏ sheet Excel đặt ẩn (`hidden` / `veryHidden` — Tracking 28/10 có 9/11 sheet
 * như vậy: bảng tra của macro, không phải dữ liệu đệ trình) và sheet người
 * dùng đã ẩn trong Ti-MAT. Sheet đang chọn thì luôn đọc, kể cả khi bị ẩn.
 *
 * Chỉ dùng cho Tracking. Form master giữ nguyên mọi sheet: sheet ẩn của form có
 * thể là danh sách mà ô của form tra tới, và bộ xuất nhân bản chính file ấy.
 */
export function trackingSheetFilter({ selected = '', userHidden = [] } = {}) {
  const mine = new Set(userHidden);
  return (name, state) => name !== selected && (state !== 'visible' || mine.has(name));
}

/*
 * Chọn sheet để đọc. Excel bắt buộc mỗi file có ít nhất một sheet hiện, nên
 * nếu bộ lọc bỏ hết thì quay về các sheet hiện — không bao giờ trả về rỗng vì
 * người dùng lỡ ẩn đúng sheet cuối cùng.
 */
function pickSheetsToRead(entries, skipSheet) {
  if (!skipSheet) return { read: entries, skipped: [] };
  let read = entries.filter((entry) => !skipSheet(entry.name, entry.state));
  if (!read.length) read = entries.filter((entry) => entry.state === 'visible');
  const kept = new Set(read);
  return {
    read,
    skipped: entries.filter((entry) => !kept.has(entry)).map(({ name, state }) => ({ name, state })),
  };
}

export async function readWorkbook(buffer, fileName = '', { lazyImages = false, skipSheet = null } = {}) {
  if (DELIMITED_EXTENSIONS.test(String(fileName || ''))) return readDelimitedWorkbook(buffer, fileName);
  if (BINARY_EXTENSIONS.test(String(fileName || ''))) return readBinaryWorkbook(buffer, skipSheet);

  const zip = await JSZip.loadAsync(buffer);

  const workbookFile = zip.file('xl/workbook.xml');
  if (!workbookFile) {
    // A .xlsb is a zip too, so a missing workbook.xml is worth naming precisely.
    throw new Error(zip.file('xl/workbook.bin')
      ? 'File .xlsb (nhị phân) — lưu lại thành .xlsx để giữ ảnh và định dạng.'
      : 'Không phải workbook OOXML hợp lệ (thiếu xl/workbook.xml).');
  }
  const workbook = parseXml(await workbookFile.async('string'));
  const workbookRels = await readRels(zip, 'xl/workbook.xml');

  let sharedStrings = [];
  const sharedFile = zip.file('xl/sharedStrings.xml');
  if (sharedFile) {
    const doc = parseXml(await sharedFile.async('string'));
    sharedStrings = tagged(doc, 'si').map(sharedStringText);
  }
  const dateStyles = await readDateStyles(zip);
  const fillColours = await readFillColours(zip);
  const borderStyles = await readBorders(zip);
  const richValueMedia = await readRichValueMedia(zip);

  const sheets = [];
  let imageCount = 0;
  let unreadableImages = 0;

  const entries = tagged(workbook, 'sheet').map((node) => ({
    node,
    name: node.getAttribute('name'),
    state: node.getAttribute('state') || 'visible',
  }));
  const { read, skipped } = pickSheetsToRead(entries, skipSheet);

  for (const { node: sheet, name } of read) {
    const relId = sheet.getAttributeNS(REL_NS, 'id') || sheet.getAttribute('r:id');
    const target = workbookRels.get(relId);
    if (!target) continue;
    const partPath = resolvePart('xl/workbook.xml', target);
    const part = zip.file(partPath);
    if (!part) continue;

    const doc = parseXml(await part.async('string'));
    const { widths, defaultWidth, defaultHeight } = readColumnWidths(doc);
    const rowHeights = new Map();
    /*
     * Dòng bị ẩn là **thông tin**, không phải chuyện trình bày.
     *
     * Mẫu SPEC của VLHT ẩn đúng dòng đổ ảnh phụ (cao 300pt), mẫu FUR để hiện —
     * đó là toàn bộ khác biệt giữa hai bộ. Không đọc cờ này thì Ti-MAT không
     * phân biệt được hai mẫu, vì chữ trong chúng giống hệt nhau.
     */
    const hiddenRows = new Set();
    const fills = new Map();
    /* Màu ghi thẳng bằng rgb — chỉ để nhận ô "giữ theo mẫu" đúng như bộ xuất. */
    const literalFills = new Map();
    /* Viền của từng ô — để đọc ra khung người làm mẫu vẽ chừa chỗ dán ảnh. */
    const borders = new Map();
    /* Ô công thức: ghi đè là mất đường tự tra, nên bên dùng phải biết để tránh. */
    const formulas = new Set();
    const rows = [];
    for (const row of tagged(doc, 'row')) {
      const height = row.getAttribute('ht');
      if (height) rowHeights.set(Number(row.getAttribute('r')) - 1, rowHeightToPx(height));
      if (row.getAttribute('hidden') === '1') hiddenRows.add(Number(row.getAttribute('r')) - 1);
      const cells = [];
      const rowNumber = Number(row.getAttribute('r') || rows.length + 1) - 1;
      for (const cell of tagged(row, 'c')) {
        const ref = cell.getAttribute('r');
        const index = ref ? columnIndex(ref) : cells.length;
        while (cells.length < index) cells.push('');
        /*
         * A cell carrying an in-cell picture caches `#VALUE!` for readers that
         * cannot resolve it. Ti-MAT can, so the picture is the cell's content
         * and that cached error has no business appearing in the grid.
         */
        const holdsPicture = cell.getAttribute('vm') && richValueMedia.has(Number(cell.getAttribute('vm')));
        cells[index] = holdsPicture ? '' : cellText(cell, sharedStrings, dateStyles).trim();
        if (cell.firstChild?.nodeName === 'f') formulas.add(`${rowNumber}:${index}`);

        const colour = fillColours.get(Number(cell.getAttribute('s') || 0));
        if (colour) fills.set(`${rowNumber}:${index}`, colour);
        const literal = fillColours.literal?.get(Number(cell.getAttribute('s') || 0));
        if (literal) literalFills.set(`${rowNumber}:${index}`, literal);
        const canh = borderStyles.get(Number(cell.getAttribute('s') || 0));
        if (canh) borders.set(`${rowNumber}:${index}`, canh);
      }
      // `r` is 1-based and may skip rows entirely; keep the gaps.
      const at = rowNumber;
      while (rows.length < at) rows.push([]);
      rows[at] = cells;
    }

    const merges = tagged(doc, 'mergeCell').map((merge) => {
      const [a, b] = merge.getAttribute('ref').split(':');
      return {
        startRow: rowIndex(a), endRow: rowIndex(b), startCol: columnIndex(a), endCol: columnIndex(b),
      };
    });
    applyMerges(rows, merges);

    const images = [
      ...await readSheetImages(zip, partPath, lazyImages),
      ...await readInCellImages(zip, doc, richValueMedia, lazyImages),
    ];
    imageCount += images.filter((image) => image.renderable).length;
    unreadableImages += images.filter((image) => !image.renderable).length;

    sheets.push({
      name, rows, merges, images, widths, rowHeights, hiddenRows, defaultWidth, defaultHeight, fills, literalFills, borders, formulas,
    });
  }

  if (!sheets.length) throw new Error('Workbook không có sheet nào đọc được.');
  return { sheets, imageCount, unreadableImages, skippedSheets: skipped };
}


/*
 * `.xls` (BIFF8) and `.xlsb` decoded through SheetJS.
 *
 * Only values come across. These formats store pictures in structures SheetJS
 * does not expose, and column widths do not survive either, so the sheets come
 * back with empty `images` and no geometry — and `imagesUnsupported` set, so
 * the UI can say why the picture count is zero instead of implying the source
 * had none.
 */
async function readBinaryWorkbook(buffer, skipSheet = null) {
  /*
   * The ESM entry by path, not the bare specifier. SheetJS newer than 0.18.5
   * is not on the npm registry (it ships from cdn.sheetjs.com), and 0.18.5
   * cannot read this project's .xlsb at all - it throws "Bad SerAr: 255" on
   * the workbook's defined names. Naming the file keeps the bundler off the
   * CommonJS build and its interop wrapper.
   */
  const XLSX = await import('xlsx/xlsx.mjs');
  const book = XLSX.read(buffer, { type: 'array', cellDates: true, cellNF: true });

  /* SheetJS ghi trạng thái ẩn ở `Workbook.Sheets[i].Hidden`: 1 = hidden, 2 = veryHidden. */
  const STATE = ['visible', 'hidden', 'veryHidden'];
  const entries = book.SheetNames.map((name, at) => ({ name, state: STATE[book.Workbook?.Sheets?.[at]?.Hidden || 0] || 'visible' }));
  const { read, skipped } = pickSheetsToRead(entries, skipSheet);

  const sheets = read.map(({ name }) => {
    const sheet = book.Sheets[name] || {};
    const rows = XLSX.utils.sheet_to_json(sheet, {
      header: 1, raw: false, defval: '', blankrows: true,
    }).map((row) => row.map((cell) => (cell === null || cell === undefined ? '' : String(cell))));

    const merges = (sheet['!merges'] || []).map((m) => ({
      top: m.s.r, left: m.s.c, bottom: m.e.r, right: m.e.c,
    }));
    // Merged cells repeat their value in this reader too, so the grid reads the
    // same way it does for an .xlsx.
    merges.forEach(({ top, left, bottom, right }) => {
      const value = rows[top]?.[left] ?? '';
      if (!value) return;
      for (let r = top; r <= bottom; r += 1) {
        for (let c = left; c <= right; c += 1) {
          if (!rows[r]) rows[r] = [];
          if (!rows[r][c]) rows[r][c] = value;
        }
      }
    });

    return { name, rows, images: [], merges, widths: new Map(), heights: new Map(), fills: new Map(), literalFills: new Map(), borders: new Map() };
  });

  return { sheets, imageCount: 0, unreadableImages: 0, imagesUnsupported: true, skippedSheets: skipped };
}

/*
 * CSV / TSV, trả về đúng hình một workbook một sheet.
 *
 * Chỉ có chữ. Không ảnh (`imagesUnsupported`, như .xls), không màu tiêu đề —
 * nên bốn vùng rơi về luật đoán theo tên cột — và không ô gộp, nên ô Excel
 * từng gộp chỉ còn chữ ở ô đầu. `source` ghi lại bảng mã và dấu phân cách đã
 * dùng, kèm cờ nào là đoán, để màn hình Tracking nói ra.
 */
function readDelimitedWorkbook(buffer, fileName) {
  const table = readDelimited(buffer, fileName);
  const base = String(fileName || '').split(/[\\/]/).pop().replace(/\.[^.]+$/, '');
  return {
    sheets: [{
      name: base || 'CSV',
      rows: table.rows,
      merges: [],
      images: [],
      widths: autoWidths(table.rows),
      rowHeights: new Map(),
      hiddenRows: new Set(),
      formulas: new Set(),
      defaultWidth: colWidthToPx(),
      defaultHeight: rowHeightToPx(),
      fills: new Map(),
      literalFills: new Map(),
      borders: new Map(),
    }],
    imageCount: 0,
    unreadableImages: 0,
    imagesUnsupported: true,
    source: {
      format: /\.(tsv|tab)$/i.test(String(fileName || '')) ? 'tsv' : 'csv',
      encoding: table.encoding,
      encodingGuessed: table.encodingGuessed,
      delimiter: table.delimiter,
      delimiterGuessed: table.delimiterGuessed,
      notes: table.notes,
    },
  };
}

/* CSV không mang độ rộng cột; ước theo dòng chữ dài nhất để lưới đọc được mà không phải kéo tay từng cột. */
function autoWidths(rows) {
  const longest = [];
  rows.slice(0, 300).forEach((row) => row.forEach((cell, col) => {
    const line = Math.max(0, ...String(cell || '').split('\n').map((part) => part.length));
    longest[col] = Math.max(longest[col] || 0, line);
  }));
  const widths = new Map();
  longest.forEach((chars, col) => widths.set(col, Math.min(320, Math.max(48, chars * 7 + 16))));
  return widths;
}

/** Release the object URLs a workbook handed out. */
export function releaseWorkbook(workbook) {
  workbook?.sheets?.forEach((sheet) => {
    sheet.images?.forEach((image) => { if (image.url) URL.revokeObjectURL(image.url); });
  });
}

/*
 * Which workbook formats Ti-MAT can open.
 *
 * `.xlsx` `.xlsm` `.xltx` `.xltm` are the same OOXML package, so the reader
 * below handles them directly and keeps column widths, row heights and
 * embedded pictures. `.xls` and `.xlsb` are binary formats — a separate
 * decoder reads their values, but neither carries pictures through, which the
 * caller has to say out loud rather than quietly deliver a workbook with the
 * photos missing.
 */
const OOXML_EXTENSIONS = /\.(xlsx|xlsm|xltx|xltm)$/i;
const BINARY_EXTENSIONS = /\.(xls|xlsb)$/i;
/* Bảng chữ thuần: chỉ có giá trị, không định dạng, không ảnh. */
const DELIMITED_EXTENSIONS = /\.(csv|tsv|tab)$/i;

/*
 * The header row's fill colours, indexed by column.
 *
 * This is how the Tracking sheet declares its own zones — orange, red, green,
 * blue across the header — so it is read straight from the file rather than
 * inferred from wording.
 */
export function headerColours(sheet, headerRow) {
  const fills = sheet?.fills;
  if (!fills?.size) return null;
  const out = [];
  fills.forEach((colour, key) => {
    const [row, col] = key.split(':').map(Number);
    if (row === headerRow) out[col] = colour;
  });
  return out.length ? out : null;
}

/*
 * Băng-rôn phía trên dòng tiêu đề: những ô gộp mang chữ.
 *
 * Tracking đặt tên vùng lên đó — "ORIGINAL SPECIFICATION" trùm các cột đề bài,
 * "TTT SUBMIT" trùm các cột đệ trình. Chữ ấy là lời của chính người lập bảng,
 * nên được đọc trước màu (quyết định 12/09: màu chỉ để người dùng nhận ra).
 */
export function bannersAbove(sheet, headerRow) {
  return (sheet?.merges || [])
    .map((m) => ({ r0: m.startRow ?? m.top, r1: m.endRow ?? m.bottom, c0: m.startCol ?? m.left, c1: m.endCol ?? m.right }))
    .filter((m) => m.r1 < headerRow && m.c1 > m.c0)
    .map((m) => ({ start: m.c0, end: m.c1, row: m.r0, text: String(sheet.rows?.[m.r0]?.[m.c0] || '').trim() }))
    .filter((b) => b.text)
    .sort((a, b) => a.start - b.start);
}

export function isReadableWorkbook(fileName) {
  const name = String(fileName || '');
  return OOXML_EXTENSIONS.test(name) || BINARY_EXTENSIONS.test(name) || DELIMITED_EXTENSIONS.test(name);
}

/** True when the format carries formatting and pictures, not just values. */
export function isRichWorkbook(fileName) {
  return OOXML_EXTENSIONS.test(String(fileName || ''));
}

export function workbookFormatNote(fileName, workbook = null) {
  if (isRichWorkbook(fileName)) return '';
  if (DELIMITED_EXTENSIONS.test(String(fileName || ''))) {
    const source = workbook?.source;
    const how = source
      ? `Đọc bằng bảng mã ${source.encoding}${source.encodingGuessed ? ' (Ti-MAT đoán)' : ''}, `
        + `phân cách bằng ${delimiterLabel(source.delimiter)}${source.delimiterGuessed ? ' (Ti-MAT đoán)' : ''}. `
      : '';
    return `${how}CSV/TSV chỉ mang chữ: không có ảnh, màu tiêu đề hay ô gộp. `
      + 'Bốn vùng vì thế được đoán theo tên cột chứ không theo màu — kiểm lại ranh giới vùng trước khi xuất.'
      + (source?.notes?.length ? ` ${source.notes.join(' ')}` : '');
  }
  if (BINARY_EXTENSIONS.test(String(fileName || ''))) {
    return 'Định dạng nhị phân: Ti-MAT đọc được chữ và số, nhưng ảnh nhúng và độ rộng cột thì không. '
      + 'Lưu lại thành .xlsx nếu hồ sơ cần ảnh trong Tracking.';
  }
  return 'Định dạng này Ti-MAT chưa đọc được.';
}

/** Score a row on how much it looks like a header: many short, non-numeric, distinct labels. */
function headerScore(row) {
  const filled = row.filter((cell) => cell && cell.length);
  if (filled.length < 3) return 0;
  const texty = filled.filter((cell) => cell.length <= 60 && !/^-?\d+([.,]\d+)?$/.test(cell));
  return texty.length + new Set(texty.map((c) => c.toLowerCase())).size / 2;
}

/** Best-guess header row so the user starts from something sensible, then can override. */
export function guessHeaderRow(rows) {
  let best = 0;
  let bestScore = 0;
  rows.slice(0, 30).forEach((row, index) => {
    const score = headerScore(row);
    if (score > bestScore) {
      bestScore = score;
      best = index;
    }
  });
  return best;
}

/**
 * The sheet a user most likely means: the one with the most data below its
 * header. A workbook's first sheet is often a blank template.
 */
export function pickDataSheet(sheets) {
  let best = sheets[0];
  let bestRows = -1;
  sheets.forEach((sheet) => {
    const header = guessHeaderRow(sheet.rows);
    const count = dataRows(sheet.rows, header).length;
    if (count > bestRows) {
      bestRows = count;
      best = sheet;
    }
  });
  return best;
}

/*
 * Vùng **thật sự dùng** của một sheet: dòng / cột cuối có chữ hoặc có ảnh.
 *
 * Một ô chỉ có viền, màu hay công thức ra rỗng vẫn là một `<c>` trong XML, nên
 * mảng `rows` kéo dài tới đó. Tracking "Master UPdate" 28/10 khai A1:DT2418
 * (124 cột × 2.418 dòng) nhưng chữ chỉ nằm trong A:AJ, tới dòng 107. Coi cả
 * phần định dạng ấy là cột thì màn hình Trích lọc dựng 36 nghìn ô, mỗi danh
 * sách chọn cột dài 124 mục mà 88 mục rỗng — chậm và rối, không thêm gì.
 *
 * Chỉ cắt **phần rìa**: cột trống nằm giữa hai cột có chữ vẫn giữ nguyên, vì
 * chỉ số cột là địa chỉ mà mapping, ghim và sửa ô đã lưu đều trỏ vào.
 * `declaredRows` / `declaredCols` giữ lại cỡ khai báo để màn hình nói ra đã
 * bỏ bao nhiêu (bất biến 16: không giấu con số).
 */
export function usedExtent(rows = [], images = []) {
  let lastRow = -1;
  let lastCol = -1;
  let declaredCols = 0;
  rows.forEach((row, r) => {
    if (!row) return;
    declaredCols = Math.max(declaredCols, row.length);
    for (let c = row.length - 1; c >= 0; c -= 1) {
      if (String(row[c] ?? '').trim()) {
        lastRow = r;
        lastCol = Math.max(lastCol, c);
        break;
      }
    }
  });
  images.forEach((image) => {
    lastRow = Math.max(lastRow, Number(image.row) || 0);
    lastCol = Math.max(lastCol, Number(image.col) || 0);
  });
  return {
    rows: lastRow + 1,
    cols: lastCol + 1,
    declaredRows: rows.length,
    declaredCols: Math.max(declaredCols, lastCol + 1),
  };
}

/*
 * Tên mặc định Excel / Power Query đặt cho cột của một bảng (Table) khi nguồn
 * không có tiêu đề: "Column1", "Column2"… (bản tiếng Việt: "Cột1"). Chữ ấy
 * chỉ là số thứ tự, không nói cột chứa gì.
 */
const GENERIC_HEADER = /^(column|cột)\s?\d+$/i;

export function isGenericHeader(text) {
  return GENERIC_HEADER.test(String(text ?? '').trim());
}

/* Tiêu đề thật ở mấy dòng ngay trên — dòng gần nhất thắng. */
const LABEL_ROWS_ABOVE = 3;

/*
 * Chữ không làm được tên cột: số trần và mã lỗi Excel. Bản 1.3.37 lấy "0" ở
 * dòng 10 làm tên cột B — một ô công thức ra số không, không phải tiêu đề.
 */
const NOT_A_LABEL = /^(-?\d+([.,]\d+)?|#(REF!|N\/A|VALUE!|DIV\/0!|NAME\?|NULL!|NUM!|SPILL!|CALC!))$/i;

function labelAbove(rows, headerRow, index) {
  for (let r = headerRow - 1; r >= Math.max(0, headerRow - LABEL_ROWS_ABOVE); r -= 1) {
    const text = String(rows[r]?.[index] ?? '').trim();
    if (text && !isGenericHeader(text) && !NOT_A_LABEL.test(text)) return { text, row: r };
  }
  return null;
}

/**
 * Columns of a sheet, labelled from the chosen header row.
 *
 * Ô tiêu đề mang tên mặc định "ColumnN" lấy tên ở dòng ngay trên (Tracking 28/10:
 * dòng 11 là đầu bảng Power Query ghi Column1…Column36, tên thật nằm ở dòng
 * 9–10). Chỉ ô **tên mặc định** mới đi tìm — ô tiêu đề trống thật giữ là ô
 * trống, vì chữ phía trên nó thường là băng-rôn nhóm ("THÔNG TIN ĐỆ TRÌNH"),
 * và đem băng-rôn làm tên cột là để cột ấy giành vai của cột khác.
 * Không tìm được tên thì cột vẫn hiện "ColumnN" như Excel, nhưng `blank`.
 */
export function sheetColumns(rows, headerRow, images = []) {
  const header = rows[headerRow] || [];
  const width = usedExtent(rows, images).cols;
  return Array.from({ length: width }, (_, index) => {
    const own = String(header[index] ?? '').trim();
    if (!isGenericHeader(own)) {
      return { index, label: own || `Cột ${index + 1}`, blank: !own };
    }
    const above = labelAbove(rows, headerRow, index);
    return above
      ? { index, label: above.text, blank: false, labelRow: above.row, fileLabel: own }
      : { index, label: own, blank: true, fileLabel: own };
  });
}

/**
 * Data rows below the header, keeping each row's real sheet index so anchored
 * pictures can be matched back to the row they belong to.
 */
export function dataRows(rows, headerRow) {
  const out = [];
  rows.forEach((row, index) => {
    if (index <= headerRow) return;
    if (!row.some((cell) => cell && cell.length)) return;
    out.push({ sheetRow: index, cells: row });
  });
  return out;
}

/**
 * Apply the user's cell corrections on top of the file's values.
 *
 * Corrections live in the project, never in the uploaded workbook: the source
 * file stays exactly as the user handed it over, and every downstream step
 * (records, mapping, form comparison) sees the corrected value.
 */
export function withEdits(rows, edits) {
  if (!edits || !Object.keys(edits).length) return rows;
  const next = rows.map((row) => row.slice());
  Object.entries(edits).forEach(([ref, value]) => {
    const [row, col] = ref.split(':').map(Number);
    if (!Number.isFinite(row) || !Number.isFinite(col)) return;
    while (next.length <= row) next.push([]);
    while (next[row].length <= col) next[row].push('');
    next[row][col] = value;
  });
  return next;
}

/** Pictures grouped by sheet row, then by column. */
export function imagesByCell(images = []) {
  const map = new Map();
  images.forEach((image) => {
    if (!image.renderable) return;
    if (!map.has(image.row)) map.set(image.row, new Map());
    const columns = map.get(image.row);
    if (!columns.has(image.col)) columns.set(image.col, []);
    columns.get(image.col).push(image);
  });
  return map;
}
