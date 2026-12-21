const test = require('node:test');
const assert = require('node:assert');
const { createReminder, reminderFor } = require('../src/main/reminder');

const DAY = 86_400_000;
const NOW = 100 * DAY;
const repo = (name, unpushed, ageDays) => ({ name, branches: [{ name: 'main', unpushed, lastCommit: NOW - ageDays * DAY }] });

test('names the repos with commits unpushed for over a day', () => {
  const note = reminderFor([repo('shop', 2, 3), repo('fresh', 1, 0.2), repo('clean', 0, 9)], NOW);
  assert.deepEqual(note, { title: '1 repo has unpushed work', body: 'Not pushed for over a day: shop.' });
  assert.equal(reminderFor([repo('fresh', 1, 0.2)], NOW), null);
});

test('keeps the list of names short', () => {
  const note = reminderFor(['a', 'b', 'c', 'd', 'e'].map((n) => repo(n, 1, 2)), NOW);
  assert.equal(note.body, 'Not pushed for over a day: a, b, c and 2 more.');
});

test('nudges at most once a day, after a finished scan, and only when on', () => {
  const shown = [];
  let last = null;
  let on = true;
  let time = NOW;
  const reminder = createReminder({ show: (n) => shown.push(n), enabled: () => on, lastAt: () => last, saveLast: (t) => { last = t; }, now: () => time });
  const state = { repos: [repo('shop', 2, 3)], scanning: false, lastScan: NOW };
  assert.equal(reminder.check({ ...state, scanning: true }), false);
  assert.equal(reminder.check(state), true);
  time += DAY / 2;
  assert.equal(reminder.check(state), false);
  time += DAY;
  on = false;
  assert.equal(reminder.check(state), false);
  on = true;
  assert.equal(reminder.check(state), true);
  assert.equal(shown.length, 2);
});
