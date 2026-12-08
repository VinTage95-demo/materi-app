/*
 * Mẫu SPEC làm **form của bàn mapping**: khối nhãn thành ô đích, nối thẳng
 * được như form RFA, không cần đường riêng.
 *
 * User 20/10: "Với dạng file như này tôi muốn được mapping kết nối trực tiếp
 * các trường vào các vị trí như ô khoanh đỏ."
 *
 *   node tools/smoke-spec-slot.mjs
 */
import { existsSync, readFileSync } from 'node:fs';
import { installDom, arrayBufferOf } from './node-env.mjs';
import { slotLayoutFor, formFileVerdict, specSlotLayout, SLOT_FIELDS } from '../src/slotForm.js';

installDom();

let pass = 0;
let fail = 0;
const check = (name, got, want) => {
  const a = JSON.stringify(got);
  const b = JSON.stringify(want);
  if (a === b) { pass += 1; return; }
  fail += 1;
  console.log(`SAI  ${name}\n     got=${a}\n     want=${b}`);
};

/* Bộ tên trường phải đủ cho khối SPEC, nếu không vài ô thành "nhãn lạ". */
const co = (k) => SLOT_FIELDS.some((f) => f.key === k);
check('bộ trường có đủ ba trường riêng của khối SPEC',
  ['finish', 'technical', 'note'].map(co), [true, true, true]);

/* ------------------------------------------- mẫu dựng tay, đúng hình thật */
const o = (rows) => Array.from(rows, (r) => r || []);
const MAU = o([
  ['ĐẶC ĐIỂM KỸ THUẬT VẬT LIỆU HOÀN THIỆN'],
  ['DỰ ÁN:', '', '', '', 'PHÁT HÀNH :', ''],
  ['ID :', '', '', '', 'PHIÊN BẢN :', ''],
  [],
  [],
  ['CHỦNG LOẠI :', '', '', '', 'MÃ SỐ', ''],
  ['SỐ HIỆU:', ''],
  ['KÍCH THƯỚC:', ''],
  ['HOÀN THIỆN :', ''],
  ['NHÀ CUNG CẤP :', ''],
  ['TEL:', 0],
  ['EMAIL:', 0],
  ['WEB:', 0],
  ['LIÊN HỆ', 0],
  ['VỊ TRÍ', ''],
  ['THÔNG SỐ KỸ THUẬT', ''],
  [],
  ['GHI CHÚ:', ''],
]);
const book = {
  sheets: [
    { name: 'Bia', rows: [[]], merges: [] },
    { name: 'BiaLot', rows: [[]], merges: [] },
    { name: 'GhiChu', rows: [[]], merges: [] },
    { name: 'MASTER_TEMPLATE', rows: MAU, merges: [] },
    { name: 'tblVendor', rows: [[]], merges: [] },
  ],
};

const lay = slotLayoutFor(book);
check('nhận ra mẫu SPEC dù khối nằm ở sheet thứ tư, không phải sheet đầu',
  [lay?.source, lay?.sheetName], ['spec', 'MASTER_TEMPLATE']);
check('ô đích đúng từng chỗ người dùng khoanh',
  lay.slots.map((s) => `${s.cell}=${s.field || '?'}`),
  ['B6=series', 'F6=materialCode', 'B7=loaiCode', 'B8=size', 'B9=finish',
    'B10=supplier', 'B15=applyArea', 'B16=technical', 'B18=note']);

/*
 * Slot của mẫu SPEC phải **cùng hình dạng** với slot của form RFA.
 *
 * Tự gán `field` đã làm app nổ "Cannot read properties of undefined (reading
 * 'split')": `nameSlots` đặt `field` là **chuỗi khoá**, tự gán thì ra object,
 * và thiếu luôn `id` / `title` / `labelKey` mà màn hình dùng tiếp. Bài kiểm cũ
 * soi `s.field?.key` nên xanh với cả hai hình dạng — xanh vì lý do khác.
 */
check('field là chuỗi khoá, không phải object',
  lay.slots.every((s) => typeof s.field === 'string'), true);
check('mỗi ô đích đủ khoá mà màn hình dùng: id, title, labelKey, continuation',
  lay.slots.every((s) => typeof s.id === 'string' && typeof s.title === 'string'
    && typeof s.labelKey === 'string' && typeof s.continuation === 'boolean'), true);
check('tên hiển thị lấy từ bộ trường chung, không phải nhãn thô',
  lay.slots.map((s) => s.title).slice(0, 3),
  ['Chủng loại / Series', 'Mã vật liệu / Material code', 'Loại / Code']);

/*
 * Bốn ô TEL/EMAIL/WEB/LIÊN HỆ là công thức `XLOOKUP(B10, tblVendor!…)` tự tra
 * theo nhà cung cấp. Biến chúng thành ô đích là nối dây đạp mất công thức, và
 * hồ sơ mất luôn đường tự điền — nên chúng phải **vắng mặt**.
 */
check('bốn ô công thức tra nhà cung cấp không được làm ô đích',
  lay.slots.filter((s) => ['B11', 'B12', 'B13', 'B14'].includes(s.cell)), []);
check('mọi ô đích đều đã có tên trường, không ô nào là "nhãn lạ"',
  lay.slots.filter((s) => !s.field).length, 0);
check('bố cục mang theo chỗ mở khối và chiều cao, để đổ nhiều vật liệu',
  lay.spec, { blockStart: 4, blockHeight: 14 });

check('form kiểu khác thì không bị nhận nhầm là mẫu SPEC',
  specSlotLayout({ sheets: [{ name: 'Sheet1', rows: o([['Tên', 'Giá trị']]), merges: [] }] }), null);

/* ------------------------------------------ mẫu SPEC thật của anh Vinh */
const THAT = 'C:/Users/Admin/OneDrive/Desktop/SPEC/SPEC_TEMPLATE.xlsx';
if (existsSync(THAT)) {
  const x = await import('../src/xlsx.js');
  const that = await x.readWorkbook(arrayBufferOf(readFileSync(THAT)), 'SPEC_TEMPLATE.xlsx', { lazyImages: true });
  const v = formFileVerdict(that, 'SPEC_TEMPLATE.xlsx');
  check('file thật: ô Form nhận, và gọi đúng tên kiểu', [v.ok, v.kind], [true, 'spec']);
  const l = slotLayoutFor(that);
  check('file thật: ra đúng chín ô đích, đúng chỗ',
    l.slots.map((s) => s.cell), ['B6', 'F6', 'B7', 'B8', 'B9', 'B10', 'B15', 'B16', 'B18']);
  check('file thật: không ô công thức nào lọt vào',
    l.slots.some((s) => ['B11', 'B12', 'B13', 'B14'].includes(s.cell)), false);
} else {
  console.log('(bỏ qua phần file thật: không còn ở Desktop)');
}

console.log(`${pass}/${pass + fail} dat`);
if (fail) process.exit(1);
