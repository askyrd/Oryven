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
     * Ces trois methodes sont publiques pour une seule raison : ContractTest
     * les exerce directement. C'est deliberé — elles portent la lecture des
     * verdicts, et une erreur d'analyse ici expulse des joueurs en regle.
     * Mieux vaut les rendre atteignables par les tests que les laisser
     * fermees et non couvertes.
     *
     * Le plugin n'embarque aucune bibliotheque JSON, et la reponse a une
     * forme fixe que nous produisons nous-memes (voir handleServerAccess
     * dans le worker). Deux champs booleens et un texte : une dependance
     * entiere pour cela serait disproportionnee.
     * ------------------------------------------------------------------ */

    public static boolean champBooleen(String json, String cle) {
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

    public static String champTexte(String json, String cle) {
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

    /**
     * Revoit toute une liste de joueurs en UNE seule requete.
     *
     * Pourquoi ce n'est pas qu'une optimisation
     * ------------------------------------------------------------------
     *
     * revoir() ne consulte volontairement pas le cache — c'est tout l'objet
     * de la revue periodique, et cela ne doit pas changer : passer par le
     * cache resservirait le verdict qui a laisse le joueur entrer, et un
     * bannissement prononce en pleine partie n'aurait aucun effet avant
     * l'expiration.
     *
     * Mais un appel par joueur, c'etait 288 requetes par joueur et par jour
     * depuis LA MEME adresse — celle du serveur. L'ecretage du relais compte
     * par adresse : au-dela de sa soixantaine par minute, la revue se
     * faisait refuser ses propres requetes, et chacune d'elles coutait au
     * passage une ecriture dans un quota quotidien qui n'en offre qu'un
     * millier pour tout le service.
     *
     * Une requete porte desormais toute la liste. La fraicheur du verdict
     * est identique — aucun cache n'est consulte — pour un cout divise par
     * le nombre de joueurs connectes.
     *
     * Renvoie les verdicts obtenus, indexes par UUID. Un joueur ABSENT de
     * la carte est un joueur dont le verdict n'a pas pu etre etabli : c'est
     * volontairement indistinct d'une panne, et l'appelant ne doit rien en
     * conclure — surtout pas une expulsion.
     */
    public Map<UUID, Verdict> revoirTous(java.util.Collection<UUID> uuids) {
        Map<UUID, Verdict> sortie = new java.util.HashMap<UUID, Verdict>();
        if (uuids == null || uuids.isEmpty()) return sortie;

        final long maintenant = System.currentTimeMillis();

        StringBuilder corps = new StringBuilder("{\"uuids\":[");
        int n = 0;
        for (UUID u : uuids) {
            if (u == null) continue;
            if (n > 0) corps.append(',');
            corps.append('"').append(u).append('"');
            n++;
        }
        corps.append("]}");
        if (n == 0) return sortie;

        String json;
        try {
            HttpRequest req = HttpRequest.newBuilder(URI.create(endpoint + "/v1/access"))
                .timeout(Duration.ofSeconds(10))
                .header("content-type", "application/json")
                .header("X-EverGreen-Server-Key", serverKey)
                .POST(HttpRequest.BodyPublishers.ofString(corps.toString()))
                .build();

            HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() == 401) {
                log.warning("Cle de serveur refusee par le relais — revue periodique sans effet.");
                return sortie;
            }
            if (res.statusCode() != 200) return sortie;
            json = res.body();
        } catch (Exception e) {
            return sortie;
        }

        /* Un relais anterieur a la forme groupee ignore "uuids" et repond au
           singulier. On le detecte a l'absence de "results" et on retombe
           sur les appels unitaires plutot que de croire la revue faite. */
        if (json == null || json.indexOf("\"results\"") < 0) {
            for (UUID u : uuids) {
                Verdict v = revoir(u);
                if (v != null) sortie.put(u, v);
            }
            return sortie;
        }

        for (UUID u : uuids) {
            if (u == null) continue;
            String bloc = blocDe(json, u.toString());
            if (bloc == null) continue;      // absent = verdict non etabli

            Verdict v;
            if (champBooleen(bloc, "banned")) {
                String motif = champTexte(bloc, "motif");
                v = new Verdict(false,
                    "Ton acces a EverGreen a ete revoque."
                    + (motif == null || motif.isEmpty() ? "" : "\n" + motif),
                    maintenant + cacheMs);
            } else if (champBooleen(bloc, "licensed")) {
                v = new Verdict(true, null, maintenant + cacheMs);
            } else {
                v = new Verdict(false,
                    "Ce serveur est reserve aux membres EverGreen.\n"
                    + "Lance le launcher EverGreen pour demander un acces.",
                    maintenant + cacheMs);
            }

            cache.put(u, v);
            sortie.put(u, v);
        }
        return sortie;
    }

    /**
     * Extrait le sous-objet associe a un UUID dans la reponse groupee.
     *
     * Meme raison qu'ailleurs dans ce fichier de ne pas embarquer une
     * bibliotheque JSON : la forme est fixe et c'est nous qui la produisons.
     * On se contente de delimiter les accolades du bloc, en les comptant
     * pour ne pas s'arreter sur une accolade imbriquee.
     */
    public static String blocDe(String json, String uuid) {
        if (json == null) return null;
        int i = json.indexOf("\"" + uuid + "\"");
        if (i < 0) return null;
        int ouvre = json.indexOf('{', i);
        if (ouvre < 0) return null;

        int profondeur = 0;
        for (int j = ouvre; j < json.length(); j++) {
            char c = json.charAt(j);
            if (c == '{') profondeur++;
            else if (c == '}') {
                profondeur--;
                if (profondeur == 0) return json.substring(ouvre, j + 1);
            }
        }
        return null;
    }

    /** Oublie un verdict — a appeler quand une licence vient de changer. */
    public void oublier(UUID uuid) {
        cache.remove(uuid);
    }

    public void viderCache() {
        cache.clear();
    }
}
