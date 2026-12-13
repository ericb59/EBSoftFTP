<?php
/**
 * EBSoftFTP — compte un téléchargement puis renvoie vers le fichier (PHP 7.4).
 *
 *   telecharger.php/mac/EBSoftFTP-1.0.16-mac.dmg       bouton du site
 *   telecharger.php/maj/mac/EBSoftFTP-1.0.16-mac.dmg   lien de mise à jour proposé par l'application
 *
 * Le chemin passe après le nom du script (et non en paramètre ?f=) parce que l'application
 * n'accepte qu'un chemin simple comme lien de mise à jour.
 */
require __DIR__ . '/stats.php';

$chemin = (string) ($_SERVER['PATH_INFO'] ?? '');
if ($chemin === '') {
    // serveurs qui ne renseignent pas PATH_INFO : on le retrouve dans l'adresse demandée
    $demande = (string) parse_url((string) ($_SERVER['REQUEST_URI'] ?? ''), PHP_URL_PATH);
    $script = (string) ($_SERVER['SCRIPT_NAME'] ?? '');
    if ($script !== '' && strpos($demande, $script) === 0) {
        $chemin = substr($demande, strlen($script));
    }
}
$chemin = rawurldecode(trim($chemin, '/'));

$motif = '#^(maj/)?(mac|windows)/(EBSoftFTP-(\d+\.\d+\.\d+)-(mac\.dmg|installation\.exe|portable\.exe))$#';
if (!preg_match($motif, $chemin, $m)) {
    http_response_code(404);
    header('Content-Type: text/plain; charset=utf-8');
    exit("Fichier introuvable.\n");
}
list(, $maj, $dossier, $nom, $version, $suffixe) = $m;
$relatif = 'telechargements/' . $dossier . '/' . $nom;
if (!is_file(__DIR__ . '/' . $relatif)) {
    http_response_code(404);
    header('Content-Type: text/plain; charset=utf-8');
    exit("Cette version n'est plus en ligne.\n");
}

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'GET' && !est_un_robot()) {
    $paquet = $suffixe === 'mac.dmg' ? 'mac' : ($suffixe === 'portable.exe' ? 'portable' : 'win');
    compter_telechargement($version, $paquet, $maj !== '' ? 'maj' : 'page');
}

$racine = rtrim(str_replace('\\', '/', dirname((string) ($_SERVER['SCRIPT_NAME'] ?? '/'))), '/');
header('Cache-Control: no-store');
header('X-Robots-Tag: noindex');
header('Location: ' . $racine . '/' . $relatif, true, 302);
