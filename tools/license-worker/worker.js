/**
 * Relais de verification de licence — EverGreen Client.
 *
 * ------------------------------------------------------------------------
 * Pourquoi ce relais existe
 * ------------------------------------------------------------------------
 *
 * Le launcher, une fois installe, est un fichier que n'importe quel joueur
 * peut ouvrir avec un decompilateur : tout ce qui y est ecrit en clair est
 * lisible. La cle Base44 (meme scopee a l'entite ApiKey) ne doit donc
 * jamais y figurer.
 *
 * Ce Worker tourne cote serveur, sur l'infrastructure de Cloudflare : la
 * cle vit uniquement dans sa variable d'environnement chiffree
 * (BASE44_API_KEY, posee via `wrangler secret put`), jamais dans un
 * fichier livre au joueur. Le launcher n'appelle que ce relais, jamais
 * Base44 directement.
 *
 * ------------------------------------------------------------------------
 * Ce que verifie /check-license
 * ------------------------------------------------------------------------
 *
 * Le launcher envoie l'UUID Minecraft du joueur (recupere apres sa
 * connexion Microsoft, jamais son pseudo seul — l'UUID ne change pas si le
 * joueur se renomme). Le relais interroge LicenceJoueur avec la cle de
 * service, et repond juste ce qu'il faut pour decider si la partie peut se
 * lancer : licencie ou non, et le nom de la licence si oui. Rien d'autre
 * du dossier du joueur (notes, dates internes...) n'est renvoye.
 */

/* Meme catalogue que le launcher (prix, existence d'une piece) : import
   direct plutot qu'une copie, pour que les deux ne puissent jamais diverger.
   Fichier pur (pas de Node, pas d'Electron) — bundle sans souci par
   `wrangler deploy`. Verifie en test (tests/shop.test.js) via l'import ESM
   natif de Node, qui fait la meme interop CJS->ESM que l'empaqueteur de
   wrangler. */
import CosmeticCatalogModule from "../../core/CosmeticCatalog.js";
const CATALOG_BY_ID = new Map(
  CosmeticCatalogModule.buildCatalog().map((item) => [item.id, item])
);

const BASE44_BASE_URL =
  "https://preview--splendid-cloud-node-core.base44.app/api/apps/6a8c0e2378a8b69db89af254";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/* Les ids Friendship sont concatenes directement dans le chemin d'appel a
   Base44 (/entities/Friendship/{id}). Sans ce filtre, un id du type
   "../ApiKey" traverserait vers une autre entite — potentiellement des cles
   de service — a travers un endpoint cense ne toucher qu'aux amities. */
const ENTITY_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

function corsHeaders() {
  return {
    // Le launcher n'est pas une page web : pas d'origine de navigateur a
    // restreindre, et aucun cookie/identifiant n'est jamais envoye ici.
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  };
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders() },
  });
}

async function base44Get(env, path, query) {
  const url = new URL(BASE44_BASE_URL + path);
  if (query) url.searchParams.set("q", JSON.stringify(query));
  const res = await fetch(url, { headers: { api_key: env.BASE44_API_KEY } });
  if (!res.ok) throw new Error("Base44 GET " + path + " -> " + res.status);
  return res.json();
}

async function base44Post(env, path, body) {
  const res = await fetch(BASE44_BASE_URL + path, {
    method: "POST",
    headers: { api_key: env.BASE44_API_KEY, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error("Base44 POST " + path + " -> " + res.status);
  return res.json();
}

async function base44Patch(env, path, body) {
  const res = await fetch(BASE44_BASE_URL + path, {
    method: "PUT",
    headers: { api_key: env.BASE44_API_KEY, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error("Base44 PUT " + path + " -> " + res.status);
  return res.json();
}

async function base44Delete(env, path) {
  const res = await fetch(BASE44_BASE_URL + path, {
    method: "DELETE",
    headers: { api_key: env.BASE44_API_KEY },
  });
  if (!res.ok) throw new Error("Base44 DELETE " + path + " -> " + res.status);
}

/**
 * base44Patch et base44Delete n'ont jamais ete exerces contre le vrai backend
 * (contrairement a base44Get/base44Post, en production depuis le lancement de
 * la verification de licence). PUT + /entities/{Entity}/{id} pour la mise a
 * jour et DELETE + meme chemin pour la suppression sont la convention REST la
 * plus courante pour ce genre d'API generee, mais Base44 ne documente pas
 * publiquement le format exact. A verifier au premier `wrangler deploy` :
 * une demande d'ami, un refus et une suppression, en verifiant ensuite l'etat
 * reel de l'entite Friendship depuis l'app Base44.
 */

/** date_expiration est une simple date (YYYY-MM-DD) : valide jusqu'a la fin de ce jour-la. */
function isExpired(dateExpiration) {
  if (!dateExpiration) return false;
  return new Date(dateExpiration + "T23:59:59Z").getTime() < Date.now();
}

/**
 * Journalise la tentative, succes ou echec.
 *
 * Volontairement non bloquant pour la reponse au joueur : un probleme
 * d'ecriture du journal ne doit pas l'empecher de jouer alors que sa
 * licence est valide. L'erreur part seulement dans les logs Cloudflare.
 */
async function logConnexion(env, ctx, uuid, pseudo, resultat, licenceAuMoment) {
  const write = base44Post(env, "/entities/JournalConnexion", {
    minecraft_uuid: uuid,
    pseudo,
    horodatage: new Date().toISOString(),
    resultat,
    licence_au_moment: licenceAuMoment || "",
  }).catch((e) => console.error("JournalConnexion:", e.message));

  // waitUntil laisse l'ecriture se terminer apres l'envoi de la reponse,
  // sans que le joueur attende dessus.
  if (ctx && ctx.waitUntil) ctx.waitUntil(write);
  else await write;
}

async function handleCheckLicense(request, env, ctx) {
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: "bad_json" }, 400);
  }

  const uuid = String(body.uuid || "").trim().toLowerCase();
  const pseudo = String(body.pseudo || "").slice(0, 32);

  if (!UUID_RE.test(uuid)) {
    return json({ ok: false, error: "invalid_uuid" }, 400);
  }

  let records;
  try {
    records = await base44Get(env, "/entities/LicenceJoueur", { minecraft_uuid: uuid });
  } catch (e) {
    console.error("check-license:", e.message);
    return json({ ok: false, error: "backend_unreachable" }, 502);
  }

  const record = Array.isArray(records) && records.length ? records[0] : null;
  const licensed = !!record && record.actif === true && !isExpired(record.date_expiration);

  await logConnexion(
    env, ctx, uuid, pseudo,
    licensed ? "autorise" : "refuse",
    record ? record.licence : ""
  );

  return json({ ok: true, licensed, licence: licensed ? record.licence : null });
}

/* ------------------------------------------------------------------------
 * Amis
 * ------------------------------------------------------------------------
 *
 * Le launcher n'a pas de compte Base44 par joueur : le seul identifiant fiable
 * est l'UUID Minecraft, deja utilise pour la licence. Les demandes d'ami se
 * font donc par pseudo, resolu vers un UUID via le journal des connexions
 * (JournalConnexion), qui contient deja pseudo + UUID de tout joueur licencie
 * ayant lance le jeu au moins une fois en mode Microsoft. Un joueur jamais vu
 * ici (jamais lance, ou hors-ligne) ne peut pas etre trouve — c'est une
 * limite assumee, pas une erreur.
 */

async function findUuidByPseudo(env, pseudo) {
  const records = await base44Get(env, "/entities/JournalConnexion", { pseudo });
  if (!Array.isArray(records) || !records.length) return null;
  const sorted = records.slice().sort(
    (a, b) => new Date(b.horodatage) - new Date(a.horodatage)
  );
  return sorted[0].minecraft_uuid;
}

async function findFriendshipBetween(env, a, b) {
  const asRequester = await base44Get(env, "/entities/Friendship", { requester_id: a, addressee_id: b });
  if (Array.isArray(asRequester) && asRequester.length) return asRequester[0];
  const asAddressee = await base44Get(env, "/entities/Friendship", { requester_id: b, addressee_id: a });
  if (Array.isArray(asAddressee) && asAddressee.length) return asAddressee[0];
  return null;
}

function requireUuid(body) {
  const uuid = String((body && body.uuid) || "").trim().toLowerCase();
  return UUID_RE.test(uuid) ? uuid : null;
}

async function handleFriendsRequest(request, env) {
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: "bad_json" }, 400); }

  const uuid = requireUuid(body);
  if (!uuid) return json({ ok: false, error: "invalid_uuid" }, 400);
  const pseudo = String(body.pseudo || "").slice(0, 32);
  const targetPseudo = String(body.target_pseudo || "").trim().slice(0, 32);
  if (!targetPseudo) return json({ ok: false, error: "target_pseudo_manquant" }, 400);
  if (targetPseudo.toLowerCase() === pseudo.toLowerCase()) {
    return json({ ok: false, error: "soi_meme" }, 400);
  }

  let targetUuid;
  try {
    targetUuid = await findUuidByPseudo(env, targetPseudo);
  } catch (e) {
    console.error("friends/request:", e.message);
    return json({ ok: false, error: "backend_unreachable" }, 502);
  }
  if (!targetUuid) return json({ ok: false, error: "joueur_introuvable" }, 404);
  if (targetUuid === uuid) return json({ ok: false, error: "soi_meme" }, 400);

  const existing = await findFriendshipBetween(env, uuid, targetUuid);
  if (existing) {
    if (existing.status === "accepted") return json({ ok: false, error: "deja_ami" }, 409);
    if (existing.status === "pending") return json({ ok: false, error: "demande_en_attente" }, 409);
    if (existing.status === "blocked") return json({ ok: false, error: "bloque" }, 403);
  }

  const created = await base44Post(env, "/entities/Friendship", {
    requester_id: uuid,
    requester_pseudo: pseudo,
    addressee_id: targetUuid,
    addressee_pseudo: targetPseudo,
    status: "pending",
  });

  return json({ ok: true, friendship: created });
}

async function handleFriendsRespond(request, env) {
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: "bad_json" }, 400); }

  const uuid = requireUuid(body);
  if (!uuid) return json({ ok: false, error: "invalid_uuid" }, 400);
  const friendshipId = String(body.friendship_id || "");
  const action = String(body.action || "");
  if (!ENTITY_ID_RE.test(friendshipId) || !["accept", "decline", "block"].includes(action)) {
    return json({ ok: false, error: "requete_invalide" }, 400);
  }

  let record;
  try {
    record = await base44Get(env, "/entities/Friendship/" + friendshipId);
  } catch (e) {
    return json({ ok: false, error: "introuvable" }, 404);
  }
  if (!record || record.addressee_id !== uuid) {
    return json({ ok: false, error: "non_autorise" }, 403);
  }

  if (action === "decline") {
    await base44Delete(env, "/entities/Friendship/" + friendshipId);
    return json({ ok: true, removed: true });
  }

  const status = action === "accept" ? "accepted" : "blocked";
  await base44Patch(env, "/entities/Friendship/" + friendshipId, { status });
  return json({ ok: true, status });
}

async function handleFriendsRemove(request, env) {
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: "bad_json" }, 400); }

  const uuid = requireUuid(body);
  if (!uuid) return json({ ok: false, error: "invalid_uuid" }, 400);
  const friendshipId = String(body.friendship_id || "");
  if (!ENTITY_ID_RE.test(friendshipId)) return json({ ok: false, error: "requete_invalide" }, 400);

  let record;
  try {
    record = await base44Get(env, "/entities/Friendship/" + friendshipId);
  } catch (e) {
    return json({ ok: false, error: "introuvable" }, 404);
  }
  if (!record || (record.requester_id !== uuid && record.addressee_id !== uuid)) {
    return json({ ok: false, error: "non_autorise" }, 403);
  }

  await base44Delete(env, "/entities/Friendship/" + friendshipId);
  return json({ ok: true, removed: true });
}

async function handleFriendsList(request, env) {
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: "bad_json" }, 400); }

  const uuid = requireUuid(body);
  if (!uuid) return json({ ok: false, error: "invalid_uuid" }, 400);

  let asRequester, asAddressee;
  try {
    asRequester = await base44Get(env, "/entities/Friendship", { requester_id: uuid });
    asAddressee = await base44Get(env, "/entities/Friendship", { addressee_id: uuid });
  } catch (e) {
    console.error("friends/list:", e.message);
    return json({ ok: false, error: "backend_unreachable" }, 502);
  }

  /* L'appelant ne connait pas forcement son propre UUID cote interface (il
     ne quitte jamais le processus principal) : chaque enregistrement est
     enrichi du point de vue de l'appelant pour eviter d'avoir a le deviner
     entre requester_* et addressee_*. */
  const withOther = (f) => Object.assign({}, f, {
    other_uuid: f.requester_id === uuid ? f.addressee_id : f.requester_id,
    other_pseudo: f.requester_id === uuid ? f.addressee_pseudo : f.requester_pseudo,
  });

  const all = [...(asRequester || []), ...(asAddressee || [])].map(withOther);
  const friends = all.filter((f) => f.status === "accepted");
  const incoming = all.filter((f) => f.status === "pending" && f.addressee_id === uuid);
  const outgoing = all.filter((f) => f.status === "pending" && f.requester_id === uuid);

  return json({ ok: true, friends, incoming, outgoing });
}

/* ------------------------------------------------------------------------
 * Portefeuille (Ever Coins)
 * ------------------------------------------------------------------------
 *
 * Meme raisonnement que pour les amis : pas de compte Base44 par joueur, donc
 * le portefeuille est trouve/cree a partir de l'UUID Minecraft, pas d'une
 * session Base44.
 *
 * Ce relais ne remplace pas encore le portefeuille local (core/CurrencyManager.js) :
 * rien dans le launcher n'appelle encore /wallet/credit ou /wallet/debit. Le
 * brancher pour de vrai suppose de deplacer en meme temps l'achat en boutique
 * (debit + attribution du cosmetique sont une seule operation atomique cote
 * launcher aujourd'hui) sous peine d'avoir deux soldes qui divergent — prevu
 * avec la connexion des cosmetiques, pas avant.
 */

const MAX_BALANCE = 1e12;
const TX_TYPES = new Set(["purchase", "reward", "transfer", "refund", "admin_adjustment", "signup_bonus"]);
const CURRENCIES = new Set(["coins", "money"]);

async function findOrCreateWallet(env, uuid, pseudo) {
  const records = await base44Get(env, "/entities/PlayerWallet", { user_id: uuid });
  if (Array.isArray(records) && records.length) return records[0];
  return base44Post(env, "/entities/PlayerWallet", {
    user_id: uuid,
    user_pseudo: pseudo || "",
    coins: 0,
    money: 0,
  });
}

async function handleWalletGet(request, env) {
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: "bad_json" }, 400); }

  const uuid = requireUuid(body);
  if (!uuid) return json({ ok: false, error: "invalid_uuid" }, 400);
  const pseudo = String(body.pseudo || "").slice(0, 32);

  let wallet;
  try {
    wallet = await findOrCreateWallet(env, uuid, pseudo);
  } catch (e) {
    console.error("wallet/get:", e.message);
    return json({ ok: false, error: "backend_unreachable" }, 502);
  }

  return json({ ok: true, coins: wallet.coins || 0, money: wallet.money || 0 });
}

function parseWalletTxBody(body) {
  const uuid = requireUuid(body);
  const amount = Number(body.amount);
  const currency = String(body.currency || "coins");
  const type = String(body.type || "");
  if (!uuid || !Number.isFinite(amount) || amount <= 0) return null;
  if (!CURRENCIES.has(currency) || !TX_TYPES.has(type)) return null;
  return {
    uuid,
    pseudo: String(body.pseudo || "").slice(0, 32),
    amount: Math.floor(amount),
    currency,
    type,
    description: String(body.description || "").slice(0, 200),
  };
}

async function handleWalletCredit(request, env) {
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: "bad_json" }, 400); }

  const tx = parseWalletTxBody(body);
  if (!tx) return json({ ok: false, error: "requete_invalide" }, 400);

  let wallet;
  try {
    wallet = await findOrCreateWallet(env, tx.uuid, tx.pseudo);
  } catch (e) {
    console.error("wallet/credit:", e.message);
    return json({ ok: false, error: "backend_unreachable" }, 502);
  }

  const before = wallet[tx.currency] || 0;
  const after = before + tx.amount;
  if (after > MAX_BALANCE) {
    return json({ ok: false, error: "plafond_atteint", [tx.currency]: before }, 400);
  }

  await base44Patch(env, "/entities/PlayerWallet/" + wallet.id, { [tx.currency]: after });
  await base44Post(env, "/entities/CoinTransaction", {
    user_id: tx.uuid,
    user_pseudo: tx.pseudo,
    amount: tx.amount,
    currency: tx.currency,
    type: tx.type,
    description: tx.description,
  });

  return json({ ok: true, [tx.currency]: after });
}

async function handleWalletDebit(request, env) {
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: "bad_json" }, 400); }

  const tx = parseWalletTxBody(body);
  if (!tx) return json({ ok: false, error: "requete_invalide" }, 400);

  let wallet;
  try {
    wallet = await findOrCreateWallet(env, tx.uuid, tx.pseudo);
  } catch (e) {
    console.error("wallet/debit:", e.message);
    return json({ ok: false, error: "backend_unreachable" }, 502);
  }

  const before = wallet[tx.currency] || 0;
  if (before < tx.amount) {
    return json({ ok: false, error: "solde_insuffisant", missing: tx.amount - before, [tx.currency]: before }, 409);
  }
  const after = before - tx.amount;

  await base44Patch(env, "/entities/PlayerWallet/" + wallet.id, { [tx.currency]: after });
  await base44Post(env, "/entities/CoinTransaction", {
    user_id: tx.uuid,
    user_pseudo: tx.pseudo,
    amount: -tx.amount,
    currency: tx.currency,
    type: tx.type,
    description: tx.description,
  });

  return json({ ok: true, [tx.currency]: after });
}

/* ------------------------------------------------------------------------
 * Boutique (possession des cosmetiques)
 * ------------------------------------------------------------------------
 *
 * L'achat est la seule operation qui touche a la fois au portefeuille et a
 * la possession : elles doivent reussir ou echouer ensemble, sinon un
 * joueur peut payer sans rien recevoir (ou l'inverse). Le prix vient du
 * catalogue importe plus haut, jamais du client — un client modifie qui
 * enverrait un prix bas ne changerait rien, le relais ignore purement et
 * simplement ce champ.
 */

async function handleShopBuy(request, env) {
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: "bad_json" }, 400); }

  const uuid = requireUuid(body);
  if (!uuid) return json({ ok: false, error: "invalid_uuid" }, 400);
  const pseudo = String(body.pseudo || "").slice(0, 32);
  const cosmeticId = String(body.cosmetic_id || "");

  const item = CATALOG_BY_ID.get(cosmeticId);
  if (!item) return json({ ok: false, error: "piece_inconnue" }, 404);

  let already;
  try {
    already = await base44Get(env, "/entities/PlayerCosmetic", { user_id: uuid, cosmetic_id: item.id });
  } catch (e) {
    console.error("shop/buy:", e.message);
    return json({ ok: false, error: "backend_unreachable" }, 502);
  }
  if (Array.isArray(already) && already.length) {
    return json({ ok: false, error: "deja_possede" }, 409);
  }

  const wallet = await findOrCreateWallet(env, uuid, pseudo);
  const before = wallet.coins || 0;
  if (before < item.price) {
    return json({ ok: false, error: "solde_insuffisant", missing: item.price - before, coins: before }, 409);
  }
  const after = before - item.price;

  await base44Patch(env, "/entities/PlayerWallet/" + wallet.id, { coins: after });
  await base44Post(env, "/entities/CoinTransaction", {
    user_id: uuid, user_pseudo: pseudo, amount: -item.price, currency: "coins",
    type: "purchase", description: "achat " + item.id,
  });

  try {
    await base44Post(env, "/entities/PlayerCosmetic", {
      user_id: uuid, user_pseudo: pseudo, cosmetic_id: item.id, acquired_at: new Date().toISOString(),
    });
  } catch (e) {
    // Attribution impossible apres un debit reussi : on rend les coins,
    // exactement comme le fait la version locale (core/ShopManager.js).
    console.error("shop/buy grant:", e.message);
    await base44Patch(env, "/entities/PlayerWallet/" + wallet.id, { coins: before });
    await base44Post(env, "/entities/CoinTransaction", {
      user_id: uuid, user_pseudo: pseudo, amount: item.price, currency: "coins",
      type: "refund", description: "annulation achat " + item.id,
    });
    return json({ ok: false, error: "achat_echoue_rembourse" }, 502);
  }

  return json({ ok: true, item, coins: after });
}

async function handleShopOwned(request, env) {
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: "bad_json" }, 400); }

  const uuid = requireUuid(body);
  if (!uuid) return json({ ok: false, error: "invalid_uuid" }, 400);

  let records;
  try {
    records = await base44Get(env, "/entities/PlayerCosmetic", { user_id: uuid });
  } catch (e) {
    console.error("shop/owned:", e.message);
    return json({ ok: false, error: "backend_unreachable" }, 502);
  }

  const owned = Array.isArray(records) ? records.map((r) => r.cosmetic_id) : [];
  return json({ ok: true, owned });
}

/* ------------------------------------------------------------------------
 * Presence (badge EverGreen dans le TAB)
 * ------------------------------------------------------------------------
 *
 * Contrairement a tout ce qui precede, ceci n'est PAS stocke dans Base44 :
 * la presence est par nature ephemere (voir api/server.js, dont ce relais
 * reprend exactement le protocole /v1/presence + /v1/check pour rester
 * compatible avec core/ApiManager.js et le mod Java sans y toucher). Une
 * entree qui ne survit pas quelques dizaines de secondes n'a pas sa place
 * dans une base persistante. Cloudflare KV, avec `expirationTtl`, fait
 * exactement ce que faisait la Map en memoire de api/server.js — sauf que
 * KV est partage entre tous les joueurs plutot que local a un seul
 * launcher.
 *
 * Non authentifie, comme l'original : n'importe qui peut annoncer
 * n'importe quel UUID. L'enjeu se limite a une icone decorative ; rien
 * d'autre ne doit jamais reposer sur cette presence.
 */

const PRESENCE_TTL_SEC = 90;
const PRESENCE_NAME_RE = /^[A-Za-z0-9_]{3,16}$/;

function presenceKey(uuid) {
  return "p:" + uuid;
}

async function handlePresenceAnnounce(request, env) {
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: "bad_json" }, 400); }

  const uuid = String(body.uuid || "").trim().toLowerCase();
  const name = String(body.name || "");
  const version = String(body.version || "").slice(0, 24);
  const server = String(body.server || "").slice(0, 255).trim().toLowerCase().replace(/:25565$/, "");

  if (!UUID_RE.test(uuid)) return json({ ok: false, error: "invalid_uuid" }, 400);
  if (!PRESENCE_NAME_RE.test(name)) return json({ ok: false, error: "invalid_name" }, 400);

  await env.PRESENCE.put(presenceKey(uuid), JSON.stringify({ uuid, name, version, server, seen: Date.now() }), {
    expirationTtl: PRESENCE_TTL_SEC,
  });

  return json({ ok: true, ttl: PRESENCE_TTL_SEC });
}

async function handlePresenceDepart(request, env) {
  const url = new URL(request.url);
  const uuid = String(url.searchParams.get("uuid") || "").trim().toLowerCase();
  if (!UUID_RE.test(uuid)) return json({ ok: false, error: "invalid_uuid" }, 400);
  await env.PRESENCE.delete(presenceKey(uuid));
  return json({ ok: true, removed: true });
}

/* Cap volontairement plus bas que les 500 de l'API locale : chaque UUID
   demande une lecture KV separee (pas de lecture groupee native), et la
   liste des joueurs d'un serveur Minecraft reel ne s'approche jamais de
   100. */
const PRESENCE_CHECK_MAX = 100;

async function handlePresenceCheck(request, env) {
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: "bad_json" }, 400); }

  const asked = Array.isArray(body.uuids) ? body.uuids.slice(0, PRESENCE_CHECK_MAX) : [];
  const valid = asked.map((u) => String(u).trim().toLowerCase()).filter((u) => UUID_RE.test(u));

  const found = await Promise.all(valid.map(async (u) => {
    const v = await env.PRESENCE.get(presenceKey(u));
    return v ? u : null;
  }));
  const users = found.filter(Boolean);

  return json({ count: users.length, users });
}

async function handlePresenceHealth(request, env) {
  return json({ ok: true, persistence: "Cloudflare KV, ttl " + PRESENCE_TTL_SEC + "s" });
}

const ROUTES = {
  "/check-license": { POST: handleCheckLicense },
  "/friends/request": { POST: handleFriendsRequest },
  "/friends/respond": { POST: handleFriendsRespond },
  "/friends/remove": { POST: handleFriendsRemove },
  "/friends/list": { POST: handleFriendsList },
  "/wallet/get": { POST: handleWalletGet },
  "/wallet/credit": { POST: handleWalletCredit },
  "/wallet/debit": { POST: handleWalletDebit },
  "/shop/buy": { POST: handleShopBuy },
  "/shop/owned": { POST: handleShopOwned },
  "/v1/presence": { POST: handlePresenceAnnounce, DELETE: handlePresenceDepart },
  "/v1/check": { POST: handlePresenceCheck },
  "/v1/health": { GET: handlePresenceHealth },
};

export default {
  async fetch(request, env, ctx) {
    if (request.method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders() });
    }

    const url = new URL(request.url);
    const route = ROUTES[url.pathname];
    if (!route) {
      return json({ ok: false, error: "not_found" }, 404);
    }
    const handler = route[request.method];
    if (!handler) {
      return json({ ok: false, error: "method_not_allowed" }, 405);
    }

    try {
      return await handler(request, env, ctx);
    } catch (e) {
      console.error(url.pathname + ":", e.message);
      return json({ ok: false, error: "backend_unreachable" }, 502);
    }
  },
};
