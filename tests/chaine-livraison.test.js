"use strict";

/* Le workflow de construction, garde par ce qui l'a casse.
 *
 * Deux defauts reels, tous deux invisibles depuis le depot :
 *
 *   1. Aucun `retention-days`. Le defaut de GitHub est quatre-vingt-dix
 *      jours ; a raison d'une archive Windows de pres de deux cents
 *      megaoctets par poussee, le quota de stockage a fini par saturer.
 *      `upload-artifact` ECHOUE alors, la tache tombe, et la tache suivante
 *      — celle qui lance les tests — est SAUTEE. Trois poussees de suite ont
 *      ete construites en aveugle sans que rien ne le signale autrement
 *      qu'une croix rouge parmi d'autres.
 *
 *   2. `withSourcesJar()` produit « evergreen-mods-<version>-sources.jar »,
 *      que le motif d'envoi attrapait aussi (« there will be 2 files
 *      uploaded », dit le journal). L'etape d'installation copiait les DEUX
 *      dans assets/mods/, et le launcher se serait retrouve avec deux jars au
 *      meme prefixe — a installer au hasard du tri. C'est exactement le
 *      danger que le commentaire de cette etape decrit depuis toujours.
 */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const wf = fs.readFileSync(path.join(ROOT, ".github/workflows/build.yml"), "utf8");
const gradle = fs.readFileSync(path.join(ROOT, "mods-source/build.gradle"), "utf8");

(async () => {
  console.log("\n=== Aucun artefact n'est garde indefiniment ===");
  {
    /* On compte les envois et les retentions plutot que de citer un nom :
       un envoi ajoute demain sans retention doit faire rougir ce test. */
    const envois = (wf.match(/uses:\s*actions\/upload-artifact@/g) || []).length;
    const retentions = (wf.match(/retention-days:\s*(\d+)/g) || []);

    ok(envois > 0, "le workflow envoie bien des artefacts : " + envois);
    ok(retentions.length === envois,
       "chacun declare sa duree de conservation : "
       + retentions.length + " / " + envois);

    const jours = retentions.map((r) => Number(/(\d+)/.exec(r)[1]));
    ok(jours.every((j) => j >= 1 && j <= 30),
       "et aucune ne depasse trente jours : " + jours.join(", "));
  }

  console.log("\n=== Le jar de sources ne part pas avec le vrai ===");
  {
    /* Le controle n'a de sens que tant que Gradle produit ce second jar.
       S'il disparait un jour, ce test doit le dire plutot que de garder un
       motif d'exclusion devenu decoratif. */
    const produitDesSources = /withSourcesJar\(\)/.test(gradle);
    ok(produitDesSources,
       "build.gradle produit bien un jar de sources (sinon ce garde-fou est a retirer)");

    if (produitDesSources) {
      ok(/!mods-source\/build\/libs\/evergreen-mods-\*-sources\.jar/.test(wf),
         "le motif d'envoi l'exclut explicitement");
    }

    /* Ceinture ET bretelles : meme si l'exclusion saute, l'installation doit
       refuser de deviner plutot que copier au hasard. */
    const installation = /Installer le jar fraichement construit[\s\S]*?(?=\n      - name:|\n      - uses:)/.exec(wf);
    ok(installation !== null, "l'etape d'installation est lisible");
    if (installation) {
      const bloc = installation[0];
      ok(/wc -l/.test(bloc) && /exit 1/.test(bloc),
         "elle compte les jars recus et echoue s'il n'y en a pas exactement un");
    }
  }

  console.log("\n=== L'ordre des taches reste celui qui compte ===");
  {
    /* Le jar est construit AVANT l'empaquetage et copie dans assets/mods/ :
       empaqueter d'abord livrerait un launcher avec le jar perime du depot,
       c'est-a-dire precisement le bug que toute cette chaine vise. */
    ok(/needs:\s*jar/.test(wf), "la tache du launcher attend celle du jar");
    ok(/needs:\s*exe/.test(wf), "et la release attend le launcher");

    const posTests = wf.indexOf("run: npm test");
    const posEmpaquetage = wf.indexOf("run: npm run dist");
    ok(posTests > 0 && posEmpaquetage > posTests,
       "les tests tournent avant l'empaquetage");
  }

  console.log(fails ? "\n" + fails + " echec(s)" : "\nTous les tests passent");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("  ECHEC  scenario rompu : " + (e && e.stack || e)); process.exit(1); });
