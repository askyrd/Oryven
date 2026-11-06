"use strict";

/* Ce que le menu EverGreen propose, dans chaque version du jeu.
 *
 * ------------------------------------------------------------------------
 * Pourquoi ce fichier
 * ------------------------------------------------------------------------
 *
 * Les viseurs ont montré ce que coûte une divergence qu'aucun test ne
 * mesure : neuf styles de forme différente pendant des mois, pour la même
 * pièce, le même nom, le même prix. Personne ne l'avait vue parce que
 * personne ne comparait.
 *
 * Les menus sont le même cas, en plus visible encore : c'est le premier
 * écran que le joueur voit en lançant le jeu.
 *
 * ------------------------------------------------------------------------
 * Ce qu'il mesure
 * ------------------------------------------------------------------------
 *
 * Les écrans que chaque menu sait OUVRIR, relevés dans le code par les
 * `setScreen(new …)`. C'est la mesure qui compte pour le joueur : un écran
 * qu'aucun menu n'ouvre n'existe pas, quelle que soit la qualité de son
 * code.
 *
 * Le test refuse une divergence de plus — elle passerait sinon inaperçue —
 * et refuse aussi une ligne qui ne correspond plus à rien : une table
 * d'écarts périmée est le mensonge qu'elle était censée empêcher.
 */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const ARBRES = {
  "1.8.9": "/mods-source",
  "1.21.11": "/mods-source-1.21",
};
const MENU = "/src/main/java/fr/evergreen/mods/screen/EverGreenScreen.java";

/**
 * Les écarts admis entre les deux menus, au 4 novembre 2026.
 *
 * Chaque ligne dit ce que la 1.8.9 ouvre et que la 1.21 n'ouvre pas, avec ce
 * que le joueur y perd. Les équivalences de nom — `EverGreenBoutiqueScreen`
 * d'un côté, `EverGreenCosmetiquesScreen` de l'autre — ne sont PAS des
 * écarts : c'est le même écran sous deux noms, et `EQUIVALENTS` les
 * rapproche.
 */
const MANQUE_EN_121 = {
  /* VIDE, et c'est le but.
   *
   * Cette table portait deux lignes le 04/11/2026 : la 1.21 n'avait ni
   * ecran de shaders ni ecran multijoueur a elle. Les deux ont ete portes,
   * et c'est ce test qui a reclame leur retrait a chaque fois — une table
   * d'ecarts perimee est le mensonge qu'elle etait censee empecher.
   *
   * Il refuse toujours une ligne de plus : une divergence nouvelle doit se
   * declarer ici, pas s'installer en silence comme les neuf viseurs. */

  /* `EverGreenShadersScreen` y figurait : le joueur en 1.21 devait rouvrir
     le launcher pour changer de pack. Porte le 06/11/2026. */
  /* `EverGreenMultiplayerScreen` y figurait : la 1.21 ouvrait le
     multijoueur DU JEU, qui lit servers.dat, et un joueur ne voyait aucun
     des serveurs ajoutes dans le launcher. Porte le 04/11/2026 — et c'est
     ce test qui a reclame qu'on retire la ligne, parce qu'une table d'ecarts
     perimee est le mensonge qu'elle etait censee empecher. */
};

/**
 * Deux noms pour un même écran — et rien de plus.
 *
 * J'y avais mis `MultiplayerScreen: "EverGreenMultiplayerScreen"`, et le
 * test a aussitôt annoncé l'écart comblé. Il ne l'est pas : le premier est
 * l'écran multijoueur DU JEU, qui lit `servers.dat`, et le second est le
 * nôtre, qui lit la liste du launcher. Les traiter comme un seul masquait
 * précisément le défaut que ce fichier existe pour montrer.
 *
 * Une équivalence trop généreuse ne simplifie pas un test : elle l'aveugle.
 */
const EQUIVALENTS = {
  EverGreenBoutiqueScreen: "EverGreenCosmetiquesScreen",
  SettingsScreen: "OptionsScreen",
};

/**
 * Les écrans du JEU qu'un menu ouvre à la place des nôtres.
 *
 * Ce n'est pas un écart « en plus » : c'est le symptôme de l'écart
 * ci-dessus, et le dire à part évite de le compter deux fois.
 */
const REMPLACANTS_DU_JEU = {
  /* Vide : la 1.21 ouvrait `MultiplayerScreen` faute d'avoir le notre. Elle
     a le sien depuis le 04/11/2026, et la liste du jeu reste atteignable —
     mais depuis NOTRE ecran, pas depuis le menu. */
  "1.21.11": {},
};

const normaliser = (n) => EQUIVALENTS[n] || n;

function destinations(arbre) {
  const f = path.join(ROOT, ARBRES[arbre] + MENU);
  const src = fs.readFileSync(f, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
  return new Set([...src.matchAll(/setScreen\(new ([A-Za-z]+)/g)].map((m) => m[1]));
}

/* ====================================================================== */
console.log("\n=== Les deux menus existent et ouvrent des ecrans ===");

const vues = {};
for (const a of Object.keys(ARBRES)) {
  vues[a] = destinations(a);
  ok(vues[a].size >= 4,
     a + " : " + vues[a].size + " ecrans atteignables — " + [...vues[a]].sort().join(", "));
}

/* ====================================================================== */
console.log("\n=== L'ecart est celui qu'on a mesure ===");
{
  const a = new Set([...vues["1.8.9"]].map(normaliser));
  const b = new Set([...vues["1.21.11"]].map(normaliser));

  /* Ce que la 1.8.9 ouvre et que la 1.21 n'ouvre pas, apres equivalences. */
  const manquants = [...a].filter((x) => !b.has(x)).sort();
  const attendus = Object.keys(MANQUE_EN_121).map(normaliser).sort();

  const nouveaux = manquants.filter((x) => !attendus.includes(x));
  ok(nouveaux.length === 0,
     nouveaux.length ? "NOUVEL ecart non consigne : " + nouveaux.join(", ")
                     : "aucune divergence nouvelle");

  const combles = attendus.filter((x) => !manquants.includes(x));
  ok(combles.length === 0,
     combles.length
       ? "ecart(s) comble(s) — retire-les de MANQUE_EN_121 : " + combles.join(", ")
       : "la table ne decrit que des ecarts reels");

  if (manquants.length) {
    console.log("         " + manquants.length + " ecran(s) que la 1.21 n'ouvre pas :");
    for (const [nom, pourquoi] of Object.entries(MANQUE_EN_121)) {
      console.log("           " + nom.replace("EverGreen", "").replace("Screen", "")
        + " — " + pourquoi);
    }
  }

  /* L'inverse compte aussi : la 1.21 pourrait prendre de l'avance. On en
     retire les ecrans du JEU qu'elle ouvre faute d'avoir le notre — ils sont
     deja comptes comme manque ci-dessus, et les compter deux fois ferait
     croire a deux defauts la ou il n'y en a qu'un. */
  const remplacants = REMPLACANTS_DU_JEU["1.21.11"] || {};
  const enPlus = [...b]
    .filter((x) => !a.has(x) && !(x in remplacants))
    .sort();
  ok(enPlus.length === 0,
     enPlus.length ? "la 1.21 ouvre des ecrans que la 1.8.9 n'a pas : " + enPlus.join(", ")
                   : "et la 1.21 n'ouvre rien d'autre que la 1.8.9 ignore");

  /* Chaque remplacant annonce doit etre reellement ouvert : sinon la table
     decrit une situation qui n'existe plus. */
  const fantomes = Object.keys(remplacants).filter((x) => !vues["1.21.11"].has(x));
  ok(fantomes.length === 0,
     fantomes.length ? "REMPLACANTS_DU_JEU nomme des ecrans que la 1.21 n'ouvre pas : "
                       + fantomes.join(", ")
                     : "et les ecrans du jeu employes faute du notre sont bien ceux-la : "
                       + (Object.keys(remplacants).join(", ") || "aucun"));
}

/* ====================================================================== */
console.log("\n=== Chaque ecran ouvert existe vraiment ===");
{
  /* Un `setScreen(new XScreen())` sur une classe absente ne compile pas —
     mais un écran PRÉSENT que plus rien n'ouvre est du code mort que le
     compilateur accepte très bien. */
  for (const [a, rel] of Object.entries(ARBRES)) {
    const dir = path.join(ROOT, rel, "src/main/java/fr/evergreen/mods/screen");
    const fichiers = fs.readdirSync(dir)
      .filter((f) => f.endsWith("Screen.java"))
      .map((f) => f.replace(/\.java$/, ""));

    /* Un écran peut être ouvert depuis un autre écran, pas seulement depuis
       le menu : on cherche donc dans tout l'arbre. */
    const toutLeCode = fs.readdirSync(path.join(ROOT, rel, "src/main/java/fr/evergreen/mods"),
      { recursive: true })
      .filter((f) => String(f).endsWith(".java"))
      .map((f) => fs.readFileSync(path.join(ROOT, rel, "src/main/java/fr/evergreen/mods", f), "utf8"))
      .join("\n");

    const orphelins = fichiers.filter((n) =>
      n !== "EverGreenScreen" && !new RegExp("new " + n + "\\s*\\(").test(toutLeCode));
    ok(orphelins.length === 0,
       orphelins.length ? a + " : ecran(s) que rien n'ouvre — " + orphelins.join(", ")
                        : a + " : les " + fichiers.length + " ecrans sont tous ouverts "
                          + "quelque part");
  }
}

/* ====================================================================== */
console.log("\n=== Le menu rend la main dans les deux arbres ===");
{
  /* Le defaut que le proprietaire decrivait : « ca me fait quitter le
     serveur ». En partie, Echap doit refermer le menu, et le jeu doit se
     mettre en pause. Corrige dans les deux arbres ; on garde les deux. */
  for (const [a, rel] of Object.entries(ARBRES)) {
    const src = fs.readFileSync(path.join(ROOT, rel + MENU), "utf8");
    ok(/shouldCloseOnEsc|doesEscapeKeyClose|fermerAvecEchap/i.test(src),
       a + " : Echap est traite explicitement");
    ok(/shouldPause|isPauseScreen|mettreEnPause/i.test(src),
       a + " : la mise en pause est traitee explicitement");
  }
}

/* ====================================================================== */
console.log("\n=== Le ping en jeu : les deux arbres font pareil ===");
{
  /* Pourquoi cette section existe.
   *
   * J'ai écrit, dans AUDIT.md et dans un compte rendu au propriétaire, que
   * « la 1.8.9 mesure la latence de chaque serveur, pas la 1.21 ». C'était
   * faux : AUCUN des deux arbres ne pingue depuis le jeu, et l'en-tête de
   * l'écran 1.8.9 le dit en toutes lettres depuis le début. J'avais lu un
   * écran — celui du LAUNCHER, qui mesure vraiment — et attribué sa
   * capacité au mod.
   *
   * Le défaut n'est pas la phrase : c'est qu'aucune mesure ne la
   * contredisait. Une intention consignée comme un fait, encore.
   *
   * Cette section mesure, et AFFICHE le résultat à chaque passage : la
   * prochaine fois que j'écrirai une asymétrie de ping, la sortie du test
   * sera sous mes yeux.
   *
   * Elle refuse aussi l'asymétrie elle-même : si un arbre gagne le ping,
   * l'autre doit suivre ou l'écart doit se déclarer ici. C'est la leçon des
   * neuf viseurs, appliquée à une fonction plutôt qu'à une forme. */

  const ECRAN_MULTI = "/src/main/java/fr/evergreen/mods/screen/EverGreenMultiplayerScreen.java";
  const MARQUEURS = /\b(ping|Pinger|latency|getLatency|ServerListPinger)\b/;

  const pingue = {};
  for (const [a, rel] of Object.entries(ARBRES)) {
    const brut = fs.readFileSync(path.join(ROOT, rel + ECRAN_MULTI), "utf8");
    const actif = brut.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");

    /* Une absence ne vaut que si la tranche existe : un fichier qu'on lirait
       vide passerait toutes les assertions d'absence du monde. */
    ok(/class\s+EverGreenMultiplayerScreen/.test(actif) && actif.length > 2000,
       a + " : l'ecran multijoueur a bien ete lu (" + actif.length
       + " car. de code actif)");

    pingue[a] = MARQUEURS.test(actif);
    console.log("         " + a + " : " + (pingue[a]
      ? "mesure une latence en jeu" : "ne pingue PAS depuis le jeu"));
  }

  const valeurs = Object.values(pingue);
  const symetrique = valeurs.every((v) => v === valeurs[0]);
  ok(symetrique,
     symetrique ? "les deux arbres se comportent pareil sur le ping"
                : "ASYMETRIE : un arbre pingue et pas l'autre — porte-la ou "
                  + "consigne-la dans MANQUE_EN_121");

  /* Et le fait lui-meme, ecrit noir sur blanc : c'est cette ligne qui
     m'aurait evite d'affirmer le contraire. */
  ok(valeurs.every((v) => v === false),
     "la latence affichee au joueur vient du launcher (onglet Serveurs), "
     + "d'aucun des deux mods");
}

console.log(fails === 0 ? "\nmenus-deux-arbres : tout est vert." : "\n" + fails + " echec(s)");
process.exit(fails ? 1 : 0);
