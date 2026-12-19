'use strict';
const { T } = require('../shared/i18n');
// File d'attente de transferts : connexions multiples, pause avec reprise, limite de débit,
// copie de serveur à serveur.
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const px = path.posix;

const crypto = require('crypto');

const IDLE_CLOSE_MS = 45000;
const BACKUP_MAX = 50 * 1024 * 1024; // au-delà, pas de copie de sauvegarde
const BACKUP_KEEP = 10;               // versions gardées par fichier
// Dossier de sauvegarde d'un fichier distant : une empreinte du serveur et du chemin.
function backupDirFor(root, session, remote) {
  const c = session.cfg || {};
  const key = crypto.createHash('sha1').update([c.protocol, c.host, c.port, c.user, c.share, remote].join('|')).digest('hex').slice(0, 20);
  return path.join(root, key);
}
const SKIP = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini', '.Spotlight-V100', '.Trashes', '.fseventsd', '.TemporaryItems', '.AppleDouble', '.DocumentRevisions-V100', '.localized', '__MACOSX']);
// Fichiers laissés de côté dans les dossiers envoyés ou comparés. Un fichier choisi lui-même par l'utilisateur part toujours.
//   system : fichiers de service de macOS et de Windows (.DS_Store, ._nom, Thumbs.db…) ; all : tout nom commençant par un point ; none : rien
let skipMode = 'system';
const skipName = (n) => skipMode !== 'none' && (SKIP.has(n) || n.startsWith('._') || (skipMode === 'all' && n.startsWith('.')));

// Limiteur partagé par tous les transferts d'un même sens (octets par seconde, 0 = illimité).
class Limiter {
  constructor() { this.rate = 0; this.next = 0; }
  take(n) {
    if (!this.rate) return 0;
    const now = Date.now(), t = Math.max(now, this.next);
    this.next = t + (n / this.rate) * 1000;
    return t - now;
  }
}

class TransferManager {
  constructor({ getSession, emit, log, backupRoot }) {
    this.backupRoot = backupRoot || '';
    this.backup = false;
    this.getSession = getSession;
    this.emit = emit;
    this.log = log;
    this.jobs = [];
    this.paused = false;
    this.nextId = 1;
    this.maxConn = 3;
    this.limUp = new Limiter();
    this.limDown = new Limiter();
    this.workers = new Map();   // sessionId -> [{ adapter, busy, timer }]
    this.expanding = new Set(); // sessionId en cours d'exploration de dossier
    this.recentDown = new Map(); // fichiers locaux tout juste téléchargés (pour l'envoi automatique)
    this.dirty = false;
    setInterval(() => { if (this.dirty) { this.dirty = false; this.emit('xfer:update', this.snapshot()); } }, 200);
  }

  touch() { this.dirty = true; }
  // Après une action de l'utilisateur, l'interface est prévenue tout de suite.
  flush() { this.dirty = false; this.emit('xfer:update', this.snapshot()); }

  configure(c) {
    this.maxConn = Math.max(1, Math.min(8, Number(c.maxConn) || 3));
    this.limUp.rate = Math.max(0, Number(c.limitUp) || 0) * 1000;
    this.limDown.rate = Math.max(0, Number(c.limitDown) || 0) * 1000;
    this.limUp.next = this.limDown.next = 0;
    this.backup = !!c.backup;
    skipMode = ['none', 'all'].includes(c.skipDot) ? c.skipDot : 'system';
    this.pump();
  }

  justDownloaded(file) {
    const t = this.recentDown.get(file);
    return !!t && Date.now() - t < 8000;
  }

  makeJob(sessionId, dir, it) {
    return {
      id: this.nextId++, sessionId, dir, src: it.src, dst: it.dst, dstSessionId: it.dstSessionId || null,
      name: (dir === 'up' ? path.basename(it.src) : px.basename(it.src)),
      isDir: !!it.isDir, size: it.size || 0, done: 0, speed: 0, mkdirp: !!it.mkdirp, noBackup: !!it.noBackup,
      status: 'pending', error: null, label: it.label || '', partial: false, resumed: false,
      ai: it.ai || '', root: it.root || 0 // ai : demandé par une IA (MCP) ; root : dossier d'origine
    };
  }

  enqueue(sessionId, dir, items) {
    const s = this.getSession(sessionId);
    let label = s ? s.label : '';
    const ids = [];
    for (const it of items) {
      if (dir === 's2s') { const d = this.getSession(it.dstSessionId); label = (s ? s.label : '') + ' → ' + (d ? d.label : ''); }
      // un fichier déjà en attente pour la même destination n'est pas ajouté deux fois
      if (this.jobs.some((j) => j.status === 'pending' && j.sessionId === sessionId && j.dir === dir && j.src === it.src && j.dst === it.dst)) continue;
      const job = this.makeJob(sessionId, dir, Object.assign({ label }, it));
      this.jobs.push(job); ids.push(job.id);
    }
    this.touch(); this.pump();
    return ids;
  }

  snapshot() {
    const c = { pending: 0, running: 0, done: 0, error: 0, canceled: 0, folders: 0 }; // folders : dossiers à explorer
    let bytesTotal = 0, bytesDone = 0, speed = 0;
    for (const j of this.jobs) {
      if (j.isDir) { if (j.status === 'pending' || j.status === 'expanding') c.folders++; continue; }
      const k = j.status === 'expanding' ? 'running' : j.status;
      c[k] = (c[k] || 0) + 1;
      if (j.status !== 'canceled' && j.status !== 'error') { bytesTotal += j.size; bytesDone += j.status === 'done' ? j.size : j.done; }
      if (j.status === 'running') speed += j.speed;
    }
    const active = [], pending = [], finished = [];
    for (const j of this.jobs) {
      if (j.status === 'running' || j.status === 'expanding' || j.status === 'error') active.push(j);
      else if (j.status === 'pending') { if (pending.length < 200) pending.push(j); }
      else if (!j.isDir) finished.push(j);
    }
    const plain = (j) => ({ id: j.id, dir: j.dir, name: j.name, dst: j.dst, size: j.size, done: j.done, speed: j.speed, status: j.status, error: j.error, label: j.label, isDir: j.isDir, partial: j.partial, resumed: j.resumed, ai: j.ai || '' });
    return { paused: this.paused, counts: c, bytesTotal, bytesDone, speed, jobs: active.concat(pending, finished.slice(-100).reverse()).map(plain) };
  }

  /* ---------------------------------------------------------- planning */
  pump() {
    if (this.paused) return;
    for (const job of this.jobs) {
      if (job.status !== 'pending' || job.stopping) continue;
      const session = this.getSession(job.sessionId);
      const dest = job.dir === 's2s' ? this.getSession(job.dstSessionId) : null;
      if (!session || (job.dir === 's2s' && !dest)) { job.status = 'error'; job.error = T('Session fermée'); this.touch(); continue; }
      if (job.isDir) {
        if (this.expanding.has(job.sessionId)) continue;
        this.expanding.add(job.sessionId);
        this.expand(job, session, dest).catch((e) => { if (job.status !== 'canceled') { job.status = 'error'; job.error = e.message; } })
          .then(() => { this.expanding.delete(job.sessionId); this.touch(); this.pump(); });
        continue;
      }
      const w = this.acquire(session);
      if (!w) continue;
      let w2 = null;
      // Duplication sur le même serveur : la même connexion télécharge puis renvoie
      if (dest) { w2 = dest === session ? w : this.acquire(dest); if (!w2) { this.release(session.id, w); continue; } }
      this.runJob(job, w, w2);
    }
  }

  acquire(session) {
    let list = this.workers.get(session.id);
    if (!list) { list = []; this.workers.set(session.id, list); }
    if (list.filter((x) => x.busy).length >= this.maxConn) return null;
    let w = list.find((x) => !x.busy);
    if (!w) { w = { adapter: session.adapter.clone(), busy: false, timer: null }; list.push(w); }
    w.busy = true; clearTimeout(w.timer);
    return w;
  }

  release(sessionId, w) {
    w.busy = false;
    w.timer = setTimeout(() => {
      const list = this.workers.get(sessionId);
      if (list && !w.busy) { try { w.adapter.close(); } catch (e) {} const i = list.indexOf(w); if (i >= 0) list.splice(i, 1); }
    }, IDLE_CLOSE_MS);
  }

  // Coupe une connexion pour de bon : retirée de la réserve, elle ne sert plus à aucun fichier et ne peut plus se rouvrir.
  kill(w) {
    clearTimeout(w.timer);
    for (const list of this.workers.values()) { const i = list.indexOf(w); if (i >= 0) list.splice(i, 1); }
    w.adapter.dead = true;
    try { w.adapter.abort(); } catch (e) {}
    try { w.adapter.close(); } catch (e) {}
  }

  async mkdirp(adapter, dir) {
    if (!dir || dir === '/' || (await adapter.exists(dir))) return;
    await this.mkdirp(adapter, px.dirname(dir));
    try { await adapter.mkdir(dir); } catch (e) { if (!(await adapter.exists(dir))) throw e; }
  }

  // Avant d'écraser un fichier distant, en garder une copie datée sur ce poste (option).
  async backupRemote(job, adapter) {
    const session = this.getSession(job.sessionId);
    if (!session || session.local || !this.backupRoot) return;
    let size = -1;
    try { size = await adapter.size(job.dst); } catch (e) { return; }
    if (size < 0 || size > BACKUP_MAX) return;
    const dir = backupDirFor(this.backupRoot, session, job.dst);
    const d = new Date(), z = (n) => String(n).padStart(2, '0');
    const stamp = d.getFullYear() + z(d.getMonth() + 1) + z(d.getDate()) + '-' + z(d.getHours()) + z(d.getMinutes()) + z(d.getSeconds());
    const file = path.join(dir, stamp + '__' + px.basename(job.dst));
    try {
      await fsp.mkdir(dir, { recursive: true });
      await adapter.get(job.dst, file, () => {}, {});
      const all = (await fsp.readdir(dir)).sort();
      for (const old of all.slice(0, Math.max(0, all.length - BACKUP_KEEP))) await fsp.rm(path.join(dir, old), { force: true });
    } catch (e) {
      await fsp.rm(file, { force: true }).catch(() => {});
      throw new Error(T('Sauvegarde du fichier distant impossible (') + e.message + T(') : envoi annulé pour ne rien écraser.'));
    }
  }

  async runJob(job, w, w2) {
    job.status = 'running'; job.error = null; job.workers = [w, w2].filter(Boolean); job.resumed = false;
    const part = job.dst + '.ebpart';
    const tmp = job.dir === 's2s' ? path.join(os.tmpdir(), 'ebsoftftp-' + process.pid + '-' + job.id) : null;
    let t0 = Date.now(), base = 0, stop = null;
    const check = () => { if (stop) throw new Error(T('Connexion interrompue.')); };
    const onProgress = (bytes) => {
      if (stop) return;
      // Reprise seulement si des données sont sûrement arrivées (les tampons en comptent un peu d'avance) :
      // sinon on compléterait par erreur l'ancienne version du fichier restée sur le serveur.
      if (bytes - base > 524288) job.partial = true;
      job.done = bytes;
      const dt = (Date.now() - t0) / 1000;
      if (dt > 0.3) job.speed = (bytes - base) / dt;
      this.touch();
    };
    const work = (async () => {
      const margin = w.adapter.resumeMargin || 0;
      let start = 0;
      if (job.dir === 'up') {
        if (job.mkdirp) await this.mkdirp(w.adapter, px.dirname(job.dst));
        if (job.partial && job.size) { const rs = await w.adapter.size(job.dst); if (rs > 0 && rs < job.size) start = Math.max(0, rs - margin); }
        if (this.backup && !start && !job.noBackup) await this.backupRemote(job, w.adapter);
        check();
        base = start; job.resumed = start > 0; job.done = start; t0 = Date.now(); this.touch();
        await w.adapter.put(job.src, job.dst, onProgress, { start, limiter: this.limUp.rate ? this.limUp : null });
      } else if (job.dir === 'down') {
        await fsp.mkdir(path.dirname(job.dst), { recursive: true });
        if (job.size) { try { const st = await fsp.stat(part); if (st.size > 0 && st.size < job.size) start = Math.max(0, st.size - margin); } catch (e) {} }
        if (!start) await fsp.rm(part, { force: true });
        check();
        base = start; job.resumed = start > 0; job.done = start; t0 = Date.now(); this.touch();
        await w.adapter.get(job.src, part, onProgress, { start, limiter: this.limDown.rate ? this.limDown : null });
        check();
        await fsp.rename(part, job.dst);
        this.recentDown.set(job.dst, Date.now());
        if (this.recentDown.size > 500) this.recentDown.clear();
      } else {
        // serveur à serveur : transit par un fichier temporaire sur ce poste
        job.done = 0; this.touch();
        await w.adapter.get(job.src, tmp, (b) => onProgress(b / 2), { limiter: this.limDown.rate ? this.limDown : null });
        check();
        await w2.adapter.put(tmp, job.dst, (b) => onProgress(job.size / 2 + b / 2), { limiter: this.limUp.rate ? this.limUp : null });
      }
    })();
    work.catch(() => {});
    // Pause et annulation coupent la connexion : on n'attend pas que le protocole le signale.
    const stopped = new Promise((res) => { job.onStop = (r) => { stop = r; res(r); }; });
    try {
      const r = await Promise.race([work, stopped]);
      if (!stop) {
        job.status = 'done'; job.done = job.size; job.partial = false;
        this.emit('xfer:done', { sessionId: job.dstSessionId || job.sessionId, dir: job.dir === 'down' ? 'down' : 'up', dst: job.dst, file: true, size: job.size, kind: job.dir, label: job.label });
      }
    } catch (e) {
      if (!stop) {
        job.status = 'error'; job.error = e.message; // le fichier partiel est gardé pour la reprise
        this.log('error', T('Échec du transfert de ') + job.name + T(' : ') + e.message);
      }
    }
    job.workers = null; job.onStop = null; job.speed = 0;
    if (stop) {
      // Le statut est déjà affiché. Le fichier n'est repris qu'une fois l'ancien transfert vraiment terminé.
      job.stopping = true;
      if (!job.partial) job.done = 0;
      this.pump(); // les connexions coupées laissent la place aux fichiers suivants
      await Promise.race([work.catch(() => {}), new Promise((res) => setTimeout(res, 5000))]);
      job.stopping = false;
      if (job.status === 'canceled') { job.partial = false; if (job.dir === 'down') await fsp.rm(part, { force: true }).catch(() => {}); }
    } else {
      this.release(job.sessionId, w);
      if (w2 && w2 !== w) this.release(job.dstSessionId, w2);
    }
    if (tmp) fsp.rm(tmp, { force: true }).catch(() => {});
    this.touch(); this.pump();
  }

  /* ------------------------------------------- exploration des dossiers */
  async expand(job, session, dest) {
    job.status = 'expanding'; this.touch();
    const children = [];
    const add = (it) => children.push(this.makeJob(job.sessionId, job.dir, Object.assign({ label: job.label, dstSessionId: job.dstSessionId, ai: job.ai, root: job.root || job.id }, it)));
    const a = session.adapter;
    const mk = async (adapter, dir) => { try { await adapter.mkdir(dir); } catch (e) { if (!(await adapter.exists(dir))) throw e; } };

    const walkUp = async (local, remote) => {
      if (job.status === 'canceled') return;
      await mk(a, remote);
      const names = await fsp.readdir(local);
      for (const n of names) {
        if (job.status === 'canceled') return;
        if (skipName(n)) continue;
        const lp = path.join(local, n);
        let st; try { st = await fsp.stat(lp); } catch (e) { continue; }
        if (st.isDirectory()) await walkUp(lp, px.join(remote, n));
        else if (st.isFile()) add({ src: lp, dst: px.join(remote, n), size: st.size });
      }
    };
    // down : vers un dossier local ; s2s : vers un dossier d'un autre serveur
    const walkRemote = async (remote, target) => {
      if (job.status === 'canceled') return;
      if (dest) await mk(dest.adapter, target); else await fsp.mkdir(target, { recursive: true });
      const items = await a.list(remote);
      for (const it of items) {
        if (job.status === 'canceled') return;
        const rp = px.join(remote, it.name);
        const tp = dest ? px.join(target, it.name) : path.join(target, it.name);
        if (it.type === 'd') { if (!it.link) await walkRemote(rp, tp); }
        else add({ src: rp, dst: tp, size: it.size });
      }
    };

    if (job.dir === 'up') await walkUp(job.src, job.dst); else await walkRemote(job.src, job.dst);
    if (job.status === 'canceled') return;
    job.status = 'done';
    const i = this.jobs.indexOf(job);
    this.jobs.splice(i + 1, 0, ...children);
    this.emit('xfer:done', { sessionId: job.dstSessionId || job.sessionId, dir: job.dir === 'down' ? 'down' : 'up', dst: job.dst });
  }

  /* ------------------------------------------------------------ actions */
  stopJob(j, reason) {
    j.status = reason === 'paused' ? 'pending' : 'canceled';
    j.speed = 0;
    if (j.onStop) j.onStop(reason); // avant la coupure, pour que l'erreur qu'elle provoque soit ignorée
    for (const w of j.workers || []) this.kill(w);
  }
  // Plus rien à transférer : la pause est levée, sinon les prochains envois resteraient bloqués.
  endPause() {
    if (this.paused && !this.jobs.some((j) => j.status === 'pending' || j.status === 'running' || j.status === 'expanding')) this.paused = false;
  }

  // La pause interrompt les fichiers en cours ; ils reprendront là où ils en étaient.
  pause() {
    this.paused = true;
    for (const j of this.jobs) if (j.status === 'running') this.stopJob(j, 'paused');
    this.endPause(); this.flush();
  }
  resume() { this.paused = false; this.pump(); this.flush(); }

  cancel(id) {
    for (const j of this.jobs) {
      if (id !== 'all' && j.id !== id) continue;
      if (j.status === 'pending' || j.status === 'expanding') {
        j.status = 'canceled';
        if (j.partial && j.dir === 'down' && !j.stopping) fsp.rm(j.dst + '.ebpart', { force: true }).catch(() => {});
        if (!j.stopping) j.partial = false;
      } else if (j.status === 'running') this.stopJob(j, 'canceled');
    }
    if (id === 'all') this.jobs = this.jobs.filter((j) => j.status !== 'canceled'); // la file est vidée, pas remplie de lignes « Annulé »
    this.endPause(); this.flush();
  }

  retry(id) {
    for (const j of this.jobs) {
      if ((id === 'all' || j.id === id) && (j.status === 'error' || (id !== 'all' && j.status === 'canceled'))) { j.status = 'pending'; j.error = null; }
    }
    this.pump(); this.flush();
  }

  clear() {
    this.jobs = this.jobs.filter((j) => j.status === 'pending' || j.status === 'running' || j.status === 'expanding');
    this.touch();
  }

  closeSession(sessionId) {
    for (const j of this.jobs) {
      if (j.sessionId !== sessionId && j.dstSessionId !== sessionId) continue;
      if (j.status === 'running') this.stopJob(j, 'canceled');
      else if (j.status === 'pending' || j.status === 'expanding') j.status = 'canceled';
    }
    const list = this.workers.get(sessionId) || [];
    for (const w of list) { clearTimeout(w.timer); try { w.adapter.close(); } catch (e) {} }
    this.workers.delete(sessionId);
    this.endPause(); this.touch();
  }
}

/* ------------------------------------------------ comparaison de dossiers */
async function compareDirs(adapter, localRoot, remoteRoot, opts) {
  const useDate = !opts || opts.useDate !== false;
  const out = [];
  let same = 0, scanned = 0;
  const LIMIT = 20000;

  const localList = async (dir) => {
    const res = new Map();
    let names; try { names = await fsp.readdir(dir); } catch (e) { return res; }
    for (const n of names) {
      if (skipName(n)) continue;
      try { const st = await fsp.stat(path.join(dir, n)); res.set(n, { type: st.isDirectory() ? 'd' : 'f', size: st.size, mtime: st.mtimeMs }); } catch (e) {}
    }
    return res;
  };
  const remoteList = async (dir) => {
    const res = new Map();
    for (const it of await adapter.list(dir)) { if (!skipName(it.name)) res.set(it.name, it); }
    return res;
  };

  const walk = async (rel) => {
    const L = await localList(path.join(localRoot, rel));
    const R = await remoteList(px.join(remoteRoot, rel.split(path.sep).join('/')));
    const names = new Set([...L.keys(), ...R.keys()]);
    for (const n of [...names].sort()) {
      if (++scanned > LIMIT) throw new Error(T('Plus de ') + LIMIT + T(' éléments : comparez un sous-dossier.'));
      const l = L.get(n), r = R.get(n);
      const r2 = rel ? rel + '/' + n : n;
      if (l && r && l.type === 'd' && r.type === 'd') { await walk(r2); continue; }
      const isDir = (l || r).type === 'd';
      let state;
      if (l && !r) state = 'onlyLocal';
      else if (r && !l) state = 'onlyRemote';
      else if (l.type !== r.type) state = 'conflict';
      else {
        const dated = useDate && l.mtime && r.mtime && !r.approx;
        const dt = dated ? l.mtime - r.mtime : 0;
        if (l.size === r.size && Math.abs(dt) <= 2000) { same++; continue; }
        state = Math.abs(dt) > 2000 ? (dt > 0 ? 'newerLocal' : 'newerRemote') : 'diff';
      }
      out.push({
        rel: r2, isDir, state,
        local: l ? { size: l.size, mtime: l.mtime } : null,
        remote: r ? { size: r.size, mtime: r.mtime } : null
      });
    }
  };
  await walk('');
  return { items: out, same };
}

module.exports = { TransferManager, compareDirs, backupDirFor, skipName };
