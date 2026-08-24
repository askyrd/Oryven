/* Test de resolveJava : verifie l'ordre de priorite entre chemin manuel,
   runtime gere, Java du systeme et telechargement automatique.

   On remplace runtime.ensureRuntime avant de charger launcher.js : les deux
   partagent le meme objet d'exports grace au cache de require. */

const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const ROOT = path.resolve(__dirname, "..");

const runtime = require(ROOT + "/runtime.js");

let ensureCalls = [];
runtime.ensureRuntime = async (deps, dataDir, component) => {
  ensureCalls.push(component);
  const bin = fakeJava(path.join(dataDir, "fake-managed"), "17.0.9");
  return { bin, version: "17.0.9", managed: true };
};

const launcher = require(ROOT + "/launcher.js");

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "egres-"));
let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

/* ------------------------------------------------------------------ */
/* Faux binaire Java annoncant la version demandee                     */
/* ------------------------------------------------------------------ */

/* Sous Windows, un script shell ne s'execute pas : CreateProcess ne sait
   lancer qu'un vrai binaire, et execFile — celui qu'utilise probeJava —
   n'ouvre pas d'interpreteur. Le faux Java en « #!/bin/sh » echouait donc
   avant meme d'avoir pu annoncer sa version, et toute la suite tombait sur
   la premiere assertion.

   On compile donc une fois un veritable executable, recopie ensuite pour
   chaque faux Java. Il lit sa version dans un fichier voisin, ce qui evite
   une compilation par version testee. */

const WIN = process.platform === "win32";
let modeleExe = null;

/** Localise le compilateur C# fourni avec le .NET Framework. */
function trouveCsc() {
  const win = process.env.WINDIR || "C:\\Windows";
  for (const cadre of ["Framework64", "Framework"]) {
    for (const v of ["v4.0.30319", "v3.5", "v2.0.50727"]) {
      const p = path.join(win, "Microsoft.NET", cadre, v, "csc.exe");
      if (fs.existsSync(p)) return p;
    }
  }
  return null;
}

/** Compile l'executable modele. Renvoie son chemin, ou null si impossible. */
function compileModele(dest) {
  const csc = trouveCsc();
  if (!csc) return null;

  const src = path.join(dest, "fake-java.cs");
  const exe = path.join(dest, "fake-java.exe");

  /* « java -version » ecrit sur la sortie d'erreur, pas la sortie standard :
     le faux doit faire pareil, sinon on ne testerait pas le vrai chemin de
     lecture. */
  fs.writeFileSync(src, [
    "using System;",
    "using System.IO;",
    "class FakeJava {",
    "  static void Main() {",
    "    string dir = AppDomain.CurrentDomain.BaseDirectory;",
    "    string f = Path.Combine(dir, \"version.txt\");",
    "    string v = File.Exists(f) ? File.ReadAllText(f).Trim() : \"17.0.0\";",
    "    Console.Error.WriteLine(\"openjdk version \\\"\" + v + \"\\\" 2024\");",
    "  }",
    "}",
  ].join("\n"));

  try {
    execFileSync(csc, ["/nologo", "/target:exe", "/out:" + exe, src],
                 { stdio: "ignore" });
    return exe;
  } catch {
    return null;
  }
}

function fakeJava(dir, versionString) {
  const binDir = path.join(dir, "bin");
  fs.mkdirSync(binDir, { recursive: true });
  fs.writeFileSync(path.join(binDir, "version.txt"), versionString);

  if (WIN) {
    /* Les deux noms sont necessaires : findJava cherche javaw.exe, et
       probeJava interroge son voisin java.exe — c'est precisement ce
       couple que l'on veut voir fonctionner. */
    const java = path.join(binDir, "java.exe");
    fs.copyFileSync(modeleExe, java);
    fs.copyFileSync(modeleExe, path.join(binDir, "javaw.exe"));
    return java;
  }

  const bin = path.join(binDir, "java");
  fs.writeFileSync(bin, "#!/bin/sh\necho 'openjdk version \"" + versionString + "\" 2024' 1>&2\n");
  fs.chmodSync(bin, 0o755);
  return bin;
}

const vj = (component, majorVersion) => ({ javaVersion: { component, majorVersion } });

(async () => {
  if (WIN) {
    modeleExe = compileModele(TMP);
    if (!modeleExe) {
      /* Mieux vaut une suite ignoree et annoncee qu'une suite rouge pour
         une raison etrangere au code teste. */
      console.log("\nresolveJava : suite ignoree — aucun compilateur C# du");
      console.log(".NET Framework trouve pour fabriquer le faux binaire Java.");
      fs.rmSync(TMP, { recursive: true, force: true });
      return;
    }
  }

  const savedHome = process.env.JAVA_HOME;
  const savedPath = process.env.PATH;
  /* PATH vide : evite qu'un Java reel du systeme perturbe le test. */
  process.env.PATH = WIN ? "C:\\nonexistent" : "/nonexistent";

  /* Sous Windows, vider le PATH ne suffit pas : findJava inspecte aussi les
     dossiers d'installation habituels des JDK. Sur une machine de
     developpement, le Java qui s'y trouve prenait la place du faux et
     faisait echouer les scenarios « aucun Java installe ». */
  const savedRoots = launcher.WINDOWS_JAVA_ROOTS.slice();
  launcher.WINDOWS_JAVA_ROOTS.length = 0;

  console.log("\n=== 1. Le chemin manuel a la priorite absolue ===");
  const manual = fakeJava(path.join(TMP, "manuel"), "11.0.2");
  delete process.env.JAVA_HOME;
  ensureCalls = [];
  let r = await launcher.resolveJava(
    { javaPath: manual, dataDir: TMP, autoJava: true }, vj("java-runtime-delta", 21), () => {}
  );
  ok(r.source === "manuel", "source : " + r.source);
  ok(r.major === 11, "version lue : " + r.major);
  ok(ensureCalls.length === 0, "aucun telechargement declenche malgre la version differente");

  console.log("\n=== 2. Chemin manuel invalide : erreur claire, pas de repli muet ===");
  let threw = null;
  try {
    await launcher.resolveJava(
      { javaPath: path.join(TMP, "inexistant", "java"), dataDir: TMP }, vj("java-runtime-delta", 21), () => {}
    );
  } catch (e) { threw = e.message; }
  ok(threw && /options/.test(threw), "message : " + (threw || "aucun").slice(0, 70));

  console.log("\n=== 3. Java du systeme a la version exacte : pas de telechargement ===");
  const sys21 = fakeJava(path.join(TMP, "sys21"), "21.0.5");
  process.env.JAVA_HOME = path.join(TMP, "sys21");
  ensureCalls = [];
  r = await launcher.resolveJava({ dataDir: TMP, autoJava: true }, vj("java-runtime-delta", 21), () => {});
  ok(r.source === "systeme", "source : " + r.source);
  ok(r.major === 21, "version : " + r.major);
  ok(ensureCalls.length === 0, "180 Mo epargnes : aucun telechargement");

  console.log("\n=== 4. Version majeure differente : telechargement du bon runtime ===");
  ensureCalls = [];
  r = await launcher.resolveJava({ dataDir: TMP, autoJava: true }, vj("java-runtime-gamma", 17), () => {});
  ok(ensureCalls[0] === "java-runtime-gamma", "composant demande : " + ensureCalls[0]);
  ok(r.source === "gere", "source : " + r.source);
  ok(r.major === 17, "version : " + r.major);

  console.log("\n=== 5. Java 21 present mais version 1.16 : refus du melange ===");
  ensureCalls = [];
  r = await launcher.resolveJava({ dataDir: TMP, autoJava: true }, vj("jre-legacy", 8), () => {});
  ok(ensureCalls[0] === "jre-legacy", "jre-legacy telecharge au lieu d'utiliser Java 21");

  console.log("\n=== 6. Runtime deja gere : reutilise sans nouvel appel ===");
  const managedDir = path.join(TMP, "runtime", "java-runtime-beta", runtime.osKeys()[0], "java-runtime-beta");
  const managedBin = fakeJava(managedDir, "17.0.9");
  fs.writeFileSync(
    path.join(TMP, "runtime", "java-runtime-beta", runtime.osKeys()[0], "java-runtime-beta.evergreen.json"),
    JSON.stringify({ component: "java-runtime-beta", version: "17.0.9", bin: managedBin, manifestSha1: "x" })
  );
  ensureCalls = [];
  r = await launcher.resolveJava({ dataDir: TMP, autoJava: true }, vj("java-runtime-beta", 17), () => {});
  ok(r.source === "gere", "source : " + r.source);
  ok(r.bin === managedBin, "binaire gere reutilise");
  ok(ensureCalls.length === 0, "ensureRuntime non rappele");

  console.log("\n=== 7. Automatique desactive : Java du systeme, sinon erreur ===");
  ensureCalls = [];
  r = await launcher.resolveJava({ dataDir: TMP, autoJava: false }, vj("java-runtime-gamma", 17), () => {});
  ok(ensureCalls.length === 0, "aucun telechargement quand l'automatique est coupe");
  ok(r.source === "systeme" && r.major === 21, "repli sur Java 21 du systeme : " + r.source + "/" + r.major);

  console.log("\n=== 8. Automatique coupe et Java trop ancien : erreur explicite ===");
  process.env.JAVA_HOME = path.join(TMP, "manuel"); // Java 11
  threw = null;
  try {
    await launcher.resolveJava({ dataDir: TMP, autoJava: false }, vj("java-runtime-delta", 21), () => {});
  } catch (e) { threw = e.message; }
  ok(threw && /requiert Java 21/.test(threw), "message : " + (threw || "aucun").slice(0, 80));

  console.log("\n=== 9. Aucun Java du tout et automatique coupe ===");
  delete process.env.JAVA_HOME;
  threw = null;
  try {
    await launcher.resolveJava({ dataDir: TMP, autoJava: false }, vj("java-runtime-delta", 21), () => {});
  } catch (e) { threw = e.message; }
  ok(threw && /introuvable/.test(threw), "message : " + (threw || "aucun").slice(0, 70));

  console.log("\n=== 10. Version sans champ javaVersion (anciens fichiers) ===");
  process.env.JAVA_HOME = path.join(TMP, "sys21");
  ensureCalls = [];
  r = await launcher.resolveJava({ dataDir: TMP, autoJava: true }, {}, () => {});
  ok(r !== null, "resolution aboutit malgre l'absence de javaVersion");
  ok(ensureCalls.length === 0, "pas de composant a telecharger : repli sur le systeme");

  if (savedHome === undefined) delete process.env.JAVA_HOME; else process.env.JAVA_HOME = savedHome;
  process.env.PATH = savedPath;
  launcher.WINDOWS_JAVA_ROOTS.push(...savedRoots);
  fs.rmSync(TMP, { recursive: true, force: true });

  console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
  process.exitCode = fails ? 1 : 0;
})();
