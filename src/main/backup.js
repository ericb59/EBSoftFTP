'use strict';
const { T } = require('../shared/i18n');
// Sauvegarde des sites et des favoris dans un fichier, pour passer d'un poste ou d'une version à l'autre.
// Les mots de passe n'y figurent que si l'utilisateur le demande, chiffrés par une phrase secrète qu'il choisit
// (scrypt + AES-256-GCM) : le chiffrement du trousseau est lié au poste et ne se transporte pas.
const crypto = require('crypto');

const FORMAT = 1;
const MAX_SITES = 2000;
const key = (phrase, salt) => crypto.scryptSync(String(phrase), salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });

function seal(obj, phrase) {
  const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(phrase, salt), iv);
  const data = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return { kdf: 'scrypt', cipher: 'aes-256-gcm', salt: salt.toString('base64'), iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64') };
}

function open(box, phrase) {
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', key(phrase, Buffer.from(box.salt, 'base64')), Buffer.from(box.iv, 'base64'));
    d.setAuthTag(Buffer.from(box.tag, 'base64'));
    return JSON.parse(Buffer.concat([d.update(Buffer.from(box.data, 'base64')), d.final()]).toString('utf8'));
  } catch (e) { throw new Error(T('Phrase secrète incorrecte.')); }
}

// sites : fiches complètes (avec password / passphrase en clair si phrase est fournie)
function pack({ version, sites, bookmarks, favNames }, phrase) {
  const secrets = {};
  const clean = sites.map((s) => {
    const { password, passphrase, secret, hasPassword, hasPassphrase, ...rest } = s;
    if (phrase && (password || passphrase)) secrets[s.id] = { password: password || '', passphrase: passphrase || '' };
    return rest;
  });
  const out = { app: 'EBSoftFTP', format: FORMAT, version, date: new Date().toISOString(), sites: clean, bookmarks: bookmarks || {}, favNames: favNames || {} };
  if (phrase) out.secrets = seal(secrets, phrase);
  return out;
}

const plain = (v) => v === null || ['string', 'number', 'boolean'].includes(typeof v);

// Vérifie et nettoie un fichier lu : ne garde que des valeurs simples, jamais de secret du trousseau d'un autre poste.
function check(obj) {
  if (!obj || obj.app !== 'EBSoftFTP' || !Array.isArray(obj.sites)) throw new Error(T('Ce fichier n\'est pas une sauvegarde EBSoftFTP.'));
  if (Number(obj.format) > FORMAT) throw new Error(T('Cette sauvegarde vient d\'une version plus récente d\'EBSoftFTP. Mettez l\'application à jour.'));
  if (obj.sites.length > MAX_SITES) throw new Error(T('Sauvegarde trop volumineuse.'));
  const sites = [];
  for (const s of obj.sites) {
    if (!s || typeof s !== 'object' || typeof s.host !== 'string' || !s.host) continue;
    const site = {};
    for (const k of Object.keys(s)) if (!['secret', 'password', 'passphrase', 'hasPassword', 'hasPassphrase', '__proto__', 'constructor'].includes(k) && plain(s[k])) site[k] = s[k];
    if (site.id !== undefined && !/^[\w-]{1,64}$/.test(String(site.id))) delete site.id;
    sites.push(site);
  }
  const bookmarks = {}, favNames = {};
  const src = obj.bookmarks && typeof obj.bookmarks === 'object' ? obj.bookmarks : {};
  for (const k of Object.keys(src)) if (Array.isArray(src[k])) bookmarks[k] = src[k].filter((p) => typeof p === 'string' && p.length < 4096).slice(0, 500);
  const names = obj.favNames && typeof obj.favNames === 'object' ? obj.favNames : {};
  for (const k of Object.keys(names)) {
    if (!names[k] || typeof names[k] !== 'object') continue;
    favNames[k] = {};
    for (const p of Object.keys(names[k])) if (typeof names[k][p] === 'string') favNames[k][p] = names[k][p].slice(0, 120);
  }
  const box = obj.secrets && typeof obj.secrets === 'object' && typeof obj.secrets.data === 'string' ? obj.secrets : null;
  return { version: String(obj.version || ''), date: String(obj.date || ''), sites, bookmarks, favNames, box };
}

// Fusionne des favoris importés dans ceux du poste, sans doublon
function mergeFavs(mine, theirs) {
  const out = Object.assign({}, mine || {});
  for (const k of Object.keys(theirs || {})) out[k] = Array.from(new Set((out[k] || []).concat(theirs[k])));
  return out;
}
function mergeNames(mine, theirs) {
  const out = Object.assign({}, mine || {});
  for (const k of Object.keys(theirs || {})) out[k] = Object.assign({}, out[k] || {}, theirs[k]);
  return out;
}

module.exports = { pack, check, open, mergeFavs, mergeNames };
