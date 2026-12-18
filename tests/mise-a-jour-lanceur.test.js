"use strict";

/*
 * Le parcours complet d'une mise a jour contre un FAUX relais : demande de liens,
 * telechargement du manifeste et de la signature, verification, refus des versions
 * qui ne sont pas plus recentes, renouvellement du lien, puis fichiers prets.
 * (Le detail du format et de l'echange est dans mise-a-jour.test.js.)
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const crypto = require("crypto");

const U = require("../core/Updater");
const { preparerMiseAJour } = require("../core/MajLanceur");

let erreurs = 0;
function ok(cond, label) {
  if (cond) console.log("  ok     " + label);
  else { console.log("  ECHEC  " + label); erreurs++; }
}
const ecrire = (d, rel, contenu) => { const p = path.join(d, ...rel.split("/")); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, contenu); };

const cles = crypto.generateKeyPairSync("ed25519");
const PEM = cles.privateKey.export({ type: "pkcs8", format: "pem" });
const PUB = crypto.createPublicKey(cles.privateKey).export({ type: "spki", format: "der" }).subarray(-32).toString("hex");
const AUTRE = crypto.generateKeyPairSync("ed25519").privateKey.export({ type: "pkcs8", format: "pem" });

function publier(version, dossier, clePem) {
  const { manifeste, charge } = U.construireCharge(dossier, version);
  const m = Buffer.from(JSON.stringify(manifeste));
  return { version, manifeste: m, signature: Buffer.from(U.signer(m, clePem)), charge: Buffer.concat(charge) };
}

(async () => {
  const racine = fs.mkdtempSync(path.join(os.tmpdir(), "oryven-lanceur-"));
  try {
    const v1 = path.join(racine, "v1"), v2 = path.join(racine, "v2"), inst = path.join(racine, "inst");
    const gros = crypto.randomBytes(900 * 1024);
    for (const d of [v1, inst]) { ecrire(d, "app.bin", gros); ecrire(d, "lisezmoi.txt", "un"); }
    ecrire(v2, "app.bin", Buffer.concat([gros.subarray(0, 600 * 1024), crypto.randomBytes(1024), gros.subarray(601 * 1024)]));
    ecrire(v2, "lisezmoi.txt", "deux");

    let publie = publier("2.0.0", v2, PEM);
    let versionAnnoncee = "2.0.0";
    let demandes = [];
    let refusCharge = 0;

    const srv = http.createServer((req, res) => {
      const nom = req.url.split("?")[0].slice(1);
      const corps = nom === "manifeste" ? publie.manifeste : nom === "signature" ? publie.signature : nom === "charge" ? publie.charge : null;
      if (!corps) { res.writeHead(404); return res.end(); }
      if (nom === "charge" && refusCharge > 0) { refusCharge--; res.writeHead(403); return res.end(); }
      const r = /bytes=(\d+)-(\d+)/.exec(req.headers.range || "");
      if (r) {
        const a = +r[1], b = Math.min(+r[2], corps.length - 1);
        res.writeHead(206, { "Content-Range": `bytes ${a}-${b}/${corps.length}`, "Content-Length": b - a + 1 });
        return res.end(corps.subarray(a, b + 1));
      }
      res.writeHead(200, { "Content-Length": corps.length });
      res.end(corps);
    });
    await new Promise((r) => srv.listen(0, "127.0.0.1", r));
    const base = "http://127.0.0.1:" + srv.address().port + "/";
    const lien = async (nom) => { demandes.push(nom); return { version: versionAnnoncee, url: base + nom + "?sig=" + demandes.length }; };

    const commun = (extra) => Object.assign({
      dossier: inst, versionCourante: "1.0.0", cle: PUB, staging: path.join(racine, "stg-" + Math.random().toString(36).slice(2)),
      lien, autoriserLocal: true,
    }, extra);
    const refus = async (p) => { try { await preparerMiseAJour(p); return null; } catch (e) { return e.code || e.message; } };

    console.log("\n=== Le chemin heureux ===");
    const evts = [];
    const stg = path.join(racine, "stg-ok");
    const r = await preparerMiseAJour(commun({ staging: stg, progres: (e) => evts.push(e.phase) }));
    ok(r.version === "2.0.0", "la version preparee est la 2.0.0");
    ok(fs.existsSync(path.join(stg, "pret.json")), "pret.json existe");
    ok(fs.readFileSync(path.join(stg, "fichiers", "lisezmoi.txt"), "utf8") === "deux", "le fichier modifie est dans le dossier de preparation");
    ok(fs.readFileSync(path.join(stg, "fichiers", "app.bin")).equals(fs.readFileSync(path.join(v2, "app.bin"))), "le gros fichier est reconstruit octet pour octet");
    ok(r.plan.octets < gros.length / 2, "on n'a telecharge que les blocs qui changent (" + r.plan.octets + " octets)");
    ok(evts.includes("pret"), "la progression annonce « pret »");
    ok(demandes[0] === "manifeste" && demandes[1] === "signature", "le relais est interroge pour le manifeste puis la signature");

    console.log("\n=== Ce que le reseau n'a pas le droit de decider ===");
    ok(await refus(commun({ cle: crypto.createPublicKey(crypto.generateKeyPairSync("ed25519").privateKey).export({ type: "spki", format: "der" }).subarray(-32).toString("hex") })) === "signature_invalide",
      "une autre cle publique : signature refusee");
    publie = publier("2.0.0", v2, AUTRE);
    ok(await refus(commun()) === "signature_invalide", "un manifeste signe par une AUTRE cle est refuse");
    publie = publier("2.0.0", v2, PEM);
    ok(await refus(commun({ versionCourante: "2.0.0" })) === "pas_plus_recente", "meme version : rien a faire");
    ok(await refus(commun({ versionCourante: "3.0.0" })) === "pas_plus_recente", "version plus ANCIENNE : refusee (pas de retour en arriere)");
    ok(await refus(commun({ versionCourante: "1.10.0" })) === null, "1.10.0 -> 2.0.0 : la comparaison est numerique");
    versionAnnoncee = "2.0.1";
    ok(await refus(commun()) === "publication_en_cours", "le relais annonce une autre version que le manifeste : on s'arrete");
    versionAnnoncee = "2.0.0";
    publie = publier("2.0.0", v2, PEM);
    const mm = JSON.parse(publie.manifeste); mm.minimum = "1.5.0";
    const mOcts = Buffer.from(JSON.stringify(mm));
    publie = { ...publie, manifeste: mOcts, signature: Buffer.from(U.signer(mOcts, PEM)) };
    ok(await refus(commun()) === "trop_ancienne", "au-dessous de « minimum » : il faut reinstaller depuis le site");
    publie = publier("2.0.0", v2, PEM);

    console.log("\n=== Les liens qui expirent ===");
    demandes = [];
    refusCharge = 1;
    const apres = await preparerMiseAJour(commun({ groupeMax: 64 * 1024 }));
    ok(apres.version === "2.0.0", "un lien refuse (403) est renouvele une fois, la mise a jour aboutit");
    ok(demandes.filter((n) => n === "charge").length >= 2, "le relais a ete reinterroge pour la charge (" + demandes.filter((n) => n === "charge").length + " fois)");

    console.log("\n=== Un fichier ne vient pas de n'importe ou ===");
    const lienMauvais = async (nom) => ({ version: "2.0.0", url: "http://127.0.0.1:1/" + nom });
    ok(await refus(commun({ lien: lienMauvais })) === "reseau", "un lien injoignable n'installe rien (reseau)");
    ok(await refus(commun({ lien: async (nom) => ({ version: "2.0.0", url: "http://exemple.invalid/" + nom }) })) === "transport_refuse", "un lien http:// vers un autre hote est refuse meme en test");
    ok(await refus(commun({ autoriserLocal: false })) === "transport_refuse", "sans HTTPS, refuse (transport_refuse)");
    ok(await refus(commun({ lien: async () => null })) === "relais", "le relais ne repond rien : refus propre");

    await new Promise((res) => srv.close(res));
  } finally {
    fs.rmSync(racine, { recursive: true, force: true });
  }
  console.log("\n--- Erreurs ---\n  " + (erreurs || "aucune"));
  process.exit(erreurs ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
