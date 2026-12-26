"use strict";

/* Invest, la bourse virtuelle : ce qui doit tenir quoi qu'il arrive.
 *
 * ------------------------------------------------------------------------
 * Pourquoi ce fichier est long
 * ------------------------------------------------------------------------
 *
 * Invest deplace de VRAIS Ory Coins. Le moteur vit en PHP
 * (site/plugins/oryven/src/Noyau/Invest.php), et PHP n'est pas installe sur
 * la machine de developpement : on ne peut pas l'executer ici. On verifie
 * donc, sur le code LIVRE :
 *
 *   1. que la formule de prix est la meme, au caractere pres, dans le PHP et
 *      dans l'estimation du launcher (renderer/app.js), et que les fonctions
 *      extraites d'app.js donnent les resultats d'une transcription du PHP ;
 *   2. l'economie : aucun aller-retour, aucune suite d'ordres d'un joueur
 *      seul ne fabrique d'OC ; acheter fait monter le prix, vendre le fait
 *      baisser ; le pool ne se vide jamais ; MAX est exactement la frontiere ;
 *   3. les invariants du serveur, dans l'ordre ou ils doivent s'executer ;
 *   4. le client Node (forme, nettoyage, messages) ;
 *   5. la vraie page sous jsdom.
 */

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const { JSDOM } = require("jsdom");
const { extraireFonction } = require("./helpers/source-js");

let fails = 0;
const ok = (c, l) => { console.log((c ? "  ok   " : "  ECHEC") + "  " + l); if (!c) fails++; };
const lire = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

const app = lire("renderer/app.js");
const php = lire("site/plugins/oryven/src/Noyau/Invest.php");
const cfgPhp = lire("site/plugins/oryven/config/banque.php");
const depot = lire("site/plugins/oryven/src/Noyau/Depot.php");
const relais = lire("site/plugins/oryven/src/Noyau/Relais.php");

/* Transcription du PHP, en entiers exacts. La section 1 prouve que le PHP
   porte bien ces formules-la. */
const ref = {
  cout: (ro, q, ra) => {
    const den = BigInt(ra) - BigInt(q);
    return (BigInt(ro) * BigInt(q) + den - 1n) / den;
  },
  produit: (ro, q, ra) => (BigInt(ro) * BigInt(q)) / (BigInt(ra) + BigInt(q)),
  frais: (b, pb) => (pb <= 0 ? 0n : (BigInt(b) * BigInt(pb) + 9999n) / 10000n),
};

/* Les fonctions LIVREES, extraites d'app.js. */
const invCoutAchat = extraireFonction(app, "invCoutAchat");
const invProduitVente = extraireFonction(app, "invProduitVente");
const invFrais = extraireFonction(app, "invFrais");
const invMaxAchat = extraireFonction(app, "invMaxAchat", { invCoutAchat, invFrais });

/* Generateur pseudo-aleatoire reproductible : un echec se rejoue. */
let graine = 20261211;
const alea = () => { graine = (graine * 1103515245 + 12345) % 2147483648; return graine / 2147483648; };
const entier = (min, max) => min + Math.floor(alea() * (max - min + 1));

console.log("\n=== 1. La meme formule, au caractere pres, cote serveur et cote launcher ===");
{
  ok(php.includes("$den = $ra - $q;") && php.includes("intdiv($ro * $q + $den - 1, $den)"),
     "PHP : achat au plafond, ceil(Ro*q/(Ra-q))");
  ok(php.includes("intdiv($ro * $q, $ra + $q)"), "PHP : vente au plancher, floor(Ro*q/(Ra+q))");
  ok(php.includes("intdiv($base * $pb + 9999, 10000)"), "PHP : frais au plafond, en points de base");
  ok(app.includes("(BigInt(ro) * BigInt(q) + den - 1n) / den"), "launcher : meme achat, en BigInt");
  ok(app.includes("(BigInt(ro) * BigInt(q)) / (BigInt(ra) + BigInt(q))"), "launcher : meme vente, en BigInt");
  ok(app.includes("(BigInt(base) * BigInt(pb) + 9999n) / 10000n"), "launcher : memes frais, en BigInt");
  ok(!/\$ro \* \$ra|\$ra \* \$ro/.test(php),
     "le PHP ne forme jamais k = Ro*Ra (il deborderait 64 bits sur un gros actif)");
}

console.log("\n=== 2. L'estimation livree egale le PHP, y compris au-dela de 2^53 ===");
{
  let ecarts = 0;
  let grands = 0;
  for (let i = 0; i < 4000; i++) {
    const ra = entier(10, 10000000);
    const prix = entier(1, 100000);
    const ro = prix * ra;
    const q = entier(1, Math.min(100000, ra - 1));
    const pb = entier(0, 500);
    const c = ref.cout(ro, q, ra);
    const p = ref.produit(ro, q, ra);
    if (c > BigInt(Number.MAX_SAFE_INTEGER)) grands++;
    if (c <= BigInt(Number.MAX_SAFE_INTEGER) && BigInt(invCoutAchat(ro, q, ra)) !== c) ecarts++;
    if (BigInt(invProduitVente(ro, q, ra)) !== p) ecarts++;
    if (c <= BigInt(Number.MAX_SAFE_INTEGER) && BigInt(invFrais(Number(c), pb)) !== ref.frais(c, pb)) ecarts++;
  }
  ok(ecarts === 0, "4 000 ordres tires au hasard : achat, vente et frais identiques au PHP (" + ecarts + " ecart)");

  /* Le cas qui casse les flottants : Ro*q ~ 10^17. */
  const ro = 1000000000000, q = 99999, ra = 10000000;
  const exact = ref.cout(ro, q, ra);
  const flottant = Math.ceil((ro * q) / (ra - q));
  ok(BigInt(invCoutAchat(ro, q, ra)) === exact, "gros actif (Ro=10^12, q=99 999) : estimation exacte");
  console.log("         (en flottants on obtiendrait " + flottant + " ; l'exact est " + exact + ")");
  ok(invCoutAchat(1000, 10, 10) === Infinity && invCoutAchat(1000, 11, 10) === Infinity,
     "acheter tout le pool, ou plus, coute l'infini : le pool ne se vide jamais");
  ok(invFrais(Infinity, 100) === Infinity, "des frais sur un cout infini ne levent pas d'exception");
  console.log("         (" + grands + " couts au-dela de 2^53 tires : inabordables, laisses au serveur)");
}

console.log("\n=== 3. L'economie : rien ne se cree, les prix bougent dans le bon sens ===");
{
  /* Regles de mise a jour du pool, telles qu'ecrites dans le PHP. */
  ok(php.includes("$nouveauRo = $ro + $total - $commission;") && php.includes("$nouveauRa = $ra - $qExec;"),
     "PHP achat : le cout ET les frais entrent dans le pool, les actions en sortent");
  ok(php.includes("$nouveauRo = $ro - $net - $commission;") && php.includes("$nouveauRa = $ra + $qExec;"),
     "PHP vente : le pool ne rend que ce que le joueur touche (les frais restent), les actions reviennent");

  const pb = 100;
  let creation = 0, sensFaux = 0, pools = 0, allerRetour = 0, conservation = 0;
  for (let s = 0; s < 300; s++) {
    let ra = entier(1000, 1000000);
    let ro = entier(1, 5000) * ra;
    const depart = entier(1000, 200000);
    const masse = ro + depart;   // solde du joueur + reserve du pool
    let solde = depart;
    let detenu = 0;
    for (let k = 0; k < 40; k++) {
      const prixAvant = ro / ra;
      if (alea() < 0.55) {
        const max = invMaxAchat(ro, ra, solde, pb, 1, 100000);
        if (max < 1) continue;
        const q = entier(1, max);
        const base = invCoutAchat(ro, q, ra);
        const total = base + invFrais(base, pb);
        solde -= total; ro += total; ra -= q; detenu += q;
        if (!(ro / ra > prixAvant)) sensFaux++;
      } else if (detenu > 0) {
        const q = entier(1, detenu);
        const base = invProduitVente(ro, q, ra);
        const net = Math.max(0, base - invFrais(base, pb));
        solde += net; ro -= net; ra += q; detenu -= q;
        if (!(ro / ra <= prixAvant)) sensFaux++;
      }
      if (ro < 0 || ra < 1 || solde < 0) pools++;
      if (solde + ro !== masse) conservation++;
    }
    /* On solde tout : le joueur ne doit JAMAIS finir plus riche. */
    if (detenu > 0) {
      const base = invProduitVente(ro, detenu, ra);
      const net = Math.max(0, base - invFrais(base, pb));
      solde += net; ro -= net; ra += detenu; detenu = 0;
    }
    if (solde > depart) creation++;

    /* Aller-retour immediat : on perd toujours, au moins une partie des frais. */
    const q = entier(1, Math.min(100000, ra - 1));
    const base = invCoutAchat(ro, q, ra);
    const fa = invFrais(base, pb);
    const rb = invProduitVente(ro + base + fa, q, ra - q);
    const net = Math.max(0, rb - invFrais(rb, pb));
    if (!(net < base + fa)) allerRetour++;
  }
  ok(conservation === 0, "solde du joueur + reserve du pool reste constant a chaque ordre : aucun OC n'apparait ni ne disparait");
  ok(creation === 0, "300 joueurs seuls, 40 ordres chacun puis tout revendu : aucun ne finit plus riche (" + creation + ")");
  ok(sensFaux === 0, "acheter fait toujours monter le prix, vendre ne le fait jamais monter (" + sensFaux + " exception)");
  ok(pools === 0, "le pool garde des OC et au moins une action, le solde ne passe jamais sous zero");
  ok(allerRetour === 0, "un aller-retour immediat perd toujours de l'argent");
}

console.log("\n=== 4. MAX est exactement la frontiere de ce que le solde permet ===");
{
  let faux = 0;
  for (let i = 0; i < 2000; i++) {
    const ra = entier(2, 2000000);
    const ro = entier(1, 50000) * ra;
    const solde = entier(0, 500000);
    const pb = entier(0, 300);
    const maxOp = 100000;
    const m = invMaxAchat(ro, ra, solde, pb, 1, maxOp);
    const plafond = Math.min(ra - 1, maxOp);
    const tot = (q) => { const b = invCoutAchat(ro, q, ra); return b + invFrais(b, pb); };
    if (m < 0 || m > plafond) { faux++; continue; }
    if (m >= 1 && tot(m) > solde) faux++;
    if (m < plafond && tot(m + 1) <= solde) faux++;
  }
  ok(faux === 0, "2 000 cas : MAX tient dans le solde, MAX + 1 non (ou le plafond est atteint)");
  ok(invMaxAchat(1000, 10, 0, 100, 1, 100000) === 0, "solde nul : MAX vaut 0");
  ok(php.includes("private function maxAchat(int $ro, int $ra, int $solde, int $com = 0): int"),
     "le serveur a sa propre recherche du maximum (execution partielle)");
}

console.log("\n=== 5. Les invariants du serveur, dans le bon ordre ===");
{
  const corps = (nom) => {
    const i = php.indexOf("public function " + nom + "(");
    const j = php.indexOf("\n    public function ", i + 10);
    const k = php.indexOf("\n    /* ---", i + 10);
    const fin = [j, k].filter((x) => x > 0).sort((a, b) => a - b)[0] || php.length;
    return php.slice(i, fin);
  };
  const dansLOrdre = (texte, jalons) => {
    let pos = -1;
    for (const j of jalons) {
      const p = texte.indexOf(j, pos + 1);
      if (p < 0) return "absent : " + j;
      pos = p;
    }
    return null;
  };

  const achat = corps("acheter");
  const e1 = dansLOrdre(achat, ["Banque::cle(", "tropRapide(", "->transaction(", "verrouiller(", "dejaFait($cle)",
    "estGele(", "actifVerrou(", "actif_suspendu", "portefeuille_plein", "solde_insuffisant",
    "$this->debiter(", "UPDATE invest_actifs", "invest_positions", "journaliserOrdre("]);
  ok(e1 === null, "achat : cle, debit-limite, transaction, verrou, idempotence, controles, PUIS debit et ecritures" + (e1 ? " — " + e1 : ""));
  ok(/if \(! \$dejaDetenu && [^\n]*symboleOffert\(\)\) \{[\s\S]{0,400}portefeuille_plein/.test(achat),
     "achat : la limite de 3 actifs ne joue que pour un actif PAS encore detenu");
  ok(/if \(\$q > \$dispoPool\) \{\s*\/\/[^\n]*\n\s*if \(! \$partiel\) \{\s*return self::refus\(409, 'liquidite_insuffisante'/.test(achat),
     "achat : pas d'execution partielle par liquidite sans l'accord du joueur");
  ok(/if \(\$total > \$solde\) \{\s*if \(! \$partiel\) \{\s*return self::refus\(409, 'solde_insuffisant'/.test(achat),
     "achat : solde insuffisant refuse AVANT tout debit (rien n'est debite si l'ordre echoue)");

  const vente = corps("vendre");
  const e2 = dansLOrdre(vente, ["->transaction(", "verrouiller(", "dejaFait($cle)", "estGele(", "actifVerrou(",
    "rien_a_vendre", "actions_insuffisantes", "$this->crediter(", "UPDATE invest_actifs", "journaliserOrdre("]);
  ok(e2 === null, "vente : verrou, idempotence, controles, PUIS credit et ecritures" + (e2 ? " — " + e2 : ""));
  ok(!vente.includes("actif_suspendu"), "vente : un actif suspendu reste vendable (les detenteurs ne sont pas pieges)");

  ok(/private function actifVerrou[\s\S]{0,200}pourMaj\(\)/.test(php), "la ligne de l'actif est verrouillee (FOR UPDATE)");
  ok(/'invest_ordres' => \[\[[\s\S]*?'idempotency_key VARCHAR\(120\) NULL UNIQUE'/.test(php),
     "invest_ordres porte une cle d'idempotence UNIQUE");
  ok(/private function journaliserOrdre[\s\S]*?'idempotency_key' => \$cle/.test(php),
     "chaque ordre enregistre sa cle (un ordre rejoue n'est joue qu'une fois)");
  ok(/private function dejaFait[\s\S]{0,200}FROM invest_ordres WHERE idempotency_key = \?/.test(php),
     "l'idempotence se lit dans invest_ordres, la ou la cle est ecrite");

  const gerer = corps("gerer");
  const modifier = gerer.slice(gerer.indexOf("case 'modifier':"), gerer.indexOf("case 'suspendre':"));
  ok(modifier.length > 50 && !/symbole|actions_total|reserve_|prix/.test(modifier),
     "gestion : seuls nom, description et logo changent — symbole, actions et prix sont figes");
  ok(/'pas_proprietaire'/.test(gerer) && gerer.indexOf("pas_proprietaire") < gerer.indexOf("switch"),
     "gestion : reservee au createur, verifie avant toute action");
  ok(/case 'supprimer':[\s\S]{0,300}actif_detenu/.test(gerer),
     "suppression refusee tant que des actions sont en circulation");

  const creer = corps("creer");
  ok(/->transaction\([\s\S]*peutCreer\(/.test(creer) && creer.includes("symbole_pris"),
     "creation : droit (forfait, un par joueur) et unicite du symbole verifies DANS la transaction");
  ok(!/\b(mt_)?rand\(|random_int\(/.test(php),
     "aucun hasard dans le moteur : les prix ne bougent que sur des ordres reels");
}

console.log("\n=== 6. Les regles dans la config, et nulle part ailleurs ===");
{
  ok(/'portefeuille_max_actifs' => 3,/.test(cfgPhp), "3 actifs differents au plus");
  ok(/'creation' => \[\s*'min_tier' => 'gold',\s*'max_par_joueur' => 1,/.test(cfgPhp),
     "creation : Gold minimum, un actif par joueur");
  const frais = Number((/'frais_pb' => (\d+),/.exec(cfgPhp) || [])[1]);
  ok(frais > 0, "des frais existent (" + frais + " pb) : c'est ce qui rend tout aller-retour perdant");
  /* Plus aucun actif systeme depuis le 15/12/2026 : le marche ne contient que
     ce que les joueurs creent, et la fermeture rembourse les detenteurs. */
  ok(/'actifs_systeme' => \[\],/.test(cfgPhp), "aucun actif systeme dans la config");
  for (const s of ["ASKYR", "VANTA", "EVER", "ORY", "NEXA", "CUBE"]) {
    ok(!cfgPhp.includes("'symbole' => '" + s + "'"), "actif systeme retire : " + s);
  }
  ok(php.includes("public function retirerActifsSysteme(): int"), "la fermeture des actifs systeme existe");
  ok(/produitVente\(\$ro, \$q, \$ra\)[\s\S]{0,400}crediter\(\$p\['uuid'\], \$net/.test(php),
     "chaque detenteur est rembourse a la valeur du pool, sans frais");
  ok(/invest_systeme_retire[\s\S]{0,200}retirerActifsSysteme\(\)[\s\S]{0,120}poserReglage\('invest_systeme_retire', '1'\)/.test(relais),
     "le reglage n'est pose qu'apres la fermeture (un echec est rejoue)");
  ok(php.includes("$this->c = $config ?? Banque::config()['invest'];"), "le moteur lit la config de la Banque");
}

console.log("\n=== 7. Le schema monte au niveau 8 par tous les chemins ===");
{
  /* Niveau 8 (15/12/2026) : chat prive et groupes, voir tests/social.test.js. */
  ok(depot.includes("if ($niveau >= 7) {") && depot.includes("if ($niveau >= 6) {"), "niveaux 6 et 7 reconnus");
  ok((depot.match(/poserReglage\('schema', '8'\)/g) || []).length === 7,
     "les 7 chemins de mise a niveau finissent au niveau 8");
  ok(!/poserReglage\('schema', '[5-7]'\)/.test(depot), "plus aucun chemin ne s'arrete au niveau 5, 6 ou 7");
  ok((depot.match(/\$this->ajouterDistribution\(\);/g) || []).length === 6, "chacun cree les tables de distribution");
  ok((depot.match(/\$this->ajouterInvest\(\);/g) || []).length === 5, "chacun cree les tables d'Invest");
  ok(depot.includes("+ Invest::tables($this->mysql())"), "une installation neuve les cree aussi");
}

console.log("\n=== 8. Les routes du relais ===");
{
  const routes = { state: "investEtat", asset: "investDetail", buy: "investAcheter",
    sell: "investVendre", create: "investCreer", manage: "investGerer" };
  for (const [r, h] of Object.entries(routes)) {
    ok(relais.includes("'/invest/" + r + "' => ['normal', true, ['POST' => '" + h + "']],"),
       "/invest/" + r + " : authentifiee, POST, vers " + h);
    ok(relais.includes("private function " + h + "(string $corps, array $e, array $id): array"),
       "  " + h + " existe");
  }
  ok(relais.includes("$this->invest = new Invest($this->d, fn () => $this->maintenant(), $this->banque,"),
     "le moteur partage la Banque du relais (meme verrou, meme compte courant)");
  ok(/private function assurerInvest[\s\S]{0,700}invest_seme[\s\S]{0,200}semer\(\)/.test(relais),
     "les actifs systeme ne sont semes qu'une fois");
}

console.log("\n=== 9. Le client du launcher : forme, nettoyage, messages ===");
(async () => {
  const { verifier, nettoyer, message, createInvestClient } = require(path.join(ROOT, "core", "Invest"));
  const cle = "a".repeat(32);
  ok(verifier("buy", { actif_id: 1, actions: 10, idempotency_key: cle }) === null, "un achat bien forme passe");
  ok(!!verifier("buy", { actif_id: 1, actions: 10 }), "sans cle d'operation : refuse");
  ok(!!verifier("buy", { actif_id: 1, actions: 0, idempotency_key: cle }), "0 action : refuse");
  ok(!!verifier("buy", { actif_id: 1, actions: 100001, idempotency_key: cle }), "plus de 100 000 actions : refuse");
  ok(!!verifier("buy", { actif_id: 1, actions: 1.5, idempotency_key: cle }), "quantite non entiere : refusee");
  ok(!!verifier("sell", { actif_id: "1", actions: 1, idempotency_key: cle }), "identifiant d'actif en texte : refuse");
  ok(!!verifier("create", { symbole: "ab", nom: "X", actions_total: 1000, prix_initial: 1 }), "symbole trop court : refuse");
  ok(!!verifier("create", { symbole: "ABCDEFG", nom: "X", actions_total: 1000, prix_initial: 1 }), "symbole trop long : refuse");
  ok(verifier("create", { symbole: "ORYX", nom: "Oryx", actions_total: 1000, prix_initial: 5 }) === null, "creation bien formee : passe");
  ok(!!verifier("manage", { actif_id: 1, action: "modifier" }), "modifier sans rien a modifier : refuse");
  ok(!!verifier("manage", { actif_id: 1, action: "vider" }), "action de gestion inconnue : refusee");

  const propre = nettoyer("buy", { actif_id: 1, actions: 2, partiel: true, idempotency_key: cle,
    uuid: "pirate", prix: 1, total: 0, solde: 1e9 });
  ok(JSON.stringify(Object.keys(propre).sort()) === JSON.stringify(["actif_id", "actions", "idempotency_key", "partiel"]),
     "nettoyage : aucun prix, total, solde ou uuid ne part vers le relais");

  ok(/il te manque 1.500 OC/.test(message("solde_insuffisant", { manque: 1500 })),
     "solde insuffisant : dit combien il manque");
  ok(message("portefeuille_plein", { max: 3 }).includes("3 actifs"), "limite : rappelle les 3 actifs");

  const envois = [];
  const post = async (url, corps) => {
    envois.push({ url, corps });
    if (url.endsWith("/invest/buy")) return { status: 409, body: { ok: false, error: "portefeuille_plein", max: 3 } };
    return { status: 200, body: { ok: true } };
  };
  const c = createInvestClient(post, "https://x");
  await c.etat();
  ok(envois[0].url === "https://x/invest/state" && JSON.stringify(envois[0].corps) === "{}", "etat : /invest/state, corps vide");
  const r = await c.operation("buy", { actif_id: 3, actions: 5, idempotency_key: cle, uuid: "x" });
  ok(envois[1].url === "https://x/invest/buy" && !("uuid" in envois[1].corps), "achat : /invest/buy, corps nettoye");
  ok(r.ok === false && /3 actifs/.test(r.message), "refus du relais traduit en phrase");
  const forme = await c.operation("buy", { actif_id: 3, actions: 0, idempotency_key: cle });
  ok(forme.ok === false && envois.length === 2, "une demande mal formee ne part meme pas");

  await testerPage();

  console.log(fails === 0 ? "\ninvest : tout est vert." : "\n" + fails + " echec(s)");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("  ECHEC  exception : " + (e && e.stack || e)); process.exit(1); });

/* ====================================================================== */
/* 10. La vraie page, sous jsdom                                           */
/* ====================================================================== */

const XSS = '<img src=x id=pwn onerror="window.PWN=1">';

function monter(eg) {
  const html = lire("renderer/index.html");
  const dom = new JSDOM(html, {
    runScripts: "outside-only", pretendToBeVisual: true, url: "http://localhost/",
    beforeParse(w) { w.eg = eg; w.navigator.clipboard = { writeText: async () => {} }; w.onerror = () => {}; },
  });
  const w = dom.window;
  const erreurs = [];
  w.console.error = (...a) => erreurs.push(a.join(" "));
  w.addEventListener("error", (e) => erreurs.push(e.message));
  w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  try { w.eval(app); } catch (e) { erreurs.push("chargement: " + e.message); }
  return { w, erreurs };
}

function pont(sur) {
  const base = {
    cfgGet: async () => ({ authMode: "msa", mods: {}, servers: [], account: { name: "A", uuid: "u", mode: "msa" } }),
    appInfo: async () => ({ version: "1" }),
    modCatalog: async () => [],
    modsVersions: async () => require(ROOT + "/core/ModsParVersion").table(),
    walletGet: async () => ({ balance: 0, playtime: { totalMs: 0 }, collection: {} }),
    shopMeta: async () => ({ categories: [], styles: [], rarities: [] }),
    shopIcons: async () => ({}),
    shopList: async () => [],
    licenseStatus: async () => ({ ok: true, applicable: false, licensed: true }),
  };
  Object.assign(base, sur || {});
  return new Proxy(base, { get: (t, k) => (k in t ? t[k] : (typeof k === "string" ? async () => ({ ok: true }) : undefined)) });
}

const pause = (ms) => new Promise((r) => setTimeout(r, ms || 60));

function actif(id, sym, nom, prix, ra, pos) {
  const t = Date.now();
  const a = { id, symbole: sym, nom, description: "", logo: sym[0], systeme: true, suspendu: false, cree_le: 0,
    prix, variation_24h: id * 10, actions_total: 100000, actions_circulation: 100000 - ra,
    capitalisation: prix * 100000, volume_24h: 0, reserve_oc: prix * ra, reserve_actions: ra,
    spark: [{ t: t - 7200000, p: prix - 5 }, { t: t - 3600000, p: prix }] };
  if (pos) a.position = { actions: pos, prix_revient: prix, cout_total: prix * pos, valeur: prix * pos, plus_value: 0, performance: 0 };
  return a;
}

function etatDeTest() {
  const h1 = actif(2, "ORY", "Oryven Technologies", 980, 90000, 10);
  const h2 = actif(3, "EVER", "EverGreen Group", 3420, 95000, 2);
  const h3 = actif(4, "NEXA", "Nexa Studio", 612, 99000, 5);
  const piege = actif(1, "PWN", XSS, 450, 100000, 0);
  piege.description = XSS;
  return {
    ok: true, solde: 5000,
    config: { frais_pb: 100, portefeuille_max_actifs: 3, max_par_operation: 100000, actions_pool_min: 1,
      creation: { min_tier: "gold", max_par_joueur: 1, actions_total_min: 1000, actions_total_max: 10000000,
        prix_initial_min: 1, prix_initial_max: 100000 } },
    portefeuille: { valeur: 19864, cout: 19864, plus_value: 0, performance: 0, utilises: 3, max: 3, actifs: [h1, h2, h3] },
    marche: [piege, h1, h2, h3],
    mes_actifs: [],
    peut_creer: { autorise: false, tier: "basic", tier_requis: "gold", possede: 0, max: 1 },
    ordres: [{ id: 1, symbole: XSS, sens: "achat", actions: 1, prix_unitaire: 1, montant: 1, frais: 1, prix_apres: 1, statut: "execute", date: Date.now() }],
    actualites: [{ type: "ipo", symbole: XSS, nom: XSS, prix: 1, date: Date.now() }],
  };
}

async function testerPage() {
  console.log("\n=== 10. La vraie page Invest, sous jsdom ===");
  const appels = [];
  let reponseAchat = null;
  const etat = etatDeTest();
  const { w, erreurs } = monter(pont({
    investState: async () => JSON.parse(JSON.stringify(etat)),
    investOp: async (op, d) => {
      appels.push([op, JSON.parse(JSON.stringify(d))]);
      if (op === "asset") {
        const a = JSON.parse(JSON.stringify(etat.marche.find((x) => x.id === d.actif_id)));
        a.courbe = a.spark;
        a.historique = [];
        a.position = a.position || null;
        return { ok: true, actif: a };
      }
      if (op === "buy") return reponseAchat;
      return { ok: true };
    },
  }));
  const d = w.document;
  const $ = (id) => d.getElementById(id);
  const clic = (n) => n.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
  const saisir = (n, v) => { n.value = v; n.dispatchEvent(new w.Event("input", { bubbles: true })); };
  await pause(150);

  const nav = d.querySelector('.nav[data-go="invest"]');
  ok(!!nav && nav.previousElementSibling && nav.previousElementSibling.dataset.go === "bank",
     "le bouton Invest est dans la barre, juste sous Banque");
  clic(nav);
  await pause(250);

  ok($("invest").classList.contains("on") && !$("invCorps").hidden, "la page s'ouvre et s'affiche");
  ok(!d.getElementById("pwn") && w.PWN === undefined, "un nom, une description, un ordre ou une actualite pieges ne sont pas du balisage");
  ok(d.querySelectorAll("#invTable .inv-rangee").length === 4, "le marche liste les 4 actifs");
  ok(/3\/3 actifs detenus · Limite atteinte/.test($("invPfSlots").textContent), "le portefeuille affiche 3/3 et la limite");
  ok(/5.000 OC/.test($("invSolde").textContent), "le solde disponible vient du relais");
  ok(d.querySelectorAll("#invTopHausses .inv-top-ligne").length === 3, "top hausses : les 3 plus fortes");
  ok(d.querySelectorAll("#invPositions .inv-position-carte").length === 3, "mon portefeuille : 3 positions");
  ok(d.querySelector("#invNiveaux .inv-niveau.on") && d.querySelector("#invNiveaux .inv-niveau.on").dataset.niveau === "basic",
     "le tableau des comptes surligne Basic, le compte du joueur");
  ok(!!$("invPfCourbe").querySelector("polyline"), "la courbe du portefeuille est tracee");

  /* Un actif non detenu, avec 3 actifs deja detenus : la limite bloque. */
  clic([...d.querySelectorAll("#invTable .inv-rangee")].find((r) => r.textContent.includes("PWN")));
  await pause(120);
  ok(!$("invDetail").hidden && $("invMarche").hidden, "le detail s'ouvre sur la meme page");
  ok(!!$("invDGraphe").querySelector("polyline"), "le graphique du prix est trace");
  clic($("invDAcheter"));
  await pause(30);
  ok(!$("invModal").hidden, "Acheter ouvre la fenetre d'ordre");
  ok(/Limite atteinte/.test($("invOErreur").textContent) && $("invOOui").disabled,
     "limite des 3 actifs : message clair, confirmation impossible");
  d.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  ok($("invModal").hidden, "Echap ferme la fenetre d'ordre");

  /* Un actif deja detenu : l'achat ne prend pas de place. */
  clic($("invDRetour"));
  await pause(20);
  clic([...d.querySelectorAll("#invTable .inv-rangee")].find((r) => r.textContent.includes("ORY ")));
  await pause(120);
  clic($("invDAcheter"));
  await pause(30);
  saisir($("invOQte"), "3");
  const a = etat.marche.find((x) => x.id === 2);
  const base = ref.cout(a.reserve_oc, 3, a.reserve_actions);
  const total = base + ref.frais(base, 100);
  const dts = [...d.querySelectorAll("#invORecap dt")];
  const totalAffiche = dts.find((x) => x.textContent === "Total a payer");
  const chiffres = totalAffiche ? totalAffiche.nextElementSibling.textContent.replace(/\D/g, "") : "";
  ok(chiffres === String(total), "estimation affichee = formule du relais (" + total + " OC)");
  ok($("invOErreur").hidden && !$("invOOui").disabled, "actif deja detenu : pas de limite, ordre possible");
  ok(/Solde apres/.test($("invORecap").textContent) && /Solde avant/.test($("invORecap").textContent),
     "le recapitulatif montre le solde avant et apres");

  clic(d.querySelector('#invOQteBoutons [data-inv-qte="max"]'));
  let bas = 0, haut = a.reserve_actions - 1;
  while (bas < haut) {
    const m = Math.floor((bas + haut + 1) / 2);
    const b = ref.cout(a.reserve_oc, m, a.reserve_actions);
    if (b + ref.frais(b, 100) <= 5000n) bas = m; else haut = m - 1;
  }
  ok(Number($("invOQte").value) === bas, "MAX = le plus grand nombre d'actions que 5 000 OC paient, frais compris (" + bas + ")");

  /* Refus du serveur : la fenetre reste, avec la phrase. */
  saisir($("invOQte"), "2");
  reponseAchat = { ok: false, error: "solde_insuffisant", message: "Solde insuffisant — il te manque 10 OC." };
  clic($("invOOui"));
  await pause(120);
  ok(!$("invModal").hidden && /Solde insuffisant/.test($("invOErreur").textContent),
     "refus du serveur : la fenetre reste ouverte et dit pourquoi");

  /* Succes. */
  reponseAchat = { ok: true, actions: 2, montant: 1962, frais: 20, total: 1982, prix_unitaire: 991, prix_apres: 980, statut: "execute", solde: 3018 };
  clic($("invOOui"));
  await pause(120);
  const achat = appels.filter((x) => x[0] === "buy").pop();
  ok(achat && JSON.stringify(Object.keys(achat[1]).sort()) === JSON.stringify(["actif_id", "actions", "idempotency_key", "partiel"])
     && achat[1].actif_id === 2 && achat[1].actions === 2 && achat[1].partiel === false
     && /^[A-Za-z0-9_-]{16,64}$/.test(achat[1].idempotency_key),
     "l'ordre envoye ne porte que actif, quantite, accord de partiel et une cle d'operation");
  const cles = appels.filter((x) => x[0] === "buy").map((x) => x[1].idempotency_key);
  ok(new Set(cles).size === cles.length, "chaque tentative a sa propre cle d'operation");
  ok($("invModal").hidden && /^✅ Achat effectue : 2 actions ORY/.test($("invMsg").textContent),
     "succes : la fenetre se ferme et le retour immediat s'affiche");

  /* Onglet Mon actif, compte Basic : pas de formulaire de creation. */
  clic(d.querySelector('#invest .inv-onglet[data-inv-tab="actif"]'));
  ok(!$("invPanActif").hidden && $("invPanMarche").hidden, "les onglets basculent les panneaux");
  ok($("invCreer").hidden && /reservee aux comptes Gold et Black/.test($("invActifDroit").textContent),
     "compte Basic : creation d'actif refusee, avec l'explication");

  ok(erreurs.length === 0, "aucune erreur dans la page" + (erreurs.length ? " : " + erreurs.join(" | ") : ""));
}
