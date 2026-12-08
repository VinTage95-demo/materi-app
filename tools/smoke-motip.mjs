/*
 * **Motip chuẩn** của khối mô tả trong Tracking (1.3.28, user 16/10:
 * "các kết quả trả về rất dàn trãi, nhất là phần thông số kỹ thuật").
 *
 * Anh Vinh đặt sẵn khuôn này trong chính file Tracking (ghi chú ô E8 của
 * 261008_8443_MSBROX_DANHMUCVATLIEU_R0.xlsx) và 22/22 vật liệu viết theo nó:
 * dòng đầu là tên sản phẩm không nhãn, rồi năm nhãn một dòng, rồi "Thông số
 * kỹ thuật:" mở một khối nhiều dòng.
 *
 * Hai chỗ luật cũ đọc sai, và đó đúng là hai chỗ báo lỗi:
 *   1. "Thông số kỹ thuật:" không có giá trị trên cùng dòng → trả rỗng; còn
 *      dòng form ấy không mang quy tắc nên **đổ nguyên cả khối** vào một ô.
 *   2. Tên sản phẩm ở dòng đầu không nhãn → không có "Brand:" nào để tìm.
 *
 * Khối trong bài là **nguyên văn** từ Tracking 8443, không rút gọn.
 *
 *   node tools/smoke-motip.mjs
 */
import { namedValue, headline, sizeLine } from '../src/matForm.js';
import { autoFieldValue } from '../src/canvas/graph.js';
import { formRows, readsOf } from '../src/matForm.js';

let pass = 0;
let fail = 0;
const check = (name, got, want) => {
  const a = JSON.stringify(got);
  const b = JSON.stringify(want);
  if (a === b) { pass += 1; return; }
  fail += 1;
  console.log(`SAI  ${name}\n     got=${a}\n     want=${b}`);
};

/* ------------------------------------------------- khối thật của R.ST4 (đá) */
const DA = [
  'NEW CALACATTA MARBLE',
  'Nơi xuất xứ: Italy (CO Trung Quốc)',
  'Nhà sản xuất: Xiamen Jiaxing IMP. AND EXP. CO., LTD',
  'Nhà cung cấp: Winstone Co., Ltd',
  'Loại/Model: New Calacatta Marble – Đá marble tự nhiên',
  'Kích thước, chủng loại: Dài 2000–2900 mm × Rộng 1500–1900 mm × Dày 18 mm (±1 mm)',
  'Thông số kỹ thuật:',
  'Bề mặt hoàn thiện: Đánh bóng (Polished).',
  'Trọng lượng riêng: 2,85–3 g/cm³.',
  'Độ hút nước: 0,11%.',
  'Cường độ uốn: 7,6 MPa.',
  'Độ mài mòn bề mặt: 13,33 Ha.',
].join('\n');

/* ---------------------------------------- khối thật của R.BR1 (màng PVC trần) */
const PVC = [
  'Translucent PVC-FILM',
  'Nơi xuất xứ: Trung Quốc ',
  'Nhà sản xuất: Shanghai Foxygen',
  'Nhà cung cấp:  Zegal',
  'Loại/Model: Zegal Translucent PVC-FILM',
  'Kích thước, chủng loại: Màng PVC trần căng xuyên sáng; khổ rộng 5,0 m; độ dày 0,18 mm ±10%; ',
  'Thông số kỹ thuật:',
  'Thành phần: màng PVC (PVC film)',
  'Màu sắc: trắng (white )',
  'Bề mặt hoàn thiện: xuyên sáng (translucent); độ truyền sáng 45%',
  'Đặc tính: chịu ẩm; tháo lắp và lắp lại được 100%',
  'Độ bền: độ bền kéo tối đa đến 17 MPa',
].join('\n');

/* -------------------------- khối thật của R.LA1: "Thông số kỹ thuật: " có khoảng trắng */
const LAMINATE = [
  '8816SD',
  'Nơi xuất xứ: Thái Lan',
  'Nhà sản xuất: Formica Group',
  'Nhà cung cấp: An Cường/ Hiếu Hương/ Yên Lâm',
  'Loại/Model: Laminate 8816UN',
  'Kích thước, chủng loại: 1220x2440x0.7 mm',
  'Thông số kỹ thuật: ',
  '- Tiêu chuẩn: kháng khuẩn, Kháng nấm bề mặt.',
].join('\n');

/* ---------------------------------------------------- 1. từng trường của motip */
const doc = (block, side = 'proposal') => (key) => autoFieldValue(block, `${key}|${side}`);

const da = doc(DA);
check('đá · tên sản phẩm', da('brand'), 'NEW CALACATTA MARBLE');
check('đá · nơi xuất xứ', da('origin'), 'Italy (CO Trung Quốc)');
check('đá · nhà sản xuất', da('manufacturer'), 'Xiamen Jiaxing IMP. AND EXP. CO., LTD');
check('đá · nhà cung cấp', da('supplier'), 'Winstone Co., Ltd');
check('đá · loại/model', da('model'), 'New Calacatta Marble – Đá marble tự nhiên');
check('đá · kích thước', da('size'), 'Dài 2000–2900 mm × Rộng 1500–1900 mm × Dày 18 mm (±1 mm)');
check('đá · thông số kĩ thuật là **mục của nó**, không phải cả khối', da('technical'), [
  'Bề mặt hoàn thiện: Đánh bóng (Polished).',
  'Trọng lượng riêng: 2,85–3 g/cm³.',
  'Độ hút nước: 0,11%.',
  'Cường độ uốn: 7,6 MPa.',
  'Độ mài mòn bề mặt: 13,33 Ha.',
].join('\n'));

/* Chỗ sai cũ, nói thẳng: ô Thông số kĩ thuật không được chứa xuất xứ hay nhà cung cấp. */
check('đá · thông số kĩ thuật KHÔNG lẫn mấy trường trên',
  ['Nơi xuất xứ', 'Nhà sản xuất', 'Nhà cung cấp', 'Loại/Model'].filter((nhan) => da('technical').includes(nhan)), []);

const pvc = doc(PVC);
check('PVC · tên sản phẩm', pvc('brand'), 'Translucent PVC-FILM');
check('PVC · nhà cung cấp cắt sạch khoảng trắng thừa', pvc('supplier'), 'Zegal');
check('PVC · kích thước lấy đúng dòng của nó',
  pvc('size'), 'Màng PVC trần căng xuyên sáng; khổ rộng 5,0 m; độ dày 0,18 mm ±10%;');
check('PVC · thông số kĩ thuật giữ đủ 5 dòng con', pvc('technical').split('\n').length, 5);

const lam = doc(LAMINATE);
check('laminate · nhãn mở khối có khoảng trắng sau dấu hai chấm vẫn đọc được',
  lam('technical'), '- Tiêu chuẩn: kháng khuẩn, Kháng nấm bề mặt.');
check('laminate · tên sản phẩm là mã in trên tấm', lam('brand'), '8816SD');
check('laminate · kích thước', lam('size'), '1220x2440x0.7 mm');

/* ------------------------------------- 2. khối KHÔNG theo motip vẫn phải chạy */
const KHONG_NHAN = ['DESIGN Georges', 'Color 102 Cream', 'Brand Dp Céline',
  'Total Composition 100% Polyester', 'Useable Width in cm 295'].join('\n');
check('bảng nhãn không dấu hai chấm: không nhận bừa dòng đầu làm tên sản phẩm',
  headline(KHONG_NHAN), '');
check('bảng nhãn không dấu hai chấm: thương hiệu vẫn đúng',
  autoFieldValue(KHONG_NHAN, 'brand|proposal'), 'Dp Céline');
check('bảng nhãn không dấu hai chấm: kích thước giữ nguyên cả dòng',
  sizeLine(KHONG_NHAN), 'Useable Width in cm 295');

const MOT_GIA_TRI = 'Xiamen Jiaxing IMP. AND EXP. CO., LTD';
check('ô một giá trị (dây lấy từ đúng cột Nhà sản xuất) vẫn nhận nguyên ô',
  autoFieldValue(MOT_GIA_TRI, 'manufacturer|proposal'), MOT_GIA_TRI);

const KHOI_KHONG_CO_MUC_KY_THUAT = ['Gạch porcelain', 'Nhà cung cấp: Viglacera'].join('\n');
check('khối không có mục Thông số kỹ thuật thì vẫn lấy cả khối, không để trống',
  autoFieldValue(KHOI_KHONG_CO_MUC_KY_THUAT, 'technical|proposal'), KHOI_KHONG_CO_MUC_KY_THUAT);

/* --------------------------- 3. nhãn mở khối dừng đúng ở nhãn cùng cấp kế tiếp */
const DAO_THU_TU = [
  'Thông số kỹ thuật:',
  'Màu sắc: trắng',
  'Độ bền: cao',
  'Nhà cung cấp: Zegal',
  'Loại/Model: ABC',
].join('\n');
check('mục kỹ thuật dừng ở nhãn cùng cấp kế tiếp, không nuốt phần sau',
  namedValue(DAO_THU_TU, ['thong so ky thuat']), 'Màu sắc: trắng\nĐộ bền: cao');

/* ------------------- 4. số thứ tự nguồn không đổi — đơn đã lưu phải còn trỏ đúng */
/*
 * Khoá một chỉnh trong đơn mapping là "nguồn>dòng.bên#sốThứTựNguồn". Chèn một
 * `read` vào giữa là mọi đơn đã lưu trỏ lệch, và người dùng thấy "sửa xong lại
 * về như cũ". Bài này ghim đúng bộ số của các dòng hay bị sửa.
 */
const soThuTu = (key) => readsOf(formRows.find((r) => r.key === key)).map((r, i) => `${i}:${r.from}${r.rule ? `/${r.rule}` : ''}`);
check('Thương hiệu · thứ tự nguồn', soThuTu('brand'), [
  '0:contract.details/named', '1:contract.details/named',
  '2:proposal.details/named', '3:proposal.details/named',
  '4:contract.details/headline', '5:proposal.details/headline',
]);
check('Nhà sản xuất · thứ tự nguồn', soThuTu('manufacturer'), [
  '0:contract.manufacturer', '1:proposal.manufacturer',
  '2:contract.details/named', '3:proposal.details/named',
]);
check('Thông số kĩ thuật · thứ tự nguồn', soThuTu('technical'), [
  '0:contract.details', '1:proposal.details',
  '2:contract.details/named', '3:proposal.details/named',
]);
check('Kích thước · thứ tự nguồn', soThuTu('size'), ['0:contract.details/sizes', '1:proposal.details/sizes']);

console.log(`${pass}/${pass + fail} dat`);
if (fail) process.exit(1);
