/*
 * Đọc mã VBA trong một file .xlsm, không cần Excel.
 *
 *   node tools/_vba-dump.mjs "<đường dẫn .xlsm>" --list
 *   node tools/_vba-dump.mjs "<đường dẫn .xlsm>" <tên module>
 *
 * .xlsm là zip; macro nằm ở `xl/vbaProject.bin` — một tệp OLE compound. Trong
 * đó mỗi module là một stream, nguồn bị nén theo MS-OVBA và **không** bắt đầu
 * ở byte 0: vị trí của nó ghi trong stream `dir` (bản ghi MODULEOFFSET). Dò
 * mò dấu nén 0x01 thì trúng cache và ra rác, nên ở đây đọc đúng `dir`.
 *
 * Viết tay vì máy không có `oletools`; cài thêm gói chỉ để đọc một file thì
 * nặng tay hơn là cần.
 */
import { readFileSync } from 'node:fs';
import JSZip from 'jszip';

/* ─────────────────────────── OLE compound file ─────────────────────────── */
function readCfb(buf) {
  if (buf.readUInt32LE(0) !== 0xe011cfd0 || buf.readUInt32LE(4) !== 0xe11ab1a1) {
    throw new Error('không phải tệp OLE compound');
  }
  const size = 1 << buf.readUInt16LE(30);
  const miniSize = 1 << buf.readUInt16LE(32);
  const dirStart = buf.readUInt32LE(48);
  const miniCutoff = buf.readUInt32LE(56);
  const miniFatStart = buf.readUInt32LE(60);
  const difatStart = buf.readUInt32LE(68);
  const difatCount = buf.readUInt32LE(72);
  const at = (sector) => (sector + 1) * size;

  const difat = [];
  for (let i = 0; i < 109; i += 1) {
    const v = buf.readUInt32LE(76 + i * 4);
    if (v < 0xfffffffc) difat.push(v);
  }
  let next = difatStart;
  for (let n = 0; n < difatCount && next < 0xfffffffc; n += 1) {
    const base = at(next);
    for (let i = 0; i < size / 4 - 1; i += 1) {
      const v = buf.readUInt32LE(base + i * 4);
      if (v < 0xfffffffc) difat.push(v);
    }
    next = buf.readUInt32LE(base + size - 4);
  }

  const fat = [];
  difat.forEach((sector) => {
    const base = at(sector);
    for (let i = 0; i < size / 4; i += 1) fat.push(buf.readUInt32LE(base + i * 4));
  });

  const chain = (start, table) => {
    const out = [];
    let s = start;
    while (s < 0xfffffffc && out.length < 1e6) { out.push(s); s = table[s]; if (s === undefined) break; }
    return out;
  };
  const gather = (start, bytes, table, sectorSize, origin) => {
    const parts = chain(start, table).map((s) => buf.subarray(origin(s), origin(s) + sectorSize));
    const all = Buffer.concat(parts);
    return bytes === undefined ? all : all.subarray(0, bytes);
  };

  const dirBytes = gather(dirStart, undefined, fat, size, at);
  const entries = [];
  for (let off = 0; off + 128 <= dirBytes.length; off += 128) {
    const nameLen = dirBytes.readUInt16LE(off + 64);
    if (!nameLen) continue;
    entries.push({
      name: dirBytes.subarray(off, off + Math.max(0, nameLen - 2)).toString('utf16le'),
      type: dirBytes.readUInt8(off + 66),
      start: dirBytes.readUInt32LE(off + 116),
      size: dirBytes.readUInt32LE(off + 120),
    });
  }

  const root = entries.find((e) => e.type === 5);
  const miniFat = [];
  chain(miniFatStart, fat).forEach((s) => {
    const base = at(s);
    for (let i = 0; i < size / 4; i += 1) miniFat.push(buf.readUInt32LE(base + i * 4));
  });
  const miniStream = root ? gather(root.start, root.size, fat, size, at) : Buffer.alloc(0);
  const readMini = (start, bytes) => {
    const parts = chain(start, miniFat).map((s) => miniStream.subarray(s * miniSize, (s + 1) * miniSize));
    return Buffer.concat(parts).subarray(0, bytes);
  };

  const read = (entry) => (entry.size < miniCutoff
    ? readMini(entry.start, entry.size)
    : gather(entry.start, entry.size, fat, size, at));
  return { entries, read };
}

/* ─────────────────────── giải nén MS-OVBA (LZ theo khối) ───────────────── */
function decompress(buf, start = 0) {
  if (buf[start] !== 0x01) return null;
  const out = [];
  let at = start + 1;
  while (at + 1 < buf.length) {
    const header = buf.readUInt16LE(at);
    at += 2;
    const len = (header & 0x0fff) + 3;
    const compressed = (header & 0x8000) !== 0;
    const end = Math.min(at + len - 2, buf.length);
    if (!compressed) { for (let i = at; i < end; i += 1) out.push(buf[i]); at = end; continue; }
    const chunkStart = out.length;
    while (at < end) {
      const flags = buf[at];
      at += 1;
      for (let bit = 0; bit < 8 && at < end; bit += 1) {
        if (!(flags & (1 << bit))) { out.push(buf[at]); at += 1; continue; }
        if (at + 1 >= buf.length) { at = end; break; }
        const token = buf.readUInt16LE(at);
        at += 2;
        const done = out.length - chunkStart;
        let bits = 4;
        while (bits < 12 && (1 << bits) < done) bits += 1;
        const lenMask = 0xffff >> bits;
        const length = (token & lenMask) + 3;
        const offset = ((token & (~lenMask & 0xffff)) >> (16 - bits)) + 1;
        const from = out.length - offset;
        if (from < 0) { at = end; break; }
        for (let i = 0; i < length; i += 1) out.push(out[from + i] ?? 0);
      }
    }
  }
  return Buffer.from(out);
}

/*
 * Stream `dir`: dãy bản ghi `id (2) + cỡ (4) + nội dung`. Cần ba thứ —
 * tên module, tên stream, và **vị trí nguồn** trong stream ấy.
 */
function readDir(bytes) {
  const out = [];
  let cur = null;
  /*
   * Bỏ qua hẳn phần REFERENCE ở đầu `dir`.
   *
   * Mấy bản ghi tham chiếu (0x002F, 0x0033, 0x000E…) có cấu trúc riêng, đi
   * tuần tự từ byte 0 là trật ngay — đo được: tới bản ghi thứ 14 thì cỡ đọc ra
   * 1.868.854.387 byte. Phần module bắt đầu sau PROJECTMODULES (0x000F, cỡ 2)
   * và PROJECTCOOKIE (0x0013, cỡ 2); từ đó trở đi các bản ghi đều đặn.
   */
  const moc = bytes.indexOf(Buffer.from([0x0f, 0x00, 0x02, 0x00, 0x00, 0x00]));
  let at = moc >= 0 ? moc + 8 : 0;
  if (moc >= 0 && bytes.readUInt16LE(at) === 0x0013) at += 8;
  while (at + 6 <= bytes.length) {
    const id = bytes.readUInt16LE(at);
    const size = bytes.readUInt32LE(at + 2);
    const body = bytes.subarray(at + 6, at + 6 + size);
    at += 6 + size;
    if (id === 0x0019) { cur = { name: body.toString('latin1'), stream: '', offset: 0 }; out.push(cur); }
    else if (id === 0x001a && cur) cur.stream = body.toString('latin1');
    else if (id === 0x0031 && cur && size >= 4) cur.offset = body.readUInt32LE(0);
  }
  return out.filter((m) => m.stream);
}

/* ────────────────────────────────── chạy ────────────────────────────────── */
const path = process.argv[2];
const list = process.argv.includes('--list');
const only = list ? null : process.argv[3];

const zip = await JSZip.loadAsync(readFileSync(path));
const binFile = zip.file('xl/vbaProject.bin');
if (!binFile) { console.log('BO QUA: file này không có macro'); process.exit(0); }
const { entries, read } = readCfb(Buffer.from(await binFile.async('nodebuffer')));

const dirEntry = entries.find((e) => e.type === 2 && e.name.toLowerCase() === 'dir');
if (!dirEntry) throw new Error('không thấy stream dir của vbaProject');
const modules = readDir(decompress(read(dirEntry)));
console.log(`${path.split(/[\\/]/).pop()} · ${modules.length} module\n`);

let tong = 0;
modules.forEach((module) => {
  const entry = entries.find((e) => e.type === 2 && e.name === module.stream);
  if (!entry) return;
  const source = decompress(read(entry), module.offset);
  if (!source) return;
  const body = source.toString('latin1').split(/\r?\n/)
    .filter((line) => !/^Attribute /.test(line))
    .join('\n').replace(/\n{3,}/g, '\n\n').trim();
  const dong = body ? body.split('\n').length : 0;
  tong += dong;
  if (list) { if (dong) console.log(`  ${module.name.padEnd(24)} ${String(dong).padStart(5)} dòng`); return; }
  if (!body || (only && !module.name.toLowerCase().includes(only.toLowerCase()))) return;
  console.log(`${'='.repeat(78)}\n===== ${module.name}  (${dong} dòng)\n${'='.repeat(78)}`);
  console.log(body);
});
if (list) console.log(`\ntổng ${tong} dòng mã`);
