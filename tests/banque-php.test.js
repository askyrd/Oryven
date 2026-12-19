"use strict";

/**
 * Lance les tests PHP de la Banque (site/plugins/oryven/tests/banque.test.php)
 * quand un PHP est disponible (voir tools/php-env.js : variable PHP, PATH, winget).
 * Sans PHP sur la machine, le test se declare saute, il ne ment pas.
 */

const { spawnSync } = require("child_process");
const path = require("path");

const { preparer } = require("../tools/php-env");
const p = preparer();
if (!p) {
  console.log("banque-php : SAUTE (aucun PHP ; winget install PHP.PHP.NTS.8.3, ou poser PHP=chemin/vers/php)");
  process.exit(0);
}
const php = p.php;
const r = spawnSync(php, [path.join(__dirname, "..", "site", "plugins", "oryven", "tests", "banque.test.php")],
  { encoding: "utf8", env: p.env, timeout: 120000 });
p.nettoyer();
process.stdout.write(r.stdout || "");
process.stderr.write(r.stderr || "");
console.log("banque-php : " + (r.status === 0 ? "ok" : "ECHEC"));
process.exit(r.status === 0 ? 0 : 1);
