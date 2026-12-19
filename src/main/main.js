'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, nativeTheme, safeStorage, Menu } = require('electron');
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { Store } = require('./store');
const { execFile, spawn } = require('child_process');
const { createAdapter, SftpAdapter, FsAdapter, LocalAdapter, vin, vout, WIN } = require('./adapters');
const px = path.posix;
const { TransferManager, compareDirs, skipName } = require('./transfers');
const i18n = require('../shared/i18n');
const confFile = require('./backup');
const { createMcp } = require('./mcp');
const { createClients } = require('./mcp-clients');
const { readSettings: mcpSettings } = require('./mcp-defs');
const T = i18n.T;

// Crochets de test, actifs uniquement en développement.
const DEV = !app.isPackaged;
let TEST = null;
const DEFAULT_USERDATA = app.getPath('userData');
// Accès des IA en mode direct (MCP) : instance sans fenêtre, lancée par le relais mcp-stdio.js ; elle écrit dans ce fichier où la joindre
const HEADLESS = (process.argv.find((a) => a.startsWith('--mcp-direct=')) || '').slice('--mcp-direct='.length);
if (HEADLESS && process.platform === 'darwin') { try { app.setActivationPolicy('accessory'); } catch (e) {} try { if (app.dock) app.dock.hide(); } catch (e) {} }
if (DEV && process.env.EBFTP_USERDATA) app.setPath('userData', process.env.EBFTP_USERDATA);
if (DEV && process.env.EBFTP_TEST) { try { TEST = JSON.parse(process.env.EBFTP_TEST); } catch (e) {} }

let win = null;
let store = null;
let transfers = null;
let mcp = null;      // accès des IA (voir mcp.js)
let clients = null;  // déclaration dans Claude, ChatGPT / Codex (voir mcp-clients.js)
const H = {};        // fonctions des canaux, appelées aussi par les outils MCP
const sessions = new Map();   // id -> { id, cfg, adapter, label }
const terminals = new Map();  // id -> { conn, stream }
const localFs = new LocalAdapter();
const edits = new Map();     // fichiers distants ouverts dans un éditeur externe
const watchers = new Map();  // dossiers locaux en envoi automatique
const MAX_EDIT = 5 * 1024 * 1024;

function emit(channel, payload) { if (win && !win.isDestroyed()) win.webContents.send(channel, payload); }
function log(level, text) { emit('log', { level, text, time: Date.now() }); }

function ctx() {
  return {
    log,
    mountsDir: path.join(app.getPath('userData'), 'mounts'),
    checkHostKey: (h, p, fp) => store.checkHostKey(h, p, fp)
  };
}

function adapterFor(sid) {
  if (sid === 'local') return localFs;
  const s = sessions.get(sid);
  if (!s) throw new Error(T('Session fermée.'));
  return s.adapter;
}

function createWindow() {
  win = new BrowserWindow({
    width: 1360, height: 860, minWidth: 940, minHeight: 600,
    titleBarStyle: WIN ? 'hidden' : 'hiddenInset',
    titleBarOverlay: WIN ? overlayColors() : undefined,
    trafficLightPosition: { x: 18, y: 20 },
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0e0e13' : '#ecebf2',
    show: !TEST,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: false, spellcheck: false
    }
  });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.on('closed', () => { win = null; });

  if (TEST) {
    win.webContents.once('did-finish-load', async () => {
      try {
        if (TEST.size) win.setContentSize(TEST.size[0], TEST.size[1]);
        if (TEST.js) await win.webContents.executeJavaScript(TEST.js, true);
        await new Promise((r) => setTimeout(r, TEST.delay || 1200));
        if (TEST.shot) { win.showInactive(); await new Promise((r) => setTimeout(r, 400)); const img = await win.webContents.capturePage(); fs.writeFileSync(TEST.shot, img.toPNG()); }
        if (TEST.out) { const r = await win.webContents.executeJavaScript('JSON.stringify(window.__testResult||null)'); fs.writeFileSync(TEST.out, r); }
      } catch (e) { console.error('TEST', e); }
      app.quit();
    });
  }
}

function overlayColors() {
  const dark = nativeTheme.shouldUseDarkColors;
  return { color: dark ? '#0d0d12' : '#ecebf2', symbolColor: dark ? '#eeedf4' : '#15141c', height: 44 };
}

function buildMenu() {
  const send = (cmd) => () => emit('menu', cmd);
  const tpl = [
    { label: 'EBSoftFTP', submenu: [
      { role: 'about', label: T('À propos d\'EBSoftFTP') }, { type: 'separator' },
      { role: 'hide', label: T('Masquer EBSoftFTP') }, { role: 'hideOthers', label: T('Masquer les autres') }, { role: 'unhide', label: T('Tout afficher') },
      { type: 'separator' }, { role: 'quit', label: T('Quitter EBSoftFTP') }
    ] },
    { label: T('Fichier'), submenu: [
      { label: T('Nouveau site…'), accelerator: 'CmdOrCtrl+N', click: send('new-site') },
      { label: T('Connexion rapide'), accelerator: 'CmdOrCtrl+K', click: send('quick') },
      { label: T('Réglages…'), accelerator: 'CmdOrCtrl+,', click: send('settings') },
      { label: T('Copie locale (deux dossiers de ce poste)'), accelerator: 'CmdOrCtrl+L', click: send('local-copy') },
      { type: 'separator' },
      { label: T('Fermer l\'onglet'), accelerator: 'CmdOrCtrl+W', click: send('close-tab') }
    ] },
    { label: T('Édition'), submenu: [
      { role: 'undo', label: T('Annuler') }, { role: 'redo', label: T('Rétablir') }, { type: 'separator' },
      { role: 'cut', label: T('Couper') }, { role: 'copy', label: T('Copier') }, { role: 'paste', label: T('Coller') }, { role: 'selectAll', label: T('Tout sélectionner') }
    ] },
    { label: T('Présentation'), submenu: [
      { label: T('Deux colonnes'), accelerator: 'CmdOrCtrl+1', click: send('layout-dual') },
      { label: T('Deux rangées'), accelerator: 'CmdOrCtrl+2', click: send('layout-stack') },
      { label: T('Serveur seul'), accelerator: 'CmdOrCtrl+3', click: send('layout-remote') },
      { type: 'separator' },
      { label: T('Actualiser'), accelerator: 'CmdOrCtrl+R', click: send('refresh') },
      { label: T('Fichiers cachés'), accelerator: 'CmdOrCtrl+Shift+.', click: send('hidden') },
      { label: 'Terminal', accelerator: 'CmdOrCtrl+T', click: send('terminal') },
      { label: T('Transferts'), accelerator: 'CmdOrCtrl+J', click: send('transfers') },
      { type: 'separator' },
      { role: 'togglefullscreen', label: T('Plein écran') },
      ...(DEV ? [{ role: 'toggleDevTools', label: T('Outils de développement') }] : [])
    ] },
    { label: T('Fenêtre'), submenu: [{ role: 'minimize', label: T('Réduire') }, { role: 'zoom', label: 'Zoom' }] }
  ];
  Menu.setApplicationMenu(WIN ? null : Menu.buildFromTemplate(tpl));
}

/* ------------------------------------------------------------------ IPC */
function handle(channel, fn) {
  H[channel] = fn;
  ipcMain.handle(channel, async (ev, ...args) => {
    try { return { ok: true, value: await fn(...args) }; }
    catch (e) {
      // Refus du système (macOS : Bureau, Documents, Téléchargements, disques externes… protégés par application)
      if (e && (e.code === 'EPERM' || e.code === 'EACCES')) return { ok: false, code: 'PERM', error: (process.platform === 'darwin' ? T('macOS a refusé l\'accès') : T('Accès refusé par le système')) + (e.path ? T(' à « ') + path.basename(e.path) + T(' »') : '') + '.' };
      return { ok: false, error: (e && e.message) || String(e), code: e && e.code };
    }
  });
}

function registerIpc() {
  let BUILD = { version: app.getVersion(), build: 0, date: '' };
  try { BUILD = Object.assign(BUILD, JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'build.json'), 'utf8'))); } catch (e) {}
  handle('app:info', () => ({ lang: i18n.lang, langPref: store.getPref('lang') || 'auto', version: BUILD.version, build: BUILD.build, buildDate: BUILD.date, home: vout(os.homedir()), user: os.userInfo().username, dark: nativeTheme.shouldUseDarkColors, win: WIN || (DEV && !!process.env.EBFTP_FAKEWIN) }));
  // Taille du texte : zoom de toute l'interface (terminal et éditeur compris)
  handle('ui:zoom', (z) => { const f = Math.min(1.5, Math.max(0.8, Number(z) || 1)); store.setPref('zoom', f); if (win && !win.isDestroyed()) win.webContents.setZoomFactor(f); return f; });
  // Le pointeur est-il hors de la fenêtre ? (fin d'un glisser vers le Finder ou le Bureau)
  handle('win:cursorOut', () => {
    if (!win || win.isDestroyed()) return false;
    const p = require('electron').screen.getCursorScreenPoint(); const b = win.getBounds();
    return p.x < b.x || p.y < b.y || p.x > b.x + b.width || p.y > b.y + b.height;
  });
  // Fin d'un glisser hors de la fenêtre : quel dossier du Finder (ou le Bureau) se trouve sous le pointeur ?
  handle('drop:where', () => new Promise((resolve) => {
    if (process.platform !== 'darwin') return resolve(null);
    let script = '';
    try { script = fs.readFileSync(path.join(__dirname, 'finder-drop.jxa.js'), 'utf8'); } catch (e) { return resolve(null); }
    const p = require('electron').screen.getCursorScreenPoint();
    execFile('/usr/bin/osascript', ['-l', 'JavaScript', '-e', script, String(p.x), String(p.y), 'finder'], { timeout: 60000 }, (err, out) => {
      if (err) return resolve({ denied: /-1743|not authorized|autoris/i.test(String(err.message)) });
      try {
        const r = JSON.parse(String(out).trim());
        if (r.path) { r.path = r.path.replace(/\/+$/, '') || '/'; if (!fs.existsSync(r.path)) return resolve(null); }
        resolve(r);
      } catch (e) { resolve(null); }
    });
  }));
  // later : la préférence est enregistrée, la langue affichée ne change qu'au prochain lancement
  handle('i18n:set', (l, later) => { const v = l === 'fr' || l === 'en' ? l : 'auto'; store.setPref('lang', v); if (!later) { i18n.setLang(i18n.pick(v, app.getPreferredSystemLanguages())); buildMenu(); } return i18n.lang; });
  handle('app:restart', () => { setTimeout(() => { app.relaunch(); app.exit(0); }, 150); });
  handle('prefs:get', (k) => store.getPref(k));
  handle('prefs:set', (k, v) => store.setPref(k, v));
  handle('theme:set', (mode) => { nativeTheme.themeSource = mode === 'light' || mode === 'dark' ? mode : 'system'; store.setPref('theme', mode); });

  handle('sites:list', () => store.listSites());
  handle('sites:save', (site) => store.saveSite(site));
  handle('sites:delete', (id) => store.deleteSite(id));
  /* Sauvegarde : export et import des sites et des favoris (voir backup.js) */
  let pendingBackup = null;
  const devConf = !app.isPackaged && process.env.EBFTP_CONF_FILE; // essais automatiques : pas de boîte de dialogue
  handle('conf:export', async (opts) => {
    const phrase = opts && opts.passwords ? String(opts.phrase || '') : '';
    if (opts && opts.passwords && phrase.length < 8) throw new Error(T('La phrase secrète doit compter au moins 8 caractères.'));
    const day = new Date().toISOString().slice(0, 10);
    const r = devConf ? { filePath: devConf } : await dialog.showSaveDialog(win, { title: T('Exporter les sites et les favoris'), defaultPath: path.join(app.getPath('documents'), 'EBSoftFTP-' + day + '.ebsoftftp.json'), filters: [{ name: 'EBSoftFTP', extensions: ['json'] }] });
    if (r.canceled || !r.filePath) return null;
    const sites = [];
    for (const s of store.data.sites) sites.push(phrase ? await store.getSiteFull(s.id) : await store.publicSite(s));
    const out = confFile.pack({ version: BUILD.version, sites, bookmarks: store.getPref('bookmarks'), favNames: store.getPref('favNames') }, phrase);
    await fs.promises.writeFile(r.filePath, JSON.stringify(out, null, 2), { mode: 0o600 });
    return { path: vout(r.filePath), sites: sites.length, passwords: !!phrase };
  });
  handle('conf:pick', async () => {
    const r = devConf ? { filePaths: [devConf] } : await dialog.showOpenDialog(win, { title: T('Importer des sites et des favoris'), properties: ['openFile'], filters: [{ name: 'EBSoftFTP', extensions: ['json'] }] });
    if (r.canceled || !r.filePaths.length) return null;
    const st = await fs.promises.stat(r.filePaths[0]);
    if (st.size > 8 * 1024 * 1024) throw new Error(T('Sauvegarde trop volumineuse.'));
    let obj; try { obj = JSON.parse(await fs.promises.readFile(r.filePaths[0], 'utf8')); } catch (e) { throw new Error(T('Ce fichier n\'est pas une sauvegarde EBSoftFTP.')); }
    pendingBackup = confFile.check(obj);
    const ids = new Set(store.data.sites.map((s) => s.id));
    return { name: path.basename(r.filePaths[0]), version: pendingBackup.version, date: pendingBackup.date, sites: pendingBackup.sites.length, known: pendingBackup.sites.filter((s) => ids.has(s.id)).length, favs: Object.values(pendingBackup.bookmarks).reduce((n, l) => n + l.length, 0), passwords: !!pendingBackup.box };
  });
  handle('conf:import', async (opts) => {
    const b = pendingBackup;
    if (!b) throw new Error(T('Choisissez d\'abord un fichier de sauvegarde.'));
    const secrets = b.box && opts && opts.phrase ? confFile.open(b.box, opts.phrase) : {};
    let added = 0, updated = 0, withPw = 0;
    for (const s of b.sites) {
      const known = s.id && store.data.sites.some((x) => x.id === s.id);
      const sec = s.id && secrets && typeof secrets[s.id] === 'object' ? secrets[s.id] : null;
      const input = Object.assign({}, s);
      if (sec && typeof sec.password === 'string' && sec.password) { input.password = sec.password; withPw++; }
      if (sec && typeof sec.passphrase === 'string' && sec.passphrase) input.passphrase = sec.passphrase;
      // une fiche inconnue garde son identifiant : ses favoris y sont rattachés
      if (!known && s.id) { store.data.sites.push({ id: s.id, host: s.host, secret: '' }); }
      await store.saveSite(input);
      if (known) updated++; else added++;
    }
    store.setPref('bookmarks', confFile.mergeFavs(store.getPref('bookmarks'), b.bookmarks));
    store.setPref('favNames', confFile.mergeNames(store.getPref('favNames'), b.favNames));
    pendingBackup = null;
    return { added, updated, passwords: withPw };
  });
  handle('sites:forgetHost', (host, port) => store.forgetHostKey(host, Number(port) || 22));

  handle('session:open', async (payload) => {
    if (payload.local) {
      // Copie locale : les deux colonnes donnent sur ce poste (disques, clés USB, partages réseau montés)
      const id = crypto.randomBytes(6).toString('hex'), home = vout(os.homedir());
      sessions.set(id, { id, cfg: { protocol: 'local' }, adapter: new LocalAdapter(), label: T('Copie locale'), local: true });
      return { id, label: T('Copie locale'), home, start: home, protocol: 'local', canTerminal: false, localPath: '' };
    }
    let cfg;
    if (payload.siteId) cfg = await store.getSiteFull(payload.siteId);
    else cfg = Object.assign({ auth: 'password' }, payload.quick);
    if (!cfg) throw new Error(T('Site introuvable.'));
    if (payload.password !== undefined) cfg.password = payload.password;
    if (!cfg.host) throw new Error(T('Indiquez un hôte.'));
    const adapter = createAdapter(cfg, ctx());
    const label = cfg.name || ((cfg.user ? cfg.user + '@' : '') + cfg.host);
    log('info', T('Connexion à ') + label + ' (' + cfg.protocol.toUpperCase() + ')…');
    await adapter.connect();
    let home = '/';
    try { home = await adapter.home(); } catch (e) {}
    let start = cfg.remotePath || home;
    if (cfg.remotePath) { try { await adapter.list(cfg.remotePath); } catch (e) { start = home; log('warn', T('Dossier distant ') + cfg.remotePath + T(' inaccessible, ouverture de ') + home); } }
    const id = crypto.randomBytes(6).toString('hex');
    sessions.set(id, { id, cfg, adapter, label });
    log('ok', T('Connecté à ') + label);
    return { id, label, home, start, protocol: cfg.protocol, canTerminal: cfg.protocol !== 'smb' && cfg.protocol !== 's3' && cfg.protocol.indexOf('webdav') !== 0, localPath: cfg.localPath || '' };
  });

  const isLocalSid = (sid) => sid === 'local' || !!(sessions.get(sid) && sessions.get(sid).local);

  handle('session:close', (id) => {
    const s = sessions.get(id);
    if (!s) return;
    transfers.closeSession(id);
    cleanupSession(id);
    for (const [tid, t] of terminals) if (t.sessionId === id) closeTerminal(tid);
    try { s.adapter.close(); } catch (e) {}
    sessions.delete(id);
    log('info', T('Déconnecté de ') + s.label);
  });

  handle('fs:list', (sid, dir) => adapterFor(sid).list(dir));
  handle('fs:mkdir', (sid, p) => adapterFor(sid).mkdir(p));
  handle('fs:rename', (sid, a, b) => adapterFor(sid).rename(a, b));
  handle('fs:chmod', (sid, p, mode) => adapterFor(sid).chmod(p, mode));
  handle('fs:exists', (sid, p) => adapterFor(sid).exists(p));
  /* Mises à jour : le site publie la dernière version dans maj.php (voir site/). L'application ne télécharge
     ni n'installe rien seule : elle propose d'ouvrir le fichier dans le navigateur. */
  const UPDATE_BASE = 'https://ebsoft.studio/ftp/';
  const updateUrl = () => (DEV && process.env.EBFTP_UPDATE_URL) || UPDATE_BASE + 'maj.php';
  const newer = (a, b) => { // a plus récent que b ?
    const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
    for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); }
    return false;
  };
  handle('update:check', async () => {
    let r;
    try { r = await fetch(updateUrl() + '?v=' + encodeURIComponent(BUILD.version) + '&os=' + (WIN ? 'win' : 'mac'), { redirect: 'follow', signal: AbortSignal.timeout(8000), headers: { accept: 'application/json' } }); }
    catch (e) { throw new Error(T('Le site des mises à jour ne répond pas. Vérifiez votre connexion.')); }
    if (!r.ok) throw new Error(T('Le site des mises à jour a répondu ') + r.status + '.');
    let d; try { d = await r.json(); } catch (e) { throw new Error(T('Réponse illisible du site des mises à jour.')); }
    if (!d || !/^\d+\.\d+\.\d+$/.test(String(d.version || ''))) throw new Error(T('Réponse illisible du site des mises à jour.'));
    const pkg = WIN ? (d.win || d.portable) : d.mac;
    const base = new URL(updateUrl());
    let url = '';
    // le lien doit rester sur le site des mises à jour
    if (pkg && pkg.file && /^[\w-][\w.-]*(\/[\w-][\w.-]*)*$/.test(pkg.file)) url = new URL(pkg.file, base).href;
    return { current: BUILD.version, latest: d.version, newer: newer(d.version, BUILD.version) && !!url, url, size: (pkg && pkg.size) || 0, date: d.date || '', notes: String(d.notes || '').slice(0, 4000), notesEn: String(d.notes_en || '').slice(0, 4000), page: UPDATE_BASE };
  });
  handle('update:open', (url) => {
    const base = new URL(updateUrl());
    const u = new URL(String(url));
    if (u.origin !== base.origin || !u.pathname.startsWith(base.pathname.replace(/[^/]*$/, ''))) throw new Error(T('Adresse de mise à jour inattendue.'));
    return shell.openExternal(u.href);
  });
  // Vérifie qu'une adresse web répond (HEAD, ou GET d'un octet si le serveur refuse HEAD)
  handle('web:check', async (url) => {
    if (!/^https?:\/\/[^\s/]+/i.test(String(url))) throw new Error(T('Adresse web invalide.'));
    const ask = async (method) => {
      const r = await fetch(url, { method, redirect: 'follow', signal: AbortSignal.timeout(6000), headers: method === 'GET' ? { Range: 'bytes=0-0' } : {} });
      try { if (r.body) await r.body.cancel(); } catch (e) {}
      return r.status;
    };
    try {
      let status = await ask('HEAD');
      if (status === 405 || status === 501) status = await ask('GET');
      return { ok: status >= 200 && status < 400, status };
    } catch (e) {
      const code = (e && e.cause && e.cause.code) || (e && e.name);
      const why = { ENOTFOUND: T('nom de domaine introuvable'), ECONNREFUSED: T('connexion refusée'), TimeoutError: T('délai dépassé'), CERT_HAS_EXPIRED: T('certificat expiré'), ERR_TLS_CERT_ALTNAME_INVALID: T('certificat d\'un autre domaine') }[code];
      return { ok: false, status: 0, error: why || (e && e.message) || 'injoignable' };
    }
  });
  handle('s3:presign', (sid, p, seconds) => {
    const a = adapterFor(sid);
    if (typeof a.presign !== 'function') throw new Error(T('Le lien de partage n\'existe que pour un stockage S3.'));
    return a.presign(p, seconds);
  });
  handle('fs:delete', async (sid, items, permanent) => {
    for (const it of items) {
      if (isLocalSid(sid)) {
        const real = path.normalize(vin(it.path));
        if (permanent) { await fsp.rm(real, { recursive: true, force: true }); continue; }
        try { await shell.trashItem(real); } catch (e) {
          if (!fs.existsSync(real)) continue;
          // Deuxième essai par le Finder : il sait mettre à la Corbeille les fichiers d'iCloud Drive et des volumes réseau
          if (process.platform === 'darwin') {
            await new Promise((res) => execFile('/usr/bin/osascript', ['-e', 'on run argv', '-e', 'tell application "Finder" to delete (POSIX file (item 1 of argv) as alias)', '-e', 'end run', real], { timeout: 20000 }, () => res()));
            if (!fs.existsSync(real)) continue;
          }
          // Pourquoi ? soit le système refuse l'accès au dossier, soit ce volume n'a pas de Corbeille
          await fsp.access(path.dirname(real), fs.constants.W_OK);
          try { const h = await fsp.open(path.dirname(real)); await h.close(); } catch (x) { throw x; }
          const err = new Error(T('« ') + path.basename(real) + T(' » ne peut pas être placé dans la Corbeille (volume sans Corbeille ou accès refusé par le système).')); err.code = 'NOTRASH'; throw err;
        }
      }
      else await adapterFor(sid).remove(it.path, it.isDir);
    }
  });
  // Emplacements habituels du poste : dossiers personnels, disques, partages montés
  handle('local:places', async () => {
    const out = [], seen = new Set();
    const add = (label, real, icon, group) => { try { if (real && !seen.has(real) && fs.existsSync(real)) { seen.add(real); out.push({ label, path: vout(real), icon, group }); } } catch (e) {} };
    const gp = (k) => { try { return app.getPath(k); } catch (e) { return ''; } };
    const home = os.homedir();
    add('Dossier personnel', home, 'home', 'Dossiers');
    add('Bureau', gp('desktop'), 'laptop', 'Dossiers');
    add('Documents', gp('documents'), 'folder', 'Dossiers');
    add('Téléchargements', gp('downloads'), 'download', 'Dossiers');
    add('Images', gp('pictures'), 'folder', 'Dossiers');
    add('Musique', gp('music'), 'folder', 'Dossiers');
    add(WIN ? T('Vidéos') : T('Séquences'), gp('videos'), 'folder', 'Dossiers');
    if (WIN) {
      for (let c = 65; c <= 90; c++) { const d = String.fromCharCode(c) + ':\\'; add(T('Disque ') + String.fromCharCode(c) + T(':'), d, 'server', 'Disques'); }
    } else {
      add('Applications', '/Applications', 'folder', 'Dossiers');
      add('Sites', path.join(home, 'Sites'), 'folder', 'Dossiers');
      try { for (const v of await fsp.readdir('/Volumes')) if (v[0] !== '.' && v !== 'Recovery' && v.indexOf('com.apple.') !== 0) add(v, '/Volumes/' + v, 'server', 'Disques et partages réseau'); } catch (e) {}
    }
    // Dossiers synchronisés par les applications officielles des services cloud
    const C = T('Stockages cloud');
    if (WIN) {
      add('iCloud Drive', path.join(home, 'iCloudDrive'), 'cloud', C);
      add('OneDrive', process.env.OneDriveConsumer || process.env.OneDrive, 'cloud', C);
      add('OneDrive (professionnel)', process.env.OneDriveCommercial, 'cloud', C);
      add('Google Drive', path.join(home, 'Google Drive'), 'cloud', C);
      add('Google Drive', path.join(home, 'Mon Drive'), 'cloud', C);
      add('Google Drive', path.join(home, 'My Drive'), 'cloud', C);
      // Google Drive pour ordinateur monte un lecteur (G: en général) contenant « Mon Drive »
      for (let c = 68; c <= 90; c++) { const d = String.fromCharCode(c) + ':\\'; add('Google Drive (' + String.fromCharCode(c) + ':)', d + 'Mon Drive', 'cloud', C); add('Google Drive (' + String.fromCharCode(c) + ':)', d + 'My Drive', 'cloud', C); }
    } else {
      add('iCloud Drive', path.join(home, 'Library/Mobile Documents/com~apple~CloudDocs'), 'cloud', C);
      // macOS regroupe Google Drive, OneDrive, Dropbox, Box… dans ~/Library/CloudStorage
      const NAMES = { GoogleDrive: 'Google Drive', OneDrive: 'OneDrive', Dropbox: 'Dropbox', Box: 'Box', pCloud: 'pCloud', kDrive: 'kDrive', Nextcloud: 'Nextcloud', ProtonDrive: 'Proton Drive', SynologyDrive: 'Synology Drive' };
      try {
        for (const v of (await fsp.readdir(path.join(home, 'Library/CloudStorage'))).sort()) {
          if (v[0] === '.') continue;
          const i = v.indexOf('-'), key = i > 0 ? v.slice(0, i) : v, rest = i > 0 ? v.slice(i + 1) : '';
          const label = (NAMES[key] || key) + (rest && rest !== key ? ' (' + rest + ')' : '');
          const base = path.join(home, 'Library/CloudStorage', v);
          // Google Drive range les fichiers dans « Mon Drive »
          const sub = ['Mon Drive', 'My Drive'].map((n) => path.join(base, n)).find((x) => fs.existsSync(x));
          add(label, sub || base, 'cloud', C);
        }
      } catch (e) {}
    }
    for (const n of ['Dropbox', 'OneDrive', 'Google Drive', 'pCloud Drive', 'pCloudDrive', 'kDrive', 'Nextcloud', 'Box', 'MEGA', 'Proton Drive', 'SynologyDrive']) add(n.replace('pCloudDrive', 'pCloud Drive').replace('SynologyDrive', 'Synology Drive'), path.join(home, n), 'cloud', C);
    return out;
  });

  // Dupliquer : « nom copie.ext » dans le même dossier
  handle('fs:duplicate', async (sid, p, isDir, size) => {
    const a = adapterFor(sid);
    const dir = p.replace(/\/[^/]*$/, '') || '/', name = p.slice(p.lastIndexOf('/') + 1);
    const dot = isDir ? -1 : name.lastIndexOf('.');
    const stem = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : '';
    let target = '', n = 1;
    do { target = (dir === '/' ? '' : dir) + '/' + stem + T(' copie') + (n > 1 ? ' ' + n : '') + ext; n++; } while (await a.exists(target) && n < 200);
    if (a instanceof FsAdapter) { await fsp.cp(a.real(p), a.real(target), { recursive: true, errorOnExist: true, force: false }); return { name: target.slice(target.lastIndexOf('/') + 1), queued: false }; }
    // Serveur distant : pas de copie côté serveur en FTP/SFTP, le contenu transite par ce poste
    transfers.enqueue(sid, 's2s', [{ src: p, dst: target, isDir: !!isDir, size: size || 0, dstSessionId: sid }]);
    return { name: target.slice(target.lastIndexOf('/') + 1), queued: true };
  });

  handle('fs:newfile', async (sid, p) => {
    const a = adapterFor(sid);
    if (await a.exists(p)) throw new Error(T('Un élément porte déjà ce nom.'));
    await a.writeFile(p, Buffer.alloc(0));
  });
  handle('fs:read', async (sid, p, size) => {
    if (size > MAX_EDIT) throw new Error(T('Fichier trop volumineux pour l\'éditeur (5 Mo maximum).'));
    const buf = await adapterFor(sid).readFile(p);
    if (buf.length > MAX_EDIT) throw new Error(T('Fichier trop volumineux pour l\'éditeur (5 Mo maximum).'));
    if (buf.subarray(0, 8192).includes(0)) throw new Error(T('Ce fichier est binaire : il ne peut pas être édité comme du texte.'));
    return buf.toString('utf8');
  });
  // Taille d'un dossier : parcours complet, borné pour ne pas tourner sans fin
  handle('fs:dirsize', async (sid, p) => {
    const a = adapterFor(sid);
    let size = 0, files = 0, dirs = 0, seen = 0;
    const walk = async (dir) => {
      for (const it of await a.list(dir)) {
        if (++seen > 100000) throw new Error(T('Plus de 100 000 éléments : calculez un sous-dossier.'));
        if (it.type === 'd') { if (!it.link) { dirs++; await walk(path.posix.join(dir, it.name)); } }
        else { files++; size += it.size || 0; }
      }
    };
    await walk(p);
    return { size, files, dirs };
  });
  // Copies gardées avant écrasement
  const backupDir = (sid, remote) => {
    const s = sessions.get(sid); if (!s) throw new Error(T('Session fermée.'));
    return require('./transfers').backupDirFor(path.join(app.getPath('userData'), 'sauvegardes'), s, remote);
  };
  handle('backup:list', async (sid, remote) => {
    const dir = backupDir(sid, remote);
    let names = []; try { names = await fsp.readdir(dir); } catch (e) { return []; }
    const out = [];
    for (const n of names.sort().reverse()) {
      const m = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})__/.exec(n); if (!m) continue;
      const st = await fsp.stat(path.join(dir, n));
      out.push({ file: n, size: st.size, date: new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime() });
    }
    return out;
  });
  handle('backup:restore', async (sid, remote, file) => {
    const src = path.join(backupDir(sid, remote), path.basename(file));
    const st = await fsp.stat(src);
    transfers.enqueue(sid, 'up', [{ src, dst: remote, size: st.size }]);
  });
  handle('backup:reveal', async (sid, remote) => { const dir = backupDir(sid, remote); await fsp.mkdir(dir, { recursive: true }); shell.openPath(dir); });
  // Progression dans l'icône de l'application et notification de fin
  handle('ui:progress', (f) => { if (win && !win.isDestroyed()) win.setProgressBar(typeof f === 'number' && f >= 0 && f <= 1 ? f : -1); });
  handle('ui:notify', (title, body) => {
    const { Notification } = require('electron');
    if (!Notification.isSupported() || (win && !win.isDestroyed() && win.isFocused())) return false;
    const n = new Notification({ title: String(title), body: String(body || ''), silent: true });
    n.on('click', () => { if (win && !win.isDestroyed()) { win.show(); win.focus(); } });
    n.on('failed', (e, err) => log('warn', T('Notification refusée par le système : ') + (err || T('raison inconnue'))));
    n.show();
    return true;
  });
  handle('fs:write', (sid, p, text) => adapterFor(sid).writeFile(p, Buffer.from(text, 'utf8')));

  handle('xfer:enqueue', (sid, dir, items) => transfers.enqueue(sid, dir, items.map((it) => Object.assign({}, it, dir === 'up' ? { src: path.normalize(vin(it.src)) } : dir === 'down' ? { dst: path.normalize(vin(it.dst)) } : {}))));
  handle('xfer:config', (c) => { store.setPref('xfer', c); transfers.configure(c); });
  handle('xfer:pause', () => transfers.pause());
  handle('xfer:resume', () => transfers.resume());
  handle('xfer:cancel', (id) => transfers.cancel(id));
  handle('xfer:retry', (id) => transfers.retry(id));
  handle('xfer:clear', () => transfers.clear());
  handle('sync:compare', (sid, localDir, remoteDir, opts) => compareDirs(adapterFor(sid), path.normalize(vin(localDir)), remoteDir, opts));

  handle('term:open', async (sid, size, cwd) => {
    const s = sessions.get(sid);
    if (!s) throw new Error(T('Session fermée.'));
    const c = s.cfg;
    const sshCfg = c.protocol === 'sftp' || c.protocol === 'ssh' ? c : Object.assign({}, c, { port: c.sshPort || 22, auth: 'password' });
    const conn = await new SftpAdapter(sshCfg, ctx()).openSsh();
    const stream = await new Promise((res, rej) => conn.shell({ term: 'xterm-256color', cols: size.cols, rows: size.rows }, (e, st) => (e ? rej(e) : res(st))));
    const id = crypto.randomBytes(6).toString('hex');
    terminals.set(id, { conn, stream, sessionId: sid });
    const out = (d) => emit('term:data', { id, data: d });
    stream.on('data', out); stream.stderr.on('data', out);
    stream.on('close', () => { terminals.delete(id); try { conn.end(); } catch (e) {} emit('term:exit', { id }); });
    conn.on('error', () => {});
    if (cwd && cwd !== '/') stream.write(' cd -- \'' + cwd.replace(/'/g, '\'\\\'\'') + '\'\r');
    return id;
  });
  ipcMain.on('term:input', (ev, id, data) => { const t = terminals.get(id); if (t) t.stream.write(data); });
  ipcMain.on('term:resize', (ev, id, cols, rows) => { const t = terminals.get(id); if (t) try { t.stream.setWindow(rows, cols, 0, 0); } catch (e) {} });
  handle('term:close', (id) => closeTerminal(id));

  handle('dialog:pick', async (opts) => {
    const props = [];
    if (opts.files) props.push('openFile');
    if (opts.dirs) props.push('openDirectory');
    if (opts.dirs && !opts.files) props.push('createDirectory');
    if (opts.multi) props.push('multiSelections');
    if (opts.hidden) props.push('showHiddenFiles');
    const r = await dialog.showOpenDialog(win, { properties: props, defaultPath: opts.defaultPath ? path.normalize(vin(opts.defaultPath)) : (WIN && opts.files && !opts.dirs && process.env.ProgramFiles) || undefined, title: opts.title, buttonLabel: opts.button });
    if (r.canceled) return [];
    const out = [];
    for (const p of r.filePaths) { const st = await fsp.stat(p); out.push({ path: vout(p), isDir: st.isDirectory(), size: st.size }); }
    return out;
  });
  handle('local:stat', async (paths) => {
    const out = [];
    for (const p of paths) { try { const st = await fsp.stat(vin(p)); out.push({ path: vout(p), isDir: st.isDirectory(), size: st.size }); } catch (e) {} }
    return out;
  });
  handle('shell:open', (p) => shell.openPath(path.normalize(vin(p))));
  // Ouvre la page de Réglages Système où l'utilisateur accorde lui-même l'accès
  handle('sys:privacy', (which) => {
    if (process.platform !== 'darwin') return false;
    const pane = { files: 'Privacy_FilesAndFolders', disk: 'Privacy_AllFiles', net: 'Privacy_LocalNetwork' }[which] || 'Privacy_FilesAndFolders';
    return shell.openExternal('x-apple.systempreferences:com.apple.preference.security?' + pane);
  });
  handle('shell:reveal', (p) => shell.showItemInFolder(path.normalize(vin(p))));

  /* ------------------------------------------------- droits récursifs */
  handle('fs:chmodr', async (sid, items, fileMode, dirMode) => {
    const a = adapterFor(sid);
    let n = 0;
    const walk = async (p, isDir) => {
      await a.chmod(p, isDir ? dirMode : fileMode); n++;
      if (isDir) for (const it of await a.list(p)) if (!it.link) await walk(px.join(p, it.name), it.type === 'd');
    };
    for (const it of items) await walk(it.path, it.isDir);
    return n;
  });

  /* ------------------------------------------------------ aperçu rapide */
  handle('fs:preview', async (sid, p, size) => {
    const ext = path.extname(p).slice(1).toLowerCase();
    const mime = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', ico: 'image/x-icon', bmp: 'image/bmp', avif: 'image/avif' }[ext];
    if (mime) {
      if (size > 25 * 1024 * 1024) return { kind: 'none', why: T('Image trop volumineuse pour l\'aperçu.') };
      const buf = await adapterFor(sid).readFile(p);
      return { kind: 'image', url: 'data:' + mime + ';base64,' + buf.toString('base64') };
    }
    if (size <= 1024 * 1024) {
      const buf = await adapterFor(sid).readFile(p);
      if (!buf.subarray(0, 8192).includes(0)) return { kind: 'text', text: buf.toString('utf8').slice(0, 200000), cut: buf.length > 200000 };
    }
    return { kind: 'none' };
  });

  /* ------------------------------------- éditeur externe (renvoi auto) */
  const openWith = (file, appPath) => {
    if (!appPath) return shell.openPath(file).then((err) => { if (err) throw new Error(err); });
    const real = path.normalize(vin(appPath));
    if (WIN) { spawn(real, [file], { detached: true, stdio: 'ignore' }).unref(); return Promise.resolve(); }
    return new Promise((res, rej) => execFile('/usr/bin/open', ['-a', real, file], (e, so, se) => (e ? rej(new Error((se || e.message).trim())) : res())));
  };
  handle('ext:open', async (sid, remotePath, size, appPath) => {
    if (isLocalSid(sid)) return openWith(path.normalize(vin(remotePath)), appPath);
    const s = sessions.get(sid);
    if (!s) throw new Error(T('Session fermée.'));
    if (size > 50 * 1024 * 1024) throw new Error(T('Fichier trop volumineux pour l\'édition externe (50 Mo maximum) : téléchargez-le.'));
    const key = sid + T(':') + remotePath;
    const dir = path.join(app.getPath('userData'), 'edition', sid, crypto.createHash('md5').update(px.dirname(remotePath)).digest('hex').slice(0, 8));
    await fsp.mkdir(dir, { recursive: true });
    const local = path.join(dir, px.basename(remotePath));
    const old = edits.get(key);
    if (old) fs.unwatchFile(old.local, old.listener);
    await fsp.writeFile(local, await s.adapter.readFile(remotePath));
    let last = (await fsp.stat(local)).mtimeMs, busy = false, again = false;
    const push = async () => {
      if (busy) { again = true; return; }
      busy = true;
      try {
        await s.adapter.writeFile(remotePath, await fsp.readFile(local));
        log('ok', T('Renvoyé sur le serveur : ') + remotePath);
        emit('ext:saved', { sid, path: remotePath, name: px.basename(remotePath) });
      } catch (e) {
        log('error', T('Renvoi de ') + remotePath + T(' impossible : ') + e.message);
        emit('ext:saved', { sid, path: remotePath, name: px.basename(remotePath), error: e.message });
      }
      busy = false;
      if (again) { again = false; push(); }
    };
    const listener = (cur) => { if (!cur.mtimeMs || cur.mtimeMs === last) return; last = cur.mtimeMs; push(); };
    fs.watchFile(local, { interval: 600 }, listener);
    edits.set(key, { local, listener, sid });
    log('info', T('Ouvert dans l\'éditeur externe : ') + remotePath + T(' (chaque enregistrement est renvoyé sur le serveur)'));
    await openWith(local, appPath);
    return local;
  });

  /* ----------------------------------- envoi automatique d'un dossier */
  const ignored = (rel) => {
    const parts = rel.split('/'), name = parts[parts.length - 1];
    if (parts.some((x) => x === '.git' || x === 'node_modules' || x === '.svn' || x === '.idea')) return true;
    return skipName(name) || name === '4913' || /(~|\.ebpart|\.swp|\.swx|\.tmp|\.crdownload)$/.test(name) || /^(\.#|#|\.~)/.test(name) || /^\.goutputstream/.test(name);
  };
  handle('watch:start', (sid, localDir, remoteDir) => {
    const s = sessions.get(sid);
    if (!s) throw new Error(T('Session fermée.'));
    const real = path.normalize(vin(localDir));
    const id = crypto.randomBytes(5).toString('hex');
    const timers = new Map();
    const w = fs.watch(real, { recursive: true }, (ev, file) => {
      if (!file) return;
      const rel = String(file).split(path.sep).join('/');
      if (ignored(rel)) return;
      clearTimeout(timers.get(rel));
      timers.set(rel, setTimeout(async () => {
        timers.delete(rel);
        const full = path.join(real, file);
        try {
          const st = await fsp.stat(full);
          if (!st.isFile() || transfers.justDownloaded(full)) return;
          transfers.enqueue(sid, 'up', [{ src: full, dst: px.join(remoteDir, rel), size: st.size, mkdirp: true }]);
          log('info', T('Envoi automatique : ') + rel);
          emit('watch:sent', { id, rel });
        } catch (e) { /* fichier supprimé ou renommé entre-temps */ }
      }, 400));
    });
    w.on('error', (e) => log('error', T('Surveillance de ') + localDir + T(' interrompue : ') + e.message));
    watchers.set(id, { w, sid, timers });
    log('ok', T('Envoi automatique activé : ') + localDir + ' → ' + s.label + T(':') + remoteDir);
    return id;
  });
  handle('watch:stop', (id) => stopWatch(id));

  /* ------------------------------------------- accès des IA (MCP) : réglages */
  handle('mcp:get', () => ({ settings: mcp.get(), clients: clients.status(), connected: mcp.clients(), tools: require('./mcp-defs').TOOLS.length }));
  handle('mcp:set', async (v) => {
    const s = mcpSettings(v);
    store.setPref('mcp', s);
    if (!s.enabled || !s.confirm) mcp.revoke();
    await mcp.refresh();
    return s;
  });
  handle('mcp:add', async (which) => { await clients.add(String(which)); return clients.status(); });
  handle('mcp:remove', async (which) => { await clients.remove(String(which)); return clients.status(); });
  handle('mcp:reply', (id, value) => mcp.reply(Number(id), value));
  handle('mcp:journal', () => mcp.readJournal(400));
  handle('mcp:journalClear', () => mcp.clearJournal());
  handle('mcp:doc', () => shell.openExternal('https://github.com/ericb59/EBSoftFTP/blob/main/docs/' + (i18n.lang === 'fr' ? 'MCP.md' : 'MCP-en.md')));
}

// Une IA attend une réponse dans la fenêtre : on attire l'attention sans prendre la main
function attention(title, body) {
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  if (win.isFocused()) return;
  try { if (process.platform === 'darwin' && app.dock) app.dock.bounce('informational'); else win.flashFrame(true); } catch (e) {}
  if (!title) return;
  try {
    const { Notification } = require('electron');
    if (!Notification.isSupported()) return;
    const n = new Notification({ title: String(title), body: String(body || ''), silent: false });
    n.on('click', () => { if (win && !win.isDestroyed()) { win.show(); win.focus(); } });
    n.show();
  } catch (e) {}
}

function stopWatch(id) {
  const x = watchers.get(id);
  if (!x) return;
  watchers.delete(id);
  try { x.w.close(); } catch (e) {}
  for (const t of x.timers.values()) clearTimeout(t);
  log('info', 'Envoi automatique arrêté.');
}

function cleanupSession(sid) {
  for (const [id, x] of watchers) if (x.sid === sid) stopWatch(id);
  for (const [key, x] of edits) if (x.sid === sid) { fs.unwatchFile(x.local, x.listener); edits.delete(key); }
  fsp.rm(path.join(app.getPath('userData'), 'edition', sid), { recursive: true, force: true }).catch(() => {});
}

function closeTerminal(id) {
  const t = terminals.get(id);
  if (!t) return;
  terminals.delete(id);
  try { t.stream.close(); } catch (e) {}
  try { t.conn.end(); } catch (e) {}
}

app.whenReady().then(() => {
  // Lancée par « npm start », l'app tourne dans Electron.app : on remet au moins l'icône d'EBSoftFTP dans le Dock.
  // (Le nom affiché reste « Electron » dans ce mode ; la version empaquetée a son nom et son icône.)
  if (DEV && process.platform === 'darwin' && app.dock) { try { app.dock.setIcon(path.join(__dirname, '..', '..', 'build', 'icon.png')); } catch (e) {} }
  store = new Store(app.getPath('userData'), safeStorage);
  // Langue : choix des réglages, sinon français si le système est en français, anglais sinon
  i18n.setLang(i18n.pick(store.getPref('lang'), app.getPreferredSystemLanguages()));
  ipcMain.on('i18n:lang', (e) => { e.returnValue = i18n.lang; });
  const theme = store.getPref('theme');
  if (theme === 'light' || theme === 'dark') nativeTheme.themeSource = theme;
  transfers = new TransferManager({ backupRoot: path.join(app.getPath('userData'), 'sauvegardes'), getSession: (id) => sessions.get(id), log, emit: (ch, p) => emit(ch, ch === 'xfer:done' && p.dir === 'down' ? Object.assign({}, p, { dst: vout(p.dst) }) : p) });
  transfers.configure(store.getPref('xfer') || {});
  if (!HEADLESS) fsp.rm(path.join(app.getPath('userData'), 'edition'), { recursive: true, force: true }).catch(() => {});
  registerIpc();
  let BUILD = { version: app.getVersion() };
  try { BUILD = Object.assign(BUILD, JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'build.json'), 'utf8'))); } catch (e) {}
  clients = createClients({ appPath: app.getAppPath(), userData: app.getPath('userData'), defaultUserData: DEFAULT_USERDATA, dev: DEV });
  mcp = createMcp({ H, store, sessions, transfers, adapterFor, emit, log, ctx, watchers, build: BUILD, userData: app.getPath('userData'), headless: HEADLESS,
    getWin: () => (win && !win.isDestroyed() ? win : null), attention, quit: () => app.quit() });
  mcp.refresh();
  if (HEADLESS) {
    // sans fenêtre : l'instance vit tant que le relais est connecté ; si personne ne vient, elle s'arrête
    setTimeout(() => { if (!mcp.clients()) app.quit(); }, 60000);
    return;
  }
  buildMenu();
  createWindow();
  nativeTheme.on('updated', () => { emit('theme', { dark: nativeTheme.shouldUseDarkColors }); if (WIN && win) try { win.setTitleBarOverlay(overlayColors()); } catch (e) {} });
  app.on('activate', () => { if (!win && !HEADLESS) createWindow(); });
});

app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => {
  if (mcp) mcp.stop();
  for (const s of sessions.values()) { try { transfers.closeSession(s.id); cleanupSession(s.id); s.adapter.close(); } catch (e) {} }
  for (const id of [...terminals.keys()]) closeTerminal(id);
});
