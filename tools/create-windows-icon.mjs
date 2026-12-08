import fs from 'node:fs';
import path from 'node:path';

const size = 256;
const headerSize = 40;
const xorSize = size * size * 4;
const andStride = Math.ceil(size / 32) * 4;
const andSize = andStride * size;
const dibSize = headerSize + xorSize + andSize;
const icoSize = 6 + 16 + dibSize;
const out = Buffer.alloc(icoSize);

let offset = 0;
out.writeUInt16LE(0, offset); offset += 2;
out.writeUInt16LE(1, offset); offset += 2;
out.writeUInt16LE(1, offset); offset += 2;
out.writeUInt8(0, offset); offset += 1;
out.writeUInt8(0, offset); offset += 1;
out.writeUInt8(0, offset); offset += 1;
out.writeUInt8(0, offset); offset += 1;
out.writeUInt16LE(1, offset); offset += 2;
out.writeUInt16LE(32, offset); offset += 2;
out.writeUInt32LE(dibSize, offset); offset += 4;
out.writeUInt32LE(22, offset); offset += 4;

const dib = 22;
out.writeUInt32LE(headerSize, dib);
out.writeInt32LE(size, dib + 4);
out.writeInt32LE(size * 2, dib + 8);
out.writeUInt16LE(1, dib + 12);
out.writeUInt16LE(32, dib + 14);
out.writeUInt32LE(0, dib + 16);
out.writeUInt32LE(xorSize + andSize, dib + 20);

function roundedRectMask(x, y, w, h, r) {
  const dx = x < r ? r - x : x >= w - r ? x - (w - r - 1) : 0;
  const dy = y < r ? r - y : y >= h - r ? y - (h - r - 1) : 0;
  return dx * dx + dy * dy <= r * r;
}

function inCircle(x, y, cx, cy, r) {
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= r * r;
}

function colorAt(x, y) {
  const bg = roundedRectMask(x, y, size, size, 46);
  if (!bg) return [0, 0, 0, 0];

  let color = [31, 27, 24, 255];
  if (inCircle(x, y, 128, 128, 91)) color = [200, 95, 32, 255];

  const inT = (x >= 70 && x <= 185 && y >= 73 && y <= 101)
    || (x >= 112 && x <= 143 && y >= 73 && y <= 186);
  const inM = (x >= 65 && x <= 83 && y >= 140 && y <= 188)
    || (x >= 92 && x <= 110 && y >= 140 && y <= 188)
    || (x >= 119 && x <= 137 && y >= 140 && y <= 188)
    || (x >= 146 && x <= 164 && y >= 140 && y <= 188);
  const inUnderline = x >= 56 && x <= 195 && y >= 205 && y <= 220;
  if (inT || inM || inUnderline) color = [255, 244, 232, 255];

  return color;
}

for (let y = 0; y < size; y += 1) {
  const sourceY = size - 1 - y;
  for (let x = 0; x < size; x += 1) {
    const [r, g, b, a] = colorAt(x, sourceY);
    const p = dib + headerSize + ((y * size + x) * 4);
    out[p] = b;
    out[p + 1] = g;
    out[p + 2] = r;
    out[p + 3] = a;
  }
}

const target = path.resolve(process.cwd(), 'build-assets', 'timat.ico');
fs.mkdirSync(path.dirname(target), { recursive: true });
fs.writeFileSync(target, out);
console.log(target);
