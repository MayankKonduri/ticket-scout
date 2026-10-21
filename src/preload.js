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
  getUpcoming: (zip, force = false) => ipcRenderer.invoke('catalog:upcoming', { zip, force }),
  onUpcomingProgress: cb => on('upcoming:progress', cb),
  findTheaters: opts => ipcRenderer.invoke('theaters:find', opts),
  movieDates: (movie, zip) => ipcRenderer.invoke('movie:dates', { movie, zip }),
  onTheatersProgress: cb => on('theaters:progress', cb),
  startSearch: opts => ipcRenderer.invoke('search:start', opts),
  cancelSearch: id => ipcRenderer.invoke('search:cancel', id),
  open: url => ipcRenderer.invoke('open:external', url),
  listSaved: () => ipcRenderer.invoke('saved:list'),
  addSaved: item => ipcRenderer.invoke('saved:add', item),
  removeSaved: id => ipcRenderer.invoke('saved:remove', id),
  checkSaved: ids => ipcRenderer.invoke('saved:check', ids),
  onSavedChecking: cb => on('saved:checking', cb),
  onSavedUpdate: cb => on('saved:update', cb),
  onSavedChecked: cb => on('saved:checked', cb),
  onCatalogProgress: cb => on('catalog:progress', cb),
  onSearchEvent: cb => on('search:event', cb),
  onLog: cb => on('app:log', cb),
  onNeedsHuman: cb => on('app:needs-human', cb),
});
