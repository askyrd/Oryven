"use strict";

/* Masquage des jetons dans les journaux du jeu.
 *
 * ------------------------------------------------------------------------
 * Pourquoi cela merite un test
 * ------------------------------------------------------------------------
 *
 * L'ecran Journal du launcher est exactement ce qu'un joueur copie-colle
 * pour demander de l'aide sur un forum ou un Discord. Minecraft, ses mods et
 * ses bibliotheques y ecrivent parfois le jeton de session — notamment sur
 * une erreur d'authentification, ou la requete complete est recopiee.
 *
 * Ce jeton donne acces au compte Microsoft du joueur. Un masquage qui ne
 * mord plus ne se voit nulle part : le journal s'affiche, le launcher
 * fonctionne, et le secret part avec la capture d'ecran.
 *
 * Ces fonctions vivaient a l'interieur de launch(), donc hors d'atteinte de
 * tout test. Elles sont au niveau du module pour cette seule raison.
 */

const path = require("path");
const { EventEmitter } = require("events");
const ROOT = path.resolve(__dirname, "..");
const { masquerJetons, relaisParLignes } = require(ROOT + "/launcher.js");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const JWT = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJqb3VldXIiLCJ4Ijox.c2lnbmF0dXJlX2ljaQ";
const PT  = "pt1.eyJ1IjoiMTExMSIsIm4iOiJBbGljZSJ9." + "ab12cd34".repeat(8);

console.log("\n=== Chaque forme de jeton connue est masquee ===");
{
  const cas = [
    ["argument de lancement",
     "java -cp x net.minecraft.Main --username Alice --accessToken " + JWT + " --uuid 1111"],
    ["jeton nu dans une trace",
     "[ERROR] Authentication failed: " + JWT],
    ["valeur derriere un mot-cle",
     'HTTP 401 {"access_token":"Aq7bDf3kLm9pQr2sTu5vWx8y"}'],
    ["forme bearer",
     "GET /profile  Authorization: Bearer Aq7bDf3kLm9pQr2sTu5vWx8y"],
    ["jeton de presence",
     "POST /v1/presence  X-EverGreen-Presence: " + PT],
  ];

  for (const [quoi, ligne] of cas) {
    const masquee = masquerJetons(ligne);
    /* On ne verifie pas le libelle du remplacement — il peut changer — mais
       la seule chose qui compte : le secret n'est plus la. */
    ok(!masquee.includes(JWT) && !masquee.includes(PT)
       && !masquee.includes("Aq7bDf3kLm9pQr2sTu5vWx8y"),
       quoi + " : " + masquee.slice(0, 74));
  }
}

console.log("\n=== Ce qui n'est pas un secret reste lisible ===");
{
  /* Un masquage trop large est un probleme reel : le journal sert a
     diagnostiquer, et un journal illisible pousse a le desactiver. */
  const gardees = [
    "[12:04:31] [Render thread/INFO]: Setting user: OscarSonata",
    "[12:04:33] [main/INFO]: LWJGL Version 3.3.1 build 7",
    "java.lang.NullPointerException: Cannot invoke \"Entity.getPos()\"",
    "  at net.minecraft.client.MinecraftClient.tick(MinecraftClient.java:1842)",
    "[EverGreen] Mods non reconnus presents : sodium.jar",
    "Loading 214 mods from /home/joueur/.evergreen/mods",
  ];
  for (const l of gardees) {
    ok(masquerJetons(l) === l, "inchangee : " + l.slice(0, 62));
  }
}

console.log("\n=== Un jeton coupe entre deux morceaux est masque quand meme ===");
{
  /* La faille que ce bloc fige.
   *
   * stdout arrive en morceaux dont les frontieres sont arbitraires : rien
   * ne garantit qu'un jeton tombe entier dans l'un d'eux. Le masquage se
   * faisait par morceau recu — donc un jeton coupe en deux ne
   * correspondait a aucune expression et passait EN CLAIR.
   *
   * Le detail qui rend la faille penible : elle epargne les jetons courts
   * et frappe les longs, qui sont justement les vrais. Un essai a la main
   * avec une valeur bidon de vingt caracteres ne la reproduit jamais. */
  const flux = new EventEmitter();
  const sorties = [];
  relaisParLignes((l) => sorties.push(l))(flux);

  const ligne = "[ERROR] Auth failed: " + JWT + " (code 401)\n";
  const coupe = Math.floor(ligne.length / 2);
  flux.emit("data", ligne.slice(0, coupe));
  flux.emit("data", ligne.slice(coupe));

  ok(sorties.length === 1, "une seule ligne rendue, pas deux morceaux : " + sorties.length);
  ok(!sorties.join("").includes(JWT),
     "le jeton coupe en deux est masque : " + sorties.join(""));

  /* Et la coupure exactement au milieu du JWT, le pire cas. */
  const flux2 = new EventEmitter();
  const s2 = [];
  relaisParLignes((l) => s2.push(l))(flux2);
  const l2 = "token=" + JWT + "\n";
  flux2.emit("data", l2.slice(0, 6 + 20));
  flux2.emit("data", l2.slice(6 + 20));
  ok(!s2.join("").includes(JWT), "coupure au milieu du jeton : " + s2.join(""));
}

console.log("\n=== Le tampon de lignes ne fuit pas et ne perd rien ===");
{
  const flux = new EventEmitter();
  const sorties = [];
  relaisParLignes((l) => sorties.push(l))(flux);

  flux.emit("data", "une\ndeux\ntrois");
  ok(sorties.length === 2, "seules les lignes completes sont rendues : " + sorties.length);

  /* La derniere ligne d'un plantage est souvent la seule interessante :
     elle n'a pas de saut de ligne et serait perdue sans ce vidage. */
  flux.emit("end");
  ok(sorties.length === 3 && sorties[2] === "trois",
     "la derniere ligne incomplete est rendue a la fermeture : " + sorties[2]);

  /* Une ligne demesuree ne doit pas faire croitre le tampon sans fin — une
     trace de pile sur une seule ligne, ou un journal binaire. */
  const flux3 = new EventEmitter();
  const s3 = [];
  relaisParLignes((l) => s3.push(l))(flux3);
  flux3.emit("data", "x".repeat(70000));
  ok(s3.length === 1 && s3[0].length >= 65536,
     "une ligne sans fin est rendue plutot que gardee en memoire : " + s3.length);
  flux3.emit("data", "suite\n");
  ok(s3.length === 2 && s3[1] === "suite", "et le tampon est reparti de zero");
}

console.log("\n--- Erreurs ---");
console.log(fails === 0 ? "  aucune" : "  " + fails);
if (fails > 0) process.exit(1);
