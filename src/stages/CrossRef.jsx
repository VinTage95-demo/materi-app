import React, { useMemo } from 'react';
import { AlertTriangle, CheckCircle2, CircleDashed, Image as ImageIcon, ScanText } from 'lucide-react';
import { formRows, verdictFor, buildAnswer } from '../matForm.js';

/*
 * Cross-reference panel between Tracking and Form.
 *
 * Scanning 70 materials one at a time in the Form tab tells you nothing about
 * the set. This panel answers the question the reviewer actually has: which
 * rows already have a usable MAT, and which ones will go out with holes in
 * them. Every material is scored with the same `verdictFor` the Form tab and
 * the export use, so the three never disagree.
 *
 * Clicking a row selects that material everywhere.
 */

const STATE = {
  ready: { label: 'Đủ để trình', icon: CheckCircle2, className: 'ok' },
  gaps: { label: 'Còn lệch/thiếu', icon: AlertTriangle, className: 'warn' },
  empty: { label: 'Chưa có gì', icon: CircleDashed, className: 'idle' },
};

function summarise(record, specText) {
  let answered = 0;
  let blockers = 0;
  let answerable = 0;

  formRows.forEach((row) => {
    // These are missing for every material by nature of the source; reporting
    // them per row would flag all 70 and drown the real per-material findings.
    if (row.needsSupplierFile) return;
    const requirement = (row.contract(record, specText) || '').trim();
    const { tracking, spec } = buildAnswer(row, record, specText);
    const requirementImages = row.contractImages?.(record) || [];
    const answerImages = row.proposalImages?.(record) || [];
    const hasRequirement = !!requirement || requirementImages.length > 0;
    const hasAnswer = !!tracking || answerImages.length > 0 || !!spec;
    if (!hasRequirement && !hasAnswer) return;

    answerable += 1;
    const verdict = verdictFor(
      row,
      requirement || (requirementImages.length ? `[${requirementImages.length} ảnh]` : ''),
      tracking || (answerImages.length ? `[${answerImages.length} ảnh]` : ''),
      spec,
    );
    if (['missing', 'diverge'].includes(verdict.level)) blockers += 1;
    else if (hasAnswer) answered += 1;
  });

  const state = answerable === 0 ? 'empty' : (blockers > 0 ? 'gaps' : 'ready');
  return { answered, blockers, answerable, state };
}

export default function CrossRef({ records, specTexts, selectedKey, onSelectKey, onClose }) {
  const rows = useMemo(
    () => records.map((record) => ({
      record,
      spec: specTexts[record.key]?.text || '',
      ...summarise(record, specTexts[record.key]?.text || ''),
    })),
    [records, specTexts],
  );

  const totals = useMemo(() => ({
    ready: rows.filter((r) => r.state === 'ready').length,
    gaps: rows.filter((r) => r.state === 'gaps').length,
    empty: rows.filter((r) => r.state === 'empty').length,
    withSpec: rows.filter((r) => r.spec).length,
  }), [rows]);

  const globalGaps = formRows.filter((row) => row.needsSupplierFile).map((row) => row.label.split('/')[0].trim());

  return (
    <aside className="crossref no-fix" data-fix-context="Trich luc - Tracking va Form" data-fix-kind="crossref">
      <div className="panel-title">
        <span>Trích lục Tracking ↔ Form</span>
        <button type="button" onClick={onClose}>Đóng</button>
      </div>

      <div className="crossref-totals">
        <span className="ok">{totals.ready} đủ</span>
        <span className="warn">{totals.gaps} lệch/thiếu</span>
        <span className="idle">{totals.empty} trống</span>
        <span className="spec"><ScanText size={11} /> {totals.withSpec}</span>
      </div>

      <div className="crossref-list">
        {rows.map(({ record, spec, answered, blockers, answerable, state }) => {
          const meta = STATE[state];
          const Icon = meta.icon;
          const pictures = (record.contract.images?.length || 0) + (record.proposal.images?.length || 0);
          return (
            <button
              key={record.key}
              className={`crossref-row ${meta.className} ${record.key === selectedKey ? 'active' : ''}`}
              type="button"
              onClick={() => onSelectKey(record.key)}
              title={`${record.item.split('\n')[0]} — ${meta.label}`}
            >
              <span className="cr-code">{record.code || record.key}</span>
              <span className="cr-item">{record.item.split('\n')[0] || '(không tên)'}</span>
              <span className="cr-state"><Icon size={12} /> {answerable ? `${answered}/${answerable}` : '—'}</span>
              <span className="cr-marks">
                {pictures > 0 && <em title={`${pictures} ảnh`}><ImageIcon size={11} />{pictures}</em>}
                {spec && <em title="Đã gán spec crop"><ScanText size={11} /></em>}
                {blockers > 0 && <em className="warn" title={`${blockers} mục lệch hoặc thiếu`}>{blockers}</em>}
              </span>
            </button>
          );
        })}
      </div>

      <p className="crossref-note">
        Số hiển thị là <strong>mục đã có nội dung / mục form hỏi tới</strong> cho vật liệu đó. Chấm bằng đúng quy tắc mà
        tab Form và file xuất dùng, nên ba nơi không bao giờ lệch nhau.
        {globalGaps.length > 0 && (
          <>
            {' '}<strong>{globalGaps.join(' và ')}</strong> thiếu ở toàn bộ {rows.length} vật liệu (Tracking không có
            cột này) nên không tính vào cột trạng thái — cần lấy từ hồ sơ nhà cung cấp trước khi phát hành.
          </>
        )}
      </p>
    </aside>
  );
}
