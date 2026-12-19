'use strict';
(function () {
  /* Langue : T('texte français') rend l'anglais si besoin (voir ../shared/i18n.js) */
  const T = window.I18N.T, FR = window.I18N.fr, frs = window.I18N.frs;
  const LOC = FR ? 'fr-FR' : (/^en/i.test(navigator.language) ? navigator.language : 'en-US');
  document.documentElement.lang = FR ? 'fr' : 'en';
  /* ================================================================ outils */
  const call = async (ch, ...a) => {
    const r = await window.api.raw(ch, ...a);
    if (r && r.ok) return r.value;
    const e = new Error((r && r.error) || T('Erreur inconnue')); e.code = r && r.code; throw e;
  };
  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => Array.from((el || document).querySelectorAll(s));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = () => Math.random().toString(36).slice(2, 10);
  const COLORS = ['#6d4aff', '#1f73ff', '#06a7a0', '#1fa85a', '#e58a00', '#f2611d', '#f0445a', '#e63b9c'];
  const PORTS = { s3: 443, ssh: 22, sftp: 22, ftp: 21, ftps: 21, smb: 445, webdavs: 443, webdav: 80 };
  const WEBP = { ftp: 1, ftps: 1, sftp: 1, ssh: 1 }; // protocoles d'hébergement web : « Copier l'adresse web »
  const isSsh = (p) => p === 'sftp' || p === 'ssh';
  const PROTO = { s3: 'S3', ssh: 'SSH', sftp: 'SFTP', ftp: 'FTP', ftps: 'FTPS', smb: 'SMB', local: 'LOCAL', webdavs: 'WebDAV', webdav: 'WebDAV' };

  const pjoin = (a, b) => (a === '/' ? '/' + b : a.replace(/\/+$/, '') + '/' + b);
  const pdir = (p) => { const d = p.replace(/\/+$/, '').replace(/\/[^/]*$/, ''); return d || '/'; };
  const pbase = (p) => p.replace(/\/+$/, '').split('/').pop();

  function fmtSize(n) {
    if (n == null || isNaN(n)) return '';
    if (n < 1000) return n + (FR ? ' o' : ' B');
    const u = FR ? ['Ko', 'Mo', 'Go', 'To'] : ['KB', 'MB', 'GB', 'TB']; let i = -1;
    do { n /= 1000; i++; } while (n >= 1000 && i < u.length - 1);
    return n.toFixed(n < 10 ? 1 : 0).replace('.', FR ? ',' : '.') + ' ' + u[i];
  }
  function fmtDate(ms) {
    if (!ms) return '';
    const d = new Date(ms), now = new Date();
    const hm = String(d.getHours()).padStart(2, '0') + T(':') + String(d.getMinutes()).padStart(2, '0');
    if (d.toDateString() === now.toDateString()) return T('Aujourd\'hui ') + hm;
    const dd = String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + '/' + d.getFullYear();
    return dd + ' ' + hm;
  }
  function fmtMode(e) {
    if (e.mode == null) return '';
    const b = 'rwxrwxrwx'; let s = '';
    for (let i = 0; i < 9; i++) s += (e.mode & (1 << (8 - i))) ? b[i] : '-';
    return s;
  }
  const EXT = {
    code: 'php phtml js mjs ts jsx tsx py rb sh bash zsh pl go rs c h cpp java sql twig vue',
    web: 'html htm xhtml xml svg', style: 'css scss sass less',
    img: 'png jpg jpeg gif webp ico bmp tif tiff avif heic psd ai',
    conf: 'htaccess htpasswd env ini conf cfg json yml yaml toml lock gitignore editorconfig',
    zip: 'zip gz tgz tar rar 7z bz2 xz dmg iso', media: 'mp3 mp4 mov avi mkv wav flac m4a webm ogg',
    doc: 'txt md pdf doc docx xls xlsx csv log rtf odt'
  };
  const FAM = {};
  Object.keys(EXT).forEach((k) => EXT[k].split(' ').forEach((x) => { FAM[x] = k; }));
  const extOf = (name) => { const i = name.lastIndexOf('.'); return i < 0 ? '' : name.slice(i + 1).toLowerCase(); };
  const family = (name) => FAM[extOf(name)] || 'other';
  const TEXT_FAM = { code: 1, web: 1, style: 1, conf: 1 };
  const isText = (e) => TEXT_FAM[family(e.name)] || /^(txt|md|csv|log|tpl|htm|map|types|svg)$/.test(extOf(e.name)) || (e.name.indexOf('.') <= 0 && e.size < 512 * 1024);
  const initials = (s) => { const w = String(s || T('?')).trim().split(/[^\p{L}\p{N}]+/u).filter(Boolean); return ((w[0] || T('?'))[0] + (w[1] ? w[1][0] : (w[0] || '')[1] || '')).toUpperCase(); };

  /* ================================================================== état */
  const S = {
    info: { home: '/' }, sites: [], tabs: [], active: null,
    layout: 'dual', split: 1, theme: 'auto', hidden: true,
    dock: { open: false, tab: 'xfer', h: 230 },
    xfer: { jobs: [], counts: {}, paused: false, bytesTotal: 0, bytesDone: 0, speed: 0 },
    logs: [], bookmarks: {}, favNames: {}, lastLocal: '', drag: null, xcfg: { maxConn: 3, limitUp: 0, limitDown: 0 }, extEditor: ''
  };
  // Affichage des chemins locaux et des raccourcis selon la plateforme (Windows : C:\dossier, Ctrl+…)
  const disp = (p) => (S.info.win ? String(p || '').replace(/^\/([A-Za-z]:)/, '$1').replace(/\//g, '\\') : p);
  const undisp = (v) => { if (!S.info.win) return v; const q = String(v).replace(/\\/g, '/'); return /^[A-Za-z]:/.test(q) ? '/' + q.replace(/\/+$/, '') : q; };
  const kb = (h) => (S.info.win ? h.replace(/⇧⌘\./g, T('Ctrl+Maj+.')).replace(/⌘⌫/g, T('Suppr')).replace(/⌘/g, 'Ctrl+').replace(/⌫/g, T('Retour')) : h);
  const mod = (e) => (S.info.win ? e.ctrlKey : e.metaKey);
  // Onglet « copie locale » : la colonne de droite est elle aussi sur ce poste
  const twin = (t) => !!(t && t.session && t.session.protocol === 'local');
  const isLoc = (pane) => (pane.side === 'local' && !pane.tab.left) || twin(pane.tab);
  // Colonne de gauche : ce poste, ou un second serveur (t.left) pour copier de serveur à serveur
  const onDisk = (pane) => pane.side === 'local' && !pane.tab.left;
  const srv = (pane) => (pane.side === 'remote' ? pane.tab : pane.tab.left);
  const HERE = () => (S.info.win ? T('Ce PC') : T('Ce Mac'));
  const tab = () => S.tabs.find((t) => t.id === S.active) || null;
  const focusPane = () => { const t = tab(); return t && t.session ? t[t.focus] : null; };
  const savePref = (k, v) => call('prefs:set', k, v).catch(() => {});

  function mkPane(t, side, sid, path) {
    return { tab: t, side, sid, path, entries: [], vis: [], sel: new Set(), anchor: null, sort: { key: 'name', dir: 1 }, view: 'list', filter: '', loading: false, error: null, editPath: false, seq: 0, scroll: 0 };
  }

  /* ================================================================ toasts */
  function toast(text, kind, action) {
    const el = document.createElement('div');
    el.className = 'toast ' + (kind || '');
    el.innerHTML = icon(kind === 'error' ? 'alert' : kind === 'ok' ? 'check' : 'bolt', 16) + '<div>' + esc(text) + '</div>';
    if (action) {
      const b = document.createElement('button'); b.className = 'btn sm'; b.textContent = action.label;
      b.onclick = () => { el.remove(); action.fn(); }; el.appendChild(b);
    }
    // En bas, au-dessus du panneau des transferts : en haut, les messages cachaient les boutons des colonnes
    const box = $('#toasts'), dk = $('#dock');
    box.style.bottom = (dk && dk.offsetParent ? Math.max(18, innerHeight - dk.getBoundingClientRect().top + 12) : 18) + 'px';
    el.addEventListener('click', (ev) => { if (!ev.target.closest('button')) el.remove(); }); // un clic ferme le message
    box.appendChild(el);
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 300); }, kind === 'error' ? 7000 : action ? 9000 : 3200);
  }
  const fail = (e) => {
    if (e && e.code === 'PERM' && S.info && !S.info.win) return toast(e.message, 'error', { label: T('Autoriser…'), fn: () => permsHelp() });
    toast((e && e.message) || String(e), 'error');
  };
  // Autorisations macOS : l'application ouvre la bonne page, l'utilisateur coche lui-même
  function aboutModal() {
    const K = (s) => '<kbd>' + esc(kb(s)) + '</kbd>';
    const help = [
      [T('Créer un site'), T('Bouton « Nouveau site » : protocole (SFTP, SSH, FTP, FTPS, SMB, WebDAV, S3), hôte, identifiant, mot de passe. Le mot de passe est chiffré dans le trousseau du système.')],
      [T('Stockage S3'), T('Amazon S3, OVH Object Storage, Scaleway, Wasabi, Backblaze B2, MinIO… Indiquez le point d\'accès, la clé d\'accès, la clé secrète et la région, fournis par votre hébergeur. Compartiment vide = la liste de tous vos compartiments, où « Nouveau dossier » en crée un. Les gros fichiers partent en plusieurs parties, en parallèle, et un envoi interrompu reprend là où il s\'était arrêté tant que l\'application reste ouverte. Clic droit sur un fichier, « Lien de partage temporaire (S3)… » : un lien de téléchargement privé, valable de 1 heure à 7 jours, sans compte ni logiciel pour le destinataire. Pas de terminal ni de droits d\'accès sur ce type de stockage.')],
      [T('Adresse web d\'un fichier'), T('FTP, FTPS, SFTP : indiquez dans la fiche du site son adresse web (https://www.monsite.fr) et son dossier racine (/www chez OVH). Clic droit sur un fichier du site, « Copier l\'adresse web publique » : son lien permanent, vérifié au passage. Un stockage S3 propose à la place un lien de partage temporaire : le menu n\'affiche que celui qui correspond à la connexion.')],
      [T('Se connecter sans enregistrer'), T('« Connexion rapide » ') + K('⌘K') + T(' : saisissez une adresse du type sftp://moi@serveur.fr.')],
      [T('Transférer'), T('Glissez d\'une colonne à l\'autre, ou utilisez les flèches centrales. Vous pouvez aussi glisser depuis le Finder vers le serveur, et du serveur vers une fenêtre du Finder ou le Bureau.')],
      [T('Synchroniser'), T('Bouton « Synchro » au centre : compare les deux dossiers et propose ce qu\'il faut envoyer ou télécharger.')],
      [T('Envoi automatique'), T('Bouton « Auto » au centre : chaque fichier local enregistré est aussitôt envoyé sur le serveur.')],
      [T('Éditer un fichier'), T('Double-clic ou ') + K('⌘E') + T(' : éditeur intégré, l\'enregistrement renvoie le fichier sur le serveur. « Ouvrir dans… » utilise votre éditeur habituel.')],
      [T('Aperçu, renommer, supprimer'), K(T('Espace')) + T(' aperçu rapide · ') + K('F2') + T(' renommer · ') + K('⌘⌫') + T(' supprimer · ') + K('⌘D') + T(' dupliquer. Clic droit pour le menu complet (droits d\'accès, copie vers un autre serveur…).')],
      [T('Copie locale'), K('⌘L') + T(' : deux colonnes sur ce poste, pour copier entre disques, clés USB, partages réseau et dossiers cloud.')],
      ['Terminal', T('Onglet « Terminal » en bas : session SSH dans le dossier affiché (sites SFTP).')],
      [T('Favoris et emplacements'), T('Étoile : mémoriser le dossier affiché. Épingle : Bureau, Documents, disques, stockages cloud et favoris.')],
      [T('Affichage'), K('⌘B') + T(' masquer la barre latérale · ') + K('⌘1') + K('⌘2') + K('⌘3') + T(' disposition · ') + K('⌘,') + T(' réglages (thème, style, taille du texte, transferts).')]
    ];
    const layer = pushLayer(T('<div class="modal about"><div class="modal-head"><h2>À propos et aide</h2><button class="ib" data-x>') + icon('x') + '</button></div><div class="modal-body">' +
      '<div class="about-top"><span class="mark">' + icon('swap', 26) + '</span><div><div class="about-name"><b>EBSoft</b><i>FTP</i></div>' +
      '<div class="about-ver">' + esc(verLong().replace('EBSoftFTP ', 'Version ')) + '</div>' +
      T('<div class="about-sub">Client FTP, FTPS, SFTP, SSH, SMB, WebDAV et S3 pour macOS et Windows.</div></div></div>') +
      T('<div class="set-h">Aide rapide</div><dl class="help">') + help.map((x) => '<dt>' + esc(x[0]) + '</dt><dd>' + x[1] + '</dd>').join('') + '</dl>' +
      T('</div><div class="modal-foot"><small class="copy">© EBSoft 2026. Tous droits réservés.</small><span class="sp"></span><button class="btn" data-x>Fermer</button></div></div>'), () => popLayer(layer));
    layer.addEventListener('click', (e) => { if (e.target.closest('[data-x]')) popLayer(layer); });
  }
  function permsHelp() {
    const layer = pushLayer(T('<div class="modal small"><div class="modal-head"><h2>Autoriser l\'accès aux fichiers</h2></div><div class="modal-body">') +
      T('<p>macOS protège le Bureau, Documents, Téléchargements, iCloud Drive et les disques externes : chaque application doit y être autorisée. Deux façons de faire, la première suffit en général.</p>') +
      T('<div class="perm-steps"><div><b>1. Accès complet au disque</b><small>Activez EBSoftFTP dans la liste (bouton + si elle n\'y figure pas), puis relancez l\'application.</small><button class="btn primary" data-p="disk">Ouvrir « Accès complet au disque »</button></div>') +
      T('<div><b>2. Ou dossier par dossier</b><small>Sous EBSoftFTP, activez Bureau, Documents, Téléchargements, Volumes amovibles, Volumes réseau.</small><button class="btn" data-p="files">Ouvrir « Fichiers et dossiers »</button></div>') +
      T('<div><b>Serveurs du réseau local (NAS, TrueNAS)</b><small>Si un serveur local reste injoignable, activez EBSoftFTP ici.</small><button class="btn" data-p="net">Ouvrir « Réseau local »</button></div></div>') +
      T('</div><div class="modal-foot"><span class="sp"></span><button class="btn" data-x>Fermer</button></div></div>'), () => popLayer(layer));
    layer.addEventListener('click', (e) => { const b = e.target.closest('[data-p]'); if (b) return call('sys:privacy', b.dataset.p).catch(fail); if (e.target.closest('[data-x]')) popLayer(layer); });
  }

  /* ================================================== modales (empilables) */
  function pushLayer(html, onEsc) {
    const layer = document.createElement('div');
    layer.className = 'layer'; layer.innerHTML = html; layer.onEsc = onEsc;
    $('#overlay').appendChild(layer); $('#overlay').classList.add('show');
    return layer;
  }
  function popLayer(layer) {
    if (layer && layer.parentNode) layer.remove();
    if (!$('#overlay').children.length) $('#overlay').classList.remove('show');
  }
  const topLayer = () => $('#overlay').lastElementChild;

  // Boîte de confirmation : renvoie 'ok', 'alt' ou null.
  function confirmBox(o) {
    return new Promise((resolve) => {
      const done = (v) => { popLayer(layer); resolve(v); };
      const layer = pushLayer(
        '<div class="modal small"><div class="modal-head"><h2>' + esc(o.title) + '</h2></div>' +
        '<div class="modal-body"><p>' + esc(o.text || '') + '</p></div>' +
        '<div class="modal-foot">' + (o.alt ? '<button class="btn ghost" data-v="alt">' + esc(o.alt) + '</button>' : '') + '<span class="sp"></span>' +
        T('<button class="btn" data-v="">Annuler</button><button class="btn ') + (o.danger ? 'danger' : 'primary') + '" data-v="ok">' + esc(o.ok || 'OK') + '</button></div></div>',
        () => done(null));
      layer.addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b) done(b.dataset.v || null); });
      layer.addEventListener('keydown', (e) => { if (e.key === 'Enter') done('ok'); });
      const okb = $('[data-v="ok"]', layer); okb.tabIndex = 0; okb.focus();
    });
  }
  function promptBox(o) {
    return new Promise((resolve) => {
      const done = (v) => { popLayer(layer); resolve(v); };
      const layer = pushLayer(
        '<div class="modal small"><div class="modal-head"><h2>' + esc(o.title) + '</h2></div>' +
        '<div class="modal-body"><div class="field"><label>' + esc(o.label || '') + '</label>' +
        '<input class="in' + (o.mono ? ' mono' : '') + '" type="' + (o.password ? 'password' : 'text') + '" value="' + esc(o.value || '') + '"></div></div>' +
        T('<div class="modal-foot"><span class="sp"></span><button class="btn" data-v="0">Annuler</button><button class="btn primary" data-v="1">') + esc(o.ok || 'OK') + '</button></div></div>',
        () => done(null));
      const inp = $('input', layer);
      layer.addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b) done(b.dataset.v === '1' ? inp.value : null); });
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') done(inp.value); });
      inp.focus();
      const dot = (o.value || '').lastIndexOf('.');
      if (o.value && dot > 0 && !o.password) inp.setSelectionRange(0, dot); else inp.select();
    });
  }

  /* ======================================================= menu contextuel */
  function showMenu(x, y, items) {
    const m = $('#menu');
    m.innerHTML = items.map((it, i) => {
      if (it === '-') return '<div class="msep"></div>';
      if (it.head) return '<div class="mhead">' + esc(it.head) + '</div>';
      return '<div class="mi' + (it.danger ? ' danger' : '') + (it.off ? ' off' : '') + '" data-i="' + i + '">' + icon(it.icon || 'chev', 16) + '<span>' + esc(it.label) + '</span>' + (it.kbd ? '<kbd>' + esc(kb(it.kbd)) + '</kbd>' : '') + '</div>';
    }).join('');
    // Un menu plus haut que la fenêtre est borné à sa hauteur et défile
    m.style.maxHeight = Math.max(120, innerHeight - 16) + 'px'; m.scrollTop = 0;
    m.classList.add('show');
    // offsetWidth / offsetHeight : la taille réelle, sans l'effet d'échelle de l'animation d'ouverture
    m.style.left = Math.max(6, Math.min(x, innerWidth - m.offsetWidth - 8)) + 'px';
    m.style.top = Math.max(6, Math.min(y, innerHeight - m.offsetHeight - 8)) + 'px';
    m.onclick = (e) => { const el = e.target.closest('.mi'); if (!el) return; hideMenu(); const it = items[+el.dataset.i]; if (it && it.fn) it.fn(); };
  }
  function hideMenu() { $('#menu').classList.remove('show'); }
  document.addEventListener('mousedown', (e) => { if (!e.target.closest('#menu')) hideMenu(); }, true);
  window.addEventListener('blur', hideMenu);

  /* ================================================================= thème */
  let sysDark = false;
  const SKINS = [['ocre', T('Ocre')], ['aurore', T('Aurore')], ['graphite', 'Graphite'], ['ocean', T('Océan')], ['sable', T('Sable')], ['foret', T('Forêt')], ['contraste', T('Contraste élevé')]];
  const ZOOMS = [[0.9, T('Petite')], [1, T('Normale')], [1.1, T('Grande')], [1.25, T('Très grande')]];
  function applyTheme() {
    const dark = S.skin === 'ocre' || S.theme === 'dark' || (S.theme === 'auto' && sysDark); // Ocre est toujours sombre
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    document.documentElement.dataset.skin = S.skin || 'aurore';
    document.documentElement.dataset.bg = S.bg || 'waves';
    S.tabs.forEach((t) => { if (t.term) t.term.x.options.theme = termTheme(); });
  }
  function termTheme() {
    const dark = document.documentElement.dataset.theme === 'dark';
    const accent = (tab() && tab().color) || COLORS[0];
    if (document.documentElement.dataset.skin === 'ocre') return { background: '#1c0d09', foreground: '#fbe9de', cursor: accent, selectionBackground: 'rgba(232,116,74,.35)', black: '#2e1710', brightBlack: '#8a6152', red: '#f0514e', green: '#86d0aa', yellow: '#f0b45a', blue: '#8fb8e8', magenta: '#e39ab8', cyan: '#7cc3a4', white: '#fbe9de', brightWhite: '#ffffff' };
    return dark
      ? { background: '#1d1d27', foreground: '#e8e7f0', cursor: accent, selectionBackground: 'rgba(150,140,255,.35)', black: '#2a2a36', brightBlack: '#6c6a80', red: '#ff6b81', green: '#5fe0a0', yellow: '#f5c66b', blue: '#6cb6ff', magenta: '#c79bff', cyan: '#4fd6cf', white: '#e8e7f0', brightWhite: '#ffffff' }
      : { background: '#f5f4f9', foreground: '#1b1a24', cursor: accent, selectionBackground: 'rgba(109,74,255,.22)', black: '#1b1a24', brightBlack: '#77758a', red: '#d32f4b', green: '#178a55', yellow: '#a86a00', blue: '#1560d4', magenta: '#7a3fe0', cyan: '#0b8580', white: '#5d5b6e', brightWhite: '#2a2936' };
  }
  function applyAccent() {
    const t = tab();
    document.documentElement.style.setProperty('--accent', t ? t.color : (S.accent || (S.skin === 'ocre' ? '#e8744a' : COLORS[0])));
  }
  const verLong = () => 'EBSoftFTP ' + (S.info.version || T('?')) + (S.info.buildDate ? ' — build ' + S.info.build + T(' du ') + new Date(S.info.buildDate).toLocaleString(LOC, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
  function cycleTheme() {
    S.theme = S.theme === 'auto' ? 'light' : S.theme === 'light' ? 'dark' : 'auto';
    call('theme:set', S.theme).then(() => { applyTheme(); renderSidebar(); });
  }

  /* =============================================================== sidebar */
  function renderSidebar() {
    const groups = {};
    S.sites.forEach((s) => { const g = s.group || ''; (groups[g] = groups[g] || []).push(s); });
    const names = Object.keys(groups).sort((a, b) => (a === '' ? -1 : b === '' ? 1 : a.localeCompare(b)));
    let list = '';
    names.forEach((g) => {
      list += '<div class="side-title">' + esc(g || T('Mes sites')) + '</div>';
      groups[g].sort((a, b) => a.name.localeCompare(b.name)).forEach((s) => {
        const open = S.tabs.some((t) => t.site && t.site.id === s.id);
        list += '<div class="site' + (open ? ' open' : '') + '" style="--c:' + esc(s.color || COLORS[0]) + '" data-site="' + s.id + '">' +
          '<div class="badge" style="--c:' + esc(s.color || COLORS[0]) + '">' + esc(initials(s.name)) + '</div>' +
          '<div class="site-meta"><div class="site-name">' + esc(s.name) + '</div><div class="site-sub">' + PROTO[s.protocol] + ' · ' + esc(s.host) + '</div></div>' +
          (open ? '<span class="live"></span>' : '') +
          '<button class="ib" data-edit="' + s.id + T('" title="Modifier">') + icon('edit', 15) + '</button></div>';
      });
    });
    if (!S.sites.length) list = T('<div class="side-title">Mes sites</div><div class="side-empty">Aucun site enregistré. Ajoutez votre hébergement OVH, votre TrueNAS ou un poste du réseau.</div>');
    const th = { auto: ['auto', T('Thème : automatique')], light: ['sun', T('Thème : clair')], dark: ['moon', T('Thème : sombre')] }[S.theme];
    $('#sidebar').innerHTML = kb(
      '<div class="brand"><span class="mark">' + icon('swap', 14) + '</span><span><b>EBSoft</b><i>FTP</i></span></div>' +
      '<button class="quick-btn" data-do="new-site">' + icon('plus', 17) + T('<span>Nouveau site</span><kbd>⌘N</kbd></button>') +
      T('<button class="local-btn" data-do="local-copy" title="Deux colonnes sur ce poste : disques, clés USB, partages réseau">') + icon('laptop', 16) + T('<span>Copie locale</span><kbd>⌘L</kbd></button>') +
      '<div class="side-scroll">' + list + '</div>' +
      T('<button class="btn side-quick" data-do="quick" title="Se connecter sans enregistrer de site">') + icon('bolt', 16) + T('<span>Connexion rapide</span><kbd>⌘K</kbd></button>') +
      T('<div class="side-foot"><button class="ib" data-do="about" title="À propos et aide">') + icon('info', 17) + '</button><button class="ver" data-do="update" title="' + esc(verLong()) + '">v' + esc(S.info.version || T('?')) + '</button><span class="sp"></span>' +
      T('<button class="ib" data-do="stats" title="Statistiques">') + icon('chart', 17) + '</button>' +
      T('<button class="ib" data-do="settings" title="Réglages (⌘,)">') + icon('gear', 17) + '</button>' +
      '<button class="ib" data-do="theme" title="' + th[1] + '">' + icon(th[0], 17) + '</button></div>');
  }
  $('#sidebar').addEventListener('click', (e) => {
    const ed = e.target.closest('[data-edit]');
    if (ed) return siteEditor(S.sites.find((s) => s.id === ed.dataset.edit));
    const d = e.target.closest('[data-do]');
    if (d) return doCmd(d.dataset.do);
    const s = e.target.closest('[data-site]');
    if (s) {
      const site = S.sites.find((x) => x.id === s.dataset.site);
      const open = S.tabs.find((t) => t.site && t.site.id === site.id);
      if (open) activate(open.id); else connectSite(site);
    }
  });
  $('#sidebar').addEventListener('contextmenu', (e) => {
    const s = e.target.closest('[data-site]'); if (!s) return;
    e.preventDefault();
    const site = S.sites.find((x) => x.id === s.dataset.site);
    const favs = S.bookmarks[site.id] || [];
    showMenu(e.clientX, e.clientY, [
      ...(favs.length ? [{ head: T('Favoris') }, ...favs.map((f) => ({ label: favName(site.id, f) || f, icon: 'star', fn: () => openFav(site, f) })), '-'] : []),
      { label: T('Connecter dans un nouvel onglet'), icon: 'plug', fn: () => connectSite(site) },
      { label: T('Modifier…'), icon: 'edit', fn: () => siteEditor(site) },
      { label: T('Dupliquer'), icon: 'copy', fn: () => { const c = Object.assign({}, site, { id: undefined, name: site.name + T(' (copie)') }); delete c.id; siteEditor(c); } },
      '-',
      { label: T('Supprimer'), icon: 'trash', danger: true, fn: () => removeSite(site) }
    ]);
  });

  /* ================================================================ topbar */
  function renderTopbar() {
    const t = tab();
    let h = '<button class="ib side-toggle" data-do="toggle-side" title="' + (S.sideHidden ? T('Afficher') : T('Masquer')) + ' la barre latérale (⌘B)">' + icon('sidebar', 17) + '</button><div class="tabs">';
    S.tabs.forEach((x) => {
      h += '<div class="tab' + (x.id === S.active ? ' on' : '') + '" style="--c:' + x.color + '" data-tab="' + x.id + '"><span class="dot"></span><span class="tl">' + esc(x.label) + '</span><span class="tx" data-close="' + x.id + '">' + icon('x', 13) + '</span></div>';
    });
    h += '</div>';
    if (S.tabs.length) h += T('<button class="tab-add" data-do="home" title="Nouvelle connexion">') + icon('plus', 17) + '</button>';
    h += '<div class="drag-fill"></div>';
    if (t && t.session) {
      h += '<div class="seg">' + [['dual', T('Deux colonnes (⌘1)')], ['stack', T('Deux rangées (⌘2)')], ['remote', T('Serveur seul (⌘3)')]].map((l) =>
        '<button class="' + (S.layout === l[0] ? 'on' : '') + '" data-do="layout-' + l[0] + '" title="' + l[1] + '">' + icon(l[0] === 'remote' ? 'single' : l[0], 16) + '</button>').join('') + '</div>' +
        '<button class="ib' + (S.swap ? ' on' : '') + '" data-do="swap" title="' + T('Inverser les deux colonnes') + '">' + icon('swap', 16) + '</button>';
    }
    $('#topbar').innerHTML = kb(h);
  }
  $('#topbar').addEventListener('click', (e) => {
    const c = e.target.closest('[data-close]'); if (c) return closeTab(c.dataset.close);
    const t = e.target.closest('[data-tab]'); if (t) return activate(t.dataset.tab);
    const d = e.target.closest('[data-do]'); if (d) doCmd(d.dataset.do);
  });

  const tabDropTarget = (e) => {
    const el = e.target.closest('[data-tab]'); if (!el || !S.drag || S.drag.side !== 'remote') return null;
    const dt = S.tabs.find((x) => x.id === el.dataset.tab);
    return dt && dt.session && dt.id !== S.active && !twin(dt) && !twin(tab()) ? { el, dt } : null;
  };
  $('#topbar').addEventListener('dragover', (e) => { const d = tabDropTarget(e); $$('.tab.over').forEach((x) => x.classList.remove('over')); if (!d) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; d.el.classList.add('over'); });
  $('#topbar').addEventListener('dragleave', () => $$('.tab.over').forEach((x) => x.classList.remove('over')));
  $('#topbar').addEventListener('drop', (e) => { const d = tabDropTarget(e); $$('.tab.over').forEach((x) => x.classList.remove('over')); if (!d) return; e.preventDefault(); serverCopy(tab(), S.drag.ents, d.dt); S.drag = null; });

  function activate(id) {
    S.active = id; applyAccent(); applyTheme();
    renderTopbar(); renderMain(); renderSidebar(); showTerm(); renderDockHead();
  }

  async function closeTab(id) {
    const i = S.tabs.findIndex((t) => t.id === id); if (i < 0) return;
    const t = S.tabs[i];
    t.dead = true;
    if (t.term) { try { t.term.x.dispose(); } catch (e) {} t.term = null; }
    if (t.session) call('session:close', t.session.id).catch(() => {});
    if (t.left) call('session:close', t.left.session.id).catch(() => {});
    S.tabs.splice(i, 1);
    if (S.active === id) S.active = (S.tabs[i] || S.tabs[i - 1] || { id: null }).id;
    activate(S.active);
  }

  /* ============================================================= connexion */
  const needsPassword = (s) => (isSsh(s.protocol) ? (s.auth || 'password') === 'password' : (s.protocol !== 'smb' || !!s.user));

  // Favori choisi depuis la liste des sites : dans l'onglet déjà ouvert s'il y en a un, sinon connexion puis ouverture
  function openFav(site, path) {
    const open = S.tabs.find((t) => t.site && t.site.id === site.id && t.session && t.remote);
    if (!open) return connectSite(site, path);
    activate(open.id);
    return load(open.remote, path);
  }
  async function connectSite(site, path) {
    let password;
    if (needsPassword(site) && !site.hasPassword) {
      password = await promptBox({ title: T('Mot de passe'), label: (site.user || '') + '@' + site.host, password: true, ok: T('Connecter') });
      if (password === null) return;
    }
    return openSession({ siteId: site.id, password }, site, path);
  }

  /* Second serveur dans la colonne de gauche. Les copies entre les deux colonnes transitent par ce poste. */
  async function linkLeft(t, site) {
    let password;
    if (needsPassword(site) && !site.hasPassword) {
      password = await promptBox({ title: T('Mot de passe'), label: (site.user || '') + '@' + site.host, password: true, ok: T('Connecter') });
      if (password === null) return;
    }
    try {
      const s = await call('session:open', { siteId: site.id, password });
      if (t.dead || !t.session) { call('session:close', s.id).catch(() => {}); return; }
      if (t.watch) { await call('watch:stop', t.watch.id).catch(() => {}); t.watch = null; }
      if (t.left) call('session:close', t.left.session.id).catch(() => {}); else t.diskPath = t.local.path;
      t.left = { session: s, label: site.name || site.host, site, host: site.host };
      Object.assign(t.local, { sid: s.id, path: s.start, entries: [], vis: [], filter: '', scroll: 0, error: null, anchor: null }); t.local.sel.clear();
      if (t === tab()) renderMain();
      load(t.local);
    } catch (e) {
      if (e.code === 'HOSTKEY') {
        const r = await confirmBox({ title: T('Empreinte SSH modifiée'), text: e.message, ok: T('Oublier et reconnecter'), danger: true });
        if (r === 'ok') { await call('sites:forgetHost', site.host, site.port || 22); return linkLeft(t, site); }
      } else fail(e);
    }
  }
  function unlinkLeft(t) {
    if (!t.left) return;
    call('session:close', t.left.session.id).catch(() => {});
    t.left = null;
    Object.assign(t.local, { sid: 'local', path: t.diskPath || S.lastLocal || S.info.home, entries: [], vis: [], filter: '', scroll: 0, error: null, anchor: null }); t.local.sel.clear();
    if (t === tab()) renderMain();
    load(t.local);
  }


  // path : dossier distant à ouvrir à la place du dossier de départ
  async function openSession(payload, site, path) {
    const t = { id: uid(), label: site.name || site.host, color: site.color || COLORS[0], site: site.id ? site : null, host: site.host, focus: 'remote', session: null, term: null };
    S.tabs.push(t); activate(t.id);
    try {
      const s = await call('session:open', payload);
      if (t.dead) { call('session:close', s.id); return; }
      t.session = s;
      t.local = mkPane(t, 'local', 'local', s.localPath || S.lastLocal || S.info.home);
      t.remote = mkPane(t, 'remote', s.id, twin(t) ? (S.lastLocal2 || vols()) : (path || s.start));
      activate(t.id);
      load(t.remote).then(() => { if (twin(t) && t.remote.error) { t.remote.error = null; load(t.remote, s.home); }
        // favori supprimé ou devenu inaccessible : on reste connecté, dans le dossier de départ
        else if (path && t.remote.error) { toast(T('Favori inaccessible : ') + path, 'error'); t.remote.error = null; load(t.remote, s.start); } });
      load(t.local).then(() => { if (t.local.error) { t.local.error = null; load(t.local, S.info.home); } });
      if (s.protocol === 'ssh') { S.dock.full = true; openTermAt(t, path || s.start); }
      if (!t.site && !twin(t)) toast(T('Connecté à ') + t.label, 'ok', { label: T('Enregistrer ce site'), fn: () => siteEditor(Object.assign({ name: site.host }, site, { password: undefined })) });
    } catch (e) {
      S.connErr = (e && e.message) || ''; // rapporté à l'IA qui a demandé la connexion (MCP)
      const i = S.tabs.indexOf(t); if (i >= 0) S.tabs.splice(i, 1);
      if (S.active === t.id) S.active = (S.tabs[S.tabs.length - 1] || { id: null }).id;
      activate(S.active);
      if (e.code === 'HOSTKEY') {
        const r = await confirmBox({ title: T('Empreinte SSH modifiée'), text: e.message, ok: T('Oublier et reconnecter'), danger: true });
        if (r === 'ok') { await call('sites:forgetHost', site.host, site.port || 22); return openSession(payload, site, path); }
      } else fail(e);
    }
  }

  const vols = () => (S.info.win ? '/' : '/Volumes');
  function openLocal() {
    const ex = S.tabs.find(twin); if (ex) return activate(ex.id);
    return openSession({ local: true }, { name: T('Copie locale'), host: 'local', color: '#64748b' });
  }

  function parseQuick(str) {
    const m = /^(?:(s3|sftp|ftps|ftp|smb|ssh|webdavs|webdav|davs|dav|https|http):\/\/)?(?:([^@:/]+)(?::([^@]*))?@)?([^:/\s]+)(?::(\d+))?(\/.*)?$/i.exec(String(str).trim());
    if (!m) return null;
    let protocol = (m[1] || 'sftp').toLowerCase();
    if (protocol === 'davs' || protocol === 'https') protocol = 'webdavs'; else if (protocol === 'dav' || protocol === 'http') protocol = 'webdav';
    const cfg = { protocol, user: m[2] ? decodeURIComponent(m[2]) : '', host: m[4], port: m[5] ? +m[5] : PORTS[protocol] };
    if (m[3]) cfg.password = decodeURIComponent(m[3]);
    if (m[6] && m[6] !== '/') { if (protocol === 'smb') cfg.share = m[6].slice(1); else if (protocol === 's3') { const seg = m[6].slice(1).split('/'); cfg.share = seg.shift(); if (seg.join('/')) cfg.remotePath = '/' + seg.join('/'); } else cfg.remotePath = m[6]; }
    return cfg;
  }
  function quickGo(url, password) {
    const cfg = parseQuick(url);
    if (!cfg) return toast(T('Adresse non comprise. Exemple : utilisateur@serveur.fr'), 'error');
    if (password) cfg.password = password;
    if (isSsh(cfg.protocol)) cfg.auth = cfg.password ? 'password' : 'agent';
    savePref('lastQuick', url.replace(/:[^@/]*@/, '@'));
    openSession({ quick: cfg }, cfg);
  }
  const QC_PROTOS = [['sftp', 'SFTP'], ['ssh', 'SSH (terminal)'], ['ftp', 'FTP'], ['ftps', 'FTPS'], ['smb', 'SMB'], ['webdavs', 'WebDAV (HTTPS)'], ['webdav', 'WebDAV (HTTP)'], ['s3', 'S3']];
  const QC_RE = /^\s*(s3|sftp|ftps|ftp|smb|ssh|webdavs|webdav|davs|dav|https|http):\/\//i;
  const qcSplit = (v) => { const m = QC_RE.exec(v || ''); let p = m ? m[1].toLowerCase() : 'sftp'; if (p === 'davs' || p === 'https') p = 'webdavs'; else if (p === 'dav' || p === 'http') p = 'webdav'; return [p, String(v || '').replace(QC_RE, '')]; };
  const QC_HTML = (v0) => { const sp = qcSplit(v0), v = sp[1]; return T('<select class="proto-sel" title="Type de connexion">') + QC_PROTOS.map((o) => '<option value="' + o[0] + '"' + (o[0] === sp[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select>' + QC_REST(v); };
  const QC_REST = (v) => '<input class="url" placeholder="utilisateur@serveur.fr/dossier" value="' + esc(v || '') + T('" spellcheck="false" autocomplete="off"><input type="password" placeholder="Mot de passe"><button class="btn primary" data-qc>') + icon('bolt', 16) + T('Connecter</button>');
  function wireQuick(root, after) {
    const go = () => { const i = $$('input', root), sel = $('.proto-sel', root); if (!i[0].value.trim()) return i[0].focus(); if (after) after(); quickGo(sel.value + '://' + i[0].value.trim().replace(QC_RE, ''), i[1].value); };
    // Une adresse collée avec son préfixe (ftp://…) règle le menu et le préfixe disparaît du champ
    root.addEventListener('input', (e) => { if (!e.target.classList.contains('url') || !QC_RE.test(e.target.value)) return; const sp = qcSplit(e.target.value); $('.proto-sel', root).value = sp[0]; e.target.value = sp[1]; });
    root.addEventListener('click', (e) => { if (e.target.closest('[data-qc]')) go(); });
    root.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') go(); });
  }
  function quickModal() {
    const layer = pushLayer(T('<div class="modal wide" style="width:min(700px,calc(100vw - 60px))"><div class="modal-head"><div style="flex:1"><h2>Connexion rapide</h2><p>Choisissez le type de connexion, puis saisissez l\'adresse. Sans mot de passe en SFTP ou SSH, vos clés SSH sont utilisées.</p></div><button class="ib" data-x>') + icon('x') + '</button></div><div class="modal-body"><div class="qc" style="margin:6px 0 14px;box-shadow:none;padding:0;width:100%">' + QC_HTML(S.lastQuick) + T('</div></div><div class="modal-foot"><span class="sp"></span><button class="btn" data-x>Annuler</button></div></div>'), () => popLayer(layer));
    layer.addEventListener('click', (e) => { if (e.target.closest('[data-x]')) popLayer(layer); });
    wireQuick(layer, () => popLayer(layer));
    $('input', layer).focus(); $('input', layer).select();
  }

  /* ============================================================== fiche site */
  function siteEditor(src) {
    const d = Object.assign({ name: '', group: '', color: COLORS[S.sites.length % COLORS.length], protocol: 'sftp', host: '', port: '', user: '', auth: 'password', keyPath: '', ftpsMode: 'explicit', allowSelfSigned: false, share: '', remotePath: '', localPath: '', sshPort: '', webUrl: '', webRoot: '' }, src || {});
    const isNew = !d.id;
    let pw, pp; // undefined = inchangé
    const body = () => {
      const p = d.protocol, f = [];
      const seg = (key, opts) => '<div class="seg">' + opts.map((o) => '<button type="button" class="' + (d[key] === o[0] || (o[2] && d[key] === o[2]) ? 'on' : '') + '" data-set="' + key + '" data-val="' + o[0] + '">' + o[1] + '</button>').join('') + '</div>';
      const dav = p === 'webdav' || p === 'webdavs';
      const LOCALK = { localPath: 1, keyPath: 1 };
      const inp = (key, ph, cls, type) => '<input class="in ' + (cls || '') + '" data-k="' + key + '" type="' + (type || 'text') + '" placeholder="' + esc(ph || '') + '" value="' + esc(d[key] == null ? '' : LOCALK[key] ? disp(d[key]) : d[key]) + '" spellcheck="false">';
      f.push(T('<div class="field s4"><label>Nom</label>') + inp('name', T('Mon site OVH')) + '</div>');
      f.push(T('<div class="field s2"><label>Groupe</label>') + inp('group', T('Clients, Maison…')) + '</div>');
      f.push(T('<div class="field s3"><label>Protocole</label>') + seg('protocol', [['sftp', 'SFTP'], ['ssh', 'SSH'], ['ftp', 'FTP'], ['ftps', 'FTPS'], ['smb', 'SMB'], ['webdavs', 'WebDAV', 'webdav'], ['s3', 'S3']]) + '</div>');
      f.push(T('<div class="field s3"><label>Couleur</label><div class="swatches">') + COLORS.map((c) => '<button type="button" class="sw' + (d.color === c ? ' on' : '') + '" style="--c:' + c + '" data-set="color" data-val="' + c + '"></button>').join('') + '</div></div>');
      f.push('<div class="hr"></div>');
      f.push('<div class="field s4"><label>' + (p === 's3' ? T('Point d\'accès') : T('Hôte')) + '</label>' + inp('host', p === 's3' ? 's3.eu-west-3.amazonaws.com' : p === 'smb' ? T('truenas.local ou 192.168.1.20') : dav ? 'cloud.exemple.fr' : 'ftp.cluster0XX.hosting.ovh.net', 'mono') + '</div>');
      f.push('<div class="field s2"><label>Port</label>' + inp('port', String(p === 'ftps' && d.ftpsMode === 'implicit' ? 990 : PORTS[p]), 'mono') + '</div>');
      if (p === 'smb') f.push(T('<div class="field"><label>Partage</label>') + inp('share', 'Documents', 'mono') + T('<small>Nom du partage SMB sur le serveur (sans barre oblique).</small></div>'));
      if (p === 's3') {
        f.push(T('<div class="field s3"><label>Compartiment (bucket)</label>') + inp('share', T('vide = tous mes compartiments'), 'mono') + '</div>');
        f.push(T('<div class="field s3"><label>Région</label>') + inp('region', 'eu-west-3, gra, us-east-1…', 'mono') + '</div>');
        f.push(T('<div class="field"><small>Amazon S3, OVH Object Storage, Scaleway, Wasabi, Backblaze B2, MinIO… Le point d\'accès et la région figurent dans l\'espace client de votre fournisseur.</small></div>'));
      }
      if (p === 'ssh') f.push(T('<div class="field"><div class="hint">Connexion SSH : le terminal s\'ouvre en grand à la connexion. Les fichiers restent accessibles si le serveur accepte aussi le SFTP.</div></div>'));
      if (isSsh(p)) f.push(T('<div class="field"><label>Authentification</label>') + seg('auth', [['password', T('Mot de passe')], ['key', T('Clé SSH')], ['agent', T('Agent / clés par défaut')]]) + '</div>');
      f.push('<div class="field s3"><label>' + (p === 's3' ? T('Clé d\'accès') : T('Utilisateur')) + '</label>' + inp('user', p === 'smb' ? T('laisser vide pour invité') : '', 'mono') + '</div>');
      if (!isSsh(p) || d.auth === 'password') {
        f.push('<div class="field s3"><label>' + (p === 's3' ? T('Clé secrète') : T('Mot de passe')) + '</label><input class="in" data-pw type="password" placeholder="' + (d.hasPassword && pw === undefined ? T('•••••••• (enregistré)') : T('demandé à la connexion si vide')) + '" value="' + esc(pw || '') + '"></div>');
      } else if (d.auth === 'key') {
        f.push(T('<div class="field s3"><label>Phrase secrète de la clé</label><input class="in" data-pp type="password" placeholder="') + (d.hasPassphrase && pp === undefined ? T('•••••••• (enregistrée)') : T('si la clé est protégée')) + '" value="' + esc(pp || '') + '"></div>');
        f.push(T('<div class="field"><label>Clé privée</label><div class="in-row">') + inp('keyPath', '~/.ssh/id_ed25519', 'mono') + T('<button type="button" class="btn" data-pick="keyPath">Parcourir…</button></div></div>'));
      } else f.push(T('<div class="field s3"><label>&nbsp;</label><small>Utilise l\'agent SSH du système et vos clés ~/.ssh par défaut.</small></div>'));
      if (p === 's3') f.push('<div class="field"><label class="check"><input type="checkbox" data-chk="s3Plain"' + (d.s3Plain ? ' checked' : '') + T('>Connexion non chiffrée (HTTP), pour un MinIO local par exemple</label></div>'));
      if (dav) {
        f.push(T('<div class="field s3"><label>Connexion</label>') + seg('protocol', [['webdavs', T('HTTPS (chiffré)')], ['webdav', 'HTTP']]) + '</div>');
        f.push('<div class="field s3"><label>&nbsp;</label><label class="check"><input type="checkbox" data-chk="allowSelfSigned"' + (d.allowSelfSigned ? ' checked' : '') + T('>Accepter les certificats auto-signés</label></div>'));
      }
      if (p === 'ftps') {
        f.push(T('<div class="field s3"><label>Chiffrement</label>') + seg('ftpsMode', [['explicit', T('Explicite (AUTH TLS)')], ['implicit', T('Implicite')]]) + '</div>');
        f.push('<div class="field s3"><label>&nbsp;</label><label class="check"><input type="checkbox" data-chk="allowSelfSigned"' + (d.allowSelfSigned ? ' checked' : '') + T('>Accepter les certificats auto-signés</label></div>'));
      }
      f.push('<div class="hr"></div>');
      if (p !== 'smb') f.push(T('<div class="field"><label>Dossier distant de départ</label>') + inp('remotePath', dav ? '/remote.php/dav/files/identifiant' : T('/www  (vide = dossier personnel)'), 'mono') + (dav ? T('<small>Chemin WebDAV du serveur. Nextcloud : /remote.php/dav/files/votre-identifiant · Synology : / sur le port 5006 · kDrive, ownCloud : voir l\'adresse WebDAV fournie.</small>') : '') + '</div>');
      f.push(T('<div class="field"><label>Dossier local de départ</label><div class="in-row">') + inp('localPath', disp(S.info.home + '/Sites/monsite'), 'mono') + T('<button type="button" class="btn" data-pick="localPath">Parcourir…</button></div></div>'));
      if (WEBP[p]) {
        f.push(T('<div class="field s4"><label>Adresse web du site</label>') + inp('webUrl', 'https://www.monsite.fr', 'mono') + '</div>');
        f.push(T('<div class="field s2"><label>Dossier racine du site</label>') + inp('webRoot', T('vide = ') + (d.remotePath || '/') + T(' · OVH : /www'), 'mono') + '</div>');
        f.push(T('<div class="field"><small>Facultatif, pour « Copier l\'adresse web » au clic droit. Avec /www comme racine, /www/images/logo.png devient https://www.monsite.fr/images/logo.png.</small></div>'));
      }
      if (p === 'ftp' || p === 'ftps') f.push(T('<div class="field s2"><label>Port SSH (terminal)</label>') + inp('sshPort', '22', 'mono') + T('</div><div class="field s4"><label>&nbsp;</label><small>Le terminal se connecte en SSH au même hôte avec les mêmes identifiants (offres OVH avec accès SSH).</small></div>'));
      return '<div class="form">' + f.join('') + '</div>';
    };
    const layer = pushLayer(
      '<div class="modal"><div class="modal-head"><div class="badge" data-badge></div><h2>' + (isNew ? T('Nouveau site') : T('Modifier le site')) + '</h2><button class="ib" data-x>' + icon('x') + '</button></div>' +
      '<div class="modal-body"></div><div class="modal-foot">' +
      (isNew ? '' : '<button class="btn danger" data-del>' + icon('trash', 15) + T('Supprimer</button>')) +
      (!isNew && isSsh(d.protocol) ? T('<button class="btn ghost" data-forget title="Oublier l\'empreinte SSH mémorisée">') + icon('key', 15) + T('Empreinte</button>') : '') +
      T('<span class="sp"></span><button class="btn" data-x>Annuler</button><button class="btn" data-save>Enregistrer</button><button class="btn primary" data-go>') + icon('plug', 15) + T('Enregistrer et connecter</button></div></div>'),
      () => popLayer(layer));
    const draw = () => {
      $('.modal-body', layer).innerHTML = body();
      const b = $('[data-badge]', layer); b.style.setProperty('--c', d.color); b.textContent = initials(d.name || d.host || T('?'));
    };
    draw();
    const save = async (connect) => {
      if (!d.host.trim()) { toast(T('Indiquez l\'hôte du serveur.'), 'error'); return; }
      const site = Object.assign({}, d, { name: d.name.trim() || d.host.trim(), host: d.host.trim(), port: d.port ? +d.port : '', sshPort: d.sshPort ? +d.sshPort : '' });
      if (pw !== undefined) site.password = pw;
      if (pp !== undefined) site.passphrase = pp;
      try {
        const saved = await call('sites:save', site);
        S.sites = await call('sites:list');
        S.tabs.forEach((t) => { if (t.site && t.site.id === saved.id) { t.site = saved; t.color = saved.color; t.label = saved.name; } });
        popLayer(layer); activate(S.active);
        if (connect) connectSite(saved);
      } catch (e) { fail(e); }
    };
    layer.addEventListener('input', (e) => {
      const el = e.target;
      if (el.dataset.k) { d[el.dataset.k] = (el.dataset.k === 'localPath' || el.dataset.k === 'keyPath') ? undisp(el.value) : el.value; if (el.dataset.k === 'name' || el.dataset.k === 'host') $('[data-badge]', layer).textContent = initials(d.name || d.host || T('?')); }
      else if (el.dataset.pw !== undefined) pw = el.value;
      else if (el.dataset.pp !== undefined) pp = el.value;
      else if (el.dataset.chk) d[el.dataset.chk] = el.checked;
    });
    layer.addEventListener('click', async (e) => {
      const set = e.target.closest('[data-set]');
      if (set) { d[set.dataset.set] = set.dataset.val; return draw(); }
      const pick = e.target.closest('[data-pick]');
      if (pick) {
        const k = pick.dataset.pick;
        const r = await call('dialog:pick', k === 'keyPath' ? { files: true, hidden: true, defaultPath: S.info.home + '/.ssh', title: T('Clé privée SSH') } : { dirs: true, title: T('Dossier local de départ') });
        if (r.length) { d[k] = r[0].path; draw(); }
        return;
      }
      if (e.target.closest('[data-x]')) return popLayer(layer);
      if (e.target.closest('[data-save]')) return save(false);
      if (e.target.closest('[data-go]')) return save(true);
      if (e.target.closest('[data-forget]')) { await call('sites:forgetHost', d.host, d.port || 22); return toast(T('Empreinte SSH oubliée : elle sera réenregistrée à la prochaine connexion.'), 'ok'); }
      if (e.target.closest('[data-del]')) { popLayer(layer); removeSite(d); }
    });
    layer.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') save(false); });
    const first = $('[data-k="name"]', layer); if (first) first.focus();
  }
  async function removeSite(site) {
    const r = await confirmBox({ title: T('Supprimer « ') + site.name + T(' » ?'), text: T('La fiche et son mot de passe enregistré seront effacés de ce poste. Les fichiers du serveur ne sont pas touchés.'), ok: T('Supprimer'), danger: true });
    if (r !== 'ok') return;
    await call('sites:delete', site.id);
    S.sites = await call('sites:list'); renderSidebar(); renderMain();
  }

  /* =============================================================== panneaux */
  function renderMain() {
    const t = tab(), m = $('#main');
    if (!t) { m.innerHTML = welcomeHTML(); wireQuick($('.qc', m)); return; }
    if (!t.session) {
      m.innerHTML = T('<div class="welcome" style="justify-content:center"><div class="spinner" style="width:34px;height:34px"></div><p style="color:var(--muted);margin-top:16px">Connexion à ') + esc(t.label) + '…</p></div>';
      return;
    }
    m.innerHTML = '<div class="panes ' + S.layout + (S.swap ? ' swap' : '') + '" style="--split:' + S.split + 'fr"><div class="pane local" data-side="local"></div>' +
      '<div class="bridge">' +
      '<button class="bbtn go" data-act="xup" title="' + (twin(t) || t.left ? (S.swap ? T('Copier la sélection vers la colonne de gauche') : T('Copier la sélection vers la colonne de droite')) : T('Envoyer la sélection vers le serveur')) + '">' + icon('right', 18) + '</button>' +
      '<button class="bbtn" data-act="xdown" title="' + (twin(t) || t.left ? (S.swap ? T('Copier la sélection vers la colonne de droite') : T('Copier la sélection vers la colonne de gauche')) : T('Télécharger la sélection vers ce poste')) + '">' + icon('left', 18) + '</button>' +
      T('<button class="bbtn nr" data-act="sync" title="Synchroniser : comparer ces deux dossiers et les mettre à niveau">') + icon('compare', 18) + T('</button><span class="bcap">Synchro</span>') +
      '<button class="bbtn nr' + (t.watch ? ' live' : '') + '" data-act="auto" title="' + (t.watch ? T('Envoi automatique actif : cliquer pour arrêter') : T('Envoi automatique : envoyer chaque fichier local dès qu\'il est enregistré')) + '">' + icon('autoUp', 18) + '</button><span class="bcap">Auto</span></div>' +
      '<div class="pane remote" data-side="remote"></div></div>';
    renderPane(t.local); renderPane(t.remote);
  }

  function welcomeHTML() {
    let cards = '<button class="wcard add" data-do="new-site">' + icon('plus', 22) + T('<b>Nouveau site</b></button>');
    S.sites.forEach((s) => {
      cards += '<button class="wcard" style="--c:' + esc(s.color || COLORS[0]) + '" data-wsite="' + s.id + '"><div class="badge" style="--c:' + esc(s.color || COLORS[0]) + '">' + esc(initials(s.name)) + '</div><div class="site-meta"><div class="site-name">' + esc(s.name) + '</div><div class="site-sub">' + PROTO[s.protocol] + ' · ' + esc((s.user ? s.user + '@' : '') + s.host) + '</div></div></button>';
    });
    cards += '<button class="wcard" style="--c:#64748b" data-do="local-copy"><div class="badge" style="--c:#64748b">' + icon('laptop', 18) + T('</div><div class="site-meta"><div class="site-name">Copie locale</div><div class="site-sub">Disque à disque, clé USB, partage réseau</div></div></button>');
    return '<div class="welcome"><div class="hero"><div class="mark">' + icon('swap', 32) + T('</div><h1>Vos fichiers, <em>là où il faut.</em></h1><p>FTP, FTPS, SFTP, SMB, WebDAV et stockage S3. Terminal SSH et éditeur intégrés.</p></div>') +
      '<div class="wgrid">' + cards + '</div>' +
      T('<div class="qc-title">Connexion rapide, sans enregistrer de site</div><div class="qc">') + QC_HTML(S.lastQuick) + T('</div><div class="qc-hint">Exemples : moi@monserveur.fr · login@ftp.cluster0XX.hosting.ovh.net · moi@truenas.local/partage</div></div>');
  }

  function visible(pane) {
    const f = pane.filter.toLowerCase();
    let list = pane.entries.filter((e) => (S.hidden || e.name[0] !== '.') && (!f || e.name.toLowerCase().includes(f)));
    const k = pane.sort.key, dir = pane.sort.dir;
    const cmp = { name: (a, b) => a.name.localeCompare(b.name, 'fr', { numeric: true, sensitivity: 'base' }), size: (a, b) => (a.size || 0) - (b.size || 0), mtime: (a, b) => (a.mtime || 0) - (b.mtime || 0), mode: (a, b) => (a.mode || 0) - (b.mode || 0) }[k];
    list.sort((a, b) => (a.type !== b.type ? (a.type === 'd' ? -1 : 1) : (cmp(a, b) * dir || a.name.localeCompare(b.name))));
    return list;
  }
  const paneEl = (pane) => $('.pane.' + pane.side);
  const selected = (pane) => pane.vis.filter((e) => pane.sel.has(e.name));
  const favKey = (pane) => (isLoc(pane) ? 'local' : (srv(pane).site ? srv(pane).site.id : 'host:' + srv(pane).host));

  function renderPane(pane) {
    if (pane.tab !== tab()) return;
    const el = paneEl(pane); if (!el) return;
    const isR = pane.side === 'remote', t = pane.tab, ln = !isR && !!t.left, far = (isR && !twin(t)) || ln;
    const ob = $('.pane-body', el); if (ob) pane.scroll = ob.scrollTop;
    el.classList.toggle('focus', t.focus === pane.side);
    const favs = S.bookmarks[favKey(pane)] || [];
    const b = (act, ic, title, on) => '<button class="ib' + (on ? ' on' : '') + '" data-act="' + act + '" title="' + title + '">' + icon(ic, 16) + '</button>';
    const src = !isR && !twin(t);
    let h = '<div class="pane-head"><div class="who' + (isLoc(pane) || src ? ' can' : '') + '"' + (src ? ' data-act="places" title="' + T('Source : ce poste ou un site enregistré') + '"' : isLoc(pane) ? T(' data-act="places" title="Emplacements"') : '') + '>' + (src ? '<small class="src">' + T('Source') + '</small>' : '') + icon(far ? 'server' : 'laptop', 14) + '<span>' + esc(twin(t) ? (pane.path === '/' ? HERE() : pbase(pane.path) || HERE()) : far ? srv(pane).label : HERE()) + '</span>' + (far ? '<i class="proto">' + PROTO[srv(pane).session.protocol] + '</i>' : '') + (src ? icon('chev', 12) : '') + '</div><span class="sp"></span>' +
      b('up', 'up', T('Dossier parent (⌫)')) + b('home', 'home', T('Dossier de départ')) + b('refresh', 'refresh', T('Actualiser (⌘R)')) +
      b('fav', 'star', T('Favoris'), favs.includes(pane.path)) + b('mkdir', 'folderPlus', T('Nouveau dossier')) + b('rename', 'edit', T('Renommer la sélection (F2)')) + b('delete', 'trash', far ? T('Supprimer la sélection du serveur') : T('Mettre la sélection à la Corbeille')) +
      (isR && !twin(t) ? b('pick', 'upload', T('Envoyer des fichiers ou dossiers…')) : '') + (isR ?  (t.session.canTerminal ? b('term', 'terminal', T('Terminal dans ce dossier (⌘T)')) : '') : '') +
      b('view', pane.view === 'list' ? 'grid' : 'list', pane.view === 'list' ? T('Vue en icônes') : T('Vue en liste')) +
      (!isR && !twin(t) ? (ln ? '<button class="ib off" data-act="unlink" title="' + T('Revenir à ') + HERE().toLowerCase() + '">' + icon('power', 16) + '</button>' : '') : '') +
      (isR ? '<button class="ib off" data-act="disconnect" title="' + (twin(t) ? T('Fermer la copie locale') : T('Se déconnecter de ') + esc(t.label)) + '">' + icon('power', 16) + '</button>' : '') + '</div>';
    // chemin
    h += '<div class="pathbar">';
    if (pane.editPath) h += '<input class="path-input" value="' + esc(isLoc(pane) ? disp(pane.path) : pane.path) + '" spellcheck="false">';
    else {
      const segs = pane.path.split('/').filter(Boolean); let acc = '';
      let c = '<span class="crumb-edit" title="' + T('Saisir un chemin') + '">' + icon(isR || ln ? 'server' : 'laptop', 13) + '</span>';
      segs.forEach((s, i) => { acc += '/' + s; c += '<span class="crumb-sep">›</span><span class="crumb' + (i === segs.length - 1 ? ' last' : '') + '" data-path="' + esc(acc) + '">' + esc(s) + '</span>'; });
      h += T('<div class="crumbs" title="Cliquer pour saisir un chemin"><div class="crumbs-in">') + c + '</div></div>';
    }
    h += '<label class="filter' + (pane.filter ? ' has' : '') + '">' + icon('search', 15) + T('<input placeholder="Filtrer" value="') + esc(pane.filter) + '" spellcheck="false"></label></div>';
    if (pane.view === 'list') {
      const col = (k, label, cls) => '<div class="col ' + cls + (pane.sort.key === k ? ' sorted' : '') + '" data-sort="' + k + '">' + label + (pane.sort.key === k ? (pane.sort.dir > 0 ? ' ↑' : ' ↓') : '') + '</div>';
      h += '<div class="cols">' + col('name', T('Nom'), '') + col('size', T('Taille'), 'r') + col('mtime', T('Modifié'), 'd') + col('mode', T('Droits'), 'r m') + '</div>';
    }
    h += '<div class="pane-body ' + pane.view + '" tabindex="0"></div><div class="pane-foot"></div>';
    el.innerHTML = kb(h);
    fillBody(pane);
    // Chemin aligné à gauche : s'il est trop long, les dossiers du milieu sont repliés en « … »
    const cr = $('.crumbs', el), ci = cr && $('.crumbs-in', cr);
    if (ci) {
      const kids = Array.from(ci.children); let k = 1, more = null;
      while (ci.scrollWidth > cr.clientWidth - 8 && k < kids.length - 2) {
        if (!more) { more = document.createElement('span'); more.className = 'crumb more'; more.textContent = '…'; more.title = isLoc(pane) ? disp(pane.path) : pane.path; ci.insertBefore(more, kids[1]); }
        kids[k].style.display = 'none'; if (kids[k + 1] && k + 1 < kids.length - 1) kids[k + 1].style.display = 'none'; k += 2;
      }
    }
    $('.pane-body', el).scrollTop = pane.scroll;
    if (pane.editPath) { const i = $('.path-input', el); i.focus(); i.select(); }
  }

  function fillBody(pane) {
    const el = paneEl(pane); if (!el) return;
    const body = $('.pane-body', el);
    pane.vis = visible(pane);
    let h = '';
    const big = pane.view === 'grid';
    if (pane.path !== '/' && !pane.error) h += big
      ? '<div class="tile parent" data-up title="Dossier parent : ' + esc(pbase(pdir(pane.path)) || '/') + '">' + folderIcon(46) + '<span class="nm">' + icon('up', 12) + ' ..</span></div>'
      : '<div class="row parent" data-up title="Dossier parent : ' + esc(pbase(pdir(pane.path)) || '/') + '"><div class="c-name">' + folderIcon(20) + T('<span class="nm">..</span><span class="lnk">dossier parent</span></div><div class="c-size"></div><div class="c-date"></div><div class="c-mode"></div></div>');
    pane.vis.forEach((e, i) => {
      const ic = e.type === 'd' ? folderIcon(big ? 46 : 20) : fileIcon(family(e.name), big ? 46 : 20);
      const cls = (pane.sel.has(e.name) ? ' sel' : '') + (e.name[0] === '.' ? ' dim' : '');
      if (big) h += '<div class="tile' + cls + '" draggable="true" data-i="' + i + '">' + ic + '<span class="nm">' + esc(e.name) + '</span></div>';
      else h += '<div class="row' + cls + '" draggable="true" data-i="' + i + '"><div class="c-name">' + ic + '<span class="nm">' + esc(e.name) + '</span>' + (e.link ? '<span class="lnk">↗</span>' : '') + '</div><div class="c-size">' + (e.type === 'd' ? (e.sized ? fmtSize(e.size) : '—') : fmtSize(e.size)) + '</div><div class="c-date">' + fmtDate(e.mtime) + '</div><div class="c-mode">' + fmtMode(e) + '</div></div>';
    });
    if (pane.loading) h += '<div class="loading-bar"></div>';
    if (pane.error) h += '<div class="pane-msg err"><div class="big">' + icon('alert', 26) + '</div><div>' + esc(pane.error) + '</div></div>';
    else if (!pane.vis.length && !pane.loading) h += '<div class="pane-msg"><div class="big">' + icon(pane.filter ? 'search' : 'upload', 26) + '</div><div>' + (pane.filter ? T('Aucun élément ne correspond au filtre.') : pane.side === 'remote' ? T('Dossier vide. Glissez des fichiers ici pour les envoyer.') : T('Dossier vide.')) + '</div></div>';
    body.innerHTML = h;
    renderFoot(pane);
  }

  function renderFoot(pane) {
    const el = paneEl(pane); if (!el) return;
    const sel = selected(pane);
    let s = pane.vis.length + T(' élément') + (pane.vis.length > 1 ? 's' : '');
    if (sel.length) { const sz = sel.reduce((a, e) => a + (e.type === 'f' ? e.size || 0 : 0), 0); s += ' · ' + sel.length + T(' sélectionné') + frs(sel.length) + (sz ? ' (' + fmtSize(sz) + ')' : ''); }
    const w = pane.tab.watch;
    $('.pane-foot', el).innerHTML = '<span>' + s + '</span><span class="sp"></span>' +
      (w && pane.side === 'local' ? '<span class="chip" title="' + esc(disp(w.local) + ' → ' + w.remote) + '">' + icon('bolt', 12) + T('Envoi auto : ') + esc(pbase(w.local)) + ' → ' + esc(w.remote) + '</span>' : '') +
      (S.hidden ? '' : T('<span>fichiers cachés masqués</span>'));
  }
  function paintSel(pane) {
    const el = paneEl(pane); if (!el) return;
    $$('.pane-body [data-i]', el).forEach((r) => r.classList.toggle('sel', pane.sel.has(pane.vis[+r.dataset.i].name)));
    renderFoot(pane);
  }
  function setFocus(pane) {
    const t = pane.tab; if (t.focus === pane.side) return;
    t.focus = pane.side;
    $$('.pane').forEach((p) => p.classList.toggle('focus', p.dataset.side === t.focus));
  }

  async function load(pane, path, quiet) {
    const target = path || pane.path;
    const seq = ++pane.seq;
    pane.loading = true;
    if (!quiet && pane.tab === tab()) { const b = paneEl(pane) && $('.pane-body', paneEl(pane)); if (b && !$('.loading-bar', b)) b.insertAdjacentHTML('beforeend', '<div class="loading-bar"></div>'); }
    try {
      const entries = await call('fs:list', pane.sid, target);
      if (seq !== pane.seq) return;
      if (target !== pane.path) { pane.sel.clear(); pane.filter = ''; pane.scroll = 0; const prev = pane.path; pane.path = target; if (pdir(prev) === target) pane.sel.add(pbase(prev)); }
      else { const names = new Set(entries.map((e) => e.name)); pane.sel.forEach((n) => { if (!names.has(n)) pane.sel.delete(n); }); }
      pane.entries = entries; pane.error = null;
      if (onDisk(pane)) { S.lastLocal = target; savePref('lastLocal', target); }
      else if (pane.side === 'remote' && twin(pane.tab)) { S.lastLocal2 = target; savePref('lastLocal2', target); }
    } catch (e) {
      if (seq !== pane.seq) return;
      if (!pane.entries.length && target === pane.path) pane.error = e.message; else fail(e);
    }
    pane.loading = false; pane.editPath = false;
    if (pane.tab === tab()) {
      const b = paneEl(pane) && $('.pane-body', paneEl(pane));
      const keep = b ? b.scrollTop : 0;
      renderPane(pane);
      if (quiet && b) $('.pane-body', paneEl(pane)).scrollTop = keep;
    }
  }
  const refreshTimers = new Map();
  function refreshSoon(pane) {
    if (refreshTimers.has(pane)) return;
    refreshTimers.set(pane, setTimeout(() => { refreshTimers.delete(pane); load(pane, null, true); }, 450));
  }

  function openEntry(pane, e) {
    const p = pjoin(pane.path, e.name);
    if (e.type === 'd') return load(pane, p);
    if (onDisk(pane)) return call('shell:open', p);
    if (isText(e)) return openEditor(pane, e);
    transfer(pane.tab, pane.side, [e]);
  }

  /* ---------------------------------------------------------- transferts */
  // Glisser relâché hors de l'application : sur une fenêtre du Finder ou sur le Bureau, on télécharge directement dedans
  async function dropOutside(t, ents) {
    const r = await call('drop:where').catch(() => null);
    if (r && r.path) {
      toast(T('Téléchargement vers « ') + (r.desktop ? T('Bureau') : pbase(r.path) || r.path) + T(' »'), 'ok');
      return transfer(t, 'remote', ents, r.path, true);
    }
    if (r && r.denied) toast(T('Autorisez EBSoftFTP à contrôler le Finder (Réglages Système → Confidentialité → Automatisation) pour déposer directement dans ses fenêtres.'), '');
    else if (r && r.other) toast(T('Le dépôt direct fonctionne sur une fenêtre du Finder ou sur le Bureau. Choisissez le dossier de destination.'), '');
    return downloadTo(t, ents);
  }
  async function downloadTo(t, ents) {
    if (!ents.length) return;
    const what = ents.length === 1 ? T('« ') + ents[0].name + T(' »') : ents.length + T(' éléments');
    const r = await call('dialog:pick', { dirs: true, defaultPath: S.lastDown || S.info.home + '/Desktop', title: T('Télécharger ') + what + T(' dans…'), button: T('Télécharger ici') }).catch(fail);
    if (!r || !r.length) return;
    S.lastDown = r[0].path; savePref('lastDown', S.lastDown);
    return transfer(t, 'remote', ents, r[0].path, true);
  }
  // disk : destination imposée sur ce poste (dépôt dans le Finder, « Télécharger dans… »), même si la colonne de gauche montre un serveur
  function transfer(t, fromSide, ents, destDir, disk) {
    if (!ents.length) return toast(T('Sélectionnez d\'abord des fichiers ou dossiers.'), '');
    const from = t[fromSide], to = t[fromSide === 'local' ? 'remote' : 'local'];
    const dest = destDir || to.path;
    return enqueue(t, t.left && !disk ? 's2s' : fromSide === 'local' ? 'up' : 'down', ents.map((e) => ({ name: e.name, src: pjoin(from.path, e.name), dst: pjoin(dest, e.name), isDir: e.type === 'd', size: e.size || 0 })), dest, fromSide);
  }
  async function uploadPaths(t, paths, destDir) {
    const st = await call('local:stat', paths);
    if (!st.length) return;
    const dest = destDir || t.remote.path;
    return enqueue(t, 'up', st.map((s) => ({ name: pbase(s.path), src: s.path, dst: pjoin(dest, pbase(s.path)), isDir: s.isDir, size: s.size })), dest);
  }
  async function enqueue(t, dir, items, destDir, fromSide) {
    try {
      const s2s = dir === 's2s', fromPane = s2s ? t[fromSide] : null;
      if (s2s && t.left.host === t.host && (t.left.site || {}).id === (t.site || {}).id && items.some((i) => i.src === i.dst)) return toast(T('Les deux colonnes affichent le même dossier : choisissez une autre destination.'), 'error');
      if (twin(t)) {
        // Copie locale : jamais un élément sur lui-même, ni un dossier dans son propre contenu
        const bad = items.find((i) => i.src === i.dst || (i.isDir && (i.dst + '/').startsWith(i.src + '/')));
        if (bad) return toast(bad.src === bad.dst ? T('Les deux colonnes affichent le même dossier : choisissez une autre destination.') : T('Impossible de copier « ') + bad.name + T(' » dans son propre contenu.'), 'error');
      }
      const toPane = s2s ? t[fromSide === 'local' ? 'remote' : 'local'] : dir === 'up' ? t.remote : t.local;
      const toSid = dir === 'down' ? 'local' : toPane.sid;
      let existing = [];
      if (destDir === toPane.path && toSid === toPane.sid) { const names = new Set(toPane.entries.map((e) => e.name)); existing = items.filter((i) => names.has(i.name)); }
      else if (items.length <= 40) { for (const i of items) if (await call('fs:exists', toSid, i.dst)) existing.push(i); }
      if (existing.length) {
        const one = existing.length === 1;
        const r = await confirmBox({
          title: one ? T('« ') + existing[0].name + T(' » existe déjà') : existing.length + T(' éléments existent déjà'),
          text: T('Dans ') + (twin(t) ? disp(destDir) : s2s ? destDir + T(' sur ') + srv(toPane).label : dir === 'up' ? destDir + T(' sur le serveur') : disp(destDir) + T(' sur ') + HERE().toLowerCase()) + T('. Les fichiers de même nom seront remplacés ; les dossiers sont fusionnés.'),
          ok: T('Remplacer'), alt: one ? '' : T('Ignorer les existants'), danger: true
        });
        if (!r) return;
        if (r === 'alt') { const skip = new Set(existing.map((i) => i.name)); items = items.filter((i) => !skip.has(i.name)); }
      }
      if (!items.length) return;
      if (s2s) await call('xfer:enqueue', srv(fromPane).session.id, 's2s', items.map((i) => ({ src: i.src, dst: i.dst, isDir: i.isDir, size: i.size, dstSessionId: srv(toPane).session.id })));
      else await call('xfer:enqueue', t.session.id, dir, items.map((i) => ({ src: i.src, dst: i.dst, isDir: i.isDir, size: i.size })));
      openDock('xfer');
    } catch (e) { fail(e); }
  }

  async function serverCopy(t, ents, dt, destDir) {
    if (!t || !ents.length) return;
    const dest = destDir || dt.remote.path;
    try {
      const items = ents.map((e) => ({ name: e.name, src: pjoin(t.remote.path, e.name), dst: pjoin(dest, e.name), isDir: e.type === 'd', size: e.size || 0, dstSessionId: dt.session.id }));
      const names = new Set(dest === dt.remote.path ? dt.remote.entries.map((e) => e.name) : []);
      const existing = items.filter((i) => names.has(i.name));
      const what = items.length === 1 ? T('« ') + items[0].name + T(' »') : items.length + T(' éléments');
      const r = await confirmBox({
        title: T('Copier ') + what + T(' vers ') + dt.label + T(' ?'),
        text: T('Destination : ') + dest + T('. Les fichiers transitent par ce poste (téléchargement puis envoi).') + (existing.length ? ' ' + existing.length + T(' élément(s) de même nom seront remplacés.') : ''),
        ok: T('Copier'), danger: existing.length > 0
      });
      if (r !== 'ok') return;
      await call('xfer:enqueue', t.session.id, 's2s', items.map((i) => ({ src: i.src, dst: i.dst, isDir: i.isDir, size: i.size, dstSessionId: i.dstSessionId })));
      openDock('xfer');
    } catch (e) { fail(e); }
  }

  const extName = () => (S.extEditor ? pbase(S.extEditor).replace(/\.(app|exe)$/i, '') : T('l\'application par défaut'));
  async function openExternal(pane, e) {
    try {
      await call('ext:open', pane.sid, pjoin(pane.path, e.name), e.size || 0, S.extEditor || '');
      if (pane.side === 'remote' || pane.tab.left) toast(e.name + T(' ouvert dans ') + extName() + T('. Chaque enregistrement sera renvoyé sur le serveur.'), 'ok');
    } catch (x) { fail(x); }
  }
  async function chooseExternal() {
    const r = await call('dialog:pick', { files: true, defaultPath: S.info.win ? undefined : '/Applications', title: T('Choisir l\'éditeur externe'), button: T('Choisir') }).catch(fail);
    if (!r || !r.length) return;
    S.extEditor = r[0].path; savePref('extEditor', S.extEditor);
    toast(T('Éditeur externe : ') + extName(), 'ok');
  }

  const needDisk = (t) => { if (!t.left) return false; toast(T('La synchronisation et l\'envoi automatique fonctionnent entre ce poste et un serveur. Revenez d\'abord à ce poste dans l\'autre colonne.'), ''); return true; };
  async function toggleWatch(t) {
    if (needDisk(t)) return;
    try {
      if (t.watch) { await call('watch:stop', t.watch.id); t.watch = null; toast(T('Envoi automatique arrêté.'), ''); }
      else {
        const r = await confirmBox({
          title: T('Activer l\'envoi automatique ?'),
          text: T('Chaque fichier créé ou modifié dans ') + disp(t.local.path) + T(' (sous-dossiers compris) sera aussitôt envoyé vers ') + t.remote.path + T(' sur ') + t.label + T(', en remplaçant celui du serveur. Les suppressions ne sont pas répercutées.'),
          ok: T('Activer')
        });
        if (r !== 'ok') return;
        const id = await call('watch:start', t.session.id, t.local.path, t.remote.path);
        t.watch = { id, local: t.local.path, remote: t.remote.path };
      }
    } catch (e) { fail(e); }
    if (t === tab()) renderMain();
  }

  /* ---------------------------------------------------------- aperçu rapide */
  let ql = null;
  function closeQl() { if (ql) { popLayer(ql.layer); ql = null; } }
  async function quickLook(pane) {
    const sel = selected(pane); if (sel.length !== 1) return;
    const e = sel[0];
    if (!ql) {
      const layer = pushLayer('<div class="ql"></div>', closeQl);
      ql = { layer, pane, seq: 0 };
      layer.addEventListener('click', (ev) => {
        if (ev.target.closest('[data-ed]')) { const en = ql.entry, pn = ql.pane; closeQl(); openEditor(pn, en); }
        else if (!ev.target.closest('.ql') || ev.target.closest('[data-x]')) closeQl();
      });
    }
    ql.pane = pane; ql.entry = e;
    const seq = ++ql.seq, box = $('.ql', ql.layer), isDir = e.type === 'd';
    const meta = [isDir ? T('Dossier') : fmtSize(e.size), fmtDate(e.mtime), fmtMode(e)].filter(Boolean).join(' · ');
    const head = '<div class="ed-head">' + (isDir ? folderIcon(26) : fileIcon(family(e.name), 26)) + '<div class="ed-title"><b>' + esc(e.name) + '</b><small>' + esc(meta) + '</small></div>' +
      (isDir || !isText(e) ? '' : '<button class="btn sm" data-ed>' + icon('edit', 14) + T('Éditer</button>')) + T('<button class="ib" data-x title="Fermer (Espace)">') + icon('x') + '</button></div>';
    const fill = (b) => { box.innerHTML = head + '<div class="ql-body">' + b + '</div>'; };
    const none = (why) => fill('<div class="ql-none">' + (isDir ? folderIcon(96) : fileIcon(family(e.name), 96)) + '<span>' + esc(why) + '</span></div>');
    if (isDir) return none(T('Dossier'));
    fill('<div class="spinner"></div>');
    try {
      const r = await call('fs:preview', pane.sid, pjoin(pane.path, e.name), e.size || 0);
      if (!ql || seq !== ql.seq) return;
      if (r.kind === 'image') fill('<img src="' + r.url + '" alt="">');
      else if (r.kind === 'text') fill('<pre>' + esc(r.text) + (r.cut ? '\n…' : '') + '</pre>');
      else none(r.why || T('Pas d\'aperçu pour ce type de fichier.'));
    } catch (x) { if (ql && seq === ql.seq) none(x.message); }
  }
  function moveSel(pane, d, extend) {
    if (!pane.vis.length) return;
    let i = pane.vis.findIndex((x) => x.name === pane.anchor);
    i = Math.max(0, Math.min(pane.vis.length - 1, i < 0 ? 0 : i + d));
    const en = pane.vis[i];
    if (extend) pane.sel.add(en.name); else pane.sel = new Set([en.name]);
    pane.anchor = en.name; paintSel(pane);
    const r = $('.pane-body [data-i="' + i + '"]', paneEl(pane)); if (r) r.scrollIntoView({ block: 'nearest' });
  }

  /* ------------------------------------------------ réglages des transferts */
  // Tous les réglages au même endroit : apparence, fichiers, transferts
  /* Sauvegarde des sites et des favoris dans un fichier. Les mots de passe n'y vont que sur demande, chiffrés par une phrase secrète. */
  function exportConf() {
    const layer = pushLayer('<div class="modal small"><div class="modal-head"><h2>' + T('Exporter les sites et les favoris') + '</h2></div><div class="modal-body">' +
      '<p class="fav-hint">' + S.sites.length + T(' site(s) et leurs favoris seront écrits dans un fichier que vous pourrez importer sur un autre poste ou garder en sauvegarde.') + '</p>' +
      '<div class="field"><label class="check"><input type="checkbox" data-pw>' + T('Inclure les mots de passe') + '</label><small>' + T('Ils sont chiffrés par une phrase secrète que vous choisissez. Sans elle, ils sont illisibles : notez-la.') + '</small></div>' +
      '<div class="field" data-ph hidden><label>' + T('Phrase secrète (8 caractères au moins)') + '</label><input class="in" type="password" data-p1 autocomplete="new-password"><input class="in" type="password" data-p2 autocomplete="new-password" placeholder="' + T('Répétez la phrase secrète') + '" style="margin-top:8px"></div></div>' +
      T('<div class="modal-foot"><span class="sp"></span><button class="btn" data-x>Annuler</button><button class="btn primary" data-ok>Exporter…</button></div></div>'), () => popLayer(layer));
    layer.addEventListener('change', (e) => { if (e.target.dataset.pw !== undefined) { $('[data-ph]', layer).hidden = !e.target.checked; if (e.target.checked) $('[data-p1]', layer).focus(); } });
    layer.addEventListener('click', async (e) => {
      if (e.target.closest('[data-x]')) return popLayer(layer);
      if (!e.target.closest('[data-ok]')) return;
      const pw = $('[data-pw]', layer).checked, p1 = $('[data-p1]', layer).value, p2 = $('[data-p2]', layer).value;
      if (pw && p1.length < 8) return toast(T('La phrase secrète doit compter au moins 8 caractères.'), 'error');
      if (pw && p1 !== p2) return toast(T('Les deux phrases secrètes ne sont pas identiques.'), 'error');
      try {
        const r = await call('conf:export', { passwords: pw, phrase: pw ? p1 : '' });
        if (!r) return;
        popLayer(layer);
        toast(r.sites + T(' site(s) exporté(s) dans ') + pbase(r.path) + (r.passwords ? T(', mots de passe chiffrés compris.') : T(', sans les mots de passe.')), 'ok');
      } catch (x) { fail(x); }
    });
  }
  async function importConf() {
    try {
      const f = await call('conf:pick');
      if (!f) return;
      const when = f.date ? fmtDate(Date.parse(f.date)) : '';
      const r = await confirmBox({
        title: T('Importer ') + f.sites + T(' site(s) ?'),
        text: f.name + (when ? ' · ' + when : '') + (f.version ? ' · EBSoftFTP ' + f.version : '') + '. ' + (f.sites - f.known) + T(' nouveau(x), ') + f.known + T(' déjà présent(s) qui seront mis à jour. ') + f.favs + T(' favori(s) seront ajoutés. Rien n\'est supprimé.') + (f.passwords ? '' : T(' Ce fichier ne contient pas de mots de passe.')),
        ok: T('Importer')
      });
      if (r !== 'ok') return;
      let phrase = '';
      if (f.passwords) {
        phrase = await promptBox({ title: T('Phrase secrète de la sauvegarde'), label: T('Laissez vide pour importer sans les mots de passe'), password: true, ok: T('Importer') });
        if (phrase === null) return;
      }
      const d = await call('conf:import', { phrase });
      S.sites = await call('sites:list'); S.bookmarks = (await call('prefs:get', 'bookmarks')) || {}; S.favNames = (await call('prefs:get', 'favNames')) || {};
      renderSidebar(); renderMain();
      toast(d.added + T(' site(s) ajouté(s), ') + d.updated + T(' mis à jour') + (d.passwords ? ', ' + d.passwords + T(' mot(s) de passe repris.') : '.'), 'ok');
    } catch (x) { fail(x); }
  }
  function xferSettings() { return settingsModal(); }
  function settingsModal() {
    if ($('.modal.settings')) return;
    const c = Object.assign({ maxConn: 3, limitUp: 0, limitDown: 0 }, S.xcfg);
    const st = { lang: S.info.langPref || 'auto', theme: S.theme, layout: S.layout, hidden: S.hidden, ext: S.extEditor, skin: S.skin || 'aurore', zoom: S.zoom || 1, accent: S.accent || '', bg: S.bg || 'waves', sound: S.fx.sound, anim: S.fx.anim, notify: S.fx.notify, backup: !!c.backup, skipDot: c.skipDot || 'system' };
    const chk = (k, label) => '<label class="check"><input type="checkbox" data-flag="' + k + '"' + (st[k] ? ' checked' : '') + '>' + label + '</label>';
    const seg = (key, opts, cur) => '<div class="seg" data-seg="' + key + '">' + opts.map((o) => '<button type="button" data-v="' + o[0] + '" class="' + (String(cur) === String(o[0]) ? 'on' : '') + '">' + (o[2] ? icon(o[2], 14) : '') + o[1] + '</button>').join('') + '</div>';
    const extLabel = () => (st.ext ? esc(pbase(st.ext).replace(/\.(app|exe)$/i, '')) : T('Application par défaut du système'));
    const layer = pushLayer(T('<div class="modal settings"><div class="modal-head"><h2>Réglages</h2><span class="sp"></span><button type="button" class="ver-long" data-upd title="Rechercher une mise à jour">') + esc(verLong()) + '</button></div><div class="modal-body">' +
      T('<h3 class="set-h">Apparence</h3><div class="form">') +
      '<div class="field"><label>Langue · Language</label>' + seg('lang', [['auto', T('Automatique')], ['fr', 'Français'], ['en', 'English']], st.lang) + '</div>' +
      T('<div class="field"><label>Thème</label>') + seg('theme', [['auto', T('Automatique'), 'auto'], ['light', T('Clair'), 'sun'], ['dark', T('Sombre'), 'moon']], st.theme) + '</div>' +
      T('<div class="field"><label>Style graphique</label><div class="skins" data-seg="skin">') + SKINS.map((k) => '<button type="button" data-v="' + k[0] + '" class="skin sk-' + k[0] + (st.skin === k[0] ? ' on' : '') + '"><span class="sw"><i></i><i></i><i></i></span>' + k[1] + '</button>').join('') + '</div></div>' +
      T('<div class="field"><label>Couleur d\'accent (hors connexion ; chaque site garde la sienne)</label><div class="swatches" data-seg="accent"><button type="button" class="sw auto') + (st.accent ? '' : ' on') + T('" data-v="" title="Couleur d\'origine">A</button>') + COLORS.map((x) => '<button type="button" class="sw' + (st.accent === x ? ' on' : '') + '" style="--c:' + x + '" data-v="' + x + '"></button>').join('') + '</div></div>' +
      T('<div class="field"><label>Fond de l\'accueil</label>') + seg('bg', [['waves', T('Vagues')], ['particles', T('Particules')], ['constellation', 'Constellation'], ['none', T('Aucun')]], st.bg) + '</div>' +
      T('<div class="field"><label>Taille du texte</label>') + seg('zoom', ZOOMS.map((z) => [z[0], z[1]]), st.zoom) + '</div>' +
      T('<div class="field"><label>Disposition des colonnes</label>') + seg('layout', [['dual', T('Côte à côte'), 'dual'], ['stack', T('Empilées'), 'stack'], ['remote', T('Serveur seul'), 'single']], st.layout) + '</div></div>' +
      T('<h3 class="set-h">Fichiers</h3><div class="form">') +
      '<div class="field"><label class="check"><input type="checkbox" data-hidden' + (st.hidden ? ' checked' : '') + T('>Afficher les fichiers cachés (.htaccess, .env…)</label></div>') +
      T('<div class="field"><label>Éditeur externe</label><div class="set-row"><span class="set-val" data-ext>') + extLabel() + T('</span><button type="button" class="btn sm" data-pickext>Choisir…</button><button type="button" class="btn sm ghost" data-noext>Par défaut</button></div><small>Utilisé par « Ouvrir dans… » ; chaque enregistrement est renvoyé sur le serveur.</small></div></div>') +
      (S.info.win ? '' : T('<h3 class="set-h">Autorisations macOS</h3><div class="form"><div class="field"><div class="set-row"><span class="set-val">Accès au Bureau, Documents, disques externes…</span><button type="button" class="btn sm" data-perms>Autoriser…</button></div></div></div>')) +
      '<h3 class="set-h">' + T('Sauvegarde') + '</h3><div class="form"><div class="field"><div class="set-row"><span class="set-val">' + T('Sites et favoris, pour une sauvegarde ou un autre poste') + '</span><button type="button" class="btn sm" data-export>' + T('Exporter…') + '</button><button type="button" class="btn sm" data-import>' + T('Importer…') + '</button></div></div></div>' +
      '<h3 class="set-h">' + T('Assistants IA (MCP)') + '</h3><div class="form" data-mcp></div>' +
      T('<h3 class="set-h">Transferts</h3><div class="form">') +
      T('<div class="field"><label>Connexions simultanées par serveur</label>') + seg('maxConn', [1, 2, 3, 4, 5, 6, 8].map((n) => [n, String(n)]), c.maxConn) + T('<small>Certains hébergeurs limitent le nombre de connexions FTP : réduisez si des transferts sont refusés.</small></div>') +
      T('<div class="field s3"><label>Limite d\'envoi (Ko/s)</label><input class="in mono" data-k="limitUp" inputmode="numeric" value="') + (c.limitUp || '') + T('" placeholder="illimité"></div>') +
      T('<div class="field s3"><label>Limite de téléchargement (Ko/s)</label><input class="in mono" data-k="limitDown" inputmode="numeric" value="') + (c.limitDown || '') + T('" placeholder="illimité"></div>') +
      T('<div class="field"><small>Avec une limite de débit, les transferts SFTP passent en mode séquentiel.</small></div>') +
      '<div class="field"><label>' + T('Fichiers cachés dans les dossiers envoyés') + '</label>' + seg('skipDot', [['system', T('Ignorer les fichiers système')], ['all', T('Ignorer tous les « .nom »')], ['none', T('Tout envoyer')]], st.skipDot) + '<small>' + T('Fichiers système : .DS_Store, ._nom, .Spotlight-V100, Thumbs.db… Le deuxième choix écarte aussi .htaccess et .env. Un fichier que vous sélectionnez vous-même est toujours envoyé.') + '</small></div>' +
      '<div class="field">' + chk('backup', T('Garder une copie du fichier distant avant de l\'écraser')) + T('<small>Copie datée sur ce poste (10 dernières versions, fichiers jusqu\'à 50 Mo). Clic droit sur un fichier du serveur → « Versions sauvegardées… » pour restaurer. Chaque envoi est un peu plus long.</small></div></div>') +
      T('<h3 class="set-h">Fin de transfert</h3><div class="form"><div class="field">') + chk('sound', T('Jouer un son')) + '</div><div class="field">' + chk('anim', T('Animation de confettis')) + '</div><div class="field">' + chk('notify', T('Notification système si la fenêtre n\'est pas au premier plan')) + '</div>' +
      T('<div class="field"><button type="button" class="btn sm" data-tryfx>Essayer</button></div></div>') +
      T('</div><div class="modal-foot"><span class="sp"></span><button class="btn" data-x>Annuler</button><button class="btn primary" data-ok>Appliquer</button></div></div>'), () => popLayer(layer));
    mcpSection($('[data-mcp]', layer));
    layer.addEventListener('change', (e) => { if (e.target.dataset.hidden !== undefined) st.hidden = e.target.checked; if (e.target.dataset.flag) st[e.target.dataset.flag] = e.target.checked; });
    layer.addEventListener('click', async (e) => {
      const sb = e.target.closest('[data-seg] button');
      if (sb) { const k = sb.parentNode.dataset.seg, v = sb.dataset.v; if (k === 'maxConn') c.maxConn = +v; else st[k] = v; $$('button', sb.parentNode).forEach((b) => b.classList.toggle('on', b === sb)); return; }
      if (e.target.closest('[data-pickext]')) {
        const r = await call('dialog:pick', { files: true, defaultPath: S.info.win ? undefined : '/Applications', title: T('Choisir l\'éditeur externe'), button: T('Choisir') }).catch(fail);
        if (r && r.length) { st.ext = r[0].path; $('[data-ext]', layer).innerHTML = extLabel(); }
        return;
      }
      if (e.target.closest('[data-export]')) return exportConf();
      if (e.target.closest('[data-import]')) return importConf();
      if (e.target.closest('[data-perms]')) return permsHelp();
      if (e.target.closest('[data-upd]')) return checkUpdate(true);
      if (e.target.closest('[data-tryfx]')) { if (st.sound) beep('done', true); if (st.anim) confetti(true); return; }
      if (e.target.closest('[data-noext]')) { st.ext = ''; $('[data-ext]', layer).innerHTML = extLabel(); return; }
      if (e.target.closest('[data-x]')) return popLayer(layer);
      if (!e.target.closest('[data-ok]')) return;
      $$('[data-k]', layer).forEach((i) => { c[i.dataset.k] = Math.max(0, parseInt(i.value, 10) || 0); });
      popLayer(layer);
      try {
        c.backup = !!st.backup; c.skipDot = st.skipDot;
        S.xcfg = c; await call('xfer:config', c);
        S.fx = { sound: !!st.sound, anim: !!st.anim, notify: !!st.notify }; savePref('fx', S.fx);
        if (st.accent !== (S.accent || '')) { S.accent = st.accent; savePref('accent', S.accent); }
        if (st.bg !== (S.bg || 'waves')) { S.bg = st.bg; savePref('bg', S.bg); }
        applyAccent();
        if (st.ext !== S.extEditor) { S.extEditor = st.ext; savePref('extEditor', st.ext); }
        if (st.theme !== S.theme) { S.theme = st.theme; await call('theme:set', S.theme); }
        if (st.skin !== (S.skin || 'aurore')) { S.skin = st.skin; savePref('skin', S.skin); }
        applyTheme();
        if (+st.zoom !== (S.zoom || 1)) { S.zoom = +st.zoom; await call('ui:zoom', S.zoom); }
        if (st.hidden !== S.hidden) { S.hidden = st.hidden; savePref('hidden', S.hidden); }
        if (st.layout !== S.layout) { S.layout = st.layout; savePref('layout', S.layout); }
        renderSidebar(); renderTopbar(); const t = tab(); if (t && t.session) renderMain();
        toast(T('Réglages appliqués'), 'ok');
        if (st.lang !== (S.info.langPref || 'auto')) {
          // Les textes sont posés au lancement : changer de langue demande de relancer l'application
          const busy = S.tabs.some((x) => x.session);
          const r = await confirmBox({ title: T('Redémarrer pour changer de langue ?'), text: T('EBSoftFTP doit redémarrer pour afficher l\'interface dans la nouvelle langue.') + (busy ? ' ' + T('Les connexions ouvertes seront fermées et les transferts en cours arrêtés.') : '') + ' · Restart to switch language.', ok: T('Redémarrer'), alt: T('Plus tard') });
          if (r === 'ok') { await call('i18n:set', st.lang); await call('app:restart'); }
          else if (r === 'alt') { await call('i18n:set', st.lang, true); S.info.langPref = st.lang; toast(T('La nouvelle langue sera utilisée au prochain lancement.'), ''); }
        }
      } catch (x) { fail(x); }
    });
  }

  /* ----------------------------------------------------- actions fichiers */
  async function actMkdir(pane, file) {
    const name = await promptBox({ title: file ? T('Nouveau fichier') : T('Nouveau dossier'), label: T('Nom'), value: file ? 'nouveau.php' : T('Nouveau dossier'), ok: T('Créer') });
    if (!name || !name.trim()) return;
    if (/\//.test(name)) return toast(T('Le nom ne peut pas contenir « / ».'), 'error');
    try {
      await call(file ? 'fs:newfile' : 'fs:mkdir', pane.sid, pjoin(pane.path, name.trim()));
      pane.sel = new Set([name.trim()]); await load(pane, null, true);
      if (file) { const e = pane.entries.find((x) => x.name === name.trim()); if (e) openEditor(pane, e); }
    } catch (e) { fail(e); }
  }
  async function actRename(pane, e) {
    const name = await promptBox({ title: T('Renommer'), label: e.name, value: e.name, ok: T('Renommer') });
    if (!name || name === e.name) return;
    if (/\//.test(name)) return toast(T('Le nom ne peut pas contenir « / ».'), 'error');
    try { await call('fs:rename', pane.sid, pjoin(pane.path, e.name), pjoin(pane.path, name)); pane.sel = new Set([name]); load(pane, null, true); } catch (x) { fail(x); }
  }
  async function actDuplicate(pane, ents) {
    if (!ents.length) return;
    try {
      let queued = false, last = '';
      for (const e of ents) { const r = await call('fs:duplicate', pane.sid, pjoin(pane.path, e.name), e.type === 'd', e.size || 0); queued = queued || r.queued; last = r.name; }
      if (queued) { openDock('xfer'); toast(T('Duplication en cours sur le serveur (les fichiers transitent par ce poste).'), ''); }
      else { toast(ents.length === 1 ? T('Dupliqué : ') + last : ents.length + T(' éléments dupliqués'), 'ok'); await load(pane, null, true); if (ents.length === 1) { pane.sel = new Set([last]); pane.anchor = last; paintSel(pane); } }
    } catch (x) { fail(x); load(pane, null, true); }
  }
  // Entrée « lien » du menu : une seule, choisie d'après le protocole de la connexion, jamais les deux.
  //   S3              → lien de partage temporaire (URL signée, privé, expire)
  //   FTP/FTPS/SFTP/SSH → adresse web publique du fichier sur le site
  function linkItem(pane, sel, one) {
    const t = pane.tab, p = t.session && t.session.protocol;
    if (pane.side !== 'remote' || twin(t) || !sel.length) return null;
    if (p === 's3') return one && one.type === 'f' ? { label: T('Lien de partage temporaire (S3)…'), icon: 'link', fn: () => actShareLink(pane, one) } : null;
    if (WEBP[p]) return { label: (sel.length > 1 ? T('Copier les adresses web publiques') : T('Copier l\'adresse web publique')) + (t.site && webBase(t.site) ? '' : '…'), icon: 'globe', fn: () => actWebLink(pane, sel) };
    return null;
  }
  // Adresse web d'un fichier d'hébergement (FTP, SFTP…) : adresse du site + chemin sous le dossier racine
  const webBase = (site) => { let u = String((site && site.webUrl) || '').trim(); if (!u) return ''; if (!/^https?:\/\//i.test(u)) u = 'https://' + u; return u.replace(/\/+$/, ''); };
  const webRootOf = (site) => ('/' + (String(site.webRoot || '').trim() || site.remotePath || '/')).replace(/\/+/g, '/').replace(/\/$/, ''); // '' = racine du serveur
  function webUrlOf(site, p, isDir) {
    const base = webBase(site), root = webRootOf(site);
    if (!base || (p !== root && p.indexOf(root + '/') !== 0)) return null;
    const rel = p.slice(root.length).split('/').map(encodeURIComponent).join('/');
    return base + (rel || '/') + (isDir && rel ? '/' : '');
  }
  // Demande et enregistre dans la fiche l'adresse web et le dossier racine ; renvoie true si enregistré
  function webSetup(t) {
    return new Promise((resolve) => {
      const s = t.site;
      const done = (v) => { popLayer(layer); resolve(v); };
      const layer = pushLayer(T('<div class="modal small"><div class="modal-head"><h2>Adresse web du site</h2></div><div class="modal-body">') +
        T('<p>Pour donner l\'adresse web d\'un fichier, EBSoftFTP a besoin de l\'adresse du site et du dossier du serveur qui correspond à sa page d\'accueil.</p>') +
        T('<div class="form"><div class="field"><label>Adresse web du site</label><input class="in mono" data-wu placeholder="https://www.monsite.fr" value="') + esc(s.webUrl || '') + '" spellcheck="false"></div>' +
        T('<div class="field"><label>Dossier racine du site</label><input class="in mono" data-wr placeholder="') + esc(T('vide = ') + (s.remotePath || '/')) + '" value="' + esc(s.webRoot || '') + T('" spellcheck="false"><small>Le dossier qui contient la page d\'accueil du site. Chez OVH : /www (sauf si votre accès FTP s\'ouvre déjà dedans). Ailleurs, souvent /public_html, /htdocs ou /httpdocs.</small></div></div>') +
        T('</div><div class="modal-foot"><span class="sp"></span><button class="btn" data-x>Annuler</button><button class="btn primary" data-ok>Enregistrer</button></div></div>'), () => done(false));
      const ok = async () => {
        const wu = $('[data-wu]', layer).value.trim(), wr = $('[data-wr]', layer).value.trim();
        if (!/^(https?:\/\/)?[^\s/]+\.[^\s/]+/i.test(wu)) return toast(T('Indiquez l\'adresse du site, par exemple https://www.monsite.fr'), 'error');
        try {
          const saved = await call('sites:save', Object.assign({}, s, { webUrl: wu, webRoot: wr }));
          S.sites = await call('sites:list');
          S.tabs.forEach((x) => { if (x.site && x.site.id === saved.id) x.site = saved; });
          done(true);
        } catch (x) { fail(x); }
      };
      layer.addEventListener('click', (e) => { if (e.target.closest('[data-x]')) done(false); else if (e.target.closest('[data-ok]')) ok(); });
      layer.addEventListener('keydown', (e) => { if (e.key === 'Enter') ok(); });
      $('[data-wu]', layer).focus();
    });
  }
  async function actWebLink(pane, ents) {
    const t = pane.tab;
    if (!t.session || !WEBP[t.session.protocol]) return toast(T('L\'adresse web n\'existe que pour un site en FTP, FTPS, SFTP ou SSH.'), 'error');
    if (!t.site) return toast(T('Enregistrez d\'abord ce site : l\'adresse web se règle dans sa fiche.'), '');
    if (!webBase(t.site) && !(await webSetup(t))) return;
    const site = t.site, urls = [], out = [];
    ents.forEach((e) => { const u = webUrlOf(site, pjoin(pane.path, e.name), e.type === 'd'); if (u) urls.push(u); else out.push(e.name); });
    if (!urls.length) return toast((ents.length === 1 ? T('« ') + ents[0].name + T(' » est') : T('Ces éléments sont')) + T(' hors du dossier racine du site (') + (webRootOf(site) || '/') + T(') : pas d\'adresse web.'), 'error', { label: T('Modifier…'), fn: () => webSetup(t) });
    try { await navigator.clipboard.writeText(urls.join('\n')); } catch (x) { return fail(x); }
    let msg = urls.length === 1 ? T('Adresse web copiée') : urls.length + T(' adresses web copiées');
    if (out.length) msg += ' (' + out.length + T(' élément') + (out.length > 1 ? 's' : '') + T(' hors du dossier du site ignoré') + frs(out.length) + ')';
    const script = ents.some((e) => e.type === 'f' && /\.(php\d?|phtml|cgi|pl|py|asp|aspx|jsp)$/i.test(e.name)) ? T(' Un script s\'exécute sur le serveur au lieu de se télécharger.') : '';
    if (urls.length > 1) return toast(msg + '.' + script, 'ok');
    // Une seule adresse : on vérifie qu'elle répond, pour signaler une fiche mal réglée
    const r = await call('web:check', urls[0]).catch((x) => ({ ok: false, status: 0, error: x.message }));
    if (r.ok) return toast(msg + T(' · le lien répond.') + script, 'ok');
    toast(msg + T(', mais ') + (r.status ? T('le site répond ') + r.status + (r.status === 404 ? T(' (introuvable)') : r.status === 403 || r.status === 401 ? T(' (accès refusé)') : '') : T('le site ne répond pas (') + (r.error || 'injoignable') + ')') + T('. Vérifiez l\'adresse web et le dossier racine du site.'), 'error', { label: T('Modifier…'), fn: () => webSetup(t) });
  }

  // Lien de partage d'un fichier S3 (URL signée, sans compte ni logiciel pour le destinataire)
  const SHARE_DUR = [[3600, '1 heure'], [86400, '1 jour'], [259200, '3 jours'], [604800, '7 jours']];
  async function actShareLink(pane, e) {
    if (!pane.tab.session || pane.tab.session.protocol !== 's3') return toast(T('Le lien de partage temporaire n\'existe que pour un stockage S3.'), 'error');
    let dur = Number(await call('prefs:get', 'shareDur').catch(() => 0)) || 86400;
    if (!SHARE_DUR.some((d) => d[0] === dur)) dur = 86400;
    const layer = pushLayer(T('<div class="modal small"><div class="modal-head"><h2>Lien de partage temporaire (S3)</h2></div><div class="modal-body">') +
      '<p>' + esc(e.name) + '</p>' +
      T('<div class="field"><label>Valable pendant</label><div class="seg">') + SHARE_DUR.map((d) => '<button type="button" data-dur="' + d[0] + '" class="' + (d[0] === dur ? 'on' : '') + '">' + d[1] + '</button>').join('') + '</div></div>' +
      T('<div class="field" data-out style="display:none;margin-top:12px"><label>Lien</label><input class="in mono" data-url readonly><small data-exp></small></div>') +
      T('<div class="field" style="margin-top:12px"><small>Toute personne qui a ce lien peut télécharger le fichier depuis son navigateur, sans compte, jusqu\'à l\'expiration. Ces téléchargements comptent dans le quota de sortie de votre stockage.</small></div>') +
      T('</div><div class="modal-foot"><span class="sp"></span><button class="btn" data-x>Fermer</button><button class="btn primary" data-ok>') + icon('link', 14) + T('Créer et copier le lien</button></div></div>'), () => popLayer(layer));
    layer.addEventListener('click', async (ev) => {
      const d = ev.target.closest('[data-dur]');
      if (d) { dur = +d.dataset.dur; $$('[data-dur]', layer).forEach((b) => b.classList.toggle('on', b === d)); return; }
      if (ev.target.closest('[data-x]')) return popLayer(layer);
      if (!ev.target.closest('[data-ok]')) return;
      try {
        const r = await call('s3:presign', pane.sid, pjoin(pane.path, e.name), dur);
        savePref('shareDur', dur);
        $('[data-url]', layer).value = r.url;
        $('[data-exp]', layer).textContent = T('Expire le ') + new Date(r.expires).toLocaleString(LOC, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) + '.';
        $('[data-out]', layer).style.display = '';
        $('[data-url]', layer).select();
        await navigator.clipboard.writeText(r.url);
        toast(T('Lien copié dans le presse-papiers'), 'ok');
      } catch (x) { fail(x); }
    });
  }
  async function placesMenu(pane, x, y) {
    const ORDER = [T('Dossiers'), T('Stockages cloud')];
    const list = (await call('local:places').catch(() => [])).map((p, i) => [p, i]).sort((a, b) => { const x = ORDER.indexOf(a[0].group), y = ORDER.indexOf(b[0].group); return ((x < 0 ? 9 : x) - (y < 0 ? 9 : y)) || (a[1] - b[1]); }).map((x) => x[0]);
    const items = []; let g = '';
    const t = pane.tab, src = pane.side === 'local' && !twin(t);
    // Colonne source : ce poste, ou l'un des sites enregistrés (copie de serveur à serveur)
    const sites = () => {
      const l = S.sites.filter((x) => x.protocol !== 'ssh' && !(t.left && t.left.site && t.left.site.id === x.id));
      if (!l.length) return;
      items.push('-', { head: T('Sites enregistrés') });
      l.forEach((x) => items.push({ label: x.name || x.host, icon: 'server', fn: () => linkLeft(t, x) }));
    };
    if (src && t.left) {
      items.push({ head: T('Source') }, { label: HERE(), icon: 'laptop', fn: () => unlinkLeft(t) });
      sites();
      return showMenu(x, y, items);
    }
    const favs = S.bookmarks[favKey(pane)] || [];
    if (favs.length) { items.push({ head: T('Mes favoris') }); favs.forEach((f) => items.push({ label: favName(favKey(pane), f) || pbase(f) || disp(f), icon: 'star', fn: () => load(pane, f) })); items.push('-'); }
    list.forEach((p) => { if (p.group !== g) { if (g) items.push('-'); g = p.group; items.push({ head: g }); } items.push({ label: p.label, icon: p.icon, fn: () => load(pane, p.path) }); });
    items.push('-', { label: T('Choisir un dossier…'), icon: 'search', fn: () => call('dialog:pick', { dirs: true, defaultPath: pane.path }).then((r) => { if (r.length) load(pane, r[0].path); }) });
    if (src) sites();
    showMenu(x, y, items);
  }
  async function actDelete(pane, ents) {
    if (!ents.length) return;
    const what = ents.length === 1 ? T('« ') + ents[0].name + T(' »') : ents.length + T(' éléments');
    const local = isLoc(pane);
    const r = await confirmBox(local
      ? { title: T('Placer ') + what + T(' dans la Corbeille ?'), text: T('Vous pourrez les récupérer depuis la Corbeille.'), ok: T('Mettre à la Corbeille'), danger: true }
      : { title: T('Supprimer ') + what + T(' du serveur ?'), text: T('Suppression définitive sur ') + srv(pane).label + T(', dossiers et contenu compris. Cette action est irréversible.'), ok: T('Supprimer'), danger: true });
    if (r !== 'ok') return;
    pane.loading = true; fillBody(pane);
    const list = ents.map((e) => ({ path: pjoin(pane.path, e.name), isDir: e.type === 'd' }));
    try { await call('fs:delete', pane.sid, list); } catch (e) {
      if (e.code === 'NOTRASH') {
        const r2 = await confirmBox({ title: T('Supprimer définitivement ') + what + T(' ?'), text: e.message + T(' La suppression sera immédiate et irréversible.'), ok: T('Supprimer définitivement'), danger: true });
        if (r2 === 'ok') { try { await call('fs:delete', pane.sid, list, true); } catch (x) { fail(x); } }
      } else fail(e);
    }
    load(pane, null, true);
  }
  function actChmod(pane, ents) {
    if (!ents.length) return;
    let mode = ents[0].mode != null ? ents[0].mode & 0o777 : (ents[0].type === 'd' ? 0o755 : 0o644);
    const hasDir = ents.some((e) => e.type === 'd');
    let rec = false;
    const rows = [[T('Propriétaire'), 6], [T('Groupe'), 3], [T('Autres'), 0]];
    const grid = T('<div data-single><div class="perm"><span></span><b>Lecture</b><b>Écriture</b><b>Exécution</b>') + rows.map((r) => '<b>' + r[0] + '</b>' + [4, 2, 1].map((bit) => '<label class="check"><input type="checkbox" data-bit="' + (bit << r[1]) + '"' + (mode & (bit << r[1]) ? ' checked' : '') + '></label>').join('')).join('') +
      T('</div><div class="field" style="margin-top:14px;max-width:120px"><label>Valeur octale</label><input class="in mono" data-oct maxlength="3" value="') + mode.toString(8).padStart(3, '0') + '"></div></div>' +
      (hasDir ? T('<label class="check" style="margin-top:16px"><input type="checkbox" data-rec>Appliquer aussi à tout le contenu des dossiers</label>') +
        T('<div class="form" data-recf style="display:none;margin-top:12px"><div class="field s3"><label>Fichiers</label><input class="in mono" data-fm maxlength="3" value="644"></div><div class="field s3"><label>Dossiers</label><input class="in mono" data-dm maxlength="3" value="755"></div>') +
        T('<div class="field"><small>644 / 755 sont les valeurs habituelles d\'un hébergement web. Les liens symboliques ne sont pas suivis.</small></div></div>') : '');
    const layer = pushLayer(T('<div class="modal small"><div class="modal-head"><h2>Droits d\'accès</h2></div><div class="modal-body"><p>') + esc(ents.length === 1 ? ents[0].name : ents.length + T(' éléments sélectionnés')) + '</p>' + grid + T('</div><div class="modal-foot"><span class="sp"></span><button class="btn" data-x>Annuler</button><button class="btn primary" data-ok>Appliquer</button></div></div>'), () => popLayer(layer));
    layer.addEventListener('change', (e) => {
      if (e.target.dataset.bit) { mode ^= +e.target.dataset.bit; $('[data-oct]', layer).value = mode.toString(8).padStart(3, '0'); }
      if (e.target.dataset.rec !== undefined) { rec = e.target.checked; $('[data-recf]', layer).style.display = rec ? '' : 'none'; $('[data-single]', layer).style.display = rec ? 'none' : ''; }
    });
    layer.addEventListener('input', (e) => { if (e.target.dataset.oct !== undefined && /^[0-7]{3}$/.test(e.target.value)) { mode = parseInt(e.target.value, 8); $$('[data-bit]', layer).forEach((c) => { c.checked = !!(mode & +c.dataset.bit); }); } });
    layer.addEventListener('click', async (e) => {
      if (e.target.closest('[data-x]')) return popLayer(layer);
      if (!e.target.closest('[data-ok]')) return;
      const fm = rec ? $('[data-fm]', layer).value : '', dm = rec ? $('[data-dm]', layer).value : '';
      if (rec && !(/^[0-7]{3}$/.test(fm) && /^[0-7]{3}$/.test(dm))) return toast(T('Indiquez deux valeurs octales à trois chiffres, par exemple 644 et 755.'), 'error');
      popLayer(layer);
      try {
        if (rec) {
          toast(T('Application des droits en cours…'), '');
          const n = await call('fs:chmodr', pane.sid, ents.map((x) => ({ path: pjoin(pane.path, x.name), isDir: x.type === 'd' })), parseInt(fm, 8), parseInt(dm, 8));
          toast(T('Droits appliqués à ') + n + T(' élément') + (n > 1 ? 's' : '') + T(' (fichiers ') + fm + T(', dossiers ') + dm + ')', 'ok');
        } else {
          for (const x of ents) await call('fs:chmod', pane.sid, pjoin(pane.path, x.name), mode);
          toast(T('Droits appliqués : ') + mode.toString(8).padStart(3, '0'), 'ok');
        }
      } catch (x) { fail(x); }
      load(pane, null, true);
    });
  }
  // Nom donné à un favori (facultatif) : S.favNames[clé][chemin]
  const favName = (key, p) => ((S.favNames[key] || {})[p] || '').trim();
  const setFavName = (key, p, name) => { const m = S.favNames[key] || (S.favNames[key] = {}); if (name && name.trim()) m[p] = name.trim(); else delete m[p]; savePref('favNames', S.favNames); };
  function favManager(pane) {
    const key = favKey(pane), loc = isLoc(pane);
    let list = (S.bookmarks[key] || []).slice();
    const rows = () => list.map((p, i) => '<div class="fav-row" data-i="' + i + '"><input class="in" data-n placeholder="' + esc(pbase(p) || p) + '" value="' + esc(favName(key, p)) + '" spellcheck="false"><span class="fav-path" title="' + esc(loc ? disp(p) : p) + '">' + esc(loc ? disp(p) : p) + '</span>' +
      '<button type="button" class="ib" data-up title="' + T('Monter') + '"' + (i ? '' : ' disabled') + '>' + icon('up', 15) + '</button><button type="button" class="ib" data-del title="' + T('Retirer des favoris') + '">' + icon('trash', 15) + '</button></div>').join('') ||
      '<div class="fav-none">' + T('Aucun favori pour l\'instant') + '</div>';
    const layer = pushLayer('<div class="modal"><div class="modal-head"><h2>' + T('Favoris sur ') + esc(loc ? HERE().toLowerCase() : srv(pane).label) + '</h2><span class="sp"></span><button class="ib" data-x>' + icon('x') + '</button></div>' +
      '<div class="modal-body"><p class="fav-hint">' + T('Donnez un nom à un favori pour le retrouver plus vite ; sans nom, son chemin est affiché.') + '</p><div class="fav-list">' + rows() + '</div></div>' +
      T('<div class="modal-foot"><span class="sp"></span><button class="btn" data-x>Annuler</button><button class="btn primary" data-ok>Enregistrer</button></div></div>'), () => popLayer(layer));
    const names = {}; list.forEach((p) => { names[p] = favName(key, p); });
    const keep = () => $$('.fav-row', layer).forEach((r) => { names[list[+r.dataset.i]] = $('[data-n]', r).value; });
    const redraw = () => { $('.fav-list', layer).innerHTML = rows(); $$('.fav-row', layer).forEach((r) => { $('[data-n]', r).value = names[list[+r.dataset.i]] || ''; }); };
    layer.addEventListener('click', (e) => {
      const row = e.target.closest('.fav-row'), i = row ? +row.dataset.i : -1;
      if (row && e.target.closest('[data-del]')) { keep(); list.splice(i, 1); return redraw(); }
      if (row && e.target.closest('[data-up]') && i > 0) { keep(); list.splice(i - 1, 0, list.splice(i, 1)[0]); return redraw(); }
      if (e.target.closest('[data-x]')) return popLayer(layer);
      if (!e.target.closest('[data-ok]')) return;
      keep();
      S.bookmarks[key] = list; savePref('bookmarks', S.bookmarks);
      S.favNames[key] = {}; list.forEach((p) => { if ((names[p] || '').trim()) S.favNames[key][p] = names[p].trim(); });
      savePref('favNames', S.favNames);
      popLayer(layer); renderPane(pane); toast(T('Favoris enregistrés'), 'ok');
    });
  }
  function favMenu(pane, x, y) {
    const key = favKey(pane), list = S.bookmarks[key] || [], here = list.includes(pane.path);
    const items = [{ head: isLoc(pane) ? T('Favoris sur ') + HERE().toLowerCase() : T('Favoris sur ') + srv(pane).label }];
    list.forEach((p) => { const n = favName(key, p), shown = isLoc(pane) ? disp(p) : p; items.push({ label: n ? n + '  ·  ' + shown : shown, icon: 'star', fn: () => load(pane, p) }); });
    if (isLoc(pane)) items.push('-', { label: S.info.win ? T('Lecteurs de ce PC') : T('Disques, clés USB et partages réseau'), icon: 'server', fn: () => load(pane, vols()) }, { label: T('Dossier personnel'), icon: 'home', fn: () => load(pane, S.info.home) });
    if (!list.length) items.push({ label: T('Aucun favori pour l\'instant'), icon: 'star', off: true });
    items.push('-', { label: here ? T('Retirer ce dossier des favoris') : T('Ajouter ce dossier aux favoris…'), icon: here ? 'x' : 'plus', fn: async () => {
      const p = pane.path;
      if (here) { S.bookmarks[key] = list.filter((q) => q !== p); setFavName(key, p, ''); }
      else {
        const name = await promptBox({ title: T('Ajouter aux favoris'), label: T('Nom du favori (facultatif) : ') + (isLoc(pane) ? disp(p) : p), value: '', ok: T('Ajouter') });
        if (name === null) return;
        S.bookmarks[key] = (S.bookmarks[key] || []).concat(p); setFavName(key, p, name);
      }
      savePref('bookmarks', S.bookmarks); renderPane(pane);
    } });
    if (here) items.push({ label: T('Nommer ce favori…'), icon: 'edit', fn: async () => {
      const name = await promptBox({ title: T('Nommer ce favori'), label: isLoc(pane) ? disp(pane.path) : pane.path, value: favName(key, pane.path), ok: T('Enregistrer') });
      if (name !== null) setFavName(key, pane.path, name);
    } });
    if (list.length) items.push({ label: T('Gérer les favoris…'), icon: 'more', fn: () => favManager(pane) });
    showMenu(x, y, items);
  }

  function paneAct(pane, act, el) {
    const t = pane.tab;
    switch (act) {
      case 'up': if (pane.path !== '/') load(pane, pdir(pane.path)); break;
      case 'places': { const r = el.getBoundingClientRect(); placesMenu(pane, r.left, r.bottom + 6); break; }
      case 'disconnect': closeTab(t.id); break;
      case 'home': load(pane, isLoc(pane) ? S.info.home : srv(pane).session.home); break;
      case 'unlink': unlinkLeft(t); break;
      case 'refresh': load(pane); break;
      case 'mkdir': actMkdir(pane, false); break;
      case 'rename': { const s = selected(pane); if (s.length !== 1) toast(s.length ? T('Sélectionnez un seul élément à renommer.') : T('Sélectionnez d\'abord l\'élément à renommer.'), ''); else actRename(pane, s[0]); break; }
      case 'delete': { const s = selected(pane); if (!s.length) toast(T('Sélectionnez d\'abord les éléments à supprimer.'), ''); else actDelete(pane, s); break; }
      case 'fav': { const r = el.getBoundingClientRect(); favMenu(pane, r.left, r.bottom + 6); break; }
      case 'view': pane.view = pane.view === 'list' ? 'grid' : 'list'; renderPane(pane); break;
      case 'term': openTermAt(t, pane.path); break;
      case 'pick': call('dialog:pick', { files: true, dirs: true, multi: true, defaultPath: t.local.path, title: T('Envoyer vers ') + pane.path, button: T('Envoyer') }).then((r) => { if (r.length) uploadPaths(t, r.map((x) => x.path)); }).catch(fail); break;
    }
  }

  function rowMenu(pane, e, x, y) {
    const t = pane.tab, isR = pane.side === 'remote', ln = !isR && !!t.left, both = twin(t) || !!t.left;
    if (e && !pane.sel.has(e.name)) { pane.sel = new Set([e.name]); pane.anchor = e.name; paintSel(pane); }
    const sel = selected(pane), one = sel.length === 1 ? sel[0] : null, p = one ? pjoin(pane.path, one.name) : pane.path;
    const items = [];
    if (sel.length) {
      if (one) items.push({ label: one.type === 'd' ? T('Ouvrir') : (ln && !isText(one) ? T('Copier vers l\'autre colonne') : isR && !t.left && !isText(one) ? T('Télécharger') : T('Ouvrir')), icon: one.type === 'd' ? 'chev' : 'eye', fn: () => openEntry(pane, one) });
      if (one) items.push({ label: T('Aperçu rapide'), icon: 'eye', kbd: T('Espace'), fn: () => quickLook(pane) });
      if (one && one.type === 'f') items.push({ label: T('Comparer avec ') + (both ? T('l\'autre colonne') : isR ? T('la version locale') : T('la version du serveur')) + '…', icon: 'compare', fn: () => actCompare(pane, one) });
      if (one && one.type === 'f' && isR && !twin(t)) items.push({ label: T('Versions sauvegardées…'), icon: 'clock', fn: () => actBackups(pane, one) });
      if (one && one.type === 'd') items.push({ label: T('Calculer la taille'), icon: 'chart', fn: () => actDirSize(pane, one) });
      if (one && one.type === 'f') items.push({ label: T('Éditer dans EBSoftFTP'), icon: 'edit', kbd: '⌘E', fn: () => openEditor(pane, one) },
        { label: T('Ouvrir dans ') + extName(), icon: 'right', fn: () => openExternal(pane, one) },
        { label: T('Choisir l\'éditeur externe…'), icon: 'more', fn: chooseExternal });
      items.push({ label: both ? T('Copier vers l\'autre colonne') : isR ? T('Télécharger vers ') + HERE().toLowerCase() : T('Envoyer vers le serveur'), icon: both ? 'swap' : isR ? 'download' : 'upload', fn: () => transfer(t, pane.side, sel) });
      if (isR && !twin(t)) items.push({ label: T('Télécharger dans un autre dossier…'), icon: 'laptop', fn: () => downloadTo(t, sel) });
      const lk = linkItem(pane, sel, one); if (lk) items.push(lk);
      if (isR && !twin(t)) S.tabs.filter((x) => x !== t && x.session && !twin(x)).forEach((x) => items.push({ label: T('Copier vers ') + x.label, icon: 'swap', fn: () => serverCopy(t, sel, x) }));
      items.push('-');
      if (one) items.push({ label: T('Renommer…'), icon: 'edit', kbd: 'F2', fn: () => actRename(pane, one) });
      items.push({ label: sel.length > 1 ? T('Dupliquer les ') + sel.length + T(' éléments') : T('Dupliquer'), icon: 'copy', kbd: '⌘D', fn: () => actDuplicate(pane, sel) });
      items.push({ label: T('Droits d\'accès…'), icon: 'lock', fn: () => actChmod(pane, sel) });
      items.push({ label: T('Copier le chemin'), icon: 'copy', fn: () => navigator.clipboard.writeText(sel.map((s) => pjoin(pane.path, s.name)).join('\n')) });
      if (!isR && !ln && one) items.push({ label: S.info.win ? T('Afficher dans l\'Explorateur') : T('Afficher dans le Finder'), icon: 'search', fn: () => call('shell:reveal', p) });
      items.push('-', { label: isR || ln ? T('Supprimer…') : T('Mettre à la Corbeille…'), icon: 'trash', kbd: '⌘⌫', danger: true, fn: () => actDelete(pane, sel) }, '-');
    }
    items.push({ label: T('Nouveau dossier…'), icon: 'folderPlus', fn: () => actMkdir(pane, false) }, { label: T('Nouveau fichier…'), icon: 'filePlus', fn: () => actMkdir(pane, true) });
    if (isR) {
      items.push({ label: T('Envoyer des fichiers…'), icon: 'upload', fn: () => paneAct(pane, 'pick') });
      if (t.session.canTerminal) items.push({ label: T('Ouvrir le terminal ici'), icon: 'terminal', fn: () => openTermAt(t, one && one.type === 'd' ? p : pane.path) });
    } else if (!ln) items.push({ label: T('Choisir un dossier…'), icon: 'laptop', fn: () => call('dialog:pick', { dirs: true, defaultPath: pane.path }).then((r) => { if (r.length) load(pane, r[0].path); }) });
    items.push('-', { label: T('Actualiser'), icon: 'refresh', kbd: '⌘R', fn: () => load(pane) }, { label: S.hidden ? T('Masquer les fichiers cachés') : T('Afficher les fichiers cachés'), icon: 'eye', kbd: '⇧⌘.', fn: () => doCmd('hidden') });
    showMenu(x, y, items);
  }

  /* --------------------------------------------- évènements des panneaux */
  const main = $('#main');
  const paneOf = (target) => { const el = target.closest('.pane'); const t = tab(); return el && t && t.session ? t[el.dataset.side] : null; };
  const entryOf = (pane, target) => { const r = target.closest('[data-i]'); return r ? pane.vis[+r.dataset.i] : null; };

  main.addEventListener('mousedown', (e) => {
    const pane = paneOf(e.target); if (pane) setFocus(pane);
    const br = e.target.closest('.bridge');
    if (br && !e.target.closest('.bbtn') && S.layout === 'dual') {
      const panes = $('.panes'), rect = panes.getBoundingClientRect();
      const move = (ev) => { const l = Math.max(260, Math.min(rect.width - 312, ev.clientX - rect.left - 26)); S.split = +(l / (rect.width - 52 - l)).toFixed(3); panes.style.setProperty('--split', S.split + 'fr'); };
      const up = () => { removeEventListener('mousemove', move); removeEventListener('mouseup', up); savePref('split', S.split); fitTerm(); };
      addEventListener('mousemove', move); addEventListener('mouseup', up); e.preventDefault();
    }
  });
  main.addEventListener('click', (e) => {
    const w = e.target.closest('[data-wsite]');
    if (w) return connectSite(S.sites.find((s) => s.id === w.dataset.wsite));
    const d = e.target.closest('[data-do]'); if (d) return doCmd(d.dataset.do);
    const t = tab(); if (!t || !t.session) return;
    const bb = e.target.closest('.bbtn');
    if (bb) {
      if (bb.dataset.act === 'xup') return transfer(t, 'local', selected(t.local));
      if (bb.dataset.act === 'xdown') return transfer(t, 'remote', selected(t.remote));
      if (bb.dataset.act === 'auto') return toggleWatch(t);
      return syncModal(t);
    }
    const pane = paneOf(e.target); if (!pane) return;
    const a = e.target.closest('[data-act]'); if (a) return paneAct(pane, a.dataset.act, a);
    // l'icône de début et le « … » d'un chemin replié ouvrent la saisie manuelle
    const cr = e.target.closest('.crumb'); if (cr && cr.dataset.path) return load(pane, cr.dataset.path);
    if (e.target.closest('.crumbs')) { pane.editPath = true; return renderPane(pane); }
    const so = e.target.closest('[data-sort]');
    if (so) { const k = so.dataset.sort; pane.sort = { key: k, dir: pane.sort.key === k ? -pane.sort.dir : 1 }; return renderPane(pane); }
    if (!e.target.closest('.pane-body')) return;
    const en = entryOf(pane, e.target);
    if (!en) { if (pane.sel.size) { pane.sel.clear(); paintSel(pane); } return; }
    if (mod(e)) { if (pane.sel.has(en.name)) pane.sel.delete(en.name); else pane.sel.add(en.name); pane.anchor = en.name; }
    else if (e.shiftKey && pane.anchor) {
      const a0 = pane.vis.findIndex((x) => x.name === pane.anchor), b0 = pane.vis.indexOf(en);
      pane.sel = new Set(pane.vis.slice(Math.min(a0, b0), Math.max(a0, b0) + 1).map((x) => x.name));
    } else { pane.sel = new Set([en.name]); pane.anchor = en.name; }
    paintSel(pane);
  });
  main.addEventListener('dblclick', (e) => {
    const pane = paneOf(e.target); if (!pane || !e.target.closest('.pane-body')) return;
    if (e.target.closest('[data-up]')) return paneAct(pane, 'up');
    const en = entryOf(pane, e.target); if (en) openEntry(pane, en);
  });
  main.addEventListener('contextmenu', (e) => {
    const pane = paneOf(e.target); if (!pane || !e.target.closest('.pane-body')) return;
    e.preventDefault(); setFocus(pane);
    const en = entryOf(pane, e.target);
    if (!en && pane.sel.size) { pane.sel.clear(); paintSel(pane); }
    rowMenu(pane, en, e.clientX, e.clientY);
  });
  main.addEventListener('input', (e) => {
    if (!e.target.closest('.filter')) return;
    const pane = paneOf(e.target); pane.filter = e.target.value;
    e.target.closest('.filter').classList.toggle('has', !!pane.filter);
    fillBody(pane);
  });
  main.addEventListener('keydown', (e) => {
    if (e.target.classList.contains('path-input')) {
      const pane = paneOf(e.target);
      if (e.key === 'Enter') { let v = e.target.value.trim().replace(/^~(?=[\\/]|$)/, S.info.home) || '/'; if (isLoc(pane)) v = undisp(v); pane.editPath = false; load(pane, v.length > 1 ? v.replace(/\/+$/, '') : v); }
      else if (e.key === 'Escape') { pane.editPath = false; renderPane(pane); }
      e.stopPropagation();
    } else if (e.target.closest('.filter') && e.key === 'Escape') { const pane = paneOf(e.target); pane.filter = ''; renderPane(pane); }
  });
  main.addEventListener('focusout', (e) => {
    if (e.target.classList.contains('path-input')) { const pane = paneOf(e.target); if (pane && pane.editPath) { pane.editPath = false; setTimeout(() => renderPane(pane), 0); } }
  });

  // glisser-déposer
  main.addEventListener('dragstart', (e) => {
    const pane = paneOf(e.target); const en = pane && entryOf(pane, e.target);
    if (!en) return e.preventDefault();
    if (!pane.sel.has(en.name)) { pane.sel = new Set([en.name]); pane.anchor = en.name; paintSel(pane); }
    S.drag = { side: pane.side, ents: selected(pane), path: pane.path };
    e.dataTransfer.setData('application/x-ebftp', pane.side);
    e.dataTransfer.effectAllowed = 'copyMove';
  });
  main.addEventListener('dragend', (e) => {
    const d = S.drag; S.drag = null; clearDrop();
    // Relâché hors de la fenêtre (Finder, Bureau…) : l'application ne peut pas savoir où, elle demande donc le dossier.
    // Les coordonnées de fin de glisser ne sont pas fiables selon le système : on se fie d'abord au fait que le pointeur a quitté la fenêtre.
    const byPos = e.clientX < 0 || e.clientY < 0 || e.clientX > innerWidth || e.clientY > innerHeight || e.screenX < screenX || e.screenY < screenY || e.screenX > screenX + outerWidth || e.screenY > screenY + outerHeight;
    const out = dragOutside || (byPos && !(e.screenX === 0 && e.screenY === 0));
    dragOutside = false;
    const t = tab();
    if (!d || d.side !== 'remote' || !t || !t.session || twin(t)) return;
    // Rien n'a accepté le dépôt dans l'application : on demande au système où se trouve réellement le pointeur
    const none = !e.dataTransfer || e.dataTransfer.dropEffect === 'none';
    if (out) return void dropOutside(t, d.ents);
    if (none) call('win:cursorOut').then((o) => { if (o) dropOutside(t, d.ents); }).catch(() => {});
  });
  // Le pointeur est-il sorti de la fenêtre pendant le glisser ?
  let dragOutside = false;
  addEventListener('dragenter', () => { dragOutside = false; }, true);
  addEventListener('dragover', () => { dragOutside = false; }, true);
  addEventListener('dragleave', (e) => { if (S.drag && !e.relatedTarget && (e.clientX <= 0 || e.clientY <= 0 || e.clientX >= innerWidth - 1 || e.clientY >= innerHeight - 1)) dragOutside = true; }, true);
  // Déplace des éléments de la colonne dans un autre dossier du même serveur (ou du même disque)
  async function moveInto(pane, ents, dest) {
    let names = new Set();
    try { names = new Set((await call('fs:list', pane.sid, dest)).map((x) => x.name)); } catch (e) { return fail(e); }
    const clash = ents.filter((x) => names.has(x.name));
    if (clash.length) {
      const r = await confirmBox({ title: T('Déjà présent dans ') + (pbase(dest) || '/'), text: clash.slice(0, 5).map((x) => x.name).join(', ') + (clash.length > 5 ? '…' : '') + T(' : ces éléments sont laissés à leur place.'), ok: T('Déplacer les autres') });
      if (r !== 'ok') return;
    }
    const todo = ents.filter((x) => !names.has(x.name));
    let n = 0;
    for (const x of todo) {
      try { await call('fs:rename', pane.sid, pjoin(pane.path, x.name), pjoin(dest, x.name)); n++; } catch (e) { fail(e); break; }
    }
    if (n) toast(n + (n > 1 ? T(' éléments déplacés vers ') : T(' élément déplacé vers ')) + (pbase(dest) || '/'), 'ok');
    pane.sel.clear(); load(pane, null, true);
    // l'autre colonne affiche peut-être l'un des deux dossiers
    const o = pane.side === 'local' ? pane.tab.remote : pane.tab.local;
    if (o && o.sid === pane.sid && (o.path === dest || o.path === pane.path)) load(o, null, true);
  }
  function clearDrop() { $$('.pane.drop').forEach((p) => p.classList.remove('drop')); $$('.over').forEach((r) => r.classList.remove('over')); }
  function dropInfo(e) {
    const pane = paneOf(e.target); if (!pane) return null;
    const types = Array.from(e.dataTransfer.types);
    const internal = types.includes('application/x-ebftp') && S.drag;
    const external = !internal && types.includes('Files');
    if (external && pane.side !== 'remote') return null;
    if (!internal && !external) return null;
    // Cible : un dossier de la liste, ou un dossier du chemin affiché en haut de la colonne
    const crumb = e.target.closest('.crumb[data-path]');
    const row = !crumb && e.target.closest('[data-i]'); const en = row && pane.vis[+row.dataset.i];
    const folder = en && en.type === 'd' && en.name !== '..' ? en : null;
    const dest = crumb ? crumb.dataset.path : folder ? pjoin(pane.path, folder.name) : pane.path;
    // Même colonne : déplacement, seulement vers un autre dossier que celui affiché, et jamais dans lui-même
    const move = internal && S.drag.side === pane.side;
    if (move) {
      if (dest === pane.path || S.drag.path !== pane.path) return null;
      if (S.drag.ents.some((x) => { const p = pjoin(pane.path, x.name); return dest === p || dest.startsWith(p + '/'); })) return null;
    }
    return { pane, internal, move, row: crumb || (folder ? row : null), dest };
  }
  main.addEventListener('dragover', (e) => {
    const d = dropInfo(e); if (!d) return;
    e.preventDefault(); e.dataTransfer.dropEffect = d.move ? 'move' : 'copy';
    const el = paneEl(d.pane);
    $$('.over').forEach((r) => { if (r !== d.row) r.classList.remove('over'); });
    if (d.row) d.row.classList.add('over');
    el.classList.add('drop');
    el.dataset.drop = (d.move ? T('Déplacer vers ') : d.internal && d.pane.tab.left ? T('Copier vers ') : d.pane.side === 'remote' ? T('Envoyer vers ') : T('Télécharger vers ')) + (pbase(d.dest) || '/');
  });
  main.addEventListener('dragleave', (e) => { const el = e.target.closest('.pane'); if (el && !el.contains(e.relatedTarget)) clearDrop(); });
  main.addEventListener('drop', (e) => {
    const d = dropInfo(e); clearDrop(); if (!d) return;
    e.preventDefault();
    const t = d.pane.tab;
    if (d.move) moveInto(d.pane, S.drag.ents, d.dest);
    else if (d.internal) transfer(t, S.drag.side, S.drag.ents, d.dest);
    else uploadPaths(t, Array.from(e.dataTransfer.files).map((f) => window.api.pathFor(f)).filter(Boolean), d.dest);
    S.drag = null;
  });
  addEventListener('dragover', (e) => e.preventDefault());
  addEventListener('drop', (e) => e.preventDefault());

  /* ======================================================== synchronisation */
  function syncModal(t) {
    if (needDisk(t)) return;
    const st = { mode: 'up', useDate: true, res: null, busy: false, off: new Set() };
    const L = t.local.path, R = t.remote.path;
    const plan = (it) => {
      const s = it.state, m = st.mode;
      if (s === 'conflict') return ['skip', T('fichier d\'un côté, dossier de l\'autre')];
      if (m === 'up') return s === 'onlyLocal' || s === 'newerLocal' || s === 'diff' ? ['up'] : ['skip', s === 'onlyRemote' ? T('présent seulement sur le serveur') : T('plus récent sur le serveur')];
      if (m === 'down') return s === 'onlyRemote' || s === 'newerRemote' || s === 'diff' ? ['down'] : ['skip', s === 'onlyLocal' ? T('présent seulement sur ce poste') : T('plus récent sur ce poste')];
      if (s === 'onlyLocal' || s === 'newerLocal') return ['up'];
      if (s === 'onlyRemote' || s === 'newerRemote') return ['down'];
      return ['skip', T('tailles différentes, date inconnue')];
    };
    const todo = () => (st.res ? st.res.items.filter((it) => plan(it)[0] !== 'skip' && !st.off.has(it.rel)) : []);
    const body = () => {
      let h = '<div class="sync-paths"><div title="' + esc(disp(L)) + '">\u200e' + esc(disp(L)) + '</div>' + icon('swap', 18) + '<div title="' + esc(R) + '">\u200e' + esc(R) + '</div></div>' +
        '<div class="sync-top"><div class="seg">' + [['up', (S.info.win ? 'PC' : 'Mac') + T(' → Serveur')], ['down', T('Serveur → ') + (S.info.win ? 'PC' : 'Mac')], ['both', T('Dans les deux sens')]].map((m) => '<button class="' + (st.mode === m[0] ? 'on' : '') + '" data-mode="' + m[0] + '">' + m[1] + '</button>').join('') + '</div>' +
        '<label class="check"><input type="checkbox" data-date' + (st.useDate ? ' checked' : '') + T('>Comparer aussi les dates</label><span class="sp"></span>') +
        '<button class="btn" data-cmp' + (st.busy ? ' disabled' : '') + '>' + icon('refresh', 15) + (st.res ? T('Recomparer') : T('Comparer')) + '</button></div><div class="sync-list">';
      if (st.busy) h += T('<div class="pane-msg" style="position:static;height:120px"><div class="spinner"></div>Comparaison des deux dossiers…</div>');
      else if (!st.res) h += T('<div class="pane-msg" style="position:static;height:120px">Lancez la comparaison pour voir les écarts. Rien n\'est transféré avant votre validation.</div>');
      else if (!st.res.items.length) h += '<div class="pane-msg" style="position:static;height:120px"><div class="big">' + icon('check', 26) + T('</div>Les deux dossiers sont identiques (') + st.res.same + T(' fichiers).</div>');
      else st.res.items.forEach((it, i) => {
        const p = plan(it), skip = p[0] === 'skip';
        const size = it.isDir ? 'dossier' : fmtSize((p[0] === 'down' ? it.remote : it.local || it.remote).size);
        h += '<label class="srow"><input type="checkbox" data-i="' + i + '"' + (skip ? ' disabled' : st.off.has(it.rel) ? '' : ' checked') + '><span class="nm mono" title="' + esc(it.rel) + '">' + esc(it.rel) + '</span>' +
          '<span class="act ' + p[0] + '">' + (skip ? esc(p[1]) : icon(p[0] === 'up' ? 'upload' : 'download', 14) + (p[0] === 'up' ? T('Envoyer') : T('Télécharger'))) + '</span><span class="sz">' + size + '</span></label>';
      });
      return h + T('</div><p style="margin-top:10px;font-size:11.5px">La synchronisation ajoute et remplace des fichiers ; elle ne supprime jamais rien.') + (st.res ? ' ' + st.res.same + T(' fichiers déjà identiques.') : '') + '</p>';
    };
    const layer = pushLayer(T('<div class="modal wide"><div class="modal-head"><h2>Synchroniser les dossiers</h2><button class="ib" data-x>') + icon('x') + T('</button></div><div class="modal-body"></div><div class="modal-foot"><span class="sp"></span><button class="btn" data-x>Annuler</button><button class="btn primary" data-run></button></div></div>'), () => popLayer(layer));
    const draw = () => {
      const sc = $('.sync-list', layer), keep = sc ? sc.scrollTop : 0;
      $('.modal-body', layer).innerHTML = body();
      if ($('.sync-list', layer)) $('.sync-list', layer).scrollTop = keep;
      const n = todo().length, rb = $('[data-run]', layer);
      rb.innerHTML = icon('sync', 15) + T('Synchroniser') + (n ? ' ' + n + T(' élément') + (n > 1 ? 's' : '') : ''); rb.disabled = !n;
    };
    const compare = async () => {
      st.busy = true; st.off.clear(); draw();
      try { st.res = await call('sync:compare', t.session.id, L, R, { useDate: st.useDate }); } catch (e) { fail(e); }
      st.busy = false; if (layer.parentNode) draw();
    };
    layer.addEventListener('change', (e) => {
      if (e.target.dataset.date !== undefined) { st.useDate = e.target.checked; st.res = null; return draw(); }
      if (e.target.dataset.i) { const it = st.res.items[+e.target.dataset.i]; if (e.target.checked) st.off.delete(it.rel); else st.off.add(it.rel); draw(); }
    });
    layer.addEventListener('click', async (e) => {
      if (e.target.closest('[data-x]')) return popLayer(layer);
      const m = e.target.closest('[data-mode]'); if (m) { st.mode = m.dataset.mode; return draw(); }
      if (e.target.closest('[data-cmp]')) return compare();
      if (e.target.closest('[data-run]')) {
        const up = [], down = [];
        todo().forEach((it) => {
          const a = plan(it)[0], item = { isDir: it.isDir, size: ((a === 'up' ? it.local : it.remote) || {}).size || 0 };
          if (a === 'up') up.push(Object.assign(item, { src: pjoin(L, it.rel), dst: pjoin(R, it.rel) }));
          else down.push(Object.assign(item, { src: pjoin(R, it.rel), dst: pjoin(L, it.rel) }));
        });
        popLayer(layer);
        try {
          if (up.length) await call('xfer:enqueue', t.session.id, 'up', up);
          if (down.length) await call('xfer:enqueue', t.session.id, 'down', down);
          openDock('xfer');
        } catch (x) { fail(x); }
      }
    });
    draw(); compare();
  }

  /* ================================================================ éditeur */
  if (window.CodeMirror) {
    CodeMirror.defineSimpleMode('htaccess', {
      start: [
        { regex: /#.*/, token: 'comment' },
        { regex: /<\/?[A-Za-z]+/, token: 'tag' }, { regex: />/, token: 'tag' },
        { regex: /"(?:[^\\"]|\\.)*"?/, token: 'string' },
        { regex: /\[[A-Za-z0-9=,_\-!:.]+\]/, token: 'atom' },
        { regex: /%\{[A-Za-z_:0-9]+\}/, token: 'variable-2' },
        { regex: /\$\d|%\d/, token: 'variable-2' },
        { regex: /^\s*[A-Za-z][A-Za-z0-9]+/, token: 'keyword', sol: true },
        { regex: /\b(?:On|Off|All|None|granted|denied|from|env)\b/i, token: 'builtin' },
        { regex: /\b\d+\b/, token: 'number' }
      ],
      meta: { lineComment: '#' }
    });
  }
  function modeFor(name) {
    const n = name.toLowerCase(), x = extOf(n);
    if (/^\.ht(access|passwd)/.test(n) || /\.(conf|vhost)$/.test(n)) return ['htaccess', 'Apache'];
    const map = {
      php: ['application/x-httpd-php', 'PHP'], phtml: ['application/x-httpd-php', 'PHP'], html: ['htmlmixed', 'HTML'], htm: ['htmlmixed', 'HTML'], twig: ['htmlmixed', 'HTML'], vue: ['htmlmixed', 'HTML'],
      js: ['javascript', 'JavaScript'], mjs: ['javascript', 'JavaScript'], ts: [{ name: 'javascript', typescript: true }, 'TypeScript'], json: [{ name: 'javascript', json: true }, 'JSON'], map: [{ name: 'javascript', json: true }, 'JSON'],
      css: ['css', 'CSS'], scss: ['text/x-scss', 'SCSS'], less: ['text/x-less', 'LESS'], xml: ['xml', 'XML'], svg: ['xml', 'SVG'],
      sh: ['shell', 'Shell'], bash: ['shell', 'Shell'], zsh: ['shell', 'Shell'], yml: ['yaml', 'YAML'], yaml: ['yaml', 'YAML'], md: ['markdown', 'Markdown'],
      sql: ['sql', 'SQL'], py: ['python', 'Python'], ini: ['properties', 'INI'], env: ['properties', 'ENV'], properties: ['properties', 'Properties'], toml: ['properties', 'TOML']
    };
    if (n === '.env' || n.startsWith('.env.')) return ['properties', 'ENV'];
    return map[x] || [null, T('Texte')];
  }

  async function openEditor(pane, e) {
    const p = pjoin(pane.path, e.name);
    let text;
    try { text = await call('fs:read', pane.sid, p, e.size || 0); } catch (x) { return fail(x); }
    const mode = modeFor(e.name), crlf = /\r\n/.test(text), isR = pane.side === 'remote' || !!pane.tab.left;
    let clean = true;
    const layer = pushLayer(
      '<div class="editor"><div class="ed-head">' + fileIcon(family(e.name), 26) + '<div class="ed-title"><b>' + esc(e.name) + T('<span class="dirty" title="Modifications non enregistrées"></span></b><small>') + esc(isR ? srv(pane).label + T(' : ') + p : HERE() + T(' : ') + disp(p)) + '</small></div>' +
      T('<button class="btn ghost sm" data-wrap>Retour à la ligne</button><button class="btn primary" data-save>') + icon('save', 15) + T('Enregistrer <span style="opacity:.75;font-weight:500">') + kb('⌘S') + T('</span></button><button class="ib" data-x title="Fermer (Échap)">') + icon('x') + '</button></div>' +
      '<div class="ed-body"></div><div class="ed-foot"><span>' + mode[1] + T('</span><span data-pos>Ligne 1, colonne 1</span><span class="sp"></span><span>') + (crlf ? 'CRLF' : 'LF') + '</span><span>UTF-8</span><span>' + (isR ? T('Enregistrement direct sur le serveur') : T('Fichier local')) + '</span></div></div>',
      () => close());
    const ed = $('.editor', layer);
    const cm = CodeMirror($('.ed-body', layer), {
      value: text, mode: mode[0], lineNumbers: true, indentUnit: 4, tabSize: 4, indentWithTabs: /^\t/m.test(text),
      matchBrackets: true, autoCloseBrackets: true, styleActiveLine: true, lineWrapping: false,
      extraKeys: { 'Cmd-S': () => save(), 'Ctrl-S': () => save(), Esc: () => close() }
    });
    const mark = () => { ed.classList.toggle('is-dirty', !clean); };
    cm.on('change', () => { if (clean) { clean = false; mark(); } });
    cm.on('cursorActivity', () => { const c = cm.getCursor(); $('[data-pos]', layer).textContent = T('Ligne ') + (c.line + 1) + T(', colonne ') + (c.ch + 1); });
    let saving = false;
    async function save() {
      if (saving) return false; saving = true;
      const sb = $('[data-save]', layer); sb.disabled = true;
      try {
        await call('fs:write', pane.sid, p, cm.getValue(crlf ? '\r\n' : '\n'));
        clean = true; mark(); toast(e.name + T(' enregistré') + (isR ? T(' sur le serveur') : ''), 'ok'); refreshSoon(pane);
        saving = false; sb.disabled = false; return true;
      } catch (x) { fail(x); saving = false; sb.disabled = false; return false; }
    }
    async function close() {
      if (!clean) {
        const r = await confirmBox({ title: T('Enregistrer les modifications ?'), text: e.name + T(' a été modifié.'), ok: T('Enregistrer'), alt: T('Ne pas enregistrer') });
        if (!r) return cm.focus();
        if (r === 'ok' && !(await save())) return;
      }
      popLayer(layer);
    }
    layer.addEventListener('click', (ev) => {
      if (ev.target.closest('[data-save]')) save();
      else if (ev.target.closest('[data-x]')) close();
      else if (ev.target.closest('[data-wrap]')) { cm.setOption('lineWrapping', !cm.getOption('lineWrapping')); ev.target.closest('[data-wrap]').classList.toggle('ghost'); }
    });
    setTimeout(() => { cm.refresh(); cm.focus(); }, 30);
  }

  /* =================================================================== dock */
  const dock = $('#dock');
  dock.innerHTML = '<div class="dock-grip"></div><div class="dock-prog" style="width:0"></div><div class="dock-head"></div><div class="dock-body"><div class="xlist"></div><div class="term-wrap"></div><div class="logs"></div></div>';
  const dBody = $('.dock-body', dock), xList = $('.xlist', dock), termWrap = $('.term-wrap', dock), logsEl = $('.logs', dock);

  function openDock(which) { S.dock.open = true; if (which) S.dock.tab = which; renderDock(); }
  function renderDock() {
    dBody.style.display = S.dock.open ? '' : 'none';
    if (!S.dock.open) S.dock.full = false;
    document.body.classList.toggle('dockfull', !!S.dock.full);
    dBody.style.height = S.dock.full ? '' : S.dock.h + 'px';
    xList.style.display = S.dock.tab === 'xfer' ? '' : 'none';
    termWrap.style.display = S.dock.tab === 'term' ? '' : 'none';
    logsEl.style.display = S.dock.tab === 'log' ? '' : 'none';
    renderDockHead();
    if (S.dock.open) { if (S.dock.tab === 'xfer') renderXfer(); else if (S.dock.tab === 'log') renderLogs(); else showTerm(true); }
  }
  let headHtml = '';
  function renderDockHead() {
    const c = S.xfer.counts, act = (c.running || 0) + (c.pending || 0), busy = act || c.folders, tb = S.dock.tab, open = S.dock.open;
    const seg = (k, ic, label, extra) => '<button class="' + (tb === k && open ? 'on' : '') + '" data-dtab="' + k + '">' + icon(ic, 15) + label + (extra || '') + '</button>';
    let sum = '';
    if (act) sum = (S.xfer.paused ? T('En pause · ') : '') + act + T(' fichier') + (act > 1 ? 's' : '') + T(' restant') + frs(act) + ' · ' + fmtSize(S.xfer.bytesDone) + ' / ' + fmtSize(S.xfer.bytesTotal) + (S.xfer.speed ? ' · ' + fmtSize(S.xfer.speed) + '/s' : '');
    else if (c.folders) sum = (S.xfer.paused ? T('En pause · ') : '') + T('Exploration du dossier…');
    else if (c.error) sum = c.error + T(' échec') + (c.error > 1 ? 's' : '');
    else if (c.done) sum = c.done + T(' transfert') + (c.done > 1 ? 's' : '') + T(' terminé') + frs(c.done);
    let tools = '';
    // Toute la série d'un coup, visible aussi panneau replié ou sur un autre onglet
    if (busy) {
      const p = S.xfer.paused;
      tools += '<button class="xall" data-x="' + (p ? 'resume' : 'pause') + '" title="' + (p ? T('Reprendre tous les transferts') : T('Mettre en pause tous les transferts (les fichiers en cours reprendront où ils en étaient)')) + '">' + icon(p ? 'play' : 'pause', 14) + (p ? T('Reprendre') : T('Pause')) + '</button>' +
        '<button class="xall stop" data-x="cancel" title="' + T('Arrêter les fichiers en cours et vider la file d\'attente') + '">' + icon('x', 14) + (p ? T('Vider la file') : T('Tout annuler')) + '</button>';
    }
    if (open && tb === 'xfer') {
      if (c.error) tools += T('<button class="ib" data-x="retry" title="Relancer les échecs">') + icon('retry', 16) + '</button>';
      tools += T('<button class="ib" data-x="xcfg" title="Réglages : connexions simultanées, limite de débit">') + icon('gear', 16) + '</button>';
      if (c.done || c.error || c.canceled) tools += T('<button class="ib" data-x="clear" title="Effacer les transferts terminés">') + icon('broom', 16) + '</button>';
    } else if (open && tb === 'term' && tab() && tab().term) tools += T('<button class="ib" data-x="reterm" title="Nouveau terminal">') + icon('retry', 16) + '</button>';
    else if (open && tb === 'log') tools += T('<button class="ib" data-x="clearlog" title="Effacer le journal">') + icon('broom', 16) + '</button>';
    const html = '<div class="seg">' + seg('xfer', 'swap', T('Transferts'), act ? '<span class="count"></span>' : '') + seg('term', 'terminal', 'Terminal') + seg('log', 'log', T('Journal')) + '</div>' +
      '<span class="dock-sum"></span><span class="sp"></span>' + tools + (open ? '<button class="ib" data-x="full" title="' + (S.dock.full ? T('Quitter le plein écran') : T('Plein écran')) + ' (' + (S.info.win ? T('Ctrl+Maj+F') : '⇧⌘F') + ')">' + icon(S.dock.full ? 'shrink' : 'expand', 16) + '</button>' : '') + '<button class="ib" data-x="toggle" title="' + (open ? T('Replier') : T('Déplier')) + '">' + icon(open ? 'down' : 'up', 16) + '</button>';
    // Les boutons restent en place tant qu'ils ne changent pas : remplacés sous le pointeur, ils perdaient le clic
    if (html !== headHtml) { headHtml = html; $('.dock-head', dock).innerHTML = html; }
    $('.dock-sum', dock).textContent = sum;
    const cnt = $('.dock-head .count', dock); if (cnt) cnt.textContent = act;
    const pct = act && S.xfer.bytesTotal ? Math.max(2, 100 * S.xfer.bytesDone / S.xfer.bytesTotal) : 0;
    $('.dock-prog', dock).style.width = pct + '%';
  }
  // Lignes conservées d'une mise à jour à l'autre (5 par seconde) : seuls la barre et le texte changent.
  const xRows = new Map(); // id -> { el, key }
  let xOrder = [], xHold = false, xLate = false;
  function renderXfer() {
    if (!S.dock.open || S.dock.tab !== 'xfer') return;
    const jobs = S.xfer.jobs;
    if (!jobs.length) { xRows.clear(); xOrder = []; xList.innerHTML = '<div class="dock-empty" style="height:' + (S.dock.h - 2) + T('px">Aucun transfert. Glissez des fichiers d\'un panneau à l\'autre.</div>'); return; }
    if (!xRows.size) xList.innerHTML = '';
    const seen = new Set(jobs.map((j) => j.id));
    // Pointeur sur la liste : l'ordre est figé, pour qu'un bouton ne glisse pas sous la souris au moment du clic
    const frozen = xOrder.length && xList.matches(':hover');
    if (frozen) { const had = new Set(xOrder); xOrder = xOrder.concat(jobs.filter((j) => !had.has(j.id)).map((j) => j.id)); }
    else { xOrder = jobs.map((j) => j.id); xRows.forEach((r, id) => { if (!seen.has(id)) { r.el.remove(); xRows.delete(id); } }); }
    jobs.forEach((j) => {
      const pct = j.status === 'done' ? 100 : j.size ? Math.min(100, 100 * j.done / j.size) : (j.status === 'running' ? 50 : 0);
      const up = j.dir === 'up', s2s = j.dir === 's2s';
      const at = j.partial && j.size ? T(' à ') + Math.floor(100 * j.done / j.size) + ' %' : '';
      let stat = '', btn = '';
      if (j.status === 'running') stat = (j.resumed ? T('Reprise · ') : '') + fmtSize(j.done) + ' / ' + fmtSize(j.size) + (j.speed ? ' · ' + fmtSize(j.speed) + '/s' : '');
      else if (j.status === 'pending') stat = S.xfer.paused ? T('En pause') + at : T('En attente') + (at ? T(' (reprise') + at + ')' : '');
      else if (j.status === 'expanding') stat = T('Exploration du dossier…');
      else if (j.status === 'done') stat = T('Terminé · ') + fmtSize(j.size);
      else if (j.status === 'canceled') stat = T('Annulé');
      else stat = (j.error || T('Erreur')) + (at ? T(' — reprise possible') + at : '');
      if (j.status === 'running' || j.status === 'pending' || j.status === 'expanding') btn = '<button class="ib" data-cancel="' + j.id + T('" title="Annuler">') + icon('x', 14) + '</button>';
      else if (j.status === 'error' || j.status === 'canceled') btn = '<button class="ib" data-retry="' + j.id + T('" title="Relancer">') + icon('retry', 14) + '</button>';
      const ic = j.status === 'done' ? 'check' : j.status === 'error' ? 'alert' : s2s ? 'swap' : up ? 'upload' : 'download';
      let r = xRows.get(j.id);
      if (!r) { r = { el: document.createElement('div'), key: '' }; xRows.set(j.id, r); }
      if (r.key !== j.status) {
        r.key = j.status; r.el.className = 'xrow ' + j.status;
        r.el.innerHTML = '<span class="xdir">' + icon(ic, 14) + '</span><div class="xname"><b>' + esc(j.name) + (j.ai ? '<span class="xai" title="' + esc(T('Demandé par ') + j.ai) + '">' + T('IA') + '</span>' : '') + '</b><small>' + esc(j.label + (s2s ? T(' : ') : up ? ' ← ' : ' → ') + (j.dst.replace(/[\\/][^\\/]*$/, '') || '/')) + '</small></div><div class="bar"><i></i></div><div class="xstat"></div>' + btn;
      }
      $('.bar i', r.el).style.width = pct + '%';
      const st = $('.xstat', r.el); if (st.textContent !== stat) { st.textContent = stat; st.title = stat; }
    });
    let at = xList.firstElementChild;
    xOrder.forEach((id) => { const r = xRows.get(id); if (!r) return; if (r.el === at) at = at.nextElementSibling; else xList.insertBefore(r.el, at); });
  }
  // Bouton de souris enfoncé dans le panneau : l'affichage attend le relâchement, pour ne pas perdre le clic
  dock.addEventListener('pointerdown', () => { xHold = true; });
  const xFree = () => { if (xHold) setTimeout(() => { xHold = false; if (xLate) { xLate = false; renderDockHead(); renderXfer(); } }, 30); };
  ['pointerup', 'pointercancel', 'blur', 'dragend'].forEach((n) => window.addEventListener(n, xFree));
  xList.addEventListener('mouseleave', () => renderXfer());
  function renderLogs() {
    if (!S.dock.open || S.dock.tab !== 'log') return;
    const stick = dBody.scrollTop + dBody.clientHeight >= dBody.scrollHeight - 30;
    logsEl.innerHTML = S.logs.length ? S.logs.map((l) => '<div class="logl ' + l.level + '"><time>' + new Date(l.time).toLocaleTimeString(LOC) + '</time><span>' + esc(l.text) + '</span></div>').join('') : T('<div style="color:var(--faint)">Journal vide.</div>');
    if (stick) dBody.scrollTop = dBody.scrollHeight;
  }
  dock.addEventListener('click', (e) => {
    const dt = e.target.closest('[data-dtab]');
    if (dt) { if (S.dock.open && S.dock.tab === dt.dataset.dtab) S.dock.open = false; else { S.dock.open = true; S.dock.tab = dt.dataset.dtab; } return renderDock(); }
    const c = e.target.closest('[data-cancel]'); if (c) return call('xfer:cancel', +c.dataset.cancel);
    const r = e.target.closest('[data-retry]'); if (r) return call('xfer:retry', +r.dataset.retry);
    const x = e.target.closest('[data-x]'); if (!x) return;
    switch (x.dataset.x) {
      case 'toggle': S.dock.open = !S.dock.open; renderDock(); break;
      case 'full': S.dock.full = !S.dock.full; renderDock(); break;
      case 'pause': call('xfer:pause'); break;
      case 'resume': call('xfer:resume'); break;
      case 'cancel': call('xfer:cancel', 'all'); break;
      case 'retry': call('xfer:retry', 'all'); break;
      case 'clear': xOrder = []; call('xfer:clear'); break;
      case 'clearlog': S.logs = []; renderLogs(); break;
      case 'xcfg': xferSettings(); break;
      case 'reterm': { const t = tab(); if (t) { killTerm(t); openTermAt(t, t.remote.path); } break; }
    }
  });
  $('.dock-grip', dock).addEventListener('mousedown', (e) => {
    if (!S.dock.open) return;
    const y0 = e.clientY, h0 = S.dock.h;
    const move = (ev) => { S.dock.h = Math.max(110, Math.min(innerHeight - 260, h0 + y0 - ev.clientY)); dBody.style.height = S.dock.h + 'px'; fitTerm(); };
    const up = () => { removeEventListener('mousemove', move); removeEventListener('mouseup', up); savePref('dockH', S.dock.h); renderXfer(); };
    addEventListener('mousemove', move); addEventListener('mouseup', up); e.preventDefault();
  });

  /* ============================================================== terminal */
  function killTerm(t) {
    if (!t.term) return;
    if (t.term.id) call('term:close', t.term.id).catch(() => {});
    try { t.term.x.dispose(); } catch (e) {}
    t.term.host.remove(); t.term = null;
  }
  function fitTerm() {
    const t = tab();
    if (t && t.term && S.dock.open && S.dock.tab === 'term' && t.term.host.offsetWidth) { try { t.term.fit.fit(); } catch (e) {} }
  }
  function showTerm(autoOpen) {
    const t = tab();
    Array.from(termWrap.children).forEach((c) => c.remove());
    if (!S.dock.open || S.dock.tab !== 'term') return;
    if (!t || !t.session) { termWrap.innerHTML = '<div class="term-msg">' + icon('terminal', 28) + T('Connectez-vous à un serveur pour ouvrir un terminal SSH.</div>'); return; }
    if (!t.session.canTerminal) { termWrap.innerHTML = '<div class="term-msg">' + icon('terminal', 28) + '' + (twin(t) ? T('Pas de terminal pour la copie locale.') : T('Le terminal SSH n\'est pas disponible pour une connexion SMB.')) + '</div>'; return; }
    if (!t.term) { if (autoOpen) return openTermAt(t, t.remote.path); termWrap.innerHTML = '<div class="term-msg"><button class="btn primary" data-x="reterm">' + icon('terminal', 16) + T('Ouvrir un terminal sur ') + esc(t.label) + '</button></div>'; return; }
    termWrap.appendChild(t.term.host);
    requestAnimationFrame(() => { fitTerm(); t.term.x.focus(); });
  }
  async function openTermAt(t, cwd) {
    S.dock.open = true; S.dock.tab = 'term';
    if (t.term && t.term.id && !t.term.closed) {
      renderDock();
      window.api.termInput(t.term.id, ' cd -- \'' + cwd.replace(/'/g, '\'\\\'\'') + '\'\r');
      return;
    }
    killTerm(t);
    const host = document.createElement('div'); host.className = 'term-host';
    const x = new Terminal({ fontFamily: '"SF Mono", Menlo, Monaco, Consolas, "Cascadia Mono", monospace', fontSize: 12.5, lineHeight: 1.25, cursorBlink: true, scrollback: 8000, macOptionIsMeta: true, theme: termTheme() });
    const fit = new FitAddon.FitAddon(); x.loadAddon(fit);
    const term = t.term = { x, fit, host, id: null, closed: false };
    if (S.info.win) x.attachCustomKeyEventHandler((ev) => {
      // Ctrl+Maj+C / Ctrl+Maj+V : copier-coller, Ctrl+C restant l'interruption du shell
      if (ev.type !== 'keydown' || !ev.ctrlKey || !ev.shiftKey) return true;
      const k = ev.key.toLowerCase();
      if (k === 'c') { navigator.clipboard.writeText(x.getSelection()); return false; }
      if (k === 'v') { navigator.clipboard.readText().then((txt) => { if (txt && term.id) x.paste(txt); }); return false; }
      return true;
    });
    renderDock();
    x.open(host);
    try { fit.fit(); } catch (e) {}
    x.writeln(T('\x1b[2mConnexion SSH à ') + t.label + '…\x1b[0m');
    try {
      const id = await call('term:open', t.session.id, { cols: x.cols, rows: x.rows }, cwd);
      if (t.term !== term) { call('term:close', id); return; }
      term.id = id;
      x.onData((d) => window.api.termInput(id, d));
      x.onResize((s) => window.api.termResize(id, s.cols, s.rows));
      x.focus();
    } catch (e) {
      term.closed = true;
      x.writeln('\x1b[31m' + e.message + '\x1b[0m');
      if (!isSsh(t.session.protocol)) x.writeln(T('\x1b[2mLe terminal nécessite un accès SSH sur ce serveur (port ') + ((t.site && t.site.sshPort) || 22) + ').\x1b[0m');
    }
  }
  new ResizeObserver(() => fitTerm()).observe(termWrap);

  /* ============================================================ évènements */

  /* ================================= fin de transfert : son, animation, notification */
  S.fx = { sound: true, anim: true, notify: true };
  S.stats = { up: { bytes: 0, files: 0 }, down: { bytes: 0, files: 0 }, s2s: { bytes: 0, files: 0 }, maxSpeed: 0, sites: {}, batches: 0, since: Date.now() };
  let statsTimer = 0, actx = null, batch = null, lastPct = -2;
  const saveStats = () => { clearTimeout(statsTimer); statsTimer = setTimeout(() => savePref('stats', S.stats), 1500); };
  function beep(kind, force) {
    if (!S.fx.sound && !force) return;
    try {
      actx = actx || new AudioContext();
      const notes = kind === 'error' ? [[196, 0, 0.24], [147, 0.17, 0.34]] : [[659, 0, 0.16], [880, 0.11, 0.18], [1319, 0.22, 0.36]];
      notes.forEach((n) => {
        const o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime + n[1];
        o.type = kind === 'error' ? 'triangle' : 'sine'; o.frequency.value = n[0];
        g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.13, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + n[2]);
        o.connect(g); g.connect(actx.destination); o.start(t); o.stop(t + n[2] + 0.05);
      });
    } catch (e) {}
  }
  function confetti(force) {
    if ((!S.fx.anim && !force) || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const cv = document.createElement('canvas'); cv.className = 'confetti'; document.body.appendChild(cv);
    const w = cv.width = innerWidth, h = cv.height = innerHeight, ctx = cv.getContext('2d');
    const cs = getComputedStyle(document.documentElement), cols = [cs.getPropertyValue('--accent').trim(), cs.getPropertyValue('--accent-hot').trim(), '#19a974', '#ffd166', '#ffffff'];
    const dk = $('#dock').getBoundingClientRect(), ox = dk.left + dk.width / 2, oy = dk.top;
    const ps = Array.from({ length: 90 }, () => ({ x: ox + (Math.random() - 0.5) * 120, y: oy, vx: (Math.random() - 0.5) * 13, vy: -7 - Math.random() * 11, r: 3 + Math.random() * 4, c: cols[Math.floor(Math.random() * cols.length)], a: Math.random() * 6, s: (Math.random() - 0.5) * 0.4 }));
    const t0 = performance.now();
    const step = (now) => {
      const k = (now - t0) / 1700;
      if (k >= 1) return cv.remove();
      ctx.clearRect(0, 0, w, h); ctx.globalAlpha = k < 0.7 ? 1 : (1 - k) / 0.3;
      ps.forEach((p) => { p.vy += 0.32; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.a += p.s; ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a); ctx.fillStyle = p.c; ctx.fillRect(-p.r, -p.r / 2, p.r * 2, p.r); ctx.restore(); });
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  function fmtDur(ms) { const s = Math.round(ms / 1000); return s < 60 ? s + ' s' : Math.floor(s / 60) + ' min ' + String(s % 60).padStart(2, '0') + ' s'; }
  function trackXfer(snap) {
    const c = snap.counts, act = (c.running || 0) + (c.pending || 0);
    if (act) {
      clearTimeout(batchEnd);
      if (!batch) batch = { files: 0, bytes: 0, err0: c.error || 0, t: Date.now() };
      if (snap.speed > S.stats.maxSpeed) { S.stats.maxSpeed = snap.speed; saveStats(); }
      const pct = snap.bytesTotal ? Math.round(100 * Math.min(1, snap.bytesDone / snap.bytesTotal)) : 0;
      if (pct !== lastPct) { lastPct = pct; call('ui:progress', pct / 100).catch(() => {}); }
      return;
    }
    if (!batch) return;
    // On attend un instant : l'exploration d'un dossier peut relancer des transferts juste après
    clearTimeout(batchEnd); batchEnd = setTimeout(() => endBatch(S.xfer), 700);
  }
  let batchEnd = 0;
  function endBatch(snap) {
    const c = snap.counts;
    if ((c.running || 0) + (c.pending || 0) || !batch) return;
    const b = batch; batch = null; lastPct = -2;
    call('ui:progress', -1).catch(() => {});
    const errs = Math.max(0, (c.error || 0) - b.err0);
    if (!b.files && !errs) return; // tout a été annulé : rien à fêter
    S.stats.batches++; saveStats();
    const what = b.files + T(' fichier') + (b.files > 1 ? 's' : '') + ' · ' + fmtSize(b.bytes) + ' · ' + fmtDur(Date.now() - b.t);
    if (errs) { beep('error'); if (S.fx.notify) call('ui:notify', T('Transfert terminé avec ') + errs + T(' échec') + (errs > 1 ? 's' : ''), what).catch(() => {}); }
    else { beep('done'); confetti(); if (S.fx.notify) call('ui:notify', 'Transfert terminé', what).catch(() => {}); }
  }
  function statFile(d) {
    const k = d.kind === 'down' ? 'down' : d.kind === 's2s' ? 's2s' : 'up';
    S.stats[k].bytes += d.size || 0; S.stats[k].files++;
    const site = String(d.label || T('Autre')).split(' → ')[0] || T('Autre');
    const st = S.stats.sites[site] = S.stats.sites[site] || { bytes: 0, files: 0 };
    st.bytes += d.size || 0; st.files++;
    // un petit fichier peut être fini avant le premier point de situation : la série démarre ici
    if (!batch) batch = { files: 0, bytes: 0, err0: (S.xfer.counts && S.xfer.counts.error) || 0, t: Date.now() };
    batch.files++; batch.bytes += d.size || 0;
    saveStats();
  }
  function statsModal() {
    const s = S.stats, tot = s.up.bytes + s.down.bytes + s.s2s.bytes, n = s.up.files + s.down.files + s.s2s.files;
    const tile = (label, big, sub, ic) => '<div class="stat">' + icon(ic, 18) + '<b>' + big + '</b><span>' + label + '</span><small>' + sub + '</small></div>';
    const fl = (x) => x + T(' fichier') + (x > 1 ? 's' : '');
    const sites = Object.keys(s.sites).map((k) => [k, s.sites[k]]).sort((a, b) => b[1].bytes - a[1].bytes).slice(0, 8);
    const max = sites.length ? Math.max(1, sites[0][1].bytes) : 1;
    const layer = pushLayer(T('<div class="modal stats"><div class="modal-head"><h2>Statistiques</h2><button class="ib" data-x>') + icon('x') + '</button></div><div class="modal-body">' +
      '<div class="stat-grid">' + tile(T('Envoyé'), fmtSize(s.up.bytes), fl(s.up.files), 'upload') + tile(T('Téléchargé'), fmtSize(s.down.bytes), fl(s.down.files), 'download') +
      tile(T('Entre serveurs'), fmtSize(s.s2s.bytes), fl(s.s2s.files), 'swap') + tile(T('Débit record'), s.maxSpeed ? fmtSize(s.maxSpeed) + '/s' : '—', s.batches + T(' série') + (s.batches > 1 ? 's' : '') + T(' de transferts'), 'bolt') + '</div>' +
      T('<h3 class="set-h">Sites les plus utilisés</h3>') + (sites.length ? '<div class="stat-bars">' + sites.map((x) => '<div class="sbar"><span class="sn" title="' + esc(x[0]) + '">' + esc(x[0]) + '</span><span class="st"><i style="width:' + Math.max(2, Math.round(100 * x[1].bytes / max)) + '%"></i></span><span class="sv">' + fmtSize(x[1].bytes) + ' · ' + fl(x[1].files) + '</span></div>').join('') + '</div>'
        : T('<p class="muted">Aucun transfert enregistré pour l\'instant.</p>')) +
      T('<p class="muted">Au total ') + fmtSize(tot) + T(' en ') + fl(n) + T(', depuis le ') + new Date(s.since).toLocaleDateString(LOC) + T('. Ces chiffres restent sur ce poste.</p>') +
      T('</div><div class="modal-foot"><button class="btn ghost" data-reset>Remettre à zéro</button><span class="sp"></span><button class="btn" data-x>Fermer</button></div></div>'), () => popLayer(layer));
    layer.addEventListener('click', async (e) => {
      if (e.target.closest('[data-x]')) return popLayer(layer);
      if (e.target.closest('[data-reset]')) {
        if ((await confirmBox({ title: T('Remettre les statistiques à zéro ?'), text: T('Les compteurs repartiront de zéro.'), ok: T('Remettre à zéro'), danger: true })) !== 'ok') return;
        S.stats = { up: { bytes: 0, files: 0 }, down: { bytes: 0, files: 0 }, s2s: { bytes: 0, files: 0 }, maxSpeed: 0, sites: {}, batches: 0, since: Date.now() };
        savePref('stats', S.stats); popLayer(layer); statsModal();
      }
    });
  }

  /* ===================================================== taille d'un dossier */
  async function actDirSize(pane, en) {
    toast(T('Calcul de la taille de « ') + en.name + T(' »…'), '');
    try {
      const r = await call('fs:dirsize', pane.sid, pjoin(pane.path, en.name));
      en.size = r.size; en.sized = true; fillBody(pane);
      toast(T('« ') + en.name + T(' » : ') + fmtSize(r.size) + ' · ' + r.files + T(' fichier') + (r.files > 1 ? 's' : '') + ' · ' + r.dirs + T(' sous-dossier') + (r.dirs > 1 ? 's' : ''), 'ok');
    } catch (e) { fail(e); }
  }

  /* ============================================ copies gardées avant écrasement */
  async function actBackups(pane, en) {
    const remote = pjoin(pane.path, en.name);
    let list; try { list = await call('backup:list', pane.sid, remote); } catch (e) { return fail(e); }
    const rows = list.length ? '<div class="bk-list">' + list.map((b) => '<div class="bk"><span>' + new Date(b.date).toLocaleString(LOC) + '</span><span class="muted">' + fmtSize(b.size) + '</span><span class="sp"></span><button class="btn sm" data-restore="' + esc(b.file) + T('">Restaurer</button></div>')).join('') + '</div>'
      : T('<p class="muted">Aucune copie pour ce fichier.') + (S.xcfg.backup ? T(' Une copie sera gardée au prochain envoi qui l\'écrase.') : T(' Activez « Garder une copie du fichier distant avant de l\'écraser » dans Réglages → Transferts.')) + '</p>';
    const layer = pushLayer(T('<div class="modal small"><div class="modal-head"><h2>Versions sauvegardées</h2></div><div class="modal-body"><p>') + esc(en.name) + '</p>' + rows +
      T('</div><div class="modal-foot"><button class="btn ghost" data-open>Ouvrir le dossier</button><span class="sp"></span><button class="btn" data-x>Annuler</button></div></div>'), () => popLayer(layer));
    layer.addEventListener('click', async (e) => {
      if (e.target.closest('[data-x]')) return popLayer(layer);
      if (e.target.closest('[data-open]')) return call('backup:reveal', pane.sid, remote).catch(fail);
      const r = e.target.closest('[data-restore]'); if (!r) return;
      if ((await confirmBox({ title: T('Restaurer cette version ?'), text: T('Le fichier du serveur sera remplacé par la copie choisie.') + (S.xcfg.backup ? T(' La version actuelle sera d\'abord sauvegardée.') : ''), ok: T('Restaurer') })) !== 'ok') return;
      popLayer(layer);
      call('backup:restore', pane.sid, remote, r.dataset.restore).then(() => openDock('xfer')).catch(fail);
    });
  }

  /* ================================================== comparaison de fichiers */
  function diffLines(a, b) {
    let s = 0; while (s < a.length && s < b.length && a[s] === b[s]) s++;
    let ea = a.length, eb = b.length; while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) { ea--; eb--; }
    const n = ea - s, m = eb - s, ops = [];
    for (let i = 0; i < s; i++) ops.push(['=', i, i]);
    if (n * m > 6000000) { for (let i = s; i < ea; i++) ops.push(['-', i, -1]); for (let j = s; j < eb; j++) ops.push(['+', -1, j]); }
    else {
      const W = m + 1, T = new Uint32Array((n + 1) * W);
      for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) T[i * W + j] = a[s + i] === b[s + j] ? T[(i + 1) * W + j + 1] + 1 : Math.max(T[(i + 1) * W + j], T[i * W + j + 1]);
      let i = 0, j = 0;
      while (i < n && j < m) {
        if (a[s + i] === b[s + j]) { ops.push(['=', s + i, s + j]); i++; j++; }
        else if (T[(i + 1) * W + j] >= T[i * W + j + 1]) { ops.push(['-', s + i, -1]); i++; } else { ops.push(['+', -1, s + j]); j++; }
      }
      while (i < n) ops.push(['-', s + i++, -1]);
      while (j < m) ops.push(['+', -1, s + j++]);
    }
    for (let k = 0; ea + k < a.length; k++) ops.push(['=', ea + k, eb + k]);
    return ops;
  }
  async function actCompare(pane, en) {
    const t = pane.tab, other = pane.side === 'remote' ? t.local : t.remote;
    const twinEn = other.vis.find((x) => x.name === en.name && x.type === 'f');
    if (!twinEn) return toast(T('Aucun fichier « ') + en.name + T(' » dans l\'autre colonne : affichez-y le dossier qui le contient.'), '');
    const L = pane.side === 'local' ? [pane, en] : [other, twinEn], R = pane.side === 'remote' ? [pane, en] : [other, twinEn];
    let ta, tb;
    try { [ta, tb] = await Promise.all([call('fs:read', L[0].sid, pjoin(L[0].path, L[1].name), L[1].size), call('fs:read', R[0].sid, pjoin(R[0].path, R[1].name), R[1].size)]); } catch (e) { return fail(e); }
    const a = ta.replace(/\r\n/g, '\n').split('\n'), b = tb.replace(/\r\n/g, '\n').split('\n');
    const ops = diffLines(a, b);
    // regroupe en lignes côte à côte : une suppression suivie d'un ajout forme une ligne modifiée
    const rows = [];
    for (let i = 0; i < ops.length; i++) {
      const o = ops[i];
      if (o[0] === '=') { rows.push(['=', o[1], o[2]]); continue; }
      const dels = [], adds = [];
      while (i < ops.length && ops[i][0] !== '=') { (ops[i][0] === '-' ? dels : adds).push(ops[i]); i++; }
      i--;
      for (let k = 0; k < Math.max(dels.length, adds.length); k++) rows.push([dels[k] && adds[k] ? '~' : dels[k] ? '-' : '+', dels[k] ? dels[k][1] : -1, adds[k] ? adds[k][2] : -1]);
    }
    const changed = rows.filter((r) => r[0] !== '=').length;
    let h = '', run = 0;
    const flush = (idx) => { // replie les longues zones identiques
      if (run > 8) { const from = idx - run; rows.slice(from, from + 3).forEach(line); h += '<tr class="gap"><td colspan="4">' + (run - 6) + T(' lignes identiques</td></tr>'); rows.slice(idx - 3, idx).forEach(line); }
      else rows.slice(idx - run, idx).forEach(line);
      run = 0;
    };
    const line = (r) => { h += '<tr class="d' + ({ '=': 'e', '-': 'd', '+': 'a', '~': 'c' })[r[0]] + '"><td class="n">' + (r[1] >= 0 ? r[1] + 1 : '') + '</td><td class="l">' + (r[1] >= 0 ? esc(a[r[1]]) || '&nbsp;' : '') + '</td><td class="n">' + (r[2] >= 0 ? r[2] + 1 : '') + '</td><td class="r">' + (r[2] >= 0 ? esc(b[r[2]]) || '&nbsp;' : '') + '</td></tr>'; };
    rows.forEach((r, i) => { if (r[0] === '=') run++; else { flush(i); line(r); } });
    flush(rows.length);
    const lName = twin(t) ? T('Colonne de gauche') : HERE(), rName = twin(t) ? T('Colonne de droite') : t.label;
    const layer = pushLayer(T('<div class="modal diff"><div class="modal-head"><div style="flex:1"><h2>Comparer « ') + esc(en.name) + T(' »</h2><p>') + (changed ? changed + T(' ligne') + (changed > 1 ? 's' : '') + T(' différente') + frs(changed) : T('Les deux fichiers sont identiques')) + '</p></div><button class="ib" data-x>' + icon('x') + '</button></div>' +
      '<div class="diff-cols"><div>' + icon('laptop', 14) + esc(lName) + ' · ' + fmtDate(L[1].mtime) + '</div><div>' + icon('server', 14) + esc(rName) + ' · ' + fmtDate(R[1].mtime) + '</div></div>' +
      '<div class="modal-body diff-body"><table class="diff-t"><colgroup><col class="cn"><col><col class="cn"><col></colgroup>' + h + '</table></div>' +
      '<div class="modal-foot">' + (changed ? '<button class="btn" data-keep="l">' + icon('right', 15) + T('Garder la version de gauche</button><button class="btn" data-keep="r">') + icon('left', 15) + T('Garder la version de droite</button>') : '') + T('<span class="sp"></span><button class="btn" data-x>Annuler</button></div></div>'), () => popLayer(layer));
    layer.addEventListener('click', (e) => {
      if (e.target.closest('[data-x]')) return popLayer(layer);
      const k = e.target.closest('[data-keep]'); if (!k) return;
      popLayer(layer);
      if (k.dataset.keep === 'l') transfer(t, 'local', [L[1]], R[0].path); else transfer(t, 'remote', [R[1]], L[0].path);
    });
  }

  window.api.on('log', (l) => { S.logs.push(l); if (S.logs.length > 600) S.logs.splice(0, 100); renderLogs(); });
  window.api.on('xfer:update', (snap) => { S.xfer = snap; if (xHold) xLate = true; else { renderDockHead(); renderXfer(); } trackXfer(snap); });
  window.api.on('xfer:done', (d) => {
    if (d.file) statFile(d);
    S.tabs.forEach((t) => {
      if (!t.session) return;
      if (t.left && t.left.session.id === d.sessionId && d.dir === 'up' && pdir(d.dst) === t.local.path) refreshSoon(t.local);
      if (t.session.id !== d.sessionId || (d.dir !== 'up' && t.left)) return;
      const pane = d.dir === 'up' ? t.remote : t.local;
      if (pdir(d.dst) === pane.path) refreshSoon(pane);
    });
  });
  window.api.on('term:data', (d) => { const t = S.tabs.find((x) => x.term && x.term.id === d.id); if (t) t.term.x.write(d.data); });
  window.api.on('term:exit', (d) => { const t = S.tabs.find((x) => x.term && x.term.id === d.id); if (t) { t.term.closed = true; t.term.x.writeln(kb(T('\r\n\x1b[2m[session terminée — ⌘T pour en ouvrir une nouvelle]\x1b[0m'))); } });
  window.api.on('ext:saved', (d) => {
    if (d.error) toast(T('Renvoi de ') + d.name + T(' impossible : ') + d.error, 'error'); else toast(d.name + T(' renvoyé sur le serveur'), 'ok');
    S.tabs.forEach((t) => { if (t.session && t.session.id === d.sid && pdir(d.path) === t.remote.path) refreshSoon(t.remote); if (t.left && t.left.session.id === d.sid && pdir(d.path) === t.local.path) refreshSoon(t.local); });
  });
  window.api.on('theme', (d) => { sysDark = d.dark; applyTheme(); });

  /* ================================================= assistants IA (MCP) */
  // Section des réglages. Elle s'applique tout de suite : relier une IA puis oublier « Appliquer » ne servirait à rien.
  async function mcpSection(box) {
    let m;
    try { m = await call('mcp:get'); } catch (e) { box.innerHTML = '<div class="field"><small>' + esc(e.message) + '</small></div>'; return; }
    const s = m.settings;
    const save = async () => { try { Object.assign(s, await call('mcp:set', s)); } catch (e) { fail(e); } };
    const ck = (k, label, on) => '<label class="check"><input type="checkbox" data-mk="' + k + '"' + (on ? ' checked' : '') + '>' + esc(label) + '</label>';
    const NAMES = { claude: 'Claude', code: 'Claude Code', codex: 'ChatGPT · Codex' };
    const row = (key) => {
      const c = m.clients[key], off = m.clients.blocked ? ' disabled' : '';
      const state = c.error ? '<em class="err">' + esc(c.error) + '</em>' : c.added ? (c.current ? '<em class="on">' + T('relié') + '</em>' : '<em class="warn">' + T('à mettre à jour') + '</em>') : '<em>' + (c.found ? T('non relié') : T('non détecté sur ce poste')) + '</em>';
      let b = '';
      if (key === 'code' && !c.cli) b = '<button type="button" class="btn sm" data-mcopy="code">' + T('Copier la commande') + '</button>';
      else if (c.added && c.current) b = '<button type="button" class="btn sm ghost" data-mdel="' + key + '">' + T('Retirer') + '</button>';
      else b = '<button type="button" class="btn sm" data-madd="' + key + '"' + off + '>' + (c.added ? T('Mettre à jour') : T('Ajouter')) + '</button>' + (c.added ? '<button type="button" class="btn sm ghost" data-mdel="' + key + '">' + T('Retirer') + '</button>' : '');
      return '<div class="set-row mcp-cl"><span class="set-val">' + NAMES[key] + state + '</span>' + b + '</div>';
    };
    const draw = () => {
      let h = '<div class="field">' + ck('enabled', T('Autoriser les assistants IA à utiliser EBSoftFTP'), s.enabled) +
        '<small>' + T('Avec le protocole MCP, une IA comme Claude ou ChatGPT peut parcourir vos sites, comparer, envoyer et télécharger des fichiers à votre demande. Elle désigne un site par son nom et ne reçoit jamais vos mots de passe. Ces réglages s\'appliquent tout de suite.') + '</small></div>';
      if (s.enabled) {
        const relay = s.mode !== 'direct';
        h += '<div class="field"><label>' + T('Mode') + '</label><div class="seg" data-mseg="mode">' + [['relay', T('Relais : dans cette fenêtre')], ['direct', T('Direct : en arrière-plan')]].map((o) => '<button type="button" data-v="' + o[0] + '" class="' + (s.mode === o[0] ? 'on' : '') + '">' + o[1] + '</button>').join('') + '</div><small>' +
          (relay ? T('EBSoftFTP doit être ouvert. Le site s\'ouvre dans un onglet, les transferts de l\'IA s\'affichent en bas avec la marque « IA » et vous pouvez les arrêter.') : T('L\'IA travaille sans cette fenêtre, même quand EBSoftFTP est fermé. Rien ne s\'affiche ici et EBSoftFTP ne demande aucune confirmation : seul le journal garde la trace de ce qui a été fait.')) + '</small></div>';
        if (relay) h += '<div class="field">' + ck('confirm', T('Me demander confirmation avant chaque modification'), s.confirm) + '</div>';
        h += '<div class="field mcp-allow"><label>' + T('L\'IA peut') + '</label>' + ck('a.write', T('Modifier : envoyer, télécharger, écrire, renommer, synchroniser'), s.allow.write) + ck('a.delete', T('Supprimer des fichiers et des dossiers'), s.allow.delete) +
          ck('a.ssh', T('Exécuter des commandes SSH sur les serveurs'), s.allow.ssh) + ck('a.sites', T('Créer, modifier et supprimer les sites et les favoris'), s.allow.sites) + ck('a.local', T('Lire et modifier directement les fichiers de ce poste'), s.allow.local) +
          '<small>' + T('La lecture (parcourir, lire, comparer) est toujours permise sur les sites ouverts à l\'IA.') + '</small></div>';
        const some = Array.isArray(s.sites);
        h += '<div class="field"><label>' + T('Sites ouverts à l\'IA') + '</label><div class="seg" data-mseg="sites">' + [['all', T('Tous les sites')], ['some', T('Seulement ceux que je choisis')]].map((o) => '<button type="button" data-v="' + o[0] + '" class="' + ((o[0] === 'some') === some ? 'on' : '') + '">' + o[1] + '</button>').join('') + '</div>' +
          (some ? '<div class="mcp-sites">' + (S.sites.length ? S.sites.map((x) => '<label class="check"><input type="checkbox" data-msite="' + esc(x.id) + '"' + (s.sites.includes(x.id) ? ' checked' : '') + '>' + esc(x.name || x.host) + '</label>').join('') : '<small>' + T('Aucun site enregistré.') + '</small>') + '</div>' : '') + '</div>';
        h += '<div class="field"><label>' + T('Relier une IA à EBSoftFTP') + '</label>' + row('claude') + row('code') + row('codex') +
          (m.clients.blocked ? '<small class="err">' + esc(m.clients.blocked) + '</small>' : '<small>' + T('Après un ajout, quittez puis rouvrez l\'application d\'IA pour qu\'elle voie EBSoftFTP. Pour un autre client MCP, copiez la configuration.') + '</small>') + '</div>';
      }
      h += '<div class="field"><div class="set-row">' + (s.enabled ? '<button type="button" class="btn sm" data-mcopy="json">' + T('Copier la configuration') + '</button>' : '') + '<span class="sp"></span><button type="button" class="btn sm" data-mjournal>' + T('Journal des actions…') + '</button><button type="button" class="btn sm" data-mdoc>' + T('Documentation') + '</button></div></div>';
      box.innerHTML = h;
    };
    box.addEventListener('change', async (e) => {
      const el = e.target;
      if (el.dataset.mk) { const k = el.dataset.mk; if (k.indexOf('a.') === 0) s.allow[k.slice(2)] = el.checked; else s[k] = el.checked; await save(); draw(); }
      else if (el.dataset.msite) { const set = new Set(Array.isArray(s.sites) ? s.sites : []); if (el.checked) set.add(el.dataset.msite); else set.delete(el.dataset.msite); s.sites = [...set]; await save(); }
    });
    box.addEventListener('click', async (e) => {
      const sb = e.target.closest('[data-mseg] button');
      if (sb) {
        if (sb.parentNode.dataset.mseg === 'mode') s.mode = sb.dataset.v;
        else s.sites = sb.dataset.v === 'all' ? 'all' : (Array.isArray(s.sites) ? s.sites : S.sites.map((x) => x.id));
        await save(); return draw();
      }
      const add = e.target.closest('[data-madd]'), del = e.target.closest('[data-mdel]'), cp = e.target.closest('[data-mcopy]');
      try {
        if (add) { m.clients = await call('mcp:add', add.dataset.madd); draw(); toast(T('EBSoftFTP est relié à ') + NAMES[add.dataset.madd] + T('. Quittez puis rouvrez cette application pour qu\'elle le voie.'), 'ok'); }
        else if (del) { m.clients = await call('mcp:remove', del.dataset.mdel); draw(); toast(T('EBSoftFTP est retiré de ') + NAMES[del.dataset.mdel], 'ok'); }
        else if (cp) { await navigator.clipboard.writeText(cp.dataset.mcopy === 'code' ? m.clients.code.manual : m.clients.json); toast(cp.dataset.mcopy === 'code' ? T('Commande copiée : collez-la dans un terminal') : T('Configuration copiée'), 'ok'); }
        else if (e.target.closest('[data-mjournal]')) mcpJournal();
        else if (e.target.closest('[data-mdoc]')) await call('mcp:doc');
      } catch (x) { fail(x); }
    });
    draw();
  }
  async function mcpJournal() {
    const rows = await call('mcp:journal').catch(() => []);
    const args = (r) => Object.keys(r.args || {}).map((k) => k + '=' + (typeof r.args[k] === 'string' ? r.args[k] : JSON.stringify(r.args[k]))).join('  ');
    const layer = pushLayer('<div class="modal wide"><div class="modal-head"><h2>' + T('Journal des actions des IA') + '</h2><button class="ib" data-x>' + icon('x') + '</button></div><div class="modal-body"><div class="sync-list mcp-journal">' +
      (rows.length ? rows.map((r) => '<div class="jrow' + (r.ok ? '' : ' err') + '"><time>' + new Date(r.time).toLocaleString(LOC, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }) + '</time><b>' + esc(r.client) + '</b><span class="mono">' + esc(r.tool) + '</span><span class="ja" title="' + esc(args(r) + (r.error ? ' — ' + r.error : '')) + '">' + esc(r.error ? r.error : args(r)) + '</span><em>' + (r.mode === 'direct' ? T('direct') : T('relais')) + '</em></div>').join('')
        : '<div class="pane-msg" style="position:static;height:120px">' + T('Aucune action d\'IA pour l\'instant.') + '</div>') +
      '</div><p style="margin-top:10px;font-size:11.5px">' + T('Chaque appel d\'une IA est noté ici, sans mot de passe ni contenu de fichier. Les lignes en rouge ont été refusées ou ont échoué.') + '</p></div><div class="modal-foot"><button class="btn ghost" data-clear>' + T('Effacer le journal') + '</button><span class="sp"></span><button class="btn primary" data-x>' + T('Fermer') + '</button></div></div>', () => popLayer(layer));
    layer.addEventListener('click', async (e) => {
      if (e.target.closest('[data-x]')) return popLayer(layer);
      if (e.target.closest('[data-clear]')) { await call('mcp:journalClear').catch(fail); popLayer(layer); toast(T('Journal effacé'), 'ok'); }
    });
  }
  /* Demandes venues d'une IA en mode relais (voir main/mcp.js) */
  const mcpAsk = new Map();
  const mcpPanes = (sid) => { const out = []; S.tabs.forEach((t) => { if (!t.session) return; if (t.remote && t.remote.sid === sid) out.push(t.remote); if (t.local && t.local.sid === sid) out.push(t.local); }); return out; };
  window.api.on('mcp:confirm', (q) => {
    const done = (v) => { mcpAsk.delete(q.id); popLayer(layer); call('mcp:reply', q.id, v).catch(() => {}); };
    const layer = pushLayer('<div class="modal small mcp-ask"><div class="modal-head"><h2>' + esc(q.client) + T(' demande votre accord') + '</h2></div><div class="modal-body"><p><b>' + esc(q.title) + '</b></p><pre class="mcp-lines">' + esc((q.lines || []).join('\n')) + '</pre>' +
      '<p class="mcp-note">' + T('Cette action est demandée par une IA reliée à EBSoftFTP. Sans réponse dans les 3 minutes, elle est refusée.') + '</p></div>' +
      '<div class="modal-foot"><button class="btn ghost" data-v="always">' + T('Autoriser pendant ') + q.minutes + ' min</button><span class="sp"></span><button class="btn" data-v="">' + T('Refuser') + '</button><button class="btn ' + (q.danger ? 'danger' : 'primary') + '" data-v="ok">' + T('Autoriser') + '</button></div></div>', () => done(null));
    layer.addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b) done(b.dataset.v || null); });
    mcpAsk.set(q.id, layer);
    const no = $('[data-v=""]', layer); no.tabIndex = 0; no.focus(); // Entrée ne doit pas valider par mégarde
  });
  window.api.on('mcp:cancel', (id) => { const l = mcpAsk.get(id); if (l) { mcpAsk.delete(id); popLayer(l); } });
  window.api.on('mcp:open', async (q) => {
    const answer = (v) => call('mcp:reply', q.id, v).catch(() => {});
    try {
      S.sites = await call('sites:list');
      const site = S.sites.find((x) => x.id === q.siteId);
      if (!site) return answer({ error: 'Site not found.' });
      const find = () => S.tabs.find((t) => t.site && t.site.id === site.id && t.session && !twin(t));
      if (!find()) { S.connErr = ''; await connectSite(site); }
      const t = find();
      answer(t ? { id: t.session.id } : { error: S.connErr || 'Connection cancelled in EBSoftFTP.' });
    } catch (e) { answer({ error: e.message }); }
  });
  window.api.on('mcp:closeTab', (q) => { const t = S.tabs.find((x) => x.session && x.session.id === q.sid); if (t) closeTab(t.id); call('mcp:reply', q.id, true).catch(() => {}); });
  window.api.on('mcp:show', (q) => {
    const t = S.tabs.find((x) => x.session && x.session.id === q.sid);
    if (!t) return call('mcp:reply', q.id, { error: 'No tab shows this site.' }).catch(() => {});
    activate(t.id); load(t.remote, q.path);
    call('mcp:reply', q.id, {}).catch(() => {});
  });
  window.api.on('mcp:changed', (d) => mcpPanes(d.sid).forEach((p) => { if (p.path === d.dir) refreshSoon(p); }));
  window.api.on('mcp:sites', async () => { try { S.sites = await call('sites:list'); renderSidebar(); } catch (e) {} });
  window.api.on('mcp:prefs', (d) => {
    if (d.bookmarks) S.bookmarks = d.bookmarks;
    if (d.favNames) S.favNames = d.favNames;
    if (d.xfer) S.xcfg = Object.assign(S.xcfg, d.xfer);
    renderSidebar(); const t = tab(); if (t && t.session) renderMain();
  });
  window.api.on('mcp:xfer', () => { if (!S.dock.open || S.dock.tab !== 'xfer') openDock('xfer'); });

  window.api.on('menu', doCmd);

  function doCmd(cmd) {
    const t = tab();
    switch (cmd) {
      case 'new-site': return siteEditor();
      case 'quick': return quickModal();
      case 'local-copy': return openLocal();
      case 'theme': return cycleTheme();
      case 'settings': return settingsModal();
      case 'about': return aboutModal();
      case 'update': return S.update ? updateModal(S.update) : checkUpdate(true);
      case 'stats': return statsModal();
      case 'dock-full': if (!S.dock.open) { S.dock.open = true; S.dock.full = true; } else S.dock.full = !S.dock.full; return renderDock();
      case 'toggle-side': S.sideHidden = !S.sideHidden; document.body.classList.toggle('noside', S.sideHidden); savePref('sideHidden', S.sideHidden); return renderTopbar();
      case 'home': return activate(null);
      case 'close-tab': if (topLayer()) { const l = topLayer(); if (l.onEsc) l.onEsc(); } else if (t) closeTab(t.id); return;
      case 'swap': S.swap = !S.swap; savePref('swap', S.swap); renderTopbar(); if (t && t.session) renderMain(); return;
      case 'layout-dual': case 'layout-stack': case 'layout-remote':
        S.layout = cmd.slice(7); savePref('layout', S.layout); renderTopbar(); if (t && t.session) renderMain(); return;
      case 'refresh': if (t && t.session) { load(t.local); load(t.remote); } return;
      case 'hidden': S.hidden = !S.hidden; savePref('hidden', S.hidden); if (t && t.session) { renderPane(t.local); renderPane(t.remote); } return;
      case 'terminal': if (t && t.session && t.session.canTerminal) { if (S.dock.open && S.dock.tab === 'term' && t.term && !t.term.closed) { S.dock.open = false; renderDock(); } else openTermAt(t, t.remote.path); } else openDock('term'); return;
      case 'transfers': if (S.dock.open && S.dock.tab === 'xfer') { S.dock.open = false; renderDock(); } else openDock('xfer'); return;
    }
  }

  document.addEventListener('keydown', (e) => {
    if (ql && topLayer() === ql.layer) {
      if (e.key === ' ' || e.key === 'Escape') { e.preventDefault(); closeQl(); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); moveSel(ql.pane, e.key === 'ArrowDown' ? 1 : -1, false); quickLook(ql.pane); }
      else if (e.key === 'Enter') { e.preventDefault(); const en = ql.entry, pn = ql.pane; closeQl(); openEntry(pn, en); }
      return;
    }
    const layer = topLayer();
    if (layer) { if (e.key === 'Escape' && !e.target.closest('.CodeMirror')) { e.preventDefault(); if (layer.onEsc) layer.onEsc(); } return; }
    if (e.key === 'Escape') hideMenu();
    const tg = e.target;
    // Windows : pas de barre de menus, les raccourcis globaux sont traités ici (sauf dans le terminal, où Ctrl appartient au shell)
    if (S.info.win && e.ctrlKey && !e.altKey && !tg.closest('.term-host')) {
      const k = e.key.toLowerCase();
      const cmd = e.shiftKey ? { '.': 'hidden', ';': 'hidden', f: 'dock-full' }[k] : { n: 'new-site', b: 'toggle-side', k: 'quick', l: 'local-copy', ',': 'settings', w: 'close-tab', 1: 'layout-dual', 2: 'layout-stack', 3: 'layout-remote', r: 'refresh', t: 'terminal', j: 'transfers' }[k];
      if (cmd) { e.preventDefault(); return doCmd(cmd); }
    }
    if (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA' || tg.closest('.term-host')) return;
    const pane = focusPane(); if (!pane) return;
    const t = pane.tab, sel = selected(pane);
    const move = (d) => moveSel(pane, d, e.shiftKey);
    if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
    else if (e.key === 'Enter' && sel.length === 1) { e.preventDefault(); openEntry(pane, sel[0]); }
    else if (e.key === ' ' && sel.length === 1) { e.preventDefault(); quickLook(pane); }
    else if ((e.key === 'Backspace' && mod(e)) || e.key === 'Delete') { e.preventDefault(); actDelete(pane, sel); }
    else if (e.key === 'Backspace') { e.preventDefault(); paneAct(pane, 'up'); }
    else if (e.key === 'd' && mod(e) && sel.length) { e.preventDefault(); actDuplicate(pane, sel); }
    else if (e.key === 'a' && mod(e)) { e.preventDefault(); pane.sel = new Set(pane.vis.map((x) => x.name)); paintSel(pane); }
    else if (e.key === 'F2' && sel.length === 1) { e.preventDefault(); actRename(pane, sel[0]); }
    else if (e.key === 'Tab' && S.layout !== 'remote') { e.preventDefault(); setFocus(t[pane.side === 'local' ? 'remote' : 'local']); }
    else if (e.key === 'e' && mod(e) && sel.length === 1 && sel[0].type === 'f') { e.preventDefault(); openEditor(pane, sel[0]); }
    else if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && mod(e) && sel.length) { e.preventDefault(); if ((e.key === 'ArrowRight') === (pane.side === 'local')) transfer(t, pane.side, sel); }
  });

  /* ============================================================ mises à jour */
  let updBusy = false;
  async function checkUpdate(manual) {
    if (updBusy) return; updBusy = true;
    try {
      if (manual) toast(T('Recherche d\'une mise à jour…'), '');
      const r = await call('update:check');
      S.update = r.newer ? r : null;
      document.body.classList.toggle('has-update', !!S.update);
      if (!r.newer) { if (manual) toast('EBSoftFTP ' + r.current + T(' est la dernière version.'), 'ok'); return; }
      // au démarrage : une seule annonce par version, discrète ; ensuite la pastille suffit
      if (!manual) {
        if ((await call('prefs:get', 'updSeen')) === r.latest) return;
        savePref('updSeen', r.latest);
        return toast(T('La version ') + r.latest + T(' est disponible.'), 'ok', { label: T('Voir'), fn: () => updateModal(r) });
      }
      updateModal(r);
    } catch (e) { if (manual) toast(e.message, 'error'); }
    finally { updBusy = false; }
  }
  function updateModal(r) {
    const notes = (!FR && r.notesEn) || r.notes;
    const layer = pushLayer(T('<div class="modal small upd"><div class="modal-head"><h2>Mise à jour disponible</h2></div><div class="modal-body">') +
      T('<p>La version <b>') + esc(r.latest) + T('</b> est disponible') + (r.size ? ' (' + fmtSize(r.size) + ')' : '') + T('. Vous utilisez la version ') + esc(r.current) + '.</p>' +
      (notes ? '<div class="upd-notes">' + esc(notes) + '</div>' : '') +
      T('<p class="muted">Le téléchargement s\'ouvre dans votre navigateur. Quittez EBSoftFTP avant d\'installer la nouvelle version : vos sites et réglages sont conservés.</p></div>') +
      T('<div class="modal-foot"><span class="sp"></span><button class="btn ghost" data-x>Plus tard</button><button class="btn primary" data-go>Télécharger</button></div></div>'), () => popLayer(layer));
    layer.addEventListener('click', (e) => {
      if (e.target.closest('[data-x]')) return popLayer(layer);
      if (e.target.closest('[data-go]')) { call('update:open', r.url).catch(fail); popLayer(layer); }
    });
  }

  /* ============================================================== démarrage */
  async function init() {
    S.info = await call('app:info'); sysDark = S.info.dark;
    document.body.classList.toggle('win', !!S.info.win);
    const [sites, theme, layout, hidden, bookmarks, lastLocal, split, dockH, lastQuick, xcfg, extEditor, lastLocal2, lastDown, skin, zoom, sideHidden, fx, stats, accent, bg, swap, favNames] = await Promise.all([
      call('sites:list'), call('prefs:get', 'theme'), call('prefs:get', 'layout'), call('prefs:get', 'hidden'), call('prefs:get', 'bookmarks'),
      call('prefs:get', 'lastLocal'), call('prefs:get', 'split'), call('prefs:get', 'dockH'), call('prefs:get', 'lastQuick'), call('prefs:get', 'xfer'), call('prefs:get', 'extEditor'), call('prefs:get', 'lastLocal2'), call('prefs:get', 'lastDown'), call('prefs:get', 'skin'), call('prefs:get', 'zoom'), call('prefs:get', 'sideHidden'), call('prefs:get', 'fx'), call('prefs:get', 'stats'), call('prefs:get', 'accent'), call('prefs:get', 'bg'), call('prefs:get', 'swap'), call('prefs:get', 'favNames')]);
    S.sites = sites; S.theme = theme || 'auto'; S.layout = layout || 'dual'; S.hidden = hidden !== false;
    S.bookmarks = bookmarks || {}; S.lastLocal = lastLocal || ''; S.split = split || 1; S.dock.h = dockH || 230; S.lastQuick = lastQuick || ''; S.xcfg = Object.assign(S.xcfg, xcfg || {}); S.extEditor = extEditor || ''; S.lastLocal2 = lastLocal2 || ''; S.lastDown = lastDown || ''; S.swap = !!swap; S.favNames = favNames || {}; S.skin = skin || 'aurore'; S.fx = Object.assign(S.fx, fx || {}); if (stats && stats.up) S.stats = Object.assign(S.stats, stats); S.accent = accent || ''; S.bg = bg || 'waves'; S.sideHidden = !!sideHidden; document.body.classList.toggle('noside', S.sideHidden); S.zoom = zoom || 1; if (S.zoom !== 1) call('ui:zoom', S.zoom).catch(() => {});
    applyTheme(); applyAccent();
    renderSidebar(); renderTopbar(); renderMain(); renderDock();
    setTimeout(() => checkUpdate(false), 2500); // sans bloquer le démarrage
  }
  window.__app = { S, tab, exportConf, importConf, favManager, favMenu, linkLeft, unlinkLeft, checkUpdate, openSession, statsModal, actCompare, actBackups, actDirSize, openLocal, quickLook, serverCopy, toggleWatch, openExternal, xferSettings, actChmod, quickGo, openDock, doCmd, siteEditor, syncModal, openEditor, load, transfer, openTermAt };
  init().catch(fail);
})();
