import {
  normalize, ZONES, zoneFields, zoneOfColumn, normalizeZones, guessZoneMapping, buildRecords,
} from './tracking.js';
import { sheetColumns, dataRows, withEdits, imagesByCell, guessHeaderRow } from './xlsx.js';
import { explodeWorkbook, trackingTable, fileKey, TRACKING_TABLE } from './canvas/tree.js';

/*
 * Nạp bản Tracking mới của **cùng một dự án** — đồng bộ, không xoá.
 *
 * Trước đây nạp lại Tracking là `extract = null`: mất vùng, mapping, bàn mapping,
 * đơn mapping và mọi ô đã sửa tay. Lý do là cấu hình ghi bằng **toạ độ** — cột
 * số 5, ô "12:4" — và REV mới chỉ cần chèn một cột là mọi con số lệch.
 *
 * Ở đây toạ độ được **tra lại** thay vì vứt đi:
 *
 *   cột   so tiêu đề cũ ↔ mới theo thứ tự (dãy con chung dài nhất), nên chèn,
 *         xoá, đổi chỗ nhỏ đều nhận ra; cột đổi tên chỉ là *đoán* và phải được
 *         người dùng xác nhận
 *   dòng  ghép theo mã vật liệu; dòng không mã theo tên + số thứ tự; còn lại
 *         theo nguyên nội dung dòng
 *
 * Rồi mọi thứ mang toạ độ đi theo: vùng, mapping, trường tự thêm, ô sửa tay,
 * node Tracking trên bàn mapping, và khoá `row-N` của vật liệu không mã.
 *
 * Ô sửa tay trong Ti-MAT **thắng** file mới (quyết định của user 12/09): ô nào
 * file mới cũng đổi thì liệt kê ra, người dùng muốn thì chọn lấy giá trị file.
 * Cột đề bài cũng được cập nhật — đây là chính file Tracking gốc.
 *
 * Không đụng DOM, không đụng server: chạy được bằng node.
 */

/* ------------------------------------------------------------ so dãy */

/**
 * Ghép hai dãy khoá theo thứ tự: dãy con chung dài nhất.
 * @returns {number[]} `to[i]` là chỉ số bên `b` ghép với `a[i]`, -1 nếu không ghép được
 */
export function alignKeys(a, b) {
  const n = a.length;
  const m = b.length;
  const to = new Array(n).fill(-1);
  if (!n || !m) return to;

  /* Sheet khổng lồ: ghép tham lam theo thứ tự thay vì bảng n×m. */
  if (n * m > 30000000) {
    let j = 0;
    for (let i = 0; i < n && j < m; i += 1) {
      const at = b.indexOf(a[i], j);
      if (at >= 0) { to[i] = at; j = at + 1; }
    }
    return to;
  }

  const width = m + 1;
  const dp = new Uint32Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      dp[i * width + j] = a[i] === b[j]
        ? dp[(i + 1) * width + j + 1] + 1
        : Math.max(dp[(i + 1) * width + j], dp[i * width + j + 1]);
    }
  }
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { to[i] = j; i += 1; j += 1; }
    else if (dp[(i + 1) * width + j] >= dp[i * width + j + 1]) i += 1;
    else j += 1;
  }
  return to;
}

const words = (text) => new Set(normalize(text).split(/[^a-z0-9&]+/).filter((w) => w.length > 1));

function similarity(x, y) {
  const a = words(x);
  const b = words(y);
  if (!a.size || !b.size) return 0;
  let shared = 0;
  a.forEach((w) => { if (b.has(w)) shared += 1; });
  return shared / (a.size + b.size - shared);
}

/* ------------------------------------------------------------ tiêu đề */

const BLANK = '∅';
const headerText = (rows, headerRow, index) => String((rows[headerRow] || [])[index] || '').replace(/\s+/g, ' ').trim();

function headerList(rows, headerRow, images) {
  return sheetColumns(rows, headerRow, images).map((column) => {
    const label = headerText(rows, headerRow, column.index);
    return { index: column.index, label, key: normalize(label) || BLANK };
  });
}

/* Dòng tiêu đề của file mới = dòng mang nhiều tiêu đề cũ nhất; không thấy thì đoán như lần nạp đầu. */
function findHeaderRow(rows, oldKeys) {
  const wanted = new Set(oldKeys.filter((key) => key !== BLANK));
  let best = -1;
  let bestScore = 1;
  rows.slice(0, 40).forEach((row, at) => {
    const score = new Set((row || []).map((cell) => normalize(cell)).filter((key) => wanted.has(key))).size;
    if (score > bestScore) { best = at; bestScore = score; }
  });
  return { row: best >= 0 ? best : guessHeaderRow(rows), matched: best >= 0 ? bestScore : 0 };
}

/* Sheet của file mới: cùng tên nếu có, không thì sheet nào mang nhiều tiêu đề cũ nhất. */
function findSheet(workbook, oldName, oldKeys) {
  let best = null;
  workbook.sheets.forEach((sheet) => {
    const found = findHeaderRow(sheet.rows, oldKeys);
    const score = found.matched + (sheet.name === oldName ? 0.5 : 0);
    if (!best || score > best.score) best = { sheet, headerRow: found.row, score, matched: found.matched };
  });
  return best;
}

/* ------------------------------------------------------------ dòng */

function rowKeys(rows, columns) {
  const pickCell = (cells, col) => (col === undefined ? '' : normalize((cells || [])[col]));
  return rows.map((cells) => {
    const code = pickCell(cells, columns.code);
    if (code) return `c:${code}`;
    const item = pickCell(cells, columns.item);
    if (item) return `i:${item}#${pickCell(cells, columns.no)}`;
    const text = (cells || []).map((cell) => normalize(cell)).join('|').replace(/\|+$/, '');
    return text ? `s:${text}` : BLANK;
  });
}

/* ------------------------------------------------------------ nhãn */

/*
 * Mọi vùng **trừ** Chung — năm trường của Chung nằm thẳng trên bản ghi
 * (`code`, `item`…), không có tiền tố vùng.
 *
 * Đọc từ `ZONES` chứ không gõ tay danh sách (1.3.26): bản cũ gõ tay ba vùng và
 * bỏ sót Hợp đồng, nên mọi thay đổi ở cột Hợp đồng **không bao giờ** hiện trong
 * bảng xem trước — người dùng bấm áp mà không biết mình vừa đổi gì ở đó.
 */
const SIDE_ZONES = ZONES.map((zone) => zone.key).filter((key) => key !== 'common');

const FIELD_PATHS = [
  ['code', 'Mã'], ['item', 'Tên vật liệu'], ['location', 'Vị trí'], ['no', 'STT'], ['section', 'Nhóm'],
  ...SIDE_ZONES.flatMap((zone) => (zoneFields[zone] || [])
    .map((field) => [`${zone}.${field.key}`, `${ZONES.find((z) => z.key === zone).label} · ${field.label}`])),
];
const valueAt = (record, path) => String(path.split('.').reduce((node, key) => node?.[key], record) ?? '');

export const roleLabel = (role) => {
  const [zone, field] = role.split('.');
  const z = ZONES.find((item) => item.key === zone);
  const f = zoneFields[zone]?.find((item) => item.key === field);
  return `${z?.label || zone} · ${f?.label || field}`;
};

/* ------------------------------------------------------------ lập kế hoạch */

/**
 * So bản Tracking đang dùng với bản mới. Không áp gì — chỉ đo và bày ra.
 *
 * @param {object} input
 * @param {object} input.oldWorkbook  bản đang dùng, như `readWorkbook` trả về
 * @param {object} input.newWorkbook  bản vừa chọn
 * @param {string} input.newName      tên file mới
 * @param {object} input.extract      cấu hình trích lọc hiện tại của dự án
 */
export function planTrackingUpdate({ oldWorkbook, newWorkbook, newName, extract }) {
  if (!extract?.mapping) throw new Error('Dự án chưa có cấu hình trích lọc để đồng bộ.');
  const oldSheet = oldWorkbook.sheets.find((s) => s.name === extract.sheet) || oldWorkbook.sheets[0];
  const oldHeaderRow = extract.headerRow ?? 0;
  const oldHeaders = headerList(oldSheet.rows, oldHeaderRow, oldSheet.images);

  const found = findSheet(newWorkbook, oldSheet.name, oldHeaders.map((h) => h.key));
  const newSheet = found.sheet;
  const newHeaderRow = found.headerRow;
  const newHeaders = headerList(newSheet.rows, newHeaderRow, newSheet.images);

  /* Cột: ghép theo tiêu đề, rồi đoán đổi tên trong từng khoảng chưa ghép. */
  const to = alignKeys(oldHeaders.map((h) => h.key), newHeaders.map((h) => h.key));
  const takenNew = new Set(to.filter((j) => j >= 0));
  const renames = [];
  let i = 0;
  while (i < oldHeaders.length) {
    if (to[i] >= 0) { i += 1; continue; }
    const start = i;
    while (i < oldHeaders.length && to[i] < 0) i += 1;
    const left = start > 0 ? to[start - 1] : -1;
    const right = i < oldHeaders.length ? to[i] : newHeaders.length;
    const olds = oldHeaders.slice(start, i).filter((h) => h.key !== BLANK);
    const news = newHeaders.slice(left + 1, right).filter((h) => h.key !== BLANK && !takenNew.has(h.index));
    const pairs = [];
    olds.forEach((o) => news.forEach((n) => pairs.push({ o, n, score: similarity(o.label, n.label) })));
    pairs.sort((a, b) => b.score - a.score).forEach(({ o, n, score }) => {
      if (score < 0.2 || renames.some((r) => r.from === o.index || r.to === n.index)) return;
      renames.push({ from: o.index, to: n.index, fromLabel: o.label, toLabel: n.label, score: Math.round(score * 100) / 100 });
    });
  }
  renames.sort((a, b) => a.from - b.from);

  const oldZones = normalizeZones(extract.zones, oldHeaders);
  const matchedHeaders = oldHeaders.filter((h, at) => h.key !== BLANK && to[at] >= 0).length;
  const namedHeaders = oldHeaders.filter((h) => h.key !== BLANK).length;

  return {
    newName,
    oldSheet,
    newSheet,
    oldHeaderRow,
    newHeaderRow,
    oldHeaders,
    newHeaders,
    columnTo: to,
    renames,
    oldZones,
    extract,
    /* Ít hơn một nửa tiêu đề còn lại thì nhiều khả năng đây là một Tracking khác hẳn. */
    looksDifferent: namedHeaders > 0 && matchedHeaders / namedHeaders < 0.5,
    headerMatch: { matched: matchedHeaders, of: namedHeaders },
  };
}

/**
 * Kết quả đồng bộ theo lựa chọn của người dùng. Gọi lại mỗi lần người dùng đổi
 * một lựa chọn — rẻ, vì chỉ dựng lại bản ghi.
 *
 * @param {object} plan  từ `planTrackingUpdate`
 * @param {object} choices
 * @param {Object<number, boolean>} choices.renames   cột cũ → true "cùng một cột" / false "hai cột khác"
 * @param {Object<string, boolean>} choices.guesses   vai trò mất cột → true dùng cột Ti-MAT đoán / false để trống
 * @param {Set<string>} choices.takeFile  ô sửa tay (khoá mới "dòng:cột") mà người dùng chọn lấy giá trị file mới
 */
export function resolveTrackingUpdate(plan, { renames = {}, guesses = {}, takeFile = new Set() } = {}) {
  const { extract, oldSheet, newSheet, oldHeaders, newHeaders, oldZones } = plan;

  /* ---- cột */
  /*
   * Cột đổi tên chưa được chọn thì **tạm coi là cùng một cột** để tính phần còn
   * lại — nút Áp vẫn bị chặn tới khi người dùng chọn. Không làm vậy thì một câu
   * hỏi bị hỏi hai lần: "đổi tên?" và "vai trò mất cột, dùng cột đoán?".
   */
  const colMap = new Map();
  plan.columnTo.forEach((j, at) => { if (j >= 0) colMap.set(at, j); });
  plan.renames.forEach((r) => { if (renames[r.from] !== false) colMap.set(r.from, r.to); });
  const pending = plan.renames.filter((r) => renames[r.from] === undefined);

  const newOf = new Map([...colMap].map(([o, n]) => [n, o]));
  const oldZoneOf = (col) => zoneOfColumn(col, oldZones);

  /*
   * Cột mới theo vùng của cột bên trái — trừ khi nó đứng đúng ranh giới và tên
   * của nó là tên một trường của vùng bên phải: "Leadtime" chèn giữa Image và
   * CO&CQ thuộc khối Khác, không thuộc Đệ trình.
   */
  const matchedZone = newHeaders.map((h, n) => (newOf.has(n) ? oldZoneOf(newOf.get(n)) : null));
  const nextZone = [];
  let carry = null;
  for (let n = newHeaders.length - 1; n >= 0; n -= 1) { nextZone[n] = carry; if (matchedZone[n]) carry = matchedZone[n]; }
  const speaks = (label, zone) => !!zone && zoneFields[zone]
    .some((field) => field.match.some((needle) => normalize(label).includes(normalize(needle))));
  const zoneAt = [];
  newHeaders.forEach((h, n) => {
    if (matchedZone[n]) { zoneAt[n] = matchedZone[n]; return; }
    const left = zoneAt[n - 1] || 'common';
    const right = nextZone[n];
    zoneAt[n] = right && right !== left && speaks(h.label, right) && !speaks(h.label, left) ? right : left;
  });
  const firstOf = (zone, after = -1) => zoneAt.findIndex((z, n) => n > after && z === zone);
  let commonEnd = -1;
  while (commonEnd + 1 < zoneAt.length && zoneAt[commonEnd + 1] === 'common') commonEnd += 1;
  const proposalStart = firstOf('proposal');
  const reviewAt = firstOf('review', proposalStart);
  /*
   * Vùng Hợp đồng chỉ được giữ khi bản cũ **đã có** nó — không tự sinh thêm một
   * vùng cho Tracking hai khối. Tìm theo tiêu đề trước; không ra thì tra cột cũ
   * sang cột mới. Bản trước bỏ qua hẳn `agreementStart`, nên mỗi lần đồng bộ là
   * vùng Hợp đồng lặng lẽ biến mất và cột của nó rơi sang Đề bài.
   */
  const oldAgreement = Number(oldZones?.agreementStart);
  const agreementAt = Number.isFinite(oldAgreement)
    ? (firstOf('agreement') >= 0 ? firstOf('agreement') : (colMap.get(oldAgreement) ?? -1))
    : -1;
  const zones = normalizeZones({
    commonEnd: Math.max(0, commonEnd),
    ...(agreementAt >= 0 ? { agreementStart: agreementAt } : {}),
    proposalStart: proposalStart >= 0 ? proposalStart : newHeaders.length,
    reviewStart: reviewAt >= 0 ? reviewAt : newHeaders.length,
  }, newHeaders);

  const added = newHeaders
    .filter((h) => !newOf.has(h.index) && h.key !== BLANK)
    .map((h) => ({ col: h.index, label: h.label, zone: zoneAt[h.index] }));
  const removed = oldHeaders
    .filter((h) => !colMap.has(h.index) && h.key !== BLANK)
    .map((h) => ({ col: h.index, label: h.label, zone: oldZoneOf(h.index) }));

  /* ---- mapping: vai trò theo cột của nó; cột mất thì đoán trong vùng, chờ người dùng nhận */
  const newColumns = sheetColumns(newSheet.rows, plan.newHeaderRow, newSheet.images);
  const guessed = guessZoneMapping(newColumns, zones, newSheet.rows, plan.newHeaderRow);
  /*
   * Một ngăn cho **mỗi** vùng của `ZONES`, không gõ tay bốn cái.
   *
   * Bản cũ thiếu ngăn `agreement`, nên dự án nào có gán trường cho vùng Hợp
   * đồng là `mapping[zone][field] = …` ghi vào `undefined`:
   * "Cannot set properties of undefined (setting 'details')" ném ra giữa lúc
   * dựng lại cấu hình, React gỡ cả cây và cửa sổ đen thui. Đo được trên dự án
   * 8443 của anh Vinh (vùng Hợp đồng có 2 trường) — bấm Syncs là tắt app.
   */
  const mapping = Object.fromEntries(ZONES.map((zone) => [zone.key, {}]));
  const lostRoles = [];
  Object.entries(extract.mapping || {}).forEach(([zone, fields]) => {
    Object.entries(fields || {}).forEach(([field, col]) => {
      if (col === undefined || col === '') return;
      const role = `${zone}.${field}`;
      if (colMap.has(Number(col))) { mapping[zone][field] = colMap.get(Number(col)); return; }
      const guess = guessed[zone]?.[field];
      const free = guess !== undefined && !Object.values(mapping).some((m) => Object.values(m).includes(guess));
      lostRoles.push({
        role, label: roleLabel(role), header: headerText(oldSheet.rows, plan.oldHeaderRow, Number(col)),
        guess: free ? { col: guess, label: newHeaders[guess]?.label || '' } : null,
      });
      if (free && guesses[role] === true) mapping[zone][field] = guess;
    });
  });
  const pendingGuesses = lostRoles.filter((l) => l.guess && guesses[l.role] === undefined);

  const customMapping = {};
  Object.entries(extract.customMapping || {}).forEach(([id, col]) => {
    if (colMap.has(Number(col))) customMapping[id] = colMap.get(Number(col));
  });

  /* ---- dòng */
  const oldCols = extract.mapping?.common || {};
  const newCols = mapping.common;
  const rowTo = alignKeys(rowKeys(oldSheet.rows, oldCols), rowKeys(newSheet.rows, newCols));

  /* ---- ô sửa tay: đi theo dòng + cột; sửa tay thắng file mới */
  const oldEdits = extract.edits?.[oldSheet.name] || {};
  const oldMeta = extract.editMeta?.[oldSheet.name] || {};
  const edits = {};
  const editMeta = {};
  const conflicts = [];
  const lostEdits = [];
  let keptEdits = 0;
  let redundant = 0;
  const codeOfOldRow = (r) => (oldCols.code === undefined ? '' : String((oldSheet.rows[r] || [])[oldCols.code] || '').trim());
  Object.entries(oldEdits).forEach(([ref, value]) => {
    const [r, c] = ref.split(':').map(Number);
    const nr = rowTo[r] ?? -1;
    const nc = colMap.has(c) ? colMap.get(c) : -1;
    const where = { code: codeOfOldRow(r) || `dòng ${r + 1}`, header: headerText(oldSheet.rows, plan.oldHeaderRow, c) || `cột ${c + 1}` };
    if (nr < 0 || nc < 0) { lostEdits.push({ ...where, value: String(value) }); return; }
    const key = `${nr}:${nc}`;
    const fileBefore = String((oldSheet.rows[r] || [])[c] || '');
    const fileAfter = String((newSheet.rows[nr] || [])[nc] || '');
    if (String(value) === fileAfter) { redundant += 1; return; }
    if (fileBefore !== fileAfter) {
      conflicts.push({ key, ...where, fileBefore, fileAfter, edit: String(value) });
      if (takeFile.has(key)) return;
    }
    edits[key] = value;
    if (oldMeta[ref]) editMeta[key] = oldMeta[ref];
    keptEdits += 1;
  });

  /* Ô sửa trên các sheet khác đi theo tên sheet, không tra lại. */
  const otherEdits = Object.fromEntries(Object.entries(extract.edits || {}).filter(([name]) => name !== oldSheet.name));
  const otherMeta = Object.fromEntries(Object.entries(extract.editMeta || {}).filter(([name]) => name !== oldSheet.name));

  /* ---- bản ghi trước / sau, để nói ra hồ sơ sẽ đổi gì */
  const custom = (map) => ({ fields: extract.customFields || [], mapping: map });
  const before = buildRecords(
    dataRows(withEdits(oldSheet.rows, oldEdits), plan.oldHeaderRow),
    extract.mapping, imagesByCell(oldSheet.images), custom(extract.customMapping || {}),
  );
  const after = buildRecords(
    dataRows(withEdits(newSheet.rows, edits), plan.newHeaderRow),
    mapping, imagesByCell(newSheet.images), custom(customMapping),
  );
  /*
   * Ghép bản ghi cũ ↔ mới theo mã, **và theo dòng khi mã trùng**.
   *
   * Tracking 8400 có 9 dòng cùng ô mã "Air Grilles" và 2 dòng CL-LA-02. Ghép
   * chỉ theo mã thì cả 9 dòng cũ rơi vào đúng một dòng mới — nạp lại chính file
   * ấy mà bảng xem trước báo "9 mã đổi chữ, ảnh 5 → 2". Mỗi bản ghi mới chỉ
   * được ghép một lần; trùng mã thì ưu tiên bản ghi nằm ở dòng tương ứng.
   */
  const afterByKey = new Map();
  after.forEach((r) => { if (!afterByKey.has(r.key)) afterByKey.set(r.key, []); afterByKey.get(r.key).push(r); });
  const afterByRow = new Map();
  after.forEach((r) => { if (!afterByRow.has(r.sourceRow)) afterByRow.set(r.sourceRow, r); });
  const paired = new Set();
  const partnerOf = (old) => {
    if (old.key.startsWith('row-')) {
      const hit = afterByRow.get(rowTo[old.sourceRow]);
      return hit && !paired.has(hit) ? hit : null;
    }
    const free = (afterByKey.get(old.key) || []).filter((r) => !paired.has(r));
    return free.find((r) => r.sourceRow === rowTo[old.sourceRow]) || free[0] || null;
  };
  /*
   * So **mọi cột** của dòng, không chỉ cột đã gán trường (user 13/09: "vùng
   * làm việc khi quét tracking đang thiếu những phạm vi phía sau").
   *
   * Tracking 8400 có 25 cột; mapping chỉ dùng khoảng 15. Những gì người ta sửa
   * nhiều nhất giữa hai REV — SAMPLE STATUS, XÁC NHẬN CỦA CÁC BÊN, VE, MẪU TRÌNH
   * ĐỢT, SỐ LƯỢNG MẪU — lại nằm ở các cột chưa gán, nên bảng xem trước báo
   * "0 mã đổi chữ" dù file đã khác. Cột đã gán vẫn báo theo tên trường như cũ;
   * cột chưa gán báo theo chữ cái + tiêu đề của chính nó.
   */
  const letterOf = (index) => {
    let n = index; let out = '';
    while (n >= 0) { out = String.fromCharCode(65 + (n % 26)) + out; n = Math.floor(n / 26) - 1; }
    return out;
  };
  const usedNew = new Set([
    ...Object.values(mapping).flatMap((zone) => Object.values(zone || {}).map(Number)),
    ...Object.values(customMapping).map(Number),
  ]);
  const rawColumns = [
    ...[...colMap.entries()].filter(([, nc]) => !usedNew.has(nc)).map(([oc, nc]) => ({ oc, nc })),
    ...added.filter((a) => !usedNew.has(a.col)).map((a) => ({ oc: -1, nc: a.col, fresh: true })),
  ].map((c) => ({ ...c, label: `Cột ${letterOf(c.nc)} · ${String(headerText(newSheet.rows, plan.newHeaderRow, c.nc) || '(không tiêu đề)').replace(/\s+/g, ' ').trim()}${c.fresh ? ' (cột mới)' : ''}` }));

  const keyMap = {};
  const changed = [];
  const gone = [];
  let same = 0;
  before.forEach((old) => {
    const next = partnerOf(old);
    if (old.key.startsWith('row-')) keyMap[old.key] = next && next.key.startsWith('row-') ? next.key : null;
    if (!next) { gone.push(old.code || old.item || old.key); return; }
    paired.add(next);
    const diffs = FIELD_PATHS
      .map(([path, label]) => ({ path, label, before: valueAt(old, path), after: valueAt(next, path) }))
      .filter((d) => d.before !== d.after);
    rawColumns.forEach(({ oc, nc, label }) => {
      const was = oc < 0 ? '' : String((old.cells || [])[oc] ?? '').trim();
      const now = String((next.cells || [])[nc] ?? '').trim();
      if (was !== now) diffs.push({ path: `cells.${nc}`, label, before: was, after: now });
    });
    ['contract', 'proposal'].forEach((side) => {
      const x = old[side].images.length;
      const y = next[side].images.length;
      if (x !== y) diffs.push({ path: `${side}.images`, label: `${side === 'contract' ? 'Đề bài' : 'Đệ trình'} · Ảnh`, before: `${x} ảnh`, after: `${y} ảnh` });
    });
    if (diffs.length) changed.push({ key: next.key, code: next.code || next.item || next.key, diffs });
    else same += 1;
  });
  const arrived = after.filter((r) => !paired.has(r)).map((r) => r.code || r.item || r.key);

  /*
   * Cấu hình nói bằng **số / chữ cái cột** cũng phải tra lại theo tiêu đề: cột
   * trạng thái xuất (`exportStatus.column`) và công thức ô vàng lấy nguyên ô
   * (`{col.M}`). REV chèn một cột phía trước mà giữ số cũ là lọc trạng thái trên
   * nhầm cột, đổ nhầm cột vào form — không báo gì.
   */
  const indexOfLetters = (letters) => [...letters].reduce((n, ch) => n * 26 + (ch.charCodeAt(0) - 64), 0) - 1;
  const slotRecipes = extract.slotRecipes && Object.fromEntries(Object.entries(extract.slotRecipes).map(([id, recipe]) => [
    id,
    typeof recipe === 'string'
      ? recipe.replace(/\{col\.([A-Z]+)\}/g, (all, letters) => {
        const nc = colMap.get(indexOfLetters(letters));
        return nc === undefined ? all : `{col.${letterOf(nc)}}`;
      })
      : recipe,
  ]));
  const oldStatusCol = extract.exportStatus?.column;
  const exportStatus = extract.exportStatus && (oldStatusCol === null || oldStatusCol === undefined
    ? extract.exportStatus
    : { ...extract.exportStatus, column: colMap.has(Number(oldStatusCol)) ? colMap.get(Number(oldStatusCol)) : undefined });

  const nextExtract = {
    ...extract,
    sheet: newSheet.name,
    headerRow: plan.newHeaderRow,
    zones,
    mapping,
    customMapping,
    ...(slotRecipes ? { slotRecipes } : {}),
    ...(exportStatus ? { exportStatus } : {}),
    edits: { ...otherEdits, [newSheet.name]: edits },
    editMeta: { ...otherMeta, [newSheet.name]: editMeta },
    lostEdits: [...(extract.lostEdits || []), ...lostEdits.map((l) => ({ ...l, file: plan.newName, at: new Date().toISOString() }))],
    updatedAt: new Date().toISOString(),
  };
  if (!lostEdits.length && !extract.lostEdits?.length) delete nextExtract.lostEdits;

  return {
    extract: nextExtract,
    keyMap,
    pending: { renames: pending, guesses: pendingGuesses },
    report: {
      columns: { kept: colMap.size, added, removed, renamed: plan.renames },
      zones: { before: oldZones, after: zones },
      lostRoles,
      rows: { kept: rowTo.filter((j) => j >= 0).length, of: oldSheet.rows.length, now: newSheet.rows.length },
      records: { before: before.length, after: after.length, same, changed, arrived, gone },
      edits: { kept: keptEdits, redundant, conflicts, lost: lostEdits },
    },
  };
}

/* ------------------------------------------------------------ bàn mapping */

/**
 * Node Tracking trên bàn mapping đọc giá trị qua toạ độ (`E9:E94`) của file cũ.
 * Dựng lại đúng node ấy theo file mới và mapping mới; đường nối nói bằng vai
 * trò nên giữ nguyên, node biến đổi / kiểm tra của người dùng cũng giữ nguyên.
 */
export function refreshCanvasTracking(canvas, { fileName, workbook, sheet, rows, mapping }) {
  if (!canvas?.nodes?.length) return { canvas, staleTables: 0 };
  const meta = { id: fileKey('tracking', fileName), name: fileName };
  const branch = explodeWorkbook('tracking', meta, workbook).children.find((b) => b.sheetName === sheet.name);
  if (!branch) return { canvas, staleTables: 0 };
  const fresh = trackingTable(branch, rows, mapping);
  const nodes = canvas.nodes.map((node) => (node.id === TRACKING_TABLE
    ? { ...node, data: { ...node.data, ...fresh.data } }
    : node));
  /* Bảng phụ kéo từ cây của file cũ: không tra lại được theo vai trò, đếm ra để báo. */
  const staleTables = nodes.filter((n) => n.id !== TRACKING_TABLE && String(n.data?.fileId || '').startsWith('tracking:') && n.data.fileId !== meta.id).length;
  const files = [
    ...(canvas.files || []).filter((f) => !String(f.id || '').startsWith('tracking:')),
    { id: meta.id, name: fileName, sheets: workbook.sheets.map((s) => s.name) },
  ];
  return { canvas: { ...canvas, nodes, files }, staleTables };
}

/* ------------------------------------------------------------ dữ liệu cấp dự án */

/**
 * Vật liệu không mã mang khoá `row-<số dòng>`; dòng dịch thì khoá phải dịch theo.
 * Khoá mà dòng đã mất thì **không** để lại chỗ cũ — một vật liệu khác có thể đang
 * đứng đúng số dòng ấy và sẽ nhận nhầm ghi chú của vật liệu cũ.
 */
export function remapProjectKeys(project, keyMap) {
  const moved = { count: 0, dropped: 0 };
  const byKey = (object) => {
    if (!object) return object;
    const out = {};
    Object.entries(object).forEach(([key, value]) => {
      if (!(key in keyMap)) { out[key] = value; return; }
      if (keyMap[key]) { out[keyMap[key]] = value; if (keyMap[key] !== key) moved.count += 1; }
      else moved.dropped += 1;
    });
    return out;
  };
  const patch = {};
  ['formEdits', 'specTexts', 'specFields', 'evaluations'].forEach((name) => {
    if (project[name]) patch[name] = byKey(project[name]);
  });
  if (Array.isArray(project.hiddenMaterials)) {
    patch.hiddenMaterials = project.hiddenMaterials
      .map((key) => (key in keyMap ? keyMap[key] : key))
      .filter(Boolean);
  }
  return { patch, moved };
}
