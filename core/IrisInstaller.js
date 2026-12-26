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
const { dossierMods, assurer } = require("./DossierMods");
const https = require("https");
const crypto = require("crypto");

const HOTES = new Set(["api.modrinth.com", "cdn.modrinth.com"]);
const AGENT = "Oryven-Client-Launcher (shaders)";
const LIMITE_OCTETS = 64 * 1024 * 1024;

/** Les deux projets, dans l'ordre d'installation (la dependance d'abord). */
const PROJETS_IRIS = [
  { id: "sodium", motif: /^sodium-(fabric-)?(mc)?\d/i },
  { id: "iris", motif: /^iris-(fabric-)?(mc)?\d/i },
];

/* Le pont qui charge OptiFine sous Legacy Fabric (1.8.9). OptiFine lui-meme
   ne se telecharge PAS : sa licence en interdit la redistribution, le
   joueur le prend sur optifine.net et le launcher le range (importerOptiFine). */
const PROJETS_OPTIFABRIC = [
  { id: "legacy-optifabric", motif: /^optifabric-/i },
];

/* Un OptiFine pour CETTE version : « OptiFine_1.8.9_HD_U_M5.jar ». */
const NOM_OPTIFINE = /^(preview_)?OptiFine_(\d+(?:\.\d+)+)_HD_U_[A-Za-z0-9_]+\.jar$/i;
/* La page de telechargement du BON fichier. La page generale montre la version la plus
   recente de Minecraft tout en haut : des joueurs prenaient OptiFine 26.3 pour la 1.8.9. */
const PAGES_OPTIFINE = { "1.8.9": "https://optifine.net/adloadx?f=OptiFine_1.8.9_HD_U_M5.jar" };
const LIMITE_OPTIFINE = 16 * 1024 * 1024;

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
function choisir(versions, mcVersion, chargeur = "fabric") {
  const compatibles = (Array.isArray(versions) ? versions : []).filter((v) =>
    v && Array.isArray(v.game_versions) && v.game_versions.includes(mcVersion)
    && Array.isArray(v.loaders) && v.loaders.includes(chargeur)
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

  /** OptiFine (par Legacy OptiFabric) : de la 1.8 a la 1.13.2. */
  static optifinePossible(mcVersion) {
    const m = /^1\.(\d+)/.exec(String(mcVersion || ""));
    return !!m && Number(m[1]) >= 8 && Number(m[1]) <= 13;
  }

  static pageOptifine(mcVersion) {
    return PAGES_OPTIFINE[mcVersion] || "https://optifine.net/downloads";
  }

  /**
   * Installe ou met a jour Sodium puis Iris.
   * @returns {Promise<{ok:boolean, fichiers?:string[], error?:string}>}
   */
  async installer(mcVersion, progression) {
    if (!IrisInstaller.compatible(mcVersion)) {
      return { ok: false, error: "Iris n'existe pas pour Minecraft " + mcVersion + "." };
    }
    return this._installerProjets(mcVersion, PROJETS_IRIS, "fabric", progression);
  }

  /** Installe ou met a jour Legacy OptiFabric (1.8.9). */
  async installerOptiFabric(mcVersion, progression) {
    if (!IrisInstaller.optifinePossible(mcVersion)) {
      return { ok: false, error: "OptiFabric ne gere pas Minecraft " + mcVersion + "." };
    }
    return this._installerProjets(mcVersion, PROJETS_OPTIFABRIC, "legacy-fabric", progression);
  }

  /**
   * Range dans mods/ un OptiFine que le joueur a telecharge lui-meme.
   *
   * On verifie ce qu'on peut sans executer le fichier : le nom officiel et
   * la version de Minecraft qu'il porte, une archive jar (signature PK), une
   * taille raisonnable, et la presence de l'installeur d'OptiFine dans
   * l'archive. Les anciens OptiFine sont retires une fois le nouveau en place.
   */
  importerOptiFine(source, mcVersion) {
    /* Telecharge deux fois, le navigateur l'appelle « ..._M5 (1).jar » : c'est le meme. */
    const nom = path.basename(String(source || "")).replace(/ ?\(\d+\)(?=\.jar$)/i, "");
    const m = NOM_OPTIFINE.exec(nom);
    if (!m) return { ok: false, error: "Ce fichier ne porte pas le nom d'un OptiFine (OptiFine_" + mcVersion + "_HD_U_....jar)." };
    if (m[2] !== mcVersion) return { ok: false, error: "Cet OptiFine est pour Minecraft " + m[2] + ", pas " + mcVersion + ". Reclique sur « Telecharger OptiFine " + mcVersion + " »." };
    let octets;
    try {
      const st = fs.statSync(source);
      if (!st.isFile() || st.size > LIMITE_OPTIFINE || st.size < 1024) return { ok: false, error: "Taille de fichier inattendue." };
      octets = fs.readFileSync(source);
    } catch {
      return { ok: false, error: "Fichier illisible." };
    }
    if (octets[0] !== 0x50 || octets[1] !== 0x4b || octets[2] !== 0x03 || octets[3] !== 0x04) {
      return { ok: false, error: "Ce fichier n'est pas une archive jar." };
    }
    if (!octets.includes(Buffer.from("optifine/Installer", "latin1"))) {
      return { ok: false, error: "Ce jar ne ressemble pas a OptiFine." };
    }
    const dossier = dossierMods(this.gameDir, mcVersion);
    const cible = path.join(dossier, nom);
    const tmp = cible + ".tmp";
    try {
      fs.mkdirSync(dossier, { recursive: true });
      fs.writeFileSync(tmp, octets);
      fs.renameSync(tmp, cible);
    } catch {
      /* Le jeu ouvert verrouille le jar deja en place. */
      try { fs.rmSync(tmp, { force: true }); } catch { /* sans importance */ }
      return { ok: false, error: "Impossible de ranger le fichier : ferme Minecraft, puis reessaie." };
    }
    for (const autre of fs.readdirSync(dossier)) {
      if (autre !== nom && NOM_OPTIFINE.test(autre)) {
        try { fs.unlinkSync(path.join(dossier, autre)); } catch { /* verrouille : on laisse */ }
      }
    }
    this.log.log("Shaders : OptiFine importe (" + nom + ")");
    return { ok: true, fichiers: [nom] };
  }

  async _installerProjets(mcVersion, projets, chargeur, progression) {
    const dossier = assurer(this.gameDir, mcVersion);
    const fichiers = [];

    for (const p of projets) {
      if (progression) progression("Recherche de " + p.id + "...");
      const url = "https://api.modrinth.com/v2/project/" + p.id + "/version?loaders="
        + encodeURIComponent(JSON.stringify([chargeur])) + "&game_versions="
        + encodeURIComponent(JSON.stringify([mcVersion]));
      let versions;
      try {
        versions = await obtenir(url, true);
      } catch (e) {
        return { ok: false, error: "Modrinth injoignable (" + e.message + ")." };
      }
      const v = choisir(versions, mcVersion, chargeur);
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
