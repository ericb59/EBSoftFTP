# EBSoftFTP

Client FTP, FTPS, SFTP, SSH, SMB, WebDAV et S3 pour macOS et Windows (Electron).
Deux colonnes, terminal SSH et éditeur intégrés, synchronisation, comparaison de fichiers,
thèmes (dont Ocre), interface en français et en anglais, un serveur dans chaque colonne pour copier
d'un hébergement à un autre.

Gratuit, sans compte, sans publicité ni mesure d'audience. La seule connexion en dehors de vos serveurs
est la recherche de mise à jour, qui transmet le numéro de version et le système (Mac ou Windows).

*Free, open source FTP, FTPS, SFTP, SMB, WebDAV and S3 client for macOS and Windows. English page:
https://ebsoft.studio/ftp/en/*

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
| `npm run site` | range les paquets dans `site/telechargements/` : `site/` est alors prêt à être envoyé |

Le numéro de version est `1.0.<build>` : `scripts/bump.js` l'incrémente et l'écrit dans
`package.json` et `src/build.json`. Les paquets Windows se construisent depuis un Mac.
L'app Mac est signée localement (ad hoc), sans certificat Apple ni notarisation.

## Publier une version

1. `npm run release`
2. Décrire les nouveautés dans `site/notes.txt` (français) et `site/notes-en.txt` (anglais).
3. `npm run site`, puis envoyer le contenu de `site/` dans `https://ebsoft.studio/ftp/`.

Sur le site, les paquets sont rangés ainsi :

```
telechargements/mac/EBSoftFTP-x.y.z-mac.dmg
telechargements/windows/EBSoftFTP-x.y.z-installation.exe
telechargements/windows/EBSoftFTP-x.y.z-portable.exe
```

Rien d'autre à modifier : `site/paquets.php` repère la version la plus récente parmi les fichiers
présents. La page (`page.php`, affichée en français par `index.php` et en anglais par `en/index.php`)
et `maj.php` (réponse au contrôle de mise à jour de l'application) s'en servent. Pour retirer une
version, supprimez ses fichiers du site. Les anciennes versions peuvent rester à côté des nouvelles.

L'application interroge `maj.php` au démarrage, sans bloquer, et quand on clique sur le numéro de
version (Réglages, ou en bas de la barre latérale). Elle ne télécharge ni n'installe rien seule :
elle ouvre le paquet dans le navigateur.

Le lien de don de la page s'active en renseignant la constante `DON` en tête de `site/page.php`.

## Organisation

- `src/main/` : processus principal (connexions, transferts, S3, fenêtres)
- `src/renderer/` : interface (JavaScript sans cadre applicatif)
- `src/shared/` : traduction (`i18n.js`) et textes anglais (`en.js`)
- `site/` : page de présentation en deux langues et contrôle de mise à jour (PHP 7.4)
- `scripts/` : numérotation des versions, préparation du site, dessin du fond Ocre (`fond/`)
- `build/` : icônes

## Traduction

Le code est écrit en français. `T('texte')` rend le texte anglais quand la langue est l'anglais ;
la clé du dictionnaire `src/shared/en.js` est le texte français lui-même. Un texte absent du
dictionnaire s'affiche en français. La langue suit celle du système (français, sinon anglais) et
se force dans Réglages → Apparence.

## Assistants IA (MCP)

EBSoftFTP peut être piloté par Claude, ChatGPT / Codex ou tout client MCP : parcourir les sites, comparer, envoyer, télécharger, synchroniser. L'accès est désactivé par défaut et se règle dans Réglages → Assistants IA (MCP), en mode relais (dans la fenêtre, avec confirmation) ou direct (en arrière-plan). Les mots de passe ne sont jamais transmis à l'IA.

Documentation : [docs/MCP.md](docs/MCP.md) · English: [docs/MCP-en.md](docs/MCP-en.md)

## Licence

MIT, voir [LICENSE](LICENSE). © EBSoft 2026.
