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

const BASE44_BASE_URL =
  "https://preview--splendid-cloud-node-core.base44.app/api/apps/6a8c0e2378a8b69db89af254";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function corsHeaders() {
  return {
    // Le launcher n'est pas une page web : pas d'origine de navigateur a
    // restreindre, et aucun cookie/identifiant n'est jamais envoye ici.
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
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

export default {
  async fetch(request, env, ctx) {
    if (request.method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders() });
    }

    const url = new URL(request.url);
    if (url.pathname !== "/check-license") {
      return json({ ok: false, error: "not_found" }, 404);
    }
    if (request.method !== "POST") {
      return json({ ok: false, error: "method_not_allowed" }, 405);
    }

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
  },
};
