"use strict";

/* La cape visait la mauvaise methode, et rien ne pouvait le dire.
 *
 * ------------------------------------------------------------------------
 * Le defaut
 * ------------------------------------------------------------------------
 *
 * `PlayerCapeMixin` injectait dans `getCapeId()`. Le nom est le bon par
 * evidence, le refmap le resolvait sans se plaindre, le mixin s'appliquait.
 * Et la cape restait invisible en jeu.
 *
 * Dans le mapping yarn de LegacyFabric 1.8.9, les deux noms sont INVERSES
 * par rapport a ce qu'ils designent :
 *
 *   getCapeId()  -> PlayerListEntry.getSkinTexture()     le SKIN
 *   getSkinId()  -> PlayerListEntry.getElytraTexture()   la CAPE
 *
 * « getElytraTexture » ne designe aucune elytre : elles n'existent pas en
 * 1.8.9. C'est le champ de la cape sous un nom d'une version ulterieure.
 *
 * Aucun garde existant ne pouvait voir ca. `tests/mods-jar.test.js` compare
 * la source au jar : les deux etaient d'accord sur la mauvaise cible. Le
 * refmap resolvait : une methode existante, donc pas d'erreur. Et
 * `require = 0` rend une cible manquee silencieuse par construction — mais
 * ici elle n'etait meme pas manquee, elle etait ATTEINTE, au mauvais endroit.
 *
 * ------------------------------------------------------------------------
 * Ce que ce test mesure
 * ------------------------------------------------------------------------
 *
 * Il ne verifie pas un nom. Il desassemble `CapeFeatureRenderer.render()`
 * dans le jar Minecraft mappe et releve quelle methode d'
 * `AbstractClientPlayerEntity` ce renderer appelle reellement pour lier la
 * texture de cape. C'est CELLE-LA que le mixin doit viser, quel que soit son
 * nom dans le mapping du jour.
 *
 * Le test se passe si le jar mappe n'est pas sur la machine — il vit dans le
 * cache de Gradle, qui n'existe pas forcement sur une machine qui ne compile
 * pas les mods. Il le DIT alors, au lieu de se declarer vert.
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const ROOT = path.resolve(__dirname, "..");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const SOURCE = path.join(ROOT, "mods-source/src/main/java/fr/evergreen/mods/mixin/PlayerCapeMixin.java");

/** Le jar Minecraft 1.8.9 mappe en yarn, depose par Loom dans le cache Gradle. */
function trouverJar() {
  const base = path.join(os.homedir(), ".gradle", "caches", "fabric-loom",
                         "minecraftMaven", "net", "minecraft", "minecraft-merged");
  if (!fs.existsSync(base)) return null;
  for (const d of fs.readdirSync(base)) {
    if (!d.startsWith("1.8.9")) continue;
    const dossier = path.join(base, d);
    const jar = fs.readdirSync(dossier).find((f) => f.endsWith(".jar") && !f.includes("sources"));
    if (jar) return path.join(dossier, jar);
  }
  return null;
}

/** Un javap utilisable : celui du JAVA_HOME, ou un JDK installe. */
function trouverJavap() {
  const candidats = [];
  if (process.env.JAVA_HOME) candidats.push(path.join(process.env.JAVA_HOME, "bin", "javap.exe"));
  const adoptium = "C:/Program Files/Eclipse Adoptium";
  if (fs.existsSync(adoptium)) {
    for (const d of fs.readdirSync(adoptium)) {
      candidats.push(path.join(adoptium, d, "bin", "javap.exe"));
    }
  }
  candidats.push("javap");
  for (const c of candidats) {
    try {
      execFileSync(c, ["-version"], { stdio: "ignore" });
      return c;
    } catch { /* suivant */ }
  }
  return null;
}

console.log("\n=== Le mixin de cape vise la methode que le jeu appelle vraiment ===");
{
  const source = fs.readFileSync(SOURCE, "utf8");
  const m = source.match(/@Inject\(method = "(\w+)"/);
  ok(m !== null, "la cible du mixin est lisible dans la source");
  const cible = m && m[1];

  const jar = trouverJar();
  const javap = trouverJavap();

  if (!jar || !javap) {
    /* On ne se declare pas vert : on dit ce qui manque et pourquoi le
       controle n'a pas eu lieu. Un test qui passe faute de pouvoir mesurer
       est exactement le genre de vert qui laisse passer une regression. */
    console.log("  (passe)  " + (!jar
      ? "jar Minecraft 1.8.9 mappe absent du cache Gradle — compiler les mods une fois"
      : "aucun javap trouve — installer un JDK, ou poser JAVA_HOME"));
    console.log("           la cible declaree est « " + cible + " », non verifiee contre le jeu");
  } else {
    const sortie = execFileSync(javap,
      ["-p", "-c", "-cp", jar,
       "net.minecraft.client.render.entity.feature.CapeFeatureRenderer"],
      { encoding: "utf8", maxBuffer: 1 << 24 });

    /* Le corps de render(), et les methodes d'AbstractClientPlayerEntity
       qu'il invoque. */
    const debut = sortie.indexOf("public void render(");
    ok(debut > 0, "CapeFeatureRenderer.render() a ete trouve dans le jar");
    const corps = sortie.slice(debut);

    const appelees = [...new Set([...corps.matchAll(
      /AbstractClientPlayerEntity\.(\w+):\(\)Lnet\/minecraft\/util\/Identifier;/g)]
      .map((x) => x[1]))];

    ok(appelees.length === 1,
       "le renderer lit la texture de cape par une seule methode : " + appelees.join(", "));
    ok(appelees.includes(cible),
       appelees.includes(cible)
         ? "et le mixin vise bien celle-la : " + cible + "()"
         : "le mixin vise « " + cible + "() » alors que le renderer appelle « "
           + appelees.join(", ") + "() » — la cape ne se remplacera jamais");

    /* Et le piege lui-meme, nomme : l'autre methode existe, porte un nom plus
       evident, et ne sert pas a la cape. */
    const classe = execFileSync(javap,
      ["-p", "-cp", jar, "net.minecraft.client.network.AbstractClientPlayerEntity"],
      { encoding: "utf8", maxBuffer: 1 << 24 });
    ok(/Identifier getCapeId\(\);/.test(classe),
       "le nom trompeur getCapeId() existe toujours dans cette version");
    ok(!appelees.includes("getCapeId"),
       "et le rendu de cape ne l'appelle pas — c'est le skin qu'il renvoie");
  }
}

console.log("\n=== Le piege est documente la ou on le retrouvera ===");
{
  const source = fs.readFileSync(SOURCE, "utf8");
  ok(/getSkinTexture|getElytraTexture/.test(source),
     "le mixin explique ce que rend chaque methode, bytecode a l'appui");
  ok(/INVERSE|inverse/i.test(source),
     "et nomme l'inversion des deux noms dans le mapping");
}

console.log(fails === 0 ? "\nmixin-cible-cape : tout est vert." : "\n" + fails + " echec(s)");
process.exit(fails ? 1 : 0);
