"use strict";

/* Non-regression des attaques reussies contre les mods (lot 5, 07/12/2026).
 *
 * 1. Serveur malveillant -> client 1.21 : un ClickEvent RunCommand
 *    « /evergreen-capture supprimer <nom> » envoye dans le chat. Fabric
 *    (fabric-command-api-v2) execute les commandes CLIENT d'un clic sans
 *    l'ecran de confirmation de vanilla : un clic effacait un fichier du
 *    dossier screenshots. La 1.8.9 exigeait deja un jeton de session et une
 *    capture produite par le client ; la 1.21 non.
 *
 * 2. Adresse piegee -> jeton : la 1.21 prenait `localApi` et `apiEndpoint`
 *    de config.json sans les analyser. « http://127.0.0.1:8787@evil.example.com »
 *    passait pour la boucle locale et URI.create en tire host =
 *    evil.example.com : le jeton local partait chez l'attaquant.
 *
 * 3. Relais usurpe -> corps sans fin : les lecteurs de reponse du relais
 *    n'avaient aucun plafond. Mesure sous -Xmx64m sur le vrai lecteur 1.8.9 :
 *    OutOfMemoryError, donc le jeu tombe.
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const M18 = path.join(ROOT, "mods-source/src/main/java/fr/evergreen/mods");
const M121 = path.join(ROOT, "mods-source-1.21/src/main/java/fr/evergreen/mods");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };
const lire = (f) => fs.readFileSync(f, "utf8");

/* Le code sans ses commentaires : un mot cite dans un commentaire ne doit
   pas faire passer le test. */
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

/* ------------------------------------------------------------------ */
console.log("\n=== 1. Suppression de capture declenchee par un serveur (1.21) ===");

const cap = code(lire(path.join(M121, "CaptureEverGreen.java")));
const corpsSupprimer = (cap.match(/public static String supprimer\([^)]*\)\s*\{([\s\S]*?)\n    \}/) || [])[1] || "";

ok(/JETON\s*=\s*\n?\s*new java\.math\.BigInteger\(\d+,\s*new java\.security\.SecureRandom\(\)\)/.test(cap),
   "un jeton de session aleatoire existe");
ok(/"\/evergreen-capture supprimer "\s*\+\s*JETON/.test(cap),
   "le lien [Supprimer] porte le jeton");
ok(/PRODUITES\.add\(/.test(cap), "enrichir() retient les captures produites");
ok(/JETON\.equals\(/.test(corpsSupprimer) && /PRODUITES\.contains\(/.test(corpsSupprimer),
   "supprimer() exige le jeton ET une capture produite par ce client");
ok(corpsSupprimer.indexOf("JETON.equals(") >= 0
   && corpsSupprimer.indexOf("JETON.equals(") < corpsSupprimer.indexOf("Files.delete("),
   "le controle precede l'effacement");

/* ------------------------------------------------------------------ */
console.log("\n=== 2. Adresses analysees avant de porter un jeton (1.21) ===");

const al18 = lire(path.join(M18, "AdresseLocale.java"));
const al121p = path.join(M121, "AdresseLocale.java");
ok(fs.existsSync(al121p), "AdresseLocale existe dans l'arbre 1.21");
ok(fs.existsSync(al121p) && code(lire(al121p)) === code(al18),
   "meme code que la 1.8.9 (dont AdresseLocaleTest eprouve les cas)");

const mm = code(lire(path.join(M121, "ModManager.java")));
ok(/AdresseLocale\.estBoucleLocale\(localApi\)[\s\S]{0,400}localToken = ""/.test(mm),
   "localApi hors boucle : adresse ET jeton local effaces");
ok(/AdresseLocale\.estRelaisAcceptable\(apiEndpoint\)[\s\S]{0,300}apiEndpoint = ""/.test(mm),
   "apiEndpoint inacceptable : adresse de presence effacee");

/* Comportement reel, si un JDK est la : on compile AdresseLocale 1.21 et on
   lui soumet les adresses piegees. */
const javac = spawnSync("javac", ["-version"], { stdio: "ignore" }).status === 0;
if (!javac) {
  console.log("  (javac absent : verification comportementale non executee)");
} else if (fs.existsSync(al121p)) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "eg-attaque-"));
  const pkg = path.join(dir, "src/fr/evergreen/mods");
  fs.mkdirSync(pkg, { recursive: true });
  fs.copyFileSync(al121p, path.join(pkg, "AdresseLocale.java"));
  fs.writeFileSync(path.join(dir, "src/Essai.java"), [
    "import fr.evergreen.mods.AdresseLocale;",
    "public class Essai { public static void main(String[] a) {",
    "  String[] locales = { \"http://127.0.0.1:8787@evil.example.com\", \"http://localhost@evil.example.com:80\",",
    "    \"https://127.0.0.1:8787\", \"http://127.0.0.1:8787.evil.example.com\", \"http://evil.example.com/127.0.0.1\" };",
    "  for (String s : locales) if (AdresseLocale.estBoucleLocale(s)) { System.out.println(\"BOUCLE \" + s); System.exit(1); }",
    "  String[] relais = { \"http://evil.example.com\", \"https://relais.example@evil.example.com\", \"file:///etc/passwd\", \"ftp://x\" };",
    "  for (String s : relais) if (AdresseLocale.estRelaisAcceptable(s)) { System.out.println(\"RELAIS \" + s); System.exit(1); }",
    "  if (!AdresseLocale.estBoucleLocale(\"http://127.0.0.1:8787\")) System.exit(2);",
    "  if (!AdresseLocale.estRelaisAcceptable(\"https://oryven-client.com\")) System.exit(2);",
    "  System.out.println(\"ok\"); } }",
  ].join("\n"));
  const out = path.join(dir, "out");
  const c = spawnSync("javac", ["-nowarn", "-d", out,
    path.join(pkg, "AdresseLocale.java"), path.join(dir, "src/Essai.java")], { encoding: "utf8" });
  ok(c.status === 0, "AdresseLocale 1.21 compile" + (c.status ? " : " + c.stderr : ""));
  if (c.status === 0) {
    const r = spawnSync("java", ["-cp", out, "Essai"], { encoding: "utf8" });
    ok(r.status === 0, "adresses piegees refusees, adresses legitimes acceptees"
       + (r.status ? " : " + (r.stdout || "").trim() + " (code " + r.status + ")" : ""));
  }
  fs.rmSync(dir, { recursive: true, force: true });
}

/* ------------------------------------------------------------------ */
console.log("\n=== 3. Reponses du relais plafonnees ===");

const pres18 = code(lire(path.join(M18, "EverGreenPresence.java")));
const readAll = (pres18.match(/static String readAll\(InputStream in\)[\s\S]*?\n    \}/) || [""])[0];
ok(/CORPS_MAX\s*=/.test(pres18) && /CORPS_MAX/.test(readAll) && /throw new IOException/.test(readAll),
   "1.8.9 : readAll refuse au-dela de CORPS_MAX");
const amis18 = code(lire(path.join(M18, "AmisEverGreen.java")));
ok(/static String lire\(InputStream in\)[\s\S]{0,120}EverGreenPresence\.readAll\(in\)/.test(amis18),
   "1.8.9 : Amis passe par le meme lecteur plafonne");

const pres121 = code(lire(path.join(M121, "EverGreenPresence.java")));
ok(/static String corpsBorne\(/.test(pres121) && /CORPS_MAX/.test(pres121),
   "1.21 : lecteur plafonne corpsBorne()");
ok(!/requete\("\/v1\/check"\)[\s\S]{0,200}BodyHandlers\.ofString\(\)/.test(pres121)
   && /corpsBorne\(res\.body\(\)\)/.test(pres121),
   "1.21 : /v1/check de la presence lu par corpsBorne");
const amis121 = code(lire(path.join(M121, "AmisEverGreen.java")));
const blocCheck = (amis121.match(/"\/v1\/check"[\s\S]*?catch/) || [""])[0];
ok(!/BodyHandlers\.ofString\(\)/.test(blocCheck) && /corpsBorne\(/.test(blocCheck),
   "1.21 : /v1/check des amis lu par corpsBorne");

console.log(fails ? `\n${fails} echec(s)` : "\nTous les tests passent");
process.exit(fails ? 1 : 0);
