// Kiểm riêng tư & an toàn (1.3.6): chặn hồi quy hai chuyện đã rà ngày 22/09.
//
//   1. App không được gọi mạng ra ngoài, không nhúng thư viện thống kê,
//      cửa sổ Electron giữ nguyên ba chốt an toàn, máy chủ nội bộ chỉ nghe 127.0.0.1.
//   2. Bản đóng gói và repo không được mang hồ sơ khách hàng.
//
// Chạy: node tools/smoke-privacy.mjs   (không cần app, không cần mạng)
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

let pass = 0;
let fail = 0;
const warn = [];
const ok = (cond, label, detail = '') => {
  if (cond) { pass += 1; console.log(`OK   ${label}`); } else { fail += 1; console.log(`FAIL ${label}${detail ? `\n     ${detail}` : ''}`); }
};

const ROOT = process.cwd();
const read = (file) => readFileSync(path.join(ROOT, file), 'utf8');
const walk = (dir, out = []) => {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
};
const rel = (file) => path.relative(ROOT, file).split(path.sep).join('/');

/* Mã của Ti-MAT: bỏ qua `src/legacy` (không nằm trong bản đóng gói) và tools. */
const codeFiles = [...walk(path.join(ROOT, 'src')), ...walk(path.join(ROOT, 'desktop'))]
  .filter((f) => /\.(js|jsx|mjs|cjs)$/.test(f))
  .filter((f) => !rel(f).startsWith('src/legacy/'));

/* --------------------------------------------- 1. Không gọi mạng ra ngoài */

/* Địa chỉ chỉ dùng làm **định danh** (namespace XML, giấy phép) thì không phải là gọi mạng. */
const NAMESPACE = /schemas\.openxmlformats\.org|schemas\.microsoft\.com|purl\.oclc\.org|purl\.org|www\.w3\.org|openoffice\.org|xfa\.org|sheetjs\.openxmlformats\.org|opensource\.org|spdx\.org|json-schema\.org/;
const external = [];
codeFiles.forEach((file) => {
  const text = readFileSync(file, 'utf8');
  [...text.matchAll(/https?:\/\/[^\s'"`)]+/g)].forEach((m) => {
    const url = m[0];
    if (NAMESPACE.test(url) || /127\.0\.0\.1|localhost/.test(url)) return;
    /* Địa chỉ dựng từ biến (`http://${host}`) là máy chủ nội bộ, không phải địa chỉ cứng. */
    if (/\$\{/.test(url) || url === 'http://$') return;
    external.push(`${rel(file)}: ${url}`);
  });
});
ok(!external.length, 'khong co dia chi mang ngoai nao trong ma nguon', external.slice(0, 5).join('\n     '));

const SDK_NAMES = ['sentry', 'posthog', 'mixpanel', 'amplitude', 'segment', 'datadog', 'bugsnag', 'firebase', 'google-analytics', 'gtag.js', 'matomo', 'plausible', 'rudderstack', 'logrocket', 'fullstory', 'hotjar'];
/* Chỉ tính khi **nhập thư viện** ấy — chữ "segment" trong một câu tiếng Anh không phải là theo dõi người dùng. */
const SDK = new RegExp(`(import[^;]*from\\s*['"\`]|require\\(\\s*['"\`])[^'"\`]*(${SDK_NAMES.join('|')})`, 'i');
const sdkHits = codeFiles.filter((f) => SDK.test(readFileSync(f, 'utf8'))).map(rel);
ok(!sdkHits.length, 'khong nhung thu vien thong ke / theo doi nguoi dung', sdkHits.join(', '));

const pkg = JSON.parse(read('package.json'));
const depNames = Object.keys(pkg.dependencies || {});
const sdkDeps = depNames.filter((d) => SDK_NAMES.some((name) => d.toLowerCase().includes(name)));
ok(!sdkDeps.length, 'danh sach thu vien khong co goi thong ke', sdkDeps.join(', '));

const mainMjs = read('desktop/main.mjs');
ok(!/crashReporter|setUploadToServer/.test(mainMjs) && !/openExternal\s*\(/.test(mainMjs), 'khong bat crashReporter, khong mo lien ket ra trinh duyet');

/* --------------------------------------------- 2. Chốt an toàn của Electron */

const security = [
  [/contextIsolation:\s*true/, 'contextIsolation: true'],
  [/nodeIntegration:\s*false/, 'nodeIntegration: false'],
  [/sandbox:\s*true/, 'sandbox: true'],
];
const missing = security.filter(([re]) => !re.test(mainMjs)).map(([, label]) => label);
ok(!missing.length, 'cua so Electron giu ba chot an toan', `thieu: ${missing.join(', ')}`);

const serverMjs = read('desktop/server.mjs');
ok(/listen\(port = 0, host = '127\.0\.0\.1'\)/.test(serverMjs), 'may chu noi bo chi nghe 127.0.0.1 (may khac khong vao duoc)');

const updateMjs = read('desktop/update.mjs');
ok(/sha256/i.test(updateMjs) && /khong khớp manifest|không khớp manifest/i.test(updateMjs), 'ban cap nhat phai khop SHA-256 truoc khi chay');

/* --------------------------------------------- 3. Không mang hồ sơ khách hàng */

/* Dữ liệu đi **ra ngoài** tới máy người khác qua `extraResources`: mỗi mục
   `from → to` được đóng vào mọi file cài. `public/` không nằm trong danh sách
   ấy nhưng Vite chép nguyên nó vào `dist/`, nên nó cũng là một đường ra.
   Phải soi **mọi** mục, không chỉ mục `data/`: trước đây chỉ soi `data/`, nên
   khi `data/` bị bỏ khỏi `extraResources` thì phép kiểm xanh ngay trong lúc
   `public/data/*.json` vẫn đi theo bản cài. Và soi cái **thật sự** được đóng,
   tức sau khi áp `filter` của từng mục. */
const DOC_EXT = 'xlsx|xlsm|xls|csv|pdf|docx?|pptx?|png|jpe?g';
const DOC = new RegExp(`[.](${DOC_EXT})$`, 'i');

/* Dịch glob của electron-builder sang RegExp — chỉ phần dự án đang dùng:
   `**​/` là "không hoặc nhiều đoạn", `**` là "mọi thứ", `*` là "trong một đoạn".
   Mẫu có cú pháp ngoài tầm (?, [], {}) thì coi như KHÔNG loại trừ được gì:
   thà đỏ oan còn hơn báo xanh sai về đường dữ liệu đi ra ngoài. */
const unsupported = (pat) => ['?', '[', ']', '{', '}'].some((ch) => pat.includes(ch));
const globToRe = (pat) => new RegExp(`^${pat
  .split('**/').join('\u0001')
  .split('**').join('\u0002')
  .split('*').join('\u0003')
  .split('.').join('\u0004')
  .split('\u0001').join('(?:.*/)?')
  .split('\u0002').join('.*')
  .split('\u0003').join('[^/]*')
  .split('\u0004').join('[.]')}$`);

/* `public/` đứng trước `dist/` để một tệp đi qua cả hai được quy về **nguồn**,
   không báo hai lần. */
const shipRoots = [
  { dir: 'public', filter: ['**/*'], label: 'public/ (Vite chep vao dist/)' },
  ...(pkg.build?.extraResources || []).map((e) => ({
    dir: e.from, filter: e.filter, label: `extraResources ${e.from} -> ${e.to}`,
  })),
];

/* Mã đã đóng gói là **mã**, không phải dữ liệu: quét chuỗi trong bundle sẽ báo
   oan hàng loạt. Tài liệu theo đuôi thì vẫn bắt ở mọi nơi, kể cả trong `dist/`. */
const BUNDLE = /[.](js|mjs|cjs|css|map|html|svg)$/i;
const TEXT_DATA = /[.](json|txt|md|csv)$/i;

/* Hình dạng tên tài liệu. Ký tự ngay trước dấu chấm phải **không phải khoảng
   trắng**: tên tệp thật không kết thúc bằng khoảng trắng, còn văn xuôi thì có
   ("… file Tracking .xlsm", "(CSV, .xls") — không siết chỗ này là báo oan mọi
   ghi chú phát hành. Dò theo *hình dạng*, không theo tên khách hàng cụ thể:
   tên khách hàng không được nằm trong mã nguồn. */
const NAME_IN_TEXT = new RegExp(
  `[^"\\\\/:*?<>|\\s]([^"\\\\/:*?<>|]*[^"\\\\/:*?<>|\\s])?[.](${DOC_EXT})`, 'gi');

/* Bản ghi của người dùng, chỉ áp cho **store của app** (`server.mjs` ghi
   `{ app: 'Ti-MAT', storeType, … }`). Không áp cho manifest phát hành: chúng
   cũng là JSON có mảng, mà không phải dữ liệu người dùng. Store đi theo bản
   cài phải rỗng bản ghi — rỗng thì app tự tạo lại (`server.mjs`: thiếu file
   thì trả `emptyStore`), nên không mất gì. */
const countRecords = (node) => {
  if (Array.isArray(node)) {
    const objs = node.filter((v) => v && typeof v === 'object');
    return objs.length + objs.reduce((sum, v) => sum + countRecords(v), 0);
  }
  if (node && typeof node === 'object') {
    return Object.values(node).reduce((sum, v) => sum + countRecords(v), 0);
  }
  return 0;
};

const badPatterns = [];
const shipped = [];
const fromPublic = new Set();

for (const root of shipRoots) {
  const abs = path.join(ROOT, root.dir);
  if (!existsSync(abs)) continue;
  const raw = root.filter && root.filter.length ? root.filter : ['**/*'];
  const pats = raw.map((p) => (p.startsWith('!') ? { neg: true, pat: p.slice(1) } : { neg: false, pat: p }));
  pats.filter((p) => unsupported(p.pat)).forEach((p) => badPatterns.push(`${root.label}: ${p.pat}`));
  const pos = pats.filter((p) => !p.neg).map((p) => globToRe(p.pat));
  const neg = pats.filter((p) => p.neg).map((p) => globToRe(p.pat));

  for (const full of walk(abs)) {
    const inside = path.relative(abs, full).split(path.sep).join('/');
    if (!pos.some((re) => re.test(inside)) || neg.some((re) => re.test(inside))) continue;
    /* Tệp của `public/` đi qua `dist/`: đã kể ở nguồn thì không kể lại. */
    if (root.dir === 'dist' && fromPublic.has(inside)) continue;
    const where = `${root.dir}/${inside}`;
    const note = (what) => shipped.push(`${where} (${what})`);

    if (DOC.test(inside)) {
      if (root.dir === 'public') fromPublic.add(inside);
      note('tai lieu');
      continue;
    }
    if (BUNDLE.test(inside) || !TEXT_DATA.test(inside)) continue;

    const text = readFileSync(full, 'utf8');
    const names = text.match(NAME_IN_TEXT) || [];
    if (names.length) {
      if (root.dir === 'public') fromPublic.add(inside);
      note(`nhac ten tai lieu ${names.length} lan`);
      continue;
    }
    if (!/[.]json$/i.test(inside)) continue;
    let store;
    try { store = JSON.parse(text); } catch {
      if (root.dir === 'public') fromPublic.add(inside);
      note('khong doc duoc JSON — khong the khang dinh la rong');
      continue;
    }
    if (!store || store.app !== 'Ti-MAT' || !store.storeType) continue;
    const n = countRecords(store);
    if (n) {
      if (root.dir === 'public') fromPublic.add(inside);
      note(`${n} ban ghi nguoi dung`);
    }
  }
}

ok(!badPatterns.length && !shipped.length,
  'ban cai khong mang theo tai lieu du an (moi duong ra)',
  badPatterns.length
    ? `khong doc duoc mau loc:\n     - ${badPatterns.join('\n     - ')}\n     Khong the khang dinh ban cai sach.`
    : `${shipped.length} muc se di theo moi ban cai:\n     - ${shipped.slice(0, 6).join('\n     - ')}${shipped.length > 6 ? `\n     … va ${shipped.length - 6} muc khac` : ''}\n     Loai khoi extraResources.filter, hoac bo khoi public/.`);

/* Git có ba chỗ phải soi, không phải một.
   `git rm --cached` chỉ dọn **chỉ mục**; tệp vẫn nằm nguyên trong **lịch sử**, và
   lần upload sau vẫn lọt vào nếu **luật bỏ qua** chưa che. Gộp ba chuyện ấy vào
   một phép kiểm thì phép kiểm sẽ xanh ngay khi mới dọn được một phần ba. */
const UPLOADS = 'data/uploads/';
const gitRun = (args) => {
  const r = spawnSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  return { status: r.error ? -1 : r.status, out: r.stdout || '', err: r.error ? String(r.error.message) : (r.stderr || '') };
};
const zsplit = (text) => text.split('\0').map((t) => t.trim()).filter(Boolean);
const firstLine = (text) => text.trim().split('\n')[0];

/* Không phải repo git thì ba phép kiểm này vô nghĩa (bản giải nén, bản phát hành).
   Nhưng *có* `.git` mà không soi được thì phải đỏ: không xác minh được thì không
   được báo xanh — đó là lúc hồ sơ dễ lọt mà không ai thấy. */
const repoProbe = gitRun(['rev-parse', '--git-dir']);
const dotGit = existsSync(path.join(ROOT, '.git'));
if (repoProbe.status === -1 && dotGit) {
  ok(false, 'soi duoc repo git de kiem tai lieu du an',
    `co .git nhung khong chay duoc git: ${firstLine(repoProbe.err)}`);
} else if (repoProbe.status !== 0) {
  console.log('SKIP ba phep kiem git (thu muc nay khong phai repo git)');
} else {
  /* 3a. Chỉ mục — thư mục uploads không được có *bất kỳ* tệp nào.
     Không chỉ tài liệu: một ghi chú .txt cạnh hồ sơ vẫn là dữ liệu dự án. */
  const idx = gitRun(['ls-files', '-z', '--', 'data']);
  const files = zsplit(idx.out);
  const inUploads = files.filter((f) => f.startsWith(UPLOADS));
  const docsElsewhere = files.filter((f) => DOC.test(f) && !f.startsWith(UPLOADS));
  const trackedNow = [...inUploads, ...docsElsewhere];
  ok(idx.status === 0 && !trackedNow.length,
    'git khong theo doi tai lieu du an trong data/ (chi muc)',
    idx.status !== 0
      ? `khong doc duoc chi muc git: ${firstLine(idx.err)}`
      : `${trackedNow.length} file dang bi theo doi:\n     - ${trackedNow.slice(0, 6).join('\n     - ')}${trackedNow.length > 6 ? `\n     … va ${trackedNow.length - 6} file khac` : ''}\n     Go khoi chi muc: git rm --cached -r -- '${UPLOADS}'`);

    /* 3a-bis. Store của app bị git theo dõi phải **rỗng bản ghi**.
       Ở chế độ dev, `projectDataRoot()` trả về gốc repo và plugin `/api/store/*`
       của vite ghi thẳng vào store — nên một store nằm trong git nghĩa là một
       phiên dev có thể lặng lẽ đẩy dữ liệu dự án vào commit. Store rỗng thì app
       tự tạo lại (`server.mjs`: thiếu file thì trả `emptyStore`), nên giữ nó
       ngoài git không mất gì.
       Soi **mọi** tệp được theo dõi, không chỉ trong `data/`: `public/data/`
       từng mang một store y như vậy và nó đi theo cả bản cài. Nhận dạng theo
       chữ ký của chính app (`app: 'Ti-MAT'` + `storeType`), không theo tên
       khách hàng — tên khách hàng không được nằm trong mã nguồn. */
    const jsonTracked = zsplit(gitRun(['ls-files', '-z']).out).filter((f) => /[.]json$/i.test(f));
    const storeErrors = [];
    const storesWithRecords = [];
    jsonTracked.forEach((f) => {
      /* Đọc bản **trong chỉ mục** (`:<path>`), vì "bị theo dõi" là chuyện của
         chỉ mục — tệp có thể đã bị xoá khỏi cây làm việc mà vẫn còn trong git. */
      const blob = gitRun(['show', `:${f}`]);
      if (blob.status !== 0) { storeErrors.push(`${f}: ${firstLine(blob.err)}`); return; }
      let parsed;
      try { parsed = JSON.parse(blob.out); } catch { return; } /* không phải JSON hợp lệ thì không phải store */
      if (!parsed || parsed.app !== 'Ti-MAT' || !parsed.storeType) return;
      const n = countRecords(parsed);
      if (n) storesWithRecords.push(`${f} (storeType ${parsed.storeType}, ${n} ban ghi nguoi dung)`);
    });
    ok(!storeErrors.length && !storesWithRecords.length,
      'store cua app bi git theo doi phai rong ban ghi',
      storeErrors.length
        ? `khong doc duoc tu chi muc:\n     - ${storeErrors.join('\n     - ')}`
        : `${storesWithRecords.length} store mang ban ghi nguoi dung:\n     - ${storesWithRecords.join('\n     - ')}\n     Go khoi chi muc: git rm --cached -- <duong dan>, roi them vao .gitignore.`);

  /* 3b. Lịch sử — tên khách hàng còn trong commit cũ thì repo vẫn mang hồ sơ,
     dù `git ls-files` đã sạch. Chép repo cho ai là chép luôn cả chỗ này. */
  const hist = gitRun(['log', '--all', '--pretty=format:', '--name-only', '-z', '--', UPLOADS]);
  /* Repo chưa có commit nào: git log báo lỗi, coi như lịch sử rỗng. */
  const emptyHistory = hist.status !== 0 && /does not have any commits|unknown revision/i.test(hist.err);
  const everTracked = new Set(zsplit(hist.out).filter((f) => f.startsWith(UPLOADS)));

  /* `git log --all` chỉ đi theo **commit**. Ref trỏ thẳng vào một `tree` thì nó
     lặng lẽ bỏ qua — mà ref như thế vẫn neo blob sống qua `gc`, vẫn đi theo mỗi
     lần chép repo, và vẫn trích được tệp ra. Công cụ ngoài có đặt ref kiểu này
     (`refs/codex/turn-diffs/…` là ảnh chụp cả cây dự án). Nên phải soi MỌI ref,
     không chỉ nhánh và tag. */
  const refs = gitRun(['for-each-ref', '--format=%(objecttype) %(objectname) %(refname)']);
  const pinnedBy = new Map();
  if (refs.status === 0) {
    refs.out.split('\n').map((l) => l.trim()).filter(Boolean).forEach((line) => {
      const [type, oid, ...rest] = line.split(' ');
      if (type === 'commit') return; /* đã nằm trong git log --all */
      const ls = gitRun(['ls-tree', '-r', '-z', '--name-only', oid, '--', UPLOADS]);
      zsplit(ls.out).filter((f) => f.startsWith(UPLOADS)).forEach((f) => {
        everTracked.add(f);
        if (!pinnedBy.has(f)) pinnedBy.set(f, rest.join(' '));
      });
    });
  }
  const ever = [...everTracked];
  const pinNote = pinnedBy.size
    ? `\n     Trong do ${pinnedBy.size} duong dan bi ref ngoai nhanh/tag neo lai, vi du:\n     - ${[...pinnedBy.entries()].slice(0, 2).map(([f, r]) => `${f}\n       <- ${r}`).join('\n     - ')}`
    : '';
  ok((hist.status === 0 || emptyHistory) && refs.status === 0 && !ever.length,
    'khong con tai lieu du an nao trich duoc tu repo (lich su + moi ref)',
    hist.status !== 0 && !emptyHistory
      ? `khong doc duoc lich su git: ${firstLine(hist.err)}`
      : refs.status !== 0
        ? `khong liet ke duoc ref: ${firstLine(refs.err)}`
        : `${ever.length} duong dan con trich duoc:\n     - ${ever.slice(0, 6).join('\n     - ')}${ever.length > 6 ? `\n     … va ${ever.length - 6} duong dan khac` : ''}${pinNote}\n     Viet lai lich su va/hoac xoa ref neo — phai co user duyet.`);

  /* 3c. Luật bỏ qua — chặn lần sau. Dò bằng chính git, không đọc .gitignore bằng mắt:
     luật nằm rải ở .gitignore, info/exclude, core.excludesFile. */
  const PROBES = [
    `${UPLOADS}9999999999999/tracking/khach-hang-REV01.xlsx`,
    `${UPLOADS}9999999999999/form/khach-hang-FORM.xlsx`,
    `${UPLOADS}9999999999999/spec/khach-hang-spec.pdf`,
    `${UPLOADS}9999999999999/images/anh.png`,
    `${UPLOADS}9999999999999/pmtk/anh.png`,
    `${UPLOADS}9999999999999/ghi-chu.txt`,
  ];
  const probeErrors = [];
  const notIgnored = PROBES.filter((probe) => {
    const r = gitRun(['check-ignore', '-q', '--no-index', '--', probe]);
    if (r.status === 0) return false;
    if (r.status === 1) return true;
    probeErrors.push(`${probe}: ${firstLine(r.err)}`);
    return true;
  });
  ok(!notIgnored.length,
    'luat bo qua da che ca data/uploads/ (upload lan sau khong lot vao duoc)',
    probeErrors.length
      ? `git check-ignore loi:\n     - ${probeErrors.join('\n     - ')}`
      : `${notIgnored.length} duong dan van add duoc:\n     - ${notIgnored.join('\n     - ')}\n     Them vao .gitignore: ${UPLOADS}`);
}

/* --------------------------------------------- 4. Cảnh báo (không tính là hỏng) */

if (depNames.includes('tesseract.js')) {
  const used = codeFiles.some((f) => /tesseract/.test(readFileSync(f, 'utf8')));
  warn.push(`tesseract.js con trong dependencies${used ? '' : ' nhung khong file nao trong ban dong goi dung toi'} — thu vien nay tai du lieu nhan dang chu tu mang khi chay.`);
}
const distDir = path.join(ROOT, 'dist', 'assets');
if (existsSync(distDir)) {
  const bundled = walk(distDir).filter((f) => f.endsWith('.js') && /tesseract/i.test(readFileSync(f, 'utf8'))).map(rel);
  if (bundled.length) warn.push(`ban dong goi co chua tesseract: ${bundled.join(', ')}`);
}

if (warn.length) console.log(`\nCANH BAO (khong tinh la hong):\n - ${warn.join('\n - ')}`);
console.log(`\n${pass}/${pass + fail} dat`);
process.exit(fail ? 1 : 0);
