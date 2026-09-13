/**
 * Cree le compte d'application dont le relais se servira comme identite.
 *
 * ------------------------------------------------------------------------
 * Pourquoi il en faut un
 * ------------------------------------------------------------------------
 *
 * Le relais doit lire LicenceJoueur, que la RLS reserve au role
 * administrateur. Il lui faut donc un compte, et un compte avec un mot de
 * passe — ce qu'un compte de plateforme Base44 n'a pas.
 *
 * La distinction a coute deux tentatives le 13/09/2026, parce que rien ne
 * la rend visible :
 *
 *   - le compte PROPRIETAIRE apparait bien dans « Utilisateurs », avec le
 *     role admin. Mais il s'authentifie par la session de la plateforme, et
 *     `/auth/login` rejette son mot de passe Base44 avec « Invalid email or
 *     password » — le meme message que pour une faute de frappe. On croit
 *     s'etre trompe de mot de passe alors qu'il n'y en a simplement aucun ;
 *   - un utilisateur d'APPLICATION, lui, est cree par `/auth/register` avec
 *     son propre mot de passe, et c'est lui que `/auth/login` connait.
 *
 * ------------------------------------------------------------------------
 * Usage
 * ------------------------------------------------------------------------
 *
 *   node tools/license-worker/creer-compte-relais.js relais@ton-domaine.fr
 *
 * Le mot de passe est demande a la frappe, sans etre affiche, et part
 * directement dans la requete : il n'est ni journalise, ni conserve, ni
 * passe en argument — un argument resterait dans l'historique du terminal.
 *
 * Ensuite, et ce n'est PAS automatique : passer ce compte en « admin » dans
 * l'onglet Utilisateurs de l'application. Sans ce role, il se connectera
 * parfaitement et ne verra rien — 200 et zero ligne, jamais une erreur.
 */

import https from "node:https";
import readline from "node:readline";

const BASE = (process.env.BASE44_BASE_URL || "").trim()
  || "https://cloud-node-manager-copy-3b315820.base44.app"
   + "/api/apps/6aa7019735d542123b315820";

function appel(chemin, corpsObj) {
  return new Promise((resolve) => {
    const u = new URL(BASE + chemin);
    const corps = JSON.stringify(corpsObj);
    const req = https.request({
      host: u.host, path: u.pathname, method: "POST",
      headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(corps) },
    }, (r) => {
      let d = "";
      r.setEncoding("utf8");
      r.on("data", (c) => (d += c));
      r.on("end", () => {
        let j = null;
        try { j = JSON.parse(d); } catch { /* non-JSON */ }
        resolve({ statut: r.statusCode, corps: j, brut: d });
      });
    });
    req.on("error", (e) => resolve({ statut: 0, erreur: e.message }));
    req.end(corps);
  });
}

/* Masquage via `rl._writeToOutput`, jamais par un ecouteur sur stdin : un
   ecouteur ajoute a la main consomme les octets que readline attend, et la
   question se resout aussitot sur une chaine vide. */
function demander(invite) {
  return new Promise((resolve) => {
    if (!process.stdin.isTTY) {
      let d = "";
      process.stdin.setEncoding("utf8");
      process.stdin.on("data", (c) => (d += c));
      process.stdin.on("end", () => resolve(d.trim()));
      return;
    }
    const rl = readline.createInterface({
      input: process.stdin, output: process.stdout, terminal: true,
    });
    let masquer = false;
    rl._writeToOutput = function (t) { if (!masquer) rl.output.write(t); };
    rl.question(invite, (rep) => {
      rl.close();
      process.stdout.write("\n");
      resolve(String(rep).trim());
    });
    masquer = true;
  });
}

(async () => {
  const email = (process.argv[2] || "").trim();
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    console.log("Usage : node tools/license-worker/creer-compte-relais.js adresse@exemple.fr");
    console.log("");
    console.log("Une adresse REELLE : Base44 la valide, et refuse les domaines");
    console.log("de test comme .invalid ou .example.");
    process.exit(2);
  }

  const motDePasse = await demander("Mot de passe a donner a ce compte (invisible) : ");
  if (motDePasse.length < 8) {
    console.log("Mot de passe trop court (8 caracteres au minimum).");
    process.exit(2);
  }

  console.log("");
  const r = await appel("/auth/register", {
    email,
    password: motDePasse,
    full_name: "Relais EverGreen",
  });

  if (r.statut === 200 || r.statut === 201) {
    console.log("Compte cree : " + email);
    console.log("");
    console.log("IL RESTE UNE CHOSE, et elle n'est pas automatique :");
    console.log("  1. ouvre l'application, onglet « Utilisateurs » ;");
    console.log("  2. passe ce compte en role « admin ».");
    console.log("");
    console.log("Sans ce role il se connectera tres bien et ne verra RIEN —");
    console.log("200 et zero ligne, jamais une erreur. C'est ce silence qui");
    console.log("rend la panne si difficile a lire.");
    console.log("");
    console.log("Ensuite, pose-le sur le relais :");
    console.log("  npx wrangler secret put BASE44_EMAIL      (" + email + ")");
    console.log("  npx wrangler secret put BASE44_PASSWORD");
    process.exit(0);
  }

  const message = (r.corps && (r.corps.message || r.corps.detail)) || r.brut || r.erreur;
  console.log("Creation refusee (HTTP " + r.statut + ") : " + String(message).slice(0, 200));
  if (/exist/i.test(String(message))) {
    console.log("");
    console.log("Ce compte existe deja. Si tu en connais le mot de passe,");
    console.log("teste-le avec tester-compte-base44.js plutot que d'en creer un autre.");
  }
  process.exit(1);
})();
