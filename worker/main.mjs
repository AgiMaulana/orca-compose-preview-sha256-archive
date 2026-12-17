import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { discoverPreviews } from './source.mjs';
import { buildEnvironment } from './java.mjs';

const ignored = new Set(['.git', '.gradle', '.idea', '.kotlin', '.android', 'build', 'node_modules', 'out', 'target', '.compose-preview']);
const jobs = new Map();
const indexes = new Map();
const children = new Set();

// Shared with the editor: identify a saved document without sending its contents.
export function fingerprint(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return `${s.length}:${h >>> 0}`;
}

async function exists(p) { try { await fs.access(p); return true; } catch { return false; } }
async function buildTarget(file, workspace) {
  let dir = path.dirname(file), moduleDir = null, root = null;
  while (true) {
    if (!moduleDir && (await exists(path.join(dir, 'build.gradle.kts')) || await exists(path.join(dir, 'build.gradle')))) moduleDir = dir;
    if (await exists(path.join(dir, 'settings.gradle.kts')) || await exists(path.join(dir, 'settings.gradle'))) { root = dir; break; }
    if (dir === workspace || path.dirname(dir) === dir) break;
    dir = path.dirname(dir);
  }
  root ||= workspace;
  const rel = moduleDir ? path.relative(root, moduleDir) : '';
  return { root, reference: rel ? ':' + rel.split(path.sep).join(':') : null };
}

async function scan(root) {
  const files = [];
  let visited = 0;
  async function walk(dir) {
    if (++visited > 30000) return;
    let entries; try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory() && !ignored.has(e.name) && !e.name.startsWith('.')) await walk(full);
      else if (e.isFile() && e.name.endsWith('.kt')) {
        try {
          const stat = await fs.stat(full); if (stat.size > 2_000_000) continue;
          const source = await fs.readFile(full, 'utf8');
          const previews = discoverPreviews(source); if (!previews.length) continue;
          files.push({ path: path.relative(root, full), previews, fingerprint: fingerprint(source), target: await buildTarget(full, root) });
        } catch { /* inaccessible or changed during scan */ }
      }
    }
  }
  await walk(root);
  return files.sort((a, b) => a.path.localeCompare(b.path));
}

async function workspace(orca) {
  const ctx = await orca.host.call('workspace.readContext', {});
  if (!ctx?.workspaceId) throw new Error('Open an Android project workspace first.');
  const { workspaces } = await orca.host.call('workspace.list', {});
  const ws = workspaces.find(w => w.id === ctx.workspaceId);
  if (!ws) throw new Error('Focused workspace is unavailable.');
  if (ws.hostId && ws.hostId !== 'local') throw new Error('Compose rendering currently requires a local workspace.');
  return ws;
}

async function index(orca, refresh = false) {
  const ws = await workspace(orca);
  let entry = indexes.get(ws.id);
  if (!entry || refresh) { entry = { ws, files: await scan(ws.path) }; indexes.set(ws.id, entry); }
  return entry;
}

async function executable(orca) {
  const { settings } = await orca.host.call('settings.get', {});
  const configured = String(settings.androidExecutable || '').trim();
  if (configured) return configured;
  const home = os.homedir();
  const roots = [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT, path.join(home, 'Library/Android/sdk'), path.join(home, 'Android/Sdk'), process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Android/Sdk')].filter(Boolean);
  for (const root of roots) {
    const p = path.join(root, 'cmdline-tools', 'latest', 'bin', process.platform === 'win32' ? 'android.bat' : 'android');
    if (await exists(p)) return p;
  }
  return process.platform === 'win32' ? 'android.bat' : 'android';
}

function run(exe, args, cwd, job, env) {
  return new Promise((resolve, reject) => {
    if (job.cancelled) return reject(new Error('Cancelled.'));
    // No shell interpolation: FQNs and paths are passed as separate arguments.
    let command = exe, argv = args, windowsVerbatimArguments = false;
    if (process.platform === 'win32' && /\.(bat|cmd)$/i.test(exe)) {
      if ([exe, ...args].some(s => /["&|<>^%!\r\n]/.test(s))) {
        return reject(new Error('The Android CLI batch launcher cannot accept shell metacharacters in paths.'));
      }
      command = process.env.ComSpec || 'cmd.exe';
      argv = ['/d', '/s', '/c', '"' + [exe, ...args].map(s => '"' + s + '"').join(' ') + '"'];
      windowsVerbatimArguments = true;
    }
    const child = spawn(command, argv, { cwd, windowsHide: true, windowsVerbatimArguments, shell: false, env });
    children.add(child); job.child = child;
    let stdout = '', stderr = '';
    const timer = setTimeout(() => { job.timedOut = true; child.kill(); }, 600000);
    child.stdout.on('data', b => { stdout = (stdout + b).slice(-2_000_000); });
    child.stderr.on('data', b => { stderr = (stderr + b).slice(-16000); });
    child.on('error', e => { clearTimeout(timer); children.delete(child); reject(new Error(`Cannot run Android CLI: ${e.message}. Set Android CLI executable in plugin settings.`)); });
    child.on('close', code => {
      clearTimeout(timer); children.delete(child); job.child = null;
      if (job.cancelled) reject(new Error('Cancelled.'));
      else if (job.timedOut) reject(new Error('Android CLI timed out.'));
      else if (code !== 0) reject(new Error(`Android CLI exited ${code}: ${stderr || stdout || 'No output'}`));
      else resolve(stdout);
    });
  });
}

async function pngFiles(dir) {
  const result = [];
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) result.push(...await pngFiles(p));
    else if (e.isFile() && e.name.toLowerCase().endsWith('.png')) result.push(p);
  }
  return result.sort();
}

async function render(orca, file, preview, job) {
  const exe = await executable(orca);
  const { settings } = await orca.host.call('settings.get', {});
  const env = await buildEnvironment(file.target.root, String(settings.javaHome || ''));
  const variant = String(settings.buildVariant || '').trim();
  if (variant && !/^[A-Za-z][A-Za-z0-9_]*$/.test(variant)) throw new Error('Invalid Android build variant in plugin settings.');
  const reference = file.target.reference || '';
  const makeRef = v => v ? [reference + '@' + v] : reference ? [reference] : [];
  let ref = makeRef(variant);
  job.phase = 'Discovering with Android CLI…';
  let listing;
  try {
    listing = await run(exe, ['preview', 'list', ...ref, '--format=text'], file.target.root, job, env);
  } catch (e) {
    // Flavored Android projects may have devDebug or stagingDebug instead of debug.
    const available = e.message.match(/Variant ['"]debug['"] does not exist[^\n]*Available variants:\s*([^\n]+)/i)?.[1]
      ?.split(',').map(s => s.trim()).filter(s => /^[A-Za-z][A-Za-z0-9_]*$/.test(s));
    const fallback = !variant && available && (available.find(v => v.toLowerCase() === 'devdebug') || available.find(v => /debug$/i.test(v)));
    if (!fallback) throw e;
    ref = makeRef(fallback);
    job.phase = `Discovering ${fallback} previews…`;
    listing = await run(exe, ['preview', 'list', ...ref, '--format=text'], file.target.root, job, env);
  }
  const tokens = listing.match(/[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+/g) || [];
  const matches = [...new Set(tokens.filter(t => t.endsWith('.' + preview.name) && (!preview.package || t.startsWith(preview.package + '.'))))];
  if (matches.length !== 1) throw new Error(matches.length ? 'Multiple compiled previews match this function. Use a unique preview function name.' : 'Preview not found in the compiled target. Save the file and check the Gradle module and Android CLI output.');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'orca-compose-'));
  try {
    job.phase = 'Building and rendering…';
    await run(exe, ['preview', 'render', ...ref, '--fqn=' + matches[0], '--output=' + dir, '--format=json'], file.target.root, job, env);
    const paths = await pngFiles(dir);
    if (!paths.length) throw new Error('Android CLI completed without producing a PNG.');
    job.images = await Promise.all(paths.map(async p => ({ name: path.basename(p), data: (await fs.readFile(p)).toString('base64') })));
    job.phase = 'Ready'; job.state = 'ready';
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
}

function prune() {
  const now = Date.now();
  for (const [id, job] of jobs) if (job.state !== 'running' && now - (job.finished || job.created) > 15 * 60_000) jobs.delete(id);
}

function describe(id, job) {
  return { id, name: job.name, path: job.path, workspace: job.workspace, state: job.state };
}

export default function activate(orca) {
  orca.panels.handle('files.list', async ({ refresh = false } = {}) => {
    const { ws, files } = await index(orca, refresh);
    return { workspace: ws.id, files: files.map(({ path, previews, fingerprint }) => ({ path, previews, fingerprint })) };
  });
  orca.panels.handle('document.find', async ({ fingerprint: fp }) => {
    const { ws, files } = await index(orca, true);
    const matches = files.filter(f => f.fingerprint === fp);
    return { workspace: ws.id, files: matches.map(({ path, previews, fingerprint }) => ({ path, previews, fingerprint })) };
  });
  orca.panels.handle('file.open', async ({ path: relative }) => {
    const { ws, files } = await index(orca);
    if (!files.some(f => f.path === relative)) throw new Error('File is no longer indexed. Refresh the list.');
    return orca.host.call('editor.open', { workspaceId: ws.id, path: relative.split(path.sep).join('/') });
  });
  orca.panels.handle('preview.start', async ({ path: relative, name }) => {
    prune();
    const { ws, files } = await index(orca, true);
    const file = files.find(f => f.path === relative);
    const preview = file?.previews.find(p => p.name === name);
    if (!preview) throw new Error('Preview no longer exists. Refresh the list.');
    const running = [...jobs].find(([, j]) => j.state === 'running');
    if (running) return { id: running[0], busy: true };
    // Keep only the latest result so reopening the sidebar can recover it.
    for (const [key, j] of jobs) if (j.state !== 'running') jobs.delete(key);
    const id = randomUUID();
    const job = { state: 'running', phase: 'Starting…', created: Date.now(), name, path: relative, workspace: ws.id };
    jobs.set(id, job);
    render(orca, file, preview, job)
      .catch(e => { job.state = job.cancelled ? 'cancelled' : 'error'; job.error = e.message; })
      .finally(() => { job.finished = Date.now(); });
    return { id, busy: false };
  });
  orca.panels.handle('preview.current', async () => {
    prune();
    const entries = [...jobs];
    const entry = entries.find(([, job]) => job.state === 'running') || entries.at(-1);
    return { job: entry ? describe(...entry) : null };
  });
  orca.panels.handle('preview.status', async ({ id }) => {
    const job = jobs.get(id); if (!job) throw new Error('Render session expired.');
    return {
      state: job.state,
      phase: job.phase,
      name: job.name,
      path: job.path,
      error: job.error ?? null,
      images: (job.images ?? []).map((img, i) => ({ name: img.name, index: i, length: img.data.length }))
    };
  });
  orca.panels.handle('preview.chunk', async ({ id, index: i, offset }) => {
    const image = jobs.get(id)?.images?.[i];
    if (!image || !Number.isSafeInteger(offset) || offset < 0) throw new Error('Invalid image request.');
    return { data: image.data.slice(offset, offset + 400000) };
  });
  orca.panels.handle('preview.cancel', async ({ id }) => {
    const job = jobs.get(id); if (job?.state === 'running') { job.cancelled = true; job.child?.kill(); }
    return {};
  });
  orca.panels.handle('preview.release', async ({ id }) => { if (jobs.get(id)?.state !== 'running') jobs.delete(id); return {}; });
  return () => { for (const child of children) child.kill(); };
}
