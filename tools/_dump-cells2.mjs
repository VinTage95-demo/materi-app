// In nguyên văn vài ô của một file Excel — để nhìn đúng chữ mà Ti-MAT đang đọc.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { installDom, arrayBufferOf } from './node-env.mjs';

installDom();
globalThis.createImageBitmap = globalThis.createImageBitmap || (async () => ({ width: 1, height: 1, close() {} }));
const src = (p) => import(pathToFileURL(`${process.cwd()}/src/${p}`).href);
const x = await src('xlsx.js');

const file = process.argv[2];
const sheetName = process.env.SHEET || '';
const find = process.env.FIND || '';
const book = await x.readWorkbook(arrayBufferOf(readFileSync(file)), file.split(/[\\/]/).pop(), { lazyImages: true });
console.log('sheets:', book.sheets.map((s) => `${s.name}(${s.rows.length})`).join(', '));
const sheets = sheetName ? book.sheets.filter((s) => s.name === sheetName) : book.sheets.slice(0, 1);
const L = (c) => { let n = c; let out = ''; while (n >= 0) { out = String.fromCharCode(65 + (n % 26)) + out; n = Math.floor(n / 26) - 1; } return out; };
sheets.forEach((sheet) => {
  console.log(`\n=== ${sheet.name} ===`);
  sheet.rows.forEach((row, r) => {
    const text = (row || []).map((v) => String(v ?? '')).join(' | ');
    if (find && !text.includes(find)) return;
    (row || []).forEach((v, c) => {
      const value = String(v ?? '').trim();
      if (!value) return;
      console.log(`${L(c)}${r + 1}: ${JSON.stringify(value.slice(0, 400))}`);
    });
    console.log('---');
  });
});
