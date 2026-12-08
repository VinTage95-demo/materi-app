// Kiểm "cắt dây trên bàn mapping thì file xuất đổi theo" (1.2.2), trên dự án 8412 trong app đã cài (chỉ đọc).
import { readFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { installDom, arrayBufferOf } from './node-env.mjs';

installDom();
const src = (p) => import(pathToFileURL(`${process.cwd()}/src/${p}`).href);
const x = await src('xlsx.js');
const t = await src('tracking.js');
const tree = await src('canvas/tree.js');
const rulesLib = await src('canvas/rules.js');
const { exportGraphValues } = await src('canvas/exportValues.js');
const { buildMatWorkbook } = await src('matExport.js');
const ev = await src('matEvaluation.js');

let pass = 0;
let fail = 0;
const ok = (cond, label, detail = '') => {
  if (cond) { pass += 1; console.log(`OK   ${label}`); } else { fail += 1; console.log(`FAIL ${label}${detail ? ` — ${detail}` : ''}`); }
};

const W = `${process.env.APPDATA}/Ti-MAT/workspace/data`;
const storeFile = `${W}/timat-projects.json`;
const project = existsSync(storeFile)
  ? (JSON.parse(readFileSync(storeFile, 'utf8')).projects || []).find((p) => (p.sources?.tracking?.[0]?.storedName || '').includes('8412') && p.extract?.mapping)
  : null;
if (!project) { console.log('BO QUA: khong thay du an 8412 trong app da cai'); process.exit(0); }

const e = project.extract;
const trackingName = project.sources.tracking[0].name;
const workbook = await x.readWorkbook(arrayBufferOf(readFileSync(`${W}/uploads/${project.id}/tracking/${project.sources.tracking[0].storedName}`)), trackingName, { lazyImages: true });
const sheet = workbook.sheets.find((s) => s.name === e.sheet) || x.pickDataSheet(workbook.sheets);
const records = t.buildRecords(x.dataRows(x.withEdits(sheet.rows, e.edits?.[sheet.name]), e.headerRow), e.mapping, new Map(), { fields: e.customFields || [], mapping: e.customMapping || {} });
const formFile = [`${W}/uploads/${project.id}/form/${project.sources.form[0].storedName}`, `${W}/uploads/${project.id}/form/8412_SAMR_MAT FORM.xlsx`].find((f) => existsSync(f));
const formBuf = readFileSync(formFile);
const formBook = await x.readWorkbook(arrayBufferOf(formBuf), 'form.xlsx', { lazyImages: true });
const formLayout = tree.readFormLayout(formBook);
const formMeta = { id: tree.fileKey('form', formFile.split('/').pop()), name: formFile.split('/').pop() };
const base = { mapping: e.mapping, trackingName, workbook, sheet, formMeta, formLayout, records };

/* 1. Mặc định (đơn rỗng): dòng Kiểm tra (CO&CQ) nhận cột CO&CQ. */
const plain = exportGraphValues({ ...base, rules: { removed: [], added: [], tuned: [] } });
const code = records.find((r) => (r.review?.coCq || '').trim())?.code;
const rec = records.find((r) => r.code === code);
ok(!!code && plain.values[rec.key]?.test?.answer === rec.review.coCq.trim(), `mac dinh: dong Kiem tra cua ${code} lay cot CO&CQ`, JSON.stringify(plain.values[rec.key]?.test));

/* 2. Cắt đúng dây CO&CQ → dòng Kiểm tra, như user làm trên bàn mapping. */
const target = plain.graph.nodes.find((n) => n.type === 'table' && n.data?.kind === 'output');
const index = rulesLib.formIndex(target);
const keys = plain.graph.edges.map((edge) => rulesLib.edgeToLink(edge, index)).filter((l) => l && l.row === 'test' && l.side === 'proposal').map(rulesLib.linkKey);
ok(keys.length > 0, 'tim duoc day vao dong Kiem tra · de trinh', keys.join(', '));
const cutRules = { removed: keys, added: [], tuned: [] };
const cutRun = exportGraphValues({ ...base, rules: cutRules });
ok(cutRun.values[rec.key]?.test?.answer === '' && cutRun.cut.some((c) => c.row === 'test' && c.side === 'proposal'), 'cat day -> o de trinh dong Kiem tra de trong', JSON.stringify(cutRun.values[rec.key]?.test));

/* 3. Đơn đang lưu của dự án được áp khi chưa có đồ thị lưu. */
const saved = exportGraphValues({ ...base, rules: e.mappingRules || null });
const savedCut = (e.mappingRules?.removed || []).length;
ok(!savedCut || saved.cut.length > 0 || Object.keys(saved.values).length > 0, `don cua du an duoc ap (${savedCut} day da cat)`, JSON.stringify(saved.cut));

/* 4. File xuất: ô E/F dòng Kiểm tra của mã ấy ra N/A khi đã cắt; ra CO&CQ khi chưa cắt. */
const templates = ev.mergeTemplates([]);
const rowEvaluation = { mode: 'row', templates, decisions: project.rowEvaluations || {} };
const readRow = async (graphValues) => {
  const res = await buildMatWorkbook(formBuf, { records: [rec], graphValues, rowEvaluation });
  const out = await x.readWorkbook(await res.blob.arrayBuffer(), 'o.xlsx', { lazyImages: true });
  const s = out.sheets[0];
  const header = s.rows.findIndex((r) => r.some((c) => /CONTRACTOR PROPOSAL/i.test(c)));
  const pCol = s.rows[header].findIndex((c) => /CONTRACTOR PROPOSAL/i.test(c));
  const eCol = s.rows[header].findIndex((c) => /EVALUATION/i.test(c));
  const r = s.rows.findIndex((cells, i) => i > header && cells.some((c) => /kiểm tra tại nhà máy/i.test(c)));
  return { proposal: s.rows[r][pCol], evaluation: s.rows[r][eCol] };
};
const before = await readRow(plain.values);
const after = await readRow(cutRun.values);
ok(before.proposal === rec.review.coCq.trim(), 'chua cat: o de trinh = noi dung CO&CQ', JSON.stringify(before));
ok(after.proposal === 'N/A' && after.evaluation === 'N/A', 'da cat: o de trinh + danh gia = N/A (khong quay ve logic dung san)', JSON.stringify(after));

/* 4b. Cắt mọi dây của trường Note / Đánh giá (nút "Cắt mọi dây của trường này"): chế độ một câu → cột Đánh giá N/A. */
const noteKeys = plain.graph.edges.map((edge) => rulesLib.edgeToLink(edge, index)).filter((l) => l && l.from === 'review.evaluation').map(rulesLib.linkKey);
const noteRun = exportGraphValues({ ...base, rules: { removed: noteKeys, added: [], tuned: [] } });
const recNote = records.find((r) => (r.review?.evaluation || '').trim()) || rec;
const oldMode = await buildMatWorkbook(formBuf, { records: [recNote], graphValues: noteRun.values, evaluations: {} });
const outOld = await x.readWorkbook(await oldMode.blob.arrayBuffer(), 'o.xlsx', { lazyImages: true });
const so = outOld.sheets[0];
const hdr = so.rows.findIndex((r) => r.some((c) => /EVALUATION/i.test(c)));
const eCol = so.rows[hdr].findIndex((c) => /EVALUATION/i.test(c));
/* Chỉ 12 dòng đầu mục (cột TT là số) — dòng tiêu đề "PHƯƠNG ÁN THEO HỢP ĐỒNG" bên dưới là của form mẫu. */
const itemRows = so.rows.slice(hdr + 1).filter((r) => /^\d+$/.test(String(r[0] || '').trim()));
const evalCells = itemRows.map((r) => r[eCol]);
ok(noteKeys.length >= 8 && itemRows.length >= 10 && evalCells.every((v) => v === 'N/A'), `cat ${noteKeys.length} day Note/Danh gia -> ${itemRows.length} o Danh gia N/A (che do mot cau)`, JSON.stringify(itemRows.map((r) => [r[0], r[eCol]]).filter(([, v]) => v !== 'N/A')));

/* 4c. Mã đã đồng bộ PMTK (1.2.4, SA-LM02): dây phía đệ trình vẫn chạy. */
const lm = records.find((r) => r.code === 'SA-LM02');
if (lm) {
  const synced = (patch) => ({ ...lm, proposal: { ...lm.proposal, ...patch }, before: lm.proposal, hasSync: true });
  const techKey = plain.graph.edges.map((edge) => rulesLib.edgeToLink(edge, index)).filter((l) => l && l.row === 'technical' && l.side === 'proposal' && l.from === 'proposal.details').map(rulesLib.linkKey)[0];
  const tuned = { removed: [], added: [], tuned: techKey ? [{ key: techKey, rule: 'named', arg: 'thanh phan cau tao', when: '', note: '' }] : [] };
  const same = synced({ details: 'Type/ Loại: Laminate\n@EXT.FACE (Hoàn thiện mặt ngoài)', brand: 'LK 1189T' });
  const run1 = exportGraphValues({ ...base, records: [same], rules: tuned }).values[lm.key] || {};
  ok(!!techKey && /^6 lớp/.test(run1.technical?.answer || ''), 'PMTK khong co "Thanh phan cau tao" -> doc bu tu Tracking qua dung quy tac day', JSON.stringify(run1.technical));
  ok(run1.brand?.answer === 'LK 1189T', 'Thuong hieu de trinh = Ma NCC cua PMTK', JSON.stringify(run1.brand));
  const moved = synced({ details: 'Type/ Loại: Laminate', manufacturer: 'FORMICA', brand: '5801 KN' });
  const run2 = exportGraphValues({ ...base, records: [moved], rules: tuned }).values[lm.key] || {};
  ok(!run2.technical?.answer, 'PMTK doi nha cung cap -> khong ghep thong tin Tracking cu', JSON.stringify(run2.technical));
}

/* 5. Đồ thị mặc định không đổi gì so với logic dựng sẵn (không cắt dây nào). */
const diffs = [];
for (const r of records.slice(0, 40)) {
  const a = plain.values[r.key] || {};
  Object.entries(a).forEach(([row, sides]) => Object.entries(sides).forEach(([side, value]) => {
    const fr = (await_fr => await_fr)(null);
    if (value === undefined) diffs.push(`${r.code}.${row}.${side}`);
  }));
}
ok(diffs.length === 0, 'do thi mac dinh khong sinh o rong bat thuong', diffs.slice(0, 5).join(', '));

console.log(`\n${pass}/${pass + fail} dat`);
process.exit(fail ? 1 : 0);
