// Kiểm form ô vàng (RFA) trên file thật của dự án 001.
// Chỉ đọc file nguồn; thiếu file nào thì bỏ qua phần đó và nói ra, không tính là đạt.
import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { installDom, arrayBufferOf } from './node-env.mjs';

installDom();
const DL = process.env.TIMAT_RFA_DIR || 'C:/Users/Admin/Downloads';
const TRACK = `${DL}/260911_8400_Renaisance SG_Material List_Nha.xlsx`;
const FORM = `${DL}/RFA edit.xlsx`;
const SPEC = `${DL}/RNSVN_City View_Materials.pdf`;
const MAT_FORM = 'docs/form-template/8412_SAMR_MAT FORM - BLANK.xlsx';
const src = (p) => import(pathToFileURL(`${process.cwd()}/src/${p}`).href);
const x = await src('xlsx.js');
const t = await src('tracking.js');
const sf = await src('slotForm.js');
const { buildSlotWorkbook } = await src('slotExport.js');
const { analyzeSpecPage } = await src('specTable.js');
const JSZip = (await import('jszip')).default;

let pass = 0;
let fail = 0;
const ok = (cond, label, detail = '') => {
  if (cond) { pass += 1; console.log(`OK   ${label}`); } else { fail += 1; console.log(`FAIL ${label}${detail ? ` — ${detail}` : ''}`); }
};
const hash = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
const missing = [TRACK, FORM].filter((p) => !existsSync(p));
if (missing.length) {
  console.log(`BO QUA: thieu ${missing.join(', ')}`);
  process.exit(0);
}
const before = Object.fromEntries([TRACK, FORM, SPEC].filter(existsSync).map((p) => [p, hash(p)]));
const stats = {};

/* ---------------------------------------------------------------- Tracking */
const book = await x.readWorkbook(arrayBufferOf(readFileSync(TRACK)), 't.xlsx', { lazyImages: true });
const sheet = x.pickDataSheet(book.sheets);
const hr = x.guessHeaderRow(sheet.rows);
const columns = x.sheetColumns(sheet.rows, hr, sheet.images);
const zones = t.guessZones(sheet.rows, hr, columns, x.headerColours(sheet, hr), x.bannersAbove(sheet, hr));
const mapping = t.guessZoneMapping(columns, zones, sheet.rows, hr);
ok(hr === 6, 'tieu de o dong 7', `dong ${hr + 1}`);
ok(JSON.stringify(zones) === JSON.stringify({ commonEnd: 2, proposalStart: 7, reviewStart: 11 }), 'vung theo bang-ron A-C | D-G | H-K | L+', JSON.stringify(zones));
ok(mapping.common.code === 1 && mapping.common.no === 0, 'cot ma = B (noi dung), cot STT = A', JSON.stringify(mapping.common));
ok(mapping.contract.detailsValues === 5 && mapping.proposal.detailsValues === 8, 'cap nhan-gia tri E+F, H+I', JSON.stringify([mapping.contract, mapping.proposal]));
ok(mapping.contract.manufacturer === 6 && mapping.proposal.manufacturer === 9, 'Supplier G / J');
ok(mapping.review.boq === 24 && mapping.review.origin === 22, 'Theo HD & BOQ = Y, Origin = W', JSON.stringify(mapping.review));
const problem = t.codeColumnProblem(sheet.rows, hr, { common: { code: 0 } }, columns);
ok(problem && problem.better === 1, 'cau hinh cu (ma = cot A) duoc bao, de xuat cot B', JSON.stringify(problem));

const records = t.buildRecords(x.dataRows(sheet.rows, hr), mapping, x.imagesByCell(sheet.images));
const split = t.buildRecords(x.dataRows(sheet.rows, hr), mapping, x.imagesByCell(sheet.images), {}, { splitCodes: true });
ok(records.length === 165, '165 ban ghi: moi dong Tracking mot sheet, o nhieu ma ghi du (mac dinh)', String(records.length));
ok(split.length === 226, 'bat tach o nhieu ma: 226 sheet', String(split.length));
ok(!records.some((r) => /^\d+$/.test(r.code)), 'khong ma nao la so');
ok(records.some((r) => r.code === 'R-VN-012A'), 'nhan ma 3 chu so R-VN-012A');
const grouped = records.filter((r) => r.codeGroup);
ok(grouped.length > 20 && split.filter((r) => r.split).length === 96, 'o gom nhieu ma: nhan nhom, tach duoc khi bat', `${grouped.length} dong nhieu ma, ${split.filter((r) => r.split).length} ban ghi khi tach`);
const pr = records.find((r) => r.code === 'PR-TL-01' || r.codeGroup?.includes('PR-TL-01'));
const paint = records.find((r) => r.codeGroup?.[0] === 'CR-PT-01');
ok(pr && pr.proposal.supplierFields.brand === 'Vietceramic', 'PR-TL-01 thuong hieu Vietceramic (bo OR EQUIVALENT)');
stats.tracking = { headerRow: hr + 1, rows: new Set(records.map((r) => r.sourceRow)).size, records: records.length, splitRecords: split.length, groupRows: grouped.length,
  oddCodes: records.filter((r) => !r.codeGroup && !/^[A-Z]{1,3}-[A-Z]{1,4}-?\d{2,3}[A-Za-z]?$/.test(r.code)).map((r) => r.code.split('\n')[0]) };

/* ---------------------------------------------------------------- form master */
const formBuf = readFileSync(FORM);
const formBook = await x.readWorkbook(arrayBufferOf(formBuf), 'f.xlsx', { lazyImages: true });
/* Form master có hay không có ô vàng đều phải ra đúng 13 ô (user 13/09 lưu lại form, bỏ hết nền vàng). */
const layout = sf.slotLayoutFor(formBook, null);
ok(sf.formKindOf(formBook) === 'slot', `RFA edit.xlsx la form o nhan gia tri (nguon: ${layout?.source})`);
const KNOWN = { C6: 'submittalNo', B7: 'submitDate', A14: 'materialCode', B16: 'loaiCode', D16: 'applyArea', B17: 'supplier', D17: 'applyArea#2', B18: 'series', D18: 'applyArea#3', B19: 'compliance', D19: 'applyArea#4', B20: 'size', D20: 'applyArea#5' };
ok(Object.entries(KNOWN).every(([cell, id]) => layout.slots.some((s) => s.cell === cell && s.id === id)),
  '13 o nhan gia tri dung vi tri + dung truong', layout.slots.map((s) => `${s.cell}:${s.id}`).join(' '));
const extraSlots = layout.slots.filter((s) => !KNOWN[s.cell]);
ok(extraSlots.every((s) => ['returnDate', 'specRef'].includes(s.field)), 'o suy them chi la o khong do (ngay tra, tham khao BOQ)', extraSlots.map((s) => `${s.cell}:${s.id}`).join(' '));
const OLD_FORM = process.env.TIMAT_RFA_FORM_OLD;
if (OLD_FORM && existsSync(OLD_FORM)) {
  const oldBook = await x.readWorkbook(arrayBufferOf(readFileSync(OLD_FORM)), 'old.xlsx', { lazyImages: true });
  const saved = sf.compactSlotLayout(sf.readSlotLayout(oldBook), 'RFA edit (co o vang).xlsx');
  const again = sf.relocateSlotLayout(formBook, saved);
  ok(again.slots.length === 13 && !again.missing.length && again.slots.every((s) => KNOWN[s.cell] === s.id),
    'bo cuc o vang da luu tim lai dung 13 o trong form bo mau', again.slots.map((s) => s.cell).join(' '));
}
ok(layout.slots.filter((s) => s.continuation).length === 4, 'D17-D20 la o noi tiep cua D16');
if (existsSync(MAT_FORM)) {
  const matBook = await x.readWorkbook(arrayBufferOf(readFileSync(MAT_FORM)), 'm.xlsx', { lazyImages: true });
  ok(sf.formKindOf(matBook) === 'mat', 'form bang MAT 8412 van di duong cu');
}

const byCell = (rec, cell, specRows = []) => {
  const slot = layout.slots.find((s) => s.cell === cell);
  return sf.evaluateSlot(slot, sf.recipeFor(slot, {}), rec, specRows);
};
ok(byCell(pr, 'B16').text === 'Grey/ Xám_612ST26993N', 'PR-TL-01 B16 = Grey/ Xám_612ST26993N (khop PDF)', byCell(pr, 'B16').text);
ok(byCell(pr, 'B17').text === 'Vietceramic', 'PR-TL-01 B17 = Vietceramic');
ok(byCell(pr, 'B18').text === 'Porcelain tile/ Gạch bán sứ', 'PR-TL-01 B18 = Porcelain tile/ Gạch bán sứ');
ok(byCell(pr, 'D16').text === 'Bathroom - Wall, floor / Phòng tắm - Tường, sàn', 'song ngu mot o, cach nhau "/"', byCell(pr, 'D16').text);
ok(byCell(pr, 'C6').status === 'nguoidung' && byCell(pr, 'B7').status === 'nguoidung', 'so ho so / ngay de trinh de nguoi de trinh dien');
ok(byCell(pr, 'B16').status === 'canhbao', 'tach theo mau -> canh bao, khong tu chon');
ok(paint && paint.codeGroup.length === 7 && byCell(paint, 'A14').text === paint.codeGroup.join(' / ') && byCell(paint, 'A14').text.startsWith('CR-PT-01 / PR-PT-01'),
  'o 7 ma son: A14 ghi du 7 ma cach "/"', paint && byCell(paint, 'A14').text);
/* Không gắn vào giá trị một dòng: user sửa cột Y thường xuyên (13/09 dòng 9 vừa bị xoá). */
const withBoq = records.filter((r) => r.review.boq);
ok(withBoq.length === 0 || withBoq.every((r) => byCell(r, 'B19').text === r.review.boq && byCell(r, 'B19').status === 'khop'),
  `B19 Theo HD & BOQ lay dung cot Y (${withBoq.length} ma co gia tri)`);
ok(records.filter((r) => !r.review.boq).every((r) => byCell(r, 'B19').status === 'nguoidung'), 'B19 trong thi de nguoi de trinh dien');

/* ---------------------------------------------------------------- spec gốc */
let specByCode = {};
if (existsSync(SPEC)) {
  const pdfjs = await import(pathToFileURL(`${process.cwd()}/node_modules/pdfjs-dist/legacy/build/pdf.mjs`).href);
  pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(`${process.cwd()}/node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs`).href;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(readFileSync(SPEC)), disableFontFace: true, verbosity: 0 }).promise;
  const rows = [];
  for (let p = 1; p <= doc.numPages; p += 1) {
    const page = await doc.getPage(p);
    const vp = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();
    const items = tc.items.filter((i) => i.str.trim()).map((i) => ({ x: i.transform[4], y: vp.height - i.transform[5], h: Math.abs(i.transform[3]) || 8, s: i.str }));
    const table = analyzeSpecPage(items, { width: vp.width, height: vp.height });
    if (table) table.rows.forEach((row) => rows.push({ ...row, page: p }));
  }
  rows.forEach((row) => row.codes.forEach((code) => { (specByCode[code] ||= []).push(row); }));
  const dups = Object.entries(specByCode).filter(([, list]) => list.length > 1).map(([c]) => c);
  ok(rows.length === 34, 'spec: 34 hang bang doc theo cot', String(rows.length));
  ok(dups.includes('R-PT-01'), 'spec: R-PT-01 ghi trung duoc bao', dups.join(','));
  ok(!rows.some((r) => r.codes.some((c) => /^\d+$/.test(c))), 'spec: khong cat so thu tu');
  const flat = new Set(records.flatMap((r) => (r.codeGroup && !r.split ? r.codeGroup : [r.code])));
  const inTracking = rows.flatMap((r) => r.codes).filter((c) => flat.has(c));
  stats.spec = { rows: rows.length, noCode: rows.filter((r) => !r.codes.length).length, multiCode: rows.filter((r) => r.codes.length > 1).length,
    codes: Object.keys(specByCode).length, inTracking: new Set(inTracking).size, duplicates: dups };
} else {
  console.log(`BO QUA spec: thieu ${SPEC}`);
}

/* ---------------------------------------------------------------- xuất */
const result = await buildSlotWorkbook(arrayBufferOf(formBuf), { records, layout, recipes: {}, specByCode });
ok(result.sheetCount === 165, 'xuat 165 sheet', String(result.sheetCount));
ok(result.sheetNames.includes('CR-PT-01 +6'), 'sheet o 7 ma ten "CR-PT-01 +6"');
const zip = await JSZip.loadAsync(await result.blob.arrayBuffer());
const styles = await zip.file('xl/styles.xml').async('string');
ok(styles.includes('FF9C0006'), 'kieu canh bao chu do dam 9C0006');
const wb = await zip.file('xl/workbook.xml').async('string');
ok((wb.match(/<sheet /g) || []).length === 165, 'workbook dang ky 165 sheet');
const s1 = await zip.file('xl/worksheets/timat1.xml').async('string');
const s2 = await zip.file('xl/worksheets/timat2.xml').async('string');
ok(/vm="/.test(s1) && /vm="/.test(s2), 'logo trong o (richData) giu tren moi sheet');
ok(/tabSelected="1"/.test(s1) && !/tabSelected="1"/.test(s2), 'chi sheet dau duoc chon (khong gom nhom sheet)');
ok(!!zip.file('xl/printerSettings/timat2.bin'), 'kho in cua form master chep cho tung sheet');
ok(!zip.file('xl/worksheets/sheet1.xml'), 'sheet mau da bo');
const outBook = await x.readWorkbook(await result.blob.arrayBuffer(), 'out.xlsx', { lazyImages: true });
const outPr = outBook.sheets.find((s) => s.name === result.sheetNames[records.indexOf(pr)]);
ok(outPr && outPr.rows[15][1] === 'Grey/ Xám_612ST26993N' && outPr.rows[16][1] === 'Vietceramic', 'doc lai file xuat: PR-TL-01 B16/B17 dung');
ok(outPr && (outPr.fills.get('15:1') || '') === (formBook.sheets[0].fills.get('15:1') || ''), 'o canh bao giu nen cua form master (khong them, khong bo mau)');
stats.export = {
  sheets: result.sheetCount, warnCells: result.warnings.length, warnSheets: result.warnSheets,
  byCell: Object.fromEntries(Object.entries(result.tally).map(([cell, v]) => [cell, Object.fromEntries(Object.entries(v).filter(([k, n]) => k !== 'title' && n))])),
  reasons: result.warnings.reduce((m, w) => { const k = w.reasons[0]?.replace(/dòng \d+.*$|“.*$/, '').trim() || '?'; m[k] = (m[k] || 0) + 1; return m; }, {}),
};

/* ---------------------------------------------------------------- lọc trạng thái xuất */
const statusCol = t.guessStatusColumn(columns, sheet.rows, hr);
ok(statusCol === 12, 'cot trang thai xuat doan theo tieu de = M (SAMPLE STATUS)', String(statusCol));
const statusCounts = {};
records.forEach((r) => { const s = t.recordStatus(r, statusCol).raw || '(trong)'; statusCounts[s] = (statusCounts[s] || 0) + 1; });
const approved = records.filter((r) => t.recordStatus(r, statusCol).key === 'approved');
ok(approved.length > 0 && approved.length < records.length, 'loc APPROVED lay dung mot phan', `${approved.length}/${records.length}`);
const resApproved = await buildSlotWorkbook(arrayBufferOf(formBuf), { records: approved, layout, recipes: {}, specByCode });
ok(resApproved.sheetCount === approved.length, 'xuat chi ma APPROVED', `${resApproved.sheetCount} sheet`);
stats.status = { column: 'M', counts: statusCounts, approvedSheets: resApproved.sheetCount };

/* ---------------------------------------------------------------- Syncs REV cùng file */
const up = await src('trackingUpdate.js');
const again = await x.readWorkbook(arrayBufferOf(readFileSync(TRACK)), 't2.xlsx', { lazyImages: true });
const extract = { sheet: sheet.name, headerRow: hr, zones, mapping, slotRecipes: { loaiCode: '{p.colour}' } };
const revPlan = up.planTrackingUpdate({ oldWorkbook: book, newWorkbook: again, newName: 'REV-cung-file.xlsx', extract });
const rev = up.resolveTrackingUpdate(revPlan, {});
const recs = rev.report.records;
ok(recs.changed.length === 0 && recs.arrived.length === 0 && recs.gone.length === 0,
  'nap lai chinh file qua Syncs: 0 doi / 0 moi / 0 mat (ma trung Air Grilles x9 ghep theo dong)',
  JSON.stringify({ changed: recs.changed.length, arrived: recs.arrived.length, gone: recs.gone.length }));
ok(rev.extract.slotRecipes?.loaiCode === '{p.colour}', 'Syncs REV giu cong thuc o vang cua du an');
const againSheet = again.sheets.find((s) => s.name === sheet.name);
const beforeS = againSheet.rows[8][18];
againSheet.rows[8][18] = 'CÓ MẪU';
againSheet.rows[9][12] = 'APPROVED';
const rev2 = up.resolveTrackingUpdate(up.planTrackingUpdate({ oldWorkbook: book, newWorkbook: again, newName: 'REV-sua-cot-S.xlsx', extract }), {});
const d2 = rev2.report.records.changed.flatMap((c) => c.diffs.map((d) => d.label));
ok(rev2.report.records.changed.length === 2 && d2.some((l) => l.startsWith('Cột S')) && d2.some((l) => l.startsWith('Cột M')),
  'Syncs so ca cot chua gan (S MAU TRINH DOT, M SAMPLE STATUS)', JSON.stringify(d2));
againSheet.rows[8][18] = beforeS;
/* REV chèn một cột ở D: cột trạng thái xuất (M) và công thức {col.M} phải đi theo tiêu đề sang N. */
againSheet.rows = againSheet.rows.map((row, i) => { const r = [...row]; r.splice(3, 0, i === hr ? 'Cột chèn thử' : ''); return r; });
const extShift = { ...extract, exportStatus: { on: true, column: 12, values: ['approved'] }, slotRecipes: { note: '{col.M} / {col.B}' } };
const rev3 = up.resolveTrackingUpdate(up.planTrackingUpdate({ oldWorkbook: book, newWorkbook: again, newName: 'REV-chen-cot.xlsx', extract: extShift }), {});
ok(rev3.extract.exportStatus?.column === 13 && rev3.extract.slotRecipes?.note === '{col.N} / {col.B}',
  'REV chen cot: cot trang thai xuat + cong thuc {col.X} tra lai theo tieu de', JSON.stringify([rev3.extract.exportStatus, rev3.extract.slotRecipes]));

const after = Object.fromEntries(Object.keys(before).map((p) => [p, hash(p)]));
ok(JSON.stringify(before) === JSON.stringify(after), 'file nguon khong bi ghi');
if (process.env.TIMAT_RFA_STATS) writeFileSync(process.env.TIMAT_RFA_STATS, JSON.stringify(stats, null, 1));
console.log(JSON.stringify(stats, null, 1));
console.log(`\n${pass}/${pass + fail} dat`);
process.exit(fail ? 1 : 0);
