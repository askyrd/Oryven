/**
 * Oryven Client - Authentification Microsoft / Xbox Live / Minecraft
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

/* Echeance globale d'une requete, corps compris. `req.setTimeout` ne mesure
   que l'inactivite du socket : un serveur qui distille un octet de temps en
   temps la repoussait indefiniment. */
const ECHEANCE_REQUETE_MS = 60000;
/* Aucune reponse legitime de Microsoft, Mojang ou du relais n'approche
   cette taille : au-dela, on coupe plutot que d'accumuler en memoire. */
const TAILLE_REPONSE_MAX = 4 * 1024 * 1024;

function request(urlStr, { method = "GET", headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    /* Une seule issue, quelle que soit la combinaison d'evenements. */
    let regle = false;
    let echeance = null;
    const finir = (fn, v) => {
      if (regle) return;
      regle = true;
      if (echeance) clearTimeout(echeance);
      fn(v);
    };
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
      res.on("data", (c) => {
        data += c;
        if (data.length > TAILLE_REPONSE_MAX) {
          req.destroy(new Error("Reponse trop volumineuse"));
          finir(reject, new Error("Reponse trop volumineuse"));
        }
      });
      res.on("end", () => {
        let json = null;
        try { json = data ? JSON.parse(data) : {}; } catch (e) { json = { _raw: data }; }
        finir(resolve, { status: res.statusCode, body: json });
      });
      /* Connexion coupee PENDANT le corps : ni « end » ni l'erreur de la
         requete ne se produisent toujours, et la promesse restait pendante
         pour toujours (revue du 07/12/2026, B1). */
      res.on("aborted", () => finir(reject, new Error("Reponse interrompue")));
      res.on("error", (e) => finir(reject, e));
      res.on("close", () => finir(reject, new Error("Connexion fermee avant la fin de la reponse")));
    });
    req.on("error", (e) => finir(reject, e));
    req.setTimeout(20000, () => { req.destroy(new Error("Delai depasse")); });
    echeance = setTimeout(() => {
      req.destroy(new Error("Delai depasse"));
      finir(reject, new Error("Delai depasse"));
    }, ECHEANCE_REQUETE_MS);
    /* `body` peut etre un Buffer : le televersement d'un skin envoie du
       multipart binaire, et le convertir en texte corromprait le PNG. */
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

    /* Une coupure reseau passagere pendant l'attente ne doit pas annuler une
       connexion que le joueur est peut-etre en train de valider : on
       retentera au tour suivant, jusqu'a l'echeance du code. */
    let res;
    try {
      res = await postForm(MS_BASE + "/token", {
        grant_type: "urn:ietf:params:oauth:grant-type:device_code",
        client_id: clientId,
        device_code: dc.deviceCode,
      });
    } catch (e) {
      console.warn("Attente du code Microsoft : " + e.message + " — nouvel essai.");
      continue;
    }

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

  return { token: res.body.Token, uhs: uhsDe(res.body, "Xbox Live") };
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

  return { token: res.body.Token, uhs: uhsDe(res.body, "XSTS") };
}

/* L'identifiant d'utilisateur Xbox d'une reponse. Absent, on le dit en
   clair au lieu d'un « Cannot read properties of undefined ». */
function uhsDe(corps, etape) {
  const xui = corps && corps.DisplayClaims && corps.DisplayClaims.xui;
  const uhs = Array.isArray(xui) && xui[0] && xui[0].uhs;
  if (!uhs) throw new Error("Reponse " + etape + " incomplete (identifiant Xbox absent).");
  return uhs;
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
  /* La variante decide la largeur des bras — quatre pixels ou trois. Le jeu
     la deduit de l'UUID quand il n'a rien d'autre, ce qui est faux une fois
     sur deux ; Mojang, lui, la dit. Sans elle, l'apercu hors partie dessine
     un bras de la mauvaise largeur et decale tout le cote droit. */
  let variante = "classic";
  if (Array.isArray(res.body.skins)) {
    const active = res.body.skins.find((s) => s.state === "ACTIVE") || res.body.skins[0];
    if (active && active.variant) variante = String(active.variant).toLowerCase();
    /* Mojang rend ces adresses en http. La politique de securite de
       l'interface n'autorise que https pour ce domaine, si bien que l'image
       ne chargeait pas, que TextureLoader rejetait, et que l'apercu 3D
       annoncait « indisponible sur cet appareil » — en accusant le materiel
       du joueur pour une question de protocole.
       textures.minecraft.net sert le meme fichier en https ; on y bascule,
       ce qui evite au passage de telecharger un skin en clair. */
    if (active && active.url) skinUrl = httpsTexture(active.url);
  }

  return {
    name: res.body.name,
    uuid: dashed,
    uuidRaw: raw,
    skins: res.body.skins || [],
    capes: res.body.capes || [],
    skinUrl,
    variante,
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

  /* Possession et profil ne dependent que du jeton Minecraft : demandes
     ENSEMBLE, ils coutent un aller-retour au lieu de deux au demarrage.
     Le refus de possession reste prioritaire — un compte sans le jeu n'a
     souvent pas de profil, et c'est la possession qu'il faut annoncer. */
  const [owns, profil] = await Promise.allSettled([
    checkEntitlements(mc.token),
    fetchProfile(mc.token),
  ]);
  if (owns.status === "rejected") throw owns.reason;
  if (!owns.value) {
    throw new Error("Ce compte Microsoft ne possede pas Minecraft: Java Edition.");
  }
  if (profil.status === "rejected") throw profil.reason;
  const profile = profil.value;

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
 * site/plugins/oryven/src/Noyau/Relais.php pour le detail de ce que fait ce relais.
 */
const LICENSE_RELAY_URL = require("./core/Relais").url("/check-license");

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
async function checkLicense(accessToken, renouveler) {
  if (!accessToken) {
    return { ok: false, licensed: false, error: "Session Microsoft absente." };
  }
  try {
    let res = await postJson(LICENSE_RELAY_URL, {}, bearer(accessToken));
    /* 401 : la session du relais a expire ou ete revoquee. Si l'appelant
       sait en obtenir une neuve, on la demande UNE fois et on rejoue ; sinon
       le joueur restait « deconnecte » jusqu'au redemarrage du launcher
       (revue du 07/12/2026, H2). */
    if (res.status === 401 && typeof renouveler === "function") {
      const neuf = await renouveler(accessToken);
      if (neuf && neuf !== accessToken) {
        res = await postJson(LICENSE_RELAY_URL, {}, bearer(neuf));
      }
    }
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

  /* Les trois pieces de la preuve sont independantes : le defi du relais,
     le certificat de Mojang et le profil signe. Demandees ENSEMBLE, elles
     coutent un aller-retour au lieu de trois — c'etait la plus grosse part
     de l'attente au demarrage. Le defi vit deux minutes : largement assez.

     Le profil signe est public : pas d'en-tete d'autorisation, et
     `unsigned=false` est indispensable — sans lui Mojang renvoie le profil
     SANS signature, donc sans rien de verifiable. */
  const sansTirets = String(uuid).replace(/-/g, "");
  const [d, c, pr] = await Promise.all([
    postJson(RELAY_BASE + "/v1/defi", {}),
    postJson(CERT_URL, {}, bearer(mcToken)),
    request(PROFIL_URL + sansTirets + "?unsigned=false", { method: "GET" }),
  ]);

  if (d.status !== 200 || !d.body || !d.body.defi) {
    throw new Error("Le relais n'a pas delivre de defi (HTTP " + d.status + ").");
  }
  const defi = d.body.defi;
  /* La cle signe ici avec la meme cle de profil que le chat signe en jeu.
     On ne signe donc QUE la forme d'un defi du relais (d1.<base64url>.<hmac
     hex>, voir Jetons.php) : un relais compromis ne peut pas s'en servir
     pour faire signer autre chose au nom du joueur. Revue du 06/12/2026. */
  if (typeof defi !== "string" || defi.length > 512
      || !/^d1\.[A-Za-z0-9_-]+\.[0-9a-f]{64}$/.test(defi)) {
    throw new Error("Le relais a delivre un defi de forme inattendue.");
  }

  if (c.status !== 200 || !c.body || !c.body.keyPair) {
    throw new Error("Mojang n'a pas delivre de certificat (HTTP " + c.status + ").");
  }
  const cert = c.body;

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

/* ------------------------------------------------------------------ */
/* Skin et cape du compte Minecraft                                     */
/* ------------------------------------------------------------------ */

/*
 * Ces trois routes modifient le PROFIL REEL du joueur chez Mojang, pas un
 * reglage du launcher. Ce qu'on y envoie se voit sur tous les serveurs, dans
 * tous les launchers, et remplace ce qui s'y trouvait.
 *
 * D'ou deux precautions qui ne sont pas de la politesse :
 *
 *   - le PNG est verifie ICI avant de partir (voir `verifierSkinPng`). Mojang
 *     refuse un fichier mal forme, mais avec un message que personne ne
 *     rattache a « mon image faisait 128 pixels de haut » ;
 *   - le motif d'un refus est rendu tel quel. « HTTP 400 » ne dit pas si le
 *     jeton a expire ou si l'image ne convient pas, et ces deux-la appellent
 *     des gestes opposes.
 */

const MC_PROFILE = "https://api.minecraftservices.com/minecraft/profile";

/**
 * Force le https sur une URL de texture Mojang.
 *
 * Mojang rend ses URL de skin et de cape en **http**, et la politique de
 * securite du launcher ne laisse passer que https pour ce domaine. Une URL
 * en http est donc bloquee par la page : l'image n'arrive jamais, l'apercu
 * reste noir, et rien n'apparait dans aucun journal cote application.
 *
 * Le chemin de connexion faisait deja cette correction, en une ligne, au
 * milieu d'une autre fonction. L'ecran Skins, ecrit plus tard, ne la faisait
 * pas — et son apercu est reste noir. Une regle appliquee a un seul endroit
 * n'est pas une regle ; elle attend le prochain appelant.
 */
function httpsTexture(url) {
  return url ? String(url).replace(/^http:\/\//i, "https://") : null;
}

/** Profil Minecraft complet : skin actif, variante, capes possedees. */
async function profilMinecraft(mcToken) {
  const res = await request(MC_PROFILE, { method: "GET", headers: bearer(mcToken) });
  if (res.status !== 200) {
    throw new Error("Profil Minecraft refuse (HTTP " + res.status + ").");
  }

  const b = res.body || {};
  const skinActif = (b.skins || []).find((x) => x.state === "ACTIVE") || null;
  const capeActive = (b.capes || []).find((x) => x.state === "ACTIVE") || null;

  return {
    uuid: b.id || "",
    name: b.name || "",
    skinUrl: skinActif ? httpsTexture(skinActif.url) : null,
    variante: skinActif && skinActif.variant
      ? String(skinActif.variant).toLowerCase() : "classic",
    /* Les capes que MOJANG a accordees au compte — migration, evenements,
       MineCon. Rien a voir avec les capes EverGreen, qui sont notres et ne
       quittent jamais notre relais. */
    capes: (b.capes || []).map((c) => ({
      id: c.id, alias: c.alias || "", url: httpsTexture(c.url) || "",
      active: c.state === "ACTIVE",
    })),
    capeActive: capeActive ? capeActive.id : null,
  };
}

/* Au-dela, ce n'est plus un skin.
 *
 * Un skin depasse rarement quelques kilo-octets. Au-dela, c'est une image de
 * 64 pixels qui embarque autre chose — metadonnees, ou pire.
 *
 * Exportee parce que `core/SkinInstaller.js` arrete la RECEPTION au meme
 * endroit, pour ne pas lire cinq megaoctets avant de les jeter. Elle y etait
 * recopiee, sous un commentaire qui affirmait « meme borne que la
 * verification de PNG » : l'affirmation etait vraie et rien ne la tenait. Si
 * les deux divergeaient, un skin legitime serait refuse pendant son
 * telechargement avec un motif qui ne parle pas de format. */
const TAILLE_SKIN_MAX = 512 * 1024;

/**
 * Verifie qu'un fichier est un skin Minecraft acceptable.
 *
 * On lit l'entete PNG a la main : ajouter une dependance d'image pour
 * controler huit octets serait disproportionne, et ces huit octets sont
 * fixes depuis 1996.
 *
 * @returns {{ok: boolean, motif?: string, largeur?: number, hauteur?: number}}
 */
function verifierSkinPng(donnees) {
  if (!donnees || donnees.length < 24) {
    return { ok: false, motif: "fichier vide ou tronque" };
  }

  const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (!donnees.slice(0, 8).equals(SIGNATURE)) {
    return { ok: false, motif: "ce n'est pas un PNG" };
  }

  /* Le bloc IHDR suit immediatement la signature : longueur (4), type (4),
     puis largeur et hauteur sur quatre octets chacune. */
  if (donnees.slice(12, 16).toString("ascii") !== "IHDR") {
    return { ok: false, motif: "PNG sans entete IHDR" };
  }

  const largeur = donnees.readUInt32BE(16);
  const hauteur = donnees.readUInt32BE(20);

  /* 64x64 depuis la 1.8 ; 64x32 reste accepte par Mojang pour les anciens
     skins. Tout le reste est refuse — et le dire ici evite un « HTTP 400 »
     que personne ne rattache a la taille de son image. */
  const bon = largeur === 64 && (hauteur === 64 || hauteur === 32);
  if (!bon) {
    return {
      ok: false, largeur, hauteur,
      motif: "un skin fait 64x64 (ou 64x32 pour l'ancien format) ; celui-ci "
           + "fait " + largeur + "x" + hauteur,
    };
  }

  if (donnees.length > TAILLE_SKIN_MAX) {
    return { ok: false, motif: "fichier anormalement volumineux ("
                             + Math.round(donnees.length / 1024) + " Ko)" };
  }

  return { ok: true, largeur, hauteur };
}

/**
 * Televerse un skin. `variante` vaut "classic" (bras de 4px) ou "slim" (3px).
 *
 * Multipart construit a la main : le corps a deux champs et Node n'a pas de
 * quoi le composer en standard. Une dependance pour trois lignes de
 * delimiteurs serait un mauvais echange.
 */
async function televerserSkin(mcToken, donnees, variante) {
  const controle = verifierSkinPng(donnees);
  if (!controle.ok) return { ok: false, error: controle.motif };

  const v = variante === "slim" ? "slim" : "classic";
  const sep = "----EverGreen" + Date.now().toString(16);

  const corps = Buffer.concat([
    Buffer.from("--" + sep + "\r\n"
      + "Content-Disposition: form-data; name=\"variant\"\r\n\r\n"
      + v + "\r\n"
      + "--" + sep + "\r\n"
      + "Content-Disposition: form-data; name=\"file\"; filename=\"skin.png\"\r\n"
      + "Content-Type: image/png\r\n\r\n", "utf8"),
    donnees,
    Buffer.from("\r\n--" + sep + "--\r\n", "utf8"),
  ]);

  const res = await request(MC_PROFILE + "/skins", {
    method: "POST",
    headers: Object.assign(bearer(mcToken), {
      "Content-Type": "multipart/form-data; boundary=" + sep,
      "Content-Length": corps.length,
    }),
    body: corps,
  });

  if (res.status !== 200) {
    return { ok: false, error: motifMojang(res), status: res.status };
  }
  return { ok: true, variante: v };
}

/** Revient au skin par defaut (Steve ou Alex, selon l'UUID). */
async function reinitialiserSkin(mcToken) {
  const res = await request(MC_PROFILE + "/skins/active", {
    method: "DELETE", headers: bearer(mcToken),
  });
  if (res.status !== 200 && res.status !== 204) {
    return { ok: false, error: motifMojang(res), status: res.status };
  }
  return { ok: true };
}

/** Porte une des capes du compte, ou aucune si `capeId` est null. */
async function choisirCape(mcToken, capeId) {
  const res = capeId
    ? await postJson(MC_PROFILE + "/capes/active", { capeId }, bearer(mcToken))
    : await request(MC_PROFILE + "/capes/active",
                    { method: "DELETE", headers: bearer(mcToken) });

  if (res.status !== 200 && res.status !== 204) {
    return { ok: false, error: motifMojang(res), status: res.status };
  }
  return { ok: true };
}

/**
 * Le motif d'un refus de Mojang, en clair.
 *
 * « HTTP 400 » ne dit pas si le jeton a expire ou si l'image ne convient
 * pas, et ces deux-la appellent des gestes opposes : se reconnecter, ou
 * changer de fichier.
 */
function motifMojang(res) {
  const b = res && res.body;
  if (res && res.status === 401) return "Session Minecraft expiree — reconnecte-toi.";
  if (b && b.errorMessage) return String(b.errorMessage).slice(0, 200);
  if (b && b.error) return String(b.error).slice(0, 200);
  return "Mojang a refuse (HTTP " + (res && res.status) + ").";
}

module.exports = {
  login, refresh, checkLicense, obtenirSessionRelais,
  profilMinecraft, verifierSkinPng, TAILLE_SKIN_MAX,
  televerserSkin, reinitialiserSkin, choisirCape,
  httpsTexture,
  postJson, getJson, bearer,
};
