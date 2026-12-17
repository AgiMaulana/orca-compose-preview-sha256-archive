import { app, el, button, runButton, request, fingerprint, previewViewer } from './shared.js';
import { gallery } from './gallery.js';
import { discoverPreviews } from '../worker/source.mjs';

const session = await window.orca.document.session();
const header = el('header');
const hint = el('p', 'Compose Preview · Save changes before starting a preview.', 'muted');
const layout = el('div', undefined, 'editor-layout');
const editor = el('section', undefined, 'code-editor');
const gutter = el('div', undefined, 'editor-gutter');
const surface = el('div', undefined, 'editor-surface');
const highlight = el('pre', undefined, 'highlight');
highlight.setAttribute('aria-hidden', 'true');
const input = el('textarea', undefined, 'code-input');
input.setAttribute('aria-label', 'Kotlin source');
input.spellcheck = false; input.wrap = 'off'; input.readOnly = session.readOnly;
const preview = el('section', undefined, 'preview');
let cachedFingerprint = '', cachedPath = '', cachedNames = new Set(), cacheTimer;
let stopGallery = () => {}, restored = false, always = false;
try { always = localStorage.getItem('compose-always-show') === 'true'; } catch {}
function closePane() {
  stopGallery(); stopGallery = () => {}; viewer.detach(); preview.replaceChildren();
  setPanePreference(false);
}
function setPanePreference(enabled) {
  always = enabled; pin.setAttribute('aria-pressed', String(enabled));
  try { localStorage.setItem('compose-always-show', String(enabled)); } catch {}
}
const viewer = previewViewer(preview, result => {
  if ((result.cached || result.stored) && cachedPath === result.path && cachedFingerprint === fingerprint(input.value)) {
    cachedNames.add(result.name); draw();
  }
}, closePane);
const actions = el('div', undefined, 'render-controls');
const pin = button('Preview Pane', () => {
  if (preview.childElementCount) closePane();
  else { setPanePreference(true); void showGallery(); }
});
pin.setAttribute('aria-pressed', String(always));
actions.append(pin);
header.append(hint, actions); surface.append(highlight, input); editor.append(gutter, surface);
layout.append(editor, preview); app.append(header, layout);

const keywords = new Set('package import as class object interface fun val var private public internal protected override suspend inline data sealed enum annotation companion const lateinit return if else when for while in is null true false this super try catch throw typealias'.split(' '));
function colorize(text) {
  const fragment = document.createDocumentFragment();
  const tokens = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|"""[\s\S]*?"""|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|@[\w.]+|\b[A-Za-z_]\w*\b|\b\d+(?:\.\d+)?\b/g;
  let end = 0;
  for (let match; (match = tokens.exec(text));) {
    fragment.append(document.createTextNode(text.slice(end, match.index)));
    const token = match[0];
    const kind = token.startsWith('//') || token.startsWith('/*') ? 'comment' : token.startsWith('"') || token.startsWith("'") ? 'string' : token.startsWith('@') ? 'annotation' : keywords.has(token) ? 'keyword' : /^\d/.test(token) ? 'number-token' : '';
    fragment.append(kind ? el('span', token, kind) : document.createTextNode(token));
    end = tokens.lastIndex;
  }
  fragment.append(document.createTextNode(text.slice(end) + '\n'));
  highlight.replaceChildren(fragment);
}

async function start(name) {
  const text = input.value;
  setPanePreference(true);
  stopGallery(); stopGallery = () => {};
  viewer.detach();
  preview.replaceChildren(el('p', 'Locating saved file…', 'muted'));
  try {
    const { files } = await request('document.find', { fingerprint: fingerprint(text) });
    if (input.value !== text) { preview.replaceChildren(el('p', 'Source changed. Save and start again.', 'muted')); return; }
    if (files.length !== 1) {
      preview.replaceChildren(el('p', files.length ? 'Several saved files have identical content. Start from the sidebar.' : 'Save this file in the active local workspace, then start again.', 'muted'));
      return;
    }
    const fp = fingerprint(text);
    if (cachedFingerprint !== fp) { cachedFingerprint = fp; cachedNames = new Set(); }
    cachedPath = files[0].path;
    await viewer.start(files[0].path, name);
  } catch (e) { preview.replaceChildren(el('p', e.message, 'error')); }
}

async function showGallery() {
  const text = input.value;
  stopGallery(); viewer.detach();
  preview.replaceChildren(el('p', 'Locating saved file…', 'muted'));
  try {
    const { files } = await request('document.find', { fingerprint: fingerprint(text) });
    if (input.value !== text) return;
    if (files.length !== 1) { preview.replaceChildren(el('p', 'Save and uniquely identify this file before opening previews.', 'muted')); return; }
    stopGallery = gallery(preview, files[0].path, files[0].previews, closePane);
  } catch (e) { preview.replaceChildren(el('p', e.message, 'error')); }
}

async function loadCacheHints() {
  const text = input.value, fp = fingerprint(text);
  if (!discoverPreviews(text).length) return;
  try {
    const { files } = await request('document.find', { fingerprint: fp });
    if (input.value !== text) return;
    cachedFingerprint = fp;
    cachedPath = files.length === 1 ? files[0].path : '';
    cachedNames = new Set(files.length === 1 ? files[0].previews.filter(p => p.cached).map(p => p.name) : []);
    draw();
    if (!restored && files.length === 1) {
      restored = true;
      const { job } = await request('preview.forFile', { path: files[0].path });
      if (input.value !== text || preview.childElementCount) return;
      if (always) void showGallery();
      else if (job?.state === 'running') viewer.show(job.id);
      else if (job?.state === 'ready' && cachedNames.has(job.name)) void viewer.start(files[0].path, job.name);
    }
  } catch { /* Start remains available when cache metadata cannot be read. */ }
}

function draw() {
  const text = input.value;
  const annotations = new Map(discoverPreviews(text).map(p => [p.line, p.name]));
  const fragment = document.createDocumentFragment();
  const count = text.split('\n').length;
  for (let i = 1; i <= count; i++) {
    const row = el('div', undefined, 'gutter-row');
    row.append(el('span', String(i), 'number'));
    const action = el('span', undefined, 'action');
    if (annotations.has(i)) {
      const name = annotations.get(i);
      const cached = cachedFingerprint === fingerprint(text) && cachedNames.has(name);
      const button = runButton(() => start(name), name, cached);
      action.append(button);
    }
    row.append(action); fragment.append(row);
  }
  gutter.replaceChildren(fragment); colorize(text); syncScroll();
}
function syncScroll() {
  gutter.scrollTop = input.scrollTop;
  highlight.scrollTop = input.scrollTop; highlight.scrollLeft = input.scrollLeft;
}
input.value = session.value;
input.addEventListener('scroll', syncScroll);
input.addEventListener('input', () => {
  session.change(input.value); draw();
  clearTimeout(cacheTimer); cacheTimer = setTimeout(loadCacheHints, 1500);
});
input.addEventListener('keydown', e => {
  if (e.key === 'Tab' && !e.shiftKey && !input.readOnly) {
    e.preventDefault();
    if (!document.execCommand('insertText', false, '    ')) {
      input.setRangeText('    ', input.selectionStart, input.selectionEnd, 'end');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }
});
session.onReplace(text => { input.value = text; closePane(); restored = false; draw(); loadCacheHints(); });
draw();
loadCacheHints();
