#!/usr/bin/env node
"use strict";

/**
 * Dit si une cle Base44 permet au relais de faire son travail — SANS jamais
 * l'afficher.
 *
 * Pourquoi cet outil existe. Le 13/09/2026, le relais rendait « en attente »
 * a un joueur dont la licence etait pourtant active : Base44 repondait 200
 * avec un tableau VIDE, la RLS de LicenceJoueur exigeant le role
 * administrateur en lecture. Une cle insuffisante ne se signale donc pas par
 * une erreur — elle rend simplement le monde vide, ce qui est indiscernable
 * d'une table sans donnees.
 *
 * Deux « cles API » coexistent dans ce projet, et les confondre coute une
 * soiree :
 *
 *   - les cles de l'application EverGreen (prefixe `lk_`), generees dans
 *     l'ecran « Cles API » du tableau de bord, avec des perimetres du genre
 *     get_profile ou add_friend. Ce sont celles que le launcher et le plugin
 *     presentent A l'application ;
 *   - la cle de PLATEFORME Base44, celle que le relais met dans l'en-tete
 *     `api_key` pour lire /api/apps/<id>/entities/... C'est d'elle qu'il
 *     s'agit ici. Une cle `lk_` posee a sa place authentifie en « anonyme »,
 *     et la RLS la filtre en silence.
 *
 * Usage — la cle vient de l'entree standard, jamais d'un argument : un
 * argument de ligne de commande reste dans l'historique du terminal.
 *
 *   node tools/license-worker/tester-cle-base44.js
 *   (colle la cle, puis Entree, puis Ctrl+Z sous Windows / Ctrl+D ailleurs)
 *
 * ou, sans qu'elle touche l'ecran :
 *
 *   type cle.txt | node tools/license-worker/tester-cle-base44.js
 */

/* Modules ES : ce dossier porte "type": "module" — c'est ainsi que wrangler
   empaquete le Worker. Un `require` y echoue des le chargement. */
import https from "node:https";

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

/* Les entites dont le relais a besoin, et ce qu'il en fait. Les lire toutes
   evite un diagnostic partiel : une cle peut tres bien voir l'une et pas
   l'autre. */
const ENTITES = [
  ["LicenceJoueur", "qui a le droit de jouer"],
  ["JournalConnexion", "trace des tentatives"],
  ["DemandeAcces", "registre des comptes, bannissements"],
  ["PlayerWallet", "portefeuille serveur"],
];

function lireEntree() {
  return new Promise((resolve) => {
    let d = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (c) => (d += c));
    process.stdin.on("end", () => resolve(d.trim()));
  });
}

function interroger(cle, entite) {
  return new Promise((resolve) => {
    const u = new URL(BASE + "/entities/" + entite);
    const req = https.request(
      { host: u.host, path: u.pathname, method: "GET", headers: { api_key: cle } },
      (r) => {
        let d = "";
        r.setEncoding("utf8");
        r.on("data", (c) => (d += c));
        r.on("end", () => {
          let lignes = null;
          try {
            const j = JSON.parse(d);
            if (Array.isArray(j)) lignes = j.length;
          } catch { /* corps illisible : lignes reste null */ }
          resolve({ statut: r.statusCode, lignes });
        });
      }
    );
    req.on("error", (e) => resolve({ statut: 0, erreur: e.message }));
    req.end();
  });
}

(async () => {
  const cle = await lireEntree();
  if (!cle) {
    console.log("Aucune cle lue sur l'entree standard.");
    process.exit(2);
  }

  /* La SEULE chose qu'on dit de la cle elle-meme : si elle porte le prefixe
     des cles applicatives, c'est deja le diagnostic. */
  if (cle.startsWith("lk_")) {
    console.log("Cette cle commence par « lk_ » : c'est une cle de");
    console.log("l'APPLICATION EverGreen, pas une cle de plateforme Base44.");
    console.log("Le relais en a besoin d'une autre — voir l'en-tete de ce fichier.");
    console.log("");
  }

  let bonnes = 0;
  for (const [entite, role] of ENTITES) {
    const r = await interroger(cle, entite);
    let verdict;
    if (r.statut === 0) verdict = "reseau : " + r.erreur;
    else if (r.statut === 401 || r.statut === 403) verdict = "REFUSEE (" + r.statut + ")";
    else if (r.statut !== 200) verdict = "HTTP " + r.statut;
    else if (r.lignes === null) verdict = "200 mais reponse inattendue";
    else if (r.lignes === 0) verdict = "200, mais 0 ligne visible";
    else { verdict = "200, " + r.lignes + " ligne(s) — LISIBLE"; bonnes++; }

    console.log("  " + entite.padEnd(18) + verdict.padEnd(34) + "(" + role + ")");
  }

  console.log("");
  if (bonnes === ENTITES.length) {
    console.log("Cette cle convient. Pose-la sans l'afficher :");
    console.log("  npx wrangler secret put BASE44_API_KEY");
  } else if (bonnes > 0) {
    console.log("Cle partiellement suffisante : " + bonnes + " entite(s) sur "
      + ENTITES.length + ". Le relais tomberait en panne sur les autres.");
  } else {
    console.log("Cette cle ne voit RIEN. Un 200 avec zero ligne n'est pas une");
    console.log("table vide : c'est la RLS qui filtre un appelant sans le role");
    console.log("administrateur. Il faut une cle de plateforme Base44.");
  }
})();
