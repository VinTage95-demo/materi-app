import React, { useMemo, useState } from 'react';
import SheetGrid from '../stages/SheetGrid.jsx';
import { guessHeaderRow, sheetColumns, headerColours, bannersAbove, imagesByCell } from '../xlsx.js';
import { guessZones, guessZoneMapping, findBannerRow } from '../tracking.js';
import '../sheetgrid.css';

/*
 * Cửa sổ lưới bảng tính.
 *
 * Bàn mapping làm việc ở mức trường: "cột J của sheet này về ô E11 của form".
 * Nhưng lúc cần kiểm một giá trị cụ thể, hay sửa một ô gõ sai, thì không có gì
 * thay được việc nhìn đúng cái file như nó nằm trong Excel — đúng chữ cái cột,
 * đúng số dòng, đúng ô gộp, đúng ảnh trong ô.
 *
 * Lưới dùng lại `SheetGrid` của app chính, không viết lại: một lưới thứ hai sẽ
 * lệch khỏi lưới thứ nhất chỉ sau vài lần sửa, và người dùng sẽ thấy hai bảng
 * cùng một file mà khác nhau.
 *
 * Sửa ô chỉ nằm trong phiên làm việc, **không ghi ngược vào file đã nạp**: file
 * nguồn phải y nguyên như lúc được bàn giao.
 */

export default function SheetWindow({ workbook, fileName, sheetName, onSheet, onClose, edits, onEditCell, onResetCell }) {
  const sheet = workbook.sheets.find((s) => s.name === sheetName) || workbook.sheets[0];
  const [layout, setLayout] = useState({ colWidths: {}, rowHeights: {} });
  const [selectedRow, setSelectedRow] = useState(-1);

  const headerRow = useMemo(() => guessHeaderRow(sheet.rows), [sheet]);
  const columns = useMemo(() => sheetColumns(sheet.rows, headerRow, sheet.images), [sheet, headerRow]);
  const zones = useMemo(
    () => guessZones(sheet.rows, headerRow, columns, headerColours(sheet, headerRow), bannersAbove(sheet, headerRow)),
    [sheet, headerRow, columns],
  );
  const mapping = useMemo(() => guessZoneMapping(columns, zones, sheet.rows, headerRow), [columns, zones, sheet, headerRow]);
  const bannerRow = useMemo(() => findBannerRow(sheet.rows, headerRow), [sheet, headerRow]);
  const imageMap = useMemo(() => imagesByCell(sheet.images), [sheet]);

  const edited = Object.keys(edits?.[sheet.name] || {}).length;

  return (
    <div className="cwin-back" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="cwin cwin-wide" role="dialog" aria-label={`Bảng tính ${sheet.name}`}>
        <header className="cwin-head">
          <div className="cwin-title">
            <strong>{sheet.name}</strong>
            <small>
              {fileName || 'Bảng tính'} · {sheet.rows.length} dòng · {columns.length} cột
              {edited ? ` · ${edited} ô đã sửa trong phiên này` : ''}
            </small>
          </div>
          <button type="button" className="cwin-close" onClick={onClose} title="Đóng (Esc)">Đóng</button>
        </header>

        <div className="cwin-body cwin-body-flush">
          <SheetGrid
            sheet={sheet}
            sheets={workbook.sheets}
            columns={columns}
            zones={zones}
            mapping={mapping}
            headerRow={headerRow}
            bannerRow={bannerRow}
            imageMap={imageMap}
            selectedRow={selectedRow}
            onSelectRow={setSelectedRow}
            isMaterialRow={(rowIndex) => rowIndex > headerRow}
            onSelectSheet={onSheet}
            layout={layout}
            onLayoutChange={(patch) => setLayout((l) => ({ ...l, ...patch }))}
            edits={edits?.[sheet.name] || {}}
            editMeta={{}}
            onEditCell={(row, col, value) => onEditCell(sheet.name, row, col, value)}
            onResetCell={(row, col) => onResetCell(sheet.name, row, col)}
          />
        </div>

        <footer className="cwin-foot">
          <span>
            Bấm một ô để sửa · Enter lưu · Shift+Enter xuống dòng · Esc bỏ ·
            Ctrl+C/Ctrl+V chép dán vùng đang chọn
          </span>
          <span className="cwin-note">Sửa ở đây không ghi ngược vào file gốc.</span>
        </footer>
      </section>
    </div>
  );
}
