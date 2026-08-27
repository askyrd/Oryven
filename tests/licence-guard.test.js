"use strict";

/* Durcissements du controle d'acces cote serveur.
 *
 * Le rendu et l'execution Bukkit ne sont pas rejouables ici — il n'y a ni
 * serveur Minecraft ni JVM dans cette suite. Ce fichier verifie donc ce qui
 * l'est : que les deux garde-fous existent, qu'ils sont poses au bon
 * endroit, et surtout qu'ils ne peuvent pas etre satisfaits par accident.
 *
 * Les deux portent sur le meme angle mort : un controle qui a l'air actif
 * mais ne protege rien.
 *
 *  - online-mode: false rend l'UUID derivable du pseudo. Se connecter sous
 *    le nom d'un joueur licencie suffit alors a heriter de son acces. C'est
 *    le contournement le plus simple qui existe, et il ne demande aucune
 *    modification de quoi que ce soit.
 *  - Le controle a l'entree ne dit rien de la suite : sans revue
 *    periodique, bannir un joueur en pleine partie ne produit rien tant
 *    qu'il ne se deconnecte pas — ce qu'il n'a aucune raison de faire. */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const PLUGIN = ROOT + "/plugin/src/main/java/fr/evergreen/plugin";
const lire = (f) => fs.readFileSync(path.join(PLUGIN, f), "utf8");

/* Commentaires retires avant tout examen de structure : ces fichiers sont
   abondamment commentes, et « online-mode » y figure en prose autant qu'en
   code. Chercher sans retirer validerait la documentation, pas le code. */
const sansCommentaires = (s) =>
  s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

const pluginSrc = sansCommentaires(lire("EverGreenPlugin.java"));
const gardeSrc = sansCommentaires(lire("LicenceGuard.java"));

console.log("\n=== online-mode : le controle refuse de tourner a vide ===");
{
  ok(/getOnlineMode\(\)/.test(pluginSrc),
     "le plugin consulte reellement online-mode");

  /* La forme compte : il faut une NEGATION qui empeche l'activation, pas
     une simple lecture qu'on journalise. */
  ok(/if\s*\(\s*!\s*getServer\(\)\.getOnlineMode\(\)\s*\)/.test(pluginSrc),
     "c'est une condition de refus, pas une lecture decorative");

  /* Le test qui a le plus de valeur : la branche online-mode doit precer
     l'enregistrement du garde, sinon le controle s'activerait quand meme. */
  const posGarde = pluginSrc.indexOf("new LicenceGuard(");
  const posOnline = pluginSrc.indexOf("getOnlineMode()");
  ok(posOnline >= 0 && posGarde >= 0 && posOnline < posGarde,
     "le controle d'online-mode precede la construction du garde");

  /* Et il doit etre dans la meme chaine de decision : un else-if, donc,
     pas deux blocs independants ou le second s'executerait malgre tout. */
  ok(/getOnlineMode\(\)\s*\)\s*\{[\s\S]*?\}\s*else\s+if/.test(pluginSrc),
     "chaine else-if : l'activation est bien exclue par ce refus");

  const brut = lire("EverGreenPlugin.java");
  ok(/severe\(/.test(brut.slice(brut.indexOf("getOnlineMode"))),
     "l'anomalie est signalee au niveau severe, pas en simple info");
}

console.log("\n=== Revue periodique : le ban prend effet sans deconnexion ===");
{
  ok(/revoirConnectes/.test(pluginSrc), "une revue des connectes existe");
  ok(/runTaskTimerAsynchronously\([\s\S]{0,80}revoirConnectes/.test(pluginSrc),
     "elle est planifiee, et hors du fil principal");
  ok(/kickPlayer\(/.test(pluginSrc), "elle expulse effectivement");

  /* Toucher a un joueur depuis un fil secondaire est precisement ce qui
     corrompt l'etat du serveur. L'expulsion doit revenir au fil principal. */
  ok(/runTask\(this,/.test(pluginSrc),
     "l'expulsion repasse par le fil principal");

  ok(/getOnlinePlayers\(\)/.test(pluginSrc), "elle parcourt les joueurs connectes");
}

console.log("\n=== La revue ignore le cache — sinon elle ne verrait rien ===");
{
  ok(/public Verdict revoir\(/.test(gardeSrc), "LicenceGuard expose revoir()");

  /* LE point du fichier. Si revoir() consultait le cache, il resservirait
     le verdict qui a laisse le joueur entrer, et un bannissement prononce
     entre-temps resterait sans effet jusqu'a expiration. */
  const corps = gardeSrc.slice(gardeSrc.indexOf("public Verdict revoir("));
  const fin = corps.indexOf("\n    }");
  const corpsRevoir = fin > 0 ? corps.slice(0, fin) : corps;

  ok(!/cache\.get\(/.test(corpsRevoir),
     "revoir() ne LIT jamais le cache");
  ok(/interroger\(/.test(corpsRevoir),
     "elle interroge le relais pour de bon");
  ok(/cache\.put\(/.test(corpsRevoir),
     "et rafraichit le cache au passage");

  /* Une panne ne doit pas devenir une vague d'expulsions de joueurs en
     regle : null signifie « je ne sais pas », distinct d'un refus. */
  ok(/return null;/.test(corpsRevoir),
     "une panne renvoie null (« je ne sais pas »), pas un refus");

  const revue = pluginSrc.slice(pluginSrc.indexOf("revoirConnectes"));
  ok(/v == null \|\| v\.autorise\)\s*continue;/.test(revue),
     "l'appelant ne fait rien d'un null : aucune expulsion sur panne");
}

console.log("\n=== Le controle d'entree reste, lui, en place ===");
{
  ok(/AsyncPlayerPreLoginEvent/.test(gardeSrc),
     "toujours accroche avant l'entree dans le monde");
  ok(/EventPriority\.HIGHEST/.test(gardeSrc),
     "priorite HIGHEST : n'ecrase pas la decision d'un autre plugin");
  ok(/getLoginResult\(\) != AsyncPlayerPreLoginEvent\.Result\.ALLOWED/.test(gardeSrc),
     "un refus deja prononce ailleurs est respecte");
}

console.log("\n=== Desactive par defaut, et le dit ===");
{
  const cfg = fs.readFileSync(ROOT + "/plugin/src/main/resources/config.yml", "utf8");
  ok(/enabled:\s*false/.test(cfg),
     "licence.enabled est faux par defaut (ne ferme pas un serveur sans prevenir)");
  ok(/online-mode/i.test(cfg),
     "config.yml avertit sur online-mode");
  ok(/strict:\s*true/.test(cfg), "strict par defaut");

  ok(/DESACTIVE \(licence\.enabled/.test(pluginSrc),
     "un controle desactive le dit au journal, il ne se tait pas");
}

console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
process.exitCode = fails ? 1 : 0;
