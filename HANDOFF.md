# Ti-MAT Handoff

## Changed (v16: confirmed Spec sync + Undo, 2026-08-24)

- Spec OCR assignment no longer writes immediately. Clicking `Gán vào vật liệu` opens a confirmation dialog, especially when overwriting an existing assignment.
- On confirmation, Ti-MAT stores a `specUndo` snapshot containing previous `specTexts` and `extract` state before changing anything.
- Confirmed spec text is synced into Tracking as an overlay edit in the proposal details column, with `[Từ spec đã xác nhận]` prefix.
- Synced Tracking cells carry `extract.editMeta[source=spec-confirmed]`; the spreadsheet grid renders them in red and tooltips say they came from confirmed spec sync.
- Manual cell edits or reset remove the spec-sync metadata so the red state cannot linger incorrectly.
- Spec stage now exposes `Undo sync`, restoring the latest snapshot of spec assignment and Tracking overlays.
- The uploaded Tracking workbook is still not overwritten; all changes remain project overlays, while the store middleware also keeps JSON backups in `data/.backups/`.

## Verified (v16)

- `npm.cmd run build` passed.
- `http://127.0.0.1:5173/#extract` returned HTTP `200`.

## Changed (v15: Input source control FIX, 2026-08-24)

- Processed Input FIX `1787554542989`: source file lists now show all items inside a scrollable list instead of clipping at 5 files.
- Spec image rows now expose editable `displayName` / material-name metadata. The physical upload `storedName` is kept unchanged so file links stay safe; matching and Spec stage display use the editable name.
- Processed Input FIX `1787554593644`: added `Kiểm soát Spec <-> Tracking` panel in Input, showing Tracking/Form readiness, spec image count, named spec images, assigned spec crops, and a clear reminder that OCR/spec evidence does not auto-pass data quality.
- Spec stage now displays the editable material name and uses it together with the stored filename for code auto-match.
- All FIX notes are now `Resolved`; the remaining action is user confirmation in the FIX panel.

## Verified (v15)

- `npm.cmd run build` passed.
- `data/timat-fix-notes.json` parsed as valid JSON.
- `http://127.0.0.1:5173/#input` returned HTTP `200`.
- FIX store status count: `Resolved = 10`.

## Changed (v14: Dashboard project management FIX, 2026-08-24)

- Processed Dashboard FIX `1787554164846`: Dashboard is now a project management workspace with quick create, click-to-select, inline rename, delete, drag-and-drop ordering, and a project health panel.
- Project health panel shows source readiness, mapping count, open FIX count, and raises actionable warnings for missing sources, stale uploaded-file metadata, and incomplete mapping.
- Marked remaining already-implemented FIX notes as `Resolved`: batch MAT export per material sheet, Form -> Tracking shortcut/shared selection/sync, and Spec folder/multi-file upload.
- All FIX notes in `data/timat-fix-notes.json` are now `Resolved`; the user can confirm them in the FIX panel to remove them from the store.

## Verified (v14)

- `npm.cmd run build` passed.
- `http://127.0.0.1:5173/#dashboard` returned HTTP `200`.
- FIX store status count: `Resolved = 8`.

## Changed (v13: FIX confirmation + appearance controls, 2026-08-24)

- FIX panel now separates `Đang xử lý` and `Đã xử lý - chờ xác nhận`. Notes marked `Resolved` show the completion message/resolution and a green `Xác nhận` button; ticking it deletes the note from the store.
- Topbar `Danh sách FIX` reports how many completed notes are waiting for user confirmation.
- Added `Giao diện` controls in the topbar: dark/light mode, screen scale from 85% to 120%, preset/custom primary tint.
- UI preferences are persisted in `localStorage` under `timat-workspace.prefs`.
- Increased glass treatment across the topbar, notice, rail, main board, FIX panel and appearance panel using shared CSS variables.

## Verified (v13)

- `npm.cmd run build` passed.
- `http://127.0.0.1:5173/#extract` returned HTTP `200`.

## Changed (v12: resolve two pending Claude FIX notes, 2026-08-24)

- **FIX 1787549653148** — "trực quan hơn": changed the `#extract` layout, not just motion. The stage now has a visible workflow band `Tracking -> Spec OCR -> Preview MAT`, with source status, counts, hints, and click-to-switch tabs.
- **FIX 1787549637227** — "cửa sổ trích lục giữa tracking & form": the `CrossRef` panel is now open by default on the Extract stage and widened to 340px, so users immediately see which material has enough MAT content, missing data, spec crop evidence, or blockers.
- Added responsive rules: below 1100px the CrossRef panel drops under the main work area; below 720px the workflow band stacks vertically and hides arrows.
- Marked both FIX notes as `Resolved` in `data/timat-fix-notes.json` with `resolvedAt` and `resolution` notes. Other Ready notes were intentionally left open because they are separate requests.

## Verified (v12)

- `npm.cmd run build` passed.
- `data/timat-fix-notes.json` and `claude-fix-backup.json` parse as valid JSON.
- `http://127.0.0.1:5173/#extract` returned HTTP `200`.

## Changed (v12: took the mapping lane, audited it, 2026-08-24)

Codex is working in this repo in parallel. It had already built `src/stages/MappingStage.jsx` — the drag-and-drop mapping tab. I had misread the user's screenshot as a mockup and built a duplicate (`MappingBoard.jsx` + `formDestinations` + its own CSS); that duplicate is removed and Codex's implementation is the one kept, because it is wired as a tab and also carries custom fields.

Three defects found in it by measurement, all fixed:

- **Silent mapping corruption.** `startDrag` armed `selectedSource` as well as `dragSource`, and `dropColumn` cleared only `dragSource`. After any completed drag the source stayed live, so the next plain click on a field in that zone silently rebound it. Measured: a stray click moved `Nhà sản xuất` from `F · Manufacturer` to `E · DETAILS`. Since the mapping drives records, the Form comparison and the exported dossier, this was corruption that would reach a client. Drag now owns only `dragSource`; a drop clears both.
- **Custom fields were a dead end.** `customFields` / `customMapping` were stored on the project and drawn in the tab, but nothing downstream read them — not `buildRecords`, not `matForm`, not `matExport`. `buildRecords` now takes them and puts their values on `record.custom`, and the Tracking record detail shows a `Field tuỳ biến` section, so a connection the user makes produces real extracted data.
- **Custom fields claimed a form slot they do not have.** `fieldRoute` fell back to the first form row, so a custom field advertised that it lands in `Mô tả chung`. It now returns null and the tab states plainly that a custom field is read from Tracking but has no matching MAT form row, so it does not reach the export.

## Verified (v12)

- `npm.cmd run build` passed; no runtime errors through drag, click-to-connect, tab switching and record selection.
- Corruption test re-run exactly as before the fix: drag `E DETAILS` onto `Yêu cầu kỹ thuật`, then click `Nhà sản xuất` — the binding now stays `F · Manufacturer`.
- All 13 zone bindings verified against the persisted project after the fixes: common `A0 B1 C2 D3`, contract `E4 F5 G6`, proposal `I8 J9 K10 L11 M12 N13`.
- Custom-field flow end to end: created `Mã QC nội bộ` in the proposal zone, bound column `N REMARKS`, and `SA-PT01` showed `Tuân thủ spec` under `Field tuỳ biến` in its record detail. The test field was removed afterwards and the project's mapping is unchanged.
- Backup retention fixed as well: snapshots are now taken only when the payload actually differs (`updatedAt` is ignored), keep 60. Measured: 4 identical writes produce 1 snapshot, a real change produces another. The previous count-based ring is what let a set of Fix notes fall off the end.

## Coordination note

Two agents editing this repo with **no git history at all** is the standing risk behind every data loss recorded above. A first commit would make every one of these recoverable in seconds.

## Changed (v11: scope audit + two FIX notes, 2026-08-24)

### Audit findings — logic that had drifted past the brief

- **Ti-MAT was authoring content in the contractor's submission column.** `Nơi xuất xứ` inferred an origin from a manufacturer's name (`Theo nhà sản xuất: HOA GIANG`), and `Bảo hành` / `Đóng gói` wrote `Cần bổ sung ...` into the submission cell. In a client-facing dossier that reads as though the contractor had written it. Now: origin only reports what the source actually states (`Trong nước` / `Nhập khẩu` per Tracking, nothing otherwise), and the two supplier-file rows leave the submission cell empty with the to-do in the evaluation column via `needsSupplierFile`.
- **`Propose by contractor` was being scored as a mismatch.** The contract deferring a choice to the contractor is not a specification to match, yet every such row came out `Khác đề bài`. `isDeferral` now recognises the deferral phrases and reports `HĐ để nhà thầu đề xuất` — a decision to approve, not a divergence.
- `src/matXlsx.js`, the single-sheet writer superseded by `matExport.js`, was dead code; moved to `src/legacy/matXlsx-single-sheet.js`.
- Features from earlier turns that the v2 shell rewrite silently dropped and were **not** restored, because the project-file store made them redundant: the `Backup Claude` export button and the QC JSON pack. FIX notes now live in `data/timat-fix-notes.json`, which an agent reads directly.

### FIX 1787549637227 — "cửa sổ trích lục giữa tracking & form"

- Added `src/stages/CrossRef.jsx`, a panel opened by `Trích lục` in the stage header. One row per material: code, name, `mục đã có nội dung / mục form hỏi tới`, plus picture count, spec-crop mark and blocker count. Clicking a row selects that material in Tracking, Spec and Form at once.
- Scored with the same `verdictFor` the Form tab and the export use, so the three can never disagree.
- Rows missing for every material by nature of the source (`needsSupplierFile`) are excluded from the per-material state and reported once at the foot of the panel, so they cannot flag all 70 and bury the real findings.

### FIX 1787549653148 — "giao diện đẹp & chuyển động mượt mà"

- Motion added under `prefers-reduced-motion: no-preference`: board content settles in on tab/module change, the cross-ref panel slides in, cards lift slightly on hover, selection and segment changes ease with the iOS timing curve. A `prefers-reduced-motion: reduce` block turns the animations off.

## Verified (v11)

- `npm.cmd run build` passed; no runtime errors across panel open, row click, tab switch.
- Deferral fix measured on SA-GL01: Brand and Manufacturer went from `Khác đề bài` (0/2 keywords) to `HĐ để nhà thầu đề xuất`.
- Cross-ref panel rendered all 70 materials; clicking `SA-MT01` selected it in both Tracking (`selected-record`) and Form (`#form-material`).
- The panel reports **2 đủ / 68 lệch-thiếu**. Checked row by row on SA-GL02 that the remaining flags are real: `Kích thước` 5–12mm required vs 5mm proposed, `Loại/Model` not submitted, `Mô tả chung` and `Thông số kĩ thuật` divergent. SA-GL03 is flagged on every row because its proposal reads `Không thuộc SOW`. So 68/70 is the actual state of this dossier, not noise.

## Changed (v10: spec text must not vouch for itself, 2026-08-24)

Audit of how Spec OCR text reaches the contractor's submission column. Structurally it was already contained — no `contract:` builder takes the spec argument, so OCR can only land on the submission side — but measuring it on real data exposed two defects that mattered.

**Measured before the fix**, on SA-MT01 whose contractor genuinely diverged (mirror frame changed to oak per PTC08):

| Technical row | verdict |
| --- | --- |
| no spec attached | `Khác đề bài` — 1/9 keywords (correct) |
| clean spec attached | `Có trùng khớp` — 5/9 |
| **deliberately noisy OCR attached** | **`Có trùng khớp`** — 5/9 |

A spec photo echoes the spec sheet's own wording, so folding its OCR text into the answer let the photo vouch for itself and masked a real divergence. Garbage OCR (`sta Øtigive ld Dimple`) was also being presented as the contractor's submitted size.

- Split each row's submission side: `proposal(record)` is what the contractor put in Tracking, `spec(specText)` is what was read off a photo. `buildAnswer` returns both plus a combined display string.
- `verdictFor` is now scored on the Tracking submission alone. Spec never raises the match score; when present it appends a note saying so.
- When Tracking is empty but a spec crop has content, the verdict is `Chỉ có trong spec`, stating the value came from a photo and needs confirmation — instead of `Ngoài đề bài`, which read as a contractor submission.
- Spec-derived text is labelled `[Từ spec crop]` everywhere it appears, on screen and in the exported workbook. Previously only the Technical row labelled it.

Also added: the store keeps the previous version of `timat-projects.json` / `timat-fix-notes.json` under `data/.backups/` before every write, last 20 kept. These files hold hand-entered work that cannot be regenerated from the source workbooks.

## Verified (v10)

- Re-measured all three cases: Technical now reads `Khác đề bài` with no spec, with clean spec, and with noisy spec — the divergence is no longer maskable.
- Model and Size with a spec crop render as `[Từ spec crop]` + value, verdict `Chỉ có trong spec`, on screen and in the exported `.xlsx`.
- SA-GL01, which has no spec crop, shows no spec label anywhere — the label appears only where a crop exists.
- Backup mechanism exercised live: an empty write to the projects store was rolled back from `data/.backups/projects-*.json`, restoring the project with its 22 sources and its extract config intact.

## Known data loss

While cleaning up test data this session I stripped the whole `specTexts` object from the project instead of only the key I had added, deleting `specTexts["SA-FA01"]` — real OCR text entered by the user. The backup mechanism was added minutes later, so no backup covers it. `data/timat-projects.json` sits under OneDrive and was overwritten rather than deleted, so OneDrive version history (a version before `2026-08-24T03:04:38Z`) is the recovery route; otherwise the crop can be redone from `SA-FA01.jpg`, which is still stored.

## Changed (v9: pictures in the export, formatting untouched, 2026-08-24)

Two requirements that pull against each other: the pictures must go into the exported file at full resolution, and no cell or row formatting may be altered.

- **Original bytes, never re-encoded.** `createMediaStore` writes each unique source picture into `xl/media/` exactly as it came out of the Tracking workbook, and reuses it across every sheet that needs it. Nothing is resampled, recompressed or downscaled.
- **Only the display box is fitted.** `readGeometry` reads the form's own `<cols>` widths and `<row ht>` heights, and each picture is placed with a `oneCellAnchor` sized to fit that existing cell, centred, aspect ratio locked. `oneCellAnchor` never resizes the row or column it sits on, so the form's geometry is carried through the clone untouched.
- Pictures are **never upscaled past their native size** — enlarging a small source would lower effective resolution, not raise it.
- The requirement side and the submission side keep their own columns in the form's image row; several pictures in one cell share the width.
- The image row's text placeholder is dropped when real pictures are embedded, so nothing sits under the picture.
- `printerSettings` is now cloned per sheet instead of being stripped, so `pageSetup` keeps its relationship.
- Each sheet's drawing rels list only the pictures that sheet shows.

## Verified (v9)

- Export from the real project: **70 sheets, 124 pictures embedded, 69 unique source files**, 7.4 MB.
- **Every embedded picture is byte-identical to the source workbook's media** — 69/69 matched by SHA-256 against `xl/media/*` of the Tracking file. Full resolution is preserved by construction, not by claim.
- **Formatting compared cell by cell against the template sheet:**
  - `<cols>` identical, every `<row>` attribute identical (including `ht="150" customHeight="1" s="3" customFormat="1"` on the image row), every cell's style index identical.
  - `sheetFormatPr`, `printOptions`, `pageMargins`, `headerFooter`, `mergeCells` all identical.
  - `pageSetup` matches on every setting; only the internal relationship id differs (`rId1` → `rIdPrinter`), pointing at the same printer-settings bytes.
- Excel opened the workbook with no repair prompt: 70 sheets, **194 shapes = 70 logos + 124 material pictures**, and row heights read back as `70.4 / 150 / 65.6` — the template's own values.
- Placement checked per material: `SA-GL01` shows the same picture on both sides, `SA-MT01` shows `image54.png` on the requirement side and `image62.png` on the submission side, `SA-GL03` shows a picture on the contract side only — each matching what the Tracking sheet actually anchors.
- Verification exports removed afterwards; the user's project and both FIX notes untouched.

## Changed (v8: two FIX notes processed, 2026-08-24)

Both notes were `Ready for AI` on the `extract` module of project `8400 - Renaissance`.

**FIX 1787531214928** — "Bổ sung nút export ... ra Form MAT ... mỗi mã vật liệu là 1 sheet":

- Added `src/matExport.js`, which clones the project's **uploaded** form (not a bundled copy) once per material and names each sheet after the material code.
- The form's answer columns and item rows are detected from its own header wording, so it adapts to a project's form rather than assuming rows 7-18 / columns C-F.
- Cloning is done properly for OOXML: each sheet gets its own relationships, its own drawing part (so the logo survives), and a table with a unique id and displayName; `calcChain.xml` is dropped so Excel rebuilds it; sheet-scoped `definedNames` are removed because they no longer apply.
- Sheet names are sanitised to Excel's rules (31 chars, no `[]:*?/\`) and de-duplicated; a material with no code falls back to the first line of its item name.
- Added `src/matForm.js` so the on-screen comparison and the exported file are driven by one definition — the file says exactly what the screen showed.

**FIX 1787531156114** — "lối tắt ... trong tracking ... tự đồng bộ khi thay đổi trong tracking thì Form sẽ thay đổi":

- The selected material was lifted to the stage so all three tabs share it. The Form tab gained **Xem dòng này trong Tracking**, which switches tab, selects the row and scrolls it into view.
- The Spec tab's OCR target now follows the same shared selection instead of its own state.
- Auto-sync already held (edits pass through `withEdits` before records are built) but was invisible, so the Form tab now states it and reports how many corrected cells are being applied.

## Verified (v8)

- `npm.cmd run build` passed; no runtime errors across export, tab switching and the jump shortcut.
- Export produced **70 sheets** from the real project. Excel opened it with no repair prompt; sheet names `SA-GL01 … SA-MT01 …`, each sheet carrying its logo shape.
- Cell content checked on `SA-MT01`: `C4` material type, `C5` location, and all **12/12 item rows** filled with requirement, submission and verdict.
- Sheet naming fallback verified: codeless materials became `Led Adapter~3`, `Led Adapter~4`, `Thanh nhôm` — unique and readable.
- Jump shortcut verified: picking `SA-TL02` in Form and clicking the shortcut switched to Tracking, selected sheet row 43, scrolled it into view and opened its comparison.
- **Two defects found and fixed during verification:**
  - the first export filled only 7 of 12 item rows because rows were matched by splitting their label; replaced with explicit `match` keywords per row and added the four rows the real form has that Ti-MAT was not answering (Origin, Supplier, Warranty, Packing) — now 12/12.
  - Warranty and Packing were scored `Ngoài đề bài`, which read as though the contractor had submitted something. That text is Ti-MAT's own placeholder, so those rows are marked `placeholder` and `verdictFor` now returns `Cần bổ sung` instead of judging them.
  - `downloadBlob` had been lost in the v2 shell rewrite; restored.
- Verification exports were removed from `data/uploads/_verify` afterwards; the user's project and both FIX notes are untouched.

## Changed (v7: the grid behaves like a spreadsheet, 2026-08-24)

- `src/xlsx.js` now reads the sheet's own geometry: `<cols>` widths and per-row `ht`, converted to CSS pixels (`colWidthToPx`, `rowHeightToPx`), plus `defaultColWidth`/`defaultRowHeight`. The grid therefore opens at the file's proportions instead of a uniform guess.
- `SheetGrid` gained real spreadsheet behaviour:
  - **sheet tabs** along the bottom, replacing the sheet dropdown.
  - **draggable column and row borders** to resize; the layout is persisted per project and per sheet in `extract.layout`.
  - **double-click to edit a cell**; Enter commits, Escape cancels.
  - **text spills into adjacent empty cells** for the title block and single-value caption rows, as Excel does. Rows carrying several values keep hard boundaries so no one misreads which column holds what.
- Cell corrections live in `extract.edits[sheetName]["row:col"]` and are applied by `withEdits` **before** anything is derived, so a correction reaches records, mapping, shared keys and the Form comparison. The uploaded workbook is never rewritten; an edited cell is tinted, its tooltip shows the original value, and a reset button restores it. Editing a cell back to its original value removes the override rather than storing a no-op.

## Verified (v7)

- `npm.cmd run build` passed; a full exercise (resize, sheet switch, edit open/commit/reset) produced **no runtime errors**.
- Column widths came from the file: `A 51, C 117, E 165, G 125, H 12, I 227, J 204, K–N 109` — H being the narrow separator column, exactly as in Excel.
- Sheet tabs listed `Template · Material Spec · Phụ kiện đồ nội thất`; switching to `Phụ kiện đồ nội thất` re-derived the sheet (32 rows, 0 materials) and switching back restored 94 rows / 70 materials.
- Resizing column B by dragging moved it 168 → 232 px and persisted to `extract.layout`.
- Editing `B11` to `Mirror 01 / Gương 01 (đã đính chính)` marked the cell, stored `{"10:1": ...}`, and the corrected value appeared in the record detail, in the material picker, and in the Form requirement column — proving the overlay reaches every derived view.
- The reset button restored the file value and removed the override.
- Spill verified against the real sheet: row 1 spans 14 columns, rows 2–5 span 2 + 12, row 7's two banners span 8 and 6 (matching the contract and proposal blocks), row 8 keeps 14 separate header cells, and the section row `GL — GLASS / MIRROR (KÍNH)` spans 14 while data row 10 keeps 14 individual cells.
- **Fixed a defect found during verification**: the CSS rule added for the resize handles set `.col-head, .row-head { position: relative }`, which silently overrode `position: sticky` and unfroze the header. Sticky is itself a positioned box, so the handles work without it; the override is removed and both headers are confirmed frozen in each direction.
- Also fixed `width: 168px` on `thead th` overriding the `<colgroup>`, which was flattening every column to the same width.
- Test layout and edits removed from the user's project afterwards; sources and three FIX notes untouched.

## Changed (v6: Excel-like Tracking grid, 2026-08-23)

- Replaced the accordion record list with `src/stages/SheetGrid.jsx`, a spreadsheet view of the source sheet so the user's frame of reference matches the workbook they have open:
  - real Excel column letters (A, B, C...) and real sheet row numbers.
  - merged ranges rendered as actual `colSpan`/`rowSpan` cells instead of the value repeated across every covered cell.
  - embedded pictures drawn inside the cell they are anchored to.
  - header row and row-number column frozen while scrolling.
  - each column tinted by its zone, with the mapped field name printed under the column letter — so what Ti-MAT decided is visible on the familiar grid rather than described elsewhere.
- Clicking a material row selects it and opens the đề bài / đệ trình comparison below the grid; the selected row stays highlighted.
- Zone boundary controls and per-zone field mapping moved behind a `Cấu hình vùng & gán trường` disclosure, collapsed by default, so the sheet is the primary view.
- Rendering is capped at 300 rows with a stated count when a sheet is longer.

- Fixed a real defect found in the user's own data: re-selecting a Spec folder appended to the list instead of replacing same-named entries, leaving 40 entries for 20 files. `mergeFiles` now keys by file name so a re-upload replaces its predecessor, and each source card surfaces any entry that has no bytes on the server with a one-click "Bỏ các mục này" — nothing disappears silently.
- The default sheet is now `pickDataSheet`, the sheet with the most rows below its header, instead of the workbook's first sheet (often an empty Template).

## Verified (v6)

- `npm.cmd run build` passed; reloaded clean with no runtime errors.
- Grid rendered the real sheet: **94 rows, columns A–N**, matching Excel one for one.
- Column headers carried the right field tags: `A=STT, B=Tên vật liệu, C=Vị trí, D=Mã vật liệu, E=Yêu cầu kỹ thuật, F=Nhà sản xuất, G=Ảnh tham chiếu, H (none), I=Chi tiết đệ trình, J=Ảnh mẫu trình, K=Nhà cung cấp, L=Leadtime, M=CO & CQ, N=Ghi chú` — column H, the separator, correctly has no field.
- **131 embedded pictures rendered inside their own cells**, in columns G and J where Excel shows them.
- 70 material rows are clickable; section rows and header rows are not.
- Clicking the SA-MT01 row highlighted it and opened the comparison with one picture on each side.
- Config disclosure verified: hidden by default, opens to the three zone cards, closes again.
- No horizontal page scroll; the grid scrolls inside its own container.
- A transient `expanded is not defined` error appeared in the console mid-edit from a partial hot reload; it is gone after a clean reload and the symbol no longer exists in the source.
- Ran the whole stage against the user's own re-uploaded project: `Material Spec`, 70 materials, 64 with codes, 64 with both sides, 131 pictures in the grid, shared keys 64 / 47 / 47.
- Duplicate cleanup verified on the user's data: Spec went from 40 entries (20 unusable) to 20, all with bytes, matching the 22 files on disk.
- Test project and uploads removed; the user's project and three FIX notes untouched.

## Changed (v5: read everything in the workbook, 2026-08-23)

- `src/xlsx.js` now reads what a Tracking sheet actually holds, not only cell text:
  - **embedded pictures**: resolves `xl/drawings/*` anchors through the sheet and drawing relationships to `xl/media/*`, and reports each picture with the row/column it is anchored on. `imagesByCell` groups them so `buildRecords` can attach them to the right material and the right zone.
  - **merged ranges**: the anchor value is propagated across the whole range, so text Excel stores once is no longer lost depending on which column got mapped.
  - **date-formatted numbers**: `styles.xml` is parsed for built-in and custom date formats; those cells render as dd/mm/yyyy instead of a raw serial.
  - `dataRows` now returns `{sheetRow, cells}` so a row keeps its real sheet index for picture matching.
  - `releaseWorkbook` revokes the object URLs when a workbook is swapped out.
- Records carry `contract.images` and `proposal.images`; `hasSide` treats a picture as content, so the image comparison pair is real instead of always zero.
- Thumbnails render in the expanded Tracking record and in the Form comparison row, each linking to the full picture.
- Added an image audit line that accounts for every picture: attached, off-column, anchored on a non-material row, or an unrenderable WMF/EMF. Nothing is dropped silently.

## Verified (v5)

- `npm.cmd run build` passed; re-ran the whole flow on the real 10.2 MB Tracking workbook.
- Reader found **135 renderable pictures** across the workbook (4 unrenderable WMF), against a raw zip inventory of 77 media parts reused across 139 anchors.
- On `Material Spec`: 133 anchors — col 6 `IMAGE REFERENCE` 70, col 9 `Image` 61, col 5 `Manufacturer` 1, plus 2 header logos.
- **124 pictures attached to materials**; the shared-key counter for `Hình ảnh` went from 0 to **47** materials with pictures on both sides.
- Per-material spot checks matched the raw anchor dump exactly:
  - SA-GL01 (sheet row 9) — `image2.png` on both sides.
  - SA-GL03 (row 11) — `image52.png` on the contract side only.
  - SA-GL05 — `image4.png` on the contract side only.
- Thumbnails loaded and rendered (84x85 px source) in both the record detail and the Form row; the Form verdict for the image row reads `Hai bên đều có ảnh` with a note that a human must do the visual comparison.
- Merge propagation recovered the wallpaper copyright note merged across `I64:N64`, which the previous reader would have exposed in only one column.
- Audit line reported honestly: `131 ảnh nhúng · 124 gắn được · 1 ngoài hai cột ảnh (Manufacturer) · 6 đúng cột nhưng trên dòng không dựng được vật liệu · 2 ảnh WMF/EMF`.
- No date-formatted cells exist in this workbook, so the date handling changed nothing here — it is in place for workbooks that do have them.
- Test project and uploads removed; the user's project and three FIX notes untouched.

## Changed (v4: source-aware stage 2, 2026-08-23)

- Stage 2 now reads each source by its own characteristics, split into three tabs.
- **Tracking as three zones** (`src/tracking.js`): common identity, contract requirement ("đề bài"), contractor submission ("đệ trình").
  - zone boundaries detected from the banner row above the header, then user-adjustable via two column pickers.
  - field mapping runs *inside each zone*, so the contract `Manufacturer` column cannot be stolen by the identically named proposal column — this was the concrete failure of the flat model.
  - produces one record per material with a shared key (the material code) that the Spec and Form tabs attach to.
  - section caption rows (e.g. "GL — GLASS / MIRROR") are recognised and carried as `section` instead of becoming fake materials.
  - `recordGaps` reports missing required fields on either side rather than hiding them.
- **Spec crop + OCR** (`src/stages/Spec.jsx`): drag to draw, drag to move, four corner handles; the crop is rendered at native image resolution before `tesseract.js` runs `vie+eng`; the text stays editable and is attached to a material key together with the crop rect and file name.
- **Form comparison** (`src/stages/FormStage.jsx`): reads the project's own form workbook, then puts the contract requirement beside the submission for each form row, with a conservative verdict — `Chưa đệ trình`, `Khác đề bài`, `Có trùng khớp`, `Ngoài đề bài`, `Không có yêu cầu`. Spec OCR text feeds the Model / Size / Technical rows.
- Verdicts never claim technical equivalence; they report emptiness and keyword overlap and leave the decision to the reviewer.
- Renumbered the stage heading to "Chặng 2" to match how the user counts the workflow.

## Verified (v4)

- `npm.cmd run build` passed. Loaded the real 10.2 MB Tracking workbook through the Input UI.
- Zone detection on `Material Spec` matched the user's own annotated screenshot exactly:
  - common → `No., ITEMS, Location, CODE`
  - contract → `DETAILS, Manufacturer, IMAGE REFERENCE`
  - proposal → `Details, Image, Manufacturer, Leadtime, CO&CQ, REMARKS`
  - banner row 7 found; boundaries `commonEnd 3`, `proposalStart 8`.
- All 13 fields auto-mapped correctly across the three zones, including both `Manufacturer` columns resolving to their own side.
- 70 materials built, 64 with a code, 64 with both sides present, 35 gap points reported. 70 matches the material count of the original extracted seed.
- Record detail for SA-MT01 showed contract `Type: Stainless steel / Finish: Hairline / Code: HGH-001-AFP` from `HOA GIANG` against proposal `Inox xi mạ Hairline / khung gương MT01 đổi thành gỗ sồi theo PTC08` from `TTT`.
- Spec tab: the stored 2560x1920 approval photo loaded, drag produced a crop box with 4 handles, OCR returned real printed text (`MATERIAL SUBMISSION`, `PROJECT : SOFITEL MOCKUP ROOM`, `MATERIAL SAMPLE FOR APPROVAL`, `Original/Substitute:`, `TTT Corporation`). Handwriting came out garbled, which is why the text is editable before attaching.
- Attaching wrote `specTexts["SA-MT01"]` with text, source file and crop rect into `data/timat-projects.json`.
- Form tab read `8412_SAMR_MAT FORM.xlsx · MAT` and flagged 5/10 rows for SA-MT01: brand and manufacturer `Khác đề bài` (HOA GIANG vs TTT), model `Chưa đệ trình`, size `Ngoài đề bài` (only the spec crop supplied `Thickness: 1.2mm`).
- Shared-key coverage reported honestly: 64 materials comparable on technical detail, 47 on manufacturer, 0 on image — the image columns are embedded pictures, not cell text.
- Test project and uploads removed; the user's project and three FIX notes untouched.

## Changed (v3: iOS UI + stage 3, 2026-08-23)

- Rewrote `src/styles.css` as an iOS dark design system (system greys, hairline separators, grouped inset lists, SF type ramp, orange as tint). Old sheet kept at `src/legacy/styles-v1.css`.
- Fixed the overflow the user reported: every flex/grid child holding text now has `min-width: 0`, so long file names ellipsise inside their card instead of pushing it wider. Verified no element overflows and the page has no horizontal scroll.
- Source files are now uploaded for real to `data/uploads/<projectId>/<kind>/` via `PUT /api/upload`, read back via `GET /api/file`, removed via `DELETE /api/upload`. Before this, Input recorded only file names, which made any later extraction impossible.
- Added stage 3 `Trích lọc`, unlocked only when a project has all three sources:
  - `src/xlsx.js` — minimal `.xlsx` reader (shared strings, inline strings, cached formula values, preserved row/column gaps).
  - lists sheets, guesses the header row by scoring, detects columns, pre-guesses the mapping to 8 MAT base fields from header keywords.
  - user overrides sheet, header row and each column; the mapping is stored on the project.
  - previews 25 normalised rows.
- Handled the migration case: projects created before uploads existed report `file chưa được lưu lên server` with a button back to Input, instead of a cryptic fetch error.
- A new Tracking file clears any extraction built from the previous one.

## Verified (v3)

- `npm.cmd run build` passed.
- Loaded the real 10.2 MB Tracking workbook (`8412 - Sofitel Mur Hai Phong-DMVT-REV08.xlsx`) through the actual Input UI; `data/uploads/.../tracking/` held 10,704,651 bytes on disk.
- The reader found all three sheets — `Template` (27), `Material Spec` (94), `Phụ kiện đồ nội thất` (32).
- On `Material Spec` it guessed header row 8 (`No. | ITEMS | Location`), found 86 data rows and 14 columns, and auto-mapped 5/8 fields (CODE, ITEMS, Location, Manufacturer, REMARKS).
- Preview rendered real data: SA-GL01 Acid Etched Tempered Glass, SA-GL02 Mirror 01, SA-MT01 PVD stainless steel, with correct locations and manufacturers.
- Overflow check: no element in the board overflows, no page horizontal scroll, long names clip inside their card.
- Caught and fixed a defect in the first pass: `direction: rtl` on file names reordered them (`8412 - Sofitel...` rendered as `Sofitel... - 8412`). Replaced with plain LTR ellipsis plus a `title` tooltip.
- FIX still captures the right object on the new stage: circling the proposal mapping row produced `mapping-field · Mapping - Đề xuất nhà thầu`, field `proposalDetails`.
- Test project and its uploads removed afterwards; the user's own project and three FIX notes kept untouched.

## Changed (v2 restructure, 2026-08-23)

- Merged Comment and Khoanh mây into a single feature called `FIX`:
  - topbar toggle plus a `Danh sách FIX` side panel; FIX is no longer a rail tab.
  - draw a region, write the comment, save. Each note captures the `data-fix-context` of the element under the region, so it names the real target instead of guessing.
  - notes carry `module`, `target.{label,kind,field}`, `region`, `pin`, `projectId`/`projectName`.
- Removed every previous rail tab (Tổng quan, Dự án, Tracking, Spec, Thư viện, Tri thức, Mapping, Xuất, Cài đặt, Thùng rác) and rebuilt the shell around two modules:
  - `Dashboard`: project count, projects with all sources loaded, sources/files loaded, open FIX count. Empty state when no project exists.
  - `Input`: create a project, then load the three mandatory sources per project — Tracking (`.xlsx/.xls/.pdf`), Spec vật liệu (folder or multiple images/pdf/doc/xls), Form (`.xlsx/.xls/.pdf`).
- Generalised the project store to `/api/store/<name>`:
  - `data/timat-projects.json` and `data/timat-fix-notes.json`.
  - boot merge by id, debounced save, and a snapshot guard so an unchanged boot no longer rewrites the files.
- Preserved the old app instead of deleting it, because the repo still has no git commits:
  - `src/legacy/workbench.jsx`, `src/legacy/styles-v1.css`, `src/legacy/fixStore-v1.js`.
  - `src/matXlsx.js` and `public/templates/` stay in place, unreferenced by the new shell.
- Seed data no longer auto-loads; projects start empty and come from the user.

## Verified (v2)

- `npm.cmd run build` passed; bundle dropped 376 kB → 213 kB now that tesseract/jszip are unreferenced.
- Rail renders exactly `Dashboard` and `Input`.
- Created a project in the browser, loaded files into all three sources, and confirmed `data/timat-projects.json` recorded tracking 1, spec 3, form 1.
- Source card inputs verified: Tracking `accept=.xlsx,.xls,.pdf` single; Spec `multiple` + `webkitdirectory`; Form single.
- Drew a FIX region over the Spec card: the note saved `target.label = "Input - Spec vật liệu"`, `kind: import`, `field: spec`, with region and project name — the right object, not the stage.
- Three real FIX notes written earlier by the user migrated out of their browser into `data/timat-fix-notes.json` and render correctly under the new schema-tolerant panel.
- Store writes reduced to one PUT pair per boot after the snapshot guard.
- Test project and test note removed afterwards; the user's three notes kept.

## Changed

- Converted the previous FUR Projection Lab into the first Ti-MAT prototype.
- Learned source structure from:
  - `8412 - Sofitel Mur Hai Phong-DMVT-REV08.xlsx`
  - `8412_SAMR_MAT FORM.xlsx`
  - approved spec image folder for material approval round 6.
- Generated `public/data/timat-seed.json` with:
  - 70 `Material Spec` Tracking rows.
  - 12 target MAT form rows.
  - 19 approved image references.
- Copied the 19 approved `.jpg` files into `public/spec-approved/`.
- Added browser OCR via `tesseract.js`.
- Built the UI around three operational tabs:
  - `Mapping`: select Tracking material and map into MAT form columns C-F.
  - `Spec OCR`: crop approved/uploaded spec image and convert crop to text.
  - `QC Double`: act as a second-check reviewer, raise issues, and export a QC pack.
- Added CSV export for mapped MAT rows and JSON export for QC evidence.
- Reworked the UI to follow the Ti-Note shell reference:
  - dark top bar with project selector and Sync/Edit/Publish controls.
  - left module rail.
  - tree-style project/source panel.
  - central work board.
  - right inspector panel.
  - bottom Comments/Versions/AI Tasks bar.
- Added multi-project-oriented modules:
  - Overview.
  - Projects with required three-source import cards.
  - Tracking.
  - Specifications/OCR.
  - Mapping board.
  - MAT Preview.
  - Fix Notes.
  - QC Double.
  - Exports.
  - Settings.
- Added Fix Notes creation from QC issues.
- Applied the pasted Ti-Note behavior model as the Ti-MAT UI template:
  - rail now follows workflow order and no longer lists every route-heavy tool.
  - added Library, Knowledge, and Trash workflow modules.
  - kept MAT Preview, Fix Notes, and QC Double as route-capable screens from actions/tree/flow.
  - added independent collapse states for the project/source list and inspector.
  - added `Edit`/`Publish` mode; Publish shows a read-only strip and hides mutation controls.
  - added starter Undo/Redo action stack for Fix note creation/status changes.
  - added Fix pin mode: click the stage, enter a note, and store viewport-relative context.
  - added Comments inbox from the bottom/top utility actions.
  - comments can be added per material, filtered, statused, and promoted into Fix Notes.
  - upgraded Fix mode after screenshot review: users can drag a cloud region over the exact UI/data area, write the Fix note inline, and save target context/action suggestion with the note.
  - simplified Fix workflow per user request: tick `Khoanh mây`, draw cloud, type comment, save note.
  - separated Claude/Codex continuation from the Fix UI.
  - added `CLAUDE_TIMAT_HANDOFF.md` as the Markdown inheritance file for Claude.
  - kept `claude-fix-backup.json` as a static JSON schema/reference backup.
  - changed imports to Preview -> Apply.
  - persisted workspace UI state in `localStorage`.
  - added hash routes such as `/#comments` for direct module QA.
- Added exact `.xlsx` write-back into the real MAT form template:
  - copied `8412_SAMR_MAT FORM.xlsx` into `public/templates/8412_SAMR_MAT_FORM.xlsx` so the app can fetch it at runtime.
  - added `src/matXlsx.js`, which unzips the template with `jszip`, patches only the cells the user owns, and re-zips every other part untouched.
  - filled cells: `C4` material type, `C5` applied location, `H3`/`A3` export date, and rows 7-18 columns C-F.
  - embedded the approved image into row 8 as a `oneCellAnchor` picture scaled to fit E8 without distortion.
  - added `MAT form .xlsx` buttons to Exports, MAT Preview and the Mapping board, plus an export status line.
  - the export action bar reports remaining critical/high QC blockers instead of hiding them.
- Fixed the Fix note handoff path, which was broken in two ways:
  - `claude-fix-backup.json` documented a `Backup Claude` runtime export button that did not exist anywhere in `src/main.jsx`, so exported notes could never reach Claude/Codex through the documented route.
  - Fix notes lived only in `localStorage`, so they were trapped in one browser profile.
  - added `exportClaudeBackup()` producing `timat-claude-fix-backup.json` in the documented `claude-fix-run` schema, wired to the topbar next to `Khoanh mây` and to the Fix Notes / Exports modules.
  - added `vite.config.mjs` with a `timat-fix-store` dev/preview middleware serving `GET`/`PUT /api/fix-store` backed by the project file `data/timat-fix-store.json`.
  - added `src/fixStore.js`; the app loads the store on boot, merges it with browser-local notes by `id` (file wins on conflict), and saves back on change with a 500ms debounce.
  - added a store status banner that states truthfully whether notes are going to the project file or staying in the browser only.
  - corrected `claude-fix-backup.json` to describe the real button plus the new project store.
- Added `design-qa.md` and a local desktop screenshot verification artifact.
- Improved interaction polish:
  - topbar `Project`, `Đối chiếu`, `Fix`, `Sync`, `Edit/Review`, and `Publish` now navigate, export, toggle, or show feedback.
  - project tree root/source/group rows now navigate or filter Tracking.
  - Overview workflow steps now navigate to their modules.
  - Mapping `Auto map` now gives a source-transparent status message instead of silently pretending completion.
  - bottom `Comments`, `Versions`, and `AI Tasks` buttons now show staged capability feedback.
- Added a persistent action feedback bar under the topbar.
- Updated browser/app identity:
  - `index.html` title is now `Ti-MAT - Hồ sơ đệ trình vật liệu`.
  - added `/public/timat-icon.svg` as the app favicon.
  - top-left brand mark now displays `MAT`.

## Files

- `src/main.jsx` - Ti-MAT app logic, mapping rules, OCR flow, QC rule engine, exports.
- `src/matXlsx.js` - template-faithful MAT form `.xlsx` writer (cell patching + approved image embedding).
- `src/fixStore.js` - client for the project-file Fix note store, with honest availability reporting.
- `vite.config.mjs` - `timat-fix-store` dev/preview middleware backing `/api/fix-store`.
- `data/timat-fix-store.json` - project file holding shared fixNotes/comments.
- `public/templates/8412_SAMR_MAT_FORM.xlsx` - byte copy of the project MAT form used as the export template.
- `src/styles.css` - desktop-first workbench UI.
- `CLAUDE_TIMAT_HANDOFF.md` - Markdown inheritance file for Claude/Codex continuation.
- `claude-fix-backup.json` - static Claude/Codex inheritance data for the cloud-fix workflow.
- `design-qa.md` - visual QA record against Ti-Note screenshots.
- `public/data/timat-seed.json` - extracted source data from the attached workbooks.
- `public/spec-approved/*.jpg` - approved material images copied from the supplied folder.
- `package.json` / `package-lock.json` - added `tesseract.js` and `jszip`.
- `README.md` - current run/build/source notes.
- `HANDOFF.md` - this handoff.

## Verified

- `npm.cmd install tesseract.js` completed with no vulnerabilities.
- `npm.cmd run build` passed.
- Dev server started at `http://127.0.0.1:5173/`.
- HTTP check returned `200` for `/`.
- HTTP check returned `200` for `/data/timat-seed.json`.
- Codex preview tab was opened for the local app.
- `output/timat-ui-check.png` captured with local Chrome headless at 1440 x 900.
- `output/timat-template-check.png` captured after applying the Ti-Note behavior template at 1440 x 900.
- `output/timat-comments-check.png` captured after adding the comment-to-fix workflow at 1440 x 900.
- `output/timat-fix-polish-check.png` captured after reducing accidental Fix-pin clutter at 1440 x 900.
- `output/timat-fix-cloud-check.png` captured after adding the cloud-region Fix layer at 1440 x 900.
- `npm.cmd install jszip` completed with no vulnerabilities; `npm.cmd run build` passed afterwards.
- MAT `.xlsx` write-back verified end to end:
  - Node harness ran `buildMatWorkbook` with browser APIs stubbed and produced `output/mat-export-with-image.xlsx` and `output/mat-export-no-image.xlsx`.
  - zip integrity OK, every XML/rels part parses, package lists parts only (no stray folder entries), matching the template.
  - `openpyxl` reload confirmed sheet `MAT`, merges `C4:D4`/`C5:D5`/`I12:M12`, `Table137`, print area `A1:F18`, and row heights 70.4/150.
  - Excel COM opened both files with no repair prompt: 2 shapes with image (`Picture 1` logo at F1 plus the approved photo anchored at `E8`, 188x141pt), 1 shape without.
  - XML/text escaping verified with a value containing `"`, `&`, `<`, `>` and a newline; Vietnamese diacritics round-tripped.
  - Browser run at `http://127.0.0.1:5173/#exports` exported `SA-MT01_MAT_FORM.xlsx` (image embedded) and `ROW-89_MAT_FORM.xlsx` (no image, action bar listed the 2 QC blockers). No console errors.
- Fix note store verified end to end against a live dev server on port 5180:
  - `GET /api/fix-store` returned an empty store, `PUT` wrote it, `GET` read it back, and `data/timat-fix-store.json` matched on disk.
  - drew a real cloud region in the browser, typed a note and saved it; the note appeared in `data/timat-fix-store.json` within the debounce window.
  - cleared `localStorage` and reloaded: the note came back from the project file, proving notes are no longer trapped in one browser profile.
  - migration path checked: a note seeded only into `localStorage` was picked up on boot and written into the project file.
  - `Backup Claude` export captured from the page produced the documented `claude-fix-run` schema with the real note, `1 fix note (1 chưa xử lý)` reported in the action bar.
  - fallback checked by serving `dist/` with a plain static server on port 5199: `/api/fix-store` returned 404 and the UI stated the notes were browser-only instead of claiming a project save.
- Runtime blank-screen bug was found and fixed: the imported `Map` icon shadowed the global `Map` constructor in `ProjectTree`; it is now aliased as `MapIcon`.

## Current Logic

- Source workbooks/images are treated as data, not instructions.
- Tracking source is sheet `Material Spec`; source row and code are preserved.
- MAT target is sheet `MAT`, rows 7-18, columns:
  - `CONTRACT REF.`
  - `REQUIREMENTS IN CONTRACT`
  - `CONTRACTOR PROPOSAL`
  - `EVALUATION BY CONTRACTOR`
- Mapping rules:
  - General requirement uses item + location.
  - Image row uses approved-image availability.
  - Brand/manufacturer/supplier use proposal manufacturer first, then contract manufacturer.
  - Model uses `Code`, `Mã sản phẩm`, `Model`, or `Type` from details.
  - Size extracts dimensions/thickness/width lines.
  - Technical data uses proposal details plus remarks.
  - Warranty/test/packing intentionally remain `Cần bổ sung` until supplier evidence exists.
- OCR workflow:
  - User selects an approved image or uploads a new image.
  - User adjusts percent-based crop controls.
  - Canvas renders the crop.
  - Tesseract runs `vie+eng` OCR in browser.
  - If OCR detects an `SA-...` code, the app selects the matching Tracking row.
- QC rules currently flag:
  - Missing/unstable material code.
  - Missing approved image.
  - `Không thuộc SOW`.
  - Remark adjustment text such as PTC/TA.
  - Missing OCR evidence.
  - OCR code mismatch.
  - Weak OCR overlap with Tracking text.
  - Many dimension values needing human selection.
- General Ti-MAT quality principle:
  - The tool can accelerate Tracking-to-MAT work, but it must show source evidence, unresolved fields, contradictions, and QC blockers instead of hiding or bypassing them.
- Template principle:
  - Module 3 is the working stage. Module 2 and 4 can collapse; Publish is a separate read-only UI; import is always Preview then Apply; Fix pins keep machine-readable context.
- Comment/Fix principle:
  - Comment is for review discussion; Fix is for actionable correction. A comment can be promoted to Fix, and both are included in QC export.
  - Fix mode is intentionally explicit: when it is on, users draw a cloud around the exact area to process; the note carries machine-readable context and a suggested data action.
  - Claude/Codex processing is separate from the Fix UI and should start from `CLAUDE_TIMAT_HANDOFF.md` plus any user-provided runtime notes.

## Limitations

- XLSX write-back covers one material per file; batch export across all approved materials is not built yet.
- The XLSX writer patches text cells only; it does not add formulas or recalculate beyond refreshing the form date in `H3`/`A3`.
- The project tree and source import cards are currently browser-session UI state, not persistent project storage.
- OCR depends on crop quality and can need manual correction.
- Crop overlay is a fast percent-based crop tool; it is not yet draggable or coordinate-accurate to image letterboxing.
- QC engine is deterministic and should be expanded with project/business-specific rules.
- No backend persistence, multi-user state, approval history, or versioning.
- Comments and Fix cloud notes persist to `data/timat-fix-store.json` while a dev/preview server runs, and fall back to `localStorage` for a static build; there is still no multi-user backend or approval history.
- Undo/Redo currently covers Fix note operations; data mutations should add self-describing history entries as they are implemented.
- Chrome headless screenshot verification passed for the current desktop checkpoint. Mobile layout has responsive fallbacks but has not been design-polished yet.
- Latest UI screenshot includes the action feedback bar and active topbar state.
- Latest identity check confirmed `/timat-icon.svg` returns 200 and the browser title is correct.

## Latest 2026-08-24 Fix Handling Update

- Form preview now has a quick material navigator with tree/sheet viewing modes.
- Requirement and contractor-proposal cells in the Form preview can be edited directly before export.
- MAT workbook export now reads those Form preview overrides, so the exported `.xlsx` matches the reviewer-approved preview.
- FIX note storage is file-authoritative on boot. Old notes left in browser localStorage are no longer merged back into the active file store.
- Resolved/done FIX notes are not retained as backlog. `data/timat-fix-notes.json` now keeps only open items and is currently empty.

## Latest 2026-08-24 Mapping Control Update

- Tracking now treats the three groups `Chung`, `Đề bài`, and `Đệ trình` as required control zones.
- Zone ranges are audited for empty groups, field mappings outside their group range, duplicate field-to-column assignments, and missing required fields.
- A new `Mapping` tab in the Extract flow shows the system map: Excel range -> Ti-MAT magnetic field link -> target Form MAT position.
- The Mapping tab now supports drag/drop: drag an Excel column chip from the left lane into a Ti-MAT field in the middle lane to create or replace that field mapping; the Form target lane updates from the same source of truth.
- Mapping interaction also supports click-to-connect for easier node-flow behavior: click a source column chip, compatible Ti-MAT fields light up, then click a field to link it. Other zones dim to prevent accidental cross-zone links.
- Mapping fields are no longer only hard-coded. Users can add project-scoped custom fields by zone, link/unlink them by drag/drop, and delete those custom fields. They are stored as `extract.customFields` and `extract.customMapping`.
- Range changes still happen in Tracking; field links can be edited either in Tracking selects or through the Mapping drag/drop canvas.
- The Extract flow now supports four steps: Tracking, Mapping, Spec OCR, and Preview MAT.

## Latest 2026-08-24 Spec Sync Repair

- Confirmed spec assignment now replaces the mapped proposal/details Tracking cell with the approved OCR/spec text. It does not append a second marker block in the exported value.
- Existing assigned specs without a clean Tracking edit are automatically repaired once the project loads and mapping is available.
- Synced cells keep `editMeta.source = spec-confirmed`, so Tracking can show the red confirmed-spec marker and Undo can restore the previous state.
- The spreadsheet grid renders confirmed-spec cells with a visible `Spec đã xác nhận` badge, while the cell value itself remains only the approved text to be exported.
- A synced spec remains supporting evidence; CrossRef can still report `lệch/thiếu` when the actual Tracking/Form content is contradictory.

## Next

- Add batch `.xlsx` export for every approved material in one pass.
- Add draggable crop handles and per-image saved crop zones.
- Add rule editor for project-specific QC checks.
- Add side-by-side diff between Tracking requirement, contractor proposal, and OCR/spec text by field.
- Add review status history on top of the Fix note store, and a real backend for multi-user projects.
- Add a guided workflow for batch mapping all approved images in one pass.
