import JSZip from 'jszip';
import { defaultLinks, diffRules, applyRules, linkKey, formIndex } from './rules.js';
import { TRANSFORMS } from './graph.js';
import { formRows } from '../matForm.js';
import { normalize } from '../tracking.js';

/*
 * Đơn mapping ra / vào file Excel (1.3.3, user 20/09).
 *
 * Để người dùng xem và sửa mapping **không qua kéo dây trên canvas**: mỗi dòng
 * của file là một mối nối "trường Tracking → ô form", tô màu theo nhóm nguồn
 * (cam chung, đỏ đề bài, vàng hợp đồng, xanh lá đệ trình, tím khác) và theo cột đích của
 * form. Sửa cột "Dùng", "Quy tắc", "Tham số"… rồi nhập lại là có đơn mới.
 *
 * File ghi **toàn bộ** mối nối đang chạy (mặc định + đã sửa) và cả mối mặc
 * định đã cắt (Dùng = Không), để đọc một mình vẫn hiểu. Khi nhập, Ti-MAT so với
 * mặc định của chính form đang mở rồi chỉ lưu **phần chênh lệch** — logic mặc
 * định không bị ghi đè, đúng như đơn mapping lưu trên app.
 *
 * Nhận diện cột theo **tiêu đề**, không theo thứ tự cột: người dùng chèn thêm
 * cột ghi chú riêng hay đổi chỗ cột vẫn nhập được.
 */

export const SHEET_NAME = 'Đơn mapping';
const LIST_NAME = 'Danh mục';

const ZONE = {
  common: { label: 'Chung', strong: 'FFF79646', light: 'FFFDE9D9' },
  contract: { label: 'Đề bài', strong: 'FFFF453A', light: 'FFFBD9D7' },
  agreement: { label: 'Hợp đồng', strong: 'FFFFD60A', light: 'FFFFF2B8' },
  proposal: { label: 'Đệ trình', strong: 'FF00B050', light: 'FFD8F1DF' },
  review: { label: 'Khác', strong: 'FFBF5AF2', light: 'FFEEDDF8' },
};
const SIDE = {
  contractRef: { label: 'Mục hợp đồng', zone: 'common' },
  contract: { label: 'Yêu cầu theo HĐ', zone: 'contract' },
  proposal: { label: 'Đệ trình', zone: 'proposal' },
  evaluation: { label: 'Đánh giá', zone: 'review' },
};
const STATUS = {
  default: 'Mặc định',
  tuned: 'Sửa quy tắc',
  added: 'Nối thêm',
  removed: 'Đã cắt',
};

const COLUMNS = [
  { key: 'use', title: 'Dùng', width: 8 },
  { key: 'zone', title: 'Nhóm nguồn', width: 11 },
  { key: 'fromLabel', title: 'Trường nguồn', width: 22 },
  { key: 'fromRef', title: 'Cột Tracking', width: 22 },
  { key: 'from', title: 'Mã nguồn', width: 22 },
  { key: 'rowLabel', title: 'Dòng form', width: 26 },
  { key: 'sideLabel', title: 'Cột form', width: 16 },
  { key: 'cell', title: 'Ô form', width: 8 },
  { key: 'row', title: 'Mã dòng', width: 13 },
  { key: 'side', title: 'Mã cột', width: 12 },
  { key: 'readIndex', title: 'Thứ tự đọc', width: 10 },
  { key: 'rule', title: 'Quy tắc', width: 14 },
  { key: 'arg', title: 'Tham số', width: 30 },
  { key: 'when', title: 'Chỉ khi', width: 9 },
  { key: 'note', title: 'Ghi chú', width: 30 },
  { key: 'status', title: 'Trạng thái', width: 12 },
];

const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const col = (i) => { let n = i; let s = ''; while (n >= 0) { s = String.fromCharCode(65 + (n % 26)) + s; n = Math.floor(n / 26) - 1; } return s; };

/* ---------------------------------------------------------------- ghi */

/** Các dòng của bảng: mối đang dùng + mối mặc định đã cắt. */
export function mappingRows({ sourceNode, formNode, rules, links = null }) {
  const sources = new Map((sourceNode?.data?.fields || []).map((f) => [f.key, f]));
  const index = formIndex(formNode);
  /*
   * Bàn nối thẳng từ cột (1.3.18): `links` là **chính những dây đang có trên
   * bàn**. Không có bảng vai trò thì `defaultLinks` ra rỗng, mà sự thật của bàn
   * ấy nằm ở dây chứ không ở luật — xuất theo luật sẽ ra một file trống trơn,
   * đúng cái làm nút “Xuất Excel” im lặng không tải về gì.
   */
  const defaults = links ? [] : defaultLinks(new Set(sources.keys()), formNode);
  const current = links || applyRules(defaults, rules);
  const def = new Map(defaults.map((l) => [linkKey(l), l]));
  const tunedKeys = new Set((rules?.tuned || []).map((t) => t.key));
  const removed = new Set(rules?.removed || []);

  const describe = (link, use, status) => {
    const source = sources.get(link.from);
    const zone = link.from.split('.')[0];
    const cell = index.byRole.get(`${link.row}.${link.side}`) || '';
    const row = formRows.find((r) => r.key === link.row);
    return {
      use: use ? 'Có' : 'Không',
      zone: ZONE[zone]?.label || zone,
      zoneKey: zone,
      fromLabel: source?.label || link.from,
      fromRef: source?.origin || source?.ref || '',
      from: link.from,
      rowLabel: index.byCell.get(cell)?.label || row?.label || link.row,
      sideLabel: SIDE[link.side]?.label || link.side,
      sideKey: link.side,
      cell,
      row: link.row,
      side: link.side,
      readIndex: Number.isInteger(link.readIndex) ? link.readIndex : '',
      rule: link.rule || '',
      arg: link.arg || '',
      when: link.when || '',
      note: link.note || '',
      status,
    };
  };

  const rows = current.map((link) => {
    const key = linkKey(link);
    const status = !def.has(key) ? STATUS.added : tunedKeys.has(key) ? STATUS.tuned : STATUS.default;
    return describe(link, true, status);
  });
  defaults.filter((l) => removed.has(linkKey(l))).forEach((link) => rows.push(describe(link, false, STATUS.removed)));

  /* Theo thứ tự dòng form rồi cột form — đọc như chính cái form. */
  const rowOrder = new Map((formNode?.data?.fields || []).map((f, i) => [`${f.formRow}.${f.side}`, i]));
  return rows.sort((a, b) => (rowOrder.get(`${a.row}.${a.side}`) ?? 999) - (rowOrder.get(`${b.row}.${b.side}`) ?? 999)
    || String(a.readIndex).localeCompare(String(b.readIndex)));
}

function stylesXml() {
  const zones = Object.values(ZONE);
  const lightFill = 3;
  const strongFill = lightFill + zones.length;
  const cutFill = strongFill + zones.length;
  const fills = [
    '<fill><patternFill patternType="none"/></fill>',
    '<fill><patternFill patternType="gray125"/></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FF2B2F36"/><bgColor indexed="64"/></patternFill></fill>',
    ...zones.map((z) => `<fill><patternFill patternType="solid"><fgColor rgb="${z.light}"/><bgColor indexed="64"/></patternFill></fill>`),
    ...zones.map((z) => `<fill><patternFill patternType="solid"><fgColor rgb="${z.strong}"/><bgColor indexed="64"/></patternFill></fill>`),
    '<fill><patternFill patternType="solid"><fgColor rgb="FFEDEDED"/><bgColor indexed="64"/></patternFill></fill>',
  ];
  const fonts = [
    '<font><sz val="10"/><name val="Calibri"/><family val="2"/></font>',
    '<font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font>',
    '<font><i/><sz val="10"/><color rgb="FF8A8A8A"/><name val="Calibri"/><family val="2"/></font>',
  ];
  const xf = (font, fill) => `<xf numFmtId="0" fontId="${font}" fillId="${fill}" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>`;
  /* 0 thường · 1 tiêu đề · nền nhạt theo nhóm · nhãn nhóm đậm · dòng đã cắt */
  const xfs = [xf(0, 0), xf(1, 2), ...zones.map((_, i) => xf(0, lightFill + i)), ...zones.map((_, i) => xf(1, strongFill + i)), xf(2, cutFill)];
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="${fonts.length}">${fonts.join('')}</fonts><fills count="${fills.length}">${fills.join('')}</fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FFBFBFBF"/></left><right style="thin"><color rgb="FFBFBFBF"/></right><top style="thin"><color rgb="FFBFBFBF"/></top><bottom style="thin"><color rgb="FFBFBFBF"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
}

const ZONE_ORDER = Object.keys(ZONE);
const CUT_STYLE = 2 + ZONE_ORDER.length * 2;
const light = (zone) => 2 + Math.max(0, ZONE_ORDER.indexOf(zone));
const strong = (zone) => 2 + ZONE_ORDER.length + Math.max(0, ZONE_ORDER.indexOf(zone));

function sheetXml(header, rows, widths, freeze = true) {
  const cell = (r, c, value, style) => {
    const ref = `${col(c)}${r}`;
    if (value === '' || value === null || value === undefined) return `<c r="${ref}" s="${style}"/>`;
    if (typeof value === 'number') return `<c r="${ref}" s="${style}"><v>${value}</v></c>`;
    return `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${esc(value)}</t></is></c>`;
  };
  const lines = [`<row r="1">${header.map((h, c) => cell(1, c, h, 1)).join('')}</row>`];
  rows.forEach((cells, i) => {
    const r = i + 2;
    lines.push(`<row r="${r}">${cells.map(([value, style], c) => cell(r, c, value, style)).join('')}</row>`);
  });
  const cols = widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('');
  const pane = freeze ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' : '';
  const last = `${col(header.length - 1)}${rows.length + 1}`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${pane}<cols>${cols}</cols><sheetData>${lines.join('')}</sheetData>${freeze ? `<autoFilter ref="A1:${last}"/>` : ''}</worksheet>`;
}

/**
 * Dựng file Excel của đơn mapping.
 * @returns {Promise<Blob>}
 */
export async function buildMappingWorkbook({ sourceNode, formNode, rules, title = '', links = null }) {
  const rows = mappingRows({ sourceNode, formNode, rules, links });
  const main = rows.map((row) => {
    const off = row.use !== 'Có';
    const src = off ? CUT_STYLE : light(row.zoneKey);
    const dst = off ? CUT_STYLE : light(SIDE[row.sideKey]?.zone || 'common');
    return COLUMNS.map((c) => {
      const value = row[c.key];
      if (c.key === 'zone') return [value, off ? CUT_STYLE : strong(row.zoneKey)];
      if (['fromLabel', 'fromRef', 'from'].includes(c.key)) return [value, src];
      if (['rowLabel', 'sideLabel', 'cell', 'row', 'side'].includes(c.key)) return [value, dst];
      return [value, off ? CUT_STYLE : 0];
    });
  });

  /* Danh mục: mã hợp lệ để thêm dòng mới bằng tay. */
  const list = [];
  (sourceNode?.data?.fields || []).forEach((f) => list.push([['Nguồn', 0], [f.key, light(f.zone)], [f.label, light(f.zone)], [f.origin || f.ref || '', 0]]));
  formRows.forEach((r) => list.push([['Dòng form', 0], [r.key, 0], [r.label, 0], ['', 0]]));
  Object.entries(SIDE).forEach(([key, s]) => list.push([['Cột form', 0], [key, light(s.zone)], [s.label, light(s.zone)], ['', 0]]));
  Object.entries(TRANSFORMS).forEach(([key, t]) => list.push([['Quy tắc', 0], [key, 0], [t.label, 0], [t.hint || '', 0]]));
  list.push([['Chỉ khi', 0], ['empty', 0], ['Nguồn dự phòng: chỉ dùng khi các nguồn chính đều trống', 0], ['', 0]]);
  list.push([['Dùng', 0], ['Có / Không', 0], ['Không = cắt mối nối (mối mặc định) hoặc bỏ dòng (mối nối thêm)', 0], ['', 0]]);

  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>');
  zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
  zip.file('xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${esc(SHEET_NAME)}" sheetId="1" r:id="rId1"/><sheet name="${esc(LIST_NAME)}" sheetId="2" r:id="rId2"/></sheets><definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'${esc(SHEET_NAME)}'!$A$1:$${col(COLUMNS.length - 1)}$${main.length + 1}</definedName></definedNames></workbook>`);
  zip.file('xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>');
  zip.file('xl/styles.xml', stylesXml());
  zip.file('xl/worksheets/sheet1.xml', sheetXml(COLUMNS.map((c) => c.title), main, COLUMNS.map((c) => c.width)));
  zip.file('xl/worksheets/sheet2.xml', sheetXml(['Loại', 'Mã', 'Tên', 'Ghi chú'], list, [12, 24, 40, 50], false));
  const blob = await zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  return { blob, rows: rows.length, title };
}

/* ---------------------------------------------------------------- đọc */

const YES = new Set(['co', 'x', 'yes', 'y', '1', 'true', 'dung']);

/**
 * Đọc đơn mapping từ bảng (mảng dòng, dòng đầu là tiêu đề) → bộ luật so với
 * mặc định của form đang mở.
 * @returns {{ rules, used, skipped: string[] }}
 */
export function rulesFromRows(rows, { sourceNode, formNode }) {
  const headerAt = rows.findIndex((r) => (r || []).some((c) => normalize(c) === 'ma nguon'));
  if (headerAt < 0) throw new Error('Không thấy cột “Mã nguồn” — file không phải đơn mapping xuất từ Ti-MAT.');
  const header = rows[headerAt].map((c) => normalize(c));
  const at = Object.fromEntries(COLUMNS.map((c) => [c.key, header.indexOf(normalize(c.title))]));
  const get = (row, key) => (at[key] >= 0 ? String(row[at[key]] ?? '').trim() : '');

  const sources = (sourceNode?.data?.fields || []);
  const sourceKeys = new Set(sources.map((f) => f.key));
  const byLabel = new Map(sources.map((f) => [normalize(f.label), f.key]));
  const index = formIndex(formNode);
  const rowByLabel = new Map(formRows.map((r) => [normalize(r.label), r.key]));
  const sideByLabel = new Map(Object.entries(SIDE).map(([k, s]) => [normalize(s.label), k]));
  const defaults = defaultLinks(sourceKeys, formNode);

  const current = [];
  const skipped = [];
  rows.slice(headerAt + 1).forEach((row, i) => {
    if (!(row || []).some((c) => String(c ?? '').trim())) return;
    const line = headerAt + i + 2;
    if (!YES.has(normalize(get(row, 'use')))) return;
    const from = get(row, 'from') || byLabel.get(normalize(get(row, 'fromLabel'))) || '';
    const cell = get(row, 'cell').toUpperCase();
    const byCell = cell ? index.byCell.get(cell) : null;
    const formRow = get(row, 'row') || byCell?.formRow || rowByLabel.get(normalize(get(row, 'rowLabel'))) || '';
    const side = get(row, 'side') || byCell?.side || sideByLabel.get(normalize(get(row, 'sideLabel'))) || '';
    if (!sourceKeys.has(from)) { skipped.push(`dòng ${line}: không có trường nguồn “${from || get(row, 'fromLabel')}” trong Tracking đang mở`); return; }
    if (!index.byRole.has(`${formRow}.${side}`)) { skipped.push(`dòng ${line}: form đang mở không có ô “${formRow}.${side}”`); return; }
    const rule = get(row, 'rule');
    if (rule && !TRANSFORMS[rule]) { skipped.push(`dòng ${line}: quy tắc “${rule}” không có — xem sheet Danh mục`); return; }
    const ri = get(row, 'readIndex');
    current.push({
      from, row: formRow, side,
      readIndex: ri === '' ? null : Number(ri),
      rule, arg: get(row, 'arg'), when: get(row, 'when'), note: get(row, 'note'),
      manual: true, auto: false,
    });
  });

  /* Mối nối nhập vào trùng khoá với mối mặc định thì đó là mối mặc định (có thể đã sửa quy tắc). */
  const seen = new Set();
  const unique = current.filter((l) => { const k = linkKey(l); if (seen.has(k)) return false; seen.add(k); return true; });
  return { rules: diffRules(defaults, unique), used: unique.length, skipped };
}
