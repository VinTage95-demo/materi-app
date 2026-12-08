import JSZip from 'jszip';

/*
 * Ti-MAT exact MAT form write-back.
 *
 * The template `public/templates/8412_SAMR_MAT_FORM.xlsx` is a byte copy of the
 * project form `8412_SAMR_MAT FORM.xlsx`. We patch only the cells the user is
 * responsible for and re-zip everything else untouched, so styles, merges,
 * print setup, the logo drawing and the Table137 definition survive the export.
 *
 * Sheet `MAT` layout learned from the template XML:
 *   C4 (merged C4:D4)  Material Type / Loai vat lieu
 *   C5 (merged C5:D5)  Applied Location / Vi tri lap dat
 *   H3                 date serial feeding the `Date: ...` formula in A3
 *   rows 7-18          C contract ref, D requirement, E proposal, F evaluation
 *   row 8              image row, 150pt tall, reserved for the approved photo
 */

export const MAT_TEMPLATE_PATH = 'templates/8412_SAMR_MAT_FORM.xlsx';

const SHEET_PATH = 'xl/worksheets/sheet1.xml';
const DRAWING_PATH = 'xl/drawings/drawing1.xml';
const DRAWING_RELS_PATH = 'xl/drawings/_rels/drawing1.xml.rels';
const CONTENT_TYPES_PATH = '[Content_Types].xml';

// JSZip adds parent folder entries by default; the template package lists parts only.
const PART_OPTIONS = { createFolders: false };

const FIRST_DATA_ROW = 7;
const IMAGE_ROW = 8;

// Cell box available for the approved photo inside E8, in device pixels at 96dpi.
// Column E width 51 chars is about 362px, row 8 height 150pt is 200px. Keep a margin.
const IMAGE_BOX_PX = { w: 348, h: 188 };
const EMU_PER_PX = 9525;

function escapeXml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function columnOf(ref) {
  return ref.replace(/\d+$/, '');
}

function rowOf(ref) {
  return Number(ref.replace(/^[A-Z]+/, ''));
}

function columnIndex(letters) {
  return [...letters].reduce((acc, char) => acc * 26 + (char.charCodeAt(0) - 64), 0) - 1;
}

function cellPattern(ref) {
  return new RegExp(`<c r="${ref}"([^>]*?)(/>|>[\\s\\S]*?</c>)`);
}

/**
 * Replace the body of an existing cell, keeping its `s=` style attribute.
 * Cells absent from the template are inserted in column order so the sheet
 * stays schema-valid.
 */
function writeCell(sheetXml, ref, body, extraAttrs = '') {
  const pattern = cellPattern(ref);
  const match = sheetXml.match(pattern);
  if (match) {
    const attrs = match[1].replace(/\s+t="[^"]*"/g, '').trimEnd();
    return sheetXml.replace(pattern, `<c r="${ref}"${attrs}${extraAttrs}>${body}</c>`);
  }
  return insertCell(sheetXml, ref, `<c r="${ref}"${extraAttrs}>${body}</c>`);
}

function insertCell(sheetXml, ref, cellXml) {
  const row = rowOf(ref);
  const target = columnIndex(columnOf(ref));
  const rowPattern = new RegExp(`(<row r="${row}"[^>]*>)([\\s\\S]*?)(</row>)`);
  const rowMatch = sheetXml.match(rowPattern);
  if (!rowMatch) return sheetXml;
  const cells = [...rowMatch[2].matchAll(/<c r="([A-Z]+)\d+"[\s\S]*?(?:\/>|<\/c>)/g)];
  const after = cells.find((cell) => columnIndex(cell[1]) > target);
  const body = after
    ? rowMatch[2].replace(after[0], `${cellXml}${after[0]}`)
    : `${rowMatch[2]}${cellXml}`;
  return sheetXml.replace(rowPattern, `${rowMatch[1]}${body}${rowMatch[3]}`);
}

function writeText(sheetXml, ref, text) {
  const clean = String(text ?? '').trim();
  if (!clean) return writeCell(sheetXml, ref, '');
  const body = `<is><t xml:space="preserve">${escapeXml(clean)}</t></is>`;
  return writeCell(sheetXml, ref, body, ' t="inlineStr"');
}

function writeNumber(sheetXml, ref, value) {
  return writeCell(sheetXml, ref, `<v>${value}</v>`);
}

function excelSerial(date) {
  const utc = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.round((utc - Date.UTC(1899, 11, 30)) / 86400000);
}

function formatDdMmYyyy(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
}

/** Refresh the cached result of the `Date: ...` formula in A3 without dropping the formula. */
function writeFormDate(sheetXml, date) {
  const pattern = cellPattern('A3');
  const match = sheetXml.match(pattern);
  let next = sheetXml;
  if (match && match[2].includes('<f>')) {
    const formula = match[2].match(/<f>[\s\S]*?<\/f>/)[0];
    const attrs = match[1].replace(/\s+t="[^"]*"/g, '').trimEnd();
    next = next.replace(pattern, `<c r="A3"${attrs} t="str">${formula}<v>Date: ${escapeXml(formatDdMmYyyy(date))}</v></c>`);
  }
  return writeNumber(next, 'H3', excelSerial(date));
}

function imageExtension(path) {
  const match = String(path).toLowerCase().match(/\.(png|jpe?g|gif)$/);
  if (!match) return null;
  return match[1] === 'jpeg' ? 'jpg' : match[1];
}

async function loadImageAsset(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Không tải được ảnh approved (${response.status}).`);
  const bytes = await response.arrayBuffer();
  const url = URL.createObjectURL(new Blob([bytes]));
  try {
    const size = await new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
      image.onerror = () => reject(new Error('Ảnh approved không đọc được kích thước.'));
      image.src = url;
    });
    return { bytes, ...size };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Fit the photo inside the E8 box without distorting it. */
function fitImage(width, height) {
  const scale = Math.min(IMAGE_BOX_PX.w / width, IMAGE_BOX_PX.h / height, 1);
  return {
    cx: Math.round(width * scale * EMU_PER_PX),
    cy: Math.round(height * scale * EMU_PER_PX),
  };
}

function nextRelationshipId(relsXml) {
  const ids = [...relsXml.matchAll(/Id="rId(\d+)"/g)].map((match) => Number(match[1]));
  return `rId${Math.max(0, ...ids) + 1}`;
}

function nextDrawingId(drawingXml) {
  const ids = [...drawingXml.matchAll(/<xdr:cNvPr id="(\d+)"/g)].map((match) => Number(match[1]));
  return Math.max(1, ...ids) + 1;
}

async function embedApprovedImage(zip, { path, code }) {
  const extension = imageExtension(path);
  if (!extension) throw new Error(`Định dạng ảnh approved chưa hỗ trợ: ${path}`);
  const asset = await loadImageAsset(path);
  const slug = String(code || 'material').toLowerCase().replace(/[^a-z0-9-]/g, '');
  const mediaName = `timat-${slug}.${extension}`;

  zip.file(`xl/media/${mediaName}`, asset.bytes, PART_OPTIONS);

  const contentTypes = await zip.file(CONTENT_TYPES_PATH).async('string');
  if (!new RegExp(`Default Extension="${extension}"`).test(contentTypes)) {
    const mime = extension === 'jpg' ? 'image/jpeg' : `image/${extension}`;
    zip.file(CONTENT_TYPES_PATH, contentTypes.replace('<Default Extension="png"', `<Default Extension="${extension}" ContentType="${mime}"/><Default Extension="png"`), PART_OPTIONS);
  }

  const rels = await zip.file(DRAWING_RELS_PATH).async('string');
  const relId = nextRelationshipId(rels);
  zip.file(DRAWING_RELS_PATH, rels.replace('</Relationships>', `<Relationship Id="${relId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/${mediaName}"/></Relationships>`), PART_OPTIONS);

  const drawing = await zip.file(DRAWING_PATH).async('string');
  const { cx, cy } = fitImage(asset.width, asset.height);
  const pictureId = nextDrawingId(drawing);
  const offsetX = Math.round(Math.max(0, (IMAGE_BOX_PX.w - cx / EMU_PER_PX) / 2) * EMU_PER_PX);
  const offsetY = Math.round(Math.max(0, (IMAGE_BOX_PX.h - cy / EMU_PER_PX) / 2) * EMU_PER_PX);
  const anchor = [
    '<xdr:oneCellAnchor>',
    `<xdr:from><xdr:col>4</xdr:col><xdr:colOff>${offsetX}</xdr:colOff><xdr:row>${IMAGE_ROW - 1}</xdr:row><xdr:rowOff>${offsetY}</xdr:rowOff></xdr:from>`,
    `<xdr:ext cx="${cx}" cy="${cy}"/>`,
    '<xdr:pic>',
    `<xdr:nvPicPr><xdr:cNvPr id="${pictureId}" name="${escapeXml(code || 'Approved material')}" descr="${escapeXml(path)}"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr>`,
    `<xdr:blipFill><a:blip xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="${relId}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>`,
    `<xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr>`,
    '</xdr:pic>',
    '<xdr:clientData/>',
    '</xdr:oneCellAnchor>',
  ].join('');
  zip.file(DRAWING_PATH, drawing.replace('</xdr:wsDr>', `${anchor}</xdr:wsDr>`), PART_OPTIONS);

  return { mediaName, width: asset.width, height: asset.height };
}

/**
 * Build the filled MAT workbook from the project template.
 *
 * @param {object}  input
 * @param {object}  input.material    selected Tracking material
 * @param {Array}   input.mappedRows  rows in template order (sheet row 7 -> 18)
 * @param {boolean} input.embedImage  place the approved photo in E8
 * @param {Date}    input.date        export date written into H3
 * @returns {Promise<{blob: Blob, fileName: string, image: object|null, rowsWritten: number}>}
 */
export async function buildMatWorkbook({ material, mappedRows, embedImage = true, date = new Date() }) {
  if (!material) throw new Error('Chưa chọn material để xuất MAT form.');
  if (!mappedRows?.length) throw new Error('Chưa có dòng mapping nào để ghi vào MAT form.');

  const response = await fetch(MAT_TEMPLATE_PATH);
  if (!response.ok) throw new Error(`Không tải được template MAT (${response.status}).`);
  const zip = await JSZip.loadAsync(await response.arrayBuffer());

  let sheet = await zip.file(SHEET_PATH).async('string');
  sheet = writeText(sheet, 'C4', [material.code, material.item].filter(Boolean).join(' - '));
  sheet = writeText(sheet, 'C5', material.location);
  sheet = writeFormDate(sheet, date);

  let image = null;
  if (embedImage && material.approvedImage) {
    image = await embedApprovedImage(zip, { path: material.approvedImage, code: material.code });
  }

  mappedRows.forEach((row, index) => {
    const sheetRow = FIRST_DATA_ROW + index;
    sheet = writeText(sheet, `C${sheetRow}`, row.contractRef);
    sheet = writeText(sheet, `D${sheetRow}`, row.requirement);
    // The photo itself carries row 8; a text placeholder there would sit under it.
    const proposal = sheetRow === IMAGE_ROW && image ? '' : row.value;
    sheet = writeText(sheet, `E${sheetRow}`, proposal);
    sheet = writeText(sheet, `F${sheetRow}`, row.evaluation);
  });

  zip.file(SHEET_PATH, sheet, PART_OPTIONS);

  const blob = await zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    compression: 'DEFLATE',
  });

  return {
    blob,
    fileName: `${material.code || 'TIMAT'}_MAT_FORM.xlsx`,
    image,
    rowsWritten: mappedRows.length,
  };
}
