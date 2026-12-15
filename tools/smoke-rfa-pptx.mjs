// Kiểm bộ xuất RFA dạng PowerPoint trên form mẫu thật (tools/fixtures/rfa-mau.pptx).
//   node tools/smoke-rfa-pptx.mjs [form.pptx] [--out file.pptx]
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { installDom, arrayBufferOf } from './node-env.mjs';

installDom();
const args = process.argv.slice(2);
const outAt = args.indexOf('--out');
const OUT = outAt >= 0 ? args[outAt + 1] : '';
const FORM = args.find((a, i) => !a.startsWith('--') && i !== outAt + 1) || 'tools/fixtures/rfa-mau.pptx';
/* File mẫu là form thật của dự án (có tên chủ đầu tư) nên không đưa lên git — thiếu thì bỏ qua. */
if (!existsSync(FORM)) { console.log(`BO QUA: thieu ${FORM}`); process.exit(0); }
const src = (p) => import(pathToFileURL(`${process.cwd()}/src/${p}`).href);
const { readPptxSlotLayout, buildSlotPptx } = await src('slotPptx.js');
const { fitText } = await src('textFit.js');
const JSZip = (await import('jszip')).default;

let pass = 0; let fail = 0;
const ok = (cond, label, detail = '') => {
  if (cond) { pass += 1; console.log(`OK   ${label}`); } else { fail += 1; console.log(`FAIL ${label}${detail ? ` — ${detail}` : ''}`); }
};
const buf = arrayBufferOf(readFileSync(FORM));

/* ------------------------------------------------ shape → trường */
const layout = await readPptxSlotLayout(buf.slice(0));
const byName = Object.fromEntries(layout.slots.map((s) => [s.shapeName, s.field]));
console.log(layout.slots.map((s) => `  #${s.order} ${s.shapeName} → ${s.field || '?'}  (nhãn: ${s.label}, theo ${s.labelBy})`).join('\n'));
const EXPECT = {
  'TextBox 2': 'materialCode', 'TextBox 4': 'loaiCode', 'TextBox 6': 'supplier', 'TextBox 8': 'series',
  'TextBox 12': 'applyArea', 'TextBox 14': 'manufacturer', 'TextBox 3': 'size',
};
if (FORM.endsWith('rfa-mau.pptx')) {
  Object.entries(EXPECT).forEach(([name, field]) => ok(byName[name] === field, `${name} → ${field}`, `ra ${byName[name]}`));
  ok(layout.slots.length === 7, '7 shape nội dung động', `${layout.slots.length}`);
}
ok(layout.slots.every((s) => s.room.cy >= s.box.cy), 'chỗ mọc xuống không nhỏ hơn khung của form');
const apply = layout.slots.find((s) => s.field === 'applyArea');
const loai = layout.slots.find((s) => s.field === 'loaiCode');
if (apply && loai) {
  ok(apply.room.cy > apply.box.cy * 2, 'ô Vị trí sử dụng được mọc xuống trong ô bảng', `${apply.room.cy} / ${apply.box.cy}`);
  ok(loai.room.cy < loai.box.cy * 1.6, 'ô Loại/Code không lấn sang dòng nhãn kế tiếp', `${loai.room.cy} / ${loai.box.cy}`);
}

/* ------------------------------------------------ chỉ định tay thắng máy đoán */
const k = layout.slots.find((s) => s.field === 'series')?.labelKey;
const over = await readPptxSlotLayout(buf.slice(0), { [k]: 'note' });
ok(over.slots.find((s) => s.labelKey === k)?.field === 'note', 'chỉ định trường theo nhãn thắng máy đoán');

/* ------------------------------------------------ slide trống: suy ô từ nhãn master */
if (FORM.endsWith('rfa-mau.pptx')) {
  const z = await JSZip.loadAsync(buf.slice(0));
  const sx = await z.file('ppt/slides/slide1.xml').async('string');
  z.file('ppt/slides/slide1.xml', sx.replace(/<p:sp>[\s\S]*?<\/p:sp>/g, ''));
  const empty = await z.generateAsync({ type: 'arraybuffer' });
  const inf = await readPptxSlotLayout(empty.slice(0));
  const fields = inf.slots.map((s) => s.field);
  ok(inf.inferred, 'slide trống: suy ô từ master');
  ['materialCode', 'loaiCode', 'supplier', 'series', 'applyArea', 'manufacturer', 'size'].forEach((f) => ok(fields.includes(f), `suy được ô ${f}`));
  ok(!fields.includes('compliance'), 'không suy ô cho nhãn đã có chữ in sẵn ("Compliant")');
  ok(!fields.includes('submittalNo'), 'không suy ô cho nhãn đã có giá trị sau dấu ":" (số hồ sơ)');
  /* Vị trí suy ra phải khớp shape người dùng tự đặt trên cùng master (sai lệch < 4 pt). */
  for (const f of ['loaiCode', 'supplier', 'series', 'size', 'manufacturer']) {
    const a = inf.slots.find((s) => s.field === f); const b = layout.slots.find((s) => s.field === f);
    ok(Math.abs(a.box.y - b.box.y) < 4 * 12700, `ô ${f} suy ra cùng hàng với shape mẫu`, `${a.box.y} / ${b.box.y}`);
  }
  const r = await buildSlotPptx(empty.slice(0), { records: [{ code: 'X-01', sourceRow: 1, cells: [], location: 'Lobby', proposal: { supplierFields: { brand: 'ACME' }, fields: {} } }], layout: inf });
  const sl = await (await JSZip.loadAsync(await r.blob.arrayBuffer())).file('ppt/slides/slide1.xml').async('string');
  ok(sl.includes('>X-01<') && sl.includes('>ACME<'), 'slide trống: xuất dựng khung chữ và đổ đúng chữ');
}

/* ------------------------------------------------ đo chữ */
const one = fitText(['Matris 13-Linea-620Giallo'], { width: 265, height: 12.2 }, { typeface: 'Times New Roman', size: 10 });
ok(one.size === 10 && one.lines.length === 1, 'chữ ngắn giữ cỡ gốc, một dòng');
const long = fitText(['Matris 13-Linea-620Giallo phiên bản đặc biệt rất dài cho thử nghiệm tràn chữ khi xuất'], { width: 265, height: 12.2 }, { typeface: 'Times New Roman', size: 10 });
ok(long.fits && long.lines.length === 1 && long.size < 10, 'chữ dài: thu cỡ, không xuống dòng', JSON.stringify(long));

/* ------------------------------------------------ xuất */
const R = (code, o) => ({
  code, sourceRow: 5, cells: [], location: o.loc,
  proposal: {
    supplierFields: { brand: o.brand },
    fields: {
      colour: { value: o.colour, how: 'khop' }, productCode: { value: o.pc, how: o.warn ? 'mau' : 'khop' },
      description: { value: o.desc, how: 'khop' }, size: { value: o.size, how: 'khop' },
    },
  },
});
const records = [
  R('CL-FA-14', { loc: 'Dinning chair, Ghế ngồi ăn', brand: 'LEPUS', colour: 'Matris', pc: '13-Linea-620Giallo', desc: 'Leather/ da - Yellow/ vàng', size: 'Refer to drawing / Tham khảo bản vẽ' }),
  R('CL-FA-15', { loc: 'Dinning chair, Lounge sofa, Armchair, Bar stool, Ghế ngồi ăn, Sofa phòng chờ, Ghế bành, Ghế quầy bar', brand: 'KVADRAT A/S — Hallingdal 65 distribution partner Vietnam', colour: 'Hallingdal 65', pc: '0130-Very-long-product-code-with-many-parts-and-suffix-XL-2026', desc: 'Upholstery fabric 70% wool 30% viscose, Martindale 100,000 rubs / Vải bọc 70% len 30% viscose', size: 'W1400mm roll, repeat 0 mm, thickness 1.2 mm / Khổ 1400mm', warn: true }),
  R('CL-FA-16', { loc: '', brand: '', colour: '', pc: '', desc: '', size: '' }),
];
const recipes = { manufacturer: '{p.brand}' };
const res = await buildSlotPptx(buf.slice(0), { records, layout, recipes });
const out = Buffer.from(await res.blob.arrayBuffer());
if (OUT) writeFileSync(OUT, out);
const zip = await JSZip.loadAsync(out);
const pres = await zip.file('ppt/presentation.xml').async('string');
ok((pres.match(/<p:sldId\b/g) || []).length === 3, 'mỗi mã một slide');
const s1 = await zip.file('ppt/slides/slide1.xml').async('string');
const s2 = await zip.file('ppt/slides/slide2.xml').async('string');
const s3 = await zip.file('ppt/slides/slide3.xml').async('string');
ok(!/\sshow="0"/.test(s1), 'slide xuất ra không bị ẩn');
ok(s1.includes('>CL-FA-14<') && s2.includes('>CL-FA-15<'), 'ô mã vật liệu đúng từng slide');
ok(s1.includes('Matris_13-Linea-620Giallo'), 'Loại/Code theo công thức RFA Excel ({p.colour}_{p.productCode})');
ok(!s3.includes('LEPUS') && !s3.includes('CL-FA-14'), 'không để lọt chữ mẫu của form sang mã khác');
ok(!/spAutoFit/.test(s1 + s2), 'khung cố định: bỏ spAutoFit');
ok(/9C0006/.test(s2), 'ô do dự tô chữ đỏ đậm như RFA Excel');
const master = await zip.file('ppt/slideMasters/slideMaster1.xml').async('string');
const masterGoc = await (await JSZip.loadAsync(buf.slice(0))).file('ppt/slideMasters/slideMaster1.xml').async('string');
ok(master === masterGoc, 'slide master giữ nguyên từng byte');
ok(res.overflow.length === 0, 'mọi ô vừa khung', JSON.stringify(res.overflow));
const sizes = [...s2.matchAll(/<a:rPr\b[^>]*\ssz="(\d+)"/g)].map((m) => Number(m[1]) / 100);
console.log(`  cỡ chữ slide 2: ${[...new Set(sizes)].join(', ')} pt`);
console.log(`  tally: ${JSON.stringify(res.tally)}`);
console.log(`\n${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
