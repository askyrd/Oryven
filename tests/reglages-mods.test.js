/**
 * Les reglages par mod : la chaine entiere, et le piege qu'elle pose.
 *
 * ------------------------------------------------------------------------
 * Ce que ce fichier garde
 * ------------------------------------------------------------------------
 *
 * Un reglage traverse six endroits avant d'exister : le mod le declare,
 * l'ecran le dessine, ModManager le lit et l'ecrit, l'API locale le
 * transporte, le launcher le retient. C'est exactement la forme de chaine
 * qui a deja echoue deux fois dans ce depot — cablee d'un cote, muette de
 * l'autre, sans une erreur.
 *
 * ------------------------------------------------------------------------
 * Et la recursion
 * ------------------------------------------------------------------------
 *
 * Le piege est discret et mortel. `HudMod.opt()` demande sa valeur a
 * `ModManager.option()`, qui demande au mod sa DECLARATION, c'est-a-dire
 * `reglages()`. Un `reglages()` qui appellerait `opt()` — pour choisir un
 * libelle, pour calculer une borne — se rappellerait donc lui-meme sans fin,
 * et le jeu tomberait sur un debordement de pile au premier affichage du
 * panneau.
 *
 * Rien dans le compilateur ne peut le voir : les deux methodes sont
 * parfaitement valides, et c'est leur mise en relation qui boucle. Un
 * commentaire ne suffirait pas — le prochain mod sera ecrit par quelqu'un
 * qui ne l'aura pas lu.
 */

const fs = require("fs");
const path = require("path");
const { codeSeul } = require("./helpers/code-seul");

let fails = 0;
const ok = (c, l) => {
  console.log((c ? "  ok   " : "  ECHEC") + "  " + l);
  if (!c) fails++;
};

const ROOT = path.resolve(__dirname, "..");

const ARBRES = [
  { nom: "1.8.9", dir: "mods-source" },
  { nom: "1.21", dir: "mods-source-1.21" },
];

const base = (a) => path.join(ROOT, a.dir, "src/main/java/fr/evergreen/mods");
const lire = (a, p) => fs.readFileSync(path.join(base(a), p), "utf8");

console.log("\n=== Un reglage se declare, il ne s'enumere pas ===");
for (const arbre of ARBRES) {
  const reglage = codeSeul(lire(arbre, "Reglage.java"));

  /* Trois formes, et elles se valident par CONSTRUCTION. Un champ de texte
     libre aurait demande une validation ecrite ailleurs — c'est-a-dire
     oubliee dans un des trois chemins qui ecrivent. */
  ok(/BASCULE = 0/.test(reglage) && /CURSEUR = 1/.test(reglage) && /CHOIX   = 2/.test(reglage),
     arbre.nom + " : trois formes de reglage, pas davantage");

  /* normaliser() est le seul juge. S'il cessait de borner, une valeur
     quelconque de config.json arriverait jusqu'au rendu. */
  ok(/String normaliser\(String/.test(reglage),
     arbre.nom + " : une seule fonction juge les valeurs");
  ok(/n = min \+ Math\.round/.test(reglage),
     arbre.nom + " : un curseur est ramene au cran le plus proche");

  const hudmod = codeSeul(lire(arbre, "HudMod.java"));
  ok(/List<Reglage> reglages\(\)/.test(hudmod),
     arbre.nom + " : HudMod porte la declaration");
  ok(/Collections\.emptyList\(\)/.test(hudmod),
     arbre.nom + " : et un mod sans reglage n'a rien a ecrire");

  const mm = codeSeul(lire(arbre, "ModManager.java"));
  ok(/static String option\(String modId, String cle, String defaut\)/.test(mm),
     arbre.nom + " : ModManager sert les valeurs");
  /* En 1.8.9 la signature porte en plus le rappel de l'ecriture, partie en
     fond (ModManager.Retour) : la requete ne part plus du fil de rendu. */
  ok(/static boolean setOption\((?:final )?String modId, (?:final )?String cle, String valeur(?:,\s*Retour retour)?\)/.test(mm),
     arbre.nom + " : et les pose");

  /* Le point qui compte : une valeur SANS declaration n'est pas servie.
     La servir reviendrait a laisser un fichier decider du comportement
     sans qu'une seule ligne du programme ne l'ait prevu. */
  ok(/if \(r == null\) return defaut;/.test(mm),
     arbre.nom + " : une cle que le mod ne declare pas rend le defaut");
  ok(/r\.normaliser\(brut\)/.test(mm),
     arbre.nom + " : et une valeur hors bornes aussi");
}

console.log("\n=== Un reglages() qui lit un reglage boucle sans fin ===");
for (const arbre of ARBRES) {
  const dir = path.join(base(arbre), "mods");
  const fichiers = fs.readdirSync(dir).filter((f) => f.endsWith(".java"));

  let examines = 0;
  for (const f of fichiers) {
    const src = codeSeul(fs.readFileSync(path.join(dir, f), "utf8"));
    const i = src.indexOf("reglages()");
    if (i < 0) continue;
    examines++;

    /* Le corps de reglages(), des accolades ouvrantes a la fermeture de
       meme niveau : compter les accolades plutot que chercher un motif
       d'indentation, qui serait faux sur la moitie du depot — la moitie
       des mods indente a la tabulation, l'autre a l'espace. */
    const debut = src.indexOf("{", i);
    let profondeur = 0;
    let fin = debut;
    for (let k = debut; k < src.length; k++) {
      if (src[k] === "{") profondeur++;
      else if (src[k] === "}") {
        profondeur--;
        if (profondeur === 0) { fin = k; break; }
      }
    }
    const corps = src.slice(debut, fin);

    /* Le corps a bien ete delimite, et il faut le dire AVANT de s'en servir.
     *
     * Sans ce controle, un `reglages()` dont l'accolade fermante n'est pas
     * trouvee donne une tranche vide, et l'assertion d'ABSENCE qui suit y
     * passe : elle declarerait le mod sain sans rien avoir lu. Une assertion
     * de presence echouerait bruyamment ; une absence, non — c'est toute la
     * difference, et c'est ce qui rend ces tranches dangereuses. */
    ok(corps.length > 0,
       arbre.nom + " / " + f.replace(".java", "")
         + " : le corps de reglages() est delimite");

    ok(!/\bopt\(/.test(corps),
       arbre.nom + " / " + f.replace(".java", "")
       + " : sa declaration ne lit aucun reglage");
  }

  ok(examines > 0, arbre.nom + " : " + examines + " mod(s) declarent des reglages");
}

console.log("\n=== La chaine jusqu'au launcher ===");
{
  const api = fs.readFileSync(path.join(ROOT, "api/server.js"), "utf8");
  const mainJs = fs.readFileSync(path.join(ROOT, "main.js"), "utf8");
  const local = fs.readFileSync(path.join(ROOT, "core/LocalApi.js"), "utf8");

  ok(/\/v1\/settings\/mod-option/.test(api),
     "l'API locale porte la route");
  ok(/jetonValide\(req\.headers\["x-evergreen-local"\]\)/.test(
       api.slice(api.indexOf("/v1/settings/mod-option"),
                 api.indexOf("/v1/settings/mod-option") + 900)),
     "et elle exige le jeton local");

  /* La valeur finit dans config.json, relu a chaque demarrage : un
     caractere de controle n'y a aucun sens comme reglage, et tout son sens
     comme moyen de brouiller un fichier qu'on relit. */
  ok(/sansCaractereDeControle/.test(api) && /sansCaractereDeControle/.test(mainJs),
     "les deux couches refusent les caracteres de controle");
  ok(/OPTIONS_MAX_MODS/.test(mainJs) && /OPTIONS_MAX_PAR_MOD/.test(mainJs),
     "et le launcher plafonne ce qu'il accumule");

  /* Le pont. Un rappel ajoute d'un cote et oublie de l'autre donne une
     route qui repond 501 sans que rien n'explique pourquoi — c'est
     exactement ce qui etait arrive a l'echelle du HUD. */
  ok(/onModOption/.test(api) && /onModOption/.test(local) && /onModOption/.test(mainJs),
     "le rappel traverse les trois couches");

  /* Et un mod que le launcher ne connait pas n'entre pas : sans cette
     garde, config.json accumulerait des entrees que plus rien ne lit. */
  const bloc = mainJs.slice(mainJs.indexOf("function appliquerOptionMod"),
                            mainJs.indexOf("const MAX_SERVEURS"));
  ok(/mod inconnu du launcher/.test(bloc),
     "un identifiant inconnu est refuse");
}

console.log("\n=== Le panneau de detail montre ce que le mod declare ===");
for (const arbre of ARBRES) {
  const ecran = codeSeul(lire(arbre, "screen/EverGreenModsScreen.java"));

  ok(/drawDetail\(/.test(ecran), arbre.nom + " : l'ecran a un panneau de detail");
  ok(/mod\.reglages\(\)/.test(ecran),
     arbre.nom + " : il lit la declaration du mod, il n'enumere rien");

  /* Un mod sans reglage doit le DIRE. Un panneau vide se lit comme une
     panne de l'ecran, pas comme une absence de reglage. */
  ok(/rs\.isEmpty\(\)/.test(ecran),
     arbre.nom + " : et un mod sans reglage le dit au lieu de rester vide");

  /* Les trois formes sont dessinees. Une forme declarable et non
     dessinable serait un reglage qu'on ne peut pas changer. */
  ok(/Reglage\.BASCULE/.test(ecran) && /Reglage\.CHOIX/.test(ecran),
     arbre.nom + " : les trois formes ont leur ligne");
}


console.log("");
console.log("--- Erreurs ---");
console.log(fails === 0 ? "  aucune" : "  " + fails);
if (fails > 0) process.exit(1);
