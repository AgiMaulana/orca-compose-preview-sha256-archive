export const app = document.querySelector('#app');
export function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
export function button(text, action) {
  const b = el('button', text);
  b.type = 'button'; b.onclick = action; return b;
}
export function runButton(action, name, cached = false) {
  const b = button('', action);
  b.className = 'run-icon'; b.title = (cached ? 'View cached preview ' : 'Run ') + name; b.setAttribute('aria-label', b.title);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 16 16'); svg.setAttribute('aria-hidden', 'true');
  const triangle = document.createElementNS(svg.namespaceURI, 'path');
  triangle.setAttribute('d', 'M4 2.5 L13 8 L4 13.5 Z'); svg.append(triangle); b.append(svg);
  return b;
}

export async function imageFigure(id, image, name) {
  let data = '';
  for (let offset = 0; offset < image.length; offset += 400000) {
    const chunk = await request('preview.chunk', { id, index: image.index, offset });
    data += chunk.data;
  }
  const figure = el('figure'), img = el('img');
  img.src = 'data:image/png;base64,' + data; img.alt = name;
  figure.append(img, el('figcaption', image.name)); return figure;
}
export async function request(name, input = {}) {
  const { output } = await window.orca.host.call('plugin.request', { name, input, timeoutMs: 120000 });
  return output;
}
export function fingerprint(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return `${s.length}:${h >>> 0}`;
}

export function previewViewer(container, onReady = () => {}, onClose = () => {}) {
  let active = null, generation = 0, pending = false, pinned = false;
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

  // Leaving a view must not cancel a render owned by the worker.
  function detach() { generation++; active = null; pending = false; pinned = false; }

  async function follow(id, requested = null) {
    const current = ++generation;
    active = id;
    container.replaceChildren();
    const title = el('h3', 'Compose Preview');
    const status = el('p', 'Loading render…', 'muted');
    const controls = el('div', undefined, 'render-controls');
    const images = el('div');
    const close = button('×', () => { detach(); container.replaceChildren(); onClose(); });
    close.title = 'Close preview pane'; close.setAttribute('aria-label', close.title);
    const heading = el('div', undefined, 'preview-heading'); heading.append(close, title);
    container.append(heading, status, controls, images);
    let cancel;
    try {
      while (current === generation) {
        const state = await request('preview.status', { id });
        if (current !== generation) return;
        title.textContent = state.name;
        status.textContent = `${state.phase} · ${state.path}`;
        if (state.state === 'running') {
          if (!cancel) {
            cancel = button('Cancel render', async () => {
              cancel.disabled = true;
              try { await request('preview.cancel', { id }); status.textContent = 'Cancelling…'; }
              catch (e) { status.textContent = e.message; cancel.disabled = false; }
            });
            controls.append(cancel);
            if (requested && (requested.path !== state.path || requested.name !== state.name)) {
              controls.append(el('p', `${requested.name} can start after this render finishes.`, 'muted'));
            }
          }
          await sleep(1000); continue;
        }
        controls.replaceChildren();
        if (state.state === 'ready') {
          status.textContent = `${state.cached ? 'From cache' : 'Rendered by Android CLI'} · ${state.path}`;
          for (const image of state.images) {
            let data = '';
            for (let offset = 0; offset < image.length; offset += 400000) {
              const chunk = await request('preview.chunk', { id, index: image.index, offset });
              if (current !== generation) return;
              data += chunk.data;
            }
            const figure = el('figure'), img = el('img');
            img.src = 'data:image/png;base64,' + data; img.alt = state.name;
            figure.append(img, el('figcaption', image.name)); images.append(figure);
          }
          onReady({ path: state.path, name: state.name, cached: state.cached, stored: state.cacheStored });
          if (state.cacheError) controls.append(el('p', state.cacheError, 'muted'));
          controls.append(button('Rerender', () => start(state.path, state.name, true)));
        } else {
          status.textContent = state.state === 'cancelled' ? 'Render cancelled.' : state.error || 'Render failed.';
          if (state.state === 'error') status.className = 'error';
        }
        if (requested && (requested.path !== state.path || requested.name !== state.name)) {
          controls.append(button('Run ' + requested.name, () => start(requested.path, requested.name)));
        }
        return;
      }
    } catch (e) {
      if (current === generation) { status.textContent = e.message; status.className = 'error'; active = null; }
    }
  }

  async function start(path, name, force = false) {
    const current = ++generation;
    pending = true; pinned = false;
    container.replaceChildren(el('p', 'Starting…', 'muted'));
    container.scrollIntoView({ block: 'nearest' });
    try {
      const { id, busy, cached } = await request('preview.start', { path, name, force });
      if (current !== generation) return;
      pending = false;
      pinned = !!cached;
      void follow(id, busy ? { path, name } : null);
    } catch (e) {
      if (current === generation) { pending = false; active = null; container.replaceChildren(el('p', e.message, 'error')); }
    }
  }

  async function sync() {
    if (pending) return null;
    const current = generation;
    try {
      const { job } = await request('preview.current');
      if (current !== generation || pending) return null;
      if (pinned) return job;
      if (job && job.id !== active) void follow(job.id);
      else if (!job && active) { detach(); container.replaceChildren(); }
      return job;
    } catch { /* Keep the last view if the worker is temporarily unavailable. */ }
    return null;
  }
  function show(id) { pinned = false; void follow(id); }
  return { start, sync, detach, show };
}
