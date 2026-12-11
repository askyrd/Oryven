"use strict";

/* Un affichage, un seul dessinateur — et rien a regler qui ne serve.
 *
 * Trois defauts vus en jeu, corriges l'un apres l'autre, dont un que la
 * correction precedente avait elle-meme introduit. C'est la raison d'etre de
 * ce fichier : chacun se ressemble assez pour revenir.
 *
 *   1. DEUX tableaux des scores a l'ecran. ScoreboardMod redessinait le
 *      tableau du serveur a la position choisie pendant que le jeu dessinait
 *      le sien. La colonne de droite etait illisible.
 *
 *   2. On a donc annule celui du jeu — et avec le doublon ont disparu les
 *      COULEURS du serveur (`Text.getString()` rend le texte nu), ses icones,
 *      le fond sombre et l'alignement a droite. Le joueur a retrouve une
 *      colonne grise qui debordait de l'ecran. Corriger en supprimant le
 *      meilleur des deux.
 *
 *      La bonne reponse tenait entre les deux : laisser le jeu dessiner son
 *      tableau, entier, et se contenter de le DEPLACER.
 *
 *   3. Le tableau de bord annoncait « les mods qui dessinent quelque chose,
 *      donc qui se placent », mais ne filtrait que sur l'activation. Sept
 *      mods par arbre agissent par mixin et ne dessinent rien : ils y
 *      apparaissaient comme des blocs qu'on pouvait saisir, trainer,
 *      teinter — sans le moindre effet, et sans que rien ne le dise.
 *
 * Les deux arbres sont verifies. Les defauts ont ete VUS sur la 1.21, mais
 * la 1.8.9 est construite pareil : la meme cause y produit la meme chose, et
 * corriger seulement la ou on regarde laisse l'autre derriere.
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

/* Le corps d une methode, par comptage d ACCOLADES.
 *
 * Les motifs d avant s ancraient sur « 
    } » — quatre espaces. La
 * moitie des mods de ce depot est indentee par TABULATIONS : vingt-quatre
 * sur quarante-cinq en 1.8.9, vingt-cinq sur quarante-six en 1.21 passaient
 * donc a travers le test sans jamais etre examines. Un garde-fou qui ne
 * regarde qu une moitie du code donne la meme impression qu un garde-fou,
 * et ne protege rien.
 *
 * On compte les accolades : l indentation n entre plus en ligne de compte. */
const corpsDe = (src, entete) => {
  const i = src.search(entete);
  if (i < 0) return null;
  const o = src.indexOf("{", i);
  if (o < 0) return null;
  let p = 1, j = o + 1;
  while (j < src.length && p > 0) {
    if (src[j] === "{") p++;
    else if (src[j] === "}") p--;
    j++;
  }
  return src.slice(o + 1, j - 1);
};

const ARBRES = [
  { nom: "1.21",  dir: "mods-source-1.21", vanille: "renderScoreboardSidebar" },
  { nom: "1.8.9", dir: "mods-source",      vanille: "renderScoreboardObjective" },
];

(async () => {
  for (const arbre of ARBRES) {
    const base = path.join(ROOT, arbre.dir, "src/main/java/fr/evergreen/mods");
    if (!fs.existsSync(base)) { ok(false, "arbre introuvable : " + arbre.dir); continue; }

    const modsDir = path.join(base, "mods");
    const mixDir = path.join(base, "mixin");
    const mixins = fs.readdirSync(mixDir).filter((f) => f.endsWith(".java"));
    const lireMixin = (f) => sansCommentaires(fs.readFileSync(path.join(mixDir, f), "utf8"));

    console.log("\n=== " + arbre.nom + " : le tableau des scores est DEPLACE, pas refait ===");
    {
      const sb = sansCommentaires(
        fs.readFileSync(path.join(modsDir, "ScoreboardMod.java"), "utf8"));

      /* Le mod ne doit plus redessiner : c'est la ou les couleurs se
         perdaient. S'il se remet a lire le tableau pour l'ecrire lui-meme,
         c'est ce test qui doit le dire. */
      ok(!/getObjectiveForSlot|getScoreboardEntries|ScoreboardPlayerScore/.test(sb),
         "ScoreboardMod ne relit plus le tableau pour le redessiner");
      ok(!/drawText\(|drawString\(/.test(sb),
         "et ne dessine plus rien lui-meme — sinon les couleurs du serveur se perdent");

      /* Il ne porte plus qu'une position, exprimee en ECART. */
      ok(/NEUTRE_X/.test(sb) && /NEUTRE_Y/.test(sb),
         "il declare une position neutre");
      ok(/static int\[\] ecart\(\)/.test(sb),
         "et rend un ecart, non une adresse — vanilla place son tableau lui-meme");
      /* On exige le COMPORTEMENT — un ecart nul se traduit par null, et le
         mixin ne fait rien de null — pas une orthographe precise. La version
         d'avant cherchait « dx == 0 && dy == 0) ? null » : reecrire le meme
         test en `if (...) return null;` l'aurait fait echouer sans que rien
         ne change. Ce fichier previent lui-meme qu'un test qui lit la prose
         finit par juger la prose ; il le faisait. */
      ok(/return\s+null\s*;/.test(sb) || /\?\s*null\s*:/.test(sb),
         "un ecart nul rend null : rien a empiler quand rien n'a bouge");

      const deplaceurs = mixins.filter((f) => {
        const m = lireMixin(f);
        return m.includes(arbre.vanille) && /ScoreboardMod\.ecart\(\)/.test(m);
      });
      ok(deplaceurs.length === 1,
         deplaceurs.length === 1
           ? "un mixin deplace le tableau de vanilla : " + deplaceurs[0]
           : "mixins de deplacement trouves : " + (deplaceurs.length || "AUCUN"));

      if (deplaceurs.length === 1) {
        const m = lireMixin(deplaceurs[0]);

        /* LE point du correctif : deplacer, jamais annuler. Annuler, c'est
           perdre le rendu du serveur — couleurs, icones, fond, alignement. */
        ok(!/ci\.cancel\(\)/.test(m),
           "il n'annule PAS le dessin du jeu — c'est ce qui avait fait perdre les couleurs");
        ok(/pushMatrix\(\)/.test(m) && /popMatrix\(\)/.test(m),
           "il empile et depile une matrice");
        ok(/translate\(/.test(m), "et translate entre les deux");

        /* Depiler ce qu'on n'a pas empile deformerait tout le HUD. */
        ok(/matriceEmpilee/.test(m),
           "il retient s'il a empile, pour ne pas depiler la matrice d'autrui");

        const head = (m.match(/@At\("HEAD"\)/g) || []).length;
        const ret = (m.match(/@At\("RETURN"\)/g) || []).length;
        ok(head === 1 && ret === 1,
           "une injection a l'entree et une au retour : " + head + " / " + ret);

        ok((m.match(/require\s*=\s*0/g) || []).length === 2,
           "les deux se desactivent plutot que d'empecher le jeu de demarrer");
      }
    }

    console.log("\n=== " + arbre.nom + " : rien a regler qui ne serve ===");
    {
      const fichiers = fs.readdirSync(modsDir).filter((f) => f.endsWith(".java"));
      ok(fichiers.length > 30, "mods lus : " + fichiers.length);

      /* La verite est DANS le code : un `render` vide ne dessine rien. On ne
         compare pas a une liste de noms ecrite ici, qui aurait derive au
         premier mod ajoute.

         La regle n'est PAS « render vide => pas de position ». Le tableau des
         scores a un render vide et se place quand meme : c'est un mixin qui
         dessine pour lui. La regle est donc : un render vide oblige a TRANCHER
         explicitement, et trancher « je me place » oblige a montrer qui
         dessine a sa place. */
      const vides = [];
      const pleins = [];
      for (const f of fichiers) {
        const src = sansCommentaires(fs.readFileSync(path.join(modsDir, f), "utf8"));
        const corps = corpsDe(src, /public void render\s*\(/);
        if (corps === null) continue;
        const nom = f.replace(".java", "");
        const declare = /public boolean dessine\(\)/.test(src);
        const valeur = /public boolean dessine\(\)[\s\S]{0,200}?return\s+(true|false)\s*;/.exec(src);
        (corps.trim() === "" ? vides : pleins).push({
          nom, declare, valeur: valeur ? valeur[1] : null,
        });
      }

      ok(vides.length > 0, "mods au render vide : " + vides.length);

      const muets = vides.filter((v) => !v.declare).map((v) => v.nom);
      ok(muets.length === 0,
         muets.length
           ? "render vide sans dessine() declare : " + muets.join(", ")
           : "chacun tranche explicitement");

      /* Ceux qui se declarent placables doivent prouver qu'on dessine pour
         eux, sinon on retombe sur le bloc fantome. */
      const toutMixin = mixins.map(lireMixin).join("\n");
      const suspects = vides
        .filter((v) => v.valeur === "true")
        .filter((v) => !toutMixin.includes(v.nom));
      ok(suspects.length === 0,
         suspects.length
           ? "se disent placables sans qu'aucun mixin ne dessine pour eux : "
             + suspects.join(", ")
           : "et ceux qui se disent placables ont bien un mixin qui dessine pour eux");

      /* Le sens inverse compte autant : se declarer muet en dessinant ferait
         disparaitre le mod du tableau de bord, sans recours. */
      const menteurs = pleins.filter((p) => p.valeur === "false").map((p) => p.nom);
      ok(menteurs.length === 0,
         menteurs.length
           ? "dessinent mais se declarent sans dessin : " + menteurs.join(", ")
           : "aucun mod qui dessine ne se declare muet (" + pleins.length + " verifies)");
    }

    console.log("\n=== " + arbre.nom + " : la poignee est la ou se trouve le mod ===");
    {
      /* L'editeur calculait la boite lui-meme, « position moins deux
         pixels ». Vrai de tout mod qui se dessine lui-meme ; faux du tableau
         des scores, que vanilla colle au bord droit et dont la position
         stockee n'est qu'un ecart. On tirait un bloc qui n'etait pas sous le
         curseur, et le tableau partait a l'autre bout de l'ecran.

         Le mod repond desormais lui-meme, et l'editeur raisonne en BOITE. */
      const hud = sansCommentaires(
        fs.readFileSync(path.join(base, "HudMod.java"), "utf8"));
      ok(/public int\[\] boiteEcran\(int \w+, int \w+\)/.test(hud),
         "HudMod expose sa boite a l'ecran");
      ok(/public void deplacerBoite\(int \w+, int \w+\)/.test(hud),
         "et sait deplacer cette boite, le mod decidant ce que cela veut dire");

      const ecran = sansCommentaires(fs.readFileSync(
        path.join(base, "screen/EverGreenHudScreen.java"), "utf8"));
      ok(/m\.boiteEcran\(/.test(ecran),
         "l'editeur demande la boite au mod au lieu de la deviner");
      ok(!/new int\[\]\s*\{\s*m\.getX\(\) - 2/.test(ecran),
         "et ne la recalcule plus depuis la position");
      ok(/deplacerBoite\(/.test(ecran) && !/saisi\.setPosition\(/.test(ecran),
         "le glissement deplace la boite, il ne pose plus une position");

      const sb = sansCommentaires(
        fs.readFileSync(path.join(modsDir, "ScoreboardMod.java"), "utf8"));
      ok(/public int\[\] boiteEcran/.test(sb),
         "le tableau des scores donne la sienne");
      ok(/largeurEcran\s*-\s*\d+\s*-/.test(sb),
         "calee sur le bord droit, comme vanilla le dessine");
      ok(/NEUTRE_X/.test(sb) && /NEUTRE_Y/.test(sb),
         "et decalee de l'ecart choisi par le joueur");
    }

    console.log("\n=== " + arbre.nom + " : un mod qui s'etire le dit ===");
    {
      /* La disposition par defaut rangeait les mods tous les quinze pixels,
         comme si chacun tenait sur une ligne. Faux de plusieurs : un effet de
         potion par ligne, une piece d'armure par ligne, un joueur proche par
         ligne. Avec dix effets actifs la liste couvrait cent cinquante
         pixels, passait par-dessus les quatre mods ranges dessous, puis
         par-dessus le chat — et rien dans le code ne pouvait s'en apercevoir,
         personne ne connaissant la hauteur de personne.

         On lit le code : un render qui BOUCLE en avancant un y dessine un
         nombre variable de lignes, et doit donc declarer sa hauteur. */
      const hud = sansCommentaires(
        fs.readFileSync(path.join(base, "HudMod.java"), "utf8"));
      ok(/public int hauteur\(\)/.test(hud) && /public int largeur\(\)/.test(hud),
         "HudMod expose sa taille reelle");
      ok(/largeur\(\)/.test(hud) && /hauteur\(\)/.test(hud)
         && /boiteEcran/.test(hud),
         "et la boite s'en sert, au lieu d'une taille fixe");

      const extensibles = [];
      const muets = [];
      for (const f of fs.readdirSync(modsDir).filter((n) => n.endsWith(".java"))) {
        const src = sansCommentaires(fs.readFileSync(path.join(modsDir, f), "utf8"));
        const corps = corpsDe(src, /public void render\s*\(/);
        if (corps === null) continue;
        /* Une boucle QUI AVANCE EN Y : c'est cela qui s'etire. Une boucle qui
           dessine toujours au meme endroit, elle, tient sur une ligne. */
        const setire = /(for|while)\s*\(/.test(corps)
                    && /\b(line|ligne|y)\s*\+=/.test(corps);
        if (!setire) continue;
        extensibles.push(f.replace(".java", ""));
        if (!/public int hauteur\(\)/.test(src)) muets.push(f.replace(".java", ""));
      }

      ok(extensibles.length > 0,
         "mods a hauteur variable : " + extensibles.join(", "));
      ok(muets.length === 0,
         muets.length
           ? "s'etirent sans declarer leur hauteur : " + muets.join(", ")
           : "chacun declare la sienne");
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
          ok(/dessine\(\)/.test(bloc[0]), "elle ecarte les mods qui ne dessinent rien");
          ok(/isEnabled\(\)/.test(bloc[0]), "et garde le filtre sur les mods eteints");
        }

        /* Une palette qui ne change rien est le meme defaut, en plus
           discret : les couleurs du tableau des scores viennent du serveur. */
        const pal = /private void dessinerPalette\([\s\S]*?\n    \}/.exec(src);
        ok(pal !== null, "la palette est lisible");
        if (pal) {
          ok(/teintable\(\)/.test(pal[0]),
             "elle ne s'affiche pas pour un mod dont la couleur vient d'ailleurs");
        }
      }

      /* Et le mod le declare. */
      const sb = sansCommentaires(
        fs.readFileSync(path.join(modsDir, "ScoreboardMod.java"), "utf8"));
      ok(/public boolean teintable\(\)[\s\S]{0,200}?return\s+false\s*;/.test(sb),
         "le tableau des scores se declare non teintable");
    }
  }

  console.log("\n=== L'echelle du HUD est a nous, et elle se retient ===");
  {
    /* Le HUD suivait l'echelle d'interface de Minecraft sans rien y ajouter.
       Sur un grand ecran, ou elle vaut volontiers 3 ou 4, les compteurs
       devenaient enormes, se chevauchaient et couvraient le chat. Baisser
       l'echelle du JEU aurait rapetisse aussi le chat, le tableau des scores
       et la barre d'objets — tout ce qu'on ne voulait pas toucher.

       La chaine va du mod au fichier de configuration. Chacun de ses maillons
       est verifie ici : un seul qui manque, et le reglage est accepte puis
       perdu au redemarrage — le defaut qui revient le plus souvent dans ce
       depot. */
    for (const arbre of ARBRES) {
      const base = path.join(ROOT, arbre.dir, "src/main/java/fr/evergreen/mods");

      const mm = sansCommentaires(fs.readFileSync(path.join(base, "ModManager.java"), "utf8"));
      ok(/static float facteurEchelle\(\)/.test(mm),
         arbre.nom + " : ModManager expose un facteur");
      ok(/ECHELLE_MIN/.test(mm) && /ECHELLE_MAX/.test(mm),
         arbre.nom + " : borne par un plancher et un plafond");
      ok(/modsHudEchelle/.test(mm),
         arbre.nom + " : relue depuis la configuration au demarrage");
      ok(/\\"e\\":/.test(mm) || /"e\\":/.test(mm) || /\\"e\\\\":/.test(mm)
         || mm.includes('",\\"e\\":"') || /echelle == null \? "" :/.test(mm),
         arbre.nom + " : et transmise au launcher pour etre retenue");

      const hr = sansCommentaires(fs.readFileSync(path.join(base, "HudRenderer.java"), "utf8"));
      ok(/facteurEchelle\(\)/.test(hr),
         arbre.nom + " : le rendu du HUD l'applique");
      ok(/finally/.test(hr),
         arbre.nom + " : et la restaure dans un finally — sinon tout le HUD du jeu retrecit");

      /* Ce qui rend le defaut visible sans rien regler : les mods que le
         joueur n'a jamais deplaces coulent en colonne selon leur hauteur. */
      ok(/private static void couler\(/.test(hr),
         arbre.nom + " : les mods non places coulent en colonne");
      ok(/positionRetenue\(/.test(hr),
         arbre.nom + " : et ceux qu'il a places gardent leur place");
    }

    /* Le launcher, dernier maillon. */
    const mainJs = fs.readFileSync(path.join(ROOT, "main.js"), "utf8");
    ok(/ECHELLE_MIN/.test(mainJs) && /ECHELLE_MAX/.test(mainJs),
       "main.js borne l'echelle de son cote aussi");
    ok(/cfg\.modsHudEchelle = e;/.test(mainJs),
       "et l'ecrit dans la configuration");
    ok(/appliquerPositionHud\(id, x, y, couleur, echelle, echelleMenus\)/.test(mainJs),
       "la fonction la recoit");
    ok(/onHudPosition: \(id, x, y, c, e, m\)/.test(mainJs),
       "et le pont depuis l'API la relaie — un argument oublie ici suffirait");

    const api = fs.readFileSync(path.join(ROOT, "api/server.js"), "utf8");
    ok(/echelle invalide/.test(api),
       "l'API refuse une echelle hors bornes");
    ok(/onHudPosition\(id, body\.x, body\.y, body\.c, body\.e, body\.m\)/.test(api),
       "et la passe au launcher");

    /* L'echelle des MENUS suit le meme chemin, et doit etre verifiee aux
       memes trois maillons : c'est precisement une chaine de ce genre —
       cablee d'un seul cote — qui avait fait perdre l'echelle du HUD.
       Un argument ajoute ici et oublie ailleurs serait silencieux. */
    ok(/cfg\.modsMenusEchelle = m;/.test(mainJs),
       "l'echelle des menus est ecrite dans la configuration");
    ok(/MENUS_MIN/.test(mainJs) && /MENUS_MAX/.test(mainJs),
       "et bornee cote launcher");
    ok(/echelle de menus invalide/.test(api),
       "l'API la borne de son cote aussi");

    for (const arbre of ARBRES) {
      const em = sansCommentaires(fs.readFileSync(
        path.join(ROOT, arbre.dir, "src/main/java/fr/evergreen/mods/screen/Echelle.java"), "utf8"));
      ok(/static void setPourcents\(/.test(em) && /static int pourcents\(/.test(em),
         arbre.nom + " : les menus portent leur propre echelle");
      /* Et elle est RELUE depuis la configuration : une echelle qu'on ne
         peut changer que pour la partie en cours n'est pas un reglage. */
      const mm = sansCommentaires(fs.readFileSync(
        path.join(ROOT, arbre.dir, "src/main/java/fr/evergreen/mods/ModManager.java"), "utf8"));
      ok(/modsMenusEchelle/.test(mm),
         arbre.nom + " : relue au demarrage");
      ok(/setEchelleMenus\(/.test(mm),
         arbre.nom + " : et transmise au launcher pour etre retenue");
    }
  }

  console.log("\n=== Les cosmetiques se voient, ils ne se lisent pas ===");
  {
    /* La boutique en jeu ne portait que des mots : pour savoir a quoi
       ressemble une cape, il fallait l'equiper. Vingt allers-retours pour en
       choisir une.

       Trois familles portent une texture, et pas la meme disposition —
       releve sur les fichiers poses par le launcher : cape 64x32 dont le dos
       occupe 10x16 a un pixel du coin, back 64x32 entiere, hat 64x64
       entiere. Decouper au hasard d'une disposition inconnue donnerait un
       carre de couleur sans forme, qu'on croirait etre la piece. */
    const boutique = sansCommentaires(fs.readFileSync(path.join(
      ROOT, "mods-source/src/main/java/fr/evergreen/mods/screen/EverGreenBoutiqueScreen.java"),
      "utf8"));

    ok(/private boolean dessinerVignette\(/.test(boutique),
       "la boutique sait dessiner une piece");
    /* L identifiant de la PIECE courante, pas la signature exacte.

       Cette assertion exigeait `dessinerVignette(ctx, p.id,` mot pour mot.
       Le jour ou `ctx` a ete retire — il etait recu et jamais lu — elle a
       rougi alors que rien ne s etait casse : elle epelait la ou il fallait
       mesurer. La propriete est « chaque carte demande sa vignette, pour sa
       propre piece ». */
    ok(/dessinerVignette\([^)]*p\.id/.test(boutique),
       "et chaque carte en demande une, pour sa propre piece");

    for (const [slot, forme] of [['"cape"', "10x16 decoupes"],
                                 ['"hat"', "64x64 entiere"]]) {
      ok(boutique.includes(slot),
         "la disposition de " + slot + " est traitee a part (" + forme + ")");
    }
    ok(/sw = 10; sh = 16/.test(boutique),
       "le dos d'une cape est decoupe, pas la planche entiere");

    /* Etiree, une cape ne ressemble plus a une cape. */
    ok(/Math\.min\(\(float\) bw \/ sw, \(float\) bh \/ sh\)/.test(boutique),
       "la piece garde ses proportions");

    /* La teinte courante multiplie la texture : une teinte laissee par un
       dessin precedent assombrirait la vignette sans explication. */
    ok(/color\(1f, 1f, 1f, 1f\)/.test(boutique),
       "la teinte est remise a blanc avant de dessiner");

    /* Et quand il n'y a pas de joueur — ecran-titre — l'apercu montrait
       un cadre vide sans un mot. C'est pourtant la qu'on prepare son
       equipement. Desormais il dessine le joueur en TROIS DIMENSIONS, qui
       tourne au glisser, et retombe sur la silhouette a plat si ce chemin
       echoue — jamais sur un cadre vide. */
    ok(/dessinerApercu3DTitre\(ctx/.test(boutique),
       "hors partie, l'apercu tente d'abord le modele 3D");
    ok(/if \(!ok\) dessinerApercuAPlat\(ctx[,)]/.test(boutique),
       "et retombe sur la silhouette a plat si le 3D echoue, jamais sur rien");
    ok(!/if \(client == null \|\| client\.player == null\) return;/.test(boutique),
       "l'apercu ne disparait plus en silence faute de joueur");

    /* Et il montre le JOUEUR, pas seulement sa cape : c'est son skin qu'on
       vient regarder, la cape n'en est qu'une piece. Le repli a plat compose
       la silhouette depuis le skin. */
    ok(/SkinEverGreen\.silhouette\(/.test(boutique),
       "la silhouette du joueur est dessinee depuis son skin");

    /* Le message etait faux, et c'est le defaut le plus couteux de tous :
       il envoyait se reconnecter quelqu'un qui venait de le faire. Ce qui
       manquait n'etait pas la connexion, c'etait le monde. */
    ok(!/Connecte-toi pour te voir/.test(boutique),
       "il ne dit plus « connecte-toi » a un joueur deja connecte");

    /* La 1.21 a mis deux jours a rattraper, parce que son catalogue cessait
       de lire `tex` a l'analyse et que son chargeur ne connaissait
       qu'« active.png » — la piece PORTEE. Les deux arbres doivent montrer
       les memes pieces, sans quoi le joueur change de version et perd une
       fonction sans comprendre pourquoi. */
    const coffre = sansCommentaires(fs.readFileSync(path.join(
      ROOT, "mods-source-1.21/src/main/java/fr/evergreen/mods/CoffreEverGreen.java"), "utf8"));
    ok(/record Piece\([^)]*String tex\)/.test(coffre),
       "1.21 : le catalogue retient le chemin de texture");
    ok(/texte\(o, "tex"\)/.test(coffre),
       "et le relit reellement a l'analyse");

    const ct = sansCommentaires(fs.readFileSync(path.join(
      ROOT, "mods-source-1.21/src/main/java/fr/evergreen/mods/CosmeticTexture.java"), "utf8"));
    ok(/static synchronized Identifier duCatalogue\(/.test(ct),
       "1.21 : une texture quelconque du catalogue se charge");
    ok(/cheminSur\(/.test(ct) && /contains\("\.\."\)/.test(ct),
       "et le chemin est traite comme une donnee — pas de remontee de dossier");

    const cosmo = sansCommentaires(fs.readFileSync(path.join(
      ROOT, "mods-source-1.21/src/main/java/fr/evergreen/mods/screen/EverGreenCosmetiquesScreen.java"),
      "utf8"));
    ok(/private boolean dessinerVignette\(/.test(cosmo),
       "1.21 : l'ecran des cosmetiques dessine la piece");
    ok(/sw = 10f; sh = 16f/.test(cosmo),
       "le dos d'une cape y est decoupe aussi, pas la planche entiere");
    ok(/Math\.min\(cote \/ sw, cote \/ sh\)/.test(cosmo),
       "et elle garde ses proportions");

    /* Hors partie, la 1.21 fait comme la 1.8.9 : le joueur en 3D qui tourne,
       par DrawContext.addPlayerSkin (la voie du widget de skin vanilla, sans
       entite), et le repli a plat si ce chemin echoue — jamais de cadre vide.
       Les deux arbres doivent offrir le meme apercu. */
    ok(/dessinerApercu3DTitre\(ctx/.test(cosmo),
       "1.21 : hors partie, l'apercu tente d'abord le modele 3D");
    ok(/ctx\.addPlayerSkin\(/.test(cosmo),
       "et il passe par addPlayerSkin — un modele de joueur sans entite");
    ok(/if \(!ok\) apercuAPlat\(ctx[,)]/.test(cosmo),
       "et retombe sur la silhouette a plat si le 3D echoue, jamais sur rien");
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
