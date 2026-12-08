/*
 * Gợi ý từ Spec gốc (1.4.0): đúng loại gợi ý, đúng mức, và **không ghi gì**.
 * Dữ liệu mẫu tự dựng, không dùng dữ liệu dự án.
 */
import { specAdvice, measuresOf, standardsOf } from '../src/specAdvice.js';
import { formRows } from '../src/matForm.js';

let dat = 0; let tong = 0;
const kiem = (ten, got, want) => {
  tong += 1;
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) dat += 1;
  console.log(`${ok ? 'OK  ' : 'SAI '} ${ten}${ok ? '' : `  got=${JSON.stringify(got)} want=${JSON.stringify(want)}`}`);
};

kiem('số đo: kích thước 3 chiều', measuresOf('600x1200x20mm'), [[600, 600], [1200, 1200], [20, 20]]);
kiem('số đo: khoảng', measuresOf('Thickness: 5-12mm'), [[5, 12]]);
kiem('số đo: dung sai', measuresOf('Độ dày 18 ± 2 mm'), [[16, 20]]);
kiem('số đo: cm quy về mm', measuresOf('dày 2cm'), [[20, 20]]);
kiem('số đo: năm / số hiệu không phải số đo', measuresOf('ASTM C1028 năm 2020'), []);
kiem('tiêu chuẩn + chống trơn', standardsOf('Theo ASTM C1028, EN 14411; chống trơn R10'), ['ASTM C1028', 'EN 14411', 'R10']);

const rec = (contract, proposal) => ({ key: 'X1', code: 'X-01', contract, proposal, review: {} });
/* Dùng đúng các dòng form thật, nhưng ép chữ hai phía qua hàm thay thế để kiểm bộ so sánh. */
const rows = formRows.filter((r) => ['size', 'origin', 'technical', 'manufacturer'].includes(r.key)).map((r) => ({
  ...r,
  contract: (x) => x.contract[r.key] || '',
  proposal: (x) => x.proposal[r.key] || '',
}));
const SPEC = 'Size / Kích thước: 600x1200x20mm\nOrigin / Xuất xứ: Italy or equivalent\nThông số kỹ thuật: ASTM C1028, chống trơn R10\nManufacturer / Nhà sản xuất: Granito Mẫu A';
const a = specAdvice(rec(
  { size: '600x1200x20mm', origin: 'Italy', technical: 'ASTM C1028 R10', manufacturer: 'Granito Mẫu A' },
  { size: '600x1200x18mm', origin: 'China', technical: 'R9', manufacturer: 'Hãng Khác B' },
), { specText: SPEC, rows });
const tom = a.map((x) => `${x.row}.${x.side}:${x.kind}:${x.level}`);
kiem('đề bài khớp spec → không gợi ý phía đề bài', tom.filter((t) => t.includes('.contract:')), []);
kiem('đệ trình lệch số đo → Cần xem', tom.includes('size.proposal:lechSo:can'), true);
kiem('xuất xứ khác, spec cho tương đương → Nên xem', tom.includes('origin.proposal:lechHang:nen'), true);
kiem('thiếu chỉ tiêu ASTM → Nên xem', tom.includes('technical.proposal:kyThuat:nen'), true);
kiem('nhà sản xuất khác, không "tương đương" → Cần xem', tom.includes('manufacturer.proposal:lechHang:can'), true);
kiem('sắp xếp: Cần xem lên đầu', a[0].level, 'can');

const b = specAdvice(rec({ size: '' }, { size: '600x1200x20mm' }), { specText: SPEC, rows });
kiem('đề bài Tracking trống → Thiếu (Tham khảo)', b.filter((x) => x.row === 'size').map((x) => `${x.side}:${x.kind}:${x.level}`), ['contract:thieu:tk']);
const c = specAdvice(rec({ size: '600x1200x20mm' }, { size: 'Thickness 16-20 mm, 600x1200 x 18 mm' }), { specText: 'Kích thước: 600x1200x(16-20)mm\nĐộ dày 18 ± 2 mm', rows });
kiem('số đo nằm trong dung sai → không gợi ý', c.filter((x) => x.row === 'size' && x.side === 'proposal').length, 0);
kiem('không có spec → không gợi ý', specAdvice(rec({}, {}), { specText: '', rows }), []);

/* Chỉ đọc: bản ghi không bị đổi. */
const r0 = rec({ size: '600x1200x20mm' }, { size: '600x1200x18mm' });
const truoc = JSON.stringify(r0);
specAdvice(r0, { specText: SPEC, rows });
kiem('không sửa bản ghi Tracking', JSON.stringify(r0), truoc);

console.log(`\n${dat}/${tong} dat`);
process.exit(dat === tong ? 0 : 1);
