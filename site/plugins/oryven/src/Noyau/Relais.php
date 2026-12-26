<?php

namespace Azuriom\Plugin\Oryven\Noyau;

use Throwable;

/**
 * Le relais Oryven, porte du Worker Cloudflare vers le site.
 *
 * Pourquoi ici. Depuis le 13/09/2026, Mojang rend 403 et une page HTML a
 * toute requete venue d'un Worker Cloudflare. Depuis l'hebergement WebStrator,
 * la meme requete rend 401 et du JSON (verifie le 06/12/2026) : le relais peut
 * de nouveau valider un jeton Minecraft aupres de Mojang. Les donnees, elles,
 * quittent Base44 pour la base MySQL « Oryven », geree depuis /admin.
 *
 * Contrat : memes chemins, memes corps, memes codes d'erreur que le Worker
 * Cloudflare, supprime le 06/12/2026 (copie de test :
 * tests/helpers/relais-reference.mjs). Le launcher et les mods n'ont que
 * l'adresse a changer (core/Relais.js).
 *
 * Independant de Laravel : traiter() prend une requete deja decomposee et
 * rend [statut HTTP, corps]. C'est ce qui permet de le tester sur SQLite.
 */
final class Relais
{
    public const IDENTITE_TTL_MS = 300000;
    public const SESSION_TTL_SEC = 43200;
    public const DEFI_TTL_SEC = 120;
    public const PRESENCE_TOKEN_TTL_SEC = 43200;
    public const PRESENCE_TTL_SEC = 900;
    public const PRESENCE_CHECK_MAX = 100;
    public const PRESENCE_COS_MAX = 12;
    public const ACCESS_LOT_MAX = 200;
    public const AMIS_DEMANDES_MAX = 50;        // demandes sortantes en attente
    public const AMIS_MAX = 300;                // amis acceptes

    public const MAX_BALANCE = 1000000000000;
    /* Le taux de gain vit dans config/banque.php (coins_heure : 30, et 40 avec
       le module Trader). Un taux par offre, et non plus un multiplicateur : 30 x 4/3
       n'est pas entier, et c'est le gain horaire qu'on annonce aux joueurs. */
    public const MS_PAR_HEURE = 3600000;
    public const MAX_CLAIM_MS = 86400000;       // un versement ne couvre jamais plus d'un jour
    public const PROMO_MIN_LEN = 16;

    public const PLAFONDS = ['normal' => 60, 'lecture' => 240, 'preuve' => 20];

    /** chemin => [classe d'ecretage, authentifiee ?, [methode => gestionnaire]] */
    private const ROUTES = [
        '/v1/access' => ['lecture', false, ['POST' => 'acces']],
        '/v1/presence-token' => ['normal', true, ['POST' => 'jetonPresence']],
        '/v1/ma-presence' => ['normal', true, ['POST' => 'maPresence']],
        '/check-license' => ['normal', true, ['POST' => 'verifierLicence']],
        '/friends/request' => ['normal', true, ['POST' => 'amiDemander']],
        '/friends/respond' => ['normal', true, ['POST' => 'amiRepondre']],
        '/friends/remove' => ['normal', true, ['POST' => 'amiRetirer']],
        '/friends/list' => ['normal', true, ['POST' => 'amiLister']],
        '/wallet/get' => ['normal', true, ['POST' => 'portefeuille']],
        '/wallet/claim-playtime' => ['normal', true, ['POST' => 'versementTempsDeJeu']],
        '/promo/redeem' => ['normal', true, ['POST' => 'codePromo']],
        '/shop/buy' => ['normal', true, ['POST' => 'acheter']],
        '/shop/owned' => ['normal', true, ['POST' => 'possedes']],
        '/v1/presence' => ['lecture', false, ['POST' => 'presenceAnnonce', 'DELETE' => 'presenceDepart']],
        '/v1/check' => ['lecture', false, ['POST' => 'presenceVerifier']],
        '/v1/health' => ['lecture', false, ['GET' => 'sante']],
        '/v1/joignable' => ['preuve', false, ['GET' => 'joignable']],
        '/v1/en-ligne' => ['lecture', false, ['GET' => 'enLigne']],
        '/v1/defi' => ['preuve', false, ['POST' => 'defi']],
        '/v1/session' => ['preuve', false, ['POST' => 'session']],
        '/v1/version' => ['lecture', false, ['GET' => 'version']],
        '/v1/maj/lien' => ['normal', true, ['POST' => 'majLien']],
        '/v1/diagnostic' => ['normal', true, ['POST' => 'diagnostic']],
        '/bank/state' => ['normal', true, ['POST' => 'banqueEtat']],
        '/bank/transfer' => ['normal', true, ['POST' => 'banqueTransfert']],
        '/bank/gift' => ['normal', true, ['POST' => 'banqueCadeau']],
        '/bank/savings' => ['normal', true, ['POST' => 'banqueEpargne']],
        '/bank/tier' => ['normal', true, ['POST' => 'banqueNiveau']],
        '/bank/plus' => ['normal', true, ['POST' => 'banquePlus']],
        '/bank/plus-cancel' => ['normal', true, ['POST' => 'banquePlusAnnuler']],
        '/bank/module' => ['normal', true, ['POST' => 'banqueModule']],
        '/bank/module-cancel' => ['normal', true, ['POST' => 'banqueModuleAnnuler']],
        '/bank/settings' => ['normal', true, ['POST' => 'banqueReglages']],
        '/invest/state' => ['normal', true, ['POST' => 'investEtat']],
        '/invest/asset' => ['normal', true, ['POST' => 'investDetail']],
        '/invest/buy' => ['normal', true, ['POST' => 'investAcheter']],
        '/invest/sell' => ['normal', true, ['POST' => 'investVendre']],
        '/invest/create' => ['normal', true, ['POST' => 'investCreer']],
        '/invest/manage' => ['normal', true, ['POST' => 'investGerer']],
        '/dgfo/etat' => ['lecture', true, ['POST' => 'dgfoEtat']],
        '/dgfo/recherche' => ['lecture', true, ['POST' => 'dgfoRecherche']],
        '/dgfo/joueur' => ['lecture', true, ['POST' => 'dgfoJoueur']],
        '/dgfo/historique' => ['lecture', true, ['POST' => 'dgfoHistorique']],
        '/dgfo/achats' => ['lecture', true, ['POST' => 'dgfoAchats']],
        '/dgfo/abonnements' => ['lecture', true, ['POST' => 'dgfoAbonnements']],
        '/dgfo/virements' => ['lecture', true, ['POST' => 'dgfoVirements']],
        '/dgfo/cosmetiques' => ['lecture', true, ['POST' => 'dgfoCosmetiques']],
        '/dgfo/investissements' => ['lecture', true, ['POST' => 'dgfoInvestissements']],
        '/dgfo/compte' => ['lecture', true, ['POST' => 'dgfoCompte']],
        '/dgfo/journal' => ['lecture', true, ['POST' => 'dgfoJournal']],
        '/dgfo/retirer' => ['normal', true, ['POST' => 'dgfoRetirer']],
        '/dgfo/geler' => ['normal', true, ['POST' => 'dgfoGeler']],
        '/dgfo/degeler' => ['normal', true, ['POST' => 'dgfoDegeler']],
        '/dgfo/cosmetique-retirer' => ['normal', true, ['POST' => 'dgfoCosmetiqueRetirer']],
        '/chat/send' => ['normal', true, ['POST' => 'chatEnvoyer']],
        '/chat/thread' => ['normal', true, ['POST' => 'chatFil']],
        '/chat/unread' => ['normal', true, ['POST' => 'chatNonLus']],
        '/groups/list' => ['normal', true, ['POST' => 'groupesLister']],
        '/groups/create' => ['normal', true, ['POST' => 'groupeCreer']],
        '/groups/invite' => ['normal', true, ['POST' => 'groupeInviter']],
        '/groups/respond' => ['normal', true, ['POST' => 'groupeRepondre']],
        '/groups/leave' => ['normal', true, ['POST' => 'groupeQuitter']],
        '/groups/manage' => ['normal', true, ['POST' => 'groupeGerer']],
    ];

    /** @var callable(string): array{statut:int, corps:string} */
    private $mojangProfil;

    /** @var callable(string): array{statut:int, corps:string} */
    private $mojangNom;

    /** @var callable(): array */
    private $sonde;

    /** @var callable(): int */
    private $horloge;

    private array $clesCertificat;

    private array $clesProfil;

    public function __construct(private Depot $d, private Catalogue $catalogue, array $options = [])
    {
        $this->mojangProfil = $options['mojangProfil'] ?? [Mojang::class, 'profil'];
        $this->mojangNom = $options['mojangNom'] ?? [Mojang::class, 'parNom'];
        $this->sonde = $options['sonde'] ?? [Mojang::class, 'sonder'];
        $this->horloge = $options['horloge'] ?? [Jetons::class, 'maintenantMs'];
        $this->clesCertificat = $options['clesCertificat'] ?? Certificat::CLES_CERTIFICAT;
        $this->clesProfil = $options['clesProfil'] ?? Certificat::CLES_PROFIL;
        $this->poivre = (string) ($options['poivre'] ?? '');
        $this->pageTelechargement = (string) ($options['telechargement'] ?? '');
        $this->lienMaj = $options['lienMaj'] ?? null;
        $this->banque = new Banque($this->d, fn () => $this->maintenant(), fn (string $p) => ($this->mojangNom)($p),
            $options['banque'] ?? null);
        $this->invest = new Invest($this->d, fn () => $this->maintenant(), $this->banque, $options['invest'] ?? null);
        $this->dgfo = new Dgfo($this->d, fn () => $this->maintenant(), $this->banque, $this->catalogue, $options['dgfo'] ?? null);
        $this->social = new Social($this->d, fn () => $this->maintenant(), $this->banque);
    }

    private Social $social;

    private Dgfo $dgfo;

    private Banque $banque;

    private Invest $invest;

    /**
     * Seconde moitie du secret des jetons, hors de la base (la cle APP_KEY
     * du .env du site). Une copie volee de la base seule ne suffit donc pas
     * a fabriquer une session au nom d'un joueur.
     */
    private string $poivre;

    /** La page du site qui garde le telechargement (depot des releases prive). */
    private string $pageTelechargement;

    /** @var (callable(string): array{0:string,1:string})|null Lien signe d'un fichier de mise a jour. */
    private $lienMaj;

    private function maintenant(): int
    {
        return ($this->horloge)();
    }

    /**
     * Le secret qui signe sessions, jetons de presence et defis.
     *
     * Tire au sort a la premiere utilisation et range dans la base : personne
     * n'a a le saisir, et il n'apparait nulle part ailleurs. Le regenerer
     * deconnecte tous les launchers, qui refont simplement leur preuve.
     */
    public function secret(): string
    {
        $s = $this->d->reglage('secret_jetons');
        if ($s === null || strlen($s) < 64) {
            $this->d->insererSiAbsent('reglages', ['cle' => 'secret_jetons', 'valeur' => bin2hex(random_bytes(32))]);
            $s = (string) $this->d->reglage('secret_jetons');
        }

        return $this->poivre === '' ? $s : hash_hmac('sha256', $s, 'oryven-jetons|'.$this->poivre);
    }

    /**
     * @param array<string,string> $entetes
     * @return array{0:int, 1:array|object}
     */
    public function traiter(string $methode, string $chemin, array $entetes, string $corps, string $ip): array
    {
        $entetes = array_change_key_case($entetes, CASE_LOWER);
        $route = self::ROUTES[$chemin] ?? null;
        if ($route === null) {
            return [404, ['ok' => false, 'error' => 'not_found']];
        }
        [$classe, $auth, $methodes] = $route;
        $gestionnaire = $methodes[strtoupper($methode)] ?? null;
        if ($gestionnaire === null) {
            return [405, ['ok' => false, 'error' => 'method_not_allowed']];
        }

        try {
            if ($this->ecrete($ip, $classe)) {
                return [429, ['ok' => false, 'error' => 'trop_de_requetes']];
            }

            $id = null;
            if ($auth) {
                $vu = $this->identifier($entetes);
                if (! $vu['ok']) {
                    if ($vu['cause'] === 'injoignable') {
                        /* Le detail (message d'erreur, debut de reponse de
                           Mojang) va au journal du site, pas au client. */
                        error_log('oryven relais: verification Mojang indisponible ('
                            .($vu['statut'] ?? '-').') '.($vu['detail'] ?? ''));

                        return [503, [
                            'ok' => false,
                            'error' => 'verification_indisponible',
                            'amont' => $vu['statut'] ?? null,
                        ]];
                    }

                    return [401, ['ok' => false, 'error' => 'non_authentifie']];
                }
                $id = $vu['identity'];
                $this->d->mettreANiveau();

                /* Un bannissement prend effet TOUT DE SUITE. Les sessions
                   (12 h) emises avant le ban ouvraient encore boutique, amis
                   et jeton de presence jusqu'a leur expiration. Seule la
                   licence repond quand meme : c'est elle qui dit au launcher
                   « banni », avec le motif. Revue du 06/12/2026. */
                if ($gestionnaire !== 'verifierLicence' && $this->estBanni($id['uuid'])) {
                    return [403, ['ok' => false, 'error' => 'banni']];
                }
            }

            return $this->{$gestionnaire}($corps, $entetes, $id);
        } catch (Throwable $e) {
            error_log('oryven relais '.$chemin.': '.$e->getMessage());

            return [502, ['ok' => false, 'error' => 'backend_unreachable']];
        }
    }

    /* ------------------------------------------------------------------ */
    /* Outils                                                              */
    /* ------------------------------------------------------------------ */

    private static function json(string $corps): ?array
    {
        $b = json_decode($corps, true);

        return is_array($b) ? $b : null;
    }

    private static function mauvaisJson(): array
    {
        return [400, ['ok' => false, 'error' => 'bad_json']];
    }

    private function estBanni(string $uuid): bool
    {
        $j = $this->d->un('SELECT banni FROM joueurs WHERE uuid = ?', [$uuid]);

        return $j !== null && (int) $j['banni'] === 1;
    }

    /** Menage occasionnel des tables a duree de vie, sans tache planifiee. */
    private function peutEtrePurger(): void
    {
        if (random_int(1, 50) !== 1) {
            return;
        }
        $t = $this->maintenant();
        $this->d->executer('DELETE FROM presences WHERE expire < ?', [$t]);
        $this->d->executer('DELETE FROM identites WHERE expire < ?', [$t]);
        $this->d->executer('DELETE FROM defis_utilises WHERE expire < ?', [$t]);
        $this->d->executer('DELETE FROM debits WHERE fenetre < ?', [intdiv($t, 60000) - 1]);
        /* Peut tourner sur une route publique, avant toute mise a niveau :
           la table des messages doit exister. */
        $this->d->mettreANiveau();
        Social::purger($this->d, $t);
        $this->purgerConservation($t);
    }

    /** Journaux de lancement gardes 12 mois. */
    public const CONSERVATION_JOURNAUX_MS = 365 * 86400000;

    /** Compte sans aucun lancement depuis 3 ans : efface (sauf trace d'un ban). */
    public const INACTIVITE_MS = 3 * 365 * 86400000;

    /**
     * Les durees de conservation annoncees dans la politique de
     * confidentialite, appliquees pour de vrai. Au plus une fois par jour.
     */
    public function purgerConservation(int $t): int
    {
        $jour = gmdate('Y-m-d', intdiv($t, 1000));
        if ($this->d->reglage('derniere_purge') === $jour) {
            return 0;
        }
        $this->d->poserReglage('derniere_purge', $jour);

        $this->d->executer('DELETE FROM connexions WHERE horodatage < ?', [Regles::iso($t - self::CONSERVATION_JOURNAUX_MS)]);

        $inactifs = $this->d->tous('SELECT uuid FROM joueurs WHERE banni = 0 AND derniere_vue IS NOT NULL AND derniere_vue < ? LIMIT 200',
            [Regles::iso($t - self::INACTIVITE_MS)]);
        foreach ($inactifs as $j) {
            $this->d->transaction(function () use ($j, $t) {
                Gestion::effacerDonnees($this->d, $j['uuid'], false);
                $this->d->inserer('actions_admin', [
                    'admin' => 'purge automatique', 'cible_uuid' => $j['uuid'], 'cible_pseudo' => '', 'action' => 'effacement',
                    'detail' => 'compte inactif depuis plus de 3 ans', 'motif' => '', 'cree_le' => Regles::iso($t),
                ]);
            });
        }

        return count($inactifs);
    }

    /**
     * Ecretage par adresse, avant toute authentification.
     *
     * L'adresse n'est pas conservee en clair : seule son empreinte sert de
     * cle, et la ligne disparait au menage suivant.
     */
    private function ecrete(string $ip, string $classe): bool
    {
        $fenetre = intdiv($this->maintenant(), 60000);
        $cle = substr(hash('sha256', $ip), 0, 40).':'.$classe.':'.$fenetre;
        $sql = $this->d->mysql()
            ? 'INSERT INTO debits (cle, compteur, fenetre) VALUES (?, 1, ?) ON DUPLICATE KEY UPDATE compteur = compteur + 1'
            : 'INSERT INTO debits (cle, compteur, fenetre) VALUES (?, 1, ?) ON CONFLICT(cle) DO UPDATE SET compteur = compteur + 1';
        $this->d->executer($sql, [$cle, $fenetre]);
        $n = (int) ($this->d->un('SELECT compteur FROM debits WHERE cle = ?', [$cle])['compteur'] ?? 0);

        return $n > self::PLAFONDS[$classe];
    }

    /**
     * Rend ['ok'=>true, 'identity'=>[uuid,name]] ou ['ok'=>false, 'cause'=>...].
     *
     * Trois voies : la session du relais (ss1, delivree apres preuve par
     * certificat), et le jeton Minecraft, valide chez Mojang puis garde
     * cinq minutes sous son empreinte — jamais le jeton lui-meme.
     */
    private function identifier(array $entetes): array
    {
        $h = trim((string) ($entetes['authorization'] ?? ''));
        if (! preg_match('/^Bearer\s+(.+)$/i', $h, $m)) {
            return ['ok' => false, 'cause' => 'absent'];
        }
        $jeton = trim($m[1]);
        if ($jeton === '' || strlen($jeton) > 4096) {
            return ['ok' => false, 'cause' => 'absent'];
        }

        if (str_starts_with($jeton, Jetons::SESSION.'.')) {
            $id = Jetons::identite($this->secret(), Jetons::SESSION, $jeton, $this->maintenant());

            return $id ? ['ok' => true, 'identity' => $id] : ['ok' => false, 'cause' => 'refuse'];
        }
        /* Un jeton de presence n'est pas une identite : refus immediat, sans
           aller demander quoi que ce soit a Mojang. */
        if (str_starts_with($jeton, Jetons::PRESENCE.'.') || str_starts_with($jeton, Jetons::DEFI.'.')) {
            return ['ok' => false, 'cause' => 'refuse'];
        }

        $empreinte = hash('sha256', $jeton);
        $vu = $this->d->un('SELECT uuid, name FROM identites WHERE empreinte = ? AND expire > ?',
            [$empreinte, $this->maintenant()]);
        if ($vu !== null) {
            return ['ok' => true, 'identity' => ['uuid' => $vu['uuid'], 'name' => $vu['name']]];
        }

        try {
            $r = ($this->mojangProfil)($jeton);
        } catch (Throwable $e) {
            return ['ok' => false, 'cause' => 'injoignable', 'detail' => mb_substr($e->getMessage(), 0, 120)];
        }

        /* 401 SEULEMENT vaut refus du jeton. Un 403 de Mojang signifie
           « client refuse » (blocage d'adresse) : c'est l'erreur qui a coute
           le plus de temps le 13/09/2026. */
        if ($r['statut'] === 401) {
            return ['ok' => false, 'cause' => 'refuse'];
        }
        /* 404 sur /minecraft/profile : compte Microsoft SANS Minecraft. Ce
           n'est pas une panne, c'est un refus (Banque comprise). */
        if ($r['statut'] === 404) {
            return ['ok' => false, 'cause' => 'refuse'];
        }
        if ($r['statut'] < 200 || $r['statut'] >= 300) {
            return ['ok' => false, 'cause' => 'injoignable', 'statut' => $r['statut'],
                'detail' => mb_substr((string) $r['corps'], 0, 200) ?: null];
        }

        $profil = json_decode((string) $r['corps'], true);
        $uuid = Regles::uuidCanonique($profil['id'] ?? '');
        $nom = mb_substr((string) ($profil['name'] ?? ''), 0, 32);
        if ($uuid === '' || $nom === '') {
            return ['ok' => false, 'cause' => 'injoignable', 'detail' => 'profil incomplet'];
        }

        $this->d->remplacer('identites', [
            'empreinte' => $empreinte, 'uuid' => $uuid, 'name' => $nom,
            'expire' => $this->maintenant() + self::IDENTITE_TTL_MS,
        ], ['empreinte']);
        $this->peutEtrePurger();

        return ['ok' => true, 'identity' => ['uuid' => $uuid, 'name' => $nom]];
    }

    /* ------------------------------------------------------------------ */
    /* Licence                                                             */
    /* ------------------------------------------------------------------ */

    private function verifierLicence(string $corps, array $e, array $id): array
    {
        $uuid = $id['uuid'];
        $pseudo = $id['name'];

        /* Le bannissement prime, y compris sur une licence encore active. */
        $joueur = $this->d->un('SELECT * FROM joueurs WHERE uuid = ?', [$uuid]);
        if ($joueur !== null && (int) $joueur['banni'] === 1) {
            $this->noterTentative($joueur, $uuid, $pseudo);
            $this->journal($uuid, $pseudo, 'refuse', 'banni');

            return [200, ['ok' => true, 'licensed' => false, 'status' => 'banned',
                'motif' => $joueur['motif_ban'] ?: null]];
        }

        $lic = $this->d->un('SELECT * FROM licences WHERE uuid = ?', [$uuid]);
        $t = $this->maintenant();
        $valide = Regles::licenceValide($lic, $t);

        /* Le registre des comptes vus : tout joueur qui essaie, licencie ou
           non. C'est la file d'attente du panneau, et ce qui permet de bannir
           un compte qui n'a jamais eu de licence. Aucune licence n'est creee
           ici : seul un administrateur en accorde. */
        $this->noterTentative($joueur, $uuid, $pseudo);
        $this->journal($uuid, $pseudo, $valide ? 'autorise' : 'refuse', $lic['licence'] ?? '');

        if ($valide) {
            $this->d->executer('UPDATE licences SET derniere_connexion = ?, pseudo = ? WHERE uuid = ?',
                [Regles::iso($t), $pseudo, $uuid]);
        }

        return [200, [
            'ok' => true,
            'licensed' => $valide,
            'status' => Regles::etatLicence($lic, $t),
            'licence' => $valide ? $lic['licence'] : null,
            'motif' => (! $valide && $lic !== null && Regles::statutLicence($lic) === 'refusee')
                ? ($lic['motif_refus'] ?: null) : null,
            'admin' => $valide && (int) $lic['admin'] === 1,
        ]];
    }

    private function noterTentative(?array $joueur, string $uuid, string $pseudo): void
    {
        $iso = Regles::iso($this->maintenant());
        try {
            if ($joueur !== null) {
                $this->d->executer(
                    'UPDATE joueurs SET pseudo = ?, derniere_vue = ?, tentatives = tentatives + 1 WHERE uuid = ?',
                    [$pseudo, $iso, $uuid]);
            } else {
                $this->d->insererSiAbsent('joueurs', [
                    'uuid' => $uuid, 'pseudo' => $pseudo, 'premiere_vue' => $iso,
                    'derniere_vue' => $iso, 'tentatives' => 1, 'banni' => 0,
                ]);
            }
        } catch (Throwable $e) {
            error_log('oryven registre: '.$e->getMessage());
        }
    }

    private function journal(string $uuid, string $pseudo, string $resultat, ?string $licence): void
    {
        try {
            $this->d->inserer('connexions', [
                'uuid' => $uuid, 'pseudo' => $pseudo, 'horodatage' => Regles::iso($this->maintenant()),
                'resultat' => $resultat, 'licence_au_moment' => (string) $licence,
            ]);
        } catch (Throwable $e) {
            error_log('oryven journal: '.$e->getMessage());
        }
    }

    /* ------------------------------------------------------------------ */
    /* Amis                                                                */
    /* ------------------------------------------------------------------ */

    private static function amitie(array $r): array
    {
        return [
            'id' => (string) $r['id'],
            'requester_id' => $r['requester_id'],
            'requester_pseudo' => $r['requester_pseudo'],
            'addressee_id' => $r['addressee_id'],
            'addressee_pseudo' => $r['addressee_pseudo'],
            'status' => $r['status'],
            'created_date' => $r['cree_le'],
        ];
    }

    private function amiDemander(string $corps, array $e, array $id): array
    {
        $b = self::json($corps);
        if ($b === null) {
            return self::mauvaisJson();
        }
        $uuid = $id['uuid'];
        $cible = mb_substr(trim((string) ($b['target_pseudo'] ?? '')), 0, 32);
        if ($cible === '') {
            return [400, ['ok' => false, 'error' => 'target_pseudo_manquant']];
        }
        if (strtolower($cible) === strtolower($id['name'])) {
            return [400, ['ok' => false, 'error' => 'soi_meme']];
        }

        $fourni = array_key_exists('target_uuid', $b) && $b['target_uuid'] !== null && (string) $b['target_uuid'] !== '';
        $cibleUuid = '';
        if ($fourni) {
            $cibleUuid = Regles::uuidCanonique($b['target_uuid']);
            if ($cibleUuid === '') {
                return [400, ['ok' => false, 'error' => 'target_uuid_invalide']];
            }
        } elseif (Regles::estPseudo($cible)) {
            try {
                $r = ($this->mojangNom)($cible);
            } catch (Throwable) {
                $r = ['statut' => 0, 'corps' => ''];
            }
            if ($r['statut'] >= 200 && $r['statut'] < 300 && $r['statut'] !== 204) {
                $cibleUuid = Regles::uuidCanonique(json_decode((string) $r['corps'], true)['id'] ?? '');
            } elseif ($r['statut'] !== 204 && $r['statut'] !== 404) {
                return [502, ['ok' => false, 'error' => 'resolution_pseudo_indisponible']];
            }
        }

        if ($cibleUuid === '') {
            return [404, ['ok' => false, 'error' => 'joueur_introuvable']];
        }
        if ($cibleUuid === $uuid) {
            return [400, ['ok' => false, 'error' => 'soi_meme']];
        }

        $existe = $this->d->un(
            'SELECT * FROM amities WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)',
            [$uuid, $cibleUuid, $cibleUuid, $uuid]);
        if ($existe !== null) {
            $refus = ['accepted' => [409, 'deja_ami'], 'pending' => [409, 'demande_en_attente'], 'blocked' => [403, 'bloque']];
            if (isset($refus[$existe['status']])) {
                [$code, $err] = $refus[$existe['status']];

                return [$code, ['ok' => false, 'error' => $err]];
            }
        }

        /* Quotas. target_uuid n'est pas verifie aupres de Mojang (le relais
           ne peut pas toujours le joindre) : sans borne, un seul compte
           semait des milliers de demandes vers des UUID inventes, une ligne
           chacune, et gonflait sa liste a chaque appel. On ne compte que ce
           que le demandeur controle lui-meme : ses demandes sortantes et ses
           amis acceptes, jamais les demandes RECUES, qu'un tiers pourrait
           accumuler pour bloquer sa victime. Attaque du 07/12/2026. */
        $sortantes = (int) ($this->d->un("SELECT COUNT(*) AS n FROM amities WHERE requester_id = ? AND status = 'pending'",
            [$uuid])['n'] ?? 0);
        if ($sortantes >= self::AMIS_DEMANDES_MAX) {
            return [429, ['ok' => false, 'error' => 'trop_de_demandes_en_attente']];
        }
        if ($this->nombreAmis($uuid) >= $this->maxAmis($uuid)) {
            return [409, ['ok' => false, 'error' => 'liste_amis_pleine']];
        }

        $ligne = [
            'requester_id' => $uuid, 'requester_pseudo' => $id['name'],
            'addressee_id' => $cibleUuid, 'addressee_pseudo' => $cible,
            'status' => 'pending', 'cree_le' => Regles::iso($this->maintenant()),
        ];
        $ligne['id'] = $this->d->inserer('amities', $ligne);

        return [200, ['ok' => true, 'friendship' => self::amitie($ligne)]];
    }

    /** Amis acceptes, dans un sens ou dans l'autre. */
    private function nombreAmis(string $uuid): int
    {
        return (int) ($this->d->un("SELECT COUNT(*) AS n FROM amities WHERE status = 'accepted' AND (requester_id = ? OR addressee_id = ?)",
            [$uuid, $uuid])['n'] ?? 0);
    }

    /** 10 amis, +75 avec Extra+, jamais plus que AMIS_MAX. */
    private function maxAmis(string $uuid): int
    {
        $c = Banque::config();
        $max = (int) $c['amis_max'];
        foreach (($c['modules'] ?? []) as $cle => $m) {
            if (isset($m['amis_bonus']) && $this->banque->moduleActifPour($uuid, $cle)) {
                $max += (int) $m['amis_bonus'];
            }
        }

        return min(self::AMIS_MAX, $max);
    }

    private function amitieParId(mixed $brut): ?array
    {
        $s = (string) $brut;
        if (! preg_match('/^\d{1,18}$/', $s)) {
            return null;
        }

        return $this->d->un('SELECT * FROM amities WHERE id = ?', [(int) $s]);
    }

    private function amiRepondre(string $corps, array $e, array $id): array
    {
        $b = self::json($corps);
        if ($b === null) {
            return self::mauvaisJson();
        }
        $action = (string) ($b['action'] ?? '');
        if (! preg_match('/^[A-Za-z0-9_-]{1,64}$/', (string) ($b['friendship_id'] ?? ''))
            || ! in_array($action, ['accept', 'decline', 'block'], true)) {
            return [400, ['ok' => false, 'error' => 'requete_invalide']];
        }
        $r = $this->amitieParId($b['friendship_id']);
        if ($r === null) {
            return [404, ['ok' => false, 'error' => 'introuvable']];
        }
        if ($r['addressee_id'] !== $id['uuid']) {
            return [403, ['ok' => false, 'error' => 'non_autorise']];
        }
        if ($action === 'decline') {
            $this->d->executer('DELETE FROM amities WHERE id = ?', [$r['id']]);

            return [200, ['ok' => true, 'removed' => true]];
        }
        $statut = $action === 'accept' ? 'accepted' : 'blocked';
        /* La limite d'amis n'etait verifiee qu'a l'ENVOI d'une demande : un
           compte de base acceptait autant de demandes recues qu'il voulait et
           depassait ses 10 amis. Elle vaut donc aussi a l'acceptation, pour
           les deux joueurs : le demandeur a pu remplir sa liste depuis. */
        if ($statut === 'accepted' && $r['status'] !== 'accepted') {
            if ($this->nombreAmis($id['uuid']) >= $this->maxAmis($id['uuid'])) {
                return [409, ['ok' => false, 'error' => 'liste_amis_pleine']];
            }
            if ($this->nombreAmis($r['requester_id']) >= $this->maxAmis($r['requester_id'])) {
                return [409, ['ok' => false, 'error' => 'liste_amis_pleine_demandeur']];
            }
        }
        $this->d->executer('UPDATE amities SET status = ? WHERE id = ?', [$statut, $r['id']]);

        return [200, ['ok' => true, 'status' => $statut]];
    }

    private function amiRetirer(string $corps, array $e, array $id): array
    {
        $b = self::json($corps);
        if ($b === null) {
            return self::mauvaisJson();
        }
        if (! preg_match('/^[A-Za-z0-9_-]{1,64}$/', (string) ($b['friendship_id'] ?? ''))) {
            return [400, ['ok' => false, 'error' => 'requete_invalide']];
        }
        $r = $this->amitieParId($b['friendship_id']);
        if ($r === null) {
            return [404, ['ok' => false, 'error' => 'introuvable']];
        }
        if ($r['requester_id'] !== $id['uuid'] && $r['addressee_id'] !== $id['uuid']) {
            return [403, ['ok' => false, 'error' => 'non_autorise']];
        }
        /* Un blocage n'est pose que par le destinataire (amiRepondre) : lui
           seul peut le lever, jamais le demandeur qu'il a bloque. */
        if ($r['status'] === 'blocked' && $r['addressee_id'] !== $id['uuid']) {
            return [403, ['ok' => false, 'error' => 'non_autorise']];
        }
        $this->d->executer('DELETE FROM amities WHERE id = ?', [$r['id']]);

        return [200, ['ok' => true, 'removed' => true]];
    }

    private function amiLister(string $corps, array $e, array $id): array
    {
        $uuid = $id['uuid'];
        $lignes = $this->d->tous('SELECT * FROM amities WHERE requester_id = ? OR addressee_id = ? ORDER BY id', [$uuid, $uuid]);

        /* La presence detaillee — etat, version, serveur, depuis quand — ne
           sort QUE vers les amis acceptes. /v1/check, public, ne dit que
           « vu en jeu », jamais ou. */
        $amisUuid = [];
        foreach ($lignes as $r) {
            if ($r['status'] === 'accepted') {
                $amisUuid[] = $r['requester_id'] === $uuid ? $r['addressee_id'] : $r['requester_id'];
            }
        }
        $presences = [];
        if ($amisUuid) {
            $this->d->mettreANiveau();
            $vues = $this->d->tous(
                'SELECT uuid, etat, version, server, depuis FROM presences WHERE expire > ? AND uuid IN ('
                .implode(',', array_fill(0, count($amisUuid), '?')).')',
                array_merge([$this->maintenant()], $amisUuid));
            foreach ($vues as $p) {
                $presences[strtolower((string) $p['uuid'])] = [
                    'state' => (string) $p['etat'] === 'launcher' ? 'launcher' : 'jeu',
                    'version' => (string) $p['version'],
                    'server' => (string) $p['server'],
                    'since' => (int) $p['depuis'],
                ];
            }
        }

        $tous = array_map(function ($r) use ($uuid, $presences) {
            $a = self::amitie($r);
            $moi = $r['requester_id'] === $uuid;
            $a['other_uuid'] = $moi ? $r['addressee_id'] : $r['requester_id'];
            $a['other_pseudo'] = $moi ? $r['addressee_pseudo'] : $r['requester_pseudo'];
            if ($r['status'] === 'accepted') {
                $a['presence'] = $presences[strtolower((string) $a['other_uuid'])] ?? null;
            }

            return $a;
        }, $lignes);

        return [200, [
            'ok' => true,
            'friends' => array_values(array_filter($tous, fn ($f) => $f['status'] === 'accepted')),
            'incoming' => array_values(array_filter($tous, fn ($f) => $f['status'] === 'pending' && $f['addressee_id'] === $uuid)),
            'outgoing' => array_values(array_filter($tous, fn ($f) => $f['status'] === 'pending' && $f['requester_id'] === $uuid)),
        ]];
    }

    /* ------------------------------------------------------------------ */
    /* Chat prive et groupes (Noyau/Social.php)                            */
    /* ------------------------------------------------------------------ */

    private function chatEnvoyer(string $corps, array $e, array $id): array
    {
        $b = self::json($corps);

        return $b === null ? self::mauvaisJson() : $this->social->envoyer($id, $b);
    }

    private function chatFil(string $corps, array $e, array $id): array
    {
        $b = self::json($corps);

        return $b === null ? self::mauvaisJson() : $this->social->fil($id, $b);
    }

    private function chatNonLus(string $corps, array $e, array $id): array
    {
        return $this->social->nonLus($id);
    }

    private function groupesLister(string $corps, array $e, array $id): array
    {
        return $this->social->lister($id);
    }

    private function groupeCreer(string $corps, array $e, array $id): array
    {
        $b = self::json($corps);

        return $b === null ? self::mauvaisJson() : $this->social->creer($id, $b);
    }

    private function groupeInviter(string $corps, array $e, array $id): array
    {
        $b = self::json($corps);

        return $b === null ? self::mauvaisJson() : $this->social->inviter($id, $b);
    }

    private function groupeRepondre(string $corps, array $e, array $id): array
    {
        $b = self::json($corps);

        return $b === null ? self::mauvaisJson() : $this->social->repondre($id, $b);
    }

    private function groupeQuitter(string $corps, array $e, array $id): array
    {
        $b = self::json($corps);

        return $b === null ? self::mauvaisJson() : $this->social->quitter($id, $b);
    }

    private function groupeGerer(string $corps, array $e, array $id): array
    {
        $b = self::json($corps);

        return $b === null ? self::mauvaisJson() : $this->social->gerer($id, $b);
    }

    /* ------------------------------------------------------------------ */
    /* Portefeuille, codes, boutique                                       */
    /* ------------------------------------------------------------------ */

    public static function creerPortefeuille(Depot $d, string $uuid, string $pseudo, int $maintenant): void
    {
        $d->insererSiAbsent('portefeuilles', [
            'uuid' => $uuid, 'pseudo' => $pseudo, 'coins' => 0, 'playtime_ms' => 0,
            'last_claim_at' => $maintenant, 'codes' => '[]',
        ]);
    }

    /** Ligne de portefeuille verrouillee jusqu'a la fin de la transaction. */
    private function portefeuilleVerrouille(string $uuid): array
    {
        return $this->d->un('SELECT * FROM portefeuilles WHERE uuid = ?'.$this->d->pourMaj(), [$uuid]);
    }

    public static function ecrireMouvement(Depot $d, string $uuid, string $pseudo, int $montant, string $type,
        string $description, string $auteur, int $maintenant, ?string $uid = null): void
    {
        if ($montant === 0) {
            return;
        }
        $d->inserer('transactions', [
            'uuid' => $uuid, 'pseudo' => $pseudo, 'montant' => $montant, 'type' => $type,
            'description' => mb_substr($description, 0, 200), 'auteur' => mb_substr($auteur, 0, 64),
            'cree_le' => Regles::iso($maintenant), 'uid' => $uid ?? Depot::uuid(),
        ]);
    }

    private function portefeuille(string $corps, array $e, array $id): array
    {
        $this->offrirAction($id);
        $b = self::json($corps) ?? [];
        $this->dgfo->avisLus($id['uuid'], $b['avis_lu'] ?? null);
        self::creerPortefeuille($this->d, $id['uuid'], $id['name'], $this->maintenant());
        $w = $this->d->un('SELECT * FROM portefeuilles WHERE uuid = ?', [$id['uuid']]);
        /* D'ou vient le dernier gain : le launcher le dit dans sa notification
           (« Recompense temps de jeu », virement, administrateur...). Avant, toute
           hausse inexpliquee etait annoncee comme un credit d'administrateur. */
        $g = $this->d->un('SELECT type, description FROM transactions WHERE uuid = ? AND montant > 0 ORDER BY id DESC LIMIT 1', [$id['uuid']]);
        /* Et d'ou vient la derniere BAISSE : un achat d'abonnement n'est pas
           une retenue d'administrateur (signale le 19/12/2026). */
        $p = $this->d->un('SELECT type, description FROM transactions WHERE uuid = ? AND montant < 0 ORDER BY id DESC LIMIT 1', [$id['uuid']]);

        return [200, [
            'ok' => true,
            'coins' => (int) $w['coins'],
            'money' => 0,
            'playtime_ms' => (int) $w['playtime_ms'],
            'redeemed_codes' => count(json_decode((string) $w['codes'], true) ?: []),
            'dernier_gain' => $g ? ['type' => (string) $g['type'], 'description' => mb_substr((string) $g['description'], 0, 80)] : null,
            'derniere_baisse' => $p ? ['type' => (string) $p['type'], 'description' => mb_substr((string) $p['description'], 0, 80)] : null,
            /* Operations administratives a annoncer au joueur. */
            'avis' => $this->dgfo->avisNonLus($id['uuid']),
            /* Affiche ou non la section DGFO. Ce n'est qu'un affichage : chaque
               route /dgfo/ verifie elle-meme la permission. */
            'dgfo' => $this->dgfo->permissionsDe($id['uuid']) !== [],
        ]];
    }

    /**
     * Ory Coins gagnes en jouant. Le temps declare par le client ne peut que
     * REDUIRE le versement : le plafond vient de l'horloge du serveur, depuis
     * `last_claim_at`, que seul le relais ecrit. Mille appels rapportent
     * exactement autant qu'un seul.
     */
    /** Millisecondes de jeu par Ory Coin selon l'offre (config/banque.php). */
    public static function msParCoin(bool $trader): int
    {
        $c = Banque::config();
        $parHeure = $trader ? (int) ($c['modules']['trader']['coins_heure'] ?? 120) : (int) ($c['coins_heure'] ?? 60);

        return intdiv(self::MS_PAR_HEURE, max(1, $parHeure));
    }

    private function versementTempsDeJeu(string $corps, array $e, array $id): array
    {
        $b = self::json($corps);
        if ($b === null) {
            return self::mauvaisJson();
        }
        $declare = $b['played_ms'] ?? null;
        if (! (is_int($declare) || is_float($declare)) || ! is_finite((float) $declare) || $declare < 0) {
            return [400, ['ok' => false, 'error' => 'requete_invalide']];
        }

        return $this->d->transaction(function () use ($id, $declare) {
            $t = $this->maintenant();
            self::creerPortefeuille($this->d, $id['uuid'], $id['name'], $t);
            $w = $this->portefeuilleVerrouille($id['uuid']);
            $avant = (int) $w['coins'];

            /* La duree declaree par le launcher n'est plus qu'un declencheur :
               seul compte le temps que le RELAIS a lui-meme releve, d'annonce
               en annonce, pendant que le jeu etait sur un serveur. Le reste
               d'un coin entame attend le versement suivant. Au plafond du
               compte courant, le temps n'est pas mis de cote : il est perdu
               (« Compte plein »). */
            $msParCoin = self::msParCoin($this->banque->moduleActifPour($id['uuid'], 'trader'));
            $coins = intdiv((int) $w['serveur_ms'], $msParCoin);
            if ($coins <= 0) {
                return [200, ['ok' => true, 'credited' => 0, 'coins' => $avant]];
            }

            $consomme = $coins * $msParCoin;
            $plafond = $this->banque->plafondCourant($id['uuid']);
            $apres = max($avant, min($avant + $coins, $plafond));
            $this->d->executer(
                'UPDATE portefeuilles SET coins = ?, playtime_ms = playtime_ms + ?, serveur_ms = serveur_ms - ?, last_claim_at = ?, pseudo = ? WHERE uuid = ?',
                [$apres, $consomme, $consomme, $t, $id['name'], $id['uuid']]);
            Banque::journaliserCourant($this->d, $id['uuid'], $avant, $apres, 'temps_de_jeu', '', $t);
            /* Le gain du module Trader a sa propre notification cote launcher. */
            self::ecrireMouvement($this->d, $id['uuid'], $id['name'], $apres - $avant, 'reward',
                $msParCoin < intdiv(self::MS_PAR_HEURE, max(1, (int) (Banque::config()['coins_heure'] ?? 60))) ? 'temps de jeu (Trader)' : 'temps de jeu',
                'relais', $t);

            $r = ['ok' => true, 'credited' => $apres - $avant, 'coins' => $apres];
            if ($apres >= $plafond) {
                $r['reason'] = 'compte_plein';
            }

            return [200, $r];
        });
    }

    private function codePromo(string $corps, array $e, array $id): array
    {
        $b = self::json($corps);
        if ($b === null) {
            return self::mauvaisJson();
        }
        /* Meme normalisation que core/PromoCodeManager.js : un copier-coller
           ramene espaces insecables et caracteres de largeur nulle. */
        $code = preg_replace('/[\s\x{00A0}\x{200B}-\x{200D}\x{FEFF}]/u', '', (string) ($b['code'] ?? '')) ?? '';
        if (strlen($code) < self::PROMO_MIN_LEN || strlen($code) > 4096 || ! preg_match('/^[A-Za-z0-9]+$/', $code)) {
            return [400, ['ok' => false, 'error' => 'code_invalide']];
        }
        $empreinte = hash('sha256', $code);
        $entree = $this->catalogue->promo($empreinte);
        if ($entree === null) {
            return [404, ['ok' => false, 'error' => 'code_invalide']];
        }

        return $this->d->transaction(function () use ($id, $empreinte, $entree) {
            $t = $this->maintenant();
            self::creerPortefeuille($this->d, $id['uuid'], $id['name'], $t);
            $w = $this->portefeuilleVerrouille($id['uuid']);
            $deja = json_decode((string) $w['codes'], true) ?: [];
            if (in_array($empreinte, $deja, true)) {
                return [409, ['ok' => false, 'error' => 'deja_utilise', 'coins' => (int) $w['coins']]];
            }

            $avant = (int) $w['coins'];
            $gain = max(0, (int) ($entree['coins'] ?? 0));
            /* Refuse plutot que tronque : le code reste utilisable plus tard. */
            if ($gain > 0 && $avant + $gain > $this->banque->plafondCourant($id['uuid'])) {
                return [409, ['ok' => false, 'error' => 'compte_plein', 'coins' => $avant]];
            }
            $apres = $avant + $gain;
            $deja[] = $empreinte;
            /* L'empreinte part dans la MEME ecriture que le solde : sinon une
               panne entre les deux permettrait de rejouer le code. */
            $this->d->executer('UPDATE portefeuilles SET coins = ?, codes = ? WHERE uuid = ?',
                [$apres, json_encode($deja), $id['uuid']]);
            Banque::journaliserCourant($this->d, $id['uuid'], $avant, $apres, 'code_promo', '', $t);
            self::ecrireMouvement($this->d, $id['uuid'], $id['name'], $apres - $avant, 'reward',
                'code '.($entree['label'] ?? 'sans libelle'), 'relais', $t);

            return [200, ['ok' => true, 'credited' => $apres - $avant, 'coins' => $apres, 'label' => $entree['label'] ?? null]];
        });
    }

    /** Le prix vient du catalogue, jamais du client. Debit et attribution sont une seule transaction. */
    private function acheter(string $corps, array $e, array $id): array
    {
        $b = self::json($corps);
        if ($b === null) {
            return self::mauvaisJson();
        }
        $piece = $this->catalogue->piece((string) ($b['cosmetic_id'] ?? ''));
        if ($piece === null) {
            return [404, ['ok' => false, 'error' => 'piece_inconnue']];
        }

        return $this->d->transaction(function () use ($id, $piece) {
            $t = $this->maintenant();
            self::creerPortefeuille($this->d, $id['uuid'], $id['name'], $t);
            $w = $this->portefeuilleVerrouille($id['uuid']);
            if ($this->banque->estGele($id['uuid'])) {
                return [403, ['ok' => false, 'error' => 'compte_gele']];
            }

            if ($this->d->un('SELECT 1 AS x FROM cosmetiques WHERE uuid = ? AND cosmetic_id = ?', [$id['uuid'], $piece['id']])) {
                return [409, ['ok' => false, 'error' => 'deja_possede']];
            }
            $avant = (int) $w['coins'];
            /* Reduction du forfait (Gold -1 %, Black -2 %), arrondie en faveur du joueur. */
            $pct = (int) (Banque::config()['niveaux'][$this->banque->tierPour($id['uuid'])]['reduc_boutique_pct'] ?? 0);
            $prix = intdiv((int) $piece['price'] * (100 - max(0, min(100, $pct))), 100);
            if ($avant < $prix) {
                return [409, ['ok' => false, 'error' => 'solde_insuffisant', 'missing' => $prix - $avant, 'coins' => $avant]];
            }

            $apres = $avant - $prix;
            $achat = Depot::uuid();
            $this->d->executer('UPDATE portefeuilles SET coins = ? WHERE uuid = ?', [$apres, $id['uuid']]);
            Banque::journaliserCourant($this->d, $id['uuid'], $avant, $apres, 'achat_boutique', $piece['id'], $t, null, $achat);
            $this->d->inserer('cosmetiques', [
                'uuid' => $id['uuid'], 'cosmetic_id' => $piece['id'], 'pseudo' => $id['name'],
                'origine' => 'achat', 'acquis_le' => Regles::iso($t),
            ]);
            self::ecrireMouvement($this->d, $id['uuid'], $id['name'], -$prix, 'purchase', 'achat '.$piece['id'], 'relais', $t, $achat);

            return [200, ['ok' => true, 'item' => $piece, 'coins' => $apres]];
        });
    }

    private function possedes(string $corps, array $e, array $id): array
    {
        $lignes = $this->d->tous('SELECT cosmetic_id FROM cosmetiques WHERE uuid = ? ORDER BY acquis_le', [$id['uuid']]);

        return [200, ['ok' => true, 'owned' => array_column($lignes, 'cosmetic_id')]];
    }

    /* ------------------------------------------------------------------ */
    /* Banque (voir Banque.php)                                            */
    /* ------------------------------------------------------------------ */

    private function banqueCorps(string $corps): ?array
    {
        return $corps === '' ? [] : self::json($corps);
    }

    private function banqueEtat(string $corps, array $e, array $id): array
    {
        return $this->banque->consulter($id);
    }

    private function banqueTransfert(string $corps, array $e, array $id): array
    {
        $b = $this->banqueCorps($corps);

        return $b === null ? self::mauvaisJson() : $this->banque->envoyerCoins($id, $b);
    }

    private function banqueCadeau(string $corps, array $e, array $id): array
    {
        $b = $this->banqueCorps($corps);

        return $b === null ? self::mauvaisJson() : $this->banque->envoyerCosmetique($id, $b, $this->catalogue);
    }

    private function banqueEpargne(string $corps, array $e, array $id): array
    {
        $b = $this->banqueCorps($corps);

        return $b === null ? self::mauvaisJson() : $this->banque->epargne($id, $b);
    }

    private function banqueNiveau(string $corps, array $e, array $id): array
    {
        $b = $this->banqueCorps($corps);

        return $b === null ? self::mauvaisJson() : $this->banque->changerNiveau($id, $b);
    }

    private function banquePlus(string $corps, array $e, array $id): array
    {
        $b = $this->banqueCorps($corps);

        return $b === null ? self::mauvaisJson() : $this->banque->acheterPlus($id, $b);
    }

    private function banquePlusAnnuler(string $corps, array $e, array $id): array
    {
        $b = $this->banqueCorps($corps);

        return $b === null ? self::mauvaisJson() : $this->banque->annulerPlus($id, $b);
    }

    private function banqueModule(string $corps, array $e, array $id): array
    {
        $b = $this->banqueCorps($corps);

        return $b === null ? self::mauvaisJson() : $this->banque->acheterModule($id, $b);
    }

    private function banqueModuleAnnuler(string $corps, array $e, array $id): array
    {
        $b = $this->banqueCorps($corps);

        return $b === null ? self::mauvaisJson() : $this->banque->annulerModule($id, $b);
    }

    private function banqueReglages(string $corps, array $e, array $id): array
    {
        $b = $this->banqueCorps($corps);

        return $b === null ? self::mauvaisJson() : $this->banque->reglages($id, $b);
    }

    /* ------------------------------------------------------------------ */
    /* DGFO (voir Dgfo.php : la permission y est verifiee a chaque appel)   */
    /* ------------------------------------------------------------------ */

    private function dgfo(string $action, string $corps, array $id): array
    {
        $b = $this->banqueCorps($corps);

        return $b === null ? self::mauvaisJson() : $this->dgfo->traiter($action, $id, $b);
    }

    private function dgfoEtat(string $corps, array $e, array $id): array
    {
        return $this->dgfo('etat', $corps, $id);
    }

    private function dgfoRecherche(string $corps, array $e, array $id): array
    {
        return $this->dgfo('recherche', $corps, $id);
    }

    private function dgfoJoueur(string $corps, array $e, array $id): array
    {
        return $this->dgfo('joueur', $corps, $id);
    }

    private function dgfoHistorique(string $corps, array $e, array $id): array
    {
        return $this->dgfo('historique', $corps, $id);
    }

    private function dgfoAchats(string $corps, array $e, array $id): array
    {
        return $this->dgfo('achats', $corps, $id);
    }

    private function dgfoAbonnements(string $corps, array $e, array $id): array
    {
        return $this->dgfo('abonnements', $corps, $id);
    }

    private function dgfoVirements(string $corps, array $e, array $id): array
    {
        return $this->dgfo('virements', $corps, $id);
    }

    private function dgfoCosmetiques(string $corps, array $e, array $id): array
    {
        return $this->dgfo('cosmetiques', $corps, $id);
    }

    private function dgfoInvestissements(string $corps, array $e, array $id): array
    {
        return $this->dgfo('investissements', $corps, $id);
    }

    private function dgfoCompte(string $corps, array $e, array $id): array
    {
        return $this->dgfo('compte', $corps, $id);
    }

    private function dgfoJournal(string $corps, array $e, array $id): array
    {
        return $this->dgfo('journal', $corps, $id);
    }

    private function dgfoRetirer(string $corps, array $e, array $id): array
    {
        return $this->dgfo('retirer', $corps, $id);
    }

    private function dgfoGeler(string $corps, array $e, array $id): array
    {
        return $this->dgfo('geler', $corps, $id);
    }

    private function dgfoDegeler(string $corps, array $e, array $id): array
    {
        return $this->dgfo('degeler', $corps, $id);
    }

    private function dgfoCosmetiqueRetirer(string $corps, array $e, array $id): array
    {
        return $this->dgfo('cosmetique-retirer', $corps, $id);
    }

    /* ------------------------------------------------------------------ */
    /* Invest (bourse virtuelle)                                           */
    /* ------------------------------------------------------------------ */

    /**
     * Seme les actifs systeme une seule fois (actifs manquants uniquement). Un
     * reglage evite de repasser dessus a chaque requete. La methode semer()
     * reste de toute facon idempotente.
     */
    private function assurerInvest(): void
    {
        /* Le marche ne contient plus d'actif systeme (15/12/2026) : une seule
           fois, on ferme ceux qui existaient et on rembourse leurs detenteurs.
           Le reglage n'est pose qu'APRES, pour qu'un echec soit rejoue. */
        if ($this->d->reglage('invest_systeme_retire') !== '1') {
            $this->invest->retirerActifsSysteme();
            $this->d->poserReglage('invest_systeme_retire', '1');
            $this->d->poserReglage('invest_seme', '1');

            return;
        }
        if ($this->d->reglage('invest_seme') === '1') {
            return;
        }
        $this->invest->semer();
        $this->d->poserReglage('invest_seme', '1');
    }

    /** L'action offerte du mois. Une panne ne doit jamais bloquer le solde ni Invest. */
    private function offrirAction(array $id): void
    {
        try {
            $this->invest->offrir($id);
        } catch (\Throwable $x) {
            error_log('Oryven, action offerte : '.$x->getMessage());
        }
    }

    private function investEtat(string $corps, array $e, array $id): array
    {
        $this->assurerInvest();
        $this->offrirAction($id);

        return $this->invest->consulter($id);
    }

    private function investDetail(string $corps, array $e, array $id): array
    {
        $this->assurerInvest();
        $b = $this->banqueCorps($corps);

        return $b === null ? self::mauvaisJson() : $this->invest->detail($id, $b);
    }

    private function investAcheter(string $corps, array $e, array $id): array
    {
        $this->assurerInvest();
        $b = $this->banqueCorps($corps);

        return $b === null ? self::mauvaisJson() : $this->invest->acheter($id, $b);
    }

    private function investVendre(string $corps, array $e, array $id): array
    {
        $this->assurerInvest();
        $b = $this->banqueCorps($corps);

        return $b === null ? self::mauvaisJson() : $this->invest->vendre($id, $b);
    }

    private function investCreer(string $corps, array $e, array $id): array
    {
        $this->assurerInvest();
        $b = $this->banqueCorps($corps);

        return $b === null ? self::mauvaisJson() : $this->invest->creer($id, $b);
    }

    private function investGerer(string $corps, array $e, array $id): array
    {
        $this->assurerInvest();
        $b = $this->banqueCorps($corps);

        return $b === null ? self::mauvaisJson() : $this->invest->gerer($id, $b);
    }

    /* ------------------------------------------------------------------ */
    /* Presence (badge dans le TAB, cosmetiques vus par les autres)        */
    /* ------------------------------------------------------------------ */

    private function jetonPresence(string $corps, array $e, array $id): array
    {
        $jeton = Jetons::frapper($this->secret(), Jetons::PRESENCE, [
            'u' => $id['uuid'], 'n' => $id['name'],
            'x' => $this->maintenant() + self::PRESENCE_TOKEN_TTL_SEC * 1000,
        ]);

        return [200, ['ok' => true, 'token' => $jeton, 'ttl' => self::PRESENCE_TOKEN_TTL_SEC]];
    }

    private function identitePresence(array $e): ?array
    {
        return Jetons::identite($this->secret(), Jetons::PRESENCE,
            trim((string) ($e['x-evergreen-presence'] ?? '')), $this->maintenant());
    }

    /**
     * Le corps n'annonce que des IDENTIFIANTS de pieces, filtres par le
     * catalogue puis par la possession reelle : un client modifie ne peut ni
     * inventer une piece, ni montrer une cape qu'il n'a pas payee.
     */
    private function cosmetiquesAnnonces(array $b, string $uuid): array
    {
        $brut = is_array($b['cos'] ?? null) ? array_slice($b['cos'], 0, self::PRESENCE_COS_MAX) : [];
        $parEmplacement = [];
        foreach ($brut as $x) {
            $p = $this->catalogue->piece((string) $x);
            if ($p !== null && ! isset($parEmplacement[$p['slot']])) {
                $parEmplacement[$p['slot']] = $p['id'];
            }
        }
        $demandes = array_values($parEmplacement);
        if (! $demandes) {
            return [];
        }
        $possede = array_column($this->d->tous('SELECT cosmetic_id FROM cosmetiques WHERE uuid = ?', [$uuid]), 'cosmetic_id');
        $garde = array_values(array_intersect($demandes, $possede));
        sort($garde);

        return $garde;
    }

    private function presenceAnnonce(string $corps, array $e): array
    {
        $id = $this->identitePresence($e);
        if ($id === null) {
            return [401, ['ok' => false, 'error' => 'non_authentifie']];
        }
        $b = self::json($corps);
        if ($b === null) {
            return self::mauvaisJson();
        }
        if (! Regles::estPseudo($id['name'])) {
            return [400, ['ok' => false, 'error' => 'invalid_name']];
        }
        /* Le jeton de presence vit lui aussi plusieurs heures : un joueur
           banni ne s'affiche plus, ni lui ni ses cosmetiques. */
        if ($this->estBanni($id['uuid'])) {
            $this->d->executer('DELETE FROM presences WHERE uuid = ?', [$id['uuid']]);

            return [403, ['ok' => false, 'error' => 'banni']];
        }

        $this->d->mettreANiveau();

        /* « launcher » : launcher ouvert, jeu ferme (« En ligne » pour les
           amis). Tout le reste, y compris l'annonce du mod qui ne porte pas
           ce champ, vaut « jeu ». */
        $etat = ($b['state'] ?? '') === 'launcher' ? 'launcher' : 'jeu';
        $version = $etat === 'jeu' ? mb_substr((string) ($b['version'] ?? ''), 0, 24) : '';
        $serveur = $etat === 'jeu'
            ? preg_replace('/:25565$/', '', strtolower(trim(mb_substr((string) ($b['server'] ?? ''), 0, 255))))
            : '';

        $t = $this->maintenant();
        $avant = $this->d->un('SELECT server, version, etat, depuis, cos FROM presences WHERE uuid = ? AND expire > ?', [$id['uuid'], $t]);
        $memeEtat = $avant !== null && (string) $avant['etat'] === $etat;

        /* Une annonce sans serveur ne dit pas « aucun serveur », elle ne dit
           rien : le launcher l'ignore, le mod le sait. On garde ce qu'on savait
           — mais seulement pendant la MEME partie : un retour au launcher
           efface le serveur de la partie precedente. */
        if ($memeEtat && $serveur === '') {
            $serveur = (string) $avant['server'];
        }
        if ($memeEtat && $version === '') {
            $version = (string) $avant['version'];
        }
        /* « Depuis » : debut de l'etat courant, pour « En jeu depuis 40 min ». */
        $depuis = $memeEtat && (int) $avant['depuis'] > 0 ? (int) $avant['depuis'] : $t;

        /* Le launcher renouvelle SA annonce (etat « jeu », sans champ `cos`) pendant
           que le mod annonce la sienne, avec les cosmetiques. Une annonce qui ne
           parle pas de cosmetiques ne doit pas effacer ceux qu'une autre vient de
           donner : avant, chaque renouvellement du launcher remettait la liste a
           vide, et personne ne voyait jamais les cosmetiques des autres. */
        if ($etat !== 'jeu') {
            $cos = [];
        } elseif (array_key_exists('cos', $b)) {
            $cos = $this->cosmetiquesAnnonces($b, $id['uuid']);
        } else {
            $garde = $memeEtat ? json_decode((string) ($avant['cos'] ?? '[]'), true) : [];
            $cos = is_array($garde) ? $garde : [];
        }

        $this->d->remplacer('presences', [
            'uuid' => $id['uuid'], 'name' => $id['name'], 'version' => $version, 'server' => $serveur,
            'cos' => json_encode($cos),
            'seen' => $t, 'expire' => $t + self::PRESENCE_TTL_SEC * 1000,
            'etat' => $etat, 'depuis' => $depuis,
        ], ['uuid']);
        /* Le serveur ANNONCE, pas celui qu'on a garde : le launcher et le menu
           n'en envoient aucun, ils ne rapportent donc rien. */
        if ($etat === 'jeu' && trim((string) ($b['server'] ?? '')) !== '') {
            $this->compterTempsServeur($id, $t);
        }
        $this->peutEtrePurger();

        return [200, ['ok' => true, 'ttl' => self::PRESENCE_TTL_SEC, 'refreshed' => true]];
    }

    /** Le mod annonce toutes les 45 s : au-dela de cet ecart, il y a eu une coupure. */
    private const ECART_ANNONCE_MAX_MS = 120000;

    private function compterTempsServeur(array $id, int $t): void
    {
        $this->d->transaction(function () use ($id, $t) {
            self::creerPortefeuille($this->d, $id['uuid'], $id['name'], $t);
            $w = $this->portefeuilleVerrouille($id['uuid']);
            $ecart = $w['serveur_vu'] === null ? 0 : $t - (int) $w['serveur_vu'];
            if ($ecart < 0 || $ecart > self::ECART_ANNONCE_MAX_MS) {
                $ecart = 0;
            }
            $this->d->executer('UPDATE portefeuilles SET serveur_ms = ?, serveur_vu = ? WHERE uuid = ?',
                [min((int) $w['serveur_ms'] + $ecart, self::MAX_CLAIM_MS), $t, $id['uuid']]);
        });
    }

    private function presenceDepart(string $corps, array $e): array
    {
        $id = $this->identitePresence($e);
        if ($id === null) {
            return [401, ['ok' => false, 'error' => 'non_authentifie']];
        }
        $this->d->executer('DELETE FROM presences WHERE uuid = ?', [$id['uuid']]);

        return [200, ['ok' => true, 'removed' => true]];
    }

    private function presenceVerifier(string $corps): array
    {
        $b = self::json($corps);
        if ($b === null) {
            return self::mauvaisJson();
        }
        $demandes = is_array($b['uuids'] ?? null) ? array_slice($b['uuids'], 0, self::PRESENCE_CHECK_MAX) : [];
        $valides = array_values(array_unique(array_filter(
            array_map(fn ($u) => strtolower(trim((string) $u)), $demandes), [Regles::class, 'estUuid'])));

        $users = [];
        $cosmetiques = [];
        if ($valides) {
            $this->d->mettreANiveau();
            $lignes = $this->d->tous(
                /* Seuls les joueurs EN JEU portent un badge : un launcher
                   ouvert n'est sur aucun serveur. */
                "SELECT uuid, cos FROM presences WHERE expire > ? AND etat <> 'launcher' AND uuid IN (".implode(',', array_fill(0, count($valides), '?')).')',
                array_merge([$this->maintenant()], $valides));
            foreach ($lignes as $l) {
                $users[] = $l['uuid'];
                $cos = json_decode((string) $l['cos'], true);
                if (is_array($cos) && $cos) {
                    $cosmetiques[$l['uuid']] = $cos;
                }
            }
        }

        /* `users` reste tel quel pour les jars deja distribues ; `cosmetics`
           est un OBJET, meme vide. */
        return [200, ['count' => count($users), 'users' => $users, 'cosmetics' => (object) $cosmetiques]];
    }

    private function sante(): array
    {
        return [200, ['ok' => true, 'persistence' => 'MySQL Oryven, ttl '.self::PRESENCE_TTL_SEC.'s']];
    }

    /**
     * Ma propre presence : l'etat et le serveur que le jeu a annonces pour CE
     * compte. Le launcher la relit pour le Rich Presence Discord (« Joue a un
     * serveur : <nom> ») : le serveur est connu du mod, pas du launcher. Rien
     * d'autre que ce que le compte a lui-meme annonce.
     */
    private function maPresence(string $corps, array $e, array $id): array
    {
        $p = $this->d->un('SELECT etat, version, server FROM presences WHERE uuid = ? AND expire > ?',
            [$id['uuid'], $this->maintenant()]);

        return [200, [
            'ok' => true,
            'etat' => (string) ($p['etat'] ?? ''),
            'version' => (string) ($p['version'] ?? ''),
            'server' => (string) ($p['server'] ?? ''),
        ]];
    }

    private function enLigne(): array
    {
        $n = (int) ($this->d->un('SELECT COUNT(*) AS n FROM presences WHERE expire > ?', [$this->maintenant()])['n'] ?? 0);

        return [200, ['ok' => true, 'enLigne' => $n, 'complet' => true, 'fenetre' => self::PRESENCE_TTL_SEC]];
    }

    private function joignable(): array
    {
        return [200, ['ok' => true, 'depuis' => 'WebStrator (oryven-client.com)', 'cibles' => (object) ($this->sonde)()]];
    }

    /* ------------------------------------------------------------------ */
    /* Preuve par certificat                                               */
    /* ------------------------------------------------------------------ */

    private function defi(): array
    {
        $defi = Jetons::frapperDefi($this->secret(), $this->maintenant() + self::DEFI_TTL_SEC * 1000);

        return [200, ['ok' => true, 'defi' => $defi, 'ttl' => self::DEFI_TTL_SEC]];
    }

    private function session(string $corps): array
    {
        $b = self::json($corps);
        if ($b === null) {
            return self::mauvaisJson();
        }
        $secret = $this->secret();
        $t = $this->maintenant();
        $defi = (string) ($b['defi'] ?? '');

        $vu = Jetons::lireDefi($secret, $defi, $t);
        if ($vu === null) {
            return [401, ['ok' => false, 'error' => 'defi_inconnu_ou_expire']];
        }

        $verdict = Certificat::verifierPreuve([
            'uuid' => $b['uuid'] ?? null,
            'expiresAt' => $b['expiresAt'] ?? null,
            'publicKey' => $b['publicKey'] ?? null,
            'signatureMojang' => $b['signatureMojang'] ?? null,
            'defi' => $defi,
            'signatureDefi' => $b['signatureDefi'] ?? null,
        ], $this->clesCertificat, $t);
        if (! $verdict['ok']) {
            return [401, ['ok' => false, 'error' => 'preuve_refusee', 'motif' => $verdict['motif']]];
        }

        $uuid = Regles::uuidCanonique($verdict['uuid']);
        $profil = Certificat::verifierProfilSigne($b['profil'] ?? null, $uuid, $this->clesProfil, $t);
        if (! $profil['ok']) {
            return [401, ['ok' => false, 'error' => 'profil_refuse', 'motif' => $profil['motif']]];
        }

        /* Non-rejeu : la cle primaire rend la marque ATOMIQUE, ce que KV ne
           savait pas faire. Une meme preuve ne sert qu'une fois. */
        if (! $this->d->insererSiAbsent('defis_utilises', ['nonce' => $vu['nonce'], 'expire' => $vu['expireA']])) {
            return [401, ['ok' => false, 'error' => 'defi_deja_utilise']];
        }
        $this->peutEtrePurger();

        $jeton = Jetons::frapper($secret, Jetons::SESSION, [
            'u' => $uuid, 'n' => $profil['name'], 'x' => $t + self::SESSION_TTL_SEC * 1000,
        ]);

        return [200, ['ok' => true, 'token' => $jeton, 'ttl' => self::SESSION_TTL_SEC, 'uuid' => $uuid, 'name' => $profil['name']]];
    }

    /* ------------------------------------------------------------------ */
    /* Version publiee, acces serveur, diagnostic                          */
    /* ------------------------------------------------------------------ */

    private function version(): array
    {
        $v = $this->d->un('SELECT * FROM versions ORDER BY publie_le DESC, id DESC LIMIT 1');
        if ($v === null) {
            return [200, ['ok' => true, 'version' => null]];
        }

        return [200, [
            'ok' => true,
            'version' => mb_substr($v['version'], 0, 32),
            'minimum' => mb_substr((string) $v['minimum'], 0, 32),
            /* Le lien direct de la release ne sert plus a rien (depot prive) :
               le launcher ouvre la page du site, qui decide. */
            'url' => (string) $v['url'] !== '' && $this->pageTelechargement !== ''
                ? $this->pageTelechargement : mb_substr((string) $v['url'], 0, 500),
            'notes' => mb_substr((string) $v['notes'], 0, 2000),
        ]];
    }

    /**
     * Le lien signe d'un fichier de mise a jour (manifeste, signature ou charge).
     * Reserve aux comptes authentifies : un lien de telechargement du launcher
     * ne se donne pas au premier venu. Le launcher verifie lui-meme la signature :
     * ce lien ne decide de rien, il dit seulement ou aller chercher.
     */
    private function majLien(string $corps, array $e, array $id): array
    {
        $b = self::json($corps);
        if ($b === null) {
            return self::mauvaisJson();
        }
        $nom = (string) ($b['nom'] ?? '');
        if (! in_array($nom, ['manifeste', 'signature', 'charge'], true)) {
            return [400, ['ok' => false, 'error' => 'nom_invalide']];
        }
        if ($this->lienMaj === null) {
            return [503, ['ok' => false, 'error' => 'maj_indisponible']];
        }
        try {
            [$version, $url] = ($this->lienMaj)($nom);
        } catch (Throwable $ex) {
            return [503, ['ok' => false, 'error' => 'maj_indisponible']];
        }

        return [200, ['ok' => true, 'version' => $version, 'url' => $url]];
    }

    /** Verdict d'acces d'un UUID : licencie ? banni ? Leve si la base est injoignable. */
    public static function verdict(Depot $d, string $uuid, int $maintenant): array
    {
        $j = $d->un('SELECT banni, motif_ban FROM joueurs WHERE uuid = ?', [$uuid]);
        if ($j !== null && (int) $j['banni'] === 1) {
            return ['licensed' => false, 'banned' => true, 'motif' => $j['motif_ban'] ?: null];
        }
        $l = $d->un('SELECT * FROM licences WHERE uuid = ?', [$uuid]);

        return ['licensed' => Regles::licenceValide($l, $maintenant), 'banned' => false, 'motif' => null];
    }

    /**
     * Le serveur Minecraft demande pour AUTRUI : il s'authentifie par la cle
     * de serveur, et chaque verdict est signe (HMAC sur un alea fourni par le
     * plugin) pour qu'un faux relais ne puisse pas repondre « oui ».
     */
    private function acces(string $corps, array $e): array
    {
        $attendue = (string) $this->d->reglage('cle_serveur');
        $fournie = (string) ($e['x-evergreen-server-key'] ?? '');
        if ($attendue === '' || ! hash_equals($attendue, $fournie)) {
            return [401, ['ok' => false, 'error' => 'unauthorized']];
        }
        $b = self::json($corps);
        if ($b === null) {
            return self::mauvaisJson();
        }
        $nonce = preg_replace('/[^A-Za-z0-9_-]/', '', mb_substr((string) ($b['nonce'] ?? ''), 0, 64));

        if (is_array($b['uuids'] ?? null)) {
            $uuids = [];
            foreach (array_slice($b['uuids'], 0, self::ACCESS_LOT_MAX) as $u) {
                $u = strtolower(trim((string) $u));
                if (Regles::estUuid($u) && ! in_array($u, $uuids, true)) {
                    $uuids[] = $u;
                }
            }
            if (! $uuids) {
                return [400, ['ok' => false, 'error' => 'invalid_uuid']];
            }
            $resultats = [];
            foreach ($uuids as $u) {
                $resultats[$u] = $this->verdictSigne($attendue, $nonce, $u);
            }

            return [200, ['ok' => true, 'results' => (object) $resultats]];
        }

        $uuid = strtolower(trim((string) ($b['uuid'] ?? '')));
        if (! Regles::estUuid($uuid)) {
            return [400, ['ok' => false, 'error' => 'invalid_uuid']];
        }

        return [200, array_merge(['ok' => true], $this->verdictSigne($attendue, $nonce, $uuid))];
    }

    private function verdictSigne(string $cle, string $nonce, string $uuid): array
    {
        $t = $this->maintenant();
        $v = self::verdict($this->d, $uuid, $t);

        return [
            'licensed' => $v['licensed'], 'banned' => $v['banned'], 'motif' => $v['motif'],
            'emis_a' => $t,
            'sig' => Jetons::signerVerdict($cle, $nonce, $uuid, $v['licensed'], $v['banned'], $t),
        ];
    }

    private function diagnostic(string $corps, array $e, array $id): array
    {
        $l = $this->d->un('SELECT * FROM licences WHERE uuid = ?', [$id['uuid']]);
        if (! (Regles::licenceValide($l, $this->maintenant()) && (int) $l['admin'] === 1)) {
            return [403, ['ok' => false, 'error' => 'reserve_administrateur']];
        }

        $lectures = [];
        foreach (['joueurs', 'licences', 'portefeuilles', 'transactions', 'cosmetiques', 'amities', 'connexions', 'actions_admin'] as $table) {
            try {
                $n = (int) ($this->d->un('SELECT COUNT(*) AS n FROM '.$table)['n'] ?? 0);
                $lectures[$table] = ['ok' => true, 'lignes' => $n];
            } catch (Throwable $ex) {
                $lectures[$table] = ['ok' => false, 'erreur' => $ex->getMessage()];
            }
        }
        try {
            $ligne = $this->d->inserer('actions_admin', [
                'admin' => 'relais', 'cible_uuid' => $id['uuid'], 'cible_pseudo' => $id['name'],
                'action' => 'diagnostic', 'detail' => 'controle d acces en ecriture', 'motif' => '',
                'cree_le' => Regles::iso($this->maintenant()),
            ]);
            $ecriture = ['ok' => true, 'id' => $ligne];
        } catch (Throwable $ex) {
            $ecriture = ['ok' => false, 'erreur' => $ex->getMessage()];
        }
        $ko = array_keys(array_filter($lectures, fn ($x) => ! $x['ok']));

        return [200, [
            'ok' => $ecriture['ok'] && ! $ko,
            'demande_par' => ['uuid' => $id['uuid'], 'pseudo' => $id['name']],
            'horodatage' => Regles::iso($this->maintenant()),
            'lectures' => $lectures,
            'ecriture' => $ecriture,
            'conclusion' => $ecriture['ok'] && ! $ko
                ? 'Le relais lit et ecrit la base Oryven sans obstacle.'
                : 'Probleme d acces a la base Oryven : '.($ko ? implode(', ', $ko).' illisible(s)' : 'ecriture refusee').'.',
        ]];
    }
}
