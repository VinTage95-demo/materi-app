/*
 * CSV / TSV.
 *
 * Định dạng đầu vào đầu tiên ngoài họ Excel, và là cái dựng đường cho các định
 * dạng sau: đọc vào cái gì cũng phải ra đúng một bảng chữ `rows[r][c]` như
 * `readWorkbook` trả về, để bốn vùng, bàn mapping, đơn mapping và bộ xuất chạy
 * nguyên xi.
 *
 * CSV chỉ mang chữ: không ảnh, không màu tiêu đề, không ô gộp, không độ rộng
 * cột. Tệ hơn, nó không tự khai **bảng mã** lẫn **dấu phân cách** — hai thứ đó
 * Ti-MAT phải đoán. Nên kết quả trả về kèm theo *đã đoán những gì*, để màn hình
 * nói ra thay vì lặng lẽ hiện chữ sai dấu hay dồn cả dòng vào một ô.
 *
 * File này không đụng DOM: chạy được trong trình duyệt lẫn node.
 */

const DELIMITERS = [',', ';', '\t', '|'];

const DELIMITER_LABEL = { ',': 'dấu phẩy', ';': 'dấu chấm phẩy', '\t': 'tab', '|': 'gạch đứng' };

export const delimiterLabel = (delimiter) => DELIMITER_LABEL[delimiter] || `"${delimiter}"`;

/*
 * Những file hay bị đổi đuôi thành .csv. Đọc chúng như chữ sẽ ra một bảng rác
 * trông như dữ liệu thật, nên nhận diện từ mấy byte đầu và báo đúng tên.
 */
function disguisedAs(bytes) {
  const starts = (...signature) => signature.every((byte, at) => bytes[at] === byte);
  if (starts(0x50, 0x4b, 0x03, 0x04)) return 'một file nén zip (thường là .xlsx hoặc .docx bị đổi đuôi)';
  if (starts(0xd0, 0xcf, 0x11, 0xe0)) return 'một file Office đời cũ (.xls hoặc .doc bị đổi đuôi)';
  if (starts(0x25, 0x50, 0x44, 0x46)) return 'một file PDF';
  return '';
}

/*
 * Bảng mã.
 *
 * Excel ghi CSV theo ba cách, tuỳ người bấm lệnh Save As nào:
 *
 *   "CSV UTF-8"               UTF-8 có BOM
 *   "Unicode Text"            UTF-16LE có BOM, phân cách bằng tab
 *   "CSV (Comma delimited)"   bảng mã ANSI của máy — trên Windows tiếng Việt
 *                             là Windows-1258, dấu thanh ghi thành ký tự tổ hợp
 *
 * Có BOM thì chắc chắn. Không BOM mà giải được UTF-8 thì cũng gần như chắc: chữ
 * có dấu viết bằng bảng mã khác hầu như không bao giờ tình cờ thành UTF-8 hợp
 * lệ. Còn lại là đoán Windows-1258 — và phải nói ra là đoán.
 */
function decode(bytes) {
  const hasBom = (...bom) => bom.every((byte, at) => bytes[at] === byte);
  if (hasBom(0xef, 0xbb, 0xbf)) return { text: new TextDecoder('utf-8').decode(bytes), encoding: 'UTF-8', guessed: false };
  if (hasBom(0xff, 0xfe)) return { text: new TextDecoder('utf-16le').decode(bytes), encoding: 'UTF-16', guessed: false };
  if (hasBom(0xfe, 0xff)) return { text: new TextDecoder('utf-16be').decode(bytes), encoding: 'UTF-16', guessed: false };

  /* UTF-16 mất BOM: chữ Latin để lại cứ hai byte một byte 0, lệch về một phía. */
  const sample = bytes.subarray(0, 4096);
  let evenZeros = 0;
  let oddZeros = 0;
  sample.forEach((byte, at) => { if (byte === 0) { if (at % 2) oddZeros += 1; else evenZeros += 1; } });
  if (oddZeros > sample.length / 4 && evenZeros < oddZeros / 8) {
    return { text: new TextDecoder('utf-16le').decode(bytes), encoding: 'UTF-16LE', guessed: true };
  }
  if (evenZeros > sample.length / 4 && oddZeros < evenZeros / 8) {
    return { text: new TextDecoder('utf-16be').decode(bytes), encoding: 'UTF-16BE', guessed: true };
  }

  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), encoding: 'UTF-8', guessed: false };
  } catch {
    /* Windows-1258 ghi dấu thanh bằng ký tự tổ hợp; dựng lại thành chữ liền để so khớp và hiển thị. */
    return { text: new TextDecoder('windows-1258').decode(bytes).normalize('NFC'), encoding: 'Windows-1258', guessed: true };
  }
}

/**
 * Tách chữ thành bảng, theo RFC 4180 cộng những gì Excel thật sự ghi ra:
 * ô bọc ngoặc kép được chứa dấu phân cách và xuống dòng, `""` là một dấu
 * ngoặc kép, dòng kết thúc bằng CRLF, LF hoặc CR.
 *
 * Dễ dãi với file viết tay: chữ đứng sau ngoặc đóng vẫn thuộc ô ấy, ngoặc kép
 * giữa ô không bọc thì giữ nguyên. Ngoặc mở mà không đóng thì không đoán ô kết
 * thúc ở đâu — trả về vị trí để người gọi nói ra.
 *
 * @returns {{ rows: string[][], unclosedAt: number }} `unclosedAt` là chỉ số dòng, -1 nếu không có
 */
export function parseDelimited(text, delimiter) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  let atFieldStart = true;
  let dirty = false;
  let quoteRow = -1;

  const endField = () => { row.push(field); field = ''; atFieldStart = true; };

  for (let at = 0; at < text.length; at += 1) {
    const char = text[at];
    if (quoted) {
      if (char !== '"') { field += char; continue; }
      if (text[at + 1] === '"') { field += '"'; at += 1; continue; }
      quoted = false;
      continue;
    }
    if (char === '"' && atFieldStart) {
      quoted = true;
      atFieldStart = false;
      dirty = true;
      quoteRow = rows.length;
      continue;
    }
    if (char === delimiter) { endField(); dirty = true; continue; }
    if (char === '\r' || char === '\n') {
      endField();
      rows.push(row);
      row = [];
      dirty = false;
      if (char === '\r' && text[at + 1] === '\n') at += 1;
      continue;
    }
    field += char;
    atFieldStart = false;
    dirty = true;
  }
  if (dirty) { endField(); rows.push(row); }
  return { rows, unclosedAt: quoted ? quoteRow : -1 };
}

/*
 * Dấu phân cách.
 *
 * Excel ghi đủ số ô trên mọi dòng (cả ô trống cuối dòng), nên dấu đúng là dấu
 * cho ra số ô **đều nhau** trên nhiều dòng nhất. Chấm phẩy nằm trong chữ của
 * một file phân cách bằng phẩy sẽ tách vài dòng lẻ, nhưng không bao giờ đều.
 */
function sniffDelimiter(text) {
  const cut = 64 * 1024;
  const sample = text.slice(0, cut);
  let best = null;
  DELIMITERS.forEach((delimiter) => {
    let { rows } = parseDelimited(sample, delimiter);
    /* Mẫu cắt ngang có thể cắt giữa một ô nhiều dòng; dòng cuối không đáng tin. */
    if (text.length > cut) rows = rows.slice(0, -1);
    const counts = rows
      .filter((cells) => cells.some((cell) => cell.trim()))
      .slice(0, 80)
      .map((cells) => cells.length)
      .filter((count) => count > 1);
    if (!counts.length) return;
    const frequency = new Map();
    counts.forEach((count) => frequency.set(count, (frequency.get(count) || 0) + 1));
    const modeRows = Math.max(...frequency.values());
    const score = modeRows * 2 + counts.length;
    if (!best || score > best.score) best = { delimiter, score };
  });
  return best?.delimiter || null;
}

/* Ô như bộ đọc .xlsx trả về: bỏ khoảng trắng hai đầu, xuống dòng thống nhất là `\n`. Ô trống cuối dòng không mang gì. */
function tidyRow(cells) {
  const out = cells.map((cell) => cell.replace(/\r\n?/g, '\n').trim());
  while (out.length && !out[out.length - 1]) out.pop();
  return out;
}

/**
 * Đọc một file CSV/TSV thành bảng chữ.
 *
 * Không đọc được thì ném lỗi có tên nguyên nhân, không bao giờ trả về bảng rỗng.
 *
 * @param {ArrayBuffer|Uint8Array} buffer
 * @param {string} fileName đuôi `.tsv`/`.tab` quyết định dấu tab mà không cần đoán
 * @returns {{ rows: string[][], encoding: string, encodingGuessed: boolean,
 *   delimiter: string, delimiterGuessed: boolean, notes: string[] }}
 */
export function readDelimited(buffer, fileName = '') {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const disguise = disguisedAs(bytes);
  if (disguise) throw new Error(`File mang đuôi ${fileExtension(fileName)} nhưng thực chất là ${disguise}. Đổi lại đúng đuôi rồi nạp lại.`);

  const { text: decoded, encoding, guessed: encodingGuessed } = decode(bytes);
  if (!decoded.replace(/[\s,;|"]/g, '')) throw new Error('File không có chữ nào — rỗng, hoặc chỉ toàn dấu phân cách.');

  /* Ký tự điều khiển rải khắp file thì đây không phải file chữ. */
  const controls = (decoded.slice(0, 65536).match(/[\x00-\x08\x0e-\x1f]/g) || []).length;
  if (controls > Math.min(decoded.length, 65536) / 100) {
    throw new Error(`File mang đuôi ${fileExtension(fileName)} nhưng không phải file chữ — có thể là file nhị phân bị đổi đuôi.`);
  }

  const notes = [];
  let text = decoded;
  let delimiter = null;
  let delimiterGuessed = false;

  /* Dòng `sep=;` là cách Excel tự khai dấu phân cách; nó không phải dữ liệu. */
  const declared = /^sep=(.)\r?\n/i.exec(text);
  if (declared) {
    delimiter = declared[1];
    text = text.slice(declared[0].length);
  } else if (/\.(tsv|tab)$/i.test(String(fileName || ''))) {
    delimiter = '\t';
  } else {
    delimiter = sniffDelimiter(text);
    delimiterGuessed = true;
    if (!delimiter) {
      delimiter = ',';
      notes.push('Không nhận ra dấu phân cách: dòng nào cũng chỉ có một ô. Nếu file có nhiều cột, lưu lại từ Excel bằng "CSV UTF-8".');
    }
  }

  const { rows, unclosedAt } = parseDelimited(text, delimiter);
  if (unclosedAt >= 0) {
    notes.push(`Dấu ngoặc kép mở ở dòng ${unclosedAt + 1} không có dấu đóng — từ đó tới cuối file bị gộp vào một ô. Kiểm lại file gốc.`);
  }
  if (encodingGuessed && encoding === 'Windows-1258') {
    notes.push('File không phải UTF-8 nên Ti-MAT đoán là bảng mã tiếng Việt Windows-1258. Chữ có dấu mà hiện sai thì lưu lại từ Excel bằng "CSV UTF-8".');
  }

  return { rows: rows.map(tidyRow), encoding, encodingGuessed, delimiter, delimiterGuessed, notes };
}

function fileExtension(fileName) {
  const match = /\.[^.\\/]+$/.exec(String(fileName || ''));
  return match ? match[0].toLowerCase() : 'CSV';
}
