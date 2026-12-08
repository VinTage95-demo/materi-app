import { app, BrowserWindow } from 'electron';
import { createServer } from 'vite';

const root = process.cwd();
const project = process.argv[2] || '1788236379878';
const form = process.argv[3] || '8412_SAMR_MAT FORM.xlsx';

app.whenReady().then(async () => {
  const viteConfig = (await import('../vite.config.mjs')).default;
  const server = await createServer({
    root,
    configFile: false,
    server: { host: '127.0.0.1' },
    plugins: viteConfig.plugins,
  });
  await server.listen(0);
  const address = server.httpServer.address();
  const base = `http://${address.address}:${address.port}`;
  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      contextIsolation: false,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  const result = await new Promise((resolve) => {
    const timeout = setTimeout(() => resolve({ ok: false, error: 'timeout' }), 45000);
    win.webContents.on('console-message', (_event, _level, message) => {
      if (!message.startsWith('SMOKE:')) return;
      clearTimeout(timeout);
      resolve(JSON.parse(message.slice(6)));
    });
    const page = new URL('/tools/smoke-export-print-area.html', base);
    page.searchParams.set('project', project);
    page.searchParams.set('form', form);
    win.loadURL(page.toString());
  });

  console.log(JSON.stringify(result, null, 2));
  win.destroy();
  await server.close();
  app.quit();
});
