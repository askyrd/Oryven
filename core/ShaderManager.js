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
const { dossierMods } = require("./DossierMods");
const { convient } = require("./RangementMods");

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
  constructor(gameDir, logger = console, mcVersion = null) {
    this.gameDir = gameDir;
    this.mcVersion = mcVersion;
    this.log = logger;
  }

  get packsDir() {
    return path.join(this.gameDir, "shaderpacks");
  }

  /* Le moteur de shaders en place : Iris (1.16+) ou OptiFine (1.8.9, par
     Legacy OptiFabric). Les deux lisent un fichier au format .properties
     avec la meme cle « shaderPack » ; seuls le chemin et la facon de dire
     « eteint » different (OptiFine : shaderPack=OFF). */
  get moteur() {
    const d = this.detect();
    return !d.irisFound && d.optifineFound ? "optifine" : "iris";
  }

  get configPath() {
    return this.moteur === "optifine"
      ? path.join(this.gameDir, "optionsshaders.txt")
      : path.join(this.gameDir, "config", "iris.properties");
  }

  get modsDir() {
    return dossierMods(this.gameDir, this.mcVersion);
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
      optifabricFound: false,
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

    /* Un mod de shaders d'une autre version est mis de cote au lancement
       (core/RangementMods.js) et revient avec sa version : il reste installe.
       Sans cela, une partie en 1.21.11 faisait croire OptiFabric desinstalle. */
    try {
      files = files.concat(fs.readdirSync(path.join(this.gameDir, "mods-autres-versions"))
        .filter((f) => !this.mcVersion || convient(f, this.mcVersion) !== false));
    } catch { /* rien de cote */ }

    for (const f of files) {
      const lower = f.toLowerCase();
      if (!lower.endsWith(".jar")) continue;

      if (lower.includes("iris")) {
        result.irisFound = true;
        result.irisFile = f;
      }
      if (lower.includes("sodium")) result.sodiumFound = true;
      if (lower.includes("optifabric")) result.optifabricFound = true;
      else if (lower.includes("optifine")) result.optifineFound = true;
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

  /* ------------------------------------------------------------------ */
  /* Le format .properties, pour de vrai                                 */
  /* ------------------------------------------------------------------ */

  /*
   * Trois regles du format etaient ignorees, et la troisieme ne perdait pas
   * une ligne : elle CORROMPAIT le fichier.
   *
   * Lecture d'un iris.properties edite a la main :
   *
   *     # un commentaire du joueur
   *     shaderPack=BSL
   *     enableShaders=true
   *     qualite:haute
   *     longue=debut\
   *       suite
   *     apres=garde-moi
   *
   * Ce que l'ancienne lecture en tirait :
   *
   *     shaderPack=BSL, enableShaders=true, longue="debut\", apres=garde-moi
   *
   *   1. `qualite` DISPARAIT. Le format accepte « : » et l'espace comme
   *      separateurs, pas seulement « = », et la ligne etait simplement
   *      sautee — donc absente a la reecriture. La methode promet pourtant
   *      « en preservant toutes les cles ».
   *
   *   2. La CONTINUATION est perdue. Une ligne terminee par une barre
   *      oblique inverse se poursuit sur la suivante ; « suite » n'arrivait
   *      jamais, et la valeur gardait une barre orpheline.
   *
   *   3. Et c'est la que ca devient grave. Le fichier reecrit donnait :
   *
   *          longue=debut\
   *          shaderPack=BSL
   *
   *      La barre finale fait de `shaderPack=BSL` la CONTINUATION de
   *      `longue`. Iris ne voit alors plus aucun `shaderPack` : le pack du
   *      joueur se reinitialise, sans message. Le module dont le metier est
   *      d'ecrire cette cle produisait un fichier ou elle n'existe pas.
   *
   * On lit donc le format tel qu'il est, et on reecrit en echappant. La
   * symetrie compte autant que chaque moitie : desechapper a la lecture sans
   * echapper a l'ecriture rendrait la corruption CERTAINE au lieu de
   * possible.
   */

  /**
   * Les lignes LOGIQUES : les continuations sont recollees.
   *
   * Une barre oblique inverse en fin de ligne ne continue que si elle n'est
   * pas elle-meme echappee — « a\\ » finit par une barre litterale et ne
   * continue rien. On compte donc les barres finales.
   */
  static _lignesLogiques(raw) {
    const out = [];
    let courante = null;

    for (const brute of String(raw).split(/\r?\n/)) {
      const ligne = courante === null ? brute : brute.replace(/^[ \t\f]+/, "");

      /* Un COMMENTAIRE ne continue rien, meme s'il finit par une barre : le
         format ne lit pas la fin d'une ligne commentee. Sans cette garde,
         « # chemin C:\ » avalait la ligne suivante, et la cle qu'elle
         portait disparaissait du fichier a la reecriture. */
      if (courante === null && /^[ \t\f]*[#!]/.test(ligne)) {
        out.push(ligne);
        continue;
      }

      /* L'espace de tete d'une continuation appartient a la mise en page,
         pas a la valeur : le format l'ignore. */
      let barres = 0;
      for (let i = ligne.length - 1; i >= 0 && ligne[i] === "\\"; i--) barres++;

      if (barres % 2 === 1) {
        courante = (courante === null ? "" : courante) + ligne.slice(0, -1);
        continue;
      }
      out.push((courante === null ? "" : courante) + ligne);
      courante = null;
    }

    /* Une barre en fin de FICHIER ne continue rien : on garde ce qu'on a. */
    if (courante !== null) out.push(courante);
    return out;
  }

  /** Les sequences d'echappement du format, ramenees a leur caractere. */
  static _desechapper(s) {
    return String(s).replace(/\\(u[0-9A-Fa-f]{4}|.)/g, (_, suite) => {
      if (suite[0] === "u") return String.fromCharCode(parseInt(suite.slice(1), 16));
      if (suite === "n") return "\n";
      if (suite === "r") return "\r";
      if (suite === "t") return "\t";
      if (suite === "f") return "\f";
      /* Tout le reste — barre, egal, deux-points, espace, diese — se note
         echappe et se lit tel quel. */
      return suite;
    });
  }

  /**
   * L'inverse, pour l'ecriture.
   *
   * Une CLE echappe aussi ses separateurs et tous ses espaces : sans cela
   * « ma cle » se relirait comme la cle « ma » et la valeur « cle ». Une
   * VALEUR n'echappe que son espace de TETE, qui serait sinon ignore.
   */
  static _echapper(s, estCle) {
    let out = "";
    const texte = String(s);

    for (let i = 0; i < texte.length; i++) {
      const c = texte[i];
      if (c === "\\") { out += "\\\\"; continue; }
      if (c === "\n") { out += "\\n"; continue; }
      if (c === "\r") { out += "\\r"; continue; }
      if (c === "\t") { out += "\\t"; continue; }
      if (c === "\f") { out += "\\f"; continue; }

      if (estCle) {
        if (c === "=" || c === ":" || c === " ") { out += "\\" + c; continue; }
        /* Un diese ou un point d'exclamation en tete de cle ferait une
           ligne de commentaire ; on les echappe partout, comme Java. */
        if (c === "#" || c === "!") { out += "\\" + c; continue; }
      } else if (i === 0 && c === " ") {
        out += "\\ ";
        continue;
      }

      /* Hors ASCII imprimable : \uXXXX. Iris lit ce fichier en ISO-8859-1
         (Properties.load sur un flux d'octets) ; un « e accent » ecrit en
         UTF-8 y devenait deux caracteres, et un pack nomme avec un accent
         ne correspondait plus a aucun dossier de shaderpacks/. */
      const code = c.charCodeAt(0);
      if (code < 0x20 || code > 0x7e) {
        out += "\\u" + code.toString(16).toUpperCase().padStart(4, "0");
        continue;
      }
      out += c;
    }
    return out;
  }

  /** Lit iris.properties en preservant toutes les cles. */
  readConfig() {
    /* Sans prototype : les clefs viennent du FICHIER, pas de nous.
     *
     * `props["__proto__"] = "x"` sur un objet ordinaire ne range rien — le
     * setter herite refuse une chaine et l'ignore. La clef disparaissait donc
     * de la carte, et `writeConfig`, qui reecrit le fichier depuis cette
     * carte, aurait efface la ligne. C'est mot pour mot le defaut que ce
     * module vient de corriger ailleurs : un ecrivain qui perd ce qu'il n'a
     * pas compris. */
    const props = Object.create(null);
    let raw;
    try {
      /* ISO-8859-1, l'encodage du format : c'est ainsi qu'Iris le lit. */
      raw = fs.readFileSync(this.configPath, "latin1");
    } catch {
      return props;   // fichier absent : Iris le creera au premier lancement
    }

    for (const logique of ShaderManager._lignesLogiques(raw)) {
      const ligne = logique.replace(/^[ \t\f]+/, "");
      if (!ligne || ligne.startsWith("#") || ligne.startsWith("!")) continue;

      /* Le premier separateur NON echappe : « = », « : », ou une espace.
         Les trois sont licites, et seul le premier compte. */
      let coupe = -1;
      for (let i = 0; i < ligne.length; i++) {
        if (ligne[i] === "\\") { i++; continue; }
        if (ligne[i] === "=" || ligne[i] === ":"
            || ligne[i] === " " || ligne[i] === "\t" || ligne[i] === "\f") {
          coupe = i;
          break;
        }
      }

      /* DEUX ecarts assumes a la regle du format, pour CE fichier.
       *
       * 1. Une ligne sans separateur est IGNOREE. Le format en ferait une
       *    cle de valeur vide ; la reecrire ajouterait au fichier une cle
       *    que le joueur n'y a pas mise, et une ligne sans separateur ne
       *    peut de toute facon pas porter un reglage voulu.
       *
       * 2. Les espaces de BORD d'une valeur sont retires. Le format les
       *    conserve a droite ; ici un « shaderPack=BSL » suivi d'une espace
       *    ne correspondrait a aucun dossier de shaderpacks/, et le pack
       *    paraitrait introuvable sans que rien ne le dise.
       *
       * Les deux etaient le comportement d'origine, et tests/shader.test.js
       * les tient. On ne les change pas en passant : ce qui etait faux,
       * c'etait le separateur unique et les continuations, pas ces choix-la. */
      if (coupe < 0) continue;

      const cleBrute = ligne.slice(0, coupe);
      let reste = ligne.slice(coupe + 1);

      /* Apres une espace separatrice, un « = » ou un « : » decoratif
         appartient encore au separateur : « cle = valeur ». */
      reste = reste.replace(/^[ \t\f]*[=:]?[ \t\f]*/, "");

      const cle = ShaderManager._desechapper(cleBrute);
      // Une ligne commencant par un separateur produirait une cle vide, qui
      // serait ensuite reecrite telle quelle et rendrait le fichier invalide
      // pour Iris.
      if (!cle) continue;
      props[cle] = ShaderManager._desechapper(reste).replace(/[ \t\f]+$/, "");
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

    /* Echappe des DEUX cotes : une valeur qui finirait par une barre
       oblique inverse ferait de la ligne suivante sa continuation, et la cle
       suivante disparaitrait du fichier. C'est precisement ce qui arrivait. */
    const body = Object.entries(props)
      .map(([k, v]) => ShaderManager._echapper(k, true)
                     + "=" + ShaderManager._echapper(v, false))
      .sort()
      .join("\n");

    const header = "# Genere par Oryven Client\n"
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
    if (this.moteur === "optifine") {
      const p = props.shaderPack || null;
      const actif = !!p && p !== "OFF" && p !== "(internal)";
      return { enabled: actif, pack: actif ? p : null, rawPack: p };
    }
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
    if (this.moteur === "optifine") {
      if (name === null) {
        const r0 = this.writeConfig({ shaderPack: "OFF" });
        return r0.ok ? { ok: true, enabled: false } : r0;
      }
      const k = this.list().find((p) => p.name === name);
      if (!k) return { ok: false, error: "pack inconnu" };
      const r1 = this.writeConfig({ shaderPack: k.name });
      return r1.ok ? { ok: true, enabled: true, pack: k.name } : r1;
    }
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
