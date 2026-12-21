const test = require('node:test');
const assert = require('node:assert');
const { trayTemplate, tooltip, reason } = require('../src/main/tray-menu');

const changes = (extra) => ({ staged: 0, unstaged: 0, untracked: 0, conflicted: 0, files: [], ...extra });
const repos = [
  { id: 'a', name: 'fish & chips', state: 'uncommitted', changes: changes({ unstaged: 2, untracked: 1 }) },
  { id: 'b', name: 'portfolio', state: 'unpushed', remote: 'github.com/me/p', ahead: 4, unpushed: 4, changes: changes() },
  { id: 'c', name: 'chat', state: 'stale', changes: changes() },
  { id: 'd', name: 'notes', state: 'clean', changes: changes() },
];

test('lists repos with waiting work, each with open folder', () => {
  const calls = [];
  const menu = trayTemplate({ repos, scanning: false }, { openFolder: (id) => calls.push(id) });
  assert.equal(menu[0].label, 'fish && chips  ·  3 changes not committed');
  assert.equal(menu[1].label, 'portfolio  ·  4 not pushed');
  menu[0].submenu[0].click();
  assert.deepEqual(calls, ['a']);
  assert.equal(menu[2].type, 'separator');
  assert.deepEqual(menu.slice(3).map((i) => i.label), ['Rescan', 'Daily reminder about unpushed work', 'Show repo-radar', 'Quit']);
});

test('says so when nothing is waiting', () => {
  assert.equal(trayTemplate({ repos: [], scanning: false }, {})[0].label, 'Nothing waiting');
  assert.equal(trayTemplate({ repos: [], scanning: false }, {})[0].enabled, false);
});

test('keeps the menu short', () => {
  const many = Array.from({ length: 20 }, (_, i) => ({ ...repos[0], id: `r${i}`, name: `r${i}` }));
  const menu = trayTemplate({ repos: many, scanning: false }, {});
  assert.equal(menu[12].label, 'and 8 more…');
});

test('no rescan while a scan is under way', () => {
  const menu = trayTemplate({ repos: [], scanning: true }, {});
  const rescan = menu[menu.findIndex((i) => i.type === 'separator') + 1];
  assert.equal(rescan.label, 'Scanning…');
  assert.equal(rescan.enabled, false);
});

test('tooltip counts the repos that need attention', () => {
  assert.equal(tooltip({ repos, scanning: false }), 'repo-radar: 2 repos need attention');
  assert.equal(tooltip({ repos: repos.slice(1), scanning: false }), 'repo-radar: 1 repo needs attention');
  assert.equal(tooltip({ repos: repos.slice(2), scanning: false }), 'repo-radar: all work is committed and pushed');
  assert.equal(tooltip({ repos: [], scanning: true, progress: { done: 3, total: 40 } }), 'repo-radar: scanning 3/40');
});

test('short reasons', () => {
  assert.equal(reason({ state: 'conflicted', changes: changes({ conflicted: 1 }) }), '1 conflict');
  assert.equal(reason({ state: 'unpushed', remote: null, unpushed: 12 }), '12 commits, no remote');
  assert.equal(reason({ state: 'behind', behind: 3 }), '3 behind');
});

test('the reminder switch shows and sets the setting', () => {
  const set = [];
  const menu = trayTemplate({ repos: [], scanning: false, settings: { remind: true } }, { setRemind: (on) => set.push(on) });
  const item = menu.find((i) => i.type === 'checkbox');
  assert.equal(item.checked, true);
  item.click({ checked: false });
  assert.deepEqual(set, [false]);
});
