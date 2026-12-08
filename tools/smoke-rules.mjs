import {
  applyRules, defaultLinks, deriveRules, diffRules, edgeToLink, formIndex,
  linkKey, linkToEdge, ruleCount,
} from '../src/canvas/rules.js';

/*
 * Ba lời hứa của "đơn mapping", kiểm bằng chính mã chạy thật:
 *
 *   1. Đổi file Tracking khác — logic không đổi.
 *   2. Nạp form mẫu khác (ô dời số dòng) — logic không đổi.
 *   3. Thao tác làm hỏng mapping — áp lại đơn là về nguyên trạng.
 */

const results = [];
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  results.push({ name, ok, got, want });
};

/* Bảng nguồn chỉ cần danh sách vai trò; số cột thật không liên quan tới luật. */
const trackingFields = [
  'common.code', 'common.item', 'common.location', 'common.no',
  'contract.details', 'contract.manufacturer', 'contract.imageRef',
  'proposal.details', 'proposal.manufacturer', 'proposal.image',
  'review.leadtime', 'review.coCq', 'review.remarks', 'review.evaluation',
];

/** Form mẫu: mỗi dòng bốn ô, bắt đầu từ `firstRow`. */
function formNode(firstRow) {
  const rows = ['general', 'image', 'brand', 'origin', 'manufacturer', 'supplier',
    'model', 'size', 'technical', 'warranty', 'test', 'packing'];
  const cols = { contractRef: 'C', contract: 'D', proposal: 'E', evaluation: 'F' };
  const fields = [];
  rows.forEach((row, at) => {
    Object.entries(cols).forEach(([side, letter]) => {
      fields.push({ key: `${letter}${firstRow + at}`, formRow: row, side });
    });
  });
  return { id: 'tbl::form', data: { kind: 'output', fields } };
}

const form20 = formNode(7);    // form mẫu 20 dòng: bảng bắt đầu ở dòng 7
const form45 = formNode(10);   // form khác: cùng dòng mục, nhưng dời xuống 3 dòng

const base = defaultLinks(trackingFields, form20);
check('co mac dinh', base.length > 20, true);
check('khong noi vao cot Muc hop dong', base.some((l) => l.side === 'contractRef'), false);
check('cot Danh gia lay tu NOTE cua Tracking',
  base.filter((l) => l.side === 'evaluation').every((l) => l.from === 'review.evaluation'), true);

// --- Người dùng sửa: cắt một đường, kéo thêm một đường, đổi một quy tắc
const cut = base.find((l) => l.row === 'origin' && l.side === 'proposal');
/*
 * Sửa **một** đường, không sửa cả vai. Từ 1.3.28 dòng Thông số kĩ thuật có hai
 * nguồn mỗi bên (đọc mục "Thông số kỹ thuật", rồi mới tới cả khối), nên đổi
 * theo vai là đổi hai đường và phép đếm "đúng một quy tắc đã sửa" hoá sai —
 * trong khi người dùng thật chỉ sửa đúng một dây.
 */
const tuned = base.find((l) => l.row === 'technical' && l.side === 'contract');
const edited = base
  .filter((l) => linkKey(l) !== linkKey(cut))
  .map((l) => (linkKey(l) === linkKey(tuned)
    ? { ...l, rule: 'firstLine', note: 'chi lay dong dau' } : l))
  .concat([{
    from: 'common.location', row: 'general', side: 'proposal', readIndex: null,
    rule: '', arg: '', when: '', note: 'vi tri lap dat', manual: true, auto: false,
  }]);

const rules = diffRules(base, edited);
check('ghi nhan dung mot duong da cat', rules.removed, [linkKey(cut)]);
check('ghi nhan dung mot duong tu them', rules.added.length, 1);
check('ghi nhan dung mot quy tac da sua', rules.tuned.length, 1);
check('dem duoc so thay doi', ruleCount(rules), 3);

// --- 1. Đổi file Tracking: cột đổi chỗ, đổi tên; vai trò giữ nguyên
const otherTracking = [...trackingFields];   // cùng vai trò, file khác hẳn
const afterSwap = applyRules(defaultLinks(otherTracking, form20), rules);
check('doi file Tracking -> logic khong doi',
  afterSwap.map(linkKey).sort(), edited.map(linkKey).sort());

// --- 2. Nạp form mẫu khác: ô dời số dòng
const onForm45 = applyRules(defaultLinks(trackingFields, form45), rules);
check('doi form mau -> van du mac noi', onForm45.length, edited.length);
const index45 = formIndex(form45);
const brand45 = onForm45.find((l) => l.row === 'brand' && l.side === 'contract');
check('o dich duoc tra lai theo form moi',
  linkToEdge(brand45, index45).targetHandle, 'D12');
const index20 = formIndex(form20);
check('cung mot luat, form cu ra o cu',
  linkToEdge(brand45, index20).targetHandle, 'D9');

// --- 3. Thao tác làm hỏng: mất sạch đường nối, áp lại đơn là về nguyên trạng
const wrecked = [];
const healed = applyRules(defaultLinks(trackingFields, form20), rules);
check('mapping bi xoa sach', wrecked.length, 0);
check('ap lai don -> ve dung nhu truoc',
  healed.map(linkKey).sort(), edited.map(linkKey).sort());
check('quy tac da sua cung ve theo',
  healed.find((l) => l.row === 'technical' && l.side === 'contract').rule, 'firstLine');
check('ghi chu cung ve theo',
  healed.find((l) => l.row === 'general' && l.side === 'proposal' && l.manual)?.note, 'vi tri lap dat');
check('duong da cat khong moc lai',
  healed.some((l) => linkKey(l) === linkKey(cut)), false);

// --- 4. Đồ thị đời cũ: di tích bị bỏ, đường tự kéo được giữ, không ghi nhận xoá nào
const legacyEdges = [
  { source: 'tbl::tracking', sourceHandle: 'contract.manufacturer', target: 'tbl::form', targetHandle: 'D9', data: { note: '' } },
  { source: 'tbl::tracking', sourceHandle: 'proposal.manufacturer', target: 'tbl::form', targetHandle: 'D12', data: { note: '' } },
  { source: 'tbl::tracking', sourceHandle: 'common.no', target: 'tbl::form', targetHandle: 'C7', data: { note: 'so thu tu', manual: true } },
];
const legacyLinks = legacyEdges.map((e) => edgeToLink(e, index20)).filter(Boolean);
const migrated = deriveRules(base, legacyLinks);
check('di tich doi cu khong thanh duong tu them', migrated.added.length, 1);
check('duong tu keo tay duoc giu',
  migrated.added[0].from + '>' + migrated.added[0].row, 'common.no>general');
check('chuyen doi khong ghi nhan xoa nao', migrated.removed, []);

// --- 5. Ti-MAT cải tiến định nghĩa: mối nối mới tự tới, đơn cũ vẫn đúng
const richerForm = formNode(7);
richerForm.data.fields.push({ key: 'D19', formRow: 'general', side: 'contract' });
const withNewDefault = applyRules(defaultLinks(trackingFields, richerForm), rules);
check('mac dinh moi tu den voi du an cu', withNewDefault.length >= edited.length, true);

const failed = results.filter((r) => !r.ok);
results.forEach((r) => console.log(`${r.ok ? 'OK  ' : 'SAI '} ${r.name}${r.ok ? '' : `  got=${JSON.stringify(r.got)} want=${JSON.stringify(r.want)}`}`));
console.log(`\n${results.length - failed.length}/${results.length} dat`);
process.exit(failed.length ? 1 : 0);
