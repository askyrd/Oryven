"use strict";

/* Qui resout le pseudo d'une demande d'ami, et pourquoi c'est sans danger.
 *
 * Le relais interrogeait Mojang pour traduire un pseudo en UUID. Depuis le
 * 13/09/2026, Mojang refuse les requetes venues de notre Worker Cloudflare —
 * 403 et une page HTML la ou l'API rend du JSON, sur tous ses hotes
 * d'authentification. Chaque demande d'ami echouait donc en
 * « backend_unreachable », message qui laissait croire a un probleme de
 * licence ou a un joueur inexistant, alors que ni l'un ni l'autre n'etait en
 * cause.
 *
 * Le launcher, lui, joint Mojang. C'est donc lui qui resout, et le relais
 * recoit l'UUID.
 *
 * LA question que ce fichier doit trancher : est-ce le retour de la faille
 * d'origine ? Non, et la distinction est fine.
 *
 * L'ancienne faille resolvait le pseudo par JournalConnexion, une table que
 * n'importe quel compte pouvait ecrire. Forger une ligne
 * { pseudo: "Victime", minecraft_uuid: <le mien> } suffisait a DETOURNER les
 * demandes que d'autres adressaient a la victime : elles creaient une amitie
 * avec l'attaquant.
 *
 * Ici, chacun ne decide que de SA propre cible. Designer quelqu'un n'est pas
 * se faire passer pour lui : l'identite de l'appelant reste prouvee par son
 * certificat, c'est son nom qui s'affiche chez la personne visee, et celle-ci
 * doit accepter. Un client modifie ne gagne rien qu'il ne puisse deja faire
 * en connaissant un UUID.
 */

const path = require("path");
const { pathToFileURL } = require("url");
const ROOT = path.resolve(__dirname, "..");
const { createFakeBase44 } = require("./helpers/fake-base44");
const { createFakeKv, createFakeMojang, createRelayFetch, relayReq } = require("./helpers/fake-relay");
const { createFriendsClient, resoudrePseudo } = require("../core/FriendsManager");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const T_ALICE = "jeton-alice";
const ALICE = "11111111-1111-4111-8111-111111111111";
const BOB   = "22222222-2222-4222-8222-222222222222";

(async () => {
  const realFetch = global.fetch;
  const moduleRelais = await import(pathToFileURL(path.join(ROOT, "tests/helpers/relais-reference.mjs")).href);
  const worker = moduleRelais.default;
  const ctx = { waitUntil: (p) => p };

  /* Mojang qui refuse, comme en production : toute requete rend 403. */
  function mojangFerme(base44) {
    const vrai = createFakeMojang();
    vrai.joueur(T_ALICE, ALICE, "Alice");
    const servir = createRelayFetch(vrai, base44);
    return async (url, opts) => {
      if (String(url).includes("api.mojang.com")) {
        return { ok: false, status: 403, text: async () => "<html>blocked</html>",
                 json: async () => ({}) };
      }
      return servir(url, opts);
    };
  }

  function env(base44) {
    return {
      BASE44_API_KEY: "test",
      PRESENCE_SECRET: "secret-de-presence-pour-les-tests",
      PRESENCE: createFakeKv(),
    };
  }

  console.log("\n=== Mojang ferme : sans UUID, le refus est EXPLIQUE ===");
  {
    const base44 = createFakeBase44();
    global.fetch = mojangFerme(base44);
    const e = env(base44);
    const r = await worker.fetch(
      relayReq("/friends/request", { target_pseudo: "Bob" }, T_ALICE), e, ctx);
    const d = await r.json();

    ok(r.status === 502, "refus en 502");
    ok(d.error === "resolution_pseudo_indisponible",
       "le motif nomme la resolution, pas un vague « backend_unreachable » : " + d.error);
    ok(typeof d.detail === "string" && /target_uuid/.test(d.detail),
       "et il dit quoi faire — transmettre target_uuid");
  }

  console.log("\n=== Avec l'UUID resolu par le launcher, la demande passe ===");
  {
    const base44 = createFakeBase44();
    global.fetch = mojangFerme(base44);
    const e = env(base44);
    const r = await worker.fetch(
      relayReq("/friends/request", { target_pseudo: "Bob", target_uuid: BOB }, T_ALICE), e, ctx);
    const d = await r.json();

    ok(d.ok === true, "demande creee alors que Mojang est ferme");
    ok(d.friendship && d.friendship.addressee_id === BOB, "elle vise bien l'UUID transmis");
    ok(d.friendship && d.friendship.requester_id === ALICE,
       "et son auteur reste celui du jeton, pas celui du corps de la requete");
  }

  console.log("\n=== L'auteur ne peut pas etre usurpe ===");
  {
    /* LE point qui separe ce mecanisme de l'ancienne faille : quoi qu'on
       mette dans le corps, l'expediteur reste celui que le jeton prouve. */
    const base44 = createFakeBase44();
    global.fetch = mojangFerme(base44);
    const e = env(base44);
    const r = await worker.fetch(
      relayReq("/friends/request", {
        target_pseudo: "Bob", target_uuid: BOB,
        requester_id: BOB, requester_pseudo: "Bob",   // tentative
      }, T_ALICE), e, ctx);
    const d = await r.json();

    ok(d.friendship.requester_id === ALICE,
       "requester_id du corps ignore : " + d.friendship.requester_id);
    ok(d.friendship.requester_pseudo === "Alice",
       "pseudo de l'auteur pris du jeton : " + d.friendship.requester_pseudo);
  }

  console.log("\n=== Un UUID mal forme est refuse avant tout travail ===");
  {
    const base44 = createFakeBase44();
    global.fetch = mojangFerme(base44);
    const e = env(base44);
    for (const mauvais of ["pas-un-uuid", "11111111", "'; DROP TABLE", "x".repeat(200)]) {
      const r = await worker.fetch(
        relayReq("/friends/request", { target_pseudo: "Bob", target_uuid: mauvais }, T_ALICE), e, ctx);
      const d = await r.json();
      ok(r.status === 400 && d.error === "target_uuid_invalide",
         "refuse : " + String(mauvais).slice(0, 20) + " -> " + d.error);
    }
  }

  console.log("\n=== Mojang ouvert : le repli fonctionne toujours ===");
  {
    /* Pour le jour ou Mojang rouvrira sa porte, et pour les launchers qui
       n'ont pas encore le nouveau chemin. */
    const base44 = createFakeBase44();
    const mojang = createFakeMojang();
    mojang.joueur(T_ALICE, ALICE, "Alice");
    mojang.nom("Bob", BOB);
    global.fetch = createRelayFetch(mojang, base44);
    const e = env(base44);

    const r = await worker.fetch(
      relayReq("/friends/request", { target_pseudo: "Bob" }, T_ALICE), e, ctx);
    const d = await r.json();
    ok(d.ok === true, "sans target_uuid, le relais interroge Mojang");
    ok(d.friendship.addressee_id === BOB, "et trouve le bon UUID");
  }

  global.fetch = realFetch;

  /* ---------------------------------------------------------------- */
  /* Cote launcher                                                      */
  /* ---------------------------------------------------------------- */

  console.log("\n=== Le launcher resout avant d'envoyer ===");
  {
    const vus = [];
    const postJson = async (url, corps) => {
      vus.push(corps);
      return { status: 200, body: { ok: true, friendship: {} } };
    };
    const getJson = async (url) => {
      if (/\/Bob$/.test(url)) return { id: BOB.replace(/-/g, ""), name: "Bob" };
      throw new Error("HTTP 404");
    };

    const client = createFriendsClient(postJson, "https://relais.test", getJson);
    await client.request("Bob");

    ok(vus.length === 1, "une seule requete envoyee");
    ok(vus[0].target_uuid === BOB, "l'UUID resolu accompagne la demande : " + vus[0].target_uuid);
    ok(vus[0].target_pseudo === "Bob",
       "le pseudo reste transmis — affichage, et repli cote relais");
  }

  console.log("\n=== Un pseudo introuvable n'invente pas d'UUID ===");
  {
    const vus = [];
    const postJson = async (url, corps) => { vus.push(corps); return { status: 200, body: { ok: true } }; };
    const getJson = async () => { throw new Error("HTTP 404"); };

    const client = createFriendsClient(postJson, "https://relais.test", getJson);
    await client.request("PersonneIci");

    ok(vus[0].target_uuid === undefined,
       "aucun target_uuid : le relais tranchera, plutot que de viser au hasard");
  }

  console.log("\n=== Les pseudos impossibles ne partent meme pas chez Mojang ===");
  {
    let appels = 0;
    const getJson = async () => { appels++; return {}; };
    for (const mauvais of ["ab", "x".repeat(17), "a b", "../../etc", ""]) {
      const r = await resoudrePseudo(getJson, mauvais);
      ok(r === null, "« " + String(mauvais).slice(0, 12) + " » ecarte sans appel reseau");
    }
    ok(appels === 0, "aucun appel a Mojang pour ces pseudos : " + appels);
  }

  console.log(fails ? "\n" + fails + " test(s) en echec" : "\nTous les tests passent");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
