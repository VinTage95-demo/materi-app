import React, { useState } from 'react';
import { History as HistoryIcon, CornerUpLeft, Flag, X } from 'lucide-react';
import { stepTime } from '../history.js';

/*
 * Lịch sử chỉnh sửa — dải đỏ trên đầu màn hình (1.3.25, user 15/10).
 *
 * Chỗ này trước đây là "điễn biến cập nhật": ba dòng chữ chỉ để đọc. Anh Vinh
 * muốn nó thành **cổng hồi quy** như mục History của Photoshop: thấy mình đã
 * làm gì, bấm vào là quay về đúng lúc đó.
 *
 * Hai tầng, đúng như bàn phân nhóm cột:
 *   dải ngang  — mấy bước gần nhất, bấm thẳng là quay về
 *   bảng đầy   — toàn bộ lịch sử kèm giờ và chi tiết, mở ra khi cần
 *
 * Quay về **cũng là một bước mới**, nên không có đường nào mất. Vì thế nút này
 * không hỏi lại: bấm nhầm thì bấm bước "Quay về …" vừa sinh ra để trở lại.
 */

const KIND_LABEL = {
  nguon: 'Nguồn đọc',
  nhom: 'Phân nhóm',
  ban: 'Bàn mapping',
  o: 'Sửa ô',
  dong: 'Dòng & ô gộp',
  truong: 'Trường form',
  moc: 'Mốc',
};

function StepChip({ step, onRestore }) {
  return (
    <button
      type="button"
      className={`history-chip history-${step.level || 'info'}${step.mark ? ' is-mark' : ''}`}
      onClick={() => onRestore(step)}
      title={`Quay về lúc ${stepTime(step)} — ${step.title}${step.detail ? `: ${step.detail}` : ''}`}
    >
      <span className="history-when">{stepTime(step)}</span>
      <span className="history-what">
        {step.mark && <Flag size={11} />}
        {step.title}
      </span>
      {step.detail && <small>{step.detail}</small>}
    </button>
  );
}

export default function History({ steps = [], onRestore }) {
  const [open, setOpen] = useState(false);
  if (!steps.length) return null;

  return (
    <div className="history-strip no-fix" data-fix-context="App - lich su chinh sua" data-fix-kind="history">
      <div className="history-head">
        <HistoryIcon size={13} />
        <strong>Lịch sử</strong>
        <small>bấm một bước để quay về lúc đó</small>
      </div>

      <div className="history-row">
        {steps.slice(0, 3).map((step) => <StepChip key={step.id} step={step} onRestore={onRestore} />)}
      </div>

      <button type="button" className="history-all" onClick={() => setOpen(true)}>
        Xem tất cả ({steps.length})
      </button>

      {open && (
        <div className="history-sheet" role="dialog" aria-label="Lịch sử chỉnh sửa">
          <div className="history-sheet-head">
            <strong>Lịch sử chỉnh sửa</strong>
            <small>{steps.length} bước · bước cũ nhất nằm dưới cùng</small>
            <button type="button" onClick={() => setOpen(false)} title="Đóng"><X size={15} /></button>
          </div>
          <ol className="history-list">
            {steps.map((step, index) => (
              <li key={step.id} className={`history-${step.level || 'info'}${step.mark ? ' is-mark' : ''}`}>
                <span className="history-when">{stepTime(step)}</span>
                <span className="history-kind">{KIND_LABEL[step.kind] || 'Chỉnh sửa'}</span>
                <span className="history-body">
                  <strong>{step.title}</strong>
                  {step.detail && <small>{step.detail}</small>}
                </span>
                {index === 0
                  ? <em className="history-now">đang ở đây</em>
                  : (
                    <button type="button" onClick={() => { onRestore(step); setOpen(false); }}>
                      <CornerUpLeft size={13} /> Quay về
                    </button>
                  )}
              </li>
            ))}
          </ol>
          <p className="history-note">
            Quay về cũng được ghi thành một bước mới, nên không mất đường nào — quay nhầm thì quay tiếp về bước trước đó.
            Lịch sử chỉ chứa <strong>quyết định</strong> (phân nhóm, mapping, ô sửa tay, trường form); file nguồn đã nạp
            không bao giờ bị động tới.
          </p>
        </div>
      )}
    </div>
  );
}
