"use strict";

/* Ecran-titre EverGreen en remplacement du menu Minecraft.

   Le rendu ne peut pas etre verifie ici — il n'y a ni Minecraft ni fenetre.
   Ces tests portent sur ce qui l'est : l'absence de mixin, la surete du
   mecanisme de bascule, le cablage des boutons vers les vrais ecrans du
   jeu, et la coherence de palette avec le launcher.

   Adapte du fichier differe du meme nom (voir tests/deferred/LISEZMOI.md) :
   la version 1.21 s'accrochait a ClientTickEvents (fabric-events-lifecycle-
   v0), indisponible pour cette version — voir le commentaire d'en-tete de
   TitleScreenSwapper.java. Le mecanisme de bascule verifie ici est donc le
   battement HudRenderer.tickHud(), via TitleScreenMod, pas un evenement
   Fabric. */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");

const SRC = ROOT + "/mods-source/src/main/java/fr/evergreen/mods";
const read = (p) => fs.readFileSync(path.join(SRC, p), "utf8");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

/* Source unique du catalogue : le meme fichier que lit le launcher, et dont
   il transmet les noms au jeu par config.json. */
const CATALOGUE = require(ROOT + "/core/mod-catalog.json");
const catalogue = new Set(CATALOGUE.flatMap((g) => g.items.map((m) => m.id)));

const screen = read("screen/EverGreenScreen.java");
const swapper = read("screen/TitleScreenSwapper.java");
const draw = read("screen/Draw.java");
const titleMod = read("mods/TitleScreenMod.java");

console.log("\n=== Aucun mixin : le jeu doit toujours demarrer ===");
{
  /* C'est le point central. Un mixin qui rate sa cible empeche Minecraft de
     demarrer — pas seulement le mod. Remplacer un ecran entier est
     justement le cas ou l'injection serait la plus lourde, donc la plus
     risquee. */
  ok(!/@Mixin/.test(screen), "l'ecran n'est pas un mixin");
  ok(!/@Mixin/.test(swapper), "la bascule n'est pas un mixin");
  ok(!/@Inject|@Redirect|@ModifyVariable/.test(screen + swapper),
     "aucune injection dans le bytecode");

  /* Cette assertion filtrait les NOMS, pas les cibles.
   *
   * « aucun mixin dont le nom contient Title ou Screen ». Elle a rougi sur
   * ScreenshotMixin, qui vise ScreenshotUtils — un utilitaire, pas un ecran.
   * Et elle laissait passer MenuPauseMixin, qui vise GameMenuScreen,
   * c'est-a-dire exactement ce qu'elle croyait interdire : le nom ne
   * contient ni « Title » ni « Screen ».
   *
   * Ce qu'elle protege vraiment, c'est que l'ecran d'accueil EverGreen ne
   * soit pas obtenu en injectant dans TitleScreen — remplacer un ecran
   * entier etant le cas ou l'injection serait la plus lourde. Et la raison
   * donnee — « un mixin qui rate sa cible empeche Minecraft de demarrer » —
   * ne vaut que sous le defaultRequire: 1 de la configuration.
   *
   * On lit donc la CIBLE de chaque mixin declare, et on exige deux choses :
   * personne ne touche a TitleScreen, et ce qui touche a un ecran se
   * desactive proprement. */
  const mixinJson = JSON.parse(
    fs.readFileSync(ROOT + "/mods-source/src/main/resources/evergreen.mixins.json", "utf8"));
  const declared = [...(mixinJson.mixins || []), ...(mixinJson.client || [])];

  const cibles = declared.map((nom) => {
    const f = ROOT + "/mods-source/src/main/java/fr/evergreen/mods/mixin/" + nom + ".java";
    if (!fs.existsSync(f)) return [nom, null, ""];
    const src = fs.readFileSync(f, "utf8");
    const m = /@Mixin\(([A-Za-z0-9_.]+)\.class\)/.exec(src);
    return [nom, m ? m[1] : null, src];
  });

  const auTitre = cibles.filter(([, c]) => c && /TitleScreen/.test(c));
  ok(auTitre.length === 0,
     "aucun mixin ne vise TitleScreen"
     + (auTitre.length ? " : " + auTitre.map((x) => x[0]).join(", ") : ""));

  /* Un mixin sur un ecran reste permis — MenuPauseMixin en est un — a la
     condition qui fondait l'objection : il se desactive au lieu d'empecher
     le jeu de demarrer. */
  const surEcran = cibles.filter(([, c]) => c && /Screen$/.test(c));
  /* Sans les commentaires : MenuPauseMixin CITE « require = 0 » dans son
     en-tete, pour expliquer pourquoi cette voie est redevenue permise. En
     comptant la prose, on trouvait trois occurrences pour deux injections,
     et le test rougissait sur un fichier parfaitement correct. Troisieme
     fois que ce depot se fait prendre par la meme chose. */
  const sansCommentaires = (s) =>
    s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");

  for (const [nom, cible, brut] of surEcran) {
    const src = sansCommentaires(brut);
    const injections = (src.match(/@Inject\(/g) || []).length;
    const souples = (src.match(/require\s*=\s*0/g) || []).length;
    ok(injections > 0 && souples === injections,
       nom + " vise " + cible + " et chacune de ses " + injections
       + " injection(s) porte require = 0");
  }

  // Pas de ClientTickEvents ici : indisponible en 1.8.9 (voir le
  // commentaire de build.gradle et de EverGreenModsEntrypoint). La bascule
  // passe par le meme battement que tous les autres mods HUD. Le nom peut
  // encore apparaitre en prose, dans le commentaire qui explique pourquoi —
  // seuls l'import et l'appel reel sont verifies ici.
  ok(!/import net\.fabricmc\.fabric\.api\.client\.event\.lifecycle/.test(swapper),
     "aucun import du module d'evenements absent de cette version");
  ok(!/ClientTickEvents\.\w+\.register/.test(swapper),
     "aucun enregistrement aupres de ClientTickEvents");
  ok(/class TitleScreenMod extends HudMod/.test(titleMod),
     "l'integration est un HudMod ordinaire, comme tout autre mod");
  ok(/tick\(\)[\s\S]{0,80}TitleScreenSwapper\.onTick\(\)/.test(titleMod),
     "son battement declenche la bascule");
  ok(swapper.includes("client.setScreen"),
     "l'ecran est remplace par setScreen, pas par injection");

  /* Le battement seul rattrapait l'ecran APRES coup : jusqu'a 50 ms et
     quelques images plus tard, d'ou le clignotement du menu vanilla au
     demarrage et a chaque Echap. L'interception de setScreen supprime la
     cause — l'ecran d'origine n'est jamais rendu. */
  ok(/static Screen remplacer\(Screen /.test(swapper),
     "un point de remplacement existe, en amont du battement");
  ok(/catch \(Throwable/.test(swapper.slice(swapper.indexOf("static Screen remplacer"))),
     "et il rend l'ecran demande tel quel a la moindre anomalie");

  const tickMixin = fs.readFileSync(
    ROOT + "/mods-source/src/main/java/fr/evergreen/mods/mixin/ClientTickMixin.java", "utf8");
  ok(/@ModifyVariable[\s\S]{0,200}setScreen/.test(tickMixin),
     "l'interception passe par setScreen, avant tout rendu");
  ok(/@Mixin\(MinecraftClient\.class\)/.test(tickMixin),
     "et vise MinecraftClient, pas un ecran — la regle du projet tient");
}

console.log("\n=== Surete de la bascule ===");
{
  // Basculer declenche un nouveau battement, qui verrait a son tour un
  // ecran a remplacer : sans garde, la boucle serait infinie.
  /* On verifie la sortie anticipee elle-meme, pas la simple presence du
     mot : celui-ci figure aussi dans la declaration du champ, et un test
     qui se contente de le chercher reste vert meme si la garde a disparu. */
  ok(/if \(swapping\)\s*return/.test(swapper),
     "sortie anticipee si un remplacement est deja en cours");
  ok(/swapping = true[\s\S]{0,400}swapping = false/.test(swapper),
     "le drapeau est leve puis abaisse autour du remplacement");
  ok(/finally\s*\{[\s\S]{0,80}swapping = false/.test(swapper),
     "abaisse dans un finally : une exception ne doit pas le laisser leve");

  ok(/instanceof TitleScreen/.test(swapper),
     "seul le menu d'origine est remplace, jamais un sous-ecran");

  // Insister indefiniment sur une erreur rendrait le jeu injouable.
  ok(/MAX_FAILURES/.test(swapper), "abandon apres plusieurs echecs");
  ok(/failures >= MAX_FAILURES/.test(swapper), "le compteur est effectivement teste");

  ok(/catch \(Throwable/.test(swapper),
     "catch(Throwable) : une API absente leve NoClassDefFoundError, pas Exception");

  /* Cette methode tourne a soixante appels par seconde (le rythme du rendu
     HUD) : un journal ecrit a chaque appel, sans garde, remplirait le
     fichier en quelques secondes. Diagnostic temporaire en place tant que
     le portage n'est pas confirme en jeu (voir l'en-tete du fichier) — il
     ajoute plusieurs points de journalisation, mais chacun doit rester
     borne par sa propre garde (une seule fois, ou sur changement d'etat),
     jamais par la simple frequence de la boucle.

     On decoupe a partir de la DEFINITION de onTick, pas de sa premiere
     occurrence — pour rester robuste si l'appelant (TitleScreenMod) est
     un jour cite avant la definition elle-meme. */
  const tickStart = swapper.indexOf("static void onTick");
  const tickBody = tickStart >= 0 ? swapper.slice(tickStart) : "";
  ok(/loggedFirstCall/.test(tickBody),
     "le diagnostic « premier appel » ne s'ecrit qu'une fois");
  ok(/lastObservedScreen/.test(tickBody),
     "le diagnostic « ecran observe » ne s'ecrit que sur changement");
  ok(/failures == MAX_FAILURES/.test(tickBody),
     "le journal recapitulatif n'est emis qu'une fois, au dernier echec");

  ok(/isModEnabled\("titlescreen"\)/.test(swapper),
     "respecte la bascule du launcher");
}

console.log("\n=== Les boutons ouvrent les vrais ecrans du jeu ===");
{
  /* Reimplementer la selection de monde ou la liste de serveurs
     reviendrait a maintenir une copie de Minecraft qui se perimerait a
     chaque version. */
  ok(screen.includes("SelectWorldScreen"), "Solo ouvre l'ecran de selection de monde");
  ok(screen.includes("MultiplayerScreen"), "Multijoueur ouvre la liste de serveurs");
  ok(screen.includes("SettingsScreen"), "Options ouvre les reglages du jeu");
  ok(screen.includes("scheduleStop"), "Quitter ferme le jeu proprement");

  // Les entrees propres au launcher n'ont pas d'ecran en jeu : elles
  // doivent le dire plutot que d'ouvrir un ecran vide.
  ok(/showNotice/.test(screen), "les entrees sans equivalent affichent une indication");
  ok(/launcher/i.test(screen), "l'indication renvoie explicitement au launcher");
}

console.log("\n=== Comportement d'ecran ===");
{
  /* La pause suit l'etat de la PARTIE : elle n'est plus refusee en dur.
   *
   * L'assertion precedente exigeait « return false », et le justifiait par
   * « il n'y a aucune partie en cours ». C'etait vrai de l'ECRAN-TITRE,
   * pour lequel cet ecran avait ete ecrit, et faux depuis que
   * MenuPauseMixin ouvre le meme ecran DEPUIS une partie : le monde
   * continuait alors de tourner derriere le menu — les mobs avancaient,
   * les fleches partaient — pendant que le joueur regardait sa boutique.
   *
   * Le test gelait donc une LIMITATION en invariant. Il a rougi sur la
   * correction au lieu de rougir sur le defaut, ce qui est le pire service
   * qu'un test puisse rendre. C'est le troisieme cas dans ce depot, d'ou
   * la formulation ci-dessous : elle porte sur la DELEGATION, pas sur une
   * valeur en dur, et reste donc vraie quelle que soit la facon dont
   * enPartie() tranche.
   */
  ok(/shouldPause\w*\([^)]*\)[\s\S]{0,120}return\s+enPartie\(\)/.test(screen),
     "la pause suit l'etat de la partie, au lieu d'etre refusee en dur");
  ok(/client\.world\s*!=\s*null/.test(screen),
     "et « en partie » se decide sur la presence d'un monde charge");
  // shouldCloseOnEsc n'existe pas sur Screen en 1.8.9 (contrairement aux
  // versions plus recentes) : il n'y a rien a surcharger, et rien a fermer
  // sans ecran en dessous au demarrage du jeu.
  ok(!/(public|protected)\s+boolean\s+shouldCloseOnEsc/.test(screen),
     "Echap ne ferme pas : pas de surcharge d'une methode absente de Screen en 1.8.9");

  // Une zone calculee une seule fois deviendrait fausse au
  // redimensionnement de la fenetre.
  ok(/hotspots\.clear\(\)/.test(screen.slice(screen.indexOf("public void render"))),
     "les zones cliquables sont reconstruites a chaque rendu");

  ok(/for \(int i = hotspots\.size\(\) - 1/.test(screen),
     "les clics sont testes du dessus vers le dessous");

  const clickBody = screen.slice(screen.indexOf("mouseClicked"));
  ok(/catch \(Exception/.test(clickBody),
     "un bouton fautif ne fige pas le menu");

  // 1.8.9 precede la refonte HiDPI (1.13) : les coordonnees de souris de
  // Screen sont entieres, pas double. Un mouseClicked(double, double, int)
  // ne remplacerait rien du tout a l'execution reelle — il se contenterait
  // de surcharger, jamais d'ecraser la vraie methode.
  /* Les TYPES, pas les noms : les parametres s'appellent desormais
     mouseXReel/mouseYReel, parce que l'ecran est dessine dans un repere
     agrandi et que les convertir avant usage est justement le point (voir
     Echelle). Ce qui doit rester vrai, c'est qu'ils sont entiers. */
  ok(/mouseClicked\(int \w+, int \w+, int button\)/.test(screen),
     "mouseClicked recoit des coordonnees entieres, pas double");
  ok(/Echelle\.virtuel\(mouse/.test(screen),
     "et elles sont converties dans le repere de dessin avant usage");
}

console.log("\n=== Palette identique au launcher ===");
{
  /* Les deux surfaces doivent se lire comme un seul produit. Elles vivent
     dans des langages differents : rien ne garantit l'accord sans le
     verifier. */
  const css = fs.readFileSync(ROOT + "/renderer/style.css", "utf8");

  for (const name of ["bark", "needle", "rule", "lichen", "ember",
                      "frost", "haze", "mute"]) {
    const cssM = css.match(new RegExp("--" + name + ":\\s*(#[0-9A-Fa-f]{6})"));
    const javaM = draw.match(new RegExp(name.toUpperCase() + "\\s*=\\s*0xFF([0-9A-Fa-f]{6})"));

    if (!cssM || !javaM) { ok(false, `jeton '${name}' introuvable d'un cote`); continue; }
    ok(cssM[1].toUpperCase() === "#" + javaM[1].toUpperCase(),
       `--${name} identique : ${cssM[1].toUpperCase()}`);
  }
}

console.log("\n=== Les trois niveaux de texte se distinguent reellement ===");
{
  /* --haze et --mute valaient #A8B7B0 et #9CAEA7 : douze unites par canal.
   *
   * Deux noms pour un seul gris. Le code ecrivait une hierarchie en trois
   * niveaux — titre, courant, discret — que l'oeil lisait en deux. Rien ne
   * pouvait le signaler : les deux jetons existaient, etaient employes au
   * bon endroit, et leurs valeurs etaient parfaitement valides.
   *
   * On MESURE donc, au lieu de comparer des chaines. La formule est celle
   * de WCAG : luminance relative, puis rapport entre les deux plus 0,05. */
  const css = fs.readFileSync(ROOT + "/renderer/style.css", "utf8");

  const jeton = (nom) => {
    const m = css.match(new RegExp("--" + nom + ":\\s*#([0-9A-Fa-f]{6})"));
    return m ? parseInt(m[1], 16) : null;
  };

  const luminance = (rgb) => {
    const canal = (c) => {
      const v = c / 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * canal((rgb >> 16) & 0xFF)
         + 0.7152 * canal((rgb >> 8) & 0xFF)
         + 0.0722 * canal(rgb & 0xFF);
  };

  const contraste = (a, b) => {
    const la = luminance(a), lb = luminance(b);
    const haut = Math.max(la, lb), bas = Math.min(la, lb);
    return (haut + 0.05) / (bas + 0.05);
  };

  const panneau = jeton("needle");
  const frost = jeton("frost");
  const haze = jeton("haze");
  const mute = jeton("mute");

  if (panneau === null || frost === null || haze === null || mute === null) {
    ok(false, "palette illisible dans style.css");
  } else {
    /* Chacun reste LISIBLE : 4,5:1 est le seuil AA pour du texte courant,
       et --mute est celui qui en est le plus pres — c'est pour cela qu'on
       ne l'abaisse pas. */
    for (const [nom, c] of [["frost", frost], ["haze", haze], ["mute", mute]]) {
      const r = contraste(c, panneau);
      ok(r >= 4.5, `--${nom} lisible sur panneau : ${r.toFixed(1)}:1`);
    }

    /* Et les trois se DISTINGUENT : un pas d'au moins un tiers entre deux
       niveaux voisins. En dessous, l'oeil ne fait plus la difference et la
       hierarchie n'existe que dans le source. */
    const pasHaut = contraste(frost, panneau) / contraste(haze, panneau);
    const pasBas = contraste(haze, panneau) / contraste(mute, panneau);
    ok(pasHaut >= 1.3,
       `frost se detache de haze : x${pasHaut.toFixed(2)}`);
    ok(pasBas >= 1.3,
       `haze se detache de mute : x${pasBas.toFixed(2)}`);
  }
}

console.log("\n=== Le menu titre suit le langage visuel du client ===");
{
  /* La refonte : une PILE CENTREE, et non plus trois colonnes de meme
     poids (rail large a gauche, centre, statistiques a droite) — une mise
     en page ou le regard n'avait nulle part ou se poser.

     On verifie la STRUCTURE, pas le rendu : aucun test ne peut ouvrir une
     fenetre Minecraft ici. Ce qui est verifiable, c'est qu'on n'est pas
     revenu par megarde a la disposition d'avant. */

  ok(/drawPile/.test(screen), "les entrees forment une pile centrale");
  ok(/drawMarque/.test(screen), "la marque est dessinee a part, au-dessus");
  /* La marque porte le nom du studio, et rien d'autre : la devise
     « P L A Y · C R E A T E · E X P L O R E » a ete retiree a la demande de
     l'auteur — elle ne disait rien que l'ecran ne montre, et poussait la
     pile vers le bas a chaque lancement. */
  /* Le titre nomme le PRODUIT, le pied nomme le studio : c'est le client
     qu'on lance, l'editeur n'a pas a occuper l'en-tete. */
  ok(/MARQUE\s*=\s*"EverGreen Client"/.test(screen),
     "le titre nomme le client");
  ok(/STUDIO\s*=\s*"EverGreen Studio"/.test(screen),
     "et le pied signe du studio");
  ok(!/P L A Y/.test(screen),
     "aucune devise sous la marque");

  /* Un seul accent sur tout l'ecran. Deux se neutraliseraient : si tout
     ressort, plus rien ne ressort. Le parametre `primaire` de bouton() en
     est le seul porteur. */
  const primaires = (screen.match(/mouseX, mouseY, true,/g) || []).length;
  ok(primaires === 1,
     "une seule action accentuee sur tout l'ecran : " + primaires);

  /* Quitter doit rester detache du reste : colle aux autres, il se clique
     en visant le bouton du dessus. */
  /* On verifie l'ecart, pas sa valeur ecrite en clair : elle porte
     desormais un nom (PILE_ECART), et un test qui cherche « 12 » casserait
     au premier renommage sans qu'aucun comportement ait change. */
  ok(/by \+= PILE_ECART;/.test(screen) && /PILE_ECART\s*=\s*[1-9]/.test(screen),
     "« Quitter » est separe de la pile par un ecart");

  /* Plus de rail sur l'accueil. Il doublait un bouton de la pile — les deux
     menaient a l'ecran multijoueur — au prix d'une colonne permanente. Le
     rail reste sur l'ecran multijoueur, ou il sert vraiment. */
  ok(!/drawRail/.test(screen) && !/RAIL_W/.test(screen),
     "l'accueil n'a plus de rail : la pile centrale porte seule la navigation");

  const multi = read("screen/EverGreenMultiplayerScreen.java");
  ok(/RAIL_W/.test(multi) && /ModManager\.servers\(\)/.test(multi),
     "le rail vit sur l'ecran multijoueur, sur la meme et unique liste");

  /* Le fond doit garder ses couches : un simple vGradient laisserait un
     aplat sans profondeur. */
  ok(/hGradient/.test(screen) && /glow/.test(screen),
     "le fond a une vignette et une lueur, pas seulement un degrade");

  /* Le pseudo vient du launcher : sur cet ecran client.player est nul, et
     l'API de session n'est pas confirmee pour la 1.8.9. */
  ok(!/getSession\s*\(/.test(screen),
     "aucune API de session non confirmee n'est appelee");
  ok(/ModManager\.pseudo\(\)/.test(screen),
     "le pseudo vient du config.json du launcher");
}

console.log("\n=== Primitives de dessin ===");
{
  // DrawContext ne trace que des rectangles : tout le reste se compose.
  ok(/roundRect/.test(draw), "coins adoucis composes a partir de rectangles");
  ok(/vGradient/.test(draw), "degrade vertical trace ligne par ligne");
  ok(/truncate/.test(draw),
     "troncature de texte : un titre long deborderait de son panneau");

  // La troncature doit etre reellement appliquee, pas seulement disponible.
  ok(/Draw\.truncate/.test(screen), "la troncature est utilisee dans l'ecran");

  const glowBody = draw.slice(draw.indexOf("public static void glow"));
  ok(/spread/.test(glowBody),
     "la lueur est bornee : chaque anneau est un trace de plus par image");

  // fr.evergreen.mods.compat.DrawContext, pas net.minecraft.client.gui —
  // celui-ci n'existe pas en 1.8.9 (voir sa documentation).
  ok(/import fr\.evergreen\.mods\.compat\.DrawContext/.test(draw),
     "Draw dessine via le DrawContext reconstitue, pas l'API 1.20+");
  ok(/import fr\.evergreen\.mods\.compat\.DrawContext/.test(screen),
     "l'ecran fait de meme");
}

console.log("\n=== Un seul solde, et il est vivant ===");
{
  const state = read("CosmeticState.java");
  ok(/coins\(\)/.test(state), "CosmeticState expose le solde de depart");
  ok(/"coins"/.test(state), "il est lu depuis le fichier du launcher");

  /* Ce test verifiait l'inverse : que l'ecran affichait bien
     `CosmeticState.coins()`, et que le launcher y ecrivait bien
     `this.currency`. Les deux etaient vrais, et les deux etaient le defaut.

     `CosmeticState` lit `equipped.json`, ecrit UNE FOIS juste avant le
     lancement. La pastille du menu ne bougeait donc plus de la partie —
     pendant que la boutique du meme client, qui interroge le launcher,
     affichait le vrai chiffre. Deux ecrans, deux nombres.

     Pire : `this.currency` est le portefeuille LOCAL. En mode Microsoft il
     est fige a la valeur qu'il avait le jour de la connexion, le temps de
     jeu partant au portefeuille serveur. Vingt-huit au menu, quinze mille a
     la boutique, pour le meme joueur au meme instant.

     Ce que le test protege desormais : la pastille DEMANDE, et le fichier
     porte le solde de la source qui fait foi. */
  const porte = read("PortefeuilleEverGreen.java");
  ok(/PortefeuilleEverGreen\.solde\(\)/.test(screen),
     "la pastille du menu lit le portefeuille vivant, pas l'instantane");
  ok(!/CosmeticState\.coins\(\)/.test(screen),
     "et ne lit plus l'instantane du lancement directement");
  ok(/PortefeuilleEverGreen\.rafraichir\(\)/.test(screen),
     "elle demande le solde a l'ouverture de l'ecran");

  /* Le repli, qui est tout l'interet d'avoir garde l'instantane : tant que
     le launcher n'a rien dit, on montre le dernier chiffre connu plutot
     qu'un zero, qui se lirait comme un portefeuille vide. */
  ok(/CosmeticState\.coins\(\)/.test(porte),
     "sans reponse du launcher, on retombe sur l'instantane du lancement");
  ok(/s >= 0/.test(porte),
     "un launcher muet (-1) ne remplace jamais le solde connu");

  /* Rien de tout cela ne doit passer par le fil de rendu : `solde()` est
     appelee soixante fois par seconde. */
  ok(/Fond\.executer/.test(porte),
     "la requete part en tache de fond, pas depuis le rendu");

  const boutique = read("BoutiqueEverGreen.java");
  ok(/\/v1\/wallet/.test(boutique),
     "une route dediee au solde seul : la pastille ne tire pas 300 pieces");

  const api = fs.readFileSync(ROOT + "/api/server.js", "utf8");
  ok(/url\.pathname === "\/v1\/wallet"/.test(api),
     "l'API locale sert cette route");
  ok(/onPortefeuille/.test(api),
     "et la fait remonter au launcher, seul detenteur du solde");

  const installer = fs.readFileSync(ROOT + "/core/CosmeticInstaller.js", "utf8");
  ok(/write\(solde = null\)/.test(installer),
     "le fichier transmis au jeu accepte un solde impose");
  ok(!/coins: this\.currency\.balance,/.test(installer),
     "il n'ecrit plus le portefeuille local sans condition");

  const main = fs.readFileSync(ROOT + "/main.js", "utf8");
  /* L'argument de cosmeticInst est le dossier de jeu du PROFIL : il etait
     absent, et la fabrique relisait alors le dossier global pendant que le
     jeu tournait dans celui du profil — cape equipee, cape invisible. Ce
     test-ci ne parle que du solde ; tests/dossier-profil garde le dossier. */
  ok(/cosmeticInst\([^)]*\)\.write\(soldeDepart\)/.test(main),
     "le launcher lui passe le solde de la source qui fait foi");

  // Point d'honnetete : le menu affiche le solde mais ne permet aucun achat.
  ok(/indicatif/i.test(installer) || /indicatif/i.test(state)
     || /s'afficher/.test(porte),
     "le caractere purement indicatif du solde est documente");

  // Gson 2.2.4 (celui embarque par la 1.8.9) n'a ni parseString statique ni
  // keySet() sur JsonObject — voir le commentaire de ModManager.
  ok(/new JsonParser\(\)\.parse\(/.test(state),
     "lecture JSON via le constructeur, forme disponible depuis toujours");
  ok(/\.entrySet\(\)/.test(state),
     "iteration via entrySet(), pas keySet() (absent de Gson 2.2.4)");
}

console.log("\n=== Mods toujours actifs : les deux listes s'accordent ===");
{
  /* L'interface montre certaines cartes verrouillees d'apres sa liste, le
     Java decide d'ignorer la configuration d'apres la sienne. Une
     divergence donnerait soit une carte verrouillee sans effet, soit un mod
     qu'on croit pouvoir eteindre et qui reste actif. Silencieux des deux
     cotes. */
  const app = fs.readFileSync(ROOT + "/renderer/app.js", "utf8");
  const mm = read("ModManager.java");

  /* Le launcher ne tient plus sa propre liste.
   *
   * Elle etait ecrite en dur dans app.js, et valait pour toutes les
   * versions — ce qui est faux depuis que la 1.21 en force cinq de plus.
   * Elle vient maintenant de core/ModsParVersion.js, par version. On
   * compare donc CE QUE LE LAUNCHER DIRA DE LA 1.8.9 a ce que le Java de la
   * 1.8.9 fait, ce qui est la comparaison qui avait du sens depuis le
   * debut. */
  const uiIdsSrc = require(ROOT + "/core/ModsParVersion").pourVersion("1.8.9").permanents;

  // Peu importe la construction exacte cote Java (Set.of, singleton,
  // unmodifiableSet(new HashSet<>(Arrays.asList(...)))...) : Set.of()
  // n'existe qu'a partir de Java 9, indisponible sous --release 8 meme
  // avec un JDK plus recent pour compiler, donc la forme change au gre du
  // nombre d'elements. On capture tout entre l'affectation et le point-
  // virgule et on y cherche les identifiants entre guillemets, plutot que
  // de figer une syntaxe qui redeviendrait perimee au prochain ajout.
  const javaM = mm.match(/ALWAYS_ON =([\s\S]*?);/);

  ok(uiIdsSrc.length > 0, "liste des mods permanents lue dans le coeur");
  ok(javaM !== null, "liste ALWAYS_ON trouvee dans le Java");

  if (uiIdsSrc.length && javaM) {
    const uiIds = uiIdsSrc.slice().sort();
    const javaIds = [...javaM[1].matchAll(/"([a-z]+)"/g)].map((x) => x[1]).sort();

    ok(uiIds.length === javaIds.length,
       `meme nombre : ${uiIds.length} / ${javaIds.length}`);
    ok(JSON.stringify(uiIds) === JSON.stringify(javaIds),
       "memes identifiants : " + uiIds.join(", "));

    // Le menu-titre et le repere EverGreen dans le TAB sont desormais
    // obligatoires, dans les deux : ce ne sont plus des reglages de
    // confort, c'est l'identite du launcher.
    for (const id of ["titlescreen", "tabbadge"]) {
      ok(uiIds.includes(id) && javaIds.includes(id),
         id + " figure bien dans ALWAYS_ON des deux cotes");
    }

    // Chaque mod permanent doit exister au catalogue, sinon il ne
    // s'afficherait nulle part (meme masque, l'entree catalogue doit
    // subsister — c'est elle que le rendu filtre, pas l'inverse).
    /* Le catalogue etait code en dur dans renderer/app.js ; il vit
       desormais dans core/mod-catalog.json, lu par le launcher ET transmis
       au jeu — l'ecran Mods du menu en jeu affiche les memes noms, et une
       seconde liste en Java aurait derive sans que rien ne le signale. */
    const orphans = uiIds.filter((id) => !catalogue.has(id));
    ok(orphans.length === 0,
       "tous presents au catalogue" + (orphans.length ? " — " + orphans.join(", ") : ""));
  }

  /* Le Java doit court-circuiter la configuration, pas seulement declarer
     la liste.
     *
     * On verifie la PROPRIETE, et non plus une orthographe. Cette assertion
     * citait `ALWAYS_ON.contains(modId)` mot pour mot, et a rougi le jour ou
     * les deux emplois en ligne de cet ensemble sont passes par la question
     * nommee `isAlwaysOn()` — une seule autorite au lieu de deux formulations
     * de la meme regle. Le comportement n'avait pas bouge d'un pouce.
     *
     * Ce qui compte est l'ORDRE : le court-circuit doit venir avant que la
     * configuration ne soit consultee, sinon un `false` herite d'une version
     * precedente eteindrait un module d'identite. */
  const corpsIME = mm.slice(
    mm.indexOf("static boolean isModEnabled"),
    mm.indexOf("static boolean isAlwaysOn"));

  const posCourt = corpsIME.search(
    /(isAlwaysOn\(modId\)|ALWAYS_ON\.contains\(modId\))\)\s*return true;/);
  const posConfig = corpsIME.indexOf("enabled.get(modId)");

  ok(posCourt >= 0,
     "isModEnabled court-circuite pour les mods toujours actifs");
  ok(posCourt >= 0 && posConfig > posCourt,
     "et il le fait AVANT de consulter la configuration");

  // L'interface ne doit meme pas construire de carte pour un mod
  // obligatoire — pas juste la desactiver au clic, qui laisserait un
  // vestige visible et suggererait un reglage la ou il n'y en a pas.
  ok(/estPermanent\(m\.id\)/.test(app),
     "le rendu du catalogue filtre les mods obligatoires");
  ok(/visible\.length === 0\) return/.test(app),
     "un groupe entierement obligatoire ne laisse pas un titre de section vide");

  // Un mod simplement indisponible (pas encore porte), lui, doit rester
  // visible et explique — desactiver le clic, pas la carte entiere.
  ok(/card\.disabled = true/.test(app),
     "les cartes des mods indisponibles restent visibles mais inertes");
}

console.log("\n=== Enregistrement et catalogue ===");
{
  const mm = read("ModManager.java");
  const app = fs.readFileSync(ROOT + "/renderer/app.js", "utf8");

  ok(/reg\("titlescreen",\s*TitleScreenMod::new\)/.test(mm),
     "titlescreen est enregistre dans ModManager");
  ok(catalogue.has("titlescreen"),
     "titlescreen figure au catalogue du launcher");
  ok(!require(ROOT + "/core/ModsParVersion").SANS_EFFET.includes("titlescreen"),
     "titlescreen n'est plus marque sans effet");
}

console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
process.exitCode = fails ? 1 : 0;
