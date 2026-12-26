<?php

namespace Azuriom\Plugin\Oryven\Noyau;

use DateTimeImmutable;
use DateTimeZone;

/**
 * DGFO, la Direction Generale des Fonds Oryven : consultation des comptes,
 * retraits vers le compte central, gels, retraits de cosmetiques.
 *
 * Regles tenues ici, jamais par le launcher :
 * - chaque route verifie sa permission (table dgfo_permissions, remplie depuis
 *   le panneau du site seulement) ;
 * - l'agent est celui que la session prouve, jamais un champ de la demande ;
 * - limites, plafond et soldes se lisent sous verrou, dans la transaction ;
 * - une operation porte UN UUID, le meme dans le grand livre du joueur, le
 *   compte DGFO, le journal d'audit et l'avis envoye au joueur ;
 * - dgfo_operations ne se modifie ni ne s'efface : aucune route ne le permet.
 */
final class Dgfo
{
    public const PERMISSIONS = [
        'DGFO_VIEW', 'DGFO_TRANSACTIONS', 'DGFO_FREEZE', 'DGFO_WITHDRAW', 'DGFO_COSMETICS', 'DGFO_INVEST', 'DGFO_ADMIN',
    ];

    /** action => permissions qui l'ouvrent (une seule suffit ; DGFO_ADMIN ouvre tout). */
    private const DROITS = [
        'etat' => self::PERMISSIONS,
        'recherche' => ['DGFO_VIEW'],
        'joueur' => ['DGFO_VIEW'],
        'historique' => ['DGFO_VIEW'],
        'compte' => ['DGFO_VIEW'],
        'journal' => self::PERMISSIONS,
        'achats' => ['DGFO_TRANSACTIONS'],
        'abonnements' => ['DGFO_TRANSACTIONS'],
        'virements' => ['DGFO_TRANSACTIONS'],
        'cosmetiques' => ['DGFO_COSMETICS'],
        'investissements' => ['DGFO_VIEW', 'DGFO_INVEST'],
        'retirer' => ['DGFO_WITHDRAW'],
        'geler' => ['DGFO_FREEZE'],
        'degeler' => ['DGFO_FREEZE'],
        'cosmetique-retirer' => ['DGFO_COSMETICS'],
    ];

    /** Rubriques de la chronologie => types du grand livre. */
    private const RUBRIQUES = [
        'banque' => ['ouverture', 'epargne_depot', 'epargne_retrait', 'interets', 'temps_de_jeu', 'code_promo',
            'ajustement_admin', 'bonus_plus', 'dgfo_retrait'],
        'achats' => ['achat_boutique'],
        'virements' => ['transfert_envoye', 'transfert_recu'],
        'cosmetiques' => ['achat_boutique', 'cosmetique_envoye', 'cosmetique_recu'],
        'investissements' => ['invest_achat', 'invest_vente', 'invest_commission'],
        'abonnements' => ['abonnement', 'module', 'oryven_plus', 'remboursement', 'abonnement_fin'],
    ];

    private const ACHATS = ['achat_boutique', 'abonnement', 'module', 'oryven_plus'];

    private const PAGE = 50;

    private const HEURE = 3600000;

    private array $c;

    /** @var callable(): int */
    private $horloge;

    public function __construct(private Depot $d, callable $horloge, private Banque $banque, private Catalogue $catalogue, ?array $config = null)
    {
        $this->horloge = $horloge;
        $this->c = $config ?? require __DIR__.'/../../config/dgfo.php';
    }

    private function maintenant(): int
    {
        return ($this->horloge)();
    }

    /* ------------------------------------------------------------------ */
    /* Schema                                                              */
    /* ------------------------------------------------------------------ */

    public static function tables(bool $mysql): array
    {
        $id = $mysql
            ? 'id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY'
            : 'id INTEGER PRIMARY KEY AUTOINCREMENT';

        return [
            'dgfo_permissions' => [[
                'uuid VARCHAR(36) NOT NULL',
                'permission VARCHAR(24) NOT NULL',
                "accorde_par VARCHAR(64) NOT NULL DEFAULT ''",
                'accorde_le BIGINT NOT NULL',
                'PRIMARY KEY (uuid, permission)',
            ], []],
            /* Le compte central : une seule ligne, verrouillee par chaque operation. */
            'dgfo_compte' => [[
                'id INTEGER NOT NULL PRIMARY KEY',
                'solde BIGINT NOT NULL DEFAULT 0',
            ], []],
            /* Journal d'audit, en ajout seul. */
            'dgfo_operations' => [[
                $id,
                'uid VARCHAR(36) NOT NULL UNIQUE',
                'type VARCHAR(16) NOT NULL',
                "agent_uuid VARCHAR(36) NOT NULL DEFAULT ''",
                "agent_pseudo VARCHAR(64) NOT NULL DEFAULT ''",
                "cible_uuid VARCHAR(36) NOT NULL DEFAULT ''",
                "cible_pseudo VARCHAR(32) NOT NULL DEFAULT ''",
                'montant BIGINT NOT NULL DEFAULT 0',
                "objet VARCHAR(64) NOT NULL DEFAULT ''",
                "objet_uid VARCHAR(36) NOT NULL DEFAULT ''",
                "detail VARCHAR(255) NOT NULL DEFAULT ''",
                "motif VARCHAR(255) NOT NULL DEFAULT ''",
                'solde_avant BIGINT NULL',
                'solde_apres BIGINT NULL',
                'dgfo_avant BIGINT NULL',
                'dgfo_apres BIGINT NULL',
                'cree_le BIGINT NOT NULL',
                'idempotency_key VARCHAR(120) NULL UNIQUE',
            ], ['agent_uuid', 'cible_uuid', 'cree_le']],
            /* Avis a montrer au joueur ; meme UUID que l'operation. */
            'dgfo_avis' => [[
                $id,
                'uid VARCHAR(36) NOT NULL',
                'uuid VARCHAR(36) NOT NULL',
                'type VARCHAR(16) NOT NULL',
                'texte VARCHAR(255) NOT NULL',
                'cree_le BIGINT NOT NULL',
                'lu TINYINT NOT NULL DEFAULT 0',
            ], ['uuid']],
            /* Actifs retires de la bourse : leur fiche reste consultable. */
            'invest_actifs_archives' => [[
                $id,
                'actif_id BIGINT NOT NULL',
                "uid VARCHAR(36) NOT NULL DEFAULT ''",
                'symbole VARCHAR(12) NOT NULL',
                "nom VARCHAR(48) NOT NULL DEFAULT ''",
                "description VARCHAR(255) NOT NULL DEFAULT ''",
                "owner_uuid VARCHAR(36) NOT NULL DEFAULT ''",
                'actions_total BIGINT NOT NULL',
                'prix_final BIGINT NOT NULL',
                'cree_le BIGINT NOT NULL',
                'supprime_le BIGINT NOT NULL',
            ], ['owner_uuid', 'uid']],
        ];
    }

    /* ------------------------------------------------------------------ */
    /* Permissions                                                         */
    /* ------------------------------------------------------------------ */

    /** Permissions telles que rangees en base. */
    public static function permissionsBrutes(Depot $d, string $uuid): array
    {
        $p = array_column($d->tous('SELECT permission FROM dgfo_permissions WHERE uuid = ?', [$uuid]), 'permission');

        return array_values(array_intersect(self::PERMISSIONS, $p));
    }

    /** Permissions effectives : DGFO_ADMIN les donne toutes. */
    public function permissionsDe(string $uuid): array
    {
        $p = self::permissionsBrutes($this->d, $uuid);

        return in_array('DGFO_ADMIN', $p, true) ? self::PERMISSIONS : $p;
    }

    /** Appelee par le panneau du site seulement (Gestion::reglerDgfo), dans sa transaction. */
    public static function accorder(Depot $d, array $joueur, array $permissions, string $par, string $motif, int $t): void
    {
        /* Sans DGFO_VIEW un agent ne pourrait ouvrir aucune fiche. */
        if ($permissions !== [] && ! in_array('DGFO_VIEW', $permissions, true)) {
            $permissions[] = 'DGFO_VIEW';
        }
        $d->executer('DELETE FROM dgfo_permissions WHERE uuid = ?', [$joueur['uuid']]);
        foreach ($permissions as $p) {
            $d->inserer('dgfo_permissions', ['uuid' => $joueur['uuid'], 'permission' => $p, 'accorde_par' => $par, 'accorde_le' => $t]);
        }
        self::consigner($d, ['type' => 'permissions', 'agent_pseudo' => $par, 'cible_uuid' => $joueur['uuid'], 'cible_pseudo' => $joueur['pseudo'],
            'detail' => $permissions ? implode(', ', $permissions) : 'aucune', 'motif' => $motif, 'cree_le' => $t]);
    }

    /** Ecrit une ligne d'audit et rend son UUID. */
    public static function consigner(Depot $d, array $op): string
    {
        $op['uid'] ??= Depot::uuid();
        foreach (['detail' => 255, 'motif' => 255, 'objet' => 64, 'agent_pseudo' => 64, 'cible_pseudo' => 32] as $k => $max) {
            if (isset($op[$k])) {
                $op[$k] = mb_substr((string) $op[$k], 0, $max);
            }
        }
        $d->inserer('dgfo_operations', $op);

        return $op['uid'];
    }

    /* ------------------------------------------------------------------ */
    /* Avis au joueur                                                      */
    /* ------------------------------------------------------------------ */

    public static function aviser(Depot $d, string $uuid, string $uid, string $type, string $texte, int $t): void
    {
        $d->inserer('dgfo_avis', ['uid' => $uid, 'uuid' => $uuid, 'type' => $type, 'texte' => mb_substr($texte, 0, 255), 'cree_le' => $t]);
    }

    public function avisNonLus(string $uuid): array
    {
        return array_map(fn ($a) => ['uid' => (string) $a['uid'], 'type' => (string) $a['type'], 'texte' => (string) $a['texte'], 'quand' => (int) $a['cree_le']],
            $this->d->tous('SELECT uid, type, texte, cree_le FROM dgfo_avis WHERE uuid = ? AND lu = 0 ORDER BY id LIMIT 10', [$uuid]));
    }

    /** Le launcher a montre ces avis. Un joueur ne peut marquer que les siens. */
    public function avisLus(string $uuid, mixed $uids): void
    {
        if (! is_array($uids)) {
            return;
        }
        foreach (array_slice($uids, 0, 10) as $u) {
            if (Regles::estUuid($u)) {
                $this->d->executer('UPDATE dgfo_avis SET lu = 1 WHERE uuid = ? AND uid = ?', [$uuid, strtolower($u)]);
            }
        }
    }

    /** Effacement RGPD : les noms disparaissent, la trace comptable reste. */
    public static function effacer(Depot $d, string $uuid): void
    {
        $d->executer('DELETE FROM dgfo_permissions WHERE uuid = ?', [$uuid]);
        $d->executer('DELETE FROM dgfo_avis WHERE uuid = ?', [$uuid]);
        $d->executer("UPDATE dgfo_operations SET cible_pseudo = '' WHERE cible_uuid = ?", [$uuid]);
        $d->executer("UPDATE dgfo_operations SET agent_pseudo = '' WHERE agent_uuid = ?", [$uuid]);
    }

    /* ------------------------------------------------------------------ */
    /* Entree unique des routes /dgfo/                                     */
    /* ------------------------------------------------------------------ */

    public function traiter(string $action, array $agent, array $b): array
    {
        $perms = $this->permissionsDe($agent['uuid']);
        if (! isset(self::DROITS[$action]) || array_intersect(self::DROITS[$action], $perms) === []) {
            return self::refus(403, 'permission_refusee');
        }
        if ($action === 'etat') {
            return $this->etat($agent, $perms);
        }
        if ($action === 'recherche') {
            return $this->recherche($b);
        }
        if ($action === 'compte') {
            return $this->compteCentral($b);
        }
        if ($action === 'journal') {
            return $this->journal($agent, $perms, $b);
        }

        $j = $this->joueurDe(Regles::uuidCanonique($b['joueur'] ?? ''));
        if ($j === null) {
            return self::refus(404, 'joueur_inconnu');
        }

        return match ($action) {
            'joueur' => $this->fiche($j),
            'historique' => $this->historique($j, $b),
            'achats' => $this->achats($j, $b),
            'abonnements' => $this->abonnements($j),
            'virements' => $this->virements($j, $b),
            'cosmetiques' => $this->cosmetiques($j),
            'investissements' => $this->investissements($j, in_array('DGFO_INVEST', $perms, true)),
            'retirer' => $this->retirer($agent, $j, $b),
            'geler' => $this->gel($agent, $j, $b, true),
            'degeler' => $this->gel($agent, $j, $b, false),
            'cosmetique-retirer' => $this->retirerCosmetique($agent, $j, $b),
        };
    }

    private static function refus(int $statut, string $code, array $plus = []): array
    {
        return [$statut, ['ok' => false, 'error' => $code] + $plus];
    }

    private static function nombre(int $n): string
    {
        return number_format($n, 0, '.', ',');
    }

    private static function decalage(array $b): int
    {
        $p = $b['page'] ?? 0;

        return is_int($p) && $p > 0 && $p < 10000 ? $p * self::PAGE : 0;
    }

    /** LIMIT d'une page, avec une ligne de plus pour savoir s'il y a une suite. */
    private static function limite(array $b): string
    {
        return ' LIMIT '.(self::PAGE + 1).' OFFSET '.self::decalage($b);
    }

    /** @return array{0: array, 1: bool} la page et « il y a une suite » */
    private static function page(array $lignes): array
    {
        return [array_slice($lignes, 0, self::PAGE), count($lignes) > self::PAGE];
    }

    private static function marques(array $l): string
    {
        return implode(',', array_fill(0, count($l), '?'));
    }

    private function somme(string $sql, array $p): int
    {
        return (int) ($this->d->un($sql, $p)['n'] ?? 0);
    }

    /** Joueur connu du launcher ou de la banque ; null sinon. */
    private function joueurDe(string $uuid): ?array
    {
        if ($uuid === '') {
            return null;
        }
        $j = $this->d->un('SELECT * FROM joueurs WHERE uuid = ?', [$uuid]);
        $w = $this->d->un('SELECT pseudo, coins FROM portefeuilles WHERE uuid = ?', [$uuid]);
        if ($j === null && $w === null) {
            return null;
        }

        return ['uuid' => $uuid, 'pseudo' => (string) (($j['pseudo'] ?? '') ?: ($w['pseudo'] ?? '')), 'joueur' => $j, 'portefeuille' => $w !== null];
    }

    /** uuid => pseudo, pour nommer les autres joueurs d'une liste. */
    private function pseudos(array $uuids): array
    {
        $uuids = array_values(array_unique(array_filter($uuids, fn ($u) => is_string($u) && $u !== '')));
        if ($uuids === []) {
            return [];
        }
        $noms = [];
        foreach (['portefeuilles', 'joueurs'] as $table) {
            foreach ($this->d->tous('SELECT uuid, pseudo FROM '.$table.' WHERE uuid IN ('.self::marques($uuids).')', $uuids) as $l) {
                if ((string) $l['pseudo'] !== '') {
                    $noms[$l['uuid']] = (string) $l['pseudo'];
                }
            }
        }

        return $noms;
    }

    private function nomPiece(string $id): string
    {
        return (string) ($this->catalogue->piece($id)['name'] ?? $id);
    }

    /* ------------------------------------------------------------------ */
    /* Compte central et limites                                           */
    /* ------------------------------------------------------------------ */

    private function solde(bool $verrou = false): int
    {
        return (int) ($this->d->un('SELECT solde FROM dgfo_compte WHERE id = 1'.($verrou ? $this->d->pourMaj() : ''))['solde'] ?? 0);
    }

    /** Minuit, heure de Paris : « retraits du jour ». */
    private static function debutDuJour(int $t): int
    {
        $j = (new DateTimeImmutable('@'.intdiv($t, 1000)))->setTimezone(new DateTimeZone('Europe/Paris'))->setTime(0, 0);

        return $j->getTimestamp() * 1000;
    }

    private function resumeCompte(): array
    {
        $t = $this->maintenant();
        $solde = $this->solde();
        $plafond = (int) $this->c['plafond'];
        $sur = fn (int $depuis) => $this->d->un(
            "SELECT COUNT(*) AS n, COALESCE(SUM(montant), 0) AS total FROM dgfo_operations WHERE type = 'retrait' AND cree_le >= ?", [$depuis]);
        $tout = $sur(0);
        $jour = $sur(self::debutDuJour($t));
        $recent = $sur($t - 72 * self::HEURE);

        return [
            'solde' => $solde, 'plafond' => $plafond, 'disponible' => max(0, $plafond - $solde),
            'total_recu' => (int) $tout['total'], 'retraits' => (int) $tout['n'],
            'jour' => ['nombre' => (int) $jour['n'], 'total' => (int) $jour['total']],
            'h72' => ['nombre' => (int) $recent['n'], 'total' => (int) $recent['total']],
        ];
    }

    /** Ce qu'un agent a deja utilise, et quand sa plus ancienne operation cesse de compter. */
    private function limites(string $agent): array
    {
        $t = $this->maintenant();
        $duree = (int) $this->c['agent_heures'] * self::HEURE;
        $r = $this->d->un("SELECT COALESCE(SUM(montant), 0) AS n, MIN(cree_le) AS premier FROM dgfo_operations WHERE agent_uuid = ? AND type = 'retrait' AND cree_le > ?",
            [$agent, $t - $duree]);
        $dureeC = (int) $this->c['cosmetiques_heures'] * self::HEURE;
        $c = $this->d->un("SELECT COUNT(*) AS n, MIN(cree_le) AS premier FROM dgfo_operations WHERE agent_uuid = ? AND type = 'cosmetique' AND cree_le > ?",
            [$agent, $t - $dureeC]);
        $vue = fn (array $l, int $max, int $d) => [
            'utilise' => (int) $l['n'], 'max' => $max, 'reste' => max(0, $max - (int) $l['n']),
            'prochaine' => $l['premier'] === null ? null : (int) $l['premier'] + $d,
        ];

        return [
            'retrait' => $vue($r, (int) $this->c['agent_max'], $duree),
            'cosmetiques' => $vue($c, (int) $this->c['cosmetiques_max'], $dureeC),
            'maintenant' => $t,
        ];
    }

    private static function vueOperation(array $o): array
    {
        $n = fn ($v) => $v === null ? null : (int) $v;

        return [
            'uid' => (string) $o['uid'], 'type' => (string) $o['type'],
            'agent' => (string) $o['agent_pseudo'], 'agent_uuid' => (string) $o['agent_uuid'],
            'joueur' => (string) $o['cible_pseudo'], 'joueur_uuid' => (string) $o['cible_uuid'],
            'montant' => (int) $o['montant'], 'objet' => (string) $o['objet'], 'objet_uid' => (string) $o['objet_uid'],
            'detail' => (string) $o['detail'], 'motif' => (string) $o['motif'],
            'solde_avant' => $n($o['solde_avant']), 'solde_apres' => $n($o['solde_apres']),
            'dgfo_avant' => $n($o['dgfo_avant']), 'dgfo_apres' => $n($o['dgfo_apres']), 'quand' => (int) $o['cree_le'],
        ];
    }

    private function etat(array $agent, array $perms): array
    {
        $r = ['ok' => true, 'permissions' => $perms, 'limites' => $this->limites($agent['uuid'])];
        if (in_array('DGFO_VIEW', $perms, true)) {
            $r['compte'] = $this->resumeCompte();
            $r['dernieres'] = array_map([self::class, 'vueOperation'],
                $this->d->tous("SELECT * FROM dgfo_operations WHERE type = 'retrait' ORDER BY id DESC LIMIT 8"));
        }

        return [200, $r];
    }

    private function compteCentral(array $b): array
    {
        [$l, $suite] = self::page($this->d->tous("SELECT * FROM dgfo_operations WHERE type = 'retrait' ORDER BY id DESC".self::limite($b)));

        return [200, ['ok' => true, 'compte' => $this->resumeCompte(), 'operations' => array_map([self::class, 'vueOperation'], $l), 'suite' => $suite]];
    }

    /** Un agent lit ses propres actions ; DGFO_ADMIN lit celles de tous. */
    private function journal(array $agent, array $perms, array $b): array
    {
        $tous = in_array('DGFO_ADMIN', $perms, true);
        [$l, $suite] = self::page($this->d->tous('SELECT * FROM dgfo_operations'.($tous ? '' : ' WHERE agent_uuid = ?').' ORDER BY id DESC'.self::limite($b),
            $tous ? [] : [$agent['uuid']]));

        return [200, ['ok' => true, 'tous' => $tous, 'operations' => array_map([self::class, 'vueOperation'], $l), 'suite' => $suite]];
    }

    /* ------------------------------------------------------------------ */
    /* Operations                                                          */
    /* ------------------------------------------------------------------ */

    private static function motif(array $b): string
    {
        $m = is_string($b['motif'] ?? null) ? $b['motif'] : '';
        $m = trim((string) preg_replace('/[\x00-\x1F\x7F]+/u', ' ', $m));

        return mb_strlen($m) < 3 ? '' : mb_substr($m, 0, 200);
    }

    /** L'operation deja faite avec cette cle, s'il y en a une. */
    private function rejouee(string $cle): ?array
    {
        $o = $this->d->un('SELECT * FROM dgfo_operations WHERE idempotency_key = ?', [$cle]);

        return $o === null ? null : [200, ['ok' => true, 'replayed' => true, 'operation' => self::vueOperation($o)]];
    }

    /**
     * Debut commun des operations : verrou du compte central d'abord (il
     * met les agents en file, limites comprises), portefeuille ensuite.
     */
    private function commencer(array $j): int
    {
        $solde = $this->solde(true);
        $this->banque->verrouiller([$j['uuid'] => $j['pseudo']]);

        return $solde;
    }

    private function terminer(array $agent, string $uid): array
    {
        return [200, ['ok' => true, 'operation' => self::vueOperation($this->d->un('SELECT * FROM dgfo_operations WHERE uid = ?', [$uid])),
            'limites' => $this->limites($agent['uuid'])]];
    }

    private function retirer(array $agent, array $j, array $b): array
    {
        $montant = $b['montant'] ?? null;
        if (! is_int($montant) || $montant <= 0) {
            return self::refus(400, 'montant_invalide');
        }
        $motif = self::motif($b);
        if ($motif === '') {
            return self::refus(400, 'motif_requis');
        }
        $cle = Banque::cle($agent['uuid'], $b['idempotency_key'] ?? null);
        if ($cle === null) {
            return self::refus(400, 'cle_idempotence_invalide');
        }
        if (! $j['portefeuille']) {
            return self::refus(404, 'compte_inexistant');
        }

        return $this->d->transaction(function () use ($agent, $j, $montant, $motif, $cle) {
            $avantDgfo = $this->commencer($j);
            if ($fait = $this->rejouee($cle)) {
                return $fait;
            }
            $avant = $this->banque->courant($j['uuid']);
            if ($avant < $montant) {
                return self::refus(409, 'solde_insuffisant', ['solde' => $avant]);
            }
            $lim = $this->limites($agent['uuid'])['retrait'];
            if ($montant > $lim['reste']) {
                return self::refus(409, 'limite_agent', ['limite' => $lim]);
            }
            if ($avantDgfo + $montant > (int) $this->c['plafond']) {
                return self::refus(409, 'plafond_dgfo', ['disponible' => max(0, (int) $this->c['plafond'] - $avantDgfo)]);
            }

            $t = $this->maintenant();
            $uid = Depot::uuid();
            $apres = $avant - $montant;
            $this->d->executer('UPDATE portefeuilles SET coins = ? WHERE uuid = ?', [$apres, $j['uuid']]);
            $this->d->executer('UPDATE dgfo_compte SET solde = ? WHERE id = 1', [$avantDgfo + $montant]);
            Banque::journaliserCourant($this->d, $j['uuid'], $avant, $apres, 'dgfo_retrait', 'DGFO', $t, $uid);
            Relais::ecrireMouvement($this->d, $j['uuid'], $j['pseudo'], -$montant, 'dgfo', 'operation administrative', 'DGFO', $t, $uid);
            self::consigner($this->d, [
                'uid' => $uid, 'type' => 'retrait', 'agent_uuid' => $agent['uuid'], 'agent_pseudo' => $agent['name'],
                'cible_uuid' => $j['uuid'], 'cible_pseudo' => $j['pseudo'], 'montant' => $montant, 'motif' => $motif,
                'solde_avant' => $avant, 'solde_apres' => $apres, 'dgfo_avant' => $avantDgfo, 'dgfo_apres' => $avantDgfo + $montant,
                'cree_le' => $t, 'idempotency_key' => $cle,
            ]);
            self::aviser($this->d, $j['uuid'], $uid, 'retrait', self::nombre($montant).' Ory Coins ont été retirés de votre compte.', $t);

            return $this->terminer($agent, $uid);
        });
    }

    private function gel(array $agent, array $j, array $b, bool $geler): array
    {
        $motif = self::motif($b);
        if ($motif === '') {
            return self::refus(400, 'motif_requis');
        }
        $cle = Banque::cle($agent['uuid'], $b['idempotency_key'] ?? null);
        if ($cle === null) {
            return self::refus(400, 'cle_idempotence_invalide');
        }
        /* Un agent gele ne leve pas son propre gel. */
        if (! $geler && $j['uuid'] === $agent['uuid'] && ! in_array('DGFO_ADMIN', $this->permissionsDe($agent['uuid']), true)) {
            return self::refus(403, 'propre_compte');
        }
        if (! $j['portefeuille']) {
            return self::refus(404, 'compte_inexistant');
        }

        return $this->d->transaction(function () use ($agent, $j, $motif, $cle, $geler) {
            $this->commencer($j);
            if ($fait = $this->rejouee($cle)) {
                return $fait;
            }
            if ($this->banque->estGele($j['uuid']) === $geler) {
                return self::refus(409, $geler ? 'deja_gele' : 'pas_gele');
            }
            $t = $this->maintenant();

            return $this->terminer($agent, self::appliquerGel($this->d, $j, $geler, $motif, $t,
                ['agent_uuid' => $agent['uuid'], 'agent_pseudo' => $agent['name'], 'idempotency_key' => $cle]));
        });
    }

    /** Pose ou leve le gel, le consigne et previent le joueur. Sert aussi au panneau du site. */
    public static function appliquerGel(Depot $d, array $j, bool $geler, string $motif, int $t, array $agent): string
    {
        $d->executer('UPDATE accounts SET gele = ?, gel_motif = ?, gel_le = ? WHERE uuid = ?',
            $geler ? [1, mb_substr($motif, 0, 255), $t, $j['uuid']] : [0, '', null, $j['uuid']]);
        $uid = self::consigner($d, $agent + ['type' => $geler ? 'gel' : 'degel', 'cible_uuid' => $j['uuid'], 'cible_pseudo' => $j['pseudo'],
            'motif' => $motif, 'cree_le' => $t]);
        self::aviser($d, $j['uuid'], $uid, $geler ? 'gel' : 'degel',
            $geler ? 'Votre compte bancaire a été temporairement gelé. Raison : '.$motif : 'Votre compte bancaire a été dégelé.', $t);

        return $uid;
    }

    private function retirerCosmetique(array $agent, array $j, array $b): array
    {
        $uidPiece = Regles::uuidCanonique($b['cosmetique'] ?? '');
        $motif = self::motif($b);
        if ($uidPiece === '') {
            return self::refus(400, 'cosmetique_invalide');
        }
        if ($motif === '') {
            return self::refus(400, 'motif_requis');
        }
        $cle = Banque::cle($agent['uuid'], $b['idempotency_key'] ?? null);
        if ($cle === null) {
            return self::refus(400, 'cle_idempotence_invalide');
        }

        return $this->d->transaction(function () use ($agent, $j, $uidPiece, $motif, $cle) {
            $this->commencer($j);
            if ($fait = $this->rejouee($cle)) {
                return $fait;
            }
            $p = $this->d->un('SELECT * FROM cosmetiques WHERE uuid = ? AND uid = ?'.$this->d->pourMaj(), [$j['uuid'], $uidPiece]);
            if ($p === null) {
                return self::refus(404, 'cosmetique_absent');
            }
            $lim = $this->limites($agent['uuid'])['cosmetiques'];
            if ($lim['reste'] < 1) {
                return self::refus(409, 'limite_cosmetiques', ['limite' => $lim]);
            }
            $t = $this->maintenant();
            $this->d->executer('DELETE FROM cosmetiques WHERE uuid = ? AND cosmetic_id = ?', [$j['uuid'], $p['cosmetic_id']]);
            $uid = self::consigner($this->d, [
                'type' => 'cosmetique', 'agent_uuid' => $agent['uuid'], 'agent_pseudo' => $agent['name'],
                'cible_uuid' => $j['uuid'], 'cible_pseudo' => $j['pseudo'], 'objet' => $p['cosmetic_id'], 'objet_uid' => $p['uid'],
                'detail' => $this->nomPiece((string) $p['cosmetic_id']).' (origine : '.$p['origine'].')', 'motif' => $motif,
                'cree_le' => $t, 'idempotency_key' => $cle,
            ]);
            self::aviser($this->d, $j['uuid'], $uid, 'cosmetique', 'Le cosmétique '.$this->nomPiece((string) $p['cosmetic_id']).' a été retiré de votre compte.', $t);

            return $this->terminer($agent, $uid);
        });
    }

    /* ------------------------------------------------------------------ */
    /* Recherche                                                           */
    /* ------------------------------------------------------------------ */

    private function recherche(array $b): array
    {
        $q = is_string($b['q'] ?? null) ? trim(mb_substr($b['q'], 0, 80)) : '';
        if ($q === '') {
            return self::refus(400, 'recherche_vide');
        }
        $uuid = Regles::uuidCanonique($q);
        if ($uuid !== '') {
            $r = $this->parUuid($uuid);

            return $r === null ? self::refus(404, 'introuvable') : [200, ['ok' => true, 'resultat' => $r, 'joueurs' => []]];
        }
        /* Le numero a seize chiffres imprime sur la carte. */
        $chiffres = str_replace(' ', '', $q);
        if (preg_match('/^\d{16}$/', $chiffres)) {
            foreach ($this->d->tous('SELECT uuid FROM accounts') as $a) {
                if (self::numeroCarte((string) $a['uuid']) === $chiffres) {
                    return [200, ['ok' => true, 'resultat' => $this->resultat('carte', (string) $a['uuid']), 'joueurs' => []]];
                }
            }

            return self::refus(404, 'introuvable');
        }
        if (! preg_match('/^[A-Za-z0-9_]{2,16}$/', $q)) {
            return self::refus(400, 'recherche_invalide');
        }
        $motif = str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $q).'%';
        $trouves = [];
        foreach (['portefeuilles', 'joueurs'] as $table) {
            foreach ($this->d->tous('SELECT uuid, pseudo FROM '.$table." WHERE pseudo LIKE ? ESCAPE '!' ORDER BY pseudo LIMIT 12", [$motif]) as $l) {
                $trouves[$l['uuid']] = ['uuid' => (string) $l['uuid'], 'pseudo' => (string) $l['pseudo']];
            }
        }
        foreach ($trouves as $l) {
            if (strcasecmp($l['pseudo'], $q) === 0) {
                return [200, ['ok' => true, 'resultat' => $this->resultat('joueur', $l['uuid']), 'joueurs' => []]];
            }
        }

        return $trouves === [] ? self::refus(404, 'introuvable')
            : [200, ['ok' => true, 'resultat' => null, 'joueurs' => array_slice(array_values($trouves), 0, 12)]];
    }

    /** Meme calcul que numeroCarteOryven (renderer/app.js) : UUID modulo 10^16. */
    public static function numeroCarte(string $uuid): string
    {
        $r = 0;
        foreach (str_split(str_replace('-', '', $uuid)) as $h) {
            $r = ($r * 16 + (int) hexdec($h)) % 10000000000000000;
        }

        return str_pad((string) $r, 16, '0', STR_PAD_LEFT);
    }

    private function resultat(string $nature, string $joueur, array $plus = []): array
    {
        $a = $this->d->un('SELECT uid FROM accounts WHERE uuid = ?', [$joueur]);

        return $plus + [
            'nature' => $nature, 'joueur' => ['uuid' => $joueur, 'pseudo' => $this->pseudos([$joueur])[$joueur] ?? ''],
            'operation' => '', 'montant' => null, 'quand' => null, 'produit' => '', 'compte' => (string) ($a['uid'] ?? ''), 'statut' => '', 'agent' => '',
        ];
    }

    /** Retrouve n'importe quel UUID emis par Oryven. */
    private function parUuid(string $u): ?array
    {
        if ($this->joueurDe($u) !== null) {
            return $this->resultat('joueur', $u, ['uid' => $u]);
        }
        foreach ([['joueurs', 'uid', 'joueur'], ['accounts', 'uid', 'compte'], ['accounts', 'carte_uid', 'carte']] as [$table, $col, $nature]) {
            $l = $this->d->un('SELECT uuid FROM '.$table.' WHERE '.$col.' = ?', [$u]);
            if ($l !== null) {
                return $this->resultat($nature, (string) $l['uuid'], ['uid' => $u]);
            }
        }
        if ($o = $this->d->un('SELECT * FROM dgfo_operations WHERE uid = ?', [$u])) {
            return $this->resultat('operation_dgfo', (string) $o['cible_uuid'], ['uid' => $u, 'operation' => (string) $o['type'],
                'montant' => (int) $o['montant'], 'quand' => (int) $o['cree_le'], 'produit' => (string) $o['detail'],
                'statut' => 'executee', 'agent' => (string) $o['agent_pseudo'], 'motif' => (string) $o['motif']]);
        }
        /* Un virement a deux lignes du meme UUID : on montre l'emetteur. */
        if ($l = $this->d->un('SELECT * FROM ledger WHERE uid = ? ORDER BY id LIMIT 1', [$u])) {
            return $this->resultatLedger('transaction', $l, $u);
        }
        if ($c = $this->d->un('SELECT * FROM cosmetiques WHERE uid = ?', [$u])) {
            return $this->resultat('cosmetique', (string) $c['uuid'], ['uid' => $u, 'operation' => (string) $c['origine'],
                'quand' => self::ms((string) $c['acquis_le']), 'produit' => $this->nomPiece((string) $c['cosmetic_id']), 'statut' => 'possede']);
        }
        if ($o = $this->d->un("SELECT * FROM dgfo_operations WHERE objet_uid = ? AND type = 'cosmetique'", [$u])) {
            return $this->resultat('cosmetique', (string) $o['cible_uuid'], ['uid' => $u, 'operation' => 'cosmetique', 'quand' => (int) $o['cree_le'],
                'produit' => $this->nomPiece((string) $o['objet']), 'statut' => 'retire', 'agent' => (string) $o['agent_pseudo']]);
        }
        if ($l = $this->d->un("SELECT * FROM ledger WHERE lien = ? AND type = 'achat_boutique' LIMIT 1", [$u])) {
            return $this->resultatLedger('achat', $l, $u);
        }
        if ($o = $this->d->un('SELECT * FROM invest_ordres WHERE uid = ?', [$u])) {
            return $this->resultat('investissement', (string) $o['uuid'], ['uid' => $u, 'operation' => 'invest_'.$o['sens'], 'montant' => (int) $o['montant'],
                'quand' => (int) $o['cree_le'], 'produit' => $o['actions'].' '.$o['symbole'], 'statut' => (string) $o['statut']]);
        }
        foreach (['invest_actifs' => 'actif', 'invest_actifs_archives' => 'actif supprime'] as $table => $statut) {
            if ($a = $this->d->un('SELECT * FROM '.$table.' WHERE uid = ?', [$u])) {
                $proprio = Regles::estUuid($a['owner_uuid']) ? (string) $a['owner_uuid'] : '';

                return $this->resultat('actif', $proprio, ['uid' => $u, 'operation' => 'actif_cree', 'quand' => (int) $a['cree_le'],
                    'produit' => $a['nom'].' ('.$a['symbole'].')', 'statut' => $statut]);
            }
        }
        if ($m = $this->d->un('SELECT * FROM transactions WHERE uid = ?', [$u])) {
            return $this->resultat($m['type'] === 'purchase' ? 'achat' : 'transaction', (string) $m['uuid'], ['uid' => $u,
                'operation' => (string) $m['type'], 'montant' => (int) $m['montant'], 'quand' => self::ms((string) $m['cree_le']),
                'produit' => (string) $m['description'], 'statut' => 'executee']);
        }

        return null;
    }

    private function resultatLedger(string $nature, array $l, string $u): array
    {
        $noms = $this->pseudos([$l['from_uuid'], $l['to_uuid']]);

        return $this->resultat($nature, (string) $l['account_uuid'], ['uid' => $u, 'operation' => (string) $l['type'],
            'montant' => (int) $l['amount'], 'quand' => (int) $l['created_at'], 'produit' => $this->produit($l), 'statut' => 'executee',
            'de' => $noms[$l['from_uuid']] ?? '', 'vers' => $noms[$l['to_uuid']] ?? '', 'transaction' => (string) $l['uid']]);
    }

    private static function ms(string $iso): ?int
    {
        $s = strtotime($iso);

        return $s === false ? null : $s * 1000;
    }

    /** Ce que la ligne du grand livre designe, en clair. */
    private function produit(array $l): string
    {
        $d = (string) $l['detail'];
        if (in_array($l['type'], ['achat_boutique', 'cosmetique_envoye', 'cosmetique_recu'], true)) {
            return $this->nomPiece($d);
        }

        return $d;
    }

    /* ------------------------------------------------------------------ */
    /* Fiche                                                               */
    /* ------------------------------------------------------------------ */

    /** Une ligne par operation : un depot a l'epargne en ecrit deux, du meme UUID. */
    private const SANS_DOUBLON = " AND NOT (compte = 'epargne' AND type IN ('epargne_depot', 'epargne_retrait'))";

    private function fiche(array $j): array
    {
        $u = $j['uuid'];
        $t = $this->maintenant();
        $a = $this->d->un('SELECT * FROM accounts WHERE uuid = ?', [$u]);
        $tier = $this->banque->tierPour($u);
        $inv = $this->portefeuilleInvest($u);
        $courant = $this->banque->courant($u);
        $epargne = (int) ($a['balance_savings'] ?? 0);
        $parType = [];
        foreach ($this->d->tous('SELECT type, SUM(CASE WHEN amount > 0 THEN amount ELSE 0 END) AS plus,'
            .' SUM(CASE WHEN amount < 0 THEN -amount ELSE 0 END) AS moins, COUNT(*) AS n FROM ledger WHERE account_uuid = ?'.self::SANS_DOUBLON.' GROUP BY type', [$u]) as $l) {
            $parType[$l['type']] = ['plus' => (int) $l['plus'], 'moins' => (int) $l['moins'], 'n' => (int) $l['n']];
        }
        $total = fn (array $types, string $sens) => array_sum(array_map(fn ($x) => $parType[$x][$sens] ?? 0, $types));
        $gains = ['temps_de_jeu', 'code_promo', 'interets', 'bonus_plus', 'invest_commission', 'ajustement_admin'];

        return [200, ['ok' => true,
            'joueur' => [
                'pseudo' => $j['pseudo'], 'uuid' => $u, 'uid' => (string) ($j['joueur']['uid'] ?? ''),
                'banni' => (int) ($j['joueur']['banni'] ?? 0) === 1,
                'cree_le' => self::ms((string) ($j['joueur']['premiere_vue'] ?? '')), 'vu_le' => self::ms((string) ($j['joueur']['derniere_vue'] ?? '')),
                'en_ligne' => $this->d->un('SELECT uuid FROM presences WHERE uuid = ? AND expire > ?', [$u, $t]) !== null,
            ],
            'compte' => $a === null ? null : [
                'uid' => (string) $a['uid'], 'carte_uid' => (string) $a['carte_uid'], 'carte' => self::numeroCarte($u),
                'courant' => $courant, 'epargne' => $epargne, 'plafond' => $this->banque->plafondCourant($u),
                'tier' => $tier, 'tier_nom' => (string) ($this->banque->niveau($tier)['nom'] ?? $tier),
                'gele' => (int) $a['gele'] === 1, 'gel_motif' => (string) $a['gel_motif'],
                'gel_le' => $a['gel_le'] === null ? null : (int) $a['gel_le'], 'ouvert_le' => (int) $a['opened_at'],
                'activite' => $this->somme('SELECT MAX(created_at) AS n FROM ledger WHERE account_uuid = ?', [$u]) ?: null,
            ],
            'courant' => $courant,
            'nombres' => ['transactions' => array_sum(array_column($parType, 'n')), 'achats' => $this->compterAchats($u)],
            'bilan' => [
                'courant' => $courant, 'epargne' => $epargne, 'investissements' => $inv['valeur'],
                'valeur_totale' => $courant + $epargne + $inv['valeur'],
                'gagne' => $total($gains, 'plus') + $inv['gains_realises'],
                'perdu' => $total(['ajustement_admin', 'dgfo_retrait'], 'moins') + $inv['pertes_realisees'],
                'envoye' => $total(['transfert_envoye'], 'moins'), 'recu' => $total(['transfert_recu'], 'plus'),
                'achats' => $total(self::ACHATS, 'moins'), 'rembourse' => $total(['remboursement'], 'plus'),
                'investi' => $inv['cout'], 'latent' => $inv['valeur'] - $inv['cout'],
            ],
        ]];
    }

    /** Achats d'avant la Banque : un mouvement « purchase » sans ligne au grand livre. */
    private const ACHATS_ANCIENS = " FROM transactions m WHERE m.uuid = ? AND m.type = 'purchase' AND m.description LIKE 'achat %'"
        ." AND NOT EXISTS (SELECT 1 FROM ledger l WHERE l.account_uuid = m.uuid AND l.type = 'achat_boutique' AND l.lien = m.uid)";

    private function compterAchats(string $u): int
    {
        return $this->somme('SELECT COUNT(*) AS n FROM ledger WHERE account_uuid = ? AND amount < 0 AND type IN ('.self::marques(self::ACHATS).')', [$u, ...self::ACHATS])
            + $this->somme('SELECT COUNT(*) AS n'.self::ACHATS_ANCIENS, [$u]);
    }

    /* ------------------------------------------------------------------ */
    /* Chronologie                                                         */
    /* ------------------------------------------------------------------ */

    private function historique(array $j, array $b): array
    {
        $u = $j['uuid'];
        $f = is_string($b['filtre'] ?? null) ? $b['filtre'] : 'tout';
        if ($f !== 'tout' && $f !== 'dgfo' && ! isset(self::RUBRIQUES[$f])) {
            return self::refus(400, 'filtre_invalide');
        }
        $sql = [];
        $p = [];
        if ($f !== 'dgfo') {
            /* « Tout » montre un retrait DGFO une fois, par sa ligne d'audit. */
            $sql[] = "SELECT 'ledger' AS source, id, uid, created_at AS quand, type, amount AS montant, balance_after AS apres, 0 AS quantite,"
                ." detail, from_uuid AS de, to_uuid AS vers, lien, '' AS agent, '' AS motif FROM ledger WHERE account_uuid = ?".self::SANS_DOUBLON
                .($f === 'tout' ? " AND type <> 'dgfo_retrait'" : ' AND type IN ('.self::marques(self::RUBRIQUES[$f]).')');
            $p = [$u, ...($f === 'tout' ? [] : self::RUBRIQUES[$f])];
        }
        if ($f === 'tout' || $f === 'investissements') {
            $sql[] = "SELECT 'don' AS source, id, uid, cree_le AS quand, 'invest_don' AS type, 0 AS montant, NULL AS apres, actions AS quantite,"
                ." symbole AS detail, '' AS de, '' AS vers, '' AS lien, '' AS agent, '' AS motif FROM invest_ordres WHERE uuid = ? AND sens = 'don'";
            $p[] = $u;
        }
        if ($f === 'tout' || $f === 'dgfo' || $f === 'cosmetiques') {
            $sql[] = "SELECT 'dgfo' AS source, id, uid, cree_le AS quand, type, -montant AS montant, solde_apres AS apres, 0 AS quantite,"
                .' detail, \'\' AS de, \'\' AS vers, objet_uid AS lien, agent_pseudo AS agent, motif FROM dgfo_operations WHERE cible_uuid = ?'
                .($f === 'cosmetiques' ? " AND type = 'cosmetique'" : '');
            $p[] = $u;
        }
        [$l, $suite] = self::page($this->d->tous('SELECT * FROM ('.implode(' UNION ALL ', $sql).') h ORDER BY quand DESC, id DESC'.self::limite($b), $p));
        $noms = $this->pseudos([...array_column($l, 'de'), ...array_column($l, 'vers')]);

        return [200, ['ok' => true, 'suite' => $suite, 'lignes' => array_map(fn ($x) => [
            'source' => (string) $x['source'], 'uid' => (string) $x['uid'], 'quand' => (int) $x['quand'], 'type' => (string) $x['type'],
            'montant' => (int) $x['montant'], 'apres' => $x['apres'] === null ? null : (int) $x['apres'], 'quantite' => (int) $x['quantite'],
            'detail' => $this->produit($x), 'de' => $noms[$x['de']] ?? '', 'vers' => $noms[$x['vers']] ?? '',
            'lien' => (string) $x['lien'], 'agent' => (string) $x['agent'], 'motif' => (string) $x['motif'],
        ], $l)]];
    }

    /* ------------------------------------------------------------------ */
    /* Achats, abonnements, virements                                      */
    /* ------------------------------------------------------------------ */

    private function achats(array $j, array $b): array
    {
        $u = $j['uuid'];
        $compte = (string) ($this->d->un('SELECT uid FROM accounts WHERE uuid = ?', [$u])['uid'] ?? '');
        [$l, $suite] = self::page($this->d->tous(
            'SELECT type, uid, lien, detail, amount, created_at FROM ledger WHERE account_uuid = ? AND amount < 0 AND type IN ('.self::marques(self::ACHATS).')'
            .' ORDER BY created_at DESC, id DESC'.self::limite($b), [$u, ...self::ACHATS]));
        $noms = ['achat_boutique' => 'Cosmetique', 'abonnement' => 'Abonnement', 'module' => 'Module', 'oryven_plus' => 'Oryven+'];
        $achats = array_map(fn ($x) => [
            'uid' => (string) ($x['lien'] ?: $x['uid']), 'transaction' => (string) $x['uid'], 'quand' => (int) $x['created_at'], 'montant' => -(int) $x['amount'],
            'produit' => $this->produit($x), 'categorie' => $noms[$x['type']], 'moyen' => 'Ory Coins', 'statut' => 'Paye', 'compte' => $compte,
        ], $l);
        if (! $suite) {
            foreach ($this->d->tous('SELECT m.uid, m.montant, m.description, m.cree_le'.self::ACHATS_ANCIENS.' ORDER BY m.id DESC LIMIT 200', [$u]) as $m) {
                $achats[] = [
                    'uid' => (string) $m['uid'], 'transaction' => (string) $m['uid'], 'quand' => self::ms((string) $m['cree_le']), 'montant' => -(int) $m['montant'],
                    'produit' => $this->nomPiece(substr((string) $m['description'], 6)), 'categorie' => 'Cosmetique', 'moyen' => 'Ory Coins',
                    'statut' => 'Paye', 'compte' => $compte,
                ];
            }
        }

        return [200, ['ok' => true, 'achats' => $achats, 'suite' => $suite]];
    }

    private function abonnements(array $j): array
    {
        $u = $j['uuid'];
        $t = $this->maintenant();
        $a = $this->d->un('SELECT * FROM accounts WHERE uuid = ?', [$u]);
        $cfg = Banque::config();
        $actuels = [];
        if ($a !== null && ($tier = $this->banque->tierPour($u)) !== 'basic') {
            $actuels[] = ['nom' => (string) ($this->banque->niveau($tier)['nom'] ?? $tier), 'niveau' => $tier, 'prix' => (int) $this->banque->niveau($tier)['prix'],
                'debut' => $a['tier_debut_ms'] === null ? null : (int) $a['tier_debut_ms'], 'fin' => (int) $a['tier_expires_at'], 'auto' => (int) $a['auto_renew'] === 1];
        }
        foreach ($this->d->tous('SELECT * FROM account_modules WHERE uuid = ? AND expires_at > ? ORDER BY module', [$u, $t]) as $m) {
            $actuels[] = ['nom' => (string) ($cfg['modules'][$m['module']]['nom'] ?? $m['module']), 'niveau' => 'module',
                'prix' => (int) ($cfg['modules'][$m['module']]['prix_mois'] ?? 0), 'debut' => (int) $m['debut_ms'], 'fin' => (int) $m['expires_at'],
                'auto' => (int) $m['auto_renew'] === 1];
        }
        $histo = [];
        foreach ($this->d->tous("SELECT type, uid, detail, amount, created_at FROM ledger WHERE account_uuid = ? AND type IN ('abonnement', 'module', 'oryven_plus', 'remboursement', 'abonnement_fin')"
            .' ORDER BY created_at DESC, id DESC LIMIT 200', [$u]) as $l) {
            $d = (string) $l['detail'];
            $statut = match (true) {
                $l['type'] === 'remboursement' => 'Rembourse',
                str_contains($d, 'paiement echoue') => 'Paiement echoue',
                str_contains($d, 'expire') => 'Expire',
                str_contains($d, 'annule') => 'Annule',
                str_contains($d, 'renouvele') => 'Renouvele',
                default => 'Paye',
            };
            $histo[] = ['uid' => (string) $l['uid'], 'nom' => trim((string) preg_replace('/ (\d+m|renouvele|expire|annulee?|paiement echoue)$/', '', $d)),
                'mois' => preg_match('/ (\d+)m$/', $d, $m) ? (int) $m[1] : ($statut === 'Renouvele' ? 1 : null),
                'montant' => (int) $l['amount'], 'quand' => (int) $l['created_at'], 'statut' => $statut];
        }

        return [200, ['ok' => true, 'actuels' => $actuels, 'historique' => $histo,
            'compte' => $a === null ? null : ['tier' => $this->banque->tierPour($u)]]];
    }

    private function virements(array $j, array $b): array
    {
        $u = $j['uuid'];
        $recus = ($b['sens'] ?? '') === 'recus';
        $type = $recus ? 'transfert_recu' : 'transfert_envoye';
        $autre = $recus ? 'from_uuid' : 'to_uuid';
        $tot = $this->d->un('SELECT COUNT(*) AS n, COALESCE(SUM(ABS(amount)), 0) AS total FROM ledger WHERE account_uuid = ? AND type = ?', [$u, $type]);
        $par = $this->d->tous('SELECT '.$autre.' AS autre, COUNT(*) AS n, SUM(ABS(amount)) AS total, MAX(created_at) AS dernier FROM ledger'
            .' WHERE account_uuid = ? AND type = ? GROUP BY '.$autre.' ORDER BY total DESC LIMIT 30', [$u, $type]);
        [$l, $suite] = self::page($this->d->tous('SELECT uid, from_uuid, to_uuid, amount, created_at FROM ledger WHERE account_uuid = ? AND type = ?'
            .' ORDER BY id DESC'.self::limite($b), [$u, $type]));
        $noms = $this->pseudos([...array_column($par, 'autre'), ...array_column($l, 'from_uuid'), ...array_column($l, 'to_uuid')]);
        $qui = fn ($x) => ['uuid' => (string) $x, 'pseudo' => $noms[$x] ?? ''];

        return [200, ['ok' => true, 'sens' => $recus ? 'recus' : 'envoyes', 'nombre' => (int) $tot['n'], 'total' => (int) $tot['total'],
            'par_joueur' => array_map(fn ($x) => ['joueur' => $qui($x['autre']), 'nombre' => (int) $x['n'], 'total' => (int) $x['total'], 'dernier' => (int) $x['dernier']], $par),
            'virements' => array_map(fn ($x) => ['uid' => (string) $x['uid'], 'de' => $qui($x['from_uuid']), 'vers' => $qui($x['to_uuid']),
                'montant' => abs((int) $x['amount']), 'quand' => (int) $x['created_at'], 'statut' => 'Execute'], $l),
            'suite' => $suite]];
    }

    /* ------------------------------------------------------------------ */
    /* Cosmetiques                                                         */
    /* ------------------------------------------------------------------ */

    private function cosmetiques(array $j): array
    {
        $u = $j['uuid'];
        $pres = $this->d->un('SELECT cos FROM presences WHERE uuid = ? AND expire > ?', [$u, $this->maintenant()]);
        $portes = $pres === null ? null : json_encode(json_decode((string) $pres['cos'], true) ?: []);
        $prix = fn (string $id) => ($p = $this->catalogue->piece($id)) === null ? null : (int) $p['price'];
        $achats = [];
        $transferts = [];
        foreach ($this->d->tous("SELECT * FROM ledger WHERE account_uuid = ? AND type IN ('achat_boutique', 'cosmetique_envoye', 'cosmetique_recu') ORDER BY id DESC LIMIT 400", [$u]) as $l) {
            if ($l['type'] === 'achat_boutique') {
                $achats[] = ['nom' => $this->nomPiece((string) $l['detail']), 'id' => (string) $l['detail'], 'prix' => -(int) $l['amount'], 'quand' => (int) $l['created_at'],
                    'achat' => (string) $l['lien'], 'transaction' => (string) $l['uid'], 'moyen' => 'Ory Coins'];
            } else {
                $transferts[] = $l;
            }
        }
        foreach ($this->d->tous('SELECT m.uid, m.montant, m.description, m.cree_le'.self::ACHATS_ANCIENS.' ORDER BY m.id DESC LIMIT 200', [$u]) as $m) {
            $id = substr((string) $m['description'], 6);
            $achats[] = ['nom' => $this->nomPiece($id), 'id' => $id, 'prix' => -(int) $m['montant'], 'quand' => self::ms((string) $m['cree_le']),
                'achat' => (string) $m['uid'], 'transaction' => (string) $m['uid'], 'moyen' => 'Ory Coins'];
        }
        $paye = [];
        foreach ($achats as $x) {
            $paye[$x['id']] ??= $x['prix'];
        }
        $noms = $this->pseudos([...array_column($transferts, 'from_uuid'), ...array_column($transferts, 'to_uuid')]);
        $sens = fn (string $type, string $autre) => array_values(array_map(fn ($l) => [
            'nom' => $this->nomPiece((string) $l['detail']), 'uid' => (string) $l['lien'], 'prix' => $prix((string) $l['detail']),
            'joueur' => ['uuid' => (string) $l[$autre], 'pseudo' => $noms[$l[$autre]] ?? ''], 'quand' => (int) $l['created_at'], 'transaction' => (string) $l['uid'],
        ], array_filter($transferts, fn ($l) => $l['type'] === $type)));

        return [200, ['ok' => true,
            'possedes' => array_map(fn ($c) => [
                'uid' => (string) $c['uid'], 'id' => (string) $c['cosmetic_id'], 'nom' => $this->nomPiece((string) $c['cosmetic_id']),
                'type' => (string) ($this->catalogue->piece((string) $c['cosmetic_id'])['slot'] ?? ''), 'acquis_le' => self::ms((string) $c['acquis_le']),
                'origine' => (string) $c['origine'], 'prix' => $c['origine'] === 'achat' ? ($paye[$c['cosmetic_id']] ?? $prix((string) $c['cosmetic_id'])) : $prix((string) $c['cosmetic_id']),
                /* Le serveur ne connait la tenue que des joueurs en ligne : null = inconnu. */
                'equipe' => $portes === null ? null : str_contains($portes, '"'.$c['cosmetic_id'].'"'),
            ], $this->d->tous('SELECT * FROM cosmetiques WHERE uuid = ? ORDER BY acquis_le DESC', [$u])),
            'achats' => $achats, 'envoyes' => $sens('cosmetique_envoye', 'to_uuid'), 'recus' => $sens('cosmetique_recu', 'from_uuid'),
            'retires' => array_map([self::class, 'vueOperation'], $this->d->tous("SELECT * FROM dgfo_operations WHERE cible_uuid = ? AND type = 'cosmetique' ORDER BY id DESC LIMIT 200", [$u])),
        ]];
    }

    /* ------------------------------------------------------------------ */
    /* Investissements                                                     */
    /* ------------------------------------------------------------------ */

    /**
     * Rejoue les ordres du joueur, avec la meme regle de prix de revient
     * qu'Invest : c'est ce qui donne le gain ou la perte de chaque vente.
     */
    private function portefeuilleInvest(string $u): array
    {
        $q = [];
        $cout = [];
        $premier = [];
        $ordres = [];
        $gains = 0;
        $pertes = 0;
        foreach ($this->d->tous('SELECT o.*, l.uid AS transaction_uid FROM invest_ordres o LEFT JOIN ledger l ON l.idempotency_key = o.idempotency_key WHERE o.uuid = ? ORDER BY o.id', [$u]) as $o) {
            $id = (int) $o['actif_id'];
            $n = (int) $o['actions'];
            $q[$id] ??= 0;
            $cout[$id] ??= 0;
            $total = (int) $o['montant'];
            $resultat = null;
            if ($o['sens'] === 'vente') {
                $total -= (int) $o['frais'];
                $reste = max(0, $q[$id] - $n);
                $garde = $q[$id] > 0 ? intdiv($cout[$id] * $reste, $q[$id]) : 0;
                $resultat = $total - ($cout[$id] - $garde);
                $q[$id] = $reste;
                $cout[$id] = $garde;
                $resultat >= 0 ? $gains += $resultat : $pertes -= $resultat;
            } else {
                $total += (int) $o['frais'];
                if ($q[$id] === 0) {
                    $premier[$id] = (int) $o['cree_le'];
                }
                $q[$id] += $n;
                $cout[$id] += $total;
            }
            $ordres[] = ['uid' => (string) $o['uid'], 'transaction' => (string) ($o['transaction_uid'] ?? ''), 'sens' => (string) $o['sens'], 'symbole' => (string) $o['symbole'],
                'actions' => $n, 'prix' => (int) $o['prix_unitaire'], 'total' => $total, 'frais' => (int) $o['frais'], 'resultat' => $resultat,
                'quand' => (int) $o['cree_le'], 'statut' => (string) $o['statut']];
        }
        $positions = [];
        foreach ($this->d->tous('SELECT p.*, a.symbole, a.nom, a.uid, a.reserve_oc, a.reserve_actions, a.suspendu FROM invest_positions p'
            .' JOIN invest_actifs a ON a.id = p.actif_id WHERE p.uuid = ? AND p.actions > 0 ORDER BY a.symbole', [$u]) as $p) {
            $prix = Invest::prix((int) $p['reserve_oc'], (int) $p['reserve_actions']);
            $n = (int) $p['actions'];
            $c = (int) $p['cout_total'];
            $positions[] = ['uid' => (string) $p['uid'], 'symbole' => (string) $p['symbole'], 'nom' => (string) $p['nom'], 'quantite' => $n, 'investi' => $c,
                'prix_achat' => intdiv($c + intdiv($n, 2), $n), 'prix' => $prix, 'valeur' => $prix * $n, 'resultat' => $prix * $n - $c,
                'pour_mille' => $c > 0 ? intdiv(($prix * $n - $c) * 1000, $c) : null, 'depuis' => $premier[(int) $p['actif_id']] ?? null,
                'statut' => (int) $p['suspendu'] === 1 ? 'Suspendu' : 'Ouvert'];
        }

        return ['positions' => $positions, 'ordres' => array_reverse($ordres), 'valeur' => array_sum(array_column($positions, 'valeur')),
            'cout' => array_sum(array_column($positions, 'investi')), 'gains_realises' => $gains, 'pertes_realisees' => $pertes];
    }

    private function investissements(array $j, bool $detail): array
    {
        $u = $j['uuid'];
        $inv = $this->portefeuilleInvest($u);
        $r = ['ok' => true, 'detail' => $detail, 'positions' => $inv['positions'], 'valeur' => $inv['valeur'], 'investi' => $inv['cout'],
            'gains_realises' => $inv['gains_realises'], 'pertes_realisees' => $inv['pertes_realisees']];
        if (! $detail) {
            return [200, $r];
        }
        $r['ordres'] = array_slice($inv['ordres'], 0, 300);
        $r['crees'] = [];
        $ops = fn (int $id) => $this->somme("SELECT COUNT(*) AS n FROM invest_ordres WHERE actif_id = ? AND sens <> 'don'", [$id]);
        foreach ($this->d->tous('SELECT * FROM invest_actifs WHERE owner_uuid = ? ORDER BY id DESC', [$u]) as $a) {
            $prix = Invest::prix((int) $a['reserve_oc'], (int) $a['reserve_actions']);
            $r['crees'][] = ['uid' => (string) $a['uid'], 'symbole' => (string) $a['symbole'], 'nom' => (string) $a['nom'], 'cree_le' => (int) $a['cree_le'],
                'supprime_le' => null, 'investisseurs' => $this->somme('SELECT COUNT(*) AS n FROM invest_positions WHERE actif_id = ? AND actions > 0', [(int) $a['id']]),
                'prix' => $prix, 'valeur' => $prix * ((int) $a['actions_total'] - (int) $a['reserve_actions']), 'operations' => $ops((int) $a['id']),
                'statut' => (int) $a['suspendu'] === 1 ? 'Suspendu' : 'En vente'];
        }
        foreach ($this->d->tous('SELECT * FROM invest_actifs_archives WHERE owner_uuid = ? ORDER BY id DESC', [$u]) as $a) {
            $r['crees'][] = ['uid' => (string) $a['uid'], 'symbole' => (string) $a['symbole'], 'nom' => (string) $a['nom'], 'cree_le' => (int) $a['cree_le'],
                'supprime_le' => (int) $a['supprime_le'], 'investisseurs' => 0, 'prix' => (int) $a['prix_final'], 'valeur' => 0,
                'operations' => $ops((int) $a['actif_id']), 'statut' => 'Supprime'];
        }

        return [200, $r];
    }
}
