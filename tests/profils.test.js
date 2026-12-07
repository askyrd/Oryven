"use strict";

/* Les profils de jeu : un jeu de reglages par version.
 *
 * ------------------------------------------------------------------------
 * Ce que ceci repare
 * ------------------------------------------------------------------------
 *
 * Le dossier de jeu, la memoire et la resolution etaient GLOBAUX. Changer la
 * memoire pour la 1.8.9 la changeait donc aussi pour la 1.21.11, et il n'y
 * avait aucun moyen de garder deux dossiers de jeu separes — ce que fait
 * n'importe quel launcher.
 *
 * L'isolation entre versions est le coeur du sujet : tout le reste n'est que
 * de la mise en forme autour.
 */

const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const P = require(ROOT + "/core/Profils");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

console.log("\n=== Une configuration sans profil en recoit un, sans rien perdre ===");
{
  /* Le cas de toute installation anterieure aux profils : les reglages sont
     a plat dans la configuration. Les ignorer remettrait le joueur a zero
     sans le prevenir. */
  const cfg = {
    gameDir: "C:\\jeu\\.minecraft", ramMax: "12G",
    largeurJeu: 1920, hauteurJeu: 1080, pleinEcran: true,
  };

  const { profils, actif, cree } = P.assurerProfil(cfg, "1.8.9");

  ok(cree === true, "un profil est fabrique a la volee");
  ok(profils.length === 1 && actif.version === "1.8.9", "et rattache a la version");
  ok(actif.gameDir === "C:\\jeu\\.minecraft" && actif.ramMax === "12G",
     "il reprend les reglages qui existaient : " + actif.ramMax);
  ok(actif.largeurJeu === 1920 && actif.pleinEcran === true,
     "resolution et plein ecran compris");
}

console.log("\n=== Deux versions, deux reglages — c'est tout le sujet ===");
{
  const cfg = {
    ramMax: "4G",
    profils: [
      { id: "p1", nom: "PvP", version: "1.8.9", ramMax: "8G", largeurJeu: 1280 },
      { id: "p2", nom: "Survie", version: "1.21.11", ramMax: "16G", largeurJeu: 1920 },
    ],
    profilActif: "p1",
  };

  const a = P.reglages(cfg, "1.8.9");
  const b = P.reglages(cfg, "1.21.11");

  ok(a.ramMax === "8G", "la 1.8.9 a sa memoire : " + a.ramMax);
  ok(b.ramMax === "16G", "la 1.21.11 a la sienne : " + b.ramMax);
  ok(a.largeurJeu === 1280 && b.largeurJeu === 1920, "et leurs resolutions");

  /* `profilActif` designe un profil de la 1.8.9. Demander les reglages de
     la 1.21.11 ne doit pas rendre ceux du profil actif d'une AUTRE version —
     ce serait pire que le defaut d'origine, parce que silencieux. */
  ok(b.ramMax !== a.ramMax,
     "le profil actif d'une version ne deborde pas sur l'autre");
}

console.log("\n=== Un champ absent retombe sur le global ===");
{
  /* Un profil ecrit par une version anterieure du launcher ne porte pas
     forcement tous les champs. Un champ absent doit valoir ce qu'il valait
     avant, pas « undefined » — qui partirait tel quel dans `-Xmx`. */
  const cfg = {
    ramMax: "6G", gameDir: "D:\\mc", largeurJeu: 1600, hauteurJeu: 900,
    profils: [{ id: "p1", nom: "Ancien", version: "1.8.9", ramMax: "10G" }],
    profilActif: "p1",
  };

  const r = P.reglages(cfg, "1.8.9");
  ok(r.ramMax === "10G", "ce que le profil porte l'emporte : " + r.ramMax);
  ok(r.gameDir === "D:\\mc", "ce qu'il ne porte pas vient du global : " + r.gameDir);
  ok(r.largeurJeu === 1600 && r.hauteurJeu === 900, "resolution comprise");
}

console.log("\n=== Rien n'est suppose de ce qui vient du disque ===");
{
  /* Un profil est une entree de configuration comme une autre. Le fait
     qu'il vienne d'un fichier plutot que de l'interface ne le rend pas plus
     digne de confiance — c'est meme l'inverse : un fichier se modifie. */
  const sale = [
    null,
    "une chaine",
    { nom: "sans id", version: "1.8.9" },
    { id: "AVEC-MAJ", nom: "id refuse", version: "1.8.9" },
    { id: "p1", nom: "bon", version: "1.8.9", ramMax: "8G" },
    { id: "p1", nom: "doublon d'id", version: "1.8.9" },
    { id: "p2", nom: "ram absurde", version: "1.8.9", ramMax: "4G; rm -rf /" },
    { id: "p3", nom: "resolution absurde", version: "1.8.9",
      largeurJeu: 99999, hauteurJeu: -5 },
    { id: "p4", nom: "chemin trafique", version: "1.8.9",
      gameDir: "C:\\jeu; calc.exe" },
    { id: "p5", nom: "x".repeat(200), version: "1.8.9" },
    /* Revue du 07/12/2026, G2 : dossiers Windows ordinaires, aucun shell en aval. */
    { id: "p6", nom: "apostrophe et esperluette", version: "1.8.9",
      gameDir: process.platform === "win32" ? "C:\\Users\\Jean-Luc O'Brien\\Jeux & Co"
                                            : "/home/Jean-Luc O'Brien/Jeux & Co" },
  ];

  const propres = P.assainir(sale);
  const parId = Object.fromEntries(propres.map((p) => [p.id, p]));

  ok(!propres.some((p) => p.id === "AVEC-MAJ"), "un identifiant hors forme est ecarte");
  ok(propres.filter((p) => p.id === "p1").length === 1,
     "un identifiant en double n'entre qu'une fois");
  ok(parId.p1 && parId.p1.ramMax === "8G", "le profil valide passe");
  ok(parId.p2 && parId.p2.ramMax === undefined,
     "une memoire hors forme est retiree, pas recopiee");
  ok(parId.p3 && parId.p3.largeurJeu === undefined && parId.p3.hauteurJeu === undefined,
     "une resolution hors bornes aussi");
  ok(parId.p4 && parId.p4.gameDir === undefined,
     "un chemin a metacaracteres est refuse — il sert de racine a tout ce "
     + "que le launcher ecrit");
  ok(parId.p6 && typeof parId.p6.gameDir === "string" && /O'Brien/.test(parId.p6.gameDir),
     "une apostrophe ou une esperluette dans un dossier ne le fait plus refuser");
  ok(parId.p5 && parId.p5.nom.length <= P.NOM_MAX,
     "un nom demesure est borne : " + parId.p5.nom.length);

  ok(P.assainir("pas un tableau").length === 0, "et ce qui n'est pas une liste rend une liste vide");
  ok(P.assainir(new Array(200).fill({ id: "px", nom: "n", version: "1.8.9" })).length <= P.MAX_PROFILS,
     "le nombre de profils est borne");
}

console.log("\n=== Un profil neuf part des reglages courants ===");
{
  /* « Nouveau profil » sert presque toujours a varier d'UN reglage. Repartir
     de valeurs par defaut obligerait a tout ressaisir. */
  const base = { gameDir: "E:\\mc", ramMax: "8G", largeurJeu: 1280,
                 hauteurJeu: 720, pleinEcran: false };
  const neuf = P.profilNeuf("1.8.9", base, [{ id: "p1" }]);

  ok(neuf.id !== "p1", "il recoit un identifiant libre : " + neuf.id);
  ok(neuf.version === "1.8.9", "rattache a la version demandee");
  ok(neuf.ramMax === "8G" && neuf.gameDir === "E:\\mc",
     "et il reprend ce qui etait regle");
}

console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
process.exitCode = fails ? 1 : 0;
