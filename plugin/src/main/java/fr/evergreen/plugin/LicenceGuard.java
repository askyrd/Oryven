package fr.evergreen.plugin;

import org.bukkit.event.EventHandler;
import org.bukkit.event.EventPriority;
import org.bukkit.event.Listener;
import org.bukkit.event.player.AsyncPlayerPreLoginEvent;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.logging.Logger;

/**
 * Refuse l'entree aux comptes sans licence EverGreen.
 *
 * ------------------------------------------------------------------------
 * Pourquoi ce controle existe alors que le launcher verifie deja
 * ------------------------------------------------------------------------
 *
 * Parce que le launcher ne garde rien de ce qui compte. Une fois les
 * fichiers du jeu telecharges, n'importe quel autre launcher — l'officiel
 * compris — lance le meme Minecraft et rejoint le meme serveur. Il n'y a
 * meme pas a contourner le controle du launcher : il suffit de ne pas s'en
 * servir.
 *
 * Le serveur est le seul point par lequel un joueur DOIT passer. Un refus
 * prononce ici ne se contourne qu'en compromettant le serveur ou le relais,
 * pas en editant un fichier sur sa propre machine. C'est tout l'ecart entre
 * un controle genant et un controle qui tient.
 *
 * ------------------------------------------------------------------------
 * AsyncPlayerPreLoginEvent, et pas PlayerJoinEvent
 * ------------------------------------------------------------------------
 *
 * Trois raisons, dans l'ordre d'importance :
 *
 *  1. Il se declenche AVANT que le joueur n'entre dans le monde. Refuser
 *     ici, c'est ne jamais le faire apparaitre ; refuser a PlayerJoinEvent,
 *     c'est le faire entrer puis l'expulser — le temps d'un battement, il
 *     est dans le monde, avec tout ce que cela permet.
 *  2. Il tourne hors du fil principal. Une requete reseau dans le fil
 *     principal fige le serveur ENTIER pendant toute la latence : quelques
 *     centaines de millisecondes suffisent a faire chuter les battements
 *     par seconde pour tout le monde.
 *  3. Son UUID vient de la session authentifiee par Mojang (serveur en
 *     ligne), pas d'une valeur choisie par le client.
 *
 * Point a verifier a l'installation : ce controle ne vaut que si le serveur
 * tourne en `online-mode: true`. En mode hors-ligne, l'UUID est derive du
 * pseudo et n'importe qui peut se presenter sous celui d'un joueur
 * licencie — le controle devient alors purement decoratif.
 */
public class LicenceGuard implements Listener {

    private final Logger log;
    private final HttpClient http;
    private final String endpoint;
    private final String serverKey;

    /**
     * Que faire quand le relais ne repond pas.
     *
     * true  : on refuse (rien n'entre sans verification).
     * false : on laisse entrer, avec un avertissement au journal.
     *
     * Choix reel, pas un detail : en strict, une panne du relais ferme le
     * serveur a TOUT LE MONDE, y compris a son exploitant. En souple, une
     * panne devient une fenetre d'acces libre. Le cache attenue les deux —
     * un joueur verifie recemment continue d'entrer sans que le relais soit
     * consulte.
     */
    private final boolean strict;

    /** Verdicts memorises, pour ne pas interroger le relais a chaque entree. */
    private final Map<UUID, Verdict> cache = new ConcurrentHashMap<UUID, Verdict>();
    private final long cacheMs;

    /** Public : la revue periodique, dans EverGreenPlugin, le consulte. */
    public static final class Verdict {
        public final boolean autorise;
        public final String motif;
        final long expire;

        Verdict(boolean autorise, String motif, long expire) {
            this.autorise = autorise;
            this.motif = motif;
            this.expire = expire;
        }
    }

    public LicenceGuard(Logger log, HttpClient http, String endpoint,
                        String serverKey, boolean strict, long cacheSeconds) {
        this.log = log;
        this.http = http;
        this.endpoint = endpoint;
        this.serverKey = serverKey;
        this.strict = strict;
        this.cacheMs = Math.max(0L, cacheSeconds) * 1000L;
    }

    /* ------------------------------------------------------------------ */

    /**
     * Priorite HIGHEST : on se prononce apres les autres greffons.
     *
     * Un plugin de bannissement ou de liste blanche a des raisons plus
     * fortes de refuser que nous, et son message est plus utile au joueur.
     * S'il a deja refuse, on n'ecrase pas sa decision — et on economise un
     * appel reseau au passage.
     */
    @EventHandler(priority = EventPriority.HIGHEST)
    public void onPreLogin(AsyncPlayerPreLoginEvent event) {
        if (event.getLoginResult() != AsyncPlayerPreLoginEvent.Result.ALLOWED) return;

        final UUID uuid = event.getUniqueId();
        if (uuid == null) return;

        Verdict v = verdictPour(uuid);
        if (!v.autorise) {
            event.disallow(AsyncPlayerPreLoginEvent.Result.KICK_OTHER, v.motif);
            log.info("Entree refusee : " + uuid + " — " + v.motif);
        }
    }

    private Verdict verdictPour(UUID uuid) {
        final long maintenant = System.currentTimeMillis();

        Verdict connu = cache.get(uuid);
        if (connu != null && connu.expire > maintenant) return connu;

        Verdict frais = interroger(uuid, maintenant);
        if (frais != null) {
            cache.put(uuid, frais);
            return frais;
        }

        /* Relais injoignable. Un verdict expire vaut mieux qu'un coup de
           des : s'il autorisait, on prolonge plutot que de fermer la porte
           a un joueur legitime pour une panne qui ne le concerne pas. */
        if (connu != null && connu.autorise) {
            log.warning("Relais injoignable — verdict memorise prolonge pour " + uuid);
            return new Verdict(true, null, maintenant + cacheMs);
        }

        if (strict) {
            return new Verdict(false,
                "Verification de licence EverGreen impossible.\n"
                + "Reessaie dans quelques minutes.", 0L);
        }
        log.warning("Relais injoignable — entree autorisee sans verification (mode souple) : " + uuid);
        return new Verdict(true, null, 0L);   // non memorise : a reverifier
    }

    /**
     * Interroge le relais. Renvoie null si la reponse n'est pas exploitable
     * — cas distinct d'un refus, et traite differemment par l'appelant.
     */
    private Verdict interroger(UUID uuid, long maintenant) {
        try {
            HttpRequest req = HttpRequest.newBuilder(URI.create(endpoint + "/v1/access"))
                .timeout(Duration.ofSeconds(5))
                .header("content-type", "application/json")
                .header("X-EverGreen-Server-Key", serverKey)
                .POST(HttpRequest.BodyPublishers.ofString("{\"uuid\":\"" + uuid + "\"}"))
                .build();

            HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() == 401) {
                // Cle absente ou fausse : c'est une erreur de configuration,
                // pas un verdict sur ce joueur. Le dire franchement evite
                // des heures a chercher pourquoi personne ne peut entrer.
                log.severe("Cle de serveur refusee par le relais — verifie licence.server_key "
                         + "dans config.yml et le secret SERVER_KEY du relais.");
                return null;
            }
            if (res.statusCode() != 200) return null;

            String corps = res.body();
            if (corps == null || !champBooleen(corps, "ok")) return null;

            if (champBooleen(corps, "banned")) {
                String motif = champTexte(corps, "motif");
                return new Verdict(false,
                    "Ton compte est banni du serveur EverGreen."
                    + (motif != null && !motif.isEmpty() ? "\nMotif : " + motif : ""),
                    maintenant + cacheMs);
            }

            if (champBooleen(corps, "licensed")) {
                return new Verdict(true, null, maintenant + cacheMs);
            }

            return new Verdict(false,
                "Ce compte n'a pas de licence EverGreen.\n"
                + "Lance le launcher EverGreen pour demander un acces.",
                maintenant + cacheMs);

        } catch (Exception e) {
            return null;
        }
    }

    /* ------------------------------------------------------------------ */
    /* Lecture JSON minimale
     *
     * Le plugin n'embarque aucune bibliotheque JSON, et la reponse a une
     * forme fixe que nous produisons nous-memes (voir handleServerAccess
     * dans le worker). Deux champs booleens et un texte : une dependance
     * entiere pour cela serait disproportionnee.
     * ------------------------------------------------------------------ */

    static boolean champBooleen(String json, String cle) {
        if (json == null) return false;
        int i = json.indexOf("\"" + cle + "\"");
        if (i < 0) return false;
        int deuxPoints = json.indexOf(':', i);
        if (deuxPoints < 0) return false;

        // On lit le premier mot apres les deux-points, sans se laisser
        // arreter par les espaces.
        int j = deuxPoints + 1;
        while (j < json.length() && Character.isWhitespace(json.charAt(j))) j++;
        return json.startsWith("true", j);
    }

    static String champTexte(String json, String cle) {
        if (json == null) return null;
        int i = json.indexOf("\"" + cle + "\"");
        if (i < 0) return null;
        int deuxPoints = json.indexOf(':', i);
        if (deuxPoints < 0) return null;

        int ouvre = json.indexOf('"', deuxPoints);
        if (ouvre < 0) return null;
        int ferme = json.indexOf('"', ouvre + 1);
        if (ferme < 0) return null;
        return json.substring(ouvre + 1, ferme);
    }

    /**
     * Reexamine un joueur deja connecte, SANS consulter le cache.
     *
     * C'est le point entier de la revue periodique : passer par le cache
     * resservirait le verdict qui l'a laisse entrer, et un bannissement
     * prononce entre-temps n'aurait aucun effet avant l'expiration. On
     * interroge donc le relais pour de bon, et on rafraichit le cache au
     * passage.
     *
     * Renvoie null si le relais n'a pas repondu — cas volontairement
     * distinct d'un refus : une panne ne doit pas se traduire par une vague
     * d'expulsions de joueurs parfaitement en regle. L'appelant ne fait rien
     * de null, et la revue suivante retentera.
     */
    public Verdict revoir(UUID uuid) {
        if (uuid == null) return null;

        Verdict frais = interroger(uuid, System.currentTimeMillis());
        if (frais == null) return null;

        cache.put(uuid, frais);
        return frais;
    }

    /** Oublie un verdict — a appeler quand une licence vient de changer. */
    public void oublier(UUID uuid) {
        cache.remove(uuid);
    }

    public void viderCache() {
        cache.clear();
    }
}
