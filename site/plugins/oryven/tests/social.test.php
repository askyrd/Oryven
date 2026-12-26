<?php

/**
 * Tests du chat prive et des groupes (Noyau/Social.php), hors Laravel, sur
 * SQLite en memoire.
 *
 *     php site/plugins/oryven/tests/social.test.php
 *
 * PHP n'est pas installe sur la machine de developpement : tests/social.test.js
 * verifie le meme contrat par lecture du source. Ce fichier-ci rejoue les
 * scenarios pour de vrai des que PHP est disponible.
 */

use Azuriom\Plugin\Oryven\Noyau\Banque;
use Azuriom\Plugin\Oryven\Noyau\Depot;
use Azuriom\Plugin\Oryven\Noyau\Gestion;
use Azuriom\Plugin\Oryven\Noyau\Social;

spl_autoload_register(function ($classe) {
    $prefixe = 'Azuriom\\Plugin\\Oryven\\';
    if (str_starts_with($classe, $prefixe)) {
        require __DIR__.'/../src/'.str_replace('\\', '/', substr($classe, strlen($prefixe))).'.php';
    }
});

$echecs = 0;
$passes = 0;
function egal(mixed $attendu, mixed $vu, string $nom): void
{
    global $echecs, $passes;
    if ($attendu === $vu) {
        $passes++;
    } else {
        $echecs++;
        fwrite(STDERR, 'ECHEC : '.$nom.' (attendu '.json_encode($attendu).', vu '.json_encode($vu).")\n");
    }
}

$horloge = 1_800_000_000_000;
$d = new Depot(new PDO('sqlite::memory:'));
$d->installerSchema();
$d->installerSchema();
$banque = new Banque($d, function () { global $horloge; return $horloge; }, fn () => ['statut' => 404, 'corps' => '']);
$s = new Social($d, function () { global $horloge; return $horloge; }, $banque);

function uuid(int $n): string
{
    $h = str_pad(dechex($n), 12, '0', STR_PAD_LEFT);

    return '00000000-0000-4000-8000-'.$h;
}
function id(int $n): array
{
    return ['uuid' => uuid($n), 'name' => 'J'.$n];
}
function amis(Depot $d, int $a, int $b, string $statut = 'accepted'): void
{
    $d->inserer('amities', ['requester_id' => uuid($a), 'requester_pseudo' => 'J'.$a, 'addressee_id' => uuid($b),
        'addressee_pseudo' => 'J'.$b, 'status' => $statut, 'cree_le' => '2026-12-15T00:00:00Z']);
}
function palier(Depot $d, int $n, string $tier): void
{
    global $horloge;
    $d->executer('DELETE FROM accounts WHERE uuid = ?', [uuid($n)]);
    $d->inserer('accounts', ['uuid' => uuid($n), 'tier' => $tier, 'tier_expires_at' => $tier === 'basic' ? null : $horloge + 86400000,
        'balance_savings' => 0, 'savings_last_interest_at' => $horloge, 'opened_at' => $horloge]);
}

/* --- Chat ---------------------------------------------------------- */
amis($d, 1, 2);
amis($d, 1, 3, 'pending');
[$st] = $s->envoyer(id(1), ['to_uuid' => uuid(3), 'text' => 'salut']);
egal(403, $st, 'pas de message a une demande en attente');
[$st] = $s->envoyer(id(1), ['to_uuid' => uuid(2), 'text' => str_repeat('a', 501)]);
egal(400, $st, '501 caracteres refuses');
[$st] = $s->envoyer(id(1), ['to_uuid' => uuid(2), 'text' => "  \u{202E}  "]);
egal(400, $st, 'texte vide apres nettoyage refuse');
[$st, $c] = $s->envoyer(id(1), ['to_uuid' => uuid(2), 'text' => str_repeat('é', 500)]);
egal(200, $st, '500 caracteres acceptes (multi-octets)');
[$st, $c] = $s->envoyer(id(1), ['to_uuid' => uuid(2), 'text' => 'coucou']);
$premier = (int) $c['message']['id'];
[, $c] = $s->nonLus(id(2));
egal(2, $c['total'], 'deux non lus pour J2');
[, $c] = $s->fil(id(3), ['with_uuid' => uuid(1)]);
egal(false, $c['ok'], 'un non-ami ne lit pas le fil');
[, $c] = $s->fil(id(2), ['with_uuid' => uuid(1)]);
egal(2, count($c['messages']), 'J2 lit le fil');
[, $c] = $s->nonLus(id(2));
egal(0, $c['total'], 'lus apres lecture');
[, $c] = $s->fil(id(2), ['with_uuid' => uuid(1), 'after_id' => (string) $premier]);
egal(0, count($c['messages']), 'releve : rien de neuf apres le dernier');
for ($i = 0; $i < 18; $i++) {
    $s->envoyer(id(1), ['to_uuid' => uuid(2), 'text' => 'm'.$i]);
}
[$st] = $s->envoyer(id(1), ['to_uuid' => uuid(2), 'text' => 'de trop']);
egal(429, $st, '21e message de la minute refuse');

/* --- Groupes : plafond du createur ------------------------------- */
for ($n = 10; $n <= 70; $n++) {
    amis($d, 10, $n + 1);
}
[$st, $c] = $s->creer(id(10), ['name' => 'Les Bleus', 'icon' => 'pas_une_icone']);
egal(400, $st, 'icone hors du jeu refusee');
[$st, $c] = $s->creer(id(10), ['name' => 'Les Bleus', 'icon' => 'epee']);
egal(200, $st, 'creation');
$gid = $c['group']['id'];
egal(10, $c['group']['max'], 'createur Basic : 10');

$inviter = function (int $depuis, int $jusqua) use ($s, $gid) {
    $dernier = null;
    for ($n = $depuis; $n <= $jusqua; $n++) {
        [$st, $c] = $s->inviter(id(10), ['group_id' => $gid, 'target_uuid' => uuid($n)]);
        $dernier = [$st, $c];
        if ($st !== 200) {
            return [$n, $dernier];
        }
        $s->repondre(id($n), ['invitation_id' => $c['invitation_id'], 'action' => 'accept']);
    }

    return [null, $dernier];
};
[$bloque] = $inviter(11, 30);
egal(20, $bloque, 'Basic : le 10e membre (createur compris) est le dernier');

palier($d, 10, 'black');
[, $c] = $s->lister(id(10));
egal(50, $c['groups'][0]['max'], 'createur passe Black : 50');
/* Le joueur 20 reste Basic : c'est le palier du CREATEUR qui compte. */
[$bloque] = $inviter(20, 70);
egal(60, $bloque, 'Black : 50 membres, les Basic qui rejoignent comptent dans 50');

palier($d, 10, 'basic');
[$st, $c] = $s->inviter(id(10), ['group_id' => $gid, 'target_uuid' => uuid(65)]);
egal('groupe_plein', $c['error'] ?? null, 'redescendu Basic : plus aucun ajout');
[, $c] = $s->lister(id(10));
egal(50, count($c['groups'][0]['members']), 'mais personne n\'est retire');

/* Acceptation : plafond relu au moment de rejoindre. */
$d->executer('DELETE FROM groupe_membres WHERE groupe_id = ? AND uuid = ?', [(int) $gid, uuid(59)]);
palier($d, 10, 'black');
[, $c] = $s->inviter(id(10), ['group_id' => $gid, 'target_uuid' => uuid(59)]);
$iid = $c['invitation_id'];
palier($d, 10, 'basic');
[$st, $c] = $s->repondre(id(59), ['invitation_id' => $iid, 'action' => 'accept']);
egal('groupe_plein', $c['error'] ?? null, 'acceptation refusee si le createur est redescendu entre-temps');

/* Gestion : reservee au createur. */
[$st] = $s->gerer(id(11), ['group_id' => $gid, 'action' => 'kick', 'target_uuid' => uuid(12)]);
egal(403, $st, 'un membre n\'expulse pas');
[$st] = $s->gerer(id(10), ['group_id' => $gid, 'action' => 'kick', 'target_uuid' => uuid(12)]);
egal(200, $st, 'le createur expulse');
[$st, $c] = $s->gerer(id(10), ['group_id' => $gid, 'action' => 'rename', 'name' => 'Les Rouges', 'icon' => 'flamme']);
egal(['Les Rouges', 'flamme'], [$c['group']['name'] ?? null, $c['group']['icon'] ?? null], 'renommer et changer l\'icone');
[$st, $c] = $s->quitter(id(11), ['group_id' => $gid]);
egal(true, $c['left'] ?? null, 'un membre quitte');
[$st, $c] = $s->quitter(id(10), ['group_id' => $gid]);
egal(true, $c['dissolved'] ?? null, 'le createur qui part dissout');
egal(0, (int) $d->un('SELECT COUNT(*) AS n FROM groupe_membres')['n'], 'plus aucun membre apres dissolution');

/* Mise a niveau d'une base au niveau 7. */
$v = new Depot(new PDO('sqlite::memory:'));
$v->installerSchema();
$v->executer('DROP TABLE messages');
$v->poserReglage('schema', '7');
$v->mettreANiveau();
egal('10', $v->reglage('schema'), 'niveau 7 -> 10');
egal(0, (int) $v->un('SELECT COUNT(*) AS n FROM messages')['n'], 'table messages creee');

/* « § » (code de couleur du jeu) et espaces de largeur nulle : retires, pas de fausse alerte ni de texte invisible. */
[$st, $c] = $s->envoyer(id(2), ['to_uuid' => uuid(1), 'text' => "\u{00A7}cALERTE\u{200B} \u{00A7}4banni"]);
egal([200, 'cALERTE 4banni'], [$st, $c['message']['text'] ?? null], 'le code « § » et les espaces de largeur nulle sont retires');

/* Effacement RGPD : la bourse et les modules partent aussi, les actions reviennent au pool. */
$e = new Depot(new PDO('sqlite::memory:'));
$e->installerSchema();
$actif = fn (string $s, int $prop, int $reserve) => $e->inserer('invest_actifs', ['symbole' => $s, 'nom' => $s, 'owner_uuid' => uuid($prop),
    'actions_total' => 1000, 'reserve_actions' => $reserve, 'reserve_oc' => 1000, 'suspendu' => 0, 'cree_le' => 1]);
$autre = $actif('AAA', 21, 900);
$tenu = $actif('BBB', 20, 950);
$actif('CCC', 20, 1000);
$e->inserer('invest_positions', ['uuid' => uuid(20), 'actif_id' => $autre, 'actions' => 100, 'cout_total' => 100]);
$e->inserer('invest_positions', ['uuid' => uuid(21), 'actif_id' => $tenu, 'actions' => 50, 'cout_total' => 50]);
$e->inserer('account_modules', ['uuid' => uuid(20), 'module' => 'trader', 'expires_at' => 9, 'auto_renew' => 0, 'debut_ms' => 1, 'periode_ms' => 8]);
Gestion::effacerDonnees($e, uuid(20), false);
egal(1000, (int) $e->un('SELECT reserve_actions FROM invest_actifs WHERE id = ?', [$autre])['reserve_actions'], 'effacement : ses actions reviennent au pool');
egal('efface', $e->un('SELECT owner_uuid FROM invest_actifs WHERE id = ?', [$tenu])['owner_uuid'], 'effacement : un actif detenu par un autre survit, sans proprietaire');
egal(null, $e->un("SELECT id FROM invest_actifs WHERE symbole = 'CCC'"), 'effacement : un actif sans detenteur disparait');
egal(1, (int) $e->un('SELECT COUNT(*) AS n FROM invest_positions')['n'], 'effacement : la position de l\'autre joueur reste');
egal(0, (int) $e->un('SELECT COUNT(*) AS n FROM account_modules')['n'], 'effacement : modules supprimes');

echo $passes.' verifications, '.$echecs." echec(s)\n";
exit($echecs === 0 ? 0 : 1);
