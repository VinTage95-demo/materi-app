/*
 * Bàn mapping nối thẳng từ cột: đơn mapping phải tới nơi, hoặc phải nói ra (1.3.15).
 *
 * Nguyên do (user 5/10, dự án 80091): bàn nối của dự án dựng từ **bảng cột thật**
 * (`B`, `C`, `F`…) chứ không từ bảng vai trò (`contract.details`…). `refreshGraph`
 * gặp bàn ấy là thoát ra ngay, nên đơn “80911” áp xong vẫn hiện “đã áp” mà không
 * một dây nào đổi: file MAT vẫn đổ nguyên khối Description vào Xuất xứ / Model /
 * Kích thước.
 *
 * Bài này khoá bốn điều:
 *   1. dây người dùng vẽ **không bị xoá** khi đơn không nói được về chúng;
 *   2. quy tắc của đơn **áp được** lên dây cùng vai (dòng form + bên);
 *   3. chỉnh nào không áp được đều có tên trong báo cáo;
 *   4. dây đang đổ nguyên ô thì có gợi ý quy tắc trích, nhưng **không tự áp**.
 *
 * Chạy: node tools/smoke-rules-column.mjs
 */
import { readFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { installDom } from './node-env.mjs';

installDom();
const src = (p) => import(pathToFileURL(`${process.cwd()}/src/${p}`).href);
const { refreshGraph } = await src('canvas/store.js');
const { suggestRule } = await src('canvas/rules.js');

let pass = 0;
let fail = 0;
const ok = (cond, label, detail = '') => {
  if (cond) { pass += 1; console.log(`OK   ${label}`); } else { fail += 1; console.log(`SAI  ${label}${detail ? ` — ${detail}` : ''}`); }
};

/* Một bàn nối kiểu "kéo thẳng cột từ cây file": node nguồn mang khoá là chữ cột. */
const SOURCE = 'tbl::tracking:file.xlsx::Sheet1';
const form = {
  id: 'tbl::form',
  type: 'table',
  data: {
    kind: 'output',
    fields: [
      { key: 'D13', formRow: 'model', side: 'contract' },
      { key: 'D14', formRow: 'size', side: 'contract' },
      { key: 'D10', formRow: 'origin', side: 'contract' },
      { key: 'E13', formRow: 'model', side: 'proposal' },
    ],
  },
};
const source = {
  id: SOURCE,
  type: 'table',
  data: { kind: 'source', sheetName: 'Sheet1', fields: [{ key: 'F', label: 'Description', ref: 'F9:F99' }] },
};
const edge = (id, handle, cell) => ({ id, source: SOURCE, sourceHandle: handle, target: 'tbl::form', targetHandle: cell, data: {} });
const edges = [edge('e1', 'F', 'D13'), edge('e2', 'F', 'D14'), edge('e3', 'F', 'D10')];

/* 1. Đơn nói bằng vai trò, bàn nói bằng cột: dây phải còn nguyên. */
const rules = {
  removed: [],
  added: [
    { from: 'contract.details', row: 'model', side: 'contract', rule: 'named', arg: 'type, model, code', manual: true },
    { from: 'proposal.details', row: 'model', side: 'proposal', rule: 'named', arg: 'type, model, code', manual: true },
  ],
  tuned: [{ key: 'contract.details>size.contract', rule: 'sizes', arg: '' }],
};
const out = refreshGraph([source, form], edges, null, rules);
ok(out.edges.length === 3, 'day nguoi dung ve khong bi xoa', String(out.edges.length));
ok(out.report?.mode === 'cot', 'nhan ra ban noi thang tu cot', JSON.stringify(out.report?.mode));

/* 2. Quy tắc áp đúng vai. */
const byId = Object.fromEntries(out.edges.map((e) => [e.id, e]));
ok(byId.e1.data.rule === 'named' && byId.e1.data.arg === 'type, model, code', 'chinh "them" ap len day cung vai (model.contract)', JSON.stringify(byId.e1.data));
ok(byId.e2.data.rule === 'sizes', 'chinh "tuned" ap len day cung vai (size.contract)', JSON.stringify(byId.e2.data));
ok(!byId.e3.data.rule, 'day khong duoc don nhac toi thi giu nguyen', JSON.stringify(byId.e3.data));

/* 3. Chỉnh không áp được phải có tên. */
ok(out.report.unapplied.length === 1, 'dung mot chinh khong ap duoc', JSON.stringify(out.report.unapplied.map((u) => u.role)));
ok(out.report.unapplied[0].role === 'model.proposal', 'noi dung vai nao khong co day', out.report.unapplied[0].role);
ok(/chưa có dây nào/.test(out.report.unapplied[0].text), 'cau giai thich noi ro ly do', out.report.unapplied[0].text);
ok(out.report.applied === 2, 'dem dung so chinh ap duoc', String(out.report.applied));

/* 4. Dây đổ nguyên ô → gợi ý, không tự áp. */
const bare = out.report.bare.map((b) => `${b.row}.${b.side}:${b.rule}`);
ok(bare.includes('origin.contract:named'), 'goi y quy tac trich cho day dang do nguyen o', JSON.stringify(bare));
ok(!byId.e3.data.rule, 'goi y nhung khong tu ap');
ok(suggestRule('size', 'contract').rule === 'sizes', 'goi y cua dong Kich thuoc la sizes', JSON.stringify(suggestRule('size', 'contract')));
/*
 * 1.3.28: dòng Thông số kĩ thuật **không còn lấy cả khối**. Motip chuẩn của
 * Tracking có hẳn mục "Thông số kỹ thuật:", nên dây vào ô ấy được gợi ý đọc
 * đúng mục — trước đây nó đổ nguyên khối (xuất xứ, nhà sản xuất, kích thước…)
 * vào một ô của form.
 */
ok(suggestRule('technical', 'contract')?.rule === 'named', 'goi y cua dong Thong so ki thuat la doc theo nhan', JSON.stringify(suggestRule('technical', 'contract')));

/* 5. Bàn nối kiểu vai trò vẫn chạy y như cũ. */
const roleSource = { id: 'tbl::tracking', type: 'table', data: { kind: 'source', fields: [{ key: 'contract.details', label: 'Details', ref: 'F9:F99' }] } };
const roleOut = refreshGraph([roleSource, form], [], null, rules);
ok(roleOut.report?.mode === 'vai-tro', 'ban vai tro van di duong cu', JSON.stringify(roleOut.report?.mode));
ok(roleOut.edges.length > 0, 'ban vai tro van dung duoc day tu luat', String(roleOut.edges.length));

/* ------------------------------------------------ bàn nối thật của dự án 80091 */
const W = `${process.env.APPDATA}/Ti-MAT/workspace/data`;
const storeFile = `${W}/timat-projects.json`;
const project = existsSync(storeFile)
  ? (JSON.parse(readFileSync(storeFile, 'utf8')).projects || []).find((p) => (p.extract?.canvas?.edges || []).some((e) => /^tbl::tracking:[^:]/.test(e.source || '')))
  : null;
if (!project) {
  console.log('BO QUA ban that: khong thay du an nao noi thang tu cot');
} else {
  const e = project.extract;
  const real = refreshGraph(e.canvas.nodes, e.canvas.edges, null, e.mappingRules || null);
  console.log(`\nban that (${project.name}): ${real.edges.length} day · ${real.report.applied} chinh ap duoc · ${real.report.unapplied.length} khong ap duoc · ${real.report.bare.length} day do nguyen o`);
  real.report.unapplied.forEach((u) => console.log(`   khong ap: ${u.text}`));
  real.report.bare.forEach((b) => console.log(`   goi y: ${b.cell} (${b.row}.${b.side}) -> ${b.rule}${b.arg ? ` "${b.arg}"` : ''}`));
  ok(real.edges.length === e.canvas.edges.length, 'ban that: khong mat day nao', `${real.edges.length}/${e.canvas.edges.length}`);
  ok(real.report.mode === 'cot', 'ban that: nhan ra che do noi thang tu cot');
  /*
   * Khoá theo **tính nhất quán**, không theo một con số cố định: dự án thật là
   * dữ liệu sống, đơn mapping của nó có thể trống rỗng (8443) hay đầy (80091).
   * Điều phải đúng là: có chỉnh nào không gắn được vào dây nào thì phải kể tên.
   */
  const wanted = (e.mappingRules?.added || []).length + (e.mappingRules?.tuned || []).length + (e.mappingRules?.removed || []).length;
  ok(real.report.applied + real.report.unapplied.length === wanted,
    'ban that: chinh nao cua don cung duoc tinh - ap duoc hoac ke ten',
    `${real.report.applied} ap + ${real.report.unapplied.length} khong ap = ${wanted} chinh`);
}

console.log(`\n${pass}/${pass + fail} dat`);
process.exit(fail ? 1 : 0);
