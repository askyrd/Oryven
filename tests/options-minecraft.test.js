"use strict";

/* Le panneau « Options Minecraft » : ce qu'on lit, ce qu'on valide, ce qu'on ecrit. */

const fs = require("fs");
const os = require("os");
const path = require("path");
const O = require("../core/OptionsJeu");

let erreurs = 0;
const ok = (c, l) => { console.log((c ? "  ok     " : "  ECHEC  ") + l); if (!c) erreurs++; };

const d = fs.mkdtempSync(path.join(os.tmpdir(), "oryven-opt-"));
const f = path.join(d, "options.txt");
try {
  console.log("\n=== Fichier absent ===");
  ok(O.lireOptions(d).existe === false, "pas de fichier : rien d'invente");
  ok(O.poserOptions(d, { renderDistance: 12 }).cree === true, "le fichier est cree avec la seule ligne posee");
  ok(fs.readFileSync(f, "latin1") === "renderDistance:12\n", "contenu exact");

  console.log("\n=== Le reste du fichier ne bouge pas ===");
  const original = "version:3700\r\nlang:fr_fr\r\nchat:\"é\"\r\nfov:0.0\r\nrenderDistance:8\r\nkey_key.jump:key.keyboard.space\r\nfov:0.5\r\n";
  fs.writeFileSync(f, Buffer.from(original, "latin1"));
  const avant = fs.readFileSync(f);
  const r = O.poserOptions(d, { fov: 90, renderDistance: 16, enableVsync: true });
  ok(r.ok && r.change, "ecriture acceptee");
  const apres = fs.readFileSync(f, "latin1");
  ok(apres === "version:3700\r\nlang:fr_fr\r\nchat:\"é\"\r\nfov:0.5\r\nrenderDistance:16\r\nkey_key.jump:key.keyboard.space\r\nenableVsync:true\r\n",
    "fov 90 = 0.5, doublon retire, ligne ajoutee, CRLF et accents conserves");
  ok(Buffer.compare(avant, fs.readFileSync(f)) !== 0 && fs.readFileSync(f).includes(Buffer.from([0xe9])), "l'accent reste un seul octet (pas de re-encodage)");
  ok(O.poserOptions(d, { fov: 90 }).change === false, "meme valeur : aucune ecriture");

  console.log("\n=== Lecture ===");
  const l = O.lireOptions(d).valeurs;
  ok(l.fov === 90 && l.renderDistance === 16 && l.enableVsync === true, "relu en unites du panneau (fov en degres)");
  ok(!("version" in l) && !("key_key.jump" in l), "les cles hors panneau ne sortent pas");
  ok(l.lang === "fr_fr", "la langue du jeu est lue (« lang »)");
  fs.writeFileSync(f, "renderDistance:999\r\nmaxFps:abc\r\nbobView:peut-etre\r\ngamma:\"0.5\"\r\n");
  const h = O.lireOptions(d).valeurs;
  ok(Object.keys(h).join() === "gamma" && h.gamma === 0.5, "valeurs hors bornes ou illisibles ignorees, guillemets toleres");

  console.log("\n=== Validation ===");
  for (const [p, nom] of [
    [{ renderDistance: 1 }, "distance trop petite"], [{ renderDistance: 33 }, "distance trop grande"],
    [{ renderDistance: 8.5 }, "distance non entiere"], [{ renderDistance: "12" }, "chaine au lieu d'un nombre"],
    [{ fov: 29 }, "fov < 30"], [{ fov: 111 }, "fov > 110"], [{ gamma: 1.1 }, "gamma > 1"],
    [{ enableVsync: "true" }, "booleen en chaine"], [{ useVbo: true }, "cle hors schema"],
    [{ "a:b": 1 }, "cle forgee"], [{ renderDistance: NaN }, "NaN"], [{ renderDistance: Infinity }, "Infinity"],
    [{ renderDistance: 12, maxFps: 5 }, "un seul refus invalide tout le lot"],
  ]) {
    const avantTxt = fs.readFileSync(f, "latin1");
    const x = O.poserOptions(d, p);
    ok(x.ok === false && fs.readFileSync(f, "latin1") === avantTxt, "refuse, fichier intact : " + nom);
  }
  ok(O.poserOptions(d, null).ok === false && O.poserOptions(d, []).ok === false, "corps vide ou tableau refuse");
  ok(O.poserLignes(d, { "x\ny": "1" }).ok === false && O.poserLignes(d, { a: "1\nb:2" }).ok === false, "aucune injection de ligne");

  console.log("\n=== Formats comme Java ===");
  O.poserOptions(d, { gamma: 1, mouseSensitivity: 0.3, soundCategory_master: 0.1 + 0.2, fov: 70, maxFps: 260 });
  const t = fs.readFileSync(f, "latin1");
  ok(/gamma:1\.0\b/.test(t) && /mouseSensitivity:0\.3\b/.test(t) && /soundCategory_master:0\.3\b/.test(t) && /fov:0\.0\b/.test(t) && /maxFps:260\b/.test(t),
    "1.0, 0.3, 0.3 (pas 0.30000000000000004), fov 70 = 0.0, 260");
  ok(O.poserOptions(d, { fov: 30 }).ok && /fov:-1\.0\b/.test(fs.readFileSync(f, "latin1")), "fov 30 = -1.0");
  console.log("\n=== Les reglages ajoutes (son, controles, chat, accessibilite, langue) ===");
  fs.writeFileSync(f, "lang:fr_fr\r\n");
  ok(O.poserOptions(d, { soundCategory_music: 0, chatOpacity: 0.5, narrator: 2, invertYMouse: true, lang: "en_us", glintStrength: 0, ao: 2 }).ok, "un lot de reglages varies est accepte");
  const n = fs.readFileSync(f, "latin1");
  ok(/soundCategory_music:0\.0\b/.test(n) && /chatOpacity:0\.5\b/.test(n) && /narrator:2\b/.test(n) && /invertYMouse:true/.test(n) && /lang:en_us/.test(n) && /glintStrength:0\.0\b/.test(n) && /ao:2\b/.test(n), "ecrits au format du jeu");
  ok(O.poserOptions(d, { ao: true }).ok && /ao:true/.test(fs.readFileSync(f, "latin1")), "ao accepte aussi un booleen (1.14+)");
  const rl = O.lireOptions(d).valeurs;
  ok(rl.lang === "en_us" && rl.ao === true && rl.narrator === 2 && rl.glintStrength === 0, "relus tels quels");
  for (const [p, nom] of [[{ lang: "fr" }, "langue mal formee"], [{ lang: "fr_fr\nx:1" }, "injection par la langue"], [{ narrator: 4 }, "narrateur hors bornes"], [{ ao: 3 }, "ao hors bornes"], [{ chatOpacity: 2 }, "opacite hors bornes"], [{ soundCategory_music: "1" }, "volume en chaine"]]) {
    ok(O.poserOptions(d, p).ok === false, "refuse : " + nom);
  }
  console.log("\n=== Graphismes : nuages, plein ecran, simulation, balancement ===");
  fs.writeFileSync(f, "bobView:true\r\n");
  ok(O.poserOptions(d, { fullscreen: true, simulationDistance: 8, bobView: false, renderClouds: '"fast"' }).ok, "un lot de reglages graphiques");
  const g = fs.readFileSync(f, "latin1");
  ok(/fullscreen:true/.test(g) && /simulationDistance:8\b/.test(g) && /bobView:false/.test(g) && /renderClouds:"fast"/.test(g) && !/viewBobbing/.test(g), "ecrits sous les cles du jeu (bobView, pas viewBobbing)");
  const rg = O.lireOptions(d).valeurs;
  ok(rg.renderClouds === "fast" && rg.simulationDistance === 8 && rg.fullscreen === true, "relus sans les guillemets");
  ok(O.poserOptions(d, { renderClouds: "false" }).ok && /renderClouds:false/.test(fs.readFileSync(f, "latin1")), "nuages sans guillemets (avant la 1.19)");
  for (const [p, nom] of [[{ renderClouds: "beaucoup" }, "nuages inconnus"], [{ simulationDistance: 4 }, "simulation trop courte"], [{ renderClouds: 'true"\nx:1' }, "injection par les nuages"]]) {
    ok(O.poserOptions(d, p).ok === false, "refuse : " + nom);
  }
} finally {
  fs.rmSync(d, { recursive: true, force: true });
}
console.log("\n--- Erreurs ---\n  " + (erreurs || "aucune"));
process.exit(erreurs ? 1 : 0);
