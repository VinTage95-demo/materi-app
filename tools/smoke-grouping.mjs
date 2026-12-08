/*
 * Phân nhóm cột: soát lệch, và gán tay không bị máy đoán đè (1.3.14).
 *
 * Bài này khoá đúng hai điều người dùng đòi ngày 26/09:
 *   1. Tracking lệch bố cục thì Ti-MAT **nói ra** kèm bằng chứng đếm được,
 *      chứ không im lặng dựng hồ sơ theo phỏng đoán sai;
 *   2. ô đã chốt tay thì kéo ranh giới vùng, đoán lại kiểu gì cũng **không đổi**.
 *
 * Chạy: node tools/smoke-grouping.mjs
 */
import { readFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { installDom, arrayBufferOf } from './node-env.mjs';

installDom();
const src = (p) => import(pathToFileURL(`${process.cwd()}/src/${p}`).href);
const t = await src('tracking.js');
const x = await src('xlsx.js');

let pass = 0;
let fail = 0;
const ok = (cond, label, detail = '') => {
  if (cond) { pass += 1; console.log(`OK   ${label}`); } else { fail += 1; console.log(`SAI  ${label}${detail ? ` — ${detail}` : ''}`); }
};

/* ------------------------------------------------ bảng dựng tay, đủ tình huống */
const header = ['No.', 'Code/Mã', 'Location/Vị trí', 'Details/Thông tin', '', 'Supplier/ Nhà cung cấp', 'Details/Thông tin', '', 'Nhà cung cấp', 'Origin/ Xuất xứ'];
const body = [
  ['1', 'SA-TL01', 'Lobby', 'Description/ Mô tả :', 'Porcelain tile', 'Đồng Tâm', 'Description/ Mô tả :', 'Porcelain tile', 'Vietceramic', 'Việt Nam'],
  ['2', 'SA-TL02', 'Lobby', 'Description/ Mô tả :', 'Marble', 'Đồng Tâm', 'Description/ Mô tả :', 'Marble', 'Vietceramic', 'Ý'],
  ['3', 'SA-TL03', 'Room', 'Description/ Mô tả :', 'Granite', 'Đồng Tâm', 'Description/ Mô tả :', 'Granite', 'Vietceramic', 'Ý'],
  ['4', 'SA-TL04', 'Room', 'Description/ Mô tả :', 'Wood', 'Đồng Tâm', 'Description/ Mô tả :', 'Wood', 'Vietceramic', 'Việt Nam'],
];
const rows = [header, ...body];
const columns = x.sheetColumns(rows, 0, []);

/* Ranh giới đoán sai: vùng Chung chỉ có cột A (đúng kiểu Tracking RNSVN). */
const badZones = { commonEnd: 0, proposalStart: 8, reviewStart: 9 };
const badMapping = t.guessZoneMapping(columns, badZones, rows, 0);
ok(badMapping.common.code === undefined, 'ranh gioi sai: cot ma that nam ngoai vung Chung nen khong ai gan', JSON.stringify(badMapping.common));

const issues = t.reviewGrouping({ columns, zones: badZones, mapping: badMapping, rows, headerRow: 0 });
const missing = issues.find((i) => i.id === 'code-missing');
ok(!!missing, 'thieu cot ma thi noi ra', issues.map((i) => i.id).join(', '));
ok(missing?.fix?.column === 1, 'de nghi dung cot B (Code/Ma) lam ma vat lieu', JSON.stringify(missing?.fix));

/* Cột mã trỏ nhầm sang cột số thứ tự: phải nói ra kèm con số. */
const wrongCode = { ...badMapping, common: { ...badMapping.common, code: 0 } };
const codeIssue = t.reviewGrouping({ columns, zones: badZones, mapping: wrongCode, rows, headerRow: 0 })
  .find((i) => i.id === 'code-suspect');
ok(!!codeIssue, 'soat ra duoc cot ma dang tro nham');
ok(codeIssue?.fix?.column === 1, 'de nghi doi sang cot B', JSON.stringify(codeIssue?.fix));
ok(/\d+% ô là mã vật liệu/.test(codeIssue?.text || ''), 'cau canh bao co bang chung dem duoc', codeIssue?.text);

/* Chốt tay cột mã: đoán lại kiểu gì cũng giữ nguyên. */
const pinnedMapping = { ...badMapping, common: { ...badMapping.common, code: 1 } };
const keep = { mapping: pinnedMapping, pinned: ['common.code'] };
const again = t.guessZoneMapping(columns, badZones, rows, 0, keep);
ok(again.common.code === 1, 'da chot tay: doan lai van giu cot B', JSON.stringify(again.common));

const otherZones = { commonEnd: 2, proposalStart: 6, reviewStart: 9 };
const moved = t.guessZoneMapping(columns, otherZones, rows, 0, keep);
ok(moved.common.code === 1, 'keo ranh gioi vung: o da chot khong bi doan de', JSON.stringify(moved.common));
ok(moved.proposal.details === 6 && moved.proposal.manufacturer === 8, 'phan con lai van duoc doan binh thuong', JSON.stringify(moved.proposal));
ok(t.reviewGrouping({ columns, zones: badZones, mapping: { ...wrongCode, common: { ...wrongCode.common, code: 0 } }, pinned: ['common.code'], rows, headerRow: 0 })
  .every((i) => i.id !== 'code-suspect'), 'chot tay roi thi thoi canh bao cot ma');

/* Cột đã chốt không bị trường khác giành. */
const grabbed = t.guessZoneMapping(columns, { commonEnd: 9, proposalStart: 9, reviewStart: 9 }, rows, 0, {
  mapping: { common: { location: 1 } }, pinned: ['common.location'],
});
ok(grabbed.common.location === 1 && grabbed.common.code !== 1, 'cot da chot khong bi truong khac gianh', JSON.stringify(grabbed.common));

/* Khối bắt buộc rỗng thì phải kêu. */
const emptyZone = t.reviewGrouping({
  columns, zones: badZones, mapping: { ...badMapping, proposal: {} }, rows, headerRow: 0,
});
ok(emptyZone.some((i) => i.id === 'zone-empty-proposal'), 'khoi De trinh rong thi noi ra', emptyZone.map((i) => i.id).join(', '));

/* Một cột dùng cho hai khối → hai bên luôn "trùng khớp" giả. */
const shared = t.reviewGrouping({
  columns,
  zones: badZones,
  mapping: { common: { code: 1 }, contract: { details: 3 }, proposal: { details: 3 }, agreement: {}, review: {} },
  rows,
  headerRow: 0,
});
ok(shared.some((i) => i.id === 'column-shared-3'), 'mot cot cho ca hai khoi thi canh bao', shared.map((i) => i.id).join(', '));

/* Dòng ngay dưới tiêu đề toàn số → nghi dòng thống kê. */
const statRows = [header, ['170', '150', '145', '142', '99%', '141', '143', '137', '109', '88'], ...body];
const statIssues = t.reviewGrouping({ columns, zones: badZones, mapping: badMapping, rows: statRows, headerRow: 0 });
ok(statIssues.some((i) => i.id === 'header-row'), 'dong thong ke ngay duoi tieu de thi noi ra', statIssues.map((i) => i.id).join(', '));

/* ------------------------------------------------ Tracking thật của dự án RFA */
const W = `${process.env.APPDATA}/Ti-MAT/workspace/data`;
const storeFile = `${W}/timat-projects.json`;
const project = existsSync(storeFile)
  ? (JSON.parse(readFileSync(storeFile, 'utf8')).projects || []).find((p) => /RNSVN/i.test(p.sources?.tracking?.[0]?.name || ''))
  : null;
if (!project) {
  console.log('BO QUA phan Tracking that: khong thay du an RNSVN trong app da cai');
} else {
  globalThis.createImageBitmap = globalThis.createImageBitmap || (async () => ({ width: 1, height: 1, close() {} }));
  const e = project.extract;
  const source = project.sources.tracking[0];
  const book = await x.readWorkbook(arrayBufferOf(readFileSync(`${W}/uploads/${project.id}/tracking/${source.storedName}`)), source.name, { lazyImages: true });
  const sheet = book.sheets.find((s) => s.name === e.sheet) || book.sheets[0];
  const cols = x.sheetColumns(sheet.rows, e.headerRow ?? 0, sheet.images);
  const found = t.reviewGrouping({
    columns: cols, zones: e.zones, mapping: e.mapping, pinned: e.mappingPinned || [], rows: sheet.rows, headerRow: e.headerRow ?? 0,
  });
  console.log(`\nTracking that (${source.name}): ${found.length} diem can xem`);
  found.forEach((i) => console.log(`  [${i.level}] ${i.text}${i.fix ? ` → ${i.fix.label}` : ''}`));
  /*
   * Không khoá theo một lỗi cố định: dự án thật là dữ liệu sống, người dùng sửa
   * được bất cứ lúc nào (và đã sửa cột mã bằng chính bảng Phân nhóm cột). Khoá
   * theo **tính nhất quán**: ghim rồi thì thôi cảnh báo, khối rỗng thì phải kêu.
   */
  ok(Array.isArray(found) && found.every((i) => i.id && i.level && i.text), 'Tracking that: moi diem deu co id/muc/cau giai thich');
  const pinnedCode = (e.mappingPinned || []).includes('common.code');
  ok(!pinnedCode || found.every((i) => i.id !== 'code-suspect'), 'Tracking that: cot ma da ghim thi thoi canh bao');
  const emptyRequired = ['contract', 'proposal'].filter((zone) => !Object.keys(e.mapping?.[zone] || {}).length);
  ok(emptyRequired.every((zone) => found.some((i) => i.id === `zone-empty-${zone}`)), 'Tracking that: khoi bat buoc con rong thi deu duoc keu', JSON.stringify(emptyRequired));
}

console.log(`\n${pass}/${pass + fail} dat`);
process.exit(fail ? 1 : 0);
