import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { ReactFlowProvider } from '@xyflow/react';
import { Board } from '../canvas/App.jsx';
import { useCanvas, useNodeContent, rulesAfterEdit, refreshGraph } from '../canvas/store.js';
import MappingRules from './MappingRules.jsx';
import MatFormTable from './MatFormTable.jsx';
import { buildMappingWorkbook, rulesFromRows, SHEET_NAME } from '../canvas/mappingSheet.js';
import { formIndex, edgeToLink } from '../canvas/rules.js';
import { auditLinks, rebindTrackingSources, rebindEdges } from '../canvas/linkAudit.js';
import {
  TRACKING_GROUPS, TRACKING_TABLE, FORM_TABLE, isTrackingSource,
} from '../canvas/tree.js';

/* Không giới hạn số lượng liên kết: mapping lớn là bình thường trong MAT. */
const DAMAGE_LIMIT = Number.POSITIVE_INFINITY;
import { readWorkbook, releaseWorkbook, isReadableWorkbook } from '../xlsx.js';
import { fetchFile } from '../store.js';
import '../canvas/canvas.css';

/*
 * Tab Mapping **chính là** bàn mapping.
 *
 * Trước đây đây là hai công cụ rời: một bảng gán cột theo vùng màu ở app chính,
 * và một canvas riêng ở `canvas.html`. Hai nơi nói về cùng một việc thì sớm
 * muộn cũng nói khác nhau, và người dùng không biết nơi nào là thật.
 *
 * Nên chỗ này không nạp lại file. Nó dùng đúng workbook mà Ti-MAT đã đọc, đúng
 * sheet đã sửa ô, đúng vùng màu đã nhận — rồi dựng bàn mapping trên chính dữ
 * liệu ấy. Đồ thị được cất vào cấu hình dự án, nên chuyển tab đi rồi quay lại,
 * hay tải lại trang, vẫn còn nguyên mối nối.
 */

export default function MappingCanvas({
  project, workbook, sheet, mapping, graph, onGraphChange,
  rules, onRulesChange, onDamage, records = [], presets, appliedName, onSavePreset, onApplyPreset, onDeletePreset,
  formKey = '', formLabel = '', onToggleDefault = null, onRenamePreset = null, onDuplicatePreset = null,
  onNotice = null, isExported = null, learning = null, scorer = null, learnOn = false, onLearnOn = null, onTeach = null,
  formEdits = {}, onSaveEdit = null, onClearEdit = null, onClearMaterial = null, preview = null, specReview = {}, onSpecReview = null,
}) {
  const hydrateFromApp = useCanvas((s) => s.hydrateFromApp);
  const nodes = useNodeContent(useCanvas((s) => s.nodes));
  const edges = useCanvas((s) => s.edges);
  const exportJson = useCanvas((s) => s.exportJson);

  const [formBook, setFormBook] = useState(null);
  /* Mất nhiều mối nối cùng lúc: lưu ngay để export không chạy theo bản cũ, nhưng vẫn giữ nút hoàn tác. */
  const [pendingLoss, setPendingLoss] = useState(null);
  const [formNote, setFormNote] = useState('');
  const formFile = project?.sources?.form?.[0];

  /* Form mẫu của dự án, đọc một lần. Không có thì bàn vẫn dùng được với bộ trường mặc định. */
  useEffect(() => {
    let cancelled = false;
    if (!formFile?.storedName || !isReadableWorkbook(formFile.storedName)) {
      setFormBook(null);
      setFormNote(formFile ? 'Form mẫu không đọc được, đang dùng bộ trường mặc định.' : 'Chưa nạp form mẫu, đang dùng bộ trường mặc định.');
      return undefined;
    }
    fetchFile(project.id, 'form', formFile.storedName)
      .then((buffer) => readWorkbook(buffer, formFile.storedName))
      .then((book) => {
        if (cancelled) { releaseWorkbook(book); return; }
        setFormBook(book);
        setFormNote('');
      })
      .catch((err) => { if (!cancelled) setFormNote(`Không đọc được form mẫu: ${err.message}`); });
    return () => { cancelled = true; };
  }, [project?.id, formFile?.storedName]);

  /*
   * Nạp lại khi nguồn đổi, **không** khi đồ thị đổi.
   *
   * `graph` được đọc ở đây rồi ghi ngược lại ngay sau mỗi thao tác. Đưa nó vào
   * danh sách phụ thuộc là tạo một vòng lặp tự nạp lại chính mình sau mỗi lần
   * kéo một đường nối.
   */
  /*
   * `nonce` để dựng lại bàn theo yêu cầu — Khôi phục, Về mặc định, Áp đơn.
   * Không có nó thì `seeded` chặn mọi lần dựng lại sau lần đầu.
   */
  const [nonce, setNonce] = useState(0);
  const seed = `${project?.id}|${sheet?.name}|${formFile?.storedName || ''}|${formBook ? 'y' : 'n'}|${nonce}`;
  const seeded = useRef('');
  const rulesRef = useRef(rules);
  const graphRef = useRef(graph);
  rulesRef.current = rules;
  graphRef.current = graph;

  useEffect(() => {
    if (!workbook || !sheet || seeded.current === seed) return;
    seeded.current = seed;
    hydrateFromApp({
      tracking: { name: project?.sources?.tracking?.[0]?.name || 'Tracking', workbook, sheet },
      form: formBook ? { name: formFile.name, workbook: formBook } : null,
      mapping,
      graph,
      rules: rulesRef.current || null,
    });
  }, [seed, workbook, sheet, formBook, mapping, graph, hydrateFromApp, project, formFile]);

  const rebuild = (next) => { onRulesChange?.(next, { rebuild: true }); setNonce((n) => n + 1); };

  /*
   * Báo cáo của bàn nối thẳng từ cột (1.3.15).
   *
   * Bàn dựng từ bảng cột thật thì đơn mapping — vốn viết bằng vai trò — chỉ áp
   * được vào những ô đã có dây. Phần không áp được phải hiện ra ngay đây, cạnh
   * cái bàn, chứ không để người dùng chỉnh đơn ba lần rồi mở file xuất mới biết.
   */
  const report = useMemo(() => {
    if (!nodes.length) return null;
    try {
      return refreshGraph(nodes, edges, null, rules || null).report || null;
    } catch {
      return null;
    }
  }, [nodes, edges, rules]);

  /*
   * Soát dây: mỗi dây có trả về chữ thật không (1.3.21, user 14/10).
   *
   * “Nhiều liên kết ảo không trả về kết quả thực” — đo trên dự án 8443: 19 dây
   * trên bàn, cả 19 vẫn trỏ vào file Tracking của dự án trước, nên bản xuất
   * không có lấy một ô chữ mà bàn vẫn đủ màu. Đếm ngay tại đây, cạnh cái bàn.
   */
  const audit = useMemo(() => {
    if (!nodes.length || !sheet?.rows?.length) return null;
    try {
      return auditLinks({
        nodes,
        edges,
        rows: sheet.rows,
        records,
        trackingName: project?.sources?.tracking?.[0]?.name || '',
        sheetName: sheet.name || '',
      });
    } catch {
      return null;
    }
  }, [nodes, edges, sheet, records, project]);

  /* Trỏ lại bảng nguồn sang file + sheet dự án đang trích, dây đi theo. */
  function rebindSources() {
    const state = useCanvas.getState();
    const { nodes: nextNodes, changed, moved } = rebindTrackingSources(state.nodes, {
      trackingName: project?.sources?.tracking?.[0]?.name || '',
      sheetName: sheet?.name || '',
    });
    if (!changed) return;
    const nextEdges = rebindEdges(state.edges, moved);
    useCanvas.setState({ nodes: nextNodes, edges: nextEdges });
    liveDecision();
    onNotice?.(`Đã trỏ ${changed} bảng nguồn sang “${sheet?.name}” của ${project?.sources?.tracking?.[0]?.name}.`
      + ' Dây giữ nguyên cột — xem lại bảng soát bên dưới, cột ở file mới có thể mang nghĩa khác.');
  }

  /*
   * Cảnh báo gom về **một thanh**, chia đúng hai mức (1.3.22, user 14/10).
   *
   * Trước đây hai dải nằm chồng nhau chiếm gần nửa màn hình, mà phần lớn là
   * những dòng "chỉnh này không áp được" — đáng biết, không đáng chắn chỗ.
   *
   *   nặng  = thứ làm hồ sơ xuất ra **trống hoặc sai**: dây không trả về chữ.
   *   nhẹ   = thứ chỉ để biết: chỉnh của đơn không gắn được vào dây nào, dây
   *           đang đổ nguyên ô (có gợi ý quy tắc).
   *
   * Thanh luôn hiện một dòng đếm; mở ra hay thu lại là lựa chọn của người dùng
   * và được nhớ. Mặc định mở khi có mức nặng, thu khi chỉ có ghi chú.
   */
  const issues = useMemo(() => {
    const heavy = (audit?.dead || []).map((link) => ({
      key: `dead-${link.id}`,
      text: `${link.cell} ← ${link.column || '?'} (${link.source || 'nguồn lạ'}): ${link.reason}`
        + (link.raw > 0 && link.out === 0 ? ` · cột có chữ ở ${link.raw}/${audit.records} mã` : ''),
    }));
    const light = [
      ...(report?.unapplied || []).map((item, index) => ({ key: `un-${item.role}-${index}`, text: item.text })),
      /* Chỗ đơn mapping bị bỏ qua vì dây đã có quy tắc tự chọn — nói ra, đừng im. */
      ...(report?.kept || []).map((item, index) => ({ key: `giu-${item.role}-${index}`, text: item.text })),
      ...(report?.bare?.length
        ? [{
          key: 'bare',
          text: `${report.bare.length} dây đang đổ nguyên ô vào form — ví dụ `
            + report.bare.slice(0, 3).map((item) => `${item.cell} (${item.rule}${item.arg ? ` ${item.arg}` : ''})`).join(', '),
        }]
        : []),
    ];
    const parts = [];
    if (audit) parts.push(`${audit.total - audit.dead.length}/${audit.total} dây ra chữ cho ${audit.records} mã`);
    if (report?.mode === 'cot') parts.push('bàn nối thẳng từ cột của file');
    return { heavy, light, headline: parts.join(' · ') };
  }, [audit, report]);

  const [open, setOpen] = useState(() => {
    try {
      const saved = localStorage.getItem('timat-mapping-issues-open');
      if (saved !== null) return saved === '1';
    } catch { /* ignore */ }
    return true;
  });
  useEffect(() => {
    try { localStorage.setItem('timat-mapping-issues-open', open ? '1' : '0'); } catch { /* ignore */ }
  }, [open]);

  /* Áp quy tắc trích gợi ý cho những dây đang đổ nguyên ô — bấm mới đổi. */
  function applySuggested() {
    const list = report?.bare || [];
    if (!list.length) return;
    const { updateEdge } = useCanvas.getState();
    list.forEach((item) => updateEdge(item.id, { rule: item.rule, arg: item.arg }));
    liveDecision();
    onNotice?.(`Đã áp quy tắc trích cho ${list.length} dây đang đổ nguyên ô. Mỗi dây vẫn sửa lại được ở bảng chi tiết.`);
  }
  const liveDecision = () => {
    const state = useCanvas.getState();
    const nextRules = rulesAfterEdit(state.nodes, state.edges) || rulesRef.current || { removed: [], added: [], tuned: [] };
    const nextGraph = state.exportJson();
    save.current.onGraphChange?.(nextGraph);
    save.current.onRulesChange?.(nextRules);
    return { rules: nextRules, graph: nextGraph };
  };

  /*
   * Đơn mapping ra / vào Excel (1.3.3). Dùng đúng hai bảng đang trên bàn —
   * trường Tracking và ô form của dự án này — để file nói bằng tên trường,
   * cột Excel và ô form thật, và để nhập lại tính được chênh lệch so với mặc định.
   */
  /*
   * Bảng nguồn để xuất/nhập đơn mapping.
   *
   * Ưu tiên bảng vai trò; không có thì gom **các bảng cột thật của Tracking**
   * (1.3.18). Trước đây nhánh thứ hai trả về null, nên nút “Xuất Excel” chỉ hiện
   * một dòng thông báo rồi thôi — người dùng tưởng máy treo.
   */
  const anyTracking = (id) => String(id || '').startsWith('tbl::tracking');
  const columnSourceNode = (all) => {
    const files = (all || []).filter((n) => anyTracking(n.id) && n.data?.kind === 'source');
    if (!files.length) return null;
    const seen = new Set();
    const fields = [];
    files.forEach((node) => (node.data?.fields || []).forEach((field) => {
      const key = field.key;
      if (seen.has(key)) return;
      seen.add(key);
      fields.push({ ...field, origin: field.origin || `${node.data?.sheetName || ''}!${field.ref || ''}` });
    }));
    return { ...files[0], id: files[0].id, data: { ...files[0].data, title: 'Tracking · cột của file', fields } };
  };

  const syntheticTrackingNode = (all) => {
    const legacy = (all || []).find((n) => n.id === TRACKING_TABLE);
    if (legacy) return legacy;
    const groups = (all || [])
      .filter((n) => isTrackingSource(n.id))
      .sort((a, b) => TRACKING_GROUPS.indexOf(a.data?.groupKey) - TRACKING_GROUPS.indexOf(b.data?.groupKey));
    if (!groups.length) return columnSourceNode(all);
    const seen = new Set();
    const fields = [];
    groups.forEach((node) => (node.data?.fields || []).forEach((field) => {
      if (seen.has(field.key)) return;
      seen.add(field.key);
      fields.push(field);
    }));
    return {
      ...groups[0],
      id: TRACKING_TABLE,
      data: {
        ...groups[0].data,
        title: 'Tracking',
        subtitle: groups[0].data?.subtitle || 'Các nhóm Tracking',
        groupKey: null,
        groupLabel: null,
        fields,
      },
    };
  };
  const tables = (preset = null) => {
    const all = preset?.graph?.nodes?.length ? preset.graph.nodes : useCanvas.getState().nodes;
    return { sourceNode: syntheticTrackingNode(all), formNode: all.find((n) => n.id === FORM_TABLE) };
  };
  const exportExcel = async (presetOrRules, name) => {
    const preset = presetOrRules?.rules ? presetOrRules : null;
    const { sourceNode, formNode } = tables(preset);
    if (!sourceNode || !formNode) { onNotice?.('Chưa dựng xong bàn mapping (thiếu bảng Tracking hoặc form) nên chưa xuất được.'); return; }
    const live = preset?.rules || presetOrRules || rulesAfterEdit(useCanvas.getState().nodes, useCanvas.getState().edges) || rulesRef.current;
    /* Bàn nối thẳng từ cột: xuất **đúng những dây đang có**, vì luật không nói được về chúng. */
    const state = useCanvas.getState();
    const columnMode = !state.nodes.some((n) => n.id === TRACKING_TABLE || isTrackingSource(n.id));
    const index = formIndex(formNode);
    const links = columnMode && !preset
      ? state.edges.map((edge) => edgeToLink({ ...edge, source: TRACKING_TABLE }, index)).filter(Boolean)
      : null;
    const { blob, rows } = await buildMappingWorkbook({ sourceNode, formNode, rules: live, title: name, links });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Don mapping - ${String(name || project?.name || 'Ti-MAT').replace(/[\\/:*?"<>|]/g, '-')}.xlsx`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    onNotice?.(`Đã xuất đơn mapping “${name || project?.name || ''}”: ${rows} mối nối, tô màu theo nhóm nguồn và cột form. Sửa cột Dùng / Quy tắc / Tham số rồi Nhập Excel để áp lại.`);
  };
  const importExcel = async (file) => {
    const { sourceNode, formNode } = tables();
    if (!sourceNode || !formNode) { onNotice?.('Chưa dựng xong bàn mapping nên chưa nhập được.'); return; }
    try {
      const book = await readWorkbook(await file.arrayBuffer(), file.name, { lazyImages: true });
      const sheet = book.sheets.find((s) => s.name === SHEET_NAME)
        || book.sheets.find((s) => (s.rows || []).slice(0, 5).some((r) => (r || []).some((c) => String(c).trim() === 'Mã nguồn')));
      releaseWorkbook(book);
      if (!sheet) throw new Error(`Không thấy sheet “${SHEET_NAME}” trong ${file.name}.`);
      const { rules: next, used, skipped } = rulesFromRows(sheet.rows, { sourceNode, formNode });
      rebuild(next);
      onNotice?.(`Đã nhập đơn mapping từ ${file.name}: ${used} mối nối đang dùng`
        + ` (${next.added.length} nối thêm, ${next.removed.length} cắt, ${next.tuned.length} sửa quy tắc so với mặc định).`
        + (skipped.length ? ` Bỏ qua ${skipped.length} dòng: ${skipped.slice(0, 3).join('; ')}${skipped.length > 3 ? '…' : ''}` : ''));
    } catch (error) {
      onNotice?.(`Không nhập được ${file.name}: ${error.message || error}`);
    }
  };

  /*
   * Ghi về dự án sau mỗi thay đổi, hoãn một nhịp để không ghi giữa lúc đang kéo.
   *
   * Hai hàm gọi ngược nằm trong ref, **không** nằm trong danh sách phụ thuộc.
   * Chúng là arrow function viết thẳng ở component cha nên đổi định danh sau mỗi
   * lần cha render; để trong danh sách là effect chạy lại theo từng render của
   * cha và đặt lại bộ đếm 400ms mỗi lần — đo được: cắt một đường rồi đợi mười
   * sáu giây mà `updatedAt` của dự án vẫn đứng yên, tức thao tác không bao giờ
   * được ghi xuống.
   */
  const save = useRef({ onGraphChange, onRulesChange, onDamage });
  save.current = { onGraphChange, onRulesChange, onDamage };

  const first = useRef(true);
  const pendingSave = useRef(null);
  useEffect(() => {
    if (!seeded.current || !nodes.length) return undefined;
    if (first.current) { first.current = false; return undefined; }
    const persist = () => {
      pendingSave.current = null;
      /*
       * Ghi lại **quyết định**, không chỉ hình vẽ.
       *
       * `exportJson` lưu đồ thị của đúng cặp file này; bộ luật mới là thứ mang
       * sang được dự án khác và dựng lại được sau khi hỏng.
       */
      const next = rulesAfterEdit(nodes, edges);
      /*
       * Bàn nối thẳng từ cột (1.3.15) không nói được bằng vai trò, nên không có
       * bộ luật — nhưng đồ thị vẫn phải được lưu. Trước 1.3.42 nhánh này trả về
       * luôn: đổi quy tắc trên dây của bàn ấy mất khi tải lại trang.
       */
      if (!next) { save.current.onGraphChange?.(exportJson()); return; }

      /*
       * Mất nhiều mối nối cùng một lúc là **sự cố, không phải ý định**.
       *
       * Người ta cắt mối nối từng cái một. Một bước làm biến mất cả chục đường
       * thì đó là thao tác lỡ tay, một lần render hỏng, hay dữ liệu nạp thiếu —
       * và ghi nó xuống là biến tai nạn thành ý muốn: nút Khôi phục sau đó sẽ
       * trung thành dựng lại đúng con số không. Đo được: xoá sạch 36 đường rồi
       * bấm Khôi phục, kết quả vẫn là 0.
       *
       * Nên khi thấy dấu hiệu ấy, không ghi gì cả — giữ nguyên bộ luật lành
       * lặn và nói ra, để Khôi phục còn chỗ mà quay về.
       */
      const before = rulesRef.current?.removed?.length || 0;
      const lost = next.removed.length - before;
      if (lost > DAMAGE_LIMIT) {
        /*
         * Trước đây nhánh này chờ người dùng bấm "Ghi lại thay đổi". Canvas nhìn
         * như đã cắt dây, nhưng file xuất vẫn theo đơn mapping cũ — đúng lỗi user
         * đang gặp. Nay ghi ngay bản vừa sửa để export và màn hình nói cùng một
         * chuyện, đồng thời giữ bản trước để người dùng hoàn tác nếu đó là lỡ tay.
         */
        const beforeGraph = graphRef.current || null;
        const beforeRules = rulesRef.current || null;
        const nextGraph = exportJson();
        save.current.onGraphChange?.(nextGraph);
        save.current.onRulesChange?.(next);
        setPendingLoss({
          lost,
          saved: true,
          beforeGraph,
          beforeRules,
          next,
          graph: nextGraph,
        });
        save.current.onDamage?.(lost);
        return;
      }

      setPendingLoss(null);
      save.current.onGraphChange?.(exportJson());
      save.current.onRulesChange?.(next);
    };
    pendingSave.current = persist;
    const timer = setTimeout(persist, 400);
    return () => clearTimeout(timer);
  }, [nodes, edges, exportJson]);

  /*
   * Rời bàn mapping (đổi tab, đổi dự án) trong 0,4 giây sau thao tác cuối thì
   * bộ hẹn giờ bị huỷ và thao tác ấy mất (1.3.1, user 19/09: mọi chỉnh sửa phải
   * tự lưu). Lưu nốt khi bàn đóng.
   */
  useEffect(() => {
    /* Nút Xuất phát 'timat:flush' trước khi xuất (1.3.2): lưu ngay thao tác đang chờ, không đợi 0,4 giây. */
    const flush = () => pendingSave.current?.();
    window.addEventListener('timat:flush', flush);
    return () => { window.removeEventListener('timat:flush', flush); pendingSave.current?.(); };
  }, []);

  if (!workbook || !sheet) {
    return <div className="empty-state"><p>Cần đọc được Tracking trước khi kiểm soát Mapping.</p></div>;
  }

  return (
    <>
      {/*
        * Thanh đơn mapping nằm **ngoài** khung canvas.
        *
        * `.mapping-canvas` là một hộp cao cố định, bên trong `.canvas-app` chiếm
        * đúng 100% chiều cao ấy. Nhét thêm bất cứ thứ gì vào trong hộp là đẩy
        * bàn mapping tràn ra ngoài và bóp bề ngang của nó — đo được: khung
        * React Flow còn 45px, node không đo được kích thước nên không vẽ nổi
        * một đường nối nào.
        */}
      <MappingRules
        rules={rules}
        presets={presets}
        appliedName={appliedName}
        onSavePreset={(name, targetId = null) => onSavePreset?.(name, liveDecision(), targetId)}
        onApplyPreset={(preset) => {
          onApplyPreset?.(preset);
          if (preset.graph?.nodes?.length) {
            hydrateFromApp({
              tracking: { name: project?.sources?.tracking?.[0]?.name || 'Tracking', workbook, sheet },
              form: formBook ? { name: formFile.name, workbook: formBook } : null,
              mapping,
              graph: preset.graph,
              rules: preset.rules,
            });
          } else rebuild(preset.rules);
        }}
        onDeletePreset={onDeletePreset}
        formKey={formKey}
        formLabel={formLabel}
        onToggleDefault={onToggleDefault}
        onRenamePreset={onRenamePreset}
        onDuplicatePreset={onDuplicatePreset}
        onExportExcel={exportExcel}
        onImportExcel={importExcel}
        onRestore={() => setNonce((n) => n + 1)}
        onReset={() => rebuild({ removed: [], added: [], tuned: [] })}
      />
      {formNote && <p className="mapping-canvas-note">{formNote}</p>}
      {(issues.heavy.length > 0 || issues.light.length > 0) && (
        <section className={`mapping-issues no-fix${open ? ' is-open' : ''}`}>
          <header>
            <button type="button" className="mapping-issues-toggle" onClick={() => setOpen(!open)} aria-expanded={open}>
              {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              <span className="mapping-issues-count">
                {issues.heavy.length > 0 && <b>{issues.heavy.length} chỗ làm hồ sơ trống</b>}
                {issues.heavy.length > 0 && issues.light.length > 0 && ' · '}
                {issues.light.length > 0 && <span>{issues.light.length} ghi chú</span>}
              </span>
              <small>{issues.headline}</small>
            </button>
            <div className="mapping-issues-actions">
              {audit?.wrongSource?.length > 0 && (
                <button type="button" className="primary-action" onClick={rebindSources}>
                  Trỏ {audit.wrongSource.length} dây về “{sheet?.name}”
                </button>
              )}
              {report?.bare?.length > 0 && (
                <button type="button" className="ghost-button" onClick={applySuggested}>
                  Áp quy tắc cho {report.bare.length} dây
                </button>
              )}
            </div>
          </header>
          {open && (
            <div className="mapping-issues-body">
              {issues.heavy.length > 0 && (
                <ul className="is-heavy">
                  {issues.heavy.slice(0, 6).map((item) => <li key={item.key}>{item.text}</li>)}
                  {issues.heavy.length > 6 && <li>+{issues.heavy.length - 6} chỗ nữa</li>}
                </ul>
              )}
              {issues.light.length > 0 && (
                <ul className="is-light">
                  {issues.light.slice(0, 4).map((item) => <li key={item.key}>{item.text}</li>)}
                  {issues.light.length > 4 && <li>+{issues.light.length - 4} ghi chú nữa</li>}
                </ul>
              )}
            </div>
          )}
        </section>
      )}
      {pendingLoss && (
        <div className={`mapping-pending no-fix${pendingLoss.saved ? ' is-saved' : ''}`} role="alert">
          <p>
            Bàn mapping vừa bỏ <b>{pendingLoss.lost} mối nối</b> cùng lúc — <b>đã đồng bộ vào bản xuất</b>.
            Nếu đây là thao tác nhầm, bấm Hoàn tác để quay lại bản mapping trước đó.
          </p>
          <button
            type="button"
            className="primary-action"
            onClick={() => {
              setPendingLoss(null);
            }}
          >
            Đã hiểu
          </button>
          <button
            type="button"
            className="secondary-action"
            onClick={() => {
              if (pendingLoss.beforeGraph) save.current.onGraphChange?.(pendingLoss.beforeGraph);
              save.current.onRulesChange?.(pendingLoss.beforeRules || { removed: [], added: [], tuned: [] });
              setPendingLoss(null);
              setNonce((n) => n + 1);
            }}
          >
            Hoàn tác
          </button>
        </div>
      )}
      {/*
        * Một màn (1.3.43): bảng form + khung chỉnh + sơ đồ dây ngay dưới,
        * thay cho hai tab Bảng form / Canvas của 1.3.42.
        */}
      <MatFormTable
        records={records}
        isExported={isExported}
        learning={learning}
        scorer={scorer}
        learnOn={learnOn}
        onLearnOn={onLearnOn}
        onTeach={onTeach}
        formEdits={formEdits}
        onSaveEdit={onSaveEdit}
        onClearEdit={onClearEdit}
        onClearMaterial={onClearMaterial}
        preview={preview}
        rules={rules}
        specReview={specReview}
        onSpecReview={onSpecReview}
        canvas={(
          <div className="mapping-canvas">
            <ReactFlowProvider>
              <Board embedded />
            </ReactFlowProvider>
          </div>
        )}
      />
    </>
  );
}
