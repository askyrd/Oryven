"use strict";

/**
 * Les reperes et les notifications en jeu, et l'ecriture des montants.
 *
 * Reperes et Projection ne dependent que de Gson : la projection est compilee et executee telle
 * quelle si un JDK est la.
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const ROOT = path.resolve(__dirname, "..");
const { montant } = require("../core/Montants");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };
const lire = (p) => fs.readFileSync(path.join(ROOT, p), "utf8").replace(/\r\n/g, "\n");
const ARBRES = ["mods-source", "mods-source-1.21"].map((a) => a + "/src/main/java/fr/evergreen/mods/");

console.log("\n=== Les deux versions ===");
for (const f of ["reperes/Reperes.java", "reperes/Projection.java"]) {
  ok(lire(ARBRES[0] + f) === lire(ARBRES[1] + f), f + " identique (le fichier de reperes est partage)");
}
for (const a of ARBRES) {
  const mod = lire(a + "mods/WaypointsMod.java");
  ok(/new ReperesScreen\(null, nouveau\(\)\)/.test(mod) && /TOUCHE_CREER = "B"/.test(mod) && /TOUCHE_LISTE = "N"/.test(mod),
    "une touche cree, une autre ouvre la liste");
  ok(/WaypointsMod\.champ = /.test(lire(a + "mixin/GameRendererMixin.java")), "les marques suivent le champ de vision");
  ok(/new ReperesScreen\(/.test(lire(a + "screen/EverGreenModsScreen.java")), "la liste s'ouvre aussi depuis l'ecran des mods");
  const n = lire(a + "NotifsEverGreen.java");
  ok(!/teinte|0xFF4ADE80|0xFFEF4444|0xFFFB7185/.test(n), "notifications : une palette neutre, ni vert ni rouge");
  ok(/position = "droite"/.test(n) && /o\.get\("position"\)/.test(n), "en haut a droite par defaut, position reglable");
}

console.log("\n=== Les montants ===");
ok(montant(1250000) === "1,250,000" && montant(98000) === "98,000" && montant(999) === "999" && montant(undefined) === "0",
  "virgule ASCII pour les milliers");
for (const f of ["main.js", "core/Notifications.js", "core/Invest.js", "core/ShopManager.js", "core/PromoCodeManager.js"]) {
  ok(!/toLocaleString\("fr-FR"\)/.test(lire(f)), f + " : aucun montant au format francais");
}

console.log("\n=== Ou tombe un repere a l'ecran ===");
if (spawnSync("javac", ["-version"], { stdio: "ignore" }).status !== 0) {
  console.log("  (javac absent : execution non faite)");
} else {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "oryven-reperes-"));
  try {
    fs.writeFileSync(path.join(tmp, "Essai.java"), `
import fr.evergreen.mods.reperes.Projection;
public class Essai {
  static int ko = 0;
  static void ok(boolean c, String n) { System.out.println((c ? "  ok     " : "  ECHEC  ") + n); if (!c) ko++; }
  static float[] p(double x, double y, double z, float yaw, float pitch) { return Projection.ecran(x, y, z, yaw, pitch, 70, 800, 600); }
  public static void main(String[] a) {
    float[] c = p(0, 0, 10, 0, 0);
    ok(c != null && Math.abs(c[0] - 400) < 0.01 && Math.abs(c[1] - 300) < 0.01, "droit devant (yaw 0 = +Z) : au centre");
    ok(p(0, 0, -10, 0, 0) == null, "derriere : rien");
    ok(p(-3, 0, 10, 0, 0)[0] > 400 && p(3, 0, 10, 0, 0)[0] < 400, "face au sud, l'ouest (-X) est a droite");
    ok(p(0, 3, 10, 0, 0)[1] < 300, "plus haut : au-dessus");
    float[] e = p(10, 0, 0, -90, 0);
    ok(e != null && Math.abs(e[0] - 400) < 0.01, "yaw -90 regarde vers +X");
    float[] b = p(0, -10, 0.001, 0, 90);
    ok(b != null && Math.abs(b[1] - 300) < 1, "regard vers le bas : le point sous les pieds est au centre");
    System.exit(ko);
  }
}`);
    const c = spawnSync("javac", ["-encoding", "UTF-8", "-d", tmp, path.join(ROOT, ARBRES[0], "reperes/Projection.java"), path.join(tmp, "Essai.java")], { encoding: "utf8" });
    ok(c.status === 0, "la projection compile seule" + (c.status ? " : " + c.stderr : ""));
    if (c.status === 0) {
      const r = spawnSync("java", ["-cp", tmp, "Essai"], { encoding: "utf8" });
      process.stdout.write(r.stdout || "");
      ok(r.status === 0, "toutes les positions sont justes");
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

console.log(fails ? `\n${fails} echec(s)` : "\nTous les tests passent");
process.exit(fails ? 1 : 0);
