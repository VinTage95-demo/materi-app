import { cropSpecByCode, specDuplicates } from './specPdf.js';
import { readWorkbook, releaseWorkbook, isReadableWorkbook, imagesByCell } from './xlsx.js';
import { normalize } from './tracking.js';

/*
 * Quét spec gốc trên nhiều file và nhiều định dạng.
 *
 * Nguyên tắc không đổi dù file là gì: **tìm mã vật liệu, rồi cắt lấy dòng chứa
 * nó**. Cái thay đổi là "dòng" nghĩa là gì ở mỗi định dạng, nên mỗi định dạng
 * có một cách lấy riêng thay vì ép tất cả qua một đường:
 *
 * - PDF: hàng của bảng, cắt theo đường kẻ thật.
 * - Excel: dòng của sheet, dựng lại thành ảnh theo đúng độ rộng cột của file.
 * - Ảnh rời: cả tấm ảnh, khớp bằng **tên file** — ảnh không có lớp chữ để dò mã,
 *   nhưng quy ước đặt tên theo mã thì dự án đang dùng sẵn.
 * - Word: đọc được chữ nên biết file có mã nào, **nhưng không dựng lại được
 *   trang**. Nó được báo tên chứ không bị bịa ra một ảnh trông như spec gốc —
 *   giá trị của tính năng này nằm ở việc thấy đúng bản gốc, một bản vẽ lại thì
 *   không đối chiếu được với cái gì.
 *
 * Nhiều file thì quét lần lượt và gộp lại. Mã trùng ở hai file thì giữ bản tìm
 * thấy trước và **nói ra**, chứ không im lặng chọn hộ.
 */

const RE_PDF = /\.pdf$/i;
const RE_IMAGE = /\.(png|jpe?g|gif|webp|bmp)$/i;
const RE_WORD = /\.(docx?|rtf)$/i;

export const specFileKind = (name) => {
  if (RE_PDF.test(name)) return 'pdf';
  if (RE_IMAGE.test(name)) return 'image';
  if (RE_WORD.test(name)) return 'word';
  if (isReadableWorkbook(name)) return 'excel';
  return 'other';
};

/* ---------------------------------------------------------------- Excel */

const TEXT = '#1b1b1b';
const LINE = '#b8b8b8';
const PAD = 8;
const LINE_HEIGHT = 15;

function wrapLines(ctx, text, width) {
  const out = [];
  String(text || '').split('\n').forEach((paragraph) => {
    let line = '';
    paragraph.split(/\s+/).filter(Boolean).forEach((word) => {
      const next = line ? `${line} ${word}` : word;
      if (ctx.measureText(next).width > width && line) { out.push(line); line = word; }
      else line = next;
    });
    out.push(line);
  });
  return out.length ? out : [''];
}

/**
 * Dựng một dòng của sheet thành ảnh, theo đúng độ rộng cột của file.
 *
 * Không phải ảnh chụp Excel, và không giả vờ là thế: nó là chính nội dung dòng
 * ấy, xếp lại theo đúng khung cột — đủ để đặt cạnh bản đệ trình mà đối chiếu.
 */
async function renderExcelRow(sheet, rowIndex, scale = 2, span = null) {
  const all = sheet.rows[rowIndex] || [];
  const full = Math.max(...sheet.rows.slice(0, 40).map((r) => r.length), all.length);
  /* Tracking fallback: chỉ vùng đề bài của mã (ITEMS → IMAGE REFERENCE), như khung đỏ user khoanh 19/09. */
  const first = span ? Math.max(0, span.from) : 0;
  const last = span ? Math.min(full - 1, span.to) : full - 1;
  const cells = all.slice(first, last + 1);
  const count = last - first + 1;
  if (count <= 0) return null;

  const widths = [];
  for (let c = first; c <= last; c += 1) {
    widths.push(Math.max(46, Math.round(sheet.widths?.get(c) ?? sheet.defaultWidth ?? 110)));
  }
  const total = widths.reduce((sum, w) => sum + w, 0);

  const probe = document.createElement('canvas').getContext('2d');
  probe.font = '12px "Segoe UI", system-ui, sans-serif';
  const columnLines = widths.map((w, c) => wrapLines(probe, cells[c] || '', w - PAD * 2));

  const rowImages = imagesByCell(sheet.images || []).get(rowIndex) || new Map();
  const images = new Map([...rowImages].filter(([c]) => c >= first && c <= last).map(([c, list]) => [c - first, list]));
  const pictureHeight = images.size ? 96 : 0;
  const textHeight = Math.max(...columnLines.map((lines) => lines.length)) * LINE_HEIGHT;
  const height = Math.max(34, textHeight + pictureHeight + PAD * 2);

  const canvas = document.createElement('canvas');
  canvas.width = total * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, total, height);
  ctx.font = '12px "Segoe UI", system-ui, sans-serif';
  ctx.textBaseline = 'top';

  let x = 0;
  for (let c = 0; c < count; c += 1) {
    ctx.strokeStyle = LINE;
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, 0.5, widths[c] - 1, height - 1);

    ctx.fillStyle = TEXT;
    columnLines[c].forEach((line, at) => {
      ctx.fillText(line, x + PAD, PAD + at * LINE_HEIGHT, widths[c] - PAD * 2);
    });

    const inCell = images.get(c) || [];
    if (inCell.length) {
      const top = PAD + columnLines[c].length * LINE_HEIGHT;
      let at = x + PAD;
      for (const picture of inCell.slice(0, 3)) {
        try {
          const bitmap = await createImageBitmap(await (await fetch(picture.url)).blob());
          const ratio = Math.min(84 / bitmap.width, 84 / bitmap.height, 1);
          ctx.drawImage(bitmap, at, top, bitmap.width * ratio, bitmap.height * ratio);
          at += bitmap.width * ratio + 6;
          bitmap.close?.();
        } catch {
          /* Ảnh không đọc được thì bỏ qua, phần chữ vẫn còn giá trị. */
        }
      }
    }
    x += widths[c];
  }

  /*
   * `toDataURL` đồng bộ thay `toBlob` (1.2.7): trình duyệt hãm `toBlob` đúng
   * 1 giây mỗi lần khi cửa sổ không hiện — 64 mã mất 66 giây. Đồng bộ: ~20 ms/mã.
   */
  const bytes = atob(canvas.toDataURL('image/png').split(',')[1]);
  const raw = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i += 1) raw[i] = bytes.charCodeAt(i);
  const blob = new Blob([raw], { type: 'image/png' });
  return { blob, width: canvas.width, height: canvas.height };
}

async function scanExcel(buffer, name, wanted, only = null) {
  const workbook = await readWorkbook(buffer, name);
  const found = {};
  try {
    /* Tracking fallback: đúng sheet đang trích (không phải sheet Template), đúng cột mã, đúng vùng cột đề bài. */
    const sheets = only?.sheet ? workbook.sheets.filter((s) => s.name === only.sheet) : workbook.sheets;
    for (const sheet of sheets) {
      for (let r = 0; r < sheet.rows.length; r += 1) {
        const cells = sheet.rows[r] || [];
        /* Chỉ nhận mã đứng riêng trong một ô — nhắc tới trong câu văn thì không phải dòng của nó. */
        const hit = cells.map((cell) => wanted.get(normalize(cell))).find(Boolean);
        if (!hit || found[hit]) continue;
        if (only?.codeColumn !== undefined && wanted.get(normalize(cells[only.codeColumn])) !== hit) continue;
        const drawn = await renderExcelRow(sheet, r, 2, only?.span || null);
        if (!drawn) continue;
        found[hit] = {
          code: hit,
          page: `${sheet.name}!${r + 1}`,
          blob: drawn.blob,
          box: { x: 0, y: 0, width: drawn.width, height: drawn.height },
          url: URL.createObjectURL(drawn.blob),
        };
      }
    }
  } finally {
    releaseWorkbook(workbook);
  }
  return found;
}

/**
 * Vùng cắt khi không có Spec riêng (1.2.7): dòng của mã trong sheet Tracking
 * đang trích, từ cột ITEMS đến hết vùng đề bài (DETAILS, Manufacturer, IMAGE
 * REFERENCE) — theo **mapping theo tiêu đề**, không theo chữ cái cột cố định.
 * Bỏ cột STT và toàn bộ phía đệ trình.
 */
export function trackingSpecSpan(extract) {
  const mapping = extract?.mapping || {};
  const { no, ...common } = mapping.common || {};
  const start = Object.values(common).filter(Number.isInteger);
  const contract = Object.values(mapping.contract || {}).filter(Number.isInteger);
  if (!extract?.sheet || !contract.length) return null;
  const from = Math.min(...start, ...contract);
  const to = Math.max(...contract);
  const letter = (i) => { let n = i; let out = ''; while (n >= 0) { out = String.fromCharCode(65 + (n % 26)) + out; n = Math.floor(n / 26) - 1; } return out; };
  return { sheet: extract.sheet, codeColumn: mapping.common?.code, span: { from, to }, label: `${letter(from)}–${letter(to)}` };
}

/* ------------------------------------------------------- Word: chỉ dò mã */

async function codesInWord(buffer, wanted) {
  /*
   * `.docx` là một zip; phần chữ nằm trong `word/document.xml`. Bóc thẻ ra là
   * đủ để biết file nhắc tới mã nào — không đủ để dựng lại trang, và cũng
   * không cố.
   */
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(buffer);
  const part = zip.file('word/document.xml');
  if (!part) return [];
  const text = normalize((await part.async('string')).replace(/<[^>]+>/g, ' '));
  return [...wanted.values()].filter((code) => text.includes(normalize(code)));
}

/* ------------------------------------------------------------ điều phối */

/**
 * Quét mọi file spec của dự án, trả về một ảnh cho mỗi mã tìm được.
 *
 * @param {Array} files    [{ name, storedName, buffer }]
 * @param {object} options
 * @param {string[]} options.codes  mã đang có trong Tracking
 * @param {Function} options.onProgress (đang đọc file thứ mấy, tổng, tên file)
 */
export async function scanSpecSources(files, { codes = [], onProgress } = {}) {
  const wanted = new Map(codes.map((c) => [normalize(c), String(c).trim()]));
  const crops = {};
  const notes = [];
  const perFile = [];
  const rows = [];
  let pages = 0;
  let ignored = 0;

  /*
   * Quét theo **thứ tự giàu thông tin**, không theo thứ tự file được nạp.
   *
   * Một mã có thể nằm ở cả bản spec tổng lẫn một tấm ảnh sản phẩm rời. Ảnh rời
   * chỉ là tấm hình; hàng cắt từ spec gốc mới mang ghi chú đỏ, vùng bôi vàng,
   * dấu Update — tức toàn bộ lý do tính năng này tồn tại. Để thứ tự nạp file
   * quyết định thì có hôm bản tốt thắng, có hôm bản kém thắng, mà không ai
   * hiểu vì sao.
   */
  const RANK = { pdf: 0, excel: 1, image: 2, word: 3, other: 4 };
  const queue = files
    .map((file) => ({ file, kind: specFileKind(file.name) }))
    .sort((a, b) => RANK[a.kind] - RANK[b.kind]);

  for (let i = 0; i < queue.length; i += 1) {
    const { file, kind } = queue[i];
    onProgress?.(i + 1, queue.length, file.label || file.name, kind);

    const take = (found, label) => {
      let added = 0;
      Object.entries(found).forEach(([code, crop]) => {
        if (crops[code]) {
          /* Hai file cùng nói về một mã: giữ bản trước, nói ra bản sau. */
          notes.push(`${code} có ở cả ${crops[code].file} và ${file.label || file.name} — đang dùng bản ${crops[code].kind === 'pdf' || crops[code].kind === 'excel' ? 'cắt từ spec gốc' : 'đầu'}.`);
          URL.revokeObjectURL(crop.url);
          return;
        }
        crops[code] = { ...crop, file: file.label || file.name, kind };
        added += 1;
      });
      perFile.push({ name: file.label || file.name, kind, found: added, label });
    };

    try {
      if (kind === 'pdf') {
        const result = await cropSpecByCode(file.buffer, {
          codes,
          scale: 2,
          /* Trang nào đang đọc — người dùng cần thấy nó nhích, không chỉ thấy "đang đọc". */
          onProgress: (page, total) => onProgress?.(i + 1, queue.length, file.label || file.name, kind, { page, total }),
        });
        pages += result.pages || 0;
        if (result.numeric?.length && !notes.some((note) => note.startsWith('Không cắt'))) {
          notes.push(`Không cắt ${result.numeric.length} “mã” chỉ là số (${result.numeric.slice(0, 5).join(', ')}${result.numeric.length > 5 ? '…' : ''}) — Tracking đang lấy nhầm cột số thứ tự làm cột mã.`);
        }
        (result.tableRows || []).forEach((row) => rows.push({ ...row, file: file.label || file.name }));
        if (result.scanPages?.length) {
          notes.push(`${file.label || file.name}: ${result.scanPages.length} trang là ảnh scan chưa đọc được chữ (trang ${result.scanPages.slice(0, 8).join(', ')}${result.scanPages.length > 8 ? '…' : ''}) — OCR trong máy chưa sẵn sàng.`);
        }
        take(result.crops, `${result.pages} trang${result.tablePages?.length ? ` · ${result.tableRows.length} hàng bảng, đếm cột` : ''}${result.ocrPages?.length ? ` · ${result.ocrPages.length} trang scan đọc bằng OCR` : ''}`);
      } else if (kind === 'excel') {
        take(await scanExcel(file.buffer, file.name, wanted, file.only || null), file.only ? `Tracking · ${file.only.sheet} · cột ${file.only.label || ''}` : 'bảng tính');
      } else if (kind === 'image') {
        /*
         * Ảnh rời **không còn được dùng**.
         *
         * Chúng là di sản của thời khớp-theo-tên-file: một tấm ảnh sản phẩm,
         * không có ghi chú đỏ, không có vùng bôi vàng, không có dấu Update —
         * tức không có thứ gì để đối chiếu với đề bài. Giữ chúng trong danh
         * sách chỉ làm hai mươi dòng "0 mã" che mất file thật sự có việc.
         */
        ignored += 1;
      } else if (kind === 'word') {
        const mentions = await codesInWord(file.buffer, wanted);
        perFile.push({ name: file.label || file.name, kind, found: 0, label: mentions.length
          ? `${mentions.length} mã được nhắc tới nhưng chưa cắt được từ Word`
          : 'không thấy mã nào' });
        if (mentions.length) {
          notes.push(`${file.name} có ${mentions.join(', ')} nhưng Ti-MAT chưa dựng lại được trang Word — xuất file ấy ra PDF rồi nạp lại.`);
        }
      } else {
        perFile.push({ name: file.label || file.name, kind, found: 0, label: 'định dạng chưa hỗ trợ' });
      }
    } catch (error) {
      perFile.push({ name: file.label || file.name, kind, found: 0, label: `lỗi: ${error.message}` });
      notes.push(`${file.name}: ${error.message}`);
    }
  }

  const missing = [...wanted.values()].filter((code) => !crops[code]);
  return { crops, missing, pages, notes, perFile, ignored, rows, duplicates: specDuplicates(rows) };
}

/** Mã → các hàng của bảng spec gốc chứa mã ấy (để đối chiếu với Tracking). */
export function specRowsByCode(result) {
  const out = {};
  (result?.rows || []).forEach((row) => row.codes.forEach((code) => { (out[code] ||= []).push(row); }));
  return out;
}

export function releaseCrops(result) {
  Object.values(result?.crops || {}).forEach((crop) => { if (crop.url) URL.revokeObjectURL(crop.url); });
}
