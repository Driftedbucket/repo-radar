const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, cb) {
  const listener = (_event, data) => cb(data);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

// Repos are named by id only. The main process looks them up in its own list, so the window can
// never make git run in an arbitrary folder. See docs/CONTRACT.md.
const invoke = (channel) => (...args) => ipcRenderer.invoke(channel, ...args.map(String));

contextBridge.exposeInMainWorld('repoRadar', {
  onState: (cb) => subscribe('state', cb),
  getState: invoke('state:get'),
  rescan: invoke('scan:all'),
  rescanOne: invoke('scan:one'),
  openFolder: invoke('repo:folder'),
  openEditor: invoke('repo:editor'),
  openTerminal: invoke('repo:terminal'),
  fetch: invoke('repo:fetch'),
  push: invoke('repo:push'),
  deleteBranch: invoke('repo:deleteBranch'),
  addRoot: invoke('settings:addRoot'),
  removeRoot: invoke('settings:removeRoot'),
  setStaleDays: invoke('settings:staleDays'),
});
