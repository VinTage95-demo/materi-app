import { normalize } from './tracking.js';

/*
 * Đồng bộ Tracking PMTK vào vùng đệ trình.
 *
 * PMTK giữ bản cập nhật mới nhất của những gì nhà thầu trình: thông số kỹ
 * thuật, mã và tên nhà cung cấp, ảnh mẫu, ghi chú duyệt. Tracking tổng thì giữ
 * cả đề bài lẫn đệ trình. Đồng bộ ở đây nghĩa là **chép phần đệ trình mới nhất
 * từ PMTK sang**, không đụng vào cột đề bài của chủ đầu tư.
 *
 * Ba nguyên tắc, và cả ba đều là ràng buộc chứ không phải tuỳ chọn:
 *
 * 1. **Không ghi đè im lặng.** Giá trị cũ được giữ nguyên bên cạnh giá trị mới;
 *    người dùng xem được cả hai, so được khác biệt, và chọn trạng thái nào là
 *    trạng thái cuối.
 * 2. **Mâu thuẫn thì dừng lại và hỏi.** Một mã xuất hiện hai lần trong PMTK với
 *    nội dung khác nhau là mâu thuẫn thật; đoán hộ là làm hỏng hồ sơ theo cách
 *    không ai truy ra được.
 * 3. **Biến thể là dòng riêng.** `SA-LM01a` không phải bản sửa của `SA-LM01`
 *    mà là một phương án song song; gộp vào một dòng là mất đúng cái thông tin
 *    người ta muốn trình bày.
 */

/* Mã vật liệu: hai chữ cái, dấu gạch, nhóm, số — và có thể có hậu tố. */
const CODE = /^[A-Z]{2,3}-[A-Z]{2,4}\d{2}(?:[.\-]\d+|[a-zA-Z])?$/;

/**
 * `SA-LM01a` -> `{ base: 'SA-LM01', variant: 'a' }`; mã thường thì `variant` rỗng.
 *
 * Nhận cả ba thói quen ghi chú: chữ thường (`01a`), chữ hoa (`01A`) và số
 * (`01.1`, `01-2`). Người ghi mỗi nơi một kiểu, và cả ba đều là "phương án".
 *
 * **Nhưng hậu tố thôi chưa đủ để kết luận.** `SA-WD03A` trong dự án này là một
 * mã vật liệu riêng, không phải phương án của `SA-WD03` — vì `SA-WD03` không
 * hề tồn tại. Nên đây chỉ trả về *khả năng*; ai gọi phải kiểm mã gốc có thật
 * trong Tracking hay không rồi mới quyết. Đoán ở đây là biến hai mươi mã thật
 * thành dòng phụ của những mã không có.
 */
export function splitVariant(code) {
  const text = String(code || '').trim();
  const m = /^([A-Z]{2,3}-[A-Z]{2,4}\d{2})(?:([a-zA-Z])|[.\-](\d+))$/.exec(text);
  if (!m) return { base: text, variant: '' };
  return { base: m[1], variant: m[2] || m[3] || '' };
}

/* --------------------------------------------------------- đọc file PMTK */

const FIELDS = [
  { key: 'code', match: ['code', 'ma vl', 'ma vat lieu'], required: true },
  { key: 'description', match: ['description', 'mo ta'] },
  { key: 'finish', match: ['hoan thien', 'finish'] },
  { key: 'details', match: ['thong tin ky thuat', 'thong tin ki thuat', 'technical'] },
  { key: 'supplierCode', match: ["supplier's code", 'ma cua ncc', 'ma ncc'] },
  /*
   * Nhãn phải đủ hẹp. Cột "Supplier's Code Proposal / Mã của NCC đề xuất" cũng
   * chứa "ncc de xuat", nên lấy chuỗi ấy làm dấu hiệu là bắt nhầm cột mã thành
   * cột nhà cung cấp — và cả bảng đồng bộ sai một cột mà nhìn vẫn hợp lý.
   */
  { key: 'supplier', match: ["supplier's proposal"] },
  { key: 'note', match: ['note'] },
  { key: 'location', match: ['khu vuc', 'tang'] },
];

/**
 * Tìm dòng tiêu đề và các cột của sheet TRACKING trong file PMTK.
 *
 * Tiêu đề trải trên vài dòng — "Code" ở dòng này, "Mã VL" ở dòng dưới — nên
 * nhãn của mỗi cột được ghép từ một dải dòng chứ không đọc đúng một dòng. Đọc
 * một dòng thì gặp file nào xuống hàng khác đi là hỏng.
 */
export function readPmtkLayout(sheet, span = 4) {
  const rows = sheet.rows || [];
  for (let at = 0; at < Math.min(rows.length, 20); at += 1) {
    const width = Math.max(...rows.slice(at, at + span).map((r) => (r || []).length), 0);
    const labels = [];
    for (let c = 0; c < width; c += 1) {
      labels[c] = normalize(rows.slice(at, at + span).map((r) => (r || [])[c] || '').join(' '));
    }

    /* Mỗi cột chỉ nhận một vai. Hai trường cùng trỏ một cột là một trong hai đã sai. */
    const columns = {};
    const taken = new Set();
    FIELDS.forEach((field) => {
      const hit = labels.findIndex((label, c) => label && !taken.has(c)
        && field.match.some((needle) => label.includes(needle)));
      if (hit >= 0) { columns[field.key] = hit; taken.add(hit); }
    });
    if (columns.code === undefined || columns.details === undefined) continue;

    /*
     * Cột trạng thái duyệt không có nhãn ổn định — nó là tên đợt trình
     * ("ĐỢT 6 (ACCOR Ngày 20/8)"), đổi theo từng lần. Nên tìm bằng **nội dung**:
     * cột nào chứa nhiều chữ APPROVED nhất chính là nó.
     */
    let approval;
    let best = 0;
    for (let c = 0; c < width; c += 1) {
      let n = 0;
      for (let r = at + span; r < rows.length; r += 1) {
        if (/approved|reject|comment/i.test((rows[r] || [])[c] || '')) n += 1;
      }
      if (n > best) { best = n; approval = c; }
    }
    if (approval !== undefined) columns.approval = approval;

    /*
     * Các cột ảnh, theo thứ tự trái sang phải.
     *
     * PMTK có ba cột ảnh dưới cùng một tiêu đề "HÌNH ẢNH": ảnh mẫu, ảnh mẫu 2,
     * và cột cuối là **ảnh mẫu đã được duyệt** — thứ người duyệt cần nhìn nhất
     * khi đối chiếu. Nên cột cuối được lấy làm ảnh chính, còn hai cột kia giữ
     * lại phía sau chứ không bỏ.
     */
    const imageColumns = [];
    for (let c = 0; c < width; c += 1) {
      if (labels[c] && /hinh anh|image/.test(labels[c])) imageColumns.push(c);
    }

    return { headerRow: at, columns, imageColumns, firstDataRow: at + span };
  }
  return null;
}

/**
 * Các dòng vật liệu của PMTK, đã tách mã và gắn ảnh theo dòng.
 *
 * Một ô mã có thể chứa nhiều mã xuống dòng (`SA-MT01` và `CO-MT01` cùng một
 * vật liệu). Mỗi mã thành một mục riêng nhưng cùng trỏ về một dòng nguồn, để
 * đối chiếu với Tracking tổng theo mã nào cũng khớp được.
 */
export function readPmtkRows(sheet, layout, imageMap = new Map()) {
  const rows = sheet.rows || [];
  const { columns, firstDataRow } = layout;
  const out = [];
  const seen = new Map();
  const duplicates = [];

  for (let r = firstDataRow; r < rows.length; r += 1) {
    const cells = rows[r] || [];
    const raw = String(cells[columns.code] || '').trim();
    if (!raw) continue;

    const codes = raw.split(/[\n,;]+/).map((s) => s.trim()).filter((s) => CODE.test(s));
    if (!codes.length) continue;

    const byColumn = imageMap.get(r) || new Map();
    /*
     * **Chỉ cột ảnh cuối cùng** — cột có ảnh mang chữ ký duyệt.
     *
     * Hai cột ảnh trước là ảnh mẫu và ảnh mẫu 2: hình sản phẩm, ai cũng có thể
     * gửi. Chỉ tấm có chữ ký mới chứng minh mẫu ấy đã được duyệt, và đó là thứ
     * duy nhất đáng đặt vào hồ sơ. Lấy cả ba là làm loãng đúng bằng chứng cần
     * nhất bằng hai tấm không chứng minh gì.
     */
    const signedColumn = (layout.imageColumns || []).slice(-1)[0];
    const pictures = signedColumn === undefined ? [] : (byColumn.get(signedColumn) || []);
    const value = (key) => (columns[key] === undefined ? '' : String(cells[columns[key]] || '').trim());

    codes.forEach((code) => {
      const entry = {
        code,
        ...splitVariant(code),
        sourceRow: r,
        description: value('description'),
        finish: value('finish'),
        details: value('details'),
        supplierCode: value('supplierCode'),
        supplier: value('supplier'),
        note: value('note'),
        location: value('location'),
        approval: value('approval'),
        images: pictures,
      };

      const before = seen.get(code);
      if (before) {
        /*
         * Cùng một mã hai lần. Trùng y hệt thì bỏ qua; khác nội dung thì đây là
         * mâu thuẫn thật và phải đưa ra cho người dùng quyết, không tự chọn.
         */
        const same = ['details', 'supplier', 'supplierCode', 'note'].every((k) => before[k] === entry[k]);
        if (!same) duplicates.push({ code, rows: [before.sourceRow, r], a: before, b: entry });
        return;
      }
      seen.set(code, entry);
      out.push(entry);
    });
  }

  return { rows: out, duplicates };
}

/* ------------------------------------------------------- lập kế hoạch áp */

const SYNC_FIELDS = [
  { key: 'details', label: 'Chi tiết đệ trình', to: 'details' },
  { key: 'supplier', label: 'Nhà cung cấp', to: 'manufacturer' },
  /*
   * "Mã của NCC đề xuất" là **tên sản phẩm**, không phải mã Tracking.
   *
   * Cột này của PMTK ghi "Napoli green", "FENIX 0029" — đúng thứ mà bản mẫu
   * chủ đầu tư gửi lại đặt vào ô Thương hiệu. Tracking tổng không có cột nào
   * cho nó, nên nếu không mang sang từ đây thì ô ấy trong hồ sơ ra "N/A" trong
   * khi nhà thầu đã ghi rõ tên vật liệu mình trình.
   */
  { key: 'supplierCode', label: 'Mã NCC đề xuất', to: 'brand' },
];

/* Ảnh so bằng **số lượng**, vì hai tấm ảnh khác nhau không so được bằng chuỗi. */
const IMAGE_FIELD = { key: 'images', label: 'Ảnh mẫu đã duyệt', to: 'images' };

/**
 * So PMTK với Tracking tổng và nói rõ sẽ đổi những gì, trước khi đổi.
 *
 * Không áp gì ở đây. Kết quả là một bản kế hoạch để người dùng đọc: mã nào đổi,
 * đổi từ gì sang gì, mã nào PMTK có mà Tracking không có, mã nào ngược lại, và
 * chỗ nào mâu thuẫn cần quyết định.
 */
export function planPmtkSync(pmtk, records) {
  const byCode = new Map(records.filter((r) => r.code).map((r) => [normalize(r.code), r]));
  const changes = [];
  const variants = [];
  const unmatched = [];
  const untouched = [];

  pmtk.rows.forEach((entry) => {
    const record = byCode.get(normalize(entry.code));

    if (!record) {
      /*
       * Mã lạ với Tracking. Đây là chỗ quyết định hậu tố có phải phương án hay
       * không, và nó dựa vào **sự thật trong dữ liệu**: mã gốc có mặt trong
       * Tracking thì đây là phương án của nó và cần thêm một dòng; mã gốc
       * không có thì đây chỉ là một mã Tracking chưa biết tới.
       */
      const parent = entry.variant ? byCode.get(normalize(entry.base)) : null;
      if (parent) variants.push({ entry, parent });
      else unmatched.push(entry);
      return;
    }

    const diffs = SYNC_FIELDS.map((field) => {
      const before = String(record.proposal?.[field.to] || '').trim();
      const after = String(entry[field.key] || '').trim();
      return { ...field, before, after, changed: after && after !== before, cleared: !after && !!before };
    }).filter((d) => d.changed || d.cleared);

    /*
     * Ảnh là trường quan trọng nhất của lần đồng bộ này, nên nó được nêu riêng
     * chứ không lẫn vào phần chữ: người duyệt cần biết mã nào vừa có ảnh mẫu
     * đã duyệt, mã nào PMTK không kèm ảnh nào.
     */
    const beforeImages = (record.proposal?.images || []).length;
    const afterImages = entry.images.length;
    if (afterImages) {
      diffs.push({
        ...IMAGE_FIELD,
        before: beforeImages ? `${beforeImages} ảnh` : '',
        after: `${afterImages} ảnh`,
        changed: true,
        cleared: false,
        images: entry.images,
      });
    }

    if (diffs.length) changes.push({ code: record.code, key: record.key, entry, diffs });
    else untouched.push(entry.code);
  });

  const inPmtk = new Set(pmtk.rows.map((e) => normalize(e.code)));
  const missing = records
    .filter((r) => r.code && !inPmtk.has(normalize(r.code)))
    .map((r) => r.code);

  /*
   * Cảnh báo cần quyết định, tách khỏi cảnh báo chỉ để biết.
   *
   * `duplicates` là mâu thuẫn trong chính file PMTK — phải chọn. `cleared` là
   * PMTK bỏ trống một ô mà Tracking đang có nội dung: không rõ là đã xoá thật
   * hay chỉ chưa điền, nên cũng phải hỏi.
   */
  const decisions = [
    ...pmtk.duplicates.map((d) => ({
      kind: 'duplicate',
      code: d.code,
      text: `${d.code} xuất hiện hai lần trong PMTK (dòng ${d.rows.map((n) => n + 1).join(' và ')}) với nội dung khác nhau.`,
    })),
    ...changes.filter((c) => c.diffs.some((d) => d.cleared)).map((c) => ({
      kind: 'cleared',
      code: c.code,
      text: `${c.code}: PMTK để trống ${c.diffs.filter((d) => d.cleared).map((d) => d.label).join(', ')} trong khi Tracking đang có nội dung.`,
    })),
  ];

  return { changes, variants, unmatched, missing, untouched, decisions };
}

/**
 * Giá trị đệ trình sau đồng bộ, theo mã vật liệu.
 *
 * Đây là "trạng thái xanh dương": nó sống cạnh giá trị cũ chứ không thay thế,
 * nên lúc nào cũng quay lại được và lúc nào cũng so được.
 */
export function syncedValues(plan, { keepCleared = true, imageRefs = {} } = {}) {
  const values = {};
  plan.changes.forEach((change) => {
    const next = {};
    change.diffs.forEach((diff) => {
      if (diff.cleared && keepCleared) return;   // PMTK trống thì giữ giá trị cũ
      /*
       * Ảnh không lưu được vào cấu hình dự án dưới dạng blob — workbook bị giải
       * phóng ngay sau khi đọc. Nên chúng được tải lên kho file của dự án
       * trước, và ở đây chỉ lưu **tên file đã lưu**, thứ mở lại được về sau.
       */
      if (diff.to === 'images') { next.images = imageRefs[change.code] || []; return; }
      next[diff.to] = diff.after;
    });
    if (Object.keys(next).length) {
      values[change.code] = { ...next, at: change.entry.sourceRow, approval: change.entry.approval };
    }
  });
  return values;
}
