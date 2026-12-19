"use strict";

/* La mise a jour differentielle et signee (core/Updater.js).
 *
 * ------------------------------------------------------------------------
 * Ce qui doit tenir
 * ------------------------------------------------------------------------
 *
 * Une mise a jour qui se trompe ne se voit pas avant qu'un joueur ne puisse
 * plus ouvrir le launcher. Chaque garantie annoncee a donc son test, rejouee
 * sur de VRAIS fichiers et un VRAI serveur HTTP local (avec les en-tetes
 * Range), pas sur des doublures :
 *
 *   - une signature fausse, absente ou celle d'une autre cle est refusee ;
 *   - un manifeste qui sort du dossier d'installation est refuse ;
 *   - seuls les blocs modifies sont telecharges ;
 *   - un bloc corrompu, un transfert tronque, un serveur qui flanche : refus ou
 *     nouvel essai, jamais une version a moitie assemblee ;
 *   - un telechargement interrompu reprend sans repartir de zero ;
 *   - (Windows) l'echange remplace les fichiers, retire les anciens, garde la
 *     sauvegarde, relance le launcher — et remet TOUT en place au moindre echec.
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const crypto = require("crypto");
const { spawn } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const U = require(ROOT + "/core/Updater");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const BLOC = U.TAILLE_BLOC;
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

/* Octets reproductibles, peu compressibles. */
function alea(graine, n) {
  const out = Buffer.alloc(n);
  let off = 0, i = 0;
  while (off < n) {
    const h = crypto.createHash("sha256").update(graine + ":" + i++).digest();
    h.copy(out, off, 0, Math.min(32, n - off));
    off += 32;
  }
  return out;
}

const racineTest = fs.mkdtempSync(path.join(os.tmpdir(), "oryven-maj-"));
const dossier = (nom) => { const d = path.join(racineTest, nom); fs.mkdirSync(d, { recursive: true }); return d; };
function poser(racine, rel, octets) {
  const f = path.join(racine, ...rel.split("/"));
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, octets);
}
function empreintes(racine) {
  const out = {};
  (function parcourir(d, pre) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const rel = pre ? pre + "/" + e.name : e.name;
      if (e.isDirectory()) parcourir(path.join(d, e.name), rel);
      else out[rel] = U.sha256Hex(fs.readFileSync(path.join(d, e.name)));
    }
  })(racine, "");
  return out;
}
/* Tient un fichier comme un exe en cours d'execution (ouverture sans partage
   d'ecriture) pendant `ms`, et ne rend la main qu'une fois le verrou pose. */
async function tenir(fichier, ms) {
  const p = fichier.split("'").join("''");
  const vivant = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
    "$f=[IO.File]::Open('" + p + "','Open','Read','Read'); Start-Sleep -Milliseconds " + ms + "; $f.Close()"],
    { stdio: "ignore", windowsHide: true });
  for (let i = 0; i < 150; i++) {
    try { fs.closeSync(fs.openSync(fichier, "a")); } catch { return vivant; }
    await dormir(100);
  }
  throw new Error("verrou jamais pose sur " + fichier);
}

const memes = (a, b) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());

/* Un vrai petit executable Windows pour que l'application puisse le relancer. */
const EXE_REEL = process.platform === "win32"
  ? fs.readFileSync(path.join(process.env.SystemRoot || "C:\\Windows", "System32", "whoami.exe"))
  : alea("exe", 70000);

/* --- Deux versions : 1.0.0 (installee) et 2.0.0 (publiee) --------------- */
function versionA(racine) {
  poser(racine, "Oryven Client.exe", EXE_REEL);
  poser(racine, "resources/app.asar", alea("asar", 6 * BLOC));
  poser(racine, "resources/app.asar.unpacked/assets/fond/menu.pack", alea("pack", 8 * BLOC));
  poser(racine, "data/stable.bin", alea("stable", 3 * BLOC + 77));
  poser(racine, "data/disparait.txt", Buffer.from("retire en 2.0.0"));
  poser(racine, "Dossier avec espace/x+y.dat", alea("espace", 1000));
  poser(racine, "vide.txt", Buffer.alloc(0));
}
function versionB(racine) {
  /* L'executable change de quelques octets de recouvrement (comme l'empreinte
     d'app.asar), app.asar change dans UN bloc, un fichier apparait, un autre part. */
  poser(racine, "Oryven Client.exe", Buffer.concat([EXE_REEL, alea("recouvrement-2", 64)]));
  const asar = alea("asar", 6 * BLOC);
  alea("modifie", 500).copy(asar, 2 * BLOC + 1000);
  poser(racine, "resources/app.asar", asar);
  poser(racine, "resources/app.asar.unpacked/assets/fond/menu.pack", alea("pack", 8 * BLOC));
  poser(racine, "data/stable.bin", alea("stable", 3 * BLOC + 77));
  poser(racine, "data/nouveau.json", Buffer.from('{"neuf":true}'));
  poser(racine, "Dossier avec espace/x+y.dat", alea("espace", 1000));
  poser(racine, "vide.txt", Buffer.alloc(0));
}

const PEM_PRIVE = (() => { const { privateKey } = crypto.generateKeyPairSync("ed25519"); return { pem: privateKey.export({ type: "pkcs8", format: "pem" }), pub: crypto.createPublicKey(privateKey).export({ type: "spki", format: "der" }).subarray(-32).toString("hex") }; })();
const AUTRE = (() => { const { privateKey } = crypto.generateKeyPairSync("ed25519"); return privateKey.export({ type: "pkcs8", format: "pem" }); })();

/* Un serveur qui sert un fichier avec Range, et qu'on peut rendre mechant. */
function servir(fichier, comportement = {}) {
  const etat = { requetes: 0, octets: 0, plages: [] };
  const serveur = http.createServer((req, res) => {
    etat.requetes++;
    const m = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range || "");
    if (!m) { res.writeHead(416); return res.end(); }
    const debut = +m[1], fin = +m[2];
    if (comportement.echecsInitiaux && etat.requetes <= comportement.echecsInitiaux) { res.writeHead(503); return res.end(); }
    if (comportement.coupureApres !== undefined && etat.requetes > comportement.coupureApres) { res.writeHead(503); return res.end(); }
    const tout = fs.readFileSync(fichier);
    let morceau = tout.subarray(debut, fin + 1);
    if (comportement.corrompre) { morceau = Buffer.from(morceau); morceau[Math.floor(morceau.length / 2)] ^= 0xff; }
    if (comportement.tronquer) morceau = morceau.subarray(0, Math.max(0, morceau.length - 5));
    etat.octets += morceau.length;
    etat.plages.push([debut, fin]);
    res.writeHead(206, { "Content-Range": "bytes " + debut + "-" + fin + "/" + tout.length, "Content-Length": morceau.length });
    res.end(morceau);
  });
  return new Promise((resolve) => serveur.listen(0, "127.0.0.1", () => {
    etat.url = "http://127.0.0.1:" + serveur.address().port + "/update-payload.bin";
    etat.fermer = () => new Promise((r) => serveur.close(r));
    resolve(etat);
  }));
}

async function main() {
  console.log("=== 1. La signature ===");
  const A0 = dossier("a0"); versionA(A0);
  const B0 = dossier("b0"); versionB(B0);
  const { manifeste, charge, tailleCharge } = U.construireCharge(B0, "2.0.0");
  const octets = Buffer.from(JSON.stringify(manifeste));
  const signature = U.signer(octets, PEM_PRIVE.pem);

  ok(U.verifierSignature(octets, signature, PEM_PRIVE.pub), "une signature authentique est acceptee");
  ok(!U.verifierSignature(Buffer.concat([octets, Buffer.from(" ")]), signature, PEM_PRIVE.pub), "un manifeste altere d'un octet est refuse");
  ok(!U.verifierSignature(octets, U.signer(octets, AUTRE), PEM_PRIVE.pub), "la signature d'une AUTRE cle est refusee");
  ok(!U.verifierSignature(octets, "", PEM_PRIVE.pub) && !U.verifierSignature(octets, "pas-du-base64!!", PEM_PRIVE.pub), "une signature vide ou illisible est refusee");
  ok(!U.verifierSignature(octets, signature, "zz"), "une cle publique illisible ne fait pas passer la verification");
  let code = null;
  try { U.lireManifeste(octets, U.signer(octets, AUTRE), PEM_PRIVE.pub); } catch (e) { code = e.code; }
  ok(code === "signature_invalide", "lireManifeste refuse avant meme de lire le JSON (" + code + ")");
  ok(U.lireManifeste(octets, signature, PEM_PRIVE.pub).version === "2.0.0", "lireManifeste rend le manifeste d'une signature valide");

  console.log("\n=== 2. Les versions ===");
  ok(U.comparerVersions("1.27.0", "1.28.0") === -1 && U.comparerVersions("1.28.0", "1.28.0") === 0 && U.comparerVersions("1.10.0", "1.9.9") === 1,
     "comparaison numerique (1.10.0 > 1.9.9)");

  console.log("\n=== 3. Un manifeste ne sort pas du dossier d'installation ===");
  const casse = (mut) => { const c = JSON.parse(JSON.stringify(manifeste)); mut(c); try { U.validerManifeste(c); return false; } catch (e) { return e.code === "manifeste_invalide"; } };
  for (const [nom, chemin] of [["..", "../evil.exe"], ["segment ..", "a/../../evil"], ["absolu", "/evil"], ["lettre de lecteur", "C:/evil"],
    ["antislash", "a\\b"], ["pourcent", "a%PATH%b"], ["esperluette", "a&calc"], ["parenthese", "a(b)"], ["point d'exclamation", "a!b"],
    ["nom reserve", "data/con.txt"], ["point final", "a./b"], ["espace final", "a /b"], ["vide", ""], ["double barre", "a//b"]]) {
    ok(casse((c) => { c.fichiers[0].chemin = chemin; }), "chemin refuse : " + nom);
  }
  ok(casse((c) => { c.fichiers[1].chemin = c.fichiers[0].chemin.toUpperCase(); }), "deux chemins qui ne different que par la casse : refuses (Windows)");
  ok(casse((c) => { c.version = "1.2"; }), "version mal formee refusee");
  ok(casse((c) => { c.format = 2; }), "format inconnu refuse");
  ok(casse((c) => { c.fichiers[1].taille += 1; }), "taille differente de la somme des blocs : refusee");
  ok(casse((c) => { c.fichiers[1].blocs[0].o = c.charge.taille; }), "bloc hors de la charge utile : refuse");
  ok(casse((c) => { c.fichiers[1].sha256 = "xyz"; }), "empreinte mal formee refusee");
  ok(casse((c) => { c.fichiers = []; }), "liste de fichiers vide refusee");
  ok(U.cheminSur("resources/app.asar.unpacked/assets/mods/fabric-api-0.141.6+1.21.11.jar"), "un nom reel (avec +) est accepte");
  ok(U.cheminSur("Dossier avec espace/x+y.dat"), "un nom avec espace est accepte");

  console.log("\n=== 4. Le decoupage et le plan ===");
  const sommeBlocs = manifeste.fichiers.reduce((s, f) => s + f.blocs.reduce((t, b) => t + b.c, 0), 0);
  ok(tailleCharge <= sommeBlocs, "les blocs identiques ne sont ecrits qu'une fois (" + tailleCharge + " <= " + sommeBlocs + ")");
  ok(manifeste.fichiers.find((f) => f.chemin === "vide.txt").blocs.length === 0, "un fichier vide n'a aucun bloc");
  const dossierCharge = dossier("charge");
  const fichierCharge = path.join(dossierCharge, "update-payload.bin");
  fs.writeFileSync(fichierCharge, Buffer.concat(charge));
  ok(fs.statSync(fichierCharge).size === tailleCharge, "la charge utile fait la taille annoncee");

  const A = dossier("a"); versionA(A);
  const plan = await U.planifier(A, manifeste);
  const completCompresse = manifeste.fichiers.reduce((s, f) => s + f.blocs.reduce((t, b) => t + b.c, 0), 0);
  ok(plan.fichiers.map((x) => x.f.chemin).sort().join() === "Oryven Client.exe,data/nouveau.json,resources/app.asar",
     "seuls les trois fichiers qui ont change sont a refaire (" + plan.fichiers.map((x) => x.f.chemin).join(", ") + ")");
  ok(plan.identiques === 4, "les quatre autres sont reconnus identiques sans rien telecharger (" + plan.identiques + ")");
  ok(plan.aTelecharger.size <= 3, "au plus trois blocs a telecharger : le recouvrement de l'exe, le bloc d'app.asar, le JSON (" + plan.aTelecharger.size + ")");
  ok(plan.octets < completCompresse / 10, "cela coute moins du dixieme du dossier (" + plan.octets + " octets sur " + completCompresse + ")");

  console.log("\n=== 5. Le transport ===");
  let refus = false;
  try { U.fournisseurHttp("http://exemple.org/p.bin"); } catch (e) { refus = e.code === "transport_refuse"; }
  ok(refus, "http:// est refuse hors boucle locale");
  refus = false;
  try { U.fournisseurHttp("http://127.0.0.1:1/p.bin"); } catch (e) { refus = e.code === "transport_refuse"; }
  ok(refus, "meme la boucle locale en http est refusee, sauf demande explicite (tests)");

  {
    const mini = http.createServer((req, res) => {
      if (req.url === "/m.json") { res.writeHead(200); return res.end(octets); }
      if (req.url === "/gros") { res.writeHead(200); return res.end(Buffer.alloc(5000)); }
      if (req.url === "/r") { res.writeHead(302, { Location: "/m.json" }); return res.end(); }
      res.writeHead(404); res.end();
    });
    await new Promise((r) => mini.listen(0, "127.0.0.1", r));
    const base = "http://127.0.0.1:" + mini.address().port;
    const lu = await U.telechargerPetit(base + "/r", 1 << 20, { autoriserLocal: true });
    ok(lu.equals(octets), "un petit fichier se telecharge en entier, redirection suivie");
    let code = null;
    try { await U.telechargerPetit(base + "/gros", 1000, { autoriserLocal: true }); } catch (e) { code = e.code; }
    ok(code === "reseau", "un fichier plus gros que le plafond est refuse (" + code + ")");
    code = null;
    try { await U.telechargerPetit(base + "/m.json", 1 << 20); } catch (e) { code = e.code; }
    ok(code === "transport_refuse", "sans autorisation explicite, http:// est refuse");
    await new Promise((r) => mini.close(r));
  }

  console.log("\n=== 6. Telechargement et assemblage ===");
  {
    const srv = await servir(fichierCharge);
    const staging = path.join(racineTest, "staging-ok");
    const progres = [];
    const pret = await U.preparer(plan, octets, staging, {
      fournisseur: U.fournisseurHttp(srv.url, { autoriserLocal: true }),
      progres: (p) => progres.push(p),
    });
    ok(pret.version === "2.0.0" && fs.existsSync(path.join(staging, "pret.json")), "pret.json existe, version 2.0.0");
    const attendu = empreintes(B0);
    const obtenu = empreintes(path.join(staging, "fichiers"));
    for (const rel of ["Oryven Client.exe", "resources/app.asar", "data/nouveau.json"]) {
      ok(obtenu[rel] === attendu[rel], rel + " reconstruit octet pour octet");
    }
    ok(!obtenu["data/stable.bin"] && !obtenu["vide.txt"], "les fichiers inchanges ne sont pas recopies");
    ok(U.lireManifeste(fs.readFileSync(path.join(staging, "fichiers", U.NOM_MANIFESTE_INSTALLE)), signature, PEM_PRIVE.pub).version === "2.0.0",
       "le manifeste signe voyage avec les fichiers");
    ok(srv.octets <= plan.octets + 16, "le reseau n'a vu passer que les blocs manquants (" + srv.octets + " octets)");
    ok(progres.length > 0 && progres[progres.length - 1].phase === "pret" && progres.some((p) => p.phase === "telechargement" && p.octets > 0),
       "la progression est annoncee (telechargement puis pret)");
    await srv.fermer();
  }

  console.log("\n=== 7. Les transferts qui tournent mal ===");
  {
    const srv = await servir(fichierCharge, { corrompre: true });
    const staging = path.join(racineTest, "staging-corrompu");
    let erreur = null;
    try { await U.preparer(plan, octets, staging, { fournisseur: U.fournisseurHttp(srv.url, { autoriserLocal: true }) }); } catch (e) { erreur = e; }
    ok(erreur && ["hash_incorrect", "bloc_corrompu"].includes(erreur.code), "un octet change en route : refuse (" + (erreur && erreur.code) + ")");
    ok(!fs.existsSync(path.join(staging, "pret.json")), "aucun pret.json : rien ne peut etre applique");
    await srv.fermer();
  }
  {
    const srv = await servir(fichierCharge, { tronquer: true });
    let erreur = null;
    try { await U.preparer(plan, octets, path.join(racineTest, "staging-tronque"), { fournisseur: U.fournisseurHttp(srv.url, { autoriserLocal: true, delai: 3000 }) }); } catch (e) { erreur = e; }
    ok(erreur && erreur.code === "reseau", "une reponse tronquee est refusee (" + (erreur && erreur.code) + ")");
    await srv.fermer();
  }
  {
    const srv = await servir(fichierCharge, { echecsInitiaux: 2 });
    const staging = path.join(racineTest, "staging-flanche");
    const pret = await U.preparer(plan, octets, staging, { fournisseur: U.fournisseurHttp(srv.url, { autoriserLocal: true }), parallele: 1 });
    ok(pret.version === "2.0.0", "un serveur qui repond 503 deux fois est retente et finit par passer");
    await srv.fermer();
  }
  {
    let erreur = null;
    try { await U.preparer(plan, octets, path.join(racineTest, "staging-annule"), { fournisseur: { lire: async () => { throw new Error("ne devrait pas etre appele"); } }, annule: () => true }); } catch (e) { erreur = e; }
    ok(erreur && erreur.code === "annule", "annuler interrompt avant tout telechargement");
  }

  console.log("\n=== 8. La reprise apres interruption ===");
  {
    /* Plan sur un dossier vide : beaucoup de blocs, donc plusieurs requetes. */
    const vide = dossier("vide");
    const planGros = await U.planifier(vide, manifeste);
    const staging = path.join(racineTest, "staging-reprise");
    const srv1 = await servir(fichierCharge, { coupureApres: 2 });
    let erreur = null;
    try { await U.preparer(planGros, octets, staging, { fournisseur: U.fournisseurHttp(srv1.url, { autoriserLocal: true, delai: 3000 }), parallele: 1, groupeMax: 512 * 1024 }); } catch (e) { erreur = e; }
    ok(erreur !== null && !fs.existsSync(path.join(staging, "pret.json")), "coupure en cours de route : echec, pas de pret.json");
    const gardes = fs.existsSync(path.join(staging, "blocs")) ? fs.readdirSync(path.join(staging, "blocs")).filter((n) => !n.endsWith(".tmp")).length : 0;
    ok(gardes > 0, "les blocs deja verifies sont gardes (" + gardes + ")");
    await srv1.fermer();

    const srv2 = await servir(fichierCharge);
    const pret = await U.preparer(planGros, octets, staging, { fournisseur: U.fournisseurHttp(srv2.url, { autoriserLocal: true }), parallele: 1, groupeMax: 512 * 1024 });
    ok(pret.version === "2.0.0" && fs.existsSync(path.join(staging, "pret.json")), "la reprise va au bout");
    ok(srv2.octets < planGros.octets, "elle ne retelecharge pas ce qui est deja la (" + srv2.octets + " sur " + planGros.octets + " octets)");
    ok(memes(empreintes(path.join(staging, "fichiers")), Object.assign({}, empreintes(B0), { [U.NOM_MANIFESTE_INSTALLE]: U.sha256Hex(octets) })),
       "le resultat est identique a la version publiee, fichier par fichier");
    await srv2.fermer();
  }

  console.log("\n=== 9. Ce qui part, ce qui reste ===");
  const sup = U.fichiersSupprimes(JSON.parse(JSON.stringify(
    U.construireCharge(A0, "1.0.0").manifeste)), manifeste);
  ok(sup.join() === "data/disparait.txt", "un fichier absent de la nouvelle version est a retirer (" + sup.join() + ")");
  ok(U.fichiersSupprimes(null, manifeste).length === 0, "sans manifeste installe on ne supprime rien (fichiers inconnus : intouchables)");
  ok(U.dossierModifiable(A) && !U.dossierModifiable(path.join(racineTest, "n-existe-pas")), "on sait dire si le dossier est modifiable");

  {
    /* Le script tourne detache, donc sans console : tout programme externe
       s'en creerait une, visible (Windows Terminal ignore windowsHide), et
       « find » y restait bloque. Seules les commandes internes de cmd. */
    const script = U.scriptApplication().toLowerCase();
    const externes = ["tasklist", "find", "ping", "timeout", "powershell", "choice", "waitfor", "robocopy", "xcopy"]
      .filter((x) => new RegExp("(^|[\\s|(&])" + x + "(\\.exe)?([\\s\"]|$)", "m").test(script));
    ok(externes.length === 0, "le script n'appelle aucun programme externe (" + (externes.join(", ") || "aucun") + ")");
  }

  if (process.platform !== "win32") {
    console.log("\n(L'echange par cmd.exe n'est teste que sous Windows.)");
    return;
  }

  console.log("\n=== 10. L'echange (Windows) : le chemin heureux ===");
  {
    const inst = dossier("inst"); versionA(inst);
    /* Un fichier que la mise a jour ne connait pas doit survivre (le desinstalleur NSIS). */
    poser(inst, "Desinstaller.exe", Buffer.from("desinstalleur"));
    const planX = await U.planifier(inst, manifeste);
    const srv = await servir(fichierCharge);
    const staging = path.join(racineTest, "staging-echange");
    await U.preparer(planX, octets, staging, { fournisseur: U.fournisseurHttp(srv.url, { autoriserLocal: true }) });
    await srv.fermer();

    const resultat = path.join(racineTest, "resultat-ok.txt");
    const vivant = await tenir(path.join(inst, "Oryven Client.exe"), 1500);
    const t0 = Date.now();
    U.lancerApplication({ dossier: inst, staging, exe: "Oryven Client.exe", pid: vivant.pid, version: "2.0.0", resultat, supprimes: sup });
    await dormir(400);
    ok(empreintes(inst)["resources/app.asar"] === U.sha256Hex(fs.readFileSync(path.join(A, "resources/app.asar"))), "tant que le launcher tourne, rien n'est touche");
    for (let i = 0; i < 100 && !fs.existsSync(resultat); i++) await dormir(200);
    ok(fs.existsSync(resultat), "le script rend compte de son travail (" + (Date.now() - t0) + " ms)");
    const lu = U.lireResultat(resultat);
    ok(lu && lu.ok === true && lu.version === "2.0.0", "resultat : ok 2.0.0 (" + JSON.stringify(lu) + ")");
    ok(!fs.existsSync(resultat), "le compte rendu est efface apres lecture");

    const attendu = Object.assign({}, empreintes(B0), { [U.NOM_MANIFESTE_INSTALLE]: U.sha256Hex(octets), "Desinstaller.exe": U.sha256Hex(Buffer.from("desinstalleur")) });
    ok(memes(empreintes(inst), attendu), "le dossier installe est identique a la version 2.0.0, plus le desinstalleur intact");
    ok(!fs.existsSync(path.join(inst, "data", "disparait.txt")), "le fichier retire a disparu");
    ok(fs.existsSync(path.join(staging, "sauvegarde", "resources", "app.asar")), "l'ancien app.asar est conserve dans la sauvegarde");
    ok(U.lireManifesteInstalle(inst).version === "2.0.0", "le manifeste installe est celui de la version 2.0.0");
  }

  console.log("\n=== 11. L'echange (Windows) : un echec remet tout en place ===");
  {
    const inst = dossier("inst-echec"); versionA(inst);
    poser(inst, "Desinstaller.exe", Buffer.from("desinstalleur"));
    const avant = empreintes(inst);
    const planX = await U.planifier(inst, manifeste);
    const srv = await servir(fichierCharge);
    const staging = path.join(racineTest, "staging-echec");
    await U.preparer(planX, octets, staging, { fournisseur: U.fournisseurHttp(srv.url, { autoriserLocal: true }) });
    await srv.fermer();

    /* Un fichier neuf disparait du dossier prepare : l'echange echoue au MILIEU,
       apres avoir deja remplace d'autres fichiers. */
    fs.rmSync(path.join(staging, "fichiers", "data", "nouveau.json"));
    const resultat = path.join(racineTest, "resultat-echec.txt");
    const vivant = await tenir(path.join(inst, "Oryven Client.exe"), 300);
    U.lancerApplication({ dossier: inst, staging, exe: "Oryven Client.exe", pid: vivant.pid, version: "2.0.0", resultat, supprimes: sup });
    for (let i = 0; i < 100 && !fs.existsSync(resultat); i++) await dormir(200);
    const lu = U.lireResultat(resultat);
    ok(lu && lu.ok === false, "le script annonce l'echec (" + JSON.stringify(lu) + ")");
    await dormir(300);
    ok(memes(empreintes(inst), avant), "apres l'echec, le dossier est IDENTIQUE a avant, fichier par fichier");
    ok(fs.existsSync(path.join(inst, "data", "disparait.txt")), "le fichier qui devait etre retire est revenu");
    ok(!fs.existsSync(path.join(inst, "data", "nouveau.json")), "aucun fichier de la nouvelle version ne traine");
  }

  console.log("\n=== 12. Refus d'appliquer une version qui n'est pas prete ===");
  {
    const staging = dossier("staging-vide");
    let erreur = null;
    try { U.lancerApplication({ dossier: A, staging, exe: "x.exe", pid: 1, version: "2.0.0", resultat: path.join(racineTest, "r.txt"), supprimes: [] }); } catch (e) { erreur = e; }
    ok(erreur !== null, "sans pret.json, l'application refuse de partir");
  }
}

main().then(() => {
  try { fs.rmSync(racineTest, { recursive: true, force: true }); } catch { /* un exe relance peut encore tenir un fichier */ }
  console.log("\n--- Erreurs ---");
  console.log(fails === 0 ? "  aucune" : "  " + fails);
  process.exit(fails > 0 ? 1 : 0);
}).catch((e) => {
  console.log("  ECHEC  exception : " + (e && e.stack || e));
  process.exit(1);
});
