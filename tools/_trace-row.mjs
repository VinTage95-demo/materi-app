// Mỗi dòng form lấy giá trị từ đâu — bàn mapping, Spec gốc, hay logic dựng sẵn.
// Chạy: PNAME=80091 CODE=FB-08 node tools/_trace-row.mjs
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { installDom, arrayBufferOf } from './node-env.mjs';

installDom();
globalThis.createImageBitmap = globalThis.createImageBitmap || (async () => ({ width: 1, height: 1, close() {} }));
const src = (p) => import(pathToFileURL(`${process.cwd()}/src/${p}`).href);
const x = await src('xlsx.js');
const t = await src('tracking.js');
const tree = await src('canvas/tree.js');
const { exportGraphValues } = await src('canvas/exportValues.js');
const { requirementOf, specRowFor } = await src('matEvaluation.js');
const mf = await src('matForm.js');

const W = `${process.env.APPDATA}/Ti-MAT/workspace/data`;
const projects = JSON.parse(readFileSync(`${W}/timat-projects.json`, 'utf8')).projects || [];
const project = process.env.PNAME ? projects.find((p) => p.name === process.env.PNAME) : projects[0];
if (!project) { console.log('BO QUA: khong thay du an'); process.exit(0); }
const e = project.extract;
const file = (kind, name) => `${W}/uploads/${project.id}/${kind}/${name}`;
const trackingSource = project.sources.tracking[0];
const book = await x.readWorkbook(arrayBufferOf(readFileSync(file('tracking', trackingSource.storedName))), trackingSource.name, { lazyImages: true });
const sheet = book.sheets.find((s) => s.name === e.sheet) || book.sheets[0];
const rows = x.withEdits(sheet.rows, e.edits?.[sheet.name]);
const records = t.buildRecords(x.dataRows(rows, e.headerRow), e.mapping, new Map(), { fields: e.customFields || [], mapping: e.customMapping || {} }, { splitCodes: !!e.splitCodes });

const formSource = project.sources.form[0];
const formBuf = readFileSync(file('form', formSource.storedName));
const formBook = await x.readWorkbook(arrayBufferOf(formBuf), formSource.name, { lazyImages: true });
const formLayout = tree.readFormLayout(formBook);
const formMeta = { id: tree.fileKey('form', formSource.name), name: formSource.name };

const out = exportGraphValues({
  canvas: e.canvas || null,
  rules: e.mappingRules || null,
  mapping: e.mapping,
  trackingName: trackingSource.name,
  workbook: book,
  sheet: { ...sheet, rows },
  formMeta,
  formLayout,
  records,
});

console.log(`du an ${project.name} · ${records.length} ban ghi · form ${formSource.name}`);
console.log(`canvas: ${e.canvas?.nodes?.length || 0} node, ${e.canvas?.edges?.length || 0} day · don: ${e.mappingPreset || '(khong)'}`);
console.log(`rules: them ${(e.mappingRules?.added || []).length} · cat ${(e.mappingRules?.removed || []).length} · chinh ${Object.keys(e.mappingRules?.tuned || {}).length}`);
console.log(`cat (removed): ${JSON.stringify(e.mappingRules?.removed || [])}`);
console.log(`them (added): ${JSON.stringify(e.mappingRules?.added || [])}`);
console.log(`chinh (tuned): ${JSON.stringify(e.mappingRules?.tuned || {}, null, 1)}`);
console.log(`\nday trong canvas:`);
(e.canvas?.edges || []).forEach((edge) => console.log(`  ${edge.sourceHandle} -> ${edge.targetHandle}${edge.data?.rule ? ` [${edge.data.rule}${edge.data.arg ? ` ${edge.data.arg}` : ''}]` : ''}`));

const wanted = process.env.CODE || records[0]?.code;
const record = records.find((r) => (r.code || '').includes(wanted)) || records[0];
console.log(`\n=== ma ${record.code} (dong ${record.sourceRow + 1}) ===`);
const specRow = specRowFor(record, {});
const wiredFor = out.values[record.key] || {};
const items = formLayout.items.filter((i) => i.formRow);
items.forEach((item) => {
  const row = mf.formRows.find((r) => r.key === (item.formRow?.key || item.formRow));
  if (!row) return;
  const wired = wiredFor[row.key] || {};
  const need = requirementOf(row, record, { specText: '', specFields: {}, specRow, wired });
  const short = (v) => String(v ?? '').replace(/\s+/g, ' ').slice(0, 72);
  console.log(`${String(row.key).padEnd(13)} | day: ${short(wired.requirement) || '—'}`);
  console.log(`${''.padEnd(13)} | tracking: ${short(need.tracking) || '—'}`);
  console.log(`${''.padEnd(13)} | CUOI (${need.from}): ${short(need.text) || '—'}`);
});
