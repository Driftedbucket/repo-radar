// Pure parsers for git's machine-readable output. Each takes the text a git command printed.

const MAX_FILES = 50;

// The status letter shown for a file: M A D R U ?. Copies count as added, type changes as modified.
function letterOf(xy) {
  const code = xy[0] !== '.' ? xy[0] : xy[1];
  if (code === 'C') return 'A';
  if (code === 'T') return 'M';
  return code;
}

// `git status --porcelain=v2 --branch --show-stash -z`. Records end in NUL; a rename is followed
// by a second record holding the old path. Paths can hold spaces, so fields are split by count.
function parseStatus(text) {
  const result = {
    oid: null, branch: null, detached: false, upstream: null, ahead: 0, behind: 0, stashes: 0,
    changes: { staged: 0, unstaged: 0, untracked: 0, conflicted: 0, files: [] },
  };
  const { changes } = result;
  const add = (filePath, status) => {
    if (changes.files.length < MAX_FILES) changes.files.push({ path: filePath, status });
  };
  const records = text.split('\0');
  for (let i = 0; i < records.length; i++) {
    const record = records[i];
    if (record.startsWith('# ')) {
      const [key, ...rest] = record.slice(2).split(' ');
      const value = rest.join(' ');
      if (key === 'branch.oid') result.oid = value === '(initial)' ? null : value;
      else if (key === 'branch.head') {
        result.detached = value === '(detached)';
        result.branch = result.detached ? null : value;
      } else if (key === 'branch.upstream') result.upstream = value;
      else if (key === 'branch.ab') {
        const m = value.match(/^\+(\d+) -(\d+)$/);
        if (m) [result.ahead, result.behind] = [Number(m[1]), Number(m[2])];
      } else if (key === 'stash') result.stashes = Number(value) || 0;
    } else if (record[0] === '1' || record[0] === '2') {
      const fields = record.split(' ');
      const xy = fields[1];
      const filePath = fields.slice(record[0] === '1' ? 8 : 9).join(' ');
      if (xy[0] !== '.') changes.staged++;
      if (xy[1] !== '.') changes.unstaged++;
      add(filePath, letterOf(xy));
      if (record[0] === '2') i++; // skip the original path
    } else if (record[0] === 'u') {
      changes.conflicted++;
      add(record.split(' ').slice(10).join(' '), 'U');
    } else if (record[0] === '?') {
      changes.untracked++;
      add(record.slice(2), '?');
    }
  }
  return result;
}

// The fields asked of `git for-each-ref`, NUL between fields and a newline after each ref.
const REF_FORMAT = ['%(refname)', '%(objectname)', '%(committerdate:unix)', '%(upstream)', '%(upstream:track)', '%(symref)'].join('%00');

// Local branches, plus the ref origin/HEAD points at when it was asked for.
function parseRefs(text) {
  const branches = [];
  let originHead = null;
  for (const line of text.split('\n')) {
    if (!line) continue;
    const [ref, oid, date, upstream = '', track = '', symref] = line.split('\0');
    if (ref === 'refs/remotes/origin/HEAD') {
      originHead = symref || null;
      continue;
    }
    if (!ref.startsWith('refs/heads/')) continue;
    const ahead = /ahead (\d+)/.exec(track);
    const behind = /behind (\d+)/.exec(track);
    // An upstream can be another local branch; only a remote one means the commits are pushed.
    branches.push({
      name: ref.slice('refs/heads/'.length),
      oid,
      lastCommit: date ? Number(date) * 1000 : null,
      upstream: upstream ? upstream.replace(/^refs\/(remotes|heads)\//, '') : null,
      remoteUpstream: upstream.startsWith('refs/remotes/'),
      gone: track === '[gone]',
      ahead: ahead ? Number(ahead[1]) : 0,
      behind: behind ? Number(behind[1]) : 0,
    });
  }
  return { branches, originHead };
}

// `git config -z --get-regexp`: each entry is the key, a newline, the value, then NUL.
function parseConfig(text) {
  const values = new Map();
  for (const entry of text.split('\0')) {
    const at = entry.indexOf('\n');
    if (at > 0) values.set(entry.slice(0, at), entry.slice(at + 1));
  }
  return values;
}

// `git config -z --show-scope --get-regexp`: scope, NUL, then an entry as above. In file order,
// so a later entry for the same key wins, as in git.
function parseScopedConfig(text) {
  const entries = [];
  const parts = text.split('\0');
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const at = parts[i + 1].indexOf('\n');
    if (at > 0) entries.push({ scope: parts[i], key: parts[i + 1].slice(0, at), value: parts[i + 1].slice(at + 1) });
  }
  return entries;
}

// A remote URL fit to show on screen: no scheme, user, password, token, query or `.git`.
// `https://me:ghp_x@github.com/me/shop.git` and `git@github.com:me/shop.git` both become
// `github.com/me/shop`. Local paths stay as they are.
function cleanRemote(url) {
  if (!url || !url.trim()) return null;
  let text = url.trim();
  const scheme = /^([a-z][a-z0-9+.-]*):\/\/(.*)$/i.exec(text);
  // scp-like `user@host:path`; `C:/x` and `C:\x` are Windows paths, not hosts.
  const scp = !scheme && /^(?:[^@/\\\s]+@)?([^:/\\\s]{2,}):(.+)$/.exec(text);
  if (scheme) {
    const [, name, full] = scheme;
    if (name.toLowerCase() === 'file') return full.replace(/^\/([a-z]:)/i, '$1');
    // Cut at the last @ anywhere: a token with an unescaped / in it must not leak its tail.
    const rest = full.slice(full.lastIndexOf('@') + 1);
    const slash = rest.indexOf('/');
    const authority = slash < 0 ? rest : rest.slice(0, slash);
    const host = authority.replace(/:(22|80|443)$/, '');
    text = host + (slash < 0 ? '' : rest.slice(slash));
  } else if (scp) {
    text = `${scp[1]}/${scp[2].replace(/^\/+/, '')}`;
  } else {
    return text;
  }
  return text.replace(/[?#].*$/, '').replace(/\/+$/, '').replace(/\.git$/, '') || null;
}

// `git rev-list --parents --branches --not --remotes` prints every commit no remote has, one per
// line with its parents. That one list answers for all branches: the commits a branch has that no
// remote has are the ones reached from its tip without leaving the list, because a commit any
// remote has takes all its ancestors with it.
function parseRevList(text) {
  const parents = new Map();
  for (const line of text.split('\n')) {
    const [oid, ...rest] = line.trim().split(' ');
    if (oid) parents.set(oid, rest);
  }
  return parents;
}

function countUnpushed(parents, tip) {
  const seen = new Set();
  const todo = parents.has(tip) ? [tip] : [];
  while (todo.length) {
    const oid = todo.pop();
    if (seen.has(oid)) continue;
    seen.add(oid);
    for (const p of parents.get(oid)) if (parents.has(p) && !seen.has(p)) todo.push(p);
  }
  return seen.size;
}

module.exports = {
  parseStatus, parseRefs, parseConfig, parseScopedConfig, cleanRemote, parseRevList, countUnpushed, REF_FORMAT, MAX_FILES,
};
