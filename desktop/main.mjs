import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, Menu, shell } from 'electron';
import { createTiMatServer, moduleDir } from './server.mjs';
import { checkForJsonUpdate, checkUpdateFolder, createUpdateApi, startUpdateWatch } from './update.mjs';
import { watchTiVi } from './tivi.mjs';
import { startTiViSync } from './tiviSync.mjs';

const __dirname = moduleDir(import.meta.url);
const isDev = !app.isPackaged;

let serverHandle;
let mainWindow;

function copySeedData(seedRoot, dataRoot) {
  if (!fs.existsSync(seedRoot)) return;
  if (fs.existsSync(path.join(dataRoot, 'data'))) return;
  fs.mkdirSync(dataRoot, { recursive: true });
  fs.cpSync(seedRoot, path.join(dataRoot, 'data'), { recursive: true });
}

function projectDataRoot() {
  if (isDev) return path.resolve(__dirname, '..');
  const root = path.join(app.getPath('userData'), 'workspace');
  copySeedData(path.join(process.resourcesPath, 'seed-data'), root);
  return root;
}

function staticRoot() {
  if (isDev) return path.resolve(__dirname, '..', 'dist');
  return path.join(process.resourcesPath, 'app-dist');
}

function buildMenu() {
  return Menu.buildFromTemplate([
    {
      label: 'Ti-MAT',
      submenu: [
        {
          label: 'Kiểm tra cập nhật',
          click: () => checkUpdateFolder({ silent: false, dataRoot: projectDataRoot() }),
        },
        {
          label: 'Mở thư mục cập nhật',
          click: () => { try { createUpdateApi(projectDataRoot()).reveal(); } catch { /* nút này không đáng làm hỏng menu */ } },
        },
        {
          label: 'Kiểm tra cập nhật qua manifest (cũ)',
          click: () => checkForJsonUpdate({ silent: false }),
        },
        {
          label: 'Mở thư mục dữ liệu',
          click: () => shell.openPath(projectDataRoot()),
        },
        { type: 'separator' },
        { role: 'quit', label: 'Thoát' },
      ],
    },
    {
      label: 'Xem',
      submenu: [
        { role: 'reload', label: 'Tải lại' },
        { role: 'toggleDevTools', label: 'DevTools' },
        { type: 'separator' },
        { role: 'resetZoom', label: '100%' },
        { role: 'zoomIn', label: 'Phóng to' },
        { role: 'zoomOut', label: 'Thu nhỏ' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: 'Toàn màn hình' },
      ],
    },
  ]);
}

async function startServer() {
  const staticPath = staticRoot();
  if (!fs.existsSync(path.join(staticPath, 'index.html'))) {
    throw new Error(`Không thấy build UI tại ${staticPath}. Hãy chạy npm.cmd run build trước.`);
  }

  const dataRoot = projectDataRoot();
  serverHandle = createTiMatServer({
    dataRoot,
    staticRoot: staticPath,
    updates: createUpdateApi(dataRoot),
  });
  const address = await serverHandle.listen(0);
  return `http://${address.address}:${address.port}/`;
}

async function createWindow(url) {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1100,
    minHeight: 720,
    title: 'Ti-MAT',
    backgroundColor: '#111111',
    icon: path.resolve(__dirname, '..', 'public', 'timat-icon.svg'),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  await mainWindow.loadURL(url);
}

app.setName('Ti-MAT');
app.whenReady().then(async () => {
  Menu.setApplicationMenu(buildMenu());
  const url = await startServer();
  await createWindow(url);
  startUpdateWatch(projectDataRoot());
  /* Bật Ti-Vi ở nền, không chờ: cửa sổ Ti-MAT mở ngay, tri thức tự nối khi Ti-Vi lên. */
  if (process.env.TIMAT_NO_TIVI !== '1') {
    watchTiVi({ userData: app.getPath('userData') });
    /* Tri thức mới bên Ti-Note → tự sang Ti-Vi (chỉ đọc Ti-Note). Xem desktop/tiviSync.mjs. */
    startTiViSync({ userData: app.getPath('userData') });
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow(url);
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  if (serverHandle) serverHandle.close();
});
