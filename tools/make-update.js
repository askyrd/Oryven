#!/usr/bin/env node
"use strict";

/**
 * Fabrique les fichiers d'une mise a jour a partir du dossier d'une version.
 *
 * Usage :
 *   node tools/make-update.js <dossier-version> <dossier-sortie> --version 1.4.1 [--minimum 1.0.0]
 *
 * La cle privee vient de ORYVEN_UPDATE_KEY (contenu PEM, pour la CI) ou, a
 * defaut, de --key <fichier>. Elle ne touche jamais le depot.
 *
 * Sortie :
 *   update-payload.bin     les blocs compresses de tous les fichiers
 *   update-manifest.json   la liste des fichiers et de leurs blocs
 *   update-manifest.sig    la signature Ed25519 du manifeste, en base64
 *
 * Ces trois fichiers se publient avec la release. Le dossier a decrire est
 * celui qu'un joueur a sur son disque (le contenu de « Oryven Client-win32-x64 »).
 */

const fs = require("fs");
const path = require("path");
const U = require("../core/Updater");
const CLE_PUBLIQUE = require("../core/CleMaj");

function arg(nom) {
  const i = process.argv.indexOf("--" + nom);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const [dossier, sortie] = process.argv.slice(2).filter((a, i, t) => !a.startsWith("--") && !(t[i - 1] || "").startsWith("--"));
const version = arg("version");
if (!dossier || !sortie || !/^\d+\.\d+\.\d+$/.test(version || "")) {
  console.error("Usage : node tools/make-update.js <dossier-version> <dossier-sortie> --version X.Y.Z [--minimum X.Y.Z]");
  process.exit(2);
}
const minimum = arg("minimum");
if (minimum !== undefined && !/^\d+\.\d+\.\d+$/.test(minimum)) {
  console.error("--minimum doit etre de la forme X.Y.Z");
  process.exit(2);
}

let cle = process.env.ORYVEN_UPDATE_KEY;
if (!cle && arg("key")) cle = fs.readFileSync(arg("key"), "utf8");
if (!cle) {
  console.error("Cle de signature absente : poser ORYVEN_UPDATE_KEY ou passer --key <fichier>.");
  process.exit(2);
}

const { manifeste, charge, tailleCharge } = U.construireCharge(path.resolve(dossier), version, { minimum });
const octets = Buffer.from(JSON.stringify(manifeste));
const signature = U.signer(octets, cle);

/* Garde-fou : une cle privee qui n'est pas celle dont core/CleMaj.js porte la
   moitie publique produirait une mise a jour que AUCUN launcher n'accepterait. */
if (!U.verifierSignature(octets, signature, CLE_PUBLIQUE)) {
  console.error("La cle privee ne correspond pas a la cle publique de core/CleMaj.js : rien n'est ecrit.");
  process.exit(1);
}

fs.mkdirSync(sortie, { recursive: true });
const fd = fs.openSync(path.join(sortie, "update-payload.bin"), "w");
for (const m of charge) fs.writeSync(fd, m);
fs.closeSync(fd);
fs.writeFileSync(path.join(sortie, "update-manifest.json"), octets);
fs.writeFileSync(path.join(sortie, "update-manifest.sig"), signature);

console.log("Version " + version + " : " + manifeste.fichiers.length + " fichiers, charge utile "
  + (tailleCharge / 1048576).toFixed(1) + " Mio -> " + path.resolve(sortie));
