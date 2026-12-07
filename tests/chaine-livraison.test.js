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
const { execFileSync } = require("child_process");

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

  console.log("\n=== La CI ne supprime que le jar qu'elle remplace ===");
  {
    /* Il y avait « rm -f assets/mods/evergreen-mods-*.jar » avant la copie.
     * Le motif a ete ecrit quand un seul arbre existait. Depuis, le depot en
     * porte DEUX — un par version — et la tache ne reconstruit que celui de
     * la 1.8.9 : l'etoile effacait donc aussi le jar 1.21, que rien ne
     * remettait.
     *
     * Trois poussees de suite ont echoue la-dessus, sur un ENOENT illisible
     * leve par tests/dossier-profil.test.js — qui installe precisement ce
     * jar-la. Et comme la tache de l'exe tombait, la release ne partait pas.
     *
     * On lit les jars REELS du depot : un troisieme arbre ajoute demain sera
     * verifie sans que ce test soit touche. */
    const bloc = /Installer le jar fraichement construit[\s\S]*?(?=\n      - name:|\n      - uses:)/
      .exec(wf);
    ok(bloc !== null, "l'etape d'installation est lisible");

    if (bloc) {
      /* Les lignes de COMMENTAIRE sont retirees d'abord.
       *
       * Sans cela, le commentaire qui explique ci-dessus pourquoi l'etoile a
       * ete retiree — et qui la cite — comptait comme une commande reelle :
       * le test rougissait sur sa propre explication. Quatrieme fois que ce
       * depot se fait prendre a juger la prose plutot que le code. */
      const etape = bloc[0].replace(/^\s*#[^\n]*$/gm, "");

      /* Les suppressions que l'etape ordonne, motifs compris. */
      const effacements = [...etape.matchAll(/rm -f ([^\n]+)/g)].map((m) => m[1].trim());
      ok(effacements.length > 0, "elle retire bien l'ancien jar : " + effacements.join(" | "));

      const jars = fs.readdirSync(path.join(ROOT, "assets", "mods"))
        .filter((f) => /^evergreen-mods.*\.jar$/i.test(f));
      ok(jars.length >= 2, "jars EverGreen dans le depot : " + jars.join(", "));

      /* Un motif a etoile qui couvre plus d'un jar les emporterait tous. */
      const aEtoile = effacements.filter((e) => e.includes("*"));
      ok(aEtoile.length === 0,
         aEtoile.length
           ? "suppression par motif, qui emporterait les autres jars : " + aEtoile.join(", ")
           : "aucune suppression par motif — seul le fichier remplace est retire");

      ok(/recu=\$\(basename/.test(etape),
         "le nom retire est celui du jar RECU, pas une liste ecrite a cote");
    }
  }

  console.log("\n=== Les deux arbres sont construits ===");
  {
    /* L'arbre 1.21 n'etait construit NULLE PART : ni en CI, ni localement,
       son gradle-wrapper.jar n'ayant jamais ete commite. Son jar partait tel
       quel, et tout le Java qu'on y ecrivait n'etait verifie qu'au lancement
       du jeu. C'est la panne la plus couteuse qui soit — elle ne se voit pas
       avant le joueur. */
    for (const [arbre, tache] of [["mods-source", "jar"], ["mods-source-1.21", "jar121"]]) {
      ok(new RegExp("\\n  " + tache + ":").test(wf),
         "une tache construit " + arbre + " (" + tache + ")");
      ok(new RegExp("working-directory:\\s*" + arbre.replace(/\./g, "\\.")).test(wf),
         "et elle travaille bien dans " + arbre);

      /* Sans son wrapper, l'arbre n'est constructible par personne — ni la
         CI, ni quelqu'un qui vient de cloner.
         
         On interroge GIT, pas le disque. La premiere version de ce controle
         lisait fs.existsSync : il passait au vert sur la machine qui venait
         d'ecrire le fichier, et serait reste vert alors meme que le fichier
         n'etait PAS suivi — un .gitignore imbriques portant « *.jar » l'avait
         silencieusement ecarte. C'est exactement le defaut qu'il etait cense
         attraper, et il ne l'a pas vu : le double etait plus permissif que la
         realite. La CI, elle, ne voit que ce que git a garde. */
      const suivi = execFileSync("git", ["ls-files", "--", arbre + "/gradle/wrapper/gradle-wrapper.jar"],
        { cwd: ROOT, encoding: "utf8" }).trim();
      ok(suivi.length > 0,
         arbre + " a son gradle-wrapper.jar SUIVI PAR GIT"
         + (suivi.length ? "" : " (present sur le disque mais ignore ?)"));
    }
  }

  console.log("\n=== L'ordre des taches reste celui qui compte ===");
  {
    /* Le jar est construit AVANT l'empaquetage et copie dans assets/mods/ :
       empaqueter d'abord livrerait un launcher avec le jar perime du depot,
       c'est-a-dire precisement le bug que toute cette chaine vise. */
    /* Le motif etait `needs: jar`, ecrit quand un seul arbre existait. Il a
       cesse de reconnaitre `needs: [jar, jar121]` le jour ou le second est
       arrive, et accusait alors un workflow parfaitement correct.
       L'intention — le launcher attend les jars — n'a pas bouge. */
    const besoinsExe = /exe:[\s\S]*?needs:\s*(\[[^\]]*\]|\S+)/.exec(wf);
    ok(besoinsExe !== null, "la tache du launcher declare ses dependances");
    if (besoinsExe) {
      ok(/\bjar\b/.test(besoinsExe[1]) && /\bjar121\b/.test(besoinsExe[1]),
         "elle attend les DEUX arbres : " + besoinsExe[1]);
    }
    ok(/needs:\s*exe/.test(wf), "et la release attend le launcher");

    const posTests = wf.indexOf("run: npm test");
    const posEmpaquetage = wf.indexOf("run: npm run dist");
    ok(posTests > 0 && posEmpaquetage > posTests,
       "les tests tournent avant l'empaquetage");
  }

  console.log("\n=== La release part dans un depot PUBLIC, pas dans celui-ci ===");
  {
    /* Ce depot est prive. Une release dans un depot prive l'est aussi : son
       lien de telechargement exige une authentification GitHub, et donne a
       un joueur il affiche une page 404, pas un fichier.

       Le canal de mise a jour aurait donc porte une adresse que personne
       d'autre que le proprietaire ne pouvait ouvrir — une chaine complete,
       et inutilisable au dernier metre. */
    const bloc = wf.slice(wf.indexOf("  release:"));

    ok(/DEPOT_PUBLIC:\s*[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+/.test(bloc),
       "un depot de destination est nomme");
    ok(/--repo "\$DEPOT_PUBLIC"/.test(bloc),
       "et la release y est creee, pas dans $GITHUB_REPOSITORY");

    /* Le jeton automatique de GitHub est limite au depot qui execute le
       workflow : l'employer pour ecrire ailleurs echoue a chaque etiquette,
       avec une erreur de permission que rien n'annonce avant la premiere
       tentative. */
    ok(/GH_TOKEN:\s*\$\{\{\s*secrets\.RELEASES_TOKEN\s*\}\}/.test(bloc),
       "elle emploie un jeton propre, pose en secret");
    ok(!/GH_TOKEN:\s*\$\{\{\s*github\.token\s*\}\}/.test(bloc),
       "et jamais le jeton automatique, qui ne peut pas ecrire ailleurs");

    /* Un secret absent doit s'arreter bruyamment. Une etiquette poussee sans
       release publiee ne se remarque pas : le tag existe, la page des
       versions reste vide. */
    ok(/if \[ -z "\$GH_TOKEN" \]/.test(bloc) && /::error::/.test(bloc),
       "un secret manquant arrete l'etape avec un message, pas en silence");

    /* Et plus aucun droit d'ecriture sur CE depot : l'etape n'y ecrit rien. */
    const perms = bloc.slice(bloc.indexOf("permissions:"), bloc.indexOf("steps:"));
    ok(/contents:\s*read/.test(perms) && !/contents:\s*write/.test(perms),
       "le job ne garde aucun droit d'ecriture dont il ne se sert plus");
  }

  console.log("\n=== L'archive part avec son empreinte ===");
  {
    /* Le binaire n'est pas signe, faute de certificat : Windows affiche
     * « editeur inconnu », et le joueur n'a aucun moyen de verifier que le
     * fichier telecharge est celui qui est sorti de la chaine. Une empreinte
     * lui en donne un — c'est tout ce qu'une empreinte peut faire, et ce
     * test existe pour qu'elle ne disparaisse pas en silence le jour ou
     * quelqu'un retouche l'etape de publication. */
    const bloc = wf.slice(wf.indexOf("  release:"));

    ok(/sha256sum/.test(bloc), "l'empreinte est calculee dans la CI");

    /* Calculee APRES le renommage : un fichier .sha256 qui nomme
       « EverGreen-Client-win32-x64.zip » ne verifie pas l'archive que le
       joueur telecharge, qui porte le numero de version. */
    ok(bloc.indexOf("mv livraison/") < bloc.indexOf("sha256sum"),
       "et apres le renommage, pour qu'elle nomme le bon fichier");

    /* Dans le CORPS de la release : une empreinte qu'il faut telecharger
       pour la lire ne sera lue par personne. */
    ok(/steps\.empreinte\.outputs\.somme/.test(bloc),
       "elle est inscrite dans les notes de la release");
    ok(/Get-FileHash/.test(bloc),
       "avec la commande entiere — « verifie le SHA-256 » n'aide que ceux qui savent deja");

    /* Et le fichier .sha256 joint, pour qui verifie par script. */
    ok(/\.sha256"/.test(bloc), "le fichier d'empreinte est joint a la release");

    /* Ce qu'une empreinte NE prouve pas doit etre dit la ou on la lit :
       qui publie une archive publie aussi son empreinte. */
    ok(/integrite du TRANSFERT/.test(bloc),
       "et les notes disent ce qu'elle ne prouve pas");

    /* Meme lecon qu'a l'etape d'installation du jar : un motif emporterait
       tout ce qui traine dans le dossier. */
    ok(!/gh release create[\s\S]{0,400}livraison\/\*/.test(bloc),
       "les fichiers publies sont nommes un par un, jamais par un motif");
  }

  console.log("\n=== Le quota est libere avant qu'on cherche a y ecrire ===");
  {
    /* `retention-days` ne vaut que pour l'avenir. Les artefacts deposes
       avant qu'il n'existe gardent quatre-vingt-dix jours, et suffisent a
       maintenir le quota sature — donc a faire echouer l'envoi, tomber la
       tache, et SAUTER celle des tests. La purge doit donc passer avant. */
    ok(/^\s{2}menage:/m.test(wf), "une tache de purge existe");
    ok(/needs:\s*menage/.test(wf), "et les taches suivantes l'attendent");

    const bloc = wf.slice(wf.indexOf("  menage:"), wf.indexOf("  jar:"));
    ok(/permissions:[\s\S]*?actions:\s*write/.test(bloc),
       "elle declare le droit de supprimer un artefact");
    ok(!/contents:\s*write/.test(bloc),
       "et rien de plus — pas de droit d'ecriture sur le depot");

    /* Les deux gardes qui empechent la purge de manger ce qu'elle vient de
       produire : les taches suivantes lisent le jar de CE run. */
    ok(/workflow_run\.id === context\.runId/.test(bloc),
       "elle epargne explicitement les artefacts du run en cours");
    ok(/created_at\)\.getTime\(\) < limite/.test(bloc),
       "et ne supprime que ce qui a passe l'age declare");

    /* Une suppression pendant la pagination decale les pages et en saute :
       on collecte d'abord. */
    ok(/github\.paginate\(/.test(bloc) && bloc.indexOf("github.paginate(") < bloc.indexOf("deleteArtifact"),
       "elle liste tout avant de supprimer quoi que ce soit");
  }

  console.log("\n=== Les sources des mods ne partent pas dans la livraison ===");
  {
    /* Le motif d'exclusion de build-exe.js nommait « mods-source » d'une
       facon qui ne couvrait que le premier arbre. Le second,
       mods-source-1.21, pesait cent trente megaoctets avec ses caches
       Gradle, et partait dans le .exe sans rien y faire : seul le jar
       compte, et il est copie dans assets/mods/ bien avant l'empaquetage.

       On ne compare pas a une liste de noms ecrite ici. On lit les dossiers
       REELS et on exige qu'un motif les couvre — un troisieme arbre ajoute
       demain sera donc verifie sans que ce test soit touche. */
    const build = fs.readFileSync(path.join(ROOT, "tools/build-exe.js"), "utf8");
    const debut = build.indexOf("const IGNORE = [");
    const bloc = build.slice(debut, build.indexOf("];", debut));

    /* Les motifs sont ceux du fichier, evalues tels quels : les recopier
       ici en ferait une seconde liste, qui derive. */
    const motifs = [...bloc.matchAll(/^\s*(\/\^.*?\/[a-z]*),\s*$/gm)]
      .map((m) => { try { return eval(m[1]); } catch { return null; } })
      .filter(Boolean);
    ok(motifs.length > 5, "les motifs d'exclusion se relisent : " + motifs.length);

    const arbres = fs.readdirSync(ROOT, { withFileTypes: true })
      .filter((e) => e.isDirectory() && /^mods-source/.test(e.name))
      .map((e) => e.name);
    ok(arbres.length >= 2, "arbres de mods sur le disque : " + arbres.join(", "));

    const oublies = arbres.filter((n) => !motifs.some((r) => r.test("/" + n)));
    ok(oublies.length === 0,
       oublies.length
         ? "arbre(s) embarque(s) dans le .exe pour rien : " + oublies.join(", ")
         : "chaque arbre de mods est exclu de l'empaquetage");

    /* Et les installeurs egares.
     *
     * Le projet vit sous Downloads : un .exe telecharge s'y depose tout
     * seul. .gitignore le sait — « /*.exe », ajoute apres qu'un depot a recu
     * 293 Mo de cette facon — mais IGNORE est une seconde liste, et elle ne
     * le savait pas. La livraison du 20/09 portait 305 Mo d'installeurs
     * etrangers dans app.asar, plus de la moitie de son poids.
     *
     * On lit la racine REELLE plutot qu'une liste de noms : le prochain
     * installeur n'aura pas le meme nom que ceux-la. */
    const binaires = fs.readdirSync(ROOT, { withFileTypes: true })
      .filter((e) => e.isFile() && /\.(exe|msi|zip|7z|rar)$/i.test(e.name))
      .map((e) => e.name);

    const embarques = binaires.filter((n) => !motifs.some((r) => r.test("/" + n)));
    ok(embarques.length === 0,
       embarques.length
         ? "binaire(s) etranger(s) embarque(s) : " + embarques.join(", ")
         : "aucun binaire de la racine ne part dans la livraison"
           + (binaires.length ? " (" + binaires.length + " ecarte(s))" : ""));
  }

  console.log("\n=== Le plugin serveur ne part pas chez les joueurs ===");
  {
    /* Decouvert en inspectant l'app.asar juste avant la PREMIERE release
     * publique : plugin/ y etait, 56 fichiers — dont LicenceGuard.java,
     * c'est-a-dire le code qui decide cote SERVEUR qui a le droit d'entrer.
     *
     * Tant que le .exe circulait de la main a la main, ca restait une
     * maladresse. Publie sur une page de releases ouverte, ca devient la
     * distribution du garde-barriere a qui veut le contourner.
     *
     * L'exclusion n'est sure que tant que le runtime ne lit rien dans
     * plugin/. On le verifie ici plutot que de le supposer : le jour ou
     * quelqu'un l'y branche, ce test dira que l'exclusion casse. */
    const build = fs.readFileSync(path.join(ROOT, "tools/build-exe.js"), "utf8");
    const debut = build.indexOf("const IGNORE = [");
    const bloc = build.slice(debut, build.indexOf("];", debut));
    const motifs = [...bloc.matchAll(/^\s*(\/\^.*?\/[a-z]*),\s*$/gm)]
      .map((m) => { try { return eval(m[1]); } catch { return null; } })
      .filter(Boolean);

    const couvert = (n) => motifs.some((r) => r.test("/" + n));

    if (fs.existsSync(path.join(ROOT, "plugin"))) {
      ok(couvert("plugin"), "plugin/ est exclu de l'empaquetage");

      /* Les fichiers REELS du runtime, pas une liste ecrite ici. */
      const runtime = ["main.js", "preload.js", "launcher.js", "auth.js", "runtime.js"]
        .filter((f) => fs.existsSync(path.join(ROOT, f)))
        .map((f) => fs.readFileSync(path.join(ROOT, f), "utf8"));
      for (const d of ["core", "api", "renderer"]) {
        const dir = path.join(ROOT, d);
        if (!fs.existsSync(dir)) continue;
        for (const f of fs.readdirSync(dir)) {
          if (/\.(js|html)$/.test(f)) runtime.push(fs.readFileSync(path.join(dir, f), "utf8"));
        }
      }
      ok(runtime.length > 0, "les fichiers du runtime se relisent : " + runtime.length);
      ok(!runtime.some((s) => /["'`][^"'`]*\bplugin\//.test(s)),
         "et aucun ne lit quoi que ce soit dans plugin/ (sinon l'exclusion casse)");
    }

    /* Les dotfiles de la racine et les scripts de deploiement : aucune
     * valeur secrete, seulement des noms de secrets — mais ils decrivent la
     * chaine de construction, et un joueur n'en a aucun usage. On lit la
     * racine reelle : le prochain dotfile n'aura pas le nom de ceux-ci. */
    const racine = fs.readdirSync(ROOT, { withFileTypes: true });

    const points = racine.filter((e) => e.name.startsWith(".")).map((e) => e.name);
    const pointsOublies = points.filter((n) => !couvert(n));
    ok(pointsOublies.length === 0,
       pointsOublies.length
         ? "dotfile(s) embarque(s) : " + pointsOublies.join(", ")
         : "aucun dotfile de la racine ne part dans la livraison ("
           + points.length + " ecarte(s))");

    const scripts = racine
      .filter((e) => e.isFile() && /\.(sh|ps1|bat|cmd)$/i.test(e.name))
      .map((e) => e.name);
    const scriptsOublies = scripts.filter((n) => !couvert(n));
    ok(scriptsOublies.length === 0,
       scriptsOublies.length
         ? "script(s) de developpement embarque(s) : " + scriptsOublies.join(", ")
         : "ni aucun script de la racine"
           + (scripts.length ? " (" + scripts.join(", ") + ")" : ""));
  }

  console.log("\n=== Les notes de version ne renvoient a rien d'inaccessible ===");
  {
    /* Meme defaut que le lien de telechargement, une case plus loin.
     *
     * Ce fichier est le corps de la release — mais la release est publiee
     * dans l'AUTRE depot. Un lien relatif y est donc resolu contre
     * EverGreen-Client-Releases, qui ne contient aucun fichier du projet :
     * « ../blob/master/GUIDE-AZURE.md » y menait a une page 404.
     *
     * Et l'ecrire en absolu vers le depot prive ne corrige rien : le joueur
     * n'y a pas acces non plus. Ce qui doit etre lu par un joueur doit tenir
     * DANS les notes. */
    const notes = fs.readFileSync(path.join(ROOT, ".github/release-notes.md"), "utf8");

    const relatifs = [...notes.matchAll(/\]\((\.\.?\/[^)]*)\)/g)].map((m) => m[1]);
    ok(relatifs.length === 0,
       relatifs.length
         ? "lien(s) relatif(s), resolus dans le mauvais depot : " + relatifs.join(", ")
         : "aucun lien relatif");

    const prive = [...notes.matchAll(/https?:\/\/github\.com\/[^)\s]+/g)]
      .map((m) => m[0])
      .filter((u) => !/EverGreen-Client-Releases/.test(u) && /EverGreen-Client/.test(u));
    ok(prive.length === 0,
       prive.length
         ? "lien(s) vers le depot prive, inaccessibles au joueur : " + prive.join(", ")
         : "ni aucun lien vers le depot prive");
  }

  console.log("\n=== Chaque action est epinglee par empreinte, pas par etiquette ===");
  {
    /* Revue d'attaque du 07/12/2026 (lot 4). Une etiquette « @v4 » se
       deplace : qui ecrit dans le depot de l'action fait tourner son code ici,
       jusque dans la tache qui recoit RELEASES_TOKEN. Seule une empreinte de
       commit de quarante caracteres designe un contenu fixe. */
    const usages = [...wf.matchAll(/^\s*-?\s*uses:\s*(\S+)/gm)].map((m) => m[1]);
    ok(usages.length >= 10, usages.length + " actions trouvees (une liste vide ferait tout passer)");
    const flottantes = usages.filter((u) => !/^[\w.-]+\/[\w.\/-]+@[0-9a-f]{40}$/.test(u));
    ok(flottantes.length === 0,
       flottantes.length
         ? "action(s) non epinglee(s) : " + flottantes.join(", ")
         : "toutes les actions sont epinglees par empreinte de commit");
  }

  console.log(fails ? "\n" + fails + " echec(s)" : "\nTous les tests passent");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("  ECHEC  scenario rompu : " + (e && e.stack || e)); process.exit(1); });
