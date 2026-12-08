// Liệt kê mọi nhãn "Tên nhãn:" thật sự xuất hiện trong cột DETAILS của Tracking, kèm số lần.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { installDom, arrayBufferOf } from './node-env.mjs';

installDom();
const x = await import(pathToFileURL(`${process.cwd()}/src/xlsx.js`).href);
const { normalize } = await import(pathToFileURL(`${process.cwd()}/src/tracking.js`).href);

const book = await x.readWorkbook(arrayBufferOf(readFileSync(process.argv[2])), 'tracking.xlsx', { lazyImages: true });
const sheet = book.sheets.find((s) => s.name === (process.argv[3] || 'Material Spec')) || book.sheets[0];
const count = new Map();
const sample = new Map();
sheet.rows.forEach((row) => {
  (row || []).forEach((cell) => {
    String(cell || '').split(/\r?\n/).forEach((line) => {
      const at = line.indexOf(':');
      if (at < 1) return;
      const label = line.slice(0, at).trim();
      if (!label || label.length > 48 || /\d$/.test(label)) return;
      const key = normalize(label);
      if (!key) return;
      count.set(key, (count.get(key) || 0) + 1);
      if (!sample.has(key)) sample.set(key, `${label.trim()} → ${line.slice(at + 1).trim().slice(0, 40)}`);
    });
  });
});
[...count.entries()].sort((a, b) => b[1] - a[1]).forEach(([key, n]) => {
  console.log(String(n).padStart(4), key.padEnd(34), sample.get(key));
});
console.log(`\n${count.size} nhãn khác nhau, sheet "${sheet.name}"`);
