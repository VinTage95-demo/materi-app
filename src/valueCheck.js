/*
 * So GIÁ TRỊ, không so chữ tiêu đề (2.0.04, anh Vinh 07/12 — mã 8423 GR-GL:
 * "Thickness / Độ dày: 5-12mm" ↔ "Thickness / Độ dày: 10mm" bị báo "Có trùng
 * khớp 2/3 từ khoá" vì hai từ trùng là chính nhãn "thickness", "dày"; con số
 * thì không ai so).
 *
 * Ba việc, đều thuần (không gọi mạng, không sửa dữ liệu):
 *   1. `valuesOnly` / `contentTokens`: bỏ nhãn đầu dòng ("Thickness / Độ dày:")
 *      và từ khung ("type", "loại", "size"…) trước khi đếm từ trùng.
 *   2. `compareValues`: đọc khoảng ("5-12mm", "từ 5 đến 12 mm"), cận ("≥ 8mm",
 *      "tối thiểu", "max"), kích thước ("1220x2440") và số đơn; đổi mm/cm/m;
 *      kết luận đệ trình nằm trong / ngoài / thiếu số của đề bài.
 *   3. `tiviNote`: đối chiếu số đệ trình với quy cách thông dụng trong tri thức
 *      Ti-Vi của nhóm vật liệu ("Độ dày thông dụng: 5, 6, 8, 10, 12, 15, 19 mm").
 *      Chỉ là căn cứ thêm cho người duyệt — không đổi mức đánh giá.
 */

export const fold = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();

const LABEL_LINE = /^\s*([^:：\n]{1,60}?)\s*[:：]\s*(.*)$/;

/** Nhãn đầu dòng (phần trước ':'), nếu có. "0.7mm: …" không phải nhãn — nhãn không kết thúc bằng số. */
export function labelOf(line) {
  const m = LABEL_LINE.exec(String(line || ''));
  return m && !/\d\s*$/.test(m[1]) ? m[1].trim() : '';
}

/** Bỏ nhãn đầu mỗi dòng, giữ giá trị. */
export function valuesOnly(text) {
  return String(text || '').split(/\r?\n/).map((line) => {
    const m = LABEL_LINE.exec(line);
    return m && !/\d\s*$/.test(m[1]) ? m[2] : line;
  }).join('\n');
}

/* Từ khung: tên trường, không phải nội dung. */
const LABEL_WORDS = new Set([
  'type', 'loai', 'kieu', 'model', 'code', 'ma', 'size', 'kich', 'thuoc', 'chung', 'thickness', 'day',
  'width', 'rong', 'length', 'dai', 'height', 'cao', 'color', 'colour', 'mau', 'sac', 'finish', 'hoan', 'thien',
  'brand', 'thuong', 'hieu', 'supplier', 'nha', 'cung', 'cap', 'manufacturer', 'san', 'xuat', 'origin', 'xu',
  'technical', 'data', 'thong', 'so', 'ki', 'ky', 'thuat', 'spec', 'specification', 'material', 'vat', 'lieu',
  'description', 'mo', 'ta', 'note', 'ghi', 'chu', 'the', 'and', 'with', 'for', 'cua', 'va', 'la', 'voi',
]);

/** Tập từ nội dung (≥ 3 ký tự), đã bỏ nhãn, từ khung và số đo (số do `compareValues` lo). */
export function contentTokens(text) {
  return new Set(fold(valuesOnly(text)).split(/[^a-z0-9]+/)
    .filter((w) => w.length > 2 && !LABEL_WORDS.has(w) && !/^\d+(mm|cm|m|kg|g|mpa|w)?$/.test(w)));
}

/* ------------------------------------------------------------ số liệu */

const LEN = { mm: 1, cm: 10, m: 1000 };
const NUM = '(\\d+(?:[.,]\\d+)?)';
const UNIT = '(mm|cm|m|kg|g|%|mpa|kpa|n|w|lm|k|db|h)?';
const toNum = (s) => Number(String(s).replace(',', '.'));
const toMm = (v, u) => (u && LEN[u] ? v * LEN[u] : v);
const sameKind = (u1, u2) => !u1 || !u2 || u1 === u2 || (LEN[u1] && LEN[u2]);
const fmt = (v, u) => `${Number.isInteger(v) ? v : Number(v.toFixed(3))}${u ? ` ${u}` : ''}`;

/**
 * Số liệu trong phần GIÁ TRỊ của một ô.
 * @returns {{ ranges: {lo,hi,unit}[], bounds: {op,v,unit}[], dims: string[], values: {v,unit}[] }}
 */
export function parseQty(text) {
  let s = ` ${fold(valuesOnly(text)).replace(/[–—]/g, '-').replace(/×/g, 'x')} `;
  const out = { ranges: [], bounds: [], dims: [], values: [] };
  const cut = (re, fn) => { s = s.replace(re, (...m) => { fn(m); return ' '; }); };

  /* Kích thước "1220 x 2440 (x 18) mm" — một bộ, so nguyên bộ. */
  cut(new RegExp(`(?<![a-z0-9.])${NUM}\\s*x\\s*${NUM}(?:\\s*x\\s*${NUM})?\\s*${UNIT}(?![a-z])`, 'g'), (m) => {
    const u = m[4] || '';
    out.dims.push([m[1], m[2], m[3]].filter(Boolean).map((n) => toMm(toNum(n), u)).join('x'));
  });
  /* Khoảng "5-12mm", "5 mm - 12 mm", "từ 5 đến 12", "5 to 12", "5~12". */
  cut(new RegExp(`(?<![a-z0-9.\\-])(?:tu\\s+)?${NUM}\\s*${UNIT}\\s*(?:-|~|den|to)\\s*${NUM}\\s*${UNIT}(?![a-z])`, 'g'), (m) => {
    const unit = m[4] || m[2] || '';
    const lo = toNum(m[1]);
    const hi = toNum(m[3]);
    out.ranges.push({ lo: Math.min(lo, hi), hi: Math.max(lo, hi), unit });
  });
  /* Cận "≥ 8mm", ">= 8", "min 8", "tối thiểu 8", "ít nhất 8"; "≤", "max", "tối đa", "không quá". */
  cut(new RegExp(`(>=|≥|>|\\bmin(?:imum)?\\.?|\\btoi thieu|\\bit nhat)\\s*${NUM}\\s*${UNIT}(?![a-z])`, 'g'), (m) => {
    out.bounds.push({ op: '>=', v: toNum(m[2]), unit: m[3] || '' });
  });
  cut(new RegExp(`(<=|≤|<|\\bmax(?:imum)?\\.?|\\btoi da|\\bkhong qua)\\s*${NUM}\\s*${UNIT}(?![a-z])`, 'g'), (m) => {
    out.bounds.push({ op: '<=', v: toNum(m[2]), unit: m[3] || '' });
  });
  /* Số đơn — bỏ số dính chữ (mã "GL01", "SA-ST06"). */
  cut(new RegExp(`(?<![a-z0-9.\\-])${NUM}\\s*${UNIT}(?![a-z0-9])`, 'g'), (m) => {
    out.values.push({ v: toNum(m[1]), unit: m[2] || '' });
  });
  return out;
}

const hasQty = (q) => q.ranges.length || q.bounds.length || q.dims.length || q.values.length;

/**
 * Đệ trình có đáp ứng số liệu đề bài không.
 * @returns {null | { ok: boolean, label: string, note: string }}  null = không có số để so.
 */
export function compareValues(requirement, answer) {
  const r = parseQty(requirement);
  const a = parseQty(answer);
  if (!hasQty(r) || !hasQty(a)) return null;

  /* Đề bài là khoảng / cận, đệ trình là số đơn. */
  if ((r.ranges.length || r.bounds.length) && a.values.length && !a.ranges.length) {
    const rangeTxt = [
      ...r.ranges.map((x) => `${fmt(x.lo)}–${fmt(x.hi, x.unit)}`),
      ...r.bounds.map((x) => `${x.op === '>=' ? '≥' : '≤'} ${fmt(x.v, x.unit)}`),
    ].join(', ');
    const fits = (val) => {
      const okRange = r.ranges.every((x) => !sameKind(x.unit, val.unit) || (() => {
        const u = x.unit || val.unit;
        const v = toMm(val.v, val.unit || u);
        return v >= toMm(x.lo, u) - 1e-9 && v <= toMm(x.hi, u) + 1e-9;
      })());
      const okBound = r.bounds.every((x) => !sameKind(x.unit, val.unit) || (() => {
        const u = x.unit || val.unit;
        const v = toMm(val.v, val.unit || u);
        return x.op === '>=' ? v >= toMm(x.v, u) - 1e-9 : v <= toMm(x.v, u) + 1e-9;
      })());
      return okRange && okBound;
    };
    const vals = a.values.filter((v) => [...r.ranges, ...r.bounds].some((x) => sameKind(x.unit, v.unit)));
    if (!vals.length) return null;
    const ngoai = vals.filter((v) => !fits(v));
    const ansTxt = vals.map((v) => fmt(v.v, v.unit)).join(', ');
    return ngoai.length
      ? { ok: false, label: 'Ngoài khoảng đề bài', note: `Đề bài ${rangeTxt}; đệ trình ${ngoai.map((v) => fmt(v.v, v.unit)).join(', ')} — nằm ngoài.` }
      : { ok: true, label: 'Trong khoảng đề bài', note: `Đề bài ${rangeTxt}; đệ trình ${ansTxt} — nằm trong khoảng.` };
  }

  /* Hai bên cùng ghi kích thước: so nguyên bộ (đã đổi về mm). */
  if (r.dims.length && a.dims.length) {
    const thieu = r.dims.filter((d) => !a.dims.includes(d));
    return thieu.length
      ? { ok: false, label: 'Khác kích thước', note: `Đề bài ${r.dims.join(', ')} mm; đệ trình ${a.dims.join(', ')} mm.` }
      : { ok: true, label: 'Cùng kích thước', note: `Hai bên cùng ${r.dims.join(', ')} mm.` };
  }

  /* Số đơn hai bên: mọi số đề bài phải có ở đệ trình (cùng loại đơn vị). */
  if (r.values.length && a.values.length && !r.ranges.length && !r.bounds.length) {
    const key = (v) => `${toMm(v.v, v.unit)}|${LEN[v.unit] ? 'len' : v.unit}`;
    const co = new Set(a.values.map(key));
    const thieu = r.values.filter((v) => !co.has(key(v)) && a.values.some((x) => sameKind(x.unit, v.unit)));
    if (!thieu.length) return null; /* số khớp — để phần so chữ nói tiếp */
    return {
      ok: false,
      label: 'Khác số liệu',
      note: `Đề bài ghi ${thieu.map((v) => fmt(v.v, v.unit)).join(', ')}; đệ trình ghi ${a.values.map((v) => fmt(v.v, v.unit)).join(', ')}.`,
    };
  }
  return null;
}

/* ------------------------------------------------------------ đối chiếu Ti-Vi */

/* Nhãn Anh → cụm Việt trong thư viện spec Ti-Vi. */
const LABEL_VI = [
  [/\bthickness\b|\bdo day\b|\bday\b/, 'do day'],
  [/\bsize\b|\bkich thuoc\b|\bkho\b|\bformat\b/, 'kho'],
  [/\bwidth\b|\brong\b/, 'rong'],
  [/\blength\b|\bdai\b/, 'dai'],
  [/\bheight\b|\bcao\b/, 'cao'],
];

/**
 * Căn cứ Ti-Vi cho số đệ trình: số ấy có trong quy cách thông dụng của nhóm
 * vật liệu không. `specs` = thư viện spec Ti-Vi của nhóm ([{label, value}]).
 * @returns {null | { note: string, inList: boolean }}
 */
export function tiviNote(answer, rowLabel, specs = [], group = '') {
  if (!specs?.length) return null;
  const q = parseQty(answer);
  const vals = q.values.filter((v) => !v.unit || LEN[v.unit]);
  if (!vals.length) return null;
  const nhan = fold([rowLabel, ...String(answer || '').split(/\r?\n/).map(labelOf)].join(' '));
  const keys = LABEL_VI.filter(([re]) => re.test(nhan)).map(([, vi]) => vi);
  if (!keys.length) return null;
  const spec = specs.find((s) => keys.some((k) => fold(s.label).includes(k)));
  if (!spec) return null;
  const raw = String(spec.value || '');
  const [chinh, ...ngoac] = raw.split('(');
  const list = parseQty(chinh).values.map((v) => toMm(v.v, v.unit || 'mm'));
  const thiTruong = parseQty(ngoac.join('(')).ranges[0];
  const tg = (v) => fmt(v.v, v.unit || 'mm');
  const coSan = vals.filter((v) => list.includes(toMm(v.v, v.unit || 'mm')));
  const head = `Ti-Vi${group ? ` (${group})` : ''} · ${spec.label}: ${raw}`;
  if (coSan.length === vals.length) return { inList: true, note: `${head} — ${vals.map(tg).join(', ')} là quy cách có sẵn.` };
  const ngoai = vals.filter((v) => !coSan.includes(v));
  const trongTT = thiTruong && ngoai.every((v) => toMm(v.v, v.unit || 'mm') >= toMm(thiTruong.lo, thiTruong.unit || 'mm')
    && toMm(v.v, v.unit || 'mm') <= toMm(thiTruong.hi, thiTruong.unit || 'mm'));
  return {
    inList: false,
    note: `${head} — ${ngoai.map(tg).join(', ')} ${trongTT ? 'không thuộc dãy thông dụng (vẫn trong dải thị trường): hỏi lại thời gian đặt hàng.' : 'ngoài dải Ti-Vi biết: xem lại.'}`,
  };
}
