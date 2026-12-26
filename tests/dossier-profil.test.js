"use strict";

/* Le dossier de jeu du PROFIL, partout ou le jeu le lit.
 *
 * ------------------------------------------------------------------------
 * Le defaut
 * ------------------------------------------------------------------------
 *
 * Les profils ont rendu le dossier de jeu propre a chaque version. Mais cinq
 * endroits ont continue de lire le dossier GLOBAL, alors que `lancerPartie`
 * lance le jeu dans celui du profil. Des qu'une version recevait son propre
 * dossier — ce que les profils existent precisement pour permettre — le
 * launcher ecrivait d'un cote et le jeu lisait de l'autre.
 *
 * Aucune erreur nulle part : les deux chemins existent, les deux ecritures
 * reussissent. Elles ne parlent simplement pas du meme endroit.
 *
 * Les degats, par ordre de gravite :
 *
 *   - LegacyFabric et le jar de mods s'installaient dans le mauvais
 *     dossier, donc le jeu demarrait en VANILLA : ni menu EverGreen, ni
 *     badge, ni aucun mod ;
 *   - equipped.json et capes/active.png suivaient le meme chemin : cape
 *     equipee dans le launcher, invisible en jeu ;
 *   - les shaders s'installaient a cote ;
 *   - « ouvrir le dossier » montrait une autre installation, et l'audit de
 *     securite analysait ses mods.
 */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const { FabricInstaller } = require(ROOT + "/core/FabricInstaller");
const main = fs.readFileSync(path.join(ROOT, "main.js"), "utf8");

/* Sans commentaires : un « cfg.gameDir » cite dans une explication ne doit
   pas faire echouer le test — c'est le genre de faux positif qui fait
   desactiver une garde. */
const code = main
  .replace(/\/\*[\s\S]*?\*\//g, " ")
  .replace(/^\s*\/\/.*$/gm, " ");

console.log("\n=== Un seul point resout le dossier de jeu ===");
{
  ok(/function gameDirPour\s*\(\s*versionId\s*\)/.test(code),
     "gameDirPour(versionId) existe");
  ok(/Profils\.reglages\(cfg,\s*v\)/.test(code),
     "et consulte le profil de la version avant le reglage global");

  const bloc = code.slice(code.indexOf("function gameDirPour"),
                          code.indexOf("function gameDirPour") + 600);
  ok(/cfg\.gameDir \|\| DEFAULT_GAME_DIR/.test(bloc),
     "avec un repli sur le reglage global quand aucun profil ne s'applique");
}

console.log("\n=== Les fabriques acceptent la version ===");
{
  /* Une fabrique qui ne peut pas recevoir la version ne peut pas resoudre
     le bon dossier, quelle que soit la bonne volonte de l'appelant. */
  for (const [nom, motif] of [
    ["cosmeticInst", /function cosmeticInst\s*\(\s*gameDir\s*\)/],
    ["shaderMgr",    /function shaderMgr\s*\(\s*versionId\s*\)/],
    ["fabricInst",   /function fabricInst\s*\(\s*versionId\s*\)/],
  ]) {
    ok(motif.test(code), nom + "() prend de quoi resoudre le dossier");
  }
}

console.log("\n=== Le lancement passe SON dossier aux cosmetiques ===");
{
  /* Le point qui a fait disparaitre la cape. `lancerPartie` calcule le
     dossier du profil ligne apres ligne, puis appelait une fabrique qui
     relisait le global. */
  const i = code.indexOf("async function lancerPartie");
  ok(i >= 0, "lancerPartie est trouvee");
  const bloc = code.slice(i, i + 40000);

  ok(/const gameDir = reglages\.gameDir \|\| DEFAULT_GAME_DIR/.test(bloc),
     "elle resout le dossier depuis le profil de la version");
  ok(/cosmeticInst\(gameDir\)/.test(bloc),
     "et le transmet a l'installeur de cosmetiques");
  ok(!/cosmeticInst\(\)/.test(bloc),
     "sans jamais appeler la fabrique sans argument");
}

console.log("\n=== Les appels qui connaissent leur version la transmettent ===");
{
  const nus = [];
  for (const m of code.matchAll(/\b(fabricInst|shaderMgr)\(\s*\)/g)) {
    /* Un appel sans argument est legitime pour un ecran qui ne vise aucune
       version : gameDirPour(null) retombe alors sur la version choisie.
       Mais fabricInst en connait toujours une. */
    if (m[1] === "fabricInst") nus.push(m[1] + "() sans version");
  }
  ok(nus.length === 0,
     nus.length ? nus.join(", ") : "fabricInst recoit toujours sa version");

  for (const appel of ["fabricInst(mcVersion)", "fabricInst(versionId)"]) {
    ok(code.includes(appel), appel + " est bien cable");
  }
}

console.log("\n=== Plus aucun site ne lit le dossier global en douce ===");
{
  /* La liste des lectures encore permises, chacune justifiee :
       - le repli de gameDirPour lui-meme ;
       - publicCfg, qui EXPOSE le reglage global, ce qui est son role ;
       - le point de depart du selecteur de dossier, qui n'ecrit rien.
     Toute autre lecture est le defaut qui revient. */
  const lignes = code.split(/\r?\n/);
  const suspectes = [];
  for (let i = 0; i < lignes.length; i++) {
    if (!/cfg\.gameDir/.test(lignes[i])) continue;
    if (/cfg\.gameDir\s*=/.test(lignes[i])) continue;          // ecriture du reglage
    if (/"gameDir"/.test(lignes[i])) continue;                  // liste de cles
    const autour = lignes.slice(Math.max(0, i - 12), i + 2).join("\n");
    const permis = /function gameDirPour/.test(autour)
                || /function publicCfg/.test(autour)
                || /defaultPath/.test(lignes[i]);
    if (!permis) suspectes.push((i + 1) + ": " + lignes[i].trim().slice(0, 70));
  }
  for (const s of suspectes) console.log("      " + s);
  ok(suspectes.length === 0,
     suspectes.length ? suspectes.length + " lecture(s) du dossier global hors des trois cas permis"
                      : "les seules lectures restantes sont le repli, publicCfg et le selecteur");
}

console.log("\n=== Le dossier est bien un champ de profil ===");
{
  /* Si `gameDir` cessait d'etre porte par les profils, gameDirPour
     retomberait silencieusement sur le global et tout ce qui precede
     redeviendrait faux sans qu'aucun test ne bouge. */
  const profils = fs.readFileSync(path.join(ROOT, "core/Profils.js"), "utf8");
  ok(/CHAMPS\s*=\s*\[[^\]]*"gameDir"/.test(profils),
     "core/Profils declare gameDir parmi les champs d'un profil");
}


console.log("\n=== Un jar PERIME est remplace, pas conserve ===");
{
  /* Rien ne remplacait un jar simplement ancien. `install()` ne pose les
     mods que si le chargeur manque ; la reparation ne s'enclenche que sur un
     imposteur, c'est-a-dire un jar au nom inattendu. Un jar au BON nom mais
     d'une version precedente passait les deux filtres et restait en place.

     Le cas s'est produit : une correction de mixin livree dans un nouveau
     jar, et le joueur continuant de lancer l'ancien — donc de subir le meme
     plantage apres la mise a jour censee le corriger. Les deux fichiers
     portent le meme nom, rien ne le signalait. */
  const os = require("os");
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "eg-maj-"));
  const muet = { info() {}, warn() {}, error() {} };
  const jar = path.join(ROOT, "assets", "mods", "evergreen-mods-mc1.21.11-1.0.0.jar");
  const inst = new FabricInstaller(d, muet);

  ok(inst.modsAJour(jar, "1.21.11") === false, "un jar absent n'est pas a jour");

  inst.installMods(jar, "1.21.11");
  ok(inst.modsAJour(jar, "1.21.11") === true, "apres installation, il l'est");

  /* Meme nom, contenu different : c'est exactement le cas qui passait. */
  fs.writeFileSync(path.join(d, "mods-1.21.11", path.basename(jar)), "un vieux jar");
  ok(inst.modsAJour(jar, "1.21.11") === false,
     "un jar au bon nom mais perime est reconnu comme perime");

  inst.installMods(jar, "1.21.11");
  ok(inst.modsAJour(jar, "1.21.11") === true, "et le remplacement le remet a jour");

  fs.rmSync(d, { recursive: true, force: true });
}

console.log("\n=== Le lancement verifie la fraicheur du jar ===");
{
  /* Le module peut etre parfait : s'il n'est appele de nulle part, le jar
     perime reste en place. C'est le cablage qui manquait. */
  const i = main.indexOf("async function lancerPartie");
  const bloc = main.slice(i, i + 40000);

  ok(/modsAJour\(jarLivre, versionId\)/.test(bloc),
     "lancerPartie interroge modsAJour avant de lancer");
  ok(/Jar de mods perime/.test(bloc),
     "et le remplacement est journalise — un jar echange en silence se cherche longtemps");
}

console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
process.exitCode = fails ? 1 : 0;
