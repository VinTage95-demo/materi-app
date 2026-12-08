import { create } from 'zustand';
import { useRef } from 'react';
import { applyNodeChanges, applyEdgeChanges } from '@xyflow/react';
import {
  readWorkbook, releaseWorkbook, isReadableWorkbook,
  guessHeaderRow, sheetColumns, headerColours, bannersAbove,
} from '../xlsx.js';
import { guessZones, guessZoneMapping } from '../tracking.js';
import { audit, toJson, fromJson } from './graph.js';
import {
  explodeWorkbook, explodeAsset, outputBranch, seedFromTracking,
  tableFromSheet, trackingTable, trackingGroupTables, splitTrackingGroups,
  formTable, formTableFromLayout, readFormLayout,
  fileKey, tableId, TRACKING_TABLE, FORM_TABLE, TRACKING_GROUP_PREFIX,
  isTrackingSource, trackingSourceForField,
} from './tree.js';
import {
  applyRules, defaultLinks, deriveRules, diffRules, edgeToLink, emptyRules,
  formIndex, linkToEdge, ruleCount, suggestRule,
} from './rules.js';

/*
 * Trạng thái của canvas.
 *
 * Ba thứ tách bạch: những gì đã nạp (files + cây), những gì đang được map
 * (nodes + edges), và những gì người dùng đang nhìn (chọn, lọc, chế độ nối).
 * Kết quả chấm điểm không nằm trong store — nó được tính lại từ ba thứ trên,
 * để không bao giờ có bản chấm cũ hơn đồ thị.
 *
 * Nguyên tắc quan trọng nhất ở đây: **cập nhật nguồn không được bắt làm lại từ
 * đầu**. Id dựng từ tên file, nên nạp lại đúng file đó ra đúng id cũ và mọi
 * đường nối vẫn còn. Xoá một nguồn thì đồ thị vẫn giữ nguyên, chỉ báo thiếu —
 * nạp lại là sống lại.
 */

let seq = 0;
const uid = (prefix) => `${prefix}_${(seq += 1).toString(36)}${Date.now().toString(36).slice(-4)}`;
const UNDO_LIMIT = 40;

function undoPoint(state, label = '') {
  return {
    label,
    nodes: state.nodes,
    edges: state.edges,
    selection: state.selection,
  };
}

function withUndo(state, patch, label = '') {
  return {
    ...patch,
    undoStack: [undoPoint(state, label), ...(state.undoStack || [])].slice(0, UNDO_LIMIT),
    undoEdge: null,
  };
}


/*
 * Node nào đang được chọn.
 *
 * Hai nguồn, và phải hợp nhất: React Flow ghi cờ `selected` khi bấm hoặc
 * Shift+bấm, còn `selection` là ô chọn đơn mà panel chi tiết và các hành động
 * trong store tự đặt. Chỉ đọc một trong hai thì có lúc giao diện tô sáng một
 * bảng mà phím tắt lại bảo "chưa chọn gì" — đúng cái nghịch lý khó chịu nhất.
 */
function chosenNodes(state) {
  const flagged = state.nodes.filter((n) => n.selected);
  if (flagged.length) return flagged;
  if (state.selection?.kind === 'node' || state.selection?.kind === 'field') {
    const one = state.nodes.find((n) => n.id === state.selection.id);
    if (one) return [one];
  }
  return [];
}

/*
 * Đồ thị dựng lại từ **bộ luật**, không phải từ bản chụp đã lưu.
 *
 * Mặc định tính lại mỗi lần từ `matForm.reads` và bố cục form đang nạp; phần
 * người dùng đã đổi nằm trong `rules`. Nhờ tách hai thứ ấy ra, đổi file Tracking
 * hay nạp form mẫu mới đều không làm mất một mối nối nào — chúng được tra lại
 * theo vai trò, chứ không theo toạ độ cũ.
 */
function trackingSources(nodes) {
  return (nodes || []).filter((node) => isTrackingSource(node.id));
}

function sourceHandles(sources) {
  const list = Array.isArray(sources) ? sources : [sources].filter(Boolean);
  return new Set(list.flatMap((node) => (node?.data?.fields || []).map((field) => field.key)));
}

function sourceIdSet(sources) {
  return new Set((Array.isArray(sources) ? sources : [sources].filter(Boolean)).map((node) => node.id));
}

function trackingGroupFromId(id) {
  const text = String(id || '');
  return text.startsWith(TRACKING_GROUP_PREFIX) ? text.slice(TRACKING_GROUP_PREFIX.length) : null;
}

function remapTrackingEdges(edges, sourceIds) {
  return (edges || []).map((edge) => {
    if (!isTrackingSource(edge.source)) return edge;
    const source = trackingSourceForField(edge.sourceHandle, sourceIds);
    if (source === edge.source) return edge;
    return {
      ...edge,
      id: `${source}:${edge.sourceHandle}->${edge.target}:${edge.targetHandle}${edge.data?.readIndex ? `#${edge.data.readIndex}` : ''}`,
      source,
    };
  });
}

function autoFormEdges(sources, table) {
  const index = formIndex(table);
  const ids = sourceIdSet(sources);
  return defaultLinks(sourceHandles(sources), table)
    .map((link) => linkToEdge(link, index, ids))
    .filter(Boolean);
}

/**
 * Bộ luật hiện hành của một đồ thị, đọc ngược từ chính nó.
 *
 * Dùng khi dự án chưa có `mappingRules` — tức mọi dự án dựng trước tính năng
 * này. `deriveRules` cố tình dè dặt; xem chú thích của nó.
 */
export function rulesFromGraph(nodes, edges) {
  const sources = trackingSources(nodes);
  const target = nodes.find((n) => n.id === FORM_TABLE);
  if (!sources.length || !target) return emptyRules();
  const index = formIndex(target);
  const links = edges.map((edge) => edgeToLink(edge, index)).filter(Boolean);
  return deriveRules(defaultLinks(sourceHandles(sources), target), links);
}

/** Bộ luật sau khi người dùng vừa sửa bàn mapping — cắt, kéo thêm, đổi quy tắc. */
export function rulesAfterEdit(nodes, edges) {
  const sources = trackingSources(nodes);
  const target = nodes.find((n) => n.id === FORM_TABLE);
  if (!sources.length || !target) return null;
  const index = formIndex(target);
  const links = edges.map((edge) => edgeToLink(edge, index)).filter(Boolean);
  return diffRules(defaultLinks(sourceHandles(sources), target), links);
}

/**
 * Dựng lại đồ thị theo form mẫu hiện tại và bộ luật hiện tại.
 *
 * Mọi đường **Tracking → Form** đều sinh ra từ luật. Đường đi qua node biến đổi
 * hay node kiểm tra thì giữ nguyên: chúng là công trình riêng của người dùng và
 * không nói được bằng từ vựng vai trò.
 */
export function refreshGraph(nodes, edges, freshForm = null, rules = null) {
  const next = freshForm
    ? nodes.map((node) => (node.id === FORM_TABLE
      ? { ...node, data: { ...freshForm.data }, position: node.position || freshForm.position }
      : node))
    : nodes;

  const sources = trackingSources(next);
  const target = next.find((n) => n.id === FORM_TABLE);
  if (!target) return { nodes: next, edges, rules: rules || emptyRules(), report: emptyReport() };
  /*
   * Bàn mapping nối **thẳng từ cột** (1.3.15, user 5/10).
   *
   * Hai thứ tiếng cùng tồn tại trên bàn: bảng vai trò (`contract.details`,
   * `proposal.manufacturer`…) và bảng cột thật của file (`B`, `C`, `F`…). Đơn
   * mapping viết bằng tiếng thứ nhất. Trước đây gặp bàn chỉ có bảng cột là hàm
   * này **lặng lẽ thoát ra**: đơn áp xong vẫn hiện "đã áp", mà không một dây
   * nào đổi — đo trên dự án 80091: đơn "80911" có 3 chỉnh, 0 chỉnh tới được
   * file xuất, nên bản MAT vẫn đổ nguyên khối Description vào Xuất xứ, Model
   * và Kích thước.
   *
   * Nay: dây người dùng vẽ **giữ nguyên** (đó là công trình của họ), quy tắc
   * của đơn được áp lên đúng dây cùng vai (dòng form + bên), và mọi chỉnh
   * không áp được đều có tên trong `report` để màn hình và thông báo xuất nói
   * ra. Không có chuyện im lặng nữa.
   */
  if (!sources.length) return columnModeGraph(next, edges, target, rules);

  const index = formIndex(target);
  const ids = sourceIdSet(sources);
  const defaults = defaultLinks(sourceHandles(sources), target);
  const use = rules || rulesFromGraph(next, edges);

  const formEdges = applyRules(defaults, use)
    .map((link) => linkToEdge(link, index, ids))
    .filter(Boolean);
  const others = edges.filter((e) => !(isTrackingSource(e.source) && e.target === FORM_TABLE));

  return { nodes: next, edges: [...others, ...formEdges], rules: use, report: { ...emptyReport(), mode: 'vai-tro', applied: ruleCount(use) } };
}

export const emptyReport = () => ({ mode: 'vai-tro', applied: 0, unapplied: [], bare: [], kept: [] });

/* Vai của một dây: dòng form + bên nào của form, đọc từ ô đích. */
const roleOfEdge = (edge, index) => {
  const field = index.byCell.get(edge.targetHandle);
  return field ? `${field.formRow}.${field.side}` : '';
};

/*
 * Bàn nối thẳng từ cột: giữ dây, áp quy tắc của đơn lên đúng vai, kể tên phần
 * không áp được, và gợi ý quy tắc trích cho những dây đang đổ nguyên ô.
 */
function columnModeGraph(nodes, edges, target, rules) {
  const index = formIndex(target);
  const use = rules || emptyRules();
  const toForm = edges.filter((edge) => edge.target === FORM_TABLE && index.byCell.has(edge.targetHandle));
  const byRole = new Map();
  toForm.forEach((edge) => {
    const role = roleOfEdge(edge, index);
    if (!role) return;
    if (!byRole.has(role)) byRole.set(role, []);
    byRole.get(role).push(edge.id);
  });

  /* Chỉnh của đơn: `added` mang sẵn dòng/bên, `tuned` thì đọc ra từ khoá. */
  const wanted = [
    ...(use.added || []).map((link) => ({ role: `${link.row}.${link.side}`, rule: link.rule || '', arg: link.arg || '', from: link.from, kind: 'thêm' })),
    ...(use.tuned || []).map((item) => {
      const [from, rest] = String(item.key || '').split('>');
      const role = String(rest || '').replace(/#\d+$/, '');
      return { role, rule: item.rule || '', arg: item.arg || '', from, kind: 'chỉnh' };
    }),
  ];

  const edgeById = new Map(edges.map((edge) => [edge.id, edge]));
  /*
   * Dây nào người dùng **tự chọn quy tắc** (`ruleSet`) thì đơn mapping không
   * được đè lên (1.3.27, user 15/10).
   *
   * Dự án 8443: anh Vinh kéo cột K ("THÔNG TIN ĐỆ TRÌNH") về ô Thông số kĩ
   * thuật bên Đệ trình rồi tự chọn quy tắc "Thông số kỹ thuật vật liệu" — quy
   * tắc ấy không thấy nhãn thì **giữ nguyên cả khối**. Nhưng đơn "Chichi" có
   * một chỉnh cho cùng vai ấy với quy tắc "Lấy theo nhãn" (dac tinh,
   * composition, thong so ky thuat, thanh phan cau tao), và hàm này ghi đè vô
   * điều kiện — **mỗi lần dựng lại bàn, kể cả lúc xuất file**. Nên 5 mã vải/sơn
   * có nhãn "Thành phần cấu tạo" thì ra chữ, còn 16 mã đá chỉ có "Hoàn thiện /
   * Kích thước / Đội dày" thì ra rỗng và xuất ra N/A. Sửa dây, lưu, mở lại —
   * lần nào cũng bị đơn đặt về chỗ cũ, im lặng.
   */
  const kept = [];
  const patched = new Map();
  /*
   * Chỉnh **đã có dây đúng vai nhưng không mang quy tắc** thì không sửa gì cả —
   * ý của đơn đã được thoả. Trước đây nó rơi ra ngoài cả hai cột, nên con số
   * cộng lại không bằng số chỉnh của đơn: 9 áp + 18 không áp = 27 trên một đơn
   * 28 chỉnh (dự án 8443). Đếm thiếu một chỗ là mất lòng tin vào cả bảng đếm.
   */
  let settled = 0;
  const unapplied = [];
  wanted.forEach((item) => {
    const ids = byRole.get(item.role) || [];
    if (!ids.length) {
      unapplied.push({
        role: item.role,
        from: item.from,
        text: `${item.kind} “${item.from} → ${item.role}”: bàn mapping của dự án này chưa có dây nào vào ô ấy`,
      });
      return;
    }
    if (!item.rule) { settled += 1; return; }
    const tay = ids.filter((id) => edgeById.get(id)?.data?.ruleSet === true);
    const con = ids.filter((id) => !tay.includes(id));
    tay.forEach((id) => {
      const data = edgeById.get(id)?.data || {};
      kept.push({
        role: item.role,
        from: item.from,
        rule: data.rule || '',
        text: `${item.kind} “${item.from} → ${item.role}” của đơn bị bỏ qua: dây này đang theo quy tắc anh tự chọn`,
      });
    });
    if (!con.length) { settled += 1; return; }
    con.forEach((id) => patched.set(id, { rule: item.rule, arg: item.arg }));
  });
  (use.removed || []).forEach((key) => {
    unapplied.push({ role: String(key).split('>')[1] || key, from: String(key).split('>')[0], text: `cắt “${key}”: chỉ có nghĩa với dây Ti-MAT tự dựng, bàn này nối thẳng từ cột nên không áp` });
  });

  const nextEdges = edges.map((edge) => (patched.has(edge.id)
    ? { ...edge, data: { ...(edge.data || {}), ...patched.get(edge.id) } }
    : edge));

  /*
   * Dây chưa có quy tắc mà dòng form ấy vốn có cách trích — gợi ý, không tự áp.
   *
   * Chỉ gợi ý cho dây lấy từ **cột khối chữ** (Details / Description / Thông
   * tin): cột ấy chứa nhiều nhãn, phải trích mới ra đúng một dòng. Cột một giá
   * trị (Supplier = "DP CELINE") thì nguyên ô **đã là** câu trả lời — áp quy
   * tắc trích vào đó là biến một ô đúng thành ô trống.
   */
  const fieldOf = (edge) => {
    const node = nodes.find((item) => item.id === edge.source);
    return (node?.data?.fields || []).find((f) => f.key === edge.sourceHandle) || null;
  };
  const bare = [];
  nextEdges.filter((edge) => edge.target === FORM_TABLE).forEach((edge) => {
    const field = index.byCell.get(edge.targetHandle);
    if (!field || edge.data?.rule) return;
    const hint = suggestRule(field.formRow, field.side);
    if (!hint) return;
    const from = fieldOf(edge);
    const label = String(from?.label || from?.key || '').toLowerCase();
    const blocky = /details|description|thong tin|thông tin|thong so|thông số|spec|mo ta|mô tả|chi tiet|chi tiết/.test(label)
      || String(from?.key || '').includes('.details');
    if (!blocky) return;
    bare.push({
      id: edge.id, cell: edge.targetHandle, row: field.formRow, side: field.side,
      rule: hint.rule, arg: hint.arg, source: from?.label || from?.key || '',
    });
  });

  return {
    nodes,
    edges: nextEdges,
    rules: use,
    report: { mode: 'cot', applied: patched.size + settled, unapplied, bare, kept },
  };
}

/** Giữ cho các chỗ gọi cũ vẫn chạy: chỉ cần danh sách đường nối. */
export function syncFormEdges(nodes, edges, rules = null) {
  return refreshGraph(nodes, edges, null, rules).edges;
}


/*
 * Danh sách node chỉ đổi khi **nội dung** đổi.
 *
 * Kéo một bảng đi chỉ đổi toạ độ, mà React Flow báo mỗi nhịp chuột. Đưa thẳng
 * `nodes` vào `useMemo` thì `audit` và `refreshGraph` — không hàm nào đọc toạ
 * độ — chạy lại 60 lần một giây trong lúc kéo.
 */
export function useNodeContent(nodes) {
  const ref = useRef(nodes);
  const prev = ref.current;
  const same = prev.length === nodes.length
    && nodes.every((n, i) => prev[i].id === n.id && prev[i].type === n.type && prev[i].data === n.data);
  if (!same) ref.current = nodes;
  return ref.current;
}

export const useCanvas = create((set, get) => ({
  files: [],
  workbooks: new Map(),
  sheets: new Map(),
  tree: [],

  nodes: [],
  edges: [],

  selection: null,      // { kind: 'node'|'edge'|'field', id, field? }
  connectFrom: null,    // { id, handle }
  undoEdge: null,       // đường vừa ngắt, để hoàn tác
  undoStack: [],        // các bước canvas/rule gần nhất, Ctrl+Z để quay lại
  cellEdits: new Map(), // `file::sheet` -> { 'dòng:cột': giá trị đã sửa }
  filter: { text: '', folder: 'all', status: 'all', hiddenGroups: [] },
  message: '',

  setMessage: (message) => set({ message }),
  setFilter: (patch) => set((s) => ({ filter: { ...s.filter, ...patch } })),
  select: (selection) => set({ selection }),
  undoGraph() {
    const [last, ...rest] = get().undoStack || [];
    if (!last) {
      set({ message: 'Chưa có thao tác mapping nào để hoàn tác.' });
      return false;
    }
    set({
      nodes: last.nodes,
      edges: last.edges,
      selection: last.selection || null,
      undoStack: rest,
      undoEdge: null,
      message: last.label ? `Đã hoàn tác: ${last.label}.` : 'Đã hoàn tác thao tác mapping gần nhất.',
    });
    return true;
  },

  /* ------------------------------------------------------------ nạp file */
  async addFiles(folderId, fileList) {
    const picked = [...fileList];
    if (!picked.length) return;
    set({ message: `Đang đọc ${picked.length} file…` });

    const files = [...get().files];
    const workbooks = new Map(get().workbooks);
    const sheets = new Map(get().sheets);
    let tree = [...get().tree];
    const failed = [];
    let added = 0;
    let replaced = 0;
    let lastWorkbook = null;
    let lastBranch = null;
    let lastMeta = null;
    let formLayout = null;

    for (const file of picked) {
      const id = fileKey(folderId, file.name);
      const existed = files.some((f) => f.id === id);

      if (isReadableWorkbook(file.name)) {
        try {
          const workbook = await readWorkbook(await file.arrayBuffer(), file.name);
          const meta = { id, name: file.name, folderId, kind: 'workbook', sheetNames: workbook.sheets.map((s) => s.name), at: new Date().toISOString() };

          const previous = workbooks.get(id);
          if (previous) releaseWorkbook(previous);
          workbooks.set(id, workbook);
          [...sheets.keys()].filter((k) => k.startsWith(`${id}::`)).forEach((k) => sheets.delete(k));
          workbook.sheets.forEach((s) => sheets.set(`${id}::${s.name}`, s));

          const branch = folderId === 'form' ? outputBranch(meta) : explodeWorkbook(folderId, meta, workbook);
          if (folderId === 'form') formLayout = { meta, layout: readFormLayout(workbook) };
          tree = [...tree.filter((b) => b.id !== branch.id), branch];
          const at = files.findIndex((f) => f.id === id);
          if (at >= 0) files[at] = meta; else files.push(meta);

          lastWorkbook = workbook;
          lastBranch = branch;
          lastMeta = meta;
        } catch (error) {
          failed.push(`${file.name} (${error.message})`);
          continue;
        }
      } else {
        const meta = { id, name: file.name, folderId, kind: 'asset', sheetNames: [], at: new Date().toISOString() };
        const branch = explodeAsset(folderId, meta);
        tree = [...tree.filter((b) => b.id !== branch.id), branch];
        const at = files.findIndex((f) => f.id === id);
        if (at >= 0) files[at] = meta; else files.push(meta);
      }

      if (existed) replaced += 1; else added += 1;
    }

    set({ files, workbooks, sheets, tree });

    /* Bảng đã có trên canvas được làm tươi tại chỗ: giữ id, giữ đường nối. */
    if (replaced) get().refreshTables();

    /*
     * Nạp form mẫu thì bảng đích được dựng từ **ô thật** của file đó, thay cho
     * bộ trường mặc định. Mọi đường nối đang trỏ vào bộ mặc định sẽ báo thiếu
     * đích, vì đích của chúng vừa đổi từ tên trường sang toạ độ ô.
     */
    /*
     * Tracking dựng trước, form nhận sau — thứ tự này quan trọng.
     *
     * `adoptForm` nối lại đường bằng cách đọc bảng Tracking đang có. Chạy nó
     * trước khi bảng Tracking tồn tại thì nó không thấy nguồn nào, dựng ra đúng
     * **không** đường nối, và để lại 24 ô đích trống trơn.
     */
    if (folderId === 'tracking' && lastWorkbook && !replaced) {
      get().seedTracking(lastMeta, lastWorkbook, lastBranch);
    }

    if (formLayout?.layout) get().adoptForm(formLayout.meta, formLayout.layout);
    else if (folderId === 'tracking') get().relinkForm();

    const parts = [];
    if (added) parts.push(`${added} file mới`);
    if (replaced) parts.push(`${replaced} file cập nhật đè bản cũ, mapping giữ nguyên`);
    if (failed.length) parts.push(`${failed.length} file không đọc được`);
    set({ message: parts.length ? `${folderId}: ${parts.join(', ')}.` : 'Không có gì thay đổi.' });
  },

  /** Bỏ một file khỏi cây. Đồ thị giữ nguyên và báo thiếu nguồn, không xoá. */
  removeFile(fileId) {
    const file = get().files.find((f) => f.id === fileId);
    const workbook = get().workbooks.get(fileId);
    if (workbook) releaseWorkbook(workbook);
    const workbooks = new Map(get().workbooks);
    workbooks.delete(fileId);
    const sheets = new Map(get().sheets);
    [...sheets.keys()].filter((k) => k.startsWith(`${fileId}::`)).forEach((k) => sheets.delete(k));

    set({
      files: get().files.filter((f) => f.id !== fileId),
      workbooks,
      sheets,
      tree: get().tree.filter((b) => b.id !== fileId),
      message: `Đã bỏ ${file?.name || fileId}. Mapping vẫn còn và đang báo thiếu nguồn — nạp lại file cùng tên là sống lại.`,
    });
  },

  /* Làm tươi các bảng đang có trên canvas theo dữ liệu vừa nạp. */
  refreshTables() {
    const { tree, sheets, workbooks } = get();

    /* Trường mới cho một bảng, đọc lại từ dữ liệu vừa nạp. `null` = không đụng tới. */
    const freshFields = (id, data, position) => {
      const branch = tree.flatMap((b) => b.children || [])
        .find((s2) => s2.fileId === data.fileId && s2.sheetName === data.sheetName);
      if (!branch) return null;

      /*
       * Bảng Tracking mang trường ngữ nghĩa, không phải cột. Dựng lại nó bằng
       * cột thô sẽ đổi hết khoá của cổng và mọi đường nối rơi ra — đúng cái mà
       * "cập nhật không phải làm lại từ đầu" phải tránh.
       */
      if (isTrackingSource(id)) {
        const workbook = workbooks.get(data.fileId);
        const sheet = workbook?.sheets.find((sh) => sh.name === data.sheetName);
        if (!sheet) return null;
        const headerRow = guessHeaderRow(sheet.rows);
        const columns = sheetColumns(sheet.rows, headerRow, sheet.images);
        const zones = guessZones(sheet.rows, headerRow, columns, headerColours(sheet, headerRow), bannersAbove(sheet, headerRow));
        const fields = trackingTable(branch, sheet.rows, guessZoneMapping(columns, zones, sheet.rows, headerRow), position).data.fields;
        const group = trackingGroupFromId(id);
        return group ? fields.filter((field) => field.zone === group) : fields;
      }

      const rows = sheets.get(`${data.fileId}::${data.sheetName}`)?.rows;
      const keep = new Set((data.fields || []).map((f) => f.key));
      return tableFromSheet(branch, rows, keep).data.fields;
    };

    const nodes = get().nodes.map((node) => {
      if (node.type !== 'table' || node.data.kind !== 'source') return node;

      /*
       * Bảng gộp nhóm cũng phải được làm tươi.
       *
       * Bỏ qua nó thì gộp nhóm xong là mất luôn khả năng cập nhật nguồn — người
       * dùng gộp một lần rồi mọi lần nạp file mới sau đó đều im lặng không hiệu
       * lực, mà không có gì báo. Nên làm tươi từng thành viên rồi đặt tiền tố lại.
       */
      if (node.data.members?.length) {
        const members = node.data.members.map((m) => {
          const fields = freshFields(m.id, m, m.position);
          return fields ? { ...m, fields } : m;
        });
        const fields = members.flatMap((m) => m.fields.map((f) => ({
          ...f,
          key: inGroupKey(m.id, f.key),
          groupOf: m.title,
          fileId: f.fileId ?? m.fileId,
          sheetName: f.sheetName ?? m.sheetName,
        })));
        return { ...node, data: { ...node.data, members, fields } };
      }

      const fields = freshFields(node.id, node.data, node.position);
      return fields ? { ...node, data: { ...node.data, fields } } : node;
    });

    set({ nodes });
  },

  /**
   * Thay bảng đích bằng ô thật của form mẫu, rồi nối lại theo `reads`.
   *
   * Nối lại chứ không giữ đường cũ: đích vừa đổi từ "trường Thương hiệu" sang
   * "ô D9", nên đường cũ không còn chỗ bám. Bên nào của form nhận nguồn nào thì
   * `reads` đã nói rõ — vùng đề bài vào ô yêu cầu, vùng đệ trình vào ô đệ trình.
   */
  adoptForm(meta, layout) {
    const table = formTableFromLayout(meta, layout, { x: 420, y: 0 });
    const sources = trackingSources(get().nodes);
    const nodes = [...get().nodes.filter((n) => n.id !== FORM_TABLE), table];
    let edges = get().edges.filter((e) => e.target !== FORM_TABLE);

    edges = [...edges, ...autoFormEdges(sources, table)];

    set({
      nodes,
      edges,
      message: `Form mẫu: ${table.data.fields.length} ô đích từ ${layout.sheetName}. `
        + `Đã nối lại ${edges.filter((e) => e.target === table.id).length} đường theo nguồn đã khai.`,
    });
  },

  /**
   * Nối lại các đường **tự nhận**, giữ nguyên đường người dùng tự kéo.
   *
   * Cần đến khi form được nạp trước Tracking: lúc ấy bảng đích đã mang ô thật
   * nhưng chưa có nguồn nào để nối vào. Nạp Tracking xong thì gọi lại đây.
   */
  relinkForm() {
    const table = get().nodes.find((n) => n.id === FORM_TABLE);
    const sources = trackingSources(get().nodes);
    if (!table || !sources.length) return;
    const kept = get().edges.filter((e) => e.target !== FORM_TABLE || e.data?.auto !== true);
    const already = new Set(kept.map((e) => e.id));
    const drawn = autoFormEdges(sources, table).filter((e) => !already.has(e.id));
    if (!drawn.length) return;
    set({ edges: [...kept, ...drawn], message: `Đã nối lại ${drawn.length} đường vào ô thật của form.` });
  },

  seedTracking(meta, workbook, branch) {
    const seeded = seedFromTracking('tracking', meta, workbook, branch);
    const have = new Map(get().nodes.map((n) => [n.id, n]));
    seeded.nodes.forEach((n) => { if (!have.has(n.id)) have.set(n.id, n); });
    const haveEdges = new Set(get().edges.map((e) => e.id));
    const edges = [...get().edges, ...seeded.edges.filter((e) => !haveEdges.has(e.id))];
    set({
      nodes: [...have.values()],
      edges,
      message: `Đã dựng ${seeded.edges.length} mapping từ ${seeded.sheetName} theo từng nhóm màu. Kéo lại đường nối nếu nhận sai.`,
    });
  },

  /* -------------------------------------- thêm trường vào bảng từ cây */
  addFromTree(leaf) {
    if (leaf.kind === 'field') {
      if (!get().nodes.some((n) => n.id === FORM_TABLE)) get().addNode(formTable(null, { x: 420, y: 0 }));
      set({ selection: { kind: 'field', id: FORM_TABLE, field: leaf.field }, message: `${leaf.label} có trong bảng Form.` });
      return FORM_TABLE;
    }

    const fileId = leaf.fileId;
    const sheetName = leaf.sheetName;
    if (!fileId || !sheetName) return null;

    const id = tableId(fileId, sheetName);
    const branch = get().tree.flatMap((b) => b.children || []).find((s) => s.fileId === fileId && s.sheetName === sheetName);
    if (!branch) return null;
    const rows = get().sheets.get(`${fileId}::${sheetName}`)?.rows;
    const existing = get().nodes.find((n) => n.id === id);

    /* Bấm một cột: thêm đúng cột đó vào bảng, không dựng thêm node rời. */
    const keys = new Set(existing ? existing.data.fields.map((f) => f.key) : []);
    if (leaf.kind === 'column') keys.add(leaf.letter);
    else (branch.children || []).slice(0, 12).forEach((c) => keys.add(c.letter));

    const fresh = tableFromSheet(branch, rows, keys);
    if (existing) {
      set((s) => withUndo(s, {
        nodes: get().nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, fields: fresh.data.fields } } : n)),
        selection: { kind: 'field', id, field: leaf.letter || fresh.data.fields[0]?.key },
        message: `Thêm ${leaf.label} vào bảng ${sheetName}.`,
      }, `thêm ${leaf.label}`));
    } else {
      fresh.position = { x: 0, y: 140 * (get().nodes.length || 0) };
      get().addNode(fresh);
      set({ message: `Đưa bảng ${sheetName} lên canvas.` });
    }
    return id;
  },

  /** Bỏ một trường khỏi bảng, kèm mọi đường nối của nó. */
  removeField(nodeId, key) {
    /*
     * Bảng Tracking: **chỉ cắt dây, giữ trường** (1.2.3). Xoá hẳn trường thì các
     * dây mặc định của nó cũng biến mất khỏi "mặc định", đơn mapping không ghi
     * nhận cắt gì, và bộ xuất quay về logic dựng sẵn — màn hình hết dây mà file
     * xuất vẫn như cũ (user 19/09, trường Note / Đánh giá).
     */
    if (isTrackingSource(nodeId)) {
      set((s) => withUndo(s, {
        edges: s.edges.filter((e) => !(e.source === nodeId && e.sourceHandle === key)),
        selection: null,
      }, 'ngắt các dây của trường nguồn'));
      return;
    }
    set((s) => withUndo(s, {
      nodes: s.nodes.map((n) => (n.id === nodeId
        ? { ...n, data: { ...n.data, fields: n.data.fields.filter((f) => f.key !== key) } }
        : n)),
      edges: s.edges.filter((e) => !(e.source === nodeId && e.sourceHandle === key)
        && !(e.target === nodeId && e.targetHandle === key)),
      selection: null,
    }, 'bỏ trường khỏi bảng'));
  },

  updateField(nodeId, key, patch) {
    set((s) => withUndo(s, {
      nodes: s.nodes.map((n) => (n.id === nodeId
        ? { ...n, data: { ...n.data, fields: n.data.fields.map((f) => (f.key === key ? { ...f, ...patch } : f)) } }
        : n)),
    }, 'sửa trường'));
  },

  addNode(node) { set((s) => withUndo(s, { nodes: [...s.nodes, node], selection: { kind: 'node', id: node.id } }, 'thêm node')); },

  addStep(type) {
    const id = uid(type);
    const base = type === 'transform' ? { rule: 'trim', arg: '' } : { check: 'required', arg: '' };
    get().addNode({ id, type, position: { x: 320, y: 420 }, data: { label: '', ...base } });
    set({ message: 'Thêm bước. Nối một trường nguồn vào, rồi nối tiếp tới đích.' });
    return id;
  },

  updateNode(id, patch) {
    set((s) => withUndo(s, { nodes: s.nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, ...patch } } : n)) }, 'sửa node'));
  },

  removeNode(id) {
    set((s) => withUndo(s, {
      nodes: s.nodes.filter((n) => n.id !== id),
      edges: s.edges.filter((e) => e.source !== id && e.target !== id),
      selection: null,
    }, 'xoá node'));
  },




  /* ------------------------------------- nạp từ dữ liệu app chính đã đọc */

  /**
   * Dựng bàn mapping từ những gì Ti-MAT **đã đọc rồi**, không import lại.
   *
   * Trong tab Mapping của app chính, Tracking đã được nạp, đã sửa ô, đã nhận
   * vùng màu và đã chọn dòng tiêu đề. Bắt người dùng nạp lại file lần nữa chỉ
   * để nối trường là bắt họ làm hai lần một việc, và tệ hơn: bản thứ hai không
   * mang những ô họ vừa sửa, nên hai bên nói hai chuyện khác nhau.
   *
   * `graph` là đồ thị đã lưu của dự án. Có thì dùng, để chuyển tab đi rồi quay
   * lại không mất mối nối nào; chưa có thì dựng bản nháp theo màu vùng.
   */
  hydrateFromApp({ tracking, form, mapping, graph, rules = null }) {
    const files = [];
    const workbooks = new Map();
    const sheets = new Map();
    const tree = [];

    const put = (folderId, meta, workbook) => {
      files.push(meta);
      workbooks.set(meta.id, workbook);
      workbook.sheets.forEach((sh) => sheets.set(`${meta.id}::${sh.name}`, sh));
      tree.push(explodeWorkbook(folderId, meta, workbook));
      return tree[tree.length - 1];
    };

    let trackingBranch = null;
    let trackingMeta = null;
    if (tracking?.workbook) {
      trackingMeta = { id: fileKey('tracking', tracking.name), name: tracking.name, folderId: 'tracking', kind: 'workbook', sheetNames: tracking.workbook.sheets.map((sh) => sh.name) };
      trackingBranch = put('tracking', trackingMeta, tracking.workbook);
    }

    let formMeta = null;
    let formLayout = null;
    if (form?.workbook) {
      formMeta = { id: fileKey('form', form.name), name: form.name, folderId: 'form', kind: 'workbook', sheetNames: form.workbook.sheets.map((sh) => sh.name) };
      put('form', formMeta, form.workbook);
      formLayout = readFormLayout(form.workbook);
    }

    set({ files, workbooks, sheets, tree });

    const trackingGroupContext = () => {
      if (!trackingBranch || !tracking?.sheet) return null;
      const branch = (trackingBranch.children || []).find((sb) => sb.sheetName === tracking.sheet.name);
      if (!branch) return null;
      return { branch, rows: tracking.sheet.rows, mapping: mapping || {} };
    };

    const migrateTrackingGroups = (nodes, edges) => {
      const context = trackingGroupContext();
      if (!context) return { nodes, edges };
      const hasLegacy = nodes.some((node) => node.id === TRACKING_TABLE);
      const hasGroups = nodes.some((node) => String(node.id).startsWith(TRACKING_GROUP_PREFIX));
      if (!hasLegacy || hasGroups) return { nodes, edges };
      const migratedNodes = splitTrackingGroups(nodes, context.branch, context.rows, context.mapping);
      const ids = sourceIdSet(trackingSources(migratedNodes));
      return {
        nodes: migratedNodes,
        edges: remapTrackingEdges(edges, ids),
      };
    };

    /* Đồ thị đã lưu thì giữ sắp đặt, nhưng tách node Tracking cũ thành nhóm màu. */
    if (graph?.nodes?.length) {
      const parsed = fromJson(graph);
      const freshForm = formLayout ? formTableFromLayout(formMeta, formLayout, { x: 480, y: 0 }) : null;
      const migrated = migrateTrackingGroups(parsed.nodes, parsed.edges);
      const built = refreshGraph(migrated.nodes, migrated.edges, freshForm, rules);
      set({ nodes: built.nodes, edges: built.edges, selection: null, undoStack: [], undoEdge: null });
      return;
    }

    const nodes = [];
    if (trackingBranch && tracking?.sheet) {
      const branch = (trackingBranch.children || []).find((sb) => sb.sheetName === tracking.sheet.name);
      if (branch) {
        nodes.push(...trackingGroupTables(branch, tracking.sheet.rows, mapping || {}, { x: 0, y: 0 }));
      }
    }

    const target = formLayout
      ? formTableFromLayout(formMeta, formLayout, { x: 480, y: 0 })
      : formTable(formMeta, { x: 480, y: 0 });
    nodes.push(target);

    /*
     * Dự án mới: mặc định, cộng bộ luật nếu người dùng chọn áp một đơn mapping
     * có sẵn. Đây là chỗ "logic đã set up dùng lại cho phiên sau" thành hiện thực.
     */
    set({ nodes, edges: refreshGraph(nodes, [], null, rules).edges, selection: null, undoStack: [], undoEdge: null });
  },

  /* --------------------------------------------- sửa ô trong bảng tính */

  /**
   * Sửa một ô của sheet đã nạp.
   *
   * Ghi thẳng vào bản đọc trong bộ nhớ, **không** vào file gốc: file đã nạp
   * phải y nguyên như lúc bàn giao. Nhưng sửa xong thì chấm điểm và cửa sổ xem
   * thử phải thấy ngay — nếu không, người dùng sửa một ô rồi vẫn thấy cảnh báo
   * cũ và không biết mình đã sửa được hay chưa.
   *
   * `originalRows` giữ bản gốc để còn trả về được, và để lưới đánh dấu ô nào là
   * số liệu gốc, ô nào là chỉnh tay.
   */
  editCell(fileId, sheetName, row, col, value) {
    const key = `${fileId}::${sheetName}`;
    const sheet = get().sheets.get(key);
    if (!sheet) return;

    if (!sheet.originalRows) sheet.originalRows = sheet.rows.map((r) => [...r]);
    const rows = [...sheet.rows];
    rows[row] = [...(rows[row] || [])];
    rows[row][col] = value;
    const next = { ...sheet, rows };

    /*
     * Cùng một sheet nằm ở hai chỗ: bản đồ `sheets` để tra nhanh theo toạ độ,
     * và mảng `workbook.sheets` mà cửa sổ lưới đọc. Chỉ thay một bên thì ô vừa
     * sửa được đánh dấu "đã sửa" nhưng vẫn hiện giá trị cũ — người dùng gõ mà
     * không thấy gì đổi, và không biết mình đã sửa được hay chưa.
     */
    const sheets = new Map(get().sheets);
    sheets.set(key, next);

    const workbooks = new Map(get().workbooks);
    const book = workbooks.get(fileId);
    if (book) {
      workbooks.set(fileId, {
        ...book,
        sheets: book.sheets.map((sh) => (sh.name === sheetName ? next : sh)),
      });
    }

    const cellEdits = new Map(get().cellEdits);
    const forSheet = { ...(cellEdits.get(key) || {}) };
    const original = sheet.originalRows[row]?.[col] ?? '';
    if (value === original) delete forSheet[`${row}:${col}`];
    else forSheet[`${row}:${col}`] = value;
    cellEdits.set(key, forSheet);

    set({ sheets, workbooks, cellEdits });
  },

  resetCell(fileId, sheetName, row, col) {
    const key = `${fileId}::${sheetName}`;
    const sheet = get().sheets.get(key);
    if (!sheet?.originalRows) return;
    get().editCell(fileId, sheetName, row, col, sheet.originalRows[row]?.[col] ?? '');
  },

  /* ------------------------------------------------- gộp / rã nhóm bảng */

  /**
   * Gộp các bảng đang chọn thành một nhóm. Ctrl+G.
   *
   * Chỉ gộp bảng, không gộp bước biến đổi hay kiểm tra — chúng là một luồng
   * đơn, gộp lại thì mất luôn ý nghĩa thứ tự.
   */
  groupSelected() {
    const chosen = chosenNodes(get()).filter((n) => n.type === 'table');
    if (chosen.length < 2) {
      set({ message: 'Chọn từ hai bảng trở lên rồi Ctrl+G. Giữ Shift và bấm để chọn thêm.' });
      return null;
    }

    const members = chosen.map((n) => ({
      id: n.id,
      title: n.data.title,
      subtitle: n.data.subtitle,
      kind: n.data.kind,
      folderId: n.data.folderId,
      fileId: n.data.fileId,
      sheetName: n.data.sheetName,
      position: n.position,
      fields: n.data.fields || [],
    }));

    const id = uid('grp');
    /* Mỗi trường mang theo nguồn của chính nó, vì bảng gộp không còn một nguồn duy nhất. */
    const fields = members.flatMap((m) => m.fields.map((f) => ({
      ...f,
      key: inGroupKey(m.id, f.key),
      groupOf: m.title,
      fileId: f.fileId ?? m.fileId,
      sheetName: f.sheetName ?? m.sheetName,
    })));

    const memberIds = new Set(members.map((m) => m.id));

    /*
     * Gộp hai bảng vốn nối với nhau thì đường nối giữa chúng thành nội bộ nhóm.
     *
     * Không vẽ được, nhưng **tuyệt đối không được bỏ đi**: gộp Tracking với
     * Form là mất trắng toàn bộ mapping, và rã nhóm cũng không lấy lại được.
     * Nên chúng được cất nguyên vẹn vào `innerEdges` và trả lại khi rã.
     */
    const inner = [];
    const edges = [];
    get().edges.forEach((e) => {
      const both = memberIds.has(e.source) && memberIds.has(e.target);
      if (both) { inner.push(e); return; }
      let next = e;
      if (memberIds.has(e.source)) next = { ...next, source: id, sourceHandle: inGroupKey(e.source, e.sourceHandle) };
      if (memberIds.has(e.target)) next = { ...next, target: id, targetHandle: inGroupKey(e.target, e.targetHandle) };
      edges.push(next === e ? e : reid(next));
    });

    const position = {
      x: Math.min(...members.map((m) => m.position.x)),
      y: Math.min(...members.map((m) => m.position.y)),
    };
    const node = {
      id,
      type: 'table',
      position,
      data: {
        kind: members.every((m) => m.kind === 'output') ? 'output' : 'source',
        title: `Nhóm ${members.length} bảng`,
        subtitle: members.map((m) => m.title).join(' + '),
        folderId: members[0].folderId,
        fields,
        members,
        innerEdges: inner,
      },
    };

    set((s) => withUndo(s, {
      nodes: [
        ...get().nodes.filter((n) => !memberIds.has(n.id)).map((n) => (n.selected ? { ...n, selected: false } : n)),
        { ...node, selected: true },
      ],
      edges,
      selection: { kind: 'node', id },
      message: `Đã gộp ${members.length} bảng thành một nhóm`
        + `${inner.length ? `. ${inner.length} đường nối nằm gọn trong nhóm nên tạm ẩn — rã nhóm là hiện lại` : ''}`
        + '. Shift+Ctrl+G để rã.',
    }, 'gộp bảng'));
    return id;
  },

  /** Rã nhóm đang chọn, trả các bảng về đúng chỗ cũ. Shift+Ctrl+G. */
  ungroupSelected() {
    const groups = chosenNodes(get()).filter((n) => n.data.members?.length);
    if (!groups.length) {
      set({ message: 'Chọn một nhóm rồi Shift+Ctrl+G.' });
      return;
    }

    let nodes = get().nodes;
    let edges = get().edges;

    groups.forEach((group) => {
      const members = group.data.members;
      /* Trường thêm vào lúc còn là nhóm vẫn phải về đúng bảng của nó. */
      const byMember = new Map(members.map((m) => [m.id, []]));
      (group.data.fields || []).forEach((f) => {
        const { memberId, key } = splitGroupKey(f.key);
        if (!byMember.has(memberId)) return;
        const { groupOf, ...rest } = f;
        byMember.get(memberId).push({ ...rest, key });
      });

      const restored = members.map((m) => ({
        id: m.id,
        type: 'table',
        selected: true,
        position: m.position,
        data: {
          kind: m.kind,
          title: m.title,
          subtitle: m.subtitle,
          folderId: m.folderId,
          fileId: m.fileId,
          sheetName: m.sheetName,
          fields: byMember.get(m.id) || [],
        },
      }));

      nodes = [...nodes.filter((n) => n.id !== group.id), ...restored];

      /* Trả lại những đường nối đã nằm gọn bên trong nhóm. */
      const back = (group.data.innerEdges || []).filter((e) => !edges.some((x) => x.id === e.id));
      edges = [...edges, ...back];

      edges = edges.map((e) => {
        let next = e;
        if (e.source === group.id) {
          const { memberId, key } = splitGroupKey(e.sourceHandle);
          if (memberId) next = { ...next, source: memberId, sourceHandle: key };
        }
        if (e.target === group.id) {
          const { memberId, key } = splitGroupKey(e.targetHandle);
          if (memberId) next = { ...next, target: memberId, targetHandle: key };
        }
        return next === e ? e : reid(next);
      });
    });

    const restored = groups.reduce((n, g) => n + (g.data.innerEdges?.length || 0), 0);
    set((s) => withUndo(s, {
      nodes,
      edges,
      selection: null,
      message: `Đã rã ${groups.length} nhóm${restored ? `, hiện lại ${restored} đường nối bên trong` : ''}.`,
    }, 'rã nhóm'));
  },

  /** Ngắt một đường nối, giữ lại để hoàn tác. */
  cutEdge(id) {
    const edge = get().edges.find((e) => e.id === id);
    if (!edge) return;
    set((s) => withUndo(s, {
      edges: s.edges.filter((e) => e.id !== id),
      undoEdge: edge,
      selection: null,
      message: 'Đã ngắt liên kết.',
    }, 'ngắt liên kết'));
  },

  /** Nối lại đường vừa ngắt. */
  undoCut() {
    const edge = get().undoEdge;
    if (!edge) return;
    set((s) => withUndo(s, {
      edges: s.edges.some((e) => e.id === edge.id) ? s.edges : [...s.edges, edge],
      undoEdge: null,
      message: 'Đã nối lại.',
    }, 'nối lại liên kết'));
  },

  /* ------------------------------------------------------------- nối */
  connect({ source, sourceHandle, target, targetHandle }) {
    if (source === target) return;
    const id = `${source}:${sourceHandle || ''}->${target}:${targetHandle || ''}`;
    if (get().edges.some((e) => e.id === id)) { set({ message: 'Hai trường này đã nối rồi.' }); return; }
    set((s) => withUndo(s, {
      /*
       * `manual` đánh dấu **người dùng tự kéo đường này**.
       *
       * Không có dấu ấy thì một đường tự kéo trông y hệt một đường tự nhận từ
       * bản `reads` đời cũ, và bộ dọn không phân biệt được cái nào đáng giữ.
       */
      edges: [...s.edges, { id, source, sourceHandle, target, targetHandle, data: { note: '', manual: true } }],
      selection: { kind: 'edge', id },
      message: 'Đã nối. Panel bên phải cho ghi rule và ghi chú.',
    }, 'nối trường'));
  },

  updateEdge(id, patch) {
    set((s) => withUndo(s, { edges: s.edges.map((e) => (e.id === id ? { ...e, data: { ...e.data, ...patch } } : e)) }, 'sửa rule/ghi chú'));
  },

  removeEdge(id) { set((s) => withUndo(s, { edges: s.edges.filter((e) => e.id !== id), selection: null }, 'xoá liên kết')); },

  onNodesChange(changes) {
    const moved = changes.some((change) => change.type === 'position' && change.dragging === false);
    set((s) => {
      const patch = { nodes: applyNodeChanges(changes, s.nodes) };
      return moved ? withUndo(s, patch, 'di chuyển node') : patch;
    });
  },
  onEdgesChange(changes) { set((s) => ({ edges: applyEdgeChanges(changes, s.edges) })); },

  report() { return audit(get().nodes, get().edges, get().sheets); },

  exportJson() { return toJson(get().nodes, get().edges, get().files); },

  importJson(doc) {
    const parsed = fromJson(doc);
    set((s) => withUndo(s, {
      nodes: parsed.nodes,
      edges: parsed.edges,
      selection: null,
      message: `Đã nạp mapping: ${parsed.nodes.length} bảng, ${parsed.edges.length} đường nối. `
        + 'Nạp file nguồn cùng tên là dữ liệu tự khớp trở lại.',
    }, 'nạp mapping JSON'));
    get().refreshTables();
  },

  reset() {
    get().workbooks.forEach((wb) => releaseWorkbook(wb));
    set((s) => withUndo(s, {
      files: [], workbooks: new Map(), sheets: new Map(), tree: [],
      nodes: [], edges: [], selection: null, connectFrom: null, message: 'Đã xoá sạch.',
    }, 'xoá sạch bàn mapping'));
  },
}));
