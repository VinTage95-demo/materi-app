import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { installDom, arrayBufferOf, excelGrid, excelText } from './node-env.mjs';

/*
 * Nạp bản Tracking mới của cùng dự án: logic không đổi, toạ độ được tra lại.
 *
 * Chạy trên cấu hình thật của dự án đầu tiên có Tracking (chỉ đọc `data/`):
 *
 *   1. Cùng file nạp lại            → không đổi gì.
 *   2. Cùng nội dung, .xlsx → .csv  → không đổi gì, chỉ đổi tên sheet.
 *   3. Một REV giả: chèn cột, đổi tên cột, thêm 2 mã, bỏ 1 mã, sửa 3 ô, cộng
 *      4 ô sửa tay rơi vào 4 tình huống → đo từng hệ quả, tới tận file xuất.
 *   4. File khác hẳn                → báo là Tracking khác.
 *
 *   node tools/smoke-tracking-update.mjs
 */

installDom();
const xlsx = await import('../src/xlsx.js');
const { buildRecords } = await import('../src/tracking.js');
const up = await import('../src/trackingUpdate.js');
const { graphValues, fromJson } = await import('../src/canvas/graph.js');
const { refreshGraph } = await import('../src/canvas/store.js');
const tree = await import('../src/canvas/tree.js');
const { buildMatWorkbook } = await import('../src/matExport.js');

const results = [];
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  results.push({ name, ok, got, want });
};

const STORE = 'data/timat-projects.json';
const FORM = 'docs/form-template/8412_SAMR_MAT FORM - BLANK.xlsx';
if (!existsSync(STORE)) { console.log('BO QUA: không thấy store trong data/'); process.exit(0); }
const store = JSON.parse(readFileSync(STORE, 'utf8'));
const project = (store.projects || store).find((p) => p.extract?.mapping && p.sources?.tracking?.[0]?.storedName);
if (!project) { console.log('BO QUA: data/ chưa có dự án nào đủ Tracking + cấu hình'); process.exit(0); }
const trackingName = project.sources.tracking[0].storedName;
const TRACKING = `data/uploads/${project.id}/tracking/${trackingName}`;
if (!existsSync(TRACKING)) { console.log('BO QUA: không thấy file Tracking trong data/uploads/'); process.exit(0); }
const sha = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
const untouched = [sha(STORE), sha(TRACKING)];

const base = structuredClone(project.extract);
const HR = base.headerRow;
const M = base.mapping;
const read = (bytes, name) => xlsx.readWorkbook(arrayBufferOf(Buffer.from(bytes)), name, { lazyImages: true });
const BOM = Buffer.from([0xef, 0xbb, 0xbf]);
const csv = (grid) => Buffer.concat([BOM, Buffer.from(excelText(grid, ','), 'utf8')]);
const xbytes = readFileSync(TRACKING);

/* ------------------------------------------------ 1. cùng file nạp lại */
let plan = up.planTrackingUpdate({ oldWorkbook: await read(xbytes, trackingName), newWorkbook: await read(xbytes, trackingName), newName: trackingName, extract: base });
let res = up.resolveTrackingUpdate(plan);
/*
 * Mapping mang **mot ngan cho moi vung** cua `ZONES`, ke ca vung chua gan
 * truong nao (1.3.26). Truoc day danh sach vung duoc go tay va thieu han
 * `agreement`, nen du an co gan truong cho vung Hop dong la ghi vao
 * `undefined` — app tat ngay giua lan dong bo.
 */
/*
 * Mapping mang mot ngan cho **moi** vung cua `ZONES`, ke ca vung chua gan
 * truong nao. So sanh "giu nguyen" vi the bo qua ngan rong: cai phai giu la
 * tung truong tro dung cot cu, khong phai hinh dang cua object.
 */
const coGan = (mapping) => Object.fromEntries(
  Object.entries(mapping || {}).filter(([, fields]) => Object.keys(fields || {}).length),
);
check('cung file: vung giu nguyen', res.extract.zones, base.zones);
check('cung file: mapping giu nguyen', coGan(res.extract.mapping), coGan(base.mapping));
check('cung file: 70 ma, khong ma nao doi / moi / mat',
  [res.report.records.same, res.report.records.changed.length, res.report.records.arrived.length, res.report.records.gone.length], [70, 0, 0, 0]);
check('cung file: khong co gi phai quyet', [res.pending.renames.length, res.pending.guesses.length], [0, 0]);
check('cung file: don mapping + do thi di theo', [JSON.stringify(res.extract.mappingRules) === JSON.stringify(base.mappingRules), !!res.extract.canvas], [true, true]);

/* ------------------------------------------------ 2. .xlsx → .csv */
const grid = await excelGrid(xbytes, base.sheet);
plan = up.planTrackingUpdate({ oldWorkbook: await read(xbytes, trackingName), newWorkbook: await read(csv(grid), 'Material Spec REV09.csv'), newName: 'Material Spec REV09.csv', extract: base });
res = up.resolveTrackingUpdate(plan);
check('xlsx -> csv: sheet va dong tieu de', [res.extract.sheet, res.extract.headerRow], ['Material Spec REV09', HR]);
check('xlsx -> csv: mapping giu nguyen', coGan(res.extract.mapping), coGan(base.mapping));
/* CSV không mang ảnh: mã nào có ảnh thì đổi ở số ảnh — và phải được nói ra; phần chữ thì không mã nào đổi. */
const textChanged = res.report.records.changed.filter((c) => c.diffs.some((d) => !d.path.endsWith('.images'))).length;
const imageOnly = res.report.records.changed.length - textChanged;
check('xlsx -> csv: khong ma nao doi chu', [res.report.records.same + imageOnly, textChanged], [70, 0]);
check('xlsx -> csv: mat anh duoc bao ra', imageOnly > 0, true);

/* ------------------------------------------------ 3. một REV giả */
const rowOf = (g, code) => g.findIndex((r) => (r[M.common.code] || '').trim() === code);
const oldGrid = grid.map((r) => [...r]);
const edits = {};
const hand = (code, col, value) => { edits[`${rowOf(oldGrid, code)}:${col}`] = value; };
hand('SA-MT01', M.proposal.details, 'SỬA TAY MT01');          // file không đổi ô này    → giữ, đi theo dòng + cột
hand('SA-ST02', M.contract.details, 'SỬA TAY ST02');          // file mới cũng đổi ô này → giữ, báo ra
hand('SA-ST05', M.proposal.details, 'SỬA TAY ST05');          // mã bị bỏ               → không còn chỗ, lưu lại
hand('SA-GL01', M.proposal.manufacturer, 'GIÁ TRỊ MỚI GL01'); // file mới ghi đúng thế  → thừa, bỏ
const oldExtract = { ...base, sheet: 'Material Spec', edits: { 'Material Spec': edits } };

let g = oldGrid.map((r) => [...r]);
g[rowOf(g, 'SA-ST02')][M.contract.details] = 'Type: Marble\nCode: Napoli green REV09';
g[rowOf(g, 'SA-GL02')][M.proposal.manufacturer] = 'NCC mới REV09';
g[rowOf(g, 'SA-GL01')][M.proposal.manufacturer] = 'GIÁ TRỊ MỚI GL01';
const oldLead = g[HR][M.review.leadtime];
g[HR][M.review.leadtime] = 'Leadtime';
g.splice(rowOf(g, 'SA-ST05'), 1);
const fresh = (code, item) => { const r = Array(g[HR].length).fill(''); r[M.common.no] = '99'; r[M.common.item] = item; r[M.common.code] = code; r[M.contract.details] = 'Type: Test'; return r; };
g.splice(rowOf(g, 'SA-ST02') + 1, 0, fresh('SA-XX98', 'Vật liệu mới 1'), fresh('SA-XX99', 'Vật liệu mới 2'));
const ins = M.contract.details + 1;
g = g.map((r, at) => [...r.slice(0, ins), at === HR ? 'Finish' : '', ...r.slice(ins)]);

const NEW = 'Material Spec - REV09.csv';
const bookOld = await read(csv(oldGrid), 'Material Spec.csv');
const bookNew = await read(csv(g), NEW);
plan = up.planTrackingUpdate({ oldWorkbook: bookOld, newWorkbook: bookNew, newName: NEW, extract: oldExtract });
res = up.resolveTrackingUpdate(plan);
check('doi ten cot la doan, cho nguoi dung xac nhan', res.pending.renames.map((r) => `${r.fromLabel} → ${r.toLabel}`), [`${oldLead} → Leadtime`]);

const rejected = up.resolveTrackingUpdate(plan, { renames: { [M.review.leadtime]: false } });
check('bac doi ten: vai Leadtime mat cot, Ti-MAT doan cot moi va cho xac nhan',
  rejected.pending.guesses.map((l) => `${l.role}→${l.guess?.label}`), ['review.leadtime→Leadtime']);

const choices = { renames: { [M.review.leadtime]: true } };
res = up.resolveTrackingUpdate(plan, choices);
check('xac nhan xong thi het cho', [res.pending.renames.length, res.pending.guesses.length], [0, 0]);
check('cot moi vao vung de bai', res.report.columns.added.map((a) => `${a.label}:${a.zone}`), ['Finish:contract']);
check('vung dich theo cot chen', res.extract.zones, { commonEnd: 3, proposalStart: 9, reviewStart: 12 });
check('mapping tra lai theo tieu de', res.extract.mapping, {
  common: { code: 3, item: 1, location: 2, no: 0 },
  contract: { details: 4, manufacturer: 6, imageRef: 7 },
    agreement: {},
  proposal: { details: 9, manufacturer: 10, image: 11 },
  review: { leadtime: 12, coCq: 13, remarks: 14, evaluation: 15 },
});
check('ma moi / ma khong con', [res.report.records.arrived, res.report.records.gone], [['SA-XX98', 'SA-XX99'], ['SA-ST05']]);
check('chi SA-GL02 doi (o sua tay thang file)', res.report.records.changed.map((c) => c.code), ['SA-GL02']);
const e = res.report.edits;
check('o sua tay: giu / file cung doi / khong con cho / thua',
  [e.kept, e.conflicts.map((c) => c.code), e.lost.map((l) => l.code), e.redundant], [2, ['SA-ST02'], ['SA-ST05'], 1]);
check('sua tay MT01 di theo dong + cot moi',
  res.extract.edits['Material Spec - REV09'][`${rowOf(g, 'SA-MT01')}:${M.proposal.details + 1}`], 'SỬA TAY MT01');
check('o sua tay mat cho duoc luu lai, khong mat im', res.extract.lostEdits.map((l) => l.value), ['SỬA TAY ST05']);
check('vat lieu khong ma: khoa row-N dich theo dong', [res.keyMap['row-89'], res.keyMap['row-94']], ['row-90', 'row-95']);

const takeFile = up.resolveTrackingUpdate(plan, { ...choices, takeFile: new Set([e.conflicts[0].key]) });
check('chon lay gia tri file moi: SA-ST02 doi theo file', takeFile.report.records.changed.map((c) => c.code).sort(), ['SA-GL02', 'SA-ST02']);

const { patch } = up.remapProjectKeys({ formEdits: { 'row-89': { a: 1 }, 'SA-GL01': { b: 2 } }, hiddenMaterials: ['row-94', 'SA-ST05'] }, res.keyMap);
check('du lieu du an theo khoa row-N di theo', [Object.keys(patch.formEdits), patch.hiddenMaterials], [['row-90', 'SA-GL01'], ['row-95', 'SA-ST05']]);

/* ---- bàn mapping + đơn mapping: vật liệu không đổi thì đồ thị nói y như cũ */
const formBook = await xlsx.readWorkbook(arrayBufferOf(readFileSync(FORM)), 'form.xlsx');
const freshForm = tree.formTableFromLayout({ id: tree.fileKey('form', 'form.xlsx'), name: 'form.xlsx' }, tree.readFormLayout(formBook), { x: 480, y: 0 });

const oldCanvas = fromJson(base.canvas);
const oldTrack = oldCanvas.nodes.find((n) => n.id === tree.TRACKING_TABLE);
const oldRows = xlsx.withEdits(bookOld.sheets[0].rows, edits);
const oldRecords = buildRecords(xlsx.dataRows(oldRows, HR), M, new Map());
const oldGraph = refreshGraph(oldCanvas.nodes, oldCanvas.edges, freshForm, base.mappingRules || null);
const wiredOld = graphValues(oldGraph.nodes, oldGraph.edges, new Map([[`${oldTrack.data.fileId}::${oldTrack.data.sheetName}`, { rows: oldRows }]]), oldRecords);

const newSheet = bookNew.sheets[0];
const newRows = xlsx.withEdits(newSheet.rows, res.extract.edits[newSheet.name]);
const newRecords = buildRecords(xlsx.dataRows(newRows, res.extract.headerRow), res.extract.mapping, new Map());
const refreshed = up.refreshCanvasTracking(base.canvas, { fileName: NEW, workbook: bookNew, sheet: newSheet, rows: newRows, mapping: res.extract.mapping });
const newCanvas = fromJson(refreshed.canvas);
const newTrack = newCanvas.nodes.find((n) => n.id === tree.TRACKING_TABLE);
check('node Tracking tro sang file moi', newTrack.data.fileId, tree.fileKey('tracking', NEW));
check('Manufacturer de bai nay doc cot G', newTrack.data.fields.find((f) => f.key === 'contract.manufacturer').ref.replace(/\d.*$/, ''), 'G');
const newGraph = refreshGraph(newCanvas.nodes, newCanvas.edges, freshForm, res.extract.mappingRules || null);
const wiredNew = graphValues(newGraph.nodes, newGraph.edges, new Map([[`${newTrack.data.fileId}::${newTrack.data.sheetName}`, { rows: newRows }]]), newRecords);

check('do thi co gia tri that de so', Object.keys(wiredOld).length > 50, true);
const sameKey = (key) => (key.startsWith('row-') ? res.keyMap[key] : key);
const drift = Object.keys(wiredOld)
  .filter((key) => !['SA-GL02', 'SA-ST05'].includes(key))
  .filter((key) => JSON.stringify(wiredOld[key]) !== JSON.stringify(wiredNew[sameKey(key)]));
check('ban mapping: vat lieu khong doi -> do thi noi y nhu cu', drift, []);
check('ban mapping: SA-GL02 doc gia tri moi', wiredNew['SA-GL02']?.manufacturer?.answer, 'NCC mới REV09');

/* ---- file xuất: chỉ đổi đúng chỗ đã đổi */
const exportOf = async (records, wired) => {
  const out = await buildMatWorkbook(arrayBufferOf(readFileSync(FORM)), { records, graphValues: wired, onProgress() {} });
  return xlsx.readWorkbook(await out.blob.arrayBuffer(), 'out.xlsx');
};
const [outOld, outNew] = [await exportOf(oldRecords, wiredOld), await exportOf(newRecords, wiredNew)];
const namesOld = outOld.sheets.map((s) => s.name);
const namesNew = outNew.sheets.map((s) => s.name);
const differing = outOld.sheets.filter((s) => {
  const t = outNew.sheets.find((x) => x.name === s.name);
  return t && JSON.stringify(s.rows) !== JSON.stringify(t.rows);
}).map((s) => s.name);
check('file xuat: chi sheet SA-GL02 khac', differing, ['SA-GL02']);
check('file xuat: sheet them / bot',
  [namesNew.filter((n) => !namesOld.includes(n)), namesOld.filter((n) => !namesNew.includes(n))], [['SA-XX98', 'SA-XX99'], ['SA-ST05']]);

/* ------------------------------------------------ 4. file khác hẳn */
plan = up.planTrackingUpdate({ oldWorkbook: bookOld, newWorkbook: formBook, newName: 'form.xlsx', extract: oldExtract });
check('file khac han: bao la Tracking khac', plan.looksDifferent, true);

check('khong ghi vao data/', [sha(STORE), sha(TRACKING)], untouched);

const failed = results.filter((r) => !r.ok);
results.forEach((r) => console.log(`${r.ok ? 'OK  ' : 'SAI '} ${r.name}${r.ok ? '' : `  got=${JSON.stringify(r.got)} want=${JSON.stringify(r.want)}`}`));
console.log(`\n${results.length - failed.length}/${results.length} dat`);
process.exit(failed.length ? 1 : 0);
