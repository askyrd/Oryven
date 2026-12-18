"use strict";

/* La signature SignPath dans la CI : inactive par defaut, dans le bon ordre, sans rien casser. */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const yml = fs.readFileSync(path.join(ROOT, ".github/workflows/build.yml"), "utf8").replace(/\r\n/g, "\n");
let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const jobs = {};
{
  const iJobs = yml.indexOf("\njobs:\n");
  const parts = yml.slice(iJobs).split(/\n  (?=[a-z0-9]+:\n)/);
  for (const p of parts.slice(1)) jobs[p.slice(0, p.indexOf(":"))] = p;
}
const exe = jobs.exe, release = jobs.release;
const pos = (t, s) => t.indexOf(s);

console.log("\n=== Inactive tant que le projet n'est pas accepte ===");
const signataires = yml.split("\n").filter((l) => /^\s+- name: .*(signer|a signer|signe)/i.test(l));
ok(signataires.length === 6, "six etapes de signature : " + signataires.length);
for (const m of yml.matchAll(/- name: (Deposer l'(?:executable|installeur) a signer|Signer l'(?:executable|installeur)|Remplacer par l'(?:executable|installeur) signe)\n((?:        .*\n)+)/g)) {
  ok(/if: \$\{\{ vars\.SIGNPATH_ORGANIZATION_ID != ''/.test(m[2]), m[1] + " : ne tourne que si SIGNPATH_ORGANIZATION_ID est pose");
}
ok(/startsWith\(github\.ref, 'refs\/tags\/v'\)/.test(exe.slice(pos(exe, "Deposer l'executable"), pos(exe, "Compresser"))), "l'executable n'est signe que sur etiquette de version");
ok(!/signpath/i.test(yml.replace(/signpath\/github-action-submit-signing-request@[0-9a-f]{40} # v[0-9.]+/g, "").split("\n").filter((l) => !/^\s*#/.test(l) && !/SIGNPATH_|slug|signpath\.org|SignPath/.test(l)).join("\n")), "aucune autre reference a SignPath dans le code du workflow");

console.log("\n=== L'ordre ===");
ok(pos(exe, "Signer l'executable") > pos(exe, "npm run dist") && pos(exe, "Signer l'executable") < pos(exe, "- name: Compresser"), "executable : construit, signe, PUIS archive");
const rel = release;
ok(pos(rel, "Construire l'installeur") < pos(rel, "Signer l'installeur") && pos(rel, "Signer l'installeur") < pos(rel, "Calculer l'empreinte"), "installeur : construit, signe, PUIS empreinte");
ok(pos(rel, "Calculer l'empreinte") < pos(rel, "Construire la mise a jour"), "le manifeste de mise a jour part de l'archive deja signee");

console.log("\n=== Les garde-fous ===");
ok(/\{ echo "::error::SignPath n'a rendu aucun executable\." ; exit 1; \}|SignPath n'a rendu aucun executable/.test(exe), "un executable absent arrete la release");
ok(/= "MZ"/.test(exe) && /-gt "\$\(stat -c%s "\$vieux"\)"/.test(exe), "le fichier rendu doit etre un executable plus gros que l'original (donc signe)");
ok(/= "MZ"/.test(rel) && /-gt "\$\(stat -c%s "livraison\/\$nom"\)"/.test(rel), "meme controle pour l'installeur");
ok(/actions: read/.test(exe.slice(0, 600)) && /actions: read/.test(rel.slice(0, 900)), "les deux taches declarent actions: read, et rien de plus large");
ok(!/^\s+(contents|id-token|packages): write/m.test(yml), "aucun droit d'ecriture ajoute");
ok(/api-token: \$\{\{ secrets\.SIGNPATH_API_TOKEN \}\}/.test(yml), "le jeton vient d'un secret");
ok(!/echo[^\n]*SIGNPATH_API_TOKEN|env:[^\n]*\n[^\n]*SIGNPATH_API_TOKEN/.test(yml), "le jeton n'est jamais affiche ni passe a un script");
ok(/github-action-submit-signing-request@[0-9a-f]{40} # v3\.3/.test(yml), "l'action est epinglee par empreinte de commit");
ok(/SIGNE: \$\{\{ vars\.SIGNPATH_ORGANIZATION_ID != '' && 'oui' \|\| 'non' \}\}/.test(release) && /Le binaire n'est pas signe/.test(release), "les notes de version disent vrai : signe ou non");

console.log("\n=== Le depot public ne sert pas de binaire non signe ===");
{
  const i = yml.indexOf("name: Oryven-Client-windows");
  const bloc = yml.slice(yml.lastIndexOf("      - ", i - 40), i);
  ok(/if: \$\{\{ startsWith\(github\.ref, 'refs\/tags\/v'\) \|\| github\.repository != 'askyrd\/Oryven-Client' \}\}/.test(bloc),
     "l'archive du build n'est deposee, dans le depot public, que sur etiquette");
  ok(/needs: exe/.test(release) && /name: Oryven-Client-windows/.test(release), "la tache release la recupere toujours (sur etiquette, elle existe)");
  ok(/if: startsWith\(github\.ref, 'refs\/tags\/v'\)/.test(release), "…et ne tourne que sur etiquette");
}

console.log("\n=== Les documents ===");
const doc = fs.readFileSync(path.join(ROOT, "docs/SIGNATURE.md"), "utf8");
ok(/SIGNPATH_ORGANIZATION_ID/.test(doc) && /SIGNPATH_API_TOKEN/.test(doc), "docs/SIGNATURE.md nomme la variable et le secret a poser");
for (const slug of ["oryven-client", "release-signing", "artifact-configuration-slug: executable", "artifact-configuration-slug: installeur"]) {
  const [k, v] = slug.includes(":") ? slug.split(": ") : [null, slug];
  ok(yml.includes(slug) || (k === null && yml.includes(v)), "le workflow utilise « " + slug + " »");
}
ok(/<pe-file path="Oryven Client\.exe">/.test(doc) && /Oryven-Client-Setup-\*\.exe/.test(doc), "les modeles de configuration d'artefact couvrent les deux fichiers");
const pol = fs.readFileSync(path.join(ROOT, "CODE_SIGNING_POLICY.md"), "utf8");
ok(/Free code signing provided by \[SignPath\.io\]/.test(pol) && /Oryven Client\.exe/.test(pol) && /Setup/.test(pol), "CODE_SIGNING_POLICY.md : mention SignPath et fichiers signes");
ok(/tagged release/.test(pol), "…et la promesse « seulement sur etiquette » que le workflow tient");

console.log(fails ? "\n" + fails + " test(s) en echec" : "\nTous les tests passent");
process.exit(fails ? 1 : 0);
