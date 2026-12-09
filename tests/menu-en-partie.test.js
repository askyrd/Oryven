"use strict";

/* Le menu EverGreen ouvert EN PARTIE.
 *
 * ------------------------------------------------------------------------
 * La panne, telle qu'elle se vivait
 * ------------------------------------------------------------------------
 *
 * « Quand je fais Menu EverGreen sur un serveur, ca me le fait quitter et ca
 * me renvoie vers le menu multijoueur, alors que je veux juste aller dans les
 * parametres voir la boutique, les mods, les cosmetiques. »
 *
 * EverGreenScreen a ete ecrit comme MENU-TITRE. Trois de ses comportements
 * decoulent de cette hypothese, et tous les trois sont justes tant qu'aucune
 * partie ne tourne :
 *
 *   1. shouldPauseGame() rend false — il n'y a pas de partie a mettre en
 *      pause ;
 *   2. Echap ne ferme rien — il n'y a aucun ecran en dessous ;
 *   3. la pile propose « Solo », « Multijoueur » et « Quitter ».
 *
 * Depuis que MenuPauseMixin ouvre ce meme ecran depuis le menu de pause, les
 * trois deviennent faux ENSEMBLE, et c'est leur conjonction qui faisait le
 * piege : le monde continuait de tourner, Echap ne rendait pas la main, et la
 * seule sortie visible etait un bouton qui abandonne le serveur. Le joueur
 * venu voir sa boutique ressortait deconnecte sur l'ecran multijoueur.
 *
 * Aucun des trois n'est un bug pris isolement. C'est pourquoi ce fichier les
 * garde ensemble.
 */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const { codeSeul } = require("./helpers/code-seul");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const SRC = path.join(ROOT, "mods-source/src/main/java/fr/evergreen/mods/screen/EverGreenScreen.java");
const brut = fs.readFileSync(SRC, "utf8");
/* codeSeul : sans lui, un commentaire qui DECRIT le correctif suffirait a
   satisfaire ces assertions — piege deja tombe plusieurs fois ici. */
const code = codeSeul(brut);

/** Corps d'une methode, accolades appariees — pas une fenetre de taille fixe. */
function corps(signature) {
  const d = code.indexOf(signature);
  if (d < 0) return null;
  let i = code.indexOf("{", d), prof = 0;
  for (let j = i; j < code.length; j++) {
    if (code[j] === "{") prof++;
    else if (code[j] === "}") { prof--; if (prof === 0) return code.slice(i, j + 1); }
  }
  return null;
}

(async () => {
  console.log("\n=== L'ecran sait s'il est en partie ===");
  {
    const f = corps("private boolean enPartie()");
    ok(f !== null, "enPartie() existe");
    ok(f && /world\s*!=\s*null/.test(f),
       "et il le decide sur la presence d'un monde, pas sur un drapeau pose a la main");
  }

  console.log("\n=== Le jeu se met en pause ===");
  {
    const f = corps("public boolean shouldPauseGame()");
    ok(f !== null, "shouldPauseGame() existe");
    /* Le defaut exact : un `return false` inconditionnel. En partie, le monde
       continuait — on prend des degats devant un menu de reglages. */
    ok(f && !/^\s*\{\s*return\s+false\s*;\s*\}$/.test(f.trim()),
       "il ne rend plus false en toutes circonstances");
    ok(f && /enPartie\(\)/.test(f),
       "il depend de la presence d'une partie");
  }

  console.log("\n=== Echap rend la main ===");
  {
    const f = corps("protected void keyPressed(");
    ok(f !== null, "keyPressed() existe");
    ok(f && /enPartie\(\)/.test(f),
       "la touche Echap distingue les deux situations");
    ok(f && /setScreen\(/.test(f),
       "et en partie elle referme l'ecran au lieu d'etre avalee");
  }

  console.log("\n=== Les sorties qui abandonnent le serveur sont retirees ===");
  {
    /* Chacun de ces trois boutons quitte la partie. Aucun n'a sa place dans
       un menu de reglages ouvert depuis le jeu. */
    for (const [quoi, motif] of [
      ["Solo",        /new SelectWorldScreen\(/],
      ["Multijoueur", /new EverGreenMultiplayerScreen\(/],
      ["Quitter",     /scheduleStop\(\)/],
    ]) {
      const i = code.search(motif);
      ok(i > 0, quoi + " : la destination est bien dans le fichier");
      if (i > 0) {
        /* Elle doit etre gardee par une condition sur enPartie() placee AVANT
           elle. On borne la recherche en arriere pour qu'un enPartie() situe
           ailleurs dans le fichier ne la satisfasse pas par accident. */
        /* 1200 : la bande des serveurs (garde `if (enPartie()) return;` en
           tete de drawServeurs) dessine ses tuiles avant le bouton « Gerer »,
           ce qui eloigne la garde de plus de 700 caracteres. */
        const avant = code.slice(Math.max(0, i - 1200), i);
        ok(/!\s*enPartie\(\)|enPartie\(\)\s*\)\s*\{[^}]*$|if\s*\(\s*enPartie\(\)\s*\)/.test(avant),
           quoi + " n'est pose que hors partie");
      }
    }

    ok(/Retour au jeu/.test(brut),
       "et en partie, le dernier bouton rend la main au lieu de fermer le jeu");
  }

  console.log("\n=== La pile garde ses proportions ===");
  {
    const f = corps("private int hauteurPile()");
    ok(f !== null, "hauteurPile() existe");
    /* Reserver la hauteur de deux boutons absents resserrerait la pile sans
       raison sur une petite fenetre, et la centrerait de travers sur une
       grande. */
    ok(f && /enPartie\(\)/.test(f),
       "elle compte les boutons reellement poses, pas un total fige");
  }

  console.log("\n=== Le menu de pause ouvre bien cet ecran ===");
  {
    /* Si ce lien disparaissait, tout ce qui precede deviendrait sans objet
       sans qu'aucune autre assertion ne bronche. */
    const mixin = codeSeul(fs.readFileSync(path.join(ROOT,
      "mods-source/src/main/java/fr/evergreen/mods/mixin/MenuPauseMixin.java"), "utf8"));
    ok(/new EverGreenScreen\(/.test(mixin),
       "MenuPauseMixin ouvre EverGreenScreen — c'est ce qui donne a cet ecran sa seconde vie");
  }

  console.log(fails ? "\n" + fails + " echec(s)" : "\nTous les tests passent");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("  ECHEC  scenario rompu : " + (e && e.stack || e)); process.exit(1); });
