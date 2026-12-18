"use strict";

/**
 * Range, au lancement, les mods de shaders qui ne vont pas avec la version jouee.
 *
 * ------------------------------------------------------------------------
 * Le defaut que ceci repare
 * ------------------------------------------------------------------------
 *
 * Toutes les versions partagent par defaut UN dossier `mods/`. Le launcher y
 * changeait bien son propre jar selon la version, mais laissait les mods de
 * shaders qu'il avait poses pour une autre : OptiFabric, installe pour les
 * shaders de la 1.8.9, restait la au lancement de la 1.21.11. Fabric refusait
 * alors de demarrer (« Incompatible mods found! ... OptiFabric requires
 * Minecraft between 1.3 and 1.13.2, but only 1.21.11 is present »).
 *
 * On ne SUPPRIME rien : les jars qui ne conviennent pas sont deplaces dans
 * `mods-autres-versions/`, a cote de `mods/` (hors de `mods/`, que Fabric
 * parcourt), et reviennent d'eux-memes au lancement d'une version qui leur va.
 *
 * On ne touche qu'aux familles que le launcher installe lui-meme et dont on
 * sait lire la version cible dans le nom : OptiFabric, OptiFine, Sodium, Iris.
 * Un jar inconnu reste ou il est : ce n'est pas a nous d'en decider.
 */

const fs = require("fs");
const path = require("path");

const DOSSIER = "mods-autres-versions";

const OPTIFINE = /^(?:preview_)?OptiFine_(\d+(?:\.\d+)+)_HD_U_[A-Za-z0-9_]+\.jar$/i;

function mineure(v) {
  const m = /^1\.(\d+)(?:\.|$)/.exec(String(v || ""));
  return m ? Number(m[1]) : null;
}

/**
 * Ce jar convient-il a cette version ?
 * @returns {true|false|null} null : on ne sait pas, on n'y touche pas.
 */
function convient(nom, mcVersion) {
  const n = String(nom || "");
  if (!/\.jar$/i.test(n)) return null;

  /* Legacy OptiFabric : de la 1.8 a la 1.13 (voir IrisInstaller.optifinePossible). */
  if (/^optifabric-/i.test(n)) {
    const m = mineure(mcVersion);
    return m !== null && m >= 8 && m <= 13;
  }

  /* OptiFine porte sa version exacte dans son nom officiel. */
  const of = OPTIFINE.exec(n);
  if (of) return of[1] === String(mcVersion);

  /* Sodium et Iris (Modrinth) : « sodium-fabric-0.6.13+mc1.21.11.jar »,
     « iris-mc1.20.1-1.6.4.jar ». Sans version lisible, on s'abstient. */
  if (/^(sodium|iris)-/i.test(n)) {
    const m = /mc(\d+\.\d+(?:\.\d+)?)/i.exec(n);
    return m ? m[1] === String(mcVersion) : null;
  }

  return null;
}

function deplacer(de, vers) {
  try {
    fs.rmSync(vers, { force: true });
    fs.renameSync(de, vers);
    return true;
  } catch {
    return false;
  }
}

/**
 * Met de cote ce qui ne va pas avec `mcVersion`, rend ce qui y va.
 * Ne leve jamais : un fichier verrouille est signale et laisse en place.
 *
 * @returns {{ranges:string[], rendus:string[], bloques:string[]}}
 */
function ranger(gameDir, mcVersion, log) {
  const journal = log || console;
  const mods = path.join(gameDir, "mods");
  const cote = path.join(gameDir, DOSSIER);
  const r = { ranges: [], rendus: [], bloques: [] };
  if (!mcVersion) return r;

  let presents = [];
  try { presents = fs.readdirSync(mods); } catch { presents = []; }

  for (const f of presents) {
    if (convient(f, mcVersion) !== false) continue;
    try { fs.mkdirSync(cote, { recursive: true }); } catch { /* signale ci-dessous */ }
    if (deplacer(path.join(mods, f), path.join(cote, f))) r.ranges.push(f);
    else r.bloques.push(f);
  }

  let deCote = [];
  try { deCote = fs.readdirSync(cote); } catch { deCote = []; }

  for (const f of deCote) {
    if (convient(f, mcVersion) !== true) continue;
    try { fs.mkdirSync(mods, { recursive: true }); } catch { /* signale ci-dessous */ }
    const cible = path.join(mods, f);
    if (fs.existsSync(cible)) {
      /* Deja la (reinstalle entre-temps) : la copie de cote est en trop. */
      try { fs.rmSync(path.join(cote, f), { force: true }); } catch { /* sans importance */ }
      continue;
    }
    if (deplacer(path.join(cote, f), cible)) r.rendus.push(f);
    else r.bloques.push(f);
  }

  if (r.ranges.length) journal.log("Mods mis de cote (autre version que " + mcVersion + ") : " + r.ranges.join(", "));
  if (r.rendus.length) journal.log("Mods remis pour " + mcVersion + " : " + r.rendus.join(", "));
  if (r.bloques.length) journal.warn("Mods non deplaces (fichier verrouille ?) : " + r.bloques.join(", "));
  return r;
}

module.exports = { ranger, convient, DOSSIER };
