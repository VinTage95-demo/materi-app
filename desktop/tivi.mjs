import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

/*
 * Mở Ti-MAT thì tự bật Ti-Vi (2.0.01, user 05/12: "Mở TiMat auto kích hoạt Tivi").
 *
 * Ti-Vi là dịch vụ dùng chung của hệ sinh thái (Ti-Note, pet, Ti-MAT cùng hỏi),
 * chỉ nghe ở 127.0.0.1:8200. Ti-MAT chỉ BẬT khi chưa có ai bật, và để nó chạy
 * tiếp khi Ti-MAT tắt: tắt theo Ti-MAT là cắt ngang Ti-Note đang hỏi dở.
 *
 * Cửa chặn: cổng 8200 trả lời mà không xưng là Ti-Vi → không bật thêm, không
 * hỏi (giống `ops/ket_noi_knowledge.py`). Không thấy mã Ti-Vi → thôi, Ti-MAT
 * chạy như chưa có tri thức.
 *
 * Tìm Ti-Vi theo thứ tự: biến môi trường `TIVI_HOME`, tệp `tivi-source.json`
 * trong thư mục dữ liệu Ti-MAT (`{"tiViDir": "..."}`), rồi chỗ mặc định trên D.
 */

const BASE = 'http://127.0.0.1:8200';
const DEFAULT_DIRS = ['D:\\Ti-Ecosystem\\sources\\Ti-Vi'];

async function health(timeoutMs = 1500) {
  const ctl = new AbortController();
  const hen = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(`${BASE}/tivi/health`, { signal: ctl.signal });
    if (!res.ok) return { state: 'other', status: res.status };
    const body = await res.json().catch(() => null);
    return body?.san_pham?.ten === 'Ti-Vi' ? { state: 'tivi', body } : { state: 'other' };
  } catch {
    return { state: 'off' };
  } finally {
    clearTimeout(hen);
  }
}

export function findTiVi(userData) {
  let chiDinh = process.env.TIVI_HOME || null;
  if (!chiDinh) {
    try {
      chiDinh = JSON.parse(fs.readFileSync(path.join(userData, 'tivi-source.json'), 'utf8'))?.tiViDir || null;
    } catch { /* không có tệp cấu hình là bình thường */ }
  }
  /*
   * Đã chỉ định mà chỗ ấy hỏng thì DỪNG, không rơi về chỗ mặc định. Đã trả giá
   * một lần (05/12): bài thử chỉ định một Ti-Vi giả thiếu `.venv`, rơi về Ti-Vi
   * thật và áp tri thức thử vào đó (đã khôi phục từ bản sao lưu ngay).
   */
  const cands = chiDinh ? [chiDinh] : DEFAULT_DIRS;
  for (const dir of cands) {
    const python = path.join(dir, '.venv', 'Scripts', 'python.exe');
    /*
     * pythonw.exe (không có console) thay python.exe (2.0.03). Máy anh Vinh dùng
     * Windows Terminal làm console mặc định: nó bỏ qua `windowsHide`, nên mỗi
     * lần bật Ti-Vi hiện một cửa sổ terminal đen trống — và đóng cửa sổ ấy là
     * giết Ti-Vi (khớp lần "Ti-Vi tắt lặng lẽ" 13:08 ngày 07/12).
     */
    const pythonw = path.join(dir, '.venv', 'Scripts', 'pythonw.exe');
    if (fs.existsSync(path.join(dir, 'app', 'main.py')) && fs.existsSync(python)) {
      return { dir, python: fs.existsSync(pythonw) ? pythonw : python };
    }
  }
  return null;
}

let lastStatus = { state: 'unknown', note: '' };
export const tiviStatus = () => lastStatus;

/** Bật Ti-Vi nếu chưa chạy. Không bao giờ ném lỗi ra ngoài: Ti-Vi là phần thêm, không được làm hỏng Ti-MAT. */
export async function ensureTiVi({ userData, waitMs = 45000 } = {}) {
  try {
    const now = await health();
    if (now.state === 'tivi') { lastStatus = { state: 'running', note: 'Ti-Vi đã chạy sẵn.' }; return lastStatus; }
    if (now.state === 'other') { lastStatus = { state: 'blocked', note: 'Cổng 8200 có chương trình khác — không bật Ti-Vi.' }; return lastStatus; }
    const found = findTiVi(userData);
    if (!found) { lastStatus = { state: 'missing', note: 'Không thấy thư mục Ti-Vi trên máy này.' }; return lastStatus; }
    const logDir = path.join(userData, 'logs');
    fs.mkdirSync(logDir, { recursive: true });
    const log = fs.openSync(path.join(logDir, 'tivi-service.log'), 'a');
    const child = spawn(found.python, ['-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', '8200'], {
      cwd: found.dir,
      detached: true,
      windowsHide: true,
      stdio: ['ignore', log, log],
      env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
    });
    child.unref();
    fs.closeSync(log);
    lastStatus = { state: 'starting', note: `Đang bật Ti-Vi từ ${found.dir}.` };
    const deadline = Date.now() + waitMs;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 800));
      const h = await health();
      if (h.state === 'tivi') { lastStatus = { state: 'started', note: 'Ti-MAT đã bật Ti-Vi.' }; return lastStatus; }
      if (child.exitCode !== null) break;
    }
    lastStatus = { state: 'failed', note: `Ti-Vi không lên — xem ${path.join(logDir, 'tivi-service.log')}.` };
  } catch (error) {
    lastStatus = { state: 'failed', note: `Bật Ti-Vi không được: ${error.message}` };
  }
  return lastStatus;
}

/*
 * Canh Ti-Vi suốt lúc Ti-MAT mở (2.0.02). Bản 2.0.01 chỉ bật một lần lúc mở
 * app: máy anh Vinh 07/12 Ti-Vi lên lúc 11:28, tắt lặng lẽ sau 13:08 (log không
 * có lỗi, không có sự kiện ngủ máy) → Ti-MAT báo "chưa kết nối" tới khi mở lại.
 * Nay mỗi phút hỏi `/tivi/health`; tắt thì bật lại và ghi một dòng vào log.
 * Hỏng liên tiếp thì giãn nhịp (1 → 2 → 4 … tối đa 15 phút) để không đẻ tiến
 * trình python liên tục khi Ti-Vi hỏng thật.
 */
let canh = null;
export function watchTiVi({ userData, everyMs = 60000 } = {}) {
  if (canh) return;
  let dangBat = false;
  let hong = 0;
  let boQua = 0;
  const ghi = (dong) => {
    try {
      const logDir = path.join(userData, 'logs');
      fs.mkdirSync(logDir, { recursive: true });
      fs.appendFileSync(path.join(logDir, 'tivi-service.log'), `[ti-mat ${new Date().toISOString()}] ${dong}\n`);
    } catch { /* ghi log hỏng không được làm hỏng Ti-MAT */ }
  };
  const soi = async (lanDau = false) => {
    if (dangBat) return;
    if (boQua > 0) { boQua -= 1; return; }
    dangBat = true;
    try {
      const h = await health();
      if (h.state !== 'off') { hong = 0; if (h.state === 'tivi') lastStatus = { state: 'running', note: 'Ti-Vi đang chạy.' }; return; }
      if (!lanDau) ghi('Ti-Vi không trả lời ở 127.0.0.1:8200 — bật lại.');
      const kq = await ensureTiVi({ userData });
      if (kq.state === 'started' || kq.state === 'running') { hong = 0; if (!lanDau) ghi('Ti-Vi đã lên lại.'); return; }
      hong += 1;
      boQua = Math.min(2 ** hong - 1, 14);
      ghi(`Bật lại chưa được (${kq.note}) — thử lại sau ${boQua + 1} phút.`);
    } finally {
      dangBat = false;
    }
  };
  soi(true);
  canh = setInterval(() => { soi(); }, everyMs);
  canh.unref?.();
}
