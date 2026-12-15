import { fold, bilingualJoin, sameText, looksLikeCode, KIND_LABEL, locationLines, DETAIL_KINDS, detailPart } from './fieldParse.js';
import { specValue } from './specTable.js';
import { readSpecTemplate } from './specTemplate.js';

/*
 * Form "ô vàng" — form master kiểu RFA (quyết định 12/09).
 *
 * Form MAT cũ là một bảng: dòng mục × cột Yêu cầu / Đệ trình. Form RFA thì là
 * một tờ bìa: nhãn nằm rải khắp trang, giá trị ghi vào ô cạnh hoặc dưới nhãn.
 * Người dựng form **tô vàng** những ô nhận giá trị. Đó là quy ước của form
 * master, và là thứ duy nhất Ti-MAT cần để biết đổ dữ liệu vào đâu.
 *
 * Mỗi ô vàng được gắn với **nhãn** của nó ("Loại/Code:", "Nhà cung cấp/
 * Supplier:"), rồi nhãn quy về một **trường** (`loaiCode`, `supplier`…). Công
 * thức lưu theo trường, không theo địa chỉ ô — nên nạp Tracking mới, hay form
 * master bản mới dời ô xuống vài dòng, logic vẫn chạy mà không phải nối lại.
 */

export const isYellow = (rgb) => /^(FFFF00|FFFF33|FFFF66|FFFF99|FFF200)$/i.test(String(rgb || '').slice(-6));

/* Đánh dấu "người dùng tự điền": Ti-MAT để trống ô, không sinh giá trị. */
export const USER = '@user';

/*
 * Trường của form ô vàng. `match` so với nhãn đã bỏ dấu; thứ tự có nghĩa —
 * nhãn khớp trường đầu tiên trong danh sách. `recipe` là mặc định của Ti-MAT
 * (đã duyệt trên PDF đề bài 12/09); người dùng sửa được và lưu thành đơn.
 */
export const SLOT_FIELDS = [
  { key: 'submittalNo', label: 'Hồ sơ đệ trình số / Submittal No', match: ['submittal no', 'ho so de trinh so'], recipe: USER },
  { key: 'submitDate', label: 'Ngày đệ trình / Submit date', match: ['submit date', 'ngay de trinh'], recipe: USER },
  { key: 'returnDate', label: 'Ngày trả / Return date', match: ['return date', 'ngay tra'], recipe: USER },
  { key: 'materialCode', label: 'Mã vật liệu / Material code', match: ['material code', 'ma vat lieu'], recipe: '{code}' },
  { key: 'specRef', label: 'Tham khảo tiêu chuẩn / Spec, BOQ ref', match: ['boq ref', 'tham khao tieu chuan'], recipe: '' },
  { key: 'applyArea', label: 'Vị trí sử dụng / Apply area', match: ['apply area', 'vi tri su dung'], recipe: '{loc}' },
  { key: 'loaiCode', label: 'Loại / Code', match: ['loai/code', 'loai / code', 'loai/ code', 'loai /code'], recipe: '{p.colour}_{p.productCode}' },
  { key: 'supplier', label: 'Nhà cung cấp / Supplier', match: ['supplier', 'nha cung cap'], recipe: '{p.brand}' },
  { key: 'series', label: 'Chủng loại / Series', match: ['series', 'chung loai'], recipe: '{p.description}' },
  { key: 'compliance', label: 'Theo HĐ và BOQ / Contract and BOQ', match: ['contract and boq', 'theo hd va boq', 'theo hd'], recipe: '{boq}', userWhenEmpty: true },
  { key: 'size', label: 'Kích thước / Size', match: ['size', 'kich thuoc'], recipe: '{p.sizeFull}' },
  { key: 'manufacturer', label: 'Nhà sản xuất / Manufacturer', match: ['manufacturer', 'nha san xuat'], recipe: '' },
  { key: 'origin', label: 'Xuất xứ / Origin', match: ['origin', 'xuat xu'], recipe: '{origin}' },
  /*
   * Ba trường của khối SPEC mà form RFA không có. Thêm vào đây chứ không dựng
   * một bộ trường riêng: một hồ sơ chỉ nên có **một** bộ tên trường, nếu không
   * đơn mapping làm cho form này đem sang form kia là không áp được.
   */
  { key: 'finish', label: 'Hoàn thiện / Finish', match: ['hoan thien', 'finish'], recipe: '' },
  { key: 'technical', label: 'Thông số kỹ thuật / Technical', match: ['thong so ky thuat', 'technical'], recipe: '' },
  { key: 'note', label: 'Ghi chú / Note', match: ['ghi chu', 'remark'], recipe: '' },
];
const FIELD_BY_KEY = Object.fromEntries(SLOT_FIELDS.map((f) => [f.key, f]));

const L = (c) => {
  let n = c; let out = '';
  while (n >= 0) { out = String.fromCharCode(65 + (n % 26)) + out; n = Math.floor(n / 26) - 1; }
  return out;
};
const colOf = (letters) => [...letters].reduce((acc, ch) => acc * 26 + (ch.charCodeAt(0) - 64), 0) - 1;

/**
 * Bố cục form ô vàng. Trả về null khi sheet không có ô vàng nào.
 *
 * Nhãn của một ô vàng:
 *   1. Bên trái, cùng dòng: ô gần nhất có chữ kết thúc bằng ":" (gặp ô vàng
 *      khác hay chữ không phải nhãn thì dừng).
 *   2. Không có thì nhìn lên, cùng cột: gặp ô vàng thì là **phần nối tiếp**
 *      của ô ấy (D17–D20 dưới D16); gặp chữ thì đó là nhãn.
 */
export function readSlotLayout(workbook, overrides = {}) {
  const sheet = workbook?.sheets?.[0];
  if (!sheet) return null;
  const rows = sheet.rows || [];
  const merges = (sheet.merges || []).map((m) => ({
    r0: m.startRow ?? m.top, r1: m.endRow ?? m.bottom, c0: m.startCol ?? m.left, c1: m.endCol ?? m.right,
  }));
  const anchorOf = (r, c) => merges.find((m) => r >= m.r0 && r <= m.r1 && c >= m.c0 && c <= m.c1) || null;
  const covered = (r, c) => { const m = anchorOf(r, c); return m && (m.r0 !== r || m.c0 !== c); };
  const textAt = (r, c) => { const m = anchorOf(r, c); return String((rows[m ? m.r0 : r] || [])[m ? m.c0 : c] || '').trim(); };
  const yellow = (r, c) => { const m = anchorOf(r, c); return isYellow(sheet.fills?.get(`${m ? m.r0 : r}:${m ? m.c0 : c}`)); };

  const cells = [];
  const width = Math.max(4, ...rows.map((r) => r.length));
  for (let r = 0; r < rows.length + 2; r += 1) {
    for (let c = 0; c < width; c += 1) {
      if (!covered(r, c) && isYellow(sheet.fills?.get(`${r}:${c}`))) cells.push({ r, c });
    }
  }
  if (!cells.length) return null;

  const labelOf = new Map();
  const slots = cells.map(({ r, c }) => {
    const ref = `${L(c)}${r + 1}`;
    let label = '';
    let labelCell = '';
    let parent = null;
    for (let x = c - 1; x >= 0; x -= 1) {
      if (yellow(r, x)) break;
      const t = textAt(r, x);
      if (!t) continue;
      if (/:\s*$/.test(t)) { label = t; const m = anchorOf(r, x); labelCell = `${L(m ? m.c0 : x)}${(m ? m.r0 : r) + 1}`; }
      break;
    }
    if (!label) {
      for (let y = r - 1; y >= 0; y -= 1) {
        if (covered(y, c) && anchorOf(y, c)?.r0 === anchorOf(r, c)?.r0) continue;
        if (yellow(y, c)) { const m = anchorOf(y, c); parent = `${L(m ? m.c0 : c)}${(m ? m.r0 : y) + 1}`; break; }
        const t = textAt(y, c);
        if (!t) continue;
        label = t; const m = anchorOf(y, c); labelCell = `${L(m ? m.c0 : c)}${(m ? m.r0 : y) + 1}`;
        break;
      }
    }
    return { cell: ref, r, c, label, labelCell, parent };
  });

  nameSlots(slots, overrides);

  const checkboxes = [];
  rows.forEach((row, r) => row.forEach((t, c) => { if (!covered(r, c) && /^c\s+\S/.test(String(t || ''))) checkboxes.push(`${L(c)}${r + 1}`); }));
  return {
    sheetName: sheet.name,
    slots,
    checkboxes,
    logos: (sheet.images || []).filter((im) => im.inCell).map((im) => `${L(im.col)}${im.row + 1}`),
  };
}

/**
 * Khoá của một ô vàng theo **nhãn in trên form** — thứ không đổi khi người
 * dựng form dời dòng, chèn cột hay đổi màu ô.
 *
 * Dùng làm khoá cho việc người dùng tự chỉ định "ô này là trường nào"
 * (`slotFields`): địa chỉ ô thì đổi theo bản form, nhãn thì không.
 */
export function slotLabelKey(label, fallback = '') {
  const clean = fold(String(label || '')).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
  return clean || fold(fallback) || '';
}

/* Ô nối tiếp mang nhãn của ô cha, đánh số #2, #3…; nhãn quy về trường. */
export function nameSlots(slots, overrides = {}) {
  const labelOf = new Map();
  const byCell = Object.fromEntries(slots.map((s) => [s.cell, s]));
  slots.forEach((s) => {
    let p = s;
    while (p.parent && byCell[p.parent]) p = byCell[p.parent];
    if (p !== s) { s.label = p.label; s.labelCell = p.labelCell; s.root = p.cell; }
  });
  slots.forEach((s) => {
    /*
     * Người dùng chỉ định thắng máy đoán (1.3.14).
     *
     * Form master bản khác ghi nhãn khác đi ("Code / Mã:" thay cho "Loại/
     * Code:") là máy hết nhận ra, ô ấy thành "nhãn lạ" và mọi công thức đã
     * dựng cho trường ấy không áp được — nhìn trên màn hình thì vẫn có ô, mà
     * hồ sơ xuất ra thì trống. Nay chỉ định một lần, ghi theo nhãn, là xong;
     * chọn "— không phải trường nào —" thì ô để trống có chủ ý.
     */
    const pickedKey = slotLabelKey(s.label, s.cell);
    const picked = Object.prototype.hasOwnProperty.call(overrides, pickedKey) ? overrides[pickedKey] : undefined;
    const f = picked !== undefined
      ? FIELD_BY_KEY[picked] || null
      : SLOT_FIELDS.find((field) => field.match.some((needle) => fold(s.label).includes(needle)));
    s.labelKey = pickedKey;
    s.chosen = picked !== undefined;
    const base = f ? f.key : `nhan:${fold(s.label).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || s.cell}`;
    const n = (labelOf.get(base) || 0) + 1;
    labelOf.set(base, n);
    s.field = f?.key || null;
    s.id = n === 1 ? base : `${base}#${n}`;
    s.continuation = n > 1;
    s.title = f ? (n > 1 ? `${f.label} · ô ${n}` : f.label) : (s.label.replace(/\s*:\s*$/, '') || `Ô ${s.cell}`);
  });
  return slots;
}

/* Lưới của sheet đầu: ô gộp, chữ theo ô neo, bề ngang thật. */
function gridOf(workbook) {
  const sheet = workbook?.sheets?.[0];
  if (!sheet) return null;
  const rows = sheet.rows || [];
  const merges = (sheet.merges || []).map((m) => ({
    r0: m.startRow ?? m.top, r1: m.endRow ?? m.bottom, c0: m.startCol ?? m.left, c1: m.endCol ?? m.right,
  }));
  const anchorOf = (r, c) => merges.find((m) => r >= m.r0 && r <= m.r1 && c >= m.c0 && c <= m.c1) || null;
  const covered = (r, c) => { const m = anchorOf(r, c); return !!m && (m.r0 !== r || m.c0 !== c); };
  const textAt = (r, c) => { const m = anchorOf(r, c); return String((rows[m ? m.r0 : r] || [])[m ? m.c0 : c] || '').trim(); };
  const width = Math.max(1, ...rows.map((row) => row.length), ...merges.map((m) => m.c1 + 1));
  const checkboxes = [];
  rows.forEach((row, r) => row.forEach((t, c) => { if (!covered(r, c) && /^c\s+\S/.test(String(t || ''))) checkboxes.push(`${L(c)}${r + 1}`); }));
  const logos = (sheet.images || []).filter((im) => im.inCell).map((im) => `${L(im.col)}${im.row + 1}`);
  return { sheet, rows, anchorOf, covered, textAt, width, checkboxes, logos };
}
const refOf = (r, c) => `${L(c)}${r + 1}`;
const parseRef = (ref) => {
  const m = /^([A-Z]+)(\d+)$/.exec(String(ref || ''));
  return m ? { r: Number(m[2]) - 1, c: colOf(m[1]) } : null;
};
/* Nhãn nhận giá trị: kết thúc bằng ":"; ô tích ("c  Duyệt / Approved:") không phải nhãn. */
const isValueLabel = (text) => /:\s*$/.test(text) && !/^c\s+\S/.test(text);

/*
 * Bố cục rút gọn để lưu vào dự án — mỗi lần đọc được form **có ô vàng**.
 * Form master bản sau bỏ màu (user 13/09 lưu lại RFA edit.xlsx không còn nền
 * vàng) thì Ti-MAT vẫn tìm lại được từng ô theo nhãn của nó.
 */
export function compactSlotLayout(layout, from = '') {
  return {
    from,
    at: new Date().toISOString(),
    sheetName: layout.sheetName,
    slots: layout.slots.map((s) => ({
      id: s.id, field: s.field, cell: s.cell, label: s.label, labelCell: s.labelCell,
      root: s.root || null, continuation: !!s.continuation, title: s.title,
    })),
  };
}

/** Tìm lại bố cục đã lưu trong form mới: cùng nhãn, cùng khoảng cách nhãn → ô. */
export function relocateSlotLayout(workbook, saved, overrides = {}) {
  const g = gridOf(workbook);
  if (!g || !saved?.slots?.length) return null;
  const labels = new Map();
  g.rows.forEach((row, r) => row.forEach((t, c) => {
    if (g.covered(r, c)) return;
    const key = fold(g.textAt(r, c));
    if (key && !labels.has(key)) labels.set(key, { r, c });
  }));
  const moved = (ref, from, to) => {
    const p = parseRef(ref);
    return p ? refOf(to.r + (p.r - from.r), to.c + (p.c - from.c)) : null;
  };
  const slots = [];
  const missing = [];
  saved.slots.forEach((s) => {
    const from = parseRef(s.labelCell);
    const to = labels.get(fold(s.label));
    if (!from || !to) { missing.push(s.title || s.cell); return; }
    const cell = moved(s.cell, from, to);
    const p = parseRef(cell);
    slots.push({ ...s, cell, r: p.r, c: p.c, labelCell: refOf(to.r, to.c), root: s.root ? moved(s.root, from, to) : undefined });
  });
  /* Bố cục đã lưu cũng phải nghe chỉ định mới: nhãn giữ nguyên, nghĩa thì người dùng đổi được. */
  slots.forEach((s) => {
    const key = slotLabelKey(s.label, s.cell);
    s.labelKey = key;
    if (!Object.prototype.hasOwnProperty.call(overrides, key)) return;
    const field = overrides[key];
    s.chosen = true;
    s.field = field || null;
    const info = FIELD_BY_KEY[field];
    s.id = field ? field.key || field : s.id;
    if (info) { s.id = info.key; s.title = info.label; }
  });
  return {
    sheetName: g.sheet.name, slots, checkboxes: g.checkboxes, logos: g.logos,
    source: 'da-luu', from: saved.from || '', missing,
  };
}

/*
 * Suy ô nhận giá trị từ nhãn, khi form master không có ô vàng và dự án chưa
 * lưu bố cục nào. Với mỗi nhãn kết thúc ":":
 *   1. ngay dưới là một vùng gộp rộng còn trống (A14:D14 dưới "MÃ VẬT LIỆU:") → ô dưới;
 *   2. bên phải cùng dòng còn trống → ô phải ("Loại/Code:" → B16);
 *   3. không thì ô trống ngay dưới ("Vị trí sử dụng:" → D16), kéo xuống các ô
 *      trống cùng cột (D17–D20) cho tới dòng có tiêu đề không phải nhãn.
 * Đây là **đoán**: màn hình và thông báo xuất đều nói ra.
 */
export function inferSlotLayout(workbook, overrides = {}) {
  const g = gridOf(workbook);
  if (!g) return null;
  const { rows, anchorOf, covered, textAt, width } = g;
  const taken = new Set();
  const slots = [];
  const empty = (r, c) => r >= 0 && c >= 0 && c < width && r < rows.length + 1 && !covered(r, c) && !textAt(r, c);
  /*
   * Ô cạnh nhãn **đã điền sẵn giá trị mẫu** vẫn là ô nhận giá trị: form master
   * lưu 13/09 13:05 ghi sẵn C6 "RNSVN.TTT.RFA.MAT.001", B7 "10/09/2026" — chỉ
   * nhận ô trống thì mất hai ô người đệ trình tự điền. Chỉ loại ô là một nhãn
   * khác hoặc ô tích.
   */
  const valueCell = (r, c) => {
    if (r < 0 || c < 0 || c >= width || r >= rows.length + 1 || covered(r, c)) return false;
    const text = textAt(r, c);
    return !text || (!isValueLabel(text) && !/^cs+S/.test(text));
  };
  const gridRow = (r) => Array.from({ length: width }, (_, c) => c).every((c) => covered(r, c) || !textAt(r, c) || isValueLabel(textAt(r, c)));
  for (let r = 0; r < rows.length; r += 1) {
    for (let c = 0; c < width; c += 1) {
      if (covered(r, c)) continue;
      const text = textAt(r, c);
      if (!isValueLabel(text)) continue;
      const m = anchorOf(r, c) || { r0: r, r1: r, c0: c, c1: c };
      const below = { r: m.r1 + 1, c: m.c0 };
      const belowMerge = anchorOf(below.r, below.c);
      const wideBelow = valueCell(below.r, below.c) && belowMerge && belowMerge.r0 === below.r && belowMerge.c0 === below.c && belowMerge.c1 > belowMerge.c0;
      let pick = null;
      let down = false;
      if (wideBelow) { pick = below; down = true; }
      else if (valueCell(r, m.c1 + 1) && !taken.has(refOf(r, m.c1 + 1))) pick = { r, c: m.c1 + 1 };
      else if (empty(below.r, below.c)) { pick = below; down = true; }
      if (!pick || taken.has(refOf(pick.r, pick.c))) continue;
      const labelCell = refOf(m.r0, m.c0);
      slots.push({ cell: refOf(pick.r, pick.c), r: pick.r, c: pick.c, label: text, labelCell, parent: null });
      taken.add(refOf(pick.r, pick.c));
      if (!down) continue;
      let prev = refOf(pick.r, pick.c);
      const pm = anchorOf(pick.r, pick.c);
      for (let rr = (pm ? pm.r1 : pick.r) + 1; rr < rows.length; rr += 1) {
        const ref = refOf(rr, pick.c);
        if (!empty(rr, pick.c) || !gridRow(rr) || taken.has(ref)) break;
        slots.push({ cell: ref, r: rr, c: pick.c, label: text, labelCell, parent: prev });
        taken.add(ref);
        prev = ref;
      }
    }
  }
  if (!slots.length) return null;
  slots.sort((a, b) => a.r - b.r || a.c - b.c);
  nameSlots(slots, overrides);
  return { sheetName: g.sheet.name, slots, checkboxes: g.checkboxes, logos: g.logos, source: 'suy' };
}

/** Form bảng MAT (8412): có dòng tiêu đề Requirements / Contractor proposal. */
export function isMatTableForm(workbook) {
  const sheet = workbook?.sheets?.[0];
  return !!sheet && (sheet.rows || []).slice(0, 30)
    .some((row) => MAT_HEADS.every((needles) => row.some((cell) => needles.some((n) => fold(cell).includes(n)))));
}

/**
 * Bố cục ô nhận giá trị, theo thứ tự tin cậy: ô vàng của form master → bố cục
 * đã lưu, tìm lại theo nhãn → suy từ nhãn. `source` nói đang dùng cái nào.
 */
export function slotLayoutFor(workbook, saved = null, overrides = {}) {
  if (isMatTableForm(workbook)) return null;
  const yellow = readSlotLayout(workbook, overrides);
  if (yellow) return { ...yellow, source: 'mau' };
  const again = relocateSlotLayout(workbook, saved, overrides);
  if (again && again.slots.length >= 3) return again;
  const guessed = inferSlotLayout(workbook, overrides);
  if (guessed && guessed.slots.length >= 3) return guessed;
  /*
   * Mẫu SPEC: khối nhãn không nằm ở sheet đầu (`Bia`) mà ở `MASTER_TEMPLATE`,
   * nên ba cách trên đều trượt. Nhưng khối ấy **đúng là một bố cục ô nhận giá
   * trị** — nhãn cột A, giá trị cột B — nên dựng thẳng nó thành slot, và bàn
   * mapping có dòng đích như mọi form khác, không cần đường riêng.
   */
  return specSlotLayout(workbook, overrides);
}

/*
 * Trường của khối SPEC ↔ tên trường chuẩn của Ti-MAT.
 *
 * Gán thẳng chứ không để `nameSlots` đoán theo nhãn: `readSpecTemplate` đã
 * nhận ra nghĩa của từng dòng rồi, và vài nhãn ("MÃ SỐ", "VỊ TRÍ") không khớp
 * được bộ `match` vốn viết cho form RFA ("Material code", "Apply area").
 */
const SPEC_SANG_SLOT = {
  code: 'materialCode',
  kind: 'series',
  model: 'loaiCode',
  size: 'size',
  finish: 'finish',
  supplier: 'supplier',
  position: 'applyArea',
  technical: 'technical',
  note: 'note',
};

/**
 * Bố cục ô nhận giá trị dựng từ khối của mẫu SPEC.
 *
 * Bốn ô `TEL / EMAIL / WEB / LIÊN HỆ` **cố tình không thành slot**: chúng là
 * công thức `XLOOKUP(B10, tblVendor!…)` tự tra theo nhà cung cấp. Nối dây vào
 * đó là đạp mất công thức, và hồ sơ mất luôn đường tự điền.
 */
export function specSlotLayout(workbook, overrides = {}) {
  let tpl;
  try {
    tpl = readSpecTemplate(workbook?.sheets || []);
  } catch {
    return null;
  }
  const slots = tpl.fields
    .filter((f) => SPEC_SANG_SLOT[f.key])
    .map((f) => ({
      cell: `${L(f.valueCol)}${tpl.blockStart + f.offset + 1}`,
      r: tpl.blockStart + f.offset,
      c: f.valueCol,
      label: f.label,
      labelCell: `${L(f.labelCol)}${tpl.blockStart + f.offset + 1}`,
      parent: null,
      specKey: f.key,
    }))
    .sort((a, b) => a.r - b.r || a.c - b.c);
  if (slots.length < 3) return null;

  /*
   * Đặt tên bằng **chính `nameSlots`**, không tự gán.
   *
   * Tự gán `field` đã làm app nổ "Cannot read properties of undefined (reading
   * 'split')": `nameSlots` đặt `field` là **chuỗi khoá**, còn tự gán thì ra
   * object — và thiếu luôn `id`, `title`, `labelKey`, `continuation` mà màn
   * hình dùng tiếp. Nay chỉ "mách" trước câu trả lời qua `overrides`, còn hình
   * dạng của slot do một chỗ duy nhất quyết định.
   */
  const mach = { ...overrides };
  slots.forEach((s) => {
    const k = slotLabelKey(s.label, s.cell);
    if (!Object.prototype.hasOwnProperty.call(mach, k)) mach[k] = SPEC_SANG_SLOT[s.specKey];
  });
  nameSlots(slots, mach);
  return {
    sheetName: tpl.blockSheet,
    slots,
    checkboxes: [],
    logos: [],
    source: 'spec',
    spec: { blockStart: tpl.blockStart, blockHeight: tpl.blockHeight },
  };
}

/**
 * Ô vàng nào đang chưa biết là trường gì — chỗ form lệch so với form master.
 *
 * Không chặn ai cả: nó chỉ **nói ra** để người dùng chỉ định trước khi ngồi
 * nối dây, vì nối dây cho một ô mà máy không hiểu nghĩa thì đơn mapping mang
 * sang dự án sau cũng không áp được.
 */
export function slotIssues(layout) {
  if (!layout?.slots?.length) return [];
  const out = [];
  layout.slots.forEach((slot) => {
    if (slot.field || slot.continuation || slot.chosen) return;
    out.push({
      id: `slot-unknown-${slot.cell}`,
      level: 'warn',
      cell: slot.cell,
      labelKey: slot.labelKey || slotLabelKey(slot.label, slot.cell),
      text: `Ô ${slot.cell} mang nhãn “${String(slot.label || '').replace(/\s*:\s*$/, '') || '(không nhãn)'}” — Ti-MAT chưa biết đây là trường nào của hồ sơ.`,
    });
  });
  return out;
}

/*
 * Form nào là form nào.
 *
 * Form bảng MAT (8412) có dòng tiêu đề Requirements / Contractor proposal:
 * giữ đường xuất cũ, không đổi một byte. Không có bảng ấy mà có ≥ 3 ô vàng thì
 * là form ô vàng.
 */
const MAT_HEADS = [
  ['requirements in contract', 'yeu cau theo hop dong', 'requirement'],
  ['contractor proposal', 'de trinh cua nha thau', 'proposal'],
];
export function formKindOf(workbook, saved = null) {
  if (!workbook?.sheets?.[0]) return null;
  if (isMatTableForm(workbook)) return 'mat';
  const layout = slotLayoutFor(workbook, saved);
  return layout && layout.slots.length >= 3 ? 'slot' : 'mat';
}

/** Công thức đang dùng cho một ô: đơn của dự án, không có thì mặc định của Ti-MAT. */
export function recipeFor(slot, saved = {}) {
  if (saved && Object.prototype.hasOwnProperty.call(saved, slot.id)) return saved[slot.id];
  if (slot.continuation) return '';
  return FIELD_BY_KEY[slot.field]?.recipe ?? '';
}

/* ---------------------------------------------------------------- trường nguồn */

const PAIR_KINDS = ['description', 'finished', 'size', 'thickness', 'colour', 'slip', 'composition', 'productCode', 'brandFromCode'];
const SUP_KINDS = ['brand', 'contact', 'tel', 'email'];

/** Danh sách trường nguồn cho bàn mapping — đủ mọi cột của Tracking và mọi trường của spec. */
export function sourceTokens(columns = []) {
  return [
    { key: 'code', label: 'Mã của sheet', group: 'tracking' },
    { key: 'loc', label: 'Vị trí · song ngữ', group: 'tracking' },
    { key: 'loc.en', label: 'Vị trí · EN', group: 'tracking' },
    { key: 'loc.vi', label: 'Vị trí · VI', group: 'tracking' },
    ...PAIR_KINDS.map((k) => ({ key: `c.${k}`, label: KIND_LABEL[k], group: 'contract' })),
    ...SUP_KINDS.map((k) => ({ key: `c.${k}`, label: SUP_LABEL[k], group: 'contract' })),
    ...PAIR_KINDS.map((k) => ({ key: `p.${k}`, label: KIND_LABEL[k], group: 'proposal' })),
    { key: 'p.sizeFull', label: 'Kích thước + độ dày', group: 'proposal' },
    ...SUP_KINDS.map((k) => ({ key: `p.${k}`, label: SUP_LABEL[k], group: 'proposal' })),
    { key: 'boq', label: 'Theo HĐ & BOQ', group: 'review' },
    { key: 'origin', label: 'Origin / Xuất xứ', group: 'review' },
    { key: 'leadtime', label: 'Leadtime', group: 'review' },
    ...columns.map((c) => {
      const letter = c.letter || L(c.index);
      return { key: `col.${letter}`, label: `${letter} · ${String(c.label || '').replace(/\s+/g, ' ').trim() || '(không tiêu đề)'}`, group: 'raw', col: letter };
    }),
    ...['description', 'finished', 'size', 'thickness', 'colour', 'composition', 'code'].map((k) => ({ key: `s.${k}`, label: KIND_LABEL[k], group: 'spec' })),
    { key: 's.loc', label: 'Vị trí · song ngữ', group: 'spec' },
    { key: 's.comments', label: 'Comments / Chú thích', group: 'spec' },
    ...SUP_KINDS.map((k) => ({ key: `s.${k}`, label: SUP_LABEL[k], group: 'spec' })),
  ];
}
const SUP_LABEL = { brand: 'Firm / Thương hiệu', contact: 'Contact / Liên hệ', tel: 'Tel / SĐT', email: 'Email' };

/*
 * Đường dẫn của một trường nguồn: nó đến từ cột nào của Tracking, qua bước tách
 * nào. Hiện trên dây nối, trên ô vàng và trong inspector — người dùng phải thấy
 * được "B16 lấy từ cột I, dòng Colour" mà không phải đoán.
 */
const SPEC_PART = {
  description: 'Details › Description', finished: 'Details › Finished', size: 'Details › Size', thickness: 'Details › Thickness',
  colour: 'Details › Colour', composition: 'Details › Composition', code: 'Details › Code', loc: 'Location', comments: 'Comments',
  brand: 'Supplier › Firm', contact: 'Supplier › Contact', tel: 'Supplier › Tel', email: 'Supplier › Email',
};
export function tokenSource(key, mapping = {}, columns = []) {
  const loc = parseToken(key);
  if (loc.filtered) {
    const goc = tokenSource(loc.base, mapping, columns);
    return { ...goc, text: `${goc.text} › ${filterLabel(loc)}` };
  }
  const colAt = (index) => {
    if (index === undefined || index === null || index === '') return null;
    const column = columns.find((c) => c.index === Number(index));
    return { letter: L(Number(index)), label: String(column?.label || '').replace(/\s+/g, ' ').trim() };
  };
  const at = (zone, field) => colAt(mapping?.[zone]?.[field]);
  const say = (col, part, zone = '') => ({
    letter: col?.letter || '',
    text: col
      ? `${zone ? `${zone} · ` : ''}cột ${col.letter}${col.label ? ` (${col.label})` : ' (không tiêu đề)'}${part ? ` › ${part}` : ''}`
      : `${zone ? `${zone} · ` : ''}${part || key} — chưa gán cột`,
  });
  if (key === 'code') return say(at('common', 'code'), 'mỗi mã một sheet', 'Chung');
  if (key === 'loc' || key.startsWith('loc.')) return say(at('common', 'location'), key === 'loc' ? 'EN / VI' : key.slice(4).toUpperCase(), 'Chung');
  if (key.startsWith('col.')) return say(colAt(colOf(key.slice(4))), 'nguyên ô');
  if (['boq', 'origin', 'leadtime'].includes(key)) return say(at('review', key), '', 'Khác');
  if (key.startsWith('s.')) return { letter: '', text: `Spec gốc › ${SPEC_PART[key.slice(2)] || key.slice(2)} (đối chiếu)` };
  const [side, kind] = key.split('.');
  const zone = side === 'p' ? 'proposal' : 'contract';
  const zoneName = side === 'p' ? 'Đệ trình' : 'Đề bài';
  if (SUP_KINDS.includes(kind)) return say(at(zone, 'manufacturer'), SUP_LABEL[kind], zoneName);
  const details = at(zone, 'detailsValues') || at(zone, 'details');
  if (kind === 'sizeFull') return say(details, 'Size + Thickness', zoneName);
  return say(details, KIND_LABEL[kind] || kind, zoneName);
}

/*
 * Lấy **một phần** của một trường (user 23/11).
 *
 * Một ô Tracking thường gói cả khối: "Porcelain tile/ Gạch bán sứ Matt/ Mờ ·
 * 1200x2400x6mm_R9 · Dark Grey/ Xám đậm · Hãng A | Dòng B · 100200".
 * Ô Loại/Code của form chỉ cần "Dòng B 100200". Bộ lọc viết ngay trong
 * dấu ngoặc của trường, theo **cấu trúc** của ô chứ không theo chữ:
 *
 *   {col.K#2}       dòng 2          {col.K#-1}     dòng cuối
 *   {col.K#2-3}     dòng 2 tới 3    {col.K|sau}    phần sau dấu | (dòng có dấu ấy)
 *   {col.K|truoc}   phần trước |    {col.K|sau:/}  sau một dấu khác
 *   {col.K|nhan:Code}  giá trị sau nhãn "Code:"
 *   {col.K|sau?}    "có thì lấy": mã không có phần ấy thì bỏ qua, ô không bị trống
 *   {col.D|vitri}   mỗi vị trí một dòng, cặp EN / VI (như {loc})
 *   {col.K|kichthuoc}  dòng **kích thước**, nhận theo nội dung chứ không theo số
 *                   dòng (user 23/11) — cùng họ: |chungloai |hoanthien |mau
 *                   |hang (dòng "Hãng | dòng") |ma; ghép được: {col.K|hang|sau}
 *
 * Đo trên RFA (141 mã có chữ ở cột K): 88 ô 5 dòng, 30 ô 4 dòng, còn lại 1–18
 * dòng; dấu | chỉ có ở 22 mã, nằm ở dòng 4, 5 hoặc 6. Nên không có quy tắc
 * "dòng 4" nào dùng được cho cả dự án — bộ lọc phải bám cấu trúc, và phần nào
 * không phải mã nào cũng có thì phải đánh dấu `?`.
 */
const DAU_GACH = /\s*[|ǀ]\s*/;
const thoatRe = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Tách một trường thành gốc + bộ lọc. Trường không có bộ lọc thì `filtered = false`. */
export function parseToken(raw) {
  const text = String(raw || '');
  const optional = text.endsWith('?');
  const body = optional ? text.slice(0, -1) : text;
  const m = /^([^#|]+)(?:#(-?\d+)(?:-(-?\d+))?)?((?:\|[^|]+)*)$/.exec(body);
  if (!m) return { raw: text, base: text, line: null, ops: [], optional: false, filtered: false };
  const ops = (m[4] || '').split('|').filter(Boolean).map((op) => {
    const at = op.indexOf(':');
    return at < 0 ? { name: op.trim(), arg: '' } : { name: op.slice(0, at).trim(), arg: op.slice(at + 1) };
  });
  const line = m[2] !== undefined ? { from: Number(m[2]), to: m[3] !== undefined ? Number(m[3]) : null } : null;
  return { raw: text, base: m[1], line, ops, optional, filtered: !!(line || ops.length || optional) };
}

/** Gói lại thành chữ của công thức — để nút bấm sinh ra đúng thứ người dùng gõ được. */
export function tokenText(base, { line = null, ops = [], optional = false } = {}) {
  const dong = line ? `#${line.from}${line.to !== null && line.to !== undefined ? `-${line.to}` : ''}` : '';
  return `${base}${dong}${ops.map((o) => `|${o.name}${o.arg ? `:${o.arg}` : ''}`).join('')}${optional ? '?' : ''}`;
}

/** Bộ lọc nói bằng lời, để hiện cạnh trường. */
export function filterLabel(token) {
  const t = typeof token === 'string' ? parseToken(token) : token;
  const out = [];
  if (t.line) {
    const ten = (n) => (n < 0 ? (n === -1 ? 'dòng cuối' : `dòng thứ ${-n} từ dưới`) : `dòng ${n}`);
    out.push(t.line.to !== null && t.line.to !== undefined ? `${ten(t.line.from)}–${t.line.to}` : ten(t.line.from));
  }
  t.ops.forEach((o) => {
    if (o.name === 'sau') out.push(`sau dấu ${o.arg || '|'}`);
    else if (o.name === 'truoc') out.push(`trước dấu ${o.arg || '|'}`);
    else if (o.name === 'nhan') out.push(`nhãn “${o.arg}”`);
    else if (o.name === 'vitri') out.push('từng vị trí một dòng');
    else if (DETAIL_KINDS[o.name]) out.push(`dòng ${DETAIL_KINDS[o.name]}`);
    else out.push(`?${o.name}`);
  });
  if (t.optional) out.push('có thì lấy');
  return out.join(' · ');
}

const dongCo = (value) => String(value ?? '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);

/**
 * Áp bộ lọc lên giá trị của trường gốc.
 * @returns {{ value: string, why: string }} `why` khác rỗng khi bộ lọc không tìm thấy phần cần lấy
 */
export function applyFilter(value, token) {
  const t = typeof token === 'string' ? parseToken(token) : token;
  let lines = dongCo(value);
  if (!lines.length) return { value: '', why: 'trường gốc trống' };
  if (t.line) {
    const chiSo = (n) => (n < 0 ? lines.length + n : n - 1);
    const a = chiSo(t.line.from);
    const b = t.line.to !== null && t.line.to !== undefined ? chiSo(t.line.to) : a;
    if (a < 0 || a >= lines.length) return { value: '', why: `ô chỉ có ${lines.length} dòng` };
    lines = lines.slice(Math.max(0, Math.min(a, b)), Math.max(a, b) + 1);
  }
  let v = lines.join('\n');
  for (const op of t.ops) {
    if (op.name === 'sau' || op.name === 'truoc') {
      const dau = op.arg ? new RegExp(`\\s*${thoatRe(op.arg)}\\s*`) : DAU_GACH;
      /* Chưa chọn dòng thì tìm dòng đầu tiên có dấu — chỗ dấu ấy nằm ở dòng mấy là khác nhau giữa các mã. */
      const dong = t.line ? v : (dongCo(v).find((l) => dau.test(l)) || '');
      const tach = dong.split(dau);
      if (tach.length < 2) return { value: '', why: `không có dấu ${op.arg || '|'}` };
      v = (op.name === 'sau' ? tach.slice(1).join(' | ') : tach[0]).trim();
    } else if (op.name === 'vitri') {
      v = locationLines(v);
    } else if (DETAIL_KINDS[op.name]) {
      v = detailPart(v, op.name);
      if (!v) return { value: '', why: `không nhận ra dòng ${DETAIL_KINDS[op.name]}` };
    } else if (op.name === 'nhan') {
      const can = fold(op.arg).replace(/[:：]\s*$/, '');
      const dong = dongCo(v).find((l) => {
        const at = l.search(/[:：]/);
        return at > 0 && fold(l.slice(0, at)) === can;
      });
      if (!dong) return { value: '', why: `không có nhãn “${op.arg}”` };
      v = dong.slice(dong.search(/[:：]/) + 1).trim();
    } else {
      return { value: '', why: `không hiểu bộ lọc “${op.name}”` };
    }
  }
  return v ? { value: v, why: '' } : { value: '', why: 'phần lấy ra trống' };
}

/** Công thức → dãy phần: chữ nối và trường. */
export function recipeParts(recipe) {
  const out = [];
  const text = String(recipe || '');
  let last = 0;
  for (const m of text.matchAll(/\{([^}]+)\}/g)) {
    if (m.index > last) out.push({ type: 'text', value: text.slice(last, m.index) });
    out.push({ type: 'token', key: m[1] });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ type: 'text', value: text.slice(last) });
  return out;
}

/** Gỡ một trường khỏi công thức, kèm dấu nối thừa ở mép. */
export function removeToken(recipe, key) {
  return String(recipe || '').replace(`{${key}}`, '').replace(/^[\s_/,;|+-]+|[\s_/,;|+-]+$/g, '').replace(/([_/,;|])\s*\1+/g, '$1');
}

/** Nối thêm một trường; đã có thì thôi. */
export function addToken(recipe, key, replace = false) {
  if (replace || !recipe || recipe === USER) return `{${key}}`;
  if (tokensIn(recipe).includes(key)) return recipe;
  return `${recipe} {${key}}`;
}

/**
 * Giá trị một trường nguồn cho một bản ghi (một mã).
 * @returns {{ value: string, how: 'khop'|'canhbao'|'thieu'|'nguoidung', from: string }}
 */
export function tokenValue(record, key, specRows = []) {
  const loc = parseToken(key);
  if (loc.filtered) {
    const goc = tokenValue(record, loc.base, specRows);
    const { value, why } = applyFilter(goc.value, loc);
    return {
      value,
      how: value ? goc.how : 'thieu',
      from: `${goc.from} › ${filterLabel(loc)}${why ? ` — ${why}` : ''}`,
    };
  }
  const out = (value, how, from) => {
    const v = String(value ?? '').trim();
    return { value: v, how: v ? how : 'thieu', from };
  };
  const row = record.sourceRow + 1;
  if (key === 'code') {
    /* Ô gom nhiều mã, không tách: ghi đủ các mã vào một ô, cách nhau "/" như song ngữ. */
    if (record.codeGroup?.length > 1 && !record.split) {
      return out(record.codeGroup.join(' / '), 'khop', `${record.codeGroup.length} mã cùng ô Tracking dòng ${row} — ghi đủ`);
    }
    const group = record.codeGroup?.length > 1 ? ` · 1 trong ${record.codeGroup.length} mã cùng ô` : '';
    /* Ô mã ghi tên ("Air Grilles") hay kèm ghi chú: vẫn xuất, nhưng tô cảnh báo — Ti-MAT không tự sửa mã. */
    if (!looksLikeCode(record.code)) return out(record.code, 'canhbao', `ô mã dòng ${row} không phải một mã vật liệu chuẩn`);
    return out(record.code, 'khop', `dòng ${row}${group}`);
  }
  /* Mỗi vị trí một dòng, cặp EN / VI (user 23/11) — xem `locationLines`. */
  if (key === 'loc') return out(locationLines(record.location) || bilingualJoin(record.locationParts?.en, record.locationParts?.vi), 'khop', `Vị trí dòng ${row} · từng vị trí một dòng`);
  if (key === 'loc.en') return out(locationLines(record.location, 'en') || record.locationParts?.en, 'khop', `Vị trí dòng ${row}`);
  if (key === 'loc.vi') return out(locationLines(record.location, 'vi') || record.locationParts?.vi, 'khop', `Vị trí dòng ${row}`);
  if (key === 'boq') { const v = out(record.review?.boq, 'khop', `cột Theo HĐ & BOQ dòng ${row}`); return v.value ? v : { ...v, how: 'nguoidung' }; }
  if (key === 'origin') return out(record.review?.origin, 'khop', `cột Origin dòng ${row}`);
  if (key === 'leadtime') return out(record.review?.leadtime, 'khop', `cột Leadtime dòng ${row}`);
  if (key.startsWith('col.')) {
    const letters = key.slice(4);
    return out((record.cells || [])[colOf(letters)], 'khop', `${letters}${row} · nguyên ô`);
  }
  if (key.startsWith('s.')) {
    if (!specRows.length) return out('', 'thieu', 'spec gốc không có mã này');
    const v = specValue(specRows[0], key.slice(2));
    if (specRows.length > 1) return { value: String(v || ''), how: 'canhbao', from: `spec có ${specRows.length} hàng cho mã này — Ti-MAT không tự chọn` };
    return out(v, 'khop', `spec trang ${specRows[0].page} hàng ${specRows[0].no}`);
  }
  if (key === 'p.sizeFull') {
    const size = tokenValue(record, 'p.size', specRows);
    const thick = tokenValue(record, 'p.thickness', specRows);
    if (!size.value) return size;
    const hasThick = /dày|thick/i.test(size.value);
    const value = thick.value && !hasThick ? `${size.value}, dày ${thick.value}` : size.value;
    return { value, how: size.how === 'canhbao' || thick.how === 'canhbao' ? 'canhbao' : 'khop', from: thick.value ? `${size.from} + độ dày` : size.from };
  }
  const [side, kind] = key.split('.');
  const zone = side === 'p' ? record.proposal : record.contract;
  const sideLabel = side === 'p' ? 'đệ trình' : 'đề bài';
  if (SUP_KINDS.includes(kind)) {
    const sup = zone?.supplierFields || {};
    return out(sup[kind], 'khop', `Supplier ${sideLabel} dòng ${row}${kind === 'brand' && sup.equivalent ? ' · HĐ cho phép tương đương' : ''}`);
  }
  const hit = zone?.fields?.[kind];
  if (!hit) return out('', 'thieu', `Details ${sideLabel} dòng ${row} · không thấy`);
  /* Tách theo mẫu là do dự → cảnh báo (quyết định 12/09). */
  return out(hit.value, hit.how === 'khop' ? 'khop' : 'canhbao', `Details ${sideLabel} dòng ${row}${hit.line ? `, dòng ${hit.line} trong ô` : ''} · ${hit.how === 'khop' ? 'số nhãn khớp số dòng' : 'tách theo mẫu — Ti-MAT còn do dự'}`);
}

/** Các mã của một bản ghi: đủ cả nhóm khi ô gom nhiều mã không tách. */
export const recordCodes = (record) => (record?.codeGroup?.length > 1 && !record.split
  ? record.codeGroup : [record?.code].filter(Boolean));

/** Hàng spec gốc của một bản ghi — theo mọi mã của nó, không trùng hàng. */
export function specRowsFor(record, specByCode = {}) {
  const rows = [];
  recordCodes(record).forEach((code) => (specByCode[code] || []).forEach((row) => { if (!rows.includes(row)) rows.push(row); }));
  return rows;
}

/** Tên ngắn của một bản ghi để hiện và đặt tên sheet: "CR-PT-01 +6" cho ô 7 mã. */
export function recordLabel(record) {
  const codes = recordCodes(record);
  if (codes.length > 1) return `${codes[0]} +${codes.length - 1}`;
  return String(record?.code || record?.item || record?.key || '').split(/\r?\n/)[0].trim();
}

/* Trường nguồn nào so được với trường nào của spec. */
const TOKEN_SPEC = {
  'p.description': 'description', 'c.description': 'description', 'p.finished': 'finished', 'c.finished': 'finished',
  'p.size': 'size', 'p.sizeFull': 'size', 'c.size': 'size', 'p.colour': 'colour', 'c.colour': 'colour',
  'p.productCode': 'productCode', 'c.productCode': 'productCode', 'p.brand': 'brand', 'c.brand': 'brand', loc: 'loc',
};

export const tokensIn = (recipe) => [...String(recipe || '').matchAll(/\{([^}]+)\}/g)].map((m) => m[1]);

/*
 * Ghép công thức khi có phần bị bỏ (rỗng mà "có thì lấy", hoặc trùng): bỏ luôn
 * chữ nối dẫn tới phần ấy, để không ra "  " hay " / " lơ lửng. Chữ đứng trước
 * phần đầu tiên là tiền tố người dùng muốn giữ ("Mã: …"), nên không bỏ.
 */
function composeRecipe(recipe, parts) {
  const hang = [...parts];
  let out = '';
  let noi = '';          // chữ nối đang chờ, từ phần vừa ghi tới đây
  let daGhi = false;
  let boChuSau = false;  // phần đầu bị bỏ: chữ nối ngay sau nó cũng bỏ
  let dongNgoac = 0;     // ngoặc mở đã bỏ theo phần bị bỏ: bỏ luôn ngoặc đóng
  recipeParts(recipe).forEach((seg) => {
    if (seg.type === 'text') {
      let t = seg.value;
      while (dongNgoac > 0 && /^\s*[)\]]/.test(t)) { t = t.replace(/^\s*[)\]]/, ''); dongNgoac -= 1; }
      if (boChuSau) { boChuSau = false; return; }
      noi += t;
      return;
    }
    const p = hang.shift();
    if (p?.value && !p.duplicate) {
      out += noi + p.value;
      noi = '';
      daGhi = true;
      return;
    }
    if (daGhi) {
      dongNgoac += (noi.match(/[([]/g) || []).length - (noi.match(/[)\]]/g) || []).length;
      noi = '';
    } else {
      boChuSau = true;
    }
  });
  if (!daGhi) return '';
  return (out + noi).replace(/[ \t]{2,}/g, ' ').trim();
}

/**
 * Giá trị một ô vàng cho một mã, cùng trạng thái và lý do cảnh báo.
 * @returns {{ text: string, status: 'khop'|'canhbao'|'nguoidung'|'thieu'|'trong', reasons: string[], parts: Array, checks: Array }}
 */
export function evaluateSlot(slot, recipe, record, specRows = []) {
  const field = FIELD_BY_KEY[slot.field];
  if (recipe === USER) return { text: '', status: 'nguoidung', reasons: [], parts: [], checks: [] };
  if (!String(recipe || '').trim()) return { text: '', status: 'trong', reasons: [], parts: [], checks: [] };
  const keys = tokensIn(recipe);
  /* Công thức chỉ có chữ ("Complied"): ghi đúng chữ ấy vào mọi sheet (user 23/11 — trước đây ra trống). */
  if (!keys.length) return { text: String(recipe).trim(), status: 'khop', reasons: [], parts: [], checks: [] };
  const parts = keys.map((key) => {
    const loc = parseToken(key);
    return { key, ...tokenValue(record, key, specRows), optional: loc.optional, base: loc.base, filtered: loc.filtered };
  });
  /*
   * Hai phần lọc từ **cùng một ô** mà phần sau nằm trọn trong phần trước (hay
   * ngược lại) thì chỉ giữ một: `{col.K|sau?} {col.K#-1}` mà dòng cuối chính là
   * dòng "JOTUN | Jotasealer 1coat" thì không được ra chữ lặp. Chỉ áp cho trường
   * có bộ lọc — công thức cũ ra y như trước.
   */
  parts.forEach((p, i) => {
    if (!p.value || !p.filtered) return;
    p.duplicate = parts.slice(0, i).some((q) => q.value && !q.duplicate && q.filtered && q.base === p.base
      && (q.value.includes(p.value) || p.value.includes(q.value)));
  });
  const missing = parts.filter((p) => !p.value && !p.optional);
  const text = missing.length ? '' : composeRecipe(recipe, parts);
  const reasons = [];
  parts.filter((p) => p.how === 'canhbao').forEach((p) => reasons.push(p.from));

  /* Đối chiếu với spec gốc (quyết định 12/09): lệch thì cảnh báo, không sửa. */
  const checks = [];
  if (specRows.length) {
    keys.filter((k) => TOKEN_SPEC[k]).forEach((k) => {
      const mine = parts.find((p) => p.key === k)?.value || '';
      if (specRows.length > 1) {
        checks.push({ key: k, ok: false, spec: '', mine, why: `spec có ${specRows.length} hàng cho ${recordLabel(record)}${record.codeGroup?.length > 1 && !record.split ? ' (các mã trong ô ở các hàng spec khác nhau)' : ''} — Ti-MAT không tự chọn` });
        return;
      }
      const spec = specValue(specRows[0], TOKEN_SPEC[k]);
      if (!spec) return;
      const ok = mine ? sameText(mine, spec) : false;
      checks.push({ key: k, ok, spec, mine, why: ok ? '' : `spec ghi “${spec}”${mine ? `, Tracking ghi “${mine}”` : ', Tracking trống'}` });
    });
  }
  checks.filter((c) => !c.ok).forEach((c) => reasons.push(`Spec: ${c.why}`));

  let status = 'khop';
  if (missing.length) status = (field?.userWhenEmpty || missing.some((p) => p.how === 'nguoidung')) ? 'nguoidung' : 'thieu';
  else if (reasons.length) status = 'canhbao';
  return { text, status, reasons: [...new Set(reasons)], parts, checks };
}

/**
 * Workbook này có phải mẫu SPEC không — nhận ra bằng chính nhãn của khối.
 *
 * Không bắt phải đặt tên file là `SPEC_TEMPLATE.xlsx`: tên file là thứ ai cũng
 * đổi được, còn khối nhãn `CHỦNG LOẠI / SỐ HIỆU / KÍCH THƯỚC / NHÀ CUNG CẤP`
 * thì có mới đổ được dữ liệu vào.
 */
function specVerdict(book) {
  try {
    const t = readSpecTemplate(book?.sheets || []);
    const can = ['kind', 'model', 'supplier'];
    if (!can.every((k) => t.fields.some((f) => f.key === k))) return null;
    return { blockSheet: t.blockSheet, fields: t.fields.length, blockHeight: t.blockHeight };
  } catch {
    return null;
  }
}

/**
 * Một workbook có dùng được làm form mẫu không (1.2.1). Không thì nói rõ nó
 * trông như gì — user 19/09 nạp nhầm file Tracking 91 MB vào ô Form.
 */
export function formFileVerdict(book, fileName = '', saved = null) {
  if (isMatTableForm(book)) return { ok: true, kind: 'mat' };
  const slots = slotLayoutFor(book, saved);
  /* Mẫu SPEC cũng ra bố cục slot — nhưng phải gọi đúng tên nó, vì chặng dùng
     tiếp theo và câu báo cho người dùng khác nhau. */
  if (slots && slots.slots.length >= 3) return { ok: true, kind: slots.source === 'spec' ? 'spec' : 'slot', slots: slots.slots.length };
  /*
   * Mẫu SPEC cũng là **một kiểu form**, không phải nguồn thứ tư.
   *
   * Nó không có bảng REQUIREMENTS / CONTRACTOR PROPOSAL, cũng không có ô tô
   * vàng — nên hai phép thử trên đều trượt, và trước đây Ti-MAT từ chối thẳng.
   * Từ chối là sai: người dùng còn mỗi ô Form để nạp, ô ấy trống thì dự án mãi
   * 1/2, chặng Trích lọc khoá, và luật "không đủ trường thì không mapping"
   * không bao giờ chạy. Một nút nguồn, Ti-MAT tự nhận ra mình đang cầm kiểu gì.
   */
  const spec = specVerdict(book);
  if (spec) return { ok: true, kind: 'spec', spec };
  const sheets = (book?.sheets || []).map((sheet) => `${sheet.name} (${sheet.rows.length} dòng)`);
  const big = (book?.sheets || []).find((sheet) => sheet.rows.length > 60
    && sheet.rows.slice(0, 20).some((row) => row.filter(Boolean).length >= 5 && row.some((cell) => /(^|[^a-z])(code|mã)([^a-z]|$)/i.test(String(cell)))));
  return {
    ok: false,
    tracking: !!big,
    message: `Không nhận ${fileName} làm Form: không có bảng REQUIREMENTS / CONTRACTOR PROPOSAL, cũng không có ô nhận giá trị (ô vàng / nhãn kết thúc “:”).`
      + (big ? ` File có sheet “${big.name}” ${big.rows.length} dòng — trông như Tracking / PMTK: nạp ở ô Tracking hoặc nút Syncs.` : ` Các sheet: ${sheets.slice(0, 6).join(', ')}.`)
      + ' Form đang dùng giữ nguyên.',
  };
}
