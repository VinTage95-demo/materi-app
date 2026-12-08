import React, { useMemo, useState } from 'react';
import {
  AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, Info, Pin, PinOff, Wand2,
} from 'lucide-react';
import { ZONES, zoneFields, zoneRange } from '../tracking.js';

/*
 * Phân nhóm cột — bước người dùng **chốt** trước khi mapping (1.3.14, user 26/09).
 *
 * Ti-MAT đoán ranh giới vùng rồi tự gán cột cho từng trường. Đoán sai thì cả
 * hồ sơ đi theo cái sai ấy mà màn hình vẫn xanh: Tracking RNSVN 23/09 có cột
 * mã thật ở C, nhưng ranh giới đoán ra "vùng Chung chỉ có cột A", nên mã vật
 * liệu thành "PT" — tên nhóm sơn — và không có chỗ nào sửa được.
 *
 * Màn hình có hai tầng, theo đúng thứ tự người dùng nghĩ (1.3.23, user 15/10):
 *
 *  1. **Phạm vi nhóm** — năm dòng "Từ cột : Đến cột", đúng cách nói của Excel.
 *     Đây là việc chính: kéo đúng ranh giới thì phần lớn cột tự vào đúng nhóm.
 *     Trước đây chỗ này là ba ô "vùng X bắt đầu ở cột…" nằm lẫn trong khối chi
 *     tiết đã gập, nên người dùng phải tự suy ra vùng Đề bài nằm ở đâu.
 *  2. **Từng cột một** — bảng cũ, để chỉnh những ô lẻ mà ranh giới không lo
 *     được. Ô người dùng chọn được **ghim**: từ đó máy không đoán lại ô ấy nữa,
 *     kể cả khi kéo ranh giới vùng hay nạp Tracking bản mới. Tầng này gập lại
 *     được vì phần lớn lần dùng chỉ cần tầng 1.
 */

const LETTER = (index) => {
  let n = Number(index);
  let out = '';
  while (n >= 0) { out = String.fromCharCode(65 + (n % 26)) + out; n = Math.floor(n / 26) - 1; }
  return out;
};

const NONE = '';

const headerText = (column) => String(column?.label || '').replace(/\s+/g, ' ').trim();

/* Mọi lựa chọn "nhóm · trường", theo đúng thứ tự khối của Tracking. */
function fieldOptions() {
  const out = [];
  ZONES.forEach((zone) => {
    (zoneFields[zone.key] || []).forEach((field) => {
      out.push({ value: `${zone.key}.${field.key}`, zone: zone.label, label: field.label });
    });
  });
  return out;
}

/*
 * Mép nào của vùng nào sửa được. Cột A luôn mở đầu vùng Chung và cột cuối luôn
 * khép vùng Khác, nên hai mép ấy là của chính sheet, không phải của người dùng.
 */
const EDGES = {
  common: { start: false, end: true },
  contract: { start: true, end: true },
  agreement: { start: true, end: true },
  proposal: { start: true, end: true },
  review: { start: true, end: false },
};

/* Một ô chọn cột: "E — Material Description". */
function ColumnPick({ columns, value, disabled, title, onPick }) {
  if (disabled) return <span className="zone-edge-fixed" title={title}>{LETTER(value)}</span>;
  return (
    <select className="zone-edge" value={value} title={title} onChange={(event) => onPick(Number(event.target.value))}>
      {columns.map((column) => (
        <option key={column.index} value={column.index}>
          {LETTER(column.index)}{headerText(column) ? ` — ${headerText(column).slice(0, 34)}` : ''}
        </option>
      ))}
    </select>
  );
}

function ZoneRanges({ columns, zones, onBound, onToggleAgreement }) {
  const hasAgreement = zones?.agreementStart !== undefined;
  const last = columns.length - 1;

  return (
    <div className="zone-ranges" data-fix-context="Tracking - pham vi nhom cot" data-fix-kind="zones">
      <table className="zone-range-table">
        <thead>
          <tr>
            <th>Nhóm</th>
            <th>Từ cột</th>
            <th>Đến cột</th>
            <th>Số cột</th>
            <th>Tiêu đề trong file</th>
          </tr>
        </thead>
        <tbody>
          {ZONES.map((zone) => {
            const range = zoneRange(columns, zones, zone.key);
            const off = zone.key === 'agreement' && !hasAgreement;
            const empty = !off && range.columns.length === 0;
            const edges = EDGES[zone.key];
            /* Vùng rỗng vẫn phải hiện hai mép, nếu không người dùng không có gì để kéo lại. */
            const startAt = Math.min(last, Math.max(0, range.start));
            const endAt = Math.min(last, Math.max(0, range.end));
            return (
              <tr key={zone.key} className={`zone-row ${zone.key}${off ? ' is-off' : ''}${empty ? ' is-empty' : ''}`}>
                <th>
                  <em className={`zone-dot ${zone.key}`} />
                  {zone.label}
                  {zone.key === 'agreement' && (
                    <label className="zone-row-switch" title="Tracking hai khối thì tắt vùng này">
                      <input type="checkbox" checked={hasAgreement} onChange={(event) => onToggleAgreement(event.target.checked)} />
                      dùng
                    </label>
                  )}
                </th>
                {off ? (
                  <td className="zone-range-off" colSpan={4}>Tracking này không có khối Hợp đồng riêng</td>
                ) : (
                  <>
                    <td>
                      <ColumnPick
                        columns={columns}
                        value={startAt}
                        disabled={!edges.start}
                        title={edges.start ? `Cột mở đầu nhóm ${zone.label}` : 'Cột đầu sheet, không đổi được'}
                        onPick={(index) => onBound(zone.key, 'start', index)}
                      />
                    </td>
                    <td>
                      <ColumnPick
                        columns={columns}
                        value={endAt}
                        disabled={!edges.end}
                        title={edges.end ? `Cột cuối nhóm ${zone.label}` : 'Cột cuối sheet, không đổi được'}
                        onPick={(index) => onBound(zone.key, 'end', index)}
                      />
                    </td>
                    <td className="zone-range-count">
                      {empty ? <strong>rỗng</strong> : `${range.columns.length} cột`}
                    </td>
                    <td className="zone-range-heads">
                      {empty
                        ? <em>{zone.required ? 'nhóm bắt buộc đang không có cột nào' : 'không có cột nào'}</em>
                        : range.columns.slice(0, 4).map((column) => (
                          <span key={column.index}>{headerText(column) || `(cột ${LETTER(column.index)})`}</span>
                        ))}
                      {range.columns.length > 4 && <span className="more">+{range.columns.length - 4}</span>}
                    </td>
                  </>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="zone-ranges-hint">
        Đặt phạm vi như trong Excel: nhóm nào từ cột nào đến cột nào. Kéo mép phải của một nhóm cũng là kéo mép trái
        của nhóm kế — hai ô, một ranh giới. Nhóm nào bị bóp hết sẽ hiện <strong>rỗng</strong> ngay tại đây.
      </p>
    </div>
  );
}

export default function Grouping({
  columns = [],
  rows = [],
  headerRow = 0,
  zones = null,
  mapping = {},
  pinned = [],
  issues = [],
  confirmedAt = '',
  onBound,
  onToggleAgreement,
  onAssign,
  onUnpin,
  onApplyFix,
  onReguess,
  onConfirm,
}) {
  const [onlyMapped, setOnlyMapped] = useState(true);
  const [showColumns, setShowColumns] = useState(false);
  const options = useMemo(fieldOptions, []);
  const pinnedSet = useMemo(() => new Set(pinned), [pinned]);

  /* Cột nào đang giữ trường nào — một cột có thể phục vụ nhiều trường. */
  const byColumn = useMemo(() => {
    const out = new Map();
    ZONES.forEach((zone) => {
      Object.entries(mapping?.[zone.key] || {}).forEach(([field, index]) => {
        if (index === undefined || index === '') return;
        const at = Number(index);
        if (!out.has(at)) out.set(at, []);
        out.get(at).push({ key: `${zone.key}.${field}`, zone: zone.key, field });
      });
    });
    return out;
  }, [mapping]);

  /* Hai giá trị thật đầu tiên của một cột — để nhìn là biết cột ấy chứa gì. */
  const sampleOf = useMemo(() => {
    const out = new Map();
    columns.forEach((column) => {
      const values = [];
      for (let r = headerRow + 1; r < rows.length && values.length < 2; r += 1) {
        const text = String(rows[r]?.[column.index] ?? '').replace(/\s+/g, ' ').trim();
        if (text) values.push(text.length > 44 ? `${text.slice(0, 43)}…` : text);
      }
      out.set(column.index, values);
    });
    return out;
  }, [columns, rows, headerRow]);

  const labelOfKey = (key) => {
    const hit = options.find((o) => o.value === key);
    return hit ? `${hit.zone} · ${hit.label}` : key;
  };

  const shown = onlyMapped ? columns.filter((c) => byColumn.has(c.index) || (sampleOf.get(c.index) || []).length) : columns;
  const errors = issues.filter((i) => i.level === 'error');
  const pinnedCount = pinnedSet.size;

  return (
    <section className="grouping" data-fix-context="Tracking - phan nhom cot" data-fix-kind="grouping">
      <header className="grouping-head">
        <div>
          <strong>Phân nhóm cột</strong>
          <small>
            Máy đoán trước, anh chốt sau. Ô đã ghim thì lần đoán nào cũng giữ nguyên — kéo ranh giới vùng hay nạp
            Tracking bản mới đều không đụng tới.
          </small>
        </div>
        <div className="grouping-actions no-fix">
          {onReguess && (
            <button
              type="button"
              onClick={onReguess}
              title="Đoán lại cột cho từng trường theo tiêu đề trong file — ô đã ghim giữ nguyên"
            >
              <Wand2 size={14} /> Nhận lại theo tiêu đề
            </button>
          )}
          <button type="button" className="primary" onClick={onConfirm}>
            <CheckCircle2 size={14} /> Xác nhận phân nhóm
          </button>
        </div>
      </header>

      {columns.length > 0 && zones && (
        <ZoneRanges columns={columns} zones={zones} onBound={onBound} onToggleAgreement={onToggleAgreement} />
      )}

      {issues.length > 0 ? (
        <div className="grouping-issues">
          {issues.map((issue) => (
            <p key={issue.id} className={issue.level}>
              {issue.level === 'error' ? <AlertTriangle size={14} /> : <Info size={14} />}
              <span>{issue.text}</span>
              {issue.fix && (
                <button type="button" className="link-button" onClick={() => onApplyFix?.(issue.fix)}>
                  <Wand2 size={13} /> {issue.fix.label}
                </button>
              )}
            </p>
          ))}
        </div>
      ) : (
        <p className="grouping-ok">
          <CheckCircle2 size={14} /> Không thấy điểm nào đáng ngờ trong cách phân nhóm hiện tại
          {confirmedAt ? ` · đã xác nhận ${new Date(confirmedAt).toLocaleString('vi-VN')}` : ''}.
        </p>
      )}

      {confirmedAt && errors.length > 0 && (
        <p className="grouping-stale">
          Đã xác nhận lúc {new Date(confirmedAt).toLocaleString('vi-VN')}, nhưng hiện còn {errors.length} điểm nặng —
          xem lại rồi xác nhận lần nữa.
        </p>
      )}

      {/*
        Tầng hai. Gập mặc định: chỉnh từng cột là việc của trường hợp lẻ, còn
        phạm vi nhóm ở trên lo được phần lớn. Có ghim rồi thì nói ra số ghim,
        để gập lại không thành chỗ giấu việc người dùng đã làm.
      */}
      <div className="grouping-more no-fix">
        <button type="button" className="grouping-more-toggle" onClick={() => setShowColumns((on) => !on)}>
          {showColumns ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          Chỉnh từng cột
          <small>
            {pinnedCount > 0 ? `${pinnedCount} ô đã ghim` : 'khi phạm vi nhóm chưa đủ cho một cột lẻ'}
          </small>
        </button>
        {showColumns && (
          <label className="grouping-toggle">
            <input type="checkbox" checked={onlyMapped} onChange={(event) => setOnlyMapped(event.target.checked)} />
            Chỉ cột có dữ liệu
          </label>
        )}
      </div>

      {showColumns && (
        <div className="grouping-table-wrap">
          <table className="grouping-table">
            <thead>
              <tr>
                <th>Cột</th>
                <th>Tiêu đề trong file</th>
                <th>Dữ liệu thật</th>
                <th>Đang hiểu là</th>
                <th>Chốt lại</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((column) => {
                const held = byColumn.get(column.index) || [];
                const first = held[0] || null;
                const isPinned = held.some((item) => pinnedSet.has(item.key));
                const samples = sampleOf.get(column.index) || [];
                return (
                  <tr key={column.index} className={isPinned ? 'is-pinned' : ''}>
                    <th>{LETTER(column.index)}</th>
                    <td className="wrap">
                      {headerText(column) || <em>(không tiêu đề)</em>}
                      {/* Tên mượn từ dòng trên: nói ra, vì ô tiêu đề trong file ghi khác. */}
                      {column.labelRow !== undefined && (
                        <small className="grouping-label-from">
                          dòng {column.labelRow + 1} · ô tiêu đề ghi “{column.fileLabel}”
                        </small>
                      )}
                    </td>
                    <td className="wrap grouping-sample">
                      {samples.length ? samples.map((text, i) => <span key={i}>{text}</span>) : <em>trống</em>}
                    </td>
                    <td className="wrap">
                      {held.length
                        ? held.map((item) => (
                          <span key={item.key} className={`grouping-tag${pinnedSet.has(item.key) ? ' is-pinned' : ''}`}>
                            {pinnedSet.has(item.key) ? <Pin size={11} /> : null}
                            {labelOfKey(item.key)}
                          </span>
                        ))
                        : <em>không dùng</em>}
                    </td>
                    <td className="no-fix">
                      <select
                        value={first ? first.key : NONE}
                        onChange={(event) => onAssign?.(column.index, event.target.value, first ? first.key : null)}
                      >
                        <option value={NONE}>— không dùng —</option>
                        {ZONES.map((zone) => (
                          <optgroup key={zone.key} label={zone.label}>
                            {(zoneFields[zone.key] || []).map((field) => (
                              <option key={`${zone.key}.${field.key}`} value={`${zone.key}.${field.key}`}>{field.label}</option>
                            ))}
                          </optgroup>
                        ))}
                      </select>
                      {isPinned && (
                        <button type="button" className="link-button" onClick={() => onUnpin?.(column.index)} title="Bỏ ghim, để máy đoán lại">
                          <PinOff size={13} /> bỏ ghim
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
