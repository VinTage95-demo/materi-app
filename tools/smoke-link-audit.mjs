/*
 * Soát dây mapping: dây nào trả về chữ thật, dây nào là dây ảo (1.3.21, user 14/10).
 *
 * Nguyên do: dự án 8443 có 19 dây trên bàn, nhìn thì đủ màu, mà file xuất ra
 * trống trơn — mọi bảng nguồn vẫn trỏ vào file Tracking của dự án 8091.
 *
 * Bài này khoá bốn điều:
 *   1. dây trỏ vào file/sheet khác được chỉ mặt, và **không** bị đếm nhầm là tốt;
 *   2. dây trỏ đúng nguồn nhưng cột rỗng, hoặc quy tắc không ra chữ, cũng bị bắt;
 *   3. dây ra chữ thì đếm đúng số mã;
 *   4. trỏ lại nguồn thì dây đi theo, không mất dây nào.
 *
 * Chạy: node tools/smoke-link-audit.mjs
 */
import { readFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { installDom, arrayBufferOf } from './node-env.mjs';

installDom();
globalThis.createImageBitmap = globalThis.createImageBitmap || (async () => ({ width: 1, height: 1, close() {} }));
const src = (p) => import(pathToFileURL(`${process.cwd()}/src/${p}`).href);
const { auditLinks, rebindTrackingSources, rebindEdges, columnOfRef } = await src('canvas/linkAudit.js');
const { fileKey } = await src('canvas/tree.js');
const x = await src('xlsx.js');
const t = await src('tracking.js');

let pass = 0;
let fail = 0;
const ok = (cond, label, detail = '') => {
  if (cond) { pass += 1; console.log(`OK   ${label}`); } else { fail += 1; console.log(`SAI  ${label}${detail ? ` — ${detail}` : ''}`); }
};

ok(columnOfRef('F9:F123') === 5 && columnOfRef('AA1:AA9') === 26 && columnOfRef('') === null, 'doc duoc cot tu vung o');

/* ------------------------------------------------ bàn dựng tay, đủ bốn kiểu dây */
const TRACKING = 'Tracking.xlsx';
const SHEET = 'Material Spec';
const sourceId = `tbl::${fileKey('tracking', TRACKING)}::${SHEET}`;
const form = {
  id: 'tbl::form',
  data: {
    kind: 'output',
    fields: [
      { key: 'D9', formRow: 'brand', side: 'contract' },
      { key: 'D13', formRow: 'model', side: 'contract' },
      { key: 'D15', formRow: 'technical', side: 'contract' },
      { key: 'D11', formRow: 'manufacturer', side: 'contract' },
    ],
  },
};
const source = {
  id: sourceId,
  data: {
    kind: 'source',
    fileId: fileKey('tracking', TRACKING),
    sheetName: SHEET,
    fields: [
      { key: 'F', label: 'Details', ref: 'F2:F9' },
      { key: 'G', label: 'Supplier', ref: 'G2:G9' },
      { key: 'H', label: 'Cột trống', ref: 'H2:H9' },
    ],
  },
};
/* Bảng nguồn của dự án khác — đúng tình huống 8443 chép bàn của 8091. */
const stale = {
  id: 'tbl::tracking:file-cu.xlsx::FOH_FF&E',
  data: {
    kind: 'source',
    fileId: fileKey('tracking', 'file-cu.xlsx'),
    sheetName: 'FOH_FF&E',
    fields: [{ key: 'I', label: 'Description', ref: 'I9:I99' }],
  },
};
const edge = (id, node, handle, cell, data = {}) => ({ id, source: node, sourceHandle: handle, target: 'tbl::form', targetHandle: cell, data });
const edges = [
  edge('e-brand', sourceId, 'F', 'D9', { rule: 'named', arg: 'brand, thuong hieu' }),
  edge('e-model', sourceId, 'F', 'D13', { rule: 'named', arg: 'khong-co-nhan-nay' }),
  edge('e-tech', sourceId, 'F', 'D15'),
  edge('e-empty', sourceId, 'H', 'D11'),
  edge('e-stale', stale.id, 'I', 'D11'),
];
const rows = [
  ['', '', '', '', '', 'Tiêu đề', 'Nhà cung cấp', ''],
  ['', '', '', '', '', 'Brand: An Cường\nLoại: Laminate', 'An Cường', ''],
  ['', '', '', '', '', 'Brand: Formica\nLoại: Laminate', 'Formica', ''],
  ['', '', '', '', '', 'Brand: Wilson\nLoại: Laminate', 'Wilson', ''],
];
const records = [{ key: 'a', sourceRow: 1 }, { key: 'b', sourceRow: 2 }, { key: 'c', sourceRow: 3 }];

const audit = auditLinks({ nodes: [form, source, stale], edges, rows, records, trackingName: TRACKING, sheetName: SHEET });
const byId = Object.fromEntries(audit.links.map((l) => [l.id, l]));
ok(audit.total === 5 && audit.records === 3, 'dem dung so day va so ma', `${audit.total} day · ${audit.records} ma`);
ok(byId['e-brand'].status === 'ok' && byId['e-brand'].out === 3, 'day ra chu: dem dung so ma', JSON.stringify(byId['e-brand']));
ok(byId['e-tech'].status === 'ok' && byId['e-tech'].out === 3, 'day nguyen o van tinh la ra chu');
ok(byId['e-model'].status === 'dead' && /quy tắc/.test(byId['e-model'].reason), 'quy tac khong khop thi bat duoc', byId['e-model'].reason);
ok(byId['e-model'].raw === 3, 'van noi ro cot co chu hay khong', String(byId['e-model'].raw));
ok(byId['e-empty'].status === 'dead' && /không có chữ/.test(byId['e-empty'].reason), 'cot rong thi bat duoc', byId['e-empty'].reason);
ok(byId['e-stale'].status === 'dead' && /file Tracking khác/.test(byId['e-stale'].reason), 'day tro vao file khac thi chi mat duoc', byId['e-stale'].reason);
ok(byId['e-stale'].raw === 0 && byId['e-stale'].out === 0, 'khong dem tren file khac');
ok(audit.dead.length === 3 && audit.wrongSource.length === 1, 'gom dung nhom', `${audit.dead.length} chet · ${audit.wrongSource.length} sai nguon`);

/* Sheet khác của cùng file cũng là dây ảo. */
const otherSheet = { ...source, id: `tbl::${fileKey('tracking', TRACKING)}::General info`, data: { ...source.data, sheetName: 'General info' } };
const audit2 = auditLinks({
  nodes: [form, otherSheet], edges: [edge('e-other', otherSheet.id, 'F', 'D9')], rows, records, trackingName: TRACKING, sheetName: SHEET,
});
ok(audit2.dead.length === 1 && /sheet khác/.test(audit2.dead[0].reason), 'sheet khac cung la day ao', audit2.dead[0]?.reason);

/* Trỏ lại nguồn: dây đi theo, không mất dây nào. */
const nodes = [form, source, stale];
const { nodes: rebound, changed, moved } = rebindTrackingSources(nodes, { trackingName: TRACKING, sheetName: SHEET });
ok(changed === 1, 'tro lai dung mot bang nguon lac', String(changed));
const sources = rebound.filter((n) => n.data?.kind === 'source');
ok(sources.length === 1 && sources[0].id === sourceId, 'gop ve mot bang cho mot sheet', JSON.stringify(sources.map((n) => n.id)));
ok(sources[0].data.fields.map((f) => f.key).join(',') === 'F,G,H,I', 'gom du truong cua ca hai bang', sources[0].data.fields.map((f) => f.key).join(','));
const movedEdges = rebindEdges([edge('e-stale', stale.id, 'I', 'D11'), edge('e-keep', sourceId, 'F', 'D9')], moved);
ok(movedEdges[0].source === sourceId && movedEdges[1].source === sourceId, 'day di theo bang nguon', JSON.stringify(movedEdges.map((e2) => e2.source)));
ok(movedEdges[0].sourceHandle === 'I' && movedEdges[0].targetHandle === 'D11', 'giu nguyen cot va o dich');
const after = auditLinks({ nodes: rebound, edges: movedEdges, rows, records, trackingName: TRACKING, sheetName: SHEET });
ok(after.wrongSource.length === 0, 'tro lai xong thi het day sai nguon', JSON.stringify(after.wrongSource.map((l) => l.cell)));

/* ------------------------------------------------ bàn thật của dự án trong app */
const W = `${process.env.APPDATA}/Ti-MAT/workspace/data`;
const storeFile = `${W}/timat-projects.json`;
const project = existsSync(storeFile)
  ? (JSON.parse(readFileSync(storeFile, 'utf8')).projects || []).find((p) => (p.extract?.canvas?.edges || []).length)
  : null;
if (!project) {
  console.log('BO QUA ban that: khong thay du an nao co day');
} else {
  const e = project.extract;
  const trackingSource = project.sources.tracking[0];
  const book = await x.readWorkbook(
    arrayBufferOf(readFileSync(`${W}/uploads/${project.id}/tracking/${trackingSource.storedName}`)),
    trackingSource.name,
    { lazyImages: true },
  );
  const sheet = book.sheets.find((s) => s.name === e.sheet) || book.sheets[0];
  const realRows = x.withEdits(sheet.rows, e.edits?.[sheet.name]);
  const realRecords = t.buildRecords(x.dataRows(realRows, e.headerRow), e.mapping, new Map(), { fields: e.customFields || [], mapping: e.customMapping || {} }, { splitCodes: !!e.splitCodes });
  const real = auditLinks({
    nodes: e.canvas.nodes, edges: e.canvas.edges, rows: realRows, records: realRecords,
    trackingName: trackingSource.name, sheetName: e.sheet,
  });
  console.log(`\nban that (${project.name}): ${real.total} day · ${real.records} ma · ${real.dead.length} day khong ra chu · ${real.wrongSource.length} day sai nguon`);
  real.dead.slice(0, 6).forEach((link) => console.log(`   ${link.cell} ← ${link.column || '?'} (${link.source}): ${link.reason}`));
  ok(real.total === e.canvas.edges.filter((edge) => edge.target === 'tbl::form').length, 'soat het day vao form', `${real.total}`);
  ok(real.links.every((link) => link.status === 'ok' || link.reason), 'day chet nao cung co ly do');
  ok(real.links.filter((l) => l.status === 'ok').every((l) => l.out > 0), 'day duoc tinh la tot thi phai ra chu that');
}

console.log(`\n${pass}/${pass + fail} dat`);
process.exit(fail ? 1 : 0);
