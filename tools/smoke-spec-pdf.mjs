import { app, BrowserWindow } from 'electron';
import { createServer } from 'vite';

const root = process.cwd();
const project = process.argv[2] || '1788236379878';
const spec = process.argv[3] || '260610_SDC_ID_DD_HOTEL-SA-REV02-Hard_Finishes_Specification_marked_up.pdf';
const codes = (process.argv[4] || 'SA-GL01,SA-GL02,SA-MT01').split(',').map((code) => code.trim()).filter(Boolean);

app.whenReady().then(async () => {
  const server = await createServer({
    root,
    configFile: false,
    server: { host: '127.0.0.1' },
    plugins: [(await import('../vite.config.mjs')).default.plugins[0]],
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
      if (message.startsWith('SMOKE:')) {
        clearTimeout(timeout);
        resolve(JSON.parse(message.slice(6)));
      }
    });
    const page = new URL('/tools/smoke-spec-pdf.html', base);
    page.searchParams.set('project', project);
    page.searchParams.set('spec', spec);
    page.searchParams.set('codes', codes.join(','));
    win.loadURL(page.toString());
  });

  console.log(JSON.stringify(result, null, 2));
  win.destroy();
  await server.close();
  app.quit();
});
