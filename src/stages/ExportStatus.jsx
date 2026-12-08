import React, { useMemo } from 'react';
import { Filter } from 'lucide-react';
import { recordStatus } from '../tracking.js';
import '../slot.css';

/*
 * Trạng thái xuất: chỉ xuất những mã có trạng thái đã chọn.
 *
 * Tracking ghi trạng thái mẫu ở một cột ("SAMPLE STATUS / TÌNH TRẠNG MẪU" của
 * 8400: APPROVED hoặc trống). Người dùng tích một hay nhiều giá trị; mã nào
 * không khớp thì **không xuất**, và con số trên nút xuất, trong thông báo, ở
 * Double check đều đếm cùng một tập. Tắt lọc là xuất đủ như cũ. Cột lấy theo
 * tiêu đề, đổi được — Tracking khác đặt trạng thái ở cột khác vẫn dùng được.
 */

const letterOf = (index) => {
  let n = Number(index); let out = '';
  while (n >= 0) { out = String.fromCharCode(65 + (n % 26)) + out; n = Math.floor(n / 26) - 1; }
  return out;
};

export default function ExportStatus({ columns = [], records = [], column, guessed, value, onChange, exportCount, hiddenCount = 0 }) {
  const on = !!value?.on;
  const selected = new Set(value?.values || []);
  const counts = useMemo(() => {
    const seen = new Map();
    records.forEach((record) => {
      const { raw, key } = recordStatus(record, column);
      const hit = seen.get(key) || { key, label: raw || '(trống)', n: 0 };
      hit.n += 1;
      seen.set(key, hit);
    });
    return [...seen.values()].sort((a, b) => (a.key === '') - (b.key === '') || b.n - a.n || a.label.localeCompare(b.label));
  }, [records, column]);
  const filtered = on ? records.length - hiddenCount - exportCount : 0;

  const save = (patch) => onChange({ on, column, values: [...selected], ...patch });
  const toggle = (key) => {
    const next = new Set(selected);
    if (next.has(key)) next.delete(key); else next.add(key);
    save({ values: [...next] });
  };
  const switchOn = (flag) => {
    let values = [...selected];
    if (flag && !values.length) {
      const approved = counts.find((c) => /approved|da duyet/.test(c.key));
      values = approved ? [approved.key] : counts.filter((c) => c.key).map((c) => c.key);
    }
    save({ on: flag, values });
  };

  return (
    <section className={`export-status ${on ? 'is-on' : ''}`}>
      <header>
        <label className="export-status-switch">
          <input type="checkbox" checked={on} onChange={(e) => switchOn(e.target.checked)} />
          <Filter size={14} /> Chỉ xuất mã có trạng thái đã chọn
        </label>
        <label className="export-status-col">
          Cột trạng thái
          <select
            value={column ?? ''}
            onChange={(e) => onChange({ on, column: e.target.value === '' ? null : Number(e.target.value), values: [] })}
          >
            <option value="">(chưa chọn cột)</option>
            {columns.map((c) => (
              <option key={c.index} value={c.index}>
                {letterOf(c.index)} · {String(c.label || '(không tiêu đề)').replace(/\s+/g, ' ').slice(0, 48)}{c.index === guessed ? ' — Ti-MAT đoán theo tiêu đề' : ''}
              </option>
            ))}
          </select>
        </label>
        <span className="export-status-sum">
          Xuất <b>{exportCount}</b>/{records.length} sheet
          {on && filtered > 0 ? ` · ${filtered} mã ngoài trạng thái đã chọn` : ''}
          {hiddenCount > 0 ? ` · ${hiddenCount} mã tắt tay` : ''}
        </span>
      </header>
      {column !== null && column !== undefined && (
        <div className="export-status-values">
          {counts.map((c) => (
            <label key={c.key || '(empty)'} className={`${selected.has(c.key) ? 'is-picked' : ''} ${on ? '' : 'is-idle'}`}>
              <input type="checkbox" checked={selected.has(c.key)} disabled={!on} onChange={() => toggle(c.key)} />
              <span>{c.label}</span>
              <b>{c.n}</b>
            </label>
          ))}
          {on && (
            <span className="export-status-actions">
              <button type="button" className="link-button" onClick={() => save({ values: counts.map((c) => c.key) })}>Chọn hết</button>
              <button type="button" className="link-button" onClick={() => save({ values: [] })}>Bỏ hết</button>
            </span>
          )}
        </div>
      )}
    </section>
  );
}
