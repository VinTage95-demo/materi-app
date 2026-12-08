import { readWorkbook, releaseWorkbook } from './xlsx.js';
import { matchFormRow, NA } from './matForm.js';
import { normalize } from './tracking.js';

/*
 * Double check.
 *
 * A second pair of eyes on a dossier that is about to go out. The reviewer
 * points Ti-MAT at a MAT file covering the same materials — the revision the
 * owner approved last time, a colleague's copy, the file that came back with
 * comments — and Ti-MAT lays it next to what was just exported and says where
 * the two disagree.
 *
 * It reports differences. It does not decide which side is right: only the
 * reviewer knows whether the other file is newer, stale, or simply wrong. So
 * every finding names both values and stops there.
 *
 * Both files are read the same way, by what the sheet says rather than by cell
 * address, so a reference built from a different revision of the form still
 * lines up: the header row is found by its column captions, and each item row
 * is matched to a MAT field by its label.
 */

/** Columns of a MAT sheet, found by their captions rather than by position. */
const COLUMN_CAPTIONS = [
  { key: 'contractRef', label: 'Mục hợp đồng', match: ['contract ref', 'muc hop dong'] },
  { key: 'requirement', label: 'Yêu cầu theo hợp đồng', match: ['requirements in contract', 'yeu cau theo hop dong'] },
  { key: 'proposal', label: 'Đệ trình của nhà thầu', match: ['contractor proposal', 'de trinh cua nha thau'] },
  { key: 'evaluation', label: 'Đánh giá', match: ['evaluation', 'danh gia'] },
];

function findLayout(rows) {
  for (let index = 0; index < Math.min(rows.length, 40); index += 1) {
    const row = rows[index] || [];
    const columns = {};
    row.forEach((cell, column) => {
      const text = normalize(cell);
      if (!text) return;
      COLUMN_CAPTIONS.forEach((caption) => {
        if (columns[caption.key] === undefined && caption.match.some((needle) => text.includes(needle))) {
          columns[caption.key] = column;
        }
      });
    });
    if (columns.requirement !== undefined && columns.proposal !== undefined) {
      // The label column is the one holding "ITEM/ MỤC", just left of the answers.
      const labelColumn = row.findIndex((cell) => {
        const text = normalize(cell);
        return text && (text.includes('item') || text.includes('muc'));
      });
      return { headerRow: index, columns, labelColumn: labelColumn >= 0 ? labelColumn : 1 };
    }
  }
  return null;
}

/*
 * Which material a MAT sheet is about.
 *
 * Ti-MAT names each sheet after the code, but a dossier issued for a single
 * material is usually one sheet called "MAT" — the code lives in the Material
 * Type caption instead. So the caption is read first and the sheet name is the
 * fallback, which is what lets a one-material reference file line up against a
 * seventy-sheet export.
 */
const CODE_PATTERN = /\b[A-Z]{2,4}-[A-Z]{1,4}\d{1,3}[A-Z]?\b/;

function materialCodeOf(rows, sheetName) {
  for (let index = 0; index < Math.min(rows.length, 8); index += 1) {
    const row = rows[index] || [];
    for (let column = 0; column < row.length; column += 1) {
      const text = normalize(row[column]);
      if (!text || (!text.includes('material type') && !text.includes('loai vat lieu'))) continue;
      // The value sits to the right of the caption, one cell or a few.
      for (let at = column + 1; at < Math.min(row.length, column + 4); at += 1) {
        const hit = CODE_PATTERN.exec(String(row[at] || '').toUpperCase());
        if (hit) return hit[0];
      }
    }
  }
  const fromName = CODE_PATTERN.exec(String(sheetName || '').toUpperCase());
  if (fromName) return fromName[0];
  /*
   * Not every material has a code — the accessories sheet names them in words.
   * The sheet name still identifies the material, so it becomes the key rather
   * than the sheet being dropped from the comparison entirely.
   */
  const name = String(sheetName || '').trim();
  return name ? name.toUpperCase() : null;
}

/** One MAT sheet reduced to {formRowKey -> {contractRef, requirement, proposal, evaluation}}. */
function readSheet(rows) {
  const layout = findLayout(rows);
  if (!layout) return null;
  const values = new Map();
  const labels = new Map();

  for (let index = layout.headerRow + 1; index < rows.length; index += 1) {
    const label = (rows[index] || [])[layout.labelColumn] || '';
    if (!label.trim()) continue;
    const formRow = matchFormRow(label);
    if (!formRow || values.has(formRow.key)) continue;
    const cells = {};
    Object.entries(layout.columns).forEach(([key, column]) => {
      cells[key] = ((rows[index] || [])[column] || '').trim();
    });
    values.set(formRow.key, cells);
    labels.set(formRow.key, formRow.label);
  }
  return { layout, values, labels };
}

/*
 * Values that mean "nothing here". A cell reading N/A and a cell left blank say
 * the same thing, and flagging that as a difference would bury the real ones.
 */
function isEmptyish(value) {
  const text = normalize(value);
  return !text || text === normalize(NA) || text === 'n/a' || text === '-';
}

/*
 * Whitespace and line breaks differ freely between two files that mean the same
 * thing — one wraps a spec across lines where the other runs it together. Case
 * and Vietnamese accents are already handled by `normalize`.
 */
function sameValue(a, b) {
  if (isEmptyish(a) && isEmptyish(b)) return true;
  return normalize(String(a).replace(/\s+/g, ' ')) === normalize(String(b).replace(/\s+/g, ' '));
}

/**
 * Compare two MAT workbooks.
 *
 * @param {ArrayBuffer} exportedBuffer  the file Ti-MAT just produced
 * @param {ArrayBuffer} referenceBuffer the file being checked against
 * @returns a per-material list of differences, plus what each side covers
 */
export async function doubleCheck(exportedBuffer, referenceBuffer, { exportedName = '', referenceName = '' } = {}) {
  const [mine, theirs] = await Promise.all([
    readWorkbook(exportedBuffer, exportedName),
    readWorkbook(referenceBuffer, referenceName),
  ]);

  try {
    const index = (workbook) => {
      const out = new Map();
      const unmatched = [];
      workbook.sheets.forEach((sheet) => {
        const read = readSheet(sheet.rows);
        if (!read) return;
        const code = materialCodeOf(sheet.rows, sheet.name);
        if (!code) { unmatched.push(sheet.name); return; }
        if (!out.has(code)) out.set(code, { code, sheet: sheet.name, ...read });
      });
      out.unmatched = unmatched;
      return out;
    };

    const left = index(mine);
    const right = index(theirs);

    const shared = [...left.keys()].filter((key) => right.has(key));
    const onlyMine = [...left.keys()].filter((key) => !right.has(key)).map((key) => left.get(key).code);
    const onlyTheirs = [...right.keys()].filter((key) => !left.has(key)).map((key) => right.get(key).code);

    const materials = shared.map((key) => {
      const a = left.get(key);
      const b = right.get(key);
      const rowKeys = [...new Set([...a.values.keys(), ...b.values.keys()])];
      const rows = [];

      /*
       * Every row is returned, not only the differing ones. The reviewer reads
       * a difference against what surrounds it — a changed thickness means one
       * thing next to a matching finish and another next to a changed brand —
       * so the whole form is laid out and the differences marked within it.
       */
      rowKeys.forEach((rowKey) => {
        const mineCells = a.values.get(rowKey);
        const theirCells = b.values.get(rowKey);
        const label = a.labels.get(rowKey) || b.labels.get(rowKey) || rowKey;
        const kind = !mineCells ? 'chi-co-ban-doi-chieu'
          : !theirCells ? 'chi-co-ban-xuat'
            : 'ca-hai';

        const fields = COLUMN_CAPTIONS.map((caption) => {
          const mine = mineCells?.[caption.key] || '';
          const theirs = theirCells?.[caption.key] || '';
          return {
            key: caption.key,
            label: caption.label,
            mine,
            theirs,
            same: kind === 'ca-hai' ? sameValue(mine, theirs) : false,
          };
        });

        rows.push({
          key: rowKey,
          label,
          kind,
          fields,
          differing: fields.filter((field) => !field.same),
        });
      });

      const differingRows = rows.filter((row) => row.differing.length);
      return {
        code: a.code,
        sheet: a.sheet,
        referenceSheet: b.sheet,
        rows,
        differingRows,
        same: differingRows.length === 0,
      };
    });

    return {
      materials,
      differing: materials.filter((material) => !material.same),
      onlyMine,
      onlyTheirs,
      unreadable: { mine: left.unmatched || [], theirs: right.unmatched || [] },
      counts: {
        shared: shared.length,
        same: materials.filter((material) => material.same).length,
        differing: materials.filter((material) => !material.same).length,
        onlyMine: onlyMine.length,
        onlyTheirs: onlyTheirs.length,
        differingCells: materials.reduce((sum, material) => sum
          + material.differingRows.reduce((inner, row) => inner + row.differing.length, 0), 0),
        differingRows: materials.reduce((sum, material) => sum + material.differingRows.length, 0),
      },
    };
  } finally {
    releaseWorkbook(mine);
    releaseWorkbook(theirs);
  }
}
