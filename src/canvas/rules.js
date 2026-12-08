import { formRows, readsOf } from '../matForm.js';
import {
  TRACKING_TABLE, FORM_TABLE, isTrackingSource, trackingSourceForField,
} from './tree.js';

/*
 * Logic mapping, viết bằng thứ **không dính vào file nào cả**.
 *
 * Đồ thị trên bàn mapping nói bằng toạ độ: "cột E9:E94 chạy tới ô D9". Cả hai
 * vế đều là chuyện của một cặp file cụ thể — đổi Tracking thì cột đổi chỗ, đổi
 * form mẫu thì ô đổi số dòng, và cái người dùng đã dựng công phu tan theo.
 *
 * Nên logic được ghi ở một tầng cao hơn: **vùng.trường nào chạy vào dòng form
 * nào, ở cột nào của form**. `contract.details → brand · yêu cầu theo HĐ` đúng
 * với mọi dự án, mọi file Tracking, mọi bản form — vì nó nói về *vai trò*, còn
 * toạ độ thì mỗi lần mở lại tự tra ra.
 *
 * Và không lưu cả bộ mối nối, chỉ lưu **phần người dùng đã đổi so với mặc
 * định**: đường tự thêm, đường đã bỏ, quy tắc đã sửa. Lưu trọn bộ thì mọi cải
 * tiến sau này của Ti-MAT không bao giờ tới được dự án cũ — đúng cái bẫy đã làm
 * bàn mapping và bản xuất nói khác nhau suốt một thời gian dài.
 */

/** Khoá của một mối nối. Hai read cùng cột vào cùng ô vẫn phân biệt được. */
export function linkKey(link) {
  const at = Number.isInteger(link.readIndex) ? `#${link.readIndex}` : '';
  return `${link.from}>${link.row}.${link.side}${at}`;
}

/** Tra qua lại giữa ô thật của form và cặp (dòng form, cột). */
export function formIndex(formNode) {
  const byCell = new Map();
  const byRole = new Map();
  (formNode?.data?.fields || []).forEach((field) => {
    byCell.set(field.key, field);
    byRole.set(`${field.formRow}.${field.side}`, field.key);
  });
  return { byCell, byRole };
}

export function edgeToLink(edge, index) {
  if (!isTrackingSource(edge.source)) return null;
  const field = index.byCell.get(edge.targetHandle);
  if (!field) return null;
  const data = edge.data || {};
  return {
    from: edge.sourceHandle,
    row: field.formRow,
    side: field.side,
    readIndex: Number.isInteger(data.readIndex) ? data.readIndex : null,
    rule: data.rule || '',
    arg: data.arg || '',
    when: data.when || '',
    note: data.note || '',
    manual: data.manual === true,
    auto: data.auto === true,
  };
}

export function linkToEdge(link, index, sourceIds = null) {
  const cell = index.byRole.get(`${link.row}.${link.side}`);
  /* Form hiện tại không có ô ấy thì mối nối này chưa dùng được — bỏ qua, không dựng. */
  if (!cell) return null;
  const source = trackingSourceForField(link.from, sourceIds);
  const at = Number.isInteger(link.readIndex) && link.readIndex ? `#${link.readIndex}` : '';
  return {
    id: `${source}:${link.from}->${FORM_TABLE}:${cell}${at}`,
    source,
    sourceHandle: link.from,
    target: FORM_TABLE,
    targetHandle: cell,
    data: {
      auto: link.manual ? false : true,
      manual: link.manual === true,
      note: link.note || '',
      rule: link.rule || '',
      arg: link.arg || '',
      when: link.when || '',
      ...(Number.isInteger(link.readIndex) ? { readIndex: link.readIndex } : {}),
    },
  };
}

/**
 * Bộ mối nối Ti-MAT tự nhận ra, từ `matForm.reads` và bố cục form hiện tại.
 *
 * Đây là **mặc định**, tính lại mỗi lần mở. Cải tiến định nghĩa dòng form là tự
 * động tới được mọi dự án, kể cả dự án dựng từ nhiều tháng trước.
 */
export function defaultLinks(sourceHandles, formNode) {
  const have = sourceHandles instanceof Set ? sourceHandles : new Set(sourceHandles || []);
  const out = [];

  (formNode?.data?.fields || []).forEach((field) => {
    const row = formRows.find((item) => item.key === field.formRow);
    if (!row) return;

    if (field.side === 'evaluation') {
      /*
       * Cột Đánh giá chép câu ở cột NOTE của Tracking. Hai dòng cuối của form
       * là câu trả lời cố định của chính cái form, không phải nội dung đọc ra.
       */
      if (!have.has('review.evaluation')) return;
      if (['test', 'packing'].includes(row.key)) return;
      out.push({
        from: 'review.evaluation', row: row.key, side: 'evaluation', readIndex: null,
        rule: '', arg: '', when: '', note: '', manual: false, auto: true,
      });
      return;
    }

    /* Mục hợp đồng do logic dựng sẵn điền, không nối từ cột nào. */
    if (field.side === 'contractRef') return;

    const side = field.side === 'contract' ? 'contract' : 'proposal';
    readsOf(row).forEach((read, readIndex) => {
      if (!have.has(read.from)) return;
      if (read.side && read.side !== side) return;
      const zone = read.from.split('.')[0];
      /*
       * `common.*` về cả hai bên; vùng riêng chỉ về đúng bên của nó. Vùng Khác
       * (Leadtime, CO&CQ, Remarks) về bên đệ trình — đúng như logic dựng sẵn
       * đọc. Thiếu dây này thì bàn mapping không vẽ gì vào dòng Kiểm tra mà file
       * xuất vẫn điền, và cắt dây không có tác dụng (user 19/09, E17).
       */
      if (zone !== 'common' && zone !== side && !(zone === 'review' && side === 'proposal')) return;
      out.push({
        from: read.from, row: row.key, side: field.side, readIndex,
        rule: read.rule || '', arg: read.arg || '', when: read.when || '', note: '',
        manual: false, auto: true,
      });
    });
  });

  return out;
}

/**
 * Người dùng đã đổi gì so với mặc định — đây là thứ đáng lưu và mang đi.
 *
 * Ba loại: đường tự kéo thêm, đường mặc định đã bỏ, và quy tắc trích đã sửa
 * tay. Bỏ một đường mặc định trước đây không lưu được ở đâu cả, nên mở lại là
 * nó mọc lại — cắt xong thấy nó quay về là mất lòng tin vào cả cái bàn.
 */
export function diffRules(defaults, current) {
  const def = new Map(defaults.map((link) => [linkKey(link), link]));
  const cur = new Map(current.map((link) => [linkKey(link), link]));

  const removed = [...def.keys()].filter((key) => !cur.has(key));
  const added = current
    .filter((link) => !def.has(linkKey(link)))
    .map(({ from, row, side, readIndex, rule, arg, when, note }) => ({
      from, row, side, readIndex, rule, arg, when, note, manual: true,
    }));

  const tuned = [];
  cur.forEach((link, key) => {
    const base = def.get(key);
    if (!base) return;
    if (link.rule !== base.rule || link.arg !== base.arg || link.when !== base.when || link.note !== base.note) {
      tuned.push({ key, rule: link.rule, arg: link.arg, when: link.when, note: link.note });
    }
  });

  return { removed, added, tuned };
}

/**
 * Đọc bộ luật ra từ một đồ thị **đã lưu từ trước khi có bộ luật**.
 *
 * Ở đây phải dè dặt hơn `diffRules`. Một mối nối mặc định vắng mặt trong đồ thị
 * cũ có thể vì người dùng đã cắt nó, mà cũng có thể vì hồi ấy Ti-MAT chưa nghĩ
 * ra mối nối ấy — không cách nào phân biệt. Ghi nhầm thành "đã cắt" là khoá
 * vĩnh viễn một mối nối đúng, nên lần chuyển đổi này **không ghi nhận xoá nào**.
 *
 * Đường tự thêm chỉ nhận những đường mang dấu `manual`. Đường không dấu là di
 * tích của định nghĩa đời trước — giữ lại là giữ đúng những lỗi đã sửa xong.
 * Ghi chú thì luôn là chữ người dùng tự viết nên luôn được giữ.
 */
export function deriveRules(defaults, links) {
  const def = new Map(defaults.map((link) => [linkKey(link), link]));
  const added = links
    .filter((link) => link.manual === true && !def.has(linkKey(link)))
    .map(({ from, row, side, readIndex, rule, arg, when, note }) => ({
      from, row, side, readIndex, rule, arg, when, note, manual: true,
    }));

  const tuned = links
    .filter((link) => def.has(linkKey(link)) && (link.note || '').trim())
    .map((link) => {
      const base = def.get(linkKey(link));
      return { key: linkKey(link), rule: base.rule, arg: base.arg, when: base.when, note: link.note };
    });

  return { removed: [], added, tuned };
}

/** Mặc định + phần người dùng đã đổi = logic thật sự đang chạy. */
export function applyRules(defaults, rules) {
  if (!rules) return defaults;

  const gone = new Set(rules.removed || []);
  const tune = new Map((rules.tuned || []).map((item) => [item.key, item]));

  const kept = defaults
    .filter((link) => !gone.has(linkKey(link)))
    .map((link) => {
      const patch = tune.get(linkKey(link));
      return patch
        ? { ...link, rule: patch.rule || '', arg: patch.arg || '', when: patch.when || '', note: patch.note || '' }
        : link;
    });

  const have = new Set(kept.map(linkKey));
  const extra = (rules.added || [])
    .filter((link) => !have.has(linkKey(link)))
    .map((link) => ({ ...link, manual: true, auto: false }));

  return [...kept, ...extra];
}

/**
 * Quy tắc trích mà Ti-MAT vẫn dùng cho một dòng form, ở một bên.
 *
 * Dùng cho **dây nối thẳng từ cột**: người dùng kéo cột “Description” vào dòng
 * Kích thước là đang muốn lấy *phần kích thước* trong ô ấy, không phải cả khối
 * chữ. Nhưng Ti-MAT không tự ý áp — nó chỉ **gợi ý**, bấm mới đổi, vì dây là
 * thứ người dùng vẽ ra và đổi ngầm thì hồ sơ đi một đằng, màn hình nói một nẻo.
 */
export function suggestRule(rowKey, side) {
  const row = formRows.find((item) => item.key === rowKey);
  if (!row) return null;
  const want = side === 'contract' ? 'contract' : 'proposal';
  const read = readsOf(row).find((item) => {
    if (item.when === 'empty') return false;
    if (!item.rule) return false;
    const zone = String(item.from || '').split('.')[0];
    return zone === want;
  });
  return read ? { rule: read.rule, arg: read.arg || '' } : null;
}

/** Có thật sự khác mặc định không — để giao diện khỏi khoe một con số 0. */
export function ruleCount(rules) {
  if (!rules) return 0;
  return (rules.removed?.length || 0) + (rules.added?.length || 0) + (rules.tuned?.length || 0);
}

export const emptyRules = () => ({ removed: [], added: [], tuned: [] });
