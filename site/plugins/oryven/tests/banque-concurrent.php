<?php

/**
 * Un des deux processus du test de double depense (banque.test.php).
 *
 *     php banque-concurrent.php <fichier.sqlite> <depart> <horloge> <cle>
 *
 * Attend l'instant <depart> pour partir en meme temps que son jumeau, tente
 * d'envoyer 100 Ory Coins d'Alice a Bob, et ecrit le statut HTTP obtenu.
 */

use Azuriom\Plugin\Oryven\Noyau\Catalogue;
use Azuriom\Plugin\Oryven\Noyau\Depot;
use Azuriom\Plugin\Oryven\Noyau\Relais;

spl_autoload_register(function ($classe) {
    $prefixe = 'Azuriom\\Plugin\\Oryven\\';
    if (str_starts_with($classe, $prefixe)) {
        require __DIR__.'/../src/'.str_replace('\\', '/', substr($classe, strlen($prefixe))).'.php';
    }
});

[, $fichier, $depart, $horloge, $cle] = $argv;
$pdo = new PDO('sqlite:'.$fichier);
$pdo->setAttribute(PDO::ATTR_TIMEOUT, 30);
$horloge = (int) $horloge;
$r = new Relais(new Depot($pdo), new Catalogue(__DIR__.'/../data'), [
    'horloge' => fn () => $horloge,
    'mojangProfil' => fn () => ['statut' => 200, 'corps' => json_encode(['id' => '11111111222243338444555555555555', 'name' => 'Alice'])],
    'mojangNom' => fn () => ['statut' => 200, 'corps' => json_encode(['id' => '66666666777748888999aaaaaaaaaaaa', 'name' => 'Bob_2'])],
]);

while (microtime(true) < (float) $depart) {
    usleep(500);
}
[$statut] = $r->traiter('POST', '/bank/transfer', ['Authorization' => 'Bearer jeton-alice'],
    json_encode(['to' => 'Bob_2', 'amount' => 100, 'idempotency_key' => $cle]), '10.2.0.'.getmypid() % 250);
echo $statut;
