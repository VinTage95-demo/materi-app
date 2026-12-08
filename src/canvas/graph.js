import { columnIndex } from '../xlsx.js';
import { normalize, zoneFields } from '../tracking.js';
import { formRows, graphOwns, headline, namedValue, readsOf, sizeLine, statedOrigin } from '../matForm.js';
import { supplierChange } from '../matEvaluation.js';
import { applyFilter } from '../slotForm.js';

/*
 * The mapping graph.
 *
 * A mapping is a sentence: *this range, in this sheet, of this file, through
 * these rules, lands in this field*. The canvas draws that sentence, and this
 * module is where it means something — where a range resolves to real cells, a
 * rule is applied, a check passes or fails, and a field is answered or left
 * empty.
 *
 * Nothing here touches React or the canvas library. The graph is plain data so
 * it can be saved, reloaded against a different workbook of the same shape, and
 * reasoned about without a browser.
 */

export const NODE_KINDS = {
  source: { label: 'File Excel', hint: 'Một workbook đã nạp', accepts: [], emits: ['sheet'] },
  sheet: { label: 'Sheet', hint: 'Một sheet trong workbook', accepts: ['source'], emits: ['range'] },
  range: { label: 'Vùng dữ liệu', hint: 'Ô hoặc dải ô, ví dụ C8:C77', accepts: ['sheet'], emits: ['transform', 'validation', 'output'] },
  transform: { label: 'Biến đổi', hint: 'Quy tắc xử lý giá trị', accepts: ['range', 'transform'], emits: ['transform', 'validation', 'output'] },
  validation: { label: 'Kiểm tra', hint: 'Điều kiện phải đúng', accepts: ['range', 'transform'], emits: ['output'] },
  output: { label: 'Đích', hint: 'Trường của hồ sơ đầu ra', accepts: ['range', 'transform', 'validation'], emits: [] },
};

/* Trạng thái của một liên kết hoặc một node, theo thứ tự nghiêm trọng tăng dần. */
export const STATUS = {
  ok: { label: 'Hợp lệ', colour: '#30d158', rank: 0 },
  info: { label: 'Chưa chạy', colour: '#8a94a6', rank: 1 },
  warn: { label: 'Cảnh báo', colour: '#ffd60a', rank: 2 },
  missing: { label: 'Thiếu dữ liệu', colour: '#ff9f0a', rank: 3 },
  error: { label: 'Lỗi', colour: '#ff453a', rank: 4 },
};

const worst = (a, b) => (STATUS[b].rank > STATUS[a].rank ? b : a);

/* ---------------------------------------------------------------- toạ độ A1 */

const LETTERS = /^[A-Z]+/;

/** `C10` -> `{ col: 2, row: 9 }`, cả hai đều đếm từ 0. */
export function parseCell(ref) {
  const text = String(ref || '').trim().toUpperCase().replace(/\$/g, '');
  if (!LETTERS.test(text)) return null;
  const row = Number(text.replace(LETTERS, ''));
  if (!Number.isFinite(row) || row < 1) return null;
  return { col: columnIndex(text), row: row - 1 };
}

/** `C10:D20`, `C10`, hoặc `C:C`. Trả về khung đã chuẩn hoá, hoặc null. */
export function parseRef(ref) {
  const text = String(ref || '').trim().toUpperCase().replace(/\$/g, '');
  if (!text) return null;

  // Cả một cột: C:C
  const whole = /^([A-Z]+):([A-Z]+)$/.exec(text);
  if (whole) {
    const a = columnIndex(whole[1] + '1');
    const b = columnIndex(whole[2] + '1');
    return { c1: Math.min(a, b), c2: Math.max(a, b), r1: 0, r2: Infinity, wholeColumn: true };
  }

  const [from, to] = text.split(':');
  const a = parseCell(from);
  if (!a) return null;
  const b = to ? parseCell(to) : a;
  if (!b) return null;
  return {
    c1: Math.min(a.col, b.col),
    c2: Math.max(a.col, b.col),
    r1: Math.min(a.row, b.row),
    r2: Math.max(a.row, b.row),
    wholeColumn: false,
  };
}

export function columnLetter(index) {
  let n = index;
  let out = '';
  while (n >= 0) {
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26) - 1;
  }
  return out;
}

export function toRef(box) {
  const a = `${columnLetter(box.c1)}${box.r1 + 1}`;
  if (box.wholeColumn) return `${columnLetter(box.c1)}:${columnLetter(box.c2)}`;
  const b = `${columnLetter(box.c2)}${box.r2 + 1}`;
  return a === b ? a : `${a}:${b}`;
}

/** Giá trị thật trong vùng, đọc từ lưới của sheet. */
export function readRange(rows, ref, limit = 400) {
  const box = parseRef(ref);
  if (!box || !rows) return [];
  const lastRow = box.wholeColumn ? rows.length - 1 : Math.min(box.r2, rows.length - 1);
  const out = [];
  for (let r = box.r1; r <= lastRow && out.length < limit; r += 1) {
    for (let c = box.c1; c <= box.c2; c += 1) {
      out.push((rows[r] || [])[c] || '');
    }
  }
  return out;
}

/* ------------------------------------------------------------- biến đổi */

const TECHNICAL_LABELS = [
  'thong so ky thuat',
  'du lieu ky thuat',
  'yeu cau ky thuat',
  'technical data',
  'technical specification',
  'technical specifications',
  'specification',
  'specifications',
  'dac tinh',
  'dac tinh ky thuat',
  'performance',
  'composition',
  'thanh phan',
  'thanh phan cau tao',
  'material composition',
  'vat lieu',
  'chat lieu',
  'substrate',
  'fabric composition',
  'fr treatment',
  'sr treatment',
  'treatment',
];

function labelValue(line) {
  const at = String(line || '').indexOf(':');
  if (at < 0) return null;
  return {
    label: String(line).slice(0, at).replace(/^[-–—•\s]+/, '').trim(),
    value: String(line).slice(at + 1).trim(),
  };
}

function technicalMaterialText(value) {
  const lines = String(value ?? '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (!lines.length) return '';
  /*
   * Nhãn **mở khối** trước (1.3.28): motip chuẩn viết "Thông số kỹ thuật:" rồi
   * để giá trị ở các dòng sau. Luật cũ lấy `pair.value` của chính dòng ấy —
   * rỗng — nên nó đẩy nguyên **dòng nhãn** vào ô form: đo trên R.ST6 của 8443,
   * ô Thông số kĩ thuật bên đệ trình ra đúng ba chữ "Thông số kỹ thuật:".
   */
  const block = namedValue(value, ['thong so ky thuat']);
  if (block) return block;
  const picked = [];
  lines.forEach((line) => {
    const pair = labelValue(line);
    const label = normalize(pair?.label || line);
    if (TECHNICAL_LABELS.some((key) => label === normalize(key) || label.includes(normalize(key)))) {
      picked.push(pair?.value || line);
    }
  });
  return picked.filter(Boolean).join('\n') || String(value ?? '').trim();
}

/*
 * Các quy tắc biến đổi. Đây chính là logic MAT đã dùng, tách ra thành từng
 * bước nhìn thấy được trên canvas thay vì nằm chìm trong hàm.
 */
export const TRANSFORMS = {
  trim: {
    label: 'Cắt khoảng trắng',
    hint: 'Bỏ khoảng trắng đầu cuối',
    run: (v) => String(v ?? '').trim(),
  },
  firstLine: {
    label: 'Lấy dòng đầu',
    hint: 'Chỉ giữ dòng đầu tiên',
    run: (v) => String(v ?? '').split('\n')[0].trim(),
  },
  /*
   * 1.2.4: "LAMINATE LK 1189T" → "LK 1189T". Ghi chú trên dây chỉ để người đọc,
   * không điều khiển gì — muốn bỏ chữ thì phải là một quy tắc (user 19/09).
   */
  firstLineDrop: {
    label: 'Dòng đầu, bỏ chữ',
    hint: 'Lấy dòng đầu rồi bỏ các chữ đã liệt kê (không phân biệt hoa thường, dấu)',
    arg: { key: 'words', label: 'Chữ cần bỏ (cách nhau bởi dấu phẩy)', placeholder: 'laminate, glass' },
    run: (v, arg) => {
      const drop = new Set(String(arg || '').split(',').map((w) => normalize(w)).filter(Boolean));
      return String(v ?? '').split('\n')[0].split(/\s+/)
        .filter((w) => w && !drop.has(normalize(w)))
        .join(' ').trim();
    },
  },
  named: {
    label: 'Lấy theo nhãn',
    hint: 'Trong khối "Type: Marble", lấy giá trị của nhãn đã chỉ định',
    arg: { key: 'keys', label: 'Nhãn (cách nhau bởi dấu phẩy)', placeholder: 'type, model, code' },
    /* Cùng một hàm với bộ xuất, để bàn mapping và file xuất ra không nói khác nhau. */
    run: (v, arg) => namedValue(v, String(arg || '').split(',').map((k) => k.trim()).filter(Boolean)),
  },
  sizes: {
    label: 'Lọc dòng kích thước',
    hint: 'Dòng "Kích thước, chủng loại:" nếu có; không thì mọi dòng có size, dimension, quy cách, độ dày, khổ hoặc số kèm mm/cm',
    /* Cùng một hàm với bộ xuất, để bàn mapping và file xuất không nói khác nhau. */
    run: (v) => sizeLine(v),
  },
  technicalMaterial: {
    label: 'Thông số kỹ thuật vật liệu',
    hint: 'Lấy nội dung sau nhãn technical/specification/composition/material; không thấy nhãn thì giữ nguyên khối',
    run: technicalMaterialText,
  },
  sectionName: {
    label: 'Tên nhóm vật liệu',
    hint: 'Bỏ tiền tố mã và phần trong ngoặc: "ST — STONE (ĐÁ)" thành "STONE"',
    run: (v) => {
      const text = String(v ?? '').replace(/\s+/g, ' ').trim();
      if (!text) return '';
      const afterCode = text.replace(/^[A-Z]{1,4}\s*[—–-]\s*/, '');
      return afterCode.replace(/\s*\([^)]*\)\s*$/, '').trim() || text;
    },
  },
  statedOrigin: {
    label: 'Xuất xứ nếu có nói',
    hint: 'Chỉ lấy xuất xứ khi nguồn thật sự nói ra; tên công ty không phải xuất xứ',
    /* Cùng một hàm với bộ xuất — hai bản chép rời nhau là hai câu trả lời khác nhau. */
    run: (v) => statedOrigin(v),
  },
  /*
   * Tự nhận theo dòng form (1.3.20, user 5/10).
   *
   * Trước đây mỗi dây phải tự gõ danh sách nhãn: "type, model, code, loai",
   * "nha san xuat, manufactor, nsx"… Gõ sót một từ là ô trống, mà cùng một dòng
   * form ở hai dự án lại phải gõ lại từ đầu. Quy tắc này **dùng đúng cách
   * Ti-MAT vẫn đọc dòng ấy** (`reads` của dòng form, cùng bộ nhãn đồng nghĩa
   * Anh–Việt đã mở rộng), nên kéo cột Chi tiết vào dòng nào là ra đúng phần của
   * dòng ấy. `named` vẫn còn nguyên cho những ô có nhãn riêng của dự án.
   */
  auto: {
    label: 'Tự nhận theo dòng form',
    hint: 'Đọc đúng kiểu Ti-MAT vẫn đọc dòng ấy: nhãn đồng nghĩa Anh–Việt, dòng kích thước, xuất xứ… — không phải gõ từ khoá',
    arg: { key: 'row', label: 'Dòng form (để trống = dòng đang nối)', placeholder: 'brand' },
    run: (v, arg) => autoFieldValue(v, arg),
  },
  headline: {
    label: 'Dòng tên sản phẩm',
    hint: 'Lấy dòng chữ đầu tiên không mang nhãn — chỗ motip chuẩn đặt tên sản phẩm',
    run: (v) => headline(v),
  },
  /*
   * Lấy một phần của ô (1.3.42, user 27/11): cùng cú pháp với công thức ô vàng
   * RFA, để Bảng form của MAT và form RFA chọn phần ô bằng một bộ nút. Tham số
   * là phần sau tên trường: "#2" dòng 2, "#-1" dòng cuối, "|kichthuoc" dòng
   * kích thước theo nội dung, "|hang|sau" phần sau dấu |, "|nhan:Code".
   */
  pick: {
    label: 'Lấy một phần',
    hint: 'Cùng cú pháp ô vàng RFA: #2 dòng 2 · #-1 dòng cuối · |kichthuoc, |mau, |hoanthien, |chungloai, |hang, |ma theo nội dung · |sau phần sau dấu | · |nhan:Code',
    arg: { key: 'spec', label: 'Phần cần lấy', placeholder: '|kichthuoc' },
    run: (v, arg) => {
      const spec = String(arg || '').trim();
      return spec ? applyFilter(v, `x${spec}`).value : String(v ?? '').trim();
    },
  },
  fallback: {
    label: 'Giá trị thay thế',
    hint: 'Trống thì dùng giá trị này',
    arg: { key: 'text', label: 'Giá trị khi trống', placeholder: 'N/A' },
    run: (v, arg) => (String(v ?? '').trim() || String(arg || '')),
  },
};

/**
 * Giá trị của một **dòng form** đọc từ một khối chữ, theo đúng logic dựng sẵn.
 *
 * `spec` là "dòngForm|bên" (vd. `brand|contract`). Chạy lần lượt các `reads`
 * của dòng ấy ở đúng bên, lấy kết quả không rỗng đầu tiên; hết thì tới các
 * nguồn dự phòng (`when: 'empty'`).
 *
 * Ô **một giá trị** (một dòng, không nhãn) chỉ được nhận nguyên ô khi dòng form
 * ấy vốn đọc được cả ô — Nhà sản xuất, Nhà cung cấp, Thông số kỹ thuật. Dòng
 * Xuất xứ hay Thương hiệu thì không: "DP CELINE" là tên công ty, gán nó làm
 * xuất xứ là bịa ra một thông tin không có trong hồ sơ.
 */
export function autoFieldValue(value, spec) {
  const [rowKey, rawSide] = String(spec || '').split('|');
  const row = formRows.find((item) => item.key === rowKey);
  const text = String(value ?? '').trim();
  if (!row) return text;
  const want = rawSide === 'contract' ? 'contract' : 'proposal';
  const mine = readsOf(row).filter((read) => {
    const zone = String(read.from || '').split('.')[0];
    return zone === want || zone === 'common' || zone === 'review';
  });
  const apply = (read) => {
    const rule = read.rule ? TRANSFORMS[read.rule] : null;
    if (rule) return String(rule.run(text, read.arg) ?? '').trim();
    /*
     * Nguồn không quy tắc chỉ nhận **nguyên ô** khi nó cùng khối với bên đang
     * đọc (Chi tiết, Nhà sản xuất). Dòng Loại có nguồn dự phòng là `common.code`
     * — mã vật liệu nằm ở cột khác — nên đừng lấy cả khối chữ này làm mã.
     */
    const zone = String(read.from || '').split('.')[0];
    return zone === want ? text : '';
  };
  /*
   * Ô là một **khối có nhãn** thì "lấy nguyên ô" là đường lui cuối cùng (1.3.28).
   *
   * Motip chuẩn của Tracking viết cả xuất xứ, nhà sản xuất, nhà cung cấp, loại,
   * kích thước và thông số vào một ô. Nguồn không mang quy tắc nhận nguyên ô ấy,
   * nên dòng nào có nguồn như thế đứng trước (Nhà sản xuất, Thông số kĩ thuật)
   * là đổ cả khối vào một ô của form — đúng chỗ anh Vinh gọi là "dàn trải".
   * Nguồn có quy tắc được thử trước; không ra gì thì nguyên ô mới tới lượt.
   */
  const labelledBlock = text.includes('\n') && /^[^\n:]{2,40}:/m.test(text);
  const main = mine.filter((read) => read.when !== 'empty');
  const spare = mine.filter((read) => read.when === 'empty');
  const order = labelledBlock
    ? [...main.filter((read) => read.rule), ...main.filter((read) => !read.rule)]
    : main;
  for (const read of order) {
    const out = apply(read);
    if (out && out !== text) return out;
    if (out && !read.rule) return out;
  }
  for (const read of spare) {
    const out = apply(read);
    if (out) return out;
  }
  /* Ô một giá trị: chỉ những dòng vốn nhận cả ô mới được lấy nguyên. */
  const takesWhole = mine.some((read) => !read.rule);
  if (takesWhole && text && !text.includes(':') && !text.includes('\n')) return text;
  return '';
}

/*
 * Cột nào **nên** nối vào một ô form đang trống (1.3.29, user 16/10:
 * "cảnh báo phải có nút fix… để không có chức năng gì vậy").
 *
 * Bảng "điểm cần xem" liệt kê đúng những ô form chưa có dây, nhưng chỉ để
 * đọc: bấm vào chỉ chọn ô ấy rồi thôi. Người dùng vẫn phải tự đi tìm cột, tự
 * kéo — mà danh sách có tới 29 dòng.
 *
 * Hai đường tìm, không đoán bừa:
 *   1. bàn dạng **vai**: trường nguồn mang sẵn khoá "proposal.details";
 *   2. bàn nối **thẳng từ cột**: so tiêu đề cột với đúng bộ từ khoá mà bước
 *      phân nhóm dùng (`zoneFields[...].match`) — một bảng từ, hai nơi dùng.
 * Không khớp được thì **không hiện nút**, thà im còn hơn nối sai.
 */
export function suggestSource(nodes, field) {
  const row = formRows.find((item) => item.key === field?.formRow);
  if (!row || !field?.side) return null;
  const want = readsOf(row)
    .map((read) => String(read.from || ''))
    .filter((from) => from.split('.')[0] === field.side);
  if (!want.length) return null;

  const sources = (nodes || []).filter((node) => node.data?.kind === 'source');
  for (const key of want) {
    const [zone, name] = key.split('.');
    const def = (zoneFields[zone] || []).find((item) => item.key === name);
    for (const node of sources) {
      for (const item of node.data?.fields || []) {
        if (item.key === key) return { node: node.id, handle: item.key, label: item.label || item.key };
      }
    }
    if (!def?.match?.length) continue;
    /*
     * Cụm khớp **dài hơn thì thắng**, không phải cột đứng trước thì thắng.
     *
     * Cùng một bộ từ khoá nhận cả "Details" (cột khối tiếng Anh ở giữa) lẫn
     * "THÔNG TIN ĐỆ TRÌNH". Lấy cột gặp trước là gợi nhầm sang khối hợp đồng —
     * đo đúng thế: ô Thông số kĩ thuật bên đệ trình được gợi cột H thay vì K.
     * Cụm "thong tin de trinh" dài hơn "details" nên nó mới là cột đúng.
     */
    let best = null;
    sources.forEach((node) => (node.data?.fields || []).forEach((item) => {
      const label = normalize(item.label || '');
      if (!label) return;
      const hit = def.match
        .map((needle) => normalize(needle))
        .filter((needle) => needle && label.includes(needle))
        .sort((a, b) => b.length - a.length)[0];
      if (!hit) return;
      if (!best || hit.length > best.score) {
        best = { node: node.id, handle: item.key, label: item.label || item.key, score: hit.length };
      }
    }));
    if (best) return { node: best.node, handle: best.handle, label: best.label };
  }
  return null;
}

/**
 * Quy tắc trên một dây chạy lên một khối chữ — đúng như bộ xuất (graphValues).
 * Bảng form dùng hàm này để xem thử từng dây, khỏi chép lại logic.
 */
export function applyEdgeRule(data = {}, value, formRow = '', side = '') {
  const rule = TRANSFORMS[data.rule];
  if (!rule) return String(value ?? '').trim();
  const arg = data.rule === 'named' && data.note ? [data.arg, data.note].filter(Boolean).join(', ') : data.arg;
  const ruleArg = data.rule === 'auto' && !String(arg || '').trim() ? `${formRow}|${side === 'contract' ? 'contract' : 'proposal'}` : arg;
  return String(rule.run(value, ruleArg) ?? '').trim();
}

/** Chữ của một trường nguồn ở một dòng sheet — cột trường bên trái Bảng form (1.3.44). */
export function fieldValueAt(node, field, sheetsById, sourceRow) {
  const rows = node && field ? fieldSource(node, field, sheetsById) : null;
  return rows && field.ref ? String(valueAtRow(rows, field.ref, sourceRow) ?? '') : '';
}

/**
 * Dây chạy vào một ô form, mỗi dây kèm cách đọc khối chữ gốc theo dòng sheet.
 * `raw(sourceRow)` là chữ của cột nguồn **trước** quy tắc; `transforms` là các bước biến đổi giữa đường.
 */
export function feedsOf(nodes, edges, sheetsById, tableId, fieldKey) {
  return edges
    .filter((e) => e.target === tableId && e.targetHandle === fieldKey)
    .sort((a, b) => (a.data?.readIndex ?? 0) - (b.data?.readIndex ?? 0))
    .map((edge) => {
      const chain = traceToSource(nodes, edges, tableId, fieldKey, edge);
      const origin = chain[0];
      const rows = origin?.field ? fieldSource(origin.node, origin.field, sheetsById) : null;
      const ref = origin?.field?.ref || '';
      return {
        edge,
        label: origin?.field?.label || '—',
        ref,
        transforms: chain.slice(1).filter((c) => c.node.type === 'transform').map((c) => c.node.data),
        raw: (sourceRow) => (rows && ref ? String(valueAtRow(rows, ref, sourceRow) ?? '') : ''),
      };
    });
}

export function applyTransforms(value, chain) {
  return chain.reduce((acc, step) => {
    const rule = TRANSFORMS[step.rule];
    return rule ? rule.run(acc, step.arg) : acc;
  }, value);
}

/* ------------------------------------------------------------ kiểm tra */

export const CHECKS = {
  required: {
    label: 'Bắt buộc có giá trị',
    run: (values) => {
      const filled = values.filter((v) => String(v ?? '').trim()).length;
      return filled === values.length
        ? { status: 'ok', note: `${filled}/${values.length} ô có giá trị` }
        : { status: filled ? 'missing' : 'error', note: `${values.length - filled}/${values.length} ô trống` };
    },
  },
  number: {
    label: 'Phải là số',
    run: (values) => {
      const bad = values.filter((v) => String(v ?? '').trim() && !/^-?[\d.,\s]+$/.test(String(v)));
      return bad.length
        ? { status: 'error', note: `${bad.length} ô không phải số, ví dụ "${String(bad[0]).slice(0, 24)}"` }
        : { status: 'ok', note: 'Mọi ô có giá trị đều là số' };
    },
  },
  unique: {
    label: 'Không trùng nhau',
    run: (values) => {
      const seen = new Map();
      values.filter((v) => String(v ?? '').trim()).forEach((v) => {
        const k = normalize(v);
        seen.set(k, (seen.get(k) || 0) + 1);
      });
      const dupes = [...seen.values()].filter((n) => n > 1).length;
      return dupes
        ? { status: 'warn', note: `${dupes} giá trị xuất hiện nhiều lần` }
        : { status: 'ok', note: 'Mọi giá trị đều khác nhau' };
    },
  },
  pattern: {
    label: 'Khớp mẫu',
    arg: { key: 'pattern', label: 'Biểu thức', placeholder: '^SA-[A-Z]{2}\\d+' },
    run: (values, arg) => {
      let re;
      try { re = new RegExp(String(arg || '.')); } catch { return { status: 'error', note: 'Biểu thức không hợp lệ' }; }
      const bad = values.filter((v) => String(v ?? '').trim() && !re.test(String(v)));
      return bad.length
        ? { status: 'warn', note: `${bad.length} ô không khớp mẫu` }
        : { status: 'ok', note: 'Mọi ô có giá trị đều khớp' };
    },
  },
};

/* --------------------------------------------------------- truy vết & QC */

const inbound = (edges, id) => edges.filter((e) => e.target === id);
const outbound = (edges, id) => edges.filter((e) => e.source === id);

/** Mọi node phía trên và phía dưới một node, để tô sáng đường đi của dữ liệu. */
export function lineage(nodes, edges, id, handle = null) {
  const seedEdges = handle
    ? edges.filter((e) => (e.source === id && e.sourceHandle === handle) || (e.target === id && e.targetHandle === handle))
    : edges.filter((e) => e.source === id || e.target === id);

  const path = new Set([id]);
  const edgeIds = new Set(seedEdges.map((e) => e.id));
  const queue = seedEdges.flatMap((e) => [e.source, e.target]);

  while (queue.length) {
    const at = queue.shift();
    if (path.has(at)) continue;
    path.add(at);
    edges.filter((e) => e.source === at || e.target === at).forEach((e) => {
      edgeIds.add(e.id);
      queue.push(e.source === at ? e.target : e.source);
    });
  }
  return { nodes: path, edges: edgeIds };
}

/**
 * Chuỗi từ một trường đích ngược lên tận file nguồn.
 *
 * Trả về từng chặng kèm tên trường ở chặng đó, nên câu kể ra đọc được thành
 * lời: *cột ITEMS của Material Spec → cắt khoảng trắng → trường Tên vật liệu*.
 */
export function traceToSource(nodes, edges, id, handle = null, firstEdge = null) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const chain = [];
  let at = id;
  let atHandle = handle;
  /*
   * `firstEdge` để hỏi về **một đường cụ thể**, không phải về ô đích.
   *
   * Một ô của form có thể nhận nhiều nguồn. Bước đầu mà cứ đi tìm "đường nào
   * đổ vào ô này" thì hai đường khác nhau cùng cho ra một lịch sử — panel sẽ
   * mô tả sai đúng cái đường người dùng đang chọn, ngay tại chỗ mà việc phân
   * biệt nguồn là quan trọng nhất.
   */
  let step = firstEdge;
  const guard = new Set();

  while (at && !guard.has(`${at}::${atHandle || ''}`)) {
    guard.add(`${at}::${atHandle || ''}`);
    const node = byId.get(at);
    if (!node) break;
    const field = node.type === 'table' && atHandle
      ? (node.data.fields || []).find((f) => f.key === atHandle)
      : null;
    chain.unshift({ node, field });

    const feed = step
      || edges.find((e) => e.target === at && (atHandle === null || e.targetHandle === atHandle))
      || edges.find((e) => e.target === at);
    step = null;
    if (!feed) break;
    at = feed.source;
    atHandle = feed.sourceHandle || null;
  }
  return chain;
}

/**
 * Chấm toàn bộ đồ thị.
 *
 * Mô hình là bảng: một node chứa nhiều trường, mỗi trường có cổng nối riêng.
 * Nên trạng thái cũng nằm ở *trường*, không phải ở node — một bảng nguồn có
 * thể có trường đã map và trường chưa, và gộp chúng thành một chấm duy nhất
 * là giấu mất chỗ cần sửa. Trạng thái của node là cái xấu nhất trong các
 * trường của nó.
 *
 * Không tự sửa gì: nêu ra rồi để người dùng quyết.
 */
export function audit(nodes, edges, sheetsById) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const nodeStatus = new Map();
  const nodeNote = new Map();
  const fieldStatus = new Map(); // `${nodeId}::${fieldKey}` -> status
  const fieldNote = new Map();
  const edgeStatus = new Map();
  const issues = [];
  const rangeValues = new Map(); // `${nodeId}::${fieldKey}` -> values

  const setField = (nodeId, key, status, note) => {
    const at = `${nodeId}::${key}`;
    fieldStatus.set(at, worst(fieldStatus.get(at) || 'ok', status));
    if (note) fieldNote.set(at, note);
  };
  const setNode = (id, status, note) => {
    nodeStatus.set(id, worst(nodeStatus.get(id) || 'ok', status));
    if (note) nodeNote.set(id, note);
  };

  const tables = nodes.filter((n) => n.type === 'table');
  const sources = tables.filter((n) => n.data.kind === 'source');
  const outputs = tables.filter((n) => n.data.kind === 'output');

  /* 1. Trường nguồn: toạ độ đọc được không, có giá trị không. */
  sources.forEach((table) => {
    /*
     * Nguồn của một trường có thể riêng, không theo bảng chứa nó.
     *
     * Bảng gộp nhóm chứa trường từ nhiều sheet khác nhau, nên `fileId` của bảng
     * không còn nói được gì. Trường nào khai nguồn riêng thì dùng nguồn ấy.
     */
    const rowsOf = (field) => sheetsById.get(
      `${field?.fileId ?? table.data.fileId}::${field?.sheetName ?? table.data.sheetName}`,
    )?.rows;
    const anySource = Boolean(rowsOf(null)) || (table.data.fields || []).some((f) => rowsOf(f));
    if (!anySource) {
      setNode(table.id, 'missing', `Chưa nạp ${table.data.sheetName}`);
      (table.data.fields || []).forEach((f) => setField(table.id, f.key, 'missing', 'Chưa nạp sheet nguồn'));
      issues.push({
        id: table.id,
        status: 'missing',
        text: `${table.data.title}: chưa nạp file nguồn, mapping vẫn giữ nguyên chờ nạp lại`,
      });
      return;
    }
    (table.data.fields || []).forEach((f) => {
      const box = parseRef(f.ref);
      if (!box) {
        setField(table.id, f.key, 'error', `Toạ độ "${f.ref || '—'}" không đọc được`);
        issues.push({ id: table.id, field: f.key, status: 'error', text: `${f.label}: toạ độ không hợp lệ` });
        return;
      }
      const own = rowsOf(f);
      if (!own) {
        setField(table.id, f.key, 'missing', `Chưa nạp ${f.sheetName || table.data.sheetName}`);
        issues.push({ id: table.id, field: f.key, status: 'missing', text: `${f.label}: chưa nạp sheet nguồn` });
        return;
      }
      const values = readRange(own, f.ref);
      rangeValues.set(`${table.id}::${f.key}`, values);
      const filled = values.filter((v) => String(v).trim()).length;
      if (!values.length) {
        setField(table.id, f.key, 'error', 'Vùng nằm ngoài dữ liệu của sheet');
        issues.push({ id: table.id, field: f.key, status: 'error', text: `${f.label}: vùng ${f.ref} nằm ngoài dữ liệu` });
      } else if (!filled) {
        setField(table.id, f.key, 'missing', `${values.length} ô, toàn bộ trống`);
        issues.push({ id: table.id, field: f.key, status: 'missing', text: `${f.label}: không có giá trị nào` });
      } else {
        setField(table.id, f.key, 'ok', `${filled}/${values.length} ô có giá trị`);
      }
    });
  });

  /* 2. Bước xử lý ở giữa. */
  nodes.filter((n) => n.type === 'validation').forEach((n) => {
    const feed = inbound(edges, n.id).flatMap((e) => rangeValues.get(`${e.source}::${e.sourceHandle}`) || []);
    const check = CHECKS[n.data.check];
    if (!check) { setNode(n.id, 'warn', 'Chưa chọn phép kiểm'); return; }
    if (!feed.length) {
      setNode(n.id, 'missing', 'Chưa có dữ liệu đi vào');
      issues.push({ id: n.id, status: 'missing', text: `${check.label}: chưa nối nguồn` });
      return;
    }
    const result = check.run(feed, n.data.arg);
    setNode(n.id, result.status, result.note);
    if (result.status !== 'ok') issues.push({ id: n.id, status: result.status, text: `${check.label}: ${result.note}` });
  });

  nodes.filter((n) => n.type === 'transform').forEach((n) => {
    const feed = inbound(edges, n.id);
    if (!feed.length) {
      setNode(n.id, 'missing', 'Chưa có dữ liệu đi vào');
      issues.push({ id: n.id, status: 'missing', text: `${TRANSFORMS[n.data.rule]?.label || 'Biến đổi'}: chưa nối nguồn` });
    } else {
      setNode(n.id, 'ok', TRANSFORMS[n.data.rule]?.label || '');
    }
  });

  /* 3. Trường đích: phải có đúng một đường vào. */
  outputs.forEach((table) => {
    (table.data.fields || []).forEach((f) => {
      const feeds = edges.filter((e) => e.target === table.id && e.targetHandle === f.key);
      if (!feeds.length) {
        setField(table.id, f.key, 'missing', 'Chưa có nguồn nào map vào');
        issues.push({ id: table.id, field: f.key, status: 'missing', text: `${f.label}: đích chưa có mapping` });
      } else if (feeds.length > 1) {
        /*
         * Một dòng của form có hai cột trả lời: đề bài và đệ trình. Nên hai
         * nguồn từ *hai vùng khác nhau* là bình thường — mỗi bên điền một cột.
         * Chỉ khi hai nguồn cùng một vùng thì chúng mới thật sự tranh nhau một
         * ô và sẽ ghi đè nhau.
         */
        /* Bỏ tiền tố nhóm trước khi đọc vùng: `bảng␟proposal.details` -> `proposal`. */
        const zones = new Set(feeds.map((e) => String(e.sourceHandle || '').split('␟').pop().split('.')[0]));
        if (zones.size === feeds.length) {
          setField(table.id, f.key, 'ok', `${feeds.length} nguồn, mỗi vùng một cột`);
        } else {
          setField(table.id, f.key, 'warn', `${feeds.length} nguồn cùng đổ vào`);
          issues.push({
            id: table.id,
            field: f.key,
            status: 'warn',
            text: `${f.label}: ${feeds.length} nguồn cùng một vùng map vào, sẽ ghi đè nhau`,
          });
        }
      } else {
        setField(table.id, f.key, 'ok', 'Đã có nguồn');
      }
    });
  });

  /* 4. Một trường nguồn đổ vào nhiều đích — hợp lệ trong MAT, không phải lỗi. */
  sources.forEach((table) => {
    (table.data.fields || []).forEach((f) => {
      const outs = new Set();
      const walk = (fromId, fromHandle, seen) => {
        edges.filter((e) => e.source === fromId && (fromHandle === null || e.sourceHandle === fromHandle)).forEach((e) => {
          const stamp = `${e.target}::${e.targetHandle || ''}`;
          if (seen.has(stamp)) return;
          seen.add(stamp);
          const t = byId.get(e.target);
          if (t?.type === 'table' && t.data.kind === 'output') outs.add(stamp);
          else walk(e.target, null, seen);
        });
      };
      walk(table.id, f.key, new Set());
      if (outs.size > 1) {
        /*
         * Một cột như Details / Manufacturer có thể nuôi nhiều dòng của form.
         * Đưa nó vào "điểm cần xem" làm người dùng tưởng đây là lỗi giới hạn
         * liên kết, trong khi bản xuất vẫn cần các đường ấy để điền đủ hồ sơ.
         */
        setField(table.id, f.key, 'ok', `Đổ vào ${outs.size} đích`);
      }
    });
  });

  /* 5. Trạng thái node là cái xấu nhất trong các trường của nó. */
  tables.forEach((table) => {
    let acc = 'ok';
    let bad = 0;
    (table.data.fields || []).forEach((f) => {
      const s = fieldStatus.get(`${table.id}::${f.key}`) || 'info';
      acc = worst(acc, s);
      if (s !== 'ok') bad += 1;
    });
    setNode(table.id, acc, bad ? `${bad}/${(table.data.fields || []).length} trường cần xem` : 'Mọi trường đều ổn');
  });

  /* 6. Cạnh mang trạng thái xấu hơn của hai đầu. */
  edges.forEach((e) => {
    const a = e.sourceHandle ? fieldStatus.get(`${e.source}::${e.sourceHandle}`) : nodeStatus.get(e.source);
    const b = e.targetHandle ? fieldStatus.get(`${e.target}::${e.targetHandle}`) : nodeStatus.get(e.target);
    edgeStatus.set(e.id, worst(a || 'info', b || 'info'));
  });

  const rank = { ok: 0, info: 0, warn: 0, missing: 0, error: 0 };
  fieldStatus.forEach((s) => { rank[s] += 1; });
  nodes.filter((n) => n.type !== 'table').forEach((n) => { rank[nodeStatus.get(n.id) || 'info'] += 1; });

  return { nodeStatus, nodeNote, fieldStatus, fieldNote, edgeStatus, issues, rank, rangeValues };
}

/* ------------------------------------------------------------- xuất nhập */

/* 2: đường nối ghi kèm cổng nguồn/đích. Bản 1 đọc lại được, cứu cổng từ id. */
export const SCHEMA_VERSION = 2;

/** Mapping đem dùng lại được cho file khác cùng cấu trúc: chỉ toạ độ, không dữ liệu. */
/*
 * Ghi và đọc lại đồ thị.
 *
 * `sourceHandle`/`targetHandle` là **phần quan trọng nhất** của một đường nối:
 * chúng nói cột nào về ô nào. Bản đầu chỉ ghi hai đầu node, từ hồi node còn có
 * đúng một cổng — nên mọi file mapping xuất ra sau khi bảng mang cổng riêng cho
 * từng trường đều mất sạch phần này, và nạp lại chỉ còn hai bảng nối với nhau
 * mà không biết trường nào ăn vào trường nào.
 */
export function toJson(nodes, edges, files) {
  return {
    schema: 'timat.mapping',
    version: SCHEMA_VERSION,
    files: files.map((f) => ({ id: f.id, name: f.name, sheets: f.sheetNames })),
    nodes: nodes.map((n) => ({ id: n.id, type: n.type, position: n.position, data: n.data })),
    edges: edges.map((e) => ({
      id: e.id,
      source: e.source,
      sourceHandle: e.sourceHandle ?? null,
      target: e.target,
      targetHandle: e.targetHandle ?? null,
      data: e.data || {},
    })),
  };
}

/*
 * File cũ không có cổng, nhưng id của đường nối lại được dựng đúng theo dạng
 * `nguồn:cổng->đích:cổng`. Đọc ngược từ id là cách cứu lại chúng mà không bắt
 * người dùng nối tay từ đầu.
 */
function handlesFromId(edge) {
  if (edge.sourceHandle || edge.targetHandle) return edge;
  const at = String(edge.id || '').indexOf('->');
  if (at < 0) return edge;
  const left = edge.id.slice(0, at);
  const right = edge.id.slice(at + 2);
  /* Đuôi `#2` chỉ để phân biệt read, không thuộc tên cổng. */
  const cut = (part, node) => (node && part.startsWith(`${node}:`)
    ? part.slice(node.length + 1).replace(/#\d+$/, '')
    : '');
  return {
    ...edge,
    sourceHandle: cut(left, edge.source) || null,
    targetHandle: cut(right, edge.target) || null,
  };
}

export function fromJson(doc) {
  if (!doc || doc.schema !== 'timat.mapping') throw new Error('Không phải file mapping của Ti-MAT.');
  return {
    nodes: (doc.nodes || []).map((n) => ({ ...n, position: n.position || { x: 0, y: 0 } })),
    edges: (doc.edges || []).map((e) => handlesFromId({ ...e, data: e.data || {} })),
    files: doc.files || [],
  };
}

/** Một dòng CSV cho mỗi đường đi từ cột nguồn tới trường đích. */

/* ------------------------------------------------------- xem thử kết quả */

/** Trường nguồn của một bảng, kể cả bảng gộp nhóm, kèm nguồn riêng của nó. */
function fieldSource(table, field, sheetsById) {
  const key = `${field.fileId ?? table.data.fileId}::${field.sheetName ?? table.data.sheetName}`;
  return sheetsById.get(key)?.rows || null;
}

/**
 * Danh sách vật liệu để chọn khi xem thử — đọc từ trường mã của bảng nguồn.
 *
 * Không có mã thì lấy trường đầu tiên có giá trị: xem thử một dòng cụ thể vẫn
 * hơn là không xem được gì.
 */
export function previewRows(nodes, sheetsById, limit = 400) {
  const source = nodes.find((n) => n.type === 'table' && n.data.kind === 'source');
  if (!source) return [];
  const fields = source.data.fields || [];
  const codeField = fields.find((f) => /(^|␟)common\.code$/.test(f.key))
    || fields.find((f) => /code|ma vat lieu/i.test(f.label))
    || fields[0];
  if (!codeField) return [];
  const rows = fieldSource(source, codeField, sheetsById);
  if (!rows) return [];
  const values = readRange(rows, codeField.ref, limit);
  return values
    .map((v, at) => ({ at, label: String(v ?? '').trim() }))
    .filter((r) => r.label);
}


/** Giá trị của một trường nguồn tại **đúng dòng** của sheet, không phải chỉ số trong vùng. */
/** PMTK có giữ nguyên nhà cung cấp của Tracking không (cùng tên, hoặc không đồng bộ tên). */
function sameSupplier(record) {
  const before = String(record.before?.manufacturer || '').trim();
  const after = String(record.proposal?.manufacturer || '').trim();
  if (before === after) return true;
  return !supplierChange({ contract: record.before, proposal: record.proposal }).changed;
}

function valueAtRow(rows, ref, sheetRow) {
  const box = parseRef(ref);
  if (!box || !rows) return '';
  if (sheetRow < box.r1) return '';
  if (!box.wholeColumn && sheetRow > box.r2) return '';
  return (rows[sheetRow] || [])[box.c1] || '';
}

/**
 * Đồ thị nói mỗi dòng của form nhận gì, cho từng vật liệu — dạng bộ xuất hiểu.
 *
 * Đây là chỗ bàn mapping thôi chỉ để nhìn và bắt đầu thật sự **điều khiển file
 * xuất ra**. Chỉ trả về những dòng form có ít nhất một đường nối: dòng nào chưa
 * ai nối thì để nguyên logic dựng sẵn của Ti-MAT chạy, vì nối đồ thị vào mà làm
 * trắng những dòng trước đó vẫn điền được là đổi mapping thành mất dữ liệu.
 *
 * `record.sourceRow` là dòng thật trong sheet, nên không phải suy ra chỉ số
 * tương đối của từng vùng — thứ sai một lần là lệch cả bảng mà không ai thấy.
 */
export function graphValues(nodes, edges, sheetsById, records) {
  const outputs = nodes.filter((n) => n.type === 'table' && n.data.kind === 'output');
  if (!outputs.length || !edges.length) return {};

  /* Đường đi của mỗi ô, tính một lần rồi dùng lại cho cả 70 vật liệu. */
  const owned = new Set(formRows.filter(graphOwns).map((r) => r.key));
  const sideKey = (side) => ({
    contractRef: 'contractRef',
    contract: 'requirement',
    proposal: 'answer',
    evaluation: 'evaluation',
  }[side] || 'answer');
  const plans = [];
  outputs.forEach((table) => {
    (table.data.fields || []).forEach((field) => {
      /*
       * Chỉ nhận những dòng đồ thị nói được trọn vẹn. Dòng "Mô tả chung" lấy
       * tên nhóm vật liệu từ dòng banner phía trên, không từ cột nào — vẽ được
       * đường nối nhưng không nói hết được, nên bộ xuất vẫn nghe logic dựng sẵn.
       */
      if (!field.formRow) return;
      if (field.side !== 'evaluation' && !owned.has(field.formRow)) return;
      /*
       * Thứ tự read quyết định nguồn nào là chính, nguồn nào là dự phòng, nên
       * nó không được phụ thuộc vào thứ tự đường nối nằm trong file đã lưu.
       */
      const feeds = edges
        .filter((e) => e.target === table.id && e.targetHandle === field.key)
        .sort((a, b) => (a.data?.readIndex ?? 0) - (b.data?.readIndex ?? 0));
      if (!feeds.length) return;
      const steps = feeds.map((edge) => {
        const chain = traceToSource(nodes, edges, table.id, field.key, edge);
        const origin = chain[0];
        if (!origin?.field?.ref) return null;
        return {
          rows: fieldSource(origin.node, origin.field, sheetsById),
          ref: origin.field.ref,
          field: origin.field.key,
          /* Vùng của nguồn, để biết bước này nói về đề bài hay về đệ trình. */
          zone: String(edge.sourceHandle || '').split('\u241F').pop().split('.')[0],
          /* Quy tắc trích nằm trên chính đường nối, nhìn thấy và sửa được. */
          rule: edge.data?.rule || '',
          arg: edge.data?.arg || '',
          note: edge.data?.note || '',
          when: edge.data?.when || '',
          transforms: chain.slice(1).filter((c) => c.node.type === 'transform').map((c) => c.node.data),
        };
      }).filter(Boolean);
      if (steps.length) plans.push({ formRow: field.formRow, side: sideKey(field.side), steps });
    });
  });
  if (!plans.length) return {};

  /*
   * Quy tắc đối xứng (1.3.2, user 20/09, SA-LM04 dòng Thông số kỹ thuật).
   *
   * Một dòng mà chỉ **một bên** có quy tắc trích từ cột chi tiết (vd. đệ trình
   * "Lấy theo nhãn: thong so ky thuat") còn bên kia đọc nguyên khối DETAILS
   * không quy tắc nào, thì hai bên đem ra so là hai thứ khác loại: một câu so
   * với cả khối → luôn báo "Thay đổi". Bên chưa có quy tắc mượn đúng quy tắc
   * của bên kia. Chỉ áp khi bên ấy không có quy tắc nào ở bất kỳ nguồn nào —
   * quy tắc người dùng đã đặt không bao giờ bị thay.
   */
  const isDetails = (st) => /\.details$/.test(String(st.field || ''));
  const byRow = new Map();
  plans.forEach((plan) => {
    if (!byRow.has(plan.formRow)) byRow.set(plan.formRow, {});
    byRow.get(plan.formRow)[plan.side] = plan;
  });
  byRow.forEach(({ requirement, answer }) => {
    if (!requirement || !answer) return;
    /* Nhãn "Lấy theo nhãn" của bên kia, để thử khi nhãn bên này không có trong ô. */
    const namedKeys = (plan) => plan.steps.filter((st) => st.rule === 'named').map((st) => [st.arg, st.note].filter(Boolean).join(', ')).filter(Boolean).join(', ');
    requirement.partnerKeys = namedKeys(answer);
    answer.partnerKeys = namedKeys(requirement);
    [[requirement, answer], [answer, requirement]].forEach(([bare, ruled]) => {
      if (bare.steps.some((st) => st.rule || st.transforms.length)) return;
      const source = ruled.steps.find((st) => st.rule && isDetails(st) && st.when !== 'empty');
      if (!source) return;
      bare.steps.forEach((st) => {
        if (isDetails(st) && st.when !== 'empty') Object.assign(st, { rule: source.rule, arg: source.arg, mirrored: true });
      });
    });
  });

  const out = {};
  records.forEach((record) => {
    if (record.sourceRow === undefined) return;
    const forRecord = {};
    plans.forEach((plan) => {
      const run = (step) => {
        let value = step.fixed !== undefined ? step.fixed : valueAtRow(step.rows, step.ref, record.sourceRow);
        const arg = step.rule === 'named' && step.note
          ? [step.arg, step.note].filter(Boolean).join(', ')
          : step.arg;
        const raw = value;
        /* "Tự nhận theo dòng form" không cần tham số: dòng form chính là ô nó đang đổ vào. */
        const ruleArg = step.rule === 'auto' && !String(arg || '').trim() ? `${plan.formRow}|${plan.side === 'requirement' ? 'contract' : 'proposal'}` : arg;
        if (step.rule && TRANSFORMS[step.rule]) value = TRANSFORMS[step.rule].run(value, ruleArg);
        /*
         * 1.3.2: nhãn của bên này không có trong ô → thử nhãn bên kia cùng dòng
         * (SA-LM04: đề bài tìm "Thành phần cấu tạo", đệ trình tìm "thong so ky
         * thuat, thanh phan cau tao" — ô chỉ có "Thông số kỹ thuật:" nên đề bài
         * ra rỗng rồi rơi về cả khối DETAILS). Không thêm gì khi đã tìm thấy.
         */
        if (step.rule === 'named' && !String(value ?? '').trim() && plan.partnerKeys) {
          value = TRANSFORMS.named.run(raw, plan.partnerKeys);
        }
        step.transforms.forEach((t) => {
          const rule = TRANSFORMS[t.rule];
          if (rule) value = rule.run(value, t.arg);
        });
        return String(value ?? '').trim();
      };

      /*
       * `when: 'empty'` là đường dự phòng: chỉ dùng khi mọi nguồn chính đều
       * trống. Dòng Loại/Model lấy mã vật liệu theo đúng kiểu này — gộp nó vào
       * như một nguồn bình thường sẽ cho ra "Etching glass / SA-GL01", tức hai
       * câu trả lời dán vào nhau.
       */
      /*
       * Bản đã đồng bộ PMTK được đọc trước, ở **phía đệ trình**: bàn mapping
       * đọc thẳng ô Tracking theo số dòng, nên không biết gì về giá trị vừa đồng
       * bộ. Phía đề bài của chủ đầu tư thì không đụng tới.
       */
      /*
       * 1.2.4 (user 19/09, mã SA-LM02): trước đây mã đã đồng bộ bỏ **mọi** dây
       * phía đệ trình, nên chỉnh quy tắc trên bàn mapping không đổi gì trong
       * file xuất — ô Thông số kỹ thuật ra câu PMTK "Type/ Loại: Laminate…"
       * trong khi Tracking REV09 đã có "Thành phần cấu tạo: 6 lớp…".
       *
       * Nay dây vẫn chạy, theo hai lượt cho **từng ô**:
       *  1. đọc bản đã đồng bộ (PMTK) qua đúng quy tắc của dây;
       *  2. lượt 1 không ra gì → đọc ô Tracking qua cùng quy tắc.
       * PMTK vẫn thắng khi nó có thông tin cho ô ấy (nhà cung cấp đổi…), nhưng
       * không còn xoá mất thông tin chỉ Tracking mới có.
       */
      const synced = record.hasSync && record.before ? record.proposal || {} : null;
      /*
       * Ô Thương hiệu: "Mã của NCC" trong PMTK là câu trả lời trực tiếp, thắng
       * mọi thứ trích từ chữ mô tả.
       */
      if (synced && plan.formRow === 'brand' && plan.side === 'answer' && String(synced.brand || '').trim()) {
        forRecord.brand = { ...(forRecord.brand || {}), answer: String(synced.brand).trim() };
        return;
      }
      const pass = (fromSync) => {
        const read = (step) => {
          if (!fromSync || step.zone !== 'proposal') return run(step);
          const key = String(step.field || '').split('.')[1];
          const text = key && typeof synced[key] === 'string' ? synced[key] : null;
          return text === null ? run(step) : run({ ...step, fixed: text });
        };
        const main = plan.steps.filter((st) => st.when !== 'empty').map(read).filter(Boolean);
        return main.length ? main : plan.steps.filter((st) => st.when === 'empty').map(read).filter(Boolean);
      };
      const first = synced ? pass(true) : [];
      /*
       * Chỉ đọc bù từ Tracking khi PMTK **giữ nguyên nhà cung cấp**: đổi nhà
       * cung cấp thì phần đệ trình trong Tracking tả một sản phẩm khác, đọc bù
       * là ghép thông tin cũ vào hồ sơ mới (vd SA-LM03 An Cường → Formica).
       */
      const values = first.length || (synced && !sameSupplier(record)) ? first : pass(false);
      if (!values.length) return;
      /* Nhiều nguồn về một ô thì nối lại, không để nguồn sau nuốt nguồn trước. */
      const text = [...new Set(values)].join('\n');
      forRecord[plan.formRow] = { ...(forRecord[plan.formRow] || {}), [plan.side]: text };
    });
    if (Object.keys(forRecord).length) out[record.key] = forRecord;
  });
  return out;
}

/**
 * Mỗi ô của form sẽ nhận gì, cho **một dòng vật liệu cụ thể**.
 *
 * Đây là thứ duy nhất trả lời được câu "map xong thì ra cái gì" trước khi xuất
 * file. Một ô có thể nhận nhiều nguồn — trả về đủ cả để người dùng thấy ngay
 * nguồn nào đang ghi đè nguồn nào, thay vì chỉ thấy kết quả cuối.
 */
export function previewForm(nodes, edges, sheetsById, at = 0) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const outputs = nodes.filter((n) => n.type === 'table' && n.data.kind === 'output');

  return outputs.flatMap((table) => (table.data.fields || []).map((field) => {
    const feeds = edges.filter((e) => e.target === table.id && e.targetHandle === field.key);

    const parts = feeds.map((edge) => {
      const chain = traceToSource(nodes, edges, table.id, field.key, edge);
      const first = chain[0];
      const from = first?.field;
      if (!first || !from) return { from: '—', value: '', note: 'Không truy được nguồn' };

      const rows = fieldSource(first.node, from, sheetsById);
      if (!rows) return { from: from.label, value: '', note: 'Chưa nạp sheet nguồn' };

      let value = readRange(rows, from.ref, at + 1)[at];
      const edgeRule = TRANSFORMS[edge.data?.rule];
      if (edgeRule) {
        const arg = edge.data?.rule === 'named' && edge.data?.note
          ? [edge.data?.arg, edge.data?.note].filter(Boolean).join(', ')
          : edge.data?.arg;
        value = edgeRule.run(value, arg);
      }
      /* Đi qua các bước biến đổi đúng theo thứ tự trên đồ thị. */
      chain.slice(1).forEach((step) => {
        if (step.node.type !== 'transform') return;
        const rule = TRANSFORMS[step.node.data.rule];
        if (rule) value = rule.run(value, step.node.data.arg);
      });
      return { from: `${from.label}${from.ref ? ` · ${from.ref}` : ''}`, value: String(value ?? '').trim(), note: '' };
    });

    const filled = parts.filter((p) => p.value);
    return {
      tableId: table.id,
      key: field.key,
      cell: field.cell || field.key,
      label: field.label,
      side: field.side || '',
      sources: parts,
      value: filled.length ? filled[filled.length - 1].value : '',
      conflict: filled.length > 1,
      empty: !filled.length,
    };
  })).filter(Boolean).map((row) => ({ ...row, node: byId.get(row.tableId)?.data.title || '' }));
}

export function toCsv(nodes, edges, report) {
  const head = ['File', 'Sheet', 'Cột', 'Vùng', 'Qua bước', 'Trường đích', 'Trạng thái', 'Ghi chú'];
  const lines = [head];

  nodes.filter((n) => n.type === 'table' && n.data.kind === 'output').forEach((out) => {
    (out.data.fields || []).forEach((field) => {
      const chain = traceToSource(nodes, edges, out.id, field.key);
      const first = chain[0];
      const steps = chain
        .filter((step) => step.node.type === 'transform' || step.node.type === 'validation')
        .map((step) => (step.node.type === 'transform'
          ? TRANSFORMS[step.node.data.rule]?.label
          : CHECKS[step.node.data.check]?.label))
        .filter(Boolean);
      const at = `${out.id}::${field.key}`;

      lines.push([
        first?.node.data.subtitle || '',
        first?.node.data.title || '',
        first?.field ? `${first.field.label} (${first.field.ref})` : '',
        first?.field?.zone || '',
        steps.join(' → '),
        field.label,
        report.fieldStatus.get(at) || 'info',
        report.fieldNote.get(at) || '',
      ]);
    });
  });

  return lines.map((row) => row.map((cell) => {
    const text = String(cell ?? '');
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  }).join(',')).join('\n');
}
