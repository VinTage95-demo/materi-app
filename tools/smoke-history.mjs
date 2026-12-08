/*
 * Lịch sử chỉnh sửa có hồi quy (1.3.25, user 15/10 — "giống mục history của Photoshop").
 *
 * Ba điều phải đúng, nếu không thì nút hồi quy còn tệ hơn là không có:
 *   1. Bấm một bước thì cấu hình về **đúng** lúc ấy, kể cả những khoá bước ấy
 *      chưa có (phải bị xoá, không được để sót).
 *   2. Không đẻ bước rác: cùng một việc làm liên tục thì gộp làm một.
 *   3. Không phình vô hạn: chặn cả theo số bước lẫn theo dung lượng.
 */
import {
  TRACKED, snapshot, sameSnapshot, describe, pushStep, restorePatch, STEP_CAP, MERGE_MS,
} from '../src/history.js';

let pass = 0;
let fail = 0;
const check = (name, got, want) => {
  const a = JSON.stringify(got);
  const b = JSON.stringify(want);
  if (a === b) { pass += 1; return; }
  fail += 1;
  console.log(`SAI  ${name}  got=${a} want=${b}`);
};

/* Cấu hình kiểu thật của một dự án 8412. */
const base = {
  sheet: 'Material Spec',
  headerRow: 3,
  zones: { commonEnd: 3, proposalStart: 8, reviewStart: 11 },
  mapping: { common: { code: 3, item: 1 }, contract: { details: 4 }, proposal: { details: 8 }, review: {} },
  canvas: { nodes: [{ id: 'a' }, { id: 'b' }], edges: [{ id: 'e1' }] },
  mappingRules: { added: [], removed: [], tuned: [] },
  // đồ không được theo dõi: file nguồn, ảnh, kết quả xuất
  sources: { tracking: ['8412.xlsx'] },
  updatedAt: '2026-10-15T10:00:00.000Z',
};

/* --------------------------------------------------- 1. ảnh chụp chỉ lấy quyết định */
const snap = snapshot(base);
check('ảnh chụp không mang file nguồn hay dấu thời gian',
  [snap.sources, snap.updatedAt], [undefined, undefined]);
check('ảnh chụp giữ đủ quyết định đang có',
  Object.keys(snap).sort(), ['canvas', 'headerRow', 'mapping', 'mappingRules', 'sheet', 'zones']);
check('mọi khoá của ảnh chụp đều nằm trong danh sách theo dõi',
  Object.keys(snap).every((k) => TRACKED.includes(k)), true);

/* -------------------------------------------------------- 2. đặt tên bước theo việc */
const ghim = { ...base, mappingPinned: ['common.code', 'contract.details'] };
check('ghim cột là việc phân nhóm',
  (({ kind, title, detail }) => [kind, title, detail])(describe(base, ghim)),
  ['nhom', 'Phân nhóm cột', '2 ô ghim']);

const keoDay = { ...base, canvas: { nodes: [{ id: 'a' }, { id: 'b' }, { id: 'c' }], edges: [{ id: 'e1' }, { id: 'e2' }] } };
check('kéo dây là việc bàn mapping',
  (({ kind, detail }) => [kind, detail])(describe(base, keoDay)), ['ban', 'bàn có 3 bảng, 2 dây']);

const suaO = { ...base, edits: { 'Material Spec': { '9:4': 'SỬA TAY', '10:4': 'SỬA NỮA' } } };
check('sửa ô nói đúng số ô', describe(base, suaO).detail, '2 ô sửa tay');
check('không đổi gì thì không có bước nào', describe(base, { ...base }), null);

/* --------------------------------------------------------------- 3. gộp bước liền nhau */
const t = (ms) => new Date(Date.parse('2026-10-15T10:00:00.000Z') + ms).toISOString();
let h = [];
h = pushStep(h, base, ghim, { at: t(0) });
const ghim3 = { ...base, mappingPinned: ['common.code', 'contract.details', 'proposal.details'] };
h = pushStep(h, ghim, ghim3, { at: t(3000) });
check('hai lần ghim liền nhau gộp làm một bước', [h.length, h[0].detail], [1, '3 ô ghim']);

h = pushStep(h, ghim3, { ...ghim3, canvas: keoDay.canvas }, { at: t(4000) });
check('đổi sang việc khác thì mở bước mới', [h.length, h[0].kind, h[1].kind], [2, 'ban', 'nhom']);

const xa = { ...ghim3, mappingPinned: ['common.code'] };
h = pushStep(h, ghim3, xa, { at: t(4000 + MERGE_MS + 1000) });
check('cùng việc nhưng cách xa thì vẫn là bước riêng', h.length, 3);

/* Mốc do việc lớn sinh ra không bao giờ bị gộp. */
let m = pushStep([], base, ghim, { at: t(0) });
m = pushStep(m, ghim, ghim3, { at: t(1000), title: 'Đồng bộ Tracking: 5 mã đổi chữ', detail: 'REV08 → REV09', mark: true, level: 'ok' });
check('mốc đứng riêng và giữ nguyên lời', [m.length, m[0].title, m[0].mark], [2, 'Đồng bộ Tracking: 5 mã đổi chữ', true]);

/* ------------------------------------------------------- 4. hồi quy phải sạch, không sót */
const truoc = pushStep([], {}, base, { at: t(0) })[0];
const sau = pushStep([truoc], base, ghim, { at: t(60_000) })[0];
const patch = restorePatch(truoc);
check('quay về bước chưa ghim thì ô ghim bị xoá, không còn sót', patch.mappingPinned, undefined);
check('bản vá phủ mọi khoá theo dõi, kể cả khoá không có', Object.keys(patch).sort(), [...TRACKED].sort());
const sauKhiQuay = { ...base, mappingPinned: ['common.code'], ...patch };
check('cấu hình sau khi quay về bằng đúng ảnh chụp của bước ấy',
  sameSnapshot(snapshot(sauKhiQuay), truoc.snapshot), true);
check('ảnh chụp của bước sau thì khác', sameSnapshot(truoc.snapshot, sau.snapshot), false);

/* Quay về không được đụng tới file nguồn. */
const giuNguyen = { ...base, ...patch };
check('file nguồn không nằm trong bản vá nên không bị động tới', giuNguyen.sources, base.sources);

/* ----------------------------------------------------------- 5. không phình vô hạn */
let nhieu = [];
for (let i = 0; i < STEP_CAP + 15; i += 1) {
  const truocBuoc = { ...base, headerRow: i };
  const sauBuoc = { ...base, headerRow: i + 1 };
  nhieu = pushStep(nhieu, truocBuoc, sauBuoc, { at: t(i * (MERGE_MS + 1000)) });
}
check('số bước dừng ở trần', nhieu.length, STEP_CAP);
/* Vòng cuối là i = CAP+14, ghi `headerRow: i + 1`, và lời mô tả đếm dòng từ 1. */
check('bước mới nhất đứng đầu', nhieu[0].detail, `dòng tiêu đề ${STEP_CAP + 16}`);

/* Bàn mapping nặng: trần dung lượng phải cắt trước trần số bước. */
const nang = (i) => ({ ...base, canvas: { nodes: Array.from({ length: 900 }, (_, n) => ({ id: `n${n}`, label: `bảng ${n} lần ${i}`, fields: Array.from({ length: 6 }, (_, f) => `truong-${f}`) })), edges: [] } });
let beo = [];
for (let i = 0; i < 30; i += 1) beo = pushStep(beo, nang(i), nang(i + 1), { at: t(i * (MERGE_MS + 1000)) });
check('bước nặng bị cắt theo dung lượng trước khi đủ trần số bước', beo.length < STEP_CAP, true);
check('vẫn giữ được ít nhất một bước gần nhất', beo.length >= 1, true);

console.log(`${pass}/${pass + fail} dat`);
if (fail) process.exit(1);
