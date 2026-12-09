#!/usr/bin/env node
"use strict";

/**
 * build-exe.js — fabrique l'application Windows autonome.
 *
 * ------------------------------------------------------------------------
 * Pourquoi ce script
 * ------------------------------------------------------------------------
 *
 * Lancer le client demandait « npm start », donc Node, npm et une console
 * ouverte en permanence derriere le jeu. Ce script produit un dossier
 * autonome contenant « Oryven Client.exe » : il embarque sa propre copie
 * d'Electron, ne depend d'aucun outil installe sur la machine, et se lance
 * d'un double-clic.
 *
 * ------------------------------------------------------------------------
 * Choix d'empaquetage
 * ------------------------------------------------------------------------
 *
 * Le code est regroupe dans une archive asar — un fichier au lieu de
 * plusieurs milliers, ce qui accelere nettement le demarrage sur disque
 * mecanique. Mais « assets » en est exclu : le jar des mods et les textures
 * de cosmetiques sont copies vers le dossier de jeu par fs.copyFileSync, et
 * une copie depuis l'interieur d'une archive reste un cas limite qu'il vaut
 * mieux ne pas prendre. Ils restent donc de vrais fichiers sur le disque.
 *
 * Les sources des mods (46 Mo de Java et de Gradle), les tests et la
 * documentation sont ecartes : ils ne servent qu'au developpement et
 * tripleraient la taille de la livraison.
 */

const fs = require("fs");
const path = require("path");
const { packager } = require("@electron/packager");
const { flipFuses, FuseVersion, FuseV1Options } = require("@electron/fuses");

const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, "dist");
const ICON = path.join(ROOT, "build", "icon.ico");

/* Ce qui ne doit pas partir dans la livraison. Les motifs sont evalues
   contre un chemin relatif a la racine, commencant par une barre.

   « api » n'est volontairement PAS exclu : malgre son nom de serveur
   autonome, core/LocalApi.js en fait un require au demarrage du launcher.
   L'ecarter donnait une application qui se lancait sans jamais afficher de
   fenetre — le processus vivait, mais createWindow() n'etait jamais atteint. */
const IGNORE = [
  /^\/dist($|\/)/,
  /* Les DEUX arbres de mods, et tout arbre a venir.

     Le motif s'arretait a « mods-source($|/) » : il attrapait la 1.8.9 et
     laissait passer mods-source-1.21, dont le nom ne se termine pas la. Cent
     trente megaoctets de Java, de Gradle et de caches de compilation
     partaient donc dans la livraison — pour un dossier qui ne sert qu'a
     fabriquer le jar, lequel est deja copie dans assets/mods/. */
  /^\/mods-source[^/]*($|\/)/,
  /^\/renderer-v1-backup($|\/)/,
  /^\/tests($|\/)/,
  /^\/tools($|\/)/,
  /^\/build($|\/)/,
  /^\/\.git($|\/)/,
  /^\/[^/]*\.md$/i,
  /^\/package-lock\.json$/,
  /^\/setup\.js$/,

  /* Les installeurs qui atterrissent a la racine.
   *
   * Le dossier du projet est sous Downloads : un .exe telecharge s'y depose
   * sans qu'on l'ait voulu. .gitignore le sait depuis qu'un depot a recu
   * 293 Mo de cette facon (« /*.exe », « /*.msi ») — mais cette liste-ci est
   * une SECONDE liste, et elle ne le savait pas.
   *
   * Consequence mesuree sur la livraison du 20/09 : 305 Mo d'installeurs
   * etrangers — SignalRGB, Chrome, iCUE, ASUS DriverHub — empaquetes DANS
   * app.asar, soit plus de la moitie du poids total du launcher. Aucune
   * erreur nulle part : l'archive contenait simplement ce qu'on lui avait
   * donne.
   *
   * La racine seulement, comme .gitignore : un .exe dans assets/ serait, lui,
   * quelque chose qu'on a voulu. */
  /^\/[^/]*\.(exe|msi|zip|7z|rar)$/i,

  /* Le plugin SERVEUR, et ce qui ne sert qu'ici.
   *
   * plugin/ est l'autre moitie du dispositif : EverGreenPlugin, LicenceGuard,
   * PresenceCodec — le code qui decide, cote serveur, qui entre et qui reste
   * dehors. Le launcher ne le lit jamais : aucune ligne du runtime n'y fait
   * reference (le test le verifie). Il partait pourtant dans CHAQUE copie du
   * client, et la premiere release publique l'aurait distribue a qui le
   * demande — donner le garde-barriere a celui qu'il doit arreter.
   *
   * Les dotfiles de la racine suivent la meme logique. .github/workflows,
   * .claude/settings.json et .gitignore ne portent aucune valeur secrete,
   * seulement des NOMS de secrets ; mais ils decrivent la chaine de
   * construction, et un joueur n'en a aucun usage. deploy.sh non plus. */
  /^\/plugin($|\/)/,

  /* Meme raison pour le RELAIS, depuis qu'il vit dans site/ (06/12/2026) :
     regles de debit, preuve de certificat, jetons, routes d'administration.
     La regle ci-dessus n'avait pas suivi le demenagement, et tout le code
     serveur partait dans app.asar. docs/ (registre RGPD) n'a rien a faire
     chez le joueur non plus. Revue du 07/12/2026. */
  /^\/site($|\/)/,
  /^\/docs($|\/)/,
  /* Un certificat de signature ou une cle poses a la racine pour signer
     ne doivent jamais etre empaquetes avec ce qu'ils signent. */
  /\.(pfx|p12|pem|key)$/i,
  /^\/\.[^/]+($|\/)/,
  /^\/[^/]*\.(sh|ps1|bat|cmd)$/i,
];

/**
 * Verifie que la livraison contient bien tout ce que le launcher charge au
 * demarrage.
 *
 * Un dossier oublie dans IGNORE ne se voit pas : l'empaquetage reussit, le
 * dossier fait la bonne taille, et c'est au double-clic que rien ne se
 * passe. Un require manquant dans le processus principal ne produit aucune
 * fenetre et aucun message — le seul symptome est un processus qui vit sans
 * rien afficher. Autant le detecter ici.
 */
function verify(appDir) {
  const asar = path.join(appDir, "resources", "app.asar");
  if (!fs.existsSync(asar)) {
    console.log("  ATTENTION : app.asar introuvable, verification ignoree");
    return;
  }

  /* L'entete d'une archive asar est un JSON precede de quatre entiers 32
     bits : taille du champ suivant (toujours 4), taille du reste de
     l'entete, longueur de la chaine JSON, puis le JSON lui-meme. On le lit
     en entier plutot que d'en inspecter les premiers octets : node_modules
     y occupe des centaines de milliers de caracteres, et une recherche
     tronquee declarait absents des fichiers pourtant bien presents. */
  const fd = fs.openSync(asar, "r");
  const prefix = Buffer.alloc(16);
  fs.readSync(fd, prefix, 0, 16, 0);
  const jsonLen = prefix.readUInt32LE(12);
  const jsonBuf = Buffer.alloc(jsonLen);
  fs.readSync(fd, jsonBuf, 0, jsonLen, 16);
  fs.closeSync(fd);

  const racine = JSON.parse(jsonBuf.toString("utf8")).files || {};
  const attendus = [
    "main.js", "preload.js", "auth.js", "launcher.js", "runtime.js",
    "api", "core", "renderer", "assets", "node_modules",
  ];

  const manquants = attendus.filter((n) => !Object.hasOwn(racine, n));
  if (manquants.length) {
    console.error("\n  ECHEC : absents de la livraison — " + manquants.join(", "));
    console.error("  Verifie la liste IGNORE dans tools/build-exe.js.");
    process.exitCode = 1;
    return;
  }
  /* Et dans l'autre sens : ce qui ne doit JAMAIS partir chez le joueur. Une
     regle IGNORE qui ne suit pas un deplacement de dossier ne se voit pas
     autrement — c'est ainsi que le relais (site/) a ete empaquete. */
  const interdits = Object.keys(racine).filter((n) =>
    /^(site|plugin|docs|tests|tools|mods-source.*|\..+)$/.test(n));
  if (interdits.length) {
    console.error("\n  ECHEC : presents dans la livraison alors qu'ils n'ont rien a y faire — "
      + interdits.join(", "));
    process.exitCode = 1;
    return;
  }
  console.log("  verification : les modules charges au demarrage sont presents");
}

/**
 * Desactive dans l'executable les capacites d'Electron dont le launcher ne
 * se sert pas, et qui servent surtout a le detourner.
 *
 * ------------------------------------------------------------------------
 * Pourquoi c'est necessaire
 * ------------------------------------------------------------------------
 *
 * Sans ces « fusibles », contourner la verification de licence ne demandait
 * meme pas de modifier un fichier :
 *
 *   ELECTRON_RUN_AS_NODE=1 "Oryven Client.exe"
 *       donnait un interpreteur Node complet, avec le runtime livre ;
 *
 *   "Oryven Client.exe" --inspect=9229
 *       ouvrait un port de debogage sur le PROCESSUS PRINCIPAL — celui qui
 *       porte la verification. On s'y attache avec les outils de Chrome et
 *       l'on remplace checkLicense() en memoire, sans toucher au disque,
 *       donc sans laisser la moindre trace ;
 *
 *   et l'archive app.asar n'etant pas verifiee, il suffisait de l'extraire,
 *   de supprimer le test de licence, et de la reconstruire.
 *
 * Un fusible se grave dans le binaire : le rallumer demande de modifier
 * l'executable lui-meme, ce qui casse alors la validation d'integrite.
 *
 * ------------------------------------------------------------------------
 * Ce que cela ne fait PAS
 * ------------------------------------------------------------------------
 *
 * Cela ne rend pas le launcher incassable — aucun logiciel qui tourne sur
 * la machine de quelqu'un d'autre ne l'est. Cela fait passer le
 * contournement de « renommer une variable d'environnement » a « modifier
 * un binaire compile et defaire un controle d'empreinte ». La garantie de
 * fond reste ailleurs : la decision d'autoriser ou non n'est jamais prise
 * en local, elle vient du relais a chaque lancement.
 */
async function durcir(exe) {
  await flipFuses(exe, {
    version: FuseVersion.V1,
    resetAdHocDarwinSignature: false,

    // Interdit ELECTRON_RUN_AS_NODE : plus d'interpreteur Node offert.
    [FuseV1Options.RunAsNode]: false,

    // Ferme --inspect / --inspect-brk sur le processus principal.
    [FuseV1Options.EnableNodeCliInspectArguments]: false,

    // Meme raison pour NODE_OPTIONS, qui permet d'injecter --require.
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,

    // Le binaire refuse de demarrer si app.asar ne correspond plus a
    // l'empreinte gravee a la construction.
    [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,

    // Empeche de contourner l'archive en deposant un dossier « app » a
    // cote, qui serait charge en priorite et echapperait au controle.
    [FuseV1Options.OnlyLoadAppFromAsar]: true,

    // Chiffre les cookies au repos. Sans objet aujourd'hui (l'interface
    // n'en pose aucun), mais gratuit et deja en place si cela change.
    [FuseV1Options.EnableCookieEncryption]: true,
  });

  console.log("  durcissement : fusibles Electron graves");
  console.log("    RunAsNode, --inspect, NODE_OPTIONS : desactives");
  console.log("    integrite d'app.asar + chargement depuis l'archive : exiges");

  await signer(exe);
}

/* ------------------------------------------------------------------------
 * Signature Authenticode
 * ------------------------------------------------------------------------
 *
 * Pourquoi elle compte plus qu'il n'y parait.
 *
 * D'abord SmartScreen : un binaire non signe declenche un avertissement
 * « editeur inconnu » a CHAQUE installation. L'effet pervers n'est pas le
 * clic supplementaire, c'est ce qu'il enseigne — on apprend au joueur a
 * passer outre les avertissements de Windows pour lancer EverGreen, ce qui
 * est exactement le reflexe qu'un jour un faux EverGreen exploitera.
 *
 * Ensuite, et surtout : le fusible EnableEmbeddedAsarIntegrityValidation
 * grave ci-dessus perd son ancrage sans signature. Il fait refuser le
 * demarrage si app.asar ne correspond plus a l'empreinte gravee dans le
 * binaire — mais rien n'empeche de modifier le binaire ET l'empreinte qu'il
 * compare. C'est la signature qui rend le binaire lui-meme infalsifiable ;
 * sans elle, le controle d'integrite verifie une reference que l'attaquant
 * controle aussi.
 *
 * La signature n'est pas faite ici faute de certificat : il n'y en a pas
 * dans ce depot, et il ne doit surtout pas y en avoir. On lit donc
 * l'emplacement et le mot de passe dans l'environnement, et on le DIT
 * bruyamment quand ils manquent, plutot que de produire en silence un
 * binaire que Windows presentera comme suspect.
 */
async function signer(exe) {
  const pfx = process.env.EVERGREEN_SIGN_PFX || "";
  const mdp = process.env.EVERGREEN_SIGN_PASSWORD || "";

  if (!pfx) {
    console.log("");
    console.log("  ATTENTION — binaire NON SIGNE.");
    console.log("    Windows affichera « editeur inconnu » a chaque installation,");
    console.log("    et le controle d'integrite d'app.asar perd son ancrage.");
    console.log("    Pour signer : poser EVERGREEN_SIGN_PFX (chemin du certificat)");
    console.log("    et EVERGREEN_SIGN_PASSWORD, puis relancer `npm run dist`.");
    console.log("");
    return;
  }

  if (!fs.existsSync(pfx)) {
    throw new Error("Certificat introuvable : " + pfx
      + " — construction interrompue plutot que de livrer un binaire non signe "
      + "alors que la signature etait demandee.");
  }

  const { execFileSync } = require("child_process");
  const args = [
    "sign", "/fd", "SHA256",
    "/tr", "http://timestamp.digicert.com", "/td", "SHA256",
    "/f", pfx,
  ];
  if (mdp) args.push("/p", mdp);
  args.push(exe);

  try {
    /* signtool n'existe que sur Windows, avec le SDK installe. Sur une
       autre plateforme, osslsigncode fait le meme travail — mais le choix
       revient a celui qui construit, pas a ce script : echouer clairement
       vaut mieux que deviner. */
    execFileSync("signtool", args, { stdio: "inherit" });
    console.log("  signature : Authenticode apposee");
  } catch (e) {
    throw new Error("Signature echouee (" + e.message + "). La construction "
      + "s'arrete : un binaire a moitie signe est pire qu'un binaire "
      + "franchement non signe.");
  }
}

(async () => {
  if (!fs.existsSync(ICON)) {
    console.error("Icone absente : " + ICON);
    process.exit(1);
  }

  /* Manifeste d'integrite grave AVANT l'empaquetage, pour qu'il entre dans
     app.asar aux cotes du code qu'il decrit. Le launcher le relit au
     demarrage (voir core/Integrite.js) et refuse de lancer le jeu si un
     fichier a ete modifie. On l'ecrit ici, le temps de l'empaquetage, puis
     on le retire du depot : il change a chaque construction et n'a aucune
     raison d'etre versionne. */
  const { fabriquerManifeste } = require(path.join(ROOT, "core", "Integrite"));
  const manifestePath = path.join(ROOT, "integrite.json");
  const version = require(path.join(ROOT, "package.json")).version;
  fs.writeFileSync(manifestePath,
    JSON.stringify(fabriquerManifeste(ROOT, version), null, 1));
  const nbFichiers = Object.keys(JSON.parse(fs.readFileSync(manifestePath, "utf8")).fichiers).length;
  console.log("  integrite : manifeste de " + nbFichiers + " fichiers grave\n");

  console.log("Empaquetage en cours — la premiere fois, Electron doit etre");
  console.log("telecharge (~90 Mo), ce qui peut prendre une minute.\n");

  let paths;
  try {
    paths = await packager({
    dir: ROOT,
    out: OUT,
    platform: "win32",
    arch: "x64",
    icon: ICON,
    overwrite: true,
    asar: { unpack: "**/assets/**" },
    ignore: IGNORE,
    /* Sans cela, le nom du dossier reprend « evergreen-client ». */
    name: "Oryven Client",
    appVersion: require(path.join(ROOT, "package.json")).version,
    win32metadata: {
      CompanyName: "Oryven",
      FileDescription: "Oryven Client — launcher Minecraft",
      ProductName: "Oryven Client",
      OriginalFilename: "Oryven Client.exe",
    },
    });
  } finally {
    /* Le manifeste a ete copie dans l'archive : il n'a plus a trainer dans le
       depot, ou il deriverait des sources a chaque modification. */
    fs.rmSync(manifestePath, { force: true });
  }

  for (const p of paths) {
    const exe = path.join(p, "Oryven Client.exe");
    console.log("\nApplication construite :");
    console.log("  " + p);
    console.log(fs.existsSync(exe)
      ? "  executable : " + exe
      : "  ATTENTION : executable introuvable dans ce dossier");
    verify(p);

    /* Apres verify() : le durcissement grave l'empreinte de l'archive, il
       vaut mieux avoir confirme d'abord que cette archive est complete. */
    if (fs.existsSync(exe)) await durcir(exe);
  }
})().catch((e) => {
  /* La cause la plus fréquente, et la plus mal dite.
   *
   * Si le launcher empaquete tourne, Windows verrouille son .exe et ses
   * bibliotheques : l'empaquetage ne peut pas effacer `dist/` et echoue sur
   * « EBUSY: resource busy or locked, rmdir ». Rien dans ce message ne dit
   * qu'il suffit de fermer la fenetre — on cherche un probleme de droits, un
   * antivirus, un disque plein. Le cas s'est produit ici meme.
   *
   * On ne se contente pas de nommer le fichier : on dit quoi faire. */
  const code = e && (e.code || "");
  if (code === "EBUSY" || code === "EPERM" || code === "EACCES") {
    console.error("\nEchec de l'empaquetage : « dist » est verrouille.");
    console.error("  Le launcher empaquete est probablement encore ouvert.");
    console.error("  Ferme « Oryven Client » puis relance `npm run dist`.");
    console.error("\n  (" + code + " sur " + (e.path || "dist") + ")");
    process.exit(1);
  }

  console.error("\nEchec de l'empaquetage : " + e.message);
  process.exit(1);
});
