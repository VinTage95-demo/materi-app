// Soi việc phân nhóm cột của một dự án: vùng đoán được, mapping đoán được, và vì sao.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { installDom, arrayBufferOf } from './node-env.mjs';

installDom();
globalThis.createImageBitmap = globalThis.createImageBitmap || (async () => ({ width: 1, height: 1, close() {} }));
const src = (p) => import(pathToFileURL(`${process.cwd()}/src/${p}`).href);
const x = await src('xlsx.js');
const t = await src('tracking.js');

const W = `${process.env.APPDATA}/Ti-MAT/workspace/data`;
const projects = JSON.parse(readFileSync(`${W}/timat-projects.json`, 'utf8')).projects || [];
const project = process.env.PNAME ? projects.find((p) => p.name === process.env.PNAME) : projects[0];
const e = project.extract || {};
const source = project.sources.tracking[0];
const book = await x.readWorkbook(arrayBufferOf(readFileSync(`${W}/uploads/${project.id}/tracking/${source.storedName}`)), source.name, { lazyImages: true });
const sheet = book.sheets.find((s) => s.name === e.sheet) || book.sheets[0];
const L = (c) => { let n = c; let out = ''; while (n >= 0) { out = String.fromCharCode(65 + (n % 26)) + out; n = Math.floor(n / 26) - 1; } return out; };

const headerRow = e.headerRow ?? 0;
const columns = x.sheetColumns(sheet.rows, headerRow, sheet.images);
const guessedHeader = x.guessHeaderRow(sheet.rows);
console.log(`headerRow dang luu = ${headerRow} · doan lai = ${guessedHeader}`);

const zonesSaved = e.zones;
const zonesGuess = t.guessZones(sheet.rows, headerRow, columns, x.headerColours(sheet, headerRow), x.bannersAbove(sheet, headerRow));
console.log('zones dang luu :', JSON.stringify(zonesSaved));
console.log('zones doan lai :', JSON.stringify(zonesGuess));

for (const [name, zones] of [['DANG LUU', zonesSaved], ['DOAN LAI', zonesGuess]]) {
  console.log(`\n=== vung ${name} ===`);
  t.ZONES.forEach((zone) => {
    const pool = t.columnsInZone(columns, zones, zone.key);
    console.log(`${zone.label.padEnd(10)} ${pool.map((c) => L(c.index)).join(',') || '(khong cot nao)'}`);
  });
  const mapping = t.guessZoneMapping(columns, zones, sheet.rows, headerRow);
  console.log('mapping:', JSON.stringify(mapping));
}

console.log('\n=== ho so noi dung vai cot ===');
[0, 2, 3, 5, 6, 7, 8, 9, 10, 11].forEach((i) => {
  const p = t.columnProfile(sheet.rows, headerRow, i);
  const col = columns.find((c) => c.index === i);
  console.log(`${L(i).padStart(2)} ${String(col?.label || '').replace(/\s+/g, ' ').slice(0, 28).padEnd(30)} filled=${p.filled} code=${p.code.toFixed(2)} number=${p.number.toFixed(2)} labels=${p.labels.toFixed(2)}`);
});

console.log('\n=== vai o that o cot A / C / F / I / L ===');
for (let r = headerRow + 1; r < Math.min(headerRow + 12, sheet.rows.length); r += 1) {
  const cell = (i) => String((sheet.rows[r] || [])[i] || '').replace(/\s+/g, ' ').slice(0, 26);
  console.log(`dong ${String(r + 1).padStart(3)}: A=${cell(0).padEnd(8)} C=${cell(2).padEnd(12)} F=${cell(5).padEnd(26)} I=${cell(8).padEnd(26)} L=${cell(11)}`);
}
