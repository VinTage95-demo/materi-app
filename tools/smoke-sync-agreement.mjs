/*
 * Đồng bộ Tracking trên dự án **có vùng Hợp đồng** (1.3.26, user 15/10:
 * "syncs tracking thì bị đơ giao diện hầu như không load").
 *
 * `resolveTrackingUpdate` dựng ngăn mapping bằng một danh sách gõ tay bốn vùng
 * — thiếu hẳn `agreement`. Dự án nào có gán trường cho vùng Hợp đồng thì
 * `mapping.agreement[field] = …` ghi vào `undefined` và ném
 * "Cannot set properties of undefined (setting 'details')" ngay giữa lúc dựng
 * lại cấu hình; React gỡ cả cây, cửa sổ đen thui. Đo được trên dự án 8443
 * (Hợp đồng có 2 trường) — bấm Syncs là tắt app.
 *
 * Bài này chạy trên cấu hình thật của `data/`, nhưng **thêm vào** một vùng Hợp
 * đồng có trường, để lỗi nổ ở đây chứ không nổ trên máy anh Vinh.
 *
 *   node tools/smoke-sync-agreement.mjs
 */
import { existsSync, readFileSync } from 'node:fs';
import { installDom, arrayBufferOf } from './node-env.mjs';

installDom();
const xlsx = await import('../src/xlsx.js');
const up = await import('../src/trackingUpdate.js');
const { ZONES, zoneFields } = await import('../src/tracking.js');

let pass = 0;
let fail = 0;
const check = (name, got, want) => {
  const a = JSON.stringify(got);
  const b = JSON.stringify(want);
  if (a === b) { pass += 1; return; }
  fail += 1;
  console.log(`SAI  ${name}  got=${a} want=${b}`);
};

/* Store cua app va file Tracking deu khong nam trong git (xem .gitignore):
   bai nay chi chay duoc o noi co du lieu lam viec that. */
const STORE = 'data/timat-projects.json';
if (!existsSync(STORE)) { console.log('BO QUA: không thấy store trong data/'); process.exit(0); }
const store = JSON.parse(readFileSync(STORE, 'utf8'));
const project = (store.projects || store).find((p) => p.extract?.mapping && p.sources?.tracking?.[0]?.storedName);
if (!project) {
  console.log('BO QUA: data/ chưa có dự án nào đủ Tracking + cấu hình');
  process.exit(0);
}
const name = project.sources.tracking[0].storedName;
const TRACKING = `data/uploads/${project.id}/tracking/${name}`;
if (!existsSync(TRACKING)) { console.log('BO QUA: không thấy file Tracking trong data/uploads/'); process.exit(0); }
const bytes = readFileSync(TRACKING);
const read = () => xlsx.readWorkbook(arrayBufferOf(Buffer.from(bytes)), name, { lazyImages: true });

/*
 * Dựng lại đúng hình của 8443: cắt một cột cuối vùng Đề bài sang vùng Hợp đồng
 * và gán cho nó hai trường. `agreement.details` phải là trường đầu — đó chính
 * là cái tên trong câu báo lỗi.
 */
const base = structuredClone(project.extract);
const zones = base.zones || {};
const agreementStart = zones.proposalStart - 1;
if (agreementStart <= zones.commonEnd) {
  console.log('BO QUA: vùng Đề bài của dự án này hẹp quá, không chừa được chỗ cho Hợp đồng');
  process.exit(0);
}
/*
 * Bỏ `detailsValues`: gán nó là bật chế độ ghép nhãn–giá trị, lúc ấy
 * `agreement.details` là chữ **dựng ra** chứ không phải ô gốc, nên sửa ô gốc
 * không hiện diff — đó là đặc tính của bài, không phải lỗi của sản phẩm.
 */
const agreementFields = (zoneFields.agreement || [])
  .map((f) => f.key).filter((key) => key !== 'detailsValues').slice(0, 2);
check('vùng Hợp đồng có trường và trường đầu là details', agreementFields[0], 'details');

base.zones = { ...base.zones, agreementStart };
base.mapping = {
  ...base.mapping,
  agreement: Object.fromEntries(agreementFields.map((key, i) => [key, agreementStart + i])),
};

/* ------------------------------------- 1. nạp lại chính file ấy: không được ném */
const plan = up.planTrackingUpdate({
  oldWorkbook: await read(), newWorkbook: await read(), newName: name, extract: base,
});

let res = null;
let threw = '';
try { res = up.resolveTrackingUpdate(plan); } catch (error) { threw = error.message; }
check('đồng bộ dự án có vùng Hợp đồng không ném lỗi', threw, '');
if (!res) {
  console.log(`${pass}/${pass + fail} dat`);
  process.exit(1);
}

/* --------------------------------------------- 2. vùng Hợp đồng còn nguyên sau đồng bộ */
check('ranh giới vùng Hợp đồng được giữ', res.extract.zones.agreementStart, agreementStart);
check('hai trường của vùng Hợp đồng vẫn trỏ đúng cột', res.extract.mapping.agreement, base.mapping.agreement);
check('mọi vùng của ZONES đều có ngăn trong mapping',
  ZONES.every((zone) => res.extract.mapping[zone.key] !== undefined), true);
check('cùng file nạp lại thì không mã nào đổi',
  [res.report.records.changed.length, res.report.records.arrived.length, res.report.records.gone.length], [0, 0, 0]);

/* ----------------------------- 3. đổi chữ trong cột Hợp đồng phải hiện ở bảng xem trước */
const col = base.mapping.agreement.details;
const sheet = (await read()).sheets.find((s) => s.name === base.sheet) || (await read()).sheets[0];
const rows = sheet.rows.map((row) => row.slice());
let hang = -1;
for (let r = (base.headerRow ?? 0) + 1; r < rows.length; r += 1) {
  if (String(rows[r]?.[base.mapping.common?.code] ?? '').trim()) { hang = r; break; }
}
check('tìm được một dòng vật liệu để sửa', hang > 0, true);
rows[hang][col] = 'CHỮ MỚI CỦA VÙNG HỢP ĐỒNG';
const moi = { ...(await read()) };
moi.sheets = moi.sheets.map((s) => (s === sheet || s.name === sheet.name ? { ...s, rows } : s));

const plan2 = up.planTrackingUpdate({ oldWorkbook: await read(), newWorkbook: moi, newName: name, extract: base });
const res2 = up.resolveTrackingUpdate(plan2);
const doi = res2.report.records.changed.flatMap((c) => c.diffs.map((d) => d.path));
check('chữ đổi ở cột Hợp đồng được nêu tên trong bảng xem trước',
  doi.includes('agreement.details'), true);

console.log(`${pass}/${pass + fail} dat`);
if (fail) process.exit(1);
