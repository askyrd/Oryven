package fr.evergreen.mods;

import java.io.IOException;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * Ramene le launcher au premier plan, sur une page precise.
 *
 * ------------------------------------------------------------------------
 * Pourquoi le jeu renvoie au launcher
 * ------------------------------------------------------------------------
 *
 * La boutique compte trois cents pieces, dont quatre-vingt-quatre capes qui
 * portent chacune un dessin. Une grille de texte en 1.8.9 ne les montrera
 * jamais : elle peut lister des noms et des prix, pas donner a voir ce qu'on
 * achete.
 *
 * Reconstruire la boutique du launcher en moins bien serait le mauvais
 * choix. L'ecran en jeu garde donc ce qu'il fait le mieux — montrer ce qu'on
 * POSSEDE et l'equiper sans quitter la partie — et renvoie au launcher pour
 * le reste.
 *
 * ------------------------------------------------------------------------
 * Ce que cette classe ne permet pas
 * ------------------------------------------------------------------------
 *
 * Elle NOMME une page ; elle ne decrit ni URL ni chemin. Le launcher tient
 * une liste fermee des pages ouvrables et refuse tout le reste.
 *
 * Ce n'est pas une precaution decorative : le jeton de l'API locale vit dans
 * un fichier que tout programme de la machine peut lire. Une route qui
 * accepterait une adresse ferait de ce jeton un « affiche ce que je veux
 * dans le launcher ».
 */
public final class LauncherEverGreen {

    private static final int TIMEOUT_MS = 3000;

    private LauncherEverGreen() {
    }

    /**
     * Demande au launcher de se montrer sur une page.
     *
     * @param vue  « shop », « skins », « friends »… — un nom, jamais une adresse
     * @return null si tout va bien, sinon le message a afficher au joueur
     */
    public static String ouvrir(String vue) {
        String api = ModManager.localApi();
        String jeton = ModManager.localToken();
        if (api == null || api.length() == 0 || jeton == null || jeton.length() == 0) {
            return "Launcher injoignable.";
        }

        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(api + "/v1/launcher").openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(TIMEOUT_MS);
            conn.setReadTimeout(TIMEOUT_MS);
            conn.setDoOutput(true);
            conn.setInstanceFollowRedirects(false);
            conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            conn.setRequestProperty("X-EverGreen-Local", jeton);

            OutputStream out = conn.getOutputStream();
            try {
                out.write(("{\"vue\":\"" + vue + "\"}").getBytes(StandardCharsets.UTF_8));
            } finally {
                out.close();
            }

            if (conn.getResponseCode() == 200) return null;
            return "Le launcher a refuse d'ouvrir cette page.";

        } catch (IOException e) {
            /* Le launcher peut avoir ete ferme apres le lancement du jeu :
               c'est possible, et ce n'est pas une panne. On le dit sans
               dramatiser. */
            return "Launcher injoignable — est-il encore ouvert ?";
        } finally {
            if (conn != null) conn.disconnect();
        }
    }
}
