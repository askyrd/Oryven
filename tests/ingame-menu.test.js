/* Ecran-titre EverGreen en remplacement du menu Minecraft.

   Le rendu ne peut pas etre verifie ici — il n'y a ni Minecraft ni fenetre.
   Ces tests portent sur ce qui l'est : l'absence de mixin, la surete du
   mecanisme de bascule, le cablage des boutons vers les vrais ecrans du
   jeu, et la coherence de palette avec le launcher. */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");

const SRC = ROOT + "/mods-source/src/main/java/fr/evergreen/mods";
const read = (p) => fs.readFileSync(path.join(SRC, p), "utf8");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const screen = read("screen/EverGreenScreen.java");
const swapper = read("screen/TitleScreenSwapper.java");
const draw = read("screen/Draw.java");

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

  const mixinJson = JSON.parse(
    fs.readFileSync(ROOT + "/mods-source/src/main/resources/evergreen.mixins.json", "utf8"));
  const declared = [...(mixinJson.mixins || []), ...(mixinJson.client || [])];
  ok(!declared.some((m) => /Title|Screen/i.test(m) && m !== "PlayerListHudMixin"),
     "aucun mixin d'ecran declare : " + declared.join(", "));

  ok(swapper.includes("ClientTickEvents"),
     "la bascule passe par un evenement officiel de l'API Fabric");
  ok(swapper.includes("client.setScreen"),
     "l'ecran est remplace par setScreen, pas par injection");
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

  /* Cette methode tourne vingt fois par seconde : journaliser a chaque
     echec remplirait le fichier en quelques secondes.
     
     On decoupe a partir de la DEFINITION de onTick, pas de sa premiere
     occurrence — celle-ci est la reference de methode passee a register(),
     et decouper la comptait aussi les journaux de l'enregistrement. */
  const tickStart = swapper.indexOf("private static void onTick");
  const tickBody = tickStart >= 0 ? swapper.slice(tickStart) : "";
  const logsInTick = (tickBody.match(/LOGGER\.\w+\(/g) || []).length;
  ok(logsInTick <= 1,
     "au plus un journal dans la boucle de battement : " + logsInTick);
  ok(/failures == MAX_FAILURES/.test(tickBody),
     "ce journal n'est emis qu'une fois, au dernier echec");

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
  ok(screen.includes("OptionsScreen"), "Options ouvre les reglages du jeu");
  ok(screen.includes("scheduleStop"), "Quitter ferme le jeu proprement");

  // Les entrees propres au launcher n'ont pas d'ecran en jeu : elles
  // doivent le dire plutot que d'ouvrir un ecran vide.
  ok(/showNotice/.test(screen), "les entrees sans equivalent affichent une indication");
  ok(/launcher/i.test(screen), "l'indication renvoie explicitement au launcher");
}

console.log("\n=== Comportement d'ecran ===");
{
  ok(/shouldPause[\s\S]{0,80}return false/.test(screen),
     "ne met pas le jeu en pause : il n'y a aucune partie en cours");
  ok(/shouldCloseOnEsc[\s\S]{0,80}return false/.test(screen),
     "Echap ne ferme pas : il n'y a aucun ecran en dessous");

  // Une zone calculee une seule fois deviendrait fausse au
  // redimensionnement de la fenetre.
  ok(/hotspots\.clear\(\)/.test(screen.slice(screen.indexOf("public void render"))),
     "les zones cliquables sont reconstruites a chaque rendu");

  ok(/for \(int i = hotspots\.size\(\) - 1/.test(screen),
     "les clics sont testes du dessus vers le dessous");

  const clickBody = screen.slice(screen.indexOf("mouseClicked"));
  ok(/catch \(Exception/.test(clickBody),
     "un bouton fautif ne fige pas le menu");
}

console.log("\n=== Palette identique au launcher ===");
{
  /* Les deux surfaces doivent se lire comme un seul produit. Elles vivent
     dans des langages differents : rien ne garantit l'accord sans le
     verifier. */
  const css = fs.readFileSync(ROOT + "/renderer/style.css", "utf8");

  for (const name of ["bark", "needle", "rule", "lichen", "ember", "frost", "mute"]) {
    const cssM = css.match(new RegExp("--" + name + ":\\s*(#[0-9A-Fa-f]{6})"));
    const javaM = draw.match(new RegExp(name.toUpperCase() + "\\s*=\\s*0xFF([0-9A-Fa-f]{6})"));

    if (!cssM || !javaM) { ok(false, `jeton '${name}' introuvable d'un cote`); continue; }
    ok(cssM[1].toUpperCase() === "#" + javaM[1].toUpperCase(),
       `--${name} identique : ${cssM[1].toUpperCase()}`);
  }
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
}

console.log("\n=== Solde transmis par le launcher ===");
{
  const state = read("CosmeticState.java");
  ok(/coins\(\)/.test(state), "CosmeticState expose le solde");
  ok(/"coins"/.test(state), "il est lu depuis le fichier du launcher");
  ok(/CosmeticState\.coins\(\)/.test(screen), "l'ecran l'affiche");

  const installer = fs.readFileSync(ROOT + "/core/CosmeticInstaller.js", "utf8");
  ok(/coins: this\.currency/.test(installer), "le launcher l'ecrit effectivement");

  // Point d'honnetete : le menu affiche le solde mais ne permet aucun achat.
  ok(/indicatif/i.test(installer) || /indicatif/i.test(state),
     "le caractere indicatif du solde est documente");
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

  const uiM = app.match(/ALWAYS_ON = new Set\(\[([\s\S]*?)\]\)/);
  const javaM = mm.match(/ALWAYS_ON = java\.util\.Set\.of\(([\s\S]*?)\);/);

  ok(uiM !== null, "liste ALWAYS_ON trouvee dans l'interface");
  ok(javaM !== null, "liste ALWAYS_ON trouvee dans le Java");

  if (uiM && javaM) {
    const uiIds = [...uiM[1].matchAll(/"([a-z]+)"/g)].map((x) => x[1]).sort();
    const javaIds = [...javaM[1].matchAll(/"([a-z]+)"/g)].map((x) => x[1]).sort();

    ok(uiIds.length === javaIds.length,
       `meme nombre : ${uiIds.length} / ${javaIds.length}`);
    ok(JSON.stringify(uiIds) === JSON.stringify(javaIds),
       "memes identifiants : " + uiIds.join(", "));

    // Chaque mod permanent doit exister au catalogue, sinon il ne
    // s'afficherait nulle part.
    const catalogue = new Set([...app.matchAll(/\{ id: "([a-z]+)"/g)].map((x) => x[1]));
    const orphans = uiIds.filter((id) => !catalogue.has(id));
    ok(orphans.length === 0,
       "tous presents au catalogue" + (orphans.length ? " — " + orphans.join(", ") : ""));
  }

  // Le Java doit court-circuiter la configuration, pas seulement declarer
  // la liste.
  ok(/if \(ALWAYS_ON\.contains\(modId\)\) return true;/.test(mm),
     "isModEnabled renvoie vrai sans consulter la configuration");

  // L'interface doit desactiver le clic, pas seulement changer le style.
  ok(/card\.disabled = true/.test(app),
     "les cartes permanentes ne sont pas cliquables");
}

console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
process.exitCode = fails ? 1 : 0;
