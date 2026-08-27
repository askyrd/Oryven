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
            if (cle == null || cle.isBlank()) {
                getLogger().severe(
                    "licence.enabled est vrai mais licence.server_key est vide — "
                    + "controle d'acces NON active. Pose la cle, puis recharge.");
            } else {
                LicenceGuard garde = new LicenceGuard(
                    getLogger(), http, endpoint, cle,
                    getConfig().getBoolean("licence.strict", true),
                    getConfig().getLong("licence.cache_seconds", 300L));
                getServer().getPluginManager().registerEvents(garde, this);
                getLogger().info("Controle de licence actif ("
                    + (getConfig().getBoolean("licence.strict", true) ? "strict" : "souple") + ").");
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
