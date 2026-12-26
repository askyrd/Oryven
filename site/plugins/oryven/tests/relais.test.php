<?php

/**
 * Tests du relais Oryven, hors Laravel, sur SQLite en memoire.
 *
 *     php site/plugins/oryven/tests/relais.test.php
 *
 * Mojang est simule ; ses cles de signature sont remplacees par des cles
 * fabriquees ici, seul moyen de produire une preuve VALIDE (celle de Mojang
 * n'est detenue que par Mojang). Sans cela, on ne testerait que des refus, et
 * un relais qui refuse tout le monde passerait.
 */

use Azuriom\Plugin\Oryven\Noyau\Catalogue;
use Azuriom\Plugin\Oryven\Noyau\Certificat;
use Azuriom\Plugin\Oryven\Noyau\Depot;
use Azuriom\Plugin\Oryven\Noyau\Gestion;
use Azuriom\Plugin\Oryven\Noyau\Jetons;
use Azuriom\Plugin\Oryven\Noyau\Regles;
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

/* ---------------------------------------------------------------- */
/* Monde de test                                                     */
/* ---------------------------------------------------------------- */

const ALICE = '11111111-2222-4333-8444-555555555555';
const BOB = '66666666-7777-4888-8999-aaaaaaaaaaaa';
const CODE_PROMO = 'ORYVENTESTCODE0001';

$horloge = 1_800_000_000_000;
$appelsMojang = 0;
$mojangEtat = 'ok';     // ok | refus | bloque | panne

$dossier = sys_get_temp_dir().'/oryven-test-'.bin2hex(random_bytes(4));
mkdir($dossier);
copy(__DIR__.'/../data/catalogue.json', $dossier.'/catalogue.json');
file_put_contents($dossier.'/promo-hashes.json', json_encode(['entries' => [
    ['label' => 'TEST', 'hash' => hash('sha256', CODE_PROMO), 'coins' => 500],
]]));
$catalogue = new Catalogue($dossier);
$cape = null;
$autreCape = null;
foreach ($catalogue->tout() as $p) {
    if ($p['slot'] === 'cape') {
        if ($cape === null) {
            $cape = $p;
        } elseif ($autreCape === null) {
            $autreCape = $p;
        }
    }
}
verifier($cape !== null && $autreCape !== null, 'le catalogue contient des capes');

/* Cles « Mojang » de test */
$cleMojang = openssl_pkey_new(['private_key_bits' => 2048, 'private_key_type' => OPENSSL_KEYTYPE_RSA]);
$pubMojangDer = Certificat::derDepuisPem(openssl_pkey_get_details($cleMojang)['key']);
$clesTest = [base64_encode($pubMojangDer)];

function nouveauDepot(): Depot
{
    $d = new Depot(new PDO('sqlite::memory:'));
    $d->installerSchema();
    $d->installerSchema();   // idempotent

    return $d;
}

function nouveauRelais(Depot $d): Relais
{
    global $catalogue, $clesTest;

    return new Relais($d, $catalogue, [
        'horloge' => function () { global $horloge; return $horloge; },
        'mojangProfil' => function (string $jeton) {
            global $appelsMojang, $mojangEtat;
            $appelsMojang++;
            if ($mojangEtat === 'panne') {
                throw new RuntimeException('reseau coupe');
            }
            if ($mojangEtat === 'bloque') {
                return ['statut' => 403, 'corps' => '<html>blocked</html>'];
            }
            $comptes = ['jeton-alice' => [ALICE, 'Alice'], 'jeton-bob' => [BOB, 'Bob_2']];
            if ($mojangEtat === 'refus' || ! isset($comptes[$jeton])) {
                return ['statut' => 401, 'corps' => '{}'];
            }
            [$u, $n] = $comptes[$jeton];

            return ['statut' => 200, 'corps' => json_encode(['id' => str_replace('-', '', $u), 'name' => $n])];
        },
        'mojangNom' => function (string $p) {
            return strtolower($p) === 'bob_2'
                ? ['statut' => 200, 'corps' => json_encode(['id' => str_replace('-', '', BOB), 'name' => 'Bob_2'])]
                : ['statut' => 404, 'corps' => ''];
        },
        'sonde' => fn () => ['test' => ['statut' => 401, 'type' => 'application/json', 'bloque' => false]],
        'clesCertificat' => $clesTest,
        'clesProfil' => $clesTest,
    ]);
}

$ipCompteur = 0;
function appel(Relais $r, string $methode, string $chemin, mixed $corps = [], array $entetes = [], ?string $ip = null): array
{
    global $ipCompteur;
    $brut = is_string($corps) ? $corps : json_encode($corps);
    [$statut, $donnees] = $r->traiter($methode, $chemin, $entetes, $brut, $ip ?? ('10.0.0.'.(++$ipCompteur % 250)));

    /* Passage par JSON : c'est ce que recoit le client, objets vides compris. */
    return [$statut, json_decode(json_encode($donnees), true), json_encode($donnees)];
}
function bearer(string $j): array
{
    return ['Authorization' => 'Bearer '.$j];
}

/* ---------------------------------------------------------------- */
/* Jetons et regles                                                  */
/* ---------------------------------------------------------------- */

$s = str_repeat('ab', 32);
$j = Jetons::frapper($s, Jetons::SESSION, ['u' => ALICE, 'n' => 'Alice', 'x' => $horloge + 1000]);
egal(ALICE, Jetons::identite($s, Jetons::SESSION, $j, $horloge)['uuid'] ?? null, 'jeton de session relu');
egal(null, Jetons::identite($s, Jetons::SESSION, $j, $horloge + 1000), 'jeton perime refuse');
egal(null, Jetons::identite($s, Jetons::PRESENCE, $j, $horloge), 'un jeton de session ne vaut pas jeton de presence');
egal(null, Jetons::identite('autre'.$s, Jetons::SESSION, $j, $horloge), 'mauvais secret refuse');
$parts = explode('.', $j);
$falsifie = $parts[0].'.'.Jetons::b64url(json_encode(['u' => BOB, 'n' => 'Bob', 'x' => $horloge + 1000])).'.'.$parts[2];
egal(null, Jetons::identite($s, Jetons::SESSION, $falsifie, $horloge), 'charge falsifiee refusee');

verifier(! Regles::estExpiree(null), 'expiration vide = illimitee');
verifier(! Regles::estExpiree('2027-01-01', strtotime('2027-01-01T12:00:00Z') * 1000), 'date nue valable toute la journee');
verifier(Regles::estExpiree('2027-01-01', strtotime('2027-01-02T00:00:01Z') * 1000), 'date nue expiree le lendemain');
verifier(Regles::estExpiree('demain'), 'date illisible = expiree');
verifier(Regles::estExpiree('2027-13-45'), 'date impossible = expiree');
verifier(! Regles::licenceValide(['statut' => 'acceptee', 'actif' => 0]), 'acceptee mais inactive = invalide');
verifier(Regles::licenceValide(['statut' => 'acceptee', 'actif' => 1, 'date_expiration' => null]), 'acceptee + active = valide');
egal('refused', Regles::etatLicence(['statut' => 'refusee', 'actif' => 0]), 'etat refusee');
egal('11111111-2222-4333-8444-555555555555', Regles::uuidCanonique('11111111222243338444555555555555'), 'uuid sans tirets');

/* ---------------------------------------------------------------- */
/* Preuve par certificat                                             */
/* ---------------------------------------------------------------- */

function preuve(string $uuid, string $nom, string $defi, $cleMojang, int $expireMs, bool $profilDUnAutre = false, ?int $horodatageProfil = null): array
{
    global $horloge;
    $joueur = openssl_pkey_new(['private_key_bits' => 2048, 'private_key_type' => OPENSSL_KEYTYPE_RSA]);
    $pubPem = openssl_pkey_get_details($joueur)['key'];
    $der = Certificat::derDepuisPem($pubPem);
    $expiresAt = gmdate('Y-m-d\TH:i:s', intdiv($expireMs, 1000)).'.'.sprintf('%03d', $expireMs % 1000).'456Z';
    openssl_sign(Certificat::chargeSigneeV2($uuid, $expireMs, $der), $sigMojang, $cleMojang, OPENSSL_ALGO_SHA1);
    openssl_sign($defi, $sigDefi, $joueur, OPENSSL_ALGO_SHA256);
    $doc = base64_encode(json_encode(['timestamp' => $horodatageProfil ?? $horloge, 'profileId' => str_replace('-', '', $profilDUnAutre ? BOB : $uuid), 'profileName' => $nom]));
    openssl_sign($doc, $sigProfil, $cleMojang, OPENSSL_ALGO_SHA1);

    return [
        'defi' => $defi, 'uuid' => $uuid, 'expiresAt' => $expiresAt,
        /* Mojang etiquette la cle « RSA PUBLIC KEY » alors que c'est du SPKI. */
        'publicKey' => str_replace('PUBLIC KEY', 'RSA PUBLIC KEY', $pubPem),
        'signatureMojang' => base64_encode($sigMojang), 'signatureDefi' => base64_encode($sigDefi),
        'profil' => ['value' => $doc, 'signature' => base64_encode($sigProfil)],
    ];
}

$expire = $horloge + 48 * 3600 * 1000 + 789;
$p = preuve(ALICE, 'Alice', 'defi-x', $cleMojang, $expire);
egal(['ok' => true, 'uuid' => ALICE], Certificat::verifierPreuve($p, $clesTest, $horloge), 'preuve valide acceptee');
egal('signature_mojang_invalide', Certificat::verifierPreuve(array_merge($p, ['uuid' => BOB]), $clesTest, $horloge)['motif'] ?? null,
    'certificat presente sous un autre UUID');
egal('signature_mojang_invalide', Certificat::verifierPreuve($p, Certificat::CLES_CERTIFICAT, $horloge)['motif'] ?? null,
    'cle de test refusee par les vraies cles Mojang');
egal('defi_mal_signe', Certificat::verifierPreuve(array_merge($p, ['defi' => 'autre-defi']), $clesTest, $horloge)['motif'] ?? null,
    'defi substitue');
egal('certificat_expire', Certificat::verifierPreuve($p, $clesTest, $expire + 61000)['motif'] ?? null, 'certificat expire');
egal('expiration_illisible', Certificat::verifierPreuve(array_merge($p, ['expiresAt' => 'bientot']), $clesTest, $horloge)['motif'] ?? null,
    'expiration illisible');
egal(['ok' => true, 'name' => 'Alice'], Certificat::verifierProfilSigne($p['profil'], ALICE, $clesTest, $horloge), 'profil signe');
egal('profil_d_un_autre_compte', Certificat::verifierProfilSigne(preuve(ALICE, 'Bob', 'd', $cleMojang, $expire, true)['profil'], ALICE, $clesTest, $horloge)['motif'] ?? null,
    'profil d un autre compte');
/* Attaque du 07/12/2026 : un profil signe garde d'avant un renommage rendait
   l'ancien pseudo, eventuellement repris par un autre joueur. */
$vieuxProfil = preuve(ALICE, 'Vedette', 'd', $cleMojang, $expire, false, $horloge - 365 * 86400000)['profil'];
egal('profil_perime', Certificat::verifierProfilSigne($vieuxProfil, ALICE, $clesTest, $horloge)['motif'] ?? null,
    'profil signe vieux d un an refuse (ancien pseudo)');
egal('profil_perime', Certificat::verifierProfilSigne(preuve(ALICE, 'Alice', 'd', $cleMojang, $expire, false, $horloge + 3600000)['profil'],
    ALICE, $clesTest, $horloge)['motif'] ?? null, 'profil date du futur refuse');
egal(true, Certificat::verifierProfilSigne(preuve(ALICE, 'Alice', 'd', $cleMojang, $expire, false, $horloge - 3600000)['profil'],
    ALICE, $clesTest, $horloge)['ok'] ?? null, 'profil d une heure accepte (cache de Mojang)');
$sansDate = base64_encode(json_encode(['profileId' => str_replace('-', '', ALICE), 'profileName' => 'Alice']));
openssl_sign($sansDate, $sigSansDate, $cleMojang, OPENSSL_ALGO_SHA1);
egal('profil_sans_date', Certificat::verifierProfilSigne(['value' => $sansDate, 'signature' => base64_encode($sigSansDate)], ALICE, $clesTest, $horloge)['motif'] ?? null,
    'profil sans horodatage refuse');

/* Accord avec la version JavaScript du launcher (core/CertificatMojang.js) :
   la meme preuve doit etre acceptee des deux cotes. */
$fichier = $dossier.'/preuve.json';
file_put_contents($fichier, json_encode(['preuve' => $p, 'cles' => $clesTest, 'maintenant' => $horloge]));
$script = __DIR__.'/verifier-preuve-js.cjs';
$sortie = shell_exec('node '.escapeshellarg($script).' '.escapeshellarg($fichier).' 2>&1');
egal('{"ok":true,"uuid":"'.ALICE.'"}', trim((string) $sortie), 'meme verdict que core/CertificatMojang.js');

/* ---------------------------------------------------------------- */
/* Relais : licence, identite                                        */
/* ---------------------------------------------------------------- */

$d = nouveauDepot();
$r = nouveauRelais($d);
$g = new Gestion($d, $catalogue, 'Askyrd', ['horloge' => function () { global $horloge; return $horloge; },
    'mojangNom' => fn ($p) => ['statut' => 200, 'corps' => json_encode(['id' => str_replace('-', '', BOB), 'name' => 'Bob_2'])]]);

[$st, $c] = appel($r, 'GET', '/inexistant');
egal(404, $st, 'route inconnue');
[$st] = appel($r, 'GET', '/check-license');
egal(405, $st, 'mauvaise methode');
[$st, $c] = appel($r, 'POST', '/check-license');
egal([401, 'non_authentifie'], [$st, $c['error'] ?? null], 'sans jeton');
[$st] = appel($r, 'POST', '/check-license', [], bearer('jeton-inconnu'));
egal(401, $st, 'jeton refuse par Mojang');

$mojangEtat = 'bloque';
[$st, $c] = appel($r, 'POST', '/check-license', [], bearer('jeton-alice'));
egal([503, 'verification_indisponible', 403], [$st, $c['error'] ?? null, $c['amont'] ?? null], '403 Mojang = indisponible, pas refus');
$mojangEtat = 'panne';
[$st, $c, $brut] = appel($r, 'POST', '/check-license', [], bearer('jeton-alice'));
egal(503, $st, 'Mojang injoignable');
verifier(! array_key_exists('detail', $c) && ! str_contains($brut, 'reseau coupe'), 'le message d erreur interne ne sort pas du serveur');
$mojangEtat = 'ok';

/* Poivre : le secret des jetons depend aussi de la cle APP_KEY du site.
   Qui a vole la base seule (donc `secret_jetons`) ne peut pas forger de
   session. */
$dPoivre = nouveauDepot();
$sansPoivre = nouveauRelais($dPoivre);
$avecPoivre = new Relais($dPoivre, $catalogue, ['horloge' => function () { global $horloge; return $horloge; }, 'poivre' => 'base64:cle-du-site']);
$secretBrut = $dPoivre->reglage('secret_jetons') ?? $sansPoivre->secret();
verifier($avecPoivre->secret() !== $secretBrut && strlen($avecPoivre->secret()) === 64, 'le poivre change le secret effectif');
$forge = Jetons::frapper($secretBrut, Jetons::SESSION, ['u' => ALICE, 'n' => 'Alice', 'x' => $horloge + 60000]);
[$st] = appel($avecPoivre, 'POST', '/check-license', [], bearer($forge));
egal(401, $st, 'jeton forge avec le seul secret de la base : refuse');
$vrai = Jetons::frapper($avecPoivre->secret(), Jetons::SESSION, ['u' => ALICE, 'n' => 'Alice', 'x' => $horloge + 60000]);
[$st] = appel($avecPoivre, 'POST', '/check-license', [], bearer($vrai));
egal(200, $st, 'jeton signe avec le secret poivre : accepte');

$appelsMojang = 0;
[$st, $c] = appel($r, 'POST', '/check-license', [], bearer('jeton-alice'));
egal([200, false, 'pending'], [$st, $c['licensed'] ?? null, $c['status'] ?? null], 'joueur inconnu : en attente');
appel($r, 'POST', '/check-license', [], bearer('jeton-alice'));
egal(1, $appelsMojang, 'identite mise en cache : un seul appel a Mojang');
$joueur = $d->un('SELECT * FROM joueurs WHERE uuid = ?', [ALICE]);
egal(['Alice', 2], [$joueur['pseudo'] ?? null, (int) ($joueur['tentatives'] ?? 0)], 'registre des comptes vus');
egal(2, count($d->tous('SELECT * FROM connexions WHERE uuid = ?', [ALICE])), 'journal des connexions');
verifier($d->un('SELECT * FROM licences WHERE uuid = ?', [ALICE]) === null, 'aucune licence creee par le relais');
verifier(! str_contains(json_encode($d->tous('SELECT * FROM identites')), 'jeton-alice'), 'le jeton n est jamais stocke en clair');

$g->accorder(ALICE, 'beta');
[$st, $c] = appel($r, 'POST', '/check-license', [], bearer('jeton-alice'));
egal([true, 'active', 'Standard', false], [$c['licensed'] ?? null, $c['status'] ?? null, $c['licence'] ?? null, $c['admin'] ?? null], 'licence accordee');
verifier($d->un('SELECT derniere_connexion FROM licences WHERE uuid = ?', [ALICE])['derniere_connexion'] !== null, 'derniere connexion notee');

$g->reglerLicence(ALICE, ['statut' => 'acceptee', 'actif' => true, 'licence' => 'Fondateur', 'date_expiration' => '2020-01-01', 'admin' => true]);
[, $c] = appel($r, 'POST', '/check-license', [], bearer('jeton-alice'));
egal([false, 'expired'], [$c['licensed'] ?? null, $c['status'] ?? null], 'licence expiree');
$g->reglerLicence(ALICE, ['statut' => 'acceptee', 'actif' => true, 'licence' => 'Fondateur', 'date_expiration' => '', 'admin' => true]);
[, $c] = appel($r, 'POST', '/check-license', [], bearer('jeton-alice'));
egal([true, 'Fondateur', true], [$c['licensed'] ?? null, $c['licence'] ?? null, $c['admin'] ?? null], 'licence nommee + admin');

$g->bannir(ALICE, 'triche');
[, $c] = appel($r, 'POST', '/check-license', [], bearer('jeton-alice'));
egal([false, 'banned', 'triche'], [$c['licensed'] ?? null, $c['status'] ?? null, $c['motif'] ?? null], 'le bannissement prime sur la licence');
/* Revue du 06/12/2026 : le ban coupe aussi ce que la session deja emise
   ouvrait encore (portefeuille, amis, jeton de presence). */
[$st, $c] = appel($r, 'POST', '/wallet/get', [], bearer('jeton-alice'));
egal([403, 'banni'], [$st, $c['error'] ?? null], 'banni : le portefeuille est ferme tout de suite');
[$st] = appel($r, 'POST', '/v1/presence-token', [], bearer('jeton-alice'));
egal(403, $st, 'banni : plus de jeton de presence');
$g->debannir(ALICE);
[$st] = appel($r, 'POST', '/wallet/get', [], bearer('jeton-alice'));
egal(200, $st, 'debanni : le portefeuille rouvre');
[, $c] = appel($r, 'POST', '/check-license', [], bearer('jeton-alice'));
egal(true, $c['licensed'] ?? null, 'debanni');

$g->refuser(ALICE, 'compte partage');
[, $c] = appel($r, 'POST', '/check-license', [], bearer('jeton-alice'));
egal(['refused', 'compte partage'], [$c['status'] ?? null, $c['motif'] ?? null], 'refus motive');
/* Revue du 07/12/2026 (S1) : accorder garde une date a venir, mais abandonne
   une date passee au lieu de laisser la licence expiree. */
$g->reglerLicence(ALICE, ['statut' => 'refusee', 'actif' => false, 'licence' => 'Fondateur', 'date_expiration' => '2099-01-01']);
$g->accorder(ALICE);
egal('2099-01-01', $d->un('SELECT date_expiration FROM licences WHERE uuid = ?', [ALICE])['date_expiration'] ?? null, 'accorder garde une date a venir');
$g->reglerLicence(ALICE, ['statut' => 'refusee', 'actif' => false, 'licence' => 'Fondateur', 'date_expiration' => '2020-01-01']);
$g->accorder(ALICE);
[, $c] = appel($r, 'POST', '/check-license', [], bearer('jeton-alice'));
egal([true, 'active'], [$c['licensed'] ?? null, $c['status'] ?? null], 'accorder une licence expiree la rend active');

/* ---------------------------------------------------------------- */
/* Session par certificat                                            */
/* ---------------------------------------------------------------- */

[$st, $c] = appel($r, 'POST', '/v1/defi');
$defi = $c['defi'] ?? '';
egal(200, $st, 'defi delivre');
$p = preuve(ALICE, 'Alice', $defi, $cleMojang, $expire);
[$st, $c] = appel($r, 'POST', '/v1/session', $p);
egal([200, ALICE, 'Alice'], [$st, $c['uuid'] ?? null, $c['name'] ?? null], 'session obtenue par preuve');
$session = $c['token'] ?? '';
verifier(str_starts_with($session, 'ss1.'), 'jeton de session ss1');
[$st, $c] = appel($r, 'POST', '/v1/session', $p);
egal([401, 'defi_deja_utilise'], [$st, $c['error'] ?? null], 'une preuve ne sert qu une fois');
[$st, $c] = appel($r, 'POST', '/v1/session', array_merge(preuve(ALICE, 'Alice', 'd1.faux.'.str_repeat('0', 64), $cleMojang, $expire)));
egal([401, 'defi_inconnu_ou_expire'], [$st, $c['error'] ?? null], 'defi forge');
[, $c] = appel($r, 'POST', '/v1/defi');
[$st, $c] = appel($r, 'POST', '/v1/session', preuve(ALICE, 'Bob', $c['defi'], $cleMojang, $expire, true));
egal([401, 'profil_refuse'], [$st, $c['error'] ?? null], 'pseudo d un autre refuse');
[, $c] = appel($r, 'POST', '/v1/defi');
[$st, $c] = appel($r, 'POST', '/v1/session', preuve(ALICE, 'Vedette', $c['defi'], $cleMojang, $expire, false, $horloge - 365 * 86400000));
egal([401, 'profil_perime'], [$st, $c['motif'] ?? null], 'session refusee avec un profil signe perime (ancien pseudo)');

$mojangEtat = 'bloque';
$appelsMojang = 0;
[$st, $c] = appel($r, 'POST', '/check-license', [], bearer($session));
egal([200, true, 0], [$st, $c['licensed'] ?? null, $appelsMojang], 'la session se passe de Mojang');
$mojangEtat = 'ok';

/* ---------------------------------------------------------------- */
/* Portefeuille, codes, boutique                                     */
/* ---------------------------------------------------------------- */

$A = bearer('jeton-alice');
[, $c] = appel($r, 'POST', '/wallet/get', [], $A);
egal([true, 0], [$c['ok'] ?? null, $c['coins'] ?? null], 'portefeuille neuf');
$horloge += 2 * 3600 * 1000;
[, $c] = appel($r, 'POST', '/wallet/claim-playtime', ['played_ms' => 3 * 3600 * 1000], $A);
egal(0, $c['credited'] ?? null, 'sans annonce depuis un serveur, le temps declare ne rapporte rien');

/** Le mod annonce toutes les 45 s tant que le jeu est sur un serveur. */
$surServeur = function (int $ms) use ($r, &$horloge) {
    $jeton = \Azuriom\Plugin\Oryven\Noyau\Jetons::frapper($r->secret(), \Azuriom\Plugin\Oryven\Noyau\Jetons::PRESENCE,
        ['u' => ALICE, 'n' => 'Alice', 'x' => $horloge + $ms + 60000]);
    $annoncer = fn () => appel($r, 'POST', '/v1/presence', ['server' => 'play.exemple.fr'], ['x-evergreen-presence' => $jeton]);
    $annoncer();
    for ($reste = $ms; $reste > 0; $reste -= 45000) {
        $horloge += min(45000, $reste);
        $annoncer();
    }
};
$surServeur(2 * 3600 * 1000);
[, $c] = appel($r, 'POST', '/wallet/claim-playtime', ['played_ms' => 1000], $A);
egal([120, 120], [$c['credited'] ?? null, $c['coins'] ?? null], '2 h sur un serveur a 1 par minute = 120');
[, $c] = appel($r, 'POST', '/wallet/claim-playtime', ['played_ms' => 3 * 3600 * 1000], $A);
egal(0, $c['credited'] ?? null, 'rien de plus en rappelant aussitot');
[$st] = appel($r, 'POST', '/wallet/claim-playtime', ['played_ms' => -5], $A);
egal(400, $st, 'temps negatif refuse');
$horloge += 30 * 86400000;
[, $c] = appel($r, 'POST', '/wallet/claim-playtime', ['played_ms' => 1e15], $A);
egal(0, $c['credited'] ?? null, 'un mois d absence ne rapporte rien');
$surServeur(10 * 60000);
[, $c] = appel($r, 'POST', '/wallet/claim-playtime', ['played_ms' => 1], $A);
egal(10, $c['credited'] ?? null, 'apres une coupure, seul le temps annonce compte (10 min = 10)');
$surServeur(665 * 60000);
[, $c] = appel($r, 'POST', '/wallet/claim-playtime', ['played_ms' => 1], $A);
egal(665, $c['credited'] ?? null, 'une longue session est payee en entier');
$surServeur(30 * 60000);
[, $c] = appel($r, 'POST', '/wallet/claim-playtime', ['played_ms' => 1], $A);
egal(30, $c['credited'] ?? null, 'le versement suivant repart normalement (30 min = 30)');
$g->ajusterCoins(ALICE, -750, 'annule la rafale de test');

[$st, $c] = appel($r, 'POST', '/promo/redeem', ['code' => 'pas-un-code'], $A);
egal([400, 'code_invalide'], [$st, $c['error'] ?? null], 'code mal forme');
[$st, $c] = appel($r, 'POST', '/promo/redeem', ['code' => "ORYVEN\u{00A0}TESTCODE0001"], $A);
egal([200, 500, 575], [$st, $c['credited'] ?? null, $c['coins'] ?? null], 'code valide (espace insecable ignore)');
[$st, $c] = appel($r, 'POST', '/promo/redeem', ['code' => CODE_PROMO], $A);
egal([409, 'deja_utilise'], [$st, $c['error'] ?? null], 'code deja utilise');

[$st, $c] = appel($r, 'POST', '/shop/buy', ['cosmetic_id' => 'n-existe-pas'], $A);
egal(404, $st, 'piece inconnue');
$g->ajusterCoins(ALICE, -500, 'test');
[$st, $c] = appel($r, 'POST', '/shop/buy', ['cosmetic_id' => $cape['id'], 'price' => 1], $A);
egal([409, 'solde_insuffisant', $cape['price'] - 75], [$st, $c['error'] ?? null, $c['missing'] ?? null], 'solde insuffisant (le prix du client est ignore)');
$g->ajusterCoins(ALICE, 5000, 'cadeau');
[$st, $c] = appel($r, 'POST', '/shop/buy', ['cosmetic_id' => $cape['id']], $A);
egal([200, 5075 - $cape['price']], [$st, $c['coins'] ?? null], 'achat');
[$st, $c] = appel($r, 'POST', '/shop/buy', ['cosmetic_id' => $cape['id']], $A);
egal([409, 'deja_possede'], [$st, $c['error'] ?? null], 'deja possede');
[, $c] = appel($r, 'POST', '/shop/owned', [], $A);
egal([$cape['id']], $c['owned'] ?? null, 'pieces possedees');
$types = array_column($d->tous('SELECT type FROM transactions WHERE uuid = ? ORDER BY id', [ALICE]), 'type');
egal(['reward', 'reward', 'reward', 'reward', 'admin', 'reward', 'admin', 'admin', 'purchase'], $types, 'historique des mouvements');

$erreur = '';
try {
    $g->ajusterCoins(ALICE, -1000000, 'trop');
} catch (InvalidArgumentException $e) {
    $erreur = $e->getMessage();
}
verifier(str_contains($erreur, 'Solde insuffisant'), 'retrait au-dela du solde refuse');
egal(5075 - $cape['price'], (int) $d->un('SELECT coins FROM portefeuilles WHERE uuid = ?', [ALICE])['coins'], 'solde intact apres refus');

/* ---------------------------------------------------------------- */
/* Presence                                                          */
/* ---------------------------------------------------------------- */

[, $c] = appel($r, 'POST', '/v1/presence-token', [], $A);
$pt = $c['token'] ?? '';
verifier(str_starts_with($pt, 'pt1.'), 'jeton de presence');
[$st] = appel($r, 'POST', '/check-license', [], bearer($pt));
egal(401, $st, 'un jeton de presence n est pas une identite');
[$st] = appel($r, 'POST', '/v1/presence', ['version' => '1.21'], []);
egal(401, $st, 'presence sans jeton');
[$st] = appel($r, 'POST', '/v1/presence', ['version' => '1.21', 'server' => 'Play.Exemple.fr:25565',
    'cos' => [$cape['id'], $autreCape['id'], 'faux']], ['X-EverGreen-Presence' => $pt]);
egal(200, $st, 'annonce');
[, $c, $brut] = appel($r, 'POST', '/v1/check', ['uuids' => [ALICE, BOB, 'pas-un-uuid']]);
egal([1, [ALICE], [$cape['id']]], [$c['count'] ?? null, $c['users'] ?? null, $c['cosmetics'][ALICE] ?? null],
    'presence vue, seules les pieces possedees');
egal('play.exemple.fr', $d->un('SELECT server FROM presences WHERE uuid = ?', [ALICE])['server'], 'serveur normalise');
appel($r, 'POST', '/v1/presence', ['version' => '1.21'], ['X-EverGreen-Presence' => $pt]);
egal('play.exemple.fr', $d->un('SELECT server FROM presences WHERE uuid = ?', [ALICE])['server'], 'une annonce sans serveur garde le serveur connu');
[, $c] = appel($r, 'POST', '/v1/check', ['uuids' => [ALICE]]);
egal([$cape['id']], $c['cosmetics'][ALICE] ?? null, 'le renouvellement du launcher (sans cos) n efface pas les cosmetiques du jeu');
appel($r, 'POST', '/v1/presence', ['version' => '1.21', 'cos' => []], ['X-EverGreen-Presence' => $pt]);
[, $c] = appel($r, 'POST', '/v1/check', ['uuids' => [ALICE]]);
egal(null, $c['cosmetics'][ALICE] ?? null, 'une annonce qui declare cos vide les retire vraiment');
appel($r, 'POST', '/v1/presence', ['version' => '1.21', 'cos' => [$cape['id']]], ['X-EverGreen-Presence' => $pt]);
[, $c] = appel($r, 'GET', '/v1/en-ligne');
egal(1, $c['enLigne'] ?? null, 'en ligne');
appel($r, 'DELETE', '/v1/presence', '', ['X-EverGreen-Presence' => $pt]);
[, $c, $brut] = appel($r, 'POST', '/v1/check', ['uuids' => [ALICE]]);
egal(0, $c['count'] ?? null, 'depart');
verifier(str_contains($brut, '"cosmetics":{}'), 'cosmetics reste un objet JSON meme vide');

/* ---------------------------------------------------------------- */
/* Amis                                                              */
/* ---------------------------------------------------------------- */

$B = bearer('jeton-bob');
[$st, $c] = appel($r, 'POST', '/friends/request', ['target_pseudo' => 'Alice'], $A);
egal([400, 'soi_meme'], [$st, $c['error'] ?? null], 'pas d ami avec soi-meme');
[$st, $c] = appel($r, 'POST', '/friends/request', ['target_pseudo' => 'Inconnu'], $A);
egal(404, $st, 'pseudo introuvable');
[$st, $c] = appel($r, 'POST', '/friends/request', ['target_pseudo' => 'Bob_2'], $A);
egal([200, 'pending'], [$st, $c['friendship']['status'] ?? null], 'demande par pseudo (Mojang)');
$idAmitie = $c['friendship']['id'] ?? '';
[$st, $c] = appel($r, 'POST', '/friends/request', ['target_pseudo' => 'Bob_2', 'target_uuid' => BOB], $A);
egal([409, 'demande_en_attente'], [$st, $c['error'] ?? null], 'demande en double');
[$st] = appel($r, 'POST', '/friends/respond', ['friendship_id' => $idAmitie, 'action' => 'accept'], $A);
egal(403, $st, 'seul le destinataire repond');
[, $c] = appel($r, 'POST', '/friends/list', [], $B);
egal([1, 'Alice', ALICE], [count($c['incoming'] ?? []), $c['incoming'][0]['other_pseudo'] ?? null, $c['incoming'][0]['other_uuid'] ?? null], 'demande recue');
[$st, $c] = appel($r, 'POST', '/friends/respond', ['friendship_id' => $idAmitie, 'action' => 'accept'], $B);
egal([200, 'accepted'], [$st, $c['status'] ?? null], 'acceptee');
[, $c] = appel($r, 'POST', '/friends/list', [], $A);
egal(['Bob_2'], array_column($c['friends'] ?? [], 'other_pseudo'), 'amis');
/* Presence a trois etats (refonte du 08/12/2026), vue par les amis seulement. */
verifier(array_key_exists('presence', $c['friends'][0] ?? []) && $c['friends'][0]['presence'] === null, 'ami hors ligne : presence nulle');
[, $c] = appel($r, 'POST', '/v1/presence-token', [], $B);
$ptB = $c['token'] ?? '';
appel($r, 'POST', '/v1/presence', ['state' => 'launcher', 'version' => '1.8.9', 'server' => 'mc.exemple.fr'], ['X-EverGreen-Presence' => $ptB]);
[, $c] = appel($r, 'POST', '/friends/list', [], $A);
egal(['launcher', '', ''], [$c['friends'][0]['presence']['state'] ?? null, $c['friends'][0]['presence']['version'] ?? null, $c['friends'][0]['presence']['server'] ?? null],
    'launcher ouvert : En ligne, sans version ni serveur');
[, $c] = appel($r, 'POST', '/v1/check', ['uuids' => [BOB]]);
egal(0, $c['count'] ?? null, 'un launcher ouvert ne porte pas de badge en jeu');
$debutJeu = $horloge;
appel($r, 'POST', '/v1/presence', ['version' => '1.8.9', 'server' => 'mc.exemple.fr'], ['X-EverGreen-Presence' => $ptB]);
$horloge += 60000;
appel($r, 'POST', '/v1/presence', ['version' => '1.8.9'], ['X-EverGreen-Presence' => $ptB]);
[, $c] = appel($r, 'POST', '/friends/list', [], $A);
egal(['jeu', '1.8.9', 'mc.exemple.fr', $debutJeu],
    [$c['friends'][0]['presence']['state'] ?? null, $c['friends'][0]['presence']['version'] ?? null,
     $c['friends'][0]['presence']['server'] ?? null, $c['friends'][0]['presence']['since'] ?? null],
    'en jeu : version, serveur garde, debut de partie conserve');
[, $c] = appel($r, 'POST', '/friends/list', [], $B);
verifier(($c['friends'][0]['presence'] ?? null) === null, 'Alice, partie de Bob mise a part, reste hors ligne');
$horloge += 60000;
appel($r, 'POST', '/v1/presence', ['state' => 'launcher'], ['X-EverGreen-Presence' => $ptB]);
[, $c] = appel($r, 'POST', '/friends/list', [], $A);
egal(['launcher', '', $horloge], [$c['friends'][0]['presence']['state'] ?? null, $c['friends'][0]['presence']['server'] ?? null, $c['friends'][0]['presence']['since'] ?? null],
    'retour au launcher : le serveur de la partie est oublie');
appel($r, 'DELETE', '/v1/presence', '', ['X-EverGreen-Presence' => $ptB]);
[, $c] = appel($r, 'POST', '/friends/list', [], $A);
verifier(array_key_exists('presence', $c['friends'][0] ?? []) && $c['friends'][0]['presence'] === null, 'launcher ferme : Hors ligne');

/* Base installee avant la refonte : les colonnes s'ajoutent seules. */
$vieille = new Depot(new PDO('sqlite::memory:'));
$vieille->executer("CREATE TABLE presences (uuid VARCHAR(36) NOT NULL PRIMARY KEY, name VARCHAR(32) NOT NULL DEFAULT '', version VARCHAR(24) NOT NULL DEFAULT '', server VARCHAR(255) NOT NULL DEFAULT '', cos TEXT NULL, seen BIGINT NOT NULL, expire BIGINT NOT NULL)");
$vieille->executer('CREATE TABLE reglages (cle VARCHAR(64) NOT NULL PRIMARY KEY, valeur TEXT NULL)');
$vieille->mettreANiveau();
$cols = array_column($vieille->tous('PRAGMA table_info(presences)'), 'name');
verifier(in_array('etat', $cols, true) && in_array('depuis', $cols, true), 'mise a niveau : etat et depuis ajoutes');
egal('10', $vieille->reglage('schema'), 'niveau de schema note (derniere migration : 10)');
(new Depot($vieille->pdo()))->mettreANiveau();
[$st] = appel($r, 'POST', '/friends/remove', ['friendship_id' => $idAmitie], $A);
egal(200, $st, 'retrait');
[$st] = appel($r, 'POST', '/friends/remove', ['friendship_id' => '../ApiKey'], $A);
egal(400, $st, 'identifiant hostile refuse');
/* Revue du 07/12/2026 (S4) : le bloque ne leve pas le blocage en « retirant ». */
[, $c] = appel($r, 'POST', '/friends/request', ['target_pseudo' => 'Bob_2', 'target_uuid' => BOB], $A);
$idBloc = $c['friendship']['id'] ?? '';
[$st] = appel($r, 'POST', '/friends/respond', ['friendship_id' => $idBloc, 'action' => 'block'], $B);
egal(200, $st, 'blocage pose par le destinataire');
[$st, $c] = appel($r, 'POST', '/friends/remove', ['friendship_id' => $idBloc], $A);
egal([403, 'non_autorise'], [$st, $c['error'] ?? null], 'le bloque ne peut pas lever le blocage');
[$st, $c] = appel($r, 'POST', '/friends/request', ['target_pseudo' => 'Bob_2', 'target_uuid' => BOB], $A);
egal([403, 'bloque'], [$st, $c['error'] ?? null], 'le blocage tient toujours');
[$st] = appel($r, 'POST', '/friends/remove', ['friendship_id' => $idBloc], $B);
egal(200, $st, 'celui qui a bloque leve le blocage');

/* Attaque du 07/12/2026 : demandes d'ami sans limite vers des UUID inventes. */
$envoyees = 0;
for ($i = 0; $i < Relais::AMIS_DEMANDES_MAX + 5; $i++) {
    [$st, $c] = appel($r, 'POST', '/friends/request',
        ['target_pseudo' => 'Fantome'.$i, 'target_uuid' => sprintf('%08x-0000-4000-8000-%012x', $i + 1, $i + 1)], $A);
    $envoyees += $st === 200 ? 1 : 0;
}
egal([Relais::AMIS_DEMANDES_MAX, 429, 'trop_de_demandes_en_attente'], [$envoyees, $st, $c['error'] ?? null],
    'les demandes sortantes en attente sont plafonnees');
/* Les demandes RECUES ne comptent pas : un spammeur ne bloque pas sa victime. */
[$st] = appel($r, 'POST', '/friends/request', ['target_pseudo' => 'Alice', 'target_uuid' => ALICE], $B);
egal(200, $st, 'la victime des demandes recues peut toujours en envoyer');
$d->executer('DELETE FROM amities WHERE requester_id = ? OR addressee_id = ?', [ALICE, ALICE]);
for ($i = 0; $i < Relais::AMIS_MAX; $i++) {
    $d->inserer('amities', ['requester_id' => ALICE, 'requester_pseudo' => 'Alice',
        'addressee_id' => sprintf('%08x-1111-4000-8000-%012x', $i + 1, $i + 1), 'addressee_pseudo' => 'Ami'.$i,
        'status' => 'accepted', 'cree_le' => Regles::iso($horloge)]);
}
[$st, $c] = appel($r, 'POST', '/friends/request', ['target_pseudo' => 'Bob_2', 'target_uuid' => BOB], $A);
egal([409, 'liste_amis_pleine'], [$st, $c['error'] ?? null], 'la liste d amis est plafonnee');
$d->executer('DELETE FROM amities WHERE requester_id = ? OR addressee_id = ?', [ALICE, ALICE]);

/* ---------------------------------------------------------------- */
/* Acces serveur, version, diagnostic, ecretage                      */
/* ---------------------------------------------------------------- */

[$st] = appel($r, 'POST', '/v1/access', ['uuid' => ALICE], ['X-EverGreen-Server-Key' => '']);
egal(401, $st, 'acces ferme sans cle configuree');
$d->poserReglage('cle_serveur', 'cle-de-test');
[$st] = appel($r, 'POST', '/v1/access', ['uuid' => ALICE], ['X-EverGreen-Server-Key' => 'mauvaise']);
egal(401, $st, 'mauvaise cle');
[$st, $c] = appel($r, 'POST', '/v1/access', ['uuid' => ALICE, 'nonce' => 'abc'], ['X-EverGreen-Server-Key' => 'cle-de-test']);
egal([200, true, false], [$st, $c['licensed'] ?? null, $c['banned'] ?? null], 'verdict unitaire');
egal(hash_hmac('sha256', 'v1|abc|'.ALICE.'|1|0|'.$c['emis_a'], 'cle-de-test'), $c['sig'] ?? null, 'signature du verdict');
$g->ajouterParPseudo('Bob_2');
$g->bannir(BOB, 'test');
[, $c] = appel($r, 'POST', '/v1/access', ['uuids' => [ALICE, BOB, 'x'], 'nonce' => 'n'], ['X-EverGreen-Server-Key' => 'cle-de-test']);
egal([true, true], [$c['results'][ALICE]['licensed'] ?? null, $c['results'][BOB]['banned'] ?? null], 'verdicts groupes');

[, $c] = appel($r, 'GET', '/v1/version');
verifier(array_key_exists('version', $c) && $c['version'] === null, 'aucune version publiee');
$g->publierVersion('1.25.0', '1.24.0', 'https://oryven-client.com/telecharger', 'Nouveau relais');
[, $c] = appel($r, 'GET', '/v1/version');
egal(['1.25.0', '1.24.0'], [$c['version'] ?? null, $c['minimum'] ?? null], 'version publiee');
$erreur = '';
try {
    $g->publierVersion('1.26.0', '', 'http://exemple.fr/x.exe', '');
} catch (InvalidArgumentException $e) {
    $erreur = $e->getMessage();
}
verifier(str_contains($erreur, 'https://'), 'lien non https refuse');

[$st] = appel($r, 'POST', '/v1/diagnostic', [], $A);
egal(403, $st, 'un refus retire le droit d administration');
$g->reglerLicence(ALICE, ['statut' => 'acceptee', 'actif' => true, 'admin' => true]);
[$st, $c] = appel($r, 'POST', '/v1/diagnostic', [], $A);
egal([200, true], [$st, $c['ok'] ?? null], 'diagnostic pour un admin');
[$st] = appel($r, 'POST', '/v1/diagnostic', [], $B);
egal(403, $st, 'diagnostic refuse a un joueur');

for ($i = 0; $i < 20; $i++) {
    appel($r, 'POST', '/v1/defi', [], [], '9.9.9.9');
}
[$st] = appel($r, 'POST', '/v1/defi', [], [], '9.9.9.9');
egal(429, $st, 'ecretage des routes de preuve');
verifier(! str_contains(json_encode($d->tous('SELECT * FROM debits')), '9.9.9.9'), 'l adresse IP n est pas stockee en clair');

/* ---------------------------------------------------------------- */
/* Panneau                                                           */
/* ---------------------------------------------------------------- */

$liste = $g->lister('bannis');
egal([1, BOB], [$liste['total'], $liste['lignes'][0]['uuid'] ?? null], 'filtre bannis');
egal(1, $g->lister('tous', 'ali')['total'], 'recherche par pseudo');
egal(0, $g->lister('tous', '%')['total'], 'le % de la recherche est litteral');
/* Revue du 07/12/2026 (S5) : « actifs » exclut une licence expiree. */
$actifsAvant = $g->lister('actifs')['total'];
verifier($actifsAvant >= 1, 'Alice figure parmi les actifs');
$licAlice = $d->un('SELECT * FROM licences WHERE uuid = ?', [ALICE]);
$g->reglerLicence(ALICE, array_merge($licAlice, ['date_expiration' => '2020-01-01']));
egal([$actifsAvant - 1, $actifsAvant - 1], [$g->lister('actifs')['total'], $g->compteurs()['actifs']], 'filtre actifs : licence expiree exclue');
$g->reglerLicence(ALICE, array_merge($licAlice, ['date_expiration' => gmdate('Y-m-d', intdiv($horloge, 1000))]));
egal($actifsAvant, $g->lister('actifs')['total'], 'filtre actifs : valable jusqu au soir du dernier jour');
$g->reglerLicence(ALICE, array_merge($licAlice, ['date_expiration' => (string) ($licAlice['date_expiration'] ?? '')]));
$f = $g->fiche(ALICE);
egal(['active', 1], [$f['etat'] ?? null, count($f['cosmetiques'] ?? [])], 'fiche joueur');
$g->donnerCosmetique(ALICE, $autreCape['id'], 'cadeau');
$g->retirerCosmetique(ALICE, $cape['id'], 'remboursement');
[, $c] = appel($r, 'POST', '/shop/owned', [], $A);
egal([$autreCape['id']], $c['owned'] ?? null, 'cosmetiques donnes et retires depuis le panneau');
verifier(count($g->journal()) >= 10, 'journal des actions');
egal('Askyrd', $g->journal(1)[0]['admin'] ?? null, 'l auteur est trace');

/* Effacement RGPD */
$reste = function (string $u) use ($d): array {
    $n = [];
    foreach (['joueurs', 'licences', 'portefeuilles', 'transactions', 'cosmetiques', 'connexions', 'presences', 'identites'] as $t) {
        $n[$t] = (int) $d->un("SELECT COUNT(*) AS n FROM $t WHERE uuid = ?", [$u])['n'];
    }
    $n['amities'] = (int) $d->un('SELECT COUNT(*) AS n FROM amities WHERE requester_id = ? OR addressee_id = ?', [$u, $u])['n'];

    return array_filter($n);
};
verifier(count($reste(ALICE)) >= 4, 'avant effacement, Alice a des donnees partout ('.implode(', ', array_keys($reste(ALICE))).')');
$export = $g->exporter(ALICE);
egal([ALICE, true, true], [$export['joueur']['uuid'] ?? null, count($export['cosmetiques']) > 0, count($export['mouvements_ory_coins']) > 0],
    'l export contient le joueur, ses cosmetiques et ses mouvements');
verifier(! str_contains(json_encode($export), 'codes') && ! array_key_exists('identites', $export), 'l export ne livre rien d interne');
egal('export', $g->journal(1)[0]['action'] ?? null, 'l export est trace');
egal(false, $g->effacer(ALICE, 'demande par e-mail'), 'joueur non banni : rien n est conserve');
egal([], $reste(ALICE), 'plus aucune ligne au nom d Alice');
egal(null, $g->fiche(ALICE), 'sa fiche a disparu');
egal(0, (int) $d->un("SELECT COUNT(*) AS n FROM actions_admin WHERE cible_uuid = ? AND cible_pseudo <> ''", [ALICE])['n'],
    'le journal ne garde plus son pseudo');
egal('effacement', $g->journal(1)[0]['action'] ?? null, 'l effacement est trace');

egal(true, $g->effacer(BOB, 'demande'), 'joueur banni : la trace du ban est conservee');
egal(['joueurs' => 1], $reste(BOB), 'seule la ligne du joueur reste');
$b = $d->un('SELECT * FROM joueurs WHERE uuid = ?', [BOB]);
egal([1, 'test', ''], [(int) $b['banni'], $b['motif_ban'], $b['pseudo']], 'ban, motif conserves, pseudo efface');
[, $c] = appel($r, 'POST', '/v1/access', ['uuid' => BOB, 'nonce' => 'z'], ['X-EverGreen-Server-Key' => 'cle-de-test']);
egal(true, $c['banned'] ?? null, 'il reste banni apres effacement');

/* Durees de conservation appliquees */
/* Midi : une heure plus tard reste le meme jour, quelle que soit l horloge du test. */
$tp = intdiv($horloge, 86400000) * 86400000 + 10 * 86400000 + 43200000;
$vieux = Regles::iso($tp - 4 * 365 * 86400000);
$recent = Regles::iso($tp - 30 * 86400000);
$inactif = '11111111-2222-4333-8444-555555555555';
$actif = '66666666-7777-4888-9999-000000000000';
$d->inserer('joueurs', ['uuid' => $inactif, 'pseudo' => 'Dormeur', 'premiere_vue' => $vieux, 'derniere_vue' => $vieux, 'tentatives' => 3, 'banni' => 0]);
$d->inserer('portefeuilles', ['uuid' => $inactif, 'pseudo' => 'Dormeur', 'coins' => 50, 'playtime_ms' => 0, 'codes' => '[]']);
$d->inserer('joueurs', ['uuid' => $actif, 'pseudo' => 'Eveille', 'premiere_vue' => $vieux, 'derniere_vue' => $recent, 'tentatives' => 9, 'banni' => 0]);
$d->inserer('connexions', ['uuid' => $actif, 'pseudo' => 'Eveille', 'horodatage' => $vieux, 'resultat' => 'autorise']);
$d->inserer('connexions', ['uuid' => $actif, 'pseudo' => 'Eveille', 'horodatage' => $recent, 'resultat' => 'autorise']);
egal(1, $r->purgerConservation($tp), 'un compte inactif depuis plus de 3 ans est efface');
egal([], $reste($inactif), 'plus rien au nom du compte inactif');
egal(['joueurs' => 1, 'connexions' => 1], $reste($actif), 'le compte actif reste, son journal de plus de 12 mois part');
egal(['joueurs' => 1], $reste(BOB), 'le compte banni n est jamais purge');
egal('purge automatique', $g->journal(1)[0]['admin'] ?? null, 'la purge est tracee');
$d->inserer('joueurs', ['uuid' => $inactif, 'pseudo' => 'Dormeur', 'premiere_vue' => $vieux, 'derniere_vue' => $vieux, 'tentatives' => 1, 'banni' => 0]);
egal(0, $r->purgerConservation($tp + 3600000), 'une seule purge par jour');

array_map('unlink', glob($dossier.'/*'));
rmdir($dossier);

echo "$passes verifications, $echecs echec(s)\n";
exit($echecs === 0 ? 0 : 1);
