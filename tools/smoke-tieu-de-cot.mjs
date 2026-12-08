/*
 * Nhận **tiêu đề cột** của motip chuẩn, và cảnh báo nào cũng có việc để làm
 * (1.3.29, user 16/10: "rõ ràng đều đã có liên kết vì sao lại thiếu?" và
 * "cảnh báo phải có nút fix… để không có chức năng gì vậy").
 *
 * Tracking 8443 đặt tên cột theo tiếng Việt đầy đủ: "THÔNG TIN THEO HỢP ĐỒNG",
 * "THÔNG TIN ĐỆ TRÌNH", "MÔ TẢ CHUNG", "NCC". Bộ từ khoá cũ chỉ biết
 * "details/detail/chi tiet", nên **cột K — cả khối đệ trình — không ai nhận**:
 * `proposal.details` bỏ trống và mọi dòng bên đệ trình của form ra N/A, chỉ
 * Nhà sản xuất và Nhà cung cấp có chữ (hai dòng ấy đọc cột L). Đo trên chính
 * file của anh Vinh.
 *
 *   node tools/smoke-tieu-de-cot.mjs
 */
import { ZONES, zoneFields, guessZoneMapping, normalize } from '../src/tracking.js';
import { suggestSource } from '../src/canvas/graph.js';

let pass = 0;
let fail = 0;
const check = (name, got, want) => {
  const a = JSON.stringify(got);
  const b = JSON.stringify(want);
  if (a === b) { pass += 1; return; }
  fail += 1;
  console.log(`SAI  ${name}\n     got=${a}\n     want=${b}`);
};

const L = (i) => { let n = i; let o = ''; while (n >= 0) { o = String.fromCharCode(65 + (n % 26)) + o; n = Math.floor(n / 26) - 1; } return o; };

/* Tiêu đề **nguyên văn** dòng 8 của 261008_8443_MSBROX_DANHMUCVATLIEU_R0.xlsx. */
const HEADERS = [
  'STT', 'MÃ VẬT LIỆU', 'MÔ TẢ CHUNG', 'VỊ TRÍ',
  'THÔNG TIN THEO HỢP ĐỒNG', 'NCC', 'HÌNH ẢNH PHỐI CẢNH',
  'Details', 'Manufacturer', 'Image',
  'THÔNG TIN ĐỆ TRÌNH', 'NCC ĐỆ TRÌNH', 'HÌNH ẢNH THỰC TẾ',
  'Leadtime (to be update..)', 'CO&CQ (To be updated)',
  'LẦN 1 (07/10/2026)', 'LẦN 2 (…/…/2026)', 'LẦN 3 (…/…/2026)',
  'PHÊ DUYỆT TỪ GĐ KHỐI VH_MSB', 'PHÊ DUYỆT TỪ PTML', 'GHI CHÚ', 'TỈ LỆ',
];
const columns = HEADERS.map((label, index) => ({ index, label, blank: false }));
/* Ranh giới anh Vinh đã chốt trong bảng phạm vi nhóm. */
const zones = { commonEnd: 3, agreementStart: 7, proposalStart: 10, reviewStart: 15 };

const mapping = guessZoneMapping(columns, zones);
const doc = (zone) => Object.entries(mapping[zone] || {}).map(([k, v]) => `${k}=${L(v)}`).sort().join(' ');

check('Chung: "MÔ TẢ CHUNG" là tên vật liệu', doc('common'), 'code=B item=C location=D no=A');
check('Đề bài: "THÔNG TIN THEO HỢP ĐỒNG" là khối chữ, "NCC" là nhà sản xuất',
  doc('contract'), 'details=E imageRef=G manufacturer=F');
check('Hợp đồng: khối tiếng Anh ở giữa', doc('agreement'), 'details=H imageRef=J manufacturer=I');
check('Đệ trình: "THÔNG TIN ĐỆ TRÌNH" là khối chữ — chỗ cũ bỏ trống',
  doc('proposal'), 'details=K image=M manufacturer=L');

/*
 * Chỗ dễ bắt nhầm: "NCC ĐỆ TRÌNH" (cột L) cũng có chữ "đệ trình". Nếu dùng từ
 * khoá "de trinh" trần thì nó giành mất vai khối chữ của cột K.
 */
check('"NCC ĐỆ TRÌNH" không bị nhận nhầm thành cột khối chữ', mapping.proposal.details, 10);

/* Không có cột nào bị hai vai cùng giành. */
const dung = Object.values(mapping).flatMap((f) => Object.values(f || {})).map(Number);
check('không cột nào mang hai vai', dung.length, new Set(dung).size);

/* ------------------------------------------- bảng từ khoá là **một** bảng dùng chung */
const motip = [
  ['contract', 'details', 'THÔNG TIN THEO HỢP ĐỒNG'],
  ['proposal', 'details', 'THÔNG TIN ĐỆ TRÌNH'],
  ['common', 'item', 'MÔ TẢ CHUNG'],
  ['contract', 'manufacturer', 'NCC'],
];
motip.forEach(([zone, field, label]) => {
  const def = (zoneFields[zone] || []).find((f) => f.key === field);
  check(`từ khoá nhận được "${label}"`,
    !!def && def.match.some((needle) => normalize(label).includes(normalize(needle))), true);
});

/* ------------------------------ cảnh báo "đích chưa có mapping" phải gợi được cột */
const nguonVai = [{
  id: 'tbl::tracking', data: { kind: 'source', fields: [{ key: 'proposal.details', label: 'Chi tiết đệ trình' }] },
}];
check('bàn dạng vai: gợi đúng trường nguồn',
  suggestSource(nguonVai, { key: 'E15', formRow: 'technical', side: 'proposal' })?.handle, 'proposal.details');

const nguonCot = [{
  id: 'tbl::tracking:file::Material Spec (2)',
  data: { kind: 'source', fields: HEADERS.map((label, i) => ({ key: L(i), label })) },
}];
const goi = suggestSource(nguonCot, { key: 'E15', formRow: 'technical', side: 'proposal' });
check('bàn nối thẳng từ cột: gợi đúng cột K theo tiêu đề', [goi?.handle, goi?.label], ['K', 'THÔNG TIN ĐỆ TRÌNH']);
check('bên đề bài thì gợi cột E, không gợi K',
  suggestSource(nguonCot, { key: 'D15', formRow: 'technical', side: 'contract' })?.handle, 'E');

/* Không khớp được thì **im**, không nối bừa. */
check('nguồn lạ hoắc thì không gợi gì',
  suggestSource([{ id: 'x', data: { kind: 'source', fields: [{ key: 'A', label: 'Cột trống' }] } }],
    { key: 'E15', formRow: 'technical', side: 'proposal' }), null);
check('dòng form không có nguồn bên ấy thì không gợi gì',
  suggestSource(nguonCot, { key: 'F16', formRow: 'warranty', side: 'proposal' }), null);

/* Mọi vùng của ZONES đều có mặt trong mapping đoán ra. */
check('mọi vùng đều có ngăn', ZONES.every((z) => mapping[z.key] !== undefined), true);

console.log(`${pass}/${pass + fail} dat`);
if (fail) process.exit(1);
