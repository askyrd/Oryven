const path = require("path");
const ROOT = path.resolve(__dirname, "..");
/* Verifie que le menu en jeu et le launcher partagent la meme palette.
   Les deux vivent dans des langages differents (CSS et Java) et des projets
   separes : rien n'empeche l'un de deriver de l'autre au fil des retouches.
   Ce test attrape la divergence, seul aspect du menu en jeu qui soit
   verifiable sans lancer Minecraft. */

const fs = require("fs");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const css = fs.readFileSync(ROOT + "/renderer/style.css", "utf8");
const java = fs.readFileSync(
  ROOT + "/mods-source/src/main/java/fr/evergreen/mods/EverGreenTitleScreen.java",
  "utf8");

console.log("\n=== Palette partagee launcher / menu en jeu ===");

const NAMES = ["bark", "needle", "lichen", "ember", "frost", "mute", "rule"];

for (const name of NAMES) {
  const cssMatch = css.match(new RegExp("--" + name + ":\\s*(#[0-9A-Fa-f]{6})"));
  const javaMatch = java.match(
    new RegExp(name.toUpperCase() + "\\s*=\\s*0xFF([0-9A-Fa-f]{6})"));

  if (!cssMatch) { ok(false, `--${name} introuvable dans style.css`); continue; }
  if (!javaMatch) { ok(false, `${name.toUpperCase()} introuvable dans EverGreenTitleScreen`); continue; }

  const a = cssMatch[1].toUpperCase();
  const b = "#" + javaMatch[1].toUpperCase();
  ok(a === b, `--${name} : ${a} des deux cotes`);
}

console.log("\n=== Garde-fous du menu en jeu ===");

// Le point de conception qui rend ce menu sur : aucun mixin sur TitleScreen.
ok(!/\@Mixin\s*\(\s*TitleScreen/.test(java),
   "aucun mixin sur TitleScreen (un mixin rate empeche le jeu de demarrer)");

ok(/ScreenEvents\.AFTER_INIT/.test(java),
   "utilise l'evenement officiel ScreenEvents plutot qu'un mixin");

// L'habillage doit etre desactivable depuis le launcher.
ok(/isModEnabled\("titlescreen"\)/.test(java),
   "respecte la bascule du launcher");

// Toute exception doit rester contenue : le menu vanilla doit survivre.
ok(/catch\s*\(\s*Throwable/.test(java),
   "attrape Throwable (une API absente leve NoClassDefFoundError, pas Exception)");

const renderCatch = java.match(/beforeRender[\s\S]{0,600}?catch/);
ok(renderCatch !== null,
   "le rendu par image est protege par un catch");

// Le mod doit exister cote catalogue du launcher, sinon il n'est jamais actif.
const app = fs.readFileSync(ROOT + "/renderer/app.js", "utf8");
ok(/id:\s*"titlescreen"/.test(app),
   "le mod figure dans le catalogue du launcher");

// Et cote enregistrement Java, sinon il ne se charge jamais.
const mm = fs.readFileSync(
  ROOT + "/mods-source/src/main/java/fr/evergreen/mods/ModManager.java", "utf8");
ok(/reg\("titlescreen"/.test(mm),
   "le mod est enregistre dans ModManager");

console.log("\n=== Alignement du catalogue UI et des mods Java ===");
{
  /* Un identifiant present d'un seul cote est un mod fantome : soit
     activable dans le launcher sans exister en jeu, soit ecrit en Java mais
     impossible a activer. Les deux cas sont silencieux — le launcher ecrit
     une cle que le Java ne lit pas, et rien ne le signale.
     
     Cas reel attrape par ce test : l'interface declarait « dirhud » quand
     getModId() renvoyait « directionhud ». La boussole n'a jamais pu
     s'afficher. */
  const uiIds = [...app.matchAll(/\{ id: "([a-z]+)"/g)].map((m) => m[1]);
  const javaIds = [...mm.matchAll(/reg\(\s*"([a-z]+)"/g)].map((m) => m[1]);

  const uiSet = new Set(uiIds), javaSet = new Set(javaIds);
  const ghostsUi = uiIds.filter((x) => !javaSet.has(x));
  const ghostsJava = javaIds.filter((x) => !uiSet.has(x));

  ok(ghostsUi.length === 0,
     "aucun mod activable sans equivalent Java" +
     (ghostsUi.length ? " — " + ghostsUi.join(", ") : ""));
  ok(ghostsJava.length === 0,
     "aucun mod Java inactivable depuis l'interface" +
     (ghostsJava.length ? " — " + ghostsJava.join(", ") : ""));
  ok(uiIds.length === javaIds.length,
     "meme nombre des deux cotes : " + uiIds.length + " / " + javaIds.length);

  ok(new Set(uiIds).size === uiIds.length, "aucun identifiant en double dans l'interface");
  ok(new Set(javaIds).size === javaIds.length, "aucun identifiant en double en Java");
}

console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
process.exitCode = fails ? 1 : 0;
