// Đọc chữ trong một PDF kèm toạ độ, gom theo dòng — để soi mẫu RFA.
import { readFileSync } from 'node:fs';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

const file = process.argv[2];
const doc = await getDocument({ data: new Uint8Array(readFileSync(file)), useSystemFonts: true }).promise;
console.log(`${doc.numPages} trang`);

for (let n = 1; n <= doc.numPages; n += 1) {
  const page = await doc.getPage(n);
  const viewport = page.getViewport({ scale: 1 });
  const content = await page.getTextContent();
  const items = content.items
    .filter((it) => String(it.str || '').trim())
    .map((it) => ({ x: Math.round(it.transform[4]), y: Math.round(viewport.height - it.transform[5]), s: it.str.trim() }));
  const lines = new Map();
  items.forEach((it) => {
    const key = Math.round(it.y / 6) * 6;
    if (!lines.has(key)) lines.set(key, []);
    lines.get(key).push(it);
  });
  console.log(`\n===== TRANG ${n} (${Math.round(viewport.width)}x${Math.round(viewport.height)}) =====`);
  [...lines.entries()].sort((a, b) => a[0] - b[0]).forEach(([y, row]) => {
    const text = row.sort((a, b) => a.x - b.x).map((it) => `${it.s}@${it.x}`).join(' | ');
    console.log(`${String(y).padStart(4)}  ${text}`);
  });
}
