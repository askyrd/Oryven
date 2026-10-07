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

/* ---------------------------------------------------------------------- */

console.log("");
console.log("=== Le jeu n'ecrit plus le jeton dans son propre journal ===");
{
  /* Le masquage ci-dessus couvre ce que le LAUNCHER affiche. Il ne couvrait
   * pas le fichier que le jeu ecrit lui-meme.
   *
   * A la onzieme ligne de chaque latest.log, en clair :
   *
   *     (Session ID is token:eyJ...:<uuid du compte>)
   *
   * C'est le jeton d'acces Minecraft. Qui le detient se connecte aux serveurs
   * sous l'identite du joueur jusqu'a son expiration. Et un latest.log se
   * partage — c'est la premiere chose qu'on demande quand un jeu plante, et
   * la premiere qu'on colle dans un salon d'aide.
   *
   * Ce n'est ni le launcher ni le mod qui l'ecrit : c'est le constructeur de
   * MinecraftClient, inchange de la 1.8.9 a la 1.21. Un mixin remplace la
   * VALEUR a l'endroit precis ou elle part dans la chaine. */
  const fs2 = require("fs");
  const { codeSeul } = require("./helpers/code-seul");

  const arbres = [
    { nom: "1.8.9", dir: "mods-source", session: "client/util/Session" },
    { nom: "1.21", dir: "mods-source-1.21", session: "client/session/Session" },
  ];

  for (const a of arbres) {
    const f = path.join(ROOT, a.dir,
                        "src/main/java/fr/evergreen/mods/mixin/JetonJournalMixin.java");

    if (!fs2.existsSync(f)) { ok(false, a.nom + " : le mixin manque"); continue; }
    const brut = fs2.readFileSync(f, "utf8");
    const src = codeSeul(brut);

    /* Un Redirect sur getSessionId, PAS une annulation du journal : une
       ligne absente se remarque et quelqu'un la chercherait. Une ligne
       presente mais masquee dit ce qui s'est passe. */
    ok(/@Redirect/.test(src), a.nom + " : la valeur est remplacee, pas la ligne");
    ok(brut.includes(a.session + ";getSessionId()Ljava/lang/String;"),
       a.nom + " : la cible est getSessionId de CETTE version");
    ok(brut.includes('method = "<init>"'),
       a.nom + " : dans le constructeur, le seul endroit qui l'appelle");

    /* require = 0, comme tous les mixins du paquet : si la cible bouge, le
       jeton redevient visible et rien d'autre ne change. Refuser de demarrer
       laisserait le joueur sans client du tout. */
    ok(/require = 0/.test(src), a.nom + " : son echec ne bloque pas le jeu");

    /* Ce qui le remplace ne doit contenir aucun secret — et surtout pas
       aller rechercher le jeton par un autre chemin. */
    ok(brut.includes("masque par EverGreen") && !/getAccessToken/.test(src),
       a.nom + " : ce qui le remplace ne contient aucun secret");

    /* Et il est DECLARE : un mixin ecrit mais absent de la liste ne
       s'applique jamais, sans que rien ne le signale. */
    const json = JSON.parse(fs2.readFileSync(
      path.join(ROOT, a.dir, "src/main/resources/evergreen.mixins.json"), "utf8"));
    ok((json.client || []).includes("JetonJournalMixin"),
       a.nom + " : il figure dans la liste des mixins");
  }
}

console.log("\n--- Erreurs ---");
console.log(fails === 0 ? "  aucune" : "  " + fails);
if (fails > 0) process.exit(1);
