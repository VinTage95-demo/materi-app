// So "Tự nhận theo dòng form" với các quy tắc gõ tay trong đơn mapping 001-8091.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { installDom, arrayBufferOf } from './node-env.mjs';

installDom();
globalThis.createImageBitmap = globalThis.createImageBitmap || (async () => ({ width: 1, height: 1, close() {} }));
const src = (p) => import(pathToFileURL(`${process.cwd()}/src/${p}`).href);
const x = await src('xlsx.js');
const { autoFieldValue, TRANSFORMS } = await src('canvas/graph.js');

const W = `${process.env.APPDATA}/Ti-MAT/workspace/data`;
const project = (JSON.parse(readFileSync(`${W}/timat-projects.json`, 'utf8')).projects || []).find((p) => p.name === '80091');
const e = project.extract;
const source = project.sources.tracking[0];
const book = await x.readWorkbook(arrayBufferOf(readFileSync(`${W}/uploads/${project.id}/tracking/${source.storedName}`)), source.name, { lazyImages: true });
const sheet = book.sheets.find((s) => s.name === e.sheet);
const row = sheet.rows.find((r) => String((r || [])[1] || '').trim() === (process.env.CODE || 'FB-08'));
const F = String(row[5] || '');
const I = String(row[8] || '');
const G = String(row[6] || '');
const K = String(row[10] || '');

/* Đúng những dòng trong file đơn mapping anh gửi. */
const sheetRules = [
  ['Thương hiệu · đề bài', F, 'brand|contract', 'named', 'code, brand'],
  ['Thương hiệu · đệ trình', I, 'brand|proposal', 'named', 'code, brand'],
  ['Nơi xuất xứ · đề bài', G, 'origin|contract', 'statedOrigin', ''],
  ['Nhà sản xuất · đề bài', G, 'manufacturer|contract', 'named', 'factory, manufacturer, nha san xuat'],
  ['Nhà sản xuất · đệ trình', K, 'manufacturer|proposal', 'named', 'nha san xuat, manufactor, nsx'],
  ['Nhà cung cấp · đề bài', G, 'supplier|contract', 'firstLine', ''],
  ['Nhà cung cấp · đệ trình', K, 'supplier|proposal', 'firstLine', ''],
  ['Loại · đề bài', F, 'model|contract', 'named', 'type, loai'],
  ['Loại · đệ trình', I, 'model|proposal', 'named', 'type, model, code, loai'],
  ['Kích thước · đề bài', F, 'size|contract', 'sizes', ''],
  ['Kích thước · đệ trình', I, 'size|proposal', 'sizes', ''],
  ['Thông số kĩ thuật · đề bài', F, 'technical|contract', 'technicalMaterial', ''],
  ['Thông số kĩ thuật · đệ trình', I, 'technical|proposal', 'technicalMaterial', ''],
];

const short = (v) => String(v ?? '').replace(/\s+/g, ' ').slice(0, 44) || '—';
console.log(`ma ${process.env.CODE || 'FB-08'} · so quy tac go tay voi "Tu nhan theo dong form"\n`);
console.log(`${'dong'.padEnd(28)} ${'go tay'.padEnd(46)} tu nhan`);
sheetRules.forEach(([label, text, spec, rule, arg]) => {
  const manual = TRANSFORMS[rule] ? String(TRANSFORMS[rule].run(text, arg) ?? '').trim() : text;
  const auto = autoFieldValue(text, spec);
  const same = manual === auto ? '=' : '≠';
  console.log(`${label.padEnd(28)} ${short(manual).padEnd(46)} ${same} ${short(auto)}`);
});
