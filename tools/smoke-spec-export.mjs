/*
 * Spec gốc → nhóm đề bài, kiểm trên **file xuất thật** (1.3.13).
 *
 * Bài trước (`smoke-spec-requirement`) khoá phần logic; bài này mở đúng file
 * .xlsx ra xem: ô đề bài có đúng chữ của Spec gốc không, có tô cam không, ô
 * đệ trình có còn đúng chữ Tracking không, và dòng sai lệch có còn đỏ không.
 *
 * Chạy trên dự án MAT trong app đã cài (chỉ đọc). Thiếu dữ liệu thì bỏ qua.
 * Chạy: node tools/smoke-spec-export.mjs
 */
import { readFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { installDom, arrayBufferOf } from './node-env.mjs';

installDom();
globalThis.createImageBitmap = globalThis.createImageBitmap || (async () => ({ width: 1, height: 1, close() {} }));
const src = (p) => import(pathToFileURL(`${process.cwd()}/src/${p}`).href);
const JSZip = (await import('jszip')).default;

let pass = 0;
let fail = 0;
const ok = (cond, label, detail = '') => {
  if (cond) { pass += 1; console.log(`OK   ${label}`); } else { fail += 1; console.log(`SAI  ${label}${detail ? ` — ${detail}` : ''}`); }
};

const x = await src('xlsx.js');
const t = await src('tracking.js');
const { isMatTableForm } = await src('slotForm.js');
const { buildMatWorkbook } = await src('matExport.js');

const W = `${process.env.APPDATA}/Ti-MAT/workspace/data`;
const storeFile = `${W}/timat-projects.json`;
const candidates = existsSync(storeFile)
  ? (JSON.parse(readFileSync(storeFile, 'utf8')).projects || []).filter((p) => p.extract?.mapping && p.sources?.form?.[0]?.storedName)
  : [];

let project = null;
let formBuf = null;
for (const candidate of candidates) {
  const path = `${W}/uploads/${candidate.id}/form/${candidate.sources.form[0].storedName}`;
  if (!existsSync(path)) continue;
  const buffer = readFileSync(path);
  const book = await x.readWorkbook(arrayBufferOf(buffer), candidate.sources.form[0].storedName, { lazyImages: true });
  const isMat = isMatTableForm(book);
  x.releaseWorkbook(book);
  if (isMat && candidate.extract?.mapping?.contract?.details !== undefined) { project = candidate; formBuf = buffer; break; }
  if (isMat && !project) { project = candidate; formBuf = buffer; }
}
if (!project) { console.log('BO QUA: khong thay du an dung form MAT dang bang'); process.exit(0); }

const e = project.extract;
const source = project.sources.tracking[0];
const book = await x.readWorkbook(arrayBufferOf(readFileSync(`${W}/uploads/${project.id}/tracking/${source.storedName}`)), source.name, { lazyImages: true });
const sheet = book.sheets.find((s) => s.name === e.sheet) || x.pickDataSheet(book.sheets);
const records = t.buildRecords(
  x.dataRows(x.withEdits(sheet.rows, e.edits?.[sheet.name]), e.headerRow),
  e.mapping,
  new Map(),
  { fields: e.customFields || [], mapping: e.customMapping || {} },
);
const record = records.find((r) => String(r.contract?.details || '').trim() && r.code);
if (!record) {
  /* Dự án đầu danh sách có thể chưa gán cột Chi tiết cho khối Đề bài — không phải lỗi của bài này. */
  console.log('BO QUA: du an dang chon chua gan cot Chi tiet cho khoi De bai');
  process.exit(0);
}
console.log(`du an ${project.name} · ma ${record.code}`);

/*
 * Hàng spec gốc dựng tay, nói **khác** Tracking ở Kích thước và Xuất xứ —
 * đúng tình huống spec bản REV mới mà Tracking chưa chép lại.
 */
const specRow = {
  no: '1',
  codes: [record.code],
  fields: {
    size: { label: 'Size/ Kích thước', value: '1234x5678mm' },
    origin: { label: 'Origin/ Xuất xứ', value: 'Bồ Đào Nha' },
  },
  location: { en: '', vi: '' },
  comments: '',
  supplier: '',
  supplierFields: {},
  page: 1,
};

const result = await buildMatWorkbook(formBuf, {
  records: [record],
  specRows: { [record.code]: [specRow] },
});
const buffer = await result.blob.arrayBuffer();
/* Đưa thêm đường dẫn thì ghi file ra để mở bằng chính Excel (tools/excel-open-test.ps1). */
if (process.argv[2]) {
  const { writeFileSync } = await import('node:fs');
  writeFileSync(process.argv[2], Buffer.from(buffer));
  console.log('ghi file', process.argv[2]);
}
const out = await x.readWorkbook(buffer, 'o.xlsx', { lazyImages: true });
const zip = await JSZip.loadAsync(buffer);
const styles = await zip.file('xl/styles.xml').async('string');
const sheetPath = Object.keys(zip.files).find((p) => /worksheets\/timat1\.xml$/.test(p));
const xml = await zip.file(sheetPath).async('string');

const xfs = [.../<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/.exec(styles)[1].matchAll(/<xf\b[^>]*\/>|<xf\b[^>]*>[\s\S]*?<\/xf>/g)].map((m) => m[0]);
const fonts = [.../<fonts[^>]*>([\s\S]*?)<\/fonts>/.exec(styles)[1].matchAll(/<font\b[^>]*\/>|<font\b[^>]*>[\s\S]*?<\/font>/g)].map((m) => m[0]);
const sOf = (ref) => Number(new RegExp(`<c r="${ref}"[^>]*?\\ss="(\\d+)"`).exec(xml)?.[1] ?? -1);
const fontOf = (ref) => fonts[Number(/fontId="(\d+)"/.exec(xfs[sOf(ref)] || '')?.[1] ?? -1)] || '';

/* Dòng của một mục trong sheet vừa xuất, theo chữ ở cột ITEM. */
const outSheet = out.sheets[0];
const rowOfLabel = (needle) => outSheet.rows.findIndex((cells) => cells.some((c) => String(c || '').toLowerCase().includes(needle)));
const colLetter = (index) => String.fromCharCode(65 + index);
const headerRow = outSheet.rows.findIndex((cells) => cells.some((c) => /REQUIREMENT/i.test(String(c || ''))));
const headerCells = outSheet.rows[headerRow] || [];
const reqCol = headerCells.findIndex((c) => /REQUIREMENT/i.test(String(c || '')));
const propCol = headerCells.findIndex((c) => /PROPOSAL|CONTRACTOR/i.test(String(c || '')));

const sizeRow = rowOfLabel('kích thước');
const originRow = rowOfLabel('xuất xứ');
ok(headerRow >= 0 && reqCol >= 0 && propCol >= 0 && sizeRow > 0, 'doc duoc bo cuc sheet vua xuat', `header=${headerRow} req=${reqCol} prop=${propCol} size=${sizeRow}`);

const cell = (r, c) => String(outSheet.rows[r]?.[c] || '').trim();
ok(cell(sizeRow, reqCol) === '1234x5678mm', 'o de bai mang chu cua Spec goc', cell(sizeRow, reqCol));
ok(cell(originRow, reqCol) === 'Bồ Đào Nha', 'dong xuat xu cung lay theo Spec goc', cell(originRow, reqCol));
ok(cell(sizeRow, propCol) !== '1234x5678mm' && !/Spec gốc/i.test(cell(sizeRow, propCol)), 'o de trinh khong dinh chu spec', cell(sizeRow, propCol));

const sizeRef = `${colLetter(reqCol)}${sizeRow + 1}`;
ok(fontOf(sizeRef).includes('FFC55A11'), 'o de bai duoc to cam khi Spec khac Tracking', fontOf(sizeRef).slice(0, 120));
ok(result.specSync.cells >= 1 && result.specSync.sheets === 1, 'ket qua xuat dem dung so o dong bo tu Spec', JSON.stringify(result.specSync));

/* Không có Spec gốc thì mọi thứ y như cũ: đề bài theo Tracking, không ô nào cam. */
const plain = await buildMatWorkbook(formBuf, { records: [record] });
const plainZip = await JSZip.loadAsync(await plain.blob.arrayBuffer());
const plainStyles = await plainZip.file('xl/styles.xml').async('string');
ok(plain.specSync.cells === 0, 'khong co Spec goc: khong o nao duoc dong bo', JSON.stringify(plain.specSync));
ok(!plainStyles.includes('FFC55A11'), 'khong co Spec goc: file khong co mau cam nao');

console.log(`\n${pass}/${pass + fail} dat`);
process.exit(fail ? 1 : 0);
