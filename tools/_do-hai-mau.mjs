// So hai mẫu SPEC (VLHT vs FUR): khác nhau đúng những gì?
import { readFileSync } from 'node:fs';
import { installDom, arrayBufferOf } from './node-env.mjs';
import { readSpecTemplate } from '../src/specTemplate.js';

installDom();
const x = await import('../src/xlsx.js');

const doc = async (path) => {
  const book = await x.readWorkbook(arrayBufferOf(readFileSync(path)), path.split(/[\\/]/).pop(), { lazyImages: true });
  return { book, tpl: readSpecTemplate(book.sheets) };
};

const A = await doc('C:/Users/Admin/OneDrive/Desktop/SPEC/MASTER TRACKING - VLHT/SPEC_TEMPLATE.xlsx');
const B = await doc('C:/Users/Admin/OneDrive/Desktop/SPEC/MASTER FUR/SPEC_TEMPLATE.xlsx');

for (const [ten, d] of [['VLHT', A], ['FUR ', B]]) {
  console.log(`${ten} · sheets: ${d.book.sheets.map((s) => s.name).join(', ')}`);
  console.log(`${ten} · khối mở dòng ${d.tpl.blockStart + 1}, cao ${d.tpl.blockHeight}, ${d.tpl.fields.length} nhãn`);
  console.log(`${ten} · ${d.tpl.fields.map((f) => `${f.label}@+${f.offset}`).join('  ')}`);
}

const key = (t) => t.fields.map((f) => `${f.key}@+${f.offset}.${f.valueCol}`);
const ka = new Set(key(A.tpl));
const kb = new Set(key(B.tpl));
console.log(`\nchỉ VLHT có: ${[...ka].filter((v) => !kb.has(v)).join(', ') || '(không)'}`);
console.log(`chỉ FUR  có: ${[...kb].filter((v) => !ka.has(v)).join(', ') || '(không)'}`);

// Soi thẳng sheet khối, dòng nào khác dòng nào.
const sa = A.book.sheets.find((s) => s.name === A.tpl.blockSheet);
const sb = B.book.sheets.find((s) => s.name === B.tpl.blockSheet);
const cut = (r) => (r || []).map((v) => String(v ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean).join(' | ');
const cao = Math.max(sa.rows.length, sb.rows.length);
console.log('\n── dòng nào lệch trên sheet khối:');
let lech = 0;
for (let r = 0; r < cao; r += 1) {
  const a = cut(sa.rows[r]);
  const b = cut(sb.rows[r]);
  if (a === b) continue;
  lech += 1;
  console.log(`  dòng ${String(r + 1).padStart(3)} | VLHT: ${a || '(trống)'}\n           | FUR : ${b || '(trống)'}`);
}
console.log(`  tổng ${lech} dòng lệch · số dòng: VLHT ${sa.rows.length}, FUR ${sb.rows.length}`);
console.log(`  ảnh nhúng: VLHT ${sa.images?.length || 0}, FUR ${sb.images?.length || 0}`);
