"use strict";

/**
 * Profils de jeu — un jeu de reglages par version, nomme et interchangeable.
 *
 * ------------------------------------------------------------------------
 * Le defaut que ceci repare
 * ------------------------------------------------------------------------
 *
 * Le dossier de jeu, la memoire et la resolution etaient GLOBAUX. Changer la
 * memoire pour la 1.8.9 la changeait donc aussi pour la 1.21.11 — et il n'y
 * avait aucun moyen de garder deux reglages differents, ni deux dossiers de
 * jeu separes, ce que fait n'importe quel launcher.
 *
 * Un profil porte ces reglages et se rattache a UNE version. Changer de
 * version change de profil ; le precedent garde les siens intacts.
 *
 * ------------------------------------------------------------------------
 * Ce qui reste global, et pourquoi
 * ------------------------------------------------------------------------
 *
 * Le chemin Java impose, le blocage des mods inconnus, le mode
 * d'authentification, la taille de la fenetre du launcher : ces reglages-la
 * parlent de la MACHINE ou du launcher, pas de la partie. Les dupliquer par
 * profil obligerait a les corriger autant de fois qu'on a de profils.
 *
 * ------------------------------------------------------------------------
 * Compatibilite
 * ------------------------------------------------------------------------
 *
 * Une configuration ecrite avant les profils n'en contient aucun. Plutot
 * que de la laisser sans reglages, `assurerProfil` en fabrique un a partir
 * des valeurs globales qui s'y trouvent : le joueur retrouve exactement ce
 * qu'il avait, range autrement.
 */

/* Ce qu'un profil porte. Tout le reste est global — voir l'en-tete. */
const CHAMPS = ["gameDir", "ramMax", "largeurJeu", "hauteurJeu", "pleinEcran"];

const NOM_MAX = 40;
const MAX_PROFILS = 40;

/** Identifiant court et sans ambiguite, derive du nom et de la version. */
function idNeuf(existants) {
  let n = 1;
  while (existants.some((p) => p.id === "p" + n)) n++;
  return "p" + n;
}

function nomPropre(nom, defaut) {
  const v = String(nom == null ? "" : nom).trim().replace(/\s+/g, " ");
  if (!v) return defaut;
  return v.slice(0, NOM_MAX);
}

/**
 * Un profil neuf pour une version, a partir des reglages actuels.
 *
 * On PART des valeurs en place plutot que de valeurs par defaut : creer un
 * profil ne doit pas remettre a zero ce que le joueur avait regle.
 */
function profilNeuf(version, base, existants) {
  const p = {
    id: idNeuf(existants || []),
    nom: nomPropre(null, "Par defaut"),
    version: String(version || ""),
  };
  for (const c of CHAMPS) {
    if (base && base[c] !== undefined) p[c] = base[c];
  }
  return p;
}

/** Les profils d'une version, dans l'ordre ou ils ont ete crees. */
function pourVersion(profils, version) {
  return (profils || []).filter((p) => p.version === version);
}

/**
 * Le profil actif pour une version, en en creant un au besoin.
 *
 * @returns {{profils: Array, actif: object, cree: boolean}}
 */
function assurerProfil(cfg, version) {
  const profils = Array.isArray(cfg.profils) ? cfg.profils.slice() : [];
  const dejaLa = pourVersion(profils, version);

  if (dejaLa.length) {
    const vise = dejaLa.find((p) => p.id === cfg.profilActif);
    return { profils, actif: vise || dejaLa[0], cree: false };
  }

  /* Aucun profil pour cette version : on en fabrique un a partir des
     reglages globaux. Une configuration ecrite avant les profils passe donc
     par ici, et le joueur retrouve ce qu'il avait. */
  const neuf = profilNeuf(version, cfg, profils);
  profils.push(neuf);
  return { profils, actif: neuf, cree: true };
}

/**
 * Les reglages a employer pour lancer, profil d'abord puis global.
 *
 * Le repli sur le global n'est pas decoratif : un profil ne porte pas
 * forcement tous les champs — il vient peut-etre d'une version anterieure du
 * launcher — et un champ absent doit valoir ce qu'il valait avant, pas
 * `undefined`.
 */
function reglages(cfg, version) {
  const { actif } = assurerProfil(cfg, version);
  const out = {};
  for (const c of CHAMPS) {
    out[c] = actif[c] !== undefined ? actif[c] : cfg[c];
  }
  return out;
}

/** Nettoie une liste venue de la configuration. Rien n'est suppose. */
function assainir(brut) {
  if (!Array.isArray(brut)) return [];

  const vus = new Set();
  const out = [];

  for (const p of brut.slice(0, MAX_PROFILS)) {
    if (!p || typeof p !== "object") continue;
    if (typeof p.id !== "string" || !/^[a-z0-9]{1,16}$/.test(p.id)) continue;
    if (vus.has(p.id)) continue;            // deux profils de meme id
    if (typeof p.version !== "string" || p.version.length > 32) continue;

    const propre = {
      id: p.id,
      nom: nomPropre(p.nom, "Sans nom"),
      version: p.version,
    };

    /* Chaque champ est valide comme il l'est dans `cfg-set` : un profil est
       une entree de configuration comme une autre, et le fait qu'il vienne
       d'un fichier plutot que de l'interface ne le rend pas plus digne de
       confiance. */
    /* Le commentaire ci-dessus le promettait, le code ne le faisait pas :
       ni chemin absolu exige, ni traversee refusee, ni partage reseau. */
    if (typeof p.gameDir === "string" && p.gameDir.length <= 512
        && !/[;|`$\n\r<>"]/.test(p.gameDir)   // ' et & permis : aucun shell en aval
        && require("path").isAbsolute(p.gameDir)
        && !p.gameDir.split(/[/\\]/).includes("..")
        && !/^[\\/]{2}/.test(p.gameDir)) {
      propre.gameDir = p.gameDir;
    }
    if (typeof p.ramMax === "string" && /^\d{1,6}[MG]$/.test(p.ramMax)) {
      propre.ramMax = p.ramMax;
    }
    for (const [champ, min, max] of [["largeurJeu", 640, 7680], ["hauteurJeu", 480, 4320]]) {
      const n = Math.round(Number(p[champ]));
      if (Number.isFinite(n) && n >= min && n <= max) propre[champ] = n;
    }
    if (typeof p.pleinEcran === "boolean") propre.pleinEcran = p.pleinEcran;

    vus.add(p.id);
    out.push(propre);
  }

  return out;
}

module.exports = {
  CHAMPS, MAX_PROFILS, NOM_MAX,
  assurerProfil, reglages, assainir, profilNeuf, pourVersion, nomPropre,
};
