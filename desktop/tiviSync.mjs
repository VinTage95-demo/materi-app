import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { findTiVi } from './tivi.mjs';
import { moduleDir } from './server.mjs';

/*
 * Tự đồng bộ tri thức Ti-Note → Ti-Vi khi Ti-MAT đang mở (2.0.01, user 05/12:
 * "kết nối với nguồn tri thức tivi phải luôn được đồng bộ tự động mỗi khi có
 * kiến thức mới").
 *
 * Mỗi `CHU_KY_MS`:
 *  1. `tinote_xuat_tri_thuc.py` đọc kho Ti-Note CHỈ ĐỌC, dựng bản xuất vào thư
 *     mục tạm của Ti-MAT, so mã băm với `tri-thuc/` Ti-Vi đang dùng.
 *  2. Có khác → phải khác Y NHƯ THẾ ở hai lượt liên tiếp (người dùng có thể
 *     đang sửa dở bên Ti-Note) mới đi tiếp.
 *  3. Số lượng giảm → DỪNG, ghi lý do, không áp: tri thức ít đi là chuyện phải
 *     có người xem (`ops/cap_nhat_tri_thuc.py` có in "GIAM" nhưng không chặn).
 *  4. Áp bằng đường có sẵn của Ti-Vi: `ops/cap_nhat_tri_thuc.py <tạm> --apply`
 *     — tự khớp mã băm, đủ 36 nhóm, sao lưu `tri-thuc.truoc-<thời điểm>`.
 *  5. Ti-Vi thấy manifest đổi → tự nạp lại; Ti-MAT (renderer) thấy dấu phiên
 *     bản đổi → tự hỏi lại. Không ai phải bấm gì.
 *
 * Không ghi gì vào Ti-Note. Không xoá bản sao lưu nào.
 */

const CHU_KY_MS = 2 * 60 * 1000;
const __dirname = moduleDir(import.meta.url);

const unpacked = (p) => p.replace(`${path.sep}app.asar${path.sep}`, `${path.sep}app.asar.unpacked${path.sep}`);
const SCRIPT = unpacked(path.join(__dirname, 'tinote_xuat_tri_thuc.py'));

let status = { state: 'idle', at: null, note: '' };
let lastDau = null;
let running = false;
let timer = null;

export const tiviSyncStatus = () => status;

function run(file, args, cwd) {
  return new Promise((resolve) => {
    execFile(file, args, { cwd, windowsHide: true, timeout: 120000, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout, stderr) => resolve({ error, stdout: String(stdout || ''), stderr: String(stderr || '') }));
  });
}

function log(userData, entry) {
  try {
    const dir = path.join(userData, 'logs');
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, 'tri-thuc-sync.log'), `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`, 'utf8');
  } catch { /* nhật ký hỏng không được làm hỏng đồng bộ */ }
}

export async function syncOnce({ userData }) {
  if (running) return status;
  running = true;
  try {
    const tivi = findTiVi(userData);
    if (!tivi) { status = { state: 'missing', at: new Date().toISOString(), note: 'Không thấy Ti-Vi.' }; return status; }
    const staging = path.join(userData, 'tri-thuc-dong-bo');
    fs.mkdirSync(staging, { recursive: true });
    const hien = path.join(tivi.dir, 'tri-thuc');
    const out = await run(tivi.python, ['-I', SCRIPT, '--hien', hien, '--ra', staging], tivi.dir);
    let kq = null;
    try { kq = JSON.parse(out.stdout.trim().split(/\r?\n/).pop()); } catch { /* dưới */ }
    if (!kq || kq.loi) {
      status = { state: 'error', at: new Date().toISOString(), note: kq?.loi || out.stderr.slice(-400) || String(out.error?.message || 'không đọc được kết quả') };
      log(userData, status);
      return status;
    }
    if (!kq.thay_doi) { lastDau = null; status = { state: 'in-sync', at: new Date().toISOString(), note: 'Ti-Vi đã có đủ tri thức Ti-Note.' }; return status; }
    if (Object.keys(kq.giam || {}).length) {
      status = { state: 'held', at: new Date().toISOString(), note: 'Tri thức Ti-Note ít đi so với Ti-Vi — không tự áp, cần người xem.', giam: kq.giam };
      log(userData, status);
      return status;
    }
    if (lastDau !== kq.dau) {
      lastDau = kq.dau;
      status = { state: 'waiting-stable', at: new Date().toISOString(), note: 'Có tri thức mới — chờ một lượt nữa cho chắc Ti-Note đã sửa xong.' };
      return status;
    }
    const ap = await run(tivi.python, ['-I', path.join('ops', 'cap_nhat_tri_thuc.py'), staging, '--apply'], tivi.dir);
    lastDau = null;
    status = ap.error
      ? { state: 'error', at: new Date().toISOString(), note: `Áp tri thức không được: ${(ap.stdout + ap.stderr).slice(-400)}` }
      : { state: 'applied', at: new Date().toISOString(), note: `Đã nạp tri thức mới từ Ti-Note (${kq.counts?.knowledge_items ?? '?'} mục).` };
    log(userData, { ...status, counts: kq.counts, output: ap.stdout.slice(-600) });
    return status;
  } catch (error) {
    status = { state: 'error', at: new Date().toISOString(), note: error.message };
    return status;
  } finally {
    running = false;
  }
}

export function startTiViSync({ userData, firstDelayMs = 20000 } = {}) {
  if (timer) return;
  const tick = () => { syncOnce({ userData }).catch(() => {}); };
  setTimeout(tick, firstDelayMs);
  timer = setInterval(tick, CHU_KY_MS);
}
