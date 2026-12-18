/**
 * FAUX SERVEUR DE TEST — ne se deploie plus nulle part.
 *
 * C'est le code de l'ancien Worker Cloudflare (tools/license-worker/worker.js),
 * supprime de Cloudflare le 06/12/2026 avec Base44. Le vrai relais est
 * desormais site/plugins/oryven (PHP, base MySQL Oryven), teste par
 * site/plugins/oryven/tests/relais.test.php.
 *
 * Il reste ici pour une seule raison : les tests du LAUNCHER (amis,
 * portefeuille, boutique, presence, preuve par certificat...) ont besoin d'un
 * relais qui reponde, et celui-ci tient le meme contrat que le PHP
 * (tests/relais-php-catalogue.test.js verifie que les routes concordent).
 * Il tourne en memoire, contre tests/helpers/fake-base44.js : aucun secret,
 * aucun reseau.
 *
 * ------------------------------------------------------------------------
 * Texte d'origine
 * ------------------------------------------------------------------------
 *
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
/* Catalogue ALLEGE.
 *
 * Le relais n'a besoin que du prix pour debiter, et du nom pour que le
 * launcher ait quelque chose a afficher. Il ne dessine rien : les icones ne
 * lui servent a rien.
 *
 * Or depuis l'ajout des capes illustrees, chaque icone porte le dessin
 * complet de la cape en rectangles SVG. Garder le catalogue entier faisait
 * donc vivre 805 Ko dans chaque isolat, et renvoyait six kilo-octets
 * d'icone au client a CHAQUE achat — pour une image qu'il possede deja.
 * Ne retenir que les champs utiles ramene le tout a 33 Ko.
 */
const CATALOG_BY_ID = new Map(
  CosmeticCatalogModule.buildCatalog().map((item) => [item.id, {
    id: item.id,
    name: item.name,
    price: item.price,
    slot: item.slot,
    style: item.style,
    rarity: item.rarity,
  }])
);

/* Meme fichier d'empreintes que le launcher. Les empreintes sont publiques
   (elles figurent dans le depot) ; les codes en clair, eux, ne sont nulle
   part. Les avoir ici permet au relais de valider un code lui-meme, donc de
   crediter le portefeuille serveur — un client modifie ne peut pas
   s'attribuer un code qu'il n'a pas. */
/* L'attribut d'import est exige par Node pour un module JSON. wrangler
   l'accepte aussi — sans lui, le fichier se charge sous wrangler mais pas
   sous Node, et les tests qui importent ce Worker echouent. */
import promoHashes from "../../core/promo-hashes.json" with { type: "json" };

/* Verification d'identite SANS appeler Mojang.
 *
 * Voir core/CertificatMojang.js pour le protocole et pourquoi il a fallu en
 * arriver la : depuis le 13/09/2026, un pare-feu en facade de Mojang rend
 * 403 et une page HTML a toute requete venue d'un Worker Cloudflare. La
 * sonde /v1/joignable le montre hote par hote.
 *
 * Fichier pur, sans Node ni Electron, comme CosmeticCatalog : empaquete
 * sans souci par wrangler, et importable tel quel par les tests. */
import CertificatMojang from "../../core/CertificatMojang.js";

/* Cles publiques de Mojang, relevees le 13/09/2026 sur
 * https://api.minecraftservices.com/publickeys — depuis une machine
 * ordinaire, cet hote etant justement ferme au Worker.
 *
 * En dur, et c'est le point : les telecharger a l'execution nous ramenerait
 * exactement au probleme que ce mecanisme contourne. Mojang publie
 * plusieurs cles et les fait tourner ; on les garde TOUTES et on les essaie
 * l'une apres l'autre, sans quoi une rotation casserait le service du jour
 * au lendemain.
 *
 * Ce sont des cles PUBLIQUES : les lire ne donne rien a personne. Ce qu'on
 * ne pourrait pas contrefaire, c'est la signature de Mojang.
 */
const CLES_CERTIFICAT_MOJANG = [
  "MIICIjANBgkqhkiG9w0BAQEFAAOCAg8AMIICCgKCAgEAylB4B6m5lz7jwrcFz6Fd/fnfUhcvlxsTSn5kIK/2aGG1C3kMy4VjhwlxF6BFUSnfxhNswPjh3ZitkBxEAFY25uzkJFRwHwVA9mdwjashXILtR6OqdLXXFVyUPIURLOSWqGNBtb08EN5fMnG8iFLgEJIBMxs9BvF3s3/FhuHyPKiVTZmXY0WY4ZyYqvoKR+XjaTRPPvBsDa4WI2u1zxXMeHlodT3lnCzVvyOYBLXL6CJgByuOxccJ8hnXfF9yY4F0aeL080Jz/3+EBNG8RO4ByhtBf4Ny8NQ6stWsjfeUIvH7bU/4zCYcYOq4WrInXHqS8qruDmIl7P5XXGcabuzQstPf/h2CRAUpP/PlHXcMlvewjmGU6MfDK+lifScNYwjPxRo4nKTGFZf/0aqHCh/EAsQyLKrOIYRE0lDG3bzBh8ogIMLAugsAfBb6M3mqCqKaTMAf/VAjh5FFJnjS+7bE+bZEV0qwax1CEoPPJL1fIQjOS8zj086gjpGRCtSy9+bTPTfTR/SJ+VUB5G2IeCItkNHpJX2ygojFZ9n5Fnj7R9ZnOM+L8nyIjPu3aePvtcrXlyLhH/hvOfIOjPxOlqW+O5QwSFP4OEcyLAUgDdUgyW36Z5mB285uKW/ighzZsOTevVUG2QwDItObIV6i8RCxFbN2oDHyPaO5j1tTaBNyVt8CAwEAAQ==",
  "MIICIjANBgkqhkiG9w0BAQEFAAOCAg8AMIICCgKCAgEAt4t9NPuu7cktclnaH7eZj0omkLcJHeLz5MKsyJEntHZ0INtuBjSSul3Pp3pBeJN8k3ADdcdBLUN90bcAi7WsQqTx3Ft363q3W7TbM8j2iTEdp/0uVspoRt/DP1tkaWFs/w2WwUv9jbVoBUzfUc4pSTIxRwdjmqjZQfvjwKNDbOx3IhP2H0WXodbISejPi1wBZqNW4m1rnZAXp/EpUguxA8mobCa4vUCBkyFDyXdl69/wUSJHyCPmgcMJ364OlAhIqtwVPShBZObvrK/f0BYk6ShJD3N7TFDatSYsIIdcTKRknaIm91s+EsMrdB9U4Yw+ZJ/pyCB4S3vk8zfDCnb0DWIxYH3/EMzaxl77djmTmMzi/JDITup5z3jfWtRZmrAhU2/+W5IO5hEpo3/bCS9PXIY5xb41Lmp2ZO8dXKtyD66Chchy0W129n8vPl2GIruOdrxsjZAHnneyAb9jm0uaGaphwnEnuecX/qgHY6ZMtayvLLsPst8PO6R1vufMy8WqjK+j7LnC1krL7CPDg0NEhyQTmw5l+NCNjSlvB1juM9V4PARg0bYCOkGXm7ydRCjSSH8CJXZpwnd5cBB5WKAX3KPzutRgMi/LFwNSMZzFuUyXaYOZPpD259yqph1LmGqegEdDriACVU+dVEONFMm8eIuBofe7ljmsAFKW9BINwK0CAwEAAQ==",
];

const CLES_PROFIL_MOJANG = [
  "MIICIjANBgkqhkiG9w0BAQEFAAOCAg8AMIICCgKCAgEAylB4B6m5lz7jwrcFz6Fd/fnfUhcvlxsTSn5kIK/2aGG1C3kMy4VjhwlxF6BFUSnfxhNswPjh3ZitkBxEAFY25uzkJFRwHwVA9mdwjashXILtR6OqdLXXFVyUPIURLOSWqGNBtb08EN5fMnG8iFLgEJIBMxs9BvF3s3/FhuHyPKiVTZmXY0WY4ZyYqvoKR+XjaTRPPvBsDa4WI2u1zxXMeHlodT3lnCzVvyOYBLXL6CJgByuOxccJ8hnXfF9yY4F0aeL080Jz/3+EBNG8RO4ByhtBf4Ny8NQ6stWsjfeUIvH7bU/4zCYcYOq4WrInXHqS8qruDmIl7P5XXGcabuzQstPf/h2CRAUpP/PlHXcMlvewjmGU6MfDK+lifScNYwjPxRo4nKTGFZf/0aqHCh/EAsQyLKrOIYRE0lDG3bzBh8ogIMLAugsAfBb6M3mqCqKaTMAf/VAjh5FFJnjS+7bE+bZEV0qwax1CEoPPJL1fIQjOS8zj086gjpGRCtSy9+bTPTfTR/SJ+VUB5G2IeCItkNHpJX2ygojFZ9n5Fnj7R9ZnOM+L8nyIjPu3aePvtcrXlyLhH/hvOfIOjPxOlqW+O5QwSFP4OEcyLAUgDdUgyW36Z5mB285uKW/ighzZsOTevVUG2QwDItObIV6i8RCxFbN2oDHyPaO5j1tTaBNyVt8CAwEAAQ==",
  "MIICIjANBgkqhkiG9w0BAQEFAAOCAg8AMIICCgKCAgEAra4Y2wu3rWEW7cDTDRRd4IvUD140Y12SaG3k4V3UwT/pDnnX5itOcYiZA0qf4VCpJDp2PifOL+Pr/ph/G9/6ZoIxkBeGENo+S7i9BqizJy9cmZocpyx+RkZaw9+frCGNLuYLrxziNWiXFACJSg2mHACR7+6NkGN8d/16/3PxMnvGSyLT7JKGUgqj1Q3oW7k+NLXR9sw6oRELOcnUvZVa2bcglv8vlcyPqqnBhydLfHI85Z5WnIYZviZ3Bb4dv5Fme726BGOtEY7kz40RfiwjT3xYKYKPJUS3/crPX6eugmWyrWdddKaePrW88bp17Z5NIStlJ5KJJk4coha8O+P7onDqmbHwLqPTeR51njkgZ+DJWT6fz8ku9OWQn6I/FxqN14iYIghDJijmKvEwsI7FJ5X2ttPXEvBYLmpj2j0lQQcUIqH7hkiZ+mCW0GYawJgbAeNAraM9sP+76MyAGITtAsXv1IQmah+7OeDJOToG2Kb1Dl0Va+HiP9MPpcnO7kbn6dqAyhNvRNmHnsUOiEcLhW9Rk7xz87IBV/cGKbUDgxu8cYY0P512DWt5+Jmr8W10FDFdLmkJt1taWxNxApM2CiFPCimk02koyLZDW9nqpWNw6qS/TOYPdz438qEuamtYUJ+u6WhBjK8xAJEAt5k3gDKX+nlTiG3N6se09D62fS8CAwEAAQ==",
];

/* Duree de vie d'un defi. Assez pour un aller-retour vers Mojang depuis le
   launcher, trop court pour etre reserve. */
const DEFI_TTL_SEC = 120;

/* Duree de vie d'une session de relais. Le certificat de Mojang expire de
   lui-meme sous 48 h ; inutile d'aller au-dela, et plus court obligerait a
   refaire la preuve en pleine partie. */
const SESSION_TTL_SEC = 12 * 3600;

const SS_VERSION = "ss1";

/* Surcharge par l'environnement, avec les vraies cles pour valeur par
   defaut.
 *
 * Elle n'existe que pour les tests, et pour une raison qu'aucun
 * contournement ne remplace : verifier le chemin complet demande de
 * FABRIQUER une preuve valide, donc de detenir la cle qui signe. Celle de
 * Mojang, par construction, n'est detenue que par Mojang. Un test qui ne
 * pourrait pas signer se contenterait de verifier des refus — il laisserait
 * passer un relais qui refuse absolument tout le monde.
 *
 * Ce n'est pas une faiblesse : seul qui deploie ce Worker peut poser une
 * variable d'environnement, et qui deploie ce Worker peut de toute facon en
 * changer le code. */
function clesCertificat(env) {
  const surcharge = env && env.CLES_CERTIFICAT_MOJANG;
  if (!surcharge) return CLES_CERTIFICAT_MOJANG;
  return Array.isArray(surcharge) ? surcharge : String(surcharge).split(",");
}

function clesProfil(env) {
  const surcharge = env && env.CLES_PROFIL_MOJANG;
  if (!surcharge) return CLES_PROFIL_MOJANG;
  return Array.isArray(surcharge) ? surcharge : String(surcharge).split(",");
}
const PROMO_BY_HASH = new Map(
  (promoHashes.entries || []).map((e) => [e.hash.toLowerCase(), e])
);

/* Adresse du backend metier.
 *
 * Elle se pose desormais en variable d'environnement Worker :
 *
 *   npx wrangler secret put BASE44_BASE_URL      (ou une [vars] non secrete)
 *
 * La valeur ci-dessous n'est qu'un dernier recours, et c'est une adresse de
 * PREVISUALISATION : rien ne garantit qu'elle reste jointe au meme deploiement,
 * ni qu'elle survive. Tant qu'elle sert, le relais entier — licence, monnaie,
 * boutique, amis — depend d'une URL que personne ne s'est engage a maintenir.
 * La renseigner dans l'environnement est donc la vraie correction ; ce repli
 * n'existe que pour ne pas casser un deploiement en place le jour du
 * changement. */
const BASE44_URL_DEFAUT =
  "https://preview--splendid-cloud-node-core.base44.app/api/apps/6a8c0e2378a8b69db89af254";

function base44Base(env) {
  const pose = env && typeof env.BASE44_BASE_URL === "string" ? env.BASE44_BASE_URL.trim() : "";
  return pose || BASE44_URL_DEFAUT;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/* Les ids Friendship sont concatenes directement dans le chemin d'appel a
   Base44 (/entities/Friendship/{id}). Sans ce filtre, un id du type
   "../ApiKey" traverserait vers une autre entite — potentiellement des cles
   de service — a travers un endpoint cense ne toucher qu'aux amities. */
const ENTITY_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

function corsHeaders() {
  return {
    /* L'etoile est sans danger ici parce que l'autorisation passe par un
       en-tete Authorization, jamais par un cookie : le navigateur ne
       l'ajoute pas tout seul, et une page tierce ne peut pas obtenir le
       jeton Minecraft du joueur. Tant que rien ici ne s'authentifie par
       cookie ou par adresse IP, aucune requete inter-site ne porte
       d'identite. */
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
  };
}

/* ------------------------------------------------------------------------
 * Identite
 * ------------------------------------------------------------------------
 *
 * Auparavant, chaque route lisait l'UUID dans le corps de la requete et le
 * croyait sur parole. Comme les UUID Minecraft sont publics, n'importe qui
 * pouvait crediter, debiter ou depenser le portefeuille de n'importe quel
 * joueur avec un seul curl — et, en ecrivant un JournalConnexion au nom
 * d'autrui, detourner ses demandes d'ami.
 *
 * Le seul secret qu'un joueur possede et qu'il est seul a posseder est son
 * jeton Minecraft, obtenu au bout de la chaine Microsoft -> Xbox -> XSTS.
 * On le fait donc valider par Mojang, qui repond avec l'UUID reel. C'est
 * cet UUID qui sert, jamais celui du corps de la requete.
 */

const IDENTITY_TTL_SEC = 300;
const MC_PROFILE_URL = "https://api.minecraftservices.com/minecraft/profile";

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function dashUuid(raw) {
  const s = String(raw || "").replace(/-/g, "").toLowerCase();
  if (s.length !== 32) return "";
  return s.slice(0, 8) + "-" + s.slice(8, 12) + "-" + s.slice(12, 16)
       + "-" + s.slice(16, 20) + "-" + s.slice(20);
}

/**
 * Rend { uuid, name } si le jeton est valide, sinon null.
 *
 * Le resultat est mis en cache quelques minutes, indexe par l'empreinte du
 * jeton — jamais par le jeton lui-meme, qui ne doit exister nulle part au
 * repos. Sans ce cache, chaque appel du launcher declencherait un aller-retour
 * chez Mojang, qui finirait par nous limiter.
 */
async function identify(request, env) {
  const header = request.headers.get("Authorization") || "";
  const m = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (!m) return { ok: false, cause: "absent" };

  const token = m[1].trim();
  if (!token || token.length > 4096) return { ok: false, cause: "absent" };

  /* Jeton de session du relais : identite deja prouvee par certificat, donc
     rien a demander a Mojang. C'est la voie normale depuis que Mojang ferme
     sa porte a ce Worker ; le chemin qui suit reste pour le jour ou elle
     rouvrira, et pour les clients qui n'ont pas encore la preuve. */
  if (token.startsWith(SS_VERSION + ".")) {
    const vu = await lireJetonSession(secretPresence(env), token);
    if (vu) return { ok: true, identity: vu };
    return { ok: false, cause: "refuse", statut: 401 };
  }

  /* Un jeton de PRESENCE n'est pas une identite, et le dire ICI compte.
   *
   * Le chemin qui suit traite tout ce qui n'est pas « ss1. » comme un jeton
   * d'acces MOJANG : il le hache, consulte le cache, puis SORT interroger
   * Mojang. Un jeton « pt1. » tombait donc dans cette branche.
   *
   * Trois consequences, dont deux ne sautent pas aux yeux :
   *
   *   1. N'IMPORTE QUI pouvait faire emettre une requete sortante a ce
   *      Worker en envoyant « pt1.nimporte.quoi ». Le plafond de debit
   *      limite la cadence, il ne change rien au fait qu'un jeton
   *      impossible consommait un appel amont.
   *
   *   2. Le refus DEPENDAIT de l'amont. Mojang injoignable, la reponse
   *      devenait « 503 verification_indisponible » — « reessayez plus
   *      tard » — pour un jeton qui ne pourra jamais etre valide.
   *
   *   3. Le test qui gardait ce cas passait pour une AUTRE raison que
   *      celle qu'il annoncait : son 401 venait du verdict de Mojang, pas
   *      d'un garde anti-falsification. Il l'a montre en rougissant des
   *      que l'amont fut injoignable.
   *
   * La forme suffit a trancher, sans secret ni appel : nos jetons portent
   * leur version en prefixe, et un jeton d'acces Mojang n'en porte aucune.
   * Le refus est donc immediat, gratuit, et le meme partout. */
  if (token.startsWith(PT_VERSION + ".")) {
    return { ok: false, cause: "refuse", statut: 401 };
  }

  const key = "id:" + await sha256Hex(token);

  try {
    const cached = await env.PRESENCE.get(key);
    if (cached) return { ok: true, identity: JSON.parse(cached) };
  } catch { /* le cache est un plus, pas une obligation */ }

  /* Deux echecs tres differents se cachaient derriere un meme `return null`
     et donc derriere un meme 401 « non authentifie » :

       - Mojang a REFUSE le jeton (401/403) : la session du joueur est
         effectivement finie, se reconnecter est la bonne reaction ;
       - Mojang n'a pas REPONDU (panne reseau, 5xx, ecretage 429) : la
         session est peut-etre parfaitement valide, et se reconnecter n'y
         changera rien.

     Confondre les deux fait dire au launcher « reconnecte-toi » a un joueur
     dont la session est bonne, qui se reconnecte, et retombe sur le meme
     message. C'est exactement ce qui est arrive le 13/09/2026, et ca a
     coute une demi-journee a diagnostiquer faute d'une reponse qui dise
     laquelle des deux. */
  let res;
  try {
    res = await fetch(MC_PROFILE_URL, { headers: { Authorization: "Bearer " + token } });
  } catch (e) {
    return { ok: false, cause: "injoignable", detail: String(e && e.message || e).slice(0, 120) };
  }

  /* 401 SEULEMENT vaut refus du jeton. Mojang repond 401 a un jeton
     invalide ou perime ; son 403 signifie « client refuse » — typiquement
     un blocage par adresse, dont les plages de centres de donnees font
     souvent les frais. Ranger ce 403 parmi les refus faisait dire au
     launcher « ta session est finie » a un joueur dont la session etait
     parfaitement valide, et rendait le vrai probleme invisible : c'est
     l'erreur qui a coute le plus de temps le 13/09/2026. */
  if (res.status === 401) {
    return { ok: false, cause: "refuse", statut: 401 };
  }
  if (!res.ok) {
    /* Tout le reste — 429, 5xx, une passerelle qui s'interpose — n'est pas
       un verdict sur le joueur : c'est notre incapacite a verifier.

       Le corps de la reponse est rapporte, tronque : quand Mojang refuse un
       appel serveur, c'est lui qui dit s'il s'agit d'un ecretage, d'un
       blocage d'adresse ou d'autre chose. Sans lui, on ne voit qu'un nombre
       et on en est reduit aux hypotheses — ce qui a coute plusieurs allers
       et retours le 13/09/2026. */
    let corps = null;
    try { corps = (await res.text()).slice(0, 200); } catch { /* sans importance */ }
    return { ok: false, cause: "injoignable", statut: res.status, detail: corps || null };
  }

  let profile;
  try { profile = await res.json(); } catch {
    return { ok: false, cause: "injoignable", detail: "reponse illisible" };
  }

  const uuid = dashUuid(profile && profile.id);
  const name = String((profile && profile.name) || "").slice(0, 32);
  if (!UUID_RE.test(uuid) || !name) {
    return { ok: false, cause: "injoignable", detail: "profil incomplet" };
  }

  const identity = { uuid, name };
  try {
    await env.PRESENCE.put(key, JSON.stringify(identity), { expirationTtl: IDENTITY_TTL_SEC });
  } catch { /* idem */ }

  return { ok: true, identity };
}

function unauthorized() {
  return json({ ok: false, error: "non_authentifie" }, 401);
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders() },
  });
}

/**
 * Egalite stricte, avec la seule tolerance benigne : un identifiant range en
 * nombre et interroge en texte. Sans elle, le garde-fou ci-dessous ecarterait
 * des lignes que le backend avait pourtant bien retenues.
 */
function memeValeur(a, b) {
  if (a === b) return true;
  if (a == null || b == null) return false;
  if (typeof a === "object" || typeof b === "object") return false;
  return String(a) === String(b);
}

/**
 * Rejoue localement le filtre envoye a Base44.
 *
 * Le filtre `q` partait au backend et RIEN ne verifiait qu'il avait ete
 * applique. Une reponse non filtree — champ renomme, evolution d'API,
 * intermediaire qui rogne la requete — rend `lignes[0]` arbitraire. Au
 * barrage de licence, c'est alors la licence d'un AUTRE joueur qui repond :
 * tout le monde devient licencie, et aucune erreur n'apparait nulle part.
 * Mesure faite avant correction, sur ce meme fichier : un UUID sans aucune
 * licence recevait `licensed:true` des qu'une licence active existait dans
 * la table.
 *
 * Le filtre est donc rejoue ici, sur exactement les memes cles. Quand le
 * backend fait son travail le cout est nul — rien n'est retire — et la
 * garantie cesse de dependre de lui.
 */
function filtrerLocalement(lignes, query, chemin) {
  const cles = Object.keys(query);
  if (!cles.length) return lignes;

  const gardees = lignes.filter(
    (r) => r && typeof r === "object" && cles.every((k) => memeValeur(r[k], query[k])));

  /* Un ecart signifie que le backend n'a pas honore `q`. Se taire ici
     masquerait la panne que le garde-fou vient d'absorber. */
  if (gardees.length !== lignes.length) {
    console.error(
      "Base44 GET " + chemin + " : filtre non applique par le backend, "
      + (lignes.length - gardees.length) + " ligne(s) hors filtre ecartee(s)");
  }
  return gardees;
}

/* ------------------------------------------------------------------------
 * Identite du relais aupres de Base44
 * ------------------------------------------------------------------------
 *
 * Le relais lisait et ecrivait avec l'en-tete `api_key` seul. Base44
 * l'accepte — les lignes ecrites le 24/08 en portent la trace — mais
 * l'attribue a « anonymous ». Le 03/09, une RLS reservee au role
 * administrateur a ete posee sur les entites, et l'appelant anonyme a cesse
 * de rien voir : plus d'erreur, plus de 403, juste 200 et des tableaux
 * VIDES. Indiscernable d'une base sans donnees.
 *
 * Consequence le 13/09 : un joueur dont la licence etait active et acceptee
 * s'est vu repondre « licence en attente », et la panne a ete cherchee
 * partout sauf la ou elle etait.
 *
 * La reponse n'est pas d'affaiblir la RLS — elle protege qui a le droit de
 * jouer — mais de donner au relais une VRAIE identite : un compte Base44
 * dedie, de role administrateur, dont il presente le token. La RLS continue
 * alors de s'appliquer a tout le monde, et les ecritures cessent d'etre
 * anonymes : elles portent le nom du compte de service, ce qui les rend
 * enfin auditables.
 *
 * Le token est mis en cache dans KV : sans cela, chaque requete du launcher
 * couterait une connexion supplementaire a Base44.
 */
const TOKEN_BASE44_TTL_SEC = 30 * 60;
const CLE_TOKEN_BASE44 = "b44:token";

function identifiantsService(env) {
  const email = env && typeof env.BASE44_EMAIL === "string" ? env.BASE44_EMAIL.trim() : "";
  const motDePasse = env && typeof env.BASE44_PASSWORD === "string" ? env.BASE44_PASSWORD : "";
  return email && motDePasse ? { email, motDePasse } : null;
}

/* Memo d'isolat. KV est a coherence eventuelle et coute une lecture par
   appel ; or `check-license` touche Base44 quatre fois (deux lectures, deux
   ecritures). Sans memo, un token perime declenchait un renouvellement par
   APPEL et non par requete, et des identifiants devenus faux faisaient
   marteler /auth/login huit fois pour une seule verification. */
const memoBase44 = { token: null, expireA: 0, echecJusqua: 0 };

/* Recul apres echec. Un mot de passe change ne se repare pas en reessayant :
   tant qu'il est faux, chaque tentative est une requete perdue chez Base44,
   multipliee par le nombre de joueurs. */
const RECUL_CONNEXION_MS = 60 * 1000;

async function connexionBase44(env) {
  const ids = identifiantsService(env);
  if (!ids) return null;
  if (Date.now() < memoBase44.echecJusqua) return null;

  const res = await fetch(base44Base(env) + "/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: ids.email, password: ids.motDePasse }),
  });

  if (!res.ok) {
    /* Le mot de passe n'apparait evidemment pas ; le statut suffit a
       distinguer « mauvais identifiants » d'une panne de Base44. */
    console.error("Base44 /auth/login -> " + res.status
      + " : le compte de service ne peut pas se connecter.");
    memoBase44.echecJusqua = Date.now() + RECUL_CONNEXION_MS;
    return null;
  }

  let corps;
  try { corps = await res.json(); } catch { return null; }
  const token = corps && (corps.access_token || corps.token);
  if (!token) {
    console.error("Base44 /auth/login : reponse sans token.");
    memoBase44.echecJusqua = Date.now() + RECUL_CONNEXION_MS;
    return null;
  }

  memoBase44.token = token;
  memoBase44.expireA = Date.now() + TOKEN_BASE44_TTL_SEC * 1000;
  memoBase44.echecJusqua = 0;

  try {
    await env.PRESENCE.put(CLE_TOKEN_BASE44, token, { expirationTtl: TOKEN_BASE44_TTL_SEC });
  } catch { /* le cache est un plus, pas une obligation */ }

  return token;
}

async function tokenBase44(env, forcerRenouvellement = false) {
  if (!identifiantsService(env)) return null;

  if (forcerRenouvellement) {
    /* Le token du memo vient d'etre refuse : on l'oublie, sans quoi on le
       represenrerait aussitot. */
    memoBase44.token = null;
    return connexionBase44(env);
  }

  /* Le memo DOIT expirer, et c'est le point le moins evident de ce
     fichier : un token perime ne se signale pas en lecture. La RLS rend 200
     et un tableau VIDE — exactement ce que voit un anonyme. Aucun 401, aucun
     403, donc aucun declencheur de renouvellement. Seules les ECRITURES
     rendent 403.
     Un memo sans echeance garderait donc un token mort indefiniment, et le
     relais rendrait « aucune licence » a tout le monde en silence. La duree
     de vie est la seule chose qui garantisse qu'on finisse par se
     reconnecter. */
  if (memoBase44.token && Date.now() < memoBase44.expireA) return memoBase44.token;

  try {
    const cache = await env.PRESENCE.get(CLE_TOKEN_BASE44);
    if (cache) { memoBase44.token = cache; return cache; }
  } catch { /* le cache est un plus, pas une obligation */ }

  return connexionBase44(env);
}

/**
 * En-tetes d'un appel a Base44.
 *
 * Le token du compte de service quand il existe, l'en-tete `api_key` sinon.
 * Le repli n'est pas decoratif : il laisse fonctionner un deploiement ou les
 * identifiants n'ont pas encore ete poses, exactement comme avant.
 */
async function entetesBase44(env, renouveler = false) {
  const base = { api_key: env.BASE44_API_KEY || "" };
  const token = await tokenBase44(env, renouveler);
  if (token) base.Authorization = "Bearer " + token;
  return base;
}

async function base44Get(env, path, query) {
  const url = new URL(base44Base(env) + path);
  if (query) url.searchParams.set("q", JSON.stringify(query));

  let res = await fetch(url, { headers: await entetesBase44(env) });

  /* Un token expire se signale par 401/403. On le renouvelle UNE fois : en
     boucler ferait marteler /auth/login a chaque requete le jour ou les
     identifiants deviennent faux. */
  if (res.status === 401 || res.status === 403) {
    res = await fetch(url, { headers: await entetesBase44(env, true) });
  }

  if (!res.ok) throw new Error("Base44 GET " + path + " -> " + res.status);
  const corps = await res.json();
  if (query && Array.isArray(corps)) return filtrerLocalement(corps, query, path);
  return corps;
}

async function base44Post(env, path, body) {
  const envoyer = async (renouveler) => fetch(base44Base(env) + path, {
    method: "POST",
    headers: Object.assign(await entetesBase44(env, renouveler),
                           { "Content-Type": "application/json" }),
    body: JSON.stringify(body),
  });

  let res = await envoyer(false);
  if (res.status === 401 || res.status === 403) res = await envoyer(true);

  if (!res.ok) throw new Error("Base44 POST " + path + " -> " + res.status);
  return res.json();
}

/* PUT et DELETE presentent le compte de service, comme GET et POST.
 *
 * Ils ne le faisaient pas. Quand le relais est passe au compte de service,
 * seules la lecture et la creation ont ete cablees : la modification et la
 * suppression continuaient de se presenter avec la seule cle `api_key`,
 * c'est-a-dire en anonyme. La RLS les refusait donc en 403, alors meme que
 * les regles etaient correctes — ce qui a fait chercher du cote de la
 * configuration de Base44, qui n'y etait pour rien.
 *
 * Le symptome visible : « L'achat a echoue ». Debiter un portefeuille est
 * une MODIFICATION ; lire le catalogue et creer une ligne de possession
 * marchaient parfaitement, si bien que tout semblait en place jusqu'au
 * dernier geste.
 *
 * Meme renouvellement unique que pour les deux autres : un token expire se
 * signale par 401/403, on le refait une fois, et jamais en boucle. */
async function base44Patch(env, path, body) {
  const envoyer = async (renouveler) => fetch(base44Base(env) + path, {
    method: "PUT",
    headers: Object.assign(await entetesBase44(env, renouveler),
                           { "Content-Type": "application/json" }),
    body: JSON.stringify(body),
  });

  let res = await envoyer(false);
  if (res.status === 401 || res.status === 403) res = await envoyer(true);

  if (!res.ok) throw new Error("Base44 PUT " + path + " -> " + res.status);
  return res.json();
}

async function base44Delete(env, path) {
  const envoyer = async (renouveler) => fetch(base44Base(env) + path, {
    method: "DELETE",
    headers: await entetesBase44(env, renouveler),
  });

  let res = await envoyer(false);
  if (res.status === 401 || res.status === 403) res = await envoyer(true);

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

/**
 * date_expiration est une simple date (YYYY-MM-DD) : valide jusqu'a la fin de
 * ce jour-la.
 *
 * La concatenation echouait en OUVERT sur toute valeur qui n'etait pas
 * exactement une date nue : « 2026-01-01T00:00:00Z » + « T23:59:59Z » donne
 * une date invalide, et `NaN < Date.now()` vaut false — la licence etait donc
 * reputee non expiree. Une saisie malformee accordait une licence
 * perpetuelle. On analyse desormais les deux formes, et une valeur qu'on ne
 * sait pas lire est traitee comme EXPIREE : face a une donnee douteuse, le
 * refus est le seul cote sur duquel se tromper.
 */
function isExpired(dateExpiration) {
  if (!dateExpiration) return false;   // vide = sans limite, c'est le contrat

  const raw = String(dateExpiration).trim();
  const nue = /^\d{4}-\d{2}-\d{2}$/.test(raw);
  const t = Date.parse(nue ? raw + "T23:59:59Z" : raw);

  if (!Number.isFinite(t)) {
    console.error("date_expiration illisible, licence refusee :", raw);
    return true;
  }
  return t < Date.now();
}

/**
 * Choisit la ligne qui fait foi quand plusieurs repondent pour un meme UUID.
 *
 * Des doublons EXISTENT vraiment : `noterTentative` lit puis ecrit sans
 * transaction, donc deux lancements simultanes creent deux DemandeAcces pour
 * le meme joueur. Prendre `[0]` laissait alors l'ordre de la reponse decider
 * du verdict — un bannissement pose sur la seconde ligne ne s'appliquait
 * jamais, silencieusement.
 *
 * La regle ne peut pencher que d'un cote : au moindre bannissement, la
 * reponse est « banni ».
 */
function demandeRetenue(demandes) {
  if (!Array.isArray(demandes) || !demandes.length) return null;
  return demandes.find((d) => d && d.banni === true) || demandes[0];
}

/**
 * Meme piege pour la licence : entre deux lignes portant le meme UUID, `[0]`
 * faisait dependre le droit de jouer de l'ordre du backend. On retient la
 * ligne effectivement valide s'il en existe une ; sinon la premiere, qui sert
 * alors seulement a distinguer « expiree » de « jamais licencie ».
 */
/**
 * Statut editorial d'une licence, decide par l'administration.
 *
 * `statut` est le champ qui fait foi. Quand il est absent — toute ligne creee
 * avant son ajout — on le DEDUIT de `actif`, ce qui evite d'avoir a reprendre
 * les lignes existantes a la main et de les voir refusees entre-temps.
 *
 * Ce que ce champ apporte et que `actif` seul ne pouvait pas : distinguer un
 * refus d'une attente. Les deux rendaient « pending », et le joueur refuse
 * patientait indefiniment pour une demande deja tranchee.
 */
function statutLicence(record) {
  if (!record) return "en_attente";
  const brut = String(record.statut || "").trim();
  if (brut === "acceptee" || brut === "en_attente" || brut === "refusee") return brut;
  return record.actif === true ? "acceptee" : "en_attente";
}

/**
 * LA regle de validite d'une licence. Un seul endroit, volontairement.
 *
 * Elle etait ecrite deux fois — une pour le launcher, une pour le plugin — et
 * deux copies d'une regle de securite finissent toujours par diverger : il
 * suffit d'un correctif applique d'un seul cote. Ajouter `statut` aurait
 * introduit exactement cette divergence.
 */
function licenceValide(record) {
  return !!record
    && statutLicence(record) === "acceptee"
    && record.actif === true
    && !isExpired(record.date_expiration);
}

function licenceRetenue(records) {
  if (!Array.isArray(records) || !records.length) return null;
  /* On retient une ligne REELLEMENT valable s'il en existe une ; sinon on
     prefere une ligne explicitement refusee a une ligne muette, pour que le
     motif du refus parvienne au joueur. */
  return records.find((r) => licenceValide(r))
    || records.find((r) => r && statutLicence(r) === "refusee")
    || records[0];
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

async function handleCheckLicense(request, env, ctx, id) {
  /* UUID et pseudo viennent du jeton valide par Mojang. C'est ce qui empeche
     d'ecrire un JournalConnexion au nom d'un autre joueur — le journal etant
     ce qui resout les pseudos vers les UUID pour les demandes d'ami, une
     entree forgee y detournait toutes les demandes adressees a la victime. */
  const uuid = id.uuid;
  const pseudo = id.name;

  /* Le registre des comptes vus, consulte AVANT la licence : un
     bannissement doit primer, y compris sur une licence encore active.
     L'ordre inverse laisserait un banni jouer jusqu'a ce qu'on pense aussi
     a lui retirer sa licence. */
  let demande = null;
  try {
    const demandes = await base44Get(env, "/entities/DemandeAcces", { minecraft_uuid: uuid });
    demande = demandeRetenue(demandes);
  } catch (e) {
    /* Registre injoignable : on ne bloque pas dessus. Un bannissement rate
       laisse passer un indesirable ; refuser tout le monde parce que cette
       lecture echoue coupe le launcher a l'ensemble des joueurs. Le second
       cout est plus grand, et la licence reste verifiee juste apres. */
    console.error("check-license (registre):", e.message);
  }

  if (demande && demande.banni === true) {
    await noterTentative(env, ctx, demande, uuid, pseudo);
    await logConnexion(env, ctx, uuid, pseudo, "refuse", "banni");
    return json({
      ok: true,
      licensed: false,
      status: "banned",
      motif: demande.motif_ban || null,
    });
  }

  let records;
  try {
    records = await base44Get(env, "/entities/LicenceJoueur", { minecraft_uuid: uuid });
  } catch (e) {
    console.error("check-license:", e.message);
    return json({ ok: false, error: "backend_unreachable" }, 502);
  }

  const record = licenceRetenue(records);
  const licensed = licenceValide(record);

  /* Un tableau VIDE ne veut pas dire « ce joueur n'a pas de licence ».
   *
   * Base44 applique une RLS reservee aux administrateurs sur LicenceJoueur.
   * Une cle de service qui n'a pas ce role recoit 200 et un tableau vide —
   * pas un 403. Du point de vue du code, « aucune ligne pour ce joueur » et
   * « je ne vois aucune ligne, jamais » sont alors indiscernables, et tous
   * les joueurs deviennent « en attente » sans que rien ne le signale.
   *
   * C'est arrive le 13/09/2026, apres la rotation de la cle : le journal du
   * 24/08 montre des verdicts « autorise » avec la licence nommee, donc la
   * lecture fonctionnait avant. Une ligne de journal coute une trace et
   * evite de chercher la panne du cote du joueur. */
  if (Array.isArray(records) && records.length === 0) {
    console.error("check-license: aucune ligne LicenceJoueur visible pour "
      + uuid + " — verifier que BASE44_API_KEY a le role administrateur, "
      + "la RLS de cette table le demandant en lecture.");
  }

  /* Motif du refus, pour que le launcher dise autre chose qu'un « non »
     indifferencie. « En attente » et « expiree » n'appellent pas la meme
     reaction du joueur : la premiere se resout en patientant, la seconde en
     demandant un renouvellement. */
  let status;
  if (licensed) status = "active";
  else if (!record) status = "pending";                       // jamais licencie
  else if (statutLicence(record) === "refusee") status = "refused";
  else if (isExpired(record.date_expiration)) status = "expired";
  else status = "pending";

  /* Trace de la tentative dans le registre.
   *
   * AUCUNE licence n'est creee ici : LicenceJoueur ne contient que ce qu'un
   * administrateur a accorde lui-meme. Le registre est une liste de gens
   * qui ont essaye, pas une liste de gens qui ont le droit — c'est ce qui
   * separe « visible dans la console » de « autorise a jouer ».
   *
   * Ecrit pour TOUT joueur, licencie ou non : c'est ce qui permet de bannir
   * un compte deja licencie, qui sans cela n'aurait aucune ligne ou poser
   * le drapeau.
   *
   * L'UUID et le pseudo viennent du jeton valide par Mojang (voir plus
   * haut) : on ne peut donc s'inscrire que sous sa propre identite. */
  await noterTentative(env, ctx, demande, uuid, pseudo);

  await logConnexion(
    env, ctx, uuid, pseudo,
    licensed ? "autorise" : "refuse",
    record ? record.licence : ""
  );

  /* Derniere connexion, sur la ligne de licence elle-meme.
   *
   * L'information existait deja dans JournalConnexion, mais il fallait le
   * parcourir pour repondre a « ce compte joue-t-il encore ? ». La porter
   * aussi sur la licence rend la question consultable d'un coup d'oeil depuis
   * l'administration.
   *
   * Ecrite uniquement pour un compte LICENCIE, et sans bloquer la reponse :
   * l'ecrire pour chaque sonde anonyme ajouterait une ecriture par tentative
   * sans rien apprendre, et faire attendre le joueur pour cela serait payer
   * une commodite d'administration avec son temps de demarrage. */
  if (licensed && record && record.id) {
    const marque = base44Patch(env, "/entities/LicenceJoueur/" + record.id, {
      derniere_connexion: new Date().toISOString(),
    }).catch((e) => console.error("derniere_connexion:", e.message));
    if (ctx && ctx.waitUntil) ctx.waitUntil(marque);
  }

  return json({
    ok: true,
    licensed,
    status,
    licence: licensed ? record.licence : null,
    /* Motif transmis pour un refus explicite : « refusee » sans raison renvoie
       le joueur vers un administrateur sans rien lui apprendre. */
    motif: (!licensed && record && statutLicence(record) === "refusee")
      ? (record.motif_refus || null)
      : null,
    /* Autorise le mode hors-ligne du launcher, seul mode qui ne verifie
       aucune licence. Renvoye uniquement pour un compte licencie : un
       joueur sans licence ne peut pas etre administrateur. */
    admin: licensed && record.admin === true,
  });
}

/**
 * Inscrit ou met a jour la tentative dans le registre des comptes vus.
 *
 * Non bloquant, comme le journal des connexions : si l'ecriture echoue, le
 * joueur recoit quand meme sa reponse et retentera au prochain lancement.
 * Faire dependre la reponse de cette ecriture transformerait une panne du
 * registre en panne de verification de licence.
 *
 * Le compteur est lu puis reecrit, sans transaction : deux lancements
 * simultanes peuvent en perdre un. Sans importance — il sert a distinguer
 * un joueur qui insiste d'un curieux de passage, pas a compter juste.
 */
async function noterTentative(env, ctx, demande, uuid, pseudo) {
  const maintenant = new Date().toISOString();

  const ecriture = (demande
    ? base44Patch(env, "/entities/DemandeAcces/" + demande.id, {
        pseudo,                                    // il a pu changer depuis
        derniere_tentative: maintenant,
        tentatives: (Number(demande.tentatives) || 0) + 1,
      })
    : base44Post(env, "/entities/DemandeAcces", {
        minecraft_uuid: uuid,
        pseudo,
        premiere_tentative: maintenant,
        derniere_tentative: maintenant,
        tentatives: 1,
        banni: false,
      })
  ).catch((e) => console.error("DemandeAcces:", e.message));

  if (ctx && ctx.waitUntil) ctx.waitUntil(ecriture);
  else await ecriture;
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

/* URL publique de correspondance pseudo -> UUID de Mojang. */
const MC_NAME_URL = "https://api.mojang.com/users/profiles/minecraft/";

/**
 * Resout un pseudo vers son UUID.
 *
 * Passe par Mojang, l'autorite qui possede cette correspondance, et JAMAIS
 * par JournalConnexion.
 *
 * Pourquoi ce changement : le journal resolvait le pseudo cible d'une demande
 * d'ami, en prenant l'entree la plus recente. Or JournalConnexion n'avait
 * AUCUNE regle d'acces au niveau ligne — n'importe quel compte enregistre
 * pouvait y ecrire. Il suffisait donc d'y forger une ligne
 * { pseudo: "Victime", minecraft_uuid: <le mien>, horodatage: <futur> } pour
 * que toutes les demandes d'ami adressees a la victime creent en realite une
 * amitie avec l'attaquant. Le journal a ete verrouille en admin, mais la
 * cause profonde etait de resoudre une identite par un journal mutable : un
 * pseudo appartient a Mojang, pas a nos traces.
 *
 * Effet de bord voulu : le relais ne LIT plus JournalConnexion. Le verrou
 * admin pose sur cette entite ne casse donc pas les demandes d'ami.
 */
async function findUuidByPseudo(env, pseudo) {
  const nom = String(pseudo || "").trim();
  /* Pseudos Minecraft : 3 a 16 caracteres alphanumeriques ou underscore. On
     filtre AVANT l'appel — cela evite d'envoyer n'importe quoi dans un chemin
     d'URL, et ecarte les tentatives d'injection de chemin. */
  if (!/^[A-Za-z0-9_]{3,16}$/.test(nom)) return null;

  let res;
  try {
    res = await fetch(MC_NAME_URL + encodeURIComponent(nom));
  } catch {
    return null;
  }
  /* 204 (Mojang, historique) ou 404 : pseudo libre, personne a ce nom. */
  if (res.status === 204 || res.status === 404) return null;
  if (!res.ok) throw new Error("Mojang name lookup -> " + res.status);

  let profil;
  try { profil = await res.json(); } catch { return null; }
  const uuid = dashUuid(profil && profil.id);
  return UUID_RE.test(uuid) ? uuid : null;
}

async function findFriendshipBetween(env, a, b) {
  const asRequester = await base44Get(env, "/entities/Friendship", { requester_id: a, addressee_id: b });
  if (Array.isArray(asRequester) && asRequester.length) return asRequester[0];
  const asAddressee = await base44Get(env, "/entities/Friendship", { requester_id: b, addressee_id: a });
  if (Array.isArray(asAddressee) && asAddressee.length) return asAddressee[0];
  return null;
}

async function handleFriendsRequest(request, env, ctx, id) {
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: "bad_json" }, 400); }

  const uuid = id.uuid;
  const pseudo = id.name;
  const targetPseudo = String(body.target_pseudo || "").trim().slice(0, 32);
  if (!targetPseudo) return json({ ok: false, error: "target_pseudo_manquant" }, 400);
  if (targetPseudo.toLowerCase() === pseudo.toLowerCase()) {
    return json({ ok: false, error: "soi_meme" }, 400);
  }

  /* L'UUID cible peut venir du launcher, qui joint Mojang sans difficulte la
     ou ce Worker s'en fait fermer la porte (403 et une page HTML — voir
     /v1/joignable). Sans cela, toute demande d'ami echoue en
     « backend_unreachable », ce qui laisse croire a un probleme de licence
     alors que le joueur vise n'est pour rien dans l'affaire.

     Et c'est sans danger, contrairement a l'identite de l'APPELANT :

       - designer quelqu'un n'est pas se faire passer pour lui. Celui qui
         ecrit ici est deja prouve par son certificat, et c'est son nom qui
         apparaitra a la personne visee ;
       - un client modifie ne gagne rien : il pouvait deja viser n'importe
         quel UUID en le connaissant, et la demande reste a accepter ;
       - le pseudo transmis ne sert qu'a l'affichage de SA propre ligne, pas
         a decider de quoi que ce soit.

     Ce n'est donc PAS le retour de la faille d'origine — celle-la resolvait
     le pseudo par un journal que n'importe qui pouvait ecrire, si bien que
     les demandes adressees a une victime atterrissaient chez l'attaquant.
     Ici, personne n'est detourne : chacun ne decide que de sa propre cible. */
  /* « Fourni mais illisible » et « pas fourni » n'appellent pas la meme
     reaction, et `dashUuid` les rend identiques : il normalise, et rend une
     chaine VIDE pour tout ce qui n'a pas 32 caracteres hexadecimaux. Un
     target_uuid aberrant retombait donc en silence sur le repli Mojang, au
     lieu d'etre refuse — l'appelant croyait avoir ete compris. */
  const uuidFourni = body && body.target_uuid !== undefined
                          && body.target_uuid !== null
                          && String(body.target_uuid) !== "";

  let targetUuid = null;
  if (uuidFourni) {
    targetUuid = dashUuid(String(body.target_uuid));
    if (!UUID_RE.test(targetUuid)) {
      return json({ ok: false, error: "target_uuid_invalide" }, 400);
    }
  }

  if (!targetUuid) {
    /* Repli : Mojang, pour le jour ou il rouvrira sa porte a ce Worker, et
       pour les launchers qui n'ont pas encore le nouveau chemin. */
    try {
      targetUuid = await findUuidByPseudo(env, targetPseudo);
    } catch (e) {
      console.error("friends/request:", e.message);
      return json({
        ok: false,
        error: "resolution_pseudo_indisponible",
        detail: "Mojang ne repond pas a ce relais ; le launcher doit resoudre "
              + "le pseudo lui-meme et transmettre target_uuid.",
      }, 502);
    }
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

async function handleFriendsRespond(request, env, ctx, id) {
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: "bad_json" }, 400); }

  /* Le controle « suis-je bien le destinataire » plus bas ne vaut que parce
     que cet UUID vient du jeton : compare a un UUID fourni par l'appelant,
     il ne verifiait rien du tout. */
  const uuid = id.uuid;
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

async function handleFriendsRemove(request, env, ctx, id) {
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: "bad_json" }, 400); }

  const uuid = id.uuid;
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

async function handleFriendsList(request, env, ctx, id) {
  const uuid = id.uuid;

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
 * Le portefeuille est trouve/cree a partir de l'UUID Minecraft issu du jeton,
 * pas d'une session Base44 : le launcher n'a pas de compte Base44 par joueur.
 *
 * /wallet/credit et /wallet/debit ont ete retires. Ils acceptaient un montant
 * arbitraire : non authentifies, n'importe qui frappait de la monnaie pour
 * n'importe qui ; authentifies, un client modifie se serait credite lui-meme
 * a volonte. Un montant choisi par le client n'a sa place dans aucune des
 * deux versions.
 *
 * Ce qui les remplace ne prend jamais de montant en entree :
 *   - /wallet/claim-playtime verse ce que l'HORLOGE DU SERVEUR autorise ;
 *   - /promo/redeem verse ce que le code, valide ici, vaut au catalogue ;
 *   - /shop/buy debite le prix du catalogue.
 */

const MAX_BALANCE = 1e12;

/* Meme bareme que le portefeuille local (core/CurrencyManager.js). Les deux
   doivent rester d'accord : le mode hors-ligne compte localement, le mode
   Microsoft compte ici. */
const COINS_PER_HOUR = 30;
const MS_PER_HOUR = 3600000;
const MS_PER_COIN = MS_PER_HOUR / COINS_PER_HOUR;

/* Un seul versement ne couvre jamais plus d'une journee. Un compte cree il y
   a un an et reclame pour la premiere fois ne doit pas encaisser l'annee
   entiere d'un coup. */
const MAX_CLAIM_MS = 24 * 3600000;

/**
 * Ecrit une ligne au journal des transactions.
 *
 * Volontairement non bloquant pour l'operation qui l'appelle : le solde est
 * deja ecrit quand on arrive ici, et une panne du journal ne doit pas faire
 * echouer — ni surtout annuler — un mouvement qui a reussi. C'est exactement
 * ce qui se passait a l'achat : l'ecriture du journal se trouvait entre le
 * debit et l'attribution, hors du bloc de remboursement, si bien qu'une
 * panne du journal laissait le joueur debite, sans piece et sans remboursement.
 */
async function ledger(env, id, amount, type, description) {
  if (!amount) return;
  try {
    await base44Post(env, "/entities/CoinTransaction", {
      user_id: id.uuid,
      user_pseudo: id.name,
      amount,
      currency: "coins",
      type,
      description: String(description || "").slice(0, 200),
    });
  } catch (e) {
    console.error("CoinTransaction (" + type + "):", e.message);
  }
}

async function findOrCreateWallet(env, uuid, pseudo) {
  const records = await base44Get(env, "/entities/PlayerWallet", { user_id: uuid });
  if (Array.isArray(records) && records.length) return records[0];
  return base44Post(env, "/entities/PlayerWallet", {
    user_id: uuid,
    user_pseudo: pseudo || "",
    coins: 0,
    money: 0,
    playtime_ms: 0,
    last_claim_at: new Date().toISOString(),
    redeemed_codes: [],
  });
}

async function handleWalletGet(request, env, ctx, id) {
  let wallet;
  try {
    wallet = await findOrCreateWallet(env, id.uuid, id.name);
  } catch (e) {
    console.error("wallet/get:", e.message);
    return json({ ok: false, error: "backend_unreachable" }, 502);
  }

  return json({
    ok: true,
    coins: wallet.coins || 0,
    money: wallet.money || 0,
    playtime_ms: wallet.playtime_ms || 0,
    redeemed_codes: (wallet.redeemed_codes || []).length,
  });
}

/**
 * Verse les Ever Coins gagnes en jouant.
 *
 * Le client annonce combien de temps il a joue depuis le dernier versement.
 * Cette valeur n'est pas digne de confiance, et elle n'a pas besoin de
 * l'etre : elle ne peut que REDUIRE le versement. Le plafond, lui, vient de
 * l'horloge du serveur — le temps reellement ecoule depuis `last_claim_at`,
 * une valeur que seul le relais ecrit.
 *
 * Consequence : quel que soit le nombre d'appels, leur rythme ou ce qu'ils
 * declarent, un joueur ne peut pas gagner plus de COINS_PER_HOUR par heure
 * reelle. Appeler mille fois d'affilee rapporte exactement autant qu'appeler
 * une fois.
 *
 * `last_claim_at` n'avance que du temps effectivement converti en coins, pas
 * du temps observe : sans cela, chaque appel rapproche jetterait le reste et
 * le joueur perdrait la fraction d'heure en cours a chaque fois.
 */
async function handleClaimPlaytime(request, env, ctx, id) {
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: "bad_json" }, 400); }

  const declared = Number(body.played_ms);
  if (!Number.isFinite(declared) || declared < 0) {
    return json({ ok: false, error: "requete_invalide" }, 400);
  }

  return withWalletLock(env, id.uuid, async () => {
  let wallet;
  try {
    wallet = await findOrCreateWallet(env, id.uuid, id.name);
  } catch (e) {
    console.error("wallet/claim-playtime:", e.message);
    return json({ ok: false, error: "backend_unreachable" }, 502);
  }

  const now = Date.now();
  const lastRaw = Date.parse(wallet.last_claim_at || "");
  /* Portefeuille anterieur a ce champ, ou date illisible : on pose la borne
     maintenant et on ne verse rien. Le premier versement viendra au prochain
     appel, avec une reference sure. */
  if (!Number.isFinite(lastRaw)) {
    await base44Patch(env, "/entities/PlayerWallet/" + wallet.id,
                      { last_claim_at: new Date(now).toISOString() });
    return json({ ok: true, credited: 0, coins: wallet.coins || 0, reason: "reference_posee" });
  }

  /* Une horloge serveur qui reculerait donnerait un ecart negatif : on ne
     verse rien plutot que de creer de la monnaie a partir d'une anomalie. */
  const elapsed = Math.min(Math.max(0, now - lastRaw), MAX_CLAIM_MS);
  const grantedMs = Math.min(elapsed, declared);
  const coins = Math.floor(grantedMs / MS_PER_COIN);

  if (coins <= 0) {
    return json({ ok: true, credited: 0, coins: wallet.coins || 0 });
  }

  const consumedMs = coins * MS_PER_COIN;
  const before = wallet.coins || 0;
  const after = Math.min(before + coins, MAX_BALANCE);

  await base44Patch(env, "/entities/PlayerWallet/" + wallet.id, {
    coins: after,
    playtime_ms: (wallet.playtime_ms || 0) + consumedMs,
    last_claim_at: new Date(lastRaw + consumedMs).toISOString(),
  });
  await ledger(env, id, after - before, "reward", "temps de jeu");

  return json({ ok: true, credited: after - before, coins: after });
  });
}

/* ------------------------------------------------------------------------
 * Codes promotionnels
 * ------------------------------------------------------------------------
 *
 * La validation a lieu ici, pas dans le launcher : un client modifie ne peut
 * pas s'attribuer un code qu'il n'a pas, et le credit atterrit dans le
 * portefeuille serveur — le seul que la boutique sache debiter en mode
 * Microsoft.
 *
 * Le code en clair ne quitte jamais cette fonction : seule son empreinte est
 * enregistree, comme cote launcher.
 */

const PROMO_MIN_LEN = 16;

async function handlePromoRedeem(request, env, ctx, id) {
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: "bad_json" }, 400); }

  /* Meme normalisation que core/PromoCodeManager.js : un copier-coller
     ramene souvent espaces insecables et caracteres de largeur nulle. Les
     deux doivent normaliser a l'identique, sinon une empreinte calculee ici
     ne correspond pas a celle calculee la-bas. */
  const code = String(body.code || "").replace(/[\s\u00A0\u200B-\u200D\uFEFF]/g, "");
  if (code.length < PROMO_MIN_LEN || code.length > 4096 || !/^[A-Za-z0-9]+$/.test(code)) {
    return json({ ok: false, error: "code_invalide" }, 400);
  }

  const hash = (await sha256Hex(code)).toLowerCase();
  const entry = PROMO_BY_HASH.get(hash);
  if (!entry) return json({ ok: false, error: "code_invalide" }, 404);

  /* Le verrou ne couvre que la partie qui touche au portefeuille : un code
     mal forme ou inconnu est refuse plus haut, sans rien immobiliser. */
  return withWalletLock(env, id.uuid, async () => {
  let wallet;
  try {
    wallet = await findOrCreateWallet(env, id.uuid, id.name);
  } catch (e) {
    console.error("promo/redeem:", e.message);
    return json({ ok: false, error: "backend_unreachable" }, 502);
  }

  const already = Array.isArray(wallet.redeemed_codes) ? wallet.redeemed_codes : [];
  if (already.includes(hash)) {
    return json({ ok: false, error: "deja_utilise", coins: wallet.coins || 0 }, 409);
  }

  const before = wallet.coins || 0;
  const coins = Math.max(0, Math.floor(Number(entry.coins) || 0));
  const after = Math.min(before + coins, MAX_BALANCE);

  /* L'empreinte est enregistree dans la meme ecriture que le solde : une
     panne entre les deux permettrait de rejouer le code. */
  await base44Patch(env, "/entities/PlayerWallet/" + wallet.id, {
    coins: after,
    redeemed_codes: already.concat([hash]),
  });
  await ledger(env, id, after - before, "reward", "code " + (entry.label || "sans libelle"));

  return json({ ok: true, credited: after - before, coins: after, label: entry.label || null });
  });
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

/* Serialise les ecritures du portefeuille d'un meme joueur.
 *
 * Le schema lire-comparer-ecrire n'est pas sur face a deux requetes
 * simultanees : toutes deux lisent le meme solde, toutes deux passent le
 * controle, toutes deux ecrivent. Base44 n'offre ni transaction ni ecriture
 * conditionnelle.
 *
 * PORTEE — le point qui manquait. Ce verrou ne couvrait que /shop/buy, alors
 * que TROIS routes ecrivent le portefeuille de cette facon : /shop/buy,
 * /promo/redeem et /wallet/claim-playtime. Serialiser les achats entre eux
 * laissait donc passer le croisement le plus facile a declencher — un achat
 * contre un versement. Le versement lit le solde AVANT le debit, puis ecrit
 * son propre total : le debit est efface et la piece reste acquise. Une
 * piece gratuite, depuis un seul client, sans avoir a viser deux centres de
 * donnees. Les trois routes prennent desormais le meme verrou.
 *
 * IMPLEMENTATION — deux etages. Le verrou s'appuie desormais sur un objet
 * durable (`WalletGate`), unique au monde par joueur et sans concurrence
 * interne : c'est un verrou au sens strict. Le verrou KV historique reste en
 * repli, pour le cas ou le binding manquerait ; il attrape le double-clic et
 * la rafale de reessais, mais deux requetes simultanees arrivant dans deux
 * centres de donnees differents peuvent y passer. Voir `withWalletLock`.
 *
 * Refuser n'est jamais destructeur : l'achat n'a pas eu lieu, et le
 * versement de temps de jeu n'avance `last_claim_at` qu'en cas de succes —
 * la duree reste donc due et sera reproposee au passage suivant.
 */
const BUY_LOCK_TTL_SEC = 15;
const GATE_TTL_MS = BUY_LOCK_TTL_SEC * 1000;

/**
 * Point de serialisation reel : un objet durable par joueur.
 *
 * C'est ce qui manquait au verrou KV. KV est a coherence eventuelle et son
 * schema lire-puis-ecrire n'est pas atomique : deux requetes simultanees y
 * lisent toutes deux « libre ». Un objet durable, lui, est UNIQUE au monde
 * pour un identifiant donne, et son gestionnaire s'execute sans concurrence.
 * Le controle et la prise ci-dessous ne comportent aucun `await` entre eux :
 * ils sont donc indivisibles, et deux preneurs ne peuvent pas passer.
 *
 * La detention porte une date plutot qu'un simple drapeau. Si le Worker
 * disparait entre la prise et la remise — exception non rattrapee, instance
 * recyclee — le verrou se libererait sinon jamais, et le joueur ne pourrait
 * plus rien acheter. Passe GATE_TTL_MS, une detention est donc consideree
 * comme abandonnee. C'est la meme duree que le TTL du verrou KV qu'il
 * remplace.
 */
export class WalletGate {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.tenuDepuis = 0;
  }

  async fetch(request) {
    const chemin = new URL(request.url).pathname;

    if (chemin === "/prendre") {
      const maintenant = Date.now();
      /* Aucun `await` entre la lecture et l'ecriture : c'est ce qui rend la
         prise indivisible. Ne rien intercaler ici. */
      if (this.tenuDepuis && maintenant - this.tenuDepuis < GATE_TTL_MS) {
        return new Response("occupe", { status: 409 });
      }
      this.tenuDepuis = maintenant;
      return new Response("pris", { status: 200 });
    }

    if (chemin === "/rendre") {
      this.tenuDepuis = 0;
      return new Response("rendu", { status: 200 });
    }

    return new Response("inconnu", { status: 404 });
  }
}

/**
 * Serialise les ecritures du portefeuille d'un meme joueur.
 *
 * Deux implementations, dans cet ordre :
 *
 *   1. l'objet durable ci-dessus, quand le binding est present — c'est un
 *      verrou au sens strict ;
 *   2. a defaut, le verrou KV historique, qui attrape le double-clic et la
 *      rafale de reessais mais laisse passer deux requetes simultanees
 *      arrivant dans deux centres de donnees differents.
 *
 * Ce repli n'est pas de la prudence decorative. Le binding demande une
 * migration dans wrangler.toml : deployer le code sans elle donnerait, sans
 * repli, un relais dont TOUTES les routes de portefeuille tombent en panne.
 * Avec lui, le pire cas est le comportement d'hier.
 */
async function withWalletLock(env, uuid, run) {
  if (env.WALLET_GATE) {
    let stub = null;
    let pris = false;
    try {
      stub = env.WALLET_GATE.get(env.WALLET_GATE.idFromName(uuid));
      const r = await stub.fetch("https://wallet-gate/prendre");
      if (r.status === 409) {
        return json({ ok: false, error: "operation_en_cours" }, 409);
      }
      pris = r.status === 200;
    } catch (e) {
      /* Objet durable injoignable : on retombe sur le verrou KV plus bas
         plutot que de refuser une operation legitime. */
      console.error("wallet-gate:", e && e.message);
      pris = false;
      stub = null;
    }

    if (pris) {
      try {
        return await run();
      } finally {
        try { await stub.fetch("https://wallet-gate/rendre"); }
        catch { /* le delai d'abandon fera le menage */ }
      }
    }
  }

  return withKvLock(env, uuid, run);
}

/** Verrou historique, sur KV. Repli quand l'objet durable n'est pas la. */
async function withKvLock(env, uuid, run) {
  const key = "buy:" + uuid;
  try {
    if (await env.PRESENCE.get(key)) {
      return json({ ok: false, error: "operation_en_cours" }, 409);
    }
    await env.PRESENCE.put(key, "1", { expirationTtl: BUY_LOCK_TTL_SEC });
  } catch { /* KV indisponible : on continue sans verrou plutot que de refuser */ }

  try {
    return await run();
  } finally {
    try { await env.PRESENCE.delete(key); } catch { /* le TTL fera le menage */ }
  }
}

async function handleShopBuy(request, env, ctx, id) {
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: "bad_json" }, 400); }

  const cosmeticId = String(body.cosmetic_id || "");
  const item = CATALOG_BY_ID.get(cosmeticId);
  if (!item) return json({ ok: false, error: "piece_inconnue" }, 404);

  return withWalletLock(env, id.uuid, async () => {
    let already;
    try {
      already = await base44Get(env, "/entities/PlayerCosmetic",
                                { user_id: id.uuid, cosmetic_id: item.id });
    } catch (e) {
      console.error("shop/buy:", e.message);
      return json({ ok: false, error: "backend_unreachable" }, 502);
    }
    if (Array.isArray(already) && already.length) {
      return json({ ok: false, error: "deja_possede" }, 409);
    }

    const wallet = await findOrCreateWallet(env, id.uuid, id.name);
    const before = wallet.coins || 0;
    if (before < item.price) {
      return json({ ok: false, error: "solde_insuffisant",
                    missing: item.price - before, coins: before }, 409);
    }
    const after = before - item.price;

    await base44Patch(env, "/entities/PlayerWallet/" + wallet.id, { coins: after });

    /* L'attribution suit immediatement le debit. Le journal, lui, vient
       APRES et ne peut plus faire echouer l'achat : quand il se trouvait
       entre les deux, sa panne laissait le joueur debite, sans piece et
       sans remboursement, parce qu'elle survenait hors du bloc ci-dessous. */
    try {
      await base44Post(env, "/entities/PlayerCosmetic", {
        user_id: id.uuid, user_pseudo: id.name,
        cosmetic_id: item.id, acquired_at: new Date().toISOString(),
      });
    } catch (e) {
      console.error("shop/buy grant:", e.message);
      await base44Patch(env, "/entities/PlayerWallet/" + wallet.id, { coins: before });
      await ledger(env, id, item.price, "refund", "annulation achat " + item.id);
      return json({ ok: false, error: "achat_echoue_rembourse" }, 502);
    }

    await ledger(env, id, -item.price, "purchase", "achat " + item.id);
    return json({ ok: true, item, coins: after });
  });
}

async function handleShopOwned(request, env, ctx, id) {
  let records;
  try {
    records = await base44Get(env, "/entities/PlayerCosmetic", { user_id: id.uuid });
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

/* Duree de vie d'une annonce, et cadence a laquelle les deux annonceurs
   (le launcher et le mod en jeu) la renouvellent.

   C'etait 90 s pour un renouvellement toutes les 45 s. Chaque annonce est
   une ECRITURE KV, et le plan gratuit en plafonne un millier par jour :
   deux annonceurs a 45 s consommaient 160 ecritures par joueur et par
   heure, soit le quota d'une journee entiere en six heures de jeu a un
   seul joueur. La marge etait donc nulle avant meme le deuxieme joueur.

   Le TTL passe a 330 s pour un renouvellement toutes les 150 s : la
   presence peut avoir jusqu'a deux minutes et demie de retard, ce qui
   n'a aucune importance pour une icone « en ligne », et l'addition tombe
   a 48 ecritures par joueur-heure. Le rapport 330/150 laisse deux
   renouvellements manques avant l'oubli — une requete perdue ne fait plus
   clignoter le joueur.

   Les trois valeurs doivent rester d'accord : ANNOUNCE_SEC dans
   mods-source/.../EverGreenPresence.java et RENEW_MS dans
   core/ApiManager.js, toutes deux nettement sous ce TTL. */
/* Revision : 900 s de duree de vie pour un renouvellement toutes les 300 s.
   Avec la deduplication d'ecriture ci-dessous (voir handlePresenceAnnounce),
   les deux annonceurs ne coutent plus qu'UNE ecriture par periode :

       avant, 330/150 et deux annonceurs   ->   48 ecritures/joueur-heure
       apres, 900/300 et deduplication     ->   12 ecritures/joueur-heure

   Soit environ 83 joueur-heures par jour dans le millier d'ecritures du
   plan gratuit, contre 21 auparavant. Ce qu'on paie : un badge peut
   persister jusqu'a quinze minutes apres une fermeture brutale du jeu. Un
   depart propre l'efface immediatement (DELETE), donc le cas ne se presente
   qu'apres un plantage ou une coupure. */
const PRESENCE_TTL_SEC = 900;

/* En deca de cet age, une annonce identique n'est pas reecrite. Doit rester
   nettement sous PRESENCE_TTL_SEC : c'est ce rapport qui garantit qu'une
   requete perdue ne fait pas disparaitre le badge. */
const PRESENCE_REFRESH_MS = 300000;

const PRESENCE_NAME_RE = /^[A-Za-z0-9_]{3,16}$/;

function presenceKey(uuid) {
  return "p:" + uuid;
}

/* ------------------------------------------------------------------------
 * Jeton de presence
 * ------------------------------------------------------------------------
 *
 * L'annonce etait ouverte a tous. Le raisonnement d'origine — « le badge
 * est decoratif, rien ne repose dessus » — tenait sur le contenu, mais pas
 * sur le COUT : chaque annonce est une ecriture KV, et le plan gratuit en
 * plafonne un millier par jour. Une route d'ecriture non authentifiee, meme
 * decorative, est donc un robinet que n'importe qui peut ouvrir sur le
 * quota de tout le monde. Le DELETE, lui, acceptait un UUID quelconque :
 * effacer le badge d'un autre joueur ne demandait qu'une requete.
 *
 * Pourquoi un jeton dedie plutot que le jeton Mojang
 * ------------------------------------------------------------------------
 *
 * Parce que l'annonceur en jeu est le mod Java, qui n'a pas le jeton du
 * launcher sous la main — c'etait la raison meme de laisser la route
 * ouverte. On garde donc cette contrainte et on la contourne proprement :
 * le launcher, qui EST authentifie, demande au relais un jeton de session
 * lie a son identite verifiee, et le depose dans config.json. Le mod le lit
 * et le presente. Il ne prouve rien d'autre que « le launcher EverGreen de
 * ce joueur m'a delivre ceci », ce qui est exactement ce qu'il faut ici.
 *
 * L'UUID et le pseudo viennent desormais du jeton, jamais du corps : on ne
 * peut plus annoncer ni effacer la presence d'autrui, meme en connaissant
 * son UUID.
 *
 * Cout : zero ecriture, zero lecture. Voir le bloc « sans etat » ci-dessous.
 *
 * ------------------------------------------------------------------------
 * Pourquoi le jeton est SANS ETAT
 * ------------------------------------------------------------------------
 *
 * La premiere version rangeait l'empreinte du jeton dans KV. C'etait le
 * reflexe correct pour un jeton de session ordinaire — et c'etait faux ici,
 * pour une raison mesurable :
 *
 *   - frapper un jeton = 1 ecriture KV ;
 *   - chaque annonce = 1 lecture KV rien que pour relire l'identite,
 *     avant meme l'ecriture de la presence elle-meme.
 *
 * Or l'annonce est, par construction, la route au volume le plus eleve du
 * relais (un joueur connecte annonce toutes les 150 s). On payait donc en
 * lectures la verification d'un jeton dont le contenu tient en soixante
 * octets, et en ecritures une frappe qui ne conserve rien d'utile.
 *
 * Un jeton signe porte son propre contenu et sa propre date de peremption :
 * le relais le verifie en recalculant le HMAC, sans rien demander a
 * personne. Le secret ne quitte jamais le relais, donc nul ne peut en
 * fabriquer un — c'est exactement la garantie que donnait KV, au meme prix
 * cryptographique et a cout de stockage nul.
 *
 * Ce que l'on perd, et qu'il faut assumer
 * ------------------------------------------------------------------------
 *
 * La revocation avant echeance. Un jeton emis reste valable jusqu'a sa date
 * (douze heures), meme si le joueur est banni entre-temps. C'est acceptable
 * ICI et nulle part ailleurs : ce jeton n'ouvre que l'annonce d'un badge de
 * presence pour SA PROPRE identite. Il ne donne acces ni au portefeuille,
 * ni a la boutique, ni a la licence — toutes ces routes passent par
 * `auth: true`, donc par le jeton Mojang, revocable, lui.
 *
 * En clair : le pire qu'un jeton vole permette est d'afficher « en ligne »
 * un joueur qui ne l'est pas, jusqu'a douze heures. Le stockage KV ne
 * protegeait d'ailleurs pas davantage — rien ne supprimait jamais une
 * empreinte avant son expiration.
 */
const PRESENCE_TOKEN_TTL_SEC = 12 * 3600;

/* Version dans la chaine signee ET dans le jeton : le jour ou le format
   change, les anciens jetons cessent de valider au lieu d'etre relus de
   travers. */
const PT_VERSION = "pt1";

/* Secret dedie si l'exploitant en pose un, cle de serveur sinon.
 *
 * La cle de serveur est deja un secret du relais, partage avec le plugin.
 * S'en servir ici n'affaiblit rien tant que les deux usages sont separes
 * par un domaine distinct : la chaine de presence commence par « pt1| », la
 * chaine de verdict par « v1| ». Aucun jeton de presence ne peut donc etre
 * resservi comme signature de verdict, ni l'inverse.
 *
 * S'il manque les deux, la presence est desactivee — echec FERME : pas de
 * badge, plutot qu'un jeton signe par la chaine vide. */
function secretPresence(env) {
  return (env && (env.PRESENCE_SECRET || env.SERVER_KEY)) || "";
}

function b64urlEncoder(texte) {
  const octets = new TextEncoder().encode(texte);
  let bin = "";
  for (const o of octets) bin += String.fromCharCode(o);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64urlDecoder(s) {
  const b = s.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b + "=".repeat((4 - (b.length % 4)) % 4));
  const octets = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) octets[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(octets);
}

async function hmacHex(secret, message) {
  const cle = await cleHmac(secret);
  const brut = await crypto.subtle.sign("HMAC", cle, new TextEncoder().encode(message));
  return [...new Uint8Array(brut)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/* Exportees pour les tests : ils doivent pouvoir frapper un jeton et
   verifier qu'un jeton bricole est refuse, sans passer par Mojang. */
export async function frapperJetonPresence(secret, uuid, name, expireA) {
  const charge = b64urlEncoder(JSON.stringify({ u: uuid, n: name || "", x: expireA }));
  return PT_VERSION + "." + charge + "." + (await hmacHex(secret, PT_VERSION + "|" + charge));
}

/**
 * Rend { uuid, name } si le jeton est authentique et non perime, null sinon.
 *
 * L'ordre compte : on verifie la SIGNATURE avant de decoder la charge. Sans
 * cela, on ferait tourner un decodeur base64 puis un analyseur JSON sur des
 * octets choisis par l'attaquant — surface d'attaque gratuite pour rien.
 */
export async function lireJetonPresence(secret, jeton, maintenant = Date.now()) {
  if (!secret || typeof jeton !== "string" || jeton.length > 512) return null;

  const parts = jeton.split(".");
  if (parts.length !== 3) return null;
  const [version, charge, signature] = parts;
  if (version !== PT_VERSION) return null;
  if (!/^[A-Za-z0-9_-]{1,400}$/.test(charge)) return null;
  if (!/^[0-9a-f]{64}$/.test(signature)) return null;

  const attendue = await hmacHex(secret, version + "|" + charge);
  if (!egalConstant(signature, attendue)) return null;

  let d;
  try { d = JSON.parse(b64urlDecoder(charge)); } catch { return null; }
  if (!d || typeof d !== "object") return null;
  if (!UUID_RE.test(d.u || "")) return null;
  if (typeof d.x !== "number" || !(d.x > maintenant)) return null;

  return { uuid: d.u, name: typeof d.n === "string" ? d.n : "" };
}

/* ------------------------------------------------------------------------
 * Session de relais : ce que la preuve par certificat delivre
 * ------------------------------------------------------------------------
 *
 * Refaire la preuve cryptographique a chaque requete couterait deux
 * verifications RSA par appel, et obligerait le launcher a retourner chez
 * Mojang sans cesse. Le relais frappe donc, une fois la preuve faite, un
 * jeton qui vaut identite — exactement comme le jeton de presence, dont ce
 * qui suit est le decalque.
 *
 * Prefixe de version distinct (« ss1 » contre « pt1 ») et domaine de
 * signature distinct : un jeton de presence ne peut pas etre resservi comme
 * jeton de session, ni l'inverse.
 */
export async function frapperJetonSession(secret, uuid, name, expireA) {
  const charge = b64urlEncoder(JSON.stringify({ u: uuid, n: name || "", x: expireA }));
  return SS_VERSION + "." + charge + "." + (await hmacHex(secret, SS_VERSION + "|" + charge));
}

/**
 * Rend { uuid, name } si le jeton est authentique et non perime.
 *
 * Signature verifiee AVANT de decoder la charge, pour la meme raison que
 * pour le jeton de presence : ne pas faire tourner un decodeur base64 puis
 * un analyseur JSON sur des octets choisis par l'attaquant.
 */
export async function lireJetonSession(secret, jeton, maintenant = Date.now()) {
  if (!secret || typeof jeton !== "string" || jeton.length > 512) return null;

  const parts = jeton.split(".");
  if (parts.length !== 3) return null;
  const [version, charge, signature] = parts;
  if (version !== SS_VERSION) return null;
  if (!/^[A-Za-z0-9_-]{1,400}$/.test(charge)) return null;
  if (!/^[0-9a-f]{64}$/.test(signature)) return null;

  const attendue = await hmacHex(secret, version + "|" + charge);
  if (!egalConstant(signature, attendue)) return null;

  let d;
  try { d = JSON.parse(b64urlDecoder(charge)); } catch { return null; }
  if (!d || typeof d !== "object") return null;
  if (!UUID_RE.test(d.u || "")) return null;
  if (typeof d.x !== "number" || !(d.x > maintenant)) return null;

  return { uuid: d.u, name: typeof d.n === "string" ? d.n : "" };
}

/**
 * Delivre un defi a signer.
 *
 * Sans defi, une preuve serait rejouable indefiniment : le certificat et sa
 * signature Mojang circulent en clair, et quiconque en intercepterait une
 * copie pourrait se faire passer pour son porteur. Le defi est tire au sort
 * ici, garde en KV, et consomme a l'usage.
 *
 * Volontairement non authentifie : c'est la premiere etape de
 * l'authentification. Il ne revele rien — un nombre aleatoire — et
 * l'ecretage par adresse borne le debit.
 */
async function handleDefi(request, env) {
  const secret = secretPresence(env);
  if (!secret) {
    return json({
      ok: false,
      error: "session_indisponible",
      detail: "aucun secret de signature (PRESENCE_SECRET ou SERVER_KEY)",
    }, 503);
  }

  const defi = await frapperDefi(secret, Date.now() + DEFI_TTL_SEC * 1000);
  return json({ ok: true, defi, ttl: DEFI_TTL_SEC });
}

/* Prefixe de version du defi. Distinct de ceux des jetons de presence
   (« pt1 ») et de session (« ss1 »), et domaine de signature distinct : un
   defi ne peut pas etre resservi comme jeton, ni l'inverse. */
const DEFI_VERSION = "d1";

/**
 * Frappe un defi signe, que le relais n'a pas besoin de retenir.
 *
 * ------------------------------------------------------------------------
 * Pourquoi il n'est plus range en KV
 * ------------------------------------------------------------------------
 *
 * Il l'etait : une ecriture par appel, sur une route OUVERTE. Le fichier
 * decrit pourtant, quelques centaines de lignes plus haut, pourquoi le
 * compteur d'ecretage a du quitter KV — « la faille la plus grave du
 * relais » : une ecriture declenchable sans identifiant epuise en quelques
 * secondes un quota de mille ecritures par jour.
 *
 * `/v1/defi` refaisait exactement cela. Le raisonnement qui l'a laissee
 * passer est ecrit dans la table des routes : « elles ne touchent pas
 * Base44, d'ou le plafond large ». C'est vrai, et c'est a cote du sujet —
 * la ressource rare ici n'est ni Base44 ni Mojang, c'est KV. A 240 requetes
 * par minute, une seule adresse posait 345 600 ecritures par jour.
 *
 * Et la consequence n'etait pas un simple depassement de quota : KV sature,
 * plus aucun defi ne s'enregistre, donc PLUS PERSONNE NE PEUT SE CONNECTER.
 * Un inconnu pouvait fermer l'authentification de tous les joueurs.
 *
 * ------------------------------------------------------------------------
 * Ce qui remplace le stockage
 * ------------------------------------------------------------------------
 *
 * Le defi se porte lui-meme : un alea, une date d'expiration, et un HMAC de
 * l'ensemble. Le relais le reconnait a la signature, sans avoir rien
 * retenu. Emettre un defi ne coute donc plus rien du tout.
 *
 * Le non-rejeu, lui, reste garanti par KV — mais l'ecriture se fait dans
 * `/v1/session`, APRES verification complete de la preuve. Il faut donc un
 * certificat Mojang valide ET la cle privee correspondante pour provoquer
 * une seule ecriture. Un inconnu n'en obtient aucune.
 */
export async function frapperDefi(secret, expireA) {
  const brut = new Uint8Array(24);
  crypto.getRandomValues(brut);
  const nonce = [...brut].map((b) => b.toString(16).padStart(2, "0")).join("");

  const charge = b64urlEncoder(JSON.stringify({ n: nonce, x: expireA }));
  return DEFI_VERSION + "." + charge + "."
       + (await hmacHex(secret, DEFI_VERSION + "|" + charge));
}

/**
 * Rend { nonce, expireA } si le defi vient bien de nous et n'est pas perime.
 *
 * Signature verifiee AVANT de decoder la charge, comme pour les deux autres
 * jetons : on ne fait pas tourner un decodeur base64 puis un analyseur JSON
 * sur des octets choisis par l'appelant.
 */
export async function lireDefi(secret, defi, maintenant = Date.now()) {
  if (!secret || typeof defi !== "string" || defi.length > 512) return null;

  const parts = defi.split(".");
  if (parts.length !== 3) return null;
  const [version, charge, signature] = parts;
  if (version !== DEFI_VERSION) return null;
  if (!/^[A-Za-z0-9_-]{1,400}$/.test(charge)) return null;
  if (!/^[0-9a-f]{64}$/.test(signature)) return null;

  const attendue = await hmacHex(secret, version + "|" + charge);
  if (!egalConstant(signature, attendue)) return null;

  let d;
  try { d = JSON.parse(b64urlDecoder(charge)); } catch { return null; }
  if (!d || typeof d !== "object") return null;
  if (!/^[0-9a-f]{48}$/.test(d.n || "")) return null;
  if (typeof d.x !== "number" || !(d.x > maintenant)) return null;

  return { nonce: d.n, expireA: d.x };
}

/**
 * Echange une preuve par certificat contre une session de relais.
 *
 * Trois controles, dans cet ordre, et chacun pour une raison propre :
 *
 *   1. le defi a bien ete emis par nous et n'a pas deja servi — sinon la
 *      preuve serait rejouable ;
 *   2. Mojang atteste que la cle publique appartient a cet UUID, et le
 *      demandeur possede la cle privee — c'est la preuve elle-meme ;
 *   3. le profil signe lie ce meme UUID a un pseudo — le certificat ne
 *      couvre pas le pseudo, et le relais s'en sert partout.
 *
 * Le motif d'echec est toujours rendu, et distinct par cause. Les fondre en
 * un seul refus est exactement ce qui a rendu la panne du 13/09/2026
 * indiagnostiquable pendant des heures.
 */
async function handleSession(request, env) {
  const secret = secretPresence(env);
  if (!secret) {
    /* Le motif est nomme, mais pas l'etat des variables : cette route est
       ouverte, et enumerer l'environnement n'a pas a l'etre. Un secret
       POSE MAIS VIDE tombe ici comme un secret absent — c'etait le cas le
       13/09/2026, et `wrangler secret list` ne pouvait pas le montrer :
       il n'affiche que des noms. Poser la valeur suffit a lever ce 503. */
    return json({
      ok: false,
      error: "session_indisponible",
      detail: "aucun secret de signature (PRESENCE_SECRET ou SERVER_KEY)",
    }, 503);
  }
  if (!env.PRESENCE) return json({ ok: false, error: "stockage_indisponible" }, 503);

  let corps;
  try { corps = await request.json(); }
  catch { return json({ ok: false, error: "bad_json" }, 400); }

  const defi = String((corps && corps.defi) || "");

  /* Le defi se reconnait a sa signature, sans lecture KV : il se porte
     lui-meme depuis qu'emettre un defi ne doit plus rien couter. Le motif
     couvre les trois cas — forge, expire, format — et c'est voulu : les
     distinguer renseignerait un attaquant sans aider personne d'autre. */
  const vuDefi = await lireDefi(secret, defi);
  if (!vuDefi) return json({ ok: false, error: "defi_inconnu_ou_expire" }, 401);

  const verdict = await CertificatMojang.verifierPreuve({
    uuid: corps.uuid,
    expiresAt: corps.expiresAt,
    publicKey: corps.publicKey,
    signatureMojang: corps.signatureMojang,
    defi,
    signatureDefi: corps.signatureDefi,
  }, clesCertificat(env));

  if (!verdict.ok) {
    return json({ ok: false, error: "preuve_refusee", motif: verdict.motif }, 401);
  }

  const profil = await CertificatMojang.verifierProfilSigne(
    corps.profil, verdict.uuid, clesProfil(env));
  if (!profil.ok) {
    return json({ ok: false, error: "profil_refuse", motif: profil.motif }, 401);
  }

  /* Non-rejeu, et seulement maintenant.
   *
   * Un defi ne vaut qu'une fois : sans cela, quiconque obtiendrait une copie
   * d'une preuve pourrait s'en resservir jusqu'a expiration. La marque va en
   * KV — mais APRES les deux verifications de signature, qui ne coutent que
   * du temps processeur. Provoquer une ecriture exige donc un certificat
   * Mojang valide et la cle privee qui va avec ; un inconnu n'en obtient
   * aucune, et c'est toute la difference avec l'ancienne version, qui
   * ecrivait des la demande de defi.
   *
   * La marque expire avec le defi : la retenir plus longtemps n'apporterait
   * rien qu'un encombrement, un defi perime etant deja refuse plus haut.
   *
   * CE QUE CE CONTROLE NE FAIT PAS, et qu'il ne faut pas lui preter : il
   * n'est pas atomique. KV n'offre aucune comparaison-et-echange, donc deux
   * requetes simultanees portant la MEME preuve peuvent toutes deux passer le
   * `get` avant que l'une n'ecrive. On ne peut pas faire mieux avec ce
   * stockage, et ce n'est pas grave ici : se servir d'une preuve exige la cle
   * privee du compte. Gagner la course ne donne donc qu'un second jeton de
   * session pour une identite qu'on possedait deja — aucun droit de plus.
   *
   * Le vrai rempart contre le rejeu d'une preuve interceptee reste donc TLS,
   * et la duree tres courte du defi. C'est ecrit parce qu'un lecteur pourrait
   * supposer l'atomicite et s'appuyer dessus pour autre chose. */
  const cle = "defi-utilise:" + vuDefi.nonce;
  if (await env.PRESENCE.get(cle)) {
    return json({ ok: false, error: "defi_deja_utilise" }, 401);
  }
  const resteSec = Math.ceil((vuDefi.expireA - Date.now()) / 1000);
  if (resteSec > 0) {
    await env.PRESENCE.put(cle, "1", { expirationTtl: Math.max(resteSec, 60) });
  }

  const expireA = Date.now() + SESSION_TTL_SEC * 1000;
  const jeton = await frapperJetonSession(secret, verdict.uuid, profil.name, expireA);
  return json({
    ok: true,
    token: jeton,
    ttl: SESSION_TTL_SEC,
    uuid: verdict.uuid,
    name: profil.name,
  });
}

/** Frappe un jeton de presence pour l'identite deja prouvee par Mojang. */
async function handlePresenceToken(request, env, ctx, id) {
  const secret = secretPresence(env);
  if (!secret) return json({ ok: false, error: "presence_indisponible" }, 503);

  const jeton = await frapperJetonPresence(
    secret, id.uuid, id.name, Date.now() + PRESENCE_TOKEN_TTL_SEC * 1000);
  return json({ ok: true, token: jeton, ttl: PRESENCE_TOKEN_TTL_SEC });
}

/** Ma propre presence : ce que le jeu a annonce pour CE compte (Rich Presence). */
async function handleMaPresence(request, env, ctx, id) {
  const brut = await env.PRESENCE.get(presenceKey(id.uuid));
  let p = null;
  try { p = brut ? JSON.parse(brut) : null; } catch { p = null; }
  return json({
    ok: true,
    etat: p ? "jeu" : "",
    version: p ? String(p.version || "") : "",
    server: p ? String(p.server || "") : "",
  });
}

/** Identite portee par l'en-tete de presence, sans aucun acces a KV. */
async function identitePresence(request, env) {
  return await lireJetonPresence(
    secretPresence(env),
    (request.headers.get("X-EverGreen-Presence") || "").trim());
}

/* ------------------------------------------------------------------------
 * Cache de presence en memoire d'isolat
 * ------------------------------------------------------------------------
 *
 * Sans lui, /v1/check coute un nombre de lectures KV QUADRATIQUE en
 * nombre de joueurs connectes.
 *
 * Le calcul, parce qu'il n'est pas evident : chaque client interroge la
 * route pour la liste entiere des joueurs du serveur. Avec P joueurs, ce
 * sont P clients qui demandent chacun P UUID, et KV n'a pas de lecture
 * groupee — chaque UUID est une lecture. Soit P² lectures par tour de
 * rafraichissement.
 *
 *     P = 10   ->    18 000 lectures/h    quota atteint en  5 h 30
 *     P = 20   ->    72 000 lectures/h    quota atteint en  1 h 24
 *     P = 50   ->   450 000 lectures/h    quota atteint en    13 min
 *
 * (100 000 lectures/jour sur le plan gratuit.) Le serveur devenait donc
 * d'autant plus vite injoignable qu'il avait du succes.
 *
 * Ce cache casse la quadratique : les P clients demandent les MEMES P
 * UUID, quasiment en meme temps. Une seule lecture par UUID et par
 * fenetre suffit a les servir tous, ce qui ramene le cout a P lectures
 * par fenetre — lineaire.
 *
 * Ses limites, parce qu'il faut les connaitre pour ne pas s'appuyer
 * dessus a tort :
 *
 *  - il vit dans l'isolat, que Cloudflare recycle sans prevenir ;
 *  - plusieurs isolats peuvent servir en parallele, chacun avec le sien.
 *
 * Les deux ne coutent que des lectures supplementaires, jamais une
 * reponse fausse dans le sens dangereux : une entree expiree est relue,
 * jamais servie. Et la donnee elle-meme est decorative (un badge), donc
 * un badge en retard de dix secondes n'a aucune consequence. */
/* Trente secondes, et non dix.
 *
 * Le calcul apres cache, a vingt joueurs rafraichissant toutes les 60 s :
 * les requetes arrivent en continu, une toutes les trois secondes environ.
 * Chaque fenetre de cache coute une lecture par UUID, quel que soit le
 * nombre de clients servis pendant cette fenetre. Le cout horaire est donc
 * P x (3600 / fenetre) :
 *
 *     fenetre 10 s   ->   7 200 lectures/h   quota en 14 h
 *     fenetre 30 s   ->   2 400 lectures/h   quota en 41 h
 *
 * Ce qu'on paie en echange : une presence peut avoir jusqu'a trente
 * secondes de retard pour un client servi par un AUTRE isolat que celui
 * qui a vu l'annonce. Dans l'isolat qui l'a vue, il n'y a aucun retard —
 * l'annonce et le depart invalident l'entree directement.
 *
 * Trente secondes restent tres en dessous de la granularite de la donnee
 * elle-meme : elle est renouvelee toutes les 150 s et vit 330 s. Un cache
 * plus fin que sa source ne rend rien de plus juste, il coute seulement
 * plus cher. */
const PRESENCE_CACHE_MS = 30000;
const presenceCache = new Map();

/* Rend l'ENREGISTREMENT vu, ou null. Il ne rendait qu'un booleen : la valeur
   lue etait jetee aussitot, ce qui suffisait au badge — « ce joueur est des
   notres » — mais pas aux cosmetiques, qui demandent de savoir CE QU'IL
   PORTE. La lecture KV etait deja payee ; seule sa valeur etait perdue. */
async function presenceVue(env, uuid) {
  const maintenant = Date.now();
  const e = presenceCache.get(uuid);
  if (e && e.exp > maintenant) return e.la;

  const v = await env.PRESENCE.get(presenceKey(uuid));
  let la = null;
  if (v !== null && v !== undefined) {
    /* Une entree illisible vaut « present, sans cosmetique » plutot que
       « absent » : le badge ne doit pas disparaitre pour un defaut de
       serialisation. */
    try { la = JSON.parse(v); } catch { la = {}; }
  }

  /* Purge par balayage plutot que par minuteur : un Worker n'a pas de fil
     de fond, et une Map sans borne finirait par saturer la memoire de
     l'isolat sur un serveur tres frequente. */
  if (presenceCache.size > 4000) {
    for (const [k, x] of presenceCache) {
      if (x.exp <= maintenant) presenceCache.delete(k);
    }
    if (presenceCache.size > 4000) presenceCache.clear();
  }

  presenceCache.set(uuid, { la, exp: maintenant + PRESENCE_CACHE_MS });
  return la;
}

/* L'annonce et le depart doivent invalider le cache : sans cela, un joueur
   qui vient de se connecter resterait invisible dix secondes de plus, et
   surtout un joueur parti resterait affiche. */
function presenceOublier(uuid) {
  presenceCache.delete(uuid);
}

/* ------------------------------------------------------------------------
 * Cosmetiques portes, vus par les autres
 * ------------------------------------------------------------------------
 *
 * Jusqu'ici les cosmetiques etaient STRICTEMENT locaux : le launcher les
 * ecrivait dans le dossier de jeu, le mod les dessinait sur son propre
 * joueur, et un autre utilisateur d'EverGreen ne voyait rien. C'etait ecrit
 * noir sur blanc dans CosmeticState.java — une limite assumee, pas un bug.
 *
 * Ils passent desormais par le canal de presence, qui existait deja pour le
 * badge du TAB : meme jeton, meme cadence, meme cache. Reutiliser ce canal
 * plutot qu'en ouvrir un second evite de doubler le cout KV pour une donnee
 * qui voyage de toute facon avec les memes joueurs, au meme moment.
 *
 * Ce que le corps a le droit d'annoncer : des IDENTIFIANTS, rien d'autre.
 * Ni emplacement, ni style, ni chemin de texture — le relais les resout dans
 * SON catalogue. Un client modifie ne peut donc ni inventer une piece, ni
 * faire pointer les autres clients vers un fichier de son choix.
 */
const PRESENCE_COS_MAX = 12;

function cosmetiquesDemandes(body) {
  const brut = Array.isArray(body.cos) ? body.cos.slice(0, PRESENCE_COS_MAX) : [];
  const parEmplacement = new Map();

  for (const x of brut) {
    const item = CATALOG_BY_ID.get(String(x));
    if (!item) continue;                          // piece inconnue : ignoree
    // L'unicite par emplacement vient de la cle de la Map, pas de cette
    // ligne : elle ne decide que du gagnant — le PREMIER annonce, pour que
    // deux annonces identiques donnent toujours le meme resultat.
    if (parEmplacement.has(item.slot)) continue;
    parEmplacement.set(item.slot, item.id);
  }

  // Trie : la comparaison avec l'annonce precedente doit etre stable, sinon
  // un simple changement d'ordre relancerait une ecriture KV.
  return [...parEmplacement.values()].sort();
}

/**
 * Filtre les pieces reellement possedees.
 *
 * Sans ce controle, n'importe quel client modifie afficherait la cape
 * legendaire a tout le monde sans l'avoir payee — ce qui viderait la
 * boutique de son sens en une soiree.
 *
 * Rend `null` si Base44 est injoignable : c'est « indecidable », pas
 * « rien ». L'appelant garde alors ce qui avait deja ete valide.
 */
async function cosmetiquesPossedes(env, uuid, demandes) {
  if (!demandes.length) return [];

  let records;
  try {
    records = await base44Get(env, "/entities/PlayerCosmetic", { user_id: uuid });
  } catch (e) {
    console.error("presence/cos:", e.message);
    return null;
  }

  const possede = new Set(
    (Array.isArray(records) ? records : []).map((r) => r.cosmetic_id));
  return demandes.filter((id) => possede.has(id));
}

async function handlePresenceAnnounce(request, env) {
  const id = await identitePresence(request, env);
  if (!id) return unauthorized();

  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: "bad_json" }, 400); }

  /* L'identite vient du jeton, jamais du corps. Ce que le corps peut encore
     dire, c'est ce que le jeton ne sait pas : la version lancee et le
     serveur rejoint. */
  const uuid = id.uuid;
  const name = id.name;
  const version = String(body.version || "").slice(0, 24);
  const server = String(body.server || "").slice(0, 255).trim().toLowerCase().replace(/:25565$/, "");

  if (!UUID_RE.test(uuid)) return json({ ok: false, error: "invalid_uuid" }, 400);
  if (!PRESENCE_NAME_RE.test(name)) return json({ ok: false, error: "invalid_name" }, 400);

  /* Deux annonceurs ecrivent cette meme cle pendant toute la partie : le
     launcher (core/ApiManager.js), qui ne sait pas a quel serveur le
     joueur a fini par se connecter et envoie donc server:"", et le mod en
     jeu, qui le sait. Le dernier ecrivain gagnait : le launcher effacait
     regulierement le serveur que le mod venait de rapporter, et le champ
     valait ce que valait le hasard de l'ordonnancement.

     Ce champ n'est lu nulle part aujourd'hui — la consequence est donc
     nulle a ce jour. Mais il est faux, et il le serait silencieusement le
     jour ou quelque chose s'en servirait : c'est le moment de le reparer,
     pas apres.

     Regle : une annonce sans serveur ne dit pas « aucun serveur », elle ne
     dit rien. On conserve alors ce qu'on savait. Le depart explicite
     (DELETE) et l'expiration restent les seules facons d'effacer. */
  let avant = null;
  try {
    const brut = await env.PRESENCE.get(presenceKey(uuid));
    if (brut) avant = JSON.parse(brut);
  } catch {
    /* Entree illisible : on repart de la valeur vide, ce qui est
       exactement l'etat d'avant ce correctif. Jamais un echec ici ne
       doit faire echouer l'annonce. */
  }

  let retenu = server;
  if (!retenu && avant) retenu = String(avant.server || "");

  /* La possession n'est verifiee QUE si l'ensemble annonce change. Sinon
     chaque renouvellement couterait une lecture Base44 par joueur ; ainsi,
     elle ne coute qu'au moment ou le joueur change d'equipement. */
  const demandes = cosmetiquesDemandes(body);
  const cosAvant = (avant && Array.isArray(avant.cos)) ? avant.cos : [];

  let cos = cosAvant;
  if (demandes.join("|") !== cosAvant.join("|")) {
    const verifies = await cosmetiquesPossedes(env, uuid, demandes);
    /* Base44 injoignable : on garde ce qui etait deja valide. Ni ouvert —
       chacun afficherait n'importe quoi — ni ferme — une panne deshabillerait
       tout le monde. Simplement, rien ne change. */
    cos = verifies === null ? cosAvant : verifies;
  }

  /* Deduplication des ecritures.

     Les deux annonceurs disent la meme chose au meme rythme : sans ce
     controle, la presence coute exactement le double de ce qu'elle vaut.
     Une lecture KV est cent fois plus abondante qu'une ecriture (100 000
     contre 1 000 par jour sur le plan gratuit) — echanger l'une contre
     l'autre est donc toujours gagnant.

     On n'ecrit que si le contenu a change, ou si l'entree a assez vieilli
     pour qu'il faille reellement rafraichir son expiration. Le seuil est
     largement sous le TTL : il reste deux renouvellements de marge avant
     l'oubli, donc une requete perdue ne fait pas clignoter le joueur. */
  const identique = avant
    && avant.name === name
    && avant.version === version
    && String(avant.server || "") === retenu
    && cosAvant.join("|") === cos.join("|");
  const age = avant && Number.isFinite(avant.seen) ? Date.now() - avant.seen : Infinity;

  if (identique && age < PRESENCE_REFRESH_MS) {
    return json({ ok: true, ttl: PRESENCE_TTL_SEC, refreshed: false });
  }

  await env.PRESENCE.put(presenceKey(uuid), JSON.stringify({ uuid, name, version, server: retenu, cos, seen: Date.now() }), {
    expirationTtl: PRESENCE_TTL_SEC,
  });
  presenceOublier(uuid);

  return json({ ok: true, ttl: PRESENCE_TTL_SEC, refreshed: true });
}

async function handlePresenceDepart(request, env) {
  /* L'UUID etait lu dans la chaine de requete : n'importe qui pouvait donc
     effacer la presence de n'importe qui. Il vient desormais du jeton, et
     le parametre ?uuid= n'est plus lu du tout — on ne peut effacer que la
     sienne. */
  const id = await identitePresence(request, env);
  if (!id) return unauthorized();

  await env.PRESENCE.delete(presenceKey(id.uuid));
  presenceOublier(id.uuid);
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

  const vus = await Promise.all(valid.map(async (u) => [u, await presenceVue(env, u)]));

  const users = [];
  const cosmetics = {};
  for (const [u, rec] of vus) {
    if (!rec) continue;
    users.push(u);
    if (Array.isArray(rec.cos) && rec.cos.length) cosmetics[u] = rec.cos;
  }

  /* `users` est conserve tel quel : un jar deja distribue ne lit que ce
     champ, et doit continuer de porter son badge sans rien savoir des
     cosmetiques. Reciproquement, un jar recent servi par un relais ancien
     ne recoit pas `cosmetics` et ne dessine rien — les deux sens degradent
     au lieu de rompre. */
  return json({ count: users.length, users, cosmetics });
}

async function handlePresenceHealth(request, env) {
  return json({ ok: true, persistence: "Cloudflare KV, ttl " + PRESENCE_TTL_SEC + "s" });
}

/* ------------------------------------------------------------------------
 * Combien de joueurs en ligne
 * ------------------------------------------------------------------------
 *
 * Compter, c'est enumerer les cles `p:` — donc une operation LIST. Et c'est
 * la ressource la plus rare du plan gratuit, de loin :
 *
 *     lectures   100 000 / jour
 *     ecritures    1 000 / jour
 *     LIST         1 000 / jour
 *
 * Un compteur rafraichi toutes les trente secondes par chaque launcher
 * ouvert epuiserait le quota en quelques heures, et une fois LIST sature
 * c'est tout ce qui en depend qui tombe. Ce fichier decrit deux fois plus
 * haut ce que coute une ecriture declenchable sans identifiant ; une
 * enumeration declenchable sans identifiant est du meme ordre.
 *
 * D'ou le cache d'isolat, et son dimensionnement : 120 secondes donnent au
 * pire 720 enumerations par jour et par isolat. Cloudflare peut en faire
 * tourner plusieurs, mais ils ne servent pas tous en meme temps un public de
 * cette taille, et la valeur est DECORATIVE — un compteur en retard de deux
 * minutes n'a aucune consequence, un relais sature en a.
 *
 * L'enumeration est bornee elle aussi : au-dela de LIST_MAX cles on rend le
 * compte atteint plutot que de paginer. Personne ne lit « 1 000+ » comme un
 * chiffre exact, et pagienr multiplierait le cout par le nombre de pages.
 */

const EN_LIGNE_CACHE_MS = 120 * 1000;
const LIST_MAX = 1000;

let enLigneCache = { a: 0, valeur: null };

/* Le cache d'isolat ne suffit PAS, et la mesure l'a montre.
 *
 * Deux appels consecutifs a la route, en production, ont tous deux repondu
 * `cache:false` : Cloudflare avait servi deux isolats differents. La memoire
 * d'un isolat ne franchit pas cette frontiere, et un isolat neuf a chaque
 * requete rend la protection du quota purement theorique — c'est-a-dire
 * inexistante, ce qui est le pire des deux etats puisqu'on la croit acquise.
 *
 * L'API Cache, elle, est partagee par tous les isolats d'un meme centre de
 * donnees et ne consomme aucun quota KV. Elle est donc le vrai garde-fou ;
 * la memoire d'isolat reste devant, parce qu'elle epargne meme le cout d'une
 * lecture de cache quand plusieurs requetes tombent sur le meme isolat.
 */
const EN_LIGNE_CLE_CACHE = "https://evergreen-cache/v1/en-ligne";

async function handleEnLigne(request, env, ctx) {
  const maintenant = Date.now();
  if (enLigneCache.valeur !== null && maintenant - enLigneCache.a < EN_LIGNE_CACHE_MS) {
    return json({ ok: true, ...enLigneCache.valeur, cache: "isolat" });
  }

  /* Cache partage : ce qu'un autre isolat a deja compte reste valable. */
  const cache = (typeof caches !== "undefined" && caches.default) || null;
  if (cache) {
    try {
      const vu = await cache.match(EN_LIGNE_CLE_CACHE);
      if (vu) {
        const d = await vu.json();
        if (d && Number.isFinite(d.enLigne)) {
          enLigneCache = { a: maintenant, valeur: d };
          return json({ ok: true, ...d, cache: "partage" });
        }
      }
    } catch { /* cache indisponible : on compte, c'est tout */ }
  }

  if (!env.PRESENCE) return json({ ok: false, error: "stockage_indisponible" }, 503);

  let total = 0;
  let complet = true;
  try {
    const r = await env.PRESENCE.list({ prefix: "p:", limit: LIST_MAX });
    total = (r.keys || []).length;
    complet = r.list_complete !== false;
  } catch (e) {
    console.error("/v1/en-ligne:", e.message);
    /* On rend la DERNIERE valeur connue plutot qu'un zero. « 0 joueur en
       ligne » est une affirmation ; une panne d'enumeration n'en est pas
       une, et afficher zero ferait croire que le launcher est desert. */
    if (enLigneCache.valeur !== null) {
      return json({ ok: true, ...enLigneCache.valeur, perime: true });
    }
    return json({ ok: false, error: "indisponible" }, 503);
  }

  const valeur = { enLigne: total, complet, fenetre: PRESENCE_TTL_SEC };
  enLigneCache = { a: maintenant, valeur };

  /* Pose dans le cache partage pour les autres isolats. `waitUntil` plutot
     qu'un await : le joueur n'a pas a attendre l'ecriture d'un cache. */
  if (cache) {
    const poser = cache.put(EN_LIGNE_CLE_CACHE, new Response(JSON.stringify(valeur), {
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "max-age=" + Math.floor(EN_LIGNE_CACHE_MS / 1000),
      },
    })).catch(() => { /* un cache qui refuse ne casse rien */ });
    if (ctx && ctx.waitUntil) ctx.waitUntil(poser);
  }

  return json({ ok: true, ...valeur, cache: false });
}

/* Cibles FIXES, en dur. Aucune adresse ne vient de la requete : une sonde
   qui accepterait une URL du dehors ferait de ce relais un relais tout
   court, capable d'aller frapper n'importe quoi depuis nos adresses. */
const CIBLES_SONDE = [
  ["api.minecraftservices.com/profile", "https://api.minecraftservices.com/minecraft/profile"],
  ["api.minecraftservices.com/publickeys", "https://api.minecraftservices.com/publickeys"],
  ["sessionserver.mojang.com", "https://sessionserver.mojang.com/session/minecraft/hasJoined?username=x&serverId=0"],
  ["api.mojang.com", "https://api.mojang.com/users/profiles/minecraft/Notch"],
  ["launchermeta.mojang.com", "https://launchermeta.mojang.com/mc/game/version_manifest.json"],
];

/**
 * Quels hotes de Mojang ce Worker peut-il encore joindre ?
 *
 * Question devenue decisive le 13/09/2026 : un pare-feu en facade
 * d'api.minecraftservices.com rend 403 et une page HTML a nos requetes, la
 * ou la meme requete depuis la machine d'un joueur rend 401 et du JSON.
 * Toute la verification d'identite reposait sur cet hote.
 *
 * Le type de contenu compte autant que le code : une page HTML la ou l'API
 * rend du JSON signe un blocage en amont, pas une reponse applicative. Sans
 * cette colonne, un 403 reste ambigu.
 *
 * Volontairement sans authentification — c'est precisement l'authentification
 * qui est en panne quand on en a besoin — mais soumise a l'ecretage par
 * adresse, et bornee a la liste ci-dessus.
 */
async function handleJoignable(request, env) {
  const resultats = {};

  await Promise.all(CIBLES_SONDE.map(async ([nom, url]) => {
    const debut = Date.now();
    try {
      const r = await fetch(url, { method: "GET" });
      const type = (r.headers.get("content-type") || "").split(";")[0] || "?";
      resultats[nom] = {
        statut: r.status,
        type,
        bloque: type === "text/html",
        ms: Date.now() - debut,
      };
    } catch (e) {
      resultats[nom] = { statut: 0, erreur: String(e && e.message || e).slice(0, 120) };
    }
  }));

  return json({ ok: true, depuis: "Cloudflare Worker", cibles: resultats });
}

/* ------------------------------------------------------------------------
 * Limitation de debit
 * ------------------------------------------------------------------------
 *
 * Chaque route authentifiee declenche un appel chez Mojang, puis plusieurs
 * chez Base44 AVEC LA CLE DE SERVICE. Sans plafond, le relais est un
 * amplificateur gratuit vers le backend : quota epuise, facture, et surtout
 * verification de licence en panne — laquelle echoue en FERME cote
 * launcher, donc plus personne ne lance le jeu.
 *
 * ------------------------------------------------------------------------
 * Pourquoi le compteur n'est plus dans KV
 * ------------------------------------------------------------------------
 *
 * Il y etait, et c'etait la faille la plus grave du relais — introduite
 * par le correctif meme qui devait proteger le quota.
 *
 * L'ecretage tourne AVANT l'authentification, et c'est voulu : valider un
 * jeton coute un appel chez Mojang, qu'une rafale ne doit pas pouvoir
 * declencher en boucle. Mais le compteur KV ECRIVAIT a chaque requete
 * admise. Donc n'importe qui, sans le moindre identifiant, en frappant une
 * route authentifiee avec un jeton bidon :
 *
 *     60 requetes/min admises par le compteur  =  60 ecritures/min
 *     soit 86 400 ecritures/jour depuis UNE SEULE adresse
 *     contre un quota de 1 000 ecritures/jour sur le plan gratuit
 *
 * Le quota d'une journee partait donc en dix-sept secondes, depuis une
 * adresse, sans compte, sans licence. Et une fois KV en depassement, le
 * `catch` du compteur laisse passer — l'ecretage disparaissait au moment
 * precis ou il aurait servi.
 *
 * Le compteur payait ainsi, en ressource rare, la protection d'une
 * ressource moins rare : exactement l'inversion a ne jamais ecrire.
 *
 * Ce que le compteur en memoire fait aussi bien, et ce qu'il fait moins
 * bien
 * ------------------------------------------------------------------------
 *
 * Aussi bien : contenir un client emballe ou une rafale depuis une adresse.
 * Cloudflare route une adresse donnee vers un petit nombre d'isolats du
 * meme centre ; le compteur les voit passer.
 *
 * Moins bien : un attaquant qui repartit sa charge sur assez d'isolats voit
 * son plafond effectif se multiplier. Mais le compteur KV ne protegeait pas
 * de cela non plus — sa coherence eventuelle le rend faux sous rafale
 * distribuee, et une attaque reellement distribuee change d'adresse, ce qui
 * met en defaut TOUT ecretage par adresse, quel que soit son support.
 *
 * Le plafond serre reste donc sur les routes couteuses, le plafond large
 * sur les routes qui ne consomment que du temps processeur. Ce qui
 * disparait, c'est uniquement le prix : plus une seule ecriture.
 *
 * L'echec en ferme reste possible cote Mojang et Base44 : ces deux-la ont
 * leurs propres plafonds, et un abus soutenu s'y heurtera. C'est le bon
 * ordre — la panne touche alors le service abuse, pas le quota partage dont
 * depend la verification de licence de tous les joueurs.
 */
const RATE_WINDOW_SEC = 60;

/* Routes couteuses : Mojang + Base44 a chaque appel. Un joueur normal en
   fait quelques-unes par minute au plus. */
const RATE_MAX = 60;

/* Routes qui ne touchent ni l'un ni l'autre (/v1/check toutes les 20 s,
   /v1/presence toutes les 150 s, /v1/health, /v1/version). Le plafond est
   large parce qu'il ne protege pas une ressource rare : il empeche
   seulement un client emballe de boucler sans fin. */
const RATE_MAX_LECTURE = 240;

/* Routes de la preuve par certificat.
 *
 * Elles ne touchent ni Base44 ni Mojang, ce qui avait suffi a les ranger
 * parmi les lectures. C'etait regarder la mauvaise ressource : `/v1/session`
 * ecrit en KV, et KV est la ressource rare du plan gratuit (mille ecritures
 * par jour). Le plafond large y autorisait 345 600 tentatives quotidiennes
 * depuis une seule adresse.
 *
 * Vingt par minute reste large pour un usage reel : un launcher demande un
 * defi UNE fois par session de relais, dont la duree est de douze heures.
 * Qui en demande vingt dans la minute ne se connecte pas, il essaie autre
 * chose. */
const RATE_MAX_PREUVE = 20;

/* Compteur par adresse et par fenetre, en memoire de l'isolat.
 *
 * Approximatif par construction : remis a zero au recyclage de l'isolat, et
 * chaque isolat compte de son cote. Sans importance — voir ci-dessus. Ce
 * qu'il garantit, lui, c'est qu'aucune requete refusee ou admise ne coute
 * la moindre ecriture. */
const memoireCompteurs = new Map();

function rateLimitedMemoire(key, plafond) {
  const fenetre = Math.floor(Date.now() / (RATE_WINDOW_SEC * 1000));
  const bucket = key + ":" + fenetre;

  /* Purge des fenetres passees. Sans elle, la Map croit avec le nombre
     d'adresses vues depuis le demarrage de l'isolat. */
  if (memoireCompteurs.size > 5000) {
    for (const k of memoireCompteurs.keys()) {
      if (!k.endsWith(":" + fenetre)) memoireCompteurs.delete(k);
    }
    /* Toutes les entrees appartiennent a la fenetre courante : la purge
       n'a rien rendu. On repart de zero plutot que de laisser la memoire
       de l'isolat croitre sans borne sous rafale distribuee. */
    if (memoireCompteurs.size > 5000) memoireCompteurs.clear();
  }

  const n = (memoireCompteurs.get(bucket) || 0) + 1;
  memoireCompteurs.set(bucket, n);
  return n > plafond;
}

/* ------------------------------------------------------------------------
 * Verification d'acces cote SERVEUR Minecraft
 * ------------------------------------------------------------------------
 *
 * Pourquoi cette route existe, alors que le launcher verifie deja
 * ------------------------------------------------------------------------
 *
 * Parce que le launcher ne garde rien. Une fois les fichiers du jeu sur le
 * disque, n'importe quel autre launcher — l'officiel compris — lance le
 * meme Minecraft et rejoint le meme serveur. Le controle cote client
 * n'oppose donc rien a qui veut simplement l'eviter : il n'y a meme pas a
 * le contourner, il suffit de ne pas s'en servir.
 *
 * Le serveur, lui, est le seul point par lequel un joueur DOIT passer. Un
 * refus prononce ici ne se contourne qu'en compromettant le serveur, pas en
 * editant un fichier local. C'est tout l'ecart entre « genant » et
 * « reellement difficile ».
 *
 * Authentification differente des autres routes
 * ------------------------------------------------------------------------
 *
 * Un serveur Minecraft n'a pas de jeton Mojang : il demande pour AUTRUI.
 * `auth: true` ne convient donc pas — il prouverait l'identite de
 * l'appelant, quand ce qu'il faut prouver ici est le droit d'interroger au
 * nom des autres. D'ou une cle partagee, posee par `wrangler secret put
 * SERVER_KEY` et recopiee dans le config.yml du plugin.
 *
 * Consequence a assumer : qui obtient cette cle peut demander l'etat de
 * n'importe quel UUID. C'est une fuite de « qui est licencie », pas un
 * moyen d'en obtenir une — la cle ne permet aucune ecriture.
 */
async function handleServerAccess(request, env) {
  const fournie = request.headers.get("X-EverGreen-Server-Key") || "";
  const attendue = env.SERVER_KEY || "";

  /* Sans cle configuree, la route reste FERMEE plutot qu'ouverte : un relais
     deploye avant que le secret ne soit pose ne doit pas repondre a tout le
     monde entre-temps. */
  if (!attendue || !egalConstant(fournie, attendue)) {
    return json({ ok: false, error: "unauthorized" }, 401);
  }

  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: "bad_json" }, 400); }

  /* Forme groupee : la revue periodique du plugin repasse sur TOUS les
     joueurs connectes a chaque tour. Un appel par joueur, c'etait 288
     requetes par joueur et par jour — et autant d'ecritures KV rien que
     pour les compter, ce qui saturait le quota quotidien des quatre
     joueurs. Un seul appel porte desormais toute la liste.

     La forme unitaire reste acceptee : un plugin non mis a jour continue
     de fonctionner sans changement. */
  /* Alea fourni par le plugin, reproduit dans ce qui est signe : sans lui,
     une reponse « autorise » capturee une fois se rejouerait indefiniment.
     Absent (plugin anterieur), on signe sur chaine vide — la signature vaut
     alors contre la falsification, pas contre le rejeu. */
  const nonce = String(body.nonce || "").slice(0, 64).replace(/[^A-Za-z0-9_-]/g, "");

  if (Array.isArray(body.uuids)) {
    return handleServerAccessLot(env, body.uuids, attendue, nonce);
  }

  const uuid = String(body.uuid || "").trim().toLowerCase();
  if (!UUID_RE.test(uuid)) return json({ ok: false, error: "invalid_uuid" }, 400);

  const v = await verdictAcces(env, uuid);
  const emisA = Date.now();
  return json({
    ok: true, licensed: v.licensed, banned: v.banned, motif: v.motif,
    emis_a: emisA,
    sig: await signerVerdict(attendue, nonce, uuid, v, emisA),
  });
}

/* ------------------------------------------------------------------------
 * Signature des verdicts
 * ------------------------------------------------------------------------
 *
 * Le probleme que cela resout, et qu'aucune couche de transport ne resout.
 *
 * Le plugin croyait tout corps HTTP 200 qui disait `"licensed": true`. Sa
 * seule garantie etait donc TLS — et l'adresse du relais est un REGLAGE,
 * dans le config.yml du serveur, dont la valeur par defaut est un
 * `http://localhost:8787` en clair. Trois facons d'en profiter, aucune ne
 * demandant de modifier une ligne de code :
 *
 *   - pointer l'adresse vers un faux relais qui repond toujours oui ;
 *   - se placer sur le chemin reseau quand l'adresse est en http ;
 *   - detourner le DNS de l'hote du relais.
 *
 * Dans les trois cas, le serveur accueille qui l'on veut, en croyant
 * verifier.
 *
 * La signature deplace la confiance du TRANSPORT vers un SECRET que ni le
 * relais ni le plugin ne transmettent jamais : la cle de serveur, deja
 * partagee entre les deux. Un verdict n'est cru que s'il porte un HMAC
 * calculable uniquement avec cette cle. Un faux relais peut alors repondre
 * ce qu'il veut : sans la cle, il ne sait pas signer, et le plugin refuse.
 *
 * Le nonce, contre le rejeu
 * ------------------------------------------------------------------------
 *
 * Signer seul ne suffirait pas : un verdict « autorise » capture une fois
 * pourrait etre resservi indefiniment par un relais hostile. Le plugin
 * envoie donc un alea a chaque requete, et le relais l'inclut dans ce qu'il
 * signe. Une reponse ne vaut alors que pour LA question qui l'a provoquee.
 *
 * Ce que cela ne fait pas : proteger l'exploitant du serveur contre
 * lui-meme. Qui detient la cle peut signer. C'est voulu — la cle EST
 * l'autorisation d'exploiter un serveur EverGreen.
 */
const SIG_VERSION = "v1";

async function cleHmac(secret) {
  return crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
}

/* Chaine canonique. Le plugin la reconstruit a l'identique : tout ecart —
   un separateur, un ordre, un booleen ecrit autrement — invalide la
   signature et fait echouer la verification en FERMANT la porte. C'est le
   bon sens de l'echec, mais cela veut dire que les deux moities doivent
   rester rigoureusement d'accord. Voir LicenceGuard.chaineSignee. */
/* Exportees nommement — en plus du gestionnaire par defaut — pour que
   plugin/tests/ContractTest puisse verifier que le Java reproduit la MEME
   signature. C'est le seul endroit du systeme ou deux langages doivent
   s'accorder au caractere pres ; un test qui reimplementerait la chaine de
   son cote ne prouverait rien. */
export function chaineSignee(nonce, uuid, licensed, banned, emisA) {
  return [SIG_VERSION, nonce, uuid, licensed ? "1" : "0", banned ? "1" : "0", String(emisA)]
    .join("|");
}

export async function signerVerdict(secret, nonce, uuid, v, emisA) {
  const cle = await cleHmac(secret);
  const brut = await crypto.subtle.sign(
    "HMAC", cle,
    new TextEncoder().encode(chaineSignee(nonce, uuid, v.licensed, v.banned, emisA)));
  return [...new Uint8Array(brut)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Verdict pour un UUID. Leve si le backend est injoignable — cas
 * volontairement distinct d'un refus, et traite differemment par les deux
 * appelants.
 */
async function verdictAcces(env, uuid) {
  let banni = false;
  let motif = null;
  try {
    const demandes = await base44Get(env, "/entities/DemandeAcces", { minecraft_uuid: uuid });
    const d = demandeRetenue(demandes);
    if (d && d.banni === true) { banni = true; motif = d.motif_ban || null; }
  } catch (e) {
    console.error("access (registre):", e.message);
  }

  if (banni) return { licensed: false, banned: true, motif };

  /* Backend injoignable : on le DIT, au lieu de renvoyer « non licencie ».
     Le plugin decide alors selon son propre reglage `strict` — c'est a
     l'exploitant du serveur de choisir entre laisser entrer pendant une
     panne et fermer la porte, pas au relais de trancher pour lui. */
  const records = await base44Get(env, "/entities/LicenceJoueur", { minecraft_uuid: uuid });
  const record = licenceRetenue(records);

  return {
    licensed: licenceValide(record),
    banned: false,
    motif: null,
  };
}

/* ------------------------------------------------------------------------
 * Version publiee du launcher
 * ------------------------------------------------------------------------
 *
 * Il n'existait AUCUN mecanisme de mise a jour. L'entite LauncherVersion
 * existait cote Base44, mais rien ne la lisait : chaque exemplaire installe
 * etait definitivement fige sur sa version, et aucun correctif — y compris
 * ceux de cet audit — ne pouvait atteindre un joueur.
 *
 * Cette route ne fait pas une mise a jour automatique. Elle en est le
 * premier etage, et le seul qui puisse etre pose sans certificat de
 * signature : le launcher demande « quelle est la derniere version ? » et
 * previent le joueur quand la sienne est en retard.
 *
 * Ce qu'il ne faut PAS en faire tant que la signature n'existe pas :
 * telecharger et executer ce que cette route designe. Une empreinte ne
 * prouve que l'integrite du transfert, jamais l'origine du fichier — qui
 * controlerait la reponse controlerait la machine de tous les joueurs.
 * L'adresse est donc affichee au joueur, jamais suivie automatiquement.
 *
 * Ouverte, et sans cout : elle ne dit rien de plus qu'une page de
 * telechargement publique, un launcher trop ancien n'a par definition pas
 * encore de jeton, et la reponse est mise en cache en memoire d'isolat pour
 * ne pas interroger Base44 a chaque demarrage de chaque joueur.
 */
const VERSION_CACHE_MS = 300000;
let versionCache = { a: 0, valeur: null };

async function handleLauncherVersion(request, env) {
  const maintenant = Date.now();
  if (versionCache.valeur && maintenant - versionCache.a < VERSION_CACHE_MS) {
    return json(versionCache.valeur);
  }

  /* ------------------------------------------------------------------
     DEUX NOMS POUR CHAQUE CHAMP, et la raison vaut d'etre dite.

     Cette route lisait `url_telechargement`, `version_minimale` et
     `date_publication`. L'entite, elle, porte `file_url` et `checksum` —
     releve dans l'audit du depot. Les deux vocabulaires n'ont jamais eu
     l'occasion de se contredire parce que la table est VIDE : personne n'a
     jamais publie de version.

     Le jour ou quelqu'un en publie une, la contradiction se paierait au pire
     endroit. Avec `file_url`, la route rendrait une version sans adresse : le
     launcher annoncerait « nouvelle version disponible » et n'aurait aucun
     lien a montrer. Et `version_minimale` absent veut dire que le seul levier
     capable de retirer d'un coup une version dangereuse ne se leverait
     jamais.

     On accepte donc les deux ecritures plutot que de parier sur l'une. Ce
     n'est pas de l'indulgence : c'est refuser qu'une route depende d'un nom
     de champ que personne n'a verifie. ------------------------------------ */
  const champ = (r, ...noms) => {
    for (const n of noms) {
      if (r && r[n] !== undefined && r[n] !== null && String(r[n]) !== "") return String(r[n]);
    }
    return "";
  };

  let record = null;
  try {
    const rows = await base44Get(env, "/entities/LauncherVersion", {});
    if (Array.isArray(rows) && rows.length) {
      /* La plus recente, jamais la premiere rendue : l'ordre de Base44 n'est
         pas garanti.

         `created_date` en dernier recours : Base44 la pose sur CHAQUE
         enregistrement, alors que `date_publication` est un champ qu'on
         suppose. Sans ce repli, deux versions publiees sans cette date
         auraient toutes deux une chaine vide, et le tri rendrait celle que
         le hasard place en tete. */
      record = rows.slice().sort((x, y) =>
        champ(y, "date_publication", "created_date")
          .localeCompare(champ(x, "date_publication", "created_date")))[0];
    }
  } catch (e) {
    console.error("version:", e.message);
    return json({ ok: false, error: "backend_unreachable" }, 502);
  }

  if (!record) return json({ ok: true, version: null });

  const valeur = {
    ok: true,
    version: champ(record, "version").slice(0, 32),
    /* Version minimale en deca de laquelle le launcher doit refuser de
       jouer : seul levier permettant de retirer d'un coup une version dont
       on decouvre qu'elle est dangereuse. */
    minimum: champ(record, "version_minimale", "min_version").slice(0, 32),
    url: champ(record, "url_telechargement", "file_url").slice(0, 500),
    notes: champ(record, "notes").slice(0, 2000),
  };

  versionCache = { a: maintenant, valeur };
  return json(valeur);
}

/** Plafond de la forme groupee. Au-dela, le plugin decoupe. */
const ACCESS_LOT_MAX = 200;

/**
 * Revue groupee.
 *
 * Ce qui est economise ici, c'est le TRANSPORT — une requete au lieu de N,
 * donc une seule prise dans l'ecretage au lieu de N. Les interrogations de
 * Base44 restent unitaires : leur regrouper demanderait une requete `$in`
 * dont je n'ai pas pu verifier le dialecte cote Base44, et un filtre mal
 * forme renverrait silencieusement le mauvais ensemble de joueurs. Le gain
 * de quota etant deja acquis par le transport, ce raffinement peut attendre
 * d'etre verifie pour de bon.
 *
 * Concurrence bornee : lancer 200 requetes de front vers Base44 ferait de
 * la revue une petite attaque par deni de service contre notre propre
 * backend.
 */
async function handleServerAccessLot(env, bruts, secret, nonce) {
  const uuids = [];
  for (const b of bruts.slice(0, ACCESS_LOT_MAX)) {
    const u = String(b || "").trim().toLowerCase();
    if (UUID_RE.test(u) && !uuids.includes(u)) uuids.push(u);
  }
  if (!uuids.length) return json({ ok: false, error: "invalid_uuid" }, 400);

  const results = {};
  let injoignable = false;
  const FRONT = 5;

  for (let i = 0; i < uuids.length; i += FRONT) {
    const tranche = uuids.slice(i, i + FRONT);
    await Promise.all(tranche.map(async (u) => {
      try {
        const v = await verdictAcces(env, u);
        const emisA = Date.now();
        results[u] = {
          licensed: v.licensed, banned: v.banned, motif: v.motif,
          emis_a: emisA,
          sig: await signerVerdict(secret, nonce, u, v, emisA),
        };
      } catch (e) {
        /* Un joueur dont le verdict n'a pas pu etre etabli est ABSENT de la
           reponse, jamais present avec un verdict par defaut. Le plugin
           traite l'absence comme une panne pour ce joueur-la, et applique sa
           propre politique — exactement comme pour un appel unitaire rate. */
        console.error("access (lot):", e.message);
        injoignable = true;
      }
    }));
  }

  if (!Object.keys(results).length && injoignable) {
    return json({ ok: false, error: "backend_unreachable" }, 502);
  }
  return json({ ok: true, results });
}

/**
 * Comparaison a duree constante.
 *
 * Une comparaison ordinaire s'arrete au premier caractere different, ce qui
 * laisse fuir la longueur du prefixe correct. Le reseau noie largement cet
 * ecart, mais l'ecrire correctement ne coute rien.
 */
function egalConstant(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/* `auth: true` exige un jeton Minecraft valide ; l'identite qui en decoule
   est passee au gestionnaire, qui n'a plus a lire d'UUID dans le corps.

   La presence n'a pas `auth: true` mais n'est plus ouverte pour autant :
   elle exige un jeton de presence signe (X-EverGreen-Presence), frappe par
   /v1/presence-token pour une identite deja prouvee chez Mojang. C'est ce
   detour qui permet au mod Java, qui n'a pas le jeton Mojang du launcher
   sous la main, de s'authentifier quand meme.

   /v1/access n'a pas `auth: true` : elle porte sa propre authentification
   par cle de serveur (voir handleServerAccess). */
/* ------------------------------------------------------------------------
 * Diagnostic de bout en bout
 * ------------------------------------------------------------------------
 *
 * Pourquoi cette route existe.
 *
 * Toutes les tables de la base etaient vides, et rien ne permettait de dire
 * pourquoi. Deux explications tenaient la route et menaient a des actions
 * opposees :
 *
 *   1. le launcher n'a jamais tourne en mode Microsoft, donc le relais n'a
 *      jamais ete sollicite — il n'y a rien a corriger ;
 *   2. les ecritures partent et sont REFUSEES par la securite de la base,
 *      silencieusement, parce que la clé de service n'a pas le role attendu.
 *
 * Impossible de trancher de l'exterieur : toutes les ecritures de trace du
 * relais sont volontairement non bloquantes, donc un refus n'apparait nulle
 * part sauf dans les journaux Cloudflare. Cette route pose la question
 * directement, depuis l'interieur du relais, avec sa vraie clé.
 *
 * Elle est reservee a un compte ADMINISTRATEUR : elle enumere les entites du
 * backend et le detail d'une panne d'infrastructure n'a rien a faire chez un
 * joueur quelconque.
 *
 * Le controle d'ECRITURE est volontairement une entree d'AdminAction, jamais
 * une ligne factice dans une table metier : le journal d'audit est
 * exactement l'endroit ou « un diagnostic a ete lance » a sa place. On ne
 * laisse donc aucun dechet derriere soi, et on n'a rien a supprimer ensuite —
 * une suppression qui echoue etant precisement ce qu'on cherche a eviter.
 */
const ENTITES_SUIVIES = [
  "LicenceJoueur", "DemandeAcces", "JournalConnexion", "PlayerWallet",
  "CoinTransaction", "PlayerCosmetic", "Friendship", "AdminAction",
];

async function handleMajLien() {
  return json({ ok: false, error: "maj_indisponible" }, 503);
}

async function handleDiagnostic(request, env, ctx, id) {
  /* Le droit d'administration se lit dans la base, jamais dans la requete :
     c'est la meme regle que partout ailleurs ici. */
  let admin = false;
  try {
    const records = await base44Get(env, "/entities/LicenceJoueur", { minecraft_uuid: id.uuid });
    const record = licenceRetenue(records);
    admin = licenceValide(record) && record.admin === true;
  } catch (e) {
    /* La lecture des licences echoue : c'est deja un resultat, et il est
       grave. On le dit sans exiger un droit qu'on ne peut plus verifier. */
    return json({
      ok: false,
      error: "licence_illisible",
      detail: e.message,
      diagnostic: "La table des licences est injoignable : aucun joueur ne "
        + "peut etre verifie, et le droit d'administration lui-meme ne peut "
        + "plus etre etabli.",
    }, 502);
  }

  if (!admin) return json({ ok: false, error: "reserve_administrateur" }, 403);

  const lectures = {};
  for (const entite of ENTITES_SUIVIES) {
    try {
      /* Filtre qui ne peut rien ramener : on teste le DROIT de lire, pas le
         contenu, et on ne veut pas rapatrier des tables entieres. */
      const lignes = await base44Get(env, "/entities/" + entite,
        { minecraft_uuid: "00000000-0000-4000-8000-000000000000" });
      lectures[entite] = { ok: true, forme: Array.isArray(lignes) ? "tableau" : typeof lignes };
    } catch (e) {
      lectures[entite] = { ok: false, erreur: e.message };
    }
  }

  /* Le controle d'ecriture. Une seule, dans le journal d'audit. */
  let ecriture;
  try {
    const ligne = await base44Post(env, "/entities/AdminAction", {
      admin_email: "relais",
      cible_uuid: id.uuid,
      cible_pseudo: id.name || "",
      domaine: "compte",
      champ: "diagnostic",
      ancienne_valeur: "",
      nouvelle_valeur: "diagnostic execute",
      motif: "Controle d'acces en ecriture depuis le relais",
      origine: "relais",
      resultat: "succes",
      horodatage: new Date().toISOString(),
    });
    ecriture = { ok: true, id: (ligne && ligne.id) || null };
  } catch (e) {
    ecriture = { ok: false, erreur: e.message };
  }

  const lectureKo = Object.entries(lectures).filter(([, v]) => !v.ok).map(([k]) => k);

  /* Une conclusion en une phrase, pas seulement des donnees brutes : c'est
     ce qui distingue un diagnostic d'un vidage de variables. */
  let conclusion;
  if (!ecriture.ok && lectureKo.length) {
    conclusion = "Le relais ne peut NI lire NI ecrire une partie de la base. "
      + "La clé de service n'a probablement pas le role attendu par la "
      + "securite au niveau ligne. C'est ce qui expliquerait des tables vides "
      + "alors que le launcher fonctionne.";
  } else if (!ecriture.ok) {
    conclusion = "Les lectures passent, les ecritures sont refusees. Les "
      + "traces du relais etant non bloquantes, ce refus n'apparaissait "
      + "nulle part : le launcher semblait marcher et rien ne s'enregistrait.";
  } else if (lectureKo.length) {
    conclusion = "Les ecritures passent mais " + lectureKo.length
      + " table(s) sont illisibles : " + lectureKo.join(", ") + ".";
  } else {
    conclusion = "Le relais lit et ecrit la base sans obstacle. Des tables "
      + "vides signifient alors qu'aucune session Microsoft n'a jamais "
      + "atteint le relais, pas que la liaison est cassee.";
  }

  return json({
    ok: ecriture.ok && !lectureKo.length,
    demande_par: { uuid: id.uuid, pseudo: id.name || "" },
    horodatage: new Date().toISOString(),
    lectures,
    ecriture,
    conclusion,
  });
}

const ROUTES = {
  /* lecture: true — non parce qu'elle ne lit que, mais parce qu'elle merite
     le plafond large : la revue periodique du plugin l'appelle une fois par
     tour pour TOUS les joueurs connectes, et elle porte sa propre
     authentification par cle de serveur (voir handleServerAccess). Un
     inconnu s'y fait refuser en 401 sans jamais toucher Base44 ; l'ecretage
     n'y borne qu'un serveur legitime mal regle. */
  "/v1/access":            { lecture: true, POST: handleServerAccess },
  "/v1/presence-token":    { auth: true, POST: handlePresenceToken },
  "/v1/ma-presence":       { auth: true, POST: handleMaPresence },
  "/check-license":        { auth: true, POST: handleCheckLicense },
  "/friends/request":      { auth: true, POST: handleFriendsRequest },
  "/friends/respond":      { auth: true, POST: handleFriendsRespond },
  "/friends/remove":       { auth: true, POST: handleFriendsRemove },
  "/friends/list":         { auth: true, POST: handleFriendsList },
  "/wallet/get":           { auth: true, POST: handleWalletGet },
  "/wallet/claim-playtime":{ auth: true, POST: handleClaimPlaytime },
  "/promo/redeem":         { auth: true, POST: handlePromoRedeem },
  "/shop/buy":             { auth: true, POST: handleShopBuy },
  "/shop/owned":           { auth: true, POST: handleShopOwned },
  /* lecture: true — ne touche ni Base44 ni Mojang, donc plafond large.

     /v1/presence en fait partie bien qu'elle ecrive : ce qu'elle ecrit,
     c'est UNE entree de presence, deduplicée, et elle exige un jeton de
     presence signe. C'est la seule route dont le volume est
     structurellement eleve ; c'est aussi celle ou une ecriture de comptage
     aurait coute exactement aussi cher que ce qu'elle protege. */
  "/v1/presence":          { lecture: true, POST: handlePresenceAnnounce, DELETE: handlePresenceDepart },
  "/v1/check":             { lecture: true, POST: handlePresenceCheck },
  "/v1/health":            { lecture: true, GET: handlePresenceHealth },
  "/v1/joignable":         { lecture: true, GET: handleJoignable },
  /* Ouverte, comme /v1/health : elle ne rend qu'un nombre, et le launcher
     doit pouvoir l'afficher avant meme qu'une session existe. Son cout est
     borne par le cache d'isolat, pas par l'authentification — voir
     handleEnLigne et le quota LIST. */
  "/v1/en-ligne":          { lecture: true, GET: handleEnLigne },

  /* Les deux etapes de la preuve par certificat. Sans authentification,
     evidemment : elles SONT l'authentification.

     Plafond PROPRE, et serre. Elles portaient `lecture: true` au motif
     qu'elles ne touchent ni Base44 ni Mojang — vrai, et hors sujet :
     `/v1/session` ecrit en KV, et c'est KV la ressource rare. Voir
     RATE_MAX_PREUVE, et frapperDefi() pour la raison pour laquelle
     `/v1/defi`, lui, n'ecrit plus rien du tout. */
  "/v1/defi":              { preuve: true, POST: handleDefi },
  "/v1/session":           { preuve: true, POST: handleSession },
  "/v1/version":           { lecture: true, GET: handleLauncherVersion },
  /* Reservee a un administrateur (verifie dans le handler, pas ici : le
     droit se lit dans la base). Plafond STRICT — elle interroge huit tables
     et ecrit une ligne. */
  "/v1/diagnostic":        { auth: true, POST: handleDiagnostic },
  /* Lien signe d'un fichier de mise a jour du launcher. Le vrai relais (PHP)
     le resout par GitHub ; la reference n'a pas de depot de releases. */
  "/v1/maj/lien":          { auth: true, POST: handleMajLien },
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

    /* Ecretage avant l'authentification : valider un jeton coute un appel
       chez Mojang, qu'une rafale ne doit pas pouvoir declencher en boucle.
       On compte donc par adresse, la seule chose connue a ce stade.

       Et parce qu'il tourne avant l'authentification, il ne doit RIEN
       couter : tout ce qu'il consomme, un inconnu peut le consommer. C'est
       la raison pour laquelle les deux plafonds passent par le compteur en
       memoire — voir le bloc « Pourquoi le compteur n'est plus dans KV ».

       Les routes `lecture` gardent un plafond plus large : elles ne
       consomment ni Base44 ni Mojang. */
    const ip = request.headers.get("CF-Connecting-IP") || "inconnue";
    const plafond = route.preuve ? RATE_MAX_PREUVE
                  : route.lecture ? RATE_MAX_LECTURE
                  : RATE_MAX;
    const trop = rateLimitedMemoire(ip, plafond);
    if (trop) {
      return json({ ok: false, error: "trop_de_requetes" }, 429);
    }

    let identity = null;
    if (route.auth) {
      const vu = await identify(request, env);
      if (!vu.ok) {
        /* « Je n'ai pas pu verifier » n'est pas « tu n'es pas authentifie ».
           Un 503 le dit au launcher, qui cesse alors de conseiller une
           reconnexion inutile. */
        if (vu.cause === "injoignable") {
          return json({
            ok: false,
            error: "verification_indisponible",
            amont: vu.statut || null,
            detail: vu.detail || null,
          }, 503);
        }
        return unauthorized();
      }
      identity = vu.identity;
    }

    try {
      return await handler(request, env, ctx, identity);
    } catch (e) {
      console.error(url.pathname + ":", e.message);
      return json({ ok: false, error: "backend_unreachable" }, 502);
    }
  },
};
