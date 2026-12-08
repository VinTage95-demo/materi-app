import { normalize } from './tracking.js';

/*
 * Đọc **hình dạng** của một mẫu SPEC, thay vì gõ cứng toạ độ.
 *
 * Macro `SUBMIT_SPEC` neo bằng số: `BLOCK_START = 5`, `BLOCK_END = 18`,
 * `B + 1` là Chủng loại, `B + 2` là Số hiệu… Đo trên file SPEC thật mà anh Vinh
 * xuất ra (`SPEC_8205_Nam Long_Mizuki_CCTM1_260727_REV00.xlsx`) thì khối ở đó
 * cao **13 dòng** chứ không phải 14 — các khối bắt đầu ở 5, 18, 31, 44, 57.
 * Cùng một macro, hai con số: hằng số trong mã đã bị sửa giữa hai phiên bản.
 *
 * Nên ở đây không gõ con số nào. Mẫu tự khai nó là gì, qua **nhãn nằm sẵn ở
 * cột A** của khối: CHỦNG LOẠI, SỐ HIỆU, KÍCH THƯỚC, HOÀN THIỆN, NHÀ CUNG CẤP,
 * VỊ TRÍ, THÔNG SỐ KỸ THUẬT, GHI CHÚ. Ai chèn một dòng vào mẫu thì Ti-MAT vẫn
 * đổ đúng chỗ, còn bảng mapping đọc ra là "SỐ HIỆU ← cột F" chứ không phải
 * "B+2 ← cột F".
 */

/* Nhãn của khối, và tên trường Ti-MAT gọi nó. Khớp theo cụm dài trước. */
export const BLOCK_LABELS = [
  { key: 'code', label: 'Mã số', match: ['ma so', 'ma vat lieu', 'code'] },
  { key: 'kind', label: 'Chủng loại', match: ['chung loai', 'loai vat lieu'] },
  { key: 'model', label: 'Số hiệu', match: ['so hieu', 'model', 'ma hieu'] },
  { key: 'size', label: 'Kích thước', match: ['kich thuoc', 'quy cach'] },
  { key: 'finish', label: 'Hoàn thiện', match: ['hoan thien', 'finish'] },
  { key: 'supplier', label: 'Nhà cung cấp', match: ['nha cung cap', 'ncc', 'supplier'] },
  { key: 'tel', label: 'Điện thoại', match: ['tel', 'dien thoai', 'phone'] },
  { key: 'email', label: 'Email', match: ['email', 'e-mail'] },
  { key: 'web', label: 'Website', match: ['web', 'website'] },
  { key: 'contact', label: 'Liên hệ', match: ['lien he', 'contact'] },
  { key: 'position', label: 'Vị trí', match: ['vi tri', 'position'] },
  { key: 'technical', label: 'Thông số kỹ thuật', match: ['thong so ky thuat', 'thong so ki thuat'] },
  { key: 'note', label: 'Ghi chú', match: ['ghi chu', 'note', 'remark'] },
];

/*
 * Ba chỗ đổ ảnh trong khối, và cột TRACKING nào rót vào đâu.
 *
 * Macro neo bằng hằng số: `IMG_MAIN_ROW = 8`, `IMG_SUB_ROW = 17`,
 * `NOTE_ROW = 18`, cột `B`, khối mở ở dòng 5. Hai chỗ dưới **suy ra được từ
 * nhãn**: `note` chính là dòng GHI CHÚ, `sub` là dòng sát trên nó. Chỗ `main`
 * thì không có nhãn nào để dựa, nên đây là **toạ độ dự phòng** — Ti-MAT nói
 * thẳng ra là mình đang đoán, và `measureImageAnchors` đo lại được từ một file
 * đã xuất.
 *
 * "FUR thêm một tấm hình phụ" nằm ở đúng ô `sub` này. Đo hai file
 * `SPEC_TEMPLATE.xlsx` của VLHT và FUR thì chúng giống nhau từng nhãn, lệch
 * đúng một dòng tiêu đề — nên chỗ ảnh phụ vốn đã có sẵn cho cả hai, bên nào
 * TRACKING có cột ảnh phụ thì bên ấy đổ.
 */
/**
 * Khung người làm mẫu **vẽ bằng viền** để chừa chỗ dán ảnh.
 *
 * Mẫu SPEC không gộp ô nào, nên khung ấy chỉ tồn tại dưới dạng viền. Coi viền
 * là **tường**, loang các ô trống thành vùng, rồi lấy hộp bao của từng vùng:
 * đo trên `SPEC_TEMPLATE.xlsx` ra đúng khung `C7:F15` mà anh Vinh khoanh đỏ.
 *
 * Làm vậy thì mẫu vẽ khung tới đâu ảnh lấp tới đó — không gõ toạ độ, và mẫu
 * sửa khung thì Ti-MAT theo, đúng như mọi chỗ khác của bản mô tả này.
 */
export function borderBoxes(sheet, blockStart, blockHeight, { rong = 8 } = {}) {
  const canh = sheet?.borders;
  if (!canh || !canh.size) return [];
  const o = (r, c) => canh.get(`${r}:${c}`) || null;
  const chu = (r, c) => String((sheet.rows[r] || [])[c] ?? '').trim();
  const het = blockStart + blockHeight;

  /* Hai ô cạnh nhau bị ngăn khi **bên nào** kẻ viền ở mặt chung. */
  const tuongNgang = (r, c) => !!(o(r, c)?.r || o(r, c + 1)?.l);
  const tuongDoc = (r, c) => !!(o(r, c)?.b || o(r + 1, c)?.t);

  const daTham = new Set();
  const hop = [];
  for (let r = blockStart; r < het; r += 1) {
    for (let c = 0; c < rong; c += 1) {
      const key = `${r}:${c}`;
      if (daTham.has(key) || chu(r, c)) continue;
      /* Loang một vùng trống, dừng ở tường và ở ô có chữ. */
      const hang = [[r, c]];
      daTham.add(key);
      let t = r;
      let d = r;
      let tr = c;
      let ph = c;
      while (hang.length) {
        const [y, x] = hang.pop();
        t = Math.min(t, y); d = Math.max(d, y); tr = Math.min(tr, x); ph = Math.max(ph, x);
        const di = [
          [y, x - 1, x - 1 >= 0 && !tuongNgang(y, x - 1)],
          [y, x + 1, x + 1 < rong && !tuongNgang(y, x)],
          [y - 1, x, y - 1 >= blockStart && !tuongDoc(y - 1, x)],
          [y + 1, x, y + 1 < het && !tuongDoc(y, x)],
        ];
        di.forEach(([ny, nx, duoc]) => {
          if (!duoc) return;
          const k = `${ny}:${nx}`;
          if (daTham.has(k) || chu(ny, nx)) return;
          daTham.add(k);
          hang.push([ny, nx]);
        });
      }
      /*
       * Hộp bao của một vùng loang không phải hình chữ nhật có thể ôm cả ô chữ.
       * Trên mẫu thật vùng này hình chữ L: `C6:D6` trống nhưng `E6` là "MÃ SỐ", `F6`
       * là mã vật liệu. Lấy nguyên hộp bao thì ảnh che mất mã — bỏ dòng mép có chữ.
       */
      const coChu = (y) => {
        for (let x = tr; x <= ph; x += 1) if (chu(y, x)) return true;
        return false;
      };
      while (t < d && coChu(t)) t += 1;
      while (d > t && coChu(d)) d -= 1;
      const so = (d - t + 1) * (ph - tr + 1);
      if (so >= 4) hop.push({ top: t, left: tr, bottom: d, right: ph, cells: so, offset: t - blockStart });
    }
  }
  return hop.sort((a, b) => b.cells - a.cells);
}

export const IMAGE_SLOTS = [
  { slot: 'main', from: 'image', label: 'Hình chính' },
  { slot: 'sub', from: 'image2', label: 'Hình phụ' },
  { slot: 'note', from: 'note', label: 'Hình hoặc chữ ghi chú' },
];
const MAIN_DU_PHONG = { offset: 3, col: 1 };

/**
 * Ba chỗ neo ảnh của một mẫu: chỗ nào suy từ nhãn, chỗ nào còn phải đoán.
 */
export function imageAnchors(template) {
  const note = template.fields.find((f) => f.key === 'note');
  const an = new Set(template.hiddenOffsets || []);
  const out = [];
  /*
   * Chỗ dán ảnh chính: **khung lớn nhất mẫu vẽ bằng viền** (user 20/10 chọn
   * "đo theo viền"). Trên mẫu thật là `C7:F15`. Trước đây đây là toạ độ dự
   * phòng chép từ macro (`B8`) — hẹp hơn khung thật một cột và lệch hai dòng,
   * nên ảnh không lấp đúng ô người làm mẫu chừa ra.
   */
  const khung = (template.boxes || [])[0];
  out.push(khung
    ? {
      slot: 'main',
      from: 'image',
      offset: khung.offset,
      col: khung.left,
      box: {
        rows: khung.bottom - khung.top + 1,
        cols: khung.right - khung.left + 1,
      },
      doc: 'khung viền của mẫu',
    }
    : { slot: 'main', from: 'image', ...MAIN_DU_PHONG, doc: 'mặc định' });
  if (note) {
    out.push({ slot: 'sub', from: 'image2', offset: note.offset - 1, col: note.valueCol, doc: 'nhãn' });
    out.push({ slot: 'note', from: 'note', offset: note.offset, col: note.valueCol, doc: 'nhãn' });
  }
  return out.map((a) => ({ ...a, hidden: an.has(a.offset) }));
}

/**
 * Mẫu này đang là bộ nào — VLHT hay FUR?
 *
 * Hai mẫu giống nhau từng nhãn; khác biệt duy nhất là **dòng đổ ảnh phụ bị
 * ẩn** ở VLHT và để hiện ở FUR. Nên cờ ẩn chính là chữ ký của bộ. Đây là
 * **đề nghị**, không phải phán quyết: người dùng chốt lại khi xuất, vì mẫu là
 * thứ họ tự sửa.
 */
export function guessKieu(template) {
  const sub = imageAnchors(template).find((a) => a.slot === 'sub');
  if (!sub) return { kieu: 'vlht', why: 'mẫu không có chỗ đổ ảnh phụ' };
  return sub.hidden
    ? { kieu: 'vlht', why: 'dòng đổ ảnh phụ trong mẫu đang bị ẩn' }
    : { kieu: 'fur', why: 'dòng đổ ảnh phụ trong mẫu đang để hiện' };
}

/**
 * Đo neo ảnh **thật** trên một sheet nhóm đã xuất.
 *
 * Ảnh là hình nổi, neo theo hình học chứ không theo ô, nên cùng một chỗ đổ có
 * thể lệch một dòng giữa vật liệu này và vật liệu kia. Vì vậy lấy **mốt** —
 * khoảng lệch xuất hiện nhiều nhất — chứ không lấy cái đầu tiên gặp.
 */
export function measureImageAnchors(sheet, template, height = null) {
  const { starts, height: cao } = measureBlockHeight(sheet, template);
  const step = height || cao;
  if (!starts.length) return [];
  const theo = new Map();
  (sheet.images || []).forEach((image) => {
    const start = starts.filter((s) => image.row >= s).pop();
    if (start === undefined || image.row >= start + step) return;
    const key = `${image.row - start}.${image.col}`;
    theo.set(key, (theo.get(key) || 0) + 1);
  });
  return [...theo.entries()]
    .map(([key, n]) => ({ offset: Number(key.split('.')[0]), col: Number(key.split('.')[1]), n }))
    .sort((a, b) => b.n - a.n || a.offset - b.offset);
}

/* Nhãn đầu trang, nằm **trên** khối và chỉ điền một lần cho mỗi sheet. */
const HEAD_LABELS = [
  { key: 'project', match: ['du an', 'project'] },
  { key: 'id', match: ['id'] },
  { key: 'issued', match: ['phat hanh', 'ngay phat hanh', 'issued'] },
  { key: 'revision', match: ['phien ban', 'revision', 'rev'] },
];

const clean = (value) => normalize(String(value ?? '')).replace(/[:：]\s*$/, '').replace(/\s+/g, ' ').trim();

/*
 * Nhãn là **nhãn**, không phải câu.
 *
 * Tiêu đề "ĐẶC ĐIỂM KỸ THUẬT VẬT LIỆU HOÀN THIỆN" ở dòng 1 chứa đúng chữ
 * "hoàn thiện", nên luật khớp theo chuỗi con nhận nó là nhãn Hoàn thiện và kéo
 * dòng mở khối về tận dòng 1 — lệch mọi offset đi 4. Một nhãn trong mẫu dài
 * nhất là "THÔNG SỐ KỸ THUẬT" (17 ký tự), nên chặn ở 24 là rộng rãi mà vẫn loại
 * được câu tiêu đề.
 */
const NHAN_DAI_NHAT = 24;

/* Nhãn nào khớp ô này — cụm dài hơn thắng, để "ma so" không ăn mất "so hieu". */
function labelOf(text, table) {
  const value = clean(text);
  if (!value || value.length > NHAN_DAI_NHAT) return null;
  let best = null;
  table.forEach((item) => {
    item.match.forEach((needle) => {
      const key = normalize(needle);
      if (!key || !value.includes(key)) return;
      if (!best || key.length > best.score) best = { item, score: key.length };
    });
  });
  return best?.item || null;
}

/*
 * Ô nhận giá trị của một nhãn: ô có chữ **ngay sau** nhãn trên cùng dòng.
 *
 * Trong mẫu, "CHỦNG LOẠI :" ở A và giá trị vào B; "MÃ SỐ" ở E và giá trị vào F.
 * Nên cột nhận là cột liền sau cột mang nhãn, chứ không phải lúc nào cũng B.
 */
const valueColOf = (col) => col + 1;

/*
 * Ô bìa lót nhận tên dự án và mã dự án.
 *
 * Macro ghi cứng `BiaLot!B8`, `B9`; ở đây tìm theo nhãn "DỰ ÁN:" và "ID:" như
 * mọi chỗ khác. Thiếu hai ô này thì `Bia!A12 = BiaLot!B9&"-"&BiaLot!B8` ra đúng
 * một dấu gạch — bìa hồ sơ không có tên dự án.
 */
function coverCellsOf(sheet) {
  const out = [];
  (sheet?.rows || []).slice(0, 20).forEach((row, r) => {
    (row || []).forEach((cell, c) => {
      const value = clean(cell);
      const item = value && HEAD_LABELS.find((h) => ['project', 'id'].includes(h.key) && h.match.some((n) => value === normalize(n)));
      if (item) out.push({ key: item.key, row: r, col: valueColOf(c) });
    });
  });
  return out;
}

/**
 * Đọc mẫu SPEC thành một bản mô tả.
 *
 * @param {Array} sheets  các sheet của workbook mẫu
 * @param {object} [opts]
 * @param {string} [opts.blockSheet]  tên sheet mang khối mẫu
 * @returns {{blockSheet, blockStart, blockHeight, fields, head, cover, vendor, sheetsKept}}
 */
export function readSpecTemplate(sheets, { blockSheet = '' } = {}) {
  const find = (needle) => sheets.find((s) => normalize(s.name).includes(normalize(needle)));
  const block = (blockSheet ? sheets.find((s) => s.name === blockSheet) : null) || find('master_template') || find('master template');
  if (!block) throw new Error('Mẫu không có sheet khối (MASTER_TEMPLATE).');

  /* Nhãn của khối và nhãn đầu trang nằm chung một sheet; chia theo dòng. */
  const found = [];
  const head = [];
  block.rows.forEach((row, r) => {
    (row || []).forEach((cell, c) => {
      const text = String(cell ?? '').trim();
      if (!text) return;
      const inBlock = labelOf(text, BLOCK_LABELS);
      if (inBlock) { found.push({ ...inBlock, text, row: r, col: c, valueCol: valueColOf(c) }); return; }
      /* Đầu trang khớp **trọn vẹn**: "id" mà khớp chuỗi con thì ăn đủ thứ. */
      const value = clean(text);
      const inHead = HEAD_LABELS.find((item) => item.match.some((needle) => value === normalize(needle)));
      if (inHead) head.push({ key: inHead.key, text, row: r, col: c, valueCol: valueColOf(c) });
    });
  });
  if (!found.length) throw new Error('Sheet khối không có nhãn nào nhận ra được.');

  /*
   * Dòng mở khối = dòng nhãn đầu tiên **trừ một**: ngay trên nhãn đầu là dòng
   * mang tên nhóm (macro ghi `wsOut.Name` vào A của dòng ấy).
   */
  const firstLabelRow = Math.min(...found.map((f) => f.row));
  const lastLabelRow = Math.max(...found.map((f) => f.row));

  /*
   * Nhãn mẫu tự thêm mà Ti-MAT chưa có tên ("XUẤT XỨ :", "BẢO HÀNH :").
   *
   * Bảng `BLOCK_LABELS` chỉ là từ điển để gọi tên, không phải giới hạn của mẫu:
   * người làm mẫu thêm một dòng thì dòng ấy phải hiện lên bàn nối, nếu không họ
   * không có cách nào đổ dữ liệu vào đó. Khoá sinh từ chữ của nhãn nên bền qua
   * các lần sửa mẫu.
   */
  const labelCols = [...new Set(found.map((f) => f.col))];
  for (let r = firstLabelRow; r <= lastLabelRow; r += 1) {
    labelCols.forEach((c) => {
      const text = String((block.rows[r] || [])[c] ?? '').trim();
      if (!text || found.some((f) => f.row === r && f.col === c)) return;
      const value = clean(text);
      if (!value || value.length > NHAN_DAI_NHAT || /^\d/.test(value)) return;
      if (!/[:：]\s*$/.test(text) && text !== text.toUpperCase()) return;
      found.push({
        key: `x:${value}`, label: text.replace(/\s*[:：]\s*$/, ''), text, row: r, col: c, valueCol: valueColOf(c),
      });
    });
  }
  const blockStart = Math.max(0, firstLabelRow - 1);
  const headRows = head.filter((h) => h.row < blockStart);
  /* Dòng ẩn, tính theo khoảng lệch so với đầu khối — chữ ký của bộ VLHT/FUR. */
  /* Khung vẽ bằng viền, chỉ tính trong bề ngang của khối (hết cột nhận giá trị). */
  const rong = Math.max(...found.map((f) => f.valueCol)) + 1;
  const boxes = borderBoxes(block, blockStart, lastLabelRow - blockStart + 1, { rong })
    .map((h) => ({ ...h, offset: h.top - blockStart }));

  const hiddenOffsets = [...(block.hiddenRows || [])]
    .filter((r) => r >= blockStart && r <= lastLabelRow)
    .map((r) => r - blockStart)
    .sort((a, b) => a - b);

  return {
    blockSheet: block.name,
    blockStart,
    /*
     * Chiều cao mặc định: hết dòng nhãn cuối là hết khối, **không** chừa dòng
     * trống nào. Nhãn cuối của mẫu là `GHI CHÚ` ở dòng 18, khối mở ở dòng 5 →
     * 14 dòng, đúng bằng `BLOCK_HEIGHT = BLOCK_END - BLOCK_START + 1` mà macro
     * gõ cứng. Chừa thêm một dòng là lệch khối thứ hai xuống một dòng.
     */
    blockHeight: lastLabelRow - blockStart + 1,
    hiddenOffsets,
    boxes,
    fields: found.map((f) => ({
      key: f.key,
      label: f.label,
      text: f.text,
      offset: f.row - blockStart,
      labelCol: f.col,
      valueCol: f.valueCol,
      /* Ô tự tra (`XLOOKUP` theo nhà cung cấp): không nối dây vào. */
      formula: !!block.formulas?.has(`${f.row}:${f.valueCol}`),
    })),
    head: headRows.map((h) => ({ key: h.key, text: h.text, row: h.row, valueCol: h.valueCol })),
    cover: find('bialot')?.name || find('bia')?.name || '',
    coverCells: coverCellsOf(find('bialot')),
    vendor: find('tblvendor')?.name || '',
    vendorRows: find('tblvendor')?.rows || [],
    sheetsKept: sheets.map((s) => s.name),
  };
}

/**
 * Đo chiều cao khối **thật** trên một sheet đã đổ dữ liệu.
 *
 * Mẫu chỉ có một khối nên không tự nói được khoảng cách giữa hai khối; một
 * sheet đã đổ thì nói được. Dùng để đối chiếu với file do macro xuất ra.
 */
export function measureBlockHeight(sheet, template) {
  const first = template.fields.find((f) => f.key === 'kind') || template.fields[0];
  const starts = [];
  (sheet.rows || []).forEach((row, r) => {
    const hit = labelOf(String((row || [])[first.labelCol] ?? ''), BLOCK_LABELS);
    if (hit && hit.key === first.key) starts.push(r - first.offset);
  });
  if (starts.length < 2) return { height: template.blockHeight, starts };
  const steps = starts.slice(1).map((v, i) => v - starts[i]);
  const height = steps.sort((a, b) => steps.filter((x) => x === a).length - steps.filter((x) => x === b).length).pop();
  return { height, starts };
}

/**
 * Đọc **ngược** một sheet nhóm đã đổ dữ liệu thành danh sách vật liệu.
 *
 * Đây là phép thử trung thực nhất cho bản mô tả mẫu: nếu đọc ngược một file do
 * chính macro xuất ra mà ra đúng từng ô, thì bản mô tả ấy hiểu đúng cái mẫu.
 */
export function readGroupSheet(sheet, template, height = null) {
  const step = height || measureBlockHeight(sheet, template).height;
  const { starts } = measureBlockHeight(sheet, template);
  return starts.map((start) => {
    const item = { blockStart: start, group: String((sheet.rows[start] || [])[0] ?? '').trim() };
    template.fields.forEach((field) => {
      const row = sheet.rows[start + field.offset] || [];
      const value = String(row[field.valueCol] ?? '').trim();
      if (value) item[field.key] = value;
    });
    return item;
  }).filter((item) => Object.keys(item).length > 2 && step);
}
