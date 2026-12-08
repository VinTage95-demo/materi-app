/*
 * OCR spec scan (2.0.01): khớp mã chịu được ký tự OCR dễ nhầm nhưng không đoán
 * khi mơ hồ; đổi từ OCR về dạng pageWords; dải cắt cho trang không có đường kẻ;
 * và OCR thật trong máy (tesseract vie + eng, desktop/ocr.mjs) đọc được một ảnh
 * chữ tiếng Việt dựng tại chỗ. Không dùng dữ liệu dự án.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ocrKey, ocrCodeMap, ocrToPageWords, ocrBand } from '../src/specPdf.js';
import { ocrImage, ocrStatus, stopOcr } from '../desktop/ocr.mjs';

let dat = 0; let tong = 0;
const kiem = (ten, got, want) => {
  tong += 1;
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) dat += 1;
  console.log(`${ok ? 'OK  ' : 'SAI '} ${ten}${ok ? '' : `  got=${JSON.stringify(got)} want=${JSON.stringify(want)}`}`);
};

const map = ocrCodeMap(['SA-ST06B', 'SA-GL01', 'SA-MT10', 'SA-MT1O']);
kiem('O đọc thành 0 vẫn ra mã', map.get(ocrKey('SA-ST06B')), 'SA-ST06B');
kiem('SA-STO6B (O thay 0) → SA-ST06B', map.get(ocrKey('SA-STO6B')), 'SA-ST06B');
kiem('SA-GLOl (O, l) → SA-GL01', map.get(ocrKey('SA-GLOl')), 'SA-GL01');
kiem('hai mã cùng dạng gộp (MT10 / MT1O) → không đoán', map.get(ocrKey('SA-MT10')), undefined);

const pw = ocrToPageWords([{ text: 'SA-ST06B,', x0: 300, y0: 600, x1: 600, y1: 660 }, { text: '…', x0: 0, y0: 0, x1: 5, y1: 5 }], 2);
kiem('từ OCR → pageWords ở scale 2 (bỏ dấu câu, bỏ ô rỗng)', pw.words, [{ text: 'SA-ST06B', x: 200, y: 440, top: 400, ocr: true }]);
kiem('item theo điểm PDF', pw.items, [{ x: 100, y: 220, h: 20, s: 'SA-ST06B' }]);

const a = { text: 'A', x: 10, y: 120, top: 100 }; const b = { text: 'B', x: 10, y: 520, top: 500 };
kiem('dải trang scan: tới ngay trên mã kế', ocrBand(a, [a, b], 1000, 2000), { left: 0, right: 1000, top: 94, bottom: 496 });
kiem('mã cuối trang: tối đa 30% trang', ocrBand(b, [a, b], 1000, 2000), { left: 0, right: 1000, top: 494, bottom: 1094 });

const st = ocrStatus();
if (!st.available) {
  console.log(`(bỏ qua OCR thật: ${st.note})`);
} else {
  const png = path.join(os.tmpdir(), `timat-ocr-${process.pid}.png`);
  const ps = `Add-Type -AssemblyName System.Drawing; $b=New-Object System.Drawing.Bitmap 1400,260; $g=[System.Drawing.Graphics]::FromImage($b); $g.Clear([System.Drawing.Color]::White); $g.TextRenderingHint='AntiAlias'; $f=New-Object System.Drawing.Font('Arial',40); $g.DrawString('SA-ST06B  Đá granite tự nhiên 20mm',$f,[System.Drawing.Brushes]::Black,30,40); $g.DrawString('Kích thước 600 x 1200 mm',$f,[System.Drawing.Brushes]::Black,30,140); $b.Save('${png}'); $g.Dispose(); $b.Dispose()`;
  execFileSync('powershell.exe', ['-NoProfile', '-Command', ps], { stdio: 'pipe' });
  const t0 = Date.now();
  const kq = await ocrImage(fs.readFileSync(png));
  fs.rmSync(png, { force: true });
  const chu = kq.words.map((w) => w.text).join(' ');
  console.log(`   OCR (${Date.now() - t0} ms, tin cậy ${kq.conf}%): ${chu}`);
  kiem('OCR thật đọc ra mã (qua dạng gộp)', kq.words.some((w) => map.get(ocrKey(w.text)) === 'SA-ST06B'), true);
  kiem('OCR thật đọc được tiếng Việt có dấu', /Đá|nhiên|Kích|thước/.test(chu), true);
  kiem('từ OCR có khung toạ độ', kq.words.every((w) => Number.isFinite(w.x0) && w.x1 > w.x0 && w.y1 > w.y0), true);
  await stopOcr();
}

console.log(`\n${dat}/${tong} đạt`);
process.exit(dat === tong ? 0 : 1);
