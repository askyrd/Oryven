"use strict";

/* Les chaines qui relient le JS au document et a la feuille de style.
 *
 * ------------------------------------------------------------------------
 * Pourquoi ce fichier existe
 * ------------------------------------------------------------------------
 *
 * Le defaut recurrent de ce depot — une chaine cablee d'un seul cote, qui
 * echoue en silence — a trois formes dans l'interface, et aucune ne se
 * signalait :
 *
 *   1. `$("truc")` sur un identifiant absent du HTML rend null. Beaucoup
 *      d'appels sont gardes par `if (!el) return;`, donc rien ne plante : la
 *      fonction cesse simplement d'exister.
 *
 *   2. `var(--jeton)` sur une propriete jamais definie rend la DECLARATION
 *      invalide, et la propriete retombe sur sa valeur heritee. Mesure sur
 *      cette feuille : cinq jetons inexistants — `--ink`, `--ink-dim`,
 *      `--edge`, `--panel`, `--muted` — pour trente-et-un emplois, dans le
 *      panneau de notifications, la palette Ctrl+K, la liste des amis en
 *      ligne et le panneau des versions. Consequences : `color` heritait du
 *      parent, donc le texte secondaire n'etait pas atténué — la hierarchie
 *      de lecture que la palette decrit sur vingt lignes n'existait pas la —
 *      et `border: 1px solid var(--edge)` retombait sur `initial`,
 *      c'est-a-dire AUCUNE bordure.
 *
 *   3. Une classe posee par le JS ou le HTML et jamais stylee ne fait rien.
 *      Mesure : la modale des codes promotionnels n'avait AUCUNE regle —
 *      `.modal`, `.modal-card`, `.modal-lead`, `.modal-actions`, zero
 *      declaration. Ses styles interieurs existaient pourtant. Elle
 *      s'affichait donc en bas du document, sans fond ni contour, et son
 *      interaction supposait un voile plein ecran qui n'existait pas. Un
 *      commentaire du depot affirmait que la fonction « N'A PAS disparu » et
 *      se rejoignait par Ctrl+K : c'etait vrai du code et faux de
 *      l'experience. Et `.fr-face.gros`, posee par `frFace(f, true)`, ne
 *      recevait rien : l'avatar du detail d'un ami faisait exactement la
 *      taille de celui de la liste.
 */

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");

let fails = 0;
const ok = (c, l) => {
  console.log((c ? "  ok   " : "  ECHEC") + "  " + l);
  if (!c) fails++;
};

const lire = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

const html = lire("renderer/index.html");
const js = lire("renderer/app.js");
const css = lire("renderer/style.css");

console.log("");
console.log("=== Tout identifiant demande existe dans le document ===");
{
  const declares = new Set(
    [...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));

  /* Ceux que le JS pose lui-meme a l'execution n'ont pas a figurer dans le
     document de depart. */
  const poses = new Set(
    [...js.matchAll(/\.id\s*=\s*"([^"]+)"/g)].map((m) => m[1]));

  const demandes = new Map();
  for (const m of js.matchAll(/\$\("([^"]+)"\)|getElementById\("([^"]+)"\)/g)) {
    const id = m[1] || m[2];
    demandes.set(id, (demandes.get(id) || 0) + 1);
  }

  ok(declares.size > 100, "le document declare " + declares.size + " identifiants");
  ok(demandes.size > 100, "le script en demande " + demandes.size);

  const manquants = [...demandes.keys()]
    .filter((id) => !declares.has(id) && !poses.has(id)).sort();

  ok(manquants.length === 0,
     manquants.length === 0
       ? "aucun n'est demande sans exister"
       : manquants.length + " introuvable(s) : " + manquants.join(", "));
}

console.log("");
console.log("=== Tout jeton de couleur employe est defini ===");
{
  /* Toute casse, et non les minuscules seules.
   *
   * Les proprietes personnalisees de CSS sont sensibles a la casse, et un
   * motif en minuscules sur `--inkDim` n'en attrape que « --ink ». Si
   * « --ink » existait par ailleurs, le jeton manquant serait donc declare
   * present : un faux NEGATIF, c'est-a-dire la direction dangereuse. Vu en
   * eprouvant ce fichier meme. */
  const definis = new Set(
    [...css.matchAll(/--([A-Za-z0-9_-]+)\s*:/g)].map((m) => m[1]));

  /* Ceux que le JS pose a l'execution : la position d'un curseur, la teinte
     du theme apportee par le cosmetique de fond. Ils sont LEGITIMEMENT
     absents de la feuille, et la liste est tiree du JS plutot qu'ecrite a la
     main — sans quoi elle se desynchroniserait a son tour. */
  const poses = new Set(
    [...js.matchAll(/setProperty\(\s*["'](--[A-Za-z0-9_-]+)["']/g)]
      .map((m) => m[1].slice(2)));

  ok(poses.size > 0, "le script pose " + poses.size + " jeton(s) a l'execution : "
     + [...poses].sort().join(", "));

  const employes = new Map();
  for (const m of css.matchAll(/var\(--([A-Za-z0-9_-]+)/g)) {
    employes.set(m[1], (employes.get(m[1]) || 0) + 1);
  }

  const manquants = [...employes.keys()]
    .filter((k) => !definis.has(k) && !poses.has(k)).sort();

  ok(manquants.length === 0,
     manquants.length === 0
       ? definis.size + " jetons definis, " + employes.size + " employes, aucun manquant"
       : manquants.map((k) => "--" + k + " (" + employes.get(k) + ")").join(", "));
}

console.log("");
console.log("=== Toute classe posee recoit un style ===");
{
  const definies = new Set([...css.matchAll(/\.([A-Za-z_][\w-]*)/g)].map((m) => m[1]));

  const employees = new Map();
  const noter = (liste) => {
    for (const c of String(liste).split(/\s+/)) {
      if (c) employees.set(c, (employees.get(c) || 0) + 1);
    }
  };

  for (const m of html.matchAll(/\bclass="([^"]+)"/g)) noter(m[1]);
  for (const m of js.matchAll(/\bel\("[^"]*",\s*"([^"]*)"/g)) noter(m[1]);
  for (const m of js.matchAll(/className\s*=\s*"([^"]*)"/g)) noter(m[1]);
  for (const m of js.matchAll(/classList\.(?:add|remove|toggle)\("([^"]+)"/g)) {
    employees.set(m[1], (employees.get(m[1]) || 0) + 1);
  }

  /* Les PREFIXES de concatenation ne sont pas des classes.
   *
   * `el("div", "effet-" + nom)` donne « effet-feu », « effet-glace »... Le
   * morceau litteral seul ne designe rien, et le CSS vise les classes
   * completes. Une tolerance nommee, et pas un filtre sur le tiret final :
   * on veut que l'ajout d'un second prefixe se remarque ici. */
  const PREFIXES = new Set(["effet-"]);

  const sansStyle = [...employees.keys()]
    .filter((c) => !definies.has(c) && !PREFIXES.has(c)).sort();

  ok(definies.size > 200, definies.size + " classes definies par la feuille");
  ok(sansStyle.length === 0,
     sansStyle.length === 0
       ? employees.size + " classes employees, toutes stylees"
       : sansStyle.map((c) => c + " (" + employees.get(c) + ")").join(", "));
}

console.log("");
console.log("=== La modale a bien son voile et sa carte ===");
{
  /* Nommement, et pas seulement « une regle existe ».
   *
   * Ce bloc garde ce qui manquait precisement : l'enveloppe. Les styles
   * interieurs, eux, n'avaient jamais disparu — c'est ce qui rendait
   * l'absence difficile a voir en relisant la feuille. */
  for (const c of ["modal", "modal-card", "modal-lead", "modal-actions"]) {
    /* Le selecteur EXACT, pas un prefixe.
     *
     * `^\.modal\b` correspondait aussi a `.modal-card`, le tiret etant une
     * frontiere de mot : l'assertion sur `.modal` passait donc grace a une
     * AUTRE regle, et l'epreuve qui retirait le voile ne la faisait pas
     * rougir. Un garde qui se satisfait d'un homonyme ne garde rien.
     *
     * On exige ce qui suit vraiment un nom de selecteur : une accolade ou
     * une virgule, espaces compris. */
    ok(new RegExp("^\\." + c + "\\s*[,{]", "m").test(css),
       "." + c + " a ses propres regles");
  }

  /* Le voile doit COUVRIR l'ecran : app.js ferme la modale sur un clic dont
     la cible est le voile lui-meme, ce qui n'a de sens que plein ecran. */
  const voile = css.slice(css.search(/^\.modal \{/m));
  ok(/position: fixed/.test(voile.slice(0, 260))
       && /inset: 0/.test(voile.slice(0, 260)),
     "et il couvre l'ecran, comme le clic de fermeture le suppose");

  ok(/if \(e\.target === \$\("claimModal"\)\) closeClaim\(\);/.test(js),
     "le clic sur le voile ferme bien la modale");

  /* `[hidden]` est neutralise globalement avec `!important`. Sans cela,
     poser `display: grid` sur `.modal` la rendrait visible EN PERMANENCE —
     le piege classique, et il serait pire que l'absence de style. */
  ok(/\[hidden\]\s*\{\s*display:\s*none\s*!important/.test(css),
     "et [hidden] reste plus fort que le display du voile");
}

console.log("");
console.log("--- Erreurs ---");
console.log(fails === 0 ? "  aucune" : "  " + fails);
if (fails > 0) process.exit(1);
