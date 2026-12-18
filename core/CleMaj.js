"use strict";

/**
 * Cle PUBLIQUE qui authentifie les mises a jour (Ed25519, 32 octets en
 * hexadecimal). La cle privee correspondante n'est dans aucun depot : elle est
 * dans le secret GitHub ORYVEN_UPDATE_KEY et dans la sauvegarde de
 * l'editeur. La perdre rend les launchers deja installes incapables
 * d'accepter une mise a jour ; la changer oblige a republier un launcher complet.
 */
module.exports = "e12c068f4d52b28837c8d298df8ca31b7f948ad365272fd6e94dcaff5460196b";
