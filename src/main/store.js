'use strict';
const { T } = require('../shared/i18n');
// Stockage local : sites, préférences, empreintes SSH connues.
// Les mots de passe sont chiffrés par safeStorage (clé gardée dans le Trousseau macOS)
// et ne quittent jamais le processus principal.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

class Store {
  constructor(dir, safeStorage) {
    this.file = path.join(dir, 'config.json');
    this.safe = safeStorage;
    this.data = { sites: [], knownHosts: {}, prefs: {} };
    this.stamp = 0;
    try { fs.mkdirSync(dir, { recursive: true }); } catch (e) {}
    this.reload();
  }

  // Relit le fichier. Une autre instance peut l'avoir modifié : l'accès des IA en mode direct (MCP) travaille sans fenêtre.
  reload() {
    try {
      const loaded = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this.data = Object.assign({ sites: [], knownHosts: {}, prefs: {} }, loaded);
      this.stamp = fs.statSync(this.file).mtimeMs;
    } catch (e) { /* premier lancement */ }
  }
  // Avant de lire ou de modifier : reprend le fichier s'il a changé sur le disque
  sync() {
    try { if (fs.statSync(this.file).mtimeMs !== this.stamp) this.reload(); } catch (e) {}
  }

  save() {
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
    try { this.stamp = fs.statSync(this.file).mtimeMs; } catch (e) {}
  }

  // ---- secrets (API asynchrone de safeStorage : les fonctions synchrones disparaissent avec Electron 46)
  async encrypt(obj) {
    const json = JSON.stringify(obj);
    if (this.safe && await this.safe.isAsyncEncryptionAvailable()) {
      return 'enc:' + (await this.safe.encryptStringAsync(json)).toString('base64');
    }
    throw new Error(T('Chiffrement indisponible : impossible d\'enregistrer le mot de passe.'));
  }

  // site : la fiche dont vient le secret, pour le rechiffrer si le système a changé de clé
  async decrypt(str, site) {
    if (!str) return {};
    try {
      if (str.startsWith('enc:')) {
        const r = await this.safe.decryptStringAsync(Buffer.from(str.slice(4), 'base64'));
        const sec = JSON.parse(r.result);
        if (r.shouldReEncrypt && site && site.secret === str) {
          try { site.secret = await this.encrypt(sec); this.save(); } catch (e) { /* on garde l'ancien chiffrement */ }
        }
        return sec;
      }
    } catch (e) { /* secret illisible */ }
    return {};
  }

  // ---- sites
  async publicSite(s) {
    const { secret, ...rest } = s;
    const sec = await this.decrypt(secret, s);
    return Object.assign({}, rest, { hasPassword: !!sec.password, hasPassphrase: !!sec.passphrase });
  }

  listSites() {
    this.sync();
    return Promise.all(this.data.sites.map((s) => this.publicSite(s)));
  }

  async getSiteFull(id) {
    this.sync();
    const s = this.data.sites.find((x) => x.id === id);
    if (!s) return null;
    const sec = await this.decrypt(s.secret, s);
    const { secret, ...rest } = s;
    return Object.assign({}, rest, { password: sec.password || '', passphrase: sec.passphrase || '' });
  }

  // password / passphrase : undefined = conserver, '' = effacer
  async saveSite(input) {
    this.sync();
    const { password, passphrase, hasPassword, hasPassphrase, ...site } = input;
    const found = site.id ? this.data.sites.find((x) => x.id === site.id) : null;
    const sec = found ? await this.decrypt(found.secret, found) : {};
    if (password !== undefined) sec.password = password;
    if (passphrase !== undefined) sec.passphrase = passphrase;
    if (!site.id) site.id = crypto.randomBytes(8).toString('hex');
    site.secret = (sec.password || sec.passphrase) ? await this.encrypt(sec) : '';
    // relu après les attentes : la fiche a pu être supprimée ou ajoutée entre-temps
    const existing = this.data.sites.find((x) => x.id === site.id);
    if (existing) Object.assign(existing, site);
    else this.data.sites.push(site);
    this.save();
    return this.publicSite(existing || site);
  }

  deleteSite(id) {
    this.sync();
    this.data.sites = this.data.sites.filter((x) => x.id !== id);
    this.save();
  }

  // ---- préférences
  getPref(key) { return this.data.prefs[key]; }
  setPref(key, value) { this.sync(); this.data.prefs[key] = value; this.save(); }

  // ---- empreintes SSH (confiance au premier contact)
  checkHostKey(host, port, fingerprint) {
    this.sync();
    const k = host + T(':') + port;
    const known = this.data.knownHosts[k];
    if (!known) {
      this.data.knownHosts[k] = fingerprint;
      this.save();
      return 'new';
    }
    return known === fingerprint ? 'ok' : 'mismatch';
  }

  forgetHostKey(host, port) {
    delete this.data.knownHosts[host + T(':') + port];
    this.save();
  }
}

module.exports = { Store };
