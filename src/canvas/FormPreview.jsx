import React, { useMemo, useState } from 'react';
import { previewForm, previewRows } from './graph.js';

/*
 * Cửa sổ nhỏ xem thử kết quả.
 *
 * Mapping chỉ nói *ý định*: cột này về ô kia. Nó không nói ra ô kia rốt cuộc
 * nhận được gì — và giữa hai điều đó là chỗ mọi sai sót ẩn nấp: cột trống, đọc
 * nhầm hàng, hai nguồn cùng đổ vào một ô rồi ghi đè nhau.
 *
 * Nên cửa sổ này chọn **một vật liệu cụ thể** và bày ra từng ô của form sẽ nhận
 * gì cho vật liệu ấy, trước khi xuất file. Ô nào trống, ô nào có hai nguồn tranh
 * nhau — thấy ngay tại chỗ còn sửa được.
 */

export default function FormPreview({ nodes, edges, sheets, onClose, onPick }) {
  const rows = useMemo(() => previewRows(nodes, sheets), [nodes, sheets]);
  const [at, setAt] = useState(0);
  const current = rows[at] || rows[0];
  const cells = useMemo(
    () => previewForm(nodes, edges, sheets, current?.at ?? 0),
    [nodes, edges, sheets, current],
  );

  const empty = cells.filter((c) => c.empty).length;
  const clash = cells.filter((c) => c.conflict).length;

  return (
    <aside className="preview-win" role="complementary" aria-label="Xem thử form sau mapping">
      <header className="preview-head">
        <div>
          <strong>Xem thử form</strong>
          <small>{cells.length} ô · {cells.length - empty} có dữ liệu{clash ? ` · ${clash} ô nhiều nguồn` : ''}</small>
        </div>
        <button type="button" onClick={onClose} title="Đóng">✕</button>
      </header>

      {rows.length > 0 ? (
        <label className="preview-pick">
          <span>Vật liệu</span>
          <select value={at} onChange={(e) => setAt(Number(e.target.value))}>
            {rows.map((r, i) => <option key={`${r.at}-${i}`} value={i}>{r.label}</option>)}
          </select>
        </label>
      ) : (
        <p className="preview-empty">Chưa nạp nguồn nào để chọn vật liệu.</p>
      )}

      <ul className="preview-list">
        {cells.map((cell) => (
          <li
            key={`${cell.tableId}::${cell.key}`}
            className={[
              'preview-cell',
              cell.empty ? 'is-empty' : '',
              cell.conflict ? 'is-clash' : '',
            ].filter(Boolean).join(' ')}
            onClick={() => onPick?.(cell)}
          >
            <div className="preview-cell-head">
              <span className="preview-cell-label">{cell.label}</span>
              <code>{cell.cell}</code>
            </div>
            {cell.side && <span className="preview-side">{cell.side === 'contract' ? 'Yêu cầu theo HĐ' : 'Đệ trình'}</span>}
            <div className="preview-cell-value">{cell.value || <em>trống</em>}</div>
            {/*
              * Nhiều nguồn thì bày cả ra. Chỉ hiện giá trị cuối là giấu đi đúng
              * lúc người dùng cần biết nguồn nào vừa ghi đè nguồn nào.
              */}
            {cell.conflict && (
              <ul className="preview-sources">
                {cell.sources.filter((s) => s.value).map((s, i) => (
                  <li key={i}><span>{s.from}</span>{s.value.slice(0, 60)}</li>
                ))}
              </ul>
            )}
            {!cell.conflict && cell.sources.some((s) => s.note) && (
              <span className="preview-note">{cell.sources.find((s) => s.note).note}</span>
            )}
          </li>
        ))}
        {!cells.length && <li className="preview-empty">Chưa có bảng đích nào trên canvas.</li>}
      </ul>
    </aside>
  );
}
