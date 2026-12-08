/*
 * Client for the project data stores served by the `timat-store` Vite plugin
 * (see `vite.config.mjs`).
 *
 * The stores are only reachable while the dev/preview server is running. Every
 * call reports whether the project file was actually used, so the UI can say
 * "saved to project file" or "browser only" truthfully instead of guessing.
 */

const STORE_ROUTE = '/api/store';
const UPLOAD_ROUTE = '/api/upload';
const FILE_ROUTE = '/api/file';

function uploadQuery(project, kind, name) {
  const params = new URLSearchParams({ project: String(project) });
  if (kind) params.set('kind', kind);
  if (name) params.set('name', name);
  return params.toString();
}

/** Send one source file to the project folder. Returns the name it was stored under. */
export async function uploadFile(project, kind, file) {
  try {
    const response = await fetch(`${UPLOAD_ROUTE}?${uploadQuery(project, kind, file.name)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: file,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.error) return { ok: false, reason: data.error || `server trả về ${response.status}` };
    return { ok: true, storedName: data.storedName, size: data.size };
  } catch (error) {
    return { ok: false, reason: error.message };
  }
}

/** URL of one stored source file, for <img src> and direct browser loads. */
export function fileUrl(project, kind, name) {
  return `${FILE_ROUTE}?${uploadQuery(project, kind, name)}`;
}

/** Read one stored source file back as bytes. */
export async function fetchFile(project, kind, name) {
  const response = await fetch(`${FILE_ROUTE}?${uploadQuery(project, kind, name)}`, { cache: 'no-store' });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || `Không đọc được file từ server (${response.status}).`);
  }
  return response.arrayBuffer();
}

/** Remove a whole project folder, or just one source kind inside it. */
export async function deleteUploads(project, kind) {
  try {
    await fetch(`${UPLOAD_ROUTE}?${uploadQuery(project, kind)}`, { method: 'DELETE' });
  } catch {
    // Best effort: losing the files matters less than blocking the UI action.
  }
}

/** Merge browser-local items with project-file items by id; the file wins on conflict. */
export function mergeById(fileItems = [], localItems = []) {
  const merged = new Map();
  localItems.forEach((item) => merged.set(item.id, item));
  fileItems.forEach((item) => merged.set(item.id, item));
  return [...merged.values()].sort((a, b) => Number(b.id) - Number(a.id));
}

export async function loadStore(name) {
  try {
    const response = await fetch(`${STORE_ROUTE}/${name}`, { headers: { Accept: 'application/json' } });
    if (!response.ok) return { available: false, reason: `store trả về ${response.status}` };
    const data = await response.json();
    if (data.error) return { available: false, reason: data.error };
    return { available: true, file: data.file, updatedAt: data.updatedAt, data };
  } catch (error) {
    // No dev server (static build, or server stopped): fall back to localStorage.
    return { available: false, reason: error.message };
  }
}

export async function saveStore(name, payload) {
  try {
    const response = await fetch(`${STORE_ROUTE}/${name}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!response.ok) return { available: false, reason: `store trả về ${response.status}` };
    const data = await response.json();
    if (data.error) return { available: false, reason: data.error };
    return { available: true, file: data.file, updatedAt: data.updatedAt };
  } catch (error) {
    return { available: false, reason: error.message };
  }
}
