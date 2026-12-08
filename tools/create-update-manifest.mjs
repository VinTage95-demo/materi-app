import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const releaseDir = path.resolve(process.argv[2] || path.join(root, 'release'));
const version = packageJson.version;

function findInstaller() {
  if (!fs.existsSync(releaseDir)) throw new Error('Thu muc release chua ton tai.');
  const candidates = fs.readdirSync(releaseDir)
    .filter((name) => name.toLowerCase().endsWith('.exe'))
    /* electron-builder chuẩn hoá semver: "2.0.01" → "Ti-MAT Setup 2.0.1.exe". */
    .filter((name) => [version, version.split('.').map((n) => String(Number.parseInt(n, 10) || 0)).join('.')]
      .some((v) => name.endsWith(` ${v}.exe`) || name.includes(`-${v}-`)))
    .sort();
  if (!candidates.length) throw new Error(`Khong tim thay installer .exe cho version ${version}.`);
  return candidates[0];
}

async function sha256(file) {
  const hash = crypto.createHash('sha256');
  const stream = fs.createReadStream(file);
  for await (const chunk of stream) hash.update(chunk);
  return hash.digest('hex');
}

/*
 * Ghi chu thay doi lay tu `updates/notes.json`, khoa theo phien ban.
 *
 * Sinh mot cau chung chung kieu "ban cap nhat dong goi tu ma nguon hien tai"
 * thi o ghi chu trong app luon co chu nhung khong bao gio noi len dieu gi —
 * nguoi doc hoc duoc cach bo qua no. Khong co ghi chu that thi de trong.
 */
function releaseNotes() {
  try {
    const all = JSON.parse(fs.readFileSync(path.join(root, 'updates', 'notes.json'), 'utf8'));
    return Array.isArray(all[version]) ? all[version] : [];
  } catch {
    return [];
  }
}

const fileName = findInstaller();
const file = path.join(releaseDir, fileName);
const digest = await sha256(file);
const notes = releaseNotes();
const released = new Date().toISOString().slice(0, 10);

/* Dinh dang cu, cho co che manifest URL. */
fs.writeFileSync(path.join(releaseDir, 'latest.json'), `${JSON.stringify({
  app: 'Ti-MAT',
  version,
  fileName,
  url: fileName,
  sha256: digest,
  notes,
  released,
  generatedAt: new Date().toISOString(),
}, null, 2)}\n`, 'utf8');

/* Dinh dang thu muc cap nhat, giong tinote-update.json cua Ti-Note. */
fs.writeFileSync(path.join(releaseDir, 'timat-update.json'), `${JSON.stringify({
  app: 'Ti-MAT', version, released, notes, fileName, sha256: digest,
}, null, 2)}\n`, 'utf8');

console.log(fileName);
console.log(`  sha256 ${digest}`);
console.log(`  ${notes.length} dong ghi chu -> latest.json + timat-update.json`);
