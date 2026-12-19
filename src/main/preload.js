'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

async function call(channel, ...args) {
  const r = await ipcRenderer.invoke(channel, ...args);
  if (r && r.ok) return r.value;
  const e = new Error((r && r.error) || 'Erreur inconnue');
  e.code = r && r.code;
  throw e;
}

const CHANNELS = [
  'app:info', 'prefs:get', 'prefs:set', 'theme:set',
  'sites:list', 'sites:save', 'sites:delete', 'sites:forgetHost',
  'session:open', 'session:close',
  'fs:list', 'fs:mkdir', 'fs:rename', 'fs:chmod', 'fs:exists', 's3:presign', 'web:check', 'fs:delete', 'fs:newfile', 'fs:read', 'fs:write',
  'fs:chmodr', 'fs:preview', 'ext:open', 'watch:start', 'watch:stop', 'xfer:config',
  'xfer:enqueue', 'xfer:pause', 'xfer:resume', 'xfer:cancel', 'xfer:retry', 'xfer:clear', 'sync:compare',
  'term:open', 'term:close', 'dialog:pick', 'local:stat', 'local:places', 'fs:duplicate', 'shell:open', 'shell:reveal', 'sys:privacy', 'ui:zoom', 'win:cursorOut', 'drop:where', 'fs:dirsize', 'backup:list', 'backup:restore', 'backup:reveal', 'ui:progress', 'ui:notify', 'app:restart', 'conf:export', 'conf:pick', 'conf:import', 'update:check', 'update:open', 'i18n:set',
  'mcp:get', 'mcp:set', 'mcp:add', 'mcp:remove', 'mcp:reply', 'mcp:journal', 'mcp:journalClear', 'mcp:doc'
];
const EVENTS = ['log', 'xfer:update', 'xfer:done', 'term:data', 'term:exit', 'theme', 'menu', 'ext:saved', 'watch:sent',
  'mcp:confirm', 'mcp:cancel', 'mcp:open', 'mcp:closeTab', 'mcp:show', 'mcp:changed', 'mcp:sites', 'mcp:prefs', 'mcp:xfer', 'mcp:journal'];

contextBridge.exposeInMainWorld('api', {
  lang: ipcRenderer.sendSync('i18n:lang'), // 'fr' ou 'en', connu avant le premier affichage
  call: (channel, ...args) => {
    if (!CHANNELS.includes(channel)) return Promise.reject(new Error('Canal interdit : ' + channel));
    return call(channel, ...args);
  },
  // Résultat brut { ok, value | error, code } : une erreur levée à travers le pont perdrait son code
  raw: (channel, ...args) => (CHANNELS.includes(channel) ? ipcRenderer.invoke(channel, ...args) : Promise.resolve({ ok: false, error: 'Canal interdit : ' + channel })),
  on: (event, fn) => {
    if (!EVENTS.includes(event)) return;
    ipcRenderer.on(event, (e, payload) => fn(payload));
  },
  termInput: (id, data) => ipcRenderer.send('term:input', id, data),
  termResize: (id, cols, rows) => ipcRenderer.send('term:resize', id, cols, rows),
  pathFor: (file) => webUtils.getPathForFile(file)
});
