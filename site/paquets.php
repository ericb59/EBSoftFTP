<?php
/**
 * EBSoftFTP — repérage des paquets en ligne (PHP 7.4). Utilisé par page.php et maj.php.
 *
 * Publier une version : déposer
 *   telechargements/mac/EBSoftFTP-x.y.z-mac.dmg
 *   telechargements/windows/EBSoftFTP-x.y.z-installation.exe
 *   telechargements/windows/EBSoftFTP-x.y.z-portable.exe
 * et, si vous le souhaitez, décrire les nouveautés dans notes.txt (et notes-en.txt en anglais).
 * La version la plus récente est repérée seule. Pour retirer une version, supprimez ses fichiers.
 */

if (basename($_SERVER['SCRIPT_FILENAME'] ?? '') === basename(__FILE__)) {
    http_response_code(404);
    exit;
}

const DOSSIER_PAQUETS = 'telechargements';

/**
 * Renvoie le fichier le plus récent (par numéro de version) d'un sous-dossier pour un suffixe donné, ou null.
 * 'url' est le chemin relatif à la racine du site, par exemple telechargements/mac/EBSoftFTP-1.0.13-mac.dmg.
 */
function dernier_fichier(string $sousDossier, string $suffixe): ?array
{
    $trouve = null;
    $relatif = DOSSIER_PAQUETS . '/' . $sousDossier;
    $liste = glob(__DIR__ . '/' . $relatif . '/EBSoftFTP-*-' . $suffixe) ?: [];
    foreach ($liste as $chemin) {
        $nom = basename($chemin);
        if (!is_file($chemin) || !preg_match('/^EBSoftFTP-(\d+\.\d+\.\d+)-[\w.]+$/', $nom, $m)) {
            continue;
        }
        if ($trouve === null || version_compare($m[1], $trouve['version'], '>')) {
            $trouve = [
                'nom' => $nom,
                'url' => $relatif . '/' . $nom,
                'version' => $m[1],
                'taille' => (int) filesize($chemin),
                'date' => (int) filemtime($chemin),
            ];
        }
    }
    return $trouve;
}

/**
 * Lien compté vers un paquet (voir telecharger.php). $maj : lien proposé par l'application.
 * Exemple : telecharger.php/mac/EBSoftFTP-1.0.16-mac.dmg
 */
function lien_compte(array $f, bool $maj = false): string
{
    return 'telecharger.php/' . ($maj ? 'maj/' : '') . substr($f['url'], strlen(DOSSIER_PAQUETS) + 1);
}

/** Les trois paquets en ligne : ['mac' => ?array, 'win' => ?array, 'portable' => ?array]. */
function paquets(): array
{
    return [
        'mac' => dernier_fichier('mac', 'mac.dmg'),
        'win' => dernier_fichier('windows', 'installation.exe'),
        'portable' => dernier_fichier('windows', 'portable.exe'),
    ];
}

/** Version la plus récente parmi les paquets : ['version' => string, 'date' => int]. */
function derniere_version(array $paquets): array
{
    $version = '';
    $date = 0;
    foreach ($paquets as $f) {
        if ($f !== null && ($version === '' || version_compare($f['version'], $version, '>'))) {
            $version = $f['version'];
            $date = $f['date'];
        }
    }
    return ['version' => $version, 'date' => $date];
}

/** Texte des nouveautés (notes.txt ou notes-en.txt), limité à 4000 caractères. */
function notes(string $fichier): string
{
    $chemin = __DIR__ . '/' . $fichier;
    if (!is_file($chemin)) {
        return '';
    }
    return trim((string) substr((string) file_get_contents($chemin), 0, 4000));
}
