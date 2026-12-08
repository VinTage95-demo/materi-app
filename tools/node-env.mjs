import { DOMParser as XmldomParser } from '@xmldom/xmldom';

/*
 * Cho mã trong `src/` chạy được bằng node, không cần Electron.
 *
 * `xlsx.js` và `matExport.js` đọc XML bằng `DOMParser` của trình duyệt. Node
 * không có, nên dựng một cái từ `@xmldom/xmldom` (đã có trong node_modules qua
 * electron-builder) và vá ba chỗ nó khác trình duyệt: `getElementsByTagName*`
 * trả về danh sách không spread được, thiếu `children`, thiếu `querySelector`.
 * Lỗi cú pháp XML thì ném ra, như `parsererror` bên trình duyệt.
 *
 * Chỉ dùng cho tools/. Không nạp vào app.
 */
export function installDom() {
  if (globalThis.DOMParser) return;
  let patched = false;
  const patch = (doc) => {
    if (patched) return;
    patched = true;
    const element = Object.getPrototypeOf(doc.documentElement);
    [Object.getPrototypeOf(doc), element].forEach((proto) => {
      ['getElementsByTagName', 'getElementsByTagNameNS'].forEach((name) => {
        const original = proto[name];
        proto[name] = function listAsArray(...args) { return Array.from(original.apply(this, args)); };
      });
    });
    Object.defineProperty(element, 'children', {
      get() { return Array.from(this.childNodes).filter((node) => node.nodeType === 1); },
    });
  };
  globalThis.DOMParser = class DOMParser {
    parseFromString(text, mime) {
      const fail = (message) => { throw new Error(`XML: ${message}`); };
      const doc = new XmldomParser({ errorHandler: { warning() {}, error: fail, fatalError: fail } })
        .parseFromString(text, mime);
      if (doc.documentElement) patch(doc);
      doc.querySelector = () => null;
      return doc;
    }
  };
}

/*
 * Một sheet như Excel hiển thị: số/ngày đã định dạng, ô gộp chỉ còn chữ ở ô đầu.
 *
 * Ghi ra CSV thì dùng `excelText`, **không** dùng `XLSX.utils.sheet_to_csv`:
 * hàm ấy chỉ bọc ngoặc khi ô chứa ký tự *đầu* của dấu xuống dòng (`\r` trong
 * CRLF), nên ô nhiều dòng chỉ có `\n` ra trần trụi và tách thành nhiều dòng.
 * Excel luôn bọc ô có xuống dòng. Đo bằng file sai kiểu ấy từng cho ra 147 bản
 * ghi thay vì 70.
 */
export async function excelGrid(bytes, sheetName) {
  const XLSX = await import('xlsx/xlsx.mjs');
  const book = XLSX.read(bytes, { type: 'buffer' });
  return XLSX.utils.sheet_to_json(book.Sheets[sheetName], { header: 1, raw: false, defval: '', blankrows: true })
    .map((row) => row.map((cell) => String(cell ?? '')));
}

export function excelText(grid, delimiter = ',') {
  return `${grid
    .map((row) => row.map((text) => (text.includes(delimiter) || /["\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text))
      .join(delimiter))
    .join('\r\n')}\r\n`;
}

/** ArrayBuffer đúng độ dài của một Buffer node (Buffer nhỏ dùng chung vùng nhớ lớn). */
export const arrayBufferOf = (buffer) => buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);

/*
 * Mã hoá sang Windows-1258, như Excel lưu "CSV (Comma delimited)" trên máy
 * Windows tiếng Việt: chữ nào bảng mã có sẵn thì một byte, còn lại tách thành
 * chữ gốc + dấu thanh tổ hợp. Dùng để tạo file test cho nhánh đoán bảng mã.
 *
 * Ký tự bảng mã không có: không truyền `lost` thì ném lỗi; có `lost` thì ghi
 * `?` và đẩy ký tự ấy vào `lost` — đúng như Excel làm khi lưu.
 */
let cp1258 = null;
export function encodeWindows1258(text, lost = null) {
  if (!cp1258) {
    cp1258 = new Map();
    const decoder = new TextDecoder('windows-1258');
    for (let byte = 0; byte < 256; byte += 1) {
      const char = decoder.decode(Uint8Array.of(byte));
      if (!cp1258.has(char)) cp1258.set(char, byte);
    }
  }
  const out = [];
  for (const char of text.normalize('NFC')) {
    if (cp1258.has(char)) { out.push(cp1258.get(char)); continue; }
    /*
     * Chữ gốc ghép với dấu nào mà bảng mã có sẵn thì dùng chữ ghép ấy, dấu còn
     * lại ghi tổ hợp. NFD xếp dấu nặng trước dấu mũ ("Ậ" = A + ̣ + ̂), nên phải
     * thử từng dấu chứ không chỉ dấu đầu.
     */
    const [base, ...marks] = char.normalize('NFD');
    const joins = marks.findIndex((mark) => cp1258.has((base + mark).normalize('NFC')));
    const head = joins >= 0 ? (base + marks[joins]).normalize('NFC') : base;
    const rest = joins >= 0 ? marks.filter((_, at) => at !== joins) : marks;
    const parts = [head, ...rest];
    if (parts.every((part) => cp1258.has(part))) {
      parts.forEach((part) => out.push(cp1258.get(part)));
    } else if (lost) {
      lost.push(char);
      out.push(0x3f);
    } else {
      throw new Error(`Windows-1258 không ghi được "${char}"`);
    }
  }
  return Uint8Array.from(out);
}
