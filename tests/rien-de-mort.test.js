"use strict";

/* Une methode publique que personne n'appelle est une fonction a moitie
 * construite.
 *
 * ------------------------------------------------------------------------
 * Pourquoi ce fichier existe
 * ------------------------------------------------------------------------
 *
 * Le defaut qui revient le plus souvent dans ce depot n'est pas une erreur de
 * calcul : c'est une chaine cablee d'un seul cote, qui echoue en silence.
 * Elle a toujours la meme signature dans le code — une methode ecrite,
 * complete, correcte, et dont personne ne prononce le nom.
 *
 * Un balayage des deux arbres en a trouve vingt et vingt-trois. Parmi elles,
 * et sans qu'aucun test ni aucune compilation ne s'en plaigne :
 *
 *   - `ShopManager.unequipAll()` : treize emplacements se vidaient un par un
 *     alors que le code pour le faire d'un coup existait ;
 *   - `AmisEverGreen.retirer()` et `repondre()` : l'ecran Amis 1.8.9 ne
 *     savait ni accepter une demande ni retirer un ami, et les pseudos des
 *     demandes etaient DEJA transmis « pour repondre d'ici » ;
 *   - `AutoTextMod.setMacro()` : le texte des macros restait en dur, donc
 *     seulement modifiable en recompilant ;
 *   - `WaypointsMod.addWaypoint()` : la liste des reperes restait vide pour
 *     toujours, et le mod n'affichait jamais rien ;
 *   - cinq `invalidate()` de textures cosmetiques : changer de cape ne se
 *     voyait qu'au redemarrage du jeu ;
 *   - `CapeTexture.invalidate()` cote 1.21, pendant que les textures du
 *     chapeau et des ailes n'avaient meme pas de quoi etre oubliees.
 *
 * Aucune de ces absences ne se signalait. C'est pour cela qu'un balayage
 * ponctuel ne suffit pas : il faut qu'il tourne a chaque fois.
 *
 * ------------------------------------------------------------------------
 * Ce qui a le droit d'etre « mort », et pourquoi
 * ------------------------------------------------------------------------
 *
 * Trois cas legitimes, et chacun porte sa raison dans la liste ci-dessous.
 * Y ajouter une ligne doit rester inconfortable : c'est le moment ou l'on
 * decide qu'une fonction restera inachevee.
 */

const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");
const { codeSeul } = require("./helpers/code-seul");

const ROOT = path.resolve(__dirname, "..");

let fails = 0;
const ok = (c, l) => {
  console.log((c ? "  ok   " : "  ECHEC") + "  " + l);
  if (!c) fails++;
};

/* Ce que le JEU, le systeme de mixins ou une bibliotheque appelle a notre
   place. Le nom suffit : aucune de ces methodes n'est a nous. */
const CADRE = new Set([
  "main", "onInitializeClient", "onInitialize", "toString", "equals",
  "hashCode", "run", "accept", "apply", "compare", "close", "init",
  "render", "tick", "mouseClicked", "mouseDragged", "mouseReleased",
  "keyPressed", "charTyped", "keyTyped", "resize", "removed", "onClose",
  "shouldPause", "shouldCloseOnEsc", "renderBackground", "getModId",
  "reglages", "handleTextClick", "mouseScrolled", "filesDragged",
  "shouldPauseGame", "registerKeys", "dessine", "hauteur", "largeur",
]);

/* Les exceptions NOMMEES, avec la raison. « classe.methode ». */
const TOLEREES = {
  /* AWT appelle ces trois-la quand le presse-papiers lit la donnee : la
     classe implemente Transferable, et c'est le systeme qui s'en sert. */
  "CaptureEverGreen.getTransferData": "appelee par AWT (Transferable)",
  "CaptureEverGreen.getTransferDataFlavors": "appelee par AWT (Transferable)",
  "CaptureEverGreen.isDataFlavorSupported": "appelee par AWT (Transferable)",

  /* L'executeur appelle newThread quand il cree son fil. */
  "EverGreenPresence.newThread": "appelee par l'executeur (ThreadFactory)",

  /* Enveloppe de compatibilite : elle existe pour que le code porte depuis
     la 1.21 compile sans changement, et son en-tete le dit. La supprimer
     rendrait le portage du prochain mod plus penible, pas plus propre. */
  "RenderTickCounter.getTickProgress": "parite d'API avec la 1.21, documentee",

  /* « replay » figure dans INDISPONIBLES : un chronometre sans
     enregistrement, marque « SANS EFFET » dans l'ecran des mods. La facade
     est ASSUMEE et affichee comme telle ; sa bascule n'a donc pas
     d'appelant, et c'est coherent. */
  "ReplayModMod.toggleRecording": "mod declare INDISPONIBLE, facade assumee",
};

function codeDe(f) {
  return codeSeul(fs.readFileSync(path.join(ROOT, f), "utf8"));
}

const suivis = execSync("git ls-files", { cwd: ROOT, encoding: "utf8" })
  .split("\n").map((s) => s.trim()).filter(Boolean);

for (const arbre of ["mods-source", "mods-source-1.21"]) {
  console.log("");
  console.log("=== " + arbre + " : tout ce qui est public est appele ===");

  const java = suivis.filter(
    (f) => f.startsWith(arbre + "/src/") && /\.java$/.test(f));

  ok(java.length > 50, "l'arbre est bien lu : " + java.length + " fichiers");

  const corpus = {};
  for (const f of java) corpus[f] = codeDe(f);

  const mortes = [];

  for (const f of java) {
    const src = corpus[f];
    const classe = path.basename(f, ".java");

    /* Toute methode publique, quelle que soit son indentation.
     *
     * La premiere version de ce balayage exigeait exactement quatre espaces
     * avant `public`, et manquait donc tout fichier indente autrement —
     * dont CapeTexture, ou deux methodes mortes dormaient. */
    const noms = new Set();
    const motifDecl =
      /\bpublic\s+(?:static\s+|final\s+|abstract\s+|synchronized\s+)*[\w.$<>[\],?\s]+?\s(\w+)\s*\(/g;
    for (const m of src.matchAll(motifDecl)) noms.add(m[1]);

    for (const nom of noms) {
      if (CADRE.has(nom) || nom === classe) continue;

      /* TOUTE mention du nom, pas « nom( ».
       *
       * `HudRenderCallback.EVENT.register(HudRenderer::renderHud)` est une
       * reference de methode : aucune parenthese ne la suit. Ne compter que
       * la syntaxe d'appel declarait mort le dessin ENTIER du HUD 1.21. */
      const motif = new RegExp("\\b" + nom + "\\b", "g");

      const ici = (src.match(motif) || []).length;
      let ailleurs = 0;
      for (const g of java) {
        if (g === f) continue;
        ailleurs += (corpus[g].match(motif) || []).length;
      }

      /* Une seule mention dans son fichier et aucune ailleurs : la
         declaration, et rien d'autre. Deux comptent comme un emploi — une
         delegation interne en est un. */
      if (ailleurs === 0 && ici <= 1) mortes.push(classe + "." + nom);
    }
  }

  const inattendues = mortes.filter((m) => !(m in TOLEREES));
  const attendues = mortes.filter((m) => m in TOLEREES);

  ok(inattendues.length === 0,
     inattendues.length === 0
       ? "aucune methode publique sans appelant"
       : inattendues.length + " sans appelant : " + inattendues.join(", "));

  for (const m of attendues) {
    console.log("  (tolere) " + m.padEnd(42) + TOLEREES[m]);
  }
}

console.log("");
console.log("=== Et la liste des exceptions ne grossit pas en silence ===");
{
  /* Chaque tolerance porte une raison non vide : c'est ce qui rend l'ajout
     d'une ligne inconfortable, et donc rare. */
  for (const [k, v] of Object.entries(TOLEREES)) {
    ok(typeof v === "string" && v.length > 12, k + " : la raison est ecrite");
  }

  /* Un plafond. Pas une regle morale : un simple rappel que cette liste
     decrit ce qui restera inachevee, et qu'elle n'est pas un debarras. */
  const n = Object.keys(TOLEREES).length;
  ok(n <= 8, "les exceptions restent peu nombreuses : " + n);
}

console.log("");
console.log("--- Erreurs ---");
console.log(fails === 0 ? "  aucune" : "  " + fails);
if (fails > 0) process.exit(1);
