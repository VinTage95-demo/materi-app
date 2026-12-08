// Soi sheet TRACKING của master: đầu trang, tiêu đề, vài dòng nhóm/vật liệu.
import { readFileSync } from 'node:fs';
import { installDom, arrayBufferOf } from './node-env.mjs';

installDom();
const x = await import('../src/xlsx.js');

const path = process.argv[2];
const ten = process.argv[3] || 'TRACKING';
const book = await x.readWorkbook(arrayBufferOf(readFileSync(path)), path.split(/[\\/]/).pop(), { lazyImages: true });
const sheet = book.sheets.find((s) => s.name === ten) || book.sheets[0];
const L = (i) => { let n = i; let o = ''; while (n >= 0) { o = String.fromCharCode(65 + (n % 26)) + o; n = Math.floor(n / 26) - 1; } return o; };
const cut = (v, n = 34) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

console.log(`sheet "${sheet.name}" · ${sheet.rows.length} dòng · ${sheet.images?.length || 0} ảnh\n`);
console.log('── 11 dòng đầu (đầu trang + tiêu đề):');
for (let r = 0; r < 11; r += 1) {
  const co = (sheet.rows[r] || []).map((v, c) => [c, cut(v, 24)]).filter(([, v]) => v);
  if (co.length) console.log(`  ${String(r + 1).padStart(2)} | ${co.slice(0, 14).map(([c, v]) => `${L(c)}=${v}`).join('  ')}${co.length > 14 ? `  …+${co.length - 14}` : ''}`);
}

console.log('\n── vài dòng dữ liệu từ dòng 12:');
let hien = 0;
for (let r = 11; r < sheet.rows.length && hien < 8; r += 1) {
  const row = sheet.rows[r] || [];
  const a = cut(row[0], 28);
  const b = cut(row[1], 16);
  if (!a && !b) continue;
  hien += 1;
  const loai = a && !b ? 'NHÓM ' : b ? 'vật liệu' : '?';
  const x12 = [];
  for (let c = 11; c < Math.min(row.length, 124); c += 1) {
    if (String(row[c] ?? '').trim().toUpperCase() === 'X') x12.push(`${L(c)}=${cut((sheet.rows[9] || [])[c], 18)}`);
  }
  console.log(`  ${String(r + 1).padStart(4)} ${loai} A=${a.padEnd(28)} B=${b.padEnd(10)} C=${cut(row[2], 18).padEnd(18)} K=${cut(row[10], 14)}`);
  if (x12.length) console.log(`         X ở: ${x12.slice(0, 6).join(' · ')}${x12.length > 6 ? ` …+${x12.length - 6}` : ''}`);
}

console.log('\n── dòng 10 (tiêu đề vùng vị trí), cột 12 trở đi:');
const h = sheet.rows[9] || [];
const vt = [];
for (let c = 11; c < h.length; c += 1) { const v = cut(h[c], 20); if (v) vt.push(`${L(c)}=${v}`); }
console.log(`  ${vt.length} cột vị trí: ${vt.slice(0, 12).join(' · ')}${vt.length > 12 ? ` …+${vt.length - 12}` : ''}`);
