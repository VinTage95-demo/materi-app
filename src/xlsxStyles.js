/*
 * Kiểu ô cảnh báo cho file xuất: chữ đỏ đậm 9C0006 trên đúng kiểu ô của form master
 * (nền, viền, cỡ chữ giữ nguyên). Dùng chung cho form ô vàng (RFA) và form bảng MAT.
 */

const WARN_RGB = 'FF9C0006';
const attr = (tag, name) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? null;

/* Chữ đỏ đậm trên đúng kiểu ô của master: nhân bản xf của ô, chỉ đổi font. */
export function warnStyles(stylesXml) {
  const fontsBody = /<fonts\b[^>]*>([\s\S]*?)<\/fonts>/.exec(stylesXml)?.[1] || '';
  const fonts = [...fontsBody.matchAll(/<font\b[^>]*\/>|<font\b[^>]*>[\s\S]*?<\/font>/g)].map((m) => m[0]);
  const xfsBody = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(stylesXml)?.[1] || '';
  const xfs = [...xfsBody.matchAll(/<xf\b[^>]*\/>|<xf\b[^>]*>[\s\S]*?<\/xf>/g)].map((m) => m[0]);
  const cache = new Map();
  const addFonts = [];
  const addXfs = [];

  const warnFont = (font) => {
    let inner = font.endsWith('/>') ? '' : font.replace(/^<font\b[^>]*>/, '').replace(/<\/font>$/, '');
    inner = inner.replace(/<b\b[^>]*\/>/g, '').replace(/<color\b[^>]*\/>/g, '');
    inner = `<b/>${inner}`;
    if (/<sz\b[^>]*\/>/.test(inner)) inner = inner.replace(/(<sz\b[^>]*\/>)/, `$1<color rgb="${WARN_RGB}"/>`);
    else inner += `<color rgb="${WARN_RGB}"/>`;
    return `<font>${inner}</font>`;
  };

  return {
    ok: fonts.length > 0 && xfs.length > 0,
    warnOf(style) {
      const s = Number(style || 0);
      if (cache.has(s)) return cache.get(s);
      const xf = xfs[s] || xfs[0];
      const font = fonts[Number(attr(xf, 'fontId') || 0)] || fonts[0];
      const fontId = fonts.length + addFonts.length;
      addFonts.push(warnFont(font));
      let next = /fontId="/.test(xf) ? xf.replace(/fontId="\d+"/, `fontId="${fontId}"`) : xf.replace('<xf', `<xf fontId="${fontId}"`);
      next = /applyFont="/.test(next) ? next.replace(/applyFont="[^"]*"/, 'applyFont="1"') : next.replace('<xf', '<xf applyFont="1"');
      const id = xfs.length + addXfs.length;
      addXfs.push(next);
      cache.set(s, id);
      return id;
    },
    apply(xml) {
      if (!addXfs.length) return xml;
      return xml
        .replace(/<fonts\b([^>]*)>([\s\S]*?)<\/fonts>/, (all, attrs, body) => `<fonts${attrs.replace(/\scount="\d+"/, ` count="${fonts.length + addFonts.length}"`)}>${body}${addFonts.join('')}</fonts>`)
        .replace(/<cellXfs\b([^>]*)>([\s\S]*?)<\/cellXfs>/, (all, attrs, body) => `<cellXfs${attrs.replace(/\scount="\d+"/, ` count="${xfs.length + addXfs.length}"`)}>${body}${addXfs.join('')}</cellXfs>`);
    },
  };
}

export const styleOf = (xml, ref) => new RegExp(`<c r="${ref}"[^>]*?\\ss="(\\d+)"`).exec(xml)?.[1] || '0';
export const setStyle = (xml, ref, s) => xml.replace(
  new RegExp(`<c r="${ref}"([^>]*?)(/?>)`),
  (all, attrs, end) => `<c r="${ref}"${attrs.replace(/\s+s="\d+"/, '')} s="${s}"${end}`,
);

/*
 * Kiểu ô tuỳ biến (1.2.7): chữ màu / đậm / nền tô, nhân bản đúng xf của ô
 * master — viền, canh lề, cỡ chữ giữ nguyên. Dùng cho dòng MAT có sai lệch:
 * ô đề bài + đệ trình nền vàng, tiêu đề dòng + đánh giá chữ đỏ (MAT mẫu 19/09).
 */
export const YELLOW_RGB = 'FFFFFF00';
export const RED_RGB = 'FFFF0000';

export function styleBook(stylesXml) {
  const section = (tag, item) => {
    const body = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`).exec(stylesXml)?.[1] || '';
    return [...body.matchAll(new RegExp(`<${item}\\b[^>]*/>|<${item}\\b[^>]*>[\\s\\S]*?</${item}>`, 'g'))].map((m) => m[0]);
  };
  const fonts = section('fonts', 'font');
  const fills = section('fills', 'fill');
  const xfs = section('cellXfs', 'xf');
  const addFonts = [];
  const addFills = [];
  const addXfs = [];
  const cache = new Map();

  const fontOf = (style) => {
    const xf = xfs[Number(style || 0)] || xfs[0] || '';
    return fonts[Number(attr(xf, 'fontId') || 0)] || fonts[0] || '<font/>';
  };
  const recolour = (font, { color, bold }) => {
    let inner = font.endsWith('/>') ? '' : font.replace(/^<font\b[^>]*>/, '').replace(/<\/font>$/, '');
    if (bold !== undefined) inner = inner.replace(/<b\b[^>]*\/>/g, '');
    if (color) inner = inner.replace(/<color\b[^>]*\/>/g, '');
    if (bold) inner = `<b/>${inner}`;
    if (color) {
      if (/<sz\b[^>]*\/>/.test(inner)) inner = inner.replace(/(<sz\b[^>]*\/>)/, `$1<color rgb="${color}"/>`);
      else inner += `<color rgb="${color}"/>`;
    }
    return `<font>${inner}</font>`;
  };
  const set = (xf, name, value) => (new RegExp(`\\s${name}="`).test(xf)
    ? xf.replace(new RegExp(`\\s${name}="[^"]*"`), ` ${name}="${value}"`)
    : xf.replace('<xf', `<xf ${name}="${value}"`));

  return {
    ok: fonts.length > 0 && xfs.length > 0,
    /** Chỉ số xf mới: cùng kiểu ô, đổi màu chữ / đậm / nền. */
    variant(style, { color = null, bold, fill = null } = {}) {
      const s = Number(style || 0);
      const key = `${s}|${color}|${bold}|${fill}`;
      if (cache.has(key)) return cache.get(key);
      let xf = xfs[s] || xfs[0];
      if (color || bold !== undefined) {
        const fontId = fonts.length + addFonts.length;
        addFonts.push(recolour(fontOf(s), { color, bold }));
        xf = set(set(xf, 'fontId', fontId), 'applyFont', 1);
      }
      if (fill) {
        const fillId = fills.length + addFills.length;
        addFills.push(`<fill><patternFill patternType="solid"><fgColor rgb="${fill}"/><bgColor indexed="64"/></patternFill></fill>`);
        xf = set(set(xf, 'fillId', fillId), 'applyFill', 1);
      }
      const id = xfs.length + addXfs.length;
      addXfs.push(xf);
      cache.set(key, id);
      return id;
    },
    /** Thuộc tính chữ của ô dưới dạng `<rPr>` cho chữ nhiều định dạng trong một ô. */
    runProps(style, { color = null, bold = false } = {}) {
      const font = fontOf(style);
      const tag = (name) => new RegExp(`<${name}\\b[^>]*/>`).exec(font)?.[0] || '';
      const name = attr(tag('name'), 'val');
      const parts = [
        bold || /<b\b/.test(font) ? '<b/>' : '',
        /<i\b/.test(font) ? '<i/>' : '',
        tag('sz'),
        color ? `<color rgb="${color}"/>` : tag('color'),
        name ? `<rFont val="${name}"/>` : '',
        tag('family'),
        tag('scheme'),
      ];
      return `<rPr>${parts.join('')}</rPr>`;
    },
    apply(xml) {
      let out = xml;
      const bump = (tag, base, extra) => {
        if (!extra.length) return;
        out = out.replace(new RegExp(`<${tag}\\b([^>]*)>([\\s\\S]*?)</${tag}>`), (all, attrs, body) => `<${tag}${attrs.replace(/\scount="\d+"/, ` count="${base.length + extra.length}"`)}>${body}${extra.join('')}</${tag}>`);
      };
      bump('fonts', fonts, addFonts);
      bump('fills', fills, addFills);
      bump('cellXfs', xfs, addXfs);
      return out;
    },
  };
}
