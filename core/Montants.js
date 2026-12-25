"use strict";

/**
 * L'ecriture des montants d'Ory Coins, a un seul endroit : « 1,250,000 ».
 *
 * La virgule ASCII, et jamais le format francais : son separateur est une espace fine
 * insecable que la police du jeu ne connait pas (« 10*000 »).
 */
const montant = (n) => Number(n || 0).toLocaleString("en-US", { maximumFractionDigits: 0 });

module.exports = { montant };
