import { app, el, request, fingerprint, previewViewer } from './shared.js';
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
const viewer = previewViewer(preview);
header.append(hint); surface.append(highlight, input); editor.append(gutter, surface);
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
  viewer.detach();
  preview.replaceChildren(el('p', 'Locating saved file…', 'muted'));
  try {
    const { files } = await request('document.find', { fingerprint: fingerprint(text) });
    if (input.value !== text) { preview.replaceChildren(el('p', 'Source changed. Save and start again.', 'muted')); return; }
    if (files.length !== 1) {
      preview.replaceChildren(el('p', files.length ? 'Several saved files have identical content. Start from the sidebar.' : 'Save this file in the active local workspace, then start again.', 'muted'));
      return;
    }
    await viewer.start(files[0].path, name);
  } catch (e) { preview.replaceChildren(el('p', e.message, 'error')); }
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
      const button = el('button', '▶ Start');
      button.type = 'button'; button.title = 'Render ' + name; button.onclick = () => start(name);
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
input.addEventListener('input', () => { session.change(input.value); draw(); });
input.addEventListener('keydown', e => {
  if (e.key === 'Tab' && !e.shiftKey && !input.readOnly) {
    e.preventDefault();
    if (!document.execCommand('insertText', false, '    ')) {
      input.setRangeText('    ', input.selectionStart, input.selectionEnd, 'end');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }
});
session.onReplace(text => { input.value = text; viewer.detach(); preview.replaceChildren(); draw(); });
draw();
