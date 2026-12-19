"use strict";

/**
 * Mise a jour obligatoire : un launcher trop en retard ne lance plus le jeu.
 *
 * Le versionnement est « majeur.mineur.correctif » (1.30.1). Un correctif ne
 * compte JAMAIS comme une mise a jour a imposer : il corrige sans rien
 * changer. Le retard se mesure donc en versions MINEURES :
 *
 *   2.8.4  -> 2.10.1 : 2 versions de retard  -> bloque
 *   2.9.0  -> 2.10.1 : 1 version de retard   -> autorise
 *   1.30.1 -> 2.0.0  : un changement de majeur compte pour DEUX -> bloque
 *
 * Fonction pure : aucun acces reseau ni disque, testable seule.
 */

/** Seuil : a partir de ce retard (en versions), le bouton Jouer est bloque. */
const SEUIL_RETARD = 2;

function decouper(v) {
  const p = String(v == null ? "" : v).split(".").map((n) => parseInt(n, 10));
  return [p[0] || 0, p[1] || 0, p[2] || 0];
}

/**
 * Nombre de versions de retard de `courante` sur `derniere` (0 si a jour ou
 * en avance). Un nouveau majeur compte pour SEUIL_RETARD d'un coup.
 */
function retard(courante, derniere) {
  const [cM, cm] = decouper(courante);
  const [dM, dm] = decouper(derniere);
  if (dM > cM) return SEUIL_RETARD;
  if (dM < cM) return 0;
  return Math.max(0, dm - cm);
}

/** Ce launcher doit-il etre mis a jour avant de pouvoir lancer le jeu ? */
function miseAJourObligatoire(courante, derniere, seuil = SEUIL_RETARD) {
  if (!derniere) return false;
  return retard(courante, derniere) >= seuil;
}

module.exports = { SEUIL_RETARD, retard, miseAJourObligatoire };
