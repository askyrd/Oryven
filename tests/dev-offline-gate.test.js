"use strict";

/* La seule porte volontaire de contournement de licence du launcher.
 *
 * ------------------------------------------------------------------------
 * Ce qu'elle est, et pourquoi elle existe
 * ------------------------------------------------------------------------
 *
 * Le mode hors-ligne ne verifie aucune licence — c'est sa raison d'etre. Il
 * est donc reserve aux comptes ayant prouve une licence `admin` par une
 * connexion Microsoft, PENDANT la session en cours (`adminVerifie`, un
 * drapeau en memoire, jamais dans un fichier).
 *
 * Ce controle a un angle mort : qui developpe le launcher lui-meme n'a pas
 * forcement d'identifiants Azure, et se retrouve incapable de lancer le jeu
 * dans AUCUN mode. La porte `EVERGREEN_DEV_OFFLINE=1` existe pour ce cas.
 *
 * ------------------------------------------------------------------------
 * Pourquoi elle merite un test a elle seule
 * ------------------------------------------------------------------------
 *
 * Parce que c'est, par construction, un contournement de licence ecrit
 * volontairement dans le code — et qu'il ne tient qu'a une condition :
 * `!app.isPackaged`. Dans le .exe remis aux joueurs, isPackaged vaut true et
 * la branche est morte.
 *
 * Retirer cette condition, ou la remplacer par une variable seule, ouvrirait
 * le mode hors-ligne a tous les joueurs — sans qu'aucun test existant ne
 * bronche, sans que rien ne change a l'ecran, et sans qu'on s'en apercoive
 * autrement qu'en constatant que la licence ne sert plus a rien.
 *
 * Ce fichier n'execute pas main.js (il demarre Electron a l'import) : il lit
 * la source, comme tests/api-endpoint.test.js et tests/cfg-validation.test.js
 * le font pour les regles de cfg-set.
 */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const src = fs.readFileSync(path.join(ROOT, "main.js"), "utf8");

console.log("\n=== La porte est fermee dans le launcher empaquete ===");
{
  const decl = src.slice(src.indexOf("const devHorsLigne"),
                         src.indexOf("const devHorsLigne") + 260);

  ok(decl.length > 20, "la porte est declaree dans main.js");

  /* Les deux verrous, cumulatifs. Le premier est celui qui compte : il rend
     la branche morte dans le binaire distribue. */
  ok(/!app\.isPackaged/.test(decl),
     "elle exige de tourner depuis les sources (!app.isPackaged)");
  ok(/EVERGREEN_DEV_OFFLINE/.test(decl),
     "et une variable d'environnement explicite");
  ok(/&&/.test(decl),
     "les deux conditions sont cumulatives (ET), jamais alternatives");

  /* La regression exacte a eviter : que le ET devienne un OU, ce qui
     suffirait a ouvrir le mode hors-ligne a tout le monde. */
  ok(!/\|\|/.test(decl),
     "aucun OU dans la condition — un seul verrou suffirait a tout ouvrir");

  /* `const`, pas `let` : une valeur figee au demarrage ne peut pas etre
     rebasculee en cours de session par un autre chemin du code. */
  ok(/^const devHorsLigne/m.test(src),
     "la valeur est figee au demarrage (const), pas modifiable ensuite");
}

console.log("\n=== Elle ne relache que le mode hors-ligne ===");
{
  /* Le controle du mode hors-ligne, tel qu'il est reellement ecrit. */
  /* Depuis la Banque (09/12/2026), une Licence Oryven+ active, lue au
     serveur pendant la session, ouvre aussi le hors-ligne : la regle vit
     dans droitHorsLigne (core/Banque.js, testee par banque-launcher). */
  const garde = src.match(/if \(!droitHorsLigne\(\{ admin: adminVerifie, dev: devHorsLigne, plusJusqua \}\)\)/);
  ok(garde !== null,
     "le mode hors-ligne exige adminVerifie, la porte de developpement OU Oryven+");

  /* Et surtout : elle ne doit toucher a RIEN d'autre. Le mode Microsoft
     verifie la licence aupres du relais a chaque lancement ; si la porte
     s'y invitait, elle contournerait le controle pour de vrai. */
  const occurrences = (src.match(/devHorsLigne/g) || []).length;
  ok(occurrences === 3,
     "elle n'apparait qu'a trois endroits (declaration, avertissement, garde) : "
     + occurrences);

  const avantVerif = src.slice(0, src.indexOf("const lic = await auth.checkLicense"));

  /* L'ancre existe. Si elle etait renommee, `indexOf` rendrait -1 et la
     tranche serait VIDE : l'assertion d'absence qui suit passerait en
     declarant qu'aucun court-circuit ne precede la verification de licence,
     sans avoir lu une ligne. C'est le garde le plus important de ce fichier,
     et c'est celui qui se taisait le plus facilement. */
  ok(avantVerif.length > 0,
     "la zone qui precede la verification de licence est delimitee");

  ok(!/devHorsLigne[\s\S]{0,200}checkLicense/.test(avantVerif),
     "elle ne court-circuite pas la verification de licence Microsoft");
}

console.log("\n=== Le mode Microsoft reste verifie sans condition ===");
{
  /* Ce que la porte ne doit jamais affaiblir : en mode `msa`, la licence est
     demandee au relais a CHAQUE lancement, et un refus arrete le lancement. */
  /* On verifie que la licence EST demandee, pas avec quel nom de variable.
     L'assertion citait `sess.accessToken` ; le jeton presente au relais est
     devenu `jetonRelais()` le 13/09/2026, quand Mojang a ferme sa porte aux
     Workers Cloudflare et qu'il a fallu passer par la preuve de certificat.
     Le controle etait intact, le test rouge : il figeait une ecriture, pas
     une garantie. */
  ok(/const lic = await auth\.checkLicense\(/.test(src),
     "la licence est verifiee aupres du relais au lancement");
  ok(/if \(!lic\.licensed\)/.test(src),
     "un refus de licence arrete le lancement");

  /* adminVerifie se GAGNE par cette verification, il ne se pose pas
     autrement — sinon le mode hors-ligne s'ouvrirait par un autre chemin.

     Ce test COMPTAIT les affectations, et exigeait exactement trois. Il
     refusait donc aussi celles qui REFERMENT la porte : ajouter une remise
     a faux le faisait echouer, alors que c'est precisement ce qui manquait.
     Un test doit surveiller ce qui ouvre, pas le nombre de lignes. */
  const ouvrantes = src.match(/adminVerifie\s*=(?!\s*false\s*;)/g) || [];
  ok(ouvrantes.length === 2,
     "deux seuls endroits peuvent OUVRIR le droit, et tous deux lisent le "
     + "verdict du relais : " + ouvrantes.length);
  ok(!/adminVerifie\s*=\s*true\s*;/.test(src),
     "il n'est jamais pose a `true` en dur : il se deduit du verdict du relais");

  /* Et il doit se refermer.
   *
   * Il ne se refermait pas. Une fois gagne, le drapeau valait pour toute la
   * duree du processus : se connecter une fois avec le compte
   * administrateur, se DECONNECTER, basculer en hors-ligne avec le pseudo
   * de son choix, et jouer. Le drapeau parlait encore au nom d'un compte
   * auquel le launcher n'avait plus acces. */
  const logout = src.slice(src.indexOf('ipcMain.handle("auth-logout"'));
  ok(/adminVerifie = false;/.test(logout.slice(0, 2500)),
     "la deconnexion le remet a faux — il ne survit pas au compte qui l'a prouve");
}

console.log("\n=== Rien de tout cela n'atteint le disque ===");
{
  /* Un drapeau ecrit dans config.json se modifierait a la main, ce qui
     rendrait le controle purement decoratif. */
  ok(!/cfg\.adminVerifie|adminVerifie.*writeCfg|"adminVerifie"/.test(src),
     "adminVerifie ne va jamais dans config.json");

  const cles = src.slice(src.indexOf("const ALLOWED_KEYS"),
                         src.indexOf("function publicCfg()"));
  ok(cles.length > 0, "la liste ALLOWED_KEYS est bien delimitee");

  ok(!/adminVerifie|devHorsLigne|offlineOk/.test(cles),
     "l'interface ne peut poser aucun de ces drapeaux par cfg-set");
}

console.log("\n--- Erreurs ---");
console.log(fails === 0 ? "  aucune" : "  " + fails);
if (fails > 0) process.exit(1);
