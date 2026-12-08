// Đoán lại phân nhóm cột trên một file Tracking thật, in ra bảng gán.
import { readFileSync } from 'node:fs';
import { installDom, arrayBufferOf } from './node-env.mjs';

installDom();
const x = await import('../src/xlsx.js');
const t = await import('../src/tracking.js');

const path = process.argv[2];
const book = await x.readWorkbook(arrayBufferOf(readFileSync(path)), path.split(/[\\/]/).pop(), { lazyImages: true });
const sheet = book.sheets.find((s) => /material spec/i.test(s.name)) || x.pickDataSheet(book.sheets);
const hr = x.guessHeaderRow(sheet.rows);
const columns = x.sheetColumns(sheet.rows, hr, sheet.images);
const zones = t.guessZones(sheet.rows, hr, columns, x.headerColours(sheet, hr), x.bannersAbove(sheet, hr));
const mapping = t.guessZoneMapping(columns, zones, sheet.rows, hr);

const L = (i) => { let n = i; let o = ''; while (n >= 0) { o = String.fromCharCode(65 + (n % 26)) + o; n = Math.floor(n / 26) - 1; } return o; };
console.log(`sheet "${sheet.name}" · tiêu đề dòng ${hr + 1} · ${columns.length} cột`);
console.log('zones:', JSON.stringify(zones), '\n');
t.ZONES.forEach(({ key, label }) => {
  const f = mapping[key] || {};
  const noi = Object.entries(f).map(([k, v]) => `${k}=${L(v)}`).join(' ');
  console.log(`  ${label.padEnd(10)} ${noi || '(trống)'}`);
});
console.log('\ncột chưa ai nhận:');
const taken = new Set(Object.values(mapping).flatMap((f) => Object.values(f || {})).map(Number));
columns.forEach((c) => {
  if (taken.has(c.index) || c.blank) return;
  console.log(`  ${L(c.index)} = ${String(c.label || '').replace(/\s+/g, ' ').trim().slice(0, 44)}`);
});
