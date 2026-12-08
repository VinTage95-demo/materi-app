import { normalize } from './tracking.js';
import { guessHeaderRow } from './xlsx.js';
import { imageAnchors, guessKieu } from './specTemplate.js';

/*
 * Hai bộ SPEC, khác nhau đúng một chỗ đổ ảnh.
 *
 * VLHT không đổ ảnh phụ; FUR có. Mẫu tự khai bằng cờ ẩn dòng, nhưng **người
 * dùng mới là người chốt** — mẫu là thứ họ tự sửa, và cùng một mẫu có thể dùng
 * cho cả hai bộ. Nên `guessKieu` chỉ đề nghị, còn `kieu` truyền vào thì thắng.
 */
export const KIEU = {
  vlht: { ten: 'VLHT — vật liệu hoàn thiện', slots: ['main', 'note'], bo: 'ảnh phụ' },
  fur: { ten: 'FUR — nội thất', slots: ['main', 'sub', 'note'], bo: '' },
};

/*
 * Từ sheet TRACKING ra **bản kế hoạch đổ dữ liệu** cho mẫu SPEC.
 *
 * Macro `SUBMIT_SPEC` gọi tên cột bằng chữ cái: `wsSrc.Cells(srcRow, "C")`.
 * Ở đây gọi bằng **tiêu đề** — cùng một nguyên tắc với phần còn lại của Ti-MAT,
 * và chính nó làm cho khác biệt VLHT ↔ FUR tan biến: hai bên chỉ khác đúng một
 * dòng, cột `I` "Images 2 Hình Ảnh Mẫu" (ảnh phụ). Bên nào có cột ấy thì có
 * ảnh phụ, bên nào không thì thôi — không cần hai nhánh mã.
 *
 * Bản kế hoạch là **dữ liệu**, không phải hành động: nói rõ sẽ ghi gì vào ô
 * nào, sheet nào. Nhờ vậy xem trước được, so được với file do macro xuất ra,
 * và đem đi kiểm được mà không cần dựng một file Excel nào.
 */

/* Cột của TRACKING, gọi theo tiêu đề. Cụm dài hơn thắng. */
export const TRACKING_COLUMNS = [
  { key: 'no', match: ['so tt', 'no.'] },
  { key: 'code', match: ['code ma vl', 'ma vat lieu', 'ma vl', 'code'] },
  { key: 'kind', match: ['description mo ta', 'description', 'mo ta'] },
  { key: 'finish', match: ['hoan thien', 'finish'] },
  /*
   * Cùng một cột E, hai dự án gọi hai tên: master VLHT ghi "Thông tin kỹ
   * thuật", file `8205_CCTM1` ghi "Kích thước". Macro không quan tâm — nó lấy
   * cột E đổ vào dòng KÍCH THƯỚC. Nên tách hai vai, rồi ghép lại ở `DEFAULT_PAIRS`.
   */
  { key: 'size', match: ['kich thuoc', 'quy cach', 'dimension'] },
  { key: 'technical', match: ['thong tin ky thuat', 'thong so ky thuat'] },
  { key: 'model', match: ["supplier's code proposal", 'supplier code', 'ma de xuat'] },
  { key: 'supplier', match: ["supplier's proposal ncc", 'supplier proposal', 'ncc'] },
  { key: 'image', match: ['images hinh anh mau', 'hinh anh mau'] },
  { key: 'image2', match: ['images 2 hinh anh mau', 'images 2', 'hinh anh 2'] },
  /* Cột J cũng hai tên: "Note" ở master, "Images 3 Hình Ảnh Mẫu" ở dự án. */
  { key: 'note', match: ['note', 'images 3 hinh anh mau', 'images 3', 'hinh anh 3'] },
  { key: 'area', match: ['khu vuc', 'tang'] },
];

/*
 * Nối trường của TRACKING vào nhãn của khối SPEC.
 *
 * Đây là **bản mặc định đọc từ macro**, không phải luật bất di bất dịch: macro
 * đổ cột E ("Thông tin kỹ thuật") vào dòng nhãn KÍCH THƯỚC, còn dòng THÔNG SỐ
 * KỸ THUẬT của khối thì không ai điền. Giữ nguyên để ra đúng file như cũ, và
 * để ngay đây thành một bảng sửa được chứ không chôn trong mã.
 */
export const DEFAULT_PAIRS = [
  { from: 'code', to: 'code' },
  { from: 'kind', to: 'kind' },
  { from: 'model', to: 'model' },
  /* Cột E, bên nào gọi tên nào cũng về dòng KÍCH THƯỚC; bên có trước thắng. */
  { from: ['size', 'technical'], to: 'size' },
  { from: 'finish', to: 'finish' },
  { from: 'supplier', to: 'supplier' },
];

const clean = (value) => normalize(String(value ?? '')).replace(/\s+/g, ' ').trim();

function bestColumn(text, table) {
  const value = clean(text);
  if (!value) return null;
  let best = null;
  table.forEach((item) => {
    item.match.forEach((needle) => {
      const key = normalize(needle);
      if (!key || !value.includes(key)) return;
      if (!best || key.length > best.score) best = { key: item.key, score: key.length };
    });
  });
  return best?.key || null;
}

/*
 * Ô "nhiễu" trong vùng tiêu đề: không phải tên cột.
 *
 * Bảng Excel đặt sẵn `Column1…Column28` ở dòng ngay trên dữ liệu; dòng thống kê
 * chen giữa mang số đếm (`27`, `102`); công thức hỏng ra `#REF!`.
 */
export const isHeaderNoise = (value) => {
  const text = String(value ?? '').trim();
  return !text || /^column\s*\d*$/i.test(text) || /^#[a-z/0]+[!?]?$/i.test(text) || /^\d+([.,]\d+)?$/.test(text);
};

/*
 * Dòng dữ liệu đầu tiên: dòng có mã thật đầu tiên, lùi qua các dòng nhóm liền
 * trên nó. Không gõ cứng "tiêu đề + 4": đó là đúng hình của master VLHT, còn
 * Tracking một dòng tiêu đề thì sẽ nuốt mất bốn vật liệu đầu.
 */
function firstDataRow(rows, head, codeCol) {
  if (codeCol === undefined) return null;
  const nhom = (r) => !isHeaderNoise(rows[r]?.[0]) && !String(rows[r]?.[codeCol] ?? '').trim();
  const het = Math.min(rows.length, head + 40);
  for (let r = head + 1; r < het; r += 1) {
    if (isHeaderNoise(rows[r]?.[codeCol])) continue;
    let from = r;
    while (from - 1 > head && nhom(from - 1)) from -= 1;
    return from;
  }
  return null;
}

/**
 * Đọc hình dạng sheet TRACKING: tiêu đề ở đâu, cột nào vai gì, dữ liệu từ dòng nào.
 *
 * Tiêu đề của TRACKING nằm **hai dòng**: dòng trên ghi nhóm cột ("HÌNH ẢNH",
 * "TẦNG"), dòng dưới ghi tên thật ("Images 2 Hình Ảnh Mẫu"). Ghép cả hai rồi
 * mới khớp, nếu không "HÌNH ẢNH" ba cột liền nhau sẽ không phân biệt được.
 */
export function readTrackingShape(sheet, { headerRow = null, dataFrom = null } = {}) {
  const rows = sheet.rows || [];
  /* Dòng tiêu đề = dòng có ô nào chứa "code" hoặc "mã vl"; không có thì đoán. */
  let head = headerRow;
  if (head === null) {
    for (let r = 0; r < Math.min(rows.length, 30); r += 1) {
      if ((rows[r] || []).some((cell) => /code|ma vl|ma vat lieu/.test(clean(cell)))) { head = r; break; }
    }
  }
  if (head === null && rows.length) head = guessHeaderRow(rows);
  if (head === null || head < 0 || !rows.length) throw new Error('TRACKING không có dòng tiêu đề nào nhận ra được.');

  /* `reduce` chứ không `Math.max(...map)`: mảng dòng có thể thưa, mà `map` nhảy
     qua lỗ nên spread ra `undefined` và chiều rộng thành `NaN`. */
  const wide = rows.slice(0, head + 3).reduce((n, r) => Math.max(n, (r || []).length), 0);
  const doRoles = (hang) => {
    const out = {};
    for (let c = 0; c < wide; c += 1) {
      const ghep = hang.map((r) => rows[r]?.[c]).filter((v) => !isHeaderNoise(v)).map((v) => String(v).trim()).join(' ');
      const key = bestColumn(ghep, TRACKING_COLUMNS);
      if (key && out[key] === undefined) out[key] = c;
    }
    return out;
  };
  /* Tiêu đề hai dòng thì dòng dưới mang tên thật; một dòng thì dòng dưới là dữ liệu. */
  const thu = doRoles([head, head + 1]);
  const tu = dataFrom ?? firstDataRow(rows, head, thu.code);
  const motDong = tu !== null && tu <= head + 1;
  const columns = motDong ? doRoles([head]) : thu;

  /*
   * Dòng tiêu đề vị trí: dòng ngay dưới cặp tiêu đề, mang tên từng phòng.
   * Macro đọc cứng dòng 10 và cột 12 trở đi; ở đây lấy theo cột `area`.
   *
   * Cột vị trí là những cột **cùng băng-rôn** với cột khu vực. Đi hết hàng như
   * trước thì `ĐỢT 1/2/3` (băng-rôn "SỐ LẦN TRÌNH") cũng thành phòng, và một chữ
   * X đánh dấu đợt trình sẽ thành tên phòng trong hồ sơ.
   */
  const positionRow = head + 2;
  const positions = [];
  /* Cả dải cột vị trí, kể cả cột chưa đặt tên: chúng không phải trường dữ liệu riêng. */
  const positionBand = [];
  if (!motDong && columns.area !== undefined) {
    const bangRon = clean(rows[head]?.[columns.area]);
    for (let c = columns.area + 1; c < wide; c += 1) {
      if (bangRon && clean(rows[head]?.[c]) !== bangRon) continue;
      if (!bangRon && c >= (rows[positionRow] || []).length) continue;
      positionBand.push(c);
      const name = String(rows[positionRow]?.[c] ?? '').trim();
      if (name && !/^column\s*\d*$/i.test(name)) positions.push({ col: c, name });
    }
  }

  return {
    headerRow: head, columns, positionRow, positions, positionBand, dataFrom: tu ?? positionRow + 2,
  };
}

/**
 * Vị trí của một vật liệu: tên khu + mọi cột đánh dấu "X".
 *
 * `KHU VỰC_PHÒNG 1, PHÒNG 2` — chỉ vị trí đầu mới gắn tên khu, đúng như macro.
 */
export function positionsOf(row, shape) {
  const area = shape.columns.area !== undefined ? String(row[shape.columns.area] ?? '').trim() : '';
  if (!shape.positions.length) return area;
  const hit = shape.positions
    .filter((p) => String(row[p.col] ?? '').trim().toUpperCase() === 'X')
    .map((p) => p.name);
  if (!hit.length) return '';
  const [first, ...rest] = hit;
  return [area ? `${area}_${first}` : first, ...rest].join(', ');
}

/** `REV` cắt từ một ô bất kỳ; không thấy thì `REV00` — y như macro. */
export function revisionOf(text) {
  const at = String(text ?? '').search(/REV/i);
  return at >= 0 ? String(text).slice(at).trim() : 'REV00';
}

/*
 * Tên sheet Excel: bỏ ký tự cấm, cắt 31 ký tự, và không được trùng.
 *
 * **Không gộp dấu cách.** Tên nhóm thật có chỗ hai dấu cách liền —
 * `SƠN NƯỚC  (EP)`, `MDF PHỦ MELAMINE  (ML)`, `KIM LOẠI  (MT)` — gộp lại là ra
 * một tên sheet khác, và file SPEC cũ sẽ không nhận ra nhóm của chính nó.
 */
export function sheetName(raw, taken = new Set()) {
  const base = String(raw ?? '').replace(/[\r\n\t]+/g, ' ').replace(/[\\/?*[\]:]/g, ' ').trim()
    .slice(0, 31).trimEnd() || 'NHOM';
  if (!taken.has(base)) { taken.add(base); return base; }
  for (let n = 2; n < 1000; n += 1) {
    const thu = `${base.slice(0, 31 - String(n).length - 1)} ${n}`;
    if (!taken.has(thu)) { taken.add(thu); return thu; }
  }
  return base;
}

/** Nguồn đặc biệt của một ô: "các vị trí đánh dấu X", không phải một cột. */
export const MARKS = 'marks';

/*
 * Mapping mặc định, dựng từ vai của cột. Bàn nối truyền `map` riêng thì hàm này
 * không chạy, nhưng hai đường đi chung một thân `buildSpecPlan`: không có nhánh
 * "xuất theo bàn" lệch với nhánh "xuất mặc định".
 */
export function mapFromShape(hinh, pairs = DEFAULT_PAIRS) {
  const c = hinh.columns;
  const noiCap = pairs.flatMap(({ from, to }) => {
    const ten = [from].flat().find((k) => c[k] !== undefined);
    return ten === undefined ? [] : [{ cols: [c[ten]], to, from: ten }];
  });
  return {
    codeCol: c.code,
    groupCol: null,
    pairs: [...noiCap, { cols: [MARKS], to: 'position', from: 'vị trí' }],
    image: { main: c.image, sub: c.image2, note: c.note },
  };
}

/**
 * Dựng bản kế hoạch: mỗi nhóm một sheet, mỗi vật liệu một khối.
 *
 * Luật chia dòng lấy nguyên của macro: **cột A có chữ mà cột mã trống** là dòng
 * nhóm; **cột mã có chữ** là dòng vật liệu. Vật liệu đứng trước nhóm đầu tiên
 * thì bị bỏ — macro cũng bỏ, vì chưa có sheet nào để đổ vào.
 */
export function buildSpecPlan({
  sheet, template, shape = null, pairs = DEFAULT_PAIRS, map = null, project = {}, blockHeight = null,
  kieu = null,
}) {
  const hinh = shape || readTrackingShape(sheet);
  const noi = map || mapFromShape(hinh, pairs);
  const rows = sheet.rows || [];
  /*
   * Chiều cao khối là con số **duy nhất** mẫu không tự nói được: mẫu chỉ có một
   * khối nên không có khoảng cách nào để đo. Macro hiện tại nói 14; file SPEC
   * anh Vinh đã xuất đo ra 13. Nên nhận từ ngoài, còn không thì lấy số mẫu đoán
   * — và nói rõ mình đang lấy ở đâu, qua `plan.blockHeight`.
   */
  const cao = blockHeight || template.blockHeight;
  const codeCol = noi.codeCol ?? hinh.columns.code;
  if (codeCol === undefined) throw new Error('TRACKING không có cột mã vật liệu.');

  const fieldAt = (key) => template.fields.find((f) => f.key === key) || null;
  const deNghi = guessKieu(template);
  const chonKieu = KIEU[kieu] ? kieu : deNghi.kieu;
  const choMo = new Set(KIEU[chonKieu].slots);
  const neoAnh = imageAnchors(template).filter((neo) => choMo.has(neo.slot));
  /*
   * Ô nào của TRACKING thật sự có hình, và hình ấy thuộc loại nào.
   *
   * Hai loại hình nằm lẫn trong cùng một sheet, và đây là chỗ macro thua:
   *   - **hình nổi** — `For Each shp In wsSrc.Shapes` thấy được;
   *   - **hình trong ô** (`inCell`, "Place in Cell" của Excel mới) — không nằm
   *     trong `Shapes`, nên macro **không thấy**.
   * Đo trên `8205_CCTM1.xlsm`: cột H có 86 hình nổi, cột I có 102 hình trong ô.
   * File SPEC macro xuất ra đúng 86 hình — toàn bộ 102 tấm hình phụ bị bỏ, im
   * lặng. Ti-MAT đọc được cả hai, nên chỗ "FUR thêm một tấm hình phụ" từ đây
   * mới thật sự chạy.
   */
  const coAnh = new Map((sheet.images || []).map((image) => [`${image.row}.${image.col}`, image]));
  const taken = new Set(template.sheetsKept || []);
  const groups = [];
  let cur = null;
  const boQua = [];
  /* Nhóm theo cột (khi người dùng nối cột vào "Tên nhóm"): cùng giá trị, cùng sheet. */
  const theoCot = new Map();

  for (let r = hinh.dataFrom; r < rows.length; r += 1) {
    const row = rows[r] || [];
    const a = String(row[0] ?? '').trim();
    const code = String(row[codeCol] ?? '').trim();

    if (noi.groupCol === null || noi.groupCol === undefined) {
      if (a && !code) {
        cur = { source: r, title: a, name: sheetName(a, taken), items: [] };
        groups.push(cur);
        continue;
      }
    } else if (code) {
      const ten = String(row[noi.groupCol] ?? '').trim() || 'CHƯA PHÂN NHÓM';
      if (!theoCot.has(ten)) {
        theoCot.set(ten, { source: r, title: ten, name: sheetName(ten, taken), items: [] });
        groups.push(theoCot.get(ten));
      }
      cur = theoCot.get(ten);
    }
    if (!code) continue;
    if (!cur) { boQua.push({ row: r, code, why: 'chưa có dòng nhóm nào phía trên' }); continue; }

    const index = cur.items.length;
    const base = template.blockStart + index * cao;
    const writes = [{ row: base, col: 0, value: cur.name, from: 'tên nhóm' }];
    noi.pairs.forEach(({ cols, to, from }) => {
      const field = fieldAt(to);
      if (!field) return;
      /* Nhiều cột vào một ô thì mỗi cột một dòng, theo đúng thứ tự người dùng nối. */
      const parts = cols.map((c) => (c === MARKS ? positionsOf(row, hinh) : row[c]))
        .filter((v) => v !== undefined && v !== null && String(v).trim() !== '');
      if (!parts.length) return;
      const value = parts.length === 1 ? parts[0] : parts.join('\n');
      writes.push({ row: base + field.offset, col: field.valueCol, value, from, to, label: field.label });
    });
    /*
     * Một chỗ ảnh chỉ mở khi **cả hai bên đều có**: TRACKING có cột nguồn, và
     * mẫu có chỗ neo. Thiếu bên nào thì bỏ qua chỗ ấy, mọi chỗ khác không đổi —
     * đó là chỗ VLHT và FUR dùng chung một đường mà không cần hai nhánh mã.
     */
    const images = neoAnh
      .filter((neo) => noi.image[neo.slot] !== undefined)
      .filter((neo) => coAnh.has(`${r}.${noi.image[neo.slot]}`))
      .map((neo) => {
        const anh = coAnh.get(`${r}.${noi.image[neo.slot]}`);
        return {
          slot: neo.slot,
          sourceRow: r,
          sourceCol: noi.image[neo.slot],
          row: base + neo.offset,
          col: neo.col,
          doc: neo.doc,
          box: neo.box || null,
          kind: anh.inCell ? 'trong ô' : 'nổi',
          name: anh.name || '',
        };
      });

    /*
     * Cột `Note` của TRACKING đổ được **hai thứ** vào cùng một ô: hình, hoặc
     * chữ. Có hình thì chữ nhường chỗ — macro `InsertImage` cũng xử đúng vậy.
     */
    const oGhiChu = fieldAt('note');
    const colGhiChu = noi.image.note;
    const clears = [];
    if (oGhiChu && colGhiChu !== undefined) {
      const o = { row: base + oGhiChu.offset, col: oGhiChu.valueCol };
      const chu = row[colGhiChu];
      if (images.some((i) => i.slot === 'note')) clears.push(o);
      else if (chu !== undefined && chu !== null && String(chu).trim() !== '') {
        writes.push({ ...o, value: chu, from: 'note', to: 'note', label: oGhiChu.label });
      } else clears.push(o);
    }

    cur.items.push({ source: r, code, index, blockStart: base, writes, clears, images });
  }

  const head = [];
  const headValue = { project: project.name ?? '', id: project.id ?? '', issued: project.issued ?? '', revision: project.revision ?? '' };
  (template.head || []).forEach((h) => {
    if (headValue[h.key] === undefined || headValue[h.key] === '') return;
    head.push({ row: h.row, col: h.valueCol, key: h.key, value: headValue[h.key] });
  });

  return {
    groups,
    head,
    kieu: chonKieu,
    kieuFrom: KIEU[kieu] ? 'người dùng chọn' : `mẫu tự khai (${deNghi.why})`,
    kieuDeNghi: deNghi,
    /* Chỗ neo nào bị bỏ vì kiểu đang chọn — để màn hình nói ra, không im lặng. */
    slotsBo: imageAnchors(template).filter((neo) => !choMo.has(neo.slot)).map((neo) => neo.slot),
    blockHeight: cao,
    heightFrom: blockHeight ? 'khai từ ngoài' : 'mẫu đoán',
    skipped: boQua,
    items: groups.reduce((n, g) => n + g.items.length, 0),
    shape: hinh,
    /* Ô đầu trang lại ghi ở bìa lót — xem `coverCellsOf`. */
    cover: (template.coverCells || [])
      .filter((c) => headValue[c.key] !== undefined && headValue[c.key] !== '')
      .map((c) => ({ ...c, sheet: template.cover, value: headValue[c.key] })),
  };
}
