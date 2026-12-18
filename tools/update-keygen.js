#!/usr/bin/env node
"use strict";

/**
 * Cree la paire de cles qui signe les mises a jour du launcher.
 *
 * Usage :  node tools/update-keygen.js [fichier-cle-privee]
 *
 * La cle PRIVEE est ecrite dans le fichier indique (par defaut
 * %USERPROFILE%\.oryven\update-signing.pem), jamais dans le depot, et le script
 * refuse d'ecraser une cle existante : en perdre une rend les launchers deja
 * installes incapables d'accepter la moindre mise a jour. La cle PUBLIQUE
 * (64 caracteres hexadecimaux) s'affiche : c'est elle qui va dans
 * core/CleMaj.js.
 *
 * Pour la CI : le contenu du fichier prive va dans le secret GitHub
 * ORYVEN_UPDATE_KEY. Sauvegarder aussi ce fichier ailleurs (gestionnaire de
 * mots de passe) : sans lui, il faudrait republier un launcher entier avec
 * une nouvelle cle publique.
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");

const cible = path.resolve(process.argv[2] || path.join(os.homedir(), ".oryven", "update-signing.pem"));
if (fs.existsSync(cible)) {
  console.error("Une cle existe deja : " + cible + "\nElle n'est pas ecrasee. Supprime-la toi-meme si tu veux vraiment en changer.");
  process.exit(1);
}

const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
fs.mkdirSync(path.dirname(cible), { recursive: true });
fs.writeFileSync(cible, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });

const brute = publicKey.export({ type: "spki", format: "der" }).subarray(-32).toString("hex");
console.log("Cle privee : " + cible);
console.log("Cle publique (a mettre dans core/CleMaj.js) :");
console.log(brute);
