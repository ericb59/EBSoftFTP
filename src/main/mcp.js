'use strict';
/* EBSoftFTP — accès des modèles d'IA par le protocole MCP (partie exécutée dans l'application).

   Le client d'IA (Claude, ChatGPT / Codex…) lance le petit relais mcp-stdio.js, qui parle MCP avec lui et transmet
   chaque appel d'outil ici, par un socket local protégé par un jeton. Deux modes, au choix dans les réglages :
     - relais : l'application ouverte sert les appels ; le site s'ouvre dans un onglet, les transferts s'affichent,
       et chaque modification est confirmée dans la fenêtre ;
     - direct : le relais lance une instance sans fenêtre (--mcp-direct) qui travaille seule, en arrière-plan.
   Les mots de passe ne sortent jamais d'ici : l'IA désigne un site par son nom. */
const fs = require('fs');
const fsp = fs.promises;
const net = require('net');
const os = require('os');
const path = require('path');
const px = path.posix;
const crypto = require('crypto');
const { T } = require('../shared/i18n');
const { TOOLS, readSettings } = require('./mcp-defs');
const { vin, vout, expandHome, SftpAdapter } = require('./adapters');
const { compareDirs } = require('./transfers');
const confFile = require('./backup');

const WIN = process.platform === 'win32';
const BY = Object.fromEntries(TOOLS.map((t) => [t.name, t]));
const MAX_TEXT = 5 * 1024 * 1024;
const GRANT_MS = 15 * 60 * 1000;
const IMG = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };

// Nom lisible du client d'IA, d'après ce qu'il annonce à la connexion
function clientLabel(name) {
  const n = String(name || '').toLowerCase();
  if (n.includes('claude-code') || n.includes('claude code')) return 'Claude Code';
  if (n.includes('claude')) return 'Claude';
  if (n.includes('codex')) return 'Codex';
  if (n.includes('chatgpt') || n.includes('openai')) return 'ChatGPT';
  return String(name || '').replace(/[^\w .\-]/g, '').slice(0, 40) || T('Une IA');
}

/* Différences ligne à ligne, au format « unified diff » ; null si les fichiers sont trop longs à comparer */
function unifiedDiff(a, b, nameA, nameB) {
  let s = 0; while (s < a.length && s < b.length && a[s] === b[s]) s++;
  let ea = a.length, eb = b.length; while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) { ea--; eb--; }
  const n = ea - s, m = eb - s;
  if (!n && !m) return '';
  if (n * m > 6000000) return null;
  const W = m + 1, L = new Uint32Array((n + 1) * W);
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i * W + j] = a[s + i] === b[s + j] ? L[(i + 1) * W + j + 1] + 1 : Math.max(L[(i + 1) * W + j], L[i * W + j + 1]);
  const ops = []; // [signe, position dans a, position dans b]
  for (let k = 0; k < s; k++) ops.push([' ', k, k]);
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[s + i] === b[s + j]) { ops.push([' ', s + i, s + j]); i++; j++; }
    else if (L[(i + 1) * W + j] >= L[i * W + j + 1]) { ops.push(['-', s + i, s + j]); i++; } else { ops.push(['+', s + i, s + j]); j++; }
  }
  while (i < n) ops.push(['-', s + i++, s + j]);
  while (j < m) ops.push(['+', s + i, s + j++]);
  for (let k = 0; ea + k < a.length; k++) ops.push([' ', ea + k, eb + k]);
  const CTX = 3, out = ['--- ' + nameA, '+++ ' + nameB];
  let k = 0;
  while (k < ops.length) {
    while (k < ops.length && ops[k][0] === ' ') k++;
    if (k >= ops.length) break;
    let last = k;
    for (let q = k + 1; q < ops.length && q - last <= CTX * 2; q++) if (ops[q][0] !== ' ') last = q;
    const from = Math.max(0, k - CTX), to = Math.min(ops.length, last + 1 + CTX), part = ops.slice(from, to);
    out.push('@@ -' + (part[0][1] + 1) + ',' + part.filter((o) => o[0] !== '+').length + ' +' + (part[0][2] + 1) + ',' + part.filter((o) => o[0] !== '-').length + ' @@');
    for (const o of part) out.push(o[0] + (o[0] === '+' ? b[o[2]] : a[o[1]]));
    k = to;
  }
  return out.join('\n');
}

function createMcp(d) {
  // d : { H, store, sessions, transfers, adapterFor, emit, log, ctx, watchers, userData, headless, getWin, attention, quit, build }
  let server = null, endpoint = null, token = '', grantUntil = 0, seq = 0;
  const conns = new Set();
  const asks = new Map();    // questions posées à la fenêtre, en attente de réponse
  const mine = new Set();    // connexions ouvertes ici, sans onglet
  const opening = new Map(); // connexions en cours d'ouverture, par site
  const myWatch = new Map(); // envois automatiques lancés par l'IA
  const journalFile = path.join(d.userData, 'mcp-journal.jsonl');
  const endpointFile = d.headless || path.join(d.userData, 'mcp-endpoint.json');

  const get = () => readSettings(d.store.getPref('mcp'));

  /* ------------------------------------------------------------ journal */
  function journal(e) {
    try {
      fs.appendFileSync(journalFile, JSON.stringify(e) + '\n', { mode: 0o600 });
      if (fs.statSync(journalFile).size > 1024 * 1024) fs.writeFileSync(journalFile, fs.readFileSync(journalFile, 'utf8').split('\n').slice(-2000).join('\n'), { mode: 0o600 });
    } catch (x) { /* le journal ne doit jamais empêcher une action */ }
  }
  function readJournal(n) {
    try { return fs.readFileSync(journalFile, 'utf8').split('\n').filter(Boolean).slice(-(n || 300)).map((l) => { try { return JSON.parse(l); } catch (e) { return null; } }).filter(Boolean).reverse(); }
    catch (e) { return []; }
  }
  // Ce qui est gardé d'un appel : jamais un mot de passe, jamais le contenu d'un fichier
  function sanitize(args) {
    const out = {};
    for (const k of Object.keys(args || {})) {
      const v = args[k];
      if (k === 'password' || k === 'passphrase') out[k] = '•••';
      else if (k === 'content') out[k] = String(v).length + ' car.';
      else if (typeof v === 'string') out[k] = v.length > 300 ? v.slice(0, 300) + '…' : v;
      else if (Array.isArray(v)) out[k] = v.slice(0, 20).map((x) => (typeof x === 'string' ? x.slice(0, 300) : x)).concat(v.length > 20 ? ['… +' + (v.length - 20)] : []);
      else out[k] = v;
    }
    return out;
  }

  /* --------------------------------------------- questions à la fenêtre */
  function ask(channel, payload, timeout) {
    const win = d.getWin();
    if (!win) return Promise.reject(new Error('The EBSoftFTP window is closed.'));
    const id = ++seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { asks.delete(id); d.emit('mcp:cancel', id); reject(new Error('No answer from EBSoftFTP within ' + Math.round(timeout / 1000) + ' s.')); }, timeout);
      asks.set(id, (v) => { clearTimeout(timer); resolve(v); });
      d.emit(channel, Object.assign({ id }, payload));
    });
  }
  function reply(id, value) { const f = asks.get(id); if (f) { asks.delete(id); f(value); } }

  const VERB = () => ({
    write_file: T('Écrire un fichier'), create_directory: T('Créer un dossier'), move: T('Renommer ou déplacer'), duplicate: T('Dupliquer'),
    delete: T('Supprimer'), set_permissions: T('Changer les droits d\'accès'), upload: T('Envoyer vers le serveur'), download: T('Télécharger sur ce poste'),
    copy_between_sites: T('Copier d\'un site à l\'autre'), transfer_settings: T('Modifier les réglages de transfert'), synchronize: T('Synchroniser deux dossiers'),
    auto_upload: T('Activer l\'envoi automatique'), backup_restore: T('Restaurer une version sauvegardée'), share_link: T('Créer un lien de partage'),
    ssh_execute: T('Exécuter une commande SSH'), site_save: T('Créer ou modifier un site'), site_delete: T('Supprimer un site enregistré'),
    favorite_set: T('Modifier un favori'), sites_import: T('Importer des sites')
  });
  const noConfirm = (def, a) => def.cat === 'read' || def.name === 'transfers_control'
    || (def.name === 'transfer_settings' && !Object.keys(a).length) || (def.name === 'auto_upload' && a.action !== 'start') || (def.name === 'synchronize' && a.dry_run);
  async function confirm(c, def) {
    if (d.headless || !c.s.confirm || Date.now() < grantUntil || noConfirm(def, c.args)) return;
    const lines = [];
    const a = sanitize(c.args);
    const LBL = { site: T('Site'), from_site: T('Site de départ'), to_site: T('Site d\'arrivée'), path: T('Chemin'), paths: T('Chemins'), from: T('De'), to: T('Vers'), content: T('Contenu'), local_paths: T('Depuis ce poste'), local_path: T('Fichier de ce poste'),
      local_dir: T('Dossier de ce poste'), remote_dir: T('Dossier du serveur'), remote_paths: T('Depuis le serveur'), remote_path: T('Fichier du serveur'), to_dir: T('Dossier d\'arrivée'), command: T('Commande'), cwd: T('Dans le dossier'), mode: T('Droits'), dir_mode: T('Droits des dossiers'),
      recursive: T('Sous-dossiers compris'), direction: T('Sens'), overwrite: T('Remplacer'), name: T('Nom'), host: T('Hôte'), user: T('Utilisateur'), password: T('Mot de passe'), protocol: T('Protocole'), file: T('Version'), seconds: T('Durée (s)'), remove: T('Retirer'), action: T('Action') };
    for (const k0 of Object.keys(a)) {
      if (k0 === 'wait' || k0 === 'timeout_s') continue;
      const k = LBL[k0] || k0; a[k] = a[k0];
      if (Array.isArray(a[k])) { lines.push(k + ' :'); a[k].slice(0, 10).forEach((x) => lines.push('   ' + (typeof x === 'string' ? x : JSON.stringify(x)))); if (a[k].length > 10) lines.push('   … +' + (a[k].length - 10)); }
      else lines.push(k + ' : ' + (typeof a[k] === 'string' ? a[k] : JSON.stringify(a[k])));
    }
    d.attention(c.client + T(' demande une confirmation'), VERB()[def.name] || def.title);
    const v = await ask('mcp:confirm', { client: c.client, title: VERB()[def.name] || def.title, lines, danger: def.cat === 'delete' || def.cat === 'ssh' || def.name === 'site_delete', minutes: GRANT_MS / 60000 }, 180000)
      .catch(() => { throw new Error('The user did not answer the confirmation in EBSoftFTP within 3 minutes: nothing was done.'); });
    if (v === 'always') grantUntil = Date.now() + GRANT_MS;
    else if (v !== 'ok') throw new Error('The user refused this action in EBSoftFTP. Do not retry it unless they ask.');
  }

  /* ------------------------------------------------------- sites et chemins */
  const isLocalRef = (ref) => /^(local|localhost|this computer|ce mac|ce pc|this mac|this pc)$/i.test(String(ref || '').trim());
  const allowedSite = (s, site) => s.sites === 'all' || s.sites.includes(site.id);
  function findSite(ref, s) {
    const v = String(ref || '').trim();
    if (!v) throw new Error('Missing "site". Call sites_list to see the saved sites.');
    const all = d.store.data.sites, low = v.toLowerCase();
    let hit = all.filter((x) => x.id === v);
    if (!hit.length) hit = all.filter((x) => String(x.name || '').toLowerCase() === low);
    if (!hit.length) hit = all.filter((x) => String(x.host || '').toLowerCase() === low);
    if (!hit.length) throw new Error('No saved site is named "' + v + '". Call sites_list.');
    if (hit.length > 1) throw new Error('Several saved sites match "' + v + '": use the id from sites_list (' + hit.map((x) => x.id).join(', ') + ').');
    if (!allowedSite(s, hit[0])) throw new Error('The user has not opened the site "' + (hit[0].name || hit[0].host) + '" to AI assistants (EBSoftFTP settings → AI assistants).');
    return hit[0];
  }
  const needsPw = (s) => (s.protocol === 'sftp' || s.protocol === 'ssh' ? (s.auth || 'password') === 'password' : (s.protocol !== 'smb' || !!s.user));
  const sessionOfSite = (site) => { for (const x of d.sessions.values()) if (!x.local && x.cfg && x.cfg.id === site.id) return x; return null; };
  function connect(site) {
    const open = sessionOfSite(site);
    if (open) return Promise.resolve(open.id);
    if (opening.has(site.id)) return opening.get(site.id);
    const p = (async () => {
      if (!d.headless && d.getWin()) {
        // mode relais : la fenêtre ouvre le site dans un onglet (et demande le mot de passe s'il n'est pas enregistré)
        const r = await ask('mcp:open', { siteId: site.id }, 180000);
        if (!r || !r.id) throw new Error((r && r.error) || 'Connection cancelled in EBSoftFTP.');
        return r.id;
      }
      const pub = await d.store.publicSite(site);
      if (needsPw(pub) && !pub.hasPassword) throw new Error('No password is stored for "' + (site.name || site.host) + '". The user must save it in EBSoftFTP first (direct mode cannot ask for it).');
      const r = await d.H['session:open']({ siteId: site.id });
      mine.add(r.id);
      return r.id;
    })().finally(() => opening.delete(site.id));
    opening.set(site.id, p);
    return p;
  }
  // Cible d'un outil : ce poste, ou un site (connecté au besoin)
  async function target(ref, c, remoteOnly) {
    if (isLocalRef(ref)) {
      if (remoteOnly) throw new Error('This tool needs a saved site, not "local".');
      if (!c.s.allow.local) throw new Error('The user has not allowed direct access to this computer\'s files (EBSoftFTP settings → AI assistants). Uploads and downloads still work.');
      return { local: true, sid: 'local', label: T('ce poste') };
    }
    const site = findSite(ref, c.s);
    const sid = await connect(site);
    return { local: false, sid, site, label: site.name || site.host };
  }
  const ad = (t) => d.adapterFor(t.sid);
  function rp(p) { // chemin sur un serveur
    const v = String(p == null ? '' : p);
    if (!v.startsWith('/')) throw new Error('Server paths must be absolute and start with "/": "' + v + '"');
    const n = px.normalize(v);
    return n.length > 1 ? n.replace(/\/+$/, '') : n;
  }
  function lreal(p) { // chemin réel sur ce poste
    const v = expandHome(vin(String(p == null ? '' : p).trim()));
    if (!v || !path.isAbsolute(v)) throw new Error('Paths on this computer must be absolute: "' + p + '"');
    return path.resolve(v);
  }
  const lvirt = (p) => { const v = vout(lreal(p)); return v.length > 1 ? v.replace(/\/+$/, '') : v; }; // forme utilisée par l'application
  const P = (t, p) => (t.local ? lvirt(p) : rp(p));
  const dirOf = (p) => p.replace(/\/[^/]*$/, '') || '/';
  const baseOf = (p) => p.slice(p.lastIndexOf('/') + 1);
  async function startOf(t) {
    if (t.local) return vout(os.homedir());
    const s = d.sessions.get(t.sid);
    if (s && s.cfg && s.cfg.remotePath) return rp(s.cfg.remotePath.startsWith('/') ? s.cfg.remotePath : '/' + s.cfg.remotePath);
    try { return await ad(t).home(); } catch (e) { return '/'; }
  }
  const entry = (it) => ({ name: it.name, type: it.type === 'd' ? 'folder' : 'file', link: it.link || undefined, size: it.type === 'd' ? undefined : it.size, modified: it.mtime ? new Date(it.mtime).toISOString() : undefined, mode: typeof it.mode === 'number' ? (it.mode & 0o7777).toString(8).padStart(3, '0') : undefined });
  async function info(t, p) {
    if (p === '/') return { name: '/', type: 'd', size: 0 };
    const list = await ad(t).list(dirOf(p));
    return list.find((x) => x.name === baseOf(p)) || null;
  }
  async function need(t, p) {
    const it = await info(t, p).catch(() => null);
    if (!it) throw new Error('Not found on ' + t.label + ': ' + p);
    return it;
  }
  const changed = (t, ...dirs) => { for (const dir of new Set(dirs)) d.emit('mcp:changed', { sid: t.sid, dir }); };
  const out = (o) => ({ content: [{ type: 'text', text: typeof o === 'string' ? o : JSON.stringify(o, null, 1) }] });

  /* ------------------------------------------------------------ transferts */
  async function waitJobs(ids, c) {
    if (!ids.length) return { queued: 0, note: 'Nothing new was queued (the same transfers are already waiting).' };
    d.emit('mcp:xfer', {});
    if (c.args.wait === false) return { queued: ids.length, note: 'Transfers started. Follow them with transfers_status.' };
    const limit = Date.now() + Math.max(5, Math.min(900, Number(c.args.timeout_s) || 120)) * 1000;
    const roots = new Set(ids), seen = new Map();
    const fin = (st) => st === 'done' || st === 'error' || st === 'canceled';
    for (;;) {
      const live = new Set();
      for (const j of d.transfers.jobs) if (roots.has(j.id) || roots.has(j.root)) { live.add(j.id); seen.set(j.id, { name: j.name, status: j.status, error: j.error, size: j.size, isDir: j.isDir, dst: j.dst }); }
      for (const [id, v] of seen) if (!live.has(id) && !fin(v.status)) v.status = 'canceled'; // ligne retirée de la file
      const all = [...seen.values()], open = all.filter((v) => !fin(v.status));
      const files = all.filter((v) => !v.isDir);
      const res = {
        finished: !open.length, files_done: files.filter((v) => v.status === 'done').length, files_failed: files.filter((v) => v.status === 'error').length,
        files_canceled: files.filter((v) => v.status === 'canceled').length, files_remaining: open.filter((v) => !v.isDir).length,
        bytes_done: files.filter((v) => v.status === 'done').reduce((n, v) => n + (v.size || 0), 0),
        errors: all.filter((v) => v.status === 'error').slice(0, 15).map((v) => ({ name: v.name, to: v.dst, error: v.error }))
      };
      if (!open.length) return res;
      if (d.transfers.paused) return Object.assign(res, { note: 'The transfer queue is paused (by the user or by transfers_control). Resume it to continue.' });
      if (Date.now() > limit) return Object.assign(res, { note: 'Still running after the wait: the transfers continue. Check transfers_status.' });
      await new Promise((r) => setTimeout(r, 300));
    }
  }

  /* ----------------------------------------------------------------- outils */
  const IMPL = {
    async app_info(a, c) {
      return out({ app: 'EBSoftFTP', version: d.build.version, platform: process.platform, home: os.homedir(), mode: d.headless ? 'direct (background, no window, no confirmation in the app)' : 'relay (through the open EBSoftFTP window)',
        confirmation_in_app: !d.headless && c.s.confirm, allowed: { read: true, write: c.s.allow.write, delete: c.s.allow.delete, ssh_commands: c.s.allow.ssh, manage_sites: c.s.allow.sites, local_files: c.s.allow.local },
        sites_open_to_ai: c.s.sites === 'all' ? 'all' : c.s.sites.length });
    },
    async check_update() { const r = await d.H['update:check'](); return out({ current: r.current, latest: r.latest, newer_available: r.newer, date: r.date, page: r.page, notes: r.notesEn || r.notes }); },

    async sites_list(a, c) {
      const marks = d.store.getPref('bookmarks') || {}, names = d.store.getPref('favNames') || {};
      const list = [];
      for (const s of d.store.data.sites) {
        if (!allowedSite(c.s, s)) continue;
        const p = await d.store.publicSite(s);
        list.push({ id: p.id, name: p.name || p.host, group: p.group || undefined, protocol: p.protocol, host: p.host, port: p.port || undefined, user: p.user || undefined, auth: p.auth || undefined, share: p.share || undefined,
          remote_start: p.remotePath || undefined, local_folder: p.localPath || undefined, web_url: p.webUrl || undefined, web_root: p.webRoot || undefined, password_stored: p.hasPassword, connected: !!sessionOfSite(s),
          favorites: (marks[s.id] || []).map((f) => ({ path: f, name: (names[s.id] || {})[f] || undefined })) });
      }
      return out({ sites: list, hidden_from_ai: d.store.data.sites.length - list.length });
    },
    async site_save(a, c) {
      const keys = ['name', 'group', 'protocol', 'host', 'port', 'user', 'auth', 'keyPath', 'ftpsMode', 'allowSelfSigned', 'share', 'region', 'remotePath', 'localPath', 'sshPort', 'webUrl', 'webRoot', 'color'];
      const input = {};
      if (a.id) { const cur = findSite(a.id, c.s); input.id = cur.id; }
      else {
        if (!a.host || !a.protocol) throw new Error('"host" and "protocol" are required to create a site.');
        Object.assign(input, { name: a.name || a.host, color: '#1f73ff', auth: 'password' });
      }
      for (const k of keys) if (a[k] !== undefined) input[k] = (k === 'localPath' || k === 'keyPath') && a[k] ? lvirt(a[k]) : a[k];
      if (a.password !== undefined) input.password = String(a.password);
      if (a.passphrase !== undefined) input.passphrase = String(a.passphrase);
      const saved = await d.H['sites:save'](input);
      if (!a.id && c.s.sites !== 'all') { const p = d.store.getPref('mcp') || {}; p.sites = c.s.sites.concat(saved.id); d.store.setPref('mcp', p); }
      d.emit('mcp:sites', {});
      return out({ saved: { id: saved.id, name: saved.name, protocol: saved.protocol, host: saved.host, password_stored: saved.hasPassword } });
    },
    async site_delete(a, c) {
      const s = findSite(a.site, c.s), open = sessionOfSite(s);
      if (open) throw new Error('This site is connected: disconnect it first.');
      await d.H['sites:delete'](s.id);
      d.emit('mcp:sites', {});
      return out({ deleted: s.name || s.host });
    },
    async favorites_list(a, c) {
      const key = isLocalRef(a.site) ? 'local' : findSite(a.site, c.s).id;
      const names = (d.store.getPref('favNames') || {})[key] || {};
      return out({ favorites: ((d.store.getPref('bookmarks') || {})[key] || []).map((f) => ({ path: f, name: names[f] || undefined })) });
    },
    async favorite_set(a, c) {
      const local = isLocalRef(a.site), key = local ? 'local' : findSite(a.site, c.s).id;
      const p = local ? lvirt(a.path) : rp(a.path);
      const marks = Object.assign({}, d.store.getPref('bookmarks') || {}), names = Object.assign({}, d.store.getPref('favNames') || {});
      const list = (marks[key] || []).filter((x) => x !== p), nm = Object.assign({}, names[key] || {});
      delete nm[p];
      if (!a.remove) { list.push(p); if (a.name && String(a.name).trim()) nm[p] = String(a.name).trim().slice(0, 120); }
      marks[key] = list; names[key] = nm;
      d.store.setPref('bookmarks', marks); d.store.setPref('favNames', names);
      d.emit('mcp:prefs', { bookmarks: marks, favNames: names });
      return out({ favorites: list.map((f) => ({ path: f, name: nm[f] || undefined })) });
    },
    async sites_export(a, c) {
      const file = lreal(a.path), sites = [];
      for (const s of d.store.data.sites) if (allowedSite(c.s, s)) sites.push(await d.store.publicSite(s));
      const pack = confFile.pack({ version: d.build.version, sites, bookmarks: d.store.getPref('bookmarks'), favNames: d.store.getPref('favNames') }, '');
      await fsp.writeFile(file, JSON.stringify(pack, null, 2), { mode: 0o600 });
      return out({ written: file, sites: sites.length, passwords: false });
    },
    async sites_import(a) {
      const file = lreal(a.path), st = await fsp.stat(file);
      if (st.size > 8 * 1024 * 1024) throw new Error('Backup file too large.');
      let obj; try { obj = JSON.parse(await fsp.readFile(file, 'utf8')); } catch (e) { throw new Error('This file is not an EBSoftFTP backup.'); }
      const b = confFile.check(obj);
      let added = 0, updated = 0;
      for (const s of b.sites) {
        const known = s.id && d.store.data.sites.some((x) => x.id === s.id);
        if (!known && s.id) d.store.data.sites.push({ id: s.id, host: s.host, secret: '' });
        await d.store.saveSite(Object.assign({}, s));
        if (known) updated++; else added++;
      }
      const marks = confFile.mergeFavs(d.store.getPref('bookmarks'), b.bookmarks), names = confFile.mergeNames(d.store.getPref('favNames'), b.favNames);
      d.store.setPref('bookmarks', marks); d.store.setPref('favNames', names);
      d.emit('mcp:sites', {}); d.emit('mcp:prefs', { bookmarks: marks, favNames: names });
      return out({ added, updated, passwords_imported: 0, note: b.box ? 'This backup holds encrypted passwords: the user imports them from EBSoftFTP settings with the passphrase.' : undefined });
    },

    async connect(a, c) {
      const t = await target(a.site, c, true), s = d.sessions.get(t.sid), cfg = (s && s.cfg) || {};
      let home = '/'; try { home = await ad(t).home(); } catch (e) {}
      return out({ connected: t.label, protocol: cfg.protocol, home, start: await startOf(t), ssh_commands: !['smb', 's3', 'webdav', 'webdavs'].includes(cfg.protocol), shown_in_app: !d.headless && !mine.has(t.sid) });
    },
    async disconnect(a, c) {
      const site = findSite(a.site, c.s), s = sessionOfSite(site);
      if (!s) return out({ disconnected: false, note: 'This site was not connected.' });
      if (mine.has(s.id) || d.headless || !d.getWin()) { mine.delete(s.id); await d.H['session:close'](s.id); }
      else await ask('mcp:closeTab', { sid: s.id }, 20000);
      return out({ disconnected: site.name || site.host });
    },
    async connections_list(a, c) {
      const list = [];
      for (const s of d.sessions.values()) if (!s.local && s.cfg && (!s.cfg.id || c.s.sites === 'all' || c.s.sites.includes(s.cfg.id))) list.push({ site: s.label, id: s.cfg.id || undefined, protocol: s.cfg.protocol, host: s.cfg.host });
      return out({ connections: list });
    },
    async show_in_app(a, c) {
      if (d.headless || !d.getWin()) throw new Error('show_in_app only works in relay mode, with the EBSoftFTP window open.');
      const t = await target(a.site, c, true), p = rp(a.path);
      const r = await ask('mcp:show', { sid: t.sid, path: p }, 30000);
      if (r && r.error) throw new Error(r.error);
      d.attention();
      return out({ shown: t.label + ':' + p });
    },

    async list_directory(a, c) {
      const t = await target(a.site, c), dir = a.path ? P(t, a.path) : await startOf(t);
      let items = await ad(t).list(dir);
      if (a.hidden === false) items = items.filter((x) => x.name[0] !== '.');
      items.sort((x, y) => (x.type === y.type ? x.name.localeCompare(y.name) : x.type === 'd' ? -1 : 1));
      return out({ site: t.label, path: dir, count: items.length, truncated: items.length > 2000 || undefined, entries: items.slice(0, 2000).map(entry) });
    },
    async find_files(a, c) {
      const t = await target(a.site, c), root = P(t, a.path), depth = Math.max(0, Math.min(20, a.max_depth == null ? 6 : Number(a.max_depth) || 0));
      const pat = String(a.pattern || '');
      const re = /[*?]/.test(pat) ? new RegExp('^' + pat.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$', 'i') : null;
      const hit = (n) => (re ? re.test(n) : n.toLowerCase().includes(pat.toLowerCase()));
      const res = []; let scanned = 0, cut = false;
      const walk = async (dir, lvl) => {
        let items; try { items = await ad(t).list(dir); } catch (e) { return; }
        for (const it of items) {
          if (++scanned > 20000 || res.length >= 500) { cut = true; return; }
          const full = dir === '/' ? '/' + it.name : dir + '/' + it.name;
          if (hit(it.name)) res.push(Object.assign({ path: full }, entry(it), { name: undefined }));
          if (it.type === 'd' && !it.link && lvl < depth) { await walk(full, lvl + 1); if (cut) return; }
        }
      };
      await walk(root, 0);
      return out({ site: t.label, scanned, truncated: cut || undefined, results: res });
    },
    async file_info(a, c) {
      const t = await target(a.site, c), p = P(t, a.path);
      const it = await info(t, p).catch(() => null);
      return out(it ? Object.assign({ exists: true, path: p }, entry(it)) : { exists: false, path: p });
    },
    async read_file(a, c) {
      const t = await target(a.site, c), p = P(t, a.path), ext = path.extname(p).slice(1).toLowerCase();
      const it = await need(t, p);
      if (it.type === 'd') throw new Error('This is a folder: use list_directory.');
      if (it.size > MAX_TEXT) throw new Error('File too large to read here (' + it.size + ' bytes, 5 MB at most). Download it instead.');
      const buf = await ad(t).readFile(p);
      if (IMG[ext]) return { content: [{ type: 'image', data: buf.toString('base64'), mimeType: IMG[ext] }] };
      if (buf.subarray(0, 8192).includes(0)) throw new Error('This file is binary: it cannot be read as text. Download it instead.');
      const lines = buf.toString('utf8').split('\n');
      const from = Math.max(1, Number(a.offset) || 1), n = Math.max(1, Math.min(20000, Number(a.limit) || 2000));
      const part = lines.slice(from - 1, from - 1 + n);
      const head = lines.length > part.length ? '[lines ' + from + '-' + (from + part.length - 1) + ' of ' + lines.length + ' — ' + t.label + ':' + p + ']\n' : '';
      return out(head + part.join('\n'));
    },
    async write_file(a, c) {
      const t = await target(a.site, c), p = P(t, a.path), text = String(a.content == null ? '' : a.content);
      if (Buffer.byteLength(text) > MAX_TEXT) throw new Error('Content too large (5 MB at most): write it to a local file and use upload.');
      const cur = await info(t, p).catch(() => null);
      if (cur && cur.type === 'd') throw new Error('A folder already has this name.');
      if (cur && a.overwrite === false) throw new Error('The file exists and overwrite is false.');
      await d.transfers.mkdirp(ad(t), dirOf(p));
      let backup = false;
      if (cur && !t.local && d.transfers.backup) { await d.transfers.backupRemote({ sessionId: t.sid, dst: p }, ad(t)); backup = true; }
      await ad(t).writeFile(p, Buffer.from(text, 'utf8'));
      changed(t, dirOf(p));
      return out({ written: t.label + ':' + p, bytes: Buffer.byteLength(text), replaced: !!cur, previous_version_saved: backup || undefined });
    },
    async create_directory(a, c) {
      const t = await target(a.site, c), p = P(t, a.path);
      const cur = await info(t, p).catch(() => null);
      if (cur) { if (cur.type === 'd') return out({ created: false, note: 'This folder already exists.', path: p }); throw new Error('A file already has this name.'); }
      await d.transfers.mkdirp(ad(t), p);
      changed(t, dirOf(p));
      return out({ created: t.label + ':' + p });
    },
    async move(a, c) {
      const t = await target(a.site, c), from = P(t, a.from), to = P(t, a.to);
      if (from === to) throw new Error('Source and destination are the same.');
      if (to.indexOf(from + '/') === 0) throw new Error('A folder cannot be moved into itself.');
      await need(t, from);
      const dest = await info(t, to).catch(() => null);
      if (dest && !a.overwrite) throw new Error('The destination already exists: ' + to + ' (pass overwrite = true to replace a file).');
      if (dest && dest.type === 'd') throw new Error('The destination is an existing folder: it is not replaced. Give the full destination path, new name included.');
      if (dest) await ad(t).remove(to, false);
      await ad(t).rename(from, to);
      changed(t, dirOf(from), dirOf(to));
      return out({ moved: from, to });
    },
    async duplicate(a, c) {
      const t = await target(a.site, c), p = P(t, a.path), it = await need(t, p);
      const r = await d.H['fs:duplicate'](t.sid, p, it.type === 'd', it.size || 0);
      changed(t, dirOf(p));
      return out({ copy: (dirOf(p) === '/' ? '' : dirOf(p)) + '/' + r.name, note: r.queued ? 'Queued as a transfer: the copy passes through this computer. Check transfers_status.' : undefined });
    },
    async delete(a, c) {
      const t = await target(a.site, c), items = [], dirs = [];
      const home = vout(os.homedir());
      for (const raw of a.paths || []) {
        const p = P(t, raw);
        if (p === '/' || (t.local && (p === home || p.split('/').filter(Boolean).length < 2))) throw new Error('Refused: "' + p + '" is too high in the tree to be deleted by an AI.');
        const it = await need(t, p);
        items.push({ path: p, isDir: it.type === 'd' }); dirs.push(dirOf(p));
      }
      await d.H['fs:delete'](t.sid, items, false);
      changed(t, ...dirs);
      return out({ deleted: items.map((x) => x.path), note: t.local ? 'Moved to the Trash / Recycle Bin.' : 'Permanently deleted on the server.' });
    },
    async set_permissions(a, c) {
      const t = await target(a.site, c);
      const oct = (v, def) => { const s = String(v == null ? def : v); if (!/^[0-7]{3,4}$/.test(s)) throw new Error('Modes are octal strings such as "644": "' + s + '"'); return parseInt(s, 8); };
      const fileMode = oct(a.mode), dirMode = oct(a.dir_mode, '755'), items = [];
      for (const raw of a.paths || []) { const p = P(t, raw), it = await need(t, p); items.push({ path: p, isDir: it.type === 'd' }); }
      let n = 0;
      if (a.recursive) n = await d.H['fs:chmodr'](t.sid, items, fileMode, dirMode);
      else for (const it of items) { await ad(t).chmod(it.path, fileMode); n++; }
      changed(t, ...items.map((x) => dirOf(x.path)));
      return out({ changed: n });
    },
    async directory_size(a, c) {
      const t = await target(a.site, c), p = P(t, a.path);
      return out(Object.assign({ path: p }, await d.H['fs:dirsize'](t.sid, p)));
    },

    async upload(a, c) {
      const t = await target(a.site, c, true), dir = rp(a.remote_dir), items = [];
      for (const raw of a.local_paths || []) {
        const real = lreal(raw);
        let st; try { st = await fsp.stat(real); } catch (e) { throw new Error('Not found on this computer: ' + real); }
        items.push({ src: real, dst: px.join(dir, path.basename(real)), isDir: st.isDirectory(), size: st.isDirectory() ? 0 : st.size, mkdirp: true, ai: c.client });
      }
      await d.transfers.mkdirp(ad(t), dir);
      return out(Object.assign({ to: t.label + ':' + dir }, await waitJobs(d.transfers.enqueue(t.sid, 'up', items), c)));
    },
    async download(a, c) {
      const t = await target(a.site, c, true), dir = lreal(a.local_dir), items = [];
      for (const raw of a.remote_paths || []) {
        const p = rp(raw), it = await need(t, p);
        items.push({ src: p, dst: path.join(dir, baseOf(p)), isDir: it.type === 'd', size: it.size || 0, ai: c.client });
      }
      await fsp.mkdir(dir, { recursive: true });
      return out(Object.assign({ to: dir }, await waitJobs(d.transfers.enqueue(t.sid, 'down', items), c)));
    },
    async copy_between_sites(a, c) {
      const from = await target(a.from_site, c, true), to = await target(a.to_site, c, true), dir = rp(a.to_dir), items = [];
      if (from.sid === to.sid) throw new Error('Both sites are the same: use duplicate or move.');
      for (const raw of a.paths || []) {
        const p = rp(raw), it = await need(from, p);
        items.push({ src: p, dst: px.join(dir, baseOf(p)), isDir: it.type === 'd', size: it.size || 0, dstSessionId: to.sid, ai: c.client });
      }
      await d.transfers.mkdirp(ad(to), dir);
      return out(Object.assign({ to: to.label + ':' + dir }, await waitJobs(d.transfers.enqueue(from.sid, 's2s', items), c)));
    },
    async transfers_status() {
      const s = d.transfers.snapshot();
      return out({ paused: s.paused, counts: s.counts, bytes_total: s.bytesTotal, bytes_done: s.bytesDone, speed_bytes_per_s: Math.round(s.speed),
        transfers: s.jobs.slice(0, 80).map((j) => ({ id: j.id, name: j.name, direction: j.dir === 'up' ? 'upload' : j.dir === 'down' ? 'download' : 'site-to-site', status: j.status, size: j.size, done: j.done, to: j.dst, site: j.label, error: j.error || undefined, by_ai: j.ai || undefined })) });
    },
    async transfers_control(a) {
      const id = a.id === 'all' || a.id == null ? 'all' : Number(a.id);
      if (a.action === 'pause') d.transfers.pause();
      else if (a.action === 'resume') d.transfers.resume();
      else if (a.action === 'cancel') d.transfers.cancel(id);
      else if (a.action === 'retry') d.transfers.retry(id);
      else if (a.action === 'clear') d.transfers.clear();
      else throw new Error('Unknown action.');
      const s = d.transfers.snapshot();
      return out({ done: a.action, paused: s.paused, counts: s.counts });
    },
    async transfer_settings(a) {
      const cur = Object.assign({ maxConn: 3, limitUp: 0, limitDown: 0, backup: false, skipDot: 'system' }, d.store.getPref('xfer') || {});
      if (Object.keys(a).length) {
        if (a.max_connections != null) cur.maxConn = Math.max(1, Math.min(8, Number(a.max_connections) || 3));
        if (a.limit_up_kb != null) cur.limitUp = Math.max(0, Number(a.limit_up_kb) || 0);
        if (a.limit_down_kb != null) cur.limitDown = Math.max(0, Number(a.limit_down_kb) || 0);
        if (a.backup_before_overwrite != null) cur.backup = !!a.backup_before_overwrite;
        if (a.skip_hidden != null) cur.skipDot = ['all', 'none'].includes(a.skip_hidden) ? a.skip_hidden : 'system';
        await d.H['xfer:config'](cur);
        d.emit('mcp:prefs', { xfer: cur });
      }
      return out({ max_connections: cur.maxConn, limit_up_kb: cur.limitUp, limit_down_kb: cur.limitDown, backup_before_overwrite: !!cur.backup, skip_hidden: cur.skipDot || 'system' });
    },

    async compare_file(a, c) {
      const t = await target(a.site, c, true), remote = rp(a.remote_path), local = lreal(a.local_path);
      const st = await fsp.stat(local).catch(() => null);
      if (!st || !st.isFile()) throw new Error('Not a file on this computer: ' + local);
      const it = await need(t, remote);
      if (st.size > MAX_TEXT || it.size > MAX_TEXT) throw new Error('Files over 5 MB are not compared line by line.');
      const A = await fsp.readFile(local), B = await ad(t).readFile(remote);
      if (A.equals(B)) return out({ identical: true });
      if (A.subarray(0, 8192).includes(0) || B.subarray(0, 8192).includes(0)) return out({ identical: false, note: 'Binary files: they differ (' + A.length + ' bytes here, ' + B.length + ' on the server).' });
      const diff = unifiedDiff(A.toString('utf8').split('\n'), B.toString('utf8').split('\n'), 'local ' + local, t.label + ' ' + remote);
      if (diff === null) return out({ identical: false, note: 'The files differ too much for a line-by-line comparison.' });
      return out(diff.length > 300000 ? diff.slice(0, 300000) + '\n[diff cut at 300 KB]' : diff);
    },
    async compare_directories(a, c) {
      const t = await target(a.site, c, true);
      const r = await compareDirs(ad(t), lreal(a.local_dir), rp(a.remote_dir), { useDate: a.use_dates !== false });
      return out({ identical_files: r.same, differences: r.items.length, truncated: r.items.length > 1500 || undefined, items: r.items.slice(0, 1500).map((it) => ({ path: it.rel, folder: it.isDir || undefined, state: it.state, local: it.local ? { size: it.local.size, modified: new Date(it.local.mtime).toISOString() } : undefined, remote: it.remote ? { size: it.remote.size, modified: it.remote.mtime ? new Date(it.remote.mtime).toISOString() : undefined } : undefined })) });
    },
    async synchronize(a, c) {
      const t = await target(a.site, c, true), L = lreal(a.local_dir), R = rp(a.remote_dir), mode = a.direction;
      const r = await compareDirs(ad(t), L, R, { useDate: a.use_dates !== false });
      const only = Array.isArray(a.only) && a.only.length ? new Set(a.only) : null;
      const plan = (it) => {
        const s = it.state;
        if (s === 'conflict') return 'skip';
        if (mode === 'up') return s === 'onlyLocal' || s === 'newerLocal' || s === 'diff' ? 'up' : 'skip';
        if (mode === 'down') return s === 'onlyRemote' || s === 'newerRemote' || s === 'diff' ? 'down' : 'skip';
        return s === 'onlyLocal' || s === 'newerLocal' ? 'up' : s === 'onlyRemote' || s === 'newerRemote' ? 'down' : 'skip';
      };
      const up = [], down = [], skipped = [];
      for (const it of r.items) {
        if (only && !only.has(it.rel)) continue;
        const p = plan(it);
        if (p === 'up') up.push({ src: path.join(L, it.rel), dst: px.join(R, it.rel), isDir: it.isDir, size: (it.local && it.local.size) || 0, mkdirp: true, ai: c.client, rel: it.rel });
        else if (p === 'down') down.push({ src: px.join(R, it.rel), dst: path.join(L, it.rel), isDir: it.isDir, size: (it.remote && it.remote.size) || 0, ai: c.client, rel: it.rel });
        else skipped.push({ path: it.rel, state: it.state });
      }
      const summary = { identical_files: r.same, to_upload: up.map((x) => x.rel).slice(0, 500), to_download: down.map((x) => x.rel).slice(0, 500), skipped: skipped.slice(0, 200) };
      if (a.dry_run) return out(Object.assign({ dry_run: true }, summary));
      if (!up.length && !down.length) return out(Object.assign({ note: 'Nothing to transfer.' }, summary));
      // un dossier absent d'un côté est créé par le transfert ; son dossier parent doit exister
      for (const x of up) if (x.isDir) await d.transfers.mkdirp(ad(t), px.dirname(x.dst));
      const ids = [];
      if (up.length) ids.push(...d.transfers.enqueue(t.sid, 'up', up));
      if (down.length) ids.push(...d.transfers.enqueue(t.sid, 'down', down));
      return out(Object.assign(summary, await waitJobs(ids, c)));
    },
    async auto_upload(a, c) {
      if (a.action === 'list') return out({ watching: [...myWatch.entries()].filter(([id]) => d.watchers.has(id)).map(([id, w]) => Object.assign({ id }, w)) });
      if (a.action === 'stop') { if (!myWatch.has(String(a.id))) throw new Error('Unknown id: call auto_upload with action = list.'); await d.H['watch:stop'](String(a.id)); myWatch.delete(String(a.id)); return out({ stopped: a.id }); }
      const t = await target(a.site, c, true), L = lreal(a.local_dir), R = rp(a.remote_dir);
      const st = await fsp.stat(L).catch(() => null);
      if (!st || !st.isDirectory()) throw new Error('Not a folder on this computer: ' + L);
      const id = await d.H['watch:start'](t.sid, vout(L), R);
      myWatch.set(id, { site: t.label, local_dir: L, remote_dir: R });
      return out({ id, watching: L, sending_to: t.label + ':' + R, note: 'Each file saved in this folder is now sent. It stops when the site is disconnected, or with action = stop.' });
    },
    async backups_list(a, c) {
      const t = await target(a.site, c, true), p = rp(a.remote_path);
      return out({ versions: (await d.H['backup:list'](t.sid, p)).map((v) => ({ file: v.file, size: v.size, saved: new Date(v.date).toISOString() })) });
    },
    async backup_restore(a, c) {
      const t = await target(a.site, c, true), p = rp(a.remote_path);
      await d.H['backup:restore'](t.sid, p, String(a.file));
      return out({ restoring: t.label + ':' + p, note: 'Queued as an upload: check transfers_status.' });
    },

    async public_url(a, c) {
      const site = findSite(a.site, c.s), p = rp(a.path);
      let base = String(site.webUrl || '').trim();
      if (!base) throw new Error('No web address is saved for this site: set "webUrl" (and "webRoot") with site_save, or ask the user.');
      if (!/^https?:\/\//i.test(base)) base = 'https://' + base;
      base = base.replace(/\/+$/, '');
      const root = ('/' + (String(site.webRoot || '').trim() || site.remotePath || '/')).replace(/\/+/g, '/').replace(/\/$/, '');
      if (p !== root && p.indexOf(root + '/') !== 0) throw new Error('This path is outside the folder served on the web (' + (root || '/') + ').');
      const url = base + (p.slice(root.length).split('/').map(encodeURIComponent).join('/') || '/');
      return out(Object.assign({ url }, a.check ? { check: await d.H['web:check'](url) } : {}));
    },
    async check_url(a) { return out(await d.H['web:check'](String(a.url))); },
    async share_link(a, c) {
      const t = await target(a.site, c, true), secs = Math.max(60, Math.min(604800, Number(a.seconds) || 3600));
      return out({ url: await d.H['s3:presign'](t.sid, rp(a.path), secs), valid_seconds: secs });
    },

    async ssh_execute(a, c) {
      const t = await target(a.site, c, true), s = d.sessions.get(t.sid), cfg = s.cfg;
      if (['smb', 's3', 'webdav', 'webdavs'].includes(cfg.protocol)) throw new Error('This site has no SSH access (' + cfg.protocol + ').');
      const sshCfg = cfg.protocol === 'sftp' || cfg.protocol === 'ssh' ? cfg : Object.assign({}, cfg, { port: cfg.sshPort || 22, auth: 'password' });
      const limit = Math.max(1, Math.min(600, Number(a.timeout_s) || 60)) * 1000, MAXOUT = 200 * 1024;
      const cmd = (a.cwd ? 'cd -- \'' + rp(a.cwd).replace(/'/g, '\'\\\'\'') + '\' && ' : '') + String(a.command);
      const conn = await new SftpAdapter(sshCfg, d.ctx()).openSsh();
      conn.on('error', () => {});
      try {
        return out(await new Promise((resolve, reject) => {
          let so = '', se = '', cut = false, done = false;
          const add = (cur, chunk) => { if (cur.length + chunk.length > MAXOUT) { cut = true; return cur + chunk.toString('utf8').slice(0, Math.max(0, MAXOUT - cur.length)); } return cur + chunk.toString('utf8'); };
          const timer = setTimeout(() => { if (!done) { done = true; resolve({ timed_out: true, stdout: so, stderr: se, note: 'Stopped after ' + limit / 1000 + ' s.' }); } }, limit);
          conn.exec(cmd, (err, stream) => {
            if (err) { clearTimeout(timer); return reject(err); }
            stream.on('data', (x) => { so = add(so, x); });
            stream.stderr.on('data', (x) => { se = add(se, x); });
            stream.on('close', (code, signal) => { if (done) return; done = true; clearTimeout(timer); resolve({ exit_code: code, signal: signal || undefined, stdout: so, stderr: se || undefined, output_cut: cut || undefined }); });
          });
        }));
      } finally { try { conn.end(); } catch (e) {} }
    },

    async local_places() { return out({ places: (await d.H['local:places']()).map((p) => ({ name: p.label, path: vin(p.path), kind: p.group })) }); }
  };

  /* ---------------------------------------------------------------- appel */
  async function run(clientName, name, args) {
    const t0 = Date.now(), client = clientLabel(clientName), def = BY[name];
    args = args && typeof args === 'object' ? args : {};
    let res, err = null;
    try {
      if (d.headless) d.store.reload(); // l'application ouverte a pu changer les sites ou les réglages
      const s = get();
      if (!s.enabled) throw new Error('AI access (MCP) is turned off in EBSoftFTP: the user enables it in Settings → AI assistants.');
      if (!def || !IMPL[name]) throw new Error('Unknown tool: ' + name);
      if (def.cat !== 'read' && !s.allow[def.cat]) throw new Error('The user has not allowed this kind of action (' + def.cat + ') for AI assistants in EBSoftFTP settings.');
      const c = { client, s, args };
      await confirm(c, def);
      if (def.cat !== 'read') d.log('info', T('IA · ') + client + T(' : ') + (VERB()[name] || def.title));
      res = await IMPL[name](args, c);
    } catch (e) { err = e; }
    journal({ time: t0, client, tool: name, cat: def ? def.cat : '', args: sanitize(args), ok: !err, error: err ? String(err.message || err).slice(0, 500) : undefined, ms: Date.now() - t0, mode: d.headless ? 'direct' : 'relay' });
    d.emit('mcp:journal', {});
    if (err) return { content: [{ type: 'text', text: 'Error: ' + (err.message || String(err)) }], isError: true };
    return res;
  }

  /* --------------------------------------------------------------- socket */
  function onConn(sock) {
    let buf = '', ok = false;
    sock.setEncoding('utf8');
    const send = (o) => { try { sock.write(JSON.stringify(o) + '\n'); } catch (e) {} };
    const onMsg = async (m) => {
      if (!ok) {
        const a = Buffer.from(String(m.token || '')), b = Buffer.from(token);
        if (m.t !== 'hello' || a.length !== b.length || !crypto.timingSafeEqual(a, b)) return sock.destroy();
        ok = true; conns.add(sock);
        return send({ t: 'ready', version: d.build.version });
      }
      if (m.t === 'call') { const r = await run(m.client, String(m.tool), m.args); send({ t: 'result', id: m.id, content: r.content, isError: !!r.isError }); }
    };
    sock.on('data', (chunk) => {
      buf += chunk;
      if (buf.length > 64 * 1024 * 1024) return sock.destroy();
      let i;
      while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); if (!line.trim()) continue; let m; try { m = JSON.parse(line); } catch (e) { continue; } onMsg(m).catch(() => {}); }
    });
    sock.on('error', () => {});
    sock.on('close', () => { conns.delete(sock); if (d.headless && ok && !conns.size) d.quit(); });
  }
  function stop() {
    if (!server) return;
    for (const c of conns) c.destroy();
    try { server.close(); } catch (e) {}
    server = null;
    if (endpoint && !WIN) fs.rmSync(endpoint, { force: true });
    try { fs.rmSync(endpointFile, { force: true }); } catch (e) {}
    endpoint = null;
  }
  function start() {
    if (server) return Promise.resolve();
    const name = d.headless ? 'mcp-' + process.pid : 'mcp';
    if (WIN) endpoint = '\\\\.\\pipe\\ebsoftftp-' + name + '-' + crypto.randomBytes(8).toString('hex');
    else { endpoint = path.join(d.userData, name + '.sock'); if (endpoint.length > 100) endpoint = path.join(os.tmpdir(), 'ebsoftftp-' + crypto.randomBytes(8).toString('hex') + '.sock'); fs.rmSync(endpoint, { force: true }); }
    token = crypto.randomBytes(24).toString('hex');
    server = net.createServer(onConn);
    server.on('error', (e) => d.log('error', T('Accès IA (MCP) indisponible : ') + e.message));
    return new Promise((resolve) => server.listen(endpoint, () => {
      try { if (!WIN) fs.chmodSync(endpoint, 0o600); fs.writeFileSync(endpointFile, JSON.stringify({ socket: endpoint, token, pid: process.pid }), { mode: 0o600 }); } catch (e) {}
      resolve();
    }));
  }
  // À l'ouverture et à chaque changement des réglages : la fenêtre ne sert les appels qu'en mode relais
  function refresh() {
    const s = get();
    if (d.headless || (s.enabled && s.mode === 'relay')) return start();
    stop(); return Promise.resolve();
  }

  return { refresh, stop, reply, get, readJournal, clearJournal: () => { try { fs.rmSync(journalFile, { force: true }); } catch (e) {} }, clients: () => conns.size, revoke: () => { grantUntil = 0; } };
}

module.exports = { createMcp, unifiedDiff };
