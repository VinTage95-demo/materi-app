// Đo từng dòng form trên **cả 24 vật liệu** của 8443, theo motip chuẩn.
import { readFileSync } from 'node:fs';
import { installDom, arrayBufferOf } from './node-env.mjs';

installDom();
const x = await import('../src/xlsx.js');
const { namedValue, headline } = await import('../src/matForm.js');
const { TRANSFORMS, autoFieldValue } = await import('../src/canvas/graph.js');

const path = process.argv[2];
const book = await x.readWorkbook(arrayBufferOf(readFileSync(path)), path.split(/[\\/]/).pop(), { lazyImages: true });
const sheet = book.sheets.find((s) => /material spec/i.test(s.name)) || x.pickDataSheet(book.sheets);
const hr = 7;
const CODE = 1;
const BLOCK = 10;   // cột K — THÔNG TIN ĐỆ TRÌNH

const rows = [];
for (let r = hr + 1; r < sheet.rows.length; r += 1) {
  const code = String(sheet.rows[r]?.[CODE] ?? '').trim();
  const block = String(sheet.rows[r]?.[BLOCK] ?? '').trim();
  if (code && block) rows.push({ code, block });
}
console.log(`${rows.length} vật liệu có khối mô tả\n`);

const cut = (v, n = 52) => {
  const one = String(v ?? '').replace(/\s+/g, ' ').trim();
  return one.length > n ? `${one.slice(0, n - 1)}…` : one;
};

const FIELDS = ['brand', 'origin', 'manufacturer', 'supplier', 'model', 'size', 'technical'];
const dem = Object.fromEntries(FIELDS.map((f) => [f, 0]));
rows.forEach(({ code, block }) => {
  const got = FIELDS.map((f) => {
    const v = autoFieldValue(block, `${f}|proposal`);
    if (String(v).trim()) dem[f] += 1;
    return v;
  });
  if (process.argv[3] === '-v') {
    console.log(`== ${code}`);
    FIELDS.forEach((f, i) => console.log(`   ${f.padEnd(13)} ${cut(got[i], 70)}`));
  }
});

console.log('\nsố mã ra được chữ / tổng:');
FIELDS.forEach((f) => console.log(`  ${f.padEnd(14)} ${dem[f]}/${rows.length}`));

/* So hai cách đọc dòng Kích thước trên dữ liệu thật. */
console.log('\nKích thước — sizes vs named:');
let khac = 0;
rows.forEach(({ code, block }) => {
  const a = TRANSFORMS.sizes.run(block);
  const b = namedValue(block, ['kich thuoc', 'quy cach', 'dimension']);
  if (String(a).trim() !== String(b).trim()) {
    khac += 1;
    if (khac <= 4) console.log(`  ${code}\n     sizes: ${cut(a, 80)}\n     named: ${cut(b, 80)}`);
  }
});
console.log(`  khác nhau ở ${khac}/${rows.length} mã`);

console.log('\nDòng tên sản phẩm nhận được:',
  rows.filter((r) => headline(r.block)).length, '/', rows.length);
