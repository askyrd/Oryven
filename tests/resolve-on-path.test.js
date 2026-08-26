"use strict";

/* resolveOnPath() remplace l'ancien passage d'un nom nu ("javaw.exe",
   "java") a execFile pour detecter un Java par defaut.

   Sous Windows, un nom nu transmis a CreateProcess (ce que fait execFile
   sans chemin explicite) consulte le repertoire courant du launcher AVANT
   le PATH — un javaw.exe depose la, par exemple par un mod dans le dossier
   de jeu, aurait ete execute a la place du vrai Java. Ce test verifie que
   la resolution ne regarde QUE le PATH, jamais le repertoire courant. */

const fs = require("fs");
const os = require("os");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const { resolveOnPath } = require(ROOT + "/launcher.js");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "egpath-"));
const savedPath = process.env.PATH;
const savedCwd = process.cwd();

function ecrit(dir, name) {
  fs.mkdirSync(dir, { recursive: true });
  const p = path.join(dir, name);
  fs.writeFileSync(p, "faux binaire");
  return p;
}

(async () => {
  console.log("\n=== Trouve sur le PATH ===");
  {
    const dir = path.join(TMP, "reel-bin");
    const bin = ecrit(dir, "monoutil");
    process.env.PATH = dir;

    const r = resolveOnPath("monoutil");
    ok(r === bin, "chemin absolu renvoye : " + r);
  }

  console.log("\n=== Le repertoire courant n'est jamais consulte ===");
  {
    // Le binaire n'existe QUE dans le repertoire courant, jamais sur le
    // PATH. C'est exactement le scenario que l'ancien passage d'un nom nu
    // a execFile aurait laisse passer sous Windows.
    const cwdDir = path.join(TMP, "faux-cwd");
    ecrit(cwdDir, "javaw.exe");
    process.chdir(cwdDir);
    process.env.PATH = path.join(TMP, "vide-" + Date.now());

    const r = resolveOnPath("javaw.exe");
    ok(r === null, "aucune resolution via le repertoire courant : " + r);
  }

  console.log("\n=== Plusieurs dossiers sur le PATH : le premier qui contient le binaire gagne ===");
  {
    process.chdir(savedCwd);
    const premier = path.join(TMP, "premier");
    const second = path.join(TMP, "second");
    ecrit(second, "outilpartage");
    const binPremier = ecrit(premier, "outilpartage");

    process.env.PATH = [premier, second].join(path.delimiter);
    const r = resolveOnPath("outilpartage");
    ok(r === binPremier, "priorite au premier dossier du PATH : " + r);
  }

  console.log("\n=== Absent partout ===");
  {
    process.env.PATH = path.join(TMP, "premier");
    ok(resolveOnPath("n-existe-nulle-part") === null, "renvoie null proprement");
  }

  console.log("\n=== PATH vide ou degenere ===");
  {
    process.env.PATH = "";
    ok(resolveOnPath("quoi.exe") === null, "PATH vide : null, pas d'exception");

    process.env.PATH = path.delimiter + path.delimiter;
    ok(resolveOnPath("quoi.exe") === null, "segments vides ignores sans exception");
  }

  process.chdir(savedCwd);
  process.env.PATH = savedPath;
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch {}

  console.log("\n--- Erreurs ---");
  console.log(fails === 0 ? "  aucune" : "  " + fails);
  process.exit(fails === 0 ? 0 : 1);
})();
