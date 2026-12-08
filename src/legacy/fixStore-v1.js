/*
 * Client for the project-file Fix note store served by the `timat-fix-store`
 * Vite plugin (see `vite.config.js`).
 *
 * The store is only reachable while the dev/preview server is running. Every
 * call reports whether the project file was actually used, so the UI can say
 * "saved to project file" or "browser only" truthfully instead of guessing.
 */

const STORE_ROUTE = '/api/fix-store';

/** Merge browser-local notes with project-file notes by id; the file wins on conflict. */
export function mergeById(fileItems = [], localItems = []) {
  const merged = new Map();
  localItems.forEach((item) => merged.set(item.id, item));
  fileItems.forEach((item) => merged.set(item.id, item));
  return [...merged.values()].sort((a, b) => Number(a.id) - Number(b.id));
}

export async function loadFixStore() {
  try {
    const response = await fetch(STORE_ROUTE, { headers: { Accept: 'application/json' } });
    if (!response.ok) return { available: false, reason: `store trả về ${response.status}` };
    const data = await response.json();
    if (data.error) return { available: false, reason: data.error };
    return {
      available: true,
      file: data.file,
      updatedAt: data.updatedAt,
      fixNotes: data.fixNotes || [],
      comments: data.comments || [],
    };
  } catch (error) {
    // No dev server (static build, or server stopped): fall back to localStorage.
    return { available: false, reason: error.message };
  }
}

export async function saveFixStore({ fixNotes, comments }) {
  try {
    const response = await fetch(STORE_ROUTE, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fixNotes, comments }),
    });
    if (!response.ok) return { available: false, reason: `store trả về ${response.status}` };
    const data = await response.json();
    if (data.error) return { available: false, reason: data.error };
    return { available: true, file: data.file, updatedAt: data.updatedAt };
  } catch (error) {
    return { available: false, reason: error.message };
  }
}
