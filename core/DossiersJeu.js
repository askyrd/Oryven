"use strict";

const fs = require("fs");
const path = require("path");

/**
 * Ce que contient un dossier de jeu : packs, mondes, captures.
 *
 * ------------------------------------------------------------------------
 * Pourquoi lire le disque plutot que tenir une liste
 * ------------------------------------------------------------------------
 *
 * Le joueur depose ses packs et ses mondes lui-meme, par l'explorateur, ou
 * les recoit d'un serveur. Une liste tenue par le launcher serait fausse le
 * jour ou il glisse un fichier sans passer par nous — c'est-a-dire tout de
 * suite. On regarde donc le dossier a chaque fois.
 *
 * ------------------------------------------------------------------------
 * Ce module ne modifie RIEN
 * ------------------------------------------------------------------------
 *
 * Il lit, il compte, il decrit. Activer un pack de ressources veut dire
 * reecrire `options.txt` ; supprimer un monde veut dire effacer le travail
 * de quelqu'un. Les deux meritent leur propre porte, explicite, et pas d'une
 * fonction dont le nom promet un inventaire.
 *
 * ------------------------------------------------------------------------
 * Le dossier vient du PROFIL
 * ------------------------------------------------------------------------
 *
 * Chaque version a le sien. Ce module ne le devine pas et ne le lit nulle
 * part : il le recoit. C'est ce qui a manque cinq fois ailleurs — le
 * launcher ecrivait dans le dossier global pendant que le jeu tournait dans
 * celui du profil.
 */

/** Au-dela, on s'arrete : une liste que personne ne peut parcourir ne sert pas. */
const MAX_ENTREES = 400;

/** Extensions d'image que la galerie sait montrer. */
const IMAGES = new Set([".png", ".jpg", ".jpeg", ".webp"]);

function lisible(octets) {
  if (!Number.isFinite(octets) || octets < 0) return "";
  if (octets < 1024) return octets + " o";
  if (octets < 1024 * 1024) return Math.round(octets / 1024) + " Ko";
  if (octets < 1024 * 1024 * 1024) return (octets / (1024 * 1024)).toFixed(1) + " Mo";
  return (octets / (1024 * 1024 * 1024)).toFixed(2) + " Go";
}

/** Entrees d'un dossier, triees, sans jamais lever. */
function entrees(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    /* Dossier absent : c'est le cas NORMAL avant la premiere partie, pas une
       panne. On rend une liste vide et l'interface dit « rien ici », ce qui
       est vrai. */
    return [];
  }
}

function statOuNull(p) {
  try { return fs.statSync(p); } catch { return null; }
}

/** Taille d'un dossier, bornee en profondeur et en nombre de fichiers. */
function tailleDossier(dir, restant) {
  let total = 0;
  let budget = restant === undefined ? 4000 : restant;
  const pile = [dir];

  while (pile.length && budget > 0) {
    const courant = pile.pop();
    for (const e of entrees(courant)) {
      if (budget-- <= 0) break;
      const p = path.join(courant, e.name);
      if (e.isDirectory()) { pile.push(p); continue; }
      const st = statOuNull(p);
      if (st) total += st.size;
    }
  }
  return total;
}

/* ------------------------------------------------------------------ */

/** Packs de ressources deposes dans le dossier de jeu. */
function resourcePacks(gameDir) {
  const dir = path.join(gameDir, "resourcepacks");
  const out = [];
  for (const e of entrees(dir).slice(0, MAX_ENTREES)) {
    /* Un pack est un .zip OU un dossier : Minecraft accepte les deux, et
       n'en montrer qu'une moitie ferait croire a une disparition. */
    const estZip = e.isFile() && e.name.toLowerCase().endsWith(".zip");
    if (!e.isDirectory() && !estZip) continue;

    const p = path.join(dir, e.name);
    const st = statOuNull(p);
    out.push({
      nom: e.name.replace(/\.zip$/i, ""),
      fichier: e.name,
      dossier: e.isDirectory(),
      taille: st ? (e.isDirectory() ? tailleDossier(p) : st.size) : 0,
      modifie: st ? st.mtime.toISOString() : null,
    });
  }
  return out.sort((a, b) => a.nom.localeCompare(b.nom, "fr"));
}

/** Packs de shaders. Meme forme que les packs de ressources. */
function shaderPacks(gameDir) {
  const dir = path.join(gameDir, "shaderpacks");
  const out = [];
  for (const e of entrees(dir).slice(0, MAX_ENTREES)) {
    const estZip = e.isFile() && e.name.toLowerCase().endsWith(".zip");
    if (!e.isDirectory() && !estZip) continue;
    const p = path.join(dir, e.name);
    const st = statOuNull(p);
    out.push({
      nom: e.name.replace(/\.zip$/i, ""),
      fichier: e.name,
      dossier: e.isDirectory(),
      taille: st ? (e.isDirectory() ? tailleDossier(p) : st.size) : 0,
      modifie: st ? st.mtime.toISOString() : null,
    });
  }
  return out.sort((a, b) => a.nom.localeCompare(b.nom, "fr"));
}

/**
 * Mondes sauvegardes.
 *
 * Le nom AFFICHE par le jeu vit dans level.dat, au format NBT compresse.
 * On ne le decompresse pas : le nom de dossier suffit a s'y retrouver, et
 * embarquer un lecteur NBT pour un libelle serait payer cher une commodite.
 * La date de derniere partie, elle, se lit sans rien decoder — c'est la date
 * de modification de level.dat.
 */
function mondes(gameDir) {
  const dir = path.join(gameDir, "saves");
  const out = [];
  for (const e of entrees(dir).slice(0, MAX_ENTREES)) {
    if (!e.isDirectory()) continue;
    const p = path.join(dir, e.name);
    const level = statOuNull(path.join(p, "level.dat"));

    out.push({
      nom: e.name,
      taille: tailleDossier(p),
      joue: level ? level.mtime.toISOString() : null,
      /* Un dossier de saves sans level.dat n'est pas un monde : c'est un
         reste, ou un dossier que quelqu'un a pose la. Le dire evite de
         chercher pourquoi le jeu ne le propose pas. */
      valide: !!level,
      datapacks: entrees(path.join(p, "datapacks")).filter(
        (d) => d.isDirectory() || d.name.toLowerCase().endsWith(".zip")).length,
    });
  }
  /* La partie la plus recente d'abord : c'est celle qu'on cherche. */
  return out.sort((a, b) => String(b.joue || "").localeCompare(String(a.joue || "")));
}

/**
 * Data packs, qui appartiennent a un MONDE et non au jeu.
 *
 * C'est la difference qui surprend : un pack de ressources vaut pour toute
 * l'installation, un data pack ne vaut que pour la partie ou il est pose.
 * On les rend donc groupes par monde, jamais en liste plate — une liste
 * plate laisserait croire qu'ils s'appliquent partout.
 */
function dataPacks(gameDir) {
  const dir = path.join(gameDir, "saves");
  const out = [];
  for (const e of entrees(dir).slice(0, MAX_ENTREES)) {
    if (!e.isDirectory()) continue;
    const dp = path.join(dir, e.name, "datapacks");
    const packs = [];
    for (const d of entrees(dp).slice(0, MAX_ENTREES)) {
      const estZip = d.isFile() && d.name.toLowerCase().endsWith(".zip");
      if (!d.isDirectory() && !estZip) continue;
      const st = statOuNull(path.join(dp, d.name));
      packs.push({
        nom: d.name.replace(/\.zip$/i, ""),
        fichier: d.name,
        taille: st ? st.size : 0,
      });
    }
    if (packs.length) {
      out.push({ monde: e.name, packs: packs.sort((a, b) => a.nom.localeCompare(b.nom, "fr")) });
    }
  }
  return out.sort((a, b) => a.monde.localeCompare(b.monde, "fr"));
}

/** Captures d'ecran, la plus recente d'abord. */
function captures(gameDir) {
  const dir = path.join(gameDir, "screenshots");
  const out = [];
  for (const e of entrees(dir).slice(0, MAX_ENTREES)) {
    if (!e.isFile()) continue;
    if (!IMAGES.has(path.extname(e.name).toLowerCase())) continue;
    const st = statOuNull(path.join(dir, e.name));
    out.push({
      nom: e.name,
      taille: st ? st.size : 0,
      prise: st ? st.mtime.toISOString() : null,
      /* Le chemin complet sert a l'afficher. Il ne quitte pas la machine :
         c'est le renderer qui le charge en `file://`, la CSP l'y autorisant
         pour les images locales. */
      chemin: path.join(dir, e.name),
    });
  }
  return out.sort((a, b) => String(b.prise || "").localeCompare(String(a.prise || "")));
}

/**
 * Tout d'un coup, pour un dossier de jeu donne.
 *
 * Un seul appel plutot que six : les six onglets partagent le meme panneau,
 * et six allers-retours pour peindre un panneau qui s'ouvre d'un clic
 * feraient clignoter les onglets l'un apres l'autre.
 */
function inventaire(gameDir) {
  if (typeof gameDir !== "string" || !gameDir) {
    return { ok: false, error: "dossier de jeu inconnu" };
  }

  try {
    const m = mondes(gameDir);
    return {
      ok: true,
      gameDir,
      existe: !!statOuNull(gameDir),
      resourcepacks: resourcePacks(gameDir),
      shaderpacks: shaderPacks(gameDir),
      mondes: m,
      datapacks: dataPacks(gameDir),
      captures: captures(gameDir),
    };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  }
}

module.exports = {
  inventaire,
  resourcePacks,
  shaderPacks,
  mondes,
  dataPacks,
  captures,
  lisible,
  MAX_ENTREES,
};
