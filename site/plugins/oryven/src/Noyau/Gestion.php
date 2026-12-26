<?php

namespace Azuriom\Plugin\Oryven\Noyau;

use InvalidArgumentException;

/**
 * Ce que fait le panneau d'administration : licences, bannissements,
 * Ory Coins, cosmetiques, versions du launcher.
 *
 * Chaque operation laisse une ligne dans `actions_admin` : qui, quoi, sur
 * qui, pourquoi. Les refus prennent la forme d'une InvalidArgumentException
 * au message lisible, que le controleur affiche tel quel.
 */
final class Gestion
{
    /** @var callable(): int */
    private $horloge;

    /** @var callable(string): array */
    private $mojangNom;

    public function __construct(private Depot $d, private Catalogue $catalogue, private string $admin, array $options = [])
    {
        $this->horloge = $options['horloge'] ?? [Jetons::class, 'maintenantMs'];
        $this->mojangNom = $options['mojangNom'] ?? [Mojang::class, 'parNom'];
        $this->admin = mb_substr($admin !== '' ? $admin : 'admin', 0, 64);
    }

    private function maintenant(): int
    {
        return ($this->horloge)();
    }

    private function exiger(bool $condition, string $message): void
    {
        if (! $condition) {
            throw new InvalidArgumentException($message);
        }
    }

    private function joueurExistant(string $uuid): array
    {
        $this->exiger(Regles::estUuid($uuid), 'UUID invalide.');
        /* Avant toute transaction : une mise a niveau de table la fermerait. */
        $this->d->mettreANiveau();
        $j = $this->d->un('SELECT * FROM joueurs WHERE uuid = ?', [strtolower($uuid)]);
        $this->exiger($j !== null, 'Joueur inconnu.');

        return $j;
    }

    private function tracer(string $action, array $joueur, string $detail, string $motif = ''): void
    {
        $this->d->inserer('actions_admin', [
            'admin' => $this->admin, 'cible_uuid' => $joueur['uuid'] ?? '', 'cible_pseudo' => $joueur['pseudo'] ?? '',
            'action' => $action, 'detail' => mb_substr($detail, 0, 255), 'motif' => mb_substr($motif, 0, 255),
            'cree_le' => Regles::iso($this->maintenant()),
        ]);
    }

    /* ------------------------------------------------------------------ */
    /* Lecture                                                             */
    /* ------------------------------------------------------------------ */

    private const FILTRES = [
        'tous' => '1 = 1',
        'attente' => "j.banni = 0 AND (l.uuid IS NULL OR l.statut = 'en_attente')",
        /* Sans date, ou date pas encore passee : meme regle que
           Regles::estExpiree (AAAA-MM-JJ vaut jusqu'a 23:59:59Z, une date
           complete se compare a l'instant). Les deux ? : jour puis instant. */
        'actifs' => "j.banni = 0 AND l.statut = 'acceptee' AND l.actif = 1"
            ." AND (l.date_expiration IS NULL OR l.date_expiration = ''"
            .' OR (LENGTH(l.date_expiration) = 10 AND l.date_expiration >= ?)'
            .' OR (LENGTH(l.date_expiration) > 10 AND l.date_expiration > ?))',
        'refuses' => "l.statut = 'refusee'",
        'bannis' => 'j.banni = 1',
    ];

    /** Parametres des ? d'un filtre (seul « actifs » en a). */
    private function parametresFiltre(string $filtre): array
    {
        if ($filtre !== 'actifs') {
            return [];
        }
        $s = intdiv($this->maintenant(), 1000);

        return [gmdate('Y-m-d', $s), Regles::iso($this->maintenant())];
    }

    /** @return array{lignes: array, total: int} */
    public function lister(string $filtre = 'tous', string $recherche = '', int $page = 1, int $parPage = 50): array
    {
        $filtre = isset(self::FILTRES[$filtre]) ? $filtre : 'tous';
        $where = self::FILTRES[$filtre];
        $p = $this->parametresFiltre($filtre);
        $recherche = trim($recherche);
        if ($recherche !== '') {
            /* « ! » comme caractere d'echappement : l'antislash n'a pas le meme
               sens dans une chaine MySQL et dans une chaine SQLite. */
            $where .= " AND (j.pseudo LIKE ? ESCAPE '!' OR j.uuid LIKE ? ESCAPE '!')";
            $motif = '%'.str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $recherche).'%';
            array_push($p, $motif, $motif);
        }
        $base = ' FROM joueurs j LEFT JOIN licences l ON l.uuid = j.uuid LEFT JOIN portefeuilles w ON w.uuid = j.uuid WHERE '.$where;

        $total = (int) ($this->d->un('SELECT COUNT(*) AS n'.$base, $p)['n'] ?? 0);
        $page = max(1, $page);
        $lignes = $this->d->tous(
            'SELECT j.uuid, j.pseudo, j.derniere_vue, j.tentatives, j.banni, j.motif_ban,'
            .' l.uuid AS licence_uuid, l.statut, l.actif, l.date_expiration, l.licence, l.admin, w.coins'
            .$base.' ORDER BY COALESCE(j.derniere_vue, \'\') DESC, j.pseudo LIMIT '.(int) $parPage.' OFFSET '.(int) (($page - 1) * $parPage),
            $p);

        $t = $this->maintenant();
        foreach ($lignes as &$l) {
            $lic = $l['licence_uuid'] === null ? null : $l;
            $l['etat'] = (int) $l['banni'] === 1 ? 'banned' : Regles::etatLicence($lic, $t);
            $l['coins'] = (int) ($l['coins'] ?? 0);
        }

        return ['lignes' => $lignes, 'total' => $total];
    }

    public function compteurs(): array
    {
        $r = [];
        foreach (array_keys(self::FILTRES) as $f) {
            $r[$f] = (int) ($this->d->un('SELECT COUNT(*) AS n FROM joueurs j LEFT JOIN licences l ON l.uuid = j.uuid WHERE '
                .self::FILTRES[$f], $this->parametresFiltre($f))['n'] ?? 0);
        }

        return $r;
    }

    public function fiche(string $uuid): ?array
    {
        if (! Regles::estUuid($uuid)) {
            return null;
        }
        $uuid = strtolower($uuid);
        $j = $this->d->un('SELECT * FROM joueurs WHERE uuid = ?', [$uuid]);
        if ($j === null) {
            return null;
        }
        $lic = $this->d->un('SELECT * FROM licences WHERE uuid = ?', [$uuid]);
        $t = $this->maintenant();
        $this->d->mettreANiveau();
        $banque = $this->d->un('SELECT * FROM accounts WHERE uuid = ?', [$uuid]);
        $modules = $this->d->tous('SELECT * FROM account_modules WHERE uuid = ? AND expires_at > ? ORDER BY module', [$uuid, $t]);

        $possedes = $this->d->tous('SELECT * FROM cosmetiques WHERE uuid = ? ORDER BY acquis_le DESC', [$uuid]);
        foreach ($possedes as &$c) {
            $p = $this->catalogue->piece($c['cosmetic_id']);
            $c['nom'] = $p['name'] ?? $c['cosmetic_id'];
            $c['emplacement'] = $p['slot'] ?? '?';
        }

        return [
            'joueur' => $j,
            'licence' => $lic,
            'etat' => (int) $j['banni'] === 1 ? 'banned' : Regles::etatLicence($lic, $t),
            'portefeuille' => $this->d->un('SELECT * FROM portefeuilles WHERE uuid = ?', [$uuid]),
            'banque' => $banque,
            'banque_modules' => $modules,
            'gele' => $banque !== null && (int) ($banque['gele'] ?? 0) === 1,
            'cosmetiques' => $possedes,
            'transactions' => $this->d->tous('SELECT * FROM transactions WHERE uuid = ? ORDER BY id DESC LIMIT 50', [$uuid]),
            'connexions' => $this->d->tous('SELECT * FROM connexions WHERE uuid = ? ORDER BY id DESC LIMIT 30', [$uuid]),
            'actions' => $this->d->tous('SELECT * FROM actions_admin WHERE cible_uuid = ? ORDER BY id DESC LIMIT 50', [$uuid]),
            'amis' => (int) ($this->d->un("SELECT COUNT(*) AS n FROM amities WHERE status = 'accepted' AND (requester_id = ? OR addressee_id = ?)",
                [$uuid, $uuid])['n'] ?? 0),
            'dgfo' => Dgfo::permissionsBrutes($this->d, $uuid),
            'en_ligne' => $this->d->un('SELECT version, server FROM presences WHERE uuid = ? AND expire > ?', [$uuid, $t]),
        ];
    }

    /* ------------------------------------------------------------------ */
    /* Joueurs et licences                                                 */
    /* ------------------------------------------------------------------ */

    /** Ajoute un joueur qui n'a jamais lance le launcher, pour lui accorder une licence d'avance. */
    public function ajouterParPseudo(string $pseudo): string
    {
        $pseudo = trim($pseudo);
        $this->d->mettreANiveau();
        $this->exiger(Regles::estPseudo($pseudo), 'Pseudo Minecraft invalide (3 a 16 lettres, chiffres ou _).');
        $r = ($this->mojangNom)($pseudo);
        $this->exiger($r['statut'] !== 204 && $r['statut'] !== 404, 'Aucun compte Minecraft ne porte ce pseudo.');
        $this->exiger($r['statut'] >= 200 && $r['statut'] < 300, 'Mojang ne repond pas, reessaie dans un instant.');
        $doc = json_decode((string) $r['corps'], true);
        $uuid = Regles::uuidCanonique($doc['id'] ?? '');
        $this->exiger($uuid !== '', 'Reponse de Mojang illisible.');
        $nom = mb_substr((string) ($doc['name'] ?? $pseudo), 0, 32);

        if ($this->d->insererSiAbsent('joueurs', ['uuid' => $uuid, 'pseudo' => $nom, 'tentatives' => 0, 'banni' => 0])) {
            $this->tracer('ajout', ['uuid' => $uuid, 'pseudo' => $nom], 'joueur ajoute a la main');
        }

        return $uuid;
    }

    /**
     * Licence : statut, actif, nom, expiration, droit d'administration.
     *
     * Rappel de la regle (Regles::licenceValide) : une licence ne vaut que si
     * statut = acceptee ET actif ET non expiree. « Accorder » pose donc les
     * deux d'un coup ; le formulaire detaille reste disponible.
     */
    public function reglerLicence(string $uuid, array $champs, string $motif = ''): void
    {
        $j = $this->joueurExistant($uuid);
        $statut = (string) ($champs['statut'] ?? 'acceptee');
        $this->exiger(in_array($statut, ['acceptee', 'en_attente', 'refusee'], true), 'Statut de licence inconnu.');
        $expiration = trim((string) ($champs['date_expiration'] ?? ''));
        $this->exiger($expiration === '' || preg_match('/^\d{4}-\d{2}-\d{2}$/', $expiration) === 1,
            'Date d\'expiration attendue au format AAAA-MM-JJ, ou vide pour illimitee.');
        $nom = trim((string) ($champs['licence'] ?? '')) ?: 'Standard';
        $this->exiger(mb_strlen($nom) <= 64, 'Nom de licence trop long.');

        $avant = $this->d->un('SELECT * FROM licences WHERE uuid = ?', [$j['uuid']]);
        $iso = Regles::iso($this->maintenant());
        $ligne = [
            'uuid' => $j['uuid'],
            'pseudo' => $j['pseudo'],
            'licence' => $nom,
            'statut' => $statut,
            'actif' => ! empty($champs['actif']) ? 1 : 0,
            'date_expiration' => $expiration === '' ? null : $expiration,
            'motif_refus' => $statut === 'refusee' ? (mb_substr(trim((string) ($champs['motif_refus'] ?? '')), 0, 255) ?: null) : null,
            'admin' => ! empty($champs['admin']) ? 1 : 0,
            'derniere_connexion' => $avant['derniere_connexion'] ?? null,
            'cree_le' => $avant['cree_le'] ?? $iso,
            'maj_le' => $iso,
        ];
        $this->d->remplacer('licences', $ligne, ['uuid']);

        $this->tracer('licence', $j, sprintf('statut=%s actif=%d licence=%s expiration=%s admin=%d',
            $statut, $ligne['actif'], $nom, $expiration ?: 'illimitee', $ligne['admin']), $motif);
    }

    public function accorder(string $uuid, string $motif = ''): void
    {
        $avant = $this->d->un('SELECT * FROM licences WHERE uuid = ?', [strtolower($uuid)]);
        /* Une date deja passee est abandonnee : la reprendre laisserait la
           licence « accordee » mais expiree, donc toujours refusee. */
        $expiration = (string) ($avant['date_expiration'] ?? '');
        if (Regles::estExpiree($expiration, $this->maintenant())) {
            $expiration = '';
        }
        /* Une ancienne date ISO complete encore valable : reglerLicence
           n'accepte que AAAA-MM-JJ, on garde le jour. */
        if (preg_match('/^\d{4}-\d{2}-\d{2}T/', $expiration) === 1) {
            $expiration = substr($expiration, 0, 10);
        }
        $this->reglerLicence($uuid, [
            'statut' => 'acceptee', 'actif' => true,
            'licence' => $avant['licence'] ?? 'Standard',
            'date_expiration' => $expiration,
            'admin' => (int) ($avant['admin'] ?? 0) === 1,
        ], $motif);
    }

    public function refuser(string $uuid, string $motif = ''): void
    {
        $avant = $this->d->un('SELECT * FROM licences WHERE uuid = ?', [strtolower($uuid)]);
        /* Meme reprise de date qu'accorder() : une ancienne date ISO complete
           etait refusee par reglerLicence (AAAA-MM-JJ seulement), et le
           bouton « Refuser » levait une erreur de format sur une licence
           que l'administrateur n'avait jamais datee lui-meme. */
        $expiration = (string) ($avant['date_expiration'] ?? '');
        if (preg_match('/^\d{4}-\d{2}-\d{2}T/', $expiration) === 1) {
            $expiration = substr($expiration, 0, 10);
        } elseif ($expiration !== '' && preg_match('/^\d{4}-\d{2}-\d{2}$/', $expiration) !== 1) {
            $expiration = '';
        }
        $this->reglerLicence($uuid, [
            'statut' => 'refusee', 'actif' => false,
            'licence' => $avant['licence'] ?? 'Standard',
            'date_expiration' => $expiration,
            'motif_refus' => $motif, 'admin' => false,
        ], $motif);
    }

    /**
     * Bannit le compte Microsoft : le launcher refuse de lancer le jeu
     * (check-license repond « banned »), et un serveur equipe du plugin le
     * refuse aussi. Le bannissement prime sur une licence encore active.
     */
    public function bannir(string $uuid, string $motif): void
    {
        $j = $this->joueurExistant($uuid);
        $motif = mb_substr(trim($motif), 0, 255);
        $this->exiger($motif !== '', 'Indique un motif : il est montre au joueur.');
        $this->d->executer('UPDATE joueurs SET banni = 1, motif_ban = ?, banni_le = ? WHERE uuid = ?',
            [$motif, Regles::iso($this->maintenant()), $j['uuid']]);
        $this->d->executer('DELETE FROM presences WHERE uuid = ?', [$j['uuid']]);
        $this->tracer('bannissement', $j, 'compte banni', $motif);
    }

    public function debannir(string $uuid, string $motif = ''): void
    {
        $j = $this->joueurExistant($uuid);
        $this->d->executer('UPDATE joueurs SET banni = 0, motif_ban = NULL, banni_le = NULL WHERE uuid = ?', [$j['uuid']]);
        $this->tracer('debannissement', $j, 'bannissement leve', $motif);
    }

    /**
     * Gele le compte en banque : plus aucune operation (envoi, reception,
     * epargne, abonnement, module) n'est acceptee tant qu'il est gele. Le ban
     * empeche de lancer le jeu ; le gel ne touche QUE la banque.
     *
     * Le compte est ouvert proprement au besoin (ligne « ouverture » qui
     * reprend le solde), pour que le gel survive au premier passage en banque.
     */
    public function geler(string $uuid, string $motif): void
    {
        $j = $this->joueurExistant($uuid);
        $motif = mb_substr(trim($motif), 0, 255);
        $this->exiger($motif !== '', 'Indique un motif : il est trace.');

        $this->d->transaction(function () use ($j, $motif) {
            $t = $this->maintenant();
            $this->d->mettreANiveau();
            Relais::creerPortefeuille($this->d, $j['uuid'], $j['pseudo'], $t);
            $w = $this->d->un('SELECT coins FROM portefeuilles WHERE uuid = ?'.$this->d->pourMaj(), [$j['uuid']]);
            $coins = (int) ($w['coins'] ?? 0);
            /* Ouvre le compte (ligne « ouverture ») s'il ne l'etait pas, sans
               mouvement puisque le solde ne change pas. */
            Banque::journaliserCourant($this->d, $j['uuid'], $coins, $coins, 'ouverture', '', $t);
            Dgfo::appliquerGel($this->d, $j, true, $motif, $t, ['agent_pseudo' => $this->admin]);
            $this->tracer('gel', $j, 'compte banque gele', $motif);
        });
    }

    public function degeler(string $uuid, string $motif = ''): void
    {
        $j = $this->joueurExistant($uuid);
        $this->d->mettreANiveau();
        $this->d->transaction(function () use ($j, $motif) {
            Dgfo::appliquerGel($this->d, $j, false, $motif, $this->maintenant(), ['agent_pseudo' => $this->admin]);
            $this->tracer('degel', $j, 'compte banque degele', $motif);
        });
    }

    /**
     * Permissions DGFO d'un joueur (voir Dgfo.php). Seul ce panneau les
     * accorde : aucune route du relais ne permet de les modifier.
     */
    public function reglerDgfo(string $uuid, array $permissions, string $motif = ''): void
    {
        $j = $this->joueurExistant($uuid);
        $choisies = array_values(array_intersect(Dgfo::PERMISSIONS, array_map('strval', $permissions)));
        $this->d->transaction(function () use ($j, $choisies, $motif) {
            $avant = Dgfo::permissionsBrutes($this->d, $j['uuid']);
            Dgfo::accorder($this->d, $j, $choisies, $this->admin, trim($motif), $this->maintenant());
            $this->tracer('dgfo', $j, 'permissions DGFO : '.($choisies ? implode(', ', $choisies) : 'aucune')
                .' (avant : '.($avant ? implode(', ', $avant) : 'aucune').')', $motif);
        });
    }

    /**
     * Efface toutes les donnees d'un joueur (demande RGPD).
     *
     * Un joueur BANNI garde une ligne : son UUID, le motif et la date du ban,
     * rien d'autre. Sans elle, demander l'effacement suffirait a revenir ;
     * la conserver releve de l'interet legitime. Tout le reste part :
     * licence, coins, mouvements, cosmetiques, amities, lancements,
     * presence, jetons en cache. Le journal d'administration garde la trace
     * des actions passees, mais sans le pseudo.
     *
     * @return bool true si une trace de bannissement a ete conservee
     */
    public function effacer(string $uuid, string $motif = ''): bool
    {
        $j = $this->joueurExistant($uuid);
        $id = $j['uuid'];
        $banni = (int) $j['banni'] === 1;

        $this->d->transaction(function () use ($id, $banni, $motif) {
            self::effacerDonnees($this->d, $id, $banni);
            $this->tracer('effacement', ['uuid' => $id, 'pseudo' => ''],
                $banni ? 'donnees effacees, trace du bannissement conservee' : 'toutes les donnees effacees', $motif);
        });

        return $banni;
    }

    /**
     * Toutes les donnees d'un joueur, pour repondre a une demande d'acces ou
     * de portabilite (RGPD, articles 15 et 20). Rien d'interne : ni jetons,
     * ni empreintes, ni reglages du relais.
     */
    public function exporter(string $uuid): array
    {
        $j = $this->joueurExistant($uuid);
        $id = $j['uuid'];
        $this->tracer('export', $j, 'export des donnees (demande d\'acces)');

        $this->d->mettreANiveau();

        return [
            'genere_le' => Regles::iso($this->maintenant()),
            'responsable' => 'Oryven Client - oryvenclient@gmail.com',
            'joueur' => $j,
            'licence' => $this->d->un('SELECT * FROM licences WHERE uuid = ?', [$id]),
            'portefeuille' => $this->d->un('SELECT uuid, pseudo, coins, playtime_ms, last_claim_at FROM portefeuilles WHERE uuid = ?', [$id]),
            'banque_compte' => $this->d->un('SELECT * FROM accounts WHERE uuid = ?', [$id]),
            'banque_journal' => $this->d->tous('SELECT type, compte, amount, balance_after, detail, created_at FROM ledger WHERE account_uuid = ? ORDER BY id', [$id]),
            'banque_modules' => $this->d->tous('SELECT * FROM account_modules WHERE uuid = ? ORDER BY module', [$id]),
            'invest_positions' => $this->d->tous('SELECT actif_id, actions, cout_total FROM invest_positions WHERE uuid = ? ORDER BY actif_id', [$id]),
            'invest_ordres' => $this->d->tous('SELECT symbole, sens, actions, montant, frais, statut, cree_le FROM invest_ordres WHERE uuid = ? ORDER BY id', [$id]),
            'messages' => $this->d->tous('SELECT de_uuid, a_uuid, texte, cree_ms FROM messages WHERE de_uuid = ? OR a_uuid = ? ORDER BY id', [$id, $id]),
            'groupes' => $this->d->tous('SELECT groupe_id, pseudo, rejoint_ms FROM groupe_membres WHERE uuid = ? ORDER BY groupe_id', [$id]),
            'mouvements_ory_coins' => $this->d->tous('SELECT montant, type, description, cree_le FROM transactions WHERE uuid = ? ORDER BY id', [$id]),
            'cosmetiques' => $this->d->tous('SELECT cosmetic_id, origine, acquis_le FROM cosmetiques WHERE uuid = ? ORDER BY acquis_le', [$id]),
            'amities' => $this->d->tous('SELECT requester_id, requester_pseudo, addressee_id, addressee_pseudo, status, cree_le FROM amities WHERE requester_id = ? OR addressee_id = ?', [$id, $id]),
            'lancements' => $this->d->tous('SELECT horodatage, resultat, licence_au_moment FROM connexions WHERE uuid = ? ORDER BY id', [$id]),
            'operations_dgfo' => $this->d->tous('SELECT uid, type, montant, detail, motif, cree_le FROM dgfo_operations WHERE cible_uuid = ? ORDER BY id', [$id]),
            'presence' => $this->d->un('SELECT name, version, server, seen FROM presences WHERE uuid = ?', [$id]),
        ];
    }

    /**
     * Le coeur de l'effacement, partage avec la purge automatique du relais
     * (comptes inactifs depuis trois ans). A appeler dans une transaction.
     */
    public static function effacerDonnees(Depot $d, string $uuid, bool $garderBan): void
    {
        foreach (['licences', 'portefeuilles', 'transactions', 'cosmetiques', 'connexions', 'presences', 'identites'] as $table) {
            $d->executer('DELETE FROM '.$table.' WHERE uuid = ?', [$uuid]);
        }
        $d->executer('DELETE FROM amities WHERE requester_id = ? OR addressee_id = ?', [$uuid, $uuid]);
        $d->mettreANiveau();
        Social::effacer($d, $uuid);
        Invest::effacer($d, $uuid);
        /* Le journal de la Banque est immuable, SAUF devant l'effacement
           demande par le joueur (RGPD) : la loi passe avant. */
        $d->mettreANiveau();
        $d->executer('DELETE FROM accounts WHERE uuid = ?', [$uuid]);
        $d->executer('DELETE FROM account_modules WHERE uuid = ?', [$uuid]);
        $d->executer('DELETE FROM ledger WHERE account_uuid = ?', [$uuid]);

        if ($garderBan) {
            $d->executer("UPDATE joueurs SET pseudo = '', premiere_vue = NULL, derniere_vue = NULL, tentatives = 0 WHERE uuid = ?", [$uuid]);
        } else {
            $d->executer('DELETE FROM joueurs WHERE uuid = ?', [$uuid]);
        }
        Dgfo::effacer($d, $uuid);
        $d->executer("UPDATE actions_admin SET cible_pseudo = '' WHERE cible_uuid = ?", [$uuid]);
    }

    /* ------------------------------------------------------------------ */
    /* Ory Coins et cosmetiques                                            */
    /* ------------------------------------------------------------------ */

    /** Ajoute (montant positif) ou retire (negatif) des Ory Coins. Jamais sous zero. */
    public function ajusterCoins(string $uuid, int $montant, string $motif): int
    {
        $j = $this->joueurExistant($uuid);
        $this->exiger($montant !== 0, 'Le montant ne peut pas etre nul.');
        $this->exiger(abs($montant) <= 100000000, 'Montant demesure.');
        $motif = mb_substr(trim($motif), 0, 200);
        $this->exiger($motif !== '', 'Indique un motif : il apparait dans l\'historique.');

        return $this->d->transaction(function () use ($j, $montant, $motif) {
            $t = $this->maintenant();
            Relais::creerPortefeuille($this->d, $j['uuid'], $j['pseudo'], $t);
            $w = $this->d->un('SELECT * FROM portefeuilles WHERE uuid = ?'.$this->d->pourMaj(), [$j['uuid']]);
            $avant = (int) $w['coins'];
            $apres = $avant + $montant;
            $this->exiger($apres >= 0, 'Solde insuffisant : le joueur n\'a que '.number_format($avant, 0, '.', ',').' Ory Coins.');
            $apres = min($apres, Relais::MAX_BALANCE);

            $this->d->executer('UPDATE portefeuilles SET coins = ? WHERE uuid = ?', [$apres, $j['uuid']]);
            $this->d->mettreANiveau();
            Banque::journaliserCourant($this->d, $j['uuid'], $avant, $apres, 'ajustement_admin', '', $t);
            Relais::ecrireMouvement($this->d, $j['uuid'], $j['pseudo'], $apres - $avant, 'admin', $motif, $this->admin, $t);
            $this->tracer('coins', $j, sprintf('%s%s Ory Coins (%s -> %s)', $apres >= $avant ? '+' : '-', number_format(abs($apres - $avant), 0, '.', ','), number_format($avant, 0, '.', ','), number_format($apres, 0, '.', ',')), $motif);

            return $apres;
        });
    }

    public function donnerCosmetique(string $uuid, string $id, string $motif = ''): void
    {
        $j = $this->joueurExistant($uuid);
        $piece = $this->catalogue->piece($id);
        $this->exiger($piece !== null, 'Cosmetique inconnu du catalogue.');
        $ajoute = $this->d->insererSiAbsent('cosmetiques', [
            'uuid' => $j['uuid'], 'cosmetic_id' => $piece['id'], 'pseudo' => $j['pseudo'],
            'origine' => 'admin', 'acquis_le' => Regles::iso($this->maintenant()),
        ]);
        $this->exiger($ajoute, 'Le joueur possede deja ce cosmetique.');
        $this->tracer('cosmetique+', $j, 'donne : '.$piece['name'].' ('.$piece['id'].')', $motif);
    }

    public function retirerCosmetique(string $uuid, string $id, string $motif = ''): void
    {
        $j = $this->joueurExistant($uuid);
        $n = $this->d->executer('DELETE FROM cosmetiques WHERE uuid = ? AND cosmetic_id = ?', [$j['uuid'], $id]);
        $this->exiger($n > 0, 'Le joueur ne possede pas ce cosmetique.');
        $nom = $this->catalogue->piece($id)['name'] ?? $id;
        $this->tracer('cosmetique-', $j, 'retire : '.$nom.' ('.$id.')', $motif);
    }

    /* ------------------------------------------------------------------ */
    /* Versions du launcher                                                */
    /* ------------------------------------------------------------------ */

    public function versions(): array
    {
        return $this->d->tous('SELECT * FROM versions ORDER BY publie_le DESC, id DESC');
    }

    public function publierVersion(string $version, string $minimum, string $url, string $notes): void
    {
        $forme = '/^\d+\.\d+\.\d+([-.][A-Za-z0-9.]+)?$/';
        $version = trim($version);
        $minimum = trim($minimum);
        $url = trim($url);
        $this->exiger(preg_match($forme, $version) === 1, 'Version attendue sous la forme 1.25.0.');
        $this->exiger($minimum === '' || preg_match($forme, $minimum) === 1, 'Version minimale attendue sous la forme 1.24.0, ou vide.');
        $this->exiger($url === '' || (str_starts_with($url, 'https://') && filter_var($url, FILTER_VALIDATE_URL) !== false),
            'Le lien de telechargement doit commencer par https://');
        $this->d->inserer('versions', [
            'version' => $version, 'minimum' => $minimum, 'url' => mb_substr($url, 0, 500),
            'notes' => mb_substr(trim($notes), 0, 2000), 'publie_le' => Regles::iso($this->maintenant()),
        ]);
        $this->tracer('version', [], 'version '.$version.' publiee'.($minimum !== '' ? ', minimum '.$minimum : ''));
    }

    public function supprimerVersion(int $id): void
    {
        $v = $this->d->un('SELECT version FROM versions WHERE id = ?', [$id]);
        $this->exiger($v !== null, 'Version introuvable.');
        $this->d->executer('DELETE FROM versions WHERE id = ?', [$id]);
        $this->tracer('version', [], 'version '.$v['version'].' retiree');
    }

    public function journal(int $limite = 200): array
    {
        return $this->d->tous('SELECT * FROM actions_admin ORDER BY id DESC LIMIT '.max(1, min(1000, $limite)));
    }
}
