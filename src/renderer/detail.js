// What opens under a repo's row: where it stands, the files it has changed, and its branches.
(function () {
  const { age, plural, fileStatus, trackText, staleText, canPush } = window.view;

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  // Long branch names may break after a slash or a dash, and nowhere else.
  function breakable(text) {
    const span = el('span', 'b-label');
    for (const part of text.split(/(?<=[\/-])/)) {
      if (span.childNodes.length) span.append(document.createElement('wbr'));
      span.append(part);
    }
    return span;
  }

  // A branch table cell has less room than the facts above.
  function shortTrack(b) {
    if (b.gone) return 'gone';
    if (!b.upstream) return 'local only';
    const parts = [];
    if (b.ahead) parts.push(`${b.ahead} ahead`);
    if (b.behind) parts.push(`${b.behind} behind`);
    return parts.length ? parts.join(', ') : 'up to date';
  }

  // The scan time changes every sweep; nothing else means the panel needs drawing again.
  function signature(repo) {
    return JSON.stringify({ ...repo, scannedAt: 0 });
  }

  window.createDetail = function createDetail(getRepo, onAction) {
    const node = el('div', 'detail');
    const bar = el('div', 'actions');
    const facts = el('dl', 'facts');
    const files = el('section', 'files');
    const branches = el('section', 'branches');
    node.append(bar, facts, files, branches);

    // Open the repo elsewhere, or sync it. Labels say exactly what happens.
    const buttons = {};
    const LABELS = { openFolder: 'Open folder', openEditor: 'Open in editor', openTerminal: 'Terminal', fetch: 'Fetch', push: 'Push', rescanOne: 'Rescan' };
    const BUSY = { fetch: 'Fetching', push: 'Pushing', rescanOne: 'Rescanning' };
    for (const [kind, label] of Object.entries(LABELS)) {
      const b = el('button', kind === 'push' ? 'btn push' : 'btn', label);
      b.type = 'button';
      b.addEventListener('click', () => onAction(kind, getRepo()));
      buttons[kind] = b;
      if (kind === 'fetch') bar.append(el('span', 'gap'));
      bar.append(b);
    }
    const pushWhy = el('span', 'push-why');
    bar.append(pushWhy);
    const busy = new Set();

    function drawActions(repo) {
      const push = canPush(repo);
      for (const [kind, b] of Object.entries(buttons)) {
        const working = busy.has(kind);
        b.textContent = working ? BUSY[kind] : LABELS[kind];
        b.disabled = working || (kind === 'push' && !push.ok) || (kind === 'fetch' && !repo.remote);
        b.setAttribute('aria-busy', working);
      }
      buttons.push.title = push.why;
      buttons.push.setAttribute('aria-label', push.ok ? push.why : `Push, not available: ${push.why}`);
      buttons.fetch.title = repo.remote ? `git fetch --prune from ${repo.remote}` : 'This repo has no remote';
      buttons.rescanOne.title = 'Read this repo again now';
      // A repo that could not be read has nothing to sync; reading it again is what helps.
      buttons.fetch.hidden = buttons.push.hidden = Boolean(repo.error);
      buttons.rescanOne.classList.toggle('primary', Boolean(repo.error));
      // Say why push is off only when there is something waiting to go.
      pushWhy.textContent = !push.ok && (repo.ahead || repo.unpushed) ? push.why : '';
    }
    let drawn = '';
    let drawnHour = -1;

    function drawFacts(repo, now) {
      const where = repo.detached ? 'Detached HEAD, no branch checked out'
        : repo.branch ? `${repo.branch}, ${trackText(repo)}` : '';
      const rows = [
        ['Branch', where],
        ['Remote', repo.remote || 'None. These commits exist only on this computer.'],
        ['Last commit', repo.lastCommit ? age(repo.lastCommit, now) : ''],
        ['Stashes', repo.stashes ? `${plural(repo.stashes, 'stash', 'stashes')} put aside` : ''],
        ['Folder', repo.root],
        ['Problem', repo.error],
      ].filter(([, value]) => value);
      facts.replaceChildren(...rows.flatMap(([term, value]) => [el('dt', '', term), el('dd', '', value)]));
    }

    // A long list of files starts short, so the branches below stay in reach.
    const FEW_FILES = 8;
    let allFiles = false;
    function drawFiles(repo) {
      const c = repo.changes || { files: [] };
      const total = (c.staged || 0) + (c.unstaged || 0) + (c.untracked || 0) + (c.conflicted || 0);
      files.hidden = !c.files.length;
      if (files.hidden) return files.replaceChildren();
      const head = el('h3', '', total > 1 ? `Changed files, ${total}` : 'Changed files');
      const list = el('ul', 'file-list');
      const shown = allFiles || c.files.length <= FEW_FILES + 2 ? c.files : c.files.slice(0, FEW_FILES);
      for (const f of shown) {
        const item = el('li', `file s-${f.status === '?' ? 'new' : f.status}`);
        const letter = el('abbr', 'letter', f.status);
        letter.title = fileStatus(f.status);
        const path = el('span', 'path', `\u200e${f.path}\u200e`); // marks keep the path in order in its rtl box
        path.title = f.path;
        item.append(letter, path);
        list.append(item);
      }
      files.replaceChildren(head, list);
      // The scanner lists at most 50; the counts are always whole.
      const unlisted = total - c.files.length;
      const more = el('p', 'more');
      if (shown.length < c.files.length) more.append(`and ${total - shown.length} more, `);
      else if (unlisted > 0) more.append(`and ${unlisted} more not listed here. `);
      if (c.files.length > shown.length || allFiles) {
        const toggle = el('button', 'link', allFiles ? 'Show fewer' : `show ${c.files.length - shown.length} of them`);
        toggle.type = 'button';
        toggle.addEventListener('click', () => {
          allFiles = !allFiles;
          drawFiles(getRepo());
          files.querySelector('.more .link').focus();
        });
        more.append(toggle);
      }
      if (more.childNodes.length) files.append(more);
    }

    function drawBranches(repo, now) {
      const list = repo.branches || [];
      branches.hidden = list.length < 2; // one branch says nothing the facts above do not
      if (branches.hidden) return branches.replaceChildren();
      const stale = list.filter((b) => b.stale).length;
      const head = el('h3', '', stale ? `Branches, ${stale} stale` : 'Branches');
      const table = el('table', 'branch-table');
      const thead = el('thead');
      const titles = el('tr');
      for (const t of ['Branch', 'On the remote', 'Unpushed', 'Last commit', '']) titles.append(el('th', '', t));
      thead.append(titles);
      const body = el('tbody');
      for (const b of list) {
        const tr = el('tr', b.stale ? 'stale' : '');
        const name = el('td', 'b-name');
        name.append(breakable(b.name));
        if (b.current) name.append(el('span', 'tag', 'current'));
        if (b.stale) name.append(el('span', 'b-why', `Stale: ${staleText(b, now)}`));
        tr.append(
          name,
          el('td', 'b-track', shortTrack(b)),
          el('td', b.unpushed ? 'b-num warn' : 'b-num', b.unpushed ? String(b.unpushed) : '0'),
          el('td', 'b-age', age(b.lastCommit, now)),
          deleteCell(repo, b),
        );
        body.append(tr);
      }
      table.append(thead, body);
      branches.replaceChildren(head, table);
    }

    // Deleting asks twice: the first press arms the button for a few seconds, the second deletes.
    const armed = new Map(); // branch name -> timer
    function deleteCell(repo, b) {
      const td = el('td', 'b-act');
      if (!b.stale || b.current) return td;
      const button = el('button', 'btn del');
      button.type = 'button';
      const draw = () => {
        const working = busy.has(`delete:${b.name}`);
        button.textContent = working ? 'Deleting' : armed.has(b.name) ? 'Really delete?' : 'Delete';
        button.classList.toggle('armed', armed.has(b.name));
        button.disabled = working;
      };
      button.title = b.merged ? `git branch -d ${b.name}` : `git branch -d ${b.name}. Git keeps a branch that is not merged, so this may be refused.`;
      button.setAttribute('aria-label', `Delete branch ${b.name}`);
      button.addEventListener('click', () => {
        if (!armed.has(b.name)) {
          armed.set(b.name, setTimeout(() => { armed.delete(b.name); draw(); }, 4000));
          return draw();
        }
        clearTimeout(armed.get(b.name));
        armed.delete(b.name);
        draw();
        onAction('deleteBranch', getRepo(), b.name);
      });
      button.addEventListener('blur', () => {
        if (!armed.has(b.name)) return;
        clearTimeout(armed.get(b.name));
        armed.delete(b.name);
        draw();
      });
      draw();
      td.append(button);
      return td;
    }

    return {
      node,
      update(repo, now) {
        const sig = signature(repo);
        const hour = Math.floor(now / 3_600_000); // ages in the panel move by the hour at most
        if (sig === drawn && hour === drawnHour) return;
        drawn = sig;
        drawnHour = hour;
        drawFacts(repo, now);
        drawFiles(repo);
        drawBranches(repo, now);
        drawActions(repo);
      },
      setBusy(kind, on) {
        if (on) busy.add(kind); else busy.delete(kind);
        drawActions(getRepo());
        if (kind.startsWith('delete:')) drawBranches(getRepo(), Date.now());
      },
    };
  };
})();
