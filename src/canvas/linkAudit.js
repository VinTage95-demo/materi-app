import { fileKey } from './tree.js';
import { TRANSFORMS, autoFieldValue } from './graph.js';

/*
 * Soát dây mapping: mỗi dây có **trả về chữ thật** không (1.3.21, user 14/10).
 *
 * Bàn mapping vẽ ra dây rất dễ, và dây nào cũng trông như nhau. Nhưng một dây
 * chỉ có nghĩa khi cả ba điều cùng đúng:
 *
 *   1. bảng nguồn của nó là **file Tracking và sheet dự án đang trích** —
 *      bàn chép từ dự án khác sang thì mọi dây trỏ vào một file không còn ở đây;
 *   2. cột ấy có chữ trong file này;
 *   3. quy tắc trích ra được chữ từ những ô ấy.
 *
 * Thiếu bất kỳ điều nào, dây vẫn nằm trên bàn, vẫn có màu, mà file xuất ra
 * trống. Đo trên dự án 8443: 19 dây, **13 dây không trả về gì cho một mã nào**,
 * và cả 19 dây trỏ vào file của dự án 8091 — bản xuất không có lấy một ô chữ.
 *
 * Hàm này **không sửa gì**, chỉ đếm và nói ra. Thuần: nhận dữ liệu đã đọc sẵn,
 * không đụng DOM hay file, nên kiểm được bằng node.
 */

/** Cột của một vùng ô kiểu "F9:F123" → 5. Không đọc được thì null. */
export function columnOfRef(ref) {
  const m = /^([A-Z]+)/.exec(String(ref || '').trim());
  if (!m) return null;
  return [...m[1]].reduce((acc, ch) => acc * 26 + (ch.charCodeAt(0) - 64), 0) - 1;
}

export const columnLetter = (index) => {
  let n = Number(index);
  let out = '';
  while (n >= 0) { out = String.fromCharCode(65 + (n % 26)) + out; n = Math.floor(n / 26) - 1; }
  return out;
};

const REASON = {
  file: 'trỏ vào file Tracking khác',
  sheet: 'trỏ vào sheet khác của file',
  noField: 'không còn trường nguồn trên bảng',
  noCell: 'không còn ô ấy trên form',
  empty: 'cột này không có chữ nào',
  rule: 'quy tắc trích không ra chữ nào',
};

/**
 * @param {object} input
 * @param {Array}  input.nodes    node của bàn mapping
 * @param {Array}  input.edges    dây của bàn mapping
 * @param {Array}  input.rows     dòng của sheet đang trích (đã áp sửa ô)
 * @param {Array}  input.records  bản ghi vật liệu (cần `sourceRow`)
 * @param {string} input.trackingName tên file Tracking của dự án
 * @param {string} input.sheetName    tên sheet đang trích
 * @returns {{ links: Array, total: number, dead: Array, wrongSource: Array, records: number }}
 */
export function auditLinks({ nodes = [], edges = [], rows = [], records = [], trackingName = '', sheetName = '' } = {}) {
  const formNode = nodes.find((node) => node.data?.kind === 'output');
  const byCell = new Map((formNode?.data?.fields || []).map((field) => [field.key, field]));
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const wantFile = trackingName ? fileKey('tracking', trackingName) : '';
  const usable = records.filter((record) => Number.isInteger(record?.sourceRow));

  const links = edges
    .filter((edge) => byCell.has(edge.targetHandle))
    .map((edge) => {
      const node = byId.get(edge.source);
      const field = (node?.data?.fields || []).find((item) => item.key === edge.sourceHandle);
      const target = byCell.get(edge.targetHandle);
      const rule = edge.data?.rule || '';
      const arg = edge.data?.arg || '';
      const column = field?.ref ? columnOfRef(field.ref) : null;
      const base = {
        id: edge.id,
        cell: edge.targetHandle,
        row: target.formRow,
        side: target.side,
        rule,
        arg,
        source: String(field?.label || edge.sourceHandle || '').replace(/\s+/g, ' ').trim(),
        sheet: node?.data?.sheetName || '',
        column: column === null ? '' : columnLetter(column),
        raw: 0,
        out: 0,
      };

      /* Trỏ sai nguồn thì khỏi đếm — đếm trên file khác là đếm nhầm người. */
      if (!field) return { ...base, status: 'dead', reason: REASON.noField };
      if (wantFile && node?.data?.fileId && node.data.fileId !== wantFile) {
        return { ...base, status: 'dead', reason: `${REASON.file} (${String(node.data.fileId).replace(/^tracking:/, '')})` };
      }
      if (sheetName && base.sheet && base.sheet !== sheetName) {
        return { ...base, status: 'dead', reason: `${REASON.sheet} (“${base.sheet}”)` };
      }
      if (column === null) return { ...base, status: 'dead', reason: REASON.noField };

      let raw = 0;
      let out = 0;
      usable.forEach((record) => {
        const text = String((rows[record.sourceRow] || [])[column] ?? '').trim();
        if (!text) return;
        raw += 1;
        let value = text;
        if (rule === 'auto') {
          value = autoFieldValue(text, `${target.formRow}|${target.side === 'contract' ? 'contract' : 'proposal'}`);
        } else if (rule && TRANSFORMS[rule]) {
          value = String(TRANSFORMS[rule].run(text, arg) ?? '').trim();
        }
        if (String(value ?? '').trim()) out += 1;
      });

      const status = out > 0 ? 'ok' : 'dead';
      const reason = out > 0 ? '' : (raw === 0 ? REASON.empty : REASON.rule);
      return { ...base, raw, out, status, reason };
    });

  return {
    links,
    total: links.length,
    records: usable.length,
    dead: links.filter((link) => link.status === 'dead'),
    wrongSource: links.filter((link) => link.reason.startsWith(REASON.file) || link.reason.startsWith(REASON.sheet)),
  };
}

/**
 * Trỏ lại các bảng nguồn Tracking sang **file và sheet dự án đang trích**.
 *
 * Giữ nguyên dây và chữ cột: cột F vẫn là cột F. Nội dung cột ở file mới có thể
 * mang nghĩa khác — nên đây là thao tác người dùng bấm, và bước soát ngay sau
 * đó sẽ nói ra dây nào vẫn không ra chữ.
 */
export function rebindTrackingSources(nodes = [], { trackingName = '', sheetName = '' } = {}) {
  const fileId = trackingName ? fileKey('tracking', trackingName) : '';
  if (!fileId || !sheetName) return { nodes, changed: 0, moved: new Map() };
  const id = `tbl::${fileId}::${sheetName}`;
  const tracking = nodes.filter((node) => node.data?.kind === 'source' && String(node.id || '').startsWith('tbl::tracking'));
  const stale = tracking.filter((node) => node.id !== id);
  if (!stale.length) return { nodes, changed: 0, moved: new Map() };

  /*
   * Gộp về **một bảng cho một sheet**. Bàn cũ có thể có hai bảng (hai sheet của
   * file trước); trỏ cả hai sang cùng một sheet mà vẫn để hai node thì hai node
   * trùng id, và trường của node đầu biến mất — dây của nó thành dây mồ côi.
   */
  const seen = new Set();
  const fields = [];
  [...tracking.filter((node) => node.id === id), ...stale].forEach((node) => (node.data?.fields || []).forEach((field) => {
    if (seen.has(field.key)) return;
    seen.add(field.key);
    fields.push({ ...field, fileId: undefined, sheetName: undefined });
  }));
  const keep = tracking.find((node) => node.id === id) || stale[0];
  const merged = {
    ...keep,
    id,
    data: { ...keep.data, kind: 'source', fileId, sheetName, subtitle: `${trackingName} · ${sheetName}`, fields },
  };
  const moved = new Map(stale.map((node) => [node.id, id]));
  const next = [];
  let placed = false;
  nodes.forEach((node) => {
    const isTracking = node.data?.kind === 'source' && String(node.id || '').startsWith('tbl::tracking');
    if (!isTracking) { next.push(node); return; }
    if (placed) return;
    next.push(merged);
    placed = true;
  });
  return { nodes: next, changed: stale.length, moved };
}

/** Dây đi theo bảng nguồn vừa gộp. */
export function rebindEdges(edges = [], moved = new Map()) {
  if (!moved || !moved.size) return edges;
  return edges.map((edge) => (moved.has(edge.source)
    ? { ...edge, id: `${moved.get(edge.source)}:${edge.sourceHandle}->${edge.target}:${edge.targetHandle}`, source: moved.get(edge.source) }
    : edge));
}
