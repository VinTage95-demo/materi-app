import {
  guessHeaderRow, sheetColumns, headerColours, bannersAbove, pickDataSheet,
} from '../xlsx.js';
import {
  ZONES, zoneFields, guessZones, guessZoneMapping, zoneOfColumn, normalize,
} from '../tracking.js';
import { formRows, matchFormRow, readsOf, LOCKED_FILLS } from '../matForm.js';
import { columnLetter, readRange } from './graph.js';

/*
 * Cây nguồn dữ liệu, và cách nó thành node trên canvas.
 *
 * Mỗi loại nguồn là một thư mục lớn. Nạp file vào thì file tự bung ra thành
 * những gì thật sự có bên trong. Cây giữ *mọi thứ*; canvas chỉ giữ những gì
 * đang được map.
 *
 * Trên canvas, một node là **một bảng**, không phải một toạ độ: thẻ mang tên
 * sheet, bên trong liệt kê từng trường kèm nội dung thật, mỗi trường có cổng
 * nối riêng. Mười bốn node rời mang mười bốn toạ độ thì không ai nhớ nổi mình
 * đang nối gì với gì.
 */

export const FOLDERS = [
  {
    id: 'tracking',
    label: 'Tracking',
    hint: 'Danh mục vật liệu theo hợp đồng',
    accept: '.xlsx,.xlsm,.xltx,.xltm,.xlsb,.xls,.csv,.tsv',
  },
  {
    id: 'spec',
    label: 'Spec vật liệu',
    hint: 'Tờ spec của nhà cung cấp',
    accept: '.xlsx,.xlsm,.xls,image/*,.pdf',
  },
  {
    id: 'form',
    label: 'Form mẫu',
    hint: 'Bố cục hồ sơ đầu ra',
    accept: '.xlsx,.xlsm,.xltx,.xltm',
  },
];

/*
 * Định danh bền.
 *
 * Id dựng từ *tên* file chứ không từ một số ngẫu nhiên lúc nạp. Nhờ vậy nạp
 * lại đúng file đó lần sau vẫn ra đúng id cũ, và mọi đường nối đã vẽ vẫn còn
 * nguyên — cập nhật nguồn không bắt người dùng làm lại từ đầu.
 */
export const fileKey = (folderId, name) => `${folderId}:${normalize(name).replace(/\s+/g, '-')}`;
export const tableId = (fileId, sheetName) => `tbl::${fileId}::${sheetName}`;
export const TRACKING_TABLE = 'tbl::tracking';
export const TRACKING_GROUPS = ['common', 'contract', 'agreement', 'proposal', 'review'];
export const TRACKING_GROUP_PREFIX = `${TRACKING_TABLE}::`;
export const FORM_TABLE = 'tbl::form';
export const OUTPUT_TABLE = FORM_TABLE;

export const trackingGroupTableId = (group) => `${TRACKING_GROUP_PREFIX}${group}`;
export const isTrackingSource = (id) => id === TRACKING_TABLE || String(id || '').startsWith(TRACKING_GROUP_PREFIX);
export function trackingSourceForField(fieldKey, sourceIds = null) {
  const group = String(fieldKey || '').split('.')[0];
  const grouped = TRACKING_GROUPS.includes(group) ? trackingGroupTableId(group) : TRACKING_TABLE;
  if (!sourceIds) return TRACKING_TABLE;
  if (sourceIds.has(grouped)) return grouped;
  if (sourceIds.has(TRACKING_TABLE)) return TRACKING_TABLE;
  return grouped;
}

/* ------------------------------------------------------- bung một workbook */

export function explodeWorkbook(folderId, file, workbook) {
  const dataSheet = pickDataSheet(workbook.sheets) || workbook.sheets[0];

  const sheets = workbook.sheets.map((sheet) => {
    const isData = sheet === dataSheet;
    const headerRow = guessHeaderRow(sheet.rows);
    const columns = sheetColumns(sheet.rows, headerRow, sheet.images);
    const zones = isData ? guessZones(sheet.rows, headerRow, columns, headerColours(sheet, headerRow), bannersAbove(sheet, headerRow)) : null;
    const firstDataRow = headerRow + 2;
    const lastDataRow = sheet.rows.length;

    const children = columns.filter((column) => !column.blank).map((column) => {
      const letter = columnLetter(column.index);
      return {
        id: `${file.id}::${sheet.name}::${letter}`,
        kind: 'column',
        label: column.label || `Cột ${letter}`,
        ref: `${letter}${firstDataRow}:${letter}${lastDataRow}`,
        letter,
        columnIndex: column.index,
        zone: zones ? zoneOfColumn(column.index, zones) : null,
        fileId: file.id,
        fileName: file.name,
        sheetName: sheet.name,
        folderId,
      };
    });

    return {
      id: `${file.id}::${sheet.name}`,
      kind: 'sheet',
      label: sheet.name,
      fileId: file.id,
      fileName: file.name,
      sheetName: sheet.name,
      folderId,
      headerRow,
      zones,
      rowCount: sheet.rows.length,
      isData,
      children,
    };
  });

  return {
    id: file.id,
    kind: 'file',
    label: file.name,
    fileId: file.id,
    folderId,
    sheetCount: sheets.length,
    children: sheets,
  };
}

export function explodeAsset(folderId, file) {
  return {
    id: file.id,
    kind: 'asset',
    label: file.name,
    fileId: file.id,
    folderId,
    children: [],
  };
}

/* ------------------------------------------------- node dạng bảng */

/**
 * Một sheet → một node bảng.
 *
 * `pick` chọn cột nào được đưa vào bảng: mặc định là những cột đã nhận được về
 * một trường của hồ sơ, vì đó là thứ người dùng thật sự map. Cột còn lại vẫn
 * nằm trong cây, thêm sau bằng một cú bấm.
 */
export function tableFromSheet(sheetBranch, rows, pick = null) {
  const columns = (sheetBranch.children || []).filter((c) => (pick ? pick.has(c.letter) : true));
  const fields = columns.map((column) => {
    const values = rows ? readRange(rows, column.ref, 60) : [];
    const filled = values.filter((v) => String(v).trim());
    return {
      key: column.letter,
      label: column.label,
      ref: column.ref,
      zone: column.zone,
      sample: filled[0] ? String(filled[0]).split('\n')[0].slice(0, 44) : '',
      filled: filled.length,
      total: values.length,
    };
  });

  return {
    id: tableId(sheetBranch.fileId, sheetBranch.sheetName),
    type: 'table',
    position: { x: 0, y: 0 },
    data: {
      kind: 'source',
      title: sheetBranch.sheetName,
      subtitle: sheetBranch.fileName,
      fileId: sheetBranch.fileId,
      sheetName: sheetBranch.sheetName,
      folderId: sheetBranch.folderId,
      fields,
    },
  };
}

/**
 * Bảng Tracking: những trường lớn mà Tracking đang có.
 *
 * Không phải cột thô. Nạp Tracking vào thì thứ xổ ra là *Mã vật liệu*, *Vị
 * trí*, *Nhà cung cấp* — tên mà người làm hồ sơ gọi hàng ngày — kèm cột Excel
 * nào đang cấp giá trị cho nó, để vẫn truy được về gốc.
 */
export function trackingTable(sheetBranch, rows, mapping, position = { x: 0, y: 0 }) {
  const fields = [];
  ZONES.forEach((zone) => {
    (zoneFields[zone.key] || []).forEach((field) => {
      const index = mapping[zone.key]?.[field.key];
      if (index === undefined) return;
      const letter = columnLetter(index);
      const column = (sheetBranch.children || []).find((c) => c.letter === letter);
      const values = rows && column ? readRange(rows, column.ref, 60) : [];
      const filled = values.filter((v) => String(v).trim());
      fields.push({
        key: `${zone.key}.${field.key}`,
        label: field.label,
        zone: zone.key,
        zoneLabel: zone.label,
        origin: column ? `${column.label} · ${column.ref}` : '',
        ref: column?.ref || '',
        sample: filled[0] ? String(filled[0]).split('\n')[0].slice(0, 42) : '',
        filled: filled.length,
        total: values.length,
      });
    });
  });

  return {
    id: TRACKING_TABLE,
    type: 'table',
    position,
    data: {
      kind: 'source',
      title: 'Tracking',
      subtitle: sheetBranch.fileName,
      fileId: sheetBranch.fileId,
      sheetName: sheetBranch.sheetName,
      folderId: 'tracking',
      fields,
    },
  };
}

export function trackingGroupTables(sheetBranch, rows, mapping, position = { x: 0, y: 0 }) {
  const base = trackingTable(sheetBranch, rows, mapping, position);
  return ZONES.map((zone, index) => {
    const fields = base.data.fields.filter((field) => field.zone === zone.key);
    if (!fields.length) return null;
    return {
      ...base,
      id: trackingGroupTableId(zone.key),
      position: { x: position.x, y: position.y + index * 150 },
      data: {
        ...base.data,
        title: zone.label,
        subtitle: `Tracking · ${sheetBranch.fileName}`,
        groupKey: zone.key,
        groupLabel: zone.label,
        fields,
      },
    };
  }).filter(Boolean);
}

export function splitTrackingGroups(nodes, sheetBranch, rows, mapping, position = { x: 0, y: 0 }) {
  const sourceIds = new Set((nodes || []).map((node) => node.id));
  if (!sourceIds.has(TRACKING_TABLE) || [...sourceIds].some((id) => String(id).startsWith(TRACKING_GROUP_PREFIX))) return nodes;
  const old = (nodes || []).find((node) => node.id === TRACKING_TABLE);
  const basePosition = old?.position || position;
  const groups = trackingGroupTables(sheetBranch, rows, mapping, basePosition);
  return [...(nodes || []).filter((node) => node.id !== TRACKING_TABLE), ...groups];
}


/*
 * Đọc bố cục thật của form mẫu.
 *
 * Form MAT là một bảng: mỗi mục là một dòng, mỗi dòng có hai cột trả lời — yêu
 * cầu theo hợp đồng và đệ trình của nhà thầu. Nên đích của một mapping không
 * phải "trường Thương hiệu" chung chung mà là **một ô cụ thể**: `D9` hay `E9`.
 * Chừng nào chưa nói rõ ô nào thì vẫn còn một bước đoán giữa canvas và file
 * xuất ra, và người dùng không kiểm soát được.
 */
const FORM_COLUMNS = [
  { side: 'contractRef', label: 'Mục hợp đồng', match: ['contract ref', 'muc hop dong'] },
  { side: 'contract', label: 'Yêu cầu theo HĐ', match: ['requirements in contract', 'yeu cau theo hop dong'] },
  { side: 'proposal', label: 'Đệ trình', match: ['contractor proposal', 'de trinh cua nha thau'] },
  { side: 'evaluation', label: 'Đánh giá', match: ['evaluation', 'danh gia'] },
];

export function readFormLayout(workbook) {
  const sheet = pickDataSheet(workbook.sheets) || workbook.sheets[0];
  const rows = sheet.rows || [];

  for (let index = 0; index < Math.min(rows.length, 40); index += 1) {
    const row = rows[index] || [];
    const columns = {};
    row.forEach((cell, at) => {
      const text = normalize(cell);
      if (!text) return;
      FORM_COLUMNS.forEach((column) => {
        if (columns[column.side] === undefined && column.match.some((needle) => text.includes(needle))) {
          columns[column.side] = at;
        }
      });
    });
    if (columns.contract === undefined && columns.proposal === undefined) continue;

    const labelColumn = row.findIndex((cell) => {
      const text = normalize(cell);
      return text && (text.includes('item') || text.includes('muc'));
    });

    /*
     * Khối trả lời là **dãy dòng liền nhau** khớp với một dòng form đã biết.
     *
     * Dừng ở dòng đầu tiên không khớp, vì ngay dưới khối này là băng tiêu đề
     * "PHƯƠNG ÁN THEO HỢP ĐỒNG" của phần so ảnh — đọc tiếp thì băng ấy hoá
     * thành hai ô đích không bao giờ nhận được dữ liệu. Những gì bị cắt được
     * đếm lại và báo ra, không cắt lặng lẽ.
     */
    const items = [];
    let dropped = 0;
    for (let at = index + 1; at < rows.length; at += 1) {
      const label = (rows[at] || [])[labelColumn >= 0 ? labelColumn : 1] || '';
      if (!label.trim()) continue;
      const formRow = matchFormRow(label);
      if (!formRow) {
        if (items.length) { dropped = rows.length - at; break; }
        continue;
      }
      /*
       * Ô tô cam của mẫu: bộ xuất giữ nguyên chữ của mẫu ở đó (`lockedCellRefs`).
       * Ghi lại chữ ấy để bàn mapping hiện đúng như file, không hiện giá trị
       * tính ra mà file sẽ không bao giờ chứa.
       */
      const locked = {};
      FORM_COLUMNS.forEach(({ side }) => {
        const col = columns[side];
        if (col !== undefined && LOCKED_FILLS.has(String(sheet.literalFills?.get(`${at}:${col}`) || '').toUpperCase())) {
          locked[side] = String((rows[at] || [])[col] ?? '');
        }
      });
      /* `text`: nguyên chữ ô ITEM (cả phần tiếng Anh) — câu đánh giá của bộ xuất ghép từ chữ này. */
      items.push({ row: at, label: label.split('/')[0].trim(), text: label, formRow: formRow.key, ...(Object.keys(locked).length ? { locked } : {}) });
    }
    return { sheetName: sheet.name, headerRow: index, columns, items, dropped };
  }
  return null;
}

/**
 * Bảng Form dựng từ chính file mẫu: mỗi dòng là **một ô đích thật**.
 *
 * Một mục của form sinh ra hai đích — ô yêu cầu và ô đệ trình — vì đó đúng là
 * hai ô khác nhau trong file. Nhờ vậy "3 nguồn cùng đổ vào" không còn là chuyện
 * mơ hồ: hai bên có ô riêng, và tranh nhau một ô mới là xung đột thật.
 */
export function formTableFromLayout(file, layout, position = { x: 420, y: 0 }) {
  const fields = [];
  layout.items.forEach((item) => {
    FORM_COLUMNS.forEach((column) => {
      const at = layout.columns[column.side];
      if (at === undefined) return;
      const cell = `${columnLetter(at)}${item.row + 1}`;
      fields.push({
        key: cell,
        label: item.label,
        origin: `${column.label} · ${cell}`,
        cell,
        side: column.side,
        formRow: item.formRow,
      });
    });
  });

  return {
    id: FORM_TABLE,
    type: 'table',
    position,
    data: {
      kind: 'output',
      title: 'Form MAT',
      subtitle: `${file.name} · ${layout.sheetName}`,
      fileId: file.id,
      sheetName: layout.sheetName,
      folderId: 'form',
      fields,
    },
  };
}

/**
 * Bảng Form: những trường lớn mà hồ sơ đầu ra đang hỏi.
 *
 * Mười bốn dòng của form MAT. Nạp form mẫu thật vào thì tên lấy từ chính file
 * đó; chưa nạp thì dùng bộ sẵn có, để người dùng nối được ngay.
 */
export function formTable(file, position = { x: 420, y: 0 }) {
  return {
    id: FORM_TABLE,
    type: 'table',
    position,
    data: {
      kind: 'output',
      title: 'Form MAT',
      subtitle: file ? file.name : 'Bộ trường mặc định',
      folderId: 'form',
      fields: formRows.map((row) => ({
        key: row.key,
        label: row.label.split(' / ')[0],
        origin: row.label.split(' / ')[1] || '',
        reads: readsOf(row),
      })),
    },
  };
}

export function outputBranch(file) {
  const fields = formRows.map((row) => ({
    id: `form::field::${row.key}`,
    kind: 'field',
    label: row.label,
    field: row.key,
    folderId: 'form',
  }));
  return {
    id: file ? file.id : 'form::default',
    kind: 'file',
    label: file ? file.name : 'Trường hồ sơ MAT (mặc định)',
    fileId: file?.id,
    folderId: 'form',
    children: [{
      id: `${file ? file.id : 'form::default'}::fields`,
      kind: 'sheet',
      label: `${fields.length} trường`,
      folderId: 'form',
      children: fields,
    }],
  };
}

/* ------------------------------------------- mapping MAT dựng sẵn */

/**
 * Hai bảng, và những đường nối Ti-MAT tự nhận ra được.
 *
 * Nguồn của mỗi dòng form đã khai trong `formRows[].reads`, nên đường nối ở
 * đây không phải phỏng đoán: nó đúng bằng thứ hàm dựng giá trị thật sự đọc.
 * Người dùng kéo lại hoặc xoá thoải mái — đây là bản nháp, không phải luật.
 */
export function seedFromTracking(folderId, file, workbook, branch) {
  const sheet = pickDataSheet(workbook.sheets) || workbook.sheets[0];
  const headerRow = guessHeaderRow(sheet.rows);
  const columns = sheetColumns(sheet.rows, headerRow, sheet.images);
  const zones = guessZones(sheet.rows, headerRow, columns, headerColours(sheet, headerRow), bannersAbove(sheet, headerRow));
  const mapping = guessZoneMapping(columns, zones, sheet.rows, headerRow);

  const sheetBranch = (branch.children || []).find((sb) => sb.sheetName === sheet.name);
  if (!sheetBranch) return { nodes: [], edges: [], sheetName: sheet.name };

  const sources = trackingGroupTables(sheetBranch, sheet.rows, mapping, { x: 0, y: 0 });
  const target = formTable(null, { x: 420, y: 0 });
  const have = new Set(sources.flatMap((source) => source.data.fields.map((f) => f.key)));
  const sourceIds = new Set(sources.map((source) => source.id));

  const edges = [];
  target.data.fields.forEach((field) => {
    (field.reads || []).filter((read) => have.has(read.from)).forEach((read) => {
      const sourceId = trackingSourceForField(read.from, sourceIds);
      edges.push({
        id: `${sourceId}:${read.from}->${target.id}:${field.key}`,
        source: sourceId,
        sourceHandle: read.from,
        target: target.id,
        targetHandle: field.key,
        data: { auto: true, note: '', rule: read.rule || '', arg: read.arg || '', when: read.when || '' },
      });
    });
  });

  return { nodes: [...sources, target], edges, sheetName: sheet.name, mapping, zones };
}
