// Dựng bản xuất đầy đủ với Spec gốc khác Tracking ở mọi mã, để soi file và mở bằng Excel.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { installDom, arrayBufferOf } from './node-env.mjs';

installDom();
globalThis.createImageBitmap = globalThis.createImageBitmap || (async () => ({ width: 1, height: 1, close() {} }));
const src = (p) => import(pathToFileURL(`${process.cwd()}/src/${p}`).href);
const x = await src('xlsx.js');
const t = await src('tracking.js');
const { isMatTableForm } = await src('slotForm.js');
const { buildMatWorkbook } = await src('matExport.js');
const { mergeTemplates } = await src('matEvaluation.js');

const W = `${process.env.APPDATA}/Ti-MAT/workspace/data`;
const projects = (JSON.parse(readFileSync(`${W}/timat-projects.json`, 'utf8')).projects || [])
  .filter((p) => p.extract?.mapping && p.sources?.form?.[0]?.storedName);
let project = null;
let formBuf = null;
for (const candidate of projects) {
  const path = `${W}/uploads/${candidate.id}/form/${candidate.sources.form[0].storedName}`;
  if (!existsSync(path)) continue;
  const buffer = readFileSync(path);
  const book = await x.readWorkbook(arrayBufferOf(buffer), candidate.sources.form[0].storedName, { lazyImages: true });
  const isMat = isMatTableForm(book);
  x.releaseWorkbook(book);
  if (isMat) { project = candidate; formBuf = buffer; break; }
}
if (!project) { console.log('BO QUA: khong thay du an form MAT'); process.exit(0); }

const e = project.extract;
const source = project.sources.tracking[0];
const book = await x.readWorkbook(arrayBufferOf(readFileSync(`${W}/uploads/${project.id}/tracking/${source.storedName}`)), source.name);
const sheet = book.sheets.find((s) => s.name === e.sheet);
const records = t.buildRecords(
  x.dataRows(x.withEdits(sheet.rows, e.edits?.[sheet.name]), e.headerRow),
  e.mapping,
  x.imagesByCell(sheet.images),
  { fields: e.customFields || [], mapping: e.customMapping || {} },
);

const specRows = {};
records.forEach((record, index) => {
  if (!record.code) return;
  specRows[record.code] = [{
    no: String(index + 1),
    codes: [record.code],
    fields: {
      size: { label: 'Size/ Kích thước', value: `${1000 + index}x${2000 + index}mm` },
      origin: { label: 'Origin/ Xuất xứ', value: index % 2 ? 'Bồ Đào Nha' : 'Ý' },
    },
    location: { en: '', vi: '' },
    comments: '',
    supplier: '',
    supplierFields: {},
    page: 1,
  }];
});

const result = await buildMatWorkbook(formBuf, {
  records,
  specRows,
  rowEvaluation: { mode: 'row', templates: mergeTemplates([]), decisions: project.rowEvaluations || {} },
});
const out = process.argv[2] || 'spec-full.xlsx';
writeFileSync(out, Buffer.from(await result.blob.arrayBuffer()));
console.log(`du an ${project.name}: ${result.sheetCount} sheet · o de bai theo Spec goc: ${result.specSync.cells} tren ${result.specSync.sheets} sheet`);
console.log(result.problems?.length ? `TU KIEM: ${result.problems.length} van de\n - ${result.problems.slice(0, 5).join('\n - ')}` : 'TU KIEM: khong thay van de');
console.log('file', out);
