// Opening a repo in the editor or a terminal. Everything is spawned directly, never through a shell,
// so a folder name can never become a command.
const fs = require('fs');
const path = require('path');
const childProcess = require('child_process');

const LINUX_TERMINALS = ['x-terminal-emulator', 'gnome-terminal', 'konsole', 'xfce4-terminal', 'kitty', 'alacritty', 'xterm'];

function findOnPath(names, { env, platform, exists }) {
  const p = platform === 'win32' ? path.win32 : path.posix;
  const dirs = (env.PATH || env.Path || '').split(p.delimiter).filter(Boolean);
  for (const dir of dirs) {
    for (const name of names) {
      const full = p.join(dir, name);
      if (exists(full)) return full;
    }
  }
  return null;
}

function editorCommand(folder, { env, platform, exists }) {
  const opts = { env, platform, exists };
  if (platform === 'win32') {
    // code.cmd is a batch file, and Node will not run those without a shell. Code.exe sits next to
    // its bin folder and opens a folder given to it just the same.
    const cmd = findOnPath(['code.cmd'], opts);
    const candidates = [
      cmd && path.win32.join(path.win32.dirname(cmd), '..', 'Code.exe'),
      env.LOCALAPPDATA && path.win32.join(env.LOCALAPPDATA, 'Programs', 'Microsoft VS Code', 'Code.exe'),
    ].filter(Boolean);
    const exe = candidates.find((c) => exists(c));
    return exe ? { cmd: exe, args: [folder] } : null;
  }
  const code = findOnPath(['code'], opts);
  if (code) return { cmd: code, args: [folder] };
  if (platform === 'darwin' && exists('/Applications/Visual Studio Code.app')) {
    return { cmd: 'open', args: ['-a', 'Visual Studio Code', folder] };
  }
  return null;
}

function terminalCommand(folder, { env, platform, exists }) {
  const opts = { env, platform, exists };
  if (platform === 'win32') {
    // wt reads a ; anywhere on its command line, quoted or not, as the start of another command,
    // so a folder named `x;calc` would run calc. Such a folder gets cmd.exe, started in it.
    const wt = !folder.includes(';') && findOnPath(['wt.exe'], opts);
    if (wt) return { cmd: wt, args: ['-d', folder] };
    return { cmd: env.ComSpec || 'cmd.exe', args: ['/K'], cwd: folder };
  }
  if (platform === 'darwin') return { cmd: 'open', args: ['-a', 'Terminal', folder] };
  const term = findOnPath(LINUX_TERMINALS, opts);
  return term ? { cmd: term, args: [], cwd: folder } : null;
}

// Our own Electron variables would make VS Code (also Electron) start as plain Node.
function cleanEnv(env) {
  return Object.fromEntries(Object.entries(env).filter(([k]) => !k.startsWith('ELECTRON_')));
}

function launch({ cmd, args, cwd }, { spawn, env }) {
  return new Promise((resolve) => {
    let child;
    try {
      // detached: the program outlives repo-radar, and on Windows a console gets its own window.
      child = spawn(cmd, args, { cwd, env: cleanEnv(env), detached: true, stdio: 'ignore', windowsHide: false });
    } catch (err) {
      resolve(err);
      return;
    }
    child.once('error', resolve);
    child.once('spawn', () => {
      child.unref();
      resolve(null);
    });
  });
}

// openPath(folder) -> Promise<string>, '' on success (Electron's shell.openPath).
function isFolder(p) {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

const GONE = { ok: false, message: 'That folder is not there any more. Rescan to update the list.' };

function createOpeners({
  openPath, platform = process.platform, env = process.env, exists = fs.existsSync, spawn = childProcess.spawn, folderExists = isFolder,
}) {
  const deps = { env, platform, exists };

  // openPath runs a file it is given. The scan found a folder, but by the time of the click it may
  // be gone, or something else, so it is checked again.
  async function openFolder(folder) {
    if (!folderExists(folder)) return GONE;
    const problem = await openPath(folder);
    return problem ? { ok: false, message: `Could not open the folder: ${problem}` } : { ok: true, message: 'Opened the folder.' };
  }

  return {
    openFolder,
    async openEditor(folder) {
      if (!folderExists(folder)) return GONE;
      const command = editorCommand(folder, deps);
      if (command && !(await launch(command, { spawn, env }))) return { ok: true, message: 'Opened in VS Code.' };
      return openFolder(folder);
    },
    async openTerminal(folder) {
      if (!folderExists(folder)) return GONE;
      const command = terminalCommand(folder, deps);
      if (!command) return { ok: false, message: 'No terminal found.' };
      const err = await launch(command, { spawn, env });
      return err ? { ok: false, message: `Could not open a terminal: ${err.message}` } : { ok: true, message: 'Opened a terminal.' };
    },
  };
}

module.exports = { createOpeners, editorCommand, terminalCommand, findOnPath };
