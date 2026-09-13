/**
 * Dit si un compte Base44 peut servir d'identite au relais — sans rien
 * deployer, et sans que le mot de passe soit affiche ou conserve.
 *
 * Pourquoi. Le relais se connecte a `/auth/login` pour obtenir un token que
 * la RLS reconnaisse comme administrateur. Quand ces identifiants sont
 * refuses, le seul symptome visible cote joueur est « licence en attente » —
 * indiscernable d'un joueur qui n'a effectivement pas de licence. Verifier
 * AVANT de poser les secrets evite ce detour.
 *
 * Trois issues, et elles n'appellent pas la meme reaction :
 *
 *   - connexion refusee : soit le mot de passe est faux, soit le compte n'en
 *     a pas. Un compte cree par connexion Google — c'est le cas du compte
 *     proprietaire d'une application Base44 — n'a pas de mot de passe
 *     applicatif, et aucune saisie ne marchera ;
 *   - connexion acceptee mais lectures vides : le compte existe et son mot
 *     de passe est bon, mais il n'a pas le role administrateur que la RLS
 *     exige. C'est un role a changer, pas un mot de passe ;
 *   - connexion acceptee et lectures peuplees : ce compte convient.
 *
 * Usage — le mot de passe vient de l'entree standard, jamais d'un argument
 * de ligne de commande, qui resterait dans l'historique du terminal :
 *
 *   node tools/license-worker/tester-compte-base44.js adresse@exemple.com
 *   (tape le mot de passe, Entree, puis Ctrl+Z sous Windows / Ctrl+D ailleurs)
 */

/* Modules ES : ce dossier porte "type": "module". */
import https from "node:https";
import readline from "node:readline";

/* L'application visee.
 *
 * Elle a change le 13/09/2026 : la premiere ne pouvait pas etre lue par le
 * relais (seul administrateur connecte par Google, donc sans mot de passe a
 * lui confier, et pas de second administrateur possible). Une adresse figee
 * dans le code aurait fait tester la mauvaise base sans le dire — le genre
 * d'erreur qui coute une heure. Elle se passe donc en argument, avec
 * l'ancienne pour seul defaut commode.
 *
 *   BASE44_BASE_URL=https://…/api/apps/<id>  node ce-fichier.js <email>
 */
const BASE = (process.env.BASE44_BASE_URL || "").trim()
  || "https://preview--splendid-cloud-node-core.base44.app"
   + "/api/apps/6a8c0e2378a8b69db89af254";

const ENTITES = ["LicenceJoueur", "JournalConnexion", "DemandeAcces", "PlayerWallet"];

function appel(chemin, options = {}) {
  return new Promise((resolve) => {
    const u = new URL(BASE + chemin);
    const corps = options.body ? JSON.stringify(options.body) : null;
    const entetes = Object.assign({}, options.headers || {});
    if (corps) {
      entetes["Content-Type"] = "application/json";
      entetes["Content-Length"] = Buffer.byteLength(corps);
    }
    const req = https.request(
      { host: u.host, path: u.pathname, method: options.method || "GET", headers: entetes },
      (r) => {
        let d = "";
        r.setEncoding("utf8");
        r.on("data", (c) => (d += c));
        r.on("end", () => {
          let j = null;
          try { j = JSON.parse(d); } catch { /* corps non-JSON */ }
          resolve({ statut: r.statusCode, corps: j, brut: d });
        });
      }
    );
    req.on("error", (e) => resolve({ statut: 0, erreur: e.message }));
    if (corps) req.write(corps);
    req.end();
  });
}

function demanderMotDePasse() {
  if (!process.stdin.isTTY) {
    /* Entree redirigee : on lit simplement ce qui vient. */
    return new Promise((resolve) => {
      let d = "";
      process.stdin.setEncoding("utf8");
      process.stdin.on("data", (c) => (d += c));
      process.stdin.on("end", () => resolve(d.trim()));
    });
  }
  /* Terminal : on masque la frappe. Un mot de passe visible finit en
     capture d'ecran, et une capture finit par etre partagee.

     Le masquage passe par `rl._writeToOutput`, PAS par un ecouteur sur
     `process.stdin` : un ecouteur ajoute a la main consomme les octets que
     readline attend, si bien que la question se resout aussitot sur une
     chaine vide. C'est ce qui est arrive a la premiere version — « Aucun
     mot de passe lu » alors que rien n'avait encore ete tape. */
  return new Promise((resolve) => {
    const rl = readline.createInterface({
      input: process.stdin, output: process.stdout, terminal: true,
    });

    let masquer = false;
    rl._writeToOutput = function (texte) {
      if (!masquer) rl.output.write(texte);
    };

    rl.question("Mot de passe (la frappe reste invisible) : ", (rep) => {
      rl.close();
      process.stdout.write("\n");
      resolve(String(rep).trim());
    });

    /* Apres la question : sinon l'invite elle-meme serait masquee. */
    masquer = true;
  });
}

(async () => {
  const email = (process.argv[2] || "").trim();
  if (!email) {
    console.log("Usage : node tools/license-worker/tester-compte-base44.js adresse@exemple.com");
    process.exit(2);
  }

  const motDePasse = await demanderMotDePasse();
  if (!motDePasse) { console.log("Aucun mot de passe lu."); process.exit(2); }

  console.log("");
  const co = await appel("/auth/login", { method: "POST", body: { email, password: motDePasse } });

  if (co.statut !== 200) {
    const message = (co.corps && (co.corps.message || co.corps.detail)) || co.brut || co.erreur;
    console.log("Connexion REFUSEE (HTTP " + co.statut + ") : " + String(message).slice(0, 120));
    console.log("");
    console.log("Deux causes possibles, indiscernables de l'exterieur :");
    console.log("  - le mot de passe n'est pas le bon ;");
    console.log("  - ce compte n'a pas de mot de passe applicatif. C'est le cas");
    console.log("    d'un compte cree par connexion Google — dont le compte");
    console.log("    proprietaire de l'application. Aucune saisie ne marchera :");
    console.log("    il faut un compte dedie, cree avec un mot de passe.");
    process.exit(1);
  }

  const token = co.corps && (co.corps.access_token || co.corps.token);
  if (!token) {
    console.log("Connexion acceptee, mais aucun token dans la reponse.");
    console.log("Champs rendus : " + Object.keys(co.corps || {}).join(", "));
    process.exit(1);
  }

  console.log("Connexion acceptee. Ce que ce compte VOIT :");
  console.log("");

  let lisibles = 0;
  for (const entite of ENTITES) {
    const r = await appel("/entities/" + entite, { headers: { Authorization: "Bearer " + token } });
    let verdict;
    if (r.statut !== 200) verdict = "HTTP " + r.statut;
    else if (!Array.isArray(r.corps)) verdict = "200, reponse inattendue";
    else if (r.corps.length === 0) verdict = "200, mais 0 ligne";
    else { verdict = "200, " + r.corps.length + " ligne(s)"; lisibles++; }
    console.log("  " + entite.padEnd(18) + verdict);
  }

  console.log("");
  if (lisibles === ENTITES.length) {
    console.log("Ce compte convient. Pose-le sur le relais :");
    console.log("  npx wrangler secret put BASE44_EMAIL");
    console.log("  npx wrangler secret put BASE44_PASSWORD");
  } else {
    console.log("Le mot de passe est bon, mais ce compte ne voit pas tout.");
    console.log("Un 200 avec zero ligne n'est pas une table vide : c'est la RLS");
    console.log("qui filtre un compte sans le role administrateur. Change son");
    console.log("role dans Utilisateurs — le mot de passe, lui, n'est pas en cause.");
  }
})();
