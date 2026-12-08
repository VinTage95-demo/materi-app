import React, { useRef, useState } from 'react';
import { AlertTriangle, ArrowLeftRight, Check, RefreshCw, Upload, X } from 'lucide-react';
import { readWorkbook, releaseWorkbook, imagesByCell, pickDataSheet, guessHeaderRow, sheetColumns } from '../xlsx.js';
import { uploadFile } from '../store.js';
import { readPmtkLayout, readPmtkRows, planPmtkSync, syncedValues } from '../pmtkSync.js';
import { normalize } from '../tracking.js';

/*
 * Tiêu đề của file vừa chọn trùng bao nhiêu phần tiêu đề Tracking đang dùng.
 *
 * Syncs có hai trường hợp (quyết định của user): (1) bản mới của **chính
 * Tracking gốc** — REV sau khi sửa trực tiếp trong file; (2) Tracking do PMTK
 * quản lý — chỉ đổ phần đệ trình. Trường hợp (1) trước đây chỉ đi được qua
 * Input; chọn nó ở đây thì Syncs báo "không tìm thấy cột Code và Thông tin kỹ
 * thuật" vì nó đi tìm tiêu đề PMTK. Giờ đọc tiêu đề trước để biết đang cầm file nào.
 */
function headerOverlap(workbook, trackingHeaders) {
  const sheet = pickDataSheet(workbook.sheets) || workbook.sheets[0];
  if (!sheet) return 0;
  const row = guessHeaderRow(sheet.rows);
  const fresh = new Set(sheetColumns(sheet.rows, row, sheet.images || []).map((c) => normalize(c.label)).filter(Boolean));
  const known = [...new Set(trackingHeaders.map((label) => normalize(label)).filter(Boolean))];
  return known.length ? known.filter((label) => fresh.has(label)).length / known.length : 0;
}

/*
 * Nút đồng bộ Tracking PMTK.
 *
 * Quy trình cố tình có hai nhịp: **đọc và bày ra** trước, **áp** sau. Một cú
 * bấm ghi đè thẳng 57 dòng là thứ không ai dám bấm lần thứ hai; xem trước sẽ
 * đổi gì thì bấm được.
 *
 * Mâu thuẫn không tự giải: mã trùng trong PMTK, hay PMTK để trống ô mà Tracking
 * đang có nội dung — cả hai đều được nêu tên và chặn cho tới khi người dùng
 * chọn. Đoán hộ ở đây là làm hỏng hồ sơ theo cách không truy ra được.
 */

export default function SyncPmtk({ project, records, sync, onApply, onClear, view, onView, trackingHeaders = [], onTrackingRevision }) {
  const inputRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [offer, setOffer] = useState(null);
  const [plan, setPlan] = useState(null);
  const [file, setFile] = useState('');
  const [progress, setProgress] = useState(null);
  const [accepted, setAccepted] = useState(() => new Set());

  async function read(picked) {
    if (!picked) return;
    setBusy(true);
    setError('');
    setOffer(null);
    setPlan(null);
    let workbook = null;
    try {
      /*
       * Đọc với ảnh **hoãn giải nén**.
       *
       * File PMTK là 81MB với 130 ảnh; giải nén hết ra blob mất hơn chín mươi
       * giây, mà việc ở đây chỉ dùng ảnh của đúng một cột — vài chục tấm. Vị
       * trí ảnh vẫn có đủ ngay, bytes thì lấy sau và chỉ lấy tấm cần.
       */
      setProgress({ stage: 'Đang mở file…' });
      workbook = await readWorkbook(await picked.arrayBuffer(), picked.name, { lazyImages: true });

      /* (1) Bản mới của chính Tracking gốc → đồng bộ REV: xem trước, giữ ô sửa tay, cập nhật cả đề bài. */
      const share = onTrackingRevision ? headerOverlap(workbook, trackingHeaders) : 0;
      if (onTrackingRevision && share >= 0.5) {
        onTrackingRevision(picked);
        return;
      }

      /* (2) Tracking PMTK → chỉ phần đệ trình. */
      const sheet = workbook.sheets.find((s) => /tracking/i.test(s.name)) || workbook.sheets[0];
      const layout = readPmtkLayout(sheet);
      if (!layout) {
        if (onTrackingRevision) setOffer({ file: picked, share });
        throw new Error(`${picked.name}: không có cột Code + Thông tin kỹ thuật của PMTK, và chỉ ${Math.round(share * 100)}% tiêu đề trùng Tracking đang dùng.`);
      }

      setProgress({ stage: 'Đang đọc dòng vật liệu…' });
      const parsed = readPmtkRows(sheet, layout, imagesByCell(sheet.images));

      /*
       * **Không giải nén ảnh ở bước xem trước.**
       *
       * Bản kế hoạch chỉ cần biết mỗi mã có bao nhiêu ảnh — con số ấy đọc được
       * từ vị trí ảnh, không cần bytes. Giải nén 47 tấm mất 61 giây trong khi
       * đọc cả workbook chỉ mất 6; trả giá ấy để hiện một bảng xem trước là bắt
       * người dùng đợi một phút cho thứ họ có thể chưa muốn áp.
       *
       * Bytes lấy sau, ở bước Áp, và chỉ cho những mã thật sự đổi.
       */
      const next = planPmtkSync(parsed, records);
      setPlan({ ...next, sheet: sheet.name, total: parsed.rows.length });
      setFile(picked.name);
      setAccepted(new Set());
    } catch (err) {
      setError(err.message || String(err));
    } finally {
      if (workbook) releaseWorkbook(workbook);
      setBusy(false);
    }
  }

  /*
   * Ảnh mẫu đã duyệt được **lưu vào kho file của dự án** trước khi áp.
   *
   * Blob của ảnh sống trong workbook vừa đọc, và workbook bị giải phóng ngay
   * sau đó — giữ tham chiếu là giữ một cái đã chết. Cấu hình dự án cũng không
   * phải chỗ để nhét vài chục tấm ảnh. Nên chúng thành file thật, và cấu hình
   * chỉ giữ tên.
   */
  async function saveImages() {
    /*
     * Dòng phương án lưu ảnh **y như mọi mã khác**.
     *
     * `SA-LM01a` là một vật liệu thật sự được đệ trình, chỉ khác là Tracking
     * tổng chưa có dòng cho nó. Bỏ ảnh của nó lại là để hồ sơ của phương án ra
     * trống đúng chỗ quan trọng nhất — tấm ảnh mẫu mang chữ ký duyệt.
     */
    const jobs = [
      ...plan.changes.map((change) => ({
        code: change.code,
        images: change.diffs.find((d) => d.to === 'images')?.images || [],
      })),
      ...plan.variants.map(({ entry }) => ({ code: entry.code, images: entry.images || [] })),
    ].filter((job) => job.images.length);

    const refs = {};
    let saved = 0;
    for (const job of jobs) {
      const list = [];
      for (let i = 0; i < job.images.length; i += 1) {
        const picture = job.images[i];
        /* Giải nén đúng lúc cần: ngay trước khi lưu tấm ấy xuống kho dự án. */
        if (!picture.blob && picture.load) {
          setProgress({ stage: `Đang lấy ảnh ${job.code}…`, done: saved });
          await picture.load();
        }
        if (!picture.blob) continue;
        const name = `${job.code}-${i + 1}.${picture.ext || 'png'}`;
        const result = await uploadFile(project.id, 'pmtk', new File([picture.blob], name, { type: picture.blob.type }));
        if (result.ok) { list.push({ name, storedName: result.storedName, ext: picture.ext || 'png' }); saved += 1; }
      }
      if (list.length) refs[job.code] = list;
      setProgress({ done: saved });
    }
    return refs;
  }

  async function apply() {
    if (!plan) return;
    setBusy(true);
    let imageRefs = {};
    try {
      imageRefs = await saveImages();
    } catch (err) {
      setError(`Không lưu được ảnh mẫu: ${err.message}`);
    } finally {
      setBusy(false);
      setProgress(null);
    }
    onApply({
      at: new Date().toISOString(),
      file,
      sheet: plan.sheet,
      values: syncedValues(plan, { imageRefs }),
      /*
       * Phương án mang **đủ những gì PMTK ghi cho nó**, không phải mỗi hai cột.
       *
       * Trước đây chỉ chi tiết và nhà cung cấp đi theo, nên `SA-LM01a` xuất ra
       * thừa hưởng tên, vị trí và ảnh của mã gốc — tức là một hồ sơ nói sai về
       * chính phương án nó đang trình.
       */
      variants: plan.variants.map(({ entry, parent }) => ({
        code: entry.code,
        base: parent.code,
        details: entry.details,
        manufacturer: entry.supplier,
        supplierCode: entry.supplierCode,
        description: entry.description,
        finish: entry.finish,
        location: entry.location,
        note: entry.note,
        approval: entry.approval,
        images: imageRefs[entry.code] || [],
      })),
      report: {
        changed: plan.changes.length,
        images: Object.keys(imageRefs).length,
        variants: plan.variants.length,
        unmatched: plan.unmatched.map((e) => e.code),
        missing: plan.missing,
        decisions: plan.decisions.length,
      },
    });
    setPlan(null);
  }

  const blocking = plan ? plan.decisions.filter((d) => !accepted.has(d.code + d.kind)) : [];

  return (
    <section className="sync-pmtk" data-fix-context="Tracking - dong bo PMTK" data-fix-kind="sync">
      <header className="sync-pmtk-head">
        <div>
          <strong><RefreshCw size={15} /> Đồng bộ Tracking</strong>
          <small>
            Chọn <b>bản Tracking mới</b> (REV của chính file đang dùng) → cập nhật cả đề bài lẫn đệ trình, giữ ô sửa tay,
            xem trước rồi mới áp — không phải nạp lại ở Input. Chọn <b>file PMTK</b> → chỉ chép phần đệ trình mới nhất,
            cột đề bài giữ nguyên.
            {sync && ` Lần PMTK gần nhất: ${new Date(sync.at).toLocaleString('vi-VN')} — ${sync.file}.`}
          </small>
        </div>

        <input
          ref={inputRef}
          className="hidden-input"
          type="file"
          accept=".xlsm,.xlsx,.xls,.xlsb,.csv,.tsv"
          onChange={(event) => { read(event.target.files?.[0]); event.target.value = ''; }}
        />
        <button type="button" className="primary-action" onClick={() => inputRef.current?.click()} disabled={busy}>
          <Upload size={15} />
          {busy ? 'Đang đọc…' : sync ? 'Đồng bộ lại' : 'Syncs'}
        </button>
      </header>

      {busy && progress && (
        <p className="sync-pmtk-progress">
          {progress.stage || `Đang lưu ảnh mẫu đã duyệt… ${progress.done} tấm`}
        </p>
      )}
      {error && <p className="sync-pmtk-error"><AlertTriangle size={14} /> {error}</p>}
      {offer && (
        <p className="sync-offer">
          Nếu đây là bản mới của Tracking gốc (đổi nhiều tiêu đề):
          <button type="button" className="secondary-action" onClick={() => { const f = offer.file; setOffer(null); setError(''); onTrackingRevision(f); }}>
            Xem như bản Tracking mới
          </button>
        </p>
      )}

      {/*
        * Hai trạng thái chạy song song, và nút chuyển nói rõ đang xem cái nào.
        * Bản xuất luôn lấy trạng thái xanh dương — ghi ngay ở đây để không ai
        * phải đoán rằng "đang xem" cũng là "sẽ xuất".
        */}
      {sync && (
        <div className="sync-pmtk-state">
          <div className="segmented-control">
            <button type="button" className={view === 'proposal' ? 'active' : ''} onClick={() => onView('proposal')}>
              Đệ trình gốc
            </button>
            <button type="button" className={view === 'synced' ? 'active' : ''} onClick={() => onView('synced')}>
              Đã đồng bộ
            </button>
            <button type="button" className={view === 'compare' ? 'active' : ''} onClick={() => onView('compare')}>
              <ArrowLeftRight size={13} /> So sánh
            </button>
          </div>
          <span className="sync-pmtk-note">
            {Object.keys(sync.values || {}).length} mã đã đồng bộ
            {sync.report?.images ? ` · ${sync.report.images} mã có ảnh mẫu đã duyệt` : ''}
            {sync.variants?.length ? ` · ${sync.variants.length} dòng phương án` : ''}
            {' · '}bản xuất luôn dùng trạng thái <b>Đã đồng bộ</b>
          </span>
          <button type="button" className="sync-pmtk-drop" onClick={onClear}>Bỏ đồng bộ</button>
        </div>
      )}

      {plan && (
        <div className="sync-pmtk-plan">
          <div className="sync-pmtk-stats">
            <span><b>{plan.changes.length}</b> mã sẽ đổi</span>
            <span><b>{plan.variants.length}</b> dòng phương án sẽ thêm</span>
            <span><b>{plan.untouched.length}</b> mã không đổi</span>
            {plan.unmatched.length > 0 && <span className="is-warn"><b>{plan.unmatched.length}</b> mã PMTK không có trong Tracking</span>}
            {plan.missing.length > 0 && <span className="is-warn"><b>{plan.missing.length}</b> mã Tracking không có trong PMTK</span>}
          </div>

          {plan.decisions.length > 0 && (
            <ul className="sync-pmtk-decisions">
              {plan.decisions.map((d) => {
                const id = d.code + d.kind;
                const done = accepted.has(id);
                return (
                  <li key={id} className={done ? 'is-done' : ''}>
                    {done ? <Check size={14} /> : <AlertTriangle size={14} />}
                    <span>{d.text}</span>
                    <button
                      type="button"
                      onClick={() => setAccepted((prev) => {
                        const next = new Set(prev);
                        if (next.has(id)) next.delete(id); else next.add(id);
                        return next;
                      })}
                    >
                      {done ? 'Bỏ xác nhận' : 'Tôi đã xem, vẫn áp'}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {plan.changes.length > 0 && (
            <div className="table-wrap sync-pmtk-table">
              <table className="compare-table">
                <thead>
                  <tr><th>Mã</th><th>Trường</th><th>Đang có</th><th>PMTK</th></tr>
                </thead>
                <tbody>
                  {plan.changes.slice(0, 40).flatMap((change) => change.diffs.map((diff) => (
                    <tr key={change.code + diff.key}>
                      <td>{change.code}</td>
                      <td>{diff.label}</td>
                      <td className="is-before">{diff.before || <em>trống</em>}</td>
                      <td className={diff.cleared ? 'is-cleared' : 'is-after'}>
                        {diff.after || <em>PMTK để trống — giữ giá trị cũ</em>}
                      </td>
                    </tr>
                  )))}
                </tbody>
              </table>
              {plan.changes.length > 40 && (
                <p className="sync-pmtk-more">Còn {plan.changes.length - 40} mã nữa, không liệt kê hết ở đây.</p>
              )}
            </div>
          )}

          <div className="sync-pmtk-actions">
            <button type="button" className="primary-action" onClick={apply} disabled={blocking.length > 0}>
              Áp {plan.changes.length} thay đổi
            </button>
            <button type="button" className="secondary-action" onClick={() => setPlan(null)}><X size={14} /> Huỷ</button>
            {blocking.length > 0 && (
              <span className="sync-pmtk-block">
                Còn {blocking.length} điểm cần bạn quyết trước khi áp.
              </span>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
