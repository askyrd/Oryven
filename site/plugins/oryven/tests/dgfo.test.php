<?php

/**
 * Tests de la DGFO sur le vrai relais (voir outils.php).
 *
 *     php site/plugins/oryven/tests/dgfo.test.php
 */

use Azuriom\Plugin\Oryven\Noyau\Depot;
use Azuriom\Plugin\Oryven\Noyau\Dgfo;
use Azuriom\Plugin\Oryven\Noyau\Gestion;
use Azuriom\Plugin\Oryven\Noyau\Regles;

require __DIR__.'/outils.php';

function gestion(Depot $d, $cat): Gestion
{
    return new Gestion($d, $cat, 'proprio', ['horloge' => function () { global $horloge; return $horloge; }]);
}
function caisse(Depot $d): int
{
    return (int) $d->un('SELECT solde FROM dgfo_compte WHERE id = 1')['solde'];
}
function retrait($r, int $m, string $jeton = 'jeton-alice', string $cible = BOB, ?string $cle = null): array
{
    return appel($r, '/dgfo/retirer', ['joueur' => $cible, 'montant' => $m, 'motif' => 'controle fiscal', 'idempotency_key' => $cle ?? cle()], $jeton);
}

const DAVE = '12121212-3434-4565-8787-909090909090';

/* 1. Permissions : verifiees sur CHAQUE route. */
[$d, $r, $cat] = monde();
$g = gestion($d, $cat);
$d->inserer('joueurs', ['uuid' => DAVE, 'pseudo' => 'Dave']);
crediter($d, BOB, 100000);
$lecture = ['etat', 'recherche', 'joueur', 'historique', 'achats', 'abonnements', 'virements', 'cosmetiques', 'investissements', 'compte', 'journal'];
$ecriture = ['retirer', 'geler', 'degeler', 'cosmetique-retirer'];
$corps = ['joueur' => BOB, 'q' => 'Bob_2', 'montant' => 10, 'motif' => 'un motif', 'cosmetique' => BOB];
foreach ([...$lecture, ...$ecriture] as $a) {
    [$s] = $r->traiter('POST', '/dgfo/'.$a, [], '{}', '10.8.8.8');
    egal(401, $s, "sans session : /dgfo/$a refuse");
    [$s, $b] = appel($r, '/dgfo/'.$a, $corps + ['idempotency_key' => cle(), 'permissions' => ['DGFO_ADMIN'], 'agent' => BOB], 'jeton-carol');
    egal([403, 'permission_refusee'], [$s, $b['error'] ?? null], "sans permission : /dgfo/$a refuse");
}
egal(100000, solde($d, BOB), 'sans permission : solde intact');
egal(false, appel($r, '/wallet/get', [], 'jeton-carol')[1]['dgfo'], 'section invisible sans permission');

$attendus = [
    'DGFO_VIEW' => ['etat', 'recherche', 'joueur', 'historique', 'compte', 'journal', 'investissements'],
    'DGFO_TRANSACTIONS' => ['achats', 'abonnements', 'virements'],
    'DGFO_FREEZE' => ['geler', 'degeler'],
    'DGFO_WITHDRAW' => ['retirer'],
    'DGFO_COSMETICS' => ['cosmetiques', 'cosmetique-retirer'],
];
foreach ($attendus as $perm => $ouvre) {
    $g->reglerDgfo(CAROL, [$perm]);
    foreach ([...$lecture, ...$ecriture] as $a) {
        [$s, $b] = appel($r, '/dgfo/'.$a, ['motif' => ''] + $corps, 'jeton-carol');   // sans cle : rien ne s'execute
        egal(in_array($a, [...$ouvre, ...$attendus['DGFO_VIEW']], true), $s !== 403, "$perm : /dgfo/$a");
    }
}
$g->reglerDgfo(CAROL, []);
egal(403, appel($r, '/dgfo/etat', [], 'jeton-carol')[0], 'permission retiree : effet immediat');
$g->reglerDgfo(CAROL, ['DGFO_ROI', 'x']);
egal([], Dgfo::permissionsBrutes($d, CAROL), 'permission inventee ignoree');

/* 2. Retrait : atomique, un seul UUID partout. */
$g->reglerDgfo(ALICE, ['DGFO_ADMIN']);
egal(Dgfo::PERMISSIONS, appel($r, '/dgfo/etat', [], 'jeton-alice')[1]['permissions'], 'DGFO_ADMIN ouvre tout');
egal(true, appel($r, '/wallet/get', [], 'jeton-alice')[1]['dgfo'], 'section visible avec permission');
$k = cle();
[$s, $b] = retrait($r, 25000, cle: $k);
egal(200, $s, 'retrait accepte');
$op = $b['operation'];
$uid = $op['uid'];
verifier(Regles::estUuid($uid), 'retrait : UUID');
egal([100000, 75000, 0, 25000], [$op['solde_avant'], $op['solde_apres'], $op['dgfo_avant'], $op['dgfo_apres']], 'retrait : soldes avant et apres');
egal(['Alice', 'Bob_2', 'controle fiscal'], [$op['agent'], $op['joueur'], $op['motif']], 'retrait : agent, joueur, motif');
egal([75000, 25000], [solde($d, BOB), caisse($d)], 'retrait : joueur debite, DGFO creditee');
foreach (['ledger', 'transactions', 'dgfo_operations', 'dgfo_avis'] as $table) {
    egal(1, (int) $d->un('SELECT COUNT(*) AS n FROM '.$table.' WHERE uid = ?', [$uid])['n'], "meme UUID dans $table");
}
[$s, $b] = retrait($r, 25000, cle: $k);
egal([200, true, $uid], [$s, $b['replayed'] ?? null, $b['operation']['uid']], 'retrait rejoue : meme operation');
egal([75000, 25000], [solde($d, BOB), caisse($d)], 'retrait rejoue : aucun second debit');
journalCoherent($d, 'retrait DGFO');

/* 3. Refus : rien ne bouge. */
foreach ([0, -5, 1.5, '10', null] as $m) {
    [, $b] = appel($r, '/dgfo/retirer', ['joueur' => BOB, 'montant' => $m, 'motif' => 'un motif', 'idempotency_key' => cle()], 'jeton-alice');
    egal('montant_invalide', $b['error'] ?? null, 'montant refuse : '.json_encode($m));
}
[, $b] = appel($r, '/dgfo/retirer', ['joueur' => BOB, 'montant' => 5, 'motif' => '  ', 'idempotency_key' => cle()], 'jeton-alice');
egal('motif_requis', $b['error'], 'motif obligatoire');
egal('joueur_inconnu', retrait($r, 5, cible: '99999999-9999-4999-8999-999999999999')[1]['error'], 'joueur inconnu');
egal('compte_inexistant', retrait($r, 5, cible: DAVE)[1]['error'] ?? null, 'joueur sans portefeuille');
egal([75000, 25000], [solde($d, BOB), caisse($d)], 'refus : soldes intacts');

/* 4. Limite d'agent : 75 000, remise a zero 84 h apres. */
crediter($d, BOB, 500000);
$horloge += H;
egal(200, retrait($r, 50000)[0], 'limite : jusqu\'a 75 000');
[$s, $b] = retrait($r, 1);
egal(['limite_agent', 75000, 0], [$b['error'], $b['limite']['utilise'], $b['limite']['reste']], 'limite : 75 001 refuse');
$horloge += 82 * H;
egal('limite_agent', retrait($r, 1)[1]['error'], 'limite : toujours fermee a 83 h');
$horloge += H;
$lim = appel($r, '/dgfo/etat', [], 'jeton-alice')[1]['limites']['retrait'];
egal([50000, 25000], [$lim['utilise'], $lim['reste']], 'limite : le premier retrait cesse de compter a 84 h');
egal($horloge + H, $lim['prochaine'], 'limite : prochaine remise a zero');
egal('solde_insuffisant', retrait($r, 25000, cible: ALICE)[1]['error'] ?? null, 'solde insuffisant');
$g->reglerDgfo(CAROL, ['DGFO_WITHDRAW']);
egal(200, retrait($r, 10, 'jeton-carol')[0], 'limite : chaque agent a la sienne');

/* 5. Plafond absolu. */
$d->executer('UPDATE dgfo_compte SET solde = ? WHERE id = 1', [15000000 - 100]);
$avant = solde($d, BOB);
[$s, $b] = retrait($r, 101);
egal([409, 'plafond_dgfo', 100], [$s, $b['error'], $b['disponible']], 'plafond : refuse');
egal([$avant, 14999900], [solde($d, BOB), caisse($d)], 'plafond : joueur non debite');
egal(200, retrait($r, 100)[0], 'plafond : exactement 15 000 000 accepte');
egal(15000000, caisse($d), 'plafond : jamais depasse');
egal(0, appel($r, '/dgfo/etat', [], 'jeton-alice')[1]['compte']['disponible'], 'plafond : plus rien de disponible');

/* 6. Gel : bloque, montre le motif, se leve. */
$gel = fn (string $a, string $jeton = 'jeton-alice', string $u = BOB) => appel($r, '/dgfo/'.$a, ['joueur' => $u, 'motif' => 'enquete en cours', 'idempotency_key' => cle()], $jeton);
egal(200, $gel('geler')[0], 'gel accepte');
egal('deja_gele', $gel('geler')[1]['error'], 'gel : pas deux fois');
$e = appel($r, '/bank/state', [], 'jeton-bob')[1];
egal([true, 'enquete en cours'], [$e['frozen'], $e['frozen_reason']], 'gel : motif montre au joueur');
$piece = null;
foreach ($cat->tout() as $x) {
    if ($piece === null || $x['price'] < $piece['price']) {
        $piece = $x;
    }
}
foreach ([['/bank/transfer', ['to' => 'Alice', 'amount' => 5]], ['/bank/savings', ['action' => 'deposit', 'amount' => 5]],
    ['/bank/tier', ['tier' => 'gold']], ['/shop/buy', ['cosmetic_id' => $piece['id']]]] as [$route, $c]) {
    [$s, $b] = appel($r, $route, $c + ['idempotency_key' => cle()], 'jeton-bob');
    egal([403, 'compte_gele'], [$s, $b['error'] ?? null], "gel : $route bloque");
}
egal(200, $gel('degeler')[0], 'degel accepte');
egal('pas_gele', $gel('degeler')[1]['error'], 'degel : pas deux fois');
$g->reglerDgfo(CAROL, ['DGFO_FREEZE']);
$gel('geler', 'jeton-alice', CAROL);
egal('propre_compte', $gel('degeler', 'jeton-carol', CAROL)[1]['error'], 'un agent gele ne se degele pas');
$gel('degeler', 'jeton-alice', CAROL);

/* 7. Cosmetiques : achat, UUID, cadeau, limite de 5 sur 72 h. */
$horloge += H;
egal(200, appel($r, '/shop/buy', ['cosmetic_id' => $piece['id']], 'jeton-bob')[0], 'achat apres degel');
$c = appel($r, '/dgfo/cosmetiques', ['joueur' => BOB], 'jeton-alice')[1];
$p = $c['possedes'][0];
egal([$piece['id'], 'achat', null], [$p['id'], $p['origine'], $p['equipe']], 'cosmetique : fiche');
verifier($c['achats'][0]['achat'] !== $c['achats'][0]['transaction'], 'achat : UUID d\'achat distinct de la transaction');
$achat = appel($r, '/dgfo/achats', ['joueur' => BOB], 'jeton-alice')[1]['achats'][0];
egal([$c['achats'][0]['achat'], $c['achats'][0]['transaction']], [$achat['uid'], $achat['transaction']], 'achat : memes UUID partout');
foreach (array_slice(array_keys($cat->tout()), 0, 7) as $id) {
    if ($id !== $piece['id']) {
        $g->donnerCosmetique(BOB, $id);
    }
}
$oter = fn (string $u, ?string $motif = 'triche') => appel($r, '/dgfo/cosmetique-retirer', ['joueur' => BOB, 'cosmetique' => $u, 'motif' => $motif, 'idempotency_key' => cle()], 'jeton-alice');
$liste = array_column(appel($r, '/dgfo/cosmetiques', ['joueur' => BOB], 'jeton-alice')[1]['possedes'], 'uid');
egal('motif_requis', $oter($liste[0], '')[1]['error'], 'cosmetique : motif obligatoire');
for ($i = 0; $i < 5; $i++) {
    egal(200, $oter($liste[$i])[0], 'cosmetique : retrait '.($i + 1).' sur 5');
}
[$s, $b] = $oter($liste[5]);
egal(['limite_cosmetiques', 5, 0], [$b['error'], $b['limite']['utilise'], $b['limite']['reste']], 'cosmetique : le sixieme est refuse');
egal('cosmetique_absent', $oter($liste[0])[1]['error'], 'cosmetique : deja retire');
egal(5, count(appel($r, '/dgfo/cosmetiques', ['joueur' => BOB], 'jeton-alice')[1]['retires']), 'cosmetique : retraits traces');
$horloge += 72 * H;
egal(200, $oter($liste[5])[0], 'cosmetique : possible a nouveau 72 h apres');

/* 8. Recherche : pseudo, et chaque sorte d'UUID. */
appel($r, '/bank/transfer', ['to' => 'Carol', 'amount' => 300, 'idempotency_key' => cle()], 'jeton-bob');
$ch = fn (string $q) => appel($r, '/dgfo/recherche', ['q' => $q], 'jeton-alice');
$f = appel($r, '/dgfo/joueur', ['joueur' => BOB], 'jeton-alice')[1];
$v = appel($r, '/dgfo/virements', ['joueur' => BOB, 'sens' => 'envoyes'], 'jeton-alice')[1];
egal([1, 300, 'Carol'], [$v['nombre'], $v['total'], $v['par_joueur'][0]['joueur']['pseudo']], 'virements envoyes');
$vr = appel($r, '/dgfo/virements', ['joueur' => CAROL, 'sens' => 'recus'], 'jeton-alice')[1];
egal($v['virements'][0]['uid'], $vr['virements'][0]['uid'], 'virement : meme UUID des deux cotes');
foreach ([['joueur', 'bob_2'], ['joueur', BOB], ['joueur', str_replace('-', '', BOB)], ['joueur', $f['joueur']['uid']], ['compte', $f['compte']['uid']],
    ['carte', $f['compte']['carte_uid']], ['carte', $f['compte']['carte']], ['transaction', $v['virements'][0]['uid']], ['achat', $achat['uid']],
    ['transaction', $achat['transaction']], ['operation_dgfo', $uid], ['cosmetique', $liste[0]]] as [$nature, $q]) {
    $x = $ch($q)[1]['resultat'] ?? null;
    egal([$nature, BOB], [$x['nature'] ?? null, $x['joueur']['uuid'] ?? null], "recherche $nature : $q");
}
egal('Alice', $ch($uid)[1]['resultat']['agent'], 'recherche : agent responsable');
egal(1, count($ch('bo')[1]['joueurs']), 'recherche : debut de pseudo');
egal(404, $ch('99999999-9999-4999-8999-999999999999')[0], 'recherche : UUID inconnu');
egal(404, $ch('b%')[0] === 400 ? 404 : 0, 'recherche : joker refuse');

/* 9. Fiche, bilan, chronologie : les vraies valeurs. */
egal(solde($d, BOB), $f['bilan']['courant'], 'fiche : solde');
egal([300, 0], [appel($r, '/dgfo/joueur', ['joueur' => BOB], 'jeton-alice')[1]['bilan']['envoye'], $f['bilan']['recu']], 'bilan : virements');
egal(1, $f['nombres']['achats'], 'fiche : achats');
foreach (['tout', 'banque', 'achats', 'virements', 'cosmetiques', 'investissements', 'abonnements', 'dgfo'] as $filtre) {
    [$s, $h] = appel($r, '/dgfo/historique', ['joueur' => BOB, 'filtre' => $filtre], 'jeton-alice');
    egal(200, $s, "chronologie : $filtre");
    foreach ($h['lignes'] as $l) {
        verifier(Regles::estUuid($l['uid']), "chronologie $filtre : chaque ligne a son UUID");
    }
}
$tout = appel($r, '/dgfo/historique', ['joueur' => BOB, 'filtre' => 'tout'], 'jeton-alice')[1]['lignes'];
egal(1, count(array_filter($tout, fn ($l) => $l['uid'] === $uid)), 'chronologie : un retrait n\'apparait qu\'une fois');
egal('filtre_invalide', appel($r, '/dgfo/historique', ['joueur' => BOB, 'filtre' => "x' OR 1"], 'jeton-alice')[1]['error'], 'filtre inconnu refuse');

/* 10. Abonnements : fin tracee. */
crediter($d, CAROL, 60000);
$g->reglerDgfo(CAROL, []);
appel($r, '/bank/tier', ['tier' => 'gold', 'mois' => 1, 'idempotency_key' => cle()], 'jeton-carol');
$ab = appel($r, '/dgfo/abonnements', ['joueur' => CAROL], 'jeton-alice')[1];
egal(['Oryven Gold', 'Paye', 'gold', 1], [$ab['actuels'][0]['nom'] ?? null, $ab['historique'][0]['statut'], $ab['historique'][0]['nom'], $ab['historique'][0]['mois']], 'abonnement en cours');
$horloge += 40 * J;
appel($r, '/bank/state', [], 'jeton-carol');
$ab = appel($r, '/dgfo/abonnements', ['joueur' => CAROL], 'jeton-alice')[1];
egal([0, 'Expire'], [count($ab['actuels']), $ab['historique'][0]['statut']], 'abonnement expire : trace');

/* 11. Invest : gain rejoue, actif supprime conserve. */
crediter($d, ALICE, 400000);
crediter($d, BOB, 400000);
appel($r, '/bank/tier', ['tier' => 'gold', 'idempotency_key' => cle()], 'jeton-alice');
[$s, $b] = appel($r, '/invest/create', ['symbole' => 'TST', 'nom' => 'Test', 'description' => 'actif', 'actions_total' => 1000, 'prix_initial' => 50, 'idempotency_key' => cle()], 'jeton-alice');
$actif = $d->un("SELECT * FROM invest_actifs WHERE symbole = 'TST'");
if ($actif === null) {
    fwrite(STDERR, 'creation : '.json_encode($b)."\n");
}
verifier($actif !== null, 'actif cree');
appel($r, '/invest/buy', ['actif_id' => (int) $actif['id'], 'actions' => 10, 'idempotency_key' => cle()], 'jeton-bob');
$i = appel($r, '/dgfo/investissements', ['joueur' => BOB], 'jeton-alice')[1];
egal([1, 'TST', 10], [count($i['positions']), $i['positions'][0]['symbole'] ?? null, $i['positions'][0]['quantite'] ?? null], 'invest : position ouverte');
verifier(Regles::estUuid($i['ordres'][0]['transaction'] ?? ''), 'invest : ordre relie a sa transaction');
$courantBob = solde($d, BOB);
appel($r, '/invest/sell', ['actif_id' => (int) $actif['id'], 'actions' => 10, 'idempotency_key' => cle()], 'jeton-bob');
$i = appel($r, '/dgfo/investissements', ['joueur' => BOB], 'jeton-alice')[1];
egal(solde($d, BOB) - $courantBob, $i['ordres'][0]['total'], 'invest : montant recu');
egal($i['ordres'][0]['total'] - $i['ordres'][1]['total'], $i['ordres'][0]['resultat'], 'invest : gain ou perte de la vente');
egal(1, appel($r, '/dgfo/investissements', ['joueur' => ALICE], 'jeton-alice')[1]['crees'][0]['operations'] - 1, 'invest : operations sur l\'actif cree');
[$s, $b] = appel($r, '/invest/manage', ['actif_id' => (int) $actif['id'], 'action' => 'supprimer', 'idempotency_key' => cle()], 'jeton-alice');
egal(200, $s, 'actif supprime : '.json_encode($b));
$crees = appel($r, '/dgfo/investissements', ['joueur' => ALICE], 'jeton-alice')[1]['crees'];
egal(['TST', 'Supprime', $actif['uid'], 2], [$crees[0]['symbole'], $crees[0]['statut'], $crees[0]['uid'], $crees[0]['operations']], 'actif supprime : fiche et ordres gardes');
verifier($d->un('SELECT id FROM invest_prix WHERE actif_id = ?', [$actif['id']]) !== null, 'actif supprime : prix gardes');
egal('actif', $ch($actif['uid'])[1]['resultat']['nature'], 'recherche : actif supprime');

/* 12. Avis au joueur, montres une fois ; journal d'audit. */
$avis = appel($r, '/wallet/get', [], 'jeton-bob')[1]['avis'];
egal([$uid, '25,000 Ory Coins ont été retirés de votre compte.'], [$avis[0]['uid'], $avis[0]['texte']], 'avis : retrait');
appel($r, '/wallet/get', ['avis_lu' => [$uid]], 'jeton-carol');
egal($uid, appel($r, '/wallet/get', [], 'jeton-bob')[1]['avis'][0]['uid'], 'avis : un autre joueur ne le marque pas lu');
verifier(appel($r, '/wallet/get', ['avis_lu' => [$uid]], 'jeton-bob')[1]['avis'][0]['uid'] !== $uid, 'avis : lu, il ne revient pas');
$g->reglerDgfo(CAROL, ['DGFO_VIEW']);
$jc = appel($r, '/dgfo/journal', [], 'jeton-carol')[1];
egal([false, ['Carol']], [$jc['tous'], array_values(array_unique(array_column($jc['operations'], 'agent')))], 'journal : un agent voit les siennes');
$ja = appel($r, '/dgfo/journal', [], 'jeton-alice')[1];
egal(true, $ja['tous'], 'journal : DGFO_ADMIN voit tout');
verifier(array_diff(['retrait', 'gel', 'degel', 'cosmetique', 'permissions'], array_column($ja['operations'], 'type')) === [], 'journal : toutes les actions sensibles');

/* 13. Effacement RGPD : la trace comptable reste, le nom part. */
$g->effacer(BOB, 'demande du joueur');
$o = $d->un('SELECT * FROM dgfo_operations WHERE uid = ?', [$uid]);
egal(['', 25000], [$o['cible_pseudo'], (int) $o['montant']], 'effacement : operation gardee sans le nom');

/* 14. Base d'avant la DGFO : chaque ligne recoit son UUID, rejouable. */
[$v, $rv] = monde();
crediter($v, ALICE, 5000);
appel($rv, '/bank/transfer', ['to' => 'Bob_2', 'amount' => 10, 'idempotency_key' => cle()], 'jeton-alice');
appel($rv, '/shop/buy', ['cosmetic_id' => $piece['id']], 'jeton-alice');
foreach (['ledger', 'transactions', 'cosmetiques', 'joueurs', 'accounts'] as $t) {
    $v->executer('UPDATE '.$t." SET uid = ''");
}
$v->executer("UPDATE ledger SET lien = ''");
$v->poserReglage('schema', '9');
(new Depot($v->pdo()))->mettreANiveau();
egal('10', $v->reglage('schema'), 'migration : niveau 10');
foreach (['ledger', 'transactions', 'cosmetiques', 'joueurs', 'accounts'] as $t) {
    egal(0, (int) $v->un('SELECT COUNT(*) AS n FROM '.$t." WHERE uid = ''")['n'], "migration : UUID partout dans $t");
}
$paire = array_column($v->tous("SELECT uid FROM ledger WHERE type IN ('transfert_envoye', 'transfert_recu')"), 'uid');
egal([2, 1], [count($paire), count(array_unique($paire))], 'migration : un virement, un UUID');
verifier($v->un("SELECT t.id FROM ledger l JOIN transactions t ON t.uid = l.lien WHERE l.type = 'achat_boutique'") !== null, 'migration : achat relie a son mouvement');

echo "$passes verifications, $echecs echec(s)\n";
exit($echecs === 0 ? 0 : 1);
