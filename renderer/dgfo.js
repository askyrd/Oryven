"use strict";

/* DGFO : la page du launcher (Direction Generale des Fonds Oryven).
 *
 * Elle ne fait que montrer ce que le relais rend, et envoyer des demandes. Les
 * boutons suivent les permissions pour ne pas proposer l'impossible, mais
 * c'est le serveur qui autorise (Noyau/Dgfo.php).
 *
 * Charge apres app.js, dont il utilise $, el, eg, fmtCoins, fmtDate, bankCle
 * et notify. Tout le texte passe par textContent : motifs, pseudos et noms
 * d'actifs viennent des joueurs. */

const DG_TYPES = {
  ...LIBELLES_OPERATION,
  interets: "Intérêts", temps_de_jeu: "Temps de jeu",
  transfert_envoye: "Virement envoyé", transfert_recu: "Virement reçu", epargne_depot: "Dépôt en épargne", cosmetique_envoye: "Cosmétique envoyé", cosmetique_recu: "Cosmétique reçu",
  dgfo_retrait: "Retrait DGFO", invest_don: "Action offerte", retrait: "Retrait DGFO", gel: "Gel du compte", degel: "Dégel du compte",
  cosmetique: "Cosmétique retiré", permissions: "Permissions DGFO modifiées", actif_cree: "Création d'un actif",
  achat: "Achat", cadeau: "Cadeau", admin: "Administration", purchase: "Achat", reward: "Gain", transfer: "Virement", invest: "Invest",
  invest_commission: "Commission (Invest)",
};
const DG_NATURES = {
  joueur: "Joueur", compte: "Compte bancaire", carte: "Carte bancaire", operation_dgfo: "Opération DGFO", transaction: "Transaction",
  cosmetique: "Cosmétique", achat: "Achat", investissement: "Investissement", actif: "Actif",
};
const DG_STATUTS = { executee: "Exécutée", possede: "Possédé", retire: "Retiré", execute: "Exécuté", partiel: "Exécuté en partie" };
const DG_FILTRES = [
  ["tout", "Tout"], ["banque", "Banque"], ["achats", "Achats"], ["virements", "Virements"], ["cosmetiques", "Cosmétiques"],
  ["investissements", "Investissements"], ["abonnements", "Abonnements"], ["dgfo", "Actions DGFO"],
];
const DG_ONGLETS_FICHE = [
  ["resume", "Résumé", "DGFO_VIEW"], ["historique", "Chronologie", "DGFO_VIEW"], ["achats", "Achats", "DGFO_TRANSACTIONS"],
  ["virements", "Virements", "DGFO_TRANSACTIONS"], ["abonnements", "Abonnements", "DGFO_TRANSACTIONS"],
  ["cosmetiques", "Cosmétiques", "DGFO_COSMETICS"], ["investissements", "Investissements", "DGFO_VIEW"],
];

const dg = { perms: [], etat: null, fiche: null, resultat: null, onglet: "vue", sous: "resume", filtre: "tout", jeton: 0, decalage: 0 };
const dgPeut = (p) => dg.perms.includes(p);

/** « gold 3m » devient « Oryven Gold, 3 mois ». */
const DG_OFFRES = { gold: "Oryven Gold", black: "Oryven Black", trader: "Trader", extra: "Extra+", business: "BusinessMan", plus: "Oryven+" };
function dgOffre(t) {
  const m = /^([a-z]+)(?: (\d+)m)?$/.exec(t || "");
  return m && DG_OFFRES[m[1]] ? DG_OFFRES[m[1]] + (m[2] ? ", " + m[2] + " mois" : "") : t;
}

/* -- Briques ------------------------------------------------------------- */

const dgOc = (n) => (n === null || n === undefined ? "Inconnu" : fmtCoins(n) + " OC");
const dgSigne = (n) => (n > 0 ? "+" : "") + fmtCoins(n) + " OC";

function dgDans(fin) {
  const min = Math.max(0, Math.ceil((fin - Date.now() - dg.decalage) / 60000));
  const h = Math.floor(min / 60);
  return (h ? h + " h " : "") + (min % 60) + " min";
}

/** Un UUID, copiable d'un clic. */
function dgUuid(u, court) {
  if (!u) return el("span", "dg-discret", "Aucun");
  const b = el("button", "dg-uuid", court ? u.slice(0, 8) + "…" : u);
  b.type = "button";
  b.title = u + " (cliquer pour copier)";
  b.addEventListener("click", async (e) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(u);
      notify("UUID copié", u, "good");
    } catch { notify("Copie impossible", u, "bad"); }
  });
  return b;
}

const dgBadge = (texte, sens) => el("span", "dg-badge" + (sens ? " " + sens : ""), texte);

function dgCarte(titre, ...corps) {
  const c = el("section", "inv-carte dg-carte");
  if (titre) c.append(el("h3", "dg-titre", titre));
  c.append(...corps);
  return c;
}

/** Des paires libelle / valeur. La valeur est un texte ou un element. */
function dgFaits(lignes) {
  const d = el("dl", "dg-faits");
  for (const [k, v] of lignes) {
    const dd = el("dd");
    dd.append(v instanceof Node ? v : document.createTextNode(String(v)));
    d.append(el("dt", null, k), dd);
  }
  return d;
}

function dgTuiles(liste) {
  const g = el("div", "dg-tuiles");
  for (const [nom, valeur, note] of liste) {
    const t = el("div", "dg-tuile");
    t.append(el("span", "inv-label", nom), el("strong", "dg-valeur", valeur));
    if (note) t.append(el("span", "hint", note));
    g.append(t);
  }
  return g;
}

function dgJauge(valeur, max) {
  const j = el("div", "dg-jauge");
  j.setAttribute("role", "progressbar");
  j.setAttribute("aria-valuemin", "0");
  j.setAttribute("aria-valuemax", String(max));
  j.setAttribute("aria-valuenow", String(valeur));
  const s = el("span");
  s.style.width = Math.max(0, Math.min(100, max > 0 ? (valeur / max) * 100 : 0)) + "%";
  j.append(s);
  return j;
}

/** colonnes : [titre, ligne => texte ou element, "num" pour aligner a droite] */
function dgTable(colonnes, lignes, vide) {
  if (!lignes || !lignes.length) return el("p", "dg-vide", vide || "Aucune opération.");
  const boite = el("div", "dg-table");
  const t = el("table");
  const tete = el("tr");
  for (const [nom, , cl] of colonnes) tete.append(el("th", cl || null, nom));
  const thead = el("thead");
  thead.append(tete);
  const corps = el("tbody");
  for (const l of lignes) {
    const tr = el("tr");
    for (const [, f, cl] of colonnes) {
      const v = f(l);
      const td = el("td", cl || null);
      td.append(v instanceof Node ? v : document.createTextNode(v === null || v === undefined || v === "" ? "" : String(v)));
      tr.append(td);
    }
    corps.append(tr);
  }
  t.append(thead, corps);
  boite.append(t);
  return boite;
}

/** Precedent / suivant, quand le relais annonce une suite. */
function dgPages(page, suite, aller) {
  if (!page && !suite) return document.createDocumentFragment();
  const p = el("div", "dg-pages");
  const avant = el("button", "btn ghost tight", "Plus récent");
  const apres = el("button", "btn ghost tight", "Plus ancien");
  avant.disabled = !page;
  apres.disabled = !suite;
  avant.addEventListener("click", () => aller(page - 1));
  apres.addEventListener("click", () => aller(page + 1));
  p.append(avant, el("span", "hint", "Page " + (page + 1)), apres);
  return p;
}

/** Un lien vers la fiche d'un autre joueur. */
function dgJoueur(uuid, pseudo) {
  if (!uuid) return el("span", "dg-discret", pseudo || "");
  const b = el("button", "dg-lien", pseudo || "Joueur effacé");
  b.type = "button";
  b.addEventListener("click", () => dgOuvrirFiche(uuid));
  return b;
}

function dgMessage(texte) {
  const m = $("dgMsg");
  m.textContent = texte || "";
  m.hidden = !texte;
}

/* -- Echanges avec le relais --------------------------------------------- */

async function dgAppel(op, donnees) {
  try {
    const r = await eg.dgfoOp(op, donnees || {});
    /* Permission retiree pendant l'usage : la section se ferme d'elle-meme. */
    if (r && r.error === "permission_refusee" && op === "etat") majAccesDgfo(false);
    return r || { ok: false, message: "Réponse vide du serveur." };
  } catch (e) {
    return { ok: false, message: "Demande impossible : " + (e && e.message ? e.message : "erreur") };
  }
}

/** Remplit `cible` avec le resultat d'un appel, sauf si on a change de page entre-temps. */
async function dgCharger(cible, op, donnees, peindre) {
  const jeton = ++dg.jeton;
  cible.replaceChildren(el("p", "dg-vide", "Chargement…"));
  const r = await dgAppel(op, donnees);
  if (jeton !== dg.jeton) return;
  if (!r.ok) { cible.replaceChildren(el("p", "dg-vide", r.message)); return; }
  cible.replaceChildren(...[].concat(peindre(r)));
}

/* -- Page ---------------------------------------------------------------- */

async function renderDgfo() {
  const r = await dgAppel("etat");
  if (!r.ok) { dgMessage(r.message); $("dgCorps").hidden = true; return; }
  dgMessage("");
  dg.etat = r;
  dg.perms = r.permissions || [];
  dg.decalage = r.limites ? r.limites.maintenant - Date.now() : 0;
  $("dgCorps").hidden = false;
  $("dgForme").hidden = !dgPeut("DGFO_VIEW");
  dgPeindre();
}

function dgAller(onglet) {
  dg.onglet = onglet;
  dgPeindre();
}

function dgPeindre() {
  if (dg.onglet === "fiche" && !dg.fiche) dg.onglet = "vue";
  if (dg.onglet === "compte" && !dgPeut("DGFO_VIEW")) dg.onglet = "vue";
  document.querySelectorAll("#dgfo [data-dg-tab]").forEach((b) => {
    const t = b.dataset.dgTab;
    b.hidden = (t === "fiche" && !dg.fiche) || (t === "compte" && !dgPeut("DGFO_VIEW"));
    if (t === "fiche" && dg.fiche) b.textContent = "Fiche de " + (dg.fiche.joueur.pseudo || "joueur");
    b.classList.toggle("on", t === dg.onglet);
    b.setAttribute("aria-selected", String(t === dg.onglet));
  });
  const zone = $("dgZone");
  if (dg.onglet === "vue") { dg.jeton++; zone.replaceChildren(...dgVue()); }
  else if (dg.onglet === "compte") dgCompte(zone, 0);
  else if (dg.onglet === "journal") dgJournal(zone, 0);
  else dgFiche(zone);
}

/* -- Vue d'ensemble ------------------------------------------------------ */

function dgCarteCompte(c) {
  const carte = el("section", "inv-carte dg-carte dg-central");
  const ligne = el("div", "dg-central-ligne");
  ligne.append(el("strong", "inv-gros", fmtCoins(c.solde)), el("span", "dg-discret", "/ " + fmtCoins(c.plafond) + " Ory Coins"));
  carte.append(el("span", "inv-label", "Compte DGFO"), ligne, dgJauge(c.solde, c.plafond),
    el("p", "hint", "Disponible : " + fmtCoins(c.disponible) + " Ory Coins"),
    dgTuiles([
      ["Total reçu des joueurs", dgOc(c.total_recu)],
      ["Retraits effectués", fmtCoins(c.retraits)],
      ["Aujourd'hui", dgOc(c.jour.total), c.jour.nombre + " retrait" + (c.jour.nombre > 1 ? "s" : "")],
      ["72 dernières heures", dgOc(c.h72.total), c.h72.nombre + " retrait" + (c.h72.nombre > 1 ? "s" : "")],
    ]));
  return carte;
}

function dgCarteLimite(titre, l, unite) {
  return dgCarte(titre,
    el("strong", "dg-valeur", fmtCoins(l.utilise) + " / " + fmtCoins(l.max) + unite + " utilisés"),
    dgJauge(l.utilise, l.max),
    el("p", "hint", fmtCoins(l.reste) + unite + " disponibles"),
    el("p", "hint", l.prochaine ? "Prochaine réinitialisation : dans " + dgDans(l.prochaine) : "Aucune opération en cours de décompte"));
}

const DG_COLS_RETRAITS = [
  ["Date", (o) => fmtDate(o.quand)],
  ["Joueur", (o) => dgJoueur(o.joueur_uuid, o.joueur)],
  ["Agent", (o) => o.agent],
  ["Montant", (o) => dgOc(o.montant), "num"],
  ["Solde DGFO", (o) => fmtCoins(o.dgfo_avant) + " → " + fmtCoins(o.dgfo_apres), "num"],
  ["Raison", (o) => o.motif],
  ["UUID", (o) => dgUuid(o.uid, true)],
];

function dgVue() {
  const e = dg.etat;
  const blocs = [];
  if (e.compte) blocs.push(dgCarteCompte(e.compte));
  const lim = el("div", "dg-deux");
  if (dgPeut("DGFO_WITHDRAW")) lim.append(dgCarteLimite("Ma limite de retrait", e.limites.retrait, " OC"));
  if (dgPeut("DGFO_COSMETICS")) lim.append(dgCarteLimite("Mes retraits de cosmétiques", e.limites.cosmetiques, ""));
  if (lim.children.length) blocs.push(lim);
  if (e.dernieres) blocs.push(dgCarte("Dernières opérations", dgTable(DG_COLS_RETRAITS, e.dernieres, "Aucun retrait pour l'instant.")));
  return blocs;
}

function dgCompte(zone, page) {
  dgCharger(zone, "compte", { page }, (r) => [
    dgCarteCompte(r.compte),
    dgCarte("Historique du compte DGFO", dgTable(DG_COLS_RETRAITS, r.operations, "Aucun retrait pour l'instant."),
      dgPages(page, r.suite, (p) => dgCompte(zone, p))),
  ]);
}

function dgJournal(zone, page) {
  dgCharger(zone, "journal", { page }, (r) => dgCarte(r.tous ? "Journal d'audit de tous les agents" : "Mes actions",
    el("p", "hint", "Conservé par le serveur. Personne ne peut le modifier ni l'effacer depuis le launcher."),
    dgTable([
      ["Date", (o) => fmtDate(o.quand)],
      ["Agent", (o) => o.agent],
      ["Action", (o) => dgBadge(DG_TYPES[o.type] || o.type)],
      ["Joueur", (o) => dgJoueur(o.joueur_uuid, o.joueur)],
      ["Montant", (o) => (o.montant ? dgOc(o.montant) : ""), "num"],
      ["Détail", (o) => o.detail],
      ["Raison", (o) => o.motif],
      ["UUID", (o) => dgUuid(o.uid, true)],
    ], r.operations, "Aucune action enregistrée."),
    dgPages(page, r.suite, (p) => dgJournal(zone, p))));
}

/* -- Recherche ----------------------------------------------------------- */

async function dgChercher(q) {
  dgMessage("");
  $("dgPropositions").replaceChildren();
  const r = await dgAppel("recherche", { q });
  if (!r.ok) { dgMessage(r.message); return; }
  if (r.resultat) {
    const res = r.resultat;
    if (res.joueur.uuid) await dgOuvrirFiche(res.joueur.uuid, ["joueur", "compte", "carte"].includes(res.nature) ? null : res);
    else { dg.resultat = null; $("dgPropositions").replaceChildren(dgCarteResultat(res)); }
    return;
  }
  const zone = $("dgPropositions");
  zone.append(el("span", "hint", "Plusieurs joueurs correspondent :"));
  for (const j of r.joueurs) zone.append(dgJoueur(j.uuid, j.pseudo));
}

/** Ce que designe l'UUID cherche. */
function dgCarteResultat(r) {
  const faits = [["UUID", dgUuid(r.uid)]];
  if (r.operation) faits.push(["Opération", DG_TYPES[r.operation] || r.operation]);
  if (r.montant !== null) faits.push(["Montant", dgOc(r.montant)]);
  if (r.quand) faits.push(["Date", fmtDate(r.quand)]);
  if (r.produit) faits.push(["Produit", r.produit]);
  if (r.de || r.vers) faits.push(["De, vers", (r.de || "Inconnu") + " → " + (r.vers || "Inconnu")]);
  if (r.compte) faits.push(["Compte", dgUuid(r.compte)]);
  if (r.transaction && r.transaction !== r.uid) faits.push(["Transaction", dgUuid(r.transaction)]);
  if (r.statut) faits.push(["Statut", DG_STATUTS[r.statut] || r.statut]);
  if (r.agent) faits.push(["Agent", r.agent]);
  if (r.motif) faits.push(["Raison", r.motif]);
  return dgCarte("Résultat : " + (DG_NATURES[r.nature] || r.nature), dgFaits(faits));
}

async function dgOuvrirFiche(uuid, resultat) {
  const r = await dgAppel("joueur", { joueur: uuid });
  if (!r.ok) { dgMessage(r.message); return; }
  dgMessage("");
  $("dgPropositions").replaceChildren();
  if (!dg.fiche || dg.fiche.joueur.uuid !== r.joueur.uuid) { dg.sous = "resume"; dg.filtre = "tout"; }
  dg.fiche = r;
  dg.resultat = resultat || null;
  dgAller("fiche");
}

/* -- Fiche joueur -------------------------------------------------------- */

function dgFiche(zone) {
  const f = dg.fiche;
  const j = f.joueur;
  const c = f.compte;
  const tete = el("section", "inv-carte dg-tete");
  const nom = el("div", "dg-tete-nom");
  nom.append(el("h2", null, j.pseudo || "Joueur"));
  if (j.banni) nom.append(dgBadge("Banni du launcher", "alerte"));
  if (c && c.gele) nom.append(dgBadge("Compte gelé", "alerte"));
  else if (c) nom.append(dgBadge("Compte actif", "ok"));
  if (j.en_ligne) nom.append(dgBadge("En ligne"));
  if (c) nom.append(dgBadge(c.tier_nom));
  const actions = el("div", "dg-actions");
  const bouton = (texte, f2) => {
    const b = el("button", "btn ghost tight", texte);
    b.addEventListener("click", f2);
    actions.append(b);
  };
  if (dgPeut("DGFO_WITHDRAW") && f.courant > 0) bouton("Retirer des Ory Coins", dgDemanderRetrait);
  if (dgPeut("DGFO_FREEZE") && c) bouton(c.gele ? "Dégeler le compte" : "Geler le compte", () => dgDemanderGel(!c.gele));
  bouton("Actualiser", () => dgOuvrirFiche(j.uuid, dg.resultat));
  tete.append(nom, actions);

  const blocs = [];
  if (dg.resultat) blocs.push(dgCarteResultat(dg.resultat));
  blocs.push(tete);
  if (c && c.gele) {
    const g = el("div", "dg-gel");
    g.append(el("strong", null, "COMPTE GELÉ"), el("span", null, "Raison : " + (c.gel_motif || "non indiquée")
      + (c.gel_le ? " (depuis le " + fmtDate(c.gel_le) + ")" : "")));
    blocs.push(g);
  }
  const barre = el("div", "inv-onglets");
  barre.setAttribute("role", "tablist");
  const corps = el("div", "dg-sous");
  const visibles = DG_ONGLETS_FICHE.filter(([, , p]) => dgPeut(p));
  if (!visibles.some(([id]) => id === dg.sous)) dg.sous = visibles.length ? visibles[0][0] : "";
  const choisir = (id) => {
    dg.sous = id;
    for (const b of barre.children) {
      b.classList.toggle("on", b.dataset.sous === id);
      b.setAttribute("aria-selected", String(b.dataset.sous === id));
    }
    DG_SOUS[id](corps, j.uuid, 0);
  };
  for (const [id, titre] of visibles) {
    const b = el("button", "inv-onglet", titre);
    b.dataset.sous = id;
    b.setAttribute("role", "tab");
    b.addEventListener("click", () => choisir(id));
    barre.append(b);
  }
  blocs.push(barre, corps);
  zone.replaceChildren(...blocs);
  if (dg.sous) choisir(dg.sous);
}

function dgResume(corps) {
  dg.jeton++;
  const { joueur: j, compte: c, bilan: b, nombres: n } = dg.fiche;
  /* Repartition de la fortune : une barre, trois parts. */
  const parts = el("div", "dg-parts");
  const legende = el("div", "dg-legende");
  for (const [nom, v, cl] of [["Compte courant", b.courant, "dg-part-a"], ["Épargne", b.epargne, "dg-part-b"], ["Investissements", b.investissements, "dg-part-c"]]) {
    const s = el("span", "dg-part " + cl);
    s.style.flexGrow = String(v);
    if (v > 0) parts.append(s);
    const l = el("span", "dg-leg");
    l.append(el("i", cl), el("span", null, nom), el("strong", null, dgOc(v)));
    legende.append(l);
  }
  const deux = el("div", "dg-deux");
  deux.append(
    dgCarte("Joueur", dgFaits([
      ["UUID Minecraft", dgUuid(j.uuid)], ["UUID Oryven", dgUuid(j.uid)],
      ["Créé le", j.cree_le ? fmtDate(j.cree_le) : "Inconnu"], ["Dernière connexion", j.vu_le ? fmtDate(j.vu_le) : "Inconnue"],
      ["Transactions", fmtCoins(n.transactions)], ["Achats", fmtCoins(n.achats)],
    ])),
    dgCarte("Compte bancaire", c ? dgFaits([
      ["UUID du compte", dgUuid(c.uid)], ["UUID de la carte", dgUuid(c.carte_uid)],
      ["Numéro de carte", c.carte.replace(/(\d{4})(?=\d)/g, "$1 ")], ["Abonnement", c.tier_nom],
      ["Plafond du compte", dgOc(c.plafond)], ["Statut", c.gele ? "Gelé" : "Actif"],
      ["Ouvert le", fmtDate(c.ouvert_le)], ["Dernière activité", c.activite ? fmtDate(c.activite) : "Aucune"],
    ]) : el("p", "dg-vide", "Ce joueur n'a pas encore ouvert de compte bancaire.")));
  corps.replaceChildren(
    dgCarte("Bilan financier", el("span", "inv-label", "Valeur totale"), el("strong", "inv-gros", dgOc(b.valeur_totale)), parts, legende,
      dgTuiles([
        ["Total gagné", dgOc(b.gagne), "Temps de jeu, codes, intérêts, gains d'Invest"],
        ["Total perdu", dgOc(b.perdu), "Pertes d'Invest et retraits administratifs"],
        ["Total envoyé", dgOc(b.envoye), "Virements"],
        ["Total reçu", dgOc(b.recu), "Virements"],
        ["Achats", dgOc(b.achats), b.rembourse ? dgOc(b.rembourse) + " remboursés" : ""],
        ["Résultat latent", dgSigne(b.latent), dgOc(b.investi) + " investis"],
      ])), deux);
}

function dgHistorique(corps, joueur, page) {
  const filtres = el("div", "inv-filtres");
  const zone = el("div", "dg-sous");
  const charger = (p) => dgCharger(zone, "historique", { joueur, filtre: dg.filtre, page: p }, (r) => dgCarte("", dgTable([
    ["Date", (l) => fmtDate(l.quand)],
    ["Opération", (l) => dgBadge(DG_TYPES[l.type] || l.type)],
    ["Détail", (l) => [l.quantite ? l.quantite + " action" + (l.quantite > 1 ? "s" : "") : "", dgOffre(l.detail),
      l.de && l.type.endsWith("recu") ? "de " + l.de : "", l.vers && l.type.endsWith("envoye") ? "à " + l.vers : "",
      l.agent ? "par " + l.agent : "", l.motif].filter(Boolean).join(", ")],
    ["Montant", (l) => (l.montant ? dgSigne(l.montant) : ""), "num"],
    ["Solde", (l) => (l.apres !== null && l.montant ? fmtCoins(l.apres) : ""), "num"],
    ["UUID", (l) => dgUuid(l.uid, true)],
  ], r.lignes), dgPages(p, r.suite, charger)));
  for (const [id, nom] of DG_FILTRES) {
    const b = el("button", "inv-filtre" + (id === dg.filtre ? " on" : ""), nom);
    b.addEventListener("click", () => {
      dg.filtre = id;
      for (const x of filtres.children) x.classList.toggle("on", x === b);
      charger(0);
    });
    filtres.append(b);
  }
  corps.replaceChildren(filtres, zone);
  charger(page);
}

function dgAchats(corps, joueur, page) {
  dgCharger(corps, "achats", { joueur, page }, (r) => dgCarte("Achats", dgTable([
    ["Date", (a) => fmtDate(a.quand)], ["Produit", (a) => a.produit], ["Catégorie", (a) => a.categorie],
    ["Montant", (a) => dgOc(a.montant), "num"], ["Moyen", (a) => a.moyen], ["Statut", () => dgBadge("Payé", "ok")],
    ["Achat", (a) => dgUuid(a.uid, true)], ["Transaction", (a) => dgUuid(a.transaction, true)], ["Compte", (a) => dgUuid(a.compte, true)],
  ], r.achats, "Aucun achat."), dgPages(page, r.suite, (p) => dgAchats(corps, joueur, p))));
}

const DG_STATUTS_AB = {
  Paye: ["Payé", "ok"], Renouvele: ["Renouvelé", "ok"], Expire: ["Expiré", ""], Annule: ["Annulé", ""],
  Rembourse: ["Remboursé", ""], "Paiement echoue": ["Paiement échoué", "alerte"],
};

function dgAbonnements(corps, joueur) {
  dgCharger(corps, "abonnements", { joueur }, (r) => [
    dgCarte("En cours", dgTable([
      ["Nom", (a) => a.nom], ["Niveau", (a) => ({ gold: "Gold", black: "Black", module: "Module" }[a.niveau] || a.niveau)],
      ["Prix par mois", (a) => dgOc(a.prix), "num"], ["Début", (a) => fmtDate(a.debut)],
      ["Échéance", (a) => fmtDate(a.fin)], ["Renouvellement", (a) => (a.auto ? "Automatique" : "Manuel")], ["Statut", () => dgBadge("Actif", "ok")],
    ], r.actuels, "Aucun abonnement payant : compte Oryven Basic.")),
    dgCarte("Historique", el("p", "hint", "Les expirations et les paiements échoués sont enregistrés depuis l'ouverture de la DGFO."), dgTable([
      ["Date", (h) => fmtDate(h.quand)], ["Abonnement", (h) => dgOffre(h.nom)], ["Durée", (h) => (h.mois ? h.mois + " mois" : "")],
      ["Montant", (h) => (h.montant ? dgSigne(h.montant) : ""), "num"],
      ["Statut", (h) => dgBadge(...(DG_STATUTS_AB[h.statut] || [h.statut]))], ["UUID", (h) => dgUuid(h.uid, true)],
    ], r.historique, "Aucun abonnement passé.")),
  ]);
}

function dgVirements(corps, joueur) {
  const deux = el("div", "dg-sous");
  corps.replaceChildren(deux);
  const jeton = ++dg.jeton;
  for (const sens of ["envoyes", "recus"]) {
    const zone = el("div");
    deux.append(zone);
    const envoi = sens === "envoyes";
    const charger = async (page) => {
      const r = await dgAppel("virements", { joueur, sens, page });
      if (jeton !== dg.jeton) return;
      if (!r.ok) { zone.replaceChildren(el("p", "dg-vide", r.message)); return; }
      zone.replaceChildren(dgCarte(envoi ? "Virements envoyés" : "Virements reçus",
        dgTuiles([["Total", dgOc(r.total)], ["Nombre", fmtCoins(r.nombre)]]),
        dgTable([
          [envoi ? "Destinataire" : "Expéditeur", (x) => dgJoueur(x.joueur.uuid, x.joueur.pseudo)],
          ["Virements", (x) => fmtCoins(x.nombre), "num"], ["Total", (x) => dgOc(x.total), "num"], ["Dernier", (x) => fmtDate(x.dernier)],
        ], r.par_joueur, "Aucun virement."),
        r.virements.length ? el("h4", "dg-titre", "Détail") : document.createDocumentFragment(),
        r.virements.length ? dgTable([
          ["Date", (v) => fmtDate(v.quand)], ["De", (v) => dgJoueur(v.de.uuid, v.de.pseudo)], ["Vers", (v) => dgJoueur(v.vers.uuid, v.vers.pseudo)],
          ["Montant", (v) => dgOc(v.montant), "num"], ["Statut", () => dgBadge("Exécuté", "ok")], ["UUID", (v) => dgUuid(v.uid, true)],
        ], r.virements) : document.createDocumentFragment(),
        dgPages(page, r.suite, charger)));
    };
    charger(0);
  }
}

function dgCosmetiques(corps, joueur) {
  const origine = { achat: "Achat", cadeau: "Reçu d'un joueur", admin: "Administration" };
  const l = dg.etat.limites.cosmetiques;
  const envois = (titre, qui, lignes, vide) => dgCarte(titre, dgTable([
    ["Date", (x) => fmtDate(x.quand)], ["Cosmétique", (x) => x.nom], ["Valeur", (x) => dgOc(x.prix), "num"],
    [qui, (x) => dgJoueur(x.joueur.uuid, x.joueur.pseudo)], ["Cosmétique (UUID)", (x) => dgUuid(x.uid, true)], ["Transaction", (x) => dgUuid(x.transaction, true)],
  ], lignes, vide));
  dgCharger(corps, "cosmetiques", { joueur }, (r) => [
    dgCarte("Possédés", el("p", "hint", "Retraits : " + l.utilise + " / " + l.max + " utilisés, " + l.reste + " disponibles sur 72 h."), dgTable([
      ["Nom", (c) => c.nom], ["Type", (c) => c.type], ["Acquis le", (c) => fmtDate(c.acquis_le)], ["Origine", (c) => origine[c.origine] || c.origine],
      ["Prix", (c) => dgOc(c.prix), "num"], ["Équipé", (c) => (c.equipe === null ? "Inconnu (hors ligne)" : c.equipe ? "Oui" : "Non")],
      ["UUID", (c) => dgUuid(c.uid, true)],
      ["", (c) => {
        const b = el("button", "btn ghost tight", "Retirer");
        b.addEventListener("click", () => dgDemanderCosmetique(c));
        return b;
      }],
    ], r.possedes, "Aucun cosmétique.")),
    dgCarte("Achats de cosmétiques", dgTable([
      ["Date", (a) => fmtDate(a.quand)], ["Cosmétique", (a) => a.nom], ["Prix", (a) => dgOc(a.prix), "num"], ["Moyen", (a) => a.moyen],
      ["Achat", (a) => dgUuid(a.achat, true)], ["Transaction", (a) => dgUuid(a.transaction, true)],
    ], r.achats, "Aucun achat.")),
    envois("Envoyés", "Destinataire", r.envoyes, "Aucun cosmétique envoyé."),
    envois("Reçus", "Expéditeur", r.recus, "Aucun cosmétique reçu."),
    dgCarte("Retirés par la DGFO", dgTable([
      ["Date", (o) => fmtDate(o.quand)], ["Cosmétique", (o) => o.detail], ["Agent", (o) => o.agent], ["Raison", (o) => o.motif],
      ["Cosmétique (UUID)", (o) => dgUuid(o.objet_uid, true)], ["Opération", (o) => dgUuid(o.uid, true)],
    ], r.retires, "Aucun retrait.")),
  ]);
}

function dgInvest(corps, joueur) {
  dgCharger(corps, "investissements", { joueur }, (r) => {
    const blocs = [dgCarte("Investissements en cours",
      dgTuiles([["Valeur actuelle", dgOc(r.valeur)], ["Investi", dgOc(r.investi)], ["Résultat latent", dgSigne(r.valeur - r.investi)],
        ["Gains réalisés", dgOc(r.gains_realises)], ["Pertes réalisées", dgOc(r.pertes_realisees)]]),
      dgTable([
        ["Actif", (p) => p.nom + " (" + p.symbole + ")"], ["Quantité", (p) => fmtCoins(p.quantite), "num"], ["Investi", (p) => dgOc(p.investi), "num"],
        ["Prix d'achat", (p) => dgOc(p.prix_achat), "num"], ["Prix actuel", (p) => dgOc(p.prix), "num"], ["Valeur", (p) => dgOc(p.valeur), "num"],
        ["Résultat", (p) => dgSigne(p.resultat) + (p.pour_mille === null ? "" : " (" + (p.pour_mille / 10).toLocaleString("fr-FR") + " %)"), "num"],
        ["Depuis", (p) => fmtDate(p.depuis)], ["Statut", (p) => dgBadge(p.statut, p.statut === "Ouvert" ? "ok" : "")], ["Actif (UUID)", (p) => dgUuid(p.uid, true)],
      ], r.positions, "Aucun investissement en cours."))];
    if (!r.detail) {
      blocs.push(el("p", "hint", "Les ordres et les actifs créés demandent la permission DGFO_INVEST."));
      return blocs;
    }
    const sens = { achat: "Achat", vente: "Vente", don: "Offerte" };
    blocs.push(dgCarte("Achats et ventes", dgTable([
      ["Date", (o) => fmtDate(o.quand)], ["Sens", (o) => dgBadge(sens[o.sens] || o.sens)], ["Actif", (o) => o.symbole], ["Quantité", (o) => fmtCoins(o.actions), "num"],
      ["Prix unitaire", (o) => dgOc(o.prix), "num"], ["Payé ou reçu", (o) => dgOc(o.total), "num"],
      ["Gain ou perte", (o) => (o.resultat === null ? "" : dgSigne(o.resultat)), "num"],
      ["Investissement", (o) => dgUuid(o.uid, true)], ["Transaction", (o) => dgUuid(o.transaction, true)],
    ], r.ordres, "Aucun ordre.")),
    dgCarte("Actifs créés", dgTable([
      ["Actif", (a) => a.nom + " (" + a.symbole + ")"], ["Créé le", (a) => fmtDate(a.cree_le)], ["Investisseurs", (a) => fmtCoins(a.investisseurs), "num"],
      ["Prix", (a) => dgOc(a.prix), "num"], ["Valeur détenue", (a) => dgOc(a.valeur), "num"], ["Ordres", (a) => fmtCoins(a.operations), "num"],
      ["Statut", (a) => dgBadge(a.statut === "Supprime" ? "Supprimé le " + fmtDate(a.supprime_le) : a.statut, a.statut === "En vente" ? "ok" : "")],
      ["UUID", (a) => dgUuid(a.uid, true)],
    ], r.crees, "Aucun actif créé.")));
    return blocs;
  });
}

const DG_SOUS = {
  resume: dgResume, historique: dgHistorique, achats: dgAchats, abonnements: dgAbonnements, virements: dgVirements,
  cosmetiques: dgCosmetiques, investissements: dgInvest,
};

/* -- Operations ---------------------------------------------------------- */

/**
 * Fenetre de confirmation : question, montant (facultatif), motif obligatoire.
 * La cle d'operation est tiree a l'ouverture : un double clic, ou une demande
 * renvoyee apres une coupure, ne s'execute qu'une fois.
 */
let dgEnvoi = null;
function dgConfirmer({ question, aide, montant, bouton, op, donnees, reussi }) {
  const cle = bankCle();
  const champM = $("dgMontant");
  $("dgMontantBloc").hidden = !montant;
  champM.value = "";
  $("dgMotif").value = "";
  $("dgAide").textContent = aide || "";
  $("dgErreur").textContent = "";
  $("dgOui").textContent = bouton;
  const lire = () => Number(champM.value.replace(/[\s,.]/g, ""));
  const maj = () => {
    const n = montant ? lire() : 0;
    $("dgQuestion").textContent = question(n);
    $("dgOui").disabled = $("dgMotif").value.trim().length < 3 || (montant && !(Number.isSafeInteger(n) && n > 0));
  };
  dgEnvoi = async () => {
    if ($("dgOui").disabled) return;
    $("dgOui").disabled = true;
    const r = await dgAppel(op, { ...donnees, ...(montant ? { montant: lire() } : {}), motif: $("dgMotif").value.trim(), idempotency_key: cle });
    if (!r.ok) { $("dgErreur").textContent = r.message; $("dgOui").disabled = false; return; }
    dgFermerModale();
    notify("DGFO", reussi(r), "good");
    const e = await dgAppel("etat");
    if (e.ok) dg.etat = e;
    dgOuvrirFiche(donnees.joueur, null);
  };
  $("dgModal").oninput = maj;
  maj();
  $("dgModal").hidden = false;
  (montant ? champM : $("dgMotif")).focus();
}
function dgFermerModale() {
  $("dgModal").hidden = true;
  dgEnvoi = null;
}

function dgDemanderRetrait() {
  const f = dg.fiche;
  const l = dg.etat.limites.retrait;
  const libre = dg.etat.compte ? dg.etat.compte.disponible : 0;
  dgConfirmer({
    op: "retirer", montant: true, bouton: "Confirmer le retrait", donnees: { joueur: f.joueur.uuid },
    question: (n) => (n > 0 ? "Retirer " + fmtCoins(n) + " Ory Coins du compte de " + f.joueur.pseudo + " ?" : "Retirer des Ory Coins du compte de " + f.joueur.pseudo),
    aide: "Compte courant : " + dgOc(f.courant) + ". Ta limite : " + dgOc(l.reste) + " disponibles. Compte DGFO : " + dgOc(libre) + " disponibles.",
    reussi: (r) => fmtCoins(r.operation.montant) + " Ory Coins retirés du compte de " + r.operation.joueur + ".",
  });
}

function dgDemanderGel(geler) {
  const j = dg.fiche.joueur;
  dgConfirmer({
    op: geler ? "geler" : "degeler", bouton: geler ? "Geler le compte" : "Dégeler le compte", donnees: { joueur: j.uuid },
    question: () => (geler ? "Geler le compte de " : "Dégeler le compte de ") + j.pseudo + " ?",
    aide: geler ? "Virements, dépôts, retraits, achats et investissements seront bloqués. Le joueur verra la raison." : "Le joueur pourra de nouveau utiliser sa banque.",
    reussi: () => (geler ? "Compte de " + j.pseudo + " gelé." : "Compte de " + j.pseudo + " dégelé."),
  });
}

function dgDemanderCosmetique(c) {
  const j = dg.fiche.joueur;
  const l = dg.etat.limites.cosmetiques;
  dgConfirmer({
    op: "cosmetique-retirer", bouton: "Retirer le cosmétique", donnees: { joueur: j.uuid, cosmetique: c.uid },
    question: () => "Retirer « " + c.nom + " » à " + j.pseudo + " ?",
    aide: l.utilise + " / " + l.max + " retraits utilisés, " + l.reste + " disponibles. Le cosmétique n'est pas remboursé.",
    reussi: () => c.nom + " retiré à " + j.pseudo + ".",
  });
}

/* -- Branchements -------------------------------------------------------- */

$("dgForme").addEventListener("submit", (e) => {
  e.preventDefault();
  const q = $("dgRecherche").value.trim();
  if (q) dgChercher(q);
});
$("dgRelire").addEventListener("click", renderDgfo);
document.querySelectorAll("#dgfo [data-dg-tab]").forEach((b) => b.addEventListener("click", () => dgAller(b.dataset.dgTab)));
$("dgOui").addEventListener("click", () => { if (dgEnvoi) dgEnvoi(); });
$("dgNon").addEventListener("click", dgFermerModale);
$("dgModal").addEventListener("click", (e) => { if (e.target === $("dgModal")) dgFermerModale(); });
$("dgModal").addEventListener("keydown", (e) => {
  if (e.key === "Escape") { e.stopPropagation(); dgFermerModale(); }
  else if (e.key === "Enter" && dgEnvoi && e.target.tagName === "INPUT") dgEnvoi();
});
