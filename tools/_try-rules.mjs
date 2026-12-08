// Áp quy tắc trích gợi ý cho bàn nối thẳng từ cột, rồi xem giá trị từng dòng form đổi ra sao.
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
const { refreshGraph } = await src('canvas/store.js');

const W = `${process.env.APPDATA}/Ti-MAT/workspace/data`;
const projects = JSON.parse(readFileSync(`${W}/timat-projects.json`, 'utf8')).projects || [];
const project = projects.find((p) => p.name === (process.env.PNAME || '80091'));
const e = project.extract;
const file = (kind, name) => `${W}/uploads/${project.id}/${kind}/${name}`;
const trackingSource = project.sources.tracking[0];
const book = await x.readWorkbook(arrayBufferOf(readFileSync(file('tracking', trackingSource.storedName))), trackingSource.name, { lazyImages: true });
const sheet = book.sheets.find((s) => s.name === e.sheet) || book.sheets[0];
const rows = x.withEdits(sheet.rows, e.edits?.[sheet.name]);
const records = t.buildRecords(x.dataRows(rows, e.headerRow), e.mapping, new Map(), { fields: e.customFields || [], mapping: e.customMapping || {} }, { splitCodes: !!e.splitCodes });
const formSource = project.sources.form[0];
const formBook = await x.readWorkbook(arrayBufferOf(readFileSync(file('form', formSource.storedName))), formSource.name, { lazyImages: true });
const formLayout = tree.readFormLayout(formBook);
const formMeta = { id: tree.fileKey('form', formSource.name), name: formSource.name };

const values = (canvas) => exportGraphValues({
  canvas, rules: e.mappingRules || null, mapping: e.mapping, trackingName: trackingSource.name,
  workbook: book, sheet: { ...sheet, rows }, formMeta, formLayout, records,
}).values;

const wanted = process.env.CODE || 'FB-08';
const record = records.find((r) => String(r.code || '').includes(wanted)) || records[0];

const before = values(e.canvas);
const report = refreshGraph(e.canvas.nodes, e.canvas.edges, null, e.mappingRules || null).report;
const patched = {
  ...e.canvas,
  edges: e.canvas.edges.map((edge) => {
    const hint = report.bare.find((b) => b.id === edge.id);
    return hint ? { ...edge, data: { ...(edge.data || {}), rule: hint.rule, arg: hint.arg } } : edge;
  }),
};
const after = values(patched);

const short = (v) => String(v ?? '').replace(/\s+/g, ' ').slice(0, 58);
console.log(`du an ${project.name} · ma ${record.code} · ap quy tac cho ${report.bare.length} day\n`);
const keys = [...new Set([...Object.keys(before[record.key] || {}), ...Object.keys(after[record.key] || {})])];
keys.forEach((row) => {
  const b = (before[record.key] || {})[row] || {};
  const a = (after[record.key] || {})[row] || {};
  console.log(`${row.padEnd(13)} truoc: ${short(b.requirement) || '—'}`);
  console.log(`${''.padEnd(13)} sau  : ${short(a.requirement) || '—'}`);
});
