import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ReactFlow, Background, Controls, MiniMap, ReactFlowProvider, useReactFlow, getNodesBounds,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';

import { PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen } from 'lucide-react';

import { useCanvas, useNodeContent } from './store.js';
import { nodeTypes } from './nodes.jsx';
import Tree from './Tree.jsx';
import Inspector from './Inspector.jsx';
import FieldWindow from './FieldWindow.jsx';
import SheetWindow from './SheetWindow.jsx';
import FormPreview from './FormPreview.jsx';
import {
  STATUS, TRANSFORMS, CHECKS, lineage, toCsv, audit, suggestSource,
} from './graph.js';

/*
 * Bàn mapping.
 *
 * Ba cột: cây nguồn giữ mọi thứ đã nạp, canvas giữ những gì đang được map,
 * panel phải nói rõ mảnh đang chọn. Hai cột bên thu gọn được, vì canvas là
 * nhân vật chính — thanh công cụ và thông báo không được chiếm hàng riêng và
 * bóp chiều cao của nó, nên thông báo nổi lên trên canvas rồi tự lùi.
 */

const FOLDER_FILTER = [
  { id: 'all', label: 'Tất cả' },
  { id: 'tracking', label: 'Tracking' },
  { id: 'spec', label: 'Spec' },
  { id: 'form', label: 'Đích' },
];

const GROUP_EDGE = {
  common: '#ff9f0a',
  contract: '#ff453a',
  agreement: '#ffd60a',
  proposal: '#30d158',
  review: '#bf5af2',
};

const TRACKING_GROUP_FILTER = [
  { id: 'common', label: 'Chung', colour: GROUP_EDGE.common },
  { id: 'contract', label: 'Đề bài', colour: GROUP_EDGE.contract },
  { id: 'agreement', label: 'Hợp đồng', colour: GROUP_EDGE.agreement },
  { id: 'proposal', label: 'Đệ trình', colour: GROUP_EDGE.proposal },
  { id: 'review', label: 'Khác', colour: GROUP_EDGE.review },
];

function edgeGroupColour(edge, status) {
  const handle = String(edge.sourceHandle || edge.targetHandle || '');
  const group = handle.split('\u241F').pop().split('.')[0];
  return GROUP_EDGE[group] || STATUS[status]?.colour || STATUS.info.colour;
}

function download(name, text, mime) {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/*
 * Bàn mapping.
 *
 * `embedded` là khi nó sống bên trong tab Mapping của app chính: ở đó nguồn dữ
 * liệu đã do dự án quản, nên thanh tiêu đề riêng và các nút nạp file trong cây
 * chỉ gây nhầm — người dùng sẽ tưởng có hai chỗ nạp file khác nhau. Mọi thứ
 * còn lại giống hệt bản chạy riêng.
 */
export function Board({ embedded = false }) {
  const nodes = useCanvas((s) => s.nodes);
  const edges = useCanvas((s) => s.edges);
  const sheets = useCanvas((s) => s.sheets);
  const selection = useCanvas((s) => s.selection);
  const filter = useCanvas((s) => s.filter);
  const message = useCanvas((s) => s.message);

  const select = useCanvas((s) => s.select);
  const connect = useCanvas((s) => s.connect);
  const onNodesChange = useCanvas((s) => s.onNodesChange);
  const onEdgesChange = useCanvas((s) => s.onEdgesChange);
  const addStep = useCanvas((s) => s.addStep);
  const setFilter = useCanvas((s) => s.setFilter);
  const exportJson = useCanvas((s) => s.exportJson);
  const importJson = useCanvas((s) => s.importJson);
  const setMessage = useCanvas((s) => s.setMessage);
  const files = useCanvas((s) => s.files);
  const workbooks = useCanvas((s) => s.workbooks);
  const cellEdits = useCanvas((s) => s.cellEdits);
  const groupSelected = useCanvas((s) => s.groupSelected);
  const ungroupSelected = useCanvas((s) => s.ungroupSelected);
  const cutEdge = useCanvas((s) => s.cutEdge);
  const undoCut = useCanvas((s) => s.undoCut);
  const undoEdge = useCanvas((s) => s.undoEdge);
  const undoGraph = useCanvas((s) => s.undoGraph);
  const undoStack = useCanvas((s) => s.undoStack);
  const updateEdge = useCanvas((s) => s.updateEdge);
  const removeField = useCanvas((s) => s.removeField);
  const removeNode = useCanvas((s) => s.removeNode);
  const addFromTree = useCanvas((s) => s.addFromTree);
  const editCell = useCanvas((s) => s.editCell);
  const resetCell = useCanvas((s) => s.resetCell);

  const [showIssues, setShowIssues] = useState(false);
  /*
   * Thu/mở và bề rộng hai panel được **nhớ** (1.3.22, user 14/10).
   *
   * Bàn nhúng trong app ẩn thanh công cụ trên cùng, nên hai nút ẩn/hiện panel
   * nằm trong ấy không ai bấm tới được: người dùng kẹt với hai panel chiếm chỗ
   * mà không có cách nào thu lại. Nay mỗi mép có một tay nắm — kéo để đổi rộng,
   * bấm để thu — và lựa chọn ở lại qua các lần mở app.
   */
  const remember = (key, fallback) => {
    try {
      const saved = localStorage.getItem(key);
      if (saved !== null) return saved === '1';
    } catch { /* ignore */ }
    return fallback;
  };
  const [showTree, setShowTree] = useState(() => remember('timat-canvas-tree-open', true));
  const [showIns, setShowIns] = useState(() => remember('timat-canvas-ins-open', true));
  const [treeW, setTreeW] = useState(() => {
    try { return Math.min(420, Math.max(180, Number(localStorage.getItem('timat-canvas-tree-w')) || 260)); } catch { return 260; }
  });
  useEffect(() => {
    try { localStorage.setItem('timat-canvas-tree-open', showTree ? '1' : '0'); } catch { /* ignore */ }
  }, [showTree]);
  useEffect(() => {
    try { localStorage.setItem('timat-canvas-ins-open', showIns ? '1' : '0'); } catch { /* ignore */ }
  }, [showIns]);
  const [insW, setInsW] = useState(() => {
    try { return Math.min(560, Math.max(240, Number(localStorage.getItem('timat-canvas-inspector-w')) || 320)); } catch { return 320; }
  });
  const [toast, setToast] = useState('');
  const [fieldWin, setFieldWin] = useState(null);   // { nodeId, fieldKey }
  const [sheetWin, setSheetWin] = useState(null);   // { fileId, sheetName }
  const [showPreview, setShowPreview] = useState(false);
  const { fitView, setViewport, getNodes } = useReactFlow();
  const seenCount = useRef(0);

  const content = useNodeContent(nodes);
  const report = useMemo(() => audit(content, edges, sheets), [content, edges, sheets]);

  /* Thông báo nổi lên rồi tự lùi, thay vì nằm mãi và chiếm chỗ. */
  useEffect(() => {
    if (!message) return undefined;
    setToast(message);
    const timer = setTimeout(() => setToast(''), 5200);
    return () => clearTimeout(timer);
  }, [message]);

  /*
   * Đồ thị vừa đổi thì đưa khung nhìn về vừa đủ, có chuyển động.
   *
   * Theo dõi cả *danh tính* các node chứ không chỉ số lượng: nạp lại cùng một
   * file cho ra đúng số node cũ, và nếu chỉ đếm thì khung nhìn đứng yên trong
   * khi bảng thứ hai nằm ngoài mép — trông như nó biến mất.
   */
  /*
   * Khoá hình dạng gồm cả *số trường* của mỗi bảng, không chỉ id.
   *
   * Nạp form mẫu làm bảng đích nở từ 14 dòng lên 24 mà id không đổi. Nếu chỉ
   * theo id thì khung nhìn đứng yên, bảng cao lên và bảng bên cạnh rơi ra khỏi
   * mép — trông y như nó biến mất.
   */
  const shape = nodes.map((n) => `${n.id}:${n.data.fields?.length ?? 0}`).join('|');

  /**
   * Đưa cả đồ thị vào khung, **neo về mép trên** thay vì căn giữa.
   *
   * `fitView` của React Flow luôn căn giữa. Bảng đích cao hơn khung ở mức phóng
   * tối thiểu, nên phần bị cắt rơi vào cả trên lẫn dưới — và cái mất ở trên
   * chính là tiêu đề bảng cùng hai nút của nó. Chiều ngang vẫn căn giữa vì ở đó
   * luôn đủ chỗ.
   *
   * Mức phóng không xuống dưới 0.75: thấp hơn thì điểm neo 13px co lại còn
   * không bấm trúng, mà không bấm trúng thì không nối được gì.
   */
  const fitTop = useCallback(() => {
    const stage = document.querySelector('.canvas-stage');
    /*
     * `getNodes()` chứ không phải `nodes` của store.
     *
     * `getNodesBounds` đo theo kích thước React Flow **đã đo được**; node thô
     * từ store chưa có kích thước ấy nên khung bao trả về rỗng, và cả hàm này
     * lặng lẽ rơi về nhánh dự phòng. Nhìn từ ngoài chỉ thấy canvas thu bé tí mà
     * không hiểu vì sao.
     */
    const bounds = getNodesBounds(getNodes());
    if (!stage || !bounds.width || !stage.clientWidth) {
      fitView({ duration: 520, padding: 0.16, minZoom: 0.75 });
      return;
    }

    const pad = 28;
    const zoom = Math.min(1, Math.max(0.75, Math.min(
      (stage.clientWidth - pad * 2) / bounds.width,
      (stage.clientHeight - pad * 2) / bounds.height,
    )));
    const tall = bounds.height * zoom > stage.clientHeight - pad * 2;
    setViewport({
      x: (stage.clientWidth - bounds.width * zoom) / 2 - bounds.x * zoom,
      y: tall ? pad - bounds.y * zoom : (stage.clientHeight - bounds.height * zoom) / 2 - bounds.y * zoom,
      zoom,
    }, { duration: 520 });
  }, [getNodes, fitView, setViewport]);

  useEffect(() => {
    if (!nodes.length || shape === seenCount.current) return undefined;
    seenCount.current = shape;
    /*
     * `minZoom` là để giữ điểm neo còn bắt được — `maxZoom` chặn phóng to, không
     * chặn thu nhỏ.
     *
     * Bảng đích cao 24 dòng; ép cả hai lọt khung là canvas thu về ~0.45, và một
     * điểm neo 13px co lại còn 6px trên màn hình — nhỏ đúng bằng cái đã khiến
     * không ai kéo nổi. Thà dừng ở 0.75 rồi để người dùng kéo rê tìm hàng.
     */
    /*
     * Đợi tới khi đo được rồi mới căn khung.
     *
     * React Flow đo kích thước node sau khi dựng hình, và trong tab Mapping của
     * app chính thì khung chứa cũng chỉ có bề rộng thật sau khi tab hiện ra.
     * Căn sớm một nhịp là rơi vào nhánh dự phòng, và người dùng thấy canvas thu
     * bé tí mà không hiểu vì sao. Thử lại vài nhịp, rồi thôi.
     */
    let tries = 0;
    let timer = null;
    const attempt = () => {
      const stage = document.querySelector('.canvas-stage');
      const ready = stage?.clientWidth > 0 && getNodesBounds(getNodes()).width > 0;
      if (ready || tries > 12) { fitTop(); return; }
      tries += 1;
      timer = setTimeout(attempt, 120);
    };
    timer = setTimeout(attempt, 120);
    return () => clearTimeout(timer);
  }, [shape, fitTop, getNodes]);


  /*
   * Phím tắt.
   *
   * Ctrl+G gộp, Shift+Ctrl+G rã — đúng cặp phím mà mọi công cụ dàn trang dùng,
   * nên không phải học lại. Chỉ nghe khi con trỏ không nằm trong ô nhập: gõ chữ
   * "g" vào ghi chú mà canvas nhảy đi gộp nhóm thì tệ hơn là không có phím tắt.
   */
  useEffect(() => {
    function onKey(event) {
      const el = event.target;
      const typing = el?.matches?.('input, textarea, select, [contenteditable="true"]');

      if (event.key === 'Escape') {
        if (fieldWin) { setFieldWin(null); return; }
        if (sheetWin) { setSheetWin(null); return; }
        return;
      }
      if (typing) return;

      const meta = event.ctrlKey || event.metaKey;
      if (meta && event.key.toLowerCase() === 'g') {
        event.preventDefault();
        if (event.shiftKey) ungroupSelected();
        else groupSelected();
        return;
      }
      if (meta && event.key.toLowerCase() === 'z' && ((undoStack?.length || 0) || undoEdge)) {
        event.preventDefault();
        if (!(undoStack?.length && undoGraph())) undoCut();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [groupSelected, ungroupSelected, undoGraph, undoCut, undoStack, undoEdge, fieldWin, sheetWin]);

  /* Kéo một nhánh từ cây thả xuống canvas: thêm đúng nhánh đó vào bàn. */
  const onDrop = useCallback((event) => {
    event.preventDefault();
    const raw = event.dataTransfer.getData('application/x-timat-leaf');
    if (!raw) return;
    try { addFromTree(JSON.parse(raw)); } catch { setMessage('Không đọc được nhánh vừa thả.'); }
  }, [addFromTree, setMessage]);

  const openSheetFor = useCallback((node) => {
    if (!node?.data?.fileId || !node?.data?.sheetName) {
      setMessage('Bảng này gộp từ nhiều sheet — mở từ cửa sổ chi tiết của một trường.');
      return;
    }
    setSheetWin({ fileId: node.data.fileId, sheetName: node.data.sheetName });
  }, [setMessage]);

  /*
   * Chọn một dòng thì thấy **đúng những dòng nó nối tới**.
   *
   * Trước đây chọn một trường chỉ làm dịu những *bảng* nằm ngoài đường đi — mà
   * cả hai bảng đều nằm trên đường đi, nên thực tế không dịu gì cả: người dùng
   * nhìn 48 ô đích và không biết ô nào đang ăn vào dòng mình vừa bấm. Đây là
   * phần thiếu: tập ô ở đầu bên kia, tính theo từng cổng nối chứ không theo bảng.
   */
  const linked = useMemo(() => {
    if (selection?.kind !== 'field') return null;
    const partners = new Set();
    const edgeIds = new Set();
    edges.forEach((edge) => {
      if (edge.source === selection.id && edge.sourceHandle === selection.field) {
        partners.add(`${edge.target}::${edge.targetHandle}`);
        edgeIds.add(edge.id);
      }
      if (edge.target === selection.id && edge.targetHandle === selection.field) {
        partners.add(`${edge.source}::${edge.sourceHandle}`);
        edgeIds.add(edge.id);
      }
    });
    return { partners, edgeIds, at: `${selection.id}::${selection.field}` };
  }, [selection, edges]);

  const trail = useMemo(() => {
    if (selection?.kind === 'node') return lineage(content, edges, selection.id);
    if (selection?.kind === 'field') return lineage(content, edges, selection.id, selection.field);
    return null;
  }, [selection, content, edges]);

  /* Bên nào đang ở phía nào: chỉ đổi khi kéo bảng vượt qua nhau, nên gói thành một chuỗi. */
  const flipKey = (() => {
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const out = [];
    edges.forEach((edge) => {
      const source = byId.get(edge.source);
      const target = byId.get(edge.target);
      if (!source || !target) return;
      if ((source.position?.x || 0) > (target.position?.x || 0)) out.push(`${source.id}\u241F${target.id}`);
    });
    return [...new Set(out)].join('\u241E');
  })();

  /*
   * Phần **nội dung** của từng thẻ, tách khỏi toạ độ.
   *
   * Dựng lại `data` mỗi nhịp kéo thì `memo` của thẻ vô dụng: bảng đứng yên vẫn vẽ
   * lại. Tách ra, bảng đang kéo chỉ đổi toạ độ, bảng còn lại không đụng tới.
   */
  const viewParts = useMemo(() => {
    const flipSource = new Set();
    const flipTarget = new Set();
    flipKey.split('\u241E').filter(Boolean).forEach((pair) => {
      const [source, target] = pair.split('\u241F');
      flipSource.add(source);
      flipTarget.add(target);
    });
    return new Map(content.map((n) => {
    const status = report.nodeStatus.get(n.id) || 'info';
    const hiddenGroups = new Set(filter.hiddenGroups || []);
    /*
     * Lọc làm *mờ*, không ẩn.
     *
     * Mọi bảng phải ở lại trên cùng một mặt bàn thì mới nối được: chọn "Tracking"
     * mà bảng Form biến mất thì không còn gì để kéo sang. Nên bộ lọc chỉ làm nổi
     * thứ đang quan tâm và dịu thứ còn lại.
     */
    const offTrail = trail ? !trail.nodes.has(n.id) : false;
    const offFolder = filter.folder !== 'all' && n.data.folderId !== filter.folder;

    const extra = {};
    if (n.type === 'table') {
      /* Trạng thái nằm ở từng trường, nên bảng nhận cả bản đồ trạng thái. */
      const map = {};
      (n.data.fields || []).forEach((f) => { map[f.key] = report.fieldStatus.get(`${n.id}::${f.key}`) || 'info'; });
      extra.fieldStatus = map;
      extra.visibleFields = (n.data.fields || []).filter((f) => !hiddenGroups.has(f.zone || String(f.key).split('.')[0]));
      extra.activeField = selection?.kind === 'field' && selection.id === n.id ? selection.field : null;
      if (flipSource.has(n.id)) extra.sourcePosition = 'left';
      if (flipTarget.has(n.id)) extra.targetPosition = 'right';
      /* Những dòng của **bảng này** đang nối tới dòng vừa chọn ở bảng kia. */
      extra.linkedFields = linked
        ? (n.data.fields || []).filter((f) => linked.partners.has(`${n.id}::${f.key}`)).map((f) => f.key)
        : null;
    }
    if (n.type === 'transform') extra.ruleLabel = TRANSFORMS[n.data.rule]?.label;
    if (n.type === 'validation') extra.checkLabel = CHECKS[n.data.check]?.label;

    return [n.id, {
      /*
       * Chọn nhiều bảng phải nhìn thấy được.
       *
       * `n.selected` là do React Flow ghi vào khi Shift+bấm; ghi đè nó bằng ô
       * chọn đơn của panel thì Ctrl+G vẫn gộp đúng nhưng người dùng không thấy
       * mình đang chọn những gì — nhấn phím rồi mới biết là gộp nhầm.
       */
      selected: selection?.kind === 'node' && selection.id === n.id,
      /*
       * Hai mức dịu khác nhau. Lần theo một đường thì mọi thứ ngoài đường ấy lùi
       * hẳn (`is-dim`). Lọc theo nhóm thì chỉ lùi nửa bước (`is-soft`): bảng kia
       * vẫn phải đọc được và thả được đường nối vào.
       */
      className: [offTrail ? 'is-dim' : '', offFolder ? 'is-soft' : ''].filter(Boolean).join(' '),
      data: { ...n.data, ...extra, status, note: report.nodeNote.get(n.id), statusFilter: filter.status },
    }];
    }));
  }, [content, flipKey, report, filter, trail, selection, linked]);

  const viewNodes = useMemo(() => nodes.map((n) => {
    const part = viewParts.get(n.id);
    return { ...n, ...part, selected: Boolean(n.selected) || part.selected };
  }), [nodes, viewParts]);

  const viewEdges = useMemo(() => edges.map((e) => {
    const status = report.edgeStatus.get(e.id) || 'info';
    const hiddenGroups = new Set(filter.hiddenGroups || []);
    const group = String(e.sourceHandle || e.targetHandle || '').split('\u241F').pop().split('.')[0];
    /*
     * Chọn một dòng thì chỉ đường của **chính dòng ấy** sáng. Dùng `trail` ở
     * đây là sáng cả cụm, vì truy vết đi hết cả đồ thị.
     */
    const dim = hiddenGroups.has(group) || (linked ? !linked.edgeIds.has(e.id) : (trail ? !trail.edges.has(e.id) : false));
    const lit = linked ? linked.edgeIds.has(e.id) : false;
    const chosen = selection?.kind === 'edge' && selection.id === e.id;
    return {
      ...e,
      /*
       * Đường cong nối **thẳng từ cổng này sang cổng kia**.
       *
       * `smoothstep` bẻ góc vuông và gom mọi đường vào chung một trục dọc, nên
       * bốn mươi đường trông như một bó dây: nhìn vào không nói được dòng nguồn
       * nào chạy tới ô đích nào. Đường cong tách ra từ đúng điểm nối của từng
       * dòng, và đó là thứ người dùng cần thấy để sửa mối nối.
       */
      type: 'default',
      animated: status === 'ok',
      selected: chosen,
      style: {
        stroke: edgeGroupColour(e, status),
        strokeWidth: chosen || lit ? 2.6 : 1.6,
        opacity: hiddenGroups.has(group) ? 0.02 : dim ? 0.08 : 1,
        transition: 'opacity .3s ease, stroke-width .15s ease',
      },
      label: e.data?.note ? e.data.note.slice(0, 26) : undefined,
      labelStyle: { fill: '#e6e9ef', fontSize: 10.5 },
      labelBgStyle: { fill: '#212429', fillOpacity: 0.94 },
      labelBgPadding: [5, 3],
      labelBgBorderRadius: 5,
    };
  }), [edges, report, trail, selection, linked]);

  const onNodeClick = useCallback((event, node) => {
    /* Nút trên tiêu đề bảng tự lo phần việc của nó, không được chọn cả bảng theo. */
    const action = event.target.closest?.('[data-act]');
    if (action) {
      event.stopPropagation();
      if (action.dataset.act === 'close') removeNode(node.id);
      if (action.dataset.act === 'sheet') openSheetFor(node);
      return;
    }

    /*
     * Bấm một dòng: **chỉ chọn**, để xem nó nối đi đâu.
     *
     * Trước đây một cú bấm vừa chọn vừa mở cửa sổ chi tiết, mà cửa sổ ấy che
     * mất chính phần canvas vừa được tô sáng — tức là thao tác dùng để lần theo
     * mối nối lại tự che đi thứ nó vừa chỉ ra. Nay cửa sổ chuyển sang bấm đúp:
     * xem thì một nhịp, sửa thì hai.
     */
    const row = event.target.closest?.('[data-field]');
    if (row && node.type === 'table') {
      select({ kind: 'field', id: node.id, field: row.dataset.field });
      return;
    }
    select({ kind: 'node', id: node.id });
  }, [select, removeNode, openSheetFor]);

  /*
   * Bấm đúp mở cửa sổ chi tiết. Panel bên phải chỉ đủ chỗ cho một dòng tóm tắt;
   * mọi thứ đáng sửa — ghi chú của từng đường nối, giá trị thật, bỏ trường —
   * cần cửa sổ riêng.
   */
  const onNodeDoubleClick = useCallback((event, node) => {
    const row = event.target.closest?.('[data-field]');
    if (!row || node.type !== 'table') return;
    event.stopPropagation();
    select({ kind: 'field', id: node.id, field: row.dataset.field });
    setFieldWin({ nodeId: node.id, fieldKey: row.dataset.field });
  }, [select]);

  /* Bấm vào một đường nối là **ngắt** nó. Nhầm thì Ctrl+Z, hoặc bấm Hoàn tác trên thông báo. */
  const onEdgeClick = useCallback((event, edge) => {
    event.stopPropagation();
    cutEdge(edge.id);
  }, [cutEdge]);

  const winNode = fieldWin && nodes.find((n) => n.id === fieldWin.nodeId);
  const winField = winNode && (winNode.data.fields || []).find((f) => f.key === fieldWin.fieldKey);
  const winBook = sheetWin && workbooks.get(sheetWin.fileId);

  /*
   * Mở lưới mà không có workbook thì phải nói ra.
   *
   * Trước đó nút chỉ im lặng không làm gì — thứ tệ nhất một nút có thể làm, vì
   * người dùng không biết là hỏng hay là mình bấm trượt.
   */
  useEffect(() => {
    if (sheetWin && !winBook) {
      setMessage(`Chưa nạp được bảng tính của ${sheetWin.fileId}. Nạp lại file rồi mở lại.`);
      setSheetWin(null);
    }
  }, [sheetWin, winBook, setMessage]);

  const issues = report.issues;

  return (
    <div className={`canvas-app${embedded ? ' is-embedded' : ''}`}>
      <header className="canvas-top">
        <span className="brand-mark">MAP</span>
        <div className="canvas-title">
          <strong>Bàn mapping dữ liệu Excel</strong>
          <small>Bấm một nhánh bên trái để đưa ra canvas, rồi nối tới đích</small>
        </div>
        <div className="canvas-spacer" />

        <div className="tool-group">
          <button
            type="button"
            className={`chip${showPreview ? ' is-on' : ''}`}
            onClick={() => setShowPreview(!showPreview)}
            title="Xem thử form sẽ nhận gì sau mapping"
          >
            Xem thử
          </button>
          <button type="button" className="chip" onClick={() => groupSelected()} title="Gộp các bảng đang chọn (Ctrl+G)">
            Gộp
          </button>
          <button type="button" className="chip" onClick={() => ungroupSelected()} title="Rã nhóm đang chọn (Shift+Ctrl+G)">
            Rã
          </button>
        </div>

        <div className="tool-group">
          <button
            type="button"
            className="chip"
            onClick={() => { if (!(undoStack?.length && undoGraph())) undoCut(); }}
            disabled={!undoStack?.length && !undoEdge}
            title="Hoàn tác thao tác mapping gần nhất (Ctrl+Z)"
          >
            Hoàn tác
          </button>
          <button type="button" className="chip" onClick={() => addStep('transform')}>+ Biến đổi</button>
          <button type="button" className="chip" onClick={() => addStep('validation')}>+ Kiểm tra</button>
        </div>

        <div className="tool-group">
          <button
            type="button"
            className="chip"
            onClick={() => download('mapping.json', JSON.stringify(exportJson(), null, 2), 'application/json')}
          >
            JSON
          </button>
          <button
            type="button"
            className="chip"
            onClick={() => download('mapping.csv', toCsv(nodes, edges, report), 'text/csv;charset=utf-8')}
          >
            CSV
          </button>
          <label className="chip" title="Nạp lại một file mapping đã lưu">
            Nạp
            <input
              type="file"
              accept=".json"
              onChange={async (event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (!file) return;
                try { importJson(JSON.parse(await file.text())); } catch (error) { setMessage(error.message); }
              }}
            />
          </label>
        </div>
      </header>

      {/*
        Bề rộng hai panel tính ngay tại đây, **kể cả lúc ẩn** (1.3.23).

        1.3.22 ghi `--tree-w: 260px` vào style inline rồi trông vào luật CSS
        `.canvas-body[data-tree="off"] { --tree-w: 0px }` để thu panel. Biến
        inline thắng mọi luật trong stylesheet, nên cột cây nguồn đứng nguyên
        260px dù `data-tree` đã là "off": bấm ẩn thì chữ trên nút đổi mà màn
        hình không đổi — `gridTemplateColumns` đo được "260px 18px 529.6px" cả
        trước lẫn sau khi bấm. Đó là lý do thật của câu "2 cửa sổ vẫn chưa có
        tính năng ẩn": nút có, nhưng nó chưa bao giờ ẩn được gì.
      */}
      <div
        className="canvas-body"
        data-tree={showTree ? 'on' : 'off'}
        data-ins={showIns ? 'on' : 'off'}
        style={{ '--ins-w': `${showIns ? insW : 0}px`, '--tree-w': `${showTree ? treeW : 0}px` }}
      >
        <Tree readOnly={embedded} />

        <div
          className="tree-resizer"
          title={showTree ? 'Kéo để đổi rộng · bấm để thu cây nguồn' : 'Bấm để mở lại cây nguồn'}
          onPointerDown={(event) => {
            if (!showTree) return;
            event.preventDefault();
            const startX = event.clientX;
            const startW = treeW;
            let moved = false;
            const move = (moveEvent) => {
              if (Math.abs(moveEvent.clientX - startX) > 2) moved = true;
              const next = Math.min(420, Math.max(180, startW + (moveEvent.clientX - startX)));
              setTreeW(next);
              try { localStorage.setItem('timat-canvas-tree-w', String(next)); } catch { /* ignore */ }
            };
            const up = () => {
              window.removeEventListener('pointermove', move);
              window.removeEventListener('pointerup', up);
              if (!moved) setShowTree(false);
            };
            window.addEventListener('pointermove', move);
            window.addEventListener('pointerup', up);
          }}
          onClick={() => { if (!showTree) setShowTree(true); }}
        >
          <span className="panel-grip">{showTree ? '‹' : '›'}</span>
        </div>

        <main className="canvas-main">
          <div className="canvas-toolbar">
            <div className="tool-group panel-switch">
              <button
                type="button"
                className={`chip${showTree ? '' : ' is-off'}`}
                onClick={() => setShowTree(!showTree)}
                title="Cây nguồn bên trái — ẩn đi để lấy chỗ cho canvas"
              >
                {showTree ? <PanelLeftClose size={13} /> : <PanelLeftOpen size={13} />}
                {showTree ? 'Ẩn cây nguồn' : 'Hiện cây nguồn'}
              </button>
              <button
                type="button"
                className={`chip${showIns ? '' : ' is-off'}`}
                onClick={() => setShowIns(!showIns)}
                title="Bảng chi tiết bên phải — ẩn đi để lấy chỗ cho canvas"
              >
                {showIns ? <PanelRightClose size={13} /> : <PanelRightOpen size={13} />}
                {showIns ? 'Ẩn chi tiết' : 'Hiện chi tiết'}
              </button>
            </div>
            <div className="tool-group">
              {FOLDER_FILTER.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className={`chip${filter.folder === f.id ? ' is-on' : ''}`}
                  onClick={() => setFilter({ folder: filter.folder === f.id ? 'all' : f.id })}
                  title="Làm nổi nhóm này — không ẩn bảng nào"
                >
                  {f.label}
                </button>
              ))}
            </div>
            <div className="tool-group group-filter" aria-label="Ẩn hiện nhóm nguồn Tracking">
              {TRACKING_GROUP_FILTER.map((g) => {
                const hidden = (filter.hiddenGroups || []).includes(g.id);
                return (
                  <button
                    key={g.id}
                    type="button"
                    className={`chip group-chip${hidden ? '' : ' is-on'}`}
                    onClick={() => {
                      const next = new Set(filter.hiddenGroups || []);
                      if (next.has(g.id)) next.delete(g.id);
                      else next.add(g.id);
                      setFilter({ hiddenGroups: [...next] });
                    }}
                    title={hidden ? `Hiện nhóm ${g.label}` : `Ẩn nhóm ${g.label}`}
                  >
                    <i style={{ background: g.colour }} />
                    {g.label}
                  </button>
                );
              })}
            </div>
            <div className="tool-group">
              <button
                type="button"
                className={`chip${filter.status === 'all' ? ' is-on' : ''}`}
                onClick={() => setFilter({ status: 'all' })}
              >
                Mọi trạng thái
              </button>
              {['error', 'missing', 'warn'].map((key) => (
                <button
                  key={key}
                  type="button"
                  className={`chip${filter.status === key ? ' is-on' : ''}`}
                  onClick={() => setFilter({ status: key })}
                  title={STATUS[key].label}
                >
                  <i style={{ background: STATUS[key].colour }} />
                  <b>{report.rank[key]}</b>
                </button>
              ))}
            </div>
          </div>

          <div
            className="canvas-stage"
            onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; }}
            onDrop={onDrop}
          >
            <ReactFlow
              nodes={viewNodes}
              edges={viewEdges}
              nodeTypes={nodeTypes}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onConnect={(c) => connect(c)}
              onNodeClick={onNodeClick}
              onNodeDoubleClick={onNodeDoubleClick}
              onEdgeClick={onEdgeClick}
              onPaneClick={() => select(null)}
              fitView
              multiSelectionKeyCode="Shift"
              minZoom={0.12}
              maxZoom={2}
              proOptions={{ hideAttribution: true }}
            >
              <Background gap={20} size={1} color="rgba(255,255,255,0.06)" />
              <Controls showInteractive={false} showFitView={false} position="top-left">
                <button type="button" onClick={fitTop} title="Vừa khung, giữ tiêu đề bảng ở trên">⤢</button>
              </Controls>
              <MiniMap
                pannable
                zoomable
                position="bottom-right"
                nodeColor={(n) => STATUS[report.nodeStatus.get(n.id) || 'info'].colour}
                maskColor="rgba(0,0,0,0.6)"
              />
            </ReactFlow>

            {issues.length > 0 && showIssues && (
              <div className="overlay issue-panel">
                <header>
                  <strong>{issues.length} điểm cần xem</strong>
                  <button type="button" onClick={() => setShowIssues(false)}>Thu gọn</button>
                </header>
                <ul>
                  {issues.slice(0, 20).map((issue, at) => {
                    const target = issue.field ? nodes.find((n) => n.id === issue.id) : null;
                    const field = (target?.data?.fields || []).find((f) => f.key === issue.field) || null;
                    const goi = issue.status === 'missing' && field ? suggestSource(nodes, field) : null;
                    return (
                      <li key={`${issue.id}-${at}`}>
                        <button
                          type="button"
                          onClick={() => select(issue.field
                            ? { kind: 'field', id: issue.id, field: issue.field }
                            : { kind: 'node', id: issue.id })}
                        >
                          <i style={{ background: STATUS[issue.status].colour }} />
                          {issue.text}
                        </button>
                        {goi && (
                          <button
                            type="button"
                            className="issue-fix"
                            title={`Nối cột "${goi.label}" vào ô này. Bấm là nối ngay — sai thì Ctrl+Z hoàn tác.`}
                            onClick={() => {
                              connect({ source: goi.node, sourceHandle: goi.handle, target: issue.id, targetHandle: issue.field });
                              setToast(`Đã nối "${goi.label}" → ${field.label}. Ctrl+Z để hoàn tác.`);
                            }}
                          >
                            Nối từ “{goi.label}”
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {issues.length > 0 && !showIssues && (
              <button type="button" className="overlay issue-badge" onClick={() => setShowIssues(true)}>
                <i style={{ width: 7, height: 7, borderRadius: '50%', background: STATUS[issues[0].status].colour }} />
                {issues.length} điểm cần xem
              </button>
            )}

            {toast && (
              <div className="overlay toast">
                {toast}
                {undoEdge && <button type="button" className="toast-undo" onClick={undoCut}>Hoàn tác</button>}
              </div>
            )}

            {showPreview && (
              <FormPreview
                nodes={nodes}
                edges={edges}
                sheets={sheets}
                onClose={() => setShowPreview(false)}
                onPick={(cell) => setFieldWin({ nodeId: cell.tableId, fieldKey: cell.key })}
              />
            )}
          </div>
        </main>

        <div
          className="ins-resizer"
          title={showIns ? 'Kéo để đổi rộng · bấm để thu panel chi tiết' : 'Bấm để mở lại panel chi tiết'}
          onPointerDown={(event) => {
            if (!showIns) return;
            event.preventDefault();
            const startX = event.clientX;
            const startW = insW;
            let moved = false;
            const move = (moveEvent) => {
              if (Math.abs(moveEvent.clientX - startX) > 2) moved = true;
              const next = Math.min(560, Math.max(240, startW - (moveEvent.clientX - startX)));
              setInsW(next);
              try { localStorage.setItem('timat-canvas-inspector-w', String(next)); } catch { /* ignore */ }
            };
            const up = () => {
              window.removeEventListener('pointermove', move);
              window.removeEventListener('pointerup', up);
              if (!moved) setShowIns(false);
            };
            window.addEventListener('pointermove', move);
            window.addEventListener('pointerup', up);
          }}
          onClick={() => { if (!showIns) setShowIns(true); }}
        >
          <span className="panel-grip">{showIns ? '›' : '‹'}</span>
        </div>
        <Inspector report={report} />
      </div>

      {winNode && winField && (
        <FieldWindow
          node={winNode}
          field={winField}
          nodes={nodes}
          edges={edges}
          report={report}
          onClose={() => setFieldWin(null)}
          onCut={cutEdge}
          onNote={(id, note) => updateEdge(id, { note })}
          onRule={(id, patch) => updateEdge(id, patch)}
          onRemoveField={removeField}
          onOpenSheet={(field) => setSheetWin({
            fileId: field.fileId ?? winNode.data.fileId,
            sheetName: field.sheetName ?? winNode.data.sheetName,
          })}
        />
      )}

      {sheetWin && winBook && (
        <SheetWindow
          workbook={winBook}
          fileName={files.find((f) => f.id === sheetWin.fileId)?.name}
          sheetName={sheetWin.sheetName}
          onSheet={(name) => setSheetWin({ ...sheetWin, sheetName: name })}
          onClose={() => setSheetWin(null)}
          edits={{ [sheetWin.sheetName]: cellEdits.get(`${sheetWin.fileId}::${sheetWin.sheetName}`) || {} }}
          onEditCell={(sheetName, row, col, value) => editCell(sheetWin.fileId, sheetName, row, col, value)}
          onResetCell={(sheetName, row, col) => resetCell(sheetWin.fileId, sheetName, row, col)}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ReactFlowProvider>
      <Board />
    </ReactFlowProvider>
  );
}
