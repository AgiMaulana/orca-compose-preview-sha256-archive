import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createHash, randomUUID } from 'node:crypto';

const hash = value => createHash('sha256').update(value).digest('hex');
const base = process.platform === 'darwin' ? path.join(os.homedir(), 'Library', 'Caches')
  : process.platform === 'win32' ? process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local')
    : process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache');
const directory = process.env.ORCA_COMPOSE_PREVIEW_CACHE_DIR || path.join(base, 'orca-compose-preview');
const indexFile = path.join(directory, 'index.json');
const ignored = new Set(['.git', '.gradle', '.idea', '.kotlin', '.android', '.cxx', '.cache', 'build', 'node_modules', 'out', 'target']);
const hiddenInputs = new Set(['.java-version', '.sdkmanrc', '.tool-versions', '.androidconfig']);
const maxBytes = 512 * 1024 * 1024, maxAge = 30 * 24 * 60 * 60_000;
let records, queue = Promise.resolve();
const serial = fn => { const result = queue.then(fn); queue = result.catch(() => {}); return result; };

// Include paths and filesystem change times as well as sizes. This catches edits,
// additions and deletions without reading every asset on each sidebar refresh.
export async function inputStamp(root, tools) {
  const digest = createHash('sha256').update(JSON.stringify(tools));
  async function walk(dir) {
    const entries = (await fs.readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name));
    for (let i = 0; i < entries.length; i += 64) {
      const batch = entries.slice(i, i + 64);
      const stats = await Promise.all(batch.map(async e => {
        if (ignored.has(e.name) || (e.name.startsWith('.') && !hiddenInputs.has(e.name))) return null;
        if (e.isDirectory()) return { dir: true };
        if (!e.isFile()) return null;
        try { return await fs.stat(path.join(dir, e.name), { bigint: true }); } catch { return null; }
      }));
      for (let j = 0; j < batch.length; j++) {
        const stat = stats[j]; if (!stat) continue;
        const full = path.join(dir, batch[j].name);
        const rel = path.relative(root, full);
        if (stat.dir) { await walk(full); }
        else {
          if (!/(^|[\\/])(src|res|assets|resources)([\\/]|$)/.test(rel) &&
              !hiddenInputs.has(path.basename(rel)) &&
              !/\.(kt|kts|java|xml|gradle|properties|toml|json|ya?ml|pro|jar|aar)$/i.test(rel)) continue;
          digest.update(`F\0${rel}\0${stat.size}\0${stat.mtimeNs}\0${stat.ctimeNs}\0`);
        }
      }
    }
  }
  await walk(root);
  return digest.digest('hex');
}

export function cacheKey(workspace, file, name, settings) {
  return hash(JSON.stringify([workspace, file.path, file.target.root, file.target.reference, name,
    settings.androidExecutable || '', settings.javaHome || '', settings.buildVariant || '']));
}

async function load() {
  if (records) return;
  await fs.mkdir(directory, { recursive: true });
  try { records = JSON.parse(await fs.readFile(indexFile, 'utf8')); }
  catch { records = {}; }
}
async function save() {
  const temp = indexFile + '.' + randomUUID();
  await fs.writeFile(temp, JSON.stringify(records));
  await fs.rename(temp, indexFile);
}
async function remove(key) {
  const record = records[key]; if (!record) return;
  delete records[key];
  await Promise.all(record.images.map(i => fs.rm(path.join(directory, i.blob), { force: true })));
}
async function trim() {
  const entries = Object.entries(records).sort((a, b) => a[1].accessed - b[1].accessed);
  let size = entries.reduce((n, [, r]) => n + r.bytes, 0);
  for (const [key, record] of entries) {
    if (Date.now() - record.accessed > maxAge || size > maxBytes) { size -= record.bytes; await remove(key); }
  }
}
export function hasCache(key, stamp) {
  return serial(async () => { await load(); return records[key]?.stamp === stamp && Date.now() - records[key].accessed <= maxAge; });
}
export function readCache(key, stamp) {
  return serial(async () => {
    await load(); const record = records[key];
    if (!record || record.stamp !== stamp || Date.now() - record.accessed > maxAge) return null;
    try {
      const images = await Promise.all(record.images.map(async i => ({ name: i.name, data: (await fs.readFile(path.join(directory, i.blob))).toString('base64') })));
      record.accessed = Date.now(); await save(); return images;
    } catch { await remove(key); await save(); return null; }
  });
}
export function writeCache(key, stamp, workspace, images) {
  return serial(async () => {
    await load(); const previous = records[key];
    const stored = []; let bytes = 0;
    try {
      for (const image of images) {
        const data = Buffer.from(image.data, 'base64');
        const blob = randomUUID() + '.png';
        await fs.writeFile(path.join(directory, blob), data);
        stored.push({ name: image.name, blob }); bytes += data.length;
      }
      records[key] = { stamp, workspace, images: stored, bytes, accessed: Date.now() };
      await trim(); await save();
      if (previous) await Promise.all(previous.images.map(i => fs.rm(path.join(directory, i.blob), { force: true }).catch(() => {})));
    } catch (e) {
      await Promise.all(stored.map(i => fs.rm(path.join(directory, i.blob), { force: true })));
      if (previous) records[key] = previous; else delete records[key];
      throw e;
    }
  });
}
export function clearCache(workspace) {
  return serial(async () => {
    await load();
    for (const [key, record] of Object.entries(records)) if (record.workspace === workspace) await remove(key);
    await save();
  });
}
