"use strict";
const path = require("path");
const { pathToFileURL } = require("url");
const { EventEmitter } = require("events");
const https = require("https");
const ROOT = path.resolve(__dirname, "..");
const { createFakeBase44 } = require("./helpers/fake-base44");
const { createFakeKv, createFakeMojang, createRelayFetch, relayReq } = require("./helpers/fake-relay");

/* « Je n'ai pas pu verifier » n'est pas « tu n'es pas authentifie ».
 *
 * Le relais derive l'identite du joueur en presentant son jeton a Mojang.
 * Tant que les deux echecs possibles — Mojang REFUSE le jeton, ou Mojang ne
 * REPOND pas — rendaient tous deux `null`, le launcher recevait un 401 et
 * affichait « Session Microsoft expiree, reconnecte-toi ».
 *
 * Le 13/09/2026 ce message est tombe sur une session parfaitement valide :
 * Mojang acceptait le jeton, c'est notre relais qui n'arrivait pas a le lui
 * faire confirmer. Le joueur s'est reconnecte, et a retrouve le meme ecran.
 * Un diagnostic d'une demi-journee pour une distinction que le code
 * n'exprimait pas.
 *
 * Ce fichier fige la distinction, des deux cotes : ce que le relais repond,
 * et ce que le launcher en comprend.
 */

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const T_ALICE = "jeton-alice";
const ALICE = "11111111-1111-4111-8111-111111111111";

(async () => {
  const realFetch = global.fetch;
  const moduleRelais = await import(pathToFileURL(path.join(ROOT, "tests/helpers/relais-reference.mjs")).href);
  const worker = moduleRelais.default;
  const ctx = { waitUntil: (p) => p };

  function env() {
    return {
      BASE44_API_KEY: "test",
      PRESENCE_SECRET: "secret-de-presence-pour-les-tests",
      PRESENCE: createFakeKv(),
    };
  }

  /* Mojang normal, pour la reference : le meme jeton doit continuer de
     passer. Sans ce temoin, un relais qui refuserait tout le monde
     passerait les tests d'echec haut la main. */
  console.log("\n=== Le cas nominal n'est pas abime ===");
  {
    const mojang = createFakeMojang();
    mojang.joueur(T_ALICE, ALICE, "Alice");
    global.fetch = createRelayFetch(mojang, createFakeBase44());
    const r = await worker.fetch(relayReq("/check-license", {}, T_ALICE), env(), ctx);
    ok(r.status !== 401 && r.status !== 503,
       "un jeton valide n'est ni refuse ni declare invalidable (HTTP " + r.status + ")");
  }

  console.log("\n=== Mojang REFUSE le jeton -> 401, et c'est juste ===");
  {
    const mojang = createFakeMojang();          // aucun jeton enregistre
    global.fetch = createRelayFetch(mojang, createFakeBase44());
    const r = await worker.fetch(relayReq("/check-license", {}, "jeton-inconnu"), env(), ctx);
    const d = await r.json();
    ok(r.status === 401, "jeton inconnu de Mojang -> 401");
    ok(d.error === "non_authentifie", "et le motif reste non_authentifie");
  }

  console.log("\n=== Mojang ne REPOND pas -> 503, pas 401 ===");
  {
    /* Panne reseau franche : fetch leve. */
    global.fetch = async () => { throw new Error("connexion refusee"); };
    const r = await worker.fetch(relayReq("/check-license", {}, T_ALICE), env(), ctx);
    const d = await r.json();
    ok(r.status === 503, "Mojang injoignable -> 503 (et non 401)");
    ok(d.error === "verification_indisponible", "motif : verification_indisponible");
    ok(typeof d.detail === "string" && d.detail.length > 0,
       "la cause technique est rapportee, pour qu'on sache quoi reparer");
  }

  console.log("\n=== Un 5xx ou un ecretage de Mojang n'est pas un verdict ===");
  {
    for (const statut of [429, 500, 502, 503]) {
      global.fetch = async () => ({ ok: false, status: statut, json: async () => ({}) });
      const r = await worker.fetch(relayReq("/check-license", {}, T_ALICE), env(), ctx);
      const d = await r.json();
      ok(r.status === 503 && d.error === "verification_indisponible",
         "Mojang " + statut + " -> 503 verification_indisponible");
      ok(d.amont === statut, "et le statut de Mojang (" + statut + ") est transmis tel quel");
    }
  }

  console.log("\n=== Un 403 de Mojang n'est PAS un refus, un 401 si ===");
  {
    /* Mojang repond 401 a un jeton invalide. Son 403 dit « client refuse »
       — un blocage par adresse, dont les plages de centres de donnees font
       souvent les frais. Le compter comme un refus de jeton faisait dire au
       launcher « ta session est finie » a une session parfaitement valide,
       et masquait le vrai probleme derriere un faux diagnostic. */
    global.fetch = async () => ({ ok: false, status: 403, json: async () => ({}) });
    const r = await worker.fetch(relayReq("/check-license", {}, T_ALICE), env(), ctx);
    const d = await r.json();
    ok(r.status === 503, "Mojang 403 -> 503 : nous n'avons pas pu verifier");
    ok(d.error === "verification_indisponible" && d.amont === 403,
       "et le 403 amont est nomme, pour qu'on sache que c'est un blocage");

    global.fetch = async () => ({ ok: false, status: 401, json: async () => ({}) });
    const r401 = await worker.fetch(relayReq("/check-license", {}, T_ALICE), env(), ctx);
    const d401 = await r401.json();
    ok(r401.status === 401 && d401.error === "non_authentifie",
       "Mojang 401 -> 401 : la, le jeton est bien en cause");
  }

  console.log("\n=== Aucun en-tete Authorization reste un 401 ===");
  {
    global.fetch = async () => { throw new Error("ne devrait pas etre appele"); };
    const r = await worker.fetch(relayReq("/check-license", {}, null), env(), ctx);
    const d = await r.json();
    ok(r.status === 401 && d.error === "non_authentifie",
       "sans jeton -> 401, sans meme deranger Mojang");
  }

  global.fetch = realFetch;

  /* ---------------------------------------------------------------- */
  /* Cote launcher : ce qu'il comprend de ces reponses                  */
  /* ---------------------------------------------------------------- */

  console.log("\n=== Le launcher ne conseille plus une reconnexion inutile ===");
  {
    const auth = require(path.join(ROOT, "auth.js"));
    const vraiRequest = https.request;

    function relaisRepond(statut, corps) {
      https.request = function (opts, cb) {
        const res = new EventEmitter();
        res.statusCode = statut;
        res.setEncoding = () => {};

        const req = new EventEmitter();
        req.write = () => {}; req.end = () => {}; req.setTimeout = () => {}; req.destroy = () => {};

        /* L'ordre compte : `request()` n'attache ses ecouteurs qu'une fois
           le callback appele. Emettre avant, c'est emettre dans le vide, et
           la promesse n'aboutit jamais. */
        setImmediate(() => {
          cb(res);
          setImmediate(() => {
            res.emit("data", JSON.stringify(corps));
            res.emit("end");
          });
        });
        return req;
      };
    }

    relaisRepond(503, { ok: false, error: "verification_indisponible", amont: 429 });
    const aveugle = await auth.checkLicense("un-jeton");
    ok(aveugle.status === "relais_aveugle", "503 -> status relais_aveugle");
    /* Le mot « reconnecter » a le droit d'apparaitre — le message s'en sert
       justement pour dire que ca ne servira a rien. Ce qui est interdit,
       c'est l'INJONCTION : « reconnecte-toi », l'ordre qui a fait tourner
       le joueur en rond le 13/09/2026. */
    ok(!/reconnecte-toi/i.test(aveugle.error),
       "le message ne donne PAS l'ordre de se reconnecter");
    ok(/n'y changera rien/i.test(aveugle.error),
       "il dit au contraire qu'une reconnexion serait inutile");
    ok(/ta connexion/i.test(aveugle.error) && /429/.test(aveugle.error),
       "il dit que ce n'est pas la faute du joueur, et cite le statut amont");
    ok(aveugle.licensed === false, "et il ne fait pas passer le joueur pour licencie");

    relaisRepond(401, { ok: false, error: "non_authentifie" });
    const perime = await auth.checkLicense("un-jeton");
    ok(perime.status === "signed_out", "401 -> status signed_out");
    ok(/reconnecte/i.test(perime.error),
       "la, conseiller une reconnexion est le bon conseil");

    /* Revue du 07/12/2026, H2 : un 401 n'est plus definitif quand
       l'appelant sait renouveler la session du relais. Un seul essai. */
    {
      const vus = [];
      let appels = 0;
      https.request = function (opts, cb) {
        vus.push(opts.headers.Authorization);
        const statut = vus.length === 1 ? 401 : 200;
        const corps = statut === 401 ? { ok: false, error: "non_authentifie" }
                                     : { ok: true, licensed: true, status: "active" };
        const res = new EventEmitter();
        res.statusCode = statut;
        res.setEncoding = () => {};
        const req = new EventEmitter();
        req.write = () => {}; req.end = () => {}; req.setTimeout = () => {}; req.destroy = () => {};
        setImmediate(() => {
          cb(res);
          setImmediate(() => { res.emit("data", JSON.stringify(corps)); res.emit("end"); });
        });
        return req;
      };
      const renouvele = await auth.checkLicense("vieux", async (refuse) => {
        appels++;
        return refuse === "vieux" ? "neuf" : "";
      });
      ok(appels === 1, "le renouvellement est demande une fois apres un 401 (" + appels + ")");
      ok(vus.length === 2 && vus[1] === "Bearer neuf", "et la requete est rejouee avec le jeton neuf");
      ok(renouvele.licensed === true, "le joueur n'est plus renvoye a la reconnexion");
    }

    /* Revue du 07/12/2026, B1 : connexion coupee PENDANT le corps. La
       promesse ne se reglait jamais ; elle doit maintenant echouer. */
    {
      https.request = function (opts, cb) {
        const res = new EventEmitter();
        res.statusCode = 200;
        res.setEncoding = () => {};
        const req = new EventEmitter();
        req.write = () => {}; req.end = () => {}; req.setTimeout = () => {}; req.destroy = () => {};
        setImmediate(() => {
          cb(res);
          setImmediate(() => {
            res.emit("data", "{\"ok\":tr");
            res.emit("aborted");
            res.emit("close");
          });
        });
        return req;
      };
      const issue = await Promise.race([
        auth.getJson("https://exemple.test/x").then(() => "resolue", () => "rejetee"),
        new Promise((r) => setTimeout(() => r("pendante"), 2000)),
      ]);
      ok(issue === "rejetee", "une reponse coupee en cours de corps rejette (" + issue + ")");
    }

    https.request = vraiRequest;
  }

  console.log("\n=== Le launcher renouvelle ses jetons et respecte la deconnexion (07/12/2026) ===");
  {
    /* main.js demarre Electron a l'import : on lit son texte. */
    const main = require("fs").readFileSync(path.join(ROOT, "main.js"), "utf8");
    const corps = (debut, n) => main.slice(main.indexOf(debut), main.indexOf(debut) + n);

    // H2 : 401 du relais -> session oubliee, preuve refaite une fois, requete rejouee.
    const post = corps("async function relayPost(", 1200);
    ok(/r\.status !== 401/.test(post) && /jetonRelaisApresRefus\(j\)/.test(post)
       && /return auth\.postJson\(url, body, auth\.bearer\(neuf\)\)/.test(post),
       "relayPost rejoue une fois apres un 401, avec une session neuve");
    const refus = corps("async function jetonRelaisApresRefus(", 600);
    ok(/liveSession\.relayToken = null/.test(refus),
       "le jeton refuse est efface de la session");
    ok((main.match(/checkLicense\(await jetonRelais\(\), jetonRelaisApresRefus\)/g) || []).length === 4,
       "les quatre verifications de licence du compte du launcher (lancement, statut, gestionnaire de comptes, surveillance en jeu) savent renouveler la session");
    const jeton = corps("async function jetonRelais(", 1800);
    ok(/relayExpiresAt/.test(jeton) && /assurerJetonMcFrais\(\)/.test(jeton),
       "la session du relais et le jeton Minecraft sont renouveles a leur echeance");
    ok(/await assurerJetonMcFrais\(\);\s*if \(!liveSession\)/.test(main),
       "le lancement renouvelle le jeton Minecraft avant de le confier au jeu");
    ok((main.match(/mcExpiresAt: r\.mcExpiresAt/g) || []).length === 4,
       "chaque session ouverte retient l'echeance du jeton Minecraft (y compris celle d'un compte supplementaire au lancement)");

    // H3 : une reprise ne rouvre pas une session fermee entre-temps.
    const reprise = corps("async function reprendreSession(", 2600);
    ok(/const generation = generationSession;/.test(reprise)
       && /generation !== generationSession/.test(reprise),
       "la reprise verifie qu'aucune deconnexion n'est survenue avant d'ecrire");
    ok(reprise.indexOf("generation !== generationSession") < reprise.indexOf("cfg.account = {"),
       "et le verifie AVANT d'ecrire le compte");
    ok(/ipcMain\.handle\("auth-logout", \(\) => \{\s*(\/\*[^*]*\*\/\s*)?generationSession\+\+;/.test(main),
       "la deconnexion avance la generation");

    // A11 : une installation Fabric par version a la fois.
    const fab = corps('ipcMain.handle("fabric-install"', 700);
    ok(/installationsFabric\.get\(cle\)/.test(fab) && /if \(enCours\) return enCours;/.test(fab),
       "une seconde installation de la meme version recoit la promesse de la premiere");
    ok(/\.finally\(\(\) => \{ installationsFabric\.delete\(cle\); \}\)/.test(fab),
       "et le verrou est leve a la fin, succes ou echec");
  }

  console.log(fails ? "\n" + fails + " test(s) en echec" : "\nTous les tests passent");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
