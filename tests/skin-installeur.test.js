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

    ok(TAILLE_MAX === 512 * 1024,
       "le telechargement est plafonne a " + (TAILLE_MAX / 1024) + " Kio");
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
