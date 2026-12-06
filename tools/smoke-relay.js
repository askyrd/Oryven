"use strict";

/**
 * Verification du relais deploye.
 *
 * A lancer apres chaque envoi du plugin site/plugins/oryven sur le site :
 *
 *     node tools/smoke-relay.js
 *     node tools/smoke-relay.js https://autre-site.example/api/oryven
 *
 * Ecrit en Node plutot qu'en curl : les memes commandes tournent sous
 * PowerShell, cmd, bash et zsh sans se battre avec l'echappement des
 * guillemets, et la sortie est la meme partout.
 *
 * Ce que ce script NE fait pas : verifier qu'un vrai joueur peut jouer. Cela
 * demande un jeton Minecraft valide, qui ne s'obtient qu'en se connectant
 * depuis le launcher. Ici on verifie ce qui se verifie sans identite — que
 * les portes fermees sont bien fermees.
 */

const BASE = (process.argv[2] || require("../core/Relais").ORIGINE)
  .replace(/\/+$/, "");

let echecs = 0;
const resultats = [];

function note(ok, titre, detail) {
  resultats.push({ ok, titre, detail });
  if (!ok) echecs++;
}

async function appel(methode, chemin, corps, jeton) {
  const opts = { method: methode, headers: {} };
  if (corps !== undefined) {
    opts.headers["content-type"] = "application/json";
    opts.body = JSON.stringify(corps);
  }
  if (jeton) opts.headers["authorization"] = "Bearer " + jeton;

  const res = await fetch(BASE + chemin, opts);
  let body = null;
  try { body = await res.json(); } catch { /* reponse non JSON */ }
  return { status: res.status, body };
}

/** Verifie un code HTTP et, si demande, le champ `error` renvoye. */
async function attendre({ titre, methode = "POST", chemin, corps, jeton, status, erreur }) {
  let r;
  try {
    r = await appel(methode, chemin, corps, jeton);
  } catch (e) {
    return note(false, titre, "relais injoignable : " + e.message);
  }

  const codeOk = r.status === status;
  const erreurOk = erreur === undefined || (r.body && r.body.error === erreur);
  const vu = r.status + (r.body && r.body.error ? " " + r.body.error : "");

  note(codeOk && erreurOk, titre,
       codeOk && erreurOk ? vu : "attendu " + status + (erreur ? " " + erreur : "") + ", vu " + vu);
}

(async () => {
  console.log("\nRelais verifie : " + BASE + "\n");

  /* --- Joignabilite, avant toute conclusion ---

     Un pare-feu d'entreprise, un proxy sortant ou un simple defaut de reseau
     repondent eux-memes, souvent par un 403 ou un 502 uniforme. Sans ce
     controle, les douze verifications suivantes echouaient toutes et le
     script accusait le deploiement — alors que rien n'avait quitte la
     machine. Le relais, lui, repond TOUJOURS en JSON : une reponse qui n'en
     est pas ne vient pas de lui. */

  let sante;
  try {
    sante = await appel("GET", "/v1/health");
  } catch (e) {
    console.log("  Relais injoignable depuis cette machine : " + e.message);
    console.log("\n  Rien n'a pu etre verifie. Ce n'est pas un verdict sur le");
    console.log("  deploiement — verifie la connexion, un proxy sortant, ou l'adresse.\n");
    process.exit(2);
  }

  if (!sante.body || typeof sante.body.ok !== "boolean") {
    console.log("  Reponse HTTP " + sante.status + ", mais elle ne vient pas du relais :");
    console.log("  celui-ci repond toujours en JSON. Un proxy ou un pare-feu s'est");
    console.log("  interpose.");
    console.log("\n  Rien n'a pu etre verifie. Relance ce script depuis une machine");
    console.log("  qui joint " + new URL(BASE).hostname + " directement.\n");
    process.exit(2);
  }

  note(sante.status === 200, "le relais repond",
       sante.status === 200 ? "200" : "attendu 200, vu " + sante.status);

  /* --- Les routes a montant libre ont disparu ---
     Si l'une des deux repond autre chose que 404, c'est une ANCIENNE version
     du relais qui sert encore : le deploiement n'a pas pris. */

  await attendre({
    titre: "/wallet/credit retiree (frappe monetaire fermee)",
    chemin: "/wallet/credit", status: 404, erreur: "not_found",
    corps: {
      uuid: "11111111-1111-4111-8111-111111111111",
      amount: 999999, currency: "coins", type: "reward",
    },
  });

  await attendre({
    titre: "/wallet/debit retiree",
    chemin: "/wallet/debit", status: 404, erreur: "not_found",
    corps: {
      uuid: "11111111-1111-4111-8111-111111111111",
      amount: 10, currency: "coins", type: "purchase",
    },
  });

  /* --- Plus rien ne passe sur un UUID simplement declare --- */

  const USURPE = { uuid: "11111111-1111-4111-8111-111111111111", pseudo: "Victime" };

  for (const chemin of ["/wallet/get", "/wallet/claim-playtime", "/promo/redeem",
                        "/shop/buy", "/shop/owned", "/check-license",
                        "/friends/list", "/friends/request"]) {
    await attendre({
      titre: "sans jeton, " + chemin + " refuse",
      chemin, status: 401, erreur: "non_authentifie",
      corps: Object.assign({}, USURPE, { cosmetic_id: "crosshairs.nature", target_pseudo: "Bob" }),
    });
  }

  await attendre({
    titre: "un jeton invente est refuse par Mojang",
    chemin: "/wallet/get", status: 401, erreur: "non_authentifie",
    corps: {}, jeton: "jeton-qui-n-existe-pas",
  });

  /* --- La presence reste ouverte, par conception ---
     Le badge est decoratif et c'est le mod Java en jeu qui l'annonce ; il n'a
     pas le jeton du launcher sous la main. Rien d'autre ne doit reposer
     dessus. */

  await attendre({
    titre: "la presence reste ouverte (badge decoratif, voulu)",
    chemin: "/v1/check", status: 200,
    corps: { uuids: ["11111111-1111-4111-8111-111111111111"] },
  });

  /* --- Rendu --- */

  const large = Math.max(...resultats.map((r) => r.titre.length));
  for (const r of resultats) {
    console.log("  " + (r.ok ? "ok   " : "ECHEC") + "  "
                + r.titre.padEnd(large + 2) + r.detail);
  }

  if (echecs === 0) {
    console.log("\n  Le relais deploye est bien le nouveau, et il est ferme.\n");
  } else {
    console.log("\n  " + echecs + " verification(s) en echec.");
    console.log("  Un /wallet/credit qui repond autre chose que 404 signifie que");
    console.log("  une ancienne version du relais sert encore : renvoie site/plugins/oryven.\n");
  }
  process.exit(echecs === 0 ? 0 : 1);
})();
