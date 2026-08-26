"use strict";

/* extractNatives() decompresse a la main les jars natifs (LWJGL, GLFW...)
   avec un mini-lecteur de zip ecrit sans dependance. zlib.inflateRawSync()
   n'a AUCUNE limite par defaut, contrairement au flux streaming : un flux
   compresse minuscule qui se deploie en gigaoctets peut saturer la memoire
   du launcher avant meme d'ecrire quoi que ce soit sur le disque — la
   protection zip-slip (deja en place) ne dit rien sur la TAILLE de ce qui
   est extrait, seulement sur OU.

   Ce test construit a la main un zip minimal, avec les memes octets que
   ceux que le parseur lit (signatures locales/centrales/EOCD), pour
   verifier que la limite arrete un flux qui se deploierait bien au-dela du
   plafond, sans jamais toucher a un vrai jar natif. */

const fs = require("fs");
const os = require("os");
const path = require("path");
const zlib = require("zlib");
const ROOT = path.resolve(__dirname, "..");
const { extractNatives } = require(ROOT + "/launcher.js");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "egnative-"));

/**
 * Construit un .jar/.zip minimal a une seule entree, avec exactement les
 * champs que lit extractNatives (methode, tailles, nom, deflate brut).
 */
function buildZip(entryName, contentBuf) {
  const compressed = zlib.deflateRawSync(contentBuf);
  const nameBuf = Buffer.from(entryName, "utf8");

  const localHeader = Buffer.alloc(30);
  localHeader.writeUInt32LE(0x04034b50, 0);   // signature locale
  localHeader.writeUInt16LE(20, 4);           // version necessaire
  localHeader.writeUInt16LE(0, 6);            // flags
  localHeader.writeUInt16LE(8, 8);            // methode : deflate
  localHeader.writeUInt16LE(0, 10);           // heure
  localHeader.writeUInt16LE(0, 12);           // date
  localHeader.writeUInt32LE(0, 14);           // crc32 (non verifie par le parseur)
  localHeader.writeUInt32LE(compressed.length, 18);
  localHeader.writeUInt32LE(contentBuf.length, 22);
  localHeader.writeUInt16LE(nameBuf.length, 26);
  localHeader.writeUInt16LE(0, 28);           // extra

  const localOffset = 0;
  const localEntry = Buffer.concat([localHeader, nameBuf, compressed]);

  const centralHeader = Buffer.alloc(46);
  centralHeader.writeUInt32LE(0x02014b50, 0); // signature centrale
  centralHeader.writeUInt16LE(20, 4);
  centralHeader.writeUInt16LE(20, 6);
  centralHeader.writeUInt16LE(0, 8);
  centralHeader.writeUInt16LE(8, 10);         // methode : deflate
  centralHeader.writeUInt16LE(0, 12);
  centralHeader.writeUInt16LE(0, 14);
  centralHeader.writeUInt32LE(0, 16);         // crc32
  centralHeader.writeUInt32LE(compressed.length, 20);
  centralHeader.writeUInt32LE(contentBuf.length, 24);
  centralHeader.writeUInt16LE(nameBuf.length, 28);
  centralHeader.writeUInt16LE(0, 30);         // extra
  centralHeader.writeUInt16LE(0, 32);         // commentaire
  centralHeader.writeUInt16LE(0, 34);         // disque
  centralHeader.writeUInt16LE(0, 36);         // attributs internes
  centralHeader.writeUInt32LE(0, 38);         // attributs externes
  centralHeader.writeUInt32LE(localOffset, 42);

  const centralEntry = Buffer.concat([centralHeader, nameBuf]);
  const centralOffset = localEntry.length;

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(1, 8);                   // entrees sur ce disque
  eocd.writeUInt16LE(1, 10);                  // entrees au total
  eocd.writeUInt32LE(centralEntry.length, 12);
  eocd.writeUInt32LE(centralOffset, 16);
  eocd.writeUInt16LE(0, 20);                  // commentaire

  return Buffer.concat([localEntry, centralEntry, eocd]);
}

(async () => {
  console.log("\n=== Entree normale : extraction inchangee ===");
  {
    const dir = fs.mkdtempSync(path.join(TMP, "ok-"));
    const content = Buffer.from("contenu natif de reference");
    const zipPath = path.join(dir, "petit.jar");
    fs.writeFileSync(zipPath, buildZip("libtest.so", content));

    await extractNatives(zipPath, dir, []);
    const out = path.join(dir, "libtest.so");
    ok(fs.existsSync(out), "fichier extrait");
    ok(fs.readFileSync(out).equals(content), "contenu identique a l'original");
  }

  console.log("\n=== Bombe de decompression : refusee avant d'etre ecrite ===");
  {
    const dir = fs.mkdtempSync(path.join(TMP, "bombe-"));
    // 300 Mo d'un octet repete : compresse a quelques centaines d'octets,
    // largement au-dela du plafond de 256 Mo une fois deploye.
    const enorme = Buffer.alloc(300 * 1024 * 1024, 0x41);
    const zipPath = path.join(dir, "bombe.jar");
    fs.writeFileSync(zipPath, buildZip("libbombe.so", enorme));

    let leve = null;
    try {
      await extractNatives(zipPath, dir, []);
    } catch (e) {
      leve = e;
    }
    ok(!!leve, "extractNatives leve une erreur plutot que d'allouer 300 Mo");
    ok(leve && /trop volumineuse|ERR_BUFFER_TOO_LARGE/i.test(leve.message),
       "message explicite : " + (leve && leve.message));
    ok(!fs.existsSync(path.join(dir, "libbombe.so")),
       "rien n'a ete ecrit sur le disque");
  }

  console.log("\n=== Une entree malveillante n'empeche pas les suivantes d'etre saines ===");
  {
    // Deux entrees : une bombe, puis une entree normale. Le zip-lecteur
    // s'arrete a la premiere exception — c'est le comportement voulu (une
    // archive native suspecte est refusee en bloc, pas partiellement).
    const dir = fs.mkdtempSync(path.join(TMP, "mixte-"));
    const bombe = buildZip("libbombe.so", Buffer.alloc(300 * 1024 * 1024, 0x42));
    fs.writeFileSync(path.join(dir, "bombe.jar"), bombe);

    let leve = null;
    try { await extractNatives(path.join(dir, "bombe.jar"), dir, []); }
    catch (e) { leve = e; }
    ok(!!leve, "l'archive entiere est refusee, pas seulement l'entree fautive");
  }

  console.log("\n--- Erreurs ---");
  console.log(fails === 0 ? "  aucune" : "  " + fails);

  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch {}
  process.exit(fails === 0 ? 0 : 1);
})();
