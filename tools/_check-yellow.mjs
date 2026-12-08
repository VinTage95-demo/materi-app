// Ô vàng trong form mẫu và trong bản xuất — để biết màu ấy của ai.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { installDom, arrayBufferOf } from './node-env.mjs';

installDom();
globalThis.createImageBitmap = globalThis.createImageBitmap || (async () => ({ width: 1, height: 1, close() {} }));
const src = (p) => import(pathToFileURL(`${process.cwd()}/src/${p}`).href);
const x = await src('xlsx.js');

const L = (c) => { let n = c; let out = ''; while (n >= 0) { out = String.fromCharCode(65 + (n % 26)) + out; n = Math.floor(n / 26) - 1; } return out; };
const ref = (key) => { const [r, c] = String(key).split(':').map(Number); return `${L(c)}${r + 1}`; };

for (const file of process.argv.slice(2)) {
  const book = await x.readWorkbook(arrayBufferOf(readFileSync(file)), file.split(/[\\/]/).pop(), { lazyImages: true });
  const sheet = process.env.SHEET ? book.sheets.find((s) => s.name === process.env.SHEET) || book.sheets[0] : book.sheets[0];
  const fills = sheet.fills || new Map();
  const yellow = [...fills.entries()].filter(([, rgb]) => /FFFF00|FFFF99|FFF200|FFFFC0/i.test(String(rgb || '')));
  console.log(`\n${file.split(/[\\/]/).pop()} · sheet "${sheet.name}" · ${fills.size} o co nen · ${yellow.length} o vang`);
  yellow.slice(0, 20).forEach(([key, rgb]) => {
    const [r, c] = String(key).split(':').map(Number);
    const text = String((sheet.rows[r] || [])[c] ?? '').replace(/\s+/g, ' ').slice(0, 46);
    console.log(`   ${ref(key).padEnd(5)} ${String(rgb).slice(-6)}  ${text}`);
  });
}
