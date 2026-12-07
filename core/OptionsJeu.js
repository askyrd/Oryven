"use strict";

const fs = require("fs");
const path = require("path");

/**
 * Le fichier `options.txt` de Minecraft, touche d'une seule main.
 *
 * ------------------------------------------------------------------------
 * Pourquoi passer par ce fichier
 * ------------------------------------------------------------------------
 *
 * La 1.8.9 n'a pas d'argument de ligne de commande pour le plein ecran —
 * `--fullscreen` est arrive bien plus tard. Le seul canal est `options.txt`,
 * que le jeu lit au demarrage et reecrit lui-meme ensuite.
 *
 * Le reglage existait pourtant dans le launcher : la case a cocher etait la,
 * la valeur etait validee, rangee dans le profil et affichee. Elle n'allait
 * simplement nulle part. Un reglage qu'on peut poser et que personne ne lit
 * est pire qu'un reglage absent : il donne l'illusion d'avoir agi.
 *
 * ------------------------------------------------------------------------
 * Ce que ce module ne fait pas
 * ------------------------------------------------------------------------
 *
 * Il ne reecrit pas le fichier : il remplace UNE ligne et laisse le reste
 * octet pour octet. `options.txt` porte les touches, le volume, la distance
 * d'affichage, la langue — des centaines de reglages que le joueur a mis du
 * temps a poser. Les recopier « proprement » serait le meilleur moyen d'en
 * perdre un.
 *
 * Il ne cree pas le fichier s'il manque, sauf pour y mettre cette seule
 * ligne : le jeu completera le reste avec ses valeurs par defaut, ce qu'il
 * fait de toute facon au premier lancement.
 */

/** Taille au-dela de laquelle on n'y touche pas : ce n'est plus un options.txt. */
const TAILLE_MAX = 1024 * 1024;

/**
 * Ecrit par fichier temporaire puis renommage.
 *
 * ------------------------------------------------------------------------
 * Pourquoi cela manquait, et pourquoi c'est ici que ca compte le plus
 * ------------------------------------------------------------------------
 *
 * Six modules de core/ posent deja leurs fichiers ainsi — les cosmetiques,
 * le chargeur Fabric, les notifications, la sauvegarde, les shaders, le
 * skin. Celui-ci ecrivait directement, et c'est pourtant lui qui touche le
 * fichier le plus dense : l'en-tete de ce module le dit en propres termes,
 * options.txt porte « les touches, le volume, la distance d'affichage, la
 * langue — des centaines de reglages que le joueur a mis du temps a poser ».
 *
 * Le module prend grand soin de ne REMPLACER qu'une ligne pour ne pas en
 * perdre une seule. Mais une coupure pendant l'ecriture — plus de place,
 * extinction brutale, antivirus qui intervient — laissait un fichier
 * tronque, c'est-a-dire tous les reglages perdus d'un coup. Le soin apporte
 * au contenu etait annule par la facon de l'ecrire.
 *
 * Le renommage, lui, est atomique : le jeu voit soit l'ancien fichier
 * entier, soit le nouveau, jamais un fichier a moitie ecrit.
 */
function ecrireAtomique(fichier, contenu) {
  const tmp = fichier + ".tmp";
  /* latin1 : voir la lecture dans poserPleinEcran. */
  fs.writeFileSync(tmp, contenu, "latin1");
  fs.renameSync(tmp, fichier);
}

/**
 * Pose `fullscreen:true|false` dans options.txt.
 *
 * @param {string} gameDir  dossier .minecraft
 * @param {boolean} actif
 * @returns {{ok: boolean, change?: boolean, error?: string}}
 */
function poserPleinEcran(gameDir, actif) {
  if (typeof gameDir !== "string" || !gameDir) {
    return { ok: false, error: "dossier de jeu inconnu" };
  }

  const fichier = path.join(gameDir, "options.txt");
  const ligne = "fullscreen:" + (actif === true ? "true" : "false");

  let contenu = null;
  try {
    if (fs.existsSync(fichier)) {
      const taille = fs.statSync(fichier).size;
      if (taille > TAILLE_MAX) {
        /* Un options.txt fait quelques kilo-octets. Au-dela, c'est autre
           chose qui porte ce nom, et on ne le modifie pas. */
        return { ok: false, error: "options.txt anormalement volumineux" };
      }
      /* En latin1, qui fait correspondre un caractere a chaque octet : la
         relecture puis la reecriture rendent les octets non touches TELS
         QUELS, quel que soit l'encodage reel. La 1.8.9 ecrit ce fichier
         dans l'encodage du systeme (Cp1252 sous Windows francais), la 1.21
         en UTF-8 ; lu en utf8, un accent Cp1252 devenait U+FFFD et etait
         reecrit corrompu. La seule ligne qu'on pose est en ASCII, identique
         dans les deux encodages. */
      contenu = fs.readFileSync(fichier, "latin1");
    }
  } catch (e) {
    return { ok: false, error: "options.txt illisible : " + String(e && e.message || e) };
  }

  if (contenu === null) {
    /* Fichier absent — premier lancement. On y met cette seule ligne ; le
       jeu ecrira le reste. */
    try {
      fs.mkdirSync(gameDir, { recursive: true });
      ecrireAtomique(fichier, ligne + "\n");
      return { ok: true, change: true, cree: true };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  }

  /* Le saut de ligne d'origine est conserve : un fichier en CRLF reecrit en
     LF se voit dans n'importe quel outil de comparaison, et donne
     l'impression qu'on a touche a tout. */
  const finDeLigne = contenu.includes("\r\n") ? "\r\n" : "\n";
  let lignes = contenu.split(/\r?\n/);

  /* Un fichier qui se termine par un saut de ligne — le cas normal — donne
     un dernier element vide au decoupage. Le garder ajouterait une ligne
     blanche a CHAQUE passage : trois lancements, trois lignes vides. On le
     retire ici, et le saut final est remis a l'ecriture. */
  if (lignes.length && lignes[lignes.length - 1] === "") lignes.pop();

  /* TOUTES les occurrences, pas seulement la premiere.
   *
   * La boucle s'arretait au premier `fullscreen:` trouve. Si le fichier en
   * portait deux — un options.txt tronque puis recomplete, une edition a la
   * main — la seconde restait telle quelle. Et Minecraft lit ce fichier
   * ligne a ligne dans une table : c'est la DERNIERE occurrence qui gagne.
   * On remplacait donc celle qui ne compte pas, et le reglage paraissait
   * sans effet.
   *
   * On pose la valeur sur la premiere et on retire les suivantes : le
   * resultat est juste quel que soit l'ordre de lecture du jeu, et le
   * fichier cesse de porter une contradiction. */
  let trouve = false;
  let change = false;
  const gardees = [];

  for (const l of lignes) {
    if (!/^fullscreen\s*:/.test(l)) {
      gardees.push(l);
      continue;
    }
    if (trouve) {
      /* Doublon : on ne le recopie pas. */
      change = true;
      continue;
    }
    trouve = true;
    if (l !== ligne) change = true;
    gardees.push(ligne);
  }

  lignes = gardees;

  if (!trouve) {
    lignes.push(ligne);
    change = true;
  }

  if (!change) return { ok: true, change: false };

  try {
    ecrireAtomique(fichier, lignes.join(finDeLigne) + finDeLigne);
    return { ok: true, change: true };
  } catch (e) {
    return { ok: false, error: String(e && e.message || e) };
  }
}

module.exports = { poserPleinEcran, TAILLE_MAX };
