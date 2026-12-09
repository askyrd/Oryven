"use strict";

/**
 * L'autocontrole d'integrite du launcher.
 *
 * On construit un faux arbre de launcher dans un dossier temporaire, on grave
 * son manifeste, puis on verifie que :
 *   - un arbre intact est declare intact ;
 *   - un octet change dans un fichier surveille est vu (modifie) ;
 *   - un fichier surveille supprime est vu (manquant) ;
 *   - un module de code glisse apres coup est vu (ajoute) ;
 *   - toucher une ressource (assets) ne declenche rien ;
 *   - le manifeste reel du depot, grave sur les sources, se verifie vrai.
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const assert = require("assert");

const Integrite = require("../core/Integrite");

let passed = 0;
let fails = 0;
function ok(cond, label) {
  if (cond) { passed++; console.log("  ok     " + label); }
  else { fails++; console.log("  ECHEC  " + label); }
}

function terrain() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "integrite-"));
  fs.mkdirSync(path.join(dir, "core"), { recursive: true });
  fs.mkdirSync(path.join(dir, "renderer"), { recursive: true });
  fs.mkdirSync(path.join(dir, "assets"), { recursive: true });
  fs.writeFileSync(path.join(dir, "main.js"), "console.log('a');\n");
  fs.writeFileSync(path.join(dir, "preload.js"), "// pont\n");
  fs.writeFileSync(path.join(dir, "launcher.js"), "module.exports = {};\n");
  fs.writeFileSync(path.join(dir, "core", "Banque.js"), "// banque\n");
  fs.writeFileSync(path.join(dir, "renderer", "app.js"), "// ui\n");
  fs.writeFileSync(path.join(dir, "renderer", "index.html"), "<!doctype html>\n");
  fs.writeFileSync(path.join(dir, "assets", "fond.png"), "octets binaires");
  return dir;
}

console.log("=== Un arbre intact est declare intact ===");
{
  const dir = terrain();
  const m = Integrite.fabriquerManifeste(dir, "1.0.0");
  ok(Object.keys(m.fichiers).length === 6, "6 fichiers de code surveilles (hors assets) : " + Object.keys(m.fichiers).length);
  ok(!("assets/fond.png" in m.fichiers), "une ressource n'entre pas dans le manifeste");
  const v = Integrite.verifier(dir, m);
  ok(v.ok, "arbre non touche : ok");
}

console.log("\n=== Un octet change est vu ===");
{
  const dir = terrain();
  const m = Integrite.fabriquerManifeste(dir, "1.0.0");
  fs.writeFileSync(path.join(dir, "main.js"), "console.log('a'); /* triche */\n");
  const v = Integrite.verifier(dir, m);
  ok(!v.ok && v.modifies.includes("main.js"), "main.js modifie est signale : " + v.modifies.join(","));
}

console.log("\n=== Un fichier surveille supprime est vu ===");
{
  const dir = terrain();
  const m = Integrite.fabriquerManifeste(dir, "1.0.0");
  fs.rmSync(path.join(dir, "core", "Banque.js"));
  const v = Integrite.verifier(dir, m);
  ok(!v.ok && v.manquants.includes("core/Banque.js"), "core/Banque.js manquant est signale");
}

console.log("\n=== Un module glisse apres coup est vu ===");
{
  const dir = terrain();
  const m = Integrite.fabriquerManifeste(dir, "1.0.0");
  fs.writeFileSync(path.join(dir, "core", "KillAura.js"), "// injecte\n");
  const v = Integrite.verifier(dir, m);
  ok(!v.ok && v.ajoutes.includes("core/KillAura.js"), "un .js ajoute sous core/ est signale : " + v.ajoutes.join(","));
}

console.log("\n=== Toucher une ressource ne declenche rien ===");
{
  const dir = terrain();
  const m = Integrite.fabriquerManifeste(dir, "1.0.0");
  fs.writeFileSync(path.join(dir, "assets", "fond.png"), "autres octets, image changee");
  const v = Integrite.verifier(dir, m);
  ok(v.ok, "une image modifiee ne bloque pas le lancement");
}

console.log("\n=== Le manifeste des vraies sources se verifie vrai ===");
{
  const racine = path.join(__dirname, "..");
  const m = Integrite.fabriquerManifeste(racine, "test");
  ok(Object.keys(m.fichiers).length > 20, "le launcher reel expose plus de 20 fichiers surveilles : " + Object.keys(m.fichiers).length);
  ok("main.js" in m.fichiers && "launcher.js" in m.fichiers && "core/Integrite.js" in m.fichiers,
     "les fichiers du coeur y figurent");
  const v = Integrite.verifier(racine, m);
  ok(v.ok, "les sources telles quelles passent leur propre manifeste");
}

console.log("\n--- Erreurs ---");
console.log(fails === 0 ? "  aucune" : "  " + fails);
assert.strictEqual(fails, 0, fails + " test(s) d'integrite en echec");
