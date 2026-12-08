// Đơn mapping ra/vào Excel (1.3.3): xuất rồi nhập lại phải ra đúng bộ luật cũ; sửa trong file thì luật đổi đúng chỗ.
import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { installDom, arrayBufferOf } from './node-env.mjs';

installDom();
const src = (p) => import(pathToFileURL(`${process.cwd()}/src/${p}`).href);
const x = await src('xlsx.js');
const tree = await src('canvas/tree.js');
const sheetLib = await src('canvas/mappingSheet.js');
const rulesLib = await src('canvas/rules.js');
const JSZip = (await import('jszip')).default;

let pass = 0;
let fail = 0;
const ok = (cond, label, detail = '') => {
  if (cond) { pass += 1; console.log(`OK   ${label}`); } else { fail += 1; console.log(`FAIL ${label}${detail ? ` — ${detail}` : ''}`); }
};

const W = `${process.env.APPDATA}/Ti-MAT/workspace/data`;
const storeFile = `${W}/timat-projects.json`;
const project = existsSync(storeFile)
  ? (JSON.parse(readFileSync(storeFile, 'utf8')).projects || []).find((p) => (p.sources?.tracking?.[0]?.storedName || '').includes('8412') && p.extract?.mapping)
  : null;
if (!project) { console.log('BO QUA: khong thay du an 8412 trong app da cai'); process.exit(0); }

const e = project.extract;
const trackingName = project.sources.tracking[0].name;
const workbook = await x.readWorkbook(arrayBufferOf(readFileSync(`${W}/uploads/${project.id}/tracking/${project.sources.tracking[0].storedName}`)), trackingName, { lazyImages: true });
const sheet = workbook.sheets.find((s) => s.name === e.sheet) || x.pickDataSheet(workbook.sheets);
const meta = { id: tree.fileKey('tracking', trackingName), name: trackingName, folderId: 'tracking', kind: 'workbook', sheetNames: workbook.sheets.map((s) => s.name) };
const branch = (tree.explodeWorkbook('tracking', meta, workbook).children || []).find((b) => b.sheetName === sheet.name);
const sourceNode = tree.trackingTable(branch, sheet.rows, e.mapping, { x: 0, y: 0 });
const formFile = `${W}/uploads/${project.id}/form/${project.sources.form[0].storedName}`;
const formBook = await x.readWorkbook(arrayBufferOf(readFileSync(formFile)), 'form.xlsx', { lazyImages: true });
const formNode = tree.formTableFromLayout({ id: tree.fileKey('form', project.sources.form[0].name), name: project.sources.form[0].name }, tree.readFormLayout(formBook));

const rules = e.mappingRules || rulesLib.emptyRules();
const norm = (r) => JSON.stringify({
  removed: [...(r.removed || [])].sort(),
  added: [...(r.added || [])].map((l) => rulesLib.linkKey(l) + '|' + (l.rule || '') + '|' + (l.arg || '') + '|' + (l.when || '')).sort(),
  tuned: [...(r.tuned || [])].map((t) => `${t.key}|${t.rule || ''}|${t.arg || ''}|${t.when || ''}|${t.note || ''}`).sort(),
});

const built = await sheetLib.buildMappingWorkbook({ sourceNode, formNode, rules, title: 'test' });
const buf = Buffer.from(await built.blob.arrayBuffer());
if (process.argv[2]) writeFileSync(process.argv[2], buf);
const book = await x.readWorkbook(arrayBufferOf(buf), 'don.xlsx');
const main = book.sheets.find((s) => s.name === sheetLib.SHEET_NAME);
ok(!!main && main.rows.length > 20 && book.sheets.some((s) => s.name === 'Danh mục'), `file co sheet "${sheetLib.SHEET_NAME}" (${main?.rows.length - 1} moi noi) + Danh muc`);

const back = sheetLib.rulesFromRows(main.rows, { sourceNode, formNode });
ok(norm(back.rules) === norm(rules) && !back.skipped.length, 'xuat -> nhap lai = dung don cu', JSON.stringify({ skipped: back.skipped, a: norm(rules).slice(0, 200), b: norm(back.rules).slice(0, 200) }));

/* Màu: nhãn nhóm đậm theo vùng, dòng đã cắt màu xám. */
const zip = await JSZip.loadAsync(buf);
const xml = await zip.file('xl/worksheets/sheet1.xml').async('string');
const styles = await zip.file('xl/styles.xml').async('string');
ok(['FFF79646', 'FFFF453A', 'FF00B050', 'FFBF5AF2'].every((c) => styles.includes(c)) && /<c r="B2" s="[6-9]"/.test(xml), 'to mau theo nhom nguon (cam/do/xanh/tim)');

/* Sửa trong file: tắt một mối đang dùng + đổi quy tắc một mối khác. */
const header = main.rows[0].map(String);
const iUse = header.indexOf('Dùng');
const iRule = header.indexOf('Quy tắc');
const iArg = header.indexOf('Tham số');
const iFrom = header.indexOf('Mã nguồn');
const rowsEdited = main.rows.map((r) => [...r]);
const offAt = rowsEdited.findIndex((r, i) => i > 0 && r[iUse] === 'Có' && r[header.indexOf('Trạng thái')] === 'Mặc định');
rowsEdited[offAt][iUse] = 'Không';
const offKey = rulesLib.linkKey({ from: rowsEdited[offAt][iFrom], row: rowsEdited[offAt][header.indexOf('Mã dòng')], side: rowsEdited[offAt][header.indexOf('Mã cột')], readIndex: rowsEdited[offAt][header.indexOf('Thứ tự đọc')] === '' ? null : Number(rowsEdited[offAt][header.indexOf('Thứ tự đọc')]) });
const tuneAt = rowsEdited.findIndex((r, i) => i > 0 && i !== offAt && r[iUse] === 'Có' && /\.details$/.test(r[iFrom]));
rowsEdited[tuneAt][iRule] = 'named';
rowsEdited[tuneAt][iArg] = 'kich thuoc, size';
const edited = sheetLib.rulesFromRows(rowsEdited, { sourceNode, formNode });
ok(edited.rules.removed.includes(offKey), 'Dung = Khong -> moi noi bi cat', offKey);
ok(edited.rules.tuned.some((t) => t.arg === 'kich thuoc, size') || edited.rules.added.some((l) => l.arg === 'kich thuoc, size'), 'doi Quy tac/Tham so -> luat doi dung cho');
const bad = rowsEdited.map((r) => [...r]);
bad[tuneAt][iRule] = 'khongco';
ok(sheetLib.rulesFromRows(bad, { sourceNode, formNode }).skipped.length === 1, 'quy tac khong hop le -> bao ro dong, bo qua');

console.log(`\n${pass}/${pass + fail} dat`);
process.exit(fail ? 1 : 0);
