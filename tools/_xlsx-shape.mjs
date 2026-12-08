// Soi hình dạng một file .xlsx: sheet nào, bao nhiêu dòng/cột, ô nào có chữ.
import { readFileSync } from 'node:fs';
import { installDom, arrayBufferOf } from './node-env.mjs';

installDom();
const x = await import('../src/xlsx.js');

const path = process.argv[2];
const only = process.argv[3];
const book = await x.readWorkbook(arrayBufferOf(readFileSync(path)), path.split(/[\\/]/).pop(), { lazyImages: true });
const L = (i) => { let n = i; let o = ''; while (n >= 0) { o = String.fromCharCode(65 + (n % 26)) + o; n = Math.floor(n / 26) - 1; } return o; };

console.log(`${path.split(/[\\/]/).pop()}`);
book.sheets.forEach((s) => {
  const cot = Math.max(0, ...s.rows.map((r) => (r || []).length));
  const anh = (s.images || []).length;
  console.log(`\n── sheet "${s.name}" · ${s.rows.length} dòng × ${cot} cột · ${anh} ảnh · ${(s.merges || []).length} ô gộp`);
  if (only && !new RegExp(only, 'i').test(s.name)) return;
  s.rows.forEach((row, r) => {
    const co = (row || []).map((v, c) => [c, String(v ?? '').replace(/\s+/g, ' ').trim()]).filter(([, v]) => v);
    if (!co.length) return;
    console.log(`  ${String(r + 1).padStart(3)} | ${co.map(([c, v]) => `${L(c)}=${v.slice(0, 46)}`).join('  ')}`);
  });
  if ((s.merges || []).length) {
    console.log(`  ô gộp: ${(s.merges || []).slice(0, 16).map((m) => `${L(m.startCol)}${m.startRow + 1}:${L(m.endCol)}${m.endRow + 1}`).join(' ')}`);
  }
});
