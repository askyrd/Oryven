/**
 * Le depot du skin : ce qu'il accepte, et surtout ce qu'il refuse.
 *
 * ------------------------------------------------------------------------
 * Pourquoi ce module merite ses propres gardes
 * ------------------------------------------------------------------------
 *
 * C'est la seule chose du launcher qui va CHERCHER un fichier sur le reseau
 * a partir d'une adresse lue dans config.json — un fichier que le joueur
 * peut editer et qu'un programme tiers peut reecrire. Sans liste d'hotes,
 * une adresse glissee la serait demandee a chaque lancement, depuis le
 * processus qui detient les jetons.
 *
 * Et ce qu'il recoit est ecrit dans le dossier de jeu, ou le mod le relit
 * et le passe au decodeur PNG du jeu. Un fichier qui n'est pas un skin n'a
 * donc rien a faire sur le disque.
 *
 * Aucun de ces tests ne touche au reseau : on verifie les refus, qui se
 * prononcent tous AVANT la moindre requete.
 */

const fs = require("fs");
const os = require("os");
const path = require("path");

const { SkinInstaller, HOTE_AUTORISE, TAILLE_MAX } = require("../core/SkinInstaller");
const { sansCommentaires } = require("./helpers/code-seul");

/* Le module sans ses commentaires : deux gardes portent sur sa FORME, et un
   commentaire qui cite le code a tester les ferait passer pour rien. */
const codeInstalleur = sansCommentaires(
  fs.readFileSync(path.join(__dirname, "..", "core", "SkinInstaller.js"), "utf8"));

let fails = 0;
const ok = (c, l) => {
  console.log((c ? "  ok   " : "  ECHEC") + "  " + l);
  if (!c) fails++;
};

const muet = { log() {}, warn() {}, error() {} };

function dossierTemporaire() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "eg-skin-"));
}

/** Un vrai en-tete PNG 64x64, assez pour la verification de format. */
function entetePng(largeur, hauteur) {
  const b = Buffer.alloc(64);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write("IHDR", 12, "ascii");
  b.writeUInt32BE(largeur, 16);
  b.writeUInt32BE(hauteur, 20);
  return b;
}

const verifierVrai = () => ({ ok: true, largeur: 64, hauteur: 64 });

(async () => {
  console.log("\n=== Un seul hote, et rien d'autre ===");
  {
    ok(HOTE_AUTORISE === "textures.minecraft.net",
       "l'hote autorise est celui que Mojang renvoie : " + HOTE_AUTORISE);

    const dir = dossierTemporaire();
    const inst = new SkinInstaller(dir, verifierVrai, muet);

    /* Chacune de ces adresses est refusee AVANT toute requete : si l'une
       passait, le launcher irait la chercher a chaque lancement. */
    const refusees = [
      "https://exemple.invalide/skin.png",
      "https://textures.minecraft.net.exemple.invalide/skin.png",
      "http://textures.minecraft.net/skin.png",
      "file:///C:/Windows/win.ini",
      "https://127.0.0.1:8787/v1/wallet",
      "pas une adresse",
    ];

    for (const url of refusees) {
      const r = await inst.write({ name: "Askyrd", uuid: "u", skinUrl: url });
      ok(r.ok === false,
         "refusee : " + url.slice(0, 54) + (r.error ? "  (" + r.error + ")" : ""));
      ok(!fs.existsSync(inst.fichierSkin),
         "  et rien n'a ete ecrit sur le disque");
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }

  console.log("\n=== Le profil part meme sans skin ===");
  {
    const dir = dossierTemporaire();
    const inst = new SkinInstaller(dir, verifierVrai, muet);

    /* Un compte hors-ligne n'a pas de skin a telecharger, et doit quand
       meme voir son nom : c'est le profil qui le porte. */
    const r = await inst.write({ name: "Askyrd", uuid: "abc", skinUrl: "" });
    ok(r.ok === true && r.pose === false, "hors-ligne : pose = false, mais ok");
    ok(fs.existsSync(inst.fichierProfil), "le profil est quand meme ecrit");

    const profil = JSON.parse(fs.readFileSync(inst.fichierProfil, "utf8"));
    ok(profil.nom === "Askyrd", "il porte le pseudo");
    ok(profil.variante === "classic", "et une variante par defaut sure");

    fs.rmSync(dir, { recursive: true, force: true });
  }

  console.log("\n=== Un skin d'un autre compte ne reste pas ===");
  {
    const dir = dossierTemporaire();
    const inst = new SkinInstaller(dir, verifierVrai, muet);
    fs.mkdirSync(inst.dossier, { recursive: true });
    fs.writeFileSync(inst.fichierSkin, entetePng(64, 64));

    /* Le laisser ferait porter a un joueur le skin du compte d'avant — le
       genre de detail dont on cherche longtemps l'explication. */
    await inst.write({ name: "Autre", uuid: "x", skinUrl: "" });
    ok(!fs.existsSync(inst.fichierSkin),
       "passer hors-ligne efface l'image du compte precedent");

    fs.rmSync(dir, { recursive: true, force: true });
  }

  console.log("\n=== Le format est juge avant l'ecriture ===");
  {
    /* On n'atteint pas le reseau ici : on verifie que la fonction de
       controle est bien CELLE qui garde le televersement, et qu'elle
       refuse ce qu'il faut. */
    const auth = require("../auth");
    ok(typeof auth.verifierSkinPng === "function",
       "la verification est partagee avec le televersement de skin");

    ok(auth.verifierSkinPng(entetePng(64, 64)).ok === true, "64x64 accepte");
    ok(auth.verifierSkinPng(entetePng(64, 32)).ok === true,
       "64x32 accepte (ancien format)");
    ok(auth.verifierSkinPng(entetePng(1024, 1024)).ok === false,
       "1024x1024 refuse — ce n'est pas un skin");
    ok(auth.verifierSkinPng(Buffer.from("GIF89a" + "x".repeat(40))).ok === false,
       "un fichier qui n'est pas un PNG est refuse");

    /* La borne est CONFRONTEE, pas recopiee.
     *
     * L'assertion portait son propre `512 * 1024`. Elle passait donc aussi
     * bien si les deux cotes valaient cette valeur que si le test etait le
     * seul des trois a la porter — et le jour ou la verification change de
     * borne, un test qui recopie l'ancienne ne prouve plus rien. */
    ok(TAILLE_MAX === auth.TAILLE_SKIN_MAX,
       "la reception s'arrete ou la verification refuse : "
       + (TAILLE_MAX / 1024) + " Kio des deux cotes");

    /* Et le nombre porte : un PNG de bon format mais trop lourd est refuse. */
    const enorme = Buffer.concat([entetePng(64, 64),
                                  Buffer.alloc(TAILLE_MAX, 0x42)]);
    const r = auth.verifierSkinPng(enorme);
    ok(r.ok === false && /volumineux/.test(r.motif || ""),
       "un PNG 64x64 au-dela de la borne est refuse : " + (r.motif || ""));

    /* Et elle est PRISE a la verification, pas recopiee. L'egalite ci-dessus
       passerait encore avec un litteral remis ici — tant qu'il vaut la meme
       chose. C'est le jour ou la borne change que la difference compte. */
    ok(/TAILLE_SKIN_MAX/.test(codeInstalleur),
       "l'installeur tient sa borne de la verification, il ne la recopie pas");
    ok(!/512\s*\*\s*1024/.test(codeInstalleur),
       "et ne porte aucun litteral de taille");
  }

  console.log("\n=== Un telechargement manque ne se fait pas passer pour un cache ===");
  {
    /* Le defaut le plus couteux de ce module, et le moins visible.
     *
     * `profil.json` porte la source de l'image, et sert de cache : si elle
     * n'a pas change, on ne retelecharge pas. Elle etait ecrite avec
     * l'adresse DEMANDEE, avant le telechargement. Un reseau coupe au moment
     * precis d'un changement de skin laissait donc un profil qui annoncait la
     * nouvelle image et un fichier qui portait l'ancienne — et au lancement
     * suivant le cache repondait « deja pose ». Le joueur gardait son ancien
     * skin dans tous les ecrans EverGreen, sans rien pour l'expliquer, jusqu'au
     * changement de skin suivant.
     *
     * Aucune requete ici : l'adresse neuve est sur un hote refuse, donc
     * l'echec se prononce avant la moindre connexion. C'est le MEME chemin
     * d'echec qu'un reseau coupe. */
    const d = dossierTemporaire();
    const inst = new SkinInstaller(d, verifierVrai, muet);
    const posee = "https://textures.minecraft.net/texture/aaa";
    const neuve = "https://exemple.invalid/texture/bbb";

    fs.mkdirSync(inst.dossier, { recursive: true });
    fs.writeFileSync(inst.fichierSkin, entetePng(64, 64));
    fs.writeFileSync(inst.fichierProfil,
      JSON.stringify({ nom: "Askyrd", source: posee }), "utf8");

    const premier = await inst.write({ name: "Askyrd", skinUrl: neuve });
    ok(premier.ok === false, "le changement echoue, comme attendu");

    const profil = JSON.parse(fs.readFileSync(inst.fichierProfil, "utf8"));
    ok(profil.source === posee,
       "le profil nomme toujours l'image POSEE, pas celle qu'on voulait");
    ok(fs.existsSync(inst.fichierSkin),
       "et l'ancienne image est gardee — un reseau coupe n'efface pas un apercu");

    const second = await inst.write({ name: "Askyrd", skinUrl: neuve });
    ok(second.cache !== true,
       "le lancement suivant REESSAIE au lieu de repondre depuis le cache");
    ok(second.ok === false, "et echoue de nouveau, franchement");

    ok(profil.nom === "Askyrd", "le pseudo reste ecrit dans tous les cas");
    fs.rmSync(d, { recursive: true, force: true });
  }

  console.log("\n=== Le cache repond quand l'image est vraiment la ===");
  {
    /* L'autre moitie : rendre le cache plus prudent ne doit pas le rendre
       inutile. Un skin inchange ne se retelecharge pas a chaque lancement. */
    const d = dossierTemporaire();
    const inst = new SkinInstaller(d, verifierVrai, muet);
    const url = "https://textures.minecraft.net/texture/ccc";

    fs.mkdirSync(inst.dossier, { recursive: true });
    fs.writeFileSync(inst.fichierSkin, entetePng(64, 64));
    fs.writeFileSync(inst.fichierProfil,
      JSON.stringify({ nom: "Askyrd", source: url }), "utf8");
    const avant = fs.statSync(inst.fichierSkin).mtimeMs;

    const r = await inst.write({ name: "Askyrd", skinUrl: url });
    ok(r.ok === true && r.cache === true,
       "source inchangee et image presente : rien n'est demande au reseau");
    ok(fs.statSync(inst.fichierSkin).mtimeMs === avant,
       "et l'image n'est pas reecrite");

    /* Mais un profil qui NOMME une source sans fichier a cote n'est pas un
       cache : c'est la trace d'une pose qui n'a pas abouti. */
    fs.unlinkSync(inst.fichierSkin);
    const sansImage = await inst.write({
      name: "Askyrd", skinUrl: "https://exemple.invalid/texture/ccc" });
    ok(sansImage.cache !== true,
       "un profil sans image a cote ne vaut pas un cache");

    fs.rmSync(d, { recursive: true, force: true });
  }

  console.log("\n=== Sans verification, rien n'est pose ===");
  {
    /* Le controle etait facultatif : `this.verifier ? ... : { ok: true }`.
     * L'en-tete du module promet que le PNG est juge AVANT d'etre ecrit, et
     * le launcher injecte bien la fonction — mais un defaut de cablage,
     * exactement celui que ce depot a rencontre cinq fois, aurait fait ecrire
     * n'importe quels octets sous le nom `active.png` en gardant l'air de
     * fonctionner.
     *
     * Le refus se prononce avant le telechargement : aucune requete ici non
     * plus, bien que l'adresse soit sur l'hote autorise. */
    const d = dossierTemporaire();
    const inst = new SkinInstaller(d, null, muet);

    const r = await inst.write({
      name: "Askyrd", skinUrl: "https://textures.minecraft.net/texture/ddd" });

    ok(r.ok === false && /verification/.test(r.error || ""),
       "l'absence de verification est un refus, pas un laissez-passer : "
       + (r.error || ""));
    ok(!fs.existsSync(inst.fichierSkin), "aucune image n'est ecrite");
    ok(fs.existsSync(inst.fichierProfil),
       "mais le pseudo est quand meme pose, pour les ecrans");

    fs.rmSync(d, { recursive: true, force: true });
  }

  console.log("\n=== Ni port ni identifiants dans l'adresse ===");
  {
    /* `https.get` recoit l'hote et le chemin, jamais l'URL : un « :8443 »
       glisse dans config.json disparaissait sans un mot et la requete partait
       quand meme sur 443. Faire autre chose que ce qui est ecrit, en silence,
       est precisement ce que la liste d'hotes cherche a eviter. */
    const d = dossierTemporaire();
    const inst = new SkinInstaller(d, verifierVrai, muet);

    for (const [adresse, motif] of [
      ["https://textures.minecraft.net:8443/texture/eee", /port refuse/],
      ["https://pseudo:secret@textures.minecraft.net/texture/eee",
       /identifiants refuses/],
    ]) {
      const r = await inst.write({ name: "Askyrd", skinUrl: adresse });
      ok(r.ok === false && motif.test(r.error || ""),
         "refusee : " + adresse.replace(/:[^:@/]+@/, ":***@")
         + "  (" + (r.error || "") + ")");
      ok(!fs.existsSync(inst.fichierSkin), "  et rien n'a ete ecrit");
    }

    ok((await inst.write({ name: "A",
      skinUrl: "https://textures.minecraft.net:443/texture/eee" })).error
      !== "port refuse : 443",
      "le port 443 ecrit explicitement reste accepte");

    fs.rmSync(d, { recursive: true, force: true });
  }

  console.log("\n=== Deux minuteurs, parce qu'ils ne mesurent pas la meme chose ===");
  {
    /* `req.setTimeout` surveille l'INACTIVITE et se rearme a chaque octet :
     * un hote qui livre un octet toutes les neuf secondes ne le declenche
     * jamais. Or ce telechargement est ATTENDU par le lancement, qui promet
     * « dix secondes au pire » : sans echeance globale, le jeu ne demarrait
     * plus du tout. Perdre un apercu est benin ; ne pas pouvoir jouer ne
     * l'est pas.
     *
     * Verifie sur le CODE et non sur une requete lente : eprouver le vrai
     * comportement demanderait un hote qui goutte, donc un hote local, donc
     * une liste d'hotes contournable — on affaiblirait la garde de ce fichier
     * pour tester celle-la. La forme suffit ici, et le commentaire dit
     * pourquoi. */
    const code = codeInstalleur;

    ok(/req\.setTimeout\(timeoutMs/.test(code), "le delai d'inactivite est pose");
    ok(/setTimeout\(\s*\(\) => req\.destroy\(new Error\("delai global/.test(code),
       "et une echeance globale, qui ne se rearme pas");
    ok(/clearTimeout\(echeance\)/.test(code),
       "annulee a la sortie — un minuteur oublie tiendrait la boucle eveillee");

    const sorties = (code.match(/resolve\(|reject\(/g) || []).length;
    ok(sorties === 2,
       "resolve et reject ne sont appeles qu'au travers des deux sorties ("
       + sorties + ")");
  }

  console.log("\n=== Le launcher le pose au lancement ===");
  {
    const mainJs = fs.readFileSync(path.join(__dirname, "..", "main.js"), "utf8");
    ok(/new SkinInstaller\(gameDir, auth\.verifierSkinPng, console\)/.test(mainJs),
       "pose avec le dossier de CETTE partie, pas le reglage global");
    /* Le jeu lit ce fichier des son premier ecran : une pose non attendue
       arriverait apres. */
    ok(/await new SkinInstaller\(/.test(mainJs),
       "et attendue — le jeu lit ce fichier des son premier ecran");

    /* Un echec ne doit jamais empecher de jouer. */
    const bloc = mainJs.slice(mainJs.indexOf("new SkinInstaller("));
    ok(/catch \(e\) \{\s*console\.warn\("Skin non depose/.test(bloc),
       "un echec est journalise, pas propage");
  }

  console.log("");
  console.log("--- Erreurs ---");
  console.log(fails === 0 ? "  aucune" : "  " + fails);
  if (fails > 0) process.exit(1);
})();
