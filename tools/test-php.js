"use strict";

/**
 * Lance les tests PHP du relais (banque, relais, social) et l'injection de
 * fautes, avec un PHP trouve tout seul.
 *
 *   node tools/test-php.js          npm run test:php
 *
 * PHP est cherche dans : la variable PHP, le PATH, puis le paquet winget
 * (winget install PHP.PHP.NTS.8.3). Le php.ini fourni par winget n'active
 * aucune extension : on en ecrit un, a part, qui ajoute SQLite, mbstring,
 * OpenSSL et curl. Rien n'est installe ni modifie sur la machine.
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");

function trouverPhp() {
  if (process.env.PHP && fs.existsSync(process.env.PHP)) return process.env.PHP;
  const quoi = spawnSync(process.platform === "win32" ? "where" : "which", ["php"], { encoding: "utf8" });
  if (quoi.status === 0) return quoi.stdout.split(/\r?\n/)[0].trim();
  const paquets = path.join(process.env.LOCALAPPDATA || "", "Microsoft", "WinGet", "Packages");
  try {
    for (const d of fs.readdirSync(paquets)) {
      if (!/^PHP\.PHP/.test(d)) continue;
      const exe = path.join(paquets, d, "php.exe");
      if (fs.existsSync(exe)) return exe;
    }
  } catch { /* pas de winget */ }
  return null;
}

const php = trouverPhp();
if (!php) {
  console.log("test:php : aucun PHP trouve. Installe-le : winget install PHP.PHP.NTS.8.3");
  process.exit(2);
}

const dossier = path.dirname(php);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "oryven-php-"));
const exts = ["pdo_sqlite", "sqlite3", "mbstring", "openssl", "curl", "fileinfo", "gmp"];
const ini = [
  'extension_dir="' + path.join(dossier, "ext").replace(/\\/g, "/") + '"',
  ...exts.map((e) => "extension=" + e),
  "memory_limit=512M",
  "date.timezone=UTC",
].join("\n") + "\n";
fs.writeFileSync(path.join(tmp, "php.ini"), ini);

const env = Object.assign({}, process.env, { PHPRC: tmp, PHP: php });
const cnf = path.join(dossier, "extras", "ssl", "openssl.cnf");
if (fs.existsSync(cnf)) env.OPENSSL_CONF = cnf;

let echecs = 0;
const T = path.join(ROOT, "site", "plugins", "oryven", "tests");
for (const f of ["banque.test.php", "relais.test.php", "social.test.php"]) {
  const r = spawnSync(php, [path.join(T, f)], { env, encoding: "utf8" });
  const fin = (r.stdout + r.stderr).trim().split(/\r?\n/).filter((l) => /verifications|ECHEC|Fatal/.test(l)).slice(-6);
  console.log((r.status === 0 ? "ok     " : "ECHEC  ") + f + " — " + (fin.pop() || "").trim());
  if (r.status !== 0) { echecs++; fin.forEach((l) => console.log("         " + l.slice(0, 200))); }
}
const m = spawnSync(process.execPath, [path.join(T, "banque-fautes.cjs")], { env, encoding: "utf8" });
const derniere = m.stdout.trim().split(/\r?\n/).pop();
console.log((m.status === 0 && /toutes les fautes sont detectees/.test(derniere) ? "ok     " : "ECHEC  ") + "banque-fautes.cjs — " + derniere);
if (!/toutes les fautes sont detectees/.test(derniere)) echecs++;

fs.rmSync(tmp, { recursive: true, force: true });
console.log(echecs ? "\n" + echecs + " suite(s) en echec" : "\nTous les tests PHP passent");
process.exit(echecs ? 1 : 0);
