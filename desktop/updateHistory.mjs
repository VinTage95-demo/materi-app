import fs from 'node:fs';
import path from 'node:path';

/*
 * Nhật ký phiên bản và bản chụp dữ liệu trước mỗi lần cập nhật.
 *
 * Cập nhật một app đang giữ hồ sơ thật là việc không quay lại được nếu bản mới
 * đọc dữ liệu theo cách khác. Nên trước khi chạy installer, phần dữ liệu **có
 * thể bị bản mới ghi lại** được chụp lại một bản: các file store JSON. Đó là
 * chỗ đã mất dữ liệu thật hai lần trong dự án này.
 *
 * Không chụp `data/uploads/` — đó là file nguồn người dùng tải lên, không bản
 * cập nhật nào ghi vào đó, và chụp cả nó thì mỗi bản backup nặng hàng chục MB
 * nên chẳng ai dám giữ nhiều. Giữ được **nhiều mốc nhỏ** đáng giá hơn một mốc
 * to duy nhất; và cái hay hỏng khi đổi phiên bản là định dạng store, không phải
 * file .xlsx nằm im.
 */

const VERSIONS_DIR = 'versions';
const BACKUPS_DIR = 'backups';
const HISTORY_FILE = 'history.json';
const KEEP_BACKUPS = 12;

const stamp = (date) => date.toISOString().replace(/[:.]/g, '-');

export function versionsRoot(userData) {
  return path.join(userData, VERSIONS_DIR);
}

export function readHistory(userData) {
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(versionsRoot(userData), HISTORY_FILE), 'utf8'));
    return Array.isArray(parsed?.entries) ? parsed.entries : [];
  } catch {
    return [];
  }
}

export function writeHistory(userData, entries) {
  const dir = versionsRoot(userData);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, HISTORY_FILE),
    JSON.stringify({ app: 'Ti-MAT', entries }, null, 2),
    'utf8',
  );
}

export function recordEvent(userData, entry) {
  const entries = readHistory(userData);
  entries.unshift({ at: new Date().toISOString(), ...entry });
  writeHistory(userData, entries.slice(0, 200));
  return entries[0];
}

/**
 * Chụp lại các store JSON của một `dataRoot`.
 *
 * Trả về `null` khi không có gì để chụp, để người gọi phân biệt được "đã chụp,
 * rỗng" với "chưa chụp" — hai thứ này mà lẫn thì lúc cần khôi phục sẽ tưởng
 * mình có bản lưu trong khi không có.
 */
export function backupStores(userData, dataRoot, { version, reason = 'update', now = new Date() } = {}) {
  const source = path.join(dataRoot, 'data');
  if (!fs.existsSync(source)) return null;

  const files = fs.readdirSync(source).filter((name) => name.endsWith('.json'));
  if (!files.length) return null;

  const id = `${version || 'unknown'}-${stamp(now)}`;
  const target = path.join(versionsRoot(userData), BACKUPS_DIR, id);
  fs.mkdirSync(target, { recursive: true });

  let bytes = 0;
  files.forEach((name) => {
    const from = path.join(source, name);
    fs.copyFileSync(from, path.join(target, name));
    bytes += fs.statSync(from).size;
  });

  fs.writeFileSync(
    path.join(target, 'backup.json'),
    JSON.stringify({
      id, version: version || null, reason, at: now.toISOString(), files, bytes,
      /* Ghi rõ thứ **không** nằm trong bản chụp, để không ai tưởng nó có. */
      excluded: 'data/uploads (file nguồn, không bản cập nhật nào ghi vào)',
    }, null, 2),
    'utf8',
  );

  pruneBackups(userData);
  return { id, path: target, files, bytes, at: now.toISOString(), version: version || null, reason };
}

export function listBackups(userData) {
  const dir = path.join(versionsRoot(userData), BACKUPS_DIR);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .map((id) => {
      const meta = path.join(dir, id, 'backup.json');
      try {
        return { ...JSON.parse(fs.readFileSync(meta, 'utf8')), path: path.join(dir, id) };
      } catch {
        return { id, path: path.join(dir, id), at: null, version: null, files: [] };
      }
    })
    .sort((a, b) => String(b.at || b.id).localeCompare(String(a.at || a.id)));
}

function pruneBackups(userData) {
  const extra = listBackups(userData).slice(KEEP_BACKUPS);
  extra.forEach((item) => { try { fs.rmSync(item.path, { recursive: true, force: true }); } catch { /* giữ được bao nhiêu hay bấy nhiêu */ } });
}

/**
 * Đưa store về đúng một bản chụp — và **chụp lại bản hiện tại trước khi ghi đè**.
 *
 * Khôi phục cũng là một thao tác phá huỷ. Không chụp trước thì một cú bấm nhầm
 * trong màn hình "lấy lại bản cũ" sẽ xoá đúng thứ mà màn hình ấy sinh ra để bảo vệ.
 */
export function restoreBackup(userData, id, dataRoot) {
  const from = path.join(versionsRoot(userData), BACKUPS_DIR, id);
  if (!fs.existsSync(from)) throw new Error(`Không tìm thấy bản lưu ${id}.`);

  const target = path.join(dataRoot, 'data');
  fs.mkdirSync(target, { recursive: true });
  const safety = backupStores(userData, dataRoot, { version: 'truoc-khi-khoi-phuc', reason: 'restore' });

  const files = fs.readdirSync(from).filter((name) => name.endsWith('.json') && name !== 'backup.json');
  files.forEach((name) => fs.copyFileSync(path.join(from, name), path.join(target, name)));

  recordEvent(userData, { action: 'restore', backup: id, files, safety: safety?.id || null });
  return { restored: files, safety: safety?.id || null };
}
