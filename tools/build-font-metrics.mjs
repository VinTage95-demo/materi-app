// Dựng bảng bề ngang chữ cho src/fontMetrics.js từ font Liberation (cùng số đo
// với Times New Roman / Arial). Chạy một lần khi cần đổi bảng:
//   node tools/build-font-metrics.mjs /usr/share/fonts/truetype/liberation > src/fontMetrics.js
import { readFileSync } from 'node:fs';

const dir = process.argv[2] || '/usr/share/fonts/truetype/liberation';
const FILES = {
  serif: ['LiberationSerif-Regular', 'LiberationSerif-Bold', 'LiberationSerif-Italic', 'LiberationSerif-BoldItalic'],
  sans: ['LiberationSans-Regular', 'LiberationSans-Bold', 'LiberationSans-Italic', 'LiberationSans-BoldItalic'],
};
/* ASCII in được + chữ gốc tiếng Việt không tách được bằng NFD. */
const CHARS = [...Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)), ...'đĐơƠưƯ–—‘’“”•…×°±²³µ½¼¾'].join('');

function widths(path) {
  const buf = readFileSync(path);
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const n = dv.getUint16(4);
  const tables = {};
  for (let i = 0; i < n; i += 1) {
    const o = 12 + i * 16;
    tables[buf.toString('latin1', o, o + 4)] = dv.getUint32(o + 8);
  }
  const upem = dv.getUint16(tables.head + 18);
  const nHM = dv.getUint16(tables.hhea + 34);
  const adv = (g) => dv.getUint16(tables.hmtx + 4 * Math.min(g, nHM - 1));
  const cmap = tables.cmap;
  let sub = null;
  for (let i = 0; i < dv.getUint16(cmap + 2); i += 1) {
    const pid = dv.getUint16(cmap + 4 + i * 8); const eid = dv.getUint16(cmap + 6 + i * 8);
    const off = dv.getUint32(cmap + 8 + i * 8);
    if (pid === 3 && eid === 1 && dv.getUint16(cmap + off) === 4) sub = cmap + off;
  }
  const segX2 = dv.getUint16(sub + 6);
  const ends = sub + 14; const starts = ends + segX2 + 2; const deltas = starts + segX2; const ranges = deltas + segX2;
  const glyph = (cp) => {
    for (let s = 0; s < segX2 / 2; s += 1) {
      const end = dv.getUint16(ends + s * 2);
      if (cp > end) continue;
      const start = dv.getUint16(starts + s * 2);
      if (cp < start) return 0;
      const delta = dv.getInt16(deltas + s * 2); const ro = dv.getUint16(ranges + s * 2);
      if (!ro) return (cp + delta) & 0xffff;
      const g = dv.getUint16(ranges + s * 2 + ro + (cp - start) * 2);
      return g ? (g + delta) & 0xffff : 0;
    }
    return 0;
  };
  return [...CHARS].map((ch) => Math.round((adv(glyph(ch.codePointAt(0))) * 1000) / upem));
}

const out = {};
for (const [family, files] of Object.entries(FILES)) out[family] = files.map((f) => widths(`${dir}/${f}.ttf`).join(','));
console.log(`/* Sinh bởi tools/build-font-metrics.mjs — đừng sửa tay. Bề ngang ký tự theo 1/1000 em,
 * đo từ Liberation Serif / Sans (cùng số đo với Times New Roman / Arial).
 * Thứ tự kiểu: thường, đậm, nghiêng, đậm nghiêng. */
export const METRIC_CHARS = ${JSON.stringify(CHARS)};
export const METRICS = {
${Object.entries(out).map(([k, v]) => `  ${k}: [\n${v.map((s) => `    [${s}],`).join('\n')}\n  ],`).join('\n')}
};`);
