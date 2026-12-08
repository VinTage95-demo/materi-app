// Đổ nội dung các ô đầu mục của một file MAT đã xuất ra JSON, để so hai bản xuất với nhau.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { installDom, arrayBufferOf } from './node-env.mjs';

installDom();
const x = await import(pathToFileURL(`${process.cwd()}/src/xlsx.js`).href);
const book = await x.readWorkbook(arrayBufferOf(readFileSync(process.argv[2])), 'mat.xlsx', { lazyImages: true });
const dump = {};
book.sheets.forEach((sheet) => {
  dump[sheet.name] = sheet.rows.slice(6, 18).map((row) => (row || []).slice(1, 6));
});
writeFileSync(process.argv[3], JSON.stringify(dump));
console.log(`${book.sheets.length} sheet -> ${process.argv[3]}`);
