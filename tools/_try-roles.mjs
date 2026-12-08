// Nếu gán đủ cột cho từng vai rồi để Ti-MAT tự dựng dây (bảng vai trò), file xuất ra gì?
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

const W = `${process.env.APPDATA}/Ti-MAT/workspace/data`;
const projects = JSON.parse(readFileSync(`${W}/timat-projects.json`, 'utf8')).projects || [];
const project = projects.find((p) => p.name === (process.env.PNAME || '80091'));
const e = project.extract;
const file = (kind, name) => `${W}/uploads/${project.id}/${kind}/${name}`;
const trackingSource = project.sources.tracking[0];
const book = await x.readWorkbook(arrayBufferOf(readFileSync(file('tracking', trackingSource.storedName))), trackingSource.name, { lazyImages: true });
const sheet = book.sheets.find((s) => s.name === e.sheet) || book.sheets[0];
const rows = x.withEdits(sheet.rows, e.edits?.[sheet.name]);

/* Phân nhóm cột đúng theo file 8091: A STT · B Mã · C Tên · D Vị trí · E ảnh · F chi tiết đề bài · G NCC đề bài · I chi tiết đệ trình · K NSX đệ trình. */
const mapping = {
  common: { no: 0, code: 1, item: 2, location: 3 },
  contract: { details: 5, manufacturer: 6, imageRef: 4 },
  agreement: {},
  proposal: { details: 8, manufacturer: 10, image: 9 },
  review: { remarks: 17, evaluation: 18, origin: 11 },
};
const records = t.buildRecords(x.dataRows(rows, e.headerRow), mapping, new Map(), { fields: [], mapping: {} }, { splitCodes: !!e.splitCodes });
const formSource = project.sources.form[0];
const formBook = await x.readWorkbook(arrayBufferOf(readFileSync(file('form', formSource.storedName))), formSource.name, { lazyImages: true });
const formLayout = tree.readFormLayout(formBook);
const formMeta = { id: tree.fileKey('form', formSource.name), name: formSource.name };

const out = exportGraphValues({
  canvas: null,                      /* bỏ bàn vẽ tay → Ti-MAT dựng dây theo vai trò */
  rules: e.mappingRules || null,     /* vẫn áp đơn 80911 */
  mapping,
  trackingName: trackingSource.name,
  workbook: book,
  sheet: { ...sheet, rows },
  formMeta,
  formLayout,
  records,
});

const wanted = process.env.CODE || 'FB-08';
const record = records.find((r) => String(r.code || '').includes(wanted)) || records[0];
const short = (v) => String(v ?? '').replace(/\s+/g, ' ').slice(0, 64);
console.log(`du an ${project.name} · ma ${record.code} · ${records.length} ban ghi\n`);
Object.entries(out.values[record.key] || {}).forEach(([row, cell]) => {
  console.log(`${row.padEnd(13)} de bai : ${short(cell.requirement) || '—'}`);
  console.log(`${''.padEnd(13)} de trinh: ${short(cell.answer) || '—'}`);
});
