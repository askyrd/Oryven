<?php

/**
 * Joue un scenario sur le vrai relais et ecrit chaque reponse /dgfo/ en JSON.
 * Sert a regenerer tests/fixtures/dgfo.json (page DGFO du launcher) :
 *
 *     php site/plugins/oryven/tests/dgfo-scenario.php > tests/fixtures/dgfo.json
 */

use Azuriom\Plugin\Oryven\Noyau\Gestion;

require __DIR__.'/outils.php';

[$d, $r, $cat] = monde();
$horloge = 1_797_000_000_000;
$g = new Gestion($d, $cat, 'proprio', ['horloge' => function () { global $horloge; return $horloge; }]);
$g->reglerDgfo(ALICE, ['DGFO_ADMIN']);
$x = fn (string $route, array $c, string $j) => appel($r, $route, $c + ['idempotency_key' => cle()], $j);
crediter($d, ALICE, 300000);
crediter($d, BOB, 400000);
$x('/bank/tier', ['tier' => 'gold', 'mois' => 3], 'jeton-bob');
$x('/bank/module', ['module' => 'trader', 'mois' => 1], 'jeton-bob');
$x('/bank/tier', ['tier' => 'gold'], 'jeton-alice');
$horloge += J;
$x('/bank/savings', ['action' => 'deposit', 'amount' => 40000], 'jeton-bob');
$x('/bank/transfer', ['to' => 'Carol', 'amount' => 1200], 'jeton-bob');
$x('/bank/transfer', ['to' => 'Alice', 'amount' => 800], 'jeton-bob');
$x('/bank/transfer', ['to' => 'Bob_2', 'amount' => 2500], 'jeton-alice');
$ids = array_slice(array_keys($cat->tout()), 0, 3);
foreach ($ids as $id) {
    $x('/shop/buy', ['cosmetic_id' => $id], 'jeton-bob');
}
$g->donnerCosmetique(BOB, array_keys($cat->tout())[5]);
$x('/bank/gift', ['to' => 'Carol', 'cosmetic_id' => $ids[0]], 'jeton-bob');
$horloge += J;
$x('/invest/create', ['symbole' => 'TST', 'nom' => 'Actif de test', 'description' => 'x', 'actions_total' => 1000, 'prix_initial' => 50], 'jeton-alice');
$x('/invest/create', ['symbole' => 'BOB', 'nom' => 'Bob SA', 'description' => 'x', 'actions_total' => 1000, 'prix_initial' => 20], 'jeton-bob');
$actif = (int) $d->un("SELECT id FROM invest_actifs WHERE symbole = 'TST'")['id'];
$x('/invest/buy', ['actif_id' => $actif, 'actions' => 60], 'jeton-bob');
$horloge += H;
$x('/invest/sell', ['actif_id' => $actif, 'actions' => 20], 'jeton-bob');
$x('/dgfo/retirer', ['joueur' => BOB, 'montant' => 20000, 'motif' => 'Coins obtenus par un bug'], 'jeton-alice');
$horloge += 21 * H;
$x('/dgfo/geler', ['joueur' => BOB, 'motif' => '<img src=x id=pwn onerror="window.PWN=1">'], 'jeton-alice');
$horloge += H;

$sortie = [];
$dire = function (string $cle, string $op, array $c = []) use (&$sortie, $r) {
    $sortie[$cle] = appel($r, '/dgfo/'.$op, $c, 'jeton-alice')[1];
};
$dire('etat', 'etat');
$dire('compte', 'compte');
$dire('journal', 'journal');
$dire('joueur', 'joueur', ['joueur' => BOB]);
foreach (['tout', 'banque', 'achats', 'virements', 'cosmetiques', 'investissements', 'abonnements', 'dgfo'] as $f) {
    $dire('historique:'.$f, 'historique', ['joueur' => BOB, 'filtre' => $f]);
}
foreach (['achats', 'abonnements', 'cosmetiques', 'investissements'] as $o) {
    $dire($o, $o, ['joueur' => BOB]);
}
foreach (['envoyes', 'recus'] as $s) {
    $dire('virements:'.$s, 'virements', ['joueur' => BOB, 'sens' => $s]);
}
$dire('recherche:pseudo', 'recherche', ['q' => 'Bob_2']);
$dire('recherche:debut', 'recherche', ['q' => 'bo']);
$dire('recherche:operation', 'recherche', ['q' => $sortie['compte']['operations'][0]['uid']]);
$dire('recherche:rien', 'recherche', ['q' => '99999999-9999-4999-8999-999999999999']);
echo json_encode($sortie, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), "\n";
