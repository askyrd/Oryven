#!/usr/bin/env node
"use strict";

/**
 * setup.js — mise en route complete, en une commande.
 *
 * ------------------------------------------------------------------------
 * Pourquoi ce script
 * ------------------------------------------------------------------------
 *
 * Faire fonctionner les mods demandait jusqu'ici une suite d'etapes
 * manuelles, dont chacune pouvait echouer en silence : construire le jar,
 * le copier au bon endroit, installer Fabric, verifier la version. Une
 * seule oubliee et le jeu se lancait en vanilla, sans le moindre message.
 *
 * Ce script enchaine ces etapes et **dit precisement laquelle a echoue**,
 * plutot que de laisser deviner.
 *
 * Il ne remplace pas le launcher : il prepare ce que le launcher ne peut
 * pas produire lui-meme, faute d'un acces reseau aux depots Fabric au
 * moment de sa distribution.
 *
 *     node setup.js
 */

const { execFileSync, spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const ROOT = __dirname;
const MODS_SRC = path.join(ROOT, "mods-source");
const MODS_OUT = path.join(ROOT, "assets", "mods");

let failed = false;

/* ---------------------------------------------------------------- */

const step = (n, label) => console.log(`\n[${n}] ${label}`);
const ok = (msg) => console.log("    " + msg);
const warn = (msg) => console.log("    ! " + msg);
const fail = (msg) => { console.log("    x " + msg); failed = true; };

/* ---------------------------------------------------------------- */

step(1, "Java");
{
  let version = null;
  try {
    // java -version ecrit sur la sortie d'erreur, pas la sortie standard.
    const r = spawnSync("java", ["-version"], { encoding: "utf8" });
    const out = (r.stderr || "") + (r.stdout || "");
    const m = out.match(/version "?(\d+)/);
    if (m) version = parseInt(m[1], 10);
  } catch { /* java absent */ }

  if (version === null) {
    fail("Java introuvable. Installe le JDK 21 : "
       + "https://adoptium.net/temurin/releases/?version=21");
  } else if (version < 21) {
    fail(`Java ${version} trouve, mais le JDK 21 est requis pour construire les mods.`);
  } else {
    ok(`Java ${version} — convient.`);
  }
}

/* ---------------------------------------------------------------- */

step(2, "Coherence du projet");
{
  const r = spawnSync("python3", [path.join(MODS_SRC, "tools", "check-mods.py")],
                      { cwd: MODS_SRC, encoding: "utf8" });

  if (r.error) {
    warn("python3 absent — verification structurelle sautee.");
  } else if (r.status !== 0) {
    fail("Verification echouee :\n" + (r.stdout || r.stderr));
  } else {
    const line = (r.stdout || "").split("\n").find((l) => l.includes("Compilation"));
    ok(line ? line.trim() : "structure verifiee");
  }
}

/* ---------------------------------------------------------------- */

if (!failed) {
  step(3, "Construction du jar des mods");
  const gradlew = process.platform === "win32" ? "gradlew.bat" : "./gradlew";

  console.log("    Premiere execution : telechargement de Gradle, Minecraft et");
  console.log("    des bibliotheques Fabric. Comptez cinq a quinze minutes.\n");

  const r = spawnSync(gradlew, ["build", "--console=plain"], {
    cwd: MODS_SRC, encoding: "utf8", stdio: "inherit", shell: process.platform === "win32",
  });

  if (r.status !== 0) {
    fail("Le build a echoue. Causes frequentes :");
    console.log("      - reseau : les depots maven.fabricmc.net et");
    console.log("        libraries.minecraft.net doivent etre joignables");
    console.log("      - une signature d'API Minecraft differente de celle attendue :");
    console.log("        voir le tableau dans mods-source/BUILD.md");
    console.log("      - si le blocage vient de PlayerCapeMixin, retire-le de");
    console.log("        src/main/resources/evergreen.mixins.json : tout le reste");
    console.log("        continue de fonctionner, seule la cape disparait");
  } else {
    ok("Build reussi.");
  }
}

/* ---------------------------------------------------------------- */

/* Le titre n'est affiche que si l'etape a lieu : annoncer une etape puis ne
   rien afficher dessous laisse croire qu'elle a echoue en silence. */
if (!failed) {
  step(4, "Installation du jar");
  const libs = path.join(MODS_SRC, "build", "libs");
  let jar = null;

  try {
    // On ecarte -sources et -dev : ces jars ne sont pas remappes et Fabric
    // les refuserait. Les copier donnerait un jeu qui refuse de demarrer.
    const found = fs.readdirSync(libs)
      .filter((f) => f.endsWith(".jar"))
      .filter((f) => !/-(sources|dev|shadow)\.jar$/i.test(f))
      .sort();
    if (found.length) jar = path.join(libs, found[found.length - 1]);
  } catch { /* dossier absent */ }

  if (!jar) {
    fail("Aucun jar exploitable dans " + libs);
  } else {
    fs.mkdirSync(MODS_OUT, { recursive: true });

    // Les versions precedentes sont retirees : deux jars EverGreen cote a
    // cote font echouer Fabric sur un conflit d'identifiant de mod.
    for (const f of fs.readdirSync(MODS_OUT)) {
      if (/^evergreen-mods.*\.jar$/i.test(f)) fs.rmSync(path.join(MODS_OUT, f));
    }

    fs.copyFileSync(jar, path.join(MODS_OUT, path.basename(jar)));
    ok("Installe : " + path.basename(jar));
  }
}

/* ---------------------------------------------------------------- */

console.log("\n" + "=".repeat(64));

if (failed) {
  console.log("\nMise en route interrompue. Corrige le point signale ci-dessus,");
  console.log("puis relance : node setup.js\n");
  process.exit(1);
}

console.log(`
Mise en route terminee.

Il reste a faire depuis le launcher :

  1. npm start
  2. Choisis une version 1.20 ou plus recente.
     Les mods utilisent des classes du jeu absentes avant — l'ecran Mods
     l'indique pour chaque version.
  3. Ecran Mods, bouton « Installer Fabric ».
     Le jar sera copie dans le dossier de jeu au passage.
  4. Active les mods voulus, equipe tes cosmetiques, puis JOUER.

Pour les shaders : ecran Shaders. Il faut Iris dans le dossier mods —
le launcher ne l'installe pas, sa licence LGPL imposerait des obligations
de redistribution.

Le badge EverGreen fonctionne des maintenant : le launcher fait tourner
l'API de presence. Avec cette API locale tu vois ton propre badge ; pour
voir celui des autres joueurs, il faut une API partagee, dont l'adresse se
renseigne dans les Options.
`);
