/*
 * Bản kế hoạch đổ dữ liệu: TRACKING → các sheet nhóm của mẫu SPEC.
 *
 * Macro `SUBMIT_SPEC` gọi cột bằng chữ cái. Bài này canh chuyện khác: Ti-MAT
 * **suy ra** vai của từng cột từ tiêu đề, nên cùng một mã chạy được cho cả VLHT
 * và FUR — hai bên chỉ khác đúng một dòng ảnh phụ, mà cái đó thì có thì đổ,
 * không có thì thôi.
 *
 *   node tools/smoke-spec-plan.mjs
 */
import { existsSync, readFileSync } from 'node:fs';
import { installDom, arrayBufferOf } from './node-env.mjs';
import { readSpecTemplate } from '../src/specTemplate.js';
import { readTrackingShape, buildSpecPlan, positionsOf, revisionOf, sheetName } from '../src/specPlan.js';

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

/* `Array.from` chứ không `map`: mảng dựng bằng chỉ số có lỗ, `map` giữ lỗ. */
const o = (rows) => Array.from(rows, (r) => r || []);

/* ----------------------------------------------------------- mẫu SPEC (như smoke-spec-template) */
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
const tpl = readSpecTemplate([
  { name: 'Bia', rows: [[]] },
  { name: 'BiaLot', rows: [[]] },
  { name: 'GhiChu', rows: [[]] },
  { name: 'MASTER_TEMPLATE', rows: MAU },
  { name: 'tblVendor', rows: [[]] },
]);

/* ------------------------------------------- TRACKING dựng theo đúng tiêu đề của master VLHT */
function tracking({ anhPhu = true, anh = [[12, 7], [12, 8], [12, 9]], tenE = 'Thông tin kỹ thuật' } = {}) {
  const r = [];
  r[5] = ['MSDA', 'TÊN DỰ ÁN'];
  r[6] = ['8205', 'Nam Long_Mizuki_CCTM1', '', '', '', 'Phát hành REV00'];
  r[7] = ['No. Số TT', 'Code Mã VL', 'TTT ĐỀ XUẤT', 'Column1', 'Column2', 'Column3', 'Column4',
    'HÌNH ẢNH', 'HÌNH ẢNH', 'HÌNH ẢNH', 'TẦNG', 'TẦNG', 'TẦNG', 'TẦNG'];
  r[8] = ['', '', 'Description Mô tả', 'Hoàn Thiện', tenE,
    "Supplier's Code Proposal", "Supplier's Proposal NCC",
    'Images Hình Ảnh Mẫu', anhPhu ? 'Images 2 Hình Ảnh Mẫu' : '', 'Note'];
  r[9] = ['', '', '', '', '', '', '', '', '', '', 'KHU VỰC', 'SẢNH', 'HÀNH LANG', 'WC'];
  r[11] = ['ĐÁ (ST)'];
  r[12] = ['1', 'ST-01', 'Đá granite', 'Mài bóng', '600x600x20mm', 'G-682', 'HOÀNG DIỆU',
    '', '', 'chữ này phải nhường chỗ cho hình', 'TẦNG 1', 'X', '', 'X'];
  r[13] = ['2', 'ST-02', 'Đá marble', 'Mài mờ', '800x800x18mm', 'M-114', 'ĐÁ VIỆT',
    '', '', '', 'TẦNG 2', '', 'X'];
  r[14] = ['GƯƠNG (MI)'];
  r[15] = ['3', 'MI-01', 'Gương bạc', 'Mài vát', 'dày 5mm', 'MR-5', 'ĐÌNH QUỐC', '', '', 'dùng keo chuyên dụng'];
  return { name: 'TRACKING', rows: o(r), images: anh.map(([row, col]) => ({ row, col, renderable: true })) };
}

/* ------------------------------------------------------- 1. đọc hình dạng theo tiêu đề */
const shape = readTrackingShape(tracking());
check('tìm đúng dòng tiêu đề (dòng 8)', shape.headerRow, 7);
check('suy ra vai từng cột từ tiêu đề hai dòng', shape.columns, {
  no: 0, code: 1, kind: 2, finish: 3, technical: 4, model: 5, supplier: 6,
  image: 7, image2: 8, note: 9, area: 10,
});
check('"Supplier\'s Code Proposal" về model, không bị "code" giành', shape.columns.model, 5);
check('ba cột "HÌNH ẢNH" phân biệt được nhờ ghép dòng dưới',
  [shape.columns.image, shape.columns.image2, shape.columns.note], [7, 8, 9]);
check('dòng tiêu đề vị trí và dữ liệu bắt đầu đúng chỗ (dòng 10, dòng 12)',
  [shape.positionRow, shape.dataFrom], [9, 11]);
check('đọc ra ba cột vị trí', shape.positions.map((p) => p.name), ['SẢNH', 'HÀNH LANG', 'WC']);

/* ------------------------------------------------ 2. ma trận X → một dòng vị trí */
check('chỉ vị trí đầu mới gắn tên khu, y như macro',
  positionsOf(tracking().rows[12], shape), 'TẦNG 1_SẢNH, WC');
check('không có X nào thì không ghi gì', positionsOf(tracking().rows[15], shape), '');

/* --------------------------------------------------------- 3. bản kế hoạch */
const plan = buildSpecPlan({ sheet: tracking(), template: tpl, project: { id: '8205', name: 'Nam Long', revision: 'REV00' } });
check('chia đúng hai nhóm, ba vật liệu', [plan.groups.map((g) => g.name), plan.items],
  [['ĐÁ (ST)', 'GƯƠNG (MI)'], 3]);
check('khối thứ hai lùi xuống đúng một chiều cao khối',
  plan.groups[0].items.map((i) => i.blockStart), [tpl.blockStart, tpl.blockStart + tpl.blockHeight]);
check('vật liệu đầu nhóm sau lại mở ở dòng đầu khối',
  plan.groups[1].items[0].blockStart, tpl.blockStart);

const o1 = plan.groups[0].items[0];
const writeOf = (key) => {
  const w = o1.writes.find((x) => x.to === key);
  return w ? [w.row, w.col, w.value] : null;
};
check('tên nhóm ghi vào cột A dòng mở khối',
  o1.writes.filter((w) => w.from === 'tên nhóm').map((w) => [w.row, w.col, w.value]),
  [[4, 0, 'ĐÁ (ST)']]);
check('Mã số   ← cột B của TRACKING, vào F+1', writeOf('code'), [5, 5, 'ST-01']);
check('Chủng loại ← cột C, vào B+1', writeOf('kind'), [5, 1, 'Đá granite']);
check('Số hiệu ← cột F, vào B+2', writeOf('model'), [6, 1, 'G-682']);
check('Kích thước ← cột E "Thông tin kỹ thuật", vào B+3 (đúng như macro)',
  writeOf('size'), [7, 1, '600x600x20mm']);
/* Cùng cột E, file `8205_CCTM1.xlsm` thật lại ghi tiêu đề là "Kích thước". */
check('cột E đổi tên thành "Kích thước" vẫn về đúng dòng KÍCH THƯỚC',
  buildSpecPlan({ sheet: tracking({ tenE: 'Kích thước' }), template: tpl })
    .groups[0].items[0].writes.filter((w) => w.to === 'size').map((w) => [w.row, w.col, w.value]),
  [[7, 1, '600x600x20mm']]);
check('Hoàn thiện ← cột D, vào B+4', writeOf('finish'), [8, 1, 'Mài bóng']);
check('Nhà cung cấp ← cột G, vào B+5', writeOf('supplier'), [9, 1, 'HOÀNG DIỆU']);
check('Vị trí ghép từ ma trận X, vào B+10', writeOf('position'), [14, 1, 'TẦNG 1_SẢNH, WC']);
check('ô trống thì không sinh lệnh ghi',
  plan.groups[1].items[0].writes.some((w) => w.to === 'position'), false);
check('đầu trang điền từ thông tin dự án',
  plan.head.map((h) => `${h.key}@${h.row + 1}.${h.col}`).sort(), ['id@3.1', 'project@2.1', 'revision@3.5']);

/* ---------------------------------- 4. ảnh phụ: có cột thì có chỗ đổ, không thì thôi */
check('ba chỗ ảnh neo đúng dòng/cột macro gõ cứng (B8, B17, B18 khi khối mở ở 5)',
  o1.images.map((i) => `${i.slot}:${i.sourceCol}→${i.row}.${i.col}`),
  ['main:7→7.1', 'sub:8→16.1', 'note:9→17.1']);
check('chỗ neo nào suy từ nhãn, chỗ nào còn phải đoán',
  o1.images.map((i) => `${i.slot}=${i.doc}`), ['main=mặc định', 'sub=nhãn', 'note=nhãn']);

const khongAnhPhu = buildSpecPlan({ sheet: tracking({ anhPhu: false }), template: tpl });
check('bỏ cột "Images 2" thì mất đúng chỗ ảnh phụ, không gãy gì khác',
  khongAnhPhu.groups[0].items[0].images.map((i) => i.slot), ['main', 'note']);
check('bỏ cột ảnh phụ không làm lệch một lệnh ghi nào',
  khongAnhPhu.groups[0].items[0].writes.map((w) => [w.row, w.col]),
  o1.writes.map((w) => [w.row, w.col]));
check('ô nguồn không có hình nổi thì không mở chỗ đổ ảnh',
  buildSpecPlan({ sheet: tracking({ anh: [[12, 7]] }), template: tpl })
    .groups[0].items[0].images.map((i) => i.slot), ['main']);

/* -------------------------------- 4b. cột Note: có hình thì chữ nhường chỗ */
const oMi = plan.groups[1].items[0];
check('không có hình ở cột Note thì chữ được đổ vào ô GHI CHÚ',
  oMi.writes.filter((w) => w.to === 'note').map((w) => [w.row, w.col, w.value]),
  [[tpl.blockStart + 13, 1, 'dùng keo chuyên dụng']]);
/* Dòng ST-01 có **cả** hình lẫn chữ ở cột Note — hình phải thắng. */
check('cột Note có cả hình lẫn chữ thì hình thắng, ô GHI CHÚ bị xoá',
  [o1.writes.some((w) => w.to === 'note'), o1.clears], [false, [{ row: 17, col: 1 }]]);

/* ------------------------------------------------- 5. vật liệu mồ côi, tên sheet, REV */
const moCoi = tracking();
moCoi.rows.splice(shape.dataFrom, 0, ['', 'XX-99', 'lạc trước mọi nhóm']);
check('vật liệu đứng trước nhóm đầu thì ghi vào sổ bỏ qua, không làm sập',
  buildSpecPlan({ sheet: moCoi, template: tpl }).skipped.map((s) => s.code), ['XX-99']);
check('tên sheet không trùng sheet có sẵn của mẫu', sheetName('Bia', new Set(tpl.sheetsKept)), 'Bia 2');
check('tên sheet cắt 31 ký tự và bỏ ký tự Excel cấm',
  sheetName('NHÔM/KÍNH: hệ mặt dựng nhà cao tầng', new Set()), 'NHÔM KÍNH  hệ mặt dựng nhà cao');
check('hai dấu cách liền trong tên nhóm phải sống sót',
  sheetName('SƠN NƯỚC  (EP)', new Set()), 'SƠN NƯỚC  (EP)');
check('REV cắt từ ô bất kỳ, không thấy thì REV00',
  [revisionOf('Ngày phát hành REV02'), revisionOf('chẳng có gì')], ['REV02', 'REV00']);

/* ----------------------------------------- 6. master thật của anh Vinh, nếu còn trên máy */
const THAT = 'C:/Users/Admin/OneDrive/Desktop/SPEC/MASTER TRACKING - VLHT/Master UPdate.xlsm';
if (existsSync(THAT)) {
  const x = await import('../src/xlsx.js');
  const book = await x.readWorkbook(arrayBufferOf(readFileSync(THAT)), 'master.xlsm', { lazyImages: true });
  const that = readTrackingShape(book.sheets.find((s) => s.name === 'TRACKING'));
  check('master thật: tiêu đề dòng 8, vị trí dòng 10, dữ liệu dòng 12',
    [that.headerRow, that.positionRow, that.dataFrom], [7, 9, 11]);
  check('master thật: đủ bảy cột dữ liệu + ba cột ảnh + khu vực',
    ['code', 'kind', 'finish', 'technical', 'model', 'supplier', 'image', 'image2', 'note', 'area']
      .map((k) => that.columns[k]), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  check('master thật: 12 cột vị trí, ĐỢT 1/2/3 và NOTE không phải phòng (macro quét cả 4 cột ấy là sai)', that.positions.length, 12);
} else {
  console.log('(bỏ qua phần master thật: không còn ở Desktop)');
}

console.log(`${pass}/${pass + fail} dat`);
if (fail) process.exit(1);
