<?php

/*
 * DGFO (Direction Generale des Fonds Oryven) : les limites.
 *
 * Lues par le SERVEUR seul (src/Noyau/Dgfo.php). Le launcher les affiche, il
 * ne les decide jamais.
 */
return [
    /* Plafond absolu du compte central, en Ory Coins. */
    'plafond' => 15000000,

    /* Retraits d'un agent : 75 000 OC. Chaque retrait compte pendant 84 h, ce
       qui garantit a la fois « 75 000 au plus sur 72 h » et une remise a zero
       84 h apres. */
    'agent_max' => 75000,
    'agent_heures' => 84,

    /* Cosmetiques retires par un agent : 5 sur 72 h glissantes. */
    'cosmetiques_max' => 5,
    'cosmetiques_heures' => 72,
];
