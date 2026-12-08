/**
 * IrisInstaller — installe Iris (shaders) et Sodium, son moteur de rendu,
 * depuis Modrinth, pour les versions modernes de Minecraft.
 *
 * ------------------------------------------------------------------------
 * Pourquoi telecharger plutot qu'embarquer
 * ------------------------------------------------------------------------
 *
 * Iris est sous LGPL-3.0 : le redistribuer dans l'archive du launcher nous
 * obligerait a en suivre les termes. Le telecharger a la demande, depuis la
 * source officielle et sur un clic du joueur, revient a ce qu'il ferait a
 * la main — sans copier un fichier dans le mauvais dossier.
 *
 * ------------------------------------------------------------------------
 * Garanties
 * ------------------------------------------------------------------------
 *
 * - Hotes fermes : api.modrinth.com pour la liste, cdn.modrinth.com pour
 *   les fichiers. Une URL ailleurs est refusee.
 * - Empreinte : chaque fichier est verifie contre le SHA-512 publie par
 *   Modrinth AVANT d'entrer dans mods/. Un fichier altere est jete.
 * - Compatibilite : seules les versions declarees pour CETTE version de
 *   Minecraft et pour Fabric sont retenues ; une sortie stable d'abord.
 * - Pas de doublon : les anciens jars Iris / Sodium sont retires une fois le
 *   nouveau en place. Deux Sodium dans mods/ empechent le jeu de demarrer.
 * - Mise a jour : relancer l'installation prend la derniere version ; un
 *   fichier deja present a la bonne empreinte n'est pas retelecharge.
 */

"use strict";

const fs = require("fs");
const path = require("path");
const https = require("https");
const crypto = require("crypto");

const HOTES = new Set(["api.modrinth.com", "cdn.modrinth.com"]);
const AGENT = "Oryven-Client-Launcher (shaders)";
const LIMITE_OCTETS = 64 * 1024 * 1024;

/** Les deux projets, dans l'ordre d'installation (la dependance d'abord). */
const PROJETS = [
  { id: "sodium", motif: /^sodium-(fabric-)?(mc)?\d/i },
  { id: "iris", motif: /^iris-(fabric-)?(mc)?\d/i },
];

function obtenir(url, enJson) {
  return new Promise((resolve, reject) => {
    let u;
    try { u = new URL(url); } catch { return reject(new Error("adresse invalide")); }
    if (u.protocol !== "https:" || !HOTES.has(u.hostname)) {
      return reject(new Error("hote non autorise : " + u.hostname));
    }
    const req = https.get(u, { timeout: 20000, headers: { "User-Agent": AGENT } }, (res) => {
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error("HTTP " + res.statusCode));
      }
      const morceaux = [];
      let total = 0;
      res.on("data", (c) => {
        total += c.length;
        if (total > LIMITE_OCTETS) { req.destroy(); reject(new Error("fichier trop volumineux")); return; }
        morceaux.push(c);
      });
      res.on("end", () => {
        const b = Buffer.concat(morceaux);
        if (!enJson) return resolve(b);
        try { resolve(JSON.parse(b.toString("utf8"))); } catch { reject(new Error("reponse illisible")); }
      });
      res.on("error", reject);
    });
    req.on("timeout", () => req.destroy(new Error("delai depasse")));
    req.on("error", reject);
  });
}

/** Choisit la version a installer : stable d'abord, la plus recente. */
function choisir(versions, mcVersion) {
  const compatibles = (Array.isArray(versions) ? versions : []).filter((v) =>
    v && Array.isArray(v.game_versions) && v.game_versions.includes(mcVersion)
    && Array.isArray(v.loaders) && v.loaders.includes("fabric")
    && Array.isArray(v.files) && v.files.length > 0);
  compatibles.sort((a, b) => String(b.date_published).localeCompare(String(a.date_published)));
  return compatibles.find((v) => v.version_type === "release") || compatibles[0] || null;
}

class IrisInstaller {
  /**
   * @param {string} gameDir dossier de jeu de la version visee
   * @param {object} log     console ou equivalent
   */
  constructor(gameDir, log) {
    this.gameDir = gameDir;
    this.log = log || console;
  }

  /** Iris fonctionne-t-il sur cette version ? Pas sur la 1.8.9 (ni avant 1.16). */
  static compatible(mcVersion) {
    const m = /^1\.(\d+)/.exec(String(mcVersion || ""));
    return !!m && Number(m[1]) >= 16;
  }

  /**
   * Installe ou met a jour Sodium puis Iris.
   * @returns {Promise<{ok:boolean, fichiers?:string[], error?:string}>}
   */
  async installer(mcVersion, progression) {
    if (!IrisInstaller.compatible(mcVersion)) {
      return { ok: false, error: "Iris n'existe pas pour Minecraft " + mcVersion + "." };
    }
    const dossier = path.join(this.gameDir, "mods");
    fs.mkdirSync(dossier, { recursive: true });
    const fichiers = [];

    for (const p of PROJETS) {
      if (progression) progression("Recherche de " + p.id + "...");
      const url = "https://api.modrinth.com/v2/project/" + p.id + "/version?loaders="
        + encodeURIComponent(JSON.stringify(["fabric"])) + "&game_versions="
        + encodeURIComponent(JSON.stringify([mcVersion]));
      let versions;
      try {
        versions = await obtenir(url, true);
      } catch (e) {
        return { ok: false, error: "Modrinth injoignable (" + e.message + ")." };
      }
      const v = choisir(versions, mcVersion);
      if (!v) return { ok: false, error: p.id + " n'est pas encore disponible pour " + mcVersion + "." };

      const f = v.files.find((x) => x && x.primary) || v.files[0];
      const nom = String(f.filename || "");
      const attendu = f.hashes && typeof f.hashes.sha512 === "string" ? f.hashes.sha512.toLowerCase() : "";
      if (!/^[\w.+-]+\.jar$/.test(nom) || !/^[0-9a-f]{128}$/.test(attendu)) {
        return { ok: false, error: "Fiche Modrinth inattendue pour " + p.id + "." };
      }
      const cible = path.join(dossier, nom);

      /* Deja la, a la bonne empreinte : rien a telecharger. */
      let present = false;
      try {
        present = fs.existsSync(cible)
          && crypto.createHash("sha512").update(fs.readFileSync(cible)).digest("hex") === attendu;
      } catch { present = false; }

      if (!present) {
        if (progression) progression("Telechargement de " + nom + "...");
        let octets;
        try {
          octets = await obtenir(f.url, false);
        } catch (e) {
          return { ok: false, error: "Telechargement de " + p.id + " impossible (" + e.message + ")." };
        }
        const recu = crypto.createHash("sha512").update(octets).digest("hex");
        if (recu !== attendu) {
          return { ok: false, error: "Empreinte de " + nom + " incorrecte : fichier rejete." };
        }
        const tmp = cible + ".tmp";
        fs.writeFileSync(tmp, octets);
        fs.renameSync(tmp, cible);
      }

      /* Les anciennes versions du meme mod, retirees APRES l'arrivee de la
         nouvelle : en cas d'echec plus haut, l'ancienne reste utilisable. */
      for (const autre of fs.readdirSync(dossier)) {
        if (autre !== nom && p.motif.test(autre) && /\.jar$/i.test(autre)) {
          try { fs.unlinkSync(path.join(dossier, autre)); } catch { /* verrouille : on laisse */ }
        }
      }
      fichiers.push(nom);
    }
    this.log.log("Shaders : installe " + fichiers.join(", "));
    return { ok: true, fichiers };
  }
}

module.exports = { IrisInstaller, choisir };
