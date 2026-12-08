import React, { memo, useEffect, useRef } from 'react';
import { Handle, Position, useUpdateNodeInternals } from '@xyflow/react';
import { STATUS } from './graph.js';

/*
 * Node trên canvas.
 *
 * Node chính là **một bảng**: thẻ mang tên sheet, bên trong là từng trường kèm
 * nội dung thật và một cổng nối riêng. Người dùng nhìn một thẻ là biết mình
 * đang có những gì, thay vì phải nhớ `B9:B94` nghĩa là cột nào.
 *
 * Bước biến đổi và bước kiểm tra vẫn là node đơn một cổng, vì chúng xử lý một
 * luồng chứ không chứa nhiều trường.
 */

const ZONE_COLOUR = {
  common: '#f79646',
  contract: '#ff453a',
  agreement: '#ffd60a',
  proposal: '#00b050',
  review: '#bf5af2',
};

export const TableNode = memo(function TableNode({ data, id }) {
  const isOutput = data.kind === 'output';
  const fields = data.visibleFields || data.fields || [];
  const status = data.status || 'info';
  const sourcePosition = data.sourcePosition === 'left' ? Position.Left : Position.Right;
  const targetPosition = data.targetPosition === 'right' ? Position.Right : Position.Left;

  /*
   * Đo lại vị trí điểm nối (1.3.2, user 20/09: dây không nối đúng điểm đầu/
   * điểm cuối). React Flow chỉ đo lại khi **cả bảng** đổi kích thước; đổi thứ
   * tự trường, thêm/bớt dòng mẫu hay tên nhóm mà chiều cao bảng giữ nguyên thì
   * dây vẫn cắm vào toạ độ cũ — lệch sang dòng bên cạnh. Nay đo lại mỗi khi
   * danh sách trường đổi, và mỗi khi khung danh sách đổi cỡ.
   */
  const updateInternals = useUpdateNodeInternals();
  const listRef = useRef(null);
  const signature = [
    sourcePosition,
    targetPosition,
    fields.map((f) => `${f.key}|${f.label}|${f.origin ? 1 : 0}|${f.sample ? 1 : 0}|${f.groupOf || ''}`).join('¦'),
  ].join('¦');
  useEffect(() => { updateInternals(id); }, [id, signature, updateInternals]);
  useEffect(() => {
    const list = listRef.current;
    if (!list || typeof ResizeObserver !== 'function') return undefined;
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => updateInternals(id));
    });
    observer.observe(list);
    [...list.children].forEach((child) => observer.observe(child));
    return () => { cancelAnimationFrame(frame); observer.disconnect(); };
  }, [id, signature, updateInternals]);

  return (
    <div
      className={`ctable ctable-${data.kind}`}
      style={{ '--status': STATUS[status].colour }}
      data-kind={data.kind}
      data-source-side={sourcePosition === Position.Left ? 'left' : 'right'}
      data-target-side={targetPosition === Position.Right ? 'right' : 'left'}
    >
      <header className="ctable-head">
        <div className="ctable-title">
          <strong>{data.title}</strong>
          <small>{data.subtitle}</small>
        </div>
        <span className="ctable-count">{fields.length}</span>
        {/*
          * `data-act` để App biết đây là nút chứ không phải chỗ để chọn bảng.
          * `nodrag` để React Flow không hiểu cú bấm thành cú kéo node đi.
          */}
        {data.sheetName && (
          <button type="button" className="ctable-act nodrag" data-act="sheet" title="Mở bảng tính">⊞</button>
        )}
        {!data.fixed && <button type="button" className="ctable-act nodrag" data-act="close" title="Bỏ bảng khỏi canvas">✕</button>}
      </header>

      <ul className="ctable-fields" ref={listRef}>
        {fields.map((field, at) => {
          const fieldStatus = data.fieldStatus?.[field.key] || 'info';
          /* Bảng gộp nhóm: mỗi lần đổi bảng gốc thì chèn một dòng tên vào. */
          const banner = field.groupOf && field.groupOf !== fields[at - 1]?.groupOf ? field.groupOf : null;
          return (
            <React.Fragment key={`grp-${field.key}`}>
            {banner && <li className="ctable-group" aria-hidden>{banner}</li>}
            <li
              className={[
                'ctable-field',
                field.locked ? 'is-locked' : '',
                data.activeField === field.key ? 'is-active' : '',
                /*
                 * Ba mức khi đang chọn một dòng: dòng vừa bấm (`is-active`),
                 * những dòng nó thật sự nối tới (`is-linked`), và phần còn lại
                 * lùi hẳn (`is-away`). Không có mức thứ ba thì dòng được nối
                 * sáng lên giữa bốn mươi dòng cùng độ đậm, tức vẫn phải dò mắt.
                 */
                data.linkedFields?.includes(field.key) ? 'is-linked' : '',
                data.linkedFields && !data.linkedFields.includes(field.key) && data.activeField !== field.key
                  ? 'is-away' : '',
                /* Lọc theo trạng thái dịu những dòng không khớp, vẫn để chúng nối được. */
                data.statusFilter && data.statusFilter !== 'all' && fieldStatus !== data.statusFilter ? 'is-muted' : '',
              ].filter(Boolean).join(' ')}
              style={{ '--fstatus': STATUS[fieldStatus].colour, '--zone': field.zone ? ZONE_COLOUR[field.zone] : 'transparent' }}
              data-field={field.key}
              title="Bấm để xem mối nối · bấm đúp để mở chi tiết"
            >
              {isOutput && !field.locked && <Handle type="target" id={field.key} position={targetPosition} />}

              <div className="ctable-field-main">
                <span className="ctable-field-label">{field.label}</span>
                {/* Cột Excel nào đang cấp giá trị — giữ đường về gốc mà không chiếm chỗ. */}
                {field.origin && <span className="ctable-field-origin">{field.origin}</span>}
                {field.sample && <span className="ctable-field-sample">{field.sample}</span>}
              </div>

              <div className="ctable-field-side">
                {field.total ? <em>{field.filled}/{field.total}</em> : null}
                <i className="ctable-field-dot" />
              </div>

              {!isOutput && <Handle type="source" id={field.key} position={sourcePosition} />}
            </li>
            </React.Fragment>
          );
        })}
        {!fields.length && <li className="ctable-empty">Chưa có trường nào. Bấm một cột trong cây bên trái.</li>}
      </ul>
    </div>
  );
});

function Step({ data, kind, eyebrow, fallback }) {
  const status = data.status || 'info';
  return (
    <div className={`cnode cnode-${kind}`} style={{ '--status': STATUS[status].colour }}>
      <Handle type="target" position={Position.Left} />
      <div className="cnode-head">
        <span className="cnode-eyebrow">{eyebrow}</span>
        <span className="cnode-dot" />
      </div>
      <div className="cnode-title">{data.ruleLabel || data.checkLabel || fallback}</div>
      {data.arg ? <div className="cnode-ref">{data.arg}</div> : null}
      {data.note && <div className="cnode-note">{data.note}</div>}
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

export const TransformNode = ({ data }) => (
  <Step data={data} kind="transform" eyebrow="Biến đổi" fallback="Chưa chọn quy tắc" />
);

export const ValidationNode = ({ data }) => (
  <Step data={data} kind="validation" eyebrow="Kiểm tra" fallback="Chưa chọn điều kiện" />
);

export const nodeTypes = {
  table: TableNode,
  transform: TransformNode,
  validation: ValidationNode,
};
