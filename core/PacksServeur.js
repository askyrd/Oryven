"use strict";

const fs = require("fs");
const path = require("path");

/**
 * Packs de textures de serveur : jamais un telechargement partiel.
 *
 * Signalement d'Abrak1dabra : le pack d'un serveur semblait ne se charger
 * qu'en partie. C'est le JEU qui telecharge ces packs, pas le launcher ; mais
 * il les garde dans « server-resource-packs », et un telechargement coupe
 * (jeu ferme, reseau tombe, crash) y laisse un .zip TRONQUE. Une archive zip
 * porte son index a la FIN : un fichier tronque n'a pas cet index, donc on le
 * reconnait a coup sur, sans jamais ouvrir le pack.
 *
 * Avant chaque lancement, on supprime ce qui est tronque : le jeu le
 * retelechargera en entier au lieu de reutiliser un fichier incomplet.
 *
 * Ce qu'on ne touche pas : un fichier modifie il y a moins de deux minutes
 * (une autre partie le telecharge peut-etre), et tout fichier qui ne
 * commence pas par la signature « PK » d'un zip (ce n'est pas notre affaire).
 */

const DOSSIER = "server-resource-packs";
const RECENT_MS = 2 * 60 * 1000;
const LECTURE_FIN = 65557; // 22 octets de fin + 65535 de commentaire maximum

/** Cette archive zip est-elle complete ? { complet, zip } */
function inspecter(fichier, taille) {
  let fd;
  try {
    fd = fs.openSync(fichier, "r");
    const tete = Buffer.alloc(4);
    if (taille < 4 || fs.readSync(fd, tete, 0, 4, 0) < 4) return { zip: false, complet: false };
    /* « PK\3\4 » (archive normale) ou « PK\5\6 » (archive vide). */
    if (tete[0] !== 0x50 || tete[1] !== 0x4b) return { zip: false, complet: true };
    const n = Math.min(taille, LECTURE_FIN);
    const fin = Buffer.alloc(n);
    fs.readSync(fd, fin, 0, n, taille - n);
    for (let i = n - 22; i >= 0; i--) {
      if (fin.readUInt32LE(i) !== 0x06054b50) continue;
      const tailleCentrale = fin.readUInt32LE(i + 12);
      const decalage = fin.readUInt32LE(i + 16);
      /* L'index doit tenir dans le fichier : sinon il est coupe. (Zip64 :
         valeurs 0xFFFFFFFF, jamais le cas d'un pack de textures.) */
      if (tailleCentrale === 0xffffffff || decalage === 0xffffffff) return { zip: true, complet: true };
      return { zip: true, complet: decalage + tailleCentrale <= taille - 22 };
    }
    return { zip: true, complet: false };
  } catch {
    return { zip: false, complet: true }; // illisible : on n'y touche pas
  } finally {
    if (fd !== undefined) { try { fs.closeSync(fd); } catch { /* deja ferme */ } }
  }
}

/**
 * Supprime les packs serveur tronques d'un dossier de jeu.
 * Ne leve jamais. Rend les noms supprimes.
 */
function nettoyerPacksIncomplets(gameDir, maintenant = Date.now()) {
  const retires = [];
  const dir = typeof gameDir === "string" && gameDir ? path.join(gameDir, DOSSIER) : null;
  let noms;
  try { noms = dir ? fs.readdirSync(dir) : []; } catch { return { ok: true, retires }; }
  for (const nom of noms) {
    const f = path.join(dir, nom);
    try {
      const st = fs.statSync(f);
      if (!st.isFile()) continue;
      if (maintenant - st.mtimeMs < RECENT_MS) continue;
      /* Un fichier partiel que le jeu n'a jamais termine. */
      const partiel = /\.(part|tmp|download)$/i.test(nom);
      const verdict = partiel ? { zip: true, complet: false } : inspecter(f, st.size);
      if (verdict.zip && !verdict.complet) {
        fs.unlinkSync(f);
        retires.push(nom);
      }
    } catch { /* un fichier qui resiste : le jeu s'en arrangera */ }
  }
  return { ok: true, retires };
}

module.exports = { nettoyerPacksIncomplets, inspecter, DOSSIER };
