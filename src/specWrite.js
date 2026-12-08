import JSZip from 'jszip';
import { checkWorkbookZip, dropDeadRels } from './xlsxCheck.js';
import { imageAnchors } from './specTemplate.js';
import {
  escapeXml, writeCell, resolvePart, columnLetter, PART_OPTIONS,
} from './matExport.js';
import { columnIndex } from './xlsx.js';
import {
  createMediaStore, createRichImageStore, writeInCellImage, readGeometry,
  naturalSize, fitInside, pictureAnchor, IMAGE_CONTENT_TYPES,
  RICH_DATA_CONTENT_TYPES, RICH_DATA_WORKBOOK_RELS, CELL_PADDING_EMU, EMU_PER_PX,
} from './xlsxDraw.js';

/*
 * Ghi bản kế hoạch ra file SPEC thật.
 *
 * Macro làm việc này bằng `Range("A5:F18").Copy` rồi dán xuống `baseRow`, và
 * phải chép lại chiều cao từng dòng vì dán thường không mang chiều cao. Ở đây
 * làm thẳng trên XML: lấy nguyên khối dòng của mẫu, nhân ra N bản, dịch số
 * dòng. Chép nguyên khối thì **mọi thứ gắn vào dòng đều đi theo** — chiều cao,
 * style, viền, và cờ ẩn.
 *
 * Cờ ẩn là chỗ đáng chú ý nhất. Đo hai mẫu `SPEC_TEMPLATE.xlsx`:
 *
 * | Dòng trong khối | VLHT | FUR |
 * |---|---|---|
 * | 16 | `hidden="1"` | hiện |
 * | **17 — cao 300pt, chỗ hình phụ** | `hidden="1"` | **hiện** |
 * | 18 — GHI CHÚ | `hidden="1"` | hiện |
 *
 * Tức "FUR thêm một tấm hình phụ trong block" không phải khác bố cục: chỗ đổ
 * vẫn luôn ở đó, cao 300pt, chỉ bị **ẩn** ở VLHT. Nhân nguyên khối thì Ti-MAT
 * không cần biết mình đang làm VLHT hay FUR — mẫu nào vào thì ra như mẫu ấy.
 *
 * Bốn ô `B11:B14` (TEL / EMAIL / WEB / LIÊN HỆ) là **công thức** của chính mẫu:
 * `XLOOKUP(B10, tblVendor!A:A, tblVendor!D:D, "")`, tra theo nhà cung cấp ở
 * `B10`. Nên bảng nhà cung cấp đi theo mẫu, không phải theo dự án, và Ti-MAT
 * không đổ bốn ô ấy — chỉ cần `B10` đúng là Excel tự tra. Đổi lại, nhân khối
 * **bắt buộc** phải dịch cả ref trong công thức, nếu không mọi khối đều tra
 * theo nhà cung cấp của khối đầu.
 */

/** Dòng nào trong khối, cao bao nhiêu, có bị ẩn không. */
export function blockRowsOf(sheetXml, blockStart, blockHeight) {
  const out = [];
  [...sheetXml.matchAll(/<row ([^>]*?)\/?>/g)].forEach(([, attr]) => {
    const r = Number(/\br="(\d+)"/.exec(attr)?.[1]);
    if (!r || r - 1 < blockStart || r - 1 >= blockStart + blockHeight) return;
    out.push({
      row: r - 1,
      offset: r - 1 - blockStart,
      height: Number(/\bht="([\d.]+)"/.exec(attr)?.[1]) || null,
      hidden: /\bhidden="1"/.test(attr),
    });
  });
  return out;
}

/**
 * Mở lại những dòng đang bị ẩn trong khối mẫu.
 *
 * Chọn bộ FUR nghĩa là có đổ ảnh phụ. Nhưng nếu mẫu đang là bản VLHT — dòng
 * ảnh phụ cao 300pt bị `hidden="1"` — thì ảnh đổ vào một dòng vô hình: file
 * nặng thêm mà mở ra chẳng thấy gì. Nên mở dòng trước, rồi mới nhân khối, để
 * mọi bản sao đều mở.
 */
export function unhideRows(sheetXml, rows) {
  if (!rows?.length) return sheetXml;
  const can = new Set(rows.map(Number));
  return sheetXml.replace(/<row ([^>]*?)(\/?)>/g, (whole, attr, dong) => {
    const r = Number(/\br="(\d+)"/.exec(attr)?.[1]);
    if (!can.has(r - 1) || !/\bhidden="1"/.test(attr)) return whole;
    return `<row ${attr.replace(/\s*hidden="1"/, '')}${dong}>`;
  });
}

/*
 * Dịch một dòng XML xuống `delta` dòng.
 *
 * Phải dịch ba chỗ: `<row r>`, `<c r>`, và **ref bên trong `<f>`**. Chỗ thứ ba
 * dễ bỏ sót nhất, mà bỏ sót thì bốn ô XLOOKUP của mọi khối đều trỏ về `B10`
 * của khối đầu — cả hồ sơ ghi sai một nhà cung cấp mà không báo gì.
 *
 * Trong công thức thì **không** dịch: ref có `$` neo dòng (`B$10`), và ref của
 * sheet khác (`tblVendor!A5`) — nhận ra nhờ dấu `!` ngay trước.
 */
export function shiftRowXml(xml, delta) {
  if (!delta) return xml;
  const doiRef = (text) => text.replace(
    /(^|[^!$A-Za-z0-9_])(\$?)([A-Z]{1,3})(\$?)(\d+)\b/g,
    (whole, truoc, neoCot, cot, neoDong, dong) => (neoDong
      ? whole
      : `${truoc}${neoCot}${cot}${neoDong}${Number(dong) + delta}`),
  );
  return xml
    .replace(/(<row [^>]*?\br=")(\d+)(")/g, (_, a, r, b) => `${a}${Number(r) + delta}${b}`)
    .replace(/(<c r="[A-Z]+)(\d+)(")/g, (_, a, r, b) => `${a}${Number(r) + delta}${b}`)
    .replace(/<f([^>]*)>([\s\S]*?)<\/f>/g, (_, attr, body) => `<f${attr}>${doiRef(body)}</f>`);
}

/**
 * Nhân khối mẫu ra `count` bản, giữ nguyên mọi thứ gắn vào dòng.
 *
 * Phần dưới khối của mẫu SPEC trống (đo: dòng 19–39 không có chữ nào), nên
 * khối cứ nối tiếp xuống. Nếu mẫu nào có chân trang bên dưới thì phần ấy được
 * đẩy xuống đúng `(count - 1) × blockHeight` dòng.
 */
export function repeatBlock(sheetXml, { blockStart, blockHeight, count }) {
  if (count < 1) throw new Error('Nhóm không có vật liệu nào.');
  const open = sheetXml.indexOf('<sheetData');
  if (open < 0) throw new Error('Sheet mẫu không có <sheetData>.');
  const bodyFrom = sheetXml.indexOf('>', open) + 1;
  const close = sheetXml.indexOf('</sheetData>', bodyFrom);
  const body = close < 0 ? '' : sheetXml.slice(bodyFrom, close);
  const sau = close < 0 ? sheetXml.slice(bodyFrom) : sheetXml.slice(close);

  const rows = [...body.matchAll(/<row [^>]*?(?:\/>|>[\s\S]*?<\/row>)/g)].map((m) => {
    const r = Number(/\br="(\d+)"/.exec(m[0])?.[1] || 0) - 1;
    return { at: r, xml: m[0] };
  });
  const tren = rows.filter((x) => x.at < blockStart);
  const khoi = rows.filter((x) => x.at >= blockStart && x.at < blockStart + blockHeight);
  const duoi = rows.filter((x) => x.at >= blockStart + blockHeight);
  if (!khoi.length) throw new Error('Không thấy dòng nào trong khối mẫu.');

  const ra = [...tren.map((x) => x.xml)];
  for (let i = 0; i < count; i += 1) khoi.forEach((x) => ra.push(shiftRowXml(x.xml, i * blockHeight)));
  duoi.forEach((x) => ra.push(shiftRowXml(x.xml, (count - 1) * blockHeight)));

  const cao = Math.max(...ra.map((x) => Number(/\br="(\d+)"/.exec(x)?.[1] || 0)), 1);
  return `${sheetXml.slice(0, bodyFrom)}${ra.join('')}${sau}`
    .replace(/<dimension ref="([A-Z]+\d+):([A-Z]+)\d+"\/>/, `<dimension ref="$1:$2${cao}"/>`);
}

/*
 * Sheet nhân từ mẫu không được mang theo dấu của bản gốc.
 *
 * `tabSelected`: mẫu lưu lúc đang đứng ở MASTER_TEMPLATE, nhân 27 lần thành 28
 * sheet cùng được chọn. Excel mở ra ở chế độ **[Group]**: sửa một ô ở sheet này
 * là sửa cùng ô ở mọi sheet, không một lời báo — hỏng hồ sơ trong im lặng.
 * `codeName`: tên VBA của sheet, phải duy nhất trong workbook.
 */
export function freshSheetXml(sheetXml) {
  return sheetXml
    .replace(/\s+tabSelected="1"/g, '')
    .replace(/(<sheetPr\b[^>]*?)\s+codeName="[^"]*"/, '$1');
}

/* Đặt phần tử đúng vị trí `CT_Worksheet`: Excel đòi đúng thứ tự, sai là phải "sửa file". */
function insertBefore(xml, tags, element) {
  const at = tags.map((t) => xml.indexOf(`<${t}`)).filter((i) => i >= 0).sort((a, b) => a - b)[0];
  const cho = at ?? xml.indexOf('</worksheet>');
  return `${xml.slice(0, cho)}${element}${xml.slice(cho)}`;
}
const SAU_DRAWING = ['legacyDrawing', 'legacyDrawingHF', 'drawingHF', 'picture', 'oleObjects', 'controls', 'webPublishItems', 'tableParts', 'extLst'];
const SAU_BREAKS = ['colBreaks', 'customProperties', 'cellWatches', 'ignoredErrors', 'smartTags', 'drawing', ...SAU_DRAWING];

/*
 * Vùng in + ngắt trang.
 *
 * Macro không đặt thứ này: Excel chép Print_Area của MASTER_TEMPLATE khi nhân
 * sheet, còn ngắt trang là người dùng tự kéo. Đo trên hồ sơ 8205 đã duyệt: vùng in
 * hết khối cuối và ngắt sau mỗi **2 khối**, đúng ở dòng hiện cuối của khối. Không
 * có ngắt thì Excel cắt ngang khối. Khối có ảnh phụ 300pt (FUR) thì không đủ chỗ
 * cho hai khối một trang.
 */
export function pageLayout(rows, { blockStart, blockHeight, count }) {
  const hien = rows.filter((r) => !r.hidden);
  const cuoi = hien.length ? Math.max(...hien.map((r) => r.offset)) : blockHeight - 1;
  const cao = hien.reduce((n, r) => n + (r.height || 15), 0);
  const moiTrang = cao > 400 ? 1 : 2;
  const dongCuoi = (i) => blockStart + i * blockHeight + cuoi + 1;
  const breaks = [];
  for (let i = moiTrang - 1; i < count - 1; i += moiTrang) breaks.push(dongCuoi(i));
  return { lastRow: dongCuoi(count - 1), breaks, perPage: moiTrang };
}

/** Tên sheet trong công thức: nháy đơn bao ngoài, nháy bên trong nhân đôi **trước** khi thoát XML. */
export const quoteSheetName = (name) => `'${escapeXml(String(name).replace(/'/g, "''"))}'`;

const giaTriO = (v) => `<v>${escapeXml(v)}</v>`;

/*
 * Giá trị đã tính của ô XLOOKUP.
 *
 * Nhân khối giữ nguyên `<v>0</v>` của mẫu, nên hồ sơ mở ra TEL/EMAIL/WEB/LIÊN HỆ
 * đều là 0: Excel cùng phiên bản không tính lại file nó tin là đã tính. Đặt
 * `fullCalcOnLoad` buộc Excel tính lại; còn ghi sẵn giá trị thì công cụ xem trước,
 * trình đọc không tính công thức, và bản in từ chúng vẫn ra đúng.
 */
export function fillLookups(xml, vendorRows, valueAt) {
  return xml.replace(
    /<c r="([A-Z]+\d+)"([^>]*)>(<f>_xlfn\.XLOOKUP\(([A-Z]+\d+),\w+!([A-Z]+):[A-Z]+,\w+!([A-Z]+):[A-Z]+,""\)<\/f>)(?:<v>[^<]*<\/v>)?<\/c>/g,
    (whole, ref, attrs, f, keyRef, keyCol, resCol) => {
      const key = String(valueAt.get(keyRef) ?? '').trim().toLowerCase();
      if (!key) return whole;
      /* XLOOKUP so không phân biệt hoa thường. */
      const hang = vendorRows.find((r) => String(r?.[columnIndex(keyCol)] ?? '').trim().toLowerCase() === key);
      const a = attrs.replace(/\s+t="[^"]*"/, '');
      if (!hang) return `<c r="${ref}"${a} t="str">${f}<v></v></c>`;
      const v = String(hang[columnIndex(resCol)] ?? '').trim();
      return v ? `<c r="${ref}"${a} t="str">${f}${giaTriO(v)}</c>` : `<c r="${ref}"${a}>${f}<v>0</v></c>`;
    },
  );
}

const RELS_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">';
const DRAW_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">';

/**
 * Ghi kế hoạch ra một workbook SPEC.
 *
 * @param {ArrayBuffer} templateBuffer  `SPEC_TEMPLATE.xlsx`
 * @param {object} input
 * @param {object} input.plan      từ `buildSpecPlan`
 * @param {object} input.template  từ `readSpecTemplate`
 * @param {Function} [input.imageAt]  `(row, col) => ảnh của TRACKING | null`
 * @param {Function} [input.onProgress]
 * @returns {Promise<{buffer: ArrayBuffer, report: object}>}
 */
export async function writeSpecWorkbook(templateBuffer, {
  plan, template, imageAt = null, onProgress = null,
}) {
  if (!plan.groups.length) throw new Error('Kế hoạch không có nhóm nào để ghi.');
  const zip = await JSZip.loadAsync(templateBuffer);

  let workbookXml = await zip.file('xl/workbook.xml').async('string');
  let relsXml = await zip.file('xl/_rels/workbook.xml.rels').async('string');
  let typesXml = await zip.file('[Content_Types].xml').async('string');

  /* Sheet khối của mẫu: lấy đường dẫn qua rel id, không đoán theo số. */
  const sheetTag = new RegExp(`<sheet[^>]*name="${template.blockSheet.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*>`).exec(workbookXml);
  if (!sheetTag) throw new Error(`Mẫu không có sheet "${template.blockSheet}".`);
  const blockRelId = /r:id="([^"]*)"/.exec(sheetTag[0])?.[1];
  const blockTarget = new RegExp(`Id="${blockRelId}"[^>]*Target="([^"]*)"`).exec(relsXml)?.[1];
  const blockPath = resolvePart('xl/workbook.xml', blockTarget);
  let blockXml = await zip.file(blockPath).async('string');
  const partOf = (name) => {
    const tag = new RegExp(`<sheet[^>]*name="${escapeXml(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*>`).exec(workbookXml);
    const id = tag && /r:id="([^"]*)"/.exec(tag[0])?.[1];
    const dich = id && new RegExp(`Id="${id}"[^>]*Target="([^"]*)"`).exec(relsXml)?.[1];
    return dich ? resolvePart('xl/workbook.xml', dich) : null;
  };

  /*
   * Chỉ **dòng ảnh phụ** mới được mở, và chỉ khi đang xuất bộ FUR.
   *
   * Mọi dòng ẩn khác là ý của người làm mẫu — dòng GHI CHÚ của mẫu VLHT cũng
   * đang ẩn, mà vẫn được đổ chữ vào; ẩn hay hiện là việc của họ, không phải
   * việc của Ti-MAT. Dòng ảnh phụ là ngoại lệ duy nhất vì nó chính là cái
   * phân biệt hai bộ: đổ ảnh vào một dòng ẩn thì file nặng thêm mà mở ra
   * không thấy gì.
   */
  const neoPhu = imageAnchors(template).find((a) => a.slot === 'sub');
  const canMo = neoPhu && neoPhu.hidden && !(plan.slotsBo || []).includes('sub')
    ? [template.blockStart + neoPhu.offset]
    : [];
  blockXml = unhideRows(blockXml, canMo);
  const blockRelsPath = blockPath.replace(/([^/]+)$/, '_rels/$1.rels');
  const blockRelsXml = zip.file(blockRelsPath) ? await zip.file(blockRelsPath).async('string') : null;

  const geometry = readGeometry(new DOMParser().parseFromString(blockXml, 'application/xml'));
  const media = createMediaStore(zip);
  const rich = createRichImageStore(media);
  const daDungExt = new Set();
  const daDem = new Set();

  const cao = plan.blockHeight;
  const dongKhoi = blockRowsOf(blockXml, template.blockStart, cao);
  const anRa = dongKhoi.filter((r) => r.hidden);
  /* Vùng cột + dòng tiêu đề in: lấy của chính mẫu, không gõ lại. */
  const tenIn = (kieu) => new RegExp(`<definedName name="_xlnm\\.${kieu}"[^>]*>[^<]*!([^<]+)</definedName>`);
  const dinhNghia = [...workbookXml.matchAll(/<definedName [^>]*>[^<]*<\/definedName>/g)].map((m) => m[0])
    .filter((d) => d.includes(`${template.blockSheet}!`) || d.includes(`${template.blockSheet}'!`));
  const vungIn = dinhNghia.map((d) => tenIn('Print_Area').exec(d)?.[1]).find(Boolean) || '$A$1:$F$18';
  const tieuDeIn = dinhNghia.map((d) => tenIn('Print_Titles').exec(d)?.[1]).find(Boolean) || '';
  const [, cotDau, cotCuoi] = /^\$([A-Z]+)\$\d+:\$([A-Z]+)\$\d+$/.exec(vungIn) || [null, 'A', 'F'];

  /* Số thứ tự part mới: đi sau mọi sheet đã có trong gói. */
  let soPart = Object.keys(zip.files).filter((f) => /^xl\/worksheets\/sheet\d+\.xml$/.test(f)).length;
  let soDraw = Object.keys(zip.files).filter((f) => /^xl\/drawings\/drawing\d+\.xml$/.test(f)).length;
  let soRel = (relsXml.match(/<Relationship /g) || []).length;
  const themSheet = [];
  const themIn = [];
  const report = {
    sheets: 0, items: 0, cells: 0, cleared: 0, imagesFloat: 0, imagesInCell: 0,
    hiddenRows: anRa.map((r) => r.offset), blockHeight: cao, skipped: plan.skipped,
    kieu: plan.kieu, slotsBo: plan.slotsBo || [], rowsOpened: canMo,
    /* Byte ảnh thật sự vào gói — con số duy nhất quyết định file nặng hay nhẹ. */
    imageBytes: 0,
  };

  const banSao = freshSheetXml(blockXml);
  for (const group of plan.groups) {
    let xml = repeatBlock(banSao, { blockStart: template.blockStart, blockHeight: cao, count: group.items.length });
    const oDaGhi = new Map();

    /* Đầu trang: điền một lần cho mỗi sheet. */
    plan.head.forEach((h) => {
      xml = writeCell(xml, `${columnLetter(h.col)}${h.row + 1}`, h.value);
      report.cells += 1;
    });

    const anchors = [];
    for (const item of group.items) {
      item.writes.forEach((w) => {
        const ref = `${columnLetter(w.col)}${w.row + 1}`;
        xml = writeCell(xml, ref, w.value);
        oDaGhi.set(ref, w.value);
        report.cells += 1;
      });
      item.clears.forEach((c) => {
        xml = writeCell(xml, `${columnLetter(c.col)}${c.row + 1}`, '');
        report.cleared += 1;
      });

      for (const slot of item.images) {
        const anh = imageAt?.(slot.sourceRow, slot.sourceCol);
        if (!anh) continue;
        await anh.load?.();
        if (!anh.blob) continue;
        /* Đếm trước khi đưa vào kho: kho gộp ảnh trùng byte nên đếm sau sẽ hụt. */
        if (!daDem.has(anh.name)) { daDem.add(anh.name); report.imageBytes += anh.blob.size; }
        const ref = `${columnLetter(slot.col)}${slot.row + 1}`;
        if (slot.kind === 'trong ô') {
          /* Hình trong ô: ghi lại đúng loại đã đọc được, chứ không hạ cấp
             thành hình nổi — mẫu dành sẵn dòng cao 300pt cho nó. */
          const vm = await rich.register(anh);
          if (vm === null) continue;
          xml = writeInCellImage(xml, ref, vm);
          report.imagesInCell += 1;
          daDungExt.add((anh.ext || 'png').toLowerCase());
          continue;
        }
        const entry = await media.register(anh);
        if (!entry) continue;
        const natural = await naturalSize(anh.blob);
        /*
         * Khung mẫu vẽ bằng viền trải nhiều cột nhiều dòng, nên bề ngang và
         * bề cao phải **cộng dồn**, không lấy của một ô. Lấy một ô thì ảnh co
         * lại bằng bề rộng cột C, nằm lọt thỏm trong khung C6:F15.
         */
        const o = slot.box || { rows: 1, cols: 1 };
        let boxCx = 0;
        for (let i = 0; i < o.cols; i += 1) boxCx += geometry.widths.get(slot.col + i) ?? geometry.defaultWidth;
        let boxCy = 0;
        for (let i = 0; i < o.rows; i += 1) boxCy += geometry.heights.get(slot.row + i) ?? geometry.defaultHeight;
        const { cx, cy } = fitInside(
          natural,
          Math.max(EMU_PER_PX, boxCx - CELL_PADDING_EMU * 2),
          Math.max(EMU_PER_PX, boxCy - CELL_PADDING_EMU * 2),
        );
        anchors.push({ entry, slot, cx, cy, boxCx, boxCy });
        report.imagesFloat += 1;
        daDungExt.add((anh.ext || 'png').toLowerCase());
      }
      report.items += 1;
      onProgress?.(report.items, plan.items);
    }

    xml = fillLookups(xml, template.vendorRows || [], oDaGhi);
    const trang = pageLayout(dongKhoi.map((r) => (canMo.includes(template.blockStart + r.offset) ? { ...r, hidden: false } : r)), {
      blockStart: template.blockStart, blockHeight: cao, count: group.items.length,
    });
    themIn.push({ name: group.name, lastRow: trang.lastRow });
    if (trang.breaks.length) {
      const maxCot = columnIndex(cotCuoi);
      xml = insertBefore(xml, SAU_BREAKS, `<rowBreaks count="${trang.breaks.length}" manualBreakCount="${trang.breaks.length}">${trang.breaks.map((id) => `<brk id="${id}" max="${maxCot}" man="1"/>`).join('')}</rowBreaks>`);
    }

    /* ---------------------------------------------------- part của sheet mới */
    soPart += 1;
    const sheetPath = `xl/worksheets/sheet${soPart}.xml`;
    const sheetRels = blockRelsXml
      ? [...blockRelsXml.matchAll(/<Relationship [^>]*\/>/g)].map((m) => m[0]).filter((r) => !/\/drawing"/.test(r))
      : [];

    if (anchors.length) {
      soDraw += 1;
      const drawPath = `xl/drawings/drawing${soDraw}.xml`;
      const list = anchors.map((a, i) => pictureAnchor({
        col: a.slot.col,
        row: a.slot.row,
        offX: Math.round((a.boxCx - a.cx) / 2),
        offY: Math.round((a.boxCy - a.cy) / 2),
        cx: a.cx,
        cy: a.cy,
        id: i + 2,
        name: a.entry.fileName,
        relId: `rIdImg${i + 1}`,
      }));
      zip.file(drawPath, `${DRAW_HEAD}${list.join('')}</xdr:wsDr>`, PART_OPTIONS);
      zip.file(
        `xl/drawings/_rels/drawing${soDraw}.xml.rels`,
        `${RELS_HEAD}${anchors.map((a, i) => `<Relationship Id="rIdImg${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/${a.entry.fileName}"/>`).join('')}</Relationships>`,
        PART_OPTIONS,
      );
      typesXml = typesXml.replace('</Types>', `<Override PartName="/${drawPath}" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/></Types>`);
      const relId = `rIdDraw${soDraw}`;
      sheetRels.push(`<Relationship Id="${relId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing${soDraw}.xml"/>`);
      xml = xml.includes('<drawing ')
        ? xml.replace(/<drawing [^>]*\/>/, `<drawing r:id="${relId}"/>`)
        : insertBefore(xml, SAU_DRAWING, `<drawing r:id="${relId}"/>`);
    }

    zip.file(sheetPath, xml, PART_OPTIONS);
    if (sheetRels.length) zip.file(sheetPath.replace(/([^/]+)$/, '_rels/$1.rels'), `${RELS_HEAD}${sheetRels.join('')}</Relationships>`, PART_OPTIONS);
    typesXml = typesXml.replace('</Types>', `<Override PartName="/${sheetPath}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`);
    soRel += 1;
    themSheet.push({ name: group.name, relId: `rIdSpec${soRel}`, target: `worksheets/sheet${soPart}.xml` });
    report.sheets += 1;
  }

  /* --------------------------------------------- khai sheet mới vào workbook */
  relsXml = relsXml.replace('</Relationships>', `${themSheet
    .map((s) => `<Relationship Id="${s.relId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="${s.target}"/>`)
    .join('')}</Relationships>`);
  const sheetIdCao = Math.max(...[...workbookXml.matchAll(/sheetId="(\d+)"/g)].map((m) => Number(m[1])), 0);
  const soSheetCu = (workbookXml.match(/<sheet [^>]*>/g) || []).length;
  workbookXml = workbookXml.replace('</sheets>', `${themSheet
    .map((s, i) => `<sheet name="${escapeXml(s.name)}" sheetId="${sheetIdCao + i + 1}" r:id="${s.relId}"/>`)
    .join('')}</sheets>`);

  /* Mẫu là khuôn, không phải một trang của hồ sơ: ẩn hẳn, đúng như macro. */
  workbookXml = workbookXml.replace(sheetTag[0], sheetTag[0].replace(/\s+state="[^"]*"/, '').replace(/\s*\/?>$/, ' state="veryHidden"/>'));
  /* Mở ra ở tờ bìa, đúng một sheet được chọn. */
  workbookXml = workbookXml.replace(/\s+activeTab="\d+"/, '');
  zip.file(blockPath, freshSheetXml(blockXml), PART_OPTIONS);
  const tenSheetDau = /<sheet [^>]*name="([^"]*)"/.exec(workbookXml)?.[1];
  const partDau = tenSheetDau && partOf(tenSheetDau.replace(/&amp;/g, '&'));
  if (partDau && partDau !== blockPath) {
    const x = await zip.file(partDau).async('string');
    zip.file(partDau, x.replace(/<sheetView\b(?![^>]*tabSelected)/, '<sheetView tabSelected="1"'), PART_OPTIONS);
  }

  /* Vùng in và tiêu đề in cho từng sheet nhóm; `localSheetId` là thứ tự trong `<sheets>`. */
  const tenSheetIn = quoteSheetName;
  const tenMoi = themIn.flatMap((s, i) => {
    const id = soSheetCu + i;
    const ten = tenSheetIn(s.name);
    return [
      `<definedName name="_xlnm.Print_Area" localSheetId="${id}">${ten}!$${cotDau}$1:$${cotCuoi}$${s.lastRow}</definedName>`,
      ...(tieuDeIn ? [`<definedName name="_xlnm.Print_Titles" localSheetId="${id}">${ten}!${tieuDeIn}</definedName>`] : []),
    ];
  }).join('');
  workbookXml = workbookXml.includes('</definedNames>')
    ? workbookXml.replace('</definedNames>', `${tenMoi}</definedNames>`)
    : workbookXml.replace('</sheets>', `</sheets><definedNames>${tenMoi}</definedNames>`);

  /* Tính lại toàn bộ khi mở — xem `fillLookups`. */
  workbookXml = /<calcPr\b/.test(workbookXml)
    ? workbookXml.replace(/<calcPr\b(?![^>]*fullCalcOnLoad)/, '<calcPr fullCalcOnLoad="1"')
    : workbookXml.replace('</workbook>', '<calcPr fullCalcOnLoad="1"/></workbook>');

  /* Bìa lót: mọi ô lấy từ đây, kể cả `Bia!A12 = BiaLot!B9&"-"&BiaLot!B8`. */
  for (const o of plan.cover || []) {
    const part = partOf(o.sheet);
    if (!part) continue;
    const x = await zip.file(part).async('string');
    zip.file(part, writeCell(x, `${columnLetter(o.col)}${o.row + 1}`, o.value), PART_OPTIONS);
    report.cells += 1;
  }

  /* Đuôi ảnh nào chưa khai trong [Content_Types] thì khai thêm. */
  daDungExt.forEach((ext) => {
    if (!IMAGE_CONTENT_TYPES[ext] || typesXml.includes(`Extension="${ext}"`)) return;
    typesXml = typesXml.replace('<Types', '<Types').replace(
      /(<Types[^>]*>)/,
      `$1<Default Extension="${ext}" ContentType="${IMAGE_CONTENT_TYPES[ext]}"/>`,
    );
  });

  /* Hình trong ô cần cả một bộ part richData, và rel riêng ở workbook. */
  if (rich.size) {
    Object.entries(rich.parts()).forEach(([path, xml]) => zip.file(path, xml, PART_OPTIONS));
    Object.entries(RICH_DATA_CONTENT_TYPES).forEach(([path, type]) => {
      if (typesXml.includes(`PartName="/${path}"`)) return;
      typesXml = typesXml.replace('</Types>', `<Override PartName="/${path}" ContentType="${type}"/></Types>`);
    });
    RICH_DATA_WORKBOOK_RELS.forEach((rel) => {
      if (relsXml.includes(`Target="${rel.target}"`)) return;
      relsXml = relsXml.replace('</Relationships>', `<Relationship Id="${rel.id}" Type="${rel.type}" Target="${rel.target}"/></Relationships>`);
    });
  }

  /*
   * `calcChain.xml` là thứ tự tính của mẫu cũ. Mẫu có bốn ô XLOOKUP, nhân khối
   * ra là sinh thêm hàng trăm ô công thức mới — để lại chuỗi tính cũ thì Excel
   * báo file hỏng. Bỏ đi, Excel tự dựng lại khi mở.
   */
  zip.remove('xl/calcChain.xml');

  zip.file('xl/workbook.xml', workbookXml, PART_OPTIONS);
  zip.file('xl/_rels/workbook.xml.rels', relsXml, PART_OPTIONS);
  zip.file('[Content_Types].xml', typesXml, PART_OPTIONS);

  /*
   * Gỡ `calcChain.xml` thì liên kết trỏ tới nó thành liên kết treo, và Excel
   * từ chối cả gói vì một liên kết treo. Hai đường xuất đang có đều dọn rồi
   * soát trước khi đóng gói; đường này theo đúng nếp ấy.
   */
  const deadRels = await dropDeadRels(zip);
  const problems = await checkWorkbookZip(zip);

  return {
    buffer: await zip.generateAsync({ type: 'arraybuffer' }),
    report: { ...report, deadRels, problems },
  };
}
