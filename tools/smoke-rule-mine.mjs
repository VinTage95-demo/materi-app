/*
 * Quy tắc người dùng tự chọn trên một dây **thắng** quy tắc chung của đơn mapping
 * (1.3.27, user 15/10: "đã liên kết, save các kiểu nhưng dòng này vẫn chưa cập nhật").
 *
 * Dự án 8443: cột K ("THÔNG TIN ĐỆ TRÌNH") được kéo về ô Thông số kĩ thuật bên
 * Đệ trình, quy tắc chọn tay là "Thông số kỹ thuật vật liệu" — không thấy nhãn
 * thì giữ nguyên cả khối. Đơn "Chichi" lại có một chỉnh cho cùng vai ấy với
 * quy tắc "Lấy theo nhãn", và `columnModeGraph` ghi đè vô điều kiện **mỗi lần
 * dựng lại bàn, kể cả lúc xuất file**. Kết quả: 5/21 mã ra chữ, 16 mã đá ra
 * rỗng → file MAT in N/A ở đúng ô ấy. Sửa dây bao nhiêu lần cũng vô ích.
 *
 *   node tools/smoke-rule-mine.mjs
 */
import { refreshGraph } from '../src/canvas/store.js';
import { FORM_TABLE } from '../src/canvas/tree.js';

let pass = 0;
let fail = 0;
const check = (name, got, want) => {
  const a = JSON.stringify(got);
  const b = JSON.stringify(want);
  if (a === b) { pass += 1; return; }
  fail += 1;
  console.log(`SAI  ${name}  got=${a} want=${b}`);
};

/* Bàn nối **thẳng từ cột**: nguồn mang khoá file::sheet, trường là chữ cột. */
const SRC = 'tbl::tracking:master-tracking-v2.1.xlsx::Material Spec';
const nodes = [
  {
    id: SRC,
    type: 'table',
    data: {
      kind: 'source',
      title: 'General info',
      fields: [
        { key: 'K', label: 'THÔNG TIN ĐỆ TRÌNH', ref: 'K9:K48' },
        { key: 'E', label: 'THÔNG TIN THEO SPEC GỐC', ref: 'E9:E48' },
      ],
    },
  },
  {
    id: FORM_TABLE,
    type: 'table',
    data: {
      kind: 'output',
      title: 'Form MAT',
      fields: [
        { key: 'E15', label: 'Thông số kĩ thuật', formRow: 'technical', side: 'proposal' },
        { key: 'D15', label: 'Thông số kĩ thuật', formRow: 'technical', side: 'contract' },
      ],
    },
  },
];

const day = (id, handle, cell, data) => ({ id, source: SRC, sourceHandle: handle, target: FORM_TABLE, targetHandle: cell, data });

/* Đơn mapping muốn cả hai bên dùng "lấy theo nhãn". */
const rules = {
  added: [],
  removed: [],
  tuned: [
    { key: 'proposal.details>technical.proposal#1', rule: 'named', arg: 'thanh phan cau tao', when: '', note: '' },
    { key: 'contract.details>technical.contract#0', rule: 'named', arg: 'thanh phan cau tao', when: '', note: '' },
  ],
};

/* --------------- 1. dây có dấu tay giữ nguyên, dây không dấu nghe theo đơn */
const edges = [
  day('e-tay', 'K', 'E15', { manual: true, rule: 'technicalMaterial', ruleSet: true }),
  day('e-thuong', 'E', 'D15', { manual: true, rule: '' }),
];
const out = refreshGraph(nodes, edges, null, rules);
const ruleOf = (id) => out.edges.find((e) => e.id === id)?.data?.rule;

check('dây anh tự chọn quy tắc thì đơn không đè lên', ruleOf('e-tay'), 'technicalMaterial');
check('dây chưa chọn tay thì vẫn nhận quy tắc của đơn', ruleOf('e-thuong'), 'named');
check('đơn không làm mất tham số của dây tự chọn',
  out.edges.find((e) => e.id === 'e-tay')?.data?.arg, undefined);

/* ------------------------------------- 2. báo cáo phải nói ra, không im lặng */
check('báo cáo kể tên chỗ đơn bị bỏ qua', (out.report.kept || []).map((k) => k.role), ['technical.proposal']);
check('chỗ bị bỏ qua không bị tính là "không áp được"',
  (out.report.unapplied || []).map((u) => u.role), []);
check('chỉnh của đơn vẫn được tính là đã thoả', out.report.applied, 2);

/* ------------------------------------------- 3. bỏ dấu tay thì đơn lại thắng */
const boDau = refreshGraph(
  nodes,
  [day('e-tay', 'K', 'E15', { manual: true, rule: 'technicalMaterial', ruleSet: false }), edges[1]],
  null,
  rules,
);
check('bỏ dấu tay thì dây nghe theo đơn trở lại',
  boDau.edges.find((e) => e.id === 'e-tay')?.data?.rule, 'named');
check('bỏ dấu tay thì không còn chỗ nào bị bỏ qua', (boDau.report.kept || []).length, 0);

/*
 * 4. Hai dây cùng vai, một có dấu tay một không: dây không dấu vẫn nhận quy
 *    tắc của đơn. Bỏ sót chỗ này là cả vai bị khoá chỉ vì một dây.
 */
const tron = refreshGraph(
  nodes,
  [
    day('e-tay', 'K', 'E15', { manual: true, rule: 'technicalMaterial', ruleSet: true }),
    day('e-them', 'E', 'E15', { manual: true, rule: '' }),
  ],
  null,
  rules,
);
check('cùng vai: dây có dấu giữ, dây không dấu vẫn theo đơn',
  ['e-tay', 'e-them'].map((id) => tron.edges.find((e) => e.id === id)?.data?.rule),
  ['technicalMaterial', 'named']);

console.log(`${pass}/${pass + fail} dat`);
if (fail) process.exit(1);
