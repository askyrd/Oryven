<?php

/**
 * Tests de la Banque Oryven, sur le VRAI code du relais (Relais + Banque),
 * hors Laravel, contre SQLite.
 *
 *     php site/plugins/oryven/tests/banque.test.php
 *
 * Mojang est simule : trois jetons (Alice, Bob, Carol), un compte Microsoft
 * sans Minecraft (404), et la resolution des pseudos. L'horloge est celle du
 * test, ce qui permet de franchir 48 h, 72 h ou 30 jours en une ligne.
 *
 * La double depense est testee par DEUX PROCESSUS PHP reels qui attaquent le
 * meme fichier SQLite au meme instant (banque-concurrent.php).
 */

use Azuriom\Plugin\Oryven\Noyau\Banque;
use Azuriom\Plugin\Oryven\Noyau\Catalogue;
use Azuriom\Plugin\Oryven\Noyau\Depot;
use Azuriom\Plugin\Oryven\Noyau\Gestion;
use Azuriom\Plugin\Oryven\Noyau\Relais;

spl_autoload_register(function ($classe) {
    $prefixe = 'Azuriom\\Plugin\\Oryven\\';
    if (str_starts_with($classe, $prefixe)) {
        require __DIR__.'/../src/'.str_replace('\\', '/', substr($classe, strlen($prefixe))).'.php';
    }
});

$echecs = 0;
$passes = 0;
function verifier(bool $cond, string $nom): void
{
    global $echecs, $passes;
    if ($cond) {
        $passes++;
    } else {
        $echecs++;
        fwrite(STDERR, "ECHEC : $nom\n");
    }
}
function egal(mixed $attendu, mixed $vu, string $nom): void
{
    verifier($attendu === $vu, $nom.' (attendu '.json_encode($attendu).', vu '.json_encode($vu).')');
}

const ALICE = '11111111-2222-4333-8444-555555555555';
const BOB = '66666666-7777-4888-8999-aaaaaaaaaaaa';
const CAROL = 'cccccccc-dddd-4eee-8fff-000000000000';
const H = 3600000;
const J = 86400000;

$horloge = 1_800_000_000_000;

function monde(?string $fichier = null): array
{
    $pdo = new PDO('sqlite:'.($fichier ?? ':memory:'));
    $pdo->setAttribute(PDO::ATTR_TIMEOUT, 30);
    $d = new Depot($pdo);
    $d->installerSchema();
    $dossier = sys_get_temp_dir().'/oryven-banque-'.bin2hex(random_bytes(4));
    @mkdir($dossier);
    copy(__DIR__.'/../data/catalogue.json', $dossier.'/catalogue.json');
    copy(__DIR__.'/../data/promo-hashes.json', $dossier.'/promo-hashes.json');
    $cat = new Catalogue($dossier);
    $r = relaisPour($d, $cat);
    foreach ([[ALICE, 'Alice'], [BOB, 'Bob_2'], [CAROL, 'Carol']] as [$u, $n]) {
        $d->inserer('joueurs', ['uuid' => $u, 'pseudo' => $n, 'premiere_vue' => '2026-01-01T00:00:00Z']);
    }

    return [$d, $r, $cat];
}

function relaisPour(Depot $d, Catalogue $cat): Relais
{
    return new Relais($d, $cat, [
        'horloge' => function () { global $horloge; return $horloge; },
        'mojangProfil' => function (string $jeton) {
            $comptes = ['jeton-alice' => [ALICE, 'Alice'], 'jeton-bob' => [BOB, 'Bob_2'], 'jeton-carol' => [CAROL, 'Carol']];
            if ($jeton === 'jeton-sans-minecraft') {
                return ['statut' => 404, 'corps' => '{"error":"NOT_FOUND"}'];
            }
            if (! isset($comptes[$jeton])) {
                return ['statut' => 401, 'corps' => '{}'];
            }
            [$u, $n] = $comptes[$jeton];

            return ['statut' => 200, 'corps' => json_encode(['id' => str_replace('-', '', $u), 'name' => $n])];
        },
        'mojangNom' => function (string $p) {
            $noms = ['alice' => [ALICE, 'Alice'], 'bob_2' => [BOB, 'Bob_2'], 'carol' => [CAROL, 'Carol'],
                'inconnu_oryven' => ['99999999-9999-4999-8999-999999999999', 'Inconnu_Oryven']];
            $k = strtolower($p);

            return isset($noms[$k])
                ? ['statut' => 200, 'corps' => json_encode(['id' => str_replace('-', '', $noms[$k][0]), 'name' => $noms[$k][1]])]
                : ['statut' => 404, 'corps' => ''];
        },
    ]);
}

$n = 0;
function appel(Relais $r, string $chemin, array $corps, string $jeton): array
{
    global $n;
    [$statut, $donnees] = $r->traiter('POST', $chemin, ['Authorization' => 'Bearer '.$jeton], json_encode($corps),
        '10.1.'.intdiv(++$n, 200).'.'.($n % 200));

    return [$statut, json_decode(json_encode($donnees), true)];
}
/** Le jeu sur un serveur pendant $ms : une annonce toutes les 45 s, comme le mod. */
function jouer(Relais $r, string $uuid, string $nom, int $ms, string $serveur = 'play.exemple.fr'): void
{
    global $horloge;
    $jeton = \Azuriom\Plugin\Oryven\Noyau\Jetons::frapper($r->secret(), \Azuriom\Plugin\Oryven\Noyau\Jetons::PRESENCE,
        ['u' => $uuid, 'n' => $nom, 'x' => $horloge + $ms + 60000]);
    $annoncer = function () use ($r, $jeton, $serveur) {
        static $i = 0;
        $r->traiter('POST', '/v1/presence', ['x-evergreen-presence' => $jeton],
            json_encode(['server' => $serveur, 'version' => '1.8.9']), '10.9.'.intdiv(++$i, 200).'.'.($i % 200));
    };
    $annoncer();
    for ($reste = $ms; $reste > 0; $reste -= 45000) {
        $horloge += min(45000, $reste);
        $annoncer();
    }
}
function cle(): string
{
    return bin2hex(random_bytes(12));
}
function solde(Depot $d, string $u): int
{
    return (int) ($d->un('SELECT coins FROM portefeuilles WHERE uuid = ?', [$u])['coins'] ?? 0);
}
function epargne(Depot $d, string $u): int
{
    return (int) ($d->un('SELECT balance_savings FROM accounts WHERE uuid = ?', [$u])['balance_savings'] ?? 0);
}
function crediter(Depot $d, string $u, int $coins): void
{
    Relais::creerPortefeuille($d, $u, '', 0);
    $d->executer('UPDATE portefeuilles SET coins = ? WHERE uuid = ?', [$coins, $u]);
}
/** Journal coherent : somme des mouvements = solde, pour chaque compte. */
function journalCoherent(Depot $d, string $nom): void
{
    foreach ($d->tous('SELECT uuid FROM accounts') as $a) {
        $u = $a['uuid'];
        $c = (int) $d->un("SELECT COALESCE(SUM(amount),0) AS s FROM ledger WHERE account_uuid = ? AND compte = 'courant'", [$u])['s'];
        $e = (int) $d->un("SELECT COALESCE(SUM(amount),0) AS s FROM ledger WHERE account_uuid = ? AND compte = 'epargne'", [$u])['s'];
        egal(solde($d, $u), $c, "$nom : journal courant = solde ($u)");
        egal(epargne($d, $u), $e, "$nom : journal epargne = solde ($u)");
        verifier(solde($d, $u) >= 0 && epargne($d, $u) >= 0, "$nom : aucun solde negatif ($u)");
    }
}

/* ================================================================ */
/* 3. Usurpation : l'UUID envoye par le client est ignore             */
/* ================================================================ */
[$d, $r] = monde();
crediter($d, ALICE, 1000);
crediter($d, BOB, 1000);
[$s, $b] = appel($r, '/bank/transfer', ['to' => 'Carol', 'amount' => 100, 'idempotency_key' => cle(),
    'uuid' => BOB, 'from' => BOB, 'from_uuid' => BOB], 'jeton-alice');
egal(200, $s, 'usurpation : le transfert part');
egal(900, solde($d, ALICE), 'usurpation : c\'est Alice (le jeton) qui paie');
egal(1000, solde($d, BOB), 'usurpation : Bob (UUID du corps) intact');
journalCoherent($d, 'usurpation');

/* ================================================================ */
/* 4. Comptes hors-ligne et sans licence Minecraft : tout refuse      */
/* ================================================================ */
$routes = ['/bank/state', '/bank/transfer', '/bank/gift', '/bank/savings', '/bank/tier', '/bank/plus',
    '/bank/plus-cancel', '/bank/module', '/bank/module-cancel', '/bank/settings'];
foreach ($routes as $route) {
    [$s] = $r->traiter('POST', $route, [], '{}', '10.9.9.1');
    egal(401, $s, "hors-ligne (sans jeton) refuse sur $route");
    [$s] = appel($r, $route, [], '0');                       // le « jeton » d'une session hors-ligne
    egal(401, $s, "hors-ligne (jeton 0) refuse sur $route");
    [$s] = appel($r, $route, [], 'jeton-sans-minecraft');
    egal(401, $s, "compte Microsoft sans Minecraft refuse sur $route");
}

/* ================================================================ */
/* 2. Cle d'idempotence rejouee : un seul debit                       */
/* ================================================================ */
[$d, $r] = monde();
crediter($d, ALICE, 1000);
$k = cle();
[$s1] = appel($r, '/bank/transfer', ['to' => 'Bob_2', 'amount' => 300, 'idempotency_key' => $k], 'jeton-alice');
[$s2, $b2] = appel($r, '/bank/transfer', ['to' => 'Bob_2', 'amount' => 300, 'idempotency_key' => $k], 'jeton-alice');
egal(200, $s1, 'idempotence : premier envoi');
egal(true, $b2['replayed'] ?? null, 'idempotence : second envoi reconnu comme rejoue');
egal(700, solde($d, ALICE), 'idempotence : un seul debit');
egal(300, solde($d, BOB), 'idempotence : un seul credit');
/* La cle de Bob identique a celle d'Alice ne bloque pas Bob. */
[$s3] = appel($r, '/bank/transfer', ['to' => 'Alice', 'amount' => 50, 'idempotency_key' => $k], 'jeton-bob');
egal(200, $s3, 'idempotence : la cle d\'un autre joueur ne bloque pas');
journalCoherent($d, 'idempotence');

/* Entrees invalides */
foreach ([0, -5, 1.5, '10', null, 2000000] as $m) {
    [$s, $b] = appel($r, '/bank/transfer', ['to' => 'Bob_2', 'amount' => $m, 'idempotency_key' => cle()], 'jeton-alice');
    egal('montant_invalide', $b['error'] ?? null, 'montant refuse : '.json_encode($m));
}
[, $b] = appel($r, '/bank/transfer', ['to' => 'Alice', 'amount' => 1, 'idempotency_key' => cle()], 'jeton-alice');
egal('soi_meme', $b['error'] ?? null, 'transfert vers soi-meme refuse');
[, $b] = appel($r, '/bank/transfer', ['to' => 'Personne', 'amount' => 1, 'idempotency_key' => cle()], 'jeton-alice');
egal('destinataire_inconnu', $b['error'] ?? null, 'pseudo inexistant');
[, $b] = appel($r, '/bank/transfer', ['to' => 'Inconnu_Oryven', 'amount' => 1, 'idempotency_key' => cle()], 'jeton-alice');
egal('destinataire_sans_oryven', $b['error'] ?? null, 'joueur Minecraft qui n\'utilise pas Oryven');
[, $b] = appel($r, '/bank/transfer', ['to' => 'Bob_2', 'amount' => 1, 'idempotency_key' => 'court'], 'jeton-alice');
egal('cle_idempotence_invalide', $b['error'] ?? null, 'cle d\'idempotence obligatoire');
[, $b] = appel($r, '/bank/transfer', ['to' => 'Bob_2', 'amount' => 999999, 'idempotency_key' => cle()], 'jeton-alice');
egal('solde_insuffisant', $b['error'] ?? null, 'solde insuffisant');

/* ================================================================ */
/* 5. Fenetres glissantes de reception                                */
/* ================================================================ */
[$d, $r] = monde();
crediter($d, ALICE, 10000);
[$s] = appel($r, '/bank/transfer', ['to' => 'Bob_2', 'amount' => 2500, 'idempotency_key' => cle()], 'jeton-alice');
egal(200, $s, 'reception Basic : 2 500 passent');
[$s, $b] = appel($r, '/bank/transfer', ['to' => 'Bob_2', 'amount' => 1, 'idempotency_key' => cle()], 'jeton-alice');
egal('destinataire_limite_reception', $b['error'] ?? null, 'reception Basic : 1 de plus refuse');
$horloge += 48 * H - 1;
[, $b] = appel($r, '/bank/transfer', ['to' => 'Bob_2', 'amount' => 1, 'idempotency_key' => cle()], 'jeton-alice');
egal('destinataire_limite_reception', $b['error'] ?? null, 'reception Basic : encore refuse juste avant 48 h');
$horloge += 1;
[$s] = appel($r, '/bank/transfer', ['to' => 'Bob_2', 'amount' => 1, 'idempotency_key' => cle()], 'jeton-alice');
egal(200, $s, 'reception Basic : accepte a 48 h pile');
/* Gold : 15 000 sur 84 h */
[$d, $r] = monde();
crediter($d, CAROL, 20000);
crediter($d, BOB, 500);
appel($r, '/bank/tier', ['tier' => 'gold', 'idempotency_key' => cle()], 'jeton-bob');
[$s] = appel($r, '/bank/transfer', ['to' => 'Bob_2', 'amount' => 15000, 'idempotency_key' => cle()], 'jeton-carol');
egal(200, $s, 'reception Gold : 15 000 passent');
[, $b] = appel($r, '/bank/transfer', ['to' => 'Bob_2', 'amount' => 1, 'idempotency_key' => cle()], 'jeton-carol');
egal('destinataire_limite_reception', $b['error'] ?? null, 'reception Gold : au-dela refuse');
$horloge += 84 * H - 1;
[, $b] = appel($r, '/bank/transfer', ['to' => 'Bob_2', 'amount' => 1, 'idempotency_key' => cle()], 'jeton-carol');
egal('destinataire_limite_reception', $b['error'] ?? null, 'reception Gold : encore refuse juste avant 84 h');
$horloge += 1;
[$s] = appel($r, '/bank/transfer', ['to' => 'Bob_2', 'amount' => 1, 'idempotency_key' => cle()], 'jeton-carol');
egal(200, $s, 'reception Gold : accepte a 84 h');
journalCoherent($d, 'fenetres');

/* ================================================================ */
/* 6. Reception au-dela du plafond : refusee EN ENTIER                */
/* ================================================================ */
[$d, $r] = monde();
crediter($d, ALICE, 5000);
crediter($d, BOB, 9000);
[$s, $b] = appel($r, '/bank/transfer', ['to' => 'Bob_2', 'amount' => 1500, 'idempotency_key' => cle()], 'jeton-alice');
egal('destinataire_plein', $b['error'] ?? null, 'au-dela du solde max : refus');
egal(5000, solde($d, ALICE), 'refus : rien debite');
egal(9000, solde($d, BOB), 'refus : rien credite (pas de partiel)');
[$s] = appel($r, '/bank/transfer', ['to' => 'Bob_2', 'amount' => 1000, 'idempotency_key' => cle()], 'jeton-alice');
egal(200, $s, 'jusqu\'au plafond exactement : accepte');
journalCoherent($d, 'plafond');

/* Temps de jeu au plafond : plus rien, « Compte plein » */
[$s, $b] = appel($r, '/wallet/claim-playtime', ['played_ms' => 0], 'jeton-bob');
jouer($r, BOB, 'Bob_2', 2 * H);
[$s, $b] = appel($r, '/wallet/claim-playtime', ['played_ms' => 2 * H], 'jeton-bob');
egal(0, $b['credited'] ?? null, 'compte plein : temps de jeu sans credit');
egal('compte_plein', $b['reason'] ?? null, 'compte plein : motif annonce');
egal(10000, solde($d, BOB), 'compte plein : solde inchange');

/* ================================================================ */
/* 7. Interets                                                        */
/* ================================================================ */
[$d, $r] = monde();
crediter($d, ALICE, 10000);
[$s] = appel($r, '/bank/savings', ['action' => 'deposit', 'amount' => 10000, 'idempotency_key' => cle()], 'jeton-alice');
egal(200, $s, 'depot de 10 000 en epargne');
$horloge += 72 * H;
[, $e] = appel($r, '/bank/state', [], 'jeton-alice');
egal(10150, $e['savings'] ?? null, 'interets Basic : 10 000 -> 10 150 apres 72 h');
$horloge += 72 * H;
[, $e] = appel($r, '/bank/state', [], 'jeton-alice');
egal(10302, $e['savings'] ?? null, 'interets Basic : -> 10 302 apres 144 h');
$horloge += 71 * H;
[, $e] = appel($r, '/bank/state', [], 'jeton-alice');
egal(10302, $e['savings'] ?? null, 'interets : rien avant la periode complete');
journalCoherent($d, 'interets');

/* Epargne Black pleine : +2 500 sur le courant tous les 72 h */
[$d, $r] = monde();
crediter($d, ALICE, 1250);
appel($r, '/bank/tier', ['tier' => 'black', 'idempotency_key' => cle()], 'jeton-alice');
appel($r, '/bank/settings', ['auto_renew' => false], 'jeton-alice');
$d->executer('UPDATE accounts SET balance_savings = 135000 WHERE uuid = ?', [ALICE]);
$d->inserer('ledger', ['type' => 'test', 'account_uuid' => ALICE, 'compte' => 'epargne', 'amount' => 135000,
    'balance_after' => 135000, 'created_at' => $horloge]);
$horloge += 72 * H;
[, $e] = appel($r, '/bank/state', [], 'jeton-alice');
egal(135000, $e['savings'] ?? null, 'Black pleine : epargne reste au plafond (135 000)');
egal(3375, $e['current'] ?? null, 'Black pleine : +3 375 (2,5 % de 135 000) sur le courant');
$horloge += 72 * H;
[, $e] = appel($r, '/bank/state', [], 'jeton-alice');
egal(6750, $e['current'] ?? null, 'Black pleine : +3 375 de nouveau 72 h plus tard');
journalCoherent($d, 'interets Black');

/* Partage d'une periode : une partie remplit l'epargne, le reste va au courant */
[$d, $r] = monde();
crediter($d, ALICE, 0);
appel($r, '/bank/state', [], 'jeton-alice');
$d->executer('UPDATE accounts SET balance_savings = 14900 WHERE uuid = ?', [ALICE]);
$d->inserer('ledger', ['type' => 'test', 'account_uuid' => ALICE, 'compte' => 'epargne', 'amount' => 14900,
    'balance_after' => 14900, 'created_at' => $horloge]);
$horloge += 72 * H;
[, $e] = appel($r, '/bank/state', [], 'jeton-alice');
egal(15000, $e['savings'] ?? null, 'partage : l\'epargne se remplit (100)');
egal(123, $e['current'] ?? null, 'partage : le reste (223 - 100) va au courant');
journalCoherent($d, 'partage');

/* Deux comptes pleins : aucun coin cree */
[$d, $r] = monde();
crediter($d, ALICE, 10000);
appel($r, '/bank/state', [], 'jeton-alice');
$d->executer('UPDATE accounts SET balance_savings = 15000 WHERE uuid = ?', [ALICE]);
$d->inserer('ledger', ['type' => 'test', 'account_uuid' => ALICE, 'compte' => 'epargne', 'amount' => 15000,
    'balance_after' => 15000, 'created_at' => $horloge]);
$horloge += 720 * H;
[, $e] = appel($r, '/bank/state', [], 'jeton-alice');
egal(10000, $e['current'] ?? null, 'comptes pleins : courant au plafond, pas au-dela');
egal(15000, $e['savings'] ?? null, 'comptes pleins : epargne au plafond, pas au-dela');
egal(true, $e['interest_paused'] ?? null, 'comptes pleins : interets en pause annonces');
journalCoherent($d, 'comptes pleins');

/* Renouvellement et interets dans le meme releve : c'est le plafond Gold qui compte. */
[$d, $r] = monde();
crediter($d, ALICE, 30500);
appel($r, '/bank/tier', ['tier' => 'gold', 'idempotency_key' => cle()], 'jeton-alice');
$d->executer('UPDATE accounts SET balance_savings = 20000, auto_renew = 1, savings_last_interest_at = ? WHERE uuid = ?', [$horloge + 30 * J - 72 * H + 1, ALICE]);
$d->inserer('ledger', ['type' => 'test', 'account_uuid' => ALICE, 'compte' => 'epargne', 'amount' => 20000,
    'balance_after' => 20000, 'created_at' => $horloge]);
$horloge += 30 * J + 1;
[, $e] = appel($r, '/bank/state', [], 'jeton-alice');
egal('gold', $e['tier'] ?? null, 'renouvellement automatique : toujours Gold');
egal(true, ($e['savings'] ?? 0) > 20000, 'renouvele puis interets : verses sur l\'epargne, plafond Gold');

/* ================================================================ */
/* 8. Expiration Gold au-dessus du plafond Basic : rien retire        */
/* ================================================================ */
[$d, $r] = monde();
crediter($d, ALICE, 30500);
appel($r, '/bank/tier', ['tier' => 'gold', 'idempotency_key' => cle()], 'jeton-alice');
egal(30000, solde($d, ALICE), 'Gold paye 500');
$horloge += 30 * J + 1;
[, $e] = appel($r, '/bank/state', [], 'jeton-alice');
egal('basic', $e['tier'] ?? null, 'Gold expire : retour en Basic');
egal(30000, $e['current'] ?? null, 'Gold expire : AUCUN coin retire');
crediter($d, BOB, 100);
[, $b] = appel($r, '/bank/transfer', ['to' => 'Alice', 'amount' => 1, 'idempotency_key' => cle()], 'jeton-bob');
egal('destinataire_plein', $b['error'] ?? null, 'au-dessus du plafond : ne recoit plus rien');
[$s] = appel($r, '/bank/transfer', ['to' => 'Bob_2', 'amount' => 100, 'idempotency_key' => cle()], 'jeton-alice');
egal(200, $s, 'au-dessus du plafond : peut toujours envoyer');
journalCoherent($d, 'expiration Gold');

/* Renouvellement automatique : paye si possible, sinon expire simplement */
[$d, $r] = monde();
crediter($d, ALICE, 1000);
appel($r, '/bank/tier', ['tier' => 'gold', 'idempotency_key' => cle()], 'jeton-alice');
appel($r, '/bank/settings', ['auto_renew' => true], 'jeton-alice');
$horloge += 30 * J;
[, $e] = appel($r, '/bank/state', [], 'jeton-alice');
egal('gold', $e['tier'] ?? null, 'renouvellement auto : reste Gold');
egal(0, $e['current'] ?? null, 'renouvellement auto : 500 preleves');
$horloge += 30 * J;
[, $e] = appel($r, '/bank/state', [], 'jeton-alice');
egal('basic', $e['tier'] ?? null, 'renouvellement auto sans solde : expire simplement');
egal(0, $e['current'] ?? null, 'jamais de solde negatif');
journalCoherent($d, 'renouvellement');

/* ================================================================ */
/* 8bis. Engagements : plusieurs mois contre une reduction           */
/* ================================================================ */
/* Gold : 500/mois ; 3 mois -5 %, 6 mois -7,5 %, 12 mois -10 %. */
[$d, $r] = monde();
crediter($d, ALICE, 20000);
[, $b] = appel($r, '/bank/tier', ['tier' => 'gold', 'mois' => 3, 'idempotency_key' => cle()], 'jeton-alice');
egal(1425, $b['prix'] ?? null, 'Gold 3 mois = 500*3*0,95 = 1425');
egal(3, $b['mois'] ?? null, 'Gold 3 mois : duree annoncee');
egal(20000 - 1425, solde($d, ALICE), 'Gold 3 mois : 1425 preleves');
[, $e] = appel($r, '/bank/state', [], 'jeton-alice');
egal($horloge + 90 * J, $e['tier_expires_at'] ?? null, 'Gold 3 mois : echeance a +90 jours');
/* La grille d'engagement part dans l'etat, prix deja calcule par le serveur. */
$gold = null;
foreach ($e['tiers'] as $ti) {
    if (($ti['id'] ?? '') === 'gold') { $gold = $ti; }
}
egal(2775, $gold['engagements'][2]['prix'] ?? null, 'grille Gold : 6 mois = 2775');
egal(5400, $gold['engagements'][3]['prix'] ?? null, 'grille Gold : 12 mois = 5400');

/* Black : 1250/mois, arrondi vers le bas en faveur du joueur. */
[$d, $r] = monde();
crediter($d, ALICE, 20000);
[, $b] = appel($r, '/bank/tier', ['tier' => 'black', 'mois' => 6, 'idempotency_key' => cle()], 'jeton-alice');
egal(6937, $b['prix'] ?? null, 'Black 6 mois = floor(1250*6*0,925) = 6937');

/* Gold et Black a l'annee : -10 % (450 et 1 125 par mois, 5 400 et 13 500 pour 12 mois). */
[$d, $r] = monde();
crediter($d, ALICE, 40000);
[, $b] = appel($r, '/bank/tier', ['tier' => 'gold', 'mois' => 12, 'idempotency_key' => cle()], 'jeton-alice');
egal(5400, $b['prix'] ?? null, 'Gold 12 mois = 5 400 (450 / mois)');
[$d, $r] = monde();
crediter($d, ALICE, 40000);
[, $b] = appel($r, '/bank/tier', ['tier' => 'black', 'mois' => 12, 'idempotency_key' => cle()], 'jeton-alice');
egal(13500, $b['prix'] ?? null, 'Black 12 mois = 13 500 (1 125 / mois)');

/* Oryven+ est supprime : plus aucune vente. */
[$d, $r] = monde();
crediter($d, ALICE, 20000);
[$s, $b] = appel($r, '/bank/plus', ['mois' => 12, 'idempotency_key' => cle()], 'jeton-alice');
egal(410, $s, 'Oryven+ : vente refusee (410)');
egal('plus_retire', $b['error'] ?? null, 'Oryven+ : code plus_retire');
egal(20000, solde($d, ALICE), 'Oryven+ refuse : aucun prelevement');

/* ================================================================ */
/* 8ter. Changement d'offre : remboursement au prorata               */
/* ================================================================ */
[$d, $r] = monde();
crediter($d, ALICE, 5000);
appel($r, '/bank/tier', ['tier' => 'gold', 'idempotency_key' => cle()], 'jeton-alice'); // 1 mois, 500
egal(4500, solde($d, ALICE), 'Gold 1 mois paye 500');
$horloge += 15 * J; // moitie de l'offre consommee
[, $e] = appel($r, '/bank/state', [], 'jeton-alice');
egal(250, $e['refund_estimate'] ?? null, 'etat : remboursement estime a mi-parcours = 250');
[, $b] = appel($r, '/bank/tier', ['tier' => 'black', 'idempotency_key' => cle()], 'jeton-alice');
egal(250, $b['rembourse'] ?? null, 'passage Gold->Black : 250 rembourses au prorata');
egal('black', $b['tier'] ?? null, 'passage en Black effectif');
egal(4500 + 250 - 1250, solde($d, ALICE), 'prorata credite puis Black (1250) facture');
egal($horloge + 30 * J, $b['tier_expires_at'] ?? null, 'nouvelle offre : echeance repart de zero');
journalCoherent($d, 'prorata');

/* Meme tier : on prolonge, rien n'est rembourse. */
[$d, $r] = monde();
crediter($d, ALICE, 5000);
appel($r, '/bank/tier', ['tier' => 'gold', 'idempotency_key' => cle()], 'jeton-alice');
$horloge += 15 * J;
[, $b] = appel($r, '/bank/tier', ['tier' => 'gold', 'idempotency_key' => cle()], 'jeton-alice');
egal(0, $b['rembourse'] ?? null, 'prolongation du meme tier : aucun remboursement');
egal(5000 - 1000, solde($d, ALICE), 'prolongation : deux fois 500, sans remboursement');
journalCoherent($d, 'prolongation');

/* Solde insuffisant une fois le remboursement compte. */
[$d, $r] = monde();
crediter($d, ALICE, 500);
appel($r, '/bank/tier', ['tier' => 'gold', 'idempotency_key' => cle()], 'jeton-alice'); // reste 0
$horloge += 15 * J; // remboursable 250
[, $b] = appel($r, '/bank/tier', ['tier' => 'black', 'idempotency_key' => cle()], 'jeton-alice');
egal('solde_insuffisant', $b['error'] ?? null, 'Black inabordable meme avec le prorata (250 < 1250)');

/* ================================================================ */
/* 9. L'epargne ne paie ni la boutique ni un autre joueur             */
/* ================================================================ */
[$d, $r, $cat] = monde();
crediter($d, ALICE, 5000);
appel($r, '/bank/savings', ['action' => 'deposit', 'amount' => 5000, 'idempotency_key' => cle()], 'jeton-alice');
$piece = null;
foreach (json_decode(file_get_contents(__DIR__.'/../data/catalogue.json'), true) as $p) {
    if (($p['price'] ?? 0) > 0) {
        $piece = $p;
        break;
    }
}
verifier($piece !== null, 'catalogue : une piece payante existe');
[, $b] = appel($r, '/shop/buy', ['cosmetic_id' => $piece['id']], 'jeton-alice');
egal('solde_insuffisant', $b['error'] ?? null, 'epargne -> boutique refuse');
[, $b] = appel($r, '/bank/transfer', ['to' => 'Bob_2', 'amount' => 10, 'idempotency_key' => cle()], 'jeton-alice');
egal('solde_insuffisant', $b['error'] ?? null, 'epargne -> autre joueur refuse');
egal(5000, epargne($d, ALICE), 'epargne intacte');
[, $b] = appel($r, '/bank/savings', ['action' => 'deposit', 'amount' => 1, 'idempotency_key' => cle()], 'jeton-alice');
egal('solde_insuffisant', $b['error'] ?? null, 'depot sans solde courant refuse');
crediter($d, ALICE, 20000);
[, $b] = appel($r, '/bank/savings', ['action' => 'deposit', 'amount' => 10001, 'idempotency_key' => cle()], 'jeton-alice');
egal('epargne_pleine', $b['error'] ?? null, 'depot au-dela du plafond d\'epargne refuse');
[, $b] = appel($r, '/bank/savings', ['action' => 'withdraw', 'amount' => 100, 'idempotency_key' => cle()], 'jeton-alice');
egal('courant_plein', $b['error'] ?? null, 'retrait qui depasserait le solde courant max refuse');

/* ================================================================ */
/* 10. Cosmetiques : equipe, non possede, quotas separes              */
/* ================================================================ */
[$d, $r, $cat] = monde();
$ids = array_slice(array_column(json_decode(file_get_contents(__DIR__.'/../data/catalogue.json'), true), 'id'), 0, 5);
foreach (array_slice($ids, 0, 4) as $id) {
    $d->inserer('cosmetiques', ['uuid' => ALICE, 'cosmetic_id' => $id, 'pseudo' => 'Alice', 'origine' => 'achat', 'acquis_le' => '2026-01-01']);
}
$d->inserer('cosmetiques', ['uuid' => CAROL, 'cosmetic_id' => $ids[4], 'pseudo' => 'Carol', 'origine' => 'achat', 'acquis_le' => '2026-01-01']);
$d->inserer('cosmetiques', ['uuid' => CAROL, 'cosmetic_id' => $ids[3], 'pseudo' => 'Carol', 'origine' => 'achat', 'acquis_le' => '2026-01-01']);
[, $b] = appel($r, '/bank/gift', ['to' => 'Bob_2', 'cosmetic_id' => $ids[0], 'idempotency_key' => cle()], 'jeton-carol');
egal('cosmetique_non_possede', $b['error'] ?? null, 'cosmetique non possede : envoi refuse');
$d->inserer('presences', ['uuid' => ALICE, 'name' => 'Alice', 'cos' => json_encode([$ids[0]]), 'seen' => $horloge, 'expire' => $horloge + 60000]);
[, $b] = appel($r, '/bank/gift', ['to' => 'Bob_2', 'cosmetic_id' => $ids[0], 'idempotency_key' => cle()], 'jeton-alice');
egal('cosmetique_equipe', $b['error'] ?? null, 'cosmetique equipe : envoi refuse');
[$s, $b] = appel($r, '/bank/gift', ['to' => 'Bob_2', 'cosmetic_id' => $ids[1], 'idempotency_key' => cle()], 'jeton-alice');
egal(200, $s, 'cosmetique offert');
verifier($d->un('SELECT 1 AS x FROM cosmetiques WHERE uuid = ? AND cosmetic_id = ?', [ALICE, $ids[1]]) === null, 'offert : quitte l\'expediteur');
verifier($d->un('SELECT 1 AS x FROM cosmetiques WHERE uuid = ? AND cosmetic_id = ?', [BOB, $ids[1]]) !== null, 'offert : arrive chez le destinataire');
[, $b] = appel($r, '/bank/gift', ['to' => 'Carol', 'cosmetic_id' => $ids[2], 'idempotency_key' => cle()], 'jeton-alice');
egal('quota_envoi_atteint', $b['error'] ?? null, 'Basic : 1 envoi par 30 jours');
/* Reception comptee a part : Bob (deja 1 recu) ne peut plus recevoir, mais peut ENVOYER */
[, $b] = appel($r, '/bank/gift', ['to' => 'Bob_2', 'cosmetic_id' => $ids[3], 'idempotency_key' => cle()], 'jeton-carol');
egal('destinataire_quota_reception', $b['error'] ?? null, 'Basic : 1 reception par 30 jours');
[$s] = appel($r, '/bank/gift', ['to' => 'Alice', 'cosmetic_id' => $ids[4], 'idempotency_key' => cle()], 'jeton-carol');
egal(200, $s, 'quotas separes : Alice a envoye 1 ET peut encore en recevoir 1');
[$s] = appel($r, '/bank/gift', ['to' => 'Carol', 'cosmetic_id' => $ids[1], 'idempotency_key' => cle()], 'jeton-bob');
egal(200, $s, 'quotas separes : Bob a recu 1 ET peut encore en envoyer 1');
$horloge += 30 * J + 1;
[$s] = appel($r, '/bank/gift', ['to' => 'Carol', 'cosmetic_id' => $ids[2], 'idempotency_key' => cle()], 'jeton-alice');
egal(200, $s, 'quota : de nouveau possible apres 30 jours glissants');
journalCoherent($d, 'cosmetiques');

/* ================================================================ */
/* Oryven+ : prix, bonus, pas de rachat en boucle, avantages          */
/* ================================================================ */
[$d, $r] = monde();
crediter($d, ALICE, 3000);
$horloge += H;
[, $b] = appel($r, '/wallet/claim-playtime', ['played_ms' => H], 'jeton-alice');
egal(0, $b['credited'] ?? null, 'launcher ouvert sans serveur : rien, quoi qu il declare');
jouer($r, ALICE, 'Alice', H, '');
[, $b] = appel($r, '/wallet/claim-playtime', ['played_ms' => H], 'jeton-alice');
egal(0, $b['credited'] ?? null, 'menu ou solo (aucun serveur annonce) : rien');
jouer($r, ALICE, 'Alice', 90000);
[, $b] = appel($r, '/wallet/claim-playtime', ['played_ms' => 1], 'jeton-alice');
egal(1, $b['credited'] ?? null, '90 s sur un serveur : 1 coin, meme si le launcher declare peu');
jouer($r, ALICE, 'Alice', 30000);
[, $b] = appel($r, '/wallet/claim-playtime', ['played_ms' => 1], 'jeton-alice');
egal(1, $b['credited'] ?? null, 'le reste d un coin entame n est pas perdu');
jouer($r, ALICE, 'Alice', H);
[, $b] = appel($r, '/wallet/claim-playtime', ['played_ms' => H], 'jeton-alice');
egal(60, $b['credited'] ?? null, 'sans Trader : 1 coin par minute sur un serveur');
appel($r, '/bank/tier', ['tier' => 'gold', 'idempotency_key' => cle()], 'jeton-alice');
[$s] = appel($r, '/bank/module', ['module' => 'trader', 'idempotency_key' => cle()], 'jeton-alice');
egal(200, $s, 'Trader achete');
$horloge += H;
jouer($r, ALICE, 'Alice', H);
[, $b] = appel($r, '/wallet/claim-playtime', ['played_ms' => H], 'jeton-alice');
egal(120, $b['credited'] ?? null, 'Trader : 2 coins par minute sur un serveur');
[, $e] = appel($r, '/bank/state', [], 'jeton-alice');
egal(120, $e['coins_heure_effectif'] ?? null, 'Trader : le gain horaire annonce est 120');
egal(60, $e['coins_heure'] ?? null, 'le gain de base reste 60');
journalCoherent($d, 'Trader horaire');

/* Amis : 10 sans Extra+, 85 avec (+75) */
[$d, $r] = monde();
for ($i = 0; $i < 10; $i++) {
    $d->inserer('amities', ['requester_id' => ALICE, 'addressee_id' => sprintf('aaaaaaaa-0000-4000-8000-%012d', $i),
        'status' => 'accepted', 'cree_le' => '2026-01-01']);
}
[, $b] = appel($r, '/friends/request', ['target_pseudo' => 'Bob_2'], 'jeton-alice');
egal('liste_amis_pleine', $b['error'] ?? null, 'amis : 10 maximum sans Extra+');
crediter($d, ALICE, 1000);
appel($r, '/bank/module', ['module' => 'extra', 'idempotency_key' => cle()], 'jeton-alice');
[$s] = appel($r, '/friends/request', ['target_pseudo' => 'Bob_2'], 'jeton-alice');
egal(200, $s, 'amis : 85 avec Extra+ (la 11e demande passe)');
/* Le plafond est bien 85, pas seulement affiche : 85 amis acceptes, la suivante est refusee. */
[$d, $r] = monde();
crediter($d, ALICE, 1000);
appel($r, '/bank/module', ['module' => 'extra', 'idempotency_key' => cle()], 'jeton-alice');
for ($i = 0; $i < 85; $i++) {
    $d->inserer('amities', ['requester_id' => ALICE, 'addressee_id' => sprintf('bbbbbbbb-0000-4000-8000-%012d', $i),
        'status' => 'accepted', 'cree_le' => '2026-01-01']);
}
[, $b] = appel($r, '/friends/request', ['target_pseudo' => 'Bob_2'], 'jeton-alice');
egal('liste_amis_pleine', $b['error'] ?? null, 'Extra+ : plafond a 85 (10 + 75), pas au-dela');

/* ================================================================ */
/* Coins anterieurs a la Banque : rien ne se perd                     */
/* ================================================================ */
[$d, $r] = monde();
crediter($d, ALICE, 123456);
[, $e] = appel($r, '/bank/state', [], 'jeton-alice');
egal(123456, $e['current'] ?? null, 'ouverture : le solde existant est repris tel quel (au-dessus du plafond compris)');
journalCoherent($d, 'ouverture');
$g = new Gestion($d, new Catalogue(__DIR__.'/../data'), 'admin-test');
$g->ajusterCoins(ALICE, -456, 'test');
journalCoherent($d, 'ajustement admin');

/* ================================================================ */
/* Modules cumulables : Extra+, BusinessMan, Trader                   */
/* ================================================================ */
/* Extra+ : prix, actif dans l'etat. */
[$d, $r] = monde();
crediter($d, ALICE, 2000);
[, $b] = appel($r, '/bank/module', ['module' => 'extra', 'mois' => 1, 'idempotency_key' => cle()], 'jeton-alice');
egal(300, $b['prix'] ?? null, 'Extra+ 1 mois = 300');
egal(2000 - 300, solde($d, ALICE), 'Extra+ preleve 300');
[, $e] = appel($r, '/bank/state', [], 'jeton-alice');
$extra = null;
foreach ($e['modules'] as $m) { if (($m['id'] ?? '') === 'extra') { $extra = $m; } }
verifier($extra !== null && ! empty($extra['active']), 'Extra+ actif dans l etat');
journalCoherent($d, 'module extra');

/* BusinessMan : quotas de cosmetiques x2. */
[$d, $r] = monde();
crediter($d, ALICE, 2000);
appel($r, '/bank/module', ['module' => 'business', 'idempotency_key' => cle()], 'jeton-alice');
[, $e] = appel($r, '/bank/state', [], 'jeton-alice');
egal(2, $e['limits']['cosmetics_sent']['max'] ?? null, 'BusinessMan : cosmetiques envoyes basic 1 -> x2 = 2');
egal(2, $e['limits']['cosmetics_received']['max'] ?? null, 'BusinessMan : cosmetiques recus x2');

/* Trader : epargne +35 %, reception +15 % (Gold requis). */
[$d, $r] = monde();
crediter($d, ALICE, 3000);
appel($r, '/bank/tier', ['tier' => 'gold', 'idempotency_key' => cle()], 'jeton-alice'); // Gold requis pour Trader
appel($r, '/bank/module', ['module' => 'trader', 'idempotency_key' => cle()], 'jeton-alice');
[, $e] = appel($r, '/bank/state', [], 'jeton-alice');
egal(intdiv(70000 * 135, 100), $e['savings_max'] ?? null, 'Trader : epargne Gold 70000 -> +35% = 94500');
egal(intdiv(15000 * 115, 100), $e['limits']['reception']['max'] ?? null, 'Trader : reception Gold 15000 -> +15% = 17250');

/* Verrou de forfait : Trader refuse en Basic, accepte en Gold. */
[$d, $r] = monde();
crediter($d, ALICE, 2000);
[$s, $b] = appel($r, '/bank/module', ['module' => 'trader', 'idempotency_key' => cle()], 'jeton-alice');
egal(403, $s, 'Trader en Basic : refuse');
egal('module_reserve', $b['error'] ?? null, 'Trader en Basic : code module_reserve');
egal(2000, solde($d, ALICE), 'Trader refuse : aucun prelevement');
[, $e] = appel($r, '/bank/state', [], 'jeton-alice');
$tr = null;
foreach ($e['modules'] as $m) { if (($m['id'] ?? '') === 'trader') { $tr = $m; } }
verifier($tr !== null && ! empty($tr['locked']), 'etat : Trader verrouille en Basic');
verifier(empty($e['modules'][0]['locked']) && empty($e['modules'][1]['locked']), 'etat : Extra+ et BusinessMan non verrouilles en Basic');
appel($r, '/bank/tier', ['tier' => 'gold', 'idempotency_key' => cle()], 'jeton-alice'); // 500
[$s2] = appel($r, '/bank/module', ['module' => 'trader', 'idempotency_key' => cle()], 'jeton-alice');
egal(200, $s2, 'Trader en Gold : accepte');
journalCoherent($d, 'verrou trader');

/* Reduction boutique : Gold -1 %, Black -2 % (270 -> 267 / 264), arrondie en faveur du joueur. */
foreach ([['basic', 270], ['gold', 267], ['black', 264]] as [$forfait, $attendu]) {
    [$d, $r] = monde();
    crediter($d, ALICE, 3000);
    if ($forfait !== 'basic') {
        appel($r, '/bank/tier', ['tier' => $forfait, 'idempotency_key' => cle()], 'jeton-alice');
    }
    $avant = solde($d, ALICE);
    [$s] = appel($r, '/shop/buy', ['cosmetic_id' => 'capes.emerald'], 'jeton-alice');
    egal(200, $s, 'achat boutique en '.$forfait);
    egal($attendu, $avant - solde($d, ALICE), 'boutique en '.$forfait.' : prix debite '.$attendu);
}

/* Reductions du forfait sur les modules : Gold -2 %, Black -3 %. */
[$d, $r] = monde();
crediter($d, ALICE, 5000);
appel($r, '/bank/tier', ['tier' => 'gold', 'idempotency_key' => cle()], 'jeton-alice');
$avant = solde($d, ALICE);
appel($r, '/bank/module', ['module' => 'business', 'idempotency_key' => cle()], 'jeton-alice');
egal(588, $avant - solde($d, ALICE), 'module en Gold : 600 -2 % = 588');
[$d, $r] = monde();
crediter($d, ALICE, 5000);
appel($r, '/bank/tier', ['tier' => 'black', 'idempotency_key' => cle()], 'jeton-alice');
$avant = solde($d, ALICE);
appel($r, '/bank/module', ['module' => 'business', 'idempotency_key' => cle()], 'jeton-alice');
egal(582, $avant - solde($d, ALICE), 'module en Black : 600 -3 % = 582');
[$d, $r] = monde();
crediter($d, ALICE, 5000);
$avant = solde($d, ALICE);
appel($r, '/bank/module', ['module' => 'business', 'idempotency_key' => cle()], 'jeton-alice');
egal(600, $avant - solde($d, ALICE), 'module en Basic : plein tarif, 600');
[, $e] = appel($r, '/bank/state', [], 'jeton-alice');
egal(0, $e['modules_discount_pct'] ?? null, 'Basic : 0 % de reduction sur les modules');
egal(0, $e['shop_discount_pct'] ?? null, 'Basic : 0 % de reduction sur la boutique');

/* ================================================================ */
/* Annulation d'Oryven+ : remboursement prorata NET (prix - bonus)    */
/* ================================================================ */
/* Une licence Oryven+ deja payee avant la suppression reste annulable, au prorata. */
[$d, $r] = monde();
crediter($d, ALICE, 2000);
appel($r, '/bank/state', [], 'jeton-alice');
$d->executer('UPDATE accounts SET oryven_plus_expires_at = ?, plus_valeur_remb = 250, plus_debut_ms = ?, plus_periode_ms = ? WHERE uuid = ?',
    [$horloge + 15 * J, $horloge - 15 * J, 30 * J, ALICE]);
[$s, $b] = appel($r, '/bank/plus-cancel', ['idempotency_key' => cle()], 'jeton-alice');
egal(200, $s, 'ancienne licence Oryven+ : annulation encore possible');
egal(125, $b['rembourse'] ?? null, 'ancienne licence : remboursement au prorata (125)');
egal(2125, solde($d, ALICE), 'ancienne licence : remboursement credite');
journalCoherent($d, 'annulation ancienne licence');
[$s, $b] = appel($r, '/bank/plus-cancel', ['idempotency_key' => cle()], 'jeton-alice');
egal('plus_inactif', $b['error'] ?? null, 'plus rien a annuler la seconde fois');

/* ================================================================ */
/* Annulation d'un module : remboursement prorata                     */
/* ================================================================ */
[$d, $r] = monde();
crediter($d, ALICE, 2000);
appel($r, '/bank/tier', ['tier' => 'gold', 'idempotency_key' => cle()], 'jeton-alice'); // 500, Gold requis pour Trader
appel($r, '/bank/module', ['module' => 'trader', 'idempotency_key' => cle()], 'jeton-alice'); // 600
egal(2000 - 500 - 588, solde($d, ALICE), 'Trader 1 mois paye 588 en Gold (600 -2 %)');
$horloge += 15 * J;
[, $b] = appel($r, '/bank/module-cancel', ['module' => 'trader', 'idempotency_key' => cle()], 'jeton-alice');
egal(294, $b['rembourse'] ?? null, 'annulation Trader a mi-parcours : 294 (588 / 2)');
egal(912 + 294, solde($d, ALICE), 'remboursement module credite');
[, $e] = appel($r, '/bank/state', [], 'jeton-alice');
$tr = null;
foreach ($e['modules'] as $m) { if (($m['id'] ?? '') === 'trader') { $tr = $m; } }
verifier($tr !== null && empty($tr['active']), 'Trader inactif apres annulation');
journalCoherent($d, 'annulation module');

/* ================================================================ */
/* Gel administratif : toutes les operations refusees                 */
/* ================================================================ */
[$d, $r] = monde();
crediter($d, ALICE, 1000);
$g = new Gestion($d, new Catalogue(__DIR__.'/../data'), 'admin-test');
$g->geler(ALICE, 'test gel');
[, $b] = appel($r, '/bank/transfer', ['to' => 'Bob_2', 'amount' => 100, 'idempotency_key' => cle()], 'jeton-alice');
egal('compte_gele', $b['error'] ?? null, 'compte gele : transfert refuse');
[, $b] = appel($r, '/bank/savings', ['action' => 'deposit', 'amount' => 100, 'idempotency_key' => cle()], 'jeton-alice');
egal('compte_gele', $b['error'] ?? null, 'compte gele : epargne refusee');
[, $e] = appel($r, '/bank/state', [], 'jeton-alice');
verifier(! empty($e['frozen']), 'etat : frozen = true');
$g->degeler(ALICE, 'test degel');
[$s2] = appel($r, '/bank/transfer', ['to' => 'Bob_2', 'amount' => 100, 'idempotency_key' => cle()], 'jeton-alice');
egal(200, $s2, 'apres degel : le transfert passe');
journalCoherent($d, 'gel');

/* ================================================================ */
/* 1. Double depense : deux processus, un seul passe                  */
/* ================================================================ */
$fichier = sys_get_temp_dir().'/oryven-concurrent-'.bin2hex(random_bytes(4)).'.sqlite';
[$d] = monde($fichier);
crediter($d, ALICE, 100);
unset($d);
$depart = microtime(true) + 1.0;
$procs = [];
foreach ([1, 2] as $i) {
    $cmd = [PHP_BINARY, __DIR__.'/banque-concurrent.php', $fichier, (string) $depart, (string) $horloge, cle()];
    $procs[] = proc_open($cmd, [1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes[$i]);
}
$sorties = [];
foreach ([1, 2] as $i) {
    $sorties[] = trim(stream_get_contents($pipes[$i][1]));
    fwrite(STDERR, stream_get_contents($pipes[$i][2]));
    proc_close($procs[$i - 1]);
}
sort($sorties);
egal(['200', '409'], $sorties, 'double depense : un seul des deux transferts simultanes passe');
$d = new Depot(new PDO('sqlite:'.$fichier));
egal(0, solde($d, ALICE), 'double depense : solde 0, jamais negatif');
egal(100, solde($d, BOB), 'double depense : 100 recus, pas 200');
journalCoherent($d, 'double depense');
unset($d);
@unlink($fichier);

/* ================================================================ */
/* Invest : la commission de 2 % du createur                          */
/* ================================================================ */
[$d, $r] = monde();
foreach ([ALICE, BOB, CAROL] as $u) {
    crediter($d, $u, 100000);
}
$actif = $d->inserer('invest_actifs', ['symbole' => 'ORY', 'nom' => 'Ory', 'owner_uuid' => ALICE,
    'actions_total' => 100000, 'reserve_actions' => 100000, 'reserve_oc' => 5000000, 'cree_le' => $horloge]);
$reserve = fn () => (int) $d->un('SELECT reserve_oc FROM invest_actifs WHERE id = ?', [$actif])['reserve_oc'];
$total = fn () => solde($d, ALICE) + solde($d, BOB) + solde($d, CAROL) + $reserve();
$avant = $total();

[$s, $b] = appel($r, '/invest/asset', ['actif_id' => $actif], 'jeton-bob');
egal(200, $b['actif']['commission_pb'], 'commission : affichee a un autre joueur');
[$s, $b] = appel($r, '/invest/asset', ['actif_id' => $actif], 'jeton-alice');
egal(0, $b['actif']['commission_pb'], 'commission : rien pour le createur sur son actif');

$k = cle();
[$s, $b] = appel($r, '/invest/buy', ['actif_id' => $actif, 'actions' => 1000, 'idempotency_key' => $k], 'jeton-bob');
egal(200, $s, 'commission : achat accepte');
egal(1011, $b['commission'], 'commission : 2 % de 50 506');
egal(52023, $b['total'], 'commission : montant + 1 % + 2 %');
egal(101011, solde($d, ALICE), 'commission : versee au createur');
egal(5051012, $reserve(), 'commission : elle ne reste pas dans le pool');
appel($r, '/invest/buy', ['actif_id' => $actif, 'actions' => 1000, 'idempotency_key' => $k], 'jeton-bob');
egal(101011, solde($d, ALICE), 'commission : un ordre rejoue ne la verse pas deux fois');

[$s, $b] = appel($r, '/invest/sell', ['actif_id' => $actif, 'actions' => 1000, 'idempotency_key' => cle()], 'jeton-bob');
egal(200, $s, 'commission : vente acceptee');
egal($b['montant'] - $b['frais'], $b['net'], 'commission : retiree du produit de la vente');
egal(101011 + $b['commission'], solde($d, ALICE), 'commission : versee aussi a la vente');
egal($avant, $total(), 'commission : aucun OC cree ni perdu');

$a = solde($d, ALICE);
[$s, $b] = appel($r, '/invest/buy', ['actif_id' => $actif, 'actions' => 10, 'idempotency_key' => cle()], 'jeton-alice');
egal(0, $b['commission'], 'commission : le createur ne s\'en paie pas');
egal($a - $b['total'], solde($d, ALICE), 'commission : il paie montant et frais');

crediter($d, CAROL, 1000);
[$s, $b] = appel($r, '/invest/buy', ['actif_id' => $actif, 'actions' => 5000, 'partiel' => true, 'idempotency_key' => cle()], 'jeton-carol');
egal(200, $s, 'commission : achat partiel');
verifier($b['total'] <= 1000 && $b['total'] > 940, 'commission : le maximum achetable la compte (' . $b['total'] . ')');
verifier(solde($d, CAROL) >= 0, 'commission : solde jamais negatif');

/* ================================================================ */
/* Invest : l'action ORY offerte, a la premiere visite puis par mois  */
/* ================================================================ */
[$d, $r] = monde();
crediter($d, BOB, 1000);
$ory = $d->inserer('invest_actifs', ['symbole' => 'ORY', 'nom' => 'Ory', 'owner_uuid' => ALICE,
    'actions_total' => 1000, 'reserve_actions' => 1000, 'reserve_oc' => 50000, 'cree_le' => $horloge]);
$detenu = fn () => (int) ($d->un('SELECT actions FROM invest_positions WHERE uuid = ? AND actif_id = ?', [BOB, $ory])['actions'] ?? 0);
[$s, $b] = appel($r, '/invest/state', [], 'jeton-bob');
egal(200, $s, 'offerte : etat lu');
egal(1, $detenu(), 'offerte : une action a la premiere visite');
egal(0, $b['portefeuille']['utilises'], 'offerte : elle ne prend pas de place');
egal(1000, solde($d, BOB), 'offerte : aucun OC debite');
appel($r, '/invest/state', [], 'jeton-bob');
egal(1, $detenu(), 'offerte : une seule par mois');
$horloge += 32 * J;
appel($r, '/invest/state', [], 'jeton-bob');
egal(2, $detenu(), 'offerte : une de plus le mois suivant');
egal(998, (int) $d->un('SELECT reserve_actions FROM invest_actifs WHERE id = ?', [$ory])['reserve_actions'], 'offerte : prise dans le pool');

echo "$passes verifications, $echecs echec(s)\n";
exit($echecs === 0 ? 0 : 1);
