import { METRIC_CHARS, METRICS } from './fontMetrics.js';

/*
 * Đo chữ và xếp chữ vào một khung cố định — cho bộ xuất PowerPoint.
 *
 * Trang PowerPoint là khổ cứng: khung chữ không được đẩy trang dài ra như dòng
 * Excel. Nên ở đây không nới khung mà **thu cỡ chữ** cho vừa, và ưu tiên giữ
 * mỗi đoạn trên một dòng (người đọc hồ sơ dò theo dòng nhãn bên trái).
 *
 * Bề ngang ký tự lấy từ Liberation Serif / Sans, cùng số đo với Times New
 * Roman / Arial. Font khác thì quy về một trong hai họ — sai số vài phần trăm,
 * nên mọi phép đo đều chừa một biên an toàn.
 */

const INDEX = new Map([...METRIC_CHARS].map((ch, i) => [ch, i]));
const SERIF = /times|serif|cambria|georgia|garamond|book antiqua|palatino|vni-times|\.vntime/i;
/* Họ sans hẹp/rộng hơn Arial một chút: nhân hệ số cho chắc. */
const WIDE_SANS = /aptos|calibri light|verdana|tahoma|segoe/i;

export const EMU_PER_PT = 12700;

export function familyOf(typeface = '') {
  return SERIF.test(typeface) ? 'serif' : 'sans';
}

function charWidth(table, ch) {
  let i = INDEX.get(ch);
  if (i === undefined) {
    /* Chữ có dấu tiếng Việt: bề ngang của chữ gốc (dấu không chiếm chỗ ngang). */
    const base = ch.normalize('NFD')[0];
    i = INDEX.get(base);
  }
  if (i === undefined) return /[̀-ͯ]/.test(ch) ? 0 : 556;
  return table[i];
}

/** Bề ngang (pt) của một chuỗi ở cỡ `size` pt. */
export function textWidth(text, { typeface = '', size = 10, bold = false, italic = false } = {}) {
  const family = familyOf(typeface);
  const table = METRICS[family][(bold ? 1 : 0) + (italic ? 2 : 0)];
  const factor = family === 'sans' && WIDE_SANS.test(typeface) ? 1.06 : 1;
  let units = 0;
  for (const ch of String(text || '')) units += charWidth(table, ch);
  return (units * size * factor) / 1000;
}

/**
 * Bẻ một đoạn thành các dòng vừa bề ngang `width` (pt). Bẻ ở khoảng trắng;
 * một từ dài hơn cả dòng thì bẻ theo ký tự.
 */
export function wrapParagraph(text, width, font) {
  const words = String(text || '').split(/(\s+)/).filter((w) => w.length);
  const lines = [];
  let line = '';
  const fits = (t) => textWidth(t, font) <= width;
  for (const word of words) {
    if (/^\s+$/.test(word)) { if (line) line += word; continue; }
    const tryLine = line + word;
    if (fits(tryLine.trimEnd())) { line = tryLine; continue; }
    if (line.trim()) lines.push(line.trimEnd());
    line = '';
    if (fits(word)) { line = word; continue; }
    /* Từ dài hơn cả dòng: bẻ theo ký tự. */
    for (const ch of word) {
      if (line && !fits(line + ch)) { lines.push(line); line = ''; }
      line += ch;
    }
  }
  if (line.trim() || !lines.length) lines.push(line.trimEnd());
  return lines;
}

/**
 * Chọn cỡ chữ cho một khung cố định.
 *
 * @param {string[]} paragraphs các đoạn (mỗi đoạn một dòng ý)
 * @param {object} box `{ width, height }` theo pt — phần trong lề của khung
 * @param {object} font `{ typeface, size, bold, italic }` — `size` là cỡ gốc của form
 * @param {object} opt  `minSize`, `lineFactor` (chiều cao dòng / cỡ chữ), `safety`
 * @returns {{ size, lines, height, wrapped, fits, spc? }} — `spc` (pt, âm) khi phải khép chữ
 *
 * Thứ tự ưu tiên:
 *   1. Giữ cỡ gốc, mỗi đoạn một dòng.
 *   2. Thu chữ (tới `noWrapFloor` × cỡ gốc) để mỗi đoạn vẫn một dòng.
 *   3. Cho xuống dòng trong khung, thu chữ dần tới `minSize`.
 *   4. Ở `minSize`, khép khoảng cách chữ (tối đa 15 % cỡ chữ).
 *   5. Vẫn không vừa: giữ `minSize`, báo `fits: false` — không cắt chữ, không
 *      thêm trang.
 */
export function fitText(paragraphs, box, font, opt = {}) {
  const base = font.size || 10;
  const minSize = Math.min(base, opt.minSize ?? Math.max(6, Math.round(base * 0.6 * 2) / 2));
  const floor = Math.max(minSize, Math.round(base * (opt.noWrapFloor ?? 0.8) * 2) / 2);
  const lineFactor = opt.lineFactor ?? 1.2;
  const width = box.width * (opt.safety ?? 0.96);
  const paras = paragraphs.length ? paragraphs : [''];
  const layout = (size, wrap) => {
    const f = { ...font, size };
    const lines = paras.flatMap((p) => (wrap ? wrapParagraph(p, width, f) : [p]));
    const widest = Math.max(0, ...lines.map((l) => textWidth(l, f)));
    return { size, lines, height: lines.length * size * lineFactor, wrapped: lines.length > paras.length, widest };
  };
  const sizes = (from, to) => {
    const out = [];
    for (let s = from; s >= to - 1e-9; s -= 0.5) out.push(Math.round(s * 2) / 2);
    return out;
  };
  for (const s of sizes(base, floor)) {
    const l = layout(s, false);
    if (l.widest <= width && l.height <= box.height + 0.01) return { ...l, fits: true };
  }
  for (const s of sizes(base, minSize)) {
    const l = layout(s, true);
    if (l.height <= box.height + 0.01 && l.widest <= width) return { ...l, fits: true };
  }
  /*
   * Cỡ nhỏ nhất mà vẫn tràn: khép khoảng cách chữ (spc âm, như "Condensed"
   * của PowerPoint) tới 15 % cỡ chữ, mỗi đoạn vẫn một dòng.
   */
  const l0 = layout(minSize, false);
  if (l0.height <= box.height + 0.01) {
    for (let k = 1; k <= 6; k += 1) {
      const spc = -Math.round(minSize * 0.025 * k * 100) / 100;
      const f = { ...font, size: minSize };
      const widest = Math.max(0, ...paras.map((p) => textWidth(p, f) + spc * Math.max(0, [...p].length - 1)));
      if (widest <= width) return { ...l0, widest, spc, fits: true };
    }
  }
  return { ...layout(minSize, true), fits: false };
}
