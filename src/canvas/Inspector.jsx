import React from 'react';
import { useCanvas } from './store.js';
import {
  TRANSFORMS, CHECKS, STATUS, parseRef, readRange, traceToSource, applyTransforms,
} from './graph.js';

/*
 * Panel bên phải.
 *
 * Trả lời câu "dữ liệu này đi từ đâu về đâu, qua rule gì, đúng hay sai". Với
 * một bảng, nó liệt kê từng trường kèm trạng thái; với một trường hoặc một
 * đường nối, nó kể lại cả chuỗi từ file gốc tới đích. Mọi thay đổi vào thẳng
 * đồ thị, không có nút Lưu — vì không có bản nháp nào để lưu.
 */

function Field({ label, hint, children }) {
  return (
    <label className="ins-field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}

function Lineage({ chain }) {
  if (!chain.length) return <p className="ins-hint">Chưa nối tới nguồn nào.</p>;
  return (
    <ol className="ins-chain">
      {chain.map(({ node, field }, at) => (
        <li key={`${node.id}-${field?.key || at}`}>
          <span className="ins-chain-kind">
            {at === 0 ? 'Nguồn' : at === chain.length - 1 ? 'Đích' : 'Qua'}
          </span>
          <strong>{field?.label || node.data.title || node.data.ruleLabel || node.data.checkLabel || node.id}</strong>
          {field?.ref && <code>{field.ref}</code>}
          {node.data.title && field && <small>{node.data.title} · {node.data.subtitle}</small>}
        </li>
      ))}
    </ol>
  );
}

export default function Inspector({ report }) {
  const selection = useCanvas((s) => s.selection);
  const nodes = useCanvas((s) => s.nodes);
  const edges = useCanvas((s) => s.edges);
  const sheets = useCanvas((s) => s.sheets);
  const select = useCanvas((s) => s.select);
  const updateNode = useCanvas((s) => s.updateNode);
  const updateField = useCanvas((s) => s.updateField);
  const updateEdge = useCanvas((s) => s.updateEdge);
  const removeNode = useCanvas((s) => s.removeNode);
  const removeField = useCanvas((s) => s.removeField);
  const removeEdge = useCanvas((s) => s.removeEdge);

  const shell = (title, children) => (
    <aside className="side inspector">
      <div className="rail-title">{title}</div>
      {children}
    </aside>
  );

  if (!selection) {
    return shell('Chi tiết', (
      <>
        <p className="ins-empty">Bấm một bảng, một trường hoặc một đường nối để xem dữ liệu đi từ đâu về đâu.</p>
        <div className="ins-legend">
          {Object.entries(STATUS).map(([key, s]) => (
            <div key={key}><i style={{ background: s.colour }} />{s.label}</div>
          ))}
        </div>
      </>
    ));
  }

  /* ------------------------------------------------------------ đường nối */
  if (selection.kind === 'edge') {
    const edge = edges.find((e) => e.id === selection.id);
    if (!edge) return shell('Đường nối', <p className="ins-empty">Đường nối này không còn.</p>);
    const chain = traceToSource(nodes, edges, edge.target, edge.targetHandle, edge);
    const status = report.edgeStatus.get(edge.id) || 'info';

    return shell('Đường nối', (
      <>
        <div className="ins-status" style={{ '--status': STATUS[status].colour }}>{STATUS[status].label}</div>
        <Lineage chain={chain} />
        <Field label="Ghi chú" hint="Vì sao mapping này tồn tại — người sau đọc sẽ hiểu.">
          <textarea
            value={edge.data?.note || ''}
            onChange={(event) => updateEdge(edge.id, { note: event.target.value })}
            placeholder="Ví dụ: cột DETAILS là đề bài gốc, không phải đệ trình."
          />
        </Field>
        {edge.data?.auto && <p className="ins-hint">Đường này do Ti-MAT nhận theo màu vùng. Sửa hoặc xoá thoải mái.</p>}
        <button type="button" className="ins-danger" onClick={() => removeEdge(edge.id)}>Xoá đường nối</button>
      </>
    ));
  }

  const node = nodes.find((n) => n.id === selection.id);
  if (!node) return shell('Chi tiết', <p className="ins-empty">Node này không còn.</p>);

  /* ------------------------------------------------------------- một trường */
  if (selection.kind === 'field') {
    const field = (node.data.fields || []).find((f) => f.key === selection.field);
    if (!field) return shell('Trường', <p className="ins-empty">Trường này không còn.</p>);
    const at = `${node.id}::${field.key}`;
    const status = report.fieldStatus.get(at) || 'info';
    const isOutput = node.data.kind === 'output';

    return shell(isOutput ? 'Trường đích' : 'Trường nguồn', (
      <>
        <div className="ins-status" style={{ '--status': STATUS[status].colour }}>
          {STATUS[status].label}{report.fieldNote.get(at) ? ` · ${report.fieldNote.get(at)}` : ''}
        </div>

        <Field label="Tên hiển thị">
          <input value={field.label || ''} onChange={(event) => updateField(node.id, field.key, { label: event.target.value })} />
        </Field>

        {!isOutput && (
          <>
            <Field label="Toạ độ Excel" hint="Gõ tay được: A1, C10:D20, hoặc cả cột C:C">
              <input
                className={parseRef(field.ref) ? '' : 'is-bad'}
                value={field.ref || ''}
                onChange={(event) => updateField(node.id, field.key, { ref: event.target.value.toUpperCase() })}
              />
            </Field>
            <div className="ins-meta">{node.data.title} · {node.data.subtitle}</div>
            <Preview node={node} field={field} sheets={sheets} nodes={nodes} edges={edges} />
          </>
        )}

        <Lineage chain={traceToSource(nodes, edges, node.id, field.key)} />
        <button type="button" className="ins-danger" onClick={() => removeField(node.id, field.key)}>
          {node.data?.kind === 'source' ? 'Cắt mọi dây của trường này' : 'Bỏ trường khỏi bảng'}
        </button>
      </>
    ));
  }

  /* ------------------------------------------------------------ bước xử lý */
  if (node.type === 'transform' || node.type === 'validation') {
    const status = report.nodeStatus.get(node.id) || 'info';
    const isTransform = node.type === 'transform';
    const catalogue = isTransform ? TRANSFORMS : CHECKS;
    const key = isTransform ? 'rule' : 'check';

    return shell(isTransform ? 'Bước biến đổi' : 'Bước kiểm tra', (
      <>
        <div className="ins-status" style={{ '--status': STATUS[status].colour }}>
          {STATUS[status].label}{report.nodeNote.get(node.id) ? ` · ${report.nodeNote.get(node.id)}` : ''}
        </div>
        <Field label={isTransform ? 'Quy tắc' : 'Điều kiện'}>
          <select value={node.data[key] || ''} onChange={(event) => updateNode(node.id, { [key]: event.target.value })}>
            {Object.entries(catalogue).map(([id, item]) => <option key={id} value={id}>{item.label}</option>)}
          </select>
        </Field>
        {catalogue[node.data[key]]?.arg && (
          <Field label={catalogue[node.data[key]].arg.label}>
            <input
              value={node.data.arg || ''}
              placeholder={catalogue[node.data[key]].arg.placeholder}
              onChange={(event) => updateNode(node.id, { arg: event.target.value })}
            />
          </Field>
        )}
        {catalogue[node.data[key]]?.hint && <p className="ins-hint">{catalogue[node.data[key]].hint}</p>}
        <button type="button" className="ins-danger" onClick={() => removeNode(node.id)}>Xoá bước</button>
      </>
    ));
  }

  /* ---------------------------------------------------------------- bảng */
  const status = report.nodeStatus.get(node.id) || 'info';
  const fields = node.data.fields || [];

  return shell(node.data.kind === 'output' ? 'Bảng đích' : 'Bảng nguồn', (
    <>
      <div className="ins-status" style={{ '--status': STATUS[status].colour }}>
        {STATUS[status].label}{report.nodeNote.get(node.id) ? ` · ${report.nodeNote.get(node.id)}` : ''}
      </div>
      <div className="ins-meta">{node.data.title} · {node.data.subtitle}</div>

      <div className="rail-title">{fields.length} trường</div>
      <ul className="ins-fields">
        {fields.map((f) => {
          const fs = report.fieldStatus.get(`${node.id}::${f.key}`) || 'info';
          return (
            <li key={f.key}>
              <button type="button" onClick={() => select({ kind: 'field', id: node.id, field: f.key })}>
                <i style={{ background: STATUS[fs].colour }} />
                <span>{f.label}</span>
                {f.ref && <code>{f.ref}</code>}
              </button>
            </li>
          );
        })}
        {!fields.length && <li className="ins-hint">Chưa có trường nào.</li>}
      </ul>

      <button type="button" className="ins-danger" onClick={() => removeNode(node.id)}>Bỏ bảng khỏi canvas</button>
    </>
  ));
}

const columnName = (index) => {
  let n = index; let out = '';
  while (n >= 0) { out = String.fromCharCode(65 + (n % 26)) + out; n = Math.floor(n / 26) - 1; }
  return out;
};

/** Giá trị thật của một trường, sau khi áp mọi bước biến đổi phía trên. */
function Preview({ node, field, sheets, nodes, edges }) {
  const rows = sheets.get(`${node.data.fileId}::${node.data.sheetName}`)?.rows;
  if (!rows) return <p className="ins-hint">Chưa nạp sheet chứa trường này.</p>;

  const steps = traceToSource(nodes, edges, node.id, field.key)
    .filter(({ node: n }) => n.type === 'transform')
    .map(({ node: n }) => ({ rule: n.data.rule, arg: n.data.arg }));
  /*
   * Đọc **cả vùng**, không chỉ 8 ô đầu (1.2.3). Tám ô đầu của Q9:Q93 rơi vào
   * dòng nhóm và các mã chưa ghi chú nên hiện "đều trống" — trông như toạ độ
   * sai trong khi cột có dữ liệu. Mỗi giá trị kèm địa chỉ ô và mã vật liệu
   * cùng dòng, để đối chiếu được với Excel.
   */
  const box = parseRef(field.ref);
  const codeField = (node.data.fields || []).find((f) => f.key === 'common.code');
  const codeBox = codeField ? parseRef(codeField.ref) : null;
  const cells = [];
  let total = 0;
  if (box) {
    const last = box.wholeColumn ? rows.length - 1 : Math.min(box.r2, rows.length - 1);
    for (let r = box.r1; r <= last; r += 1) {
      for (let c = box.c1; c <= box.c2; c += 1) {
        total += 1;
        const value = applyTransforms((rows[r] || [])[c] || '', steps);
        if (String(value).trim()) {
          const code = codeBox ? String((rows[r] || [])[codeBox.c1] || '').split('\n')[0].trim() : '';
          cells.push({ ref: `${columnName(c)}${r + 1}`, code, value });
        }
      }
    }
  }

  return (
    <div className="ins-preview">
      <div className="rail-title">Giá trị thật · {cells.length}/{total} ô có dữ liệu</div>
      {cells.length === 0
        ? <p className="ins-hint">Cả vùng {field.ref} đều trống.</p>
        : (
          <ol className="ins-cells">
            {cells.slice(0, 8).map((cell) => (
              <li key={cell.ref}>
                <code>{cell.ref}</code>{cell.code ? <b> {cell.code}</b> : null} — {String(cell.value).split('\n')[0].slice(0, 60)}
              </li>
            ))}
            {cells.length > 8 && <li className="ins-hint">… và {cells.length - 8} ô khác</li>}
          </ol>
        )}
    </div>
  );
}
