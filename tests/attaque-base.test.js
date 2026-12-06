"use strict";

/* Attaque sur la base de donnees, rejouee sur le VRAI code du relais.
 *
 * Deux failles reelles trouvees a la quinzieme passe, toutes deux dans la
 * facon dont une identite etait resolue :
 *
 *  1. JournalConnexion n'avait AUCUNE regle d'acces au niveau ligne, alors
 *     que toutes ses soeurs sensibles exigent le role admin. N'importe quel
 *     compte enregistre pouvait donc le lire (l'UUID et le pseudo de TOUS
 *     les joueurs), y ecrire, ou l'effacer.
 *
 *  2. Le relais resolvait le pseudo cible d'une demande d'ami en lisant ce
 *     meme journal, entree la plus recente. Combine a (1), il suffisait d'y
 *     forger une ligne pour detourner vers soi toutes les demandes d'ami
 *     adressees a la victime.
 *
 * (1) a ete corrige cote base (RLS admin, non testable ici). (2) a ete
 * corrige a la racine : la resolution passe desormais par Mojang, l'autorite
 * de la correspondance pseudo -> UUID, et plus jamais par le journal. Ce
 * fichier rejoue le detournement contre ce nouveau code.
 */

const path = require("path");
const { pathToFileURL } = require("url");
const ROOT = path.resolve(__dirname, "..");
const { createFakeBase44 } = require("./helpers/fake-base44");
const { createFakeKv, createFakeMojang, createRelayFetch, relayReq } = require("./helpers/fake-relay");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };

const T_ATTAQUANT = "jeton-attaquant";
const ATTAQUANT   = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const VICTIME     = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

(async () => {
  const realFetch = global.fetch;
  const worker = (await import(pathToFileURL(path.join(ROOT, "tests/helpers/relais-reference.mjs")).href)).default;
  const ctx = { waitUntil: (p) => p };

  const table = (fake, nom) => [...(fake.entities[nom] || new Map()).values()];

  console.log("\n=== ATT-3 : detourner les demandes d'ami par une entree de journal forgee ===");
  {
    const fake = createFakeBase44();
    const mojang = createFakeMojang();
    mojang.joueur(T_ATTAQUANT, ATTAQUANT, "Attaquant");
    // La victime existe chez Mojang sous le nom "Askyrd".
    mojang.nom("Askyrd", VICTIME);
    global.fetch = createRelayFetch(mojang, fake);
    const env = { BASE44_API_KEY: "x", PRESENCE_SECRET: "s".repeat(24), PRESENCE: createFakeKv() };

    /* L'attaquant forge une entree de journal : « Askyrd, c'est MON UUID »,
       avec un horodatage futur pour etre la plus recente. C'est ce que
       l'ancienne resolution aurait cru. */
    fake.seed("JournalConnexion", {
      pseudo: "Askyrd", minecraft_uuid: ATTAQUANT,
      horodatage: "2099-01-01T00:00:00Z", resultat: "autorise",
    });

    const r = await worker.fetch(
      relayReq("/friends/request", { target_pseudo: "Askyrd" }, T_ATTAQUANT), env, ctx).then((x) => x.json());

    const liens = table(fake, "Friendship");
    ok(r.ok === true && liens.length === 1, "une demande d'ami est bien creee");
    ok(liens.length === 1 && liens[0].addressee_id === VICTIME,
      "elle vise l'UUID REEL de la victime (Mojang), pas l'UUID forge dans le journal");
    ok(liens.length === 1 && liens[0].addressee_id !== ATTAQUANT,
      "le detournement echoue : l'attaquant ne se substitue pas a la victime");
  }

  console.log("\n=== Le relais ne LIT plus JournalConnexion pour resoudre un pseudo ===");
  {
    const fake = createFakeBase44();
    const mojang = createFakeMojang();
    mojang.joueur(T_ATTAQUANT, ATTAQUANT, "Attaquant");
    mojang.nom("Cible", VICTIME);
    global.fetch = createRelayFetch(mojang, fake);
    const env = { BASE44_API_KEY: "x", PRESENCE_SECRET: "s".repeat(24), PRESENCE: createFakeKv() };

    // AUCUN seed de journal. Si la resolution en dependait, ce serait 404.
    const r = await worker.fetch(
      relayReq("/friends/request", { target_pseudo: "Cible" }, T_ATTAQUANT), env, ctx).then((x) => x.json());
    ok(r.ok === true, "une demande aboutit sans la moindre entree de journal");
    ok(table(fake, "JournalConnexion").length === 0,
      "et aucune lecture/ecriture de journal n'est requise pour cela");
  }

  console.log("\n=== Un pseudo introuvable chez Mojang est refuse proprement ===");
  {
    const fake = createFakeBase44();
    const mojang = createFakeMojang();
    mojang.joueur(T_ATTAQUANT, ATTAQUANT, "Attaquant");
    global.fetch = createRelayFetch(mojang, fake);
    const env = { BASE44_API_KEY: "x", PRESENCE_SECRET: "s".repeat(24), PRESENCE: createFakeKv() };

    const r = await worker.fetch(
      relayReq("/friends/request", { target_pseudo: "PersonneAvecCeNom" }, T_ATTAQUANT), env, ctx);
    const body = await r.json();
    ok(r.status === 404 && body.error === "joueur_introuvable",
      "aucun lien cree vers un pseudo que Mojang ne connait pas");
  }

  console.log("\n=== ATT-5 : injection de chemin par le pseudo cible ===");
  {
    const fake = createFakeBase44();
    const mojang = createFakeMojang();
    mojang.joueur(T_ATTAQUANT, ATTAQUANT, "Attaquant");
    global.fetch = createRelayFetch(mojang, fake);
    const env = { BASE44_API_KEY: "x", PRESENCE_SECRET: "s".repeat(24), PRESENCE: createFakeKv() };

    for (const mechant of [
      "../../admin", "Bob/../Carl", "a b", 'x"y', "..", "\\u0000",
      "toolongtoolongname", "ab",
    ]) {
      const r = await worker.fetch(
        relayReq("/friends/request", { target_pseudo: mechant }, T_ATTAQUANT), env, ctx);
      const body = await r.json();
      ok(r.ok !== true,
        "pseudo hors-format refuse : " + JSON.stringify(mechant) + " -> " + (body.error || r.status));
    }
  }

  console.log("\n=== La resolution passe par Mojang, pas par le journal (structure) ===");
  {
    const fs = require("fs");
    const src = fs.readFileSync(path.join(ROOT, "tests/helpers/relais-reference.mjs"), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, " ");
    const i = src.indexOf("async function findUuidByPseudo");
    const fn = src.slice(i, i + 900);
    ok(/api\.mojang\.com|MC_NAME_URL/.test(fn),
      "findUuidByPseudo interroge Mojang");
    ok(!/JournalConnexion/.test(fn),
      "findUuidByPseudo ne lit plus JournalConnexion");
    ok(/\[A-Za-z0-9_\]\{3,16\}/.test(fn),
      "le pseudo est valide au format Minecraft avant tout appel");
  }

  global.fetch = realFetch;
  console.log(fails ? "\n" + fails + " echec(s)" : "\nTout est vert");
  process.exit(fails ? 1 : 0);
})();
