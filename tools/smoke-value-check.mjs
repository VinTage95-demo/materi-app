/*
 * So GIÁ TRỊ thay vì chữ tiêu đề (2.0.04). Ca gốc: 8423 GR-GL "Thickness / Độ
 * dày: 5-12mm" ↔ "Thickness / Độ dày: 10mm" bị báo "Có trùng khớp 2/3 từ khoá"
 * — hai từ trùng là chính nhãn. Dữ liệu mẫu tự dựng.
 */
import { parseQty, compareValues, contentTokens, valuesOnly, tiviNote } from '../src/valueCheck.js';
import { judge, verdictFor } from '../src/matForm.js';
import { classifyRow } from '../src/matEvaluation.js';

let dat = 0; let tong = 0;
const kiem = (ten, got, want) => {
  tong += 1;
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) dat += 1;
  console.log(`${ok ? 'OK  ' : 'SAI '} ${ten}${ok ? '' : `  got=${JSON.stringify(got)} want=${JSON.stringify(want)}`}`);
};

/* Nhãn vs nội dung */
kiem('bỏ nhãn đầu dòng', valuesOnly('Thickness / Độ dày: 5-12mm'), ' 5-12mm'.trim() === '5-12mm' ? '5-12mm' : '');
kiem('từ nội dung không gồm nhãn (số đo để phần so số lo)', [...contentTokens('Thickness / Độ dày: 10mm')], []);
kiem('loại: giữ từ vật liệu, bỏ "type/loại"', [...contentTokens('Type / Loại : Clear tempered glass / Kính cường lực trong')].sort(),
  ['clear', 'cuong', 'glass', 'kinh', 'luc', 'tempered', 'trong'].sort());

/* Đọc số */
kiem('khoảng 5-12mm', parseQty('Độ dày: 5-12mm').ranges, [{ lo: 5, hi: 12, unit: 'mm' }]);
kiem('khoảng "từ 5 đến 12 mm"', parseQty('từ 5 đến 12 mm').ranges, [{ lo: 5, hi: 12, unit: 'mm' }]);
kiem('cận ≥ 8mm', parseQty('Độ dày ≥ 8mm').bounds, [{ op: '>=', v: 8, unit: 'mm' }]);
kiem('kích thước viết thưa = viết khít', parseQty('1220 x 2440 mm').dims, parseQty('1220x2440mm').dims);
kiem('mã "SA-GL01" không thành số', parseQty('SA-GL01 kính').values, []);

/* Ca gốc 8423 */
const req = 'Thickness / Độ dày: 5-12mm';
kiem('10mm trong 5–12mm → Trong khoảng (không còn "Có trùng khớp 2/3")', judge(req, 'Thickness / Độ dày: 10mm').label, 'Trong khoảng đề bài');
kiem('15mm ngoài 5–12mm → Ngoài khoảng, mức diverge', [judge(req, 'Thickness / Độ dày: 15mm').label, judge(req, 'Thickness / Độ dày: 15mm').level], ['Ngoài khoảng đề bài', 'diverge']);
kiem('đổi đơn vị: 1 cm trong 5–12 mm', compareValues(req, 'Độ dày: 1 cm').ok, true);
kiem('cùng nhãn, khác số → Khác số liệu (trước đây trùng 2/3 vì nhãn)', judge('Thickness / Độ dày: 12mm', 'Thickness / Độ dày: 10mm').label, 'Khác số liệu');
kiem('cùng nhãn, cùng số → Cùng số liệu', judge('Thickness / Độ dày: 10mm', 'Độ dày: 10 mm').level, 'review');
kiem('khác kích thước', judge('Khổ: 1220x2440mm', 'Khổ: 1220 x 2400 mm').label, 'Khác kích thước');
kiem('chữ thuần vẫn so từ nội dung', judge('Type / Loại : Clear tempered glass / Kính cường lực trong', 'Type / Loại: Tempered glass / Kính cường lực').level, 'review');
kiem('chỉ trùng nhãn, khác nội dung → Khác đề bài', judge('Type / Loại: Marble', 'Type / Loại: Laminate').label, 'Khác đề bài');

/* Ti-Vi */
const GL = [{ label: 'Độ dày thông dụng', value: '5, 6, 8, 10, 12, 15, 19 mm (thị trường có 4–24 mm)' }, { label: 'Khổ tấm', value: '2140×3300, 2440×3660 mm' }];
kiem('Ti-Vi: 10mm là quy cách có sẵn', tiviNote('Thickness / Độ dày: 10mm', 'Kích thước, chủng loại / Size', GL, 'GL · KÍNH')?.inList, true);
kiem('Ti-Vi: 11mm ngoài dãy, trong dải thị trường', /không thuộc dãy thông dụng/.test(tiviNote('Độ dày: 11mm', '', GL)?.note || ''), true);
kiem('Ti-Vi: 30mm ngoài dải', /ngoài dải Ti-Vi biết/.test(tiviNote('Độ dày: 30mm', '', GL)?.note || ''), true);
kiem('Ti-Vi: không có nhãn độ dày/khổ → không nói', tiviNote('Màu: 10', 'Màu sắc / Color', GL), null);
const v = verdictFor({ label: 'Kích thước, chủng loại / Size' }, req, 'Thickness / Độ dày: 10mm', '', { tivi: { specs: GL, group: 'GL · KÍNH' } });
kiem('verdictFor gắn căn cứ Ti-Vi, không đổi mức', [v.level, v.label, v.tiviInList, /GL · KÍNH/.test(v.tivi)], ['review', 'Trong khoảng đề bài', true, true]);

/* Đánh giá khi xuất */
const cells = (a, b) => ({ requirement: a, tracking: b, requirementImages: [], answerImages: [] });
const row = { key: 'size', label: 'Kích thước, chủng loại / Size' };
const c1 = classifyRow(row, cells(req, 'Thickness / Độ dày: 10mm'), {});
kiem('xuất: trong khoảng → ĐỀ XUẤT Tuân thủ, chờ xác nhận (không tự áp)', [c1.kind, c1.proposed, c1.auto], ['inRange', 'comply', false]);
const c2 = classifyRow(row, cells(req, 'Thickness / Độ dày: 15mm'), {});
kiem('xuất: ngoài khoảng → cảnh báo, nói rõ số', [c2.kind, /15 mm — nằm ngoài/.test(c2.why)], ['deviation', true]);

console.log(`\n${dat}/${tong} đạt`);
process.exit(dat === tong ? 0 : 1);
