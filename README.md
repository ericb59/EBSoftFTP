# EBSoftFTP

Client FTP, FTPS, SFTP, SSH, SMB, WebDAV et S3 pour macOS et Windows (Electron).
Deux colonnes, terminal SSH et éditeur intégrés, synchronisation, comparaison de fichiers,
thèmes (dont Ocre), interface en français et en anglais.

Page de présentation et téléchargements : https://ebsoft.studio/ftp/

## Développement

```bash
npm install
npm start
```

## Construire les paquets

| Commande | Résultat dans `dist/` |
|---|---|
| `npm run release` | version suivante : app Mac, `.dmg`, installation et portable Windows |
| `npm run pack` | version suivante : app Mac et `.dmg` |
| `npm run pack:win` | version suivante : paquets Windows |
| `npm run mac` / `npm run dmg` / `npm run win` | reconstruit sans changer de version |
| `npm run site` | prépare `dist/en-ligne/`, le dossier à déposer sur le site |

Le numéro de version est `1.0.<build>` : `scripts/bump.js` l'incrémente et l'écrit dans
`package.json` et `src/build.json`. Les paquets Windows se construisent depuis un Mac.
L'app Mac est signée localement (ad hoc), sans certificat Apple ni notarisation.

## Publier une version

1. `npm run release`
2. Décrire les nouveautés dans `site/notes.txt` (français) et `site/notes-en.txt` (anglais).
3. `npm run site`, puis envoyer le contenu de `dist/en-ligne/` dans `https://ebsoft.studio/ftp/`.

Rien d'autre à modifier : `site/paquets.php` repère la version la plus récente parmi les fichiers
`EBSoftFTP-x.y.z-*` présents. `index.php` (la page) et `maj.php` (réponse au contrôle de mise à jour
de l'application) s'en servent tous les deux. Pour retirer une version, supprimez ses fichiers du site.

L'application interroge `maj.php` au démarrage, sans bloquer, et quand on clique sur le numéro de
version (Réglages, ou en bas de la barre latérale). Elle ne télécharge ni n'installe rien seule :
elle ouvre le paquet dans le navigateur.

## Organisation

- `src/main/` : processus principal (connexions, transferts, S3, fenêtres)
- `src/renderer/` : interface (JavaScript sans cadre applicatif)
- `src/shared/` : traduction (`i18n.js`) et textes anglais (`en.js`)
- `site/` : page de présentation et contrôle de mise à jour (PHP 7.4)
- `scripts/` : numérotation des versions et préparation du site
- `build/` : icônes

## Traduction

Le code est écrit en français. `T('texte')` rend le texte anglais quand la langue est l'anglais ;
la clé du dictionnaire `src/shared/en.js` est le texte français lui-même. Un texte absent du
dictionnaire s'affiche en français. La langue suit celle du système (français, sinon anglais) et
se force dans Réglages → Apparence.

© EBSoft 2026. Tous droits réservés.
