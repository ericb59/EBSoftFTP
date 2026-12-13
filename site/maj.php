<?php
/**
 * EBSoftFTP — réponse au contrôle de mise à jour de l'application (PHP 7.4).
 * Rien à modifier ici : le contenu vient des fichiers déposés dans telechargements/ (voir paquets.php).
 */
require __DIR__ . '/paquets.php';

$paquets = paquets();
$derniere = derniere_version($paquets);

$reponse = [
    'version' => $derniere['version'],
    'date' => $derniere['date'] ? date('Y-m-d', $derniere['date']) : '',
    'notes' => notes('notes.txt'),
    'notes_en' => notes('notes-en.txt'),
];
foreach ($paquets as $cle => $f) {
    // seuls les paquets de la dernière version sont proposés
    $reponse[$cle] = ($f !== null && $f['version'] === $derniere['version'])
        ? ['file' => lien_compte($f, true), 'size' => $f['taille']] // le téléchargement est compté, voir telecharger.php
        : null;
}

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
echo json_encode($reponse, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

