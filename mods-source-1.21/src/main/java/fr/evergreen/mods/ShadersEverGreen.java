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
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Consumer;

/**
 * Les packs de shaders, lus et choisis depuis le jeu.
 *
 * ------------------------------------------------------------------------
 * Ce que ce module promet, et ce qu'il ne promet pas
 * ------------------------------------------------------------------------
 *
 * Il ECRIT le choix ; il ne l'applique pas. Le mod de shaders lit sa
 * configuration au demarrage du jeu, donc le pack choisi prend effet au
 * prochain lancement. L'ecran le dit en toutes lettres, en permanence.
 *
 * C'est le point sur lequel un ecran malhonnete ferait perdre le plus de
 * temps : sans cette phrase, un joueur qui ne voit rien changer conclut que
 * son clic n'a pas marche, et recommence.
 *
 * ------------------------------------------------------------------------
 * Pourquoi cet arbre l'a recu en retard
 * ------------------------------------------------------------------------
 *
 * La 1.8.9 a ce module et son ecran depuis le debut. La 1.21 n'en avait
 * aucun des deux : son menu ne proposait pas les shaders, et le joueur
 * devait rouvrir le launcher. `tests/menus-deux-arbres.test.js` mesurait
 * l'ecart ; il est comble ici.
 *
 * L'outillage change — `HttpClient` et un fil demon, la ou la 1.8.9 emploie
 * `HttpURLConnection` faute de mieux sous Java 8 — mais les routes, les
 * verdicts et les messages sont les memes. Les deux parlent au meme
 * launcher.
 */
public final class ShadersEverGreen {

    private static final Duration TIMEOUT = Duration.ofSeconds(4);

    private static final HttpClient HTTP = HttpClient.newBuilder()
        .connectTimeout(TIMEOUT)
        .followRedirects(HttpClient.Redirect.NEVER)
        .build();

    /* Un seul fil, demon : deux chargements lances coup sur coup se suivent
       au lieu de se croiser, et la fermeture du jeu n'attend personne. */
    private static final ExecutorService POOL = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "evergreen-shaders");
        t.setDaemon(true);
        return t;
    });

    private ShadersEverGreen() {
    }

    /**
     * L'etat des shaders, tel que le launcher le connait.
     *
     * `actif` vaut null quand les shaders sont eteints — ce n'est pas la
     * meme chose qu'un pack absent, et l'ecran les distingue.
     */
    public record Etat(List<String> packs, String actif, boolean installe) {
    }

    /**
     * Lit l'etat, sans bloquer le rendu.
     *
     * Rend `null` au rappel quand le launcher ne repond pas : l'ecran affiche
     * alors une indication, et non une liste vide qui ferait croire a une
     * absence de packs. Les trois cas — launcher muet, aucun mod de shaders,
     * dossier vide — appellent des actions differentes du joueur, donc on ne
     * les confond pas.
     */
    public static void etat(Consumer<Etat> quandPret) {
        POOL.submit(() -> {
            Etat e;
            try {
                e = etatMaintenant();
            } catch (Throwable t) {
                /* Throwable : ce fil ne doit jamais mourir en silence, sinon
                   l'ecran attendrait un rappel qui ne viendra plus. */
                e = null;
            }
            quandPret.accept(e);
        });
    }

    private static Etat etatMaintenant() {
        final String api = ModManager.localApi();
        final String jeton = ModManager.localToken();
        if (api == null || api.isEmpty() || jeton == null || jeton.isEmpty()) return null;

        String corps;
        try {
            HttpRequest req = HttpRequest.newBuilder(URI.create(api + "/v1/shaders"))
                .timeout(TIMEOUT)
                .header("X-EverGreen-Local", jeton)
                .GET()
                .build();
            HttpResponse<String> rep = HTTP.send(req, HttpResponse.BodyHandlers.ofString());
            if (rep.statusCode() != 200) return null;
            corps = rep.body();
        } catch (Exception e) {
            return null;
        }

        try {
            JsonObject o = JsonParser.parseString(corps).getAsJsonObject();
            if (!o.has("ok") || !o.get("ok").getAsBoolean()) return null;

            List<String> packs = new ArrayList<>();
            if (o.has("packs") && o.get("packs").isJsonArray()) {
                JsonArray a = o.getAsJsonArray("packs");
                for (var e : a) {
                    if (!e.isJsonObject()) continue;
                    JsonObject p = e.getAsJsonObject();
                    if (p.has("name")) packs.add(p.get("name").getAsString());
                }
            }

            /* Un pack n'est « actif » que si les shaders sont ALLUMES. Le
               launcher garde le dernier pack choisi meme eteint ; le lire
               sans regarder `enabled` afficherait un pack actif alors que
               rien ne se dessine en jeu. */
            String actif = null;
            if (o.has("enabled") && o.get("enabled").getAsBoolean()
                && o.has("pack") && !o.get("pack").isJsonNull()) {
                actif = o.get("pack").getAsString();
            }

            boolean installe = o.has("installe") && o.get("installe").getAsBoolean();
            return new Etat(packs, actif, installe);

        } catch (RuntimeException e) {
            EverGreenModsEntrypoint.LOGGER.warn("Etat des shaders illisible.");
            return null;
        }
    }

    /**
     * Choisit un pack, ou eteint les shaders avec `null`.
     *
     * Rend `null` au rappel si tout va bien, sinon le message a montrer au
     * joueur — jamais un code brut, qui ne lui dirait rien.
     */
    public static void choisir(String pack, Consumer<String> quandFait) {
        POOL.submit(() -> {
            String err;
            try {
                err = choisirMaintenant(pack);
            } catch (Throwable t) {
                err = "Launcher injoignable.";
            }
            quandFait.accept(err);
        });
    }

    private static String choisirMaintenant(String pack) {
        final String api = ModManager.localApi();
        final String jeton = ModManager.localToken();
        if (api == null || api.isEmpty() || jeton == null || jeton.isEmpty()) {
            return "Launcher injoignable.";
        }

        /* Gson serialise la valeur plutot qu'une concatenation a la main :
           un nom de pack contenant un guillemet ou une barre oblique
           inverse produirait sinon un corps JSON invalide, que le launcher
           rejetterait sans qu'on sache pourquoi. */
        JsonObject corps = new JsonObject();
        if (pack == null) corps.add("pack", com.google.gson.JsonNull.INSTANCE);
        else corps.addProperty("pack", pack);

        try {
            HttpRequest req = HttpRequest.newBuilder(URI.create(api + "/v1/settings/shader"))
                .timeout(TIMEOUT)
                .header("X-EverGreen-Local", jeton)
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(corps.toString()))
                .build();
            HttpResponse<String> rep = HTTP.send(req, HttpResponse.BodyHandlers.ofString());

            int code = rep.statusCode();
            if (code == 200) return null;
            if (code == 400) return "Pack refuse par le launcher.";
            return "Le launcher a refuse (HTTP " + code + ").";
        } catch (Exception e) {
            return "Launcher injoignable.";
        }
    }
}
