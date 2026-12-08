import fs from 'node:fs';
import path from 'node:path';

/*
 * Thư mục cập nhật: chỗ app đi tìm bản mới.
 *
 * Cách cũ bắt phải có một `latest.json` trỏ đúng URL installer. Nghe thì gọn,
 * nhưng thực tế người phát hành chỉ làm đúng một việc: tải file
 * `Ti-MAT Setup 0.9.3.exe` về một thư mục. Không ai đi sửa JSON kèm theo, nên
 * app không bao giờ thấy bản mới và người dùng phải tự chạy installer bằng tay.
 *
 * Nên ở đây **chính cái file exe là bản công bố**. Có manifest thì đọc thêm
 * ngày phát hành và danh sách thay đổi; không có cũng vẫn phát hiện được, vì số
 * phiên bản nằm ngay trong tên file. Ti-Note làm đúng như vậy: một thư mục,
 * nhiều installer nằm cạnh nhau, một file JSON ghi chú thay đổi.
 */

/** `Ti-MAT Setup 0.9.3.exe` -> `0.9.3`. Tên khác thì không phải bản cài. */
const INSTALLER = /^Ti-?MAT[ ._-]*Setup[ ._-]*([0-9]+(?:\.[0-9]+)*)\.exe$/i;

/** Manifest đọc được, theo thứ tự ưu tiên. `timat-update.json` là kiểu Ti-Note. */
const MANIFESTS = ['timat-update.json', 'latest.json'];

/**
 * File này có thật sự là một chương trình Windows không.
 *
 * Tên đúng chuẩn `Ti-MAT Setup 0.9.5.exe` chưa nói lên điều gì: một file tải dở,
 * một trang lỗi HTML được lưu nhầm đuôi, hay một file rác cùng tên đều lọt qua.
 * Chạy phải thứ ấy thì Windows trả lời bằng "This app can't run on your PC" —
 * một câu không liên quan gì tới Ti-MAT và không nói người dùng phải làm gì.
 *
 * Mọi file thực thi Windows đều mở đầu bằng hai byte `MZ`. Đọc đúng hai byte
 * ấy là đủ để chặn, và rẻ hơn mọi cách khác.
 */
function looksExecutable(file) {
  let fd = null;
  try {
    fd = fs.openSync(file, 'r');
    const head = Buffer.alloc(2);
    if (fs.readSync(fd, head, 0, 2, 0) < 2) return false;
    return head[0] === 0x4d && head[1] === 0x5a;
  } catch {
    return false;
  } finally {
    if (fd !== null) try { fs.closeSync(fd); } catch { /* đóng được thì tốt */ }
  }
}

export function compareVersions(a, b) {
  const left = String(a || '0').split('.').map((part) => Number.parseInt(part, 10) || 0);
  const right = String(b || '0').split('.').map((part) => Number.parseInt(part, 10) || 0);
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    if ((left[index] || 0) > (right[index] || 0)) return 1;
    if ((left[index] || 0) < (right[index] || 0)) return -1;
  }
  return 0;
}

export function versionFromFileName(name) {
  return INSTALLER.exec(String(name || ''))?.[1] || null;
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

/**
 * Những chỗ app đi tìm, theo thứ tự.
 *
 * Trả về **cả danh sách** chứ không chỉ chỗ thắng cuộc: màn hình cập nhật phải
 * nói được "đã tìm ở đâu", nếu không thì một thư mục đặt sai chỗ trông y hệt
 * một bản phát hành chưa có.
 */
/*
 * Ổ D là chỗ Ti-Note đặt bản cập nhật của nó, nên Ti-MAT giữ cùng thói quen.
 * Nhưng để nó **gắn cứng** trong hàm thì bài kiểm cũng ăn phải thư mục thật
 * trên máy đang chạy — và đó là lý do khe hở "thư mục đầu cũ hơn" lọt qua
 * 23 phép kiểm: cảnh ấy không dựng được khi một ứng viên là đường dẫn thật.
 */
export const FIXED_FOLDERS = ['D:\\Ti-MAT-Update'];

export function updateFolderCandidates({
  env = process.env, userData, resourcesPath, home, fixed = FIXED_FOLDERS,
} = {}) {
  const out = [];
  const add = (folder, source) => { if (folder) out.push({ folder: path.resolve(folder), source }); };

  add(env.TIMAT_UPDATE_DIR, 'TIMAT_UPDATE_DIR');

  if (userData) {
    const configured = readJson(path.join(userData, 'update-source.json'));
    add(configured?.folder, 'update-source.json');
  }

  fixed.forEach((folder) => add(folder, 'mặc định'));
  if (home) add(path.join(home, 'Downloads', 'Ti-MAT-release'), 'Downloads');
  if (userData) add(path.join(userData, 'updates'), 'thư mục dữ liệu app');
  if (resourcesPath) add(path.join(resourcesPath, 'updates'), 'đi kèm bản cài');

  const seen = new Set();
  return out.filter((item) => {
    const key = item.folder.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Mọi bản cài nằm trong một thư mục, mới nhất đứng đầu.
 *
 * Ghi chú thay đổi lấy từ manifest **theo đúng phiên bản** khi manifest nói về
 * bản ấy; bản cũ hơn thì chỉ có số hiệu và ngày sửa file. Gán bừa ghi chú của
 * bản mới cho bản cũ sẽ làm người đọc lịch sử tin vào một điều không có thật.
 */
export function readUpdateFolder(folder) {
  if (!folder || !fs.existsSync(folder)) return { folder, exists: false, builds: [], manifest: null };

  let manifest = null;
  for (const name of MANIFESTS) {
    const found = readJson(path.join(folder, name));
    if (found?.version) { manifest = { ...found, file: name }; break; }
  }

  const builds = [];
  for (const entry of fs.readdirSync(folder)) {
    const version = versionFromFileName(entry);
    if (!version) continue;
    const full = path.join(folder, entry);
    let stat = null;
    try { stat = fs.statSync(full); } catch { continue; }
    if (!stat.isFile()) continue;
    const sameVersion = manifest && compareVersions(manifest.version, version) === 0;
    builds.push({
      version,
      valid: looksExecutable(full),
      fileName: entry,
      path: full,
      size: stat.size,
      modifiedAt: stat.mtime.toISOString(),
      released: sameVersion ? manifest.released || null : null,
      notes: sameVersion ? normalizeNotes(manifest.notes) : [],
      sha256: sameVersion ? manifest.sha256 || null : null,
    });
  }

  builds.sort((a, b) => compareVersions(b.version, a.version) || b.modifiedAt.localeCompare(a.modifiedAt));
  return { folder, exists: true, builds, manifest };
}

/** Ghi chú viết kiểu mảng (Ti-Note) hay một đoạn văn đều về cùng một dạng. */
export function normalizeNotes(notes) {
  if (Array.isArray(notes)) return notes.map((line) => String(line).trim()).filter(Boolean);
  const text = String(notes || '').trim();
  if (!text) return [];
  return text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

/**
 * Bản mới hơn bản đang chạy, nếu có.
 *
 * Luật cũ: **dừng ở thư mục đầu tiên tồn tại**, để hai nguồn phát hành không
 * cùng nói về một app. Nghe hợp lý, nhưng nó hỏng im lặng — và đã hỏng thật
 * trên máy anh Vinh ngày 20/10: `D:\Ti-MAT-Update` có thật, bản mới nhất trong
 * đó là 1.3.30 đúng bằng bản đang chạy, nên app dừng ngay ở đó và không bao
 * giờ nhìn tới `Downloads\Ti-MAT-release` nơi đã có 1.3.31 và 1.3.32. App báo
 * "đang ở bản mới nhất" — một câu đúng về thư mục nó nhìn, và sai về máy này.
 *
 * Luật mới: **xem hết mọi thư mục, bản mới nhất thắng**, hoà thì thư mục đứng
 * trước thắng. Vẫn một nguồn duy nhất để cài, nhưng là nguồn *có bản mới nhất*
 * chứ không phải nguồn *tình cờ tồn tại trước*. `searched` trả về số bản và
 * bản mới nhất của từng chỗ, để màn hình nói được "đã tìm ở đâu, thấy gì".
 */
export function findUpdate(currentVersion, candidates) {
  const searched = [];
  let thang = null;

  candidates.forEach((candidate, thuTu) => {
    const read = readUpdateFolder(candidate.folder);
    /* Chỉ mời cài thứ chạy được. File hỏng vẫn hiện trong danh sách, kèm dấu. */
    const newer = read.builds.filter((b) => b.valid && compareVersions(b.version, currentVersion) > 0);
    searched.push({
      ...candidate,
      exists: read.exists,
      builds: read.builds.length,
      newest: read.builds[0]?.version || null,
      offers: newer[0]?.version || null,
    });
    if (!read.exists) return;
    const moiNhat = newer[0] || null;
    if (!thang) { thang = { candidate, read, moiNhat, thuTu }; return; }
    if (!moiNhat) return;
    if (!thang.moiNhat) { thang = { candidate, read, moiNhat, thuTu }; return; }
    const hon = compareVersions(moiNhat.version, thang.moiNhat.version);
    if (hon > 0) thang = { candidate, read, moiNhat, thuTu };
  });

  if (!thang) return { folder: null, source: null, searched, builds: [], update: null };
  return {
    folder: thang.candidate.folder,
    source: thang.candidate.source,
    searched,
    builds: thang.read.builds,
    update: thang.moiNhat,
  };
}
