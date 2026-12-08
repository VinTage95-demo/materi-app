import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ReactFlow, Background, Controls, ReactFlowProvider, BaseEdge, EdgeLabelRenderer,
  applyNodeChanges, getBezierPath, useReactFlow,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { TableNode } from '../canvas/nodes.jsx';
import { STATUS } from '../canvas/graph.js';
import { canLink } from '../specMap.js';
import '../canvas/canvas.css';

/*
 * Bàn nối Excel A → Excel B.
 *
 * Cùng một môi trường với bàn mapping: React Flow, đúng thẻ bảng \`TableNode\`,
 * cùng màu cùng cổng nối. Khác ở chỗ nó có **trạng thái riêng**, không dùng
 * \`useCanvas\`: store ấy là của bàn MAT (vùng đề bài/đệ trình, luật trích, đơn
 * mapping), trộn SPEC vào là đánh đổi sự ổn định của một thứ đang chạy tốt.
 *
 * Ba cách nối, vì nối 15 dây bằng kéo thả từng cái là chậm:
 *   - kéo từ chấm tròn; đầu dây **hút** vào cổng gần nhất, và thả vào bất cứ đâu
 *     trên dòng đích cũng được;
 *   - bấm trường bên trái rồi bấm ô bên phải;
 *   - nút "Tự nối theo tên" cho những ô còn trống.
 *
 * Nối vào ô đã có dây là **thay**, vì đa số lần nối lại là để sửa. Giữ Shift mới
 * ghép thêm cột thứ hai vào cùng ô.
 */

const nodeTypes = { table: TableNode };
const edgeTypes = { day: DayNoi };

const MAU_DAY = {
  text: '#30d158',
  both: '#30d158',
  image: '#bf5af2',
  marks: '#ff9f0a',
  group: '#64d2ff',
  cell: '#8a94a6',
  auto: '#8a94a6',
};

function DayNoi({
  id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, style, selected, data,
}) {
  const [path, x, y] = getBezierPath({
    sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition,
  });
  return (
    <>
      <BaseEdge path={path} style={style} interactionWidth={24} />
      {selected && (
        <EdgeLabelRenderer>
          <button
            type="button"
            className="pour-cut nodrag nopan"
            style={{ transform: `translate(-50%, -50%) translate(${x}px, ${y}px)` }}
            title="Cắt dây này (Delete)"
            onClick={() => data.onCut(id)}
          >
            ✕
          </button>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

const nhomNguon = (f) => {
  if (f.kind === 'cell' || f.kind === 'auto') return 'Thông tin dự án';
  if (f.kind === 'group') return 'Cấu trúc';
  return 'Cột dữ liệu';
};

function Ban({
  source, targets, links, tenA, tenB, coverage, picked, onLinks, onNotice,
}) {
  const { setViewport } = useReactFlow();
  const [chon, setChon] = useState(null);       // trường bên trái đang chờ nối
  const [xem, setXem] = useState(null);         // ô bên phải đang xem dây
  const [dayChon, setDayChon] = useState(() => new Set());
  const shift = useRef(false);
  const khung = useRef(null);

  useEffect(() => {
    const dat = (event) => { shift.current = event.shiftKey; };
    window.addEventListener('keydown', dat);
    window.addEventListener('keyup', dat);
    return () => { window.removeEventListener('keydown', dat); window.removeEventListener('keyup', dat); };
  }, []);

  const byA = useMemo(() => new Map(source.all.map((f) => [f.key, f])), [source]);
  const byB = useMemo(() => new Map(targets.map((t) => [t.key, t])), [targets]);

  /* Một chỗ duy nhất tạo dây: mọi đường nối đều qua đây nên đều được kiểm như nhau. */
  const noi = useCallback((from, to, ghep) => {
    const a = byA.get(from);
    const b = byB.get(to);
    const xet = canLink(a, b);
    if (!xet.ok) { onNotice(xet.why); return; }
    if (links.some((l) => l.from === from && l.to === to)) return;
    onLinks(ghep ? [...links, { from, to }] : [...links.filter((l) => l.to !== to), { from, to }]);
    onNotice(ghep ? `Ghép thêm ${a.label} vào ${b.label}.` : `Đã nối ${a.label} → ${b.label}.`);
  }, [byA, byB, links, onLinks, onNotice]);

  const cat = useCallback((id) => {
    onLinks(links.filter((l) => `${l.from}>${l.to}` !== id));
    setDayChon(new Set());
  }, [links, onLinks]);

  const noiChon = useMemo(() => {
    if (chon) return { a: chon, b: links.filter((l) => l.from === chon).map((l) => l.to) };
    if (xem) return { b: xem, a: links.filter((l) => l.to === xem).map((l) => l.from) };
    return null;
  }, [chon, xem, links]);

  const dataA = useMemo(() => {
    const dung = new Set(links.map((l) => l.from));
    const giaTri = (f) => {
      if (picked === null || f.col === null || f.col === undefined || f.kind === 'cell') return f.sample;
      return String(source.rowsAt?.(picked)?.[f.col] ?? '').trim();
    };
    const fieldStatus = {};
    const fields = source.all.map((f) => {
      fieldStatus[f.key] = dung.has(f.key) ? 'ok' : 'info';
      const noiGoc = [
        f.letter && f.kind !== 'cell' ? `cột ${f.letter}` : '',
        f.kind === 'cell' ? `ô ${f.letter}${f.row + 1}` : '',
        f.images ? `${f.images} ảnh` : '',
        f.hint || '',
      ].filter(Boolean).join(' · ');
      return {
        key: f.key,
        label: f.label,
        origin: noiGoc,
        sample: giaTri(f),
        groupOf: nhomNguon(f),
        filled: f.kind === 'cell' || f.kind === 'auto' || f.kind === 'group' ? undefined : f.filled + (f.kind === 'image' ? f.images : 0),
        total: f.kind === 'cell' || f.kind === 'auto' || f.kind === 'group' ? undefined : source.itemCount,
      };
    });
    return {
      kind: 'source',
      fixed: true,
      title: tenA,
      subtitle: `${source.itemCount} vật liệu · ${source.groupCount} nhóm · dữ liệu từ dòng ${source.dataFrom + 1}`,
      fields,
      fieldStatus,
      activeField: chon,
      linkedFields: noiChon ? (chon ? null : noiChon.a) : null,
    };
  }, [source, links, picked, tenA, chon, noiChon]);

  const dataB = useMemo(() => {
    const coDay = new Set(links.map((l) => l.to));
    const fieldStatus = {};
    const fields = targets.map((t) => {
      const so = coverage.dem.get(t.key) || 0;
      if (t.kind === 'auto') fieldStatus[t.key] = 'info';
      else if (!coDay.has(t.key)) fieldStatus[t.key] = t.hidden ? 'info' : 'missing';
      else fieldStatus[t.key] = so || t.kind === 'head' ? 'ok' : 'warn';
      return {
        key: t.key,
        label: t.label,
        origin: t.kind === 'auto' ? `${t.cell} · tự tra theo nhà cung cấp` : `${t.cell}${t.hidden ? ' · dòng ẩn' : ''}`,
        sample: coverage.giaTri.get(t.key) || '',
        groupOf: t.section,
        filled: t.kind === 'head' || t.kind === 'auto' ? undefined : so,
        total: t.kind === 'head' || t.kind === 'auto' ? undefined : coverage.tong,
        locked: t.kind === 'auto',
      };
    });
    return {
      kind: 'output',
      fixed: true,
      title: tenB,
      subtitle: `${coDay.size} ô đã nối · ${targets.filter((t) => t.kind !== 'auto').length} ô nhận dữ liệu`,
      fields,
      fieldStatus,
      activeField: xem,
      linkedFields: noiChon ? (xem ? null : noiChon.b) : null,
    };
  }, [targets, links, coverage, tenB, xem, noiChon]);

  const [nodes, setNodes] = useState(() => [
    {
      id: 'a', type: 'table', position: { x: 0, y: 0 }, data: dataA,
    },
    {
      id: 'b', type: 'table', position: { x: 580, y: 0 }, data: dataB,
    },
  ]);
  useEffect(() => {
    setNodes((list) => list.map((n) => ({ ...n, data: n.id === 'a' ? dataA : dataB })));
  }, [dataA, dataB]);
  const onNodesChange = useCallback((changes) => setNodes((list) => applyNodeChanges(changes, list)), []);

  /* Vừa bề ngang là đủ; cao hơn khung thì cuộn, không thu chữ về mức không đọc nổi. */
  const vuaKhung = useCallback(() => {
    const rong = khung.current?.clientWidth || 1100;
    const zoom = Math.min(1, Math.max(0.5, (rong - 40) / 930));
    setViewport({ x: 20, y: 14, zoom }, { duration: 200 });
  }, [setViewport]);
  useEffect(() => { const t = setTimeout(vuaKhung, 60); return () => clearTimeout(t); }, [vuaKhung]);

  const edges = useMemo(() => links
    .filter((l) => byA.has(l.from) && byB.has(l.to))
    .map((l) => {
      const id = `${l.from}>${l.to}`;
      const sang = !noiChon || l.from === chon || l.to === xem;
      return {
        id,
        source: 'a',
        sourceHandle: l.from,
        target: 'b',
        targetHandle: l.to,
        type: 'day',
        selected: dayChon.has(id),
        data: { onCut: cat },
        style: {
          stroke: dayChon.has(id) ? 'var(--tint)' : (MAU_DAY[byA.get(l.from).kind] || STATUS.info.colour),
          strokeWidth: dayChon.has(id) ? 2.6 : 1.7,
          opacity: sang ? 1 : 0.14,
        },
      };
    }), [links, byA, byB, dayChon, cat, noiChon, chon, xem]);

  const onEdgesChange = useCallback((changes) => {
    setDayChon((prev) => {
      const next = new Set(prev);
      changes.forEach((c) => {
        if (c.type !== 'select') return;
        if (c.selected) next.add(c.id); else next.delete(c.id);
      });
      return next;
    });
  }, []);

  const onConnect = useCallback((c) => noi(c.sourceHandle, c.targetHandle, shift.current), [noi]);

  /* Thả lệch khỏi chấm nhưng vẫn trên dòng đích: hiểu ý người dùng, nối luôn. */
  const onConnectEnd = useCallback((event, state) => {
    if (state.isValid || !state.fromHandle?.id) return;
    const diem = event.changedTouches?.[0] || event;
    const dong = document.elementFromPoint(diem.clientX, diem.clientY)?.closest?.('.ctable-field[data-field]');
    const the = dong?.closest('.ctable');
    if (!dong || !the) return;
    const tuTrai = state.fromHandle.type === 'source';
    if (tuTrai && the.dataset.kind === 'output') noi(state.fromHandle.id, dong.dataset.field, event.shiftKey);
    if (!tuTrai && the.dataset.kind === 'source') noi(dong.dataset.field, state.fromHandle.id, event.shiftKey);
  }, [noi]);

  const isValidConnection = useCallback((c) => canLink(byA.get(c.sourceHandle), byB.get(c.targetHandle)).ok, [byA, byB]);

  const onNodeClick = useCallback((event, node) => {
    const key = event.target.closest?.('.ctable-field')?.dataset.field;
    if (!key) return;
    if (node.id === 'a') {
      setXem(null);
      setChon((cu) => (cu === key ? null : key));
      return;
    }
    if (chon) {
      noi(chon, key, event.shiftKey);
      setChon(null);
      return;
    }
    setXem((cu) => (cu === key ? null : key));
  }, [chon, noi]);

  return (
    <div className="canvas-stage pour-stage" ref={khung}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onEdgesDelete={(ds) => { if (ds.length) onLinks(links.filter((l) => !ds.some((d) => d.id === `${l.from}>${l.to}`))); }}
        onConnect={onConnect}
        onConnectEnd={onConnectEnd}
        isValidConnection={isValidConnection}
        onNodeClick={onNodeClick}
        onPaneClick={() => { setChon(null); setXem(null); setDayChon(new Set()); }}
        connectionRadius={64}
        connectionLineStyle={{ stroke: 'var(--tint)', strokeWidth: 2 }}
        deleteKeyCode={['Delete', 'Backspace']}
        panOnScroll
        zoomOnScroll={false}
        zoomActivationKeyCode="Control"
        nodesConnectable
        minZoom={0.3}
        maxZoom={1.5}
        proOptions={{ hideAttribution: true }}
      >
        <Background gap={20} size={1} color="rgba(255,255,255,0.06)" />
        <Controls showInteractive={false} showFitView={false} position="top-left">
          <button type="button" onClick={vuaKhung} title="Về vị trí ban đầu">⤢</button>
        </Controls>
      </ReactFlow>
      <div className="pour-hint">
        {chon
          ? <>Đang chọn <strong>{byA.get(chon)?.label}</strong> — bấm ô bên phải để nối.</>
          : 'Kéo chấm tròn sang ô bên phải · hoặc bấm trường rồi bấm ô · Shift để ghép thêm cột · bấm dây rồi Delete để cắt'}
      </div>
    </div>
  );
}

export default function SpecBoard(props) {
  return (
    <ReactFlowProvider>
      <Ban {...props} />
    </ReactFlowProvider>
  );
}
