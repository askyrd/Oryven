"use strict";

/**
 * Lance les tests PHP de la Banque (site/plugins/oryven/tests/banque.test.php)
 * quand un PHP est disponible : variable PHP, sinon `php` dans le PATH.
 * Sans PHP sur la machine, le test se declare saute, il ne ment pas.
 */

const { spawnSync } = require("child_process");
const path = require("path");

const php = process.env.PHP || "php";
const essai = spawnSync(php, ["-v"], { encoding: "utf8" });
if (essai.error || essai.status !== 0) {
  console.log("banque-php : SAUTE (aucun PHP ; poser PHP=chemin/vers/php pour l'executer)");
  process.exit(0);
}
const r = spawnSync(php, [path.join(__dirname, "..", "site", "plugins", "oryven", "tests", "banque.test.php")],
  { encoding: "utf8", env: process.env, timeout: 120000 });
process.stdout.write(r.stdout || "");
process.stderr.write(r.stderr || "");
console.log("banque-php : " + (r.status === 0 ? "ok" : "ECHEC"));
process.exit(r.status === 0 ? 0 : 1);
