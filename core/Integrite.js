"use strict";

/**
 * Autocontrole d'integrite du launcher.
 *
 * ------------------------------------------------------------------------
 * Ce que cela arrete, et ce que cela n'arrete pas
 * ------------------------------------------------------------------------
 *
 * La menace visee est precise : un joueur qui ouvre les fichiers du launcher
 * — lui-meme ou en demandant a une IA — pour y glisser de quoi tricher. Il
 * edite main.js, launcher.js ou un module du coeur, puis relance. Sans ce
 * controle, rien ne s'y oppose.
 *
 * Au demarrage, le launcher recalcule l'empreinte de ses propres fichiers et
 * la compare a un manifeste grave a la construction (integrite.json). Un seul
 * octet change dans un fichier surveille, et le lancement du jeu est refuse.
 *
 * Ce que cela n'arrete PAS, et il faut le dire : quelqu'un qui edite AUSSI ce
 * controle, ou regenere le manifeste, passe. Le manifeste vit dans la meme
 * archive que le code ; sans signature de l'executable (certificat payant),
 * rien n'ancre l'ensemble hors de portee d'un editeur determine. Ce controle
 * fait donc passer la fraude de « change une ligne » a « comprends et defais
 * le controle » — ce qui suffit contre le cas courant, pas contre un expert.
 *
 * La garantie de fond reste ailleurs : aucune decision qui compte (licence,
 * coins, bannissement, acces aux serveurs) n'est prise en local. Elle vient
 * du relais et du serveur Minecraft, hors de portee du joueur.
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

/**
 * Les fichiers surveilles : tout le code executable du processus principal
 * et de l'interface. Les ressources (assets, images, polices) en sont
 * exclues — les modifier ne fait pas tricher, et elles changent souvent.
 *
 * On liste des DOSSIERS a parcourir et des fichiers isoles. Un fichier de
 * code ajoute a un dossier surveille entre donc automatiquement dans le
 * manifeste : on ne peut pas glisser un module en se contentant de ne pas
 * l'y declarer.
 */
const FICHIERS_ISOLES = ["main.js", "preload.js", "launcher.js"];
const DOSSIERS = ["core", "api", "renderer"];

/* Les sous-chemins qu'on ne surveille pas, meme sous un dossier surveille :
   le manifeste lui-meme, et les sauvegardes de l'ancienne interface qui ne
   sont pas chargees. */
const EXCLUS = /(^|[\\/])(integrite\.json|.*-backup([\\/]|$))/i;

const EXTENSIONS = /\.(js|html|css|mjs|cjs)$/i;

/** Liste triee des chemins relatifs surveilles qui existent sous `racine`. */
function listerFichiers(racine) {
  const vus = [];

  for (const f of FICHIERS_ISOLES) {
    if (fs.existsSync(path.join(racine, f))) vus.push(f);
  }

  const descendre = (relDir) => {
    let entrees;
    try {
      entrees = fs.readdirSync(path.join(racine, relDir), { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entrees.sort((a, b) => a.name.localeCompare(b.name))) {
      const rel = path.posix.join(relDir.split(path.sep).join("/"), e.name);
      if (EXCLUS.test(rel)) continue;
      if (e.isDirectory()) {
        descendre(path.join(relDir, e.name));
      } else if (EXTENSIONS.test(e.name)) {
        vus.push(rel);
      }
    }
  };
  for (const d of DOSSIERS) descendre(d);

  // Chemins en « / », tries : un manifeste reproductible d'une machine a l'autre.
  return [...new Set(vus.map((p) => p.split(path.sep).join("/")))].sort();
}

function empreinte(racine, rel) {
  return crypto.createHash("sha256")
    .update(fs.readFileSync(path.join(racine, rel))).digest("hex");
}

/**
 * Construit le manifeste a graver a la construction.
 * @returns {{version:string, fichiers:Object<string,string>}}
 */
function fabriquerManifeste(racine, version) {
  const fichiers = {};
  for (const rel of listerFichiers(racine)) {
    fichiers[rel] = empreinte(racine, rel);
  }

  return { version: String(version || ""), fichiers };
}

/**
 * Compare les fichiers presents au manifeste.
 *
 * @returns {{ok:boolean, modifies:string[], manquants:string[], ajoutes:string[]}}
 *   modifies  : empreinte differente de celle gravee ;
 *   manquants : attendus par le manifeste, absents du disque ;
 *   ajoutes   : fichiers de code presents mais absents du manifeste
 *               (un module glisse apres la construction).
 */
function verifier(racine, manifeste) {
  const attendus = (manifeste && manifeste.fichiers) || {};
  const modifies = [];
  const manquants = [];

  for (const [rel, h] of Object.entries(attendus)) {
    let vu;
    try {
      vu = empreinte(racine, rel);
    } catch {
      manquants.push(rel);
      continue;
    }
    // Comparaison a temps constant : inutile pour un hash public, mais sans cout.
    if (vu.length !== h.length || !crypto.timingSafeEqual(Buffer.from(vu), Buffer.from(h))) {
      modifies.push(rel);
    }
  }

  const ajoutes = listerFichiers(racine).filter((rel) => !(rel in attendus));

  return {
    ok: modifies.length === 0 && manquants.length === 0 && ajoutes.length === 0,
    modifies, manquants, ajoutes,
  };
}

module.exports = { listerFichiers, fabriquerManifeste, verifier, FICHIERS_ISOLES, DOSSIERS };
