/*
 * Tách thông tin trong một ô Tracking / spec thành trường.
 *
 * Tracking thật không ghi mỗi thứ một ô. Một ô mã gom bảy mã xuống dòng; cột
 * "Details" ghi nhãn (Description / Finished / Size / Colour / Code) còn cột
 * bên cạnh — không có tiêu đề — ghi giá trị theo đúng thứ tự dòng; cột Supplier
 * gói cả hãng, người liên hệ, số điện thoại, email vào một ô. Mapping ra form
 * cần từng thứ riêng, nên phải tách.
 *
 * Mỗi giá trị tách ra mang theo **cách tách**:
 *   `khop` — số nhãn khớp số dòng giá trị, hoặc có nhãn đi kèm: chắc chắn
 *   `doan` — phải tách theo mẫu (kích thước, màu, hoàn thiện…): Ti-MAT còn do
 *            dự, nên ô nhận nó sẽ bị tô cảnh báo khi xuất (quyết định 12/09)
 *
 * File này không đụng DOM, không import module nào của app: chạy được mọi nơi.
 */

export const fold = (text) => String(text ?? '')
  .toLowerCase()
  .normalize('NFD')
  .replace(/\p{Diacritic}/gu, '')
  .replace(/đ/g, 'd')
  .replace(/\s+/g, ' ')
  .trim();

const clean = (text) => String(text ?? '').replace(/[ \t ]+/g, ' ').replace(/ *\r?\n */g, '\n').trim();

/*
 * Mã vật liệu: chữ – chữ – số, dấu nối là "-" hoặc "." (1.3.23).
 *
 * Nhận "PR-TL-01", "R-PT-01", "SA-ST06B", "CR-PT-01", "R-VN-012A", và từ nay
 * cả "R.ST1" / "R.FB1" / "R.EP12" (Tracking MSB_ROX) lẫn "FB-08" (bảng 8091).
 * Luật cũ đòi dấu gạch và 2–3 chữ số nên không nhận một mã nào của hai họ ấy,
 * khiến bước soát phân nhóm kết luận "cột mã không có ô nào giống mã vật liệu"
 * ngay trên chính cột mã. Vẫn đòi **có dấu nối** và tối đa 3 chữ số, nên
 * "NFPA 701", "CAL 117", "LK 1189T", "ISO-9001" không bị nhận nhầm thành mã.
 */
const CODE_SOURCE = '\\b[A-Z]{1,3}[-.][A-Z]{0,4}[-.]?\\d{1,3}[A-Za-z]?\\b';
export const materialCodes = (text) => [...String(text ?? '').matchAll(new RegExp(CODE_SOURCE, 'g'))].map((m) => m[0]);
export const looksLikeCode = (text) => new RegExp(`^${CODE_SOURCE}$`).test(String(text ?? '').trim());

/**
 * Một ô mã gom **nhiều mã** thì trả về danh sách; ô chỉ có một mã, hay có chữ
 * khác ngoài mã (vd. "SA-LM01.1"), thì trả về null — không tách bừa.
 */
export function splitCodeCell(text) {
  const codes = materialCodes(text);
  if (codes.length < 2) return null;
  const rest = codes.reduce((t, code) => t.replace(code, ' '), String(text)).replace(/[\s,;/&+]+/g, '');
  return rest ? null : [...new Set(codes)];
}

/* Ô chỉ gồm nhãn kết thúc bằng ":" — cột nhãn của một cặp nhãn–giá trị. */
export function isLabelList(text) {
  const t = clean(text);
  if (!t) return false;
  const labels = [...t.matchAll(/([^:\n]+?)\s*:/g)];
  const rest = t.replace(/[^:\n]+?\s*:/g, '').replace(/\s+/g, '');
  return labels.length >= 2 && rest.length <= 3;
}

const KINDS = [
  ['description', /description|mo ta/], ['finished', /finish|hoan thien/], ['size', /size|kich thuoc/],
  ['colour', /colou?r|mau/], ['slip', /slip|chong truot/], ['thickness', /thickness|do day/],
  ['composition', /composition|cau tao/], ['material', /material|chat lieu/], ['origin', /origin|xuat xu/],
  ['code', /code|ma\b/],
];
export const kindOf = (label) => KINDS.find(([, re]) => re.test(fold(label)))?.[0] || 'khac';

export const KIND_LABEL = {
  description: 'Description / Mô tả', finished: 'Finished / Hoàn thiện', size: 'Size / Kích thước',
  colour: 'Colour / Màu', slip: 'Slip resistance / Độ chống trượt', thickness: 'Thickness / Độ dày',
  composition: 'Composition / Cấu tạo', material: 'Material / Chất liệu', origin: 'Origin / Xuất xứ',
  code: 'Code / Mã', productCode: 'Mã sản phẩm', brandFromCode: 'Hãng (dòng Code)',
};

const COLOUR = /\b(off white|white|grey|gray|black|brown|beige|cream|blue|green|red|yellow|gold|silver|bronze|natural|walnut|oak|light|dark)\b|trắng|xám|đen|nâu|kem|xanh|đỏ|vàng|bạc|ghi|màu/i;
const FINISH = /\b(matt?|gloss|glossy|polish(ed)?|honed|satin|brushed|textured|solf matt|soft matt)\b|mờ|bóng|nhám|sần/i;
const SIZE = /\d+(?:[.,]\d+)?\s*[x×]\s*\d+(?:[.,]\d+)?(?:\s*[x×]\s*\d+(?:[.,]\d+)?)?\s*(?:mm|cm|m)\b(?:\s*,?\s*(?:dày|thk|thickness)\s*[\d.,\-–]+\s*mm)?/i;

/* "Porcelain tile/ Gạch bán sứ Matt/ Mờ" → ["Porcelain tile/ Gạch bán sứ", "Matt/ Mờ"]. */
function bilingualSegments(line) {
  const re = /((?:[A-Za-z][A-Za-z.&()'-]*\s+)*[A-Za-z][A-Za-z.&()'-]*)\s*\/\s*/g;
  const hits = [...line.matchAll(re)];
  if (!hits.length) return line.trim() ? [line.trim()] : [];
  return hits.map((m, i) => {
    const end = i + 1 < hits.length ? hits[i + 1].index : line.length;
    const vi = line.slice(m.index + m[0].length, end).trim();
    return vi ? `${m[1].trim()}/ ${vi}` : m[1].trim();
  });
}

function splitBrandCode(value) {
  const m = /^(.*?)\s*[|ǀ]\s*(.+)$/.exec(value || '');
  return m ? { brand: m[1].trim(), code: m[2].trim() } : null;
}

function finish(fields) {
  const bc = splitBrandCode(fields.code?.value);
  if (bc) {
    fields.brandFromCode = { ...fields.code, value: bc.brand };
    fields.productCode = { ...fields.code, value: bc.code };
  } else if (fields.code) {
    fields.productCode = { ...fields.code };
  }
  return fields;
}

function joinText(fields) {
  return Object.entries(fields)
    .filter(([k]) => KIND_LABEL[k] && !['productCode', 'brandFromCode'].includes(k))
    .map(([k, f]) => `${KIND_LABEL[k]}: ${f.value}`).join('\n');
}

/**
 * Cặp cột nhãn–giá trị (E "Details" + F không tiêu đề).
 * @returns {{ how: 'khop'|'doan'|'trong', fields: object, text: string }}
 */
export function pairFields(labelsText, valuesText) {
  const labels = [...clean(labelsText).matchAll(/([^:\n]+?)\s*:/g)].map((m) => m[1].trim()).filter(Boolean);
  const lines = clean(valuesText).split('\n').map((t) => t.trim()).filter(Boolean);
  const fields = {};
  const put = (k, value, line, how) => { if (value && !fields[k]) fields[k] = { value, line, how }; };
  if (!lines.length) return { how: 'trong', fields, text: clean(labelsText) };
  if (labels.length && labels.length === lines.length) {
    labels.forEach((label, i) => put(kindOf(label), lines[i], i + 1, 'khop'));
    finish(fields);
    return { how: 'khop', fields, text: labels.map((l, i) => `${l}: ${lines[i]}`).join('\n') };
  }
  lines.forEach((raw, i) => {
    let line = raw;
    const bc = splitBrandCode(line);
    if (bc) { put('code', `${bc.brand} | ${bc.code}`, i + 1, 'doan'); return; }
    const size = SIZE.exec(line);
    if (size) { put('size', size[0].trim(), i + 1, 'doan'); line = line.replace(size[0], ' '); }
    const slip = /\bR\s?\d{1,2}\b/.exec(line);
    if (slip) { put('slip', slip[0], i + 1, 'doan'); line = line.replace(slip[0], ' '); }
    bilingualSegments(line.replace(/\s+/g, ' ').trim()).forEach((seg) => {
      if (FINISH.test(seg) && !fields.finished) put('finished', seg, i + 1, 'doan');
      else if (COLOUR.test(seg) && !fields.colour) put('colour', seg, i + 1, 'doan');
      else if (!fields.description) put('description', seg, i + 1, 'doan');
    });
  });
  finish(fields);
  return { how: 'doan', fields, text: joinText(fields) || clean(valuesText) };
}

/* Một ô tự mang nhãn từng dòng: "Type: Marble\nCode: Napoli green". */
export function inlineFields(text) {
  const fields = {};
  clean(text).split('\n').forEach((line, i) => {
    const at = line.indexOf(':');
    if (at < 0) return;
    const kind = kindOf(line.slice(0, at));
    const value = line.slice(at + 1).trim();
    if (value && kind !== 'khac' && !fields[kind]) fields[kind] = { value, line: i + 1, how: 'khop' };
  });
  return finish(fields);
}

/** "Firm/ Thương hiệu: Jotun Việt Nam OR EQUIVALENT Contact/Liên hệ: … Tel.No/ SĐT: … Email/ …" */
export function supplierFields(text) {
  const t = clean(text);
  const out = {};
  if (!t) return out;
  /* Nhãn bắt đầu bằng chữ hoa + chữ thường, để "EQUIVALENT Contact/" không bị nuốt thành nhãn. */
  const re = /([A-Z][a-z][A-Za-z.]*(?:\s[A-Za-z][a-z.]+)?\s*\/\s*[^:\n]{1,24}?)\s*:/g;
  const hits = [...t.matchAll(re)];
  hits.forEach((m, i) => {
    const end = i + 1 < hits.length ? hits[i + 1].index : t.length;
    const value = t.slice(m.index + m[0].length, end).replace(/\s+/g, ' ').replace(/^'+/, '').trim();
    const n = fold(m[1]);
    const key = /firm|thuong hieu|brand/.test(n) ? 'firm' : /contact|lien he/.test(n) ? 'contact'
      : /tel|sdt/.test(n) ? 'tel' : /email|thu dien tu/.test(n) ? 'email' : null;
    if (key && !out[key]) out[key] = value.replace(/^'/, '');
  });
  if (out.firm) {
    out.brand = out.firm.replace(/\s+OR\s+EQUIVALENT\b.*$/i, '').trim();
    out.equivalent = /OR\s+EQUIVALENT/i.test(out.firm);
  }
  return out;
}

const VI = /[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/i;

/** Ô song ngữ xuống dòng ("Bathroom - Wall, floor\nPhòng tắm - Tường, sàn") → { en, vi }. */
export function splitBilingual(text) {
  const lines = clean(text).split('\n').map((t) => t.trim()).filter(Boolean);
  let en = lines.filter((t) => !VI.test(t)).join(' ');
  let vi = lines.filter((t) => VI.test(t)).join(' ');
  if (lines.length === 1 && VI.test(lines[0])) {
    const words = lines[0].split(' ');
    const at = words.findIndex((w) => VI.test(w));
    en = words.slice(0, at).join(' ');
    vi = words.slice(at).join(' ');
  }
  return { en: en.replace(/\s+/g, ' ').trim(), vi: vi.replace(/\s+/g, ' ').trim() };
}

/*
 * Tách ô Vị trí thành **từng vị trí** (user 23/11: mỗi vị trí một dòng, không
 * ghi liền cách nhau bởi dấu phẩy).
 *
 * Ô Vị trí trong Tracking không có khuôn đều. Đo trên RFA thật, cùng một ô có:
 *   - nhiều vị trí dính trên một dòng: "Bathroom - Vanity Powder room - Vanity
 *     Phòng tắm - Vanity" — Excel tự xuống dòng khi hiện nên người gõ không thấy;
 *   - một cụm bị ngắt giữa chừng: "Built in furniture: Buffet" ↵ "counter";
 *   - dấu phẩy tách vị trí ("Wall, ceiling") lẫn dấu phẩy trong một vị trí
 *     ("Phòng họp 01, 02").
 * Nên luật đi theo cấu trúc chung chứ không theo một dấu:
 *   1. dòng mở bằng chữ thường hoặc chữ số, hoặc dòng trên còn mở ngoặc chưa
 *      đóng, là phần nối của dòng trên;
 *   2. dấu phẩy / chấm phẩy tách vị trí, trừ khi đứng trước chữ số;
 *   3. một chữ in hoa đổi tiếng (Anh → Việt: "Chair Ghế đôn") mở vị trí mới;
 *   4. trong "Tên - Hạng mục", một chữ in hoa mở vị trí mới nếu phía sau nó còn
 *      " - " nữa ("Bathroom - Vanity Powder room - Vanity").
 * Ô thật sự mơ hồ ("Bedroom - Make up desk Bathroom") thì để nguyên — không
 * đoán theo nghĩa của chữ.
 */
export function splitLocations(text) {
  /* NFC: có ô gõ dấu kiểu tổ hợp ("o" + dấu huyền rời) — không chuẩn hoá thì
     không nhận ra chữ Việt. */
  const dong = String(text ?? '').normalize('NFC').replace(/\r/g, '').split('\n')
    .map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const ghep = [];
  dong.forEach((l) => {
    const truoc = ghep[ghep.length - 1] || '';
    const moNgoac = (truoc.match(/\(/g) || []).length > (truoc.match(/\)/g) || []).length;
    if (ghep.length && (/^[\p{Ll}\d]/u.test(l) || moNgoac)) ghep[ghep.length - 1] += ` ${l}`;
    else ghep.push(l);
  });
  const out = [];
  ghep.forEach((l) => {
    /* Dấu phẩy trong ngoặc là của một vị trí: "Living Room (ESA, DSA)". */
    const giu = l.replace(/\([^()]*\)/g, (m) => m.replace(/[;,]/g, (c) => (c === ',' ? '\u0001' : '\u0002')));
    giu.split(/\s*[;,]\s*(?=[^\s\d])/u).forEach((tho) => {
      const phan = tho.replace(/\u0001/g, ',').replace(/\u0002/g, ';');
      const tu = phan.split(' ').filter(Boolean);
      let cur = [];
      /* Số chữ của hạng mục đã đọc sau dấu "-"; -1 là chưa gặp dấu "-" nào. */
      let sauGach = -1;
      tu.forEach((w, i) => {
        const conGach = tu.slice(i + 1).includes('-');
        const doiTieng = cur.length && VI.test(w) && !VI.test(cur.join(' '));
        const hoa = /^\p{Lu}/u.test(w);
        if (hoa && (doiTieng || (sauGach >= 1 && conGach))) {
          out.push(cur.join(' '));
          cur = [];
          sauGach = -1;
        }
        cur.push(w);
        if (w === '-') sauGach = 0;
        else if (sauGach >= 0) sauGach += 1;
      });
      if (cur.length) out.push(cur.join(' '));
    });
  });
  return out.map((s) => s.replace(/\s+-\s+/g, ' - ').trim()).filter(Boolean);
}

/**
 * Ô Vị trí thành các dòng để ghi vào form: mỗi vị trí một dòng, hai thứ tiếng
 * cùng số vị trí thì ghép thành cặp "EN / VI" theo thứ tự. Không ghép được (số
 * vị trí hai bên lệch nhau) thì giữ đúng thứ tự trong ô, mỗi vị trí một dòng —
 * Ti-MAT không đoán cặp nào đi với cặp nào.
 */
export function locationLines(text, lang = '') {
  const ds = splitLocations(text);
  const en = ds.filter((s) => !VI.test(s));
  const vi = ds.filter((s) => VI.test(s));
  if (lang === 'en') return en.join('\n');
  if (lang === 'vi') return vi.join('\n');
  if (en.length && en.length === vi.length) return en.map((e, i) => `${e} / ${vi[i]}`).join('\n');
  return ds.join('\n');
}

/*
 * Nhận ra từng dòng của ô Details **theo nội dung** (user 23/11: người nhập
 * không giữ thứ tự — kích thước có khi ở dòng 2, có khi ở dòng 4).
 *
 * Đo trên 141 ô cột K của RFA thật: thứ tự hay gặp là Chủng loại · Hoàn thiện ·
 * Kích thước · Màu · Hãng | dòng · Mã, nhưng có ô thiếu dòng hoàn thiện, có ô
 * màu đứng trước kích thước, có ô "Refer to drawing / Tham" ↵ "khảo bản vẽ" bị
 * ngắt giữa câu. Nên:
 *   1. dòng mở bằng chữ thường là phần nối của dòng trên; cụm "Tham khảo bản
 *      vẽ" dính chữ khác phía sau thì tách ra;
 *   2. mỗi dòng được chấm điểm theo dấu hiệu chắc chắn: dấu | → hãng; số đo có
 *      đơn vị / Width / Thickness / tham khảo bản vẽ → kích thước; dòng gần như
 *      chỉ có chữ hoàn thiện → hoàn thiện; chỉ có chữ màu → màu. Dòng đầu tiên
 *      thường là chủng loại nên bị trừ điểm cho các loại khác;
 *   3. mỗi loại nhận dòng điểm cao nhất, mỗi dòng một loại;
 *   4. chủng loại = dòng đầu chưa có loại; mã = dòng cuối chưa có loại có chữ số
 *      hoặc chữ in hoa kiểu mã; một chỗ trống duy nhất giữa hai loại đã biết thì
 *      lấp theo thứ tự (vd. "Margalida Travertin" nằm giữa kích thước và mã → màu).
 * Không thấy thì trả rỗng — không đoán bừa sang dòng khác.
 */
export const DETAIL_KINDS = {
  chungloai: 'Chủng loại', hoanthien: 'Hoàn thiện', kichthuoc: 'Kích thước', mau: 'Màu', hang: 'Hãng | dòng', ma: 'Mã',
};
const THU_TU = ['chungloai', 'hoanthien', 'kichthuoc', 'mau', 'hang', 'ma'];
const BAN_VE = /-?\s*(?:refer to draw\w*|as per draw\w*)(?:\s*\/\s*tham khảo bản vẽ)?|tham khảo bản vẽ|theo bản vẽ/gi;
const SO_DO = /\d+(?:[.,]\d+)?\s*(?:mm|cm|m)\b|\d+\s*[x×]\s*\d+|\b(?:width|thk|thickness)\b|độ dày|\bdày\b|\d\s*sqf/gi;
const HOAN_THIEN = new RegExp(`${FINISH.source}|\\b(?:hairline|semi gloss|reflect|sandblast|soft|anti-?\\s*fingerprint\\w*)\\b|xước|chống vân tay|phản chiếu|phun cát|mềm`, 'gi');
/* Độ chống trượt "R10" đi kèm dòng hoàn thiện, nhưng một mình nó không phải hoàn thiện. */
const CHONG_TRUOT = /\bR\s?\d{1,2}\b/gi;
/* Nhãn có sẵn trong dòng ("Colour/Màu: …") thì tin nhãn. */
const NHAN_LOAI = { description: 'chungloai', material: 'chungloai', finished: 'hoanthien', size: 'kichthuoc', thickness: 'kichthuoc', colour: 'mau', code: 'ma' };
const nhanCua = (l) => {
  const m = /^([^\d:_][^\d:]{1,29}):\s*(\S.*)$/.exec(l);
  const loai = m && kindOf(m[1]);
  const k = loai && NHAN_LOAI[loai];
  /* Nhãn của khung Details thì bỏ nhãn; "Độ dày: 5mm" thì giữ nguyên vì "5mm" một mình mất nghĩa. */
  return k ? { k, value: loai === 'thickness' ? l : m[2].trim() } : null;
};
/* Dòng ghi chú: "_GROUTING COLOUR: …", "Faces: 12", "80% wool …" — không phải mã. */
const laGhiChu = (l) => /^_/.test(l) || /^[^\d:]{2,30}:/.test(l) || THANH_PHAN.test(l);
const MAU = new RegExp(`${COLOUR.source}|\\b(?:brass|clear|transparent|tint(?:ed)?|orange|pink|teal|graphite|smoke)\\b|đồng|trong suốt|hồng|cam|trà|khói|nhạt|đậm|sáng|tối|ấm`, 'gi');
const MAU_CUM = /colou?r to match|đồng màu|\bmàu\b/i;
const THANH_PHAN = /\d+\s*%\s*(?:wool|nylon|polyester|viscose|cotton|sợi)/i;
/* Số chữ còn lại sau khi bỏ các phần khớp: càng ít thì dòng càng "thuần" một loại. */
const conChu = (s, ...res) => res.reduce((t, re) => t.replace(re, ' '), s)
  .split(/[\s/,.;:()+\-–_|ǀ]+/).filter((w) => /\p{L}{2,}/u.test(w)).length;

/*
 * Tên vật liệu: dòng mang nó là dòng Chủng loại, dù đứng ở dòng mấy (1.3.42).
 * Tracking RFA REV 26/11 mở ô bằng mã ("100200 Marble Name") rồi mới tới
 * "Porcelain tile/ Gạch bán sứ_Matt/ Mờ" — luật cũ "chủng loại = dòng đầu" lấy nhầm mã.
 */
const VAT_LIEU = /\b(?:tiles?|porcelain|ceramic|mosaic|glass|mirror|stone|marble|granite|quartz|terrazzo|laminate|veneer|wood|timber|plywood|mdf|fabric|leather|carpet|rug|vinyl|wall ?covering|wallpaper|paint|stainless|steel|aluminium|aluminum|skirting|gypsum|plaster|acrylic)\b|(?<![\p{L}])(?:gạch|kính|gương|đá|gỗ|vải|thảm|giấy dán tường|sơn|inox|thép|nhôm|len chân tường|thạch cao)(?![\p{L}])/iu;

/*
 * Một dòng gói nhiều thông tin bằng dấu "_" ("1200x2400x6mm_R9_Dark Grey/ Xám đậm")
 * được tách thành đoạn để nhận từng đoạn; đoạn không rõ loại sẽ gắn lại vào đoạn
 * trước nó, nên "1200x2400x6mm_R9" vẫn ra nguyên như trước.
 */
function doanDong(text) {
  return detailLines(text).flatMap((l0, nhom) => {
    /* "_GROUTING COLOUR: …" là dòng ghi chú: giữ dấu "_" để nó vẫn là ghi chú. */
    const l = laGhiChu(l0) && /:/.test(l0) ? l0 : (l0.replace(/^[\s_]+|[\s_]+$/g, '') || l0);
    const phan = l.split(/\s*_+\s*/);
    const doan = phan.length < 2 || !phan.every((p) => p.trim().length >= 2)
      ? [{ text: l, nhom, tach: false, noi: '_' }]
      : phan.map((p, i) => ({ text: p.trim(), nhom, tach: i > 0, noi: '_' }));
    return doan.flatMap((d) => tachHoanThien(d));
  });
}

/*
 * "Primer paint/ Sơn lót Solf Matt/ Mờ": chủng loại và hoàn thiện song ngữ viết
 * liền trên một dòng. Đoạn song ngữ cuối dòng chỉ gồm chữ hoàn thiện thì tách ra
 * (1.3.42) — để Chủng loại không mang "Matt/ Mờ" và Hoàn thiện có chỗ của nó.
 */
function tachHoanThien(d) {
  const segs = bilingualSegments(d.text);
  if (segs.length < 2) return [d];
  const cuoi = segs[segs.length - 1];
  const laHT = (s) => new RegExp(HOAN_THIEN.source, 'i').test(s) && conChu(s, HOAN_THIEN) <= 1;
  if (!laHT(cuoi) || laHT(segs[0])) return [d];
  /* "Gỗ oak Solf Matt/ Mờ": phần tiếng Anh bắt cả "oak" — cắt từ chữ hoàn thiện đầu tiên. */
  const en = cuoi.split('/')[0].trim();
  const dauHT = new RegExp(HOAN_THIEN.source, 'i').exec(en);
  /* Cắt từ chữ hoàn thiện, không từ đầu phần tiếng Anh: bilingualSegments chỉ nhận chữ không dấu nên "lót Solf Matt/" khớp từ "t". */
  const cat = d.text.lastIndexOf(en) + (dauHT ? dauHT.index : 0);
  const dau = cat > 0 ? d.text.slice(0, cat).trim() : '';
  if (!dau) return [d];
  return [{ ...d, text: dau }, { text: d.text.slice(cat).trim(), nhom: d.nhom, tach: true, noi: ' ' }];
}

/* Dòng đầu ngắn kiểu mã ("100200 Marble Name", "AB1234XY") — chỉ dùng khi không còn chỗ nào khác là mã. */
const laMaNgan = (l) => !/[/:]/.test(l) && l.split(/\s+/).length <= 4 && /\d|\b[A-Z]{2,}\b/.test(l) && !laGhiChu(l);

/* Câu dặn màu/hoàn thiện ("Finish color AB-003…", "Color to match XY12…") không phải chủng loại dù có chữ vật liệu. */
const DAN_MAU = /^(?:finish colou?r|colou?r to match|painted colou?r|to match|màu theo)\b/i;

/*
 * Tên sản phẩm không số ("Granito", "Bianco Name"): chỉ nhận là Loại/mã
 * khi ô đã có đủ các dòng thuộc tính khác — tức dòng này chắc chắn là phần thừa
 * mang tên, không phải một thuộc tính bị nhận sót.
 */
const laTenSanPham = (l) => !/[/:,;]/.test(l) && l.split(/\s+/).length <= 3 && /^\p{Lu}/u.test(l)
  && !DAN_MAU.test(l) && !/^by\b/i.test(l) && !laGhiChu(l) && !VAT_LIEU.test(l);

function detailLines(text) {
  const goc = String(text ?? '').normalize('NFC').replace(/\r/g, '').split('\n')
    .map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const noi = [];
  goc.forEach((l) => {
    if (noi.length && /^\p{Ll}/u.test(l)) noi[noi.length - 1] += ` ${l}`;
    else noi.push(l);
  });
  return noi.flatMap((l) => {
    const m = /^(.*?(?:tham khảo bản vẽ|theo bản vẽ))\s+(\S.{2,})$/i.exec(l);
    return m ? [m[1], m[2]] : [l];
  });
}

function diemDong(l, i, sauHang = Infinity) {
  const s = {};
  /* Dòng đầu thường là chủng loại; dòng sau dòng "Hãng | dòng" là thông số phụ (Pitch, thành phần…). */
  const tru = (i === 0 ? 3 : 0) + (i > sauHang ? 3 : 0);
  const bc = /^(.*?)\s*[|ǀ]\s*(.+)$/.exec(l);
  if (bc) {
    /* "Coffee brown | Nâu cafe": dấu | dùng làm dấu song ngữ của dòng màu. */
    if (new RegExp(COLOUR.source, 'i').test(bc[1]) && !VI.test(bc[1]) && VI.test(bc[2])) s.mau = 9;
    else s.hang = 10;
  }
  const nhan = nhanCua(l);
  if (nhan) { s[nhan.k] = 12; return s; }
  /* Dòng song ngữ ("Porcelain tile/ Gạch bán sứ") chắc hơn tên sản phẩm có chữ vật liệu ("100200 Marble Name"). */
  if (VAT_LIEU.test(l) && !DAN_MAU.test(l)) s.chungloai = laMaNgan(l) && /\d/.test(l) ? 5 : (VI.test(l) ? 8 : 7);
  /* Số đo thật thắng "tham khảo bản vẽ" khi ô có cả hai. */
  if (new RegExp(BAN_VE.source, 'i').test(l)) s.kichthuoc = (conChu(l, BAN_VE) <= 2 ? 8 : 5) - tru;
  else if (new RegExp(SO_DO.source, 'i').test(l)) s.kichthuoc = (conChu(l, SIZE, SO_DO) <= 3 ? 9 : 4) - tru;
  if (new RegExp(HOAN_THIEN.source, 'i').test(l) && conChu(l, HOAN_THIEN, CHONG_TRUOT, /\bN\/a\b/gi) <= 1) s.hoanthien = 8 - tru;
  else if (/^N\/a$/i.test(l)) s.hoanthien = 3;
  if (!s.mau) {
    if (new RegExp(MAU.source, 'i').test(l) && conChu(l, MAU) <= 2) s.mau = 9 - tru;
    else if (MAU_CUM.test(l)) s.mau = 6 - tru;
  }
  return s;
}

/**
 * Các dòng của ô Details, mỗi dòng gắn loại nhận ra được.
 * @returns {Array<{ text: string, kind: string }>} `kind` là khoá của DETAIL_KINDS hoặc '' (không rõ)
 */
/*
 * Mẫu đã học (1.3.42, user 27/11: "mở rộng khả năng tự học"). Mặc định tắt:
 * chỉ khi dự án bật "Dùng mẫu đã học" thì app đặt bộ chấm điểm này. Bộ chấm điểm
 * là `{ diem(kind, line) → số }` dựng từ những dòng người dùng đã chỉ ra
 * (`learning.js`), không gửi đi đâu, không tự sửa gì — chỉ thêm điểm khi nhận dòng.
 */
let HOC = null;
export const setDetailLearning = (scorer) => { HOC = scorer && typeof scorer.diem === 'function' ? scorer : null; };
export const detailLearning = () => HOC;

export function classifyDetailLines(text, hoc = HOC) {
  const doan = doanDong(text);
  const lines = doan.map((d) => d.text);
  const kind = lines.map(() => '');
  const hang = lines.findIndex((l) => /[|ǀ]/.test(l));
  const sauHang = hang >= 0 ? hang : Infinity;
  const ung = [];
  /* Dưới 5 điểm là dấu hiệu yếu ("N/a", "Color to match" ở dòng đầu): để bước lấp chỗ trống quyết. */
  const diemCo = (l, i) => {
    const s = diemDong(l, i, sauHang);
    /* Dòng có nhãn đã nói rõ loại của nó; mẫu đã học chỉ nói thêm cho dòng không nhãn. */
    if (!hoc || nhanCua(l)) return s;
    ['hoanthien', 'kichthuoc', 'mau', 'hang'].forEach((k) => {
      const d = hoc.diem(k, l);
      if (d > (s[k] || 0)) s[k] = d;
    });
    return s;
  };
  lines.forEach((l, i) => Object.entries(diemCo(l, i)).forEach(([k, d]) => { if (d >= 5) ung.push({ i, k, d }); }));
  ung.sort((a, b) => b.d - a.d || a.i - b.i);
  const coi = new Set();
  ung.forEach(({ i, k }) => { if (!kind[i] && !coi.has(k)) { kind[i] = k; coi.add(k); } });
  /* Chủng loại chỉ ở dòng đầu: ô mở bằng "Matt / Mờ" là ô không ghi chủng loại. */
  if (lines.length && !kind[0] && !kind.includes('chungloai')) kind[0] = 'chungloai';
  /* Mã: dòng chưa rõ cuối cùng, nằm sau các dòng thuộc tính, có chữ số hoặc chữ in hoa kiểu mã. */
  const sauThuocTinh = Math.max(0, ...['hoanthien', 'kichthuoc', 'mau'].map((q) => kind.indexOf(q)));
  /* Mã đã học: dòng chưa rõ nào giống mẫu mã người dùng từng chỉ ra thì lấy dòng ấy trước. */
  if (hoc && !kind.includes('ma')) {
    const j = lines.findIndex((l, i) => i > 0 && !kind[i] && !laGhiChu(l) && hoc.diem('ma', l) >= 5);
    if (j >= 0) kind[j] = 'ma';
  }
  if (!kind.includes('ma')) {
    for (let i = lines.length - 1; i > sauThuocTinh; i -= 1) {
      if (kind[i] || laGhiChu(lines[i])) continue;
      if (/\d|\b[A-Z]{2,}\b/.test(lines[i])) kind[i] = 'ma';
      break;
    }
  }
  if (!kind.includes('ma') && lines.length > 1 && !kind[0] && laMaNgan(lines[0])) kind[0] = 'ma';
  if (!kind.includes('ma') && kind.filter(Boolean).length >= 3) {
    const tho = [0, lines.length - 1].find((i) => !kind[i] && !doan[i].tach && laTenSanPham(lines[i]));
    if (tho !== undefined) kind[tho] = 'ma';
  }
  /*
   * Lấp chỗ trống: loại chưa có, nằm giữa hai loại đã biết, mà chỉ đúng một dòng
   * chưa rõ — và dòng ấy không mang dấu hiệu rõ của loại khác (vd. dòng
   * "Thickness" thừa khi kích thước đã lấy dòng khác thì không lấp vào hoàn thiện).
   */
  ['hoanthien', 'kichthuoc', 'mau'].forEach((k) => {
    if (kind.includes(k)) return;
    const j = THU_TU.indexOf(k);
    const truoc = Math.max(-1, ...THU_TU.slice(0, j).map((q) => kind.indexOf(q)));
    const sauDs = THU_TU.slice(j + 1).map((q) => kind.indexOf(q)).filter((x) => x >= 0);
    const sau = sauDs.length ? Math.min(...sauDs) : lines.length;
    const trong = [];
    for (let i = truoc + 1; i < sau; i += 1) if (!kind[i]) trong.push(i);
    if (trong.length !== 1 || truoc < 0) return;
    const khac = Object.entries(diemCo(lines[trong[0]], trong[0])).some(([q, d]) => q !== k && d >= 5);
    if (!khac) kind[trong[0]] = k;
  });
  const ra = [];
  lines.forEach((text, i) => {
    const nhan = kind[i] && nhanCua(text);
    const dong = { text: nhan && nhan.k === kind[i] ? nhan.value : text, kind: kind[i] };
    const truoc = ra[ra.length - 1];
    /* Đoạn tách từ "_" mà không rõ loại thì về lại với đoạn trước cùng dòng. */
    if (doan[i].tach && !dong.kind && truoc && truoc.nhom === doan[i].nhom) truoc.text += `${doan[i].noi}${text}`;
    /* "AB_CD_01": đoạn cuối mang số nên thành mã — cả dòng là một mã, không xé. */
    else if (doan[i].tach && dong.kind === 'ma' && truoc && truoc.nhom === doan[i].nhom && !truoc.kind) {
      truoc.text += `${doan[i].noi}${text}`;
      truoc.kind = 'ma';
    }
    else ra.push({ ...dong, nhom: doan[i].nhom });
  });
  return ra.map(({ text, kind: k }) => ({ text, kind: k }));
}

/** Dòng mang loại `k` trong ô Details; không có thì rỗng. */
export const detailPart = (text, k, hoc = HOC) => classifyDetailLines(text, hoc).find((l) => l.kind === k)?.text || '';

/* Song ngữ trong một ô: hai thứ tiếng cách nhau bằng "/" (quyết định 12/09). */
export const bilingualJoin = (en, vi) => [en, vi].map((t) => String(t || '').trim()).filter(Boolean).join(' / ');

/*
 * "Khớp" khi so chữ Tracking với spec: một bên chứa đủ các từ của bên kia, bỏ
 * dấu, bỏ những cụm không mang thông tin ("Refer to drawing", "OR EQUIVALENT").
 */
const STOP = new Set(['refer', 'to', 'drawing', 'tham', 'khao', 'ban', 've', 'or', 'equivalent', 'the', 'and', 'va']);
const words = (t) => new Set(fold(t).split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !STOP.has(w)));
export function sameText(a, b) {
  const A = words(a);
  const B = words(b);
  if (!A.size || !B.size) return A.size === B.size;
  let shared = 0;
  A.forEach((w) => { if (B.has(w)) shared += 1; });
  return shared === A.size || shared === B.size || shared / (A.size + B.size - shared) >= 0.5;
}
