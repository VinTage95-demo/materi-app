// Sức khoẻ file xuất (1.3.4): hồ sơ đầy đủ phải mở được mà Excel không phải "repair".
// Chạy trên dự án trong app đã cài (chỉ đọc). Thiếu dữ liệu thì bỏ qua.
import { readFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { installDom, arrayBufferOf } from './node-env.mjs';

installDom();
globalThis.createImageBitmap = globalThis.createImageBitmap || (async () => ({ width: 1, height: 1, close() {} }));
const src = (p) => import(pathToFileURL(`${process.cwd()}/src/${p}`).href);
const x = await src('xlsx.js');
const t = await src('tracking.js');
const tree = await src('canvas/tree.js');
const { buildMatWorkbook } = await src('matExport.js');
const { checkWorkbookZip } = await src('xlsxCheck.js');
const JSZip = (await import('jszip')).default;

let pass = 0;
let fail = 0;
const ok = (cond, label, detail = '') => {
  if (cond) { pass += 1; console.log(`OK   ${label}`); } else { fail += 1; console.log(`FAIL ${label}${detail ? ` — ${detail}` : ''}`); }
};

const W = `${process.env.APPDATA}/Ti-MAT/workspace/data`;
const storeFile = `${W}/timat-projects.json`;
const candidates = existsSync(storeFile)
  ? (JSON.parse(readFileSync(storeFile, 'utf8')).projects || []).filter((p) => p.extract?.mapping && p.sources?.form?.[0]?.storedName)
  : [];
/*
 * Chỉ nhận dự án dùng **form MAT dạng bảng**. Dự án dùng form RFA (tờ bìa nhãn
 * – giá trị) đi đường `buildSlotWorkbook`, nên đem nó vào bài này là bài tự
 * dựng sai đề rồi báo hỏng.
 */
const { isMatTableForm } = await src('slotForm.js');
let project = null;
for (const candidate of candidates) {
  const formName = candidate.sources.form[0];
  const path = `${W}/uploads/${candidate.id}/form/${formName.storedName}`;
  if (!existsSync(path)) continue;
  const book = await x.readWorkbook(arrayBufferOf(readFileSync(path)), formName.storedName, { lazyImages: true });
  const isMat = isMatTableForm(book);
  x.releaseWorkbook(book);
  if (isMat) { project = candidate; break; }
}
if (!project) { console.log('BO QUA: khong thay du an dung form MAT dang bang trong app da cai'); process.exit(0); }

const e = project.extract;
const file = (kind, name) => `${W}/uploads/${project.id}/${kind}/${name}`;
const source = project.sources.tracking[0];
const workbook = await x.readWorkbook(arrayBufferOf(readFileSync(file('tracking', source.storedName))), source.name);
const sheet = workbook.sheets.find((s) => s.name === e.sheet) || x.pickDataSheet(workbook.sheets);
const rows = x.withEdits(sheet.rows, e.edits?.[sheet.name]);
const records = t.buildRecords(x.dataRows(rows, e.headerRow), e.mapping, x.imagesByCell(sheet.images), { fields: e.customFields || [], mapping: e.customMapping || {} });
const formBuf = readFileSync(file('form', project.sources.form[0].storedName));
ok(records.length > 20, `du an ${project.name}: ${records.length} vat lieu de kiem ban day du`);

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
/* Ảnh spec giả cho mọi mã: ép mọi sheet đều có ảnh trong ô — đúng kiểu hồ sơ đầy đủ. */
const specCrops = Object.fromEntries(records.map((r) => [r.key, { name: `spec-${r.code}.png`, ext: 'png', blob: new Blob([png], { type: 'image/png' }) }]));

const build = async (list, crops = specCrops) => {
  const res = await buildMatWorkbook(formBuf, { records: list, specCrops: crops });
  const zip = await JSZip.loadAsync(await res.blob.arrayBuffer());
  return { res, zip, problems: await checkWorkbookZip(zip) };
};

const few = await build(records.slice(0, 5));
ok(!few.problems.length && !few.res.problems.length, `xuat 5 ma: khong van de cau truc`, few.problems.join('; '));

const all = await build(records);
ok(all.res.sheetCount === records.length, `xuat day du: ${all.res.sheetCount} sheet`);
ok(!all.problems.length, 'xuat day du: khong van de cau truc (khong con rel treo, o anh dung kieu)', all.problems.slice(0, 5).join('; '));

/* Ô ảnh trong ô phải giống hệt cách Excel ghi: t="e" + #VALUE! + vm. */
const sheetPart = Object.keys(all.zip.files).find((p) => /worksheets\/timat1\.xml$/.test(p));
const xml = await all.zip.file(sheetPart).async('string');
const cells = [...xml.matchAll(/<c r="[A-Z]+\d+"[^>]*vm="\d+"[^>]*>[\s\S]{0,40}?<\/c>/g)].map((m) => m[0]);
ok(cells.length > 0 && cells.every((c) => /\st="e"/.test(c) && c.includes('#VALUE!')), 'o anh trong o: t="e" + #VALUE! nhu Excel', cells[0]);

/* Không còn liên kết trỏ tới sheet mẫu / calcChain đã gỡ. */
const wbRels = await all.zip.file('xl/_rels/workbook.xml.rels').async('string');
ok(!/calcChain\.xml/.test(wbRels) && !/worksheets\/sheet1\.xml/.test(wbRels), 'workbook.xml.rels khong con lien ket treo', wbRels.slice(0, 200));

/* 1.3.5 — tên ảnh có xuống dòng / khoảng trắng (ô gom hai mã) phải được làm sạch, nếu không Excel từ chối cả file. */
const messy = await build(records.slice(0, 2).map((r, i) => ({ ...r, key: `${r.key}-m${i}`, code: `${r.code}-m${i}` })), {
  [`${records[0].key}-m0`]: { name: 'spec-goc-SA-LM01a\nSA-LM01.1.png', ext: 'png', blob: new Blob([png], { type: 'image/png' }) },
  [`${records[1].key}-m1`]: { name: 'spec goc #2 [b].png', ext: 'png', blob: new Blob([png], { type: 'image/png' }) },
});
const messyNames = Object.keys(messy.zip.files).filter((p) => p.startsWith('xl/media/'));
ok(messyNames.every((p) => /^[A-Za-z0-9._/-]+$/.test(p)), 'ten anh duoc lam sach (khong xuong dong, khong khoang trang)', messyNames.join(' '));
ok(!messy.problems.length, 'file co anh ten la: van khong van de cau truc', messy.problems.join('; '));

/* Ảnh giống hệt nhau chỉ vào file một lần. */
const twice = await build([...records.slice(0, 3), ...records.slice(0, 3).map((r) => ({ ...r, key: `${r.key}-x`, code: `${r.code}-x` }))]);
const media = Object.keys(twice.zip.files).filter((p) => p.startsWith('xl/media/'));
/* Gấp đôi số sheet mà **không** gấp đôi số file ảnh: ảnh giống hệt nhau chỉ vào file một lần. */
const once = await build(records.slice(0, 3));
const mediaOnce = Object.keys(once.zip.files).filter((p) => p.startsWith('xl/media/'));
ok(media.length <= mediaOnce.length + 1,
  `anh trung chi luu mot lan (3 sheet: ${mediaOnce.length} file media · 6 sheet: ${media.length} file media)`);

console.log(`\n${pass}/${pass + fail} dat`);
process.exit(fail ? 1 : 0);
