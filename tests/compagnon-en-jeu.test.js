"use strict";

/* Le compagnon est enfin dessine en jeu, et la chaine qui l'y amene.
 *
 * ------------------------------------------------------------------------
 * Ce qui manquait
 * ------------------------------------------------------------------------
 *
 * La boutique montrait une creature, le jeu une particule. Deux images pour
 * une meme piece selon l'ecran ou on la regarde — et c'est la boutique qui
 * promettait.
 *
 * Il manquait les deux bouts : le launcher n'envoyait aucun modele
 * (`dossierSource()` ne connait pas l'emplacement `pet`, donc rien ne
 * partait), et le mod n'avait rien pour en lire un.
 *
 * ------------------------------------------------------------------------
 * Ce que ce fichier garde
 * ------------------------------------------------------------------------
 *
 * La chaine complete, et surtout le PIEGE DE REPERE qui ne se voit pas :
 *
 *   le JSON pose l'origine au sol et monte       — Y vers le haut
 *   Minecraft dessine vers le bas                — Y vers le bas
 *
 * Oublier ce signe ne fait pas disparaitre la creature : elle apparait a
 * l'envers, sous les pieds du joueur, ce qui se lit comme un defaut de
 * position et non comme un defaut de repere. On verifie donc que le Java
 * ecrit bien `-(oy + h)`, et que l'apercu three.js et le mod placent la
 * meme boite au meme endroit.
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");

const { SaveManager } = require(ROOT + "/core/SaveManager");
const { CosmeticManager } = require(ROOT + "/core/ShopManager");
const { CosmeticInstaller } = require(ROOT + "/core/CosmeticInstaller");
const MC = require(ROOT + "/core/ModelesCompagnons");
const { buildCatalog } = require(ROOT + "/core/CosmeticCatalog");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };
const quiet = { info() {}, warn() {}, error() {} };

const JAVA = fs.readFileSync(
  path.join(ROOT, "mods-source/src/main/java/fr/evergreen/mods/CompagnonRenderer.java"), "utf8");

/* ====================================================================== */
console.log("\n=== Le launcher depose les modeles la ou le mod les lit ===");
{
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "egpet-"));
  const gameDir = fs.mkdtempSync(path.join(os.tmpdir(), "egjeu-"));
  const save = new SaveManager(dataDir, quiet); save.load();
  const cos = new CosmeticManager(save, quiet);
  cos.grant("pets.emerald");
  cos.equip("pets.emerald");

  const inst = new CosmeticInstaller(gameDir, ROOT + "/assets/cosmetics", cos, quiet);
  ok(inst.write().ok, "l'etat est transmis au jeu");

  const dossier = path.join(gameDir, "evergreen", "pets");
  ok(fs.existsSync(dossier), "evergreen/pets/ existe");

  const styles = new Set(buildCatalog().filter((i) => i.slot === "pet").map((i) => i.style));
  const manquants = [];
  for (const s of styles) {
    if (!fs.existsSync(path.join(dossier, s + ".json"))) manquants.push(s + ".json");
    if (!fs.existsSync(path.join(dossier, s + ".png"))) manquants.push(s + ".png");
  }
  ok(manquants.length === 0,
     manquants.length ? "absents : " + manquants.slice(0, 4).join(", ")
                      : "les " + styles.size + " styles ont leur modele et leur atlas");

  /* Le chemin que le Java compose doit etre celui que le launcher ecrit.
     Les deux sont des chaines, et rien ne les relie : c'est exactement le
     genre d'accord qui se rompt sans bruit. */
  ok(/resolve\("pets"\)\.resolve\(style \+ "\.json"\)/.test(JAVA),
     "le mod compose evergreen/pets/<style>.json");
  ok(/resolve\("pets"\)\.resolve\(style \+ "\.png"\)/.test(JAVA),
     "et evergreen/pets/<style>.png");

  /* Le contenu depose est bien le modele de la variante retenue, pas un
     autre fichier qui porterait le meme nom. */
  const emerald = JSON.parse(fs.readFileSync(path.join(dossier, "emerald.json"), "utf8"));
  ok(emerald.id === MC.idModele("pets.emerald"),
     "emerald.json porte le modele que la table designe : " + emerald.id);
  ok(Array.isArray(emerald.boites) && emerald.boites.length > 0,
     emerald.boites.length + " boites transmises");

  fs.rmSync(dataDir, { recursive: true, force: true });
  fs.rmSync(gameDir, { recursive: true, force: true });
}

/* ====================================================================== */
console.log("\n=== Le piege de repere : le Java descend ce que le JSON monte ===");
{
  /* La ligne qui compte, et la seule qu'on ne peut pas deviner juste. */
  const m = JAVA.match(/addCuboid\(([^;]+)\);/);
  ok(m !== null, "l'appel a addCuboid est lisible : " + (m ? m[0].trim() : "(absent)"));
  ok(m && /-\(oy \+ h\)/.test(m[1]),
     m && /-\(oy \+ h\)/.test(m[1])
       ? "le Y est bien inverse : -(oy + h)"
       : "le Y n'est PAS inverse — la creature apparaitrait sous les pieds du joueur");

  /* Et l'apercu three.js place la meme boite au meme endroit. Il travaille
     dans un repere Y vers le haut, donc il CENTRE la boite a oy + h/2 ;
     le mod, dans un repere inverse, part de -(oy + h). Les deux decrivent le
     meme intervalle — c'est ce qu'on verifie, pas la ressemblance des
     formules. */
  const viewer = fs.readFileSync(path.join(ROOT, "renderer/character-viewer.js"), "utf8");
  /* Dans `attacherCompagnon`, et non le premier `position.set` du fichier :
     celui-la place les membres du personnage et n'a rien a voir. Une
     premiere version de ce controle l'attrapait et rougissait sur un code
     correct — une regex trop large reste une mesure, mais pas de ce qu'on
     croit mesurer. */
  const debut = viewer.indexOf("export function attacherCompagnon");
  ok(debut > 0, "attacherCompagnon est dans l'apercu");
  const corps = viewer.slice(debut);
  const pos = corps.match(/mesh\.position\.set\(([\s\S]*?)\);/);
  ok(pos !== null, "l'apercu place ses boites : "
     + (pos ? pos[0].replace(/\s+/g, " ") : "(introuvable)"));
  ok(pos && /oy \+ h ?\/ ?2/.test(pos[1].replace(/\s+/g, " ")),
     "l'apercu centre la boite a oy + h/2, donc de oy a oy + h");

  /* La demonstration en nombres, sur une vraie boite du catalogue. */
  const modele = JSON.parse(fs.readFileSync(MC.chemin(MC.idModele("pets.emerald")), "utf8"));
  const b = modele.boites[0];
  const [, oy] = b.origine;
  const [, h] = b.taille;
  const apercuBas = oy, apercuHaut = oy + h;
  /* Ce que le Java construit : de -(oy+h) a -(oy+h)+h = -oy. Dans un repere
     ou le haut est negatif, cela couvre bien la meme hauteur. */
  const javaHaut = -(oy + h), javaBas = -(oy + h) + h;
  ok(Math.abs(javaBas) === apercuBas && Math.abs(javaHaut) === apercuHaut,
     "la boite « " + b.nom + " » occupe la meme hauteur des deux cotes : "
     + apercuBas + "–" + apercuHaut + " en haut-positif, "
     + javaHaut + "–" + javaBas + " en haut-negatif");
}

/* ====================================================================== */
console.log("\n=== L'orbite est la meme dans la boutique et en jeu ===");
{
  /* Trois nombres qui existent a trois endroits : le JSON des modeles,
     l'apercu, et le mod. Qu'ils divergent et le compagnon change de
     trajectoire selon l'ecran — le defaut meme qu'on vient de fermer. */
  const modele = JSON.parse(fs.readFileSync(MC.chemin(MC.idModele("pets.emerald")), "utf8"));
  const a = modele.animation;

  const lire = (nom) => {
    const m = JAVA.match(new RegExp("float " + nom + " = ([0-9.]+)f"));
    return m ? Number(m[1]) : null;
  };
  ok(lire("RAYON") === a.rayon,
     "rayon : " + a.rayon + " dans le modele, " + lire("RAYON") + " dans le mod");
  ok(lire("VITESSE") === a.vitesse,
     "vitesse : " + a.vitesse + " / " + lire("VITESSE"));
  ok(lire("OSCILLATION") === a.oscillation,
     "oscillation : " + a.oscillation + " / " + lire("OSCILLATION"));

  /* Et la MEME hauteur que la particule, qui n'a pas ete retiree : elle fait
     desormais une trainee a la creature. A deux hauteurs differentes, on
     verrait une creature et, au-dessus, une lueur independante — deux
     compagnons pour une piece. */
  const particules = fs.readFileSync(path.join(ROOT,
    "mods-source/src/main/java/fr/evergreen/mods/mods/CosmeticParticlesMod.java"), "utf8");
  const bloc = particules.slice(particules.indexOf("private void emitPet("));
  const hParticule = bloc.match(/([0-9]+\.[0-9]+) \+ bob,/);
  ok(hParticule !== null, "la hauteur de la particule est lisible : "
     + (hParticule ? hParticule[1] : "(absente)"));
  ok(hParticule && Number(hParticule[1]) === lire("HAUTEUR"),
     "creature et particule orbitent a la meme hauteur : " + lire("HAUTEUR"));

  /* Tous les modeles doivent porter la meme animation : le mod n'en lit
     qu'une, et un modele qui en annoncerait une autre serait ignore sans
     que rien ne le dise. */
  const differents = MC.modeles ? [] : [];
  const tous = fs.readdirSync(path.join(ROOT, "assets/cosmetics/pets"))
    .filter((f) => f.endsWith(".json"));
  for (const f of tous) {
    const m = JSON.parse(fs.readFileSync(path.join(ROOT, "assets/cosmetics/pets", f), "utf8"));
    const x = m.animation || {};
    if (x.rayon !== a.rayon || x.vitesse !== a.vitesse || x.oscillation !== a.oscillation) {
      differents.push(f);
    }
  }
  ok(differents.length === 0,
     differents.length ? differents.length + " modele(s) a l'orbite differente : "
                         + differents.slice(0, 3).join(", ")
                       : "les " + tous.length + " modeles partagent la meme orbite");
}

/* ====================================================================== */
console.log("\n=== Le rendu est branche, et il ne peut pas emporter le jeu ===");
{
  const mixin = fs.readFileSync(
    path.join(ROOT, "mods-source/src/main/java/fr/evergreen/mods/mixin/LivingEntityRendererWingsMixin.java"),
    "utf8");
  ok(/CompagnonRenderer\.render\(/.test(mixin),
     "le mixin de rendu appelle CompagnonRenderer");

  /* Ce code tourne a chaque image du rendu d'un joueur : une exception qui
     remonterait interromprait l'affichage du personnage entier. Et
     `Throwable`, pas `Exception` — une API absente leve
     NoClassDefFoundError, qui n'est pas une Exception. */
  ok(/catch \(Throwable/.test(JAVA),
     "CompagnonRenderer attrape Throwable, pas seulement Exception");

  /* Un modele illisible ne doit pas etre retente soixante fois par seconde. */
  ok(/ABSENTS/.test(JAVA) && /ABSENTS\.put/.test(JAVA),
     "un style sans modele est memorise, pas relu a chaque image");
  ok(/CACHE\.get\(style\)/.test(JAVA),
     "et un modele construit est garde en cache");

  /* Le jar livre doit contenir la classe : sans quoi tout ce qui precede
     decrit un fichier source que le joueur n'a pas. */
  const { execFileSync } = require("child_process");
  const dedans = execFileSync("node", ["-e", `
    const z = require("fs").readFileSync(${JSON.stringify(ROOT + "/assets/mods/evergreen-mods-1.0.0.jar")});
    process.stdout.write(z.includes(Buffer.from("CompagnonRenderer")) ? "oui" : "non");
  `], { encoding: "utf8" });
  ok(dedans === "oui", "et le jar livre contient CompagnonRenderer");
}

console.log(fails === 0 ? "\ncompagnon-en-jeu : tout est vert." : "\n" + fails + " echec(s)");
process.exit(fails ? 1 : 0);
