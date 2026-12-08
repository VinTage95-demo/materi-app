// Đo thời gian từng chặng của Ti-MAT trên dữ liệu thật trong app (chỉ đọc).
// Chạy: node tools/_bench.mjs            (mặc định dự án đầu tiên)
//       PNAME=001 LIMIT=10 node tools/_bench.mjs
import { readFileSync, existsSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { installDom, arrayBufferOf } from './node-env.mjs';

installDom();
globalThis.createImageBitmap = globalThis.createImageBitmap || (async () => ({ width: 1, height: 1, close() {} }));
const src = (p) => import(pathToFileURL(`${process.cwd()}/src/${p}`).href);

const t0 = () => process.hrtime.bigint();
const ms = (from) => Number(process.hrtime.bigint() - from) / 1e6;
const rows = [];
const time = async (label, run) => {
  const start = t0();
  const value = await run();
  const took = ms(start);
  rows.push([label, took]);
  console.log(`${String(Math.round(took)).padStart(6)} ms  ${label}`);
  return value;
};

const W = `${process.env.APPDATA}/Ti-MAT/workspace/data`;
const projects = JSON.parse(readFileSync(`${W}/timat-projects.json`, 'utf8')).projects || [];
const project = process.env.PNAME ? projects.find((p) => p.name === process.env.PNAME) : projects[0];
if (!project) { console.log('BO QUA: khong thay du an'); process.exit(0); }
const e = project.extract;
const file = (kind, name) => `${W}/uploads/${project.id}/${kind}/${name}`;
const trackingSource = project.sources.tracking[0];
const trackingPath = file('tracking', trackingSource.storedName);
console.log(`Du an ${project.name} · Tracking ${trackingSource.name} (${(statSync(trackingPath).size / 1048576).toFixed(1)} MB)\n`);

const x = await time('nap module xlsx.js', () => src('xlsx.js'));
const t = await src('tracking.js');
const tree = await src('canvas/tree.js');
const { exportGraphValues } = await src('canvas/exportValues.js');
const { buildMatWorkbook } = await src('matExport.js');
const ev = await src('matEvaluation.js');
const mf = await src('matForm.js');

const buffer = await time('doc file Tracking tu dia', async () => readFileSync(trackingPath));
const lazy = await time('readWorkbook (lazyImages: true)', () => x.readWorkbook(arrayBufferOf(buffer), trackingSource.name, { lazyImages: true }));
const full = await time('readWorkbook (ke ca anh)', () => x.readWorkbook(arrayBufferOf(buffer), trackingSource.name));
const sheet = full.sheets.find((s) => s.name === e.sheet);
console.log(`        sheet "${sheet.name}": ${sheet.rows.length} dong · ${(sheet.images || []).length} anh\n`);

const edited = await time('ap cac o da sua (withEdits)', async () => x.withEdits(sheet.rows, e.edits?.[sheet.name]));
const records = await time('dung ban ghi vat lieu (buildRecords)', async () => t.buildRecords(x.dataRows(edited, e.headerRow), e.mapping, x.imagesByCell(sheet.images), { fields: e.customFields || [], mapping: e.customMapping || {} }));
console.log(`        ${records.length} vat lieu\n`);

const formSource = project.sources.form[0];
const formBuf = readFileSync(file('form', formSource.storedName));
const formBook = await time('readWorkbook (form MAT)', () => x.readWorkbook(arrayBufferOf(formBuf), formSource.name, { lazyImages: true }));
const formLayout = tree.readFormLayout(formBook);
const formMeta = { id: tree.fileKey('form', formSource.name), name: formSource.name };

const values = await time('gia tri tu ban mapping (exportGraphValues)', async () => exportGraphValues({
  canvas: e.canvas, rules: e.mappingRules, mapping: e.mapping, trackingName: trackingSource.name,
  workbook: full, sheet: { ...sheet, rows: edited }, formMeta, formLayout, records,
}).values);

const templates = ev.mergeTemplates([]);
const formRows = mf.formRows;
await time('danh gia tung dong (evaluateAll)', async () => ev.evaluateAll(records, formRows, { templates, decisions: project.rowEvaluations || {}, graphValues: values }));

const limit = Number(process.env.LIMIT || 0);
const chosen = limit ? records.slice(0, limit) : records;
const built = await time(`xuat ${chosen.length} sheet (buildMatWorkbook)`, () => buildMatWorkbook(formBuf, {
  records: chosen, graphValues: values, rowEvaluation: { mode: 'row', templates, decisions: project.rowEvaluations || {} },
}));
console.log(`        file ${(built.blob.size / 1048576).toFixed(1)} MB · ${built.embeddedPictures} anh\n`);

const total = rows.reduce((sum, [, took]) => sum + took, 0);
console.log('---');
rows.sort((a, b) => b[1] - a[1]).slice(0, 5).forEach(([label, took]) => console.log(`${String(Math.round(took)).padStart(6)} ms  ${label}  (${Math.round((took / total) * 100)}%)`));
console.log(`${String(Math.round(total)).padStart(6)} ms  TONG`);
