package fr.evergreen.mods;

import java.io.IOException;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * Demande au launcher d'ouvrir un dossier du jeu dans l'explorateur.
 *
 * ------------------------------------------------------------------------
 * Pourquoi le mod ne le fait pas lui-meme
 * ------------------------------------------------------------------------
 *
 * java.awt.Desktop.open() existe, mais l'appeler depuis un Minecraft en
 * cours n'est fiable nulle part : AWT et LWJGL se disputent la boucle
 * d'evenements du systeme, et selon la plateforme cela va du fonctionnement
 * normal au gel complet de la fenetre. Ce n'est pas un risque a prendre
 * pour ouvrir un dossier.
 *
 * Le launcher, lui, est une application de bureau ordinaire : shell.openPath
 * y est le chemin normal, et c'est deja par la que passe le dossier des
 * shaders.
 *
 * ------------------------------------------------------------------------
 * Le jeu NOMME, le launcher RESOUT
 * ------------------------------------------------------------------------
 *
 * On envoie « captures », pas un chemin. Envoyer un chemin ferait de cette
 * route un « ouvre ce que tu veux sur la machine du joueur » — et le jeton
 * local vit dans un fichier que tout programme local peut lire. Les chemins
 * sont construits cote launcher, a partir du dossier de jeu configure.
 */
public final class DossiersEverGreen {

    private static final int TIMEOUT_MS = 2000;

    public static final String CAPTURES = "captures";
    public static final String MODS = "mods";
    /* Le dossier des packs. Le launcher tient la liste des dossiers
       ouvrables ; ce qui voyage ici est un MOT, jamais un chemin — sans quoi
       cette route deviendrait un moyen d'ouvrir n'importe quoi sur la
       machine du joueur. */
    public static final String SHADERS = "shaders";

    private DossiersEverGreen() {
    }

    /**
     * @return null si tout va bien, sinon un message affichable a l'ecran
     */
    public static String ouvrir(String quoi) {
        String api = ModManager.localApi();
        String jeton = ModManager.localToken();
        if (api.isEmpty() || jeton.isEmpty()) {
            return "Launcher injoignable — lance le jeu depuis EverGreen.";
        }

        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(api + "/v1/open").openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(TIMEOUT_MS);
            conn.setReadTimeout(TIMEOUT_MS);
            conn.setDoOutput(true);
            conn.setInstanceFollowRedirects(false);
            conn.setRequestProperty("content-type", "application/json; charset=utf-8");
            conn.setRequestProperty("X-EverGreen-Local", jeton);

            OutputStream out = conn.getOutputStream();
            try {
                out.write(("{\"quoi\":\"" + quoi + "\"}").getBytes(StandardCharsets.UTF_8));
            } finally {
                out.close();
            }

            int code = conn.getResponseCode();
            if (code == 200) return null;
            return "Le launcher n'a pas pu ouvrir le dossier (HTTP " + code + ").";

        } catch (IOException e) {
            return "Launcher injoignable.";
        } catch (RuntimeException e) {
            EverGreenModsEntrypoint.LOGGER.warn("Ouverture de dossier : " + e);
            return "Ouverture impossible.";
        } finally {
            if (conn != null) conn.disconnect();
        }
    }
}
