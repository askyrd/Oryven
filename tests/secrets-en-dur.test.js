"use strict";

/* Aucun identifiant ne vit dans le depot.
 *
 * ------------------------------------------------------------------------
 * Pourquoi ce test existe
 * ------------------------------------------------------------------------
 *
 * Une cle d'API du projet a ete compromise pour s'etre affichee une fois a
 * l'ecran. Verification faite, elle n'a jamais ete commitee : l'exposition
 * etait passagere, et la rotation suffit. Mais rien, dans le depot,
 * n'empechait la SUIVANTE d'y atterrir pour de bon.
 *
 * Un secret commite ne se retire pas. On peut reecrire l'historique, il
 * reste dans les clones, dans les forks, dans le cache de la forge, dans
 * les sauvegardes. La seule reponse est la rotation — c'est-a-dire le
 * meme travail, refait, en urgence. D'ou ce test : il coute une seconde
 * par execution et supprime la classe entiere.
 *
 * ------------------------------------------------------------------------
 * Ce qu'il ne pretend pas faire
 * ------------------------------------------------------------------------
 *
 * Il ne remplace pas un vrai scanner de secrets. Il connait les formes que
 * CE projet manipule : cles Base44, jetons Bearer, webhooks Discord, cles
 * privees. Une forme inconnue passera — et c'est acceptable, parce que la
 * valeur n'est pas dans l'exhaustivite mais dans le fait que la garde
 * existe et tourne a chaque fois.
 *
 * ------------------------------------------------------------------------
 * La cle compromise n'est pas nommee ici
 * ------------------------------------------------------------------------
 *
 * L'ecrire pour verifier son absence l'inscrirait dans l'historique — soit
 * exactement le mal qu'on previent. Le detecteur attrape sa FORME, ce qui
 * couvre aussi bien celle d'hier que celle qui la remplace.
 */

const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

/* ------------------------------------------------------------------ */
/* Les formes que ce projet manipule                                   */
/* ------------------------------------------------------------------ */

const FORMES = [
  { nom: "cle d'API 32 hex (forme Base44)", re: /\b[0-9a-f]{32}\b/g },
  { nom: "cle privee PEM",                  re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g },
  { nom: "webhook Discord",                 re: /discord(?:app)?\.com\/api\/webhooks\/\d+\//g },
  { nom: "cle AWS",                         re: /\bAKIA[0-9A-Z]{16}\b/g },
  { nom: "jeton de forge",                  re: /\b(?:ghp|gho|ghs|github_pat)_[A-Za-z0-9_]{20,}/g },
  { nom: "cle de paiement",                 re: /\b[sr]k_(?:live|test)_[A-Za-z0-9]{16,}/g },
  { nom: "jeton Bearer en clair",           re: /Bearer\s+[A-Za-z0-9._-]{30,}/g },
];

/* ------------------------------------------------------------------ */
/* Les deux exceptions, chacune justifiee                              */
/* ------------------------------------------------------------------ */

/* Une liste d'exceptions qui s'allonge est une liste qui ne protege plus.
   Chaque entree dit POURQUOI elle est la, et vise un fichier precis — pas
   un dossier, pas une extension. */
const TOLERE = [
  {
    fichier: "runtime.js",
    forme: "cle d'API 32 hex (forme Base44)",
    pourquoi: "morceau d'URL Mojang : le chemin de all.json porte une "
            + "empreinte de contenu, pas un identifiant",
    verifier: (txt, val) => txt.includes("java-runtime/" + val),
  },
  {
    fichier: "core/promo-hashes.json",
    forme: "cle d'API 32 hex (forme Base44)",
    pourquoi: "empreintes SHA-256 de codes promo ; le fichier declare "
            + "lui-meme que les codes en clair n'y figurent pas",
    verifier: (txt) => /"algorithm"\s*:\s*"sha256"/.test(txt),
  },
];

/* ------------------------------------------------------------------ */
/* Parcours                                                            */
/* ------------------------------------------------------------------ */

const IGNORE = new Set([
  "node_modules",   // dependances, pas notre code
  "dist",           // sortie de build, reconstruite
  ".claude",        // worktrees des sessions : des COPIES du depot, deja parcouru ici
  ".git",           // l'historique se verifie autrement, plus bas
  "build", ".gradle", "__pycache__",
  "assets",         // binaires : jars, textures
  "mods-source-1.21",
]);
const EXT = /[.](js|json|java|py|html|css|md|yml|yaml|sh|properties|txt|env)$/;

function fichiers(d, acc) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (IGNORE.has(e.name)) continue;
    const p = path.join(d, e.name);
    if (e.isDirectory()) { fichiers(p, acc); continue; }
    if (!EXT.test(e.name) && e.name !== ".gitignore") continue;
    acc.push(p);
  }
  return acc;
}

/** Ne rend jamais la valeur : un secret signale ne doit pas fuir dans un log. */
const masquer = (v) => v.length <= 8 ? "(" + v.length + " car.)"
                                     : v.slice(0, 4) + "..." + v.slice(-2) + " (" + v.length + " car.)";

function trouvailles(chemins) {
  const out = [];
  for (const p of chemins) {
    const rel = path.relative(ROOT, p).split(path.sep).join("/");
    let txt;
    try { txt = fs.readFileSync(p, "utf8"); } catch { continue; }

    for (const f of FORMES) {
      for (const m of txt.matchAll(f.re)) {
        const excuse = TOLERE.find((t) => t.fichier === rel && t.forme === f.nom
                                       && t.verifier(txt, m[0]));
        if (excuse) continue;
        out.push({ rel, forme: f.nom, apercu: masquer(m[0]) });
      }
    }
  }
  return out;
}

console.log("\n=== Aucun identifiant en dur dans les sources ===");
{
  const tous = fichiers(ROOT, []);
  ok(tous.length > 100, tous.length + " fichiers parcourus — le parcours trouve "
     + "bien l'arbre (un parcours vide passerait tout)");

  const trouves = trouvailles(tous);
  for (const t of trouves) console.log("      " + t.rel + " : " + t.forme + " " + t.apercu);
  ok(trouves.length === 0,
     trouves.length ? trouves.length + " identifiant(s) en dur — a retirer ET a "
                      + "faire tourner, un secret commite ne se retire pas"
                    : "aucune des " + FORMES.length + " formes surveillees n'apparait");
}

console.log("\n=== Le detecteur detecte vraiment ===");
{
  /* Un test qui ne sait pas echouer ne prouve rien. On lui donne un faux
     secret de chaque forme et on exige qu'il crie. */
  const os = require("os");
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "eg-sec-"));

  /* Les appats sont assembles a l'execution, jamais ecrits d'un seul tenant.
     Sans quoi ce fichier contiendrait lui-meme sept formes surveillees, et
     il faudrait l'exclure du parcours — c'est-a-dire creer, dans le seul
     fichier charge de la surveillance, le seul angle mort du depot. */
  const FAUX_HEX = "0123456789abcdef".repeat(2);
  const appats = {
    "a.js":    "const cle = " + JSON.stringify(FAUX_HEX) + ";",
    "b.js":    "-----BEGIN " + "RSA PRIVATE KEY" + "-----",
    "c.json":  JSON.stringify({ url: "https://dis" + "cord.com/api/webhooks/123456789/xyz" }),
    "d.js":    "const k = " + JSON.stringify("AKIA" + "IOSFODNN7EXAMPLE") + ";",
    "e.js":    "const t = " + JSON.stringify("ghp_" + "a".repeat(30)) + ";",
    "f.js":    "const s = " + JSON.stringify("sk_live_" + "b".repeat(20)) + ";",
    "g.js":    "headers: { Authorization: " + JSON.stringify("Bearer " + "c".repeat(40)) + " }",
  };
  for (const [n, c] of Object.entries(appats)) fs.writeFileSync(path.join(d, n), c);

  const vus = new Set(trouvailles(Object.keys(appats).map((n) => path.join(d, n)))
                      .map((t) => t.forme));
  for (const f of FORMES) {
    ok(vus.has(f.nom), "la forme « " + f.nom + " » est bien reconnue");
  }

  const q = trouvailles([path.join(d, "a.js")])[0];
  ok(q && !JSON.stringify(q).includes(FAUX_HEX),
     "et le rapport masque la valeur : " + (q ? q.apercu : "(rien)"));

  fs.rmSync(d, { recursive: true, force: true });
}

console.log("\n=== Les secrets locaux restent hors de git ===");
{
  /* Ces trois fichiers vivent sur le disque du proprietaire et nulle part
     ailleurs. La regle qui les protege peut disparaitre d'un .gitignore
     sans que personne le remarque. */
  const gitignore = fs.readFileSync(path.join(ROOT, ".gitignore"), "utf8");
  for (const f of [".claude/discord-webhook", ".claude/settings.local.json"]) {
    ok(gitignore.includes(f), f + " est toujours declare dans .gitignore");
  }

  const suivis = (() => {
    try {
      return execFileSync("git", ["ls-files", ".claude/"], { cwd: ROOT, encoding: "utf8" })
        .split("\n").map((s) => s.trim()).filter(Boolean);
    } catch { return null; }
  })();

  if (suivis === null) {
    console.log("      (git indisponible — verification de l'index sautee)");
  } else {
    const fuites = suivis.filter((f) => /discord-webhook|settings\.local|patchnote-last/.test(f));
    ok(fuites.length === 0,
       fuites.length ? "suivis par git alors qu'ils ne devraient pas : " + fuites.join(", ")
                     : "et aucun n'est suivi par git (" + suivis.length + " fichier(s) suivi(s) dans .claude/)");
  }
}

console.log("\n=== Aucune procedure n'installe un secret via l'historique ===");
{
  /* Une commande qui redirige une valeur vers `wrangler secret put` inscrit
     cette valeur dans l'historique du terminal — PSReadLine ecrit chaque
     commande dans ConsoleHost_history.txt, en clair, sur le disque. Une
     procedure de rotation ecrite ainsi compromet la cle qu'elle vient
     d'installer. Le README du relais l'a documentee de cette facon pendant
     des mois, alors que tester-cle-base44.js, un dossier a cote, refuse deja
     la cle en argument pour exactement cette raison.

     Le motif est assemble, comme les appats plus haut : ecrit d'un seul
     tenant, il ferait echouer ce fichier sur lui-meme. */
  const MOTIF = "(?:echo|printf|type|cat|Write-Output)\\b[^\\n|]*"
              + "\\|[^\\n]*\\bsecret\\s+put\\b";
  const detecteur = () => new RegExp(MOTIF, "gi");

  const coupables = [];
  for (const p of fichiers(ROOT, [])) {
    const rel = path.relative(ROOT, p).split(path.sep).join("/");
    let txt;
    try { txt = fs.readFileSync(p, "utf8"); } catch { continue; }
    for (const m of txt.matchAll(detecteur())) {
      coupables.push(rel + " : " + m[0].trim().slice(0, 60));
    }
  }
  ok(coupables.length === 0,
     coupables.length ? "un secret est pousse par un tube : " + coupables.join(" / ")
                      : "aucune procedure ne redirige un secret vers `secret put`");

  /* Et la detection tient : une procedure fautive serait bien vue. */
  const faute = ["echo " + JSON.stringify("UNE_CLE"),
                 "npx wrangler secret",
                 "put X"].join(" | ").replace(" | put", " put");
  ok(detecteur().test(faute), "et une procedure fautive serait bien reconnue");
}

console.log("\n=== Les installeurs egares ne peuvent pas etre commites ===");
{
  /* Le dossier du projet est sous Downloads : un installeur y atterrit sans
     qu'on l'ait voulu. Un depot a deja recu 293 Mo par cette porte. */
  const gitignore = fs.readFileSync(path.join(ROOT, ".gitignore"), "utf8");
  ok(/^\/\*\.exe$/m.test(gitignore) && /^\/\*\.msi$/m.test(gitignore),
     "/*.exe et /*.msi sont ignores a la racine");

  let suivis = [];
  try {
    suivis = execFileSync("git", ["ls-files", "*.exe", "*.msi"], { cwd: ROOT, encoding: "utf8" })
      .split("\n").map((s) => s.trim()).filter(Boolean);
  } catch { /* git indisponible : l'assertion ci-dessus suffit */ }
  ok(suivis.length === 0,
     suivis.length ? "binaires suivis par git : " + suivis.join(", ")
                   : "et aucun binaire d'installation n'est suivi");
}

console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
process.exitCode = fails ? 1 : 0;
