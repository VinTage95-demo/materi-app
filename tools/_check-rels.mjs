// Mọi Relationship trong gói có trỏ tới phần có thật không; phần nào không ai trỏ tới.
import { readFileSync } from 'node:fs';
import JSZip from 'jszip';

const zip = await JSZip.loadAsync(readFileSync(process.argv[2]));
const names = new Set(Object.keys(zip.files).filter((n) => !zip.files[n].dir));
const relsFiles = [...names].filter((n) => n.endsWith('.rels'));
const resolve = (base, target) => {
  const dir = base.replace(/_rels\/[^/]+$/, '');
  const parts = (dir + target).split('/');
  const out = [];
  parts.forEach((p) => { if (p === '..') out.pop(); else if (p !== '.' && p !== '') out.push(p); });
  return out.join('/');
};
const referenced = new Set(['[Content_Types].xml']);
let missing = 0;
for (const rf of relsFiles) {
  const xml = await zip.file(rf).async('string');
  [...xml.matchAll(/Target="([^"]+)"([^>]*)/g)].forEach(([, target, rest]) => {
    if (/TargetMode="External"/.test(rest) || /^https?:/.test(target)) return;
    const full = resolve(rf, target);
    referenced.add(full);
    if (!names.has(full)) { missing += 1; console.log('THIEU', rf, '->', target, '=>', full); }
  });
  referenced.add(rf);
}
const orphan = [...names].filter((n) => !referenced.has(n) && !n.endsWith('.rels') && n !== '[Content_Types].xml');
console.log(`rels ${relsFiles.length} · thieu ${missing} · phan khong ai tro toi ${orphan.length}`);
if (orphan.length) console.log(' - ' + orphan.slice(0, 12).join('\n - '));
