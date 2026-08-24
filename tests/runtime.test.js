/* Test de runtime.js avec des manifestes simules.
   Verifie la selection du composant, l'arborescence produite, le marqueur
   d'installation et le fait qu'un second appel ne retelecharge rien. */

const fs = require("fs");
const os = require("os");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const rt = require(ROOT + "/runtime.js");

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "egjava-"));
let fails = 0;
const ok = (cond, label) => { console.log((cond ? "  ok   " : "  ECHEC") + "  " + label); if (!cond) fails++; };

/* --- Manifestes simules ------------------------------------------------ */

const ALL = {
  "windows-x64": {
    "jre-legacy": [{ manifest: { sha1: "aaa111", url: "https://piston-meta.mojang.com/v1/packages/aaa111/manifest.json" }, version: { name: "8u51" } }],
    "java-runtime-delta": [{ manifest: { sha1: "ddd444", url: "https://piston-meta.mojang.com/v1/packages/ddd444/manifest.json" }, version: { name: "21.0.7" } }],
    "java-runtime-epsilon": [{ manifest: { sha1: "eee555", url: "https://piston-meta.mojang.com/v1/packages/eee555/manifest.json" }, version: { name: "25.0.1" } }],
  },
  "windows-arm64": {
    "jre-legacy": [],                        // absent : doit basculer sur windows-x64
    "java-runtime-delta": [{ manifest: { sha1: "arm777", url: "https://piston-meta.mojang.com/v1/packages/arm777/manifest.json" }, version: { name: "21.0.7-arm" } }],
  },
  "mac-os-arm64": { "jre-legacy": [] },
  "mac-os":       { "jre-legacy": [{ manifest: { sha1: "mac888", url: "https://piston-meta.mojang.com/v1/packages/mac888/manifest.json" }, version: { name: "8u74" } }] },
  linux: {}, "linux-i386": {}, "windows-x86": {},
};

const MANIFEST = {
  files: {
    "bin":                  { type: "directory" },
    "bin/javaw.exe":        { type: "file", executable: true,  downloads: { raw: { sha1: "h1", size: 10, url: "https://piston-data.mojang.com/v1/objects/h1/javaw.exe" } } },
    "bin/java.exe":         { type: "file", executable: true,  downloads: { raw: { sha1: "h2", size: 10, url: "https://piston-data.mojang.com/v1/objects/h2/java.exe" } } },
    "lib/modules":          { type: "file", executable: false, downloads: { raw: { sha1: "h3", size: 99, url: "https://piston-data.mojang.com/v1/objects/h3/modules" } } },
    "legal/LICENSE":        { type: "file", executable: false, downloads: { raw: { sha1: "h4", size: 5,  url: "https://piston-data.mojang.com/v1/objects/h4/LICENSE" } } },
    "extra/deep/nested.so": { type: "file", executable: false, downloads: { raw: { sha1: "h5", size: 7,  url: "https://piston-data.mojang.com/v1/objects/h5/nested.so" } } },
    "bin/alias":            { type: "link", target: "javaw.exe" },
  },
};

/* Un binaire enfoui plus profond ne doit pas etre prefere au principal. */
const MANIFEST_MAC = {
  files: {
    "jre.bundle/Contents/Home/bin/java": { type: "file", executable: true, downloads: { raw: { sha1: "m1", size: 10, url: "https://piston-data.mojang.com/v1/objects/m1/java" } } },
    "jre.bundle/Contents/Home/lib/x/y/bin/java": { type: "file", executable: true, downloads: { raw: { sha1: "m2", size: 10, url: "https://piston-data.mojang.com/v1/objects/m2/java" } } },
  },
};

/* --- Dependances simulees ---------------------------------------------- */

let jsonCalls = [];
let fileCalls = [];

function makeDeps(manifest) {
  return {
    getJson: async (url) => {
      jsonCalls.push(url);
      if (url === rt.ALL_RUNTIMES_URL) return ALL;
      return manifest;
    },
    ensureFile: async (url, dest, sha1, size) => {
      fileCalls.push({ url, dest, sha1, size });
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, "x".repeat(size || 1));
      return { downloaded: true, verified: true };
    },
  };
}

/* --- Deroulement ------------------------------------------------------- */

(async () => {
  console.log("\n=== Cles systeme ===");
  const keys = rt.osKeys();
  ok(Array.isArray(keys) && keys.length > 0, "cles systeme non vides : " + keys.join(" > "));

  /* On force la plateforme sur windows-x64 pour un test deterministe. */
  const realPlatform = process.platform;
  const realArch = process.arch;
  Object.defineProperty(process, "platform", { value: "win32", configurable: true });
  Object.defineProperty(process, "arch", { value: "x64", configurable: true });

  console.log("\n=== Installation (windows-x64, java-runtime-delta) ===");
  jsonCalls = []; fileCalls = [];
  const progress = [];
  const r1 = await rt.ensureRuntime(makeDeps(MANIFEST), TMP, "java-runtime-delta", (p) => progress.push(p));

  ok(jsonCalls[0] === rt.ALL_RUNTIMES_URL, "manifeste racine consulte en premier");
  ok(jsonCalls[1].includes("ddd444"), "manifeste du bon composant recupere");
  ok(fileCalls.length === 5, "5 fichiers telecharges (les repertoires et liens exclus) : " + fileCalls.length);
  ok(fileCalls.every((c) => c.sha1), "chaque telechargement passe une empreinte SHA-1");
  ok(fileCalls.every((c) => new URL(c.url).hostname === "piston-data.mojang.com"), "tous depuis piston-data.mojang.com");

  ok(r1.bin.endsWith(path.join("bin", "javaw.exe")), "binaire retenu : javaw.exe et non java.exe");
  ok(fs.existsSync(r1.bin), "le binaire existe sur le disque");
  ok(r1.version === "21.0.7", "version remontee : " + r1.version);
  ok(fs.existsSync(path.join(TMP, "runtime", "java-runtime-delta", "windows-x64", "java-runtime-delta", "extra", "deep", "nested.so")),
     "les sous-repertoires profonds sont crees");

  const pcts = progress.map((p) => p.pct);
  ok(pcts.every((p, i) => i === 0 || p >= pcts[i - 1]), "progression monotone");
  ok(Math.max(...pcts) <= 92, "progression bornee a 92 % : " + Math.max(...pcts));
  ok(progress.length < 40, "messages de progression limites : " + progress.length);

  console.log("\n=== Second appel : rien a retelecharger ===");
  jsonCalls = []; fileCalls = [];
  const r2 = await rt.ensureRuntime(makeDeps(MANIFEST), TMP, "java-runtime-delta", () => {});
  ok(fileCalls.length === 0, "aucun fichier retelecharge");
  ok(jsonCalls.length === 1, "seul le manifeste racine est reconsulte (verification d'empreinte)");
  ok(r2.bin === r1.bin, "meme binaire renvoye");

  console.log("\n=== Manifeste modifie cote Mojang : reinstallation ===");
  const stampPath = path.join(TMP, "runtime", "java-runtime-delta", "windows-x64", "java-runtime-delta.evergreen.json");
  const stamp = JSON.parse(fs.readFileSync(stampPath, "utf8"));
  stamp.manifestSha1 = "empreinte-perimee";
  fs.writeFileSync(stampPath, JSON.stringify(stamp));
  fileCalls = [];
  await rt.ensureRuntime(makeDeps(MANIFEST), TMP, "java-runtime-delta", () => {});
  ok(fileCalls.length === 5, "empreinte differente : les fichiers sont revalides");

  console.log("\n=== installedRuntime / listInstalled / diskUsage ===");
  const found = rt.installedRuntime(TMP, "java-runtime-delta");
  ok(found && found.bin === r1.bin, "installedRuntime retrouve l'installation");
  ok(rt.installedRuntime(TMP, "java-runtime-gamma") === null, "composant absent : renvoie null");
  const list = rt.listInstalled(TMP);
  ok(list.length === 1 && list[0].component === "java-runtime-delta", "listInstalled : " + JSON.stringify(list.map((x) => x.component)));
  ok(rt.diskUsage(TMP) > 0, "diskUsage non nul : " + rt.diskUsage(TMP) + " octets");

  console.log("\n=== Repli de cle systeme (Windows ARM, jre-legacy absent) ===");
  Object.defineProperty(process, "arch", { value: "arm64", configurable: true });
  fileCalls = [];
  const rArm = await rt.ensureRuntime(makeDeps(MANIFEST), TMP, "jre-legacy", () => {});
  ok(rArm.version === "8u51", "bascule sur windows-x64 quand l'ARM natif manque : " + rArm.version);
  ok(rArm.bin.includes("windows-x64"), "installe sous la cle de repli");

  console.log("\n=== macOS Apple Silicon : Java 8 via la variante Intel ===");
  Object.defineProperty(process, "platform", { value: "darwin", configurable: true });
  const rMac = await rt.ensureRuntime(makeDeps(MANIFEST_MAC), TMP, "jre-legacy", () => {});
  ok(rMac.bin.includes("mac-os") && !rMac.bin.includes("mac-os-arm64"), "repli mac-os-arm64 vers mac-os");
  ok(rMac.bin.endsWith(path.join("Contents", "Home", "bin", "java")),
     "binaire le moins profond choisi : " + rMac.bin.split("jre.bundle")[1]);

  console.log("\n=== Composant introuvable ===");
  Object.defineProperty(process, "platform", { value: "linux", configurable: true });
  Object.defineProperty(process, "arch", { value: "x64", configurable: true });
  let threw = null;
  try { await rt.ensureRuntime(makeDeps(MANIFEST), TMP, "java-runtime-delta", () => {}); }
  catch (e) { threw = e.message; }
  ok(threw && /ne publie pas/.test(threw), "erreur explicite : " + (threw || "aucune"));

  Object.defineProperty(process, "platform", { value: realPlatform, configurable: true });
  Object.defineProperty(process, "arch", { value: realArch, configurable: true });

  fs.rmSync(TMP, { recursive: true, force: true });
  console.log("\n=== Chemins du manifeste : traversee de repertoire ===");
  {
    /* Les noms de fichiers viennent d'un document distant. Passes tels quels
       a path.join, un nom contenant « ../ » ecrit hors du dossier de
       destination — jusqu'a n'importe ou sur le disque. La liste blanche
       d'hotes rend l'exploitation difficile, pas impossible. */
    const src = fs.readFileSync(ROOT + "/runtime.js", "utf8");
    const m = src.match(/function safeJoin\(root, name\)\s*\{[\s\S]*?\n\}/);
    ok(m !== null, "safeJoin present dans runtime.js");

    if (m) {
      const safeJoin = new Function("path", "return " + m[0])(path);
      const root = "/tmp/runtime/delta";

      const dangereux = ["../../../evil", "bin/../../../evil", "/etc/passwd",
                         "..", "", null, "../delta-evil/x"];
      for (const n of dangereux) {
        ok(safeJoin(root, n) === null,
           "refuse : " + JSON.stringify(n));
      }

      const resolvedRoot = path.resolve(root);
      const legitimes = ["bin/java.exe", "lib/modules", "a/b/c/d.so", "./bin/java"];
      for (const n of legitimes) {
        const r = safeJoin(root, n);
        ok(r !== null && r.startsWith(resolvedRoot),
           "accepte : " + n);
      }
    }

    // Les trois points d'ecriture doivent tous passer par safeJoin.
    const writes = src.match(/path\.join\(root, name\)/g) || [];
    ok(writes.length === 0,
       "aucun path.join(root, name) direct ne subsiste" +
       (writes.length ? " — " + writes.length + " restant(s)" : ""));

    ok(src.includes("safeJoin(path.dirname(dest), f.target)"),
       "la cible des liens symboliques est verifiee aussi");
  }

  console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
  process.exitCode = fails ? 1 : 0;
})();
