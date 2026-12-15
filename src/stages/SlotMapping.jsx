import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, Map as MapIcon, Maximize2, RotateCcw, Save, Trash2, User, X, ZoomIn, ZoomOut } from 'lucide-react';
import {
  sourceTokens, evaluateSlot, recipeFor, tokensIn, tokenSource, recipeParts, removeToken, addToken, USER,
  parseToken, tokenText, filterLabel, tokenValue,
  specRowsFor, recordLabel, SLOT_FIELDS, slotLabelKey, slotIssues,
} from '../slotForm.js';
import { fold, DETAIL_KINDS, detailPart } from '../fieldParse.js';
import { detailLike, describeSpec } from '../partPick.js';
import { suggestPick } from '../learning.js';
import { LearnSuggest, TeachLines } from './PartTools.jsx';
import '../matTable.css';
import '../slot.css';

/*
 * Bàn nối của form ô vàng.
 *
 * Trái: **mọi trường** của các file nguồn — những trường đang nối vào form
 * đứng đầu, rồi từng cột Tracking nguyên ô, trường Ti-MAT tách được từ
 * Details / Supplier, trường của spec gốc. Phải: các ô vàng của form master,
 * theo đúng nhãn in trên form. Giữa: **dây nối** — mỗi dây là một trường đổ
 * vào một ô, màu theo trạng thái của ô ấy ở mã đang xem.
 *
 * Kéo một trường thả vào ô là nối thêm (Alt khi thả: thay hết). Bấm dây để
 * chọn, rồi gỡ. Công thức lưu theo **nghĩa của nhãn** ("Loại/Code", "Nhà cung
 * cấp"), không theo địa chỉ ô — Tracking mới hay form master bản mới dời ô vẫn
 * dùng lại được, không phải nối lại. Muốn mang sang dự án khác thì lưu thành đơn.
 */

const GROUPS = [
  ['used', 'Đang nối vào form'],
  ['tracking', 'Nhận dạng'],
  ['contract', 'Đề bài · tách từ Details / Supplier'],
  ['proposal', 'Đệ trình · tách từ Details / Supplier'],
  ['review', 'Khối khác'],
  ['raw', 'Cột Tracking · nguyên ô'],
  ['spec', 'Spec gốc · chỉ để đối chiếu'],
];

export const STATUS_LABEL = {
  khop: 'Khớp', canhbao: 'Cảnh báo', nguoidung: 'Người đệ trình điền', thieu: 'Thiếu dữ liệu', trong: 'Không đổ',
};

const HOW_LABEL = { khop: 'khớp', canhbao: 'do dự → cảnh báo', thieu: 'không có', nguoidung: 'người điền' };

function StatusChip({ status }) {
  return <span className={`slot-chip is-${status}`}>{STATUS_LABEL[status] || status}</span>;
}

export function slotStats(layout, records, recipes, specByCode) {
  const per = {};
  const sheets = new Set();
  let warnCells = 0;
  layout.slots.forEach((slot) => { per[slot.id] = { khop: 0, canhbao: 0, nguoidung: 0, thieu: 0, trong: 0 }; });
  /* Đếm theo từng bản ghi (mỗi bản ghi một sheet) — 9 dòng "Air Grilles" cùng khoá vẫn là 9 sheet. */
  records.forEach((record, index) => {
    layout.slots.forEach((slot) => {
      const ev = evaluateSlot(slot, recipeFor(slot, recipes), record, specRowsFor(record, specByCode));
      per[slot.id][ev.status] += 1;
      if (ev.status === 'canhbao') { warnCells += 1; sheets.add(index); }
    });
  });
  return { per, warnCells, warnSheets: sheets.size };
}

/*
 * Lấy một phần của trường (user 23/11): bấm thay vì gõ cú pháp.
 *
 * Mỗi nút là một bộ lọc thật của công thức — bấm xong ô công thức hiện đúng chữ
 * `{col.K#-1}`, gõ tay cũng ra y như bấm. Con số "ra chữ ở x/y mã" chạy bộ lọc
 * trên **mọi mã** của dự án: một bộ lọc đúng ở mã đang xem mà sai ở 40 mã khác
 * thì phải thấy ngay ở đây, không phải lúc mở file xuất.
 */
function PartPicker({ partKey, record, records, onReplace, target = '', sourceLabel = '', learning = null, scorer = null, learnOn = false, onLearnOn = null, onTeach = null }) {
  const loc = parseToken(partKey);
  const goc = record ? tokenValue(record, loc.base).value : '';
  const dong = String(goc || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  /* Mã đang xem không có dấu | không có nghĩa cả dự án không có: 22/141 mã RFA có. */
  const coGach = useMemo(() => records.some((r) => /[|ǀ]/.test(tokenValue(r, loc.base).value)), [records, loc.base]);
  const raChu = useMemo(() => records.filter((r) => tokenValue(r, partKey).value).length, [records, partKey]);
  const coGoc = useMemo(() => records.filter((r) => tokenValue(r, loc.base).value).length, [records, loc.base]);
  /* Dòng theo nội dung: chỉ hiện loại nào có ở ít nhất một mã, kèm số mã nhận ra. */
  /* Chỉ cột dạng Details mới có hàng "Theo nội dung" — cột Vị trí 2 dòng thì không (ảnh user 27/11). */
  const goiCot = useMemo(() => records.map((r) => tokenValue(r, loc.base).value), [records, loc.base]);
  const laDetails = useMemo(() => loc.base.startsWith('col.') && detailLike(goiCot), [goiCot, loc.base]);
  const theoLoai = useMemo(() => (laDetails ? Object.keys(DETAIL_KINDS).map((k) => ({
    k, n: records.filter((r) => detailPart(tokenValue(r, loc.base).value, k)).length,
  })).filter((x) => x.n > 0) : []), [records, loc.base, laDetails]);
  /* Phần lọc hiện tại, dạng "#2" / "|kichthuoc" — chung một cách viết với dây MAT. */
  const specNay = tokenText('', { line: loc.line, ops: loc.ops, optional: false });
  const [boQua, setBoQua] = useState(false);
  const goiY = !specNay && !boQua && target ? suggestPick(learning, target, sourceLabel) : null;
  const dungGoiY = goiY && !goiY.spec.startsWith('@')
    ? () => { const t = parseToken(`x${goiY.spec}`); onReplace(tokenText(loc.base, { line: t.line, ops: t.ops, optional: loc.optional })); }
    : null;
  const tuyChon = loc.optional;
  const lam = (opt) => tokenText(loc.base, { optional: tuyChon, ...opt });
  const ngan = (t) => (t.length > 22 ? `${t.slice(0, 21)}…` : t);
  const lua = [
    { key: lam({}), label: 'Cả ô', title: 'Lấy nguyên ô' },
    ...(dong.length > 1 ? [{ key: lam({ line: { from: -1, to: null } }), label: 'Dòng cuối', title: dong[dong.length - 1] }] : []),
    ...(coGach || loc.ops.some((o) => o.name === 'sau' || o.name === 'truoc') ? [
      { key: lam({ ops: [{ name: 'sau', arg: '' }] }), label: 'Sau dấu |', title: 'Phần sau dấu | ở dòng có dấu ấy' },
      { key: lam({ ops: [{ name: 'truoc', arg: '' }] }), label: 'Trước dấu |', title: 'Phần trước dấu | ở dòng có dấu ấy' },
    ] : []),
    ...dong.slice(0, 8).map((l, i) => ({ key: lam({ line: { from: i + 1, to: null } }), label: `Dòng ${i + 1}`, title: l, hint: ngan(l) })),
    ...(loc.base.startsWith('col.') ? [{ key: lam({ ops: [{ name: 'vitri', arg: '' }] }), label: 'Từng vị trí', title: 'Mỗi vị trí một dòng, cặp EN / VI — dùng cho ô Vị trí sử dụng' }] : []),
  ];
  const luaLoai = theoLoai.map(({ k, n }) => {
    const v = detailPart(goc, k);
    return { key: lam({ ops: [{ name: k, arg: '' }] }), label: DETAIL_KINDS[k], title: `Dòng ${DETAIL_KINDS[k]} — nhận theo nội dung, dòng mấy cũng được · nhận ra ở ${n} mã${v ? `
Mã này: ${v}` : ''}`, hint: v ? ngan(v) : '—' };
  });
  const hienTai = tokenText(loc.base, { line: loc.line, ops: loc.ops, optional: false });
  return (
    <div className="slot-pick">
      <div className="slot-pick-row">
        <span className="slot-muted">Lấy:</span>
        {lua.map((o) => {
          const dang = tokenText(loc.base, { ...parseToken(o.key), optional: false }) === hienTai;
          return (
            <button key={o.key} type="button" className={dang ? 'is-on' : ''} title={o.title} onClick={() => onReplace(o.key)}>
              {o.label}{o.hint ? <em>{o.hint}</em> : null}
            </button>
          );
        })}
      </div>
      {luaLoai.length ? (
        <div className="slot-pick-row">
          <span className="slot-muted" title="Người nhập không giữ thứ tự dòng: Ti-MAT nhận từng dòng theo nội dung (số đo, màu, dấu |…)">Theo nội dung:</span>
          {luaLoai.map((o) => {
            const dang = tokenText(loc.base, { ...parseToken(o.key), optional: false }) === hienTai;
            return (
              <button key={o.key} type="button" className={dang ? 'is-on' : ''} title={o.title} onClick={() => onReplace(o.key)}>
                {o.label}<em>{o.hint}</em>
              </button>
            );
          })}
        </div>
      ) : null}
      {dungGoiY && <LearnSuggest suggestion={goiY} label={describeSpec(goiY.spec)} onAccept={dungGoiY} onDismiss={() => setBoQua(true)} />}
      <TeachLines raw={goc} spec={specNay} onTeach={onTeach} scorer={scorer} learnOn={learnOn} onLearnOn={onLearnOn} values={goiCot} />
      <div className="slot-pick-row">
        <label className="slot-pick-opt" title="Mã không có phần này thì bỏ qua phần ấy, ô vẫn ra chữ từ các phần còn lại">
          <input type="checkbox" checked={tuyChon} onChange={(e) => onReplace(tokenText(loc.base, { line: loc.line, ops: loc.ops, optional: e.target.checked }))} />
          Có thì lấy
        </label>
        <small className={raChu < coGoc ? 'slot-pick-warn' : ''}>
          ra chữ ở <b>{raChu}/{coGoc}</b> mã có dữ liệu{raChu < coGoc && !tuyChon ? ' — mã thiếu sẽ để trống cả ô' : ''}
        </small>
      </div>
    </div>
  );
}

const curve = (w) => `M ${w.x1} ${w.y1} C ${w.x1 + 46} ${w.y1}, ${w.x2 - 46} ${w.y2}, ${w.x2} ${w.y2}`;

const ZOOM_MIN = 0.4;
const ZOOM_MAX = 1.6;
const clampZoom = (z) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(z * 100) / 100));
const readZoom = () => { try { return clampZoom(Number(localStorage.getItem('timat-slot-zoom')) || 1); } catch { return 1; } };

/*
 * Sơ đồ thu nhỏ: cả bàn nối trong một khung — trường đang nối bên trái, ô vàng
 * bên phải, dây màu theo trạng thái ô ở mã đang xem. Bấm một đầu để nhảy tới
 * dòng ấy trên bàn nối. Không đo DOM: vẽ từ chính danh sách mối nối.
 */
function SlotMiniMap({ layout, links, usedKeys, labelOf, evals, active, hover, onPickSlot, onPickToken }) {
  const [open, setOpen] = React.useState(true);
  const W = 300;
  const rows = Math.max(usedKeys.length, layout.slots.length, 1);
  const H = rows * 15 + 18;
  const yOf = (i, n) => 9 + ((i + 0.5) * (H - 18)) / Math.max(n, 1);
  const leftY = new Map(usedKeys.map((k, i) => [k, yOf(i, usedKeys.length)]));
  const rightY = new Map(layout.slots.map((s, i) => [s.id, yOf(i, layout.slots.length)]));
  const LX = 112;
  const RX = 188;
  const short = (text, n) => (text.length > n ? `${text.slice(0, n - 1)}…` : text);
  return (
    <section className="slot-minimap">
      <header>
        <strong><MapIcon size={13} /> Sơ đồ thu nhỏ</strong>
        <small>{links.length} dây · {new Set(links.map((l) => l.slot.id)).size}/{layout.slots.length} ô</small>
        <button type="button" className="link-button" onClick={() => setOpen(!open)}>{open ? 'Thu gọn' : 'Mở'}</button>
      </header>
      {open && (
        <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Sơ đồ thu nhỏ các mối nối">
          {links.map((l) => {
            const y1 = leftY.get(l.key);
            const y2 = rightY.get(l.slot.id);
            const part = evals[l.slot.id]?.parts.find((p) => p.key === l.key);
            const lit = l.slot.id === active || hover === l.key;
            return (
              <path
                key={l.id}
                className={`mm-wire is-${part?.how || evals[l.slot.id]?.status || 'trong'} ${lit ? 'is-lit' : ''}`}
                d={`M ${LX} ${y1} C ${LX + 36} ${y1}, ${RX - 36} ${y2}, ${RX} ${y2}`}
              />
            );
          })}
          {usedKeys.map((k) => (
            <g key={k} className={`mm-node ${hover === k ? 'is-lit' : ''}`} onClick={() => onPickToken(k)}>
              <circle cx={LX} cy={leftY.get(k)} r="2.6" />
              <text x={LX - 5} y={leftY.get(k) + 3} textAnchor="end">{short(labelOf(k), 20)}</text>
            </g>
          ))}
          {layout.slots.map((s) => {
            const linked = links.some((l) => l.slot.id === s.id);
            return (
              <g key={s.id} className={`mm-node is-slot ${s.id === active ? 'is-active' : ''} ${linked ? '' : 'is-idle'} is-${evals[s.id]?.status || 'trong'}`} onClick={() => onPickSlot(s.id)}>
                <circle cx={RX} cy={rightY.get(s.id)} r="2.6" />
                <text x={RX + 5} y={rightY.get(s.id) + 3}>{s.cell} · {short(s.title.split(' / ')[0], 18)}</text>
              </g>
            );
          })}
        </svg>
      )}
    </section>
  );
}

export default function SlotMapping({
  layout, formName, records, columns, mapping = {}, recipes = {}, onRecipes, specByCode = {}, specRead = false, specOff = false,
  splitCodes = false, onSplitCodes,
  presets = [], appliedName = '', onSavePreset, onApplyPreset, onDeletePreset, selectedKey, onSelectKey,
  slotFields = {}, onSlotField, isExported = null,
  learning = null, scorer = null, learnOn = false, onLearnOn = null, onTeach = null,
}) {
  const tokens = useMemo(() => sourceTokens(columns), [columns]);
  const [active, setActive] = useState(layout.slots[0]?.id || '');
  const [picked, setPicked] = useState('');
  const [hover, setHover] = useState('');
  const [dropOn, setDropOn] = useState('');
  const [presetName, setPresetName] = useState(appliedName || '');
  const [filter, setFilter] = useState('');
  /*
   * Lọc danh sách "Xem thử mã" (user 23/11), cùng một luật với lúc xuất.
   *
   * "Mã sẽ xuất" dùng đúng hàm của bộ xuất (`isExported`: mã không bị tắt ở tab
   * Form và qua bộ lọc trạng thái) — không dựng luật thứ hai, nên danh sách ở
   * đây và các sheet trong file luôn là một tập. Lọc theo trạng thái của **ô
   * đang chọn** để đi thẳng tới những mã Ti-MAT đang cảnh báo hay đang thiếu.
   */
  const [timMa, setTimMa] = useState('');
  const [phamVi, setPhamViState] = useState(() => {
    try { return localStorage.getItem('timat-slot-preview-scope') || 'all'; } catch { return 'all'; }
  });
  const setPhamVi = (v) => {
    setPhamViState(v);
    try { localStorage.setItem('timat-slot-preview-scope', v); } catch { /* bộ nhớ bị chặn: vẫn lọc được */ }
  };
  const [locTrangThai, setLocTrangThai] = useState('');
  const soXuat = useMemo(() => (isExported ? records.filter(isExported).length : records.length), [records, isExported]);
  const record = records.find((r) => r.key === selectedKey) || records[0] || null;
  const specRows = useMemo(() => (record ? specRowsFor(record, specByCode) : []), [record, specByCode]);
  const stats = useMemo(() => slotStats(layout, records, recipes, specByCode), [layout, records, recipes, specByCode]);
  /* Ô form mà máy chưa hiểu nghĩa — chỗ form lệch so với form master, cần người dùng chỉ định. */
  const unknownSlots = useMemo(() => slotIssues(layout), [layout]);
  const slot = layout.slots.find((s) => s.id === active) || layout.slots[0];
  const recipe = slot ? recipeFor(slot, recipes) : '';
  const evals = useMemo(() => Object.fromEntries(layout.slots.map((s) => [
    s.id, record ? evaluateSlot(s, recipeFor(s, recipes), record, specRows) : null,
  /* `records` đổi (vd. bật mẫu đã học) thì tính lại, dù mã đang xem vẫn là cùng một bản ghi. */
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ])), [layout, recipes, record, specRows, records]);
  const ev = slot ? evals[slot.id] : null;

  /* Trạng thái của ô đang chọn ở từng mã — chỉ tính khi đang lọc theo trạng thái. */
  const trangThaiMa = useMemo(() => {
    if (!locTrangThai || !slot) return null;
    const r = recipeFor(slot, recipes);
    return new Map(records.map((rec) => [rec, evaluateSlot(slot, r, rec, specRowsFor(rec, specByCode)).status]));
  }, [locTrangThai, slot, recipes, records, specByCode]);
  const maLoc = useMemo(() => {
    const can = fold(timMa).trim().split(/\s+/).filter(Boolean);
    return records.filter((rec) => {
      if (phamVi === 'xuat' && isExported && !isExported(rec)) return false;
      if (phamVi === 'tat' && isExported && isExported(rec)) return false;
      if (trangThaiMa && trangThaiMa.get(rec) !== locTrangThai) return false;
      if (!can.length) return true;
      const hay = fold([recordLabel(rec), rec.code, ...(rec.codeGroup || []), rec.item].filter(Boolean).join(' '));
      return can.every((w) => hay.includes(w));
    });
  }, [records, timMa, phamVi, isExported, trangThaiMa, locTrangThai]);
  const viTri = record ? maLoc.indexOf(record) : -1;
  /* Mã đang xem bị lọc mất thì nhảy sang mã đầu tiên còn lại, để màn hình không nói về một mã đã ẩn. */
  useEffect(() => {
    if (maLoc.length && viTri < 0) onSelectKey(maLoc[0].key);
  }, [maLoc, viTri]);
  const buoc = (d) => {
    if (!maLoc.length) return;
    const i = viTri < 0 ? 0 : (viTri + d + maLoc.length) % maLoc.length;
    onSelectKey(maLoc[i].key);
  };
  const slotPresets = presets.filter((p) => p.slotRecipes);
  const custom = Object.keys(recipes).length;
  const pathOf = useCallback((key) => tokenSource(key, mapping, columns), [mapping, columns]);
  const labelOf = (key) => {
    const loc = parseToken(key);
    const ten = tokens.find((t) => t.key === loc.base)?.label || loc.base;
    return loc.filtered ? `${ten} · ${filterLabel(loc)}` : ten;
  };
  const replaceToken = (id, from, to) => {
    const r = recipeFor(slotById(id), recipes);
    if (from === to || !r.includes(`{${from}}`)) return;
    setRecipeOf(id, r.replace(`{${from}}`, `{${to}}`));
  };

  /* Mọi mối nối: một trường → một ô. */
  const links = useMemo(() => layout.slots.flatMap((s) => {
    const r = recipeFor(s, recipes);
    if (!r || r === USER) return [];
    return tokensIn(r).map((key, i) => ({ id: `${s.id}|${key}|${i}`, slot: s, key }));
  }), [layout, recipes]);
  const usedKeys = useMemo(() => [...new Set(links.map((l) => l.key))], [links]);

  const setRecipeOf = (id, value) => onRecipes({ ...recipes, [id]: value });
  const resetOf = (id) => { const next = { ...recipes }; delete next[id]; onRecipes(next); };
  const slotById = (id) => layout.slots.find((s) => s.id === id);
  const connect = (id, key, replace) => {
    setRecipeOf(id, addToken(recipeFor(slotById(id), recipes), key, replace));
    setActive(id);
  };
  const unlink = (id, key) => {
    setRecipeOf(id, removeToken(recipeFor(slotById(id), recipes), key));
    setPicked('');
  };

  /* ---------------------------------------------------------------- dây nối */
  const boardRef = useRef(null);
  const srcRef = useRef(null);
  const zoomRef = useRef(null);
  const [geo, setGeo] = useState({ w: 0, h: 0, wires: [] });
  const [boardH, setBoardH] = useState(0);

  /*
   * Phóng to / thu nhỏ bàn nối. Bàn được `scale` cả khối (dây nằm trong nên
   * co giãn theo); bề ngang bố trí là 100% / zoom để thu nhỏ thì các cột có
   * thêm chỗ, còn chiều cao khung ngoài đặt bằng chiều cao thật × zoom.
   */
  const [zoom, setZoomState] = useState(readZoom);
  const setZoom = (value) => {
    const z = clampZoom(value);
    setZoomState(z);
    try { localStorage.setItem('timat-slot-zoom', String(z)); } catch { /* bộ nhớ trình duyệt bị chặn: vẫn zoom được */ }
  };
  const fitZoom = () => {
    const h = boardRef.current?.offsetHeight || 1;
    setZoom(Math.min(1, Math.max(ZOOM_MIN, (window.innerHeight - 200) / h)));
  };

  const measure = useCallback(() => {
    const board = boardRef.current;
    const list = srcRef.current;
    if (!board || !list) return;
    const k = zoom || 1;
    const b = board.getBoundingClientRect();
    const box = list.getBoundingClientRect();
    /* Toạ độ đo được đã nhân zoom; chia lại để vẽ trong hệ của bàn (cũng bị scale). */
    const top = (box.top - b.top) / k + 10;
    const bottom = (box.bottom - b.top) / k - 10;
    const edge = (box.right - b.left) / k;
    const wires = links.map((link) => {
      const dst = board.querySelector(`[data-slot="${CSS.escape(link.slot.id)}"]`);
      if (!dst) return null;
      const d = dst.getBoundingClientRect();
      const src = list.querySelector(`[data-token="${CSS.escape(link.key)}"]`);
      let x1 = edge;
      let y1 = top;
      let off = true;
      if (src) {
        const s = src.getBoundingClientRect();
        const mid = (s.top + s.height / 2 - b.top) / k;
        off = mid < top || mid > bottom;
        y1 = Math.min(Math.max(mid, top), bottom);
        x1 = off ? edge : (s.right - b.left) / k;
      }
      return { ...link, x1, y1, x2: (d.left - b.left) / k, y2: (d.top + d.height / 2 - b.top) / k, off };
    }).filter(Boolean);
    setGeo({ w: b.width / k, h: b.height / k, wires });
    setBoardH(board.offsetHeight);
  }, [links, zoom]);

  useLayoutEffect(() => { measure(); }, [measure, record?.key, filter, active]);

  /* Ctrl + lăn chuột trên bàn nối: phóng to / thu nhỏ bàn, không phải cả trang. */
  useEffect(() => {
    const el = zoomRef.current;
    if (!el) return undefined;
    const onWheel = (e) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      setZoomState((z) => {
        const next = clampZoom(z + (e.deltaY < 0 ? 0.1 : -0.1));
        try { localStorage.setItem('timat-slot-zoom', String(next)); } catch { /* bỏ qua */ }
        return next;
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const jumpToSlot = (id) => {
    setActive(id);
    setPicked('');
    boardRef.current?.querySelector(`[data-slot="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };
  const jumpToToken = (key) => {
    setHover(key);
    srcRef.current?.querySelector(`[data-token="${CSS.escape(key)}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };
  useEffect(() => {
    const board = boardRef.current;
    const list = srcRef.current;
    if (!board || !list) return undefined;
    let frame = 0;
    const later = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(measure); };
    const ro = new ResizeObserver(later);
    ro.observe(board);
    list.addEventListener('scroll', later);
    return () => { ro.disconnect(); list.removeEventListener('scroll', later); cancelAnimationFrame(frame); };
  }, [measure]);

  const shown = tokens.filter((t) => !filter || `${t.key} ${t.label}`.toLowerCase().includes(filter.toLowerCase()));
  const groups = GROUPS.map(([group, title]) => [
    group, title,
    group === 'used' ? usedKeys.map((key) => tokens.find((t) => t.key === key) || { key, label: key }).filter((t) => shown.includes(t)) : shown.filter((t) => t.group === group),
  ]).filter(([, , list]) => list.length);
  const pickedWire = geo.wires.find((w) => w.id === picked);
  const partOf = (link) => evals[link.slot.id]?.parts.find((p) => p.key === link.key);

  return (
    <div className="slot-board">
      <header className="slot-board-head">
        <div>
          <h3>Form master · {formName}</h3>
          {layout.source === 'suy' && (
            <p className="slot-source-note">
              Form master không còn ô tô vàng và dự án chưa lưu bố cục nào — Ti-MAT <b>suy</b> {layout.slots.length} ô nhận giá trị
              từ nhãn kết thúc “:” (ô trống bên phải nhãn, hoặc ngay dưới nhãn). Kiểm lại cột ô ở giữa trước khi xuất; muốn chắc chắn
              thì tô vàng lại các ô nhận giá trị trong form master một lần — Ti-MAT sẽ nhớ bố cục ấy cho các bản sau.
            </p>
          )}
          {layout.source === 'da-luu' && (
            <p className="slot-source-note">
              Form master không còn ô tô vàng — Ti-MAT tìm lại {layout.slots.length} ô theo nhãn, dựa trên bố cục ô vàng đã lưu
              {layout.from ? ` từ ${layout.from}` : ''}.{layout.missing?.length ? ` Không thấy nhãn của: ${layout.missing.join(', ')}.` : ''}
            </p>
          )}
          {layout.source === 'pptx' && (
            <p className="slot-source-note">
              Form PowerPoint: {layout.inferred
                ? `slide trống nên Ti-MAT suy ${layout.slots.length} ô nhận giá trị từ nhãn còn trống trên slide master (khung chữ dựng khi xuất, form gốc không đổi)`
                : `${layout.slots.length} shape chữ trên slide là ${layout.slots.length} ô nhận giá trị, theo thứ tự hiển thị`}
              ({layout.slots.map((s) => `${s.order}. ${s.cell} → ${s.field ? s.title.split(' / ')[0] : '?'}`).join(' · ')}).
              Trường của mỗi shape lấy theo nhãn in trên slide master gần nó; đặt tên shape (Selection Pane) theo tên trường cũng được.
              Cùng đơn công thức với form RFA Excel. Mỗi mã một slide; chữ dài thì thu cỡ cho vừa khung, không sang trang.
            </p>
          )}
          <p>
            {layout.slots.length} ô {layout.source === 'mau' || !layout.source ? 'vàng ' : ''}nhận giá trị trên {layout.source === 'pptx' ? '' : 'sheet '}“{layout.sheetName}”
            {layout.checkboxes.length ? ` · ${layout.checkboxes.length} ô tích để nguyên` : ''}
            {layout.logos.length ? ` · logo ${layout.logos.join(', ')} giữ nguyên` : ''}.
            {' '}Mỗi mã một sheet, định dạng lấy theo đúng form master. Kéo trường bên trái thả vào ô vàng để nối
            (giữ Alt khi thả để thay hết); bấm một dây để xem đường dẫn hoặc gỡ.
          </p>
        </div>
        <div className="slot-board-stats">
          <span><b>{records.length}</b> sheet</span>
          <span><b>{links.length}</b> dây nối · {new Set(links.map((l) => l.slot.id)).size} ô</span>
          <span className={stats.warnCells ? 'is-warn' : ''}><b>{stats.warnCells}</b> ô cảnh báo · {stats.warnSheets} sheet</span>
          <span>{custom ? `${custom} ô đã chỉnh` : 'Công thức mặc định'}</span>
          {specOff && <span className="is-mute">Không so sánh spec gốc (đã tắt)</span>}
          {!specOff && !specRead && <span className="is-mute">Chưa đọc spec gốc — chưa đối chiếu</span>}
        </div>
      </header>

      <div className="slot-presets">
        <select value="" onChange={(e) => { const p = slotPresets.find((x) => x.id === e.target.value); if (p) onApplyPreset(p); }}>
          <option value="">{slotPresets.length ? 'Áp đơn đã lưu…' : 'Chưa có đơn nào'}</option>
          {slotPresets.map((p) => <option key={p.id} value={p.id}>{p.name}{p.fromProject ? ` · ${p.fromProject}` : ''}</option>)}
        </select>
        <input value={presetName} placeholder="Tên đơn, vd. RFA chuẩn PMTK" onChange={(e) => setPresetName(e.target.value)} />
        <button type="button" className="ghost-button" disabled={!presetName.trim()} onClick={() => onSavePreset(presetName.trim())}>
          <Save size={14} /> Lưu thành đơn
        </button>
        <button type="button" className="ghost-button" disabled={!custom} onClick={() => onRecipes({})}>
          <RotateCcw size={14} /> Về mặc định
        </button>
        <label className="slot-split" title="Ô Tracking gom nhiều mã (vd. 7 mã sơn cùng quy cách): mặc định một sheet, ô Mã vật liệu ghi đủ các mã. Bật để mỗi mã một sheet riêng.">
          <input type="checkbox" checked={splitCodes} onChange={(e) => onSplitCodes?.(e.target.checked)} />
          Tách ô nhiều mã thành nhiều sheet
        </label>
        {appliedName && <small>Đang theo đơn “{appliedName}”</small>}
        {slotPresets.some((p) => p.name === appliedName) && (
          <button type="button" className="ghost-button" onClick={() => onDeletePreset(slotPresets.find((p) => p.name === appliedName))}>
            <Trash2 size={14} /> Bỏ đơn
          </button>
        )}
      </div>

      <div className="slot-work">
        <div className="slot-stage">
        <div className="slot-zoombar">
          <button type="button" className="ghost-button" title="Thu nhỏ" onClick={() => setZoom(zoom - 0.1)} disabled={zoom <= ZOOM_MIN}><ZoomOut size={14} /></button>
          <span className="slot-zoom-value">{Math.round(zoom * 100)}%</span>
          <button type="button" className="ghost-button" title="Phóng to" onClick={() => setZoom(zoom + 0.1)} disabled={zoom >= ZOOM_MAX}><ZoomIn size={14} /></button>
          <button type="button" className="ghost-button" onClick={() => setZoom(1)} disabled={zoom === 1}>100%</button>
          <button type="button" className="ghost-button" onClick={fitZoom}><Maximize2 size={14} /> Vừa khung</button>
          <small>Ctrl + lăn chuột trên bàn nối để phóng to / thu nhỏ</small>
        </div>
        <div className="slot-zoom" ref={zoomRef} style={{ height: boardH ? Math.ceil(boardH * zoom) : undefined }}>
        <div
          className="slot-canvas"
          ref={boardRef}
          style={zoom === 1 ? undefined : { transform: `scale(${zoom})`, transformOrigin: '0 0', width: `${100 / zoom}%` }}
        >
          <aside className="slot-sources" ref={srcRef}>
            <input className="slot-filter" value={filter} placeholder="Lọc trường…" onChange={(e) => setFilter(e.target.value)} />
            {groups.map(([group, title, list]) => (
              <section key={group} className={group === 'used' ? 'is-used' : ''}>
                <h4>{title}{group === 'used' ? ` · ${list.length}` : ''}</h4>
                <ul>
                  {list.map((t) => {
                    const value = record && t.group !== 'spec'
                      ? evaluateSlot({ field: null }, `{${t.key}}`, record, specRows).text : '';
                    const path = pathOf(t.key);
                    const cells = links.filter((l) => l.key === t.key).map((l) => l.slot.cell);
                    return (
                      <li
                        key={t.key}
                        data-token={group === 'used' ? t.key : undefined}
                        className={`${hover === t.key ? 'is-hover' : ''} ${cells.length ? 'is-linked' : ''}`}
                        draggable
                        onDragStart={(e) => { e.dataTransfer.setData('text/timat-token', t.key); e.dataTransfer.effectAllowed = 'link'; }}
                        onMouseEnter={() => setHover(t.key)}
                        onMouseLeave={() => setHover('')}
                        onDoubleClick={() => slot && connect(slot.id, t.key, false)}
                        title={`${path.text}\nKéo thả vào ô vàng để nối · bấm đúp: nối vào ô đang chọn (${slot?.cell || ''})${value ? `\nGiá trị ở ${record.code}: ${value}` : ''}`}
                      >
                        <span className="slot-src-label">{t.label}</span>
                        <small className="slot-src-path">{path.letter ? `cột ${path.letter}` : t.group === 'spec' ? 'spec' : ''}{cells.length ? ` → ${cells.join(', ')}` : ''}</small>
                        {value && <small className="slot-src-value">{value}</small>}
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </aside>

          <section className="slot-paper">
            <div className="slot-paper-bar">
              <label>
                Xem thử mã
                <select value={viTri < 0 ? '' : record?.key || ''} onChange={(e) => onSelectKey(e.target.value)}>
                  {viTri < 0 && <option value="">— không mã nào khớp bộ lọc —</option>}
                  {maLoc.map((r, i) => <option key={`${r.key}-${r.sourceRow}-${i}`} value={r.key}>{recordLabel(r)}</option>)}
                </select>
              </label>
              <span className="slot-step">
                <button type="button" onClick={() => buoc(-1)} disabled={maLoc.length < 2} title="Mã trước"><ChevronLeft size={14} /></button>
                <b>{viTri < 0 ? 0 : viTri + 1}/{maLoc.length}</b>
                <button type="button" onClick={() => buoc(1)} disabled={maLoc.length < 2} title="Mã sau"><ChevronRight size={14} /></button>
              </span>
              <input className="slot-find" type="search" value={timMa} placeholder="Tìm mã, tên…" onChange={(e) => setTimMa(e.target.value)} />
              <select className="slot-scope" value={phamVi} onChange={(e) => setPhamVi(e.target.value)} title="Cùng luật với lúc xuất: mã tắt ở tab Form và bộ lọc trạng thái">
                <option value="all">Tất cả mã ({records.length})</option>
                <option value="xuat">Mã sẽ xuất ({soXuat})</option>
                <option value="tat">Mã không xuất ({records.length - soXuat})</option>
              </select>
              <select className="slot-scope" value={locTrangThai} onChange={(e) => setLocTrangThai(e.target.value)} title={`Trạng thái của ô ${slot?.cell || ''} ở từng mã`}>
                <option value="">Ô {slot?.cell}: mọi trạng thái</option>
                {slot && Object.entries(stats.per[slot.id]).filter(([, n]) => n).map(([k, n]) => (
                  <option key={k} value={k}>Ô {slot.cell}: {STATUS_LABEL[k] || k} ({n})</option>
                ))}
              </select>
              {(timMa || phamVi !== 'all' || locTrangThai) && (
                <button type="button" className="link-button" onClick={() => { setTimMa(''); setPhamVi('all'); setLocTrangThai(''); }}>Bỏ lọc</button>
              )}
              {record?.codeGroup && (
                <small>
                  {record.split
                    ? `1 trong ${record.codeGroup.length} mã cùng ô Tracking dòng ${record.sourceRow + 1}`
                    : `${record.codeGroup.length} mã cùng ô Tracking dòng ${record.sourceRow + 1} — một sheet, ghi đủ các mã`}
                </small>
              )}
            </div>
            <ol>
              {layout.slots.map((s) => {
                const r = recipeFor(s, recipes);
                const e = evals[s.id];
                const count = stats.per[s.id];
                const keys = r && r !== USER ? tokensIn(r) : [];
                return (
                  <li
                    key={s.id}
                    data-slot={s.id}
                    className={`${s.id === slot?.id ? 'is-active' : ''} ${s.continuation ? 'is-cont' : ''} ${dropOn === s.id ? 'is-drop' : ''}`}
                    onClick={() => { setActive(s.id); setPicked(''); }}
                    onDragOver={(e2) => { e2.preventDefault(); setDropOn(s.id); }}
                    onDragLeave={() => setDropOn('')}
                    onDrop={(e2) => {
                      e2.preventDefault();
                      setDropOn('');
                      const key = e2.dataTransfer.getData('text/timat-token');
                      if (key) connect(s.id, key, e2.altKey);
                    }}
                  >
                    <code>{s.cell}</code>
                    <div className="slot-label">
                      <strong>{s.title}</strong>
                      <small>
                        {r === USER ? 'người đệ trình tự điền' : keys.length
                          ? keys.map((k) => { const p = pathOf(k); return `${p.letter || 'spec'} › ${labelOf(k)}`; }).join(' + ')
                          : r ? r : 'chưa nối — không đổ'}
                      </small>
                    </div>
                    <div className={`slot-value is-${e?.status || 'trong'}`}>{e?.text || (e?.status === 'nguoidung' ? '—' : '')}</div>
                    <div className="slot-count" title="Số sheet cảnh báo · thiếu dữ liệu ở ô này">
                      {count.canhbao > 0 && <span className="is-canhbao">{count.canhbao}</span>}
                      {count.thieu > 0 && <span className="is-thieu">{count.thieu}</span>}
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>

          <svg className="slot-wires" width={geo.w} height={geo.h} aria-hidden="true">
            {geo.wires.map((w) => {
              const status = evals[w.slot.id]?.status || 'trong';
              const part = partOf(w);
              const lit = w.slot.id === slot?.id || hover === w.key || picked === w.id;
              return (
                <g key={w.id} className={`slot-wire is-${part?.how || status} ${lit ? 'is-lit' : ''} ${w.off ? 'is-off' : ''} ${picked === w.id ? 'is-picked' : ''}`}>
                  <path className="slot-wire-hit" d={curve(w)} onClick={() => { setActive(w.slot.id); setPicked(w.id); }} />
                  <path className="slot-wire-line" d={curve(w)} />
                  <circle cx={w.x2} cy={w.y2} r="3.5" />
                  <title>
                    {`${labelOf(w.key)} — ${pathOf(w.key).text}\n→ ${w.slot.cell} ${w.slot.title}`
                      + `${part ? `\n${record?.code}: “${part.value || '(không có)'}” · ${HOW_LABEL[part.how] || part.how}\n${part.from}` : ''}`}
                  </title>
                </g>
              );
            })}
          </svg>
          {pickedWire && (
            <div className="slot-wire-menu" style={{ left: (pickedWire.x1 + pickedWire.x2) / 2, top: (pickedWire.y1 + pickedWire.y2) / 2 }}>
              <span>{labelOf(pickedWire.key)} → {pickedWire.slot.cell}</span>
              <button type="button" onClick={() => unlink(pickedWire.slot.id, pickedWire.key)}><X size={12} /> Gỡ dây</button>
            </div>
          )}
        </div>
        </div>
        </div>

        <div className="slot-side">
        <SlotMiniMap
          layout={layout}
          links={links}
          usedKeys={usedKeys}
          labelOf={labelOf}
          evals={evals}
          active={slot?.id}
          hover={hover}
          onPickSlot={jumpToSlot}
          onPickToken={jumpToToken}
        />
        <aside className="slot-inspector">
          {unknownSlots.length > 0 && (
            <div className="slot-unknown">
              <strong><AlertTriangle size={13} /> {unknownSlots.length} ô form chưa biết là trường nào</strong>
              <p>Form đang lệch so với form master ở những ô này. Bấm từng ô rồi chọn "Ô này là trường" trước khi nối dây — nối cho ô máy không hiểu nghĩa thì đơn mapping mang sang dự án sau cũng không áp được.</p>
              <div className="slot-unknown-list">
                {unknownSlots.slice(0, 6).map((issue) => (
                  <button key={issue.id} type="button" className="link-button" onClick={() => jumpToSlot(layout.slots.find((s) => s.cell === issue.cell)?.id)}>
                    {issue.cell}
                  </button>
                ))}
                {unknownSlots.length > 6 && <span className="slot-muted">+{unknownSlots.length - 6} ô nữa</span>}
              </div>
            </div>
          )}
          {slot && (
            <>
              <h4>{slot.title} <code>{slot.cell}</code></h4>
              <p className="slot-muted">Nhãn trên form: “{slot.label || '—'}”{slot.root ? ` · ô nối tiếp của ${slot.root}` : ''}</p>

              {/*
                * Ô này là trường nào — người dùng chốt, máy nghe theo (1.3.14).
                *
                * Form master bản khác ghi nhãn khác đi là máy hết nhận ra, và
                * mọi công thức đã dựng cho trường ấy không áp được. Chỉ định ở
                * đây ghi theo **nhãn in trên form**, nên dời dòng, chèn cột hay
                * đổi màu ô đều không làm mất.
                */}
              {!slot.continuation && (
                <label className="slot-field-pick">
                  Ô này là trường
                  <select
                    value={slot.field || ''}
                    onChange={(event) => onSlotField?.(slot.labelKey || slotLabelKey(slot.label, slot.cell), event.target.value || '')}
                  >
                    <option value="">— chưa rõ, để trống —</option>
                    {SLOT_FIELDS.map((field) => <option key={field.key} value={field.key}>{field.label}</option>)}
                  </select>
                  {slot.chosen
                    ? (
                      <button type="button" className="link-button" onClick={() => onSlotField?.(slot.labelKey || slotLabelKey(slot.label, slot.cell), null)}>
                        để máy đoán lại
                      </button>
                    )
                    : <span className="slot-muted">máy đoán theo nhãn</span>}
                </label>
              )}

              <div className="slot-recipe-chips">
                {recipe === USER && <span className="slot-muted">Người đệ trình tự điền — Ti-MAT để nguyên ô như form master.</span>}
                {recipe !== USER && !recipe && <span className="slot-muted">Chưa nối trường nào — ô để nguyên. Kéo một trường vào ô này để nối.</span>}
                {recipe !== USER && recipeParts(recipe).map((part, i) => (part.type === 'token' ? (
                  <span key={i} className={`slot-token ${picked.startsWith(`${slot.id}|${part.key}|`) ? 'is-picked' : ''}`} title={pathOf(part.key).text}>
                    {labelOf(part.key)}
                    <button type="button" title="Gỡ trường này" onClick={() => unlink(slot.id, part.key)}><X size={11} /></button>
                  </span>
                ) : <span key={i} className="slot-sep">{part.value.trim() ? part.value : '␣'}</span>))}
              </div>

              <label className="slot-recipe">
                Công thức (sửa chữ nối giữa các trường)
                <input
                  value={recipe === USER ? '' : recipe}
                  placeholder={recipe === USER ? 'Người đệ trình tự điền' : '{p.colour}_{p.productCode}'}
                  onChange={(e) => setRecipeOf(slot.id, e.target.value)}
                />
              </label>
              <div className="slot-actions">
                <button type="button" className="ghost-button" onClick={() => setRecipeOf(slot.id, USER)}><User size={14} /> Người đệ trình điền</button>
                <button type="button" className="ghost-button" onClick={() => setRecipeOf(slot.id, '')}>Không đổ</button>
                <button type="button" className="ghost-button" disabled={!Object.prototype.hasOwnProperty.call(recipes, slot.id)} onClick={() => resetOf(slot.id)}>
                  <RotateCcw size={14} /> Mặc định
                </button>
              </div>

              {ev && (
                <div className="slot-preview">
                  <div className="slot-preview-head"><StatusChip status={ev.status} /> <span>{recordLabel(record)}</span></div>
                  <div className={`slot-preview-value is-${ev.status}`}>{ev.text || '(trống)'}</div>
                  {ev.parts.length > 0 && (
                    <ul className="slot-parts">
                      {ev.parts.map((p, i) => (
                        <li key={`${p.key}|${i}`} className={`is-${p.how}${p.duplicate ? ' is-dup' : ''}`}>
                          <b>{labelOf(p.key)}</b>
                          <span>{p.value || (p.optional ? '(không có — bỏ qua)' : '(không có)')}{p.duplicate ? ' — trùng phần trước, bỏ' : ''}</span>
                          <small>Đường dẫn: {pathOf(p.key).text}</small>
                          <small>{p.from}</small>
                          <PartPicker
                            partKey={p.key}
                            record={record}
                            records={records}
                            onReplace={(next) => replaceToken(slot.id, p.key, next)}
                            target={`rfa:${String(slot.field || slot.id).replace(/#\d+$/, '')}`}
                            sourceLabel={labelOf(parseToken(p.key).base)}
                            learning={learning}
                            scorer={scorer}
                            learnOn={learnOn}
                            onLearnOn={onLearnOn}
                            onTeach={onTeach}
                          />
                        </li>
                      ))}
                      <li className="slot-pick-add">
                        <button type="button" className="link-button" onClick={() => setRecipeOf(slot.id, `${recipe} {${parseToken(ev.parts[ev.parts.length - 1].key).base}#-1}`)}>
                          + Lấy thêm một phần khác của trường cuối
                        </button>
                      </li>
                    </ul>
                  )}
                  {ev.checks.length > 0 && (
                    <ul className="slot-checks">
                      {ev.checks.map((c) => (
                        <li key={c.key} className={c.ok ? 'is-ok' : 'is-bad'}>
                          {c.ok ? <CheckCircle2 size={13} /> : <AlertTriangle size={13} />}
                          {c.ok ? `Khớp spec: “${c.spec}”` : c.why}
                        </li>
                      ))}
                    </ul>
                  )}
                  {ev.status === 'canhbao' && <p className="slot-muted">Xuất vẫn điền giá trị này, chữ đỏ đậm trên nền form master để người đệ trình kiểm.</p>}
                </div>
              )}

              <div className="slot-dist">
                {Object.entries(stats.per[slot.id]).filter(([, n]) => n).map(([k, n]) => (
                  <button
                    key={k}
                    type="button"
                    className={`slot-dist-pick ${locTrangThai === k ? 'is-on' : ''}`}
                    title={locTrangThai === k ? 'Bỏ lọc trạng thái' : `Chỉ xem những mã ô này đang ${STATUS_LABEL[k] || k}`}
                    onClick={() => setLocTrangThai(locTrangThai === k ? '' : k)}
                  >
                    <StatusChip status={k} /> {n}
                  </button>
                ))}
              </div>
            </>
          )}
        </aside>
        </div>
      </div>
    </div>
  );
}

/**
 * Tab Form của form ô vàng: từng sheet sẽ xuất, ô nào cảnh báo, bật / tắt sheet.
 * `isExported` gộp cả mã tắt tay lẫn lọc trạng thái — cùng tập với bộ xuất.
 */
export function SlotSheets({
  layout, records, recipes = {}, specByCode = {}, hidden = [], onHidden, onSelectKey, onOpenMapping,
  isExported = null, statusOf = null,
}) {
  const [onlyWarn, setOnlyWarn] = useState(false);
  const hiddenSet = new Set(hidden);
  const rows = useMemo(() => records.map((record) => {
    const evs = layout.slots.map((slot) => ({ slot, ev: evaluateSlot(slot, recipeFor(slot, recipes), record, specRowsFor(record, specByCode)) }));
    return { record, evs, warn: evs.filter((x) => x.ev.status === 'canhbao') };
  }), [layout, records, recipes, specByCode]);
  const list = onlyWarn ? rows.filter((r) => r.warn.length) : rows;
  const toggle = (code) => {
    const next = new Set(hiddenSet);
    if (next.has(code)) next.delete(code); else next.add(code);
    onHidden([...next]);
  };
  const cols = layout.slots.filter((s) => !s.continuation);

  return (
    <div className="slot-sheets">
      <header>
        <p>
          <b>{records.filter((r) => (isExported ? isExported(r) : !hiddenSet.has(r.code || r.key))).length}</b>/{records.length} sheet sẽ xuất ·
          {' '}<b>{rows.filter((r) => r.warn.length).length}</b> sheet có ô cảnh báo (chữ đỏ đậm khi xuất)
        </p>
        <label><input type="checkbox" checked={onlyWarn} onChange={(e) => setOnlyWarn(e.target.checked)} /> Chỉ sheet có cảnh báo</label>
      </header>
      <div className="slot-sheets-scroll">
        <table>
          <thead>
            <tr>
              <th>Xuất</th>
              <th>Mã</th>
              {statusOf && <th>Trạng thái</th>}
              {cols.map((s) => <th key={s.id} title={s.title}>{s.cell}</th>)}
              <th>Cảnh báo</th>
            </tr>
          </thead>
          <tbody>
            {list.map(({ record, evs, warn }, i) => (
              <tr key={`${record.key}-${record.sourceRow}-${i}`} className={hiddenSet.has(record.code || record.key) ? 'is-off' : isExported && !isExported(record) ? 'is-filtered' : ''}
                title={!hiddenSet.has(record.code || record.key) && isExported && !isExported(record) ? 'Không xuất: trạng thái không nằm trong các trạng thái đã chọn' : undefined}>
                <td><input type="checkbox" checked={!hiddenSet.has(record.code || record.key)} onChange={() => toggle(record.code || record.key)} /></td>
                <td><button type="button" className="link-button" onClick={() => { onSelectKey(record.key); onOpenMapping?.(); }}>{recordLabel(record)}</button></td>
                {statusOf && <td className="slot-sheets-status">{statusOf(record) || '—'}</td>}
                {cols.map((s) => {
                  const hit = evs.find((x) => x.slot.id === s.id).ev;
                  return <td key={s.id} className={`is-${hit.status}`} title={hit.text || STATUS_LABEL[hit.status]}>{hit.text ? hit.text.slice(0, 28) : '·'}</td>;
                })}
                <td className="slot-sheets-why">{warn.map((w) => `${w.slot.cell}: ${w.ev.reasons[0] || ''}`).join(' · ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
