// Tạo các biến thể của một file xuất để tìm chỗ Excel không chịu.
import { readFileSync, writeFileSync } from 'node:fs';
import JSZip from 'jszip';

const buf = readFileSync(process.argv[2]);
const out = process.argv[3];
const mode = process.argv[4];
const zip = await JSZip.loadAsync(buf);
const names = Object.keys(zip.files).filter((n) => !zip.files[n].dir);

if (mode === 'norich') {
  /* Bỏ hẳn ảnh-trong-ô: gỡ phần richData + metadata, ô ảnh thành ô trống. */
  for (const p of names.filter((n) => n.includes('richData') || n === 'xl/metadata.xml')) zip.remove(p);
  for (const p of names.filter((n) => /worksheets\/[^/]+\.xml$/.test(n))) {
    const xml = await zip.file(p).async('string');
    zip.file(p, xml.replace(/<c r="([A-Z]+\d+)"([^>]*?)\st="e"\svm="\d+"[^>]*>[\s\S]*?<\/c>/g, '<c r="$1"$2/>'));
  }
  let ct = await zip.file('[Content_Types].xml').async('string');
  ct = ct.replace(/<Override PartName="\/xl\/(richData\/[^"]+|metadata\.xml)"[^>]*\/>/g, '');
  zip.file('[Content_Types].xml', ct);
  let rels = await zip.file('xl/_rels/workbook.xml.rels').async('string');
  rels = rels.replace(/<Relationship[^>]*Target="(richData\/[^"]+|metadata\.xml)"[^>]*\/>/g, '');
  zip.file('xl/_rels/workbook.xml.rels', rels);
} else if (mode === 'tinyimg') {
  /* Giữ nguyên mọi cấu trúc, chỉ thay ruột ảnh bằng PNG 1×1: file còn vài MB. */
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  for (const p of names.filter((n) => n.startsWith('xl/media/'))) zip.file(p, png);
} else if (mode === 'notable') {
  for (const p of names.filter((n) => n.startsWith('xl/tables/'))) zip.remove(p);
  for (const p of names.filter((n) => /worksheets\/[^/]+\.xml$/.test(n))) {
    const xml = await zip.file(p).async('string');
    zip.file(p, xml.replace(/<tableParts[\s\S]*?<\/tableParts>/g, ''));
  }
  for (const p of names.filter((n) => /worksheets\/_rels\//.test(n))) {
    const xml = await zip.file(p).async('string');
    zip.file(p, xml.replace(/<Relationship[^>]*tables\/[^>]*\/>/g, ''));
  }
  let ct = await zip.file('[Content_Types].xml').async('string');
  zip.file('[Content_Types].xml', ct.replace(/<Override PartName="\/xl\/tables\/[^"]+"[^>]*\/>/g, ''));
} else if (mode === 'nodrawing') {
  for (const p of names.filter((n) => n.startsWith('xl/drawings/'))) zip.remove(p);
  for (const p of names.filter((n) => /worksheets\/[^/]+\.xml$/.test(n))) {
    const xml = await zip.file(p).async('string');
    zip.file(p, xml.replace(/<drawing[^>]*\/>/g, ''));
  }
  for (const p of names.filter((n) => /worksheets\/_rels\//.test(n))) {
    const xml = await zip.file(p).async('string');
    zip.file(p, xml.replace(/<Relationship[^>]*drawings\/[^>]*\/>/g, ''));
  }
  let ct = await zip.file('[Content_Types].xml').async('string');
  zip.file('[Content_Types].xml', ct.replace(/<Override PartName="\/xl\/drawings\/[^"]+"[^>]*\/>/g, ''));
} else if (mode === 'half') {
  /* Giữ 40 sheet đầu, bỏ phần sau (kể cả rels, table, drawing của chúng). */
  const keep = Number(process.argv[5] || 40);
  let wb = await zip.file('xl/workbook.xml').async('string');
  const sheets = [...wb.matchAll(/<sheet [^>]*\/>/g)].map((m) => m[0]);
  const drop = sheets.slice(keep);
  drop.forEach((tag) => { wb = wb.replace(tag, ''); });
  const dropIds = drop.map((tag) => /r:id="([^"]+)"/.exec(tag)[1]);
  let rels = await zip.file('xl/_rels/workbook.xml.rels').async('string');
  const targets = [];
  dropIds.forEach((id) => {
    const rel = new RegExp(`<Relationship[^>]*Id="${id}"[^>]*/>`).exec(rels)?.[0];
    if (!rel) return;
    targets.push(`xl/${/Target="([^"]+)"/.exec(rel)[1]}`);
    rels = rels.replace(rel, '');
  });
  wb = wb.replace(/<definedName[^>]*localSheetId="(\d+)"[^>]*>[\s\S]*?<\/definedName>/g, (tag, id) => (Number(id) >= keep ? '' : tag));
  zip.file('xl/workbook.xml', wb);
  zip.file('xl/_rels/workbook.xml.rels', rels);
  for (const target of targets) {
    const relsPath = target.replace(/([^/]+)$/, '_rels/$1.rels');
    if (zip.file(relsPath)) {
      const xml = await zip.file(relsPath).async('string');
      [...xml.matchAll(/Target="\.\.\/([^"]+)"/g)].forEach(([, t]) => { if (!/media\//.test(t)) zip.remove(`xl/${t}`); });
      zip.remove(relsPath);
    }
    zip.remove(target);
  }
  let ct = await zip.file('[Content_Types].xml').async('string');
  [...Object.keys(zip.files)].forEach(() => {});
  ct = ct.replace(/<Override PartName="\/([^"]+)"[^>]*\/>/g, (tag, part) => (zip.file(part) ? tag : ''));
  zip.file('[Content_Types].xml', ct);
}

writeFileSync(out, Buffer.from(await zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' })));
console.log(mode, '->', out);
