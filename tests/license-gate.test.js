"use strict";

/* Registre des tentatives, bannissement, et droit au mode hors-ligne.
 *
 * Regle centrale : LicenceJoueur ne contient QUE des licences accordees a la
 * main par un administrateur. Le relais n'y ecrit jamais. Une tentative de
 * connexion laisse une trace ailleurs — DemandeAcces — qui n'accorde aucun
 * droit. C'est ce qui separe « visible dans la console » de « autorise a
 * jouer », et le test le verifie a chaque etape.
 *
 * Le bannissement se lit AVANT la licence : l'ordre inverse laisserait un
 * banni jouer jusqu'a ce qu'on pense aussi a lui retirer sa licence. */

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
  const worker = (await import(pathToFileURL(path.join(ROOT, "tests/helpers/relais-reference.mjs")).href)).default;
  const ctx = { waitUntil: (p) => p };

  function relaisNeuf() {
    const fake = createFakeBase44();
    const mojang = createFakeMojang();
    mojang.joueur(T_NEW, UUID_NEW, "Nouveau");
    global.fetch = createRelayFetch(mojang, fake);
    return { fake, env: { BASE44_API_KEY: "test", PRESENCE_SECRET: "secret-de-presence-pour-les-tests", PRESENCE: createFakeKv() } };
  }

  /* Les tables du faux Base44 sont des Map creees paresseusement : absentes
     tant que rien n'y a ete ecrit. */
  const table = (fake, nom) => [...(fake.entities[nom] || new Map()).values()];
  const licences = (f) => table(f, "LicenceJoueur");
  const demandes = (f) => table(f, "DemandeAcces");

  const verifier = (env) =>
    worker.fetch(relayReq("/check-license", {}, T_NEW), env, ctx).then((r) => r.json());

  /** Accorde une licence a la main, comme le ferait l'administrateur. */
  function accorder(fake, extra) {
    return fake.seed("LicenceJoueur", Object.assign({
      minecraft_uuid: UUID_NEW,
      pseudo: "Nouveau",
      licence: "MembreEverGreen",
      actif: true,
      date_octroi: "2026-01-01",
    }, extra || {}));
  }

  console.log("\n=== Joueur inconnu : trace, mais AUCUNE licence creee ===");
  {
    const { fake, env } = relaisNeuf();
    const body = await verifier(env);

    ok(body.ok === true, "la requete aboutit");
    ok(body.licensed === false, "acces refuse");
    ok(body.status === "pending", "motif transmis : " + body.status);

    /* Le point que l'utilisateur a explicitement demande : rien ne doit
       apparaitre dans la table des licences. */
    ok(licences(fake).length === 0,
       "AUCUNE licence creee automatiquement : " + licences(fake).length);

    const d = demandes(fake);
    ok(d.length === 1, "une demande enregistree : " + d.length);
    if (d.length === 1) {
      ok(d[0].minecraft_uuid === UUID_NEW, "UUID pris du jeton valide, pas du corps");
      ok(d[0].pseudo === "Nouveau", "pseudo pris du jeton valide");
      ok(d[0].banni === false, "non banni par defaut");
      ok(d[0].tentatives === 1, "compteur a 1 : " + d[0].tentatives);
      ok(typeof d[0].premiere_tentative === "string", "premiere tentative horodatee");
    }
  }

  console.log("\n=== Tentatives repetees : une seule ligne, compteur qui monte ===");
  {
    const { fake, env } = relaisNeuf();
    for (let i = 0; i < 3; i++) await verifier(env);

    const d = demandes(fake);
    ok(d.length === 1, "toujours une seule ligne : " + d.length);
    ok(d[0].tentatives === 3, "compteur a 3 : " + d[0].tentatives);
    ok(licences(fake).length === 0, "toujours aucune licence creee");
  }

  console.log("\n=== Licence accordee a la main : acces ouvert ===");
  {
    const { fake, env } = relaisNeuf();
    accorder(fake);

    const body = await verifier(env);
    ok(body.licensed === true, "acces accorde");
    ok(body.status === "active", "statut : " + body.status);
    ok(body.licence === "MembreEverGreen", "nom renvoye : " + body.licence);
    ok(body.admin === false, "pas administrateur par defaut");

    /* Le registre trace AUSSI les joueurs licencies : sans cela, un compte
       deja licencie n'aurait aucune ligne ou poser un bannissement. */
    ok(demandes(fake).length === 1, "le joueur licencie figure au registre");
  }

  console.log("\n=== Bannissement : prime sur une licence active ===");
  {
    const { fake, env } = relaisNeuf();
    accorder(fake);
    await verifier(env);                       // cree la ligne de registre

    const d = demandes(fake)[0];
    d.banni = true;
    d.motif_ban = "Triche";

    const body = await verifier(env);
    ok(body.licensed === false,
       "REFUSE malgre une licence active — le ban prime");
    ok(body.status === "banned", "statut : " + body.status);
    ok(body.motif === "Triche", "motif transmis au launcher : " + body.motif);
    ok(licences(fake).length === 1 && licences(fake)[0].actif === true,
       "la licence n'a pas ete touchee : le ban est un etat separe");
  }

  console.log("\n=== Levee du ban : l'acces revient sans retoucher la licence ===");
  {
    const { fake, env } = relaisNeuf();
    accorder(fake);
    await verifier(env);
    const d = demandes(fake)[0];

    d.banni = true;
    ok((await verifier(env)).licensed === false, "refuse pendant le ban");

    d.banni = false;
    const body = await verifier(env);
    ok(body.licensed === true, "acces retrouve apres levee du ban");
    ok(body.status === "active", "statut : " + body.status);
  }

  console.log("\n=== Drapeau administrateur : autorise le mode hors-ligne ===");
  {
    const { fake, env } = relaisNeuf();
    accorder(fake, { admin: true });

    const body = await verifier(env);
    ok(body.licensed === true, "licencie");
    ok(body.admin === true, "drapeau administrateur transmis");
  }

  console.log("\n=== Un compte sans licence ne peut pas etre administrateur ===");
  {
    const { fake, env } = relaisNeuf();
    /* Licence presente mais suspendue, et pourtant marquee admin : le
       drapeau ne doit pas survivre a la perte de la licence, sinon
       suspendre un compte lui laisserait le mode qui ne verifie rien. */
    accorder(fake, { admin: true, actif: false });

    const body = await verifier(env);
    ok(body.licensed === false, "acces refuse (licence suspendue)");
    ok(body.admin === false,
       "admin retombe a faux : le hors-ligne se ferme avec la licence");
  }

  console.log("\n=== Licence expiree : motif distinct de l'attente ===");
  {
    const { fake, env } = relaisNeuf();
    accorder(fake, { date_expiration: "2020-01-01" });

    const body = await verifier(env);
    ok(body.licensed === false, "acces refuse");
    ok(body.status === "expired", "motif « expired » : " + body.status);
    ok(body.admin === false, "pas administrateur");
  }

  console.log("\n=== Sans jeton valide : rien n'est ecrit nulle part ===");
  {
    const { fake, env } = relaisNeuf();

    const res = await worker.fetch(relayReq("/check-license", {}, null), env, ctx);
    ok(res.status === 401, "refus d'authentification : " + res.status);

    const res2 = await worker.fetch(relayReq("/check-license", {}, "jeton-bidon"), env, ctx);
    ok(res2.status === 401, "jeton invalide refuse : " + res2.status);

    /* Sans cette garantie, n'importe qui preremplirait le registre au nom
       d'autrui — et un pseudo forge y deviendrait une identite plausible. */
    ok(demandes(fake).length === 0, "aucune demande : " + demandes(fake).length);
    ok(licences(fake).length === 0, "aucune licence : " + licences(fake).length);
  }

  global.fetch = realFetch;
  console.log("\n" + (fails ? fails + " test(s) en echec" : "Tous les tests passent"));
  process.exitCode = fails ? 1 : 0;
})();
