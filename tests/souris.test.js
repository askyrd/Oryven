"use strict";

/**
 * La souris en 1.8.9 : lue au capteur (Raw Input) comme Lunar, sans toucher a la formule du jeu ni
 * aux reglages de Windows.
 *
 * SuiviSouris et MesureSouris ne dependent ni du jeu ni de JInput : si un JDK est la, on les compile
 * et on les execute telles quelles.
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const ROOT = path.resolve(__dirname, "..");
const { sansCommentaires } = require("./helpers/code-seul");
const O = require("../core/OptionsJeu");
const P = require("../core/ProfilsPerf");
const { lireLunar } = require("../core/LunarReglages");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };
const J = path.join(ROOT, "mods-source/src/main/java/fr/evergreen/mods");
const lire = (...p) => sansCommentaires(fs.readFileSync(path.join(...p), "utf8"));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "oryven-souris-"));

try {
  console.log("\n=== Branchement en jeu ===");
  const mixins = JSON.parse(fs.readFileSync(path.join(ROOT, "mods-source/src/main/resources/evergreen.mixins.json"), "utf8")).client;
  const mixin = lire(J, "mixin/SourisMixin.java");
  const mod = lire(J, "mods/SourisMod.java");
  const brute = lire(J, "souris/SourisBrute.java");
  ok(mixins.includes("SourisMixin"), "le mixin est declare");
  ok(/@Mixin\(MouseInput\.class\)/.test(mixin) && /method = "updateMouse", at = @At\("TAIL"\), require = 0/.test(mixin),
    "il passe APRES la lecture d'origine, et son absence ne casse rien");
  ok(/method = "lockMouse"[\s\S]{0,200}SourisMod\.capture\(\)/.test(mixin), "la reprise de la vue jette les mouvements du menu");
  ok(/"lunar", "vanilla"/.test(mod) && /"Lunar-compatible", "Vanilla Minecraft"/.test(mod), "les deux modes sont proposes");
  ok(/FILE = 8192/.test(brute) && /setEventQueueSize\(FILE\)/.test(brute), "la file de JInput est agrandie (32 rapports par defaut)");
  ok(/y = -sy;/.test(brute), "l'axe vertical du capteur est retourne une fois");
  ok(!/options\.sensitivity\s*=[^=]/.test(mod + brute + mixin), "la sensibilite du joueur n'est jamais modifiee");

  console.log("\n=== Aucun autre code ne touche la souris du jeu ===");
  const java = [];
  (function parcourir(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) parcourir(p); else if (p.endsWith(".java")) java.push(p);
    }
  })(J);
  const lecteurs = java.filter((f) => /Mouse\.getD[XY]\(|MouseInput\b|options\.sensitivity|smoothCameraEnabled/.test(lire(f)))
    .map((f) => path.basename(f)).sort().join();
  ok(java.length > 100 && lecteurs === "SourisMixin.java,SourisMod.java", "seuls le mixin et le mod Souris (" + java.length + " fichiers lus) : " + lecteurs);

  console.log("\n=== Le launcher ne regle pas la souris de Windows ===");
  const js = ["main.js", "launcher.js", "preload.js"].concat(fs.readdirSync(path.join(ROOT, "core")).filter((f) => f.endsWith(".js")).map((f) => "core/" + f));
  const interdits = /SystemParametersInfo|SPI_SETMOUSE|Control Panel\\+Mouse|MouseSpeed|MouseThreshold|MouseSensitivity"|timeBeginPeriod/;
  const fautifs = js.filter((f) => interdits.test(lire(ROOT, f)));
  ok(fautifs.length === 0, "ni vitesse, ni acceleration, ni registre" + (fautifs.length ? " : " + fautifs : ""));

  console.log("\n=== La sensibilite de Lunar, lue sans rien ecrire ===");
  const maison = path.join(tmp, "maison"), jeu = path.join(tmp, "lunar-jeu"), appData = path.join(tmp, "appdata");
  ok(lireLunar({ maison, appData }).installe === false, "Lunar absent : rien a comparer");
  fs.mkdirSync(path.join(maison, ".lunarclient/settings"), { recursive: true });
  fs.mkdirSync(jeu); fs.mkdirSync(path.join(appData, ".minecraft"), { recursive: true });
  const reglages = path.join(maison, ".lunarclient/settings/launcher.json");
  fs.writeFileSync(reglages, JSON.stringify({ settings: { gameDirectory: jeu } }));
  ok(JSON.stringify(lireLunar({ maison, appData })) === '{"installe":true}', "pas encore d'options.txt : aucune valeur inventee");
  fs.writeFileSync(path.join(jeu, "options.txt"), "fov:0.25\r\nmouseSensitivity:0.26056337\r\n");
  fs.writeFileSync(path.join(jeu, "optionsLC.txt"), '{"general":{"rawMouseInput":"true"}}');
  const l = lireLunar({ maison, appData });
  ok(l.sensibilite === 0.26056337 && l.fov === 80 && l.brut === true, "valeur exacte, FOV en degres, option Raw Mouse Input");
  fs.writeFileSync(path.join(jeu, "options.txt"), "mouseSensitivity:abc\n");
  ok(lireLunar({ maison, appData }).sensibilite === undefined, "valeur illisible ignoree");
  fs.writeFileSync(reglages, "{abime");
  fs.writeFileSync(path.join(appData, ".minecraft/options.txt"), "mouseSensitivity:0.5\n");
  ok(lireLunar({ maison, appData }).sensibilite === 0.5, "reglages abimes : dossier par defaut de Lunar");

  console.log("\n=== La reprendre a l'identique ===");
  const o = path.join(tmp, "oryven"); fs.mkdirSync(o);
  O.poserOptions(o, { mouseSensitivity: 0.26056337 });
  const ecrit = /mouseSensitivity:(\S+)/.exec(fs.readFileSync(path.join(o, "options.txt"), "latin1"))[1];
  ok(Math.fround(Number(ecrit)) === Math.fround(0.26056337), "le jeu relira le meme flottant (" + ecrit + ")");
  O.poserOptions(o, { mouseSensitivity: 1e-7 });
  ok(/mouseSensitivity:0\.0\b/.test(fs.readFileSync(path.join(o, "options.txt"), "latin1")), "jamais de notation 1e-7");

  console.log("\n=== Rayon de visee : ofFastMath eteint ===");
  ok(P.PROFILS.every((n) => P.BASE_OF[n].ofFastMath === "false"), "dans tous les profils");
  const of = path.join(o, "optionsof.txt"), marque = path.join(o, "evergreen/profil-perf");
  const fast = () => /ofFastMath:(\w+)/.exec(fs.readFileSync(of, "latin1"))[1];
  fs.mkdirSync(path.join(o, "evergreen"));
  fs.writeFileSync(of, "ofFastMath:true\nofFogType:3\n"); fs.writeFileSync(marque, "pvp");
  ok(P.appliquer(o, "pvp").ok && fast() === "false", "un profil deja pose est corrige");
  fs.writeFileSync(of, "ofFastMath:true\n");
  P.appliquer(o, "pvp");
  ok(fast() === "true", "une seule fois : le choix du joueur tient ensuite");
  P.appliquer(o, "ultra"); fs.writeFileSync(of, "ofFastMath:true\n"); P.appliquer(o, "ultra");
  ok(fast() === "true", "et pareil apres un changement de profil");

  console.log("\n=== Le calcul, execute ===");
  if (spawnSync("javac", ["-version"], { stdio: "ignore" }).status !== 0) {
    console.log("  (javac absent : execution non faite)");
  } else {
    const src = path.join(tmp, "src"), out = path.join(tmp, "out"), pkg = path.join(src, "fr/evergreen/mods/souris");
    fs.mkdirSync(pkg, { recursive: true });
    for (const f of ["SuiviSouris.java", "MesureSouris.java"]) fs.copyFileSync(path.join(J, "souris", f), path.join(pkg, f));
    fs.writeFileSync(path.join(src, "Essai.java"), `
import fr.evergreen.mods.souris.*;
public class Essai {
  static int ko = 0;
  static void ok(boolean c, String n) { System.out.println((c ? "  ok     " : "  ECHEC  ") + n); if (!c) ko++; }
  static final long MS = 1000000L;
  public static void main(String[] a) {
    SuiviSouris s = new SuiviSouris();
    long t = 0; long somme = 0, attendu = 0; java.util.Random r = new java.util.Random(7);
    boolean jamaisRepli = true;
    for (int i = 0; i < 20000; i++) {
      t += 4 * MS;
      int b = r.nextInt(5) == 0 ? 0 : r.nextInt(81) - 40;
      s.image(true, b, -b, (int) (b * 1.7), r.nextInt(3), t);
      somme += s.x; attendu += b; jamaisRepli &= !s.enRepli();
    }
    ok(somme == attendu && jamaisRepli, "un compte du capteur = un compte pour le jeu, sans perte ni acceleration (20000 images)");
    s = new SuiviSouris();
    int lent = 0, rapide = 0;
    for (int i = 0; i < 1000; i++) { s.image(true, 1, 0, 1, 0, i * 4 * MS); lent += s.x; }
    for (int i = 0; i < 10; i++) { s.image(true, 100, 0, 180, 0, (2000 + i) * 4 * MS); rapide += s.x; }
    ok(lent == 1000 && rapide == 1000, "meme distance, lente ou rapide : meme total");
    s = new SuiviSouris();
    s.image(true, 10, 0, 0, 0, 0); s.image(true, 0, 0, 12, 0, 4 * MS);
    ok(s.x == 0 && !s.enRepli(), "le curseur en retard d'une image n'est pas compte deux fois");
    s = new SuiviSouris();
    boolean entre = false; int im = 0;
    for (; im < 100 && !entre; im++) entre = s.image(true, 0, 0, 10, 2, im * 16 * MS);
    ok(entre && im * 16 <= 200 && s.x == 10 && s.y == 2, "capteur muet : le curseur reprend en moins de 0,2 s");
    s.image(true, 0, 0, 5, 0, 5000 * MS); ok(s.x == 5, "et garde la main tant que le capteur se tait");
    s.image(true, 3, 1, 9, 9, 5016 * MS); ok(s.x == 3 && s.y == 1 && !s.enRepli(), "le capteur revient : il refait foi aussitot");
    s = new SuiviSouris();
    ok(s.image(false, 0, 0, 7, -2, 0) && s.x == 7 && s.y == -2, "aucune souris brute : comportement d'origine");

    float lunar = 0.26056337F, oryven = 0.36619717F;
    ok(Math.abs(MesureSouris.degresParCompte(0.5F) - 0.15) < 1e-6, "formule 1.8.9 : 0,15 degre par compte a 100 %");
    double q = MesureSouris.degresParCompte(oryven) / MesureSouris.degresParCompte(lunar);
    ok(q > 1.60 && q < 1.66, "0.3662 contre 0.2606 : la vue tourne " + Math.round((q - 1) * 100) + " % de plus");

    MesureSouris m = new MesureSouris();
    double yaw = 90, d = MesureSouris.degresParCompte(lunar); t = 0;
    for (int i = 0; i < 100; i++) { t += 4 * MS; m.image(20, 0, 20, 0, 30, 0, yaw, t); m.cadence(4, t); yaw += 20 * d; }
    t += 4 * MS; m.image(0, 0, 0, 0, 0, 0, yaw, t);
    ok(m.comptes() == 2000 && Math.abs(m.angle() - 2000 * d) < 1e-6, "un geste : ses comptes et l'angle tourne");
    ok(Math.abs(m.rapportCurseur() - 1.5) < 1e-9, "acceleration de Windows mesuree : x1.50");
    ok(m.dpi(10) == 508, "DPI deduit de la distance");
    ok(m.hz() > 900 && m.hz() < 1100, "polling mesure : " + Math.round(m.hz()) + " Hz");
    t += 700 * MS; m.image(0, 0, 0, 0, 0, 0, yaw, t); t += 4 * MS; m.image(-5, 0, -5, 0, -5, 0, yaw, t);
    ok(m.comptes() == -5, "apres une pause, un nouveau geste repart de zero");
    System.exit(ko);
  }
}`);
    const c = spawnSync("javac", ["-nowarn", "-encoding", "UTF-8", "-d", out, "-sourcepath", src, path.join(src, "Essai.java")], { encoding: "utf8" });
    ok(c.status === 0, "SuiviSouris et MesureSouris compilent seules" + (c.status ? " : " + c.stderr : ""));
    if (c.status === 0) {
      const r = spawnSync("java", ["-cp", out, "Essai"], { encoding: "utf8" });
      process.stdout.write(r.stdout || "");
      ok(r.status === 0, "toutes les mesures sont justes");
    }
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log(fails ? `\n${fails} echec(s)` : "\nTous les tests passent");
process.exit(fails ? 1 : 0);
