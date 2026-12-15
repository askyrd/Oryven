<?php

/*
 * Reglages de la Banque Oryven : LE seul endroit ou ils vivent.
 *
 * Modifier une valeur ici suffit : aucun autre fichier ne la recopie.
 * Tous les montants sont des entiers (Ory Coins). Les taux d'interet sont en
 * points de base : 150 = 1,5 %.
 *
 * Le bonus Oryven+ (750) superieur a son prix (250) est VOULU par Askyrd : il
 * compense le retrait des comptes hors-ligne d'Oryven+ (reserves aux admins).
 */

return [
    'niveaux' => [
        'basic' => [
            'nom' => 'Oryven Basic',
            'prix' => 0,
            'courant_max' => 10000,
            'reception_max' => 2500,
            'reception_fenetre_h' => 48,
            'cosmetiques_envoi' => 1,
            'cosmetiques_reception' => 1,
            'epargne_max' => 15000,
            'interets_pb' => 150,
            /* Parties simultanees : Basic une seule, Gold deux, Black six
               (le launcher borne les lancements sur cette valeur). */
            'instances_max' => 1,
        ],
        'gold' => [
            'nom' => 'Oryven Gold',
            'prix' => 500,
            'courant_max' => 35000,
            'reception_max' => 15000,
            'reception_fenetre_h' => 84,
            'cosmetiques_envoi' => 3,
            'cosmetiques_reception' => 3,
            'epargne_max' => 50000,
            'interets_pb' => 200,
            'instances_max' => 2,
        ],
        'black' => [
            'nom' => 'Oryven Black',
            'prix' => 1250,
            'courant_max' => 85000,
            'reception_max' => 35000,
            'reception_fenetre_h' => 84,
            'cosmetiques_envoi' => 5,
            'cosmetiques_reception' => 5,
            'epargne_max' => 100000,
            'interets_pb' => 250,
            'instances_max' => 6,
        ],
    ],

    /* Duree d'un abonnement de compte (Gold, Black), et unite d'un « mois »
       d'engagement. */
    'abonnement_jours' => 30,

    /*
     * Engagements : on paie plusieurs mois d'un coup contre une reduction.
     *
     * Les durees sont en MOIS (1 mois = abonnement_jours). La reduction est en
     * points de mille : 50 = 5 %, 24 = 2,4 %. Prix facture =
     *   floor( prix_mois * mois * (1000 - reduction) / 1000 ).
     *
     * `comptes` s'applique a Gold et Black (prix_mois = niveaux[tier].prix).
     * `plus` a sa propre grille et son propre prix mensuel (Oryven+ etait
     * vendu par 7 jours ; 1 mois ~ 4 semaines a 250 = 1000).
     */
    'engagements' => [
        'mois_possibles' => [1, 3, 6, 12],
        'comptes' => [1 => 0, 3 => 50, 6 => 75, 12 => 100],
        'plus'    => ['prix_mois' => 1000, 1 => 0, 3 => 24, 6 => 33, 12 => 45],
        /* Grille commune aux modules (Extra+, BusinessMan, Trader), la meme
           qu'Oryven+. Chaque module a son propre prix mensuel plus bas. */
        'modules' => [1 => 0, 3 => 24, 6 => 33, 12 => 45],
    ],

    /* Ory Coins gagnes par heure de jeu, sans Oryven+ (avec : plus.coins_heure). */
    'coins_heure' => 30,

    /* Une periode d'interets. */
    'interets_periode_h' => 72,

    /* Fenetre glissante des quotas de cosmetiques (envois et receptions, comptes a part). */
    'cosmetiques_fenetre_jours' => 30,

    'plus' => [
        'nom' => 'Licence Oryven+',
        'prix' => 250,
        'duree_jours' => 7,
        'bonus' => 750,
        'amis_max' => 35,
        /* Gain horaire avec Oryven+ (au lieu de coins_heure, plus haut). */
        'coins_heure' => 40,
    ],

    /*
     * Modules : abonnements CUMULABLES entre eux et avec Oryven+, vendus au
     * mois comme Oryven+ (grille engagements.modules). Pas de bonus. Chacun
     * modifie des plafonds, jamais un solde. Leur effet est additif :
     *
     *  - extra    : +40 amis (avec Oryven+ a 35 : 10 + 25 + 40 = 75).
     *  - business : cosmetiques envoyes ET recus x2 (selon l'offre de compte).
     *  - trader   : epargne +35 %, reception d'argent +15 %.
     *
     * Les pourcentages sont en pour-cent (35 = +35 %) ; le multiplicateur est
     * un entier. Ajouter un module = une entree ici + rien d'autre (le code
     * boucle sur cette table).
     *
     * `min_tier` (optionnel) : forfait de compte minimum pour souscrire le
     * module. Trader est reserve a Gold et Black ; un compte Basic ne peut pas
     * l'acheter (verrou serveur dans acheterModule, et cadenas affiche). Rang :
     * basic < gold < black.
     */
    'modules' => [
        'extra' => [
            'nom' => 'Extra+',
            'prix_mois' => 300,
            'amis_bonus' => 40,
        ],
        'business' => [
            'nom' => 'BusinessMan',
            'prix_mois' => 600,
            'cosmetiques_mult' => 2,
        ],
        'trader' => [
            'nom' => 'Trader',
            'prix_mois' => 600,
            'epargne_pct' => 35,
            'reception_pct' => 15,
            'min_tier' => 'gold',
        ],
    ],

    /* Sans Oryven+. */
    'amis_max' => 10,

    /* Operations d'argent par joueur et par minute (transferts, epargne, achats). */
    'operations_par_minute' => 10,

    /* Plus gros montant accepte dans une seule operation. */
    'montant_max' => 1000000,

    /*
     * Invest : la bourse virtuelle d'Oryven, en Ory Coins.
     *
     * Chaque actif est un POOL de liquidite a produit constant (AMM) :
     * `reserve_oc` et `reserve_actions` avec k = reserve_oc * reserve_actions.
     * Le prix vaut reserve_oc / reserve_actions. Acheter q actions les retire
     * du pool et y verse des OC (le prix monte) ; vendre fait l'inverse (il
     * baisse). Les arrondis sont TOUJOURS en faveur du pool (achat au plafond,
     * vente au plancher), et des frais sont preleves : un aller-retour immediat
     * perd donc toujours un peu. Un joueur seul ne peut pas extraire la
     * liquidite de depart ni fabriquer des OC ; les frais sortent de la
     * circulation (masse monetaire deflationniste). Tout est recalcule et
     * verifie cote serveur, jamais seulement dans l'interface.
     */
    'invest' => [
        /* Frais pris sur chaque ordre, en points de base (100 = 1 %). */
        'frais_pb' => 100,

        /* Portefeuille : nombre maximum d'actifs DIFFERENTS detenus a la fois.
           Absolu, identique pour Basic, Gold et Black. Acheter davantage d'un
           actif deja detenu ne prend pas de nouvelle place. */
        'portefeuille_max_actifs' => 3,

        /* Plus grosse quantite d'actions dans un seul ordre (anti-manipulation :
           borne le slippage qu'un ordre peut provoquer). */
        'max_par_operation' => 100000,

        /* Ordres d'investissement par joueur et par minute. */
        'operations_par_minute' => 12,

        /* On ne vide jamais le pool jusqu'a zero action (le prix tendrait vers
           l'infini) : au moins ce nombre d'actions reste toujours dans le pool. */
        'actions_pool_min' => 1,

        /* Creation d'un actif : INTERDITE en Basic ; un SEUL par joueur en Gold
           et Black. Rang : basic < gold < black. Les bornes empechent les
           valeurs absurdes ; apres creation, le symbole, le nombre total
           d'actions et le prix initial ne sont plus modifiables. */
        'creation' => [
            'min_tier' => 'gold',
            'max_par_joueur' => 1,
            'actions_total_min' => 1000,
            'actions_total_max' => 10000000,
            'prix_initial_min' => 1,
            'prix_initial_max' => 100000,
        ],

        /* Actifs « systeme » semes a l'installation (sans proprietaire). Le pool
           part avec reserve_actions = actions (rien en circulation) et
           reserve_oc = prix * actions. La variation sur 24 h part de 0 : elle se
           construit sur les ECHANGES REELS, aucune donnee n'est inventee. */
        'actifs_systeme' => [
            ['symbole' => 'ASKYR', 'nom' => 'Askyrd Corporation', 'logo' => 'A', 'prix' => 1245, 'actions' => 100000,
                'description' => 'La holding fondatrice d\'Oryven. Solide, suivie de pres par le marche.'],
            ['symbole' => 'VANTA', 'nom' => 'Vanta Industries', 'logo' => 'V', 'prix' => 824, 'actions' => 100000,
                'description' => 'Industrie lourde et infrastructures. Cyclique, volatile.'],
            ['symbole' => 'EVER', 'nom' => 'EverGreen Group', 'logo' => 'E', 'prix' => 3420, 'actions' => 100000,
                'description' => 'L\'ancien nom, devenu valeur refuge du marche Oryven.'],
            ['symbole' => 'ORY', 'nom' => 'Oryven Technologies', 'logo' => 'O', 'prix' => 980, 'actions' => 100000,
                'description' => 'Le launcher, le relais, les mods. Croissance reguliere.'],
            ['symbole' => 'NEXA', 'nom' => 'Nexa Studio', 'logo' => 'N', 'prix' => 612, 'actions' => 100000,
                'description' => 'Studio creatif. Jeune, nerveux, imprevisible.'],
            ['symbole' => 'CUBE', 'nom' => 'Cube Interactive', 'logo' => 'C', 'prix' => 450, 'actions' => 100000,
                'description' => 'Mini-jeux et serveurs. Petite capitalisation, gros potentiel.'],
        ],
    ],
];
