'use strict';
/* Construit le .dmg à partir de dist/mac-arm64/EBSoftFTP.app.
   Le projet est dans un dossier synchronisé par iCloud, qui pose après coup des attributs (com.apple.FinderInfo)
   sur les sous-applications : la signature devient invalide et macOS déclare l'application endommagée.
   On travaille donc sur une copie nettoyée hors d'iCloud, et on vérifie l'application à l'intérieur du .dmg produit. */
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const root = path.join(__dirname, '..');
const { version } = require(path.join(root, 'package.json'));
const app = path.join(root, 'dist', 'mac-arm64', 'EBSoftFTP.app');
const run = (cmd, args, opt) => execFileSync(cmd, args, Object.assign({ stdio: 'inherit', cwd: root }, opt));
const strict = (p) => run('codesign', ['--verify', '--deep', '--strict', p]);

if (!fs.existsSync(app)) { console.error('Application absente : lancez d\'abord npm run mac.'); process.exit(1); }
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'ebsoftftp-dmg-'));
const copy = path.join(work, 'EBSoftFTP.app');
let mount = null;
try {
  run('ditto', ['--noextattr', '--norsrc', app, copy]);
  run('xattr', ['-cr', copy]);
  run('codesign', ['--force', '--deep', '-s', '-', copy]);
  strict(copy);
  run(path.join(root, 'node_modules', '.bin', 'electron-builder'), ['--mac', 'dmg', '--arm64', '--prepackaged', copy]);
  const dmg = path.join(root, 'dist', 'EBSoftFTP-' + version + '-mac.dmg');
  mount = path.join(work, 'volume');
  fs.mkdirSync(mount);
  run('hdiutil', ['attach', '-readonly', '-nobrowse', '-mountpoint', mount, dmg], { stdio: 'ignore' });
  strict(path.join(mount, 'EBSoftFTP.app'));
  console.log('Signature valide dans ' + path.basename(dmg) + '.');
} catch (e) {
  console.error('\nLe .dmg n\'est pas utilisable : ' + (e.message || e));
  process.exitCode = 1;
} finally {
  if (mount) { try { run('hdiutil', ['detach', mount], { stdio: 'ignore' }); } catch (e) {} }
  fs.rmSync(work, { recursive: true, force: true });
}
