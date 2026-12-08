import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, GripVertical, Map as MapIcon, PencilLine, RotateCcw, Unlink } from 'lucide-react';
import { graphValues, feedsOf, applyEdgeRule, fieldValueAt, TRANSFORMS } from '../canvas/graph.js';
import { useCanvas, useNodeContent } from '../canvas/store.js';
import { formRows, graphOwns, contractorEvaluation, NA } from '../matForm.js';
import { cellsForRow } from '../matExport.js';
import { specRowFor } from '../matEvaluation.js';
import { cutCells, withCut } from '../canvas/exportValues.js';
import { specAdvice } from '../specAdvice.js';
import { knowledgeAdvice, knowledgeContext } from '../knowledgeAdvice.js';
import { recordLabel } from '../slotForm.js';
import { fold } from '../fieldParse.js';
import { suggestPick, ruleOfSpec } from '../learning.js';
import { describeSpec } from '../partPick.js';
import { PartButtons, LearnSuggest, TeachLines } from './PartTools.jsx';
import '../slot.css';
import '../matTable.css';

/*
 * Bàn mapping của form MAT (1.3.44, user 28/11: "2 tab này đặt song song, việc
 * magnetic nối từ trường cho trước thẳng vào vị trí mô phỏng của form bảng luôn.
 * Có thể resize theo kích thước phù hợp").
 *
 * Một màn, đặt song song như bàn ô vàng RFA:
 *  - trái: các trường Tracking (kèm chữ của mã đang xem), kéo được;
 *  - giữa: dây vẽ thẳng từ trường tới **đúng ô** của bảng form;
 *  - phải: bảng form — ô nào ra chữ gì ở mã đang xem (`graphValues`, đúng hàm bộ
 *    xuất), bấm đúp để gõ tay cho riêng mã ấy; khung chỉnh ở mép phải.
 * Kéo một trường vào bảng: ô gần con trỏ nhất tự sáng ("hút"), thả là nối — không
 * cần ngắm trúng ô. Hai thanh kéo giữa các cột để chỉnh độ rộng, Ti-MAT nhớ trên máy.
 * Sơ đồ canvas đầy đủ (bước biến đổi, gộp nhóm…) vẫn ở dưới, thu gọn sẵn.
 *
 * Gõ tay ghi vào `formEdits[mã][dòng form][bên]` — đúng chỗ tab Form và bộ xuất
 * đã đọc ("logic dựng sẵn < bàn mapping < người duyệt sửa tay").
 */

const SIDES = [
  { key: 'contractRef', label: 'Mục hợp đồng', value: 'contractRef' },
  { key: 'contract', label: 'Đề bài (theo HĐ)', value: 'requirement' },
  { key: 'proposal', label: 'Đệ trình', value: 'answer' },
  { key: 'evaluation', label: 'Đánh giá', value: 'evaluation' },
];
const SIDE_OF = Object.fromEntries(SIDES.map((s) => [s.key, s]));
const ROW_LABEL = Object.fromEntries(formRows.map((r) => [r.key, r.label]));
const OWNED = new Set(formRows.filter(graphOwns).map((r) => r.key));
const ROW_OF = Object.fromEntries(formRows.map((r) => [r.key, r]));
/* Bên của bàn → khoá chữ trong `cellsForRow().written`. */
const VIET = { contractRef: 'contractRef', contract: 'requirement', proposal: 'answer', evaluation: 'evaluation' };
/* Dòng ảnh: chữ không có nghĩa, ảnh chỉnh ở tab Form. */
const KHONG_GO = new Set(['image']);
const HUT = 90; // px — bán kính "hút" ô khi kéo trường vào bảng
const COT_KEY = 'timat-mat-cols';
const docCot = () => {
  try { const v = JSON.parse(localStorage.getItem(COT_KEY) || '{}'); return { src: Number(v.src) || 250, insp: Number(v.insp) || 300 }; } catch { return { src: 250, insp: 300 }; }
};

const nhanQuyTac = (data = {}) => {
  if (!data.rule) return '';
  if (data.rule === 'pick') return describeSpec(data.arg);
  const ten = TRANSFORMS[data.rule]?.label || data.rule;
  return data.arg ? `${ten}: ${data.arg}` : ten;
};
const ngan = (t, n) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);
const congDay = (w) => `M ${w.x1} ${w.y1} C ${w.x1 + 46} ${w.y1}, ${w.x2 - 46} ${w.y2}, ${w.x2} ${w.y2}`;

function FeedEditor({ feed, field, record, records, learning, scorer, learnOn, onLearnOn, onTeach, updateEdge, cutEdge }) {
  const raw = record ? feed.raw(record.sourceRow) : '';
  const values = useMemo(() => records.map((r) => feed.raw(r.sourceRow)), [feed, records]);
  const data = feed.edge.data || {};
  const spec = data.rule === 'pick' ? String(data.arg || '') : (data.rule ? null : '');
  const ketQua = applyEdgeRule(data, raw, field.formRow, field.side);
  const nQuyTac = useMemo(
    () => (data.rule && data.rule !== 'pick' ? values.filter((v) => applyEdgeRule(data, v, field.formRow, field.side)).length : null),
    [data, values, field.formRow, field.side],
  );
  const tong = values.filter((v) => String(v ?? '').trim()).length;
  const target = `mat:${field.formRow}.${field.side}`;
  const [boQua, setBoQua] = useState(false);
  const goiY = !data.rule && !boQua ? suggestPick(learning, target, feed.label) : null;
  const tenGoiY = goiY ? (goiY.spec.startsWith('@') ? nhanQuyTac(ruleOfSpec(goiY.spec)) : describeSpec(goiY.spec)) : '';
  /* `ruleSet`: người dùng tự chọn — đơn mapping không đè lên khi dựng lại bàn (1.3.27). */
  const dat = (s) => updateEdge(feed.edge.id, s ? { rule: 'pick', arg: s, ruleSet: true } : { rule: '', arg: '', ruleSet: true });
  return (
    <details className="mat-feed" open>
      <summary>
        <b>{feed.label}</b>
        {feed.ref && <code>{feed.ref}</code>}
        {data.rule && <span className="mat-rule">{nhanQuyTac(data)}</span>}
        <button type="button" className="mat-feed-cut" title="Gỡ dây này (mọi mã)" onClick={(e) => { e.preventDefault(); cutEdge(feed.edge.id); }}><Unlink size={12} /> Gỡ</button>
      </summary>
      <div className="mat-raw" title="Chữ gốc của cột ở mã này, trước quy tắc">{raw.trim() || '(cột này trống ở mã này)'}</div>
      {tong > 0 ? <PartButtons values={values} current={raw} spec={spec} onPick={dat} /> : (
        <p className="slot-muted">Cột nguồn trống ở mọi mã — chưa có gì để chọn. Gõ tay ở trên nếu cần.</p>
      )}
      {data.rule && data.rule !== 'pick' && (
        <p className="slot-muted">Đang dùng quy tắc “{nhanQuyTac(data)}” — ra chữ ở {nQuyTac}/{tong} mã. Bấm một nút để đổi.</p>
      )}
      <LearnSuggest
        suggestion={goiY}
        label={tenGoiY}
        onAccept={() => updateEdge(feed.edge.id, { ...ruleOfSpec(goiY.spec), ruleSet: true })}
        onDismiss={() => setBoQua(true)}
      />
      <TeachLines raw={raw} spec={spec || ''} onTeach={onTeach} scorer={scorer} learnOn={learnOn} onLearnOn={onLearnOn} values={values} showToggle={false} />
      <div className="mat-out"><span>Dây này đưa vào ô:</span> <b>{ketQua || '(trống)'}</b></div>
    </details>
  );
}

/*
 * Sơ đồ thu nhỏ (1.3.45, user 28/11: "mất mini map thể hiện trực quan sự kết
 * nối"): trường đang nối bên trái, ô form bên phải, dây theo trạng thái ô ở mã
 * đang xem — xanh có chữ, xám trống. **Không đo DOM**: vẽ thẳng từ danh sách dây,
 * nên luôn trỏ đúng ô dù bảng đang cuộn, đang thu phóng hay đổi độ rộng cột.
 * Bấm ô bên phải để chọn ô ấy trên bảng; bấm trường bên trái để tìm nó ở cột trái.
 */
function MatMiniMap({ links, fieldOrder, srcLabel, cellLabel, cellFull, chon, hoverSrc, onPickCell, onPickSrc }) {
  const [mo, setMo] = useState(() => { try { return localStorage.getItem('timat-mat-mini') !== 'dong'; } catch { return true; } });
  const doi = () => setMo((v) => { try { localStorage.setItem('timat-mat-mini', v ? 'dong' : 'mo'); } catch { /* bộ nhớ bị chặn */ } return !v; });
  /* Ô theo thứ tự bảng; trường theo ô đầu tiên nó nối tới — ít dây chéo nhất. */
  const phai = fieldOrder.filter((key) => links.some((l) => l.cell === key));
  const viTriO = new Map(phai.map((k, i) => [k, i]));
  const trai = [...new Set(links.slice().sort((a, b) => (viTriO.get(a.cell) ?? 0) - (viTriO.get(b.cell) ?? 0)).map((l) => l.src))];
  const W = 300;
  const H = Math.max(trai.length, phai.length, 1) * 15 + 18;
  const yOf = (i, n) => 9 + ((i + 0.5) * (H - 18)) / Math.max(n, 1);
  const yTrai = new Map(trai.map((k, i) => [k, yOf(i, trai.length)]));
  const yPhai = new Map(phai.map((k, i) => [k, yOf(i, phai.length)]));
  const LX = 112;
  const RX = 176;
  const cat = (t, n) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);
  return (
    <section className="slot-minimap mat-minimap">
      <header>
        <strong><MapIcon size={13} /> Sơ đồ thu nhỏ</strong>
        <small>{links.length} dây · {phai.length} ô</small>
        <button type="button" className="link-button" onClick={doi}>{mo ? 'Thu gọn' : 'Mở'}</button>
      </header>
      {mo && (links.length ? (
        <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Sơ đồ thu nhỏ các mối nối">
          {links.map((l) => {
            const y1 = yTrai.get(l.src);
            const y2 = yPhai.get(l.cell);
            const lit = l.cell === chon || l.src === hoverSrc;
            return <path key={l.id} className={`mm-wire ${cellFull(l.cell) ? 'is-khop' : 'is-thieu'} ${lit ? 'is-lit' : ''}`} d={`M ${LX} ${y1} C ${LX + 30} ${y1}, ${RX - 30} ${y2}, ${RX} ${y2}`} />;
          })}
          {trai.map((k) => (
            <g key={k} className={`mm-node ${hoverSrc === k ? 'is-lit' : ''}`} onClick={() => onPickSrc(k)}>
              <title>{srcLabel(k)}</title>
              <circle cx={LX} cy={yTrai.get(k)} r="2.6" />
              <text x={LX - 5} y={yTrai.get(k) + 3} textAnchor="end">{cat(srcLabel(k), 22)}</text>
            </g>
          ))}
          {phai.map((k) => (
            <g key={k} className={`mm-node is-slot ${cellFull(k) ? '' : 'is-idle'} ${k === chon ? 'is-lit is-chon' : ''}`} onClick={() => onPickCell(k)}>
              <title>{cellLabel(k, true)}</title>
              <circle cx={RX} cy={yPhai.get(k)} r="2.6" />
              <text x={RX + 5} y={yPhai.get(k) + 3}>{cat(cellLabel(k), 26)}</text>
            </g>
          ))}
        </svg>
      ) : <p className="slot-muted">Chưa có dây nào vào Form. Kéo một trường ở cột trái thả vào ô của bảng.</p>)}
    </section>
  );
}

/* Ô đang gõ: Ctrl+Enter lưu, Esc bỏ, rời ô cũng lưu. */
function OGo({ value, onSave, onCancel }) {
  const ref = useRef(null);
  useEffect(() => { ref.current?.focus(); ref.current?.select(); }, []);
  return (
    <textarea
      ref={ref}
      className="mat-cell-input"
      defaultValue={value}
      rows={Math.min(8, Math.max(2, String(value).split('\n').length + 1))}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === 'Escape') { e.preventDefault(); onCancel(); }
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); onSave(e.currentTarget.value); }
      }}
      onBlur={(e) => onSave(e.currentTarget.value)}
      aria-label="Gõ nội dung ô cho mã này"
    />
  );
}

/* Thanh kéo đổi độ rộng một cột. `dau`: +1 kéo phải thì rộng ra, -1 thì hẹp lại. */
function Keo({ value, min, max, dau, onChange, label, className = '' }) {
  const bat = (e) => {
    e.preventDefault();
    const x0 = e.clientX;
    const v0 = value;
    const di = (ev) => onChange(Math.min(max, Math.max(min, v0 + dau * (ev.clientX - x0))));
    const thoi = () => { window.removeEventListener('pointermove', di); window.removeEventListener('pointerup', thoi); document.body.classList.remove('mat-resizing'); };
    document.body.classList.add('mat-resizing');
    window.addEventListener('pointermove', di);
    window.addEventListener('pointerup', thoi);
  };
  return (
    <div
      className={`mat-split ${className}`.trim()}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={Math.round(value)}
      tabIndex={0}
      onPointerDown={bat}
      onDoubleClick={() => onChange(dau > 0 ? 250 : 300)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') onChange(Math.min(max, Math.max(min, value - 16 * dau)));
        if (e.key === 'ArrowRight') onChange(Math.min(max, Math.max(min, value + 16 * dau)));
      }}
      title="Kéo để đổi độ rộng · bấm đúp để về mặc định"
    >
      <GripVertical size={12} />
    </div>
  );
}

export default function MatFormTable({
  records = [], isExported = null, learning, scorer, learnOn = false, onLearnOn, onTeach,
  formEdits = {}, onSaveEdit, onClearEdit, onClearMaterial, canvas = null, preview = null, rules = null, specReview = {}, onSpecReview = null,
}) {
  const nodes = useNodeContent(useCanvas((s) => s.nodes));
  const edges = useCanvas((s) => s.edges);
  const sheets = useCanvas((s) => s.sheets);
  const updateEdge = useCanvas((s) => s.updateEdge);
  const cutEdge = useCanvas((s) => s.cutEdge);
  const connect = useCanvas((s) => s.connect);
  const tree = useCanvas((s) => s.tree);
  const addFromTree = useCanvas((s) => s.addFromTree);
  const selection = useCanvas((s) => s.selection);
  const select = useCanvas((s) => s.select);

  const table = nodes.find((n) => n.type === 'table' && n.data?.kind === 'output');
  /* Ghi nhớ: mảng mới mỗi lượt vẽ làm hàm đo dây đổi liên tục và tự kích lại chính nó. */
  const nguon = useMemo(() => nodes.filter((n) => n.type === 'table' && n.data?.kind === 'source'), [nodes]);
  const fields = table?.data?.fields || [];
  const rows = useMemo(() => [...new Set(fields.map((f) => f.formRow).filter(Boolean))], [fields]);
  const sides = SIDES.filter((s) => fields.some((f) => f.side === s.key));
  const fieldAt = (row, side) => fields.find((f) => f.formRow === row && f.side === side);

  const labelOf = useMemo(() => {
    const m = new Map();
    nodes.forEach((n) => (n.data?.fields || []).forEach((f) => m.set(`${n.id}::${f.key}`, f.label || f.key)));
    return m;
  }, [nodes]);
  const vao = useMemo(() => {
    const m = new Map();
    edges.filter((e) => e.target === table?.id).forEach((e) => {
      if (!m.has(e.targetHandle)) m.set(e.targetHandle, []);
      m.get(e.targetHandle).push(e);
    });
    return m;
  }, [edges, table?.id]);

  /* Cùng hàm với bộ xuất: bảng không nói khác file — kể cả ô đã cắt hết dây (file ghi N/A). */
  const giaTri = useMemo(() => {
    try { return withCut(graphValues(nodes, edges, sheets, records), cutCells(nodes, edges, rules), records); } catch { return {}; }
  }, [nodes, edges, sheets, records, rules]);
  const dayCua = useMemo(() => {
    const m = new Map();
    if (table) fields.forEach((f) => { if ((vao.get(f.key) || []).length) m.set(f.key, feedsOf(nodes, edges, sheets, table.id, f.key)); });
    return m;
  }, [fields, vao, nodes, edges, sheets, table]);
  /*
   * Chữ **bộ xuất sẽ ghi** vào ô này (1.3.46): cùng `cellsForRow` với file, cùng
   * spec, câu đánh giá, ô tô cam giữ theo mẫu. Trước đây dòng "Ti-MAT tự điền"
   * (Mô tả chung, ảnh, Đánh giá) hiện chữ theo dây trong khi file theo logic
   * dựng sẵn — 8423 GR-GL01: bàn "Tempered glass", file "KÍNH /GL".
   */
  const xuat = (record, f) => {
    if (!preview || !record || !f) return null;
    const row = ROW_OF[f.formRow];
    if (!row || !VIET[f.side]) return null;
    const item = (preview.items || []).find((i) => i.formRow === f.formRow);
    if (item?.locked && Object.prototype.hasOwnProperty.call(item.locked, f.side)) {
      return { text: String(item.locked[f.side] ?? ''), images: [], locked: true };
    }
    const c = cellsForRow(row, record, {
      specText: preview.specTexts?.[record.key]?.text || '',
      specFields: preview.specFields?.[record.key] || {},
      specRow: specRowFor(record, preview.specRows || {}),
      override: formEdits[record.key]?.[row.key] || {},
      wired: giaTri[record.key]?.[row.key] || {},
      embedImages: true,
      evaluationText: contractorEvaluation(record, preview.evaluations?.[record.key]),
      rowEvaluation: preview.rowEvaluation || null,
      label: item?.text || item?.label,
    });
    const images = f.side === 'contract' ? c.requirementImages : f.side === 'proposal' ? c.answerImages : [];
    return { text: String(c.written[VIET[f.side]] ?? ''), images, locked: false };
  };
  const tuDong = (record, f) => {
    if (!record || !f) return '';
    const x = xuat(record, f);
    if (x) return x.text;
    const tuDo = giaTri[record.key]?.[f.formRow]?.[SIDE_OF[f.side]?.value];
    if (tuDo !== undefined || OWNED.has(f.formRow) || f.side === 'evaluation') return String(tuDo ?? '').trim();
    return [...new Set((dayCua.get(f.key) || []).map((d) => applyEdgeRule(d.edge.data, d.raw(record.sourceRow), f.formRow, f.side)).filter(Boolean))].join('\n');
  };
  const goTay = (record, f) => {
    const v = record && f ? formEdits[record.key]?.[f.formRow]?.[SIDE_OF[f.side]?.value] : undefined;
    return typeof v === 'string' ? v : undefined;
  };
  const oCua = (record, f) => goTay(record, f) ?? tuDong(record, f);
  /* Ô có nội dung thật trong file: chữ khác N/A, hoặc có ảnh. */
  const coNoiDung = (record, f) => { const v = oCua(record, f); return Boolean((v && v !== NA) || xuat(record, f)?.images?.length); };
  const soSua = (record) => {
    const m = record ? formEdits[record.key] || {} : {};
    return Object.values(m).reduce((n, row) => n + SIDES.filter((s) => typeof row?.[s.value] === 'string').length, 0);
  };

  const [chon, setChon] = useState('');
  const fieldChon = fields.find((f) => f.key === chon) || null;
  useEffect(() => {
    if (!chon && fields.length) {
      const dau = fields.find((f) => (vao.get(f.key) || []).length) || fields[0];
      setChon(dau.key);
    }
  }, [chon, fields, vao]);
  useEffect(() => {
    if (!table || !selection) return;
    if (selection.kind === 'field' && selection.id === table.id && selection.field && selection.field !== chon) setChon(selection.field);
    if (selection.kind === 'edge') {
      const e = edges.find((x) => x.id === selection.id);
      if (e?.target === table.id && e.targetHandle && e.targetHandle !== chon) setChon(e.targetHandle);
    }
  }, [selection]); // eslint-disable-line react-hooks/exhaustive-deps
  const chonO = (key) => {
    setChon(key);
    if (table) select({ kind: 'field', id: table.id, field: key });
  };

  const [tim, setTim] = useState('');
  const [phamVi, setPhamVi] = useState('all');
  const [locO, setLocO] = useState('');
  const soXuat = useMemo(() => (isExported ? records.filter(isExported).length : records.length), [records, isExported]);
  const maLoc = useMemo(() => {
    const q = fold(tim).trim();
    return records.filter((r) => {
      if (phamVi === 'xuat' && isExported && !isExported(r)) return false;
      if (phamVi === 'tat' && isExported && isExported(r)) return false;
      if (phamVi === 'sua' && !soSua(r)) return false;
      if (q && !fold(`${r.code || ''} ${recordLabel(r)}`).includes(q)) return false;
      if (locO && fieldChon) {
        const co = Boolean(oCua(r, fieldChon));
        if (locO === 'co' && !co) return false;
        if (locO === 'trong' && co) return false;
        if (locO === 'tay' && goTay(r, fieldChon) === undefined) return false;
      }
      return true;
    });
  }, [records, tim, phamVi, isExported, locO, fieldChon, giaTri, formEdits]); // eslint-disable-line react-hooks/exhaustive-deps
  const soMaSua = useMemo(() => records.filter((r) => soSua(r)).length, [records, formEdits]); // eslint-disable-line react-hooks/exhaustive-deps
  const [maKey, setMaKey] = useState('');
  const viTri = Math.max(0, maLoc.findIndex((r) => r.key === maKey));
  const record = maLoc[viTri] || null;
  /*
   * Gợi ý từ Spec gốc cho mã đang xem (1.4.0). Chỉ đọc: không có nút thay chữ —
   * người dùng muốn đổi thì gõ tay như mọi ô. Đã xem / Bỏ qua lưu riêng trong dự án.
   */
  const goiY = useMemo(() => {
    if (!preview || !record) return [];
    let tuSpec = [];
    try {
      tuSpec = specAdvice(record, {
        specText: preview.specTexts?.[record.key]?.text || '',
        specFields: preview.specFields?.[record.key] || {},
        specRow: specRowFor(record, preview.specRows || {}),
        plainText: [record.code, ...String(record.code || '').split(/[\s/,;]+/)].map((c) => preview.specPlain?.[c]).filter(Boolean)[0] || '',
        plainOcr: [record.code, ...String(record.code || '').split(/[\s/,;]+/)].some((c) => preview.specPlainOcr?.[c]),
      });
    } catch { tuSpec = []; }
    /* Tri thức Ti-Vi (1.4.0): khía cạnh nhóm vật liệu, mã, lưu ý kỹ thuật, khổ — cùng quy tắc chỉ gợi ý. */
    let tuTriThuc = [];
    try { tuTriThuc = knowledgeAdvice(record, preview.knowledge); } catch { tuTriThuc = []; }
    const rank = { can: 0, nen: 1, tk: 2 };
    return [...tuSpec, ...tuTriThuc].sort((a, b) => rank[a.level] - rank[b.level]);
  }, [preview, record]);
  const nen = useMemo(() => { try { return knowledgeContext(record, preview?.knowledge); } catch { return null; } }, [preview, record]);
  const goiYMo = goiY.filter((g) => !specReview?.[g.id]);
  const goiYO = (row, side) => goiYMo.filter((g) => g.row === row && g.side === side);
  useEffect(() => { if (record && record.key !== maKey) setMaKey(record.key); }, [record, maKey]);
  const buoc = (d) => { if (maLoc.length) setMaKey(maLoc[(viTri + d + maLoc.length) % maLoc.length].key); };

  const feeds = useMemo(
    () => (table && chon ? feedsOf(nodes, edges, sheets, table.id, chon) : []),
    [nodes, edges, sheets, table, chon],
  );

  const [dangGo, setDangGo] = useState('');
  const luu = (f, text) => {
    setDangGo('');
    if (!record || !f || KHONG_GO.has(f.formRow)) return;
    const side = SIDE_OF[f.side]?.value;
    const moi = String(text ?? '').replace(/\r/g, '').trim();
    if (moi === tuDong(record, f)) { if (goTay(record, f) !== undefined) onClearEdit?.(record.key, f.formRow, side); return; }
    if (moi === (goTay(record, f) ?? '').trim()) return;
    onSaveEdit?.(record.key, f.formRow, { [side]: moi });
  };
  const veMacDinh = (f) => { if (record && f) onClearEdit?.(record.key, f.formRow, SIDE_OF[f.side]?.value); };

  /* ------------------------------------------------ cột trường nguồn */
  const [locTruong, setLocTruong] = useState('');
  const soDayTu = useMemo(() => {
    const m = new Map();
    edges.forEach((e) => { if (e.target === table?.id) m.set(`${e.source}::${e.sourceHandle}`, (m.get(`${e.source}::${e.sourceHandle}`) || 0) + 1); });
    return m;
  }, [edges, table?.id]);
  const nhomNguon = useMemo(() => {
    const q = fold(locTruong).trim();
    return nguon.map((n) => ({
      node: n,
      fields: (n.data?.fields || []).filter((f) => !q || fold(`${f.label || ''} ${f.key} ${f.ref || ''}`).includes(q)),
    })).filter((g) => g.fields.length);
  }, [nguon, locTruong]);
  /*
   * Cột của sheet Tracking **chưa có trên bàn**: kéo vào ô thì Ti-MAT tự đưa cột
   * lên bàn (đúng việc bấm cột ở cây nguồn của canvas) rồi nối luôn.
   */
  const cotKhac = useMemo(() => {
    const q = fold(locTruong).trim();
    const coRoi = new Set(nguon.flatMap((n) => (n.data?.fields || []).map((f) => `${f.fileId ?? n.data?.fileId}::${f.sheetName ?? n.data?.sheetName}::${f.key}`)));
    return (tree || [])
      .filter((b) => b.folderId === 'tracking')
      .flatMap((b) => (b.children || []).filter((sb) => sb.isData))
      .flatMap((sb) => (sb.children || []).filter((c) => c.kind === 'column'))
      .filter((c) => !coRoi.has(`${c.fileId}::${c.sheetName}::${c.letter}`))
      .filter((c) => !q || fold(`${c.label} ${c.letter}`).includes(q));
  }, [tree, nguon, locTruong]);

  /* ------------------------------------------------ kéo-thả có hút */
  const workRef = useRef(null);
  const srcRef = useRef(null);
  const bangRef = useRef(null);
  const keoRef = useRef(null);
  const [keo, setKeo] = useState(null);
  const [dropOn, setDropOn] = useState('');
  const [diem, setDiem] = useState(null);
  const oGanNhat = (x, y) => {
    const tds = bangRef.current ? [...bangRef.current.querySelectorAll('td[data-cell]')] : [];
    let best = null;
    tds.forEach((td) => {
      const r = td.getBoundingClientRect();
      const dx = Math.max(r.left - x, 0, x - r.right);
      const dy = Math.max(r.top - y, 0, y - r.bottom);
      const d = Math.hypot(dx, dy);
      if (d <= HUT && (!best || d < best.d)) best = { d, key: td.dataset.cell };
    });
    return best?.key || '';
  };
  const thaVao = (key) => {
    const k = keoRef.current;
    keoRef.current = null;
    setKeo(null);
    setDropOn('');
    setDiem(null);
    if (!k || !key || !table) return;
    if (k.leaf) {
      const id = addFromTree(k.leaf);
      if (!id) return;
      connect({ source: id, sourceHandle: k.leaf.letter, target: table.id, targetHandle: key });
    } else {
      connect({ source: k.node, sourceHandle: k.handle, target: table.id, targetHandle: key });
    }
    chonO(key);
  };

  /* ------------------------------------------------ đo dây */
  const [geo, setGeo] = useState({ w: 0, h: 0, wires: [], ghost: null });
  const [dayChon, setDayChon] = useState('');
  const [hoverSrc, setHoverSrc] = useState('');
  const [cot, setCot] = useState(docCot);
  const doiCot = (patch) => setCot((c) => {
    const next = { ...c, ...patch };
    try { localStorage.setItem(COT_KEY, JSON.stringify(next)); } catch { /* bộ nhớ bị chặn */ }
    return next;
  });
  const nguonIds = useMemo(() => new Set(nguon.map((n) => n.id)), [nguon]);
  const measure = useCallback(() => {
    const work = workRef.current;
    const list = srcRef.current;
    const bang = bangRef.current;
    if (!work || !list || !bang || !table) return;
    const w = work.getBoundingClientRect();
    const L = list.getBoundingClientRect();
    const B = bang.getBoundingClientRect();
    /*
     * Tỉ lệ giao diện (1.3.45, ảnh user 28/11: dây ô D8 trỏ về C8). App thu phóng
     * bằng `transform: scale(--ui-scale)`: getBoundingClientRect trả toạ độ ĐÃ
     * nhân tỉ lệ, còn SVG bên trong vẽ theo px CHƯA nhân. Chia lại cho tỉ lệ thật
     * của khung (bề rộng nhìn thấy / bề rộng bố trí), không thì ở 90% hay 110%
     * dây lệch khỏi ô, càng xa góc trên bên trái càng lệch.
     */
    const ty = work.offsetWidth ? w.width / work.offsetWidth : 1;
    const X = (v) => (v - w.left) / ty;
    const Y = (v) => (v - w.top) / ty;
    const ghim = (v, a, b) => Math.min(Math.max(v, a), b);
    const dau = (key) => {
      const el = list.querySelector(`[data-src="${CSS.escape(key)}"]`);
      const top = L.top + 8 * ty; const bot = L.bottom - 8 * ty;
      if (!el) return { x: X(L.right), y: Y(top), off: true };
      const r = el.getBoundingClientRect();
      const mid = r.top + r.height / 2;
      return { x: X(L.right), y: Y(ghim(mid, top, bot)), off: mid < top || mid > bot };
    };
    const cuoi = (key) => {
      const el = bang.querySelector(`[data-cell="${CSS.escape(key)}"]`);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const top = B.top + 30 * ty; const bot = B.bottom - 8 * ty;
      const mid = r.top + Math.min(18 * ty, r.height / 2);
      return { x: X(Math.max(r.left, B.left)), y: Y(ghim(mid, top, bot)), off: mid < top || mid > bot };
    };
    const wires = edges
      .filter((e) => e.target === table.id && nguonIds.has(e.source))
      .map((e) => {
        const a = dau(`${e.source}::${e.sourceHandle}`);
        const b = cuoi(e.targetHandle);
        if (!b) return null;
        return { id: e.id, cell: e.targetHandle, src: `${e.source}::${e.sourceHandle}`, x1: a.x, y1: a.y, x2: b.x, y2: b.y, off: a.off || b.off };
      })
      .filter(Boolean);
    let ghost = null;
    const k = keoRef.current;
    if (k) {
      const a = dau(k.leaf ? `leaf::${k.leaf.id}` : `${k.node}::${k.handle}`);
      const b = dropOn ? cuoi(dropOn) : (diem ? { x: X(diem.x), y: Y(diem.y) } : null);
      if (b) ghost = { x1: a.x, y1: a.y, x2: b.x, y2: b.y, snap: Boolean(dropOn) };
    }
    const next = { w: w.width / ty, h: w.height / ty, wires, ghost };
    /* Chỉ vẽ lại khi toạ độ thật sự đổi. */
    setGeo((cu) => (JSON.stringify(cu) === JSON.stringify(next) ? cu : next));
  }, [edges, table, nguonIds, dropOn, diem]);
  useLayoutEffect(() => { measure(); }, [measure, record?.key, chon, locTruong, cot, rows.length, dangGo]);
  useEffect(() => {
    const work = workRef.current;
    const list = srcRef.current;
    const bang = bangRef.current;
    if (!work || !list || !bang) return undefined;
    let frame = 0;
    const later = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(measure); };
    const ro = new ResizeObserver(later);
    ro.observe(work);
    ro.observe(bang);
    list.addEventListener('scroll', later);
    bang.addEventListener('scroll', later);
    window.addEventListener('resize', later);
    return () => { ro.disconnect(); list.removeEventListener('scroll', later); bang.removeEventListener('scroll', later); window.removeEventListener('resize', later); cancelAnimationFrame(frame); };
  }, [measure]);

  const [moSoDo, setMoSoDo] = useState(() => {
    try { return localStorage.getItem('timat-mat-sodo2') === 'mo'; } catch { return false; }
  });
  const doiSoDo = () => setMoSoDo((v) => {
    try { localStorage.setItem('timat-mat-sodo2', v ? 'dong' : 'mo'); } catch { /* bộ nhớ bị chặn */ }
    return !v;
  });

  if (!table) {
    return <div className="empty-state"><p>Chưa có bảng Form trên bàn mapping. Nạp Form mẫu ở Input trước.</p></div>;
  }

  const suaMa = soSua(record);
  const tayChon = goTay(record, fieldChon);
  const tuChon = tuDong(record, fieldChon);
  const tongDay = edges.filter((e) => e.target === table.id).length;
  const chuaNoi = fields.filter((f) => f.side !== 'contractRef' && !(vao.get(f.key) || []).length).length;
  const wPicked = geo.wires.find((x) => x.id === dayChon);

  return (
    <div className="mat-board">
      <div className="mat-bar">
        <label className="mat-bar-ma">
          <span>Mã</span>
          <select value={record?.key || ''} onChange={(e) => setMaKey(e.target.value)}>
            {!maLoc.length && <option value="">— không mã nào khớp bộ lọc —</option>}
            {maLoc.map((r) => <option key={r.key} value={r.key}>{recordLabel(r)}{soSua(r) ? `  ✎${soSua(r)}` : ''}</option>)}
          </select>
        </label>
        <span className="mat-nav">
          <button type="button" onClick={() => buoc(-1)} disabled={maLoc.length < 2} title="Mã trước"><ChevronLeft size={14} /></button>
          <span>{maLoc.length ? viTri + 1 : 0}/{maLoc.length}</span>
          <button type="button" onClick={() => buoc(1)} disabled={maLoc.length < 2} title="Mã sau"><ChevronRight size={14} /></button>
        </span>
        <input className="slot-find" type="search" value={tim} placeholder="Tìm mã, tên…" onChange={(e) => setTim(e.target.value)} />
        <select className="slot-scope" value={phamVi} onChange={(e) => setPhamVi(e.target.value)} title="Mã sẽ xuất: cùng luật với lúc xuất (mã tắt ở tab Form, bộ lọc trạng thái)">
          <option value="all">Tất cả mã ({records.length})</option>
          {isExported && <option value="xuat">Mã sẽ xuất ({soXuat})</option>}
          {isExported && <option value="tat">Mã không xuất ({records.length - soXuat})</option>}
          <option value="sua">Mã có ô gõ tay ({soMaSua})</option>
        </select>
        {fieldChon && (
          <select className="slot-scope" value={locO} onChange={(e) => setLocO(e.target.value)} title={`Lọc mã theo ô ${fieldChon.cell || fieldChon.key}`}>
            <option value="">Ô {fieldChon.cell || fieldChon.key}: mọi mã</option>
            <option value="co">Ô {fieldChon.cell || fieldChon.key}: có chữ</option>
            <option value="trong">Ô {fieldChon.cell || fieldChon.key}: trống</option>
            <option value="tay">Ô {fieldChon.cell || fieldChon.key}: gõ tay</option>
          </select>
        )}
        {(tim || phamVi !== 'all' || locO) && (
          <button type="button" className="link-button" onClick={() => { setTim(''); setPhamVi('all'); setLocO(''); }}>Bỏ lọc</button>
        )}
        <span className="mat-bar-gap" />
        <small className="mat-bar-stat">{tongDay} dây · {chuaNoi} ô chưa nối</small>
        {suaMa > 0 && (
          <button
            type="button"
            className="mat-reset-all"
            onClick={() => { if (record && window.confirm(`Bỏ ${suaMa} ô gõ tay của ${recordLabel(record)}, quay về chữ Ti-MAT tự lấy?`)) onClearMaterial?.(record.key); }}
            title="Chỉ mã đang xem; dây và các mã khác giữ nguyên"
          >
            <RotateCcw size={13} /> Về mặc định cả mã ({suaMa} ô)
          </button>
        )}
      </div>

      <div
        className={`mat-work${keo ? ' is-dragging' : ''}`}
        ref={workRef}
        style={{ '--src-w': `${cot.src}px`, '--insp-w': `${cot.insp}px` }}
      >
        <section className="mat-src" aria-label="Trường Tracking — kéo vào ô của bảng để nối">
          <header>
            <b>Trường Tracking</b>
            <small>kéo vào ô của bảng để nối</small>
          </header>
          <input className="slot-find" type="search" value={locTruong} placeholder="Lọc trường…" onChange={(e) => setLocTruong(e.target.value)} />
          <div className="mat-src-list" ref={srcRef}>
            {nhomNguon.map(({ node, fields: ds }) => (
              <div key={node.id} className="mat-src-group">
                <h5 title={node.data?.subtitle || ''}>{node.data?.title || 'Tracking'}</h5>
                <ul>
                  {ds.map((f) => {
                    const id = `${node.id}::${f.key}`;
                    const n = soDayTu.get(id) || 0;
                    const mau = record ? fieldValueAt(node, f, sheets, record.sourceRow).trim() : '';
                    const lit = hoverSrc === id || (fieldChon && (vao.get(fieldChon.key) || []).some((e) => `${e.source}::${e.sourceHandle}` === id));
                    return (
                      <li
                        key={id}
                        data-src={id}
                        className={[n ? 'is-linked' : '', lit ? 'is-lit' : '', keo && `${keo.node}::${keo.handle}` === id ? 'is-dragging' : ''].filter(Boolean).join(' ')}
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.setData('text/timat-field', id);
                          e.dataTransfer.effectAllowed = 'link';
                          keoRef.current = { node: node.id, handle: f.key };
                          setKeo({ node: node.id, handle: f.key });
                        }}
                        onDragEnd={() => { keoRef.current = null; setKeo(null); setDropOn(''); setDiem(null); }}
                        onMouseEnter={() => setHoverSrc(id)}
                        onMouseLeave={() => setHoverSrc('')}
                        title={`${f.label || f.key}${f.ref ? ` · ${f.ref}` : ''}\n${mau || '(trống ở mã này)'}\nKéo vào một ô của bảng để nối`}
                      >
                        <span className="mat-src-name"><GripVertical size={11} />{f.label || f.key}</span>
                        <small className="mat-src-val">{mau ? ngan(mau.replace(/\s+/g, ' '), 60) : '—'}</small>
                        {n > 0 && <span className="mat-src-n" title={`${n} dây vào Form`}>{n}</span>}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
            {cotKhac.length > 0 && (
              <div className="mat-src-group is-more">
                <h5 title="Cột của sheet Tracking chưa đưa lên bàn — kéo vào ô là tự đưa lên và nối">Cột khác của sheet ({cotKhac.length})</h5>
                <ul>
                  {cotKhac.map((c) => {
                    const id = `leaf::${c.id}`;
                    const mau = record ? fieldValueAt({ data: { fileId: c.fileId, sheetName: c.sheetName } }, { ref: c.ref }, sheets, record.sourceRow).trim() : '';
                    return (
                      <li
                        key={id}
                        data-src={id}
                        className={keo?.leaf?.id === c.id ? 'is-dragging' : ''}
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.setData('text/timat-field', id);
                          e.dataTransfer.effectAllowed = 'link';
                          keoRef.current = { leaf: c };
                          setKeo({ leaf: c });
                        }}
                        onDragEnd={() => { keoRef.current = null; setKeo(null); setDropOn(''); setDiem(null); }}
                        title={`${c.label} · cột ${c.letter}\n${mau || '(trống ở mã này)'}\nKéo vào một ô của bảng: tự đưa cột lên bàn và nối`}
                      >
                        <span className="mat-src-name"><GripVertical size={11} />{c.label}<code>{c.letter}</code></span>
                        <small className="mat-src-val">{mau ? ngan(mau.replace(/\s+/g, ' '), 60) : '—'}</small>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
            {!nhomNguon.length && !cotKhac.length && <p className="slot-muted">Không có trường nào khớp.</p>}
          </div>
        </section>
        <Keo value={cot.src} min={170} max={480} dau={1} onChange={(v) => doiCot({ src: v })} label="Độ rộng cột trường Tracking" />
        <div className="mat-gutter" aria-hidden="true" />

        <section
          className="mat-paper"
          onDragOver={(e) => {
            if (!keoRef.current) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'link';
            const k = oGanNhat(e.clientX, e.clientY);
            if (k !== dropOn) setDropOn(k);
            /* Dây tạm theo con trỏ chỉ khi chưa hút vào ô nào; đã hút thì dây bám ô, khỏi vẽ lại mỗi nhịp. */
            if (!k) setDiem({ x: e.clientX, y: e.clientY });
            else if (diem) setDiem(null);
          }}
          onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) { setDropOn(''); setDiem(null); } }}
          onDrop={(e) => { e.preventDefault(); thaVao(dropOn || oGanNhat(e.clientX, e.clientY)); }}
        >
          <div className="mat-table-scroll" ref={bangRef}>
            <table className="mat-table">
              {/* Cột chưa có dây nào (thường là Mục hợp đồng, Đánh giá) hẹp lại, nhường chỗ cho Đề bài / Đệ trình. */}
              <colgroup>
                <col className="is-row" />
                {sides.map((s) => <col key={s.key} className={fields.some((f) => f.side === s.key && (vao.get(f.key) || []).length) ? '' : 'is-thin'} />)}
              </colgroup>
              <thead>
                <tr>
                  <th scope="col">Dòng form</th>
                  {sides.map((s) => <th key={s.key} scope="col">{s.label}</th>)}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row}>
                    <th scope="row" title={ROW_LABEL[row] || row}>
                      {ROW_LABEL[row] || fieldAt(row, sides[0]?.key)?.label || row}
                      {!OWNED.has(row) && <small>Ti-MAT tự điền</small>}
                    </th>
                    {sides.map((s) => {
                      const f = fieldAt(row, s.key);
                      if (!f) return <td key={s.key} className="is-none" />;
                      const day = vao.get(f.key) || [];
                      const tay = goTay(record, f);
                      const v = tay ?? tuDong(record, f);
                      const x = tay === undefined ? xuat(record, f) : null;
                      const anh = x?.images || [];
                      const coChu = Boolean((v && v !== NA) || anh.length);
                      const go = !KHONG_GO.has(f.formRow);
                      const lop = [
                        'mat-cell', f.key === chon ? 'is-active' : '', dropOn === f.key ? 'is-drop' : '',
                        tay !== undefined ? 'is-edited' : coChu ? 'is-full' : day.length ? 'is-empty' : 'is-free',
                        x?.locked ? 'is-locked' : '',
                      ].filter(Boolean).join(' ');
                      const nguonO = day.map((e) => `← ${labelOf.get(`${e.source}::${e.sourceHandle}`) || e.sourceHandle}${e.data?.rule ? ` · ${nhanQuyTac(e.data)}` : ''}`).join('\n');
                      return (
                        <td
                          key={s.key}
                          data-cell={f.key}
                          className={lop}
                          onClick={() => { chonO(f.key); setDayChon(''); }}
                          onDoubleClick={() => { if (go) { chonO(f.key); setDangGo(f.key); } }}
                          title={go ? 'Bấm đúp để gõ tay cho riêng mã này · kéo trường Tracking vào để nối' : 'Dòng ảnh: chỉnh ở tab Form'}
                        >
                          <span className="mat-cell-ref">{f.cell || f.key}</span>
                          {goiYO(f.formRow, f.side).length > 0 && (
                            <span className={`mat-advice lv-${goiYO(f.formRow, f.side)[0].level}`} title={goiYO(f.formRow, f.side).map((g) => `${g.levelLabel}: ${g.why}`).join(' · ')}>!</span>
                          )}
                          {tay !== undefined && (
                            <span className="mat-cell-tag">
                              Gõ tay
                              <button type="button" title="Về chữ Ti-MAT tự lấy (chỉ mã này)" onClick={(e) => { e.stopPropagation(); veMacDinh(f); }}><RotateCcw size={11} /></button>
                            </span>
                          )}
                          {dangGo === f.key && record ? (
                            <OGo value={v === NA ? '' : v} onSave={(text) => luu(f, text)} onCancel={() => setDangGo('')} />
                          ) : (
                            <div className="mat-cell-val">
                              {anh.length > 0 && (
                                <span className="mat-cell-imgs">
                                  {anh.slice(0, 3).map((im, i) => <img key={`${im.name || ''}-${i}`} src={im.url} alt={im.name || 'ảnh'} loading="lazy" />)}
                                  {anh.length > 3 && <b>+{anh.length - 3}</b>}
                                </span>
                              )}
                              {v === NA && !anh.length ? <span className="mat-cell-na">N/A</span>
                                : v || (anh.length ? '' : x ? <span className="mat-cell-blank" title="File để trống ô này" /> : (day.length ? '(trống)' : '—'))}
                            </div>
                          )}
                          <small className={`mat-cell-src${day.length ? '' : ' is-mute'}`} title={nguonO}>
                            {x?.locked ? 'giữ theo form mẫu'
                              : day.length && !OWNED.has(f.formRow) && f.side !== 'evaluation' ? 'dây để xem · file do Ti-MAT tự điền'
                                : day.length ? ngan(nguonO.split('\n')[0], 44) + (day.length > 1 ? ` +${day.length - 1}` : '') : (dropOn === f.key ? 'thả để nối' : (x ? 'theo logic dựng sẵn' : 'chưa nối dây'))}
                          </small>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <Keo value={cot.insp} min={240} max={520} dau={-1} onChange={(v) => doiCot({ insp: v })} label="Độ rộng khung chỉnh" className="is-insp" />

        <aside className="mat-inspector">
          <MatMiniMap
            links={edges.filter((e) => e.target === table.id).map((e) => ({ id: e.id, src: `${e.source}::${e.sourceHandle}`, cell: e.targetHandle }))}
            fieldOrder={fields.map((f) => f.key)}
            srcLabel={(k) => labelOf.get(k) || k.split('::').pop()}
            cellLabel={(key, full = false) => {
              const f = fields.find((x) => x.key === key);
              if (!f) return key;
              const dong = ROW_LABEL[f.formRow] || f.label || f.formRow;
              const ben = SIDE_OF[f.side]?.label || f.side;
              return full ? `${f.cell || key} · ${dong} · ${ben}` : `${f.cell || key} ${dong.split('/')[0].trim()} · ${ben.split(' ')[0]}`;
            }}
            cellFull={(key) => coNoiDung(record, fields.find((x) => x.key === key))}
            chon={chon}
            hoverSrc={hoverSrc}
            onPickCell={(key) => {
              chonO(key);
              setDayChon('');
              bangRef.current?.querySelector(`[data-cell="${CSS.escape(key)}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
            }}
            onPickSrc={(k) => {
              setHoverSrc(k);
              srcRef.current?.querySelector(`[data-src="${CSS.escape(k)}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
            }}
          />
          {preview?.knowledge && (
            <section className={`mat-kn st-${preview.knowledge.status}`}>
              <header>
                <b>Tri thức nền</b>
                <span>{preview.knowledge.status === 'ok' && preview.knowledge.meta?.xuatLuc
                  ? `Ti-Vi · ${preview.knowledge.meta.soLuong?.muc ?? '?'} mục · xuất ${String(preview.knowledge.meta.xuatLuc).slice(0, 10)}`
                  : preview.knowledge.note}</span>
                {preview.reloadKnowledge && <button type="button" onClick={preview.reloadKnowledge} title="Hỏi lại Ti-Vi">Hỏi lại</button>}
              </header>
              {nen && (nen.ma ? (
                <>
                  <p><b>{nen.ma} · {nen.ten}</b> <span className="slot-muted">— {nen.viSao}</span></p>
                  {nen.dong && <p className="slot-muted">Dòng sản phẩm Ti-Vi nhận ra: <b>{nen.dong}</b></p>}
                  {nen.chiTieu?.length > 0 && (
                    <dl>{nen.chiTieu.map((c) => <React.Fragment key={c.label}><dt>{c.label}</dt><dd>{c.value}</dd></React.Fragment>)}</dl>
                  )}
                  {nen.batBuoc?.length > 0 && <p className="slot-muted">Trường nhóm này cần khai: {nen.batBuoc.join(', ')}</p>}
                </>
              ) : <p className="slot-muted">{nen.viSao}</p>)}
            </section>
          )}
          {fieldChon ? (
            <>
              <h4>{ROW_LABEL[fieldChon.formRow] || fieldChon.label} <span>· {SIDE_OF[fieldChon.side]?.label || fieldChon.side}</span> <code>{fieldChon.cell || fieldChon.key}</code></h4>
              {goiY.some((g) => g.row === fieldChon.formRow) && (
                <section className="mat-advice-box">
                  <header><b>Gợi ý đối chiếu</b><span>từ Spec gốc và tri thức Ti-Vi · chỉ để xem — Ti-MAT không sửa nội dung</span></header>
                  {goiY.filter((g) => g.row === fieldChon.formRow).map((g) => {
                    const da = specReview?.[g.id];
                    return (
                      <article key={g.id} className={`lv-${g.level}${da ? ' is-done' : ''}`}>
                        <div className="mat-advice-head"><span className="mat-advice-lv">{g.levelLabel}</span> {g.kindLabel} · {g.ask} <span className={`mat-advice-src src-${g.source || 'spec'}`}>{g.source === 'tivi' ? 'Tri thức Ti-Vi' : 'Spec gốc'}</span></div>
                        <p>{g.why}</p>
                        <dl>
                          {g.source === 'tivi'
                            ? <>{g.canCu && <><dt>Căn cứ</dt><dd className="mat-advice-quote">{g.canCu}</dd></>}</>
                            : <><dt>Spec</dt><dd>{g.spec}</dd></>}
                          <dt>Tracking</dt><dd>{g.tracking || '—'}</dd>
                        </dl>
                        {onSpecReview && (
                          <div className="mat-advice-act">
                            {da ? (
                              <><span>{da === 'seen' ? 'Đã xem' : 'Đã bỏ qua'}</span><button type="button" onClick={() => onSpecReview(g.id, null)}>Mở lại</button></>
                            ) : (
                              <><button type="button" onClick={() => onSpecReview(g.id, 'seen')}>Đã xem</button><button type="button" onClick={() => onSpecReview(g.id, 'skip')}>Bỏ qua</button></>
                            )}
                          </div>
                        )}
                      </article>
                    );
                  })}
                </section>
              )}

              <section className={`mat-final${tayChon !== undefined ? ' is-edited' : ''}`}>
                <header>
                  <span>Nội dung ô ở <b>{record ? recordLabel(record) : 'mã đang xem'}</b></span>
                  {tayChon !== undefined && <span className="mat-cell-tag">Gõ tay</span>}
                </header>
                {KHONG_GO.has(fieldChon.formRow) ? (
                  <p className="slot-muted">Dòng ảnh: chọn, cắt, đổi ảnh ở tab Form.</p>
                ) : (
                  <>
                    <textarea
                      key={`${record?.key}|${fieldChon.key}|${tayChon ?? ''}`}
                      className="mat-final-input"
                      defaultValue={tayChon ?? tuChon}
                      placeholder="(trống) — gõ để điền riêng cho mã này"
                      rows={4}
                      onBlur={(e) => luu(fieldChon, e.currentTarget.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); luu(fieldChon, e.currentTarget.value); } }}
                      aria-label="Nội dung ô cho riêng mã đang xem"
                    />
                    <div className="mat-final-actions">
                      <small><PencilLine size={12} /> Chỉ áp cho mã này · Ctrl+Enter để lưu</small>
                      {tayChon !== undefined && (
                        <button type="button" className="link-button" onClick={() => veMacDinh(fieldChon)}>
                          <RotateCcw size={12} /> Về mặc định
                        </button>
                      )}
                    </div>
                    {tayChon !== undefined && (
                      <p className="mat-final-auto">Ti-MAT tự lấy: <span>{tuChon || '(trống)'}</span></p>
                    )}
                  </>
                )}
              </section>

              <div className="mat-feeds-head">
                <span>Lấy từ dây</span>
                <small>{feeds.length ? `${feeds.length} dây · đổi ở đây là đổi cho mọi mã` : 'chưa có dây'}</small>
              </div>
              {feeds.length === 0 && <p className="slot-muted">Kéo một trường Tracking ở cột bên trái thả vào ô {fieldChon.cell || fieldChon.key} để nối.</p>}
              {feeds.map((feed) => (
                <FeedEditor
                  key={feed.edge.id}
                  feed={feed}
                  field={fieldChon}
                  record={record}
                  records={records}
                  learning={learning}
                  scorer={scorer}
                  learnOn={learnOn}
                  onLearnOn={onLearnOn}
                  onTeach={onTeach}
                  updateEdge={updateEdge}
                  cutEdge={cutEdge}
                />
              ))}
              {learning?.lines?.length > 0 && (
                <label className="learn-toggle" title="Dùng những dòng bạn đã chỉ ra (lưu trên máy) khi nhận dòng theo nội dung">
                  <input type="checkbox" checked={learnOn} onChange={(e) => onLearnOn?.(e.target.checked)} />
                  Dùng mẫu đã học khi nhận dòng <small>· {learning.lines.length} mẫu</small>
                </label>
              )}
            </>
          ) : <p className="slot-muted">Bấm một ô của bảng để xem và chỉnh.</p>}
        </aside>

        <svg className="mat-wires" width={geo.w} height={geo.h} aria-hidden="true">
          {geo.wires.map((x) => {
            const lit = x.cell === chon || x.src === hoverSrc || x.id === dayChon;
            return (
              <g key={x.id} className={['mat-wire', lit ? 'is-lit' : '', x.off ? 'is-off' : '', x.id === dayChon ? 'is-picked' : ''].filter(Boolean).join(' ')}>
                <path className="mat-wire-hit" d={congDay(x)} onClick={() => { chonO(x.cell); setDayChon(x.id); }} />
                <path className="mat-wire-line" d={congDay(x)} />
                <circle cx={x.x1} cy={x.y1} r="2.6" />
                <circle cx={x.x2} cy={x.y2} r="2.6" />
              </g>
            );
          })}
          {geo.ghost && (
            <g className={`mat-wire is-ghost${geo.ghost.snap ? ' is-snap' : ''}`}>
              <path className="mat-wire-line" d={congDay(geo.ghost)} />
              <circle cx={geo.ghost.x2} cy={geo.ghost.y2} r="4" />
            </g>
          )}
        </svg>
        {wPicked && (
          <div className="mat-wire-menu" style={{ left: (wPicked.x1 + wPicked.x2) / 2, top: (wPicked.y1 + wPicked.y2) / 2 }}>
            <button type="button" onClick={() => { cutEdge(wPicked.id); setDayChon(''); }}><Unlink size={12} /> Gỡ dây</button>
            <button type="button" className="is-mute" onClick={() => setDayChon('')}>Đóng</button>
          </div>
        )}
      </div>

      {canvas && (
        <section className={`mat-sodo${moSoDo ? ' is-open' : ''}`}>
          <button type="button" className="mat-sodo-head" onClick={doiSoDo} aria-expanded={moSoDo}>
            {moSoDo ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            <b>Sơ đồ đầy đủ</b>
            <small>canvas: bước biến đổi, gộp nhóm, kiểm tra — nối và gỡ dây làm ngay ở trên cũng được</small>
          </button>
          {moSoDo && canvas}
        </section>
      )}
    </div>
  );
}
