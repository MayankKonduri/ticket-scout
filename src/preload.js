const { contextBridge, ipcRenderer } = require('electron');

function on(channel, cb) {
  const fn = (_e, payload) => cb(payload);
  ipcRenderer.on(channel, fn);
  return () => ipcRenderer.removeListener(channel, fn);
}

contextBridge.exposeInMainWorld('scout', {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: patch => ipcRenderer.invoke('settings:set', patch),
  getCatalog: (zip, force = false) => ipcRenderer.invoke('catalog:get', { zip, force }),
  startSearch: opts => ipcRenderer.invoke('search:start', opts),
  cancelSearch: id => ipcRenderer.invoke('search:cancel', id),
  open: url => ipcRenderer.invoke('open:external', url),
  onCatalogProgress: cb => on('catalog:progress', cb),
  onSearchEvent: cb => on('search:event', cb),
  onLog: cb => on('app:log', cb),
  onNeedsHuman: cb => on('app:needs-human', cb),
});
