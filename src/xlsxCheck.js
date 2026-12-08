/*
 * Tự kiểm gói .xlsx trước khi giao cho người dùng (1.3.4).
 *
 * Excel không nói file sai ở đâu: nó mở hộp thoại "We found a problem with some
 * content", tự sửa, rồi liệt kê phần đã gỡ. Hồ sơ 79 sheet của user 20/09 bị
 * đúng như vậy. Nên trước khi trả file, Ti-MAT tự soi lại chính thứ mình vừa
 * dựng, theo những luật Excel thật sự bắt lỗi:
 *
 *   - mọi Relationship phải trỏ tới phần có thật (rel treo là lý do Excel
 *     "Repaired Part: /xl/workbook.xml");
 *   - mọi phần .xml phải có Override (hoặc Default) trong [Content_Types];
 *   - ô mang ảnh trong ô (`vm`) phải là ô lỗi `t="e"`, và `vm` không vượt số
 *     rich value đang có;
 *   - trong một sheet: dòng tăng dần, ô tăng dần theo cột, không ô nào trùng;
 *   - tên sheet, tên/id bảng (table) không trùng nhau.
 *
 * Trả về danh sách câu tiếng Việt. Rỗng = không thấy vấn đề. Đây là lưới an
 * toàn, không phải chứng nhận: thấy gì nói nấy, không im lặng sửa hộ.
 */

const resolvePart = (base, target) => {
  if (target.startsWith('/')) return target.slice(1);
  const stack = base.replace(/_rels\/[^/]+$/, '').split('/').filter(Boolean);
  target.split('/').forEach((piece) => {
    if (piece === '.' || piece === '') return;
    if (piece === '..') stack.pop();
    else stack.push(piece);
  });
  return stack.join('/');
};

const colOf = (ref) => [...String(ref).replace(/\d+$/, '')].reduce((acc, ch) => acc * 26 + (ch.charCodeAt(0) - 64), 0);

export async function checkWorkbookZip(zip) {
  const problems = [];
  const names = Object.keys(zip.files).filter((name) => !zip.files[name].dir);
  const has = new Set(names);
  const text = async (name) => (zip.file(name) ? zip.file(name).async('string') : '');

  /* 1. Relationship treo. */
  for (const rels of names.filter((n) => n.endsWith('.rels'))) {
    const xml = await text(rels);
    [...xml.matchAll(/<Relationship\b[^>]*>/g)].forEach((tag) => {
      if (/TargetMode="External"/.test(tag[0])) return;
      const target = /Target="([^"]+)"/.exec(tag[0])?.[1];
      if (!target || /^https?:/.test(target)) return;
      const full = resolvePart(rels, target);
      if (!has.has(full)) problems.push(`${rels}: liên kết trỏ tới “${target}” nhưng phần đó không có trong file`);
    });
  }

  /* 1b. Tên phần: phải là URI hợp lệ — không xuống dòng, không khoảng trắng, không ký tự lạ. */
  names.forEach((name) => {
    if (!/^[A-Za-z0-9._\-/[\]]+$/.test(name)) problems.push(`Tên phần không hợp lệ: ${JSON.stringify(name)} — Excel sẽ từ chối cả file`);
  });

  /* 2. [Content_Types]. */
  const ct = await text('[Content_Types].xml');
  const overrides = new Set([...ct.matchAll(/PartName="([^"]+)"/g)].map((m) => m[1].replace(/^\//, '')));
  const defaults = new Set([...ct.matchAll(/Default Extension="([^"]+)"/gi)].map((m) => m[1].toLowerCase()));
  names.forEach((name) => {
    if (name === '[Content_Types].xml' || overrides.has(name)) return;
    const ext = name.split('.').pop().toLowerCase();
    if (!defaults.has(ext)) problems.push(`[Content_Types].xml: thiếu khai báo cho “${name}”`);
  });

  /* 3. Rich value (ảnh trong ô). */
  const rv = await text('xl/richData/rdrichvalue.xml');
  const rvCount = (rv.match(/<rv\b/g) || []).length;
  const relCount = ((await text('xl/richData/richValueRel.xml')).match(/<rel\b/g) || []).length;
  if (rvCount !== relCount) problems.push(`richData: ${rvCount} giá trị ảnh nhưng ${relCount} liên kết ảnh`);

  /* 4. Từng sheet. */
  const sheetNames = [];
  for (const part of names.filter((n) => /^xl\/worksheets\/[^/]+\.xml$/.test(n))) {
    const xml = await text(part);
    [...xml.matchAll(/<c\b[^>]*vm="(\d+)"[^>]*>/g)].forEach((tag) => {
      const vm = Number(/vm="(\d+)"/.exec(tag[0])[1]);
      if (rvCount && (vm < 1 || vm > rvCount)) problems.push(`${part}: ô ảnh trỏ tới rich value ${vm} (chỉ có ${rvCount})`);
      if (!/\st="e"/.test(tag[0])) problems.push(`${part}: ô ảnh trong ô phải là ô lỗi t="e" như Excel ghi`);
    });
    let lastRow = 0;
    const seen = new Set();
    [...xml.matchAll(/<row r="(\d+)"[^>]*>([\s\S]*?)<\/row>/g)].forEach(([, r, body]) => {
      const row = Number(r);
      if (row <= lastRow) problems.push(`${part}: dòng ${row} không tăng dần`);
      lastRow = row;
      let lastCol = 0;
      [...body.matchAll(/<c r="([A-Z]+)(\d+)"/g)].forEach(([, letters, rowRef]) => {
        if (rowRef !== r) problems.push(`${part}: ô ${letters}${rowRef} nằm trong dòng ${r}`);
        const at = colOf(letters);
        if (at <= lastCol) problems.push(`${part}: ô ${letters}${rowRef} không tăng dần theo cột`);
        lastCol = at;
        if (seen.has(`${letters}${rowRef}`)) problems.push(`${part}: ô ${letters}${rowRef} bị ghi hai lần`);
        seen.add(`${letters}${rowRef}`);
      });
    });
  }

  /* 5. Tên sheet và bảng. */
  const wb = await text('xl/workbook.xml');
  [...wb.matchAll(/<sheet name="([^"]+)"/g)].forEach((m) => sheetNames.push(m[1]));
  const dupSheet = sheetNames.filter((n, i) => sheetNames.indexOf(n) !== i);
  if (dupSheet.length) problems.push(`Trùng tên sheet: ${[...new Set(dupSheet)].slice(0, 5).join(', ')}`);
  const tables = [];
  for (const part of names.filter((n) => /^xl\/tables\//.test(n))) {
    const xml = await text(part);
    tables.push([/\bid="(\d+)"/.exec(xml)?.[1], /displayName="([^"]+)"/.exec(xml)?.[1]]);
  }
  const dupTable = tables.map(([id]) => id).filter((id, i, all) => all.indexOf(id) !== i);
  const dupName = tables.map(([, n]) => n).filter((n, i, all) => all.indexOf(n) !== i);
  if (dupTable.length || dupName.length) problems.push(`Trùng bảng trong workbook: id ${[...new Set(dupTable)].join(', ')} · tên ${[...new Set(dupName)].join(', ')}`);

  return [...new Set(problems)];
}

/** Bỏ mọi Relationship trỏ tới phần không còn trong gói (vd. sheet mẫu, calcChain đã gỡ). */
export async function dropDeadRels(zip) {
  const names = Object.keys(zip.files).filter((name) => !zip.files[name].dir);
  const has = new Set(names);
  let dropped = 0;
  for (const rels of names.filter((n) => n.endsWith('.rels'))) {
    const xml = await zip.file(rels).async('string');
    const next = xml.replace(/<Relationship\b[^>]*\/>/g, (tag) => {
      if (/TargetMode="External"/.test(tag)) return tag;
      const target = /Target="([^"]+)"/.exec(tag)?.[1];
      if (!target || /^https?:/.test(target)) return tag;
      if (has.has(resolvePart(rels, target))) return tag;
      dropped += 1;
      return '';
    });
    if (next !== xml) zip.file(rels, next);
  }
  return dropped;
}
