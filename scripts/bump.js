'use strict';
// Numéro de version lié aux builds : 1.0.<numéro de build>.
// Chaque build augmente le numéro de 1, l'écrit dans package.json (version + build.buildVersion)
// et dans src/build.json, que l'application lit pour l'afficher.
// Usage : node scripts/bump.js          → build suivant
//         node scripts/bump.js --keep   → réécrit src/build.json sans changer de numéro
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const pkgFile = path.join(root, 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
const keep = process.argv.includes('--keep');

const parts = String(pkg.version || '1.0.0').split('.').map((n) => parseInt(n, 10) || 0);
if (!keep) parts[2] = (parts[2] || 0) + 1;
const version = parts.slice(0, 3).join('.');

pkg.version = version;
pkg.build = pkg.build || {};
pkg.build.buildVersion = String(parts[2]);
fs.writeFileSync(pkgFile, JSON.stringify(pkg, null, 2) + '\n');

const info = { version, build: parts[2], date: new Date().toISOString() };
fs.writeFileSync(path.join(root, 'src', 'build.json'), JSON.stringify(info, null, 2) + '\n');

// Les anciens installateurs Windows portent l'ancien numéro : on les retire pour qu'il n'en reste qu'un.
const dist = path.join(root, 'dist');
if (!keep && fs.existsSync(dist)) {
  for (const f of fs.readdirSync(dist)) {
    if (/^EBSoftFTP-\d+\.\d+\.\d+-(installation\.exe|portable\.exe|mac\.dmg)(\.blockmap)?$/.test(f) && !f.includes('-' + version + '-')) fs.unlinkSync(path.join(dist, f));
  }
}
console.log('EBSoftFTP ' + version + ' (build ' + parts[2] + ')');
