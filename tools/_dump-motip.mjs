// Đọc nguyên văn khối mô tả của Tracking 8443 để thấy "motip chuẩn".
import { readFileSync } from 'node:fs';
import { installDom, arrayBufferOf } from './node-env.mjs';

installDom();
const x = await import('../src/xlsx.js');

const path = process.argv[2];
const book = await x.readWorkbook(arrayBufferOf(readFileSync(path)), path.split(/[\\/]/).pop(), { lazyImages: true });
console.log('sheet:', book.sheets.map((s) => `${s.name}(${s.rows.length})`).join(', '));

const sheet = book.sheets.find((s) => /material spec/i.test(s.name)) || book.sheets[0];
const hr = Number(process.argv[3] ?? 7);
const head = sheet.rows[hr] || [];
console.log(`\ntiêu đề dòng ${hr + 1}:`);
head.forEach((h, i) => { if (String(h ?? '').trim()) console.log(`  ${String.fromCharCode(65 + i)} (${i}) = ${String(h).replace(/\s+/g, ' ').trim()}`); });

const cols = (process.argv[4] || 'E,K').split(',').map((c) => c.trim().toUpperCase().charCodeAt(0) - 65);
const want = Number(process.argv[5] ?? 3);
const skip = Number(process.argv[6] ?? 0);
let bo = 0;
let shown = 0;
for (let r = hr + 1; r < sheet.rows.length && shown < want; r += 1) {
  const row = sheet.rows[r] || [];
  if (!cols.some((c) => String(row[c] ?? '').trim())) continue;
  if (bo < skip) { bo += 1; continue; }
  shown += 1;
  console.log(`\n================ dòng ${r + 1} · mã "${String(row[1] ?? '').trim()}"`);
  cols.forEach((c) => {
    const text = String(row[c] ?? '');
    if (!text.trim()) return;
    console.log(`--- cột ${String.fromCharCode(65 + c)} (${String(head[c] ?? '').replace(/\s+/g, ' ').trim()}):`);
    text.split(/\r?\n/).forEach((line, i) => console.log(`   ${String(i + 1).padStart(2)} | ${line}`));
  });
}
