/*
 * Bộ lọc trong công thức ô vàng: {col.K#-1}, {col.K|sau?}, {col.K|nhan:Code}…
 *
 * Dữ liệu dựng tay theo đúng các khuôn đo được trên một Tracking RFA thật: ô 5
 * dòng có "hãng | dòng sản phẩm" ở dòng 4, ô không có dấu | nào, ô mà dòng cuối
 * chính là dòng có dấu |, và dấu "ǀ" (U+01C0) trông giống | nhưng khác mã.
 * Phần cuối chạy trên dự án RFA thật nếu có trên máy, chỉ đọc, chỉ đếm.
 */
import fs from 'node:fs';
import { installDom, arrayBufferOf } from './node-env.mjs';

installDom();
const sf = await import('../src/slotForm.js');

let pass = 0;
let fail = 0;
const check = (label, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) pass += 1;
  else { fail += 1; console.log(`SAI  ${label}\n     got=${JSON.stringify(got)}\n     want=${JSON.stringify(want)}`); }
};

const NAM_DONG = 'Porcelain tile/ Gạch bán sứ Matt/ Mờ\n1200x2400x6mm_R9\nDark Grey/ Xám đậm \nHãng A | Dòng Bê Tông\n100200';
const KHONG_GACH = 'Emulsion paint/ Sơn nội thất\nSolf Matt/ Mờ\nRefer to drawing\nOff white/ Trắng kem\nMatt 1105';
const CUOI_CO_GACH = 'Primer paint/ Sơn lót\nWhite/ Trắng\nHÃNG B | Sealer 1coat';
const GACH_KHAC = 'Tiles/ Gạch\nMatt/ Mờ\nHãng C ǀ Nature mood';
const CO_NHAN = 'Finish: Matt\nCode: XY-02\nSize: 600x600';
const rec = (k, extra = {}) => {
  const cells = [];
  cells[10] = k;
  cells[12] = extra.m ?? '';
  return { key: 'k', code: 'X-01', sourceRow: 5, cells, ...extra };
};
const ev = (recipe, k, extra) => sf.evaluateSlot({ field: 'loaiCode' }, recipe, rec(k, extra), []);

/* --- 1. Đọc cú pháp --- */
check('trường không lọc giữ nguyên', sf.parseToken('col.K').filtered, false);
check('dòng cuối + có thì lấy', (({ base, line, optional }) => ({ base, line, optional }))(sf.parseToken('col.K#-1?')), { base: 'col.K', line: { from: -1, to: null }, optional: true });
check('khoảng dòng', sf.parseToken('col.K#2-3').line, { from: 2, to: 3 });
check('nhiều bộ lọc và dấu tuỳ chọn', sf.parseToken('p.size#1|sau:/').ops, [{ name: 'sau', arg: '/' }]);
check('viết ngược lại đúng chữ người dùng gõ', sf.tokenText('col.K', { line: { from: 4, to: null }, ops: [{ name: 'sau', arg: '' }], optional: true }), 'col.K#4|sau?');
check('nói bằng lời', sf.filterLabel('col.K#-1'), 'dòng cuối');

/* --- 2. Lấy một phần --- */
check('dòng 2', sf.applyFilter(NAM_DONG, 'col.K#2').value, '1200x2400x6mm_R9');
check('dòng cuối', sf.applyFilter(NAM_DONG, 'col.K#-1').value, '100200');
check('khoảng dòng giữ xuống dòng', sf.applyFilter(NAM_DONG, 'col.K#1-2').value, 'Porcelain tile/ Gạch bán sứ Matt/ Mờ\n1200x2400x6mm_R9');
check('sau dấu |: tự tìm dòng có dấu, không cần biết dòng mấy', sf.applyFilter(NAM_DONG, 'col.K|sau').value, 'Dòng Bê Tông');
check('trước dấu |', sf.applyFilter(NAM_DONG, 'col.K|truoc').value, 'Hãng A');
check('dấu ǀ (U+01C0) cũng là dấu tách', sf.applyFilter(GACH_KHAC, 'col.K|sau').value, 'Nature mood');
check('không có dấu thì trống và nói vì sao', sf.applyFilter(KHONG_GACH, 'col.K|sau'), { value: '', why: 'không có dấu |' });
check('dòng ngoài phạm vi thì trống và nói vì sao', sf.applyFilter(KHONG_GACH, 'col.K#9'), { value: '', why: 'ô chỉ có 5 dòng' });
check('chọn dòng rồi tách', sf.applyFilter(NAM_DONG, 'col.K#4|truoc').value, 'Hãng A');
check('tách theo dấu khác', sf.applyFilter('Grey/ Xám', 'col.K|sau:/').value, 'Xám');
check('theo nhãn, không phân biệt hoa thường và dấu', sf.applyFilter(CO_NHAN, 'col.K|nhan:code').value, 'XY-02');
check('bộ lọc lạ thì trống chứ không đoán', sf.applyFilter(NAM_DONG, 'col.K|abc').why, 'không hiểu bộ lọc “abc”');

/* --- 3. Đi qua đường thật của ô vàng --- */
const LOAI = '{col.K|sau?} {col.K#-1}';
check('ca chính: dòng sản phẩm + mã', ev(LOAI, NAM_DONG).text, 'Dòng Bê Tông 100200');
check('mã không có dấu |: có thì lấy, ô không trống', ev(LOAI, KHONG_GACH).text, 'Matt 1105');
check('dòng cuối chính là dòng có |: không lặp chữ', ev(LOAI, CUOI_CO_GACH).text, 'Sealer 1coat');
check('có thì lấy mà thiếu thì không tính là thiếu dữ liệu', ev(LOAI, KHONG_GACH).status, 'khop');
check('phần bắt buộc thiếu thì ô trống như trước', ev('{col.K|sau} {col.K#-1}', KHONG_GACH).text, '');
check('phần bắt buộc thiếu thì báo thiếu', ev('{col.K|sau} {col.K#-1}', KHONG_GACH).status, 'thieu');
check('tiền tố trước phần đầu được giữ khi phần đầu bị bỏ', ev('Mã: {col.K|sau?} / {col.K#-1}', KHONG_GACH).text, 'Mã: Matt 1105');
check('chữ nối dẫn tới phần bị bỏ cũng bỏ theo', ev('{col.K#-1} / {col.K|sau?}', KHONG_GACH).text, 'Matt 1105');
check('ngoặc quanh phần bị bỏ bỏ cả cặp', ev('{col.K#-1} ({col.K|sau?})', KHONG_GACH).text, 'Matt 1105');
check('ngoặc quanh phần có giữ nguyên', ev('{col.K#-1} ({col.K|sau?})', NAM_DONG).text, '100200 (Dòng Bê Tông)');
check('công thức cũ không lọc: ra y như trước, kể cả lặp', ev('{col.K#-1}-{col.M}', NAM_DONG, { m: 'X' }).text, '100200-X');
check('hai trường không lọc trùng nhau vẫn giữ cả hai', ev('{col.M} {col.M}', NAM_DONG, { m: 'X' }).text, 'X X');
check('trường không lọc đứng sau trường có lọc của cùng ô không bị bỏ',
  ev('{col.K#-1} / {col.K}', CUOI_CO_GACH).text, 'HÃNG B | Sealer 1coat / Primer paint/ Sơn lót\nWhite/ Trắng\nHÃNG B | Sealer 1coat');
check('đường dẫn nói rõ đã lọc thế nào',
  /dòng cuối/.test(sf.tokenSource('col.K#-1', {}, [{ index: 10, label: 'Details' }]).text), true);
check('dòng giải thích của phần nói vì sao trống',
  /không có dấu \|/.test(ev(LOAI, KHONG_GACH).parts[0].from), true);

/* --- 3b. Vị trí sử dụng: mỗi vị trí một dòng (user 23/11) --- */
const fp = await import('../src/fieldParse.js');
const VT_DINH = 'Bathroom - Vanity Powder room - Vanity Phòng tắm - Vanity\nPhòng vệ sinh - Vanity';
check('nhiều vị trí dính một dòng, ghép cặp EN / VI', fp.locationLines(VT_DINH), 'Bathroom - Vanity / Phòng tắm - Vanity\nPowder room - Vanity / Phòng vệ sinh - Vanity');
check('dấu phẩy tách vị trí', fp.locationLines('Wall, ceiling\nTường, trần'), 'Wall / Tường\nceiling / trần');
check('dấu phẩy trước chữ số không tách', fp.splitLocations('Floor: Meeting room 01, 02'), ['Floor: Meeting room 01, 02']);
check('dòng mở bằng chữ thường là phần nối', fp.splitLocations('Built in furniture: Buffet\ncounter'), ['Built in furniture: Buffet counter']);
check('"Tên - Hạng mục" hai chữ in hoa không bị tách', fp.splitLocations('Lobby - Reception Desk'), ['Lobby - Reception Desk']);
check('đổi tiếng giữa dòng mở vị trí mới', fp.locationLines('Round Ottoman\nChair Ghế đôn tròn\nGhế'), 'Round Ottoman / Ghế đôn tròn\nChair / Ghế');
check('dấu tổ hợp (NFD) vẫn nhận ra chữ Việt', fp.locationLines('Wall, floor Phòng tắm, sàn'), 'Wall / Phòng tắm\nfloor / sàn');
check('dấu phẩy trong ngoặc không tách', fp.splitLocations('Living Room (ESA, DSA)'), ['Living Room (ESA, DSA)']);
check('dòng trên còn mở ngoặc thì nối', fp.splitLocations('Living Room (ESA\nDSA)'), ['Living Room (ESA DSA)']);
check('số vị trí hai tiếng lệch: giữ thứ tự, không đoán cặp', fp.locationLines('Furniture, Mini bar Đồ nội thất'), 'Furniture\nMini bar\nĐồ nội thất');
check('lấy riêng tiếng Anh', fp.locationLines(VT_DINH, 'en'), 'Bathroom - Vanity\nPowder room - Vanity');
check('ô trống', fp.locationLines(''), '');
const recVT = { key: 'v', code: 'X-02', sourceRow: 3, location: 'Wall, ceiling Tường, trần', cells: [] };
recVT.cells[3] = recVT.location;
check('{loc} ra từng vị trí một dòng', sf.tokenValue(recVT, 'loc').value, 'Wall / Tường\nceiling / trần');
check('{col.D|vitri} ra giống {loc}', sf.evaluateSlot({ field: 'applyArea' }, '{col.D|vitri}', recVT, []).text, 'Wall / Tường\nceiling / trần');
check('{col.D} không lọc giữ nguyên ô gốc', sf.evaluateSlot({ field: 'applyArea' }, '{col.D}', recVT, []).text, 'Wall, ceiling Tường, trần');

/* --- 3c. Dòng Details nhận theo nội dung, không theo số dòng (user 23/11) --- */
const loaiCua = (text) => Object.fromEntries(fp.classifyDetailLines(text).filter((l) => l.kind).map((l) => [l.kind, l.text]));
/* 1.3.42: "… Matt/ Mờ" cuối dòng đầu là hoàn thiện, tách khỏi chủng loại. */
check('ô đủ 5 dòng theo thứ tự thường gặp', loaiCua(NAM_DONG), { chungloai: 'Porcelain tile/ Gạch bán sứ', hoanthien: 'Matt/ Mờ', kichthuoc: '1200x2400x6mm_R9', mau: 'Dark Grey/ Xám đậm', hang: 'Hãng A | Dòng Bê Tông', ma: '100200' });
check('màu đứng trước kích thước', loaiCua('Tempered Glass/ Kính cường lực\nGlossy/ Bóng\nTea tint/ Màu trà\nThickness/ Dày 5mm\nHãng C ǀ GK05'),
  { chungloai: 'Tempered Glass/ Kính cường lực', hoanthien: 'Glossy/ Bóng', mau: 'Tea tint/ Màu trà', kichthuoc: 'Thickness/ Dày 5mm', hang: 'Hãng C ǀ GK05' });
check('thiếu dòng hoàn thiện: kích thước ở dòng 2', loaiCua('Fabric/ Vải\nWidth 1400mm\nGrey/ Xám\nAB-1234'), { chungloai: 'Fabric/ Vải', kichthuoc: 'Width 1400mm', mau: 'Grey/ Xám', ma: 'AB-1234' });
check('câu bị ngắt dòng được nối lại', loaiCua(KHONG_GACH.replace('Refer to drawing', 'Refer to drawing / Tham\nkhảo bản vẽ')),
  { chungloai: 'Emulsion paint/ Sơn nội thất', hoanthien: 'Solf Matt/ Mờ', kichthuoc: 'Refer to drawing / Tham khảo bản vẽ', mau: 'Off white/ Trắng kem', ma: 'Matt 1105' });
check('"Tham khảo bản vẽ" dính màu phía sau thì tách', loaiCua('Primer paint/ Sơn lót\nRefer to drawing / Tham\nkhảo bản vẽ White/ Trắng\nHãng B | Sealer 1coat').mau, 'White/ Trắng');
check('dòng ghi chú "_…:" không thành mã, không thành màu', loaiCua('Subway tile/ Gạch thẻ\nSemi gloss/ Bóng mờ\n296x300mm\nBeige/ Kem\nK22F929A\n_GROUTING COLOUR: PO-151'),
  { chungloai: 'Subway tile/ Gạch thẻ', hoanthien: 'Semi gloss/ Bóng mờ', kichthuoc: '296x300mm', mau: 'Beige/ Kem', ma: 'K22F929A' });
check('dòng có nhãn thì tin nhãn', loaiCua('Description/ Mô tả: Metal panel\nColour/Màu: Grey/ Xám\nSize/Kích thước: 600x600mm'), { chungloai: 'Metal panel', mau: 'Grey/ Xám', kichthuoc: '600x600mm' });
check('một chỗ trống giữa kích thước và mã → màu', loaiCua('Laminate\nSolf Matt/ Mờ\nRefer to drawing\nPattern Travertin\nF030 ST75').mau, 'Pattern Travertin');
check('ô mở bằng hoàn thiện: không bịa chủng loại', loaiCua('Matt / Mờ\nChống trượt: Không\n900x1800x10.2mm\nBeige/Be\n918 K2').chungloai, undefined);
check('dấu | làm dấu song ngữ của màu không thành hãng', loaiCua('Laminate\nGlossy/ Bóng\n1220x2440mm\nCoffee brown | Nâu cafe\nPARC110'), { chungloai: 'Laminate', hoanthien: 'Glossy/ Bóng', kichthuoc: '1220x2440mm', mau: 'Coffee brown | Nâu cafe', ma: 'PARC110' });
check('thông số phụ sau dòng hãng không lấn kích thước', loaiCua('Carpet/ Thảm\nPolyester\nGrey/ Xám\nRefer to drawings/ Tham khảo bản vẽ\nHãng D | Custom\nPitch 7 x 7 mm').kichthuoc, 'Refer to drawings/ Tham khảo bản vẽ');
check('số đo thật thắng "tham khảo bản vẽ"', loaiCua('Frosted glass/ Kính mờ\nRefer to drawing / Tham khảo bản vẽ\n10mm THK / Dày 10mm\nWhite/ Trắng').kichthuoc, '10mm THK / Dày 10mm');
check('không lấp chỗ trống bằng dòng mang dấu hiệu loại khác', loaiCua('Frosted glass/ Kính mờ\nRefer to drawing / Tham khảo bản vẽ\n10mm THK / Dày 10mm\nWhite/ Trắng').hoanthien, undefined);
check('nhãn độ dày giữ nguyên dòng ("5mm" một mình mất nghĩa)', loaiCua('Tempered glass/ Kính cường lực\nThickness/ Dày: 10mm\nClear/ trong\nGLCL10').kichthuoc, 'Thickness/ Dày: 10mm');
check('nhãn thắng nội dung', loaiCua('Metal panel/ Tấm kim loại\nSize/Kích thước: Theo thiết kế\nCode/Mã: One production').kichthuoc, 'Theo thiết kế');
check('mã không đứng trước dòng thuộc tính', loaiCua('Magic Glass/ Kính điện\n5mm Low-Iron Glass + 2mm Smart Film\nRefer to drawing / Tham khảo bản vẽ\nWhite/ Trắng').ma, undefined);
check('"R10" một mình không là hoàn thiện', loaiCua('Porcelain tile/ Gạch bán sứ\n600 x 600 mm\nBeige/Be\nR10\nGSA01MP').hoanthien, undefined);
check('ô một dòng là chủng loại', loaiCua('Gỗ sơn cùng màu X-01'), { chungloai: 'Gỗ sơn cùng màu X-01' });
check('ô trống', fp.classifyDetailLines(''), []);
check('{col.K|kichthuoc} bám nội dung, không bám số dòng', ev('{col.K|kichthuoc}', 'Fabric/ Vải\nWidth 1400mm\nGrey/ Xám\nAB-1234').text, 'Width 1400mm');
check('{col.K|hang|sau?} {col.K|ma?}', ev('{col.K|hang|sau?} {col.K|ma?}', NAM_DONG).text, 'Dòng Bê Tông 100200');
check('không có dòng ấy: thiếu, kèm lý do', (({ text, status }) => ({ text, status }))(ev('{col.K|hang}', 'Fabric/ Vải\nWidth 1400mm')), { text: '', status: 'thieu' });
check('lý do nói rõ loại dòng', sf.tokenValue(rec('Fabric/ Vải'), 'col.K|hang').from.includes('không nhận ra dòng Hãng | dòng'), true);
check('nhãn bộ lọc', sf.filterLabel('col.K|kichthuoc'), 'dòng Kích thước');

/* --- 3d. Công thức chỉ có chữ: ghi đúng chữ ấy (user 23/11: ô Contract and BOQ ra trống) --- */
check('chữ thuần ra đúng chữ', (({ text, status }) => ({ text, status }))(ev('Complied', NAM_DONG)), { text: 'Complied', status: 'khop' });
check('chữ thuần bỏ khoảng trắng mép', ev('  Complied  ', '').text, 'Complied');
check('công thức rỗng vẫn là "không đổ"', ev('', NAM_DONG).status, 'trong');

/* --- 3e. Kiểu ghi gộp bằng "_" và mã ở dòng đầu (1.3.42, Tracking RFA REV 26/11) --- */
check('dòng gộp "_": tách đoạn, chủng loại theo tên vật liệu, mã ở dòng đầu',
  loaiCua('A100 Ten San Pham\nPorcelain tile/ Gạch bán sứ_Matt/ Mờ\n1200x600x6mm_R10_Beige/ Be'),
  { ma: 'A100 Ten San Pham', chungloai: 'Porcelain tile/ Gạch bán sứ', hoanthien: 'Matt/ Mờ', kichthuoc: '1200x600x6mm_R10', mau: 'Beige/ Be' });
check('đoạn "_" không rõ loại về lại đoạn trước: "1200x2400x6mm_R9" giữ nguyên', loaiCua(NAM_DONG).kichthuoc, '1200x2400x6mm_R9');
check('đoạn bắt đầu bằng "_" sau "Tham khảo bản vẽ" vẫn tách',
  loaiCua('Stainless steel/ Inox xước\nRefer to drawing / Tham khảo bản vẽ _Anti-fingerprint/Chống vân tay_Brass / Đồng'),
  { chungloai: 'Stainless steel/ Inox xước', kichthuoc: 'Refer to drawing / Tham khảo bản vẽ', hoanthien: 'Anti-fingerprint/Chống vân tay', mau: 'Brass / Đồng' });
check('tên sản phẩm có chữ vật liệu ở dòng đầu không cướp chủng loại', loaiCua('A100 Marble Name\nPorcelain tile\n600x600mm'),
  { ma: 'A100 Marble Name', chungloai: 'Porcelain tile', kichthuoc: '600x600mm' });
check('tên sản phẩm không số ở dòng đầu → Loại/mã khi ô đủ thuộc tính', loaiCua('Granito\nStone/ Đá\nHoned/ Mờ\n3180x1800x19mm\nBeige/ Be').ma, 'Granito');
check('tên sản phẩm ở dòng cuối cũng nhận', loaiCua('Stone/ Đá\nHoned/ Mờ\n20 mm\nWhite/ Trắng\nBianco Name').ma, 'Bianco Name');
check('"By contractor" không thành mã', loaiCua('Fabric/ Vải\nN/a\nWidth 1400mm\nGrey/ Xám\nBy contractor').ma, undefined);
check('ô thiếu thuộc tính: chữ thường không bị gán làm mã', loaiCua('Granito\nStone/ Đá').ma, undefined);
check('câu dặn màu có chữ vật liệu không thành chủng loại', loaiCua('Finish color AB-003/ Inox xi mạ theo màu AB-003\nScratched stainless steel/ Inox xước\nRefer to drawing').chungloai, 'Scratched stainless steel/ Inox xước');
check('"Gỗ oak Solf Matt/ Mờ": cắt từ chữ hoàn thiện', loaiCua('Oak solid wood/ Gỗ oak Solf Matt/ Mờ\nRefer to drawing\nBrown/ Nâu'),
  { chungloai: 'Oak solid wood/ Gỗ oak', hoanthien: 'Solf Matt/ Mờ', kichthuoc: 'Refer to drawing', mau: 'Brown/ Nâu' });
check('mã kiểu "_" không bị xé', fp.classifyDetailLines('Fabric/ Vải\nWidth 1400mm\nGrey/ Xám\nAB_CD_01').map((d) => d.text), ['Fabric/ Vải', 'Width 1400mm', 'Grey/ Xám', 'AB_CD_01']);

/* --- 3f. Tự học: chỉ gợi ý, chỉ dùng khi bật (1.3.42) --- */
const L = await import('../src/learning.js');
/* Dòng lạ nằm sau dòng màu: bước lấp chỗ trống không với tới, chỉ mẫu đã học mới nhận. */
const MOI = 'Fabric/ Vải\nWidth 1400mm\nGrey/ Xám\nVelvet touch/ Nhung\nZX-77';
check('chưa học: dòng hoàn thiện lạ không nhận ra', loaiCua(MOI).hoanthien, undefined);
let hoc = L.teachLine(L.emptyLearning(), 'hoanthien', 'Velvet touch/ Nhung');
const sc = L.learningScorer(hoc);
check('một lần chỉ thẳng đủ ngưỡng', sc.diem('hoanthien', 'Velvet touch/ Nhung'), 6);
check('mẫu đã học nhận ra dòng ấy ở ô khác', fp.classifyDetailLines(MOI, sc).find((d) => d.kind === 'hoanthien')?.text, 'Velvet touch/ Nhung');
check('không bật thì bộ nhận dòng không đổi', fp.classifyDetailLines(MOI).find((d) => d.kind === 'hoanthien'), undefined);
check('dòng có nhãn vẫn tin nhãn, không tin mẫu', fp.classifyDetailLines('Colour/Màu: Velvet touch/ Nhung\n600x600mm', sc).find((d) => d.text.includes('Velvet'))?.kind, 'mau');
check('dòng có nhãn thứ hai không bị mẫu đã học gán loại khác', fp.classifyDetailLines('Colour/Màu: Grey\nColour/Màu: Velvet touch/ Nhung', sc).map((d) => d.kind), ['mau', '']);
check('kích thước chỉ học hình, không học chữ', L.teachLine(L.emptyLearning(), 'kichthuoc', 'Beige/Be').lines.length, 0);
check('mã học theo hình', L.learningScorer(L.teachLine(L.emptyLearning(), 'ma', 'QK-1204')).diem('ma', 'PL-8890'), 6);
check('mẫu mã đã học: nhận mã ở giữa ô', fp.classifyDetailLines('Fabric/ Vải\nQK-1204\nWidth 1400mm\nGrey/ Xám\nBy contractor', L.learningScorer(L.teachLine(L.emptyLearning(), 'ma', 'PL-8890'))).find((d) => d.kind === 'ma')?.text, 'QK-1204');
check('learnedGain đếm thêm mã', L.learnedGain([MOI, MOI, NAM_DONG], 'hoanthien', sc), { truoc: 1, sau: 3 });
check('chủng loại và hoàn thiện song ngữ trên một dòng thì tách', loaiCua('Primer paint/ Sơn lót Solf Matt/ Mờ\nRefer to drawing\nWhite/ Trắng'),
  { chungloai: 'Primer paint/ Sơn lót', hoanthien: 'Solf Matt/ Mờ', kichthuoc: 'Refer to drawing', mau: 'White/ Trắng' });
check('đoạn song ngữ cuối không phải hoàn thiện thì giữ nguyên dòng', loaiCua('Tempered glass/ Kính cường lực Clear/ Trong\n10mm').chungloai, 'Tempered glass/ Kính cường lực Clear/ Trong');
hoc = L.recordPick(L.recordPick(L.emptyLearning(), { target: 'mat:size.proposal', source: 'Details', spec: '|kichthuoc' }), { target: 'mat:size.proposal', source: 'Details', spec: '|kichthuoc' });
check('gợi ý cách lấy đã dùng nhiều nhất', L.suggestPick(hoc, 'mat:size.proposal', 'details'), { spec: '|kichthuoc', count: 2, sameSource: true });
check('gợi ý ưu tiên cột cùng tên dù dùng ít hơn', L.suggestPick(L.recordPick(L.recordPick(L.recordPick(L.recordPick(L.emptyLearning(),
  { target: 'rfa:size', source: 'Details', spec: '#3' }), { target: 'rfa:size', source: 'Spec', spec: '|nhan:Size' }), { target: 'rfa:size', source: 'Spec', spec: '|nhan:Size' }), { target: 'rfa:size', source: 'Spec', spec: '|nhan:Size' }), 'rfa:size', 'Details').spec, '#3');
check('chưa học thì không gợi ý', L.suggestPick(hoc, 'mat:brand.proposal', 'Details'), null);
check('đọc cách lấy từ công thức RFA, bỏ chữ thuần và "cả ô"',
  L.picksFromRecipes({ size: '{col.K|kichthuoc?}', compliance: 'Complied', manufacturer: '{col.L}' }, () => 'Details').map((p) => [p.target, p.spec]),
  [['rfa:size', '|kichthuoc']]);
const canvasThu = {
  nodes: [
    { id: 'src', data: { fields: [{ key: 'proposal.details', label: 'Details' }] } },
    { id: 'form', data: { fields: [{ key: 'E14', formRow: 'size', side: 'proposal' }, { key: 'E12', formRow: 'model', side: 'proposal' }] } },
  ],
  edges: [
    { source: 'src', sourceHandle: 'proposal.details', target: 'form', targetHandle: 'E14', data: { rule: 'pick', arg: '|kichthuoc' } },
    { source: 'src', sourceHandle: 'proposal.details', target: 'form', targetHandle: 'E12', data: { rule: 'named', arg: 'code' } },
    { source: 'src', sourceHandle: 'proposal.details', target: 'form', targetHandle: 'E12', data: {} },
  ],
};
check('đọc cách lấy từ dây MAT', L.picksFromCanvas(canvasThu).map((p) => [p.target, p.source, p.spec]),
  [['mat:size.proposal', 'Details', '|kichthuoc'], ['mat:model.proposal', 'Details', '@named:code']]);
check('spec "@quy tắc" về lại quy tắc', [L.ruleOfSpec('@named:code'), L.ruleOfSpec('#2'), L.ruleOfSpec('')],
  [{ rule: 'named', arg: 'code' }, { rule: 'pick', arg: '#2' }, { rule: '', arg: '' }]);

/* --- 3g. Dây MAT lấy một phần + bộ nút dùng chung (1.3.42) --- */
const g = await import('../src/canvas/graph.js');
const pp = await import('../src/partPick.js');
check('quy tắc "Lấy một phần" trên dây MAT', g.TRANSFORMS.pick.run(NAM_DONG, '|kichthuoc'), '1200x2400x6mm_R9');
check('Lấy một phần: dòng cuối', g.applyEdgeRule({ rule: 'pick', arg: '#-1' }, NAM_DONG), '100200');
check('Lấy một phần không tham số = cả ô', g.applyEdgeRule({ rule: 'pick', arg: '' }, ' a\nb '), 'a\nb');
check('dây không quy tắc = cả ô đã cắt mép', g.applyEdgeRule({}, ' x '), 'x');
check('cột Vị trí 2 dòng không phải dạng Details', pp.detailLike(['Wall, ceiling\nTường, Trần', 'Floor\nSàn', 'Lobby\nSảnh', 'Room\nPhòng']), false);
check('cột Details là dạng Details', pp.detailLike([NAM_DONG, KHONG_GACH, NAM_DONG, KHONG_GACH]), true);
check('nút Theo nội dung chỉ có ở cột Details', [
  pp.pickOptions(['Wall\nTường', 'Floor\nSàn', 'Room\nPhòng'], 'Wall\nTường').some((o) => o.group === 'noidung'),
  pp.pickOptions([NAM_DONG, KHONG_GACH, NAM_DONG], NAM_DONG).some((o) => o.group === 'noidung'),
], [false, true]);
check('mỗi nút kèm số mã ra chữ', pp.pickOptions([NAM_DONG, KHONG_GACH, NAM_DONG], NAM_DONG).find((o) => o.spec === '|hang').n, 2);
check('tên dễ đọc của spec', [pp.describeSpec('|kichthuoc'), pp.describeSpec('#-1'), pp.describeSpec('|hang|sau'), pp.describeSpec('')],
  ['Theo nội dung · Kích thước', 'Dòng cuối', 'Theo nội dung · Hãng | dòng, sau dấu |', 'Cả ô']);

/* --- 4. Dự án RFA thật, nếu có: chỉ đọc, chỉ đếm --- */
const W = 'D:/Ti-Ecosystem/data/roaming/Ti-MAT/workspace/data';
const store = fs.existsSync(`${W}/timat-projects.json`) ? JSON.parse(fs.readFileSync(`${W}/timat-projects.json`, 'utf8')) : null;
const p = store?.projects?.find((q) => q.extract?.slotRecipes && (q.sources?.tracking || [])[0]);
const tep = p && `${W}/uploads/${p.id}/tracking/${p.sources.tracking[0].storedName}`;
if (tep && fs.existsSync(tep)) {
  const x = await import('../src/xlsx.js');
  const t = await import('../src/tracking.js');
  const cfg = p.extract;
  const wb = await x.readWorkbook(arrayBufferOf(fs.readFileSync(tep)), tep, { lazyImages: true });
  const sheet = wb.sheets.find((s) => s.name === cfg.sheet) || x.pickDataSheet(wb.sheets);
  const rows = x.withEdits(sheet.rows, cfg.edits?.[sheet.name] || {});
  const recs = t.buildRecords(x.dataRows(rows, cfg.headerRow ?? 0), cfg.mapping, new Map(), {}, { splitCodes: !!cfg.splitCodes });
  const coK = recs.filter((r) => sf.tokenValue(r, 'col.K').value);
  const ra = coK.map((r) => sf.evaluateSlot({ field: 'loaiCode' }, LOAI, r, []).text);
  check(`dự án thật: mọi mã có cột K đều ra chữ (${coK.length} mã)`, ra.filter(Boolean).length, coK.length);
  check('dự án thật: không mã nào ra chữ lặp hai lần', ra.filter((v) => v && v.split(' ').length > 1 && v.includes(v.slice(0, Math.ceil(v.length / 2)), Math.ceil(v.length / 2))).length, 0);
  check('dự án thật: không mã nào còn dấu | trong kết quả', ra.filter((v) => /[|ǀ]/.test(v)).length, 0);
  /* Tách vị trí không được làm rơi chữ nào, và không sinh dòng trống. */
  const chu = (s) => s.normalize('NFC').replace(/[,;/]/g, ' ').split(/\s+/).filter((w) => w && w !== '-').sort().join(' ');
  const coVT = recs.filter((r) => r.location);
  const vt = coVT.map((r) => fp.locationLines(r.location));
  check(`dự án thật: tách vị trí giữ đủ chữ (${coVT.length} mã)`, coVT.filter((r, i) => chu(vt[i]) !== chu(r.location)).map((r) => r.code), []);
  check('dự án thật: không có dòng vị trí trống', vt.filter((v) => v.split('\n').some((l) => !l.trim())).length, 0);
  /* Nhận dòng theo nội dung: mỗi loại tối đa một dòng; dòng kích thước phải có số đo hoặc "bản vẽ"; dòng hãng phải có dấu |. */
  const oK = [...new Set(coK.map((r) => sf.tokenValue(r, 'col.K').value))];
  const pl = oK.map((k) => fp.classifyDetailLines(k));
  check(`dự án thật: mỗi loại tối đa một dòng (${oK.length} ô K)`, pl.filter((ds) => { const k = ds.map((d) => d.kind).filter(Boolean); return new Set(k).size !== k.length; }).length, 0);
  check('dự án thật: dòng kích thước nào cũng có số đo / bản vẽ', pl.flat().filter((d) => d.kind === 'kichthuoc' && !/\d|draw|bản vẽ|width|thick/i.test(d.text)).map((d) => d.text), []);
  check('dự án thật: dòng hãng nào cũng có dấu |', pl.flat().filter((d) => d.kind === 'hang' && !/[|ǀ]/.test(d.text)).map((d) => d.text), []);
  const coKT = pl.filter((ds) => ds.some((d) => d.kind === 'kichthuoc')).length;
  check(`dự án thật: nhận ra kích thước ở hầu hết ô K (${coKT}/${oK.length})`, coKT >= oK.length * 0.9, true);
} else {
  console.log('(bỏ qua phần dự án thật: không có trên máy)');
}

console.log(`${pass}/${pass + fail} dat`);
if (fail) process.exit(1);
