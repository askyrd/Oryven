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
        'multiplicateur_jeu' => 2,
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
];
