/*
 * Vùng dùng thật của sheet và tên cột "ColumnN" (user 28/10: "load & xử lý dữ
 * liệu quá lâu, chọn lọc các trường … khá rườm rà").
 *
 * Tracking "Master UPdate" khai A1:DT2418 nhưng chữ chỉ nằm trong A:AJ tới
 * dòng 107; dòng tiêu đề là đầu bảng Power Query ghi Column1…Column36, tên
 * thật ở hai dòng trên. Đo trên bản cài 1.3.36: màn hình Trích lọc dựng 36.263
 * ô lưới, mỗi thao tác 150–650 ms, và 0/124 cột có tên để "Nhận lại theo tiêu
 * đề" khớp. Dữ liệu dưới đây dựng tay theo đúng hình ấy, không chép từ file.
 *
 *   node tools/smoke-vung-dung.mjs
 */
import {
  usedExtent, sheetColumns, isGenericHeader, readWorkbook, trackingSheetFilter,
} from '../src/xlsx.js';
import { guessZoneMapping } from '../src/tracking.js';

let pass = 0;
let fail = 0;
const check = (name, got, want) => {
  const a = JSON.stringify(got);
  const b = JSON.stringify(want);
  if (a === b) { pass += 1; return; }
  fail += 1;
  console.log(`SAI  ${name}\n     got=${a}\n     want=${b}`);
};

/* --- usedExtent: cắt phần rìa chỉ có định dạng --- */
const pad = (cells, width) => [...cells, ...Array(width - cells.length).fill('')];
const formatted = [
  pad(['A', '', 'C'], 10),          // ô có viền kéo mảng tới cột J
  pad([], 10),
  pad(['x', '', '', 'D'], 10),
  ...Array.from({ length: 20 }, () => pad([], 10)),   // 20 dòng chỉ có viền
];
check('cột cuối có chữ là D, dòng cuối có chữ là dòng 3',
  usedExtent(formatted), { rows: 3, cols: 4, declaredRows: 23, declaredCols: 10 });
check('ảnh ở ngoài vùng chữ vẫn được tính',
  usedExtent(formatted, [{ row: 7, col: 6 }]), { rows: 8, cols: 7, declaredRows: 23, declaredCols: 10 });
check('sheet rỗng', usedExtent([]), { rows: 0, cols: 0, declaredRows: 0, declaredCols: 0 });
check('ô chỉ có khoảng trắng không tính là chữ', usedExtent([['a', '   ', '']]).cols, 1);

const cols = sheetColumns(formatted, 0);
check('sheetColumns bỏ cột rìa', cols.length, 4);
check('cột trống ở GIỮA vẫn giữ (chỉ số cột là địa chỉ)', cols.map((c) => c.index), [0, 1, 2, 3]);
check('cột trống ở giữa vẫn là cột không tiêu đề', [cols[1].label, cols[1].blank], ['Cột 2', true]);

/* --- tên mặc định ColumnN --- */
check('nhận ra tên mặc định', ['Column1', 'column 12', 'Cột3', 'Column', 'Column A', 'Mã Column1'].map(isGenericHeader),
  [true, true, true, false, false, false]);

const banner = ['', '', 'THÔNG TIN ĐỆ TRÌNH', 'THÔNG TIN ĐỆ TRÌNH', 'THÔNG TIN ĐỆ TRÌNH'];
const real = ['STT', 'Code/Mã', 'Details', 'Manufacturer', ''];
const table = ['Column1', 'Column2', 'Column3', 'Column4', 'Column5'];
const sheet = [banner, real, table, ['1', 'PT-01', 'x', 'y', 'z']];
const named = sheetColumns(sheet, 2);
check('ColumnN lấy tên ở dòng ngay trên', named.slice(0, 4).map((c) => c.label), ['STT', 'Code/Mã', 'Details', 'Manufacturer']);
check('tên mượn nói ra dòng nguồn và chữ trong ô tiêu đề',
  [named[1].labelRow, named[1].fileLabel, named[1].blank], [1, 'Column2', false]);
check('dòng trên trống thì lấy dòng trên nữa (tối đa 3 dòng)', named[4].label, 'THÔNG TIN ĐỆ TRÌNH');

const nothingAbove = sheetColumns([['Column1', 'Mã'], ['a', 'b']], 0);
check('không có gì ở trên: vẫn hiện "Column1" như Excel, nhưng là cột không tiêu đề',
  [nothingAbove[0].label, nothingAbove[0].blank, nothingAbove[0].labelRow], ['Column1', true, undefined]);
check('tiêu đề thật giữ nguyên, không mang dấu mượn',
  [nothingAbove[1].label, nothingAbove[1].blank, 'labelRow' in nothingAbove[1]], ['Mã', false, false]);

/*
 * Chỗ không được làm: ô tiêu đề TRỐNG THẬT không đi mượn chữ băng-rôn. Nếu
 * mượn, cột ảnh không tiêu đề dưới băng-rôn "THÔNG TIN ĐỆ TRÌNH" sẽ thành cột
 * khối chữ đệ trình (xem smoke-tieu-de-cot) và giành vai của cột thật.
 */
const blankUnderBanner = sheetColumns([banner, ['STT', 'Code/Mã', 'THÔNG TIN ĐỆ TRÌNH', 'NCC ĐỆ TRÌNH', '']], 1);
check('ô tiêu đề trống dưới băng-rôn vẫn trống', [blankUnderBanner[4].label, blankUnderBanner[4].blank], ['Cột 5', true]);

/* 1.3.37 lấy "0" (ô công thức ra số không) làm tên cột B. Số trần và lỗi Excel không phải tên. */
const junk = sheetColumns([['0', '#REF!', 'Mã', '12,5'], ['', '', '', 'Ghi chú'], ['Column1', 'Column2', 'Column3', 'Column4']], 2);
check('số trần, lỗi Excel không làm tên; dòng trên nữa vẫn được tìm',
  junk.map((c) => [c.label, c.blank]), [['Column1', true], ['Column2', true], ['Mã', false], ['Ghi chú', false]]);

/* --- sheet ẩn của Tracking không được đọc (user 28/10) --- */
const skip = trackingSheetFilter({ selected: 'Tracking', userHidden: ['Ghi chú'] });
check('bỏ sheet Excel ẩn, sheet người dùng ẩn; giữ sheet hiện',
  [['Tracking', 'visible'], ['DB', 'veryHidden'], ['List', 'hidden'], ['Ghi chú', 'visible'], ['Khác', 'visible']].map(([n, s]) => skip(n, s)),
  [false, true, true, true, false]);
check('sheet đang chọn luôn đọc, kể cả khi bị ẩn', trackingSheetFilter({ selected: 'DB' })('DB', 'veryHidden'), false);

/* Đọc thật qua readWorkbook — .xlsb dựng tay, đúng đường SheetJS mà app dùng cho định dạng nhị phân. */
const XLSX = await import('xlsx/xlsx.mjs');
const book = XLSX.utils.book_new();
[['Tracking', 0], ['DB', 2], ['List', 1], ['Ghi chú', 0]].forEach(([name, hidden]) => {
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([[name]]), name);
  book.Workbook = book.Workbook || { Sheets: [] };
  book.Workbook.Sheets[book.SheetNames.length - 1] = { Hidden: hidden };
});
const bytes = XLSX.write(book, { type: 'array', bookType: 'xlsb' });
const read = await readWorkbook(bytes, 'thu.xlsb', { skipSheet: skip });
check('readWorkbook chỉ đọc sheet được giữ', read.sheets.map((s) => s.name), ['Tracking']);
check('readWorkbook nói ra sheet đã bỏ và vì sao', read.skippedSheets,
  [{ name: 'DB', state: 'veryHidden' }, { name: 'List', state: 'hidden' }, { name: 'Ghi chú', state: 'visible' }]);
const all = await readWorkbook(bytes, 'thu.xlsb');
check('không truyền bộ lọc thì đọc đủ (form master đi đường này)', all.sheets.length, 4);
const fallback = await readWorkbook(bytes, 'thu.xlsb', { skipSheet: () => true });
check('lọc hết thì quay về các sheet hiện, không trả rỗng', fallback.sheets.map((s) => s.name), ['Tracking', 'Ghi chú']);

/* --- tên mượn được thì đoán vai được --- */
const mapping = guessZoneMapping(named, { commonEnd: 1, proposalStart: 2, reviewStart: 5 });
check('mã vật liệu nhận theo tên mượn', mapping.common.code, 1);
check('nhà sản xuất đệ trình nhận theo tên mượn', mapping.proposal.manufacturer, 3);

console.log(`${fail ? 'FAIL' : 'OK'}  smoke-vung-dung: ${pass} đạt, ${fail} sai`);
if (fail) process.exit(1);
