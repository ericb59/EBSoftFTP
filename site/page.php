<?php
/**
 * EBSoftFTP — page de présentation et de téléchargement, en français et en anglais (PHP 7.4).
 * Gabarit commun : index.php l'affiche en français, en/index.php en anglais.
 * Les paquets sont repérés seuls dans telechargements/ (voir paquets.php).
 */

if (basename($_SERVER['SCRIPT_FILENAME'] ?? '') === basename(__FILE__)) {
    http_response_code(404);
    exit;
}

require __DIR__ . '/paquets.php';

const ADRESSE = 'https://ebsoft.studio/ftp/';
const DEPOT = 'https://github.com/ericb59/EBSoftFTP';
// Adresse de votre page de dons (Ko-fi, Liberapay, GitHub Sponsors…). Vide : le lien n'est pas affiché.
const DON = '';

$lang = (isset($lang) && $lang === 'en') ? 'en' : 'fr';
$en = $lang === 'en';
$base = $en ? '../' : '';
$urlPage = ADRESSE . ($en ? 'en/' : '');

/** Texte dans la langue de la page. */
function t(string $fr, string $anglais): string
{
    return $GLOBALS['lang'] === 'en' ? $anglais : $fr;
}

function e(string $texte): string
{
    return htmlspecialchars($texte, ENT_QUOTES, 'UTF-8');
}

function taille_lisible(int $octets): string
{
    return number_format($octets / 1048576, 0, ',', ' ') . t(' Mo', ' MB');
}

/** Une ligne du listing de téléchargement. */
function ligne_paquet(?array $f, string $os, string $titre, string $detail): string
{
    if ($f === null) {
        return '<li class="off" data-os="' . $os . '"><span class="perm">----------</span><span class="sz">—</span>'
            . '<span class="nm"><b>' . e($titre) . '</b><small>' . e($detail) . '</small></span><span class="go">' . t('bientôt', 'soon') . '</span></li>';
    }
    return '<li data-os="' . $os . '"><span class="perm">-rwxr-xr-x</span><span class="sz">' . taille_lisible($f['taille']) . '</span>'
        . '<span class="nm"><b>' . e($titre) . '</b><small>' . e($f['nom']) . ' · ' . e($detail) . '</small></span>'
        . '<a class="go" data-dl href="' . e($GLOBALS['base'] . lien_compte($f)) . '" rel="nofollow" download>' . t('Télécharger', 'Download') . '</a></li>';
}

$paquets = paquets();
$mac = $paquets['mac'];
$win = $paquets['win'];
$portable = $paquets['portable'];
$derniere = derniere_version($paquets);
$version = $derniere['version'];
$date = $derniere['date'];
$mois = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
$dateTexte = '';
if ($date) {
    $dateTexte = $en ? date('F j, Y', $date) : ((int) date('j', $date)) . ' ' . $mois[(int) date('n', $date) - 1] . ' ' . date('Y', $date);
}
$principal = $mac ?? $win ?? $portable;

$titre = t('EBSoftFTP, client FTP, SFTP et S3 pour Mac et Windows', 'EBSoftFTP, FTP, SFTP and S3 client for Mac and Windows');
$description = t(
    'Client FTP, FTPS, SFTP, SMB, WebDAV et S3 gratuit et libre pour Mac et Windows. Deux colonnes, terminal SSH, éditeur intégré, comparaison de fichiers et copie de serveur à serveur.',
    'Free, open source FTP, FTPS, SFTP, SMB, WebDAV and S3 client for Mac and Windows. Two columns, SSH terminal, built-in editor, file compare and server-to-server copy.'
);
$banniere = ADRESSE . 'assets/banniere-' . $lang . '.png';
$img = $base . 'assets/' . ($en ? 'en-' : '');

$donnees = [
    '@context' => 'https://schema.org',
    '@type' => 'SoftwareApplication',
    'name' => 'EBSoftFTP',
    'applicationCategory' => 'UtilitiesApplication',
    'operatingSystem' => 'macOS, Windows',
    'description' => $description,
    'url' => $urlPage,
    'image' => $banniere,
    'inLanguage' => ['fr', 'en'],
    'license' => 'https://opensource.org/licenses/MIT',
    'codeRepository' => DEPOT,
    'offers' => ['@type' => 'Offer', 'price' => '0', 'priceCurrency' => 'EUR'],
    'author' => ['@type' => 'Organization', 'name' => 'EBSoft', 'url' => 'https://ebsoft.studio/'],
];
if ($version !== '') {
    $donnees['softwareVersion'] = $version;
    $donnees['datePublished'] = date('Y-m-d', $date);
}
if ($principal !== null) {
    $donnees['downloadUrl'] = ADRESSE . $principal['url'];
}
$txtJs = [
    'win' => t('Télécharger pour Windows', 'Download for Windows'),
    'bits' => t('64 bits · ', '64-bit · '),
    'fini' => t('terminé', 'done'),
    'tous' => t('4 transferts terminés', '4 transfers complete'),
    'reste1' => t(' fichier restant', ' file left'),
    'resteN' => t(' fichiers restants', ' files left'),
    'legendes' => [
        t('<b>Deux colonnes.</b> Le poste à gauche, le serveur à droite, la file des transferts en bas. Chaque site a sa couleur.', '<b>Two columns.</b> Your computer on the left, the server on the right, the transfer queue below. Each site has its own colour.'),
        t('<b>Comparer.</b> Clic droit sur un fichier : les deux versions côte à côte, les passages identiques repliés, un bouton pour trancher.', '<b>Compare.</b> Right-click a file: both versions side by side, identical parts folded, one button to pick the winner.'),
        t('<b>Éditer.</b> Le fichier distant s\'ouvre dans l\'éditeur ; à l\'enregistrement, il repart sur le serveur.', '<b>Edit.</b> The remote file opens in the editor; saving sends it straight back to the server.'),
        t('<b>Réglages.</b> Langue, thème, style graphique, couleur d\'accent, taille du texte.', '<b>Settings.</b> Language, theme, visual style, accent colour, text size.'),
    ],
];
?>
<!DOCTYPE html>
<html lang="<?= $lang ?>" style="--here: '<?= t('  ← pour ce poste', '  ← for this computer') ?>'">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title><?= e($titre) ?></title>
<meta name="description" content="<?= e($description) ?>">
<meta name="keywords" content="<?= t('client FTP, client SFTP, client S3, FTP Mac, FTP Windows, WebDAV, SMB, alternative FileZilla, logiciel libre', 'FTP client, SFTP client, S3 client, FTP for Mac, FTP for Windows, WebDAV, SMB, FileZilla alternative, open source') ?>">
<meta name="author" content="EBSoft">
<meta name="robots" content="index, follow, max-image-preview:large">
<meta name="theme-color" content="#140906">
<meta name="color-scheme" content="dark">
<link rel="canonical" href="<?= $urlPage ?>">
<link rel="alternate" hreflang="fr" href="<?= ADRESSE ?>">
<link rel="alternate" hreflang="en" href="<?= ADRESSE ?>en/">
<link rel="alternate" hreflang="x-default" href="<?= ADRESSE ?>en/">
<meta property="og:type" content="website">
<meta property="og:site_name" content="EBSoftFTP">
<meta property="og:title" content="<?= e($titre) ?>">
<meta property="og:description" content="<?= e($description) ?>">
<meta property="og:url" content="<?= $urlPage ?>">
<meta property="og:locale" content="<?= $en ? 'en_US' : 'fr_FR' ?>">
<meta property="og:locale:alternate" content="<?= $en ? 'fr_FR' : 'en_US' ?>">
<meta property="og:image" content="<?= $banniere ?>">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="<?= t('EBSoftFTP : vos fichiers, là où il faut', 'EBSoftFTP: your files, right where they belong') ?>">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="<?= e($titre) ?>">
<meta name="twitter:description" content="<?= e($description) ?>">
<meta name="twitter:image" content="<?= $banniere ?>">
<link rel="icon" href="<?= $base ?>assets/favicon.ico" sizes="48x48">
<link rel="icon" type="image/png" sizes="32x32" href="<?= $base ?>assets/favicon-32.png">
<link rel="icon" type="image/png" sizes="192x192" href="<?= $base ?>assets/icone-192.png">
<link rel="apple-touch-icon" sizes="180x180" href="<?= $base ?>assets/apple-touch-icon.png">
<link rel="manifest" href="<?= $base ?>site.webmanifest">
<script type="application/ld+json"><?= json_encode($donnees, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_HEX_TAG) ?></script>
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
.bar .lg { color: var(--muted); text-decoration: none; padding: 6px 9px; border: 1px solid var(--line-2); border-radius: 7px; font-size: 12px; }
.bar .lg:hover { color: var(--text); border-color: var(--accent); }
.bar nav + .lg { margin-left: 0; }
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

/* ---- gratuit, sans traçage : quatre chiffres */
.zero { margin: 56px 0 0; padding: 0; list-style: none; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); border: 1px solid var(--line-2); border-radius: 14px; background: rgba(33, 16, 11, .72); -webkit-backdrop-filter: blur(14px); backdrop-filter: blur(14px); }
.zero li { padding: 20px 22px; display: flex; flex-direction: column; gap: 6px; }
.zero li + li { border-left: 1px solid var(--line); }
.zero b { font: 700 34px/1 var(--mono); letter-spacing: -.05em; color: var(--accent-2); }
.zero span { color: var(--muted); font-size: 14.5px; line-height: 1.45; }
.acts { display: flex; flex-wrap: wrap; gap: 0 12px; }
.party.don { background: var(--accent); color: #220b05; }
.party.don:hover { background: var(--accent-2); }
.fine { color: var(--faint); font-size: 13.5px; margin-top: 12px; }
.lead .ver { font-family: var(--mono); color: var(--accent-2); }
.ls .party { margin: 0 0 0 8px; padding: 3px 10px; font-size: 13px; }
footer a { color: var(--muted); }
/* ---- visite : une capture, quatre onglets */
.tour { margin-top: 40px; }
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
.party { display: inline-block; text-decoration: none; font: 600 15px var(--mono); margin-top: 28px; padding: 13px 20px; border-radius: 10px; border: 1px solid var(--accent); background: transparent; color: var(--accent-2); cursor: pointer; }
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
.dir li.here .nm b::after { content: var(--here); font-size: 12.5px; font-weight: 500; color: var(--accent-2); }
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
  .bar nav { display: none; } .bar .lg { margin-left: auto; }
  .zero { grid-template-columns: 1fr 1fr; } .zero li:nth-child(3) { border-left: 0; } .zero li:nth-child(n+3) { border-top: 1px solid var(--line); }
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
    <a class="logo" href="#haut"><img src="<?= $base ?>assets/icone.png" alt="" width="28" height="28">EBSoft<span>FTP</span></a>
    <nav aria-label="Sections">
      <a href="#fonctions"><?= t('fonctions', 'features') ?></a>
      <a href="#filezilla">filezilla</a>
      <a href="#libre"><?= t('source', 'source') ?></a>
    </nav>
    <a class="lg" href="<?= $en ? '../' : 'en/' ?>" hreflang="<?= $en ? 'fr' : 'en' ?>" lang="<?= $en ? 'fr' : 'en' ?>" title="<?= $en ? 'Version française' : 'English version' ?>"><?= $en ? 'FR' : 'EN' ?></a>
    <a class="get" href="#telecharger"><?= t('Télécharger', 'Download') ?></a>
  </div>
</header>

<main id="haut">
<div class="hero">
  <div class="wrap top">
    <div>
      <div class="prompt"><b>ebsoft</b> <i>~/ftp</i> % <?= $version !== '' ? 'version ' . e($version) . ($dateTexte ? ', ' . e($dateTexte) : '') : t('Mac et Windows', 'Mac and Windows') ?></div>
      <h1><?= t('Vos fichiers,', 'Your files,') ?><br><span class="nb"><em><?= t('là où il faut', 'right where') ?></em><?php if (!$en): ?><span class="cur" aria-hidden="true"></span><?php endif; ?></span><?php if ($en): ?><br><span class="nb"><em>they belong</em><span class="cur" aria-hidden="true"></span></span><?php endif; ?></h1>
      <p class="lead"><?= t(
          'Le client FTP qui fait le travail sans faire d\'histoires. Deux colonnes, on glisse, c\'est envoyé. Un terminal et un éditeur sous la main, et des confettis quand tout est arrivé.',
          'The FTP client that gets the job done without a fuss. Two columns, drag, sent. A terminal and an editor close at hand, and confetti when everything has landed.'
      ) ?></p>
      <div class="cta">
        <?php if ($principal !== null): ?>
        <a class="big" id="principal" data-dl href="<?= e($base . lien_compte($principal)) ?>" rel="nofollow" download
           data-win="<?= $win ? e($base . lien_compte($win)) : '' ?>" data-win-t="<?= $win ? taille_lisible($win['taille']) : '' ?>">
          <b><?= $mac ? t('Télécharger pour Mac', 'Download for Mac') : t('Télécharger pour Windows', 'Download for Windows') ?></b>
          <small><?= $mac ? 'Apple Silicon · ' . taille_lisible($mac['taille']) : t('64 bits · ', '64-bit · ') . taille_lisible($principal['taille']) ?></small>
        </a>
        <?php endif; ?>
        <span class="also"><?= t('Gratuit et libre, pour Mac et Windows.', 'Free and open source, for Mac and Windows.') ?> <a href="#telecharger"><?= t('Tous les paquets', 'All packages') ?></a></span>
      </div>
    </div>

    <div class="queue" id="file" aria-label="<?= t('Démonstration : une file de transferts', 'Demo: a transfer queue') ?>">
      <header><b><?= t('Transferts', 'Transfers') ?></b><span><?= t('ce Mac', 'this Mac') ?> → ovh:/www</span></header>
      <div class="q" data-ko="12"><span class="n">index.php</span><span class="p">0 %</span><span class="t"><i></i></span></div>
      <div class="q" data-ko="184"><span class="n">images/logo.png</span><span class="p">0 %</span><span class="t"><i></i></span></div>
      <div class="q" data-ko="2400"><span class="n"><?= t('sauvegarde', 'backup') ?>-2026-12.zip <small><?= t('2,4 Mo', '2.4 MB') ?></small></span><span class="p">0 %</span><span class="t"><i></i></span></div>
      <div class="q" data-ko="61000"><span class="n">video-presentation.mp4 <small><?= t('61 Mo', '61 MB') ?></small></span><span class="p">0 %</span><span class="t"><i></i></span></div>
      <footer><span id="bilan"><?= t('4 fichiers en attente', '4 files waiting') ?></span><button type="button" id="rejouer"><?= t('rejouer', 'replay') ?></button></footer>
    </div>
  </div>

  <div class="wrap">
    <ul class="zero" aria-label="<?= t('Gratuit et sans traçage', 'Free and tracker-free') ?>">
      <li><b>0 €</b><span><?= t('Gratuit, en entier. Pas de version Pro, pas d\'essai limité.', 'Free, all of it. No Pro edition, no limited trial.') ?></span></li>
      <li><b>0</b><span><?= t('compte à créer. On télécharge, on lance.', 'account to create. Download and run.') ?></span></li>
      <li><b>0</b><span><?= t('traceur ni publicité, dans l\'application comme sur cette page. Le site compte seulement les téléchargements.', 'trackers or ads, in the app and on this page. The site only counts downloads.') ?></span></li>
      <li><b>100 %</b><span><?= t('du code est public. Vérifiez par vous-même.', 'of the code is public. Check for yourself.') ?></span></li>
    </ul>
  </div>

  <div class="wrap tour">
    <div class="tabs" role="tablist" aria-label="<?= t('Visite en images', 'Picture tour') ?>">
      <button role="tab" aria-selected="true" data-i="0"><?= t('deux-colonnes', 'two-columns') ?></button>
      <button role="tab" aria-selected="false" data-i="1"><?= t('comparer', 'compare') ?></button>
      <button role="tab" aria-selected="false" data-i="2"><?= t('editer', 'edit') ?></button>
      <button role="tab" aria-selected="false" data-i="3"><?= t('reglages', 'settings') ?></button>
    </div>
    <div class="screen">
      <img src="<?= $img ?>deux-colonnes.png" width="1600" height="1010" alt="<?= t('Capture d\'EBSoftFTP : les fichiers du poste à gauche, ceux du serveur à droite, les transferts en bas.', 'EBSoftFTP screenshot: local files on the left, server files on the right, transfers below.') ?>">
      <img hidden loading="lazy" src="<?= $img ?>comparaison.png" width="1600" height="1010" alt="<?= t('Comparaison de deux versions d\'un fichier PHP, les lignes différentes surlignées.', 'Two versions of a PHP file compared, with the differing lines highlighted.') ?>">
      <img hidden loading="lazy" src="<?= $img ?>editeur.png" width="1600" height="1010" alt="<?= t('Éditeur intégré ouvert sur un fichier du serveur.', 'Built-in editor open on a server file.') ?>">
      <img hidden loading="lazy" src="<?= $img ?>reglages.png" width="1600" height="1010" alt="<?= t('Réglages : langue, thème, style graphique, taille du texte.', 'Settings: language, theme, visual style, text size.') ?>">
    </div>
    <p class="cap" id="legende"></p>
  </div>
</div>

<section id="fonctions">
  <div class="wrap">
    <h2><span class="path"><b>$</b> ls -l <?= t('fonctions', 'features') ?>/</span><?= t('Tout ce qu\'on attend, et ce qu\'on n\'osait pas demander', 'Everything you expect, plus what you never dared ask for') ?></h2>
    <ul class="protos" aria-label="<?= t('Protocoles pris en charge', 'Supported protocols') ?>">
      <li><b>FTP</b> <?= t('le classique', 'the classic') ?></li><li><b>FTPS</b> <?= t('chiffré', 'encrypted') ?></li><li><b>SFTP</b> <?= t('par SSH', 'over SSH') ?></li><li><b>SSH</b> terminal</li>
      <li><b>SMB</b> <?= t('NAS et partages', 'NAS and shares') ?></li><li><b>WebDAV</b> Nextcloud, Synology</li><li><b>S3</b> Amazon, OVH, Backblaze, MinIO</li>
    </ul>
    <ul class="ls">
      <li><span class="perm">drwxr-xr-x</span><span class="nm"><?= t('deux-colonnes', 'two-columns') ?>/</span><p><?= t(
          '<b>Votre poste d\'un côté, le serveur de l\'autre.</b> Glissez de l\'un à l\'autre, ou depuis une fenêtre du Finder ou de l\'Explorateur, et dans l\'autre sens aussi. Pause, reprise et limite de débit comprises. Les colonnes s\'inversent d\'un clic.',
          '<b>Your computer on one side, the server on the other.</b> Drag from one to the other, or from a Finder or Explorer window, and back again. Pause, resume and speed limit included. Swap the columns with one click.'
      ) ?></p></li>
      <li><span class="perm">lrwxr-xr-x</span><span class="nm"><?= t('serveur → serveur', 'server → server') ?></span><p><?= t(
          '<b>Un serveur dans chaque colonne.</b> Choisissez la source dans le menu de la colonne de gauche, puis copiez d\'un hébergement à un autre sans rien ranger sur votre disque. Pratique le jour du déménagement.',
          '<b>A server in each column.</b> Pick the source from the left column\'s menu, then copy from one host to another without keeping anything on your disk. Handy on moving day.'
      ) ?></p></li>
      <li><span class="perm">-rwxr-xr-x</span><span class="nm">terminal.ssh</span><p><?= t(
          '<b>Un terminal dans la fenêtre</b>, ouvert dans le dossier affiché, en bas ou en plein écran. Plus besoin de jongler entre deux applications.',
          '<b>A terminal inside the window</b>, opened in the folder on screen, docked or full screen. No more juggling two apps.'
      ) ?></p></li>
      <li><span class="perm">-rw-r--r--</span><span class="nm"><?= t('editeur', 'editor') ?>.php</span><p><?= t(
          '<b>Double-clic, on corrige, on enregistre :</b> le fichier est déjà sur le serveur. Coloration syntaxique incluse, ou votre éditeur habituel si vous préférez.',
          '<b>Double-click, fix, save:</b> the file is already back on the server. Syntax highlighting included, or your usual editor if you prefer.'
      ) ?></p></li>
      <li><span class="perm">-rw-r--r--</span><span class="nm"><?= t('comparer', 'compare') ?>.diff</span><p><?= t(
          '<b>« Qui a touché à ce fichier ? »</b> La version du poste et celle du serveur côte à côte, les différences en couleur. Vous gardez celle que vous voulez.',
          '<b>“Who touched this file?”</b> Your copy and the server\'s side by side, differences in colour. Keep whichever you want.'
      ) ?></p></li>
      <li><span class="perm">-rwxr-xr-x</span><span class="nm"><?= t('synchro', 'sync') ?>.sh</span><p><?= t(
          '<b>Seulement ce qui a changé.</b> Comparez deux dossiers, voyez les écarts, validez. Ou activez l\'envoi automatique à chaque enregistrement. Les .DS_Store et autres fichiers que macOS sème partout restent chez vous.',
          '<b>Only what changed.</b> Compare two folders, review the differences, confirm. Or turn on automatic upload on every save. The .DS_Store and other files macOS scatters everywhere stay with you.'
      ) ?></p></li>
      <li><span class="perm">-rw-------</span><span class="nm"><?= t('filet', 'safety-net') ?>.bak</span><p><?= t(
          '<b>Une copie datée avant chaque écrasement</b>, si vous le souhaitez. La boulette du vendredi soir se rattrape en deux clics.',
          '<b>A dated copy before every overwrite</b>, if you want one. Friday-evening blunders are undone in two clicks.'
      ) ?></p></li>
      <li><span class="perm">-rw-------</span><span class="nm"><?= t('sauvegarde', 'backup') ?>.ebsoftftp.json</span><p><?= t(
          '<b>Favoris nommés et sauvegarde chiffrée.</b> Donnez un nom à vos dossiers favoris, puis exportez sites et favoris dans un fichier protégé par une phrase secrète, à recharger sur un autre poste ou après une réinstallation.',
          '<b>Named favourites and an encrypted backup.</b> Name your favourite folders, then export sites and favourites to a passphrase-protected file, ready to load on another computer or after a reinstall.'
      ) ?></p></li>
      <li><span class="perm">drwx------</span><span class="nm"><?= t('coffre', 'vault') ?>/</span><p><?= t(
          '<b>Mots de passe chiffrés</b> par le trousseau de macOS ou de Windows. Rien n\'est envoyé ailleurs que sur vos serveurs.',
          '<b>Passwords encrypted</b> by the macOS or Windows keychain. Nothing is sent anywhere but to your own servers.'
      ) ?></p></li>
      <li><span class="perm">-rw-r--r--</span><span class="nm"><?= t('lien', 'link') ?>-s3.url</span><p><?= t(
          '<b>Stockage S3 complet :</b> gros fichiers envoyés en plusieurs parties, reprise après coupure, liens de partage temporaires.',
          '<b>Full S3 storage:</b> large files sent in parts, resume after a dropped connection, temporary share links.'
      ) ?></p></li>
      <li><span class="perm">-rwxr-xr-x</span><span class="nm">confetti.sh</span><p><?= t(
          '<b>Des confettis et un petit son</b> à la fin d\'un gros transfert, sept styles dont l\'Ocre maison, une couleur par site pour ne jamais confondre la production et le bac à sable. Tout se désactive, promis.',
          '<b>Confetti and a little chime</b> when a big transfer ends, seven styles including our own Ochre, one colour per site so you never mix up production and the sandbox. It all switches off, promise.'
      ) ?> <button type="button" class="party" id="fete">./confetti.sh</button></p></li>
    </ul>
  </div>
</section>

<section id="filezilla">
  <div class="wrap">
    <h2><span class="path"><b>$</b> diff filezilla ebsoftftp</span><?= t('« Pourquoi pas FileZilla ? »', '“Why not FileZilla?”') ?></h2>
    <p class="lead"><?= t(
        'FileZilla est gratuit, libre, éprouvé depuis vingt ans, et il fait très bien son travail. EBSoftFTP vise autre chose : tout avoir dans une seule fenêtre, agréable à regarder.',
        'FileZilla is free, open source, proven over twenty years, and very good at its job. EBSoftFTP aims at something else: everything in one window that is pleasant to look at.'
    ) ?></p>
    <div class="diff" role="table" aria-label="<?= t('Comparaison entre FileZilla et EBSoftFTP', 'FileZilla and EBSoftFTP compared') ?>">
      <div class="dh" role="row"><span role="columnheader"></span><span role="columnheader"><?= t('FileZilla (version gratuite)', 'FileZilla (free edition)') ?></span><span role="columnheader">EBSoftFTP</span></div>
      <div class="dr" role="row"><span role="rowheader">FTP, FTPS, SFTP</span><span role="cell" class="egal"><?= t('Oui', 'Yes') ?></span><span role="cell" class="egal"><?= t('Oui', 'Yes') ?></span></div>
      <div class="dr" role="row"><span role="rowheader"><?= t('Code source ouvert', 'Open source') ?></span><span role="cell" class="egal"><?= t('Oui, licence GPL', 'Yes, GPL licence') ?></span><span role="cell" class="egal"><?= t('Oui, licence MIT', 'Yes, MIT licence') ?></span></div>
      <div class="dr" role="row"><span role="rowheader">SMB, WebDAV, S3</span><span role="cell" class="moins"><?= t('S3 et WebDAV dans la version Pro, payante', 'S3 and WebDAV in the paid Pro edition') ?></span><span role="cell" class="plus"><?= t('Oui', 'Yes') ?></span></div>
      <div class="dr" role="row"><span role="rowheader"><?= t('Terminal SSH', 'SSH terminal') ?></span><span role="cell" class="moins"><?= t('Non', 'No') ?></span><span role="cell" class="plus"><?= t('Dans la fenêtre', 'Inside the window') ?></span></div>
      <div class="dr" role="row"><span role="rowheader"><?= t('Éditeur', 'Editor') ?></span><span role="cell" class="moins"><?= t('Ouvre un éditeur externe', 'Opens an external editor') ?></span><span role="cell" class="plus"><?= t('Intégré, ou externe au choix', 'Built in, or external if you prefer') ?></span></div>
      <div class="dr" role="row"><span role="rowheader"><?= t('Comparer un fichier', 'Compare a file') ?></span><span role="cell" class="moins"><?= t('Comparaison de dossiers seulement', 'Folder comparison only') ?></span><span role="cell" class="plus"><?= t('Ligne à ligne', 'Line by line') ?></span></div>
      <div class="dr" role="row"><span role="rowheader"><?= t('Copie avant écrasement', 'Copy before overwrite') ?></span><span role="cell" class="moins"><?= t('Non', 'No') ?></span><span role="cell" class="plus"><?= t('En option', 'Optional') ?></span></div>
      <div class="dr" role="row"><span role="rowheader"><?= t('Mots de passe', 'Passwords') ?></span><span role="cell" class="moins"><?= t('En clair par défaut, chiffrés avec un mot de passe principal', 'Plain text by default, encrypted with a master password') ?></span><span role="cell" class="plus"><?= t('Chiffrés par le trousseau du système', 'Encrypted by the system keychain') ?></span></div>
      <div class="dr" role="row"><span role="rowheader">Linux, Mac Intel</span><span role="cell" class="plus"><?= t('Oui', 'Yes') ?></span><span role="cell" class="moins"><?= t('Non', 'No') ?></span></div>
      <div class="dr" role="row"><span role="rowheader"><?= t('Ancienneté', 'Track record') ?></span><span role="cell" class="plus"><?= t('Plus de vingt ans de pratique', 'More than twenty years in the field') ?></span><span role="cell" class="moins"><?= t('Tout jeune', 'Brand new') ?></span></div>
    </div>
    <p class="verdict"><?= t(
        'Sous Linux ou sur un Mac Intel, gardez FileZilla. Si vous passez vos journées entre un client FTP, un terminal et un éditeur, essayez celui-ci.',
        'On Linux or an Intel Mac, stick with FileZilla. If you spend your days between an FTP client, a terminal and an editor, give this one a try.'
    ) ?></p>
  </div>
</section>

<section id="libre">
  <div class="wrap joy">
    <div>
      <h2><span class="path"><b>$</b> git clone ebsoftftp</span><?= t('Gratuit, libre, et muet comme une tombe', 'Free, open, and silent as the grave') ?></h2>
      <p class="lead"><?= t(
          'EBSoftFTP ne parle qu\'à vos serveurs. Pas de compte, pas de publicité, pas de mesure d\'audience, et le code est public pour le prouver.',
          'EBSoftFTP only talks to your own servers. No account, no ads, no analytics, and the code is public to prove it.'
      ) ?></p>
      <div class="acts">
        <a class="party" href="<?= DEPOT ?>" rel="noopener"><?= t('Voir le code sur GitHub', 'View the code on GitHub') ?></a>
        <?php if (DON !== ''): ?><a class="party don" href="<?= e(DON) ?>" rel="noopener"><?= t('♥ Offrir un café', '♥ Buy me a coffee') ?></a><?php endif; ?>
      </div>
      <?php if (DON !== ''): ?><p class="fine"><?= t('Les dons sont facultatifs et ne débloquent rien : tout est déjà là.', 'Donations are optional and unlock nothing: everything is already there.') ?></p><?php endif; ?>
    </div>
    <ul>
      <li><?= t('<b>Licence MIT.</b> Utilisation libre, y compris au travail.', '<b>MIT licence.</b> Free to use, at work too.') ?></li>
      <li><?= t('<b>Vos données restent chez vous.</b> Sites, mots de passe et statistiques ne quittent pas votre poste.', '<b>Your data stays with you.</b> Sites, passwords and statistics never leave your computer.') ?></li>
      <li><?= t('<b>Une seule connexion hors de vos serveurs :</b> la recherche de mise à jour, qui demande à ce site le numéro de la dernière version. Elle transmet votre numéro de version et Mac ou Windows, rien d\'autre, et rien n\'est enregistré. Si vous téléchargez ensuite la mise à jour, ce téléchargement est compté comme ceux de cette page.', '<b>One single connection besides your servers:</b> the update check, which asks this site for the latest version number. It sends your version number and Mac or Windows, nothing else, and nothing is stored. If you then download the update, that download is counted like those on this page.') ?></li>
      <li><?= t('<b>Cette page non plus ne vous suit pas :</b> aucun cookie, aucun script tiers, aucune police chargée ailleurs. Seuls les téléchargements sont comptés, par jour, par version et par système, sans adresse IP ni rien qui vous identifie.', '<b>This page does not follow you either:</b> no cookies, no third-party scripts, no fonts loaded from elsewhere. Only downloads are counted, per day, version and system, with no IP address or anything that identifies you.') ?></li>
      <li><?= t('<b>Français et anglais</b>, selon la langue de votre système ou votre choix.', '<b>English and French</b>, following your system language or your own choice.') ?></li>
      <li><?= t('<b>Un bug, une idée ?</b> Ouvrez un ticket sur GitHub.', '<b>A bug, an idea?</b> Open an issue on GitHub.') ?></li>
    </ul>
  </div>
</section>

<section id="telecharger">
  <div class="wrap">
    <h2><span class="path"><b>$</b> ls -l <?= t('telecharger', 'download') ?>/</span><?= t('Prêt à déplacer des montagnes de fichiers ?', 'Ready to move mountains of files?') ?></h2>
    <?php if ($version !== ''): ?><p class="lead"><?= t('Dernière version : ', 'Latest version: ') . '<b class="ver">' . e($version) . '</b>' . ($dateTexte ? t(', publiée le ', ', released ') . e($dateTexte) : '') ?>. <?= t('L\'application vous prévient quand une nouvelle version est en ligne.', 'The app tells you when a new version is out.') ?></p><?php endif; ?>
    <ul class="dir">
      <?= ligne_paquet($mac, 'mac', 'Mac', t('Apple Silicon (M1 et suivantes), image disque', 'Apple Silicon (M1 and later), disk image')) ?>
      <?= ligne_paquet($win, 'win', t('Windows, installation', 'Windows, installer'), t('Windows 10 et 11, 64 bits', 'Windows 10 and 11, 64-bit')) ?>
      <?= ligne_paquet($portable, 'winp', t('Windows, portable', 'Windows, portable'), t('rien à installer, tient sur une clé USB', 'nothing to install, fits on a USB stick')) ?>
    </ul>
    <div class="notes">
      <div class="note">
        <h3><?= t('Premier lancement sur Mac', 'First launch on Mac') ?></h3>
        <?= t('Ouvrez l\'image disque et glissez EBSoftFTP dans Applications.', 'Open the disk image and drag EBSoftFTP into Applications.') ?>
        <ol><li><?= t('macOS peut refuser d\'ouvrir l\'application.', 'macOS may refuse to open the app.') ?></li><li><?= t('Allez dans <b>Réglages Système → Confidentialité et sécurité</b>.', 'Go to <b>System Settings → Privacy &amp; Security</b>.') ?></li><li><?= t('Cliquez sur <b>Ouvrir quand même</b>. C\'est à faire une seule fois.', 'Click <b>Open Anyway</b>. You only do this once.') ?></li></ol>
      </div>
      <div class="note">
        <h3><?= t('Premier lancement sur Windows', 'First launch on Windows') ?></h3>
        <?= t('Lancez l\'installation, ou la version portable sans rien installer.', 'Run the installer, or the portable version with nothing to install.') ?>
        <ol><li><?= t('Windows peut afficher « Windows a protégé votre ordinateur ».', 'Windows may show “Windows protected your PC”.') ?></li><li><?= t('Cliquez sur <b>Informations complémentaires</b>.', 'Click <b>More info</b>.') ?></li><li><?= t('Puis sur <b>Exécuter quand même</b>.', 'Then <b>Run anyway</b>.') ?></li></ol>
      </div>
    </div>
  </div>
</section>
</main>

<footer>
  <div class="wrap"><span>© EBSoft 2026 · <?= t('logiciel libre sous licence MIT', 'open source under the MIT licence') ?> · <a href="<?= DEPOT ?>" rel="noopener">GitHub</a> · <a href="<?= $en ? '../' : 'en/' ?>" hreflang="<?= $en ? 'fr' : 'en' ?>"><?= $en ? 'Français' : 'English' ?></a></span><span>exit 0</span></div>
</footer>

<script>var TXT = <?= json_encode($txtJs, JSON_UNESCAPED_UNICODE | JSON_HEX_TAG) ?>;</script>
<script>
(function () {
  'use strict';
  var calme = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var ua = navigator.userAgent, estWin = /Windows/i.test(ua), estMac = /Macintosh|Mac OS X/i.test(ua) && !/iPhone|iPad/i.test(ua);

  // Le bouton principal et la ligne du listing suivent le système du visiteur
  var p = document.getElementById('principal');
  if (p && estWin && p.dataset.win) {
    p.href = p.dataset.win; p.querySelector('b').textContent = TXT.win; p.querySelector('small').textContent = TXT.bits + p.dataset.winT;
  }
  var ici = document.querySelector('.dir li[data-os="' + (estWin ? 'win' : estMac ? 'mac' : '') + '"]:not(.off)');
  if (ici) ici.classList.add('here');

  // Visite : quatre captures, une légende
  var legendes = TXT.legendes;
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
  function fini(l) { l.classList.add('ok'); l.querySelector('.p').textContent = TXT.fini; l.querySelector('.t i').style.width = '100%'; }
  function jouer(fete) {
    var moi = ++tour, i = 0;
    lignes.forEach(function (l) { l.classList.remove('ok'); l.querySelector('.p').textContent = '0 %'; l.querySelector('.t i').style.width = '0'; });
    if (calme) { lignes.forEach(fini); bilan.textContent = TXT.tous; return; }
    function suivant() {
      if (moi !== tour) return;
      if (i >= lignes.length) { bilan.textContent = TXT.tous; if (fete) depuis(file); return; }
      var l = lignes[i], duree = 350 + Math.min(2600, Math.sqrt(+l.dataset.ko) * 11), t0 = performance.now();
      bilan.textContent = (lignes.length - i) + (lignes.length - i > 1 ? TXT.resteN : TXT.reste1);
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
