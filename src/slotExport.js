import JSZip from 'jszip';
import {
  escapeXml, lastUsedRowInSheet, readTemplatePrintArea, printAreaDefinedNames, replaceDefinedNames,
  safeSheetName, resolvePart, PART_OPTIONS, writeCell,
} from './matExport.js';
import { warnStyles, styleOf, setStyle } from './xlsxStyles.js';
import { checkWorkbookZip, dropDeadRels } from './xlsxCheck.js';
import { evaluateSlot, recipeFor, specRowsFor, recordLabel } from './slotForm.js';

/*
 * Xuất form ô vàng (RFA): mỗi mã một sheet, nhân bản từ sheet đầu tiên của
 * form master.
 *
 * Form master là luật: định dạng, logo trong ô, khổ in, ô tích — tất cả giữ y
 * nguyên từng byte, vì sheet mới chỉ là bản chép XML của sheet mẫu. Ti-MAT chỉ
 * ghi vào **ô vàng**, và chỉ ghi chữ: kiểu ô (nền vàng, viền, cỡ chữ) giữ lại.
 *
 * Ô do dự (tách theo mẫu, lệch spec, spec trùng mã, ô mã không chuẩn) vẫn được
 * điền nhưng **chữ đỏ đậm 9C0006** trên nền của master — quyết định 12/09:
 * không tự chọn, tô màu để người đệ trình nhìn ra. Ô người dùng tự điền và ô
 * không có công thức thì để nguyên như master.
 */


const attr = (tag, name) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? null;
const relsOf = (xml) => [...String(xml || '').matchAll(/<Relationship\b[^>]*>/g)].map((m) => ({
  id: attr(m[0], 'Id'), type: attr(m[0], 'Type') || '', target: attr(m[0], 'Target') || '', mode: attr(m[0], 'TargetMode'),
}));
const relXml = (rel) => `<Relationship Id="${rel.id}" Type="${rel.type}" Target="${escapeXml(rel.target)}"${rel.mode ? ` TargetMode="${rel.mode}"` : ''}/>`;
const RELS_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">';


/**
 * @param {ArrayBuffer} templateBuffer form master (.xlsx)
 * @param {object} options
 * @param {Array} options.records   bản ghi, mỗi mã một bản
 * @param {object} options.layout   kết quả `readSlotLayout`
 * @param {object} options.recipes  công thức đã lưu theo ô (`slot.id` → công thức)
 * @param {object} options.specByCode mã → các hàng spec gốc (đối chiếu, không xuất ảnh)
 */
export async function buildSlotWorkbook(templateBuffer, { records, layout, recipes = {}, specByCode = {}, onProgress } = {}) {
  if (!records?.length) throw new Error('Chưa có vật liệu nào để xuất.');
  if (!layout?.slots?.length) throw new Error('Form master không có ô vàng nào — tô vàng những ô nhận giá trị rồi nạp lại.');
  const zip = await JSZip.loadAsync(templateBuffer);
  if (!zip.file('xl/workbook.xml')) throw new Error('Form không phải file .xlsx hợp lệ.');
  let workbookXml = await zip.file('xl/workbook.xml').async('string');
  const relsPath = 'xl/_rels/workbook.xml.rels';
  let relsXml = await zip.file(relsPath).async('string');

  const firstSheet = /<sheet\b[^>]*>/.exec(/<sheets>([\s\S]*?)<\/sheets>/.exec(workbookXml)?.[1] || '')?.[0];
  if (!firstSheet) throw new Error('Form không có sheet nào.');
  const templateRel = relsOf(relsXml).find((rel) => rel.id === attr(firstSheet, 'r:id'));
  const templateSheetPath = resolvePart('xl/workbook.xml', templateRel.target);
  const templateSheetXml = await zip.file(templateSheetPath).async('string');
  const templateRelsPath = templateSheetPath.replace(/([^/]+)$/, '_rels/$1.rels');
  const templateRels = zip.file(templateRelsPath) ? relsOf(await zip.file(templateRelsPath).async('string')) : [];
  const printArea = readTemplatePrintArea(workbookXml, 0);

  /* Phần đi kèm sheet mẫu: đọc một lần, chép cho từng sheet. */
  const parts = [];
  for (const rel of templateRels) {
    if (rel.mode === 'External') { parts.push({ rel, shared: true }); continue; }
    const path = resolvePart(templateSheetPath, rel.target);
    const kind = rel.type.split('/').pop();
    const file = zip.file(path);
    if (!file || !['drawing', 'printerSettings', 'table'].includes(kind)) { parts.push({ rel, shared: true }); continue; }
    const bytes = kind === 'printerSettings' ? await file.async('arraybuffer') : await file.async('string');
    const relsFile = zip.file(path.replace(/([^/]+)$/, '_rels/$1.rels'));
    parts.push({ rel, kind, path, bytes, rels: relsFile ? await relsFile.async('string') : null });
  }

  let stylesXml = zip.file('xl/styles.xml') ? await zip.file('xl/styles.xml').async('string') : '';
  const styles = warnStyles(stylesXml);
  let contentTypes = await zip.file('[Content_Types].xml').async('string');
  const taken = new Set();
  const sheetEntries = [];
  const warnings = [];
  const tally = {};
  let tableSeed = 300;

  for (let index = 0; index < records.length; index += 1) {
    const record = records[index];
    const ordinal = index + 1;
    /* Ô 7 mã không tách → sheet "CR-PT-01 +6"; ô Mã vật liệu trong sheet ghi đủ 7 mã. */
    const name = safeSheetName(recordLabel(record), taken);
    const sheetPath = `xl/worksheets/timat${ordinal}.xml`;
    let xml = index ? templateSheetXml.replace(/\stabSelected="1"/g, '') : templateSheetXml;
    const specRows = specRowsFor(record, specByCode);

    for (const slot of layout.slots) {
      const ev = evaluateSlot(slot, recipeFor(slot, recipes), record, specRows);
      tally[slot.cell] = tally[slot.cell] || { title: slot.title, khop: 0, canhbao: 0, nguoidung: 0, thieu: 0, trong: 0 };
      tally[slot.cell][ev.status] += 1;
      /* Ô người dùng tự điền và ô không công thức: giữ nguyên như master. */
      if (ev.status === 'nguoidung' || ev.status === 'trong') continue;
      xml = writeCell(xml, slot.cell, ev.text);
      if (ev.status === 'canhbao' && styles.ok) {
        xml = setStyle(xml, slot.cell, styles.warnOf(styleOf(xml, slot.cell)));
        warnings.push({ code: record.code, sheet: name, cell: slot.cell, title: slot.title, text: ev.text, reasons: ev.reasons });
      }
    }

    const sheetRels = [];
    for (const part of parts) {
      if (part.shared) { sheetRels.push(part.rel); continue; }
      const ext = part.path.split('.').pop();
      const dir = part.path.slice(0, part.path.lastIndexOf('/'));
      const target = `${dir}/timat${ordinal}.${ext}`;
      let bytes = part.bytes;
      if (part.kind === 'table') {
        tableSeed += 1;
        bytes = bytes.replace(/\sid="\d+"/, ` id="${tableSeed}"`)
          .replace(/\sname="[^"]*"/, ` name="TiMatRfa${tableSeed}"`)
          .replace(/\sdisplayName="[^"]*"/, ` displayName="TiMatRfa${tableSeed}"`);
      }
      zip.file(target, bytes, PART_OPTIONS);
      if (part.rels) zip.file(target.replace(/([^/]+)$/, '_rels/$1.rels'), part.rels, PART_OPTIONS);
      const override = new RegExp(`<Override PartName="/${part.path}" ContentType="([^"]+)"`).exec(contentTypes)?.[1];
      if (override) contentTypes = contentTypes.replace('</Types>', `<Override PartName="/${target}" ContentType="${override}"/></Types>`);
      sheetRels.push({ ...part.rel, target: `../${target.replace(/^xl\//, '')}` });
    }
    zip.file(sheetPath, xml, PART_OPTIONS);
    if (sheetRels.length) zip.file(sheetPath.replace(/([^/]+)$/, '_rels/$1.rels'), `${RELS_HEAD}${sheetRels.map(relXml).join('')}</Relationships>`, PART_OPTIONS);
    contentTypes = contentTypes.replace('</Types>', `<Override PartName="/${sheetPath}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`);
    sheetEntries.push({ name, relId: `rIdTiMatRfa${ordinal}`, path: sheetPath, printLastRow: lastUsedRowInSheet(xml), code: record.code });
    onProgress?.(ordinal, records.length);
  }

  relsXml = relsXml
    .replace(new RegExp(`<Relationship\\b[^>]*Id="${templateRel.id}"[^>]*/>`), '')
    .replace('</Relationships>', `${sheetEntries.map((e) => `<Relationship Id="${e.relId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="${e.path.replace('xl/', '')}"/>`).join('')}</Relationships>`)
    .replace(/<Relationship\b[^>]*calcChain[^>]*\/>/, '');
  zip.file(relsPath, relsXml, PART_OPTIONS);

  const sheetsXml = sheetEntries.map((e, i) => `<sheet name="${escapeXml(e.name)}" sheetId="${i + 1}" r:id="${e.relId}"/>`).join('');
  workbookXml = workbookXml.replace(/<sheets>[\s\S]*?<\/sheets>/, `<sheets>${sheetsXml}</sheets>`);
  workbookXml = replaceDefinedNames(workbookXml, printAreaDefinedNames(sheetEntries, printArea));
  zip.file('xl/workbook.xml', workbookXml, PART_OPTIONS);
  if (stylesXml) zip.file('xl/styles.xml', styles.apply(stylesXml), PART_OPTIONS);

  zip.remove(templateSheetPath);
  if (zip.file(templateRelsPath)) zip.remove(templateRelsPath);
  parts.filter((p) => !p.shared).forEach((p) => {
    zip.remove(p.path);
    if (p.rels) zip.remove(p.path.replace(/([^/]+)$/, '_rels/$1.rels'));
    contentTypes = contentTypes.replace(new RegExp(`<Override PartName="/${p.path}"[^>]*/>`), '');
  });
  zip.remove('xl/calcChain.xml');
  contentTypes = contentTypes
    .replace(new RegExp(`<Override PartName="/${templateSheetPath}"[^>]*/>`), '')
    .replace(/<Override PartName="\/xl\/calcChain\.xml"[^>]*\/>/, '');
  zip.file('[Content_Types].xml', contentTypes, PART_OPTIONS);

  /* Cùng lưới an toàn với bộ xuất MAT (1.3.4). */
  const deadRels = await dropDeadRels(zip);
  const problems = await checkWorkbookZip(zip);

  const blob = await zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    compression: 'DEFLATE',
  });
  return {
    blob,
    problems,
    deadRels,
    sheetCount: sheetEntries.length,
    sheetNames: sheetEntries.map((e) => e.name),
    warnings,
    warnSheets: new Set(warnings.map((w) => w.sheet)).size,
    tally,
  };
}
