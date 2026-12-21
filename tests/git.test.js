const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const path = require('path');
const { createGit, gitEnv } = require('../src/core/git');

function fakeExec(result) {
  const calls = [];
  const execFile = (file, args, options, cb) => {
    calls.push({ file, args, options });
    setImmediate(() => cb(result.err || null, result.stdout || '', result.stderr || ''));
  };
  return { execFile, calls };
}

test('runs git without a shell, read-only and without prompts', async () => {
  const fake = fakeExec({ stdout: 'ok' });
  const git = createGit({ execFile: fake.execFile, timeoutMs: 1234 });
  assert.equal(await git.run('/code/shop', ['status']), 'ok');
  const [call] = fake.calls;
  assert.equal(call.file, 'git');
  assert.deepEqual(call.args.slice(-1), ['status']);
  assert.ok(call.args.includes('core.fsmonitor=false'));
  assert.equal(call.options.timeout, 1234);
  assert.equal(call.options.shell, undefined);
  assert.equal(call.options.env.GIT_OPTIONAL_LOCKS, '0');
  assert.equal(call.options.env.GIT_TERMINAL_PROMPT, '0');
  assert.equal(call.options.env.LC_ALL, 'C');
});

test('ignores a GIT_DIR inherited from the parent process', () => {
  const env = gitEnv('/code/shop', { PATH: 'x', GIT_DIR: '/elsewhere/.git', GIT_WORK_TREE: '/elsewhere' });
  assert.equal(env.GIT_DIR, undefined);
  assert.equal(env.GIT_WORK_TREE, undefined);
  assert.equal(env.PATH, 'x');
  assert.equal(env.GIT_CEILING_DIRECTORIES, path.dirname(path.resolve('/code/shop')));
});

test('failures become short messages', async () => {
  const cases = [
    [{ code: 128 }, "fatal: detected dubious ownership in repository at 'C:/x'\nTo add an exception...", /safe\.directory/],
    [{ code: 128 }, 'fatal: not a git repository (or any of the parent directories): .git', /^not a git repository$/],
    [{ killed: true, signal: 'SIGTERM' }, '', /^git took too long$/],
    [{ code: 'ENOENT' }, '', /^git is not installed$/],
    [{ code: 128 }, 'warning: x\nfatal: bad object HEAD', /^bad object HEAD$/],
  ];
  for (const [err, stderr, expected] of cases) {
    const git = createGit({ execFile: fakeExec({ err: Object.assign(new Error('Command failed'), err), stderr }).execFile });
    await assert.rejects(git.run('/x', ['status']), (e) => expected.test(e.message) && e.stderr === stderr);
  }
});

test('exit codes marked ok resolve with the output', async () => {
  const git = createGit({ execFile: fakeExec({ err: Object.assign(new Error('x'), { code: 1 }), stdout: '' }).execFile });
  assert.equal(await git.run('/x', ['config', '--get', 'nope'], { ok: [1] }), '');
});

test('runs the real git', async () => {
  const out = await createGit().run(os.tmpdir(), ['--version']);
  assert.match(out, /^git version/);
});

test('explanations leave out credentials in URLs', () => {
  const { explain, redact } = require('../src/core/git');
  assert.equal(explain(new Error('x'), "fatal: repository 'https://u:tok@host/x' not found"), "repository 'https://host/x' not found");
  assert.equal(redact('ssh://git@host/x and http://a:b@c/d and git@host:me/x'), 'ssh://host/x and http://c/d and git@host:me/x');
});

test('a repo config cannot turn on the ext:: transport, whose URL is a command', async () => {
  const { git: helperGit, tempDir } = require('./helpers/repos');
  const fs = require('fs');
  const dir = tempDir();
  try {
    helperGit(dir, ['init', '-q']);
    const marker = path.join(dir, 'ext-ran').replace(/\\/g, '/');
    helperGit(dir, ['config', 'protocol.ext.allow', 'always']);
    helperGit(dir, ['remote', 'add', 'origin', `ext::sh -c "echo ran > '${marker}'"`]);
    await assert.rejects(createGit().run(dir, ['fetch', '--prune']), /not allowed/);
    assert.equal(fs.existsSync(marker), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
