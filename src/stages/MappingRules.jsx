import React, { useRef, useState } from 'react';
import {
  BookmarkPlus, Check, Copy, Download, PenLine, RotateCcw, Save, Star, Trash2, Undo2, Upload,
} from 'lucide-react';
import { ruleCount } from '../canvas/rules.js';

/*
 * Đơn mapping: logic đã dựng, giữ lại được và dùng lại được.
 *
 * Cái người dùng bỏ công vào bàn mapping không phải là những đường cong trên
 * màn hình — đó chỉ là hình vẽ của một cặp file cụ thể. Thứ đáng giữ là **quyết
 * định**: cột nào nuôi dòng nào, chỗ nào cắt đi, chỗ nào đổi quy tắc trích. Ghi
 * lại đúng phần ấy thì đổi file Tracking hay nạp form mẫu mới đều không mất gì,
 * và một thao tác lỡ tay không bắt ai dựng lại từ đầu.
 *
 * **Sửa một đơn, không đẻ đơn mới** (1.3.25, user 15/10). Bản trước chỉ có một
 * lối ghi: gõ tên rồi lưu. Chỉnh lại cách trình bày một chút là phải gõ tên
 * mới — mỗi lần sửa lại thêm một đơn, dự án cũ vẫn trỏ về đơn cũ, và không ai
 * biết đơn nào là bản đang chạy. Nay có đủ bốn việc trên một đơn:
 *
 *   Cập nhật đơn  — ghi đè đúng đơn đang dùng, giữ id / mặc định / số lần áp
 *   Lưu thành đơn — chỉ khi thật sự muốn một đơn mới
 *   Nhân bản      — chỗ thử một hướng khác mà không động vào bản đang chạy
 *   Đổi tên, Xoá  — như cũ
 *
 * Hai nút còn lại không đụng tới đơn nào: Khôi phục dựng lại bàn theo logic đã
 * lưu của chính dự án này; Về mặc định bỏ hết tuỳ chỉnh.
 */

export default function MappingRules({
  rules, presets, appliedName, onSavePreset, onApplyPreset, onDeletePreset, onRestore, onReset,
  formKey = '', formLabel = '', onToggleDefault = null,
  onRenamePreset = null, onDuplicatePreset = null, onExportExcel = null, onImportExcel = null,
}) {
  const fileRef = useRef(null);
  const [renaming, setRenaming] = useState(null);   // { id, name }
  const commitRename = () => {
    const clean = renaming?.name?.trim();
    const preset = (presets || []).find((p) => p.id === renaming?.id);
    if (preset && clean && clean !== preset.name) onRenamePreset?.(preset, clean);
    setRenaming(null);
  };
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  const changes = ruleCount(rules);
  /* Gợi ý khi loại form này chưa có đơn mặc định: đơn được áp nhiều lần nhất cho nó. */
  const hasDefault = !!formKey && (presets || []).some((p) => p.defaultFor?.[formKey]);
  const suggested = !hasDefault && formKey
    ? [...(presets || [])].filter((p) => (p.uses || {})[formKey] > 0).sort((a, b) => b.uses[formKey] - a.uses[formKey])[0]?.id
    : null;

  /* Đơn đang được dự án này theo — chỗ nút "Cập nhật đơn" ghi đè vào. */
  const applied = appliedName ? (presets || []).find((p) => p.name === appliedName) : null;

  const save = async () => {
    const clean = name.trim();
    if (!clean) return;
    setBusy(true);
    await onSavePreset(clean);
    setBusy(false);
    setNaming(false);
    setName('');
  };

  const overwrite = async (preset) => {
    setBusy(true);
    await onSavePreset(preset.name, preset.id);
    setBusy(false);
  };

  return (
    <section className="rules-bar no-fix">
      <div className="rules-state">
        <strong>Đơn mapping</strong>
        {changes
          ? (
            <span className="rules-count">
              {rules.added?.length ? `${rules.added.length} nối thêm` : ''}
              {rules.added?.length && (rules.removed?.length || rules.tuned?.length) ? ' · ' : ''}
              {rules.removed?.length ? `${rules.removed.length} đã cắt` : ''}
              {rules.removed?.length && rules.tuned?.length ? ' · ' : ''}
              {rules.tuned?.length ? `${rules.tuned.length} sửa quy tắc` : ''}
            </span>
          )
          : <span className="rules-count muted">đang theo mặc định của Ti-MAT</span>}
        {appliedName && <em className="rules-applied">theo đơn “{appliedName}”</em>}
      </div>

      <div className="rules-actions">
        {/*
          Nút chính khi dự án đang theo một đơn: sửa xong bấm một cái là đơn ấy
          được ghi đè. Không có nó thì mọi lần chỉnh đều phải đi đường "đặt tên
          mới", tức là đẻ thêm đơn.
        */}
        {applied && (
          <button
            type="button"
            className="primary-action"
            onClick={() => overwrite(applied)}
            disabled={busy || !changes}
            title={changes
              ? `Ghi đè đơn “${applied.name}” bằng mapping đang dùng — giữ nguyên tên, mặc định cho form và số lần đã áp`
              : `Bàn đang đúng mặc định của Ti-MAT, không có gì để ghi đè lên “${applied.name}”`}
          >
            <Save size={13} /> Cập nhật đơn “{applied.name}”
          </button>
        )}
        <button
          type="button"
          onClick={onRestore}
          title="Dựng lại bàn mapping đúng theo logic đã lưu của dự án này — dùng khi thao tác lỡ tay làm hỏng mối nối"
        >
          <RotateCcw size={13} /> Khôi phục
        </button>
        <button
          type="button"
          onClick={onReset}
          disabled={!changes}
          title="Bỏ mọi tuỳ chỉnh, quay về đúng mặc định của Ti-MAT"
        >
          <Undo2 size={13} /> Về mặc định
        </button>
        <button
          type="button"
          onClick={() => setNaming((v) => !v)}
          disabled={!changes}
          title={applied
            ? `Tạo một đơn **mới**. Chỉ sửa đơn “${applied.name}” thì bấm Cập nhật đơn.`
            : 'Đóng gói mapping đang dùng thành một đơn để áp cho dự án khác'}
        >
          <BookmarkPlus size={13} /> Lưu thành đơn mới
        </button>
        {onExportExcel && (
          <button type="button" onClick={() => onExportExcel(null, appliedName || '')} title="Xuất mapping đang dùng ra Excel: mỗi dòng một mối nối, tô màu theo nhóm nguồn và cột form">
            <Download size={13} /> Xuất Excel
          </button>
        )}
        {onImportExcel && (
          <>
            <button type="button" onClick={() => fileRef.current?.click()} title="Nhập đơn mapping từ file Excel đã xuất (sửa cột Dùng / Quy tắc / Tham số trong Excel)">
              <Upload size={13} /> Nhập Excel
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx,.xlsm,.xls"
              hidden
              onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) onImportExcel(file); }}
            />
          </>
        )}
      </div>

      {naming && (
        <div className="rules-name">
          <input
            autoFocus
            value={name}
            placeholder="Tên đơn mới — ví dụ: MAT chuẩn PMTK"
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Enter') save(); if (event.key === 'Escape') setNaming(false); }}
          />
          <button type="button" className="primary-action" onClick={save} disabled={busy || !name.trim()}>
            <Check size={13} /> Lưu
          </button>
          <small>Trùng tên một đơn đã có thì đơn ấy bị ghi đè.</small>
        </div>
      )}

      {!!presets?.length && (
        <ul className="rules-list">
          {presets.map((preset) => {
            const isApplied = preset.name === appliedName;
            return (
              <li key={preset.id} className={isApplied ? 'is-applied' : ''}>
                <div>
                  {renaming?.id === preset.id
                    ? (
                      <input
                        className="rules-rename"
                        autoFocus
                        value={renaming.name}
                        onChange={(event) => setRenaming({ id: preset.id, name: event.target.value })}
                        onBlur={commitRename}
                        onKeyDown={(event) => { if (event.key === 'Enter') commitRename(); if (event.key === 'Escape') setRenaming(null); }}
                      />
                    )
                    : <strong>{preset.name}</strong>}
                  <small>
                    {ruleCount(preset.rules)} thay đổi
                    {preset.fromProject ? ` · từ dự án ${preset.fromProject}` : ''}
                    {preset.updatedAt ? ` · sửa ${new Date(preset.updatedAt).toLocaleDateString('vi-VN')}` : ''}
                    {formKey && (preset.uses || {})[formKey] ? ` · đã áp ${preset.uses[formKey]} lần cho form này` : ''}
                  </small>
                  {isApplied && <em className="rules-live">Dự án này đang theo</em>}
                  {formKey && preset.defaultFor?.[formKey] && <em className="rules-default">Mặc định cho form {formLabel || 'này'}</em>}
                  {preset.id === suggested && <em className="rules-suggest">Gợi ý cho form này</em>}
                </div>
                {changes > 0 && (
                  <button
                    type="button"
                    onClick={() => overwrite(preset)}
                    disabled={busy}
                    title={`Ghi đè đơn “${preset.name}” bằng mapping đang dùng trên bàn`}
                  >
                    <Save size={13} /> Ghi đè
                  </button>
                )}
                {onDuplicatePreset && (
                  <button
                    type="button"
                    onClick={() => onDuplicatePreset(preset)}
                    title="Tạo một bản sao để thử hướng khác, không động vào đơn đang chạy"
                  >
                    <Copy size={13} />
                  </button>
                )}
                {onToggleDefault && formKey && (
                  <button
                    type="button"
                    className={preset.defaultFor?.[formKey] ? 'is-default' : ''}
                    onClick={() => onToggleDefault(preset)}
                    title={preset.defaultFor?.[formKey]
                      ? 'Bỏ mặc định: dự án mới sẽ theo logic mặc định của Ti-MAT'
                      : `Đặt làm mặc định cho loại form này (${formLabel || 'form đang nạp'}): dự án mới nạp form cùng loại sẽ tự áp đơn`}
                  >
                    <Star size={13} /> {preset.defaultFor?.[formKey] ? 'Mặc định' : 'Đặt mặc định'}
                  </button>
                )}
                {onRenamePreset && (
                  <button type="button" onClick={() => setRenaming({ id: preset.id, name: preset.name })} title="Đổi tên đơn">
                    <PenLine size={13} />
                  </button>
                )}
                {onExportExcel && (
                  <button type="button" onClick={() => onExportExcel(preset, preset.name)} title="Xuất đơn này ra Excel (áp trên form đang mở)">
                    <Download size={13} />
                  </button>
                )}
                <button type="button" onClick={() => onApplyPreset(preset)} title="Áp đơn này vào dự án đang mở">
                  Áp đơn
                </button>
                <button
                  type="button"
                  className="rules-drop"
                  onClick={() => onDeletePreset(preset)}
                  title="Xoá đơn khỏi danh sách"
                >
                  <Trash2 size={13} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
