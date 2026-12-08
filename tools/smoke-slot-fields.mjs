/*
 * Ô vàng của form RFA: người dùng chỉ định "ô này là trường nào" (1.3.14).
 *
 * Bài này khoá hai điều:
 *   1. form master ghi nhãn khác đi thì Ti-MAT **nói ra** ô nào chưa hiểu nghĩa;
 *   2. người dùng chỉ định một lần, ghi theo nhãn — dời dòng, đổi địa chỉ ô
 *      vẫn giữ, và công thức mặc định của trường ấy áp được ngay.
 *
 * Chạy: node tools/smoke-slot-fields.mjs
 */
import { pathToFileURL } from 'node:url';
import { installDom } from './node-env.mjs';

installDom();
const src = (p) => import(pathToFileURL(`${process.cwd()}/src/${p}`).href);
const s = await src('slotForm.js');

let pass = 0;
let fail = 0;
const ok = (cond, label, detail = '') => {
  if (cond) { pass += 1; console.log(`OK   ${label}`); } else { fail += 1; console.log(`SAI  ${label}${detail ? ` — ${detail}` : ''}`); }
};

/*
 * Một form ô vàng dựng tay: nhãn ở cột A, ô nhận giá trị tô vàng ở cột B.
 * Dòng 4 cố ý ghi "Code / Mã:" — cách viết mà bảng nhãn cũ không nhận ra.
 */
const makeForm = (labels) => {
  const rows = labels.map((label) => [label, '']);
  const fills = new Map();
  labels.forEach((_, r) => fills.set(`${r}:1`, 'FFFFFF00'));
  return { sheets: [{ name: 'RFA', rows, merges: [], fills, images: [] }] };
};

const book = makeForm([
  'Hồ sơ đệ trình số / Submittal No:',
  'Mã vật liệu / Material code:',
  'Nhà cung cấp/ Supplier:',
  'Code / Mã:',
]);

const plain = s.readSlotLayout(book);
ok(plain.slots.length === 4, 'doc duoc 4 o vang', String(plain.slots.length));
const byCell = Object.fromEntries(plain.slots.map((slot) => [slot.cell, slot]));
ok(byCell.B1?.field === 'submittalNo', 'nhan quen: Submittal No', byCell.B1?.field);
ok(byCell.B3?.field === 'supplier', 'nhan quen: Supplier', byCell.B3?.field);
ok(!byCell.B4?.field, 'nhan la "Code / Ma" thi may khong doan bua', byCell.B4?.field || '(khong)');

const issues = s.slotIssues(plain);
ok(issues.length === 1 && issues[0].cell === 'B4', 'noi ra dung o chua hieu nghia', JSON.stringify(issues.map((i) => i.cell)));
ok(/Code \/ Mã/.test(issues[0].text), 'cau canh bao nhac lai nhan tren form', issues[0].text);

/* Người dùng chỉ định: ô ấy là "Loại / Code". */
const key = issues[0].labelKey;
ok(!!key, 'co khoa theo nhan de ghi chi dinh', key);
const picked = s.readSlotLayout(book, { [key]: 'loaiCode' });
const pickedCell = picked.slots.find((slot) => slot.cell === 'B4');
ok(pickedCell.field === 'loaiCode', 'chi dinh xong thi o nhan dung truong', pickedCell.field);
ok(pickedCell.id === 'loaiCode', 'id di theo truong nen cong thuc cua truong ap duoc', pickedCell.id);
ok(s.recipeFor(pickedCell, {}) === '{p.colour}_{p.productCode}', 'cong thuc mac dinh cua truong ap ngay', s.recipeFor(pickedCell, {}));
ok(s.slotIssues(picked).length === 0, 'het canh bao sau khi chi dinh');

/* Dời ô xuống dưới: chỉ định ghi theo nhãn nên vẫn đúng. */
const moved = makeForm([
  'Ghi chú khác:',
  'Hồ sơ đệ trình số / Submittal No:',
  'Mã vật liệu / Material code:',
  'Nhà cung cấp/ Supplier:',
  'Code / Mã:',
]);
const movedLayout = s.readSlotLayout(moved, { [key]: 'loaiCode' });
const movedCell = movedLayout.slots.find((slot) => slot.label === 'Code / Mã:');
ok(movedCell.cell === 'B5', 'o da doi dia chi', movedCell.cell);
ok(movedCell.field === 'loaiCode', 'chi dinh van dung sau khi doi dong', movedCell.field);

/* Chỉ định "để trống có chủ ý": máy thôi đoán, và không kêu nữa. */
const blanked = s.readSlotLayout(book, { [s.slotLabelKey('Nhà cung cấp/ Supplier:')]: '' });
const blankCell = blanked.slots.find((slot) => slot.cell === 'B3');
ok(!blankCell.field && blankCell.chosen, 'chon "chua ro" thi may khong gan truong nua', JSON.stringify({ field: blankCell.field, chosen: blankCell.chosen }));
ok(s.slotIssues(blanked).every((i) => i.cell !== 'B3'), 'o da chon thi thoi canh bao');

console.log(`\n${pass}/${pass + fail} dat`);
process.exit(fail ? 1 : 0);
