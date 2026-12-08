package fr.evergreen.mods;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;
import java.util.function.Consumer;
import java.util.regex.Pattern;

/**
 * La liste d'amis, vue depuis le jeu.
 *
 * ------------------------------------------------------------------------
 * Pourquoi ca passe par le launcher
 * ------------------------------------------------------------------------
 *
 * Le relais exige le jeton MINECRAFT pour lister les amis — celui qui donne
 * acces au compte Microsoft entier. Le mod ne l'a pas, et ne doit pas
 * l'avoir : il n'est jamais ecrit dans un fichier, justement pour qu'un
 * fichier vole ne donne pas le compte.
 *
 * Le launcher, lui, est authentifie. Il sert donc de relais : le jeu demande
 * a l'API locale, le launcher interroge le vrai relais avec son jeton, et
 * rend une liste reduite — pseudo et UUID, rien d'autre. Les identifiants
 * d'amitie ne traversent jamais : on nomme une PERSONNE, et c'est le
 * launcher qui retrouve la relation dans sa propre liste. Un jeton local
 * vole ne permet donc d'agir que sur les relations reelles du joueur.
 *
 * ------------------------------------------------------------------------
 * Ce qui differe de la 1.8.9
 * ------------------------------------------------------------------------
 *
 * Le fond est identique — meme API locale, memes routes, meme prudence.
 * L'outillage change : HttpURLConnection et des threads nus la-bas, faute de
 * mieux sous Java 8 ; ici java.net.http et un exécuteur unique, qui donnent
 * les memes garanties en trois fois moins de lignes.
 *
 * ------------------------------------------------------------------------
 * Jamais sur le fil de rendu
 * ------------------------------------------------------------------------
 *
 * Un aller-retour reseau de deux secondes y figerait le jeu. Tout passe donc
 * par un fil demon : il ne retient pas la fermeture du jeu, et l'ecran se
 * contente de ranger le resultat dans un champ volatile que son prochain
 * rendu affichera.
 */
public final class AmisEverGreen {

    private static final Duration TIMEOUT = Duration.ofSeconds(4);

    /** Les pseudos Minecraft, et rien d'autre, avant tout envoi. */
    private static final Pattern PSEUDO = Pattern.compile("[A-Za-z0-9_]{3,16}");

    private static final HttpClient HTTP = HttpClient.newBuilder()
        .connectTimeout(TIMEOUT)
        .followRedirects(HttpClient.Redirect.NEVER)
        .build();

    /* Un seul fil, demon : deux chargements lances coup sur coup se suivent
       au lieu de se croiser, et la fermeture du jeu n'attend personne. */
    private static final ExecutorService POOL = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "evergreen-amis");
        t.setDaemon(true);
        return t;
    });

    private AmisEverGreen() {
    }

    /** Un ami, tel que l'ecran l'affiche. */
    public record Ami(String pseudo, String uuid, boolean enLigne) {
    }

    /**
     * Ce que l'ecran affiche, publie d'un bloc.
     *
     * Les demandes recues sont NOMMEES, pas comptees. Un « 2 demandes » sans
     * les noms informe sans permettre d'agir : accepter obligeait a quitter
     * la partie pour ouvrir le launcher.
     */
    public record Resultat(List<Ami> amis, List<String> demandes, String erreur) {
        public int demandesRecues() {
            return demandes == null ? 0 : demandes.size();
        }
    }

    private static Resultat vide(String erreur) {
        return new Resultat(List.of(), List.of(), erreur);
    }

    /* ------------------------------------------------------------------ */

    /**
     * Charge la liste hors du fil de rendu, puis appelle `quandPret`.
     *
     * Le rappel ne tourne PAS sur le fil de rendu : l'appelant doit s'y
     * contenter d'une affectation.
     */
    public static void charger(Consumer<Resultat> quandPret) {
        POOL.execute(() -> {
            Resultat r;
            try {
                r = chargerMaintenant();
            } catch (Throwable e) {
                /* Throwable : une classe absente leve une Error, que personne
                   au-dessus de ce fil ne rattraperait. */
                EverGreenModsEntrypoint.LOGGER.warn("Chargement des amis en echec.", e);
                r = vide("Liste indisponible.");
            }
            quandPret.accept(r);
        });
    }

    private static Resultat chargerMaintenant() {
        final String api = ModManager.localApi();
        final String jeton = ModManager.localToken();
        if (api.isEmpty() || jeton.isEmpty()) {
            return vide("Launcher injoignable — lance le jeu depuis Oryven.");
        }

        String corps;
        try {
            HttpRequest req = HttpRequest.newBuilder(URI.create(api + "/v1/friends"))
                .timeout(TIMEOUT)
                .header("X-EverGreen-Local", jeton)
                .GET()
                .build();
            HttpResponse<String> rep = HTTP.send(req, HttpResponse.BodyHandlers.ofString());

            /* 401 n'est pas une panne : c'est un compte hors ligne. Le dire
               precisement evite de chercher un probleme reseau. */
            if (rep.statusCode() == 401 || rep.statusCode() == 403) {
                return vide("Connecte-toi avec un compte Microsoft dans le launcher.");
            }
            if (rep.statusCode() != 200) {
                return vide("Launcher : HTTP " + rep.statusCode() + ".");
            }
            corps = rep.body();
        } catch (Exception e) {
            return vide("Launcher injoignable.");
        }

        List<String> pseudos = new ArrayList<>();
        List<String> uuids = new ArrayList<>();
        List<String> demandes = new ArrayList<>();
        try {
            JsonObject o = JsonParser.parseString(corps).getAsJsonObject();

            JsonArray liste = o.getAsJsonArray("friends");
            if (liste != null) {
                for (var e : liste) {
                    JsonObject f = e.getAsJsonObject();
                    pseudos.add(f.get("pseudo").getAsString());
                    uuids.add(f.get("uuid").getAsString());
                }
            }

            JsonArray att = o.getAsJsonArray("incoming");
            if (att != null) {
                for (var e : att) {
                    JsonObject d = e.getAsJsonObject();
                    if (d.has("pseudo")) demandes.add(d.get("pseudo").getAsString());
                }
            }
        } catch (RuntimeException e) {
            return vide("Reponse illisible.");
        }

        /* La presence est un PLUS. Si elle echoue, on affiche la liste avec
           tout le monde hors ligne plutot que rien du tout : savoir QUI sont
           mes amis ne depend pas de savoir qui joue. */
        List<String> enLigne = List.of();
        try {
            enLigne = presents(uuids);
        } catch (Throwable e) {
            EverGreenModsEntrypoint.LOGGER.warn("Presence des amis indisponible.", e);
        }

        List<Ami> amis = new ArrayList<>();
        for (int i = 0; i < pseudos.size(); i++) {
            amis.add(new Ami(pseudos.get(i), uuids.get(i),
                enLigne.contains(uuids.get(i).toLowerCase(Locale.ROOT))));
        }
        return new Resultat(amis, demandes, null);
    }

    /**
     * Les UUID presents, d'apres le relais partage.
     *
     * Source distincte a dessein : savoir qui sont mes amis demande mon
     * identite, savoir qui joue n'est qu'une consultation.
     */
    private static List<String> presents(List<String> uuids) {
        List<String> out = new ArrayList<>();
        if (uuids.isEmpty()) return out;

        String api = ModManager.apiEndpoint();
        if (api == null || api.isEmpty()) return out;

        if (!AdresseLocale.estRelaisAcceptable(api)) return out;
        if (api.endsWith("/")) api = api.substring(0, api.length() - 1);

        /* Le relais ne lit que 100 identifiants par appel
           (Relais::PRESENCE_CHECK_MAX) et ignore le reste : avec plus de
           cent amis (le plafond est a 300), les suivants paraissaient
           toujours hors ligne. On decoupe. */
        for (int debut = 0; debut < uuids.size(); debut += 100) {
            presentsLot(api, uuids.subList(debut, Math.min(uuids.size(), debut + 100)), out);
        }
        return out;
    }

    private static void presentsLot(String api, List<String> uuids, List<String> out) {
        StringBuilder corps = new StringBuilder("{\"uuids\":[");
        for (int i = 0; i < uuids.size(); i++) {
            if (i > 0) corps.append(',');
            corps.append('"').append(uuids.get(i).replace("\"", "").replace("\\", "")).append('"');
        }
        corps.append("]}");

        try {
            HttpRequest req = HttpRequest.newBuilder(URI.create(api + "/v1/check"))
                .timeout(TIMEOUT)
                .header("content-type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(corps.toString()))
                .build();
            /* Le relais est DISTANT : corps plafonne, comme pour la presence
               (EverGreenPresence.corpsBorne). */
            HttpResponse<java.io.InputStream> rep =
                HTTP.send(req, HttpResponse.BodyHandlers.ofInputStream());
            if (rep.statusCode() != 200) {
                rep.body().close();
                return;
            }

            JsonArray users = JsonParser.parseString(EverGreenPresence.corpsBorne(rep.body()))
                .getAsJsonObject().getAsJsonArray("users");
            if (users != null) {
                for (var e : users) out.add(e.getAsString().toLowerCase(Locale.ROOT));
            }
        } catch (Exception ignore) {
            /* Reponse inattendue ou relais muet : personne en ligne plutot
               qu'une liste perdue. */
        }
    }

    /* ------------------------------------------------------------------ */
    /* Agir sur ses relations, sans quitter la partie                      */
    /* ------------------------------------------------------------------ */

    public static void demander(String pseudo, Consumer<String> quand) {
        agir("/v1/friends/request", pseudo, null, quand);
    }

    public static void repondre(String pseudo, String action, Consumer<String> quand) {
        agir("/v1/friends/respond", pseudo, action, quand);
    }

    public static void retirer(String pseudo, Consumer<String> quand) {
        agir("/v1/friends/remove", pseudo, null, quand);
    }

    /**
     * Envoie l'action au launcher, hors du fil de rendu.
     *
     * @param quand recoit null si tout va bien, sinon un message affichable
     */
    private static void agir(String chemin, String pseudo, String action,
                             Consumer<String> quand) {
        final String nom = pseudo == null ? "" : pseudo.trim();

        /* Le pseudo est valide AVANT l'envoi. Cote launcher il l'est aussi —
           c'est la garde qui compte — mais refuser ici evite un aller-retour
           pour une faute de frappe, et le dit tout de suite. */
        if (!PSEUDO.matcher(nom).matches()) {
            quand.accept("Pseudo invalide (3 a 16 lettres, chiffres ou _).");
            return;
        }

        POOL.execute(() -> {
            String api = ModManager.localApi();
            String jeton = ModManager.localToken();
            if (api.isEmpty() || jeton.isEmpty()) {
                quand.accept("Launcher injoignable — lance le jeu depuis Oryven.");
                return;
            }

            StringBuilder corps = new StringBuilder("{\"pseudo\":\"").append(nom).append('"');
            if (action != null) corps.append(",\"action\":\"").append(action).append('"');
            corps.append('}');

            try {
                HttpRequest req = HttpRequest.newBuilder(URI.create(api + chemin))
                    .timeout(TIMEOUT)
                    .header("content-type", "application/json")
                    .header("X-EverGreen-Local", jeton)
                    .POST(HttpRequest.BodyPublishers.ofString(corps.toString()))
                    .build();
                HttpResponse<String> rep = HTTP.send(req, HttpResponse.BodyHandlers.ofString());

                if (rep.statusCode() == 200) {
                    quand.accept(null);
                    return;
                }

                /* Le MOTIF du launcher plutot qu'un code : « demande_en_attente »
                   et « deja_ami » appellent des reactions differentes, la ou un
                   « HTTP 400 » n'en appelle aucune. */
                quand.accept(lisible(motifDe(rep.body()), rep.statusCode()));

            } catch (Exception e) {
                quand.accept("Launcher injoignable.");
            }
        });
    }

    /**
     * Le motif que le launcher donne, ou null.
     *
     * Une premiere branche essayait `reason` avant `error`. Aucune des
     * routes d'amitie ne rend ce champ — ni l'API locale, qui ne rend que
     * `error` (api/server.js), ni le relais, qui en fait autant. La ligne
     * etait donc morte, et elle annoncait un protocole qui n'existe pas.
     * `reason` existe bien dans le relais, mais sur une route de
     * portefeuille, que ce fichier n'appelle jamais.
     *
     * Sans consequence pour le joueur, le repli attrapant tout : c'est une
     * fausse declaration sur le pont, pas une panne. Elle part parce qu'une
     * ligne qui ne peut pas s'executer finit par etre lue comme une preuve
     * que le champ existe.
     */
    private static String motifDe(String corps) {
        try {
            JsonObject o = JsonParser.parseString(corps).getAsJsonObject();
            if (o.has("error")) return o.get("error").getAsString();
        } catch (RuntimeException ignore) {
            /* Corps vide ou non-JSON : on retombe sur le code HTTP. */
        }
        return null;
    }

    /**
     * Les MEMES phrases qu'en 1.8.9, pour les memes motifs.
     *
     * Deux versions du meme client qui expliquent differemment le meme refus
     * donneraient deux experiences a soutenir — et c'est toujours la
     * formulation qu'on oublie de corriger qui reste en place. La liste des
     * motifs, elle, appartient au launcher (voir api/server.js et le relais).
     *
     * Un motif inconnu est rendu TEL QUEL plutot que remplace par « erreur » :
     * une phrase inattendue mais exacte vaut mieux qu'une phrase polie qui
     * n'apprend rien.
     */
    private static String lisible(String motif, int code) {
        if (motif == null) return "Refuse par le launcher (HTTP " + code + ").";
        return switch (motif) {
            case "joueur_introuvable"    -> "Aucun joueur de ce nom.";
            case "deja_ami"              -> "Vous etes deja amis.";
            case "demande_en_attente"    -> "Une demande est deja en attente.";
            case "soi_meme"              -> "Difficile de s'ajouter soi-meme.";
            case "bloque"                -> "Cette personne t'a bloque.";
            case "demande_introuvable"   -> "Plus aucune demande de cette personne.";
            case "relation_introuvable"  -> "Cette personne n'est pas dans ta liste.";
            case "aucune session Microsoft"
                                         -> "Connecte-toi avec Microsoft dans le launcher.";
            case "resolution_pseudo_indisponible"
                                         -> "Impossible de retrouver ce joueur pour l'instant.";
            default                      -> motif;
        };
    }
}
