import React, { useEffect, useMemo, useRef, useState } from 'react';
import ResizeBar from '../ResizeBar.jsx';
import {
  AlertTriangle, ArrowUpRight, CheckCircle2, CircleDashed, Eye, EyeOff, FolderTree,
  LayoutGrid, Pencil, PenLine, RefreshCw, RotateCcw, Save,
} from 'lucide-react';
import { fetchFile } from '../store.js';
import { readWorkbook, releaseWorkbook, isReadableWorkbook } from '../xlsx.js';
import { formRows, verdictFor, buildAnswer, sectionName } from '../matForm.js';
import { requirementOf, specRowFor } from '../matEvaluation.js';
import { knowledgeContext } from '../knowledgeAdvice.js';

/* Dòng đầu của một ô, cắt ngắn — đủ để nhận ra Tracking đang ghi gì mà không vỡ bảng. */
const firstLine = (text, limit) => {
  const line = String(text || '').split(/\r?\n/)[0].trim();
  return line.length > limit ? `${line.slice(0, limit)}…` : line;
};
import { normalize } from '../tracking.js';
import { Thumbs } from './Tracking.jsx';
import ImageEditor from './ImageEditor.jsx';

/*
 * Form stage.
 *
 * The MAT form is where the two sides meet: for every question the owner asks,
 * put the contract requirement next to what the contractor submitted, and say
 * whether they answer each other.
 *
 * The verdict is deliberately conservative. Ti-MAT can see that a field is
 * empty, and it can see how much wording the two sides share, but it cannot
 * judge technical equivalence — so it never prints "đạt". It prints what it
 * observed and leaves the decision with the reviewer.
 */

const verdictIcon = {
  missing: AlertTriangle,
  diverge: AlertTriangle,
  review: CheckCircle2,
  extra: CircleDashed,
  none: CircleDashed,
};

export default function FormStage({
  project,
  records,
  knowledge = null,
  graphValues = {},
  hidden = [],
  onHidden,
  specCropCodes = [],
  specOff = false,
  onUploadImage,
  onSetImages,
  specTexts,
  specFields = {},
  specRows = {},
  formEdits = {},
  selectedKey,
  onSelectKey,
  onJumpToTracking,
  onSaveOverride,
  onClearOverride,
  evaluations = {},
  onSaveEvaluation,
  rowEvalOf = null,
  editCount = 0,
  comparisonMode = 'contract-proposal',
  comparisonModes = [],
  onComparisonMode,
}) {
  const [formInfo, setFormInfo] = useState({ status: 'idle', sheets: [], error: '' });
  const [viewMode, setViewMode] = useState('tree');
  const [needle, setNeedle] = useState('');
  const [closed, setClosed] = useState(() => new Set());
  const [editing, setEditing] = useState(null);
  const [draft, setDraft] = useState('');
  const treeRef = useRef(null);

  const formFile = project?.sources.form?.[0] || null;
  const formName = formFile?.storedName || formFile?.name;

  // Read the project's own form so the stage reports the real target, not an assumed one.
  useEffect(() => {
    let cancelled = false;
    if (!formFile) { setFormInfo({ status: 'none', sheets: [], error: '' }); return undefined; }
    if (!formFile.storedName) { setFormInfo({ status: 'not-stored', sheets: [], error: '' }); return undefined; }
    if (!isReadableWorkbook(formName)) { setFormInfo({ status: 'unsupported', sheets: [], error: '' }); return undefined; }

    setFormInfo({ status: 'loading', sheets: [], error: '' });
    fetchFile(project.id, 'form', formName)
      .then((buffer) => readWorkbook(buffer, formName))
      .then((workbook) => {
        // Only the sheet names are needed here; free the picture URLs right away.
        const sheets = workbook.sheets.map((item) => ({ name: item.name, rows: item.rows.length }));
        releaseWorkbook(workbook);
        if (cancelled) return;
        setFormInfo({ status: 'ready', sheets, error: '' });
      })
      .catch((error) => {
        if (cancelled) return;
        setFormInfo({ status: 'error', sheets: [], error: error.message });
      });
    return () => { cancelled = true; };
  }, [project?.id, formName]);

  useEffect(() => {
    if (!records.length) return;
    if (!records.some((record) => record.key === selectedKey)) onSelectKey(records[0].key);
  }, [records, selectedKey]);

  const record = records.find((item) => item.key === selectedKey) || null;
  const specText = record ? specTexts[record.key]?.text || '' : '';
  const recordSpecFields = record ? specFields[record.key] || {} : {};
  const specRow = record ? specRowFor(record, specRows) : null;

  /*
   * Ẩn một vật liệu = **không xuất sheet của nó**.
   *
   * Chỉ một công tắc, và nó có đúng một nghĩa. Tách "ẩn khỏi màn hình" với
   * "loại khỏi file xuất" thành hai thứ nghe thì linh hoạt, nhưng rồi sẽ có
   * người tắt cái này mà tưởng đã tắt cái kia — và sai lệch ấy chỉ lộ ra sau
   * khi hồ sơ đã gửi đi.
   *
   * Lưu theo **mã vật liệu**, không theo vị trí dòng: nạp Tracking bản mới thì
   * lựa chọn vẫn bám đúng vật liệu, và mã nào biến mất thì được nêu tên chứ
   * không âm thầm bỏ đi.
   */
  const hiddenSet = useMemo(() => new Set(hidden), [hidden]);
  const setHidden = (next) => onHidden?.([...next]);

  /*
   * Danh mục bên trái: gom nhóm thật, đếm đúng, và lọc được.
   *
   * Ba lỗi cũ ở đây đều thuộc loại im lặng. Chế độ "Cây" đọc `item.group` —
   * trường không tồn tại — nên mọi vật liệu đều hiện là "MAT" và cái cây chẳng
   * phân nhóm gì; nhóm thật nằm ở `section`. Số "cần đọc" được tính lại cho cả
   * 70 mã sau **mỗi** lần gõ phím, và tính **không** qua bàn mapping, nên nó
   * nói khác với chính bảng ngay bên cạnh.
   */
  const catalogue = useMemo(() => records.map((item, index) => {
    const text = specTexts[item.key]?.text || '';
    const fields = specFields[item.key] || {};
    const specRow = specRowFor(item, specRows);
    const wiredFor = graphValues[item.key] || {};
    const open = formRows.filter((row) => {
      const wired = wiredFor[row.key] || {};
      const requirement = requirementOf(row, item, { specText: text, specFields: fields, specRow, wired }).text;
      const { tracking, spec } = buildAnswer(row, item, text, fields, specRow);
      const answer = wired.answer ?? tracking;
      return ['missing', 'diverge'].includes(verdictFor(row, requirement, answer, spec).level);
    }).length;
    /*
     * "Chưa có dữ liệu" nghĩa là **cả hai bên đều trống ở mọi dòng**, không
     * phải thiếu vài dòng. Nới lỏng hơn thì nút tắt nhanh sẽ tắt mất những mã
     * chỉ điền được một nửa — mà nửa ấy thường là nửa quan trọng.
     */
    const empty = !Object.values(item.contract || {}).some((v) => String(v || '').trim())
      && !Object.values(item.proposal || {}).some((v) => String(v || '').trim());
    return {
      ...item,
      sheetNo: index + 1,
      open,
      empty,
      hidden: hiddenSet.has(item.code || item.key),
      edits: Object.keys(formEdits[item.key] || {}).length,
    };
  }), [records, specTexts, specFields, specRows, formEdits, graphValues, hiddenSet]);

  const groups = useMemo(() => {
    /*
     * Tìm theo **từng từ**, không phải cả chuỗi.
     *
     * "gl01 kinh" và "kinh gl01" phải ra cùng một kết quả; ghép cả chuỗi rồi
     * `includes` thì thứ tự gõ quyết định tìm được hay không, mà không ai gõ
     * đúng thứ tự trong file. `normalize` đã bỏ dấu nên gõ không dấu vẫn ra.
     */
    const words = normalize(needle).split(/\s+/).filter(Boolean);
    const hits = words.length
      ? catalogue.filter((item) => {
        const hay = normalize([item.code, item.item, item.section, item.location].filter(Boolean).join(' '));
        return words.every((word) => hay.includes(word));
      })
      : catalogue;
    if (viewMode === 'sheet') return hits.length ? [{ name: 'Sheet form', items: hits }] : [];
    const byGroup = new Map();
    hits.forEach((item) => {
      const name = sectionName(item.section) || 'Chưa xếp nhóm';
      if (!byGroup.has(name)) byGroup.set(name, []);
      byGroup.get(name).push(item);
    });
    /*
     * Trạng thái con mắt của nhóm có **ba** giá trị, không phải hai.
     *
     * Nhóm đang hiện nhưng bên trong có ba mã đã tắt là chuyện thường xảy ra
     * nhất, và cũng là chuyện dễ nhìn nhầm nhất: cái mắt mở trông như "cả nhóm
     * sẽ được xuất". Nên trạng thái lẫn được đánh dấu riêng, kèm số đếm
     * "5/8" ngay cạnh tên nhóm.
     */
    return [...byGroup.entries()].map(([name, items]) => {
      const off = items.filter((item) => item.hidden).length;
      return {
        name,
        items,
        off,
        state: off === 0 ? 'on' : off === items.length ? 'off' : 'mixed',
      };
    });
  }, [catalogue, needle, viewMode]);

  const cropSet = useMemo(() => new Set(specCropCodes), [specCropCodes]);
  const offCount = catalogue.filter((item) => item.hidden).length;
  const activeComparison = comparisonModes.find((item) => item.key === comparisonMode);

  /*
   * Mã đã tắt nhưng không còn trong Tracking.
   *
   * Nạp Tracking bản mới là chuyện thường; mã bị bỏ đi cũng vậy. Im lặng dọn
   * chúng khỏi danh sách tắt thì lần sau nạp lại đúng mã ấy nó sẽ tự bật lên mà
   * không ai biết. Nêu tên ra, để người dùng tự quyết.
   */
  const orphanHidden = useMemo(() => {
    const live = new Set(catalogue.map((item) => item.code || item.key));
    return [...hiddenSet].filter((code) => !live.has(code));
  }, [hiddenSet, catalogue]);

  const shown = groups.reduce((sum, group) => sum + group.items.length, 0);

  const answers = useMemo(() => {
    if (!record) return [];
    /* Tri thức Ti-Vi của nhóm vật liệu mã này — soi số đệ trình với quy cách thông dụng (2.0.04). */
    let nen = null;
    try { nen = knowledgeContext(record, knowledge); } catch { nen = null; }
    const tivi = nen?.ma && nen.specs?.length ? { specs: nen.specs, group: `${nen.ma} · ${nen.ten || ''}`.trim() } : null;
    return formRows.map((row) => {
      /*
       * Cùng thứ tự nguồn với bộ xuất file: dựng sẵn < bàn mapping < sửa tay.
       *
       * Màn hình và file phải nói cùng một chuyện. Nếu chỉ file nghe theo bàn
       * mapping thì người duyệt xem trên màn hình rồi mở file ra thấy nội dung
       * khác — không biết bên nào đúng, và sai lệch ấy chỉ lộ ra sau khi hồ sơ
       * đã gửi đi.
       */
      const wired = graphValues[record.key]?.[row.key] || {};
      const override = formEdits[record.key]?.[row.key] || {};
      /*
       * Đề bài đi qua đúng hàm mà bộ xuất dùng (`requirementOf`): Spec gốc là
       * đề bài, Tracking là bản chép lại — màn hình phải nói y như file.
       */
      const need = requirementOf(row, record, { specText, specFields: recordSpecFields, specRow, override, wired });
      const requirement = need.auto;
      const { tracking, spec, combined } = buildAnswer(row, record, specText, recordSpecFields, specRow);
      const wiredAnswer = wired.answer ?? combined;
      const requirementText = need.text;
      const answerText = override.answer ?? wiredAnswer;
      const trackingText = override.answer ?? wired.answer ?? tracking;
      const requirementImages = row.contractImages?.(record) || [];
      const answerImages = row.proposalImages?.(record) || [];
      return {
        ...row,
        requirement: requirementText,
        answer: answerText,
        originalRequirement: requirement,
        originalAnswer: wiredAnswer,
        edited: override.requirement !== undefined || override.answer !== undefined,
        specPart: spec,
        requirementFrom: need.from,
        specOverride: need.specOverride,
        trackingRequirement: need.tracking,
        requirementImages,
        answerImages,
        // A picture is content: an image row with drawings on both sides is answered.
        // The spec crop is passed separately so it can never raise the match score.
        verdict: verdictFor(
          row,
          requirementText || (requirementImages.length ? `[${requirementImages.length} ảnh]` : ''),
          trackingText || (answerImages.length ? `[${answerImages.length} ảnh]` : ''),
          spec,
          { tivi },
        ),
      };
    });
  }, [record, specText, recordSpecFields, specRow, formEdits, graphValues, knowledge]);

  if (!records.length) {
    return <div className="empty-state"><p>Chưa có dữ liệu nền. Hoàn tất mapping ở tab Tracking trước.</p></div>;
  }

  const blockers = answers.filter((row) => ['missing', 'diverge'].includes(row.verdict.level)).length;
  const editedRows = record ? Object.keys(formEdits[record.key] || {}).length : 0;

  function startEdit(row, field) {
    setEditing({ rowKey: row.key, field });
    setDraft(field === 'requirement' ? row.requirement : row.answer);
  }

  function saveEdit() {
    if (!record || !editing) return;
    onSaveOverride?.(record.key, editing.rowKey, { [editing.field]: draft });
    setEditing(null);
    setDraft('');
  }

  function resetRow(rowKey) {
    if (!record) return;
    onClearOverride?.(record.key, rowKey);
    if (editing?.rowKey === rowKey) {
      setEditing(null);
      setDraft('');
    }
  }

  const renderEditableCell = (row, field) => {
    const isEditing = editing?.rowKey === row.key && editing?.field === field;
    const value = field === 'requirement' ? row.requirement : row.answer;
    const hasImages = field === 'requirement' ? row.requirementImages?.length > 0 : row.answerImages?.length > 0;
    const images = field === 'requirement' ? row.requirementImages : row.answerImages;
    /* Ô đề bài đang đọc theo Spec gốc mà Tracking ghi khác → nói ra, đúng chỗ, như file xuất tô cam. */
    const fromSpec = field === 'requirement' && String(row.requirementFrom || '').startsWith('spec');
    const classes = [
      'editable-cell',
      row.edited ? 'changed' : '',
      fromSpec && row.specOverride ? 'from-spec-override' : fromSpec ? 'from-spec' : '',
    ].filter(Boolean).join(' ');
    return (
      <div className={classes}>
        {fromSpec && (
          <div className="spec-source-note">
            <b>Spec gốc</b>
            {row.specOverride
              ? <> — Tracking ghi khác: “{firstLine(row.trackingRequirement, 80)}”</>
              : ' — trùng với Tracking'}
          </div>
        )}
        {/*
          * Dòng ảnh sửa được ngay trong preview.
          *
          * Preview là nơi người duyệt đối chiếu hai bên và thấy thiếu ảnh; sửa
          * tại chỗ là một bước, còn quay về Tracking rồi trở lại là ba.
          */}
        {row.key === 'image' && onSetImages && record ? (
          <ImageEditor
            images={images || []}
            label={field === 'requirement' ? 'ảnh đề bài' : 'ảnh đệ trình'}
            onUpload={onUploadImage}
            onChange={(list) => onSetImages(record.key, field === 'requirement' ? 'contract' : 'proposal', list)}
          />
        ) : (images?.length > 0 && <Thumbs images={images} />)}
        {isEditing ? (
          <div className="cell-edit-panel">
            <textarea value={draft} onChange={(event) => setDraft(event.target.value)} rows={5} autoFocus />
            <div className="cell-edit-actions">
              <button className="secondary-action" type="button" onClick={saveEdit}><Save size={14} /> Lưu</button>
              <button className="secondary-action" type="button" onClick={() => setEditing(null)}>Đóng</button>
            </div>
          </div>
        ) : (
          <>
            <div className="cell-read">
              {value || (hasImages ? null : <span className="subtle">—</span>)}
            </div>
            <div className="cell-tools no-fix">
              {row.edited && <span className="form-edit-badge">Edited</span>}
              <button className="icon-button" type="button" title="Sửa nội dung ô" onClick={() => startEdit(row, field)}>
                <Pencil size={14} />
              </button>
              {row.edited && (
                <button className="icon-button" type="button" title="Khôi phục dữ liệu gốc" onClick={() => resetRow(row.key)}>
                  <RotateCcw size={14} />
                </button>
              )}
            </div>
          </>
        )}
      </div>
    );
  };

  return (
    <div data-fix-context="Form - doi chieu" data-fix-kind="module">
      <div className="extract-toolbar" data-fix-context="Form - chon vat lieu" data-fix-kind="form">
        <div className="field no-fix">
          <label htmlFor="form-material">Vật liệu</label>
          <select id="form-material" value={selectedKey || ''} onChange={(event) => onSelectKey(event.target.value)}>
            {records.map((item) => (
              <option key={item.key} value={item.key}>
                {item.code || item.key} — {item.item.split('\n')[0].slice(0, 44)}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label>Form đích</label>
          <span className="subtle">
            {{
              none: 'Chưa nạp Form',
              'not-stored': 'Form chưa lưu trên server',
              unsupported: `${formFile?.name} — chưa đọc được`,
              loading: 'Đang đọc form...',
              error: `Lỗi đọc form: ${formInfo.error}`,
              ready: `${formFile?.name} · ${formInfo.sheets.map((s) => s.name).join(', ')}`,
              idle: '',
            }[formInfo.status]}
          </span>
        </div>
        {comparisonModes.length > 0 && (
          <div className="field no-fix">
            <label htmlFor="form-comparison-mode">So sánh</label>
            <select
              id="form-comparison-mode"
              value={comparisonMode}
              onChange={(event) => onComparisonMode?.(event.target.value)}
            >
              {comparisonModes.map((mode) => <option key={mode.key} value={mode.key}>{mode.label}</option>)}
            </select>
            {activeComparison?.threeWay && (
              <small className="subtle">Đang giữ form 2 vế; nhóm thứ ba dùng để kiểm soát luồng trước khi mở rộng form.</small>
            )}
          </div>
        )}
        <div className="field">
          <label>Cần đọc kỹ</label>
          <span className="subtle">{blockers}/{answers.length} dòng lệch hoặc thiếu · spec crop {specText ? 'đã có' : 'chưa có'}</span>
        </div>
        <div className="field no-fix">
          <label>Nguồn</label>
          <button className="secondary-action" type="button" onClick={onJumpToTracking} disabled={!record}>
            <ArrowUpRight size={15} /> Xem dòng này trong Tracking
          </button>
        </div>
        <div className="field no-fix">
          <label>Kiểu xem</label>
          <div className="segmented-control">
            <button type="button" className={viewMode === 'tree' ? 'active' : ''} onClick={() => setViewMode('tree')}>
              <FolderTree size={14} /> Cây
            </button>
            <button type="button" className={viewMode === 'sheet' ? 'active' : ''} onClick={() => setViewMode('sheet')}>
              <LayoutGrid size={14} /> Sheet
            </button>
          </div>
        </div>
      </div>

      <EvaluationBox
        record={record}
        value={evaluations[record?.key] || ''}
        onSave={onSaveEvaluation}
        rowMode={!!rowEvalOf}
      />

      <p className="sync-note" data-fix-context="Form - dong bo tu Tracking" data-fix-kind="sync">
        <RefreshCw size={14} />
        Preview dựng từ Tracking và spec đã xác nhận; người duyệt có thể sửa trực tiếp từng ô trước khi xuất MAT.
        {editCount > 0 && <strong> Đang áp {editCount} ô đã sửa.</strong>}
        {editedRows > 0 && <strong> Form này có {editedRows} dòng đã hiệu chỉnh.</strong>}
      </p>

      {/*
        * Bảng đối chiếu lên trên, danh mục xuống dưới.
        *
        * Hai cột cạnh nhau nghe hợp lý nhưng bảng đối chiếu là thứ người
        * duyệt đọc lâu nhất, mà cột trái bóp nó lại còn hơn nửa màn hình.
        * Danh mục thì chỉ dùng để nhảy sang mã khác — nó xứng đáng nằm dưới,
        * cao vừa đủ và tự cuộn, thay vì tràn ra đè lên bảng.
        */}
      <div className={`form-browser ${viewMode}`} data-fix-context="Form - bang doi chieu" data-fix-kind="preview">
        <div className="table-wrap form-table">
          <table className="compare-table">
            <thead>
              <tr>
                <th>Mục</th>
                <th>Đề bài (chủ đầu tư)</th>
                <th>Đệ trình (nhà thầu)</th>
                <th>Đánh giá</th>
              </tr>
            </thead>
            <tbody>
              {answers.map((row) => {
                const Icon = verdictIcon[row.verdict.level];
                return (
                  <tr key={row.key} data-fix-context={`Form - ${row.label}`} data-fix-kind="form-row" data-fix-field={row.key}>
                    <th className="wrap">{row.label}</th>
                    <td className="wrap">{renderEditableCell(row, 'requirement')}</td>
                    <td className="wrap">{renderEditableCell(row, 'answer')}</td>
                    <td className="wrap">
                      <span className={`verdict ${row.verdict.level}`}><Icon size={13} /> {row.verdict.label}</span>
                      <small>{row.verdict.note}</small>
                      {row.verdict.tivi && <small className={`verdict-tivi${row.verdict.tiviInList ? ' is-ok' : ' is-warn'}`}>{row.verdict.tivi}</small>}
                      {rowEvalOf && record && rowEvalOf.get(`${record.key}|${row.key}`) && (() => {
                        const r = rowEvalOf.get(`${record.key}|${row.key}`);
                        const state = { auto: 'tự áp', confirmed: 'đã xác nhận', pending: 'chờ xác nhận — chữ đỏ', open: 'chưa có mẫu câu — chữ đỏ', stale: 'Tracking đổi — xác nhận lại' }[r.state] || r.state;
                        return <div className={`row-eval-cell is-${r.state}`}><b>Xuất ({state}):</b><br />{r.text}</div>;
                      })()}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <aside className="form-tree no-fix" aria-label="Danh sách mã vật liệu" ref={treeRef}>
          <div className="form-tree-head">
            <strong>{viewMode === 'tree' ? 'Cây vật liệu' : 'Sheet form'}</strong>
            <small>{shown}/{records.length} mã</small>
          </div>
          {/*
            * Ô tìm kiếm, vì 70 mã thì cuộn tìm là việc không ai muốn làm hai lần.
            * Tìm cả theo mã, theo tên vật liệu và theo tên nhóm.
            */}
          <div className="form-tree-tools">
            {/*
              * Gõ tới đâu gợi ý tới đó, và gợi ý là **mã thật đang có**.
              *
              * Bảy mươi mã thì không ai nhớ hết chữ cuối; gõ "gl0" mà phải tự
              * đoán tiếp là quay lại đúng cái việc cuộn tay. Danh sách gợi ý
              * dựng từ chính danh mục nên không bao giờ trỏ vào mã không tồn tại.
              */}
            <input
              className="form-tree-search"
              type="search"
              list="form-tree-codes"
              value={needle}
              placeholder="Tìm mã, tên vật liệu, nhóm…"
              onChange={(event) => setNeedle(event.target.value)}
            />
            <datalist id="form-tree-codes">
              {catalogue.map((item) => (
                <option key={item.key} value={item.code || item.key}>
                  {[item.item, sectionName(item.section)].filter(Boolean).join(' · ').slice(0, 70)}
                </option>
              ))}
            </datalist>
            {onHidden && (
              <div className="form-tree-quick">
                {/*
                  * Hai nút tắt nhanh cho đúng hai ca hay gặp. Chúng chỉ **thêm**
                  * vào danh sách tắt, không bật lại gì — bấm nhầm thì không mất
                  * những lựa chọn đã cân nhắc trước đó.
                  */}
                <button
                  type="button"
                  onClick={() => setHidden(new Set([...hiddenSet, ...catalogue.filter((i) => i.empty).map((i) => i.code || i.key)]))}
                  disabled={!catalogue.some((i) => i.empty && !i.hidden)}
                  title="Cả hai bên đều trống ở mọi dòng"
                >
                  Tắt {catalogue.filter((i) => i.empty && !i.hidden).length} mã chưa có dữ liệu
                </button>
                <button
                  type="button"
                  onClick={() => setHidden(new Set([...hiddenSet, ...catalogue.filter((i) => !cropSet.has(i.code)).map((i) => i.code || i.key)]))}
                  disabled={!specCropCodes.length || !catalogue.some((i) => !cropSet.has(i.code) && !i.hidden)}
                  title={specCropCodes.length ? 'Không tìm thấy mã này trong spec gốc' : 'Chưa đọc spec gốc ở tab Spec'}
                >
                  {/* Chưa đọc spec gốc thì "70 mã thiếu" là con số vô nghĩa, không phải phát hiện. */}
                  {specCropCodes.length
                    ? `Tắt ${catalogue.filter((i) => !cropSet.has(i.code) && !i.hidden).length} mã thiếu spec gốc`
                    : specOff ? 'Không so sánh spec gốc' : 'Chưa đọc spec gốc'}
                </button>
                <button type="button" onClick={() => setHidden(new Set())} disabled={!hiddenSet.size}>
                  Bật lại tất cả
                </button>
              </div>
            )}
          </div>
          {/*
            * Đếm ngay tại chỗ, không để người dùng phải tự cộng.
            * Tắt bao nhiêu, còn xuất bao nhiêu — nói thành câu.
            */}
          {onHidden && (offCount > 0 || orphanHidden.length > 0) && (
            <p className="form-tree-summary">
              {offCount > 0 && (
                <span>
                  <strong>{records.length - offCount}/{records.length}</strong> sheet sẽ được xuất
                  {' · '}{offCount} mã đang tắt
                </span>
              )}
              {orphanHidden.length > 0 && (
                <span className="is-warn">
                  {orphanHidden.length} mã đã tắt không còn trong Tracking: {orphanHidden.join(', ')}
                </span>
              )}
            </p>
          )}

          <div className="form-tree-list">
            {groups.map((group) => (
              <React.Fragment key={group.name}>
                {viewMode === 'tree' && (
                  <div className="form-tree-group">
                    <button
                      type="button"
                      className="form-tree-group-name"
                      onClick={() => setClosed((prev) => {
                        const next = new Set(prev);
                        if (next.has(group.name)) next.delete(group.name); else next.add(group.name);
                        return next;
                      })}
                    >
                      <span>{closed.has(group.name) ? '▸' : '▾'}</span>
                      <strong>{group.name}</strong>
                      <small>
                        {group.off ? `${group.items.length - group.off}/${group.items.length}` : group.items.length}
                      </small>
                    </button>
                    {onHidden && (
                      <button
                        type="button"
                        className={`form-eye is-${group.state}`}
                        title={group.state === 'off'
                          ? `Bật lại cả nhóm ${group.name}`
                          : `Tắt cả nhóm ${group.name} — ${group.items.length} sheet sẽ không được xuất`}
                        onClick={() => {
                          const next = new Set(hiddenSet);
                          const keys = group.items.map((i) => i.code || i.key);
                          if (group.state === 'off') keys.forEach((k) => next.delete(k));
                          else keys.forEach((k) => next.add(k));
                          setHidden(next);
                        }}
                      >
                        {group.state === 'off' ? <EyeOff size={14} /> : <Eye size={14} />}
                        {group.state === 'mixed' && <i className="form-eye-mixed" />}
                      </button>
                    )}
                  </div>
                )}
                {(viewMode === 'sheet' || !closed.has(group.name)) && group.items.map((item) => (
                  <div key={item.key} className={`form-tree-row${item.hidden ? ' is-off' : ''}`}>
                  <button
                    type="button"
                    className={`form-tree-item${item.key === selectedKey ? ' active' : ''}`}
                    onClick={() => onSelectKey(item.key)}
                    title={item.item || item.code}
                  >
                    <span>{viewMode === 'sheet' ? `Sheet ${item.sheetNo}` : item.item || '—'}</span>
                    <strong>{item.code || item.key}</strong>
                    <small className={item.edits ? 'is-edit' : item.open ? 'is-open' : 'is-done'}>
                      {item.edits ? `${item.edits} ô đã sửa` : item.open ? `${item.open} cần đọc` : 'đủ hai bên'}
                    </small>
                  </button>
                  {onHidden && (
                    <button
                      type="button"
                      className={`form-eye is-${item.hidden ? 'off' : 'on'}`}
                      title={item.hidden ? 'Bật lại — sheet này sẽ được xuất' : 'Tắt — sheet này sẽ không được xuất'}
                      onClick={() => {
                        const next = new Set(hiddenSet);
                        const key = item.code || item.key;
                        if (next.has(key)) next.delete(key); else next.add(key);
                        setHidden(next);
                      }}
                    >
                      {item.hidden ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                  )}
                  </div>
                ))}
              </React.Fragment>
            ))}
            {!groups.length && <p className="form-tree-empty">Không có mã nào khớp “{needle}”.</p>}
          </div>
        </aside>
        <ResizeBar targetRef={treeRef} storageKey="timat-h-form-tree" min={220} label="Kéo để đổi chiều cao cây vật liệu" />
      </div>

      <p className="board-note">
        Ti-MAT chỉ báo trạng thái quan sát được: bên nào trống, hai bên trùng bao nhiêu từ khoá của đề bài. Nó không kết
        luận tương đương kỹ thuật và không tự ghi &quot;đạt&quot; — quyết định vẫn là của người duyệt. Việc ghi ngược
        kết quả vào file <code>.xlsx</code> sẽ dùng đúng các ô đã hiệu chỉnh trong preview này.
      </p>
    </div>
  );
}

/*
 * EVALUATION BY CONTRACTOR, in the contractor's own words.
 *
 * The reference form carries one sentence repeated down every answered row, so
 * that is what this writes. Ti-MAT deliberately offers no wording of its own:
 * the column speaks to the client on the contractor's behalf, and the machine
 * verdicts in the table below are a reviewer's aid, not something to hand over.
 */
/* Bilingual, like the reference form — the wording itself stays the user's. */
const EVALUATION_PLACEHOLDER = [
  'Ví dụ: Tuân thủ spec gốc, chỉ điều chỉnh bề mặt hoàn thiện từ Satin Honed thành Polished.',
  'Comply with the original specification; only revise the surface finish.',
].join('\n');

function EvaluationBox({ record, value, onSave, rowMode = false }) {
  const [draft, setDraft] = useState(value);
  const [dirty, setDirty] = useState(false);

  useEffect(() => { setDraft(value); setDirty(false); }, [value, record?.key]);
  if (!record) return null;

  const commit = () => {
    if (!dirty) return;
    onSave?.(record.key, draft);
    setDirty(false);
  };

  return (
    <section className="evaluation-box no-fix" data-fix-context="Form - danh gia nha thau" data-fix-kind="evaluation">
      <header>
        <PenLine size={14} />
        <strong>{rowMode ? 'Câu dự phòng' : 'Đánh giá của nhà thầu'} — {record.code || record.key}</strong>
        <small>
          {rowMode
            ? 'Đánh giá đang theo từng dòng: câu này chỉ ghi vào dòng lệch chưa có mẫu câu (chữ đỏ khi xuất)'
            : value ? 'Đã có, sẽ ghi xuống mọi dòng có nội dung' : 'Chưa nhập — cột Đánh giá trong file xuất sẽ là N/A'}
        </small>
      </header>
      <textarea
        value={draft}
        placeholder={EVALUATION_PLACEHOLDER}
        onChange={(event) => { setDraft(event.target.value); setDirty(true); }}
        onBlur={commit}
      />
      <div className="evaluation-actions">
        <button className="primary-action" type="button" onClick={commit} disabled={!dirty}>Lưu câu đánh giá</button>
        {value && (
          <button className="secondary-action" type="button" onClick={() => { setDraft(''); onSave?.(record.key, ''); }}>
            Xoá
          </button>
        )}
      </div>
    </section>
  );
}
