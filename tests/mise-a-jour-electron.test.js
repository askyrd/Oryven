"use strict";

/*
 * La mise a jour sous le VRAI Electron, avec une VRAIE archive asar.
 *
 * Les deux autres tests de mise a jour tournent sous Node, ou un app.asar est un
 * fichier comme un autre. Sous Electron, `fs` le prend pour un dossier : chez les
 * joueurs, une preparation deja faite une fois echouait a jamais avec « rm
 * returned EISDIR » (24/12/2026), sans qu'aucun test ne puisse le voir.
 */

const path = require("path");
const { spawnSync } = require("child_process");

if (!process.versions.electron) {
  const r = spawnSync(require("electron"), [__filename], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" }, stdio: "inherit",
  });
  if (r.error) console.error(r.error);
  process.exit(r.status === 0 ? 0 : 1);
}

const fsMagique = require("fs");
const fs = require("original-fs");
const os = require("os");
const crypto = require("crypto");
const U = require("../core/Updater");

let erreurs = 0;
const ok = (cond, label) => { console.log((cond ? "  ok     " : "  ECHEC  ") + label); if (!cond) erreurs++; };

/** Une archive asar minimale et valide : un seul fichier, au contenu donne. */
function asar(contenu) {
  const json = Buffer.from(JSON.stringify({ files: { "a.bin": { size: contenu.length, offset: "0" } } }));
  const reste = (4 - (json.length % 4)) % 4;
  const tete = Buffer.alloc(16);
  tete.writeUInt32LE(4, 0);
  tete.writeUInt32LE(8 + json.length + reste, 4);
  tete.writeUInt32LE(4 + json.length + reste, 8);
  tete.writeUInt32LE(json.length, 12);
  return Buffer.concat([tete, json, Buffer.alloc(reste), contenu]);
}

(async () => {
  const racine = fs.mkdtempSync(path.join(os.tmpdir(), "oryven-asar-"));
  try {
    const REL = "resources/app.asar";
    const poser = (d, octets) => { const f = path.join(d, "resources", "app.asar"); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, octets); return f; };
    const gros = crypto.randomBytes(3 * 1024 * 1024);
    const autre = Buffer.from(gros); autre[autre.length - 10] ^= 0xff;

    const temoin = poser(path.join(racine, "temoin"), asar(gros));
    ok(fsMagique.statSync(temoin).isDirectory(), "temoin : le fs d'Electron prend bien notre archive pour un dossier");
    let code = "";
    try { fsMagique.rmSync(temoin, { force: true }); } catch (e) { code = e.code; }
    ok(/EISDIR/.test(code), "temoin : la panne des joueurs se reproduit avec ce fs (" + code + ")");

    const inst = path.join(racine, "inst"), neuf = path.join(racine, "neuf"), staging = path.join(racine, "maj");
    poser(inst, asar(gros));
    const attendu = asar(autre);
    poser(neuf, attendu);
    const { manifeste, charge } = U.construireCharge(neuf, "2.0.0");
    const octets = Buffer.concat(charge);
    ok(manifeste.fichiers.length === 1 && manifeste.fichiers[0].chemin === REL, "l'archive est decrite comme UN fichier");

    const plan = await U.planifier(inst, manifeste);
    ok(plan.octets < octets.length / 4, "l'archive installee est relue : " + plan.octets + " octets a telecharger sur " + octets.length);

    const fournisseur = { lire: async (d, n) => octets.subarray(d, d + n) };
    const preparer = () => U.preparer(plan, Buffer.from(JSON.stringify(manifeste)), staging, { fournisseur });
    const pose = path.join(staging, "fichiers", "resources", "app.asar");
    await preparer();
    ok(fs.readFileSync(pose).equals(attendu), "premiere preparation : archive exacte");

    let echec = null;
    try { await preparer(); } catch (e) { echec = e; }
    ok(!echec, "DEUXIEME preparation par-dessus la premiere : " + (echec ? echec.message : "aucune erreur"));
    ok(fs.readFileSync(pose).equals(attendu), "l'archive est toujours exacte");

    ok(!U.aNettoyer(staging), "rien a nettoyer tant qu'aucun echange n'a eu lieu");
    poser(path.join(staging, "sauvegarde"), asar(gros));
    ok(U.aNettoyer(staging), "la sauvegarde d'un echange est reperee");
    ok(U.nettoyer(staging) && !fs.existsSync(staging), "le dossier de preparation s'efface en entier");

    /* Un echec ne rend la main qu'une fois tous les telechargements arretes. */
    let enVol = 0;
    const plan2 = await U.planifier(path.join(racine, "vide"), manifeste);
    let refus = null;
    try {
      await U.preparer(plan2, Buffer.from("{}"), staging, {
        groupeMax: 300 * 1024,
        fournisseur: { lire: async (d) => {
          enVol++;
          try {
            if (d === 0) throw new U.ErreurMaj("transport_refuse", "non");
            await new Promise((r) => setTimeout(r, 60));
            return octets.subarray(d, d + 300 * 1024);
          } finally { enVol--; }
        } },
      });
    } catch (e) { refus = e; }
    ok(refus && refus.code === "transport_refuse" && enVol === 0, "apres un echec, plus aucun telechargement en vol");
  } finally {
    /* Le temoin est reste ouvert par le fs d'Electron : Windows ne le rend qu'a la sortie. */
    try { fs.rmSync(racine, { recursive: true, force: true }); } catch { /* dossier temporaire */ }
  }
  console.log("\n--- Erreurs ---\n  " + (erreurs || "aucune"));
  process.exit(erreurs ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
