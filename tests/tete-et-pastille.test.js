"use strict";
/* ---------------------------------------------------------------------------
   La tete du joueur est peinte a la taille de sa pastille.
   ---------------------------------------------------------------------------

   `peindreTete()` (renderer/app.js) n'a pas de taille a elle : elle place
   des regions de la planche de peau en multiples de `TETE_PX`, et le CSS
   donne a `.acct-face` sa largeur. Quand les deux different, la tete est
   tronquee, decalee ou vue de trois quarts — et rien ne le dit : l'image se
   charge, aucune erreur ne part, le visage est simplement faux.

   C'est le defaut habituel de ce depot, une chaine branchee d'un seul cote.
   Le commentaire qui les reliait (« voir .acct-face ») est exactement ce
   qu'on ecrit a la place d'un controle. A la refonte du cadre, la pastille
   est passee de 22 a 36 px ; l'oublier d'un cote aurait laisse le compte du
   joueur en haut a gauche avec une tete coupee en deux.

   On MESURE les deux nombres au lieu de supposer qu'ils s'accordent : la
   constante du script, et chaque largeur, hauteur et base flex que la
   feuille donne a `.acct-face` — y compris dans une media query.
   --------------------------------------------------------------------------- */

const fs = require("fs");
const path = require("path");

const RENDU = path.join(__dirname, "..", "renderer");

let echecs = 0;
const ok = (cond, msg) => {
  console.log((cond ? "  ok     " : "  ECHEC  ") + msg);
  if (!cond) echecs++;
};

console.log("=== La pastille et la tete se mesurent pareil ===");

const js = fs.readFileSync(path.join(RENDU, "app.js"), "utf8");
const css = fs.readFileSync(path.join(RENDU, "style.css"), "utf8")
  .replace(/\/\*[\s\S]*?\*\//g, "");

const m = js.match(/const\s+TETE_PX\s*=\s*(\d+)\s*;/);
ok(!!m, "app.js declare TETE_PX");
const tete = m ? parseInt(m[1], 10) : NaN;
ok(tete >= 16 && tete <= 96, "TETE_PX vaut " + tete + " px (plausible pour une pastille)");

/* Chaque regle dont le selecteur est `.acct-face`, seul ou en liste. Les
   regles imbriquees dans une media query sont trouvees aussi : on lit des
   blocs `selecteur { ... }` sans se soucier de ce qui les entoure. */
const regles = [];
for (const r of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
  const sel = r[1].split(",").map((s) => s.trim());
  if (sel.includes(".acct-face")) regles.push(r[2]);
}
ok(regles.length >= 1, ".acct-face a " + regles.length + " regle(s) dans la feuille");

const dims = [];
for (const corps of regles) {
  for (const d of corps.matchAll(/(?:^|[;\s])(width|height)\s*:\s*(\d+)px/g)) {
    dims.push([d[1], parseInt(d[2], 10)]);
  }
  const f = corps.match(/flex\s*:\s*0\s+0\s+(\d+)px/);
  if (f) dims.push(["flex-basis", parseInt(f[1], 10)]);
}
ok(dims.length >= 2, "dimensions relevees sur .acct-face : "
   + dims.map(([k, v]) => k + " " + v).join(", "));

const faux = dims.filter(([, v]) => v !== tete);
ok(faux.length === 0,
   faux.length === 0
     ? "toutes valent TETE_PX (" + tete + " px) : la tete est peinte a la taille de sa pastille"
     : "la pastille mesure " + faux.map(([k, v]) => k + " " + v).join(", ")
       + " px alors que TETE_PX vaut " + tete);

console.log("\n--- Erreurs ---");
console.log(echecs === 0 ? "  aucune" : "  " + echecs);
process.exit(echecs === 0 ? 0 : 1);
