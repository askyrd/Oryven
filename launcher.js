/**
 * Oryven Client - Telechargement et lancement reel de Minecraft
 *
 * Verifie le SHA-1 de CHAQUE fichier officiel contre le manifeste Mojang.
 * Cela sert a la fois d'integrite (fichier corrompu) et d'anti-falsification
 * (jar client modifie pour y injecter du code).
 */

const https = require("https");
const fs = require("fs");
const path = require("path");
const { dossierMods } = require("./core/DossierMods");
const os = require("os");
const crypto = require("crypto");
const { spawn, execFile } = require("child_process");
const { URL } = require("url");

const MANIFEST = "https://launchermeta.mojang.com/mc/game/version_manifest.json";
const RESOURCES = "https://resources.download.minecraft.net";

/* Domaines autorises pour tout telechargement. Empeche un manifeste
   detourne de faire pointer le launcher vers un serveur arbitraire. */
/* Hotes de Mojang. Distingues du reste de la liste blanche parce qu'ils
   seuls peuvent servir un fichier sans empreinte : le contenu y est fige et
   publie par l'organisation qui publie aussi les manifestes. Voir
   ensureFile. */
const MOJANG_HOSTS = new Set([
  "launchermeta.mojang.com",
  "piston-meta.mojang.com",
  "piston-data.mojang.com",
  "libraries.minecraft.net",
  "resources.download.minecraft.net",
  "launcher.mojang.com",
]);

/* Depots OFFICIELS de Fabric/LegacyFabric. Distingues de Maven Central pour
   la meme raison qui distingue les hotes Mojang du reste : ce qu'ils servent
   est publie par l'organisation qui publie aussi les profils de version qui
   y renvoient. Un depot public generaliste n'offre pas cette garantie. */
const FABRIC_HOSTS = new Set([
  "maven.fabricmc.net",
  "meta.fabricmc.net",
  "maven.legacyfabric.net",
  "meta.legacyfabric.net",

  /* Ou maven.legacyfabric.net redirige reellement ses artefacts (302) :
     meme domaine racine, meme organisation. Sans cette entree, la
     revalidation d'hote a chaque saut — voulue — refuse la redirection et
     le chargeur ne s'installe pas. */
  "repo.legacyfabric.net",
]);

const ALLOWED_HOSTS = new Set([
  ...MOJANG_HOSTS,
  ...FABRIC_HOSTS,

  /* Maven Central : Fabric y puise certaines dependances communes (ASM,
     notamment). Autorise comme SOURCE, mais jamais sans empreinte — voir
     ensureFile : c'est un depot generaliste, pas un hote de premiere
     partie. */
  "repo1.maven.org",
]);

const runtime = require("./runtime");
const ConfigLog4j = require("./core/ConfigLog4j");

/* Meme garde que pour les runtimes Java (runtime.js) : un chemin issu d'un
   document distant ne doit jamais sortir du dossier auquel il est destine.
   Ce fichier resout des chemins venus de profils de version qui, eux, ne
   sont pas tous verifies par empreinte — un profil de modding installe dans
   versions/ est lu tel quel sur le disque. Sans cette garde, un « ../ » dans
   le champ `path` d'une bibliotheque ecrit n'importe ou sur le disque, avec
   un contenu que le meme profil choisit. */
const { safeJoin } = runtime;

/** safeJoin, mais fatal : un chemin hors racine interrompt la preparation. */
function joinOrThrow(root, name, quoi) {
  const p = safeJoin(root, name);
  if (!p) {
    throw new Error(
      "Chemin refuse dans le profil de version (" + quoi + ") : " + name +
      " — il sort du dossier de destination.");
  }
  return p;
}

/* ------------------------------------------------------------------ */
/* Reseau                                                              */
/* ------------------------------------------------------------------ */

function assertHost(urlStr) {
  const u = new URL(urlStr);
  if (u.protocol !== "https:") throw new Error("URL non securisee refusee : " + urlStr);
  if (!ALLOWED_HOSTS.has(u.hostname)) {
    throw new Error("Domaine non autorise refuse : " + u.hostname);
  }
  return u;
}

/** Au-dela, ce n'est plus un manifeste. Mojang en sert environ 200 Kio. */
const JSON_MAX = 4 * 1024 * 1024;

/** Delai d'inactivite, et echeance globale : voir getJson. */
const JSON_DELAI_MS = 20000;

/* Echeance globale d'un telechargement de fichier (ensureFile). Large : le
   plus gros fichier (jar client, fichier du runtime Java) fait quelques
   dizaines de Mo, meme sur une connexion lente. */
const TELECHARGEMENT_ECHEANCE_MS = 10 * 60 * 1000;

/**
 * Lit un JSON de manifeste, sans jamais rester en suspens.
 *
 * ------------------------------------------------------------------------
 * Ce telechargement est ATTENDU par le lancement
 * ------------------------------------------------------------------------
 *
 * `resolveVersionJson` l'attend pour trouver la version demandee. Et il
 * n'avait AUCUN minuteur : `.on("error", reject)` couvre une connexion
 * refusee, pas une connexion ACCEPTEE qui ne repond jamais. Un portail
 * captif d'hotel ou de campus fait exactement cela — il prend la connexion
 * et se tait. La promesse ne se resolvait alors jamais, et le launcher
 * restait sur « Lancement... » sans fin et sans message.
 *
 * Deux minuteurs, parce qu'ils ne mesurent pas la meme chose :
 * `req.setTimeout` surveille l'inactivite et se rearme a chaque octet recu,
 * donc un hote qui goutte ne le declenche jamais ; l'echeance globale, elle,
 * ne se rearme pas. C'est la meme paire que dans `core/SkinInstaller.js`, et
 * pour la meme raison.
 *
 * Le corps est borne pendant la reception, comme `FabricInstaller` le fait
 * pour le profil Fabric : sans borne, une reponse sans fin remplirait la
 * memoire avant qu'on ait de quoi la refuser.
 */
function getJson(urlStr) {
  return new Promise((resolve, reject) => {
    /* Une seule sortie, pour que l'echeance soit toujours annulee : un
       minuteur oublie tiendrait la boucle d'evenements eveillee. */
    let echeance = null;
    const fini = () => { clearTimeout(echeance); echeance = null; };
    const reussi = (v) => { fini(); resolve(v); };
    const echoue = (e) => { fini(); reject(e); };

    /* Le refus d'hote est une REJECTION, pas une exception synchrone.
     *
     * `assertHost` etait appele avant la promesse : la fonction annonce une
     * promesse et pouvait lever a la place. Le seul appelant l'attend avec
     * `await`, qui traite les deux de la meme facon — c'est pourquoi rien ne
     * s'en plaignait. Maintenant qu'elle est exportee, un appelant en
     * `.then().catch()` recevrait une exception que son `catch` ne verrait
     * pas. Un contrat a une seule forme. */
    try {
      assertHost(urlStr);
    } catch (e) {
      return echoue(e);
    }

    const req = https.get(urlStr, (res) => {
      if (res.statusCode !== 200) {
        res.resume();
        return echoue(new Error("HTTP " + res.statusCode + " sur " + urlStr));
      }
      let d = "";
      res.setEncoding("utf8");
      res.on("data", (c) => {
        d += c;
        if (d.length > JSON_MAX) {
          req.destroy();
          echoue(new Error("Reponse demesuree sur " + urlStr));
        }
      });
      res.on("end", () => {
        try { reussi(JSON.parse(d)); } catch (e) { echoue(e); }
      });
      /* Coupure au milieu du corps : sans « end », on attendait l'echeance. */
      res.on("close", () => {
        if (!res.complete) echoue(new Error("Connexion interrompue : " + urlStr));
      });
    });

    req.on("error", echoue);
    req.setTimeout(JSON_DELAI_MS,
      () => req.destroy(new Error("Delai depasse : " + urlStr)));
    echeance = setTimeout(
      () => req.destroy(new Error("Delai global depasse : " + urlStr)),
      JSON_DELAI_MS);
  });
}

/* Empreinte publiee A COTE de l'artefact par le depot lui-meme.
 *
 * Tout depot Maven sert un fichier <artefact>.sha1 aux cotes de l'artefact.
 * Les manifestes Fabric, eux, n'declarent pas toujours l'empreinte de leurs
 * bibliotheques — le profil LegacyFabric 1.8.9 omet celle d'ASM, ce qui
 * faisait refuser le telechargement et empechait purement et simplement de
 * lancer le jeu avec le chargeur de mods.
 *
 * Ce que cela apporte, et ce que cela n'apporte pas : l'empreinte venant du
 * meme hote que l'artefact, elle ne prouve rien contre un depot hostile —
 * qui servirait les deux. Elle lie en revanche l'artefact recu a ce que le
 * depot declare servir sous cette coordonnee, et ecarte la corruption en
 * transit. C'est pour cela qu'elle ne suffit pas seule : voir la regle
 * d'hote dans ensureFile.
 *
 * Renvoie null a la moindre anomalie — reseau, format, statut : l'absence
 * d'empreinte se traite en amont, elle ne doit jamais valoir acceptation. */
const empreintesPubliees = new Map();
const depotsInjoignables = new Map();   // hote -> instant de l'echec
async function sha1Publiee(urlStr) {
  try {
    /* Meme suivi de redirection que le telechargement, et pour la meme
       raison : les depots Fabric repondent 302 sur certains artefacts, donc
       aussi sur leurs .sha1. Sans cela, l'empreinte serait silencieusement
       perdue — et c'est precisement le cas ou l'on VEUT verifier. Chaque
       saut repasse par assertHost. */
    const texte = await new Promise((resolveP, rejectP) => {
      const MAX_SAUTS = 5;

      /* Toute sortie REJETTE ou RESOUT explicitement. Un simple
         req.destroy() sans erreur (reponse trop longue) ne garantissait
         aucun evenement : la promesse restait en suspens, et le
         telechargement qui l'attendait avec elle. */
      let reqCourante = null;
      const echeance = setTimeout(() => {
        if (reqCourante) reqCourante.destroy();
        rejectP(new Error("Delai global depasse"));
      }, 30000);
      const resolve = (v) => { clearTimeout(echeance); resolveP(v); };
      const reject = (e) => { clearTimeout(echeance); rejectP(e); };

      const demander = (cible, sauts) => {
        try { assertHost(cible); } catch (e) { return reject(e); }

        const req = https.get(cible, (res) => {
          const code = res.statusCode;

          if (code >= 300 && code < 400 && res.headers.location) {
            res.resume();
            if (sauts >= MAX_SAUTS) return reject(new Error("Trop de redirections"));
            return demander(new URL(res.headers.location, cible).toString(), sauts + 1);
          }

          if (code !== 200) { res.resume(); return reject(new Error("HTTP " + code)); }

          let d = "";
          res.setEncoding("utf8");
          res.on("data", (c) => {
            d += c;
            if (d.length > 200) {
              reject(new Error("Empreinte publiee demesuree"));
              req.destroy();
            }
          });
          res.on("end", () => resolve(d));
          res.on("aborted", () => reject(new Error("Connexion interrompue")));
          res.on("error", reject);
          res.on("close", () => { if (!res.complete) reject(new Error("Connexion interrompue")); });
        });
        reqCourante = req;

        req.on("error", reject);
        req.setTimeout(15000, () => req.destroy(new Error("Delai depasse")));
      };

      demander(urlStr + ".sha1", 0);
    });

    // Le fichier contient l'empreinte, parfois suivie du nom de l'artefact.
    const m = String(texte).trim().match(/^([0-9a-f]{40})\b/i);
    return m ? m[1].toLowerCase() : null;
  } catch {
    return null;
  }
}

function sha1File(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash("sha1");
    const s = fs.createReadStream(file);
    s.on("data", (c) => h.update(c));
    s.on("end", () => resolve(h.digest("hex")));
    s.on("error", reject);
  });
}

/* Telechargements en cours, par fichier de destination.
 *
 * L'index des ressources contient des objets de meme empreinte sous des noms
 * differents (sons et textes identiques) : ils ont donc le MEME fichier de
 * destination. Telecharges en parallele, deux flux ecrivaient le meme
 * « .part », et le second renommage echouait (ENOENT) ou laissait un fichier
 * melange — a la premiere installation d'une version, le lancement echouait.
 * Un deuxieme appel pour une destination deja en cours attend le premier. */
const telechargementsEnCours = new Map();

/** Prevenu quand un fichier local ne correspond plus a son empreinte (etape « detecte »), puis quand on le retelecharge. */
let surIntegrite = null;
function surFichierCorrompu(f) { surIntegrite = typeof f === "function" ? f : null; }
function signalerIntegrite(etape, fichier) {
  try { if (surIntegrite) surIntegrite(etape, path.basename(String(fichier))); } catch { /* un message rate ne bloque pas la reparation */ }
}

/** Telecharge si absent ou si le SHA-1 ne correspond pas. */
function ensureFile(urlStr, dest, expectedSha1, expectedSize) {
  const cle = path.resolve(dest).toLowerCase();
  const enCours = telechargementsEnCours.get(cle);
  if (enCours) return enCours;
  const p = ensureFileSeul(urlStr, dest, expectedSha1, expectedSize)
    .finally(() => telechargementsEnCours.delete(cle));
  telechargementsEnCours.set(cle, p);
  return p;
}

async function ensureFileSeul(urlStr, dest, expectedSha1, expectedSize) {
  if (fs.existsSync(dest)) {
    try {
      const st = fs.statSync(dest);
      if (expectedSize && st.size !== expectedSize) {
        // taille incorrecte -> retelechargement
        signalerIntegrite("detecte", dest);
      } else {
        /* Bibliotheque deja presente sans empreinte au profil (Fabric, ASM) :
           on la compare a celle que publie le depot. Sinon, remplacer
           sponge-mixin ou fabric-loader dans libraries/ par une copie
           trafiquee passait sans un mot. Hors ligne, on garde le fichier. */
        let attendue = expectedSha1;
        if (!attendue) {
          try {
            const hote = new URL(urlStr).hostname;
            if (!MOJANG_HOSTS.has(hote) && !(Date.now() - (depotsInjoignables.get(hote) || 0) < 300000)) {
              attendue = empreintesPubliees.get(urlStr) || await sha1Publiee(urlStr);
              if (attendue) empreintesPubliees.set(urlStr, attendue);
              /* Un depot muet est laisse cinq minutes : hors ligne, on ne
                 fait pas attendre chaque bibliotheque. */
              else depotsInjoignables.set(hote, Date.now());
            }
          } catch { /* adresse illisible : verification impossible */ }
        }
        if (!attendue) return { downloaded: false, verified: false };
        const got = await sha1File(dest);
        if (got === attendue) return { downloaded: false, verified: true };
        expectedSha1 = expectedSha1 || attendue;
        signalerIntegrite("detecte", dest);
      }
    } catch { /* on retelecharge */ }
  }

  if (fs.existsSync(dest)) signalerIntegrite("retelechargement", dest);
  const u = assertHost(urlStr);

  /* Empreinte exigee hors de chez Mojang.
   *
   * Un fichier telecharge sans empreinte n'a pour garantie que TLS et la
   * liste blanche d'hotes. Cela suffit pour les serveurs de Mojang, dont
   * le contenu est fige et publie par la meme organisation que les
   * manifestes : l'ancrage de confiance y est la connexion elle-meme.
   *
   * Cela ne suffit pas pour un depot public. Maven Central figure dans la
   * liste blanche parce que Fabric y puise ASM ; mais Maven Central heberge
   * tout ce que le monde y publie, et une coordonnee qui pointerait
   * ailleurs y serait servie en https tout aussi valablement. Sur ces
   * hotes, l'empreinte n'est plus un confort de detection de corruption :
   * c'est la seule chose qui dit QUEL fichier on accepte.
   *
   * Une premiere version de cette regle refusait tout artefact sans sha1
   * declare AU MANIFESTE, en supposant que les profils Fabric en declarent
   * toujours un. Cette supposition est fausse : le profil LegacyFabric
   * 1.8.9 omet celui d'ASM, et la regle empechait donc purement et
   * simplement d'installer le chargeur de mods. On demande alors au depot
   * l'empreinte qu'il publie a cote de l'artefact (tout depot Maven sert un
   * fichier <artefact>.sha1).
   *
   * Ce que cette empreinte apporte, et ce qu'elle n'apporte pas : venant du
   * meme hote que l'artefact, elle ne prouve rien face a un depot hostile —
   * qui servirait les deux de facon coherente. Elle lie l'artefact recu a ce
   * que le depot declare servir sous cette coordonnee, et ecarte la
   * corruption en transit. C'est pourquoi elle ne remplace pas la regle
   * d'hote ci-dessous, elle la complete. */
  if (!expectedSha1 && !MOJANG_HOSTS.has(u.hostname)) {
    expectedSha1 = await sha1Publiee(urlStr);
  }

  /* Sans empreinte d'aucune sorte, seul un hote de PREMIERE PARTIE passe.
   *
   * Mojang et les depots officiels de Fabric partagent le meme ancrage de
   * confiance : le contenu y est publie par l'organisation qui publie aussi
   * les manifestes qui y renvoient. La connexion elle-meme fait foi.
   *
   * Maven Central, lui, reste soumis a l'empreinte, et c'est toute la
   * difference : il heberge ce que le monde entier y publie, donc une
   * coordonnee detournee y serait servie en https tout aussi valablement.
   * L'empreinte y est la seule chose qui dise QUEL fichier on accepte. */
  if (!expectedSha1 && !MOJANG_HOSTS.has(u.hostname) && !FABRIC_HOSTS.has(u.hostname)) {
    throw new Error(
      "Telechargement refuse : " + path.basename(dest) + " est servi par "
      + u.hostname + " sans empreinte SHA-1, ni dans le manifeste ni publiee "
      + "par le depot. Hors des serveurs de premiere partie, une empreinte "
      + "est exigee.");
  }

  fs.mkdirSync(path.dirname(dest), { recursive: true });

  await new Promise((resolve, reject) => {
    const tmp = dest + ".part";
    const out = fs.createWriteStream(tmp);

    /* Une seule issue. Sans echeance globale ni ecoute de la reponse, une
       connexion fermee proprement au milieu du corps laissait `out` sans
       « finish » : la promesse ne se reglait jamais et le lancement restait
       fige. req.setTimeout ne suffit pas, il se rearme a chaque octet. */
    let regle = false;
    let reqCourante = null;
    const echeance = setTimeout(
      () => echouer(new Error("Delai global depasse : " + urlStr)),
      TELECHARGEMENT_ECHEANCE_MS);

    const echouer = (e) => {
      if (regle) return;
      regle = true;
      clearTimeout(echeance);
      if (reqCourante) reqCourante.destroy();
      const nettoyer = () => { try { fs.unlinkSync(tmp); } catch { /* deja absent */ } };
      out.destroy();
      if (out.closed) nettoyer(); else out.once("close", nettoyer);
      reject(e);
    };
    out.on("error", echouer);

    /* Les redirections doivent etre suivies, mais jamais a l'aveugle.
     *
     * maven.legacyfabric.net repond 302 sur ses artefacts (intermediary,
     * notamment) : refuser tout ce qui n'est pas 200 rendait le chargeur de
     * mods impossible a installer, sans que rien n'indique qu'il s'agissait
     * d'une simple redirection.
     *
     * Chaque saut repasse par assertHost : une redirection est un choix fait
     * par le serveur distant, et sans ce controle elle offrirait exactement
     * le contournement que la liste blanche existe pour fermer — il
     * suffirait de rediriger vers l'hote de son choix. Le nombre de sauts
     * est borne pour ne pas tourner en boucle. */
    const MAX_SAUTS = 5;

    const demander = (cible, sauts) => {
      /* Appelee pour son effet de bord : elle leve si l'hote ou le schema
         sortent de la liste blanche. Sa valeur de retour ne sert a rien
         ici — c'est le refus qui compte. */
      try {
        assertHost(cible);
      } catch (e) {
        return echouer(e);
      }

      if (regle) return;
      const req = https.get(cible, (res) => {
        const code = res.statusCode;

        if (code >= 300 && code < 400 && res.headers.location) {
          res.resume();
          if (sauts >= MAX_SAUTS) {
            return echouer(new Error("Trop de redirections pour " + urlStr));
          }
          // Une Location relative se resout contre l'URL courante.
          return demander(new URL(res.headers.location, cible).toString(), sauts + 1);
        }

        if (code !== 200) {
          res.resume();
          return echouer(new Error("HTTP " + code + " sur " + cible));
        }

        /* Coupure en cours de corps : sans ces ecoutes, rien ne la signale. */
        const coupure = () => echouer(new Error("Connexion interrompue : " + cible));
        res.on("aborted", coupure);
        res.on("error", coupure);
        res.on("close", () => { if (!res.complete) coupure(); });

        res.pipe(out);
        out.on("finish", () => {
          if (regle) return;
          regle = true;
          clearTimeout(echeance);
          out.close(() => { try { fs.renameSync(tmp, dest); resolve(); } catch (e) { reject(e); } });
        });
      });
      reqCourante = req;

      req.on("error", echouer);
      req.setTimeout(60000, () => req.destroy(new Error("Delai depasse : " + cible)));
    };

    demander(urlStr, 0);
  });

  if (expectedSha1) {
    const got = await sha1File(dest);
    if (got !== expectedSha1) {
      fs.unlinkSync(dest);
      throw new Error("Empreinte SHA-1 invalide pour " + path.basename(dest) + " (fichier corrompu ou altere).");
    }
  }
  return { downloaded: true, verified: !!expectedSha1 };
}

/* ------------------------------------------------------------------ */
/* Regles de plateforme                                                */
/* ------------------------------------------------------------------ */

function osName() {
  if (process.platform === "win32") return "windows";
  if (process.platform === "darwin") return "osx";
  return "linux";
}

function osArch() {
  return process.arch === "x64" ? "x64" : (process.arch === "ia32" ? "x86" : process.arch);
}

function rulesAllow(rules) {
  if (!rules || rules.length === 0) return true;
  let allowed = false;
  for (const r of rules) {
    let match = true;
    if (r.os) {
      if (r.os.name && r.os.name !== osName()) match = false;
      if (r.os.arch && r.os.arch !== osArch()) match = false;
      /* Expression venue du profil, donc du reseau : une expression
         invalide levait au milieu de la preparation avec un message
         incomprehensible. Illisible, la regle ne correspond pas. */
      if (r.os.version) {
        try {
          if (!new RegExp(String(r.os.version).slice(0, 200)).test(os.release())) match = false;
        } catch { match = false; }
      }
    }
    if (r.features) match = false; // demo / resolution personnalisee : non gere
    if (match) allowed = (r.action === "allow");
  }
  return allowed;
}

/**
 * Convertit une coordonnee Maven en chemin de depot.
 *
 *   net.fabricmc:fabric-loader:0.16.9
 *     -> net/fabricmc/fabric-loader/0.16.9/fabric-loader-0.16.9.jar
 *
 * Le quatrieme champ, optionnel, est un classifieur :
 *   org.ow2.asm:asm:9.6:sources -> .../asm-9.6-sources.jar
 * Une extension peut suivre l'artefact apres « @ » (rare, mais Fabric s'en
 * sert pour des .json).
 *
 * @returns {string|null} chemin relatif, ou null si la coordonnee est illisible
 */
function mavenPath(name) {
  if (typeof name !== "string") return null;

  const [coords, ext = "jar"] = name.split("@");
  const parts = coords.split(":");
  if (parts.length < 3) return null;

  const [group, artifact, version, classifier] = parts;
  if (!group || !artifact || !version) return null;

  /* Les segments composent un chemin de fichier : un « .. » ou un separateur
     y ouvrirait une traversee. joinOrThrow rattraperait le cas, mais autant
     refuser une coordonnee qui n'en est pas une. */
  const propre = (s) => /^[A-Za-z0-9._+-]+$/.test(s) && !s.includes("..");
  if (![group, artifact, version].every(propre)) return null;
  if (classifier !== undefined && !propre(classifier)) return null;
  if (!propre(ext)) return null;

  const fichier = artifact + "-" + version
                + (classifier ? "-" + classifier : "") + "." + ext;
  return group.replace(/\./g, "/") + "/" + artifact + "/" + version + "/" + fichier;
}

/* Architectures 32 bits de Node. ${arch} vaut la largeur du processus Java
   (sun.arch.data.model) : « 64 » pour x64 comme pour arm64. Tester
   seulement x64 choisissait les natives 32 bits sur un ARM 64 bits. */
const ARCH_32 = new Set(["ia32", "arm", "mips", "mipsel", "ppc", "s390", "x32"]);

function nativeClassifier(lib) {
  if (!lib.natives) return null;
  const key = lib.natives[osName()];
  if (!key) return null;
  return key.replace("${arch}", ARCH_32.has(process.arch) ? "32" : "64");
}

/* ------------------------------------------------------------------ */
/* Detection de Java                                                   */
/* ------------------------------------------------------------------ */

/**
 * Lit la version majeure d'un Java.
 *
 * Subtilite Windows : javaw.exe est la variante sans console, celle qu'il faut
 * utiliser pour lancer le jeu sous peine d'afficher une fenetre de terminal
 * derriere Minecraft. Mais justement parce qu'elle n'a pas de console,
 * « javaw -version » n'ecrit rien : la detection echouerait en silence.
 * On interroge donc java.exe, son voisin de dossier, tout en renvoyant le
 * chemin de javaw.exe pour le lancement.
 */
function probeJava(bin) {
  let probeBin = bin;

  if (process.platform === "win32" && /javaw\.exe$/i.test(bin)) {
    const sibling = path.join(path.dirname(bin), "java.exe");
    if (fs.existsSync(sibling)) probeBin = sibling;
  }

  return new Promise((resolve) => {
    execFile(probeBin, ["-version"], { timeout: 8000 }, (err, stdout, stderr) => {
      if (err) return resolve(null);
      const out = (stderr || "") + (stdout || "");
      const m = out.match(/version "?(\d+)(?:\.(\d+))?/);
      if (!m) return resolve(null);   // version illisible : candidat ecarte
      let major = parseInt(m[1], 10);
      if (major === 1 && m[2]) major = parseInt(m[2], 10); // "1.8.0" -> 8
      resolve({ bin, major });        // on renvoie bien le binaire demande
    });
  });
}

/* Emplacements ou les JDK s'installent sous Windows.
 *
 * Regroupes ici plutot qu'en dur au milieu de findJava : un test qui doit
 * simuler une machine sans le moindre Java ne peut rien faire tant que la
 * liste est enfermee dans la fonction. Les chemins etant absolus, aucune
 * variable d'environnement ne permet de les neutraliser de l'exterieur —
 * les scenarios « aucun Java installe » passaient donc sur une machine nue
 * et echouaient sur une machine de developpement, pour une raison sans
 * rapport avec le code teste. */
const WINDOWS_JAVA_ROOTS = [
  "C:\\Program Files\\Java",
  "C:\\Program Files\\Eclipse Adoptium",
  "C:\\Program Files\\Microsoft\\jdk",
  path.join(os.homedir(), "AppData", "Local", "Programs", "Eclipse Adoptium"),
];

/**
 * Resout un nom d'executable contre le PATH, et seulement le PATH.
 *
 * Sous Windows, transmettre un nom nu ("javaw.exe") a CreateProcess (ce que
 * fait execFile sans chemin explicite) consulte le repertoire courant du
 * launcher AVANT le PATH — un javaw.exe depose la, par exemple par un
 * installateur de jeu tiers ou par un mod malveillant dans le dossier de
 * jeu, serait execute a la place du vrai Java. Resoudre nous-memes contre
 * le PATH, puis ne transmettre que le chemin absolu obtenu, ferme cette
 * possibilite : un chemin absolu n'est jamais reinterprete par rapport au
 * repertoire courant.
 *
 * @returns {string|null} chemin absolu, ou null si introuvable sur le PATH
 */
function resolveOnPath(name) {
  const pathEnv = process.env.PATH || process.env.Path || "";
  for (const dir of pathEnv.split(path.delimiter)) {
    if (!dir) continue;
    const candidate = path.join(dir, name);
    try {
      if (fs.statSync(candidate).isFile()) return candidate;
    } catch { /* absent de ce dossier, on continue */ }
  }
  return null;
}

async function findJava(preferred) {
  const candidates = [];
  if (preferred) candidates.push(preferred);
  if (process.env.JAVA_HOME) {
    candidates.push(path.join(process.env.JAVA_HOME, "bin", process.platform === "win32" ? "javaw.exe" : "java"));
  }
  const surLePath = resolveOnPath(process.platform === "win32" ? "javaw.exe" : "java");
  if (surLePath) candidates.push(surLePath);
  if (process.platform === "win32") {
    // Meme raisonnement pour java.exe (sans le w) : certaines installations
    // ne fournissent que celui-ci.
    const javaExeSurLePath = resolveOnPath("java.exe");
    if (javaExeSurLePath) candidates.push(javaExeSurLePath);
  }

  if (process.platform === "win32") {
    for (const root of WINDOWS_JAVA_ROOTS) {
      try {
        for (const d of fs.readdirSync(root)) {
          candidates.push(path.join(root, d, "bin", "javaw.exe"));
        }
      } catch { /* dossier absent */ }
    }
  }

  const found = [];
  for (const c of candidates) {
    const r = await probeJava(c);
    if (r) found.push(r);
  }
  if (!found.length) return null;
  found.sort((a, b) => b.major - a.major);
  return found;
}

function requiredJava(versionJson) {
  const comp = versionJson.javaVersion && versionJson.javaVersion.majorVersion;
  return comp || 8;
}

/**
 * Choisit le Java a utiliser, en installant celui de Mojang si necessaire.
 *
 * Ordre de priorite :
 *   1. le chemin renseigne a la main dans les options — la consigne du
 *      joueur passe avant tout ;
 *   2. le runtime deja gere par le launcher pour ce composant ;
 *   3. un Java du systeme dont la version majeure correspond exactement —
 *      inutile de telecharger 180 Mo si le bon Java est deja la ;
 *   4. a defaut, telechargement du runtime officiel Mojang.
 *
 * La correspondance exacte du point 3 est voulue. Accepter « au moins la
 * version demandee » parait pratique, mais lancer une 1.16 sous Java 21
 * echoue, alors que le composant declare par la version, lui, est toujours
 * le bon.
 */
async function resolveJava(opts, vj, onProgress) {
  const { javaPath, dataDir, autoJava = true } = opts;
  const need = requiredJava(vj);
  const component = (vj.javaVersion && vj.javaVersion.component) || null;

  /* 1. Chemin manuel */
  if (javaPath) {
    const probed = await probeJava(javaPath);
    if (!probed) {
      throw new Error(
        "Le chemin Java indique dans les options ne fonctionne pas : " + javaPath +
        ". Corrige-le ou laisse le champ vide pour l'installation automatique."
      );
    }
    return { bin: probed.bin, major: probed.major, source: "manuel" };
  }

  /* 2. Runtime deja gere */
  if (component && dataDir) {
    const have = runtime.installedRuntime(dataDir, component);
    if (have) {
      const probed = await probeJava(have.bin);
      if (probed) return { bin: probed.bin, major: probed.major, source: "gere", version: have.version };
    }
  }

  /* 3. Java du systeme a la bonne version majeure */
  const javas = await findJava(null);
  if (javas && javas.length) {
    const exact = javas.find((j) => j.major === need);
    if (exact) return { bin: exact.bin, major: exact.major, source: "systeme" };
  }

  /* 4. Installation automatique */
  if (component && dataDir && autoJava) {
    const inst = await runtime.ensureRuntime(
      { getJson, ensureFile }, dataDir, component, onProgress
    );
    const probed = await probeJava(inst.bin);
    if (!probed) {
      throw new Error("Le runtime Java telecharge ne demarre pas. Signale ce probleme.");
    }
    return { bin: probed.bin, major: probed.major, source: "gere", version: inst.version };
  }

  /* Dernier recours : un Java du systeme, meme imparfait, avec un message
     explicite si sa version ne convient pas. */
  if (javas && javas.length) {
    const best = javas[0];
    if (best.major >= need) {
      return { bin: best.bin, major: best.major, source: "systeme" };
    }
    throw new Error(
      "Cette version requiert Java " + need + ", or seul Java " + best.major +
      " a ete trouve sur cette machine."
    );
  }

  throw new Error(
    "Java introuvable et installation automatique impossible. " +
    "Installe un JDK (Adoptium/Temurin) puis renseigne son chemin dans les options."
  );
}

/* ------------------------------------------------------------------ */
/* Anti-falsification                                                  */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------------
 * Masquage des jetons dans les journaux du jeu
 * ------------------------------------------------------------------------
 *
 * Les journaux du jeu sont relayes tels quels vers l'ecran Journal. Or
 * Minecraft, ses mods et ses bibliotheques y ecrivent parfois le jeton de
 * session — notamment lors d'une erreur d'authentification, ou la requete
 * complete est parfois recopiee.
 *
 * Ce jeton donne acces au compte. L'ecran Journal etant precisement ce
 * qu'un joueur copie pour demander de l'aide sur un forum, le masquer n'est
 * pas theorique.
 *
 * Au niveau du module, et exporte, pour une raison : un masquage de secrets
 * qu'aucun test ne peut atteindre ne se verifie qu'en lisant le code — et
 * une regle qui ne mord plus (une expression trop stricte, un ordre de
 * remplacement inverse) ne se voit alors nulle part.
 */
function masquerJetons(ligne) {
  let s = String(ligne);

  /* Le jeton passe en argument de lancement d'abord : cette regle consomme
     la valeur entiere. La traiter apres les autres laissait un fragment
     orphelin, la premiere regle ayant deja remplace une partie de la
     valeur par un marqueur que la seconde ne reconnaissait plus. */
  s = s.replace(/(--accessToken\s+)\S+/gi, "$1[masque]");

  // Jetons JWT (trois segments base64url separes par des points), forme
  // utilisee par les jetons Minecraft et Microsoft.
  s = s.replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
                "[jeton masque]");

  /* Valeur suivant un mot-cle explicite, quelle que soit la ponctuation.
   *
   * Le guillemet FERMANT du mot-cle a ete ajoute apres coup, et il fallait
   * un test pour s'en apercevoir : la forme la plus courante dans un
   * journal reel est un corps JSON recopie tel quel —
   * {"access_token":"..."} — ou le mot-cle est suivi d'un guillemet AVANT
   * les deux-points. L'expression n'admettait qu'un guillemet apres, donc
   * elle ne mordait pas sur le cas le plus frequent, tout en mordant
   * parfaitement sur « access_token: ... » que personne n'ecrit. */
  s = s.replace(/\b(accessToken|access_token|refresh_token|bearer)\b["']?\s*[:=]?\s*["']?([A-Za-z0-9._-]{16,})/gi,
                "$1 [masque]");

  /* Jeton de presence (voir /v1/presence-token du relais). Il ne donne que
     l'annonce d'un badge, mais il vit douze heures et identifie son
     porteur : il n'a rien a faire dans un journal recopie sur un forum. */
  s = s.replace(/\bpt1\.[A-Za-z0-9_-]{8,}\.[0-9a-f]{64}\b/g, "[jeton de presence masque]");

  return s;
}

/* Le masquage se fait par LIGNE, pas par morceau recu.
 *
 * stdout arrive en morceaux dont les frontieres sont arbitraires : rien ne
 * garantit qu'un jeton tombe entier dans l'un d'eux. Coupe en deux entre
 * deux evenements « data », il ne correspondait a aucune expression et
 * passait donc EN CLAIR — le masquage tenait sur les jetons courts et
 * lachait justement sur les longs, qui sont les vrais.
 *
 * On accumule donc jusqu'au saut de ligne, on masque des lignes entieres,
 * et on vide le reste a la fermeture du flux pour ne pas perdre la derniere
 * ligne d'un plantage, souvent la seule interessante.
 */
function relaisParLignes(onLog) {
  const emettre = (t) => { if (onLog) onLog(masquerJetons(t).trimEnd()); };

  return function brancher(flux) {
    let reste = "";
    flux.on("data", (d) => {
      reste += d;
      let i;
      while ((i = reste.indexOf("\n")) !== -1) {
        emettre(reste.slice(0, i));
        reste = reste.slice(i + 1);
      }
      /* Une ligne demesuree (une trace de pile sur une seule ligne, un
         journal binaire) ne doit pas faire croitre ce tampon sans fin. On
         la rend telle quelle, masquee, et on repart de zero. */
      if (reste.length > 65536) { emettre(reste); reste = ""; }
    });
    flux.on("end", () => { if (reste) { emettre(reste); reste = ""; } });
  };
}

/* ------------------------------------------------------------------------
 * Variables d'environnement qui injectent du code dans la JVM
 * ------------------------------------------------------------------------
 *
 * Le filtre d'arguments ci-dessous ne protege que la LIGNE DE COMMANDE. La
 * JVM, elle, lit aussi son environnement — et ce qu'elle y trouve, elle
 * l'ajoute a ses options sans que rien n'apparaisse dans nos arguments.
 *
 * Verifie contre un vrai JDK 21, avec un agent Java qui imprime une ligne au
 * demarrage. Les TROIS ont injecte l'agent :
 *
 *     JAVA_TOOL_OPTIONS="-javaagent:cheat.jar"   -> AGENT EXECUTE
 *     _JAVA_OPTIONS="-javaagent:cheat.jar"       -> AGENT EXECUTE
 *     JDK_JAVA_OPTIONS="-javaagent:cheat.jar"    -> AGENT EXECUTE
 *
 * Le processus enfant heritait de tout l'environnement du launcher : poser
 * l'une de ces variables — une ligne dans les variables systeme de Windows,
 * aucun droit particulier requis — suffisait donc a charger n'importe quel
 * agent dans Minecraft. Tout le travail du filtre d'arguments (@fichier,
 * -XX:VMOptionsFile, -Djava.class.path, corriges precedemment) etait
 * contournable par ce chemin, sans meme le connaitre.
 *
 * S'y ajoutent les deux voies d'injection NATIVE du systeme, qui chargent
 * une bibliotheque avant le programme lui-meme :
 *
 *     LD_PRELOAD             (Linux)
 *     DYLD_INSERT_LIBRARIES  (macOS)
 *
 * CLASSPATH est retiree aussi : la JVM s'en sert quand aucun -cp n'est
 * donne. Nous en donnons toujours un, donc c'est une precaution et non un
 * correctif — mais elle ne coute rien et referme le cas ou un futur chemin
 * de lancement l'oublierait.
 */
const ENV_INJECTION = [
  "JAVA_TOOL_OPTIONS",
  "_JAVA_OPTIONS",
  "JDK_JAVA_OPTIONS",
  "JAVA_OPTIONS",
  "CLASSPATH",
  "LD_PRELOAD",
  "LD_AUDIT",
  "LD_LIBRARY_PATH",
  "DYLD_INSERT_LIBRARIES",
  "DYLD_LIBRARY_PATH",
];

/**
 * Environnement du jeu, debarrasse de ce qui peut y injecter du code.
 *
 * On COPIE puis on retire, plutot que de construire un environnement
 * minimal : Minecraft et les pilotes graphiques ont besoin de dizaines de
 * variables (PATH, HOME, APPDATA, DISPLAY, XDG_*...) dont la liste exacte
 * depend de la machine. Un environnement blanc casserait le lancement chez
 * quelqu'un pour une raison introuvable.
 *
 * @returns {{env: object, retirees: string[]}}
 */
function envAssaini(source) {
  const env = Object.assign({}, source);
  const retirees = [];

  for (const cle of Object.keys(env)) {
    /* Comparaison insensible a la casse : Windows traite les noms de
       variables sans distinction de casse, donc « Java_Tool_Options »
       fonctionne aussi bien que la forme en capitales. */
    if (ENV_INJECTION.some((k) => k.toLowerCase() === cle.toLowerCase())) {
      retirees.push(cle);
      delete env[cle];
    }
  }
  return { env, retirees };
}

/* ------------------------------------------------------------------------
 * Motifs interdits partout, quelle qu'en soit la provenance
 * ------------------------------------------------------------------------
 *
 * Ni les options de l'utilisateur (cfg.extraJvm) ni les arguments du profil
 * de version n'ont jamais de raison legitime de contenir ceci. Le profil est
 * lu localement sans verification d'empreinte des qu'il existe deja sur le
 * disque (resolveVersionJson) : il n'est donc pas plus digne de confiance
 * que ce que l'utilisateur tape.
 */
const FORBIDDEN_JVM_COMMUN = [
  /^-javaagent:/i,
  /^-agentlib:/i,
  /^-agentpath:/i,
  /^-XX:\+?(Unlock)?(Diagnostic|Experimental)/i,
  /^-Xbootclasspath/i,
  /^-Djava\.security\.manager/i,
  /^-Djdk\.attach\.allowAttachSelf/i,

  /* --patch-module remplace des classes du JDK lui-meme. Il contourne donc
     toutes les protections ci-dessus : interdire -javaagent ne sert a rien
     si l'on peut reecrire java.base. --add-opens et --add-exports ouvrent
     les modules internes au meme effet, et -Xshare:off avec une archive
     fournie permet de precharger des classes arbitraires. */
  /^--patch-module/i,
  /^--add-opens/i,
  /^--add-exports/i,
  /^--add-reads/i,
  /^--upgrade-module-path/i,
  /^-XX:SharedArchiveFile/i,
  /^-XX:Flight/i,               // enregistreur de vol : instrumentation
  /^-Xrun/i,                    // ancienne forme de -agentlib
  /^-XX:\+?TraceClassLoading/i,

  /* ----------------------------------------------------------------------
   * Les trois contournements qui rendaient toute la liste ci-dessus inutile
   * ----------------------------------------------------------------------
   *
   * Verifies contre un vrai JDK 21, pas deduits de la documentation.
   *
   *   @fichier            — la JVM remplace l'argument par le CONTENU du
   *                         fichier, decoupe en arguments. Un fichier
   *                         contenant « -javaagent:... » injecte donc
   *                         l'agent sans qu'aucun motif ci-dessus ne voie
   *                         passer la moindre chaine suspecte. Mesure :
   *                         l'agent s'execute.
   *
   *   -XX:VMOptionsFile=  — meme mecanisme, autre orthographe. Mesure :
   *                         l'agent s'execute.
   *
   *   -Djava.class.path=  — cette propriete N'EST PAS decorative : place
   *                         apres le -cp du launcher, elle le REMPLACE.
   *                         Mesure : la classe principale legitime devient
   *                         introuvable, donc le chemin de classes servi a
   *                         la JVM est bien celui de l'attaquant. La regle
   *                         « seul le classpath calcule par le launcher est
   *                         accepte » etait donc contournable par une
   *                         simple propriete systeme.
   *
   * Aucun profil legitime (Mojang, Fabric, LegacyFabric) n'emploie l'un des
   * trois : ils sont interdits des deux cotes, sans exception de valeur. */
  /^@/,
  /^-XX:VMOptionsFile/i,
  /^-Djava\.class\.path/i,
  /^-Dsun\.boot\.class\.path/i,

  /* Revue de securite du 06/12/2026 : la liste ci-dessus oubliait les
     options qui EXECUTENT une commande ou chargent du code sans passer par
     un agent.
       -XX:OnOutOfMemoryError= / -XX:OnError=  la JVM lance la commande
                         donnee ; un -Xmx minuscule garantit le declencheur.
       -Dfabric.addMods= et voisines  Fabric charge un jar pris hors du
                         dossier mods, donc hors de scanModsFolder.
       -Dorg.lwjgl.librarypath=  LWJGL y charge ses bibliotheques natives :
                         meme effet que detourner java.library.path.
       -Dlog4j.configurationFile=  une configuration log4j fournie par
                         l'attaquant (le launcher n'en pose aucune).
     Aucun profil Mojang, Fabric ou LegacyFabric ne les emploie. */
  /^-XX:On(Error|OutOfMemoryError)/i,
  /^-Dfabric\.(addMods|classPathGroups|remapClasspathFile|gameJarPath)/i,
  /^-Dorg\.lwjgl\.(librarypath|system\.SharedLibraryExtractPath)/i,
  /^-Dlog4j2?\.configurationFile/i,
];

/* Cote UTILISATEUR, une liste noire ne suffit pas : chaque option HotSpot
   oubliee est une porte. Ce que le joueur peut ajouter se limite donc a des
   formes sans chemin ni commande possibles :
     -XX:+Option / -XX:-Option        un interrupteur ;
     -XX:Option=123[k|m|g|%]          une valeur NUMERIQUE ;
     -Dnom.propriete=valeur           une valeur sans barre, deux-points ni
                                      espace (donc ni chemin ni URL) ;
     -Xmx4G, -Xms2G, -Xmn512M, -Xss1M une taille memoire, chiffres seulement.
   Forcer un manque de memoire ne sert plus a rien : l'option qui en faisait
   un declencheur de commande (-XX:OnOutOfMemoryError) est refusee plus haut. */
const USER_JVM_AUTORISES = [
  /^-XX:[+-][A-Za-z][A-Za-z0-9]{0,63}$/,
  /^-XX:[A-Za-z][A-Za-z0-9]{0,63}=\d{1,12}[kKmMgG%]?$/,
  /^-D[A-Za-z][A-Za-z0-9_.-]{0,63}=[A-Za-z0-9_.,+@-]{0,128}$/,
  /^-X(mx|ms|mn|ss)\d{1,9}[kKmMgG]?$/,
];

/* ------------------------------------------------------------------------
 * Motifs dont la VALEUR decide, et non le nom
 * ------------------------------------------------------------------------
 *
 * Ceux-ci sont indispensables a un profil legitime — le launcher lui-meme
 * les pose. Les interdire fermerait le jeu. Mais ils n'ont, dans les
 * options de l'utilisateur, aucune raison d'apparaitre : ce qu'il y met ne
 * peut que remplacer ce que le launcher a calcule.
 *
 * D'ou le partage : interdiction seche cote utilisateur, verification de la
 * valeur cote profil (voir screenProfileJvmArgs).
 *
 *   -cp / -classpath        le chemin de classes construit a partir des
 *                           fichiers verifies ;
 *   -Djava.library.path     le dossier des bibliotheques natives extraites
 *                           par le launcher. LWJGL y charge du code natif :
 *                           le detourner vaut execution de code arbitraire,
 *                           sans passer par la moindre classe Java.
 */
const FORBIDDEN_JVM_VALEUR_VERIFIEE = [
  /^-c(p|lasspath)$/i,
  /^--class-path/i,
  /^-Djava\.library\.path/i,
];

/**
 * Refuse tout argument JVM permettant d'injecter du code dans le processus
 * Minecraft (agents Java, instrumentation, chargement de bibliotheques
 * natives, redefinition du chemin de classes).
 */
const FORBIDDEN_JVM_PATTERNS = FORBIDDEN_JVM_COMMUN.concat(FORBIDDEN_JVM_VALEUR_VERIFIEE);

function screenJvmArgs(list) {
  const rejected = [];
  const kept = [];
  for (const a of list) {
    if (FORBIDDEN_JVM_PATTERNS.some((re) => re.test(a))) rejected.push(a);
    else if (!USER_JVM_AUTORISES.some((re) => re.test(a))) rejected.push(a);
    else kept.push(a);
  }
  return { kept, rejected };
}

/* Cote profil, on ne retire que les motifs communs : les trois autres sont
   traites par valeur dans screenProfileJvmArgs.

   La composition remplace un `filter` sur le SOURCE des expressions
   regulieres — qui tenait tant que personne ne reecrivait une regle. Ce
   n'est pas de l'elegance : ajouter un motif a la mauvaise liste ouvrait
   une porte, ou fermait le jeu, sans que rien ne le signale. */
const PROFILE_FORBIDDEN_PATTERNS = FORBIDDEN_JVM_COMMUN;

/**
 * Filtre les arguments JVM ISSUS DU PROFIL DE VERSION, apres substitution
 * des ${placeholders}.
 *
 * @param {string[]} list             arguments deja substitues (collectArgs)
 * @param {string}   trustedClasspath le classpath REELLEMENT calcule par le
 *                                    launcher a partir des fichiers verifies
 * @param {string}   trustedNativesDir le dossier de natives REELLEMENT extrait
 *                                    par le launcher (extractNatives)
 * @returns {{kept: string[], rejected: string[]}}
 */
function screenProfileJvmArgs(list, trustedClasspath, trustedNativesDir) {
  const rejected = [];
  const kept = [];

  for (let i = 0; i < list.length; i++) {
    const a = list[i];

    if (/^-c(p|lasspath)$/i.test(a) || /^--class-path$/i.test(a)) {
      const value = list[i + 1];
      if (value === trustedClasspath) {
        kept.push(a, value);
      } else {
        // La valeur ne correspond pas a ce que le launcher a lui-meme
        // construit : rejetee, qu'elle soit un doublon ou une premiere
        // occurrence. Un classpath legitime ne differe jamais du notre.
        rejected.push(value === undefined ? a : a + " " + value);
      }
      i++; // la valeur est consommee dans les deux cas
      continue;
    }

    if (/^--class-path=/i.test(a)) {
      // Forme longue avec valeur accolee : jamais produite par un profil
      // legitime (Mojang/Fabric utilisent toujours -cp <valeur separee>).
      rejected.push(a);
      continue;
    }

    /* Dossier des bibliotheques natives.
     *
     * Un profil legitime le pose — c'est ${natives_directory}, substitue
     * juste avant par le dossier que le launcher vient d'extraire. Mais
     * LWJGL y charge du code NATIF : le detourner vaut execution de code
     * arbitraire sans passer par la moindre classe Java, donc sans que rien
     * de ce qui precede ne s'en apercoive. On applique la meme regle qu'au
     * classpath : seule la valeur que le launcher a lui-meme calculee est
     * acceptee.
     *
     * Sans dossier de reference (appel de test, ou preparation qui n'a
     * extrait aucun natif), on refuse plutot que d'admettre : c'est le sens
     * d'echec qui compte, et un profil sans natifs n'en a pas besoin. */
    if (/^-Djava\.library\.path/i.test(a)) {
      const valeur = a.slice(a.indexOf("=") + 1);
      if (trustedNativesDir && a.includes("=") && valeur === trustedNativesDir) kept.push(a);
      else rejected.push(a);
      continue;
    }

    if (PROFILE_FORBIDDEN_PATTERNS.some((re) => re.test(a))) rejected.push(a);
    else kept.push(a);
  }

  return { kept, rejected };
}

/**
 * Jar que le launcher installe lui-meme (FabricInstaller.installMods).
 *
 * Il doit etre reconnu d'office. Sans cette regle, le launcher copiait son
 * propre jar dans mods/ puis refusait de demarrer a cause de lui : la liste
 * blanche etant impossible a renseigner, TOUT jar y etait inconnu, y compris
 * le sien. Le joueur installait Fabric depuis le launcher et se voyait
 * bloquer par le launcher, sans aucun moyen d'autoriser quoi que ce soit.
 */
const BUILTIN_MOD_RE = /^evergreen-mods.*\.jar$/i;

/**
 * Empreintes des jars que le launcher EMBARQUE.
 *
 * Pourquoi ceci existe : `BUILTIN_MOD_RE` approuvait d'office tout fichier
 * dont le NOM commence par « evergreen-mods ». Renommer `killaura.jar` en
 * `evergreen-mods-killaura.jar` suffisait donc a franchir le controle
 * d'avant-lancement — sans toucher a la configuration, sans droit
 * particulier, sans inscrire quoi que ce soit dans la liste blanche.
 * Demontre de bout en bout : le jar passait, Fabric le chargeait, et la
 * surveillance en jeu ne disait jamais rien (elle prend sa reference AU
 * LANCEMENT, donc l'intrus etait deja dans la base de confiance).
 *
 * Le launcher n'a pas besoin de faire confiance a un nom : il INSTALLE
 * lui-meme ce jar depuis assets/mods. Il connait donc exactement le
 * fichier authentique, et peut le reconnaitre a son contenu.
 *
 * Le calcul est mis en cache : le jar fait environ 250 Ko et le dossier
 * mods est inspecte plusieurs fois par session.
 */
let _empreintesEmbarquees = null;

function empreintesEmbarquees(racine) {
  if (_empreintesEmbarquees) return _empreintesEmbarquees;

  const set = new Set();
  const dir = path.join(racine || __dirname, "assets", "mods");
  try {
    for (const f of fs.readdirSync(dir)) {
      /* Tous les jars livres, pas seulement les notres : la Fabric API que
         le launcher pose a cote du mod 1.21 etait sinon prise pour un mod
         inconnu, ce qui poussait a eteindre le blocage tout entier. */
      if (!f.toLowerCase().endsWith(".jar")) continue;
      if (/-(sources|dev|shadow)\.jar$/i.test(f)) continue;
      try {
        set.add(crypto.createHash("sha256")
          .update(fs.readFileSync(path.join(dir, f))).digest("hex"));
      } catch { /* jar illisible : on ne l'ajoute pas */ }
    }
  } catch { /* dossier absent : aucun jar embarque connu */ }

  _empreintesEmbarquees = set;
  return set;
}

/** Vide le cache — pour les tests, et apres une mise a jour du jar. */
function oublierEmpreintesEmbarquees() { _empreintesEmbarquees = null; }

function empreinteFichier(chemin) {
  try {
    return crypto.createHash("sha256").update(fs.readFileSync(chemin)).digest("hex");
  } catch { return null; }
}

/**
 * Inspecte le dossier mods.
 *
 * Rend trois listes :
 *   jars         tout ce qui est present ;
 *   unknown      jars ni autorises par l'utilisateur ni embarques ;
 *   usurpateurs  jars portant le NOM du mod EverGreen sans en avoir le
 *                contenu. Distingues des precedents parce qu'ils appellent
 *                une reaction differente : un jar inconnu peut etre un mod
 *                que le joueur veut, un usurpateur est soit une tentative
 *                deliberee, soit un jar perime d'une version anterieure.
 */
function scanModsFolder(gameDir, allowlist, racineAssets, mcVersion) {
  const dir = dossierMods(gameDir, mcVersion);
  const vide = { jars: [], unknown: [], usurpateurs: [] };
  if (!fs.existsSync(dir)) return vide;

  let jars = [];
  try {
    jars = fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith(".jar"));
  } catch { return vide; }

  /* La liste blanche porte des EMPREINTES, plus des noms. Avant, autoriser
     « sodium.jar » autorisait n'importe quel fichier appele ainsi : il
     suffisait de renommer un client de triche. Elle n'est plus ecrite que
     par le launcher lui-meme, apres un telechargement verifie (Sodium,
     Iris, OptiFabric) ou un import d'OptiFine controle. Une entree sans
     empreinte (ancien format « nom: true ») ne vaut plus rien. */
  const allow = new Set(
    (Array.isArray(allowlist) ? allowlist : Object.values(allowlist || {}))
      .filter((h) => typeof h === "string" && /^[0-9a-f]{64}$/.test(h)));
  const officielles = empreintesEmbarquees(racineAssets);

  const unknown = [];
  const usurpateurs = [];

  for (const j of jars) {
    const chemin = path.join(dir, j);
    const vu = (allow.size || officielles.size) ? empreinteFichier(chemin) : null;
    if (vu && allow.has(vu)) continue;              // installe par le launcher

    if (BUILTIN_MOD_RE.test(j)) {
      /* Porte le nom du mod EverGreen : on exige le CONTENU correspondant.
         Sans jar embarque connu — developpement depuis les sources, dossier
         assets/mods absent — on ne peut rien exiger, et on retombe sur
         l'ancien comportement plutot que de bloquer le travail. */
      if (!officielles.size) continue;
      if (vu && officielles.has(vu)) continue;     // authentique
      usurpateurs.push(j);
      continue;
    }

    if (vu && officielles.has(vu)) continue;       // livre avec le launcher (Fabric API)
    unknown.push(j);
  }

  return { jars, unknown, usurpateurs };
}

/* ------------------------------------------------------------------ */
/* Preparation d'une version                                           */
/* ------------------------------------------------------------------ */

/* Un identifiant de version sert de nom de dossier ET de fichier
 * (versions/<id>/<id>.json, .jar, natives/). Il vient du champ `id` ou
 * `inheritsFrom` d'un profil lu sur le disque, donc non verifie : un
 * « ../ » y ecrirait le jar client ou les natives hors de versions/. */
const ID_VERSION_RE = /^[\w.+-]{1,64}$/;

function idVersionSur(id, quoi) {
  if (typeof id !== "string" || !ID_VERSION_RE.test(id) || id.includes("..")) {
    throw new Error("Identifiant de version refuse (" + quoi + ") : " + String(id));
  }
  return id;
}

async function resolveVersionJson(gameDir, versionId) {
  idVersionSur(versionId, "version demandee ou inheritsFrom");
  const localDir = path.join(gameDir, "versions", versionId);
  const localFile = path.join(localDir, versionId + ".json");

  let json = null;

  /* Un profil installe localement est lu en priorite, et sans consulter
     Mojang. C'est indispensable pour les profils de modding : Fabric,
     LegacyFabric et Forge ecrivent leur propre profil dans versions/, et
     celui-ci ne figure evidemment pas au manifeste officiel. Interroger
     Mojang d'abord faisait echouer le lancement sur « Version inconnue »
     avant meme de regarder le disque. */
  if (fs.existsSync(localFile)) {
    try {
      json = JSON.parse(fs.readFileSync(localFile, "utf8"));
    } catch {
      // Profil local illisible : on le laisse de cote et on tente Mojang,
      // qui le reecrira s'il s'agit d'une version officielle.
      json = null;
    }
  }

  /* Un profil officiel lu sur le disque n'etait jamais compare a Mojang :
     y ajouter une bibliotheque (un client de triche sur le classpath), ou
     changer l'empreinte du jar client avant de le remplacer, passait. Quand
     Mojang repond, on exige le fichier publie, et on le reecrit s'il a
     change. Hors ligne, le profil local reste utilisable. Les profils
     Fabric, absents du manifeste, sont reverifies par FabricInstaller. */
  if (json) {
    let entree = null;
    try {
      const manifest = await getJson(MANIFEST);
      entree = (manifest.versions || []).find((v) => v.id === versionId) || null;
    } catch { /* hors ligne */ }
    if (entree && entree.sha1) {
      const vu = await sha1File(localFile).catch(() => null);
      if (vu !== entree.sha1) {
        await ensureFile(entree.url, localFile, entree.sha1);
        json = JSON.parse(fs.readFileSync(localFile, "utf8"));
      }
    }
  }

  if (!json) {
    const manifest = await getJson(MANIFEST);
    const entry = manifest.versions.find((v) => v.id === versionId);
    if (!entry) {
      throw new Error(
        "Version introuvable : " + versionId
        + " (absente du manifeste Mojang et du dossier versions/)");
    }
    await ensureFile(entry.url, localFile, entry.sha1 || null);
    json = JSON.parse(fs.readFileSync(localFile, "utf8"));
  }

  // Heritage (utilise par certaines versions et par les moddings)
  if (json.inheritsFrom) {
    const parent = await resolveVersionJson(gameDir, json.inheritsFrom);
    json = mergeVersion(parent, json);
  }
  return json;
}

/* Coordonnee d'une bibliotheque, VERSION EXCLUE.
 *
 * `name` vaut "groupe:artefact:version" (parfois suivi d'un classificateur).
 * Deux entrees qui ne different que par la version designent la meme
 * bibliotheque : c'est exactement ce qu'un profil de modding fait quand il
 * remplace celle du jeu par la sienne. */
function coordonnee(nom) {
  const p = String(nom || "").split(":");
  if (p.length < 2) return String(nom || "");
  // Groupe:artefact, plus le classificateur s'il y en a un (natives).
  return p.length > 3 ? p[0] + ":" + p[1] + ":" + p[3] : p[0] + ":" + p[1];
}

function mergeVersion(parent, child) {
  const out = Object.assign({}, parent, child);

  /* Une seule version par bibliotheque, celle de l'ENFANT.
   *
   * La simple concatenation laissait cohabiter deux LWJGL sur le classpath :
   * celui de Mojang (2.9.4) et celui, corrige, de LegacyFabric
   * (2.9.4+legacyfabric.17). Le jeu se lancait, chargeait Fabric et nos
   * mods, puis mourait a l'ouverture de la fenetre sur un
   * IncompatibleClassChangeError — une classe venue d'un jar, sa classe
   * interne venue de l'autre.
   *
   * L'enfant l'emporte parce que c'est le profil le plus specifique : s'il
   * redeclare une bibliotheque du jeu, c'est precisement pour la remplacer.
   * Il est place en tete.
   *
   * Deux precisions, sans lesquelles la fusion retirait des natives :
   *  - la cle distingue une entree « natives » (bloc `natives`) de l'artefact
   *    nu. De 1.13 a 1.18, Mojang declare chaque LWJGL deux fois sous le MEME
   *    nom : une fois pour le classpath, une fois avec ses natives ;
   *  - seul l'enfant remplace le parent. Les doublons INTERNES a un profil
   *    sont voulus (variantes par systeme, via `rules`) et restent. */
  const cleBib = (l) => coordonnee(l && l.name) + (l && l.natives ? "|natives" : "");
  const enfant = (child.libraries || []).filter(Boolean);
  const remplacees = new Set(enfant.map(cleBib));
  out.libraries = enfant.concat(
    (parent.libraries || []).filter((l) => l && !remplacees.has(cleBib(l))));
  if (parent.arguments || child.arguments) {
    out.arguments = {
      game: ((parent.arguments && parent.arguments.game) || []).concat((child.arguments && child.arguments.game) || []),
      jvm: ((parent.arguments && parent.arguments.jvm) || []).concat((child.arguments && child.arguments.jvm) || []),
    };
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Telechargement complet                                             */
/* ------------------------------------------------------------------ */

async function prepare(gameDir, versionId, onProgress) {
  const report = (pct, label) => onProgress && onProgress({ pct, label });

  report(2, "Lecture du manifeste de version...");
  const vj = await resolveVersionJson(gameDir, versionId);
  // `vj.id` vient du CONTENU du profil, pas du nom de son fichier.
  idVersionSur(vj.id, "id du profil");

  /* --- client jar --- */
  report(6, "Verification du client " + versionId + "...");
  const clientJar = path.join(gameDir, "versions", vj.id, vj.id + ".jar");
  if (!vj.downloads || !vj.downloads.client) throw new Error("Aucun client telechargeable pour cette version.");
  await ensureFile(vj.downloads.client.url, clientJar, vj.downloads.client.sha1, vj.downloads.client.size);

  /* --- librairies + natives --- */
  const libDir = path.join(gameDir, "libraries");
  const nativeDir = path.join(gameDir, "versions", vj.id, "natives");
  fs.mkdirSync(nativeDir, { recursive: true });

  const classpath = [];
  const nativeJars = [];
  const usable = (vj.libraries || []).filter((l) => rulesAllow(l.rules));

  let done = 0;
  for (const lib of usable) {
    const dl = lib.downloads || {};
    const cls = nativeClassifier(lib);

    if (cls && dl.classifiers && dl.classifiers[cls]) {
      const a = dl.classifiers[cls];
      const dest = joinOrThrow(libDir, a.path, "bibliotheque native");
      await ensureFile(a.url, dest, a.sha1, a.size);
      nativeJars.push({ file: dest, exclude: (lib.extract && lib.extract.exclude) || [] });
    } else if (dl.artifact) {
      const a = dl.artifact;
      const dest = joinOrThrow(libDir, a.path, "bibliotheque");
      await ensureFile(a.url, dest, a.sha1, a.size);
      if (!cls) classpath.push(dest);
    } else if (lib.name && cls) {
      /* Natives en forme Maven, sans bloc `downloads` : c'est ainsi que
         LegacyFabric declare lwjgl-platform 2.9.4+legacyfabric.17. Comme
         elle remplace celle de Mojang a la fusion, l'ignorer laissait une
         installation neuve en 1.8.9 sans aucune DLL LWJGL. Le jar est
         « groupe:artefact:version:<classificateur> » sur le depot du profil. */
      const rel = mavenPath(lib.name + ":" + cls);
      if (rel) {
        const dest = joinOrThrow(libDir, rel, "bibliotheque native Maven");
        const repo = String(lib.url || "https://repo1.maven.org/maven2/");
        await ensureFile(repo.replace(/\/?$/, "/") + rel, dest, null, null);
        nativeJars.push({ file: dest, exclude: (lib.extract && lib.extract.exclude) || [] });
      } else {
        console.warn("Coordonnee Maven illisible, natives ignorees : " + lib.name);
      }
    } else if (lib.name && !cls) {
      /* Forme Maven : « groupe:artefact:version » plus un depot. C'est ainsi
         que Fabric et LegacyFabric declarent leurs bibliotheques — sans bloc
         `downloads`. Faute de la traiter, elles etaient purement ignorees :
         ni telechargees, ni ajoutees au classpath. Le profil s'installait
         donc sans erreur, puis le lancement echouait sur la classe
         principale de Fabric, introuvable.

         Les profils Fabric declarent souvent `sha1` et `size` a cote du
         nom (ASM, Mixin) : on les transmet quand ils sont bien formes, pour
         que le fichier soit verifie contre le PROFIL et pas seulement contre
         l'empreinte publiee par le depot (voir ensureFile). */
      const rel = mavenPath(lib.name);
      if (rel) {
        const dest = joinOrThrow(libDir, rel, "bibliotheque Maven");
        const repo = String(lib.url || "https://repo1.maven.org/maven2/");
        const sha1 = /^[0-9a-f]{40}$/i.test(String(lib.sha1 || "")) ? lib.sha1.toLowerCase() : null;
        const taille = Number.isSafeInteger(lib.size) && lib.size > 0 ? lib.size : null;
        await ensureFile(repo.replace(/\/?$/, "/") + rel, dest, sha1, taille);
        classpath.push(dest);
      } else {
        console.warn("Coordonnee Maven illisible, bibliotheque ignoree : " + lib.name);
      }
    }

    done++;
    report(6 + Math.round((done / Math.max(1, usable.length)) * 34),
           "Librairies " + done + " / " + usable.length);
  }

  /* --- extraction des natives --- */
  report(42, "Extraction des bibliotheques natives...");
  for (const nj of nativeJars) {
    await extractNatives(nj.file, nativeDir, nj.exclude);
  }

  /* --- assets --- */
  report(46, "Lecture de l'index des ressources...");
  const assetsDir = path.join(gameDir, "assets");
  let assetIndexId = "legacy";

  if (vj.assetIndex) {
    assetIndexId = vj.assetIndex.id;
    const idxFile = joinOrThrow(
      path.join(assetsDir, "indexes"), assetIndexId + ".json", "index des ressources");
    await ensureFile(vj.assetIndex.url, idxFile, vj.assetIndex.sha1, vj.assetIndex.size);
    const idx = JSON.parse(fs.readFileSync(idxFile, "utf8"));
    const objects = Object.entries(idx.objects || {});

    let a = 0;
    const CONCURRENCY = 12;
    let cursor = 0;

    async function worker() {
      while (cursor < objects.length) {
        const i = cursor++;
        const [name, meta] = objects[i];
        /* L'empreinte sert aussi de nom de fichier : la valider evite qu'un
           index detourne place l'objet ailleurs que dans objects/. */
        if (!/^[0-9a-f]{40}$/i.test(String(meta.hash || ""))) {
          throw new Error("Empreinte de ressource invalide dans l'index : " + name);
        }
        const sub = meta.hash.slice(0, 2);
        const dest = path.join(assetsDir, "objects", sub, meta.hash);
        await ensureFile(RESOURCES + "/" + sub + "/" + meta.hash, dest, meta.hash, meta.size);

        // Anciennes versions : copie "virtuelle" avec les vrais noms de fichiers
        if (idx.virtual || idx.map_to_resources) {
          const vBase = idx.map_to_resources
            ? path.join(gameDir, "resources")
            : path.join(assetsDir, "virtual", assetIndexId);
          // `name` est une cle de l'index, donc un nom venu du reseau.
          const vDest = joinOrThrow(vBase, name, "ressource virtuelle");
          if (!fs.existsSync(vDest)) {
            fs.mkdirSync(path.dirname(vDest), { recursive: true });
            fs.copyFileSync(dest, vDest);
          }
        }

        a++;
        if (a % 40 === 0 || a === objects.length) {
          report(46 + Math.round((a / objects.length) * 44), "Ressources " + a + " / " + objects.length);
        }
      }
    }
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  }

  report(92, "Preparation terminee.");
  return { vj, clientJar, classpath, nativeDir, assetsDir, assetIndexId };
}

/* ------------------------------------------------------------------ */
/* Extraction des jars natifs (zip minimal, sans dependance)           */
/* ------------------------------------------------------------------ */

const zlib = require("zlib");

/* Plafond de securite contre une bombe de decompression : un fichier natif
   (.so/.dll/.dylib) legitime pour Minecraft ne depasse jamais quelques
   megaoctets. 256 Mo est tres au-dessus de tout cas reel, mais borne le
   pire cas — un flux compresse minuscule qui se deploierait en gigaoctets
   et saturerait la memoire du launcher. inflateRawSync() n'a pas de limite
   par defaut, contrairement au flux streaming ; c'est ce qui la lui donne. */
const NATIVE_ENTRY_MAX_BYTES = 256 * 1024 * 1024;

async function extractNatives(jarFile, outDir, exclude) {
  const buf = fs.readFileSync(jarFile);

  // Recherche de l'End Of Central Directory
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd === -1) throw new Error("Archive native illisible : " + path.basename(jarFile));

  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);

  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(off) !== 0x02014b50) break;
    const method = buf.readUInt16LE(off + 10);
    const compSize = buf.readUInt32LE(off + 20);
    const nameLen = buf.readUInt16LE(off + 28);
    const extraLen = buf.readUInt16LE(off + 30);
    const commentLen = buf.readUInt16LE(off + 32);
    const localOff = buf.readUInt32LE(off + 42);
    const name = buf.slice(off + 46, off + 46 + nameLen).toString("utf8");
    off += 46 + nameLen + extraLen + commentLen;

    if (name.endsWith("/")) continue;
    if (name.startsWith("META-INF/")) continue;
    if ((exclude || []).some((ex) => name.startsWith(ex.replace(/\/$/, "")))) continue;

    // Protection contre la traversee de repertoire (zip slip)
    const safeName = name.replace(/\\/g, "/");
    if (safeName.includes("..")) continue;
    const dest = path.join(outDir, path.basename(safeName));

    // Lecture de l'en-tete local pour connaitre la taille reelle des champs
    if (buf.readUInt32LE(localOff) !== 0x04034b50) continue;
    const lNameLen = buf.readUInt16LE(localOff + 26);
    const lExtraLen = buf.readUInt16LE(localOff + 28);
    const dataStart = localOff + 30 + lNameLen + lExtraLen;
    const raw = buf.slice(dataStart, dataStart + compSize);

    let out;
    if (method === 0) out = raw;
    else if (method === 8) {
      try {
        out = zlib.inflateRawSync(raw, { maxOutputLength: NATIVE_ENTRY_MAX_BYTES });
      } catch (e) {
        throw new Error(
          "Entree native trop volumineuse ou corrompue dans " +
          path.basename(jarFile) + " (" + name + ") : " + e.message);
      }
    }
    else continue;

    /* Comparer le CONTENU, pas la taille : une native mise a jour (ou
       alteree) de meme taille n'etait jamais reecrite. Ces fichiers pesent
       quelques Mo au plus, la comparaison est immediate. */
    if (fs.existsSync(dest) && fs.readFileSync(dest).equals(out)) continue;
    fs.writeFileSync(dest, out);
  }
}

/* ------------------------------------------------------------------ */
/* Construction des arguments et lancement                             */
/* ------------------------------------------------------------------ */

function fillPlaceholders(str, map) {
  return str.replace(/\$\{(\w+)\}/g, (m, k) => (map[k] !== undefined ? map[k] : m));
}

function collectArgs(list, map) {
  const out = [];
  for (const item of list || []) {
    if (typeof item === "string") { out.push(fillPlaceholders(item, map)); continue; }
    if (!rulesAllow(item.rules)) continue;
    const v = item.value;
    if (typeof v === "string") out.push(fillPlaceholders(v, map));
    else if (Array.isArray(v)) v.forEach((x) => out.push(fillPlaceholders(x, map)));
  }
  return out;
}

/**
 * session : { name, uuid, accessToken, type }  type = "msa" ou "legacy"
 * En mode hors-ligne, accessToken vaut "0" et le serveur premium refusera
 * la connexion : c'est le comportement attendu, pas un contournement.
 */
async function launch(opts, onProgress, onLog, onExit) {
  const {
    gameDir, versionId, session,
    ramMin = "2G", ramMax = "4G",
    javaPath = null, extraJvm = [], width = null, height = null,
    /* Ce que le JOUEUR a choisi — « 1.8.9 » — par opposition a `versionId`,
       qui designe le profil reellement lance et vaut, avec LegacyFabric,
       « fabric-loader-0.19.3-1.8.9 ». Les deux different des qu'un chargeur
       de mods s'interpose, et c'est le premier qu'on affiche. */
    versionAffichee = null,
    modsAllowlist = [],
    dataDir = null, autoJava = true,
  } = opts;

  fs.mkdirSync(gameDir, { recursive: true });
  /* Les dossiers que le jeu suppose presents sans les creer (crash du pack
     de textures serveur en 1.8.9) : voir core/DossiersJeu.js. */
  require("./core/DossiersJeu").preparerAvantLancement(gameDir);
  /* Un pack serveur telecharge a moitie (jeu ferme, reseau coupe) ne doit
     jamais etre reutilise comme s etait complet : on le retire, le jeu le
     retelecharge en entier. */
  {
    const net = require("./core/PacksServeur").nettoyerPacksIncomplets(gameDir);
    for (const nom of net.retires) {
      onLog && onLog("[Oryven] Telechargement incomplet. Nouvelle tentative... (pack serveur " + nom + " retire)");
    }
  }

  const prep = await prepare(gameDir, versionId, onProgress);
  const vj = prep.vj;

  /* --- Java --- */
  onProgress && onProgress({ pct: 93, label: "Preparation de Java..." });
  const chosen = await resolveJava(opts, vj, onProgress);
  onLog && onLog(
    "Java " + chosen.major +
    (chosen.version ? " (" + chosen.version + ")" : "") +
    " — source : " + chosen.source + " — " + chosen.bin
  );

  /* --- Controle des mods presents --- */
  const mods = scanModsFolder(gameDir, modsAllowlist, undefined, versionAffichee || versionId);

  /* --- Classpath --- */
  const cp = prep.classpath.concat([prep.clientJar]).join(process.platform === "win32" ? ";" : ":");

  const map = {
    natives_directory: prep.nativeDir,
    launcher_name: "EverGreenClient",
    launcher_version: "1.0.0",
    classpath: cp,
    auth_player_name: session.name,
    version_name: vj.id,
    game_directory: gameDir,
    assets_root: prep.assetsDir,
    game_assets: path.join(prep.assetsDir, "virtual", prep.assetIndexId),
    assets_index_name: prep.assetIndexId,
    auth_uuid: (session.uuid || "").replace(/-/g, ""),
    auth_access_token: session.accessToken || "0",
    auth_session: "token:" + (session.accessToken || "0") + ":" + (session.uuid || "").replace(/-/g, ""),
    user_type: session.type === "msa" ? "msa" : "legacy",
    version_type: vj.type || "release",
    user_properties: "{}",
    resolution_width: width || 854,
    resolution_height: height || 480,
  };

  /* --- Arguments JVM --- */
  let jvm = [];
  if (vj.arguments && vj.arguments.jvm) {
    jvm = collectArgs(vj.arguments.jvm, map);
  } else {
    // Ancien format (1.12 et anterieur)
    jvm = [
      "-Djava.library.path=" + prep.nativeDir,
      "-cp", cp,
    ];
  }

  const screened = screenJvmArgs(extraJvm);
  if (screened.rejected.length) {
    onLog && onLog("[EverGreen] Arguments JVM refuses (injection de code) : " + screened.rejected.join(" "));
  }

  /* Le profil de version est lu localement, sans verification d'empreinte
     des qu'il existe deja sur le disque (resolveVersionJson, plus haut) :
     necessaire pour les profils de modding, mais cela signifie que SES
     propres arguments JVM ne sont pas plus dignes de confiance que ceux de
     l'utilisateur — et jusqu'ici, contrairement a extraJvm, ils ne passaient
     par aucun filtre. Un profil pose a la main pouvait glisser -javaagent
     ou --add-opens en toute impunite, ou dupliquer -cp avec une valeur
     differente pour faire charger d'autres classes avant celles de
     Minecraft. */
  const screenedProfile = screenProfileJvmArgs(jvm, cp, prep.nativeDir);
  if (screenedProfile.rejected.length) {
    onLog && onLog("[EverGreen] Arguments JVM du profil refuses (injection de code) : "
                   + screenedProfile.rejected.join(" "));
  }
  jvm = screenedProfile.kept;

  const memArgs = ["-Xms" + ramMin, "-Xmx" + ramMax];
  const hardening = [
    "-Djdk.attach.allowAttachSelf=false",
    "-Dlog4j2.formatMsgNoLookups=true", // Log4Shell, log4j 2.10 et suivants
    ...ConfigLog4j.arguments(gameDir, vj.libraries), // Log4Shell, avant 2.10
    /* Chaque version a son dossier de mods (core/DossierMods.js). */
    "-Dfabric.modsFolder=" + dossierMods(gameDir, versionAffichee || versionId),
  ];

  /* Le durcissement vient APRES les arguments du profil, pas avant : pour
     une propriete systeme repetee (-D...), c'est la DERNIERE occurrence sur
     la ligne de commande qui l'emporte. Le placer avant laissait un profil
     ecraser silencieusement -Dlog4j2.formatMsgNoLookups=true avec sa propre
     valeur — l'ecran de securite annoncait la protection active sans que ce
     soit garanti. */
  /* Reglages de performance pour le PvP : des pauses du ramasse-miettes
     courtes et regulieres (G1 vise 40 ms au plus) evitent les micro-gels qui
     font rater un coup, et les plages de memoire plus larges reduisent le
     nombre de cycles. Valides de Java 8 a 25, sans option experimentale.
     Places AVANT les options du joueur : les siennes l'emportent, et si
     elles choisissent un autre ramasse-miettes, les notres s'effacent (deux
     ramasse-miettes feraient refuser le demarrage a la JVM). */
  const autreGc = screened.kept.some((a) => /^-XX:\+Use\w*GC$/.test(a));
  const perf = (autreGc ? [] : [
    "-XX:+UseG1GC",
    "-XX:MaxGCPauseMillis=40",
    "-XX:G1HeapRegionSize=16M",
    "-XX:InitiatingHeapOccupancyPercent=20",
    "-XX:+ParallelRefProcEnabled",
  ]).concat([
    "-XX:+DisableExplicitGC",
    "-XX:+PerfDisableSharedMem",
  ]);
  const finalJvm = memArgs.concat(perf, screened.kept, jvm, hardening);

  /* --- Arguments du jeu --- */
  let game = [];
  if (vj.arguments && vj.arguments.game) {
    game = collectArgs(vj.arguments.game, map);
  } else if (vj.minecraftArguments) {
    /* Decouper AVANT de remplir : une valeur comme ${game_directory} peut
       contenir des espaces (C:\Users\Jean Dupont\...), et la decouper apres
       coup la repartissait sur plusieurs arguments. */
    game = vj.minecraftArguments.split(/\s+/).filter(Boolean)
      .map((jeton) => fillPlaceholders(jeton, map));
  }

  const args = finalJvm.concat([vj.mainClass], game);

  /* `vj.id` est l'identifiant du PROFIL, pas de la version : avec
     LegacyFabric il vaut « fabric-loader-0.19.3-1.8.9 », que le joueur lit
     comme un detail d'implementation au moment ou il attend « ca demarre ».
     `versionId` est ce qu'il a choisi. */
  onProgress && onProgress({
    pct: 100, label: "Lancement de Minecraft " + (versionAffichee || versionId) + "…",
  });
  onLog && onLog("[EverGreen] Java " + chosen.major + " : " + chosen.bin);
  onLog && onLog("[EverGreen] Classe principale : " + vj.mainClass);
  if (mods.unknown.length) {
    onLog && onLog("[EverGreen] Mods non reconnus presents : " + mods.unknown.join(", "));
  }

  /* L'environnement du jeu, pas celui du launcher. Voir ENV_INJECTION :
     trois variables suffisaient a charger un agent Java dans Minecraft sans
     qu'aucun de nos arguments ne change. */
  const { env: envJeu, retirees } = envAssaini(process.env);
  if (retirees.length) {
    onLog && onLog("[EverGreen] Variables d'environnement retirees (injection de code) : "
                   + retirees.join(", "));
  }

  const child = spawn(chosen.bin, args, {
    cwd: gameDir,
    detached: false,
    stdio: ["ignore", "pipe", "pipe"],
    env: envJeu,
  });

  /* Priorite haute pour le jeu : le systeme le sert avant les applications
     de fond. Sans effet (et sans erreur) si Windows refuse. */
  try {
    require("os").setPriority(child.pid, require("os").constants.priority.PRIORITY_HIGH);
  } catch (_) { /* la priorite normale reste correcte */ }

  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");

  const parLignes = relaisParLignes(onLog);
  parLignes(child.stdout);
  parLignes(child.stderr);
  child.on("exit", (code) => onExit && onExit(code));
  child.on("error", (e) => { onLog && onLog("[EverGreen] Erreur : " + e.message); onExit && onExit(-1); });

  /* `process` porte l'objet ChildProcess reel, pas seulement son pid. C'est
     lui que game-kill doit utiliser (voir main.js) : tuer un pid nu recupere
     plus tard expose a une reutilisation par le systeme d'exploitation — si
     Minecraft s'est deja termine et que ce pid a ete redonne a un autre
     processus, "arreter la partie" arreterait ce processus-la. */
  return { pid: child.pid, process: child, java: chosen, mods, rejectedJvm: screened.rejected };
}

/* mergeVersion et coordonnee sont exportees pour etre TESTEES, pas pour etre
   appelees d'ailleurs. Elles portent la deduplication des bibliotheques —
   le correctif du crash le plus couteux a diagnostiquer de toute la chaine
   (deux LWJGL sur le classpath, IncompatibleClassChangeError a l'ouverture
   de la fenetre, apres un demarrage et un chargement de mods parfaitement
   normaux). Une regression y serait a nouveau invisible jusqu'au tout
   dernier instant. */
module.exports = { surFichierCorrompu, launch, prepare, findJava, resolveJava, scanModsFolder, screenJvmArgs,
                    getJson, JSON_MAX, JSON_DELAI_MS,
                    empreintesEmbarquees, oublierEmpreintesEmbarquees,
                    envAssaini, ENV_INJECTION,
                    masquerJetons, relaisParLignes,
                    screenProfileJvmArgs, extractNatives, runtime, resolveOnPath,
                    WINDOWS_JAVA_ROOTS, BUILTIN_MOD_RE, mavenPath,
                    mergeVersion, coordonnee };
