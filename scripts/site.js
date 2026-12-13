'use strict';
/* Range les paquets de la version courante dans site/telechargements/mac et site/telechargements/windows.
   Le dossier site/ est alors complet : il suffit d'envoyer son contenu sur https://ebsoft.studio/ftp/.
   Les paquets de l'ancienne version y sont remplacés ; sur le site en ligne, c'est vous qui décidez de les garder ou non.
   Ce sont des liens physiques vers dist (pas de seconde copie sur le disque) ; un client FTP les envoie comme des fichiers ordinaires. */
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const { version } = require(path.join(root, 'package.json'));
const dist = path.join(root, 'dist'), dl = path.join(root, 'site', 'telechargements');
fs.rmSync(path.join(dist, 'en-ligne'), { recursive: true, force: true }); // ancien emplacement
const missing = [], done = [];
for (const dir of ['mac', 'windows']) {
  const to = path.join(dl, dir);
  fs.mkdirSync(to, { recursive: true });
  for (const f of fs.readdirSync(to)) if (/^EBSoftFTP-.*\.(dmg|exe)$/.test(f)) fs.rmSync(path.join(to, f));
}
for (const [dir, suffix] of [['mac', 'mac.dmg'], ['windows', 'installation.exe'], ['windows', 'portable.exe']]) {
  const name = 'EBSoftFTP-' + version + '-' + suffix, from = path.join(dist, name), to = path.join(dl, dir, name);
  if (!fs.existsSync(from)) { missing.push(name); continue; }
  try { fs.linkSync(from, to); } catch (e) { fs.copyFileSync(from, to); }
  done.push('telechargements/' + dir + '/' + name);
}
console.log('site/ prêt pour la version ' + version + ' :');
done.forEach((f) => console.log('  ' + f));
if (missing.length) console.log('Paquets absents (lancez npm run release) : ' + missing.join(', '));
console.log('À faire : relire site/notes.txt et site/notes-en.txt, puis envoyer le contenu de site/ sur le site.');
