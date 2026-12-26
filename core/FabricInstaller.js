"use strict";

/**
 * FabricInstaller — installe le chargeur Fabric dans le dossier de jeu.
 *
 * ------------------------------------------------------------------------
 * Pourquoi ce module existe
 * ------------------------------------------------------------------------
 *
 * Sans Fabric, aucun mod ne se charge. Le launcher lancait jusqu'ici du
 * Minecraft vanilla en affichant « 0 / 40 mods actifs » — un compteur qui
 * decrivait la configuration, pas la realite, puisque rien ne pouvait
 * s'activer.
 *
 * ------------------------------------------------------------------------
 * Comment Fabric s'installe reellement
 * ------------------------------------------------------------------------
 *
 * Contrairement a un mod, Fabric n'est pas un fichier a deposer dans
 * `mods/`. C'est un profil de version : un fichier JSON dans
 * `versions/<nom>/<nom>.json` qui declare ses propres bibliotheques et une
 * classe de demarrage differente de celle de Minecraft. Le launcher lance
 * ensuite ce profil au lieu du profil vanilla.
 *
 * Le profil se recupere tout fait aupres de meta.fabricmc.net, qui le
 * genere pour un couple (version Minecraft, version du chargeur). On evite
 * ainsi de reconstruire a la main une structure que Fabric fait evoluer.
 *
 * ------------------------------------------------------------------------
 * Ce qui n'a pas pu etre teste ici
 * ------------------------------------------------------------------------
 *
 * Les domaines de Fabric sont inaccessibles depuis l'environnement de
 * developpement (403). Le telechargement lui-meme n'a donc jamais ete
 * execute : seules la structure, la validation et l'ecriture sur disque
 * sont verifiees par les tests. C'est la partie la moins sure de ce module,
 * et elle est isolee dans une seule methode pour etre facile a corriger.
 */

const crypto = require("crypto");
const fs = require("fs");
const https = require("https");
const path = require("path");
const { dossierMods, assurer } = require("./DossierMods");
const { URL } = require("url");

/** Hotes autorises. Meme discipline que pour les telechargements Mojang. */
const ALLOWED_HOSTS = new Set([
  "meta.fabricmc.net",
  "maven.fabricmc.net",
  "meta.legacyfabric.net",
  "maven.legacyfabric.net",
]);

const META_BASE = "https://meta.fabricmc.net/v2";

/**
 * LegacyFabric porte le chargeur Fabric sur les versions anciennes.
 *
 * C'est un projet distinct de Fabric, avec sa propre API de metadonnees mais
 * le meme format de profil. Router vers lui permet de couvrir 1.8 a 1.13
 * sans reecrire la logique d'installation.
 */
const LEGACY_META_BASE = "https://meta.legacyfabric.net/v2";

/** Versions minimales supportees par chaque chargeur. */
const MIN_SUPPORTED = "1.14";
const MIN_LEGACY = "1.8";

/**
 * Version minimale a laquelle les mods EverGreen fonctionnent.
 *
 * Distincte de la compatibilite du chargeur, et c'est le point important :
 * installer le chargeur ne suffit pas a faire tourner nos mods.
 *
 * Le client vise exclusivement 1.8.9 : c'est la version des serveurs PvP de
 * la configuration EverGreen. Le jar livre (mods-source, LegacyFabric) est
 * compile et remappe contre les mappings Yarn de cette version precise —
 * ses mixins n'appliquent pas ailleurs, meme sur un 1.8.x voisin, puisque
 * les signatures obfusquees different d'une build a l'autre. D'ou une
 * correspondance exacte plutot qu'un seuil « au moins » : un jar installe
 * a tort sur une version voisine echouerait au chargement du jeu, pas
 * seulement a l'affichage des mods.
 */
/* Une TABLE, et non plus une seule version.
 *
 * Le client ne visait que la 1.8.9 ; il vise desormais aussi la 1.21.11, et
 * les deux ont leur propre jar — compile contre ses propres mappings, avec
 * ses propres mixins. Le contenu de cette table est donc l'unique endroit
 * qui sache quelle version a quel jar.
 *
 * Elle nomme le FICHIER plutot que de le deviner. C'etait tentant de prendre
 * le dernier jar par ordre alphabetique du dossier — c'est ce que faisait
 * `jarModsEmbarque()` — mais « evergreen-mods-mc1.21.11-1.0.0.jar » trie
 * APRES « evergreen-mods-1.0.0.jar » : ajouter la 1.21 aurait silencieusement
 * fait installer son jar sur la 1.8.9, ou aucun de ses mixins ne s'applique.
 * Le jeu n'aurait pas demarre, et rien n'aurait dit pourquoi.
 *
 * La correspondance reste EXACTE, jamais un seuil : les signatures obfusquees
 * different d'une build a l'autre, donc un jar pose sur une version voisine
 * echoue au chargement du jeu, pas seulement a l'affichage des mods. */
const MODS_PAR_VERSION = Object.freeze({
  "1.8.9":   "evergreen-mods-1.0.0.jar",
  "1.21.11": "evergreen-mods-mc1.21.11-1.0.0.jar",
});

/* Les mods dont le NOTRE depend, et qu'il faut poser a cote.
 *
 * Le jar 1.21.11 declare `"fabric-api": "*"` en dependance DURE : sans elle,
 * le chargeur refuse de charger le mod et affiche un ecran de dependance
 * manquante. Le joueur verrait donc un jeu qui demarre, sans EverGreen, avec
 * un message qui ne parle pas de nous.
 *
 * Elle est LIVREE plutot que telechargee. Le launcher sait telecharger, mais
 * chaque telechargement est un mode de panne de plus — quota, coupure, depot
 * indisponible au mauvais moment — et celui-ci se produirait au lancement
 * d'une partie. Deux megaoctets dans l'archive achetent la certitude.
 *
 * La 1.8.9 n'y figure pas : LegacyFabric n'a pas de Fabric API, et notre jar
 * 1.8.9 n'en depend pas. */
const DEPENDANCES_PAR_VERSION = Object.freeze({
  "1.21.11": ["fabric-api-0.141.6+1.21.11.jar"],
});

/* Les versions que nos mods couvrent, DEDUITES de la table des jars.
 *
 * Il y avait ici `const MODS_VERSION = "1.8.9"`, avec ce commentaire :
 * « conservee pour ce qui n'affiche qu'une version de reference ». Elle
 * datait du temps ou il n'y avait qu'un arbre de mods. Depuis, la 1.21.11
 * a le sien — et cette constante a continue d'annoncer la 1.8.9 toute seule.
 *
 * Le joueur qui choisissait une version non couverte lisait donc : « les
 * mods EverGreen sont compiles specifiquement pour Minecraft 1.8.9 ». Faux,
 * et trompeur dans la direction la plus couteuse : il pouvait redescendre en
 * 1.8.9 en croyant que c'etait le seul moyen d'avoir les mods, alors que la
 * 1.21.11 les porte aussi.
 *
 * Deduite plutot qu'ecrite : ajouter un arbre de mods met desormais a jour
 * ce que l'interface annonce, sans qu'on ait a y penser. */
const MODS_VERSIONS = Object.freeze(Object.keys(MODS_PAR_VERSION));

class FabricInstaller {
  /**
   * @param {string} gameDir  dossier .minecraft
   * @param {object} logger
   */
  constructor(gameDir, logger = console) {
    this.gameDir = gameDir;
    this.log = logger;
  }

  get versionsDir() {
    return path.join(this.gameDir, "versions");
  }

  /**
   * Nom du profil installe pour un couple version/chargeur.
   * Reprend la convention de l'installateur officiel, pour qu'une
   * installation faite par l'un soit reconnue par l'autre.
   */
  profileName(mcVersion, loaderVersion) {
    /* Le nom devient un dossier sous versions/ : une version venue du
       service Fabric ne doit pas pouvoir y glisser « .. » ni un separateur.
       Revue de securite du 06/12/2026. */
    for (const v of [mcVersion, loaderVersion]) {
      if (typeof v !== "string" || !/^[\w.+-]{1,64}$/.test(v) || v.includes("..")) {
        throw new Error("Version Fabric invalide : " + String(v).slice(0, 64));
      }
    }
    return `fabric-loader-${loaderVersion}-${mcVersion}`;
  }

  /* ------------------------------------------------------------------ */
  /* Compatibilite                                                       */
  /* ------------------------------------------------------------------ */

  /**
   * Une version de Minecraft peut-elle recevoir Fabric ?
   *
   * Comparaison numerique segment par segment plutot que lexicographique :
   * "1.9" > "1.14" en comparaison de chaines, ce qui declarerait 1.9
   * compatible alors qu'elle ne l'est pas. C'est exactement le genre
   * d'erreur qui laisse un utilisateur devant un jeu vanilla sans message.
   */
  /** Compare deux versions Minecraft. Renvoie -1, 0 ou 1. */
  static compare(a, b) {
    const pa = a.split(".").map((n) => parseInt(n, 10));
    const pb = b.split(".").map((n) => parseInt(n, 10));
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const x = pa[i] || 0;
      const y = pb[i] || 0;
      if (x > y) return 1;
      if (x < y) return -1;
    }
    return 0;
  }

  static isNumeric(v) {
    return typeof v === "string" && /^\d+\.\d+(\.\d+)?$/.test(v);
  }

  /**
   * Quel chargeur convient a cette version ?
   *
   * @returns {"fabric"|"legacy"|null}  null si aucun ne convient
   */
  static loaderFor(mcVersion) {
    if (!FabricInstaller.isNumeric(mcVersion)) return null;
    if (FabricInstaller.compare(mcVersion, MIN_SUPPORTED) >= 0) return "fabric";
    if (FabricInstaller.compare(mcVersion, MIN_LEGACY) >= 0) return "legacy";
    return null;
  }

  /**
   * Les mods EverGreen fonctionnent-ils sur cette version ?
   *
   * Question distincte de celle du chargeur : LegacyFabric installe un
   * chargeur sur 1.8, mais nos mods n'y tourneront pas pour autant.
   */
  static modsWorkOn(mcVersion) {
    if (!FabricInstaller.isNumeric(mcVersion)) return null;
    return Object.prototype.hasOwnProperty.call(MODS_PAR_VERSION, mcVersion);
  }

  /**
   * Le nom du jar de mods pour cette version, ou null.
   *
   * Le nom EXACT, jamais un motif. Deux jars cohabitent desormais dans
   * assets/mods, et les distinguer par tri alphabetique faisait gagner le
   * mauvais : « evergreen-mods-mc1.21.11-1.0.0.jar » trie APRES
   * « evergreen-mods-1.0.0.jar ».
   */
  static jarPour(mcVersion) {
    if (typeof mcVersion !== "string") return null;
    /* Propriete propre seulement : « constructor » rendait une fonction. */
    return Object.prototype.hasOwnProperty.call(MODS_PAR_VERSION, mcVersion)
      ? MODS_PAR_VERSION[mcVersion] : null;
  }

  /**
   * Les mods dont le notre depend, pour cette version.
   *
   * Rend toujours un tableau, vide s'il n'y en a pas : un appelant qui
   * boucle dessus n'a alors aucun cas particulier a traiter.
   */
  static dependancesPour(mcVersion) {
    if (typeof mcVersion !== "string") return [];
    return Object.prototype.hasOwnProperty.call(DEPENDANCES_PAR_VERSION, mcVersion)
      ? DEPENDANCES_PAR_VERSION[mcVersion] : [];
  }

  /**
   * Le jar installe est-il celui qu'on livre ?
   *
   * ------------------------------------------------------------------------
   * Le defaut que ceci repare
   * ------------------------------------------------------------------------
   *
   * Rien ne remplacait un jar simplement PERIME. `install()` ne pose les mods
   * que si le chargeur manque ; la reparation ne s'enclenche que sur un
   * imposteur, c'est-a-dire un jar au nom inattendu. Un jar au bon nom mais
   * d'une version precedente passait donc les deux filtres et restait en
   * place — indefiniment.
   *
   * Le cas s'est produit : une correction de mixin livree dans un nouveau
   * jar, et le joueur continuant de lancer l'ancien, donc de subir le meme
   * plantage apres une mise a jour censee le corriger. Rien ne l'aurait
   * signale, les deux fichiers portant le meme nom.
   *
   * On compare une EMPREINTE (sha256) du contenu. La taille seule ne suffit
   * pas : une correction d'une ligne dans un mixin peut produire un jar du
   * meme octetage, et l'ancien serait reste en place. La taille sert encore
   * de raccourci : differente, le jar est perime sans rien lire. Lire deux
   * jars de quelques centaines de kilo-octets au lancement coute peu.
   *
   * @returns {boolean} vrai si le jar en place est identique au livre
   */
  modsAJour(jarPath, mcVersion) {
    if (!jarPath) return false;
    try {
      const attendu = fs.statSync(jarPath).size;
      const pose = path.join(dossierMods(this.gameDir, mcVersion), path.basename(jarPath));
      if (!fs.existsSync(pose)) return false;
      if (fs.statSync(pose).size !== attendu) return false;
      const empreinte = (f) =>
        crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");
      return empreinte(pose) === empreinte(jarPath);
    } catch {
      /* Dans le doute on reinstalle : recopier un fichier deja bon ne coute
         rien, laisser tourner un jar perime coute un plantage. */
      return false;
    }
  }

  /* `versionsAvecMods()` a ete retiree ici.
   *
   * Elle rendait les clefs de MODS_PAR_VERSION — la table des JARS — et
   * personne ne l'appelait. L'interface repond deja a cette question, mais
   * depuis l'autre table, celle de core/ModsParVersion.js qui dit quels
   * MODS chaque version porte, et elle rend `null` plutot que `false` quand
   * le pont a echoue.
   *
   * Deux reponses a la meme question, tirees de deux tables, dont une sans
   * appelant : le jour ou quelqu'un aurait pris celle-ci, l'ecran de version
   * et le tableau d'etat auraient pu se contredire. Le defaut precedent a
   * cet endroit etait deja de ce genre — un champ « mods » ecrit a la main
   * qui annoncait « indisponibles » sur une version ou ils tournaient. */

  static supportsFabric(mcVersion) {
    if (typeof mcVersion !== "string") return false;

    // Les versions de developpement (snapshots, pre-releases) ne suivent pas
    // le format numerique ; on ne se prononce pas plutot que de deviner.
    if (!/^\d+\.\d+(\.\d+)?$/.test(mcVersion)) return null;

    const parse = (v) => v.split(".").map((n) => parseInt(n, 10));
    const a = parse(mcVersion);
    const b = parse(MIN_SUPPORTED);

    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      const x = a[i] || 0;
      const y = b[i] || 0;
      if (x > y) return true;
      if (x < y) return false;
    }
    return true;   // egal a la version minimale
  }

  /** Le profil est-il deja installe ? */
  isInstalled(mcVersion, loaderVersion) {
    const name = this.profileName(mcVersion, loaderVersion);
    const json = path.join(this.versionsDir, name, name + ".json");
    return fs.existsSync(json);
  }

  /** Liste les profils Fabric deja presents, toutes versions confondues. */
  listInstalled() {
    let entries;
    try {
      entries = fs.readdirSync(this.versionsDir, { withFileTypes: true });
    } catch {
      return [];
    }

    return entries
      /* Le dossier seul ne fait pas un profil : sans son .json (installation
         interrompue, dossier vide), le lancement echouerait. Meme critere
         qu'isInstalled. */
      .filter((e) => e.isDirectory() && e.name.startsWith("fabric-loader-")
        && fs.existsSync(path.join(this.versionsDir, e.name, e.name + ".json")))
      .map((e) => {
        // fabric-loader-<loader>-<mc>
        const rest = e.name.slice("fabric-loader-".length);
        const cut = rest.indexOf("-");
        return {
          profile: e.name,
          loaderVersion: cut > 0 ? rest.slice(0, cut) : null,
          mcVersion: cut > 0 ? rest.slice(cut + 1) : null,
        };
      });
  }

  /* ------------------------------------------------------------------ */
  /* Reseau                                                              */
  /* ------------------------------------------------------------------ */

  /**
   * Recupere un document JSON.
   *
   * Isole ici volontairement : c'est la seule partie du module qui n'a pas
   * pu etre executee pendant le developpement.
   */
  _getJson(url) {
    return new Promise((resolveP, rejectP) => {
      /* Une echeance GLOBALE : l'option `timeout` ne mesure que
         l'inactivite, et une connexion fermee au milieu du corps ne
         declenchait ni « end » ni erreur — la promesse restait pendante et
         le lancement avec elle. */
      let req = null;
      const echeance = setTimeout(() => {
        if (req) req.destroy(new Error("delai global depasse"));
        rejectP(new Error("delai global depasse"));
      }, 30000);
      const resolve = (v) => { clearTimeout(echeance); resolveP(v); };
      const reject = (e) => { clearTimeout(echeance); rejectP(e); };
      let parsed;
      try {
        parsed = new URL(url);
      } catch {
        return reject(new Error("adresse invalide"));
      }

      if (!ALLOWED_HOSTS.has(parsed.hostname)) {
        // Le profil renvoye par Fabric contient des adresses de
        // bibliotheques ; sans cette liste blanche, un service compromis
        // pourrait faire telecharger n'importe quoi.
        return reject(new Error("hote non autorise : " + parsed.hostname));
      }

      req = https.get(url, { timeout: 15000 }, (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          return reject(new Error("reponse " + res.statusCode));
        }
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (c) => {
          body += c;
          // Un profil Fabric fait quelques dizaines de kilo-octets ; au-dela
          // de deux megaoctets, quelque chose ne va pas.
          if (body.length > 2 * 1024 * 1024) {
            req.destroy(new Error("reponse demesuree"));
          }
        });
        res.on("end", () => {
          try { resolve(JSON.parse(body)); }
          catch { reject(new Error("reponse illisible")); }
        });
        res.on("close", () => {
          if (!res.complete) reject(new Error("connexion interrompue"));
        });
      });

      req.on("timeout", () => req.destroy(new Error("delai depasse")));
      req.on("error", reject);
    });
  }

  /** Derniere version stable du chargeur. */
  async latestLoader(flavour = "fabric") {
    const base = flavour === "legacy" ? LEGACY_META_BASE : META_BASE;
    const list = await this._getJson(base + "/versions/loader");
    if (!Array.isArray(list) || !list.length) {
      throw new Error("aucune version de chargeur renvoyee");
    }
    const stable = list.find((l) => l && l.stable) || list[0];
    if (!stable || !stable.version) throw new Error("version de chargeur illisible");
    return stable.version;
  }

  /* ------------------------------------------------------------------ */
  /* Installation                                                        */
  /* ------------------------------------------------------------------ */

  /**
   * Installe Fabric pour une version de Minecraft.
   *
   * @param {string}   mcVersion
   * @param {function} onProgress  ({ pct, label })
   */
  async install(mcVersion, onProgress = null) {
    const report = (pct, label) => onProgress && onProgress({ pct, label });

    const flavour = FabricInstaller.loaderFor(mcVersion);
    if (flavour === null) {
      if (!FabricInstaller.isNumeric(mcVersion)) {
        throw new Error(
          `Impossible de determiner un chargeur pour « ${mcVersion} ». `
          + `Les versions de developpement ne sont pas gerees ici.`);
      }
      throw new Error(
        `Aucun chargeur de mods ne prend en charge Minecraft ${mcVersion}. `
        + `La plus ancienne version geree est ${MIN_LEGACY}.`);
    }

    const label = flavour === "legacy" ? "LegacyFabric" : "Fabric";
    report(5, "Recherche de la derniere version de " + label + "...");
    const loaderVersion = await this.latestLoader(flavour);

    const name = this.profileName(mcVersion, loaderVersion);
    const dejaLa = this.isInstalled(mcVersion, loaderVersion);

    /* Le profil deja present etait cru sur parole : y glisser une
       bibliotheque mettait n'importe quel jar sur le classpath, hors du
       dossier mods et de ses controles. On le compare a celui que publie
       Fabric et on le reecrit s'il differe. Hors ligne, on garde le local. */
    report(30, "Telechargement du profil " + label + " " + loaderVersion + "...");
    const base = flavour === "legacy" ? LEGACY_META_BASE : META_BASE;
    let profile;
    try {
      profile = await this._getJson(
        `${base}/versions/loader/${encodeURIComponent(mcVersion)}`
        + `/${encodeURIComponent(loaderVersion)}/profile/json`);
    } catch (e) {
      if (!dejaLa) throw e;
      report(100, "Fabric " + loaderVersion + " deja installe (non reverifie, hors ligne).");
      return { ok: true, profile: name, loaderVersion, alreadyPresent: true };
    }

    if (!profile || typeof profile !== "object" || !profile.id) {
      throw new Error("profil Fabric invalide");
    }

    if (dejaLa) {
      const attendu = JSON.stringify(Object.assign({}, profile, { id: name }));
      let local = null;
      try {
        local = JSON.stringify(JSON.parse(fs.readFileSync(
          path.join(this.versionsDir, name, name + ".json"), "utf8")));
      } catch { /* illisible : on le reecrit */ }
      if (local === attendu) {
        report(100, "Fabric " + loaderVersion + " deja installe.");
        return { ok: true, profile: name, loaderVersion, alreadyPresent: true };
      }
      this.log.warn("Profil Fabric local different de celui publie : reecrit.");
    }

    report(70, "Ecriture du profil...");
    const dir = path.join(this.versionsDir, name);
    fs.mkdirSync(dir, { recursive: true });

    // Le profil renvoye porte deja le bon identifiant ; on le force malgre
    // tout au nom du dossier. Minecraft exige que les deux coincident, et une
    // divergence produirait une erreur de lancement obscure.
    profile.id = name;

    const target = path.join(dir, name + ".json");
    const tmp = target + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(profile, null, 2));
    fs.renameSync(tmp, target);

    report(100, "Fabric " + loaderVersion + " installe.");
    this.log.info("Fabric installe : " + name);

    return {
      ok: true, profile: name, loaderVersion, flavour,
      alreadyPresent: false,
      modsWork: FabricInstaller.modsWorkOn(mcVersion),
    };
  }

  /* ------------------------------------------------------------------ */
  /* Mods                                                                */
  /* ------------------------------------------------------------------ */

  /**
   * Copie le jar des mods EverGreen dans le dossier `mods/`.
   *
   * Le jar doit avoir ete construit au prealable — voir `mods-source/`.
   * Cette methode ne le construit pas : compiler un mod Fabric exige les
   * bibliotheques de Minecraft et un remapping des noms obfusques, ce qui
   * demande Gradle et un acces reseau aux depots Fabric.
   *
   * @param {string} jarPath  chemin du jar construit
   */
  /**
   * Pose le jar de mods, et ce dont il depend.
   *
   * @param {string} jarPath    le jar EverGreen a installer
   * @param {string} [mcVersion] la version visee, qui decide des dependances
   */
  installMods(jarPath, mcVersion) {
    if (!jarPath || !fs.existsSync(jarPath)) {
      return { ok: false, error: "jar introuvable", path: jarPath };
    }

    const modsDir = dossierMods(this.gameDir, mcVersion);
    try {
      assurer(this.gameDir, mcVersion);

      // On retire les versions precedentes avant de copier : laisser deux
      // jars EverGreen cote a cote ferait charger deux fois les memes mods,
      // et Fabric refuserait de demarrer sur le conflit d'identifiant.
      for (const f of fs.readdirSync(modsDir)) {
        /* Nos jars ET les dependances qu'on a posees : une Fabric API d'une
           version precedente laissee a cote de la nouvelle produit deux mods
           du meme identifiant, et le chargeur refuse de demarrer. On ne
           touche qu'a ce qu'on a mis la — les mods du joueur restent. */
        if (/^evergreen-mods.*\.jar$/i.test(f) || /^fabric-api-.*\.jar$/i.test(f)) {
          fs.rmSync(path.join(modsDir, f), { force: true });
        }
      }

      const dest = path.join(modsDir, path.basename(jarPath));
      fs.copyFileSync(jarPath, dest);
      this.log.info("Mods EverGreen installes : " + path.basename(jarPath));

      /* Les dependances, dans la foulee et depuis le meme dossier que notre
         jar. Sans Fabric API, le chargeur refuse notre mod 1.21 et affiche
         un ecran de dependance manquante : le jeu demarre, EverGreen est
         absent, et le message ne parle pas de nous.
         Une dependance absente de l'archive n'interrompt PAS l'installation
         — on la signale et on continue, parce qu'un mod qui manque vaut
         mieux qu'une version qui ne s'installe plus du tout. */
      const deps = FabricInstaller.dependancesPour(mcVersion);
      const source = path.dirname(jarPath);
      for (const nom of deps) {
        const src = path.join(source, nom);
        if (!fs.existsSync(src)) {
          this.log.warn("Dependance absente de l'archive : " + nom);
          continue;
        }
        try {
          fs.copyFileSync(src, path.join(modsDir, nom));
          this.log.info("Dependance installee : " + nom);
        } catch (e) {
          this.log.warn("Dependance non copiee (" + nom + ") : " + (e && e.message));
        }
      }

      return { ok: true, path: dest, dependances: deps.length };

    } catch (e) {
      this.log.error("Copie des mods impossible", e);
      return { ok: false, error: String(e && e.message || e) };
    }
  }

  /** Etat complet, pour l'interface. */
  status(mcVersion) {
    const installed = this.listInstalled();
    const supported = FabricInstaller.supportsFabric(mcVersion);

    const forThisVersion = installed.filter((p) => p.mcVersion === mcVersion);

    let modsJar = null;
    try {
      const modsDir = dossierMods(this.gameDir, mcVersion);
      modsJar = fs.readdirSync(modsDir)
        .find((f) => /^evergreen-mods.*\.jar$/i.test(f)) || null;
    } catch { /* dossier absent */ }

    return {
      mcVersion,
      supportsFabric: supported,
      loaderFlavour: FabricInstaller.loaderFor(mcVersion),
      modsWork: FabricInstaller.modsWorkOn(mcVersion),
      /* La liste, et non plus une version unique : voir MODS_VERSIONS. */
      versionsMods: MODS_VERSIONS,
      minLegacy: MIN_LEGACY,
      minSupported: MIN_SUPPORTED,
      installedProfiles: installed,
      readyForThisVersion: forThisVersion.length > 0,
      modsJarPresent: modsJar,
    };
  }
}

/**
 * Compare deux versions de chargeur, segment numerique par segment numerique.
 *
 * Pourquoi pas localeCompare, qui etait employe jusqu'ici.
 *
 * Parce qu'il compare des CARACTERES. « 0.19.3 » et « 0.9.0 » s'y ordonnent
 * comme deux mots : au deuxieme segment, le caractere « 1 » precede « 9 »,
 * donc 0.19.3 passe AVANT 0.9.0 — et le code qui prenait la derniere entree
 * retenait le chargeur le PLUS ANCIEN en croyant prendre le plus recent.
 *
 * Le defaut est reste invisible parce qu'un seul profil est installe en
 * pratique. Il se serait manifeste au premier joueur en ayant deux, sous la
 * forme la moins reconnaissable qui soit : des mods qui ne se chargent pas,
 * ou un chargeur incompatible avec le jar de mods, sans que rien ne dise que
 * le launcher a simplement choisi le mauvais.
 *
 * Les suffixes non numeriques (« 0.19.3+build.2 ») sont compares en dernier
 * recours comme du texte : ils ne departagent que des versions numeriquement
 * egales, ou l'ordre lexical vaut autant qu'un autre.
 */
function comparerVersionsLoader(a, b) {
  const decouper = (v) => String(v == null ? "" : v).split(/[.+-]/);
  const A = decouper(a);
  const B = decouper(b);

  for (let i = 0; i < Math.max(A.length, B.length); i++) {
    const aPresent = i < A.length;
    const bPresent = i < B.length;

    const na = aPresent ? parseInt(A[i], 10) : NaN;
    const nb = bPresent ? parseInt(B[i], 10) : NaN;
    const aNum = Number.isFinite(na);
    const bNum = Number.isFinite(nb);

    if (aNum && bNum) {
      if (na !== nb) return na < nb ? -1 : 1;
      continue;
    }

    /* Un segment ABSENT ne se traite pas comme un segment vide, et la
       distinction n'est pas cosmetique — elle s'inverse selon ce qu'il y a
       en face :
         0.19  contre 0.19.1  -> l'absent est PLUS PETIT (une version de
                                 moins est anterieure) ;
         1.0   contre 1.0-rc  -> l'absent est PLUS GRAND (la version finale
                                 vient apres sa pre-version).
       Les traiter tous deux comme "" donnait le second cas a l'envers. */
    if (aPresent !== bPresent) {
      const presentEstNumerique = aPresent ? aNum : bNum;
      if (presentEstNumerique) return aPresent ? 1 : -1;   // 0.19.1 > 0.19
      return aPresent ? -1 : 1;                            // 1.0 > 1.0-rc
    }

    /* Numerique contre textuel, tous deux presents : le numerique
       l'emporte (« 1.0.2 » apres « 1.0.rc »). */
    if (aNum !== bNum) return aNum ? 1 : -1;

    if (A[i] !== B[i]) return A[i] < B[i] ? -1 : 1;
  }
  return 0;
}

module.exports = {
  FabricInstaller, MIN_SUPPORTED, MIN_LEGACY, MODS_VERSIONS, MODS_PAR_VERSION,
  comparerVersionsLoader,
};
