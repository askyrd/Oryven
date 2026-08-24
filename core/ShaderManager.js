"use strict";

/**
 * ShaderManager — packs de shaders et configuration d'Iris.
 *
 * ------------------------------------------------------------------------
 * Ce que ce module fait, et ce qu'il ne fait pas
 * ------------------------------------------------------------------------
 *
 * Il gere le dossier `shaderpacks/`, detecte le mod de rendu installe (Iris
 * ou OptiFine) et ecrit la configuration d'Iris pour selectionner un pack.
 *
 * Il n'installe ni Fabric, ni Iris. Deux raisons.
 *
 * D'abord, Iris est publie sous LGPL-3.0. Le redistribuer dans l'archive du
 * launcher entrainerait des obligations de mise a disposition du code qu'il
 * vaut mieux ne pas prendre a la legere pour une commodite. Le telecharger
 * depuis la source officielle, a la demande de l'utilisateur, est le modele
 * propre — le meme que celui deja retenu pour les runtimes Java de Mojang.
 *
 * Ensuite, Iris exige Fabric, dont l'installation automatique n'existe pas
 * encore dans ce launcher. Pretendre gerer les shaders sans le dire
 * laisserait l'utilisateur devant un ecran qui ne produit aucun effet, sans
 * explication. Ce module rapporte donc precisement ce qui manque.
 *
 * ------------------------------------------------------------------------
 * Format de configuration d'Iris
 * ------------------------------------------------------------------------
 *
 * Iris lit `config/iris.properties`, un fichier de proprietes Java classique.
 * Les deux cles qui nous interessent sont `shaderPack` (nom du dossier ou du
 * zip dans shaderpacks/) et `enableShaders`. On preserve toutes les autres
 * cles a l'ecriture : Iris en stocke d'autres (qualite, options par pack) et
 * les ecraser reinitialiserait les reglages du joueur sans prevenir.
 */

const fs = require("fs");
const path = require("path");

/** Extensions reconnues comme packs de shaders. */
const PACK_EXTENSIONS = new Set([".zip"]);

/**
 * Fichiers a ignorer dans le dossier shaderpacks.
 * macOS depose des .DS_Store, Windows des Thumbs.db ; les presenter comme
 * des packs de shaders serait deroutant.
 */
const IGNORED = new Set([".DS_Store", "Thumbs.db", "desktop.ini"]);

class ShaderManager {
  /**
   * @param {string} gameDir  dossier .minecraft utilise par le launcher
   * @param {object} logger
   */
  constructor(gameDir, logger = console) {
    this.gameDir = gameDir;
    this.log = logger;
  }

  get packsDir() {
    return path.join(this.gameDir, "shaderpacks");
  }

  get configPath() {
    return path.join(this.gameDir, "config", "iris.properties");
  }

  get modsDir() {
    return path.join(this.gameDir, "mods");
  }

  /* ------------------------------------------------------------------ */
  /* Detection                                                           */
  /* ------------------------------------------------------------------ */

  /**
   * Determine ce qui est installe et ce qui manque pour que les shaders
   * fonctionnent.
   *
   * La detection se fait sur les noms de fichiers du dossier mods. Elle est
   * approximative par nature : un jar renomme ne sera pas reconnu. Ouvrir
   * chaque jar pour lire son `fabric.mod.json` serait exact mais couteux a
   * chaque affichage de l'ecran ; l'approximation est signalee a
   * l'utilisateur plutot que presentee comme une certitude.
   */
  detect() {
    const result = {
      irisFound: false,
      irisFile: null,
      optifineFound: false,
      fabricLoaderFound: false,
      sodiumFound: false,
      missing: [],
    };

    let files = [];
    try {
      files = fs.readdirSync(this.modsDir);
    } catch {
      // Dossier absent : rien n'est installe, ce qui est un etat normal
      // avant le premier lancement.
      result.missing.push("Fabric", "Iris");
      return result;
    }

    for (const f of files) {
      const lower = f.toLowerCase();
      if (!lower.endsWith(".jar")) continue;

      if (lower.includes("iris")) {
        result.irisFound = true;
        result.irisFile = f;
      }
      if (lower.includes("sodium")) result.sodiumFound = true;
      if (lower.includes("optifine")) result.optifineFound = true;
    }

    // Le chargeur Fabric ne vit pas dans mods/ mais dans versions/. On
    // cherche un profil de version dont le nom contient "fabric".
    try {
      const versions = fs.readdirSync(path.join(this.gameDir, "versions"));
      result.fabricLoaderFound = versions.some((v) => v.toLowerCase().includes("fabric"));
    } catch { /* dossier absent : Fabric n'est pas installe */ }

    if (!result.fabricLoaderFound) result.missing.push("Fabric");
    if (!result.irisFound && !result.optifineFound) result.missing.push("Iris");
    // Sodium n'est pas obligatoire mais Iris est concu pour tourner avec ;
    // sans lui, les performances sont nettement moins bonnes.
    if (result.irisFound && !result.sodiumFound) result.missing.push("Sodium (recommande)");

    return result;
  }

  /* ------------------------------------------------------------------ */
  /* Packs                                                               */
  /* ------------------------------------------------------------------ */

  /** Cree le dossier shaderpacks s'il n'existe pas. */
  ensurePacksDir() {
    try {
      fs.mkdirSync(this.packsDir, { recursive: true });
      return true;
    } catch (e) {
      this.log.error("Dossier shaderpacks non cree", e);
      return false;
    }
  }

  /**
   * Liste les packs presents.
   *
   * Un pack est soit un fichier .zip, soit un dossier contenant un
   * sous-dossier `shaders`. La seconde forme est celle d'un pack decompresse,
   * que les auteurs de shaders utilisent pendant leur developpement ; ne
   * reconnaitre que les zip les exclurait sans raison.
   */
  list() {
    const out = [];
    let entries;
    try {
      entries = fs.readdirSync(this.packsDir, { withFileTypes: true });
    } catch {
      return out;
    }

    for (const e of entries) {
      if (IGNORED.has(e.name)) continue;

      if (e.isFile()) {
        const ext = path.extname(e.name).toLowerCase();
        if (!PACK_EXTENSIONS.has(ext)) continue;
        out.push(this._describe(e.name, "zip"));
        continue;
      }

      if (e.isDirectory()) {
        const hasShaders = fs.existsSync(path.join(this.packsDir, e.name, "shaders"));
        if (!hasShaders) continue;
        out.push(this._describe(e.name, "dossier"));
      }
    }

    return out.sort((a, b) => a.name.localeCompare(b.name, "fr"));
  }

  _describe(name, kind) {
    const full = path.join(this.packsDir, name);
    let size = 0;
    let modified = null;
    try {
      const st = fs.statSync(full);
      size = st.isFile() ? st.size : 0;
      modified = st.mtime.toISOString();
    } catch { /* pack disparu entre la liste et la description */ }

    return {
      name,
      kind,
      size,
      modified,
      // Nom affichable : on retire l'extension, qui n'apprend rien au joueur.
      label: kind === "zip" ? name.replace(/\.zip$/i, "") : name,
    };
  }

  /**
   * Supprime un pack.
   *
   * Le nom est valide contre la liste reelle plutot que filtre : construire
   * un chemin a partir d'une chaine fournie par l'interface, meme nettoyee,
   * ouvre la porte a une traversee de repertoire. Comparer a l'existant
   * ferme cette porte entierement.
   */
  remove(name) {
    const known = this.list().find((p) => p.name === name);
    if (!known) return { ok: false, error: "pack inconnu" };

    const full = path.join(this.packsDir, known.name);
    try {
      fs.rmSync(full, { recursive: true, force: true });
      this.log.info("Pack de shaders supprime : " + known.name);
      return { ok: true };
    } catch (e) {
      this.log.error("Suppression impossible", e);
      return { ok: false, error: "suppression impossible" };
    }
  }

  /* ------------------------------------------------------------------ */
  /* Configuration d'Iris                                                */
  /* ------------------------------------------------------------------ */

  /** Lit iris.properties en preservant toutes les cles. */
  readConfig() {
    const props = {};
    let raw;
    try {
      raw = fs.readFileSync(this.configPath, "utf8");
    } catch {
      return props;   // fichier absent : Iris le creera au premier lancement
    }

    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith("!")) continue;
      const eq = trimmed.indexOf("=");
      if (eq < 0) continue;
      const key = trimmed.slice(0, eq).trim();
      // Une ligne commencant par "=" produirait une cle vide, qui serait
      // ensuite reecrite telle quelle et rendrait le fichier invalide pour
      // Iris.
      if (!key) continue;
      props[key] = trimmed.slice(eq + 1).trim();
    }
    return props;
  }

  /**
   * Ecrit iris.properties en conservant les cles qu'on ne gere pas.
   *
   * Iris stocke bien plus que le pack actif : options par pack, qualite,
   * reglages de rendu. Reecrire le fichier a partir des seules cles connues
   * effacerait tout cela en silence.
   */
  writeConfig(patch) {
    const props = Object.assign(this.readConfig(), patch);

    const body = Object.entries(props)
      .map(([k, v]) => k + "=" + v)
      .sort()
      .join("\n");

    const header = "# Genere par EverGreen Client\n"
                 + "# Les cles non gerees par le launcher sont preservees.\n";

    try {
      fs.mkdirSync(path.dirname(this.configPath), { recursive: true });
      // Ecriture atomique : une coupure pendant l'ecriture laisserait un
      // fichier tronque, qu'Iris refuserait de lire.
      const tmp = this.configPath + ".tmp";
      fs.writeFileSync(tmp, header + body + "\n");
      fs.renameSync(tmp, this.configPath);
      return { ok: true };
    } catch (e) {
      this.log.error("Configuration Iris non ecrite", e);
      return { ok: false, error: "ecriture impossible" };
    }
  }

  /** Pack actuellement selectionne, ou null si les shaders sont eteints. */
  current() {
    const props = this.readConfig();
    const enabled = props.enableShaders === "true";
    const pack = props.shaderPack || null;
    return { enabled, pack: enabled ? pack : null, rawPack: pack };
  }

  /**
   * Selectionne un pack.
   *
   * @param {string|null} name  nom du pack, ou null pour eteindre les shaders
   */
  select(name) {
    if (name === null) {
      const r = this.writeConfig({ enableShaders: "false" });
      return r.ok ? { ok: true, enabled: false } : r;
    }

    const known = this.list().find((p) => p.name === name);
    if (!known) return { ok: false, error: "pack inconnu" };

    const r = this.writeConfig({
      shaderPack: known.name,
      enableShaders: "true",
    });
    return r.ok ? { ok: true, enabled: true, pack: known.name } : r;
  }

  /** Etat complet, pour l'interface. */
  status() {
    const detection = this.detect();
    return {
      gameDir: this.gameDir,
      packsDir: this.packsDir,
      packs: this.list(),
      current: this.current(),
      ...detection,
      // La detection repose sur les noms de fichiers : on le dit plutot que
      // de presenter le resultat comme certain.
      detectionNote: "Detection basee sur les noms de fichiers du dossier mods.",
    };
  }
}

module.exports = { ShaderManager };
