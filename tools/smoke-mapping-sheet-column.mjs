/*
 * Xuất/nhập đơn mapping khi bàn nối **thẳng từ cột** (1.3.18, user 5/10).
 *
 * Trước đây nút “Xuất Excel” gặp bàn kiểu này là chỉ hiện một dòng thông báo
 * “chưa dựng xong bàn mapping” rồi thôi — không có file nào tải về, nên người
 * dùng không có cách nào đọc lại các mối nối để sửa.
 *
 * Bài này khoá: bảng nguồn dựng được từ các bảng cột thật, file xuất ra đúng
 * **số dây đang có trên bàn**, và nhập lại đọc được chính file ấy.
 *
 * Chạy: node tools/smoke-mapping-sheet-column.mjs
 */
import { readFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { installDom, arrayBufferOf } from './node-env.mjs';

installDom();
globalThis.createImageBitmap = globalThis.createImageBitmap || (async () => ({ width: 1, height: 1, close() {} }));
const src = (p) => import(pathToFileURL(`${process.cwd()}/src/${p}`).href);
const { buildMappingWorkbook, mappingRows, rulesFromRows, SHEET_NAME } = await src('canvas/mappingSheet.js');
const { formIndex, edgeToLink } = await src('canvas/rules.js');
const { TRACKING_TABLE } = await src('canvas/tree.js');
const x = await src('xlsx.js');

let pass = 0;
let fail = 0;
const ok = (cond, label, detail = '') => {
  if (cond) { pass += 1; console.log(`OK   ${label}`); } else { fail += 1; console.log(`SAI  ${label}${detail ? ` — ${detail}` : ''}`); }
};

const W = `${process.env.APPDATA}/Ti-MAT/workspace/data`;
const storeFile = `${W}/timat-projects.json`;
const project = existsSync(storeFile)
  ? (JSON.parse(readFileSync(storeFile, 'utf8')).projects || [])
    .find((p) => (p.extract?.canvas?.edges || []).length && (p.extract?.canvas?.nodes || []).some((n) => /^tbl::tracking:[^:]/.test(n.id || '')))
  : null;
if (!project) { console.log('BO QUA: khong thay du an nao noi thang tu cot'); process.exit(0); }

const canvas = project.extract.canvas;
const formNode = canvas.nodes.find((n) => n.data?.kind === 'output');
const files = canvas.nodes.filter((n) => n.data?.kind === 'source' && String(n.id).startsWith('tbl::tracking'));
ok(!!formNode && files.length > 0, 'ban that: co bang form va bang cot', `${files.length} bang cot`);

/* Bảng nguồn gộp — đúng cách màn hình dựng khi không có bảng vai trò. */
const seen = new Set();
const fields = [];
files.forEach((node) => (node.data?.fields || []).forEach((field) => {
  if (seen.has(field.key)) return;
  seen.add(field.key);
  fields.push({ ...field, origin: field.origin || `${node.data?.sheetName || ''}!${field.ref || ''}` });
}));
const sourceNode = { ...files[0], data: { ...files[0].data, title: 'Tracking · cột của file', fields } };
ok(fields.length > 0, 'gop duoc truong tu cac bang cot', `${fields.length} truong`);

const index = formIndex(formNode);
const links = canvas.edges.map((edge) => edgeToLink({ ...edge, source: TRACKING_TABLE }, index)).filter(Boolean);
ok(links.length === canvas.edges.length, 'moi day deu doc ra duoc thanh mot moi noi', `${links.length}/${canvas.edges.length}`);

const rows = mappingRows({ sourceNode, formNode, rules: project.extract.mappingRules || null, links });
ok(rows.length === links.length, 'bang don mapping co dung so dong', `${rows.length}/${links.length}`);
ok(rows.every((r) => r.cell && r.row), 'moi dong deu noi ro o form va dong form', JSON.stringify(rows[0] || {}).slice(0, 120));
ok(rows.some((r) => r.fromLabel && r.fromLabel !== r.from), 'co ten cot that de nguoi doc hieu', JSON.stringify(rows.slice(0, 2).map((r) => `${r.from}=${r.fromLabel}`)));

const { blob, rows: count } = await buildMappingWorkbook({ sourceNode, formNode, rules: project.extract.mappingRules || null, title: project.name, links });
ok(blob && blob.size > 2000, 'dung duoc file .xlsx de tai ve', `${blob?.size || 0} byte`);
ok(count === links.length, 'file ghi dung so moi noi', `${count}`);

/* Đọc lại chính file vừa dựng. */
const book = await x.readWorkbook(await blob.arrayBuffer(), 'don.xlsx', { lazyImages: true });
const sheet = book.sheets.find((s) => s.name === SHEET_NAME);
ok(!!sheet, `doc lai duoc sheet "${SHEET_NAME}"`);
const back = rulesFromRows(sheet.rows, { sourceNode, formNode });
ok(back.used === links.length, 'nhap lai dem dung so moi noi dang dung', `${back.used}/${links.length}`);
ok(back.skipped.length === 0, 'khong bo qua dong nao', JSON.stringify(back.skipped.slice(0, 3)));

console.log(`\nban that (${project.name}): ${links.length} day -> ${count} dong trong file don mapping`);
console.log(`\n${pass}/${pass + fail} dat`);
process.exit(fail ? 1 : 0);
