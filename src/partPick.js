import { applyFilter, parseToken } from './slotForm.js';
import { DETAIL_KINDS, classifyDetailLines } from './fieldParse.js';

/*
 * Bộ nút "Lấy một phần của ô" dùng chung cho form RFA (ô vàng) và Bảng form
 * của MAT (1.3.42). Hàm thuần: nhận chữ gốc của mọi mã, trả về các cách lấy
 * kèm số mã ra chữ — để một cách lấy đúng ở mã đang xem mà sai ở 40 mã khác
 * thì thấy ngay, không phải lúc mở file xuất.
 *
 * "spec" là phần lọc viết sau tên trường, cùng cú pháp công thức ô vàng:
 * '' cả ô · '#2' dòng 2 · '#-1' dòng cuối · '|sau' · '|kichthuoc' …
 */

export const linesOf = (v) => String(v ?? '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);

export const pickValue = (v, spec) => (spec ? applyFilter(v, `x${spec}`).value : String(v ?? '').trim());

/** Loại nội dung (khoá DETAIL_KINDS) mà spec lấy, nếu có. */
export function specKind(spec) {
  if (!spec) return '';
  const op = parseToken(`x${spec}`).ops.find((o) => DETAIL_KINDS[o.name]);
  return op ? op.name : '';
}

/*
 * Cột có phải dạng "Details" — nhiều dòng, mỗi dòng một loại thông tin? Chỉ
 * khi ấy mới hiện hàng "Theo nội dung". Ảnh user 27/11: cột Vị trí (2 dòng
 * "Wall, ceiling / Tường, Trần") hiện nút Chủng loại, Hoàn thiện — vô nghĩa.
 */
export function detailLike(values) {
  const co = values.filter((v) => String(v ?? '').trim());
  if (co.length < 3) return false;
  const giong = co.filter((v) => linesOf(v).length >= 3
    && new Set(classifyDetailLines(v).map((d) => d.kind).filter(Boolean)).size >= 3).length;
  return giong / co.length >= 0.4;
}

const ngan = (t, n = 22) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);

/**
 * Các cách lấy cho một trường nguồn.
 * @param {string[]} values chữ gốc của trường ở mọi mã
 * @param {string} current chữ gốc ở mã đang xem
 * @returns {Array<{spec, label, title, hint, group: 'lay'|'noidung', n}>}
 */
export function pickOptions(values, current) {
  const co = values.filter((v) => String(v ?? '').trim());
  const dong = linesOf(current);
  const out = [{ spec: '', label: 'Cả ô', title: 'Lấy nguyên ô', group: 'lay' }];
  if (dong.length > 1) out.push({ spec: '#-1', label: 'Dòng cuối', title: dong[dong.length - 1], hint: ngan(dong[dong.length - 1]), group: 'lay' });
  if (co.some((v) => /[|ǀ]/.test(v))) {
    out.push({ spec: '|sau', label: 'Sau dấu |', title: 'Phần sau dấu | ở dòng có dấu ấy', group: 'lay' });
    out.push({ spec: '|truoc', label: 'Trước dấu |', title: 'Phần trước dấu | ở dòng có dấu ấy', group: 'lay' });
  }
  dong.slice(0, 8).forEach((l, i) => out.push({ spec: `#${i + 1}`, label: `Dòng ${i + 1}`, title: l, hint: ngan(l), group: 'lay' }));
  if (detailLike(co)) {
    Object.keys(DETAIL_KINDS).forEach((k) => {
      const v = pickValue(current, `|${k}`);
      out.push({
        spec: `|${k}`,
        label: DETAIL_KINDS[k],
        title: `Dòng ${DETAIL_KINDS[k]} — nhận theo nội dung, dòng mấy cũng được${v ? `\nMã này: ${v}` : ''}`,
        hint: v ? ngan(v) : '—',
        group: 'noidung',
      });
    });
  }
  return out.map((o) => ({ ...o, n: co.filter((v) => pickValue(v, o.spec)).length }));
}

/** Tên dễ đọc của một spec: "|kichthuoc" → "Theo nội dung · Kích thước", "#2" → "Dòng 2". */
export function describeSpec(spec) {
  const s = String(spec || '');
  if (!s) return 'Cả ô';
  const t = parseToken(`x${s}`);
  const phan = [];
  if (t.line) {
    const { from, to } = t.line;
    const ten = (n) => (n === -1 ? 'dòng cuối' : n < 0 ? `dòng thứ ${-n} từ cuối` : `dòng ${n}`);
    phan.push(to !== null && to !== undefined ? `${ten(from)}–${ten(to)}` : ten(from));
  }
  t.ops.forEach((o) => {
    if (DETAIL_KINDS[o.name]) phan.push(`theo nội dung · ${DETAIL_KINDS[o.name]}`);
    else if (o.name === 'sau') phan.push(`sau dấu ${o.arg || '|'}`);
    else if (o.name === 'truoc') phan.push(`trước dấu ${o.arg || '|'}`);
    else if (o.name === 'nhan') phan.push(`nhãn ${o.arg}`);
    else if (o.name === 'vitri') phan.push('từng vị trí');
    else phan.push(o.name);
  });
  const chu = phan.join(', ');
  return chu.charAt(0).toUpperCase() + chu.slice(1);
}
