import React, { useMemo, useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronRight, ListChecks, PenLine, Plus, RotateCcw, Undo2 } from 'lucide-react';
import { KIND_LABEL, RULES, groupForReview, evaluationStats, templateText, fillTemplate, DEFAULT_TEMPLATES } from '../matEvaluation.js';
import '../rowEval.css';

/*
 * Đánh giá theo từng dòng MAT — xác nhận theo lô.
 *
 * Không hỏi từng mã một (user 19/09: "không phải mỗi mã mỗi hiện popup"): mọi
 * dòng cần quyết được gom theo **loại sai lệch × dòng MAT** — "Thay đổi nhà
 * cung cấp · Nhà cung cấp: 5 mã", "Lệch · Thông số kỹ thuật: 59 mã". Mỗi nhóm
 * một nút xác nhận, chọn hoặc sửa câu cho cả nhóm; mở nhóm ra để quyết riêng
 * từng mã khi cần. Dòng trùng khớp và dòng trống không cần hỏi.
 */

const STATE_LABEL = {
  confirmed: 'Đã xác nhận', pending: 'Chờ xác nhận', open: 'Chưa có mẫu câu', stale: 'Tracking đã đổi — xác nhận lại',
};
const firstLine = (text) => String(text || '').split('\n')[0];
const short = (text, n = 90) => {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
};

function TemplateEditor({ templates, onSave, onClose }) {
  const [draft, setDraft] = useState(() => templates.map((t) => ({ ...t })));
  const change = (id, patch) => setDraft((list) => list.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  const add = () => setDraft((list) => [...list, { id: `mau${Date.now()}`, label: 'Mẫu câu mới', text: '', builtIn: false }]);
  const reset = (id) => change(id, { text: DEFAULT_TEMPLATES.find((t) => t.id === id)?.text || '' });
  return (
    <div className="row-eval-templates">
      <p className="row-eval-muted">
        Câu chữ ghi vào cột ĐÁNH GIÁ BỞI NHÀ THẦU. Sửa ở đây áp cho mọi dự án; dòng đã xác nhận theo một mẫu sẽ ghi câu mới khi xuất lại.
      </p>
      {draft.map((t) => (
        <div key={t.id} className="row-eval-template">
          <input value={t.label} onChange={(e) => change(t.id, { label: e.target.value })} disabled={t.builtIn} />
          <textarea rows={4} value={t.text} onChange={(e) => change(t.id, { text: e.target.value })} />
          {t.builtIn && <button type="button" className="link-button" onClick={() => reset(t.id)}><RotateCcw size={12} /> Câu mặc định</button>}
        </div>
      ))}
      <div className="row-eval-actions">
        <button type="button" className="ghost-button" onClick={add}><Plus size={14} /> Thêm mẫu câu</button>
        <button type="button" className="primary-action" onClick={() => { onSave(draft.filter((t) => t.text.trim())); onClose(); }}>Lưu mẫu câu</button>
        <button type="button" className="ghost-button" onClick={onClose}>Đóng</button>
      </div>
    </div>
  );
}

function Group({ group, templates, onDecide, onOpenMaterial }) {
  const [open, setOpen] = useState(false);
  const proposed = group.items[0].result.proposed || '';
  /* Dòng hai bên khác giá trị: không cho chọn Tuân thủ (1.2.9). */
  const differs = group.kind === 'deviation' || RULES.some((r) => r.id === group.kind);
  const choices = templates.filter((t) => !t.meta && !(differs && t.id === 'comply'));
  const [pick, setPick] = useState(proposed || (differs ? 'rowChange' : 'comply'));
  const [custom, setCustom] = useState('');
  const [editing, setEditing] = useState(false);
  const waiting = group.items.filter((i) => i.result.state !== 'confirmed');
  const done = group.items.length - waiting.length;

  const decide = (items, template, text = null) => onDecide(items.map((i) => ({
    key: i.record.key, rowKey: i.row.key,
    decision: { template, text: text && text.trim() ? text.trim() : null, basis: i.result.basis, at: new Date().toISOString(), v: 2 },
  })));
  const undo = (items) => onDecide(items.map((i) => ({ key: i.record.key, rowKey: i.row.key, decision: null })));

  return (
    <section className={`row-eval-group is-${group.kind} ${waiting.length ? '' : 'is-done'}`}>
      <header>
        <button type="button" className="row-eval-toggle" onClick={() => setOpen(!open)}>
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          <strong>{KIND_LABEL[group.kind] || group.kind}</strong>
          <span>· {group.row.label}</span>
        </button>
        <span className="row-eval-count">
          {waiting.length ? <b>{waiting.length} chờ</b> : <CheckCircle2 size={13} />}
          {done ? ` · ${done} đã xác nhận` : ''}
        </span>
      </header>
      <p className="row-eval-why">{short(group.items[0].result.why, 140)}{group.items.length > 1 ? ` (và ${group.items.length - 1} mã khác)` : ''}</p>

      {waiting.length > 0 && (
        <div className="row-eval-batch">
          <select value={pick} onChange={(e) => setPick(e.target.value)}>
            {choices.map((t) => <option key={t.id} value={t.id}>{t.label}{t.id === proposed ? ' — đề xuất' : ''}</option>)}
          </select>
          <button type="button" className="ghost-button" onClick={() => { setEditing(!editing); if (!custom) setCustom(templateText(templates, pick)); }}>
            <PenLine size={13} /> {editing ? 'Dùng câu của mẫu' : 'Sửa câu cho cả nhóm'}
          </button>
          <button type="button" className="primary-action" onClick={() => decide(waiting, pick, editing ? custom : null)}>
            <ListChecks size={14} /> Xác nhận {waiting.length} mã
          </button>
        </div>
      )}
      {editing && waiting.length > 0 && (
        <textarea className="row-eval-custom" rows={4} value={custom} onChange={(e) => setCustom(e.target.value)} />
      )}
      {!editing && waiting.length > 0 && <pre className="row-eval-preview">{fillTemplate(templateText(templates, pick), group.row, templates)}</pre>}

      {open && (
        <div className="row-eval-table">
          <table>
            <thead>
              <tr><th>Mã</th><th>Đề bài</th><th>Đệ trình</th><th>Sẽ xuất</th><th /></tr>
            </thead>
            <tbody>
              {group.items.map((i) => (
                <tr key={`${i.record.key}|${i.row.key}`} className={`is-${i.result.state}`}>
                  <td><button type="button" className="link-button" onClick={() => onOpenMaterial?.(i.record.key)}>{i.record.code || i.record.key}</button></td>
                  <td>{short(i.cells.requirement) || (i.cells.requirementImages.length ? `${i.cells.requirementImages.length} ảnh` : '—')}</td>
                  <td>
                    {short(i.cells.tracking) || (i.cells.answerImages.length ? `${i.cells.answerImages.length} ảnh` : '—')}
                    <small className="row-eval-reason">{short(i.result.why, 140)}</small>
                  </td>
                  <td>
                    <span className={`row-eval-state is-${i.result.state}`}>{STATE_LABEL[i.result.state] || i.result.state}</span>
                    <small>{firstLine(i.result.text)}</small>
                  </td>
                  <td className="row-eval-item-actions">
                    {i.result.state === 'confirmed' ? (
                      <button type="button" className="link-button" onClick={() => undo([i])}><Undo2 size={12} /> Bỏ xác nhận</button>
                    ) : (
                      <select value="" onChange={(e) => e.target.value && decide([i], e.target.value)}>
                        <option value="">Xác nhận theo…</option>
                        {choices.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                      </select>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export default function RowEvaluations({
  items, templates, onSaveTemplates, onDecide, mode = 'row', onMode, onOpenMaterial,
}) {
  const [editTemplates, setEditTemplates] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const stats = useMemo(() => evaluationStats(items), [items]);
  const groups = useMemo(() => groupForReview(items), [items]);
  const shown = showDone ? groups : groups.filter((g) => g.items.some((i) => i.result.state !== 'confirmed'));
  const waiting = stats.pending + stats.open + stats.stale;

  return (
    <section className="row-eval">
      <header className="row-eval-head">
        <div>
          <h3>Đánh giá theo từng dòng MAT</h3>
          <p className="row-eval-muted">
            Mỗi dòng đầu mục một câu đánh giá, lấy từ mẫu câu. Trùng khớp thì tự ghi “Tuân thủ”, hai bên trống ghi N/A;
            sai lệch được gom theo loại để xác nhận một lần. Dòng chưa xác nhận vẫn xuất, nhưng chữ đỏ đậm.
          </p>
        </div>
        <div className="row-eval-mode">
          <label><input type="radio" checked={mode === 'row'} onChange={() => onMode('row')} /> Theo từng dòng</label>
          <label><input type="radio" checked={mode !== 'row'} onChange={() => onMode('sentence')} /> Một câu cho cả sheet (cũ)</label>
        </div>
      </header>

      {mode === 'row' && (
        <>
          <div className="row-eval-stats">
            <span className="is-ok">{stats.comply} dòng trùng khớp → Tuân thủ</span>
            <span>{stats.na} dòng N/A</span>
            <span className="is-ok">{stats.confirmed} đã xác nhận</span>
            <span className={waiting ? 'is-warn' : ''}>{stats.pending} chờ xác nhận · {stats.open} chưa có mẫu câu{stats.stale ? ` · ${stats.stale} cần xác nhận lại` : ''}</span>
            <button type="button" className="ghost-button" onClick={() => setEditTemplates(!editTemplates)}><PenLine size={13} /> Mẫu câu ({templates.length})</button>
            <label className="row-eval-muted"><input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} /> Hiện cả nhóm đã xong</label>
          </div>
          {editTemplates && <TemplateEditor templates={templates} onSave={onSaveTemplates} onClose={() => setEditTemplates(false)} />}
          {shown.length === 0 && <p className="row-eval-muted">Không còn dòng nào chờ quyết — xuất được ngay.</p>}
          <div className="row-eval-groups">
            {shown.map((g) => (
              <Group key={g.key} group={g} templates={templates} onDecide={onDecide} onOpenMaterial={onOpenMaterial} />
            ))}
          </div>
        </>
      )}
    </section>
  );
}
