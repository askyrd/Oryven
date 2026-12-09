<?php

/*
 * Reglages de la Banque Oryven : LE seul endroit ou ils vivent.
 *
 * Modifier une valeur ici suffit : aucun autre fichier ne la recopie.
 * Tous les montants sont des entiers (Ory Coins). Les taux d'interet sont en
 * points de base : 150 = 1,5 %.
 *
 * Le bonus Oryven+ (500) superieur a son prix (250) est VOULU par Askyrd.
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
        ],
    ],

    /* Duree d'un abonnement de compte (Gold, Black). */
    'abonnement_jours' => 30,

    /* Une periode d'interets. */
    'interets_periode_h' => 72,

    /* Fenetre glissante des quotas de cosmetiques (envois et receptions, comptes a part). */
    'cosmetiques_fenetre_jours' => 30,

    'plus' => [
        'nom' => 'Licence Oryven+',
        'prix' => 250,
        'duree_jours' => 7,
        'bonus' => 500,
        'amis_max' => 35,
        'multiplicateur_jeu' => 2,
    ],

    /* Sans Oryven+. */
    'amis_max' => 10,

    /* Operations d'argent par joueur et par minute (transferts, epargne, achats). */
    'operations_par_minute' => 10,

    /* Plus gros montant accepte dans une seule operation. */
    'montant_max' => 1000000,
];
