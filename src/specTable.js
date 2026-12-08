import { fold, kindOf, materialCodes, supplierFields, splitBilingual, KIND_LABEL } from './fieldParse.js';

/*
 * Bảng spec gốc, đọc theo **nguyên tắc đếm cột** (quyết định 12/09).
 *
 * Tab Spec 1.0.0 tìm mã ở bất cứ đâu trên trang. Với Tracking đọc sai cột mã,
 * "mã" thành 1, 2, 3… và nó cắt đúng ô số thứ tự. Nhưng kể cả với mã đúng, tìm
 * khắp trang vẫn nhận nhầm mã sản phẩm trong cột Details (YL-VGT04, UP-KAI12).
 *
 * Cách ở đây: tìm dòng tiêu đề bảng (No. | Code/Mã | Ref Image | Details |
 * Location | Comments | Supplier | REV), đếm cột để biết dải x của cột
 * Code/Mã, rồi **chỉ nhận mã nằm trong dải ấy**. Mỗi hàng bắt đầu ở một số thứ
 * tự trong cột No. Trong cột Details đếm cột thêm một lần: chữ kết thúc bằng
 * ":" là nhãn, phần bên phải là giá trị — đó là nguyên liệu để đối chiếu với
 * Tracking.
 *
 * Thuần: nhận danh sách chữ đã có toạ độ (gốc trái-trên, đơn vị điểm PDF), trả
 * về bảng. Không đụng pdf.js hay DOM, nên kiểm được bằng node.
 */

const HEADS = [
  ['no', /^no\.?$|^stt$/], ['code', /code\/ma|^code|ma vat lieu/], ['image', /ref image|hinh minh hoa|image/],
  ['details', /details|thong tin/], ['location', /location|vi tri/], ['comments', /comment|chu thich/],
  ['supplier', /supplier|nha cung cap/], ['rev', /^rev$/],
];

/**
 * @param {Array<{x:number,y:number,h?:number,s:string}>} items chữ trên trang, y tính từ mép trên
 * @param {{width:number,height:number}} page
 * @returns {null | {columns: Array, rows: Array}}
 */
export function analyzeSpecPage(items, page) {
  const all = items.filter((it) => String(it.s || '').trim()).map((it) => ({ ...it, s: String(it.s).trim(), h: it.h || 8 }));

  /* 1. Dòng tiêu đề: ≥ 5 nhãn cột đã biết, có cột Code/Mã; nhãn lệch nhau vài điểm vẫn cùng dòng. */
  let header = null;
  const ys = [...new Set(all.map((it) => Math.round(it.y / 4) * 4))].sort((a, b) => a - b);
  for (const y of ys) {
    const found = [];
    all.filter((it) => Math.abs(it.y - y) <= 6).forEach((it) => {
      const hit = HEADS.find(([, re]) => re.test(fold(it.s)));
      if (hit && !found.some((f) => f.key === hit[0])) found.push({ key: hit[0], x: it.x, label: it.s });
    });
    if (found.length >= 5 && found.some((f) => f.key === 'code')) { header = { y, cols: found.sort((a, b) => a.x - b.x) }; break; }
  }
  if (!header) return null;

  /* 2. Đếm cột: dải x của mỗi cột, từ giữa nhãn trước tới giữa nhãn sau. */
  const columns = header.cols.map((c, i) => ({
    ...c,
    index: i + 1,
    x0: i === 0 ? c.x - 14 : (header.cols[i - 1].x + c.x) / 2 + (c.key === 'code' ? -40 : 0),
    x1: i + 1 < header.cols.length ? (c.x + header.cols[i + 1].x) / 2 : page.width - 20,
  }));
  const col = (key) => columns.find((c) => c.key === key);
  const codeCol = col('code');
  const noCol = col('no') || columns[0];
  const inCol = (it, c) => c && it.x >= c.x0 && it.x < c.x1;
  const body = all.filter((it) => it.y > header.y + 4);
  const end = body.find((it) => /end of schedule/i.test(it.s))?.y ?? page.height - 60;

  /* 3. Hàng: bắt đầu ở mỗi số thứ tự trong cột No. */
  const starts = body.filter((it) => it.y < end && inCol(it, noCol) && /^\d+$/.test(it.s)).sort((a, b) => a.y - b.y);
  const rows = starts.map((st, i) => {
    const top = st.y - st.h - 4;
    const tail = body.filter((it) => it.y >= st.y && it.y < end).map((it) => it.y);
    const bottom = i + 1 < starts.length ? starts[i + 1].y - starts[i + 1].h - 4 : Math.min(end - 10, Math.max(...tail) + 12);
    const inside = body.filter((it) => it.y >= top && it.y < bottom);
    const lines = (c) => inside.filter((it) => inCol(it, c)).sort((a, b) => a.y - b.y || a.x - b.x);
    const text = (c) => lines(c).map((it) => it.s).join(' ').replace(/\s+/g, ' ').trim();

    const codeItems = lines(codeCol).filter((it) => materialCodes(it.s).length);
    const codes = [...new Set(codeItems.flatMap((it) => materialCodes(it.s)))];
    const ignored = [...new Set(inside.filter((it) => !inCol(it, codeCol)).flatMap((it) => materialCodes(it.s)))];

    /* Cột Details: nhãn (kết thúc ":") và giá trị; giá trị thuộc nhãn gần nhất phía trên. */
    const fields = {};
    const det = col('details');
    if (det) {
      const items2 = inside.filter((it) => it.x >= det.x0 - 20 && it.x < det.x1).sort((a, b) => a.y - b.y || a.x - b.x);
      const labels = items2.filter((it) => /:\s*$/.test(it.s));
      const values = items2.filter((it) => !/:\s*$/.test(it.s));
      labels.forEach((lab, k) => {
        const yEnd = k + 1 < labels.length ? labels[k + 1].y - 3 : Infinity;
        const value = values.filter((it) => it.y >= lab.y - 3 && it.y < yEnd).map((it) => it.s).join(' ').replace(/\s+/g, ' ').trim();
        const kind = kindOf(lab.s);
        if (kind !== 'khac' && !fields[kind]) fields[kind] = { label: lab.s.replace(/\s*:\s*$/, '').replace(/\s+/g, ' '), value };
      });
    }

    const locLines = [];
    lines(col('location')).forEach((it) => {
      const last = locLines[locLines.length - 1];
      if (last && Math.abs(last.y - it.y) < 3) last.s += ` ${it.s}`; else locLines.push({ y: it.y, s: it.s });
    });
    const supplier = text(col('supplier'));
    return {
      no: st.s,
      codes,
      codeText: text(codeCol),
      codeAt: codeItems[0] ? { x: codeItems[0].x, y: codeItems[0].y } : null,
      ignored,
      box: { x0: noCol.x0 - 4, y0: top, x1: page.width - 36, y1: bottom },
      fields,
      location: splitBilingual(locLines.map((l) => l.s).join('\n')),
      comments: text(col('comments')),
      supplier,
      supplierFields: supplierFields(supplier),
    };
  });

  return { columns: columns.map((c) => ({ index: c.index, key: c.key, label: c.label, x0: Math.round(c.x0), x1: Math.round(c.x1) })), rows };
}

/**
 * Hàng spec gốc → khối chữ “Nhãn: giá trị”, đúng dáng ô DETAILS của Tracking.
 *
 * Mục đích: để **mọi dòng MAT đọc spec bằng đúng logic cũ của nó**. Dòng
 * Thương hiệu vẫn tìm nhãn “Brand / Thương hiệu”, dòng Kích thước vẫn chạy
 * `sizes()`, dòng Thông số kỹ thuật vẫn lấy cả khối — không phải dựng một bảng
 * tra “trường spec nào sang dòng MAT nào” thứ hai, vì hai bảng tra rồi sẽ lệch
 * nhau, và cái lệch ấy chỉ lộ ra trong hồ sơ đã gửi đi.
 *
 * Nhãn giữ nguyên chữ của spec ("Finished:", "Kích thước:"); nhãn nào spec
 * không ghi thì lấy tên chuẩn của loại trường.
 */
export function specDetailsText(row) {
  if (!row) return '';
  const lines = [];
  const add = (label, value) => {
    const text = String(value ?? '').replace(/^'+/, '').replace(/\s+/g, ' ').trim();
    if (text) lines.push(`${label}: ${text}`);
  };
  Object.entries(row.fields || {}).forEach(([kind, field]) => {
    const label = String(field?.label || KIND_LABEL[kind] || kind).replace(/\s*:\s*$/, '').trim();
    add(label || kind, field?.value);
  });
  add('Thương hiệu / Brand', row.supplierFields?.brand);
  add('Nhà cung cấp / Supplier', row.supplierFields?.firm || String(row.supplier || '').split('\n')[0]);
  add('Vị trí / Location', [row.location?.en, row.location?.vi].filter(Boolean).join(' / '));
  add('Ghi chú / Comments', row.comments);
  return lines.join('\n');
}

/** Giá trị một trường của hàng spec, theo cùng tên trường với Tracking. */
export function specValue(row, kind) {
  if (!row) return '';
  if (kind === 'loc') return [row.location?.en, row.location?.vi].filter(Boolean).join(' / ');
  if (kind === 'comments') return row.comments || '';
  if (['brand', 'contact', 'tel', 'email', 'firm'].includes(kind)) return String(row.supplierFields?.[kind] || '').replace(/^'+/, '');
  if (kind === 'productCode') return row.fields?.code?.value || '';
  return row.fields?.[kind]?.value || '';
}
