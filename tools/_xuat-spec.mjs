/*
 * Xuất trọn một file SPEC từ TRACKING, bằng Ti-MAT, không qua Excel.
 *
 *   node tools/_xuat-spec.mjs [tracking.xlsm] [SPEC_TEMPLATE.xlsx] [ra.xlsx]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { installDom, arrayBufferOf } from './node-env.mjs';
import { readSpecTemplate } from '../src/specTemplate.js';
import { readTrackingShape, buildSpecPlan, revisionOf } from '../src/specPlan.js';
import { writeSpecWorkbook } from '../src/specWrite.js';

installDom();
globalThis.createImageBitmap = globalThis.createImageBitmap || (async (blob) => {
  const b = new Uint8Array(await blob.arrayBuffer());
  const u16 = (i) => (b[i] << 8) | b[i + 1];
  if (b[0] === 0x89 && b[1] === 0x50) {
    const u32 = (i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
    return { width: u32(16), height: u32(20), close() {} };
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    for (let i = 2; i < b.length - 9;) {
      if (b[i] !== 0xff) { i += 1; continue; }
      const m = b[i + 1];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { width: u16(i + 7), height: u16(i + 5), close() {} };
      i += 2 + u16(i + 2);
    }
  }
  return { width: 800, height: 600, close() {} };
});

const NGUON = process.argv[2] || 'C:/Users/Admin/OneDrive/Desktop/SPEC/8205_CCTM1.xlsm';
const MAU = process.argv[3] || 'C:/Users/Admin/OneDrive/Desktop/SPEC/MASTER TRACKING - VLHT/SPEC_TEMPLATE.xlsx';
const RA = process.argv[4] || 'ra.xlsx';

const x = await import('../src/xlsx.js');
const t0 = Date.now();
const nguonBuf = arrayBufferOf(readFileSync(NGUON));
const mauBuf = arrayBufferOf(readFileSync(MAU));
const nguon = await x.readWorkbook(nguonBuf, NGUON.split(/[\\/]/).pop(), { lazyImages: true });
const mau = await x.readWorkbook(mauBuf, 'mau.xlsx', { lazyImages: true });
const tracking = nguon.sheets.find((s) => /^tracking$/i.test(s.name));
const tpl = readSpecTemplate(mau.sheets);
const shape = readTrackingShape(tracking);
console.log(`đọc xong ${((Date.now() - t0) / 1000).toFixed(1)}s · TRACKING ${tracking.rows.length} dòng, ${tracking.images.length} hình`);

const hom = new Date();
const yymmdd = `${String(hom.getFullYear()).slice(2)}${String(hom.getMonth() + 1).padStart(2, '0')}${String(hom.getDate()).padStart(2, '0')}`;
const plan = buildSpecPlan({
  sheet: tracking,
  template: tpl,
  shape,
  kieu: process.env.KIEU || null,
  blockHeight: Number(process.env.CAO) || null,
  project: {
    id: String(tracking.rows[6]?.[0] ?? ''),
    name: String(tracking.rows[6]?.[1] ?? ''),
    issued: yymmdd,
    revision: revisionOf(tracking.rows[7]?.[5]),
  },
});
console.log(`bộ ${plan.kieu.toUpperCase()} (${plan.kieuFrom})${plan.slotsBo.length ? ` · bỏ chỗ: ${plan.slotsBo.join(", ")}` : ""}`);
console.log(`kế hoạch: ${plan.groups.length} nhóm · ${plan.items} vật liệu · khối cao ${plan.blockHeight} (${plan.heightFrom})`);

const anhTheoO = new Map(tracking.images.map((i) => [`${i.row}.${i.col}`, i]));
const t1 = Date.now();
const { buffer, report } = await writeSpecWorkbook(mauBuf, {
  plan,
  template: tpl,
  imageAt: (row, col) => anhTheoO.get(`${row}.${col}`) || null,
  onProgress: (done, total) => { if (done % 25 === 0) console.log(`  … ${done}/${total} vật liệu`); },
});
writeFileSync(RA, Buffer.from(buffer));

console.log(`\nghi xong ${((Date.now() - t1) / 1000).toFixed(1)}s → ${RA} · ${(buffer.byteLength / 1048576).toFixed(1)} MB`);
console.log(`  ${report.sheets} sheet nhóm · ${report.items} vật liệu · ${report.cells} ô · ${report.cleared} ô xoá`);
console.log(`  ${report.imagesFloat} hình nổi · ${report.imagesInCell} hình trong ô · ${(report.imageBytes / 1048576).toFixed(1)} MB byte ảnh`);
console.log(`  dòng bị ẩn trong khối (lệch so với đầu khối): ${report.hiddenRows.join(', ')}`);
console.log(`  liên kết treo đã dọn: ${report.deadRels} · lỗi cấu trúc còn lại: ${report.problems.length}`);
if (report.skipped.length) console.log(`  bỏ qua ${report.skipped.length} dòng: ${report.skipped.slice(0, 5).map((s) => s.code).join(', ')}`);
