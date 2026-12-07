"use strict";

/* Validation des reglages qui deviennent des CHEMINS.
 *
 * ------------------------------------------------------------------------
 * Pourquoi ces trois-la et pas les autres
 * ------------------------------------------------------------------------
 *
 * cfg-set filtrait deja soigneusement `servers`, `modsAllowlist` et
 * `apiEndpoint`. Trois reglages passaient encore par le fourre-tout des
 * chaines, qui ne verifie que la longueur :
 *
 *   - `javaPath`  est EXECUTE au lancement de la partie ;
 *   - `gameDir`   sert de racine a tout ce que le launcher ecrit ;
 *   - `mods`      est ecrit dans config.json et reanalyse a chaque
 *                 demarrage, sans borne de taille ni de forme.
 *
 * La menace n'est pas le renderer : c'est notre propre code, sous CSP
 * stricte, sans acces a Node. Elle est LOCALE. config.json est un fichier
 * ordinaire dans le profil de l'utilisateur ; tout processus tournant sous
 * son identite peut y ecrire. Poser `javaPath` sur un binaire de son choix
 * donnait alors son execution au prochain lancement, derriere un demarrage
 * de jeu parfaitement legitime — un mecanisme de persistance discret, et
 * gratuit.
 *
 * Ce que ces controles font, et ne font pas
 * ------------------------------------------------------------------------
 *
 * Ils ferment le detournement A PORTEE D'UNE LIGNE DE CONFIGURATION. Ils
 * n'arretent pas quelqu'un qui deposerait son binaire sous le nom
 * « java.exe » — rien cote client ne le peut, l'utilisateur est maitre de
 * sa machine. C'est l'ecart entre « trivial » et « il faut vraiment le
 * vouloir », et c'est le seul ecart qu'un controle client puisse produire.
 */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const mainSrc = fs.readFileSync(path.join(ROOT, "main.js"), "utf8");

/* ------------------------------------------------------------------ */
/* Les branchements existent bel et bien                               */
/* ------------------------------------------------------------------ */

console.log("\n=== Les trois reglages sont traites a part ===");
{
  for (const cle of ["javaPath", "gameDir", "mods"]) {
    ok(mainSrc.includes('if (k === "' + cle + '")'),
       cle + " a son propre branchement dans cfg-set");
  }

  /* La regression exacte a eviter : que le branchement disparaisse et que
     la valeur retombe dans `cfg[k] = v`, qui ne controle que la longueur. */
  const bloc = mainSrc.slice(mainSrc.indexOf('if (k === "javaPath")'));
  ok(/path\.isAbsolute/.test(bloc.slice(0, 1600)),
     "javaPath : un chemin absolu est exige");
  ok(/basename/.test(bloc.slice(0, 1600)),
     "javaPath : le nom du binaire est verifie");
  /* Revue du 06/12/2026 : \\hote\partage\java.exe passait, et s'executait
     sans meme exister sur cette machine. */
  ok(/cheminReseau\(brut\)/.test(bloc.slice(0, 1600)),
     "javaPath : un chemin reseau est refuse");
  ok(/statSync\(brut\)\.isFile\(\)/.test(bloc.slice(0, 1600)),
     "javaPath : le fichier doit exister sur cette machine");
  const blocDossier = mainSrc.slice(mainSrc.indexOf('if (k === "gameDir")'));
  ok(/cheminReseau\(brut\)/.test(blocDossier.slice(0, 1600)),
     "gameDir : un chemin reseau est refuse");
}

/* ------------------------------------------------------------------ */
/* La logique, rejouee                                                 */
/* ------------------------------------------------------------------ */

/* Reproduire plutot qu'importer : main.js demarre Electron a l'import.
   Ces fonctions doivent rester le miroir exact de cfg-set — les
   assertions de source ci-dessus sont la pour signaler une derive. */

function accepteJava(v) {
  if (typeof v !== "string") return false;       // ignore, jamais "efface"
  const brut = v.trim();
  if (brut === "") return true;                  // vide = detection automatique
  if (brut.length > 512) return false;
  if (/[;|`$\n\r<>"]/.test(brut)) return false;
  if (!path.isAbsolute(brut)) return false;
  if (/^[\\/]{2}/.test(brut)) return false;      // chemin reseau
  /* L'existence du fichier, exigee aussi par cfg-set, n'est pas rejouee
     ici : les chemins d'exemple n'existent pas sur la machine de test. */
  const base = path.basename(brut).toLowerCase();
  return base === "java" || base === "java.exe" || base === "javaw.exe";
}

function accepteDossier(v) {
  if (typeof v !== "string") return false;
  const brut = v.trim();
  if (brut === "") return true;
  if (brut.length > 512) return false;
  if (/[;|`$\n\r<>"]/.test(brut)) return false;
  if (!path.isAbsolute(brut)) return false;
  if (/^[\\/]{2}/.test(brut)) return false;      // chemin reseau
  return !brut.split(/[/\\]/).includes("..");
}

function nettoieMods(v) {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const propres = {};
  for (const nom of Object.keys(v).slice(0, 200)) {
    if (typeof nom === "string" && nom.length < 64 && typeof v[nom] === "boolean") {
      propres[nom] = v[nom];
    }
  }
  return propres;
}

const windows = process.platform === "win32";

console.log("\n=== javaPath : ce qui passe ===");
{
  const bonnes = windows
    ? ["C:\\Program Files\\Java\\jdk-21\\bin\\java.exe",
       "C:\\Program Files\\Java\\jdk-21\\bin\\javaw.exe", ""]
    : ["/usr/lib/jvm/java-21/bin/java", "/opt/jdk/bin/java", ""];
  for (const v of bonnes) ok(accepteJava(v) === true, "acceptee : " + JSON.stringify(v));
}

console.log("\n=== javaPath : ce qui est refuse ===");
{
  const mauvaises = [
    ["/bin/sh", "un interpreteur qui n'est pas un Java"],
    ["/usr/bin/curl", "un binaire quelconque"],
    ["java", "un nom nu, resolu par le PATH — donc detournable"],
    ["./java", "un chemin relatif"],
    ["\\\\hote@SSL\\DavWWWRoot\\bin\\java.exe", "un chemin reseau WebDAV"],
    ["\\\\hote\\partage\\java.exe", "un partage reseau"],
    ["//hote/partage/java", "un partage reseau, barres obliques"],
    ["/usr/bin/java; rm -rf /", "une injection de commande"],
    ["/usr/bin/java && evil", "un enchainement"],
    ["/usr/bin/java\nevil", "un saut de ligne"],
    ["/usr/bin/java`evil`", "une substitution"],
    ["/usr/bin/java$(evil)", "une substitution de commande"],
    ["/x".repeat(400) + "/java", "un chemin demesure"],
    [42, "une valeur qui n'est pas une chaine"],
    [null, "null"],
  ];
  for (const [v, quoi] of mauvaises) {
    ok(accepteJava(v) === false, "refusee — " + quoi + " : " + JSON.stringify(v));
  }
}

console.log("\n=== gameDir : ce qui passe et ce qui ne passe pas ===");
{
  const bon = windows ? "C:\\Users\\joueur\\EverGreen" : "/home/joueur/.evergreen";
  ok(accepteDossier(bon) === true, "un dossier absolu ordinaire : " + bon);
  ok(accepteDossier("") === true, "vide = valeur par defaut du launcher");

  ok(accepteDossier("relatif/minecraft") === false, "un chemin relatif est refuse");
  ok(accepteDossier("/home/joueur/../../etc") === false,
     "une traversee est refusee meme en absolu");
  ok(accepteDossier("/home/joueur; rm -rf /") === false,
     "une injection de commande est refusee");
  ok(accepteDossier(null) === false, "null est refuse");

  /* Revue du 07/12/2026, G2 : ' et & sont des caracteres ordinaires d'un
     nom de dossier Windows, et ces chemins ne passent jamais par un shell. */
  const apostrophe = windows ? "C:\\Users\\Jean-Luc O'Brien\\EverGreen"
                             : "/home/Jean-Luc O'Brien/.evergreen";
  const esperluette = windows ? "D:\\Jeux & Co\\EverGreen" : "/srv/Jeux & Co/evergreen";
  ok(accepteDossier(apostrophe) === true, "une apostrophe passe : " + apostrophe);
  ok(accepteDossier(esperluette) === true, "une esperluette passe : " + esperluette);
  ok(accepteJava(windows ? "C:\\Jeux & Co\\O'Brien\\bin\\java.exe" : "/opt/Jeux & Co/O'Brien/bin/java") === true,
     "et de meme pour le chemin de Java");
}

console.log("\n=== Un chemin refuse est signale a l'interface ===");
{
  const bloc = mainSrc.slice(mainSrc.indexOf('ipcMain.handle("cfg-set"'),
                             mainSrc.indexOf('ipcMain.handle("java-status"'));
  ok(/const refus = \[\]/.test(bloc) && /\brefus,\s*\}\)/.test(bloc),
     "cfg-set rend la liste des refus ({ cle, error }) avec la configuration");
  ok(/ok: false,/.test(bloc) && /error: refus\.map/.test(bloc),
     "et ok: false avec un message lisible quand quelque chose est refuse");
  ok(!mainSrc.includes("[;&|`$") && mainSrc.includes("[;|`$"),
     "le filtre de chemins ne refuse plus ' ni &");
}

console.log("\n=== mods : la forme est contrainte ===");
{
  ok(nettoieMods(null) === null, "null n'ecrase pas le reglage");
  ok(nettoieMods([1, 2]) === null, "un tableau n'est pas un objet de reglages");
  ok(nettoieMods("titlescreen") === null, "une chaine non plus");

  const propre = nettoieMods({ titlescreen: true, fps: false });
  ok(propre.titlescreen === true && propre.fps === false,
     "des booleens ordinaires passent");

  /* Ce qui motivait la borne : un objet arbitraire s'installait tel quel
     dans config.json, puis etait relu et reanalyse a chaque demarrage. */
  const bruyant = {};
  for (let i = 0; i < 500; i++) bruyant["mod" + i] = true;
  ok(Object.keys(nettoieMods(bruyant)).length === 200,
     "le nombre de cles est plafonne : " + Object.keys(nettoieMods(bruyant)).length);

  const melange = nettoieMods({
    bon: true,
    profond: { encore: { encore: 1 } },
    texte: "vrai",
    nombre: 1,
    ["x".repeat(200)]: true,
  });
  ok(Object.keys(melange).length === 1 && melange.bon === true,
     "seuls les booleens a nom court survivent : " + JSON.stringify(melange));
}

console.log("\n=== Le jeton de presence ne fuit pas vers l'interface ===");
{
  /* Il est ecrit dans config.json pour le mod, mais il n'a rien a faire
     dans le pont vers le renderer : publicCfg() enumere ses champs un par
     un, et presenceToken n'y figure pas. Cette assertion echouera si
     quelqu'un remplace cette enumeration par une copie en bloc. */
  const bloc = mainSrc.slice(mainSrc.indexOf("function publicCfg()"),
                             mainSrc.indexOf("ipcMain.handle(\"cfg-get\""));
  /* Les deux ancres existent, et dans cet ordre.
   *
   * Une ancre renommee donne une tranche vide, et les deux assertions
   * d'ABSENCE qui suivent y passeraient en declarant un garde en place sur
   * un texte qu'elles ne lisent plus. Une assertion de presence echouerait
   * bruyamment ; une absence, non. */
  ok(bloc.length > 0, "le corps de publicCfg() est bien delimite");

  ok(!bloc.includes("presenceToken"),
     "publicCfg() ne renvoie pas le jeton de presence");
  ok(!/\.\.\.cfg|Object\.assign\(\{\}, cfg\)/.test(bloc),
     "publicCfg() enumere ses champs, il ne recopie pas cfg en bloc");

  const cles = mainSrc.slice(mainSrc.indexOf("const ALLOWED_KEYS"),
                             mainSrc.indexOf("function publicCfg()"));
  ok(cles.length > 0, "la liste ALLOWED_KEYS est bien delimitee");

  ok(!cles.includes("presenceToken"),
     "et cfg-set ne laisse pas l'interface le poser elle-meme");

  /* Meme regle pour le jeton de l'API locale, et pour une raison plus
     forte : celui-la autorise a MODIFIER les reglages. S'il transitait par
     publicCfg(), il se lirait dans le processus de rendu — c'est-a-dire a
     un endroit ou une faille du moteur de rendu suffirait a l'obtenir,
     alors qu'il n'a de sens que sur le disque, pour le mod. */
  ok(!bloc.includes("localToken"),
     "publicCfg() ne renvoie pas le jeton de l'API locale");
  ok(!cles.includes("localToken") && !cles.includes("localApi"),
     "et cfg-set ne laisse poser ni le jeton local ni son adresse");
}

console.log("\n=== Le launcher reste seul ecrivain de config.json ===");
{
  /* Le mod tourne dans un autre processus et lit le MEME config.json. S'il
     y ecrivait aussi, deux ecrivains se disputeraient un fichier dont le
     launcher garde une copie en memoire : le dernier a fermer gagnerait, et
     le joueur perdrait sans un mot ce qu'il vient de regler dans l'autre.

     D'ou le detour par l'API locale : le jeu DEMANDE, le launcher applique.
     Ces assertions figent ce sens-la. */
  ok(/function appliquerReglageMod\(id, actif\)/.test(mainSrc),
     "le launcher expose un point d'application des reglages du jeu");
  ok(/onReglage: \(id, actif\) => appliquerReglageMod\(id, actif\)/.test(mainSrc),
     "et l'API locale le lui transmet, plutot que d'ecrire elle-meme");

  const app = mainSrc.slice(mainSrc.indexOf("function appliquerReglageMod"),
                            mainSrc.indexOf("/* Construit a la demande"));

  /* Un identifiant inconnu est refuse, jamais ajoute : sans cela le jeu
     ferait grossir config.json de cles que rien ne lit. */
  ok(/if \(!modDuCatalogue\(id\)\)/.test(app),
     "un identifiant inconnu du launcher est refuse plutot qu'ajoute");
  /* La reference est le catalogue, pas cfg.mods : cfg.mods ne porte que
     les mods deja touches, et un mod jamais bascule ne pouvait plus etre
     regle depuis le jeu (revue du 07/12/2026, G1). */
  ok(!/hasOwnProperty\.call\(mods, id\)/.test(app),
     "et la reference n'est plus cfg.mods, mais le catalogue");
  ok(/function modDuCatalogue\(id\)[\s\S]{0,400}MOD_CATALOG[\s\S]{0,400}new Set\(\)|function modDuCatalogue\(id\)[\s\S]{0,400}new Set\(\)[\s\S]{0,400}MOD_CATALOG/.test(mainSrc),
     "le catalogue est lu dans un Set (aucune cle heritee comme __proto__)");
  ok(/typeof actif !== "boolean"/.test(app),
     "l'etat doit etre un booleen, pas une valeur qu'on interprete");
  ok(/writeCfg\(cfg\)/.test(app),
     "le changement est bien persiste");
  ok(/mods-changed/.test(app),
     "et l'interface est prevenue, pour que les deux ecrans ne se contredisent pas");
}

console.log("\n--- Erreurs ---");
console.log(fails === 0 ? "  aucune" : "  " + fails);
if (fails > 0) process.exit(1);
