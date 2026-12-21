// The tray menu and tooltip as plain data, so they can be tested without Electron.

// Work that is only on this machine. Stale branches and unreadable repos wait for the window.
const ATTENTION = ['conflicted', 'uncommitted', 'unpushed', 'behind'];
const MAX_ITEMS = 12;

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const needsAttention = (repos) => repos.filter((r) => ATTENTION.includes(r.state));

function reason(repo) {
  const c = repo.changes || {};
  switch (repo.state) {
    case 'conflicted': return plural(c.conflicted, 'conflict');
    case 'uncommitted': return `${plural((c.staged || 0) + (c.unstaged || 0) + (c.untracked || 0), 'change')} not committed`;
    case 'unpushed': return repo.remote ? `${repo.unpushed || repo.ahead} not pushed` : `${plural(repo.unpushed, 'commit')}, no remote`;
    case 'behind': return `${repo.behind} behind`;
    default: return repo.state;
  }
}

function tooltip({ repos, scanning, progress }) {
  if (scanning && progress && !repos.length) return `repo-radar: scanning ${progress.done}/${progress.total}`;
  const count = needsAttention(repos).length;
  if (!count) return scanning ? 'repo-radar: scanning' : 'repo-radar: all work is committed and pushed';
  return `repo-radar: ${count} ${count === 1 ? 'repo needs' : 'repos need'} attention`;
}

function trayTemplate({ repos, scanning, settings }, { show, openFolder, rescan, quit, setRemind }) {
  const waiting = needsAttention(repos);
  const items = waiting.slice(0, MAX_ITEMS).map((r) => ({
    label: `${r.name.replace(/&/g, '&&')}  ·  ${reason(r)}`,
    submenu: [{ label: 'Open folder', click: () => openFolder(r.id) }],
  }));
  if (waiting.length > MAX_ITEMS) items.push({ label: `and ${waiting.length - MAX_ITEMS} more…`, click: show });
  if (!items.length) items.push({ label: scanning ? 'Scanning…' : 'Nothing waiting', enabled: false });
  return [
    ...items,
    { type: 'separator' },
    { label: scanning ? 'Scanning…' : 'Rescan', enabled: !scanning, click: rescan },
    { label: 'Daily reminder about unpushed work', type: 'checkbox', checked: Boolean(settings && settings.remind),
      click: (item) => setRemind(item.checked) },
    { label: 'Show repo-radar', click: show },
    { label: 'Quit', click: quit },
  ];
}

module.exports = { trayTemplate, tooltip, needsAttention, reason };
