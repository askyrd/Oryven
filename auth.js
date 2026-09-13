/**
 * EverGreen Client - Authentification Microsoft / Xbox Live / Minecraft
 * Flux OAuth 2.0 "device code" complet.
 *
 * Chaine complete :
 *   1. Device code      -> login.microsoftonline.com/consumers
 *   2. Polling du token -> access_token + refresh_token Microsoft
 *   3. Xbox Live (XBL)  -> user.auth.xboxlive.com
 *   4. XSTS             -> xsts.auth.xboxlive.com
 *   5. Minecraft        -> api.minecraftservices.com/authentication/login_with_xbox
 *   6. Entitlements     -> verifie que le compte possede le jeu
 *   7. Profil           -> pseudo, UUID, skin
 */

const https = require("https");
const { URL } = require("url");

const SCOPE = "XboxLive.signin offline_access";
const MS_BASE = "https://login.microsoftonline.com/consumers/oauth2/v2.0";

/* ------------------------------------------------------------------ */
/* Utilitaires HTTP                                                     */
/* ------------------------------------------------------------------ */

function request(urlStr, { method = "GET", headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const opts = {
      hostname: u.hostname,
      path: u.pathname + u.search,
      method,
      headers: Object.assign({ "Accept": "application/json" }, headers),
    };
    const req = https.request(opts, (res) => {
      let data = "";
      res.setEncoding("utf8");
      res.on("data", (c) => (data += c));
      res.on("end", () => {
        let json = null;
        try { json = data ? JSON.parse(data) : {}; } catch (e) { json = { _raw: data }; }
        resolve({ status: res.statusCode, body: json });
      });
    });
    req.on("error", reject);
    req.setTimeout(20000, () => { req.destroy(new Error("Delai depasse")); });
    if (body) req.write(body);
    req.end();
  });
}

function postForm(url, params) {
  const body = new URLSearchParams(params).toString();
  return request(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "Content-Length": Buffer.byteLength(body),
    },
    body,
  });
}

function postJson(url, obj, extraHeaders = {}) {
  const body = JSON.stringify(obj);
  return request(url, {
    method: "POST",
    headers: Object.assign({
      "Content-Type": "application/json",
      "Content-Length": Buffer.byteLength(body),
    }, extraHeaders),
    body,
  });
}

/** GET JSON. Rend le corps analyse, ou leve si le code n'est pas 200. */
async function getJson(url, extraHeaders = {}) {
  const res = await request(url, { method: "GET", headers: extraHeaders });
  if (res.status !== 200) throw new Error("HTTP " + res.status + " sur " + url);
  return res.body;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ------------------------------------------------------------------ */
/* Etape 1 : demande du code appareil                                   */
/* ------------------------------------------------------------------ */

async function requestDeviceCode(clientId) {
  const res = await postForm(MS_BASE + "/devicecode", {
    client_id: clientId,
    scope: SCOPE,
  });

  if (res.status !== 200 || !res.body.device_code) {
    const d = res.body || {};
    if (d.error === "unauthorized_client" || d.error === "invalid_client") {
      throw new Error(
        "Client ID refuse par Microsoft. Verifie que l'application Azure existe, " +
        "qu'elle accepte les comptes Microsoft personnels, et qu'une plateforme " +
        "\"Mobile and desktop applications\" est configuree."
      );
    }
    throw new Error(d.error_description || d.error || "Impossible d'obtenir un code appareil.");
  }

  return {
    deviceCode: res.body.device_code,
    userCode: res.body.user_code,
    verificationUri: res.body.verification_uri,
    expiresIn: res.body.expires_in || 900,
    interval: (res.body.interval || 5) * 1000,
  };
}

/* ------------------------------------------------------------------ */
/* Etape 2 : polling jusqu'a validation par l'utilisateur               */
/* ------------------------------------------------------------------ */

async function pollForToken(clientId, dc, onTick, shouldCancel) {
  const deadline = Date.now() + dc.expiresIn * 1000;
  let interval = dc.interval;

  while (Date.now() < deadline) {
    if (shouldCancel && shouldCancel()) throw new Error("Connexion annulee.");

    await sleep(interval);
    if (onTick) onTick(Math.max(0, Math.round((deadline - Date.now()) / 1000)));

    const res = await postForm(MS_BASE + "/token", {
      grant_type: "urn:ietf:params:oauth:grant-type:device_code",
      client_id: clientId,
      device_code: dc.deviceCode,
    });

    if (res.status === 200 && res.body.access_token) {
      return {
        accessToken: res.body.access_token,
        refreshToken: res.body.refresh_token,
      };
    }

    const err = res.body && res.body.error;
    if (err === "authorization_pending") continue;
    if (err === "slow_down") { interval += 5000; continue; }
    if (err === "authorization_declined") throw new Error("Connexion refusee dans le navigateur.");
    if (err === "expired_token") throw new Error("Le code a expire. Relance la connexion.");
    if (err === "bad_verification_code") throw new Error("Code de verification invalide.");
    if (err) throw new Error(res.body.error_description || err);
  }

  throw new Error("Delai depasse : le code n'a pas ete valide a temps.");
}

/* ------------------------------------------------------------------ */
/* Etape 3 : authentification Xbox Live                                 */
/* ------------------------------------------------------------------ */

async function authXBL(msAccessToken) {
  const res = await postJson("https://user.auth.xboxlive.com/user/authenticate", {
    Properties: {
      AuthMethod: "RPS",
      SiteName: "user.auth.xboxlive.com",
      RpsTicket: "d=" + msAccessToken,
    },
    RelyingParty: "http://auth.xboxlive.com",
    TokenType: "JWT",
  }, { "x-xbl-contract-version": "1" });

  if (res.status !== 200 || !res.body.Token) {
    throw new Error("Authentification Xbox Live echouee (HTTP " + res.status + ").");
  }

  return {
    token: res.body.Token,
    uhs: res.body.DisplayClaims.xui[0].uhs,
  };
}

/* ------------------------------------------------------------------ */
/* Etape 4 : jeton XSTS                                                 */
/* ------------------------------------------------------------------ */

async function authXSTS(xblToken) {
  const res = await postJson("https://xsts.auth.xboxlive.com/xsts/authorize", {
    Properties: {
      SandboxId: "RETAIL",
      UserTokens: [xblToken],
    },
    RelyingParty: "rp://api.minecraftservices.com/",
    TokenType: "JWT",
  }, { "x-xbl-contract-version": "1" });

  if (res.status === 401 && res.body && res.body.XErr) {
    const codes = {
      2148916233: "Ce compte Microsoft n'a pas de profil Xbox. Cree-en un sur xbox.com puis reessaie.",
      2148916235: "Le Xbox Live n'est pas disponible dans le pays de ce compte.",
      2148916236: "Ce compte necessite une verification d'adulte.",
      2148916237: "Ce compte necessite une verification d'adulte.",
      2148916238: "Compte enfant : il doit etre rattache a une famille par un adulte.",
    };
    throw new Error(codes[res.body.XErr] || ("Xbox a refuse la connexion (code " + res.body.XErr + ")."));
  }

  if (res.status !== 200 || !res.body.Token) {
    throw new Error("Obtention du jeton XSTS echouee (HTTP " + res.status + ").");
  }

  return {
    token: res.body.Token,
    uhs: res.body.DisplayClaims.xui[0].uhs,
  };
}

/* ------------------------------------------------------------------ */
/* Etape 5 : jeton Minecraft                                            */
/* ------------------------------------------------------------------ */

async function loginMinecraft(uhs, xstsToken) {
  const res = await postJson("https://api.minecraftservices.com/authentication/login_with_xbox", {
    identityToken: "XBL3.0 x=" + uhs + ";" + xstsToken,
  });

  if (res.status === 403) {
    throw new Error(
      "L'API Minecraft refuse cette application (403). Ton application Azure n'a pas encore " +
      "recu l'autorisation de Microsoft. Remplis le formulaire sur aka.ms/AppRegInfo et attends la validation."
    );
  }
  if (res.status !== 200 || !res.body.access_token) {
    throw new Error("Connexion aux services Minecraft echouee (HTTP " + res.status + ").");
  }

  return {
    token: res.body.access_token,
    expiresAt: Date.now() + (res.body.expires_in || 86400) * 1000,
  };
}

/* ------------------------------------------------------------------ */
/* Etape 6 : verification de possession du jeu                          */
/* ------------------------------------------------------------------ */

async function checkEntitlements(mcToken) {
  const res = await request("https://api.minecraftservices.com/entitlements/mcstore", {
    headers: { Authorization: "Bearer " + mcToken },
  });
  if (res.status !== 200) return true; // non bloquant
  const items = res.body.items || [];
  return items.length > 0;
}

/* ------------------------------------------------------------------ */
/* Etape 7 : profil du joueur                                           */
/* ------------------------------------------------------------------ */

async function fetchProfile(mcToken) {
  const res = await request("https://api.minecraftservices.com/minecraft/profile", {
    headers: { Authorization: "Bearer " + mcToken },
  });

  if (res.status === 404) {
    throw new Error(
      "Aucun profil Minecraft sur ce compte. Si tu joues via le Game Pass, " +
      "lance une fois le launcher officiel pour definir ton pseudo."
    );
  }
  if (res.status !== 200 || !res.body.id) {
    throw new Error("Recuperation du profil echouee (HTTP " + res.status + ").");
  }

  const raw = res.body.id;
  const dashed = raw.length === 32
    ? raw.slice(0, 8) + "-" + raw.slice(8, 12) + "-" + raw.slice(12, 16) + "-" + raw.slice(16, 20) + "-" + raw.slice(20)
    : raw;

  let skinUrl = null;
  if (Array.isArray(res.body.skins)) {
    const active = res.body.skins.find((s) => s.state === "ACTIVE") || res.body.skins[0];
    /* Mojang rend ces adresses en http. La politique de securite de
       l'interface n'autorise que https pour ce domaine, si bien que l'image
       ne chargeait pas, que TextureLoader rejetait, et que l'apercu 3D
       annoncait « indisponible sur cet appareil » — en accusant le materiel
       du joueur pour une question de protocole.
       textures.minecraft.net sert le meme fichier en https ; on y bascule,
       ce qui evite au passage de telecharger un skin en clair. */
    if (active && active.url) skinUrl = String(active.url).replace(/^http:\/\//i, "https://");
  }

  return {
    name: res.body.name,
    uuid: dashed,
    uuidRaw: raw,
    skins: res.body.skins || [],
    capes: res.body.capes || [],
    skinUrl,
    avatarUrl: "https://crafatar.com/avatars/" + dashed + "?size=96&overlay",
  };
}

/* ------------------------------------------------------------------ */
/* Enchainement complet                                                 */
/* ------------------------------------------------------------------ */

async function completeFromMicrosoftToken(msTokens) {
  const xbl = await authXBL(msTokens.accessToken);
  const xsts = await authXSTS(xbl.token);
  const mc = await loginMinecraft(xsts.uhs, xsts.token);

  const owns = await checkEntitlements(mc.token);
  if (!owns) {
    throw new Error("Ce compte Microsoft ne possede pas Minecraft: Java Edition.");
  }

  const profile = await fetchProfile(mc.token);

  return {
    profile,
    mcToken: mc.token,
    mcExpiresAt: mc.expiresAt,
    refreshToken: msTokens.refreshToken,
  };
}

/**
 * Lance la connexion complete.
 * onCode({ userCode, verificationUri, expiresIn }) est appele des que le code est pret.
 * onTick(secondesRestantes) est appele a chaque tentative.
 */
async function login(clientId, { onCode, onTick, shouldCancel } = {}) {
  if (!clientId || clientId.trim().length < 10) {
    throw new Error("Aucun Client ID Azure configure. Renseigne-le dans les Options.");
  }
  const dc = await requestDeviceCode(clientId.trim());
  if (onCode) onCode(dc);
  const msTokens = await pollForToken(clientId.trim(), dc, onTick, shouldCancel);
  return completeFromMicrosoftToken(msTokens);
}

/**
 * Rafraichit une session a partir du refresh_token stocke.
 */
async function refresh(clientId, refreshToken) {
  if (!clientId || !refreshToken) throw new Error("Session introuvable.");

  const res = await postForm(MS_BASE + "/token", {
    grant_type: "refresh_token",
    client_id: clientId.trim(),
    refresh_token: refreshToken,
    scope: SCOPE,
  });

  if (res.status !== 200 || !res.body.access_token) {
    throw new Error("Session expiree, reconnexion necessaire.");
  }

  return completeFromMicrosoftToken({
    accessToken: res.body.access_token,
    refreshToken: res.body.refresh_token || refreshToken,
  });
}

/* ------------------------------------------------------------------ */
/* Licence EverGreen                                                    */
/* ------------------------------------------------------------------ */

/**
 * Adresse du relais de licence (Cloudflare Worker).
 *
 * Le launcher ne parle jamais a Base44 directement : la cle de service qui
 * lit la table des licences n'existe que cote relais, jamais dans ce
 * fichier ni dans quoi que ce soit livre au joueur. Voir
 * tools/license-worker/worker.js pour le detail de ce que fait ce relais.
 */
const LICENSE_RELAY_URL = "https://evergreen-license-relay.asevergreenstudio.workers.dev/check-license";

/**
 * Verifie la licence EverGreen d'un compte Microsoft.
 *
 * L'UUID n'est plus envoye : le relais le derive lui-meme du jeton Minecraft,
 * en le faisant valider par Mojang. Un UUID declare par le client ne prouvait
 * rien — n'importe qui pouvait interroger la licence d'autrui, et surtout
 * faire ecrire au journal des connexions une entree au nom d'un autre joueur,
 * ce qui detournait ensuite ses demandes d'ami.
 *
 * Volontairement strict par defaut : une erreur reseau ou un relais
 * injoignable renvoie licensed=false, pas un passage en silence. Si on ne
 * peut pas verifier, on ne peut pas non plus garantir que la licence est
 * valide.
 */
async function checkLicense(accessToken) {
  if (!accessToken) {
    return { ok: false, licensed: false, error: "Session Microsoft absente." };
  }
  try {
    const res = await postJson(LICENSE_RELAY_URL, {}, bearer(accessToken));
    if (res.status === 401) {
      return { ok: false, licensed: false, status: "signed_out",
               error: "Session Microsoft expiree, reconnecte-toi." };
    }
    /* 503 : le relais n'a PAS pu joindre Mojang pour verifier le jeton. La
       session du joueur est peut-etre parfaitement valide — lui conseiller
       de se reconnecter l'enverrait refaire une connexion qui ne changera
       rien, puis retomber sur le meme ecran. Le dire tel quel est plus
       utile, et surtout plus vrai. */
    if (res.status === 503 && res.body && res.body.error === "verification_indisponible") {
      const amont = res.body.amont ? " (Mojang a repondu " + res.body.amont + ")" : "";
      return {
        ok: false, licensed: false, status: "relais_aveugle",
        error: "Le service EverGreen n'arrive pas a verifier ta session aupres de Mojang"
             + amont + ". Ce n'est pas ta connexion : se reconnecter n'y changera rien.",
      };
    }
    if (res.status !== 200 || !res.body || res.body.ok !== true) {
      return { ok: false, licensed: false, error: "Verification de licence indisponible." };
    }
    /* `status` dit POURQUOI l'acces est refuse — « pending » (demande
       enregistree, en attente d'un administrateur) ou « expired ». Les deux
       n'appellent pas la meme reaction du joueur, et un refus indifferencie
       le laisse sans rien a faire. Absent d'un relais plus ancien : on
       retombe alors sur « pending », le cas de loin le plus frequent. */
    return {
      ok: true,
      licensed: !!res.body.licensed,
      status: res.body.status || (res.body.licensed ? "active" : "pending"),
      licence: res.body.licence || null,
      motif: res.body.motif || null,          // motif du bannissement
      admin: res.body.admin === true,         // autorise le mode hors-ligne
    };
  } catch (e) {
    return { ok: false, licensed: false, error: "Verification de licence indisponible : " + e.message };
  }
}

/**
 * En-tete d'autorisation pour le relais.
 *
 * Le jeton Minecraft est la seule chose qu'un joueur possede et qu'il est
 * seul a posseder : c'est ce qui prouve son identite au relais, la ou un
 * UUID — public — ne prouvait rien.
 */
/* ------------------------------------------------------------------ */
/* Preuve d'identite par certificat Mojang                              */
/* ------------------------------------------------------------------ */

const RELAY_BASE = LICENSE_RELAY_URL.replace(/\/check-license$/, "");
const CERT_URL = "https://api.minecraftservices.com/player/certificates";
const PROFIL_URL = "https://sessionserver.mojang.com/session/minecraft/profile/";

/**
 * Echange le jeton Minecraft contre une session de relais.
 *
 * Pourquoi ce detour. Le relais etablissait l'identite en presentant le
 * jeton du joueur a Mojang. Depuis le 13/09/2026, Mojang rend 403 et une
 * page HTML a toute requete venue d'un Worker Cloudflare — verifie hote par
 * hote avec /v1/joignable, et confirme par comparaison : la meme requete
 * depuis cette machine rend 401 et du JSON. Le relais ne peut donc plus
 * rien demander a Mojang.
 *
 * Le launcher, lui, le joint sans difficulte. C'est donc LUI qui rassemble
 * les pieces, et le relais se contente de verifier des signatures avec les
 * cles publiques de Mojang qu'il embarque :
 *
 *   1. un defi tire au sort par le relais, qui interdit le rejeu ;
 *   2. le certificat delivre par Mojang, qui atteste que notre cle publique
 *      appartient bien a notre UUID ;
 *   3. la signature de ce defi par la cle privee, qui prouve la possession ;
 *   4. la propriete « textures » du profil, signee par Mojang, qui lie
 *      l'UUID au pseudo — le certificat ne couvre pas le pseudo, et le
 *      relais s'en sert partout.
 *
 * Rien de secret ne quitte la machine : la cle privee sert a signer, elle
 * n'est jamais transmise.
 */
async function obtenirSessionRelais(mcToken, uuid) {
  const crypto = require("crypto");

  const d = await postJson(RELAY_BASE + "/v1/defi", {});
  if (d.status !== 200 || !d.body || !d.body.defi) {
    throw new Error("Le relais n'a pas delivre de defi (HTTP " + d.status + ").");
  }
  const defi = d.body.defi;

  const c = await postJson(CERT_URL, {}, bearer(mcToken));
  if (c.status !== 200 || !c.body || !c.body.keyPair) {
    throw new Error("Mojang n'a pas delivre de certificat (HTTP " + c.status + ").");
  }
  const cert = c.body;

  /* Le profil signe est public : pas d'en-tete d'autorisation, et
     `unsigned=false` est indispensable — sans lui Mojang renvoie le profil
     SANS signature, donc sans rien de verifiable. */
  const sansTirets = String(uuid).replace(/-/g, "");
  const pr = await request(PROFIL_URL + sansTirets + "?unsigned=false", { method: "GET" });
  if (pr.status !== 200 || !pr.body) {
    throw new Error("Profil signe introuvable (HTTP " + pr.status + ").");
  }
  const propriete = (pr.body.properties || [])
    .find((x) => x && x.name === "textures" && x.signature);
  if (!propriete) throw new Error("Le profil rendu par Mojang n'est pas signe.");

  const signeur = crypto.createSign("RSA-SHA256");
  signeur.update(defi);
  const signatureDefi = signeur.sign(cert.keyPair.privateKey, "base64");

  const r = await postJson(RELAY_BASE + "/v1/session", {
    defi,
    uuid,
    expiresAt: cert.expiresAt,
    publicKey: cert.keyPair.publicKey,
    signatureMojang: cert.publicKeySignatureV2,
    signatureDefi,
    profil: { value: propriete.value, signature: propriete.signature },
  });

  if (r.status !== 200 || !r.body || !r.body.token) {
    const motif = r.body && (r.body.motif || r.body.error) || ("HTTP " + r.status);
    throw new Error("Preuve refusee par le relais : " + motif + ".");
  }
  return { token: r.body.token, ttl: r.body.ttl, uuid: r.body.uuid, name: r.body.name };
}

function bearer(accessToken) {
  return { Authorization: "Bearer " + accessToken };
}

module.exports = {
  login, refresh, checkLicense, obtenirSessionRelais,
  postJson, getJson, bearer,
};
