/*
 * Spec gốc → nhóm đề bài (1.3.13, user 26/09).
 *
 * Bài này khoá đúng bốn điều đã thống nhất:
 *   1. Spec gốc thắng cột hợp đồng của Tracking ở ô ĐỀ BÀI;
 *   2. sửa tay và bàn mapping vẫn thắng Spec;
 *   3. ô ĐỆ TRÌNH không còn dán kèm chữ spec (hai bên giống nhau là mất phép so);
 *   4. Spec ghi khác Tracking thì bật cờ `specOverride` — chỗ bản xuất tô cam.
 *
 * Chạy: node tools/smoke-spec-requirement.mjs
 */
import { pathToFileURL } from 'node:url';

const src = (p) => import(pathToFileURL(`${process.cwd()}/src/${p}`).href);
const { formRows, buildAnswer } = await src('matForm.js');
const { requirementOf, specRowFor, rowCells } = await src('matEvaluation.js');
const { specDetailsText } = await src('specTable.js');

let pass = 0;
let fail = 0;
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) pass += 1; else fail += 1;
  console.log(`${ok ? 'OK  ' : 'SAI '} ${name}${ok ? '' : `  got=${JSON.stringify(got)} want=${JSON.stringify(want)}`}`);
};

const rowOf = (key) => formRows.find((row) => row.key === key);

/* Một bản ghi Tracking như bộ trích lọc dựng ra. */
const record = {
  key: 'SA-TL01',
  code: 'SA-TL01',
  sourceRow: 12,
  contract: {
    details: 'Type/ Loại: Porcelain tile\nKích thước: 600x600mm\nXuất xứ: Việt Nam',
    manufacturer: 'Đồng Tâm',
  },
  proposal: {
    details: 'Type/ Loại: Porcelain tile\nKích thước: 600x600mm',
    manufacturer: 'Đồng Tâm',
    brand: '',
  },
  review: {},
};

/* Một hàng bảng spec gốc như specTable đọc ra từ PDF. */
const specRow = {
  no: '7',
  codes: ['SA-TL01'],
  fields: {
    description: { label: 'Description/ Mô tả', value: 'Porcelain tile/ Gạch bán sứ' },
    size: { label: 'Size/ Kích thước', value: '800x800mm' },
    origin: { label: 'Origin/ Xuất xứ', value: 'Tây Ban Nha' },
  },
  location: { en: 'Lobby', vi: 'Sảnh' },
  comments: 'REV02',
  supplier: 'Ceramic House',
  supplierFields: { brand: 'Porcelanosa', firm: 'Ceramic House' },
  page: 4,
};

/* --- 1. Khối chữ dựng lại từ hàng spec --- */
const details = specDetailsText(specRow);
check('khối chữ spec có đủ nhãn', [
  details.includes('Description/ Mô tả: Porcelain tile/ Gạch bán sứ'),
  details.includes('Size/ Kích thước: 800x800mm'),
  details.includes('Thương hiệu / Brand: Porcelanosa'),
  details.includes('Nhà cung cấp / Supplier: Ceramic House'),
], [true, true, true, true]);
check('hàng spec rỗng thì khối chữ rỗng', specDetailsText(null), '');

/* --- 2. Spec gốc thắng Tracking ở ô đề bài --- */
const ctx = { specText: '', specFields: {}, specRow };
check('kích thước: đề bài lấy theo spec', requirementOf(rowOf('size'), record, ctx).text, '800x800mm');
check('kích thước: Tracking vẫn được ghi lại', requirementOf(rowOf('size'), record, ctx).tracking, '600x600mm');
check('kích thước: spec ghi đè Tracking', requirementOf(rowOf('size'), record, ctx).specOverride, true);
check('xuất xứ: đề bài lấy theo spec', requirementOf(rowOf('origin'), record, ctx).text, 'Tây Ban Nha');
check('thương hiệu: lấy từ cột Supplier của spec', requirementOf(rowOf('brand'), record, ctx).text, 'Porcelanosa');

/* --- 3. Spec không nói gì về dòng ấy → giữ nguyên logic cũ --- */
const manufacturer = requirementOf(rowOf('manufacturer'), record, ctx);
check('nhà sản xuất: spec không có → giữ Tracking', manufacturer.text, 'Đồng Tâm');
check('nhà sản xuất: không coi là spec ghi đè', [manufacturer.from, manufacturer.specOverride], ['tracking', false]);

/* --- 4. Spec trùng Tracking thì không tô cảnh báo --- */
const sameSpec = { ...specRow, fields: { ...specRow.fields, size: { label: 'Size', value: '600 x 600 mm' } } };
const sameSize = requirementOf(rowOf('size'), record, { specText: '', specFields: {}, specRow: sameSpec });
check('spec trùng Tracking: vẫn là nguồn spec', sameSize.from, 'spec:table');
check('spec trùng Tracking: không bật cờ ghi đè', sameSize.specOverride, false);

/* --- 5. Bàn mapping và sửa tay vẫn thắng spec --- */
check('bàn mapping thắng spec', requirementOf(rowOf('size'), record, {
  ...ctx, wired: { requirement: '1200x600mm' },
}).text, '1200x600mm');
check('sửa tay thắng tất cả', requirementOf(rowOf('size'), record, {
  ...ctx, wired: { requirement: '1200x600mm' }, override: { requirement: 'người duyệt gõ' },
}).text, 'người duyệt gõ');
check('sửa tay: không còn tính là spec ghi đè', requirementOf(rowOf('size'), record, {
  ...ctx, override: { requirement: 'người duyệt gõ' },
}).specOverride, false);

/* --- 6. Ô đệ trình không còn dán chữ spec --- */
const answer = buildAnswer(rowOf('size'), record, '', {}, specRow);
check('đệ trình đúng bằng chữ Tracking', answer.combined, '600x600mm');
check('đệ trình không mang nhãn spec', /Spec gốc|spec crop/.test(answer.combined), false);
check('vẫn trả về giá trị spec cho bên gọi', answer.spec, '800x800mm');

/* --- 7. Một mã, một hàng spec --- */
check('mã có đúng một hàng spec', specRowFor(record, { 'SA-TL01': [specRow] }), specRow);
check('mã có hai hàng spec thì không tự chọn', specRowFor(record, { 'SA-TL01': [specRow, { ...specRow, no: '8' }] }), null);
check('mã không có trong spec', specRowFor(record, {}), null);

/* --- 8. rowCells (màn hình + đánh giá) nói cùng một chuyện --- */
const cells = rowCells(rowOf('size'), record, { specRow });
check('rowCells: đề bài theo spec', cells.requirement, '800x800mm');
check('rowCells: đệ trình theo Tracking', cells.tracking, '600x600mm');
check('rowCells: có cờ ghi đè cho màn hình', cells.specOverride, true);

/* --- 9. Ô cắt tay của người duyệt thắng bảng spec --- */
check('ô người duyệt tự cắt thắng bảng spec', requirementOf(rowOf('size'), record, {
  ...ctx, specFields: { size: { text: '900x900mm' } },
}).text, '900x900mm');

console.log(`\n${pass}/${pass + fail} dat`);
process.exit(fail ? 1 : 0);
