// Preload for Aurora's own pages (shell + mini player). Exposes an allow-listed IPC bridge.
const { contextBridge, ipcRenderer } = require('electron');

const INVOKE = new Set([
  'app:boot', 'app:openExternal', 'app:relaunch', 'app:clearData',
  'win:control', 'nav', 'nav:load', 'nav:suggest', 'nav:suggestUI', 'layout:drawer', 'layout:overlay',
  'player:command', 'mini:toggle', 'mini:showMain',
  'settings:set', 'settings:pickFolder', 'settings:pickFile', 'settings:openPath', 'shortcuts:status',
  'themes:list', 'themes:apply', 'themes:preview', 'themes:endPreview', 'themes:save', 'themes:delete',
  'themes:import', 'themes:export', 'themes:pickImage',
  'dl:list', 'dl:enqueue', 'dl:current', 'dl:page', 'dl:cancel', 'dl:retry', 'dl:remove', 'dl:clear',
  'dl:open', 'dl:reveal', 'dl:openFolder', 'dl:tools', 'dl:install', 'dl:updateYtdlp', 'dl:formatMenu',
  'update:check', 'update:download', 'update:install', 'adblock:stats', 'nav:search', 'account:signIn', 'account:menu',
  'lib:list', 'lib:scan', 'lib:folders', 'lib:reveal', 'lib:remove', 'lib:addFolder', 'lib:state', 'lib:release',
  'pl:list', 'pl:create', 'pl:rename', 'pl:delete', 'pl:add', 'pl:removeItem', 'pl:move', 'pl:menu', 'pl:addCurrent', 'pl:playYt', 'pl:session', 'lib:openChanged', 'nav:guideEntries', 'nav:guideClick'
]);

const EVENTS = new Set([
  'win:state', 'nav:state', 'nav:error', 'search:pick', 'panel:open', 'toast',
  'player:state', 'theme:applied', 'theme:dynamic', 'themes:changed',
  'settings:changed', 'shortcuts:status',
  'dl:update', 'dl:removed', 'dl:reset', 'dl:added', 'dl:tools-progress', 'update:state', 'focus:search',
  'lib:changed', 'lib:progress', 'lib:command', 'pl:changed', 'pl:ytEvent'
]);

contextBridge.exposeInMainWorld('aurora', {
  invoke(channel, ...args) {
    if (!INVOKE.has(channel)) return Promise.reject(new Error(`Blocked IPC channel: ${channel}`));
    return ipcRenderer.invoke(channel, ...args);
  },
  on(channel, callback) {
    if (!EVENTS.has(channel) || typeof callback !== 'function') return () => {};
    const handler = (_e, payload) => callback(payload);
    ipcRenderer.on(channel, handler);
    return () => ipcRenderer.removeListener(channel, handler);
  }
});
