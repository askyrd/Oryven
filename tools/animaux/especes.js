"use strict";

/**
 * Les especes de compagnons, decrites boite par boite.
 *
 * ------------------------------------------------------------------------
 * Pourquoi cette refonte
 * ------------------------------------------------------------------------
 *
 * Les quarante-huit premiers compagnons etaient trois silhouettes abstraites
 * — « sprout », « guardian », « wisp » — declinees en seize couleurs. Un
 * noyau, une tete, des rubans. Le proprietaire les a comparees aux
 * compagnons d'un gros serveur : un carlin, un shiba, un panda, un pingouin,
 * reconnaissables en une seconde. Il avait raison. « Compagnon » promet un
 * animal, pas un assemblage de cubes recolore.
 *
 * ------------------------------------------------------------------------
 * Ce que decrit ce fichier, et ce qu'il ne decrit pas
 * ------------------------------------------------------------------------
 *
 * Une espece est une ANATOMIE : des boites en pixels Minecraft, avec un
 * role. Pas de couleurs, pas de coordonnees d'atlas.
 *
 *  - les COULEURS viennent du style (emerald, fire, ice…) et du role de la
 *    boite. Un meme renard existe en seize teintes sans etre decrit seize
 *    fois ;
 *  - les coordonnees `uv` sont calculees par le generateur, qui range les
 *    faces dans l'atlas sans chevauchement. Les ecrire a la main serait
 *    quarante-huit occasions de se tromper d'un pixel.
 *
 * ------------------------------------------------------------------------
 * Le repere
 * ------------------------------------------------------------------------
 *
 * `origine` est le coin minimal de la boite, `taille` vaut [largeur, hauteur,
 * profondeur], le tout en pixels Minecraft (1 pixel = 1/16 de bloc).
 *
 *   x  vers la droite de l'animal
 *   y  vers le haut, 0 au niveau du sol
 *   z  vers l'ARRIERE — le museau est en z negatif, la queue en z positif
 *
 * Les roles disponibles sont dans ROLES. Ils pilotent la couleur, et
 * `tete` pilote aussi la passe de visages : c'est sur la face avant de cette
 * boite que se posent les yeux.
 */

/* Les roles, et ce qu'ils valent dans la palette d'un style.
 *
 * `corps` et `tete` prennent la teinte principale, `ventre` et `museau` la
 * claire, `patte` une teinte assombrie — les pattes sont dans l'ombre du
 * corps — et `accent` la couleur secondaire du style, celle qui fait
 * reconnaitre « feu » d'« ocean » au premier coup d'oeil. */
const ROLES = ["corps", "tete", "ventre", "museau", "patte", "oreille",
               "queue", "accent", "sombre", "clair"];

/**
 * Un animal se lit a sa silhouette avant de se lire a sa couleur : museau
 * court et oreilles rondes pour l'ours, museau long et oreilles pointues pour
 * le renard, bec et ailes collees pour le manchot. C'est cette difference-la
 * qui est decrite ici, pas le detail des poils.
 */
const ESPECES = {

  /* --------------------------------------------------------------- */
  /* Canides : museau allonge, oreilles dressees, queue touffue       */
  /* --------------------------------------------------------------- */

  renard: {
    nom: "Renard",
    boites: [
      { nom: "corps",      role: "corps",   origine: [-3, 3, -3], taille: [6, 5, 8] },
      { nom: "ventre",     role: "ventre",  origine: [-2, 2, -2], taille: [4, 2, 6] },
      { nom: "tete",       role: "tete",    origine: [-3, 7, -6], taille: [6, 5, 5] },
      { nom: "museau",     role: "museau",  origine: [-2, 7, -9], taille: [4, 3, 3] },
      { nom: "oreille_g",  role: "oreille", origine: [-3, 12, -5], taille: [2, 3, 1] },
      { nom: "oreille_d",  role: "oreille", origine: [1, 12, -5], taille: [2, 3, 1] },
      { nom: "patte_av_g", role: "patte",   origine: [-3, 0, -3], taille: [2, 3, 2] },
      { nom: "patte_av_d", role: "patte",   origine: [1, 0, -3], taille: [2, 3, 2] },
      { nom: "patte_ar_g", role: "patte",   origine: [-3, 0, 2], taille: [2, 3, 2] },
      { nom: "patte_ar_d", role: "patte",   origine: [1, 0, 2], taille: [2, 3, 2] },
      { nom: "queue",      role: "queue",   origine: [-2, 5, 4], taille: [4, 4, 4] },
      { nom: "bout_queue", role: "clair",   origine: [-2, 8, 6], taille: [4, 3, 2] },
    ],
  },

  loup: {
    nom: "Loup",
    boites: [
      { nom: "corps",      role: "corps",   origine: [-3, 4, -3], taille: [6, 5, 8] },
      { nom: "ventre",     role: "ventre",  origine: [-2, 3, -2], taille: [4, 2, 6] },
      { nom: "tete",       role: "tete",    origine: [-3, 8, -7], taille: [6, 5, 5] },
      { nom: "museau",     role: "museau",  origine: [-2, 8, -9], taille: [4, 3, 2] },
      { nom: "oreille_g",  role: "oreille", origine: [-3, 13, -6], taille: [2, 2, 1] },
      { nom: "oreille_d",  role: "oreille", origine: [1, 13, -6], taille: [2, 2, 1] },
      { nom: "patte_av_g", role: "patte",   origine: [-3, 0, -3], taille: [2, 4, 2] },
      { nom: "patte_av_d", role: "patte",   origine: [1, 0, -3], taille: [2, 4, 2] },
      { nom: "patte_ar_g", role: "patte",   origine: [-3, 0, 2], taille: [2, 4, 2] },
      { nom: "patte_ar_d", role: "patte",   origine: [1, 0, 2], taille: [2, 4, 2] },
      { nom: "queue",      role: "queue",   origine: [-1, 6, 5], taille: [3, 6, 3] },
    ],
  },

  /* Le carlin : trapu, museau ECRASE, oreilles tombantes. Tout l'inverse du
     renard, et c'est volontaire — deux canides doivent se distinguer de loin. */
  carlin: {
    nom: "Carlin",
    boites: [
      { nom: "corps",      role: "corps",   origine: [-4, 3, -3], taille: [8, 5, 7] },
      { nom: "ventre",     role: "ventre",  origine: [-3, 2, -2], taille: [6, 2, 5] },
      { nom: "tete",       role: "tete",    origine: [-4, 7, -7], taille: [8, 6, 5] },
      { nom: "museau",     role: "sombre",  origine: [-2, 7, -8], taille: [4, 3, 1] },
      { nom: "oreille_g",  role: "sombre",  origine: [-5, 10, -6], taille: [1, 3, 3] },
      { nom: "oreille_d",  role: "sombre",  origine: [4, 10, -6], taille: [1, 3, 3] },
      { nom: "patte_av_g", role: "patte",   origine: [-4, 0, -3], taille: [3, 3, 3] },
      { nom: "patte_av_d", role: "patte",   origine: [1, 0, -3], taille: [3, 3, 3] },
      { nom: "patte_ar_g", role: "patte",   origine: [-4, 0, 1], taille: [3, 3, 3] },
      { nom: "patte_ar_d", role: "patte",   origine: [1, 0, 1], taille: [3, 3, 3] },
      { nom: "queue",      role: "queue",   origine: [-1, 7, 4], taille: [2, 2, 2] },
    ],
  },

  /* --------------------------------------------------------------- */
  /* Felins : museau court, oreilles triangulaires, longue queue fine */
  /* --------------------------------------------------------------- */

  chat: {
    nom: "Chat",
    boites: [
      { nom: "corps",      role: "corps",   origine: [-2, 3, -3], taille: [5, 4, 8] },
      { nom: "ventre",     role: "ventre",  origine: [-2, 2, -2], taille: [5, 2, 6] },
      { nom: "tete",       role: "tete",    origine: [-3, 6, -6], taille: [6, 5, 4] },
      { nom: "museau",     role: "museau",  origine: [-2, 6, -8], taille: [4, 2, 2] },
      { nom: "oreille_g",  role: "oreille", origine: [-3, 11, -5], taille: [2, 2, 1] },
      { nom: "oreille_d",  role: "oreille", origine: [1, 11, -5], taille: [2, 2, 1] },
      { nom: "patte_av_g", role: "patte",   origine: [-2, 0, -3], taille: [2, 3, 2] },
      { nom: "patte_av_d", role: "patte",   origine: [1, 0, -3], taille: [2, 3, 2] },
      { nom: "patte_ar_g", role: "patte",   origine: [-2, 0, 2], taille: [2, 3, 2] },
      { nom: "patte_ar_d", role: "patte",   origine: [1, 0, 2], taille: [2, 3, 2] },
      { nom: "queue",      role: "queue",   origine: [0, 6, 4], taille: [2, 6, 2] },
      { nom: "bout_queue", role: "accent",  origine: [0, 12, 4], taille: [2, 2, 2] },
    ],
  },

  /* --------------------------------------------------------------- */
  /* Ursides : massif, pattes epaisses, museau rond, pas de queue      */
  /* --------------------------------------------------------------- */

  panda: {
    nom: "Panda",
    boites: [
      { nom: "corps",      role: "clair",   origine: [-4, 3, -3], taille: [8, 6, 8] },
      { nom: "echarpe",    role: "sombre",  origine: [-4, 6, -3], taille: [8, 3, 8] },
      { nom: "tete",       role: "clair",   origine: [-4, 9, -7], taille: [8, 6, 5] },
      { nom: "museau",     role: "sombre",  origine: [-2, 9, -8], taille: [4, 3, 1] },
      { nom: "oreille_g",  role: "sombre",  origine: [-5, 14, -5], taille: [2, 2, 2] },
      { nom: "oreille_d",  role: "sombre",  origine: [3, 14, -5], taille: [2, 2, 2] },
      { nom: "patte_av_g", role: "sombre",  origine: [-4, 0, -3], taille: [3, 3, 3] },
      { nom: "patte_av_d", role: "sombre",  origine: [1, 0, -3], taille: [3, 3, 3] },
      { nom: "patte_ar_g", role: "sombre",  origine: [-4, 0, 2], taille: [3, 3, 3] },
      { nom: "patte_ar_d", role: "sombre",  origine: [1, 0, 2], taille: [3, 3, 3] },
    ],
  },

  ourson: {
    nom: "Ourson",
    boites: [
      { nom: "corps",      role: "corps",   origine: [-4, 3, -3], taille: [8, 6, 8] },
      { nom: "ventre",     role: "ventre",  origine: [-3, 3, -4], taille: [6, 5, 1] },
      { nom: "tete",       role: "tete",    origine: [-3, 9, -7], taille: [7, 6, 5] },
      { nom: "museau",     role: "museau",  origine: [-2, 9, -9], taille: [4, 3, 2] },
      { nom: "oreille_g",  role: "oreille", origine: [-4, 14, -5], taille: [2, 2, 2] },
      { nom: "oreille_d",  role: "oreille", origine: [3, 14, -5], taille: [2, 2, 2] },
      { nom: "patte_av_g", role: "patte",   origine: [-4, 0, -3], taille: [3, 3, 3] },
      { nom: "patte_av_d", role: "patte",   origine: [1, 0, -3], taille: [3, 3, 3] },
      { nom: "patte_ar_g", role: "patte",   origine: [-4, 0, 2], taille: [3, 3, 3] },
      { nom: "patte_ar_d", role: "patte",   origine: [1, 0, 2], taille: [3, 3, 3] },
    ],
  },

  /* --------------------------------------------------------------- */
  /* Oiseaux : debout, bec, ailes plaquees, pas de museau             */
  /* --------------------------------------------------------------- */

  manchot: {
    nom: "Manchot",
    boites: [
      { nom: "corps",      role: "sombre",  origine: [-3, 3, -2], taille: [6, 7, 5] },
      { nom: "ventre",     role: "clair",   origine: [-2, 3, -3], taille: [4, 6, 1] },
      { nom: "tete",       role: "sombre",  origine: [-3, 10, -3], taille: [6, 5, 5] },
      { nom: "museau",     role: "accent",  origine: [-1, 11, -5], taille: [2, 2, 2] },
      { nom: "aile_g",     role: "sombre",  origine: [-4, 4, -1], taille: [1, 5, 3] },
      { nom: "aile_d",     role: "sombre",  origine: [3, 4, -1], taille: [1, 5, 3] },
      { nom: "patte_av_g", role: "accent",  origine: [-2, 0, -2], taille: [2, 3, 3] },
      { nom: "patte_av_d", role: "accent",  origine: [1, 0, -2], taille: [2, 3, 3] },
      { nom: "queue",      role: "sombre",  origine: [-2, 3, 3], taille: [4, 2, 2] },
    ],
  },

  hibou: {
    nom: "Hibou",
    boites: [
      { nom: "corps",      role: "corps",   origine: [-3, 3, -2], taille: [6, 6, 5] },
      { nom: "ventre",     role: "ventre",  origine: [-2, 3, -3], taille: [4, 5, 1] },
      { nom: "tete",       role: "tete",    origine: [-4, 9, -3], taille: [8, 5, 5] },
      { nom: "museau",     role: "accent",  origine: [-1, 9, -5], taille: [2, 2, 2] },
      { nom: "oreille_g",  role: "tete",    origine: [-4, 14, -2], taille: [2, 2, 2] },
      { nom: "oreille_d",  role: "tete",    origine: [2, 14, -2], taille: [2, 2, 2] },
      { nom: "aile_g",     role: "sombre",  origine: [-4, 4, -1], taille: [1, 5, 4] },
      { nom: "aile_d",     role: "sombre",  origine: [3, 4, -1], taille: [1, 5, 4] },
      { nom: "patte_av_g", role: "accent",  origine: [-2, 0, -1], taille: [2, 3, 2] },
      { nom: "patte_av_d", role: "accent",  origine: [1, 0, -1], taille: [2, 3, 2] },
    ],
  },

  /* --------------------------------------------------------------- */
  /* Petits mammiferes                                                */
  /* --------------------------------------------------------------- */

  lapin: {
    nom: "Lapin",
    boites: [
      { nom: "corps",      role: "corps",   origine: [-3, 2, -2], taille: [5, 4, 7] },
      { nom: "ventre",     role: "ventre",  origine: [-2, 1, -1], taille: [4, 2, 5] },
      { nom: "tete",       role: "tete",    origine: [-3, 5, -6], taille: [5, 5, 5] },
      { nom: "museau",     role: "museau",  origine: [-2, 5, -7], taille: [3, 2, 1] },
      { nom: "oreille_g",  role: "oreille", origine: [-3, 10, -4], taille: [2, 5, 1] },
      { nom: "oreille_d",  role: "oreille", origine: [1, 10, -4], taille: [2, 5, 1] },
      { nom: "patte_av_g", role: "patte",   origine: [-3, 0, -2], taille: [2, 2, 2] },
      { nom: "patte_av_d", role: "patte",   origine: [1, 0, -2], taille: [2, 2, 2] },
      { nom: "patte_ar_g", role: "patte",   origine: [-3, 0, 2], taille: [2, 3, 3] },
      { nom: "patte_ar_d", role: "patte",   origine: [1, 0, 2], taille: [2, 3, 3] },
      { nom: "queue",      role: "clair",   origine: [-1, 4, 5], taille: [2, 2, 2] },
    ],
  },

  /* --------------------------------------------------------------- */
  /* Reptiles et amphibiens                                           */
  /* --------------------------------------------------------------- */

  dragonnet: {
    nom: "Dragonnet",
    boites: [
      { nom: "corps",      role: "corps",   origine: [-3, 4, -3], taille: [6, 5, 7] },
      { nom: "ventre",     role: "ventre",  origine: [-2, 3, -2], taille: [4, 2, 5] },
      { nom: "tete",       role: "tete",    origine: [-3, 8, -7], taille: [6, 5, 5] },
      { nom: "museau",     role: "museau",  origine: [-2, 8, -9], taille: [4, 3, 2] },
      { nom: "corne_g",    role: "accent",  origine: [-3, 13, -4], taille: [1, 3, 1] },
      { nom: "corne_d",    role: "accent",  origine: [2, 13, -4], taille: [1, 3, 1] },
      { nom: "aile_g",     role: "accent",  origine: [-7, 7, 0], taille: [4, 5, 1] },
      { nom: "aile_d",     role: "accent",  origine: [3, 7, 0], taille: [4, 5, 1] },
      { nom: "patte_av_g", role: "patte",   origine: [-3, 0, -3], taille: [2, 4, 2] },
      { nom: "patte_av_d", role: "patte",   origine: [1, 0, -3], taille: [2, 4, 2] },
      { nom: "patte_ar_g", role: "patte",   origine: [-3, 0, 2], taille: [2, 4, 2] },
      { nom: "patte_ar_d", role: "patte",   origine: [1, 0, 2], taille: [2, 4, 2] },
      { nom: "queue",      role: "queue",   origine: [-1, 6, 4], taille: [2, 5, 3] },
    ],
  },

  tortue: {
    nom: "Tortue",
    boites: [
      { nom: "corps",      role: "ventre",  origine: [-4, 1, -4], taille: [8, 3, 9] },
      { nom: "carapace",   role: "corps",   origine: [-4, 3, -4], taille: [8, 5, 9] },
      { nom: "ecaille",    role: "accent",  origine: [-3, 8, -3], taille: [6, 2, 7] },
      { nom: "tete",       role: "ventre",  origine: [-2, 4, -8], taille: [5, 4, 4] },
      { nom: "museau",     role: "museau",  origine: [-1, 4, -9], taille: [3, 2, 1] },
      { nom: "patte_av_g", role: "patte",   origine: [-5, 0, -3], taille: [2, 2, 3] },
      { nom: "patte_av_d", role: "patte",   origine: [3, 0, -3], taille: [2, 2, 3] },
      { nom: "patte_ar_g", role: "patte",   origine: [-5, 0, 2], taille: [2, 2, 3] },
      { nom: "patte_ar_d", role: "patte",   origine: [3, 0, 2], taille: [2, 2, 3] },
      { nom: "queue",      role: "ventre",  origine: [-1, 3, 5], taille: [2, 2, 2] },
    ],
  },

  axolotl: {
    nom: "Axolotl",
    boites: [
      { nom: "corps",      role: "corps",   origine: [-2, 2, -3], taille: [5, 5, 8] },
      { nom: "ventre",     role: "ventre",  origine: [-2, 1, -2], taille: [5, 2, 6] },
      { nom: "tete",       role: "tete",    origine: [-3, 4, -7], taille: [6, 5, 4] },
      { nom: "museau",     role: "museau",  origine: [-2, 4, -8], taille: [4, 3, 1] },
      { nom: "branchie_g", role: "accent",  origine: [-5, 6, -5], taille: [2, 3, 3] },
      { nom: "branchie_d", role: "accent",  origine: [3, 6, -5], taille: [2, 3, 3] },
      { nom: "patte_av_g", role: "patte",   origine: [-3, 0, -2], taille: [1, 1, 3] },
      { nom: "patte_av_d", role: "patte",   origine: [2, 0, -2], taille: [1, 1, 3] },
      { nom: "patte_ar_g", role: "patte",   origine: [-3, 0, 2], taille: [1, 1, 3] },
      { nom: "patte_ar_d", role: "patte",   origine: [2, 0, 2], taille: [1, 1, 3] },
      { nom: "queue",      role: "accent",  origine: [-1, 1, 5], taille: [3, 5, 4] },
    ],
  },

  /* --------------------------------------------------------------- */
  /* Primates : bras longs, posture assise                            */
  /* --------------------------------------------------------------- */

  singe: {
    nom: "Singe",
    boites: [
      { nom: "corps",      role: "corps",   origine: [-3, 3, -2], taille: [6, 6, 5] },
      { nom: "ventre",     role: "ventre",  origine: [-2, 3, -3], taille: [4, 5, 1] },
      { nom: "tete",       role: "tete",    origine: [-3, 9, -4], taille: [6, 5, 5] },
      { nom: "museau",     role: "museau",  origine: [-2, 9, -6], taille: [4, 3, 2] },
      { nom: "oreille_g",  role: "museau",  origine: [-4, 11, -2], taille: [1, 3, 3] },
      { nom: "oreille_d",  role: "museau",  origine: [3, 11, -2], taille: [1, 3, 3] },
      { nom: "bras_g",     role: "patte",   origine: [-5, 3, -1], taille: [2, 6, 2] },
      { nom: "bras_d",     role: "patte",   origine: [3, 3, -1], taille: [2, 6, 2] },
      { nom: "patte_av_g", role: "patte",   origine: [-3, 0, -1], taille: [2, 3, 3] },
      { nom: "patte_av_d", role: "patte",   origine: [1, 0, -1], taille: [2, 3, 3] },
      { nom: "queue",      role: "queue",   origine: [0, 4, 3], taille: [1, 6, 1] },
    ],
  },

  /* --------------------------------------------------------------- */
  /* Un esprit, pour les styles qui n'ont pas d'animal evident         */
  /* --------------------------------------------------------------- */

  /* Celui-ci EST volontairement non figuratif, et il est le seul. Il garde
     une anatomie lisible — une tete, un corps, des bras flottants — pour ne
     pas retomber dans le defaut des trois silhouettes d'origine. */
  esprit: {
    nom: "Esprit",
    boites: [
      { nom: "corps",      role: "corps",   origine: [-3, 2, -2], taille: [6, 6, 5] },
      { nom: "voile",      role: "accent",  origine: [-4, 0, -3], taille: [8, 3, 7] },
      { nom: "tete",       role: "tete",    origine: [-3, 8, -4], taille: [6, 5, 5] },
      { nom: "corne_g",    role: "accent",  origine: [-3, 13, -2], taille: [1, 3, 1] },
      { nom: "corne_d",    role: "accent",  origine: [2, 13, -2], taille: [1, 3, 1] },
      { nom: "bras_g",     role: "clair",   origine: [-5, 4, -1], taille: [2, 4, 2] },
      { nom: "bras_d",     role: "clair",   origine: [3, 4, -1], taille: [2, 4, 2] },
      { nom: "halo",       role: "accent",  origine: [-2, 14, -1], taille: [4, 1, 3] },
    ],
  },
};

module.exports = { ESPECES, ROLES };
