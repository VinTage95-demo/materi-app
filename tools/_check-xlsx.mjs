// Soi cấu trúc một file .xlsx: phần rich data, vm, thứ tự ô, rels — tìm chỗ Excel phải "repair".
import { readFileSync } from 'node:fs';
import JSZip from 'jszip';

const zip = await JSZip.loadAsync(readFileSync(process.argv[2]));
const names = Object.keys(zip.files);
const read = async (p) => (zip.file(p) ? zip.file(p).async('string') : '');
const count = (xml, tag) => (xml.match(new RegExp(`<${tag}\\b`, 'g')) || []).length;

const sheets = names.filter((n) => /^xl\/worksheets\/[^/]+\.xml$/.test(n));
console.log('parts', names.length, '| sheets', sheets.length);
for (const p of ['xl/metadata.xml', 'xl/richData/rdrichvalue.xml', 'xl/richData/richValueRel.xml', 'xl/richData/_rels/richValueRel.xml.rels', 'xl/richData/rdrichvaluestructure.xml', 'xl/richData/rdRichValueTypes.xml', 'xl/workbook.xml', '[Content_Types].xml']) {
  const xml = await read(p);
  console.log(p, xml ? `${xml.length}B` : 'THIEU');
}
const meta = await read('xl/metadata.xml');
const rv = await read('xl/richData/rdrichvalue.xml');
const rel = await read('xl/richData/richValueRel.xml');
const relRels = await read('xl/richData/_rels/richValueRel.xml.rels');
console.log('rv count attr', /count="(\d+)"/.exec(rv)?.[1], '| <rv>', count(rv, 'rv'));
console.log('richValueRel <rel>', count(rel, 'rel'), '| rels <Relationship>', count(relRels, 'Relationship'));
console.log('metadata valueMetadata count', /<valueMetadata count="(\d+)"/.exec(meta)?.[1], '| <bk> in valueMetadata', (meta.match(/<bk>/g) || []).length);

let maxVm = 0;
let vmCells = 0;
const problems = [];
for (const p of sheets) {
  const xml = await read(p);
  [...xml.matchAll(/vm="(\d+)"/g)].forEach((m) => { maxVm = Math.max(maxVm, Number(m[1])); vmCells += 1; });
  /* Ô phải tăng dần theo cột trong một row, row tăng dần, ref không trùng. */
  const rows = [...xml.matchAll(/<row r="(\d+)"[^>]*>([\s\S]*?)<\/row>/g)];
  let lastRow = 0;
  const seen = new Set();
  rows.forEach(([, r, body]) => {
    const n = Number(r);
    if (n <= lastRow) problems.push(`${p}: row ${n} khong tang dan`);
    lastRow = n;
    let lastCol = -1;
    [...body.matchAll(/<c r="([A-Z]+)(\d+)"/g)].forEach(([, letters, rowRef]) => {
      const ci = [...letters].reduce((a, ch) => a * 26 + (ch.charCodeAt(0) - 64), 0);
      if (rowRef !== r) problems.push(`${p}: o ${letters}${rowRef} nam trong row ${r}`);
      if (ci <= lastCol) problems.push(`${p}: ${letters}${rowRef} khong tang dan cot`);
      lastCol = ci;
      const key = `${p}!${letters}${rowRef}`;
      if (seen.has(key)) problems.push(`trung o ${key}`);
      seen.add(key);
    });
  });
  const rels = await read(p.replace(/([^/]+)$/, '_rels/$1.rels'));
  [...xml.matchAll(/r:id="([^"]+)"/g)].forEach(([, id]) => { if (!rels.includes(`Id="${id}"`)) problems.push(`${p}: thieu rel ${id}`); });
  if (/<sheetPr[^>]*\/?>/.test(xml) && !/<\/sheetPr>|<sheetPr[^>]*\/>/.test(xml)) problems.push(`${p}: sheetPr khong dong`);
  /* Thứ tự phần tử bắt buộc của worksheet (CT_Worksheet). */
  const order = ['sheetPr', 'dimension', 'sheetViews', 'sheetFormatPr', 'cols', 'sheetData', 'sheetCalcPr', 'sheetProtection', 'autoFilter', 'mergeCells', 'conditionalFormatting', 'dataValidations', 'hyperlinks', 'printOptions', 'pageMargins', 'pageSetup', 'headerFooter', 'rowBreaks', 'colBreaks', 'drawing', 'legacyDrawing', 'tableParts', 'extLst'];
  let at = -1;
  order.forEach((tag) => {
    const i = xml.indexOf(`<${tag}`);
    if (i < 0) return;
    if (i < at) problems.push(`${p}: <${tag}> sai thu tu`);
    at = i;
  });
}
console.log('o co vm', vmCells, '| vm lon nhat', maxVm);
const media = names.filter((n) => n.startsWith('xl/media/'));
console.log('media', media.length);
console.log(problems.length ? `VAN DE (${problems.length}):\n - ${[...new Set(problems)].slice(0, 20).join('\n - ')}` : 'khong thay van de cau truc co ban');
