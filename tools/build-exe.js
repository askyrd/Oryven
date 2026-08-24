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
 * autonome contenant « EverGreen Client.exe » : il embarque sa propre copie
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
  /^\/mods-source($|\/)/,
  /^\/renderer-v1-backup($|\/)/,
  /^\/tests($|\/)/,
  /^\/tools($|\/)/,
  /^\/build($|\/)/,
  /^\/\.git($|\/)/,
  /^\/[^/]*\.md$/i,
  /^\/package-lock\.json$/,
  /^\/setup\.js$/,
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
  console.log("  verification : les modules charges au demarrage sont presents");
}

(async () => {
  if (!fs.existsSync(ICON)) {
    console.error("Icone absente : " + ICON);
    process.exit(1);
  }

  console.log("Empaquetage en cours — la premiere fois, Electron doit etre");
  console.log("telecharge (~90 Mo), ce qui peut prendre une minute.\n");

  const paths = await packager({
    dir: ROOT,
    out: OUT,
    platform: "win32",
    arch: "x64",
    icon: ICON,
    overwrite: true,
    asar: { unpack: "**/assets/**" },
    ignore: IGNORE,
    /* Sans cela, le nom du dossier reprend « evergreen-client ». */
    name: "EverGreen Client",
    appVersion: require(path.join(ROOT, "package.json")).version,
    win32metadata: {
      CompanyName: "EverGreen",
      FileDescription: "EverGreen Client — launcher Minecraft",
      ProductName: "EverGreen Client",
      OriginalFilename: "EverGreen Client.exe",
    },
  });

  for (const p of paths) {
    const exe = path.join(p, "EverGreen Client.exe");
    console.log("\nApplication construite :");
    console.log("  " + p);
    console.log(fs.existsSync(exe)
      ? "  executable : " + exe
      : "  ATTENTION : executable introuvable dans ce dossier");
    verify(p);
  }
})().catch((e) => {
  console.error("\nEchec de l'empaquetage : " + e.message);
  process.exit(1);
});
