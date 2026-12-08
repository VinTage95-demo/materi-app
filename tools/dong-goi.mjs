/*
 * Đóng gói Ti-MAT: dựng trên ổ D, phát hành vào `D:\Ti-MAT-Update`.
 *
 * Vì sao không dựng thẳng trong repo: repo nằm trong OneDrive, và mọi thư mục
 * ở đó là **cloud placeholder** (reparse point). Bộ phân giải native của
 * rolldown đi ngược lên tìm `node_modules` qua chuỗi reparse point ấy thì
 * không thấy gói nào — nó đẩy hết ra ngoài rồi báo "failed to resolve import".
 * Đo ngày 20/10 trên cùng một bộ gói, cùng một bản vite:
 *
 *   C:\Users\Admin\OneDrive\Documents\MAT →   81 module, hỏng
 *   D:\MAT-build                          → 2030 module, 9,3 giây
 *
 * Một gói giả hai dòng đặt trong `node_modules` của repo cũng không phân giải
 * được, nên không phải lỗi của gói nào. React vẫn chạy chỉ vì vite tự phân
 * giải nó, không qua bộ native.
 *
 * Nên: gương repo sang `D:\MAT-build`, nối `node_modules` dùng chung ở
 * `D:\MAT-deps\node_modules`, dựng ở đó, rồi chép `dist/` về lại repo để lần
 * chạy sau và `npm run desktop` vẫn dùng được.
 *
 *   node tools/dong-goi.mjs            # dựng + đóng gói + phát hành
 *   node tools/dong-goi.mjs --build    # chỉ dựng dist/, không đóng gói
 */
import { execFileSync, execSync } from 'node:child_process';
import { existsSync, mkdirSync, copyFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BUILD = 'D:\\MAT-build';
const DEPS = 'D:\\MAT-deps\\node_modules';
const PHAT_HANH = 'D:\\Ti-MAT-Update';
const chiDung = process.argv.includes('--build');

const chay = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: 'inherit', shell: true });

if (!existsSync(DEPS)) {
  throw new Error(`Chưa có ${DEPS}. Chuyển node_modules sang đó rồi nối lại:\n`
    + `  move node_modules ${DEPS}\n  mklink /J node_modules ${DEPS}`);
}

/*
 * 1. Gương mã nguồn sang ổ D. `/MIR` để file đã xoá bên repo cũng mất bên kia.
 *
 * Bỏ `data output tmp`: đó là kho dev, bản xuất thử và đồ tạm — có tài liệu
 * dự án khách hàng (đo 28/10: 3 tệp hồ sơ ở `build\Ti-MAT\data`, 2 ở
 * `output`). Không bước dựng / đóng gói nào đọc chúng, nên chép sang chỉ là
 * nhân thêm một bản hồ sơ khách. Lưu ý: `/XD` cũng loại thư mục ấy khỏi phép
 * dọn của `/MIR`, nên bản đã lỡ chép từ trước phải xoá tay một lần.
 */
console.log(`gương ${REPO} → ${BUILD}`);
mkdirSync(BUILD, { recursive: true });
try {
  execSync(`robocopy "${REPO}" "${BUILD}" /MIR /XD node_modules .git dist release data output tmp /XF *.exe /NFL /NDL /NJH /NJS /NP`, { stdio: 'pipe' });
} catch (error) {
  /* robocopy trả mã 0–7 là bình thường; từ 8 trở lên mới là lỗi thật. */
  if ((error.status ?? 0) >= 8) throw error;
}

/* 2. Nối node_modules dùng chung. */
if (!existsSync(path.join(BUILD, 'node_modules'))) {
  execSync(`mklink /J "${path.join(BUILD, 'node_modules')}" "${DEPS}"`, { stdio: 'pipe', shell: 'cmd.exe' });
}

/* 3. Dựng. */
console.log('dựng dist/ trên ổ D…');
chay('npm.cmd', ['run', 'build'], BUILD);

/* 4. Chép dist/ về repo, để `npm run desktop` và lần chạy sau vẫn dùng được. */
const chepThuMuc = (tu, den) => {
  mkdirSync(den, { recursive: true });
  readdirSync(tu).forEach((ten) => {
    const a = path.join(tu, ten);
    const b = path.join(den, ten);
    if (statSync(a).isDirectory()) chepThuMuc(a, b);
    else copyFileSync(a, b);
  });
};
chepThuMuc(path.join(BUILD, 'dist'), path.join(REPO, 'dist'));
console.log('đã chép dist/ về repo');

if (chiDung) process.exit(0);

/* 5. Đóng gói và phát hành vào đúng chỗ anh Vinh đã thống nhất. */
console.log(`đóng gói → ${PHAT_HANH}`);
chay('node', ['tools/stamp-manifest.mjs'], BUILD);
chay('npx.cmd', ['electron-builder', '--win', 'nsis', '--publish', 'never',
  `--config.directories.output=${PHAT_HANH}`], BUILD);
chay('node', ['tools/create-update-manifest.mjs', PHAT_HANH], BUILD);

/* 6. Manifest quay về repo để commit được. */
['latest.json', 'timat-update.json'].forEach((ten) => {
  const tu = path.join(PHAT_HANH, ten);
  if (existsSync(tu)) copyFileSync(tu, path.join(REPO, 'updates', ten));
});
console.log('xong · manifest đã về updates/');
