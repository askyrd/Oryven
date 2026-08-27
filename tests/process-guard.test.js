"use strict";

/* Le filet de securite du processus principal.
 *
 * Pourquoi ce test ne charge pas main.js.
 *
 * main.js commence par require("electron"), qui n'existe pas hors d'un
 * processus Electron. On verifie donc la FORME du filet dans la source,
 * puis on verifie son COMPORTEMENT sur une reimplantation minimale du
 * meme code. Le second seul serait une tautologie ; le premier seul ne
 * dirait rien de ce qui se passe reellement. Ensemble ils tiennent.
 *
 * Ce qui est en jeu : depuis Node 15, une promesse rejetee que personne
 * ne rattrape termine le processus. Sans filet, le launcher disparait de
 * l'ecran du joueur sans message et sans trace — la panne la plus
 * difficile a diagnostiquer qui soit, parce qu'il ne reste rien a
 * regarder. */

const fs = require("fs");
const os = require("os");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const src = fs.readFileSync(path.join(ROOT, "main.js"), "utf8");

console.log("\n=== Les deux gestionnaires sont poses ===");
{
  ok(/process\.on\("unhandledRejection"/.test(src), "unhandledRejection est traite");
  ok(/process\.on\("uncaughtException"/.test(src), "uncaughtException est traite");

  /* Les deux ne se traitent pas pareil, et c'est le coeur du sujet : un
     rejet laisse le processus sain, une exception laisse une pile
     interrompue au milieu de son travail. Confondre les deux, c'est soit
     tuer le launcher pour rien, soit continuer a ecrire sur des donnees a
     moitie modifiees. */
  const rejet = src.slice(src.indexOf('process.on("unhandledRejection"'),
                          src.indexOf('process.on("uncaughtException"'));
  ok(!/app\.exit|app\.quit/.test(rejet),
     "un rejet ne fait pas quitter le launcher");

  const exception = src.slice(src.indexOf('process.on("uncaughtException"'));
  ok(/app\.exit\(1\)/.test(exception.slice(0, 900)),
     "une exception non rattrapee fait bien sortir, avec un code d'erreur");
  ok(/saveMgr\.flush\(\)/.test(exception.slice(0, 900)),
     "et la progression est enregistree avant de partir");
}

console.log("\n=== Le filet ne peut pas etre lui-meme la panne ===");
{
  const f = src.slice(src.indexOf("function noterIncident"));
  const corps = f.slice(0, f.indexOf('process.on("unhandledRejection"'));

  /* Ecrire un journal peut echouer : disque plein, dossier en lecture
     seule, antivirus. Si cette ecriture leve, le gestionnaire lui-meme
     leve — et une exception dans le gestionnaire d'exceptions ne laisse
     aucune issue. */
  ok(/appendFileSync[\s\S]{0,200}\} catch/.test(corps),
     "l'ecriture du journal est protegee par un catch");

  ok(/console\.error/.test(corps.slice(0, corps.indexOf("appendFileSync"))),
     "la console recoit le message AVANT toute tentative d'ecriture disque");

  /* Une erreur qui se repete — un minuteur qui echoue toutes les
     quelques secondes — remplirait le disque du joueur en une nuit. */
  ok(/CRASH_LOG_MAX/.test(corps) && /unlinkSync/.test(corps),
     "le journal est borne en taille");
}

console.log("\n=== Comportement, sur une reimplantation du meme code ===");
{
  /* On rejoue ici la logique du journal, isolee, pour l'exercer pour de
     vrai contre un disque reel. */
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "eg-crash-"));
  const LOG = path.join(dir, "erreurs.log");
  const MAX = 200;

  function noter(genre, erreur) {
    const detail = (erreur && (erreur.stack || erreur.message)) || String(erreur);
    const ligne = "[" + new Date().toISOString() + "] " + genre + "\n" + detail + "\n\n";
    try {
      fs.mkdirSync(dir, { recursive: true });
      try {
        if (fs.statSync(LOG).size > MAX) fs.unlinkSync(LOG);
      } catch {}
      fs.appendFileSync(LOG, ligne);
    } catch {}
  }

  noter("Essai", new Error("panne fabriquee"));
  ok(fs.existsSync(LOG), "le journal est cree au premier incident");
  ok(/panne fabriquee/.test(fs.readFileSync(LOG, "utf8")),
     "il contient bien le message de l'erreur");

  /* La pile, pas seulement le message : sans elle, un journal de plantage
     dit qu'il y a eu un probleme sans dire ou. */
  ok(/at /.test(fs.readFileSync(LOG, "utf8")), "et la pile d'appels");

  for (let i = 0; i < 50; i++) noter("Repetition", new Error("boucle " + i));
  ok(fs.statSync(LOG).size < MAX * 12,
     "cinquante incidents ne font pas grossir le journal sans fin : "
     + fs.statSync(LOG).size + " octets");

  /* Une valeur rejetee n'est pas forcement une Error — `Promise.reject()`
     tout court rejette avec undefined. Le filet doit survivre a ca aussi :
     c'est precisement le genre de rejet qu'on oublie d'attraper. */
  let leve = false;
  try { noter("Rejet nu", undefined); } catch { leve = true; }
  ok(!leve, "un rejet sans objet Error ne fait pas lever le filet");
  ok(/undefined/.test(fs.readFileSync(LOG, "utf8")), "et il est tout de meme consigne");

  fs.rmSync(dir, { recursive: true, force: true });
}

console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
process.exitCode = fails ? 1 : 0;
