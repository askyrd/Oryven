"use strict";

/* Un affichage, un seul dessinateur — et rien a placer qui ne se dessine.
 *
 * Deux defauts vus sur une capture en jeu, le meme jour, sur la 1.21 :
 *
 *   1. La colonne de droite etait ILLISIBLE : « ARGENT » sur « CRISTAUX »,
 *      « TOKENS » sur « /WARP », chaque ligne doublee et decalee de quelques
 *      pixels. ScoreboardMod lit le tableau du serveur et le dessine a la
 *      position choisie — pendant que le jeu continue de dessiner le sien.
 *      Personne n'avait jamais dit au jeu d'arreter. Tant que la position
 *      par defaut du mod tombait loin du bord droit, les deux ne se
 *      touchaient pas et le defaut passait pour un choix ; des qu'on se sert
 *      du tableau de bord pour rapprocher le mod, ils se marchent dessus.
 *
 *   2. Le tableau de bord annoncait dans son propre commentaire « les mods
 *      qui dessinent quelque chose, donc qui se placent », mais ne filtrait
 *      que sur l'activation. Sept mods par arbre agissent par mixin et ne
 *      dessinent rien : ils y apparaissaient comme des blocs qu'on pouvait
 *      saisir, trainer, teinter — sans le moindre effet, et sans que rien ne
 *      le dise.
 *
 * Les deux arbres sont verifies. Le premier defaut n'a ete VU qu'en 1.21,
 * mais la 1.8.9 est construite pareil : la meme cause y produit la meme
 * chose, et corriger seulement la ou on regarde laisse l'autre derriere.
 */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

/** Le source sans ses commentaires : deux tests ont deja echoue sur une
    phrase qui CITAIT le code d'avant. */
const sansCommentaires = (s) =>
  s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");

const ARBRES = [
  { nom: "1.21",  dir: "mods-source-1.21", vanille: "renderScoreboardSidebar" },
  { nom: "1.8.9", dir: "mods-source",      vanille: "renderScoreboardObjective" },
];

(async () => {
  for (const arbre of ARBRES) {
    const base = path.join(ROOT, arbre.dir, "src/main/java/fr/evergreen/mods");
    if (!fs.existsSync(base)) { ok(false, "arbre introuvable : " + arbre.dir); continue; }

    console.log("\n=== " + arbre.nom + " : le tableau des scores n'est dessine qu'une fois ===");
    {
      const modsDir = path.join(base, "mods");
      const sb = path.join(modsDir, "ScoreboardMod.java");
      ok(fs.existsSync(sb), "ScoreboardMod existe");

      /* Le garde-fou n'a de sens que tant que le mod dessine VRAIMENT le
         tableau du serveur. S'il redevenait une ebauche, c'est ce test-la
         qui doit le dire — pas un mixin d'annulation devenu decoratif. */
      const src = sansCommentaires(fs.readFileSync(sb, "utf8"));
      const litLeVrai = /getObjectiveForSlot|getObjective\(/.test(src);
      ok(litLeVrai, "il lit le vrai tableau du serveur (sinon ce garde-fou est a retirer)");

      if (litLeVrai) {
        const mixDir = path.join(base, "mixin");
        const mixins = fs.readdirSync(mixDir).filter((f) => f.endsWith(".java"));

        const annulateurs = mixins.filter((f) => {
          const m = sansCommentaires(fs.readFileSync(path.join(mixDir, f), "utf8"));
          return m.includes(arbre.vanille)
              && /ci\.cancel\(\)/.test(m)
              && /"scoreboard"/.test(m);
        });

        ok(annulateurs.length === 1,
           annulateurs.length === 1
             ? "un mixin annule le tableau de vanilla : " + annulateurs[0]
             : "annulateurs trouves : " + (annulateurs.length || "AUCUN")
               + " — le tableau serait dessine " + (annulateurs.length ? "en double" : "deux fois"));

        if (annulateurs.length === 1) {
          const m = sansCommentaires(
            fs.readFileSync(path.join(mixDir, annulateurs[0]), "utf8"));

          /* L'annulation doit etre CONDITIONNELLE. Annuler toujours
             supprimerait le tableau pour qui n'a pas allume le mod. */
          ok(/isModEnabled\("scoreboard"\)/.test(m),
             "et seulement quand le mod est allume — sinon plus de tableau du tout");

          ok(/require\s*=\s*0/.test(m),
             "une cible manquee redonne deux tableaux, pas un client qui ne demarre pas");
        }
      }
    }

    console.log("\n=== " + arbre.nom + " : rien a placer qui ne se dessine ===");
    {
      const modsDir = path.join(base, "mods");
      const fichiers = fs.readdirSync(modsDir).filter((f) => f.endsWith(".java"));
      ok(fichiers.length > 30, "mods lus : " + fichiers.length);

      /* La verite est DANS le code : un `render` vide ne dessine rien. On ne
         compare pas a une liste de noms ecrite ici, qui aurait derive au
         premier mod ajoute. */
      const sansDessin = [];
      const avecDessin = [];
      for (const f of fichiers) {
        const src = sansCommentaires(fs.readFileSync(path.join(modsDir, f), "utf8"));
        const m = /public void render\([^)]*\)\s*\{([\s\S]*?)\n\s*\}/.exec(src);
        if (!m) continue;
        const declare = /public boolean dessine\(\)[\s\S]{0,120}?return\s+false\s*;/.test(src);
        (m[1].trim() === "" ? sansDessin : avecDessin).push([f.replace(".java", ""), declare]);
      }

      ok(sansDessin.length > 0, "mods sans dessin detectes : " + sansDessin.length);

      const muets = sansDessin.filter(([, d]) => !d).map(([n]) => n);
      ok(muets.length === 0,
         muets.length
           ? "ne dessinent rien mais se laissent placer : " + muets.join(", ")
           : "chacun declare dessine() = false ("
             + sansDessin.map(([n]) => n).join(", ") + ")");

      /* Le sens inverse compte autant : declarer « je ne dessine pas » sur un
         mod qui dessine le ferait disparaitre du tableau de bord, et il
         deviendrait impossible de le deplacer. */
      const menteurs = avecDessin.filter(([, d]) => d).map(([n]) => n);
      ok(menteurs.length === 0,
         menteurs.length
           ? "dessinent mais se declarent sans dessin : " + menteurs.join(", ")
           : "et aucun mod qui dessine ne se declare muet (" + avecDessin.length + " verifies)");
    }

    console.log("\n=== " + arbre.nom + " : le tableau de bord s'en sert ===");
    {
      const ecran = path.join(base, "screen/EverGreenHudScreen.java");
      ok(fs.existsSync(ecran), "l'ecran du tableau de bord existe");
      if (fs.existsSync(ecran)) {
        const src = sansCommentaires(fs.readFileSync(ecran, "utf8"));
        const bloc = /private List<HudMod> placables\(\)[\s\S]*?\n    \}/.exec(src);
        ok(bloc !== null, "la selection des blocs placables est lisible");
        if (bloc) {
          ok(/dessine\(\)/.test(bloc[0]),
             "elle ecarte les mods qui ne dessinent rien");
          ok(/isEnabled\(\)/.test(bloc[0]),
             "et garde le filtre sur les mods eteints");
        }
      }
    }
  }

  console.log("\n=== Le catalogue ne promet pas l'inverse de ce qu'il livre ===");
  {
    /* « nametag » etait decrit « Etiquettes des joueurs ». Le mod de ce nom
       est une LISTE DES JOUEURS PROCHES, qui exclut explicitement celui qui
       joue : on pouvait l'allumer en croyant obtenir son propre pseudo. */
    const cat = JSON.parse(fs.readFileSync(path.join(ROOT, "core/mod-catalog.json"), "utf8"));
    const items = cat.flatMap((g) => g.items);
    const par = (id) => items.find((x) => x.id === id);

    const nt = par("nametag");
    ok(nt != null, "« nametag » figure au catalogue");
    if (nt) {
      const src = sansCommentaires(fs.readFileSync(
        path.join(ROOT, "mods-source-1.21/src/main/java/fr/evergreen/mods/mods/NametagMod.java"), "utf8"));
      const excluitSoi = /if\s*\(\s*p\s*==\s*client\.player\s*\)\s*continue\s*;/.test(src);
      ok(excluitSoi, "et ce mod exclut bien le joueur lui-meme");
      if (excluitSoi) {
        ok(!/^Etiquettes des joueurs$/.test(nt.d),
           "sa description ne promet donc pas les etiquettes : « " + nt.d + " »");
      }
    }

    const soi = par("selfnametag");
    ok(soi != null, "« selfnametag » figure au catalogue, lui");
    if (soi) {
      ok(/vue exterieure|3e personne|troisieme/i.test(soi.d),
         "et sa description dit quand il se voit : « " + soi.d + " »");
    }
  }

  console.log(fails ? "\n" + fails + " echec(s)" : "\nTous les tests passent");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("  ECHEC  scenario rompu : " + (e && e.stack || e)); process.exit(1); });
