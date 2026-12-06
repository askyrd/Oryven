"use strict";

/* Contrat relais <-> base de donnees : ce qui est ecrit l'est VRAIMENT.
 *
 * Ce que les tests existants verifiaient : la reponse rendue au launcher.
 * Ce qu'ils ne verifiaient pas : que les lignes annoncees atteignent la base.
 *
 * L'ecart n'est pas theorique. Les ecritures de trace du relais
 * (JournalConnexion, DemandeAcces) sont volontairement NON BLOQUANTES — une
 * panne du journal ne doit pas empecher un joueur licencie de jouer. La
 * consequence est qu'un refus de la base ne remonte nulle part : ni au
 * launcher, ni dans la reponse, ni dans un test. Mesure faite en cassant
 * volontairement une valeur d'enumeration : la suite entiere restait verte
 * pendant que la ligne n'etait plus jamais ecrite.
 *
 * Ce fichier ferme cet angle mort. Le double de Base44 applique desormais les
 * champs requis et les enumerations du VRAI schema (tests/helpers/
 * schema-base44.js) ; ici on verifie qu'apres chaque flux, les lignes
 * attendues sont la, avec les bonnes valeurs. */

const path = require("path");
const { pathToFileURL } = require("url");
const ROOT = path.resolve(__dirname, "..");
const { createFakeBase44 } = require("./helpers/fake-base44");
const { createFakeKv, createFakeMojang, createRelayFetch, relayReq } = require("./helpers/fake-relay");
const { refusDe } = require("./helpers/schema-base44");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const T = "jeton-contrat";
const UUID = "55555555-5555-4555-8555-555555555555";
const PSEUDO = "Contrat";

(async () => {
  const realFetch = global.fetch;
  const worker = (await import(pathToFileURL(path.join(ROOT, "tests/helpers/relais-reference.mjs")).href)).default;
  const ctx = { waitUntil: (p) => p };

  function relais() {
    const fake = createFakeBase44();
    const mojang = createFakeMojang();
    mojang.joueur(T, UUID, PSEUDO);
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

  const table = (fake, nom) => [...(fake.entities[nom] || new Map()).values()];
  const verifier = (env) =>
    worker.fetch(relayReq("/check-license", {}, T), env, ctx).then((r) => r.json());

  const licence = (extra) => Object.assign({
    minecraft_uuid: UUID, pseudo: PSEUDO, licence: "MembreEverGreen",
    actif: true, date_octroi: "2026-01-01",
  }, extra || {});

  console.log("\n=== Une verification ECRIT vraiment sa trace ===");
  {
    const { fake, env } = relais();
    fake.seed("LicenceJoueur", licence({ statut: "acceptee" }));

    const r = await verifier(env);
    ok(r.licensed === true, "le joueur est licencie");

    const journal = table(fake, "JournalConnexion");
    ok(journal.length === 1, "une ligne de JournalConnexion est ecrite (vu : " + journal.length + ")");
    if (journal.length) {
      const j = journal[0];
      ok(j.minecraft_uuid === UUID, "la trace porte l'UUID venu du jeton Mojang");
      ok(j.resultat === "autorise", "le resultat est « autorise » (vu : " + j.resultat + ")");
      ok(refusDe("JournalConnexion", j, false).length === 0,
        "la ligne satisfait le vrai schema Base44");
    }

    const demandes = table(fake, "DemandeAcces");
    ok(demandes.length === 1, "la tentative est inscrite au registre (vu : " + demandes.length + ")");
    ok(demandes.length === 1 && demandes[0].banni === false,
      "l'inscription ne bannit personne d'elle-meme");
  }

  console.log("\n=== Un refus laisse une trace, lui aussi ===");
  {
    const { fake, env } = relais();
    const r = await verifier(env);                       // aucune licence

    ok(r.licensed === false, "sans licence, refuse");
    const journal = table(fake, "JournalConnexion");
    ok(journal.length === 1 && journal[0].resultat === "refuse",
      "le refus est journalise, pas seulement le succes");
    ok(table(fake, "LicenceJoueur").length === 0,
      "AUCUNE licence n'est creee par une tentative — la porte reste fermee");
  }

  console.log("\n=== Les quatre etats de licence se distinguent ===");
  {
    const cas = [
      ["acceptee, active",            { statut: "acceptee" },                                    true,  "active"],
      ["en attente",                  { statut: "en_attente" },                                  false, "pending"],
      ["refusee",                     { statut: "refusee", motif_refus: "compte partage" },      false, "refused"],
      ["expiree",                     { statut: "acceptee", date_expiration: "2026-01-02" },     false, "expired"],
      ["suspendue (actif=false)",     { statut: "acceptee", actif: false },                      false, "pending"],
    ];
    for (const [nom, extra, attenduLic, attenduStatut] of cas) {
      const { fake, env } = relais();
      fake.seed("LicenceJoueur", licence(extra));
      const r = await verifier(env);
      ok(r.licensed === attenduLic && r.status === attenduStatut,
        nom + " -> licensed=" + r.licensed + ", status=" + r.status
        + " (attendu " + attenduLic + " / " + attenduStatut + ")");
    }
  }

  console.log("\n=== Un refus explique POURQUOI ===");
  {
    const { fake, env } = relais();
    fake.seed("LicenceJoueur", licence({ statut: "refusee", motif_refus: "compte partage" }));
    const r = await verifier(env);
    ok(r.status === "refused", "l'etat est « refused », pas « pending »");
    ok(r.motif === "compte partage",
      "le motif du refus parvient au joueur (vu : " + JSON.stringify(r.motif) + ")");
  }

  console.log("\n=== Compatibilite : une ligne SANS statut continue de marcher ===");
  {
    /* La seule ligne reelle de la base a ete creee avant l'existence de
       `statut`. Si le relais l'avait exigee, le fondateur du projet aurait
       perdu sa licence a la mise en service. */
    const { fake, env } = relais();
    fake.seed("LicenceJoueur", licence());               // pas de `statut`
    const r = await verifier(env);
    ok(r.licensed === true && r.status === "active",
      "statut absent + actif=true -> licenciee (deduction, pas refus)");

    const { fake: f2, env: e2 } = relais();
    f2.seed("LicenceJoueur", licence({ actif: false }));
    const r2 = await verifier(e2);
    ok(r2.licensed === false && r2.status === "pending",
      "statut absent + actif=false -> en attente");
  }

  console.log("\n=== La derniere connexion est ecrite sur la licence ===");
  {
    const { fake, env } = relais();
    const ligne = fake.seed("LicenceJoueur", licence({ statut: "acceptee" }));
    ok(!ligne.derniere_connexion, "avant : aucune date de derniere connexion");

    await verifier(env);
    const apres = table(fake, "LicenceJoueur")[0];
    ok(!!apres.derniere_connexion,
      "apres une verification reussie, la date est posee");
    ok(!apres.derniere_connexion || !Number.isNaN(Date.parse(apres.derniere_connexion)),
      "et c'est une date lisible");
  }

  console.log("\n=== Un refus n'ecrit PAS de derniere connexion ===");
  {
    const { fake, env } = relais();
    fake.seed("LicenceJoueur", licence({ statut: "refusee" }));
    await verifier(env);
    const apres = table(fake, "LicenceJoueur")[0];
    ok(!apres.derniere_connexion,
      "une tentative refusee ne compte pas comme une connexion");
  }

  console.log("\n=== Bannissement : prime sur tout, et se journalise ===");
  {
    const { fake, env } = relais();
    fake.seed("LicenceJoueur", licence({ statut: "acceptee" }));
    fake.seed("DemandeAcces", {
      minecraft_uuid: UUID, pseudo: PSEUDO, banni: true, motif_ban: "triche",
    });
    const r = await verifier(env);
    ok(r.status === "banned" && r.licensed === false,
      "un banni est refuse malgre une licence acceptee et active");
    ok(r.motif === "triche", "le motif du bannissement est transmis");
    const journal = table(fake, "JournalConnexion");
    ok(journal.length === 1 && journal[0].licence_au_moment === "banni",
      "le journal enregistre que le refus vient d'un bannissement");
  }

  console.log("\n=== Diagnostic : reserve a un administrateur ===");
  {
    const { fake, env } = relais();
    fake.seed("LicenceJoueur", licence({ statut: "acceptee" }));   // licencie, PAS admin
    const r = await worker.fetch(relayReq("/v1/diagnostic", {}, T), env, ctx);
    const corps = await r.json();
    ok(r.status === 403 && corps.error === "reserve_administrateur",
      "un joueur licencie non administrateur est refuse (vu : " + r.status + ")");
  }

  console.log("\n=== Diagnostic : rend un verdict utilisable ===");
  {
    const { fake, env } = relais();
    fake.seed("LicenceJoueur", licence({ statut: "acceptee", admin: true }));
    const r = await worker.fetch(relayReq("/v1/diagnostic", {}, T), env, ctx);
    const d = await r.json();

    ok(r.status === 200 && d.ok === true, "un administrateur obtient le diagnostic");
    ok(d.lectures && Object.keys(d.lectures).length >= 8,
      "les huit tables sont sondees (vu : " + Object.keys(d.lectures || {}).length + ")");
    ok(d.ecriture && d.ecriture.ok === true, "le controle d'ecriture reussit");
    ok(typeof d.conclusion === "string" && d.conclusion.length > 40,
      "une conclusion en francais accompagne les donnees brutes");

    /* Le controle d'ecriture doit laisser une trace d'audit valide, pas une
       ligne factice dans une table metier. */
    const actions = table(fake, "AdminAction");
    ok(actions.length === 1, "le controle ecrit UNE ligne d'AdminAction");
    ok(actions.length === 1 && actions[0].origine === "relais",
      "elle est marquee comme venant du relais, pas d'un administrateur");
    ok(actions.length === 1 && refusDe("AdminAction", actions[0], false).length === 0,
      "elle satisfait le vrai schema Base44");
    for (const nom of ["LicenceJoueur", "DemandeAcces", "PlayerWallet", "CoinTransaction",
                       "PlayerCosmetic", "Friendship", "JournalConnexion", "AdminAction"]) {
      if (!d.lectures[nom]) { ok(false, "table sondee : " + nom); }
    }
  }

  console.log("\n=== Diagnostic : une base illisible est DITE, pas masquee ===");
  {
    const { fake, env } = relais();
    fake.seed("LicenceJoueur", licence({ statut: "acceptee", admin: true }));
    /* La table des licences devient injoignable : le droit d'administration
       lui-meme n'est plus verifiable. */
    const vrai = fake.fetch;
    fake.fetch = (url, opts) => {
      if (String(url).includes("/entities/LicenceJoueur")) {
        return Promise.resolve({ ok: false, status: 500, json: async () => ({}) });
      }
      return vrai(url, opts);
    };
    const r = await worker.fetch(relayReq("/v1/diagnostic", {}, T), env, ctx);
    const d = await r.json();
    ok(r.status === 502 && d.error === "licence_illisible",
      "une table de licences injoignable rend une erreur explicite (vu : " + r.status + ")");
    ok(typeof d.diagnostic === "string" && d.diagnostic.length > 30,
      "et elle explique la portee du probleme");
  }

  global.fetch = realFetch;
  console.log(fails ? "\n" + fails + " echec(s)" : "\nTout est vert");
  process.exit(fails ? 1 : 0);
})();
