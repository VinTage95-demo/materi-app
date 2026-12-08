/*
 * Đối chiếu: kế hoạch Ti-MAT dựng từ TRACKING, so với file SPEC macro đã xuất.
 *
 *   node tools/_do-doi-chieu.mjs
 *
 * Đây là phép thử trung thực nhất — cùng một đầu vào, xem Ti-MAT có ra đúng
 * từng ô mà macro đã ghi hay không.
 */
import { readFileSync } from 'node:fs';
import { installDom, arrayBufferOf } from './node-env.mjs';
import { readSpecTemplate, measureBlockHeight } from '../src/specTemplate.js';
import { readTrackingShape, buildSpecPlan } from '../src/specPlan.js';

installDom();
const x = await import('../src/xlsx.js');

const NGUON = process.argv[2] || 'C:/Users/Admin/OneDrive/Desktop/SPEC/8205_CCTM1.xlsm';
const DICH = process.argv[3] || 'C:/Users/Admin/OneDrive/Desktop/SPEC/SPEC_8205_Nam Long_Mizuki_CCTM1_260727_REV00.xlsx';
const MAU = process.argv[4] || 'C:/Users/Admin/OneDrive/Desktop/SPEC/MASTER TRACKING - VLHT/SPEC_TEMPLATE.xlsx';

const doc = async (path) => {
  const t = Date.now();
  const book = await x.readWorkbook(arrayBufferOf(readFileSync(path)), path.split(/[\\/]/).pop(), { lazyImages: true });
  console.log(`đọc ${path.split(/[\\/]/).pop()} · ${book.sheets.length} sheet · ${((Date.now() - t) / 1000).toFixed(1)}s`);
  return book;
};

const nguon = await doc(NGUON);
const dich = await doc(DICH);
const mau = await doc(MAU);

const tracking = nguon.sheets.find((s) => /^tracking$/i.test(s.name)) || nguon.sheets[0];
/* Mẫu lấy từ `SPEC_TEMPLATE.xlsx` — đúng thứ macro dùng, chưa có sheet nhóm nào. */
const tpl = readSpecTemplate(mau.sheets);

/* Chiều cao khối: đo trên chính file đã xuất, sheet nào nhiều khối nhất. */
const doCao = dich.sheets.map((s) => measureBlockHeight(s, tpl))
  .filter((m) => m.starts.length >= 3).map((m) => m.height);
const cao = doCao.sort((a, b) => doCao.filter((v) => v === a).length - doCao.filter((v) => v === b).length).pop();
console.log(`\nmẫu đoán khối cao ${tpl.blockHeight}; đo trên file đã xuất: ${cao}`);

const shape = readTrackingShape(tracking);
console.log(`TRACKING "${tracking.name}" · ${tracking.rows.length} dòng · tiêu đề dòng ${shape.headerRow + 1} · dữ liệu từ dòng ${shape.dataFrom + 1}`);
console.log(`cột: ${Object.entries(shape.columns).map(([k, v]) => `${k}=${v}`).join(' ')} · ${shape.positions.length} cột vị trí`);

const plan = buildSpecPlan({
  sheet: tracking,
  template: tpl,
  shape,
  blockHeight: cao,
  project: { id: String(tracking.rows[6]?.[0] ?? ''), name: String(tracking.rows[6]?.[1] ?? '') },
});
console.log(`\nkế hoạch: ${plan.groups.length} nhóm · ${plan.items} vật liệu · bỏ qua ${plan.skipped.length}`);

/* ------------------------------------------------------------- so sheet */
const coSan = new Set([tpl.blockSheet, tpl.cover, tpl.vendor, 'Bia', 'GhiChu']);
const sheetDich = new Map(dich.sheets.filter((s) => !coSan.has(s.name)).map((s) => [s.name, s]));
const thieu = plan.groups.filter((g) => !sheetDich.has(g.name));
const them = [...sheetDich.keys()].filter((n) => !plan.groups.some((g) => g.name === n));
console.log(`sheet: kế hoạch ${plan.groups.length}, file có ${sheetDich.size}` +
  ` · kế hoạch dựng mà file không có: ${thieu.length ? thieu.map((g) => g.name).join(' | ') : 'không'}` +
  ` · file có mà kế hoạch không dựng: ${them.length ? them.join(' | ') : 'không'}`);

/* ------------------------------------------------------------- so từng ô */
const chuan = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
let khop = 0;
let lech = 0;
let trong = 0;
const viDu = [];
const theoTruong = new Map();

plan.groups.forEach((g) => {
  const s = sheetDich.get(g.name);
  if (!s) return;
  g.items.forEach((item) => {
    item.writes.forEach((w) => {
      if (!w.to) return;
      const that = chuan((s.rows[w.row] || [])[w.col]);
      const minh = chuan(w.value);
      const d = theoTruong.get(w.to) || { khop: 0, lech: 0 };
      if (that === minh) { khop += 1; d.khop += 1; } else if (!that) { trong += 1; d.lech += 1; } else {
        lech += 1; d.lech += 1;
        if (viDu.length < 12) viDu.push(`${g.name} · ${item.code} · ${w.to}\n      kế hoạch: ${minh.slice(0, 70)}\n      file thật: ${that.slice(0, 70)}`);
      }
      theoTruong.set(w.to, d);
    });
  });
});

const tong = khop + lech + trong;
console.log(`\nso ô: ${khop}/${tong} khớp (${((khop / tong) * 100).toFixed(1)}%) · ${lech} lệch · ${trong} file thật để trống`);
console.log(`theo trường: ${[...theoTruong.entries()].map(([k, v]) => `${k} ${v.khop}/${v.khop + v.lech}`).join('  ')}`);
if (viDu.length) console.log(`\nvài chỗ lệch:\n  - ${viDu.join('\n  - ')}`);

/* ----------------------------------------------------------- so phần ảnh */
let keHoachAnh = 0;
let fileAnh = 0;
const theoCho = new Map();
const lechAnh = [];
plan.groups.forEach((g) => {
  const s = sheetDich.get(g.name);
  if (!s) return;
  const so = g.items.reduce((n, item) => n + item.images.length, 0);
  keHoachAnh += so;
  const that = (s.images || []).length;
  fileAnh += that;
  g.items.forEach((item) => item.images.forEach((i) => {
    const k = `${i.slot} (${i.kind})`;
    theoCho.set(k, (theoCho.get(k) || 0) + 1);
  }));
  if (so !== that && lechAnh.length < 8) lechAnh.push(`${g.name}: kế hoạch ${so}, file ${that}`);
});
const noi = [...theoCho.entries()].filter(([k]) => k.includes('nổi')).reduce((n, [, v]) => n + v, 0);
console.log(`\nảnh: kế hoạch mở ${keHoachAnh} chỗ, file macro xuất ra ${fileAnh} hình` +
  ` · theo chỗ: ${[...theoCho.entries()].map(([k, v]) => `${k}=${v}`).join('  ')}`);
console.log(`  hình **nổi** kế hoạch mở ${noi} — macro chỉ thấy loại này, và file có đúng ${fileAnh}: ${noi === fileAnh ? 'KHỚP' : 'LỆCH'}`);
console.log(`  ${keHoachAnh - noi} hình còn lại là "hình trong ô": macro Excel không thấy, Ti-MAT đọc được`);
if (lechAnh.length) console.log(`  (nhóm lệch số ảnh, toàn bộ do hình trong ô):\n    ${lechAnh.join('\n    ')}`);
