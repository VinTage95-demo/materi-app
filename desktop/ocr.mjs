import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

/*
 * OCR cho spec scan (2.0.01, user 05/12: "Vẫn triển khai ocr cho spec scan").
 *
 * Chạy trong tiến trình chính (Node), không trong renderer: bản trình duyệt
 * của tesseract.js đi tải worker và dữ liệu ngôn ngữ từ CDN, còn ở đây mọi thứ
 * nằm trong máy — `tesseract.js` trong node_modules, dữ liệu `vie` + `eng`
 * trong `ocr-data/`. Không gửi trang spec đi đâu.
 *
 * Renderer gửi ảnh một trang (PNG) qua `POST /api/ocr` của server nội bộ, nhận
 * về từng từ kèm khung toạ độ — đúng dạng bộ cắt spec cần để tìm mã và đọc chữ.
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LANGS = ['vie', 'eng'];
const unpacked = (p) => p.replace(`${path.sep}app.asar${path.sep}`, `${path.sep}app.asar.unpacked${path.sep}`);

export function ocrDataDir() {
  const cands = [
    process.env.TIMAT_OCR_DATA,
    process.resourcesPath && path.join(process.resourcesPath, 'ocr-data'),
    path.resolve(__dirname, '..', 'ocr-data'),
  ].filter(Boolean);
  return cands.find((dir) => LANGS.every((l) => fs.existsSync(path.join(dir, `${l}.traineddata.gz`)))) || null;
}

function loadTesseract() {
  /* Bản đóng gói và bản dựng ở D:\MAT-build có tesseract.js; repo nguồn thì mượn kho dùng chung. */
  const roots = [__dirname, path.join(process.env.TIMAT_DEPS || 'D:\\MAT-deps\\node_modules', '_')];
  for (const root of roots) {
    try {
      const req = createRequire(path.join(root, 'x.js'));
      const mod = req('tesseract.js');
      const workerPath = unpacked(req.resolve('tesseract.js/src/worker-script/node/index.js'));
      return { mod, workerPath };
    } catch { /* thử chỗ sau */ }
  }
  return null;
}

let workerPromise = null;

async function worker() {
  if (!workerPromise) {
    workerPromise = (async () => {
      const dir = ocrDataDir();
      if (!dir) throw new Error('Chưa có dữ liệu OCR (vie, eng) trong ocr-data/.');
      const t = loadTesseract();
      if (!t) throw new Error('Không nạp được tesseract.js.');
      return t.mod.createWorker(LANGS, 1, {
        langPath: dir,
        cacheMethod: 'none',
        gzip: true,
        workerPath: t.workerPath,
      });
    })().catch((error) => { workerPromise = null; throw error; });
  }
  return workerPromise;
}

export function ocrStatus() {
  const dir = ocrDataDir();
  const t = dir ? loadTesseract() : null;
  if (!dir) return { available: false, note: 'Chưa có dữ liệu OCR tiếng Việt + Anh — trang spec scan sẽ chưa đọc được chữ.' };
  if (!t) return { available: false, note: 'Thiếu thư viện OCR (tesseract.js).' };
  return { available: true, note: `OCR trong máy · ${LANGS.join(' + ')}` };
}

/** Đọc một ảnh. Trả từng từ: { text, conf, x0, y0, x1, y1 } theo pixel của ảnh. */
export async function ocrImage(buffer) {
  const w = await worker();
  const { data } = await w.recognize(buffer, {}, { blocks: true, text: true });
  const words = [];
  (data.blocks || []).forEach((b) => (b.paragraphs || []).forEach((p) => (p.lines || []).forEach((l) => (l.words || []).forEach((wd) => {
    const text = String(wd.text || '').trim();
    if (text) words.push({ text, conf: Math.round(wd.confidence), ...wd.bbox });
  }))));
  return { words, text: data.text || '', conf: Math.round(data.confidence || 0) };
}

export async function stopOcr() {
  if (!workerPromise) return;
  try { (await workerPromise).terminate(); } catch { /* đã tắt */ }
  workerPromise = null;
}
