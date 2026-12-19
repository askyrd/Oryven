"use strict";

/**
 * Trouve PHP et lui prepare un environnement qui marche, sans rien installer
 * ni modifier sur la machine.
 *
 * PHP est cherche dans : la variable PHP, le PATH, puis le paquet winget
 * (winget install PHP.PHP.NTS.8.3). Le php.ini livre par winget n'active
 * aucune extension : on en ecrit un, a part, qui ajoute SQLite, mbstring,
 * OpenSSL et curl, et on pointe OpenSSL sur sa configuration.
 *
 * Sert a `npm run test:php` et au test tests/banque-php.test.js.
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

function trouverPhp() {
  if (process.env.PHP && fs.existsSync(process.env.PHP)) return process.env.PHP;
  const quoi = spawnSync(process.platform === "win32" ? "where" : "which", ["php"], { encoding: "utf8" });
  if (quoi.status === 0 && quoi.stdout.trim()) return quoi.stdout.split(/\r?\n/)[0].trim();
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

/** @returns {{php:string, env:object, nettoyer:()=>void}|null} */
function preparer() {
  const php = trouverPhp();
  if (!php) return null;
  const env = Object.assign({}, process.env, { PHP: php });
  const dossier = path.dirname(php);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "oryven-php-"));
  /* Seulement si le php.ini du systeme n'apporte pas deja ce qu'il faut. */
  const exts = ["pdo_sqlite", "sqlite3", "mbstring", "openssl", "curl", "fileinfo", "gmp"];
  const ini = [
    'extension_dir="' + path.join(dossier, "ext").replace(/\\/g, "/") + '"',
    ...exts.map((e) => "extension=" + e),
    "memory_limit=512M",
    "date.timezone=UTC",
  ].join("\n") + "\n";
  const sonde = spawnSync(php, ["-r", 'echo extension_loaded("pdo_sqlite") && extension_loaded("openssl") ? "oui" : "non";'], { encoding: "utf8" });
  if (sonde.stdout !== "oui" && fs.existsSync(path.join(dossier, "ext"))) {
    fs.writeFileSync(path.join(tmp, "php.ini"), ini);
    env.PHPRC = tmp;
  }
  const cnf = path.join(dossier, "extras", "ssl", "openssl.cnf");
  if (!env.OPENSSL_CONF && fs.existsSync(cnf)) env.OPENSSL_CONF = cnf;
  return { php, env, nettoyer: () => { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* deja parti */ } } };
}

module.exports = { trouverPhp, preparer };
