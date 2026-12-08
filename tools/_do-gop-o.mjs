// Vùng gộp ô của sheet khối: chỗ neo ảnh nằm ở đây, không nằm ở chữ.
import { readFileSync } from 'node:fs';
import JSZip from 'jszip';

async function gop(path, tenSheet) {
  const buf = readFileSync(path);
  const zip = await JSZip.loadAsync(buf);
  const wb = await zip.file('xl/workbook.xml').async('string');
  const rels = await zip.file('xl/_rels/workbook.xml.rels').async('string');
  const sheets = [...wb.matchAll(/<sheet[^>]*name="([^"]*)"[^>]*r:id="([^"]*)"/g)]
    .map(([, name, rid]) => ({ name, rid }));
  const relMap = new Map([...rels.matchAll(/Id="([^"]*)"[^>]*Target="([^"]*)"/g)].map(([, id, t]) => [id, t]));
  const want = sheets.find((s) => s.name === tenSheet) || sheets[0];
  const target = relMap.get(want.rid).replace(/^\/?xl\//, '').replace(/^\//, '');
  const xml = await zip.file(`xl/${target}`).async('string');
  const merges = [...xml.matchAll(/<mergeCell ref="([^"]*)"/g)].map(([, r]) => r);
  const anh = [...xml.matchAll(/<drawing r:id="([^"]*)"/g)].length;
  return { sheet: want.name, merges, anh, rows: (xml.match(/<row /g) || []).length };
}

const SO = (ref) => {
  const [a, b] = ref.split(':');
  const n = (c) => Number(c.replace(/[A-Z]+/g, ''));
  return [n(a), b ? n(b) : n(a)];
};

for (const [ten, path] of [
  ['VLHT', 'C:/Users/Admin/OneDrive/Desktop/SPEC/MASTER TRACKING - VLHT/SPEC_TEMPLATE.xlsx'],
  ['FUR ', 'C:/Users/Admin/OneDrive/Desktop/SPEC/MASTER FUR/SPEC_TEMPLATE.xlsx'],
]) {
  const g = await gop(path, 'MASTER_TEMPLATE');
  const trong = g.merges.filter((m) => { const [a, b] = SO(m); return a >= 5 && b <= 18; });
  console.log(`${ten} · ${g.merges.length} vùng gộp, ${trong.length} vùng trong khối (dòng 5–18), ${g.anh} drawing`);
  console.log(`${ten} · trong khối: ${trong.join('  ')}`);
}
