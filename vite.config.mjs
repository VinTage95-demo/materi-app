import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { createApiMiddleware } from './desktop/server.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const resolve = (...parts) => path.resolve(...parts);

/*
 * Project data store and source-file store.
 *
 * Projects, Fix notes and uploaded source files must survive a browser change,
 * so they live in real project files under `data/`:
 *
 *   GET|PUT    /api/store/projects   -> data/timat-projects.json
 *   GET|PUT    /api/store/fix-notes  -> data/timat-fix-notes.json
 *   PUT|DELETE /api/upload           -> data/uploads/<project>/<kind>/<file>
 *   GET        /api/file             -> streams one uploaded file back
 *
 * Dev/preview and the Electron build share the same middleware in
 * `desktop/server.mjs`; do not fork this logic.
 */
function storePlugin() {
  let root = process.cwd();
  let middleware = createApiMiddleware(root);

  return {
    name: 'timat-store',
    configResolved(config) {
      root = config.root;
      middleware = createApiMiddleware(root);
    },
    configureServer(server) { server.middlewares.use(middleware); },
    configurePreviewServer(server) { server.middlewares.use(middleware); },
  };
}

export default defineConfig({
  plugins: [storePlugin()],
  /*
   * Hai entry, một repo. `/` là Ti-MAT, `/canvas.html` là bàn mapping.
   * Cả hai dùng chung `src/xlsx.js`, `src/tracking.js`, `src/matForm.js` —
   * logic đọc Excel và mô hình bốn vùng chỉ tồn tại một bản duy nhất.
   */
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        canvas: resolve(__dirname, 'canvas.html'),
      },
    },
  },
});
