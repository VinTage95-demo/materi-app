/*
 * Bàn nối Excel A → Excel B.
 *
 * Phần đầu là bảng dựng tay, chạy ở mọi máy. Phần sau chạy trên hồ sơ thật nếu
 * còn trên máy: so **từng khối** với file do macro xuất, và mở lại file vừa ghi.
 * Phép kiểm quan trọng nhất là số 3: dây trên bàn phải làm đổi file. Đó chính là
 * lỗi đã sống nhiều tháng — bộ đổ không đọc dây.
 */
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { installDom, arrayBufferOf } from './node-env.mjs';

installDom();
/* Node không có createImageBitmap; kích thước ảnh không ảnh hưởng các phép kiểm ở đây. */
globalThis.createImageBitmap = globalThis.createImageBitmap || (async () => ({ width: 800, height: 600, close() {} }));
const x = await import('../src/xlsx.js');
const st = await import('../src/specTemplate.js');
const sp = await import('../src/specPlan.js');
const sm = await import('../src/specMap.js');
const sw = await import('../src/specWrite.js');

let pass = 0;
let fail = 0;
const check = (label, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) pass += 1;
  else { fail += 1; console.log(`SAI  ${label}\n     got=${JSON.stringify(got)}\n     want=${JSON.stringify(want)}`); }
};

/* ------------------------------------------------ bảng dựng tay, hình master */
const HANG = [
  [], [], [], [], [],
  ['MSDA', 'TÊN DỰ ÁN'],
  ['7000', 'Dự án thử'],
  ['No. Số TT', 'Code Mã VL', 'TTT ĐỀ XUẤT', 'Column1', 'Column2', 'HÌNH ẢNH', 'HÌNH ẢNH', 'TẦNG', 'TẦNG', 'TẦNG', 'SỐ LẦN TRÌNH', 'NOTE'],
  ['', '', 'Description Mô tả', 'Hoàn Thiện', 'Thông tin kỹ thuật', 'Images Hình Ảnh Mẫu', 'Note', 'KHU VỰC', '', '', '', 'NOTE'],
  ['3', '5', '', '', '', '', '', 'KHU VỰC', 'PHÒNG A', 'PHÒNG B', 'ĐỢT 1', 'NOTE'],
  ['Column1', 'Column2', 'Column3', 'Column4', 'Column5', 'Column6', 'Column7', 'Column8', 'Column9', 'Column10', 'Column11', 'Column12'],
  ['GẠCH (TL)'],
  ['', 'TL-01', 'GẠCH LÁT', 'Bóng', '600x600', '', 'chữ ghi chú', 'SẢNH', 'X', '', 'X', ''],
  ['', 'TL-02', 'GẠCH ỐP', 'Mờ', '300x600', '', '', 'WC', '', 'X', '', 'ghi tay'],
  ['SƠN (PT)'],
  ['', 'PT-01', 'SƠN NƯỚC', '', '', '', '', 'TRẦN', 'X', 'X', '', ''],
];
const anh = (row, col) => ({ row, col, name: `a${row}.png`, inCell: false });
const SHEET = { name: 'TRACKING', rows: HANG, images: [anh(12, 5), anh(13, 5), anh(15, 5)], merges: [] };

const MAU_HANG = [];
MAU_HANG[0] = ['ĐẶC ĐIỂM KỸ THUẬT VẬT LIỆU HOÀN THIỆN'];
MAU_HANG[1] = ['DỰ ÁN:', '', '', '', 'PHÁT HÀNH :'];
MAU_HANG[2] = ['ID :', '', '', '', 'PHIÊN BẢN :'];
MAU_HANG[5] = ['CHỦNG LOẠI :', '', '', '', 'MÃ SỐ'];
MAU_HANG[6] = ['SỐ HIỆU:'];
MAU_HANG[7] = ['KÍCH THƯỚC:'];
MAU_HANG[8] = ['HOÀN THIỆN :'];
MAU_HANG[9] = ['NHÀ CUNG CẤP :'];
MAU_HANG[10] = ['TEL:', '0'];
MAU_HANG[11] = ['XUẤT XỨ :'];
MAU_HANG[12] = ['VỊ TRÍ'];
MAU_HANG[13] = ['GHI CHÚ:'];
for (let i = 0; i < 14; i += 1) MAU_HANG[i] ||= [];
const MAU_SHEET = { name: 'MASTER_TEMPLATE', rows: MAU_HANG, formulas: new Set(['10:1']), borders: new Map(), hiddenRows: new Set() };
const template = st.readSpecTemplate([MAU_SHEET]);
const ban = (links, extra = {}) => {
  const source = sm.readSourceFields(SHEET);
  const targets = sm.readTargetFields(template);
  const { live, orphan } = sm.resolveLinks(links, source, targets);
  const map = sm.planMap(live);
  const plan = sp.buildSpecPlan({
    sheet: SHEET, template, shape: source.shape, map, project: sm.projectOf(map), ...extra,
  });
  return { source, targets, plan, map, live, orphan };
};
const oCua = (plan, code, to) => plan.groups.flatMap((g) => g.items).find((i) => i.code === code)?.writes.find((w) => w.to === to)?.value;

/* --- 1. Đọc Excel A --- */
const src = sm.readSourceFields(SHEET);
const ten = src.fields.map((f) => f.label);
check('tiêu đề hai dòng: lấy dòng dưới làm tên, dòng trên làm băng-rôn',
  [ten.includes('Description Mô tả'), src.fields.find((f) => f.label === 'Description Mô tả').banner], [true, 'TTT ĐỀ XUẤT']);
check('không có trường nào tên ColumnN', ten.filter((t) => /^column/i.test(t)), []);
check('dữ liệu bắt đầu ở dòng nhóm đầu tiên, không phải "tiêu đề + 4" cố định', [src.headerRow, src.dataFrom], [7, 11]);
check('đếm vật liệu và nhóm', [src.itemCount, src.groupCount], [3, 2]);
check('cột ảnh nhận ra nhờ có ảnh thật', src.fields.find((f) => f.col === 5).kind, 'image');
check('cột vừa ảnh vừa chữ không bị xếp thành chữ thuần', src.fields.find((f) => f.col === 6).kind, 'text');
check('cột phòng gộp thành một trường, không thành hai trường riêng',
  [src.fields.some((f) => f.label === 'PHÒNG A'), src.fields.filter((f) => f.kind === 'marks').length], [false, 1]);
check('ĐỢT 1 không phải phòng: khác băng-rôn với cột khu vực', src.shape.positions.map((p) => p.name), ['PHÒNG A', 'PHÒNG B']);
check('một chữ X ở cột ĐỢT không chui vào VỊ TRÍ', sp.positionsOf(HANG[12], src.shape), 'SẢNH_PHÒNG A');
check('ô thông tin dự án trên bảng thành trường riêng', src.cells.map((c) => [c.label, c.value]), [['MSDA', '7000'], ['TÊN DỰ ÁN', 'Dự án thử']]);

const motDong = {
  name: 'S',
  images: [],
  rows: [['Mã vật liệu', 'Nhóm', 'Tên hàng'], ['A-1', 'Gỗ', 'Ván sàn'], ['A-2', 'Đá', 'Đá hoa'], ['A-3', 'Gỗ', 'Gỗ thông']],
};
const md = sm.readSourceFields(motDong);
check('Tracking một dòng tiêu đề: không nuốt vật liệu đầu', [md.headerRow, md.dataFrom, md.itemCount], [0, 1, 3]);
check('tiêu đề trùng tên vẫn ra hai trường phân biệt', (() => {
  const s = sm.readSourceFields({ name: 'S', images: [], rows: [['Code', 'Ghi chú', 'Ghi chú'], ['A', 'x', 'y']] });
  return s.fields.filter((f) => f.label === 'Ghi chú').map((f) => f.key);
})(), ['c:ghi chu', 'c:ghi chu#2']);

/* --- 2. Đọc Excel B --- */
const tgt = sm.readTargetFields(template);
check('giữ đúng chữ in trên mẫu', tgt.find((t) => t.key === 'kind').label, 'CHỦNG LOẠI');
check('ô công thức hiện nhưng khoá', tgt.find((t) => t.key === 'tel').kind, 'auto');
check('nhãn mẫu tự thêm vẫn lên bàn', tgt.find((t) => t.key === 'x:xuat xu')?.label, 'XUẤT XỨ');
check('dòng lớn nhất không dính vào cột giá trị', tgt.find((t) => t.key === 'code').cell, 'F6');

/* --- 3. Dây quyết định file: lỗi đã sống nhiều tháng --- */
const goc = sm.autoLinks(src, tgt);
const a = ban(goc);
check('gợi ý ban đầu nối được chủng loại', oCua(a.plan, 'TL-01', 'kind'), 'GẠCH LÁT');
check('gợi ý ban đầu nối được kích thước', oCua(a.plan, 'TL-01', 'size'), '600x600');
const doi = goc.filter((l) => l.to !== 'finish').concat([{ from: 'c:khu vuc', to: 'finish' }]);
check('nối lại dây thì ô đích đổi theo', oCua(ban(doi).plan, 'TL-01', 'finish'), 'SẢNH');
check('cắt dây thì ô đích trống', oCua(ban(goc.filter((l) => l.to !== 'size')).plan, 'TL-01', 'size'), undefined);
check('ghép hai cột vào một ô: mỗi cột một dòng, đúng thứ tự nối',
  oCua(ban(goc.filter((l) => l.to !== 'finish').concat([{ from: 'c:khu vuc', to: 'finish' }, { from: 'c:hoan thien', to: 'finish' }])).plan, 'TL-01', 'finish'), 'SẢNH\nBóng');
check('nhãn mẫu tự thêm nhận được dây', oCua(ban([...goc, { from: 'c:hoan thien', to: 'x:xuat xu' }]).plan, 'TL-02', 'x:xuat xu'), 'Mờ');
check('đổi dây ảnh: ảnh chính lấy từ cột khác',
  ban(goc.filter((l) => l.to !== 'img:main').concat([{ from: 'c:note', to: 'img:main' }])).plan.groups[0].items[0].images.length, 0);
check('nhóm theo cột khi nối cột vào Tên nhóm', (() => {
  const noiNhom = goc.filter((l) => l.to !== 'group').concat([{ from: 'c:khu vuc', to: 'group' }]);
  return ban(noiNhom).plan.groups.map((g) => g.name);
})(), ['SẢNH', 'WC', 'TRẦN']);

/* --- 4. Dây lưu theo chữ tiêu đề: REV mới chèn cột thì không lệch --- */
const chenCot = {
  ...SHEET,
  rows: HANG.map((r) => (r.length > 2 ? [r[0], r[1], 'CỘT MỚI', ...r.slice(2)] : r)),
  images: SHEET.images.map((i) => ({ ...i, col: i.col + 1 })),
};
const s2 = sm.readSourceFields(chenCot);
const r2 = sm.resolveLinks(goc, s2, tgt);
const p2 = sp.buildSpecPlan({ sheet: chenCot, template, shape: s2.shape, map: sm.planMap(r2.live), project: {} });
check('chèn cột vào giữa: dây vẫn đúng cột, không dây nào mồ côi', [oCua(p2, 'TL-01', 'size'), r2.orphan.length], ['600x600', 0]);
const doiTen = { ...SHEET, rows: HANG.map((r, i) => (i === 8 ? r.map((v) => (v === 'Hoàn Thiện' ? 'Xử lý bề mặt' : v)) : r)) };
const r3 = sm.resolveLinks(goc, sm.readSourceFields(doiTen), tgt);
check('tiêu đề đổi tên: dây thành mồ côi và **nói ra**, không tự trỏ sang cột khác',
  r3.orphan.map((o) => [o.to, o.why]), [['finish', 'cột nguồn không còn trong file']]);

/* --- 5. Không cho nối sai --- */
const f = (k) => src.all.find((i) => i.key === k);
const t = (k) => tgt.find((i) => i.key === k);
check('cột chữ không vào ô ảnh', sm.canLink(f('c:hoan thien'), t('img:main')).ok, false);
check('cột ảnh không vào ô chữ', sm.canLink(f('c:images hinh anh mau'), t('kind')).ok, false);
check('ô tự tra không nhận dây', sm.canLink(f('c:hoan thien'), t('tel')).ok, false);
check('ô đầu trang không nhận cột dữ liệu', sm.canLink(f('c:hoan thien'), t('head:project')).ok, false);
check('cột ảnh vào được ô Ghi chú (ảnh hoặc chữ)', sm.canLink(f('c:images hinh anh mau'), t('note')).ok, true);

/* --- 6. "Tự nối" không đè lên quyết định của người dùng --- */
const tay = [{ from: 'c:hoan thien', to: 'kind' }];
const them = sm.autoLinks(src, tgt, tay);
check('tự nối giữ nguyên dây tay', them.some((l) => l.to === 'kind'), false);
check('tự nối không dùng lại cột đã nối tay', them.some((l) => l.from === 'c:hoan thien'), false);
check('tự nối không đè cả ô đầu trang đã nối tay',
  sm.autoLinks(src, tgt, [{ from: 'o:msda', to: 'head:issued' }]).some((l) => l.to === 'head:issued'), false);

/* --- 7. Đường mặc định vẫn y như trước khi có bàn --- */
const macDinh = sp.buildSpecPlan({ sheet: SHEET, template, project: {} });
check('không truyền map thì vẫn dựng đủ', [macDinh.items, oCua(macDinh, 'PT-01', 'kind')], [3, 'SƠN NƯỚC']);

/* --- 8. Phần bộ ghi không cần file --- */
const XLK = '<c r="B11" s="7"><f>_xlfn.XLOOKUP(B10,tblVendor!A:A,tblVendor!D:D,"")</f><v>0</v></c>';
const NCC = [['NHÀ CUNG CẤP', 'x', 'y', 'TEL'], ['NHÀ THỬ A', '', '', '0900']];
check('điền giá trị XLOOKUP, không phân biệt hoa thường',
  sw.fillLookups(XLK, NCC, new Map([['B10', 'nhà thử a']])), '<c r="B11" s="7" t="str"><f>_xlfn.XLOOKUP(B10,tblVendor!A:A,tblVendor!D:D,"")</f><v>0900</v></c>');
check('không có trong bảng thì rỗng, không phải 0',
  sw.fillLookups(XLK, NCC, new Map([['B10', 'KHÔNG CÓ']])).includes('<v></v>'), true);
check('ô nhà cung cấp trống thì để nguyên công thức', sw.fillLookups(XLK, NCC, new Map()), XLK);
check('bỏ dấu "đang chọn" và tên VBA của bản sao',
  sw.freshSheetXml('<sheetPr codeName="Sheet1"><a/></sheetPr><sheetView showGridLines="0" tabSelected="1" view="x"/>'),
  '<sheetPr><a/></sheetPr><sheetView showGridLines="0" view="x"/>');
check('tên sheet có nháy đơn vẫn ra công thức hợp lệ', sw.quoteSheetName("BÀ ROI'S & CO"), "'BÀ ROI&apos;&apos;S &amp; CO'");
const dong = [...Array(14).keys()].map((offset) => ({ offset, height: 15, hidden: offset >= 11 }));
check('in: hết ở dòng hiện cuối, ngắt sau mỗi 2 khối',
  sw.pageLayout(dong, { blockStart: 4, blockHeight: 14, count: 5 }), { lastRow: 71, breaks: [29, 57], perPage: 2 });
check('in: khối có ảnh phụ 300pt thì một khối một trang',
  sw.pageLayout(dong.map((d) => ({ ...d, hidden: false, height: d.offset === 12 ? 300 : 15 })), { blockStart: 4, blockHeight: 14, count: 3 }).breaks, [18, 32]);

/* ------------------------------------------------------- hồ sơ thật, nếu còn */
const GOC = 'C:/Users/Admin/OneDrive/Desktop/SPEC';
/* Tên hồ sơ không ghi vào mã: tìm theo số dự án, giá trị đối chiếu đọc từ chính các file ấy. */
const macroFile = existsSync(GOC) ? readdirSync(GOC).find((f) => /^SPEC_8205_.*_260727_REV00\.xlsx$/.test(f)) : null;
const THAT = {
  tracking: `${GOC}/8205_CCTM1.xlsm`,
  mau: `${GOC}/MASTER TRACKING - VLHT/SPEC_TEMPLATE.xlsx`,
  macro: `${GOC}/${macroFile}`,
};
if (macroFile && Object.values(THAT).every((p) => existsSync(p))) {
  const mo = (p) => x.readWorkbook(arrayBufferOf(readFileSync(p)), p.split('/').pop(), { lazyImages: true });
  const [tBook, mBook, macro] = [await mo(THAT.tracking), await mo(THAT.mau), await mo(THAT.macro)];
  const sheet = tBook.sheets.find((s) => /^tracking$/i.test(s.name));
  const tpl = st.readSpecTemplate(mBook.sheets);
  const source = sm.readSourceFields(sheet);
  const targets = sm.readTargetFields(tpl);
  const { live, orphan } = sm.resolveLinks(sm.autoLinks(source, targets), source, targets);
  const map = sm.planMap(live);
  const plan = sp.buildSpecPlan({
    sheet, template: tpl, shape: source.shape, map, project: sm.projectOf(map),
  });
  check('8205: 27 nhóm, 102 vật liệu, không dây mồ côi', [plan.groups.length, plan.items, orphan.length], [27, 102, 0]);
  const tenDuAn = String(sheet.rows[6][1]).trim();
  check('8205: đầu trang đọc từ ô dự án', [map.head.id, map.head.project], ['8205', tenDuAn]);
  {
    /* Ảnh chính không được đè lên ô có chữ của chính khối ấy (MÃ SỐ ở E6:F6). */
    const neo = st.imageAnchors(tpl).find((a) => a.slot === 'main');
    const rows = mBook.sheets.find((s) => s.name === tpl.blockSheet).rows;
    const bi = [];
    for (let r = 0; r < neo.box.rows; r += 1) {
      for (let c = 0; c < neo.box.cols; c += 1) {
        const v = String(rows[tpl.blockStart + neo.offset + r]?.[neo.col + c] ?? '').trim();
        if (v) bi.push(v);
      }
    }
    check('8205: khung ảnh chính không che ô chữ nào', bi, []);
  }
  check('8205: 11 dòng VỊ TRÍ không tên không hiện thành trường',
    source.fields.filter((fi) => /^vi tri$/i.test(fi.label.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd'))).length, 0);

  /* So với macro THEO THỨ TỰ từng khối, trên từng nhãn. */
  const NGOAI = /^(bia|bialot|ghichu|master_template|tblvendor|da)$/i;
  const khoiMacro = macro.sheets.filter((s) => !NGOAI.test(s.name)).flatMap((s) => st.readGroupSheet(s, tpl).map((k) => ({ ...k, sheet: s.name })));
  const khoiMoi = plan.groups.flatMap((g) => g.items.map((it) => {
    const v = { sheet: g.name, code: it.code };
    it.writes.forEach((w) => { if (w.to) v[w.to] = String(w.value).trim(); });
    return v;
  }));
  check('8205: đúng 102 khối như macro, cùng thứ tự', khoiMacro.map((k) => k.code), khoiMoi.map((k) => k.code));
  const rut = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
  const lech = {};
  khoiMoi.forEach((k, i) => {
    ['kind', 'model', 'size', 'finish', 'supplier', 'position'].forEach((truong) => {
      const so = truong === 'position'
        ? [rut(khoiMacro[i]?.[truong]).replace(/\s+_/g, '_'), rut(k[truong]).replace(/\s+_/g, '_')]
        : [rut(khoiMacro[i]?.[truong]), rut(k[truong])];
      if (so[0] !== so[1]) lech[truong] = (lech[truong] || 0) + 1;
    });
  });
  check('8205: 102 khối × 6 nhãn khớp macro từng chữ', lech, {});

  const imageAt = (() => {
    const m = new Map((sheet.images || []).map((i) => [`${i.row}.${i.col}`, i]));
    return (r, c) => m.get(`${r}.${c}`) || null;
  })();
  const nho = {
    ...plan,
    groups: plan.groups.filter((g) => /\((LA|AW)\)/.test(g.name)),
  };
  nho.items = nho.groups.reduce((n, g) => n + g.items.length, 0);
  const { buffer, report } = await sw.writeSpecWorkbook(arrayBufferOf(readFileSync(THAT.mau)), { plan: nho, template: tpl, imageAt });
  /* Mẫu và cả file macro vốn mang sẵn 18 lỗi ở sheet Bia; phép đúng là ghi xong không thêm lỗi. */
  const { checkWorkbookZip } = await import('../src/xlsxCheck.js');
  const JSZipGoc = (await import('jszip')).default;
  const sanCo = await checkWorkbookZip(await JSZipGoc.loadAsync(arrayBufferOf(readFileSync(THAT.mau))));
  check('8205: ghi xong không thêm lỗi cấu trúc nào so với mẫu', report.problems.filter((v) => !sanCo.includes(v)), []);

  const require = createRequire(import.meta.url);
  const JSZip = require('jszip');
  const z = await JSZip.loadAsync(buffer);
  const wbx = await z.file('xl/workbook.xml').async('string');
  const relx = await z.file('xl/_rels/workbook.xml.rels').async('string');
  const rid = Object.fromEntries([...relx.matchAll(/<Relationship\b[^>]*>/g)].map(([tag]) => [/Id="([^"]+)"/.exec(tag)[1], /Target="([^"]+)"/.exec(tag)[1]]));
  const ds = [...wbx.matchAll(/<sheet\b[^>]*>/g)].map(([tag]) => ({
    ten: /name="([^"]*)"/.exec(tag)[1], state: /state="([^"]*)"/.exec(tag)?.[1] || '', duong: `xl/${rid[/r:id="([^"]+)"/.exec(tag)[1]].replace(/^\/?xl\//, '')}`,
  }));
  const xml = async (d) => z.file(d.duong).async('string');
  let dangChon = 0;
  for (const d of ds) if (/tabSelected="1"/.test(await xml(d))) dangChon += 1;
  check('file: đúng một sheet được chọn, không rơi vào chế độ [Group]', dangChon, 1);
  check('file: mở ra ở tờ bìa', [/activeTab=/.test(wbx), /tabSelected="1"/.test(await xml(ds[0]))], [false, true]);
  check('file: mẫu ẩn hẳn', ds.find((d) => d.ten === 'MASTER_TEMPLATE').state, 'veryHidden');
  check('file: buộc Excel tính lại khi mở', /<calcPr[^>]*fullCalcOnLoad="1"/.test(wbx), true);

  const la = ds.find((d) => /\(LA\)/.test(d.ten));
  const lax = await xml(la);
  const nhom = nho.groups.find((g) => /\(LA\)/.test(g.name));
  const oB = (ref) => new RegExp(`<c r="${ref}"[^>]*>(.*?)</c>`, 's').exec(lax)?.[1] || '';
  /* Giá trị mong đợi tra thẳng từ bảng nhà cung cấp của mẫu, theo ô nhà cung cấp vừa ghi. */
  const ncc = /<t[^>]*>([^<]*)<\/t>/.exec(oB('B10'))?.[1] || '';
  const hangNcc = tpl.vendorRows.find((r) => String(r[0] ?? '').trim() === ncc);
  check('file: TEL không còn là 0', [!!hangNcc, oB('B11').includes(`<v>${hangNcc?.[3]}</v>`), /<v>0<\/v>/.test(oB('B11'))], [true, true, false]);
  check('file: EMAIL ra đúng nhà cung cấp', oB('B12').includes(`<v>${hangNcc?.[4]}</v>`), true);
  check('file: công thức vẫn còn, ô tự tra không bị đè', /XLOOKUP\(B10/.test(oB('B11')), true);
  check('file: khối sau tra theo nhà cung cấp của chính nó', /XLOOKUP\(B24/.test(oB('B25')), true);
  const so = nhom.items.length;
  const ten2 = la.ten.replace(/&amp;/g, '&');
  check('file: vùng in hết khối cuối', wbx.includes(`'${ten2}'!$A$1:$F$${4 + (so - 1) * 14 + 11}`), true);
  check('file: lặp tiêu đề in', wbx.includes(`'${ten2}'!$1:$4`), true);
  check('file: ngắt trang sau mỗi 2 khối', [...lax.matchAll(/<brk id="(\d+)"/g)].length, Math.floor((so - 1) / 2));
  check('file: thứ tự phần tử đúng chuẩn (drawing trước legacyDrawingHF)',
    (() => { const a1 = lax.indexOf('<drawing '); const b1 = lax.indexOf('<legacyDrawingHF'); return a1 > 0 && b1 > a1; })(), true);
  check('file: rowBreaks đứng trước drawing', lax.indexOf('<rowBreaks') < lax.indexOf('<drawing '), true);

  const lai = await x.readWorkbook(buffer, 'vua-ghi.xlsx', { lazyImages: true });
  const lot = lai.sheets.find((s) => s.name === 'BiaLot');
  check('file: bìa lót có tên dự án và mã dự án', [lot.rows[7][1], lot.rows[8][1]], [tenDuAn, '8205']);
} else {
  console.log('(bỏ qua phần hồ sơ thật: không còn trên máy)');
}

console.log(`${pass}/${pass + fail} dat`);
if (fail) process.exit(1);
