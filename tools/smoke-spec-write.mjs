/*
 * Ghi kế hoạch ra file SPEC, rồi **đọc lại chính file vừa ghi** và so với kế
 * hoạch. Vòng khép kín này là phép thử thật nhất: nếu đọc ngược ra đúng từng ô
 * thì bộ ghi đã đặt đúng chỗ, chứ không phải chỉ "không báo lỗi".
 *
 *   node tools/smoke-spec-write.mjs
 */
import { existsSync, readFileSync } from 'node:fs';
import { installDom, arrayBufferOf } from './node-env.mjs';
import { readSpecTemplate, measureBlockHeight, readGroupSheet } from '../src/specTemplate.js';
import { readTrackingShape, buildSpecPlan } from '../src/specPlan.js';
import { blockRowsOf, shiftRowXml, repeatBlock, writeSpecWorkbook } from '../src/specWrite.js';

installDom();

/*
 * Node không có `createImageBitmap`. Các bài kiểm khác trong repo cắm tạm ảnh
 * 1×1; ở đây đọc **kích thước thật** từ đầu tệp — PNG ở khối `IHDR`, JPEG ở
 * marker `SOFn` — vì bộ ghi dùng đúng con số ấy để co ảnh cho vừa ô, và ảnh
 * 1×1 thì phép co không kiểm được gì.
 */
globalThis.createImageBitmap = globalThis.createImageBitmap || (async (blob) => {
  const b = new Uint8Array(await blob.arrayBuffer());
  const u16 = (i) => (b[i] << 8) | b[i + 1];
  if (b[0] === 0x89 && b[1] === 0x50) {
    const u32 = (i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
    return { width: u32(16), height: u32(20), close() {} };
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    for (let i = 2; i < b.length - 9;) {
      if (b[i] !== 0xff) { i += 1; continue; }
      const m = b[i + 1];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
        return { width: u16(i + 7), height: u16(i + 5), close() {} };
      }
      i += 2 + u16(i + 2);
    }
  }
  throw new Error('không đọc được kích thước ảnh');
});

let pass = 0;
let fail = 0;
const check = (name, got, want) => {
  const a = JSON.stringify(got);
  const b = JSON.stringify(want);
  if (a === b) { pass += 1; return; }
  fail += 1;
  console.log(`SAI  ${name}\n     got=${a}\n     want=${b}`);
};

/* ------------------------------------------------- 1. dịch dòng, kể cả công thức */
const DONG = '<row r="11" spans="1:9" ht="15" customHeight="1"><c r="A11" s="7" t="s"><v>5</v></c>'
  + '<c r="B11" s="8"><f>_xlfn.XLOOKUP(B10,tblVendor!A:A,tblVendor!D:D,"")</f><v>x</v></c></row>';
const dich = shiftRowXml(DONG, 13);
check('dịch số dòng của <row>', /<row r="(\d+)"/.exec(dich)[1], '24');
check('dịch ref của từng <c>', [...dich.matchAll(/<c r="([A-Z]+\d+)"/g)].map((m) => m[1]), ['A24', 'B24']);
check('dịch ref **bên trong công thức** — nếu không, mọi khối tra cùng một NCC',
  /<f>(.*?)<\/f>/.exec(dich)[1], '_xlfn.XLOOKUP(B23,tblVendor!A:A,tblVendor!D:D,"")');
check('không dịch ref của sheet khác, và giữ nguyên spans',
  [/tblVendor!A:A/.test(dich), /spans="1:9"/.test(dich)], [true, true]);
check('ref neo dòng bằng $ thì không dịch',
  /<f>(.*?)<\/f>/.exec(shiftRowXml('<row r="5"><c r="B5"><f>SUM(B$3:B4)</f></c></row>', 10))[1],
  'SUM(B$3:B14)');
check('delta 0 thì trả về y nguyên', shiftRowXml(DONG, 0), DONG);

/* ----------------------------------------------- 2. nhân khối, giữ cờ ẩn và chiều cao */
const MAU_XML = '<?xml version="1.0"?><worksheet><dimension ref="A1:I8"/><sheetData>'
  + '<row r="1" ht="20" customHeight="1"><c r="A1" t="s"><v>0</v></c></row>'
  + '<row r="2" ht="15" customHeight="1"><c r="B2"/></row>'
  + '<row r="3" ht="15" customHeight="1"><c r="A3" t="s"><v>1</v></c><c r="B3"/></row>'
  + '<row r="4" ht="300" hidden="1" customHeight="1"><c r="B4" s="95"/></row>'
  + '<row r="5" ht="12.75" hidden="1"><c r="B5"/></row>'
  + '</sheetData></worksheet>';
const BAT_DAU = 1;
const CAO = 4;

check('đọc ra dòng nào trong khối bị ẩn — chỗ hình phụ 300pt của VLHT',
  blockRowsOf(MAU_XML, BAT_DAU, CAO).map((r) => `+${r.offset}:${r.height}${r.hidden ? ' ẩn' : ''}`),
  ['+0:15', '+1:15', '+2:300 ẩn', '+3:12.75 ẩn']);

const ba = repeatBlock(MAU_XML, { blockStart: BAT_DAU, blockHeight: CAO, count: 3 });
check('ba khối mở đúng chỗ', [...ba.matchAll(/<row r="(\d+)"/g)].map((m) => Number(m[1])),
  [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
check('chiều cao dòng theo nguyên khối sang cả ba bản',
  [...ba.matchAll(/<row r="\d+" ht="([\d.]+)"/g)].map((m) => m[1]),
  ['20', '15', '15', '300', '12.75', '15', '15', '300', '12.75', '15', '15', '300', '12.75']);
check('cờ ẩn cũng theo nguyên khối — mẫu nào vào thì ra như mẫu ấy',
  (ba.match(/hidden="1"/g) || []).length, 6);
check('dòng trên khối không bị nhân', (ba.match(/<row r="1"/g) || []).length, 1);
check('<dimension> nới theo số dòng thật', /<dimension ref="([^"]*)"/.exec(ba)[1], 'A1:I13');
check('một vật liệu thì khối không nhân thêm',
  [...repeatBlock(MAU_XML, { blockStart: BAT_DAU, blockHeight: CAO, count: 1 }).matchAll(/<row r="(\d+)"/g)]
    .map((m) => Number(m[1])), [1, 2, 3, 4, 5]);

/* ------------------------------- 3. ghi thật ra file, rồi đọc lại file vừa ghi */
const MAU = 'C:/Users/Admin/OneDrive/Desktop/SPEC/MASTER TRACKING - VLHT/SPEC_TEMPLATE.xlsx';
const NGUON = 'C:/Users/Admin/OneDrive/Desktop/SPEC/8205_CCTM1.xlsm';

if (existsSync(MAU) && existsSync(NGUON)) {
  const x = await import('../src/xlsx.js');
  const mauBook = await x.readWorkbook(arrayBufferOf(readFileSync(MAU)), 'mau.xlsx', { lazyImages: true });
  const nguonBook = await x.readWorkbook(arrayBufferOf(readFileSync(NGUON)), 'nguon.xlsm', { lazyImages: true });
  const tracking = nguonBook.sheets.find((s) => /^tracking$/i.test(s.name));
  const tpl = readSpecTemplate(mauBook.sheets);
  const shape = readTrackingShape(tracking);

  /* Chọn nhóm theo bộ **FUR**, vì chỉ bộ ấy mới mở cả chỗ ảnh phụ để mà soi. */
  const day = buildSpecPlan({
    sheet: tracking,
    template: tpl,
    shape,
    kieu: 'fur',
    project: { id: String(tracking.rows[6]?.[0] ?? ''), name: String(tracking.rows[6]?.[1] ?? ''), revision: 'REV00' },
  });
  check('mẫu khai chiều cao khối bằng hằng số của macro', [day.blockHeight, day.heightFrom], [14, 'mẫu đoán']);
  check('kiểu xuất do người dùng chọn thì thắng đề nghị của mẫu', [day.kieu, day.kieuFrom], ['fur', 'người dùng chọn']);

  /*
   * Chọn nhóm để ghi thử: phải có **cả hai loại hình**. Ba nhóm đầu của dự án
   * này không có tấm hình nổi nào — lấy đầu danh sách là kiểm hụt đúng cái
   * đang cần kiểm.
   */
  const co = (g, loai) => g.items.some((i) => i.images.some((a) => a.kind === loai));
  const chon = [
    day.groups.find((g) => co(g, 'nổi') && co(g, 'trong ô')),
    day.groups.find((g) => co(g, 'trong ô') && !co(g, 'nổi')),
    day.groups.find((g) => g.items.length >= 3),
  ].filter((g, i, all) => g && all.indexOf(g) === i);
  check('tìm được nhóm đủ hai loại hình để ghi thử', chon.length >= 2, true);

  const plan = { ...day, groups: chon, items: chon.reduce((n, g) => n + g.items.length, 0) };
  const anhTheoO = new Map(tracking.images.map((i) => [`${i.row}.${i.col}`, i]));
  const { buffer, report } = await writeSpecWorkbook(arrayBufferOf(readFileSync(MAU)), {
    plan,
    template: tpl,
    imageAt: (row, col) => anhTheoO.get(`${row}.${col}`) || null,
  });
  console.log(`  ghi thử ${chon.length} nhóm (${chon.map((g) => `${g.name}:${g.items.length}`).join(', ')})`
    + ` · ${report.cells} ô · ${report.imagesFloat} hình nổi · ${report.imagesInCell} hình trong ô`);

  check('ghi đủ sheet và vật liệu của kế hoạch',
    [report.sheets, report.items], [plan.groups.length, plan.items]);
  /* Khối cao 14 nên dòng 18 (GHI CHÚ) nằm trong khối; ba dòng 16–18 đều ẩn. */
  check('mẫu VLHT ẩn sẵn ba dòng cuối khối, trong đó có chỗ hình phụ cao 300pt',
    tpl.hiddenOffsets, [11, 12, 13]);
  /*
   * Đang ghi bộ FUR, nên dòng ảnh phụ (lệch 12) phải mở ra; hai dòng ẩn còn
   * lại là ý của người làm mẫu, Ti-MAT không đụng tới.
   */
  check('ghi bộ FUR: mở đúng dòng ảnh phụ, hai dòng ẩn kia giữ nguyên',
    report.hiddenRows, [11, 13]);
  check('ghi được cả hai loại hình', [report.imagesFloat > 0, report.imagesInCell > 0], [true, true]);

  /*
   * Chỉ Excel quan tâm `calcChain.xml`, nên đọc lại bằng xlsx.js không bắt
   * được. Soát thẳng cái gói: chuỗi tính cũ phải đi, và không được để lại một
   * liên kết treo nào — Excel từ chối cả file vì đúng một liên kết treo.
   */
  const goi = await (await import("jszip")).default.loadAsync(buffer);

  /*
   * Ảnh phải **lấp khung** mẫu vẽ, không co về một ô.
   *
   * Trước khi đo theo viền, chỗ đổ ảnh chính neo vào đúng một ô `B8` cao 15pt,
   * nên mọi tấm ảnh bị co xuống **14×14 px** — vào file thì nặng nguyên, mà mở
   * ra gần như không thấy gì. Đo lại trên hồ sơ 8205: 270×270 px.
   */
  const coAnh = [];
  for (const ten of Object.keys(goi.files).filter((f) => /^xl\/drawings\/drawing\d+\.xml$/.test(f))) {
    // eslint-disable-next-line no-await-in-loop
    const d = await goi.file(ten).async('string');
    [...d.matchAll(/<xdr:ext cx="(\d+)" cy="(\d+)"/g)].forEach((m) => coAnh.push([Math.round(Number(m[1]) / 9525), Math.round(Number(m[2]) / 9525)]));
  }
  check('có ảnh nổi được ghi ra để mà đo', coAnh.length > 0, true);
  check('mỗi tấm đều lớn hơn một ô — tức đang lấp khung, không co về 14×14 px',
    coAnh.every(([w, h]) => w >= 100 && h >= 100), true);
  check('chuỗi tính cũ của mẫu bị gỡ', Object.keys(goi.files).includes('xl/calcChain.xml'), false);
  /*
   * Mẫu VLHT, mẫu FUR **và** file do chính macro xuất ra đều mang sẵn 18 lỗi
   * cấu trúc giống nhau (`Bia` có ô A12 nằm trong `<row r="11">`). Excel vẫn
   * mở được, nên không phải lỗi chí tử, và cũng không phải việc của bộ ghi.
   * Phép kiểm đúng là: ghi xong **không thêm** lỗi nào.
   */
  const JSZipMod = (await import('jszip')).default;
  const { checkWorkbookZip } = await import('../src/xlsxCheck.js');
  const sanCoCua = await checkWorkbookZip(await JSZipMod.loadAsync(arrayBufferOf(readFileSync(MAU))));
  check('ghi xong không thêm lỗi cấu trúc nào so với mẫu',
    report.problems.filter((p) => !sanCoCua.includes(p)), []);
  check('liên kết trỏ tới chuỗi tính đã bị dọn', report.deadRels >= 1, true);

  /* ------------------------------------- 3b. hai bộ VLHT / FUR, đo bằng byte */
  const { guessKieu } = await import('../src/specTemplate.js');
  check('mẫu VLHT tự khai đúng bộ của nó qua cờ ẩn dòng',
    guessKieu(tpl).kieu, 'vlht');
  check('dòng ảnh phụ của mẫu này đang bị ẩn',
    tpl.hiddenOffsets.includes(tpl.fields.find((f) => f.key === 'note').offset - 1), true);

  const hai = {};
  for (const kieu of ['vlht', 'fur']) {
    const p = { ...day, groups: chon, items: chon.reduce((n, g) => n + g.items.length, 0) };
    const k = buildSpecPlan({ sheet: tracking, template: tpl, shape, kieu });
    const g2 = k.groups.filter((g) => chon.some((c) => c.name === g.name));
    const pk = { ...k, groups: g2, items: g2.reduce((n, g) => n + g.items.length, 0) };
    // eslint-disable-next-line no-await-in-loop
    const r = await writeSpecWorkbook(arrayBufferOf(readFileSync(MAU)), {
      plan: pk, template: tpl, imageAt: (row, col) => anhTheoO.get(`${row}.${col}`) || null,
    });
    hai[kieu] = { ...r.report, size: r.buffer.byteLength, p };
  }
  console.log(`  VLHT: ${hai.vlht.imagesFloat} nổi + ${hai.vlht.imagesInCell} trong ô`
    + ` · ${(hai.vlht.imageBytes / 1048576).toFixed(1)}MB ảnh · file ${(hai.vlht.size / 1048576).toFixed(1)}MB`
    + ` || FUR: ${hai.fur.imagesFloat} nổi + ${hai.fur.imagesInCell} trong ô`
    + ` · ${(hai.fur.imageBytes / 1048576).toFixed(1)}MB ảnh · file ${(hai.fur.size / 1048576).toFixed(1)}MB`);

  check('bộ VLHT không đổ một tấm ảnh phụ nào', hai.vlht.imagesInCell, 0);
  check('bộ VLHT nói rõ nó đang bỏ chỗ nào', hai.vlht.slotsBo, ['sub']);
  check('bộ FUR có đổ ảnh phụ', hai.fur.imagesInCell > 0, true);
  check('hai bộ ghi y hệt nhau phần chữ — chỉ khác ảnh',
    [hai.vlht.cells, hai.vlht.items, hai.vlht.sheets],
    [hai.fur.cells, hai.fur.items, hai.fur.sheets]);
  check('bộ VLHT nhẹ hơn hẳn vì không mang ảnh phụ',
    hai.vlht.imageBytes < hai.fur.imageBytes && hai.vlht.size < hai.fur.size, true);
  /*
   * Mẫu VLHT ẩn sẵn dòng ảnh phụ. Chọn bộ FUR trên chính mẫu ấy thì dòng phải
   * được mở, nếu không ảnh đổ vào chỗ vô hình: file nặng thêm mà không thấy gì.
   */
  check('chọn FUR trên mẫu VLHT thì dòng ảnh phụ được mở ra',
    [hai.vlht.rowsOpened, hai.fur.rowsOpened.length], [[], 1]);

  /* ----- đọc lại chính file vừa ghi ----- */
  const lai = await x.readWorkbook(buffer, 'vua-ghi.xlsx', { lazyImages: true });
  check('file mở lại được, giữ sheet cũ của mẫu và có thêm sheet nhóm',
    lai.sheets.length, mauBook.sheets.length + plan.groups.length);

  const tplLai = readSpecTemplate(lai.sheets);
  check('đọc lại: mẫu vẫn nguyên hình dạng cũ',
    [tplLai.blockStart, tplLai.fields.length], [tpl.blockStart, tpl.fields.length]);

  plan.groups.forEach((g) => {
    const s = lai.sheets.find((v) => v.name === g.name);
    if (!s) { fail += 1; console.log(`SAI  không thấy sheet "${g.name}" trong file vừa ghi`); return; }
    const doc = readGroupSheet(s, tplLai, plan.blockHeight);
    check(`đọc lại "${g.name}": đủ số vật liệu`, doc.length, g.items.length);
    const want = g.items.map((item) => {
      const o = {};
      item.writes.forEach((w) => { if (w.to) o[w.to] = String(w.value).trim(); });
      return o;
    });
    const got = doc.map((d, i) => Object.fromEntries(Object.keys(want[i] || {}).map((k) => [k, d[k] ?? null])));
    check(`đọc lại "${g.name}": từng ô đúng như kế hoạch`, got, want);
    check(`đọc lại "${g.name}": khối mở đúng chỗ`,
      measureBlockHeight(s, tplLai).starts, g.items.map((item) => item.blockStart));
  });

  /* ------------------------------- 3c. mẫu FUR thật: không cần nhánh mã riêng */
  const MAU_FUR = 'C:/Users/Admin/OneDrive/Desktop/SPEC/MASTER FUR/SPEC_TEMPLATE.xlsx';
  if (existsSync(MAU_FUR)) {
    const furBook = await x.readWorkbook(arrayBufferOf(readFileSync(MAU_FUR)), 'fur.xlsx', { lazyImages: true });
    const furTpl = readSpecTemplate(furBook.sheets);
    check('mẫu FUR tự khai đúng bộ của nó — dòng ảnh phụ để hiện',
      guessKieu(furTpl).kieu, 'fur');
    check('mẫu FUR không ẩn dòng nào trong khối', furTpl.hiddenOffsets, []);
    /* Hai mẫu phải ra **cùng** một bộ nhãn, cùng offset: khác biệt chỉ ở cờ ẩn. */
    check('mẫu FUR và mẫu VLHT có cùng bộ nhãn, cùng offset',
      furTpl.fields.map((f) => `${f.key}@${f.offset}.${f.valueCol}`),
      tpl.fields.map((f) => `${f.key}@${f.offset}.${f.valueCol}`));
    check('mẫu FUR cũng cao đúng 14 dòng', furTpl.blockHeight, tpl.blockHeight);

    const furPlan = buildSpecPlan({ sheet: tracking, template: furTpl, shape });
    const furChon = furPlan.groups.filter((g) => chon.some((c) => c.name === g.name));
    const pf = { ...furPlan, groups: furChon, items: furChon.reduce((n, g) => n + g.items.length, 0) };
    const furRa = await writeSpecWorkbook(arrayBufferOf(readFileSync(MAU_FUR)), {
      plan: pf, template: furTpl, imageAt: (row, col) => anhTheoO.get(`${row}.${col}`) || null,
    });
    check('ghi bằng mẫu FUR: không phải mở dòng nào, vì mẫu đã để hiện sẵn',
      [furRa.report.rowsOpened, furRa.report.hiddenRows], [[], []]);
    check('mẫu FUR đổ cả ảnh phụ mà không cần chọn tay',
      [furRa.report.kieu, furRa.report.imagesInCell > 0], ['fur', true]);
    check('cùng một đường mã: hai mẫu ghi y hệt nhau phần chữ',
      [furRa.report.cells, furRa.report.items], [hai.fur.cells, hai.fur.items]);
  } else {
    console.log('(bỏ qua phần mẫu FUR: không còn ở Desktop)');
  }

  const soAnh = plan.groups.reduce((n, g) => n + g.items.reduce((m, i) => m + i.images.length, 0), 0);
  const laiAnh = plan.groups.reduce((n, g) => n + (lai.sheets.find((v) => v.name === g.name)?.images?.length || 0), 0);
  check('đọc lại: số hình bằng số chỗ kế hoạch mở', laiAnh, soAnh);
} else {
  console.log('(bỏ qua phần ghi file thật: thiếu SPEC_TEMPLATE hoặc 8205_CCTM1)');
}

console.log(`${pass}/${pass + fail} dat`);
if (fail) process.exit(1);
