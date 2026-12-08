// Đo riêng khâu nén của bản xuất: ảnh PNG có đáng nén lại không.
import { readFileSync } from 'node:fs';
import JSZip from 'jszip';

const buf = readFileSync(process.argv[2]);
const zip = await JSZip.loadAsync(buf);
const names = Object.keys(zip.files).filter((n) => !zip.files[n].dir);
const media = names.filter((n) => n.startsWith('xl/media/'));

const parts = [];
for (const name of names) parts.push([name, await zip.file(name).async('uint8array')]);
const mediaBytes = parts.filter(([n]) => n.startsWith('xl/media/')).reduce((s, [, d]) => s + d.length, 0);
const xmlBytes = parts.filter(([n]) => !n.startsWith('xl/media/')).reduce((s, [, d]) => s + d.length, 0);
console.log(`${names.length} phần · ảnh ${media.length} (${(mediaBytes / 1048576).toFixed(1)} MB) · phần còn lại ${(xmlBytes / 1048576).toFixed(1)} MB`);

const run = async (label, mediaCompression) => {
  const out = new JSZip();
  parts.forEach(([name, data]) => out.file(name, data, {
    createFolders: false,
    compression: name.startsWith('xl/media/') ? mediaCompression : 'DEFLATE',
  }));
  const start = process.hrtime.bigint();
  const blob = await out.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  const took = Number(process.hrtime.bigint() - start) / 1e6;
  console.log(`${String(Math.round(took)).padStart(6)} ms  ${label}  → ${(blob.length / 1048576).toFixed(1)} MB`);
  return { took, size: blob.length };
};

const deflate = await run('nén cả ảnh (như hiện nay)', 'DEFLATE');
const store = await run('ảnh giữ nguyên, chỉ nén phần XML', 'STORE');
console.log(`\nnhanh hơn ${(deflate.took / store.took).toFixed(1)} lần · file lớn hơn ${((store.size - deflate.size) / 1048576).toFixed(1)} MB (${Math.round(((store.size - deflate.size) / deflate.size) * 100)}%)`);
