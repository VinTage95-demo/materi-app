// Đọc mẫu SPEC và đọc ngược một file SPEC thật, để xem bản mô tả có hiểu đúng không.
import { readFileSync } from 'node:fs';
import { installDom, arrayBufferOf } from './node-env.mjs';

installDom();
const x = await import('../src/xlsx.js');
const { readSpecTemplate, measureBlockHeight, readGroupSheet } = await import('../src/specTemplate.js');

const path = process.argv[2];
const book = await x.readWorkbook(arrayBufferOf(readFileSync(path)), path.split(/[\\/]/).pop(), { lazyImages: true });
const tpl = readSpecTemplate(book.sheets);
const L = (i) => { let n = i; let o = ''; while (n >= 0) { o = String.fromCharCode(65 + (n % 26)) + o; n = Math.floor(n / 26) - 1; } return o; };

console.log(`mẫu: sheet khối "${tpl.blockSheet}" · khối mở ở dòng ${tpl.blockStart + 1} · cao (đoán) ${tpl.blockHeight}`);
console.log(`bìa: ${tpl.cover || '—'} · bảng NCC: ${tpl.vendor || '—'} · ${tpl.sheetsKept.length} sheet`);
console.log('\ntrường đọc ra từ nhãn:');
tpl.fields.forEach((f) => console.log(`  +${String(f.offset).padStart(2)}  ${f.label.padEnd(20)} nhãn ${L(f.labelCol)} → giá trị ${L(f.valueCol)}`));
console.log('\nđầu trang:');
tpl.head.forEach((h) => console.log(`  dòng ${h.row + 1}  ${h.key.padEnd(10)} → ${L(h.valueCol)}`));

/* Các sheet nhóm = sheet không phải mẫu/bìa/bảng NCC và có nhãn khối. */
const bo = new Set([tpl.blockSheet, tpl.cover, tpl.vendor, 'Bia', 'GhiChu', 'DA'].filter(Boolean));
const nhom = book.sheets.filter((s) => !bo.has(s.name) && measureBlockHeight(s, tpl).starts.length);
if (!nhom.length) { console.log('\n(file này chưa có sheet nhóm nào — đây là mẫu trắng)'); process.exit(0); }

console.log(`\n${nhom.length} sheet nhóm:`);
let tong = 0;
const caoKhac = new Set();
nhom.forEach((s) => {
  const { height, starts } = measureBlockHeight(s, tpl);
  caoKhac.add(height);
  tong += starts.length;
  console.log(`  ${s.name.padEnd(34)} ${String(starts.length).padStart(3)} vật liệu · khối cao ${height} · mở ở ${starts.map((v) => v + 1).join(',')}`);
});
console.log(`\ntổng ${tong} vật liệu · chiều cao khối gặp được: ${[...caoKhac].join(', ')}`);

const mau = nhom.find((s) => measureBlockHeight(s, tpl).starts.length >= 2) || nhom[0];
console.log(`\n── đọc ngược "${mau.name}"`);
readGroupSheet(mau, tpl).slice(0, 3).forEach((item) => {
  console.log(`  khối dòng ${item.blockStart + 1} · nhóm "${item.group}"`);
  Object.entries(item).forEach(([k, v]) => {
    if (k === 'blockStart' || k === 'group') return;
    console.log(`     ${k.padEnd(10)} ${String(v).slice(0, 58)}`);
  });
});
