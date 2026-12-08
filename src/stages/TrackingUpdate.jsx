import React, { useMemo, useState } from 'react';
import { AlertTriangle, Check, RefreshCw, X } from 'lucide-react';
import { resolveTrackingUpdate } from '../trackingUpdate.js';

/*
 * Nạp bản Tracking mới của cùng dự án: xem trước rồi mới áp.
 *
 * Cùng nhịp với Syncs: **đọc và bày ra** trước, **áp** sau. Chưa bấm Áp thì
 * chưa có gì được upload và cấu hình dự án chưa đổi một chữ — Huỷ là như chưa
 * từng chọn file.
 *
 * Cái gì là máy đoán (cột đổi tên, cột thay cho vai trò bị mất) thì chặn nút Áp
 * cho tới khi người dùng chọn. Ô sửa tay mà file mới cũng đổi thì giữ bản sửa
 * tay (quyết định 12/09) nhưng liệt kê ra, muốn thì chọn lấy giá trị file.
 */

const MAX_ROWS = 40;

export default function TrackingUpdate({ update, onApply, onCancel, onReplace }) {
  const [renames, setRenames] = useState({});
  const [guesses, setGuesses] = useState({});
  const [takeFile, setTakeFile] = useState(() => new Set());
  const [busy, setBusy] = useState(false);
  const plan = update?.plan || null;

  const result = useMemo(
    () => (plan ? resolveTrackingUpdate(plan, { renames, guesses, takeFile }) : null),
    [plan, renames, guesses, takeFile],
  );

  const head = (
    <header className="sync-pmtk-head">
      <div>
        <strong><RefreshCw size={15} /> Cập nhật Tracking</strong>
        <small>
          {update.oldName} → <b>{update.file.name}</b>. Cấu hình vùng, mapping, đơn mapping và ô sửa tay được giữ và
          tra lại theo tiêu đề; chưa bấm Áp thì chưa có gì thay đổi.
        </small>
      </div>
    </header>
  );

  if (update.status === 'loading') {
    return <section className="sync-pmtk tracking-update">{head}<p className="sync-pmtk-progress">Đang đọc hai bản và so tiêu đề…</p></section>;
  }

  if (update.status === 'error' || !result) {
    return (
      <section className="sync-pmtk tracking-update">
        {head}
        <p className="sync-pmtk-error"><AlertTriangle size={14} /> Không so được hai bản: {update.error}</p>
        <div className="sync-pmtk-actions">
          <button type="button" className="secondary-action" onClick={onCancel}><X size={14} /> Huỷ</button>
          <button type="button" className="secondary-action" onClick={onReplace}>Nạp như Tracking khác (bỏ cấu hình cũ)</button>
        </div>
      </section>
    );
  }

  const { report, pending } = result;
  const { records, edits, columns, lostRoles } = report;
  const blocking = pending.renames.length + pending.guesses.length;

  /*
   * Chữ và ảnh tách riêng. Đổi sang CSV là mọi mã mất ảnh cùng lúc — bày từng
   * dòng "1 ảnh → 0 ảnh" thì trăm dòng ấy che mất đúng thay đổi chữ cần đọc.
   * Nên ảnh gom thành một câu nói rõ, bảng chỉ còn thay đổi chữ.
   */
  const isImage = (d) => d.path.endsWith('.images');
  const textChanged = records.changed.filter((c) => c.diffs.some((d) => !isImage(d)));
  const imageDiffs = records.changed.flatMap((c) => c.diffs.filter(isImage));
  const imagesBefore = imageDiffs.reduce((sum, d) => sum + (parseInt(d.before, 10) || 0), 0);
  const imagesAfter = imageDiffs.reduce((sum, d) => sum + (parseInt(d.after, 10) || 0), 0);
  const imageCodes = records.changed.filter((c) => c.diffs.some(isImage)).length;
  const diffs = textChanged.flatMap((c) => c.diffs.filter((d) => !isImage(d)).map((d) => ({ ...d, code: c.code, id: `${c.key}|${d.path}` })));
  const choose = (setter, key, value) => setter((prev) => ({ ...prev, [key]: value }));
  const hardLost = lostRoles.filter((l) => !l.guess || guesses[l.role] === false);

  async function apply() {
    setBusy(true);
    try { await onApply({ renames, guesses, takeFile }); } finally { setBusy(false); }
  }

  return (
    <section className="sync-pmtk tracking-update" data-fix-context="Input - cap nhat Tracking" data-fix-kind="sync">
      {head}

      {plan.looksDifferent && (
        <p className="sync-pmtk-error">
          <AlertTriangle size={14} /> Chỉ {plan.headerMatch.matched}/{plan.headerMatch.of} tiêu đề cũ còn trong file mới —
          nhiều khả năng đây là một Tracking khác. Nếu đúng vậy, chọn “Nạp như Tracking khác”.
        </p>
      )}

      {imagesBefore !== imagesAfter && (
        <p className={imagesAfter < imagesBefore ? 'sync-pmtk-error' : 'sync-pmtk-more'}>
          <AlertTriangle size={14} /> Ảnh trong Tracking: {imagesBefore} → {imagesAfter} ở {imageCodes} mã
          {imagesAfter < imagesBefore && /\.(csv|tsv|tab|xls|xlsb)$/i.test(update.file.name)
            ? ` — định dạng ${update.file.name.split('.').pop().toUpperCase()} không mang ảnh, hồ sơ xuất sẽ thiếu các ảnh này.`
            : '.'}
        </p>
      )}

      <div className="sync-pmtk-plan">
        <div className="sync-pmtk-stats">
          <span><b>{textChanged.length}</b> mã đổi chữ</span>
          <span><b>{records.same + records.changed.length - textChanged.length}</b> mã giữ nguyên chữ</span>
          {records.arrived.length > 0 && <span><b>{records.arrived.length}</b> mã mới</span>}
          {records.gone.length > 0 && <span className="is-warn"><b>{records.gone.length}</b> mã không còn trong file mới</span>}
          <span><b>{columns.kept}</b> cột ghép được theo tiêu đề</span>
          {columns.added.length > 0 && <span><b>{columns.added.length}</b> cột mới (vào hàng chờ)</span>}
          {columns.removed.length > 0 && <span className="is-warn"><b>{columns.removed.length}</b> cột không còn</span>}
          <span><b>{edits.kept}</b> ô sửa tay giữ lại</span>
        </div>

        {(blocking > 0 || plan.renames.length > 0 || lostRoles.length > 0) && (
          <ul className="sync-pmtk-decisions">
            {plan.renames.map((r) => {
              const choice = renames[r.from];
              return (
                <li key={`rn-${r.from}`} className={choice === undefined ? '' : 'is-done'}>
                  {choice === undefined ? <AlertTriangle size={14} /> : <Check size={14} />}
                  <span>Tiêu đề “{r.fromLabel}” không còn, chỗ đó có “{r.toLabel}” — Ti-MAT đoán là cùng một cột đổi tên.</span>
                  <button type="button" className={choice === true ? 'is-picked' : ''} onClick={() => choose(setRenames, r.from, true)}>Cùng một cột</button>
                  <button type="button" className={choice === false ? 'is-picked' : ''} onClick={() => choose(setRenames, r.from, false)}>Hai cột khác nhau</button>
                </li>
              );
            })}
            {lostRoles.filter((l) => l.guess).map((l) => {
              const choice = guesses[l.role];
              return (
                <li key={`gs-${l.role}`} className={choice === undefined ? '' : 'is-done'}>
                  {choice === undefined ? <AlertTriangle size={14} /> : <Check size={14} />}
                  <span>{l.label} mất cột “{l.header}”. Ti-MAT đoán cột “{l.guess.label}”.</span>
                  <button type="button" className={choice === true ? 'is-picked' : ''} onClick={() => choose(setGuesses, l.role, true)}>Dùng cột này</button>
                  <button type="button" className={choice === false ? 'is-picked' : ''} onClick={() => choose(setGuesses, l.role, false)}>Để trống</button>
                </li>
              );
            })}
            {hardLost.map((l) => (
              <li key={`lost-${l.role}`}>
                <AlertTriangle size={14} />
                <span>{l.label} mất cột “{l.header}” — để trống, vào hàng chờ; nối lại ở bàn mapping nếu cần.</span>
              </li>
            ))}
          </ul>
        )}

        {edits.conflicts.length > 0 && (
          <div className="tracking-update-block">
            <strong>{edits.conflicts.length} ô bạn đã sửa trong Ti-MAT mà file mới cũng đổi — đang giữ bản sửa tay</strong>
            <div className="table-wrap sync-pmtk-table">
              <table className="compare-table">
                <thead><tr><th>Mã</th><th>Cột</th><th>Bản sửa tay</th><th>File mới</th><th>Lấy file mới</th></tr></thead>
                <tbody>
                  {edits.conflicts.map((c) => (
                    <tr key={c.key}>
                      <td>{c.code}</td>
                      <td>{c.header}</td>
                      <td className="is-before">{c.edit || <em>trống</em>}</td>
                      <td className="is-after">{c.fileAfter || <em>trống</em>}</td>
                      <td>
                        <input
                          type="checkbox"
                          checked={takeFile.has(c.key)}
                          onChange={() => setTakeFile((prev) => {
                            const next = new Set(prev);
                            if (next.has(c.key)) next.delete(c.key); else next.add(c.key);
                            return next;
                          })}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {edits.lost.length > 0 && (
          <p className="sync-pmtk-block">
            {edits.lost.length} ô sửa tay không còn chỗ trong file mới ({edits.lost.slice(0, 5).map((l) => `${l.code} · ${l.header}`).join('; ')}
            {edits.lost.length > 5 ? '…' : ''}) — được lưu lại trong cấu hình dự án, không mất im.
          </p>
        )}

        {(columns.added.length > 0 || columns.removed.length > 0) && (
          <p className="sync-pmtk-more">
            {columns.added.length > 0 && <>Cột mới: {columns.added.map((a) => `“${a.label}”`).join(', ')}. </>}
            {columns.removed.length > 0 && <>Cột không còn: {columns.removed.map((a) => `“${a.label}”`).join(', ')}.</>}
          </p>
        )}

        {diffs.length > 0 && (
          <div className="table-wrap sync-pmtk-table">
            <table className="compare-table">
              <thead><tr><th>Mã</th><th>Trường</th><th>Đang có</th><th>File mới</th></tr></thead>
              <tbody>
                {diffs.slice(0, MAX_ROWS).map((d) => (
                  <tr key={d.id}>
                    <td>{d.code}</td>
                    <td>{d.label}</td>
                    <td className="is-before">{d.before || <em>trống</em>}</td>
                    <td className="is-after">{d.after || <em>trống</em>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {diffs.length > MAX_ROWS && <p className="sync-pmtk-more">Còn {diffs.length - MAX_ROWS} thay đổi nữa, không liệt kê hết ở đây.</p>}
          </div>
        )}
        {(records.arrived.length > 0 || records.gone.length > 0) && (
          <p className="sync-pmtk-more">
            {records.arrived.length > 0 && <>Mã mới: {records.arrived.slice(0, 12).join(', ')}{records.arrived.length > 12 ? '…' : ''}. </>}
            {records.gone.length > 0 && <>Không còn: {records.gone.slice(0, 12).join(', ')}{records.gone.length > 12 ? '…' : ''} — ghi chú, đánh giá của các mã này vẫn được giữ trong dự án.</>}
          </p>
        )}

        <div className="sync-pmtk-actions">
          <button type="button" className="primary-action" onClick={apply} disabled={blocking > 0 || busy}>
            {busy ? 'Đang lưu…' : 'Áp bản mới'}
          </button>
          <button type="button" className="secondary-action" onClick={onCancel} disabled={busy}><X size={14} /> Huỷ</button>
          <button type="button" className="secondary-action" onClick={onReplace} disabled={busy}>Nạp như Tracking khác (bỏ cấu hình cũ)</button>
          {blocking > 0 && <span className="sync-pmtk-block">Còn {blocking} điểm Ti-MAT đoán, cần bạn chọn trước khi áp.</span>}
        </div>
      </div>
    </section>
  );
}
