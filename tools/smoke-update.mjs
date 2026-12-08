import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  compareVersions, findUpdate, readUpdateFolder, updateFolderCandidates, versionFromFileName,
} from '../desktop/updateFolder.mjs';
import {
  backupStores, listBackups, readHistory, recordEvent, restoreBackup,
} from '../desktop/updateHistory.mjs';

/*
 * Kiểm phần lõi của cập nhật mà không cần cài app.
 *
 * Dựng một thư mục cập nhật giả với vài installer, rồi hỏi đúng những câu mà
 * người dùng sẽ hỏi: có bản mới không, bản nào, ghi chú gì, quay lại được bản
 * nào, và bản chụp dữ liệu có lấy lại đúng nội dung cũ không.
 */

const results = [];
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  results.push({ name, ok, got, want });
};

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'timat-update-'));
const folder = path.join(root, 'Ti-MAT-Update');
const userData = path.join(root, 'userData');
const dataRoot = path.join(root, 'workspace');

fs.mkdirSync(folder, { recursive: true });
fs.mkdirSync(path.join(dataRoot, 'data', 'uploads', 'p1'), { recursive: true });

// --- 1. Nhận diện phiên bản từ tên file
check('ten file -> phien ban', versionFromFileName('Ti-MAT Setup 0.9.3.exe'), '0.9.3');
check('ten khac thi bo qua', versionFromFileName('setup.exe'), null);
check('so sanh phien ban', [compareVersions('0.9.10', '0.9.9'), compareVersions('1.0', '1.0.0')], [1, 0]);

// --- 2. Thu muc co hai ban cai, khong co manifest
/* `MZ` la hai byte mo dau cua moi file thuc thi Windows. */
const exe = (extra) => Buffer.concat([Buffer.from('MZ'), Buffer.alloc(extra, 0)]);
fs.writeFileSync(path.join(folder, 'Ti-MAT Setup 0.9.2.exe'), exe(20));
fs.writeFileSync(path.join(folder, 'Ti-MAT Setup 0.9.3.exe'), exe(40));
fs.writeFileSync(path.join(folder, 'doc-khong-lien-quan.txt'), 'x');
let read = readUpdateFolder(folder);
check('chi nhan installer', read.builds.map((b) => b.version), ['0.9.3', '0.9.2']);
check('khong manifest van doc duoc', read.manifest, null);

// --- 3. Them manifest kieu Ti-Note
fs.writeFileSync(path.join(folder, 'timat-update.json'), JSON.stringify({
  version: '0.9.3',
  released: '2026-09-03',
  notes: ['Vung in bam theo form mau', 'Mapping khong con lech gia tri'],
}), 'utf8');
read = readUpdateFolder(folder);
check('ghi chu vao dung ban', read.builds[0].notes.length, 2);
check('ban cu khong muon ghi chu cua ban moi', read.builds[1].notes, []);
check('ngay phat hanh', read.builds[0].released, '2026-09-03');

// --- 4. Tim ban moi hon ban dang chay
/* fixed: [] — bai kiem khong duoc an phai thu muc that tren may dang chay. */
const candidates = updateFolderCandidates({ env: { TIMAT_UPDATE_DIR: folder }, userData, home: root, fixed: [] });
check('thu muc dau tien la cai duoc chi dinh', candidates[0].source, 'TIMAT_UPDATE_DIR');
check('dang chay 0.9.2 -> thay 0.9.3', findUpdate('0.9.2', candidates).update?.version, '0.9.3');
check('dang chay 0.9.3 -> khong co gi moi', findUpdate('0.9.3', candidates).update, null);
check('dang chay 1.0.0 -> khong lui ve ban cu', findUpdate('1.0.0', candidates).update, null);

// --- 4b. File tai do / file rac mang dung ten thi khong duoc moi cai
fs.writeFileSync(path.join(folder, 'Ti-MAT Setup 0.9.4.exe'), 'khong phai exe, chi la rac');
const withBroken = findUpdate('0.9.2', candidates);
check('file rac van hien trong danh sach', withBroken.builds.some((b) => b.version === '0.9.4'), true);
check('file rac bi danh dau khong hop le', withBroken.builds.find((b) => b.version === '0.9.4')?.valid, false);
check('khong moi cai file rac du no moi nhat', withBroken.update?.version, '0.9.3');
fs.rmSync(path.join(folder, 'Ti-MAT Setup 0.9.4.exe'));

/* --- 4c. Thu muc dau tien cu hon thu muc sau: KHONG duoc nuot ban moi
 *
 * Day la loi that tren may anh Vinh 20/10: D:\Ti-MAT-Update co that, ban moi
 * nhat trong do dung bang ban dang chay (1.3.30), nen app dung ngay o do va
 * khong bao gio nhin toi Downloads noi da co 1.3.31 va 1.3.32. App bao "dang
 * o ban moi nhat" - dung ve thu muc no nhin, sai ve may nay.
 */
const cu = path.join(root, 'cu');
const moi = path.join(root, 'moi');
fs.mkdirSync(cu, { recursive: true });
fs.mkdirSync(moi, { recursive: true });
const datExe = (dir, v) => fs.writeFileSync(path.join(dir, `Ti-MAT Setup ${v}.exe`), Buffer.from([0x4d, 0x5a, 0, 0]));
datExe(cu, '1.3.30');
datExe(moi, '1.3.31');
datExe(moi, '1.3.32');
const haiCho = [{ folder: cu, source: 'o D' }, { folder: moi, source: 'Downloads' }];

const ra = findUpdate('1.3.30', haiCho);
check('thu muc dau cu hon van thay duoc ban moi o thu muc sau', ra.update?.version, '1.3.32');
check('noi dung ban moi nam o thu muc nao', ra.source, 'Downloads');
check('ke ra da tim o dau va thay gi o tung cho',
  ra.searched.map((s) => `${s.source}:${s.newest}->${s.offers}`),
  ['o D:1.3.30->null', 'Downloads:1.3.32->1.3.32']);

/* Hoa nhau thi thu muc dung truoc thang - de ket qua khong doi theo thu tu doc dia. */
datExe(cu, '1.3.32');
check('hai cho cung co ban moi nhat thi cho dung truoc thang',
  findUpdate('1.3.30', haiCho).source, 'o D');

/* Khong cho nao co ban moi: van tra ve cho dung truoc de man hinh noi duoc. */
check('khong co ban moi thi van bao da tim o dau',
  [findUpdate('9.9.9', haiCho).update, findUpdate('9.9.9', haiCho).searched.length], [null, 2]);

// --- 5. Chup store, doi noi dung, roi khoi phuc
const storeFile = path.join(dataRoot, 'data', 'timat-projects.json');
fs.writeFileSync(storeFile, JSON.stringify({ projects: [{ id: 1, name: '010' }] }), 'utf8');
fs.writeFileSync(path.join(dataRoot, 'data', 'uploads', 'p1', 'nguon.xlsx'), 'nguon that');

const backup = backupStores(userData, dataRoot, { version: '0.9.2', reason: 'update' });
check('da chup store', backup?.files, ['timat-projects.json']);

fs.writeFileSync(storeFile, JSON.stringify({ projects: [] }), 'utf8');
check('store da bi lam hong', JSON.parse(fs.readFileSync(storeFile, 'utf8')).projects.length, 0);

const restored = restoreBackup(userData, backup.id, dataRoot);
check('khoi phuc dung noi dung', JSON.parse(fs.readFileSync(storeFile, 'utf8')).projects[0].name, '010');
check('khoi phuc co chup lai ban hien tai', typeof restored.safety, 'string');
check('file nguon khong bi dung toi',
  fs.readFileSync(path.join(dataRoot, 'data', 'uploads', 'p1', 'nguon.xlsx'), 'utf8'), 'nguon that');

// --- 6. Nhat ky
recordEvent(userData, { action: 'update', from: '0.9.2', to: '0.9.3' });
const history = readHistory(userData);
check('nhat ky moi nhat dung dau', history[0].action, 'update');
check('nhat ky giu ca lan khoi phuc', history.some((e) => e.action === 'restore'), true);
check('co it nhat hai ban luu', listBackups(userData).length >= 2, true);

fs.rmSync(root, { recursive: true, force: true });

const failed = results.filter((r) => !r.ok);
results.forEach((r) => console.log(`${r.ok ? 'OK  ' : 'SAI '} ${r.name}${r.ok ? '' : `  got=${JSON.stringify(r.got)} want=${JSON.stringify(r.want)}`}`));
console.log(`\n${results.length - failed.length}/${results.length} dat`);
process.exit(failed.length ? 1 : 0);
