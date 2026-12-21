// The list of repos, grouped by what needs doing. Rows are kept and updated in place, so focus,
// open details and animations survive every scan.
(function () {
  const { STATES, STATE_TITLES, reason, age, shortPlace } = window.view;
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  // Writing the same text again would still cost a layout.
  function setText(node, text) {
    if (node.textContent !== text) node.textContent = text;
  }

  window.createList = function createList(container, { onHover = () => {}, onAction = () => {} } = {}) {
    const rows = new Map();
    const groups = {};
    let loaded = false;

    for (const state of STATES) {
      const section = el('section', `group ${state}`);
      const head = el('button', 'group-head');
      const title = el('span', 'group-title', STATE_TITLES[state]);
      const count = el('span', 'group-count');
      const body = el('div', 'group-body');
      head.type = 'button';
      head.append(title, count);
      const open = state !== 'clean'; // clean repos are the quiet majority
      head.setAttribute('aria-expanded', open);
      body.hidden = !open;
      head.addEventListener('click', () => toggle(state, body.hidden));
      section.append(head, body);
      container.append(section);
      groups[state] = { section, head, count, body, userOpen: open };
    }

    function toggle(state, open, byUser = true) {
      const { head, body } = groups[state];
      body.hidden = !open;
      head.setAttribute('aria-expanded', open);
      if (byUser) groups[state].userOpen = open;
    }

    function createRow(repo) {
      const row = el('div', 'row');
      const line = el('button', 'row-line');
      const mark = el('i', 'mark');
      const who = el('span', 'who');
      const name = el('span', 'name');
      const place = el('span', 'place');
      const why = el('span', 'why');
      const on = el('span', 'on');
      const details = el('div', 'details');
      const inner = el('div', 'details-inner');

      line.type = 'button';
      line.setAttribute('aria-expanded', 'false');
      who.append(name, place);
      line.append(mark, who, why, on);
      details.append(inner);
      row.append(line, details);

      const item = { repo, row, line, mark, name, place, why, on, inner };
      line.addEventListener('click', () => setOpen(item, !row.classList.contains('open')));
      row.addEventListener('mouseenter', () => {
        explain(item);
        onHover(item.repo.id, true);
      });
      row.addEventListener('mouseleave', () => onHover(item.repo.id, false));
      // Walking the list with the keyboard lights the blip too, as pointing does.
      line.addEventListener('focus', () => onHover(item.repo.id, true));
      line.addEventListener('blur', () => onHover(item.repo.id, false));
      return item;
    }

    // Text cut short by its column shows whole on hover. Measured only when the pointer arrives,
    // so a scan never pays for the layout.
    function explain(item) {
      const cut = (node) => node.scrollWidth > node.clientWidth + 1 || node.scrollHeight > node.clientHeight + 1;
      const { repo } = item;
      item.name.title = cut(item.name) ? repo.name : '';
      item.place.title = repo.root; // the shortened folder always has more to say
      item.why.title = cut(item.why) ? item.why.textContent : '';
      const last = repo.lastCommit ? `Last commit ${age(repo.lastCommit, Date.now())}` : '';
      item.on.title = cut(item.on) ? [item.on.textContent, last].filter(Boolean).join('\n') : last;
    }

    function setOpen(item, open) {
      // Details are built the first time a row opens, and kept up to date after that.
      if (open && !item.detail) {
        item.detail = window.createDetail(() => item.repo, onAction);
        item.inner.append(item.detail.node);
        item.detail.update(item.repo, Date.now());
      }
      item.row.classList.toggle('open', open);
      item.line.setAttribute('aria-expanded', open);
    }

    function updateRow(item, repo, now, where) {
      item.repo = repo;
      item.row.dataset.state = repo.state;
      item.mark.className = `mark ${repo.state}`;
      setText(item.name, repo.name);
      setText(item.place, shortPlace(repo.root, where));
      setText(item.why, reason(repo, now));
      setText(item.on, repo.branch ? repo.branch : repo.detached ? 'detached' : '');
      if (item.detail) item.detail.update(repo, now);

    }

    function enter({ row }) {
      if (still() || !row.offsetHeight) return;
      row.animate({ opacity: [0, 1], translate: ['-8px 0', '0 0'] }, { duration: 360, easing: 'cubic-bezier(.2, .8, .3, 1)' });
    }

    function leave(item) {
      const { row } = item;
      row.inert = true;
      if (still() || !row.offsetHeight) return row.remove();
      row.animate({ height: [`${row.offsetHeight}px`, '0px'], opacity: [1, 0] }, { duration: 320, easing: 'ease-in-out', fill: 'forwards' })
        .finished.then(() => row.remove());
    }

    function render(repos, visible, searching, where = {}) {
      const now = Date.now();
      const alive = new Set(repos.map((r) => r.id));
      for (const [id, item] of rows) {
        if (alive.has(id)) continue;
        rows.delete(id);
        leave(item);
      }
      const cursor = {};
      for (const repo of repos) {
        let item = rows.get(repo.id);
        const isNew = !item;
        if (isNew) rows.set(repo.id, item = createRow(repo));
        updateRow(item, repo, now, where);
        item.row.hidden = !visible.has(repo.id);
        const group = groups[repo.state] || groups.error;
        // Insert only when out of place: moving a node would drop its focus and animations.
        let next = cursor[repo.state] ? cursor[repo.state].nextElementSibling : group.body.firstElementChild;
        while (next && next.inert) next = next.nextElementSibling;
        if (next !== item.row) group.body.insertBefore(item.row, next);
        cursor[repo.state] = item.row;
        if (isNew && loaded) enter(item);
      }

      for (const state of STATES) {
        const all = repos.filter((r) => r.state === state);
        const shown = all.filter((r) => visible.has(r.id)).length;
        const { section, count, userOpen } = groups[state];
        setText(count, String(searching ? shown : all.length));
        section.hidden = !shown;
        toggle(state, searching || userOpen, false);
      }
      loaded = true;
    }

    // Arrow keys walk the group heads and rows that can be seen, like a menu.
    function stops() {
      return [...container.querySelectorAll('.group-head, .row-line')]
        .filter((node) => node.getClientRects().length && !node.closest('[inert]'));
    }
    container.addEventListener('keydown', (event) => {
      const moves = { ArrowDown: 1, ArrowUp: -1, Home: -Infinity, End: Infinity };
      if (!(event.key in moves) || event.altKey || event.ctrlKey) return;
      const all = stops();
      const at = all.indexOf(document.activeElement);
      if (at < 0) return;
      event.preventDefault();
      const step = moves[event.key];
      const next = Number.isFinite(step) ? Math.max(0, Math.min(all.length - 1, at + step)) : step < 0 ? 0 : all.length - 1;
      all[next].focus();
      all[next].scrollIntoView({ block: 'nearest' });
    });

    return {
      focusFirst() {
        const first = stops().find((node) => node.classList.contains('row-line'));
        if (first) first.focus();
        return first;
      },
      render,
      setBusy(id, kind, on) {
        const item = rows.get(id);
        if (item && item.detail) item.detail.setBusy(kind, on);
      },
      hail(id, on) {
        const item = rows.get(id);
        if (item) item.row.classList.toggle('hailed', on);
      },
      show(id) {
        const item = rows.get(id);
        if (!item) return;
        toggle(item.repo.state, true);
        item.row.hidden = false;
        setOpen(item, true);
        item.row.scrollIntoView({ block: 'nearest', behavior: still() ? 'auto' : 'smooth' });
        item.line.focus({ preventScroll: true });
      },
    };
  };
})();
