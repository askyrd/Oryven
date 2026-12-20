"use strict";

/* Le badge est l'ICONE Oryven, a gauche du grade ; les notifications en jeu sont des cartes empilees avec niveaux. */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const { lire } = require("../tools/png-io");
let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };
const t = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const A = "mods-source-1.21/src/main/";

console.log("\n=== L'icone Oryven (1.21.11) ===");
const police = JSON.parse(t(A + "resources/assets/evergreen/font/oryven.json"));
const p = police.providers[0];
ok(p.type === "bitmap" && p.file === "evergreen:font/oryven.png" && p.chars.length === 1 && p.chars[0] === "\ue000", "police a images : un glyphe U+E000 -> evergreen:font/oryven.png");
const img = lire(path.join(ROOT, A + "resources/assets/evergreen/textures/font/oryven.png"));
let opaques = 0; for (let i = 3; i < img.pixels.length; i += 4) if (img.pixels[i] > 200) opaques++;
ok(img.largeur === img.hauteur && img.largeur >= 18 && opaques > 200 && img.pixels[3] === 0, "texture carree (pas deformee), la marque est dessinee, fond transparent (" + img.largeur + " px, " + opaques + " px opaques)");
const badge = t(A + "java/fr/evergreen/mods/BadgeOryven.java");
ok(/Identifier\.of\("evergreen", "oryven"\)/.test(badge) && /Formatting\.WHITE/.test(badge), "le glyphe est blanc, pour ne pas prendre la couleur du grade");
ok(/icone\(\)\)\.append\(Text\.literal\("  "\)\)\.append\(nom\)/.test(badge), "icone A GAUCHE, nom et grade intacts apres");
for (const f of ["java/fr/evergreen/mods/mixin/PlayerListHudMixin.java", "java/fr/evergreen/mods/EtiquetteEverGreen.java"]) {
  const s = t(A + f);
  ok(/BadgeOryven\.devant/.test(s) && !/ORYVEN/.test(s.replace(/\/\*[\s\S]*?\*\//g, "")), f.split("/").pop() + " : icone devant, plus aucun texte « ORYVEN »");
}
ok(/"PlayerListHudMixin"/.test(t(A + "resources/evergreen.mixins.json")), "mixin du TAB enregistre en 1.21.11");
const e8 = t("mods-source/src/main/java/fr/evergreen/mods/EtiquetteRenderer.java");
/* 1.8.9 : pas de police a images, mais l'icone est dessinee a la main dans le TAB (BadgeOryven + PlayerListHudMixin). */
const m8 = t("mods-source/src/main/java/fr/evergreen/mods/mixin/PlayerListHudMixin.java");
ok(!/ORYVEN/.test(e8) && /BadgeOryven\.dessiner/.test(m8) && /BadgeOryven\.MARQUE/.test(m8), "1.8.9 : icone dessinee dans le TAB, plus aucun texte « ORYVEN »");
ok(/"PlayerListHudMixin"/.test(t("mods-source/src/main/resources/evergreen.mixins.json")), "1.8.9 : mixin du TAB enregistre");

console.log("\n=== Notifications en jeu ===");
for (const arbre of ["mods-source", "mods-source-1.21"]) {
  const s = t(arbre + "/src/main/java/fr/evergreen/mods/NotifsEverGreen.java");
  ok(/VISIBLES = 3/.test(s) && /for \(Toast t : FILE\)/.test(s), arbre + " : plusieurs cartes empilees");
  ok(/"critique"/.test(s) && /"erreur"/.test(s) && /"avertissement"/.test(s) && /"succes"/.test(s), arbre + " : cinq niveaux (info, succes, avertissement, erreur, critique)");
  ok(/duree_s/.test(s) && /Math\.max\(9000L/.test(s), arbre + " : duree reglable, plus longue pour le critique");
  ok(/ENTREE_MS/.test(s) && /SORTIE_MS/.test(s) && /yAff/.test(s), arbre + " : glissade et fondu a l'entree et a la sortie, empilement adouci");
}
const main = t("main.js");
ok(/duree_s: dureeNotifs\(\)/.test(main) && /k === "notifsDuree"/.test(main) && /"notifsDuree"/.test(main), "le launcher fournit la duree (3 a 15 s) et la valide");
ok(/ton === "warn" \|\| ton === "crit"/.test(t("core/Notifications.js")), "les tons « avertissement » et « critique » existent");

{
  const { Notifications } = require("../core/Notifications");
  const d = fs.mkdtempSync(path.join(require("os").tmpdir(), "notif-"));
  const r = new Notifications(d, () => {}).ajouter("ami", "\u00a7cFAUX\n\u00a74ALERTE", "ok \u00a7a\u00a7lvert", "bad");
  ok(!/[\u00a7\u0000-\u001f]/.test(r.titre + r.note), "les codes « § » et caracteres de controle sont retires (pas de fausse alerte coloree)");
}

console.log(fails ? "\n" + fails + " echec(s)" : "\nTout est vert");
process.exit(fails ? 1 : 0);
