"use strict";

/* L'ecran de reglage des mods EN JEU.
 *
 * ------------------------------------------------------------------------
 * Ce que ces tests peuvent, et ce qu'ils ne peuvent pas
 * ------------------------------------------------------------------------
 *
 * Ils lisent la SOURCE. Ni Minecraft ni fenetre ici : on ne peut pas ouvrir
 * l'ecran, cliquer une ligne et regarder un mod s'allumer. Le controle de
 * compilation (mods-source/tools/check-mods.py) verifie deja que le code
 * tient debout ; ce fichier verifie les DECISIONS qu'un compilateur ne voit
 * pas, et dont chacune a une facon silencieuse de mal tourner :
 *
 *  - un mod eteint qui n'est plus construit du tout, et l'ecran ne peut
 *    plus rien rallumer ;
 *  - une seconde liste de noms en Java, qui derive de celle du launcher ;
 *  - un raccourci lu a l'etat plutot qu'au front, qui empile vingt ecrans
 *    par seconde ;
 *  - une bascule annulee parce que le launcher n'a pas repondu, alors que
 *    le joueur vient de la voir prendre effet.
 */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const SRC = ROOT + "/mods-source/src/main/java/fr/evergreen/mods";
const read = (p) => fs.readFileSync(path.join(SRC, p), "utf8");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

/* Retire commentaires et chaines litterales avant d'affirmer quoi que ce
 * soit sur le CODE.
 *
 * Sans cela, deux assertions de ce fichier passaient sur mes propres
 * commentaires : celui qui explique « il y avait ici un
 * if (!isModEnabled(id)) return; » et celui qui rappelle l'ancien message
 * « Les mods se reglent dans le launcher ». Elles auraient donc continue de
 * passer si quelqu'un remettait la ligne ou le message — c'est-a-dire
 * exactement dans le cas qu'elles sont censees attraper.
 *
 * Un test qu'un commentaire peut satisfaire n'est pas un test. */
const { codeSeul } = require("./helpers/code-seul");

const mm     = read("ModManager.java");
const ecran  = read("screen/EverGreenModsScreen.java");
const menu   = read("screen/EverGreenScreen.java");
const touche = read("screen/RaccourciReglages.java");
const rendu  = read("HudRenderer.java");

console.log("\n=== Un mod eteint existe quand meme en memoire ===");
{
  /* La regression exacte a eviter, parce qu'elle etait la et qu'elle
     annulait toute la fonctionnalite : reg() commencait par
     « if (!isModEnabled(id)) return; ». Un mod eteint au demarrage n'etait
     jamais construit, donc l'allumer en jeu ne pouvait rien faire — il n'y
     avait rien a allumer. Et rien ne l'aurait signale : l'ecran se serait
     affiche, la pastille aurait bascule, et le mod serait reste absent. */
  const bloc = codeSeul(mm.slice(mm.indexOf("private static void reg("),
                                 mm.indexOf("public static void registerAll()")));

  ok(!/if \(!isModEnabled\(id\)\)\s*return;/.test(bloc),
     "reg() ne saute plus la construction d'un mod eteint");
  ok(/connus\.add\(id\)/.test(bloc),
     "et il enregistre l'identifiant, meme eteint");

  /* Le garde ci-dessus lit le code SANS les commentaires. On le prouve,
     sinon une expression trop permissive rendrait le nettoyage inutile
     sans que personne s'en apercoive. */
  ok(/if \(!isModEnabled\(id\)\)\s*return;/.test(
       mm.slice(mm.indexOf("private static void reg("),
                mm.indexOf("public static void registerAll()"))),
     "la phrase existe bien dans le commentaire — c'est donc le nettoyage qui la retire");

  /* Ce qui rend ce choix sans cout : le renderer filtre deja a chaque
     image. Si quelqu'un retirait CE filtre-la, tous les mods eteints se
     mettraient a dessiner. */
  /* On vise les DEUX methodes, pas le total du fichier.
   *
   * Cette assertion comptait « exactement deux » occurrences dans tout
   * HudRenderer. Elle a rougi le jour ou une troisieme passe — celle qui fait
   * couler les mods jamais deplaces — a filtre elle aussi sur l'etat courant,
   * ce qui est precisement ce qu'on veut. Compter les occurrences repondait a
   * la question « combien » ; la question posee est « ou ». */
  const methodeHudRenderer = (nom) => {
    const i = rendu.indexOf("public static void " + nom + "(");
    if (i < 0) return "";
    const j = rendu.indexOf("\n    }", i);
    return j < 0 ? rendu.slice(i) : rendu.slice(i, j);
  };
  for (const nom of ["renderHud", "tickHud"]) {
    /* tickHud laisse a un mod eteint son seul tickEteint(), qui relache une
       touche tenue par une bascule, puis passe au suivant. */
    ok(/if \(!mod\.isEnabled\(\)\) (continue;|\{[\s\S]{0,200}?continue;)/.test(methodeHudRenderer(nom)),
       nom + " filtre bien a l'etat courant");
  }
}

console.log("\n=== Les noms viennent du launcher, pas d'une seconde liste ===");
{
  /* Une table de noms en Java aurait derive de core/mod-catalog.json sans
     que rien ne le signale : deux noms pour le meme mod, ou un mod absent
     d'un seul cote. Le launcher transmet, le mod affiche. */
  ok(/nomsMods/.test(mm) && /root\.has\("modsCatalog"\)/.test(mm),
     "les noms sont lus dans config.json, ecrits par le launcher");
  ok(/return \(n != null && n\.length\(\) > 0\) \? n : modId;/.test(mm),
     "un nom manquant retombe sur l'identifiant, jamais sur du vide");
  ok(/ModManager\.nomMod\(/.test(ecran),
     "l'ecran passe par ce point unique");

  /* Et le catalogue cote launcher doit couvrir tout ce que le Java
     enregistre : c'est la seule chose qui garde les deux d'accord. */
  const catalogue = new Set(
    require(ROOT + "/core/mod-catalog.json").flatMap((g) => g.items.map((m) => m.id)));
  const enregistres = [...mm.matchAll(/^\s*reg\("([a-z0-9_]+)"/gm)].map((x) => x[1]);

  ok(enregistres.length > 30, "des mods sont bien enregistres : " + enregistres.length);
  const absents = enregistres.filter((id) => !catalogue.has(id));
  ok(absents.length === 0,
     "chaque mod enregistre a un nom au catalogue"
     + (absents.length ? " — manquants : " + absents.join(", ") : ""));
}

console.log("\n=== La bascule est immediate, et honnete quand elle ne dure pas ===");
{
  const bloc = mm.slice(mm.indexOf("public static boolean setModEnabled"),
                        mm.indexOf("private static boolean persister"));

  /* L'ordre compte : on change la carte AVANT de tenter de persister. Un
     aller-retour reseau prealable ferait attendre le joueur pour un effet
     purement local. */
  ok(bloc.indexOf("enabled.put") < bloc.indexOf("persister("),
     "la carte en memoire change avant tout appel reseau");

  ok(/if \(!reglable\(modId\)\) return false;/.test(bloc),
     "un mod permanent ou inconnu n'est pas basculable");

  /* Et le cas qui compte vraiment : launcher injoignable. Le reglage reste
     applique — le joueur l'a vu prendre effet — et l'ecran le dit au lieu
     de faire semblant que tout va bien. */
  ok(!/enabled\.remove|enabled\.put\(modId, Boolean\.valueOf\(!actif\)\)/.test(bloc),
     "un echec de persistance n'annule pas ce que le joueur voit deja");
  ok(/pour cette partie seulement/.test(ecran),
     "l'ecran signale explicitement un reglage non retenu");
}

console.log("\n=== Le jeu demande, le launcher ecrit ===");
{
  const bloc = mm.slice(mm.indexOf("private static boolean persister"));

  ok(/X-EverGreen-Local/.test(bloc), "la demande porte le jeton local");
  ok(/\/v1\/settings\/mod/.test(bloc), "et vise la route de reglages");

  /* Le mod ne doit JAMAIS ecrire config.json lui-meme : le launcher en
     garde une copie en memoire et la reecrit entiere. Deux ecrivains, et le
     dernier a fermer efface l'autre sans un mot. */
  ok(!/Files\.write|FileWriter|newBufferedWriter/.test(mm),
     "ModManager ne contient aucune ecriture de fichier");

  /* Le jeton autorise a modifier les reglages : il ne part que vers la
     boucle locale.
     
     Le controle etait ecrit ici en comparant un PREFIXE DE CHAINE
     (`adresse.startsWith("http://127.0.0.1:")`). Ce qui precede un « @ »
     dans l'autorite d'une URL etant de l'information d'utilisateur et non un
     hote, « http://127.0.0.1:8787@evil.example.com » franchissait ce
     controle en resolvant, pour java.net.URL, vers evil.example.com — et le
     jeton partait chez l'attaquant. La regle vit desormais dans
     AdresseLocale, qui analyse l'adresse au lieu de la prefixer. */
  ok(/AdresseLocale\.estBoucleLocale\(/.test(mm),
     "l'adresse d'API locale est bornee a la boucle, par analyse et non par prefixe");
  ok(!/startsWith\("http:/.test(mm),
     "aucun controle par prefixe ne subsiste dans ModManager");
  ok(/reglages en jeu desactives/.test(mm),
     "et une adresse hors boucle desactive la fonction plutot que d'envoyer le jeton");
}

console.log("\n=== Le raccourci n'empile pas les ecrans ===");
{
  /* onTick() tourne vingt fois par seconde. Tester « la touche est
     enfoncee » ouvrirait l'ecran a chaque battement pendant l'appui, et le
     joueur aurait une pile d'ecrans a fermer un par un. */
  ok(/enfonceeAvant/.test(touche) && /enfoncee && !enfonceeAvant/.test(touche),
     "l'ouverture se fait au front montant, pas a l'etat courant");

  ok(/if \(client\.currentScreen != null\) return;/.test(touche),
     "aucun ecran ne s'impose par-dessus un ecran deja ouvert");
  ok(/if \(client\.player == null\) return;/.test(touche),
     "et rien ne s'ouvre hors partie — le menu a deja son bouton");

  /* catch(Throwable) et non catch(Exception) : une classe absente leve une
     Error, et elle figerait la boucle de battement de Minecraft. */
  ok(/catch \(Throwable/.test(touche),
     "une Error ne remonte pas dans la boucle de battement du jeu");

  /* Le raccourci se branche sur le battement qui existe deja : il n'a
     demande aucun mixin, et c'est ce qu'on verifie. */
  const mixin = fs.readFileSync(path.join(SRC, "mixin/ClientTickMixin.java"), "utf8");
  ok(/RaccourciReglages\.onTick\(\);/.test(mixin),
     "il est appele depuis le battement existant");

  /* Formule d'origine : « le dossier mixin contient exactement 7 fichiers ».
     Elle disait la bonne chose pour une mauvaise raison — elle se declenchait
     aussi sur un mixin ajoute pour tout autre sujet (les ailes modelees l'ont
     fait passer a 8), alors qu'elle ne cherche qu'a verifier que CE raccourci
     n'en a pas demande un.

     Deuxieme correction, pour la meme famille de raison : elle lisait le
     fichier AVEC ses commentaires. MenuPauseMixin — le bouton « EverGreen
     Mods » du menu Echap, ajoute depuis — cite RaccourciReglages dans son
     en-tete pour expliquer pourquoi l'objection d'alors ne tient plus. Il
     n'APPELLE rien du raccourci ; il en parle. Le test l'a compte comme une
     violation. Un test qui lit la prose finit toujours par juger la prose.

     Et l'objection elle-meme a change de statut : « un mixin qui rate sa
     cible empeche Minecraft de demarrer » n'est vrai que sous le
     `defaultRequire: 1` de la configuration. Les mixins poses depuis
     declarent `require = 0`, ce qui donne exactement ce que l'objection
     reclamait — une fonction absente plutot qu'un jeu qui ne se lance pas.
     On verifie donc ce point-la aussi, plutot que d'interdire la voie. */
  const mixins = fs.readdirSync(path.join(SRC, "mixin"));
  const auRaccourci = mixins.filter((f) =>
    f !== "ClientTickMixin.java"
    && /RaccourciReglages\s*\./.test(
         codeSeul(fs.readFileSync(path.join(SRC, "mixin", f), "utf8"))));
  ok(auRaccourci.length === 0,
     "aucun mixin n'appelle le raccourci"
     + (auRaccourci.length ? " : " + auRaccourci.join(", ") : ""));

  const menuPause = path.join(SRC, "mixin/MenuPauseMixin.java");
  if (fs.existsSync(menuPause)) {
    const src = codeSeul(fs.readFileSync(menuPause, "utf8"));
    ok((src.match(/require\s*=\s*0/g) || []).length === 2,
       "le bouton du menu Echap se desactive plutot que d'empecher le jeu de demarrer");
    ok((src.match(/catch \(Throwable/g) || []).length >= 2,
       "et une Error n'emporte pas le menu de pause — il faut pouvoir se deconnecter");
  }
}

console.log("\n=== L'ecran remplace bien le message qui renvoyait au launcher ===");
{
  ok(/mc\.setScreen\(new EverGreenModsScreen\(EverGreenScreen\.this\)\)/.test(menu),
     "le bouton Mods ouvre l'ecran");
  ok(!/Les mods se reglent dans le launcher/.test(codeSeul(menu)),
     "et n'affiche plus « les mods se reglent dans le launcher »");

  /* En partie, ces ecrans DOIVENT mettre le jeu en pause : sans cela, on se
     fait tuer en consultant ses reglages. */
  ok(/shouldPauseGame\(\) \{\s*return true;/.test(ecran),
     "l'ecran des mods met le jeu en pause");

  /* Le menu EverGreen, lui, DECIDE : il sert d'ecran-titre autant que de
   * menu en partie, et la bonne reponse n'est pas la meme dans les deux
   * cas.
   *
   * L'assertion d'avant exigeait « return false », et le justifiait par
   * « il n'y a rien a mettre en pause ». C'etait vrai de l'ecran-titre,
   * pour lequel cet ecran avait ete ecrit. Depuis que MenuPauseMixin
   * l'ouvre DEPUIS une partie, c'est faux : le monde continuait de tourner
   * derriere le menu pendant que le joueur regardait sa boutique.
   *
   * C'est le SECOND test de ce depot a avoir gele cette limitation en
   * invariant — tests/ingame-menu.test.js portait la meme. Les deux ont
   * rougi sur la correction au lieu de rougir sur le defaut.
   *
   * La formulation porte donc sur la DELEGATION. L'intention d'origine est
   * conservee et reste verifiee : enPartie() se decide sur la presence d'un
   * monde charge, donc l'ecran-titre ne met toujours rien en pause. */
  ok(/shouldPauseGame\(\)\s*\{\s*return enPartie\(\);/.test(menu),
     "le menu EverGreen fait dependre la pause de l'etat de la partie");
  ok(/boolean enPartie\(\)\s*\{[^}]*client\.world\s*!=\s*null/.test(menu),
     "et « en partie » se decide sur un monde charge — donc faux a l'ecran-titre");
}

console.log("\n=== Les mods permanents sont montres, pas caches ===");
{
  /* Difference volontaire avec l'interface du launcher, qui les masque : la
     ils sont au milieu de cartes reglables et suggereraient un reglage.
     Ici l'ecran sert aussi a consulter ce que le client fait tourner — un
     joueur qui cherche « pourquoi je ne peux pas retirer le badge du TAB »
     doit trouver la reponse, pas une absence. */
  ok(/Toujours actif/.test(ecran), "un mod permanent est affiche et marque");
  /* Depuis la table, la LIGNE ouvre le detail pour tous (c'est la que se
     lit POURQUOI un mod ne se regle pas) ; ce qui reste interdit, c'est
     l'interrupteur : sa zone n'est creee que pour un mod reglable. */
  ok(/if \(reglable\) \{\s*(\/\/[^\n]*\n\s*)?hotspots\.add/.test(ecran),
     "et son interrupteur n'est pas cliquable : la zone n'est meme pas creee");
}

console.log("\n=== La liste d'amis agit, mais jamais par identifiant ===");
{
  const amis   = read("screen/EverGreenAmisScreen.java");
  const client = read("AmisEverGreen.java");
  const api    = fs.readFileSync(ROOT + "/api/server.js", "utf8");

  /* Ce test disait l'inverse, et le disait bien : l'ecran MONTRAIT sans
     MODIFIER, au motif qu'agir « demanderait de faire transiter par l'API
     locale les identifiants d'amitie ET le pouvoir de les changer — une
     surface elargie pour eviter un aller-retour qu'on fait trois fois par
     mois ».
   *
   * Le proprietaire a demande de pouvoir gerer ses amis en jeu : la premisse
   * « trois fois par mois » ne tient plus. La CRAINTE, elle, tient toujours,
   * et c'est elle que ce test protege desormais.
   *
   * La reponse tient en une phrase : on agit par PSEUDO, jamais par
   * identifiant d'amitie. Le launcher retrouve l'identifiant dans sa propre
   * liste, si bien qu'un jeton local vole — il vit dans un fichier que tout
   * programme de la machine peut lire — ne permet d'agir que sur les
   * relations REELLES du joueur, et non sur un identifiant choisi au hasard.
   * C'est une surface bien plus etroite que celle qu'on redoutait. */
  ok(/friends\/(request|respond|remove)/.test(client),
     "le mod peut desormais demander, repondre et retirer");

  ok(!/friendship_id/.test(client) && !/friendship_id/.test(amis),
     "mais il ne manipule AUCUN identifiant d'amitie — c'est toute la garantie");

  /* La route locale exige un pseudo, et le filtre avant de relayer : rien
     d'autre n'atteint le launcher. */
  ok(/pseudo invalide/.test(api),
     "l'API locale valide la forme du pseudo avant de relayer");
  ok(/\[A-Za-z0-9_\]\{3,16\}/.test(api),
     "et la forme est celle d'un pseudo Minecraft, pas n'importe quelle chaine");

  /* Le launcher, lui, ne doit pas accepter un identifiant venu du jeu. */
  const main = fs.readFileSync(ROOT + "/main.js", "utf8");
  ok(/idAmitieParPseudo/.test(main),
     "le launcher resout le pseudo vers l'identifiant, dans SA liste");
  ok(!/onAmiReponse:\s*\(\s*id/.test(main) && !/onAmiRetrait:\s*\(\s*id/.test(main),
     "aucun rappel ne recoit d'identifiant depuis le jeu");
}

console.log("\n=== Rien de tout cela ne tourne sur le fil de rendu ===");
{
  const amis   = read("screen/EverGreenAmisScreen.java");
  const client = read("AmisEverGreen.java");

  /* Un aller-retour reseau de quatre secondes sur le fil de rendu fige le
     jeu. C'est la panne la plus visible qu'on puisse livrer. */
  ok(/new Thread\(/.test(client) && /setDaemon\(true\)/.test(client),
     "le chargement a son propre fil, qui ne retient pas la fermeture du jeu");
  ok(/volatile/.test(amis),
     "le resultat est publie en volatile, sinon le fil de rendu peut ne jamais le voir");

  /* Le chargement part de init(), pas de render() : render tourne soixante
     fois par seconde, et y declencher la requete demanderait un drapeau
     pour un probleme qu'on peut simplement ne pas creer. */
  ok(/public void init\(\)[\s\S]{0,200}recharger\(\)/.test(amis),
     "il part a l'ouverture de l'ecran, pas au rendu");
  const rendu = amis.slice(amis.indexOf("public void render("),
                           amis.indexOf("private void drawEntete"));
  ok(!/recharger\(\)/.test(rendu),
     "render() ne declenche aucun chargement");

  /* La presence est un plus : si elle echoue, la liste s'affiche quand
     meme. Une liste sans pastilles vaut mieux qu'un ecran vide. */
  ok(/Presence des amis indisponible/.test(client),
     "un echec de presence n'emporte pas la liste");
}

console.log("\n=== Aucun ecran ne parle au reseau depuis le fil de rendu ===");
{
  /* Le defaut, tel qu'il etait.
   *
   * agir() et choisir() sont appelees depuis mouseClicked(), c'est-a-dire
   * DU FIL DE RENDU. Elles enchainaient deux requetes bloquantes de trois
   * secondes chacune : un clic sur « acheter » pouvait figer le jeu six
   * secondes, sans rien afficher qui l'explique. Le chargement partait du
   * CONSTRUCTEUR, donc pendant le clic qui ouvre l'ecran.
   *
   * Sur une machine ou tout va bien, c'est une boucle locale et rien ne se
   * voit. C'est quand le launcher est ferme, occupe, ou que son port a
   * change que le gel arrive — precisement le moment ou le joueur a besoin
   * de comprendre ce qui se passe. Et un gel de six secondes ne se lit pas
   * comme une attente : il se lit comme un plantage. */
  const dir = path.join(SRC, "screen");
  const coupables = [];

  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith(".java")) continue;
    const src = codeSeul(fs.readFileSync(path.join(dir, f), "utf8"));

    /* Les appels aux clients reseau, et les blocs Fond.executer(...) qui
       ont le droit d'en contenir. */
    const appels = [...src.matchAll(
      /(?:BoutiqueEverGreen|ShadersEverGreen)\.(?:etat|acheter|equiper|choisir)\(/g)]
      .map((m) => m.index);
    const fonds = [...src.matchAll(/Fond\.executer\([\s\S]*?\}\);/g)]
      .map((m) => [m.index, m.index + m[0].length]);

    const nus = appels.filter((a) => !fonds.some(([d, fin]) => d <= a && a <= fin));
    if (nus.length) coupables.push(f.replace(".java", "") + " (" + nus.length + ")");
  }

  ok(coupables.length === 0,
     "aucun appel reseau hors d'une tache de fond"
     + (coupables.length ? " — " + coupables.join(", ") : ""));

  /* Et le chargement ne doit pas repartir du constructeur, qui tourne
     pendant le clic d'ouverture. */
  for (const f of ["EverGreenBoutiqueScreen", "EverGreenShadersScreen"]) {
    const src = codeSeul(read("screen/" + f + ".java"));
    const ctor = src.slice(src.indexOf("public " + f + "("),
                           src.indexOf("public void init()"));
    ok(!/(?:Boutique|Shaders)EverGreen\.etat\(\)/.test(ctor),
       f + " : son constructeur ne fait aucune requete");
    ok(/public void init\(\)[\s\S]{0,200}recharger\(\)/.test(src),
       f + " : le chargement part de init(), hors du clic d'ouverture");
  }

  /* Un clic a la fois : sans ce garde, deux clics rapides sur « acheter »
     lancent deux achats. */
  for (const f of ["EverGreenBoutiqueScreen", "EverGreenShadersScreen"]) {
    const src = codeSeul(read("screen/" + f + ".java"));
    ok(/if \(enCours\) return;/.test(src),
       f + " : un clic a la fois, pas deux actions simultanees");
    ok(/volatile/.test(src),
       f + " : l'etat est publie en volatile, le rendu peut donc le voir");
  }

  /* Le fil doit etre demon : une requete en cours ne doit jamais retenir la
     fermeture du jeu. */
  const fond = read("Fond.java");
  ok(/setDaemon\(true\)/.test(fond),
     "les taches de fond ne retiennent pas la fermeture du jeu");
  ok(/catch \(Throwable/.test(fond),
     "et une Error n'y disparait pas en silence");
}

console.log("\n--- Erreurs ---");
console.log(fails === 0 ? "  aucune" : "  " + fails);
if (fails > 0) process.exit(1);
