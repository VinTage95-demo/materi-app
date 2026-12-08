import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, Image as ImageIcon, Loader2 } from 'lucide-react';
import {
  ZONES, zoneFields, comparePairs, guessZones, zoneOfColumn,
  guessZoneMapping, recordGaps, recordStats, findBannerRow, hasSide, auditZoneMapping, normalizeZones,
  healZones, reviewGrouping, setZoneBound, toggleAgreementZone,
} from '../tracking.js';
import { guessHeaderRow, sheetColumns, imagesByCell, headerColours, bannersAbove } from '../xlsx.js';
import SheetGrid from './SheetGrid.jsx';
import Grouping from './Grouping.jsx';

/*
 * Tracking stage.
 *
 * Reads the Tracking sheet as three zones — common identity, the owner's
 * requirement ("đề bài"), and the contractor's submission ("đệ trình") — and
 * turns them into one record per material with a shared key, so the same
 * material can be reached later from the Spec and Form stages.
 */

/* Dùng chung một object: `|| {}` tạo object mới mỗi lần render và làm lưới vẽ lại toàn bộ. */
const KHONG_SUA = {};
const BO_CUC_RONG = { colWidths: {}, rowHeights: {} };

export default function TrackingStage({ workbook, sheet, config, updateConfig, records, recordsStamp = null, selectedKey, onSelectKey, syncCells = null, onDropSync = null, imageColumns = {}, onUploadImage, onSetImages, recordAtRow = null, extraRows = null, setNotice = null }) {

  const headerRow = config?.headerRow ?? guessHeaderRow(sheet.rows);
  const columns = useMemo(() => sheetColumns(sheet.rows, headerRow, sheet.images), [sheet, headerRow]);
  const zones = useMemo(() => {
    const guessed = guessZones(sheet.rows, headerRow, columns, headerColours(sheet, headerRow), bannersAbove(sheet, headerRow));
    return normalizeZones(healZones(config?.zones, columns, headerColours(sheet, headerRow)) || config?.zones || guessed, columns);
  }, [sheet, headerRow, columns, config?.zones]);
  const mapping = useMemo(() => {
    const base = config?.mapping || {};
    if (base.agreement && Object.keys(base.agreement).length) return base;
    const guessed = guessZoneMapping(columns, zones, sheet.rows, headerRow, { mapping: base, pinned: config?.mappingPinned || [] });
    return {
      common: base.common || guessed.common || {},
      contract: base.contract || guessed.contract || {},
      agreement: guessed.agreement || {},
      proposal: base.proposal || guessed.proposal || {},
      review: base.review || guessed.review || {},
    };
  }, [config?.mapping, columns, zones, sheet.rows, headerRow]);
  const bannerRow = findBannerRow(sheet.rows, headerRow);

  const stats = useMemo(() => recordStats(records), [records]);
  const mappingIssues = useMemo(() => auditZoneMapping(columns, zones, mapping), [columns, zones, mapping]);

  /*
   * Every picture in the sheet is accounted for: the ones tied to a material
   * row, and the ones that are not. Silently dropping the remainder would make
   * the sheet look fully read when it is not.
   */
  const imageAudit = useMemo(() => {
    const renderable = (sheet.images || []).filter((image) => image.renderable);
    const skipped = (sheet.images || []).length - renderable.length;
    const imageColumns = [mapping.contract?.imageRef, mapping.proposal?.image].filter((c) => c !== undefined);

    const offColumn = new Map();
    let inImageColumns = 0;
    renderable.forEach((image) => {
      if (imageColumns.includes(image.col)) inImageColumns += 1;
      else offColumn.set(image.col, (offColumn.get(image.col) || 0) + 1);
    });

    return {
      total: renderable.length,
      skipped,
      offColumn,
      offColumnCount: renderable.length - inImageColumns,
      offRowCount: Math.max(0, inImageColumns - stats.images),
    };
  }, [sheet, stats.images, mapping]);
  const [showDetail, setShowDetail] = useState(false);

  const layout = config?.layout?.[sheet.name] || BO_CUC_RONG;
  const edits = config?.edits?.[sheet.name] || KHONG_SUA;
  const editMeta = config?.editMeta?.[sheet.name] || KHONG_SUA;

  function updateLayout(patch) {
    updateConfig({
      layout: { ...(config?.layout || {}), [sheet.name]: { ...layout, ...patch } },
    });
  }

  /* A correction is stored per sheet and cell; clearing one restores the file value. */
  function editCell(row, col, value) {
    const original = (sheet.originalRows?.[row]?.[col] ?? '');
    const next = { ...edits };
    const nextMeta = { ...editMeta };
    const key = `${row}:${col}`;
    if (value === original) delete next[key];
    else next[key] = value;
    delete nextMeta[key];
    updateConfig({
      edits: { ...(config?.edits || {}), [sheet.name]: next },
      editMeta: { ...(config?.editMeta || {}), [sheet.name]: nextMeta },
    });
  }

  function resetCell(row, col) {
    const next = { ...edits };
    const nextMeta = { ...editMeta };
    delete next[`${row}:${col}`];
    delete nextMeta[`${row}:${col}`];
    updateConfig({
      edits: { ...(config?.edits || {}), [sheet.name]: next },
      editMeta: { ...(config?.editMeta || {}), [sheet.name]: nextMeta },
    });
  }

  const editCount = Object.keys(edits).length;

  const imageMap = useMemo(() => imagesByCell(sheet.images), [sheet]);
  const rowToRecord = useMemo(() => new Map(records.map((record) => [record.sourceRow, record])), [records]);
  const selected = records.find((record) => record.key === selectedKey) || null;
  const selectedRow = selected ? selected.sourceRow : null;

  const setSelectedRow = (rowIndex) => {
    onSelectKey(rowIndex === null ? null : rowToRecord.get(rowIndex)?.key || null);
  };

  /* Arriving from another tab: bring the chosen material's row into view. */
  useEffect(() => {
    if (selectedRow === null) return;
    document.querySelector(`[data-sheet-row="${selectedRow}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [selectedRow, sheet.name]);

  function reseed(patch) {
    const nextHeader = patch.headerRow ?? headerRow;
    const nextSheetRows = patch.sheetRows || sheet.rows;
    const nextColumns = sheetColumns(nextSheetRows, nextHeader, patch.images || sheet.images);
    const nextZones = patch.zones
      || guessZones(nextSheetRows, nextHeader, nextColumns, headerColours(sheet, nextHeader), bannersAbove(sheet, nextHeader));
    updateConfig({
      sheet: patch.sheet ?? sheet.name,
      headerRow: nextHeader,
      zones: nextZones,
      mapping: guessZoneMapping(nextColumns, nextZones, nextSheetRows, nextHeader, keepPins()),
    });
  }

  function changeSheet(name) {
    const next = workbook.sheets.find((item) => item.name === name);
    reseed({ sheet: name, headerRow: guessHeaderRow(next.rows), sheetRows: next.rows, images: next.images });
  }

  /*
   * Đổi ranh giới vùng rồi đoán lại mapping — nhưng **giữ mọi ô đã ghim**
   * (`keepPins`), nên kéo phạm vi không xoá việc người dùng đã gán tay.
   */
  function applyZones(next) {
    updateConfig({ zones: next, mapping: guessZoneMapping(columns, next, sheet.rows, headerRow, keepPins()) });
  }

  function setBound(zoneKey, edge, columnIndex) {
    applyZones(setZoneBound(zones, columns, zoneKey, edge, columnIndex));
  }

  function switchAgreement(on) {
    applyZones(toggleAgreementZone(zones, columns, on));
  }

  function setFieldColumn(zoneKey, fieldKey, value) {
    const zoneMap = { ...(mapping[zoneKey] || {}) };
    if (value === '') delete zoneMap[fieldKey];
    else zoneMap[fieldKey] = Number(value);
    updateConfig({ mapping: { ...mapping, [zoneKey]: zoneMap } });
  }

  /*
   * Ghim: những ô mapping người dùng đã tự chốt.
   *
   * Giữ trong `extract.mappingPinned` dưới dạng "vung.truong". Mọi lần đoán lại
   * (đổi ranh giới vùng, đổi sheet, nạp Tracking mới) đều đi qua `keepPins()`,
   * nên gán tay không bao giờ bị máy ghi đè — khác hẳn bản trước, nơi nhích một
   * ranh giới là mất sạch việc đã gán.
   */
  const pinned = config?.mappingPinned || [];
  const keepPins = () => ({ mapping, pinned });

  const groupingIssues = useMemo(() => reviewGrouping({
    columns, zones, mapping, pinned, rows: sheet.rows, headerRow,
  }), [columns, zones, mapping, pinned, sheet.rows, headerRow]);

  /* Gán một cột cho một trường rồi ghim; bỏ gán thì gỡ luôn ghim. */
  function assignColumn(columnIndex, nextKey, previousKey) {
    const nextMapping = { common: {}, contract: {}, agreement: {}, proposal: {}, review: {}, ...mapping };
    let nextPinned = pinned.slice();
    if (previousKey && previousKey !== nextKey) {
      const [zone, field] = previousKey.split('.');
      nextMapping[zone] = { ...(nextMapping[zone] || {}) };
      delete nextMapping[zone][field];
      nextPinned = nextPinned.filter((key) => key !== previousKey);
    }
    if (nextKey) {
      const [zone, field] = nextKey.split('.');
      nextMapping[zone] = { ...(nextMapping[zone] || {}), [field]: Number(columnIndex) };
      if (!nextPinned.includes(nextKey)) nextPinned.push(nextKey);
    }
    updateConfig({ mapping: nextMapping, mappingPinned: nextPinned });
  }

  /* Bỏ ghim mọi trường của một cột: từ lần sau máy được đoán lại ô ấy. */
  function unpinColumn(columnIndex) {
    const keys = [];
    ZONES.forEach((zone) => {
      Object.entries(mapping?.[zone.key] || {}).forEach(([field, index]) => {
        if (Number(index) === Number(columnIndex)) keys.push(`${zone.key}.${field}`);
      });
    });
    updateConfig({ mappingPinned: pinned.filter((key) => !keys.includes(key)) });
  }

  /* Một đề nghị của bước soát: gán đúng cột ấy rồi ghim. */
  function applyFix(fix) {
    if (!fix) return;
    assignColumn(fix.column, `${fix.zone}.${fix.field}`, null);
  }

  /*
   * Đoán lại phân nhóm theo tiêu đề cột, **giữ mọi ô đã ghim** (1.3.29).
   *
   * Mapping đã lưu thì không bao giờ tự đoán lại — đúng như thế, vì đoán lại
   * sau lưng người dùng là xoá việc họ đã gán. Nhưng khi Ti-MAT học thêm từ
   * khoá tiêu đề mới (hay khi nạp một Tracking đặt tên cột khác), dự án cũ
   * không có cách nào hưởng: dự án 8443 vì vậy để trống `proposal.details`
   * (cột "THÔNG TIN ĐỆ TRÌNH") và cả bên đệ trình của form ra N/A. Nay có một
   * nút để tự bấm, và nó nói rõ đã nhận thêm được mấy ô.
   */
  function reguessGrouping() {
    const next = guessZoneMapping(columns, zones, sheet.rows, headerRow, keepPins());
    const dem = (m) => ZONES.reduce((sum, zone) => sum + Object.keys(m?.[zone.key] || {}).length, 0);
    const them = dem(next) - dem(mapping);
    updateConfig({ mapping: next });
    setNotice?.(them > 0
      ? `Đã nhận lại phân nhóm theo tiêu đề: thêm ${them} ô có cột. Ô đã ghim giữ nguyên.`
      : 'Đã nhận lại phân nhóm theo tiêu đề — không có ô nào nhận thêm được.');
  }

  function confirmGrouping() {
    updateConfig({ groupingConfirmedAt: new Date().toISOString() });
  }

  return (
    <>
      {/*
        The sheet is what the user came for, so it leads. Everything Ti-MAT
        worked out about the sheet collapses into one summary strip that opens
        on demand — previously five diagnostic blocks pushed the grid below the
        fold on every visit.
      */}
      <div className="summary-strip no-fix" data-fix-context="Tracking - tom tat" data-fix-kind="summary">
        <button
          className={showDetail ? 'summary-toggle open' : 'summary-toggle'}
          type="button"
          onClick={() => setShowDetail((current) => !current)}
          title="Xem chi tiết nhận diện vùng, gán trường và kiểm kê ảnh"
        >
          <ChevronDown size={14} />
        </button>
        <span className="pill-stat"><strong>{stats.total}</strong> vật liệu</span>
        <span className="pill-stat"><strong>{stats.withCode}</strong> có mã</span>
        <span className="pill-stat"><strong>{stats.bothSides}</strong> đủ hai bên</span>
        <span className="pill-stat img"><strong>{stats.images}</strong> ảnh</span>
        {stats.gaps > 0 && <span className="pill-stat warn"><strong>{stats.gaps}</strong> điểm thiếu</span>}
        {mappingIssues.length > 0 && <span className="pill-stat warn"><strong>{mappingIssues.length}</strong> lỗi mapping</span>}
        {editCount > 0 && <span className="pill-stat edit"><strong>{editCount}</strong> ô đã sửa</span>}
        <span className="summary-spacer" />
        <span className="zone-legend">
          <em className="common" />Chung
          <em className="contract" />Đề bài
          <em className="agreement" />Hợp đồng
          <em className="proposal" />Đệ trình
          <em className="review" />Khác
        </span>
      </div>

      <Grouping
        columns={columns}
        rows={sheet.rows}
        headerRow={headerRow}
        zones={zones}
        mapping={mapping}
        pinned={pinned}
        issues={groupingIssues}
        confirmedAt={config?.groupingConfirmedAt || ''}
        onBound={setBound}
        onToggleAgreement={switchAgreement}
        onAssign={assignColumn}
        onUnpin={unpinColumn}
        onApplyFix={applyFix}
        onReguess={reguessGrouping}
        onConfirm={confirmGrouping}
      />

      {showDetail && (
        <div className="summary-detail">
      <div className="extract-toolbar" data-fix-context="Tracking - cau hinh sheet" data-fix-kind="form">
        <div className="field no-fix">
          <label htmlFor="header-select">Dòng tiêu đề</label>
          <select id="header-select" value={headerRow} onChange={(event) => reseed({ headerRow: Number(event.target.value) })}>
            {sheet.rows.slice(0, 30).map((row, index) => (
              <option key={index} value={index}>
                Dòng {index + 1} — {row.filter(Boolean).slice(0, 3).join(' | ').slice(0, 44) || '(trống)'}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label>Kết quả</label>
          <span className="subtle">
            {stats.total} vật liệu · {stats.withCode} có mã · {stats.bothSides} đủ hai bên · {stats.gaps} điểm thiếu
            {editCount > 0 && ` · ${editCount} ô đã sửa`}
          </span>
        </div>
      </div>

      <div className="image-audit" data-fix-context="Tracking - kiem ke anh nhung" data-fix-kind="audit">
        <strong>{imageAudit.total} ảnh nhúng trong sheet</strong>
        <span>{stats.images} ảnh gắn được vào vật liệu</span>
        {imageAudit.offColumnCount > 0 && (
          <span className="warn">
            {imageAudit.offColumnCount} ảnh nằm ngoài hai cột ảnh đã gán:{' '}
            {[...imageAudit.offColumn.entries()]
              .map(([col, count]) => `${columns[col]?.label || `cột ${col + 1}`} (${count})`)
              .join(', ')}
          </span>
        )}
        {imageAudit.offRowCount > 0 && (
          <span className="warn">
            {imageAudit.offRowCount} ảnh ở đúng cột nhưng neo trên dòng không dựng được vật liệu (dòng tiêu đề nhóm hoặc dòng thiếu mã/tên)
          </span>
        )}
        {imageAudit.skipped > 0 && <span>{imageAudit.skipped} ảnh định dạng WMF/EMF, trình duyệt không hiển thị được</span>}
      </div>

      <h3 className="section-title">Các vùng của Tracking</h3>
      <p className="subtle">
        {bannerRow >= 0
          ? `Nhận diện từ dòng banner ${bannerRow + 1}.`
          : 'Không thấy dòng banner phân vùng; ranh giới là phỏng đoán.'}
        {' '}Đặt lại phạm vi từng nhóm ở bảng <strong>Phân nhóm cột</strong> phía trên — chỗ này chỉ để xem lại.
      </p>

      {mappingIssues.length > 0 && (
        <div className="mapping-alerts compact">
          {mappingIssues.slice(0, 4).map((issue, index) => <p key={`${issue.text}-${index}`} className={issue.level}>{issue.text}</p>)}
          {mappingIssues.length > 4 && <p>{mappingIssues.length - 4} cảnh báo khác xem tại tab Mapping.</p>}
        </div>
      )}

      <div className="zone-strip" data-fix-context="Tracking - ranh gioi vung" data-fix-kind="zones">
        {columns.map((column) => (
          <span key={column.index} className={`zone-chip ${zoneOfColumn(column.index, zones)}`} title={column.label}>
            {column.label}
          </span>
        ))}
      </div>

      <p className="subtle">
        Việc nối cột nguồn với field Ti-MAT nằm ở tab <strong>Mapping</strong> — kéo thả, xem luồng sang Form và thêm
        field tuỳ biến đều ở đó.
      </p>

      <h3 className="section-title">Khoá chung để mapping</h3>
      <div className="stat-grid">
        {comparePairs.map((pair) => {
          const filled = records.filter((record) => hasSide(record, 'contract', pair.key) && hasSide(record, 'proposal', pair.key)).length;
          return (
            <article className="stat-card" key={pair.key} data-fix-context={`Tracking - khoa ${pair.label}`} data-fix-kind="stat">
              <span>{pair.label}</span>
              <strong>{filled}</strong>
              <small>vật liệu có cả hai bên</small>
            </article>
          );
        })}
      </div>

        </div>
      )}

      <h3 className="section-title">Sheet nguồn</h3>
      <p className="subtle">
        Đúng bố cục file Excel. Kéo mép cột/dòng để đổi kích thước, nhấp đúp vào ô để sửa — sửa lưu trong dự án,
        <strong> file nguồn không bị ghi đè</strong>.
      </p>

      <SheetGrid
        sheet={sheet}
        sheets={workbook.sheets}
        skippedSheets={workbook.skippedSheets || []}
        columns={columns}
        zones={zones}
        mapping={mapping}
        headerRow={headerRow}
        bannerRow={bannerRow}
        imageMap={imageMap}
        selectedRow={selectedRow}
        onSelectRow={setSelectedRow}
        isMaterialRow={(rowIndex) => rowToRecord.has(rowIndex)}
        onSelectSheet={changeSheet}
        syncCells={syncCells}
        onDropSync={onDropSync}
        imageColumns={imageColumns}
        onUploadImage={onUploadImage}
        onSetImages={onSetImages}
        recordAtRow={recordAtRow || ((rowIndex, line) => (line?.kind === 'variant'
          ? records.find((r) => r.code === line.code)
          : records.find((r) => r.sourceRow === rowIndex && !r.variantOf)) || null)}
        recordsStamp={recordsStamp || records}
        extraRows={extraRows}
        rowOps={config?.rowOps || null}
        onRowOps={(patch) => updateConfig({ rowOps: { ...(config?.rowOps || {}), ...patch } })}
        mergeOps={config?.mergeOps || null}
        onMergeOps={(patch) => updateConfig({ mergeOps: { ...(config?.mergeOps || {}), ...patch } })}
        sheetView={config?.sheetView || {}}
        onSheetView={(patch) => updateConfig({ sheetView: { ...(config?.sheetView || {}), ...patch } })}
        layout={layout}
        onLayoutChange={updateLayout}
        edits={edits}
        editMeta={editMeta}
        onEditCell={editCell}
        onResetCell={resetCell}
      />

      {records.length === 0 && (
        <div className="empty-state"><p>Chưa dựng được vật liệu nào. Kiểm tra lại dòng tiêu đề và cột mã vật liệu.</p></div>
      )}

      {selected && (
        <article className="record open selected-record" data-fix-context="Tracking - doi chieu vat lieu" data-fix-kind="preview">
          <div className="record-head static">
            <span className="record-code">{selected.code || '—'}</span>
            <span className="record-item">{firstLine(selected.item) || '(không tên)'}</span>
            <span className="record-loc">{firstLine(selected.location)}</span>
            {(selected.contract.images.length + selected.proposal.images.length) > 0 && (
              <span className="pill img">
                <ImageIcon size={11} /> {selected.contract.images.length + selected.proposal.images.length}
              </span>
            )}
            {recordGaps(selected).length > 0
              ? <span className="pill warn">{recordGaps(selected).length} thiếu</span>
              : <span className="pill ok">đủ</span>}
            <button className="secondary-action no-fix" type="button" onClick={() => setSelectedRow(null)}>Đóng</button>
          </div>
          <div className="record-body">
            <div className="side contract">
              <div className="side-title">Đề bài</div>
              {zoneFields.contract.map((field) => (
                <div key={field.key}>
                  <em>{field.label}</em>
                  {field.key === 'imageRef'
                    ? <Thumbs images={selected.contract.images} />
                    : <p>{selected.contract[field.key] || '—'}</p>}
                </div>
              ))}
            </div>
            <div className="side proposal">
              <div className="side-title">Đệ trình</div>
              {zoneFields.proposal.map((field) => (
                <div key={field.key}>
                  <em>{field.label}</em>
                  {field.key === 'image'
                    ? <Thumbs images={selected.proposal.images} />
                    : <p>{selected.proposal[field.key] || '—'}</p>}
                </div>
              ))}
            </div>
            {Object.keys(selected.custom || {}).length > 0 && (
              <div className="side custom">
                <div className="side-title">Field tuỳ biến</div>
                {Object.entries(selected.custom).map(([id, entry]) => (
                  <div key={id}><em>{entry.label}</em><p>{entry.value || '—'}</p></div>
                ))}
              </div>
            )}
            {recordGaps(selected).length > 0 && (
              <ul className="gap-list">
                {recordGaps(selected).map((gap) => <li key={gap}>{gap}</li>)}
              </ul>
            )}
          </div>
        </article>
      )}

    </>
  );
}

/* Cell values keep their line breaks; a one-line summary wants only the first. */
function firstLine(value) {
  return String(value || '').split('\n')[0];
}

export function Thumbs({ images }) {
  if (!images?.length) return <p>—</p>;
  return (
    <div className="thumbs">
      {images.map((image, index) => (
        <a key={`${image.name}-${index}`} href={image.url} target="_blank" rel="noreferrer" title={image.name}>
          <img src={image.url} alt={image.name} loading="lazy" />
        </a>
      ))}
    </div>
  );
}

export function ExtractLoading() {
  return <div className="empty-state"><Loader2 size={22} /><p>Đang đọc workbook Tracking...</p></div>;
}
