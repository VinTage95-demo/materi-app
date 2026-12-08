import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowDownToLine, ArrowUpCircle, Check, FolderOpen, History, RotateCcw, X,
} from 'lucide-react';

/*
 * Cập nhật app, nhìn thấy được ngay trong app.
 *
 * Trước đây việc này chỉ là một hộp thoại của hệ điều hành hiện lên vài tiếng
 * một lần: không biết app đang tìm bản mới ở đâu, không biết đang chạy bản nào,
 * và bản mới tải về đúng thư mục rồi vẫn phải tự chạy installer bằng tay.
 *
 * Nên chỗ này nói đủ ba điều: **đang chạy bản nào**, **tìm ở thư mục nào**, và
 * **có gì mới**. Kèm hai việc mà một bản cập nhật hỏng đòi hỏi: quay về bản cũ,
 * và lấy lại store của trước lúc cập nhật.
 *
 * Chạy trong trình duyệt lúc phát triển thì không có route `/api/update/*`;
 * component tự ẩn, không bày ra một nút không bấm được.
 */

const fmtBytes = (n) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.round((n || 0) / 1024)} KB`);
const fmtTime = (iso) => (iso ? new Date(iso).toLocaleString('vi-VN') : '—');

export function useUpdateStatus() {
  const [status, setStatus] = useState(null);
  const [available, setAvailable] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch('/api/update/status');
      if (!res.ok) { setAvailable(false); return; }
      setStatus(await res.json());
      setAvailable(true);
    } catch {
      setAvailable(false);
    }
  }, []);

  useEffect(() => {
    refresh();
    /*
     * Quét lại khi cửa sổ được chú ý tới, chứ không chỉ theo đồng hồ: người
     * dùng vừa tải bản mới về xong thì việc đầu tiên họ làm là quay lại app,
     * và đúng lúc ấy phải thấy ngay.
     */
    const onFocus = () => refresh();
    window.addEventListener('focus', onFocus);
    const timer = setInterval(refresh, 60000);
    return () => { window.removeEventListener('focus', onFocus); clearInterval(timer); };
  }, [refresh]);

  return { status, available, refresh };
}

export default function UpdatePanel({ status, refresh, onClose }) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');

  if (!status) return null;

  const call = async (action, params, label) => {
    setBusy(label); setError(''); setNote('');
    try {
      const query = new URLSearchParams(params || {}).toString();
      const res = await fetch(`/api/update/${action}${query ? `?${query}` : ''}`, { method: 'POST' });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || `Lỗi ${res.status}`);
      setNote(body.folder ? `Đã mở ${body.folder}` : 'Xong.');
      await refresh();
      return body;
    } catch (err) {
      setError(err.message || String(err));
      return null;
    } finally {
      setBusy('');
    }
  };

  const update = status.update;
  const older = (status.builds || []).filter((b) => b.version !== status.current && (!update || b.version !== update.version));

  return (
    <section className="update-panel no-fix">
      <header className="update-head">
        <div>
          <strong>Cập nhật Ti-MAT</strong>
          <small>Đang chạy bản {status.current}</small>
        </div>
        <button type="button" onClick={onClose} title="Đóng"><X size={15} /></button>
      </header>

      <div className="update-where">
        <span>Thư mục cập nhật</span>
        <code>{status.folder || 'chưa có thư mục nào tồn tại'}</code>
        <button type="button" onClick={() => call('reveal', null, 'reveal')} disabled={!!busy}>
          <FolderOpen size={13} /> Mở
        </button>
      </div>
      {!status.folder && (
        <p className="update-hint">
          Tải bản cài <code>Ti-MAT Setup &lt;phiên bản&gt;.exe</code> vào một trong các thư mục sau, app sẽ tự thấy:
          {' '}{(status.searched || []).map((s) => s.folder).join('  ·  ')}
        </p>
      )}

      {update ? (
        <div className="update-found">
          <div className="update-found-head">
            <ArrowUpCircle size={16} />
            <strong>Có bản {update.version}</strong>
            <span>{fmtBytes(update.size)} · {update.released || fmtTime(update.modifiedAt)}</span>
          </div>
          {!!update.notes?.length && (
            <ul className="update-notes">
              {update.notes.map((line, index) => <li key={index}>{line}</li>)}
            </ul>
          )}
          <button
            className="primary-action"
            type="button"
            disabled={!!busy}
            onClick={() => call('apply', { version: update.version }, 'apply')}
          >
            <ArrowDownToLine size={15} /> {busy === 'apply' ? 'Đang chuẩn bị…' : `Cập nhật lên ${update.version}`}
          </button>
          <p className="update-hint">
            Store dữ liệu được chụp lại trước khi cài. File nguồn đã tải lên không bị đụng tới — không bản cập nhật nào ghi vào đó.
          </p>
        </div>
      ) : (
        <p className="update-ok"><Check size={14} /> Đang là bản mới nhất trong thư mục cập nhật.</p>
      )}

      {!!older.length && (
        <details className="update-block">
          <summary><History size={13} /> Bản cũ còn giữ ({older.length})</summary>
          <ul className="update-list">
            {older.map((build) => (
              <li key={build.fileName}>
                <div>
                  <strong>{build.version}</strong>
                  <small>
                    {build.fileName} · {fmtBytes(build.size)}
                    {build.valid === false && ' · file không phải bản cài hợp lệ, tải lại'}
                  </small>
                </div>
                <button
                  type="button"
                  disabled={!!busy || build.valid === false}
                  onClick={() => call('rollback', { version: build.version }, `rollback-${build.version}`)}
                >
                  <RotateCcw size={13} /> Quay lại bản này
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}

      {!!status.backups?.length && (
        <details className="update-block">
          <summary><History size={13} /> Bản lưu dữ liệu ({status.backups.length})</summary>
          <ul className="update-list">
            {status.backups.map((backup) => (
              <li key={backup.id}>
                <div>
                  <strong>{backup.version || '—'}</strong>
                  <small>{fmtTime(backup.at)} · {(backup.files || []).length} file · {fmtBytes(backup.bytes)}</small>
                </div>
                <button
                  type="button"
                  disabled={!!busy}
                  onClick={() => call('restore', { id: backup.id }, `restore-${backup.id}`)}
                  title="Ghi đè store hiện tại bằng bản lưu này. Bản hiện tại được chụp lại trước."
                >
                  <RotateCcw size={13} /> Khôi phục
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}

      {!!status.history?.length && (
        <details className="update-block">
          <summary><History size={13} /> Nhật ký phiên bản</summary>
          <ul className="update-log">
            {status.history.slice(0, 20).map((entry, index) => (
              <li key={`${entry.at}-${index}`}>
                <span className={`update-tag ${entry.action}`}>{entry.action}</span>
                {entry.from && entry.to ? `${entry.from} → ${entry.to}` : entry.backup || ''}
                <small>{fmtTime(entry.at)}</small>
              </li>
            ))}
          </ul>
        </details>
      )}

      {error && <p className="update-error">{error}</p>}
      {note && !error && <p className="update-ok"><Check size={14} /> {note}</p>}
    </section>
  );
}
