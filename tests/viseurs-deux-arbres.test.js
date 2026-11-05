"use strict";

/* Le meme viseur, acheté une fois, dessiné différemment selon la version.
 *
 * ------------------------------------------------------------------------
 * Ce que ce fichier a trouvé en s'écrivant
 * ------------------------------------------------------------------------
 *
 * `CosmeticCrosshairMod` existe dans les deux arbres de mods. Il n'y dessine
 * pas la même chose :
 *
 *   1.8.9    huit ornements, les seize styles nommés un par un ;
 *   1.21.11  QUATRE ornements, cinq styles tombant dans le `default`.
 *
 * Neuf styles sur seize changent donc de forme selon la version du jeu. Un
 * joueur qui achète « Viseur Sakura » voit des pétales en 1.8.9 et un anneau
 * en 1.21.11 — pour la même pièce, le même prix, le même nom.
 *
 * Et les deux fichiers se justifient mutuellement du contraire. La 1.21 écrit
 * « Inventer seize formes distinctes lisibles sur une vingtaine de pixels
 * donnerait surtout seize taches », la 1.8.9 « Huit formes pour seize styles,
 * accordées à la nature du style ». La seconde a été écrite après, et rien
 * n'est remonté vers la première.
 *
 * ------------------------------------------------------------------------
 * Pourquoi ce fichier ne corrige rien
 * ------------------------------------------------------------------------
 *
 * Porter les quatre formes manquantes vers la 1.21 est une poignée de lignes
 * de Java. Mais le jar livré dans `assets/mods/` est construit par Gradle, et
 * `tests/mods-jar-1-21.test.js` compare la source EMBARQUÉE dans le jar à la
 * source écrite sur le disque — précisément parce que le défaut « source
 * corrigée, jar d'avant » s'est déjà produit deux fois.
 *
 * Sur cette machine la reconstruction échoue, et pour une raison nommable :
 *
 *     Could not resolve net.fabricmc:fabric-loom:1.18.2
 *     Dependency requires at least JVM runtime version 25.
 *     This build uses a Java 21 JVM.
 *
 * Écrire le Java sans reconstruire le jar donnerait une correction qui
 * n'arrive jamais chez le joueur, un test rouge, et l'illusion du travail
 * fait. C'est exactement la chaîne branchée d'un seul côté que ce dépôt
 * passe son temps à défaire.
 *
 * Ce fichier fait donc l'autre chose utile : il MESURE l'écart, le nomme
 * style par style, et refuse qu'il grandisse ou qu'on l'oublie. Le jour où
 * la 1.21 reçoit les quatre formes, il faudra vider `DIVERGENCES` — et le
 * test le réclamera lui-même.
 */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");

const { sansCommentaires } = require("./helpers/code-seul");
const { buildCatalog } = require(ROOT + "/core/CosmeticCatalog");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const ARBRES = {
  "1.8.9": "/mods-source",
  "1.21.11": "/mods-source-1.21",
};

const FICHIER = "/src/main/java/fr/evergreen/mods/mods/CosmeticCrosshairMod.java";

/**
 * Les écarts admis entre les deux arbres. **Vide**, et c'est le but.
 *
 * Le 3 novembre 2026 cette table portait neuf lignes : neuf styles sur seize
 * changeaient de forme selon la version du jeu — sakura donnait des pétales
 * en 1.8.9 et un anneau en 1.21, pour la même pièce, le même nom, le même
 * prix. La 1.21 ne connaissait que quatre des huit formes.
 *
 * Elle est vide depuis le 4 novembre : les quatre formes manquantes ont été
 * portées. Le test refuse toujours une ligne de plus — une nouvelle
 * divergence passerait sinon inaperçue — mais il refuse AUSSI une ligne qui
 * ne correspond plus à rien, parce qu'une table d'écarts périmée est
 * exactement le mensonge qu'elle était censée empêcher. C'est ce second
 * refus qui a réclamé qu'on la vide, et c'est pour ça qu'elle l'est.
 */
const DIVERGENCES = {};

/**
 * Libellés de `case` qui ne désignent aucun style du catalogue.
 *
 * `"ember"` est écrit dans la 1.21 et ne peut jamais correspondre : la pièce
 * s'appelle `crosshairs.fire`, pas `crosshairs.ember`. C'est une branche
 * morte — inoffensive, et le signe que la table a été écrite de mémoire
 * plutôt que depuis le catalogue.
 */
const LIBELLES_MORTS = {};  // « ember » retiré le 04/11/2026 : il ne
                            // correspondait à aucun style du catalogue, donc
                            // ce `case` ne pouvait jamais être atteint.

/* ---------------------------------------------------------------- lecture */

/* On retire les commentaires mais on GARDE les chaînes : les libellés de
   `case` SONT des chaînes (`case "fire":`), et `codeSeul` les vide. Premier
   jet de ce fichier : il appelait `codeSeul`, la table ressortait vide, les
   seize styles tombaient dans le `default` et le test annonçait zéro
   divergence. Le garde mesurait proprement du néant. */

/** Le corps de `ornamentFor`, commentaires retirés, chaînes conservées. */
function corpsDeOrnamentFor(src) {
  const i = src.indexOf("ornamentFor(String style)");
  if (i < 0) throw new Error("ornamentFor introuvable");
  const j = src.indexOf("\n    }", i);
  return src.slice(i, j);
}

/**
 * La table style -> ornement, quelle que soit la forme du `switch`.
 *
 * La 1.8.9 écrit `case "fire": case "lightning": return Ornament.CARDINALS;`
 * et la 1.21 `case "fire", "dragon" -> Ornament.CARDINALS;`. Plutôt que deux
 * analyseurs — dont un finirait par pourrir —, on découpe sur les
 * occurrences de `Ornament.X` et on ramasse les chaînes citées devant.
 */
function tableStyles(corps) {
  const table = new Map();
  let defaut = null;
  let precedent = 0;
  for (const m of corps.matchAll(/Ornament\.(\w+)/g)) {
    const segment = corps.slice(precedent, m.index);
    precedent = m.index + m[0].length;
    const styles = [...segment.matchAll(/"([a-z]+)"/g)].map((x) => x[1]);
    for (const s of styles) table.set(s, m[1]);
    if (styles.length === 0 && /\bdefault\b/.test(segment)) defaut = m[1];
  }
  return { table, defaut };
}

const lu = {};
for (const [version, arbre] of Object.entries(ARBRES)) {
  const src = sansCommentaires(fs.readFileSync(path.join(ROOT, arbre + FICHIER), "utf8"));
  const enumM = /enum Ornament \{([^}]*)\}/.exec(src);
  lu[version] = {
    src,
    formes: enumM ? enumM[1].split(",").map((s) => s.trim()).filter(Boolean) : [],
    ...tableStyles(corpsDeOrnamentFor(src)),
  };
}

const STYLES = buildCatalog()
  .filter((a) => a.category === "crosshairs")
  .map((a) => a.style);

/** La forme effectivement dessinée pour un style, `default` compris. */
const formePour = (version, style) =>
  lu[version].table.get(style) || lu[version].defaut;

/* ------------------------------------------------------------------ tests */

console.log("\n=== Chaque arbre est cohérent avec lui-même ===");
for (const [version] of Object.entries(ARBRES)) {
  const a = lu[version];
  ok(a.formes.length > 0, version + " : " + a.formes.length + " ornements déclarés");
  ok(!!a.defaut, version + " : un ornement par défaut existe — " + a.defaut);

  /* Le défaut maison, dans sa version Java : une valeur ajoutée à
     l'énumération et oubliée dans le `switch`. Elle ne dessine alors RIEN,
     sans erreur de compilation ni message. */
  const sansCas = a.formes.filter((f) =>
    !new RegExp("case\\s+" + f + "\\s*(?:->|:)").test(a.src));
  ok(sansCas.length === 0,
    sansCas.length ? version + " : ornements sans cas dans le switch : " + sansCas.join(", ")
                   : version + " : les " + a.formes.length + " ornements ont leur cas");

  const sansDessin = a.formes.filter((f) => {
    const nom = "draw" + f[0] + f.slice(1).toLowerCase();
    return !new RegExp("(?:void|private void)\\s+" + nom + "\\s*\\(", "i").test(a.src);
  });
  ok(sansDessin.length === 0,
    sansDessin.length ? version + " : ornements sans méthode de dessin : " + sansDessin.join(", ")
                      : version + " : chaque ornement a sa méthode de dessin");

  /* Et l'autre sens : une forme dessinée que rien n'atteint est du code
     mort, et le genre de code mort qu'on garde dix ans. */
  const dessins = [...a.src.matchAll(/private void draw(\w+)\(/g)].map((m) => m[1]);
  const orphelins = dessins.filter(
    (d) => !a.formes.some((f) => f.toLowerCase() === d.toLowerCase()));
  ok(orphelins.length === 0,
    orphelins.length ? version + " : dessins inatteignables : " + orphelins.join(", ")
                     : version + " : aucune méthode de dessin inatteignable");
}

console.log("\n=== Aucun `case` ne nomme un style inexistant ===");
{
  /* Un libellé qui ne correspond à rien ne lève pas : il ne s'exécute
     jamais. Le style tombe dans le `default` et personne ne le remarque. */
  const connus = new Set(STYLES);
  for (const [version] of Object.entries(ARBRES)) {
    const morts = [...lu[version].table.keys()].filter((s) => !connus.has(s));
    const attendus = (LIBELLES_MORTS[version] || []).slice().sort();
    ok(JSON.stringify(morts.sort()) === JSON.stringify(attendus),
      version + " : libellés morts = " + (morts.length ? morts.join(", ") : "aucun")
      + " (attendu " + (attendus.length ? attendus.join(", ") : "aucun") + ")");
  }
}

console.log("\n=== Les seize styles sont tous résolus ===");
{
  ok(STYLES.length === 16, STYLES.length + " viseurs au catalogue");
  for (const [version] of Object.entries(ARBRES)) {
    const sans = STYLES.filter((s) => !formePour(version, s));
    ok(sans.length === 0,
      sans.length ? version + " : styles sans forme : " + sans.join(", ")
                  : version + " : les seize styles obtiennent une forme");
  }
}

console.log("\n=== L'écart entre les deux arbres est celui qu'on a mesuré ===");
{
  const reel = {};
  for (const s of STYLES) {
    const a = formePour("1.8.9", s);
    const b = formePour("1.21.11", s);
    if (a !== b) reel[s] = [a, b];
  }

  const attendus = Object.keys(DIVERGENCES).sort();
  const vus = Object.keys(reel).sort();

  const nouvelles = vus.filter((s) => !attendus.includes(s));
  ok(nouvelles.length === 0,
    nouvelles.length ? "NOUVELLE divergence non consignée : " + nouvelles.join(", ")
                     : "aucune divergence nouvelle");

  const corrigees = attendus.filter((s) => !vus.includes(s));
  ok(corrigees.length === 0,
    corrigees.length
      ? "divergence(s) corrigée(s) — retire-les de DIVERGENCES : " + corrigees.join(", ")
      : "la table ne décrit que des écarts réels");

  const mallues = vus.filter((s) => DIVERGENCES[s]
    && JSON.stringify(DIVERGENCES[s]) !== JSON.stringify(reel[s]));
  ok(mallues.length === 0,
    mallues.length
      ? "formes consignées fausses pour : " + mallues.map(
          (s) => s + " (réel " + reel[s].join("/") + ")").join(", ")
      : "les formes consignées sont les bonnes");

  console.log("         " + vus.length + " styles sur " + STYLES.length
    + " changent de forme selon la version du jeu :");
  for (const s of vus) {
    console.log("           " + s.padEnd(10) + "1.8.9 " + reel[s][0].padEnd(10)
      + "1.21.11 " + reel[s][1]);
  }

  /* La mesure qui compte pour le joueur : combien de formes DISTINCTES il
     peut obtenir. Peu importe que les deux arbres soient d'accord style par
     style si les deux se contentent d'une seule forme.

     Ce contrôle exigeait `formes189 >= formes121` et s'intitulait « la 1.8.9
     reste l'arbre le plus riche ». Il était juste tant que la 1.21 traînait,
     et il est devenu trompeur le jour où elle a rattrapé : « plus riche
     (8 vs 8) » décrit une égalité. On exige donc l'ÉGALITÉ, qui est la vraie
     propriété — et un plancher, sans quoi deux arbres également pauvres
     passeraient. */
  const formes121 = new Set(STYLES.map((s) => formePour("1.21.11", s)));
  const formes189 = new Set(STYLES.map((s) => formePour("1.8.9", s)));
  console.log("         formes réellement atteintes : 1.8.9 " + formes189.size
    + ", 1.21.11 " + formes121.size);
  ok(formes189.size === formes121.size,
    "les deux arbres offrent le même nombre de formes : "
    + formes189.size + " et " + formes121.size);
  ok(formes121.size >= 8,
    "et il y en a au moins huit, pour que seize styles ne se ressemblent pas tous");
}

console.log("\n=== Une limite levée laisse un test, pas un commentaire ===");
{
  /* Ce bloc gardait la TRACE d'un obstacle : « AUDIT.md nomme fabric-loom
     1.18.2 veut un JVM 25 » et « AUDIT.md chiffre l'écart : neuf styles sur
     seize ». Les deux étaient vrais, et les deux ont cessé de l'être le
     04/11/2026 — le JDK 25 est installé, l'arbre 1.21 compile, l'écart est
     comblé.

     Les laisser serait garder deux affirmations périmées AU VERT : le
     registre conserve ses entrées à leur date, donc elles continueraient de
     correspondre indéfiniment. C'est exactement le défaut que ce dépôt
     corrige partout ailleurs.

     Ce qu'on garde à la place est la propriété qui compte vraiment : les
     deux arbres peuvent être CONSTRUITS. Sans cela, le Java d'un arbre n'est
     vérifié qu'au lancement du jeu — et c'est précisément ce qui a laissé
     neuf divergences s'installer sans que personne les voie. */
  const ci = fs.readFileSync(ROOT + "/.github/workflows/build.yml", "utf8");
  ok(/working-directory: mods-source-1\.21/.test(ci),
    "l'intégration continue construit l'arbre 1.21");

  /* La version de Java du JOB 1.21, et non la chaîne « JDK 25 » quelque part
     dans le fichier.
   *
   * Première écriture : `ok(/JDK 25/.test(ci))`. Une épreuve l'a prise en
   * défaut — renommer l'étape « JDK 25 » en « JDK 21 (trop ancien) » laissait
   * le contrôle vert, parce que la chaîne subsistait dans le commentaire
   * juste au-dessus. Il mesurait un libellé, pas un réglage. */
  const debut = ci.indexOf("name: Jar des mods (1.21.11)");
  ok(debut > 0, "le job du jar 1.21 est identifiable dans le workflow");
  const jobSuivant = ci.indexOf("\n  ", ci.indexOf("upload-artifact", debut));
  const bloc = ci.slice(debut, jobSuivant > debut ? jobSuivant : undefined);
  const version = bloc.match(/java-version:\s*"?(\d+)"?/);
  ok(version !== null,
    "ce job fixe une version de Java : " + (version ? version[1] : "(aucune)"));
  ok(version && Number(version[1]) >= 25,
    "et elle vaut au moins 25, ce que fabric-loom 1.18.2 exige — trouvé "
    + (version ? version[1] : "rien"));

  /* Et le registre garde la trace du chantier, pour qu'on ne refasse pas la
     mesure dans six mois. */
  const audit = fs.readFileSync(ROOT + "/AUDIT.md", "utf8");
  ok(/viseur/i.test(audit), "AUDIT.md garde la trace du chantier des viseurs");
}

console.log(fails === 0
  ? "\nviseurs-deux-arbres : tout est vert.\n"
  : "\nviseurs-deux-arbres : " + fails + " echec(s).\n");
process.exit(fails === 0 ? 0 : 1);
