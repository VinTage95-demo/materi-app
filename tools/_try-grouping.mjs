// Thử phân nhóm lại Tracking RFA bằng đúng thao tác của bảng "Phân nhóm cột", rồi xem bản ghi ra gì.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { installDom, arrayBufferOf } from './node-env.mjs';

installDom();
globalThis.createImageBitmap = globalThis.createImageBitmap || (async () => ({ width: 1, height: 1, close() {} }));
const src = (p) => import(pathToFileURL(`${process.cwd()}/src/${p}`).href);
const x = await src('xlsx.js');
const t = await src('tracking.js');

const W = `${process.env.APPDATA}/Ti-MAT/workspace/data`;
const projects = JSON.parse(readFileSync(`${W}/timat-projects.json`, 'utf8')).projects || [];
const project = projects.find((p) => /RNSVN/i.test(p.sources?.tracking?.[0]?.name || ''));
if (!project) { console.log('BO QUA: khong thay du an RNSVN'); process.exit(0); }
const e = project.extract;
const source = project.sources.tracking[0];
const book = await x.readWorkbook(arrayBufferOf(readFileSync(`${W}/uploads/${project.id}/tracking/${source.storedName}`)), source.name, { lazyImages: true });
const sheet = book.sheets.find((s) => s.name === e.sheet);
const headerRow = e.headerRow ?? 0;
const columns = x.sheetColumns(sheet.rows, headerRow, sheet.images);

const show = (label, mapping, pinned = []) => {
  const records = t.buildRecords(x.dataRows(sheet.rows, headerRow), mapping, new Map(), { fields: [], mapping: {} });
  const withCode = records.filter((r) => /[A-Z]{1,3}-[A-Z]{1,3}-\d/i.test(r.code || ''));
  const withProposal = records.filter((r) => String(r.proposal?.details || '').trim() || String(r.proposal?.manufacturer || '').trim());
  console.log(`\n=== ${label} ===`);
  console.log(`${records.length} ban ghi · ${withCode.length} co ma dung dang · ${withProposal.length} co noi dung de trinh`);
  const sample = withCode[0] || records[0];
  if (sample) {
    console.log('vi du:', JSON.stringify({
      code: sample.code,
      location: sample.location,
      contract: { details: String(sample.contract?.details || '').slice(0, 60), manufacturer: sample.contract?.manufacturer },
      proposal: { details: String(sample.proposal?.details || '').slice(0, 60), manufacturer: sample.proposal?.manufacturer },
      review: sample.review,
    }, null, 1));
  }
  const issues = t.reviewGrouping({ columns, zones: e.zones, mapping, pinned, rows: sheet.rows, headerRow });
  console.log(`soat: ${issues.length} diem`, issues.map((i) => i.id).join(', ') || '(sach)');
};

show('NHU HIEN NAY', e.mapping, e.mappingPinned || []);

/* Thao tác người dùng sẽ làm trong bảng Phân nhóm cột: gán rồi ghim. */
const pinned = ['common.code', 'common.location', 'contract.details', 'contract.detailsValues', 'contract.manufacturer',
  'proposal.details', 'proposal.detailsValues', 'proposal.manufacturer', 'proposal.image'];
const fixed = {
  common: { code: 2, location: 3, no: 0 },
  contract: { details: 5, detailsValues: 6, manufacturer: 7, imageRef: 4 },
  agreement: {},
  proposal: { details: 8, detailsValues: 9, manufacturer: 11, image: 13 },
  review: { leadtime: 29, origin: 28 },
};
show('SAU KHI PHAN NHOM LAI', fixed, pinned);

/* Ghim rồi thì đoán lại kiểu gì cũng giữ nguyên. */
const again = t.guessZoneMapping(columns, e.zones, sheet.rows, headerRow, { mapping: fixed, pinned });
console.log('\ndoan lai sau khi ghim:', JSON.stringify({ common: again.common, proposal: again.proposal }));
