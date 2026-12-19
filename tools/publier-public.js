#!/usr/bin/env node
"use strict";

/**
 * Prepare l'arbre du depot PUBLIC (le launcher et les mods, rien d'autre).
 *
 * Usage :  node tools/publier-public.js <dossier-cible>
 *
 * ------------------------------------------------------------------------
 * Pourquoi deux depots
 * ------------------------------------------------------------------------
 *
 * La signature gratuite (SignPath Foundation) exige un depot public. Mais le
 * depot de travail contient aussi le relais du site (`site/`) : l'economie, les
 * prix, les regles de la Banque, la detection des mods interdits. Public, il
 * donnerait aux tricheurs de quoi chercher des failles. Le depot de travail
 * reste donc PRIVE, et ce script en tire une copie propre pour le public.
 *
 * Il ne reecrit rien dans le depot de travail et n'emporte pas son historique :
 * le depot public repart d'un instantane. C'est voulu — l'ancien historique
 * porte `site/` et des medias de 67 Mo dont la licence n'est pas etablie.
 *
 * ------------------------------------------------------------------------
 * Ce qui part, ce qui reste
 * ------------------------------------------------------------------------
 *
 * Exclus :
 *   - `site/` : le relais, prive ;
 *   - les notes de travail (briefs, reprises, audits) ;
 *   - deux fonds video dont la licence n'est pas etablie (voir EXCLUS_MEDIAS) ;
 *   - `renderer-v1-backup/`, `deploy.sh`, `.claude/`.
 * Les tests qui lisent `site/` sont retires de `test:base` DANS LA COPIE : ils
 * restent dans le depot de travail, ou ils verifient le relais.
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");

const RACINE = path.resolve(__dirname, "..");

/* Racines exclues, et fichiers isoles. */
const EXCLUS_DOSSIERS = ["site/", ".claude/", "renderer-v1-backup/"];
/* Le miroir JavaScript du relais porte les MEMES regles que site/ : le garder a
   cote n'aurait rien cache. Meme sort pour les outils qui lisent site/. */
const EXCLUS_FICHIERS = new Set([
  "deploy.sh",
  "tests/helpers/relais-reference.mjs",
  "tools/exporter-catalogue-relais.js",
  "tools/smoke-relay.js",
  /* Reglage local d'un serveur d'outils, sans rapport avec le launcher. */
  ".mcp.json",
]);

/* Dans docs/, seul ce qui est ecrit pour le public part : le reste est des
   audits internes (failles relevees) et le registre RGPD. */
const DOCS_PUBLICS = new Set(["docs/SIGNATURE.md"]);

/* Medias dont la source n'est pas libre de redistribution : pris sur des
   sites de telechargement gratuit, ce qui n'est pas une licence qui permette
   de les republier tels quels sous MIT. Le launcher public se construit sans
   eux (fond uni a la place). */
const EXCLUS_MEDIAS = new Set([
  "assets/fond/menu.pack",
  "assets/home-loop.mp4",
  "assets/background.jpg",
  "assets/background_1080p.jpg",
  /* Les trois capes Prime viennent d'images trouvees sur Pinterest : pas de licence de reutilisation. */
  "tools/capes-photo-src/abraprime.png",
  "tools/capes-photo-src/lokiprime.png",
  "tools/capes-photo-src/meothicprime.png",
  "assets/cosmetics/capes-anim/abraprime-anim.png",
  "assets/cosmetics/capes-anim/lokiprime-anim.png",
  "assets/cosmetics/capes-anim/meothicprime-anim.png",
]);

/* Les seuls .md a la racine qui vont au public : le reste est du journal de
   travail (briefs, reprises, audits internes). */
const MD_PUBLICS = new Set(["README.md", "LICENSE", "CODE_SIGNING_POLICY.md", "DESIGN.md", "JAVA.md"]);

function exclu(chemin) {
  if (EXCLUS_DOSSIERS.some((d) => chemin.startsWith(d))) return true;
  if (EXCLUS_FICHIERS.has(chemin)) return true;
  if (chemin.startsWith("docs/") && !DOCS_PUBLICS.has(chemin)) return true;
  if (EXCLUS_MEDIAS.has(chemin)) return true;
  if (!chemin.includes("/") && /\.md$/i.test(chemin) && !MD_PUBLICS.has(chemin)) return true;
  return false;
}

/**
 * Un test qui lit un fichier absent de la copie n'a aucun sens : le relais
 * (site/), le miroir du relais, les notes de travail, les medias exclus.
 * `absents` est la liste des chemins exclus ; on cherche leur nom dans le test.
 */
function echapper(t) {
  return t.replace(/[.*+?^${}()|[\]\\]/g, (c) => "\\" + c);
}

function testsDependantsDeLExclu(dossierTests, absents) {
  const noms = new Set();
  const motifs = [/site[\\/]plugins|["'`]site["'`]|site[\\/]oryven|relais-reference/];
  for (const chemin of absents) {
    const base = path.basename(chemin);
    if (/\.(md|pack|mp4|jpg|sh)$/i.test(base) || chemin.startsWith("tools/")) {
      motifs.push(new RegExp(echapper(base)));
    }
  }
  for (const f of fs.readdirSync(dossierTests)) {
    if (!/\.(js|mjs)$/.test(f)) continue;
    const src = fs.readFileSync(path.join(dossierTests, f), "utf8");
    if (motifs.some((m) => m.test(src))) noms.add(f);
  }
  return noms;
}

function main() {
  const cible = process.argv[2];
  if (!cible) {
    console.error("Usage : node tools/publier-public.js <dossier-cible>");
    process.exit(2);
  }
  const dest = path.resolve(cible);
  if (dest === RACINE || dest.startsWith(RACINE + path.sep)) {
    console.error("La cible ne doit pas etre dans le depot de travail.");
    process.exit(2);
  }

  /* L'etat COMMITE, pas le dossier de travail : ce qui part est ce qui a ete
     relu et teste. */
  const liste = execFileSync("git", ["ls-files", "-z"], { cwd: RACINE, maxBuffer: 1 << 28 })
    .toString("utf8").split("\0").filter(Boolean);
  const gardes = liste.filter((c) => !exclu(c));

  fs.mkdirSync(dest, { recursive: true });
  /* On vide la cible SAUF son .git : le depot public garde son historique de
     synchronisations. */
  for (const e of fs.readdirSync(dest)) {
    if (e === ".git") continue;
    fs.rmSync(path.join(dest, e), { recursive: true, force: true });
  }

  for (const c of gardes) {
    const de = path.join(RACINE, c);
    if (!fs.existsSync(de)) continue;
    const vers = path.join(dest, c);
    fs.mkdirSync(path.dirname(vers), { recursive: true });
    fs.copyFileSync(de, vers);
  }

  /* package.json : retirer de test:base les tests qui lisent site/. */
  const absents = liste.filter((c) => exclu(c) && !c.startsWith("site/") && !c.startsWith("renderer-v1-backup/"));
  const retires = testsDependantsDeLExclu(path.join(dest, "tests"), absents);
  const pj = path.join(dest, "package.json");
  let texte = fs.readFileSync(pj, "utf8");
  const json = JSON.parse(texte);
  const avant = json.scripts["test:base"].split(/\s*&&\s*/);
  const apres = avant.filter((cmd) => {
    const m = /^node tests\/([\w.-]+)$/.exec(cmd);
    return !(m && retires.has(m[1]));
  });
  const ancien = JSON.stringify(json.scripts["test:base"]).slice(1, -1);
  texte = texte.replace(ancien, JSON.stringify(apres.join(" && ")).slice(1, -1));
  /* Le test du plugin fabrique ses vecteurs de signature avec le miroir du
     relais, qui ne part pas : la copie ne verifie que les mods. Le depot de
     travail continue de verifier le plugin. */
  texte = texte.replace(" && cd ../plugin && sh build.sh", "");
  fs.writeFileSync(pj, texte);
  for (const f of retires) fs.rmSync(path.join(dest, "tests", f), { force: true });

  console.log(gardes.length + " fichiers copies vers " + dest);
  console.log((avant.length - apres.length) + " test(s) retires de test:base (ils lisent site/) : " + [...retires].join(", "));
}

if (require.main === module) main();

module.exports = { exclu, testsDependantsDeLExclu, EXCLUS_MEDIAS };
