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
      contenu = fs.readFileSync(fichier, "utf8");
    }
  } catch (e) {
    return { ok: false, error: "options.txt illisible : " + String(e && e.message || e) };
  }

  if (contenu === null) {
    /* Fichier absent — premier lancement. On y met cette seule ligne ; le
       jeu ecrira le reste. */
    try {
      fs.mkdirSync(gameDir, { recursive: true });
      fs.writeFileSync(fichier, ligne + "\n", "utf8");
      return { ok: true, change: true, cree: true };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  }

  /* Le saut de ligne d'origine est conserve : un fichier en CRLF reecrit en
     LF se voit dans n'importe quel outil de comparaison, et donne
     l'impression qu'on a touche a tout. */
  const finDeLigne = contenu.includes("\r\n") ? "\r\n" : "\n";
  const lignes = contenu.split(/\r?\n/);

  /* Un fichier qui se termine par un saut de ligne — le cas normal — donne
     un dernier element vide au decoupage. Le garder ajouterait une ligne
     blanche a CHAQUE passage : trois lancements, trois lignes vides. On le
     retire ici, et le saut final est remis a l'ecriture. */
  if (lignes.length && lignes[lignes.length - 1] === "") lignes.pop();

  let trouve = false;
  let change = false;
  for (let i = 0; i < lignes.length; i++) {
    if (!/^fullscreen\s*:/.test(lignes[i])) continue;
    trouve = true;
    if (lignes[i] !== ligne) {
      lignes[i] = ligne;
      change = true;
    }
    break;
  }

  if (!trouve) {
    lignes.push(ligne);
    change = true;
  }

  if (!change) return { ok: true, change: false };

  try {
    fs.writeFileSync(fichier, lignes.join(finDeLigne) + finDeLigne, "utf8");
    return { ok: true, change: true };
  } catch (e) {
    return { ok: false, error: String(e && e.message || e) };
  }
}

module.exports = { poserPleinEcran, TAILLE_MAX };
