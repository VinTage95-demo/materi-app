import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/*
 * Shift report for whichever agent picks the project up next.
 *
 * With two agents alternating and no git history, the fastest way to lose an
 * afternoon is to start editing without knowing what the other one left behind.
 * This prints the state that actually matters — data on disk, how complete the
 * mapping is, what Fix notes are open, and which files moved most recently —
 * so the handover is a read, not an excavation.
 *
 *   node tools/handoff.mjs        (or: npm.cmd run handoff)
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const read = (relative) => {
  try {
    return JSON.parse(fs.readFileSync(path.join(ROOT, relative), 'utf8'));
  } catch {
    return null;
  }
};

const heading = (text) => `\n\x1b[1m${text}\x1b[0m`;
const dim = (text) => `\x1b[2m${text}\x1b[0m`;

function countMapped(extract) {
  if (!extract?.mapping) return 0;
  return ['common', 'contract', 'proposal']
    .reduce((sum, zone) => sum + Object.keys(extract.mapping[zone] || {}).length, 0);
}

function reportProjects() {
  const store = read('data/timat-projects.json');
  console.log(heading('Dự án'));
  if (!store?.projects?.length) {
    console.log('  (chưa có dự án nào)');
    return;
  }
  store.projects.forEach((project) => {
    const sources = Object.entries(project.sources || {})
      .map(([kind, files]) => `${kind} ${files.length}`)
      .join(' · ');
    const missingBytes = Object.values(project.sources || {})
      .flat()
      .filter((file) => !file.storedName).length;
    const extract = project.extract || {};
    const edits = Object.values(extract.edits || {})
      .reduce((sum, sheet) => sum + Object.keys(sheet).length, 0);

    console.log(`  ${project.name}`);
    console.log(dim(`    nguồn      : ${sources || '—'}${missingBytes ? `  ⚠ ${missingBytes} mục chưa có file trên server` : ''}`));
    console.log(dim(`    sheet       : ${extract.sheet || '—'}  · dòng tiêu đề ${extract.headerRow ?? '—'}`));
    console.log(dim(`    mapping     : ${countMapped(extract)}/13 trường${(extract.customFields || []).length ? ` + ${extract.customFields.length} tuỳ biến` : ''}`));
    console.log(dim(`    sửa ô       : ${edits}`));
    console.log(dim(`    spec đã gán : ${Object.keys(project.specTexts || {}).length}`));
  });
}

function reportFixNotes() {
  const store = read('data/timat-fix-notes.json');
  const notes = store?.fixNotes || [];
  console.log(heading(`FIX note (${notes.length})`));
  if (!notes.length) {
    console.log('  (không có note nào)');
    return;
  }
  const open = notes.filter((note) => note.status !== 'Resolved');
  open.forEach((note) => console.log(`  • [${note.status}] ${note.detail}`));
  const done = notes.length - open.length;
  if (done) console.log(dim(`  ${done} note đã Resolved`));
  if (!open.length) console.log(dim('  không còn note nào cần xử lý'));
}

function reportBackups() {
  const dir = path.join(ROOT, 'data/.backups');
  console.log(heading('Backup'));
  if (!fs.existsSync(dir)) {
    console.log('  (chưa có bản nào — store chưa ghi lần nào từ khi bật backup)');
    return;
  }
  ['projects', 'fix-notes'].forEach((name) => {
    const files = fs.readdirSync(dir).filter((entry) => entry.startsWith(`${name}-`)).sort();
    const newest = files.at(-1);
    console.log(`  ${name}: ${files.length} bản${newest ? dim(`  · mới nhất ${newest.replace(`${name}-`, '').replace('.json', '')}`) : ''}`);
  });
}

function reportRecentFiles() {
  console.log(heading('File sửa gần nhất (thay cho git log)'));
  const roots = ['src', 'src/stages', 'tools', '.'];
  const seen = new Map();
  roots.forEach((relative) => {
    const dir = path.join(ROOT, relative);
    if (!fs.existsSync(dir)) return;
    fs.readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && /\.(jsx?|mjs|css|md)$/.test(entry.name))
      .forEach((entry) => {
        const full = path.join(dir, entry.name);
        seen.set(path.relative(ROOT, full).replace(/\\/g, '/'), fs.statSync(full).mtime);
      });
  });
  [...seen.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .forEach(([file, mtime]) => {
      console.log(`  ${mtime.toLocaleString('vi-VN').padEnd(22)} ${file}`);
    });
}

function reportGit() {
  console.log(heading('Git'));
  if (!fs.existsSync(path.join(ROOT, '.git'))) {
    console.log('  ⚠ chưa khởi tạo git');
    return;
  }
  const head = path.join(ROOT, '.git/refs/heads');
  const hasCommit = fs.existsSync(head) && fs.readdirSync(head).length > 0;
  console.log(hasCommit
    ? '  có lịch sử — dùng `git log --oneline -5` để xem ai vừa chạm gì'
    : '  ⚠ CHƯA CÓ COMMIT NÀO. Hai agent ghi song song mà không có lịch sử là rủi ro mất việc.');
}

console.log('\x1b[1mTi-MAT — bàn giao ca\x1b[0m');
console.log(dim(`  ${new Date().toLocaleString('vi-VN')}`));
reportProjects();
reportFixNotes();
reportBackups();
reportRecentFiles();
reportGit();
console.log(heading('Tiếp theo'));
console.log('  Đọc AGENTS.md — mục 3 (bất biến) và mục 7 (nhật ký bàn giao).\n');
