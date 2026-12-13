'use strict';
/* Prépare dist/en-ligne : tout ce qu'il faut déposer sur https://ebsoft.studio/ftp/ pour publier la version courante.
   Les paquets y sont des liens vers dist (pas de copie de 370 Mo) ; un client FTP envoie le fichier visé. */
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const { version } = require(path.join(root, 'package.json'));
const dist = path.join(root, 'dist'), out = path.join(dist, 'en-ligne');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
fs.cpSync(path.join(root, 'site'), out, { recursive: true });
const missing = [];
for (const suffix of ['mac.dmg', 'installation.exe', 'portable.exe']) {
  const name = 'EBSoftFTP-' + version + '-' + suffix;
  if (fs.existsSync(path.join(dist, name))) fs.linkSync(path.join(dist, name), path.join(out, name));
  else missing.push(name);
}
console.log('dist/en-ligne prêt pour la version ' + version + '.');
if (missing.length) console.log('Paquets absents (lancez npm run release) : ' + missing.join(', '));
console.log('À faire : relire site/notes.txt et site/notes-en.txt, puis envoyer le contenu de dist/en-ligne sur le site.');
