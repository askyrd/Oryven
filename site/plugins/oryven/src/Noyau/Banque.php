<?php

namespace Azuriom\Plugin\Oryven\Noyau;

use Throwable;

/**
 * La Banque Oryven : TOUTE la logique d'argent entre joueurs.
 *
 * ------------------------------------------------------------------------
 * Ou vivent les soldes
 * ------------------------------------------------------------------------
 *
 *  - compte courant : `portefeuilles.coins`, la colonne qui portait deja les
 *    Ory Coins de chaque joueur. Pas de copie dans `accounts` : deux colonnes
 *    pour un meme solde finissent toujours par diverger, et aucun coin
 *    existant n'a a etre migre (donc aucun ne peut se perdre) ;
 *  - epargne, niveau, abonnements : table `accounts` ;
 *  - journal immuable : table `ledger`. Jamais de UPDATE ni de DELETE dessus
 *    (sauf l'effacement RGPD d'un compte, obligation legale).
 *
 * A l'ouverture d'un compte, une ligne « ouverture » reprend le solde deja
 * present : la somme des mouvements d'un compte egale donc toujours son
 * solde, ce que les tests verifient apres chaque scenario.
 *
 * ------------------------------------------------------------------------
 * Concurrence
 * ------------------------------------------------------------------------
 *
 * Chaque operation est UNE transaction qui commence par verrouiller les
 * lignes de portefeuille concernees (SELECT ... FOR UPDATE sous MySQL,
 * BEGIN IMMEDIATE sous SQLite), dans l'ordre des UUID pour qu'un transfert
 * A->B et un transfert B->A ne s'attendent pas l'un l'autre. La cle
 * d'idempotence est verifiee APRES le verrou : deux envois simultanes de la
 * meme demande passent l'un apres l'autre, et le second trouve la trace du
 * premier.
 *
 * ------------------------------------------------------------------------
 * Le temps
 * ------------------------------------------------------------------------
 *
 * Pas de tache planifiee : interets, renouvellements et expirations sont
 * calcules a la lecture (`actualiser`), dans la transaction, avec l'horloge
 * du serveur. Rien ne vient de l'horloge du client.
 */
final class Banque
{
    public const JOUR_MS = 86400000;
    public const HEURE_MS = 3600000;

    /** Au-dela, une absence tres longue ne fait que sauter des periodes. */
    private const PERIODES_MAX = 2000;
    private const RENOUVELLEMENTS_MAX = 120;

    private array $c;

    /** @var callable */
    private $horloge;

    /** @var callable */
    private $mojangNom;

    public function __construct(private Depot $d, callable $horloge, callable $mojangNom, ?array $config = null)
    {
        $this->c = $config ?? self::config();
        $this->horloge = $horloge;
        $this->mojangNom = $mojangNom;
    }

    public static function config(): array
    {
        static $c = null;

        return $c ??= require __DIR__.'/../../config/banque.php';
    }

    private function maintenant(): int
    {
        return ($this->horloge)();
    }

    public function niveau(string $tier): array
    {
        return $this->c['niveaux'][$tier] ?? $this->c['niveaux']['basic'];
    }

    /* ------------------------------------------------------------------ */
    /* Engagements (duree + reduction) et prorata                          */
    /* ------------------------------------------------------------------ */

    /** Durees d'engagement admises, en mois. */
    public function moisPossibles(): array
    {
        return $this->c['engagements']['mois_possibles'] ?? [1];
    }

    /** Un mois demande par le client, ramene a une valeur admise (defaut 1). */
    private function moisAdmis(mixed $v): int
    {
        $m = is_int($v) ? $v : (is_string($v) && ctype_digit($v) ? (int) $v : 1);

        return in_array($m, $this->moisPossibles(), true) ? $m : 1;
    }

    /**
     * Prix (coins) et duree (ms) d'un engagement.
     *
     * Un module coute moins cher selon le forfait de l'acheteur
     * (reduc_modules_pct : Gold -2 %, Black -3 %).
     *
     * @param string $quoi  un tier de compte ('gold', 'black') ou un module
     * @param string $tier  forfait de l'acheteur (reduction des modules)
     * @return array{prix:int, duree:int, mois:int}
     */
    private function tarifEngagement(string $quoi, int $mois, string $tier = 'basic'): array
    {
        $jour = (int) $this->c['abonnement_jours'];
        $module = isset($this->c['modules'][$quoi]);
        if ($module) {
            $base = (int) $this->c['modules'][$quoi]['prix_mois'];
            $reduc = (int) ($this->c['engagements']['modules'][$mois] ?? 0);
        } else {
            $base = (int) $this->niveau($quoi)['prix'];
            $reduc = (int) ($this->c['engagements']['comptes'][$mois] ?? 0);
        }
        // Arrondi vers le bas : en faveur du joueur.
        $prix = intdiv($base * $mois * (1000 - $reduc), 1000);
        if ($module) {
            $pct = (int) ($this->c['niveaux'][$tier]['reduc_modules_pct'] ?? 0);
            $prix = intdiv($prix * (100 - max(0, min(100, $pct))), 100);
        }

        return ['prix' => $prix, 'duree' => $mois * $jour * self::JOUR_MS, 'mois' => $mois];
    }

    /** Grille complete des durees pour un tier ou un module, telle que l'UI l'affiche. */
    private function grilleEngagement(string $quoi, string $tier = 'basic'): array
    {
        $out = [];
        foreach ($this->moisPossibles() as $m) {
            $tarif = $this->tarifEngagement($quoi, $m, $tier);
            if (isset($this->c['modules'][$quoi])) {
                $reduc = (int) ($this->c['engagements']['modules'][$m] ?? 0);
            } else {
                $reduc = (int) ($this->c['engagements']['comptes'][$m] ?? 0);
            }
            $out[] = ['mois' => $m, 'prix' => $tarif['prix'], 'reduction_pm' => $reduc];
        }

        return $out;
    }

    /* ------------------------------------------------------------------ */
    /* Modules cumulables (Extra+, BusinessMan, Trader)                     */
    /* ------------------------------------------------------------------ */

    /** Cles de modules declarees dans la config. */
    public function modulesPossibles(): array
    {
        return array_keys($this->c['modules'] ?? []);
    }

    /** Modules ACTIFS (non expires) d'un joueur, lus sans rien ecrire. */
    private function modulesActifs(string $uuid, int $t): array
    {
        $lignes = $this->d->tous('SELECT module FROM account_modules WHERE uuid = ? AND expires_at > ?', [$uuid, $t]);

        return array_column($lignes, 'module');
    }

    /** Un module donne est-il actif pour ce joueur ? (lecture seule) */
    public function moduleActifPour(string $uuid, string $module): bool
    {
        $a = $this->d->un('SELECT expires_at FROM account_modules WHERE uuid = ? AND module = ?', [$uuid, $module]);

        return $a !== null && (int) $a['expires_at'] > $this->maintenant();
    }

    /**
     * Plafonds du niveau APRES application des modules actifs.
     * BusinessMan multiplie les quotas de cosmetiques ; Trader releve
     * l'epargne et la reception. Rien ici ne touche un solde.
     */
    private function limitesEffectives(string $uuid, array $a, int $t): array
    {
        $niv = $this->niveau($this->tierActif($a, $t));
        $actifs = $this->modulesActifs($uuid, $t);
        $m = $this->c['modules'] ?? [];

        if (in_array('business', $actifs, true)) {
            $mult = max(1, (int) ($m['business']['cosmetiques_mult'] ?? 1));
            $niv['cosmetiques_envoi'] = (int) $niv['cosmetiques_envoi'] * $mult;
            $niv['cosmetiques_reception'] = (int) $niv['cosmetiques_reception'] * $mult;
        }
        if (in_array('trader', $actifs, true)) {
            $pe = (int) ($m['trader']['epargne_pct'] ?? 0);
            $pr = (int) ($m['trader']['reception_pct'] ?? 0);
            $niv['epargne_max'] = intdiv((int) $niv['epargne_max'] * (100 + $pe), 100);
            $niv['reception_max'] = intdiv((int) $niv['reception_max'] * (100 + $pr), 100);
        }

        return $niv;
    }

    /** Valeur remboursable restante d'un module (meme modele que le compte). */
    private function remboursementModule(array $ligne, int $t): int
    {
        $exp = (int) $ligne['expires_at'];
        $periode = (int) $ligne['periode_ms'];
        $valeur = (int) $ligne['valeur_remb'];
        if ($exp <= $t || $periode <= 0 || $valeur <= 0) {
            return 0;
        }

        return intdiv($valeur * min($exp - $t, $periode), $periode);
    }

    /** Valeur NETTE remboursable restante d'Oryven+ (prix moins bonus). */
    private function remboursementPlus(array $a, int $t): int
    {
        $exp = $a['oryven_plus_expires_at'] === null ? 0 : (int) $a['oryven_plus_expires_at'];
        $periode = (int) ($a['plus_periode_ms'] ?? 0);
        $valeur = (int) ($a['plus_valeur_remb'] ?? 0);
        if ($exp <= $t || $periode <= 0 || $valeur <= 0) {
            return 0;
        }

        return intdiv($valeur * min($exp - $t, $periode), $periode);
    }

    /** Le compte est-il gele par un administrateur ? */
    public function estGele(string $uuid): bool
    {
        $a = $this->d->un('SELECT gele FROM accounts WHERE uuid = ?', [$uuid]);

        return $a !== null && (int) ($a['gele'] ?? 0) === 1;
    }

    /**
     * Valeur remboursable restante de l'abonnement de COMPTE en cours.
     *
     * Une offre vaut `tier_valeur_remb` a son debut et decroit lineairement
     * jusqu'a zero a l'echeance. On rend la part non encore consommee.
     */
    private function remboursementCompte(array $a, int $t): int
    {
        if ($a['tier'] === 'basic' || $a['tier_expires_at'] === null) {
            return 0;
        }
        $exp = (int) $a['tier_expires_at'];
        $periode = (int) ($a['tier_periode_ms'] ?? 0);
        $valeur = (int) ($a['tier_valeur_remb'] ?? 0);
        if ($exp <= $t || $periode <= 0 || $valeur <= 0) {
            return 0;
        }
        $reste = min($exp - $t, $periode);

        return intdiv($valeur * $reste, $periode);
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
            'accounts' => [[
                'uuid VARCHAR(36) NOT NULL PRIMARY KEY',
                "tier VARCHAR(8) NOT NULL DEFAULT 'basic'",
                'tier_expires_at BIGINT NULL',
                /* Prorata : valeur remboursable de l'offre en cours, son debut
                   et sa duree totale. L'offre vaut `tier_valeur_remb` a
                   `tier_debut_ms` et decroit lineairement sur `tier_periode_ms`. */
                'tier_valeur_remb BIGINT NOT NULL DEFAULT 0',
                'tier_debut_ms BIGINT NULL',
                'tier_periode_ms BIGINT NULL',
                'balance_savings BIGINT NOT NULL DEFAULT 0',
                'savings_last_interest_at BIGINT NOT NULL',
                'oryven_plus_expires_at BIGINT NULL',
                /* Prorata d'Oryven+ pour l'annulation : valeur NETTE (prix moins
                   bonus deja verse) qui decroit lineairement sur la periode. */
                'plus_valeur_remb BIGINT NOT NULL DEFAULT 0',
                'plus_debut_ms BIGINT NULL',
                'plus_periode_ms BIGINT NULL',
                'auto_renew TINYINT NOT NULL DEFAULT 0',
                'plus_auto_renew TINYINT NOT NULL DEFAULT 0',
                /* Compte gele par un administrateur : toute operation refusee. */
                'gele TINYINT NOT NULL DEFAULT 0',
                'opened_at BIGINT NOT NULL',
            ], []],
            /* Modules cumulables (Extra+, BusinessMan, Trader). Une ligne par
               module souscrit ; supprimee quand il expire sans renouvellement.
               Meme modele de prorata que les offres de compte. */
            'account_modules' => [[
                'uuid VARCHAR(36) NOT NULL',
                'module VARCHAR(16) NOT NULL',
                'expires_at BIGINT NOT NULL',
                'auto_renew TINYINT NOT NULL DEFAULT 0',
                'valeur_remb BIGINT NOT NULL DEFAULT 0',
                'debut_ms BIGINT NOT NULL',
                'periode_ms BIGINT NOT NULL',
                'PRIMARY KEY (uuid, module)',
            ], ['uuid']],
            'ledger' => [[
                $id,
                'type VARCHAR(24) NOT NULL',
                'account_uuid VARCHAR(36) NOT NULL',
                "compte VARCHAR(8) NOT NULL DEFAULT 'courant'",
                "from_uuid VARCHAR(36) NOT NULL DEFAULT ''",
                "to_uuid VARCHAR(36) NOT NULL DEFAULT ''",
                'amount BIGINT NOT NULL',
                'balance_after BIGINT NOT NULL',
                "detail VARCHAR(64) NOT NULL DEFAULT ''",
                'created_at BIGINT NOT NULL',
                'idempotency_key VARCHAR(120) NULL UNIQUE',
            ], ['account_uuid', 'created_at']],
        ];
    }

    /* ------------------------------------------------------------------ */
    /* Ouverture, verrous, journal                                         */
    /* ------------------------------------------------------------------ */

    /**
     * Verrouille les portefeuilles (dans l'ordre des UUID) et ouvre les
     * comptes qui ne le sont pas encore. A appeler DANS une transaction.
     *
     * @param array<string,string> $joueurs uuid => pseudo
     */
    public function verrouiller(array $joueurs): void
    {
        $t = $this->maintenant();
        ksort($joueurs);
        foreach ($joueurs as $uuid => $pseudo) {
            Relais::creerPortefeuille($this->d, $uuid, $pseudo, $t);
            $this->d->un('SELECT uuid FROM portefeuilles WHERE uuid = ?'.$this->d->pourMaj(), [$uuid]);
            $this->ouvrir($uuid, $t);
        }
    }

    /** Ouvre le compte : la ligne « ouverture » reprend le solde existant. */
    private function ouvrir(string $uuid, int $t): void
    {
        $ne = $this->d->insererSiAbsent('accounts', [
            'uuid' => $uuid, 'tier' => 'basic', 'balance_savings' => 0,
            'savings_last_interest_at' => $t, 'opened_at' => $t,
        ]);
        if ($ne) {
            $coins = $this->courant($uuid);
            $this->ecrire('ouverture', $uuid, 'courant', $coins, $coins, $t);
        }
    }

    public function courant(string $uuid): int
    {
        return (int) ($this->d->un('SELECT coins FROM portefeuilles WHERE uuid = ?', [$uuid])['coins'] ?? 0);
    }

    public function compte(string $uuid): array
    {
        return $this->d->un('SELECT * FROM accounts WHERE uuid = ?', [$uuid]);
    }

    private function poserCourant(string $uuid, int $coins): void
    {
        $this->d->executer('UPDATE portefeuilles SET coins = ? WHERE uuid = ?', [$coins, $uuid]);
    }

    private function ecrire(string $type, string $uuid, string $compte, int $montant, int $apres, int $t,
        string $de = '', string $vers = '', string $detail = '', ?string $cle = null, ?string $uid = null, string $lien = ''): void
    {
        $this->d->inserer('ledger', [
            'type' => $type, 'account_uuid' => $uuid, 'compte' => $compte,
            'from_uuid' => $de, 'to_uuid' => $vers, 'amount' => $montant, 'balance_after' => $apres,
            'detail' => mb_substr($detail, 0, 64), 'created_at' => $t, 'idempotency_key' => $cle,
            'uid' => $uid ?? Depot::uuid(), 'lien' => $lien,
        ]);
    }

    /**
     * Mouvement du compte courant venu d'ailleurs (boutique, temps de jeu,
     * code, ajustement d'un administrateur). Ouvre le compte au besoin AVANT
     * le changement, pour que la ligne d'ouverture porte l'ancien solde.
     * Le portefeuille doit deja etre verrouille par l'appelant.
     */
    public static function journaliserCourant(Depot $d, string $uuid, int $avant, int $apres, string $type,
        string $detail, int $t, ?string $uid = null, string $lien = ''): void
    {
        if ($d->insererSiAbsent('accounts', [
            'uuid' => $uuid, 'tier' => 'basic', 'balance_savings' => 0,
            'savings_last_interest_at' => $t, 'opened_at' => $t,
        ])) {
            $d->inserer('ledger', [
                'type' => 'ouverture', 'account_uuid' => $uuid, 'compte' => 'courant', 'from_uuid' => '', 'to_uuid' => '',
                'amount' => $avant, 'balance_after' => $avant, 'detail' => '', 'created_at' => $t, 'idempotency_key' => null,
            ]);
        }
        if ($apres !== $avant) {
            $d->inserer('ledger', [
                'type' => $type, 'account_uuid' => $uuid, 'compte' => 'courant', 'from_uuid' => '', 'to_uuid' => '',
                'amount' => $apres - $avant, 'balance_after' => $apres, 'detail' => mb_substr($detail, 0, 64),
                'created_at' => $t, 'idempotency_key' => null, 'uid' => $uid ?? Depot::uuid(), 'lien' => $lien,
            ]);
        }
    }

    /** Cle d'idempotence propre au joueur : celle d'un autre ne peut pas bloquer la sienne. */
    public static function cle(string $uuid, mixed $brut): ?string
    {
        if (! is_string($brut) || ! preg_match('/^[A-Za-z0-9_-]{16,64}$/', $brut)) {
            return null;
        }

        return $uuid.':'.$brut;
    }

    private function dejaFait(string $cle): bool
    {
        return $this->d->un('SELECT id FROM ledger WHERE idempotency_key = ?', [$cle]) !== null;
    }

    /* ------------------------------------------------------------------ */
    /* Etat calcule a la lecture                                           */
    /* ------------------------------------------------------------------ */

    public function plusActif(array $a, int $t): bool
    {
        return $a['oryven_plus_expires_at'] !== null && (int) $a['oryven_plus_expires_at'] > $t;
    }

    /** Oryven+ actif, lu sans rien ecrire (temps de jeu, amis, lancement hors-ligne). */
    public function plusActifPour(string $uuid): bool
    {
        $a = $this->d->un('SELECT oryven_plus_expires_at FROM accounts WHERE uuid = ?', [$uuid]);

        return $a !== null && $this->plusActif($a, $this->maintenant());
    }

    /** Forfait de compte en cours (basic, gold, black), lu sans rien ecrire. Sert au plafond des groupes (Social). */
    public function tierPour(string $uuid): string
    {
        $a = $this->d->un('SELECT tier, tier_expires_at FROM accounts WHERE uuid = ?', [$uuid]);

        return $a === null ? 'basic' : $this->tierActif($a, $this->maintenant());
    }

    /** Plafond du compte courant du joueur, sans rien ecrire. */
    public function plafondCourant(string $uuid): int
    {
        $a = $this->d->un('SELECT tier, tier_expires_at FROM accounts WHERE uuid = ?', [$uuid]);
        $tier = ($a !== null && $a['tier'] !== 'basic' && (int) $a['tier_expires_at'] > $this->maintenant())
            ? $a['tier'] : 'basic';

        return (int) $this->niveau($tier)['courant_max'];
    }

    /**
     * Renouvellements, expirations, interets. Portefeuille deja verrouille.
     * Rend vrai si des interets n'ont pas pu etre generes (comptes pleins).
     */
    public function actualiser(string $uuid): bool
    {
        $t = $this->maintenant();
        $a = $this->compte($uuid);
        $coins = $this->courant($uuid);

        /* 1. Niveau du compte. */
        $tier = $a['tier'];
        $expire = $a['tier_expires_at'] === null ? null : (int) $a['tier_expires_at'];
        if ($tier !== 'basic' && $expire !== null && $expire <= $t) {
            $prix = (int) $this->niveau($tier)['prix'];
            $duree = (int) $this->c['abonnement_jours'] * self::JOUR_MS;
            $n = 0;
            while ($expire <= $t && (int) $a['auto_renew'] === 1 && $coins >= $prix && $n < self::RENOUVELLEMENTS_MAX) {
                $coins -= $prix;
                $this->ecrire('abonnement', $uuid, 'courant', -$prix, $coins, $expire, '', '', $tier.' renouvele');
                $expire += $duree;
                $n++;
            }
            if ($expire <= $t) {
                /* Fin d'abonnement : retour en Basic, RIEN n'est retire. La fin
                   est tracee (montant nul) : echeance, ou paiement echoue. */
                $this->ecrire('abonnement_fin', $uuid, 'objet', 0, $coins, $expire, '', '',
                    $tier.((int) $a['auto_renew'] === 1 ? ' paiement echoue' : ' expire'));
                $tier = 'basic';
                $expire = null;
            }
            if ($tier === 'basic') {
                /* Plus d'offre : rien a rembourser. */
                $this->d->executer(
                    'UPDATE accounts SET tier = ?, tier_expires_at = ?, tier_valeur_remb = 0, tier_debut_ms = NULL, tier_periode_ms = NULL WHERE uuid = ?',
                    [$tier, $expire, $uuid]);
            } else {
                /* Le renouvellement auto porte sur un mois a prix de base :
                   l'offre remboursable repart donc d'un mois a `prix`. */
                $debut = $expire - $duree;
                $this->d->executer(
                    'UPDATE accounts SET tier = ?, tier_expires_at = ?, tier_valeur_remb = ?, tier_debut_ms = ?, tier_periode_ms = ? WHERE uuid = ?',
                    [$tier, $expire, $prix, $debut, $duree, $uuid]);
            }
            $this->poserCourant($uuid, $coins);
        }
        $niv = $this->niveau($tier);

        /* 2. Oryven+ est supprime (19/12/2026) : plus aucun renouvellement.
           Une licence encore en cours s'eteint a son echeance et reste
           annulable (remboursement au prorata) par annulerPlus. */
        if ($a['oryven_plus_expires_at'] !== null && (int) $a['plus_auto_renew'] === 1) {
            $this->d->executer('UPDATE accounts SET plus_auto_renew = 0 WHERE uuid = ?', [$uuid]);
        }

        /* 2bis. Modules cumulables (Extra+, BusinessMan, Trader) : meme regle.
           Chaque module expire se renouvelle s'il est en auto et payable,
           sinon sa ligne disparait (l'effet cesse). */
        $modules = $this->d->tous('SELECT * FROM account_modules WHERE uuid = ? AND expires_at <= ?', [$uuid, $t]);
        $toucheModule = false;
        foreach ($modules as $mrow) {
            $module = (string) $mrow['module'];
            if (! isset($this->c['modules'][$module])) {
                $this->d->executer('DELETE FROM account_modules WHERE uuid = ? AND module = ?', [$uuid, $module]);
                $toucheModule = true;

                continue;
            }
            $exp = (int) $mrow['expires_at'];
            $tarif = $this->tarifEngagement($module, 1, $tier);
            $prix = $tarif['prix'];
            $val = (int) $mrow['valeur_remb'];
            $debut = (int) $mrow['debut_ms'];
            $periode = (int) $mrow['periode_ms'];
            $n = 0;
            while ($exp <= $t && (int) $mrow['auto_renew'] === 1 && $coins >= $prix && $n < self::RENOUVELLEMENTS_MAX) {
                $coins -= $prix;
                $this->ecrire('module', $uuid, 'courant', -$prix, $coins, $exp, '', '', $module.' renouvele');
                $val = $prix;
                $debut = $exp;
                $periode = $tarif['duree'];
                $exp += $tarif['duree'];
                $n++;
            }
            if ($exp <= $t) {
                $this->ecrire('abonnement_fin', $uuid, 'objet', 0, $coins, $exp, '', '',
                    $module.((int) $mrow['auto_renew'] === 1 ? ' paiement echoue' : ' expire'));
                $this->d->executer('DELETE FROM account_modules WHERE uuid = ? AND module = ?', [$uuid, $module]);
            } else {
                $this->d->executer(
                    'UPDATE account_modules SET expires_at = ?, valeur_remb = ?, debut_ms = ?, periode_ms = ? WHERE uuid = ? AND module = ?',
                    [$exp, $val, $debut, $periode, $uuid, $module]);
            }
            $toucheModule = true;
        }
        if ($toucheModule) {
            $this->poserCourant($uuid, $coins);
        }

        /* 3. Interets, periode par periode. */
        $periode = (int) $this->c['interets_periode_h'] * self::HEURE_MS;
        $depuis = (int) $a['savings_last_interest_at'];
        $periodes = intdiv(max(0, $t - $depuis), $periode);
        if ($periodes <= 0) {
            return false;
        }
        $epargne = (int) $a['balance_savings'];
        /* Relu : l'etape 1 a pu renouveler l'abonnement. Avec l'ancienne echeance,
           un compte Gold ou Black tout juste renouvele passait pour Basic et ses
           interets etaient calcules sur le plafond d'epargne Basic. */
        $a = $this->compte($uuid);
        /* Trader releve le plafond d'epargne : les interets suivent. Le
           plafond du compte courant, lui, ne bouge pas avec les modules. */
        $capE = (int) $this->limitesEffectives($uuid, $a, $t)['epargne_max'];
        $capC = (int) $niv['courant_max'];
        $versE = 0;
        $versC = 0;
        $pause = false;
        $aCalculer = min($periodes, self::PERIODES_MAX);
        for ($i = 0; $i < $aCalculer; $i++) {
            /* Pas d'interets sur ce qui depasse le plafond (compte redescendu de niveau). */
            $base = min($epargne, $capE);
            $interet = intdiv($base * (int) $niv['interets_pb'], 10000);
            if ($interet <= 0) {
                continue;
            }
            $dansE = min($interet, max(0, $capE - $epargne));
            $reste = $interet - $dansE;
            $dansC = min($reste, max(0, $capC - $coins));
            if ($reste > $dansC) {
                $pause = true;   // la part qui ne rentre nulle part n'est pas generee
            }
            $epargne += $dansE;
            $coins += $dansC;
            $versE += $dansE;
            $versC += $dansC;
        }

        $this->d->executer('UPDATE accounts SET balance_savings = ?, savings_last_interest_at = ? WHERE uuid = ?',
            [$epargne, $depuis + $periodes * $periode, $uuid]);
        $this->poserCourant($uuid, $coins);
        $detail = $periodes.' periode(s)';
        if ($versE > 0) {
            $this->ecrire('interets', $uuid, 'epargne', $versE, $epargne, $t, '', '', $detail);
        }
        if ($versC > 0) {
            $this->ecrire('interets', $uuid, 'courant', $versC, $coins, $t, '', '', $detail.', epargne pleine');
        }

        return $pause;
    }

    /** Somme recue d'autres joueurs sur la fenetre glissante du niveau. */
    private function recuSurFenetre(string $uuid, array $niv, int $t): int
    {
        $depuis = $t - (int) $niv['reception_fenetre_h'] * self::HEURE_MS;

        return (int) ($this->d->un("SELECT COALESCE(SUM(amount), 0) AS s FROM ledger WHERE account_uuid = ?
            AND type = 'transfert_recu' AND created_at > ?", [$uuid, $depuis])['s'] ?? 0);
    }

    private function cosmetiquesSurFenetre(string $uuid, string $type, int $t): int
    {
        $depuis = $t - (int) $this->c['cosmetiques_fenetre_jours'] * self::JOUR_MS;

        return (int) ($this->d->un('SELECT COUNT(*) AS n FROM ledger WHERE account_uuid = ? AND type = ? AND created_at > ?',
            [$uuid, $type, $depuis])['n'] ?? 0);
    }

    private function tierActif(array $a, int $t): string
    {
        return ($a['tier'] !== 'basic' && $a['tier_expires_at'] !== null && (int) $a['tier_expires_at'] > $t)
            ? $a['tier'] : 'basic';
    }

    /** Rang d'un forfait de compte, pour comparer (basic < gold < black). */
    private static function rangTier(string $tier): int
    {
        return ['basic' => 0, 'gold' => 1, 'black' => 2][$tier] ?? 0;
    }

    /** Ce que la page Banque affiche. Portefeuille deja verrouille et actualise. */
    public function etat(string $uuid, bool $pause): array
    {
        $t = $this->maintenant();
        $a = $this->compte($uuid);
        $tier = $this->tierActif($a, $t);
        $niv = $this->niveau($tier);
        /* Plafonds apres modules (epargne/reception releves, cosmetiques x2). */
        $eff = $this->limitesEffectives($uuid, $a, $t);
        $coins = $this->courant($uuid);
        $epargne = (int) $a['balance_savings'];
        $periode = (int) $this->c['interets_periode_h'] * self::HEURE_MS;

        $base = min($epargne, (int) $eff['epargne_max']);
        $estime = intdiv($base * (int) $niv['interets_pb'], 10000);
        $dansE = min($estime, max(0, (int) $eff['epargne_max'] - $epargne));
        $dansC = min($estime - $dansE, max(0, (int) $niv['courant_max'] - $coins));
        $pleins = $estime > 0 && $dansE + $dansC < $estime;

        /* Modules cumulables : etat de chacun pour la page Banque. */
        $modules = [];
        foreach (($this->c['modules'] ?? []) as $cle => $m) {
            $row = $this->d->un('SELECT * FROM account_modules WHERE uuid = ? AND module = ?', [$uuid, $cle]);
            $actifM = $row !== null && (int) $row['expires_at'] > $t;
            $minTier = $m['min_tier'] ?? null;
            $modules[] = [
                'id' => $cle,
                'nom' => (string) $m['nom'],
                'prix_mois' => (int) $m['prix_mois'],
                'active' => $actifM,
                'expires_at' => $actifM ? (int) $row['expires_at'] : null,
                'auto_renew' => $row !== null && (int) $row['auto_renew'] === 1,
                'refund_estimate' => $row !== null ? $this->remboursementModule($row, $t) : 0,
                'engagements' => $this->grilleEngagement($cle, $tier),
                'effets' => array_intersect_key($m, array_flip(['amis_bonus', 'cosmetiques_mult', 'epargne_pct', 'reception_pct', 'coins_heure'])),
                /* Verrou par forfait : Trader exige Gold/Black. `locked` reste
                   faux tant que le module est deja actif (on peut toujours le
                   prolonger ou l'annuler, meme si on a baisse de forfait). */
                'min_tier' => $minTier,
                'min_tier_nom' => $minTier !== null ? (string) ($this->c['niveaux'][$minTier]['nom'] ?? $minTier) : null,
                'locked' => $minTier !== null && ! $actifM && self::rangTier($tier) < self::rangTier($minTier),
            ];
        }

        $niveaux = [];
        foreach ($this->c['niveaux'] as $cle => $n) {
            $ligne = ['id' => $cle] + $n;
            /* Grille des durees d'engagement, prix deja calcule par le serveur
               (l'UI n'invente aucun chiffre). Basic reste gratuit. */
            if ($cle !== 'basic') {
                $ligne['engagements'] = $this->grilleEngagement($cle);
            }
            $niveaux[] = $ligne;
        }

        return [
            'ok' => true,
            'tier' => $tier,
            'tier_expires_at' => $tier === 'basic' ? null : (int) $a['tier_expires_at'],
            /* Ce qui serait rembourse si on changeait d'offre maintenant. */
            'refund_estimate' => $this->remboursementCompte($a, $t),
            'auto_renew' => (int) $a['auto_renew'] === 1,
            'current' => $coins,
            'current_max' => (int) $niv['courant_max'],
            'account_full' => $coins >= (int) $niv['courant_max'],
            'savings' => $epargne,
            'savings_max' => (int) $eff['epargne_max'],
            'interest_rate_bp' => (int) $niv['interets_pb'],
            'next_interest_at' => (int) $a['savings_last_interest_at'] + $periode,
            'next_interest_estimate' => $dansE + $dansC,
            'interest_paused' => $pause || $pleins,
            'frozen' => (int) ($a['gele'] ?? 0) === 1,
            'frozen_reason' => (int) ($a['gele'] ?? 0) === 1 ? (string) ($a['gel_motif'] ?? '') : '',
            'account_uid' => (string) ($a['uid'] ?? ''),
            'card_uid' => (string) ($a['carte_uid'] ?? ''),
            'modules' => $modules,
            /* Reductions du forfait en cours (boutique et modules). */
            'shop_discount_pct' => (int) ($niv['reduc_boutique_pct'] ?? 0),
            'modules_discount_pct' => (int) ($niv['reduc_modules_pct'] ?? 0),
            'limits' => [
                'reception' => ['used' => $this->recuSurFenetre($uuid, $niv, $t), 'max' => (int) $eff['reception_max'],
                    'window_h' => (int) $niv['reception_fenetre_h']],
                'cosmetics_sent' => ['used' => $this->cosmetiquesSurFenetre($uuid, 'cosmetique_envoye', $t),
                    'max' => (int) $eff['cosmetiques_envoi'], 'window_days' => (int) $this->c['cosmetiques_fenetre_jours']],
                'cosmetics_received' => ['used' => $this->cosmetiquesSurFenetre($uuid, 'cosmetique_recu', $t),
                    'max' => (int) $eff['cosmetiques_reception'], 'window_days' => (int) $this->c['cosmetiques_fenetre_jours']],
            ],
            'tiers' => $niveaux,
            'subscription_days' => (int) $this->c['abonnement_jours'],
            'coins_heure' => (int) ($this->c['coins_heure'] ?? 60),
            /* Gain horaire reel du joueur (Trader : 40). */
            'coins_heure_effectif' => (int) (in_array('trader', $this->modulesActifs($uuid, $t), true)
                ? ($this->c['modules']['trader']['coins_heure'] ?? 120) : ($this->c['coins_heure'] ?? 60)),
            'history' => $this->historique($uuid, 40),
            'analysis' => $this->analyseSure($uuid, $coins, $epargne, $t),
        ];
    }

    /** Types qui deplacent de l'argent ENTRE les comptes du joueur : ils changent
        les soldes mais ne sont ni une entree ni une sortie d'argent. */
    private const MOUVEMENTS_INTERNES = ['epargne_depot', 'epargne_retrait', 'ouverture'];
    public const ANALYSE_JOURS = 90;

    /** L'analyse ne doit jamais empecher la page Banque de s'afficher. */
    private function analyseSure(string $uuid, int $courant, int $epargne, int $t): ?array
    {
        try {
            return $this->analyse($uuid, $courant, $epargne, $t);
        } catch (\Throwable) {
            return null;
        }
    }

    /**
     * Les 90 derniers jours, tranche de 24 h par tranche de 24 h (la derniere
     * finit maintenant) : solde du compte courant et de l'epargne en fin de
     * tranche, argent entre et sorti pendant la tranche. Tout vient du
     * registre (`balance_after` de la derniere ligne de chaque compte) : rien
     * n'est estime. Les virements courant <-> epargne ne comptent ni en
     * entree ni en sortie.
     *
     * @return array{debut:int, tranche_ms:int, jours:list<array{0:int,1:int,2:int,3:int}>}
     */
    public function analyse(string $uuid, int $courant, int $epargne, int $t): array
    {
        $n = self::ANALYSE_JOURS;
        $debut = $t - $n * self::JOUR_MS;

        /* Solde de chaque compte juste avant la fenetre : la derniere ligne
           anterieure, sinon 0 (compte pas encore ouvert). */
        $avant = [];
        foreach (['courant', 'epargne'] as $cpt) {
            $l = $this->d->un('SELECT balance_after FROM ledger WHERE account_uuid = ? AND compte = ? AND created_at < ?
                ORDER BY created_at DESC, id DESC LIMIT 1', [$uuid, $cpt, $debut]);
            $avant[$cpt] = $l === null ? 0 : (int) $l['balance_after'];
        }

        $jours = [];
        for ($i = 0; $i < $n; $i++) {
            $jours[] = [null, null, 0, 0];
        }
        $lignes = $this->d->tous("SELECT type, compte, amount, balance_after, created_at FROM ledger
            WHERE account_uuid = ? AND created_at >= ? AND compte IN ('courant', 'epargne')
            ORDER BY created_at ASC, id ASC LIMIT 20000", [$uuid, $debut]);
        foreach ($lignes as $l) {
            $i = min($n - 1, max(0, intdiv((int) $l['created_at'] - $debut, self::JOUR_MS)));
            $col = $l['compte'] === 'courant' ? 0 : 1;
            $jours[$i][$col] = (int) $l['balance_after'];
            if (! in_array($l['type'], self::MOUVEMENTS_INTERNES, true)) {
                $m = (int) $l['amount'];
                if ($m > 0) {
                    $jours[$i][2] += $m;
                } elseif ($m < 0) {
                    $jours[$i][3] += -$m;
                }
            }
        }

        /* Une tranche sans mouvement garde le solde de la precedente. */
        $c = $avant['courant'];
        $e = $avant['epargne'];
        foreach ($jours as $i => $j) {
            $c = $j[0] ?? $c;
            $e = $j[1] ?? $e;
            $jours[$i][0] = $c;
            $jours[$i][1] = $e;
        }
        /* La derniere tranche finit MAINTENANT : on y pose les soldes reels
           (un gain hors registre, s'il en existait, ne fausse pas le jour). */
        $jours[$n - 1][0] = $courant;
        $jours[$n - 1][1] = $epargne;

        return ['debut' => $debut, 'tranche_ms' => self::JOUR_MS, 'jours' => $jours];
    }

    public function historique(string $uuid, int $n): array
    {
        $lignes = $this->d->tous('SELECT id, type, compte, from_uuid, to_uuid, amount, balance_after, detail, created_at
            FROM ledger WHERE account_uuid = ? ORDER BY created_at DESC, id DESC LIMIT '.max(1, min(100, $n)), [$uuid]);
        $autres = [];
        foreach ($lignes as $l) {
            foreach (['from_uuid', 'to_uuid'] as $k) {
                if ($l[$k] !== '' && $l[$k] !== $uuid) {
                    $autres[$l[$k]] = true;
                }
            }
        }
        /* Une SEULE requete pour tous les pseudos de contrepartie, pas une par
           uuid : l'historique croise jusqu'a ~80 uuids distincts, et un SELECT
           par uuid faisait autant d'allers-retours a la base pour une page. */
        $pseudos = [];
        $cles = array_keys($autres);
        if ($cles !== []) {
            $marques = implode(',', array_fill(0, count($cles), '?'));
            foreach ($this->d->tous('SELECT uuid, pseudo FROM joueurs WHERE uuid IN ('.$marques.')', $cles) as $r) {
                $pseudos[(string) $r['uuid']] = (string) ($r['pseudo'] ?? '');
            }
        }

        return array_map(function ($l) use ($uuid, $pseudos) {
            $autre = $l['from_uuid'] !== '' && $l['from_uuid'] !== $uuid ? $l['from_uuid']
                : ($l['to_uuid'] !== '' && $l['to_uuid'] !== $uuid ? $l['to_uuid'] : '');

            return [
                'id' => (int) $l['id'], 'type' => $l['type'], 'account' => $l['compte'],
                'amount' => (int) $l['amount'], 'balance_after' => (int) $l['balance_after'],
                'detail' => $l['detail'], 'at' => (int) $l['created_at'],
                'other' => $autre === '' ? null : ($pseudos[$autre] ?? ''),
            ];
        }, $lignes);
    }

    /* ------------------------------------------------------------------ */
    /* Operations                                                          */
    /* ------------------------------------------------------------------ */

    /** Ecretage par JOUEUR, dans la table des debits (purgee : memoire bornee). */
    private function tropRapide(string $uuid): bool
    {
        $fenetre = intdiv($this->maintenant(), 60000);
        $cle = 'banque:'.substr(hash('sha256', $uuid), 0, 32).':'.$fenetre;
        $sql = $this->d->mysql()
            ? 'INSERT INTO debits (cle, compteur, fenetre) VALUES (?, 1, ?) ON DUPLICATE KEY UPDATE compteur = compteur + 1'
            : 'INSERT INTO debits (cle, compteur, fenetre) VALUES (?, 1, ?) ON CONFLICT(cle) DO UPDATE SET compteur = compteur + 1';
        $this->d->executer($sql, [$cle, $fenetre]);
        $n = (int) ($this->d->un('SELECT compteur FROM debits WHERE cle = ?', [$cle])['compteur'] ?? 0);

        return $n > (int) $this->c['operations_par_minute'];
    }

    private static function refus(int $statut, string $code, array $plus = []): array
    {
        return [$statut, ['ok' => false, 'error' => $code] + $plus];
    }

    private function montant(mixed $v): ?int
    {
        if (! is_int($v) || $v <= 0 || $v > (int) $this->c['montant_max']) {
            return null;
        }

        return $v;
    }

    /** Resout un pseudo en joueur CONNU du relais. Rend [uuid, pseudo] ou un refus. */
    private function destinataire(mixed $brut): array
    {
        $pseudo = trim((string) (is_string($brut) ? $brut : ''));
        if (! Regles::estPseudo($pseudo)) {
            return ['refus' => self::refus(400, 'pseudo_invalide')];
        }
        try {
            $r = ($this->mojangNom)($pseudo);
        } catch (Throwable) {
            return ['refus' => self::refus(503, 'resolution_pseudo_indisponible')];
        }
        if ($r['statut'] === 204 || $r['statut'] === 404) {
            return ['refus' => self::refus(404, 'destinataire_inconnu')];
        }
        if ($r['statut'] < 200 || $r['statut'] >= 300) {
            return ['refus' => self::refus(503, 'resolution_pseudo_indisponible')];
        }
        $profil = json_decode((string) $r['corps'], true);
        $uuid = Regles::uuidCanonique($profil['id'] ?? '');
        if ($uuid === '') {
            return ['refus' => self::refus(404, 'destinataire_inconnu')];
        }
        $j = $this->d->un('SELECT uuid, pseudo, banni FROM joueurs WHERE uuid = ?', [$uuid]);
        if ($j === null) {
            return ['refus' => self::refus(404, 'destinataire_sans_oryven')];
        }
        if ((int) $j['banni'] === 1) {
            return ['refus' => self::refus(403, 'destinataire_indisponible')];
        }

        return ['uuid' => $uuid, 'pseudo' => (string) ($profil['name'] ?? $j['pseudo'])];
    }

    public function consulter(array $id): array
    {
        return $this->d->transaction(function () use ($id) {
            $this->verrouiller([$id['uuid'] => $id['name']]);
            $pause = $this->actualiser($id['uuid']);

            return [200, $this->etat($id['uuid'], $pause)];
        });
    }

    public function envoyerCoins(array $id, array $b): array
    {
        $montant = $this->montant($b['amount'] ?? null);
        if ($montant === null) {
            return self::refus(400, 'montant_invalide');
        }
        $cle = self::cle($id['uuid'], $b['idempotency_key'] ?? null);
        if ($cle === null) {
            return self::refus(400, 'cle_idempotence_invalide');
        }
        $dest = $this->destinataire($b['to'] ?? null);
        if (isset($dest['refus'])) {
            return $dest['refus'];
        }
        if ($dest['uuid'] === $id['uuid']) {
            return self::refus(400, 'soi_meme');
        }
        if ($this->tropRapide($id['uuid'])) {
            return self::refus(429, 'trop_d_operations');
        }

        return $this->d->transaction(function () use ($id, $dest, $montant, $cle) {
            $t = $this->maintenant();
            $this->verrouiller([$id['uuid'] => $id['name'], $dest['uuid'] => $dest['pseudo']]);
            if ($this->dejaFait($cle)) {
                return [200, ['ok' => true, 'replayed' => true, 'current' => $this->courant($id['uuid'])]];
            }
            if ($this->estGele($id['uuid'])) {
                return self::refus(403, 'compte_gele');
            }
            if ($this->estGele($dest['uuid'])) {
                return self::refus(409, 'destinataire_indisponible');
            }
            $this->actualiser($id['uuid']);
            $this->actualiser($dest['uuid']);

            $avant = $this->courant($id['uuid']);
            if ($avant < $montant) {
                return self::refus(409, 'solde_insuffisant', ['current' => $avant]);
            }
            $aDest = $this->compte($dest['uuid']);
            $nivDest = $this->limitesEffectives($dest['uuid'], $aDest, $t);
            $chezLui = $this->courant($dest['uuid']);
            if ($chezLui + $montant > (int) $nivDest['courant_max']) {
                return self::refus(409, 'destinataire_plein');
            }
            $recu = $this->recuSurFenetre($dest['uuid'], $nivDest, $t);
            if ($recu + $montant > (int) $nivDest['reception_max']) {
                return self::refus(409, 'destinataire_limite_reception',
                    ['window_h' => (int) $nivDest['reception_fenetre_h']]);
            }

            $this->poserCourant($id['uuid'], $avant - $montant);
            $this->poserCourant($dest['uuid'], $chezLui + $montant);
            $uid = Depot::uuid();    // une seule operation, deux faces
            $this->ecrire('transfert_envoye', $id['uuid'], 'courant', -$montant, $avant - $montant, $t,
                $id['uuid'], $dest['uuid'], '', $cle, $uid);
            $this->ecrire('transfert_recu', $dest['uuid'], 'courant', $montant, $chezLui + $montant, $t,
                $id['uuid'], $dest['uuid'], '', $cle.':recu', $uid);
            Relais::ecrireMouvement($this->d, $id['uuid'], $id['name'], -$montant, 'transfer', 'envoi a '.$dest['pseudo'], 'banque', $t);
            Relais::ecrireMouvement($this->d, $dest['uuid'], $dest['pseudo'], $montant, 'transfer', 'recu de '.$id['name'], 'banque', $t);

            return [200, ['ok' => true, 'current' => $avant - $montant, 'to' => $dest['pseudo'], 'amount' => $montant]];
        });
    }

    public function envoyerCosmetique(array $id, array $b, Catalogue $catalogue): array
    {
        $piece = $catalogue->piece((string) ($b['cosmetic_id'] ?? ''));
        if ($piece === null) {
            return self::refus(404, 'piece_inconnue');
        }
        $cle = self::cle($id['uuid'], $b['idempotency_key'] ?? null);
        if ($cle === null) {
            return self::refus(400, 'cle_idempotence_invalide');
        }
        $dest = $this->destinataire($b['to'] ?? null);
        if (isset($dest['refus'])) {
            return $dest['refus'];
        }
        if ($dest['uuid'] === $id['uuid']) {
            return self::refus(400, 'soi_meme');
        }
        if ($this->tropRapide($id['uuid'])) {
            return self::refus(429, 'trop_d_operations');
        }

        return $this->d->transaction(function () use ($id, $dest, $piece, $cle) {
            $t = $this->maintenant();
            $this->verrouiller([$id['uuid'] => $id['name'], $dest['uuid'] => $dest['pseudo']]);
            if ($this->dejaFait($cle)) {
                return [200, ['ok' => true, 'replayed' => true]];
            }
            if ($this->estGele($id['uuid'])) {
                return self::refus(403, 'compte_gele');
            }
            if ($this->estGele($dest['uuid'])) {
                return self::refus(409, 'destinataire_indisponible');
            }
            $possede = $this->d->un('SELECT uid FROM cosmetiques WHERE uuid = ? AND cosmetic_id = ?', [$id['uuid'], $piece['id']]);
            if ($possede === null) {
                return self::refus(409, 'cosmetique_non_possede');
            }
            /* Equipe = annonce dans la presence encore valide du joueur. */
            $pres = $this->d->un('SELECT cos FROM presences WHERE uuid = ? AND expire > ?', [$id['uuid'], $t]);
            $equipes = $pres === null ? [] : (json_decode((string) $pres['cos'], true) ?: []);
            if (in_array($piece['id'], $equipes, true)) {
                return self::refus(409, 'cosmetique_equipe');
            }
            if ($this->d->un('SELECT 1 AS x FROM cosmetiques WHERE uuid = ? AND cosmetic_id = ?', [$dest['uuid'], $piece['id']])) {
                return self::refus(409, 'destinataire_possede_deja');
            }
            $this->actualiser($id['uuid']);
            $this->actualiser($dest['uuid']);
            $nivMoi = $this->limitesEffectives($id['uuid'], $this->compte($id['uuid']), $t);
            $nivLui = $this->limitesEffectives($dest['uuid'], $this->compte($dest['uuid']), $t);
            if ($this->cosmetiquesSurFenetre($id['uuid'], 'cosmetique_envoye', $t) >= (int) $nivMoi['cosmetiques_envoi']) {
                return self::refus(409, 'quota_envoi_atteint');
            }
            if ($this->cosmetiquesSurFenetre($dest['uuid'], 'cosmetique_recu', $t) >= (int) $nivLui['cosmetiques_reception']) {
                return self::refus(409, 'destinataire_quota_reception');
            }

            /* Quitte l'un et arrive chez l'autre dans la MEME transaction. */
            $this->d->executer('DELETE FROM cosmetiques WHERE uuid = ? AND cosmetic_id = ?', [$id['uuid'], $piece['id']]);
            $this->d->inserer('cosmetiques', [
                'uuid' => $dest['uuid'], 'cosmetic_id' => $piece['id'], 'pseudo' => $dest['pseudo'],
                'origine' => 'cadeau', 'acquis_le' => Regles::iso($t), 'uid' => $possede['uid'],
            ]);
            $uid = Depot::uuid();
            $this->ecrire('cosmetique_envoye', $id['uuid'], 'objet', 0, $this->courant($id['uuid']), $t,
                $id['uuid'], $dest['uuid'], $piece['id'], $cle, $uid, (string) $possede['uid']);
            $this->ecrire('cosmetique_recu', $dest['uuid'], 'objet', 0, $this->courant($dest['uuid']), $t,
                $id['uuid'], $dest['uuid'], $piece['id'], $cle.':recu', $uid, (string) $possede['uid']);

            return [200, ['ok' => true, 'to' => $dest['pseudo'], 'cosmetic_id' => $piece['id']]];
        });
    }

    public function epargne(array $id, array $b): array
    {
        $action = $b['action'] ?? null;
        if ($action !== 'deposit' && $action !== 'withdraw') {
            return self::refus(400, 'action_invalide');
        }
        $montant = $this->montant($b['amount'] ?? null);
        if ($montant === null) {
            return self::refus(400, 'montant_invalide');
        }
        $cle = self::cle($id['uuid'], $b['idempotency_key'] ?? null);
        if ($cle === null) {
            return self::refus(400, 'cle_idempotence_invalide');
        }
        if ($this->tropRapide($id['uuid'])) {
            return self::refus(429, 'trop_d_operations');
        }

        return $this->d->transaction(function () use ($id, $action, $montant, $cle) {
            $t = $this->maintenant();
            $this->verrouiller([$id['uuid'] => $id['name']]);
            if ($this->dejaFait($cle)) {
                return [200, ['ok' => true, 'replayed' => true]];
            }
            if ($this->estGele($id['uuid'])) {
                return self::refus(403, 'compte_gele');
            }
            $this->actualiser($id['uuid']);
            $a = $this->compte($id['uuid']);
            $niv = $this->limitesEffectives($id['uuid'], $a, $t);
            $coins = $this->courant($id['uuid']);
            $epargne = (int) $a['balance_savings'];
            $uid = Depot::uuid();

            if ($action === 'deposit') {
                if ($coins < $montant) {
                    return self::refus(409, 'solde_insuffisant', ['current' => $coins]);
                }
                if ($epargne + $montant > (int) $niv['epargne_max']) {
                    return self::refus(409, 'epargne_pleine', ['room' => max(0, (int) $niv['epargne_max'] - $epargne)]);
                }
                $coins -= $montant;
                $epargne += $montant;
                $this->ecrire('epargne_depot', $id['uuid'], 'courant', -$montant, $coins, $t, '', '', '', $cle, $uid);
                $this->ecrire('epargne_depot', $id['uuid'], 'epargne', $montant, $epargne, $t, '', '', '', $cle.':e', $uid);
            } else {
                if ($epargne < $montant) {
                    return self::refus(409, 'epargne_insuffisante', ['savings' => $epargne]);
                }
                if ($coins + $montant > (int) $niv['courant_max']) {
                    return self::refus(409, 'courant_plein', ['room' => max(0, (int) $niv['courant_max'] - $coins)]);
                }
                $coins += $montant;
                $epargne -= $montant;
                $this->ecrire('epargne_retrait', $id['uuid'], 'epargne', -$montant, $epargne, $t, '', '', '', $cle.':e', $uid);
                $this->ecrire('epargne_retrait', $id['uuid'], 'courant', $montant, $coins, $t, '', '', '', $cle, $uid);
            }
            $this->poserCourant($id['uuid'], $coins);
            $this->d->executer('UPDATE accounts SET balance_savings = ? WHERE uuid = ?', [$epargne, $id['uuid']]);

            return [200, ['ok' => true, 'current' => $coins, 'savings' => $epargne]];
        });
    }

    public function changerNiveau(array $id, array $b): array
    {
        $tier = $b['tier'] ?? null;
        if (! is_string($tier) || ! isset($this->c['niveaux'][$tier]) || $tier === 'basic') {
            return self::refus(400, 'niveau_invalide');
        }
        $cle = self::cle($id['uuid'], $b['idempotency_key'] ?? null);
        if ($cle === null) {
            return self::refus(400, 'cle_idempotence_invalide');
        }
        if ($this->tropRapide($id['uuid'])) {
            return self::refus(429, 'trop_d_operations');
        }

        $mois = $this->moisAdmis($b['mois'] ?? null);

        return $this->d->transaction(function () use ($id, $tier, $mois, $cle) {
            $t = $this->maintenant();
            $this->verrouiller([$id['uuid'] => $id['name']]);
            if ($this->dejaFait($cle)) {
                return [200, ['ok' => true, 'replayed' => true]];
            }
            if ($this->estGele($id['uuid'])) {
                return self::refus(403, 'compte_gele');
            }
            $this->actualiser($id['uuid']);
            $a = $this->compte($id['uuid']);
            $tarif = $this->tarifEngagement($tier, $mois);
            $prix = $tarif['prix'];
            $duree = $tarif['duree'];
            $actuel = $this->tierActif($a, $t);

            /* Changement d'offre (Gold<->Black) : le temps non utilise de
               l'offre en cours est rembourse au prorata AVANT la nouvelle
               facturation. Prolongation du MEME tier : pas de remboursement,
               la valeur restante est reportee. */
            $change = $actuel !== 'basic' && $actuel !== $tier;
            $remb = $this->remboursementCompte($a, $t);
            $coins = $this->courant($id['uuid']);

            /* Il faut pouvoir payer la nouvelle offre une fois le
               remboursement eventuel encaisse. */
            $dispo = $coins + ($change ? $remb : 0);
            if ($dispo < $prix) {
                return self::refus(409, 'solde_insuffisant', ['current' => $coins, 'missing' => $prix - $dispo]);
            }

            if ($change && $remb > 0) {
                $coins += $remb;
                $this->ecrire('remboursement', $id['uuid'], 'courant', $remb, $coins, $t, '', '', 'prorata '.$actuel);
                Relais::ecrireMouvement($this->d, $id['uuid'], $id['name'], $remb, 'reward', 'remboursement '.$actuel, 'banque', $t);
            }

            $coins -= $prix;
            $this->ecrire('abonnement', $id['uuid'], 'courant', -$prix, $coins, $t, '', '', $tier.' '.$mois.'m', $cle);
            Relais::ecrireMouvement($this->d, $id['uuid'], $id['name'], -$prix, 'purchase', 'compte '.$tier.' '.$mois.'m', 'banque', $t);
            $this->poserCourant($id['uuid'], $coins);

            /* Nouvelle offre remboursable : meme tier => on reporte le reste ;
               tier different => on repart de zero (l'ancien a ete rembourse). */
            if ($actuel === $tier) {
                $exp0 = (int) $a['tier_expires_at'];
                $reste = max(0, min($exp0 - $t, (int) ($a['tier_periode_ms'] ?? 0)));
                $expire = $exp0 + $duree;
                $valeur = $remb + $prix;
                $periode = $reste + $duree;
            } else {
                $expire = $t + $duree;
                $valeur = $prix;
                $periode = $duree;
            }
            $this->d->executer(
                'UPDATE accounts SET tier = ?, tier_expires_at = ?, tier_valeur_remb = ?, tier_debut_ms = ?, tier_periode_ms = ? WHERE uuid = ?',
                [$tier, $expire, $valeur, $t, $periode, $id['uuid']]);

            return [200, ['ok' => true, 'tier' => $tier, 'tier_expires_at' => $expire,
                'current' => $coins, 'rembourse' => $change ? $remb : 0, 'prix' => $prix, 'mois' => $mois]];
        });
    }

    public function acheterPlus(array $id, array $b): array
    {
        $cle = self::cle($id['uuid'], $b['idempotency_key'] ?? null);
        if ($cle === null) {
            return self::refus(400, 'cle_idempotence_invalide');
        }
        if ($this->tropRapide($id['uuid'])) {
            return self::refus(429, 'trop_d_operations');
        }

        /* Oryven+ est supprime (19/12/2026) : plus aucune vente. */
        return self::refus(410, 'plus_retire');

        $mois = $this->moisAdmis($b['mois'] ?? null);

        return $this->d->transaction(function () use ($id, $mois, $cle) {
            $t = $this->maintenant();
            $this->verrouiller([$id['uuid'] => $id['name']]);
            if ($this->dejaFait($cle)) {
                return [200, ['ok' => true, 'replayed' => true]];
            }
            if ($this->estGele($id['uuid'])) {
                return self::refus(403, 'compte_gele');
            }
            $this->actualiser($id['uuid']);
            $a = $this->compte($id['uuid']);
            /* Une licence active ne se rachete pas : chaque achat verse le
               bonus, et le bonus depasse le prix. Racheter en boucle creerait
               des coins a l'infini ; seul le temps qui passe en donne. */
            if ($this->plusActif($a, $t)) {
                return self::refus(409, 'plus_deja_actif');
            }
            $p = $this->c['plus'];
            $tarif = $this->tarifEngagement('plus', $mois);
            $prix = $tarif['prix'];
            $coins = $this->courant($id['uuid']);
            if ($coins < $prix) {
                return self::refus(409, 'solde_insuffisant', ['current' => $coins, 'missing' => $prix - $coins]);
            }
            $coins -= $prix;
            $this->ecrire('oryven_plus', $id['uuid'], 'courant', -$prix, $coins, $t, '', '', 'achat '.$mois.'m', $cle);
            /* Le bonus reste verse une seule fois, quelle que soit la duree :
               il recompense l'engagement, pas la longueur. */
            $cap = (int) $this->niveau($this->tierActif($a, $t))['courant_max'];
            $bonus = max(0, min((int) $p['bonus'], $cap - $coins));
            if ($bonus > 0) {
                $coins += $bonus;
                $this->ecrire('bonus_plus', $id['uuid'], 'courant', $bonus, $coins, $t);
            }
            $expire = $t + $tarif['duree'];
            $this->poserCourant($id['uuid'], $coins);
            /* Prorata d'annulation : valeur NETTE (prix moins bonus deja verse),
               repartie sur toute la duree achetee. Annuler juste apres l'achat
               ne rend donc jamais plus que ce qui a reellement coute. */
            $net = max(0, $prix - $bonus);
            $this->d->executer(
                'UPDATE accounts SET oryven_plus_expires_at = ?, plus_valeur_remb = ?, plus_debut_ms = ?, plus_periode_ms = ? WHERE uuid = ?',
                [$expire, $net, $t, $tarif['duree'], $id['uuid']]);
            Relais::ecrireMouvement($this->d, $id['uuid'], $id['name'], $bonus - $prix, 'purchase', 'Oryven+ '.$mois.'m', 'banque', $t);

            return [200, ['ok' => true, 'expires_at' => $expire, 'current' => $coins, 'bonus' => $bonus, 'prix' => $prix, 'mois' => $mois]];
        });
    }

    /**
     * Annule Oryven+ : rembourse au prorata la valeur NETTE restante (prix
     * moins bonus) et termine la licence tout de suite. Le renouvellement
     * automatique est coupe. Le bonus deja verse n'est pas repris.
     */
    public function annulerPlus(array $id, array $b): array
    {
        $cle = self::cle($id['uuid'], $b['idempotency_key'] ?? null);
        if ($cle === null) {
            return self::refus(400, 'cle_idempotence_invalide');
        }
        if ($this->tropRapide($id['uuid'])) {
            return self::refus(429, 'trop_d_operations');
        }

        return $this->d->transaction(function () use ($id, $cle) {
            $t = $this->maintenant();
            $this->verrouiller([$id['uuid'] => $id['name']]);
            if ($this->dejaFait($cle)) {
                return [200, ['ok' => true, 'replayed' => true]];
            }
            if ($this->estGele($id['uuid'])) {
                return self::refus(403, 'compte_gele');
            }
            $this->actualiser($id['uuid']);
            $a = $this->compte($id['uuid']);
            if (! $this->plusActif($a, $t)) {
                return self::refus(409, 'plus_inactif');
            }
            $remb = $this->remboursementPlus($a, $t);
            $coins = $this->courant($id['uuid']);
            $cap = (int) $this->niveau($this->tierActif($a, $t))['courant_max'];
            $remb = max(0, min($remb, $cap - $coins)); // jamais au-dela du plafond du compte
            if ($remb > 0) {
                $coins += $remb;
                $this->ecrire('remboursement', $id['uuid'], 'courant', $remb, $coins, $t, '', '', 'annulation Oryven+', $cle);
                $this->poserCourant($id['uuid'], $coins);
                Relais::ecrireMouvement($this->d, $id['uuid'], $id['name'], $remb, 'reward', 'annulation Oryven+', 'banque', $t);
            } else {
                /* Trace l'annulation meme sans remboursement, pour l'idempotence. */
                $this->ecrire('oryven_plus', $id['uuid'], 'courant', 0, $coins, $t, '', '', 'annulee', $cle);
            }
            $this->d->executer(
                'UPDATE accounts SET oryven_plus_expires_at = NULL, plus_auto_renew = 0, plus_valeur_remb = 0, plus_debut_ms = NULL, plus_periode_ms = NULL WHERE uuid = ?',
                [$id['uuid']]);

            return [200, ['ok' => true, 'rembourse' => $remb, 'current' => $coins]];
        });
    }

    /** Souscrit ou prolonge un module (Extra+, BusinessMan, Trader) a la duree choisie. */
    public function acheterModule(array $id, array $b): array
    {
        $module = is_string($b['module'] ?? null) ? $b['module'] : '';
        if (! isset($this->c['modules'][$module])) {
            return self::refus(400, 'module_invalide');
        }
        $cle = self::cle($id['uuid'], $b['idempotency_key'] ?? null);
        if ($cle === null) {
            return self::refus(400, 'cle_idempotence_invalide');
        }
        if ($this->tropRapide($id['uuid'])) {
            return self::refus(429, 'trop_d_operations');
        }
        $mois = $this->moisAdmis($b['mois'] ?? null);

        return $this->d->transaction(function () use ($id, $module, $mois, $cle) {
            $t = $this->maintenant();
            $this->verrouiller([$id['uuid'] => $id['name']]);
            if ($this->dejaFait($cle)) {
                return [200, ['ok' => true, 'replayed' => true]];
            }
            if ($this->estGele($id['uuid'])) {
                return self::refus(403, 'compte_gele');
            }
            $this->actualiser($id['uuid']);
            /* Verrou par forfait : Trader est reserve a Gold/Black. On autorise
               quand meme la prolongation d'un module deja actif (on ne punit pas
               une baisse de forfait apres achat). */
            $minTier = $this->c['modules'][$module]['min_tier'] ?? null;
            if ($minTier !== null) {
                $dejaRow = $this->d->un('SELECT expires_at FROM account_modules WHERE uuid = ? AND module = ?', [$id['uuid'], $module]);
                $dejaActif = $dejaRow !== null && (int) $dejaRow['expires_at'] > $t;
                if (! $dejaActif && self::rangTier($this->tierActif($this->compte($id['uuid']), $t)) < self::rangTier($minTier)) {
                    return self::refus(403, 'module_reserve', ['min_tier' => $minTier]);
                }
            }
            $tarif = $this->tarifEngagement($module, $mois, $this->tierActif($this->compte($id['uuid']), $t));
            $prix = $tarif['prix'];
            $duree = $tarif['duree'];
            $coins = $this->courant($id['uuid']);
            if ($coins < $prix) {
                return self::refus(409, 'solde_insuffisant', ['current' => $coins, 'missing' => $prix - $coins]);
            }

            /* Prolongation si le module est deja actif : on reporte la valeur
               restante, comme pour une offre de compte. Sinon on repart a neuf. */
            $row = $this->d->un('SELECT * FROM account_modules WHERE uuid = ? AND module = ?', [$id['uuid'], $module]);
            $actif = $row !== null && (int) $row['expires_at'] > $t;
            $autoRenew = $row !== null ? (int) $row['auto_renew'] : 0;
            if ($actif) {
                $reste = $this->remboursementModule($row, $t);
                $exp0 = (int) $row['expires_at'];
                $resteDuree = max(0, min($exp0 - $t, (int) $row['periode_ms']));
                $expire = $exp0 + $duree;
                $valeur = $reste + $prix;
                $periode = $resteDuree + $duree;
            } else {
                $expire = $t + $duree;
                $valeur = $prix;
                $periode = $duree;
            }

            $coins -= $prix;
            $this->ecrire('module', $id['uuid'], 'courant', -$prix, $coins, $t, '', '', $module.' '.$mois.'m', $cle);
            $this->poserCourant($id['uuid'], $coins);
            $this->d->remplacer('account_modules', [
                'uuid' => $id['uuid'], 'module' => $module, 'expires_at' => $expire, 'auto_renew' => $autoRenew,
                'valeur_remb' => $valeur, 'debut_ms' => $t, 'periode_ms' => $periode,
            ], ['uuid', 'module']);
            Relais::ecrireMouvement($this->d, $id['uuid'], $id['name'], -$prix, 'purchase', $this->c['modules'][$module]['nom'].' '.$mois.'m', 'banque', $t);

            return [200, ['ok' => true, 'module' => $module, 'expires_at' => $expire, 'current' => $coins, 'prix' => $prix, 'mois' => $mois]];
        });
    }

    /** Annule un module : rembourse au prorata la valeur restante et le termine. */
    public function annulerModule(array $id, array $b): array
    {
        $module = is_string($b['module'] ?? null) ? $b['module'] : '';
        if (! isset($this->c['modules'][$module])) {
            return self::refus(400, 'module_invalide');
        }
        $cle = self::cle($id['uuid'], $b['idempotency_key'] ?? null);
        if ($cle === null) {
            return self::refus(400, 'cle_idempotence_invalide');
        }
        if ($this->tropRapide($id['uuid'])) {
            return self::refus(429, 'trop_d_operations');
        }

        return $this->d->transaction(function () use ($id, $module, $cle) {
            $t = $this->maintenant();
            $this->verrouiller([$id['uuid'] => $id['name']]);
            if ($this->dejaFait($cle)) {
                return [200, ['ok' => true, 'replayed' => true]];
            }
            if ($this->estGele($id['uuid'])) {
                return self::refus(403, 'compte_gele');
            }
            $this->actualiser($id['uuid']);
            $row = $this->d->un('SELECT * FROM account_modules WHERE uuid = ? AND module = ?', [$id['uuid'], $module]);
            if ($row === null || (int) $row['expires_at'] <= $t) {
                return self::refus(409, 'module_inactif');
            }
            $remb = $this->remboursementModule($row, $t);
            $coins = $this->courant($id['uuid']);
            $cap = (int) $this->niveau($this->tierActif($this->compte($id['uuid']), $t))['courant_max'];
            $remb = max(0, min($remb, $cap - $coins));
            if ($remb > 0) {
                $coins += $remb;
                $this->ecrire('remboursement', $id['uuid'], 'courant', $remb, $coins, $t, '', '', 'annulation '.$module, $cle);
                $this->poserCourant($id['uuid'], $coins);
                Relais::ecrireMouvement($this->d, $id['uuid'], $id['name'], $remb, 'reward', 'annulation '.$this->c['modules'][$module]['nom'], 'banque', $t);
            } else {
                $this->ecrire('module', $id['uuid'], 'courant', 0, $coins, $t, '', '', $module.' annule', $cle);
            }
            $this->d->executer('DELETE FROM account_modules WHERE uuid = ? AND module = ?', [$id['uuid'], $module]);

            return [200, ['ok' => true, 'module' => $module, 'rembourse' => $remb, 'current' => $coins]];
        });
    }

    public function reglages(array $id, array $b): array
    {
        $champs = [];
        foreach (['auto_renew', 'plus_auto_renew'] as $k) {
            if (array_key_exists($k, $b)) {
                if (! is_bool($b[$k])) {
                    return self::refus(400, 'reglage_invalide');
                }
                $champs[$k] = $b[$k] ? 1 : 0;
            }
        }
        /* Renouvellement automatique d'un module : b['modules'] = {extra:true,...}. */
        $modules = [];
        if (array_key_exists('modules', $b)) {
            if (! is_array($b['modules'])) {
                return self::refus(400, 'reglage_invalide');
            }
            foreach ($b['modules'] as $cle => $v) {
                if (! isset($this->c['modules'][$cle]) || ! is_bool($v)) {
                    return self::refus(400, 'reglage_invalide');
                }
                $modules[$cle] = $v ? 1 : 0;
            }
        }
        if (! $champs && ! $modules) {
            return self::refus(400, 'reglage_invalide');
        }

        return $this->d->transaction(function () use ($id, $champs, $modules) {
            $this->verrouiller([$id['uuid'] => $id['name']]);
            foreach ($champs as $k => $v) {
                $this->d->executer('UPDATE accounts SET '.$k.' = ? WHERE uuid = ?', [$v, $id['uuid']]);
            }
            foreach ($modules as $cle => $v) {
                /* Ne touche qu'un module reellement souscrit. */
                $this->d->executer('UPDATE account_modules SET auto_renew = ? WHERE uuid = ? AND module = ?', [$v, $id['uuid'], $cle]);
            }
            $pause = $this->actualiser($id['uuid']);

            return [200, $this->etat($id['uuid'], $pause)];
        });
    }
}
