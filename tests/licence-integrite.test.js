"use strict";

/* Integrite du verdict de licence : la bonne ligne, pour le bon joueur.
 *
 * Deux facons de laisser entrer quelqu'un sans licence, toutes deux
 * silencieuses, toutes deux verifiees ici sur le VRAI code du relais :
 *
 *  1. Le backend cesse d'appliquer le filtre `q` et renvoie la collection
 *     entiere. `lignes[0]` devient alors la licence d'un AUTRE joueur, et
 *     tout le monde est licencie tant qu'une seule licence active existe.
 *
 *  2. Deux lignes portent le meme UUID — cas reel : `noterTentative` lit
 *     puis ecrit sans transaction, deux lancements simultanes creent deux
 *     DemandeAcces. `[0]` laisse l'ordre du backend decider : un
 *     bannissement pose sur la seconde ligne ne s'applique jamais.
 *
 * Aucun des deux ne produit d'erreur visible : sans ces tests, la porte
 * s'ouvre en grand sans que rien ne le signale. */

const path = require("path");
const { pathToFileURL } = require("url");
const ROOT = path.resolve(__dirname, "..");
const { createFakeBase44 } = require("./helpers/fake-base44");
const { createFakeKv, createFakeMojang, createRelayFetch, relayReq } = require("./helpers/fake-relay");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const T = "jeton-integrite";
const UUID = "33333333-3333-4333-8333-333333333333";
const UUID_AUTRE = "44444444-4444-4444-8444-444444444444";

(async () => {
  const realFetch = global.fetch;
  const worker = (await import(pathToFileURL(path.join(ROOT, "tests/helpers/relais-reference.mjs")).href)).default;
  const ctx = { waitUntil: (p) => p };

  /* Le relais ecrit dans DemandeAcces a chaque verification ; `console.error`
     annonce aussi les lignes ecartees. On garde la sortie lisible. */
  const vraiErreur = console.error;

  function relais(optionsBase44) {
    const fake = createFakeBase44(optionsBase44);
    const mojang = createFakeMojang();
    mojang.joueur(T, UUID, "Integrite");
    global.fetch = createRelayFetch(mojang, fake);
    return {
      fake,
      env: {
        BASE44_API_KEY: "test",
        PRESENCE_SECRET: "secret-de-presence-pour-les-tests",
        PRESENCE: createFakeKv(),
      },
    };
  }

  const verifier = (env) =>
    worker.fetch(relayReq("/check-license", {}, T), env, ctx).then((r) => r.json());

  const licenceActive = (uuid) => ({
    minecraft_uuid: uuid, pseudo: "X", licence: "MembreEverGreen",
    actif: true, date_octroi: "2026-01-01",
  });

  console.log("\n=== Le backend cesse d'appliquer le filtre ===");
  {
    const { fake, env } = relais({ ignorerFiltre: true });
    fake.seed("LicenceJoueur", licenceActive(UUID_AUTRE));   // licence d'un AUTRE

    const ecarts = [];
    console.error = (...a) => ecarts.push(a.join(" "));
    const r = await verifier(env);
    console.error = vraiErreur;

    ok(r.licensed === false,
      "un joueur sans licence reste refuse malgre la licence d'un autre dans la table");
    ok(r.status === "pending",
      "le motif reste « pending », pas « active »");
    ok(ecarts.some((l) => /filtre non applique/.test(l)),
      "l'ecart de filtrage est journalise au lieu d'etre absorbe en silence");
  }

  console.log("\n=== Le filtre applique : le garde-fou ne retire rien ===");
  {
    const { fake, env } = relais();
    fake.seed("LicenceJoueur", licenceActive(UUID));

    const ecarts = [];
    console.error = (...a) => ecarts.push(a.join(" "));
    const r = await verifier(env);
    console.error = vraiErreur;

    ok(r.licensed === true, "un joueur licencie reste licencie");
    ok(!ecarts.some((l) => /filtre non applique/.test(l)),
      "aucun faux signalement quand le backend fait son travail");
  }

  console.log("\n=== Doublons : le bannissement est sur la SECONDE ligne ===");
  {
    const { fake, env } = relais();
    fake.seed("LicenceJoueur", licenceActive(UUID));         // licence valide
    fake.seed("DemandeAcces", {
      minecraft_uuid: UUID, pseudo: "Integrite", tentatives: 1, banni: false,
    });
    fake.seed("DemandeAcces", {
      minecraft_uuid: UUID, pseudo: "Integrite", tentatives: 1,
      banni: true, motif_ban: "triche",
    });

    const r = await verifier(env);
    ok(r.status === "banned",
      "le bannissement s'applique meme pose sur la ligne qui n'est pas la premiere");
    ok(r.licensed === false,
      "le bannissement prime sur une licence encore active");
    ok(r.motif === "triche", "le motif du bannissement est transmis");
  }

  console.log("\n=== Doublons : la licence valide n'est pas la premiere ligne ===");
  {
    const { fake, env } = relais();
    fake.seed("LicenceJoueur", {
      minecraft_uuid: UUID, pseudo: "Integrite", licence: "Ancienne",
      actif: false, date_octroi: "2026-01-01",
    });
    fake.seed("LicenceJoueur", licenceActive(UUID));

    const r = await verifier(env);
    ok(r.licensed === true,
      "la ligne valide est retenue, pas celle que le backend a renvoyee en premier");
  }

  console.log("\n=== Aucune ligne valide : le refus reste motive ===");
  {
    const { fake, env } = relais();
    fake.seed("LicenceJoueur", {
      minecraft_uuid: UUID, pseudo: "Integrite", licence: "Expiree",
      actif: true, date_octroi: "2026-01-01", date_expiration: "2026-01-02",
    });

    const r = await verifier(env);
    ok(r.licensed === false, "une licence expiree ne laisse pas entrer");
    ok(r.status === "expired",
      "« expiree » se distingue toujours de « jamais licencie »");
  }

  global.fetch = realFetch;
  console.log(fails ? "\n" + fails + " echec(s)" : "\nTout est vert");
  process.exit(fails ? 1 : 0);
})();
