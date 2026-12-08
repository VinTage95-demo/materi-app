import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const STORE_PREFIX = '/api/store/';
export const UPLOAD_ROUTE = '/api/upload';
export const FILE_ROUTE = '/api/file';
export const UPDATE_PREFIX = '/api/update/';
export const OCR_ROUTE = '/api/ocr';
export const UPLOAD_DIR = 'data/uploads';
export const BACKUP_DIR = 'data/.backups';
export const BACKUP_KEEP = 60;

const STORES = {
  projects: { file: 'data/timat-projects.json', keys: ['projects'] },
  'fix-notes': { file: 'data/timat-fix-notes.json', keys: ['fixNotes'] },
  /*
   * Đơn mapping dùng lại được giữa các dự án.
   *
   * Cố ý nằm ngoài `projects`: một đơn là tài sản của *người dùng*, không phải
   * của một dự án. Xoá dự án 010 mà mất luôn cách map đã dựng cả tuần thì lần
   * sau không ai dám xoá dự án nào nữa.
   */
  'mapping-presets': { file: 'data/timat-mapping-presets.json', keys: ['presets'] },
  /* Mẫu câu đánh giá theo dòng MAT (1.2.0) — của người dùng, dùng chung mọi dự án. */
  'eval-templates': { file: 'data/timat-eval-templates.json', keys: ['templates'] },
  /* Mẫu tự học (1.3.42): cách lấy từng ô và dòng mẫu người dùng đã chỉ ra. Chỉ nằm trên máy. */
  learning: { file: 'data/timat-learning.json', keys: ['picks', 'lines'] },
};

const MIME = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

function emptyStore(name) {
  const base = { app: 'Ti-MAT', storeType: name, updatedAt: null };
  STORES[name].keys.forEach((key) => { base[key] = []; });
  return base;
}

export function readStore(root, name) {
  const file = path.resolve(root, STORES[name].file);
  if (!fs.existsSync(file)) return emptyStore(name);
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    const store = { ...emptyStore(name), ...parsed };
    STORES[name].keys.forEach((key) => {
      store[key] = Array.isArray(parsed[key]) ? parsed[key] : [];
    });
    return store;
  } catch (error) {
    return { ...emptyStore(name), error: `Store file không đọc được: ${error.message}` };
  }
}

function differsFrom(snapshotPath, currentBuffer) {
  try {
    const strip = (buffer) => {
      const { updatedAt, ...rest } = JSON.parse(buffer.toString('utf8'));
      return JSON.stringify(rest);
    };
    return strip(fs.readFileSync(snapshotPath)) !== strip(currentBuffer);
  } catch {
    return true;
  }
}

function backupStore(root, name, file) {
  if (!fs.existsSync(file)) return;
  try {
    const dir = path.resolve(root, BACKUP_DIR);
    fs.mkdirSync(dir, { recursive: true });

    const mine = fs.readdirSync(dir)
      .filter((entry) => entry.startsWith(`${name}-`))
      .sort();

    const current = fs.readFileSync(file);
    const latest = mine.at(-1);
    if (latest && !differsFrom(path.join(dir, latest), current)) return;

    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    fs.writeFileSync(path.join(dir, `${name}-${stamp}.json`), current);

    const after = [...mine, `${name}-${stamp}.json`];
    after.slice(0, Math.max(0, after.length - BACKUP_KEEP))
      .forEach((entry) => fs.rmSync(path.join(dir, entry), { force: true }));
  } catch {
    // A failed backup must not block the write the user asked for.
  }
}

export function writeStore(root, name, body) {
  const file = path.resolve(root, STORES[name].file);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  backupStore(root, name, file);
  const payload = { app: 'Ti-MAT', storeType: name, updatedAt: new Date().toISOString() };
  STORES[name].keys.forEach((key) => {
    payload[key] = Array.isArray(body[key]) ? body[key] : [];
  });
  fs.writeFileSync(file, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  return payload;
}

export function safeSegment(value) {
  const cleaned = String(value || '')
    .split('')
    .map((char) => (char.charCodeAt(0) < 32 ? '_' : char))
    .join('')
    .replace(/[/\\]/g, '_')
    .replace(/\.\./g, '_')
    .replace(/[<>:"|?*]/g, '_')
    .trim();
  return cleaned.slice(0, 180) || 'unnamed';
}

function uploadDir(root, project, kind) {
  const parts = [safeSegment(project)];
  if (kind) parts.push(safeSegment(kind));
  return path.resolve(root, UPLOAD_DIR, ...parts);
}

function readRaw(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (error) {
        reject(error);
      }
    });
    req.on('error', reject);
  });
}

/*
 * `updates` chỉ có trong bản desktop.
 *
 * Renderer nói chuyện với tiến trình chính qua **chính server nội bộ này**, chứ
 * không qua preload/IPC: app vốn đã nạp giao diện qua HTTP, nên thêm vài route
 * là đủ, không phải mở `contextIsolation` hay dựng thêm một kênh nữa. Chạy
 * trong trình duyệt lúc phát triển thì không có `updates`, các route trả 404 và
 * giao diện tự ẩn phần cập nhật đi.
 */
export function createApiMiddleware(root, { updates = null } = {}) {
  return async (req, res, next = () => {}) => {
    const [rawPath, rawQuery] = (req.url || '').split('?');
    const query = new URLSearchParams(rawQuery || '');

    const send = (status, payload) => {
      res.statusCode = status;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify(payload));
    };

    if (rawPath.startsWith(UPDATE_PREFIX)) {
      if (!updates) return send(404, { error: 'Cập nhật chỉ có trong bản desktop.' });
      const action = rawPath.slice(UPDATE_PREFIX.length);
      const handler = updates[action];
      if (typeof handler !== 'function') return send(404, { error: `Không có thao tác cập nhật "${action}".` });
      try {
        const payload = await handler(Object.fromEntries(query.entries()));
        return send(200, { ok: true, ...payload });
      } catch (error) {
        return send(500, { error: error.message || String(error) });
      }
    }

    /* OCR trang spec scan, chạy trong máy (desktop/ocr.mjs). Nạp lười: không spec scan thì không tốn gì. */
    if (rawPath.endsWith(OCR_ROUTE)) {
      try {
        const ocr = await import('./ocr.mjs');
        if (req.method === 'GET') return send(200, ocr.ocrStatus());
        if (req.method === 'POST') {
          const status = ocr.ocrStatus();
          if (!status.available) return send(503, status);
          return send(200, { ok: true, ...(await ocr.ocrImage(await readRaw(req))) });
        }
        return send(405, { error: `Method ${req.method} không hỗ trợ.` });
      } catch (error) {
        return send(500, { error: error.message || String(error) });
      }
    }

    if (rawPath.endsWith(UPLOAD_ROUTE) || rawPath.endsWith(FILE_ROUTE)) {
      const project = query.get('project');
      const kind = query.get('kind');
      const name = query.get('name');
      if (!project) return send(400, { error: 'Thiếu project.' });

      try {
        if (rawPath.endsWith(FILE_ROUTE)) {
          if (!kind || !name) return send(400, { error: 'Thiếu kind hoặc name.' });
          const file = path.join(uploadDir(root, project, kind), safeSegment(name));
          if (!fs.existsSync(file)) return send(404, { error: 'File không tồn tại trên server.' });
          res.statusCode = 200;
          res.setHeader('Content-Type', MIME[path.extname(file).toLowerCase()] || 'application/octet-stream');
          res.setHeader('Cache-Control', 'no-store');
          /*
           * Stream, không `readFileSync`. Bản cài chạy server này **trong main
           * process của Electron**: đọc đồng bộ một Tracking 80–170 MB là cả cửa
           * sổ đơ — không kéo được, menu không mở — mỗi lần vào một chặng.
           */
          res.setHeader('Content-Length', fs.statSync(file).size);
          return await new Promise((resolve, reject) => {
            const stream = fs.createReadStream(file);
            stream.on('error', reject);
            res.on('close', () => { stream.destroy(); resolve(); });
            stream.pipe(res);
          });
        }

        if (req.method === 'PUT' || req.method === 'POST') {
          if (!kind || !name) return send(400, { error: 'Thiếu kind hoặc name.' });
          const dir = uploadDir(root, project, kind);
          fs.mkdirSync(dir, { recursive: true });
          const stored = safeSegment(name);
          const bytes = await readRaw(req);
          await fs.promises.writeFile(path.join(dir, stored), bytes);
          return send(200, { ok: true, storedName: stored, size: bytes.length });
        }

        if (req.method === 'DELETE') {
          const dir = uploadDir(root, project, kind);
          if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
          return send(200, { ok: true });
        }

        return send(405, { error: `Method ${req.method} không hỗ trợ.` });
      } catch (error) {
        return send(500, { error: error.message });
      }
    }

    const index = rawPath.indexOf(STORE_PREFIX);
    if (index === -1) return next();
    const name = rawPath.slice(index + STORE_PREFIX.length).replace(/\/+$/, '');
    if (!STORES[name]) return send(404, { available: false, error: `Store "${name}" không tồn tại.` });

    try {
      if (req.method === 'GET') return send(200, { available: true, file: STORES[name].file, ...readStore(root, name) });
      if (req.method === 'PUT' || req.method === 'POST') {
        const saved = writeStore(root, name, await readBody(req));
        return send(200, { available: true, file: STORES[name].file, ...saved });
      }
      return send(405, { available: true, error: `Method ${req.method} không hỗ trợ.` });
    } catch (error) {
      return send(500, { available: true, error: error.message });
    }
  };
}

function sendStaticFile(res, file) {
  res.statusCode = 200;
  res.setHeader('Content-Type', MIME[path.extname(file).toLowerCase()] || 'application/octet-stream');
  res.setHeader('Cache-Control', 'no-store');
  res.end(fs.readFileSync(file));
}

export function createTiMatServer({ dataRoot, staticRoot, updates = null }) {
  const api = createApiMiddleware(dataRoot, { updates });

  const server = http.createServer((req, res) => {
    api(req, res, () => {
      const parsed = new URL(req.url || '/', 'http://127.0.0.1');
      const pathname = decodeURIComponent(parsed.pathname);
      const requested = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
      const file = path.resolve(staticRoot, requested);
      const relative = path.relative(staticRoot, file);

      if (!relative.startsWith('..') && !path.isAbsolute(relative) && fs.existsSync(file) && fs.statSync(file).isFile()) {
        return sendStaticFile(res, file);
      }

      const fallback = path.resolve(staticRoot, 'index.html');
      if (fs.existsSync(fallback)) return sendStaticFile(res, fallback);

      res.statusCode = 404;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end('Ti-MAT build chưa sẵn sàng.');
    });
  });

  return {
    server,
    listen(port = 0, host = '127.0.0.1') {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, () => {
          server.off('error', reject);
          resolve(server.address());
        });
      });
    },
    close() {
      return new Promise((resolve) => server.close(resolve));
    },
  };
}

export function moduleDir(importMetaUrl) {
  return path.dirname(fileURLToPath(importMetaUrl));
}
