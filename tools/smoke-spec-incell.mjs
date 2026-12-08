// Ảnh spec gốc (khung "Phương án theo hợp đồng") phải đặt TRONG ô A20 — Place in Cell (1.2.9).
import { readFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { installDom, arrayBufferOf } from './node-env.mjs';

installDom();
/* Node không có bộ giải ảnh: kích thước giả 1×1 là đủ cho việc đặt ảnh. */
globalThis.createImageBitmap = async () => ({ width: 1, height: 1, close() {} });
const src = (p) => import(pathToFileURL(`${process.cwd()}/src/${p}`).href);
const { buildMatWorkbook } = await src('matExport.js');
const JSZip = (await import('jszip')).default;

let pass = 0;
let fail = 0;
const ok = (cond, label, detail = '') => {
  if (cond) { pass += 1; console.log(`OK   ${label}`); } else { fail += 1; console.log(`FAIL ${label}${detail ? ` — ${detail}` : ''}`); }
};

const FORM = 'C:/Users/Admin/Downloads/OneDrive_2026-08-22/260822_MATERIAL_TONG HOP THONG TIN VAT LIEU/MAT FORM MASTER/8412_SAMR_MAT FORM.xlsx';
if (!existsSync(FORM)) { console.log('BO QUA: thieu form MAT 8412'); process.exit(0); }

/* PNG 1×1 hợp lệ. */
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const record = {
  key: 'SA-TEST', code: 'SA-TEST', item: 'Thử', location: '', no: '1', section: '',
  contract: { details: 'Type: Laminate', manufacturer: 'An Cường', images: [], fields: {} },
  proposal: { details: 'Type: Laminate', manufacturer: 'An Cường', images: [], fields: {} },
  review: {}, cells: [], sourceRow: 9,
};
const res = await buildMatWorkbook(arrayBufferOf(readFileSync(FORM)), {
  records: [record],
  specCrops: { 'SA-TEST': { name: 'spec-goc-SA-TEST.png', ext: 'png', blob: new Blob([png], { type: 'image/png' }) } },
});
const zip = await JSZip.loadAsync(await res.blob.arrayBuffer());
const sheet = Object.keys(zip.files).find((p) => /worksheets\/timat1\.xml$/.test(p));
const xml = await zip.file(sheet).async('string');
const a20 = /<c r="A20"[^>]*>/.exec(xml)?.[0] || '';
ok(/vm="\d+"/.test(a20), 'A20 mang anh trong o (vm=…)', a20);
const drawingPath = Object.keys(zip.files).find((p) => /drawings\/timat1\.xml$/.test(p));
const drawing = drawingPath ? await zip.file(drawingPath).async('string') : '';
ok(!/spec-goc-SA-TEST/.test(drawing), 'khong con anh noi cho spec goc', drawing.slice(0, 200));
ok(!!zip.file('xl/richData/rdrichvalue.xml') && !!zip.file('xl/metadata.xml'), 'co richData + metadata cho anh trong o');

console.log(`\n${pass}/${pass + fail} dat`);
process.exit(fail ? 1 : 0);
