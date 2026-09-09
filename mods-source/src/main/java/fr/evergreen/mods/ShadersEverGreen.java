package fr.evergreen.mods;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/**
 * Packs de shaders, consultes et choisis depuis le jeu.
 *
 * ------------------------------------------------------------------------
 * Ce que ce choix fait, et surtout quand
 * ------------------------------------------------------------------------
 *
 * Le launcher ecrit le pack choisi dans la configuration du mod de shaders.
 * Ce mod la lit AU DEMARRAGE : changer de pack en pleine partie ne change
 * donc rien a l'ecran tout de suite, l'effet arrive au prochain lancement.
 *
 * C'est une limite du mod de shaders, pas un raccourci de notre part, et
 * l'ecran doit le dire. Un ecran qui laisserait croire a un effet immediat
 * ferait conclure au joueur que son choix n'a pas ete pris en compte — et il
 * le referait, en boucle.
 *
 * Ce qu'on gagne quand meme : preparer sa prochaine partie sans quitter
 * celle-ci, et voir d'un coup d'oeil ce qui est installe et actif.
 *
 * ------------------------------------------------------------------------
 * Pourquoi passer par le launcher
 * ------------------------------------------------------------------------
 *
 * Le fichier de configuration des shaders appartient au launcher, qui en
 * garde une copie en memoire. Deux ecrivains sur le meme fichier feraient
 * perdre au joueur, sans un mot, ce qu'il vient de regler dans l'autre. Le
 * jeu demande donc, et le launcher ecrit — exactement comme pour les mods et
 * les serveurs.
 */
public final class ShadersEverGreen {

    private static final int TIMEOUT_MS = 2000;

    private ShadersEverGreen() {
    }

    /** Etat renvoye par le launcher. Immuable, Java 8 : pas de record. */
    public static final class Etat {
        public final List<String> packs;
        public final String actif;        // null si les shaders sont eteints
        public final boolean installe;    // un mod de shaders est-il present ?

        Etat(List<String> packs, String actif, boolean installe) {
            this.packs = packs;
            this.actif = actif;
            this.installe = installe;
        }
    }

    /**
     * Lit l'etat des shaders. Rend null si le launcher ne repond pas —
     * l'ecran affiche alors une indication plutot qu'une liste vide, qui
     * ferait croire a une absence de packs.
     */
    public static Etat etat() {
        String api = ModManager.localApi();
        String jeton = ModManager.localToken();
        if (api == null || api.length() == 0 || jeton == null || jeton.length() == 0) {
            return null;
        }

        try {
            String corps = get(api + "/v1/shaders", jeton);
            if (corps == null) return null;

            JsonObject o = new JsonParser().parse(corps).getAsJsonObject();
            if (!o.has("ok") || !o.get("ok").getAsBoolean()) return null;

            List<String> packs = new ArrayList<String>();
            if (o.has("packs") && o.get("packs").isJsonArray()) {
                JsonArray a = o.getAsJsonArray("packs");
                for (int i = 0; i < a.size(); i++) {
                    JsonElement e = a.get(i);
                    if (!e.isJsonObject()) continue;
                    JsonObject p = e.getAsJsonObject();
                    if (p.has("name")) packs.add(p.get("name").getAsString());
                }
            }

            String actif = null;
            if (o.has("enabled") && o.get("enabled").getAsBoolean()
                && o.has("pack") && !o.get("pack").isJsonNull()) {
                actif = o.get("pack").getAsString();
            }

            boolean installe = o.has("installe") && o.get("installe").getAsBoolean();
            return new Etat(packs, actif, installe);

        } catch (IOException e) {
            return null;
        } catch (RuntimeException e) {
            EverGreenModsEntrypoint.LOGGER.warn("Etat des shaders illisible.");
            return null;
        }
    }

    /**
     * Choisit un pack, ou eteint les shaders avec null.
     * Rend null si tout va bien, sinon le message a montrer au joueur.
     */
    public static String choisir(String pack) {
        String api = ModManager.localApi();
        String jeton = ModManager.localToken();
        if (api == null || api.length() == 0 || jeton == null || jeton.length() == 0) {
            return "Launcher injoignable.";
        }

        String valeur = pack == null ? "null" : "\"" + echapper(pack) + "\"";
        try {
            int code = post(api + "/v1/settings/shader", jeton, "{\"pack\":" + valeur + "}");
            if (code == 200) return null;
            if (code == 400) return "Pack refuse par le launcher.";
            return "Le launcher a refuse (HTTP " + code + ").";
        } catch (IOException e) {
            return "Launcher injoignable.";
        }
    }

    /* ------------------------------------------------------------------ */
    /* Transport                                                           */
    /* ------------------------------------------------------------------ */

    private static String get(String url, String jeton) throws IOException {
        HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
        try {
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(TIMEOUT_MS);
            conn.setReadTimeout(TIMEOUT_MS);
            conn.setInstanceFollowRedirects(false);
            conn.setRequestProperty("X-EverGreen-Local", jeton);
            if (conn.getResponseCode() != 200) return null;
            return lire(conn.getInputStream());
        } finally {
            conn.disconnect();
        }
    }

    private static int post(String url, String jeton, String corps) throws IOException {
        HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
        try {
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(TIMEOUT_MS);
            conn.setReadTimeout(TIMEOUT_MS);
            conn.setDoOutput(true);
            conn.setInstanceFollowRedirects(false);
            conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            conn.setRequestProperty("X-EverGreen-Local", jeton);

            OutputStream out = conn.getOutputStream();
            try {
                out.write(corps.getBytes(StandardCharsets.UTF_8));
            } finally {
                out.close();
            }
            return conn.getResponseCode();
        } finally {
            conn.disconnect();
        }
    }

    private static String lire(InputStream in) throws IOException {
        BufferedReader r = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8));
        try {
            StringBuilder sb = new StringBuilder();
            String ligne;
            while ((ligne = r.readLine()) != null) sb.append(ligne);
            return sb.toString();
        } finally {
            r.close();
        }
    }

    /** Echappe le strict necessaire pour une valeur JSON sur une ligne. */
    private static String echapper(String s) {
        StringBuilder b = new StringBuilder(s.length() + 8);
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '"' || c == '\\') b.append('\\').append(c);
            else if (c >= ' ') b.append(c);
        }
        return b.toString();
    }
}
