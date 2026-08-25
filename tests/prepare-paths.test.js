/* Chemins issus d'un profil de version : rien ne doit pouvoir sortir du
   dossier de destination.

   Le launcher lit en priorite le profil pose dans versions/ SANS verifier
   son empreinte (resolveVersionJson) — c'est indispensable pour les profils
   de modding, qui ne figurent a aucun manifeste officiel. Le contenu de ce
   fichier n'est donc pas digne de confiance : un « ../ » dans le champ
   `path` d'une bibliotheque, ou dans une cle de l'index des ressources,
   ecrivait jusqu'ici n'importe ou sur le disque de l'utilisateur, avec un
   contenu que le meme profil designe.

   runtime.js se protegeait deja (safeJoin) pour les runtimes Java ; ces
   tests etendent la meme garantie a prepare(). */

const fs = require("fs");
const os = require("os");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");

const launcher = require(ROOT + "/launcher.js");
const { safeJoin } = require(ROOT + "/runtime.js");

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "egpath-"));
let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

console.log("\n--- safeJoin, la garde partagee ---");

const root = path.join(TMP, "libraries");

ok(safeJoin(root, "net/x/1.0/x.jar") === path.join(root, "net/x/1.0/x.jar"),
   "un chemin relatif normal est accepte tel quel");
ok(safeJoin(root, "../../evil.jar") === null,
   "une remontee est refusee");
ok(safeJoin(root, "a/../../../evil.jar") === null,
   "une remontee au milieu du chemin est refusee");
ok(safeJoin(root, path.resolve(TMP, "evil.jar")) === null,
   "un chemin absolu est refuse");
ok(safeJoin(root, "") === null, "un nom vide est refuse");
ok(safeJoin(root, null) === null, "un nom absent est refuse");

/* Un dossier voisin dont le nom commence comme la racine ne doit pas
   passer : « libraries-evil » n'est pas sous « libraries ». */
ok(safeJoin(root, "../libraries-evil/x.jar") === null,
   "un dossier voisin au prefixe commun est refuse");

console.log("\n--- Coordonnees Maven (bibliotheques Fabric) ---");

/* Fabric et LegacyFabric declarent leurs bibliotheques au format Maven
   (« groupe:artefact:version » + depot), sans bloc `downloads`. Faute de
   savoir le lire, prepare() les ignorait purement et simplement : ni
   telechargees, ni ajoutees au classpath. Le profil s'installait sans
   erreur, puis le lancement echouait sur la classe principale de Fabric. */
{
  const { mavenPath } = launcher;

  ok(mavenPath("net.fabricmc:fabric-loader:0.16.9")
       === "net/fabricmc/fabric-loader/0.16.9/fabric-loader-0.16.9.jar",
     "coordonnee simple");
  ok(mavenPath("org.ow2.asm:asm:9.6:sources")
       === "org/ow2/asm/asm/9.6/asm-9.6-sources.jar",
     "classifieur pris en compte");
  ok(mavenPath("net.fabricmc:intermediary:1.21@json")
       === "net/fabricmc/intermediary/1.21/intermediary-1.21.json",
     "extension apres @ prise en compte");

  ok(mavenPath("pas-des-coordonnees") === null, "chaine sans deux-points refusee");
  ok(mavenPath("a:b") === null, "coordonnee incomplete refusee");
  ok(mavenPath("") === null, "chaine vide refusee");
  ok(mavenPath(null) === null, "valeur absente refusee");

  /* Le resultat sert de chemin de fichier : une remontee n'y a rien a faire.
     joinOrThrow rattraperait le cas, mais autant refuser en amont. */
  ok(mavenPath("../evil:x:1") === null, "remontee dans le groupe refusee");
  ok(mavenPath("a:b:../../etc") === null, "remontee dans la version refusee");
  ok(mavenPath("a/b:c:1") === null, "separateur de chemin dans le groupe refuse");
}

console.log("\n--- prepare() refuse un profil qui sort du dossier ---");

/* On construit un vrai dossier de jeu avec un profil local hostile. Aucun
   telechargement n'a lieu : prepare() doit s'arreter sur le chemin, avant
   la moindre requete reseau. */
function gameDirWithProfile(id, profile) {
  const gameDir = fs.mkdtempSync(path.join(TMP, "game-"));
  const dir = path.join(gameDir, "versions", id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, id + ".json"), JSON.stringify(profile));

  /* Le jar client est traite avant les bibliotheques. On le pose deja en
     place, et le profil ne declare ni empreinte ni taille pour lui :
     ensureFile rend alors la main sans rien telecharger. Ces tests portent
     sur la resolution des chemins, pas sur le reseau — ils doivent passer
     sur une machine hors ligne. */
  fs.writeFileSync(path.join(dir, id + ".jar"), "faux client");
  return gameDir;
}

async function refuse(label, profile) {
  const gameDir = gameDirWithProfile("piege", profile);
  try {
    await launcher.prepare(gameDir, "piege", () => {});
    ok(false, label + " — prepare() a accepte le profil");
  } catch (e) {
    const parleDeChemin = /[Cc]hemin refuse|Empreinte de ressource invalide/.test(e.message);
    ok(parleDeChemin, label + (parleDeChemin ? "" : " — refuse, mais pour une autre raison : " + e.message));
  }

  /* La garantie qui compte vraiment : rien n'a ete ecrit hors du dossier. */
  ok(!fs.existsSync(path.join(TMP, "evasion.jar")),
     label + " — aucun fichier ecrit hors du dossier de jeu");
}

/* Sans empreinte ni taille : le jar deja pose par gameDirWithProfile suffit
   a ensureFile, qui n'ouvre aucune connexion. Seule la garde de chemin peut
   donc arreter le traitement. */
const clientOk = {
  client: { url: "https://piston-data.mojang.com/v1/objects/aaaa/client.jar" },
};

(async () => {
  await refuse("bibliotheque qui remonte hors de libraries/", {
    id: "piege",
    mainClass: "net.minecraft.client.main.Main",
    downloads: clientOk,
    libraries: [{
      name: "evil:evil:1.0",
      downloads: {
        artifact: {
          path: "../../../../evasion.jar",
          url: "https://repo1.maven.org/maven2/evil/evil/1.0/evil.jar",
          sha1: "b".repeat(40),
          size: 1,
        },
      },
    }],
  });

  await refuse("index des ressources dont l'identifiant remonte", {
    id: "piege",
    mainClass: "net.minecraft.client.main.Main",
    downloads: clientOk,
    libraries: [],
    assetIndex: {
      id: "../../../../evasion",
      url: "https://piston-meta.mojang.com/v1/packages/cccc/idx.json",
      sha1: "c".repeat(40),
      size: 1,
    },
  });

  console.log(
    fails === 0
      ? "\nTous les chemins hostiles sont refuses.\n"
      : "\n" + fails + " echec(s).\n");

  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch {}
  process.exit(fails === 0 ? 0 : 1);
})();
