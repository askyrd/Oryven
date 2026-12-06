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
  const mod = await import(pathToFileURL(path.join(ROOT, "tests/helpers/relais-reference.mjs")).href);
  const worker = mod.default;
  /* Le VRAI signataire du relais, pas une reimplementation : un test qui
     recalculerait la signature de son cote ne verifierait que lui-meme. */
  const { signerVerdict } = mod;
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

  console.log("\n=== La revue groupee : un appel pour tous les joueurs ===");
  {
    /* Ce que ce lot corrige.
     *
     * La revue periodique du plugin repasse sur TOUS les joueurs connectes,
     * sans consulter le cache — c'est voulu, sans quoi un bannissement
     * prononce en pleine partie n'aurait aucun effet. Mais un appel par
     * joueur, c'etait 288 requetes par joueur et par jour, toutes depuis la
     * MEME adresse (celle du serveur) : au-dela de la soixantaine par
     * minute, la revue se faisait refuser ses propres appels.
     *
     * Un seul appel porte desormais toute la liste. La fraicheur est
     * identique, le cout est divise par le nombre de joueurs. */
    const { env, fake } = relaisNeuf();
    /* C doit differer de UUID : c'est deja la valeur de la constante du
       fichier, et le reutiliser ici bannissait le joueur cense etre
       licencie — le test echouait alors sur ses propres donnees. */
    const A = UUID;
    const B = "22222222-2222-4222-8222-222222222222";
    const C = "44444444-4444-4444-8444-444444444444";

    licencier(fake);                                    // A : licencie
    fake.seed("LicenceJoueur", { minecraft_uuid: B, pseudo: "Bob",
                                 licence: "MembreEverGreen", actif: false });
    fake.seed("DemandeAcces", { minecraft_uuid: C, banni: true, motif_ban: "triche" });

    const req = new Request("https://relais.test/v1/access", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-EverGreen-Server-Key": CLE,
                 "CF-Connecting-IP": "1.1.9.1" },
      body: JSON.stringify({ uuids: [A, B, C] }),
    });
    const d = await (await worker.fetch(req, env, ctx)).json();

    ok(d.ok === true && d.results, "reponse groupee rendue");
    ok(d.results[A] && d.results[A].licensed === true, "le licencie est autorise");
    ok(d.results[B] && d.results[B].licensed === false, "l'inactif est refuse");
    ok(d.results[C] && d.results[C].banned === true, "le banni est signale banni");
    ok(d.results[C] && d.results[C].motif === "triche",
       "avec son motif : " + (d.results[C] || {}).motif);

    /* Le meme resultat qu'un appel unitaire : si les deux formes divergeaient,
       la revue et l'entree ne diraient pas la meme chose du meme joueur. */
    const seul = await (await demander(env, B, CLE, "1.1.9.2")).json();
    ok(seul.licensed === d.results[B].licensed,
       "forme unitaire et forme groupee s'accordent");
  }

  console.log("\n=== La revue groupee ne consomme pas le quota d'ecritures ===");
  {
    /* C'etait la cause premiere du depassement : l'ecretage de cette route
       passait par un compteur ECRIT dans KV, une fois par appel. Le compteur
       coutait donc trois cents ecritures par joueur et par jour pour proteger
       une route deja verrouillee par une cle de serveur — un inconnu se fait
       refuser en 401 sans jamais toucher Base44. */
    const { env, fake } = relaisNeuf();
    licencier(fake);

    env.PRESENCE._remiseAZero();
    for (let i = 0; i < 25; i++) await demander(env, UUID, CLE, "1.1.10.1");

    const c = env.PRESENCE._compte();
    ok(c.ecritures === 0,
       "vingt-cinq verifications d'acces, aucune ecriture KV : " + c.ecritures);
    ok(env.PRESENCE._keys().filter((k) => k.startsWith("rl:")).length === 0,
       "et aucun compteur de debit pose dans KV");
  }

  console.log("\n=== Le lot borne sa taille et refuse le vide ===");
  {
    const { env, fake } = relaisNeuf();
    licencier(fake);

    const vide = new Request("https://relais.test/v1/access", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-EverGreen-Server-Key": CLE,
                 "CF-Connecting-IP": "1.1.11.1" },
      body: JSON.stringify({ uuids: ["pas-un-uuid", ""] }),
    });
    ok((await worker.fetch(vide, env, ctx)).status === 400,
       "un lot sans aucun UUID valide est refuse");

    /* Un lot demesure ne doit pas se traduire par un millier d'appels a
       Base44 : c'est notre propre backend qu'il faut proteger ici. */
    const enorme = [];
    for (let i = 0; i < 500; i++) {
      enorme.push("aaaaaaaa-0000-4000-8000-" + String(i).padStart(12, "0"));
    }
    const gros = new Request("https://relais.test/v1/access", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-EverGreen-Server-Key": CLE,
                 "CF-Connecting-IP": "1.1.11.2" },
      body: JSON.stringify({ uuids: enorme }),
    });
    const dg = await (await worker.fetch(gros, env, ctx)).json();
    ok(Object.keys(dg.results || {}).length <= 200,
       "le lot est plafonne : " + Object.keys(dg.results || {}).length + " verdicts pour 500 demandes");
  }

  console.log("\n=== La cle reste exigee sur la forme groupee ===");
  {
    const { env } = relaisNeuf();
    const req = new Request("https://relais.test/v1/access", {
      method: "POST",
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": "1.1.12.1" },
      body: JSON.stringify({ uuids: [UUID] }),
    });
    ok((await worker.fetch(req, env, ctx)).status === 401,
       "un lot sans cle est refuse comme le reste");
  }

  console.log("\n=== Le verdict est signe, et ne vaut que pour sa question ===");
  {
    /* Ce que la signature ferme.
     *
     * Le plugin croyait tout corps 200 disant licensed:true. Sa seule
     * garantie etait le transport — or l'adresse du relais est un reglage,
     * dont la valeur par defaut est un http:// en clair. Pointer l'adresse
     * vers un faux relais, se placer sur le chemin reseau, detourner le
     * DNS : trois contournements, aucun ne demandant de modifier une ligne
     * de code.
     *
     * Le HMAC deplace la confiance vers la cle de serveur, que ni le relais
     * ni le plugin ne transmettent jamais. Un faux relais peut repondre ce
     * qu'il veut : sans la cle, il ne sait pas signer. */
    const { env, fake } = relaisNeuf();
    licencier(fake);

    const demanderSigne = async (nonce, ip) => {
      const req = new Request("https://relais.test/v1/access", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-EverGreen-Server-Key": CLE,
                   "CF-Connecting-IP": ip },
        body: JSON.stringify({ uuid: UUID, nonce }),
      });
      return (await worker.fetch(req, env, ctx)).json();
    };

    const d1 = await demanderSigne("nonce-un", "1.1.13.1");
    ok(typeof d1.sig === "string" && d1.sig.length === 64,
       "le verdict porte une signature de 64 hex : " + String(d1.sig).slice(0, 16) + "...");
    ok(Number.isFinite(d1.emis_a), "et un horodatage : " + d1.emis_a);

    /* La signature doit etre reproductible avec la cle, et seulement avec
       elle : c'est exactement ce que fait le plugin pour verifier. */
    const attendue = await signerVerdict(CLE, "nonce-un", UUID,
      { licensed: d1.licensed, banned: d1.banned }, d1.emis_a);
    ok(attendue === d1.sig, "la signature se reproduit avec la cle de serveur");

    const avecAutreCle = await signerVerdict("mauvaise-cle", "nonce-un", UUID,
      { licensed: d1.licensed, banned: d1.banned }, d1.emis_a);
    ok(avecAutreCle !== d1.sig, "elle ne se reproduit pas sans la bonne cle");

    /* Le nonce interdit le rejeu : une reponse capturee ne vaut que pour la
       question qui l'a provoquee. Sans lui, un relais hostile pourrait
       resservir indefiniment un « autorise » enregistre une fois. */
    const d2 = await demanderSigne("nonce-deux", "1.1.13.2");
    ok(d2.sig !== d1.sig, "deux nonces donnent deux signatures differentes");

    /* Formulation deterministe de la propriete visee : la signature CAPTUREE
       (d1.sig) ne vaut pas pour nonce-deux — on la compare a celle que le
       plugin calculera reellement pour cette question-la.

       L'ancienne version resignait nonce-deux avec l'horodatage de d1 et
       exigeait une difference : quand les deux requetes tombaient dans la
       meme milliseconde, d1.emis_a == d2.emis_a et la signature recalculee
       etait legitimement identique a d2.sig. Le test echouait donc au hasard,
       sur une egalite attendue — pas sur un defaut du relais. */
    const attendueD2 = await signerVerdict(CLE, "nonce-deux", UUID,
      { licensed: d2.licensed, banned: d2.banned }, d2.emis_a);
    ok(attendueD2 === d2.sig, "le verdict de nonce-deux se verifie pour nonce-deux");
    ok(d1.sig !== attendueD2,
       "un verdict capture ne se replace pas sur un autre nonce");
  }

  console.log("\n=== Chaque verdict du lot est signe individuellement ===");
  {
    /* Sinon une signature valable pour un joueur autoriserait tout le lot. */
    const { env, fake } = relaisNeuf();
    const A = UUID;
    const B = "22222222-2222-4222-8222-222222222222";
    licencier(fake);

    const req = new Request("https://relais.test/v1/access", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-EverGreen-Server-Key": CLE,
                 "CF-Connecting-IP": "1.1.14.1" },
      body: JSON.stringify({ uuids: [A, B], nonce: "lot-nonce" }),
    });
    const d = await (await worker.fetch(req, env, ctx)).json();

    ok(d.results[A].sig && d.results[B].sig, "les deux verdicts sont signes");
    ok(d.results[A].sig !== d.results[B].sig,
       "et leurs signatures different — celle de l'un n'autorise pas l'autre");

    const attA = await signerVerdict(CLE, "lot-nonce", A,
      { licensed: d.results[A].licensed, banned: d.results[A].banned }, d.results[A].emis_a);
    ok(attA === d.results[A].sig, "la signature du licencie se verifie");

    /* Le point qui compte : la signature du joueur autorise, replacee sur le
       joueur non autorise, ne doit pas verifier. */
    const croisee = await signerVerdict(CLE, "lot-nonce", B,
      { licensed: d.results[A].licensed, banned: d.results[A].banned }, d.results[A].emis_a);
    ok(croisee !== d.results[A].sig,
       "une signature ne se transporte pas d'un joueur a l'autre");
  }

  global.fetch = realFetch;
  console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
  process.exitCode = fails ? 1 : 0;
})();
