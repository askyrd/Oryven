"use strict";

/**
 * Le dossier de mods de chaque version.
 *
 * Toutes les versions partageaient `mods/`. Lancer la 1.21.11 pendant une
 * partie en 1.8.9 y deplacait donc des jars : la surveillance anti-triche
 * voyait le dossier changer et fermait la partie en cours, et les jars
 * verrouilles par la 1.8.9 faisaient refuser le demarrage de la 1.21.11
 * (26/12/2026).
 *
 * La 1.8.9 (et tout ce qui precede la 1.14) garde `mods/` : OptiFabric y
 * cherche OptiFine en dur. Les versions suivantes ont `mods-<version>/`,
 * donne a Fabric par -Dfabric.modsFolder.
 */

const fs = require("fs");
const path = require("path");

const DE_COTE = "mods-autres-versions";

/** Nom du dossier de mods pour cette version. */
function nomDossier(mcVersion) {
  const m = /^(\d{1,3})\.(\d{1,3})(?:\.\d{1,3})?$/.exec(String(mcVersion || ""));
  if (!m || (m[1] === "1" && Number(m[2]) < 14)) return "mods";
  return "mods-" + mcVersion;
}

function dossierMods(gameDir, mcVersion) {
  return path.join(gameDir, nomDossier(mcVersion));
}

/**
 * Cree le dossier s'il manque. La premiere fois, on y COPIE les mods que le
 * joueur avait pour cette version dans l'ancien dossier commun : copier et non
 * deplacer, une partie en 1.8.9 peut etre en train de s'en servir.
 */
function assurer(gameDir, mcVersion) {
  const dir = dossierMods(gameDir, mcVersion);
  if (fs.existsSync(dir)) return dir;
  fs.mkdirSync(dir, { recursive: true });
  if (path.basename(dir) === "mods") return dir;

  const { convient } = require("./RangementMods");
  for (const source of ["mods", DE_COTE]) {
    let noms = [];
    try { noms = fs.readdirSync(path.join(gameDir, source)); } catch { continue; }
    for (const f of noms) {
      /* Notre jar et la Fabric API sont poses par FabricInstaller. */
      if (!/\.jar$/i.test(f) || /^(evergreen-mods|fabric-api-)/i.test(f)) continue;
      if (convient(f, mcVersion) === false) continue;
      try {
        fs.copyFileSync(path.join(gameDir, source, f), path.join(dir, f), fs.constants.COPYFILE_EXCL);
      } catch { /* deja la, ou illisible : l'original reste ou il est */ }
    }
  }
  return dir;
}

module.exports = { nomDossier, dossierMods, assurer };
