// Dựng lại đúng bản xuất MAT của một dự án trong app đã cài (chỉ đọc), kèm ảnh, để soi file.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { installDom, arrayBufferOf } from './node-env.mjs';

installDom();
globalThis.createImageBitmap = globalThis.createImageBitmap || (async () => ({ width: 1, height: 1, close() {} }));
const src = (p) => import(pathToFileURL(`${process.cwd()}/src/${p}`).href);
const x = await src('xlsx.js');
const t = await src('tracking.js');
const tree = await src('canvas/tree.js');
const { exportGraphValues } = await src('canvas/exportValues.js');
const { buildMatWorkbook } = await src('matExport.js');
const ev = await src('matEvaluation.js');

const W = `${process.env.APPDATA}/Ti-MAT/workspace/data`;
const wanted = process.env.PNAME;
const projects = JSON.parse(readFileSync(`${W}/timat-projects.json`, 'utf8')).projects || [];
const project = wanted ? projects.find((p) => p.name === wanted) : projects[0];
if (!project) { console.log('BO QUA: khong thay du an'); process.exit(0); }
const e = project.extract;
const file = (kind, name) => `${W}/uploads/${project.id}/${kind}/${name}`;
const trackingSource = project.sources.tracking[0];
const workbook = await x.readWorkbook(arrayBufferOf(readFileSync(file('tracking', trackingSource.storedName))), trackingSource.name);
const sheet = workbook.sheets.find((s) => s.name === e.sheet);
const edited = { ...sheet, rows: x.withEdits(sheet.rows, e.edits?.[sheet.name]) };
const records = t.buildRecords(x.dataRows(edited.rows, e.headerRow), e.mapping, x.imagesByCell(sheet.images), { fields: e.customFields || [], mapping: e.customMapping || {} });

const formSource = project.sources.form[0];
const formBuf = readFileSync(file('form', formSource.storedName));
const formBook = await x.readWorkbook(arrayBufferOf(formBuf), formSource.name, { lazyImages: true });
const formLayout = tree.readFormLayout(formBook);
const formMeta = { id: tree.fileKey('form', formSource.name), name: formSource.name };
const values = exportGraphValues({
  canvas: e.canvas, rules: e.mappingRules, mapping: e.mapping,
  trackingName: trackingSource.name, workbook, sheet: edited, formMeta, formLayout, records,
}).values;

/* Ảnh spec gốc: cắt từ Tracking như app làm khi không có Spec riêng. */
let specCrops = {};
if (process.env.WITH_SPEC !== '0') {
  const { scanSpecSources, trackingSpecSpan } = await src('specScan.js');
  const only = trackingSpecSpan(e);
  const codes = [...new Set(records.map((r) => r.code).filter(Boolean))];
  const result = await scanSpecSources([{ name: trackingSource.storedName, label: trackingSource.name, buffer: arrayBufferOf(readFileSync(file('tracking', trackingSource.storedName))), only }], { codes });
  Object.entries(result.crops || {}).forEach(([code, crop]) => { specCrops[code] = { name: `spec-goc-${code}.png`, ext: 'png', blob: crop.blob }; });
}

const limit = Number(process.env.LIMIT || 0);
const chosen = limit ? records.slice(0, limit) : records;
const res = await buildMatWorkbook(formBuf, {
  records: chosen,
  graphValues: values,
  specCrops,
  rowEvaluation: { mode: 'row', templates: ev.mergeTemplates([]), decisions: project.rowEvaluations || {} },
});
const out = process.argv[2] || 'export.xlsx';
writeFileSync(out, Buffer.from(await res.blob.arrayBuffer()));
console.log(`du an ${project.name}: ${res.sheetCount} sheet · ${res.embeddedPictures} anh (${res.inCellPictures} trong o, ${res.floatingPictures} noi) · rel treo da bo ${res.deadRels}`);
console.log(res.problems?.length ? `TU KIEM: ${res.problems.length} van de\n - ${res.problems.slice(0, 10).join('\n - ')}` : 'TU KIEM: khong thay van de');
console.log('file', out, `${Math.round(Buffer.byteLength(readFileSync(out)) / 1048576)}MB`);
