package fr.evergreen.mods;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.network.PlayerListEntry;
import net.minecraft.client.network.ServerInfo;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.Collection;
import java.util.HashSet;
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
 * L'annonce est authentifiee ; l'interrogation ne l'est pas
 * ------------------------------------------------------------------------
 *
 * S'annoncer exige le jeton de presence (`X-EverGreen-Presence`), frappe par
 * le relais pour une identite deja prouvee chez Mojang : sans lui, la route
 * repond 401. Interroger, en revanche, est ouvert — la reponse ne dit que
 * qui est annonce, et le badge est une decoration.
 *
 * Ce paragraphe affirmait le contraire : « l'API n'authentifie personne,
 * quiconque sait former une requete peut s'annoncer ». C'etait vrai de
 * l'API locale du launcher (api/server.js), qui n'exige toujours rien ; ce
 * n'est pas vrai du relais partage, qui est l'adresse reellement utilisee
 * (`apiEndpoint`, ecrit par le launcher). Et le code suivait le texte : il
 * n'envoyait aucun jeton.
 *
 * Le badge indique « ce joueur s'est annonce avec une identite Mojang
 * prouvee ». Il n'indique pas que le jeu tourne sous EverGreen : le
 * launcher s'annonce aussi, de son cote, tant qu'il est ouvert.
 */
public final class EverGreenPresence {

    /** Renouvellement de l'annonce. Le serveur oublie au bout de 90 s. */
    private static final long ANNOUNCE_SEC = 45;

    /** Rafraichissement de la liste des porteurs de badge. */
    private static final long REFRESH_SEC = 20;

    private static final Duration TIMEOUT = Duration.ofSeconds(6);

    /** Au-dela, on n'interroge pas : la requete deviendrait volumineuse. */
    private static final int MAX_QUERY = 400;

    /** Identifiants par appel a /v1/check : Relais::PRESENCE_CHECK_MAX. */
    private static final int LOT_CHECK = 100;

    private static final Set<UUID> badged = ConcurrentHashMap.newKeySet();

    /**
     * Ce joueur utilise-t-il Oryven Client ? Lui-meme, toujours ; les autres,
     * s'ils se sont annonces au relais. Lue par le fil de rendu : une lecture
     * d'ensemble, sans reseau.
     */
    public static boolean isBadged(UUID uuid) {
        if (uuid == null) return false;
        if (badged.contains(uuid)) return true;
        try {
            MinecraftClient client = MinecraftClient.getInstance();
            return client != null && client.player != null
                && uuid.equals(client.player.getGameProfile().id());
        } catch (Throwable t) {
            return false;
        }
    }

    /* Ce que portent les autres joueurs, par UUID.
     *
     * ConcurrentHashMap : ecrite par le fil de presence, lue par le fil de
     * RENDU a chaque image. Une HashMap ordinaire s'y corromprait
     * silencieusement, et le symptome — un plantage au milieu d'une partie,
     * loin d'ici — serait indiagnostiquable. */
    private static final java.util.concurrent.ConcurrentHashMap<UUID, java.util.List<String>> portes =
        new java.util.concurrent.ConcurrentHashMap<>();

    private static ScheduledExecutorService pool;
    private static HttpClient http;
    private static String endpoint;
    private static volatile boolean degraded = false;
    private static volatile int consecutiveFailures = 0;

    private EverGreenPresence() {
    }

    /* ------------------------------------------------------------------ */

    public static void start(String apiBase) {
        if (pool != null) return;
        if (apiBase == null || apiBase.isBlank()) {
            EverGreenModsEntrypoint.LOGGER.info("Aucune adresse d'API — badge desactive.");
            return;
        }

        endpoint = apiBase.endsWith("/") ? apiBase.substring(0, apiBase.length() - 1) : apiBase;

        http = HttpClient.newBuilder()
            .connectTimeout(TIMEOUT)
            .followRedirects(HttpClient.Redirect.NEVER)
            .build();

        // Fil unique et demon : le jeu doit pouvoir se fermer sans attendre
        // qu'une requete en cours se termine.
        pool = Executors.newSingleThreadScheduledExecutor(r -> {
            Thread t = new Thread(r, "evergreen-presence");
            t.setDaemon(true);
            return t;
        });

        /* Une Error qui sortirait d'un battement annulerait la tache pour
           toute la session (c'est le contrat de scheduleWithFixedDelay) :
           on la retient ici, le battement suivant repart. */
        pool.scheduleWithFixedDelay(() -> { try { announce(); } catch (Throwable ignored) { } },
            3, ANNOUNCE_SEC, TimeUnit.SECONDS);
        pool.scheduleWithFixedDelay(() -> { try { refresh(); } catch (Throwable ignored) { } },
            6, REFRESH_SEC, TimeUnit.SECONDS);

        EverGreenModsEntrypoint.LOGGER.info("Presence Oryven active sur {}", endpoint);
    }

    /**
     * Recoit une liste diffusee par le plugin du serveur.
     *
     * Remplacement en bloc plutot que vidage puis remplissage : le fil de
     * rendu lit cet ensemble en continu, et un vidage intermediaire ferait
     * clignoter tous les reperes.
     */
    public static void acceptBroadcast(Set<UUID> fresh) {
        if (fresh == null) return;
        badged.retainAll(fresh);
        badged.addAll(fresh);
        noteSuccess();
    }

    /* Le prefixe d'un identifiant de cosmetique donne son emplacement.
     *
     * Ensemble FERME, jamais un decoupage libre. Les identifiants arrivent du
     * reseau, donc d'un joueur qui peut en annoncer n'importe lequel ; s'en
     * servir pour construire un chemin de texture ouvrirait une traversee de
     * repertoire. Ici l'identifiant ne sert qu'a decider OUI ou NON : il est
     * reconnu et l'on dessine la texture posee par le launcher, ou il ne
     * l'est pas et l'on ne fait rien.
     *
     * Les emplacements absents de cette table ne sont pas rendus sur AUTRUI :
     * les nommer ici les ferait chercher pour rien. C'est le cas du viseur,
     * qui n'existe que sur son propre ecran, et de l'emote, dont ce canal ne
     * saurait pas porter le declenchement — il annonce un etat toutes les
     * quarante-cinq secondes, pas un geste. */
    private static final java.util.Map<String, String> SLOT_PAR_PREFIXE =
        java.util.Map.ofEntries(
            java.util.Map.entry("capesart", "cape"),
            java.util.Map.entry("capesanim", "cape"),
            java.util.Map.entry("wings", "back"),
            java.util.Map.entry("hats", "hat"),
            java.util.Map.entry("nametags", "nametag"),
            /* Les effets a particules. Ils etaient absents de cette table, et
               le commentaire disait qu'ils ne sont pas rendus en jeu — vrai
               au moment ou il a ete ecrit. Depuis, l'aura, la trainee et les
               empreintes le sont, et le halo, le compagnon et l'animation
               viennent de l'etre : sans leur prefixe ici, ils ne
               s'affichaient que sur SOI, jamais sur les autres joueurs. */
            java.util.Map.entry("particles", "aura"),
            java.util.Map.entry("trails", "trail"),
            java.util.Map.entry("footsteps", "footstep"),
            java.util.Map.entry("halos", "head"),
            java.util.Map.entry("pets", "pet"),
            java.util.Map.entry("animations", "animation"),
            /* L'emote : son DECLENCHEMENT passe desormais par EmoteReseau ;
               ce canal-ci n'en donne que le style. Sans ce prefixe,
               wornBy(…, "emote") rendait toujours null et l'emote d'un
               autre joueur ne s'affichait jamais. */
            java.util.Map.entry("emotes", "emote"));

    /**
     * L'identifiant du cosmetique que ce joueur porte a cet emplacement.
     *
     * @return l'identifiant, ou null s'il ne porte rien de reconnu la
     */
    public static String wornBy(UUID uuid, String slot) {
        if (uuid == null || slot == null) return null;
        java.util.List<String> ids = portes.get(uuid);
        if (ids == null) return null;

        for (String id : ids) {
            if (id == null) continue;
            int p = id.indexOf('.');
            if (p <= 0) continue;
            if (slot.equals(SLOT_PAR_PREFIXE.get(id.substring(0, p)))) return id;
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
            net.minecraft.network.ClientConnection c = client.getNetworkHandler().getConnection();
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
            if (server == null) return;   // solo : rien a annoncer

            UUID self = client.player.getGameProfile().id();
            String name = client.player.getGameProfile().name();
            if (self == null || name == null) return;

            /* Ce que le joueur porte, en identifiants seuls.

               Ce champ manquait. Le relais ne redistribue aux autres joueurs
               que ce que l'annonce lui a donne : sans `cos`, un joueur en
               1.21 ne montrait jamais rien a personne, alors que l'ecran de
               la boutique lui disait sa cape equipee. */
            StringBuilder cos = new StringBuilder("[");
            java.util.List<String> ids = CosmeticState.equippedIds();
            for (int i = 0; i < ids.size(); i++) {
                if (i > 0) cos.append(',');
                cos.append('"').append(escape(ids.get(i))).append('"');
            }
            cos.append(']');

            /* Gson n'expose pas addProperty dans nos declarations minimales ;
               on construit le corps a la main, il reste trivial.

               LA VERSION VIENT DU JEU, pas d'une chaine ecrite ici. Il y
               avait « 1.21.1 » en dur — un reste du portage initial, jamais
               corrige quand l'arbre est passe a la 1.21.11. Chaque joueur de
               cette version etait donc annonce au relais sous une version
               qui n'est pas la sienne, sans que rien ne puisse le signaler :
               une chaine litterale ne se perime pas bruyamment.

               `getGameVersion()` rend exactement ce que le client execute.
               Elle ne peut pas diverger de la version reelle, ce qu'aucune
               constante ne peut promettre. */
            String payload = "{\"uuid\":\"" + self + "\",\"name\":\"" + escape(name)
                           + "\",\"version\":\"" + escape(client.getGameVersion())
                           + "\",\"server\":\"" + escape(server)
                           + "\",\"cos\":" + cos + "}";

            HttpResponse<Void> res = http.send(requete("/v1/presence")
                .POST(HttpRequest.BodyPublishers.ofString(payload)).build(),
                HttpResponse.BodyHandlers.discarding());

            /* Le code de reponse etait JETE. Un 401 — jeton absent, ce qui
               fut le cas de cet arbre depuis son portage — comptait donc
               comme un succes : `noteSuccess()` remettait le compteur a zero,
               le mode degrade ne s'armait jamais, et rien n'entrait dans le
               journal. Une chaine cassee d'un bout a l'autre se presentait en
               bonne sante. `refresh()`, vingt lignes plus bas, verifiait ce
               code depuis toujours. */
            if (res.statusCode() != 200) {
                noteFailure("annonce " + res.statusCode(), null);
                return;
            }
            noteSuccess();

        } catch (Exception e) {
            noteFailure("annonce", e);
        }
    }

    private static void refresh() {
        try {
            /* Un serveur equipe du plugin nous envoie deja la liste des
               BADGES : on ne la remplace donc pas. Mais le plugin ne dit rien
               des COSMETIQUES — on sortait ici sans interroger, et ce que
               portent les autres joueurs n'etait jamais lu sur ces
               serveurs-la. On interroge donc toujours, et seuls les badges
               restent au plugin tant qu'il emet. */
            final boolean plugin = EverGreenNetworking.pluginActive();

            MinecraftClient client = MinecraftClient.getInstance();
            if (client == null || client.getNetworkHandler() == null) return;
            if (currentServer() == null) { badged.clear(); return; }

            java.util.List<UUID> presents = joueursPresents(client);
            if (presents.isEmpty()) return;

            /* Le relais ne lit que LOT_CHECK identifiants par appel
               (Relais::PRESENCE_CHECK_MAX) et ignore le reste en silence :
               sur un serveur de plus de cent joueurs, les suivants n'avaient
               jamais ni badge ni cosmetiques. On decoupe, comme le plugin. */
            Set<UUID> fresh = new HashSet<>();
            java.util.List<JsonObject> reponses = new java.util.ArrayList<>();
            for (int debut = 0; debut < presents.size(); debut += LOT_CHECK) {
                java.util.List<UUID> lot = presents.subList(debut, Math.min(presents.size(), debut + LOT_CHECK));

                StringBuilder sb = new StringBuilder("{\"uuids\":[");
                int n = 0;
                for (UUID id : lot) {
                    if (n > 0) sb.append(',');
                    sb.append('"').append(id).append('"');
                    n++;
                }
                sb.append("]}");
                if (n == 0) continue;

                /* Corps lu en flux et PLAFONNE : voir corpsBorne(). */
                HttpResponse<java.io.InputStream> res = http.send(requete("/v1/check")
                    .POST(HttpRequest.BodyPublishers.ofString(sb.toString())).build(),
                    HttpResponse.BodyHandlers.ofInputStream());
                if (res.statusCode() != 200) {
                    try { res.body().close(); } catch (Exception ignore) { }
                    noteFailure("interrogation " + res.statusCode(), null);
                    return;
                }
                final String corps = corpsBorne(res.body());

                reponses.add(JsonParser.parseString(corps).getAsJsonObject());
                for (String raw : readUsers(corps)) {
                    try {
                        fresh.add(UUID.fromString(raw));
                    } catch (IllegalArgumentException ignored) {
                        // Une entree malformee cote serveur ne doit pas vider
                        // la liste entiere.
                    }
                }
            }

            // Remplacement en bloc : un vidage suivi d'un remplissage ferait
            // clignoter tous les badges pendant l'intervalle, puisque le fil
            // de rendu lit cet ensemble en continu.
            if (!plugin) {
                badged.retainAll(fresh);
                badged.addAll(fresh);
            }

            /* Ce que portent les autres joueurs.
             *
             * Le relais renvoie DEJA ce bloc dans la meme reponse — la 1.8.9
             * le lit depuis longtemps. Cote 1.21, personne ne le lisait, donc
             * aucun cosmetique d'un autre joueur ne pouvait s'afficher : la
             * donnee arrivait et tombait dans le vide.
             *
             * Ouvrir une seconde route aurait double le cout KV pour une
             * information qui voyage avec les memes joueurs, au meme moment. */
            /* `cosmetics`, et non `cos`.

               `cos` est le nom du champ qu'on ENVOIE dans l'annonce ; la
               reponse, elle, s'appelle `cosmetics` (handlePresenceCheck dans
               le worker). Cet arbre lisait le nom de l'aller sur le retour :
               `has("cos")` etait faux a chaque tour, la boucle ne tournait
               jamais, et le commentaire ci-dessus affirmait pourtant que la
               donnee arrivait. Elle arrivait ; c'est la lecture qui ne la
               trouvait pas. La 1.8.9 lit le bon nom depuis le debut. */
            boolean cosmetiquesServis = false;
            for (JsonObject root : reponses) {
                if (!root.has("cosmetics") || !root.get("cosmetics").isJsonObject()) continue;
                cosmetiquesServis = true;
                JsonObject cos = root.getAsJsonObject("cosmetics");
                for (String cle : cos.keySet()) {
                    try {
                        UUID u = UUID.fromString(cle);
                        if (!cos.get(cle).isJsonArray()) continue;
                        var arr = cos.getAsJsonArray(cle);
                        java.util.List<String> ids = new java.util.ArrayList<>(arr.size());
                        for (int i = 0; i < arr.size(); i++) ids.add(arr.get(i).getAsString());
                        portes.put(u, java.util.Collections.unmodifiableList(ids));
                    } catch (RuntimeException ignored) {
                        // Une entree abimee ne doit pas faire perdre les autres.
                    }
                }
            }
            // Les joueurs partis cessent de porter quoi que ce soit.
            if (cosmetiquesServis) portes.keySet().retainAll(fresh);

            noteSuccess();

        } catch (Exception e) {
            noteFailure("interrogation", e);
        }
    }

    /**
     * Les identifiants des joueurs de la liste, releves SUR LE FIL CLIENT.
     *
     * refresh() tourne sur le fil du pool ; la liste du TAB, elle, est
     * modifiee par le fil client a chaque paquet de joueur. La parcourir
     * d'ici levait des ConcurrentModificationException au gre des
     * connexions. On demande donc au client d'en faire une copie, et l'on
     * travaille sur la copie.
     */
    private static java.util.List<UUID> joueursPresents(MinecraftClient client) throws Exception {
        return client.submit(() -> {
            java.util.List<UUID> out = new java.util.ArrayList<>();
            if (client.getNetworkHandler() == null) return out;
            Collection<PlayerListEntry> entries = client.getNetworkHandler().getPlayerList();
            if (entries == null) return out;
            for (PlayerListEntry e : entries) {
                if (out.size() >= MAX_QUERY) break;
                if (e.getProfile() == null || e.getProfile().id() == null) continue;
                out.add(e.getProfile().id());
            }
            return out;
        }).get(5, TimeUnit.SECONDS);
    }

    /**
     * Extrait le tableau "users" de la reponse.
     *
     * Analyse manuelle : nos declarations minimales de Gson n'exposent pas
     * les tableaux, et la reponse a une forme fixe que l'on maitrise
     * puisqu'elle vient de notre propre API.
     */
    private static java.util.List<String> readUsers(String json) {
        java.util.List<String> out = new java.util.ArrayList<>();
        int i = json.indexOf("\"users\"");
        if (i < 0) return out;
        int open = json.indexOf('[', i);
        int close = json.indexOf(']', open);
        if (open < 0 || close < 0) return out;

        for (String part : json.substring(open + 1, close).split(",")) {
            String v = part.trim().replace("\"", "");
            if (!v.isEmpty()) out.add(v);
        }
        return out;
    }

    /**
     * Une requete vers l'API, jeton de presence compris.
     *
     * Pose en UN endroit a dessein : les deux appels construisaient leur
     * requete separement, et l'un des deux a passe des mois sans l'en-tete
     * que le relais exige. Deux endroits qui doivent rester d'accord
     * finissent toujours par diverger en silence.
     *
     * Le jeton est relu a CHAQUE appel : il n'existe qu'apres la connexion
     * Microsoft, donc bien apres start(), et le launcher le renouvelle.
     * Absent — session hors-ligne, launcher plus ancien — on envoie quand
     * meme : l'API locale, elle, n'en demande pas, et c'est elle qui sert de
     * repli. Le badge est perdu, jamais la partie.
     */
    private static HttpRequest.Builder requete(String chemin) {
        HttpRequest.Builder b = HttpRequest.newBuilder(URI.create(endpoint + chemin))
            .timeout(TIMEOUT)
            .header("content-type", "application/json");
        String jeton = ModManager.presenceToken();
        if (jeton != null && !jeton.isEmpty()) b.header("X-EverGreen-Presence", jeton);
        return b;
    }

    /**
     * Plafond d'une reponse du relais, en octets.
     *
     * Une reponse legitime a /v1/check tient en quelques dizaines de
     * kilo-octets. BodyHandlers.ofString() n'a aucune borne, et le delai de
     * la requete ne couvre que l'arrivee des en-tetes : un relais usurpe qui
     * « goutte » un corps sans fin remplissait la memoire du jeu jusqu'a
     * l'OutOfMemoryError. Meme plafond que la 1.8.9 (EverGreenPresence.CORPS_MAX).
     */
    static final int CORPS_MAX = 1 << 20;

    /** Lit un corps de reponse, en refusant tout ce qui depasse CORPS_MAX. */
    static String corpsBorne(java.io.InputStream in) throws java.io.IOException {
        try (in) {
            java.io.ByteArrayOutputStream tout = new java.io.ByteArrayOutputStream();
            byte[] tampon = new byte[8192];
            int n;
            while ((n = in.read(tampon)) != -1) {
                if (tout.size() + n > CORPS_MAX) {
                    throw new java.io.IOException(
                        "reponse du relais au-dela de " + CORPS_MAX + " octets");
                }
                tout.write(tampon, 0, n);
            }
            return tout.toString(java.nio.charset.StandardCharsets.UTF_8);
        }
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
                "Presence Oryven indisponible ({}) — badges masques. Cause : {}",
                phase, cause(e));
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
