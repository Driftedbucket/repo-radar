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

module.exports = { parseStatus, MAX_FILES };
