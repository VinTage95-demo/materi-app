/*
 * Đọc **hình dạng** mẫu SPEC bằng nhãn, không gõ toạ độ (user 20/10:
 * "tool hoá thao tác các macro trên excel này tích hợp vào App TiMat").
 *
 * Macro `SUBMIT_SPEC` neo bằng hằng số: `BLOCK_START = 5`, và trong khối thì
 * `B+1` là Chủng loại, `F+1` là Mã số, `B+2` Số hiệu, `B+3` Kích thước, `B+4`
 * Hoàn thiện, `B+5` Nhà cung cấp, `B+10` Vị trí.
 *
 * Bài này canh một điều: **Ti-MAT suy ra đúng bấy nhiêu con số từ nhãn**, chứ
 * không chép chúng. Suy ra được thì mẫu đổi một dòng cũng không gãy — và đó là
 * chuyện có thật: file SPEC anh Vinh xuất ra có khối cao **13**, trong khi hằng
 * số trong macro nói 14.
 *
 *   node tools/smoke-spec-template.mjs
 */
import { existsSync, readFileSync } from 'node:fs';
import { installDom, arrayBufferOf } from './node-env.mjs';
import { readSpecTemplate, measureBlockHeight, readGroupSheet, imageAnchors, measureImageAnchors } from '../src/specTemplate.js';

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

const o = (rows) => rows.map((r) => r || []);

/* Mẫu dựng đúng hình thật: tiêu đề ở dòng 1, đầu trang 2–3, khối mở ở dòng 5. */
const MAU = o([
  ['ĐẶC ĐIỂM KỸ THUẬT VẬT LIỆU HOÀN THIỆN'],
  ['DỰ ÁN:', '', '', '', 'PHÁT HÀNH :', ''],
  ['ID :', '', '', '', 'PHIÊN BẢN :', ''],
  [],
  [],                                  // dòng 5 (chỉ số 4): tên nhóm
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
const sheets = [
  { name: 'Bia', rows: [[]] },
  { name: 'BiaLot', rows: [[]] },
  { name: 'GhiChu', rows: [[]] },
  { name: 'MASTER_TEMPLATE', rows: MAU },
  { name: 'tblVendor', rows: [[]] },
];

const tpl = readSpecTemplate(sheets);
const A = 0;
const B = 1;
const E = 4;
const F = 5;

/* ---------------------------------------- 1. tiêu đề KHÔNG được nhận là nhãn */
check('dòng mở khối suy ra đúng bằng hằng số BLOCK_START của macro', tpl.blockStart, 4);
/* `BLOCK_HEIGHT = BLOCK_END - BLOCK_START + 1 = 18 - 5 + 1`. */
check('chiều cao khối suy từ nhãn cuối đúng bằng BLOCK_HEIGHT của macro', tpl.blockHeight, 14);
check('tiêu đề dài ở dòng 1 không bị nhận là nhãn "Hoàn thiện"',
  tpl.fields.filter((f) => f.key === 'finish').map((f) => f.offset), [4]);

/* --------------------------- 2. suy ra đúng từng con số macro gõ cứng */
const at = (key) => tpl.fields.find((f) => f.key === key);
check('Chủng loại  ← B+1', [at('kind').valueCol, at('kind').offset], [B, 1]);
check('Mã số       ← F+1', [at('code').valueCol, at('code').offset], [F, 1]);
check('Số hiệu     ← B+2', [at('model').valueCol, at('model').offset], [B, 2]);
check('Kích thước  ← B+3', [at('size').valueCol, at('size').offset], [B, 3]);
check('Hoàn thiện  ← B+4', [at('finish').valueCol, at('finish').offset], [B, 4]);
check('Nhà cung cấp← B+5', [at('supplier').valueCol, at('supplier').offset], [B, 5]);
check('Vị trí      ← B+10', [at('position').valueCol, at('position').offset], [B, 10]);
check('Ghi chú     ← B+13', [at('note').valueCol, at('note').offset], [B, 13]);
check('nhãn Mã số nằm ở cột E, không phải A', at('code').labelCol, E);
check('"MÃ SỐ" không ăn mất "SỐ HIỆU"', [at('code').offset, at('model').offset], [1, 2]);

/* ------------------------------------------------- 3. đầu trang và sheet khác */
check('đầu trang đọc được bốn ô', tpl.head.map((h) => `${h.key}@${h.row + 1}`).sort(),
  ['id@3', 'issued@2', 'project@2', 'revision@3']);
check('nhận ra sheet bìa và bảng nhà cung cấp', [tpl.cover, tpl.vendor], ['BiaLot', 'tblVendor']);
check('"ID :" không khớp lung tung theo chuỗi con', tpl.head.filter((h) => h.key === 'id').length, 1);

/* ------------------------------------- 4. chiều cao khối **đo**, không đoán */
const khoi = (ten, so, cao) => {
  const rows = [];
  for (let i = 0; i < so; i += 1) {
    const base = 4 + i * cao;
    rows[base] = [ten];
    rows[base + 1] = ['CHỦNG LOẠI :', `loại ${i + 1}`, '', '', 'MÃ SỐ', `ST-0${i + 1}`];
    rows[base + 2] = ['SỐ HIỆU:', `hiệu ${i + 1}`];
    rows[base + 5] = ['NHÀ CUNG CẤP :', 'HOÀNG DIỆU'];
    rows[base + 10] = ['VỊ TRÍ', `chỗ ${i + 1}`];
  }
  return { name: ten, rows: o(rows) };
};

const ba = khoi('ĐÁ (ST)', 3, 13);
check('đo được khối cao 13 — đúng như file SPEC thật, khác hằng số 14 trong macro',
  measureBlockHeight(ba, tpl).height, 13);
check('tìm đúng chỗ mở của ba khối', measureBlockHeight(ba, tpl).starts, [4, 17, 30]);

const mot = khoi('GƯƠNG (MI)', 1, 13);
check('một khối thì không đo được, lui về số đoán của mẫu',
  measureBlockHeight(mot, tpl).height, tpl.blockHeight);

/* ------------------------------------------------- 4a. khung vẽ bằng viền */
const VIEN = 'C:/Users/Admin/OneDrive/Desktop/SPEC/SPEC_TEMPLATE.xlsx';
if (existsSync(VIEN)) {
  const x2 = await import('../src/xlsx.js');
  const bk = await x2.readWorkbook(arrayBufferOf(readFileSync(VIEN)), 'mau.xlsx', { lazyImages: true });
  const t2 = readSpecTemplate(bk.sheets);
  const L = (c) => { let n = c; let s = ''; while (n >= 0) { s = String.fromCharCode(65 + (n % 26)) + s; n = Math.floor(n / 26) - 1; } return s; };
  check('đọc được khung mẫu vẽ bằng viền; khung lớn nhất là chỗ dán ảnh',
    t2.boxes.slice(0, 1).map((h) => `${L(h.left)}${h.top + 1}:${L(h.right)}${h.bottom + 1}`), ['C7:F15']);
  check('khung ngoài bề ngang của khối (cột G, H) không được tính',
    t2.boxes.some((h) => h.right > 5), false);
  /* Bốn khung thật của mẫu. Hạ ngưỡng xuống ô lẻ là danh sách này phình ra. */
  check('đếm đúng số khung, không nhận ô lẻ làm khung',
    t2.boxes.map((h) => `${L(h.left)}${h.top + 1}:${L(h.right)}${h.bottom + 1}`),
    ['C7:F15', 'A5:F5', 'A17:F17', 'B16:F16']);
  const neoChinh = imageAnchors(t2).find((a) => a.slot === 'main');
  check('chỗ đổ ảnh chính lấy từ khung ấy, không phải toạ độ chép của macro',
    [neoChinh.doc, neoChinh.offset, neoChinh.col, neoChinh.box], ['khung viền của mẫu', 2, 2, { rows: 9, cols: 4 }]);
} else {
  console.log('(bỏ qua phần khung viền: không còn SPEC_TEMPLATE.xlsx ở Desktop)');
}

/* ------------------------------------------------------ 4b. ba chỗ neo ảnh */
check('neo ảnh: hai chỗ dưới suy từ nhãn GHI CHÚ, chỗ trên là toạ độ dự phòng',
  imageAnchors(tpl).map((a) => `${a.slot}@+${a.offset}.${a.col}·${a.doc}`),
  ['main@+3.1·mặc định', 'sub@+12.1·nhãn', 'note@+13.1·nhãn']);
check('suy ra đúng IMG_SUB_ROW=17 và NOTE_ROW=18 của macro (khối mở ở dòng 5)',
  imageAnchors(tpl).filter((a) => a.doc === 'nhãn').map((a) => tpl.blockStart + a.offset + 1), [17, 18]);

/* ------------------------------------------------------- 5. đọc ngược ra bản ghi */
const doc = readGroupSheet(ba, tpl);
check('đọc ngược ra đủ ba vật liệu', doc.length, 3);
check('vật liệu thứ hai đọc đúng từng ô',
  [doc[1].group, doc[1].kind, doc[1].code, doc[1].model, doc[1].supplier, doc[1].position],
  ['ĐÁ (ST)', 'loại 2', 'ST-02', 'hiệu 2', 'HOÀNG DIỆU', 'chỗ 2']);

/* ------------------------------ 6. file SPEC thật, nếu còn trên máy anh Vinh */
const THAT = 'C:/Users/Admin/OneDrive/Desktop/SPEC/SPEC_8205_Nam Long_Mizuki_CCTM1_260727_REV00.xlsx';
if (existsSync(THAT)) {
  const x = await import('../src/xlsx.js');
  const book = await x.readWorkbook(arrayBufferOf(readFileSync(THAT)), 'spec.xlsx', { lazyImages: true });
  const that = readSpecTemplate(book.sheets);
  check('file thật: khối cũng mở ở dòng 5', that.blockStart, 4);
  check('file thật: suy ra cùng bộ offset', ['kind', 'code', 'model', 'size', 'finish', 'supplier', 'position']
    .map((k) => that.fields.find((f) => f.key === k)?.offset), [1, 1, 2, 3, 4, 5, 10]);
  const bo = new Set([that.blockSheet, that.cover, that.vendor, 'Bia', 'GhiChu', 'DA']);
  const nhom = book.sheets.filter((s) => !bo.has(s.name) && measureBlockHeight(s, that).starts.length);
  const tong = nhom.reduce((n, s) => n + measureBlockHeight(s, that).starts.length, 0);
  check('file thật: đọc ngược ra 27 sheet nhóm, 102 vật liệu', [nhom.length, tong], [27, 102]);
  const nhieu = nhom.filter((s) => measureBlockHeight(s, that).starts.length >= 2);
  check('file thật: mọi sheet nhiều khối đều cao 13',
    [...new Set(nhieu.map((s) => measureBlockHeight(s, that).height))], [13]);

  /*
   * Neo ảnh đo trên file thật: lệch **3 dòng** so với đầu khối — đúng
   * `IMG_MAIN_ROW = 8` của macro — nhưng ở **cột D (3)**, không phải cột B mà
   * macro trong `Master UPdate.xlsm` đang ghi. Cùng một dấu hiệu với chuyện
   * khối cao 13 chứ không phải 14: file này do một bản macro khác xuất ra.
   * Nên Ti-MAT đo, chứ không chép hằng số.
   */
  const nhieuAnh = nhom.filter((s) => (s.images || []).length >= 4)
    .sort((a, b) => b.images.length - a.images.length)[0];
  if (nhieuAnh) {
    const neo = measureImageAnchors(nhieuAnh, that);
    check('file thật: chỗ đổ ảnh chính đo được là lệch 3 dòng, cột D',
      [neo[0].offset, neo[0].col], [3, 3]);
    check('file thật: chỗ ảnh chính chiếm đa số, không phải ngẫu nhiên',
      neo[0].n >= Math.ceil((nhieuAnh.images.length * 2) / 3), true);
  } else {
    console.log('(bỏ qua phần đo neo ảnh: không sheet nào đủ 4 ảnh)');
  }
} else {
  console.log('(bỏ qua phần file SPEC thật: không còn ở Desktop)');
}

console.log(`${pass}/${pass + fail} dat`);
if (fail) process.exit(1);
