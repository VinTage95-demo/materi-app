// Ảnh trong file SPEC thật được neo vào dòng/cột nào, và khối cao bao nhiêu point.
import { readFileSync } from 'node:fs';
import JSZip from 'jszip';

const path = process.argv[2] || 'C:/Users/Admin/OneDrive/Desktop/SPEC/SPEC_8205_Nam Long_Mizuki_CCTM1_260727_REV00.xlsx';
const muon = process.argv[3] || '';

const zip = await JSZip.loadAsync(readFileSync(path));
const wb = await zip.file('xl/workbook.xml').async('string');
const rels = await zip.file('xl/_rels/workbook.xml.rels').async('string');
const relMap = new Map([...rels.matchAll(/Id="([^"]*)"[^>]*Target="([^"]*)"/g)].map(([, id, t]) => [id, t.replace(/^\/?xl\//, '')]));
const sheets = [...wb.matchAll(/<sheet[^>]*name="([^"]*)"[^>]*r:id="([^"]*)"/g)].map(([, name, rid]) => ({ name, part: relMap.get(rid) }));

const nhom = muon ? sheets.filter((s) => s.name === muon) : sheets.slice(4, 7);
console.log(`${path.split(/[\\/]/).pop()} · ${sheets.length} sheet: ${sheets.map((s) => s.name).slice(0, 8).join(', ')}…\n`);

for (const s of nhom) {
  const xml = await zip.file(`xl/${s.part}`).async('string');
  const merges = [...xml.matchAll(/<mergeCell ref="([^"]*)"/g)].map(([, r]) => r);
  const cao = [...xml.matchAll(/<row ([^>]*)>/g)]
    .map(([, attr]) => [Number(/r="(\d+)"/.exec(attr)?.[1]), Number(/ht="([\d.]+)"/.exec(attr)?.[1]) || null])
    .filter(([r]) => r >= 5 && r <= 32);
  const rong = [...xml.matchAll(/<col min="(\d+)" max="(\d+)"[^>]*width="([\d.]+)"/g)]
    .map(([, a, b, w]) => `${a}-${b}:${Number(w).toFixed(1)}`);

  console.log(`── sheet "${s.name}"`);
  console.log(`   gộp ô: ${merges.length ? merges.join(' ') : '(không)'}`);
  console.log(`   rộng cột: ${rong.join('  ')}`);
  console.log(`   cao dòng 5–32: ${cao.map(([r, h]) => `${r}=${h ?? 'mặc định'}`).join(' ')}`);

  const srel = await zip.file(`xl/worksheets/_rels/${s.part.split('/').pop()}.rels`)?.async('string');
  const dr = srel && [...srel.matchAll(/Target="([^"]*drawing\d+\.xml)"/g)][0]?.[1];
  if (!dr) {
    console.log(`   (không có drawing — thẻ trong sheet: ${/<drawing[^>]*>/.exec(xml)?.[0] || 'không có'}; rels: ${srel ? 'có' : 'thiếu'})\n`);
    continue;
  }
  const dxml = await zip.file(`xl/${dr.replace(/^\.\.\//, '')}`).async('string');
  const neo = [...dxml.matchAll(/<xdr:from>\s*<xdr:col>(\d+)<\/xdr:col>[\s\S]*?<xdr:row>(\d+)<\/xdr:row>[\s\S]*?<\/xdr:from>/g)]
    .map(([, c, r]) => `${String.fromCharCode(65 + Number(c))}${Number(r) + 1}`);
  console.log(`   ${neo.length} ảnh, neo tại: ${neo.join(' ')}\n`);
}
