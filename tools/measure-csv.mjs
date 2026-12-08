import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { installDom, arrayBufferOf, encodeWindows1258, excelGrid, excelText } from './node-env.mjs';

/*
 * Đo đường CSV trên file thật.
 *
 * Lấy Tracking .xlsx của một dự án, ghi ra CSV theo đúng ba cách Excel "Save
 * As" ghi (CSV UTF-8 / CSV ANSI tiếng Việt / Unicode Text), đọc lại bằng
 * đường CSV rồi so với đường .xlsx ở ba tầng:
 *
 *   bản ghi     cùng cấu hình vùng của dự án — chỉ đo khác biệt do bộ đọc
 *   đoán mới    như một người nạp CSV lần đầu: dòng tiêu đề, vùng, mapping tự đoán
 *   file xuất   dựng hồ sơ MAT từ cả hai, so từng ô của từng sheet
 *
 * Chỉ đọc `data/`. File CSV sinh ra nằm ở `output/csv-check/` (không vào git).
 *
 *   node tools/measure-csv.mjs [projectId]
 */

installDom();
const xlsx = await import('../src/xlsx.js');
const { buildRecords, guessZones, guessZoneMapping } = await import('../src/tracking.js');
const { buildMatWorkbook } = await import('../src/matExport.js');

const projectId = process.argv[2] || '1788236379878';
/* Store cua app va file nguoi dung nap vao deu khong nam trong git (xem
   `.gitignore`): cong cu nay chi do duoc o noi co du lieu lam viec that. */
const STORE = 'data/timat-projects.json';
if (!existsSync(STORE)) { console.log('BO QUA: không thấy store trong data/'); process.exit(0); }
const store = JSON.parse(readFileSync(STORE, 'utf8'));
const project = (store.projects || store).find((p) => String(p.id) === projectId);
if (!project) throw new Error(`Không có dự án ${projectId}`);
const config = project.extract;
const trackingName = project.sources.tracking[0].storedName || project.sources.tracking[0].name;
const formName = project.sources.form[0].storedName || project.sources.form[0].name;
const TRACKING = `data/uploads/${project.id}/tracking/${trackingName}`;
const FORM = `data/uploads/${project.id}/form/${formName}`;
if (!existsSync(TRACKING)) { console.log('BO QUA: không thấy file Tracking trong data/uploads/'); process.exit(0); }
if (!existsSync(FORM)) { console.log('BO QUA: không thấy file Form trong data/uploads/'); process.exit(0); }
const trackingBytes = readFileSync(TRACKING);
const formBytes = readFileSync(FORM);
const custom = { fields: config.customFields || [], mapping: config.customMapping || {} };

const timed = async (work) => { const t = performance.now(); const value = await work(); return [value, Math.round(performance.now() - t)]; };

/* ---------------------------------------------------------------- mốc .xlsx */
const [bookA, msA] = await timed(() => xlsx.readWorkbook(arrayBufferOf(trackingBytes), trackingName));
const sheetA = bookA.sheets.find((s) => s.name === config.sheet);
const recordsA = buildRecords(xlsx.dataRows(sheetA.rows, config.headerRow), config.mapping, xlsx.imagesByCell(sheetA.images), custom);

/* Ghi CSV như Excel "Save As" — xem `excelGrid` trong node-env.mjs về cái bẫy của SheetJS. */
const grid = await excelGrid(trackingBytes, config.sheet);
const csvText = excelText(grid, ',');
const tsvText = excelText(grid, '\t');
const lostIn1258 = [];
const variants = [
  { label: 'CSV UTF-8 (BOM, phẩy)', name: `${config.sheet}.csv`, bytes: Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(csvText, 'utf8')]) },
  { label: 'CSV ANSI Windows-1258 (phẩy)', name: `${config.sheet}.csv`, bytes: Buffer.from(encodeWindows1258(csvText, lostIn1258)) },
  { label: 'Unicode Text (UTF-16LE, tab)', name: `${config.sheet}.tsv`, bytes: Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(tsvText, 'utf16le')]) },
];
mkdirSync('output/csv-check', { recursive: true });
variants.forEach((v, at) => writeFileSync(`output/csv-check/${at + 1}-${v.name}`, v.bytes));

/* ---------------------------------------------------------------- so sánh */
const FIELDS = [
  ['code'], ['item'], ['location'], ['no'], ['section'],
  ['contract', 'details'], ['contract', 'manufacturer'], ['contract', 'imageRef'],
  ['proposal', 'details'], ['proposal', 'manufacturer'], ['proposal', 'image'],
  ['review', 'leadtime'], ['review', 'coCq'], ['review', 'remarks'], ['review', 'evaluation'],
];
const valueAt = (record, path) => path.reduce((node, key) => node?.[key], record) ?? '';

function compareRecords(left, right) {
  const byKey = new Map(right.map((r) => [r.key, r]));
  const missing = left.filter((r) => !byKey.has(r.key)).map((r) => r.key);
  const extra = right.filter((r) => !left.some((l) => l.key === r.key)).map((r) => r.key);
  const perField = {};
  const samples = [];
  left.forEach((a) => {
    const b = byKey.get(a.key);
    if (!b) return;
    FIELDS.forEach((path) => {
      const x = String(valueAt(a, path));
      const y = String(valueAt(b, path));
      if (x === y) return;
      const name = path.join('.');
      perField[name] = (perField[name] || 0) + 1;
      if (samples.length < 6) samples.push({ key: a.key, field: name, xlsx: x.slice(0, 70), csv: y.slice(0, 70) });
    });
  });
  const imagesA = left.reduce((n, r) => n + r.contract.images.length + r.proposal.images.length, 0);
  const imagesB = right.reduce((n, r) => n + r.contract.images.length + r.proposal.images.length, 0);
  return {
    records: `${left.length} → ${right.length}`, missing, extra,
    fieldDiffs: Object.values(perField).reduce((n, c) => n + c, 0), perField, samples,
    images: `${imagesA} → ${imagesB}`,
  };
}

/* Mỗi ô của mỗi sheet trong hai file xuất; khác biệt gom theo nhãn dòng form (cột B). */
async function compareExports(blobA, blobB) {
  const [a, b] = await Promise.all([blobA, blobB].map(async (blob) => xlsx.readWorkbook(await blob.arrayBuffer(), 'out.xlsx')));
  const sheetsB = new Map(b.sheets.map((s) => [s.name, s]));
  const byRow = {};
  let cells = 0;
  let differ = 0;
  const samples = [];
  a.sheets.forEach((sa) => {
    const sb = sheetsB.get(sa.name);
    if (!sb) { byRow['(thiếu sheet)'] = (byRow['(thiếu sheet)'] || 0) + 1; return; }
    const height = Math.max(sa.rows.length, sb.rows.length);
    for (let r = 0; r < height; r += 1) {
      const ra = sa.rows[r] || [];
      const rb = sb.rows[r] || [];
      const width = Math.max(ra.length, rb.length);
      for (let c = 0; c < width; c += 1) {
        cells += 1;
        if ((ra[c] || '') === (rb[c] || '')) continue;
        differ += 1;
        const label = (ra[1] || ra[0] || `dòng ${r + 1}`).split('\n')[0].slice(0, 40);
        byRow[label] = (byRow[label] || 0) + 1;
        if (samples.length < 6) samples.push({ sheet: sa.name, cell: `${String.fromCharCode(65 + c)}${r + 1}`, xlsx: (ra[c] || '').slice(0, 60), csv: (rb[c] || '').slice(0, 60) });
      }
    }
  });
  return { sheets: `${a.sheets.length} → ${b.sheets.length}`, cells, differ, byRow, samples };
}

/*
 * So phần chữ của hồ sơ. CSV không mang ảnh — con số ấy báo riêng ở tầng bản
 * ghi — nên ảnh được gỡ khỏi cả hai bên trước khi xuất; nhờ vậy mọi ô khác
 * nhau còn lại đều là khác biệt thật của đường CSV. (Bộ xuất đo ảnh bằng
 * `Image` của trình duyệt, node không có.)
 */
const withoutImages = (records) => records.map((r) => ({
  ...r, contract: { ...r.contract, images: [] }, proposal: { ...r.proposal, images: [] },
}));
const exportOf = (records) => buildMatWorkbook(arrayBufferOf(formBytes), { records: withoutImages(records), onProgress() {} });
const [outA, msExportA] = await timed(() => exportOf(recordsA));

const report = {
  duAn: `${project.name} — ${trackingName} / sheet "${config.sheet}"`,
  moc: { docXlsxMs: msA, soBanGhi: recordsA.length, xuatMs: msExportA, soSheetXuat: outA.sheetCount },
  mat1258: lostIn1258.length ? [...new Set(lostIn1258)].join(' ') : 'không',
  bienThe: [],
};

for (const variant of variants) {
  const [book, ms] = await timed(() => xlsx.readWorkbook(arrayBufferOf(variant.bytes), variant.name));
  const sheet = book.sheets[0];

  /* Cùng cấu hình vùng của dự án: khác biệt chỉ còn là do bộ đọc. */
  const same = buildRecords(xlsx.dataRows(sheet.rows, config.headerRow), config.mapping, xlsx.imagesByCell(sheet.images), custom);

  /* Như lần nạp đầu: Ti-MAT tự đoán hết. */
  const headerRow = xlsx.guessHeaderRow(sheet.rows);
  const columns = xlsx.sheetColumns(sheet.rows, headerRow, sheet.images);
  const zones = guessZones(sheet.rows, headerRow, columns, xlsx.headerColours(sheet, headerRow));
  const mapping = guessZoneMapping(columns, zones);
  const fresh = buildRecords(xlsx.dataRows(sheet.rows, headerRow), mapping, xlsx.imagesByCell(sheet.images), custom);
  const mappingDiff = [];
  Object.entries(config.mapping).forEach(([zone, fields]) => Object.entries(fields).forEach(([field, col]) => {
    if (mapping[zone]?.[field] !== col) mappingDiff.push(`${zone}.${field}: ${col} → ${mapping[zone]?.[field] ?? '—'}`);
  }));

  const [outSame, msExport] = await timed(() => exportOf(same));
  const outFresh = await exportOf(fresh);

  report.bienThe.push({
    bienThe: variant.label,
    docMs: ms,
    doc: { bangMa: book.source.encoding + (book.source.encodingGuessed ? ' (đoán)' : ''), phanCach: JSON.stringify(book.source.delimiter) + (book.source.delimiterGuessed ? ' (đoán)' : ''), ghiChu: book.source.notes, soDong: sheet.rows.length },
    cungCauHinh: { ...compareRecords(recordsA, same), xuat: { ...(await compareExports(outA.blob, outSame.blob)), ms: msExport, anhNhung: outSame.embeddedPictures } },
    doanMoi: {
      dongTieuDe: `${config.headerRow} → ${headerRow}`,
      vung: `${JSON.stringify(config.zones)} → ${JSON.stringify(zones)}`,
      mappingKhac: mappingDiff,
      ...compareRecords(recordsA, fresh),
      xuat: await compareExports(outA.blob, outFresh.blob),
    },
  });
}

console.log(JSON.stringify(report, null, 2));
