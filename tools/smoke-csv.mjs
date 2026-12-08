import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { installDom, arrayBufferOf, encodeWindows1258 } from './node-env.mjs';

/*
 * CSV/TSV đi hết đường cũ, kiểm bằng chính mã chạy thật:
 *
 *   1. Bộ đọc: mọi cách Excel ghi CSV đều ra cùng một bảng; cái gì đoán thì nói là đoán;
 *      file không đọc được thì nói ra, không trả về rỗng.
 *   2. Cùng hình sheet với `readWorkbook` của .xlsx.
 *   3. Bốn vùng → mapping → bản ghi.
 *   4. Bàn mapping + đơn mapping.
 *   5. Xuất form MAT từ form mẫu trắng, đọc lại từng ô.
 *
 *   node tools/smoke-csv.mjs
 */

installDom();
const { readDelimited } = await import('../src/delimited.js');
const xlsx = await import('../src/xlsx.js');
const { guessZones, guessZoneMapping, buildRecords } = await import('../src/tracking.js');
const tree = await import('../src/canvas/tree.js');
const { graphValues } = await import('../src/canvas/graph.js');
const { edgeToLink, formIndex, linkKey } = await import('../src/canvas/rules.js');
const { refreshGraph } = await import('../src/canvas/store.js');
const { buildMatWorkbook } = await import('../src/matExport.js');
const { NA } = await import('../src/matForm.js');

const results = [];
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  results.push({ name, ok, got, want });
};
const throwsLike = (work, pattern) => {
  try { work(); return 'khong nem loi'; } catch (error) { return pattern.test(error.message) ? 'ok' : error.message; }
};
const rejectsLike = async (work, pattern) => {
  try { await work(); return 'khong nem loi'; } catch (error) { return pattern.test(error.message) ? 'ok' : error.message; }
};

const FIXTURE = 'tools/fixtures/tracking-mau.csv';
const FORM = 'docs/form-template/8412_SAMR_MAT FORM - BLANK.xlsx';
const sha = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
const before = [sha(FIXTURE), sha(FORM)];

const fixtureText = readFileSync(FIXTURE, 'utf8');
const utf8 = (text) => new TextEncoder().encode(text);

/* Ghi lại một bảng như Excel: đủ ô trên mọi dòng, bọc ngoặc khi cần. */
const WIDTH = 15;
const serialize = (rows, delimiter) => `${rows
  .map((row) => [...row, ...Array(Math.max(0, WIDTH - row.length)).fill('')]
    .map((cell) => (/[",;\t|\r\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell))
    .join(delimiter))
  .join('\r\n')}\r\n`;

/* ------------------------------------------------------------ 1. bộ đọc */
const base = readDelimited(utf8(fixtureText), 'tracking-mau.csv');
check('doc du 11 dong cua file mau', base.rows.length, 11);
check('dong tieu de du 15 cot', base.rows[3].length, 15);
check('o nhieu dong giu nguyen 4 dong', base.rows[5][4].split('\n').length, 4);
check('dau phay trong ngoac kep khong tach o', base.rows[5][5], 'Xiamen Stone Co., Ltd');
check('ngoac kep doi thanh mot ngoac', base.rows[5][9], 'Công ty "Đá Việt"');
check('dong trong van giu cho', base.rows[7], []);
check('phan cach phay, noi la doan', [base.delimiter, base.delimiterGuessed], [',', true]);
check('UTF-8 khong BOM khong phai doan', [base.encoding, base.encodingGuessed], ['UTF-8', false]);

const variants = {
  'Excel CSV UTF-8 (BOM, CRLF)': [utf8(`﻿${fixtureText.replace(/\n/g, '\r\n')}`), 'a.csv'],
  'cham phay': [utf8(serialize(base.rows, ';')), 'a.csv'],
  'TSV theo duoi file': [utf8(serialize(base.rows, '\t')), 'a.tsv'],
  'Unicode Text UTF-16LE, tab, duoi .csv': [Uint8Array.from([0xff, 0xfe, ...Buffer.from(serialize(base.rows, '\t'), 'utf16le')]), 'a.csv'],
  'ANSI Windows-1258': [encodeWindows1258(fixtureText.replace(/\n/g, '\r\n')), 'a.csv'],
  'dong sep=; cua Excel': [utf8(`sep=;\r\n${serialize(base.rows, ';')}`), 'a.csv'],
};
Object.entries(variants).forEach(([label, [bytes, name]]) => {
  check(`${label}: cung bang voi file mau`, readDelimited(bytes, name).rows, base.rows);
});
const semi = readDelimited(...variants['cham phay']);
check('cham phay duoc nhan ra', [semi.delimiter, semi.delimiterGuessed], [';', true]);
check('TSV: tab khong phai doan', readDelimited(...variants['TSV theo duoi file']).delimiterGuessed, false);
const wide = readDelimited(...variants['Unicode Text UTF-16LE, tab, duoi .csv']);
check('UTF-16 co BOM, tab duoc nhan ra', [wide.encoding, wide.encodingGuessed, wide.delimiter], ['UTF-16', false, '\t']);
const ansi = readDelimited(...variants['ANSI Windows-1258']);
check('Windows-1258 noi ro la doan', [ansi.encoding, ansi.encodingGuessed, ansi.notes.some((n) => n.includes('Windows-1258'))], ['Windows-1258', true, true]);
check('sep= la khai bao, khong phai doan', readDelimited(...variants['dong sep=; cua Excel']).delimiterGuessed, false);

const unclosed = readDelimited(utf8('a,b,c\r\n1,"chưa đóng,3\r\n4,5,6\r\n'), 'a.csv');
check('ngoac kep khong dong: noi ra dong nao', unclosed.notes.some((n) => n.includes('dòng 2')), true);
check('mot cot: noi ra khong thay phan cach', readDelimited(utf8('SA-ST01\nSA-ST02\n'), 'a.csv').notes.some((n) => n.includes('Không nhận ra dấu phân cách')), true);
check('file rong: bao loi', throwsLike(() => readDelimited(new Uint8Array(0), 'a.csv'), /không có chữ/), 'ok');
check('chi toan dau phay: bao loi', throwsLike(() => readDelimited(utf8(',,,\r\n,,,\r\n'), 'a.csv'), /không có chữ/), 'ok');
check('xlsx doi duoi .csv: goi dung ten', throwsLike(() => readDelimited(Uint8Array.from([0x50, 0x4b, 3, 4, 0, 0]), 'a.csv'), /zip/), 'ok');
check('file nhi phan: bao loi', throwsLike(() => readDelimited(Uint8Array.from({ length: 512 }, (_, i) => i % 9), 'a.csv'), /không phải file chữ/), 'ok');

/* --------------------------------------------- 2. cùng hình với .xlsx */
const formBytes = readFileSync(FORM);
const formBook = await xlsx.readWorkbook(arrayBufferOf(formBytes), 'form.xlsx');
const book = await xlsx.readWorkbook(arrayBufferOf(readFileSync(FIXTURE)), 'tracking-mau.csv');
const sheet = xlsx.pickDataSheet(book.sheets);
check('sheet CSV co dung bo khoa cua sheet .xlsx', Object.keys(sheet).sort(), Object.keys(formBook.sheets[0]).sort());
check('dung kieu tung khoa', ['merges', 'images', 'widths', 'rowHeights', 'fills'].map((k) => sheet[k].constructor.name), ['Array', 'Array', 'Map', 'Map', 'Map']);
check('noi ro CSV khong mang anh', [book.imagesUnsupported, book.imageCount], [true, 0]);
check('nhan dien dinh dang', [xlsx.isReadableWorkbook('a.csv'), xlsx.isReadableWorkbook('A.TSV'), xlsx.isRichWorkbook('a.csv')], [true, true, false]);
check('man hinh noi vung la doan theo ten cot', xlsx.workbookFormatNote('a.csv', book).includes('đoán theo tên cột'), true);
check('readWorkbook: .csv la zip -> loi co ten', await rejectsLike(() => xlsx.readWorkbook(Uint8Array.from([0x50, 0x4b, 3, 4]).buffer, 'x.csv'), /zip/), 'ok');

/* --------------------------------------------------- 3. bốn vùng → bản ghi */
const headerRow = xlsx.guessHeaderRow(sheet.rows);
check('doan dung dong tieu de', headerRow, 3);
const columns = xlsx.sheetColumns(sheet.rows, headerRow, sheet.images);
const zones = guessZones(sheet.rows, headerRow, columns, xlsx.headerColours(sheet, headerRow));
check('bon vung doan theo ten cot, khop voi mau cua 8412', zones, { commonEnd: 3, proposalStart: 8, reviewStart: 11 });
const mapping = guessZoneMapping(columns, zones);
check('mapping trong pham vi vung', mapping, {
  common: { code: 3, item: 1, location: 2, no: 0 },
  contract: { details: 4, manufacturer: 5, imageRef: 6 },
  agreement: {},
  proposal: { details: 8, manufacturer: 9, image: 10 },
  review: { leadtime: 11, coCq: 12, remarks: 13, evaluation: 14 },
});
const records = buildRecords(xlsx.dataRows(sheet.rows, headerRow), mapping, xlsx.imagesByCell(sheet.images));
check('4 vat lieu, ke ca phu kien khong ma', records.map((r) => r.key), ['SA-ST01', 'SA-ST02', 'SA-GL01', 'row-11']);
check('nhom vat lieu lay tu bang-ron', records.map((r) => r.section), ['ST — STONE (ĐÁ)', 'ST — STONE (ĐÁ)', 'GL — GLASS / MIRROR (KÍNH)', 'GL — GLASS / MIRROR (KÍNH)']);
check('hai cot Manufacturer khong lan', [records[0].contract.manufacturer, records[0].proposal.manufacturer], ['Xiamen Stone Co., Ltd', 'Công ty "Đá Việt"']);
const NOTE = 'Nhà thầu đề xuất mẫu tương đương, kính trình CĐT xem xét.';
check('cot NOTE vao khoi Khac', records[0].review.evaluation, NOTE);

/* ------------------------------------------ 4. bàn mapping + đơn mapping */
const trackMeta = { id: tree.fileKey('tracking', 'tracking-mau.csv'), name: 'tracking-mau.csv' };
const sheetBranch = tree.explodeWorkbook('tracking', trackMeta, book).children.find((s) => s.isData);
const source = tree.trackingTable(sheetBranch, sheet.rows, mapping);
check('ban mapping thay du 14 truong', source.data.fields.length, 14);
const layout = tree.readFormLayout(formBook);
const formNode = tree.formTableFromLayout({ id: tree.fileKey('form', 'form.xlsx'), name: 'form.xlsx' }, layout, { x: 480, y: 0 });
const sheetsById = new Map([[`${trackMeta.id}::${sheet.name}`, sheet]]);

const graph = refreshGraph([source, formNode], [], null, { removed: [], added: [], tuned: [] });
check('co moi noi mac dinh', graph.edges.length > 20, true);
const index = formIndex(formNode);
const technical = graph.edges.map((e) => edgeToLink(e, index)).find((l) => l && l.row === 'technical' && l.side === 'contract');
const rules = { removed: [], added: [], tuned: [{ key: linkKey(technical), rule: 'firstLine', arg: '', when: '', note: 'chi dong dau' }] };
const ruled = refreshGraph(graph.nodes, graph.edges, null, rules);
const wired = graphValues(ruled.nodes, ruled.edges, sheetsById, records);
check('do thi doc dung nha cung cap de trinh', wired['SA-ST01']?.manufacturer?.answer, 'Công ty "Đá Việt"');
check('don mapping ap len CSV: chi lay dong dau', wired['SA-ST01']?.technical?.requirement, 'Type / Loại : Marble tự nhiên');

/* ---------------------------------------------------- 5. xuất form MAT */
const out = await buildMatWorkbook(arrayBufferOf(formBytes), { records, graphValues: wired, onProgress() {} });
check('moi ma mot sheet', out.sheetCount, records.length);
check('CSV khong co anh de nhung', out.embeddedPictures, 0);
const back = await xlsx.readWorkbook(await out.blob.arrayBuffer(), 'out.xlsx');
const sheetOf = (record) => back.sheets[records.indexOf(record)];
const cell = (s, formRow, side) => {
  const item = layout.items.find((i) => i.formRow === formRow);
  return item ? (s.rows[item.row]?.[layout.columns[side]] || '') : null;
};
const st01 = sheetOf(records[0]);
const st02 = sheetOf(records[1]);
check('sheet dat theo ma', [st01.name, st02.name], ['SA-ST01', 'SA-ST02']);
check('file xuat: nha cung cap de trinh', cell(st01, 'manufacturer', 'proposal'), 'Công ty "Đá Việt"');
check('file xuat: don mapping toi tan o', cell(st01, 'technical', 'contract'), 'Type / Loại : Marble tự nhiên');
check('file xuat: cot Danh gia chep cau NOTE', cell(st01, 'technical', 'evaluation'), NOTE);
check('file xuat: dong Mo ta chung ghi ten nhom o C, D, E',
  ['contractRef', 'contract', 'proposal'].map((side) => cell(st01, 'general', side)), ['STONE', 'STONE', 'STONE']);
check('de trinh trong -> N/A, khong tu viet',
  layout.items.filter((i) => i.formRow !== 'general').map((i) => cell(st02, i.formRow, 'proposal')).filter((v) => v !== NA), []);

const template = formBook.sheets[0].rows;
const invented = [];
back.sheets.forEach((s) => s.rows.forEach((row, r) => row.forEach((text, c) => {
  if (/(^|[^\p{L}])đạt([^\p{L}]|$)/iu.test(text) && text !== (template[r]?.[c] || '')) invented.push(`${s.name}!${r}:${c}`);
})));
check('khong o nao ghi "dat"', invented, []);
check('file nguon khong bi ghi', [sha(FIXTURE), sha(FORM)], before);

const failed = results.filter((r) => !r.ok);
results.forEach((r) => console.log(`${r.ok ? 'OK  ' : 'SAI '} ${r.name}${r.ok ? '' : `  got=${JSON.stringify(r.got)} want=${JSON.stringify(r.want)}`}`));
console.log(`\n${results.length - failed.length}/${results.length} dat`);
process.exit(failed.length ? 1 : 0);
