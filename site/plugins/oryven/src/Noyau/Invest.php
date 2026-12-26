<?php

namespace Azuriom\Plugin\Oryven\Noyau;

/**
 * Invest : la bourse virtuelle d'Oryven, en Ory Coins.
 *
 * TOUTE la logique d'argent et de prix vit ici, cote serveur. Le launcher ne
 * fait qu'afficher et demander ; il ne calcule aucun prix, aucun solde, aucune
 * limite qui fasse foi.
 *
 * Modele de prix : chaque actif est un POOL de liquidite a produit constant
 * (AMM). Le pool detient `reserve_oc` Ory Coins et `reserve_actions` actions,
 * et le prix instantane vaut reserve_oc / reserve_actions. Acheter q actions
 * les retire du pool et y verse des OC : le prix monte. Vendre q actions les
 * rend au pool et en retire des OC : le prix baisse. L'invariant k = Ro * Ra
 * n'est JAMAIS forme tel quel (il deborderait un entier 64 bits pour un gros
 * actif) ; on calcule directement :
 *
 *   achat  de q :  cout    = ceil ( Ro * q / (Ra - q) )     [arrondi au plafond]
 *   vente  de q :  produit = floor( Ro * q / (Ra + q) )     [arrondi au plancher]
 *
 * Les arrondis vont TOUJOURS en faveur du pool, et des frais sont preleves :
 * un aller-retour immediat perd donc toujours un peu. Un joueur seul ne peut
 * ni extraire la liquidite de depart ni fabriquer des OC ; les frais sortent
 * de la circulation. Chaque operation est une transaction qui verrouille le
 * portefeuille ET la ligne de l'actif, verifie l'idempotence, puis agit.
 */
final class Invest
{
    private array $c;

    /** @param callable():int $horloge */
    public function __construct(private Depot $d, private $horloge, private Banque $banque, ?array $config = null)
    {
        $this->c = $config ?? Banque::config()['invest'];
    }

    private function maintenant(): int
    {
        return ($this->horloge)();
    }

    /* ------------------------------------------------------------------ */
    /* Schema                                                             */
    /* ------------------------------------------------------------------ */

    /** Les tables d'Invest, au meme format que Banque::tables(). */
    public static function tables(bool $mysql): array
    {
        $id = $mysql
            ? 'id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY'
            : 'id INTEGER PRIMARY KEY AUTOINCREMENT';

        return [
            'invest_actifs' => [[
                $id,
                'symbole VARCHAR(12) NOT NULL UNIQUE',
                "nom VARCHAR(48) NOT NULL DEFAULT ''",
                "description VARCHAR(255) NOT NULL DEFAULT ''",
                "logo VARCHAR(16) NOT NULL DEFAULT ''",
                /* Proprietaire : vide pour un actif systeme. */
                "owner_uuid VARCHAR(36) NOT NULL DEFAULT ''",
                'actions_total BIGINT NOT NULL',
                /* Pool AMM : actions encore dans le pool, et OC dans le pool.
                   En circulation = actions_total - reserve_actions. */
                'reserve_actions BIGINT NOT NULL',
                'reserve_oc BIGINT NOT NULL',
                'suspendu TINYINT NOT NULL DEFAULT 0',
                'cree_le BIGINT NOT NULL',
            ], ['owner_uuid']],

            /* Une ligne par actif detenu (actions > 0). cout_total = somme nette
               des OC engages (achats moins ce qui a ete recupere en vente), pour
               le prix de revient moyen. */
            'invest_positions' => [[
                'uuid VARCHAR(36) NOT NULL',
                'actif_id BIGINT NOT NULL',
                'actions BIGINT NOT NULL DEFAULT 0',
                'cout_total BIGINT NOT NULL DEFAULT 0',
                'PRIMARY KEY (uuid, actif_id)',
            ], ['uuid']],

            /* Journal des ordres : tout l'historique, par joueur et par actif. */
            'invest_ordres' => [[
                $id,
                'uuid VARCHAR(36) NOT NULL',
                "pseudo VARCHAR(32) NOT NULL DEFAULT ''",
                'actif_id BIGINT NOT NULL',
                "symbole VARCHAR(12) NOT NULL DEFAULT ''",
                "sens VARCHAR(5) NOT NULL",
                'actions BIGINT NOT NULL',
                'prix_unitaire BIGINT NOT NULL',
                'montant BIGINT NOT NULL',
                'frais BIGINT NOT NULL',
                'prix_marche_apres BIGINT NOT NULL',
                "statut VARCHAR(8) NOT NULL DEFAULT 'execute'",
                'cree_le BIGINT NOT NULL',
                /* Idempotence : un meme ordre renvoye deux fois n'est joue
                   qu'une fois (le launcher met une cle par operation). */
                'idempotency_key VARCHAR(120) NULL UNIQUE',
            ], ['uuid', 'actif_id']],

            /* Points de prix, pour les graphiques et la variation 24 h. Un point
               est ecrit a chaque ordre (le prix a bouge) et au besoin a la
               lecture pour garder la courbe fraiche. */
            'invest_prix' => [[
                $id,
                'actif_id BIGINT NOT NULL',
                'prix BIGINT NOT NULL',
                'horodatage BIGINT NOT NULL',
            ], ['actif_id']],
        ];
    }

    /* ------------------------------------------------------------------ */
    /* Semis des actifs systeme                                           */
    /* ------------------------------------------------------------------ */

    /**
     * Cree les actifs systeme manquants. Rejouable : un actif deja present
     * (meme symbole) n'est pas touche, pour ne jamais ecraser un pool en cours.
     */
    public function semer(): void
    {
        $t = $this->maintenant();
        foreach (($this->c['actifs_systeme'] ?? []) as $a) {
            $symbole = (string) $a['symbole'];
            if ($this->d->un('SELECT id FROM invest_actifs WHERE symbole = ?', [$symbole]) !== null) {
                continue;
            }
            $actions = (int) $a['actions'];
            $prix = (int) $a['prix'];
            $id = $this->d->inserer('invest_actifs', [
                'symbole' => $symbole,
                'nom' => (string) $a['nom'],
                'description' => (string) ($a['description'] ?? ''),
                'logo' => (string) ($a['logo'] ?? ''),
                'owner_uuid' => '',
                'actions_total' => $actions,
                'reserve_actions' => $actions,
                'reserve_oc' => $prix * $actions,
                'suspendu' => 0,
                'cree_le' => $t,
            ]);
            $this->d->inserer('invest_prix', ['actif_id' => $id, 'prix' => $prix, 'horodatage' => $t]);
        }
    }

    /**
     * Retire du marche les actifs systeme (ceux sans proprietaire), une fois.
     *
     * Chaque detenteur est rembourse a la valeur que lui rendrait le pool,
     * SANS frais : on ferme un marche qu'on a ouvert, le joueur ne doit pas
     * payer pour ca. Chaque remboursement passe par le grand livre (type
     * invest_vente, cle d'idempotence propre) et par le journal des mouvements,
     * comme une vente. Les ordres passes restent dans l'historique des joueurs.
     * Rejouable : sans actif systeme, il ne fait rien.
     */
    public function retirerActifsSysteme(): int
    {
        $retires = 0;
        $ids = $this->d->tous("SELECT id FROM invest_actifs WHERE owner_uuid = ''");
        foreach ($ids as $ligne) {
            $actifId = (int) $ligne['id'];
            $this->d->transaction(function () use ($actifId, &$retires) {
                $t = $this->maintenant();
                $a = $this->actifVerrou($actifId);
                if ($a === null) {
                    return;
                }
                $ro = (int) $a['reserve_oc'];
                $ra = (int) $a['reserve_actions'];
                $positions = $this->d->tous('SELECT uuid, actions FROM invest_positions WHERE actif_id = ?', [$actifId]);
                foreach ($positions as $p) {
                    $q = (int) $p['actions'];
                    if ($q < 1) {
                        continue;
                    }
                    $net = self::produitVente($ro, $q, $ra);
                    $ro -= $net;
                    $ra += $q;
                    $pseudo = (string) ($this->d->un('SELECT pseudo FROM portefeuilles WHERE uuid = ?', [$p['uuid']])['pseudo'] ?? '');
                    $this->banque->verrouiller([$p['uuid'] => $pseudo]);
                    $cle = 'retrait-'.$actifId.'-'.$p['uuid'];
                    $this->crediter($p['uuid'], $net, $t, $cle, 'invest_vente', (string) $a['symbole']);
                    Relais::ecrireMouvement($this->d, $p['uuid'], $pseudo, $net, 'invest',
                        'fermeture '.$a['symbole'], 'invest', $t);
                }
                $this->d->executer('DELETE FROM invest_positions WHERE actif_id = ?', [$actifId]);
                $this->d->executer('DELETE FROM invest_prix WHERE actif_id = ?', [$actifId]);
                $this->d->executer('DELETE FROM invest_actifs WHERE id = ?', [$actifId]);
                $retires++;
            });
        }

        return $retires;
    }

    /**
     * Effacement des donnees d'un joueur (RGPD). Ses actions reviennent au pool
     * sans paiement, sinon elles resteraient en circulation pour toujours et
     * leur createur ne pourrait plus retirer l'actif. Les actifs qu'il a crees
     * perdent leur proprietaire ; ceux que personne ne detient disparaissent.
     */
    public static function effacer(Depot $d, string $uuid): void
    {
        foreach ($d->tous('SELECT actif_id, actions FROM invest_positions WHERE uuid = ? AND actions > 0', [$uuid]) as $p) {
            $d->executer('UPDATE invest_actifs SET reserve_actions = reserve_actions + ? WHERE id = ?',
                [(int) $p['actions'], (int) $p['actif_id']]);
        }
        $d->executer('DELETE FROM invest_positions WHERE uuid = ?', [$uuid]);
        $d->executer('DELETE FROM invest_ordres WHERE uuid = ?', [$uuid]);
        foreach ($d->tous('SELECT * FROM invest_actifs WHERE owner_uuid = ? AND reserve_actions >= actions_total', [$uuid]) as $a) {
            self::archiver($d, ['owner_uuid' => 'efface'] + $a, Jetons::maintenantMs());
        }
        $d->executer("UPDATE invest_actifs_archives SET owner_uuid = 'efface' WHERE owner_uuid = ?", [$uuid]);
        $d->executer("UPDATE invest_actifs SET owner_uuid = 'efface' WHERE owner_uuid = ?", [$uuid]);
    }

    /**
     * Retire un actif du marche en gardant sa trace : la fiche part aux
     * archives, les prix et les ordres restent en base.
     */
    private static function archiver(Depot $d, array $a, int $t): void
    {
        $d->inserer('invest_actifs_archives', [
            'actif_id' => (int) $a['id'], 'uid' => (string) ($a['uid'] ?? ''), 'symbole' => $a['symbole'], 'nom' => $a['nom'],
            'description' => $a['description'], 'owner_uuid' => $a['owner_uuid'], 'actions_total' => (int) $a['actions_total'],
            'prix_final' => self::prix((int) $a['reserve_oc'], (int) $a['reserve_actions']),
            'cree_le' => (int) $a['cree_le'], 'supprime_le' => $t,
        ]);
        $d->executer('DELETE FROM invest_actifs WHERE id = ?', [(int) $a['id']]);
    }

    /* ------------------------------------------------------------------ */
    /* Prix (AMM, arithmetique entiere sans debordement)                  */
    /* ------------------------------------------------------------------ */

    /** Prix instantane affiche : reserve_oc / reserve_actions, arrondi. */
    public static function prix(int $ro, int $ra): int
    {
        if ($ra <= 0) {
            return 0;
        }

        return intdiv($ro + intdiv($ra, 2), $ra);
    }

    /** Cout de base (hors frais) pour acheter q actions. q doit etre < Ra. */
    private static function coutAchat(int $ro, int $q, int $ra): int
    {
        $den = $ra - $q;

        // ceil(ro*q/den)
        return intdiv($ro * $q + $den - 1, $den);
    }

    /** Produit de base (hors frais) pour vendre q actions. */
    private static function produitVente(int $ro, int $q, int $ra): int
    {
        // floor(ro*q/(ra+q))
        return intdiv($ro * $q, $ra + $q);
    }

    private function frais(int $base, ?int $pb = null): int
    {
        $pb ??= (int) $this->c['frais_pb'];

        // ceil(base*pb/10000)
        return $pb <= 0 ? 0 : intdiv($base * $pb + 9999, 10000);
    }

    /* ------------------------------------------------------------------ */
    /* Commission du createur                                             */
    /* ------------------------------------------------------------------ */

    /** Taux verse au createur quand `$uuid` passe un ordre, en points de base. */
    private function commissionPb(string $createur, string $uuid): int
    {
        if ($createur === '' || $createur === 'efface' || $createur === $uuid || $this->banque->estGele($createur)) {
            return 0;
        }

        return max(0, (int) ($this->c['commission_createur_pb'] ?? 0));
    }

    /**
     * Le createur d'un actif, lu AVANT la transaction : une lecture ordinaire
     * au debut d'une transaction MySQL figerait ce qu'elle voit ensuite. Le
     * proprietaire d'un actif ne change jamais.
     */
    private function createur(int $actifId): string
    {
        return (string) ($this->d->un('SELECT owner_uuid FROM invest_actifs WHERE id = ?', [$actifId])['owner_uuid'] ?? '');
    }

    private function pseudoDe(string $uuid): string
    {
        return (string) ($this->d->un('SELECT pseudo FROM portefeuilles WHERE uuid = ?', [$uuid])['pseudo'] ?? '');
    }

    /** Les portefeuilles a verrouiller : celui du joueur, et celui du createur. */
    private function aVerrouiller(array $id, string $createur, string $pseudoCreateur): array
    {
        $joueurs = [$id['uuid'] => $id['name']];
        if ($createur !== '' && $createur !== 'efface' && $createur !== $id['uuid']) {
            $joueurs[$createur] = $pseudoCreateur;
        }

        return $joueurs;
    }

    private function verserCommission(string $createur, int $montant, int $t, string $cle, string $symbole): void
    {
        if ($montant < 1) {
            return;
        }
        /* Ajout relatif puis relecture verrouillee : jamais un solde perime. */
        $this->d->executer('UPDATE portefeuilles SET coins = coins + ? WHERE uuid = ?', [$montant, $createur]);
        $w = $this->d->un('SELECT coins, pseudo FROM portefeuilles WHERE uuid = ?'.$this->d->pourMaj(), [$createur]);
        $this->ligneLedger('invest_commission', $createur, $montant, (int) $w['coins'], $t, $symbole, $cle.':c');
        Relais::ecrireMouvement($this->d, $createur, (string) $w['pseudo'], $montant, 'invest',
            'commission '.$symbole, 'invest', $t);
    }

    /**
     * Plus grand nombre d'actions achetables avec `solde` OC (frais compris),
     * borne par le pool et par max_par_operation. Recherche dichotomique : le
     * cout total croit avec q, donc la frontiere se trouve en log(n).
     */
    private function maxAchat(int $ro, int $ra, int $solde, int $com = 0): int
    {
        $plafondPool = $ra - (int) $this->c['actions_pool_min'];
        $haut = min($plafondPool, (int) $this->c['max_par_operation']);
        if ($haut < 1 || $solde < 1) {
            return 0;
        }
        $bas = 0;
        while ($bas < $haut) {
            $m = intdiv($bas + $haut + 1, 2);
            $base = self::coutAchat($ro, $m, $ra);
            $total = $base + $this->frais($base) + $this->frais($base, $com);
            if ($total <= $solde) {
                $bas = $m;
            } else {
                $haut = $m - 1;
            }
        }

        return $bas;
    }

    /* ------------------------------------------------------------------ */
    /* Lecture                                                            */
    /* ------------------------------------------------------------------ */

    /** Variation sur 24 h, en pour-mille (125 = +12,5 %), 0 si pas d'historique. */
    private function variation24h(int $actifId, int $prixActuel, int $t): int
    {
        $limite = $t - 86400000;
        $ref = $this->d->un(
            'SELECT prix FROM invest_prix WHERE actif_id = ? AND horodatage <= ? ORDER BY horodatage DESC LIMIT 1',
            [$actifId, $limite]);
        if ($ref === null) {
            // Pas encore 24 h d'historique : on prend le tout premier point connu.
            $ref = $this->d->un('SELECT prix FROM invest_prix WHERE actif_id = ? ORDER BY horodatage ASC LIMIT 1',
                [$actifId]);
        }
        $base = (int) ($ref['prix'] ?? 0);
        if ($base <= 0) {
            return 0;
        }

        return intdiv(($prixActuel - $base) * 1000, $base);
    }

    /** Volume echange (OC de base) sur 24 h pour un actif. */
    private function volume24h(int $actifId, int $t): int
    {
        $r = $this->d->un('SELECT COALESCE(SUM(montant), 0) AS v FROM invest_ordres WHERE actif_id = ? AND cree_le >= ?',
            [$actifId, $t - 86400000]);

        return (int) ($r['v'] ?? 0);
    }

    /** Vue publique d'un actif (sans l'etat du joueur). */
    private function vueActif(array $a, int $t, string $pour = ''): array
    {
        $ro = (int) $a['reserve_oc'];
        $ra = (int) $a['reserve_actions'];
        $prix = self::prix($ro, $ra);

        return [
            'id' => (int) $a['id'],
            'symbole' => (string) $a['symbole'],
            'nom' => (string) $a['nom'],
            'description' => (string) $a['description'],
            'logo' => (string) $a['logo'],
            'systeme' => (string) $a['owner_uuid'] === '',
            /* Ce que CE joueur paiera au createur, en plus des frais. */
            'commission_pb' => $this->commissionPb((string) $a['owner_uuid'], $pour),
            'suspendu' => (int) $a['suspendu'] === 1,
            'cree_le' => (int) $a['cree_le'],
            'prix' => $prix,
            'variation_24h' => $this->variation24h((int) $a['id'], $prix, $t),
            'actions_total' => (int) $a['actions_total'],
            'actions_circulation' => (int) $a['actions_total'] - $ra,
            'capitalisation' => $prix * (int) $a['actions_total'],
            'volume_24h' => $this->volume24h((int) $a['id'], $t),
            /* Etat du pool, public : le launcher en tire une ESTIMATION du cout
               (meme formule), le serveur recalcule tout a l'execution. */
            'reserve_oc' => $ro,
            'reserve_actions' => $ra,
        ];
    }

    /** Position du joueur sur un actif : actions, prix de revient, valeur, +/-. */
    private function vuePosition(?array $pos, int $prix): ?array
    {
        if ($pos === null || (int) $pos['actions'] <= 0) {
            return null;
        }
        $actions = (int) $pos['actions'];
        $cout = (int) $pos['cout_total'];
        $valeur = $prix * $actions;
        $revient = intdiv($cout + intdiv($actions, 2), $actions);

        return [
            'actions' => $actions,
            'prix_revient' => $revient,
            'cout_total' => $cout,
            'valeur' => $valeur,
            'plus_value' => $valeur - $cout,
            'performance' => $cout > 0 ? intdiv(($valeur - $cout) * 1000, $cout) : 0,
        ];
    }

    private function tier(string $uuid, int $t): string
    {
        $a = $this->banque->etat($uuid, false);

        return (string) ($a['tier'] ?? 'basic');
    }

    private const RANG = ['basic' => 0, 'gold' => 1, 'black' => 2];

    private function peutCreer(string $uuid, int $t): array
    {
        $tier = $this->tier($uuid, $t);
        $min = (string) $this->c['creation']['min_tier'];
        $assezHaut = (self::RANG[$tier] ?? 0) >= (self::RANG[$min] ?? 99);
        $possedes = (int) ($this->d->un('SELECT COUNT(*) AS n FROM invest_actifs WHERE owner_uuid = ?', [$uuid])['n'] ?? 0);
        $max = (int) $this->c['creation']['max_par_joueur'];

        return [
            'autorise' => $assezHaut && $possedes < $max,
            'tier' => $tier,
            'tier_requis' => $min,
            'possede' => $possedes,
            'max' => $max,
        ];
    }

    /**
     * Etat complet pour l'interface : solde, marche, portefeuille, mes actifs,
     * limites. Lecture seule (transaction verrouillee pour un solde coherent).
     */
    public function consulter(array $id): array
    {
        return $this->d->transaction(function () use ($id) {
            $t = $this->maintenant();
            $this->banque->verrouiller([$id['uuid'] => $id['name']]);
            $uuid = $id['uuid'];
            $solde = $this->banque->courant($uuid);

            $positions = [];
            foreach ($this->d->tous('SELECT actif_id, actions, cout_total FROM invest_positions WHERE uuid = ? AND actions > 0', [$uuid]) as $p) {
                $positions[(int) $p['actif_id']] = $p;
            }

            $marche = [];
            $portefeuille = [];
            $valeurPortefeuille = 0;
            $coutPortefeuille = 0;
            foreach ($this->d->tous('SELECT * FROM invest_actifs ORDER BY symbole ASC') as $a) {
                $vue = $this->vueActif($a, $t, $uuid);
                $vue['spark'] = $this->courbe((int) $a['id'], '24h', $t, 32);
                $pos = $this->vuePosition($positions[(int) $a['id']] ?? null, $vue['prix']);
                if ($pos !== null) {
                    $vue['position'] = $pos;
                    $portefeuille[] = $vue;
                    $valeurPortefeuille += $pos['valeur'];
                    $coutPortefeuille += $pos['cout_total'];
                }
                $marche[] = $vue;
            }

            /* L'actif cree par le joueur, avec des COMPTES anonymes : combien
               de detenteurs, combien d'ordres. Jamais qui. */
            $mesActifs = [];
            foreach ($this->d->tous('SELECT * FROM invest_actifs WHERE owner_uuid = ? ORDER BY symbole ASC', [$uuid]) as $a) {
                $vue = $this->vueActif($a, $t, $uuid);
                $vue['detenteurs'] = (int) ($this->d->un(
                    'SELECT COUNT(*) AS n FROM invest_positions WHERE actif_id = ? AND actions > 0', [(int) $a['id']])['n'] ?? 0);
                $vue['ordres_total'] = (int) ($this->d->un(
                    "SELECT COUNT(*) AS n FROM invest_ordres WHERE actif_id = ? AND sens <> 'don'", [(int) $a['id']])['n'] ?? 0);
                $mesActifs[] = $vue;
            }

            return [200, [
                'ok' => true,
                'solde' => $solde,
                'config' => [
                    'frais_pb' => (int) $this->c['frais_pb'],
                    'commission_createur_pb' => (int) ($this->c['commission_createur_pb'] ?? 0),
                    'portefeuille_max_actifs' => (int) $this->c['portefeuille_max_actifs'],
                    'max_par_operation' => (int) $this->c['max_par_operation'],
                    'actions_pool_min' => (int) $this->c['actions_pool_min'],
                    'creation' => $this->c['creation'],
                ],
                'portefeuille' => [
                    'valeur' => $valeurPortefeuille,
                    'cout' => $coutPortefeuille,
                    'plus_value' => $valeurPortefeuille - $coutPortefeuille,
                    'performance' => $coutPortefeuille > 0
                        ? intdiv(($valeurPortefeuille - $coutPortefeuille) * 1000, $coutPortefeuille) : 0,
                    'utilises' => $this->placesPrises($uuid),
                    'offert' => $this->symboleOffert(),
                    'max' => (int) $this->c['portefeuille_max_actifs'],
                    'actifs' => $portefeuille,
                ],
                'marche' => $marche,
                'mes_actifs' => $mesActifs,
                'peut_creer' => $this->peutCreer($uuid, $t),
                'ordres' => $this->ordresJoueur($uuid),
                'actualites' => $this->actualites($marche, $t),
            ]];
        });
    }

    /** Les 50 derniers ordres du joueur, tous actifs confondus. */
    private function ordresJoueur(string $uuid): array
    {
        $lignes = $this->d->tous(
            'SELECT id, symbole, sens, actions, prix_unitaire, montant, frais, prix_marche_apres, statut, cree_le '
            .'FROM invest_ordres WHERE uuid = ? ORDER BY id DESC LIMIT 50', [$uuid]);

        return array_map(fn ($l) => [
            'id' => (int) $l['id'],
            'symbole' => (string) $l['symbole'],
            'sens' => (string) $l['sens'],
            'actions' => (int) $l['actions'],
            'prix_unitaire' => (int) $l['prix_unitaire'],
            'montant' => (int) $l['montant'],
            'frais' => (int) $l['frais'],
            'prix_apres' => (int) $l['prix_marche_apres'],
            'statut' => (string) $l['statut'],
            'date' => (int) $l['cree_le'],
        ], $lignes);
    }

    /** Seuil d'une « forte » variation sur 24 h, en pour-mille (50 = 5 %). */
    private const SEUIL_ACTU = 50;

    /**
     * Les actualites du marche, tirees UNIQUEMENT de ce qui s'est passe :
     * introductions en bourse, fortes variations sur 24 h, gros ordres
     * (anonymes : on ne nomme jamais l'investisseur), suspensions. Rien
     * d'invente : un marche calme n'a pas d'actualite, et l'interface le dit.
     */
    private function actualites(array $marche, int $t): array
    {
        $actus = [];
        $parId = [];
        foreach ($marche as $a) {
            $parId[$a['id']] = $a;
            if (! $a['systeme'] && $a['cree_le'] >= $t - 7 * 86400000) {
                $actus[] = ['type' => 'ipo', 'symbole' => $a['symbole'], 'nom' => $a['nom'],
                    'prix' => $a['prix'], 'date' => $a['cree_le']];
            }
            if ($a['suspendu']) {
                $actus[] = ['type' => 'suspension', 'symbole' => $a['symbole'], 'nom' => $a['nom'], 'date' => $t];
            }
            if ($a['variation_24h'] >= self::SEUIL_ACTU || $a['variation_24h'] <= -self::SEUIL_ACTU) {
                $actus[] = ['type' => $a['variation_24h'] > 0 ? 'hausse' : 'baisse', 'symbole' => $a['symbole'],
                    'nom' => $a['nom'], 'variation' => $a['variation_24h'], 'date' => $t];
            }
        }
        $gros = $this->d->tous(
            "SELECT actif_id, sens, actions, montant, cree_le FROM invest_ordres WHERE cree_le >= ? AND sens <> 'don' "
            .'ORDER BY montant DESC LIMIT 5', [$t - 86400000]);
        foreach ($gros as $o) {
            $a = $parId[(int) $o['actif_id']] ?? null;
            if ($a === null) {
                continue;
            }
            $actus[] = ['type' => 'ordre', 'sens' => (string) $o['sens'], 'symbole' => $a['symbole'], 'nom' => $a['nom'],
                'actions' => (int) $o['actions'], 'montant' => (int) $o['montant'], 'date' => (int) $o['cree_le']];
        }
        usort($actus, fn ($x, $y) => $y['date'] <=> $x['date']);

        return array_slice($actus, 0, 20);
    }

    /** Detail d'un actif : vue publique + position + courbe de prix + historique. */
    public function detail(array $id, array $b): array
    {
        $actifId = is_int($b['actif_id'] ?? null) ? (int) $b['actif_id'] : 0;
        if ($actifId <= 0) {
            return self::refus(400, 'actif_invalide');
        }
        $periode = (string) ($b['periode'] ?? '24h');

        return $this->d->transaction(function () use ($id, $actifId, $periode) {
            $t = $this->maintenant();
            $this->banque->verrouiller([$id['uuid'] => $id['name']]);
            $a = $this->d->un('SELECT * FROM invest_actifs WHERE id = ?', [$actifId]);
            if ($a === null) {
                return self::refus(404, 'actif_inconnu');
            }
            $vue = $this->vueActif($a, $t, $id['uuid']);
            $pos = $this->d->un('SELECT actif_id, actions, cout_total FROM invest_positions WHERE uuid = ? AND actif_id = ?',
                [$id['uuid'], $actifId]);
            $vue['position'] = $this->vuePosition($pos, $vue['prix']);
            $vue['courbe'] = $this->courbe($actifId, $periode, $t);
            $vue['historique'] = $this->historiqueActif($id['uuid'], $actifId);

            return [200, ['ok' => true, 'actif' => $vue]];
        });
    }

    private const PERIODES = ['1h' => 3600000, '24h' => 86400000, '7j' => 604800000,
        '30j' => 2592000000, '1an' => 31536000000, 'tout' => 0];

    /**
     * Points de prix sur la periode, au plus $max, du plus ancien au plus
     * recent. Le dernier prix connu AVANT la fenetre ouvre la courbe : sans
     * lui, un actif calme depuis deux jours n'aurait aucun point sur 24 h.
     */
    private function courbe(int $actifId, string $periode, int $t, int $max = 200): array
    {
        $fenetre = self::PERIODES[$periode] ?? self::PERIODES['24h'];
        $depuis = $fenetre > 0 ? $t - $fenetre : 0;
        $lignes = $this->d->tous(
            'SELECT prix, horodatage FROM invest_prix WHERE actif_id = ? AND horodatage >= ? ORDER BY horodatage ASC',
            [$actifId, $depuis]);
        if ($depuis > 0) {
            $avant = $this->d->un(
                'SELECT prix FROM invest_prix WHERE actif_id = ? AND horodatage < ? ORDER BY horodatage DESC LIMIT 1',
                [$actifId, $depuis]);
            if ($avant !== null) {
                array_unshift($lignes, ['prix' => $avant['prix'], 'horodatage' => $depuis]);
            }
        }
        $n = count($lignes);
        if ($n > $max) {
            $pas = (int) ceil($n / $max);
            $reduit = [];
            for ($i = 0; $i < $n; $i += $pas) {
                $reduit[] = $lignes[$i];
            }
            $reduit[] = $lignes[$n - 1];
            $lignes = $reduit;
        }

        return array_map(fn ($l) => ['t' => (int) $l['horodatage'], 'p' => (int) $l['prix']], $lignes);
    }

    private function historiqueActif(string $uuid, int $actifId): array
    {
        $lignes = $this->d->tous(
            'SELECT sens, actions, prix_unitaire, montant, frais, prix_marche_apres, statut, cree_le '
            .'FROM invest_ordres WHERE uuid = ? AND actif_id = ? ORDER BY id DESC LIMIT 40',
            [$uuid, $actifId]);

        return array_map(fn ($l) => [
            'sens' => (string) $l['sens'],
            'actions' => (int) $l['actions'],
            'prix_unitaire' => (int) $l['prix_unitaire'],
            'montant' => (int) $l['montant'],
            'frais' => (int) $l['frais'],
            'prix_apres' => (int) $l['prix_marche_apres'],
            'statut' => (string) $l['statut'],
            'date' => (int) $l['cree_le'],
        ], $lignes);
    }

    /* ------------------------------------------------------------------ */
    /* Operations                                                         */
    /* ------------------------------------------------------------------ */

    private function tropRapide(string $uuid): bool
    {
        $fenetre = intdiv($this->maintenant(), 60000);
        $cle = 'invest:'.substr(hash('sha256', $uuid), 0, 32).':'.$fenetre;
        $sql = $this->d->mysql()
            ? 'INSERT INTO debits (cle, compteur, fenetre) VALUES (?, 1, ?) ON DUPLICATE KEY UPDATE compteur = compteur + 1'
            : 'INSERT INTO debits (cle, compteur, fenetre) VALUES (?, 1, ?) ON CONFLICT(cle) DO UPDATE SET compteur = compteur + 1';
        $this->d->executer($sql, [$cle, $fenetre]);
        $n = (int) ($this->d->un('SELECT compteur FROM debits WHERE cle = ?', [$cle])['compteur'] ?? 0);

        return $n > (int) $this->c['operations_par_minute'];
    }

    private function dejaFait(string $cle): ?array
    {
        $r = $this->d->un('SELECT actions, montant, frais, prix_marche_apres, statut FROM invest_ordres WHERE idempotency_key = ?', [$cle]);

        return $r === null ? null : [
            'ok' => true, 'rejoue' => true, 'actions' => (int) $r['actions'], 'montant' => (int) $r['montant'],
            'frais' => (int) $r['frais'], 'prix_apres' => (int) $r['prix_marche_apres'], 'statut' => (string) $r['statut'],
        ];
    }

    private static function refus(int $statut, string $code, array $plus = []): array
    {
        return [$statut, ['ok' => false, 'error' => $code] + $plus];
    }

    /** Verrouille et relit l'actif dans la transaction (prix a jour, pas de course). */
    private function actifVerrou(int $actifId): ?array
    {
        return $this->d->un('SELECT * FROM invest_actifs WHERE id = ?'.$this->d->pourMaj(), [$actifId]);
    }

    private function quantite(mixed $v): ?int
    {
        if (! is_int($v) || $v <= 0 || $v > (int) $this->c['max_par_operation']) {
            return null;
        }

        return $v;
    }

    /**
     * Achat de q actions. Partiel autorise si `partiel` est vrai : on achete
     * alors le maximum que le solde et le pool permettent. Les frais s'ajoutent
     * au cout ; l'OC paye entre dans le pool (reserve_oc), rien n'est cree.
     */
    public function acheter(array $id, array $b): array
    {
        $q = $this->quantite($b['actions'] ?? null);
        if ($q === null) {
            return self::refus(400, 'quantite_invalide');
        }
        $actifId = is_int($b['actif_id'] ?? null) ? (int) $b['actif_id'] : 0;
        if ($actifId <= 0) {
            return self::refus(400, 'actif_invalide');
        }
        $cle = Banque::cle($id['uuid'], $b['idempotency_key'] ?? null);
        if ($cle === null) {
            return self::refus(400, 'cle_idempotence_invalide');
        }
        $partiel = ($b['partiel'] ?? false) === true;
        if ($this->tropRapide($id['uuid'])) {
            return self::refus(429, 'trop_d_operations');
        }

        $createur = $this->createur($actifId);
        $joueurs = $this->aVerrouiller($id, $createur, $this->pseudoDe($createur));

        return $this->d->transaction(function () use ($id, $q, $actifId, $cle, $partiel, $createur, $joueurs) {
            $t = $this->maintenant();
            $uuid = $id['uuid'];
            $this->banque->verrouiller($joueurs);
            $rejoue = $this->dejaFait($cle);
            if ($rejoue !== null) {
                return [200, $rejoue + ['solde' => $this->banque->courant($uuid)]];
            }
            if ($this->banque->estGele($uuid)) {
                return self::refus(403, 'compte_gele');
            }
            $a = $this->actifVerrou($actifId);
            if ($a === null) {
                return self::refus(404, 'actif_inconnu');
            }
            if ((int) $a['suspendu'] === 1) {
                return self::refus(409, 'actif_suspendu');
            }

            $ro = (int) $a['reserve_oc'];
            $ra = (int) $a['reserve_actions'];
            $dispoPool = $ra - (int) $this->c['actions_pool_min'];
            if ($dispoPool < 1) {
                return self::refus(409, 'liquidite_insuffisante');
            }

            // Limite d'actifs detenus : un actif NON encore detenu prend une place.
            $pos = $this->d->un('SELECT actions, cout_total FROM invest_positions WHERE uuid = ? AND actif_id = ?', [$uuid, $actifId]);
            $dejaDetenu = $pos !== null && (int) $pos['actions'] > 0;
            if (! $dejaDetenu && (string) $a['symbole'] !== $this->symboleOffert()) {
                $distincts = $this->placesPrises($uuid);
                if ($distincts >= (int) $this->c['portefeuille_max_actifs']) {
                    return self::refus(409, 'portefeuille_plein', ['max' => (int) $this->c['portefeuille_max_actifs']]);
                }
            }

            $solde = $this->banque->courant($uuid);
            $com = $this->commissionPb($createur, $uuid);
            $qExec = $q;
            $statut = 'execute';
            if ($q > $dispoPool) {
                // Le pool n'a pas assez d'actions : partiel seulement si le joueur l'accepte.
                if (! $partiel) {
                    return self::refus(409, 'liquidite_insuffisante', ['disponible' => $dispoPool]);
                }
                $qExec = $dispoPool;
                $statut = 'partiel';
            }

            $base = self::coutAchat($ro, $qExec, $ra);
            $frais = $this->frais($base);
            $commission = $this->frais($base, $com);
            $total = $base + $frais + $commission;
            if ($total > $solde) {
                if (! $partiel) {
                    return self::refus(409, 'solde_insuffisant', ['manque' => $total - $solde, 'solde' => $solde]);
                }
                $qExec = $this->maxAchat($ro, $ra, $solde, $com);
                if ($qExec < 1) {
                    return self::refus(409, 'solde_insuffisant', ['manque' => $total - $solde, 'solde' => $solde]);
                }
                $statut = 'partiel';
                $base = self::coutAchat($ro, $qExec, $ra);
                $frais = $this->frais($base);
                $commission = $this->frais($base, $com);
                $total = $base + $frais + $commission;
            }

            $nouveauRo = $ro + $total - $commission;  // cout et frais ; la commission va au createur
            $nouveauRa = $ra - $qExec;
            $prixApres = self::prix($nouveauRo, $nouveauRa);

            // Debit du compte courant + ligne de grand livre (idempotente).
            $this->debiter($uuid, $total, $t, $cle, 'invest_achat', (string) $a['symbole']);
            $this->verserCommission($createur, $commission, $t, $cle, (string) $a['symbole']);

            $this->d->executer('UPDATE invest_actifs SET reserve_oc = ?, reserve_actions = ? WHERE id = ?',
                [$nouveauRo, $nouveauRa, $actifId]);

            $actions = ($pos !== null ? (int) $pos['actions'] : 0) + $qExec;
            $cout = ($pos !== null ? (int) $pos['cout_total'] : 0) + $total;
            $this->d->remplacer('invest_positions',
                ['uuid' => $uuid, 'actif_id' => $actifId, 'actions' => $actions, 'cout_total' => $cout],
                ['uuid', 'actif_id']);

            $prixUnit = intdiv($total + intdiv($qExec, 2), $qExec);
            $this->journaliserOrdre($uuid, $id['name'], $a, 'achat', $qExec, $prixUnit, $base, $frais + $commission, $prixApres, $statut, $t, $cle);
            $this->d->inserer('invest_prix', ['actif_id' => $actifId, 'prix' => $prixApres, 'horodatage' => $t]);
            Relais::ecrireMouvement($this->d, $uuid, $id['name'], -$total, 'invest',
                'achat '.$qExec.' '.$a['symbole'], 'invest', $t);

            return [200, [
                'ok' => true, 'actions' => $qExec, 'montant' => $base, 'frais' => $frais + $commission,
                'commission' => $commission, 'total' => $total,
                'prix_unitaire' => $prixUnit, 'prix_apres' => $prixApres, 'statut' => $statut,
                'solde' => $solde - $total,
            ]];
        });
    }

    /** Vente de q actions detenues. Le pool rend des OC (moins les frais). */
    public function vendre(array $id, array $b): array
    {
        $q = $this->quantite($b['actions'] ?? null);
        if ($q === null) {
            return self::refus(400, 'quantite_invalide');
        }
        $actifId = is_int($b['actif_id'] ?? null) ? (int) $b['actif_id'] : 0;
        if ($actifId <= 0) {
            return self::refus(400, 'actif_invalide');
        }
        $cle = Banque::cle($id['uuid'], $b['idempotency_key'] ?? null);
        if ($cle === null) {
            return self::refus(400, 'cle_idempotence_invalide');
        }
        $partiel = ($b['partiel'] ?? false) === true;
        if ($this->tropRapide($id['uuid'])) {
            return self::refus(429, 'trop_d_operations');
        }

        $createur = $this->createur($actifId);
        $joueurs = $this->aVerrouiller($id, $createur, $this->pseudoDe($createur));

        return $this->d->transaction(function () use ($id, $q, $actifId, $cle, $partiel, $createur, $joueurs) {
            $t = $this->maintenant();
            $uuid = $id['uuid'];
            $this->banque->verrouiller($joueurs);
            $rejoue = $this->dejaFait($cle);
            if ($rejoue !== null) {
                return [200, $rejoue + ['solde' => $this->banque->courant($uuid)]];
            }
            if ($this->banque->estGele($uuid)) {
                return self::refus(403, 'compte_gele');
            }
            $a = $this->actifVerrou($actifId);
            if ($a === null) {
                return self::refus(404, 'actif_inconnu');
            }

            $pos = $this->d->un('SELECT actions, cout_total FROM invest_positions WHERE uuid = ? AND actif_id = ?', [$uuid, $actifId]);
            $detenu = $pos !== null ? (int) $pos['actions'] : 0;
            if ($detenu < 1) {
                return self::refus(409, 'rien_a_vendre');
            }
            $qExec = $q;
            $statut = 'execute';
            if ($qExec > $detenu) {
                if (! $partiel) {
                    return self::refus(409, 'actions_insuffisantes', ['detenu' => $detenu]);
                }
                $qExec = $detenu;
                $statut = 'partiel';
            }

            $ro = (int) $a['reserve_oc'];
            $ra = (int) $a['reserve_actions'];
            $base = self::produitVente($ro, $qExec, $ra);
            $frais = $this->frais($base);
            $commission = min($this->frais($base, $this->commissionPb($createur, $uuid)), max(0, $base - $frais));
            $net = max(0, $base - $frais - $commission);

            /* Le pool ne rend que ce que le joueur touche : les frais y
               restent. Solde du joueur + reserve du pool est donc conserve,
               a l'OC pres, dans les deux sens. */
            $nouveauRo = $ro - $net - $commission;
            $nouveauRa = $ra + $qExec;
            $prixApres = self::prix($nouveauRo, $nouveauRa);

            $solde = $this->banque->courant($uuid);
            $this->crediter($uuid, $net, $t, $cle, 'invest_vente', (string) $a['symbole']);
            $this->verserCommission($createur, $commission, $t, $cle, (string) $a['symbole']);

            $this->d->executer('UPDATE invest_actifs SET reserve_oc = ?, reserve_actions = ? WHERE id = ?',
                [$nouveauRo, $nouveauRa, $actifId]);

            // Prix de revient : on retire la part vendue au prorata des actions.
            $actions = $detenu - $qExec;
            $coutAvant = (int) $pos['cout_total'];
            $cout = $actions <= 0 ? 0 : intdiv($coutAvant * $actions, $detenu);
            if ($actions <= 0) {
                $this->d->executer('DELETE FROM invest_positions WHERE uuid = ? AND actif_id = ?', [$uuid, $actifId]);
            } else {
                $this->d->executer('UPDATE invest_positions SET actions = ?, cout_total = ? WHERE uuid = ? AND actif_id = ?',
                    [$actions, $cout, $uuid, $actifId]);
            }

            $prixUnit = intdiv($net + intdiv($qExec, 2), $qExec);
            $this->journaliserOrdre($uuid, $id['name'], $a, 'vente', $qExec, $prixUnit, $base, $frais + $commission, $prixApres, $statut, $t, $cle);
            $this->d->inserer('invest_prix', ['actif_id' => $actifId, 'prix' => $prixApres, 'horodatage' => $t]);
            Relais::ecrireMouvement($this->d, $uuid, $id['name'], $net, 'invest',
                'vente '.$qExec.' '.$a['symbole'], 'invest', $t);

            return [200, [
                'ok' => true, 'actions' => $qExec, 'montant' => $base, 'frais' => $frais + $commission,
                'commission' => $commission, 'net' => $net,
                'prix_unitaire' => $prixUnit, 'prix_apres' => $prixApres, 'statut' => $statut,
                'solde' => $solde + $net,
            ]];
        });
    }

    /* ------------------------------------------------------------------ */
    /* Grand livre : debit/credit du compte courant, ligne idempotente    */
    /* ------------------------------------------------------------------ */

    private function debiter(string $uuid, int $montant, int $t, string $cle, string $type, string $detail): void
    {
        $avant = $this->banque->courant($uuid);
        $this->d->executer('UPDATE portefeuilles SET coins = ? WHERE uuid = ?', [$avant - $montant, $uuid]);
        $this->ligneLedger($type, $uuid, -$montant, $avant - $montant, $t, $detail, $cle);
    }

    private function crediter(string $uuid, int $montant, int $t, string $cle, string $type, string $detail): void
    {
        $avant = $this->banque->courant($uuid);
        $this->d->executer('UPDATE portefeuilles SET coins = ? WHERE uuid = ?', [$avant + $montant, $uuid]);
        $this->ligneLedger($type, $uuid, $montant, $avant + $montant, $t, $detail, $cle);
    }

    private function ligneLedger(string $type, string $uuid, int $montant, int $apres, int $t, string $detail, string $cle): void
    {
        $this->d->inserer('ledger', [
            'type' => $type, 'account_uuid' => $uuid, 'compte' => 'courant',
            'from_uuid' => '', 'to_uuid' => '', 'amount' => $montant, 'balance_after' => $apres,
            'detail' => mb_substr($detail, 0, 64), 'created_at' => $t, 'idempotency_key' => $cle,
        ]);
    }

    private function journaliserOrdre(string $uuid, string $pseudo, array $a, string $sens, int $actions,
        int $prixUnit, int $base, int $frais, int $prixApres, string $statut, int $t, string $cle): void
    {
        $this->d->inserer('invest_ordres', [
            'uuid' => $uuid, 'pseudo' => mb_substr($pseudo, 0, 32), 'actif_id' => (int) $a['id'],
            'symbole' => (string) $a['symbole'], 'sens' => $sens, 'actions' => $actions,
            'prix_unitaire' => $prixUnit, 'montant' => $base, 'frais' => $frais, 'prix_marche_apres' => $prixApres,
            'statut' => $statut, 'cree_le' => $t, 'idempotency_key' => $cle,
        ]);
    }

    /* ------------------------------------------------------------------ */
    /* Actions offertes                                                   */
    /* ------------------------------------------------------------------ */

    /** L'actif offert chaque mois, ou '' s'il n'y en a pas. */
    private function symboleOffert(): string
    {
        return (string) ($this->c['action_offerte']['actif'] ?? '');
    }

    /**
     * Verse au joueur son action du mois si elle ne l'a pas encore ete. Les
     * mois sans connexion ne se rattrapent pas. L'action sort du pool sans OC.
     */
    public function offrir(array $id): void
    {
        $symbole = $this->symboleOffert();
        $q = (int) ($this->c['action_offerte']['actions'] ?? 0);
        if ($symbole === '' || $q < 1) {
            return;
        }
        $uuid = $id['uuid'];
        $t = $this->maintenant();
        $cle = 'don:'.$symbole.':'.$uuid.':'.gmdate('Y-m', intdiv($t, 1000));
        if ($this->dejaFait($cle) !== null
            || $this->d->un('SELECT id FROM invest_actifs WHERE symbole = ?', [$symbole]) === null) {
            return;
        }
        $this->d->transaction(function () use ($id, $uuid, $symbole, $q, $t, $cle) {
            $this->banque->verrouiller([$uuid => $id['name']]);
            $a = $this->d->un('SELECT * FROM invest_actifs WHERE symbole = ?'.$this->d->pourMaj(), [$symbole]);
            if ($a === null || $this->dejaFait($cle) !== null || $this->banque->estGele($uuid)
                || (int) $a['suspendu'] === 1
                || (int) $a['reserve_actions'] - $q < (int) $this->c['actions_pool_min']) {
                return;
            }
            $actifId = (int) $a['id'];
            $ra = (int) $a['reserve_actions'] - $q;
            $prix = self::prix((int) $a['reserve_oc'], $ra);
            $pos = $this->d->un('SELECT actions, cout_total FROM invest_positions WHERE uuid = ? AND actif_id = ?', [$uuid, $actifId]);
            $this->d->executer('UPDATE invest_actifs SET reserve_actions = ? WHERE id = ?', [$ra, $actifId]);
            $this->d->remplacer('invest_positions', ['uuid' => $uuid, 'actif_id' => $actifId,
                'actions' => (int) ($pos['actions'] ?? 0) + $q, 'cout_total' => (int) ($pos['cout_total'] ?? 0)],
                ['uuid', 'actif_id']);
            $this->journaliserOrdre($uuid, $id['name'], $a, 'don', $q, 0, 0, 0, $prix, 'execute', $t, $cle);
            $this->d->inserer('invest_prix', ['actif_id' => $actifId, 'prix' => $prix, 'horodatage' => $t]);
        });
    }

    /** Actifs qui prennent une place dans le portefeuille (l'actif offert n'en prend pas). */
    private function placesPrises(string $uuid): int
    {
        return (int) ($this->d->un('SELECT COUNT(*) AS n FROM invest_positions p JOIN invest_actifs a ON a.id = p.actif_id '
            .'WHERE p.uuid = ? AND p.actions > 0 AND a.symbole <> ?', [$uuid, $this->symboleOffert()])['n'] ?? 0);
    }

    /* ------------------------------------------------------------------ */
    /* Creation et gestion d'un actif                                     */
    /* ------------------------------------------------------------------ */

    private const SYMBOLE = '/^[A-Z]{3,6}$/';

    public function creer(array $id, array $b): array
    {
        $uuid = $id['uuid'];
        $symbole = strtoupper(trim((string) ($b['symbole'] ?? '')));
        $nom = trim((string) ($b['nom'] ?? ''));
        $description = trim((string) ($b['description'] ?? ''));
        $logo = trim((string) ($b['logo'] ?? ''));
        $actions = $b['actions_total'] ?? null;
        $prix = $b['prix_initial'] ?? null;

        if (! preg_match(self::SYMBOLE, $symbole)) {
            return self::refus(400, 'symbole_invalide');
        }
        if ($nom === '' || mb_strlen($nom) > 48) {
            return self::refus(400, 'nom_invalide');
        }
        if (mb_strlen($description) > 255 || mb_strlen($logo) > 16) {
            return self::refus(400, 'champ_trop_long');
        }
        $cr = $this->c['creation'];
        if (! is_int($actions) || $actions < (int) $cr['actions_total_min'] || $actions > (int) $cr['actions_total_max']) {
            return self::refus(400, 'actions_invalides');
        }
        if (! is_int($prix) || $prix < (int) $cr['prix_initial_min'] || $prix > (int) $cr['prix_initial_max']) {
            return self::refus(400, 'prix_invalide');
        }
        if ($this->tropRapide($uuid)) {
            return self::refus(429, 'trop_d_operations');
        }

        return $this->d->transaction(function () use ($id, $uuid, $symbole, $nom, $description, $logo, $actions, $prix) {
            $t = $this->maintenant();
            $this->banque->verrouiller([$uuid => $id['name']]);
            if ($this->banque->estGele($uuid)) {
                return self::refus(403, 'compte_gele');
            }
            $droit = $this->peutCreer($uuid, $t);
            if (! $droit['autorise']) {
                return self::refus(403, $droit['possede'] >= $droit['max'] ? 'creation_limite' : 'creation_reservee',
                    ['tier_requis' => $droit['tier_requis'], 'max' => $droit['max']]);
            }
            if ($this->d->un('SELECT id FROM invest_actifs WHERE symbole = ?', [$symbole]) !== null) {
                return self::refus(409, 'symbole_pris');
            }
            $actifId = $this->d->inserer('invest_actifs', [
                'symbole' => $symbole, 'nom' => $nom, 'description' => $description, 'logo' => $logo,
                'owner_uuid' => $uuid, 'actions_total' => $actions, 'reserve_actions' => $actions,
                'reserve_oc' => $prix * $actions, 'suspendu' => 0, 'cree_le' => $t,
            ]);
            $this->d->inserer('invest_prix', ['actif_id' => $actifId, 'prix' => $prix, 'horodatage' => $t]);

            return [200, ['ok' => true, 'actif_id' => $actifId, 'symbole' => $symbole, 'prix' => $prix]];
        });
    }

    /**
     * Gestion par le proprietaire : seuls le nom, la description, le logo et la
     * suspension changent. Le symbole, le nombre total d'actions et le prix
     * initial sont figes a la creation (anti-abus). Suppression possible
     * seulement si personne d'autre ne detient d'actions (le pool est intact).
     */
    public function gerer(array $id, array $b): array
    {
        $uuid = $id['uuid'];
        $actifId = is_int($b['actif_id'] ?? null) ? (int) $b['actif_id'] : 0;
        if ($actifId <= 0) {
            return self::refus(400, 'actif_invalide');
        }
        $action = (string) ($b['action'] ?? '');

        return $this->d->transaction(function () use ($uuid, $actifId, $action, $b) {
            $a = $this->actifVerrou($actifId);
            if ($a === null) {
                return self::refus(404, 'actif_inconnu');
            }
            if ((string) $a['owner_uuid'] !== $uuid) {
                return self::refus(403, 'pas_proprietaire');
            }
            switch ($action) {
                case 'modifier':
                    $champs = [];
                    if (array_key_exists('nom', $b)) {
                        $nom = trim((string) $b['nom']);
                        if ($nom === '' || mb_strlen($nom) > 48) {
                            return self::refus(400, 'nom_invalide');
                        }
                        $champs['nom'] = $nom;
                    }
                    if (array_key_exists('description', $b)) {
                        $desc = trim((string) $b['description']);
                        if (mb_strlen($desc) > 255) {
                            return self::refus(400, 'champ_trop_long');
                        }
                        $champs['description'] = $desc;
                    }
                    if (array_key_exists('logo', $b)) {
                        $logo = trim((string) $b['logo']);
                        if (mb_strlen($logo) > 16) {
                            return self::refus(400, 'champ_trop_long');
                        }
                        $champs['logo'] = $logo;
                    }
                    if ($champs === []) {
                        return self::refus(400, 'rien_a_modifier');
                    }
                    $set = implode(', ', array_map(fn ($k) => $k.' = ?', array_keys($champs)));
                    $this->d->executer('UPDATE invest_actifs SET '.$set.' WHERE id = ?',
                        [...array_values($champs), $actifId]);

                    return [200, ['ok' => true]];

                case 'suspendre':
                case 'reprendre':
                    $this->d->executer('UPDATE invest_actifs SET suspendu = ? WHERE id = ?',
                        [$action === 'suspendre' ? 1 : 0, $actifId]);

                    return [200, ['ok' => true, 'suspendu' => $action === 'suspendre']];

                case 'supprimer':
                    $circulation = (int) $a['actions_total'] - (int) $a['reserve_actions'];
                    if ($circulation > 0) {
                        return self::refus(409, 'actif_detenu', ['circulation' => $circulation]);
                    }
                    self::archiver($this->d, $a, $this->maintenant());

                    return [200, ['ok' => true, 'supprime' => true]];

                default:
                    return self::refus(400, 'action_inconnue');
            }
        });
    }
}
