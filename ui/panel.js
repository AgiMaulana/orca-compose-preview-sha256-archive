import { app, el, button, runButton, request, previewViewer } from './shared.js';
import { gallery } from './gallery.js';

const header = el('header'), list = el('section', undefined, 'file-list');
const preview = el('section', undefined, 'preview');
const activity = el('div', undefined, 'render-activity');
const previewButtons = new Map();
const key = (path, name) => JSON.stringify([path, name]);
let stopped = false, stopGallery = () => {};
function closePane() { stopped = true; stopGallery(); stopGallery = () => {}; viewer.detach(); preview.replaceChildren(); }
function start(path, name) { stopped = true; stopGallery(); stopGallery = () => {}; return viewer.start(path, name); }
const viewer = previewViewer(preview, result => {
  const b = previewButtons.get(key(result.path, result.name));
  if (b && (result.cached || result.stored)) {
    b.title = 'View cached preview ' + result.name; b.setAttribute('aria-label', b.title);
  }
}, closePane);
const refresh = button('Refresh', () => load(true));
const clear = button('Clear cache', async () => {
  clear.disabled = true;
  try { await request('cache.clear'); await load(false); }
  catch (e) { preview.replaceChildren(el('p', e.message, 'error')); }
  finally { clear.disabled = false; }
});
const actions = el('div', undefined, 'render-controls'); actions.append(refresh, clear);
header.append(el('h2', 'Compose Preview'), actions);
app.append(header, activity, preview, el('p', 'Browse Kotlin previews. Right-click a file to expand its previews.', 'muted'), list);
let expanded = new Set(), sequence = 0;

async function load(force = false) {
  const seq = ++sequence;
  list.replaceChildren(el('p', 'Scanning workspace…', 'muted'));
  try {
    const data = await request('files.list', { refresh: force });
    if (seq !== sequence) return;
    list.replaceChildren();
    previewButtons.clear();
    if (!data.files.length) list.append(el('p', 'No imported @Preview functions found. Save your Kotlin files and refresh.', 'muted'));
    for (const file of data.files) {
      const group = el('div', undefined, 'file-group');
      const row = el('div', undefined, 'file-row');
      const entries = el('div', undefined, 'entries');
      function toggle() {
        if (expanded.has(file.path)) expanded.delete(file.path);
        else {
          expanded.add(file.path);
          stopped = true; viewer.detach(); stopGallery();
          stopGallery = gallery(preview, file.path, file.previews, closePane);
        }
        draw();
      }
      const name = button(file.path, toggle);
      const open = button('Open', async () => {
        try { await request('file.open', { path: file.path }); } catch (e) { preview.replaceChildren(el('p', e.message, 'error')); }
      });
      function draw() {
        const visible = expanded.has(file.path);
        name.textContent = (visible ? '▾ ' : '▸ ') + file.path;
        name.setAttribute('aria-expanded', String(visible)); entries.hidden = !visible;
      }
      group.oncontextmenu = e => { e.preventDefault(); if (!expanded.has(file.path)) toggle(); };
      for (const p of file.previews) {
        const item = el('div', undefined, 'entry');
        const launch = runButton(() => start(file.path, p.name), p.name, p.cached);
        previewButtons.set(key(file.path, p.name), launch);
        item.append(launch, el('span', p.name + ' · L' + p.line));
        entries.append(item);
      }
      row.append(name, open); group.append(row, entries); list.append(group); draw();
    }
  } catch (e) { if (seq === sequence) list.replaceChildren(el('p', e.message, 'error')); }
}
async function syncActivity() {
  const job = stopped ? (await request('preview.current').catch(() => ({}))).job : await viewer.sync();
  activity.replaceChildren();
  if (job?.state === 'running') {
    activity.append(el('span', 'Rendering ' + job.name), button('Show render', () => viewer.show(job.id)));
  }
}
window.orca.on('workspace.changed', () => { expanded.clear(); load(true); syncActivity(); });
load(true);
syncActivity();
setInterval(syncActivity, 3000);
