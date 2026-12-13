<?php
/**
 * EBSoftFTP — repérage des paquets en ligne (PHP 7.4). Utilisé par index.php et maj.php.
 *
 * Publier une version : déposer dans ce dossier
 *   EBSoftFTP-x.y.z-mac.dmg, EBSoftFTP-x.y.z-installation.exe, EBSoftFTP-x.y.z-portable.exe
 * et, si vous le souhaitez, décrire les nouveautés dans notes.txt (et notes-en.txt en anglais).
 * La version la plus récente est repérée seule. Pour retirer une version, supprimez ses fichiers.
 */

if (basename($_SERVER['SCRIPT_FILENAME'] ?? '') === basename(__FILE__)) {
    http_response_code(404);
    exit;
}

/** Renvoie le fichier le plus récent (par numéro de version) pour un suffixe donné, ou null. */
function dernier_fichier(string $suffixe): ?array
{
    $trouve = null;
    $liste = glob(__DIR__ . '/EBSoftFTP-*-' . $suffixe) ?: [];
    foreach ($liste as $chemin) {
        $nom = basename($chemin);
        if (!is_file($chemin) || !preg_match('/^EBSoftFTP-(\d+\.\d+\.\d+)-/', $nom, $m)) {
            continue;
        }
        if ($trouve === null || version_compare($m[1], $trouve['version'], '>')) {
            $trouve = [
                'nom' => $nom,
                'version' => $m[1],
                'taille' => (int) filesize($chemin),
                'date' => (int) filemtime($chemin),
            ];
        }
    }
    return $trouve;
}

/** Les trois paquets en ligne : ['mac' => ?array, 'win' => ?array, 'portable' => ?array]. */
function paquets(): array
{
    return [
        'mac' => dernier_fichier('mac.dmg'),
        'win' => dernier_fichier('installation.exe'),
        'portable' => dernier_fichier('portable.exe'),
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
