"use strict";

/**
 * Des jeux de reglages de mods, nommes et interchangeables.
 *
 * ------------------------------------------------------------------------
 * Ce que ca resout
 * ------------------------------------------------------------------------
 *
 * Les reglages de mods sont UNIQUES : une seule carte `mods`, une seule
 * disposition `modsHud`. Or on ne joue pas en PvP comme on joue en survie —
 * le compteur de coups et les clics par seconde n'ont rien a faire dans une
 * partie tranquille, et la disposition qui convient a l'un encombre l'autre.
 *
 * Sans profils, changer de jeu veut dire recocher une quinzaine de cases et
 * redeplacer autant de blocs, dans les deux sens, a chaque fois. Ce qui
 * revient a ne pas le faire — et a jouer avec les reglages de l'autre.
 *
 * ------------------------------------------------------------------------
 * Ce qu'un profil contient, et ce qu'il NE contient pas
 * ------------------------------------------------------------------------
 *
 * Les bascules et la disposition, rien d'autre. Ni le compte, ni la version,
 * ni le dossier de jeu : ce sont des reglages du LAUNCHER, pas d'une facon
 * de jouer, et les emporter dans un profil ferait qu'appliquer « PvP »
 * changerait de compte.
 *
 * ------------------------------------------------------------------------
 * Pourquoi une copie, et non une reference
 * ------------------------------------------------------------------------
 *
 * Enregistrer et appliquer COPIENT. Sans cela, cocher une case apres avoir
 * applique un profil le modifierait en silence : le joueur croirait ajuster
 * sa partie, et decouvrirait son profil change au retour. Un profil est une
 * photo, pas une fenetre.
 */

/** Au-dela, la barre de profils deborde et le choix cesse d'etre un choix. */
const MAX_PROFILS = 12;

/** Ce qu'un nom de profil peut etre. Assez large pour « Arene PvP ». */
const NOM = /^[\p{L}\p{N} _'-]{1,24}$/u;

/**
 * Valide un nom, ou dit pourquoi il ne va pas.
 *
 * @returns {{ok: true, nom: string}|{ok: false, error: string}}
 */
function validerNom(brut) {
  const nom = typeof brut === "string" ? brut.trim() : "";
  if (!nom) return { ok: false, error: "nom vide" };
  if (nom.length > 24) return { ok: false, error: "nom trop long" };
  if (!NOM.test(nom)) return { ok: false, error: "nom invalide" };
  return { ok: true, nom };
}

/** Les profils tels qu'ils sont stockes, nettoyes de ce qui n'a rien a y faire. */
function lire(cfg) {
  const brut = cfg && cfg.modsProfils;
  if (!brut || typeof brut !== "object" || Array.isArray(brut)) return {};

  const out = {};
  for (const [nom, p] of Object.entries(brut)) {
    if (!validerNom(nom).ok) continue;
    if (!p || typeof p !== "object") continue;
    out[nom] = {
      mods: (p.mods && typeof p.mods === "object" && !Array.isArray(p.mods)) ? p.mods : {},
      hud: (p.hud && typeof p.hud === "object" && !Array.isArray(p.hud)) ? p.hud : {},
    };
  }
  return out;
}

/** La liste pour l'interface : le nom, ce qu'il porte, et lequel est actif. */
function liste(cfg) {
  const profils = lire(cfg);
  const actif = typeof (cfg && cfg.modsProfilActif) === "string" ? cfg.modsProfilActif : null;

  return {
    actif: Object.prototype.hasOwnProperty.call(profils, actif) ? actif : null,
    profils: Object.entries(profils).map(([nom, p]) => ({
      nom,
      /* Le compte de mods ACTIFS, pas le nombre de clefs : une carte peut
         porter quarante entrees dont deux a true, et annoncer « 40 mods »
         serait un chiffre faux au moment ou il sert a choisir. */
      actifs: Object.values(p.mods).filter(Boolean).length,
      places: Object.keys(p.hud).length,
    })),
  };
}

/**
 * Enregistre les reglages COURANTS sous un nom.
 *
 * Ecrase un profil du meme nom : c'est le geste attendu quand on ajuste
 * puis reenregistre. Refuser obligerait a supprimer d'abord, pour le meme
 * resultat en deux fois plus de gestes.
 */
function enregistrer(cfg, nomBrut) {
  const v = validerNom(nomBrut);
  if (!v.ok) return v;

  const profils = lire(cfg);
  if (!Object.prototype.hasOwnProperty.call(profils, v.nom)
      && Object.keys(profils).length >= MAX_PROFILS) {
    return { ok: false, error: "trop de profils (" + MAX_PROFILS + " au plus)" };
  }

  /* COPIE PROFONDE des entrees de disposition : elles sont des objets, et
     les partager ferait qu'un deplacement ulterieur modifierait le profil
     enregistre. */
  const hud = {};
  const source = (cfg.modsHud && typeof cfg.modsHud === "object") ? cfg.modsHud : {};
  for (const [id, p] of Object.entries(source)) {
    if (!p || typeof p !== "object") continue;
    hud[id] = Object.assign({}, p);
  }

  profils[v.nom] = {
    mods: Object.assign({}, (cfg.mods && typeof cfg.mods === "object") ? cfg.mods : {}),
    hud,
  };

  cfg.modsProfils = profils;
  cfg.modsProfilActif = v.nom;
  return { ok: true, nom: v.nom };
}

/**
 * Applique un profil aux reglages courants.
 *
 * Remplace, sans fusionner. Fusionner laisserait actifs les mods allumes
 * depuis — un profil « PvP » applique apres avoir teste quinze mods ne
 * donnerait pas la meme partie que le meme profil applique a froid, et
 * c'est precisement la reproductibilite qu'on vient chercher.
 */
function appliquer(cfg, nomBrut) {
  const v = validerNom(nomBrut);
  if (!v.ok) return v;

  const profils = lire(cfg);
  const p = profils[v.nom];
  if (!p) return { ok: false, error: "profil inconnu" };

  const hud = {};
  for (const [id, pos] of Object.entries(p.hud)) {
    if (!pos || typeof pos !== "object") continue;
    hud[id] = Object.assign({}, pos);
  }

  cfg.mods = Object.assign({}, p.mods);
  cfg.modsHud = hud;
  cfg.modsProfilActif = v.nom;
  return { ok: true, nom: v.nom, mods: cfg.mods, hud: cfg.modsHud };
}

/** Supprime un profil. Les reglages courants ne bougent pas. */
function supprimer(cfg, nomBrut) {
  const v = validerNom(nomBrut);
  if (!v.ok) return v;

  const profils = lire(cfg);
  if (!Object.prototype.hasOwnProperty.call(profils, v.nom)) {
    return { ok: false, error: "profil inconnu" };
  }

  delete profils[v.nom];
  cfg.modsProfils = profils;

  /* Supprimer le profil ACTIF ne remet pas les reglages a zero : le joueur
     joue avec, et les lui retirer parce qu'il a range une etiquette serait
     une surprise desagreable. On oublie seulement le nom. */
  if (cfg.modsProfilActif === v.nom) cfg.modsProfilActif = null;
  return { ok: true, nom: v.nom };
}

module.exports = {
  MAX_PROFILS, validerNom, lire, liste, enregistrer, appliquer, supprimer,
};
