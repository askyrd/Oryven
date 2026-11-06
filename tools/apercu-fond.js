"use strict";

/**
 * Rend le decor du menu hors du jeu, et renvoie ce qu'il coute.
 *
 * ------------------------------------------------------------------------
 * A quoi ca sert
 * ------------------------------------------------------------------------
 *
 * `FondEverGreen` dessine le paysage du menu en jeu. C'est du code, pas une
 * image : sans cet outil, la seule maniere de le juger serait de lancer
 * Minecraft, et en attendant il faudrait croire sur parole celui qui l'a
 * ecrit. Les ailes et les quarante-huit compagnons ont deja ete livres de
 * cette facon, et ils attendent encore un regard.
 *
 * Ici, une image sort en quelques secondes, a la taille qu'on veut et a
 * l'instant qu'on veut de l'animation. Le decor n'est pas reimplemente : le
 * fichier des mods est appele tel quel, avec un autre pinceau.
 *
 *   node tools/apercu-fond.js                      planche par defaut
 *   node tools/apercu-fond.js --out dossier/       ou ecrire
 *   node tools/apercu-fond.js 1280 720 4000        une seule image
 *
 * ------------------------------------------------------------------------
 * Sans JDK
 * ------------------------------------------------------------------------
 *
 * Il en faut un, et `estDisponible()` le dit sans detour plutot que de
 * produire une image vide. `tests/fond-menu.test.js` s'en sert pour
 * annoncer qu'une mesure n'a PAS eu lieu, au lieu de passer en silence.
 */

const fs = require("fs");
const path = require("path");
const os = require("os");
const { spawnSync } = require("child_process");

const RACINE = path.resolve(__dirname, "..");

/* Les sources partagees sont prises dans l'arbre 1.8.9. Les deux arbres les
   ont a l'identique — `tests/fond-menu.test.js` le verifie octet pour octet
   — et en designer un seul evite d'avoir a choisir ici. */
const SRC_MODS = path.join(RACINE, "mods-source/src/main/java");
const SRC_OUTIL = path.join(RACINE, "tools/java");

function quel(bin) {
  const cmd = process.platform === "win32" ? "where" : "which";
  return spawnSync(cmd, [bin], { stdio: "ignore" }).status === 0;
}

function estDisponible() {
  return quel("javac") && quel("java");
}

let dossierClasses = null;

/**
 * Compile une fois par processus, dans un dossier temporaire.
 *
 * `--release 8` n'est pas decoratif : l'arbre 1.8.9 compile en bytecode 8
 * (voir mods-source/build.gradle), et compiler ici en 21 laisserait passer
 * une construction de langage que le mod refuserait ensuite. Mieux vaut
 * l'apprendre de cet outil, en trois secondes, que du build.
 */
function compiler() {
  if (dossierClasses) return dossierClasses;

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "evergreen-fond-"));
  const r = spawnSync("javac", [
    "--release", "8", "-nowarn",
    "-d", tmp,
    "-sourcepath", SRC_OUTIL + path.delimiter + SRC_MODS,
    path.join(SRC_OUTIL, "fr/evergreen/mods/screen/ApercuFond.java"),
  ], { encoding: "utf8" });

  if (r.status !== 0) {
    throw new Error("javac a refuse le decor :\n" + (r.stderr || r.stdout || ""));
  }
  dossierClasses = tmp;
  return tmp;
}

/**
 * Rend une image, ou compte seulement.
 *
 * Renvoie { rects, empreinte, fichier }. L'empreinte depend de chaque
 * rectangle et de son ordre : deux rendus de meme empreinte sont deux images
 * identiques, ce qui permet de verifier une animation sans comparer des
 * pixels.
 */
function rendre(opts) {
  const o = opts || {};
  const largeur = o.largeur || 1280;
  const hauteur = o.hauteur || 720;
  const temps = o.temps || 0;
  const compteSeul = o.fichier == null;

  const classes = compiler();
  const args = ["-cp", classes, "fr.evergreen.mods.screen.ApercuFond"];
  if (compteSeul) args.push("--compte-seul");
  args.push(compteSeul ? "-" : o.fichier, String(largeur), String(hauteur), String(temps));

  const r = spawnSync("java", args, { encoding: "utf8" });
  if (r.status !== 0) {
    throw new Error("le rendu a echoue :\n" + (r.stderr || r.stdout || ""));
  }

  const sortie = String(r.stdout || "").trim();
  const rects = /rects=(\d+)/.exec(sortie);
  const plafond = /plafond=(\d+)/.exec(sortie);
  const emp = /empreinte=([0-9a-f]+)/.exec(sortie);
  if (!rects || !plafond || !emp) {
    throw new Error("sortie du rendu illisible : " + sortie);
  }

  return {
    rects: Number(rects[1]),
    plafond: Number(plafond[1]),
    empreinte: emp[1],
    fichier: compteSeul ? null : o.fichier,
    ligne: sortie,
  };
}

module.exports = { estDisponible, rendre };

/* ---------------------------------------------------------------------- */

if (require.main === module) {
  if (!estDisponible()) {
    console.error("Il faut un JDK (javac et java) pour rendre le decor.");
    process.exit(1);
  }

  const args = process.argv.slice(2);
  let out = path.join(RACINE, "tools/apercus");
  const iOut = args.indexOf("--out");
  if (iOut >= 0) { out = path.resolve(args[iOut + 1]); args.splice(iOut, 2); }
  fs.mkdirSync(out, { recursive: true });

  if (args.length >= 2) {
    const largeur = Number(args[0]), hauteur = Number(args[1]);
    const temps = args.length > 2 ? Number(args[2]) : 0;
    const f = path.join(out, "fond-" + largeur + "x" + hauteur + "-t" + temps + ".png");
    console.log(rendre({ largeur, hauteur, temps, fichier: f }).ligne);
  } else {
    /* La planche par defaut : trois tailles, et deux instants pour la plus
       courante — sans deux instants, rien ne montre que le decor bouge. */
    const plan = [
      [854, 480, 0], [1280, 720, 0], [1280, 720, 5200], [1920, 1080, 0],
    ];
    for (const [largeur, hauteur, temps] of plan) {
      const f = path.join(out, "fond-" + largeur + "x" + hauteur + "-t" + temps + ".png");
      console.log(rendre({ largeur, hauteur, temps, fichier: f }).ligne);
    }
    console.log("\nEcrit dans " + out);
  }
}
