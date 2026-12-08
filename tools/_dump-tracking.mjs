// Soi Tracking của một dự án trong app đã cài: tiêu đề, vùng, mapping, vài dòng đầu.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { installDom, arrayBufferOf } from './node-env.mjs';

installDom();
globalThis.createImageBitmap = globalThis.createImageBitmap || (async () => ({ width: 1, height: 1, close() {} }));
const src = (p) => import(pathToFileURL(`${process.cwd()}/src/${p}`).href);
const x = await src('xlsx.js');
const t = await src('tracking.js');

const W = `${process.env.APPDATA}/Ti-MAT/workspace/data`;
const projects = JSON.parse(readFileSync(`${W}/timat-projects.json`, 'utf8')).projects || [];
const project = process.env.PNAME ? projects.find((p) => p.name === process.env.PNAME) : projects[0];
if (!project) { console.log('BO QUA: khong thay du an'); process.exit(0); }
const e = project.extract || {};
const source = project.sources.tracking[0];
const book = await x.readWorkbook(arrayBufferOf(readFileSync(`${W}/uploads/${project.id}/tracking/${source.storedName}`)), source.name, { lazyImages: true });
console.log(`du an ${project.name} · ${source.name}`);
console.log('sheets:', book.sheets.map((s) => `${s.name} (${s.rows.length} dong)`).join(', '));
const sheet = book.sheets.find((s) => s.name === e.sheet) || book.sheets[0];
const headerRow = e.headerRow ?? 0;
console.log(`\nsheet "${sheet.name}" · headerRow = ${headerRow}`);

const L = (c) => { let n = c; let out = ''; while (n >= 0) { out = String.fromCharCode(65 + (n % 26)) + out; n = Math.floor(n / 26) - 1; } return out; };
const columns = x.sheetColumns(sheet.rows, headerRow, sheet.images);
console.log('\n--- cot doc duoc ---');
columns.forEach((c) => console.log(`${L(c.index).padStart(3)} (${String(c.index).padStart(2)})  ${String(c.label || '(trong)').replace(/\s+/g, ' ').slice(0, 60)}`));

console.log('\n--- mapping dang luu ---');
console.log(JSON.stringify(e.mapping, null, 1));
console.log('zones:', JSON.stringify(e.zones));

console.log('\n--- 3 dong dau sau header ---');
for (let r = headerRow + 1; r < Math.min(headerRow + 4, sheet.rows.length); r += 1) {
  const cells = (sheet.rows[r] || []).map((v, i) => (String(v || '').trim() ? `${L(i)}=${String(v).replace(/\s+/g, ' ').slice(0, 40)}` : null)).filter(Boolean);
  console.log(`dong ${r + 1}: ${cells.join(' | ')}`);
}

const records = t.buildRecords(x.dataRows(x.withEdits(sheet.rows, e.edits?.[sheet.name]), headerRow), e.mapping || {}, new Map(), { fields: e.customFields || [], mapping: e.customMapping || {} });
console.log(`\n--- ${records.length} ban ghi, 3 cai dau ---`);
records.slice(0, 3).forEach((r) => console.log(JSON.stringify({ key: r.key, code: r.code, item: r.item, location: r.location, contract: r.contract, proposal: r.proposal, review: r.review }, null, 1)));
