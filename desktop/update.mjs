import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { app, dialog, shell } from 'electron';
import { compareVersions as compareFolderVersions, findUpdate, readUpdateFolder, updateFolderCandidates } from './updateFolder.mjs';
import { backupStores, listBackups, readHistory, recordEvent, restoreBackup } from './updateHistory.mjs';

const UPDATE_SOURCE = 'update-source.json';
const DEFAULT_INTERVAL_MS = 6 * 60 * 60 * 1000;

function compareVersions(a, b) {
  const left = String(a || '0').split('.').map((part) => Number.parseInt(part, 10) || 0);
  const right = String(b || '0').split('.').map((part) => Number.parseInt(part, 10) || 0);
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    if ((left[index] || 0) > (right[index] || 0)) return 1;
    if ((left[index] || 0) < (right[index] || 0)) return -1;
  }
  return 0;
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function resolveManifestUrl() {
  if (process.env.TIMAT_UPDATE_MANIFEST) return process.env.TIMAT_UPDATE_MANIFEST;

  const userSourcePath = path.join(app.getPath('userData'), UPDATE_SOURCE);
  const userSource = readJson(userSourcePath);
  if (userSource?.manifestUrl) {
    const base = pathToFileURL(`${path.dirname(userSourcePath)}${path.sep}`);
    return new URL(userSource.manifestUrl, base).toString();
  }

  const resourceSourcePath = path.join(process.resourcesPath, 'updates', UPDATE_SOURCE);
  const resourceSource = readJson(resourceSourcePath);
  if (resourceSource?.manifestUrl) {
    const base = pathToFileURL(`${path.dirname(resourceSourcePath)}${path.sep}`);
    return new URL(resourceSource.manifestUrl, base).toString();
  }

  const bundledManifest = path.join(process.resourcesPath, 'updates', 'latest.json');
  if (fs.existsSync(bundledManifest)) return pathToFileURL(bundledManifest).toString();
  return null;
}

function parseUrl(value, base) {
  try {
    return new URL(value, base);
  } catch {
    return null;
  }
}

async function readTextFromUrl(url) {
  if (url.protocol === 'file:') return fs.promises.readFile(url, 'utf8');
  return new Promise((resolve, reject) => {
    const client = url.protocol === 'https:' ? https : http;
    const request = client.get(url, (response) => {
      if ([301, 302, 303, 307, 308].includes(response.statusCode) && response.headers.location) {
        response.resume();
        readTextFromUrl(new URL(response.headers.location, url)).then(resolve, reject);
        return;
      }
      if (response.statusCode !== 200) {
        response.resume();
        reject(new Error(`Manifest trả về ${response.statusCode}.`));
        return;
      }
      let raw = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => { raw += chunk; });
      response.on('end', () => resolve(raw));
    });
    request.on('error', reject);
  });
}

async function downloadFile(url, destination) {
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  if (url.protocol === 'file:') {
    await fs.promises.copyFile(url, destination);
    return destination;
  }

  return new Promise((resolve, reject) => {
    const client = url.protocol === 'https:' ? https : http;
    const file = fs.createWriteStream(destination);
    const request = client.get(url, (response) => {
      if ([301, 302, 303, 307, 308].includes(response.statusCode) && response.headers.location) {
        response.resume();
        file.close(() => fs.rmSync(destination, { force: true }));
        downloadFile(new URL(response.headers.location, url), destination).then(resolve, reject);
        return;
      }
      if (response.statusCode !== 200) {
        response.resume();
        file.close(() => fs.rmSync(destination, { force: true }));
        reject(new Error(`Installer trả về ${response.statusCode}.`));
        return;
      }
      response.pipe(file);
      file.on('finish', () => file.close(() => resolve(destination)));
    });
    request.on('error', (error) => {
      file.close(() => fs.rmSync(destination, { force: true }));
      reject(error);
    });
  });
}

async function sha256(file) {
  const hash = crypto.createHash('sha256');
  const stream = fs.createReadStream(file);
  for await (const chunk of stream) hash.update(chunk);
  return hash.digest('hex');
}

export async function checkForJsonUpdate({ silent = true } = {}) {
  if (!app.isPackaged && !process.env.TIMAT_UPDATE_MANIFEST) {
    if (!silent) dialog.showMessageBox({ type: 'info', message: 'Update chỉ chạy trong bản cài hoặc khi có TIMAT_UPDATE_MANIFEST.' });
    return { checked: false, reason: 'development' };
  }

  const source = resolveManifestUrl();
  if (!source) {
    if (!silent) dialog.showMessageBox({ type: 'info', message: 'Chưa cấu hình update-source.json cho Ti-MAT.' });
    return { checked: false, reason: 'no-manifest-source' };
  }

  try {
    const manifestUrl = parseUrl(source);
    if (!manifestUrl) throw new Error('Manifest URL không hợp lệ.');
    const manifest = JSON.parse(await readTextFromUrl(manifestUrl));
    const nextVersion = manifest.version;
    const currentVersion = app.getVersion();
    if (!nextVersion || compareVersions(nextVersion, currentVersion) <= 0) {
      if (!silent) dialog.showMessageBox({ type: 'info', message: `Ti-MAT đang ở phiên bản mới nhất (${currentVersion}).` });
      return { checked: true, update: false, version: currentVersion };
    }

    const installerUrl = parseUrl(manifest.url, manifestUrl);
    if (!installerUrl) throw new Error('Manifest thiếu URL installer hợp lệ.');
    const targetName = manifest.fileName || `Ti-MAT-Setup-${nextVersion}.exe`;
    const target = path.join(app.getPath('userData'), 'updates', targetName);
    await downloadFile(installerUrl, target);

    if (manifest.sha256) {
      const digest = await sha256(target);
      if (digest.toLowerCase() !== String(manifest.sha256).toLowerCase()) {
        fs.rmSync(target, { force: true });
        throw new Error('SHA-256 của installer không khớp manifest.');
      }
    }

    const result = await dialog.showMessageBox({
      type: 'info',
      buttons: ['Cài bản mới', 'Để sau'],
      defaultId: 0,
      cancelId: 1,
      message: `Ti-MAT có bản cập nhật ${nextVersion}`,
      detail: manifest.notes || 'Installer đã tải xong. Dữ liệu dự án nằm ngoài thư mục cài đặt và sẽ được giữ nguyên.',
    });

    if (result.response === 0) {
      await shell.openPath(target);
      app.quit();
    }
    return { checked: true, update: true, version: nextVersion, installer: target };
  } catch (error) {
    if (!silent) dialog.showMessageBox({ type: 'warning', message: 'Không kiểm tra được cập nhật Ti-MAT.', detail: error.message });
    return { checked: false, reason: error.message };
  }
}

export function startJsonUpdateChecks() {
  setTimeout(() => checkForJsonUpdate({ silent: true }), 4000);
  setInterval(() => checkForJsonUpdate({ silent: true }), DEFAULT_INTERVAL_MS);
}

/* ------------------------------------------------ cập nhật theo thư mục */

/*
 * Cách cập nhật mà người dùng thật sự làm.
 *
 * Không có manifest trên mạng, không có server phát hành: bản mới được tải về
 * một thư mục, và app phải tự thấy. Phần dưới đây là toàn bộ vòng đời của việc
 * ấy — tìm ở đâu, thấy gì, chụp lại dữ liệu trước khi cài, ghi vào nhật ký, và
 * quay lại bản cũ khi bản mới hỏng.
 */

function candidates() {
  return updateFolderCandidates({
    env: process.env,
    userData: app.getPath('userData'),
    resourcesPath: app.isPackaged ? process.resourcesPath : null,
    home: app.getPath('home'),
  });
}

export function updateStatus(dataRoot) {
  const current = app.getVersion();
  const found = findUpdate(current, candidates());
  return {
    current,
    folder: found.folder,
    source: found.source,
    searched: found.searched,
    builds: found.builds.map(({ path: full, ...rest }) => ({ ...rest, path: full })),
    update: found.update,
    history: readHistory(app.getPath('userData')),
    backups: listBackups(app.getPath('userData')).map(({ path: full, ...rest }) => rest),
    dataRoot,
  };
}

/**
 * Chạy một installer, sau khi đã chụp store lại.
 *
 * Dùng chung cho cả cập nhật lên và quay về bản cũ: cả hai đều là "chạy một
 * file cài khác với bản đang chạy", và cả hai đều xứng đáng có một bản chụp
 * trước đó. Quay về bản cũ mà không chụp thì lần quay lại tiếp theo không còn
 * gì để quay về.
 */
async function runInstaller(dataRoot, version, action) {
  const userData = app.getPath('userData');
  const found = findUpdate(app.getVersion(), candidates());
  const build = found.builds.find((item) => compareFolderVersions(item.version, version) === 0);
  if (!build) throw new Error(`Không thấy bản cài ${version} trong ${found.folder || 'thư mục cập nhật'}.`);
  if (!build.valid) {
    throw new Error(`${build.fileName} không phải file cài Windows hợp lệ (có thể tải dở). Tải lại rồi thử tiếp.`);
  }

  if (build.sha256) {
    const digest = await sha256(build.path);
    if (digest.toLowerCase() !== String(build.sha256).toLowerCase()) {
      throw new Error('SHA-256 của installer không khớp manifest — không cài.');
    }
  }

  const backup = backupStores(userData, dataRoot, { version: app.getVersion(), reason: action });
  recordEvent(userData, {
    action,
    from: app.getVersion(),
    to: build.version,
    installer: build.path,
    backup: backup?.id || null,
    notes: build.notes || [],
  });

  await shell.openPath(build.path);
  setTimeout(() => app.quit(), 1200);
  return { started: true, version: build.version, installer: build.path, backup: backup?.id || null };
}

export function createUpdateApi(dataRoot) {
  return {
    status: () => updateStatus(dataRoot),
    apply: ({ version }) => runInstaller(dataRoot, version, 'update'),
    rollback: ({ version }) => runInstaller(dataRoot, version, 'rollback'),
    restore: ({ id }) => restoreBackup(app.getPath('userData'), id, dataRoot),
    backup: () => backupStores(app.getPath('userData'), dataRoot, { version: app.getVersion(), reason: 'manual' }),
    reveal: () => {
      const found = findUpdate(app.getVersion(), candidates());
      const folder = found.folder || candidates()[0]?.folder;
      if (!folder) throw new Error('Chưa xác định được thư mục cập nhật.');
      fs.mkdirSync(folder, { recursive: true });
      shell.openPath(folder);
      return { folder };
    },
  };
}

/**
 * Nhắc bằng hộp thoại của hệ điều hành khi thấy bản mới.
 *
 * Biểu ngữ trong app là chỗ đọc kỹ; hộp thoại này là để **không bỏ lỡ**, kể cả
 * khi đang mở một tab khác. Chỉ nhắc một lần cho mỗi phiên bản trong một phiên
 * chạy — nhắc lại mỗi vài tiếng về cùng một bản là cách nhanh nhất để người
 * dùng học được phản xạ bấm "Để sau" mà không đọc.
 */
const announced = new Set();

export async function checkUpdateFolder({ silent = true, dataRoot } = {}) {
  const status = updateStatus(dataRoot);
  if (!status.update) {
    if (!silent) {
      dialog.showMessageBox({
        type: 'info',
        message: `Ti-MAT đang ở bản mới nhất (${status.current}).`,
        detail: status.folder
          ? `Đã tìm trong ${status.folder}.`
          : `Chưa thấy thư mục cập nhật. Đã tìm: ${status.searched.map((s) => s.folder).join(', ')}`,
      });
    }
    return status;
  }

  if (silent && announced.has(status.update.version)) return status;
  announced.add(status.update.version);

  const notes = (status.update.notes || []).slice(0, 6).map((line) => `• ${line}`).join('\n');
  const result = await dialog.showMessageBox({
    type: 'info',
    buttons: ['Cập nhật ngay', 'Để sau'],
    defaultId: 0,
    cancelId: 1,
    message: `Ti-MAT có bản ${status.update.version}`,
    detail: [
      `Đang chạy ${status.current}. Bản cài nằm ở ${status.folder}.`,
      notes,
      'Store dữ liệu được chụp lại trước khi cài; file nguồn đã tải lên không bị đụng tới.',
    ].filter(Boolean).join('\n\n'),
  });

  if (result.response === 0) await runInstaller(dataRoot, status.update.version, 'update');
  return status;
}

export function startUpdateWatch(dataRoot) {
  setTimeout(() => checkUpdateFolder({ silent: true, dataRoot }), 4000);
  setInterval(() => checkUpdateFolder({ silent: true, dataRoot }), 15 * 60 * 1000);
}
