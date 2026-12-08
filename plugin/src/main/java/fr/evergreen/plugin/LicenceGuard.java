package fr.evergreen.plugin;

import org.bukkit.event.EventHandler;
import org.bukkit.event.EventPriority;
import org.bukkit.event.Listener;
import org.bukkit.event.player.AsyncPlayerPreLoginEvent;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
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

    /**
     * Duree TOTALE pendant laquelle un verdict peut survivre a une panne du
     * relais.
     *
     * Ce plafond ferme le contournement le plus simple qui restait, et le
     * seul qui ne demandait pas de toucher au code : le verdict memorise
     * etait prolonge d'un cache entier A CHAQUE echec, sans limite. Il
     * suffisait donc d'entrer une fois legitimement, puis de couper le
     * serveur du relais — une regle de pare-feu, une ligne dans /etc/hosts,
     * un enregistrement DNS — pour conserver son acces indefiniment. Le
     * controle se sabotait tout seul : plus la panne durait, plus il etait
     * permissif.
     *
     * Desormais la prolongation est comptee depuis la PREMIERE panne
     * observee pour ce joueur, pas depuis la derniere. Passe ce delai, le
     * reglage `strict` reprend la main.
     */
    private final long graceMaxMs;

    /** Premiere panne observee par joueur, pour borner la grace ci-dessus. */
    private final Map<UUID, Long> premiereePanne = new ConcurrentHashMap<UUID, Long>();

    /** Source d'alea des nonces. Reutilisee : SecureRandom est couteux a creer. */
    private final SecureRandom alea = new SecureRandom();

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
                        String serverKey, boolean strict, long cacheSeconds,
                        long graceSeconds) {
        this.log = log;
        this.http = http;
        this.endpoint = endpoint;
        this.serverKey = serverKey;
        this.strict = strict;
        this.cacheMs = Math.max(0L, cacheSeconds) * 1000L;
        this.graceMaxMs = Math.max(0L, graceSeconds) * 1000L;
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
            /* Le cache gardait une entree par compte venu depuis le
               demarrage, sans jamais rien oublier. On purge les verdicts
               perimes des qu'il grossit. */
            if (cache.size() > 2000) {
                cache.entrySet().removeIf(e -> e.getValue().expire <= maintenant);
            }
            cache.put(uuid, frais);
            /* Le relais a repondu : la fenetre de grace repart de zero pour
               la prochaine panne. Sans cet oubli, une panne ancienne
               continuerait de compter contre un joueur des annees plus
               tard. */
            premiereePanne.remove(uuid);
            return frais;
        }

        /* Relais injoignable. Un verdict expire vaut mieux qu'un coup de
           des : s'il autorisait, on prolonge plutot que de fermer la porte a
           un joueur legitime pour une panne qui ne le concerne pas.

           Mais la prolongation est BORNEE, et comptee depuis la premiere
           panne — pas depuis la derniere. Sans cette borne, prolonger a
           chaque echec revenait a offrir un acces perpetuel a qui savait
           couper son serveur du relais, ce qui ne demande ni competence ni
           modification de code. */
        if (connu != null && connu.autorise) {
            Long depuis = premiereePanne.get(uuid);
            if (depuis == null) {
                depuis = Long.valueOf(maintenant);
                premiereePanne.put(uuid, depuis);
            }

            long ecoule = maintenant - depuis.longValue();
            if (ecoule <= graceMaxMs) {
                log.warning("Relais injoignable — verdict prolonge pour " + uuid
                    + " (" + (ecoule / 1000) + " s de grace sur " + (graceMaxMs / 1000) + ")");
                return new Verdict(true, null, maintenant + cacheMs);
            }

            log.warning("Relais injoignable depuis plus de " + (graceMaxMs / 1000)
                + " s — la grace est epuisee pour " + uuid);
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
        final String nonce = nouveauNonce();

        try {
            HttpRequest req = HttpRequest.newBuilder(URI.create(endpoint + "/v1/access"))
                .timeout(Duration.ofSeconds(5))
                .header("content-type", "application/json")
                .header("X-EverGreen-Server-Key", serverKey)
                .POST(HttpRequest.BodyPublishers.ofString(
                    "{\"uuid\":\"" + uuid + "\",\"nonce\":\"" + nonce + "\"}"))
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

            /* Rien n'est cru avant que la signature ne soit verifiee. Un
               echec ici rend null — donc « relais injoignable », jamais
               « autorise ». C'est le sens d'echec qui compte : un verdict
               qu'on ne peut pas authentifier ne vaut pas mieux que pas de
               verdict du tout. */
            if (!verdictAuthentique(corps, nonce, uuid.toString())) {
                log.severe("Verdict REFUSE : signature absente ou invalide pour " + uuid
                    + ". Le relais n'a pas prouve qu'il detient la cle de serveur — "
                    + "adresse detournee, relais perime, ou cle desaccordee.");
                return null;
            }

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
    /* Authenticite du verdict
     *
     * Pourquoi TLS ne suffisait pas.
     *
     * Le plugin croyait tout corps HTTP 200 disant `"licensed": true`. Or
     * l'adresse du relais est un REGLAGE — `api.endpoint` dans config.yml,
     * dont la valeur par defaut est un `http://localhost:8787` en clair.
     * Trois contournements en decoulaient, aucun ne demandant de modifier
     * une ligne de code :
     *
     *   1. pointer l'adresse vers un faux relais qui repond toujours oui ;
     *   2. se placer sur le chemin reseau quand l'adresse est en http ;
     *   3. detourner le DNS de l'hote du relais.
     *
     * Le HMAC deplace la confiance du transport vers la cle de serveur, que
     * ni le relais ni le plugin ne transmettent jamais — elle ne sert qu'a
     * signer et a verifier. Un faux relais peut repondre ce qu'il veut :
     * sans la cle, il ne sait pas produire la signature.
     *
     * Le nonce, lui, interdit le rejeu : un verdict « autorise » capture
     * une fois ne vaut que pour la question qui l'a provoque.
     * ------------------------------------------------------------------ */

    /** Alea a usage unique, joint a la question et reproduit dans la reponse. */
    private String nouveauNonce() {
        byte[] b = new byte[16];
        alea.nextBytes(b);
        StringBuilder sb = new StringBuilder(32);
        for (byte x : b) sb.append(Character.forDigit((x >> 4) & 0xF, 16))
                           .append(Character.forDigit(x & 0xF, 16));
        return sb.toString();
    }

    /**
     * Chaine canonique signee. Doit rester le miroir EXACT de chaineSignee()
     * dans site/plugins/oryven/src/Noyau/Relais.php : un separateur de plus, un ordre
     * different, un booleen ecrit autrement, et plus aucune signature ne
     * concorde — le serveur se fermerait alors a tout le monde.
     */
    public static String chaineSignee(String nonce, String uuid,
                                      boolean licensed, boolean banned, String emisA) {
        return "v1|" + nonce + "|" + uuid + "|"
             + (licensed ? "1" : "0") + "|" + (banned ? "1" : "0") + "|" + emisA;
    }

    /** HMAC-SHA256 en hexadecimal minuscule. */
    public static String hmac(String secret, String message) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            byte[] brut = mac.doFinal(message.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder(64);
            for (byte b : brut) sb.append(Character.forDigit((b >> 4) & 0xF, 16))
                                  .append(Character.forDigit(b & 0xF, 16));
            return sb.toString();
        } catch (Exception e) {
            return "";
        }
    }

    /**
     * Comparaison a duree constante.
     *
     * Une comparaison ordinaire s'arrete au premier caractere different, ce
     * qui laisse fuir la longueur du prefixe correct. Le reseau noie
     * largement cet ecart ici, mais l'ecrire correctement ne coute rien —
     * et c'est le genre de detail qu'on ne revient jamais corriger.
     */
    public static boolean egalConstant(String a, String b) {
        if (a == null || b == null || a.length() != b.length()) return false;
        int diff = 0;
        for (int i = 0; i < a.length(); i++) diff |= a.charAt(i) ^ b.charAt(i);
        return diff == 0;
    }

    /** Age maximal d'un verdict signe. Borne le rejeu si le nonce manquait. */
    private static final long AGE_MAX_MS = 120000L;

    /**
     * Verifie qu'un bloc de verdict porte bien la signature du detenteur de
     * la cle, pour CE nonce et CE joueur.
     *
     * Rend false a la moindre anomalie : signature absente, invalide, ou
     * horodatage trop ancien. L'appelant traite ce false comme une panne du
     * relais, pas comme un refus — mais surtout, jamais comme un accord.
     */
    boolean verdictAuthentique(String bloc, String nonce, String uuid) {
        if (bloc == null || serverKey == null || serverKey.isEmpty()) return false;

        String sig = champTexte(bloc, "sig");
        if (sig == null || sig.isEmpty()) return false;

        String emisA = champNombre(bloc, "emis_a");
        if (emisA == null) return false;

        /* Un verdict trop vieux est refuse meme s'il est correctement signe :
           le nonce couvre deja le rejeu, ceci couvre le cas ou un plugin
           anterieur n'en envoyait pas. */
        try {
            long age = System.currentTimeMillis() - Long.parseLong(emisA);
            if (age > AGE_MAX_MS || age < -AGE_MAX_MS) return false;
        } catch (NumberFormatException e) {
            return false;
        }

        String attendue = hmac(serverKey, chaineSignee(
            nonce, uuid, champBooleen(bloc, "licensed"), champBooleen(bloc, "banned"), emisA));

        return !attendue.isEmpty() && egalConstant(attendue, sig);
    }

    /** Lit un champ numerique brut (non entoure de guillemets). */
    public static String champNombre(String json, String cle) {
        if (json == null) return null;
        int i = json.indexOf("\"" + cle + "\"");
        if (i < 0) return null;
        int deuxPoints = json.indexOf(':', i);
        if (deuxPoints < 0) return null;

        int j = deuxPoints + 1;
        while (j < json.length() && Character.isWhitespace(json.charAt(j))) j++;
        int debut = j;
        while (j < json.length() && (Character.isDigit(json.charAt(j)) || json.charAt(j) == '-')) j++;
        return j > debut ? json.substring(debut, j) : null;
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
        /* Un guillemet echappe (\") dans un motif ne ferme pas la chaine :
           l'ancienne lecture s'y arretait et tronquait le texte. */
        StringBuilder sb = new StringBuilder();
        for (int j = ouvre + 1; j < json.length(); j++) {
            char c = json.charAt(j);
            if (c == '\\' && j + 1 < json.length()) {
                char s = json.charAt(++j);
                if (s == 'n') sb.append('\n');
                else if (s == 't') sb.append('\t');
                else if (s == 'u' && j + 4 < json.length()) {
                    try {
                        sb.append((char) Integer.parseInt(json.substring(j + 1, j + 5), 16));
                        j += 4;
                    } catch (NumberFormatException e) {
                        return null;
                    }
                }
                else sb.append(s);
                continue;
            }
            if (c == '"') return sb.toString();
            sb.append(c);
        }
        return null;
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

        /* Le relais ne lit que ACCESS_LOT_MAX identifiants par appel
           (Relais::ACCESS_LOT_MAX) et ignore le reste : sans decoupage, les
           joueurs au-dela n'etaient jamais revus. Un nonce par lot. */
        java.util.List<UUID> tous = new java.util.ArrayList<UUID>();
        for (UUID u : uuids) {
            if (u != null) tous.add(u);
        }
        for (int debut = 0; debut < tous.size(); debut += ACCESS_LOT_MAX) {
            sortie.putAll(revoirLot(
                tous.subList(debut, Math.min(tous.size(), debut + ACCESS_LOT_MAX))));
        }
        return sortie;
    }

    /** Identifiants par appel a /v1/access : Relais::ACCESS_LOT_MAX. */
    static final int ACCESS_LOT_MAX = 200;

    private Map<UUID, Verdict> revoirLot(java.util.Collection<UUID> uuids) {
        Map<UUID, Verdict> sortie = new java.util.HashMap<UUID, Verdict>();
        if (uuids == null || uuids.isEmpty()) return sortie;

        final long maintenant = System.currentTimeMillis();

        final String nonce = nouveauNonce();

        StringBuilder corps = new StringBuilder("{\"nonce\":\"");
        corps.append(nonce).append("\",\"uuids\":[");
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

            /* Chaque verdict du lot est signe individuellement : un bloc
               qui ne s'authentifie pas est traite comme absent, donc comme
               une panne pour ce joueur-la. On ne se sert jamais d'un
               verdict qu'on ne peut pas attribuer au detenteur de la cle —
               et surtout on n'expulse personne sur cette base. */
            if (!verdictAuthentique(bloc, nonce, u.toString())) {
                log.severe("Verdict de revue REFUSE : signature invalide pour " + u);
                continue;
            }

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
            premiereePanne.remove(u);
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

        /* Une accolade a l'interieur d'une chaine (un motif de bannissement,
           par exemple) ne compte pas : on suit les guillemets, en sautant le
           caractere qui suit chaque antislash d'echappement. */
        int profondeur = 0;
        boolean dansChaine = false;
        for (int j = ouvre; j < json.length(); j++) {
            char c = json.charAt(j);
            if (dansChaine) {
                if (c == '\\') j++;
                else if (c == '"') dansChaine = false;
                continue;
            }
            if (c == '"') dansChaine = true;
            else if (c == '{') profondeur++;
            else if (c == '}') {
                profondeur--;
                if (profondeur == 0) return json.substring(ouvre, j + 1);
            }
        }
        return null;
    }

    /* Oublier un verdict : deux crochets, et aucun appelant aujourd'hui.
     *
     * « A appeler quand une licence vient de changer », disait le commentaire
     * de la premiere. Personne ne l'appelle, et il faut dire pourquoi, sans
     * quoi on les lit comme un branchement oublie.
     *
     * Rien ne peut l'appeler : le plugin n'a aucun moyen d'apprendre qu'une
     * licence a change — le relais ne le previent pas, et plugin.yml ne
     * declare aucune commande a laquelle accrocher un « oublie-le ».
     *
     * Et surtout, rien n'en a BESOIN pour que ce soit correct : un verdict
     * porte sa date de peremption (voir Verdict.expire et le controle en tete
     * de autorise()). Une licence accordee ou revoquee est donc prise en
     * compte au plus tard apres `cacheSeconds`. Ces deux methodes ne
     * gagneraient que le delai, pas l'exactitude.
     *
     * Elles restent parce qu'une commande d'administration — « rends la main
     * a ce joueur tout de suite » — est la suite naturelle, et qu'elle
     * n'aurait alors qu'une ligne a appeler. Si cette suite n'arrive pas,
     * elles sont a retirer : un crochet qui attend trop longtemps finit par
     * ne plus correspondre a ce qu'il accrochait.
     */

    /** Oublie le verdict d'un joueur. Voir le bloc ci-dessus : sans appelant. */
    public void oublier(UUID uuid) {
        cache.remove(uuid);
        premiereePanne.remove(uuid);
    }

    /** Oublie tous les verdicts. Voir le bloc ci-dessus : sans appelant. */
    public void viderCache() {
        cache.clear();
        premiereePanne.clear();
    }
}
