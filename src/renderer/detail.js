// What opens under a repo's row: where it stands, the files it has changed, and its branches.
(function () {
  const { age, plural, fileStatus, trackText, staleText } = window.view;

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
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

  window.createDetail = function createDetail() {
    const node = el('div', 'detail');
    const facts = el('dl', 'facts');
    const files = el('section', 'files');
    const branches = el('section', 'branches');
    node.append(facts, files, branches);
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

    function drawFiles(repo) {
      const c = repo.changes || { files: [] };
      const total = (c.staged || 0) + (c.unstaged || 0) + (c.untracked || 0) + (c.conflicted || 0);
      files.hidden = !c.files.length;
      if (files.hidden) return files.replaceChildren();
      const head = el('h3', '', `Changed files`);
      const list = el('ul', 'file-list');
      for (const f of c.files) {
        const item = el('li', `file s-${f.status === '?' ? 'new' : f.status}`);
        const letter = el('abbr', 'letter', f.status);
        letter.title = fileStatus(f.status);
        item.append(letter, el('span', 'path', f.path));
        list.append(item);
      }
      files.replaceChildren(head, list);
      // The scanner lists at most 50; the counts are always whole.
      if (total > c.files.length) files.append(el('p', 'more', `and ${total - c.files.length} more`));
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
      for (const t of ['Branch', 'On the remote', 'Unpushed', 'Last commit', 'Stale']) titles.append(el('th', '', t));
      thead.append(titles);
      const body = el('tbody');
      for (const b of list) {
        const tr = el('tr', b.stale ? 'stale' : '');
        const name = el('td', 'b-name');
        name.append(el('span', '', b.name));
        if (b.current) name.append(el('span', 'tag', 'current'));
        tr.append(
          name,
          el('td', 'b-track', shortTrack(b)),
          el('td', b.unpushed ? 'b-num warn' : 'b-num', b.unpushed ? String(b.unpushed) : '0'),
          el('td', 'b-age', age(b.lastCommit, now)),
          el('td', 'b-why', b.stale ? staleText(b, now) : ''),
        );
        body.append(tr);
      }
      table.append(thead, body);
      branches.replaceChildren(head, table);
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

      },
    };
  };
})();
