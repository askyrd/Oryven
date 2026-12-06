"use strict";

/* Le relais a enfin une identite aupres de Base44.
 *
 * Il lisait et ecrivait avec l'en-tete `api_key` seul. Base44 l'accepte,
 * mais attribue l'appel a « anonymous » — les lignes du 24/08 en portent la
 * trace. Le 03/09, une RLS reservee au role administrateur a ete posee sur
 * les entites, et l'appelant anonyme a cesse de rien voir : ni erreur, ni
 * 403, juste 200 et des tableaux VIDES, indiscernables d'une base sans
 * donnees.
 *
 * Consequence le 13/09 : un joueur dont la licence etait active s'est vu
 * repondre « licence en attente ».
 *
 * La reponse n'est pas d'affaiblir la RLS — elle dit qui a le droit de
 * jouer — mais de donner au relais un compte de service administrateur dont
 * il presente le token.
 *
 * Ce fichier fige trois choses qu'une refonte casserait sans bruit : que le
 * token est bien presente, qu'un deploiement sans identifiants continue de
 * fonctionner comme avant, et surtout que le renouvellement ne BOUCLE pas.
 * Ce dernier point compte : une boucle sur des identifiants devenus faux
 * martelerait /auth/login a chaque requete de chaque joueur.
 */

const path = require("path");
const { pathToFileURL } = require("url");
const ROOT = path.resolve(__dirname, "..");
const { createFakeKv, relayReq } = require("./helpers/fake-relay");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const ALICE = "11111111-1111-4111-8111-111111111111";

/**
 * Faux Base44 qui applique une RLS : seul un porteur du token admin voit
 * quelque chose. Un appelant anonyme recoit 200 et un tableau vide —
 * exactement le comportement observe en production, et c'est lui qu'il faut
 * reproduire : un faux qui rendrait 403 rendrait le test trop facile.
 */
function faireBase44(opts = {}) {
  const TOKEN = opts.token || "token-admin-valide";
  const journal = { connexions: 0, lectures: 0, ecritures: 0, anonymes: 0 };
  let tokenCourant = TOKEN;

  return {
    journal,
    expirerToken(nouveau) { tokenCourant = nouveau; },
    fetch: async (url, init = {}) => {
      const u = String(url);
      const entetes = (init && init.headers) || {};
      const porte = String(entetes.Authorization || "").replace(/^Bearer\s+/, "");

      if (u.includes("/auth/login")) {
        journal.connexions++;
        const corps = JSON.parse(init.body);
        if (corps.email === "relais@evergreen.test" && corps.password === "mot-de-passe") {
          return { ok: true, status: 200, json: async () => ({ access_token: tokenCourant }) };
        }
        return { ok: false, status: 400, json: async () => ({ message: "Invalid email or password" }) };
      }

      const admin = porte === tokenCourant;
      if (init.method === "POST") {
        journal.ecritures++;
        if (!admin) { journal.anonymes++; return { ok: false, status: 403, json: async () => ({}) }; }
        return { ok: true, status: 200, json: async () => ({ id: "ligne-creee" }) };
      }

      journal.lectures++;
      if (!admin) {
        journal.anonymes++;
        /* LE comportement a reproduire : 200 et rien. */
        return { ok: true, status: 200, json: async () => [] };
      }
      return {
        ok: true, status: 200,
        json: async () => [{
          minecraft_uuid: ALICE, pseudo: "Alice", licence: "MembreEverGreen",
          statut: "acceptee", actif: true, admin: false,
        }],
      };
    },
  };
}

(async () => {
  const realFetch = global.fetch;

  /* Le relais differe ses ecritures par `ctx.waitUntil` — le journal et le
     registre ne doivent pas retarder la reponse au joueur. Un faux contexte
     qui se contente de rendre la promesse laisse donc le test compter avant
     que ces ecritures aient eu lieu, et conclure a tort qu'elles n'ont pas
     eu lieu du tout. On les collecte, et `vider()` les attend. */
  const differees = [];
  const ctx = { waitUntil: (p) => { differees.push(p); return p; } };
  async function vider() {
    await Promise.allSettled(differees.splice(0, differees.length));
  }

  /* Une instance NEUVE du relais par section.
   *
   * Le memo du token vit au niveau de l'isolat et survit deliberement d'une
   * requete a l'autre — c'est ce qui evite une connexion par appel. En
   * production c'est la bonne propriete ; dans un fichier de test, elle fait
   * hériter chaque section de l'etat de la precedente, et les comptes
   * n'ont plus aucun sens.
   *
   * Une chaine de requete unique force Node a reevaluer le module, ce qui
   * donne un isolat neuf sans ajouter la moindre trappe de test au code
   * livre — une fonction `reinitialiser()` exportee pour les seuls tests
   * finit toujours par etre appelee ailleurs. */
  let compteur = 0;
  async function relaisNeuf() {
    const href = pathToFileURL(path.join(ROOT, "tests/helpers/relais-reference.mjs")).href;
    return import(href + "?instance=" + (++compteur));
  }

  const moduleRelais = await relaisNeuf();
  // (celui-ci ne sert qu'a frapperJetonSession)

  /* On passe par une route authentifiee par jeton de session : la preuve
     par certificat est deja couverte ailleurs, on frappe donc le jeton
     directement pour ne tester ici que l'acces a Base44. */
  async function jetonPour(env, uuid, nom) {
    return moduleRelais.frapperJetonSession(
      env.PRESENCE_SECRET, uuid, nom, Date.now() + 3600 * 1000);
  }

  function env(faux, avecIdentifiants) {
    const e = {
      BASE44_API_KEY: "cle-anonyme",
      PRESENCE_SECRET: "secret-de-presence-pour-les-tests",
      PRESENCE: createFakeKv(),
    };
    if (avecIdentifiants) {
      e.BASE44_EMAIL = "relais@evergreen.test";
      e.BASE44_PASSWORD = "mot-de-passe";
    }
    global.fetch = faux.fetch;
    return e;
  }

  console.log("\n=== Sans identifiants : l'ancien comportement, intact ===");
  {
    const { default: worker } = await relaisNeuf();
    const faux = faireBase44();
    const e = env(faux, false);
    const r = await worker.fetch(
      relayReq("/check-license", {}, await jetonPour(e, ALICE, "Alice")), e, ctx);
    const d = await r.json();
    ok(faux.journal.connexions === 0, "aucune tentative de connexion");
    ok(faux.journal.anonymes > 0, "les appels partent en anonyme");
    ok(d.status === "pending",
       "et la RLS les vide, d'ou « pending » — la panne d'origine, reproduite");
  }

  console.log("\n=== Avec identifiants : le relais est reconnu ===");
  {
    const { default: worker } = await relaisNeuf();
    const faux = faireBase44();
    const e = env(faux, true);
    const r = await worker.fetch(
      relayReq("/check-license", {}, await jetonPour(e, ALICE, "Alice")), e, ctx);
    const d = await r.json();
    ok(faux.journal.connexions >= 1, "il s'est connecte au moins une fois");
    ok(d.licensed === true, "la licence est enfin vue (status " + d.status + ")");
    ok(d.licence === "MembreEverGreen", "et son nom remonte");
  }

  console.log("\n=== Le token est mis en cache, pas redemande a chaque appel ===");
  {
    const { default: worker } = await relaisNeuf();
    const faux = faireBase44();
    const e = env(faux, true);
    const jeton = await jetonPour(e, ALICE, "Alice");
    for (let i = 0; i < 3; i++) {
      await worker.fetch(relayReq("/check-license", {}, jeton), e, ctx);
    }
    ok(faux.journal.connexions === 1,
       "une seule connexion pour trois verifications (" + faux.journal.connexions + ")");
    ok(faux.journal.lectures >= 3, "alors que les lectures, elles, ont bien eu lieu");
  }

  console.log("\n=== Un token perime ne se voit PAS en lecture ===");
  {
    /* Le piege central de tout ce mecanisme, et la raison pour laquelle le
       memo porte une echeance.

       Quand le token ne vaut plus rien, la RLS ne repond pas 401 : elle rend
       200 et un tableau VIDE, exactement comme a un anonyme. Aucun
       declencheur de renouvellement ne peut donc se baser sur les lectures.
       Seules les ECRITURES rendent 403.

       Ce test fige le constat plutot que de pretendre le contraire : c'est
       la duree de vie du token, et elle seule, qui garantit qu'on finisse
       par se reconnecter. Quiconque retirerait cette echeance en croyant
       s'appuyer sur un 401 rendrait « aucune licence » a tous les joueurs,
       en silence et pour toujours. */
    const { default: worker } = await relaisNeuf();
    const faux = faireBase44();
    const e = env(faux, true);
    const jeton = await jetonPour(e, ALICE, "Alice");

    await worker.fetch(relayReq("/check-license", {}, jeton), e, ctx);
    const lecturesAvant = faux.journal.lectures;

    faux.expirerToken("un-token-que-le-relais-ignore");

    const r = await worker.fetch(relayReq("/check-license", {}, jeton), e, ctx);
    const d = await r.json();

    ok(faux.journal.lectures > lecturesAvant, "les lectures ont bien eu lieu");
    ok(d.licensed === false,
       "et elles rendent vide : le relais croit qu'il n'y a pas de licence");
    ok(d.status === "pending",
       "ce qui ressort en « pending », indiscernable d'un joueur sans licence");
  }

  console.log("\n=== Une ECRITURE refusee, elle, declenche un renouvellement ===");
  {
    const { default: worker } = await relaisNeuf();
    const faux = faireBase44();
    const e = env(faux, true);
    const jeton = await jetonPour(e, ALICE, "Alice");

    await worker.fetch(relayReq("/check-license", {}, jeton), e, ctx);
    await vider();
    const avant = faux.journal.connexions;

    faux.expirerToken("un-nouveau-token");

    await worker.fetch(relayReq("/check-license", {}, jeton), e, ctx);
    await vider();
    const reconnexions = faux.journal.connexions - avant;

    ok(reconnexions >= 1, "le 403 d'une ecriture provoque une reconnexion");
    ok(reconnexions <= 2,
       "et pas une par appel : " + reconnexions + " pour une requete qui touche "
       + "Base44 quatre fois");
  }

  console.log("\n=== Des identifiants faux ne font pas marteler /auth/login ===");
  {
    const { default: worker } = await relaisNeuf();
    const faux = faireBase44();
    const e = env(faux, true);
    e.BASE44_PASSWORD = "mauvais";
    const jeton = await jetonPour(e, ALICE, "Alice");

    await worker.fetch(relayReq("/check-license", {}, jeton), e, ctx);
    const apres = faux.journal.connexions;

    /* Deux tentatives au plus par requete : l'appel initial, puis le
       renouvellement unique. Une boucle de reessai se verrait ici. */
    ok(apres <= 2, "au plus deux connexions pour une requete (" + apres + ")");

    await worker.fetch(relayReq("/check-license", {}, jeton), e, ctx);
    ok(faux.journal.connexions - apres <= 2,
       "et pas davantage a la requete suivante (+"
       + (faux.journal.connexions - apres) + ")");
  }

  console.log("\n=== LES QUATRE acces presentent le compte de service ===");
  {
    /* Ils n'etaient que deux.
     *
     * Quand le relais est passe au compte de service, seules la lecture et
     * la creation ont ete cablees : PUT et DELETE continuaient de se
     * presenter avec la seule cle `api_key`, c'est-a-dire en anonyme, et la
     * RLS les refusait en 403.
     *
     * Le symptome etait particulierement trompeur — lire le catalogue et
     * creer une ligne marchaient, si bien que tout semblait en place
     * jusqu'au dernier geste : « L'achat a echoue », parce que debiter un
     * portefeuille est une MODIFICATION. On a d'abord cherche du cote des
     * regles de Base44, qui etaient pourtant correctes.
     *
     * Assertion sur la structure du source : exercer PUT et DELETE
     * demanderait de simuler un cycle d'amitie entier, pour verifier une
     * propriete qui se lit en une ligne. */
    const fs = require("fs");
    const src = fs.readFileSync(path.join(ROOT, "tests/helpers/relais-reference.mjs"), "utf8");

    for (const nom of ["base44Get", "base44Post", "base44Patch", "base44Delete"]) {
      const i = src.indexOf("async function " + nom);
      ok(i !== -1, nom + " existe");
      const corps = src.slice(i, i + 900);
      ok(/entetesBase44/.test(corps), nom + " presente le compte de service");
      ok(!/headers:\s*\{\s*api_key:/.test(corps),
         nom + " ne se presente plus avec la seule cle anonyme");
    }
  }

  global.fetch = realFetch;
  console.log(fails ? "\n" + fails + " test(s) en echec" : "\nTous les tests passent");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
