// Ảnh trong file xuất: định dạng, dung lượng, liên kết của ảnh-trong-ô (rich value).
import { readFileSync } from 'node:fs';
import JSZip from 'jszip';

const zip = await JSZip.loadAsync(readFileSync(process.argv[2]));
const names = Object.keys(zip.files);
const read = async (p) => (zip.file(p) ? zip.file(p).async('string') : '');
const media = names.filter((n) => n.startsWith('xl/media/'));
const kinds = {};
const small = [];
let bytes = 0;
for (const p of media) {
  const buf = await zip.file(p).async('uint8array');
  bytes += buf.length;
  const sig = buf[0] === 0x89 && buf[1] === 0x50 ? 'png'
    : buf[0] === 0xff && buf[1] === 0xd8 ? 'jpg'
      : buf[0] === 0x47 && buf[1] === 0x49 ? 'gif'
        : buf[0] === 0x42 && buf[1] === 0x4d ? 'bmp'
          : buf[0] === 0x01 && buf[1] === 0x00 ? 'emf'
            : buf[0] === 0xd7 && buf[1] === 0xcd ? 'wmf' : `khac(${buf[0]},${buf[1]})`;
  const ext = p.split('.').pop().toLowerCase();
  const key = `${ext}/${sig}`;
  kinds[key] = (kinds[key] || 0) + 1;
  if (buf.length < 100) small.push(`${p} ${buf.length}B`);
}
console.log('media', media.length, `${Math.round(bytes / 1048576)}MB`, JSON.stringify(kinds));
if (small.length) console.log('anh qua nho:', small.join(', '));

const rels = await read('xl/richData/_rels/richValueRel.xml.rels');
const targets = [...rels.matchAll(/Id="([^"]+)"[^>]*Target="([^"]+)"/g)].map(([, id, t]) => [id, t.replace(/^\.\.\//, 'xl/')]);
const missing = targets.filter(([, t]) => !names.includes(t));
const rel = await read('xl/richData/richValueRel.xml');
const relIds = [...rel.matchAll(/r:id="([^"]+)"/g)].map((m) => m[1]);
const unknown = relIds.filter((id) => !targets.some(([tid]) => tid === id));
console.log('rich rels', targets.length, '| thieu file:', missing.length, '| rel id la:', unknown.length);
/* Ảnh dùng cho ảnh-trong-ô: mỗi rel phải trỏ tới media có thật và là png/jpeg. */
for (const [, t] of targets.slice(0, 500)) {
  if (!names.includes(t)) continue;
  const buf = await zip.file(t).async('uint8array');
  const okSig = (buf[0] === 0x89 && buf[1] === 0x50) || (buf[0] === 0xff && buf[1] === 0xd8);
  if (!okSig) console.log('anh trong o khong phai png/jpg:', t, buf[0], buf[1]);
}
const ct = await read('[Content_Types].xml');
const exts = [...new Set(media.map((m) => m.split('.').pop().toLowerCase()))];
exts.forEach((e) => { if (!new RegExp(`Extension="${e}"`, 'i').test(ct)) console.log('[Content_Types] thieu Default cho duoi', e); });
