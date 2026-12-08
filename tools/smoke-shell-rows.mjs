/*
 * Khung app không được đếm hàng (1.3.24, user 15/10 — "giao diện đang bị chồng").
 *
 * `.ti-shell` từng viết `grid-template-rows: auto auto minmax(0, 1fr)`: đúng ba
 * hàng, trong khi nó có **năm** khối con nằm trong luồng. Dự án nào có `activity`
 * thì dải hoạt động rơi trúng hàng `1fr`, `.ti-layout` bị đẩy xuống hàng ngầm
 * `auto` và ăn hết chỗ — hàng `1fr` co về 0px, ba thẻ hoạt động cao 57px tràn ra
 * ngoài và nằm đè lên cột quy trình (đo trên app thật: chồng 194 × 45 px).
 *
 * Bài này canh **bất biến**, không canh con số: khung phải xếp dọc bằng flex và
 * `.ti-layout` là khối duy nhất co giãn. Nó đọc CSS và JSX chứ không dựng được
 * trình duyệt, nên nó bắt được "ai đó đếm hàng trở lại" — chứ không thay cho
 * phép đo trên app thật.
 */
import { readFileSync } from 'node:fs';

let pass = 0;
let fail = 0;
const check = (name, got, want) => {
  const a = JSON.stringify(got);
  const b = JSON.stringify(want);
  if (a === b) { pass += 1; return; }
  fail += 1;
  console.log(`SAI  ${name}  got=${a} want=${b}`);
};

const css = readFileSync('src/styles.css', 'utf8');
const jsx = readFileSync('src/main.jsx', 'utf8');

/* Thân của một luật CSS, lấy theo selector đứng đầu dòng. */
function ruleBody(selector) {
  const at = css.indexOf(`\n${selector} {`);
  if (at < 0) throw new Error(`không thấy luật ${selector}`);
  const open = css.indexOf('{', at);
  const close = css.indexOf('}', open);
  return css.slice(open + 1, close);
}
const decl = (body, prop) => {
  const hit = body.match(new RegExp(`(?:^|;|\\n)\\s*${prop}\\s*:\\s*([^;\\n]+)`));
  return hit ? hit[1].trim() : null;
};

/* ------------------------------------------ 1. mấy khối con thật sự nằm trong luồng */
const CHILDREN = ['ti-topbar', 'update-panel', 'appearance-panel', 'action-notice', 'history-strip', 'ti-layout'];
/* Tên lớp có thể nằm trong nháy đơn, nháy kép, hay chuỗi mẫu — và `update-panel`
   nằm ở file riêng, nên tìm trong cả hai. */
const markup = jsx
  + readFileSync('src/stages/UpdatePanel.jsx', 'utf8')
  + readFileSync('src/stages/History.jsx', 'utf8');
const rendered = CHILDREN.filter((cls) => new RegExp(`['"\`]${cls}[ '"\`]`).test(markup));
check('mã vẫn dựng đủ sáu khối con của khung', [rendered.length, CHILDREN.filter((c) => !rendered.includes(c))], [6, []]);

const outOfFlow = CHILDREN.filter((cls) => {
  let body;
  try { body = ruleBody(`.${cls}`); } catch { return false; }
  const pos = decl(body, 'position');
  return pos === 'absolute' || pos === 'fixed';
});
check('chỉ bảng Giao diện là nổi, còn lại đều nằm trong luồng', outOfFlow, ['appearance-panel']);

const inFlow = CHILDREN.length - outOfFlow.length;
check('số khối trong luồng nhiều hơn ba — nên mọi cách đếm hàng đều sai', inFlow > 3, true);

/* ---------------------------------------------- 2. khung xếp dọc, không đếm hàng */
const shell = ruleBody('.ti-shell');
check('khung dùng flex dọc', [decl(shell, 'display'), decl(shell, 'flex-direction')], ['flex', 'column']);
check('khung không pin số hàng', [decl(shell, 'grid-template-rows'), decl(shell, 'grid-template')], [null, null]);

/* ------------------------------- 3. .ti-layout là khối duy nhất nhận chỗ còn lại */
const layout = ruleBody('.ti-layout');
check('phần thân co giãn', decl(layout, 'flex'), '1 1 auto');
check('phần thân được phép co dưới nội dung', decl(layout, 'min-height'), '0');

const every = ruleBody('.ti-shell > *');
check('mọi khối khác cao theo nội dung', decl(every, 'flex'), 'none');

/*
 * Luật `.ti-shell > *` phải đứng **trước** `.ti-layout` trong file: hai bên cùng
 * một mức ưu tiên, nên ai viết sau thì thắng. Đặt sai thứ tự là `.ti-layout`
 * nhận `flex: none` và cả màn hình co về bằng nội dung.
 */
check('thứ tự luật đúng: .ti-shell > * trước .ti-layout',
  css.indexOf('\n.ti-shell > * {') < css.indexOf('\n.ti-layout {'), true);

/* ------------------------------------------- 4. dải lịch sử không tự cắt nội dung */
const strip = ruleBody('.history-strip');
check('dải lịch sử không giấu phần tràn (tràn là phải thấy, không phải cắt đi)',
  decl(strip, 'overflow'), null);

console.log(`${pass}/${pass + fail} dat`);
if (fail) process.exit(1);
