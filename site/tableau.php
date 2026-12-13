<?php
/**
 * EBSoftFTP — tableau de bord des téléchargements (PHP 7.4).
 *
 * Accès par mot de passe. Au premier passage, la page demande d'en choisir un : son empreinte
 * (password_hash) est rangée dans stats/acces.php, jamais le mot de passe lui-même.
 * Mot de passe oublié : supprimez stats/acces.php sur le serveur, la page en redemandera un.
 */
require __DIR__ . '/stats.php';
require __DIR__ . '/paquets.php';

header('Cache-Control: no-store');
header('X-Robots-Tag: noindex, nofollow');
header('X-Frame-Options: DENY');
header('Referrer-Policy: no-referrer');
header("Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");

function h($v): string
{
    return htmlspecialchars((string) $v, ENT_QUOTES, 'UTF-8');
}

function nombre(int $n): string
{
    return number_format($n, 0, ',', "\u{202F}");
}

function mises_a_jour(int $n): string
{
    return nombre($n) . ($n > 1 ? ' mises à jour' : ' mise à jour');
}

/* ------------------------------------------------------------------ accès */
$https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
$ici = (string) ($_SERVER['SCRIPT_NAME'] ?? 'tableau.php');
session_name('ebftp_tableau');
session_set_cookie_params(['lifetime' => 0, 'path' => $ici, 'secure' => $https, 'httponly' => true, 'samesite' => 'Strict']);
session_start();
if (empty($_SESSION['jeton'])) {
    $_SESSION['jeton'] = bin2hex(random_bytes(16));
}

$empreinte = '';
if (is_file(FICHIER_ACCES)) {
    $lu = include FICHIER_ACCES;
    $empreinte = is_string($lu) ? $lu : '';
}

$erreur = '';
if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'POST') {
    $action = (string) ($_POST['action'] ?? '');
    if (!hash_equals($_SESSION['jeton'], (string) ($_POST['jeton'] ?? ''))) {
        $erreur = 'La page a expiré, recommencez.';
    } elseif ($action === 'creer' && $empreinte === '') {
        $mdp = (string) ($_POST['mdp'] ?? '');
        if (strlen($mdp) < 10) {
            $erreur = 'Choisissez au moins 10 caractères.';
        } elseif ($mdp !== (string) ($_POST['mdp2'] ?? '')) {
            $erreur = 'Les deux saisies ne sont pas identiques.';
        } elseif (!preparer_dossier_stats()) {
            $erreur = 'Le dossier stats/ ne peut pas être créé : vérifiez les droits d\'écriture du dossier du site.';
        } else {
            $contenu = "<?php\n// Empreinte du mot de passe du tableau de bord. Supprimez ce fichier pour en choisir un autre.\n"
                . "if (basename(\$_SERVER['SCRIPT_FILENAME'] ?? '') === basename(__FILE__)) { http_response_code(404); exit; }\n"
                . 'return ' . var_export(password_hash($mdp, PASSWORD_DEFAULT), true) . ";\n";
            // x : échoue si un autre visiteur a créé le fichier entre-temps
            $f = @fopen(FICHIER_ACCES, 'x');
            if ($f === false) {
                $erreur = 'Un mot de passe vient déjà d\'être choisi.';
            } else {
                fwrite($f, $contenu);
                fclose($f);
                @chmod(FICHIER_ACCES, 0640);
                session_regenerate_id(true);
                $_SESSION['entre'] = true;
            }
        }
    } elseif ($action === 'entrer' && $empreinte !== '') {
        if (password_verify((string) ($_POST['mdp'] ?? ''), $empreinte)) {
            session_regenerate_id(true);
            $_SESSION['entre'] = true;
        } else {
            sleep(2);
            $erreur = 'Mot de passe incorrect.';
        }
    } elseif ($action === 'sortir') {
        $_SESSION = [];
        session_destroy();
    }
    if ($erreur === '') {
        header('Location: ' . $ici . (isset($_GET['jours']) ? '?jours=' . (int) $_GET['jours'] : ''), true, 303);
        exit;
    }
}
$entre = !empty($_SESSION['entre']) && $empreinte !== '';

/* ------------------------------------------------------------- chiffres */
$periodes = [7 => '7 jours', 30 => '30 jours', 90 => '90 jours', 365 => '1 an'];
$jours = (int) ($_GET['jours'] ?? 30);
if (!isset($periodes[$jours])) {
    $jours = 30;
}

$parVersion = [];
$parJour = [];
$totaux = ['page' => 0, 'maj' => 0];
$enLigne = derniere_version(paquets())['version'];
if ($entre) {
    foreach (lire_compteurs()['jours'] as $jour => $versions) {
        foreach ((array) $versions as $version => $origines) {
            foreach ((array) $origines as $origine => $paquets) {
                if ($origine !== 'page' && $origine !== 'maj') {
                    continue;
                }
                foreach ((array) $paquets as $paquet => $n) {
                    $n = (int) $n;
                    $parVersion[$version][$origine][$paquet] = ($parVersion[$version][$origine][$paquet] ?? 0) + $n;
                    $parJour[$jour][$origine] = ($parJour[$jour][$origine] ?? 0) + $n;
                    $totaux[$origine] += $n;
                }
            }
        }
    }
    if ($enLigne !== '' && !isset($parVersion[$enLigne])) {
        $parVersion[$enLigne] = [];
    }
    uksort($parVersion, function ($a, $b) {
        return version_compare((string) $b, (string) $a);
    });
}

// les jours de la période, du plus ancien au plus récent
$serie = [];
$debut = new DateTime('today');
$debut->modify('-' . ($jours - 1) . ' days');
for ($i = 0; $i < $jours; $i++) {
    $j = $debut->format('Y-m-d');
    $serie[$j] = ['page' => $parJour[$j]['page'] ?? 0, 'maj' => $parJour[$j]['maj'] ?? 0];
    $debut->modify('+1 day');
}
$periode = ['page' => 0, 'maj' => 0];
foreach ($serie as $v) {
    $periode['page'] += $v['page'];
    $periode['maj'] += $v['maj'];
}
$aujourdhui = end($serie);

/** Haut de l'axe : 4 graduations entières et « rondes » (1, 2, 5 × 10^n) au-dessus de $n. */
function plafond_rond(int $n): int
{
    $brut = max(1, (int) ceil($n / 4));
    $p = (int) pow(10, floor(log10($brut)));
    foreach ([1, 2, 2.5, 5, 10] as $k) {
        $pas = $k * $p;
        if ($pas >= $brut && $pas == (int) $pas) { // 2,5 seulement à partir de 25
            return 4 * (int) $pas;
        }
    }
    return 40 * $p;
}

/** Rectangle aux coins supérieurs arrondis, posé sur sa base. */
function barre(float $x, float $y, float $l, float $h, float $r): string
{
    $r = min($r, $l / 2, $h);
    $f = function ($v) {
        return rtrim(rtrim(number_format($v, 2, '.', ''), '0'), '.');
    };
    return 'M' . $f($x) . ' ' . $f($y + $h) . 'V' . $f($y + $r) . 'Q' . $f($x) . ' ' . $f($y) . ' ' . $f($x + $r) . ' ' . $f($y)
        . 'H' . $f($x + $l - $r) . 'Q' . $f($x + $l) . ' ' . $f($y) . ' ' . $f($x + $l) . ' ' . $f($y + $r) . 'V' . $f($y + $h) . 'Z';
}

$moisCourts = ['', 'janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
function date_courte(string $j, array $mois): string
{
    $d = DateTime::createFromFormat('Y-m-d', $j);
    return (int) $d->format('j') . ' ' . $mois[(int) $d->format('n')];
}
?><!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Téléchargements — EBSoftFTP</title>
<link rel="icon" href="assets/favicon.ico" sizes="48x48">
<style>
:root {
  --bg: #140906; --card: #21100b; --card-2: #2e1710; --line: #40211a; --line-2: #5f3226;
  --text: #fbe9de; --muted: #cf9f88; --faint: #96695a; --no: #f0514e;
  --site: #e8744a; --maj: #3c9fd6;
  --mono: "SF Mono", ui-monospace, "Cascadia Mono", "Segoe UI Mono", Menlo, Consolas, monospace;
  --sans: -apple-system, BlinkMacSystemFont, "Segoe UI Variable Text", "Segoe UI", "Helvetica Neue", sans-serif;
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--text); font: 15px/1.5 var(--sans); }
.wrap { max-width: 1120px; margin: 0 auto; padding: 28px 22px 60px; }
header { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; margin-bottom: 26px; }
header img { width: 38px; height: 38px; }
h1 { font: 700 22px/1.1 var(--mono); letter-spacing: -.03em; margin: 0; }
h1 small { display: block; font: 500 12px var(--mono); color: var(--faint); letter-spacing: 0; margin-top: 4px; }
h2 { font: 700 15px var(--mono); margin: 0 0 14px; letter-spacing: -.01em; }
.sp { flex: 1; }
.periodes { display: flex; gap: 4px; padding: 3px; border: 1px solid var(--line); border-radius: 10px; background: var(--card); }
.periodes a { color: var(--muted); text-decoration: none; font: 600 12.5px var(--mono); padding: 6px 11px; border-radius: 7px; }
.periodes a.on { background: var(--card-2); color: var(--text); box-shadow: inset 0 0 0 1px var(--line-2); }
button, .btn { font: 600 13px var(--sans); color: var(--text); background: var(--card-2); border: 1px solid var(--line-2); border-radius: 9px; padding: 8px 14px; cursor: pointer; }
button.primary { background: var(--site); border-color: var(--site); color: #1d0b05; }
.tuiles { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 18px; }
.tuile, .carte { background: var(--card); border: 1px solid var(--line); border-radius: 14px; padding: 16px 18px; }
.tuile b { display: block; font: 700 30px/1.1 var(--mono); letter-spacing: -.04em; margin: 6px 0 2px; }
.tuile span { color: var(--muted); font-size: 13px; }
.tuile small { color: var(--faint); font-size: 12px; }
.carte { margin-bottom: 18px; }
.legende { display: flex; gap: 18px; font-size: 13px; color: var(--muted); margin: -4px 0 12px; }
.legende i { display: inline-block; width: 10px; height: 10px; border-radius: 3px; margin-right: 6px; vertical-align: -1px; }
.graphe { position: relative; overflow-x: auto; overflow-y: visible; }
.graphe svg { display: block; width: 100%; height: auto; overflow: visible; }
.graphe .grille line { stroke: var(--line); stroke-width: 1; }
.graphe .axe { fill: var(--faint); font: 11px var(--mono); }
.graphe .site { fill: var(--site); }
.graphe .maj { fill: var(--maj); }
.graphe .zone { fill: transparent; cursor: default; }
.graphe .zone:hover, .graphe .zone.on { fill: rgba(251, 233, 222, .06); }
.bulle { position: absolute; pointer-events: none; background: #2e1710f2; border: 1px solid var(--line-2); border-radius: 10px; padding: 8px 11px; font-size: 12.5px; white-space: nowrap; transform: translate(-50%, calc(-100% - 10px)); display: none; box-shadow: 0 8px 24px #0008; }
.bulle b { font-family: var(--mono); display: block; margin-bottom: 3px; }
.bulle i { display: inline-block; width: 8px; height: 8px; border-radius: 2px; margin-right: 6px; }
.vide { color: var(--faint); font-size: 13.5px; padding: 30px 0; text-align: center; }
.tableau { overflow-x: auto; }
table { border-collapse: collapse; width: 100%; font-size: 13.5px; }
th, td { padding: 8px 10px; text-align: right; border-bottom: 1px solid var(--line); white-space: nowrap; }
th:first-child, td:first-child { text-align: left; }
thead th { color: var(--faint); font: 600 11.5px var(--mono); text-transform: uppercase; letter-spacing: .04em; vertical-align: bottom; }
thead tr.groupe th { border-bottom: 0; padding-bottom: 0; }
thead tr.groupe th span { display: block; border-bottom: 2px solid; padding-bottom: 4px; }
td { font-family: var(--mono); font-variant-numeric: tabular-nums; }
td.zero { color: var(--faint); }
tfoot td { font-weight: 700; border-bottom: 0; border-top: 1px solid var(--line-2); }
.badge { font: 600 10.5px var(--sans); color: #1d0b05; background: #86d0aa; border-radius: 5px; padding: 1px 6px; margin-left: 8px; vertical-align: 1px; }
details summary { cursor: pointer; color: var(--muted); font-size: 13.5px; }
details table { margin-top: 12px; }
.note { color: var(--faint); font-size: 12.5px; margin-top: 22px; }
.acces { max-width: 380px; margin: 12vh auto 0; }
.acces form { display: grid; gap: 10px; margin-top: 16px; }
.acces input { font: 15px var(--sans); color: var(--text); background: var(--bg); border: 1px solid var(--line-2); border-radius: 9px; padding: 10px 12px; }
.acces p { color: var(--muted); font-size: 14px; margin: 8px 0 0; }
.erreur { color: var(--no); font-size: 13.5px; }
@media (max-width: 760px) { .tuiles { grid-template-columns: repeat(2, 1fr); } .tuile b { font-size: 24px; } .graphe svg { min-width: 640px; } .wrap { padding: 20px 14px 40px; } }
</style>
</head>
<body>
<div class="wrap">
<?php if (!$entre): ?>
  <div class="acces carte">
    <h1>EBSoftFTP<small>tableau de bord des téléchargements</small></h1>
    <?php if ($empreinte === ''): ?>
      <p>Première visite : choisissez le mot de passe de cette page. Seule son empreinte est gardée sur le serveur.</p>
      <form method="post">
        <input type="hidden" name="jeton" value="<?= h($_SESSION['jeton']) ?>">
        <input type="hidden" name="action" value="creer">
        <input type="password" name="mdp" placeholder="Mot de passe (10 caractères au moins)" autocomplete="new-password" required minlength="10" autofocus>
        <input type="password" name="mdp2" placeholder="Une seconde fois" autocomplete="new-password" required minlength="10">
        <?php if ($erreur !== ''): ?><div class="erreur"><?= h($erreur) ?></div><?php endif; ?>
        <button class="primary">Enregistrer et entrer</button>
      </form>
    <?php else: ?>
      <form method="post">
        <input type="hidden" name="jeton" value="<?= h($_SESSION['jeton']) ?>">
        <input type="hidden" name="action" value="entrer">
        <input type="password" name="mdp" placeholder="Mot de passe" autocomplete="current-password" required autofocus>
        <?php if ($erreur !== ''): ?><div class="erreur"><?= h($erreur) ?></div><?php endif; ?>
        <button class="primary">Entrer</button>
      </form>
    <?php endif; ?>
  </div>
<?php else: ?>
  <header>
    <img src="assets/icone.png" alt="">
    <h1>Téléchargements<small>EBSoftFTP<?= $enLigne !== '' ? ' · version en ligne ' . h($enLigne) : '' ?></small></h1>
    <span class="sp"></span>
    <nav class="periodes" aria-label="Période">
      <?php foreach ($periodes as $n => $nom): ?><a href="?jours=<?= $n ?>"<?= $n === $jours ? ' class="on" aria-current="page"' : '' ?>><?= h($nom) ?></a><?php endforeach; ?>
    </nav>
    <form method="post"><input type="hidden" name="jeton" value="<?= h($_SESSION['jeton']) ?>"><input type="hidden" name="action" value="sortir"><button>Sortir</button></form>
  </header>

  <div class="tuiles">
    <div class="tuile"><span>Aujourd'hui</span><b><?= nombre($aujourdhui['page'] + $aujourdhui['maj']) ?></b><small><?= nombre($aujourdhui['page']) ?> site · <?= mises_a_jour($aujourdhui['maj']) ?></small></div>
    <div class="tuile"><span>Sur <?= h($periodes[$jours]) ?></span><b><?= nombre($periode['page'] + $periode['maj']) ?></b><small><?= nombre($periode['page']) ?> site · <?= mises_a_jour($periode['maj']) ?></small></div>
    <div class="tuile"><span>Depuis le site, en tout</span><b><?= nombre($totaux['page']) ?></b><small>boutons de la page</small></div>
    <div class="tuile"><span>Mises à jour, en tout</span><b><?= nombre($totaux['maj']) ?></b><small>liens proposés par l'application</small></div>
  </div>

  <section class="carte">
    <h2>Téléchargements par jour</h2>
    <div class="legende"><span><i style="background:var(--site)"></i>Site</span><span><i style="background:var(--maj)"></i>Mises à jour</span></div>
    <?php
    $L = 1000; $H = 260; $g = 34; $bas = 24; $haut = 8;
    $lp = $L - $g; $hp = $H - $bas - $haut;
    $max = 0;
    foreach ($serie as $v) {
        $max = max($max, $v['page'] + $v['maj']);
    }
    $plafond = plafond_rond($max);
    $pas = $lp / count($serie);
    $ecart = $pas >= 6 ? 2 : ($pas >= 3 ? 1 : 0);
    $lb = max(1, $pas - $ecart);
    $chaque = max(1, (int) ceil(count($serie) / 8));
    ?>
    <div class="graphe" id="graphe">
      <svg viewBox="0 0 <?= $L ?> <?= $H ?>" role="img" aria-label="Téléchargements par jour, site et mises à jour, sur <?= h($periodes[$jours]) ?>">
        <g class="grille">
          <?php for ($k = 0; $k <= 4; $k++): $y = $haut + $hp - $hp * $k / 4; $val = $plafond * $k / 4; ?>
            <line x1="<?= $g ?>" x2="<?= $L ?>" y1="<?= round($y, 1) ?>" y2="<?= round($y, 1) ?>"<?= $k === 0 ? ' style="stroke:var(--line-2)"' : '' ?>></line>
            <text class="axe" x="<?= $g - 8 ?>" y="<?= round($y + 4, 1) ?>" text-anchor="end"><?= nombre((int) $val) ?></text>
          <?php endfor; ?>
        </g>
        <?php $i = 0; foreach ($serie as $jour => $v):
            $x = $g + $i * $pas + $ecart / 2;
            $yBase = $haut + $hp;
            $hs = $hp * $v['page'] / $plafond;
            $hm = $hp * $v['maj'] / $plafond;
            if ($v['page'] > 0):
                $haute = $v['maj'] === 0; ?>
            <path class="site" d="<?= $haute ? barre($x, $yBase - $hs, $lb, $hs, 4) : barre($x, $yBase - $hs, $lb, $hs, 0) ?>"></path>
          <?php endif;
            if ($v['maj'] > 0):
                $sep = $v['page'] > 0 ? 2 : 0;
                $hm2 = max(1, $hm - $sep); ?>
            <path class="maj" d="<?= barre($x, $yBase - $hs - $sep - $hm2, $lb, $hm2, 4) ?>"></path>
          <?php endif;
            $dernier = count($serie) - 1;
            // dates régulières, plus le dernier jour ; une date trop proche du dernier jour est sautée
            if (($i % $chaque === 0 && $dernier - $i >= max(2, $chaque * 0.6)) || $i === $dernier): ?>
            <text class="axe" x="<?= $i === $dernier ? $L : round($g + $i * $pas + $pas / 2, 1) ?>" y="<?= $H - 6 ?>" text-anchor="<?= $i === $dernier ? 'end' : 'middle' ?>"><?= h(date_courte($jour, $moisCourts)) ?></text>
          <?php endif; ?>
            <rect class="zone" x="<?= round($g + $i * $pas, 2) ?>" y="<?= $haut ?>" width="<?= round($pas, 2) ?>" height="<?= $hp ?>" data-j="<?= h(date_courte($jour, $moisCourts)) ?>" data-s="<?= $v['page'] ?>" data-m="<?= $v['maj'] ?>"><title><?= h(date_courte($jour, $moisCourts)) ?> : <?= $v['page'] ?> site, <?= $v['maj'] ?> mises à jour</title></rect>
        <?php $i++; endforeach; ?>
      </svg>
      <div class="bulle" id="bulle"></div>
    </div>
    <?php if ($periode['page'] + $periode['maj'] === 0): ?><div class="vide">Aucun téléchargement sur cette période.</div><?php endif; ?>
    <details>
      <summary>Voir les chiffres jour par jour</summary>
      <div class="tableau"><table>
        <thead><tr><th>Jour</th><th>Site</th><th>Mises à jour</th><th>Total</th></tr></thead>
        <tbody>
          <?php foreach (array_reverse($serie, true) as $jour => $v): $t = $v['page'] + $v['maj']; ?>
            <tr><td><?= h(date_courte($jour, $moisCourts)) ?> <?= h(substr($jour, 0, 4)) ?></td><td<?= $v['page'] ? '' : ' class="zero"' ?>><?= nombre($v['page']) ?></td><td<?= $v['maj'] ? '' : ' class="zero"' ?>><?= nombre($v['maj']) ?></td><td<?= $t ? '' : ' class="zero"' ?>><?= nombre($t) ?></td></tr>
          <?php endforeach; ?>
        </tbody>
      </table></div>
    </details>
  </section>

  <section class="carte">
    <h2>Par version, depuis le début</h2>
    <?php if (!$parVersion): ?>
      <div class="vide">Aucun téléchargement compté pour l'instant.</div>
    <?php else: ?>
    <div class="tableau"><table>
      <thead>
        <tr class="groupe"><th></th><th colspan="4"><span style="border-color:var(--site)">Site</span></th><th colspan="3"><span style="border-color:var(--maj)">Mises à jour</span></th><th></th></tr>
        <tr><th>Version</th><th>Mac</th><th>Windows</th><th>Portable</th><th>Total</th><th>Mac</th><th>Windows</th><th>Total</th><th>Ensemble</th></tr>
      </thead>
      <tbody>
        <?php
        $somme = array_fill(0, 8, 0);
        foreach ($parVersion as $version => $o):
            $p = $o['page'] ?? [];
            $u = $o['maj'] ?? [];
            $c = [
                $p['mac'] ?? 0, $p['win'] ?? 0, $p['portable'] ?? 0, 0,
                $u['mac'] ?? 0, ($u['win'] ?? 0) + ($u['portable'] ?? 0), 0, 0,
            ];
            $c[3] = $c[0] + $c[1] + $c[2];
            $c[6] = $c[4] + $c[5];
            $c[7] = $c[3] + $c[6];
            foreach ($c as $k => $n) {
                $somme[$k] += $n;
            }
            ?>
          <tr><td><?= h($version) ?><?= (string) $version === $enLigne ? '<span class="badge">en ligne</span>' : '' ?></td>
            <?php foreach ($c as $n): ?><td<?= $n ? '' : ' class="zero"' ?>><?= nombre($n) ?></td><?php endforeach; ?></tr>
        <?php endforeach; ?>
      </tbody>
      <tfoot><tr><td>Total</td><?php foreach ($somme as $n): ?><td><?= nombre($n) ?></td><?php endforeach; ?></tr></tfoot>
    </table></div>
    <?php endif; ?>
  </section>

  <p class="note">Un téléchargement est compté à chaque clic sur un bouton de la page ou sur le lien de mise à jour de l'application, robots exclus. Rien d'autre n'est enregistré : ni adresse IP, ni cookie, ni navigateur. Les mises à jour Windows réunissent installeur et portable. Heure de Paris.</p>
<?php endif; ?>
</div>
<?php if ($entre): ?>
<script>
(function () {
  var g = document.getElementById('graphe'), b = document.getElementById('bulle'), on = null;
  if (!g) return;
  function fermer() { b.style.display = 'none'; if (on) on.classList.remove('on'); on = null; }
  g.addEventListener('mousemove', function (e) {
    var z = e.target.closest('.zone');
    if (!z) { fermer(); return; }
    if (on !== z) { if (on) on.classList.remove('on'); on = z; z.classList.add('on'); }
    var s = +z.dataset.s, m = +z.dataset.m;
    b.innerHTML = '<b></b><div><i style="background:var(--site)"></i>Site : ' + s + '</div><div><i style="background:var(--maj)"></i>Mises à jour : ' + m + '</div><div style="color:var(--faint);margin-top:2px">Total : ' + (s + m) + '</div>';
    b.firstChild.textContent = z.dataset.j;
    var r = g.getBoundingClientRect(), zr = z.getBoundingClientRect();
    b.style.display = 'block';
    var x = Math.min(Math.max(zr.left + zr.width / 2 - r.left, b.offsetWidth / 2), r.width - b.offsetWidth / 2);
    b.style.left = x + 'px';
    b.style.top = (e.clientY - r.top) + 'px';
    var t = z.querySelector('title'); if (t) { z.dataset.t = t.textContent; t.remove(); }
  });
  g.addEventListener('mouseleave', fermer);
})();
</script>
<?php endif; ?>
</body>
</html>
