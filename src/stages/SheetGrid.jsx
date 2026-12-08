import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { zoneOfColumn, ZONES, zoneFields } from '../tracking.js';
import { usedExtent } from '../xlsx.js';
import ImageEditor from './ImageEditor.jsx';
import ResizeBar from '../ResizeBar.jsx';

/*
 * Spreadsheet view of the source workbook.
 *
 * The point is a shared frame of reference: the user has the file open in
 * Excel, so Ti-MAT behaves like the same surface — sheet tabs along the bottom,
 * real column letters and row numbers, the file's own column widths and row
 * heights, draggable borders to change them, merged cells actually spanned,
 * pictures sitting in the cell they are anchored to, and cells you can correct
 * in place.
 *
 * Corrections are stored in the project, never written back into the uploaded
 * workbook: the source file stays exactly as it was handed over, and an edited
 * cell is marked so nobody mistakes a correction for original data.
 */

export function columnLetter(index) {
  let n = index;
  let out = '';
  while (n >= 0) {
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26) - 1;
  }
  return out;
}

/** Merge anchors get a span; the cells they swallow are skipped. */
function buildMergeLayout(merges) {
  const anchors = new Map();
  const covered = new Set();
  merges.forEach(({ startRow, endRow, startCol, endCol }) => {
    anchors.set(`${startRow}:${startCol}`, {
      colSpan: endCol - startCol + 1,
      rowSpan: endRow - startRow + 1,
    });
    for (let r = startRow; r <= endRow; r += 1) {
      for (let c = startCol; c <= endCol; c += 1) {
        if (r !== startRow || c !== startCol) covered.add(`${r}:${c}`);
      }
    }
  });
  return { anchors, covered };
}

/** Which field, if any, a column feeds — shown under the column letter. */
function fieldLabelFor(columnIndex, mapping) {
  for (const zone of ZONES) {
    const zoneMap = mapping?.[zone.key] || {};
    const hit = Object.entries(zoneMap).find(([, index]) => index === columnIndex);
    if (hit) {
      const field = zoneFields[zone.key].find((item) => item.key === hit[0]);
      return field?.label || hit[0];
    }
  }
  return '';
}

/*
 * Excel lets text spill into the empty cells beside it. Ti-MAT does the same
 * only where it cannot mislead: the title block above the header, and caption
 * rows that carry a single value (section headings like "GL — GLASS / MIRROR").
 * Rows with several values keep hard cell boundaries so it stays obvious which
 * column actually holds what.
 */
function spillLayout(cells, columnCount) {
  const spans = new Map();
  const covered = new Set();
  for (let index = 0; index < columnCount; index += 1) {
    if (covered.has(index)) continue;
    const value = (cells[index] || '').trim();
    if (!value) continue;
    let reach = index + 1;
    while (reach < columnCount && !(cells[reach] || '').trim()) reach += 1;
    const span = reach - index;
    if (span > 1) {
      spans.set(index, span);
      for (let c = index + 1; c < reach; c += 1) covered.add(c);
    }
  }
  return { spans, covered };
}

const MIN_COL_PX = 44;
const MIN_ROW_PX = 22;
const MAX_ROWS = 300;
/* Mảng rỗng dùng chung: `|| []` tạo mảng mới mỗi lần render, và kéo cả `displayRows` đổi theo. */
const KHONG_CO_DONG = [];

function zoneGroups(columns, zones) {
  const out = [];
  columns.forEach((column) => {
    const zone = zoneOfColumn(column.index, zones);
    const last = out[out.length - 1];
    if (last?.zone === zone) {
      last.columns.push(column);
    } else {
      out.push({
        zone,
        label: ZONES.find((item) => item.key === zone)?.label || zone,
        columns: [column],
      });
    }
  });
  return out;
}

/*
 * Một dòng của lưới — tách ra để React **bỏ qua** được.
 *
 * Đo 30/10 trên Tracking 462 dòng, 6.069 ô, 332 ảnh: mỗi lần bấm một ô mất
 * 113–343 ms, vì vùng chọn, dòng chọn và ô đang gõ đều là state của lưới nên cả
 * 6.069 `<td>` chạy lại — kéo chọn vùng hay giữ phím mũi tên là giật liên tục.
 *
 * Nên mọi thứ làm một dòng đổi đều đi qua **prop của riêng dòng ấy**: dòng ngoài
 * vùng chọn nhận `rangeLeft = null` trước và sau cú bấm, nên `memo` thấy không
 * đổi. Thứ đổi cả lưới cùng lúc (cột, vùng, ô đã sửa…) gom trong `view`, và hàm
 * xử lý đi qua `api` — một ref giữ bản mới nhất, để hàm tạo lại mỗi lần render
 * không làm hỏng phép so.
 */
const GridRow = memo(function GridRow({
  line, displayIndex, view, api, material, selected, picked, height,
  rangeLeft, rangeRight, anchorCol, editingCol, draft,
}) {
  const {
    columns, zones, closedZones, covered, anchors, edits, editMeta, syncCells,
    imageMap, imageColumns, hasClosedZones, headerRow, bannerRow, originalRows,
  } = view;
  const real = line.kind === 'sheet';
  const rowIndex = real ? line.row : -1;
  const cells = line.cells;
  const filledCount = cells.filter((cell) => cell && cell.trim()).length;
  const canSpill = real && (rowIndex < headerRow || filledCount === 1);
  const spill = canSpill && !hasClosedZones ? spillLayout(cells, columns.length) : null;
  const imageRow = real ? imageMap.get(rowIndex) : null;
  const isHeader = real && rowIndex === headerRow;
  const isBanner = real && rowIndex === bannerRow;

  const classes = [
    isHeader && 'is-header',
    isBanner && 'is-banner',
    material && 'is-material',
    selected && 'is-selected',
    line.kind === 'variant' && 'is-variant-row',
    line.kind === 'inserted' && 'is-inserted-row',
    picked && 'is-row-picked',
  ].filter(Boolean).join(' ');

  return (
    <tr
      className={classes}
      style={{ height }}
      data-sheet-row={real ? rowIndex : undefined}
    >
      <th
        className="row-head"
        title={line.title || (line.kind === 'variant' ? 'Dòng phương án — file gốc không có dòng này' : '')}
        onClick={(event) => {
          /*
           * Shift+bấm ở đầu dòng chọn cả một dải dòng, đúng thói
           * quen Excel. Bấm thường vẫn giữ hành vi cũ là chọn vật
           * liệu, vì đó là cách người dùng đang dùng để xem chi tiết.
           */
          api.current.pickRow(event, displayIndex, material ? rowIndex : null, selected);
        }}
      >
        {line.label}
        {real && (
          <span
            className="row-resize"
            title="Kéo để đổi cao dòng"
            onPointerDown={(event) => api.current.startResize(event, 'row', rowIndex)}
          />
        )}
      </th>
      {columns.map((column) => {
        const key = `${rowIndex}:${column.index}`;
        const zone = zoneOfColumn(column.index, zones);
        const zoneClosed = closedZones.has(zone);
        if (real && covered.has(key)) return null;
        if (spill?.covered.has(column.index)) return null;
        const span = (real ? anchors.get(key) : null)
          || (spill?.spans.has(column.index) ? { colSpan: spill.spans.get(column.index) } : null);
        const images = imageRow?.get(column.index) || [];
        const value = cells[column.index] || '';
        const isEdited = real && edits?.[key] !== undefined;
        const meta = editMeta?.[key];
        const fromSpec = meta?.source === 'spec-confirmed';
        const isEditing = editingCol === column.index;
        /*
         * Giá trị đã đồng bộ hiện **đè lên** ô gốc, kèm màu xanh dương.
         *
         * Không ghi vào file và cũng không ghi vào bản sửa của dự án:
         * đây là một lớp phủ để nhìn. Ô gốc vẫn nằm nguyên bên dưới và
         * lấy lại được bằng cách chuyển về trạng thái "Đệ trình gốc".
         */
        const synced = real ? syncCells?.get(`${rowIndex}:${column.index}`) : undefined;
        /*
         * `null` nghĩa là "ô này đã đồng bộ nhưng giữ nguyên nội
         * dung hiển thị" — dùng cho ô ảnh, nơi giá trị là tấm ảnh
         * chứ không phải chữ. Tô màu nhưng không đè mất ảnh.
         */
        const displayValue = (synced === undefined || synced === null) ? value : synced;
        const longText = String(displayValue || '').length > 90 || String(displayValue || '').includes('\n');
        const specPreview = fromSpec ? value : '';

        return (
          <td
            key={column.index}
            className={[
              'cell',
              isEditing ? 'is-editing' : '',
              zone,
              zoneClosed ? 'is-zone-collapsed' : '',
              isEdited ? 'edited' : '',
              fromSpec ? 'spec-sync' : '',
              synced !== undefined ? 'is-synced-cell' : '',
              longText ? 'has-long-text' : '',
              rangeLeft !== null && column.index >= rangeLeft && column.index <= rangeRight ? 'in-range' : '',
              anchorCol === column.index ? 'range-anchor' : '',
            ].filter(Boolean).join(' ')}
            data-col={column.index}
            colSpan={span?.colSpan}
            rowSpan={span?.rowSpan}
            title={synced !== undefined
              ? `Đã đồng bộ từ Tracking PMTK · giá trị trước: ${value || '(trống)'}`
              : (isEdited ? `${fromSpec ? `Đồng bộ từ spec đã xác nhận: ${meta?.file || ''}` : 'Đã sửa'} · gốc: ${originalRows?.[rowIndex]?.[column.index] || '(trống)'}` : value)}
            onDoubleClick={() => {
              if (line.kind === 'variant') return;   // giá trị đến từ đồng bộ, sửa ở preview
              api.current.beginEdit(real ? rowIndex : line.id, column.index, typeof synced === 'string' ? synced : value, line, typeof synced === 'string' ? synced : undefined);
            }}
            onPointerDown={(event) => {
              if (isEditing || event.button !== 0) return;
              /*
               * Shift+bấm nới vùng đang chọn thay vì bắt đầu vùng
               * mới — đúng thói quen Excel, và là cách duy nhất
               * chọn được vùng lớn hơn màn hình mà không kéo rê.
               */
              api.current.startRange(event.shiftKey, rowIndex, column.index);
            }}
            onPointerEnter={() => api.current.extendRange(rowIndex, column.index)}
            onClick={() => material && !isEditing && api.current.onSelectRow(selected ? null : rowIndex)}
          >
            {isEditing ? (
              <textarea
                ref={api.current.inputRef}
                className="cell-input no-fix"
                /* Phủ kín đúng khung ô đang sửa, theo cả rộng lẫn cao (1.2.7). */
                value={draft}
                onChange={(event) => api.current.setDraft(event.target.value)}
                onBlur={(event) => api.current.commitEdit(event)}
                onKeyDown={(event) => api.current.onEditKey(event)}
                onClick={(event) => event.stopPropagation()}
              />
            ) : (
              <>
                {/*
                  * Ô ảnh của một dòng vật liệu thì sửa được ngay tại chỗ.
                  *
                  * Đây là nơi người duyệt đang nhìn khi phát hiện thiếu ảnh
                  * hoặc sai ảnh; bắt họ đi sang màn hình khác để sửa rồi quay
                  * lại là thêm hai bước cho một việc một bước.
                  */}
                {(() => {
                  const side = imageColumns[column.index];
                  /*
                   * Dòng phương án phải trả về bản ghi của **chính nó**.
                   *
                   * Nó dùng lại số dòng của mã gốc để nằm đúng chỗ trên
                   * lưới; tra theo số dòng thôi thì `SA-LM01a` hiện ảnh
                   * của `SA-LM01`, và sửa ảnh ở đó là sửa nhầm vật liệu.
                   */
                  const owner = side ? api.current.recordAtRow?.(rowIndex, line) : null;
                  if (owner && api.current.onSetImages) {
                    return (
                      <ImageEditor
                        compact
                        label="ảnh"
                        images={owner[side]?.images || []}
                        onUpload={api.current.onUploadImage}
                        onChange={(list) => api.current.onSetImages(owner.key, side, list)}
                      />
                    );
                  }
                  return images.length > 0 ? (
                    <span className="cell-images">
                      {images.map((image, index) => (
                        <img key={`${image.name}-${index}`} src={image.url} alt={image.name} loading="lazy" />
                      ))}
                    </span>
                  ) : null;
                })()}
                {fromSpec && (
                  <span className="spec-sync-banner">
                    <strong>Spec đã xác nhận</strong>
                    {specPreview && <em>{specPreview.split('\n').find((line) => line.trim()) || specPreview}</em>}
                  </span>
                )}
                {displayValue && <span className="cell-text">{displayValue}</span>}
                {isEdited && (
                  <button
                    className="cell-reset no-fix"
                    type="button"
                    title="Trả về giá trị gốc trong file"
                    onClick={(event) => { event.stopPropagation(); api.current.onResetCell(rowIndex, column.index); }}
                  >
                    <RotateCcw size={10} />
                  </button>
                )}
              </>
            )}
          </td>
        );
      })}
    </tr>
  );
});

export default function SheetGrid({
  sheet, sheets, skippedSheets = [], columns, zones, mapping, headerRow, bannerRow, imageMap,
  selectedRow, onSelectRow, isMaterialRow, onSelectSheet,
  layout, onLayoutChange, edits, editMeta = {}, onEditCell, onResetCell,
  sheetView = {}, onSheetView, syncCells = null, onDropSync = null,
  imageColumns = {}, recordAtRow = null, onUploadImage, onSetImages,
  extraRows = null, rowOps = null, onRowOps, mergeOps = null, onMergeOps, recordsStamp = null,
}) {
  /*
   * Ô gộp = ô gộp của file **cộng** thao tác của dự án.
   *
   * File nguồn không bị ghi đè, nên gộp hay bỏ gộp chỉ sống trong dự án. Bỏ gộp
   * một ô vốn gộp sẵn trong file là *ẩn* nó khỏi danh sách, không phải sửa file.
   */
  const effectiveMerges = useMemo(() => {
    /*
     * Chỉ những ô gộp **có thật trong file** mới bỏ được.
     *
     * Một mục "đã bỏ" không trỏ vào ô gộp nào của file là mục thừa — nó không
     * làm gì cả, nhưng nếu sau này file có ô gộp đúng chỗ ấy thì nó sẽ âm thầm
     * ẩn mất. Nên bỏ qua ngay từ đầu.
     */
    const fromFile = new Set((sheet.merges || []).map((m) => `${m.startRow}:${m.startCol}`));
    const removed = new Set((mergeOps?.removed || [])
      .map((m) => `${m.startRow}:${m.startCol}`)
      .filter((key) => fromFile.has(key)));
    const base = (sheet.merges || []).filter((m) => !removed.has(`${m.startRow}:${m.startCol}`));
    return [...base, ...(mergeOps?.added || [])];
  }, [sheet.merges, mergeOps]);

  const { anchors, covered } = useMemo(() => buildMergeLayout(effectiveMerges), [effectiveMerges]);
  /* Dòng cuối có chữ hoặc ảnh — dòng chỉ có viền / màu bên dưới không vẽ (xem `usedExtent`). */
  const extent = useMemo(() => usedExtent(sheet.rows, sheet.images || []), [sheet.rows, sheet.images]);
  const rowCount = Math.min(extent.rows, MAX_ROWS);

  const [editing, setEditing] = useState(null);
  const [draft, setDraft] = useState('');
  const dragRef = useRef(null);
  const inputRef = useRef(null);

  /*
   * Vùng đang chọn, để chép và dán như trong Excel.
   *
   * `anchor` là ô bấm xuống đầu tiên, `head` là ô con trỏ đang ở. Giữ cả hai
   * chứ không giữ một hình chữ nhật đã chuẩn hoá, vì kéo ngược lên hay sang
   * trái vẫn phải ra đúng vùng ấy.
   */
  const [range, setRange] = useState(null);   // { anchor: {r,c}, head: {r,c} }
  const [rowPick, setRowPick] = useState(null);   // { a, b } theo chỉ số dòng hiển thị
  const [closedZones, setClosedZones] = useState(() => new Set());
  const rangeDrag = useRef(false);
  const gridRef = useRef(null);

  /*
   * Đi bằng phím mũi tên thì lưới cuộn theo ô đang chọn (1.3.2, user 20/09):
   * trước đây vùng chọn chạy ra ngoài khung nhìn và phải kéo thanh trượt tay.
   * Chừa phần tiêu đề cột và cột số dòng đang dính trên/trái.
   */
  const keyNav = useRef(false);
  useEffect(() => {
    if (!keyNav.current || !range) return;
    keyNav.current = false;
    const grid = gridRef.current;
    const cell = grid?.querySelector(`tr[data-sheet-row="${range.head.r}"] td[data-col="${range.head.c}"]`);
    if (!grid || !cell) return;
    const g = grid.getBoundingClientRect();
    const b = cell.getBoundingClientRect();
    const top = g.top + (grid.querySelector('thead')?.getBoundingClientRect().height || 0);
    const left = g.left + (grid.querySelector('tbody tr > :first-child')?.getBoundingClientRect().width || 0);
    const bottom = g.top + grid.clientHeight;
    const right = g.left + grid.clientWidth;
    if (b.top < top) grid.scrollTop -= top - b.top + 4;
    else if (b.bottom > bottom) grid.scrollTop += Math.min(b.bottom - bottom + 4, b.top - top);
    if (b.left < left) grid.scrollLeft -= left - b.left + 4;
    else if (b.right > right) grid.scrollLeft += Math.min(b.right - right + 4, b.left - left);
  }, [range]);

  /*
   * Phóng to / thu nhỏ vùng lưới (1.3.2, user 20/09): nút −/+ hoặc Ctrl+lăn
   * chuột trên lưới, 50%–200%. Chỉ đổi cách nhìn, nhớ theo máy.
   */
  const [zoom, setZoomState] = useState(() => {
    try { return Math.min(2, Math.max(0.5, Number(localStorage.getItem('timat-grid-zoom')) || 1)); } catch { return 1; }
  });
  const zoomRef = useRef(zoom);
  const setZoom = (next) => {
    const z = Math.round(Math.min(2, Math.max(0.5, next)) * 10) / 10;
    zoomRef.current = z;   // bấm liên tiếp trước khi vẽ lại vẫn cộng dồn
    setZoomState(z);
    try { localStorage.setItem('timat-grid-zoom', String(z)); } catch { /* bộ nhớ bị chặn: vẫn zoom được */ }
  };
  useEffect(() => {
    const grid = gridRef.current;
    if (!grid) return undefined;
    const onWheel = (event) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      setZoom(zoomRef.current + (event.deltaY < 0 ? 0.1 : -0.1));
    };
    grid.addEventListener('wheel', onWheel, { passive: false });
    return () => grid.removeEventListener('wheel', onWheel);
  }, []);

  /* Tự lưu ô đang gõ khi ngừng gõ 0,6 giây (1.3.1) — không phải Enter hay bấm ra ngoài mới lưu. */
  const savedDraft = useRef(null);
  useEffect(() => {
    if (!editing || draft === savedDraft.current) return undefined;
    const timer = setTimeout(() => persistDraft(draft), 600);
    return () => clearTimeout(timer);
  }, [draft, editing]);

  /*
   * Tự cuộn khi kéo chọn vùng tới mép lưới (1.3.0, user 19/09): con trỏ càng
   * sát mép thì cuộn càng nhanh, và ô dưới con trỏ tiếp tục nới vùng chọn —
   * không phải thả chuột, cuộn tay, rồi Shift+bấm từng đợt.
   */
  useEffect(() => {
    const EDGE = 48;
    const MAX = 28;
    let frame = 0;
    let point = null;
    const speed = (d) => (d < EDGE ? Math.ceil(((EDGE - d) / EDGE) * MAX) : 0);
    const tick = () => {
      frame = 0;
      const box = gridRef.current;
      if (!rangeDrag.current || !box || !point) return;
      const r = box.getBoundingClientRect();
      const dx = point.x > r.right - EDGE ? speed(r.right - point.x) : point.x < r.left + EDGE ? -speed(point.x - r.left) : 0;
      const dy = point.y > r.bottom - EDGE ? speed(r.bottom - point.y) : point.y < r.top + EDGE ? -speed(point.y - r.top) : 0;
      if (!dx && !dy) return;
      box.scrollLeft += dx;
      box.scrollTop += dy;
      const x = Math.min(Math.max(point.x, r.left + 2), r.right - 2);
      const y = Math.min(Math.max(point.y, r.top + 2), r.bottom - 2);
      const cell = document.elementFromPoint(x, y)?.closest?.('td[data-col]');
      const row = cell?.closest('tr[data-sheet-row]');
      if (cell && row) {
        const head = { r: Number(row.dataset.sheetRow), c: Number(cell.dataset.col) };
        setRange((prev) => (prev && (prev.head.r !== head.r || prev.head.c !== head.c) ? { ...prev, head } : prev));
      }
      frame = requestAnimationFrame(tick);
    };
    const move = (event) => {
      if (!rangeDrag.current) return;
      point = { x: event.clientX, y: event.clientY };
      if (!frame) frame = requestAnimationFrame(tick);
    };
    const stop = () => { rangeDrag.current = false; point = null; };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', stop);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  const box = range && {
    top: Math.min(range.anchor.r, range.head.r),
    bottom: Math.max(range.anchor.r, range.head.r),
    left: Math.min(range.anchor.c, range.head.c),
    right: Math.max(range.anchor.c, range.head.c),
  };

  useEffect(() => { setEditing(null); }, [sheet.name]);
  useEffect(() => { if (editing) inputRef.current?.focus(); }, [editing]);

  /*
   * Sắp xếp, đổi tên và ẩn sheet — **chỉ trong dự án**, không đụng vào file.
   *
   * File nguồn phải y nguyên như lúc bàn giao, nên "xoá sheet thừa" ở đây nghĩa
   * là đưa nó ra khỏi tầm mắt chứ không phải xoá khỏi workbook. Nói rõ như vậy
   * còn hơn để người dùng tưởng đã xoá rồi mở file gốc lên thấy vẫn còn.
   */
  const alias = sheetView.alias || {};
  const hidden = new Set(sheetView.hidden || []);
  /*
   * Sheet Excel tự đặt ẩn không được đọc (`trackingSheetFilter`), nên "hiện lại"
   * cũng không đưa chúng về. Đếm riêng, để nút hiện lại chỉ hứa điều làm được.
   */
  const hiddenInFile = skippedSheets.filter((item) => item.state !== 'visible');
  const hiddenInFileNames = new Set(hiddenInFile.map((item) => item.name));
  const userHiddenShown = [...hidden].filter((name) => name !== sheet.name && !hiddenInFileNames.has(name));
  const [dragging, setDragging] = useState(null);
  const [renaming, setRenaming] = useState(null);
  const [renameDraft, setRenameDraft] = useState('');

  const orderedSheets = useMemo(() => {
    const order = sheetView.order || [];
    const rank = new Map(order.map((name, at) => [name, at]));
    return [...sheets].sort((a, b) => (rank.get(a.name) ?? 1e6) - (rank.get(b.name) ?? 1e6));
  }, [sheets, sheetView.order]);

  const visibleSheets = orderedSheets.filter((item) => !hidden.has(item.name) || item.name === sheet.name);
  const groups = useMemo(() => zoneGroups(columns, zones), [columns, zones]);
  const hasClosedZones = closedZones.size > 0;
  const toggleZone = (zone) => {
    setClosedZones((prev) => {
      const next = new Set(prev);
      if (next.has(zone)) next.delete(zone);
      else next.add(zone);
      return next;
    });
  };

  function moveSheet(from, to) {
    if (!onSheetView || from === to) return;
    const names = orderedSheets.map((item) => item.name);
    const at = names.indexOf(from);
    const target = names.indexOf(to);
    if (at < 0 || target < 0) return;
    names.splice(target, 0, names.splice(at, 1)[0]);
    onSheetView({ order: names });
  }

  function commitRename(name) {
    if (!onSheetView) { setRenaming(null); return; }
    const label = renameDraft.trim();
    const next = { ...alias };
    if (!label || label === name) delete next[name];
    else next[name] = label;
    onSheetView({ alias: next });
    setRenaming(null);
  }

  function toggleHidden(name) {
    if (!onSheetView) return;
    const next = new Set(hidden);
    if (next.has(name)) next.delete(name); else next.add(name);
    onSheetView({ hidden: [...next] });
  }

  /*
   * Danh sách dòng **để hiển thị**, không phải dòng của file.
   *
   * Ba loại cùng nằm trong một danh sách:
   *   - `sheet`    : dòng thật của file, mang chỉ số gốc để mọi thứ khác
   *                  (bản ghi, ô đã sửa, ô đã đồng bộ) vẫn tra đúng;
   *   - `variant`  : dòng phương án sinh ra từ đồng bộ PMTK, chèn ngay dưới mã
   *                  gốc — file không hề có dòng này nên nó mang nhãn `13a`
   *                  chứ không chiếm một số dòng thật;
   *   - `inserted` : dòng người dùng tự thêm.
   *
   * Chèn thẳng vào `sheet.rows` sẽ dịch toàn bộ chỉ số phía dưới, và mọi thứ
   * đang tham chiếu theo số dòng — ảnh, ô đã sửa, mapping vùng — lệch theo mà
   * không có gì báo. Nên file giữ nguyên, chỉ danh sách hiển thị là dài ra.
   */
  const removedRows = useMemo(() => new Set(rowOps?.removed || []), [rowOps]);
  const insertedRows = rowOps?.inserted || KHONG_CO_DONG;
  const insertedByRow = useMemo(() => {
    const map = new Map();
    insertedRows.forEach((row) => {
      if (!map.has(row.after)) map.set(row.after, []);
      map.get(row.after).push(row);
    });
    return map;
  }, [insertedRows]);

  const displayRows = useMemo(() => {
    const out = [];
    for (let r = 0; r < rowCount; r += 1) {
      if (removedRows.has(r)) continue;
      out.push({ key: `r${r}`, kind: 'sheet', row: r, cells: sheet.rows[r] || [], label: String(r + 1) });

      (extraRows?.get(r) || []).forEach((extra, i) => out.push({
        key: `v${r}-${i}`,
        kind: 'variant',
        row: r,
        cells: extra.cells,
        code: extra.code,
        label: `${r + 1}${String.fromCharCode(97 + i)}`,
        title: extra.code,
      }));

      (insertedByRow.get(r) || []).forEach((ins) => out.push({
        key: `i${ins.id}`,
        kind: 'inserted',
        id: ins.id,
        cells: ins.cells || [],
        label: '+',
      }));
    }
    return out;
  }, [sheet.rows, rowCount, removedRows, insertedByRow, extraRows]);

  /*
   * Thao tác dòng và ô gộp — tất cả **chỉ trong dự án**.
   *
   * "Thêm dòng" không viết gì vào file Excel; nó thêm một dòng vào bản dựng của
   * dự án, nhãn `+` để không ai nhầm với số dòng thật. "Xoá dòng" cũng vậy: nó
   * ẩn dòng khỏi bản dựng, và lấy lại được. Nói rõ như thế còn hơn để người
   * dùng tưởng đã xoá rồi mở file gốc lên thấy vẫn còn.
   */
  const pickRange = rowPick && {
    from: Math.min(rowPick.a, rowPick.b),
    to: Math.max(rowPick.a, rowPick.b),
  };
  const pickedLines = pickRange ? displayRows.slice(pickRange.from, pickRange.to + 1) : [];

  function addRow() {
    if (!onRowOps) return;
    const last = pickedLines[pickedLines.length - 1] || displayRows[displayRows.length - 1];
    const after = last?.kind === 'sheet' ? last.row : (last?.row ?? rowCount - 1);
    const id = `ins-${Date.now().toString(36)}-${insertedRows.length}`;
    onRowOps({ inserted: [...insertedRows, { id, after, cells: [] }] });
    setRowPick(null);
  }

  /*
   * Dòng phương án không xoá được ở đây.
   *
   * Nó không thuộc file mà sinh ra từ lần đồng bộ PMTK, nên xoá đúng chỗ là bỏ
   * đồng bộ hoặc sửa file PMTK. Trước đó nút vẫn đếm nó vào rồi xoá được ít hơn
   * số đã hứa — một con số nói sai còn tệ hơn một nút bị khoá.
   */
  const deletable = pickedLines.filter((line) => line.kind !== 'variant');
  const pickedVariants = pickedLines.length - deletable.length;

  function removeRows() {
    if (!onRowOps || !deletable.length) return;
    const removed = new Set(rowOps?.removed || []);
    let inserted = insertedRows;
    deletable.forEach((line) => {
      if (line.kind === 'sheet') removed.add(line.row);
      if (line.kind === 'inserted') inserted = inserted.filter((x) => x.id !== line.id);
    });
    onRowOps({ removed: [...removed], inserted });
    setRowPick(null);
  }

  function restoreRows() {
    if (!onRowOps) return;
    onRowOps({ removed: [] });
  }

  function mergeSelection() {
    if (!onMergeOps || !box) return;
    const top = sheetRowAt(box.top);
    const bottom = sheetRowAt(box.bottom);
    if (top < 0 || bottom < 0) return;   // dòng phương án và dòng tự thêm không gộp
    onMergeOps({
      added: [...(mergeOps?.added || []), {
        startRow: top, endRow: bottom, startCol: box.left, endCol: box.right,
      }],
    });
  }

  function unmergeSelection() {
    if (!onMergeOps || !box) return;
    const top = sheetRowAt(box.top);
    if (top < 0) return;
    const hit = effectiveMerges.find((m) => m.startRow === top && m.startCol === box.left);
    if (!hit) return;

    /*
     * Ô gộp do mình vừa tạo thì chỉ cần bỏ khỏi danh sách đã thêm.
     *
     * Ghi thêm nó vào danh sách "đã bỏ" là ghi một mục nói dối: nó tuyên bố
     * file có ô gộp ở đó và ta không muốn nó — trong khi file không có gì cả.
     */
    const own = (mergeOps?.added || []).some((m) => m.startRow === hit.startRow && m.startCol === hit.startCol);
    onMergeOps({
      added: (mergeOps?.added || []).filter((m) => !(m.startRow === hit.startRow && m.startCol === hit.startCol)),
      removed: own
        ? (mergeOps?.removed || [])
        : [...(mergeOps?.removed || []), { startRow: hit.startRow, startCol: hit.startCol }],
    });
  }

  const sheetRowAt = (at) => (displayRows[at]?.kind === 'sheet' ? displayRows[at].row : -1);

  const colWidth = (index) => layout.colWidths?.[index] ?? sheet.widths?.get(index) ?? sheet.defaultWidth ?? 120;
  const rowHeight = (index) => layout.rowHeights?.[index] ?? sheet.rowHeights?.get(index) ?? sheet.defaultHeight ?? 22;

  /* Dragging a header border resizes, exactly like Excel. */
  function startResize(event, kind, index) {
    event.preventDefault();
    event.stopPropagation();
    dragRef.current = {
      kind,
      index,
      start: kind === 'col' ? event.clientX : event.clientY,
      from: kind === 'col' ? colWidth(index) : rowHeight(index),
    };
    window.addEventListener('pointermove', onResizeMove);
    window.addEventListener('pointerup', endResize, { once: true });
  }

  function onResizeMove(event) {
    const drag = dragRef.current;
    if (!drag) return;
    /* Đang phóng to/thu nhỏ: 1px trên màn hình = 1/zoom px của lưới. */
    const delta = ((drag.kind === 'col' ? event.clientX : event.clientY) - drag.start) / zoom;
    const min = drag.kind === 'col' ? MIN_COL_PX : MIN_ROW_PX;
    const next = Math.max(min, drag.from + delta);
    onLayoutChange(drag.kind === 'col'
      ? { colWidths: { ...layout.colWidths, [drag.index]: next } }
      : { rowHeights: { ...layout.rowHeights, [drag.index]: next } });
  }

  function endResize() {
    dragRef.current = null;
    window.removeEventListener('pointermove', onResizeMove);
  }

  /*
   * Excel trao đổi vùng ô qua clipboard dưới dạng TSV: tab ngăn cột, xuống dòng
   * ngăn hàng, và một ô có xuống dòng bên trong thì được bọc trong ngoặc kép.
   * Theo đúng quy ước ấy thì chép từ Ti-MAT dán thẳng sang Excel được, và ngược
   * lại — đó mới là điều người dùng thật sự cần, chứ không phải một định dạng
   * riêng chỉ Ti-MAT hiểu.
   */
  function toTsv(area) {
    const lines = [];
    for (let r = area.top; r <= area.bottom; r += 1) {
      const cols = [];
      for (let c = area.left; c <= area.right; c += 1) {
        const raw = String((sheet.rows[r] || [])[c] ?? '');
        cols.push(/["\t\n\r]/.test(raw) ? `"${raw.replace(/"/g, '""')}"` : raw);
      }
      lines.push(cols.join('\t'));
    }
    return lines.join('\r\n');
  }

  function fromTsv(text) {
    const rows = [];
    let row = [];
    let cell = '';
    let quoted = false;
    for (let i = 0; i < text.length; i += 1) {
      const ch = text[i];
      if (quoted) {
        if (ch === '"' && text[i + 1] === '"') { cell += '"'; i += 1; }
        else if (ch === '"') quoted = false;
        else cell += ch;
        continue;
      }
      if (ch === '"' && !cell) { quoted = true; continue; }
      if (ch === '\t') { row.push(cell); cell = ''; continue; }
      if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i += 1;
        row.push(cell); rows.push(row); row = []; cell = '';
        continue;
      }
      cell += ch;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }

  async function copyRange(cut = false) {
    if (!box) return;
    const text = toTsv(box);
    try { await navigator.clipboard.writeText(text); } catch { /* trình duyệt chặn thì bỏ qua */ }
    if (cut) {
      for (let r = box.top; r <= box.bottom; r += 1) {
        for (let c = box.left; c <= box.right; c += 1) onEditCell(r, c, '');
      }
    }
  }

  function pasteAt(text) {
    if (!box || !text) return;
    const grid = fromTsv(text);
    if (!grid.length) return;
    /*
     * Dán một ô vào một vùng thì Excel rải ô ấy ra khắp vùng. Dán một khối thì
     * khối đó đặt từ góc trên trái, không bị vùng chọn cắt bớt.
     */
    const single = grid.length === 1 && grid[0].length === 1;
    const height = single ? box.bottom - box.top + 1 : grid.length;
    const width = single ? box.right - box.left + 1 : Math.max(...grid.map((r) => r.length));
    for (let dr = 0; dr < height; dr += 1) {
      for (let dc = 0; dc < width; dc += 1) {
        const value = single ? grid[0][0] : (grid[dr]?.[dc] ?? '');
        const r = box.top + dr;
        const c = box.left + dc;
        if (r >= sheet.rows.length || c >= columns.length) continue;
        onEditCell(r, c, value);
      }
    }
  }

  /* Phím tắt của lưới. Chỉ nghe khi con trỏ đang ở trong lưới và không đang gõ vào ô. */
  function onGridKey(event) {
    if (editing) return;
    const meta = event.ctrlKey || event.metaKey;
    if (meta && event.key.toLowerCase() === 'c') { event.preventDefault(); copyRange(false); return; }
    if (meta && event.key.toLowerCase() === 'x') { event.preventDefault(); copyRange(true); return; }
    if (meta && event.key.toLowerCase() === 'a' && box) {
      event.preventDefault();
      setRange({ anchor: { r: 0, c: 0 }, head: { r: rowCount - 1, c: columns.length - 1 } });
      return;
    }
    if (!box) return;
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      for (let r = box.top; r <= box.bottom; r += 1) {
        for (let c = box.left; c <= box.right; c += 1) onEditCell(r, c, '');
      }
      return;
    }
    if (event.key === 'Enter' || event.key === 'F2') {
      event.preventDefault();
      const shown = syncCells?.get(`${box.top}:${box.left}`);
      beginEdit(box.top, box.left, typeof shown === 'string' ? shown : ((sheet.rows[box.top] || [])[box.left] || ''), null, typeof shown === 'string' ? shown : undefined);
      return;
    }
    const step = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[event.key];
    if (!step) return;
    event.preventDefault();
    const r = Math.min(Math.max(range.head.r + step[0], 0), rowCount - 1);
    const c = Math.min(Math.max(range.head.c + step[1], 0), columns.length - 1);
    keyNav.current = true;
    setRange(event.shiftKey ? { anchor: range.anchor, head: { r, c } } : { anchor: { r, c }, head: { r, c } });
  }

  function onGridPaste(event) {
    if (editing || !box) return;
    const text = event.clipboardData?.getData('text/plain');
    if (!text) return;
    event.preventDefault();
    pasteAt(text);
  }

  /*
   * Ô đã đồng bộ PMTK mở ra **đúng chữ đang thấy** (1.2.7) — trước đây mở ra
   * chữ Tracking nằm bên dưới lớp phủ, nên người dùng thấy một đằng sửa một nẻo.
   */
  function beginEdit(rowIndex, colIndex, value, line = null, synced = undefined) {
    setEditing({ row: rowIndex, col: colIndex, line, synced, start: value });
    setDraft(value);
    savedDraft.current = value;
  }

  /*
   * Ghi nội dung ô đang gõ vào dự án — dùng cho cả tự lưu khi ngừng gõ
   * (1.3.1) lẫn lúc đóng ô. Ghi lại cùng một giá trị là vô hại.
   */
  function persistDraft(value = draft) {
    if (!editing) return;
    /*
     * Dòng tự thêm không có chỗ trong file, nên nội dung của nó sống trong
     * `rowOps` của dự án chứ không đi qua đường sửa ô thông thường.
     */
    if (editing.line?.kind === 'inserted' && onRowOps) {
      onRowOps({
        inserted: insertedRows.map((row) => (row.id !== editing.line.id ? row : {
          ...row,
          cells: Object.assign([], row.cells || [], { [editing.col]: value }),
        })),
      });
    } else if (typeof editing.row === 'number' && editing.row >= 0) {
      if (editing.synced === undefined) onEditCell(editing.row, editing.col, value);
      else if (value !== editing.synced) {
        /* Sửa ô đã đồng bộ: bản sửa là quyết định cuối, bỏ giá trị PMTK của riêng ô ấy. */
        onEditCell(editing.row, editing.col, value);
        onDropSync?.(editing.row, editing.col);
        setEditing((current) => (current ? { ...current, synced: undefined } : current));
      }
    }
    savedDraft.current = value;
  }

  function commitEdit() {
    if (!editing) return;
    if (draft !== savedDraft.current) persistDraft();
    setEditing(null);
  }

  function onEditKey(event) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      commitEdit();
    }
    if (event.key === 'Escape') {
      /* Esc = bỏ phần vừa gõ: đã tự lưu thì trả ô về đúng giá trị lúc mở. */
      if (editing && savedDraft.current !== editing.start && editing.synced === undefined) persistDraft(editing.start);
      setEditing(null);
    }
  }

  /* Xem chú thích ở `GridRow`: thứ đổi cả lưới một lúc thì gom vào đây. */
  const view = useMemo(() => ({
    columns, zones, closedZones, covered, anchors, edits, editMeta, syncCells,
    imageMap, imageColumns, hasClosedZones, headerRow, bannerRow,
    originalRows: sheet.originalRows,
  }), [
    columns, zones, closedZones, covered, anchors, edits, editMeta, syncCells,
    imageMap, imageColumns, hasClosedZones, headerRow, bannerRow, sheet.originalRows, recordsStamp,
  ]);
  const api = useRef(null);
  api.current = {
    inputRef,
    setDraft,
    beginEdit,
    commitEdit,
    onEditKey,
    startResize,
    onSelectRow,
    recordAtRow,
    onSetImages,
    onUploadImage,
    onResetCell,
    pickRow(event, at, materialRow, selected) {
      /*
       * Shift+bấm ở đầu dòng chọn cả một dải dòng, đúng thói quen Excel. Bấm
       * thường vẫn giữ hành vi cũ là chọn vật liệu.
       */
      if (event.shiftKey && rowPick) { setRowPick({ ...rowPick, b: at }); return; }
      setRowPick({ a: at, b: at });
      if (materialRow !== null) onSelectRow(selected ? null : materialRow);
    },
    startRange(shift, r, c) {
      /*
       * Shift+bấm nới vùng đang chọn thay vì bắt đầu vùng mới — đúng thói quen
       * Excel, và là cách duy nhất chọn được vùng lớn hơn màn hình mà không kéo.
       */
      setRange((prev) => (shift && prev
        ? { anchor: prev.anchor, head: { r, c } }
        : { anchor: { r, c }, head: { r, c } }));
      rangeDrag.current = true;
      gridRef.current?.focus({ preventScroll: true });
    },
    extendRange(r, c) {
      if (!rangeDrag.current) return;
      setRange((prev) => (prev && (prev.head.r !== r || prev.head.c !== c) ? { ...prev, head: { r, c } } : prev));
    },
  };

  return (
    <>
      {/* Một hàng: việc dòng/ô bên trái, cỡ hiển thị bên phải. */}
      <div className="grid-bar no-fix">
      {onRowOps && (
        <div className="grid-tools">
          <button type="button" onClick={addRow}>+ Thêm dòng</button>
          <button type="button" onClick={removeRows} disabled={!deletable.length}>
            Xoá {deletable.length > 1 ? `${deletable.length} dòng` : 'dòng'}
          </button>
          {(rowOps?.removed || []).length > 0 && (
            <button type="button" onClick={restoreRows}>
              Hiện lại {(rowOps.removed || []).length} dòng đã xoá
            </button>
          )}
          <span className="grid-tools-sep" />
          <button type="button" onClick={mergeSelection} disabled={!box || (box.top === box.bottom && box.left === box.right)}>
            Gộp ô
          </button>
          <button type="button" onClick={unmergeSelection} disabled={!box}>Bỏ gộp</button>
          <span className="grid-tools-hint">
            {pickedLines.length
              ? `Đang chọn ${pickedLines.length} dòng${pickedVariants ? ` · ${pickedVariants} dòng phương án không xoá được ở đây, bỏ đồng bộ mới hết` : ''}`
              : 'Bấm số dòng để chọn · Shift+bấm để chọn dải · kéo trong bảng để chọn vùng ô'}
          </span>
        </div>
      )}

      <div className="grid-zoom" role="group" aria-label="Phóng to thu nhỏ lưới">
        <button type="button" onClick={() => setZoom(zoomRef.current - 0.1)} disabled={zoom <= 0.5} title="Thu nhỏ (Ctrl + lăn chuột xuống)">−</button>
        <button type="button" className="grid-zoom-value" onClick={() => setZoom(1)} title="Về 100%">{Math.round(zoom * 100)}%</button>
        <button type="button" onClick={() => setZoom(zoomRef.current + 0.1)} disabled={zoom >= 2} title="Phóng to (Ctrl + lăn chuột lên)">+</button>
      </div>
      </div>

      <div
        className="grid-wrap"
        data-fix-context="Tracking - luoi excel"
        data-fix-kind="grid"
        ref={gridRef}
        tabIndex={0}
        onKeyDown={onGridKey}
        onPaste={onGridPaste}
        onPointerUp={() => { rangeDrag.current = false; }}
      >
        <table className="sheet-grid" style={{ zoom }}>
          <colgroup>
            <col style={{ width: 46 }} />
            {columns.map((column) => {
              const closed = closedZones.has(zoneOfColumn(column.index, zones));
              return <col key={column.index} style={{ width: closed ? 20 : colWidth(column.index) }} />;
            })}
          </colgroup>
          <thead>
            <tr className="zone-group-row">
              <th className="corner zone-corner" />
              {groups.map((group) => {
                const closed = closedZones.has(group.zone);
                const first = group.columns[0];
                const last = group.columns[group.columns.length - 1];
                return (
                  <th
                    key={`${group.zone}-${first.index}`}
                    className={`zone-group-head ${group.zone}${closed ? ' is-closed' : ''}`}
                    colSpan={group.columns.length}
                    title={`${group.label}: ${columnLetter(first.index)}:${columnLetter(last.index)}`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleZone(group.zone)}
                      aria-pressed={!closed}
                      title={closed ? `Mở nhóm ${group.label}` : `Đóng nhóm ${group.label}`}
                    >
                      <span>{closed ? '▸' : '▾'}</span>
                      <strong>{group.label}</strong>
                      <em>{columnLetter(first.index)}:{columnLetter(last.index)}</em>
                    </button>
                  </th>
                );
              })}
            </tr>
            <tr>
              <th className="corner" />
              {columns.map((column) => {
                const zone = zoneOfColumn(column.index, zones);
                const field = fieldLabelFor(column.index, mapping);
                const closed = closedZones.has(zone);
                return (
                  <th key={column.index} className={`col-head ${zone}${closed ? ' is-zone-collapsed' : ''}`} title={column.label}>
                    <span className="letter">{columnLetter(column.index)}</span>
                    {field && <span className="field-tag">{field}</span>}
                    <span
                      className="col-resize"
                      title="Kéo để đổi rộng cột"
                      onPointerDown={(event) => startResize(event, 'col', column.index)}
                    />
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {displayRows.map((line, displayIndex) => {
              const real = line.kind === 'sheet';
              const rowIndex = real ? line.row : -1;
              const trongVung = box && rowIndex >= box.top && rowIndex <= box.bottom;
              const dangSua = editing && editing.row === rowIndex;
              return (
                <GridRow
                  key={line.key}
                  line={line}
                  displayIndex={displayIndex}
                  view={view}
                  api={api}
                  material={real && isMaterialRow(rowIndex)}
                  selected={real && selectedRow === rowIndex}
                  picked={!!pickRange && displayIndex >= pickRange.from && displayIndex <= pickRange.to}
                  height={real ? rowHeight(rowIndex) : undefined}
                  rangeLeft={trongVung ? box.left : null}
                  rangeRight={trongVung ? box.right : null}
                  anchorCol={box && box.top === rowIndex ? box.left : null}
                  editingCol={dangSua ? editing.col : null}
                  draft={dangSua ? draft : ''}
                />
              );
            })}
          </tbody>
        </table>
      </div>
      <ResizeBar targetRef={gridRef} storageKey="timat-h-tracking-grid" min={240} label="Kéo để đổi chiều cao lưới Tracking" />

      <div className="sheet-tabs no-fix" data-fix-context="Tracking - tab sheet" data-fix-kind="tabs">
        {visibleSheets.map((item) => {
          const isHidden = hidden.has(item.name);
          return renaming === item.name ? (
            <input
              key={item.name}
              className="sheet-tab-rename"
              autoFocus
              value={renameDraft}
              placeholder={item.name}
              onChange={(event) => setRenameDraft(event.target.value)}
              onBlur={() => commitRename(item.name)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') commitRename(item.name);
                if (event.key === 'Escape') setRenaming(null);
              }}
            />
          ) : (
            <span
              key={item.name}
              className={[
                'sheet-tab',
                item.name === sheet.name ? 'active' : '',
                isHidden ? 'is-hidden' : '',
                dragging === item.name ? 'is-dragging' : '',
              ].filter(Boolean).join(' ')}
              draggable={!!onSheetView}
              onDragStart={() => setDragging(item.name)}
              onDragEnd={() => setDragging(null)}
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => { event.preventDefault(); moveSheet(dragging, item.name); setDragging(null); }}
              title={alias[item.name] ? `${alias[item.name]} — tên thật trong file: ${item.name}` : item.name}
            >
              <button
                type="button"
                onClick={() => onSelectSheet(item.name)}
                onDoubleClick={() => { setRenaming(item.name); setRenameDraft(alias[item.name] || item.name); }}
              >
                {alias[item.name] || item.name}
              </button>
              {onSheetView && (
                <i
                  role="button"
                  tabIndex={0}
                  className="sheet-tab-hide"
                  title={isHidden ? 'Hiện lại sheet này' : 'Ẩn sheet này khỏi dự án (file gốc không đổi)'}
                  onClick={(event) => { event.stopPropagation(); toggleHidden(item.name); }}
                  onKeyDown={(event) => { if (event.key === 'Enter') toggleHidden(item.name); }}
                >
                  {isHidden ? '+' : '×'}
                </i>
              )}
            </span>
          );
        })}

        {/* Sheet đã ẩn vẫn phải đếm được và lấy lại được — ẩn không phải là mất. */}
        {userHiddenShown.length > 0 && (
          <button
            type="button"
            className="sheet-tab sheet-tab-more"
            onClick={() => onSheetView({ hidden: [] })}
            title={userHiddenShown.join(' · ')}
          >
            {userHiddenShown.length} sheet đang ẩn — hiện lại
          </button>
        )}
        {hiddenInFile.length > 0 && (
          <span className="sheet-tab sheet-tab-skipped" title={hiddenInFile.map((item) => item.name).join(' · ')}>
            {hiddenInFile.length} sheet ẩn trong file — không đọc
          </span>
        )}

        <span className="sheet-tabs-hint">
          {extent.rows > MAX_ROWS
            ? `${MAX_ROWS}/${extent.rows} dòng · `
            : ''}
          {extent.declaredRows > extent.rows || extent.declaredCols > extent.cols
            ? `Bỏ ${[
              extent.declaredCols > extent.cols ? `${extent.declaredCols - extent.cols} cột` : '',
              extent.declaredRows > extent.rows ? `${extent.declaredRows - extent.rows} dòng` : '',
            ].filter(Boolean).join(' và ')} cuối sheet chỉ có định dạng (không chữ, không ảnh) · `
            : ''}
          Nhấp đúp tên tab để đổi tên · kéo tab để sắp xếp · × để ẩn. File gốc không đổi.
        </span>
      </div>
    </>
  );
}
