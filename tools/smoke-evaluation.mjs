// Kiểm đánh giá theo từng dòng MAT (1.2.0).
// Phần 1: luật trên bản ghi dựng tay. Phần 2: xuất thật trên dự án 8412 trong app đã cài (chỉ đọc; thiếu thì bỏ qua).
import { readFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { installDom, arrayBufferOf } from './node-env.mjs';

installDom();
const src = (p) => import(pathToFileURL(`${process.cwd()}/src/${p}`).href);
const ev = await src('matEvaluation.js');
const mf = await src('matForm.js');
const JSZip = (await import('jszip')).default;

let pass = 0;
let fail = 0;
const ok = (cond, label, detail = '') => {
  if (cond) { pass += 1; console.log(`OK   ${label}`); } else { fail += 1; console.log(`FAIL ${label}${detail ? ` — ${detail}` : ''}`); }
};
const templates = ev.mergeTemplates([]);
const row = (key) => mf.formRows.find((r) => r.key === key);
const rec = (contract, proposal, extra = {}) => ({
  key: extra.key || 'X', code: extra.key || 'X', item: 'Laminate', section: 'LM — LAMINATE', location: '',
  contract: { details: '', manufacturer: '', imageRef: '', images: [], ...contract },
  proposal: { details: '', manufacturer: '', image: '', images: [], ...proposal },
  review: {},
});
const judge = (r, key) => {
  const cells = ev.rowCells(row(key), r);
  return ev.resolveRow(row(key), cells, r, { templates, fallback: '' });
};

/* ---------------------------------------------------------------- luật */
const same = rec({ details: 'Type: HPL', manufacturer: 'Formica\nMs. Trang\n0934931637' }, { details: 'Type: HPL', manufacturer: 'Formica' });
ok(judge(same, 'model').kind === 'comply' && judge(same, 'model').state === 'auto', 'hai ben trung khop -> Tuan thu tu ap');
ok(judge(same, 'model').text.startsWith('Tuân thủ spec gốc.') && judge(same, 'model').text.includes('ĐẠT / APPROVED'), 'cau Tuan thu dung mau');
ok(ev.supplierChange(same).same && !ev.supplierChange(same).changed, 'Formica vs "Formica / Ms. Trang / so dt" = cung nha cung cap');
ok(judge(same, 'manufacturer').kind === 'comply', 'dong Nha san xuat cung NCC khac phan lien he -> Tuan thu');
ok(judge(same, 'warranty').kind === 'na' && judge(same, 'warranty').text === 'N/A', 'bao hanh hai ben trong -> N/A (nhu MAT mau)');

const changed = rec({ manufacturer: 'Formica\nMs. Trang\n0934931637' }, { manufacturer: 'Yên Lâm' }, { key: 'SA-LM01' });
const sup = judge(changed, 'supplier');
ok(sup.kind === 'supplierChange' && sup.state === 'pending' && sup.warn, 'Formica -> Yen Lam: de xuat Thay doi NCC, cho xac nhan, chu do', JSON.stringify(sup));
ok(sup.text.startsWith('Thay đổi nhà cung cấp so với Spec.'), 'cau Thay doi NCC dung mau');
ok(judge(changed, 'manufacturer').kind === 'supplierChange', 'dong Nha san xuat cung bao Thay doi NCC');
ok(judge(changed, 'general').kind === 'comply', 'dong khac cua ma do van Tuan thu (danh gia theo tung dong)');

const generic = rec({ manufacturer: 'Newstone' }, { manufacturer: 'Nhà cung cấp trong nước' });
ok(!ev.supplierChange(generic).changed, '"Nha cung cap trong nuoc" khong ket luan doi NCC');
const deferred = rec({ manufacturer: 'By Contractor' }, { manufacturer: 'TTT' });
ok(!ev.supplierChange(deferred).changed, '"By Contractor" -> HD de nha thau de xuat, khong phai doi NCC');
ok(!ev.supplierChange(rec({ manufacturer: 'By Art consultant' }, { manufacturer: 'FACCO' })).changed, '"By Art consultant" -> tu van chon, khong phai doi NCC');
ok(ev.supplierChange(rec({ manufacturer: 'Lepplus' }, { manufacturer: 'LEPLUS' })).same, '"Lepplus" vs "LEPLUS" = cung ten, khac chinh ta');
ok(ev.supplierChange(rec({ manufacturer: 'Vietceramic Trịnh Nam' }, { manufacturer: 'EUROTILES' })).changed, 'Vietceramic -> Eurotiles van la doi NCC');
const firm = rec({ supplierFields: { brand: 'Jotun Việt Nam' } }, { supplierFields: { brand: 'Jotun Việt Nam' } });
ok(ev.supplierChange(firm).same, 'Firm/ Thuong hieu (Tracking 8400) so theo ten cong ty');

/* xác nhận gắn với nội dung hai bên */
const cells = ev.rowCells(row('supplier'), changed);
const decision = { template: 'supplierChange', text: null, basis: ev.rowBasis(cells) };
const done = ev.resolveRow(row('supplier'), cells, changed, { templates, decision });
ok(done.state === 'confirmed' && !done.warn, 'da xac nhan -> het chu do');
const custom = ev.resolveRow(row('supplier'), cells, changed, { templates, decision: { ...decision, text: 'Câu riêng cho nhóm.' } });
ok(custom.text === 'Câu riêng cho nhóm.', 'cau sua cho ca nhom duoc ghi dung');
const moved = rec({ manufacturer: 'Formica' }, { manufacturer: 'An Cường' }, { key: 'SA-LM01' });
const stale = ev.resolveRow(row('supplier'), ev.rowCells(row('supplier'), moved), moved, { templates, decision });
ok(stale.state === 'stale' && stale.warn, 'Tracking doi sau khi xac nhan -> het hieu luc, hien lai');

const edited = ev.mergeTemplates([{ id: 'comply', text: 'Tuân thủ (câu đã sửa).' }, { id: 'mau1', label: 'Đổi màu', text: 'Đổi màu so với Spec.' }]);
ok(ev.templateText(edited, 'comply') === 'Tuân thủ (câu đã sửa).' && edited.length === ev.DEFAULT_TEMPLATES.length + 1, 'mau cau sua / them duoc, giu mau mac dinh con lai');

/* ---------------------------------------------------------------- xuất thật 8412 */
const W = `${process.env.APPDATA}/Ti-MAT/workspace/data`;
const storeFile = `${W}/timat-projects.json`;
const project = existsSync(storeFile)
  ? (JSON.parse(readFileSync(storeFile, 'utf8')).projects || []).find((p) => (p.sources?.tracking?.[0]?.storedName || '').includes('8412') && p.extract?.mapping)
  : null;
if (!project) {
  console.log('BO QUA xuat that: khong thay du an 8412 trong app da cai');
} else {
  const x = await src('xlsx.js');
  const t = await src('tracking.js');
  const tree = await src('canvas/tree.js');
  const { buildMatWorkbook } = await src('matExport.js');
  const e = project.extract;
  const book = await x.readWorkbook(arrayBufferOf(readFileSync(`${W}/uploads/${project.id}/tracking/${project.sources.tracking[0].storedName}`)), 't.xlsx', { lazyImages: true });
  const sheet = book.sheets.find((s) => s.name === e.sheet) || x.pickDataSheet(book.sheets);
  const all = t.buildRecords(x.dataRows(x.withEdits(sheet.rows, e.edits?.[sheet.name]), e.headerRow), e.mapping, new Map(), { fields: e.customFields || [], mapping: e.customMapping || {} });
  const pick = all.filter((r) => ['SA-LM01', 'SA-LM02', 'SA-TL01'].includes(r.code));
  /* Ô Form của dự án có thể đang giữ file nạp nhầm (19/09): lấy form MAT 8412 còn trên đĩa, không thì form mẫu trong docs/. */
  const candidates = [`${W}/uploads/${project.id}/form/${project.sources.form[0].storedName}`, `${W}/uploads/${project.id}/form/8412_SAMR_MAT FORM.xlsx`, 'docs/form-template/8412_SAMR_MAT FORM - BLANK.xlsx'].filter(existsSync);
  let formBuf = null;
  let formBook = null;
  for (const file of candidates) {
    const b = await x.readWorkbook(arrayBufferOf(readFileSync(file)), 'f.xlsx', { lazyImages: true });
    if (tree.readFormLayout(b)) { formBuf = readFileSync(file); formBook = b; console.log('form dung de xuat:', file.split('/').pop()); break; }
  }
  const inForm = new Set(tree.readFormLayout(formBook).items.map((i) => i.formRow?.key || i.formRow).filter(Boolean));
  const rows = mf.formRows.filter((r) => inForm.has(r.key));

  const readEval = async (result) => {
    const zip = await JSZip.loadAsync(await result.blob.arrayBuffer());
    const out = await x.readWorkbook(await result.blob.arrayBuffer(), 'o.xlsx', { lazyImages: true });
    const styles = await zip.file('xl/styles.xml').async('string');
    return { zip, out, styles };
  };
  const evalOf = (out, name, label) => {
    const s = out.sheets.find((q) => q.name === name);
    const header = s.rows.findIndex((r) => r.some((c) => /EVALUATION/i.test(c)));
    const col = s.rows[header].findIndex((c) => /EVALUATION/i.test(c));
    const r = s.rows.findIndex((cells, i) => i > header && cells.some((c) => mf.formRows.some(() => false) || String(c).includes(label)));
    return { text: String(s.rows[r]?.[col] || ''), ref: `${String.fromCharCode(65 + col)}${r + 1}` };
  };

  const rowEvaluation = { mode: 'row', templates, decisions: {} };
  const res = await buildMatWorkbook(formBuf, { records: pick, rowEvaluation });
  const { out, styles, zip } = await readEval(res);
  const lmSup = evalOf(out, 'SA-LM01', 'Nhà cung cấp');
  const lmGen = evalOf(out, 'SA-LM01', 'Mô tả chung');
  const lmWar = evalOf(out, 'SA-LM01', 'bảo hành');
  ok(lmSup.text.startsWith('Thay đổi nhà cung cấp so với Spec.'), 'xuat SA-LM01 dong Nha cung cap = Thay doi NCC', lmSup.text);
  ok(lmGen.text.startsWith('Tuân thủ spec gốc.'), 'xuat SA-LM01 dong Mo ta chung = Tuan thu', lmGen.text);
  ok(lmWar.text === 'N/A', 'xuat SA-LM01 dong Bao hanh = N/A', lmWar.text);
  const sheetPath = Object.keys(zip.files).find((p) => /worksheets\/timat1\.xml$/.test(p));
  const xml = await zip.file(sheetPath).async('string');
  const sOf = (ref) => Number(new RegExp(`<c r="${ref}"[^>]*?\\ss="(\\d+)"`).exec(xml)?.[1] ?? -1);
  const xfCount = Number(/<cellXfs count="(\d+)"/.exec(styles)?.[1] || 0);
  ok(styles.includes('FF9C0006') && res.evaluation.warnCells > 0, 'o chua xac nhan in chu do dam 9C0006', JSON.stringify(res.evaluation));
  ok(sOf(lmGen.ref) >= 0 && sOf(lmGen.ref) < xfCount - res.evaluation.warnCells, 'o Tuan thu giu kieu o cua form (khong do)');

  /* 1.2.7 — dòng lệch: câu theo tiêu đề dòng, kết luận in đậm, chữ đỏ, ô đề bài/đệ trình nền vàng, tiêu đề dòng đỏ. */
  const supRow = Number(lmSup.ref.replace(/^[A-Z]+/, ''));
  const cellXml = (ref) => new RegExp(`<c r="${ref}"[^>]*>[\\s\\S]*?</c>`).exec(xml)?.[0] || '';
  const fCell = cellXml(lmSup.ref);
  ok(/<r><rPr><b\/>[^]*?<color rgb="FFFF0000"\/>[^]*?<t xml:space="preserve">ĐẠT \/ APPROVED<\/t><\/r>/.test(fCell) && /Supplier change from the Specification\./.test(lmSup.text),
    'dong lech: ket luan in dam + chu do, cau "… change from the Specification."', fCell.slice(0, 300));
  const xfs = [.../<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/.exec(styles)[1].matchAll(/<xf\b[^>]*\/>|<xf\b[^>]*>[\s\S]*?<\/xf>/g)].map((m) => m[0]);
  const fills = [.../<fills[^>]*>([\s\S]*?)<\/fills>/.exec(styles)[1].matchAll(/<fill>[\s\S]*?<\/fill>|<fill\/>/g)].map((m) => m[0]);
  const fonts = [.../<fonts[^>]*>([\s\S]*?)<\/fonts>/.exec(styles)[1].matchAll(/<font\b[^>]*\/>|<font\b[^>]*>[\s\S]*?<\/font>/g)].map((m) => m[0]);
  const fillOf = (ref) => fills[Number(/fillId="(\d+)"/.exec(xfs[sOf(ref)] || '')?.[1] ?? -1)] || '';
  const fontOf = (ref) => fonts[Number(/fontId="(\d+)"/.exec(xfs[sOf(ref)] || '')?.[1] ?? -1)] || '';
  ok(fontOf(`D${supRow}`).includes('FFFF0000') && fontOf(`E${supRow}`).includes('FFFF0000') && !fillOf(`D${supRow}`).includes('FFFFFF00') && !fillOf(`E${supRow}`).includes('FFFFFF00'),
    'dong lech: o de bai + de trinh chu do, khong to nen vang (1.3.0)', `${fontOf(`D${supRow}`)} | ${fillOf(`D${supRow}`)}`);
  ok(fontOf(`B${supRow}`).includes('FFFF0000'), 'dong lech: tieu de dong chu do', fontOf(`B${supRow}`));
  ok(!fillOf(`D${Number(lmGen.ref.replace(/^[A-Z]+/, ''))}`).includes('FFFFFF00'), 'dong Tuan thu khong to vang');
  ok(ev.sameText('Kích thước/chủng loại: 1220x2440x0.7mm', 'Kích thước: 1220x2440x0.7mm') && ev.sameText('TRUNG QUỐC', 'China') && ev.sameText('Bronze/ Đồng', 'bronze') && !ev.sameText('LK 1189T', 'MS 996FR'),
    'so khop khong phan biet hoa/thuong, dau, Anh/Viet, nhan dau dong');

  /* 1.2.9 — SA-LM02a: "LK 1189T" ↔ "MS 996FR" đã lỡ xác nhận Tuân thủ → vẫn phải ra cảnh báo Thay đổi. */
  const brandRow = { key: 'brand', label: 'Thương hiệu/ Brand', contract: () => '', contractImages: () => [], proposalImages: () => [] };
  const brandCells = { requirement: 'LK 1189T', tracking: 'MS 996FR', requirementImages: [], answerImages: [] };
  const basisNow = ev.rowBasis(brandCells);
  const wrong = ev.resolveRow(brandRow, brandCells, pick[0], { templates, decision: { template: 'comply', text: null, basis: basisNow } });
  ok(wrong.text.startsWith('Thay đổi thương hiệu so với Spec.') && ev.isDeviation(wrong), 'xac nhan Tuan thu cu tren dong lech bi bo qua -> canh bao Thay doi', JSON.stringify(wrong));

  /* 1.3.1 — cùng nội dung khác chữ → Tuân thủ; mã/số phải y hệt. */
  const pairs = [
    ['Type: Strip tile mosaic', 'gạch mosaic', true], ['LAMINATE LK 1189T', 'LK 1189T', true], ['Đá marble', 'Marble stone', true],
    ['LK 1189T', 'MS 996FR', false], ['LK 1189T', 'LK 1189', false], ['LAMINATE', 'Melamine', false], ['5–12mm', '10.5mm', false],
  ];
  const badPairs = pairs.filter(([a, b, want]) => !!ev.similarContent(a, b) !== want);
  ok(!badPairs.length, 'so theo noi dung: mosaic/laminate/marble khop; ma, so, vat lieu khac thi lech', JSON.stringify(badPairs));
  const mosaicCells = { requirement: 'Type: Strip tile mosaic', tracking: 'gạch mosaic', requirementImages: [], answerImages: [] };
  const oldWarn = ev.resolveRow(brandRow, mosaicCells, pick[0], { templates, decision: { template: 'rowChange', text: null, basis: ev.rowBasis(mosaicCells) } });
  ok(oldWarn.kind === 'comply' && oldWarn.text.startsWith('Tuân thủ') && !ev.isDeviation(oldWarn), 'SA-TL04: xac nhan "Thay doi" cu theo de xuat may -> nay Tuan thu', JSON.stringify(oldWarn));
  const missCells = { requirement: 'Strip tile mosaic', tracking: 'N/A', requirementImages: [], answerImages: [] };
  const miss = ev.resolveRow(brandRow, missCells, pick[0], { templates, decision: { template: 'comply', text: null, basis: ev.rowBasis(missCells) } });
  ok(!miss.text.startsWith('Tuân thủ') && miss.warn, 'de bai co, de trinh trong: khong duoc Tuan thu', JSON.stringify(miss));
  /* 1.3.2 — bấm "Xác nhận N mã" (quyết định mới, v: 2) thì giữ, nhóm không nằm lại "chờ". */
  const clicked = ev.resolveRow(brandRow, missCells, pick[0], { templates, decision: { template: 'comply', text: null, basis: ev.rowBasis(missCells), v: 2 } });
  ok(clicked.state === 'confirmed' && clicked.text.startsWith('Tuân thủ'), 'xac nhan moi (v2) tren dong thieu duoc giu -> het cho', JSON.stringify(clicked));

  /* Xác nhận cả nhóm "Thay đổi NCC" của SA-LM01 → hết đỏ ở hai dòng ấy. */
  const specText = '';
  const items = ev.evaluateAll(pick, rows, { templates, decisions: {} });
  const decisions = {};
  items.filter((i) => i.result.kind === 'supplierChange').forEach((i) => {
    (decisions[i.record.key] ||= {})[i.row.key] = { template: 'supplierChange', text: null, basis: i.result.basis };
  });
  const res2 = await buildMatWorkbook(formBuf, { records: pick, rowEvaluation: { ...rowEvaluation, decisions } });
  ok(res2.evaluation.confirmed === items.filter((i) => i.result.kind === 'supplierChange').length && res2.evaluation.warnCells === res.evaluation.warnCells && res2.evaluation.deviations === res.evaluation.deviations,
    'xac nhan nhom Thay doi NCC -> dem da xac nhan dung; dong lech van chu do (1.3.0)', JSON.stringify([res.evaluation, res2.evaluation]));
  const screen = ev.evaluationStats(ev.evaluateAll(pick, rows, { templates, decisions }));
  ok(screen.confirmed === res2.evaluation.confirmed && screen.comply === res2.evaluation.comply, 'man hinh va file xuat dem cung mot so', JSON.stringify([screen, res2.evaluation]));

  /* Chế độ cũ: một câu cho cả sheet, không tô đỏ. */
  const old = await buildMatWorkbook(formBuf, { records: pick, evaluations: { [pick[0].key]: 'Câu cũ.' } });
  const o = await readEval(old);
  ok(!old.evaluation && evalOf(o.out, pick[0].code, 'Mô tả chung').text === 'Câu cũ.' && !o.styles.includes('FF9C0006'), 'che do cu (mot cau) giu nguyen');
  const full = ev.evaluationStats(ev.evaluateAll(all, rows, { templates, decisions: {} }));
  console.log(`8412 toan bo ${all.length} ma x ${rows.length} dong:`, JSON.stringify(full));
}

/* ---------------------------------------------------------------- ô Form chỉ nhận form mẫu (1.2.1) */
{
  const x = await src('xlsx.js');
  const sf = await src('slotForm.js');
  const verdictOf = async (file) => sf.formFileVerdict(await x.readWorkbook(arrayBufferOf(readFileSync(file)), file.split('/').pop(), { lazyImages: true }), file.split('/').pop());
  const MAT_FORM = 'docs/form-template/8412_SAMR_MAT FORM - BLANK.xlsx';
  if (existsSync(MAT_FORM)) ok((await verdictOf(MAT_FORM)).kind === 'mat', 'o Form nhan form MAT 8412');
  const RFA = 'C:/Users/Admin/Downloads/RFA edit.xlsx';
  if (existsSync(RFA)) ok((await verdictOf(RFA)).kind === 'slot', 'o Form nhan form RFA (o nhan gia tri)');
  const W2 = `${process.env.APPDATA}/Ti-MAT/workspace/data/uploads`;
  const wrong = existsSync(W2) ? (await import('node:fs')).readdirSync(W2).map((id) => `${W2}/${id}/form/260917_8412_SAMR_TRACKING MATERIAL.xlsm`).find(existsSync) : null;
  if (wrong) {
    const v = await verdictOf(wrong);
    ok(!v.ok && v.tracking && /TRACKING/.test(v.message), 'o Form tu choi file Tracking .xlsm nap nham, noi ro', v.message);
  } else console.log('BO QUA: khong thay file .xlsm nap nham');
}

console.log(`\n${pass}/${pass + fail} dat`);
process.exit(fail ? 1 : 0);
