import { normalize } from './tracking.js';
import { imageAnchors } from './specTemplate.js';
import {
  readTrackingShape, positionsOf, revisionOf, isHeaderNoise, MARKS,
} from './specPlan.js';

/*
 * Bàn nối Excel A → Excel B: **ai đổ về đâu** là dữ liệu của người dùng.
 *
 * Trước đây việc này chôn trong mã: `TRACKING_COLUMNS` đoán vai từng cột,
 * `DEFAULT_PAIRS` nối vai vào nhãn, người dùng chỉ được xem. Tiêu đề khác đi một
 * chữ là đổ trống hoặc đổ sai, mà không có chỗ nào để sửa. Còn dây nối ở tab
 * Mapping thì **không đi tới file SPEC** — bộ đổ không hề đọc chúng.
 *
 * Ở đây ba việc tách bạch, cả ba đều là hàm thuần để kiểm được không cần giao diện:
 *
 *   readSourceFields  đọc Excel A ra danh sách trường: tiêu đề nhiều dòng, nhiễu
 *                     `ColumnN`, cột ảnh, ma trận X, ô thông tin dự án.
 *   readTargetFields  đọc Excel B ra danh sách ô đích, theo đúng chữ in trên mẫu.
 *   autoLinks         chỉ là **gợi ý ban đầu**; dây đã lưu luôn thắng.
 *
 * Dây lưu bằng **chữ của tiêu đề**, không bằng số cột: REV mới chèn thêm một cột
 * thì dây vẫn đúng; tiêu đề đổi tên thì dây thành "mồ côi" và hiện ra, chứ không
 * âm thầm trỏ sang cột bên cạnh.
 */

const chu = (value) => normalize(String(value ?? '')).replace(/\s+/g, ' ').trim();
const text = (value) => String(value ?? '').trim();
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
export const columnName = (index) => {
  let n = index + 1;
  let out = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    out = LETTERS[r] + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
};

export const TODAY = 'auto:hom-nay';
export const REVISION = 'auto:phien-ban';
export const GROUP_ROWS = 'auto:dong-nhom';
export const POSITIONS = 'auto:vi-tri';

const yymmdd = (d) => `${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;

/** Chữ của cột, trên xuống: dòng dưới cụ thể hơn nên là tên; dòng trên là băng-rôn. */
function headerText(rows, head, dataFrom, col) {
  const dong = [];
  for (let r = head; r < dataFrom; r += 1) {
    const v = rows[r]?.[col];
    if (isHeaderNoise(v)) continue;
    const t = text(v).replace(/\s+/g, ' ');
    if (!dong.includes(t)) dong.push(t);
  }
  if (!dong.length) return { label: '', banner: '' };
  return dong.length === 1 ? { label: dong[0], banner: '' } : { label: dong[dong.length - 1], banner: dong[0] };
}

/**
 * Đọc Excel A thành danh sách trường nối được.
 *
 * @param {object} sheet  sheet từ `readWorkbook`
 * @param {object} [opts] `headerRow`, `dataFrom` khi người dùng chỉnh tay
 */
export function readSourceFields(sheet, { headerRow = null, dataFrom = null, now = new Date() } = {}) {
  const rows = sheet.rows || [];
  const shape = readTrackingShape(sheet, { headerRow, dataFrom });
  const head = shape.headerRow;
  const from = shape.dataFrom;
  const codeCol = shape.columns.code;

  /* Dòng vật liệu: có mã thật. Chưa nhận ra cột mã thì mọi dòng có chữ đều tính. */
  const itemRows = [];
  let groupRows = 0;
  for (let r = from; r < rows.length; r += 1) {
    const row = rows[r] || [];
    if (codeCol === undefined) {
      if (row.some((v) => text(v))) itemRows.push(r);
      continue;
    }
    const code = text(row[codeCol]);
    if (code) itemRows.push(r);
    else if (text(row[0])) groupRows += 1;
  }

  const anhTheoCot = new Map();
  (sheet.images || []).forEach((image) => {
    if (image.row >= from) anhTheoCot.set(image.col, (anhTheoCot.get(image.col) || 0) + 1);
  });

  const wide = Math.max(
    rows.slice(head, from + 5).reduce((n, r) => Math.max(n, (r || []).length), 0),
    ...[...anhTheoCot.keys()].map((c) => c + 1),
    0,
  );
  const markCols = new Set(shape.positionBand);
  const coTen = new Set(shape.positions.map((p) => p.col));
  const daDung = new Map();
  const fields = [];

  for (let c = 0; c < wide; c += 1) {
    if (markCols.has(c)) continue;
    const { label, banner } = headerText(rows, head, from, c);
    let filled = 0;
    let sample = '';
    itemRows.forEach((r) => {
      const v = text(rows[r]?.[c]);
      if (!v) return;
      filled += 1;
      if (!sample) sample = v;
    });
    const images = anhTheoCot.get(c) || 0;
    if (!label && !filled && !images) continue;

    const ten = label || `Cột ${columnName(c)}`;
    const goc = chu(ten);
    const lan = (daDung.get(goc) || 0) + 1;
    daDung.set(goc, lan);
    const laCotAnh = /\bimages?\b|hinh anh/.test(chu(`${banner} ${label}`));
    let kind = 'text';
    if (images && filled) kind = 'both';
    else if (images || (laCotAnh && !filled)) kind = 'image';

    fields.push({
      key: `c:${goc}${lan > 1 ? `#${lan}` : ''}`,
      col: c,
      letter: columnName(c),
      label: ten,
      banner,
      kind,
      filled,
      images,
      sample,
    });
  }

  /* Ma trận X gộp thành **một** trường: 12 cột "ROOM 1" không phải 12 trường. */
  let xKhongTen = 0;
  if (shape.positions.length || shape.columns.area !== undefined) {
    let filled = 0;
    let sample = '';
    itemRows.forEach((r) => {
      const v = positionsOf(rows[r] || [], shape);
      shape.positionBand.forEach((c) => {
        if (!coTen.has(c) && text(rows[r]?.[c]).toUpperCase() === 'X') xKhongTen += 1;
      });
      if (!v) return;
      filled += 1;
      if (!sample) sample = v;
    });
    fields.push({
      key: POSITIONS,
      col: null,
      letter: '',
      label: shape.positions.length ? 'Vị trí (khu vực + cột đánh X)' : 'Khu vực',
      banner: '',
      kind: 'marks',
      filled,
      images: 0,
      sample,
      hint: `${shape.positions.length} cột vị trí`,
    });
  }

  /* Ô thông tin dự án phía trên bảng: nhãn ở dòng trên, giá trị ở dòng dưới. */
  const cells = [];
  for (let r = 0; r + 1 < head; r += 1) {
    (rows[r] || []).forEach((v, c) => {
      const nhan = text(v);
      const gia = text(rows[r + 1]?.[c]);
      if (!nhan || !gia || isHeaderNoise(nhan)) return;
      cells.push({
        key: `o:${chu(nhan)}`, col: c, row: r + 1, letter: columnName(c), label: nhan, kind: 'cell', value: gia, sample: gia, filled: 1, images: 0,
      });
    });
  }

  let rev = '';
  for (let r = 0; r < from && !rev; r += 1) {
    (rows[r] || []).forEach((v) => { if (!rev && /\brev\s*\.?\s*\d+/i.test(text(v))) rev = revisionOf(v); });
  }
  const autos = [
    {
      key: TODAY, label: 'Hôm nay (yymmdd)', kind: 'auto', value: yymmdd(now), sample: yymmdd(now), filled: 1, images: 0,
    },
    {
      key: REVISION, label: 'Phiên bản (chữ REV trong file)', kind: 'auto', value: rev || 'REV00', sample: rev || 'REV00', filled: 1, images: 0,
    },
  ];
  const groupField = {
    key: GROUP_ROWS, col: null, label: 'Dòng nhóm (cột A có chữ, cột mã trống)', kind: 'group', filled: groupRows, images: 0, sample: groupRows ? `${groupRows} nhóm` : '',
  };

  return {
    sheetName: sheet.name,
    shape,
    headerRow: head,
    dataFrom: from,
    itemCount: itemRows.length,
    groupCount: groupRows,
    /* Dấu X dưới cột chưa có tên phòng: không ra được chữ nào, nên phải nói ra. */
    unnamedMarks: xKhongTen,
    itemRows,
    fields,
    cells,
    autos,
    groupField,
    all: [...fields, groupField, ...cells, ...autos],
  };
}

const CHO_ANH = { main: 'Hình chính', sub: 'Hình phụ' };

/**
 * Đọc Excel B thành danh sách ô đích, theo đúng thứ tự và đúng chữ trên mẫu.
 *
 * Ô công thức (TEL / EMAIL / WEB / LIÊN HỆ tra từ `tblVendor`) vẫn hiện, để người
 * dùng thấy chúng tồn tại, nhưng **không có cổng nối**: nối vào là đạp mất công
 * thức, và hồ sơ mất luôn đường tự điền.
 */
export function readTargetFields(template) {
  const out = [];
  const cell = (col, row) => `${columnName(col)}${row + 1}`;
  (template.head || []).forEach((h) => {
    out.push({
      key: `head:${h.key}`, label: text(h.text).replace(/\s*[:：]\s*$/, ''), kind: 'head', cell: cell(h.valueCol, h.row), section: 'Đầu trang',
    });
  });
  out.push({
    key: 'group', label: 'Tên nhóm (tên sheet)', kind: 'group', cell: `A${template.blockStart + 1}`, section: 'Khối vật liệu',
  });
  [...template.fields].sort((a, b) => a.offset - b.offset || a.valueCol - b.valueCol).forEach((f) => {
    out.push({
      key: f.key,
      label: text(f.text || f.label).replace(/\s*[:：]\s*$/, ''),
      kind: f.formula ? 'auto' : f.key === 'note' ? 'both' : 'text',
      cell: cell(f.valueCol, template.blockStart + f.offset),
      section: 'Khối vật liệu',
    });
  });
  imageAnchors(template).filter((a) => CHO_ANH[a.slot]).forEach((a) => {
    out.push({
      key: `img:${a.slot}`, label: CHO_ANH[a.slot], kind: 'image', cell: cell(a.col, template.blockStart + a.offset), section: 'Hình', hidden: !!a.hidden,
    });
  });
  return out;
}

/** Một dây có hợp lý không; không thì nói vì sao, bằng lời người dùng hiểu. */
export function canLink(source, target) {
  if (!source || !target) return { ok: false, why: 'Không tìm thấy trường.' };
  if (target.kind === 'auto') return { ok: false, why: `${target.label} là ô tự tra theo nhà cung cấp, không nối dây vào.` };
  if (target.kind === 'head') {
    return ['cell', 'auto'].includes(source.kind)
      ? { ok: true }
      : { ok: false, why: `${target.label} là ô đầu trang, chỉ nhận ô thông tin dự án.` };
  }
  if (['cell', 'auto'].includes(source.kind)) return { ok: false, why: `${source.label} là giá trị của cả hồ sơ, chỉ nối vào đầu trang.` };
  if (target.kind === 'group') return source.kind === 'image' ? { ok: false, why: 'Cột ảnh không đặt tên nhóm được.' } : { ok: true };
  if (source.kind === 'group') return { ok: false, why: 'Dòng nhóm chỉ nối vào Tên nhóm.' };
  if (target.kind === 'image') {
    return ['image', 'both'].includes(source.kind)
      ? { ok: true }
      : { ok: false, why: `Cột "${source.label}" không có ảnh nào.` };
  }
  if (source.kind === 'image' && target.kind !== 'both') return { ok: false, why: `Cột "${source.label}" là cột ảnh, không đổ vào ô chữ.` };
  return { ok: true };
}

/* Tiêu đề nào thường đi với ô nào. Cụm dài thắng, để "ma ncc" không ăn "ma vl". */
const GOI_Y = [
  ['code', ['code ma vl', 'ma vat lieu', 'ma vl', 'ma so', 'code']],
  ['kind', ['description mo ta', 'chung loai', 'description', 'mo ta']],
  ['model', ["supplier's code proposal", 'so hieu', 'ma ncc', 'supplier code', 'model']],
  ['size', ['kich thuoc', 'quy cach', 'thong tin ky thuat', 'dimension', 'size']],
  ['finish', ['hoan thien', 'finish']],
  ['supplier', ["supplier's proposal", 'nha cung cap', 'ncc de xuat', 'supplier']],
  ['technical', ['thong so ky thuat', 'technical']],
  ['note', ['images 3', 'ghi chu', 'note']],
  ['img:main', ['images hinh anh mau', 'hinh anh mau', 'images', 'hinh anh']],
  ['img:sub', ['images 2 hinh anh mau', 'images 2', 'hinh anh 2']],
  ['group', []],
];

/**
 * Gợi ý nối: mỗi ô đích nhận trường khớp tên nhất, mỗi cột dùng một lần.
 *
 * Không đè dây đã có: `existing` được giữ nguyên, chỉ thêm cho ô còn trống. Đó là
 * điều làm nút "Tự nối" an toàn để bấm bất cứ lúc nào.
 */
export function autoLinks(source, targets, existing = []) {
  const coDay = new Set(existing.map((l) => l.to));
  const daDung = new Set(existing.map((l) => l.from));
  const moi = [];
  const them = (from, to) => {
    if (coDay.has(to)) return;
    moi.push({ from, to, auto: true });
    coDay.add(to);
    daDung.add(from);
  };
  const co = (key) => targets.some((t) => t.key === key);

  GOI_Y.forEach(([to, cum]) => {
    if (!co(to) || coDay.has(to)) return;
    const dich = targets.find((t) => t.key === to);
    let best = null;
    source.fields.forEach((f) => {
      if (daDung.has(f.key) || !canLink(f, dich).ok) return;
      /*
       * Chỉ so với **tên cột**, không tính băng-rôn: băng-rôn của cột "Note" trên
       * master là "HÌNH ẢNH", tính vào là cột Note giành mất chỗ Hình chính.
       */
      const ten = chu(f.label);
      cum.forEach((k) => {
        const key = chu(k);
        if (ten.includes(key) && (!best || key.length > best.n)) best = { f, n: key.length };
      });
    });
    if (best) them(best.f.key, to);
  });

  if (co('position') && !coDay.has('position') && source.all.some((f) => f.key === POSITIONS)) them(POSITIONS, 'position');
  if (co('group') && !coDay.has('group') && source.groupCount) them(GROUP_ROWS, 'group');

  const o = (re) => source.cells.find((c) => re.test(chu(c.label)));
  const duAn = o(/ten du an|du an|project/);
  const maDuAn = o(/msda|ma du an|^id$/);
  if (duAn) them(duAn.key, 'head:project');
  if (maDuAn) them(maDuAn.key, 'head:id');
  them(TODAY, 'head:issued');
  them(REVISION, 'head:revision');

  /* Từ điển không biết thì so thẳng chữ trên mẫu với chữ tiêu đề. */
  targets.filter((t) => ['text', 'both'].includes(t.kind) && !coDay.has(t.key)).forEach((t) => {
    const ten = chu(t.label);
    if (ten.length < 3) return;
    const hit = source.fields.find((f) => !daDung.has(f.key) && canLink(f, t).ok && chu(f.label).includes(ten));
    if (hit) them(hit.key, t.key);
  });

  return moi.filter((l) => targets.some((t) => t.key === l.to));
}

/** Tách dây còn sống khỏi dây mồ côi (cột hoặc ô đích không còn trong file). */
export function resolveLinks(links, source, targets) {
  const nguon = new Map(source.all.map((f) => [f.key, f]));
  const dich = new Map(targets.map((t) => [t.key, t]));
  const live = [];
  const orphan = [];
  (links || []).forEach((link) => {
    const f = nguon.get(link.from);
    const t = dich.get(link.to);
    if (!f || !t) { orphan.push({ ...link, why: !f ? 'cột nguồn không còn trong file' : 'ô đích không còn trong mẫu' }); return; }
    if (!canLink(f, t).ok) { orphan.push({ ...link, why: canLink(f, t).why }); return; }
    live.push({ ...link, source: f, target: t });
  });
  return { live, orphan };
}

/**
 * Dây → tham số của `buildSpecPlan`.
 *
 * `planMap` là chỗ **duy nhất** dây trên bàn đi vào bộ đổ. Bộ đổ nhận đúng dữ liệu
 * này, nên không thể có chuyện bàn hiện một đằng, file ra một nẻo.
 */
export function planMap(live) {
  const map = {
    codeCol: undefined, groupCol: null, pairs: [], image: {}, head: {},
  };
  const theoDich = new Map();
  live.forEach((l) => {
    if (!theoDich.has(l.to)) theoDich.set(l.to, []);
    theoDich.get(l.to).push(l.source);
  });
  theoDich.forEach((fields, to) => {
    const first = fields[0];
    if (to === 'group') {
      if (first.kind !== 'group') map.groupCol = first.col;
      return;
    }
    if (to.startsWith('head:')) { map.head[to.slice(5)] = first.value; return; }
    if (to.startsWith('img:')) { map.image[to.slice(4)] = first.col; return; }
    if (to === 'note') { map.image.note = first.col; return; }
    if (to === 'code') map.codeCol = first.col;
    map.pairs.push({
      cols: fields.map((f) => (f.kind === 'marks' ? MARKS : f.col)),
      to,
      from: fields.map((f) => f.label).join(' + '),
    });
  });
  return map;
}

/** Ô đầu trang đã nối → tham số `project` của `buildSpecPlan`. */
export const projectOf = (map) => ({
  id: map.head.id ?? '',
  name: map.head.project ?? '',
  issued: map.head.issued ?? '',
  revision: map.head.revision ?? '',
});

/**
 * Mỗi ô đích ra bao nhiêu vật liệu có chữ/ảnh, và giá trị của một vật liệu đang xem.
 *
 * Đọc thẳng từ bản kế hoạch, tức đúng thứ sẽ vào file — không tính lại một lần nữa
 * theo cách khác, để số trên màn hình không thể lệch số trong file.
 */
export function planCoverage(plan, pick = null) {
  const dem = new Map();
  const cong = (k) => dem.set(k, (dem.get(k) || 0) + 1);
  let item = null;
  plan.groups.forEach((g) => g.items.forEach((it) => {
    if (pick !== null && it.source === pick) item = { ...it, group: g.name };
    it.writes.forEach((w) => { if (w.to) cong(w.to); });
    it.images.forEach((a) => cong(a.slot === 'note' ? 'note' : `img:${a.slot}`));
    cong('group');
  }));
  const giaTri = new Map();
  if (item) {
    giaTri.set('group', item.group);
    item.writes.forEach((w) => { if (w.to) giaTri.set(w.to, String(w.value)); });
    item.images.forEach((a) => giaTri.set(a.slot === 'note' ? 'note' : `img:${a.slot}`, `Ảnh ${a.kind}`));
  }
  plan.head.forEach((h) => giaTri.set(`head:${h.key}`, String(h.value)));
  return { dem, giaTri, item };
}
