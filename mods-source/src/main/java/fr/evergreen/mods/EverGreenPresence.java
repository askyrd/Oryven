package fr.evergreen.mods;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.network.PlayerListEntry;
import net.minecraft.client.network.ServerInfo;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Collection;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

/**
 * Presence EverGreen : qui, autour de nous, utilise le meme launcher.
 *
 * ------------------------------------------------------------------------
 * Fonctionnement
 * ------------------------------------------------------------------------
 *
 * Deux mouvements, tous deux vers l'API :
 *
 *   1. On s'annonce. Le launcher a deja pu le faire, mais l'annonce expire au
 *      bout de quatre-vingt-dix secondes cote serveur ; il faut donc la
 *      renouveler tant que la partie dure.
 *
 *   2. On demande, pour les joueurs visibles dans la liste, lesquels sont
 *      annonces. La reponse alimente le badge.
 *
 * Tout se fait hors du fil principal. Une requete reseau dans la boucle de
 * rendu gele le jeu pendant toute la latence, et une API lente ou injoignable
 * rendrait Minecraft injouable — ce serait un remede pire que le mal pour une
 * simple icone.
 *
 * ------------------------------------------------------------------------
 * Ce que le badge ne prouve pas
 * ------------------------------------------------------------------------
 *
 * L'API n'authentifie personne : quiconque sait former une requete peut
 * s'annoncer sans utiliser EverGreen. Le badge indique donc « ce joueur s'est
 * annonce », pas « ce joueur utilise EverGreen ». La distinction est sans
 * consequence pour une decoration ; elle interdit en revanche d'en faire
 * dependre quoi que ce soit d'autre.
 *
 * ------------------------------------------------------------------------
 * Portage 1.21 -> 1.8.9
 * ------------------------------------------------------------------------
 *
 * java.net.http.HttpClient (le client de la 1.21) est apparu en Java 11 :
 * absent du JDK 8 que --release 8 impose (voir build.gradle), quel que soit
 * le JDK utilise pour compiler. Remplace ici par java.net.HttpURLConnection,
 * disponible depuis les tout premiers JDK.
 *
 * La reception des diffusions du plugin (EverGreenNetworking, canal
 * PayloadTypeRegistry/CustomPayload, API introduite en 1.20.5) n'est pas
 * portee : c'etait deja documente comme une pure optimisation — « si aucune
 * diffusion n'arrive, le client continue simplement d'interroger l'API
 * lui-meme ». Ce fichier utilise directement ce chemin de repli, seul chemin
 * desormais : l'economie de requetes se perd, la fonction reste entiere.
 */
public final class EverGreenPresence {

    /* Renouvellement de l'annonce. Le relais oublie au bout de
       PRESENCE_TTL_SEC = 330 s (site/plugins/oryven/src/Noyau/Relais.php) : les deux
       valeurs doivent rester d'accord.

       C'etait 45 s pour un TTL de 90 s. Chaque annonce est une ecriture
       dans Cloudflare KV, plafonnee a environ mille par jour sur le plan
       gratuit — et le launcher annonce lui aussi, en parallele. Le quota
       d'une journee partait donc en six heures de jeu a un seul joueur. */
    /* Doit rester d'accord avec PRESENCE_TTL_SEC (900 s) et
       PRESENCE_REFRESH_MS dans site/plugins/oryven/src/Noyau/Relais.php, et avec
       RENEW_MS dans core/ApiManager.js. Chaque annonce est une ecriture
       Cloudflare KV, dont le plan gratuit plafonne a un millier par jour ;
       le relais ignore desormais une annonce identique et recente, si bien
       que le launcher et le mod ne coutent plus qu'une ecriture par periode
       a eux deux. */
    /* 20/12/2026 : 45 s, comme en 1.21. A 300 s, un joueur qui rejoignait un
       serveur apres le demarrage du jeu (la premiere annonce, a 3 s, tombait
       au menu : pas de serveur, donc rien d'envoye) restait invisible pour les
       autres pendant cinq minutes. Le relais ignore une annonce identique et
       recente : la cadence ne coute presque rien. */
    private static final long ANNOUNCE_SEC = 45;

    /* Rafraichissement de la liste des porteurs de badge.

       C'etait 20 s, et c'etait la depense la plus lourde de tout le
       systeme — la seule dont le cout croisse au CARRE du nombre de
       joueurs. Chaque client demande la liste entiere des joueurs du
       serveur, et le relais fait une lecture KV par UUID demande : avec P
       joueurs, ce sont P clients qui demandent P UUID, soit P² lectures
       par tour. A vingt joueurs, les 100 000 lectures quotidiennes du plan
       gratuit partaient en une heure et demie.

       Le relais met desormais ces lectures en cache (voir presenceVue),
       ce qui casse la quadratique a lui seul. Cette valeur reste relevee
       parce que les deux protections doivent tenir separement : le cache
       vit dans un isolat que Cloudflare peut recycler a tout moment.

       Ce qu'on y perd : un badge peut mettre une minute a apparaitre.
       C'est une icone a cote d'un pseudo. */
    private static final long REFRESH_SEC = 20;

    private static final int TIMEOUT_MS = 6000;

    /** Au-dela, on n'interroge pas : la requete deviendrait volumineuse. */
    private static final int MAX_QUERY = 400;

    private static final Set<UUID> badged = ConcurrentHashMap.newKeySet();

    /**
     * Ce joueur utilise-t-il Oryven Client ? Lui-meme, toujours ; les autres,
     * s'ils se sont annonces au relais. Lue par le fil de rendu : aucune
     * requete, une simple lecture d'ensemble.
     */
    public static boolean isBadged(UUID uuid) {
        if (uuid == null) return false;
        if (badged.contains(uuid)) return true;
        try {
            MinecraftClient client = MinecraftClient.getInstance();
            return client != null && client.player != null
                && uuid.equals(client.player.getGameProfile().getId());
        } catch (Throwable t) {
            return false;
        }
    }

    /* Ce que portent les autres joueurs, par UUID.
     *
     * Meme canal que le badge, donc meme cadence et meme cout : la reponse de
     * /v1/check porte desormais les deux. Ouvrir une seconde route aurait
     * double le cout KV pour une donnee qui voyage avec les memes joueurs, au
     * meme moment.
     *
     * ConcurrentHashMap : ecrite par le fil de presence, lue par le fil de
     * rendu a chaque image. */
    private static final java.util.concurrent.ConcurrentHashMap<UUID, java.util.List<String>> portes =
        new java.util.concurrent.ConcurrentHashMap<UUID, java.util.List<String>>();

    private static ScheduledExecutorService pool;
    private static String endpoint;
    private static volatile boolean degraded = false;
    private static volatile int consecutiveFailures = 0;

    private EverGreenPresence() {
    }

    /* ------------------------------------------------------------------ */

    public static void start(String apiBase) {
        if (pool != null) return;
        if (apiBase == null || apiBase.trim().isEmpty()) {
            EverGreenModsEntrypoint.LOGGER.info("Aucune adresse d'API — badge desactive.");
            return;
        }

        String base = apiBase.trim();
        if (!isAcceptable(base)) {
            // Ce qui part d'ici, c'est l'UUID, le pseudo et le serveur
            // courant du joueur. Le launcher filtre deja cette adresse a
            // l'ecriture, mais config.json est un fichier ordinaire : rien
            // n'empeche de l'editer a la main, ou un autre programme de le
            // faire. On refuse donc une seconde fois, la ou la donnee part
            // vraiment.
            EverGreenModsEntrypoint.LOGGER.warn(
                "Adresse d'API refusee (https attendu hors bouclage) — badge desactive.");
            return;
        }

        endpoint = base.endsWith("/") ? base.substring(0, base.length() - 1) : base;

        // Fil unique et demon : le jeu doit pouvoir se fermer sans attendre
        // qu'une requete en cours se termine.
        pool = Executors.newSingleThreadScheduledExecutor(new java.util.concurrent.ThreadFactory() {
            public Thread newThread(Runnable r) {
                Thread t = new Thread(r, "evergreen-presence");
                t.setDaemon(true);
                return t;
            }
        });

        pool.scheduleWithFixedDelay(new Runnable() { public void run() { try { announce(); } catch (Throwable ignored) { } } },
            3, ANNOUNCE_SEC, TimeUnit.SECONDS);
        /* Une Error qui sort d un battement (StackOverflowError de Gson 2.2.4 sur
           un JSON tres imbrique venu du relais) annulerait la tache pour la
           session : on la retient ici, le battement suivant repart. */
        pool.scheduleWithFixedDelay(new Runnable() { public void run() { try { refresh(); } catch (Throwable ignored) { } } },
            6, REFRESH_SEC, TimeUnit.SECONDS);

        EverGreenModsEntrypoint.LOGGER.info("Presence Oryven active sur " + endpoint);
    }

    /**
     * L'adresse est-elle sure pour y envoyer l'identite du joueur ?
     *
     * https partout, sauf sur le bouclage ou http est admis : l'API locale
     * du launcher (core/LocalApi.js) ecoute en http sur 127.0.0.1 et son
     * trafic ne quitte jamais la machine. Meme regle que celle appliquee a
     * l'ecriture cote launcher — les deux doivent rester d'accord.
     */
    static boolean isAcceptable(String base) {
        /* Deleguee a AdresseLocale : la version precedente decoupait la
           chaine a la main et coupait au premier ':', si bien que
           « http://127.0.0.1:8787@evil.example.com » lui paraissait pointer
           sur 127.0.0.1 alors que Java y lit l'hote evil.example.com. */
        return AdresseLocale.estRelaisAcceptable(base);
    }

    /**
     * Identifiant de la piece que ce joueur porte a cet emplacement, ou null.
     *
     * Appelee depuis le fil de rendu, pour chaque joueur visible et a chaque
     * image : elle ne doit ni allouer, ni bloquer, ni toucher au reseau. Elle
     * se contente de lire une carte deja remplie par le fil de presence.
     */
    public static String wornBy(UUID uuid, String slot) {
        if (uuid == null || slot == null) return null;
        java.util.List<String> ids = portes.get(uuid);
        if (ids == null) return null;

        for (int i = 0; i < ids.size(); i++) {
            String id = ids.get(i);
            CosmeticLibrary.Piece p = CosmeticLibrary.piece(id);
            if (p != null && slot.equals(p.slot)) return id;
        }
        return null;
    }

    /* ------------------------------------------------------------------ */

/** Adresse du serveur courant, ou null en solo. */
    private static String currentServer() {
        MinecraftClient client = MinecraftClient.getInstance();
        if (client == null) return null;
        ServerInfo info = client.getCurrentServerEntry();
        if (info != null && info.address != null && !info.address.trim().isEmpty()) return info.address;
        /* Le launcher lance le jeu avec « --server » : le jeu n'a alors AUCUNE fiche de serveur
           (voir ServerListMixin), et on croyait toujours etre en solo — ni annonce, ni badge, ni
           cosmetiques des autres. On lit donc l'adresse de la connexion elle-meme. */
        try {
            if (client.isInSingleplayer() || client.getNetworkHandler() == null) return null;
            net.minecraft.network.ClientConnection c = client.getNetworkHandler().getClientConnection();
            if (c == null || c.isLocal()) return null;
            java.net.SocketAddress a = c.getAddress();
            if (!(a instanceof java.net.InetSocketAddress)) return null;
            java.net.InetSocketAddress isa = (java.net.InetSocketAddress) a;
            String h = isa.getHostString();
            if (h == null || h.trim().isEmpty()) return null;
            return isa.getPort() == 25565 || isa.getPort() <= 0 ? h : h + ":" + isa.getPort();
        } catch (Throwable e) {
            return null;
        }
    }

    private static void announce() {
        try {
            MinecraftClient client = MinecraftClient.getInstance();
            if (client == null || client.player == null) return;

            String server = currentServer();
            if (server == null) { trace("annonce : pas de serveur courant (menu ou solo)"); return; }

            UUID self = client.player.getGameProfile().getId();
            String name = client.player.getGameProfile().getName();
            if (self == null || name == null) return;

            /* Les identifiants de ce qu'on porte, et rien d'autre. Le relais
               les resout dans son catalogue et verifie qu'ils sont possedes ;
               lui envoyer le style ou le chemin de texture ne servirait a rien
               et donnerait a un client modifie de quoi mentir. */
            StringBuilder cos = new StringBuilder("[");
            java.util.List<String> ids = CosmeticState.equippedIds();
            for (int i = 0; i < ids.size(); i++) {
                if (i > 0) cos.append(',');
                cos.append('"').append(escape(ids.get(i))).append('"');
            }
            cos.append(']');

            String payload = "{\"uuid\":\"" + self + "\",\"name\":\"" + escape(name)
                           + "\",\"version\":\"1.8.9\",\"server\":\"" + escape(server)
                           + "\",\"cos\":" + cos + "}";

            final String rep = post("/v1/presence", payload);
            trace("annonce -> " + (rep == null ? "REFUSEE (code != 200)" : "ok") + ", serveur=" + server
                + ", jeton=" + (ModManager.presenceToken().isEmpty() ? "ABSENT" : "present")
                + ", cosmetiques=" + ids.size());
            noteSuccess();

        } catch (Exception e) {
            trace("annonce ECHEC : " + cause(e));
            noteFailure("annonce", e);
        }
    }

    /**
     * UUID des joueurs de la liste, copies sur le fil client.
     *
     * Renvoie null si le fil client n'a pas repondu a temps (chargement,
     * deconnexion) : on retentera au prochain battement.
     */
    private static java.util.List<UUID> instantaneJoueurs(final MinecraftClient client) {
        try {
            return client.execute(new java.util.concurrent.Callable<java.util.List<UUID>>() {
                public java.util.List<UUID> call() {
                    java.util.List<UUID> out = new java.util.ArrayList<UUID>();
                    if (client.getNetworkHandler() == null) return out;
                    Collection<PlayerListEntry> entries = client.getNetworkHandler().getPlayerList();
                    if (entries == null) return out;
                    for (PlayerListEntry e : entries) {
                        if (out.size() >= MAX_QUERY) break;
                        if (e.getProfile() == null || e.getProfile().getId() == null) continue;
                        out.add(e.getProfile().getId());
                    }
                    return out;
                }
            }).get(5, TimeUnit.SECONDS);
        } catch (Exception e) {
            return null;
        }
    }

    private static void refresh() {
        try {
            MinecraftClient client = MinecraftClient.getInstance();
            if (client == null || client.getNetworkHandler() == null) return;
            if (currentServer() == null) { badged.clear(); return; }

            /* getPlayerList() est la vue d'une HashMap que le fil client
               modifie a chaque paquet de liste des joueurs : la parcourir
               d'ici levait des ConcurrentModificationException. On en prend
               donc un instantane SUR le fil client, et on attend la copie. */
            java.util.List<UUID> uuids = instantaneJoueurs(client);
            if (uuids == null || uuids.isEmpty()) return;

            /* Le relais ne lit que LOT_CHECK identifiants par appel
               (Relais::PRESENCE_CHECK_MAX) et ignore le reste en silence :
               sur un serveur de plus de cent joueurs, les suivants n'avaient
               jamais ni badge ni cosmetiques. On decoupe, comme le plugin. */
            Set<UUID> fresh = new HashSet<UUID>();
            java.util.Set<UUID> vus = new HashSet<UUID>();
            boolean cosmetiquesServis = false;
            for (int debut = 0; debut < uuids.size(); debut += LOT_CHECK) {
                java.util.List<UUID> lot = uuids.subList(debut, Math.min(uuids.size(), debut + LOT_CHECK));
                if (lireLot(lot, fresh, vus)) cosmetiquesServis = true;
            }

            // Un joueur qui n'est plus annonce perd ses cosmetiques, sinon
            // la carte grossirait a chaque joueur croise de la partie.
            if (cosmetiquesServis) portes.keySet().retainAll(vus);

            // Remplacement en bloc : un vidage suivi d'un remplissage ferait
            // clignoter tous les badges pendant l'intervalle, puisque le fil
            // de rendu lit cet ensemble en continu.
            badged.retainAll(fresh);
            badged.addAll(fresh);
            trace("lecture : " + uuids.size() + " joueurs demandes, " + fresh.size()
                + " avec Oryven, " + portes.size() + " avec cosmetiques");
            noteSuccess();

        } catch (Exception e) {
            trace("lecture ECHEC : " + cause(e));
            noteFailure("interrogation", e);
        }
    }

    /** Identifiants par appel a /v1/check : Relais::PRESENCE_CHECK_MAX. */
    private static final int LOT_CHECK = 100;

    /**
     * Interroge le relais pour un lot, et verse la reponse dans `fresh`
     * (badges) et `portes` (cosmetiques, dont les UUID vont dans `vus`).
     *
     * @return vrai si la reponse portait le bloc des cosmetiques
     */
    private static boolean lireLot(java.util.List<UUID> lot, Set<UUID> fresh,
                                   java.util.Set<UUID> vus) throws IOException {
        StringBuilder sb = new StringBuilder("{\"uuids\":[");
        int n = 0;
        for (UUID id : lot) {
            if (n > 0) sb.append(',');
            sb.append('"').append(id).append('"');
            n++;
        }
        sb.append("]}");
        if (n == 0) return false;

        String body = post("/v1/check", sb.toString());
        if (body == null) throw new IOException("reponse vide ou refusee par le relais");

        {
            // Gson 2.2.4 (celui que la 1.8.9 embarque) n'a ni parseString()
            // statique ni keySet() — meme forme que ModManager.loadConfig().
            JsonObject root = new JsonParser().parse(body).getAsJsonObject();
            if (root.has("users") && root.get("users").isJsonArray()) {
                com.google.gson.JsonArray users = root.getAsJsonArray("users");
                for (int i = 0; i < users.size(); i++) {
                    try {
                        fresh.add(UUID.fromString(users.get(i).getAsString()));
                    } catch (RuntimeException ignored) {
                        // Une entree malformee cote serveur ne doit pas
                        // vider la liste entiere.
                    }
                }
            }

            /* Les cosmetiques portes, s'ils sont servis. Un relais anterieur a
               cette version n'envoie pas ce bloc : on ne dessine alors rien
               pour les autres, ce qui est le comportement d'avant. */
            if (root.has("cosmetics") && root.get("cosmetics").isJsonObject()) {
                JsonObject cos = root.getAsJsonObject("cosmetics");

                for (Map.Entry<String, com.google.gson.JsonElement> e : cos.entrySet()) {
                    try {
                        if (!e.getValue().isJsonArray()) continue;
                        UUID u = UUID.fromString(e.getKey());
                        com.google.gson.JsonArray arr = e.getValue().getAsJsonArray();

                        java.util.List<String> ids = new java.util.ArrayList<String>(arr.size());
                        for (int i = 0; i < arr.size(); i++) ids.add(arr.get(i).getAsString());

                        portes.put(u, java.util.Collections.unmodifiableList(ids));
                        vus.add(u);
                    } catch (RuntimeException ignored) {
                        // Une entree malformee ne doit pas vider la carte entiere.
                    }
                }
                return true;
            }
            return false;
        }
    }

    /**
     * POST JSON minimal via HttpURLConnection.
     *
     * Renvoie le corps de la reponse si le code est 200, null sinon (ou en
     * cas d'echec de connexion). java.net.http.HttpClient, utilise par la
     * version 1.21, est absent du JDK 8 impose par --release 8.
     */
    private static String post(String path, String jsonBody) throws IOException {
        HttpURLConnection conn = (HttpURLConnection) new URL(endpoint + path).openConnection();
        try {
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(TIMEOUT_MS);
            conn.setReadTimeout(TIMEOUT_MS);
            conn.setDoOutput(true);
            conn.setInstanceFollowRedirects(false);
            conn.setRequestProperty("content-type", "application/json; charset=utf-8");
            /* Le relais refuse l'annonce sans ce jeton. Absent — launcher
               anterieur, ou session hors-ligne — on envoie quand meme :
               l'API locale, elle, n'en demande pas, et c'est elle qui sert
               de repli. Le badge est perdu, jamais la partie. */
            String jeton = ModManager.presenceToken();
            if (jeton != null && !jeton.isEmpty()) {
                conn.setRequestProperty("X-EverGreen-Presence", jeton);
            }

            byte[] data = jsonBody.getBytes(StandardCharsets.UTF_8);
            OutputStream out = conn.getOutputStream();
            try {
                out.write(data);
            } finally {
                out.close();
            }

            int code = conn.getResponseCode();
            if (code != 200) return null;

            InputStream in = conn.getInputStream();
            try {
                return readAll(in);
            } finally {
                in.close();
            }
        } finally {
            conn.disconnect();
        }
    }

    /**
     * Plafond d'une reponse du relais, en caracteres.
     *
     * Une reponse legitime a /v1/check tient en quelques dizaines de
     * kilo-octets (MAX_QUERY joueurs et leurs pieces). Sans plafond, un
     * relais usurpe qui « goutte » des octets sans jamais fermer remplissait
     * la memoire du jeu jusqu'a l'OutOfMemoryError : le delai de lecture est
     * compte par appel read(), il ne borne pas la duree totale. Mesure faite
     * sur ce lecteur, sous -Xmx64m, avant correction.
     */
    static final int CORPS_MAX = 1 << 20;

    static String readAll(InputStream in) throws IOException {
        BufferedReader reader = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8));
        StringBuilder sb = new StringBuilder();
        char[] tampon = new char[4096];
        int n;
        while ((n = reader.read(tampon)) != -1) {
            if (sb.length() + n > CORPS_MAX) {
                throw new IOException("reponse du relais au-dela de " + CORPS_MAX + " caracteres");
            }
            sb.append(tampon, 0, n);
        }
        return sb.toString();
    }

    private static String escape(String s) {
        /* Les caracteres de controle (un retour a la ligne dans une adresse
           de serveur, par exemple) rendaient le JSON invalide : le relais
           refusait alors l'annonce, en silence. */
        StringBuilder sb = new StringBuilder(s.length() + 8);
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '\\' || c == '"') sb.append('\\').append(c);
            else if (c < 0x20) sb.append(String.format("\\u%04x", (int) c));
            else sb.append(c);
        }
        return sb.toString();
    }

    /**
     * Trace de diagnostic : evergreen/presence.log dans le dossier du jeu.
     * Une ligne par annonce et par lecture, bornee a ~60 Ko. Aucun jeton n'y
     * est ecrit, seulement des comptes et des codes de reponse.
     */
    static void trace(String ligne) {
        try {
            MinecraftClient client = MinecraftClient.getInstance();
            if (client == null || client.runDirectory == null) return;
            java.io.File dossier = new java.io.File(client.runDirectory, "evergreen");
            if (!dossier.isDirectory() && !dossier.mkdirs()) return;
            java.io.File f = new java.io.File(dossier, "presence.log");
            if (f.length() > 60000) { if (!f.delete()) return; }
            java.io.Writer w = new java.io.OutputStreamWriter(new java.io.FileOutputStream(f, true), StandardCharsets.UTF_8);
            try {
                w.write(new java.text.SimpleDateFormat("HH:mm:ss").format(new java.util.Date()) + " " + ligne + "\n");
            } finally {
                w.close();
            }
        } catch (Throwable t) {
            /* Le diagnostic ne doit jamais gener le jeu : on se tait si le disque refuse. */
            consecutiveFailures = consecutiveFailures;
        }
    }

    private static void noteSuccess() {
        consecutiveFailures = 0;
        degraded = false;
    }

    /**
     * Marque le service comme degrade apres plusieurs echecs.
     *
     * Le journal ne recoit qu'une ligne au passage en degrade : une API
     * injoignable produirait sinon une erreur toutes les vingt secondes
     * pendant toute la partie.
     */
    private static void noteFailure(String phase, Exception e) {
        consecutiveFailures++;
        if (consecutiveFailures == 3 && !degraded) {
            degraded = true;
            badged.clear();
            EverGreenModsEntrypoint.LOGGER.warn(
                "Presence Oryven indisponible (" + phase + ") — badges masques."
                + " Cause : " + cause(e));
        }
    }

    /**
     * De quoi diagnostiquer, en une ligne.
     *
     * `noteFailure` recevait deja cette exception et ne l'ecrivait nulle
     * part : le journal annoncait « presence indisponible » sans jamais dire
     * si c'etait un delai depasse, un refus du relais, un nom introuvable ou
     * un certificat. Sans la cause, la seule facon d'avancer est de deviner,
     * et un garde qui se tait coute plus cher qu'un garde absent — on le
     * croit en train de surveiller.
     *
     * Pas de pile d'appels : ce message sort une seule fois par episode de
     * degradation, et quarante lignes dans le journal du jeu couteraient
     * plus en lisibilite qu'elles ne rapportent. Le nom de la classe, le
     * message, et la cause racine si elle differe, suffisent a savoir ou
     * regarder.
     *
     * Rien de secret ne peut passer par la : le jeton de presence voyage
     * dans un en-tete, pas dans l'URL, et l'URL est deja journalisee en
     * clair au demarrage.
     */
    private static String cause(Exception e) {
        if (e == null) return "reponse vide ou refusee par le relais";

        final StringBuilder sb = new StringBuilder();
        sb.append(e.getClass().getSimpleName());
        if (e.getMessage() != null && e.getMessage().length() > 0) {
            sb.append(" : ").append(e.getMessage());
        }

        /* La cause racine, quand elle differe : un echec reseau arrive
           presque toujours emballe, et c'est le dernier maillon qui dit
           quoi faire. La boucle se garde d'un cycle, qui existe. */
        Throwable racine = e;
        while (racine.getCause() != null && racine.getCause() != racine) {
            racine = racine.getCause();
        }
        if (racine != e) {
            sb.append(" (cause : ").append(racine.getClass().getSimpleName());
            if (racine.getMessage() != null && racine.getMessage().length() > 0) {
                sb.append(" : ").append(racine.getMessage());
            }
            sb.append(')');
        }
        return sb.toString();
    }}
