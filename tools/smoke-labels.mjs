// Nhãn "Lấy theo nhãn" (1.3.6): từ đồng nghĩa Anh–Việt mở rộng, nhưng đúng tính chất từng dòng MAT.
// Vốn từ lấy từ Tracking 8412 REV13 (75 nhãn thật). Chạy: node tools/smoke-labels.mjs
import { pathToFileURL } from 'node:url';

const { namedValue } = await import(pathToFileURL(`${process.cwd()}/src/matForm.js`).href);

let pass = 0;
let fail = 0;
const ok = (cond, label, detail = '') => {
  if (cond) { pass += 1; console.log(`OK   ${label}`); } else { fail += 1; console.log(`FAIL ${label}${detail ? ` — ${detail}` : ''}`); }
};
const check = (text, keys, want, label) => {
  const got = namedValue(text, keys);
  ok(got === want, label, `nhan duoc ${JSON.stringify(got)}, muon ${JSON.stringify(want)}`);
};

/* Khối nhãn đúng như Tracking 8412 REV13 ghi. */
const BLOCK = [
  'Nhà cung cấp : CÔNG TY CỔ PHẦN VIGLACERA GLASSKOTE',
  'NƠI xuất xứ: VIỆT NAM',
  'Nhà sản xuất : CÔNG TY TNHH KÍNH NỔI HẠ LONG',
  'Hãng – nhãn hiệu: CFG',
  'Loại/Model: LAMINATE',
  'Kích thước, chủng loại: 600 × 1.200 mm',
  'Thành phần cấu tạo: Kính dán cường lực film trắng',
  '- Mã sản phẩm / Product Code: YL-V36N004',
  'Width / Khổ giấy: 132/137 cm',
  'Đặc tính: Chống bám vân tay',
  'Composition / Chất liệu: Vinyl',
].join('\n');

/* --- mỗi dòng MAT lấy đúng nhãn của mình --- */
check(BLOCK, ['nha cung cap', 'ncc'], 'CÔNG TY CỔ PHẦN VIGLACERA GLASSKOTE', 'Nha cung cap');
check(BLOCK, ['nha san xuat', 'manufactor', 'nsx'], 'CÔNG TY TNHH KÍNH NỔI HẠ LONG', 'Nha san xuat (ke ca viet tat/sai chinh ta)');
check(BLOCK, ['origin', 'xuat xu'], 'VIỆT NAM', 'Xuat xu (nhan "NƠI xuất xứ")');
check(BLOCK, ['brand', 'thuong hieu'], 'CFG', 'Thuong hieu (nhan "Hãng – nhãn hiệu")');
check(BLOCK, ['type', 'model', 'loai'], 'LAMINATE', 'Loai (nhan song ngu "Loại/Model")');
check(BLOCK, ['kich thuoc', 'size'], '600 × 1.200 mm', 'Kich thuoc (nhan co dau phay)');
check(BLOCK, ['code', 'ma san pham'], 'YL-V36N004', 'Ma san pham (nhan co gach dau dong + song ngu)');
check(BLOCK, ['thanh phan cau tao', 'composition'], 'Kính dán cường lực film trắng', 'Thanh phan cau tao');
check(BLOCK, ['dac tinh', 'thong so ky thuat'], 'Chống bám vân tay', 'Dac tinh');

/* --- từ đồng nghĩa Anh ↔ Việt hai chiều --- */
check('Supplier: An Cường', ['nha cung cap'], 'An Cường', 'tim tieng Viet, nhan tieng Anh');
check('Nhà cung cấp: An Cường', ['supplier'], 'An Cường', 'tim tieng Anh, nhan tieng Viet');
check('Thickness: 5–12mm', ['kich thuoc'], '5–12mm', 'Thickness thuoc nhom Kich thuoc');
check('Khổ rộng: 137 cm', ['size'], '137 cm', 'Kho rong thuoc nhom Kich thuoc');
check('Vendor: TTT', ['nha cung cap'], 'TTT', 'Vendor = nha cung cap');
check('Factory: Yên Lâm', ['nha san xuat'], 'Yên Lâm', 'Factory = nha san xuat');

/* --- không bắt nhầm (bẫy thật gặp trên 8412) --- */
check('Công ty: TTT Corporation', ['origin', 'xuat xu'], '', 'nhan "Công ty" khong phai xuat xu');
check('Color: Clear', ['origin', 'xuat xu'], '', 'nhan "Color" khong phai xuat xu');
check('Code: SKY69', ['origin', 'xuat xu'], '', 'nhan "Code" khong phai xuat xu');
check('- Độ ẩm / Moisture Content: 6-14%', ['composition', 'thanh phan cau tao'], '', 'Moisture Content khong phai thanh phan');
check('Độ bền mài mòn: >50.000 vòng Martindale', ['type', 'model', 'code', 'loai'], '', 'Do ben mai mon khong phai Loai');
check('Material: 96% PVC, 1.5% Polyester', ['type', 'model', 'loai'], '', 'Material khong phai Loai');
check('Material: 96% PVC, 1.5% Polyester', ['composition', 'thanh phan cau tao'], '96% PVC, 1.5% Polyester', 'Material = thanh phan');
check('Finish: Hairline', ['thong so ky thuat', 'dac tinh'], '', 'Finish khong thay ca khoi Thong so ky thuat');
check('Tiêu chuẩn: Greenlabbel Singapore', ['thong so ky thuat', 'dac tinh'], '', 'Tieu chuan khong thay ca khoi Thong so ky thuat');
check('Mã sản phẩm: STL07', ['brand', 'thuong hieu'], '', 'Ma san pham khong phai thuong hieu');

/* --- nhãn dài hơn nhưng cùng nghĩa --- */
check('Kích thước phủ bì (mm): L.1000 × W.17', ['kich thuoc'], 'L.1000 × W.17', 'nhan dai bat dau bang tu khoa');
check('Bề mặt hoàn thiện: Đánh bóng', ['hoan thien'], 'Đánh bóng', 'tu khoa nam giua nhan');

/* --- nhãn không có dấu hai chấm (Tracking 8091 cột F) --- */
const noColon = ['DESIGN Georges', 'Color 102 Cream', 'Brand Dp Céline', 'End Use Sheer Curtain',
  'Total Composition 100% Polyester', 'Weight in g/m2 94', 'Repeats in cm Plain',
  'Useable Width in cm 295', 'FR Treatment NFPA 701'].join(String.fromCharCode(10));
check(noColon, ['brand', 'thuong hieu', 'name', 'ten'], 'Dp Céline', 'nhan khong co dau hai cham: Brand -> gia tri');
check(noColon, ['type', 'model', 'code'], '', 'khong co nhan Type/Model thi khong doan bua');
check(noColon, ['origin', 'noi xuat xu', 'xuat xu', 'made in'], '', 'khong co nhan Xuat xu thi de trong');
check(noColon, ['supplier', 'nha cung cap', 'ncc'], '', 'khong co nhan Supplier thi de trong');
check('Total Composition 100% Polyester', ['composition', 'thanh phan cau tao'], '100% Polyester', 'nhan nhieu chu van nhan ra dung gia tri');
check('Weight in g/m2 94', ['composition', 'thanh phan cau tao'], '', 'dong khac khong bi nhan nham lam thanh phan');
check('Brand', ['brand'], '', 'chi co nhan, khong co gia tri');
check(['DESIGN: Twining _ COLOR: 55', 'Width: 280 cm'].join(String.fromCharCode(10)), ['kich thuoc', 'width'], '280 cm', 'co dau hai cham thi van uu tien luat cu');

console.log(`\n${pass}/${pass + fail} dat`);
process.exit(fail ? 1 : 0);
