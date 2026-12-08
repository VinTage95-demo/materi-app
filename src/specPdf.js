import * as pdfjs from 'pdfjs-dist/build/pdf.mjs';
import * as pdfjsWorker from 'pdfjs-dist/build/pdf.worker.mjs';
import { analyzeSpecPage } from './specTable.js';

/*
 * pdf.js 6 đã bắt đầu dùng proposal `Map.prototype.getOrInsertComputed`.
 * Chrome/Electron hiện tại của máy này chưa có, nên tab Spec gốc rơi ngay với
 * lỗi `this[#].getOrInsertComputed is not a function` trước khi đọc được chữ.
 * Polyfill hẹp này chỉ thêm đúng method còn thiếu, không chạm vào logic cắt.
 */
function installGetOrInsertComputed(proto) {
  if (typeof proto.getOrInsertComputed === 'function') return;
  Object.defineProperty(proto, 'getOrInsertComputed', {
    value(key, callback) {
      if (this.has(key)) return this.get(key);
      const value = callback(key);
      this.set(key, value);
      return value;
    },
    configurable: true,
    writable: true,
  });
}

installGetOrInsertComputed(Map.prototype);
if (typeof WeakMap !== 'undefined') installGetOrInsertComputed(WeakMap.prototype);
if (typeof Math.sumPrecise !== 'function') {
  Object.defineProperty(Math, 'sumPrecise', {
    value(values) {
      let sum = 0;
      for (const value of values) sum += value;
      return sum;
    },
    configurable: true,
    writable: true,
  });
}

/*
 * pdf.js chạy trên luồng chính, cố ý.
 *
 * Đặt `globalThis.pdfjsWorker` là cách pdf.js công nhận để bỏ web worker: nó
 * thấy sẵn `WorkerMessageHandler` thì dùng thẳng, không đi dựng worker và không
 * cần đoán đường dẫn tới file worker.
 *
 * Vì sao không dùng worker: bản trước đặt `workerSrc` bằng
 * `new URL('pdfjs-dist/build/pdf.worker.mjs', import.meta.url)`. Vite chỉ viết
 * lại `new URL()` cho đường dẫn tương đối, nên nó nở thành
 * `/src/pdfjs-dist/build/pdf.worker.mjs` — địa chỉ không có thật, và dev server
 * trả về `index.html`. Worker chết, pdf.js **lặng lẽ lùi về luồng chính**, và
 * mọi kết quả đúng từ trước tới nay đều chạy ở đó mà không ai biết.
 *
 * Khi sửa cho worker chạy thật thì `getDocument()` nhanh hơn nhưng
 * `page.render()` **treo vĩnh viễn** — không lỗi, không tiến triển. Nên chọn
 * đúng cái đang chạy được, và ghi rõ là chọn có chủ ý.
 */
globalThis.pdfjsWorker = pdfjsWorker;

/*
 * Đọc spec gốc và cắt đúng dải của từng mã vật liệu.
 *
 * Spec gốc là một bảng: mỗi vật liệu một hàng, chạy ngang qua Mã, Mô tả, Đặc
 * tính, Nhà cung cấp, Vị trí, Hình minh hoạ. Thứ người duyệt cần khi đối chiếu
 * không phải một dòng chữ trích ra mà **nguyên cái hàng ấy** — kể cả ghi chú
 * viết tay, phần bôi vàng, ảnh minh hoạ. Cắt ra thành ảnh là cách duy nhất giữ
 * được tất cả những thứ đó.
 *
 * Ranh giới hàng đọc từ **đường kẻ thật của bảng**, không phải khoảng giữa hai
 * mã. Đoán theo khoảng giữa thì một hàng cao gấp ba hàng khác là cắt cụt ngay,
 * mà cắt cụt thì phần ghi chú quan trọng nhất thường là phần mất.
 */

const ROW_SPAN = 0.85;     // đường kẻ ngang phải chạy gần hết bề ngang **của bảng**
const COL_TALL = 0.12;     // đường dọc phải cao chừng này so với trang mới tính là khung bảng
const FLAT = 1.5;          // lệch dưới ngần này điểm ảnh thì coi là thẳng
const CODE_ZONE = 0.25;    // mã phải nằm trong phần tư đầu của bảng mới là mã của hàng

/*
 * Đường kẻ bảng, đọc từ **lệnh vẽ** của PDF chứ không từ ảnh đã dựng.
 *
 * Quét điểm ảnh nghe thì đơn giản nhưng sai theo đủ kiểu: nét mảnh ở toạ độ lẻ
 * dựng ra hai hàng xám nên bị bỏ sót, gạch chân trong ô lại bị nhận nhầm, và
 * trang nào khung bảng vẽ bằng nét đứt thì không ra đường nào. Mỗi lần vá một
 * chỗ là hỏng một chỗ khác.
 *
 * Lệnh vẽ thì không mơ hồ: một đoạn thẳng ngang là một đoạn thẳng ngang. Việc
 * duy nhất phải làm cho đúng là bám theo ma trận biến đổi hiện hành, vì toạ độ
 * trong lệnh vẽ nằm trong hệ riêng của từng khối.
 */
function multiply(a, b) {
  return [
    a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5],
  ];
}
const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

/*
 * Số tham số của từng mã lệnh trong một subpath.
 *
 * `constructPath` của pdf.js không dùng hằng `OPS` cho phần bên trong đường
 * dẫn mà dùng bộ mã riêng, gọn hơn: 0 đi tới, 1 kẻ tới, 2 và 3 là hai kiểu
 * cong, 4 khép kín. Đoán nhầm số tham số thì mọi toạ độ sau đó lệch đi một
 * nhịp và cả trang thành vô nghĩa — nên gặp mã lạ là dừng subpath ấy, không
 * đoán tiếp.
 */
const PATH_ARITY = { 0: 2, 1: 2, 2: 6, 3: 4, 4: 0 };

async function pageLines(page, viewport) {
  const list = await page.getOperatorList();
  const OPS = pdfjs.OPS;
  let ctm = viewport.transform.slice();
  const stack = [];
  const h = [];
  const v = [];

  const segment = (x1, y1, x2, y2) => {
    if (Math.abs(y1 - y2) <= FLAT && Math.abs(x1 - x2) > FLAT) {
      h.push({ y: (y1 + y2) / 2, x1: Math.min(x1, x2), x2: Math.max(x1, x2) });
    } else if (Math.abs(x1 - x2) <= FLAT && Math.abs(y1 - y2) > FLAT) {
      v.push({ x: (x1 + x2) / 2, y1: Math.min(y1, y2), y2: Math.max(y1, y2) });
    }
  };

  for (let i = 0; i < list.fnArray.length; i += 1) {
    const fn = list.fnArray[i];
    const args = list.argsArray[i];
    if (fn === OPS.save) { stack.push(ctm.slice()); continue; }
    if (fn === OPS.restore) { ctm = stack.pop() || ctm; continue; }
    if (fn === OPS.transform) { ctm = multiply(ctm, args); continue; }
    if (fn !== OPS.constructPath) continue;

    for (const sub of args[1] || []) {
      let at = 0;
      let cx = 0;
      let cy = 0;
      let sx = 0;
      let sy = 0;
      while (at < sub.length) {
        const op = sub[at];
        const arity = PATH_ARITY[op];
        if (arity === undefined) break;
        const take = (k) => apply(ctm, sub[at + 1 + k * 2], sub[at + 2 + k * 2]);
        if (op === 0) {
          [cx, cy] = take(0); sx = cx; sy = cy;
        } else if (op === 1) {
          const [nx, ny] = take(0);
          segment(cx, cy, nx, ny); cx = nx; cy = ny;
        } else if (op === 2 || op === 3) {
          [cx, cy] = take(arity / 2 - 1);
        } else if (op === 4) {
          segment(cx, cy, sx, sy); cx = sx; cy = sy;
        }
        at += 1 + arity;
      }
    }
  }
  return { h, v };
}

/**
 * Dải của một mã vật liệu, neo vào chính ô chứa mã ấy.
 *
 * Vài vòng thử trước đều cố đoán khung bảng cho cả trang rồi mới cắt, và vòng
 * nào cũng hỏng theo một kiểu khác: khung viền trang bị tính là mép bảng, nét
 * kẻ trong ô ảnh bị tính là ranh giới hàng, bảng vẽ bằng nhiều ô rời thì không
 * gom được thành nhóm nào.
 *
 * Cách này không đoán gì cả. Nó bắt đầu từ thứ đã biết chắc — toạ độ của mã —
 * rồi đi ra:
 *
 *   1. Mép trái của bảng là đường dọc gần nhất bên trái của mã.
 *   2. Mép phải là chỗ xa nhất mà một nét ngang xuất phát từ mép trái vươn tới.
 *   3. Ranh giới hàng là những nét chạm **cả hai** mép ấy — nét chỉ nằm trong
 *      một ô thì không chạm tới, nên tự loại.
 */
function bandFor({ h, v }, word, height) {
  const tallEnough = height * COL_TALL;
  const columns = v.filter((s) => s.y2 - s.y1 > tallEnough && s.y1 - 2 <= word.y && s.y2 + 2 >= word.y);
  const source = columns.length ? columns : v.filter((s) => s.y2 - s.y1 > tallEnough);
  if (!source.length) return null;

  const lefts = source.map((s) => s.x).filter((x) => x <= word.x + 2);
  const left = lefts.length ? Math.max(...lefts) : Math.min(...source.map((s) => s.x));

  const tol = Math.max(2, height * 0.004);
  const fromLeft = h.filter((s) => Math.abs(s.x1 - left) <= tol);
  if (!fromLeft.length) return null;

  /*
   * Mép phải là chỗ **đa số** nét ngang dừng lại, không phải chỗ xa nhất.
   *
   * Có trang mang một dải tiêu đề rộng hơn cả bảng. Lấy chỗ xa nhất làm mép
   * phải thì mọi ranh giới hàng thật đều hụt và bị loại sạch, còn lại đúng hai
   * đường ngoài cùng — cả trang gộp thành một dải, hai vật liệu chung một ảnh.
   */
  const ends = [];
  fromLeft.forEach((s) => {
    const hit = ends.find((e) => Math.abs(e.x - s.x2) <= tol);
    if (hit) { hit.n += 1; hit.x = Math.max(hit.x, s.x2); return; }
    ends.push({ x: s.x2, n: 1 });
  });
  ends.sort((a, b) => b.n - a.n || b.x - a.x);
  const right = ends[0].x;
  if (right - left < 2) return null;

  const ys = [...new Set(
    fromLeft.filter((s) => s.x2 >= right - tol).map((s) => Math.round(s.y * 2) / 2),
  )].sort((a, b) => a - b);
  if (ys.length < 2) return null;

  /* Viền giữa hai hàng hay là hai nét sát nhau; gộp rồi giữ cả hai mép. */
  const gap = height * 0.003;
  const lines = [];
  ys.forEach((y) => {
    const last = lines[lines.length - 1];
    if (last && y - last.end <= gap) { last.end = y; return; }
    lines.push({ start: y, end: y });
  });

  const above = lines.filter((c) => c.end < word.y).pop();
  const below = lines.find((c) => c.start > word.y);
  if (!above || !below) return null;

  return { left, right, top: above.start, bottom: below.end };
}

/**
 * Chữ trên trang, kèm toạ độ trong đúng hệ của ảnh vừa dựng.
 *
 * Mỗi phần tử của pdf.js là một *đoạn chữ*, không phải một từ: ô mã có khi ra
 * đúng `SA-GL01`, có khi ra `SA-ST06B Marble` gộp chung. Nên đoạn được tách
 * tiếp thành từ, còn toạ độ vẫn lấy của cả đoạn — đủ để biết nó nằm ở cột nào.
 */
async function pageWords(page, viewport, scale) {
  const content = await page.getTextContent();
  const out = [];
  const items = [];
  content.items.forEach((item) => {
    const text = (item.str || '').trim();
    if (!text) return;
    const m = pdfjs.Util.transform(viewport.transform, item.transform);
    text.split(/[\s,;/|]+/).filter(Boolean).forEach((word) => {
      out.push({ text: word, x: m[4], y: m[5] });
    });
    /* Cùng chữ ấy ở đơn vị điểm PDF, gốc trái-trên — cho bộ đếm cột. */
    items.push({ x: m[4] / scale, y: m[5] / scale, h: Math.abs(item.transform[3]) || 8, s: text });
  });
  return { words: out, items };
}

/*
 * OCR cho trang scan (2.0.01, user 05/12: "Vẫn triển khai ocr cho spec scan").
 *
 * Trang scan là một tấm ảnh: pdf.js không trả chữ nào, nên trước đây cả trang
 * bị bỏ qua và mọi mã trên đó rơi vào "không tìm thấy". Nay trang không có lớp
 * chữ được dựng thành ảnh và gửi cho OCR **trong máy** (`POST /api/ocr`, tiến
 * trình chính, tesseract vie + eng). Kết quả đổi về đúng dạng `pageWords` trả
 * về, để phần tìm mã, đếm cột và đọc chữ phía sau chạy như với trang thường.
 *
 * Chữ OCR có thể sai ký tự, nên: mã khớp theo dạng gộp các ký tự dễ nhầm
 * (O/0, I/L/1, S/5, B/8, Z/2) — chỉ khi dạng gộp ấy trỏ về đúng MỘT mã; ảnh cắt
 * mang dấu `ocr`; gợi ý đọc từ chữ ấy không lên Cần xem (specAdvice).
 */
const OCR_SCALE = 3;
let ocrReady = null;

async function ocrAvailable() {
  if (ocrReady !== null) return ocrReady;
  try {
    const res = await fetch('/api/ocr');
    ocrReady = res.ok && Boolean((await res.json()).available);
  } catch {
    ocrReady = false;
  }
  return ocrReady;
}

/** Dạng gộp ký tự dễ nhầm khi OCR, bỏ dấu nối/khoảng trắng. */
export function ocrKey(text) {
  return String(text ?? '').toUpperCase().replace(/[^A-Z0-9|]/g, '')
    .replace(/O/g, '0').replace(/[IL|]/g, '1').replace(/S/g, '5').replace(/B/g, '8').replace(/Z/g, '2');
}

/** {dạng gộp → mã} — bỏ dạng gộp nào trỏ về hai mã (không đoán). */
export function ocrCodeMap(wanted) {
  const map = new Map();
  const clash = new Set();
  wanted.forEach((code) => {
    const k = ocrKey(code);
    if (map.has(k) && map.get(k) !== code) clash.add(k);
    map.set(k, code);
  });
  clash.forEach((k) => map.delete(k));
  return map;
}

/** Từ OCR (pixel ở OCR_SCALE) → cùng dạng `pageWords` ở `scale`. */
export function ocrToPageWords(ocrWords, scale) {
  const k = scale / OCR_SCALE;
  const words = [];
  const items = [];
  (ocrWords || []).forEach((w) => {
    const text = String(w.text || '').trim().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
    if (!text) return;
    words.push({ text, x: w.x0 * k, y: w.y1 * k, top: w.y0 * k, ocr: true });
    items.push({ x: w.x0 / OCR_SCALE, y: w.y1 / OCR_SCALE, h: Math.max(4, (w.y1 - w.y0) / OCR_SCALE), s: text });
  });
  return { words, items };
}

async function ocrPage(page, scale) {
  const viewport = page.getViewport({ scale: OCR_SCALE });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport }).promise;
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  canvas.width = 0;
  canvas.height = 0;
  const res = await fetch('/api/ocr', { method: 'POST', body: blob });
  if (!res.ok) return null;
  const data = await res.json();
  return ocrToPageWords(data.words, scale);
}

/**
 * Dải cắt cho mã trên trang scan: trang ảnh không có đường kẻ vector, nên dải
 * đi từ dòng chứa mã tới ngay trên mã kế tiếp (hoặc tối đa 30% trang), hết bề ngang.
 */
export function ocrBand(word, found, width, height) {
  const top = Math.max(0, (word.top ?? word.y - 12) - 6);
  const next = found.filter((w) => (w.top ?? w.y) > word.y + 2).sort((a, b) => (a.top ?? a.y) - (b.top ?? b.y))[0];
  const bottom = Math.min(height, next ? (next.top ?? next.y) - 4 : top + height * 0.3);
  return bottom - top > 8 ? { left: 0, right: width, top, bottom } : null;
}

/**
 * Chữ nằm trong một khung cắt, xếp theo dòng (trên → dưới, trái → phải).
 *
 * 1.4.0: để Gợi ý từ Spec gốc **đọc** được nội dung của mã — trước đây spec
 * không theo bảng chỉ được cắt thành ảnh. Chữ này chỉ dùng cho gợi ý, không đi
 * vào ô nào của hồ sơ.
 *
 * @param items chữ của trang (đơn vị điểm PDF, gốc trái-trên)
 * @param box   khung cắt theo pixel của ảnh đã dựng
 */
export function textInBox(items, box, scale = 1) {
  const x0 = box.x / scale; const y0 = box.y / scale;
  const x1 = (box.x + box.width) / scale; const y1 = (box.y + box.height) / scale;
  const inside = items.filter((it) => it.x >= x0 - 1 && it.x <= x1 + 1 && it.y >= y0 - 1 && it.y <= y1 + it.h)
    .sort((a, b) => a.y - b.y || a.x - b.x);
  const lines = [];
  inside.forEach((it) => {
    const last = lines[lines.length - 1];
    if (last && Math.abs(last.y - it.y) <= Math.max(2, it.h * 0.5)) last.parts.push(it);
    else lines.push({ y: it.y, parts: [it] });
  });
  return lines.map((l) => l.parts.sort((a, b) => a.x - b.x).map((p) => p.s).join(' ').replace(/\s+/g, ' ').trim())
    .filter(Boolean).join('\n');
}

/*
 * Cắt ra một canvas, **chưa mã hoá**.
 *
 * `drawImage` gần như tức thì; `toBlob` mới là phần đắt. Tách hai việc ra để
 * phần đắt gom lại chạy song song sau, thay vì chặn từng tấm một.
 */
function cropTo(canvas, box) {
  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(box.width));
  out.height = Math.max(1, Math.round(box.height));
  out.getContext('2d').drawImage(
    canvas,
    Math.round(box.x), Math.round(box.y), out.width, out.height,
    0, 0, out.width, out.height,
  );
  return out;
}

/*
 * Mã hoá cả lô cùng lúc.
 *
 * Đo trên chính tập spec này: bốn tấm mã hoá tuần tự mất 4338ms, cùng bốn tấm
 * phát đi cùng lúc mất 1125ms — trình duyệt xếp việc mã hoá ra nhiều luồng,
 * còn `await` từng tấm thì tự tay bỏ đi phần song song ấy. Với 53 tấm, đó là
 * khác biệt giữa một phút và mười lăm giây.
 */
const BATCH = 6;

async function encodeBatch(jobs) {
  return Promise.all(jobs.map((job) => new Promise((resolve) => {
    job.canvas.toBlob((blob) => {
      job.canvas.width = 0;
      job.canvas.height = 0;
      resolve({ ...job, blob, canvas: null });
    }, 'image/png');
  })));
}

/**
 * Cắt spec gốc thành một ảnh cho mỗi mã vật liệu.
 *
 * @param {ArrayBuffer} data      file spec gốc
 * @param {object}   options
 * @param {string[]} options.codes  mã đang có trong Tracking; chỉ cắt những mã này
 * @param {number}   options.scale  độ phân giải, 2 là đủ đọc chữ nhỏ
 * @param {Function} options.onProgress (trang đã xong, tổng số trang)
 * @returns {Promise<{crops: object, missing: string[], pages: number}>}
 */
export async function cropSpecByCode(data, { codes = [], scale = 2, onProgress } = {}) {
  /*
   * Một con số không bao giờ là mã vật liệu. Tracking gửi "1", "2", "3"… là
   * đang lấy nhầm cột STT làm cột mã — đúng lỗi "đọc số thứ tự" của 1.0.0. Không
   * cắt, trả lại để màn hình nói ra.
   */
  const trimmed = codes.map((c) => String(c).trim()).filter(Boolean);
  const numeric = trimmed.filter((c) => /^\d+$/.test(c));
  const wanted = new Map(trimmed.filter((c) => !/^\d+$/.test(c)).map((c) => [c.toUpperCase(), c]));
  if (!wanted.size) return { crops: {}, missing: [], pages: 0, numeric, tableRows: [], tablePages: [], duplicates: [], ocrPages: [], scanPages: [] };
  const fuzzy = ocrCodeMap([...wanted.values()]);
  /* Mã của một chữ: khớp đúng trước; trên trang OCR mới dùng dạng gộp ký tự dễ nhầm. */
  const codeOf = (text, ocr) => wanted.get(String(text).toUpperCase()) || (ocr ? fuzzy.get(ocrKey(text)) : undefined);
  const ocrPages = [];
  const scanPages = [];

  const doc = await pdfjs.getDocument({ data, isEvalSupported: false }).promise;
  const crops = {};
  const tableRows = [];
  const tablePages = [];
  let pending = [];

  const flush = async () => {
    if (!pending.length) return;
    const jobs = pending;
    pending = [];
    const done = await encodeBatch(jobs);
    done.forEach((job) => {
      /*
       * Trang có bảng: mã đã được đếm đúng cột, nên gặp lại mã là **spec ghi
       * trùng** — giữ bản đầu, và danh sách trùng được nói ra (không tự chọn).
       * Trang không bảng: như cũ, giữ dải cao nhất — dải đầy đủ nhất.
       */
      const had = crops[job.code];
      if (had && (had.table || (!job.table && had.height >= job.height))) return;
      if (crops[job.code]?.url) URL.revokeObjectURL(crops[job.code].url);
      crops[job.code] = { ...job, url: URL.createObjectURL(job.blob) };
    });
  };

  for (let n = 1; n <= doc.numPages; n += 1) {
    const page = await doc.getPage(n);
    const viewport = page.getViewport({ scale });

    /*
     * Đọc chữ trước, dựng hình sau — và **chỉ dựng trang có mã**.
     *
     * Dựng một trang A3 ở độ phân giải gấp đôi tốn gần gấp năm lần đọc chữ của
     * chính trang ấy. Bảy trang trong tập này không chứa mã nào; dựng chúng là
     * bỏ đi một phần tư thời gian để lấy về đúng không gì cả.
     */
    let { words, items } = await pageWords(page, viewport, scale);
    let ocr = false;
    if (!items.length) {
      /* Trang không có lớp chữ = trang scan. OCR trong máy nếu có; không có thì nói ra. */
      const read = (await ocrAvailable()) ? await ocrPage(page, scale).catch(() => null) : null;
      if (read?.items.length) { ({ words, items } = read); ocr = true; ocrPages.push(n); } else scanPages.push(n);
    }

    /*
     * Đếm cột (quyết định 12/09). Trang có dòng tiêu đề bảng (No. | Code/Mã |
     * … | Supplier) thì chỉ nhận mã nằm trong cột Code/Mã: mã sản phẩm trong
     * cột Details, mã được nhắc trong Comments, hay số thứ tự ở cột No. đều
     * không phải mã của hàng. Không có tiêu đề thì giữ cách cũ.
     */
    const table = analyzeSpecPage(items, { width: viewport.width / scale, height: viewport.height / scale });
    if (table) {
      tablePages.push(n);
      table.rows.forEach((row) => tableRows.push({ ...row, page: n }));
    }
    /* Trang có bảng: mã lấy từ hàng đã đếm cột. Trang không bảng: tìm theo chữ như cũ. */
    const tableHits = table ? table.rows.flatMap((row) => row.codes
      .filter((c) => codeOf(c, ocr))
      .map((c) => ({ row, code: codeOf(c, ocr) }))) : [];
    const found = table ? [] : words.filter((w) => codeOf(w.text, ocr));

    if (found.length || tableHits.length) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport }).promise;

      const geometry = await pageLines(page, viewport);

      /*
       * Hàng của bảng: dải theo đường kẻ quanh ô mã; kẻ không đủ (hàng đầu
       * sát tiêu đề của R-PT-01) thì cắt đúng khung hàng bộ đếm cột đã tính.
       * Một hàng gom nhiều mã → mỗi mã một ảnh của cùng hàng. Mã ghi ở hai
       * hàng: giữ hàng đầu, danh sách trùng được nói ra.
       */
      for (const { row, code } of tableHits) {
        if (crops[code]?.table || pending.some((job) => job.code === code && job.table)) continue;
        const at = row.codeAt ? { x: row.codeAt.x * scale, y: row.codeAt.y * scale } : null;
        const rowTop = row.box.y0 * scale;
        const rowBottom = row.box.y1 * scale;
        let band = at ? bandFor(geometry, at, canvas.height) : null;
        if (!band || band.bottom < rowTop || band.top > rowBottom) {
          band = { left: row.box.x0 * scale, right: row.box.x1 * scale, top: rowTop, bottom: rowBottom };
        }
        const box = { x: band.left, y: band.top, width: band.right - band.left, height: band.bottom - band.top };
        pending.push({ code, page: n, height: box.height, box, table: true, row: row.no, text: textInBox(items, box, scale), ocr, canvas: cropTo(canvas, box) });
      }

      for (const word of found) {
        const band = bandFor(geometry, word, canvas.height) || (ocr ? ocrBand(word, found, canvas.width, canvas.height) : null);
        if (!band) continue;

        /* Mã nằm giữa bảng là mã được nhắc tới trong ô khác, không phải mã của hàng. */
        const width = band.right - band.left;
        if ((word.x - band.left) > width * CODE_ZONE) continue;

        const code = codeOf(word.text, ocr);
        const height = band.bottom - band.top;
        /* Hàng đã đếm cột thắng mọi lần tìm theo chữ. */
        if (crops[code]?.table || pending.some((job) => job.code === code && job.table)) continue;
        if (crops[code] && crops[code].height >= height) continue;
        if (pending.some((job) => job.code === code && job.height >= height)) continue;

        const box = { x: band.left, y: band.top, width, height };
        pending.push({ code, page: n, height, box, text: textInBox(items, box, scale), ocr, canvas: cropTo(canvas, box) });
      }

      canvas.width = 0;
      canvas.height = 0;

      if (pending.length >= BATCH) { await flush(); }
    }

    onProgress?.(n, doc.numPages);
    /*
     * Nhường lại một nhịp cho trình duyệt sau mỗi trang.
     *
     * Toàn bộ việc này chạy trên luồng chính; không nhường thì giao diện đứng
     * im suốt cả chục giây và người dùng đọc được đúng một thứ: nó treo.
     */
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  await flush();

  const missing = [...wanted.values()].filter((c) => !crops[c]);
  return { crops, missing, pages: doc.numPages, numeric, tableRows, tablePages, duplicates: specDuplicates(tableRows), ocrPages, scanPages };
}

/** Mã xuất hiện ở nhiều hàng của bảng spec — nói ra, không tự chọn. */
export function specDuplicates(rows) {
  const seen = {};
  rows.forEach((row) => row.codes.forEach((code) => { (seen[code] ||= []).push(`trang ${row.page} · hàng ${row.no}`); }));
  return Object.entries(seen).filter(([, where]) => where.length > 1).map(([code, where]) => ({ code, where }));
}

/** Trả lại bộ nhớ của các ảnh đã cắt. Đọc lại mà không gọi là rò từng lượt. */
export function releaseCrops(result) {
  Object.values(result?.crops || {}).forEach((c) => { if (c.url) URL.revokeObjectURL(c.url); });
}
