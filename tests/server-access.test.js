"use strict";

/* Verification d'acces cote SERVEUR Minecraft (/v1/access).
 *
 * Pourquoi cette route existe alors que le launcher verifie deja : parce
 * que le launcher ne garde rien. Une fois les fichiers du jeu telecharges,
 * n'importe quel autre launcher — l'officiel compris — lance le meme
 * Minecraft et rejoint le meme serveur. Il n'y a meme pas a contourner le
 * controle du launcher, il suffit de ne pas s'en servir.
 *
 * Le serveur est le seul passage oblige. Ce que ce fichier verifie, c'est
 * que la route qui le permet ne soit pas elle-meme une porte ouverte. */

const path = require("path");
const { pathToFileURL } = require("url");
const ROOT = path.resolve(__dirname, "..");
const { createFakeBase44 } = require("./helpers/fake-base44");
const { createFakeKv, createFakeMojang, createRelayFetch } = require("./helpers/fake-relay");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const UUID = "33333333-3333-4333-8333-333333333333";
const CLE = "cle-de-serveur-longue-et-aleatoire";

(async () => {
  const realFetch = global.fetch;
  const worker = (await import(pathToFileURL(path.join(ROOT, "tools/license-worker/worker.js")).href)).default;
  const ctx = { waitUntil: (p) => p };

  function relaisNeuf(cleConfiguree = CLE) {
    const fake = createFakeBase44();
    global.fetch = createRelayFetch(createFakeMojang(), fake);
    return {
      fake,
      env: { BASE44_API_KEY: "test", SERVER_KEY: cleConfiguree, PRESENCE: createFakeKv() },
    };
  }

  /** Requete serveur : cle dans l'en-tete dedie, jamais un jeton joueur. */
  function reqAccess(uuid, cle, ip) {
    const headers = { "Content-Type": "application/json" };
    if (cle !== null) headers["X-EverGreen-Server-Key"] = cle;
    if (ip) headers["CF-Connecting-IP"] = ip;
    return new Request("https://relais.test/v1/access", {
      method: "POST",
      headers,
      body: JSON.stringify({ uuid }),
    });
  }

  const demander = (env, uuid, cle, ip) =>
    worker.fetch(reqAccess(uuid, cle, ip), env, ctx);

  function licencier(fake, extra) {
    return fake.seed("LicenceJoueur", Object.assign({
      minecraft_uuid: UUID, pseudo: "Joueur", licence: "MembreEverGreen",
      actif: true, date_octroi: "2026-01-01",
    }, extra || {}));
  }

  console.log("\n=== La cle de serveur est exigee ===");
  {
    const { env } = relaisNeuf();

    ok((await demander(env, UUID, null, "1.1.1.1")).status === 401,
       "sans en-tete : refuse");
    ok((await demander(env, UUID, "mauvaise-cle", "1.1.1.2")).status === 401,
       "cle fausse : refuse");
    ok((await demander(env, UUID, CLE.slice(0, -1), "1.1.1.3")).status === 401,
       "cle tronquee : refuse");
    ok((await demander(env, UUID, CLE + "x", "1.1.1.4")).status === 401,
       "cle rallongee : refuse");
  }

  console.log("\n=== Relais sans SERVER_KEY : la route reste FERMEE ===");
  {
    /* Le piege a eviter : un relais deploye avant que le secret ne soit
       pose. Si l'absence de cle valait « pas de controle », la route
       repondrait a tout le monde pendant cet intervalle. */
    for (const absente of ["", undefined]) {
      const { env } = relaisNeuf(absente);
      const res = await demander(env, UUID, "n-importe-quoi", "1.1.2.1");
      ok(res.status === 401, "secret absent (" + JSON.stringify(absente) + ") : refuse quand meme");

      const res2 = await demander(env, UUID, "", "1.1.2.2");
      ok(res2.status === 401, "cle vide contre secret absent : refuse");
    }
  }

  console.log("\n=== Verdicts ===");
  {
    let { fake, env } = relaisNeuf();
    let body = await (await demander(env, UUID, CLE, "1.1.3.1")).json();
    ok(body.ok === true && body.licensed === false,
       "inconnu : refuse");
    ok(body.banned === false, "et non banni");

    ({ fake, env } = relaisNeuf());
    licencier(fake);
    body = await (await demander(env, UUID, CLE, "1.1.3.2")).json();
    ok(body.licensed === true, "licencie : autorise");

    ({ fake, env } = relaisNeuf());
    licencier(fake, { actif: false });
    body = await (await demander(env, UUID, CLE, "1.1.3.3")).json();
    ok(body.licensed === false, "licence suspendue : refuse");

    ({ fake, env } = relaisNeuf());
    licencier(fake, { date_expiration: "2020-01-01" });
    body = await (await demander(env, UUID, CLE, "1.1.3.4")).json();
    ok(body.licensed === false, "licence expiree : refuse");
  }

  console.log("\n=== Le bannissement prime sur la licence, ici aussi ===");
  {
    const { fake, env } = relaisNeuf();
    licencier(fake);
    fake.seed("DemandeAcces", {
      minecraft_uuid: UUID, pseudo: "Joueur", banni: true, motif_ban: "Triche",
    });

    const body = await (await demander(env, UUID, CLE, "1.1.4.1")).json();
    ok(body.licensed === false, "REFUSE malgre une licence active");
    ok(body.banned === true, "signale comme banni");
    ok(body.motif === "Triche", "motif transmis au serveur : " + body.motif);
  }

  console.log("\n=== UUID mal forme : rejete avant toute lecture ===");
  {
    const { env } = relaisNeuf();
    for (const mauvais of ["", "pas-un-uuid", "'; DROP TABLE", "../../etc"]) {
      const res = await demander(env, mauvais, CLE, "1.1.5.1");
      ok(res.status === 400, "refuse : " + JSON.stringify(mauvais.slice(0, 20)));
    }
  }

  console.log("\n=== Un jeton joueur ne remplace pas la cle de serveur ===");
  {
    /* Les deux authentifications sont distinctes a dessein : un jeton
       prouve QUI appelle, la cle prouve le droit de demander POUR AUTRUI.
       Les confondre laisserait n'importe quel joueur interroger l'etat de
       tous les autres. */
    const { env } = relaisNeuf();
    const req = new Request("https://relais.test/v1/access", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": "Bearer jeton-valide" },
      body: JSON.stringify({ uuid: UUID }),
    });
    ok((await worker.fetch(req, env, ctx)).status === 401,
       "Bearer seul : refuse");
  }

  console.log("\n=== Panne du backend : dit « je ne sais pas », pas « non » ===");
  {
    /* La nuance compte : renvoyer « non licencie » pendant une panne
       ferait expulser tout le monde. Un 502 laisse le plugin appliquer son
       propre reglage `strict`, qui est le choix de l'exploitant. */
    const { env } = relaisNeuf();
    global.fetch = async (url) => {
      if (String(url).includes("base44")) throw new Error("backend injoignable");
      return new Response("{}", { status: 200 });
    };
    const res = await demander(env, UUID, CLE, "1.1.6.1");
    ok(res.status === 502, "502 plutot qu'un refus deguise : " + res.status);
    const body = await res.json();
    ok(body.ok === false, "ok:false — le plugin sait que ce n'est pas un verdict");
  }

  global.fetch = realFetch;
  console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
  process.exitCode = fails ? 1 : 0;
})();
