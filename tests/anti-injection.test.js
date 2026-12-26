"use strict";

/* Les deux voies d'injection que le filtre d'arguments ne couvrait pas.
 *
 * ------------------------------------------------------------------------
 * Pourquoi ce fichier existe
 * ------------------------------------------------------------------------
 *
 * FORBIDDEN_JVM_PATTERNS protege la LIGNE DE COMMANDE, et il le fait bien :
 * -javaagent, --add-opens, @fichier, -XX:VMOptionsFile, -Djava.class.path.
 *
 * La JVM lit aussi son ENVIRONNEMENT, et ce qu'elle y trouve, elle l'ajoute
 * a ses options sans que rien n'apparaisse dans nos arguments. Verifie
 * contre un vrai JDK 21 avec un agent qui imprime une ligne au demarrage :
 *
 *     JAVA_TOOL_OPTIONS="-javaagent:cheat.jar"   -> AGENT EXECUTE
 *     _JAVA_OPTIONS="-javaagent:cheat.jar"       -> AGENT EXECUTE
 *     JDK_JAVA_OPTIONS="-javaagent:cheat.jar"    -> AGENT EXECUTE
 *
 * Le processus enfant heritait de tout l'environnement du launcher. Poser
 * l'une de ces variables — une ligne dans les variables systeme de Windows,
 * aucun droit particulier — suffisait donc a charger n'importe quel agent
 * dans Minecraft, et rendait inutile tout le travail sur les arguments.
 */

const fs = require("fs");
const path = require("path");
const os = require("os");
const ROOT = path.resolve(__dirname, "..");

const { envAssaini, ENV_INJECTION } = require(ROOT + "/launcher.js");
const { empreinteDossier, comparer, SurveillanceMods, INCONNU } =
  require(ROOT + "/core/SurveillanceMods");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

console.log("\n=== L'environnement du jeu est nettoye, pas herite tel quel ===");
{
  const source = {
    PATH: "/usr/bin",
    HOME: "/home/joueur",
    APPDATA: "C:\\Users\\joueur\\AppData\\Roaming",
    JAVA_TOOL_OPTIONS: "-javaagent:/tmp/cheat.jar",
    _JAVA_OPTIONS: "-javaagent:/tmp/cheat.jar",
    JDK_JAVA_OPTIONS: "-javaagent:/tmp/cheat.jar",
    LD_PRELOAD: "/tmp/evil.so",
    DYLD_INSERT_LIBRARIES: "/tmp/evil.dylib",
    CLASSPATH: "/tmp/evil",
  };

  const { env, retirees } = envAssaini(source);

  for (const cle of ["JAVA_TOOL_OPTIONS", "_JAVA_OPTIONS", "JDK_JAVA_OPTIONS"]) {
    ok(!(cle in env), cle + " ne parvient pas au jeu");
  }
  /* Les deux voies d'injection NATIVE du systeme : elles chargent une
     bibliotheque avant le programme lui-meme, donc avant toute protection
     ecrite en Java. */
  ok(!("LD_PRELOAD" in env), "LD_PRELOAD (Linux) est retiree");
  ok(!("DYLD_INSERT_LIBRARIES" in env), "DYLD_INSERT_LIBRARIES (macOS) est retiree");
  ok(!("CLASSPATH" in env), "CLASSPATH est retiree");

  /* Et surtout : ce qui n'est pas dangereux DOIT rester. Un environnement
     blanc casserait le lancement chez quelqu'un pour une raison
     introuvable — Minecraft et les pilotes graphiques ont besoin de
     dizaines de variables dont la liste depend de la machine. */
  for (const cle of ["PATH", "HOME", "APPDATA"]) {
    ok(env[cle] === source[cle], cle + " est conservee");
  }

  ok(retirees.length === 6, "les six variables retirees sont nommees : " + retirees.length);
}

console.log("\n=== La casse ne contourne pas le nettoyage ===");
{
  /* Windows traite les noms de variables sans distinction de casse : poser
     « Java_Tool_Options » y a exactement le meme effet, et une comparaison
     stricte laisserait passer. */
  const { env, retirees } = envAssaini({
    Java_Tool_Options: "-javaagent:/tmp/cheat.jar",
    java_tool_options: "-javaagent:/tmp/cheat.jar",
    PATH: "/usr/bin",
  });
  ok(Object.keys(env).length === 1 && env.PATH === "/usr/bin",
     "seule PATH survit : " + JSON.stringify(Object.keys(env)));
  ok(retirees.length === 2, "les deux variantes de casse sont retirees");
}

console.log("\n=== La liste couvre les noms connus ===");
{
  for (const cle of ["JAVA_TOOL_OPTIONS", "_JAVA_OPTIONS", "JDK_JAVA_OPTIONS",
                     "LD_PRELOAD", "DYLD_INSERT_LIBRARIES"]) {
    ok(ENV_INJECTION.includes(cle), cle + " figure dans la liste");
  }
}

console.log("\n=== Le lancement passe bien l'environnement nettoye ===");
{
  /* Le nettoyage ne sert a rien s'il n'est pas branche : spawn() doit
     recevoir `env`, sinon le processus herite de tout. */
  const src = fs.readFileSync(path.join(ROOT, "launcher.js"), "utf8");
  const bloc = src.slice(src.indexOf("const child = spawn(chosen.bin"),
                         src.indexOf("child.stdout.setEncoding"));
  ok(/env: envJeu/.test(bloc), "spawn recoit l'environnement nettoye");
  ok(/envAssaini\(process\.env\)/.test(src), "qui vient bien de envAssaini");
}

console.log("\n=== La surveillance voit l'ajout, la modification et le retrait ===");
{
  /* Le controle avant lancement ne regarde qu'une fois, et il regarde des
     NOMS : un jar renomme « sodium.jar » passait. Celle-ci travaille sur
     l'empreinte du CONTENU. */
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "evg-mods-"));
  fs.writeFileSync(path.join(d, "a.jar"), "contenu A");
  fs.writeFileSync(path.join(d, "b.jar"), "contenu B");

  const avant = empreinteDossier(d);
  ok(avant.size === 2, "deux jars de reference : " + avant.size);

  fs.writeFileSync(path.join(d, "triche.jar"), "charge utile");
  fs.writeFileSync(path.join(d, "a.jar"), "contenu A remplace");
  fs.unlinkSync(path.join(d, "b.jar"));

  const apres = empreinteDossier(d);
  const diff = comparer(avant, apres);

  ok(diff.ajoutes.join() === "triche.jar", "ajout vu : " + diff.ajoutes.join());
  ok(diff.modifies.join() === "a.jar", "modification vue : " + diff.modifies.join());
  ok(diff.retires.join() === "b.jar", "retrait vu : " + diff.retires.join());

  /* Le point qui distingue cette surveillance de l'ancienne : le RENOMMAGE.
     Un jar de triche appele « sodium.jar » satisfaisait une liste de noms ;
     il ne satisfait pas une empreinte. */
  const e = fs.mkdtempSync(path.join(os.tmpdir(), "evg-mods2-"));
  fs.writeFileSync(path.join(e, "sodium.jar"), "le vrai sodium");
  const ref = empreinteDossier(e);
  fs.writeFileSync(path.join(e, "sodium.jar"), "un client de triche renomme");
  const apres2 = comparer(ref, empreinteDossier(e));
  ok(apres2.modifies.join() === "sodium.jar",
     "un jar remplace sous un nom legitime est detecte");

  /* Et l'inverse : rien ne bouge, rien n'est signale. Une surveillance qui
     alerte a vide serait desactivee le premier jour. */
  const stable = comparer(empreinteDossier(d), empreinteDossier(d));
  ok(!stable.ajoutes.length && !stable.modifies.length && !stable.retires.length,
     "un dossier inchange ne declenche rien");
}

console.log("\n=== La surveillance n'alerte qu'une fois, et ne retient pas la fermeture ===");
{
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "evg-mods3-"));
  fs.writeFileSync(path.join(d, "a.jar"), "A");

  let alertes = 0;
  const quiet = { info() {}, warn() {}, error() {} };
  const s = new SurveillanceMods(d, () => { alertes++; }, quiet);
  s.demarrer();

  fs.writeFileSync(path.join(d, "triche.jar"), "X");
  s.verifier();
  s.verifier();   // une seconde passe ne doit rien rejouer
  ok(alertes === 1, "une seule alerte pour un seul fait : " + alertes);

  /* Sans arret apres la premiere anomalie, le joueur recevrait un message
     toutes les quatre secondes : une avalanche au lieu d'une information. */
  ok(s.timer === null, "la surveillance s'arrete d'elle-meme apres l'alerte");
  s.arreter();
}

console.log("\n=== Ne pas savoir n'est pas avoir change ===");
{
  /* Ce module arrete la partie du joueur. Il lui faut donc trois reponses, la
     ou il n'en avait que deux : identique, different, et NE SAIT PAS. */

  const absent = path.join(os.tmpdir(), "evg-absent-" + Date.now());
  const vide = empreinteDossier(absent);
  ok(vide instanceof Map && vide.size === 0,
     "un dossier ABSENT rend une empreinte vide — aucun mod installe est une "
     + "reponse, pas une anomalie");

  /* Illisible, c'est autre chose. Un fichier la ou on attend un dossier
     produit la meme erreur qu'un dossier verrouille, sans privilege ni
     antivirus a invoquer. */
  const pasUnDossier = path.join(os.tmpdir(), "evg-fichier-" + Date.now() + ".txt");
  fs.writeFileSync(pasUnDossier, "x");
  ok(empreinteDossier(pasUnDossier) === null,
     "un dossier ILLISIBLE rend null, pas une empreinte vide");
  fs.unlinkSync(pasUnDossier);

  /* Le coeur du defaut : un contenu qu'on n'a pas pu lire etait inscrit
     « illisible », compare a une empreinte, et declare MODIFIE. Un jar
     verrouille le temps d'un passage d'antivirus arretait la partie. */
  const d = comparer(new Map([["a.jar", "x"], ["b.jar", "y"]]),
                     new Map([["a.jar", INCONNU], ["b.jar", "y"]]));
  ok(d.modifies.length === 0,
     "un jar devenu illisible n'est pas declare modifie : "
     + d.modifies.join(", "));
  ok(d.inconnus.join() === "a.jar",
     "il est porte aux inconnus : " + d.inconnus.join(", "));

  /* Et le lien entre les deux moities : c'est l'empreinte ELLE-MEME qui doit
     inscrire le sentinelle quand la lecture echoue. La verifier en donnant le
     symbole a la main ne prouverait que la decision — les deux cotes justes,
     et rien pour garantir qu'ils se rejoignent. La lecture est donc injectee,
     parce qu'un jar verrouille ne se fabrique pas ici. */
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "evg-verrou-"));
  fs.writeFileSync(path.join(dir, "a.jar"), "A");
  fs.writeFileSync(path.join(dir, "b.jar"), "B");

  const reference = empreinteDossier(dir);
  const verrouille = empreinteDossier(dir, {
    lire: (p) => {
      if (p.endsWith("b.jar")) { const e = new Error("verrouille"); e.code = "EBUSY"; throw e; }
      return fs.readFileSync(p);
    },
  });

  ok(verrouille.get("b.jar") === INCONNU,
     "un jar que la lecture refuse est inscrit INCONNU");
  const dv = comparer(reference, verrouille);
  ok(dv.modifies.length === 0 && dv.inconnus.join() === "b.jar",
     "et il ne devient pas une modification : modifies=["
     + dv.modifies.join(",") + "] inconnus=[" + dv.inconnus.join(",") + "]");
  ok(dv.ajoutes.length === 0 && dv.retires.length === 0,
     "ni un ajout, ni un retrait");
  fs.rmSync(dir, { recursive: true, force: true });

  const d2 = comparer(new Map([["a.jar", INCONNU]]), new Map([["a.jar", "x"]]));
  ok(d2.modifies.length === 0 && d2.inconnus.join() === "a.jar",
     "et une reference illisible ne rend pas le fichier suspect plus tard");

  /* L'autre moitie, qui empeche le remede d'etre pire que le mal : une
     PRESENCE se lit sur le nom seul. Un jar depose puis verrouille doit
     rester visible, sinon on aurait ouvert la porte qu'on surveille. */
  const d3 = comparer(new Map(), new Map([["triche.jar", INCONNU]]));
  ok(d3.ajoutes.join() === "triche.jar",
     "un jar depose puis verrouille est quand meme signale");
  const d4 = comparer(new Map([["a.jar", INCONNU]]), new Map());
  ok(d4.retires.join() === "a.jar", "et un retrait l'est aussi");
}

console.log("\n=== Un dossier illisible au demarrage n'accuse personne ===");
{
  /* Le defaut, de bout en bout : `readdir` en echec rendait une empreinte
     VIDE, prise comme reference au demarrage. Au premier passage lisible, les
     jars du joueur devenaient tous des « ajouts » — la partie s'arretait et
     l'interface lui annoncait qu'on avait touche a son dossier mods. */
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "evg-aveugle-"));
  const cible = path.join(base, "mods");
  fs.writeFileSync(cible, "pas un dossier");

  let alertes = 0;
  let avertissements = 0;
  const compte = { info() {}, warn() { avertissements++; }, error() {} };
  const s = new SurveillanceMods(cible, () => { alertes++; }, compte);

  s.demarrer();
  ok(s.reference === null, "aucune reference n'est prise sur un dossier illisible");

  s.verifier();
  s.verifier();
  s.verifier();
  ok(alertes === 0, "et aucun passage n'accuse tant qu'on ne sait rien");
  ok(avertissements <= 2,
     "le journal le dit sans se repeter a chaque passage (" + avertissements + ")");

  /* Le dossier devient lisible : c'est le moment ou l'ancienne version
     tuait la partie. */
  fs.unlinkSync(cible);
  fs.mkdirSync(cible);
  fs.writeFileSync(path.join(cible, "a.jar"), "A");
  fs.writeFileSync(path.join(cible, "b.jar"), "B");

  s.verifier();
  ok(alertes === 0, "le premier passage lisible PREND la reference au lieu d'accuser");
  ok(s.reference !== null && s.reference.size === 2,
     "et elle porte les deux jars du joueur : "
     + (s.reference ? s.reference.size : "aucune"));

  /* Et la protection fonctionne ensuite, sans quoi on l'aurait simplement
     desarmee. */
  fs.writeFileSync(path.join(cible, "triche.jar"), "X");
  s.verifier();
  ok(alertes === 1, "un vrai ajout est ensuite detecte normalement");

  fs.rmSync(base, { recursive: true, force: true });
}

console.log("\n=== Une surveillance arretee ne conclut plus rien ===");
{
  /* `verifier` ne se gardait que sur la reference, que `arreter` met a null.
     Le garde porte maintenant sur le minuteur : c'est lui qui dit si la
     surveillance est en service, et la reference peut legitimement manquer
     au demarrage. */
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "evg-arret-"));
  fs.writeFileSync(path.join(d, "a.jar"), "A");

  let alertes = 0;
  const quiet2 = { info() {}, warn() {}, error() {} };
  const s = new SurveillanceMods(d, () => { alertes++; }, quiet2);
  s.demarrer();
  s.arreter();

  fs.writeFileSync(path.join(d, "triche.jar"), "X");
  s.verifier();
  ok(alertes === 0, "un passage en file apres l'arret ne declenche rien");
  ok(s.reference === null, "et rien n'est repris au passage");

  fs.rmSync(d, { recursive: true, force: true });
}

console.log("\n=== L'arret du jeu est explique, jamais silencieux ===");
{
  const src = fs.readFileSync(path.join(ROOT, "main.js"), "utf8");
  const bloc = src.slice(src.indexOf("function reagirAnomalie"),
                         src.indexOf("ipcMain.handle(\"game-kill\""));

  const tuer = src.slice(src.indexOf("function tuerParties"), src.indexOf("function tuerParties") + 500);
  ok(/tuerParties\(modsDir\)/.test(bloc) && /proc\.kill\(\)/.test(tuer),
     "le jeu est bien arrete (les parties de ce dossier, sur le processus reel)");
  ok(/mods-anomalie/.test(bloc), "et l'interface est prevenue");

  /* La cause est souvent innocente — antivirus, gestionnaire de mods
     ouvert a cote. Fermer sans rien dire ferait passer une protection pour
     un plantage. */
  const app = fs.readFileSync(path.join(ROOT, "renderer/app.js"), "utf8");
  ok(/onModsAnomalie/.test(app), "le renderer ecoute l'anomalie");
  ok(/antivirus/.test(app), "et propose une cause innocente avant d'accuser");

  /* 09/12 : le blocage des mods inconnus ne s'eteint plus (demande
     anti-triche). Ni le reglage ni la surveillance ne doivent pouvoir etre
     coupes depuis l'interface ou config.json. */
  ok(!/cfg\.blockUnknownMods === false/.test(src),
     "la surveillance ne depend plus d'un reglage qu'on peut eteindre");
  ok(!/"blockUnknownMods"/.test(src.slice(src.indexOf("const ALLOWED_KEYS"), src.indexOf("]);", src.indexOf("const ALLOWED_KEYS")))),
     "blockUnknownMods n'est plus un reglage modifiable");
  ok(!/"modsAllowlist"/.test(src.slice(src.indexOf("const ALLOWED_KEYS"), src.indexOf("]);", src.indexOf("const ALLOWED_KEYS")))),
     "la liste blanche n'est plus ecrite par l'interface");
  ok(/function modsAutorises\(\)/.test(src) && /createHmac/.test(src),
     "la liste blanche est scellee");
}

console.log("\n--- Erreurs ---");
console.log(fails === 0 ? "  aucune" : "  " + fails);
if (fails > 0) process.exit(1);
