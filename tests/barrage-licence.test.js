"use strict";

/* Une panne de NOTRE service ne doit pas enfermer le joueur dehors.
 *
 * Le barrage de licence (#licGate) est un calque plein ecran — `position:
 * fixed; inset: 0`, fond opaque a 95 % — qui ne se referme que sur une
 * verification reussie. Il n'offrait que deux boutons : Quitter et
 * Reverifier.
 *
 * Or son message de panne promet depuis toujours « tu peux reessayer, ou
 * jouer hors-ligne en attendant ». Cette porte n'existait pas : il etait
 * impossible d'atteindre le reste du launcher, donc impossible de choisir
 * le hors-ligne conseille. Le 13/09/2026, un blocage de Mojang cote relais
 * a laisse le joueur devant cet ecran sans aucune action utile — la seule
 * reponse honnete a sa question « donc je peux rien faire ? » etait non.
 *
 * La distinction que ce fichier protege, et qu'une refonte ecraserait sans
 * s'en apercevoir :
 *
 *   REFUS de licence        -> aucune sortie. On sait que le joueur n'a pas
 *                              le droit ; un bouton serait le contournement
 *                              en un clic, deja retire une fois pour cette
 *                              raison exacte.
 *   PANNE de verification   -> une sortie. On ne sait RIEN du joueur, et
 *                              l'obstacle vient de chez nous.
 *
 * Et ce que la sortie n'est PAS : un droit. Elle referme un calque. Le
 * controle reel vit dans game-launch, qui exige toujours un compte
 * administrateur pour le hors-ligne — c'est ce qui rend le bouton sur.
 */

const fs = require("fs");
const path = require("path");
const { codeSeul, sansCommentaires } = require("./helpers/code-seul");

const ROOT = path.resolve(__dirname, "..");
const APP  = fs.readFileSync(path.join(ROOT, "renderer/app.js"), "utf8");
const HTML = fs.readFileSync(path.join(ROOT, "renderer/index.html"), "utf8");
const MAIN = fs.readFileSync(path.join(ROOT, "main.js"), "utf8");

/* Le bouton se designe par son identifiant, qui est un LITTERAL DE CHAINE :
   $("licGateContinuer"). codeSeul() efface les chaines, donc il ferait
   echouer ces assertions sur du code correct. sansCommentaires() garde les
   chaines et coupe la prose — sans quoi un commentaire qui nomme le bouton
   suffirait a satisfaire le test, piege classique de ce depot.

   codeSeul() reste employe la ou l'assertion porte vraiment sur la
   structure, sans identifiant a citer. */
const APP_CODE  = sansCommentaires(APP);
const MAIN_CODE = sansCommentaires(MAIN);
const MAIN_STRUCT = codeSeul(MAIN);

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

console.log("\n=== La sortie existe, et elle est branchee ===");
{
  ok(/id="licGateContinuer"/.test(HTML),
     "le bouton figure dans le balisage");
  ok(/id="licGateContinuer"[^>]*\bhidden\b/.test(HTML),
     "masque par defaut : un barrage s'ouvre ferme");
  ok(/licGateContinuer[\s\S]{0,120}addEventListener/.test(APP_CODE),
     "un ecouteur lui est attache");
  ok(/licGateContinuer[\s\S]{0,200}closeLicGate\(\)/.test(APP_CODE),
     "et il referme le calque");
}

console.log("\n=== Visible sur une panne, cachee sur un refus ===");
{
  /* On decoupe checkLicenceGate sur son `else` : la premiere moitie traite
     la panne, la seconde le refus. Tester les deux ensemble laisserait
     passer un `hidden = false` pose au mauvais endroit — precisement la
     faute qui rouvrirait le contournement. */
  const debut = APP_CODE.indexOf("async function checkLicenceGate");
  ok(debut !== -1, "checkLicenceGate est reperable dans le source");

  const corps = APP_CODE.slice(debut, debut + 2600);
  const coupure = corps.indexOf("gate.classList.remove");
  ok(coupure !== -1, "les deux branches sont distinguables");

  const branchePanne = corps.slice(0, coupure);
  const brancheRefus = corps.slice(coupure);

  ok(/licGateContinuer[^;]*hidden\s*=\s*false/.test(branchePanne),
     "branche PANNE : la sortie est offerte");
  ok(!/licGateContinuer[^;]*hidden\s*=\s*true/.test(branchePanne),
     "branche PANNE : et pas retiree dans la foulee");

  ok(/licGateContinuer[^;]*hidden\s*=\s*true/.test(brancheRefus),
     "branche REFUS : la sortie est retiree");
  ok(!/licGateContinuer[^;]*hidden\s*=\s*false/.test(brancheRefus),
     "branche REFUS : jamais offerte — ce serait le contournement en un clic");
}

console.log("\n=== La sortie n'accorde aucun droit ===");
{
  /* Le point qui rend le bouton acceptable. S'il venait a donner le droit
     de jouer, tout le raisonnement ci-dessus tomberait. */
  /* Depuis le 10/12/2026 la regle est droitHorsLigne (admin ou dev
     seulement ; Oryven+ n'ouvre plus le hors-ligne), testee par
     banque-launcher. */
  ok(/!droitHorsLigne\(\{\s*admin:\s*adminVerifie,\s*dev:\s*devHorsLigne\s*\}\)/.test(MAIN_STRUCT),
     "game-launch garde son controle du hors-ligne");
  ok(!/licGateContinuer/.test(MAIN_CODE),
     "le processus principal ne connait meme pas ce bouton");

  const lancement = MAIN_CODE.indexOf("async function lancerPartie");
  ok(lancement !== -1, "lancerPartie est reperable");
  const corpsLancement = MAIN_CODE.slice(lancement, lancement + 4200);
  ok(/checkLicense/.test(corpsLancement),
     "et il verifie toujours la licence avant de lancer");
}

console.log("\n=== Le message ne promet que ce que l'ecran offre ===");
{
  /* Assertion sur un CONTENU LITTERAL : source brute, codeSeul() ayant
     remplace les chaines par "". */
  const promesse = /Tu peux reessayer, ou ([^"]*)/.exec(APP);
  ok(promesse !== null, "le message de panne est trouvable");
  if (promesse) {
    ok(/continuer/i.test(promesse[1]),
       "il nomme la sortie qui existe : « continuer »");
  }
}

console.log(fails ? "\n" + fails + " test(s) en echec" : "\nTous les tests passent");
process.exit(fails ? 1 : 0);
