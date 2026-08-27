"use strict";

/* Inscription automatique en attente, et motif du refus.
 *
 * Avant : un joueur inconnu se voyait refuser l'acces, et l'administrateur
 * n'avait aucun moyen d'apprendre qu'il avait essaye — sinon en fouillant le
 * journal des connexions. Le joueur devait se signaler par un canal
 * exterieur au launcher.
 *
 * Maintenant : le relais cree une ligne LicenceJoueur « En attente »
 * (actif: false) au premier passage, et renvoie un `status` qui dit pourquoi
 * l'acces est refuse — « pending » se resout en patientant, « expired » en
 * demandant un renouvellement. Deux reactions differentes, donc deux
 * messages differents.
 *
 * Ce qui compte le plus ici : une ligne creee ne donne AUCUN droit. Si elle
 * en donnait, n'importe quel compte Minecraft s'auto-licencierait. */

const path = require("path");
const { pathToFileURL } = require("url");
const ROOT = path.resolve(__dirname, "..");
const { createFakeBase44 } = require("./helpers/fake-base44");
const { createFakeKv, createFakeMojang, createRelayFetch, relayReq } = require("./helpers/fake-relay");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const T_NEW = "jeton-nouveau";
const UUID_NEW = "22222222-2222-4222-8222-222222222222";

(async () => {
  const realFetch = global.fetch;
  const worker = (await import(pathToFileURL(path.join(ROOT, "tools/license-worker/worker.js")).href)).default;
  const ctx = { waitUntil: (p) => p };

  function relaisNeuf() {
    const fake = createFakeBase44();
    const mojang = createFakeMojang();
    mojang.joueur(T_NEW, UUID_NEW, "Nouveau");
    global.fetch = createRelayFetch(mojang, fake);
    return { fake, env: { BASE44_API_KEY: "test", PRESENCE: createFakeKv() } };
  }

  /* Le faux Base44 expose ses tables sous `entities`, chacune une Map creee
     paresseusement : absente tant que rien n'y a ete ecrit. */
  const licences = (fake) => [...(fake.entities.LicenceJoueur || new Map()).values()];

  console.log("\n=== Joueur inconnu : inscrit en attente, mais refuse ===");
  {
    const { fake, env } = relaisNeuf();

    const avant = licences(fake).length;
    ok(avant === 0, "aucune licence au depart : " + avant);

    const res = await worker.fetch(relayReq("/check-license", {}, T_NEW), env, ctx);
    const body = await res.json();

    ok(body.ok === true, "la requete aboutit");
    ok(body.licensed === false, "l'acces reste REFUSE — une inscription n'est pas une licence");
    ok(body.status === "pending", "le motif est transmis : " + body.status);
    ok(body.licence === null, "aucun nom de licence renvoye");

    const apres = licences(fake);
    ok(apres.length === 1, "une ligne a ete creee : " + apres.length);

    if (apres.length === 1) {
      const rec = apres[0];
      /* Le point central : `actif` doit etre faux. Une inscription qui
         donnerait des droits ferait de chaque compte Minecraft son propre
         administrateur. */
      ok(rec.actif === false, "actif: false — la ligne ne donne aucun droit");
      ok(rec.minecraft_uuid === UUID_NEW, "UUID pris du jeton valide, pas du corps");
      ok(rec.pseudo === "Nouveau", "pseudo pris du jeton valide");
      ok(typeof rec.date_octroi === "string" && /^\d{4}-\d{2}-\d{2}$/.test(rec.date_octroi),
         "date_octroi au format date (champ requis par le schema) : " + rec.date_octroi);
      ok(typeof rec.licence === "string" && rec.licence.length > 0,
         "licence renseignee (champ requis par le schema) : " + rec.licence);
    }
  }

  console.log("\n=== Deuxieme passage : aucune ligne en double ===");
  {
    const { fake, env } = relaisNeuf();

    for (let i = 0; i < 3; i++) {
      await worker.fetch(relayReq("/check-license", {}, T_NEW), env, ctx);
    }

    /* Sans le test d'existence, chaque lancement du launcher ajouterait une
       ligne — la table se remplirait de doublons pour un seul joueur. */
    ok(licences(fake).length === 1,
       "toujours une seule ligne apres trois passages : " + licences(fake).length);
  }

  console.log("\n=== Une fois activee par un administrateur : acces accorde ===");
  {
    const { fake, env } = relaisNeuf();

    await worker.fetch(relayReq("/check-license", {}, T_NEW), env, ctx);
    const rec = licences(fake)[0];

    // Le geste de l'administrateur, simule : bascule de actif.
    rec.actif = true;
    rec.licence = "MembreEverGreen";

    const res = await worker.fetch(relayReq("/check-license", {}, T_NEW), env, ctx);
    const body = await res.json();

    ok(body.licensed === true, "acces accorde apres activation");
    ok(body.status === "active", "statut actif : " + body.status);
    ok(body.licence === "MembreEverGreen", "nom de la licence renvoye : " + body.licence);
    ok(licences(fake).length === 1, "aucune ligne ajoutee au passage accorde");
  }

  console.log("\n=== Licence expiree : motif distinct de l'attente ===");
  {
    const { fake, env } = relaisNeuf();

    await worker.fetch(relayReq("/check-license", {}, T_NEW), env, ctx);
    const rec = licences(fake)[0];
    rec.actif = true;
    rec.licence = "MembreEverGreen";
    rec.date_expiration = "2020-01-01";      // largement passee

    const res = await worker.fetch(relayReq("/check-license", {}, T_NEW), env, ctx);
    const body = await res.json();

    ok(body.licensed === false, "acces refuse quand la licence a expire");
    ok(body.status === "expired",
       "motif « expired », pas « pending » : " + body.status);
  }

  console.log("\n=== Suspension : actif remis a faux ===");
  {
    const { fake, env } = relaisNeuf();

    await worker.fetch(relayReq("/check-license", {}, T_NEW), env, ctx);
    const rec = licences(fake)[0];
    rec.actif = true;
    rec.licence = "MembreEverGreen";

    let body = await (await worker.fetch(relayReq("/check-license", {}, T_NEW), env, ctx)).json();
    ok(body.licensed === true, "accordee avant suspension");

    // `actif` sert justement a suspendre sans supprimer (voir le schema).
    rec.actif = false;

    body = await (await worker.fetch(relayReq("/check-license", {}, T_NEW), env, ctx)).json();
    ok(body.licensed === false, "refusee apres suspension");
    ok(body.status === "pending", "statut retombe en attente : " + body.status);
  }

  console.log("\n=== Sans jeton valide : rien n'est cree ===");
  {
    const { fake, env } = relaisNeuf();

    /* Le point de securite : l'inscription passe par une route
       authentifiee. Sans jeton, aucune ligne ne doit apparaitre — sinon
       n'importe qui preremplirait la table au nom d'autrui. */
    const res = await worker.fetch(relayReq("/check-license", {}, null), env, ctx);
    ok(res.status === 401, "refus d'authentification : " + res.status);
    ok(licences(fake).length === 0,
       "aucune ligne creee sans jeton : " + licences(fake).length);

    const res2 = await worker.fetch(relayReq("/check-license", {}, "jeton-bidon"), env, ctx);
    ok(res2.status === 401, "jeton invalide refuse : " + res2.status);
    ok(licences(fake).length === 0,
       "toujours aucune ligne : " + licences(fake).length);
  }

  global.fetch = realFetch;
  console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
  process.exitCode = fails ? 1 : 0;
})();
