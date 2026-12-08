"use strict";

/* L'ecran multijoueur EverGreen remplace-t-il vraiment celui de Minecraft ?
 *
 * ------------------------------------------------------------------------
 * Ce que ce test peut dire, et ce qu'il ne peut pas
 * ------------------------------------------------------------------------
 *
 * Il ne lance pas Minecraft — rien ici ne le peut. Il verifie le CABLAGE :
 * qu'aucun chemin ne mene encore a l'ecran d'origine, que les deux listes
 * de serveurs n'en font qu'une, et que le remplacement ne peut pas boucler.
 *
 * Ce sont des proprietes structurelles, et elles se verifient dans la
 * source. Elles ne prouvent pas que l'ecran s'affiche joliment ; elles
 * prouvent qu'on ne peut pas retomber sur la liste vanilla, ce qui est
 * precisement ce qui etait demande.
 */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const SCREEN = path.join(ROOT, "mods-source/src/main/java/fr/evergreen/mods/screen");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

/* Les fichiers sont tres commentes : une recherche brute compterait surtout
   de la prose, et « MultiplayerScreen » apparait dans les explications sans
   y designer un appel. On retire donc les commentaires avant toute
   assertion structurelle. */
const sansCommentaires = (s) =>
  s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

const lire = (f) => fs.readFileSync(path.join(SCREEN, f), "utf8");

console.log("\n=== L'ecran EverGreen existe et remplace le bon ecran ===");
{
  ok(fs.existsSync(path.join(SCREEN, "EverGreenMultiplayerScreen.java")),
     "EverGreenMultiplayerScreen.java existe");

  const ecran = sansCommentaires(lire("EverGreenMultiplayerScreen.java"));

  /* Il doit etendre Screen, PAS MultiplayerScreen. En heriter ferait boucler
     le remplacement : le swapper verrait un MultiplayerScreen, le
     remplacerait par un MultiplayerScreen, indefiniment — le jeu se figerait
     sur un ecran qui clignote. */
  ok(/class EverGreenMultiplayerScreen extends Screen\b/.test(ecran),
     "il etend Screen directement (sinon le remplacement boucle)");
  ok(!/extends MultiplayerScreen/.test(ecran),
     "il n'herite pas de l'ecran qu'il remplace");
}

console.log("\n=== Plus aucun chemin ne mene a la liste vanilla ===");
{
  /* Trois chemins menaient a MultiplayerScreen : le rail de navigation, le
     bouton central, et le retour automatique de Minecraft apres une
     deconnexion. Les trois doivent etre couverts — en rater un suffit a
     faire reapparaitre l'ecran d'origine, et c'est justement au retour de
     deconnexion que le joueur le regarde le plus attentivement. */
  const menu = sansCommentaires(lire("EverGreenScreen.java"));

  ok(!/new MultiplayerScreen\s*\(/.test(menu),
     "le menu principal n'ouvre plus jamais l'ecran d'origine");

  /* Un seul point d'entree depuis l'accueil, et c'est voulu : le rail des
     serveurs y a ete retire, il menait au meme ecran que le bouton
     « Multijoueur » juste a cote. Ce qui compte n'est pas le nombre de
     portes, mais qu'elles ouvrent toutes sur NOTRE ecran. */
  const ouvertures = (menu.match(/new EverGreenMultiplayerScreen\s*\(/g) || []).length;
  ok(ouvertures >= 1,
     "le bouton central ouvre l'ecran EverGreen : " + ouvertures + " point(s) d'entree");

  /* L'import du vanilla ne doit plus trainer : le laisser ferait croire, a
     la relecture, que l'ecran d'origine est encore atteignable d'ici. */
  ok(!/import .*\.MultiplayerScreen;/.test(menu),
     "l'import de l'ecran d'origine a disparu du menu");
}

console.log("\n=== Le retour de deconnexion est rattrape ===");
{
  const swap = sansCommentaires(lire("TitleScreenSwapper.java"));

  ok(/instanceof MultiplayerScreen/.test(swap),
     "le swapper surveille aussi l'ecran multijoueur d'origine");
  ok(/new EverGreenMultiplayerScreen\s*\(/.test(swap),
     "et le remplace par le notre");

  /* Le remplacant ne doit jamais recevoir l'ecran vanilla comme parent :
     « Retour » y ramenerait, et le swapper le remplacerait au battement
     suivant — le joueur verrait un aller-retour au lieu d'un retour. */
  ok(/new EverGreenMultiplayerScreen\(new EverGreenScreen\(/.test(swap),
     "son parent est le menu EverGreen, pas l'ecran d'origine");

  // Le garde-fou anti-boucle doit rester.
  ok(/swapping/.test(swap), "le garde-fou anti-boucle est toujours la");
}

console.log("\n=== Il n'y a qu'une seule liste de serveurs ===");
{
  /* Le mod lit le config.json DU LAUNCHER, la meme cle « servers » que
     l'onglet Serveurs ecrit. C'est ce qui garantit qu'un serveur ajoute
     dans le launcher apparait en jeu sans synchronisation, sans import, et
     surtout sans possibilite de divergence entre deux listes. */
  const mm = sansCommentaires(
    fs.readFileSync(path.join(ROOT, "mods-source/src/main/java/fr/evergreen/mods/ModManager.java"), "utf8"));

  ok(/root\.has\("servers"\)/.test(mm), "ModManager lit la cle « servers »");
  ok(/public static java\.util\.List<String> servers\(\)/.test(mm),
     "et l'expose aux ecrans");

  /* Copie defensive : l'ecran itere dessus pendant le rendu, et le bouton
     « Actualiser » peut relire la configuration au meme instant. Rendre la
     liste interne ferait remplacer la collection sous les pieds du rendu. */
  ok(/return new java\.util\.ArrayList<String>\(servers\)/.test(mm),
     "en copie, pas la liste interne");

  const app = fs.readFileSync(path.join(ROOT, "renderer/app.js"), "utf8");
  ok(/cfg\.servers/.test(app), "le launcher ecrit bien dans cette meme cle");

  const ecran = sansCommentaires(lire("EverGreenMultiplayerScreen.java"));
  ok(/ModManager\.servers\(\)/.test(ecran), "l'ecran s'en sert comme source unique");
  ok(/ModManager\.loadConfig\(\)/.test(ecran),
     "et sait relire la configuration sans redemarrer le jeu");
}

console.log("\n=== L'analyse d'adresse est sortie de l'ecran ===");
{
  /* De l'analyse de texte pure dans une classe qui herite de Screen ne
     s'exerce qu'en chargeant Minecraft. Sortie, elle se teste par un appel
     de methode — voir mods-source/tests/AdresseServeurTest.java, qui
     rejoue les cas de tests/server-address.test.js. */
  ok(fs.existsSync(path.join(SCREEN, "AdresseServeur.java")),
     "AdresseServeur.java est une classe a part");

  const ecran = sansCommentaires(lire("EverGreenMultiplayerScreen.java"));
  ok(/AdresseServeur\.(hote|port)\(/.test(ecran), "l'ecran s'en sert");
  ok(!/Integer\.parseInt/.test(ecran),
     "et n'analyse plus rien lui-meme");

  const t = path.join(ROOT, "mods-source/tests/AdresseServeurTest.java");
  ok(fs.existsSync(t), "un test l'exerce reellement");
  const src = fs.readFileSync(t, "utf8");
  ok(/\[::1\]:25565/.test(src),
     "et couvre le cas IPv6 qui avait piege le launcher");
}

console.log("\n=== Une connexion qui echoue ne casse pas l'ecran ===");
{
  const ecran = sansCommentaires(lire("EverGreenMultiplayerScreen.java"));

  /* Le joueur doit pouvoir essayer un autre serveur. Une exception laissee
     remonter depuis un clic ferait tomber l'ecran entier. */
  const bloc = ecran.slice(ecran.indexOf("private void rejoindre"));
  ok(/catch \(Throwable/.test(bloc.slice(0, 900)),
     "rejoindre() rattrape tout et affiche un message");

  const clic = ecran.slice(ecran.indexOf("mouseClicked"));
  ok(/catch \(Throwable/.test(clic.slice(0, 700)),
     "une action de clic en echec n'emporte pas l'ecran");
}

console.log("\n=== La mise en page suit le langage visuel du client ===");
{
  /* Le menu doit se reconnaitre comme EverGreen au premier coup d'oeil, et
     non comme une liste posee sur un fond vert. Les reperes ci-dessous sont
     ceux du mockup, et ceux du menu titre : rail a gauche, accent unique sur
     l'action principale, pastille de compte, version en pied.

     On verifie la STRUCTURE, pas le rendu — aucun test ne peut ouvrir une
     fenetre Minecraft ici. Ce qui est verifiable, c'est qu'on n'est pas
     revenu par megarde a l'empilement de lignes d'avant. */
  const src = lire("EverGreenMultiplayerScreen.java");

  ok(/RAIL_W/.test(src) && /drawRail/.test(src),
     "un rail vertical porte les serveurs, comme dans le menu titre");
  ok(/drawPastille/.test(src),
     "les serveurs sont des pastilles, plus des lignes pleine largeur");
  ok(/drawPanneau/.test(src),
     "un panneau central montre le serveur choisi");

  /* Un seul accent. Deux boutons primaires se neutraliseraient — c'est la
     regle que suit le mockup avec son unique bouton STORE en vert. */
  const primaires = (src.match(/mouseX, mouseY, true,/g) || []).length;
  ok(primaires === 1,
     "une seule action primaire sur tout l'ecran : " + primaires);

  ok(/pseudoCourant/.test(src), "une pastille de compte est affichee");
  ok(/drawPied/.test(src), "la version figure en pied d'ecran");

  /* Le fond : un aplat et une vignette, SANS lueur. La lueur derriere le
     titre a ete retiree le 06/12/2026 avec toutes celles du launcher — le
     proprietaire les range parmi ce qui « fait IA ». */
  const actifSrc = sansCommentaires(src);
  ok(/hGradient/.test(actifSrc) && !/Draw\.glow\(/.test(actifSrc),
     "le fond a une vignette, et plus aucune lueur");
}

console.log("\n=== Ajouter et retirer un serveur sans quitter le jeu ===");
{
  /* Le proprietaire, en jeu : « je peux rien faire ». Le champ d'ajout
     n'etait dessine qu'a cote d'un serveur choisi — donc jamais avec une
     liste vide — et rien ne retirait un serveur. */
  for (const [arbre, rel] of [["1.8.9", "mods-source"], ["1.21.11", "mods-source-1.21"]]) {
    const ecran = sansCommentaires(fs.readFileSync(path.join(ROOT, rel,
      "src/main/java/fr/evergreen/mods/screen/EverGreenMultiplayerScreen.java"), "utf8"));
    const mm = fs.readFileSync(path.join(ROOT, rel,
      "src/main/java/fr/evergreen/mods/ModManager.java"), "utf8");

    const vide = ecran.indexOf("isEmpty()", ecran.indexOf("void drawPanneau"));
    const branche = ecran.slice(vide, ecran.indexOf("return;", vide));
    ok(vide > 0 && /drawAjout\(/.test(branche),
       arbre + " : liste vide, le champ d'ajout est quand meme dessine");
    ok(/ModManager\.ajouterServeur\(/.test(ecran) && /ModManager\.retirerServeur\(/.test(ecran),
       arbre + " : l'ecran sait ajouter ET retirer");
    ok(/retraitArme/.test(ecran),
       arbre + " : le retrait se fait en deux temps, jamais d'un seul clic");
    ok(/"\/v1\/settings\/server\/remove"/.test(mm) && /X-EverGreen-Local/.test(mm),
       arbre + " : le retrait passe par l'API locale, avec le jeton");
  }

  const main = fs.readFileSync(path.join(ROOT, "main.js"), "utf8");
  ok(/onServeurRetrait:\s*\(adresse\)\s*=>\s*appliquerRetraitServeur\(adresse\)/.test(main),
     "le launcher branche la route de retrait sur sa liste");
  const corps = main.slice(main.indexOf("function appliquerRetraitServeur"));
  ok(/servers-changed/.test(corps.slice(0, 1600)),
     "et previent l'onglet Serveurs, qui se repeint tout seul");

  /* Le rappel passait par core/LocalApi.js, qui ne le retransmettait pas :
     la route repondait toujours « non disponible ». Chaque options.onX lu par
     createApi doit etre recopie par LocalApi, sinon il est perdu en route. */
  const serveurApi = fs.readFileSync(path.join(ROOT, "api/server.js"), "utf8");
  const localApi = fs.readFileSync(path.join(ROOT, "core/LocalApi.js"), "utf8");
  const lus = new Set((serveurApi.match(/options\.on[A-Z]\w*/g) || [])
    .map((s) => s.slice("options.".length)));
  const perdus = [...lus].filter((n) =>
    !new RegExp("this\\." + n + "\\s*=").test(localApi)
    || !new RegExp(n + ":\\s*this\\." + n).test(localApi));
  ok(lus.has("onServeurRetrait") && perdus.length === 0,
     "LocalApi retransmet tous les rappels de l'API locale"
     + (perdus.length ? " (perdus : " + perdus.join(", ") + ")" : ""));
}

console.log("\n=== Le pseudo vient du launcher, pas d'une API devinee ===");
{
  /* Sur un ecran de menu, client.player est nul — or c'est par lui que le
     reste du projet obtient le pseudo. L'API de session du client
     l'exposerait, mais sa forme n'est pas confirmee pour la 1.8.9, et ce
     projet compile contre des declarations reconstituees : un bouchon ecrit
     pour une methode devinee ferait passer le build et lever un
     NoSuchMethodError en jeu. On relit donc le config.json du launcher. */
  const src = lire("EverGreenMultiplayerScreen.java");
  const mm  = fs.readFileSync(path.join(ROOT,
    "mods-source/src/main/java/fr/evergreen/mods/ModManager.java"), "utf8");

  ok(!/getSession\s*\(/.test(src),
     "l'ecran n'appelle aucune API de session non confirmee");
  ok(/ModManager\.pseudo\(\)/.test(src),
     "il lit le pseudo par ModManager");
  ok(/public static String pseudo\(\)/.test(mm),
     "que ModManager expose bien");
  ok(/root\.has\("account"\)/.test(mm),
     "et qu'il tire de la cle `account` du config.json du launcher");
}

console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
process.exitCode = fails ? 1 : 0;
