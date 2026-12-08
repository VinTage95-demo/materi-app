// Đo cả hồ sơ 8443: mỗi dòng form, bao nhiêu mã ra được chữ (đọc dữ liệu sống).
import { readFileSync } from 'node:fs';
import { installDom, arrayBufferOf } from './node-env.mjs';

installDom();
globalThis.createImageBitmap = globalThis.createImageBitmap || (async () => ({ width: 1, height: 1, close() {} }));
const x = await import('../src/xlsx.js');
const t = await import('../src/tracking.js');
const { exportGraphValues } = await import('../src/canvas/exportValues.js');
const { readFormLayout } = await import('../src/canvas/tree.js');
const { formRows } = await import('../src/matForm.js');

const W = `${process.env.APPDATA}/Ti-MAT/workspace/data`;
const store = JSON.parse(readFileSync(`${W}/timat-projects.json`, 'utf8'));
const project = store.projects.find((p) => p.name === (process.argv[2] || '8443'));
const e = project.extract;
const file = (kind, name) => `${W}/uploads/${project.id}/${kind}/${name}`;
const tname = project.sources.tracking[0];
const fname = project.sources.form[0];

const workbook = await x.readWorkbook(arrayBufferOf(readFileSync(file('tracking', tname.storedName))), tname.name);
const sheet = workbook.sheets.find((s) => s.name === e.sheet) || x.pickDataSheet(workbook.sheets);
const rows = x.withEdits(sheet.rows, e.edits?.[sheet.name]);
const editedSheet = { ...sheet, rows };
/* --reguess: như bấm "Nhận lại theo tiêu đề" rồi áp đơn trên bàn đã trỏ đúng file. */
const lamLai = process.argv.includes("--reguess");
if (lamLai) {
  const columns = x.sheetColumns(rows, e.headerRow, sheet.images);
  e.mapping = t.guessZoneMapping(columns, e.zones, rows, e.headerRow, { mapping: e.mapping, pinned: e.mappingPinned || [] });
  const { rebindTrackingSources, rebindEdges } = await import("../src/canvas/linkAudit.js");
  if (e.canvas?.nodes?.length) {
    const bound = rebindTrackingSources(e.canvas.nodes, { trackingName: tname.name, sheetName: sheet.name });
    if (bound.changed) e.canvas = { ...e.canvas, nodes: bound.nodes, edges: rebindEdges(e.canvas.edges || [], bound.moved) };
    console.log();
  }
}
const records = t.buildRecords(x.dataRows(rows, e.headerRow), e.mapping, x.imagesByCell(sheet.images), {
  fields: e.customFields || [], mapping: e.customMapping || {},
});
const formBook = await x.readWorkbook(arrayBufferOf(readFileSync(file('form', fname.storedName))), fname.name);
const layout = readFormLayout(formBook);

const out = exportGraphValues({
  canvas: e.canvas || null,
  rules: e.mappingRules || null,
  mapping: e.mapping,
  trackingName: tname.name,
  workbook,
  sheet: editedSheet,
  formMeta: { name: fname.name },
  formLayout: layout,
  records,
});

console.log(`dự án ${project.name} · sheet "${sheet.name}" · ${records.length} vật liệu · form ${layout?.items?.length} dòng\n`);
const SIDES = [['requirement', 'đề bài'], ['answer', 'đệ trình']];
console.log('dòng form'.padEnd(26), 'đề bài   đệ trình');
formRows.forEach((row) => {
  const cot = SIDES.map(([key]) => records.filter((r) => String((out.values[r.key] || {})[row.key]?.[key] ?? '').trim()).length);
  if (!cot.some(Boolean)) return;
  console.log(String(row.label || row.key).slice(0, 25).padEnd(26), cot.map((n) => `${n}/${records.length}`.padStart(8)).join(' '));
});

const mau = process.argv[3];
if (mau) {
  const rec = records.find((r) => r.code === mau);
  console.log(`\n--- ${mau}`);
  formRows.forEach((row) => {
    const cell = (out.values[rec.key] || {})[row.key];
    if (!cell) return;
    SIDES.forEach(([key, ten]) => {
      const v = String(cell[key] ?? '').trim();
      if (v) console.log(`   ${String(row.key).padEnd(13)} ${ten.padEnd(9)} ${v.replace(/\n/g, ' ⏎ ').slice(0, 96)}`);
    });
  });
}
