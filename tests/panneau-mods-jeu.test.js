"use strict";

/* Le panneau de mods en jeu, et le rendu des cosmetiques.
 *
 * Ces deux-la vivent en Java, dans un jeu qu'aucun test ne peut lancer ici.
 * Ce fichier ne pretend donc pas les executer : il verifie les proprietes
 * qu'on peut lire dans le source, et ce sont justement celles qui se
 * perdent — un bouton qui agit hors de ce qu'on voit, une animation qui ne
 * regarde que l'horloge, une garde retiree « pour simplifier ».
 */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const SRC = path.join(ROOT, "mods-source/src/main/java/fr/evergreen/mods");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const lire = (p) => fs.readFileSync(path.join(SRC, p), "utf8");
const sansCom = (s) => s.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/^\s*\/\/.*$/gm, " ");

const ecran = lire("screen/EverGreenModsScreen.java");
const ecranC = sansCom(ecran);

console.log("\n=== La recherche filtre la liste, pas seulement l'affichage ===");
{
  /* Le piege : filtrer au dessin mais garder la liste complete pour le
     defilement et les zones cliquables. On cliquerait alors sur une ligne
     et un AUTRE mod basculerait. */
  ok(/private java\.util\.List<String> filtres\(\)/.test(ecranC),
     "filtres() existe");
  ok(/final List<String> ids = filtres\(\);/.test(ecranC),
     "et c'est elle que la liste dessine, pas modsConnus() directement");
  ok(!/final List<String> ids = ModManager\.modsConnus\(\);/.test(ecranC),
     "la liste complete n'est plus dessinee telle quelle");
}

console.log("\n=== La recherche cherche le nom ET l'identifiant ===");
{
  /* Le joueur lit « Etiquettes » a l'ecran mais peut avoir retenu
     « nametag » du launcher. Exiger qu'il devine lequel des deux compte
     serait une devinette. */
  const bloc = ecranC.slice(ecranC.indexOf("private java.util.List<String> filtres()"),
                            ecranC.indexOf("private int[] compte()"));
  ok(/nomMod\(id\)/.test(bloc), "le nom affiche est interroge");
  ok(/plat\(id\)/.test(bloc), "l'identifiant aussi");
  ok(/plat\(/.test(bloc), "et la comparaison passe par la normalisation");
}

console.log("\n=== Accents et casse ne comptent pas ===");
{
  ok(/private static String plat\(String s\)/.test(ecranC), "plat() normalise");
  const bloc = ecran.slice(ecran.indexOf("private static String plat"),
                           ecran.indexOf("private java.util.List<String> filtres"));
  ok(/toLowerCase/.test(bloc), "la casse est ecrasee");
  ok(/u00e9/.test(bloc) && /u00e8/.test(bloc),
     "et les accents sont replies (e accent aigu et grave au moins)");
}

console.log("\n=== Echap efface la recherche AVANT de quitter ===");
{
  /* Sortir alors qu'un filtre masque quarante mods obligerait a rouvrir
     l'ecran pour comprendre pourquoi la liste paraissait vide. */
  const bloc = ecranC.slice(ecranC.indexOf("protected void keyPressed"),
                            ecranC.indexOf("private static String plat"));
  const i1 = bloc.indexOf("recherche = \"\"");
  const i2 = bloc.indexOf("setScreen(parent)");
  ok(i1 >= 0 && i2 >= 0 && i1 < i2,
     "l'effacement est teste avant la sortie");
  ok(/touche == 14/.test(bloc), "le retour arriere efface un caractere");
}

console.log("\n=== Une recherche sans resultat se DIT ===");
{
  /* Une liste vide, sans un mot, laisse croire que les mods ont disparu. */
  const bloc = ecranC.slice(ecranC.indexOf("private void drawListe"),
                            ecranC.indexOf("private void drawLigne"));
  ok(/ids\.isEmpty\(\)/.test(bloc), "le cas vide est traite");
  ok(/Aucun mod ne correspond/.test(ecran), "et un message le dit");
}

console.log("\n=== La bascule groupee ne touche QUE ce qui est visible ===");
{
  /* Le point le plus important de cet ecran. « Tout eteindre » sur une
     recherche visible eteindrait quarante mods qu'on ne voit pas, et il
     faudrait les rallumer un par un pour comprendre ce qui a disparu. */
  const bloc = ecranC.slice(ecranC.indexOf("private void basculerVisibles"));
  ok(/java\.util\.List<String> liste = filtres\(\);/.test(bloc),
     "basculerVisibles part du resultat FILTRE");
  ok(!/modsConnus\(\)/.test(bloc.slice(0, 600)),
     "et jamais de la liste complete");
  ok(/ModManager\.reglable\(id\)/.test(bloc),
     "les mods non reglables sont laisses tranquilles");
  ok(/\(VU\)/.test(ecran),
     "et le libelle du bouton previent quand un filtre est en place");
}

console.log("\n=== Le compte affiche est calcule, jamais ecrit en dur ===");
{
  ok(/private int\[\] compte\(\)/.test(ecranC), "compte() existe");
  const bloc = ecranC.slice(ecranC.indexOf("private void drawEntete"),
                            ecranC.indexOf("private int listeY"));
  ok(/for \(String id : ModManager\.modsConnus\(\)\)/.test(bloc),
     "l'entete parcourt la liste reelle");
}

console.log("\n=== La barre de recherche dit qu'elle ecoute ===");
{
  /* Elle n'a pas de champ a cliquer : toute frappe y va. Il faut donc
     qu'elle le montre, sinon la premiere lettre semble se perdre. */
  const bloc = ecranC.slice(ecranC.indexOf("private void drawEntete"),
                            ecranC.indexOf("private int listeY"));
  ok(/Tape pour chercher/.test(ecran), "un texte d'invite au repos");
  ok(/System\.currentTimeMillis\(\) \/ 500/.test(bloc),
     "et un curseur clignotant des qu'on a tape");
}

/* ------------------------------------------------------------------ */

const ailes = lire("WingsRenderer.java");
const ailesC = sansCom(ailes);

console.log("\n=== Les ailes reagissent au JOUEUR, pas qu'a l'horloge ===");
{
  /* Une paire d'ailes qui bat au meme rythme, assis ou en pleine chute, se
     lit comme une image collee dans le dos. */
  ok(/entity\.velocityX/.test(ailesC) && /entity\.velocityZ/.test(ailesC),
     "la vitesse horizontale est lue");
  ok(/entity\.onGround/.test(ailesC), "et le fait d'avoir quitte le sol");
  ok(/float effort/.test(ailesC), "les deux se resument en un effort");
  ok(/cadence = 0\.06f \+ [\d.]+f \* effort/.test(ailesC),
     "la cadence suit l'effort");
  ok(/ampleur\s*=.*effort/.test(ailesC), "l'amplitude aussi");
}

console.log("\n=== Le battement n'est pas un metronome ===");
{
  const bloc = ailesC.slice(ailesC.indexOf("float onde"), ailesC.indexOf("float ouverture"));
  ok(/Math\.sin\(phase\)/.test(bloc) && /Math\.sin\(phase \* 3\.0\)/.test(bloc),
     "une seconde harmonique casse la regularite");
}

console.log("\n=== Les ailes ont du volume, pas seulement un balayage ===");
{
  ok(/float releve/.test(ailesC), "un releve est calcule");
  const bloc = ailesC.slice(ailesC.indexOf("aileDroite.render") - 400,
                            ailesC.indexOf("aileGauche.render"));
  const iY = bloc.indexOf("0.0f, 1.0f, 0.0f");
  const iX = bloc.indexOf("1.0f, 0.0f, 0.0f");
  ok(iY >= 0 && iX >= 0 && iY < iX,
     "et il s'applique APRES l'ouverture, dans le repere de l'aile ecartee");
}

console.log("\n=== La lecture de l'entite reste defensive ===");
{
  /* Ce code tourne a soixante images par seconde sur chaque joueur visible.
     Une entite en cours de disparition peut rendre n'importe quoi. */
  const bloc = ailesC.slice(ailesC.indexOf("float vitesse"), ailesC.indexOf("float effort"));
  ok(/try \{/.test(bloc) && /catch \(Throwable/.test(bloc),
     "la lecture des champs est protegee");
  ok(/v == v/.test(bloc), "et un NaN est ecarte plutot que propage dans la matrice");
}

/* ------------------------------------------------------------------ */

const chapeau = sansCom(lire("HatRenderer.java"));

console.log("\n=== Le chapeau suit la tete quand on s'accroupit ===");
{
  /* Il etait dessine depuis l'origine de l'entite : accroupi, il restait
     fige la ou la tete serait DEBOUT — un chapeau flottant au-dessus du
     crane pendant tout un combat accroupi. */
  ok(/isSneaking\(\)/.test(chapeau), "l'accroupissement est lu");
  const i1 = chapeau.indexOf("translate(0.0f, 0.2f, 0.0f)");
  const i2 = chapeau.indexOf("rotate(headYaw");
  ok(i1 >= 0, "le decalage du jeu est applique");
  ok(i1 >= 0 && i2 >= 0 && i1 < i2,
     "avant les rotations de tete, comme le jeu le fait pour ses couches");
  ok(/catch \(Throwable/.test(chapeau.slice(chapeau.indexOf("isSneaking") - 200,
                                            chapeau.indexOf("isSneaking") + 200)),
     "et la lecture reste defensive");
}

console.log("\n=== Les trois rendus survivent a une API absente ===");
{
  /* Ils tournent a chaque image du joueur : une exception qui remonterait
     interromprait l'affichage du personnage entier. */
  for (const [nom, src] of [["WingsRenderer", ailesC], ["HatRenderer", chapeau]]) {
    ok(/catch \(Throwable/.test(src), nom + " attrape Throwable, pas seulement Exception");
  }
}

console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
process.exitCode = fails ? 1 : 0;
