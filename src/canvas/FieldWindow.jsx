import React from 'react';
import { STATUS, TRANSFORMS, traceToSource } from './graph.js';

/*
 * Cửa sổ chi tiết của một trường.
 *
 * Trên canvas một trường chỉ có chỗ cho nhãn, toạ độ và một chấm màu. Mọi thứ
 * còn lại — giá trị thật đang nằm trong đó, nó nhận từ đâu, nó đổ đi đâu, vì
 * sao đường nối này tồn tại — cần chỗ rộng hơn.
 *
 * Ghi chú của đường nối sống ở đây chứ không ở panel phải nữa: bấm vào đường
 * nối trên canvas giờ là **ngắt** nó, nên panel ấy không còn với tới được.
 */

function Row({ label, children }) {
  return (
    <div className="fw-row">
      <span className="fw-label">{label}</span>
      <div className="fw-value">{children}</div>
    </div>
  );
}

export default function FieldWindow({
  node, field, nodes, edges, report, onClose,
  onCut, onNote, onRule, onRemoveField, onOpenSheet,
}) {
  if (!node || !field) return null;

  const at = `${node.id}::${field.key}`;
  const status = report.fieldStatus.get(at) || 'info';
  const values = report.rangeValues.get(at) || [];
  const filled = values.filter((v) => String(v).trim());

  const incoming = edges.filter((e) => e.target === node.id && e.targetHandle === field.key);
  const outgoing = edges.filter((e) => e.source === node.id && e.sourceHandle === field.key);

  const nameOf = (id, handle) => {
    const n = nodes.find((x) => x.id === id);
    if (!n) return id;
    const f = (n.data.fields || []).find((x) => x.key === handle);
    return f ? `${n.data.title} · ${f.label}${f.origin ? ` (${f.origin})` : ''}` : n.data.title;
  };

  return (
    <div className="cwin-back" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="cwin" role="dialog" aria-label={`Trường ${field.label}`}>
        <header className="cwin-head">
          <div className="cwin-title">
            <strong>{field.label}</strong>
            <small>{node.data.title}{field.groupOf ? ` · ${field.groupOf}` : ''}{field.origin ? ` · ${field.origin}` : ''}</small>
          </div>
          <button type="button" className="cwin-close" onClick={onClose} title="Đóng (Esc)">Đóng</button>
        </header>

        <div className="cwin-body">
          <div className="fw-status" style={{ '--status': STATUS[status].colour }}>
            {STATUS[status].label}
            {report.fieldNote.get(at) ? <em> — {report.fieldNote.get(at)}</em> : null}
          </div>

          {field.cell && <Row label="Ô đích">{field.cell}</Row>}
          {field.ref && (
            <Row label="Vùng đọc">
              <code>{field.ref}</code>
              {node.data.sheetName && onOpenSheet && (
                <button type="button" className="fw-link" onClick={() => onOpenSheet(field)}>
                  Mở bảng tính
                </button>
              )}
            </Row>
          )}
          {values.length > 0 && (
            <Row label="Giá trị">
              {filled.length}/{values.length} ô có nội dung
              <ul className="fw-samples">
                {filled.slice(0, 6).map((v, i) => <li key={i}>{String(v).split('\n')[0].slice(0, 90)}</li>)}
              </ul>
            </Row>
          )}

          <h4 className="fw-head">Nhận từ ({incoming.length})</h4>
          {incoming.length === 0 && <p className="fw-empty">Chưa có nguồn nào đổ vào ô này.</p>}
          {incoming.map((edge) => {
            const chain = traceToSource(nodes, edges, node.id, field.key, edge);
            const origin = chain[0];
            return (
              <div className="fw-link-card" key={edge.id}>
                <div className="fw-link-name">{nameOf(edge.source, edge.sourceHandle)}</div>
                {chain.length > 2 && (
                  <div className="fw-chain">
                    {chain.slice(1, -1).map((step, i) => (
                      <span key={i}>{step.node.data.ruleLabel || step.node.data.rule || step.node.data.check}</span>
                    ))}
                  </div>
                )}
                {origin?.field?.ref && <code className="fw-ref">{origin.field.ref}</code>}

                {/*
                  * Quy tắc trích, sửa ngay tại đây.
                  *
                  * "Cột DETAILS về ô Thương hiệu" là chưa đủ để điền đúng: giá
                  * trị thật là nhãn brand *bên trong* khối ấy. Quy tắc phải nhìn
                  * thấy và đổi được, không thì bàn mapping chỉ vẽ được một nửa
                  * sự thật.
                  */}
                <div className="fw-rule">
                  <select
                    value={edge.data?.rule || ''}
                    onChange={(e) => onRule(edge.id, { rule: e.target.value, ruleSet: true })}
                  >
                    <option value="">Lấy nguyên giá trị</option>
                    {Object.entries(TRANSFORMS).map(([key, t]) => (
                      <option key={key} value={key}>{t.label}</option>
                    ))}
                  </select>
                  {TRANSFORMS[edge.data?.rule]?.arg && (
                    <input
                      value={edge.data?.arg || ''}
                      placeholder={TRANSFORMS[edge.data.rule].arg.placeholder}
                      onChange={(e) => onRule(edge.id, { arg: e.target.value, ruleSet: true })}
                    />
                  )}
                </div>
                {edge.data?.rule && TRANSFORMS[edge.data.rule] && (
                  <p className="fw-rule-hint">{TRANSFORMS[edge.data.rule].hint}</p>
                )}
                {/*
                  * Đã tự chọn quy tắc thì đơn mapping không đè lên nữa — phải
                  * nói ra, và phải có lối quay về, nếu không người dùng không
                  * bao giờ trả được dây này cho đơn.
                  */}
                {edge.data?.ruleSet && (
                  <p className="fw-rule-hint fw-rule-mine">
                    Quy tắc này do anh tự chọn, đơn mapping không đè lên.
                    <button type="button" onClick={() => onRule(edge.id, { ruleSet: false })}>
                      theo đơn mapping
                    </button>
                  </p>
                )}
                {edge.data?.when === 'empty' && (
                  <p className="fw-rule-hint">Chỉ dùng khi mọi nguồn khác của ô này đều trống.</p>
                )}

                <textarea
                  className="fw-note"
                  value={edge.data?.note || ''}
                  placeholder="Vì sao mapping này tồn tại — người sau đọc sẽ hiểu."
                  onChange={(e) => onNote(edge.id, e.target.value)}
                />
                <button type="button" className="fw-cut" onClick={() => onCut(edge.id)}>Ngắt liên kết</button>
              </div>
            );
          })}

          {outgoing.length > 0 && (
            <>
              <h4 className="fw-head">Đổ về ({outgoing.length})</h4>
              {outgoing.map((edge) => (
                <div className="fw-link-card" key={edge.id}>
                  <div className="fw-link-name">{nameOf(edge.target, edge.targetHandle)}</div>
                  <textarea
                    className="fw-note"
                    value={edge.data?.note || ''}
                    placeholder="Ghi chú cho đường nối này."
                    onChange={(e) => onNote(edge.id, e.target.value)}
                  />
                  <button type="button" className="fw-cut" onClick={() => onCut(edge.id)}>Ngắt liên kết</button>
                </div>
              ))}
            </>
          )}
        </div>

        <footer className="cwin-foot">
          <button type="button" className="fw-danger" onClick={() => { onRemoveField(node.id, field.key); onClose(); }}>
            Bỏ trường này khỏi bảng
          </button>
          <span className="cwin-note">Bỏ trường sẽ ngắt mọi đường nối của nó.</span>
        </footer>
      </section>
    </div>
  );
}
