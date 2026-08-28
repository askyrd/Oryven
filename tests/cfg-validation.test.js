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
  ok(/path\.isAbsolute/.test(bloc.slice(0, 900)),
     "javaPath : un chemin absolu est exige");
  ok(/basename/.test(bloc.slice(0, 900)),
     "javaPath : le nom du binaire est verifie");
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
  if (/[;&|`$\n\r<>"']/.test(brut)) return false;
  if (!path.isAbsolute(brut)) return false;
  const base = path.basename(brut).toLowerCase();
  return base === "java" || base === "java.exe" || base === "javaw.exe";
}

function accepteDossier(v) {
  if (typeof v !== "string") return false;
  const brut = v.trim();
  if (brut === "") return true;
  if (brut.length > 512) return false;
  if (/[;&|`$\n\r<>"']/.test(brut)) return false;
  if (!path.isAbsolute(brut)) return false;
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
  ok(!bloc.includes("presenceToken"),
     "publicCfg() ne renvoie pas le jeton de presence");
  ok(!/\.\.\.cfg|Object\.assign\(\{\}, cfg\)/.test(bloc),
     "publicCfg() enumere ses champs, il ne recopie pas cfg en bloc");

  const cles = mainSrc.slice(mainSrc.indexOf("const ALLOWED_KEYS"),
                             mainSrc.indexOf("function publicCfg()"));
  ok(!cles.includes("presenceToken"),
     "et cfg-set ne laisse pas l'interface le poser elle-meme");
}

console.log("\n--- Erreurs ---");
console.log(fails === 0 ? "  aucune" : "  " + fails);
if (fails > 0) process.exit(1);
