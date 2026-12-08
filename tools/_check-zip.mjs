// Đọc thẳng central directory của .xlsx: có mục trùng tên không, có dùng zip64 không.
import { readFileSync } from 'node:fs';

const buf = readFileSync(process.argv[2]);
const eocdAt = (() => { for (let i = buf.length - 22; i >= 0; i -= 1) if (buf.readUInt32LE(i) === 0x06054b50) return i; return -1; })();
if (eocdAt < 0) { console.log('khong thay EOCD'); process.exit(1); }
let total = buf.readUInt16LE(eocdAt + 10);
let cdSize = buf.readUInt32LE(eocdAt + 12);
let cdAt = buf.readUInt32LE(eocdAt + 16);
const z64 = total === 0xffff || cdAt === 0xffffffff || buf.indexOf(Buffer.from([0x50, 0x4b, 0x06, 0x06])) >= 0;
if (z64) {
  const locAt = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x06, 0x07]));
  if (locAt >= 0) {
    const e64 = Number(buf.readBigUInt64LE(locAt + 8));
    total = Number(buf.readBigUInt64LE(e64 + 32));
    cdSize = Number(buf.readBigUInt64LE(e64 + 40));
    cdAt = Number(buf.readBigUInt64LE(e64 + 48));
  }
}
const names = [];
let at = cdAt;
for (let i = 0; i < total; i += 1) {
  if (buf.readUInt32LE(at) !== 0x02014b50) break;
  const nameLen = buf.readUInt16LE(at + 28);
  const extraLen = buf.readUInt16LE(at + 30);
  const commentLen = buf.readUInt16LE(at + 32);
  const method = buf.readUInt16LE(at + 10);
  const flags = buf.readUInt16LE(at + 8);
  names.push({ name: buf.toString('utf8', at + 46, at + 46 + nameLen), method, flags });
  at += 46 + nameLen + extraLen + commentLen;
}
const seen = new Map();
names.forEach((e) => seen.set(e.name, (seen.get(e.name) || 0) + 1));
const dup = [...seen].filter(([, n]) => n > 1);
const methods = {};
names.forEach((e) => { methods[e.method] = (methods[e.method] || 0) + 1; });
console.log('muc trong zip', names.length, '| ten khac nhau', seen.size, '| zip64:', !!z64, '| phuong phap nen', JSON.stringify(methods));
console.log(dup.length ? `TRUNG TEN (${dup.length}): ${dup.slice(0, 10).map(([n, c]) => `${n} ×${c}`).join(', ')}` : 'khong trung ten');
const flagged = names.filter((e) => e.flags & 0x08);
if (flagged.length) console.log('muc dung data descriptor:', flagged.length);
