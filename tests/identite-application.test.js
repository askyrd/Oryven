"use strict";

/* L'identifiant de l'application Azure : sans lui, aucune connexion Microsoft.
 *
 * Le defaut repare ici ne se voyait pas sur une machine de developpement.
 * L'ancienne interface avait un champ pour saisir l'identifiant
 * (`$("clientId")`, encore visible dans renderer-v1-backup/app.js) ; la
 * reecriture l'a perdu sans le remplacer. Sur la machine de celui qui
 * developpe, config.json garde la valeur posee par l'ancienne interface, et
 * tout continue de marcher. Sur une installation NEUVE, l'identifiant vaut la
 * chaine vide, auth.login() refuse, et RIEN dans l'interface ne permet d'y
 * remedier.
 *
 * C'est exactement le genre de panne qu'aucun test de parcours ne trouve :
 * elle n'apparait que chez quelqu'un qui n'a jamais lance le launcher.
 */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const { codeSeul } = require("./helpers/code-seul");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const mainBrut = fs.readFileSync(path.join(ROOT, "main.js"), "utf8");
const mainCode = codeSeul(mainBrut);

/* `clientIdActif()` est interne a main.js, qui ne s'importe pas (il ouvre une
   fenetre Electron). On en extrait la fonction pour l'executer vraiment :
   relire sa forme ne prouverait pas son comportement. */
function extraireClientIdActif() {
  const src = mainBrut;
  const debut = src.indexOf("function clientIdActif()");
  if (debut < 0) return null;
  let i = src.indexOf("{", debut), prof = 0, fin = -1;
  for (let j = i; j < src.length; j++) {
    if (src[j] === "{") prof++;
    else if (src[j] === "}") { prof--; if (prof === 0) { fin = j + 1; break; } }
  }
  if (fin < 0) return null;

  const defaut = /const CLIENT_ID_EVERGREEN = "([^"]+)"/.exec(src);
  if (!defaut) return null;

  /* Les identifiants perimes que clientIdActif() ecarte (coquille ebcd des
     versions <= 1.26.1). */
  const perimes = /const CLIENT_IDS_PERIMES = new Set\(\[[\s\S]*?\]\);/.exec(src);
  const corps = 'const CLIENT_ID_EVERGREEN = "' + defaut[1] + '";\n'
    + (perimes ? perimes[0] + "\n" : "")
    + src.slice(debut, fin) + "\nreturn clientIdActif;";
  return { fabrique: new Function("cfg", corps), defaut: defaut[1] };
}

(async () => {
  console.log("\n=== Une installation neuve peut se connecter ===");
  {
    const x = extraireClientIdActif();
    ok(x !== null, "clientIdActif() et son defaut sont lisibles dans main.js");

    if (x) {
      /* Le cas qui etait casse : rien en configuration, comme au premier
         demarrage. */
      const neuf = x.fabrique({})();
      ok(typeof neuf === "string" && neuf.length >= 10,
         "config vide -> un identifiant utilisable : " + neuf);

      /* auth.login() refuse en dessous de dix caracteres. C'est LA borne qui
         decidait entre « ca marche » et « ca ne marche pas ». */
      const authSrc = fs.readFileSync(path.join(ROOT, "auth.js"), "utf8");
      const borne = /clientId\.trim\(\)\.length\s*<\s*(\d+)/.exec(codeSeul(authSrc));
      ok(borne !== null, "auth.js impose bien une longueur minimale");
      if (borne) {
        ok(neuf.trim().length >= Number(borne[1]),
           "et le defaut la franchit : " + neuf.length + " >= " + borne[1]);
      }

      ok(x.fabrique({ clientId: "" })() === neuf, "chaine vide -> le defaut");
      ok(x.fabrique({ clientId: "   " })() === neuf, "espaces seuls -> le defaut");
      ok(x.fabrique({ clientId: "court" })() === neuf,
         "trop court pour etre un identifiant -> le defaut, pas un refus");
      ok(x.fabrique(null)() === neuf, "aucune config du tout -> le defaut");

      /* Et l'inverse : qui pointe sa propre application Azure doit gagner. */
      const perso = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
      ok(x.fabrique({ clientId: perso })() === perso,
         "un identifiant personnel reste prioritaire");
      ok(x.fabrique({ clientId: "  " + perso + "  " })() === perso,
         "et il est nettoye de ses espaces");
    }
  }

  console.log("\n=== Plus aucun chemin ne lit l'identifiant a cru ===");
  {
    /* Sept endroits lisaient `cfg.clientId` directement. En laisser un seul
       suffirait a recreer la panne sur ce chemin-la : c'est ainsi qu'elle
       etait arrivee. */
    /* Les LECTURES seulement : cfg-set ecrit cfg.clientId (filtre par
       clientIdAEnregistrer), et une ecriture ne recree pas la panne. */
    const lecturesNues = (mainCode.match(/cfg\.clientId(?!\s*=[^=])/g) || []).length;
    const dansLaFonction = (
      (/function clientIdActif\(\)[\s\S]*?\n\}/.exec(mainCode) || [""])[0]
        .match(/cfg\.clientId/g) || []).length;

    ok(lecturesNues === dansLaFonction,
       "toutes les lectures passent par clientIdActif() : "
       + lecturesNues + " au total, " + dansLaFonction + " dans la fonction");

    /* Le message d'erreur renvoyait le joueur « dans les Options » pour un
       champ que l'interface n'a pas. Promettre une reparation impossible est
       pire que ne rien dire. */
    ok(!/aucun Client ID Azure configure/.test(mainBrut),
       "plus de message renvoyant a un champ qui n'existe pas");
  }

  console.log("\n=== L'identifiant embarque n'est pas un secret ===");
  {
    /* Distinction qui compte : un identifiant d'application PUBLIQUE voyage
       en clair dans chaque demande de code d'appareil. Les vrais secrets, eux,
       ne doivent etre nulle part dans le depot — ce test le verifie encore. */
    const secrets = ["BASE44_API_KEY", "SERVER_KEY", "PRESENCE_SECRET"];
    for (const nom of secrets) {
      const affecte = new RegExp(nom + '\\s*[:=]\\s*["\'`][A-Za-z0-9_\\-]{12,}');
      ok(!affecte.test(mainBrut),
         nom + " n'a aucune valeur en dur dans main.js");
    }
  }

  console.log(fails ? "\n" + fails + " echec(s)" : "\nTous les tests passent");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("  ECHEC  scenario rompu : " + (e && e.stack || e)); process.exit(1); });
