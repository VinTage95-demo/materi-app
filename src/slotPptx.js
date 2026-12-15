import JSZip from 'jszip';
import { fold } from './fieldParse.js';
import { SLOT_FIELDS, nameSlots, evaluateSlot, recipeFor, specRowsFor } from './slotForm.js';
import { fitText, textWidth, EMU_PER_PT } from './textFit.js';

/*
 * Form RFA dạng PowerPoint (.pptx).
 *
 * Quy ước của form (user 15/12):
 *   - Nội dung cứng (khung bảng, nhãn "Loại/Code:", logo, ô tích) nằm ở
 *     **slide master** — Ti-MAT không đụng vào.
 *   - Nội dung động là các **shape chữ trên slide**, theo thứ tự hiển thị.
 *
 * Mỗi shape được quy về một **trường** của form RFA bằng đúng bộ trường và
 * công thức của RFA Excel (`SLOT_FIELDS`, `slotRecipes` của dự án): cùng một
 * đơn mapping, xuất ra Excel hay PowerPoint đều đổ cùng một chữ.
 *
 * Shape → trường, theo thứ tự ưu tiên:
 *   1. Người dùng chỉ định (`slotFields`, khoá theo nhãn — như RFA Excel).
 *   2. Tên shape / Alt Text mang tên trường ("Supplier", "Nhà cung cấp",
 *      "supplier") — đổi tên trong Selection Pane là cách chỉ định ngay trên form.
 *   3. Nhãn in trên master gần shape nhất: cùng ô bảng, cùng hàng chữ.
 *   4. Không nhận ra: báo "nhãn lạ", không đoán bừa.
 *
 * Xuất: mỗi mã một slide, nhân từ slide đầu. Trang khổ cứng nên chữ **không
 * bao giờ đẩy khung ra ngoài chỗ của nó**: thu cỡ chữ cho vừa, ưu tiên mỗi
 * đoạn một dòng, chỉ xuống dòng khi khung còn chỗ bên dưới (tới nhãn kế tiếp
 * hoặc đáy ô bảng).
 */

export const isPptxName = (name) => /\.(pptx|potx)$/i.test(String(name || ''));

const NS_DRAWING_DEFAULT_INSET = { l: 91440, r: 91440, t: 45720, b: 45720 };
const CELL_DEFAULT_MARGIN = { l: 91440, r: 91440, t: 45720, b: 45720 };

/* ---------------------------------------------------------------- XML nhỏ */

const kids = (node, name) => Array.from(node?.childNodes || []).filter((n) => n.nodeType === 1 && (!name || n.nodeName === name));
const kid = (node, name) => kids(node, name)[0] || null;
const path = (node, ...names) => names.reduce((n, name) => (n ? kid(n, name) : null), node);
const num = (v, d = 0) => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? d : Number(v));
const attrOf = (node, name) => (node && node.getAttribute ? node.getAttribute(name) : null);
const parse = (xml) => new DOMParser().parseFromString(xml, 'application/xml');
const attr = (tag, name) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? null;
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function resolve(base, target) {
  if (target.startsWith('/')) return target.slice(1);
  const parts = base.split('/');
  parts.pop();
  for (const seg of target.split('/')) {
    if (seg === '..') parts.pop();
    else if (seg !== '.') parts.push(seg);
  }
  return parts.join('/');
}
const relsPathOf = (part) => part.replace(/([^/]+)$/, '_rels/$1.rels');
const relsList = (xml) => [...String(xml || '').matchAll(/<Relationship\b[^>]*>/g)].map((m) => ({
  tag: m[0], id: attr(m[0], 'Id'), type: (attr(m[0], 'Type') || '').split('/').pop(), target: attr(m[0], 'Target') || '', external: attr(m[0], 'TargetMode') === 'External',
}));

async function readText(zip, name) {
  const f = zip.file(name);
  return f ? f.async('string') : null;
}

/** Slide đầu, layout và master của nó. */
async function templateParts(zip) {
  const presXml = await readText(zip, 'ppt/presentation.xml');
  if (!presXml) throw new Error('File không phải PowerPoint .pptx hợp lệ (thiếu ppt/presentation.xml).');
  const presRels = relsList(await readText(zip, 'ppt/_rels/presentation.xml.rels'));
  const sldIds = [...presXml.matchAll(/<p:sldId\b[^>]*\/>/g)].map((m) => ({ tag: m[0], id: Number(attr(m[0], 'id')), rid: attr(m[0], 'r:id') }));
  if (!sldIds.length) throw new Error('File PowerPoint không có slide nào — cần một slide chứa các shape nội dung động.');
  const slides = sldIds.map((s) => ({ ...s, path: resolve('ppt/presentation.xml', presRels.find((r) => r.id === s.rid)?.target || '') }));
  const slidePath = slides[0].path;
  const slideRels = relsList(await readText(zip, relsPathOf(slidePath)));
  const layoutRel = slideRels.find((r) => r.type === 'slideLayout');
  const layoutPath = layoutRel ? resolve(slidePath, layoutRel.target) : null;
  const layoutRels = layoutPath ? relsList(await readText(zip, relsPathOf(layoutPath))) : [];
  const masterRel = layoutRels.find((r) => r.type === 'slideMaster');
  const masterPath = masterRel ? resolve(layoutPath, masterRel.target) : null;
  const masterRels = masterPath ? relsList(await readText(zip, relsPathOf(masterPath))) : [];
  const themeRel = masterRels.find((r) => r.type === 'theme');
  const themePath = themeRel ? resolve(masterPath, themeRel.target) : null;
  const sz = /<p:sldSz\b[^>]*>/.exec(presXml)?.[0] || '';
  return {
    presXml, presRels, slides, slidePath, slideRels, layoutPath, masterPath, themePath,
    slideSize: { cx: num(attr(sz, 'cx'), 9144000), cy: num(attr(sz, 'cy'), 6858000) },
  };
}

/* ---------------------------------------------------------------- font */

function themeFonts(themeXml) {
  const major = /<a:majorFont>\s*<a:latin typeface="([^"]*)"/.exec(themeXml || '')?.[1] || 'Calibri Light';
  const minor = /<a:minorFont>\s*<a:latin typeface="([^"]*)"/.exec(themeXml || '')?.[1] || 'Calibri';
  return { major, minor };
}
const realFace = (face, theme) => {
  if (!face) return theme.minor;
  if (face.startsWith('+mj')) return theme.major;
  if (face.startsWith('+mn')) return theme.minor;
  return face;
};

/** Font của một run (`a:rPr` / `a:endParaRPr`) — cỡ theo pt. */
function fontOfRunNode(rPr, theme, fallbackSize = 18) {
  const latin = rPr ? kid(rPr, 'a:latin') : null;
  return {
    typeface: realFace(attrOf(latin, 'typeface'), theme),
    size: num(attrOf(rPr, 'sz'), fallbackSize * 100) / 100,
    bold: attrOf(rPr, 'b') === '1',
    italic: attrOf(rPr, 'i') === '1',
  };
}

/* ---------------------------------------------------------------- nhãn trên master */

/** Ước lượng vị trí từng đoạn chữ trong một khung (EMU). */
function layoutParagraphs(txBody, box, inset, anchor, theme, defaultSize = 18) {
  const paras = kids(txBody, 'a:p').map((p) => {
    const runs = kids(p, 'a:r');
    const text = runs.map((r) => kid(r, 'a:t')?.textContent || '').join('');
    const firstRPr = runs.length ? kid(runs[0], 'a:rPr') : kid(p, 'a:endParaRPr');
    const font = fontOfRunNode(firstRPr, theme, defaultSize);
    /* Chiều cao dòng theo chữ thật của đoạn; dấu kết đoạn chỉ tính khi đoạn trống. */
    const sizes = (runs.length ? runs.map((r) => kid(r, 'a:rPr')) : [kid(p, 'a:endParaRPr')]).filter(Boolean).map((n) => num(attrOf(n, 'sz'), 0) / 100).filter(Boolean);
    const size = sizes.length ? Math.max(...sizes) : font.size;
    const pPr = kid(p, 'a:pPr');
    const pts = (node) => {
      if (!node) return 0;
      const sp = kid(node, 'a:spcPts');
      if (sp) return num(attrOf(sp, 'val')) / 100;
      const pc = kid(node, 'a:spcPct');
      return pc ? (num(attrOf(pc, 'val')) / 100000) * size * 1.2 : 0;
    };
    const lnPct = kid(kid(pPr, 'a:lnSpc'), 'a:spcPct');
    const lineH = size * 1.2 * (lnPct ? num(attrOf(lnPct, 'val'), 100000) / 100000 : 1);
    /* Bề ngang phần nhãn (tới dấu ":" cuối), đo theo font từng run — để đặt khung giá trị ngay sau nhãn. */
    let labelWidth = 0;
    const cut = text.lastIndexOf(':');
    if (cut >= 0) {
      let left = cut + 1;
      for (const r of runs) {
        const t = kid(r, 'a:t')?.textContent || '';
        const part = t.slice(0, Math.max(0, left));
        left -= t.length;
        if (part) labelWidth += textWidth(part, fontOfRunNode(kid(r, 'a:rPr'), theme, size));
        if (left <= 0) break;
      }
    }
    const height = pts(kid(pPr, 'a:spcBef')) + lineH + pts(kid(pPr, 'a:spcAft'));
    return {
      text, height: height * EMU_PER_PT, spcBef: pts(kid(pPr, 'a:spcBef')) * EMU_PER_PT, spcAft: pts(kid(pPr, 'a:spcAft')) * EMU_PER_PT, lineH: lineH * EMU_PER_PT,
      labelWidth: labelWidth * EMU_PER_PT, marL: num(attrOf(pPr, 'marL'), 0), font: { ...font, size }, firstRPr,
    };
  });
  /*
   * PowerPoint không cộng "khoảng trước" của đoạn đầu và "khoảng sau" của đoạn
   * cuối trong một khung chữ (đo trên form RFA: bỏ hai khoảng này thì vị trí
   * nhãn khớp shape mẫu trong vòng 0,5 pt, và chiều cao bảng khớp khung bảng).
   */
  if (paras.length) {
    paras[0].height -= paras[0].spcBef;
    paras[0].spcBef = 0;
    const last = paras[paras.length - 1];
    last.height -= last.spcAft;
  }
  const total = paras.reduce((a, p) => a + p.height, 0);
  const inner = box.cy - inset.t - inset.b;
  let y = box.y + inset.t + (anchor === 'ctr' ? Math.max(0, (inner - total) / 2) : anchor === 'b' ? Math.max(0, inner - total) : 0);
  return paras.map((p) => {
    const top = y;
    y += p.height;
    const lineTop = top + p.spcBef;
    return {
      text: p.text, top: lineTop, bottom: lineTop + p.lineH, center: lineTop + p.lineH / 2, end: y,
      left: box.x + inset.l + p.marL, right: box.x + box.cx - inset.r, labelEnd: box.x + inset.l + p.marL + p.labelWidth, font: p.font, rPr: p.firstRPr,
    };
  });
}

/** Mọi khung chữ cố định (shape chữ và ô bảng) của master + layout. */
function staticBoxes(xml, theme) {
  if (!xml) return [];
  const doc = parse(xml);
  const tree = path(doc.documentElement, 'p:cSld', 'p:spTree');
  const out = [];
  const visit = (node) => {
    for (const el of kids(node)) {
      if (el.nodeName === 'p:grpSp') { visit(el); continue; }
      if (el.nodeName === 'p:sp') {
        const xfrm = path(el, 'p:spPr', 'a:xfrm');
        const tx = kid(el, 'p:txBody');
        if (!xfrm || !tx) continue;
        /* Shape giữ chỗ của master (tiêu đề, chân trang) không in trên slide. */
        if (path(el, 'p:nvSpPr', 'p:nvPr', 'p:ph')) continue;
        const off = kid(xfrm, 'a:off'); const ext = kid(xfrm, 'a:ext');
        const box = { x: num(attrOf(off, 'x')), y: num(attrOf(off, 'y')), cx: num(attrOf(ext, 'cx')), cy: num(attrOf(ext, 'cy')) };
        const bp = kid(tx, 'a:bodyPr');
        const inset = { l: num(attrOf(bp, 'lIns'), 91440), r: num(attrOf(bp, 'rIns'), 91440), t: num(attrOf(bp, 'tIns'), 45720), b: num(attrOf(bp, 'bIns'), 45720) };
        out.push({ kind: 'shape', box, paras: layoutParagraphs(tx, box, inset, attrOf(bp, 'anchor') || 't', theme) });
        continue;
      }
      if (el.nodeName === 'p:pic') {
        const xfrm = path(el, 'p:spPr', 'a:xfrm');
        const off = kid(xfrm, 'a:off'); const ext = kid(xfrm, 'a:ext');
        if (off && ext) out.push({ kind: 'frame', box: { x: num(attrOf(off, 'x')), y: num(attrOf(off, 'y')), cx: num(attrOf(ext, 'cx')), cy: num(attrOf(ext, 'cy')) }, paras: [] });
        continue;
      }
      if (el.nodeName === 'p:graphicFrame') {
        const off = path(el, 'p:xfrm', 'a:off');
        const ext = path(el, 'p:xfrm', 'a:ext');
        const x0 = num(attrOf(off, 'x')); const y0 = num(attrOf(off, 'y'));
        out.push({ kind: 'frame', box: { x: x0, y: y0, cx: num(attrOf(ext, 'cx')), cy: num(attrOf(ext, 'cy')) }, paras: [] });
        const tbl = path(el, 'a:graphic', 'a:graphicData', 'a:tbl');
        if (!tbl) continue;
        const cols = kids(kid(tbl, 'a:tblGrid'), 'a:gridCol').map((c) => num(attrOf(c, 'w')));
        const rows = kids(tbl, 'a:tr');
        const colX = cols.reduce((acc, w) => [...acc, acc[acc.length - 1] + w], [x0]);
        const insetOf = (pr) => ({ l: num(attrOf(pr, 'marL'), CELL_DEFAULT_MARGIN.l), r: num(attrOf(pr, 'marR'), CELL_DEFAULT_MARGIN.r), t: num(attrOf(pr, 'marT'), CELL_DEFAULT_MARGIN.t), b: num(attrOf(pr, 'marB'), CELL_DEFAULT_MARGIN.b) });
        const cellsOf = (tr) => kids(tr, 'a:tc').map((tc, ci) => ({ tc, ci, pr: kid(tc, 'a:tcPr'), tx: kid(tc, 'a:txBody') }))
          .filter((c) => attrOf(c.tc, 'hMerge') !== '1' && attrOf(c.tc, 'vMerge') !== '1');
        /*
         * `h` của dòng bảng chỉ là chiều cao **tối thiểu**: chữ nhiều hơn thì
         * PowerPoint tự nới dòng khi vẽ. Ước lại chiều cao thật từ chữ trong ô,
         * nếu không mọi nhãn ở dưới dòng ấy bị tính lệch lên trên.
         */
        const rowH = rows.map((tr) => {
          let h = num(attrOf(tr, 'h'));
          cellsOf(tr).forEach((c) => {
            if (!c.tx || num(attrOf(c.tc, 'rowSpan'), 1) > 1) return;
            const inset = insetOf(c.pr);
            const probe = layoutParagraphs(c.tx, { x: 0, y: 0, cx: 0, cy: 0 }, inset, 't', theme);
            const last = probe[probe.length - 1];
            if (last) h = Math.max(h, last.end + inset.b);
          });
          return h;
        });
        /*
         * Khung bảng (`p:xfrm` cy) là chiều cao PowerPoint đã vẽ thật. Phần nới
         * ước lượng không được vượt nó: chia phần dư thật cho các dòng theo tỉ
         * lệ phần nới, để sai số đo không đẩy các nhãn phía dưới lệch xuống.
         */
        const stored = rows.map((tr) => num(attrOf(tr, 'h')));
        const frameCy = num(attrOf(ext, 'cy'));
        const grow = rowH.map((h, k) => h - stored[k]);
        const growSum = grow.reduce((a, b) => a + b, 0);
        const room = frameCy - stored.reduce((a, b) => a + b, 0);
        if (frameCy && growSum > 0 && room >= 0 && growSum > room) {
          const k = room / growSum;
          rowH.forEach((h, r) => { rowH[r] = stored[r] + grow[r] * k; });
        }
        const rowY = rowH.reduce((acc, h) => [...acc, acc[acc.length - 1] + h], [y0]);
        rows.forEach((tr, ri) => {
          cellsOf(tr).forEach(({ tc, ci, pr, tx }) => {
            const span = num(attrOf(tc, 'gridSpan'), 1); const rspan = num(attrOf(tc, 'rowSpan'), 1);
            const box = { x: colX[ci], y: rowY[ri], cx: colX[Math.min(cols.length, ci + span)] - colX[ci], cy: rowY[Math.min(rows.length, ri + rspan)] - rowY[ri] };
            out.push({ kind: 'cell', box, paras: tx ? layoutParagraphs(tx, box, insetOf(pr), attrOf(pr, 'anchor') || 't', theme) : [] });
          });
        });
      }
    }
  };
  visit(tree);
  return out;
}

/* Nhãn nhận giá trị: có dấu ":"; ô tích (ký tự Wingdings ) không phải nhãn. */
const isLabel = (text) => /:/.test(text) && !/^[-]/.test(text.trim());
const labelPart = (text) => {
  const t = String(text || '').replace(/ /g, ' ').trim();
  const i = t.lastIndexOf(':');
  return i >= 0 ? t.slice(0, i + 1).trim() : t;
};
const inside = (b, x, y) => x >= b.x && x <= b.x + b.cx && y >= b.y && y <= b.y + b.cy;

/** Trường do tên shape / Alt Text chỉ ra. */
function fieldFromName(...names) {
  for (const raw of names) {
    const t = fold(String(raw || '')).trim();
    if (!t || /^(textbox|text box|rectangle|hop van ban|khung van ban|shape|google shape)\s*\d*$/.test(t)) continue;
    const key = SLOT_FIELDS.find((f) => fold(f.key) === t.replace(/[^a-z0-9]/g, '') || f.match.some((m) => t.includes(m)));
    if (key) return key;
  }
  return null;
}

const ORANGE = '<a:solidFill><a:schemeClr val="accent2"><a:lumMod val="75000"/></a:schemeClr></a:solidFill>';
const blankText = (t) => !String(t || '').replace(/[\s\u00a0]/g, '');

/**
 * Suy ô nhận giá trị từ nhãn của master khi slide trống.
 *
 * Nhận một nhãn khi: kết thúc bằng ":" và sau dấu ":" chưa có chữ; khớp một
 * trường RFA đã biết; đoạn kế tiếp trong cùng ô không phải chữ giá trị in sẵn
 * ("Kính gửi/To:" ↵ tên công ty); và không có shape chữ cố định của master
 * nằm ngay bên phải trên cùng dòng (chữ "Compliant" in sẵn). Đoạn kế tiếp
 * trống (MÃ VẬT LIỆU ↵ ␣, Vị trí sử dụng ↵ ␣) thì giá trị nằm ở dòng dưới.
 */
function inferSlots(boxes, theme) {
  const out = [];
  let nextId = 9001;
  boxes.forEach((b) => {
    b.paras.forEach((p, pi) => {
      if (!isLabel(p.text)) return;
      const after = p.text.slice(p.text.lastIndexOf(':') + 1);
      if (!blankText(after)) return;
      const label = labelPart(p.text);
      const field = SLOT_FIELDS.find((f) => f.match.some((m) => fold(label).includes(m)));
      if (!field) return;
      const next = b.paras[pi + 1];
      if (next && !blankText(next.text) && !isLabel(next.text)) return;
      const printed = boxes.some((o) => o.kind === 'shape' && o !== b && o.paras.some((q) => !isLabel(q.text) && !blankText(q.text))
        && o.box.x + 91440 >= p.labelEnd - 6 * EMU_PER_PT && o.box.x < p.right
        && Math.abs((o.paras[0]?.center ?? o.box.y) - p.center) <= 10 * EMU_PER_PT);
      if (printed) return;
      const below = next && blankText(next.text);
      const code = field.key === 'materialCode';
      const size = code ? Math.max(13, p.font.size) : p.font.size;
      const inset = { l: 91440, r: 91440, t: 45720, b: 45720 };
      const x = below ? p.left - inset.l : p.labelEnd + 2 * EMU_PER_PT - inset.l;
      /* Giá trị dòng dưới: sát ngay dưới nhãn (khoảng cách đoạn của master là chỗ trống, không phải dòng). */
      const lineTop = below ? p.bottom : p.top;
      const box = {
        x: Math.round(x), y: Math.round(lineTop - inset.t),
        cx: Math.round(p.right - 2 * EMU_PER_PT + inset.r - x), cy: Math.round(size * 1.2 * EMU_PER_PT + inset.t + inset.b),
      };
      const face = p.font.typeface || theme.minor;
      const rPr = `<a:rPr lang="vi-VN" sz="${Math.round(size * 100)}"${code ? ' b="1"' : ''}>${ORANGE}<a:latin typeface="${esc(face)}"/><a:cs typeface="${esc(face)}"/></a:rPr>`;
      const id = nextId++;
      const name = `Ti-MAT ${field.label.split(' / ')[0]}`;
      out.push({
        shapeId: String(id), name, descr: '', box, inset,
        font: { typeface: face, size, bold: code, italic: false }, face: null, sample: '',
        forced: { box: b, pi },
        synth: `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${esc(name)}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>`
          + `<p:spPr><a:xfrm><a:off x="${box.x}" y="${box.y}"/><a:ext cx="${box.cx}" cy="${box.cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>`
          + `<p:txBody><a:bodyPr wrap="square" rtlCol="0"><a:noAutofit/></a:bodyPr><a:lstStyle/><a:p>${code ? '<a:pPr algn="ctr"/>' : ''}<a:r>${rPr}<a:t> </a:t></a:r></a:p></p:txBody></p:sp>`,
      });
    });
  });
  /* Thứ tự hiển thị: trên xuống, trái sang. */
  return out.sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x);
}

/**
 * Đọc bố cục form RFA dạng PowerPoint.
 * @returns layout cùng hình với `readSlotLayout` (slots, sheetName, checkboxes,
 *   logos, source) để tab Mapping / Form dùng nguyên như form Excel.
 */
export async function readPptxSlotLayout(buffer, overrides = {}) {
  const zip = await JSZip.loadAsync(buffer);
  const parts = await templateParts(zip);
  const theme = themeFonts(await readText(zip, parts.themePath || ''));
  const slideXml = await readText(zip, parts.slidePath);
  const doc = parse(slideXml);
  const tree = path(doc.documentElement, 'p:cSld', 'p:spTree');

  /* Shape chữ trên slide, theo thứ tự hiển thị (z-order) — đó là thứ tự trong spTree. */
  const shapes = [];
  kids(tree, 'p:sp').forEach((el) => {
    const cNvPr = path(el, 'p:nvSpPr', 'p:cNvPr');
    const xfrm = path(el, 'p:spPr', 'a:xfrm');
    const tx = kid(el, 'p:txBody');
    if (!cNvPr || !xfrm || !tx) return;
    const off = kid(xfrm, 'a:off'); const ext = kid(xfrm, 'a:ext');
    const bp = kid(tx, 'a:bodyPr');
    const firstP = kid(tx, 'a:p');
    const firstR = firstP ? kid(firstP, 'a:r') : null;
    const rPr = firstR ? kid(firstR, 'a:rPr') : kid(firstP, 'a:endParaRPr');
    const font = fontOfRunNode(rPr, theme, 18);
    /*
     * Shape mẫu hay lẫn font: đoạn đầu theo font của theme (Aptos), đoạn sau
     * Times New Roman — dấu vết của gõ tay, không phải ý của form. Run đầu
     * không ghi font riêng thì lấy font ghi rõ ở chỗ khác trong shape, để mọi
     * slide xuất ra cùng một font.
     */
    const ownFace = attrOf(kid(rPr, 'a:latin'), 'typeface') || '';
    let face = null;
    if (!ownFace || ownFace.startsWith('+')) {
      const faces = Array.from(tx.getElementsByTagName('a:latin')).map((n) => attrOf(n, 'typeface')).filter((f) => f && !f.startsWith('+'));
      if (faces.length) { face = faces[0]; font.typeface = face; }
    }
    shapes.push({
      shapeId: attrOf(cNvPr, 'id'),
      name: attrOf(cNvPr, 'name') || '',
      descr: attrOf(cNvPr, 'descr') || attrOf(cNvPr, 'title') || '',
      box: { x: num(attrOf(off, 'x')), y: num(attrOf(off, 'y')), cx: num(attrOf(ext, 'cx')), cy: num(attrOf(ext, 'cy')) },
      inset: { l: num(attrOf(bp, 'lIns'), NS_DRAWING_DEFAULT_INSET.l), r: num(attrOf(bp, 'rIns'), NS_DRAWING_DEFAULT_INSET.r), t: num(attrOf(bp, 'tIns'), NS_DRAWING_DEFAULT_INSET.t), b: num(attrOf(bp, 'bIns'), NS_DRAWING_DEFAULT_INSET.b) },
      font,
      face,
      sample: kids(tx, 'a:p').map((p) => kids(p, 'a:r').map((r) => kid(r, 'a:t')?.textContent || '').join('')).join('\n'),
    });
  });
  const boxes = [
    ...staticBoxes(await readText(zip, parts.masterPath || ''), theme),
    ...staticBoxes(await readText(zip, parts.layoutPath || ''), theme),
  ];

  /*
   * Form chỉ có master, slide trống (user 15/12 nạp "Master RFA.pptx"): Ti-MAT
   * **suy** ô nhận giá trị từ nhãn trên master, như RFA Excel suy ô khi form
   * không còn tô vàng. Khung chữ được dựng khi xuất, không ghi vào form gốc.
   */
  let inferred = false;
  if (!shapes.length) {
    inferSlots(boxes, theme).forEach((sh) => shapes.push(sh));
    inferred = true;
  }
  if (!shapes.length) throw new Error('Slide đầu của form PowerPoint không có shape chữ nào, và master cũng không có nhãn trường RFA nào còn trống (Loại/Code:, Nhà cung cấp:…) — đặt các shape nội dung động lên slide.');

  /* Ứng viên nhãn cho từng shape: cùng khung (ô bảng / shape chữ) với dòng đầu của shape. */
  const candidates = shapes.map((s, i) => {
    const lineMid = s.box.y + s.inset.t + (s.font.size * 1.2 * EMU_PER_PT) / 2;
    const px = s.box.x + s.inset.l;
    const home = boxes.filter((b) => inside(b.box, px, lineMid));
    const list = [];
    if (s.forced) {
      const p = s.forced.box.paras[s.forced.pi];
      return { lineMid, home: [s.forced.box, ...home.filter((b) => b !== s.forced.box)], list: [{ shape: i, label: labelPart(p.text), dist: -1, box: s.forced.box, pi: s.forced.pi, forced: true }] };
    }
    home.forEach((b) => b.paras.forEach((p, pi) => {
      if (!isLabel(p.text)) return;
      list.push({ shape: i, label: labelPart(p.text), dist: Math.abs(p.center - lineMid), box: b, pi });
    }));
    /*
     * Shape không rơi vào ô nào (ước lượng chiều cao dòng lệch, hay shape để
     * ngoài bảng): nhãn gần nhất có cùng cột với shape, trong khoảng hai dòng
     * chữ. Xa hơn thì không đoán — để người dùng chỉ định.
     */
    if (!list.length) {
      const reach = 2 * s.font.size * 1.2 * EMU_PER_PT + 12 * EMU_PER_PT;
      boxes.forEach((b) => b.paras.forEach((p, pi) => {
        if (!isLabel(p.text) || b.box.x > px || b.box.x + b.box.cx < px) return;
        const dist = Math.abs(p.center - lineMid);
        if (dist <= reach) list.push({ shape: i, label: labelPart(p.text), dist: dist + reach, box: b, pi, fallback: true });
      }));
    }
    return { lineMid, home, list };
  });

  /*
   * Vị trí dọc của nhãn chỉ là ước lượng (khoảng cách đoạn, chiều cao dòng
   * của font thật), sai số dồn dần xuống cuối ô. Nên không so tuyệt đối mà tìm
   * **một độ lệch chung cho mỗi ô** làm các shape trong ô khớp nhãn tốt nhất,
   * rồi mới so khoảng cách. Thứ tự trên-dưới của nhãn và shape vì thế được giữ.
   */
  const groups = new Map();
  candidates.forEach((c, i) => {
    const key = c.list.length ? boxes.indexOf(c.list[0].box) : -1;
    if (key < 0) return;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(i);
  });
  const MAX_SHIFT = 30 * EMU_PER_PT;
  groups.forEach((members) => {
    const lists = members.map((i) => candidates[i].list.map((p) => ({ p, raw: p.box.paras[p.pi].center - candidates[i].lineMid })));
    const shifts = [0, ...lists.flat().map((x) => x.raw).filter((d) => Math.abs(d) <= MAX_SHIFT)];
    let best = 0; let bestCost = Infinity;
    shifts.forEach((d) => {
      const cost = lists.reduce((sum, l) => sum + Math.min(...l.map((x) => Math.abs(x.raw - d))), 0);
      if (cost < bestCost - 1) { bestCost = cost; best = d; }
    });
    lists.flat().forEach((x) => { if (!x.p.forced) x.p.dist = Math.abs(x.raw - best) + (x.p.fallback ? 1e6 : 0); });
  });

  /* Mỗi nhãn chỉ cho một shape: ghép theo khoảng cách gần nhất trước. */
  const pairs = candidates.flatMap((c) => c.list).sort((a, b) => a.dist - b.dist);
  const usedShape = new Map(); const usedLabel = new Set();
  pairs.forEach((p) => {
    const key = `${boxes.indexOf(p.box)}:${p.pi}`;
    if (usedShape.has(p.shape) || usedLabel.has(key)) return;
    usedShape.set(p.shape, p);
    usedLabel.add(key);
  });

  const taken = new Set();
  const slots = shapes.map((s, i) => {
    let cell = s.name || `Shape ${s.shapeId}`;
    if (taken.has(cell)) cell = `${cell} #${s.shapeId}`;
    taken.add(cell);
    const byName = s.synth ? null : fieldFromName(s.name, s.descr);
    const hit = usedShape.get(i) || null;
    const label = byName ? `${byName.label}:` : hit ? hit.label : '';
    /*
     * Chỗ được phép mọc xuống, tới vật cản đầu tiên bên dưới trong cùng cột:
     * nhãn kế tiếp trên master, shape nội dung kế tiếp, hay một khối cố định
     * của master (tiêu đề mục, bảng, ảnh). Đáy ô bảng không dùng: chiều cao
     * dòng bảng chỉ ước được, còn nhãn và khối kế tiếp thì chắc chắn có thật.
     */
    const lineMid = candidates[i].lineMid;
    const px = s.box.x + s.inset.l;
    const overlapX = (b) => b.x < s.box.x + s.box.cx && b.x + b.cx > s.box.x;
    let bottom = parts.slideSize.cy;
    boxes.forEach((b) => {
      if (b.kind !== 'cell' && overlapX(b.box) && b.box.y > s.box.y + EMU_PER_PT) bottom = Math.min(bottom, b.box.y);
      if (b.box.x > px || b.box.x + b.box.cx < px) return;
      /* Nhãn của chính shape này (và các nhãn trên nó) không chặn: vị trí nhãn chỉ là ước lượng. */
      const own = hit && hit.box === b ? b.paras[hit.pi] : null;
      b.paras.forEach((p, pi) => {
        if (!isLabel(p.text) || p.top <= lineMid + 3 * EMU_PER_PT) return;
        if (own && pi <= hit.pi) return;
        bottom = Math.min(bottom, own ? p.top - (own.center - lineMid) : p.top);
      });
    });
    /* Shape khác chặn khi **phần chữ** của hai shape chồng cột (lề trong không tính). */
    const textSpan = (o) => [o.box.x + o.inset.l, o.box.x + o.box.cx - o.inset.r];
    const [a0, a1] = textSpan(s);
    shapes.forEach((o, j) => {
      const [b0, b1] = textSpan(o);
      if (j !== i && b0 < a1 && b1 > a0 && o.box.y > s.box.y + EMU_PER_PT) bottom = Math.min(bottom, o.box.y + o.inset.t);
    });
    bottom = Math.max(bottom, s.box.y + s.box.cy);
    /* Bề ngang dùng được: không vượt mép phải của ô bảng chứa shape (shape mẫu hay kéo lố sang cột bên). */
    let right = s.box.x + s.box.cx;
    candidates[i].home.filter((b) => b.kind === 'cell').forEach((b) => { right = Math.min(right, b.box.x + b.box.cx - 2 * EMU_PER_PT); });
    right = Math.max(right, px + 36 * EMU_PER_PT);
    return {
      cell,
      r: i,
      c: 0,
      order: i + 1,
      shapeId: s.shapeId,
      shapeName: s.name,
      label,
      labelCell: byName ? 'tên shape' : hit ? 'master' : '',
      parent: null,
      box: s.box,
      room: { x: s.box.x, y: s.box.y, cx: Math.min(s.box.cx, right - s.box.x), cy: bottom - s.box.y },
      inset: s.inset,
      font: s.font,
      face: s.face,
      sample: s.sample,
      labelBy: byName ? 'name' : hit ? 'master' : null,
      synth: s.synth || null,
      _labelTop: hit ? hit.box.paras[hit.pi].top : null,
      _labelEnd: hit ? hit.box.paras[hit.pi].labelEnd : null,
    };
  });
  /* Shape không thấy nhãn: khoá chỉ định theo tên shape, để người dùng gán tay được. */
  slots.forEach((s) => { if (!s.label) s.label = s.shapeName || s.cell; });
  nameSlots(slots, overrides);

  return {
    kind: 'pptx',
    source: 'pptx',
    inferred,
    sheetName: `Slide 1 (${parts.slides.length} slide trong file)`,
    slideCount: parts.slides.length,
    slots,
    checkboxes: [],
    logos: [],
    slideSize: parts.slideSize,
  };
}

/* ---------------------------------------------------------------- ghi slide */

const WARN = '9C0006';

/** Thay `sz`, và tô đỏ đậm khi cần, trên một thẻ rPr/endParaRPr (chuỗi XML). */
function restyleRun(rPrXml, size, warn, spc = 0) {
  let x = rPrXml || '<a:rPr lang="vi-VN"/>';
  const selfClosing = /\/>$/.test(x.match(/^<a:(rPr|endParaRPr)\b[^>]*>/)?.[0] || '');
  const tagName = /^<a:(rPr|endParaRPr)/.exec(x)?.[1] || 'rPr';
  x = x.replace(/^<a:(rPr|endParaRPr)\b([^>]*?)(\/?)>/, (m, t, attrs) => {
    let a = attrs.replace(/\s(sz|dirty|err|spc)="[^"]*"/g, '');
    a += ` sz="${Math.round(size * 100)}"`;
    if (spc) a += ` spc="${Math.round(spc * 100)}"`;
    if (warn) a = `${a.replace(/\sb="[^"]*"/, '')} b="1"`;
    return `<a:${t}${a}${selfClosing ? '/' : ''}>`;
  });
  if (warn) {
    const fill = `<a:solidFill><a:srgbClr val="${WARN}"/></a:solidFill>`;
    if (selfClosing) x = x.replace(/\/>$/, `>${fill}</a:${tagName}>`);
    else if (/<a:solidFill>[\s\S]*?<\/a:solidFill>/.test(x)) x = x.replace(/<a:solidFill>[\s\S]*?<\/a:solidFill>/, fill);
    else x = x.replace(/^(<a:(?:rPr|endParaRPr)\b[^>]*>)(\s*<a:ln\b[\s\S]*?<\/a:ln>)?/, `$1$2${fill}`);
  }
  return x;
}

/** Viết lại txBody của một shape: giữ bodyPr/lstStyle/pPr/rPr của form, đổi chữ và cỡ. */
function rewriteTxBody(spXml, lines, fit, warn, cy, face = null) {
  const body = /<p:txBody>([\s\S]*?)<\/p:txBody>/.exec(spXml);
  if (!body) return spXml;
  const inner = body[1];
  let bodyPr = /<a:bodyPr\b[^>]*\/>|<a:bodyPr\b[^>]*>[\s\S]*?<\/a:bodyPr>/.exec(inner)?.[0] || '<a:bodyPr wrap="square"/>';
  /* Khung cố định: bỏ tự giãn khung, chữ đã được đo cho vừa. */
  bodyPr = bodyPr.replace(/<a:(spAutoFit|normAutofit|noAutofit)\b[^>]*\/>|<a:normAutofit\b[^>]*>[\s\S]*?<\/a:normAutofit>/g, '');
  bodyPr = bodyPr.replace(/\swrap="[^"]*"/, '').replace(/^<a:bodyPr/, '<a:bodyPr wrap="square"');
  bodyPr = /\/>$/.test(bodyPr) ? bodyPr.replace(/\/>$/, '><a:noAutofit/></a:bodyPr>') : bodyPr.replace(/<\/a:bodyPr>$/, '<a:noAutofit/></a:bodyPr>');
  const lstStyle = /<a:lstStyle\/>|<a:lstStyle>[\s\S]*?<\/a:lstStyle>/.exec(inner)?.[0] || '<a:lstStyle/>';
  const firstP = /<a:p>[\s\S]*?<\/a:p>|<a:p\/>/.exec(inner)?.[0] || '<a:p/>';
  const pPr = /<a:pPr\b[^>]*\/>|<a:pPr\b[^>]*>[\s\S]*?<\/a:pPr>/.exec(firstP)?.[0] || '';
  const rPr = /<a:rPr\b[^>]*\/>|<a:rPr\b[^>]*>[\s\S]*?<\/a:rPr>/.exec(firstP)?.[0]
    || (/<a:endParaRPr\b[^>]*\/>|<a:endParaRPr\b[^>]*>[\s\S]*?<\/a:endParaRPr>/.exec(firstP)?.[0] || '').replace(/^<a:endParaRPr/, '<a:rPr').replace(/<\/a:endParaRPr>$/, '</a:rPr>')
    || '<a:rPr lang="vi-VN"/>';
  let runPr = restyleRun(rPr, fit.size, warn, fit.spc || 0);
  if (face) {
    const fonts = `<a:latin typeface="${esc(face)}"/><a:cs typeface="${esc(face)}"/>`;
    runPr = runPr.replace(/<a:latin\b[^>]*\/>|<a:cs\b[^>]*\/>/g, '');
    runPr = /\/>$/.test(runPr) ? runPr.replace(/\/>$/, `>${fonts}</a:rPr>`) : runPr.replace(/<\/a:rPr>$/, `${fonts}</a:rPr>`);
  }
  const endPr = runPr.replace(/^<a:rPr/, '<a:endParaRPr').replace(/<\/a:rPr>$/, '</a:endParaRPr>');
  /* Một đoạn cho mỗi dòng ý của giá trị; xuống dòng mềm (nếu có) do PowerPoint tự bẻ trong khung. */
  const paras = (lines.length ? lines : ['']).map((line) => (line
    ? `<a:p>${pPr}<a:r>${runPr}<a:t>${esc(line)}</a:t></a:r>${endPr}</a:p>`
    : `<a:p>${pPr}${endPr}</a:p>`)).join('');
  let out = spXml.replace(body[0], `<p:txBody>${bodyPr}${lstStyle}${paras}</p:txBody>`);
  if (cy) out = out.replace(/(<p:spPr>[\s\S]*?<a:ext\b[^>]*\scy=")(\d+)(")/, `$1${cy}$3`);
  return out;
}

/** Tìm khối `<p:sp>` của shape theo id trong slide XML. */
function shapeBlock(xml, shapeId) {
  const re = /<p:sp>[\s\S]*?<\/p:sp>/g;
  let m;
  while ((m = re.exec(xml))) {
    if (new RegExp(`<p:cNvPr\\b[^>]*\\sid="${shapeId}"`).test(m[0])) return m[0];
  }
  return null;
}

/** Chữ của một ô → các đoạn: mỗi dòng của giá trị là một đoạn. */
const linesOf = (text) => String(text || '').replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/\s+$/, ''));

/**
 * Xuất form RFA PowerPoint: mỗi mã một slide.
 * @returns {{ blob, slideCount, warnings, warnSlides, tally, fits }}
 */
export async function buildSlotPptx(templateBuffer, { records, layout, recipes = {}, specByCode = {}, onProgress } = {}) {
  if (!records?.length) throw new Error('Chưa có vật liệu nào để xuất.');
  if (!layout?.slots?.length) throw new Error('Form PowerPoint không có shape nội dung động nào trên slide.');
  const zip = await JSZip.loadAsync(templateBuffer);
  const parts = await templateParts(zip);
  /* Slide mẫu thường để ẩn (show="0"); slide xuất ra phải hiện, nếu không xuất PDF sẽ bỏ qua. */
  const templateXml = (await readText(zip, parts.slidePath)).replace(/(<p:sld\b[^>]*?)\sshow="0"/, '$1');
  const templateRelsXml = await readText(zip, relsPathOf(parts.slidePath)) || '';
  /* Slide mới chỉ mang quan hệ tới layout / ảnh / link — không mang ghi chú của slide mẫu. */
  const keptRels = relsList(templateRelsXml).filter((r) => r.type !== 'notesSlide');
  const relsHead = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">';
  const relsXml = `${relsHead}${keptRels.map((r) => r.tag).join('')}</Relationships>`;

  let contentTypes = await readText(zip, '[Content_Types].xml');
  let presXml = parts.presXml;
  let presRelsXml = await readText(zip, 'ppt/_rels/presentation.xml.rels');

  /* Bỏ mọi slide cũ (slide mẫu + slide thừa) khỏi bản trình chiếu; dựng lại từ đầu. */
  for (const s of parts.slides) {
    presRelsXml = presRelsXml.replace(new RegExp(`<Relationship\\b[^>]*\\sId="${s.rid}"[^>]*/>`), '');
    const sRels = relsList(await readText(zip, relsPathOf(s.path)));
    for (const r of sRels.filter((x) => x.type === 'notesSlide')) {
      const notes = resolve(s.path, r.target);
      zip.remove(notes); zip.remove(relsPathOf(notes));
      contentTypes = contentTypes.replace(new RegExp(`<Override PartName="/${notes}"[^>]*/>`), '');
    }
    zip.remove(s.path); zip.remove(relsPathOf(s.path));
    contentTypes = contentTypes.replace(new RegExp(`<Override PartName="/${s.path}"[^>]*/>`), '');
  }

  const maxId = Math.max(255, ...parts.slides.map((s) => s.id));
  const usedRids = new Set(relsList(presRelsXml).map((r) => r.id));
  const sldIds = [];
  const warnings = [];
  const fits = [];
  const tally = {};

  for (let index = 0; index < records.length; index += 1) {
    const record = records[index];
    const ordinal = index + 1;
    const specRows = specRowsFor(record, specByCode);
    let xml = templateXml;
    /* Ô suy từ master: dựng khung chữ trên slide (form gốc không đổi). */
    const synth = layout.slots.filter((s) => s.synth && !shapeBlock(xml, s.shapeId)).map((s) => s.synth).join('');
    if (synth) xml = xml.replace('</p:spTree>', `${synth}</p:spTree>`);
    for (const slot of layout.slots) {
      const block = shapeBlock(xml, slot.shapeId);
      if (!block) continue;
      const ev = evaluateSlot(slot, recipeFor(slot, recipes), record, specRows);
      tally[slot.cell] = tally[slot.cell] || { title: slot.title, khop: 0, canhbao: 0, nguoidung: 0, thieu: 0, trong: 0, thuChu: 0, khongVua: 0 };
      tally[slot.cell][ev.status] += 1;
      /*
       * Khác form Excel: shape trên slide mẫu mang **chữ mẫu** của một vật liệu
       * thật (CL-FA-14, LEPUS…). Giữ nguyên là in chữ của mã khác lên mọi slide,
       * nên ô người dùng tự điền / chưa có công thức ra trống.
       */
      const text = ev.status === 'nguoidung' || ev.status === 'trong' ? '' : ev.text;
      const lines = linesOf(text);
      const inner = {
        width: (slot.room.cx - slot.inset.l - slot.inset.r) / EMU_PER_PT,
        height: (slot.room.cy - slot.inset.t - slot.inset.b) / EMU_PER_PT,
      };
      const fit = fitText(lines, inner, { ...slot.font, bold: slot.font.bold || ev.status === 'canhbao' });
      if (fit.size < slot.font.size) tally[slot.cell].thuChu += 1;
      if (!fit.fits) {
        tally[slot.cell].khongVua += 1;
        fits.push({ code: record.code, slide: ordinal, cell: slot.cell, title: slot.title, size: fit.size, text });
      }
      /* Khung cao vừa đủ số dòng đã xếp, không thấp hơn khung của form, không quá chỗ được phép. */
      const need = Math.ceil(fit.lines.length * fit.size * 1.2 * EMU_PER_PT + slot.inset.t + slot.inset.b);
      const cy = Math.min(slot.room.cy, Math.max(slot.box.cy, need));
      /* Giữ nguyên bố cục đoạn của giá trị; dòng mềm do PowerPoint bẻ đúng chỗ đã đo. */
      xml = xml.replace(block, rewriteTxBody(block, text ? lines : [], fit, ev.status === 'canhbao', cy, slot.face));
      if (ev.status === 'canhbao') warnings.push({ code: record.code, slide: ordinal, cell: slot.cell, title: slot.title, text, reasons: ev.reasons });
    }
    const slidePath = `ppt/slides/slide${ordinal}.xml`;
    zip.file(slidePath, xml);
    zip.file(relsPathOf(slidePath), relsXml);
    contentTypes = contentTypes.replace('</Types>', `<Override PartName="/${slidePath}" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/></Types>`);
    let rid = `rIdTiMat${ordinal}`;
    while (usedRids.has(rid)) rid = `${rid}x`;
    usedRids.add(rid);
    presRelsXml = presRelsXml.replace('</Relationships>', `<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${ordinal}.xml"/></Relationships>`);
    sldIds.push(`<p:sldId id="${maxId + ordinal}" r:id="${rid}"/>`);
    onProgress?.(ordinal, records.length);
  }

  presXml = presXml.replace(/<p:sldIdLst>[\s\S]*?<\/p:sldIdLst>/, `<p:sldIdLst>${sldIds.join('')}</p:sldIdLst>`);
  zip.file('ppt/presentation.xml', presXml);
  zip.file('ppt/_rels/presentation.xml.rels', presRelsXml);
  zip.file('[Content_Types].xml', contentTypes);
  const app = await readText(zip, 'docProps/app.xml');
  if (app) zip.file('docProps/app.xml', app.replace(/<Slides>\d+<\/Slides>/, `<Slides>${records.length}</Slides>`).replace(/<Notes>\d+<\/Notes>/, '<Notes>0</Notes>'));
  /* Ảnh thu nhỏ của file mẫu là ảnh của vật liệu mẫu — bỏ đi cho khỏi nhầm. */
  if (zip.file('docProps/thumbnail.jpeg')) {
    zip.remove('docProps/thumbnail.jpeg');
    zip.file('_rels/.rels', (await readText(zip, '_rels/.rels')).replace(/<Relationship\b[^>]*thumbnail[^>]*\/>/, ''));
  }

  const blob = await zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    compression: 'DEFLATE',
  });
  return {
    blob,
    slideCount: records.length,
    warnings,
    warnSlides: new Set(warnings.map((w) => w.slide)).size,
    tally,
    overflow: fits,
  };
}
