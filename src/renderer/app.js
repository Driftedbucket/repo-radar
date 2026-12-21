// Ties the window together: state from the main process in, clicks and actions out.
(function () {
  const view = window.view;
  const api = window.repoRadar;
  const $ = (id) => document.getElementById(id);

  const search = $('search');
  let state = null;
  let filter = 'all';
  const scope = window.createScope($('scope'), {
    tip: $('tip'),
    onHover: hail,
    onPick(id) {
      // A blip the list is hiding brings everything back, so the row can be shown.
      const repo = state && state.repos.find((r) => r.id === id);
      if (repo && !(view.inFilter(repo, filter) && view.matches(repo, search.value))) {
        filter = 'all';
        search.value = '';
        render();
      }
      list.show(id);
    },
  });
  const list = window.createList($('groups'), { onAction: act, onHover: hail });

  // Pointing at a row or a blip lights up both.
  let hailed = null;
  function hail(id, on) {
    if (hailed !== null) for (const part of [list, scope]) part.hail(hailed, false);
    hailed = on ? id : null;
    if (on) for (const part of [list, scope]) part.hail(id, true);
  }

  const DONE = {
    openFolder: null, openEditor: null, openTerminal: null, rescanOne: null,
    fetch: (r) => `Fetched ${r.name}`,
    push: (r) => `Pushed ${r.name}`,
    deleteBranch: (r, branch) => `Deleted ${branch}`,
  };
  const FAILED = {
    openFolder: (r) => `Could not open ${r.name}'s folder`,
    openEditor: (r) => `Could not open ${r.name} in an editor`,
    openTerminal: (r) => `Could not open a terminal in ${r.name}`,
    rescanOne: (r) => `Could not rescan ${r.name}`,
    fetch: (r) => `Could not fetch ${r.name}`,
    push: (r) => `Could not push ${r.name}`,
    deleteBranch: (r, branch) => `Could not delete ${branch}`,
  };

  // Every action goes by repo id. Opening things says nothing when it works: the new window is
  // the answer. Fetch and push always report back.
  async function act(kind, repo, branch) {
    const tag = branch ? `delete:${branch}` : kind;
    list.setBusy(repo.id, tag, true);
    try {
      const result = branch ? await api[kind](repo.id, branch) : await api[kind](repo.id);
      if (result && result.ok === false) window.toast({ title: FAILED[kind](repo, branch), text: result.message, bad: true });
      else if (DONE[kind]) {
        const title = DONE[kind](repo, branch);
        const text = (result && result.message) || '';
        window.toast({ title, text: text.replace(/\.$/, '') === title ? '' : text }); // no echo of the title
      }
    } catch (err) {
      window.toast({ title: FAILED[kind](repo, branch), text: view.cleanError(err), bad: true });
    } finally {
      list.setBusy(repo.id, tag, false);
    }
  }

  function render() {
    if (!state) return;
    const summary = state.summary || view.summarise(state.repos);
    const line = view.summaryLine(summary, { lastScan: state.lastScan, scanning: state.scanning, progress: state.progress });
    $('summary').textContent = state.demo ? `Demo: ${line}` : line;
    $('summary').title = $('summary').textContent; // the whole line, when a narrow window cuts it

    const scanning = Boolean(state.scanning);
    scope.scanning(scanning ? state.progress || { done: 0, total: 0 } : null);
    const read = $('scan-read');
    read.hidden = !scanning;
    read.textContent = state.progress && state.progress.total ? `${state.progress.done} of ${state.progress.total}` : 'Looking for repos';
    const rescan = $('rescan');
    rescan.disabled = scanning;
    rescan.textContent = scanning ? 'Scanning' : 'Rescan';

    const query = search.value;
    const narrowed = filter !== 'all' || query.trim() !== '';
    const visible = new Set(state.repos.filter((r) => view.inFilter(r, filter) && view.matches(r, query)).map((r) => r.id));
    list.render(state.repos, visible, narrowed, { home: state.home, roots: (state.settings && state.settings.roots) || [] });
    scope.sync(state.repos, visible);
    renderChips(view.filterCounts(state.repos.filter((r) => view.matches(r, query))));

    const empty = view.emptyState(state);
    const box = $('empty');
    box.hidden = !empty;
    $('chips').hidden = Boolean(empty);
    $('legend').hidden = $('legend-note').hidden = !state.repos.length;
    if (empty) {
      box.dataset.kind = empty.kind;
      box.querySelector('h2').textContent = empty.title;
      box.querySelector('p').textContent = empty.text;
      for (const b of box.querySelectorAll('button')) b.hidden = !empty.actions.includes(b.dataset.act);
    }

    const verdict = $('verdict');
    verdict.hidden = !state.repos.length || visible.size > 0;
    verdict.textContent = query.trim()
      ? `No repo matches “${query.trim()}”. Try part of its name or folder.`
      : 'Nothing here right now.';

    for (const item of $('legend').children) {
      const n = summary[item.dataset.state] || 0;
      item.querySelector('b').textContent = String(n);
      item.classList.toggle('none', !n);
      item.hidden = !n && item.dataset.state === 'error';
    }
  }

  // One chip per filter, with how many repos it would show.
  const chips = new Map();
  for (const f of view.FILTERS) {
    const chip = document.createElement('button');
    const label = document.createElement('span');
    const count = document.createElement('b');
    chip.type = 'button';
    chip.className = `chip ${f.id}`;
    chip.title = f.hint; // chips count facts, so one repo can be in several of them
    label.textContent = f.label;
    chip.append(label, count);
    chip.addEventListener('click', () => { filter = f.id; render(); });
    $('chips').append(chip);
    chips.set(f.id, { chip, count });
  }

  function renderChips(counts) {
    for (const [id, { chip, count }] of chips) {
      chip.setAttribute('aria-pressed', id === filter);
      count.textContent = String(counts[id]);
      chip.classList.toggle('none', !counts[id]);
    }
  }

  const settings = window.createSettings($('settings'), {
    api,
    getSettings: () => state && state.settings,
    onChange(saved) {
      if (!state) return;
      state = { ...state, settings: saved };
      render();
    },
  });
  $('open-settings').addEventListener('click', () => settings.open());
  $('empty').querySelector('[data-act=addRoot]').addEventListener('click', () => settings.addRoot());
  $('empty').querySelector('[data-act=rescan]').addEventListener('click', () => $('rescan').click());

  $('rescan').addEventListener('click', async () => {
    $('rescan').disabled = true;
    try {
      await api.rescan();
    } catch (err) {
      window.toast({ title: 'Could not start a scan', text: view.cleanError(err), bad: true });
    }
    if (!state || !state.scanning) $('rescan').disabled = false;
  });

  search.addEventListener('input', render);
  document.addEventListener('keydown', (event) => {
    const typing = event.target instanceof HTMLInputElement || $('settings').open;
    if (event.key === '/' && !typing) {
      event.preventDefault();
      search.select();
    } else if (event.target === search && (event.key === 'ArrowDown' || event.key === 'Enter')) {
      // From the search box, Down or Enter goes to the first repo that matches.
      const first = list.focusFirst();
      if (first && event.key === 'Enter' && $('groups').querySelectorAll('.row:not([hidden])').length === 1) first.click();
      if (first) event.preventDefault();
    } else if (event.key === 'Escape' && document.activeElement === search) {
      search.value = '';
      search.blur();
      render();
    }
  });

  function update(next) {
    const before = state && state.repos;
    state = next;
    render();
    settings.draw();
    scope.ping(view.newProblems(before, state.repos));
  }

  // A turning scope costs a share of a core. It stops when the window is hidden, and soon after
  // you switch to another window; the blips stay lit and still. A quick look away does not
  // stop it, so alt-tabbing past does not make it stutter.
  let restTimer;
  const rest = (on) => { scope.rest(on); document.body.classList.toggle('resting', on); };
  document.addEventListener('visibilitychange', () => rest(document.hidden || !document.hasFocus()));
  addEventListener('blur', () => { clearTimeout(restTimer); restTimer = setTimeout(() => rest(true), 3000); });
  addEventListener('focus', () => { clearTimeout(restTimer); rest(false); });

  // "scanned 2 min ago" has to keep counting while nothing else changes.
  setInterval(() => { if (!document.hidden) render(); }, 30_000);



  if (api.onState) api.onState(update);
  api.getState().then((first) => { if (!state && first) update(first); });
})();
