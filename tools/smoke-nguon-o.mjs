/*
 * **Bàn mapping gánh bao nhiêu phần của hồ sơ** (1.3.30, user 16/10:
 * "tôi không muốn việc tôi đang xây dựng là 1 bảng dựng sẵn. Nó phải thực hiện
 * bằng mapping").
 *
 * Bộ xuất có ba nguồn cho một ô, theo thứ tự: logic dựng sẵn < bàn mapping <
 * người duyệt sửa tay. Logic dựng sẵn **vẫn phải còn** — dòng nào chưa ai nối
 * mà bỏ nó là hồ sơ trắng ô. Nhưng im lặng dùng nó thì không ai biết bàn
 * mapping đang thật sự làm được mấy phần; bài này canh đúng con số ấy.
 *
 * Chạy trên dự án thật trong app đã cài (chỉ đọc). Thiếu dữ liệu thì bỏ qua.
 *
 *   node tools/smoke-nguon-o.mjs
 */
import { readFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { installDom, arrayBufferOf } from './node-env.mjs';

installDom();
globalThis.createImageBitmap = globalThis.createImageBitmap || (async () => ({ width: 1, height: 1, close() {} }));
const src = (p) => import(pathToFileURL(`${process.cwd()}/src/${p}`).href);
const x = await src('xlsx.js');
const t = await src('tracking.js');
const { buildMatWorkbook } = await src('matExport.js');
const { isMatTableForm } = await src('slotForm.js');

let pass = 0;
let fail = 0;
const check = (name, got, want) => {
  const a = JSON.stringify(got);
  const b = JSON.stringify(want);
  if (a === b) { pass += 1; return; }
  fail += 1;
  console.log(`SAI  ${name}  got=${a} want=${b}`);
};

const W = `${process.env.APPDATA}/Ti-MAT/workspace/data`;
if (!existsSync(`${W}/timat-projects.json`)) { console.log('BO QUA: chưa cài app'); process.exit(0); }
const all = (JSON.parse(readFileSync(`${W}/timat-projects.json`, 'utf8')).projects || [])
  .filter((p) => p.extract?.mapping && p.sources?.form?.[0]?.storedName && p.sources?.tracking?.[0]?.storedName);

let project = null;
let formBuf = null;
for (const p of all) {
  const f = `${W}/uploads/${p.id}/form/${p.sources.form[0].storedName}`;
  const tr = `${W}/uploads/${p.id}/tracking/${p.sources.tracking[0].storedName}`;
  if (!existsSync(f) || !existsSync(tr)) continue;
  const buf = readFileSync(f);
  const book = await x.readWorkbook(arrayBufferOf(buf), p.sources.form[0].storedName, { lazyImages: true });
  const ok = isMatTableForm(book);
  x.releaseWorkbook(book);
  if (ok) { project = p; formBuf = buf; break; }
}
if (!project) { console.log('BO QUA: không thấy dự án dùng form MAT dạng bảng'); process.exit(0); }

const e = project.extract;
const tname = project.sources.tracking[0];
const book = await x.readWorkbook(arrayBufferOf(readFileSync(`${W}/uploads/${project.id}/tracking/${tname.storedName}`)), tname.name);
const sheet = book.sheets.find((s) => s.name === e.sheet) || x.pickDataSheet(book.sheets);
const rows = x.withEdits(sheet.rows, e.edits?.[sheet.name]);
const records = t.buildRecords(x.dataRows(rows, e.headerRow), e.mapping, new Map(), {
  fields: e.customFields || [], mapping: e.customMapping || {},
});
const vai = records.slice(0, 6);
console.log(`dự án ${project.name} · ${vai.length} mã đem thử`);

/* ------------------------------------------- 1. không có bàn: tất cả là dựng sẵn */
const khong = await buildMatWorkbook(formBuf, { records: vai, graphValues: {} });
const n0 = khong.cellSources;
check('có sổ đếm nguồn của từng ô', [!!n0?.deBai, !!n0?.deTrinh], [true, true]);
check('chưa nối dây nào thì bàn mapping gánh 0 ô', n0.deBai.ban + n0.deTrinh.ban, 0);
const tong0 = n0.deBai.ban + n0.deBai.dungSan + n0.deBai.spec + n0.deBai.tay
  + n0.deTrinh.ban + n0.deTrinh.dungSan + n0.deTrinh.spec + n0.deTrinh.tay;
check('vẫn có ô được điền (logic dựng sẵn làm việc)', tong0 > 0, true);

/* --------------------------- 2. có bàn trả lời: ô ấy phải được tính cho bàn mapping */
const graphValues = Object.fromEntries(vai.map((r) => [r.key, {
  technical: { requirement: 'TỪ BÀN MAPPING · đề bài', answer: 'TỪ BÀN MAPPING · đệ trình' },
}]));
const co = await buildMatWorkbook(formBuf, { records: vai, graphValues });
const n1 = co.cellSources;
check('ô có dây được tính cho bàn mapping, cả hai bên',
  [n1.deBai.ban, n1.deTrinh.ban], [vai.length, vai.length]);
/*
 * Nối một dây vừa **chuyển** ô đang do dựng sẵn điền, vừa **thêm** ô trước đó
 * bỏ trống — đo trên 8443: bên đề bài 4 ô chuyển + 2 ô mới, bên đệ trình 6 ô
 * đều là mới (dòng Thông số kĩ thuật bên ấy vốn trống). Nên điều phải đúng là:
 * logic dựng sẵn **không phình ra**, và không ô nào mất chữ.
 */
check('nối dây rồi thì logic dựng sẵn không gánh thêm ô nào',
  [n1.deBai.dungSan <= n0.deBai.dungSan, n1.deTrinh.dungSan <= n0.deTrinh.dungSan], [true, true]);
const tong1 = n1.deBai.ban + n1.deBai.dungSan + n1.deBai.spec + n1.deBai.tay
  + n1.deTrinh.ban + n1.deTrinh.dungSan + n1.deTrinh.spec + n1.deTrinh.tay;
check('không ô nào mất chữ sau khi nối', tong1 >= tong0, true);

/* ------------------------------------- 3. người duyệt sửa tay đứng trên bàn mapping */
const formEdits = Object.fromEntries(vai.map((r) => [r.key, { technical: { answer: 'SỬA TAY' } }]));
const tay = await buildMatWorkbook(formBuf, { records: vai, graphValues, formEdits });
check('ô sửa tay tính cho người, không tính cho bàn',
  [tay.cellSources.deTrinh.tay, tay.cellSources.deTrinh.ban], [vai.length, 0]);

/* ----------------------------------------------- 4. ô trống không tính cho ai cả */
const trong = await buildMatWorkbook(formBuf, {
  records: vai,
  graphValues: Object.fromEntries(vai.map((r) => [r.key, { technical: { answer: '   ' } }])),
});
check('ô chỉ có khoảng trắng không được tính là bàn mapping điền',
  trong.cellSources.deTrinh.ban, 0);

console.log(`${pass}/${pass + fail} dat`);
if (fail) process.exit(1);
