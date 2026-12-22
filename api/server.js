"use strict";

/**
 * API EverGreen — presence des joueurs, en memoire seulement.
 *
 * Role : savoir qui, parmi les joueurs d'un serveur, utilise EverGreen. Le
 * plugin Paper interroge l'API, les clients EverGreen affichent un logo a
 * cote des pseudos concernes. Personne d'autre ne voit rien.
 *
 * ------------------------------------------------------------------------
 * Aucune base de donnees
 * ------------------------------------------------------------------------
 *
 * Tout tient dans une Map. Au redemarrage, l'ardoise est vierge — c'est
 * voulu : la presence est par nature ephemere, et une donnee qui ne survit
 * pas au redemarrage ne peut pas fuiter, ni etre reclamee, ni etre a
 * sauvegarder.
 *
 * Consequence a assumer : si l'API redemarre pendant une partie, les logos
 * disparaissent jusqu'au prochain signal des launchers. Le client reemet
 * donc periodiquement, ce qui repeuple l'API en moins d'une minute.
 *
 * ------------------------------------------------------------------------
 * Ce que cette API ne garantit pas
 * ------------------------------------------------------------------------
 *
 * Rien n'authentifie l'appelant. N'importe qui peut annoncer n'importe quel
 * UUID et obtenir le logo sans utiliser EverGreen. C'est inherent a un
 * service ouvert sans comptes : la seule parade serait de signer les
 * annonces avec un secret par installation, que le client detiendrait donc
 * et qu'on pourrait extraire.
 *
 * Comme l'enjeu se limite a une icone decorative, l'usurpation ne procure
 * aucun avantage. Il ne faut simplement jamais faire reposer autre chose sur
 * cette presence — ni cosmetiques, ni droits, ni monnaie.
 */

const http = require("http");

/* Au-dela, une session sans signal est consideree comme terminee. Les
   deconnexions brutales — coupure reseau, plantage — n'envoient aucun signal
   de depart. */
const TTL_MS = 90000;

/* Frequence de purge. */
const SWEEP_MS = 30000;

/* Garde-fous : une API publique doit borner ce qu'elle accepte. */
const MAX_SESSIONS = 50000;
const MAX_BODY = 4096;

/* Longueur maximale de la valeur d'un reglage de mod.
 *
 * Le meme nombre vit a DEUX autres endroits : OPTIONS_VALEUR_MAX dans
 * main.js, qui garde l'ecriture de config.json, et Reglage.TEXTE_MAX dans
 * les deux arbres de mods, qui borne la saisie en jeu. Il etait ici un
 * litteral nu, ce qui faisait trois regles dont une sans nom.
 *
 * Les trois doivent valoir la MEME chose : une saisie plus longue que cette
 * borne serait retenue a l'ecran du jeu puis refusee ici, et le joueur
 * verrait sa ligne disparaitre au redemarrage sans un mot. Le test
 * reglage-texte les compare.
 *
 * On ne l'importe pas de main.js : ce module tourne aussi seul
 * (`npm run api`), et une dependance vers le processus principal le lui
 * interdirait. C'est donc une valeur recopiee, et c'est le test qui tient
 * les trois ensemble. */
const VALEUR_MAX = 64;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NAME_RE = /^[A-Za-z0-9_]{3,16}$/;

/* ---------------------------------------------------------------------- */

class PresenceStore {
  constructor() {
    /** uuid -> { uuid, name, version, server, since, seen } */
    this.sessions = new Map();

    /** cle de serveur -> Set d'uuid, pour repondre sans balayer toute la Map */
    this.byServer = new Map();

    this.stats = { announced: 0, departed: 0, expired: 0, rejected: 0 };
  }

  /** Normalise l'adresse d'un serveur : la casse et le port varient. */
  static serverKey(server) {
    if (!server) return "";
    return String(server).trim().toLowerCase().replace(/:25565$/, "");
  }

  announce({ uuid, name, version, server }) {
    const key = PresenceStore.serverKey(server);
    const now = Date.now();

    const previous = this.sessions.get(uuid);
    if (previous && previous.serverKey !== key) {
      // Changement de serveur : retirer de l'ancien index, sinon le joueur
      // apparait sur deux serveurs a la fois.
      this._unindex(previous.serverKey, uuid);
    }

    const entry = {
      uuid,
      name,
      version,
      server: key,
      serverKey: key,
      since: previous ? previous.since : now,
      seen: now,
    };
    this.sessions.set(uuid, entry);

    if (!this.byServer.has(key)) this.byServer.set(key, new Set());
    this.byServer.get(key).add(uuid);

    this.stats.announced++;
    return entry;
  }

  depart(uuid) {
    const entry = this.sessions.get(uuid);
    if (!entry) return false;
    this._unindex(entry.serverKey, uuid);
    this.sessions.delete(uuid);
    this.stats.departed++;
    return true;
  }

  _unindex(key, uuid) {
    const set = this.byServer.get(key);
    if (!set) return;
    set.delete(uuid);
    if (set.size === 0) this.byServer.delete(key);
  }

  /** UUID presents sur un serveur donne. */
  onServer(server) {
    const key = PresenceStore.serverKey(server);
    const set = this.byServer.get(key);
    if (!set) return [];

    const cutoff = Date.now() - TTL_MS;
    const out = [];
    for (const uuid of set) {
      const e = this.sessions.get(uuid);
      if (e && e.seen >= cutoff) out.push(uuid);
    }
    return out;
  }

  /** Retire les sessions muettes depuis trop longtemps. */
  sweep() {
    const cutoff = Date.now() - TTL_MS;
    let removed = 0;
    for (const [uuid, e] of this.sessions) {
      if (e.seen < cutoff) {
        this._unindex(e.serverKey, uuid);
        this.sessions.delete(uuid);
        removed++;
      }
    }
    this.stats.expired += removed;
    return removed;
  }

  get size() {
    return this.sessions.size;
  }
}

/* ---------------------------------------------------------------------- */

/**
 * Lit le corps d'une requete, en s'arretant des le depassement de taille.
 *
 * On cesse d'accumuler immediatement, sans detruire la socket : couper la
 * connexion sans repondre laisse le client face a une erreur reseau
 * indistincte d'une panne, alors qu'un 413 lui dit exactement quoi corriger.
 * L'erreur remontee porte un marqueur pour que l'appelant reponde
 * correctement.
 */
/**
 * Vrai si la chaine ne porte aucun caractere de controle.
 *
 * Compare des CODES plutot que d'employer une classe de caracteres a
 * echappements. Une sequence d'echappement dans un litteral traverse plusieurs couches
 * d'outillage avant d'atteindre le fichier, et il suffit qu'une seule le
 * resolve pour qu'un octet nul reel se retrouve dans le source — ce qui
 * s'est produit en ecrivant cette garde la premiere fois, dans ce fichier
 * et dans main.js. Une comparaison de codes n'a rien a perdre en chemin.
 */
function sansCaractereDeControle(s) {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x20 || c === 0x7f) return false;
  }
  return true;
}

function readBody(req, limit = MAX_BODY) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let aborted = false;
    const chunks = [];

    req.on("data", (c) => {
      if (aborted) return;
      size += c.length;
      if (size > limit) {
        aborted = true;
        chunks.length = 0;   // libere ce qui a deja ete accumule
        const err = new Error("corps trop volumineux");
        err.tooLarge = true;
        reject(err);
        // On continue a consommer sans rien garder : la requete doit
        // s'achever pour que la reponse parte proprement.
        req.resume();
        return;
      }
      chunks.push(c);
    });

    req.on("end", () => { if (!aborted) resolve(Buffer.concat(chunks).toString("utf8")); });
    req.on("error", (e) => { if (!aborted) reject(e); });

    /* Une requete INTERROMPUE n'emet ni `end` ni toujours `error`.
     *
     * Un client qui envoie ses en-tetes puis se tait — un processus local
     * tue au mauvais moment, un mod qui perd sa socket — laissait cette
     * promesse en suspens pour de bon, et le gestionnaire qui l'attend avec
     * elle. Node finit par detruire la socket au bout de son
     * `requestTimeout`, mais la detruire n'emet pas forcement `error` : la
     * promesse survivait a la requete.
     *
     * `close` arrive dans tous les cas, y compris apres un `end` normal —
     * ou le `reject` ne fait alors rien, la promesse etant deja tenue. */
    req.on("close", () => {
      if (!aborted) reject(new Error("requete interrompue"));
    });
  });
}

/**
 * Analyse un corps JSON qui DOIT etre un objet.
 *
 * `JSON.parse("null")` rend null, et chaque route lisait ensuite
 * `body.uuid` : TypeError hors de tout try, et la requete restait sans
 * reponse. Un nombre, une chaine ou un tableau n'ont pas davantage de sens
 * ici. Leve comme un JSON illisible : l'appelant repond 400 (revue du
 * 07/12/2026, B4).
 */
function objetJson(texte) {
  const v = JSON.parse(texte);
  if (!v || typeof v !== "object" || Array.isArray(v)) {
    throw new Error("le corps doit etre un objet JSON");
  }
  return v;
}

/** Limitation de rythme par adresse, fenetre glissante grossiere. */
class RateLimiter {
  /**
   * @param {number} max       requetes autorisees par fenetre
   * @param {number} windowMs  duree de la fenetre
   * @param {number} maxIps    adresses suivies au maximum
   */
  constructor(max = 120, windowMs = 60000, maxIps = 20000) {
    this.max = max;
    this.windowMs = windowMs;
    this.maxIps = maxIps;
    this.hits = new Map();
  }

  allow(ip) {
    const now = Date.now();

    /* La carte est indexee par une valeur que l'appelant controle : sans
       borne, une source distribuee la ferait croitre indefiniment entre
       deux purges. La purge tourne toutes les trente secondes ; c'est
       largement assez pour saturer la memoire d'un petit serveur.
       
       Au-dela du plafond, on purge immediatement plutot que d'attendre. Si
       cela ne libere rien, on refuse : mieux vaut rejeter des requetes que
       tomber a court de memoire et cesser de repondre a tout le monde. */
    if (!this.hits.has(ip) && this.hits.size >= this.maxIps) {
      this.sweep();
      if (this.hits.size >= this.maxIps) return false;
    }

    const list = (this.hits.get(ip) || []).filter((t) => now - t < this.windowMs);
    if (list.length >= this.max) {
      this.hits.set(ip, list);
      return false;
    }
    list.push(now);
    this.hits.set(ip, list);
    return true;
  }

  sweep() {
    const now = Date.now();
    for (const [ip, list] of this.hits) {
      const kept = list.filter((t) => now - t < this.windowMs);
      if (kept.length) this.hits.set(ip, kept);
      else this.hits.delete(ip);
    }
  }
}

/* ---------------------------------------------------------------------- */

function createApi(options = {}) {
  const store = options.store || new PresenceStore();
  const limiter = new RateLimiter(options.rateMax || 120, options.rateWindow || 60000);
  const log = options.logger || console;

  /* ----------------------------------------------------------------------
   * Reglages depuis le jeu
   * ----------------------------------------------------------------------
   *
   * Le mod tourne dans un AUTRE processus que le launcher, et les deux
   * ecrivent le meme config.json. Laisser le mod y ecrire directement
   * poserait deux ecrivains sur un fichier dont le launcher garde une copie
   * en memoire : le dernier a fermer gagnerait, et le joueur perdrait
   * silencieusement ce qu'il vient de regler dans l'autre.
   *
   * Le launcher reste donc SEUL ecrivain. Le mod demande, le launcher
   * applique — c'est ce que porte ce rappel.
   *
   * `onReglage` est fourni par main.js. Absent (API lancee seule par
   * `npm run api`), la route repond 501 : elle n'a alors personne a qui
   * transmettre, et pretendre le contraire ecrirait dans le vide. */
  const onReglage = typeof options.onReglage === "function" ? options.onReglage : null;
  const onHudPosition = typeof options.onHudPosition === "function"
    ? options.onHudPosition : null;
  const onModOption = typeof options.onModOption === "function"
    ? options.onModOption : null;
  const onServeur = typeof options.onServeur === "function" ? options.onServeur : null;
  const onServeurRetrait = typeof options.onServeurRetrait === "function" ? options.onServeurRetrait : null;
  const onShaders = typeof options.onShaders === "function" ? options.onShaders : null;
  const onStatutServeurs = typeof options.onStatutServeurs === "function"
    ? options.onStatutServeurs : null;
  const onProfilsHud = typeof options.onProfilsHud === "function" ? options.onProfilsHud : null;
  const onProfilHud = typeof options.onProfilHud === "function" ? options.onProfilHud : null;
  const onShaderChoix = typeof options.onShaderChoix === "function" ? options.onShaderChoix : null;
  const onBoutique = typeof options.onBoutique === "function" ? options.onBoutique : null;
  const onPortefeuille = typeof options.onPortefeuille === "function"
    ? options.onPortefeuille : null;
  const onOuvrirLauncher = typeof options.onOuvrirLauncher === "function"
    ? options.onOuvrirLauncher : null;

  /* Tous les rappels du launcher sont ATTENDUS, meme ceux qui sont
   * synchrones aujourd'hui.
   *
   * Quatre routes appelaient leur rappel sans `await`, au motif exact — et
   * verifie — que la fonction correspondante etait synchrone. Le motif est
   * juste et la garantie ne tient pas : elle depend de la nature d'une
   * fonction ecrite dans un AUTRE fichier, que rien n'empeche de devenir
   * asynchrone.
   *
   * Ce jour-la, `r` vaudrait une promesse. Une promesse est un objet non
   * nul, donc `r.ok !== true` est vrai, donc la route repond 400 « refuse »
   * a une action qui a parfaitement reussi. C'est exactement ce qui est
   * arrive a `/v1/shop` avec `onBoutique` : boutique vide et zero
   * Ory Coins, sans une seule erreur nulle part.
   *
   * `await` sur une valeur qui n'est pas une promesse la rend telle quelle.
   * Le prix est nul ; la garantie cesse de dependre d'un fichier voisin. */
  const onAchat = typeof options.onAchat === "function" ? options.onAchat : null;
  const onEquiper = typeof options.onEquiper === "function" ? options.onEquiper : null;

  /* Relais vers les routes du launcher qui exigent le jeton MOJANG.
   *
   * Le mod ne l'a pas, et ne doit pas l'avoir : ce jeton donne acces au
   * compte Microsoft entier, il n'est jamais ecrit dans un fichier (voir
   * saveSecret dans main.js). Le jeton de presence, lui, ne vaut que pour
   * annoncer un badge.
   *
   * Le launcher, lui, est authentifie. Il sert donc de relais : le jeu
   * demande, le launcher interroge le vrai relais avec son jeton, et rend
   * la reponse. Rien de secret ne traverse jamais vers le jeu. */
  const onAmis = typeof options.onAmis === "function" ? options.onAmis : null;
  const onAmiDemande = typeof options.onAmiDemande === "function" ? options.onAmiDemande : null;
  const onAmiReponse = typeof options.onAmiReponse === "function" ? options.onAmiReponse : null;
  const onAmiRetrait = typeof options.onAmiRetrait === "function" ? options.onAmiRetrait : null;
  /* Chat prive d'amis (envoyer, lire une conversation, non-lus) et file de
     notifications, relayes par le launcher pour la meme raison que la liste. */
  const onSocial = typeof options.onSocial === "function" ? options.onSocial : null;
  const onNotifs = typeof options.onNotifs === "function" ? options.onNotifs : null;
  /* Lecteur multimedia de Windows (mod « Media Player ») : etat, pochette, commande. */
  const onMedia = typeof options.onMedia === "function" ? options.onMedia : null;
  const onMediaCmd = typeof options.onMediaCmd === "function" ? options.onMediaCmd : null;

  /* Ouvrir un dossier du jeu dans l'explorateur.
   *
   * Le mod ne peut pas le faire lui-meme : java.awt.Desktop n'est pas
   * disponible de facon fiable depuis un Minecraft en cours, et l'appeler
   * depuis le fil de rendu figerait le jeu le temps que l'explorateur
   * demarre. Le launcher, lui, a shell.openPath — c'est deja par la que
   * passe le dossier des shaders. */
  const onOuvrirDossier = typeof options.onOuvrirDossier === "function"
    ? options.onOuvrirDossier : null;

  /* Jeton partage, frappe par le launcher a chaque demarrage et depose dans
     config.json. Voir le bloc « Jeton de l'API locale » dans main.js pour ce
     qu'il protege exactement — et ce qu'il ne protege pas. */
  const jetonLocal = typeof options.token === "string" ? options.token : "";

  /* Comparaison a duree constante, comme cote relais. Le reseau noie
     largement l'ecart sur une boucle locale, mais l'ecrire correctement ne
     coute rien et evite d'avoir a se demander si c'est grave ici. */
  function jetonValide(fourni) {
    if (!jetonLocal || typeof fourni !== "string") return false;
    if (fourni.length !== jetonLocal.length) return false;
    let diff = 0;
    for (let i = 0; i < fourni.length; i++) {
      diff |= fourni.charCodeAt(i) ^ jetonLocal.charCodeAt(i);
    }
    return diff === 0;
  }
  const startedAt = Date.now();

  const json = (res, code, body) => {
    const payload = JSON.stringify(body);
    res.writeHead(code, {
      "content-type": "application/json; charset=utf-8",
      "content-length": Buffer.byteLength(payload),
      "cache-control": "no-store",
    });
    res.end(payload);
  };

  /* ----------------------------------------------------------------------
   * Nom d'hote admis
   * ----------------------------------------------------------------------
   *
   * L'API n'ecoute que sur la boucle locale et n'authentifie personne — ce
   * qui suffirait si « joignable depuis 127.0.0.1 » voulait dire « joignable
   * seulement par un programme deja present sur la machine ». Ce n'est pas
   * le cas : une page web ordinaire peut faire pointer SON PROPRE domaine
   * vers 127.0.0.1 (reliaison DNS), et le navigateur la considere alors
   * comme de meme origine que l'API. La page lit ce qu'elle veut.
   *
   * Ce qu'elle lirait ici n'est pas rien : /v1/server rend l'UUID Minecraft
   * ET le pseudo des joueurs presents. C'est une donnee personnelle, remise
   * a un site quelconque visite pendant que le launcher tourne.
   *
   * La parade tient en une ligne, et c'est la seule qui marche : la
   * reliaison DNS ne peut pas changer l'en-tete Host, qui porte le nom
   * ecrit dans l'adresse. Le mod et le plugin appellent l'API par son
   * adresse de boucle ; un navigateur reliaisonne, lui, envoie le nom du
   * site attaquant. On refuse tout ce qui n'est pas la boucle.
   *
   * Un Host absent est admis : HTTP/1.0 n'en impose pas, et les clients
   * Java du mod et du plugin passent par la boucle de toute facon. Aucun
   * navigateur n'omet cet en-tete.
   */
  const HOTES_ADMIS = new Set(["127.0.0.1", "localhost", "::1", "[::1]", ""]);

  function hoteAdmis(brut) {
    const hote = String(brut || "").trim().toLowerCase();
    /* Port retire, crochets IPv6 conserves puis compares tels quels : on
       compare a une liste fermee, jamais par « contient ». */
    const sansPort = hote.startsWith("[")
      ? hote.slice(0, hote.indexOf("]") + 1)
      : hote.replace(/:\d+$/, "");
    return HOTES_ADMIS.has(sansPort);
  }

  /* Filet global : un rappel du launcher (onReglage, onAmi...) qui leve, ou
     toute exception imprevue d'une route, laissait la requete pendante —
     la promesse rejetee n'etait attendue par personne. On repond 500, ou
     on coupe la connexion si la reponse etait deja entamee (B4). */
  const server = http.createServer((req, res) => {
    traiter(req, res).catch((e) => {
      try { (log.error || console.error).call(log, "API locale : erreur interne — " + (e && e.message)); }
      catch { /* rien */ }
      if (res.headersSent || res.writableEnded) {
        try { res.destroy(); } catch { /* deja fermee */ }
        return;
      }
      try { json(res, 500, { error: "erreur interne" }); }
      catch { try { res.destroy(); } catch { /* deja fermee */ } }
    });
  });

  async function traiter(req, res) {
    const ip = req.socket.remoteAddress || "?";

    if (!hoteAdmis(req.headers.host)) {
      store.stats.rejected++;
      return json(res, 403, { error: "hote non autorise" });
    }

    /* Requetes venues d'une PAGE WEB : refusees, meme adressees a 127.0.0.1.
     *
     * Le filtre Host ci-dessus arrete la reliaison DNS, pas la requete
     * « simple » : une page quelconque peut envoyer, sans preflight,
     *   fetch("http://127.0.0.1:8787/v1/presence",
     *         { method: "POST", mode: "no-cors", body: "{...}" })
     * Host vaut alors bien 127.0.0.1, et la route sans jeton ecrivait la
     * presence forgee (attaque du lot 4, 07/12/2026). Le jeton local
     * protege les autres routes, mais une seule route d'ecriture ouverte au
     * web suffit, et la prochaine qui oublierait son jeton le serait aussi.
     *
     * Aucun appelant legitime n'est un navigateur : le mod et le plugin
     * (Java), le launcher (Node) n'envoient ni Origin ni Sec-Fetch-*. Un
     * navigateur, lui, les pose sur toute requete inter-sites — Origin sur
     * chaque POST, Sec-Fetch-Site sur tout, <img> compris. */
    if (req.headers.origin !== undefined || req.headers["sec-fetch-site"] !== undefined) {
      store.stats.rejected++;
      return json(res, 403, { error: "requete de navigateur refusee" });
    }

    /* Et un POST doit se declarer JSON. text/plain, x-www-form-urlencoded et
       multipart sont les trois types qu'un navigateur envoie sans preflight :
       les refuser ferme la porte aux formulaires et au no-cors meme d'un
       navigateur qui n'enverrait pas les en-tetes ci-dessus. Tous nos clients
       posent deja application/json. */
    if (req.method === "POST"
        && !/^application\/json\s*(;|$)/i.test(String(req.headers["content-type"] || ""))) {
      store.stats.rejected++;
      return json(res, 415, { error: "corps JSON attendu" });
    }

    if (!limiter.allow(ip)) {
      store.stats.rejected++;
      return json(res, 429, { error: "trop de requetes" });
    }

    let url;
    try {
      url = new URL(req.url, "http://localhost");
    } catch {
      return json(res, 400, { error: "url invalide" });
    }

    /* --- Annonce de presence, envoyee par le launcher --- */
    if (req.method === "POST" && url.pathname === "/v1/presence") {
      let body;
      try {
        body = objetJson(await readBody(req));
      } catch (e) {
        store.stats.rejected++;
        if (e && e.tooLarge) return json(res, 413, { error: "corps trop volumineux" });
        return json(res, 400, { error: "corps illisible" });
      }

      const uuid = String(body.uuid || "").toLowerCase();
      const name = String(body.name || "");
      const version = String(body.version || "").slice(0, 24);
      const serverAddr = String(body.server || "").slice(0, 255);

      if (!UUID_RE.test(uuid)) {
        store.stats.rejected++;
        return json(res, 400, { error: "uuid invalide" });
      }
      if (!NAME_RE.test(name)) {
        store.stats.rejected++;
        return json(res, 400, { error: "pseudo invalide" });
      }
      if (store.size >= MAX_SESSIONS && !store.sessions.has(uuid)) {
        return json(res, 503, { error: "capacite atteinte" });
      }

      store.announce({ uuid, name, version, server: serverAddr });
      return json(res, 200, { ok: true, ttl: Math.floor(TTL_MS / 1000) });
    }

    /* --- Depart, envoye a la fermeture --- */
    if (req.method === "DELETE" && url.pathname === "/v1/presence") {
      const uuid = String(url.searchParams.get("uuid") || "").toLowerCase();
      if (!UUID_RE.test(uuid)) return json(res, 400, { error: "uuid invalide" });
      return json(res, 200, { ok: true, removed: store.depart(uuid) });
    }

    /* --- Interrogation : qui est present sur un serveur ---
     *
     * Cette ligne annoncait « faite par le plugin Paper ou par le client ».
     * C'est faux, et verifie : le plugin n'appelle que /v1/check et
     * /v1/access, et aucun code — ni JavaScript ni Java — ne joint cette
     * route. Seuls les tests l'exercent, comme surface de
     * `PresenceStore.onServer`.
     *
     * Elle n'est pas pour autant a retirer. Un serveur Paper tournant sur la
     * MEME machine que le launcher peut la joindre — le filtre d'en-tete Host
     * ci-dessus n'admet que la boucle, donc un serveur distant ne pourrait
     * pas, quelle que soit la valeur de HOST. C'est le cas d'un serveur local
     * de test, et c'est a cela qu'elle sert.
     *
     * Mais le commentaire ne doit pas laisser croire qu'un appelant existe :
     * on finirait par la croire couverte par l'usage alors qu'elle ne l'est
     * que par les tests, et elle rend des donnees personnelles — voir le bloc
     * sur la reliaison DNS, plus haut, qui parle precisement d'elle. */
    if (req.method === "GET" && url.pathname === "/v1/server") {
      const addr = url.searchParams.get("address") || "";
      if (!addr) return json(res, 400, { error: "parametre address manquant" });

      const users = store.onServer(addr);
      return json(res, 200, { server: PresenceStore.serverKey(addr), count: users.length, users });
    }

    /* --- Verification groupee : le plugin envoie sa liste, l'API filtre --- */
    if (req.method === "POST" && url.pathname === "/v1/check") {
      let body;
      try {
        body = objetJson(await readBody(req, 65536));
      } catch (e) {
        if (e && e.tooLarge) return json(res, 413, { error: "corps trop volumineux" });
        return json(res, 400, { error: "corps illisible" });
      }

      const asked = Array.isArray(body.uuids) ? body.uuids.slice(0, 500) : [];
      const cutoff = Date.now() - TTL_MS;

      const users = asked
        .map((u) => String(u).toLowerCase())
        .filter((u) => UUID_RE.test(u))
        .filter((u) => {
          const e = store.sessions.get(u);
          return e && e.seen >= cutoff;
        });

      return json(res, 200, { count: users.length, users });
    }

    /* --- Sante --- */
    if (req.method === "GET" && url.pathname === "/v1/health") {
      return json(res, 200, {
        ok: true,
        uptimeSec: Math.floor((Date.now() - startedAt) / 1000),
        sessions: store.size,
        servers: store.byServer.size,
        stats: store.stats,
        persistence: "aucune — memoire seule",
      });
    }

    /* --- Liste d'amis, relayee par le launcher --- */
    if (req.method === "GET" && url.pathname === "/v1/friends") {
      if (!jetonValide(req.headers["x-evergreen-local"])) {
        store.stats.rejected++;
        return json(res, 401, { error: "jeton local invalide" });
      }
      if (!onAmis) return json(res, 501, { error: "aucun launcher a l'ecoute" });

      let r;
      try {
        r = await onAmis();
      } catch (e) {
        log.warn("Liste d'amis indisponible : " + (e && e.message));
        return json(res, 502, { error: "relais injoignable" });
      }
      if (!r || r.ok !== true) {
        return json(res, 502, { error: (r && r.error) || "indisponible" });
      }

      /* On ne recopie PAS la reponse du relais telle quelle. Elle porte les
         identifiants internes des enregistrements d'amitie, qui servent a
         accepter ou supprimer — c'est-a-dire a agir. Le jeu n'affiche qu'une
         liste : il n'a besoin que d'un pseudo et d'un UUID, ce dernier pour
         demander la presence. Transmettre le reste elargirait sans raison ce
         qu'un jeton local vole permettrait de faire. */
      const nu = (f) => ({ pseudo: f.other_pseudo || "", uuid: f.other_uuid || "" });
      return json(res, 200, {
        ok: true,
        friends: (r.friends || []).map(nu),
        incoming: (r.incoming || []).map(nu),
        outgoing: (r.outgoing || []).map(nu),
      });
    }

    /* --- Chat d'amis depuis le jeu ---
     *
     * Trois operations seulement : envoyer, lire une conversation, releve des
     * non-lus. Les groupes restent au launcher. Les formes sont verifiees
     * par le launcher (core/Social.js), les regles (amis acceptes, 500
     * caracteres, cadence) par le relais : cette route ne fait que passer. */
    if (req.method === "POST" && url.pathname === "/v1/social") {
      if (!jetonValide(req.headers["x-evergreen-local"])) {
        store.stats.rejected++;
        return json(res, 401, { error: "jeton local invalide" });
      }
      if (!onSocial) return json(res, 501, { error: "aucun launcher a l'ecoute" });

      let body;
      try {
        body = objetJson(await readBody(req, 4096));
      } catch (e) {
        if (e && e.tooLarge) return json(res, 413, { error: "corps trop volumineux" });
        return json(res, 400, { error: "corps illisible" });
      }
      const op = typeof body.op === "string" ? body.op : "";
      if (op !== "send" && op !== "thread" && op !== "unread") {
        return json(res, 400, { error: "operation inconnue" });
      }
      const donnees = Object.assign({}, body);
      delete donnees.op;

      let r;
      try {
        r = await onSocial(op, donnees);
      } catch (e) {
        log.warn("Chat : operation refusee — " + (e && e.message));
        return json(res, 502, { error: "relais injoignable" });
      }
      /* Le resultat part tel quel, ok:false compris : le jeu affiche le motif
         (« Vous n'etes plus amis », « trop de messages »...). */
      return json(res, 200, r && typeof r === "object" ? r : { ok: false, error: "indisponible" });
    }

    /* --- Lecteur multimedia (morceau en cours, pochette, commandes) --- */
    if (req.method === "GET" && (url.pathname === "/v1/media" || url.pathname === "/v1/media/cover")) {
      if (!jetonValide(req.headers["x-evergreen-local"])) {
        store.stats.rejected++;
        return json(res, 401, { error: "jeton local invalide" });
      }
      if (!onMedia) return json(res, 501, { error: "aucun launcher a l'ecoute" });
      let r;
      try { r = await onMedia(url.pathname === "/v1/media/cover" ? "cover" : "etat"); }
      catch (e) { return json(res, 502, { error: "indisponible" }); }
      const m = r && typeof r === "object" ? r : {};
      /* Cles explicites : ce que le mod lit est ce que la route rend, et rien d'autre. */
      if (url.pathname === "/v1/media/cover") {
        return json(res, 200, { ok: !!m.image, id: m.id || "", image: m.image || "" });
      }
      return json(res, 200, {
        ok: true, actif: !!m.actif, app: m.app || "", titre: m.titre || "", artiste: m.artiste || "",
        lecture: !!m.lecture, shuffle: !!m.shuffle, repeat: m.repeat || "None",
        pos: m.pos || 0, duree: m.duree || 0, cover_id: m.cover_id || "",
      });
    }
    if (req.method === "POST" && url.pathname === "/v1/media/cmd") {
      if (!jetonValide(req.headers["x-evergreen-local"])) {
        store.stats.rejected++;
        return json(res, 401, { error: "jeton local invalide" });
      }
      if (!onMediaCmd) return json(res, 501, { error: "aucun launcher a l'ecoute" });
      let body;
      try {
        body = objetJson(await readBody(req, 256));
      } catch (e) {
        if (e && e.tooLarge) return json(res, 413, { error: "corps trop volumineux" });
        return json(res, 400, { error: "corps illisible" });
      }
      /* Liste FERMEE : jamais une commande libre. */
      const cmd = typeof body.cmd === "string" ? body.cmd : "";
      if (!/^(toggle|play|pause|next|prev)$/.test(cmd)) return json(res, 400, { error: "commande invalide" });
      let r;
      try { r = await onMediaCmd(cmd); }
      catch (e) { return json(res, 502, { error: "indisponible" }); }
      return json(res, 200, { ok: !!(r && r.ok) });
    }

    /* --- Notifications destinees au jeu ---
     *
     * Le jeu demande ce qui est ARRIVE DEPUIS le dernier repere qu'il connait
     * (apres=<id>). Sans repere, il n'obtient rien d'ancien : seulement le
     * repere courant — une notification vieille de trois jours ne doit pas
     * surgir a l'ouverture de la partie. */
    if (req.method === "GET" && url.pathname === "/v1/notifs") {
      if (!jetonValide(req.headers["x-evergreen-local"])) {
        store.stats.rejected++;
        return json(res, 401, { error: "jeton local invalide" });
      }
      if (!onNotifs) return json(res, 501, { error: "aucun launcher a l'ecoute" });
      const apres = String(url.searchParams.get("apres") || "");
      if (apres.length > 40 || !/^[0-9a-z]*$/.test(apres)) return json(res, 400, { error: "repere invalide" });
      let r;
      try { r = await onNotifs(apres); }
      catch (e) { return json(res, 502, { error: "indisponible" }); }
      return json(res, 200, r && typeof r === "object" ? r : { ok: false });
    }

    /* --- Gerer ses amis depuis le jeu ---
     *
     * Les trois routes designent une personne par son PSEUDO, jamais par
     * l'identifiant interne de l'amitie. C'est la meme regle que pour la
     * liste, d'ou ces identifiants sont deja retires : le launcher les
     * retrouve dans SA propre liste, si bien qu'un jeton local vole ne
     * permet d'agir que sur les relations reelles du joueur, et non sur un
     * identifiant choisi au hasard. */
    if (req.method === "POST" && (url.pathname === "/v1/friends/request"
                               || url.pathname === "/v1/friends/respond"
                               || url.pathname === "/v1/friends/remove")) {
      if (!jetonValide(req.headers["x-evergreen-local"])) {
        store.stats.rejected++;
        return json(res, 401, { error: "jeton local invalide" });
      }

      const cible = url.pathname === "/v1/friends/request" ? onAmiDemande
                  : url.pathname === "/v1/friends/respond" ? onAmiReponse
                  : onAmiRetrait;
      if (!cible) return json(res, 501, { error: "aucun launcher a l'ecoute" });

      let body;
      try {
        body = objetJson(await readBody(req, 1024));
      } catch (e) {
        if (e && e.tooLarge) return json(res, 413, { error: "corps trop volumineux" });
        return json(res, 400, { error: "corps illisible" });
      }

      /* Pseudos Minecraft : 3 a 16 caracteres alphanumeriques ou underscore.
         Filtre ici pour que rien d'autre n'atteigne le relais. */
      const pseudo = typeof body.pseudo === "string" ? body.pseudo.trim() : "";
      if (!/^[A-Za-z0-9_]{3,16}$/.test(pseudo)) {
        return json(res, 400, { error: "pseudo invalide" });
      }

      let r;
      try {
        if (url.pathname === "/v1/friends/respond") {
          const action = body.action === "accept" || body.action === "decline"
                       || body.action === "block" ? body.action : "";
          if (!action) return json(res, 400, { error: "action invalide" });
          r = await cible(pseudo, action);
        } else {
          r = await cible(pseudo);
        }
      } catch (e) {
        log.warn("Amis : action refusee — " + (e && e.message));
        return json(res, 502, { error: "relais injoignable" });
      }

      if (!r || r.ok !== true) {
        return json(res, 400, { error: (r && r.error) || "refuse" });
      }
      return json(res, 200, { ok: true });
    }

    /* --- Ouvrir un dossier du jeu --- */
    if (req.method === "POST" && url.pathname === "/v1/open") {
      if (!jetonValide(req.headers["x-evergreen-local"])) {
        store.stats.rejected++;
        return json(res, 401, { error: "jeton local invalide" });
      }
      if (!onOuvrirDossier) return json(res, 501, { error: "aucun launcher a l'ecoute" });

      let body;
      try {
        body = objetJson(await readBody(req, 1024));
      } catch (e) {
        if (e && e.tooLarge) return json(res, 413, { error: "corps trop volumineux" });
        return json(res, 400, { error: "corps illisible" });
      }

      /* Une liste FERMEE de noms, jamais un chemin.
       *
       * Accepter un chemin ferait de cette route un « ouvre ce que je veux
       * sur la machine du joueur » — et le jeton local vit dans un fichier
       * que tout programme local peut lire. Le launcher seul sait ou sont
       * ces dossiers ; le jeu ne fait que les nommer. */
      const quoi = typeof body.quoi === "string" ? body.quoi : "";
      if (!/^[a-z]{1,20}$/.test(quoi)) {
        return json(res, 400, { error: "dossier invalide" });
      }

      let r;
      try {
        r = await onOuvrirDossier(quoi);
      } catch (e) {
        log.warn("Ouverture de dossier refusee — " + (e && e.message));
        return json(res, 502, { error: "indisponible" });
      }
      if (!r || r.ok !== true) {
        return json(res, 400, { error: (r && r.error) || "refuse" });
      }
      return json(res, 200, { ok: true });
    }

    /* --- Ramener le launcher au premier plan, sur une page precise --- */
    if (req.method === "POST" && url.pathname === "/v1/launcher") {
      if (!jetonValide(req.headers["x-evergreen-local"])) {
        store.stats.rejected++;
        return json(res, 401, { error: "jeton local invalide" });
      }
      if (!onOuvrirLauncher) return json(res, 501, { error: "aucun launcher a l'ecoute" });

      let body;
      try {
        body = objetJson(await readBody(req, 512));
      } catch (e) {
        if (e && e.tooLarge) return json(res, 413, { error: "corps trop volumineux" });
        return json(res, 400, { error: "corps illisible" });
      }

      /* Une liste FERMEE de pages, exactement comme pour les dossiers.
       *
       * Le jeu NOMME une page ; il ne decrit ni URL ni chemin. Accepter une
       * adresse ferait de cette route un « fais afficher ce que je veux dans
       * le launcher » — et le jeton local vit dans un fichier que tout
       * programme de la machine peut lire. */
      const vue = typeof body.vue === "string" ? body.vue : "";
      if (!/^[a-z]{1,16}$/.test(vue)) {
        return json(res, 400, { error: "page invalide" });
      }

      let r;
      try {
        r = await onOuvrirLauncher(vue);
      } catch (e) {
        log.warn("Ouverture du launcher refusee — " + (e && e.message));
        return json(res, 502, { error: "indisponible" });
      }
      if (!r || r.ok !== true) {
        return json(res, 400, { error: (r && r.error) || "refuse" });
      }
      return json(res, 200, { ok: true, vue });
    }

    /* --- Reglages : le jeu demande, le launcher applique --- */
    if (req.method === "POST" && url.pathname === "/v1/settings/mod") {
      if (!jetonValide(req.headers["x-evergreen-local"])) {
        store.stats.rejected++;
        return json(res, 401, { error: "jeton local invalide" });
      }
      if (!onReglage) {
        return json(res, 501, { error: "aucun launcher a l'ecoute" });
      }

      let body;
      try {
        body = objetJson(await readBody(req, 4096));
      } catch (e) {
        if (e && e.tooLarge) return json(res, 413, { error: "corps trop volumineux" });
        return json(res, 400, { error: "corps illisible" });
      }

      /* Memes bornes que cfg-set cote launcher (voir la validation de
         `mods` dans main.js) : un identifiant est un nom court, jamais un
         chemin, et l'etat est un booleen — pas une valeur qu'on interprete
         comme vraie. */
      const id = typeof body.id === "string" ? body.id.trim() : "";
      if (!id || id.length >= 64 || !/^[a-z0-9_]+$/.test(id)) {
        return json(res, 400, { error: "identifiant invalide" });
      }
      if (typeof body.enabled !== "boolean") {
        return json(res, 400, { error: "etat invalide" });
      }

      const r = await onReglage(id, body.enabled);
      if (!r || r.ok !== true) {
        return json(res, 400, { error: (r && r.error) || "refuse" });
      }
      return json(res, 200, { ok: true, id, enabled: body.enabled });
    }

    /* --- Disposition du HUD : le joueur deplace, le launcher retient --- */
    if (req.method === "POST" && url.pathname === "/v1/settings/hud") {
      if (!jetonValide(req.headers["x-evergreen-local"])) {
        store.stats.rejected++;
        return json(res, 401, { error: "jeton local invalide" });
      }
      if (!onHudPosition) {
        return json(res, 501, { error: "aucun launcher a l'ecoute" });
      }

      let body;
      try {
        body = objetJson(await readBody(req, 4096));
      } catch (e) {
        if (e && e.tooLarge) return json(res, 413, { error: "corps trop volumineux" });
        return json(res, 400, { error: "corps illisible" });
      }

      /* Memes bornes que la bascule, plus celles des coordonnees. Elles sont
         RE-VERIFIEES dans main.js : une garde qui depend de son appelant
         n'est pas une garde, et cette route n'est pas le seul appelant
         possible de la fonction qu'elle appelle. */
      const id = typeof body.id === "string" ? body.id.trim() : "";
      if (!id || id.length >= 64 || !/^[a-z0-9_]+$/.test(id)) {
        return json(res, 400, { error: "identifiant invalide" });
      }
      /* Le tableau des scores se range par ECART : negatif permis, comme dans
         main.js (plancherHud). Refuse ici, un deplacement vers la gauche ou le
         haut n'etait jamais retenu. */
      const plancher = id === "scoreboard" ? -8192 : 0;
      if (!Number.isInteger(body.x) || !Number.isInteger(body.y)
          || body.x < plancher || body.y < plancher || body.x > 8192 || body.y > 8192) {
        return json(res, 400, { error: "position invalide" });
      }

      /* La couleur est facultative — un deplacement n'en change pas — mais
         si elle est la, elle doit tenir dans trois canaux. */
      if (body.c !== undefined && body.c !== null
          && (!Number.isInteger(body.c) || body.c < 0 || body.c > 0xFFFFFF)) {
        return json(res, 400, { error: "couleur invalide" });
      }

      /* L echelle du HUD EverGreen, en pourcents, elle aussi facultative :
         un deplacement ne la change pas. Memes bornes que main.js, et
         RE-VERIFIEES la-bas — une garde qui depend de son appelant n en est
         pas une. */
      if (body.e !== undefined && body.e !== null
          && (!Number.isInteger(body.e) || body.e < 50 || body.e > 150)) {
        return json(res, 400, { error: "echelle invalide" });
      }

      /* L echelle des MENUS EverGreen, distincte de celle du HUD. Memes
         bornes que cote jeu (voir Echelle.MIN / MAX), et RE-VERIFIEES dans
         main.js — une garde qui depend de son appelant n en est pas une. */
      if (body.m !== undefined && body.m !== null
          && (!Number.isInteger(body.m) || body.m < 60 || body.m > 150)) {
        return json(res, 400, { error: "echelle de menus invalide" });
      }

      const r = await onHudPosition(id, body.x, body.y, body.c, body.e, body.m);
      if (!r || r.ok !== true) {
        return json(res, 400, { error: (r && r.error) || "refuse" });
      }
      return json(res, 200, { ok: true, id, x: body.x, y: body.y });
    }

    /* --- Reglage d'un mod : ce qu'il fait, pas s'il est allume --- */
    /*
     * Separee de /v1/settings/mod, et non fondue dedans.
     *
     * Les deux portent sur un mod, mais pas sur la meme chose : l'une dit
     * s'il tourne, l'autre comment. Les reunir obligerait a accepter un
     * corps ou chaque champ est facultatif, et donc a deviner l'intention —
     * « enabled absent » voudrait dire tantot « ne touche pas », tantot
     * « eteins ». C'est exactement la forme d'ambiguite qui finit par
     * eteindre un mod que personne n'a demande a eteindre.
     *
     * Le jeu est seul juge de ce qu'une cle signifie : c'est le MOD qui
     * declare ses reglages (voir Reglage.java), et le launcher ne fait que
     * retenir. On valide donc la FORME — longueurs, caracteres — sans
     * pretendre valider le SENS, qu'on ne connait pas ici. Une cle inventee
     * sera retenue et jamais servie : option() la refuse faute de
     * declaration cote jeu.
     */
    if (req.method === "POST" && url.pathname === "/v1/settings/mod-option") {
      if (!jetonValide(req.headers["x-evergreen-local"])) {
        store.stats.rejected++;
        return json(res, 401, { error: "jeton local invalide" });
      }
      if (!onModOption) {
        return json(res, 501, { error: "aucun launcher a l'ecoute" });
      }

      let body;
      try {
        body = objetJson(await readBody(req, 4096));
      } catch (e) {
        if (e && e.tooLarge) return json(res, 413, { error: "corps trop volumineux" });
        return json(res, 400, { error: "corps illisible" });
      }

      const id = typeof body.id === "string" ? body.id.trim() : "";
      if (!id || id.length >= 64 || !/^[a-z0-9_]+$/.test(id)) {
        return json(res, 400, { error: "identifiant invalide" });
      }

      const cle = typeof body.k === "string" ? body.k.trim() : "";
      if (!cle || cle.length > 32 || !/^[a-z0-9_]+$/.test(cle)) {
        return json(res, 400, { error: "cle invalide" });
      }

      /* La valeur reste une chaine, et le restera : c'est le jeu qui sait
         si « 1 » est un oui ou un nombre. Mais elle finit dans un JSON que
         le launcher relit a chaque demarrage, d'ou les bornes — longueur, et
         pas un seul caractere de controle, qui n'aurait aucun sens dans un
         reglage et tout son sens dans un fichier qu'on relit. */
      const valeur = typeof body.v === "string" ? body.v : "";
      if (valeur.length > VALEUR_MAX || !sansCaractereDeControle(valeur)) {
        return json(res, 400, { error: "valeur invalide" });
      }

      const r = await onModOption(id, cle, valeur);
      if (!r || r.ok !== true) {
        return json(res, 400, { error: (r && r.error) || "refuse" });
      }
      return json(res, 200, { ok: true, id, k: cle, v: valeur });
    }

    /* --- Boutique : catalogue, achat, equipement --- */
    /* Le solde seul.
     *
     * Le menu en jeu affichait le solde lu dans `equipped.json`, ecrit une
     * fois au lancement : un chiffre qui ne bougeait plus de la partie,
     * pendant que la boutique — elle — interrogeait le launcher et en
     * montrait un autre. Deux ecrans, deux verites.
     *
     * Il lui faut donc une source vivante, mais pas `/v1/shop` : cette
     * route-la resynchronise les possessions avec le relais et renvoie trois
     * cents pieces. C'est le prix d'une boutique, pas celui d'une pastille
     * qu'on redessine a chaque ouverture du menu. D'ou une route qui ne rend
     * que le nombre. */
    if (req.method === "GET" && url.pathname === "/v1/wallet") {
      if (!jetonValide(req.headers["x-evergreen-local"])) {
        store.stats.rejected++;
        return json(res, 401, { error: "jeton local invalide" });
      }
      if (!onPortefeuille) return json(res, 501, { error: "aucun launcher a l'ecoute" });

      let solde;
      try {
        solde = await onPortefeuille();
      } catch (e) {
        /* Le relais peut etre muet ; le menu garde alors le dernier chiffre
           qu'il connaissait plutot que d'en inventer un a zero. */
        log.warn("Solde indisponible : " + (e && e.message));
        return json(res, 502, { error: "indisponible" });
      }

      return json(res, 200, { ok: true, coins: Number(solde) || 0 });
    }

    if (req.method === "GET" && url.pathname === "/v1/shop") {
      if (!jetonValide(req.headers["x-evergreen-local"])) {
        store.stats.rejected++;
        return json(res, 401, { error: "jeton local invalide" });
      }
      if (!onBoutique) return json(res, 501, { error: "aucun launcher a l'ecoute" });

      let etat;
      try {
        /* `await`, et il a manque longtemps.
         *
         * Le rappel du launcher est asynchrone — il resynchronise les
         * possessions avec le serveur et lit le solde qui fait foi. Sans
         * `await`, `etat` valait la PROMESSE. Une promesse est un objet non
         * nul, donc rien ne levait : `etat.items` etait undefined,
         * `Array.isArray(undefined)` faux, et la reponse partait avec un
         * catalogue vide et zero piece. Cote joueur, « Catalogue vide » et
         * « 0 Ory Coins » — indiscernables d'une boutique reellement vide et
         * d'un portefeuille reellement a zero.
         *
         * Le test ne l'a pas vu parce que son double etait SYNCHRONE, la ou
         * la production est asynchrone. Il l'est desormais aussi. */
        etat = await onBoutique();
      } catch (e) {
        log.warn("Boutique indisponible : " + (e && e.message));
        return json(res, 502, { error: "indisponible" });
      }

      /* Champs choisis un par un. Le catalogue du launcher porte aussi des
         chemins de fichiers et des donnees de rendu dont le jeu n'a que
         faire : ne recopier que ce qui s'affiche evite qu'un ajout au
         catalogue se retrouve un jour transmis sans qu'on l'ait voulu. */
      const items = (etat && Array.isArray(etat.items) ? etat.items : [])
        .map((it) => ({
          id: String(it.id || ""),
          name: String(it.name || ""),
          price: Number(it.price) || 0,
          rarity: String(it.rarity || ""),
          owned: it.owned === true,
          equipped: it.equipped === true,
        }))
        .filter((it) => it.id.length > 0);

      return json(res, 200, {
        ok: true,
        coins: Number(etat && etat.coins) || 0,
        items,
      });
    }

    if (req.method === "POST"
        && (url.pathname === "/v1/shop/buy" || url.pathname === "/v1/shop/equip")) {
      if (!jetonValide(req.headers["x-evergreen-local"])) {
        store.stats.rejected++;
        return json(res, 401, { error: "jeton local invalide" });
      }

      /* Seules /buy et /equip arrivent ici (garde ci-dessus). */
      const achat = url.pathname.endsWith("/buy");
      const cible = achat ? onAchat : onEquiper;
      if (!cible) return json(res, 501, { error: "aucun launcher a l'ecoute" });

      let body;
      try {
        body = objetJson(await readBody(req, 4096));
      } catch (e) {
        if (e && e.tooLarge) return json(res, 413, { error: "corps trop volumineux" });
        return json(res, 400, { error: "corps illisible" });
      }

      const id = typeof body.id === "string" ? body.id.trim() : "";
      if (!id || id.length > 80) return json(res, 400, { error: "piece invalide" });

      let r;
      try {
        r = await cible(id);
      } catch (e) {
        log.warn("Boutique : action refusee — " + (e && e.message));
        return json(res, 502, { error: "indisponible" });
      }

      if (!r || r.ok !== true) {
        /* Le message du launcher est deja redige pour un joueur (« Il te
           manque 120 Ory Coins ») : on le transmet tel quel plutot que de
           le remplacer par un motif technique. */
        return json(res, 400, {
          error: (r && r.error) || "refuse",
          message: (r && r.message) || null,
        });
      }
      return json(res, 200, {
        ok: true,
        coins: r.balance != null ? r.balance : null,
        message: r.message || null,
      });
    }

    /* --- Shaders : consultation, puis choix --- */
    /* Etat des serveurs enregistres : en ligne, joueurs, latence, MOTD.
       Rien d'autre ne sort : l'erreur reseau brute n'est pas transmise. */
    if (req.method === "GET" && url.pathname === "/v1/servers/status") {
      if (!jetonValide(req.headers["x-evergreen-local"])) {
        store.stats.rejected++;
        return json(res, 401, { error: "jeton local invalide" });
      }
      if (!onStatutServeurs) return json(res, 501, { error: "aucun launcher a l'ecoute" });
      let liste;
      try {
        liste = await onStatutServeurs();
      } catch (e) {
        log.warn("Etat des serveurs indisponible : " + (e && e.message));
        return json(res, 502, { error: "indisponible" });
      }
      const nombre = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : null);
      const servers = (Array.isArray(liste) ? liste : []).slice(0, 16).map((x) => ({
        address: String((x && x.address) || "").slice(0, 260),
        online: !!(x && x.ok),
        players: x && x.ok ? nombre(x.online) : null,
        max: x && x.ok ? nombre(x.max) : null,
        ping: x && x.ok ? nombre(x.ping) : null,
        motd: x && x.ok ? String(x.motd || "").slice(0, 120) : "",
        /* Le base64 seul, sans l'en-tete data: ; le jeu verifie encore que
           c'est un PNG d'au plus 64x64 avant d'en faire une texture. */
        icon: x && x.ok && typeof x.favicon === "string" && x.favicon.length <= 65536
          && /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(x.favicon)
          ? x.favicon.slice("data:image/png;base64,".length) : null,
      }));
      return json(res, 200, { ok: true, servers });
    }

    /* Profils de HUD (Defaut, PvP, Practice, Perso) depuis l'editeur en jeu. */
    if (req.method === "GET" && url.pathname === "/v1/hud/profiles") {
      if (!jetonValide(req.headers["x-evergreen-local"])) {
        store.stats.rejected++;
        return json(res, 401, { error: "jeton local invalide" });
      }
      if (!onProfilsHud) return json(res, 501, { error: "aucun launcher a l'ecoute" });
      let l;
      try { l = await onProfilsHud(); } catch { return json(res, 502, { error: "indisponible" }); }
      const profiles = (l && Array.isArray(l.profiles) ? l.profiles : [])
        .filter((n) => typeof n === "string" && n.length <= 64).slice(0, 50);
      return json(res, 200, { ok: true, active: l && typeof l.active === "string" ? l.active : null, profiles });
    }

    if (req.method === "POST" && url.pathname === "/v1/hud/profile") {
      if (!jetonValide(req.headers["x-evergreen-local"])) {
        store.stats.rejected++;
        return json(res, 401, { error: "jeton local invalide" });
      }
      if (!onProfilHud) return json(res, 501, { error: "aucun launcher a l'ecoute" });
      let body;
      try {
        body = objetJson(await readBody(req, 1024));
      } catch (e) {
        if (e && e.tooLarge) return json(res, 413, { error: "corps trop volumineux" });
        return json(res, 400, { error: "corps illisible" });
      }
      const action = body.action === "apply" || body.action === "save" ? body.action : null;
      const nom = typeof body.name === "string" ? body.name : "";
      if (!action) return json(res, 400, { error: "action invalide" });
      if (!nom || nom.length > 64) return json(res, 400, { error: "nom invalide" });
      let r;
      try { r = await onProfilHud(action, nom); } catch { return json(res, 502, { error: "indisponible" }); }
      if (!r || !r.ok) return json(res, 400, { error: String((r && r.error) || "refuse").slice(0, 120) });
      return json(res, 200, { ok: true, name: r.nom });
    }

    if (req.method === "GET" && url.pathname === "/v1/shaders") {
      if (!jetonValide(req.headers["x-evergreen-local"])) {
        store.stats.rejected++;
        return json(res, 401, { error: "jeton local invalide" });
      }
      if (!onShaders) return json(res, 501, { error: "aucun launcher a l'ecoute" });

      let etat;
      try {
        etat = await onShaders();
      } catch (e) {
        log.warn("Etat des shaders indisponible : " + (e && e.message));
        return json(res, 502, { error: "indisponible" });
      }

      /* On ne recopie pas l'etat complet : il porte les chemins absolus du
         dossier de jeu et du dossier de packs. Le jeu n'a besoin que des noms
         et de ce qui est actif — transmettre le reste elargirait sans raison
         ce qu'un jeton local vole revelerait de la machine. */
      const packs = (etat && Array.isArray(etat.packs) ? etat.packs : [])
        .map((p) => ({ name: String(p && p.name || "") }))
        .filter((p) => p.name.length > 0);
      const courant = (etat && etat.current) || {};

      return json(res, 200, {
        ok: true,
        packs,
        enabled: courant.enabled === true,
        pack: courant.enabled === true ? (courant.pack || null) : null,
        installe: !!(etat && etat.installed),
      });
    }

    if (req.method === "POST" && url.pathname === "/v1/settings/shader") {
      if (!jetonValide(req.headers["x-evergreen-local"])) {
        store.stats.rejected++;
        return json(res, 401, { error: "jeton local invalide" });
      }
      if (!onShaderChoix) return json(res, 501, { error: "aucun launcher a l'ecoute" });

      let body;
      try {
        body = objetJson(await readBody(req, 4096));
      } catch (e) {
        if (e && e.tooLarge) return json(res, 413, { error: "corps trop volumineux" });
        return json(res, 400, { error: "corps illisible" });
      }

      /* `pack: null` eteint les shaders — c'est un choix valide, pas une
         absence de choix. On distingue donc null d'un nom vide. */
      let pack = null;
      if (body.pack !== null && body.pack !== undefined) {
        if (typeof body.pack !== "string") return json(res, 400, { error: "pack invalide" });
        pack = body.pack.trim();
        /* Un nom de pack est un nom de dossier : jamais un chemin. Sans ce
           garde, « ../../ » choisirait un dossier hors des packs. */
        if (!pack || pack.length > 120 || /[\\/]|\.\./.test(pack)) {
          return json(res, 400, { error: "pack invalide" });
        }
      }

      const r = await onShaderChoix(pack);
      if (!r || r.ok !== true) {
        return json(res, 400, { error: (r && r.error) || "refuse" });
      }
      return json(res, 200, { ok: true, pack, enabled: pack !== null });
    }

    /* --- Ajout d'un serveur, demande depuis l'ecran multijoueur en jeu --- */
    if (req.method === "POST" && url.pathname === "/v1/settings/server") {
      if (!jetonValide(req.headers["x-evergreen-local"])) {
        store.stats.rejected++;
        return json(res, 401, { error: "jeton local invalide" });
      }
      if (!onServeur) {
        return json(res, 501, { error: "aucun launcher a l'ecoute" });
      }

      let body;
      try {
        body = objetJson(await readBody(req, 4096));
      } catch (e) {
        if (e && e.tooLarge) return json(res, 413, { error: "corps trop volumineux" });
        return json(res, 400, { error: "corps illisible" });
      }

      /* Forme seulement : la validation d'adresse qui fait autorite est
         celle du launcher (parseServerAddress), la meme que pour l'onglet
         Serveurs. La refaire ici en plus court reviendrait a tenir deux
         regles qui divergeraient. */
      const adresse = typeof body.address === "string" ? body.address.trim() : "";
      if (!adresse || adresse.length > 120) {
        return json(res, 400, { error: "adresse invalide" });
      }

      const r = await onServeur(adresse);
      if (!r || r.ok !== true) {
        return json(res, 400, { error: (r && r.error) || "refuse" });
      }
      return json(res, 200, { ok: true, address: adresse, deja: r.deja === true });
    }

    /* --- Retrait d'un serveur, demande depuis l'ecran multijoueur en jeu ---
       Meme garde que l'ajout : la route ECRIT dans le config.json du
       launcher, donc jeton obligatoire. On ne retire que ce qui est dans la
       liste ; le launcher en decide, la route ne fait que transmettre. */
    if (req.method === "POST" && url.pathname === "/v1/settings/server/remove") {
      if (!jetonValide(req.headers["x-evergreen-local"])) {
        store.stats.rejected++;
        return json(res, 401, { error: "jeton local invalide" });
      }
      if (!onServeurRetrait) {
        return json(res, 501, { error: "aucun launcher a l'ecoute" });
      }

      let body;
      try {
        body = objetJson(await readBody(req, 4096));
      } catch (e) {
        if (e && e.tooLarge) return json(res, 413, { error: "corps trop volumineux" });
        return json(res, 400, { error: "corps illisible" });
      }

      const adresse = typeof body.address === "string" ? body.address.trim() : "";
      if (!adresse || adresse.length > 120) {
        return json(res, 400, { error: "adresse invalide" });
      }

      const r = await onServeurRetrait(adresse);
      if (!r || r.ok !== true) {
        return json(res, 400, { error: (r && r.error) || "refuse" });
      }
      return json(res, 200, { ok: true, address: adresse });
    }

    json(res, 404, { error: "route inconnue" });
  }

  const sweeper = setInterval(() => {
    const n = store.sweep();
    limiter.sweep();
    if (n) log.info(`Presence : ${n} session(s) expiree(s), ${store.size} restante(s)`);
  }, SWEEP_MS);

  // Sans unref, le minuteur maintient le processus en vie et un arret propre
  // reste bloque indefiniment.
  if (sweeper.unref) sweeper.unref();

  server.on("close", () => clearInterval(sweeper));

  return { server, store, limiter };
}

/* `readBody` est exportee pour une seule raison : eprouver qu'une requete
   interrompue libere bien son gestionnaire. Le cas ne se fabrique pas depuis
   l'exterieur — il faut emettre `close` sans `end`. */
module.exports = { createApi, PresenceStore, RateLimiter, TTL_MS, readBody };

/* Lancement direct : node api/server.js */
if (require.main === module) {
  const port = Number(process.env.PORT) || 8787;

  /* Bouclage par defaut, comme core/LocalApi.js — et pour la meme raison :
     cette API n'authentifie personne. Ecouter sur toutes les interfaces
     ouvrait un service anonyme sur le reseau de l'utilisateur, alors que
     LocalApi prenait soin de ne pas le faire.

     HOST reste ouvert pour un deploiement volontaire (conteneur, machine
     dediee), ou l'exposition est un choix et non une surprise. */
  const host = process.env.HOST || "127.0.0.1";
  const { server } = createApi();
  server.listen(port, host, () => {
    console.log(`API EverGreen sur ${host}:${port} — aucune base de donnees, memoire seule`);
    if (host !== "127.0.0.1") {
      console.warn("ATTENTION : cette API n'authentifie personne et ecoute hors du bouclage.");
    }
  });
}
