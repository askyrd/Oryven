"use strict";

/* Les ecrans EN JEU de la 1.21, et ce que le launcher doit leur transmettre.
 *
 * ------------------------------------------------------------------------
 * Le defaut de fond
 * ------------------------------------------------------------------------
 *
 * Un ecran en jeu ne sait que ce que le launcher lui ecrit. Quand il lui
 * manque une information, il ne se plaint pas : il affiche ce qu'il a, et
 * c'est le joueur qui conclut a une perte.
 *
 * Trois fois de suite, c'est exactement ce qui est arrive :
 *
 *   - le COFFRE. Le jeu ne recevait que l'equipe. Un joueur avec dix-neuf
 *     pieces achetees en voyait UNE — celle qu'il portait — et l'ecran
 *     s'appelait pourtant « Cosmetiques » ;
 *
 *   - les MODS. Quarante-cinq lignes sans regroupement ni explication, la
 *     ou le launcher les range en six sections et dit ce que chacune fait.
 *     Seuls les noms traversaient ;
 *
 *   - les AMIS. L'entree du menu ouvrait le launcher, ce qui veut dire
 *     quitter le plein ecran pour accepter une demande. La 1.8.9 le faisait
 *     deja en jeu.
 *
 * Ces tests verifient les DEUX BOUTS de chaque chaine : que le launcher
 * ecrit, et que le mod lit. Un seul des deux ne prouve rien — c'est
 * precisement ainsi que chacun de ces trois defauts a vecu.
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");

const { SaveManager } = require(ROOT + "/core/SaveManager");
const { CosmeticManager } = require(ROOT + "/core/ShopManager");
const { CosmeticInstaller } = require(ROOT + "/core/CosmeticInstaller");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };
const muet = { info() {}, warn() {}, error() {} };

const SRC = ROOT + "/mods-source-1.21/src/main/java/fr/evergreen/mods/";
const lire = (p) => fs.readFileSync(SRC + p, "utf8");

/* ===================================================================== */
console.log("\n=== Le coffre traverse vraiment jusqu'au jeu ===");
{
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "egdata-"));
  const gameDir = fs.mkdtempSync(path.join(os.tmpdir(), "eggame-"));

  const save = new SaveManager(dataDir, muet);
  save.load();
  const cosmetics = new CosmeticManager(save, muet);
  const inst = new CosmeticInstaller(gameDir, ROOT + "/assets/cosmetics", cosmetics, muet);

  /* Trois pieces achetees, UNE equipee : c'est la configuration qui a
     revele le defaut — l'ecran n'en montrait qu'une. */
  const achetees = ["capesart.ocean", "wings.fire", "pets.galaxy"];
  for (const id of achetees) cosmetics.grant(id);
  cosmetics.equip("capesart.ocean");

  inst.write();

  const cat = JSON.parse(
    fs.readFileSync(path.join(gameDir, "evergreen", "catalogue.json"), "utf8"));

  ok(Array.isArray(cat.owned), "catalogue.json porte la liste des pieces possedees");
  ok(cat.owned.length === achetees.length,
     "les " + achetees.length + " pieces achetees y sont : " + cat.owned.length);
  for (const id of achetees) {
    ok(cat.owned.includes(id), id + " est declaree possedee");
  }

  /* Le NOM, pour que le jeu n'ait pas a le reconstruire. « Cape » + « ocean »
     donnerait « Cape ocean » la ou la boutique dit « Cape Ocean ». */
  const p = cat.pieces["capesart.ocean"];
  ok(p && typeof p.n === "string" && p.n.length > 0,
     "chaque piece porte son nom : " + (p && p.n));

  ok(Array.isArray(cat.rendus) && cat.rendus.length > 0,
     "et les emplacements reellement rendus : " + (cat.rendus || []).length);
  ok((cat.rendus || []).join(",") === CosmeticInstaller.renderableSlots().join(","),
     "exactement ceux que le launcher declare rendus");

  /* Une piece possedee mais RETIREE du catalogue existe : des styles
     disparaissent d'une version a l'autre. Elle ne doit pas figurer dans
     `owned` en pointant vers rien. */
  const inconnues = cat.owned.filter((id) => !cat.pieces[id]);
  ok(inconnues.length === 0,
     "aucune piece possedee ne pointe vers une entree absente"
     + (inconnues.length ? " — " + inconnues.join(", ") : ""));

  fs.rmSync(dataDir, { recursive: true, force: true });
  fs.rmSync(gameDir, { recursive: true, force: true });
}

console.log("\n=== Et le mod lit ce coffre, au lieu de sa propre liste ===");
{
  const coffre = lire("CoffreEverGreen.java");
  const ecran = lire("screen/EverGreenCosmetiquesScreen.java");

  ok(/catalogue\.json/.test(coffre), "le mod lit catalogue.json");
  ok(/"owned"/.test(coffre) && /"rendus"/.test(coffre),
     "il y cherche les pieces possedees ET les emplacements rendus");
  ok(/if \(index\.containsKey\(id\)\) possedees\.add\(id\)/.test(coffre),
     "une piece possedee absente du catalogue est ignoree, pas affichee vide");

  ok(/CoffreEverGreen\.parEmplacement\(\)/.test(ecran),
     "l'ecran affiche le coffre, groupe par emplacement");
  ok(/CoffreEverGreen\.estRendu\(/.test(ecran),
     "et demande au launcher ce qui est rendu");

  /* La liste ecrite a la main dans l'ecran a cesse d'etre vraie des que le
     halo, le compagnon et l'animation ont recu leur rendu : elle annoncait
     qu'un compagnon achete ne s'affiche pas. */
  ok(!/Set<String> RENDUS/.test(ecran),
     "l'ecran ne tient plus sa propre liste d'emplacements rendus");

  ok(/mouseScrolled/.test(ecran),
     "le coffre se fait defiler — il depasse l'ecran des la dixieme piece");
}

/* ===================================================================== */
console.log("\n=== Les mods arrivent groupes et expliques ===");
{
  const main = fs.readFileSync(ROOT + "/main.js", "utf8");
  const mm = lire("ModManager.java");
  const ecran = lire("screen/EverGreenModsScreen.java");

  /* Les trois viennent de MOD_CATALOG, une seule fois : une seconde boucle
     sur une autre source finirait par donner deux noms pour un mod. */
  const bloc = main.slice(main.indexOf("const noms = {};"),
                          main.indexOf("const adresseLocale"));
  ok(/modsSections/.test(bloc) && /modsDesc/.test(bloc),
     "le launcher ecrit les sections et les descriptions");
  ok((bloc.match(/for \(const groupe of MOD_CATALOG\)/g) || []).length === 1,
     "et les tire d'un seul parcours du catalogue");

  ok(/"modsSections"/.test(mm) && /"modsDesc"/.test(mm),
     "le mod les lit dans config.json");
  ok(/public static String descMod\(/.test(mm) && /public static java\.util\.List<Section> sections\(/.test(mm),
     "et les expose a l'ecran");

  ok(/ModManager\.sections\(\)/.test(ecran),
     "l'ecran connait les sections du launcher");

  /* Les sections sont devenues des FILTRES plutot que des titres : un titre
     oblige a faire defiler pour atteindre la section suivante, une pastille
     y va directement — et dit combien de mods elle porte avant le clic. */
  ok(/private int pastille\(/.test(ecran), "elles s'affichent en pastilles");
  ok(/categorie = titre/.test(ecran) && /categorie = null/.test(ecran),
     "on filtre par categorie, et on revient a tout");

  /* Un launcher plus ancien n'envoie pas de sections : il ne reste alors que
     la pastille « TOUT », et la grille montre tous les mods connus. */
  ok(/depart\.addAll\(ModManager\.modsConnus\(\)\)/.test(ecran),
     "sans sections, la grille montre quand meme tout");
  ok(/if \(n == 0\) continue;/.test(ecran),
     "une categorie que cet arbre ne porte pas n'a pas de pastille");

  ok(/ModManager\.descMod\(id\)/.test(ecran),
     "chaque carte dit ce que le mod fait");
  ok(/private static List<String> couper\(/.test(ecran),
     "et la description est coupee aux espaces, pas au milieu d'un mot");

  /* Un mod que le catalogue nomme mais que CET arbre n'enregistre pas
     donnerait une ligne cliquable sans effet — le catalogue couvre les deux
     versions. */
  ok(/modsConnus\(\)\.contains\(id\)/.test(ecran),
     "une section n'affiche que les mods reellement enregistres ici");

  /* ET LA 1.8.9. Le launcher envoyait deja les sections et les descriptions
     aux deux arbres ; seul celui de la 1.21 les lisait. L'autre montrait
     quarante-quatre lignes plates et sans explication — deux ecrans pour les
     memes mods, dont un seul renseigne. */
  const B189 = ROOT + "/mods-source/src/main/java/fr/evergreen/mods/";
  const mm189 = fs.readFileSync(B189 + "ModManager.java", "utf8");
  const ec189 = fs.readFileSync(B189 + "screen/EverGreenModsScreen.java", "utf8");

  ok(/"modsSections"/.test(mm189) && /"modsDesc"/.test(mm189),
     "1.8.9 : le mod lit lui aussi les sections et les descriptions");
  ok(/public static String descMod\(/.test(mm189)
     && /public static List<Section> sections\(\)/.test(mm189),
     "1.8.9 : et les expose a son ecran");
  ok(/ModManager\.sections\(\)/.test(ec189) && /ModManager\.descMod\(id\)/.test(ec189),
     "1.8.9 : l'ecran groupe et decrit");
  ok(/ids\.contains\(sec\.ids\.get\(k\)\)/.test(ec189),
     "1.8.9 : une section n'affiche que les mods enregistres dans CET arbre");
  ok(/recherche\.length\(\) > 0 \|\| ModManager\.sections\(\)\.isEmpty\(\)/.test(ec189),
     "1.8.9 : et retombe sur la liste plate en recherche ou sans sections");

  /* Cette assertion disait l'inverse, et pour une raison fausse.
   *
   * Elle exigeait que la 1.8.9 reste une LISTE, au motif qu'« elle dessine
   * dans un repere agrandi ou trois colonnes laisseraient des noms coupes a
   * mi-mot ». Le facteur se lit dans Echelle : FACTEUR = 0.6f, applique par
   * GlStateManager.scale. Il REDUIT le dessin, donc AGRANDIT le repere
   * virtuel — this.width vaut largeurReelle / 0.6, soit une fois et demie
   * plus. Sur une fenetre dont l'interface fait 960, la grille dispose de
   * 1600 : trois colonnes y sont plus au large qu'en 1.21, pas moins.
   *
   * On verifie donc ce qui compte reellement — que la colonne reste assez
   * large pour un nom — plutot que d'interdire la grille. */
  ok(/private int colonnes\(\)/.test(ec189),
     "1.8.9 : l'ecran des mods est une grille de cartes, comme la 1.21");

  /* Le nombre de colonnes etait FIGE a trois.
   *
   * C'etait le bon compte sur la fenetre du jour ou la grille a ete ecrite.
   * Depuis, les ecrans visent une largeur de composition constante (voir
   * Echelle) : trois cartes y font plus de trois cents pixels pour un nom et
   * deux lignes, et la moitie d'un ecran large reste vide.
   *
   * On ne verifie donc plus le NOMBRE — il depend de la fenetre — mais ce
   * qu'il produit : une carte assez large pour un nom au cas le plus etroit,
   * et jamais une colonne unique, qui redonnerait la liste qu'on a
   * remplacee. */
  const visee = /CARTE_L_VISEE = (\d+)/.exec(ec189);
  ok(visee !== null, "1.8.9 : la largeur de carte visee est lisible");
  if (visee) {
    const PAD = 24, GAP = 8;
    const LARGEUR = Number(visee[1]);

    for (const fenetre of [420, 800, 1100, 1600, 2400]) {
      const dispo = fenetre - PAD * 2 + GAP;
      const cols = Math.max(2, Math.min(5, Math.floor(dispo / (LARGEUR + GAP))));
      const carte = (fenetre - PAD * 2 - GAP * (cols - 1)) / cols;
      ok(cols >= 2 && carte >= 100,
         "1.8.9 : a " + fenetre + " de large, " + cols + " colonnes de "
         + Math.round(carte) + " px");
    }
  }

  /* La liste etait refiltree a chaque image. */
  ok(/private List<String> visibles = null;/.test(ecran)
     && /if \(visibles != null\s*\n\s*&& java\.util\.Objects\.equals\(cacheCategorie, categorie\)/.test(ecran),
     "ce qui est affiche est calcule une fois par filtre, pas par image");
  ok(!/private List<String> filtres\(\)/.test(ecran),
     "l'ancien filtrage par image a disparu");

  /* Le cache retient les DEUX filtres. N'en retenir qu'un laisserait la
     grille figee au changement de l'autre — une panne qu'on met dix minutes
     a attribuer au cache plutot qu'au filtre.

     Deux CHAMPS et non une clef concatenee : concatener demande un
     separateur, et tout separateur peut un jour apparaitre dans une des
     valeurs. La premiere version employait un octet NUL, ce qui rendait le
     fichier binaire aux yeux de git. */
  ok(/recherche\.equals\(cacheRecherche\)/.test(ecran),
     "et il retient la categorie ET la recherche");
  ok(!ecran.includes(String.fromCharCode(0)),
     "aucun caractere de controle ne traine dans le source");

  /* Une grille, pas une liste : trois colonnes font tenir quinze mods la ou
     la liste en montrait sept. */
  ok(/private int colonnes\(\)/.test(ecran) && /private void drawCarte\(/.test(ecran),
     "les mods s'affichent en cartes, dont le nombre suit la largeur");
  ok(/"ACTIVE" : "DESACTIVE"/.test(ecran),
     "chaque carte porte une barre d'etat sur toute sa largeur");
}

/* ===================================================================== */
console.log("\n=== Les amis se gerent en jeu, comme en 1.8.9 ===");
{
  const amis = lire("AmisEverGreen.java");
  const ecran = lire("screen/EverGreenAmisScreen.java");
  const menu = lire("screen/EverGreenScreen.java");

  ok(/new EverGreenAmisScreen\(this\)/.test(menu),
     "le menu ouvre l'ecran, il n'ouvre plus le launcher");
  ok(!/ouvrir\("friends"/.test(menu),
     "l'entree Amis du rail ne redirige plus");

  /* Tout passe par le launcher : le relais exige le jeton Minecraft, que le
     mod n'a pas et ne doit pas avoir. */
  ok(/X-EverGreen-Local/.test(amis),
     "les appels portent le jeton local du launcher");
  ok(/\/v1\/friends/.test(amis) && /\/v1\/friends\/request/.test(amis)
     && /\/v1\/friends\/respond/.test(amis) && /\/v1\/friends\/remove/.test(amis),
     "lister, demander, repondre, retirer : les quatre routes");

  /* On nomme une PERSONNE, jamais une relation : un jeton local vole ne
     permet alors d'agir que sur les relations reelles du joueur. */
  ok(/"pseudo"/.test(amis) && !/friendshipId|relationId/.test(amis),
     "on nomme un pseudo, jamais un identifiant d'amitie");
  ok(/\[A-Za-z0-9_\]\{3,16\}/.test(amis),
     "le pseudo est valide avant tout envoi");

  /* Le fil de rendu ne doit jamais attendre le reseau. */
  ok(/setDaemon\(true\)/.test(amis),
     "le reseau tourne sur un fil demon, jamais sur le fil de rendu");
  ok(/volatile/.test(ecran),
     "et l'ecran lit un resultat publie en une affectation volatile");

  /* Ce que l'ecran doit permettre, sinon il ne vaut pas mieux qu'un lien. */
  for (const [motif, quoi] of [
    ["ACCEPTER", "accepter une demande"],
    ["REFUSER", "la refuser"],
    ["RETIRER", "retirer un ami"],
    ["AJOUTER", "en ajouter un"],
    ["ACTUALISER", "recharger la liste"],
  ]) {
    ok(new RegExp('"' + motif + '"').test(ecran), "on peut " + quoi);
  }

  /* Une erreur doit etre DITE telle quelle : « lance le jeu depuis
     EverGreen » et « connecte-toi avec Microsoft » appellent deux gestes
     differents. */
  ok(/r\.erreur\(\)/.test(ecran), "l'erreur exacte est affichee, pas un message generique");

  /* Les memes phrases que la 1.8.9 pour les memes motifs : deux versions du
     meme client qui expliquent differemment le meme refus donneraient deux
     experiences a soutenir. */
  const a189 = fs.readFileSync(
    ROOT + "/mods-source/src/main/java/fr/evergreen/mods/AmisEverGreen.java", "utf8");
  const motifs = [...a189.matchAll(/"([a-z_ ]+)"\.equals\(motif\)/g)].map((m) => m[1]);
  ok(motifs.length >= 5, "la 1.8.9 traduit " + motifs.length + " motifs de refus");
  const manquants = motifs.filter((m) => !amis.includes('"' + m + '"'));
  ok(manquants.length === 0,
     "la 1.21 traduit les memes" + (manquants.length ? " — absents : " + manquants.join(", ") : ""));
}

/* ===================================================================== */
console.log("\n=== La disposition du HUD se regle en jeu, et se retient ===");
{
  const ecran = lire("screen/EverGreenHudScreen.java");
  const ecranMods121 = lire("screen/EverGreenModsScreen.java");
  const mm = lire("ModManager.java");
  const hud = lire("HudMod.java");
  const api = fs.readFileSync(ROOT + "/api/server.js", "utf8");
  const main = fs.readFileSync(ROOT + "/main.js", "utf8");

  /* Chaque mod portait deja un x et un y, fixes a l'ecriture du mod et
     jamais modifiables : un compteur pose sur l'affichage d'un serveur y
     restait, et le seul recours etait d'eteindre le mod. */
  ok(/public void setPosition\(int x, int y\)/.test(hud), "un mod peut etre deplace");
  ok(/public int getX\(\)/.test(hud) && /public int getY\(\)/.test(hud),
     "et sa position se lit");

  ok(/mouseDragged/.test(ecran) && /mouseReleased/.test(ecran),
     "l'editeur prend les blocs a la souris");

  /* L'ecran dessine les VRAIS mods : on place un affichage pour ce qu'il
     MESURE, et un rectangle generique donnerait une disposition juste dans
     l'editeur et fausse en jeu. */
  ok(/m\.render\(ctx, null\)/.test(ecran),
     "il dessine chaque mod par le meme chemin que le HUD");
  ok(/catch \(Throwable/.test(ecran), "un mod fautif n'emporte pas l'editeur");

  /* Ecrire a chaque pixel enverrait une centaine de requetes par
     glissement. */
  ok(ecran.indexOf("ModManager.setPosition") > ecran.indexOf("mouseReleased"),
     "la position n'est ecrite qu'au relachement");

  /* Borne : un bloc pose hors de l'ecran serait invisible ET insaisissable
     — il faudrait editer config.json pour le recuperer. */
  ok(/Math\.max\(0, Math\.min\(x, width/.test(ecran),
     "un bloc ne peut pas sortir de l'ecran");

  /* La chaine complete, sinon le deplacement ne survit pas a la partie. */
  ok(/\/v1\/settings\/hud/.test(mm), "le jeu envoie la position au launcher");
  ok(/\/v1\/settings\/hud/.test(api), "l'API locale porte la route");
  ok(/onHudPosition/.test(api) && /onHudPosition/.test(main),
     "et le launcher y est branche");
  ok(/appliquerPositionHud/.test(main), "il ecrit la position dans config.json");
  ok(/"modsHud"/.test(mm), "et le jeu la relit au demarrage");
  ok(/appliquerPositions\(\)/.test(lire("EverGreenModsEntrypoint.java")),
     "les positions sont appliquees apres la construction des mods");

  /* Les memes bornes des DEUX cotes du pont : une garde qui depend de son
     appelant n'est pas une garde, et cette route n'est pas le seul appelant
     possible de la fonction qu'elle appelle. */
  ok(/8192/.test(api) && /8192/.test(main) && /8192/.test(mm),
     "les coordonnees sont bornees a chaque etape, pas une seule");

  /* ET LA 1.8.9 AUSSI. Un editeur qui n'existe que sur une version laisse
     l'autre avec des positions figees a l'ecriture du mod — et c'est la
     1.8.9 qui est le mode nominal du client. */
  const B189 = ROOT + "/mods-source/src/main/java/fr/evergreen/mods/";
  const l189 = (f) => fs.readFileSync(B189 + f, "utf8");

  const e189 = l189("screen/EverGreenHudScreen.java");
  const m189 = l189("ModManager.java");
  const h189 = l189("HudMod.java");

  ok(/public void setPosition\(int x, int y\)/.test(h189),
     "1.8.9 : un mod peut etre deplace aussi");
  ok(/protected void mouseDragged\(int mouseX, int mouseY, int button, long depuis\)/.test(e189),
     "1.8.9 : avec la signature de CETTE version, relevee au javap");
  ok(/protected void mouseReleased\(int mouseX, int mouseY, int etat\)/.test(e189),
     "1.8.9 : et celle du relachement");
  ok(/\/v1\/settings\/hud/.test(m189), "1.8.9 : meme route vers le launcher");
  /* Commentaires RETIRES : ce fichier explique a trois endroits pourquoi il
     n'emploie PAS java.net.http.HttpClient, et une assertion qui lit la prose
     finit toujours par juger la prose. */
  const code189 = m189
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/^\s*\/\/.*$/gm, " ");
  ok(/HttpURLConnection/.test(code189) && !/java\.net\.http\.HttpClient/.test(code189),
     "1.8.9 : avec l'outillage de Java 8, comme le reste de cet arbre");
  ok(/appliquerPositions\(\)/.test(l189("EverGreenModsEntrypoint.java")),
     "1.8.9 : les positions sont appliquees au demarrage");
  ok(/8192/.test(m189), "1.8.9 : et bornees de ce cote aussi");

  /* Le bouton, sinon l'editeur est injoignable. */
  ok(/EverGreenHudScreen/.test(l189("screen/EverGreenModsScreen.java")),
     "1.8.9 : l'ecran des mods y mene");
  ok(/EverGreenHudScreen/.test(ecranMods121),
     "1.21 : le sien aussi");

  /* --- La couleur, seul reglage par mod qui existait deja dans le code --- */

  /* Trente-cinq mods se choisissent une teinte a l'ecriture ; aucune n'etait
     modifiable. Une couleur se juge pourtant en regardant l'ecran de jeu —
     un jaune lisible sur la pierre disparait sur le desert. */
  ok(/public void setColor\(int color\)/.test(hud) && /public int getColor\(\)/.test(hud),
     "1.21 : la couleur d'un mod se lit et se pose");
  ok(/public void setColor\(int color\)/.test(h189) && /public int getColor\(\)/.test(h189),
     "1.8.9 : aussi");

  /* Elle se choisit dans l'EDITEUR, pas dans un second ecran : un clic sans
     deplacement selectionne le bloc, un glissement le deplace. */
  for (const [version, src] of [["1.21", ecran], ["1.8.9", e189]]) {
    ok(/private static final int\[\] PALETTE/.test(src),
       version + " : une palette est proposee");
    ok(/aBouge/.test(src),
       version + " : un clic se distingue d un glissement");
    ok(/ModManager\.setCouleur\(/.test(src),
       version + " : et la couleur choisie part au launcher");
  }

  /* La position voyage AVEC la couleur, et inversement : la route ecrit
     l'entree entiere, donc n'envoyer qu'une moitie effacerait l'autre. */
  ok(/persisterHud\(modId, mod\.getX\(\), mod\.getY\(\), couleur\)/.test(mm),
     "1.21 : poser une couleur n'efface pas la position");
  ok(/persisterHud\(modId, x, y, couleursHud\.get\(modId\)\)/.test(mm),
     "1.21 : et deplacer n'efface pas la couleur");
  ok(/persisterHud\(modId, mod\.getX\(\), mod\.getY\(\), Integer\.valueOf\(couleur\)\)/.test(m189),
     "1.8.9 : poser une couleur n'efface pas la position");
  ok(/persisterHud\(modId, px, py, couleursHud\.get\(modId\)\)/.test(m189),
     "1.8.9 : et deplacer n'efface pas la couleur");

  /* Facultative de bout en bout : un mod jamais reteinte ne doit pas se voir
     imposer une couleur, et une entree { x, y, c: null } serait lue comme un
     choix de couleur nul. */
  ok(/couleurApres === null \? \{ x, y \} : \{ x, y, c: couleurApres \}/.test(main),
     "le launcher n'ecrit la couleur que si elle a ete choisie");
  ok(/body\.c !== undefined && body\.c !== null/.test(api),
     "et la route l'accepte absente");
}

console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
process.exitCode = fails ? 1 : 0;
