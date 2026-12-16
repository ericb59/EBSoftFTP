'use strict';
const { T } = require('../shared/i18n');
// Stockage compatible S3 (Amazon S3, OVH Object Storage, Scaleway, Wasabi, Backblaze B2, MinIO…).
// Signature AWS v4 faite à la main : aucune dépendance. Adressage « par chemin » : https://hôte/compartiment/clé.
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const fs = require('fs');
const fsp = fs.promises;
const { meter, pipe, wopts, frError } = require('./adapters');

const GB = 1024 * 1024 * 1024, MB = 1024 * 1024;
const MAX_OBJECT = 5 * 1024 * GB;  // 5 To : taille maximale d'un objet S3
const MAX_PARTS = 10000;           // nombre maximal de parties d'un envoi
const PAR = 3;                     // parties envoyées en parallèle
const PRESIGN_MAX = 7 * 24 * 3600; // durée maximale d'un lien signé (limite de la signature AWS v4)
// Envois en plusieurs parties en cours, pour reprendre après une pause ou une coupure (tant que l'application reste ouverte).
const UPLOADS = new Map();
const xmlEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// Exécute fn sur chaque élément, n à la fois ; s'arrête à la première erreur.
async function pool(items, n, fn) {
  let i = 0, err = null;
  const run = async () => { while (i < items.length && !err) { const k = i++; try { await fn(items[k], k); } catch (e) { err = err || e; } } };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, run));
  if (err) throw err;
}
const S3_STATUS = {
  301: 'Ce compartiment est dans une autre région : corrigez la région ou le point d\'accès dans la fiche.',
  400: 'Requête refusée par le stockage (vérifiez la région et le point d\'accès).',
  403: 'Accès refusé : clé d\'accès, clé secrète ou droits sur le compartiment incorrects.',
  404: 'Introuvable sur le stockage.',
  409: 'Opération impossible : le compartiment n\'est pas vide ou existe déjà.'
};
const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
const encPath = (p) => p.split('/').map(enc).join('/');
const sha = (d) => crypto.createHash('sha256').update(d).digest('hex');
const hmac = (k, d) => crypto.createHmac('sha256', k).update(d).digest();
const norm = (p) => { const s = ('/' + String(p || '')).replace(/\/+/g, '/'); return s.length > 1 ? s.replace(/\/$/, '') : s; };
const xmlText = (s) => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, '\'').replace(/&#(\d+);/g, (m, n) => String.fromCharCode(+n)).replace(/&#x([0-9a-f]+);/gi, (m, n) => String.fromCharCode(parseInt(n, 16))).replace(/&amp;/g, '&');
const tag = (block, name) => { const m = new RegExp('<' + name + '>([\\s\\S]*?)</' + name + '>').exec(block); return m ? xmlText(m[1]) : ''; };
const blocks = (xml, name) => { const out = []; const re = new RegExp('<' + name + '>([\\s\\S]*?)</' + name + '>', 'g'); let m; while ((m = re.exec(xml))) out.push(m[1]); return out; };

class S3Adapter {
  constructor(cfg, ctx) {
    this.cfg = cfg; this.ctx = ctx; this.active = new Set();
    this.secure = !cfg.s3Plain;
    this.lib = this.secure ? https : http;
    this.host = String(cfg.host || 's3.amazonaws.com').replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
    this.port = Number(cfg.port) || (this.secure ? 443 : 80);
    this.region = cfg.region || ((/(?:^|\.)s3[.-]([a-z0-9-]+)\./.exec(this.host) || [])[1]) || 'us-east-1';
    this.bucket = String(cfg.share || '').replace(/^\/+|\/+$/g, '');
    this.agent = new this.lib.Agent({ keepAlive: true, maxSockets: 6 });
    this.mpMin = 16 * MB;   // au-delà, envoi en plusieurs parties
    this.partMin = 8 * MB;  // taille minimale d'une partie
    this.copyMax = 5 * GB;  // au-delà, copie en plusieurs parties
    this.hostHeader = this.host + ((this.secure && this.port === 443) || (!this.secure && this.port === 80) ? '' : T(':') + this.port);
  }
  clone() { return new S3Adapter(this.cfg, this.ctx); }

  // Chemin affiché → compartiment + clé. Sans compartiment dans la fiche, le premier dossier est le compartiment.
  split(p) {
    const s = norm(p).slice(1);
    if (this.bucket) return { bucket: this.bucket, key: s };
    const i = s.indexOf('/');
    return i < 0 ? { bucket: s, key: '' } : { bucket: s.slice(0, i), key: s.slice(i + 1) };
  }

  sign(method, uri, query, headers, payloadHash) {
    const now = new Date();
    const amz = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const day = amz.slice(0, 8);
    const h = Object.assign({}, headers, { host: this.hostHeader, 'x-amz-date': amz, 'x-amz-content-sha256': payloadHash });
    const names = Object.keys(h).map((k) => k.toLowerCase()).sort();
    const low = {}; Object.keys(h).forEach((k) => { low[k.toLowerCase()] = String(h[k]).trim().replace(/\s+/g, ' '); });
    const cq = Object.keys(query).sort().map((k) => enc(k) + '=' + enc(query[k])).join('&');
    const creq = [method, uri, cq, names.map((n) => n + T(':') + low[n] + '\n').join(''), names.join(T(';')), payloadHash].join('\n');
    const scope = day + '/' + this.region + '/s3/aws4_request';
    const toSign = ['AWS4-HMAC-SHA256', amz, scope, sha(creq)].join('\n');
    const key = hmac(hmac(hmac(hmac('AWS4' + (this.cfg.password || ''), day), this.region), 's3'), 'aws4_request');
    low.authorization = 'AWS4-HMAC-SHA256 Credential=' + (this.cfg.user || '') + '/' + scope + ', SignedHeaders=' + names.join(T(';')) + ', Signature=' + hmac(key, toSign).toString('hex');
    return { headers: low, path: uri + (cq ? T('?') + cq : '') };
  }

  // Lien de téléchargement signé (« URL présignée ») : valable `seconds` secondes, au plus 7 jours.
  // Calculé sur ce poste, sans requête ; quiconque a le lien télécharge le fichier jusqu'à l'expiration.
  presign(p, seconds) {
    const { bucket, key } = this.split(p);
    if (!bucket || !key || /\/$/.test(key)) throw new Error(T('Choisissez un fichier : un lien de partage ne vaut que pour un fichier.'));
    const secs = Math.min(PRESIGN_MAX, Math.max(60, Math.round(Number(seconds) || 3600)));
    const now = new Date();
    const url = this.presignUri('/' + enc(bucket) + '/' + encPath(key), secs, now);
    return { url, expires: new Date(now.getTime() + secs * 1000).toISOString(), seconds: secs };
  }
  presignUri(uri, secs, now) {
    const amz = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const day = amz.slice(0, 8);
    const scope = day + '/' + this.region + '/s3/aws4_request';
    const q = {
      'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
      'X-Amz-Credential': (this.cfg.user || '') + '/' + scope,
      'X-Amz-Date': amz,
      'X-Amz-Expires': String(secs),
      'X-Amz-SignedHeaders': 'host'
    };
    const cq = Object.keys(q).sort().map((k) => enc(k) + '=' + enc(q[k])).join('&');
    const creq = ['GET', uri, cq, 'host:' + this.hostHeader + '\n', 'host', 'UNSIGNED-PAYLOAD'].join('\n');
    const toSign = ['AWS4-HMAC-SHA256', amz, scope, sha(creq)].join('\n');
    const k = hmac(hmac(hmac(hmac('AWS4' + (this.cfg.password || ''), day), this.region), 's3'), 'aws4_request');
    return (this.secure ? 'https' : 'http') + '://' + this.hostHeader + uri + T('?') + cq + '&X-Amz-Signature=' + hmac(k, toSign).toString('hex');
  }

  // Ouvre une requête ; résout avec la réponse (flux non consommé).
  open(method, bucket, key, o) {
    o = o || {};
    const uri = '/' + (bucket ? enc(bucket) + (key ? '/' + encPath(key) : '') : '');
    const body = o.body;
    const stream = body && typeof body.pipe === 'function';
    const hash = stream ? 'UNSIGNED-PAYLOAD' : sha(body || '');
    const headers = Object.assign({}, o.headers);
    // certains stockages exigent une longueur même pour un corps vide
    if (!body && (method === 'POST' || method === 'PUT') && headers['content-length'] === undefined) headers['content-length'] = 0;
    const s = this.sign(method, uri, o.query || {}, headers, hash);
    if (this.dead) return Promise.reject(new Error(T('Connexion interrompue.')));
    return new Promise((res, rej) => {
      const req = this.lib.request({ host: this.host, port: this.port, method, path: s.path, headers: s.headers, agent: this.agent, rejectUnauthorized: !this.cfg.allowSelfSigned, timeout: 30000 });
      this.active.add(req);
      const done = () => this.active.delete(req);
      req.on('response', (r) => { r.on('close', done); res(r); });
      req.on('timeout', () => req.destroy(new Error('ETIMEDOUT')));
      req.on('error', (e) => { done(); rej(frError(e)); });
      if (stream) { body.on('error', (e) => req.destroy(e)); body.pipe(req); } else req.end(body || undefined);
    });
  }
  async req(method, bucket, key, o, ok) {
    const r = await this.open(method, bucket, key, o);
    const chunks = [];
    for await (const c of r) chunks.push(c);
    const out = { status: r.statusCode, headers: r.headers, body: Buffer.concat(chunks) };
    if (ok && !ok.includes(r.statusCode)) throw this.err(r.statusCode, out.body.toString('utf8'));
    return out;
  }
  err(status, xml) {
    const code = xml ? tag(xml, 'Code') : '';
    let msg = T(S3_STATUS[status] || '') || T('Le stockage a répondu ') + status + '.';
    if (code === 'SignatureDoesNotMatch') msg = T('Signature refusée : la clé secrète est incorrecte.');
    else if (code === 'InvalidAccessKeyId') msg = T('Clé d\'accès inconnue du stockage.');
    else if (code === 'NoSuchBucket') msg = T('Ce compartiment n\'existe pas.');
    else if (code === 'AuthorizationHeaderMalformed') msg = T('Région incorrecte : indiquez la région du compartiment dans la fiche.');
    else if (code === 'RequestTimeTooSkewed') msg = T('L\'horloge de ce poste est trop décalée : réglez la date et l\'heure.');
    const e = new Error(msg); e.status = status; return e;
  }

  async connect() {
    if (this.bucket) await this.req('GET', this.bucket, '', { query: { 'list-type': '2', 'max-keys': '1' } }, [200]);
    else await this.req('GET', '', '', {}, [200]);
  }
  async ensure() {}
  close() { this.abort(); try { this.agent.destroy(); } catch (e) {} }
  abort() { for (const r of Array.from(this.active)) { try { r.destroy(new Error('Interrompu')); } catch (e) {} } this.active.clear(); }
  async home() { return norm(this.cfg.remotePath || '/'); }

  // Toutes les pages d'une liste d'objets.
  async listAll(bucket, prefix, delimiter, max) {
    const files = [], dirs = [];
    let token = '';
    do {
      const q = { 'list-type': '2', prefix };
      if (delimiter) q.delimiter = delimiter;
      if (token) q['continuation-token'] = token;
      if (max) q['max-keys'] = String(max);
      const xml = (await this.req('GET', bucket, '', { query: q }, [200])).body.toString('utf8');
      for (const b of blocks(xml, 'Contents')) files.push({ key: tag(b, 'Key'), size: parseInt(tag(b, 'Size'), 10) || 0, mtime: Date.parse(tag(b, 'LastModified')) || null });
      for (const b of blocks(xml, 'CommonPrefixes')) dirs.push(tag(b, 'Prefix'));
      token = tag(xml, 'IsTruncated') === 'true' ? tag(xml, 'NextContinuationToken') : '';
    } while (token && !max);
    return { files, dirs };
  }
  async list(dir) {
    const { bucket, key } = this.split(dir);
    if (!bucket) {
      const xml = (await this.req('GET', '', '', {}, [200])).body.toString('utf8');
      return blocks(xml, 'Bucket').map((b) => ({ name: tag(b, 'Name'), type: 'd', link: false, size: 0, mtime: Date.parse(tag(b, 'CreationDate')) || null, mode: null }));
    }
    const prefix = key ? key + '/' : '';
    const r = await this.listAll(bucket, prefix, '/');
    const out = [];
    for (const d of r.dirs) { const n = d.slice(prefix.length).replace(/\/$/, ''); if (n) out.push({ name: n, type: 'd', link: false, size: 0, mtime: null, mode: null }); }
    for (const f of r.files) { const n = f.key.slice(prefix.length); if (n && !n.includes('/')) out.push({ name: n, type: 'f', link: false, size: f.size, mtime: f.mtime, mode: null }); }
    return out;
  }
  async stat(p) {
    const { bucket, key } = this.split(p);
    if (!bucket) return { isDir: true, size: 0 };
    if (!key) { const r = await this.req('HEAD', bucket, ''); return r.status === 200 ? { isDir: true, size: 0 } : null; }
    const h = await this.req('HEAD', bucket, key);
    if (h.status === 200) return { isDir: false, size: parseInt(h.headers['content-length'], 10) || 0 };
    const r = await this.listAll(bucket, key + '/', '', 1);
    return r.files.length ? { isDir: true, size: 0 } : null;
  }
  async exists(p) { return !!(await this.stat(p)); }
  async size(p) { const s = await this.stat(p); return s && !s.isDir ? s.size : -1; }
  async mkdir(p) {
    const { bucket, key } = this.split(p);
    if (!key) {
      // À la racine sans compartiment dans la fiche : « nouveau dossier » crée un compartiment
      if (this.bucket) throw new Error(T('Indiquez un nom de dossier.'));
      if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket)) throw new Error(T('Nom de compartiment invalide : 3 à 63 caractères, minuscules, chiffres, points et tirets uniquement.'));
      const body = this.region === 'us-east-1' ? Buffer.alloc(0) : Buffer.from('<CreateBucketConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><LocationConstraint>' + xmlEsc(this.region) + '</LocationConstraint></CreateBucketConfiguration>');
      await this.req('PUT', bucket, '', { body, headers: { 'content-length': body.length } }, [200]);
      return;
    }
    await this.req('PUT', bucket, key + '/', { body: Buffer.alloc(0), headers: { 'content-length': 0 } }, [200]);
  }
  // Réponse 200 dont le corps peut pourtant contenir une erreur (copies et fins d'envoi)
  okBody(r) { const x = r.body.toString('utf8'); if (/<Error>/.test(x)) throw this.err(500, x); return x; }
  async copy(bucket, from, to, size) {
    const source = '/' + enc(bucket) + '/' + encPath(from);
    if (!(size > this.copyMax)) { this.okBody(await this.req('PUT', bucket, to, { headers: { 'x-amz-copy-source': source } }, [200])); return; }
    // Objet de plus de 5 Go : copie en plusieurs parties, côté serveur
    const id = tag((await this.req('POST', bucket, to, { query: { uploads: '' } }, [200])).body.toString('utf8'), 'UploadId');
    const ps = this.partSize(size), parts = [];
    try {
      const idx = Array.from({ length: Math.ceil(size / ps) }, (x, i) => i);
      await pool(idx, PAR, async (i) => {
        const a = i * ps, b = Math.min(size, a + ps) - 1;
        const x = this.okBody(await this.req('PUT', bucket, to, { query: { partNumber: String(i + 1), uploadId: id }, headers: { 'x-amz-copy-source': source, 'x-amz-copy-source-range': 'bytes=' + a + '-' + b } }, [200]));
        parts[i] = tag(x, 'ETag');
      });
      await this.complete(bucket, to, id, parts);
    } catch (e) { await this.req('DELETE', bucket, to, { query: { uploadId: id } }).catch(() => {}); throw e; }
  }
  partSize(size) { return Math.max(this.partMin, Math.ceil(size / (MAX_PARTS - 1) / MB) * MB); }
  async complete(bucket, key, id, etags) {
    const body = Buffer.from('<CompleteMultipartUpload>' + etags.map((e, i) => '<Part><PartNumber>' + (i + 1) + '</PartNumber><ETag>' + xmlEsc(e) + '</ETag></Part>').join('') + '</CompleteMultipartUpload>');
    this.okBody(await this.req('POST', bucket, key, { query: { uploadId: id }, body, headers: { 'content-length': body.length, 'content-type': 'application/xml' } }, [200]));
  }
  // Suppression groupée : jusqu'à 1000 objets par requête
  async deleteMany(bucket, keys) {
    for (let i = 0; i < keys.length; i += 1000) {
      const body = Buffer.from('<Delete><Quiet>true</Quiet>' + keys.slice(i, i + 1000).map((k) => '<Object><Key>' + xmlEsc(k) + '</Key></Object>').join('') + '</Delete>');
      const r = await this.req('POST', bucket, '', { query: { delete: '' }, body, headers: { 'content-length': body.length, 'content-type': 'application/xml', 'content-md5': crypto.createHash('md5').update(body).digest('base64') } });
      if (r.status !== 200) { // stockage sans suppression groupée : un par un
        await pool(keys.slice(i, i + 1000), 4, (k) => this.req('DELETE', bucket, k, null, [200, 204]));
        continue;
      }
      const errs = blocks(r.body.toString('utf8'), 'Error');
      if (errs.length) throw new Error(errs.length + T(' élément') + (errs.length > 1 ? 's' : '') + T(' non supprimé') + require('../shared/i18n').frs(errs.length) + T(' : ') + (tag(errs[0], 'Message') || tag(errs[0], 'Code')));
    }
  }
  async rename(a, b) {
    const A = this.split(a), B = this.split(b);
    if (!A.key || !B.key) throw new Error(T('Un compartiment ne peut pas être renommé.'));
    if (A.bucket !== B.bucket) throw new Error(T('Déplacement entre compartiments : copiez puis supprimez.'));
    if (await this.exists(b)) throw new Error(T('Un élément porte déjà ce nom.'));
    const st = await this.stat(a);
    if (!st) throw this.err(404);
    if (!st.isDir) { await this.copy(A.bucket, A.key, B.key, st.size); await this.req('DELETE', A.bucket, A.key, null, [200, 204]); return; }
    // S3 ne sait pas renommer : chaque objet est copié (4 à la fois) puis l'ensemble est supprimé d'un coup
    const all = (await this.listAll(A.bucket, A.key + '/', '')).files;
    await pool(all, 4, (f) => this.copy(A.bucket, f.key, B.key + f.key.slice(A.key.length), f.size));
    await this.deleteMany(A.bucket, all.map((f) => f.key));
  }
  async remove(p, isDir) {
    const { bucket, key } = this.split(p);
    if (!key) {
      if (this.bucket) throw new Error(T('Rien à supprimer.'));
      // Compartiment entier : S3 n'accepte que s'il est vide, et l'application ne le vide pas à votre place
      const r = await this.req('DELETE', bucket, '');
      if (r.status === 409) throw new Error(T('Ce compartiment n\'est pas vide : supprimez d\'abord son contenu.'));
      if (r.status !== 204 && r.status !== 200) throw this.err(r.status, r.body.toString('utf8'));
      return;
    }
    if (isDir) {
      const all = (await this.listAll(bucket, key + '/', '')).files;
      await this.deleteMany(bucket, all.map((f) => f.key));
    } else await this.req('DELETE', bucket, key, null, [200, 204]);
  }
  async chmod() { throw new Error(T('Les droits d\'accès ne se règlent pas sur un stockage S3.')); }

  async get(remote, local, onProgress, o) {
    o = o || {};
    let start = o.start || 0;
    const { bucket, key } = this.split(remote);
    const r = await this.open('GET', bucket, key, start ? { headers: { range: 'bytes=' + start + '-' } } : null);
    if (r.statusCode === 200 && start) start = 0;
    else if (r.statusCode !== 200 && r.statusCode !== 206) { r.resume(); throw this.err(r.statusCode); }
    await pipe(r, meter(start, onProgress, o.limiter), fs.createWriteStream(local, wopts(start)));
    const lm = Date.parse(r.headers['last-modified'] || '');
    if (!isNaN(lm)) { try { await fsp.utimes(local, new Date(lm), new Date(lm)); } catch (e) {} }
  }
  async put(local, remote, onProgress, o) {
    o = o || {};
    const { bucket, key } = this.split(remote);
    if (!key) throw new Error(T('Ouvrez d\'abord un compartiment : un fichier ne peut pas être déposé à la racine.'));
    const st = await fsp.stat(local);
    if (st.size > MAX_OBJECT) throw new Error(T('Fichier de plus de 5 To : S3 ne l\'accepte pas.'));
    if (st.size > this.mpMin) return this.putParts(local, bucket, key, st, onProgress, o);
    const body = st.size ? fs.createReadStream(local).pipe(meter(0, onProgress, o.limiter)) : Buffer.alloc(0);
    await this.req('PUT', bucket, key, { body, headers: { 'content-length': st.size, 'content-type': 'application/octet-stream' } }, [200]);
  }
  // Envoi en plusieurs parties : parallèle, et repris là où il s'était arrêté après une pause ou une coupure.
  async putParts(local, bucket, key, st, onProgress, o) {
    const id0 = this.hostHeader + '|' + bucket + '|' + key;
    const ps = this.partSize(st.size), n = Math.ceil(st.size / ps);
    let up = UPLOADS.get(id0);
    if (up && (up.size !== st.size || up.mtime !== st.mtimeMs || up.ps !== ps || up.src !== local)) up = null;
    if (up) {
      // parties déjà reçues par le stockage
      const have = new Map();
      let marker = '', okList = true;
      do {
        const q = { uploadId: up.id }; if (marker) q['part-number-marker'] = marker;
        const r = await this.req('GET', bucket, key, { query: q });
        if (r.status !== 200) { okList = false; break; }
        const xml = r.body.toString('utf8');
        for (const b of blocks(xml, 'Part')) have.set(+tag(b, 'PartNumber'), { etag: tag(b, 'ETag'), size: +tag(b, 'Size') });
        marker = tag(xml, 'IsTruncated') === 'true' ? tag(xml, 'NextPartNumberMarker') : '';
      } while (marker);
      // sans liste des parties (stockage qui ne la fournit pas), on se fie à ce que cette session a déjà envoyé
      if (okList) up.have = have;
    }
    if (!up) {
      // un envoi abandonné du même fichier traîne peut-être encore : on le retire pour ne pas payer son stockage
      const old = await this.req('GET', bucket, '', { query: { uploads: '', prefix: key } });
      if (old.status === 200) for (const b of blocks(old.body.toString('utf8'), 'Upload')) { if (tag(b, 'Key') === key) await this.req('DELETE', bucket, key, { query: { uploadId: tag(b, 'UploadId') } }).catch(() => {}); }
      const x = (await this.req('POST', bucket, key, { query: { uploads: '' }, headers: { 'content-type': 'application/octet-stream' } }, [200])).body.toString('utf8');
      up = { id: tag(x, 'UploadId'), size: st.size, mtime: st.mtimeMs, ps, src: local, have: new Map() };
      if (!up.id) throw new Error(T('Le stockage n\'a pas ouvert l\'envoi en plusieurs parties.'));
      UPLOADS.set(id0, up);
    }
    const etags = [], todo = [], flying = new Map();
    let done = 0;
    for (let i = 0; i < n; i++) {
      const len = Math.min(st.size, (i + 1) * ps) - i * ps, h = up.have.get(i + 1);
      if (h && h.size === len && h.etag) { etags[i] = h.etag; done += len; } else todo.push(i);
    }
    const report = () => { let f = 0; flying.forEach((v) => { f += v; }); if (onProgress) onProgress(Math.min(st.size, done + f)); };
    report();
    await pool(todo, PAR, async (i) => {
      const a = i * ps, len = Math.min(st.size, a + ps) - a;
      let lastErr = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        flying.set(i, 0);
        try {
          const body = fs.createReadStream(local, { start: a, end: a + len - 1 }).pipe(meter(0, (b) => { flying.set(i, b); report(); }, o.limiter));
          const r = await this.req('PUT', bucket, key, { query: { partNumber: String(i + 1), uploadId: up.id }, body, headers: { 'content-length': len } }, [200]);
          etags[i] = r.headers.etag; up.have.set(i + 1, { etag: etags[i], size: len }); flying.delete(i); done += len; report();
          return;
        } catch (e) {
          flying.delete(i); lastErr = e;
          if (/Interrompu/.test(e.message) || e.status === 403 || e.status === 404) break; // pause, annulation, ou envoi disparu
        }
      }
      if (lastErr && lastErr.status === 404) UPLOADS.delete(id0);
      throw lastErr;
    });
    try { await this.complete(bucket, key, up.id, etags); }
    catch (e) { UPLOADS.delete(id0); await this.req('DELETE', bucket, key, { query: { uploadId: up.id } }).catch(() => {}); throw e; } // le prochain essai repart de zéro
    UPLOADS.delete(id0);
    if (onProgress) onProgress(st.size);
  }
  async readFile(p) { const { bucket, key } = this.split(p); return (await this.req('GET', bucket, key, null, [200])).body; }
  async writeFile(p, buf) { const { bucket, key } = this.split(p); await this.req('PUT', bucket, key, { body: buf, headers: { 'content-length': buf.length, 'content-type': 'application/octet-stream' } }, [200]); }
}

module.exports = { S3Adapter };
