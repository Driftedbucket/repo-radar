const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createSettings, usualRoots } = require('../src/core/settings');

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'repo-radar-settings-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('defaults to the usual code folders that exist', (t) => {
  const home = tempDir(t);
  fs.mkdirSync(path.join(home, 'code'));
  fs.mkdirSync(path.join(home, 'source', 'repos'), { recursive: true });
  assert.deepEqual(usualRoots(home), [path.join(home, 'source', 'repos'), path.join(home, 'code')]);
  const settings = createSettings({ file: path.join(home, 'settings.json'), home });
  assert.deepEqual(settings.get(), { roots: [path.join(home, 'source', 'repos'), path.join(home, 'code')], staleDays: 30, ignore: [], remind: true });
});

test('reads saved settings', (t) => {
  const dir = tempDir(t);
  const file = path.join(dir, 'settings.json');
  const root = path.join(dir, 'work');
  fs.writeFileSync(file, JSON.stringify({ roots: [root], staleDays: 14, ignore: ['archive'] }));
  assert.deepEqual(createSettings({ file, home: dir }).get(), { roots: [root], staleDays: 14, ignore: ['archive'], remind: true });
});

test('drops bad values one by one', (t) => {
  const dir = tempDir(t);
  const file = path.join(dir, 'settings.json');
  const root = path.join(dir, 'work');
  fs.writeFileSync(file, JSON.stringify({ roots: [root, 'relative/path', 42], staleDays: 9000, ignore: 'x' }));
  assert.deepEqual(createSettings({ file, home: dir }).get(), { roots: [root], staleDays: 30, ignore: [], remind: true });
});

test('survives a broken file and keeps it aside', (t) => {
  const dir = tempDir(t);
  const file = path.join(dir, 'settings.json');
  fs.writeFileSync(file, '{ "roots": [');
  const settings = createSettings({ file, home: dir, defaultRoots: [dir] });
  assert.deepEqual(settings.get().roots, [dir]);
  assert.equal(fs.readFileSync(`${file}.broken`, 'utf8'), '{ "roots": [');
});

test('hands out copies, not its own state', (t) => {
  const dir = tempDir(t);
  const settings = createSettings({ file: path.join(dir, 'settings.json'), defaultRoots: [dir] });
  settings.get().roots.push('/elsewhere');
  assert.deepEqual(settings.get().roots, [dir]);
});

test('adds and removes roots, and keeps them across restarts', (t) => {
  const dir = tempDir(t);
  const file = path.join(dir, 'nested', 'settings.json');
  const work = path.join(dir, 'work');
  const settings = createSettings({ file, defaultRoots: [] });
  assert.deepEqual(settings.addRoot(work + path.sep).roots, [work]);
  assert.deepEqual(settings.addRoot(work).roots, [work], 'no duplicates');
  assert.deepEqual(createSettings({ file, defaultRoots: [] }).get().roots, [work]);
  assert.deepEqual(settings.removeRoot(work).roots, []);
  assert.deepEqual(createSettings({ file, defaultRoots: [dir] }).get().roots, [], 'an empty list is a choice too');
});

test('refuses relative roots', (t) => {
  const settings = createSettings({ file: path.join(tempDir(t), 's.json'), defaultRoots: [] });
  assert.throws(() => settings.addRoot('code'), /absolute/);
  assert.throws(() => settings.addRoot(undefined), /absolute/);
});

test('stale days must be a whole number from 1 to 365', (t) => {
  const settings = createSettings({ file: path.join(tempDir(t), 's.json'), defaultRoots: [] });
  assert.equal(settings.setStaleDays('14').staleDays, 14);
  for (const bad of [0, 366, 2.5, 'soon', -1]) assert.throws(() => settings.setStaleDays(bad), /1 to 365/);
  assert.equal(settings.get().staleDays, 14);
});

test('leaves no temp file behind', (t) => {
  const dir = tempDir(t);
  const settings = createSettings({ file: path.join(dir, 'settings.json'), defaultRoots: [] });
  settings.setStaleDays(10);
  assert.deepEqual(fs.readdirSync(dir), ['settings.json']);
});

test('the daily reminder can be switched off and stays off', (t) => {
  const file = path.join(tempDir(t), 's.json');
  const settings = createSettings({ file, defaultRoots: [] });
  assert.equal(settings.setRemind(false).remind, false);
  assert.equal(createSettings({ file, defaultRoots: [] }).get().remind, false);
});
