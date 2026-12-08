import { fold, materialCodes } from './fieldParse.js';
import { formRows, specValueFor } from './matForm.js';

/*
 * Gợi ý từ Spec gốc (1.4.0, user 04/12): "khi người dùng nhập spec gốc vào thì
 * Ti-MAT có khả năng đọc & xử lý (đưa gợi ý về tính đúng sai, kỹ thuật, lệch dữ
 * liệu…) so với các nội dung được thể hiện trong Tracking. Lưu ý … đưa gợi ý
 * chứ không có quyền được thay thế nội dung."
 *
 * Nên module này **chỉ đọc**: nhận một mã, chữ spec của mã ấy và các dòng form,
 * trả về danh sách gợi ý. Không ghi gì, không trả về "chữ nên thay" — người dùng
 * muốn đổi thì tự gõ tay như mọi ô khác.
 *
 * Hai phía được soát, vì chúng hỏi hai câu khác nhau:
 *  - **Đề bài** (cột hợp đồng của Tracking) so với spec: Tracking có chép đúng
 *    đề bài không — lệch dữ liệu.
 *  - **Đệ trình** (cột nhà thầu đề xuất) so với spec: vật liệu đề xuất có đáp
 *    ứng spec không — đúng/sai kỹ thuật.
 */

export const LEVELS = { can: 'Cần xem', nen: 'Nên xem', tk: 'Tham khảo' };

export const ADVICE_KINDS = {
  thieu: 'Thiếu so với spec',
  lechSo: 'Lệch số đo',
  lechHang: 'Lệch hãng / xuất xứ',
  lechMa: 'Lệch mã / chủng loại',
  kyThuat: 'Thiếu chỉ tiêu kỹ thuật',
  khac: 'Nội dung khác spec',
};

/* Dòng form → cách so. Dòng không có ở đây (Mô tả chung, ảnh…) không so: spec không nói về chúng. */
const ROW_MODE = {
  brand: 'ten', manufacturer: 'ten', supplier: 'ten', origin: 'ten',
  model: 'ma', size: 'so', technical: 'kyThuat',
};
const SIDES = [
  { side: 'contract', read: (row, record) => row.contract?.(record), ask: 'Tracking ghi đề bài' },
  { side: 'proposal', read: (row, record) => row.proposal?.(record), ask: 'Nhà thầu đề xuất' },
];

const clean = (t) => String(t ?? '').replace(/\s+/g, ' ').trim();
const blank = (t) => { const c = fold(clean(t)); return !c || c === 'n/a' || c === 'na' || c === '-' || c === '—'; };
const num = (s) => Number(String(s).replace(',', '.'));
const toMm = (v, unit) => (/^cm$/i.test(unit || '') ? v * 10 : /^m$/i.test(unit || '') ? v * 1000 : v);

/**
 * Số đo trong một đoạn chữ, quy về mm: mỗi phần tử là khoảng [min, max].
 * "600x1200x20mm" → ba điểm; "5-12mm" → [5,12]; "18 ± 2 mm" → [16,20].
 * Chỉ nhận số có đơn vị độ dài, hoặc nằm trong cụm kích thước "AxB" — số trần
 * (năm, số hiệu tiêu chuẩn) không phải số đo.
 */
export function measuresOf(text) {
  const out = [];
  let t = ` ${String(text ?? '').replace(/×/g, 'x')} `;
  const take = (re, fn) => { t = t.replace(re, (...m) => { fn(m); return ' '; }); };
  const N = '(\\d+(?:[.,]\\d+)?)';
  take(new RegExp(`${N}\\s*(?:±|\\+\\/-|\\+-)\\s*${N}\\s*(mm|cm|m)\\b`, 'gi'), (m) => {
    const a = toMm(num(m[1]), m[3]); const d = toMm(num(m[2]), m[3]); out.push([a - d, a + d]);
  });
  take(new RegExp(`${N}\\s*(?:-|–|~|to|đến)\\s*${N}\\s*(mm|cm|m)\\b`, 'gi'), (m) => {
    out.push([toMm(num(m[1]), m[3]), toMm(num(m[2]), m[3])]);
  });
  take(new RegExp(`${N}(?:\\s*x\\s*${N}){1,2}\\s*(mm|cm|m)?\\b`, 'gi'), (m) => {
    const unit = m[m.length - 3] && /^(mm|cm|m)$/i.test(m[m.length - 3]) ? m[m.length - 3] : '';
    m[0].replace(/(mm|cm|m)\s*$/i, '').split(/x/i).map((p) => p.trim()).filter(Boolean).forEach((p) => {
      const v = toMm(num(p), unit); if (Number.isFinite(v)) out.push([v, v]);
    });
  });
  take(new RegExp(`${N}\\s*(mm|cm|m)\\b`, 'gi'), (m) => { const v = toMm(num(m[1]), m[2]); out.push([v, v]); });
  return out.filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && b > 0);
}

const fits = (point, ranges) => ranges.some(([a, b]) => point[0] >= a - 0.01 && point[1] <= b + 0.01);
const show = (r) => (r[0] === r[1] ? `${r[0]} mm` : `${r[0]}–${r[1]} mm`);

/* Tiêu chuẩn, chỉ tiêu kỹ thuật: ASTM C1028, EN 14411, TCVN 7745, R10… */
export function standardsOf(text) {
  const s = String(text ?? '');
  const out = new Set();
  for (const m of s.matchAll(/\b(ASTM|EN|ISO|TCVN|BS|DIN|JIS|ANSI|QCVN)\s*([A-Z]?\s*\d[\d.:-]*)/gi)) out.add(`${m[1].toUpperCase()} ${m[2].replace(/\s+/g, '')}`);
  for (const m of s.matchAll(/\bR(9|10|11|12|13)\b/g)) out.add(`R${m[1]}`);
  return [...out];
}

const words = (t) => new Set(fold(t).split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !STOP.has(w)));
const STOP = new Set(['the', 'and', 'for', 'with', 'equivalent', 'tuong', 'duong', 'hoac', 'loai', 'type', 'cua', 'nha', 'cung', 'cap', 'san', 'xuat', 'brand', 'supplier', 'manufacturer', 'origin', 'made', 'propose', 'contractor', 'bởi', 'boi', 'thau', 'xuat']);
const overlap = (a, b) => { const A = words(a); const B = words(b); if (!A.size || !B.size) return 0; let n = 0; A.forEach((w) => { if (B.has(w)) n += 1; }); return n / Math.min(A.size, B.size); };
const allowsEquivalent = (t) => /equivalent|tuong duong|or similar|approved equal/.test(fold(t));
const openChoice = (t) => /propose by contractor|de xuat boi nha thau|by contractor|tbc|to be confirmed/.test(fold(t));

/** So một dòng, một phía. Trả về một gợi ý hoặc null. */
function compare(mode, spec, tracking, side) {
  if (blank(spec)) return null;
  if (blank(tracking)) {
    return { kind: 'thieu', level: side === 'proposal' ? 'nen' : 'tk', why: side === 'proposal' ? 'Spec có yêu cầu, nhà thầu chưa đề xuất nội dung này.' : 'Spec có yêu cầu, cột đề bài của Tracking để trống.' };
  }
  if (mode === 'so') {
    const S = measuresOf(spec); const T = measuresOf(tracking);
    if (!S.length) return null;
    if (!T.length) return { kind: 'thieu', level: 'nen', why: `Spec ghi số đo (${S.map(show).join(', ')}), Tracking không có số đo nào.` };
    const ngoai = T.filter((p) => !fits(p, S));
    if (ngoai.length) return { kind: 'lechSo', level: 'can', why: `${ngoai.map(show).join(', ')} không nằm trong số đo spec (${S.map(show).join(', ')}).` };
    return null;
  }
  if (mode === 'kyThuat') {
    const S = standardsOf(spec); const T = new Set(standardsOf(tracking));
    const thieu = S.filter((x) => !T.has(x));
    if (thieu.length) return { kind: 'kyThuat', level: 'nen', why: `Spec yêu cầu ${thieu.join(', ')}, Tracking không nhắc.` };
    const SM = measuresOf(spec); const TM = measuresOf(tracking);
    const ngoai = TM.filter((p) => SM.length && !fits(p, SM));
    if (ngoai.length) return { kind: 'lechSo', level: 'can', why: `${ngoai.map(show).join(', ')} không khớp thông số spec (${SM.map(show).join(', ')}).` };
    return null;
  }
  if (mode === 'ma') {
    const S = materialCodes(spec).map(fold); const T = new Set(materialCodes(tracking).map(fold));
    if (S.length && T.size && !S.some((c) => T.has(c))) return { kind: 'lechMa', level: 'nen', why: `Mã trong spec (${S.join(', ')}) khác mã trong Tracking.` };
    if (overlap(spec, tracking) < 0.34) return { kind: 'lechMa', level: 'tk', why: 'Loại / model ghi khác spec — cần đối chiếu bằng mắt.' };
    return null;
  }
  /* ten: hãng, nhà sản xuất, nhà cung cấp, xuất xứ */
  if (openChoice(spec)) return null;
  if (overlap(spec, tracking) >= 0.5) return null;
  return allowsEquivalent(spec)
    ? { kind: 'lechHang', level: 'nen', why: 'Khác chữ spec; spec cho phép "tương đương" — kiểm hồ sơ chứng minh tương đương.' }
    : { kind: 'lechHang', level: 'can', why: 'Khác chữ spec và spec không ghi "tương đương".' };
}

/**
 * Gợi ý cho một mã.
 * `plainText`: chữ đọc được trong vùng spec gốc của mã (vùng cắt PDF) — chỉ dùng để gợi ý.
 * @returns {Array<{id,row,rowLabel,side,kind,kindLabel,level,levelLabel,spec,tracking,why}>}
 */
export function specAdvice(record, { specText = '', specFields = {}, specRow = null, plainText = '', plainOcr = false, rows = formRows } = {}) {
  if (!record) return [];
  const out = [];
  rows.forEach((row) => {
    const mode = ROW_MODE[row.key];
    if (!mode || !row.spec) return;
    /* Spec đã có trong hồ sơ trước; không có thì đọc từ chữ của vùng cắt (`plainText`, 1.4.0) — chỉ để gợi ý. */
    const daCo = clean(specValueFor(row, { specText, specFields, specRow }).text);
    const spec = clean(daCo || (plainText ? row.spec(plainText) : ''));
    if (blank(spec)) return;
    /* Chữ spec đọc bằng OCR (2.0.01): có thể sai ký tự — không lên Cần xem, và nói rõ nguồn. */
    const quaOcr = !daCo && plainOcr;
    SIDES.forEach(({ side, read, ask }) => {
      const tracking = clean(read(row, record));
      const hit = compare(mode, spec, tracking, side);
      if (!hit) return;
      if (quaOcr) {
        hit.level = hit.level === 'can' ? 'nen' : hit.level;
        hit.why = `${hit.why} (chữ spec đọc bằng OCR từ bản scan — xem lại trên ảnh cắt)`;
      }
      out.push({
        id: `${record.key}|${row.key}|${side}|${hit.kind}`,
        row: row.key,
        rowLabel: String(row.label || row.key).split('/')[0].trim(),
        side,
        ask,
        kind: hit.kind,
        kindLabel: ADVICE_KINDS[hit.kind],
        level: hit.level,
        levelLabel: LEVELS[hit.level],
        spec,
        tracking,
        why: hit.why,
      });
    });
  });
  const rank = { can: 0, nen: 1, tk: 2 };
  return out.sort((a, b) => rank[a.level] - rank[b.level]);
}
