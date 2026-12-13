<?php
/**
 * EBSoftFTP — compteurs de téléchargements (PHP 7.4). Utilisé par telecharger.php et tableau.php.
 *
 * Seuls sont gardés, pour chaque jour : la version, le paquet (mac, win, portable) et l'origine
 * (page : bouton du site ; maj : lien proposé par l'application). Aucune adresse IP, aucun cookie,
 * aucun identifiant : on ne peut pas savoir qui a téléchargé, seulement combien de fois.
 *
 * Les données vont dans stats/ (créé au premier téléchargement, fermé au web par un .htaccess,
 * et chaque fichier commence par un exit PHP au cas où le .htaccess serait ignoré).
 */

if (basename($_SERVER['SCRIPT_FILENAME'] ?? '') === basename(__FILE__)) {
    http_response_code(404);
    exit;
}

date_default_timezone_set('Europe/Paris');

const DOSSIER_STATS = __DIR__ . '/stats';
const FICHIER_COMPTEURS = DOSSIER_STATS . '/compteurs.php';
const FICHIER_ACCES = DOSSIER_STATS . '/acces.php';
const ENTETE_PROTEGE = "<?php http_response_code(404); exit; ?>\n";
const PAQUETS_CONNUS = ['mac' => 'Mac', 'win' => 'Windows (installeur)', 'portable' => 'Windows (portable)'];

/** Crée stats/ et ses protections si besoin. */
function preparer_dossier_stats(): bool
{
    if (!is_dir(DOSSIER_STATS) && !@mkdir(DOSSIER_STATS, 0750, true) && !is_dir(DOSSIER_STATS)) {
        return false;
    }
    if (!is_file(DOSSIER_STATS . '/.htaccess')) {
        @file_put_contents(DOSSIER_STATS . '/.htaccess', "# Rien ici n'est servi au web\n<IfModule mod_authz_core.c>\n  Require all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\n  Order deny,allow\n  Deny from all\n</IfModule>\n");
    }
    if (!is_file(DOSSIER_STATS . '/index.html')) {
        @file_put_contents(DOSSIER_STATS . '/index.html', '');
    }
    return is_writable(DOSSIER_STATS);
}

/** Décode le contenu d'un fichier de compteurs. */
function decoder_compteurs(string $brut): array
{
    if (strpos($brut, ENTETE_PROTEGE) === 0) {
        $brut = substr($brut, strlen(ENTETE_PROTEGE));
    }
    $d = json_decode($brut, true);
    return is_array($d) && isset($d['jours']) && is_array($d['jours']) ? $d : ['jours' => []];
}

/** Ajoute un téléchargement au jour courant. Ne bloque jamais le téléchargement en cas d'échec. */
function compter_telechargement(string $version, string $paquet, string $origine): void
{
    if (!preparer_dossier_stats()) {
        return;
    }
    $f = @fopen(FICHIER_COMPTEURS, 'c+');
    if ($f === false) {
        return;
    }
    if (flock($f, LOCK_EX)) {
        $d = decoder_compteurs((string) stream_get_contents($f));
        $jour = date('Y-m-d');
        $n = $d['jours'][$jour][$version][$origine][$paquet] ?? 0;
        $d['jours'][$jour][$version][$origine][$paquet] = $n + 1;
        rewind($f);
        ftruncate($f, 0);
        fwrite($f, ENTETE_PROTEGE . json_encode($d, JSON_UNESCAPED_SLASHES));
        fflush($f);
        flock($f, LOCK_UN);
    }
    fclose($f);
}

/** Tous les compteurs : ['jours' => ['2026-12-13' => ['1.0.16' => ['page' => ['mac' => 3]]]]]. */
function lire_compteurs(): array
{
    if (!is_file(FICHIER_COMPTEURS)) {
        return ['jours' => []];
    }
    $f = @fopen(FICHIER_COMPTEURS, 'r');
    if ($f === false) {
        return ['jours' => []];
    }
    flock($f, LOCK_SH);
    $d = decoder_compteurs((string) stream_get_contents($f));
    flock($f, LOCK_UN);
    fclose($f);
    return $d;
}

/** Robots d'indexation et aperçus de liens : on ne les compte pas (l'agent n'est pas enregistré). */
function est_un_robot(): bool
{
    $agent = (string) ($_SERVER['HTTP_USER_AGENT'] ?? '');
    return $agent === '' || preg_match('/bot|crawl|spider|slurp|preview|facebookexternalhit|embedly|headless|lighthouse|monitor|python-|curl\/|wget|go-http|java\//i', $agent) === 1;
}
