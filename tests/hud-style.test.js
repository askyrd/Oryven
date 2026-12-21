"use strict";

/* L'apparence commune des affichages HUD.
 *
 * ------------------------------------------------------------------------
 * Ce que ces tests peuvent, et ce qu'ils ne peuvent pas
 * ------------------------------------------------------------------------
 *
 * Ils ne jugent PAS le rendu. Il n'y a ici ni Minecraft ni fenetre : à quoi
 * ressemble un fond a 55 % de noir derriere un chiffre vert ne se decide
 * qu'en regardant l'ecran. Dire le contraire serait mentir sur ce qui a ete
 * verifie.
 *
 * Ce qu'ils figent, c'est la STRUCTURE — et elle a des facons silencieuses
 * de se defaire :
 *
 *  - un mod qui redessine son texte nu au lieu de passer par le style
 *    commun : il redevient illisible sur la neige, et rien ne le signale ;
 *  - deux mods qui colorent le meme etat differemment : il faut alors
 *    apprendre chaque affichage separement ;
 *  - un seuil inverse traite comme un seuil normal — une latence de 300 ms
 *    affichee en vert ;
 *  - le lissage applique a chaque image plutot qu'a chaque mesure, ce qui
 *    revient a ne pas lisser du tout.
 */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const SRC = ROOT + "/mods-source/src/main/java/fr/evergreen/mods";
const read = (p) => fs.readFileSync(path.join(SRC, p), "utf8");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

/* Comme tests/mods-screen.test.js : une assertion sur le CODE ne doit pas
   pouvoir etre satisfaite par un commentaire. */
/* Quand utiliser laquelle des deux lectures — je me suis trompe dans les
 * DEUX sens en ecrivant ce fichier, alors autant l'ecrire noir sur blanc :
 *
 *   assertion sur la STRUCTURE du code  -> codeSeul(), sinon un commentaire
 *                                          qui decrit le code suffit a la
 *                                          satisfaire ;
 *   assertion sur un CONTENU LITTERAL   -> source brute, parce que codeSeul()
 *                                          remplace les chaines par "".
 */
const { codeSeul } = require("./helpers/code-seul");

const style = read("StyleHud.java");
const hudmod = read("HudMod.java");
const lissage = read("Lissage.java");

console.log("\n=== Le style est decide en UN endroit ===");
{
  /* C'est tout l'interet : changer l'apparence ne doit pas demander de
     rouvrir quarante fichiers. drawString() est le passage oblige. */
  const ds = codeSeul(hudmod).slice(codeSeul(hudmod).indexOf("drawString"));
  ok(/StyleHud\.ligne\(/.test(ds),
     "HudMod.drawString() passe par le style commun");
  ok(!/context\.drawText\(/.test(ds.slice(0, ds.indexOf("drawPair"))),
     "il ne dessine plus le texte lui-meme");

  ok(/drawPair\(/.test(hudmod) && /StyleHud\.paire\(/.test(hudmod),
     "la forme libelle + valeur existe aussi");
  ok(/drawLines\(/.test(hudmod) && /StyleHud\.hauteurLigne\(\)/.test(hudmod),
     "et l'empilement, avec un interligne unique");
}

console.log("\n=== Les seuils sont communs, et le sens est respecte ===");
{
  ok(/selonSeuil\(double valeur, double bon, double moyen\)/.test(style),
     "un seuil « haut = bon » est defini une fois");
  ok(/selonSeuilInverse\(double valeur, double bon, double moyen\)/.test(style),
     "et un seuil inverse pour « bas = bon »");

  /* Le piege exact : reutiliser selonSeuil pour une latence colorerait
     300 ms en vert. Ping doit prendre l'inverse, FPS le direct. */
  const ping = codeSeul(read("mods/PingDisplayMod.java"));
  ok(/selonSeuilInverse\(/.test(ping),
     "le ping prend bien le seuil inverse");
  ok(!/selonSeuil\(/.test(ping.replace(/selonSeuilInverse\(/g, "")),
     "et jamais le direct");

  const fps = codeSeul(read("mods/FpsCounterMod.java"));
  ok(/StyleHud\.selonSeuil\(/.test(fps) && !/selonSeuilInverse/.test(fps),
     "les images par seconde prennent le direct");

  /* La memoire : c'est la part LIBRE qui doit decider, pas l'utilisee. */
  const ram = codeSeul(read("mods/MemoryMod.java"));
  ok(/libre/.test(ram) && /selonSeuil\(libre/.test(ram),
     "la RAM se colore sur la part libre, pas sur l'utilisee");

  /* Le niveau de lumiere : 8 est le seuil d'apparition des monstres en
     1.8, et c'est l'information que ce mod existe pour donner. Il est
     desormais reglable — les versions recentes ont descendu le seuil a 1 —
     mais le DEFAUT doit rester celui de la version visee, sinon le mod
     annonce un danger la ou il n'y en a pas. */
  /* Le DEFAUT se lit dans la source brute : codeSeul() vide les chaines,
     et le nom du reglage en est une. */
  ok(/opt\("seuil", 8\)/.test(read("mods/LightLevelMod.java")),
     "le niveau de lumiere bascule a 8 par defaut, seuil d'apparition en 1.8");
  const light = codeSeul(read("mods/LightLevelMod.java"));
  ok(/selonSeuil\(light, seuil,/.test(light),
     "et c'est bien ce seuil qui decide de la teinte");
}

console.log("\n=== Le lissage lisse ce qu'il faut, et pas le reste ===");
{
  /* Amorcage : demarrer a zero ferait monter l'affichage depuis zero a
     l'ouverture d'une partie, et le joueur croirait a un probleme. */
  ok(/amorce/.test(lissage) && /valeur = mesure;/.test(lissage),
     "la premiere mesure est prise telle quelle, sans lissage");
  ok(/inertie <= 0 \|\| inertie > 1/.test(lissage),
     "une inertie hors de ]0,1] est refusee plutot que subie");
  ok(/oublier\(\)/.test(lissage),
     "et la moyenne s'oublie — sinon un changement de monde traine l'ancienne");

  /* Le piege : lisser au RENDU converge vers la derniere mesure en soixante
     pas, ce qui revient a ne pas lisser. La mesure doit etre lissee la ou
     elle est prise. */
  const fps = read("mods/FpsCounterMod.java");
  const bloc = fps.slice(fps.indexOf("if (now - windowStart >= 1000)"),
                         fps.indexOf("int affiche"));
  ok(/lisse\.mesurer\(/.test(bloc),
     "le lissage se fait dans la fenetre d'une seconde, pas a chaque image");

  /* Et l'inverse volontaire : le CPS n'est PAS lisse. Qui verifie sa
     cadence de clic veut le nombre reel. */
  const cps = codeSeul(read("mods/CpsCounterMod.java"));
  ok(!/Lissage|lisse\./.test(cps),
     "le CPS n'est pas lisse — on y veut le chiffre exact");
}

console.log("\n=== Keystrokes dessine des touches, plus une ligne de texte ===");
{
  const k = read("mods/KeystrokesMod.java");
  const code = codeSeul(k);

  /* La regression a eviter : revenir a « [W A S D] lmb | rmb », ou l'etat
     se lisait a la CASSE des lettres. */
  ok(!/\[" \+ w \+ "|lmb|rmb/.test(code),
     "plus de ligne de texte ou l'etat se lit a la casse");
  ok(/Draw\.roundRect\(/.test(code) && /Draw\.outline\(/.test(code),
     "chaque touche est une vraie boite dessinee");

  /* La disposition porte l'information : W au-dessus, A S D en dessous.
     Sans elle, on relit des lettres au lieu de reconnaitre une forme. */
  ok(/y \+ T \+ E/.test(code), "les rangees sont decalees verticalement");
  ok(/x \+ \(T \+ E\) \* 2/.test(code), "et les colonnes horizontalement");

  /* L'extinction progressive n'est pas decorative : sans elle, un appui
     bref n'apparait que sur une ou deux images et passe inapercu. */
  ok(/FONDU_MS/.test(code) && /1f - \(float\) ecoule \/ FONDU_MS/.test(code),
     "une touche relachee s'eteint progressivement");
  ok(/Draw\.lerp\(/.test(code),
     "fond, bord et texte suivent la meme intensite");

  /* Un seul fond pour la grille : six fonds superposes donneraient six
     teintes la ou ils se chevauchent. */
  const fonds = (code.match(/StyleHud\.couleurFond/g) || []).length;
  ok(fonds === 1, "un seul fond pour l'ensemble de la grille : " + fonds);
}

console.log("\n=== Plus aucun mod ne compose « Label: valeur » a la main ===");
{
  /* C'etait le motif de depart, et il annule la separation des couleurs :
     tout part dans la couleur de la valeur, libelle compris. */
  const dir = path.join(SRC, "mods");
  const coupables = [];
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith(".java")) continue;
    const src = fs.readFileSync(path.join(dir, f), "utf8");
    /* La regle vise les APPELS DE DESSIN, pas toute concatenation.
     *
     * Sa premiere version cherchait le motif n'importe ou dans le fichier,
     * et accusait donc deux usages legitimes : un message de journal
     * (LOGGER.warn("Macro non envoyee : " + e)) et les lignes d'infobulle
     * de ItemTooltipMod, qui vont dans l'infobulle VANILLA de l'objet, pas
     * dans un panneau du HUD — celle-la n'a ni fond ni libelle sourd, et
     * n'a aucune raison de suivre notre style.
     *
     * Une regle trop large sur un point de detail finit par etre relachee
     * en entier au premier faux positif. */
    const dessins = src.match(/draw(?:String|Text|Pair)\([^;]*;/g) || [];
    if (dessins.some((d) => /"[A-Za-z ]+: ?" \+ /.test(d))) coupables.push(f);
  }
  ok(coupables.length === 0,
     "aucun libelle concatene a sa valeur"
     + (coupables.length ? " — " + coupables.join(", ") : ""));
}

console.log("\n=== L'interligne est unique dans tout le HUD ===");
{
  /* Trois piles avaient trois ecarts : 13 pour l'armure et les pseudos, 15
     pour les waypoints, autre chose pour le tableau des scores. Cote a cote,
     elles ne s'alignaient sur rien. */
  const dir = path.join(SRC, "mods");
  const coupables = [];
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith(".java")) continue;
    const src = codeSeul(fs.readFileSync(path.join(dir, f), "utf8"));
    if (/(?:line|ligne)\s*\+=\s*\d+\s*;/.test(src)) coupables.push(f);
  }
  ok(coupables.length === 0,
     "aucun interligne code en dur"
     + (coupables.length ? " — " + coupables.join(", ") : ""));
}

console.log("\n=== Ce qui se surveille du coin de l'oeil est une barre ===");
{
  /* Un pourcentage demande de lire un nombre puis de le situer. Une barre au
     tiers se comprend sans lecture — et c'est exactement le cas de la
     durabilite, de la vie d'un boss et d'une duree d'effet : on les
     surveille pendant qu'il se passe autre chose. */
  for (const [f, quoi] of [
    ["mods/BossBarMod.java", "la vie du boss"],
    ["mods/PotionEffectsMod.java", "la duree des effets"],
  ]) {
    ok(/StyleHud\.barre\(/.test(codeSeul(read(f))), quoi + " est une barre");
  }

  /* L'armure : l'icone de la piece et son pourcentage coloré par seuil (choix du joueur, 21/12). */
  ok(/StyleHud\.ligneObjet\(/.test(codeSeul(read("mods/ArmorStatusMod.java")))
     && /StyleHud\.selonSeuil\(/.test(codeSeul(read("mods/ArmorStatusMod.java"))),
     "la durabilite de l'armure : icone + pourcentage colore");

  /* La part passee a la barre est bornee DANS StyleHud, pas chez l'appelant :
     une valeur hors bornes dessinerait une barre plus large que son fond. */
  ok(/if \(part < 0\) part = 0;[\s\S]{0,60}if \(part > 1\) part = 1;/.test(style),
     "la barre borne sa part elle-meme");

  /* Le piege de la duree : rapportee au total, la barre serait immobile huit
     minutes puis tomberait d'un coup — muette au moment ou l'on regarde. */
  const pot = read("mods/PotionEffectsMod.java");
  ok(/FENETRE_TICKS = 600/.test(pot) && /Math\.min\(1\.0, restant/.test(pot),
     "la duree se vide sur une fenetre courte, pas sur la duree totale");
}

console.log("\n=== Les cles de traduction ne sont plus affichees brutes ===");
{
  /* C'etait un vrai defaut visible : getTranslationKey() rend
     « potion.moveSpeed », et c'etait affiche tel quel sous les yeux du
     joueur. */
  const pot = codeSeul(read("mods/PotionEffectsMod.java"));
  /* Traduit par la langue du jeu (I18n) ; le nettoyage reste le repli quand
     la cle n'a pas de traduction. */
  ok(/traduit\(e\.getTranslationKey\(\)\)/.test(pot) && /return lisible\(cle\)/.test(pot),
     "le nom d'effet passe par la traduction du jeu, puis un nettoyage");
  ok(!/nom = e\.getTranslationKey\(\)|name = e\.getTranslationKey\(\)/.test(pot),
     "et jamais directement a l'affichage");
}

console.log("\n=== Les bascules sont des pastilles, pas des phrases ===");
{
  for (const [f, mot] of [
    ["mods/ToggleSprintMod.java", "Sprint"],
    ["mods/ToggleSneakMod.java", "Sneak"],
  ]) {
    const src = codeSeul(read(f));
    /* 20/12/2026 : Sprint est une ligne de carte (« Sprint : ON », verte), comme la maquette iOS. */
    ok(mot === "Sprint" ? /StyleHud\.paire\(/.test(src) : /StyleHud\.pastille\(/.test(src), mot + " est une pastille ou une ligne de carte");
    /* La regression : revenir a « Sprint: ON » / « Sprint: OFF », qui
       gaspille la moitie de la largeur a repeter ce que la couleur dit.

       Sur le code NETTOYE : la premiere version lisait la source brute et
       trouvait la phrase dans mon propre commentaire — qui explique
       justement pourquoi elle a disparu. */
    ok(!/: ON|: OFF/.test(src), mot + " n'ecrit plus ON/OFF en texte");
  }
}

console.log("\n=== La boussole ne saute plus de quatre-vingt-dix degres ===");
{
  /* Quatre cardinales seules : sur un trajet en diagonale — le cas le plus
     courant — la lettre ne bougeait pas pendant quatre-vingt-dix degres de
     rotation, donc n'informait pas. */
  /* Deux lectures, et la distinction n'est pas un detail :
   *
   *  - les NOMS de direction sont des chaines litterales, donc il faut la
   *    source BRUTE — codeSeul() remplace justement les chaines par "" ;
   *  - le calcul de secteur est du code, donc il faut la source nettoyee,
   *    sinon un commentaire l'expliquant suffirait a satisfaire le test.
   *
   * La premiere version faisait les deux sur le code nettoye et cherchait
   * donc des chaines qui venaient d'etre effacees. */
  const brut = read("mods/DirectionHudMod.java");
  const d = codeSeul(brut);
  ok(/"NE"[\s\S]{0,40}"SE"/.test(brut), "les huit directions sont nommees");
  ok(/\(yaw \+ 22\.5\) % 360\) \/ 45/.test(d),
     "chaque nom est centre sur sa direction, decale d'un demi-secteur");
}

console.log("\n=== Les mods morts ne sont pas repeints ===");
{
  /* replay ne fait rien : un chronometre sans enregistrement. L'habiller
     donnerait l'apparence d'une fonction a quelque chose qui n'en est pas
     une — et il est deja marque INDISPONIBLE dans le launcher. */
  /* La liste vivait dans renderer/app.js ; elle est passee dans le coeur,
     ou elle sert aussi bien au launcher qu'au calcul par version. */
  const SANS_EFFET = require(ROOT + "/core/ModsParVersion").SANS_EFFET;
  for (const id of ["replay"]) {
    ok(SANS_EFFET.includes(id), id + " reste declare sans effet");
  }

  /* « hitcolor » en est SORTI, et cette assertion-ci le tient.
   *
   * Il y figurait parce qu'il etait vide de bout en bout, alors que son
   * entree au catalogue promet « Couleur des degats ». Il decide desormais
   * de la teinte du voile, que DamageTintMod peint et lit. Le laisser dans
   * la liste l'aurait garde eteint quoi qu'il arrive : `isModEnabled` rend
   * FAUX pour tout ce qu'elle contient — c'est exactement ce qui avait
   * eteint « screenshot » pendant des semaines, fonction complete comprise. */
  ok(!SANS_EFFET.includes("hitcolor"),
     "hitcolor n'est plus declare sans effet : il decide de la teinte");

  /* « screenshot » en est sorti le 03/10, et il n'aurait jamais du y etre en
     1.21 : ScreenshotMixin y etait declare et actif, CaptureEverGreen portait
     copier / ouvrir / supprimer, les commandes client etaient enregistrees.
     Mais la premiere ligne du mixin est `if (!isModEnabled("screenshot"))
     return;` — et isModEnabled rend FAUX pour tout ce que cette liste
     contient. Une fonction entiere, eteinte par la liste censee decrire ce
     qui n'existe pas.

     La 1.8.9 ne l'avait reellement pas, faute de ClientCommandRegistration-
     Callback en LegacyFabric ; les actions y passent desormais par une ligne
     de chat interceptee avant l'envoi. */
  ok(!SANS_EFFET.includes("screenshot"),
     "screenshot n'est plus declare sans effet : les deux arbres le portent");

  for (const [version, arbre] of Object.entries({
    "1.8.9": "/mods-source",
    "1.21.11": "/mods-source-1.21",
  })) {
    const mixins = require("fs").readdirSync(
      ROOT + arbre + "/src/main/java/fr/evergreen/mods/mixin");
    ok(mixins.includes("ScreenshotMixin.java"),
       version + " : le mixin de capture existe");
    const conf = JSON.parse(require("fs").readFileSync(
      ROOT + arbre + "/src/main/resources/evergreen.mixins.json", "utf8"));
    ok((conf.client || []).includes("ScreenshotMixin"),
       version + " : et il est declare — un mixin non declare ne s'applique pas");
  }
}

console.log("\n=== Le viseur reagit, la teinte de degats s'efface ===");
{
  /* Un viseur qui ne reagit a rien n'apporte rien sur celui du jeu : il
     change la forme, pas l'information. Ce qu'il peut dire et que le viseur
     vanilla ne dit pas, c'est « ce que je vise est atteignable ». */
  const cross = codeSeul(read("mods/CrosshairMod.java"));
  ok(/client\.targetedEntity != null/.test(cross),
     "le viseur lit la cible que LE JEU a resolue");
  ok(/vise \? CIBLE/.test(cross), "et change de teinte dessus");
  /* Deux signaux, une seule cause : la couleur seule est invisible pour qui
     distingue mal le rouge. */
  ok(/vise \? ECART \+ 1 : ECART/.test(cross),
     "l'ecart s'ouvre aussi, pour qui ne distingue pas la couleur");
  ok(/currentScreen != null\) return/.test(cross),
     "et rien ne se dessine par-dessus un ecran ouvert");

  /* La teinte de degats : deux defauts, dont un qui aveuglait. */
  const tint = codeSeul(read("mods/DamageTintMod.java"));
  ok(!/fill\(0, 0, context\.getScaledWindowWidth\(\), context\.getScaledWindowHeight\(\)/.test(tint),
     "l'aplat plein ecran a disparu — il rendait le jeu illisible au pire moment");
  ok(/reste \* reste/.test(tint),
     "la teinte s'efface au carre plutot que de s'arreter net");
  ok(/PROFONDEUR/.test(tint) && /BANDES/.test(tint),
     "c'est une vignette : les bords teintes, le centre libre");
}

console.log("\n=== Ce qui n'a pas ete touche, et pourquoi ===");
{
  /* Onze mods ne sont pas passes par cette refonte. Ce test dit pourquoi,
     pour qu'on ne les croie pas oublies — et il echouera si l'un d'eux se
     met a dessiner un panneau HUD sans passer par le style commun. */
  const sansHud = {
    "ChatMod": "agit par mixin sur le chat du jeu",
    "CosmeticCapeMod": "une texture de cape, rendue par le jeu",
    "CosmeticKillEffectMod": "des particules dans le monde",
    "CosmeticParticlesMod": "des particules dans le monde",
    "ItemTooltipMod": "des lignes dans l'infobulle vanilla",
    "TitleScreenMod": "remplace un ecran, ne dessine pas de HUD",
    "MotionBlurMod": "vignette deja construite, avec lissage asymetrique",
    /* Huit, pas quatre : ce libelle decrivait la 1.21 alors que ce
       fichier lit mods-source. L'ecart entre les deux arbres est mesure
       par tests/viseurs-deux-arbres.test.js. */
    "CosmeticCrosshairMod": "huit ornements deja dessines a la main",
  };
  for (const [f, raison] of Object.entries(sansHud)) {
    const src = codeSeul(read("mods/" + f + ".java"));
    /* Aucun d'eux ne doit appeler les helpers de panneau : s'il s'y met,
       c'est qu'il a acquis un HUD, et il doit alors etre revu ici. */
    ok(!/drawPair\(|StyleHud\.(ligne|paire|barre|pastille)\(/.test(src),
       f + " : " + raison);
  }

  /* Et les trois morts restent morts. */
  for (const f of ["HitColorMod", "ReplayModMod", "ScreenshotUploaderMod"]) {
    ok(fs.existsSync(path.join(SRC, "mods", f + ".java")),
       f + " : code mort, laisse tel quel et declare indisponible");
  }
}

console.log("\n=== render() dessine, tick() calcule ===");
{
  /* La regle, et pourquoi elle compte dans CE projet plus qu'ailleurs.
   *
   * render() tourne a soixante images par seconde, tick() a vingt. Cinq mods
   * faisaient leur collecte dans render() : copie de liste, tri complet, et
   * pour deux d'entre eux un parcours de TOUTES les entites chargees du
   * monde — refait cinquante-neuf fois pour rien chaque seconde.
   *
   * Le cout ne se voit nulle part dans le code. Il se voit dans le compteur
   * d'images, qui est le mod phare de ce client : on lui faisait afficher un
   * chiffre que les autres mods faisaient baisser.
   *
   * Rien de tout cela n'a besoin d'aller plus vite que le jeu lui-meme : les
   * durees, les scores et les positions changent au rythme des battements. */
  const dir = path.join(SRC, "mods");
  const coupables = [];

  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith(".java")) continue;
    const src = fs.readFileSync(path.join(dir, f), "utf8");
    const m = /public void render\(DrawContext[^)]*\)\s*\{/.exec(src);
    if (!m) continue;

    /* Corps de render(), delimite par comptage d'accolades — une expression
       reguliere s'arreterait a la premiere accolade fermante venue. */
    let prof = 1, j = m.index + m[0].length;
    const debut = j;
    while (j < src.length && prof > 0) {
      if (src[j] === "{") prof++;
      else if (src[j] === "}") prof--;
      j++;
    }
    const corps = codeSeul(src.slice(debut, j));

    if (/\bnew (ArrayList|HashMap|HashSet|LinkedList)|\.sort\(|Collections\.sort|getLoadedEntities|playerEntities/.test(corps)) {
      coupables.push(f.replace(".java", ""));
    }
  }

  ok(coupables.length === 0,
     "aucun render() ne collecte, ne trie ni ne parcourt le monde"
     + (coupables.length ? " — " + coupables.join(", ") : ""));

  /* Et les corriges doivent avoir un tick() qui fait le travail : sans cela,
     le deplacement aurait simplement supprime la fonctionnalite.

     ScoreboardMod ne figure plus dans cette liste, et ce n'est pas un
     relachement. Le raisonnement ci-dessus vaut pour un mod dont le travail
     a ete DEPLACE de render() vers tick() : si tick() est vide, le travail a
     disparu. Le tableau des scores, lui, n'a pas deplace son travail — il
     l'a RENDU au jeu. Vanilla dessine son propre tableau, TableauScoresMixin
     se contente de le translater, et le mod ne porte plus qu'un interrupteur
     et une position. Un tick() vide y est donc la bonne reponse, pas une
     fonctionnalite perdue.

     Ce que le mod doit encore prouver est verifie ailleurs, et plus
     precisement : tests/hud-un-seul-dessin.test.js exige qu'il ne redessine
     rien, qu'il expose un ecart, et qu'un mixin s'en serve. */
  for (const f of ["PotionEffectsMod", "NametagMod",
                   "ItemPhysicsMod", "BossBarMod"]) {
    const src = read("mods/" + f + ".java");
    const t = /public void tick\(\)\s*\{/.exec(src);
    ok(t !== null, f + " declare bien un tick()");
    if (!t) continue;
    let prof = 1, j = t.index + t[0].length;
    const debut = j;
    while (j < src.length && prof > 0) {
      if (src[j] === "{") prof++;
      else if (src[j] === "}") prof--;
      j++;
    }
    const corps = codeSeul(src.slice(debut, j));
    ok(corps.trim().length > 40, f + " : son tick() fait le travail, il n'est pas vide");
  }
}

console.log("\n--- Erreurs ---");
console.log(fails === 0 ? "  aucune" : "  " + fails);
if (fails > 0) process.exit(1);
