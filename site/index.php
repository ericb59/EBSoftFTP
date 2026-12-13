<?php
/**
 * EBSoftFTP — page de présentation et de téléchargement (PHP 7.4).
 *
 * Mise en ligne des paquets : voir paquets.php.
 */

require __DIR__ . '/paquets.php';

function taille_lisible(int $octets): string
{
    return number_format($octets / 1048576, 0, ',', ' ') . ' Mo';
}

function e(string $texte): string
{
    return htmlspecialchars($texte, ENT_QUOTES, 'UTF-8');
}

$paquets = paquets();
$mac = $paquets['mac'];
$win = $paquets['win'];
$portable = $paquets['portable'];
$derniere = derniere_version($paquets);
$version = $derniere['version'];
$date = $derniere['date'];
$mois = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
$dateTexte = $date ? ((int) date('j', $date)) . ' ' . $mois[(int) date('n', $date) - 1] . ' ' . date('Y', $date) : '';

/** Une ligne du listing de téléchargement. */
function ligne_paquet(?array $f, string $os, string $titre, string $detail): string
{
    if ($f === null) {
        return '<li class="off" data-os="' . $os . '"><span class="perm">----------</span><span class="sz">—</span>'
            . '<span class="nm"><b>' . e($titre) . '</b><small>' . e($detail) . '</small></span><span class="go">bientôt</span></li>';
    }
    return '<li data-os="' . $os . '"><span class="perm">-rwxr-xr-x</span><span class="sz">' . taille_lisible($f['taille']) . '</span>'
        . '<span class="nm"><b>' . e($titre) . '</b><small>' . e($f['nom']) . ' · ' . e($detail) . '</small></span>'
        . '<a class="go" data-dl href="' . e(rawurlencode($f['nom'])) . '" download>Télécharger</a></li>';
}
$principal = $mac ?? $win ?? $portable;
?>
<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>EBSoftFTP</title>
<meta name="description" content="Client FTP, SFTP, SMB, WebDAV et S3 pour Mac et Windows. Deux colonnes, un terminal SSH, un éditeur intégré, et des confettis quand c'est fini.">
<meta property="og:title" content="EBSoftFTP, vos fichiers là où il faut">
<meta property="og:description" content="Client FTP, SFTP, SMB, WebDAV et S3 pour Mac et Windows.">
<meta property="og:image" content="https://ebsoft.studio/ftp/assets/sombre-deux-colonnes.png">
<meta property="og:url" content="https://ebsoft.studio/ftp/">
<link rel="canonical" href="https://ebsoft.studio/ftp/">
<link rel="icon" type="image/png" href="assets/favicon.png">
<style>
/* Ocre EBSoft, un seul thème sombre. Idée : la page se lit comme un listing de fichiers,
   titres en chasse fixe, contenu aligné à gauche sur une grille de 12 colonnes. */
:root {
  --bg: #140906; --card: #21100b; --card-2: #2e1710; --line: #40211a; --line-2: #5f3226;
  --text: #fbe9de; --muted: #cf9f88; --faint: #96695a;
  --accent: #e8744a; --accent-2: #ffb185; --ok: #86d0aa; --no: #f0514e;
  --mono: "SF Mono", ui-monospace, "Cascadia Mono", "Segoe UI Mono", Menlo, Consolas, monospace;
  --sans: -apple-system, BlinkMacSystemFont, "Segoe UI Variable Text", "Segoe UI", "Helvetica Neue", sans-serif;
  color-scheme: dark;
}
* { box-sizing: border-box; }
html { scroll-behavior: smooth; }
body { margin: 0; background: var(--bg); color: var(--text); font: 17px/1.6 var(--sans); -webkit-font-smoothing: antialiased; overflow-x: hidden; }
img { max-width: 100%; height: auto; display: block; }
a { color: inherit; }
p { margin: 0; text-wrap: pretty; }
h1, h2, h3 { margin: 0; text-wrap: balance; }
.wrap { width: min(1180px, calc(100% - 48px)); margin-inline: auto; }
:focus-visible { outline: 2px solid var(--accent-2); outline-offset: 3px; border-radius: 4px; }
::selection { background: rgba(232, 116, 74, .4); }

/* titres : chasse fixe, comme une invite de commande */
h1, h2 { font-family: var(--mono); font-weight: 700; letter-spacing: -.045em; line-height: 1.02; }
h2 { font-size: clamp(28px, 4.2vw, 46px); }
h2 .path { display: block; font-size: 13px; letter-spacing: .02em; font-weight: 500; color: var(--faint); margin-bottom: 14px; }
h2 .path b { color: var(--accent); font-weight: 500; }
.lead { color: var(--muted); font-size: 19px; max-width: 62ch; margin-top: 18px; }
section { padding: 96px 0; border-top: 1px solid var(--line); }

/* ---- barre */
.bar { position: sticky; top: 0; z-index: 20; background: rgba(20, 9, 6, .8); -webkit-backdrop-filter: blur(14px); backdrop-filter: blur(14px); border-bottom: 1px solid var(--line); }
.bar .wrap { display: flex; align-items: center; gap: 28px; height: 58px; font: 500 13.5px var(--mono); }
.logo { display: flex; align-items: center; gap: 10px; text-decoration: none; font-weight: 700; font-size: 15px; }
.logo img { width: 28px; height: 28px; border-radius: 7px; }
.logo span { color: var(--accent); }
.bar nav { display: flex; gap: 22px; margin-left: auto; }
.bar nav a { color: var(--muted); text-decoration: none; }
.bar nav a:hover { color: var(--text); }
.bar nav a::before { content: "./"; color: var(--faint); }
.bar .get { padding: 8px 14px; border-radius: 8px; background: var(--accent); color: #220b05; font-weight: 700; text-decoration: none; }

/* ---- accroche */
.hero { position: relative; isolation: isolate; padding: 76px 0 0; overflow: hidden; }
.hero::before { content: ""; position: absolute; inset: 0; z-index: -1; background: url("assets/fond-ocre.jpg") 50% 78% / cover no-repeat; opacity: .8; -webkit-mask-image: linear-gradient(#000 60%, transparent); mask-image: linear-gradient(#000 60%, transparent); }
.hero .top { display: grid; grid-template-columns: minmax(0, 7fr) minmax(0, 5fr); gap: 48px; align-items: end; }
.prompt { font: 500 13.5px var(--mono); color: var(--muted); margin-bottom: 22px; }
.prompt b { color: var(--ok); font-weight: 500; }
.prompt i { font-style: normal; color: var(--faint); }
h1 { font-size: clamp(34px, 5.4vw, 70px); }
h1 .nb { white-space: nowrap; }
h1 em { font-style: normal; color: var(--accent); }
h1 .cur { display: inline-block; width: .55em; height: .9em; margin-left: .08em; background: var(--accent); vertical-align: -.08em; animation: cur 1.1s steps(1) infinite; }
@keyframes cur { 50% { opacity: 0; } }
.hero .lead { font-size: clamp(17px, 1.7vw, 20px); }
.cta { display: flex; flex-wrap: wrap; align-items: center; gap: 14px 22px; margin-top: 34px; }
.big { display: inline-flex; flex-direction: column; gap: 2px; padding: 14px 24px; border-radius: 12px; background: linear-gradient(135deg, #ffb185, #e8744a 48%, #cf4f31); color: #220b05; text-decoration: none; box-shadow: 0 10px 30px -8px rgba(226, 103, 63, .6); transition: transform .15s; }
.big:hover { transform: translateY(-2px); }
.big b { font: 700 17px var(--mono); letter-spacing: -.03em; }
.big small { font-size: 12.5px; opacity: .8; }
.cta .also { font-size: 14.5px; color: var(--muted); }

/* file d'attente : la démonstration tient lieu d'illustration */
.queue { background: rgba(33, 16, 11, .72); -webkit-backdrop-filter: blur(14px); backdrop-filter: blur(14px); border: 1px solid var(--line-2); border-radius: 16px; padding: 16px 18px 14px; font: 13px/1.4 var(--mono); box-shadow: 0 30px 60px -20px #000; }
.queue header { display: flex; justify-content: space-between; color: var(--muted); padding-bottom: 10px; border-bottom: 1px solid var(--line); margin-bottom: 6px; }
.queue header b { color: var(--text); font-weight: 600; }
.q { display: grid; grid-template-columns: minmax(0, 1fr) 62px; gap: 4px 12px; padding: 9px 0; }
.q + .q { border-top: 1px dashed var(--line); }
.q .n { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.q .n small { color: var(--faint); font-size: 12px; }
.q .p { text-align: right; color: var(--muted); font-variant-numeric: tabular-nums; }
.q .t { grid-column: 1 / -1; height: 4px; border-radius: 2px; background: var(--line); overflow: hidden; }
.q .t i { display: block; height: 100%; width: 0; background: var(--accent); border-radius: 2px; }
.q.ok .t i { background: var(--ok); } .q.ok .p { color: var(--ok); }
.queue footer { margin-top: 8px; padding-top: 10px; border-top: 1px solid var(--line); color: var(--muted); display: flex; justify-content: space-between; gap: 10px; }
.queue footer button { font: inherit; color: var(--accent-2); background: none; border: 0; padding: 0; cursor: pointer; text-decoration: underline; text-underline-offset: 3px; }

/* ---- visite : une capture, quatre onglets */
.tour { margin-top: 64px; }
.tabs { display: flex; flex-wrap: wrap; gap: 4px; font: 500 13.5px var(--mono); }
.tabs button { font: inherit; color: var(--muted); background: var(--card); border: 1px solid var(--line); border-bottom: 0; border-radius: 10px 10px 0 0; padding: 10px 16px; cursor: pointer; }
.tabs button[aria-selected="true"] { color: #220b05; background: var(--accent); border-color: var(--accent); font-weight: 700; }
.screen { border: 1px solid var(--line-2); border-radius: 0 14px 14px 14px; overflow: hidden; background: #0d0d12; box-shadow: 0 40px 90px -30px rgba(226, 103, 63, .45); aspect-ratio: 1600 / 1010; }
.screen img { width: 100%; height: 100%; object-fit: cover; object-position: top; }
.screen img[hidden] { display: none; }
.cap { margin-top: 16px; color: var(--muted); font-size: 16px; max-width: 80ch; min-height: 3.2em; }
.cap b { color: var(--text); }

/* ---- protocoles */
.protos { display: flex; flex-wrap: wrap; gap: 8px 10px; margin-top: 30px; padding: 0; list-style: none; font: 500 13.5px var(--mono); }
.protos li { padding: 7px 12px; border: 1px solid var(--line-2); border-radius: 8px; color: var(--muted); }
.protos li b { color: var(--accent-2); font-weight: 600; }

/* ---- fonctions : un « ls -l » */
.ls { margin: 44px 0 0; padding: 0; list-style: none; border-top: 1px solid var(--line); }
.ls li { display: grid; grid-template-columns: 108px 230px minmax(0, 1fr); gap: 6px 26px; padding: 20px 0; border-bottom: 1px solid var(--line); align-items: baseline; transition: background .15s; }
.ls li:hover { background: linear-gradient(90deg, rgba(232, 116, 74, .08), transparent 70%); }
.ls .perm { font: 12.5px var(--mono); color: var(--faint); }
.ls .nm { font: 600 16px var(--mono); color: var(--accent-2); letter-spacing: -.02em; }
.ls p { color: var(--muted); font-size: 16.5px; max-width: 68ch; }
.ls p b { color: var(--text); font-weight: 600; }

/* ---- FileZilla : un diff */
.diff { margin-top: 44px; border: 1px solid var(--line-2); border-radius: 14px; overflow: hidden; font-size: 15.5px; }
.diff .dh, .diff .dr { display: grid; grid-template-columns: 220px 1fr 1fr; }
.diff .dh { font: 600 12.5px var(--mono); color: var(--muted); background: var(--card-2); }
.diff .dh span, .diff .dr > * { padding: 12px 18px; }
.diff .dr { border-top: 1px solid var(--line); }
.diff .dr > :first-child { font: 500 13.5px var(--mono); color: var(--muted); background: var(--card); }
.diff .dr > * + * { border-left: 1px solid var(--line); position: relative; padding-left: 40px; }
.diff .plus { background: rgba(134, 208, 170, .1); }
.diff .moins { background: rgba(240, 81, 78, .09); color: var(--muted); }
.diff .egal { color: var(--muted); }
.diff .plus::before, .diff .moins::before, .diff .egal::before { position: absolute; left: 16px; font: 700 15px var(--mono); }
.diff .plus::before { content: "+"; color: var(--ok); }
.diff .moins::before { content: "−"; color: var(--no); }
.diff .egal::before { content: "="; color: var(--faint); }
.verdict { margin-top: 22px; color: var(--muted); max-width: 70ch; }

/* ---- plaisirs */
.joy { display: grid; grid-template-columns: minmax(0, 5fr) minmax(0, 7fr); gap: 56px; align-items: center; }
.joy ul { margin: 0; padding: 0; list-style: none; display: grid; gap: 14px; }
.joy li { padding-left: 22px; position: relative; color: var(--muted); }
.joy li::before { content: "›"; position: absolute; left: 0; color: var(--accent); font: 700 18px/1.4 var(--mono); }
.joy li b { color: var(--text); font-weight: 600; }
.party { font: 600 15px var(--mono); margin-top: 28px; padding: 13px 20px; border-radius: 10px; border: 1px solid var(--accent); background: transparent; color: var(--accent-2); cursor: pointer; }
.party:hover { background: rgba(232, 116, 74, .14); }

/* ---- téléchargement : le listing du dossier */
.dir { margin: 40px 0 0; padding: 0; list-style: none; border: 1px solid var(--line-2); border-radius: 14px; overflow: hidden; background: var(--card); }
.dir li { display: grid; grid-template-columns: 108px 76px minmax(0, 1fr) auto; gap: 18px; align-items: center; padding: 16px 20px; }
.dir li + li { border-top: 1px solid var(--line); }
.dir .perm, .dir .sz { font: 12.5px var(--mono); color: var(--faint); }
.dir .sz { text-align: right; color: var(--muted); font-variant-numeric: tabular-nums; }
.dir .nm b { display: block; font: 600 17px var(--mono); letter-spacing: -.02em; }
.dir .nm small { color: var(--muted); font-size: 13.5px; overflow-wrap: anywhere; }
.dir .go { font: 700 14px var(--mono); padding: 10px 16px; border-radius: 8px; border: 1px solid var(--line-2); text-decoration: none; white-space: nowrap; }
.dir a.go:hover { border-color: var(--accent); color: var(--accent-2); }
.dir li.here { background: linear-gradient(90deg, rgba(232, 116, 74, .16), transparent); }
.dir li.here .go { background: var(--accent); border-color: var(--accent); color: #220b05; }
.dir li.here .nm b::after { content: "  ← pour ce poste"; font-size: 12.5px; font-weight: 500; color: var(--accent-2); }
.dir li.off { opacity: .5; }
.notes { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-top: 20px; }
.note { border: 1px solid var(--line); border-radius: 14px; padding: 20px 22px; color: var(--muted); font-size: 15px; }
.note h3 { font: 600 14px var(--mono); color: var(--text); margin-bottom: 8px; }
.note ol { margin: 8px 0 0; padding-left: 20px; }
.note b { color: var(--text); font-weight: 600; }

footer { border-top: 1px solid var(--line); padding: 30px 0 44px; font: 13px var(--mono); color: var(--faint); }
footer .wrap { display: flex; flex-wrap: wrap; gap: 8px 24px; justify-content: space-between; }
#confettis { position: fixed; inset: 0; width: 100%; height: 100%; pointer-events: none; z-index: 50; }

@media (max-width: 940px) {
  .hero .top, .joy, .notes { grid-template-columns: 1fr; gap: 36px; }
  .bar nav { display: none; } .bar .get { margin-left: auto; }
  .ls li { grid-template-columns: 1fr; gap: 4px; } .ls .perm { display: none; }
  .diff .dh, .diff .dr { grid-template-columns: 1fr 1fr; }
  .diff .dh span:first-child { display: none; }
  .diff .dr > :first-child { grid-column: 1 / -1; }
  .diff .dr > :nth-child(2) { border-left: 0; }
  .dir li { grid-template-columns: minmax(0, 1fr) auto; } .dir .perm, .dir .sz { display: none; }
  section { padding: 68px 0; }
}
@media (max-width: 520px) {
  .dir li { grid-template-columns: 1fr; } .dir .go { text-align: center; }
  .dir li.here .nm b::after { content: ""; }
  .tabs button { padding: 9px 11px; font-size: 12.5px; }
}
@media (prefers-reduced-motion: reduce) { html { scroll-behavior: auto; } h1 .cur { animation: none; } }
</style>
</head>
<body>
<canvas id="confettis" aria-hidden="true"></canvas>

<header class="bar">
  <div class="wrap">
    <a class="logo" href="#haut"><img src="assets/icone.png" alt="" width="28" height="28">EBSoft<span>FTP</span></a>
    <nav aria-label="Sections">
      <a href="#fonctions">fonctions</a>
      <a href="#filezilla">filezilla</a>
      <a href="#plaisirs">plaisirs</a>
    </nav>
    <a class="get" href="#telecharger">Télécharger</a>
  </div>
</header>

<main id="haut">
<div class="hero">
  <div class="wrap top">
    <div>
      <div class="prompt"><b>ebsoft</b> <i>~/ftp</i> % <?= $version !== '' ? 'version ' . e($version) . ($dateTexte ? ', ' . e($dateTexte) : '') : 'Mac et Windows' ?></div>
      <h1>Vos fichiers,<br><span class="nb"><em>là où il faut</em><span class="cur" aria-hidden="true"></span></span></h1>
      <p class="lead">Le client FTP qui fait le travail sans faire d'histoires. Deux colonnes, on glisse, c'est envoyé. Un terminal et un éditeur sous la main, et des confettis quand tout est arrivé.</p>
      <div class="cta">
        <?php if ($principal !== null): ?>
        <a class="big" id="principal" data-dl href="<?= e(rawurlencode($principal['nom'])) ?>" download
           data-mac="<?= $mac ? e(rawurlencode($mac['nom'])) : '' ?>" data-win="<?= $win ? e(rawurlencode($win['nom'])) : '' ?>"
           data-mac-t="<?= $mac ? taille_lisible($mac['taille']) : '' ?>" data-win-t="<?= $win ? taille_lisible($win['taille']) : '' ?>">
          <b><?= $mac ? 'Télécharger pour Mac' : 'Télécharger pour Windows' ?></b>
          <small><?= $mac ? 'Apple Silicon · ' . taille_lisible($mac['taille']) : '64 bits · ' . taille_lisible($principal['taille']) ?></small>
        </a>
        <?php endif; ?>
        <span class="also">Mac et Windows. <a href="#telecharger">Tous les paquets</a></span>
      </div>
    </div>

    <div class="queue" id="file" aria-label="Démonstration : une file de transferts">
      <header><b>Transferts</b><span>ce Mac → ovh:/www</span></header>
      <div class="q" data-ko="12"><span class="n">index.php</span><span class="p">0 %</span><span class="t"><i></i></span></div>
      <div class="q" data-ko="184"><span class="n">images/logo.png</span><span class="p">0 %</span><span class="t"><i></i></span></div>
      <div class="q" data-ko="2400"><span class="n">sauvegarde-2026-12.zip <small>2,4 Mo</small></span><span class="p">0 %</span><span class="t"><i></i></span></div>
      <div class="q" data-ko="61000"><span class="n">video-presentation.mp4 <small>61 Mo</small></span><span class="p">0 %</span><span class="t"><i></i></span></div>
      <footer><span id="bilan">4 fichiers en attente</span><button type="button" id="rejouer">rejouer</button></footer>
    </div>
  </div>

  <div class="wrap tour">
    <div class="tabs" role="tablist" aria-label="Visite en images">
      <button role="tab" aria-selected="true" data-i="0">deux-colonnes</button>
      <button role="tab" aria-selected="false" data-i="1">comparer</button>
      <button role="tab" aria-selected="false" data-i="2">editer</button>
      <button role="tab" aria-selected="false" data-i="3">reglages</button>
    </div>
    <div class="screen">
      <img src="assets/sombre-deux-colonnes.png" width="1600" height="1010" alt="Deux colonnes : les fichiers du poste à gauche, ceux du serveur à droite, les transferts en bas.">
      <img hidden loading="lazy" src="assets/comparaison.png" width="1600" height="1011" alt="Comparaison de deux versions d'un fichier PHP, les lignes différentes surlignées.">
      <img hidden loading="lazy" src="assets/editeur.png" width="1600" height="1011" alt="Éditeur intégré ouvert sur un fichier du serveur.">
      <img hidden loading="lazy" src="assets/themes.png" width="1600" height="1010" alt="Réglages : langue, thème, style graphique, taille du texte.">
    </div>
    <p class="cap" id="legende"></p>
  </div>
</div>

<section id="fonctions">
  <div class="wrap">
    <h2><span class="path"><b>$</b> ls -l fonctions/</span>Tout ce qu'on attend, et ce qu'on n'osait pas demander</h2>
    <ul class="protos" aria-label="Protocoles pris en charge">
      <li><b>FTP</b> le classique</li><li><b>FTPS</b> chiffré</li><li><b>SFTP</b> par SSH</li><li><b>SSH</b> terminal</li>
      <li><b>SMB</b> NAS et partages</li><li><b>WebDAV</b> Nextcloud, Synology</li><li><b>S3</b> Amazon, OVH, Backblaze, MinIO</li>
    </ul>
    <ul class="ls">
      <li><span class="perm">drwxr-xr-x</span><span class="nm">deux-colonnes/</span><p><b>Votre poste d'un côté, le serveur de l'autre.</b> Glissez de l'un à l'autre, ou depuis une fenêtre du Finder ou de l'Explorateur, et dans l'autre sens aussi. Pause, reprise et limite de débit comprises. Les colonnes s'inversent d'un clic.</p></li>
      <li><span class="perm">-rwxr-xr-x</span><span class="nm">terminal.ssh</span><p><b>Un terminal dans la fenêtre</b>, ouvert dans le dossier affiché, en bas ou en plein écran. Plus besoin de jongler entre deux applications.</p></li>
      <li><span class="perm">-rw-r--r--</span><span class="nm">editeur.php</span><p><b>Double-clic, on corrige, on enregistre :</b> le fichier est déjà sur le serveur. Coloration syntaxique incluse, ou votre éditeur habituel si vous préférez.</p></li>
      <li><span class="perm">-rw-r--r--</span><span class="nm">comparer.diff</span><p><b>« Qui a touché à ce fichier ? »</b> La version du poste et celle du serveur côte à côte, les différences en couleur. Vous gardez celle que vous voulez.</p></li>
      <li><span class="perm">-rwxr-xr-x</span><span class="nm">synchro.sh</span><p><b>Seulement ce qui a changé.</b> Comparez deux dossiers, voyez les écarts, validez. Ou activez l'envoi automatique à chaque enregistrement.</p></li>
      <li><span class="perm">-rw-------</span><span class="nm">filet.bak</span><p><b>Une copie datée avant chaque écrasement</b>, si vous le souhaitez. La boulette du vendredi soir se rattrape en deux clics.</p></li>
      <li><span class="perm">drwx------</span><span class="nm">coffre/</span><p><b>Mots de passe chiffrés</b> par le trousseau de macOS ou de Windows. Rien n'est envoyé ailleurs que sur vos serveurs.</p></li>
      <li><span class="perm">lrwxr-xr-x</span><span class="nm">serveur → serveur</span><p><b>D'un hébergement à un autre</b> sans rien stocker sur votre disque. Pratique le jour du déménagement.</p></li>
      <li><span class="perm">-rw-r--r--</span><span class="nm">lien-s3.url</span><p><b>Stockage S3 complet :</b> gros fichiers envoyés en plusieurs parties, reprise après coupure, liens de partage temporaires.</p></li>
    </ul>
  </div>
</section>

<section id="filezilla">
  <div class="wrap">
    <h2><span class="path"><b>$</b> diff filezilla ebsoftftp</span>« Pourquoi pas FileZilla ? »</h2>
    <p class="lead">FileZilla est gratuit, éprouvé depuis vingt ans, et il fait très bien son travail. EBSoftFTP vise autre chose : tout avoir dans une seule fenêtre, agréable à regarder.</p>
    <div class="diff" role="table" aria-label="Comparaison entre FileZilla et EBSoftFTP">
      <div class="dh" role="row"><span role="columnheader"></span><span role="columnheader">FileZilla (version gratuite)</span><span role="columnheader">EBSoftFTP</span></div>
      <div class="dr" role="row"><span role="rowheader">FTP, FTPS, SFTP</span><span role="cell" class="egal">Oui</span><span role="cell" class="egal">Oui</span></div>
      <div class="dr" role="row"><span role="rowheader">SMB, WebDAV, S3</span><span role="cell" class="moins">S3 et WebDAV dans la version Pro, payante</span><span role="cell" class="plus">Oui</span></div>
      <div class="dr" role="row"><span role="rowheader">Terminal SSH</span><span role="cell" class="moins">Non</span><span role="cell" class="plus">Dans la fenêtre</span></div>
      <div class="dr" role="row"><span role="rowheader">Éditeur</span><span role="cell" class="moins">Ouvre un éditeur externe</span><span role="cell" class="plus">Intégré, ou externe au choix</span></div>
      <div class="dr" role="row"><span role="rowheader">Comparer un fichier</span><span role="cell" class="moins">Comparaison de dossiers seulement</span><span role="cell" class="plus">Ligne à ligne</span></div>
      <div class="dr" role="row"><span role="rowheader">Copie avant écrasement</span><span role="cell" class="moins">Non</span><span role="cell" class="plus">En option</span></div>
      <div class="dr" role="row"><span role="rowheader">Mots de passe</span><span role="cell" class="moins">En clair par défaut, chiffrés avec un mot de passe principal</span><span role="cell" class="plus">Chiffrés par le trousseau du système</span></div>
      <div class="dr" role="row"><span role="rowheader">Linux, Mac Intel</span><span role="cell" class="plus">Oui</span><span role="cell" class="moins">Non</span></div>
      <div class="dr" role="row"><span role="rowheader">Code source ouvert</span><span role="cell" class="plus">Oui</span><span role="cell" class="moins">Non</span></div>
      <div class="dr" role="row"><span role="rowheader">Ancienneté</span><span role="cell" class="plus">Plus de vingt ans de pratique</span><span role="cell" class="moins">Tout jeune</span></div>
    </div>
    <p class="verdict">Sous Linux, ou si vous tenez au logiciel libre, gardez FileZilla. Si vous passez vos journées entre un client FTP, un terminal et un éditeur, essayez celui-ci.</p>
  </div>
</section>

<section id="plaisirs">
  <div class="wrap joy">
    <div>
      <h2><span class="path"><b>$</b> cat plaisirs.txt</span>Sérieux dans le travail, pas dans l'ambiance</h2>
      <p class="lead">Transférer des fichiers n'a jamais fait rêver personne. On a fait ce qu'on a pu.</p>
      <button type="button" class="party" id="fete">./confettis --maintenant</button>
    </div>
    <ul>
      <li><b>Des confettis et un petit son</b> à la fin d'un gros transfert, avec une notification pour aller chercher un café pendant l'envoi.</li>
      <li><b>Sept styles</b>, de l'Ocre maison au Contraste élevé. Chaque site a sa couleur, qui teinte toute la fenêtre : impossible de confondre la production et le bac à sable.</li>
      <li><b>Vos statistiques</b> : volume envoyé, débit record, sites favoris. Elles restent sur votre poste.</li>
      <li><b>Français ou anglais</b>, quatre tailles de texte, et un fond d'accueil qui ondule. Tout se désactive, promis.</li>
    </ul>
  </div>
</section>

<section id="telecharger">
  <div class="wrap">
    <h2><span class="path"><b>$</b> ls -l telecharger/</span>Prêt à déplacer des montagnes de fichiers ?</h2>
    <?php if ($version !== ''): ?><p class="lead">Version <?= e($version) ?><?= $dateTexte ? ', publiée le ' . e($dateTexte) : '' ?>. L'application vous prévient quand une nouvelle version est en ligne.</p><?php endif; ?>
    <ul class="dir">
      <?= ligne_paquet($mac, 'mac', 'Mac', 'Apple Silicon (M1 et suivantes), image disque') ?>
      <?= ligne_paquet($win, 'win', 'Windows, installation', 'Windows 10 et 11, 64 bits') ?>
      <?= ligne_paquet($portable, 'winp', 'Windows, portable', 'rien à installer, tient sur une clé USB') ?>
    </ul>
    <div class="notes">
      <div class="note">
        <h3>Premier lancement sur Mac</h3>
        Ouvrez l'image disque et glissez EBSoftFTP dans Applications.
        <ol><li>macOS peut refuser d'ouvrir l'application.</li><li>Allez dans <b>Réglages Système → Confidentialité et sécurité</b>.</li><li>Cliquez sur <b>Ouvrir quand même</b>. C'est à faire une seule fois.</li></ol>
      </div>
      <div class="note">
        <h3>Premier lancement sur Windows</h3>
        Lancez l'installation, ou la version portable sans rien installer.
        <ol><li>Windows peut afficher « Windows a protégé votre ordinateur ».</li><li>Cliquez sur <b>Informations complémentaires</b>.</li><li>Puis sur <b>Exécuter quand même</b>.</li></ol>
      </div>
    </div>
  </div>
</section>
</main>

<footer>
  <div class="wrap"><span>© EBSoft 2026. Tous droits réservés.</span><span>exit 0</span></div>
</footer>

<script>
(function () {
  'use strict';
  var calme = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var ua = navigator.userAgent, estWin = /Windows/i.test(ua), estMac = /Macintosh|Mac OS X/i.test(ua) && !/iPhone|iPad/i.test(ua);

  // Le bouton principal et la ligne du listing suivent le système du visiteur
  var p = document.getElementById('principal');
  if (p && estWin && p.dataset.win) {
    p.href = p.dataset.win; p.querySelector('b').textContent = 'Télécharger pour Windows'; p.querySelector('small').textContent = '64 bits · ' + p.dataset.winT;
  }
  var ici = document.querySelector('.dir li[data-os="' + (estWin ? 'win' : estMac ? 'mac' : '') + '"]:not(.off)');
  if (ici) ici.classList.add('here');

  // Visite : quatre captures, une légende
  var legendes = [
    '<b>Deux colonnes.</b> Le poste à gauche, le serveur à droite, la file des transferts en bas. Chaque site a sa couleur.',
    '<b>Comparer.</b> Clic droit sur un fichier : les deux versions côte à côte, les passages identiques repliés, un bouton pour trancher.',
    '<b>Éditer.</b> Le fichier distant s\'ouvre dans l\'éditeur ; à l\'enregistrement, il repart sur le serveur.',
    '<b>Réglages.</b> Langue, thème, style graphique, couleur d\'accent, taille du texte.'
  ];
  var onglets = document.querySelectorAll('.tabs button'), vues = document.querySelectorAll('.screen img'), legende = document.getElementById('legende');
  function montrer(i) {
    onglets.forEach(function (b, k) { b.setAttribute('aria-selected', k === i ? 'true' : 'false'); });
    vues.forEach(function (v, k) { v.hidden = k !== i; });
    legende.innerHTML = legendes[i];
  }
  onglets.forEach(function (b) { b.addEventListener('click', function () { montrer(+b.dataset.i); }); });
  montrer(0);

  // Confettis
  var cf = document.getElementById('confettis'), c2 = cf.getContext('2d'), grains = [], anime = false;
  var teintes = ['#e8744a', '#ffb185', '#86d0aa', '#f0b45a', '#fbe9de', '#cf4f31'];
  function confettis(x, y) {
    if (calme) return;
    cf.width = innerWidth; cf.height = innerHeight;
    for (var i = 0; i < 130; i++) {
      var a = Math.random() * Math.PI * 2, v = 5 + Math.random() * 11;
      grains.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 7, r: 4 + Math.random() * 6, c: teintes[i % teintes.length], rot: Math.random() * 6, vr: (Math.random() - .5) * .5, vie: 1 });
    }
    if (!anime) { anime = true; requestAnimationFrame(pluie); }
  }
  function pluie() {
    c2.clearRect(0, 0, cf.width, cf.height);
    grains = grains.filter(function (g) { return g.vie > 0 && g.y < cf.height + 30; });
    grains.forEach(function (g) {
      g.vy += .34; g.vx *= .988; g.x += g.vx; g.y += g.vy; g.rot += g.vr; g.vie -= .0075;
      c2.save(); c2.translate(g.x, g.y); c2.rotate(g.rot); c2.globalAlpha = Math.min(1, g.vie * 2.5); c2.fillStyle = g.c;
      c2.fillRect(-g.r / 2, -g.r / 4, g.r, g.r / 2); c2.restore();
    });
    if (grains.length) requestAnimationFrame(pluie); else { anime = false; c2.clearRect(0, 0, cf.width, cf.height); }
  }
  function depuis(el) { var r = el.getBoundingClientRect(); confettis(r.left + r.width / 2, r.top + r.height / 2); }
  document.querySelectorAll('[data-dl]').forEach(function (a) { a.addEventListener('click', function () { depuis(a); }); });
  document.getElementById('fete').addEventListener('click', function (e) { depuis(e.currentTarget); });

  // File de transferts : chaque fichier avance à son tour, les gros prennent plus de temps
  var file = document.getElementById('file'), lignes = [].slice.call(file.querySelectorAll('.q')), bilan = document.getElementById('bilan'), tour = 0;
  function fini(l) { l.classList.add('ok'); l.querySelector('.p').textContent = 'terminé'; l.querySelector('.t i').style.width = '100%'; }
  function jouer(fete) {
    var moi = ++tour, i = 0;
    lignes.forEach(function (l) { l.classList.remove('ok'); l.querySelector('.p').textContent = '0 %'; l.querySelector('.t i').style.width = '0'; });
    if (calme) { lignes.forEach(fini); bilan.textContent = '4 transferts terminés'; return; }
    function suivant() {
      if (moi !== tour) return;
      if (i >= lignes.length) { bilan.textContent = '4 transferts terminés'; if (fete) depuis(file); return; }
      var l = lignes[i], duree = 350 + Math.min(2600, Math.sqrt(+l.dataset.ko) * 11), t0 = performance.now();
      bilan.textContent = (lignes.length - i) + ' fichier' + (lignes.length - i > 1 ? 's' : '') + ' restant' + (lignes.length - i > 1 ? 's' : '');
      (function pas(t) {
        if (moi !== tour) return;
        var k = Math.min(1, (t - t0) / duree);
        l.querySelector('.t i').style.width = (k * 100) + '%'; l.querySelector('.p').textContent = Math.round(k * 100) + ' %';
        if (k < 1) requestAnimationFrame(pas); else { fini(l); i++; suivant(); }
      })(t0);
    }
    suivant();
  }
  document.getElementById('rejouer').addEventListener('click', function () { jouer(true); });
  jouer(false);
})();
</script>
</body>
</html>
