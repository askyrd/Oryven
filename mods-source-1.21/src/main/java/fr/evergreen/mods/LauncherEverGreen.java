package fr.evergreen.mods;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;

/**
 * Demande au launcher d'ouvrir une de ses pages.
 *
 * ------------------------------------------------------------------------
 * Pourquoi rediriger plutot que reimplementer
 * ------------------------------------------------------------------------
 *
 * La boutique vit dans le launcher, avec son catalogue, son apercu 3D, son
 * portefeuille et son barrage de licence. La reecrire en jeu voudrait dire
 * la maintenir DEUX fois — et la seconde version serait celle qu'on oublie
 * de corriger.
 *
 * Le launcher sait deja s'afficher au premier plan et se rendre a une page :
 * `/v1/launcher` existe pour cela. Le mod n'a qu'a la nommer.
 *
 * ------------------------------------------------------------------------
 * Le renderer NOMME une page, il n'en construit jamais l'adresse
 * ------------------------------------------------------------------------
 *
 * On envoie « shop », pas une URL. Le launcher tient une liste fermee des
 * pages ouvrables et refuse tout le reste : un mod qui pourrait faire
 * afficher n'importe quoi serait une surface d'attaque pour un jar
 * substitue.
 *
 * ------------------------------------------------------------------------
 * Hors du fil de rendu
 * ------------------------------------------------------------------------
 *
 * L'appel part sur un fil a part. Sur le fil de rendu, un launcher ferme ou
 * lent figerait le jeu le temps du delai d'attente — plusieurs secondes,
 * pendant lesquelles le joueur croirait a un plantage.
 */
public final class LauncherEverGreen {

    private static final Duration TIMEOUT = Duration.ofSeconds(3);

    private static final HttpClient HTTP = HttpClient.newBuilder()
        .connectTimeout(TIMEOUT)
        .build();

    private LauncherEverGreen() {
    }

    /**
     * Demande l'ouverture d'une page du launcher.
     *
     * @param vue  "shop", "skins", "friends", "shaders" ou "mods"
     * @param quand  appele avec le message a afficher, sur le fil appelant
     */
    public static void ouvrir(String vue, java.util.function.Consumer<String> quand) {
        final String api = ModManager.localApi();
        final String jeton = ModManager.localToken();

        if (api == null || api.isEmpty() || jeton == null || jeton.isEmpty()) {
            /* Le launcher n'a pas ecrit son adresse : le jeu a ete lance
               autrement, ou par une version anterieure. On le DIT, plutot que
               de laisser un bouton sans effet. */
            quand.accept("Launcher injoignable — lance le jeu depuis EverGreen.");
            return;
        }

        Thread t = new Thread(() -> {
            String message;
            try {
                String corps = "{\"vue\":\"" + vue + "\"}";
                HttpRequest req = HttpRequest.newBuilder(URI.create(api + "/v1/launcher"))
                    .timeout(TIMEOUT)
                    .header("content-type", "application/json")
                    .header("X-EverGreen-Local", jeton)
                    .POST(HttpRequest.BodyPublishers.ofString(corps))
                    .build();

                HttpResponse<String> res = HTTP.send(req, HttpResponse.BodyHandlers.ofString());
                message = res.statusCode() == 200
                    ? "Launcher ouvert."
                    : "Le launcher a refuse (" + res.statusCode() + ").";
            } catch (Exception e) {
                message = "Launcher injoignable.";
            }
            quand.accept(message);
        }, "evergreen-launcher");

        /* Demon : le jeu doit pouvoir se fermer sans attendre cette requete. */
        t.setDaemon(true);
        t.start();
    }
}
