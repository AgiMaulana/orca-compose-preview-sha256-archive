import { el, button, runButton, request, imageFigure } from './shared.js';

// A gallery owns its display only. Closing it leaves any active build running.
export function gallery(container, path, previews, close) {
  let generation = 0, running = false;
  const heading = el('div', undefined, 'preview-heading');
  const dismiss = button('×', () => { generation++; close(); });
  dismiss.title = 'Close preview pane'; dismiss.setAttribute('aria-label', dismiss.title);
  heading.append(dismiss, el('h3', 'All previews'));
  const controls = el('div', undefined, 'render-controls');
  const list = el('div', undefined, 'preview-gallery');
  container.replaceChildren(heading, controls, list);
  const cards = previews.map(p => {
    const card = el('article', undefined, 'preview-card');
    const header = el('div', undefined, 'preview-heading');
    const launch = runButton(() => runCards([cardInfo], true), p.name);
    header.append(el('h4', p.name), launch);
    const body = el('div', 'Not rendered yet.', 'muted');
    card.append(header, body); list.append(card);
    const cardInfo = { p, body, launch };
    return cardInfo;
  });
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  async function fill(card, render, token, force = false) {
    const { p, body } = card;
    body.textContent = render ? 'Waiting for render…' : 'Loading cache…';
    try {
      let result;
      do {
        result = await request('preview.start', { path, name: p.name, cachedOnly: !render, force });
        if (token !== generation) return;
        if (result.busy) await sleep(1000);
      } while (result.busy && token === generation);
      if (!result.id) { body.textContent = 'Not rendered yet.'; return; }
      let state;
      do {
        state = await request('preview.status', { id: result.id });
        if (token !== generation) return;
        if (state.state === 'running') { body.textContent = state.phase; await sleep(1000); }
      } while (state.state === 'running' && token === generation);
      if (state.state !== 'ready') throw Error(state.error || 'Render cancelled.');
      const figures = [];
      for (const image of state.images) figures.push(await imageFigure(result.id, image, p.name));
      if (token === generation) { body.className = ''; body.replaceChildren(...figures); }
    } catch (e) { if (token === generation) body.textContent = e.message; }
  }
  async function runCards(selection, force = false) {
    if (running) return;
    running = true; runAll.disabled = true;
    for (const card of cards) card.launch.disabled = true;
    const token = ++generation;
    try {
      for (const card of selection) { if (token !== generation) break; await fill(card, true, token, force); }
    } finally {
      running = false; runAll.disabled = false;
      for (const card of cards) card.launch.disabled = false;
      for (const card of cards) {
        if (token !== generation) break;
        if (!selection.includes(card)) await fill(card, false, token);
      }
    }
  }
  const runAll = button('Run all', () => runCards(cards));
  controls.append(runAll);
  const token = generation;
  void (async () => { for (const card of cards) { if (token !== generation) break; await fill(card, false, token); } })();
  return () => { generation++; };
}
