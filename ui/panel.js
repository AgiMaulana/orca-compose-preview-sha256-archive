import { app, el, button, request, previewViewer } from './shared.js';

const header = el('header'), list = el('section', undefined, 'file-list');
const preview = el('section', undefined, 'preview');
const viewer = previewViewer(preview);
const refresh = button('Refresh', () => load(true));
header.append(el('h2', 'Compose Preview'), refresh);
app.append(header, preview, el('p', 'Browse Kotlin previews. Right-click a file to expand its previews.', 'muted'), list);
let expanded = new Set(), sequence = 0;

async function load(force = false) {
  const seq = ++sequence;
  list.replaceChildren(el('p', 'Scanning workspace…', 'muted'));
  try {
    const data = await request('files.list', { refresh: force });
    if (seq !== sequence) return;
    list.replaceChildren();
    if (!data.files.length) list.append(el('p', 'No imported @Preview functions found. Save your Kotlin files and refresh.', 'muted'));
    for (const file of data.files) {
      const group = el('div', undefined, 'file-group');
      const row = el('div', undefined, 'file-row');
      const entries = el('div', undefined, 'entries');
      function toggle() { if (expanded.has(file.path)) expanded.delete(file.path); else expanded.add(file.path); draw(); }
      const name = button(file.path, toggle);
      const open = button('Open', async () => {
        try { await request('file.open', { path: file.path }); } catch (e) { preview.replaceChildren(el('p', e.message, 'error')); }
      });
      function draw() {
        const visible = expanded.has(file.path);
        name.textContent = (visible ? '▾ ' : '▸ ') + file.path;
        name.setAttribute('aria-expanded', String(visible)); entries.hidden = !visible;
      }
      group.oncontextmenu = e => { e.preventDefault(); expanded.add(file.path); draw(); };
      for (const p of file.previews) {
        const item = el('div', undefined, 'entry');
        item.append(button('▶ Start', () => viewer.start(file.path, p.name)), el('span', p.name + ' · L' + p.line));
        entries.append(item);
      }
      row.append(name, open); group.append(row, entries); list.append(group); draw();
    }
  } catch (e) { if (seq === sequence) list.replaceChildren(el('p', e.message, 'error')); }
}
window.orca.on('workspace.changed', () => { expanded.clear(); load(true); viewer.sync(); });
load(true);
viewer.sync();
setInterval(() => viewer.sync(), 3000);
