/*
GAMETYPES-WORKER.JS

Copies custom or Lua 5.4 Studio .toml gametype files into the site's Origin
Private File System (/data/gametypes/<slug>.toml), where server_toml.c and
studio_runtime.c load them for Offline, LAN, or hosted Browser rooms.

Messages from the page: { type: 'add', files } or { type: 'remove', name }.
To the page: { type: 'done', count, names, bytes } or { type: 'error', message }.
*/

'use strict';

const MAXIMUM_GAMETYPE_BYTES = 256 * 1024;
const SLUG_RE = /^[A-Za-z0-9_-]{1,58}$/;
const COPY_CHUNK = 256 * 1024;

function normalizeGametypeFile(file) {
  if (!file || typeof file.name !== 'string') {
    throw new Error('Invalid gametype file selection.');
  }
  if (/[\\/]/.test(file.name) || file.name.includes('..')) {
    throw new Error(`${file.name}: path separators and parent traversal are not allowed.`);
  }
  const base = file.name;
  if (!base.toLowerCase().endsWith('.toml')) {
    throw new Error(`${base}: only .toml gametype files are accepted.`);
  }
  const slug = base.slice(0, -5);
  if (!SLUG_RE.test(slug)) {
    throw new Error(`${base}: filename stem must be 1..58 chars of [A-Za-z0-9_-].`);
  }
  if (typeof file.size === 'number' && file.size > MAXIMUM_GAMETYPE_BYTES) {
    throw new Error(`${base}: exceeds the 256 KB OpenCE gametype file limit.`);
  }
  return { filename: `${slug}.toml`, slug, file };
}

function validateGametypeFiles(list) {
  const seen = new Set();
  const entries = [];
  for (const file of list || []) {
    const entry = normalizeGametypeFile(file);
    if (!seen.has(entry.filename)) {
      seen.add(entry.filename);
      entries.push(entry);
    }
  }
  if (!entries.length) {
    throw new Error('No valid .toml gametype files chosen.');
  }
  return entries;
}

async function writeGametype(gametypesDir, entry) {
  const handle = await gametypesDir.getFileHandle(entry.filename, { create: true });
  const access = await handle.createSyncAccessHandle();
  try {
    access.truncate(0);
    let position = 0;
    while (position < entry.file.size) {
      const count = Math.min(COPY_CHUNK, entry.file.size - position);
      const bytes = new Uint8Array(await entry.file.slice(position, position + count).arrayBuffer());
      if (bytes.length !== count) throw new Error(`Could not read ${entry.filename}.`);
      let written = 0;
      while (written < count) {
        const result = access.write(bytes.subarray(written), { at: position + written });
        if (!result) throw new Error(`Could not write ${entry.filename}: storage full?`);
        written += result;
      }
      position += count;
    }
    access.flush();
  } finally {
    access.close();
  }
  return entry.file.size;
}

async function add(list) {
  const entries = validateGametypeFiles(list);
  const total = entries.reduce((sum, entry) => sum + (entry.file.size || 0), 0);
  const storage = await navigator.storage.getDirectory();
  if (navigator.storage.estimate) {
    const { quota, usage } = await navigator.storage.estimate();
    if (quota && quota - usage < total) {
      throw new Error('Insufficient browser storage quota for selected gametypes.');
    }
  }
  const dir = await storage.getDirectoryHandle('gametypes', { create: true });
  const names = [];
  let bytes = 0;
  for (const entry of entries) {
    bytes += await writeGametype(dir, entry);
    names.push(entry.filename);
  }
  return { count: entries.length, names, bytes };
}

async function remove(filename) {
  const entry = normalizeGametypeFile({ name: filename, size: 1 });
  const storage = await navigator.storage.getDirectory();
  const dir = await storage.getDirectoryHandle('gametypes', { create: true });
  await dir.removeEntry(entry.filename);
  return { count: 0, names: [entry.filename], bytes: 0 };
}

if (typeof onmessage !== 'undefined' || typeof WorkerGlobalScope !== 'undefined') {
  onmessage = async (event) => {
    try {
      const result = event.data.type === 'remove'
        ? await remove(event.data.name)
        : await add(event.data.files);
      postMessage({ type: 'done', ...result });
    } catch (error) {
      postMessage({ type: 'error', message: error && error.message ? error.message : String(error) });
    }
  };
}

if (typeof module !== 'undefined') {
  module.exports = {
    MAXIMUM_GAMETYPE_BYTES,
    normalizeGametypeFile,
    validateGametypeFiles,
  };
}
