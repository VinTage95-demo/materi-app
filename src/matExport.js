import JSZip from 'jszip';
import {
  matchFormRow, buildAnswer, formValue, contractorEvaluation, evaluationCell, NA, LOCKED_FILLS,
} from './matForm.js';
import { normalize } from './tracking.js';
import { columnIndex } from './xlsx.js';
import { resolveRow, isDeviation, splitConclusion, requirementOf, specRowFor } from './matEvaluation.js';
import { styleBook, styleOf, setStyle, RED_RGB } from './xlsxStyles.js';
import { checkWorkbookZip, dropDeadRels } from './xlsxCheck.js';
import {
  escapeXml, readGeometry, naturalSize, fitInside, pictureAnchor, anchorsForCell, anchorsForPane,
  imageFingerprint, createMediaStore, createRichImageStore, writeInCellImage,
  IN_CELL_IMAGE_VALUE, PART_OPTIONS, IMAGE_CONTENT_TYPES, EMU_PER_PX, EMU_PER_POINT, CELL_PADDING_EMU,
  RICH_DATA_CONTENT_TYPES, RICH_DATA_WORKBOOK_RELS,
} from './xlsxDraw.js';

/* Dời sang xlsxDraw.js; mở lại ở đây để slotExport.js nhập như cũ. */
export { escapeXml, IN_CELL_IMAGE_VALUE, PART_OPTIONS };

const WARN_RGB = 'FF9C0006';
/* Cam: đề bài đọc theo Spec gốc, khác chữ cột hợp đồng trong Tracking (1.3.13). */
const SPEC_RGB = 'FFC55A11';

/*
 * Export every material into the project's own MAT form.
 *
 * The template is the form the user uploaded at Input, not a bundled copy, so
 * the delivered file keeps that project's layout, logo, print setup and
 * wording. The template sheet is cloned once per material — one sheet per
 * material code, named after the code — and each clone is filled with the
 * contract requirement, the contractor's submission and the observed verdict.
 *
 * Cloning a sheet in OOXML means more than copying its XML: every clone needs
 * its own relationships, its own drawing part, and a table with a unique id and
 * name, or Excel rejects the workbook. `calcChain.xml` is dropped because its
 * cached cell order no longer matches; Excel rebuilds it on open.
 */

const SHEET_NAME_LIMIT = 31;
const INVALID_SHEET_CHARS = /[\\/?*[\]:]/g;


function quoteSheetFormulaName(value) {
  return `'${String(value || 'MAT').replaceAll("'", "''")}'`;
}

function lastRowFromRef(ref) {
  return String(ref || '')
    .split(/[,:]/)
    .reduce((max, part) => {
      const hit = /\$?[A-Z]+\$?(\d+)/i.exec(part);
      return hit ? Math.max(max, Number(hit[1])) : max;
    }, 0);
}

export function lastUsedRowInSheet(sheetXml) {
  let last = 1;
  const dim = /<dimension[^>]*\sref="([^"]+)"/.exec(sheetXml);
  if (dim) last = Math.max(last, lastRowFromRef(dim[1]));
  [...sheetXml.matchAll(/<row[^>]*\sr="(\d+)"/g)].forEach((match) => { last = Math.max(last, Number(match[1])); });
  [...sheetXml.matchAll(/<c[^>]*\sr="[A-Z]+(\d+)"/g)].forEach((match) => { last = Math.max(last, Number(match[1])); });
  [...sheetXml.matchAll(/<mergeCell[^>]*\sref="([^"]+)"/g)].forEach((match) => { last = Math.max(last, lastRowFromRef(match[1])); });
  return last;
}

/*
 * Vùng in **lấy từ chính form mẫu**, không do bộ xuất tự nghĩ ra.
 *
 * Form mẫu đã khai `_xlnm.Print_Area` của nó — `MAT!$A$1:$F$45` — gồm cả dải
 * ảnh đối chiếu bên dưới bảng. Đó là câu trả lời của người dựng form, nên bộ
 * xuất chỉ việc mang sang: cột giữ y nguyên, chỉ dòng cuối được nới ra nếu
 * sheet của một mã nào đó dài hơn form mẫu.
 *
 * Đoán thay form — kiểu "thấy có khối đối chiếu thì cho là 45 dòng" — là chỗ
 * hỏng cũ: một form mẫu 20 dòng bị ép in tới dòng 45, còn một form 60 dòng thì
 * vẫn bị cắt. Form nói bao nhiêu thì in bấy nhiêu.
 */
export function readTemplatePrintArea(workbookXml, sheetIndex) {
  const names = [...workbookXml.matchAll(/<definedName[^>]*name="_xlnm\.Print_Area"[^>]*>([\s\S]*?)<\/definedName>/g)];
  const scoped = names.find((match) => new RegExp(`localSheetId="${sheetIndex}"`).test(match[0])) || names[0];
  if (!scoped) return null;
  const ref = scoped[1].replace(/&apos;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  /* Bỏ phần tên sheet, chỉ giữ `$A$1:$F$45`. */
  const body = ref.slice(ref.lastIndexOf('!') + 1);
  const hit = /^(\$?[A-Z]+)\$?(\d+):(\$?[A-Z]+)\$?(\d+)$/i.exec(body.trim());
  if (!hit) return null;
  const col = (value) => (value.startsWith('$') ? value : `$${value}`);
  return {
    left: col(hit[1]),
    right: col(hit[3]),
    firstRow: Number(hit[2]),
    lastRow: Number(hit[4]),
  };
}

export function printAreaDefinedNames(sheetEntries, area) {
  if (!area) return '';
  return sheetEntries
    .map((entry, index) => {
      const last = Math.max(area.lastRow, Number(entry.printLastRow) || 0, area.firstRow);
      const ref = `${quoteSheetFormulaName(entry.name)}!${area.left}$${area.firstRow}:${area.right}$${last}`;
      return `<definedName name="_xlnm.Print_Area" localSheetId="${index}">${escapeXml(ref)}</definedName>`;
    })
    .join('');
}

export function replaceDefinedNames(workbookXml, definedNames) {
  const block = definedNames ? `<definedNames>${definedNames}</definedNames>` : '';
  if (/<definedNames>[\s\S]*?<\/definedNames>/.test(workbookXml)) {
    return workbookXml.replace(/<definedNames>[\s\S]*?<\/definedNames>/, block);
  }
  return workbookXml.replace('</sheets>', `</sheets>${block}`);
}

function setXmlAttr(tag, name, value) {
  const bare = tag.replace(new RegExp(`\\s${name}="[^"]*"`, 'i'), '');
  return bare.replace(/\/?>$/, ` ${name}="${value}"${bare.endsWith('/>') ? '/>' : '>'}`);
}

function ensurePrintFitsWidth(sheetXml) {
  let xml = sheetXml;
  if (/<sheetPr[\s\S]*?<\/sheetPr>/.test(xml)) {
    xml = xml.replace(/<sheetPr[\s\S]*?<\/sheetPr>/, (block) => {
      if (/<pageSetUpPr\b/.test(block)) {
        return block.replace(/<pageSetUpPr\b[^>]*\/>/, (tag) => setXmlAttr(tag, 'fitToPage', '1'));
      }
      return block.replace('</sheetPr>', '<pageSetUpPr fitToPage="1"/></sheetPr>');
    });
  } else {
    xml = xml.replace(/(<worksheet\b[^>]*>)/, '$1<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>');
  }

  if (/<pageSetup\b[^>]*\/>/.test(xml)) {
    xml = xml.replace(/<pageSetup\b[^>]*\/>/, (tag) => {
      let next = tag.replace(/\sscale="[^"]*"/i, '');
      next = setXmlAttr(next, 'fitToWidth', '1');
      next = setXmlAttr(next, 'fitToHeight', '0');
      return next;
    });
  } else {
    const setup = '<pageSetup fitToWidth="1" fitToHeight="0"/>';
    xml = /<pageMargins\b[^>]*\/>/.test(xml)
      ? xml.replace(/(<pageMargins\b[^>]*\/>)/, `$1${setup}`)
      : xml.replace('</worksheet>', `${setup}</worksheet>`);
  }
  return xml;
}

/** Excel sheet names: 31 chars, no []:*?/\ , and unique within the workbook. */
export function safeSheetName(raw, taken) {
  let base = String(raw || 'MAT').replace(INVALID_SHEET_CHARS, '-').trim().slice(0, SHEET_NAME_LIMIT) || 'MAT';
  let name = base;
  let suffix = 2;
  while (taken.has(name.toLowerCase())) {
    const tail = `~${suffix}`;
    base = base.slice(0, SHEET_NAME_LIMIT - tail.length);
    name = `${base}${tail}`;
    suffix += 1;
  }
  taken.add(name.toLowerCase());
  return name;
}

/** A readable stand-in for a sheet name when a material has no code. */
function firstWords(value) {
  return String(value || '').split(/\r?\n/)[0].trim().slice(0, 28);
}

function parseXml(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('XML trong form template không đọc được.');
  return doc;
}


export function resolvePart(base, target) {
  if (target.startsWith('/')) return target.slice(1);
  const stack = base.split('/').slice(0, -1);
  target.split('/').forEach((piece) => {
    if (piece === '.') return;
    if (piece === '..') stack.pop();
    else stack.push(piece);
  });
  return stack.join('/');
}

/**
 * Find the row that carries the four answer columns, and which column is which.
 * Works off the header wording so it adapts to a project's own form.
 */
function findFormLayout(rows) {
  const wanted = [
    ['contractRef', ['contract ref', 'muc hop dong']],
    ['requirement', ['requirements in contract', 'yeu cau theo hop dong', 'requirement']],
    ['proposal', ['contractor proposal', 'de trinh cua nha thau', 'proposal']],
    ['evaluation', ['evaluation', 'danh gia']],
  ];

  for (let index = 0; index < Math.min(rows.length, 30); index += 1) {
    const row = rows[index] || [];
    const columns = {};
    wanted.forEach(([key, needles]) => {
      const at = row.findIndex((cell) => {
        const text = normalize(cell);
        return text && needles.some((needle) => text.includes(normalize(needle)));
      });
      if (at >= 0) columns[key] = at;
    });
    if (columns.requirement !== undefined && columns.proposal !== undefined) {
      // The item label sits left of the answer columns.
      const labelColumn = row.findIndex((cell) => {
        const text = normalize(cell);
        return text && (text.includes('item') || text.includes('muc'));
      });
      return { headerRow: index, columns, labelColumn: labelColumn >= 0 ? labelColumn : 1 };
    }
  }
  return null;
}

/** Item rows of the form, paired with the Ti-MAT row whose wording they match. */
function findItemRows(rows, layout) {
  const items = [];
  for (let index = layout.headerRow + 1; index < rows.length; index += 1) {
    const label = (rows[index] || [])[layout.labelColumn] || '';
    if (!label.trim()) continue;
    items.push({ row: index, label, formRow: matchFormRow(label) });
  }
  return items;
}

export function columnLetter(index) {
  let n = index;
  let out = '';
  while (n >= 0) {
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26) - 1;
  }
  return out;
}

/** Replace a cell's body, keeping its style so the form still looks like itself. */
export function writeCell(sheetXml, ref, text) {
  const clean = String(text ?? '').trim();
  const pattern = new RegExp(`<c r="${ref}"([^>]*?)(/>|>[\\s\\S]*?</c>)`);
  const match = sheetXml.match(pattern);
  const body = clean ? `<is><t xml:space="preserve">${escapeXml(clean)}</t></is>` : '';
  const typeAttr = clean ? ' t="inlineStr"' : '';

  if (match) {
    const attrs = match[1].replace(/\s+t="[^"]*"/g, '').trimEnd();
    return sheetXml.replace(pattern, `<c r="${ref}"${attrs}${typeAttr}>${body}</c>`);
  }

  // The template may simply not have the cell; insert it in column order.
  const rowNumber = Number(ref.replace(/^[A-Z]+/, ''));
  const target = columnIndex(ref);
  const rowPattern = new RegExp(`(<row r="${rowNumber}"[^>]*>)([\\s\\S]*?)(</row>)`);
  const rowMatch = sheetXml.match(rowPattern);
  if (!rowMatch) return sheetXml;
  const cellXml = `<c r="${ref}"${typeAttr}>${body}</c>`;
  const cells = [...rowMatch[2].matchAll(/<c r="([A-Z]+)\d+"[\s\S]*?(?:\/>|<\/c>)/g)];
  const after = cells.find((cell) => columnIndex(cell[1]) > target);
  const inner = after ? rowMatch[2].replace(after[0], `${cellXml}${after[0]}`) : `${rowMatch[2]}${cellXml}`;
  return sheetXml.replace(rowPattern, `${rowMatch[1]}${inner}${rowMatch[3]}`);
}

/**
 * Chữ nhiều định dạng trong một ô (1.2.7): mỗi đoạn `{ text, rPr }`. Dùng cho
 * ô Đánh giá — thân câu một kiểu, kết luận "ĐẠT / APPROVED" in đậm.
 */
export function writeRichCell(sheetXml, ref, runs) {
  const pattern = new RegExp(`<c r="${ref}"([^>]*?)(/>|>[\\s\\S]*?</c>)`);
  const match = sheetXml.match(pattern);
  if (!match) return sheetXml;
  const body = runs.filter((r) => r.text).map((r) => `<r>${r.rPr || ''}<t xml:space="preserve">${escapeXml(r.text)}</t></r>`).join('');
  const attrs = match[1].replace(/\s+t="[^"]*"/g, '').trimEnd();
  return sheetXml.replace(pattern, `<c r="${ref}"${attrs} t="inlineStr"><is>${body}</is></c>`);
}

/*
 * "Place in Cell" images (Excel's `xl/richData` mechanism).
 *
 * A floating picture sits *over* the grid: it prints, but it is not the cell's
 * value, so sorting, filtering or a row insert can leave it behind. The
 * reference form the owner sent back uses in-cell images instead, which is why
 * the picture there travels with its row. Ti-MAT now writes the same thing.
 *
 * The cell carries a `vm` index, 1-based into `xl/metadata.xml`, which points
 * at `rdrichvalue.xml`, which points at `richValueRel.xml`, which finally names
 * the media file.
 *
 * Ô ấy phải là **ô lỗi** `t="e"` với `<v>#VALUE!</v>`, đúng như Excel tự ghi.
 *
 * Bản 1.2.x–1.3.3 ghi ô chữ (`t="inlineStr"`) kèm một câu chú thích cho những
 * bộ đọc không hiểu richData. Excel chịu được ở hồ sơ nhỏ, nhưng hồ sơ 79 sheet
 * với 195 ảnh trong ô thì báo hỏng: gỡ hẳn `rdrichvalue.xml`, sửa `workbook.xml`
 * và "Repaired Records: Cell information" (user 20/09, file `001 - MAT.xlsx`).
 * Đo được: phần richData, metadata, rels của Ti-MAT trùng khuôn Excel; chỗ khác
 * duy nhất là kiểu ô. Nên nay ghi đúng như Excel, và **bộ đọc của Ti-MAT** tự
 * hiểu ô ấy là ảnh trong ô (xem `IN_CELL_IMAGE_CAPTION` trong `xlsx.js`).
 */
const LOCKED_FILL_RGB = new Set([...LOCKED_FILLS].map((rgb) => `FF${rgb}`));

function lockedCellRefs(stylesXml, sheetXml) {
  const locked = new Set();
  if (!stylesXml) return locked;

  const fillsBlock = /<fills[^>]*>([\s\S]*?)<\/fills>/.exec(stylesXml);
  const xfsBlock = /<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/.exec(stylesXml);
  if (!fillsBlock || !xfsBlock) return locked;

  const fills = fillsBlock[1].match(/<fill>[\s\S]*?<\/fill>/g) || [];
  const lockedFills = new Set();
  fills.forEach((fill, index) => {
    const rgb = /<fgColor[^>]*rgb="([0-9A-Fa-f]{8})"/.exec(fill);
    if (rgb && LOCKED_FILL_RGB.has(rgb[1].toUpperCase())) lockedFills.add(index);
  });
  if (!lockedFills.size) return locked;

  const styleIds = new Set();
  (xfsBlock[1].match(/<xf[^>]*\/?>/g) || []).forEach((xf, index) => {
    const fillId = /fillId="(\d+)"/.exec(xf);
    if (fillId && lockedFills.has(Number(fillId[1]))) styleIds.add(index);
  });
  if (!styleIds.size) return locked;

  const cells = sheetXml.match(/<c r="[A-Z]+\d+"[^>]*(?:\/>|>)/g) || [];
  cells.forEach((cell) => {
    const style = /\ss="(\d+)"/.exec(cell);
    if (!style || !styleIds.has(Number(style[1]))) return;
    locked.add(/<c r="([A-Z]+\d+)"/.exec(cell)[1]);
  });
  return locked;
}

/*
 * The comparison block below the item table.
 *
 * The form ends with two captioned panes side by side — "PHƯƠNG ÁN THEO HỢP
 * ĐỒNG/ BOQ/ SPEC" on the left and "PHƯƠNG ÁN ĐƯỢC DUYỆT / Approved Sample" on
 * the right — each a single large merged range holding one picture.
 *
 * The block is found by its captions rather than by fixed cell references, so
 * a revision that moves it down a row still works. A form that has no such
 * captions simply yields nothing and the export behaves as it did before.
 */

const LEFT_CAPTION = ['phuong an theo hop dong', 'follow the contract'];
const RIGHT_CAPTION = ['phuong an duoc duyet', 'approved sample'];

/** Merged ranges of a sheet, as {left, top, right, bottom} in 0-based indices. */
function readMerges(sheetXml) {
  const refs = sheetXml.match(/<mergeCell ref="[^"]+"/g) || [];
  return refs.map((tag) => {
    const [from, to] = tag.slice('<mergeCell ref="'.length, -1).split(':');
    const end = to || from;
    return {
      left: columnIndex(from),
      top: Number(from.replace(/^[A-Z]+/, '')) - 1,
      right: columnIndex(end),
      bottom: Number(end.replace(/^[A-Z]+/, '')) - 1,
    };
  });
}

/**
 * Where each pane is, and which caption owns it.
 *
 * A pane is the merged range directly under a caption, starting in the same
 * column. Requiring the same starting column is what keeps the left pane from
 * claiming the right caption's box when the two sit on the same rows.
 */
function findComparisonPanes(rows, sheetXml, headerRow) {
  const merges = readMerges(sheetXml);
  const panes = [];

  const captionAt = (row, col) => {
    const text = normalize((rows[row] || [])[col] || '');
    if (!text) return null;
    if (LEFT_CAPTION.some((phrase) => text.includes(phrase))) return 'contract';
    if (RIGHT_CAPTION.some((phrase) => text.includes(phrase))) return 'approved';
    return null;
  };

  for (let row = headerRow + 1; row < rows.length; row += 1) {
    for (let col = 0; col < (rows[row] || []).length; col += 1) {
      const side = captionAt(row, col);
      if (!side) continue;
      if (panes.some((pane) => pane.side === side)) continue;

      const captionMerge = merges.find((m) => m.top === row && m.left === col);
      const captionBottom = captionMerge ? captionMerge.bottom : row;
      const pane = merges
        .filter((m) => m.left === col && m.top > captionBottom)
        .sort((a, b) => a.top - b.top)[0];
      if (pane) panes.push({ side, captionRow: row, ...pane });
    }
  }
  return panes;
}

/**
 * Chữ của một dòng form cho một mã — **đúng từng chữ bộ xuất ghi vào file**.
 *
 * 1.3.46: tách khỏi `fillSheet` để bàn mapping gọi cùng một hàm. Trước đây bàn
 * tự tính lại cho những dòng "Ti-MAT tự điền" (Mô tả chung, ảnh, cột Đánh
 * giá…) bằng dây nối, trong khi file đi theo logic dựng sẵn — màn hình nói
 * "Tempered glass", file ghi "KÍNH /GL" (đo trên 8423, GR-GL01, 02/12). Nay
 * hai nơi đọc chung một hàm nên không còn chỗ để lệch.
 *
 * Thứ tự nguồn: logic dựng sẵn < bàn mapping < người duyệt sửa tay. Bàn mapping
 * chỉ nói được về những dòng **đã có đường nối**; dòng nào chưa ai nối thì logic
 * dựng sẵn vẫn chạy — nối mapping mà thành mất dữ liệu thì thà đừng nối.
 *
 * `written` là chữ ghi vào từng ô (trước khi bộ xuất bỏ qua ô tô cam giữ theo
 * mẫu — phần ấy bên gọi tự xử, vì chỉ nó biết ô nào bị khoá).
 */
export function cellsForRow(formRow, record, {
  specText = '', specFields = {}, specRow = null, override = {}, wired = {}, embedImages = true,
  evaluationText = '', rowEvaluation = null, label = '',
} = {}) {
  /* Đề bài đi qua đúng hàm dùng chung với màn hình Form (`requirementOf`, 1.3.13). */
  const need = requirementOf(formRow, record, { specText, specFields, specRow, override, wired });
  const { tracking, combined } = buildAnswer(formRow, record, specText, specFields, specRow);
  const requirement = need.text;
  const answer = override.answer ?? wired.answer ?? combined;
  const trackingForVerdict = override.answer ?? wired.answer ?? tracking;
  const requirementImages = formRow.contractImages?.(record) || [];
  const answerImages = formRow.proposalImages?.(record) || [];
  /*
   * CONTRACT REF. holds the contract clause, not the material code. The
   * reference form carries the code once, in the Material Type caption, and
   * leaves this column "N/A" unless the contract really names a clause.
   */
  const contractRef = override.contractRef ?? wired.contractRef ?? formRow.contractRef?.(record) ?? '';
  // The picture itself fills the image row; a caption there would sit under it.
  const noteFor = (images) => (embedImages ? '' : `(${images.length} ảnh trong Tracking)`);
  const requirementCell = requirement || (requirementImages.length ? noteFor(requirementImages) : '');
  const answerCell = answer || (answerImages.length ? noteFor(answerImages) : '');
  const hasPicture = !!(embedImages && (requirementImages.length || answerImages.length));

  /*
   * EVALUATION is the contractor's sentence, repeated down the answered rows
   * exactly as the reference form does. Đánh giá theo dòng: cột NOTE nối qua bàn
   * mapping không đè câu từng dòng (chỉ sửa tay mới đè).
   */
  let evaluation;
  let evalResult = null;
  const manual = override.evaluation ?? (rowEvaluation?.mode === 'row' ? undefined : wired.evaluation);
  if (manual !== undefined) {
    evaluation = manual;
  } else if (rowEvaluation?.mode === 'row') {
    /*
     * Đánh giá theo từng dòng (quyết định 19/09): trùng khớp → mẫu Tuân thủ,
     * sai lệch đã xác nhận → mẫu đã chọn, chưa xác nhận → đề xuất chữ đỏ đậm.
     * Tiêu đề dòng lấy từ chính ô ITEM của form, để câu cảnh báo nói đúng chữ của form.
     */
    evalResult = resolveRow({ ...formRow, label: label || formRow.label }, {
      requirement, tracking: trackingForVerdict, requirementImages, answerImages,
    }, record, {
      templates: rowEvaluation.templates,
      decision: rowEvaluation.decisions?.[record.key]?.[formRow.key] || null,
      fallback: evaluationText,
    });
    evaluation = evalResult.text;
  } else {
    evaluation = evaluationCell(formRow, requirementCell, answerCell, evaluationText, hasPicture, contractRef);
  }

  return {
    need, requirement, answer, contractRef, requirementImages, answerImages, hasPicture, evalResult,
    written: {
      contractRef: formValue(contractRef),
      requirement: hasPicture ? requirementCell : formValue(requirementCell),
      answer: hasPicture ? answerCell : formValue(answerCell),
      evaluation,
    },
  };
}

/** Fill one cloned sheet for one material. */
function fillSheet(sheetXml, {
  record, specText, layout, items, embedImages, formEdits = {}, graphValues = {}, specCrops = {}, evaluationText = '',
  tally = null,
  specFields = {}, specRow = null, lockedCells = null, rowEvaluation = null, evalOut = null, specOut = null, styles = null,
}) {
  let xml = sheetXml;
  const { columns } = layout;
  const overrides = formEdits[record.key] || {};
  const fromGraph = graphValues[record.key] || {};

  /*
   * The form paints its fixed cells orange. Those are the form's own answer —
   * "N/A", "Thỏa thuận hợp đồng" — not something Ti-MAT should compute, so a
   * cell the template paints orange keeps whatever the template put there.
   */
  const writeFormCell = (ref, value) => {
    if (lockedCells?.has(ref)) return;
    xml = writeCell(xml, ref, value);
  };

  items.forEach((item) => {
    const rowNumber = item.row + 1;
    if (!item.formRow) return;
    const override = overrides[item.formRow.key] || {};
    const wired = fromGraph[item.formRow.key] || {};
    const cells = cellsForRow(item.formRow, record, {
      specText, specFields, specRow, override, wired, embedImages, evaluationText, rowEvaluation, label: item.label,
    });
    const { need, requirement, answer, written } = cells;
    /*
     * Ô này do ai điền: người duyệt sửa tay, bàn mapping, Spec gốc, hay logic
     * dựng sẵn. Chỉ đếm ô **có chữ** — ô trống thì không ai điền cả.
     * Bên đề bài đọc thẳng `need.from` của `requirementOf`, không đoán lại.
     */
    if (tally) {
      if (String(requirement ?? '').trim()) {
        const cho = need.from === 'edit' ? 'tay'
          : need.from === 'graph' ? 'ban'
            : String(need.from || '').startsWith('spec') ? 'spec' : 'dungSan';
        tally.deBai[cho] += 1;
      }
      if (String(answer ?? '').trim()) {
        const cho = override.answer !== undefined ? 'tay'
          : wired.answer !== undefined ? 'ban' : 'dungSan';
        tally.deTrinh[cho] += 1;
      }
    }

    if (columns.contractRef !== undefined) {
      writeFormCell(`${columnLetter(columns.contractRef)}${rowNumber}`, written.contractRef);
    }
    const requirementRef = `${columnLetter(columns.requirement)}${rowNumber}`;
    writeFormCell(requirementRef, written.requirement);
    writeFormCell(`${columnLetter(columns.proposal)}${rowNumber}`, written.answer);

    /*
     * Spec gốc vừa ghi đè cột hợp đồng của Tracking → ô đề bài tô **cam**.
     *
     * Người duyệt phải thấy chỗ nào mình đang đọc theo spec chứ không theo
     * bảng Tracking quen thuộc; đổi ngầm là đổi đề bài sau lưng người đọc.
     * Dòng nào sai lệch hai bên thì lượt tô đỏ chạy sau sẽ đè lên màu cam —
     * đỏ là việc nghiêm trọng hơn, và một ô Excel chỉ mang được một màu chữ.
     */
    if (need.specOverride && styles?.ok && !lockedCells?.has(requirementRef)) {
      xml = setStyle(xml, requirementRef, styles.variant(styleOf(xml, requirementRef), { color: SPEC_RGB }));
      specOut?.push({ row: item.formRow.key, spec: need.spec, tracking: need.tracking });
    }

    if (columns.evaluation !== undefined) {
      const ref = `${columnLetter(columns.evaluation)}${rowNumber}`;
      writeFormCell(ref, written.evaluation);
      if (cells.evalResult && !lockedCells?.has(ref)) evalOut?.push({ ref, result: cells.evalResult, rowNumber });
    }
  });

  // Material type / location captions above the table, when the form has them.
  const captionRows = layout.captionRows || [];
  captionRows.forEach(({ row, column, kind }) => {
    // The caption stacks code above name, the way the reference form shows it.
    const value = kind === 'type'
      ? [record.code, record.item].filter(Boolean).join('\n')
      : record.location;
    writeFormCell(`${columnLetter(column)}${row + 1}`, formValue(value));
  });

  return xml;
}

/** Caption cells such as "Material Type:" / "Applied Location:" and where their value goes. */
function findCaptionRows(rows, layout) {
  const found = [];
  for (let index = 0; index < layout.headerRow; index += 1) {
    const row = rows[index] || [];
    row.forEach((cell, column) => {
      const text = normalize(cell);
      if (!text) return;
      if (text.includes('material type') || text.includes('loai vat lieu')) found.push({ row: index, column: column + 1, kind: 'type' });
      else if (text.includes('applied location') || text.includes('vi tri lap dat')) found.push({ row: index, column: column + 1, kind: 'location' });
    });
  }
  return found;
}

/*
 * Picture placement.
 *
 * Two rules from the brief, and they pull against each other:
 *   1. the picture must go in at full resolution
 *   2. no cell or row formatting may be touched
 *
 * So the original media bytes are embedded untouched — never re-encoded or
 * downscaled — while only the *displayed* box is fitted to the cell the form
 * already defines. `oneCellAnchor` with an explicit extent is used because it
 * never resizes the row or column it sits on; the sheet's `<cols>` and each
 * `<row ht>` come through the clone unchanged.
 */


/**
 * Build the multi-sheet MAT workbook.
 *
 * @param {ArrayBuffer} templateBuffer the project's uploaded form
 * @param {object} input
 * @param {Array}  input.records    materials from the Tracking stage
 * @param {object} input.specTexts  OCR text keyed by material
 * @param {object} input.specFields Per-field spec crops keyed by material, then field
 * @param {object} input.specImages Whole spec sheets keyed by material: [{name, ext, blob}]
 * @param {object} input.formEdits   reviewer overrides keyed by material and form row
 * @param {object} input.graphValues what the mapping canvas says each row holds, keyed the same way
 * @param {object} input.specCrops  original-spec row crops keyed by material: {name, ext, blob}
 * @param {object} input.specRows  hàng bảng Spec gốc theo mã (specRowsByCode) — nguồn của nhóm đề bài
 * @param {object} input.evaluations the contractor's sentence per material
 * @param {Function} input.onProgress called with (done, total)
 */
export async function buildMatWorkbook(templateBuffer, {
  records, specTexts = {}, specFields = {}, specImages = {}, specRows = {},
  formEdits = {}, graphValues = {}, specCrops = {}, evaluations = {}, onProgress, rowEvaluation = null,
}) {
  const tally = { deBai: { tay: 0, ban: 0, spec: 0, dungSan: 0 }, deTrinh: { tay: 0, ban: 0, spec: 0, dungSan: 0 } };
  if (!records.length) throw new Error('Chưa có vật liệu nào để xuất.');
  const zip = await JSZip.loadAsync(templateBuffer);

  const workbookFile = zip.file('xl/workbook.xml');
  if (!workbookFile) throw new Error('Form không phải file .xlsx hợp lệ.');
  let workbookXml = await workbookFile.async('string');
  const workbookDoc = parseXml(workbookXml);

  const relsPath = 'xl/_rels/workbook.xml.rels';
  let relsXml = await zip.file(relsPath).async('string');
  const relsDoc = parseXml(relsXml);

  // The template's own single sheet is the one we clone.
  const sheetEls = [...workbookDoc.getElementsByTagName('sheet')];
  if (!sheetEls.length) throw new Error('Form không có sheet nào.');
  const templateSheetEl = sheetEls[0];
  const templateRelId = templateSheetEl.getAttribute('r:id');
  const relTarget = [...relsDoc.getElementsByTagName('Relationship')]
    .find((rel) => rel.getAttribute('Id') === templateRelId)?.getAttribute('Target');
  const templateSheetPath = resolvePart('xl/workbook.xml', relTarget);
  const templateSheetXml = await zip.file(templateSheetPath).async('string');

  // Read the template as a grid once, to locate its answer columns and item rows.
  const gridDoc = parseXml(templateSheetXml);
  const sharedStrings = zip.file('xl/sharedStrings.xml')
    ? [...parseXml(await zip.file('xl/sharedStrings.xml').async('string')).getElementsByTagName('si')]
      .map((si) => [...si.getElementsByTagName('t')].map((t) => t.textContent).join(''))
    : [];
  const grid = [];
  [...gridDoc.getElementsByTagName('row')].forEach((row) => {
    const at = Number(row.getAttribute('r') || grid.length + 1) - 1;
    const cells = [];
    [...row.getElementsByTagName('c')].forEach((cell) => {
      const ref = cell.getAttribute('r');
      const at2 = ref ? columnIndex(ref) : cells.length;
      while (cells.length < at2) cells.push('');
      const type = cell.getAttribute('t');
      const v = cell.getElementsByTagName('v')[0];
      const is = cell.getElementsByTagName('is')[0];
      let text = '';
      if (type === 'inlineStr' && is) text = [...is.getElementsByTagName('t')].map((t) => t.textContent).join('');
      else if (v) text = type === 's' ? (sharedStrings[Number(v.textContent)] ?? '') : (v.textContent || '');
      cells[at2] = text.trim();
    });
    while (grid.length < at) grid.push([]);
    grid[at] = cells;
  });

  const layout = findFormLayout(grid);
  if (!layout) throw new Error('Không tìm thấy các cột REQUIREMENTS / CONTRACTOR PROPOSAL trong form. Nếu đây là form kiểu RFA (tờ bìa nhãn – giá trị): tô vàng các ô nhận giá trị, hoặc để nhãn kết thúc bằng “:” cạnh ô trống.');
  layout.captionRows = findCaptionRows(grid, layout);
  const items = findItemRows(grid, layout);
  const matchedItems = items.filter((item) => item.formRow).length;
  /* Vùng in do form mẫu khai; sheet nào dài hơn thì chỉ nới dòng cuối. */
  const printArea = readTemplatePrintArea(workbookXml, 0);

  const templateRelsPath = templateSheetPath.replace(/([^/]+)$/, '_rels/$1.rels');
  const templateRelsXml = zip.file(templateRelsPath) ? await zip.file(templateRelsPath).async('string') : null;
  const templateDrawingPath = templateRelsXml
    ? resolvePart(templateSheetPath, [...parseXml(templateRelsXml).getElementsByTagName('Relationship')]
      .find((rel) => rel.getAttribute('Type').endsWith('/drawing'))?.getAttribute('Target') || '')
    : '';
  const templateDrawingXml = templateDrawingPath && zip.file(templateDrawingPath)
    ? await zip.file(templateDrawingPath).async('string') : null;
  const templateDrawingRelsPath = templateDrawingPath.replace(/([^/]+)$/, '_rels/$1.rels');
  const templateDrawingRelsXml = templateDrawingPath && zip.file(templateDrawingRelsPath)
    ? await zip.file(templateDrawingRelsPath).async('string') : null;
  const templateTablePath = templateRelsXml
    ? resolvePart(templateSheetPath, [...parseXml(templateRelsXml).getElementsByTagName('Relationship')]
      .find((rel) => rel.getAttribute('Type').endsWith('/table'))?.getAttribute('Target') || '')
    : '';
  const templateTableXml = templateTablePath && zip.file(templateTablePath)
    ? await zip.file(templateTablePath).async('string') : null;

  // Keep the sheet's printer settings so `pageSetup` survives byte for byte.
  const templatePrinterPath = templateRelsXml
    ? resolvePart(templateSheetPath, [...parseXml(templateRelsXml).getElementsByTagName('Relationship')]
      .find((rel) => rel.getAttribute('Type').endsWith('/printerSettings'))?.getAttribute('Target') || '')
    : '';
  const templatePrinterBytes = templatePrinterPath && zip.file(templatePrinterPath)
    ? await zip.file(templatePrinterPath).async('arraybuffer') : null;

  let contentTypes = await zip.file('[Content_Types].xml').async('string');
  const takenNames = new Set();
  const sheetEntries = [];
  let relSeed = 1000;
  let tableSeed = 100;

  const geometry = readGeometry(gridDoc);
  const stylesXml = zip.file('xl/styles.xml') ? await zip.file('xl/styles.xml').async('string') : '';
  const lockedCells = lockedCellRefs(stylesXml, templateSheetXml);
  const panes = findComparisonPanes(grid, templateSheetXml, layout.headerRow);
  let panePictures = 0;
  const media = createMediaStore(zip);
  /*
   * In-cell images need workbook-level parts that the template may already
   * own. Rather than merge someone else's metadata (and risk a repair
   * prompt), fall back to floating pictures and say so in the result.
   */
  const templateHasMetadata = !!zip.file('xl/metadata.xml');
  const richImages = createRichImageStore(media);
  const imageRow = items.find((item) => item.formRow?.key === 'image') || null;
  let embeddedPictures = 0;
  let inCellPictures = 0;
  let floatingPictures = 0;
  let sheetsWithoutEvaluation = 0;
  const styles = styleBook(stylesXml);
  const evalTally = { comply: 0, na: 0, confirmed: 0, pending: 0, open: 0, stale: 0, warnCells: 0, warnSheets: 0 };
  /* Bao nhiêu ô đề bài đọc theo Spec gốc thay vì cột hợp đồng của Tracking. */
  const specTally = { cells: 0, sheets: 0 };

  for (let index = 0; index < records.length; index += 1) {
    const record = records[index];
    const name = safeSheetName(record.code || firstWords(record.item) || record.key, takenNames);
    const ordinal = index + 1;
    const sheetPath = `xl/worksheets/timat${ordinal}.xml`;
    const relId = `rIdTiMat${relSeed += 1}`;

    const sheetEval = [];
    const sheetSpec = [];
    let xml = fillSheet(templateSheetXml, {
      record,
      specText: specTexts[record.key]?.text || '',
      specFields: specFields[record.key] || {},
      specRow: specRowFor(record, specRows),
      lockedCells,
      layout,
      items,
      embedImages: true,
      formEdits,
      graphValues,
      tally,
      specCrops,
      evaluationText: contractorEvaluation(record, evaluations[record.key]),
      rowEvaluation,
      evalOut: sheetEval,
      specOut: sheetSpec,
      styles,
    });
    if (sheetSpec.length) {
      specTally.cells += sheetSpec.length;
      specTally.sheets += 1;
    }
    let sheetWarn = 0;
    sheetEval.forEach(({ ref, result, rowNumber }) => {
      if (result.kind === 'na') evalTally.na += 1;
      else if (result.state === 'auto') evalTally.comply += 1;
      else evalTally[result.state] = (evalTally[result.state] || 0) + 1;
      if (!styles.ok) return;
      /*
       * Dòng sai lệch (MAT mẫu 19/09): ô đề bài + đệ trình nền vàng, tiêu đề dòng
       * và câu đánh giá chữ đỏ. Chưa xác nhận mà không phải sai lệch → đỏ đậm như cũ.
       * Kết luận (đoạn cuối, mặc định "ĐẠT / APPROVED") luôn in đậm.
       */
      const deviation = isDeviation(result);
      const colour = deviation ? RED_RGB : result.warn ? WARN_RGB : null;
      const base = styleOf(xml, ref);
      const { body, conclusion } = splitConclusion(result.text);
      if (conclusion) {
        xml = writeRichCell(xml, ref, [
          { text: `${body}\n\n`, rPr: styles.runProps(base, { color: colour, bold: result.warn && !deviation }) },
          { text: conclusion, rPr: styles.runProps(base, { color: colour, bold: true }) },
        ]);
      } else if (colour) {
        xml = setStyle(xml, ref, styles.variant(base, { color: colour, bold: result.warn && !deviation ? true : undefined }));
      }
      if (colour) sheetWarn += 1;
      if (deviation) {
        [layout.columns.requirement, layout.columns.proposal].forEach((column) => {
          const cell = `${columnLetter(column)}${rowNumber}`;
          /* 1.3.0 (user 19/09): chỉ tô chữ đỏ, không tô nền vàng. */
          if (column !== undefined && !lockedCells?.has(cell)) xml = setStyle(xml, cell, styles.variant(styleOf(xml, cell), { color: RED_RGB }));
        });
        if (layout.labelColumn !== undefined) {
          const cell = `${columnLetter(layout.labelColumn)}${rowNumber}`;
          xml = setStyle(xml, cell, styles.variant(styleOf(xml, cell), { color: RED_RGB }));
        }
        evalTally.deviations = (evalTally.deviations || 0) + 1;
      }
    });
    evalTally.warnCells += sheetWarn;
    if (sheetWarn) evalTally.warnSheets += 1;

    /*
     * Pictures for this material go into the form's own image row: the
     * requirement side and the submission side each keep their own column.
     */
    const anchors = [];
    const usedMedia = new Map();
    if (imageRow) {
      /*
       * The submission side carries Tracking's own pictures plus the spec
       * sheet filed against this material — the whole sheet the supplier
       * issued, never the crop the reviewer read a field from.
       */
      const sides = [
        { images: record.contract.images || [], column: layout.columns.requirement },
        {
          images: [...(record.proposal.images || []), ...(specImages[record.key] || [])],
          column: layout.columns.proposal,
        },
      ];
      for (const side of sides) {
        if (!side.images.length || side.column === undefined) continue;
        const ref = `${columnLetter(side.column)}${imageRow.row + 1}`;

        /*
         * A cell holds exactly one rich value, so only a lone picture can go
         * inside the cell. Where Tracking gives a side several pictures they
         * stay floating, laid out side by side as before — dropping the extras
         * to force the newer mechanism would lose the contractor's evidence.
         */
        if (!templateHasMetadata && side.images.length === 1) {
          const vm = await richImages.register(side.images[0]);
          if (vm) {
            xml = writeInCellImage(xml, ref, vm);
            inCellPictures += 1;
            embeddedPictures += 1;
            continue;
          }
        }

        const cellAnchors = await anchorsForCell({
          images: side.images,
          col: side.column,
          row: imageRow.row,
          geometry,
          media,
          used: usedMedia,
          idSeed: 5000 + anchors.length * 10,
        });
        anchors.push(...cellAnchors);
        embeddedPictures += cellAnchors.length;
        floatingPictures += cellAnchors.length;
      }
    }

    /*
     * The comparison block, from the two sources that already exist.
     *
     * Left — "phương án theo hợp đồng" — is the picture Tracking carries on
     * the owner's side of the row, which is the contract option by definition.
     * Right — "phương án được duyệt" — is the spec sheet filed against this
     * material, the photograph of what the supplier actually issued.
     *
     * Nothing is substituted when a source is missing: an empty pane is
     * honest, the wrong picture in a client dossier is not.
     */
    for (const pane of panes) {
      /*
       * Khung "phương án theo hợp đồng" ưu tiên **ảnh cắt từ spec gốc**.
       *
       * Đó chính là đề bài, ở dạng nguyên trạng: cả ghi chú đỏ, vùng bôi vàng,
       * dấu Update mà người ta viết lên bản spec trong lúc triển khai. Ảnh
       * Tracking mang là ảnh minh hoạ đã chép lại, mất hết những dấu vết ấy —
       * nên nó chỉ đứng thay khi spec gốc không có mã này.
       */
      const image = pane.side === 'contract'
        ? (specCrops[record.key] || (record.contract.images || [])[0])
        : (specImages[record.key] || [])[0];
      if (!image) continue;
      /*
       * 1.2.9 (user 19/09): ảnh spec gốc **đặt trong ô** (Place in Cell) ở ô đầu
       * của khung — A20, ô gộp A20:F20 — như ảnh ở dòng Hình ảnh tham khảo. Ảnh
       * đi theo ô khi lọc, chèn dòng; chỉ khi form mẫu đã có metadata riêng mới
       * rơi về ảnh nổi.
       */
      if (!templateHasMetadata) {
        const vm = await richImages.register(image);
        if (vm) {
          xml = writeInCellImage(xml, `${columnLetter(pane.left)}${pane.top + 1}`, vm);
          inCellPictures += 1;
          embeddedPictures += 1;
          continue;
        }
      }
      const paneAnchors = await anchorsForPane({
        image,
        pane,
        geometry,
        media,
        used: usedMedia,
        idSeed: 7000 + anchors.length * 10,
      });
      anchors.push(...paneAnchors);
      embeddedPictures += paneAnchors.length;
      // Counted on their own: a pane picture is floating by nature, not
      // because its cell held more than one image.
      panePictures += paneAnchors.length;
    }

    const sheetRels = [];
    if (templateDrawingXml || anchors.length) {
      const drawingPath = `xl/drawings/timat${ordinal}.xml`;
      const baseDrawing = templateDrawingXml
        || '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"></xdr:wsDr>';
      zip.file(drawingPath, baseDrawing.replace('</xdr:wsDr>', `${anchors.join('')}</xdr:wsDr>`), PART_OPTIONS);

      // Only the pictures this sheet actually shows; a rels file listing every
      // material's media would bloat all 70 sheets for no reason.
      const usedRels = [...usedMedia.values()]
        .map((entry) => `<Relationship Id="${entry.relId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/${entry.fileName}"/>`)
        .join('');
      const drawingRels = templateDrawingRelsXml
        ? templateDrawingRelsXml.replace('</Relationships>', `${usedRels}</Relationships>`)
        : `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${usedRels}</Relationships>`;
      zip.file(drawingPath.replace(/([^/]+)$/, '_rels/$1.rels'), drawingRels, PART_OPTIONS);

      contentTypes = contentTypes.replace('</Types>', `<Override PartName="/${drawingPath}" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/></Types>`);
      sheetRels.push({ id: 'rIdDrawing', type: 'drawing', target: `../drawings/timat${ordinal}.xml` });
      xml = xml.replace(/<drawing[^>]*\/>/, '<drawing r:id="rIdDrawing"/>');
    } else {
      xml = xml.replace(/<drawing[^>]*\/>/, '');
    }

    if (templateTableXml) {
      // Every table needs a unique id and displayName across the workbook.
      const tableId = (tableSeed += 1);
      const tablePath = `xl/tables/timat${ordinal}.xml`;
      const tableXml = templateTableXml
        .replace(/\sid="\d+"/, ` id="${tableId}"`)
        .replace(/\sname="[^"]*"/, ` name="TiMat${tableId}"`)
        .replace(/\sdisplayName="[^"]*"/, ` displayName="TiMat${tableId}"`);
      zip.file(tablePath, tableXml, PART_OPTIONS);
      contentTypes = contentTypes.replace('</Types>', `<Override PartName="/${tablePath}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml"/></Types>`);
      sheetRels.push({ id: 'rIdTable', type: 'table', target: `../tables/timat${ordinal}.xml` });
      xml = xml.replace(/<tableParts[\s\S]*?<\/tableParts>/, '<tableParts count="1"><tablePart r:id="rIdTable"/></tableParts>');
    } else {
      xml = xml.replace(/<tableParts[\s\S]*?<\/tableParts>/, '');
    }

    if (templatePrinterBytes) {
      const printerPath = `xl/printerSettings/timat${ordinal}.bin`;
      zip.file(printerPath, templatePrinterBytes, PART_OPTIONS);
      sheetRels.push({ id: 'rIdPrinter', type: 'printerSettings', target: `../printerSettings/timat${ordinal}.bin` });
      xml = xml.replace(/(<pageSetup[^>]*?)\sr:id="[^"]*"/, '$1 r:id="rIdPrinter"');
    } else {
      xml = xml.replace(/(<pageSetup[^>]*?)\sr:id="[^"]*"/, '$1');
    }
    xml = ensurePrintFitsWidth(xml);

    zip.file(sheetPath, xml, PART_OPTIONS);
    const relTypes = {
      drawing: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing',
      table: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/table',
      printerSettings: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/printerSettings',
    };
    zip.file(
      sheetPath.replace(/([^/]+)$/, '_rels/$1.rels'),
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${
        sheetRels.map((rel) => `<Relationship Id="${rel.id}" Type="${relTypes[rel.type]}" Target="${rel.target}"/>`).join('')
      }</Relationships>`,
      PART_OPTIONS,
    );

    contentTypes = contentTypes.replace('</Types>', `<Override PartName="/${sheetPath}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`);
    sheetEntries.push({ name, relId, path: sheetPath, printLastRow: lastUsedRowInSheet(xml) });
    if (!contractorEvaluation(record, evaluations[record.key])) sheetsWithoutEvaluation += 1;
    onProgress?.(index + 1, records.length);
  }

  // Register the new sheets, replacing the template sheet entirely.
  relsXml = relsXml.replace('</Relationships>', `${sheetEntries
    .map((entry) => `<Relationship Id="${entry.relId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="${entry.path.replace('xl/', '')}"/>`)
    .join('')}</Relationships>`);
  zip.file(relsPath, relsXml, PART_OPTIONS);

  const sheetsXml = sheetEntries
    .map((entry, index) => `<sheet name="${escapeXml(entry.name)}" sheetId="${index + 1}" r:id="${entry.relId}"/>`)
    .join('');
  workbookXml = workbookXml.replace(/<sheets>[\s\S]*?<\/sheets>/, `<sheets>${sheetsXml}</sheets>`);
  /*
   * Vùng in gán lại cho **từng sheet vừa dựng**, theo đúng khai báo của form
   * mẫu. Vùng in cũ trỏ vào chỉ số sheet của template — sheet ấy sắp bị xoá —
   * nên giữ nguyên là để lại một tham chiếu chết.
   */
  workbookXml = replaceDefinedNames(workbookXml, printAreaDefinedNames(sheetEntries, printArea));
  zip.file('xl/workbook.xml', workbookXml, PART_OPTIONS);

  // Remove the template sheet and its now-unused siblings.
  zip.remove(templateSheetPath);
  if (templateRelsPath) zip.remove(templateRelsPath);
  if (templateDrawingPath) zip.remove(templateDrawingPath);
  if (templateDrawingRelsPath) zip.remove(templateDrawingRelsPath);
  if (templateTablePath) zip.remove(templateTablePath);
  zip.remove('xl/calcChain.xml');
  if (templatePrinterPath) zip.remove(templatePrinterPath);

  if (richImages.size) {
    const parts = richImages.parts();
    Object.entries(parts).forEach(([path, xml]) => zip.file(path, xml, PART_OPTIONS));
    Object.entries(RICH_DATA_CONTENT_TYPES).forEach(([path, type]) => {
      contentTypes = contentTypes.replace('</Types>', `<Override PartName="/${path}" ContentType="${type}"/></Types>`);
    });
    relsXml = relsXml.replace('</Relationships>', `${RICH_DATA_WORKBOOK_RELS
      .map((rel) => `<Relationship Id="${rel.id}" Type="${rel.type}" Target="${rel.target}"/>`)
      .join('')}</Relationships>`);
    zip.file(relsPath, relsXml, PART_OPTIONS);
  }

  contentTypes = contentTypes
    .replace(new RegExp(`<Override PartName="/${templateSheetPath}"[^>]*/>`), '')
    .replace(new RegExp(`<Override PartName="/${templateDrawingPath}"[^>]*/>`), '')
    .replace(new RegExp(`<Override PartName="/${templateTablePath}"[^>]*/>`), '')
    .replace(/<Override PartName="\/xl\/calcChain\.xml"[^>]*\/>/, '');

  // Every picture extension used must be declared, or Excel rejects the media.
  [...new Set([...media.entries.values()].map((entry) => entry.ext))].forEach((ext) => {
    if (new RegExp(`Default Extension="${ext}"`, 'i').test(contentTypes)) return;
    contentTypes = contentTypes.replace('<Types', '<Types').replace(
      /(<Types[^>]*>)/,
      `$1<Default Extension="${ext}" ContentType="${IMAGE_CONTENT_TYPES[ext]}"/>`,
    );
  });
  zip.file('[Content_Types].xml', contentTypes, PART_OPTIONS);
  if (stylesXml && styles.ok) zip.file('xl/styles.xml', styles.apply(stylesXml), PART_OPTIONS);

  /*
   * Dọn liên kết treo rồi **tự soi lại file** trước khi giao (1.3.4). Sheet mẫu
   * và `calcChain.xml` bị gỡ nhưng liên kết tới chúng vẫn nằm trong
   * `workbook.xml.rels` — đúng thứ khiến Excel báo "Repaired Part".
   */
  const deadRels = await dropDeadRels(zip);
  const problems = await checkWorkbookZip(zip);

  const blob = await zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    compression: 'DEFLATE',
  });

  return {
    blob,
    problems,
    deadRels,
    cellSources: tally,
    sheetCount: sheetEntries.length,
    itemRows: items.length,
    matchedItems,
    embeddedPictures,
    inCellPictures,
    floatingPictures,
    templateHasMetadata,
    lockedCells: lockedCells.size,
    comparisonPanes: panes.length,
    panePictures,
    sheetsWithoutEvaluation,
    evaluation: rowEvaluation?.mode === 'row' ? evalTally : null,
    specSync: specTally,
    uniqueMedia: media.entries.size,
    sheetNames: sheetEntries.map((entry) => entry.name),
  };
}
