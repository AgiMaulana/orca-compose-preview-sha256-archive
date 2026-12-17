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
export async function request(name, input = {}) {
  const { output } = await window.orca.host.call('plugin.request', { name, input, timeoutMs: 120000 });
  return output;
}
export function fingerprint(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return `${s.length}:${h >>> 0}`;
}

export function previewViewer(container) {
  let active = null, generation = 0, pending = false;
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

  // Leaving a view must not cancel a render owned by the worker.
  function detach() { generation++; active = null; pending = false; }

  async function follow(id, requested = null) {
    const current = ++generation;
    active = id;
    container.replaceChildren();
    const title = el('h3', 'Compose Preview');
    const status = el('p', 'Loading render…', 'muted');
    const controls = el('div', undefined, 'render-controls');
    const images = el('div');
    container.append(title, status, controls, images);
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
          status.textContent = `Rendered by Android CLI · ${state.path}`;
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
        } else {
          status.textContent = state.state === 'cancelled' ? 'Render cancelled.' : state.error || 'Render failed.';
          if (state.state === 'error') status.className = 'error';
        }
        if (requested && (requested.path !== state.path || requested.name !== state.name)) {
          controls.append(button('Start ' + requested.name, () => start(requested.path, requested.name)));
        }
        controls.append(button('Dismiss', async () => {
          try { await request('preview.release', { id }); }
          catch (e) { status.textContent = e.message; return; }
          if (active === id) { detach(); container.replaceChildren(); }
        }));
        return;
      }
    } catch (e) {
      if (current === generation) { status.textContent = e.message; status.className = 'error'; active = null; }
    }
  }

  async function start(path, name) {
    const current = ++generation;
    pending = true;
    container.replaceChildren(el('p', 'Starting…', 'muted'));
    container.scrollIntoView({ block: 'nearest' });
    try {
      const { id, busy } = await request('preview.start', { path, name });
      if (current !== generation) return;
      pending = false;
      void follow(id, busy ? { path, name } : null);
    } catch (e) {
      if (current === generation) { pending = false; active = null; container.replaceChildren(el('p', e.message, 'error')); }
    }
  }

  async function sync() {
    if (pending) return;
    const current = generation;
    try {
      const { job } = await request('preview.current');
      if (current !== generation || pending) return;
      if (job && job.id !== active) void follow(job.id);
      else if (!job && active) { detach(); container.replaceChildren(); }
    } catch { /* Keep the last view if the worker is temporarily unavailable. */ }
  }
  return { start, sync, detach };
}
