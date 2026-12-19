"use strict";

/* Packs de textures de serveur : un zip tronque est retire, un zip entier non. */

const fs = require("fs");
const os = require("os");
const path = require("path");
const zlib = require("zlib");
const { nettoyerPacksIncomplets, inspecter } = require("../core/PacksServeur");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

/* Un vrai zip minimal : un fichier « pack.mcmeta » stocke (sans compression). */
function fabriquerZip(contenu) {
  const nom = Buffer.from("pack.mcmeta");
  const data = Buffer.from(contenu);
  const crc = zlib.crc32 ? zlib.crc32(data) : 0;
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4);
  local.writeUInt32LE(crc >>> 0, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(nom.length, 26);
  const partie1 = Buffer.concat([local, nom, data]);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6);
  central.writeUInt32LE(crc >>> 0, 16); central.writeUInt32LE(data.length, 20); central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(nom.length, 28);
  const centrale = Buffer.concat([central, nom]);
  const fin = Buffer.alloc(22);
  fin.writeUInt32LE(0x06054b50, 0); fin.writeUInt16LE(1, 8); fin.writeUInt16LE(1, 10);
  fin.writeUInt32LE(centrale.length, 12); fin.writeUInt32LE(partie1.length, 16);
  return Buffer.concat([partie1, centrale, fin]);
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "oryven-packs-"));
const dir = path.join(tmp, "server-resource-packs");
fs.mkdirSync(dir);
const vieux = Date.now() - 60 * 60 * 1000;
const poser = (nom, buf, mtime) => {
  const f = path.join(dir, nom);
  fs.writeFileSync(f, buf);
  const t = new Date(mtime);
  fs.utimesSync(f, t, t);
  return f;
};

try {
  console.log("\n=== Reconnaitre un zip tronque ===");
  const entier = fabriquerZip("{\"pack\":{\"pack_format\":1,\"description\":\"x\"}}");
  const f1 = poser("entier.zip", entier, vieux);
  ok(inspecter(f1, entier.length).complet === true, "un zip entier est complet");
  const coupe = entier.subarray(0, entier.length - 30);
  const f2 = poser("coupe.zip", coupe, vieux);
  ok(inspecter(f2, coupe.length).complet === false, "un zip coupe avant son index est incomplet");
  const moitie = entier.subarray(0, Math.floor(entier.length / 2));
  const f3 = poser("moitie.zip", moitie, vieux);
  ok(inspecter(f3, moitie.length).complet === false, "un zip a moitie telecharge est incomplet");

  console.log("\n=== Le menage avant lancement ===");
  poser("sans-extension-coupe", coupe, vieux);               // 1.21 : nom = hash, pas d'extension
  poser("sans-extension-entier", entier, vieux);
  poser("autre.bin", Buffer.from("pas un zip du tout"), vieux);
  poser("en-cours.zip", coupe, Date.now());                  // peut-etre en train d'arriver
  poser("reste.zip.part", Buffer.from("PK1234"), vieux);
  const r = nettoyerPacksIncomplets(tmp);
  const reste = fs.readdirSync(dir).sort();
  ok(r.retires.sort().join() === "coupe.zip,moitie.zip,reste.zip.part,sans-extension-coupe",
    "retires : " + r.retires.sort().join(", "));
  ok(reste.includes("entier.zip") && reste.includes("sans-extension-entier"), "les packs entiers restent");
  ok(reste.includes("autre.bin"), "un fichier qui n'est pas un zip n'est pas touche");
  ok(reste.includes("en-cours.zip"), "un fichier ecrit il y a moins de 2 minutes n'est pas touche");
  ok(nettoyerPacksIncomplets(path.join(tmp, "absent")).ok === true, "un dossier absent ne leve pas");
  ok(nettoyerPacksIncomplets("").ok === true, "un chemin vide ne leve pas");

  console.log("\n=== Branchement ===");
  const lanceur = fs.readFileSync(path.join(__dirname, "..", "launcher.js"), "utf8");
  ok(/nettoyerPacksIncomplets\(gameDir\)/.test(lanceur), "launcher.js nettoie avant chaque lancement");
  ok(/Telechargement incomplet\. Nouvelle tentative/.test(lanceur), "le joueur est prevenu");
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log(fails ? "\n" + fails + " test(s) en echec" : "\nTous les tests passent");
process.exit(fails ? 1 : 0);
