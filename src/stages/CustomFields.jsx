import React, { useState } from 'react';
import { ZONES, zoneFields } from '../tracking.js';

/*
 * Trường tự thêm của Tracking.
 *
 * Bàn mapping nối những trường Tracking **đã biết** vào ô của form. Nhưng có dự
 * án mang thêm một cột không nằm trong bộ chuẩn — bảo hành riêng, chứng chỉ
 * riêng — và cột ấy vẫn phải đi vào hồ sơ.
 *
 * Chỗ này sống riêng vì nó sửa `config.customFields`, thứ mà bộ dựng bản ghi và
 * bộ xuất file đọc; nó không nằm trong đồ thị của canvas. Khi tab Mapping đổi
 * sang canvas, bỏ nó đi là lặng lẽ lấy mất một khả năng người dùng đang có.
 */

export default function CustomFields({ columns, customFields = [], customMapping = {}, updateConfig }) {
  const [zone, setZone] = useState('proposal');
  const [label, setLabel] = useState('');
  const [open, setOpen] = useState(customFields.length > 0);

  function add() {
    const name = label.trim();
    if (!name) return;
    updateConfig?.({
      customFields: [
        ...customFields,
        { id: `cf-${Date.now()}`, zoneKey: zone, label: name, formTarget: name, createdAt: new Date().toISOString() },
      ],
    });
    setLabel('');
  }

  function remove(id) {
    const nextMapping = { ...customMapping };
    delete nextMapping[id];
    updateConfig?.({ customFields: customFields.filter((f) => f.id !== id), customMapping: nextMapping });
  }

  function pickColumn(id, value) {
    const index = value === '' ? undefined : Number(value);
    const next = { ...customMapping };
    if (index === undefined) delete next[id];
    else next[id] = index;
    updateConfig?.({ customMapping: next });
  }

  return (
    <section className="custom-fields">
      <button type="button" className="custom-fields-head" onClick={() => setOpen(!open)}>
        <strong>Trường tự thêm</strong>
        <small>
          {customFields.length
            ? `${customFields.length} trường ngoài bộ chuẩn`
            : 'Cột riêng của dự án, ngoài bộ trường chuẩn'}
        </small>
        <span>{open ? '−' : '+'}</span>
      </button>

      {open && (
        <div className="custom-fields-body">
          <div className="custom-fields-add">
            <select value={zone} onChange={(e) => setZone(e.target.value)}>
              {ZONES.map((z) => <option key={z.key} value={z.key}>{z.label}</option>)}
            </select>
            <input
              value={label}
              placeholder="Tên trường, ví dụ: Chứng chỉ chống cháy"
              onChange={(e) => setLabel(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') add(); }}
            />
            <button type="button" onClick={add}>Thêm</button>
          </div>

          {customFields.length === 0 ? (
            <p className="custom-fields-empty">
              Bộ chuẩn có {ZONES.reduce((n, z) => n + (zoneFields[z.key]?.length || 0), 0)} trường. Chỉ thêm khi dự án
              thật sự có cột nằm ngoài bộ ấy.
            </p>
          ) : (
            <ul className="custom-fields-list">
              {customFields.map((field) => (
                <li key={field.id}>
                  <span className="custom-fields-name">{field.label}</span>
                  <small>{ZONES.find((z) => z.key === field.zoneKey)?.label || field.zoneKey}</small>
                  <select
                    value={customMapping[field.id] ?? ''}
                    onChange={(e) => pickColumn(field.id, e.target.value)}
                  >
                    <option value="">— chưa gán cột —</option>
                    {columns.filter((c) => !c.blank).map((c) => (
                      <option key={c.index} value={c.index}>{c.label || `Cột ${c.index + 1}`}</option>
                    ))}
                  </select>
                  <button type="button" onClick={() => remove(field.id)}>Bỏ</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
