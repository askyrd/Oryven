"use strict";

/**
 * Lance les tests PHP du relais (banque, relais, social, dgfo) et l'injection de
 * fautes, avec un PHP trouve tout seul.
 *
 *   node tools/test-php.js          npm run test:php
 *
 * PHP est cherche dans : la variable PHP, le PATH, puis le paquet winget
 * (winget install PHP.PHP.NTS.8.3). Le php.ini fourni par winget n'active
 * aucune extension : on en ecrit un, a part, qui ajoute SQLite, mbstring,
 * OpenSSL et curl. Rien n'est installe ni modifie sur la machine.
 */

const path = require("path");
const { spawnSync } = require("child_process");
const { preparer } = require("./php-env");

const ROOT = path.resolve(__dirname, "..");
const p = preparer();
if (!p) {
  console.log("test:php : aucun PHP trouve. Installe-le : winget install PHP.PHP.NTS.8.3");
  process.exit(2);
}
const { php, env } = p;

let echecs = 0;
const T = path.join(ROOT, "site", "plugins", "oryven", "tests");
for (const f of ["banque.test.php", "relais.test.php", "social.test.php", "dgfo.test.php"]) {
  const r = spawnSync(php, [path.join(T, f)], { env, encoding: "utf8" });
  const fin = (r.stdout + r.stderr).trim().split(/\r?\n/).filter((l) => /verifications|ECHEC|Fatal/.test(l)).slice(-6);
  console.log((r.status === 0 ? "ok     " : "ECHEC  ") + f + " — " + (fin.pop() || "").trim());
  if (r.status !== 0) { echecs++; fin.forEach((l) => console.log("         " + l.slice(0, 200))); }
}
const m = spawnSync(process.execPath, [path.join(T, "banque-fautes.cjs")], { env, encoding: "utf8" });
const derniere = m.stdout.trim().split(/\r?\n/).pop();
console.log((m.status === 0 && /toutes les fautes sont detectees/.test(derniere) ? "ok     " : "ECHEC  ") + "banque-fautes.cjs — " + derniere);
if (!/toutes les fautes sont detectees/.test(derniere)) echecs++;

p.nettoyer();
console.log(echecs ? "\n" + echecs + " suite(s) en echec" : "\nTous les tests PHP passent");
process.exit(echecs ? 1 : 0);
