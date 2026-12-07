/* Tests du gestionnaire de shaders, sur un vrai systeme de fichiers dans un
   dossier temporaire. C'est de la manipulation de fichiers : la simuler
   n'apprendrait rien sur ce qui compte reellement — les cas ou le dossier
   n'existe pas, ou le fichier est malforme, ou un nom tente de sortir du
   dossier. */

const fs = require("fs");
const os = require("os");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");

const { ShaderManager } = require(ROOT + "/core/ShaderManager");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };
const quiet = { info() {}, warn() {}, error() {} };

function freshGameDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "egshader-"));
  return dir;
}

(() => {

  /* ================================================================== */
  console.log("\n=== Dossier absent : aucun plantage ===");
  {
    const dir = freshGameDir();
    const sm = new ShaderManager(dir, quiet);

    ok(Array.isArray(sm.list()) && sm.list().length === 0,
       "liste vide quand shaderpacks/ n'existe pas");

    const st = sm.status();
    ok(st.missing.includes("Fabric"), "Fabric signale manquant");
    ok(st.missing.includes("Iris"), "Iris signale manquant");
    ok(st.current.enabled === false, "shaders eteints par defaut");

    fs.rmSync(dir, { recursive: true, force: true });
  }

  /* ================================================================== */
  console.log("\n=== Detection dans le dossier mods ===");
  {
    const dir = freshGameDir();
    fs.mkdirSync(path.join(dir, "mods"), { recursive: true });
    fs.mkdirSync(path.join(dir, "versions", "1.21.1-fabric"), { recursive: true });

    fs.writeFileSync(path.join(dir, "mods", "iris-mc1.21.1-1.7.0.jar"), "x");
    fs.writeFileSync(path.join(dir, "mods", "sodium-fabric-0.5.jar"), "x");
    fs.writeFileSync(path.join(dir, "mods", "evergreen-mods-1.21.1.jar"), "x");

    const sm = new ShaderManager(dir, quiet);
    const d = sm.detect();

    ok(d.irisFound, "Iris detecte : " + d.irisFile);
    ok(d.sodiumFound, "Sodium detecte");
    ok(d.fabricLoaderFound, "Fabric detecte via versions/");
    ok(d.missing.length === 0, "rien ne manque : " + JSON.stringify(d.missing));

    // Sans Sodium, Iris tourne mais mal : cela doit etre signale.
    fs.rmSync(path.join(dir, "mods", "sodium-fabric-0.5.jar"));
    const d2 = new ShaderManager(dir, quiet).detect();
    ok(d2.missing.some((m) => m.includes("Sodium")),
       "Sodium recommande signale : " + JSON.stringify(d2.missing));

    fs.rmSync(dir, { recursive: true, force: true });
  }

  /* ================================================================== */
  console.log("\n=== Liste des packs ===");
  {
    const dir = freshGameDir();
    const packs = path.join(dir, "shaderpacks");
    fs.mkdirSync(packs, { recursive: true });

    fs.writeFileSync(path.join(packs, "BSL_v8.zip"), "x".repeat(500));
    fs.writeFileSync(path.join(packs, "Complementary.zip"), "x".repeat(300));

    // Pack decompresse : un dossier contenant shaders/
    fs.mkdirSync(path.join(packs, "MonPackDev", "shaders"), { recursive: true });

    // Dossier sans shaders/ : ce n'est pas un pack
    fs.mkdirSync(path.join(packs, "notes"), { recursive: true });

    // Fichiers systeme a ignorer
    fs.writeFileSync(path.join(packs, ".DS_Store"), "x");
    fs.writeFileSync(path.join(packs, "lisezmoi.txt"), "x");

    const sm = new ShaderManager(dir, quiet);
    const list = sm.list();

    ok(list.length === 3, "3 packs reconnus : " + list.map((p) => p.name).join(", "));
    ok(list.some((p) => p.name === "MonPackDev" && p.kind === "dossier"),
       "pack decompresse reconnu");
    ok(!list.some((p) => p.name === "notes"), "dossier sans shaders/ ignore");
    ok(!list.some((p) => p.name === ".DS_Store"), "fichier systeme ignore");
    ok(!list.some((p) => p.name === "lisezmoi.txt"), "fichier non-zip ignore");

    const bsl = list.find((p) => p.name === "BSL_v8.zip");
    ok(bsl.label === "BSL_v8", "libelle sans extension : " + bsl.label);
    ok(bsl.size === 500, "taille lue : " + bsl.size);

    fs.rmSync(dir, { recursive: true, force: true });
  }

  /* ================================================================== */
  console.log("\n=== Configuration Iris : preservation des cles ===");
  {
    const dir = freshGameDir();
    fs.mkdirSync(path.join(dir, "config"), { recursive: true });
    fs.mkdirSync(path.join(dir, "shaderpacks"), { recursive: true });
    fs.writeFileSync(path.join(dir, "shaderpacks", "BSL.zip"), "x");

    // Configuration existante avec des cles qu'on ne gere pas
    fs.writeFileSync(path.join(dir, "config", "iris.properties"),
      "# reglages du joueur\n"
      + "maxShadowRenderDistance=32\n"
      + "enableDebugOptions=false\n"
      + "shaderPack=AncienPack\n"
      + "enableShaders=false\n");

    const sm = new ShaderManager(dir, quiet);

    const before = sm.readConfig();
    ok(before.maxShadowRenderDistance === "32", "cle non geree lue");

    const r = sm.select("BSL.zip");
    ok(r.ok && r.enabled, "pack selectionne");

    const after = sm.readConfig();
    ok(after.shaderPack === "BSL.zip", "pack ecrit : " + after.shaderPack);
    ok(after.enableShaders === "true", "shaders actives");
    ok(after.maxShadowRenderDistance === "32",
       "cle non geree PRESERVEE : " + after.maxShadowRenderDistance);
    ok(after.enableDebugOptions === "false", "seconde cle non geree preservee");

    const cur = sm.current();
    ok(cur.enabled && cur.pack === "BSL.zip", "etat courant coherent");

    // Extinction
    sm.select(null);
    ok(sm.current().enabled === false, "shaders eteints");
    ok(sm.readConfig().shaderPack === "BSL.zip",
       "le pack reste memorise apres extinction (rallumer le retrouve)");

    fs.rmSync(dir, { recursive: true, force: true });
  }

  /* ================================================================== */
  console.log("\n=== Refus des noms hors du dossier ===");
  {
    const dir = freshGameDir();
    fs.mkdirSync(path.join(dir, "shaderpacks"), { recursive: true });
    fs.writeFileSync(path.join(dir, "shaderpacks", "Vrai.zip"), "x");

    // Fichier sensible hors du dossier des packs
    fs.writeFileSync(path.join(dir, "secret.txt"), "contenu");

    const sm = new ShaderManager(dir, quiet);

    const attempts = [
      "../secret.txt",
      "../../etc/passwd",
      "..\\secret.txt",
      "/etc/passwd",
      "Vrai.zip/../../secret.txt",
    ];

    let allRejected = true;
    for (const a of attempts) {
      const sel = sm.select(a);
      const rem = sm.remove(a);
      if (sel.ok || rem.ok) allRejected = false;
    }
    ok(allRejected, "toutes les tentatives de traversee refusees");
    ok(fs.existsSync(path.join(dir, "secret.txt")),
       "le fichier hors dossier n'a pas ete supprime");

    // Le pack legitime, lui, fonctionne
    ok(sm.select("Vrai.zip").ok, "un vrai pack reste selectionnable");

    fs.rmSync(dir, { recursive: true, force: true });
  }

  /* ================================================================== */
  console.log("\n=== Suppression ===");
  {
    const dir = freshGameDir();
    const packs = path.join(dir, "shaderpacks");
    fs.mkdirSync(packs, { recursive: true });
    fs.writeFileSync(path.join(packs, "AVirer.zip"), "x");
    fs.mkdirSync(path.join(packs, "DossierPack", "shaders"), { recursive: true });

    const sm = new ShaderManager(dir, quiet);
    ok(sm.list().length === 2, "2 packs avant suppression");

    ok(sm.remove("AVirer.zip").ok, "zip supprime");
    ok(sm.remove("DossierPack").ok, "dossier supprime");
    ok(sm.list().length === 0, "plus aucun pack");
    ok(!sm.remove("Inexistant.zip").ok, "pack inconnu refuse");

    fs.rmSync(dir, { recursive: true, force: true });
  }

  /* ================================================================== */
  console.log("\n=== Configuration malformee ===");
  {
    const dir = freshGameDir();
    fs.mkdirSync(path.join(dir, "config"), { recursive: true });
    fs.writeFileSync(path.join(dir, "config", "iris.properties"),
      "ligne sans egal\n= valeur sans cle\n#commentaire\n\n  cle  =  valeur  \n"
      + "qualite:haute\nlongue=debut\\\n  suite\napres=garde-moi\n");

    const sm = new ShaderManager(dir, quiet);
    const props = sm.readConfig();

    ok(props.cle === "valeur", "espaces autour de la cle et de la valeur retires");
    ok(!("" in props), "aucune cle vide : " + JSON.stringify(props));

    /* « ligne sans egal » n'etait PAS une ligne sans separateur.
     *
     * Ce bloc affirmait qu'elle etait ignoree, et comptait une seule cle
     * retenue. C'etait un malentendu sur le format : en .properties,
     * l'ESPACE est un separateur au meme titre que « = » et « : ». Java — et
     * donc Iris — lit cette ligne comme la cle « ligne » valant « sans
     * egal ». La jeter perdrait un reglage que le moteur de rendu honore.
     *
     * Le test encodait donc l'ancienne limitation de readConfig, qui ne
     * connaissait que « = », et il la protegeait. */
    ok(props.ligne === "sans egal",
       "l'espace est un separateur, comme Iris le lit : "
         + JSON.stringify(props.ligne));

    /* Les deux-points aussi. Cette cle disparaissait purement et
       simplement — y compris a la reecriture, alors que writeConfig promet
       de preserver ce qu'il ne gere pas. */
    ok(props.qualite === "haute", "les deux-points separent aussi");

    /* Une ligne terminee par une barre oblique inverse se CONTINUE sur la
       suivante, dont l'espace de tete appartient a la mise en page. */
    ok(props.longue === "debutsuite",
       "une valeur sur deux lignes est recollee : " + JSON.stringify(props.longue));

    /* Et le plus grave : la cle qui SUIVAIT une continuation mal lue. La
       valeur gardait une barre orpheline, qui faisait de la ligne suivante
       sa continuation a la reecriture — « shaderPack » disparaissait du
       fichier, et le pack du joueur se reinitialisait sans message. */
    ok(props.apres === "garde-moi", "et la cle suivante survit");

    /* L'ALLER-RETOUR, qui est la propriete qui compte.
     *
     * writeConfig promet de preserver les cles qu'il ne gere pas. On le
     * verifie de la seule facon qui vaille : on ecrit, on relit, et on
     * compare. Une lecture juste suivie d'une ecriture fautive produit la
     * meme corruption qu'avant — c'est la symetrie qu'il faut tenir, pas
     * chacune des deux moities. */
    sm.writeConfig({ enableShaders: "false" });
    const relus = sm.readConfig();

    for (const [cle, attendu] of Object.entries(props)) {
      ok(relus[cle] === attendu,
         "aller-retour de « " + cle + " » : " + JSON.stringify(relus[cle]));
    }
    ok(relus.enableShaders === "false", "et la cle ecrite vaut ce qu'on a mis");

    /* Aucune barre oblique inverse orpheline en fin de ligne : c'est elle
       qui transformait la cle suivante en continuation, et faisait
       disparaitre shaderPack du fichier. */
    const brut = fs.readFileSync(path.join(dir, "config", "iris.properties"), "utf8");
    const pendantes = brut.split(/\r?\n/)
      .filter((l) => /(^|[^\\])(\\\\)*\\$/.test(l));
    ok(pendantes.length === 0,
       pendantes.length === 0
         ? "aucune ligne ne se termine par une continuation"
         : "continuation pendante : " + JSON.stringify(pendantes));

    fs.rmSync(dir, { recursive: true, force: true });
  }

  /* ================================================================== */
  console.log("\n=== Une clef du fichier reste une clef ===");
  {
    /* L'en-tete que ce module ECRIT dans iris.properties promet que « les
       cles non gerees par le launcher sont preservees ». Elle etait fausse
       pour une clef precise.

       `props["__proto__"] = "..."` sur un objet ordinaire ne range rien : le
       setter herite d'Object.prototype refuse une chaine et l'ignore en
       silence. La clef manquait donc a la carte, et `writeConfig` — qui
       reecrit le fichier ENTIER depuis cette carte — supprimait la ligne.

       Aucun pack de shaders ne nomme ainsi une option. Mais ce module a
       justement ete corrige pour avoir pu produire un fichier sans
       `shaderPack` : un ecrivain qui perd ce qu'il n'a pas compris est le
       defaut dont on se garde ici, et il restait une porte. */
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "eg-shader-proto-"));
    const sm = new ShaderManager(dir, quiet);
    fs.mkdirSync(path.dirname(sm.configPath), { recursive: true });
    fs.writeFileSync(sm.configPath,
      "shaderPack=BSL\n__proto__=garde-moi\nconstructor=aussi\n"
      + "enableShaders=true\n");

    const props = sm.readConfig();
    ok(Object.keys(props).join(",")
       === "shaderPack,__proto__,constructor,enableShaders",
       "les quatre clefs sont lues, dans l'ordre du fichier : "
       + Object.keys(props).join(","));
    ok(props["__proto__"] === "garde-moi",
       "et celle-la porte sa valeur, pas un prototype : "
       + JSON.stringify(props["__proto__"]));

    sm.writeConfig({ enableShaders: "false" });
    const apres = fs.readFileSync(sm.configPath, "utf8");

    ok(/^__proto__=garde-moi$/m.test(apres),
       "la ligne survit a la reecriture : " + JSON.stringify(apres));
    ok(/^constructor=aussi$/m.test(apres), "celle-ci aussi");
    ok(/^shaderPack=BSL$/m.test(apres), "et le pack n'a pas bouge");
    ok(/^enableShaders=false$/m.test(apres), "le patch demande est applique");

    /* Rien ne doit avoir atteint le prototype commun : une regression ici
       donnerait a tout objet du processus une propriete « garde-moi ». */
    ok(({}).shaderPack === undefined && !("garde-moi" in {}),
       "et Object.prototype est intact");

    fs.rmSync(dir, { recursive: true, force: true });
  }

  console.log("\n=== Non-ASCII echappe en \\uXXXX, commentaire sans continuation ===");
  {
    const dir = freshGameDir();
    fs.mkdirSync(path.join(dir, "config"), { recursive: true });
    const cfg = path.join(dir, "config", "iris.properties");

    /* Un commentaire qui finit par une barre ne doit pas avaler la ligne
       suivante. */
    fs.writeFileSync(cfg, "# chemin C:\\\nshaderPack=BSL\nenableShaders=true\n");
    const sm = new ShaderManager(dir, quiet);
    ok(sm.readConfig().shaderPack === "BSL",
       "la cle qui suit un commentaire termine par une barre est lue");

    fs.mkdirSync(path.join(sm.packsDir, "Compl\u00e9mentaire", "shaders"), { recursive: true });
    ok(sm.select("Compl\u00e9mentaire").ok, "pack accentue selectionne");
    const brut = fs.readFileSync(cfg);
    ok(brut.every((o) => o < 0x80), "le fichier ecrit est en ASCII pur");
    ok(brut.toString("latin1").includes("shaderPack=Compl\\u00E9mentaire"),
       "l'accent est ecrit \\u00E9");
    ok(sm.readConfig().shaderPack === "Compl\u00e9mentaire", "et se relit a l'identique");

    ok(ShaderManager._echapper("a#b!c", true) === "a\\#b\\!c",
       "diese et point d'exclamation echappes dans une cle");
    fs.rmSync(dir, { recursive: true, force: true });
  }

  console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
  process.exitCode = fails ? 1 : 0;
})();
