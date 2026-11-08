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

console.log("");
console.log("=== Une statique publique est appelee de maniere QUALIFIEE ===");
{
  /* Pourquoi cette section s'ajoute a celle du dessus.
   *
   * Le balayage precedent cherche le nom NU dans tout le corpus. C'est
   * volontaire : une reference de methode — `HudRenderer::renderHud` — n'a
   * pas de parenthese, et ne compter que la syntaxe d'appel declarait mort
   * le dessin entier du HUD 1.21.
   *
   * Mais ce choix ouvre un trou, et il a coute cher : un nom COURANT passe
   * toujours. `EverGreenTitleScreen.register()` est restee en place apres
   * avoir ete remplacee par TitleScreenSwapper — cent quatre-vingt-cinq
   * lignes que plus rien n'appelait — parce que « register » apparait
   * forcement ailleurs dans un arbre qui enregistre des canaux, des
   * evenements et des ecrans.
   *
   * Pour une statique PUBLIQUE, le trou se ferme sans rien perdre : depuis
   * un autre fichier, on ne peut l'atteindre que qualifiee —
   * `Classe.methode`, `Classe::methode`, ou un import statique. On exige
   * donc cela, et le nom nu ne suffit plus.
   *
   * Si elle n'est appelee que depuis son propre fichier, elle n'a pas a
   * etre publique : ce n'est pas du zele, c'est ce qui fait qu'on remarque
   * le jour ou plus personne ne l'appelle du tout. */

  for (const arbre of ["mods-source", "mods-source-1.21"]) {
    const java = suivis.filter(
      (f) => f.startsWith(arbre + "/src/") && /\.java$/.test(f));

    /* Les tests Java de l'arbre comptent comme appelants.
     *
     * Ils vivent dans `<arbre>/tests/`, hors de `src/`, et sont compiles
     * par `npm run test:java`. Sans eux, ce garde a reclame qu'on rende
     * privee `CosmeticLibrary.cheminSur()` — que `CosmeticLibraryTest`
     * appelle. La voie Java a refuse de compiler et rattrape la bevue,
     * mais un garde qui pousse a casser un test est un garde a corriger :
     * il jugeait sur un corpus plus etroit que la realite. */
    const appelants = suivis.filter(
      (f) => f.startsWith(arbre + "/") && /\.java$/.test(f));

    ok(java.length > 50, arbre + " : l'arbre est bien lu (" + java.length + " fichiers)");
    ok(appelants.length > java.length,
       arbre + " : " + (appelants.length - java.length)
       + " test(s) Java comptent aussi comme appelants");

    const corpus = {};
    for (const f of appelants) corpus[f] = codeDe(f);

    const nonQualifiees = [];

    for (const f of java) {
      const src = corpus[f];
      const classe = path.basename(f, ".java");

      /* Les mixins sont exclus : leur point d'entree est nomme dans un
         fichier JSON, pas appele depuis du Java. */
      if (/[\\/]mixin[\\/]/.test(f)) continue;

      const noms = new Set();
      const motifDecl =
        /\bpublic\s+static\s+(?:final\s+|synchronized\s+)*[\w.$<>[\],?\s]+?\s(\w+)\s*\(/g;
      for (const m of src.matchAll(motifDecl)) noms.add(m[1]);

      for (const nom of noms) {
        if (CADRE.has(nom) || nom === classe || nom === "main") continue;

        let vu = false;
        for (const g of appelants) {
          if (g === f) continue;
          const s = corpus[g];
          if (new RegExp("\\b" + classe + "\\s*(?:\\.|::)\\s*" + nom + "\\b").test(s)
              || new RegExp("import\\s+static\\s+[\\w.]*" + classe + "\\." + nom + "\\b").test(s)
              || new RegExp("import\\s+static\\s+[\\w.]*" + classe + "\\.\\*").test(s)) {
            vu = true;
            break;
          }
        }
        if (!vu) nonQualifiees.push(classe + "." + nom);
      }
    }

    const inattendues = nonQualifiees.filter((m) => !(m in TOLEREES));
    ok(inattendues.length === 0,
       inattendues.length === 0
         ? arbre + " : toute statique publique est appelee d'ailleurs, qualifiee"
         : arbre + " : " + inattendues.length
           + " statique(s) publique(s) que personne n'appelle de l'exterieur — "
           + "rends-la privee, ou retire-la : " + inattendues.join(", "));
  }
}

console.log("");
console.log("=== Un parametre prive qu'on recoit est un parametre qu'on lit ===");
{
  /* Ce balayage a produit la trente-huitieme passe.
   *
   * `delta` traversait le menu sans etre lu. En cherchant le MOTIF plutot
   * que le cas, on en a trouve cinquante-sept, onze vrais une fois ecartes
   * les records et les mixins — et deux n'etaient pas des scories de style :
   * un ecran qui recevait la souris sans s'en servir, et surtout une
   * exception reseau recue et jetee, qui laissait le journal annoncer une
   * panne sans jamais dire laquelle.
   *
   * On ne regarde que les methodes PRIVEES : leur signature appartient au
   * projet. Une methode publique peut redefinir une API du jeu, et devoir
   * accepter un parametre qu'elle n'emploie pas n'est alors pas un defaut
   * mais une obligation. Meme raison pour les mixins, dont la signature est
   * imposee par la methode cible, et pour les records, dont les composants
   * passent par des accesseurs. */

  const sansChaines = (s) => s.replace(/"(\\.|[^"\\])*"/g, '""');

  /* Le corps d'une methode, par comptage d'accolades. Une regex ne sait pas
     ou une methode finit, et s'arreter a la premiere accolade fermante
     ferait passer pour mort tout parametre lu apres un `if`. */
  function corpsDe(src, depuis) {
    const i = src.indexOf("{", depuis);
    if (i < 0) return null;
    let n = 0;
    for (let j = i; j < src.length; j++) {
      if (src[j] === "{") n++;
      else if (src[j] === "}") { n--; if (n === 0) return src.slice(i + 1, j); }
    }
    return null;
  }

  for (const arbre of ["mods-source", "mods-source-1.21"]) {
    const java = suivis.filter(
      (f) => f.startsWith(arbre + "/src/") && /\.java$/.test(f)
             && !/[\\/]mixin[\\/]/.test(f));

    ok(java.length > 40, arbre + " : " + java.length + " fichiers balayes (mixins exclus)");

    const morts = [];
    let signaturesVues = 0;

    for (const f of java) {
      const src = sansChaines(codeDe(f));
      /* `(?!record\b)` ecarte les records : « private record Hotspot(int x,
         … ) » n'est pas une methode, et ses composants se lisent par
         accesseur. Sans cette exclusion, le balayage rendait quarante-six
         faux positifs pour onze vrais. */
      const re =
        /\bprivate\s+(?:static\s+)?(?:final\s+)?(?!record\b)[\w<>[\],.\s]+?\s+(\w+)\s*\(([^)]*)\)\s*\{/g;

      let m;
      while ((m = re.exec(src)) !== null) {
        const methode = m[1];
        const params = m[2].trim();
        if (!params) continue;

        const corps = corpsDe(src, m.index + m[0].length - 1);
        if (corps === null) continue;
        signaturesVues++;

        for (const p of params.split(",")) {
          const mots = p.trim().split(/\s+/);
          const nom = mots[mots.length - 1].replace(/\[\]/g, "");
          if (!/^[a-zA-Z_]\w*$/.test(nom)) continue;
          if (!new RegExp("\\b" + nom + "\\b").test(corps)) {
            morts.push(path.basename(f, ".java") + "." + methode + "(… " + nom + " …)");
          }
        }
      }
    }

    /* Un balayage qui n'a vu aucune signature passerait l'assertion suivante
       en silence : c'est le faux vert habituel. */
    ok(signaturesVues > 30,
       arbre + " : " + signaturesVues + " signature(s) privee(s) examinee(s)");

    ok(morts.length === 0,
       morts.length === 0
         ? arbre + " : tout parametre prive recu est lu"
         : arbre + " : " + morts.length + " parametre(s) recu(s) et jamais lu(s) — "
           + morts.join(", "));
  }
}

console.log("");
console.log("=== Un booleen qui dit « enregistre » doit etre lu ===");
{
  /* Le defaut que cette section a trouve.
   *
   * `ModManager.setEchelle()` renvoie le resultat de `persisterHud` —
   * c'est-a-dire « le reglage a-t-il ete ENREGISTRE ». L'ecran du HUD jetait
   * ce resultat et affichait la nouvelle valeur dans tous les cas.
   *
   * Le piege est que la valeur EST appliquee en memoire : le joueur voyait
   * son changement, le bandeau le confirmait, et au lancement suivant
   * l'echelle etait revenue sans que rien ne l'explique. C'est la forme de
   * defaut la plus couteuse, et l'en-tete de Cosmetiques.java la nomme deja :
   * celle qui affirme que tout va bien.
   *
   * ----------------------------------------------------------------
   * Ce qu'on mesure, et ce qu'on ne mesure pas
   * ----------------------------------------------------------------
   *
   * Une methode booleenne dont TOUS les appels sont en position
   * d'instruction — une ligne qui l'appelle et met un point-virgule, sans
   * que rien ne recoive le resultat. Un seul appel qui le lit suffit a la
   * sortir de la liste : on ne traque pas l'oubli ponctuel, on traque la
   * methode dont la reponse n'interesse personne.
   *
   * Les predicats sont ecartes par leur nom — `is…`, `has…`, `est…`,
   * `should…`, `can…`, `equals`. Les appeler sans lire leur reponse serait
   * absurde plutot que dangereux, et leur presence noierait le signal. */

  const EXCEPTIONS = {
    /* Vide. Une methode booleenne appelee uniquement pour son effet de bord
       ne devrait pas renvoyer de booleen : c'est la methode qu'il faut
       changer, pas la liste qu'il faut allonger. */
  };

  for (const arbre of ["mods-source", "mods-source-1.21"]) {
    const java = suivis.filter(
      (f) => f.startsWith(arbre + "/") && /\.java$/.test(f));

    const corpus = {};
    for (const f of java) corpus[f] = codeDe(f);

    const jetes = [];
    let booleennesVues = 0;

    for (const f of java) {
      const src = corpus[f];
      const classe = path.basename(f, ".java");

      const re =
        /\b(?:public|private|protected)\s+(?:static\s+)?(?:synchronized\s+)?boolean\s+(\w+)\s*\(/g;
      const noms = new Set();
      for (const m of src.matchAll(re)) noms.add(m[1]);

      for (const nom of noms) {
        if (/^(equals|is[A-Z]|has[A-Z]|should|can|est|a[A-Z])/.test(nom)) continue;
        booleennesVues++;

        let appels = 0, enInstruction = 0;
        for (const g of java) {
          const s = corpus[g];
          const instruction = new RegExp(
            "(^|[;{}])\\s*(?:[\\w.]*\\.)?" + nom + "\\s*\\([^;]*\\)\\s*;", "gm");
          const tous = new RegExp("\\b" + nom + "\\s*\\(", "g");
          const nDecl = g === f
            ? (s.match(new RegExp("boolean\\s+" + nom + "\\s*\\(", "g")) || []).length : 0;

          appels += (s.match(tous) || []).length - nDecl;
          enInstruction += (s.match(instruction) || []).length;
        }

        if (appels > 0 && enInstruction === appels
            && !((classe + "." + nom) in EXCEPTIONS)) {
          jetes.push(classe + "." + nom + "() (" + appels + " appel(s))");
        }
      }
    }

    /* Sans cette ligne, un balayage qui ne trouverait aucune methode
       booleenne passerait l'assertion suivante en silence. */
    ok(booleennesVues > 10,
       arbre + " : " + booleennesVues + " methode(s) booleenne(s) non predicates examinees");

    ok(jetes.length === 0,
       jetes.length === 0
         ? arbre + " : aucun booleen de resultat n'est systematiquement jete"
         : arbre + " : " + jetes.length + " booleen(s) que personne ne lit — "
           + "soit l'appelant doit en tenir compte, soit la methode ne doit "
           + "rien renvoyer : " + jetes.join(", "));
  }
}

/* ====================================================================== */
console.log("\n=== Un catch vide dit pourquoi il se tait ===");
{
  /* Ce que ce balayage a trouve : presque rien, et c'est le resultat.
   *
   * Cinq cent cinquante et un `catch` dans le depot, dont cent vingt-huit
   * vides. Tous expliques sauf un — la sauvegarde de la position de la
   * fenetre — qui porte desormais sa raison. La discipline etait deja la ;
   * ce garde la maintient plutot qu'il ne la cree.
   *
   * ----------------------------------------------------------------
   * Ce qui compte comme une explication
   * ----------------------------------------------------------------
   *
   * Un commentaire DANS le catch, ou juste avant le `try` : c'est la que
   * les gens ecrivent, et un outil qui ne regarde qu'a un seul endroit
   * mesure ses propres habitudes plutot que le depot.
   *
   * Ou, en Java, un parametre nomme `ignore` / `ignored` / `unused`. Ce
   * n'est pas une tolerance : c'est la convention du langage pour dire
   * « cet echec ne m'interesse pas », et elle est plus lisible qu'un
   * commentaire repete trente fois autour d'un `in.close()`.
   *
   * ----------------------------------------------------------------
   * Ce qui est exclu, et pourquoi
   * ----------------------------------------------------------------
   *
   * `renderer/vendor/` : du code tiers minifie. Exiger sa prose serait
   * exiger qu'on le reecrive.
   *
   * `tests/` : un catch vide y est souvent la MESURE elle-meme — « ceci ne
   * doit pas lever » — et l'entourer de prose n'apprendrait rien.
   */

  const EXCLUS = (f) => f.startsWith("tests/")
                     || f.startsWith("renderer-v1-backup/")
                     || f.includes("/vendor/")
                     || f.includes("node_modules");

  function blocDe(src, debut) {
    let n = 0;
    for (let j = debut; j < src.length; j++) {
      if (src[j] === "{") n++;
      else if (src[j] === "}") { n--; if (n === 0) return src.slice(debut + 1, j); }
    }
    return null;
  }

  const fichiers = suivis.filter(
    (f) => /\.(js|java)$/.test(f) && !EXCLUS(f));

  const muets = [];
  let total = 0, vides = 0;

  for (const f of fichiers) {
    const src = fs.readFileSync(path.join(ROOT, f), "utf8");
    const re = /\bcatch\b\s*(\(([^)]*)\))?\s*\{/g;
    let m;
    while ((m = re.exec(src)) !== null) {
      const corps = blocDe(src, m.index + m[0].length - 1);
      if (corps === null) continue;
      total++;

      const executable = corps
        .replace(/\/\*[\s\S]*?\*\//g, " ")
        .replace(/\/\/[^\n]*/g, " ")
        .trim();
      if (executable !== "") continue;
      vides++;

      /* Trois facons de s'expliquer. */
      const dedans = /\/\*|\/\//.test(corps);
      const parametre = /\b(ignore|ignored|unused)\b/.test(m[2] || "");
      const avant = src.slice(Math.max(0, m.index - 500), m.index);
      const juste_avant = /(\*\/|\/\/[^\n]*)\s*(\}\s*)?$/.test(avant)
                       || /\/\/[^\n]*\n[^\n]*$/.test(avant);

      if (dedans || parametre || juste_avant) continue;

      muets.push(f + ":" + (src.slice(0, m.index).split("\n").length));
    }
  }

  /* Deux filets : un balayage qui ne voit aucun catch, ou aucun catch vide,
     passerait l'assertion suivante sans rien prouver. */
  ok(total > 200, total + " catch examines dans " + fichiers.length + " fichiers");
  ok(vides > 50, vides + " d'entre eux sont vides");

  ok(muets.length === 0,
     muets.length === 0
       ? "tous disent pourquoi ils se taisent"
       : muets.length + " catch vide(s) et muet(s) — ajoute une raison, ou "
         + "nomme le parametre `ignored` : " + muets.join(", "));
}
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
