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
function codeSeul(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/\/\/[^\n]*/g, " ")
    .replace(/"(?:[^"\\]|\\.)*"/g, '""');
}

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

  /* Le niveau de lumiere : 8 est le seuil d'apparition des monstres.
     C'est l'information que ce mod existe pour donner. */
  const light = codeSeul(read("mods/LightLevelMod.java"));
  ok(/selonSeuil\(light, 8,/.test(light),
     "le niveau de lumiere bascule a 8, seuil d'apparition des monstres");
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

console.log("\n--- Erreurs ---");
console.log(fails === 0 ? "  aucune" : "  " + fails);
if (fails > 0) process.exit(1);
