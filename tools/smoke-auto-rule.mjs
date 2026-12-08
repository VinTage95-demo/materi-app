/*
 * Quy tắc “Tự nhận theo dòng form” (1.3.20, user 5/10).
 *
 * Mục đích: kéo một cột khối chữ vào dòng form nào thì ra đúng phần của dòng ấy,
 * **không phải gõ danh sách nhãn** cho từng dây như đơn mapping 001-8091 đang
 * làm ("type, model, code, loai", "nha san xuat, manufactor, nsx"…).
 *
 * Bài này khoá: mỗi dòng form lấy đúng phần của nó, ô một giá trị chỉ được nhận
 * nguyên ô ở những dòng vốn đọc cả ô, và dòng nào không có thì để trống chứ
 * không bịa.
 *
 * Chạy: node tools/smoke-auto-rule.mjs
 */
import { pathToFileURL } from 'node:url';
import { installDom } from './node-env.mjs';

installDom();
const src = (p) => import(pathToFileURL(`${process.cwd()}/src/${p}`).href);
const { autoFieldValue, TRANSFORMS } = await src('canvas/graph.js');

let pass = 0;
let fail = 0;
const ok = (cond, label, detail = '') => {
  if (cond) { pass += 1; console.log(`OK   ${label}`); } else { fail += 1; console.log(`SAI  ${label}${detail ? ` — ${detail}` : ''}`); }
};
const check = (text, spec, want, label) => {
  const got = autoFieldValue(text, spec);
  ok(got === want, label, `nhan "${got}", muon "${want}"`);
};

/* Khối chữ kiểu 8091 cột F: nhãn **không** có dấu hai chấm. */
const noColon = [
  'DESIGN Georges', 'Color 102 Cream', 'Brand Dp Céline', 'End Use Sheer Curtain',
  'Total Composition 100% Polyester', 'Weight in g/m2 94', 'Repeats in cm Plain',
  'Useable Width in cm 295', 'FR Treatment NFPA 701',
].join('\n');

/* Khối chữ kiểu 8091 cột I: có dấu hai chấm. */
const colon = [
  'DESIGN: Twining _ COLOR: 55', 'Width: 280 cm', 'COMPOSITION: 100% Polyester',
  'FR Treatment: NFPA 701', 'SR Treatment: N/A',
].join('\n');

/* Khối chữ kiểu 8412: nhãn tiếng Việt. */
const vi = [
  'Thương hiệu: An Cường', 'Loại: Laminate', 'Kích thước: 1220x2440x0.7mm',
  'Xuất xứ: Việt Nam', 'Nhà cung cấp: Công ty TNHH An Cường',
].join('\n');

ok(!!TRANSFORMS.auto, 'quy tac co trong danh muc', Object.keys(TRANSFORMS).join(','));
ok(!TRANSFORMS.auto.arg?.required, 'khong bat buoc tham so');

/* --- 1. Mỗi dòng lấy đúng phần của nó, không phải gõ nhãn --- */
check(noColon, 'brand|contract', 'Dp Céline', 'thuong hieu tu khoi khong dau hai cham');
check(noColon, 'size|contract', 'Useable Width in cm 295', 'kich thuoc tu khoi khong dau hai cham');
check(colon, 'size|proposal', '280 cm', 'kich thuoc tu khoi co dau hai cham');
check(vi, 'brand|contract', 'An Cường', 'thuong hieu tieng Viet');
check(vi, 'model|contract', 'Laminate', 'loai tieng Viet');
check(vi, 'size|contract', '1220x2440x0.7mm', 'kich thuoc tieng Viet');
check(vi, 'origin|contract', 'Việt Nam', 'xuat xu tieng Viet');
check(vi, 'supplier|contract', 'Công ty TNHH An Cường', 'nha cung cap tieng Viet');

/* --- 2. Không có thì để trống, không bịa --- */
check(noColon, 'model|contract', '', 'khoi khong noi Loai thi de trong');
check(noColon, 'origin|contract', '', 'khoi khong noi Xuat xu thi de trong');
check('DP CELINE', 'origin|contract', '', 'ten cong ty khong phai xuat xu');
check('DP CELINE', 'brand|contract', '', 'o mot gia tri khong tu nhan thanh thuong hieu');

/* --- 3. Ô một giá trị: dòng nào vốn đọc cả ô thì nhận nguyên --- */
check('DP CELINE', 'manufacturer|contract', 'DP CELINE', 'nha san xuat nhan nguyen o mot gia tri');
check('DP CELINE', 'supplier|proposal', 'DP CELINE', 'nha cung cap nhan nguyen o mot gia tri');
check(noColon, 'technical|contract', noColon, 'thong so ky thuat giu ca khoi');

/* --- 4. Dòng form lạ / trống --- */
check('bất kỳ', 'khong-co-dong-nay|contract', 'bất kỳ', 'dong form la thi giu nguyen gia tri');
check('', 'brand|contract', '', 'o trong thi tra ve trong');

/* --- 5. Gọi qua TRANSFORMS như bàn mapping gọi --- */
ok(TRANSFORMS.auto.run(vi, 'brand|contract') === 'An Cường', 'chay qua TRANSFORMS.run');
ok(TRANSFORMS.auto.run(vi, 'brand') === 'An Cường', 'thieu ve van chay (mac dinh de trinh/de bai deu co nhan)');

console.log(`\n${pass}/${pass + fail} dat`);
process.exit(fail ? 1 : 0);
