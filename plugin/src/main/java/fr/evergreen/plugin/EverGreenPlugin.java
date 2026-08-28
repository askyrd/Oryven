package fr.evergreen.plugin;

import org.bukkit.Bukkit;
import org.bukkit.entity.Player;
import org.bukkit.event.EventHandler;
import org.bukkit.event.Listener;
import org.bukkit.event.player.PlayerJoinEvent;
import org.bukkit.event.player.PlayerQuitEvent;
import org.bukkit.plugin.java.JavaPlugin;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Collection;
import java.util.HashSet;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.logging.Level;

/**
 * EverGreenPlugin — relais entre un serveur Paper et l'API de presence.
 *
 * ------------------------------------------------------------------------
 * A quoi sert ce plugin, puisque le client sait interroger l'API seul
 * ------------------------------------------------------------------------
 *
 * Le mod client peut effectivement se passer de ce plugin : il connait les
 * joueurs de sa liste et peut demander directement a l'API lesquels sont
 * annonces. Le plugin apporte trois choses que le client ne peut pas obtenir
 * autrement.
 *
 * D'abord, la charge. Sur un serveur de deux cents joueurs, deux cents
 * clients interrogeant l'API toutes les vingt secondes font six cents
 * requetes par minute. Le plugin en fait trois, et diffuse le resultat.
 *
 * Ensuite, l'accord sur l'adresse. Un meme serveur est joignable par
 * plusieurs noms — jouer.exemple.fr, mc.exemple.fr, l'adresse IP. Deux
 * joueurs connectes par des noms differents n'apparaissent pas sur le meme
 * serveur du point de vue de l'API. Le plugin, lui, connait l'identite reelle
 * du serveur et l'impose.
 *
 * Enfin, la portee. Un client derriere un reseau filtre peut ne pas joindre
 * l'API alors que le serveur, lui, y arrive.
 *
 * ------------------------------------------------------------------------
 * Ce que le plugin ne fait pas
 * ------------------------------------------------------------------------
 *
 * Il ne verifie pas qu'un joueur utilise reellement EverGreen : l'API
 * n'authentifie personne, elle enregistre des declarations. Le plugin relaie
 * donc « qui s'est annonce », rien de plus. Ne rien faire dependre de cette
 * information au-dela d'une decoration.
 */
public class EverGreenPlugin extends JavaPlugin implements Listener {

    /** Canal de diffusion vers les clients EverGreen. */
    public static final String CHANNEL = "evergreen:presence";

    /** Periode de synchronisation, en battements de serveur (20 = 1 seconde). */
    private static final long SYNC_TICKS = 20L * 15;

    private HttpClient http;
    private String endpoint;
    private String serverAddress;
    private boolean enabledSync = true;

    /** Derniere liste connue des porteurs de badge. */
    private final Set<UUID> badged = ConcurrentHashMap.newKeySet();

    private int consecutiveFailures = 0;
    private boolean degraded = false;

    /** Controle de licence, ou null s'il n'a pas pu etre active. */
    private LicenceGuard garde = null;

    /* ------------------------------------------------------------------ */

    @Override
    public void onEnable() {
        saveDefaultConfig();

        endpoint = PresenceCodec.trimSlash(getConfig().getString("api.endpoint", "http://localhost:8787"));
        serverAddress = getConfig().getString("server.address", "");
        enabledSync = getConfig().getBoolean("api.enabled", true);

        if (serverAddress == null || serverAddress.isBlank()) {
            // Sans adresse declaree, l'API ne peut pas regrouper les joueurs
            // de ce serveur. Mieux vaut le dire clairement que de tourner en
            // silence sans rien produire.
            getLogger().warning(
                "server.address n'est pas renseigne dans config.yml — "
                + "les joueurs ne seront regroupes sur aucun serveur.");
        }

        http = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(5))
            .followRedirects(HttpClient.Redirect.NEVER)
            .build();

        getServer().getMessenger().registerOutgoingPluginChannel(this, CHANNEL);

        /* Controle de licence a l'entree.
         *
         * Desactive par defaut : un plugin qui se met a refuser des joueurs
         * des sa premiere installation, avant que la cle ne soit posee,
         * fermerait le serveur sans prevenir. On l'allume explicitement,
         * une fois `licence.server_key` renseignee. */
        if (getConfig().getBoolean("licence.enabled", false)) {
            String cle = getConfig().getString("licence.server_key", "");

            /* online-mode est la condition SANS LAQUELLE rien de ce qui suit
             * ne vaut. Le controle repose entierement sur l'UUID ; or en
             * mode hors-ligne, Minecraft ne le recoit pas de Mojang, il le
             * DERIVE du pseudo. N'importe qui se connectant sous le pseudo
             * d'un joueur licencie obtient donc son UUID, et avec lui son
             * acces — sans rien casser, sans rien modifier, en tapant un nom.
             *
             * C'est exactement le « crack » le plus simple qui soit. On
             * refuse donc de demarrer le controle plutot que de le faire
             * croire actif : un garde qu'on peut franchir en changeant de
             * pseudo est pire qu'une absence de garde, parce qu'on cesse de
             * surveiller. */
            if (!getServer().getOnlineMode()) {
                getLogger().severe(
                    "===============================================================");
                getLogger().severe(
                    "CONTROLE DE LICENCE NON ACTIVE : le serveur tourne en "
                    + "online-mode: false.");
                getLogger().severe(
                    "Dans ce mode l'UUID d'un joueur est derive de son pseudo et non "
                    + "fourni par Mojang : il suffit de se connecter sous le pseudo "
                    + "d'un joueur licencie pour heriter de son acces.");
                getLogger().severe(
                    "Passe online-mode a true dans server.properties, puis redemarre.");
                getLogger().severe(
                    "===============================================================");
            } else if (cle == null || cle.isBlank()) {
                getLogger().severe(
                    "licence.enabled est vrai mais licence.server_key est vide — "
                    + "controle d'acces NON active. Pose la cle, puis recharge.");
            } else {
                boolean strict = getConfig().getBoolean("licence.strict", true);
                long cacheSec = getConfig().getLong("licence.cache_seconds", 300L);
                long graceSec = getConfig().getLong("licence.grace_seconds", 900L);

                /* Adresse du relais : https exige, sauf sur le bouclage.
                 *
                 * En clair, le verdict circule en clair : qui se place sur
                 * le chemin reseau repond « autorise » a la place du relais.
                 * La signature HMAC rattrape deja ce cas — mais un reglage
                 * qui expose gratuitement n'a aucune raison d'etre accepte
                 * en silence, et la defense en profondeur commence par ne
                 * pas ouvrir la premiere porte. */
                String hote = endpoint.replaceFirst("^https?://", "").replaceFirst("[:/].*$", "");
                boolean bouclage = hote.equals("127.0.0.1") || hote.equals("localhost")
                                || hote.equals("::1") || hote.equals("[::1]");
                if (!endpoint.startsWith("https://") && !bouclage) {
                    getLogger().severe(
                        "===============================================================");
                    getLogger().severe(
                        "CONTROLE DE LICENCE NON ACTIVE : api.endpoint n'est pas en https "
                        + "(" + endpoint + ").");
                    getLogger().severe(
                        "Un verdict qui circule en clair peut etre remplace par quiconque "
                        + "se trouve sur le chemin reseau.");
                    getLogger().severe(
                        "Passe l'adresse en https://, puis recharge.");
                    getLogger().severe(
                        "===============================================================");
                } else {

                garde = new LicenceGuard(getLogger(), http, endpoint, cle, strict,
                                         cacheSec, graceSec);
                getServer().getPluginManager().registerEvents(garde, this);

                /* Revoir les joueurs DEJA connectes, periodiquement.
                 *
                 * Le controle a l'entree ne dit rien de ce qui suit : un
                 * joueur banni en pleine partie garde son acces jusqu'a ce
                 * qu'il se deconnecte de lui-meme — c'est-a-dire jamais, s'il
                 * comprend l'interet de rester. Cette tache le rattrape.
                 *
                 * Meme periode que le cache : plus court n'apporterait rien
                 * (les verdicts memorises seraient resservis), plus long
                 * allongerait le sursis. */
                long periodeTicks = Math.max(20L * 30, 20L * cacheSec);
                getServer().getScheduler().runTaskTimerAsynchronously(
                    this, this::revoirConnectes, periodeTicks, periodeTicks);

                getLogger().info("Controle de licence actif ("
                    + (strict ? "strict" : "souple") + ", revue toutes les "
                    + (periodeTicks / 20) + " s, grace de " + graceSec + " s, "
                    + "verdicts signes).");
                }
            }
        } else {
            getLogger().warning(
                "Controle de licence DESACTIVE (licence.enabled: false) — "
                + "n'importe quel compte Minecraft peut rejoindre ce serveur.");
        }

        if (enabledSync) {
            // Tache asynchrone : une requete HTTP dans le fil principal
            // bloque le serveur entier pendant toute la latence. Sur un
            // serveur charge, quelques centaines de millisecondes suffisent
            // a faire chuter le nombre de battements par seconde.
            getServer().getScheduler().runTaskTimerAsynchronously(
                this, this::sync, SYNC_TICKS, SYNC_TICKS);
        }

        getLogger().info("EverGreen actif — API " + endpoint
            + (enabledSync ? "" : " (synchronisation desactivee)"));
    }

    /**
     * Revoit les joueurs deja connectes et expulse ceux qui n'ont plus le
     * droit d'etre la.
     *
     * Sans elle, le controle d'entree ne couvre que l'instant de la
     * connexion : bannir un joueur en pleine partie ne produit rien tant
     * qu'il ne se deconnecte pas — et quelqu'un qui vient d'etre banni a
     * toutes les raisons de rester connecte le plus longtemps possible.
     *
     * Tourne hors du fil principal, comme la synchronisation : chaque joueur
     * peut couter un appel reseau, et bloquer le fil principal le temps de
     * les enchainer figerait le serveur pour tout le monde.
     */
    private void revoirConnectes() {
        if (garde == null) return;

        /* Une seule requete pour tout le monde, au lieu d'une par joueur.

           Ce n'etait pas qu'une depense inutile : toutes ces requetes
           partaient de la meme adresse — celle du serveur — et l'ecretage du
           relais compte par adresse. Au-dela d'une soixantaine par minute,
           la revue se faisait refuser ses propres appels, et chacun coutait
           une ecriture dans un quota quotidien partage par tout le service.
           Voir LicenceGuard.revoirTous. */
        java.util.List<java.util.UUID> presents = new java.util.ArrayList<java.util.UUID>();
        java.util.Map<java.util.UUID, Player> parUuid = new java.util.HashMap<java.util.UUID, Player>();
        for (Player p : getServer().getOnlinePlayers()) {
            if (p == null || p.getUniqueId() == null || !p.isOnline()) continue;
            presents.add(p.getUniqueId());
            parUuid.put(p.getUniqueId(), p);
        }
        if (presents.isEmpty()) return;

        java.util.Map<java.util.UUID, LicenceGuard.Verdict> verdicts = garde.revoirTous(presents);

        for (java.util.Map.Entry<java.util.UUID, LicenceGuard.Verdict> e : verdicts.entrySet()) {
            LicenceGuard.Verdict v = e.getValue();
            /* Un verdict absent de la carte n'est pas un refus : c'est un
               verdict qu'on n'a pas pu etablir. On ne touche pas au joueur —
               la revue suivante retentera. */
            if (v == null || v.autorise) continue;

            final Player cible = parUuid.get(e.getKey());
            if (cible == null || !cible.isOnline()) continue;
            final String motif = v.motif;

            /* L'expulsion DOIT repasser par le fil principal : toucher a
               l'etat d'un joueur depuis un autre fil est precisement le
               genre de chose qui corrompt le serveur au lieu de l'aider. */
            getServer().getScheduler().runTask(this, new Runnable() {
                public void run() {
                    if (cible.isOnline()) {
                        cible.kickPlayer(motif != null ? motif
                            : "Ton acces EverGreen n'est plus valide.");
                    }
                }
            });

            getLogger().info("Joueur expulse apres revue : " + cible.getName());
        }
    }

    @Override
    public void onDisable() {
        getServer().getScheduler().cancelTasks(this);
        getServer().getMessenger().unregisterOutgoingPluginChannel(this);
        badged.clear();
        getLogger().info("EverGreen arrete.");
    }

    /* ------------------------------------------------------------------ */
    /* Evenements                                                          */
    /* ------------------------------------------------------------------ */

    @EventHandler
    public void onJoin(PlayerJoinEvent event) {
        Player player = event.getPlayer();
        if (player == null) return;

        // Le nouvel arrivant recoit tout de suite l'etat connu, sans attendre
        // la prochaine synchronisation : sinon sa liste reste sans reperes
        // pendant un quart de minute.
        sendTo(player, badged);
    }

    @EventHandler
    public void onQuit(PlayerQuitEvent event) {
        Player player = event.getPlayer();
        if (player == null || player.getUniqueId() == null) return;
        badged.remove(player.getUniqueId());
    }

    /* ------------------------------------------------------------------ */
    /* Synchronisation                                                     */
    /* ------------------------------------------------------------------ */

    /**
     * Demande a l'API lesquels des joueurs connectes sont annonces, puis
     * diffuse le resultat.
     *
     * Execute hors du fil principal.
     */
    private void sync() {
        try {
            Collection<? extends Player> online = getServer().getOnlinePlayers();
            if (online == null || online.isEmpty()) {
                if (!badged.isEmpty()) badged.clear();
                return;
            }

            java.util.List<UUID> ids = new java.util.ArrayList<>();
            for (Player p : online) {
                if (p != null && p.getUniqueId() != null) ids.add(p.getUniqueId());
            }
            if (ids.isEmpty()) return;
            String body = PresenceCodec.buildCheckBody(ids, 500);

            HttpRequest request = HttpRequest.newBuilder(URI.create(endpoint + "/v1/check"))
                .timeout(Duration.ofSeconds(6))
                .header("content-type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(body))
                .build();

            HttpResponse<String> response =
                http.send(request, HttpResponse.BodyHandlers.ofString());

            if (response.statusCode() != 200) {
                noteFailure("reponse " + response.statusCode());
                return;
            }

            Set<UUID> fresh = PresenceCodec.toUuids(
                PresenceCodec.extractUsers(response.body()));

            boolean changed = !fresh.equals(badged);
            badged.clear();
            badged.addAll(fresh);
            noteSuccess();

            // On ne diffuse qu'en cas de changement : reemettre une liste
            // identique toutes les quinze secondes a deux cents clients
            // consomme de la bande passante pour rien.
            if (changed) broadcast();

        } catch (Exception e) {
            noteFailure(e.getClass().getSimpleName());
        }
    }

    private void broadcast() {
        Collection<? extends Player> online = getServer().getOnlinePlayers();
        if (online == null) return;
        for (Player p : online) {
            if (p != null && p.isOnline()) sendTo(p, badged);
        }
    }

    /**
     * Envoie la liste sur le canal du plugin.
     *
     * Format : les UUID separes par des virgules, en UTF-8. Volontairement
     * trivial — un format binaire compact ferait gagner quelques octets et
     * couterait un encodeur et un decodeur a maintenir des deux cotes.
     */
    private void sendTo(Player player, Set<UUID> uuids) {
        try {
            player.sendPluginMessage(this, CHANNEL,
                PresenceCodec.encodeBroadcast(uuids));
        } catch (Exception e) {
            // Un joueur qui se deconnecte pendant la diffusion fait echouer
            // l'envoi. Sans consequence, et sans interet dans le journal.
        }
    }

    /* ------------------------------------------------------------------ */


    private void noteSuccess() {
        consecutiveFailures = 0;
        if (degraded) {
            degraded = false;
            getLogger().info("API EverGreen de nouveau joignable.");
        }
    }

    /**
     * Le journal ne recoit qu'une ligne au passage en degrade.
     *
     * Une API injoignable produirait sinon un avertissement toutes les
     * quinze secondes, soit des milliers de lignes par nuit.
     */
    private void noteFailure(String reason) {
        consecutiveFailures++;
        if (consecutiveFailures == 3 && !degraded) {
            degraded = true;
            badged.clear();
            broadcast();
            getLogger().log(Level.WARNING,
                "API EverGreen injoignable (" + reason + ") — reperes retires.");
        }
    }

    /* Accesseurs de lecture, pour d'eventuelles extensions. */
    public Set<UUID> getBadged() {
        return java.util.Collections.unmodifiableSet(badged);
    }

    public boolean isDegraded() {
        return degraded;
    }
}
