<?php

/**
 * Outils communs aux tests de la Banque et de la DGFO : relais complet sur
 * SQLite, Mojang simule, horloge pilotee ($horloge).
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
