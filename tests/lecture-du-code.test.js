"use strict";

/* L'outil qui lit le code pour quatre-vingts autres tests.
 *
 * ------------------------------------------------------------------------
 * Pourquoi ce fichier existe
 * ------------------------------------------------------------------------
 *
 * `codeSeul()` et `sansCommentaires()` sont la lunette a travers laquelle la
 * plupart des tests de ce depot regardent le code. Ils n'avaient aucun test
 * a eux. C'est ainsi qu'une limite declaree « connue et assumee » a pu
 * devenir un trou de cent huit mille caracteres sans que rien ne bronche.
 *
 * Le defaut, mesure : main.js porte deux fois ce filtre de metacaracteres
 * d'interpreteur de commandes —
 *
 *     if (/[;&|`$\n\r<>"']/.test(brut)) continue;
 *
 * Accent grave, guillemet et apostrophe dans un meme litteral. Le balayage
 * prenait l'accent grave pour le debut d'un gabarit et avalait tout jusqu'au
 * suivant : vingt-deux des cinquante-neuf `ipcMain.handle` du fichier
 * disparaissaient. Une assertion de PRESENCE echouait sur du code present ;
 * une assertion d'ABSENCE passait a vide, ce qui est bien pire — elle
 * declarait un garde en place sur un fichier qu'elle ne lisait plus.
 *
 * Un outil de test qui ment sur le code qu'il lit est pire que pas d'outil.
 * D'ou ce fichier, qui le tient.
 */

const fs = require("fs");
const path = require("path");
const { codeSeul, sansCommentaires } = require("./helpers/code-seul");

const ROOT = path.resolve(__dirname, "..");

let fails = 0;
const ok = (c, l) => {
  console.log((c ? "  ok   " : "  ECHEC") + "  " + l);
  if (!c) fails++;
};

console.log("");
console.log("=== Un litteral d'expression reguliere n'avale pas la suite ===");
{
  /* Le cas reel, reduit. Le `APRES` doit survivre aux deux lectures : c'est
     le code qui vient apres le litteral piege. */
  const piege = [
    "const a = 1;",
    "if (/[;&|`$<>\"']/.test(x)) return;",
    "const APRES = 2;",
  ].join("\n");

  ok(codeSeul(piege).includes("const APRES = 2;"),
     "codeSeul : le code qui suit reste visible");
  ok(sansCommentaires(piege).includes("const APRES = 2;"),
     "sansCommentaires : le code qui suit reste visible");

  /* Et le litteral lui-meme est CONSERVE. Plusieurs tests de securite de ce
     depot verifient la presence de ce filtre precis : le vider aurait retire
     d'un fichier de securite la seule ligne qui compte. */
  ok(codeSeul(piege).includes("[;&|`$<>\"']"),
     "le filtre lui-meme est conserve, parce que c'est du code");
}

console.log("");
console.log("=== Une division n'est pas prise pour une expression ===");
{
  /* Apres une valeur — identifiant, nombre, parenthese fermante — un `/`
     divise. Le confondre avec une regex consommerait du code. */
  const div = "const r = total / lignes;\nconst APRES = 1;";
  ok(codeSeul(div).includes("total / lignes"),
     "une division simple traverse intacte");
  ok(codeSeul(div).includes("const APRES = 1;"),
     "et ce qui suit aussi");

  const div2 = "const m = (a + b) / 2;\nconst ENCORE = 3;";
  ok(codeSeul(div2).includes("const ENCORE = 3;"),
     "apres une parenthese fermante non plus");
}

console.log("");
console.log("=== Chaque lecture fait ce qu'elle annonce ===");
{
  const src = [
    "/* une prose qui cite le mot CIBLE */",
    "const s = \"CIBLE dans une chaine\";",
    "// un commentaire de ligne qui dit CIBLE",
    "appeler(CIBLE);",
  ].join("\n");

  const seul = codeSeul(src);
  const sansP = sansCommentaires(src);

  /* codeSeul : la prose ET le contenu des chaines disparaissent. Un
     commentaire qui decrit le code ne doit pas pouvoir satisfaire une
     assertion de structure — piege tombe plusieurs fois ici. */
  ok((seul.match(/CIBLE/g) || []).length === 1,
     "codeSeul ne laisse que la mention qui est du code");
  ok(seul.includes("\"\""), "et les chaines sont videes, delimiteurs gardes");

  /* sansCommentaires : la prose disparait, les chaines restent. Une
     assertion sur un identifiant d'element en a besoin. */
  ok((sansP.match(/CIBLE/g) || []).length === 2,
     "sansCommentaires garde le code et sa chaine");
  ok(!sansP.includes("prose qui cite"), "mais pas la prose");
}

console.log("");
console.log("=== Un gabarit multiligne reste un gabarit ===");
{
  const src = [
    "const t = `une",
    "ligne CIBLE et une autre`;",
    "const APRES = 1;",
  ].join("\n");
  ok(codeSeul(src).includes("const APRES = 1;"),
     "le code qui suit un gabarit multiligne survit");
  ok(!codeSeul(src).includes("ligne CIBLE"),
     "et son contenu est bien vide");
}

console.log("");
console.log("=== Sur les vrais fichiers, rien ne disparait ===");
{
  /* L'epreuve qui aurait attrape le defaut.
   *
   * On ne cite aucun nombre fige — un depot vivant en ajoute — mais on exige
   * que ce qui existe dans le brut existe apres lecture. Les jalons choisis
   * sont des formes de CODE, jamais des chaines : codeSeul vide les chaines
   * a dessein, et les y chercher serait une fausse alerte. */
  const JALONS = [
    ["main.js", ["ipcMain.handle(", "ipcMain.on(", "function ", "await "]],
    ["api/server.js", ["url.pathname ===", "return json(", "function "]],
    ["core/FabricInstaller.js", ["static ", "this.gameDir", "fs.existsSync("]],
    ["renderer/app.js", ["addEventListener(", "function ", "await eg."]],
    ["auth.js", ["async function", "return {"]],
    ["launcher.js", ["function ", "path.join("]],
  ];

  for (const [fichier, jalons] of JALONS) {
    const brut = fs.readFileSync(path.join(ROOT, fichier), "utf8");
    const seul = codeSeul(brut);
    const sansP = sansCommentaires(brut);

    for (const j of jalons) {
      const compte = (s) => s.split(j).length - 1;
      const attendu = compte(brut);
      if (attendu === 0) continue;   // le jalon ne concerne pas ce fichier

      const vuSeul = compte(seul);
      const vuSansP = compte(sansP);

      /* Un jalon CITE DANS UN COMMENTAIRE doit disparaitre : c'est le
         travail de la lecture, pas une perte.

         Ce test exigeait l'egalite stricte, et rougissait donc des qu'un
         commentaire mentionnait « await eg. » ou « function » — une
         contrainte sur la REDACTION, que rien ne justifie. Il l'a fait
         deux fois en une seance, chaque fois sur un commentaire qui
         documentait correctement le code voisin.

         Ce qu'il faut verifier, c'est qu'aucune occurrence ne disparait
         SANS raison : brut = ce qui reste + ce qui etait en commentaire.
         L'egalite redevient exacte, et la prose redevient libre. */
      const dansCommentaires = (() => {
        const blocs = brut.match(/\/\*[\s\S]*?\*\//g) || [];
        const lignes = brut.match(/\/\/[^\n]*/g) || [];
        return [...blocs, ...lignes].reduce((n, c) => n + compte(c), 0);
      })();

      ok(vuSeul + dansCommentaires === attendu,
         fichier + " : « " + j + " » " + vuSeul + " + " + dansCommentaires
         + " en commentaire = " + attendu + " apres codeSeul");
      ok(vuSansP + dansCommentaires === attendu,
         fichier + " : « " + j + " » " + vuSansP + " + " + dansCommentaires
         + " en commentaire = " + attendu + " apres sansCommentaires");
    }
  }
}

console.log("");
console.log("--- Erreurs ---");
console.log(fails === 0 ? "  aucune" : "  " + fails);
if (fails > 0) process.exit(1);
