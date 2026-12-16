'use strict';
const { T } = require('../shared/i18n');
// Adaptateurs de protocole. Tous exposent la même interface :
//   connect, close, abort, home, list, exists, mkdir, rename, remove, chmod,
//   get(remote, local, onProgress), put(local, remote, onProgress),
//   readFile(path) -> Buffer, writeFile(path, Buffer), clone()
// Une entrée de liste : { name, type: 'd'|'f', link, size, mtime (ms|null), mode (int|null) }
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { Readable, Writable, Transform, pipeline } = require('stream');
const { Client: SshClient, utils: sshUtils } = require('ssh2');
const ftp = require('basic-ftp');

const px = path.posix;

const WIN = process.platform === 'win32';
// Sous Windows l'interface manipule des chemins « virtuels » (/C:/Users/moi) ; vin/vout font la conversion.
function vin(p) {
  if (!WIN || !p) return p;
  const m = /^\/([A-Za-z]:)(\/.*)?$/.exec(p);
  return m ? m[1] + (m[2] || '/') : p;
}
function vout(p) {
  if (!WIN || !p) return p;
  const q = p.replace(/\\/g, '/');
  return /^[A-Za-z]:/.test(q) ? '/' + q.replace(/\/+$/, '').replace(/^([A-Za-z]:)$/, '$1') : q;
}

// Flux compteur : progression + limite de débit optionnelle.
function meter(base, onProgress, limiter) {
  let done = base || 0;
  return new Transform({
    transform(chunk, enc, cb) {
      done += chunk.length;
      if (onProgress) onProgress(done);
      const wait = limiter ? limiter.take(chunk.length) : 0;
      if (wait > 4) setTimeout(() => cb(null, chunk), wait); else cb(null, chunk);
    }
  });
}
function pipe(...streams) { return new Promise((res, rej) => pipeline(...streams, (e) => (e ? rej(e) : res()))); }
const wopts = (start) => (start ? { flags: 'r+', start } : {});

function expandHome(p) {
  if (!p) return p;
  return p.startsWith('~') ? path.join(os.homedir(), p.slice(1)) : p;
}

function frError(e) {
  const m = String((e && e.message) || e);
  if (/All configured authentication methods failed/i.test(m)) return new Error(T('Authentification refusée (identifiant, mot de passe ou clé incorrects).'));
  if (/ENOTFOUND|EAI_AGAIN/.test(m)) return new Error(T('Serveur introuvable : vérifiez le nom d\'hôte.'));
  if (/ECONNREFUSED/.test(m)) return new Error(T('Connexion refusée : vérifiez le port et que le service est actif.'));
  if (/ETIMEDOUT|Timed out|timeout/i.test(m)) return new Error(T('Délai dépassé : le serveur ne répond pas.'));
  if (/EHOSTUNREACH|ENETUNREACH/.test(m)) return new Error(T('Serveur injoignable sur le réseau.'));
  if (/^530\b/.test(m)) return new Error(T('Authentification refusée par le serveur FTP.'));
  if (/self.signed|unable to verify|certificate/i.test(m)) return new Error(T('Certificat TLS non reconnu. Si c\'est votre serveur (ex. TrueNAS), cochez « Accepter les certificats auto-signés ». (') + m + ')');
  return e instanceof Error ? e : new Error(m);
}

// Connexion condamnée par une pause ou une annulation (voir TransferManager.kill) : elle ne doit plus rien ouvrir.
function alive(a) { if (a.dead) throw new Error(T('Connexion interrompue.')); }

/* ------------------------------------------------------------------ SFTP */
class SftpAdapter {
  constructor(cfg, ctx) { this.cfg = cfg; this.ctx = ctx; this.conn = null; this.sftp = null; this.resumeMargin = 4 * 1024 * 1024; }
  clone() { return new SftpAdapter(this.cfg, this.ctx); }

  sshOptions() {
    const cfg = this.cfg;
    const host = cfg.host;
    const port = Number(cfg.port) || 22;
    const state = { mismatch: null };
    const opts = {
      host, port, username: cfg.user,
      readyTimeout: 20000, keepaliveInterval: 15000, keepaliveCountMax: 4,
      hostVerifier: (key) => {
        const fp = 'SHA256:' + crypto.createHash('sha256').update(key).digest('base64');
        const r = this.ctx.checkHostKey(host, port, fp);
        if (r === 'mismatch') { state.mismatch = fp; return false; }
        if (r === 'new') this.ctx.log('info', T('Nouvelle empreinte SSH enregistrée pour ') + host + T(' : ') + fp);
        return true;
      }
    };
    if (cfg.auth === 'key') {
      opts.privateKey = fs.readFileSync(expandHome(vin(cfg.keyPath)));
      if (cfg.passphrase) opts.passphrase = cfg.passphrase;
    } else if (cfg.auth === 'agent') {
      // Agent SSH de macOS, plus la première clé par défaut lisible sans phrase secrète.
      if (WIN) opts.agent = '\\\\.\\pipe\\openssh-ssh-agent'; else if (process.env.SSH_AUTH_SOCK) opts.agent = process.env.SSH_AUTH_SOCK;
      for (const n of ['id_ed25519', 'id_ecdsa', 'id_rsa']) {
        try {
          const k = fs.readFileSync(path.join(os.homedir(), '.ssh', n));
          if (!(sshUtils.parseKey(k) instanceof Error)) { opts.privateKey = k; break; }
        } catch (e) { /* clé absente */ }
      }
    } else {
      opts.password = cfg.password || '';
      opts.tryKeyboard = true;
    }
    return { opts, state };
  }

  openSsh() {
    return new Promise((resolve, reject) => {
      let opts, state;
      try { ({ opts, state } = this.sshOptions()); } catch (e) {
        return reject(new Error(T('Clé privée illisible : ') + e.message));
      }
      const conn = new SshClient();
      let settled = false;
      conn.on('keyboard-interactive', (n, i, l, prompts, finish) => finish(prompts.map(() => this.cfg.password || '')));
      conn.on('ready', () => { settled = true; resolve(conn); });
      conn.on('error', (e) => {
        if (settled) return;
        settled = true;
        if (state.mismatch) {
          const err = new Error(T('L\'empreinte SSH de ') + opts.host + T(' a changé (') + state.mismatch + T('). Connexion bloquée par sécurité. Si le serveur a été réinstallé, oubliez l\'ancienne empreinte dans la fiche du site.'));
          err.code = 'HOSTKEY';
          return reject(err);
        }
        reject(frError(e));
      });
      try { conn.connect(opts); } catch (e) { reject(frError(e)); }
    });
  }

  async connect() {
    alive(this);
    const conn = await this.openSsh();
    if (this.dead) { try { conn.destroy(); } catch (e) {} alive(this); }
    const sftp = await new Promise((res, rej) => conn.sftp((e, s) => (e ? rej(e) : res(s))));
    if (this.dead) { try { conn.destroy(); } catch (e) {} alive(this); }
    this.conn = conn; this.sftp = sftp;
    // « lost » est rejetée dès que la connexion tombe : un transfert en cours échoue au lieu de rester figé.
    let lose;
    this.lost = new Promise((res, rej) => { lose = rej; });
    this.lost.catch(() => {});
    const drop = () => { lose(new Error(T('Connexion interrompue.'))); if (this.conn === conn) { this.conn = null; this.sftp = null; } };
    conn.on('close', drop); conn.on('end', drop); conn.on('error', drop);
  }

  async ensure() { if (!this.sftp) await this.connect(); return this.sftp; }
  close() { const c = this.conn; this.conn = null; this.sftp = null; if (c) try { c.end(); } catch (e) {} }
  abort() { const c = this.conn; this.conn = null; this.sftp = null; if (c) try { c.destroy(); } catch (e) {} }

  async call(method, ...args) {
    const s = await this.ensure();
    return new Promise((res, rej) => s[method](...args, (e, r) => (e ? rej(e) : res(r))));
  }

  async home() { try { return await this.call('realpath', '.'); } catch (e) { return '/'; } }

  async list(dir) {
    const items = await this.call('readdir', dir);
    const out = [];
    for (const it of items) {
      if (it.filename === '.' || it.filename === '..') continue;
      const a = it.attrs;
      let type = a.isDirectory() ? 'd' : 'f';
      let size = a.size, mtime = a.mtime * 1000;
      const link = a.isSymbolicLink();
      if (link) {
        try {
          const st = await this.call('stat', px.join(dir, it.filename));
          type = st.isDirectory() ? 'd' : 'f'; size = st.size; mtime = st.mtime * 1000;
        } catch (e) { /* lien cassé */ }
      }
      out.push({ name: it.filename, type, link, size, mtime, mode: a.mode & 0o7777 });
    }
    return out;
  }

  async exists(p) { try { await this.call('stat', p); return true; } catch (e) { return false; } }
  async mkdir(p) { await this.call('mkdir', p); }
  async rename(a, b) { await this.call('rename', a, b); }
  async chmod(p, mode) { await this.call('chmod', p, mode); }

  async remove(p, isDir) {
    if (!isDir) return this.call('unlink', p);
    const items = await this.call('readdir', p);
    for (const it of items) {
      if (it.filename === '.' || it.filename === '..') continue;
      const child = px.join(p, it.filename);
      await this.remove(child, it.attrs.isDirectory() && !it.attrs.isSymbolicLink());
    }
    await this.call('rmdir', p);
  }

  // o.start : reprise à cet octet ; o.limiter : limite de débit. Sans l'un ni l'autre, mode rapide parallèle.
  async get(remote, local, onProgress, o) {
    o = o || {};
    const s = await this.ensure();
    let op;
    if (!o.start && !o.limiter) op = new Promise((res, rej) => s.fastGet(remote, local, { step: (done) => onProgress && onProgress(done) }, (e) => (e ? rej(e) : res())));
    else op = pipe(s.createReadStream(remote, { start: o.start || 0 }), meter(o.start, onProgress, o.limiter), fs.createWriteStream(local, wopts(o.start)));
    op.catch(() => {});
    await Promise.race([op, this.lost]);
    try { const st = await this.call('stat', remote); await fsp.utimes(local, st.atime, st.mtime); } catch (e) {}
  }

  async put(local, remote, onProgress, o) {
    o = o || {};
    const s = await this.ensure();
    let op;
    if (!o.start && !o.limiter) op = new Promise((res, rej) => s.fastPut(local, remote, { step: (done) => onProgress && onProgress(done) }, (e) => (e ? rej(e) : res())));
    else op = pipe(fs.createReadStream(local, { start: o.start || 0 }), meter(o.start, onProgress, o.limiter), s.createWriteStream(remote, wopts(o.start)));
    op.catch(() => {});
    await Promise.race([op, this.lost]);
    try { const st = await fsp.stat(local); await this.call('utimes', remote, st.atime, st.mtime); } catch (e) {}
  }

  async size(p) { try { return (await this.call('stat', p)).size; } catch (e) { return -1; } }

  async readFile(p) { return this.call('readFile', p); }
  async writeFile(p, buf) { return this.call('writeFile', p, buf); }
}

/* ------------------------------------------------------------- FTP / FTPS */
// Dates du format LIST (« Dec 10 14:17 » ou « Dec 10 2024 ») : précision à la minute, fuseau inconnu.
function parseListDate(raw) {
  const m = /^([A-Za-z]{3})\s+(\d{1,2})\s+(\d{1,2}):(\d{2})$/.exec(String(raw).trim());
  if (m) {
    const now = new Date();
    const d = new Date(m[1] + ' ' + m[2] + ' ' + now.getFullYear() + ' ' + m[3] + T(':') + m[4]);
    if (d.getTime() > now.getTime() + 86400000) d.setFullYear(d.getFullYear() - 1);
    return isNaN(d.getTime()) ? null : d.getTime();
  }
  const t = Date.parse(raw);
  return isNaN(t) ? null : t;
}

class FtpAdapter {
  constructor(cfg, ctx) { this.cfg = cfg; this.ctx = ctx; this.client = null; this.chain = Promise.resolve(); }
  clone() { return new FtpAdapter(this.cfg, this.ctx); }

  async connect() {
    alive(this);
    const cfg = this.cfg;
    const client = this.opening = new ftp.Client(30000);
    let secure = false;
    if (cfg.protocol === 'ftps') secure = cfg.ftpsMode === 'implicit' ? 'implicit' : true;
    try {
      await client.access({
        host: cfg.host,
        port: Number(cfg.port) || (secure === 'implicit' ? 990 : 21),
        user: cfg.user || 'anonymous',
        password: cfg.password || '',
        secure,
        secureOptions: secure ? { rejectUnauthorized: !cfg.allowSelfSigned } : undefined
      });
    } catch (e) { client.close(); throw frError(e); } finally { this.opening = null; }
    if (this.dead) { client.close(); alive(this); }
    this.client = client;
  }

  // Une connexion FTP ne traite qu'une commande à la fois : tout passe par cette file.
  run(fn) {
    const next = this.chain.then(async () => {
      if (!this.client || this.client.closed) await this.connect();
      try { return await fn(this.client); } catch (e) { throw frError(e); }
    });
    this.chain = next.catch(() => {});
    return next;
  }

  async ensure() { return this.run(async () => {}); }
  close() { if (this.client) { try { this.client.close(); } catch (e) {} this.client = null; } }
  abort() { if (this.opening) { try { this.opening.close(); } catch (e) {} } this.close(); }

  home() { return this.run((c) => c.pwd()); }

  list(dir) {
    return this.run(async (c) => {
      await c.cd(dir);
      const items = await c.list();
      return items.filter((i) => i.name !== '.' && i.name !== '..').map((i) => {
        let mtime = i.modifiedAt ? i.modifiedAt.getTime() : null;
        let approx = false;
        if (!mtime && i.rawModifiedAt) { mtime = parseListDate(i.rawModifiedAt); approx = true; }
        const pm = i.permissions;
        return {
          name: i.name,
          type: i.isDirectory ? 'd' : 'f',
          link: !!i.isSymbolicLink,
          size: i.size,
          mtime,
          approx,
          mode: pm ? ((pm.user << 6) | (pm.group << 3) | pm.world) : null
        };
      });
    });
  }

  exists(p) {
    return this.run(async (c) => {
      try { await c.size(p); return true; } catch (e) {}
      const cwd = await c.pwd();
      try { await c.cd(p); await c.cd(cwd); return true; } catch (e) { return false; }
    });
  }

  mkdir(p) { return this.run((c) => c.send('MKD ' + p)); }
  rename(a, b) { return this.run((c) => c.rename(a, b)); }
  chmod(p, mode) { return this.run((c) => c.send('SITE CHMOD ' + mode.toString(8) + ' ' + p)); }

  remove(p, isDir) {
    return this.run(async (c) => {
      if (!isDir) return c.remove(p);
      await c.cd('/');
      return c.removeDir(p);
    });
  }

  get(remote, local, onProgress, o) {
    o = o || {};
    return this.run(async (c) => {
      if (!o.start && !o.limiter) {
        c.trackProgress((info) => onProgress && onProgress(info.bytes));
        try { await c.downloadTo(local, remote); } finally { c.trackProgress(); }
      } else {
        const ws = fs.createWriteStream(local, wopts(o.start));
        const m = meter(o.start, onProgress, o.limiter);
        const closed = new Promise((res, rej) => { ws.on('close', res); ws.on('error', rej); });
        m.pipe(ws);
        try { await c.downloadTo(m, remote, o.start || 0); } catch (e) { ws.destroy(); throw e; }
        await closed;
      }
      try { const d = await c.lastMod(remote); await fsp.utimes(local, d, d); } catch (e) {}
    });
  }

  put(local, remote, onProgress, o) {
    o = o || {};
    return this.run(async (c) => {
      if (!o.start && !o.limiter) {
        c.trackProgress((info) => onProgress && onProgress(info.bytes));
        try { await c.uploadFrom(local, remote); } finally { c.trackProgress(); }
      } else {
        const m = fs.createReadStream(local, { start: o.start || 0 }).pipe(meter(o.start, onProgress, o.limiter));
        if (o.start) await c.appendFrom(m, remote); else await c.uploadFrom(m, remote);
      }
      try {
        const st = await fsp.stat(local);
        const d = st.mtime.toISOString().replace(/[-:T]/g, '').slice(0, 14);
        await c.send('MFMT ' + d + ' ' + remote);
      } catch (e) { /* MFMT non géré par le serveur */ }
    });
  }

  size(p) { return this.run(async (c) => { try { return await c.size(p); } catch (e) { return -1; } }); }

  readFile(p) {
    return this.run(async (c) => {
      const chunks = [];
      const sink = new Writable({ write(chunk, enc, cb) { chunks.push(chunk); cb(); } });
      await c.downloadTo(sink, p);
      return Buffer.concat(chunks);
    });
  }

  writeFile(p, buf) { return this.run((c) => c.uploadFrom(Readable.from([buf]), p)); }
}

/* ------------------------------------- Système de fichiers (local et SMB) */
class FsAdapter {
  // root : dossier réel correspondant à « / » côté interface (point de montage SMB)
  constructor(root, opts) { this.root = root || ''; this.opts = opts || {}; }
  clone() { return new FsAdapter(this.root); }
  real(p) { return this.root ? path.join(this.root, p) : p; }
  async connect() { if (this.opts.mount) await this.opts.mount(); }
  async ensure() {}
  close() { if (this.opts.unmount) this.opts.unmount(); }
  abort() { for (const st of this.active || []) { try { st.destroy(new Error('Interrompu')); } catch (e) {} } }
  async home() { return this.root ? '/' : os.homedir(); }

  async list(dir) {
    const real = this.real(dir);
    const names = await fsp.readdir(real);
    const out = [];
    for (const name of names) {
      try {
        const full = path.join(real, name);
        const l = await fsp.lstat(full);
        let st = l;
        const link = l.isSymbolicLink();
        if (link) { try { st = await fsp.stat(full); } catch (e) {} }
        out.push({ name, type: st.isDirectory() ? 'd' : 'f', link, size: st.size, mtime: st.mtimeMs, mode: st.mode & 0o7777 });
      } catch (e) { /* entrée illisible */ }
    }
    return out;
  }

  async exists(p) { try { await fsp.stat(this.real(p)); return true; } catch (e) { return false; } }
  async mkdir(p) { await fsp.mkdir(this.real(p)); }
  async rename(a, b) { await fsp.rename(this.real(a), this.real(b)); }
  async chmod(p, mode) { await fsp.chmod(this.real(p), mode); }
  async remove(p) { await fsp.rm(this.real(p), { recursive: true, force: true }); }

  async copy(src, dst, onProgress, o) {
    o = o || {};
    alive(this);
    const rs = fs.createReadStream(src, { start: o.start || 0 }), ws = fs.createWriteStream(dst, wopts(o.start));
    this.active = [rs, ws];
    try { await pipe(rs, meter(o.start, onProgress, o.limiter), ws); } finally { this.active = null; }
    try { const st = await fsp.stat(src); await fsp.utimes(dst, st.atime, st.mtime); } catch (x) {}
  }

  get(remote, local, onProgress, o) { return this.copy(this.real(remote), local, onProgress, o); }
  put(local, remote, onProgress, o) { return this.copy(local, this.real(remote), onProgress, o); }
  async size(p) { try { return (await fsp.stat(this.real(p))).size; } catch (e) { return -1; } }
  readFile(p) { return fsp.readFile(this.real(p)); }
  writeFile(p, buf) { return fsp.writeFile(this.real(p), buf); }
}

class LocalAdapter extends FsAdapter {
  constructor() { super(''); }
  clone() { return new LocalAdapter(); }
  real(p) { return vin(p); }
  async home() { return vout(os.homedir()); }
  async list(dir) {
    if (WIN && dir === '/') {
      const out = [];
      for (let c = 65; c <= 90; c++) {
        const d = String.fromCharCode(c) + T(':');
        if (fs.existsSync(d + '/')) out.push({ name: d, type: 'd', link: false, size: 0, mtime: null, mode: null });
      }
      return out;
    }
    return super.list(dir);
  }
}

/* -------------------------------------------------------------------- SMB */
// SMB passe par le montage natif de macOS (mount_smbfs), puis par FsAdapter.
function run(cmd, args) {
  return new Promise((res, rej) => execFile(cmd, args, { timeout: 30000 }, (e, so, se) => (e ? rej(new Error((se || e.message).trim())) : res(so))));
}

async function isMounted(dir) {
  try { const out = await run('/sbin/mount', []); return out.split('\n').some((l) => l.includes(' on ' + dir + ' (')); } catch (e) { return false; }
}

function smbAdapterWin(cfg) {
  const share = String(cfg.share || '').replace(/^[\\/]+|[\\/]+$/g, '').replace(/\//g, '\\');
  const unc = '\\\\' + cfg.host + '\\' + share;
  const mount = async () => {
    if (!share) throw new Error(T('Indiquez le nom du partage SMB.'));
    if (cfg.user) {
      try { await run('net', ['use', unc, cfg.password || '', '/user:' + cfg.user]); } catch (e) {
        if (!/1219/.test(e.message)) throw new Error(T('Connexion au partage impossible : ') + e.message);
      }
    }
    await fsp.readdir(unc);
  };
  const a = new FsAdapter(unc, { mount, unmount: () => {} });
  a.clone = () => new FsAdapter(unc);
  return a;
}

function smbAdapter(cfg, ctx, mountsDir) {
  if (WIN) return smbAdapterWin(cfg);
  const key = crypto.createHash('md5').update([cfg.host, cfg.share, cfg.user].join('|')).digest('hex').slice(0, 12);
  const mp = path.join(mountsDir, key);
  const share = String(cfg.share || '').replace(/^\/+|\/+$/g, '');
  const mount = async () => {
    if (!share) throw new Error(T('Indiquez le nom du partage SMB.'));
    await fsp.mkdir(mp, { recursive: true });
    if (await isMounted(mp)) return;
    const user = cfg.user ? encodeURIComponent(cfg.user) + (cfg.password ? T(':') + encodeURIComponent(cfg.password) : '') + '@' : 'guest@';
    const port = cfg.port && Number(cfg.port) !== 445 ? T(':') + Number(cfg.port) : '';
    const url = '//' + user + cfg.host + port + '/' + share.split('/').map(encodeURIComponent).join('/');
    try { await run('/sbin/mount_smbfs', ['-N', url, mp]); } catch (e) {
      const m = e.message.replace(/\/\/[^@\s]*@/g, '//');
      if (/Authentication error/i.test(m)) throw new Error(T('Authentification SMB refusée.'));
      if (/No route|timed out|unreachable|Host is down/i.test(m)) throw new Error(T('Serveur SMB injoignable.'));
      throw new Error(T('Montage SMB impossible : ') + m);
    }
  };
  const unmount = () => { execFile('/sbin/umount', [mp], () => {}); };
  const a = new FsAdapter(mp, { mount, unmount });
  a.clone = () => new FsAdapter(mp);
  return a;
}

/* ----------------------------------------------------------------- WebDAV */
// Nextcloud, ownCloud, Synology, kDrive, Apache mod_dav… HTTP(S) + authentification Basic.
// Les chemins de l'interface sont les chemins absolus du serveur (ex. /remote.php/dav/files/moi).
const http = require('http');
const https = require('https');

const DAV_STATUS = {
  401: 'Authentification refusée par le serveur WebDAV (identifiant ou mot de passe).',
  403: 'Accès refusé par le serveur WebDAV.',
  404: 'Introuvable sur le serveur WebDAV.',
  405: 'Opération refusée par le serveur WebDAV (méthode non autorisée : ce chemin n\'est peut-être pas un dossier WebDAV).',
  409: 'Conflit : le dossier parent n\'existe pas sur le serveur.',
  412: 'Le serveur a refusé : un élément du même nom existe déjà.',
  423: 'Élément verrouillé sur le serveur.',
  507: 'Espace insuffisant sur le serveur.'
};
const davEnc = (p) => String(p).split('/').map(encodeURIComponent).join('/');
const davTag = (xml, name) => { const m = new RegExp('<(?:[\\w-]+:)?' + name + '(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w-]+:)?' + name + '>', 'i').exec(xml); return m ? m[1].trim() : null; };
const davText = (s) => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, '\'').replace(/&amp;/g, '&');
const davNorm = (p) => { const q = ('/' + p).replace(/\/+/g, '/').replace(/\/$/, ''); return q || '/'; };
const PROPFIND = '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:getcontentlength/><d:getlastmodified/></d:prop></d:propfind>';

class DavAdapter {
  constructor(cfg, ctx) {
    this.cfg = cfg; this.ctx = ctx; this.active = new Set();
    this.secure = cfg.protocol !== 'webdav';
    this.lib = this.secure ? https : http;
    this.port = Number(cfg.port) || (this.secure ? 443 : 80);
    this.agent = new this.lib.Agent({ keepAlive: true, maxSockets: 2 });
    this.base = (this.secure ? 'https' : 'http') + '://' + cfg.host + ((this.secure && this.port === 443) || (!this.secure && this.port === 80) ? '' : T(':') + this.port);
  }
  clone() { return new DavAdapter(this.cfg, this.ctx); }

  headers(extra) {
    const h = Object.assign({ 'User-Agent': 'EBSoftFTP' }, extra || {});
    if (this.cfg.user) h.Authorization = 'Basic ' + Buffer.from(this.cfg.user + T(':') + (this.cfg.password || ''), 'utf8').toString('base64');
    return h;
  }
  // Ouvre une requête ; résout avec la réponse (flux non consommé).
  open(method, p, headers, body) {
    return new Promise((res, rej) => {
      alive(this);
      const req = this.lib.request({
        host: this.cfg.host, port: this.port, method, path: davEnc(p), headers: this.headers(headers),
        agent: this.agent, rejectUnauthorized: !this.cfg.allowSelfSigned, timeout: 30000
      });
      this.active.add(req);
      const done = () => this.active.delete(req);
      req.on('response', (r) => { r.on('close', done); res(r); });
      req.on('timeout', () => req.destroy(new Error('ETIMEDOUT')));
      req.on('error', (e) => { done(); rej(frError(e)); });
      if (body && typeof body.pipe === 'function') { body.on('error', (e) => req.destroy(e)); body.pipe(req); }
      else req.end(body || undefined);
    });
  }
  // Requête complète : corps lu en mémoire, erreur si le statut n'est pas attendu.
  async req(method, p, headers, body, okStatus) {
    const r = await this.open(method, p, headers, body);
    const chunks = [];
    for await (const c of r) chunks.push(c);
    const out = { status: r.statusCode, headers: r.headers, body: Buffer.concat(chunks) };
    if (okStatus && !okStatus.includes(r.statusCode)) throw this.err(r.statusCode);
    return out;
  }
  err(status) { const e = new Error(T(DAV_STATUS[status] || '') || T('Le serveur WebDAV a répondu ') + status + '.'); e.status = status; return e; }

  async connect() {
    const r = await this.req('PROPFIND', await this.home(), { Depth: '0', 'Content-Type': 'application/xml' }, PROPFIND);
    if (r.status === 207) return;
    if (r.status === 404 && this.cfg.remotePath) return; // dossier de départ absent : l'interface retombera sur la racine
    if (r.status >= 300 && r.status < 400) throw new Error(T('Le serveur redirige vers ') + (r.headers.location || T('une autre adresse')) + T(' : utilisez cette adresse (ou HTTPS) dans la fiche.'));
    throw this.err(r.status);
  }
  async ensure() {}
  close() { this.abort(); try { this.agent.destroy(); } catch (e) {} }
  abort() { for (const r of Array.from(this.active)) { try { r.destroy(new Error('Interrompu')); } catch (e) {} } this.active.clear(); }
  async home() { return davNorm(this.cfg.remotePath || '/'); }

  parse(xml) {
    const out = [];
    const re = /<(?:[\w-]+:)?response(?:\s[^>]*)?>([\s\S]*?)<\/(?:[\w-]+:)?response>/gi;
    let m;
    while ((m = re.exec(xml))) {
      const block = m[1];
      let href = davTag(block, 'href'); if (!href) continue;
      href = davText(href).replace(/^https?:\/\/[^/]+/i, '');
      let p; try { p = decodeURIComponent(href); } catch (e) { p = href; }
      const size = parseInt(davTag(block, 'getcontentlength') || '0', 10) || 0;
      const lm = davTag(block, 'getlastmodified');
      const t = lm ? Date.parse(davText(lm)) : NaN;
      out.push({ path: davNorm(p), isDir: /<(?:[\w-]+:)?collection[\s/>]/i.test(block), size, mtime: isNaN(t) ? null : t });
    }
    return out;
  }
  async list(dir) {
    const d = davNorm(dir);
    const r = await this.req('PROPFIND', d === '/' ? '/' : d + '/', { Depth: '1', 'Content-Type': 'application/xml' }, PROPFIND, [207]);
    return this.parse(r.body.toString('utf8')).filter((e) => e.path !== d).map((e) => ({
      name: e.path.slice(e.path.lastIndexOf('/') + 1), type: e.isDir ? 'd' : 'f', link: false, size: e.isDir ? 0 : e.size, mtime: e.mtime, mode: null
    })).filter((e) => e.name);
  }
  async stat(p) {
    const r = await this.req('PROPFIND', davNorm(p), { Depth: '0', 'Content-Type': 'application/xml' }, PROPFIND);
    if (r.status === 404) return null;
    if (r.status !== 207) throw this.err(r.status);
    return this.parse(r.body.toString('utf8'))[0] || { isDir: false, size: 0 };
  }
  async exists(p) { return !!(await this.stat(p)); }
  async size(p) { const s = await this.stat(p); return s && !s.isDir ? s.size : -1; }
  async mkdir(p) { await this.req('MKCOL', davNorm(p) + '/', null, null, [201]); }
  async rename(a, b) { await this.req('MOVE', davNorm(a), { Destination: this.base + davEnc(davNorm(b)), Overwrite: 'F' }, null, [201, 204]); }
  async remove(p, isDir) { await this.req('DELETE', davNorm(p) + (isDir ? '/' : ''), null, null, [200, 202, 204]); }
  async chmod() { throw new Error(T('Les droits d\'accès ne se règlent pas en WebDAV.')); }

  async get(remote, local, onProgress, o) {
    o = o || {};
    let start = o.start || 0;
    const r = await this.open('GET', davNorm(remote), start ? { Range: 'bytes=' + start + '-' } : null);
    if (r.statusCode === 200 && start) start = 0; // le serveur ignore Range : on repart du début
    else if (r.statusCode !== 200 && r.statusCode !== 206) { r.resume(); throw this.err(r.statusCode); }
    await pipe(r, meter(start, onProgress, o.limiter), fs.createWriteStream(local, wopts(start)));
    const lm = Date.parse(r.headers['last-modified'] || '');
    if (!isNaN(lm)) { try { await fsp.utimes(local, new Date(lm), new Date(lm)); } catch (e) {} }
  }
  async put(local, remote, onProgress, o) {
    o = o || {};
    // WebDAV ne sait pas compléter un fichier partiel : l'envoi repart toujours du début.
    const st = await fsp.stat(local);
    const body = fs.createReadStream(local).pipe(meter(0, onProgress, o.limiter));
    await this.req('PUT', davNorm(remote), { 'Content-Length': st.size, 'Content-Type': 'application/octet-stream', 'X-OC-Mtime': String(Math.floor(st.mtimeMs / 1000)) }, body, [200, 201, 204]);
  }
  async readFile(p) { return (await this.req('GET', davNorm(p), null, null, [200])).body; }
  async writeFile(p, buf) { await this.req('PUT', davNorm(p), { 'Content-Length': buf.length, 'Content-Type': 'application/octet-stream' }, buf, [200, 201, 204]); }
}

function createAdapter(cfg, ctx) {
  switch (cfg.protocol) {
    case 'ssh':
    case 'sftp': return new SftpAdapter(cfg, ctx);
    case 'ftp':
    case 'ftps': return new FtpAdapter(cfg, ctx);
    case 'smb': return smbAdapter(cfg, ctx, ctx.mountsDir);
    case 'webdav':
    case 'webdavs': return new DavAdapter(cfg, ctx);
    case 's3': return new (require('./s3').S3Adapter)(cfg, ctx);
    default: throw new Error(T('Protocole inconnu : ') + cfg.protocol);
  }
}

module.exports = { meter, pipe, wopts, createAdapter, DavAdapter, SftpAdapter, FtpAdapter, FsAdapter, LocalAdapter, frError, expandHome, vin, vout, WIN };
