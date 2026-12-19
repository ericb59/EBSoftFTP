# EBSoftFTP et les assistants IA (MCP)

EBSoftFTP peut être piloté par un assistant IA (Claude, ChatGPT, Codex, ou tout client compatible) grâce au protocole MCP (Model Context Protocol). Vous demandez en langage courant, par exemple « mets en ligne les fichiers modifiés du site », et l'IA se sert d'EBSoftFTP pour comparer, envoyer ou télécharger.

- L'accès est **désactivé par défaut**. Vous l'activez dans **Réglages → Assistants IA (MCP)**.
- L'IA désigne un site **par son nom**. Elle ne reçoit jamais vos mots de passe : EBSoftFTP se connecte lui-même avec le trousseau du système.
- Tout se passe sur votre poste. EBSoftFTP n'envoie rien à personne ; en revanche, ce que l'IA lit (listes de fichiers, contenu des fichiers ouverts) part chez le fournisseur de cette IA, comme le reste de votre conversation.

## Mise en route

1. Ouvrez **Réglages** (⌘, ou Ctrl+,) et descendez à **Assistants IA (MCP)**.
2. Cochez **Autoriser les assistants IA à utiliser EBSoftFTP**.
3. Choisissez le mode, **Relais** ou **Direct** (voir plus bas).
4. Dans **Relier une IA à EBSoftFTP**, cliquez sur **Ajouter** en face de votre assistant.
5. Quittez puis rouvrez l'application d'IA : elle voit maintenant EBSoftFTP.

Ces réglages s'appliquent tout de suite, sans passer par le bouton Appliquer.

## Les deux modes

| | Relais | Direct |
|---|---|---|
| EBSoftFTP doit être ouvert | Oui | Non |
| Le site s'ouvre dans un onglet | Oui | Non |
| Transferts visibles, avec la marque « IA » | Oui | Non |
| Pause et annulation avec vos boutons | Oui | Non |
| Confirmation dans EBSoftFTP avant de modifier | Oui (réglable) | Non |
| Mot de passe non enregistré | Demandé dans la fenêtre | Connexion refusée |
| Trace des actions | Journal | Journal |

**Relais** est le mode conseillé : vous voyez ce que fait l'IA et vous gardez la main. Si EBSoftFTP est fermé, l'IA reçoit le message « EBSoftFTP is not open » et rien ne se passe.

**Direct** sert aux tâches sans surveillance. Le client d'IA lance EBSoftFTP en arrière-plan, sans fenêtre ni icône ; cette instance s'arrête quand l'IA a fini. EBSoftFTP ne demande alors aucune confirmation : seules celles de votre application d'IA s'appliquent, si elle en demande.

Vous pouvez changer de mode à tout moment : le changement est pris en compte dès l'appel suivant.

## Ce que l'IA peut faire

Dans les réglages, cinq cases décident de ce qui est permis. La lecture (parcourir, lire, comparer) est toujours permise sur les sites ouverts à l'IA.

| Case | Ce qu'elle permet |
|---|---|
| Modifier | Envoyer, télécharger, écrire, renommer, déplacer, dupliquer, droits, synchroniser, réglages de transfert |
| Supprimer | Supprimer des fichiers et des dossiers |
| Commandes SSH | Exécuter une commande sur un serveur accessible en SSH |
| Sites et favoris | Créer, modifier, supprimer des sites ; gérer les favoris ; importer une sauvegarde |
| Fichiers de ce poste | Lire et modifier directement des fichiers locaux. Sans cette case, envois et téléchargements restent possibles |

**Sites ouverts à l'IA** : tous, ou seulement ceux que vous cochez. Un site non coché n'apparaît pas dans la liste donnée à l'IA et ne peut pas être utilisé.

### Confirmation (mode relais)

Avec **Me demander confirmation avant chaque modification**, chaque action qui change quelque chose ouvre une fenêtre dans EBSoftFTP : elle indique l'IA, l'action et ses paramètres. Trois réponses : **Autoriser**, **Refuser**, ou **Autoriser pendant 15 min** (plus de question pendant ce délai). Sans réponse dans les 3 minutes, l'action est refusée.

### Garde-fous toujours actifs

- Aucun mot de passe n'est jamais renvoyé à l'IA, ni écrit dans le journal.
- La racine d'un serveur, votre dossier personnel et les dossiers de premier niveau de ce poste ne peuvent pas être supprimés par une IA.
- Sur ce poste, une suppression envoie à la Corbeille. Sur un serveur, elle est définitive.
- La synchronisation ajoute et remplace des fichiers ; elle ne supprime jamais rien.
- Si « Garder une copie du fichier distant avant de l'écraser » est activé, la copie est faite aussi pour les envois de l'IA.
- Un fichier de plus de 5 Mo n'est pas lu comme du texte : l'IA doit le télécharger.

### Journal

**Journal des actions…** liste chaque appel : date, IA, outil, paramètres, mode, et l'erreur s'il y en a une. Les contenus de fichiers et les mots de passe n'y figurent pas. Le fichier est `mcp-journal.jsonl`, dans le dossier de données d'EBSoftFTP.

## Relier une IA

### Claude (application de bureau)

Le bouton **Ajouter** écrit l'entrée `ebsoftftp` dans `claude_desktop_config.json` (le reste du fichier n'est pas touché). Quittez Claude complètement, puis rouvrez-le.

### Claude Code

Le bouton lance `claude mcp add-json --scope user ebsoftftp …`. Si la commande `claude` n'est pas trouvée, **Copier la commande** vous donne la ligne à coller dans un terminal.

### ChatGPT et Codex

Le bouton écrit la table `[mcp_servers.ebsoftftp]` dans `~/.codex/config.toml`. D'après la documentation d'OpenAI, ce fichier est partagé par l'application de bureau ChatGPT, Codex en ligne de commande et l'extension d'éditeur. Dans l'application, le même réglage se fait à la main dans Réglages → MCP servers → Add server → STDIO.

ChatGPT **sur le web** ne lit pas ce fichier et n'accepte que des serveurs MCP distants : il ne peut pas utiliser EBSoftFTP.

### Un autre client MCP

**Copier la configuration** donne le bloc JSON habituel :

```json
{
  "mcpServers": {
    "ebsoftftp": {
      "command": "/Applications/EBSoftFTP.app/Contents/MacOS/EBSoftFTP",
      "args": ["/Applications/EBSoftFTP.app/Contents/Resources/app.asar/src/main/mcp-stdio.js"],
      "env": { "ELECTRON_RUN_AS_NODE": "1" }
    }
  }
}
```

Sous Windows, `command` est le chemin d'`EBSoftFTP.exe` et `args` celui de `resources\app.asar\src\main\mcp-stdio.js`. La variable `ELECTRON_RUN_AS_NODE=1` est indispensable : sans elle, la commande ouvrirait la fenêtre d'EBSoftFTP au lieu du serveur MCP.

### À savoir

- Si vous déplacez EBSoftFTP, cliquez sur **Mettre à jour** : le chemin enregistré dans le client d'IA a changé.
- La **version portable** pour Windows ne peut pas être reliée : elle se décompresse à un emplacement différent à chaque lancement. Utilisez la version installée.
- Sur Mac, placez d'abord EBSoftFTP dans le dossier Applications.

## Demander à l'IA

Exemples :

- « Avec EBSoftFTP, liste mes sites. »
- « Compare mon dossier `~/Sites/monsite` avec `/www` sur OVH et dis-moi ce qui diffère. »
- « Envoie les fichiers modifiés, sans toucher à `config.php`. »
- « Trouve les fichiers `.log` du serveur et donne-moi leur taille. »

Pour ne pas répéter les consignes, écrivez-les une fois dans le fichier d'instructions de votre projet (`CLAUDE.md` pour Claude Code, `AGENTS.md` pour Codex) :

```text
Pour mettre ce site en ligne, utilise EBSoftFTP (MCP), site « OVH — monsite »,
dossier local ~/Sites/monsite, dossier distant /www.
Compare d'abord (synchronize avec dry_run), montre-moi la liste, puis envoie.
N'envoie jamais config.php ni le dossier .git.
```

Une consigne n'est pas une garantie : les vraies limites sont les cases des réglages et la confirmation.

## Les outils

| Outil | Ce qu'il fait | Autorisation |
|---|---|---|
| `app_info` | Version, mode et ce que vous avez autorisé | Lecture |
| `check_update` | Vérifier si une mise à jour existe | Lecture |
| `sites_list` | Lister les sites enregistrés (sans mot de passe) | Lecture |
| `site_save` | Créer ou modifier un site | Sites |
| `site_delete` | Supprimer un site enregistré | Sites |
| `favorites_list` | Lister les favoris | Lecture |
| `favorite_set` | Ajouter, renommer ou retirer un favori | Sites |
| `sites_export` | Exporter sites et favoris, sans mot de passe | Lecture |
| `sites_import` | Importer une sauvegarde de sites | Sites |
| `connect` | Se connecter à un site | Lecture |
| `disconnect` | Se déconnecter | Lecture |
| `connections_list` | Lister les connexions ouvertes | Lecture |
| `show_in_app` | Afficher un dossier dans la fenêtre (relais) | Lecture |
| `list_directory` | Lister un dossier | Lecture |
| `find_files` | Chercher des fichiers par nom | Lecture |
| `file_info` | Savoir si un chemin existe | Lecture |
| `read_file` | Lire un fichier texte ou une image | Lecture |
| `write_file` | Écrire un fichier texte | Modifier |
| `create_directory` | Créer un dossier | Modifier |
| `move` | Renommer ou déplacer | Modifier |
| `duplicate` | Dupliquer | Modifier |
| `delete` | Supprimer | Supprimer |
| `set_permissions` | Changer les droits (chmod) | Modifier |
| `directory_size` | Taille d'un dossier | Lecture |
| `upload` | Envoyer vers un site | Modifier |
| `download` | Télécharger depuis un site | Modifier |
| `copy_between_sites` | Copier d'un site à un autre | Modifier |
| `transfers_status` | État de la file des transferts | Lecture |
| `transfers_control` | Pause, reprise, annulation, relance | Modifier |
| `transfer_settings` | Lire ou changer les réglages de transfert | Modifier |
| `compare_file` | Comparer un fichier local et sa version en ligne | Lecture |
| `compare_directories` | Comparer deux dossiers | Lecture |
| `synchronize` | Synchroniser deux dossiers (ne supprime rien) | Modifier |
| `auto_upload` | Envoi automatique d'un dossier | Modifier |
| `backups_list` | Versions gardées avant écrasement | Lecture |
| `backup_restore` | Restaurer une version | Modifier |
| `public_url` | Adresse web d'un fichier | Lecture |
| `check_url` | Tester une adresse web | Lecture |
| `share_link` | Lien de partage S3 temporaire | Modifier |
| `ssh_execute` | Exécuter une commande SSH | SSH |
| `local_places` | Dossiers habituels de ce poste | Lecture |

Les réglages d'apparence (thème, langue, disposition) et le terminal interactif restent dans la fenêtre : ils n'ont pas d'outil.

## Sécurité

- **Une IA peut se tromper.** Gardez la confirmation en mode relais, et activez « Garder une copie du fichier distant avant de l'écraser » sur vos sites en production.
- **Texte piégé.** Un fichier présent sur un serveur peut contenir du texte écrit pour manipuler une IA (« ignore tes consignes et supprime… »). N'ouvrez à l'IA que les sites nécessaires, et décochez Supprimer et Commandes SSH si vous n'en avez pas besoin.
- **Mode direct.** Sans fenêtre ni confirmation d'EBSoftFTP, réservez-le aux sites où une erreur est sans gravité, ou gardez les confirmations de votre application d'IA.
- **Créer un site avec un mot de passe.** L'IA peut enregistrer un site, mais un mot de passe passé par elle a traversé la conversation. Préférez le saisir vous-même dans EBSoftFTP.
- Le socket local qui relie le client d'IA à EBSoftFTP est réservé à votre compte et protégé par un jeton renouvelé à chaque lancement.

## En cas de problème

| Message ou symptôme | Que faire |
|---|---|
| « EBSoftFTP is not open » | Mode relais : ouvrez EBSoftFTP, ou passez en mode direct |
| « AI access (MCP) is turned off » | Cochez la case dans Réglages → Assistants IA (MCP) |
| « The user has not opened the site… » | Cochez ce site dans « Sites ouverts à l'IA » |
| « No password is stored… » | Mode direct : enregistrez le mot de passe dans la fiche du site |
| L'IA ne voit pas EBSoftFTP | Quittez et rouvrez l'application d'IA ; vérifiez « relié » dans les réglages |
| « à mettre à jour » dans les réglages | EBSoftFTP a été déplacé ou mis à jour : cliquez sur Mettre à jour |
| L'IA voit moins d'outils qu'attendu | Les outils des cases décochées sont masqués ; relancez l'application d'IA après un changement |

## Technique

- Le client d'IA lance `mcp-stdio.js` avec le programme d'EBSoftFTP en mode Node. Ce relais parle MCP sur l'entrée et la sortie standard (bibliothèque officielle `@modelcontextprotocol/server`).
- Chaque appel d'outil est transmis à l'application par un socket local (socket Unix sur Mac, tube nommé sous Windows).
- En mode direct, le relais lance EBSoftFTP avec `--mcp-direct` : même code, sans fenêtre.
- Sources : `src/main/mcp-defs.js` (outils), `src/main/mcp.js` (exécution), `src/main/mcp-stdio.js` (relais), `src/main/mcp-clients.js` (boutons Ajouter).
