/*
 * Lớp vẽ của OOXML: hình học ô, kho ảnh, neo hình nổi, và **hình trong ô**.
 *
 * Tách ra khỏi `matExport.js` để bộ ghi SPEC (`specWrite.js`) dùng chung chứ
 * không nhân bản. Phần duy nhất đáng nhân bản ở đây là không có phần nào: mã
 * OOXML sai một thuộc tính là Excel báo file hỏng, nên một bản là đủ.
 *
 * `createRichImageStore` là chỗ ghi ra "hình trong ô" — đúng loại hình mà macro
 * VBA không đọc được (xem docs/DOI-CHIEU-SPEC.md), nên Ti-MAT vừa đọc được vừa
 * ghi được nó.
 */
export function escapeXml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

/* JSZip: thư mục nằm trong tên part, đừng tạo mục riêng cho nó. */
export const PART_OPTIONS = { createFolders: false };

export const IN_CELL_IMAGE_VALUE = '#VALUE!';
export function writeInCellImage(sheetXml, ref, vm) {
  const pattern = new RegExp(`<c r="${ref}"([^>]*?)(/>|>[\\s\\S]*?</c>)`);
  const match = sheetXml.match(pattern);
  const attrs = match
    ? match[1].replace(/\s+t="[^"]*"/g, '').replace(/\s+vm="[^"]*"/g, '').trimEnd()
    : '';
  const cellXml = `<c r="${ref}"${attrs} t="e" vm="${vm}"><v>${IN_CELL_IMAGE_VALUE}</v></c>`;
  if (match) return sheetXml.replace(pattern, cellXml);

  const rowNumber = Number(ref.replace(/^[A-Z]+/, ''));
  const rowPattern = new RegExp(`(<row r="${rowNumber}"[^>]*>)([\\s\\S]*?)(</row>)`);
  const rowMatch = sheetXml.match(rowPattern);
  if (!rowMatch) return sheetXml;
  const target = columnIndex(ref);
  const cells = [...rowMatch[2].matchAll(/<c r="([A-Z]+)\d+"[\s\S]*?(?:\/>|<\/c>)/g)];
  const after = cells.find((cell) => columnIndex(cell[1]) > target);
  const inner = after ? rowMatch[2].replace(after[0], `${cellXml}${after[0]}`) : `${rowMatch[2]}${cellXml}`;
  return sheetXml.replace(rowPattern, `${rowMatch[1]}${inner}${rowMatch[3]}`);
}

/**
 * Rich values for in-cell images. One entry per unique picture; a picture used
 * by several materials is written once and referenced from every cell.
 */
export function createRichImageStore(media) {
  const byFile = new Map();
  const order = [];

  return {
    get size() { return order.length; },
    /** @returns {Promise<number|null>} the 1-based `vm` index for this picture. */
    async register(image) {
      const entry = await media.register(image);
      if (!entry) return null;
      if (byFile.has(entry.fileName)) return byFile.get(entry.fileName);
      order.push(entry);
      const vm = order.length;
      byFile.set(entry.fileName, vm);
      return vm;
    },
    parts() {
      const rels = order
        .map((entry, index) => `<Relationship Id="rIdRv${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/${entry.fileName}"/>`)
        .join('');
      const relList = order.map((_, index) => `<rel r:id="rIdRv${index + 1}"/>`).join('');
      /*
       * `<v>{i}</v>` is the LocalImageIdentifier — the position in
       * richValueRel.xml. `<v>5</v>` is CalcOrigin, the value Excel itself
       * writes for a picture a person placed by hand.
       */
      const values = order.map((_, index) => `<rv s="0"><v>${index}</v><v>5</v></rv>`).join('');
      const future = order.map((_, index) => `<bk><extLst><ext uri="{3e2802c4-a4d2-4d8b-9148-e3be6c30e623}"><xlrd:rvb i="${index}"/></ext></extLst></bk>`).join('');
      const valueMeta = order.map((_, index) => `<bk><rc t="1" v="${index}"/></bk>`).join('');
      const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

      return {
        'xl/richData/_rels/richValueRel.xml.rels': `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}</Relationships>`,
        'xl/richData/richValueRel.xml': `${head}<richValueRels xmlns="http://schemas.microsoft.com/office/spreadsheetml/2022/richvaluerel" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${relList}</richValueRels>`,
        'xl/richData/rdrichvalue.xml': `${head}<rvData xmlns="http://schemas.microsoft.com/office/spreadsheetml/2017/richdata" count="${order.length}">${values}</rvData>`,
        'xl/richData/rdrichvaluestructure.xml': `${head}<rvStructures xmlns="http://schemas.microsoft.com/office/spreadsheetml/2017/richdata" count="1"><s t="_localImage"><k n="_rvRel:LocalImageIdentifier" t="i"/><k n="CalcOrigin" t="i"/></s></rvStructures>`,
        'xl/richData/rdRichValueTypes.xml': `${head}<rvTypesInfo xmlns="http://schemas.microsoft.com/office/spreadsheetml/2017/richdata2" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" mc:Ignorable="x" xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><global><keyFlags><key name="_Self"><flag name="ExcludeFromFile" value="1"/><flag name="ExcludeFromCalcComparison" value="1"/></key><key name="_DisplayString"><flag name="ExcludeFromCalcComparison" value="1"/></key><key name="_Flags"><flag name="ExcludeFromCalcComparison" value="1"/></key><key name="_Format"><flag name="ExcludeFromCalcComparison" value="1"/></key><key name="_SubLabel"><flag name="ExcludeFromCalcComparison" value="1"/></key><key name="_Attribution"><flag name="ExcludeFromCalcComparison" value="1"/></key><key name="_Icon"><flag name="ExcludeFromCalcComparison" value="1"/></key><key name="_Display"><flag name="ExcludeFromCalcComparison" value="1"/></key><key name="_CanonicalPropertyNames"><flag name="ExcludeFromCalcComparison" value="1"/></key><key name="_ClassificationId"><flag name="ExcludeFromCalcComparison" value="1"/></key></keyFlags></global></rvTypesInfo>`,
        'xl/metadata.xml': `${head}<metadata xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:xlrd="http://schemas.microsoft.com/office/spreadsheetml/2017/richdata"><metadataTypes count="1"><metadataType name="XLRICHVALUE" minSupportedVersion="120000" copy="1" pasteAll="1" pasteValues="1" merge="1" splitFirst="1" rowColShift="1" clearFormats="1" clearComments="1" assign="1" coerce="1"/></metadataTypes><futureMetadata name="XLRICHVALUE" count="${order.length}">${future}</futureMetadata><valueMetadata count="${order.length}">${valueMeta}</valueMetadata></metadata>`,
      };
    },
  };
}

export const RICH_DATA_CONTENT_TYPES = {
  'xl/metadata.xml': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheetMetadata+xml',
  'xl/richData/richValueRel.xml': 'application/vnd.ms-excel.richvaluerel+xml',
  'xl/richData/rdrichvalue.xml': 'application/vnd.ms-excel.rdrichvalue+xml',
  'xl/richData/rdrichvaluestructure.xml': 'application/vnd.ms-excel.rdrichvaluestructure+xml',
  'xl/richData/rdRichValueTypes.xml': 'application/vnd.ms-excel.rdrichvaluetypes+xml',
};

export const RICH_DATA_WORKBOOK_RELS = [
  { id: 'rIdTiMatMeta', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/sheetMetadata', target: 'metadata.xml' },
  { id: 'rIdTiMatRvRel', type: 'http://schemas.microsoft.com/office/2022/10/relationships/richValueRel', target: 'richData/richValueRel.xml' },
  { id: 'rIdTiMatRv', type: 'http://schemas.microsoft.com/office/2017/06/relationships/rdRichValue', target: 'richData/rdrichvalue.xml' },
  { id: 'rIdTiMatRvStruct', type: 'http://schemas.microsoft.com/office/2017/06/relationships/rdRichValueStructure', target: 'richData/rdrichvaluestructure.xml' },
  { id: 'rIdTiMatRvTypes', type: 'http://schemas.microsoft.com/office/2017/06/relationships/rdRichValueTypes', target: 'richData/rdRichValueTypes.xml' },
];

/*
 * Cells the form has already answered for itself.
 *
 * The blank form paints them orange: CONTRACT REF. reads "N/A" down the sheet,
 * Warranty reads "Thỏa thuận hợp đồng/ Contract Agreement", and the factory
 * inspection and packing rows read "N/A" right across. Those are the form's
 * own words, fixed by the contract rather than derived from any submission, so
 * Ti-MAT leaves them exactly as the template wrote them.
 *
 * Older revisions of the form carry no orange at all; there the set is empty
 * and every cell is Ti-MAT's to fill, which is the behaviour that shipped
 * before this rule existed.
 */

export const EMU_PER_PX = 9525;
export const EMU_PER_POINT = 12700;
export const DEFAULT_COL_CHARS = 8.43;
export const DEFAULT_ROW_POINTS = 15;
export const CELL_PADDING_EMU = 3 * EMU_PER_PX;

export const IMAGE_CONTENT_TYPES = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  bmp: 'image/bmp',
};

/** Column widths and row heights of the template, in EMU. */
export function readGeometry(doc) {
  const widths = new Map();
  [...doc.getElementsByTagName('col')].forEach((col) => {
    const width = Number(col.getAttribute('width'));
    if (!width) return;
    const min = Number(col.getAttribute('min') || 1);
    const max = Number(col.getAttribute('max') || min);
    for (let index = min; index <= Math.min(max, min + 200); index += 1) {
      widths.set(index - 1, Math.round((width * 7 + 5) * EMU_PER_PX));
    }
  });

  const heights = new Map();
  [...doc.getElementsByTagName('row')].forEach((row) => {
    const ht = row.getAttribute('ht');
    if (ht) heights.set(Number(row.getAttribute('r')) - 1, Math.round(Number(ht) * EMU_PER_POINT));
  });

  const format = doc.getElementsByTagName('sheetFormatPr')[0];
  return {
    widths,
    heights,
    defaultWidth: Math.round(((Number(format?.getAttribute('defaultColWidth')) || DEFAULT_COL_CHARS) * 7 + 5) * EMU_PER_PX),
    defaultHeight: Math.round((Number(format?.getAttribute('defaultRowHeight')) || DEFAULT_ROW_POINTS) * EMU_PER_POINT),
  };
}

/** Natural pixel size of a picture, needed to keep its aspect ratio. */
export async function naturalSize(blob) {
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(blob);
    const size = { width: bitmap.width, height: bitmap.height };
    bitmap.close?.();
    return size;
  }
  const url = URL.createObjectURL(blob);
  try {
    return await new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
      image.onerror = () => reject(new Error('Không đọc được kích thước ảnh.'));
      image.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Fit inside the cell box without distorting, and never upscale past native size. */
export function fitInside(natural, boxCx, boxCy) {
  const nativeCx = natural.width * EMU_PER_PX;
  const nativeCy = natural.height * EMU_PER_PX;
  const scale = Math.min(boxCx / nativeCx, boxCy / nativeCy, 1);
  return { cx: Math.round(nativeCx * scale), cy: Math.round(nativeCy * scale) };
}

export function pictureAnchor({ col, row, offX, offY, cx, cy, id, name, relId }) {
  return [
    '<xdr:oneCellAnchor>',
    `<xdr:from><xdr:col>${col}</xdr:col><xdr:colOff>${offX}</xdr:colOff><xdr:row>${row}</xdr:row><xdr:rowOff>${offY}</xdr:rowOff></xdr:from>`,
    `<xdr:ext cx="${cx}" cy="${cy}"/>`,
    '<xdr:pic>',
    `<xdr:nvPicPr><xdr:cNvPr id="${id}" name="${escapeXml(name)}"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr>`,
    `<xdr:blipFill><a:blip xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="${relId}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>`,
    `<xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr>`,
    '</xdr:pic>',
    '<xdr:clientData/>',
    '</xdr:oneCellAnchor>',
  ].join('');
}

/**
 * Lay one cell's pictures out inside the box the form already gives that cell.
 * Several pictures share the width; each keeps its own aspect ratio.
 */
export async function anchorsForCell({ images, col, row, geometry, media, used, idSeed }) {
  const boxCx = geometry.widths.get(col) ?? geometry.defaultWidth;
  const boxCy = geometry.heights.get(row) ?? geometry.defaultHeight;
  const usableCx = Math.max(EMU_PER_PX, boxCx - CELL_PADDING_EMU * 2);
  const usableCy = Math.max(EMU_PER_PX, boxCy - CELL_PADDING_EMU * 2);
  const share = Math.floor(usableCx / images.length);

  const out = [];
  let cursor = CELL_PADDING_EMU;
  for (let index = 0; index < images.length; index += 1) {
    const image = images[index];
    const entry = await media.register(image);
    if (!entry) continue;
    used?.set(entry.fileName, entry);
    const { cx, cy } = fitInside(entry.natural, share, usableCy);
    out.push(pictureAnchor({
      col,
      row,
      // Centre the picture in its share of the cell; the cell itself is untouched.
      offX: cursor + Math.max(0, Math.round((share - cx) / 2)),
      offY: Math.max(0, Math.round((boxCy - cy) / 2)),
      cx,
      cy,
      id: idSeed + index,
      name: image.name || `Picture ${index + 1}`,
      relId: entry.relId,
    }));
    cursor += share;
  }
  return out;
}

/**
 * Lay one picture inside a merged pane.
 *
 * The pane spans several columns and rows, so its box is the sum of what the
 * template gives them. As everywhere else the picture is fitted to the box and
 * never enlarged past its own pixels: full resolution goes into the file, only
 * the displayed rectangle is bounded.
 */
export async function anchorsForPane({ image, pane, geometry, media, used, idSeed }) {
  const entry = await media.register(image);
  if (!entry) return [];
  used?.set(entry.fileName, entry);

  let boxCx = 0;
  for (let col = pane.left; col <= pane.right; col += 1) {
    boxCx += geometry.widths.get(col) ?? geometry.defaultWidth;
  }
  let boxCy = 0;
  for (let row = pane.top; row <= pane.bottom; row += 1) {
    boxCy += geometry.heights.get(row) ?? geometry.defaultHeight;
  }

  const usableCx = Math.max(EMU_PER_PX, boxCx - CELL_PADDING_EMU * 2);
  const usableCy = Math.max(EMU_PER_PX, boxCy - CELL_PADDING_EMU * 2);
  const { cx, cy } = fitInside(entry.natural, usableCx, usableCy);

  return [pictureAnchor({
    col: pane.left,
    row: pane.top,
    offX: Math.max(0, Math.round((boxCx - cx) / 2)),
    offY: Math.max(0, Math.round((boxCy - cy) / 2)),
    cx,
    cy,
    id: idSeed,
    name: image.name || `Pane ${pane.side}`,
    relId: entry.relId,
  })];
}

/**
 * Shared media store for the exported workbook.
 *
 * The same picture is reused by many materials, so each unique source file is
 * written once, byte for byte, and referenced from every drawing that needs it.
 */
/** Vân tay của đúng khối byte ảnh — để hai mã dùng chung một tấm thì chỉ lưu một lần. */
export async function imageFingerprint(buffer) {
  try {
    const hash = await crypto.subtle.digest('SHA-256', buffer);
    return [...new Uint8Array(hash).slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return null;   /* Không băm được thì quay về so theo tên file, như trước. */
  }
}

export function createMediaStore(zip) {
  const byName = new Map();
  const byHash = new Map();
  let seq = 0;

  return {
    entries: byName,
    async register(image) {
      if (!image?.blob) return null;
      const key = image.name || `img${seq}`;
      if (byName.has(key)) return byName.get(key);

      const ext = (image.ext || 'png').toLowerCase();
      const contentType = IMAGE_CONTENT_TYPES[ext];
      if (!contentType) return null;

      /*
       * Ảnh y hệt nhau (cùng byte) chỉ vào file **một lần** (1.3.4). Hồ sơ đầy
       * đủ hay dùng chung một tấm cho nhiều mã; lưu lặp làm file phình lên
       * hàng chục MB, và file càng nặng thì Excel càng dễ ì hoặc bung.
       */
      const buffer = await image.blob.arrayBuffer();
      const print = await imageFingerprint(buffer);
      if (print && byHash.has(print)) {
        const shared = byHash.get(print);
        byName.set(key, shared);
        return shared;
      }

      seq += 1;
      /*
       * Tên phần trong gói .xlsx phải là URI hợp lệ (1.3.5, user 21/09).
       *
       * Ô gom hai mã xuống dòng ("SA-LM01a
SA-LM01.1") làm tên ảnh spec mang
       * luôn ký tự xuống dòng → `xl/media/timat-32-spec-goc-SA-LM01a
SA-LM01.1.png`.
       * Excel từ chối cả gói: "We found a problem with some content". Hai mã ấy
       * chỉ có khi xuất đủ mã, nên hồ sơ ít mã vẫn mở được — đúng triệu chứng
       * user báo. Giữ chữ cái, số, chấm, gạch; mọi thứ khác thành gạch nối.
       */
      const safeKey = String(key).replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || `img${seq}`;
      const fileName = `timat-${seq}-${safeKey}`;
      // Original bytes, untouched: full resolution goes into the file.
      /*
       * Ảnh vào file **không nén lại** (1.3.7). PNG/JPEG đã nén sẵn: đo trên hồ
       * sơ 79 mã (78 MB ảnh) thì ép nén lần nữa tốn 4,1 giây và chỉ bớt 0,1 MB
       * — tức gần như toàn bộ thời gian xuất file là công vô ích.
       */
      zip.file(`xl/media/${fileName}`, buffer, { ...PART_OPTIONS, compression: 'STORE' });
      const entry = {
        fileName,
        ext,
        contentType,
        relId: `rIdImg${seq}`,
        natural: await naturalSize(image.blob),
        bytes: image.blob.size,
      };
      byName.set(key, entry);
      if (print) byHash.set(print, entry);
      return entry;
    },
  };
}
