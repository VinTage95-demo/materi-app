import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FileText, ScanLine, X } from 'lucide-react';
import { scanSpecSources, specFileKind, trackingSpecSpan } from '../specScan.js';
import { fetchFile } from '../store.js';

/*
 * Spec gốc.
 *
 * Tab này thay hẳn cho OCR crop tay. Lý do: OCR đọc spec ra chữ, mà chữ thì đã
 * có trong Tracking rồi — thứ Tracking **không** có là những gì người ta viết
 * thêm lên bản spec trong lúc triển khai: gạch đỏ, ghi chú "Đã đổi", vùng bôi
 * vàng, dấu Update, ảnh minh hoạ. Đó mới là cái người duyệt cần nhìn khi đối
 * chiếu bản đệ trình với đề bài gốc.
 *
 * Nên ở đây không trích chữ. Nó tìm mã vật liệu trong spec gốc, cắt **nguyên
 * hàng** của mã ấy theo đúng đường kẻ bảng, rồi đặt vào ô A20 của sheet tương
 * ứng — khung "PHƯƠNG ÁN THEO HỢP ĐỒNG" trong form MAT.
 */

/**
 * Công tắc "So sánh với Spec gốc". Nói rõ bật thì làm gì, tắt thì bỏ gì —
 * không để người dùng đoán một nút gạt có đổi chữ trong hồ sơ hay không.
 */
export function SpecCompareSwitch({ on, slotForm = false, onChange }) {
  return (
    <div className={`spec-compare ${on ? 'is-on' : ''}`}>
      <label>
        <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} />
        <strong>So sánh với Spec gốc</strong>
      </label>
      <small>
        {!on && 'Đang tắt: bỏ qua bước này — không cắt spec, không đối chiếu, không cảnh báo. Hồ sơ lấy theo Tracking.'}
        {on && slotForm && 'Đang bật: cắt hàng của mã trong spec gốc và đối chiếu với Tracking. Ô lệch giá trị chỉ đổi màu để cảnh báo — Ti-MAT không sửa chữ nào.'}
        {on && !slotForm && 'Đang bật: cắt hàng của mã trong spec gốc, đặt ảnh vào ô A20 và đối chiếu. Với form MAT, ô đề bài lấy theo Spec gốc và tô cam khi khác Tracking (quyết định 26/09).'}
      </small>
    </div>
  );
}

const KIND_LABEL = {
  pdf: 'PDF', excel: 'Excel', image: 'Ảnh', word: 'Word', other: 'Chưa hỗ trợ',
};

export default function SpecSource({ project, records, crops, onCrops, onJumpToInput, slotForm = false }) {
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState('');
  const [zoom, setZoom] = useState(null);
  const ran = useRef('');

  /*
   * Mọi file spec đều được quét, không riêng PDF.
   *
   * Spec của một dự án hiếm khi nằm gọn trong một file: có bản tổng PDF, có
   * bảng Excel của nhà cung cấp, có ảnh chụp rời đặt tên theo mã. Bắt người
   * dùng gộp lại thành một file trước khi Ti-MAT chịu đọc là đẩy việc sang cho
   * họ, mà việc ấy máy làm được.
   */
  const sources = useMemo(() => {
    const spec = (project?.sources?.spec || [])
      .filter((f) => f.storedName)
      .map((file) => ({ ...file, kindKey: 'spec', sourceLabel: 'Spec upload' }));
    if (spec.length) return spec;
    return (project?.sources?.tracking || [])
      .filter((f) => f.storedName)
      .map((file) => ({
        ...file,
        kindKey: 'tracking',
        sourceLabel: 'Tracking fallback',
        only: trackingSpecSpan(project?.extract),
        displayName: file.displayName || file.name,
      }));
  }, [project?.sources?.spec, project?.sources?.tracking, project?.extract?.sheet, project?.extract?.mapping]);
  const usingTrackingFallback = !!sources.length && sources.every((file) => file.kindKey === 'tracking');
  /* Ô gom nhiều mã không tách: tìm từng mã của ô, không tìm cả chuỗi ô. */
  const codes = useMemo(() => [...new Set(records.flatMap((r) => (r.codeGroup?.length > 1 && !r.split ? r.codeGroup : [r.code])).filter(Boolean))], [records]);

  const stamp = `${project?.id}|${sources.map((f) => `${f.storedName}${f.only ? `@${f.only.sheet}!${f.only.label}` : ''}`).join('|')}|${codes.length}`;

  async function run() {
    if (!sources.length) return;
    setBusy(true);
    setError('');
    setProgress({ done: 0, total: sources.length, name: '' });
    try {
      const files = [];
      for (const file of sources) {
        files.push({
          /*
           * `name` phải là tên **có đuôi file**, không phải nhãn hiển thị.
           *
           * Ảnh spec được đặt `displayName` là mã vật liệu cho gọn — không có
           * `.png` ở cuối. Dò định dạng theo nhãn ấy thì cả 20 ảnh đều rơi vào
           * "chưa hỗ trợ", mà nhìn màn hình lại tưởng Ti-MAT không đọc nổi
           * chúng.
           */
          name: file.storedName || file.name,
          label: file.displayName || file.name || file.storedName,
          buffer: await fetchFile(project.id, file.kindKey || 'spec', file.storedName),
          only: file.only || null,
        });
      }
      const result = await scanSpecSources(files, {
        codes,
        onProgress: (done, total, name, kind, page) => setProgress({ done, total, name, page }),
      });
      onCrops(result);
    } catch (err) {
      setError(err.message || String(err));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  /* Chạy một lần khi mở tab, để không phải bấm mới thấy gì. */
  useEffect(() => {
    if (!sources.length || !codes.length || busy) return;
    if (ran.current === stamp) return;
    ran.current = stamp;
    run();
  }, [stamp, sources.length, codes.length]);

  if (!sources.length) {
    return (
      <div className="empty-state">
        <p>
          Chưa có file Spec và cũng chưa có Tracking để crop fallback.
          {' '}Nạp Tracking ở bước Input; nếu có bản spec gốc riêng thì nạp thêm để ưu tiên nguồn đó.
        </p>
        {onJumpToInput && <button type="button" className="ghost-button" onClick={onJumpToInput}>Về Input</button>}
      </div>
    );
  }

  const found = crops ? Object.keys(crops.crops || {}) : [];
  const missing = crops?.missing || [];

  return (
    <div className="spec-source">
      <header className="spec-source-head">
        <div>
          <h3><FileText size={16} /> {sources.length} file {usingTrackingFallback ? 'Tracking' : 'spec'}</h3>
          {slotForm ? (
            <p>
              Đếm cột của bảng spec để biết đâu là cột Code/Mã — số thứ tự, mã sản phẩm trong Details hay mã nhắc
              trong Comments đều bị bỏ qua. Mỗi mã một ảnh, đặt tên theo mã; một hàng gom nhiều mã thì mỗi mã một ảnh
              cùng hàng ấy. Form master không có ô ảnh nên ảnh cắt <b>không xuất</b>: chữ trong hàng spec được đối
              chiếu với Tracking, lệch thì ô tương ứng tô cảnh báo khi xuất.
            </p>
          ) : (
            <p>
              {usingTrackingFallback
                ? 'Chưa có Spec upload riêng, Ti-MAT đang crop từ chính Tracking đã nạp. '
                : 'Có Spec upload riêng nên Ti-MAT ưu tiên nguồn này. '}
              Tìm mã vật liệu trong từng file, cắt nguyên dòng của mã đó, rồi đặt vào ô A20 —
              khung “Phương án theo hợp đồng” của sheet tương ứng.
              {' '}PDF cắt theo đường kẻ bảng, Excel dựng lại dòng theo độ rộng cột. Ảnh rời không dùng nữa —
              chúng không mang ghi chú trên bản gốc nên không đối chiếu được.
            </p>
          )}
        </div>
        <button type="button" className="primary-button" onClick={run} disabled={busy}>
          <ScanLine size={15} />
          {busy ? 'Đang đọc…' : crops ? 'Đọc lại' : 'Đọc spec gốc'}
        </button>
      </header>

      {busy && progress && (
        <div className="spec-source-progress">
          Đang đọc file {progress.done}/{progress.total}
          {progress.page ? ` · trang ${progress.page.page}/${progress.page.total}` : ''}
          {progress.name ? ` — ${progress.name}` : ''}
        </div>
      )}
      {error && <div className="spec-source-error">Không đọc được spec gốc: {error}</div>}

      {crops && (
        <>
          <div className="spec-source-stats">
            <span><b>{found.length}</b>/{codes.length} mã cắt được từ {crops.perFile?.length || 0} file {usingTrackingFallback ? 'Tracking' : 'spec gốc'}</span>
            {crops.ignored > 0 && (
              <span className="is-mute">{crops.ignored} ảnh rời bỏ qua — không cắt được theo mã</span>
            )}
            {missing.length > 0 && (
              <span className="is-warn">
                <b>{missing.length}</b> mã không có trong spec gốc
              </span>
            )}
            {crops.rows?.length > 0 && (
              <span className="is-mute">
                {crops.rows.length} hàng bảng đọc theo cột · {crops.rows.filter((r) => r.codes.length > 1).length} hàng gom nhiều mã
              </span>
            )}
          </div>

          {/* Mã ghi ở hai hàng spec: Ti-MAT không chọn hộ — ô đối chiếu của mã ấy sẽ tô cảnh báo. */}
          {crops.duplicates?.length > 0 && (
            <p className="spec-dup">
              Spec gốc ghi trùng {crops.duplicates.length} mã — Ti-MAT không tự chọn hàng nào, ô đối chiếu của các mã này
              sẽ tô cảnh báo: {crops.duplicates.map((d) => `${d.code} (${d.where.join(', ')})`).join(' · ')}
            </p>
          )}

          {/*
            * Mã thiếu được nêu tên, không gộp thành một con số.
            *
            * "12 mã không tìm thấy" thì không ai làm gì được với nó; biết đúng
            * mã nào thì mở spec ra kiểm được ngay, hoặc biết là spec gốc chưa
            * có vật liệu ấy.
            */}
          {/*
            * Từng file đóng góp bao nhiêu — nói ra, vì nạp mười file mà chỉ một
            * file có tác dụng thì đó là điều cần biết ngay, không phải sau khi
            * xuất hồ sơ.
            */}
          {crops.perFile?.length > 0 && (
            <ul className="spec-source-files">
              {crops.perFile.map((file) => (
                <li key={file.name} className={file.found ? '' : 'is-none'}>
                  <b>{file.found}</b>
                  <span>{file.name}</span>
                  <small>{KIND_LABEL[file.kind] || file.kind}{file.label ? ` · ${file.label}` : ''}</small>
                </li>
              ))}
            </ul>
          )}

          {crops.notes?.length > 0 && (
            <ul className="spec-source-notes">
              {crops.notes.map((note, at) => <li key={at}>{note}</li>)}
            </ul>
          )}

          {missing.length > 0 && (
            <details className="spec-source-missing">
              <summary>{missing.length} mã không tìm thấy trong spec gốc</summary>
              <p>{missing.join(' · ')}</p>
            </details>
          )}

          <ul className="spec-source-grid">
            {found.map((code) => {
              const crop = crops.crops[code];
              const row = (crops.rows || []).find((r) => r.codes.includes(code));
              const mates = row ? row.codes.filter((c) => c !== code) : [];
              return (
                <li key={code}>
                  <button type="button" onClick={() => setZoom(crop)}>
                    <img src={crop.url} alt={`Spec gốc ${code}`} loading="lazy" />
                    <span>
                      <strong>{code}</strong>
                      <small>
                        {code}.png · trang {crop.page}{row ? ` · hàng ${row.no}` : ''}
                        {mates.length ? ` · cùng hàng ${mates.join(', ')}` : ''}
                      </small>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {zoom && (
        <div className="spec-zoom" onMouseDown={(e) => { if (e.target === e.currentTarget) setZoom(null); }}>
          <div className="spec-zoom-inner">
            <header>
              <strong>{zoom.code}</strong>
              <small>
                {zoom.page}{zoom.file ? ` · ${zoom.file}` : ''}
                {zoom.box ? ` · ${Math.round(zoom.box.width)}×${Math.round(zoom.box.height)} px` : ''}
              </small>
              <button type="button" onClick={() => setZoom(null)}><X size={15} /></button>
            </header>
            <img src={zoom.url} alt={`Spec gốc ${zoom.code}`} />
          </div>
        </div>
      )}
    </div>
  );
}
