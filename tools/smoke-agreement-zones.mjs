import { existsSync, readFileSync } from 'node:fs';
import XLSX from 'xlsx';
import { guessZones, guessZoneMapping, zoneRange, healZones } from '../src/tracking.js';
import { columnLetter } from '../src/canvas/graph.js';
import { trackingGroupTables, trackingGroupTableId } from '../src/canvas/tree.js';

const file = process.argv[2]
  || 'C:/Users/Admin/Downloads/OneDrive_2026-08-22/260822_MATERIAL_TONG HOP THONG TIN VAT LIEU/MAT FORM MASTER/MASTER TRACKING MAT.xlsx';

let pass = 0;
let fail = 0;
const ok = (cond, label, detail = '') => {
  if (cond) { pass += 1; console.log(`OK   ${label}`); }
  else { fail += 1; console.log(`SAI  ${label}${detail ? `  ${detail}` : ''}`); }
};

if (!existsSync(file)) {
  console.log(`BO QUA: khong thay ${file}`);
  process.exit(0);
}

const wb = XLSX.read(readFileSync(file), { type: 'buffer', cellStyles: true });
const ws = wb.Sheets['Material Spec'] || wb.Sheets[wb.SheetNames[0]];
const range = XLSX.utils.decode_range(ws['!ref']);
const rows = [];
for (let r = range.s.r; r <= range.e.r; r += 1) {
  const row = [];
  for (let c = range.s.c; c <= range.e.c; c += 1) {
    const cell = ws[XLSX.utils.encode_cell({ r, c })];
    row[c] = cell?.w ?? cell?.v ?? '';
  }
  rows[r] = row;
}

const headerRow = rows.findIndex((row) => {
  const text = row.map((cell) => String(cell || '').toLowerCase()).join(' | ');
  return text.includes('details') && text.includes('manufacturer') && text.includes('image');
});

const columns = (rows[headerRow] || [])
  .map((value, index) => ({ index, label: String(value || '').trim(), blank: !String(value || '').trim() }))
  .filter((column) => column.index <= range.e.c);

const colours = [];
for (let c = range.s.c; c <= range.e.c; c += 1) {
  const cell = ws[XLSX.utils.encode_cell({ r: headerRow, c })];
  const rgb = cell?.s?.fgColor?.rgb
    || cell?.s?.fill?.fgColor?.rgb
    || cell?.s?.patternFill?.fgColor?.rgb
    || cell?.s?.bgColor?.rgb
    || '';
  colours[c] = rgb ? `#${rgb.slice(-6)}` : '';
}

const zones = guessZones(rows, headerRow, columns, colours, []);
const mapping = guessZoneMapping(columns, zones, rows, headerRow);

ok(headerRow === 7, 'header dong 8 cua Material Spec', `got=${headerRow + 1}`);
ok(JSON.stringify(zones) === JSON.stringify({
  commonEnd: 3,
  agreementStart: 7,
  proposalStart: 10,
  reviewStart: 13,
}), 'vung mau cam/do/vang/xanh/tim dung MASTER TRACKING MAT', JSON.stringify(zones));
ok(zoneRange(columns, zones, 'agreement').label === 'Details → Image', 'vung Hop dong la H:J', zoneRange(columns, zones, 'agreement').label);
ok(mapping.agreement?.details === 7 && mapping.agreement?.manufacturer === 8 && mapping.agreement?.imageRef === 9,
  'mapping Hop dong doc Details/Manufacturer/Image', JSON.stringify(mapping.agreement));
ok(mapping.proposal?.details === 10 && mapping.proposal?.manufacturer === 11 && mapping.proposal?.image === 12,
  'mapping De trinh van doc K:M', JSON.stringify(mapping.proposal));

const legacyZones = { commonEnd: 3, proposalStart: 11, reviewStart: 13 };
const healed = healZones(legacyZones, columns, colours);
ok(healed.agreementStart === 7 && healed.proposalStart === 10,
  'du an cu tu tach lai Hop dong vang H:J va De trinh K:M', JSON.stringify(healed));

const sheetBranch = {
  fileId: 'tracking:master-tracking-mat',
  fileName: 'MASTER TRACKING MAT.xlsx',
  sheetName: 'Material Spec',
  children: columns.map((column) => ({
    ...column,
    letter: columnLetter(column.index),
    ref: `${columnLetter(column.index)}${headerRow + 2}:${columnLetter(column.index)}${rows.length}`,
  })),
};
const groupNodes = trackingGroupTables(sheetBranch, rows, mapping);
const groupIds = new Set(groupNodes.map((node) => node.id));
ok(['common', 'contract', 'agreement', 'proposal', 'review'].every((group) => groupIds.has(trackingGroupTableId(group))),
  'canvas tach rieng 5 node group mau', [...groupIds].join(', '));

console.log(`\n${pass}/${pass + fail} dat`);
process.exit(fail ? 1 : 0);
