package fr.evergreen.mods;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.HashSet;
import java.util.Set;

/**
 * Profils de HUD depuis l'editeur en jeu : Defaut, PvP, Practice, Perso.
 *
 * Ce sont les profils de mods du launcher (core/ProfilsMods.js) — mods
 * actifs et disposition du HUD — atteints par l'API locale. Le jeu ne les
 * stocke pas : il demande, le launcher ecrit config.json, et le jeu relit.
 *
 * Les quatre emplacements sont FIXES, comme dans les clients PvP : un
 * emplacement vide s'enregistre au premier clic, un emplacement plein
 * s'applique. Identique dans les deux arbres (Java 8, Gson 2.2.4).
 */
public final class ProfilsHud {

    /** Les emplacements, dans l'ordre d'affichage. */
    public static final String[] EMPLACEMENTS = { "Defaut", "PvP", "Practice", "Perso" };

    private static volatile Set<String> existants = Collections.emptySet();
    private static volatile String actif;
    private static volatile boolean enCours;
    private static volatile boolean aRecharger;
    private static volatile String message;

    private ProfilsHud() { }

    public static boolean existe(String nom) { return existants.contains(nom); }
    public static String actif() { return actif; }
    public static boolean enCours() { return enCours; }

    /** Le dernier message a montrer (une seule fois), ou null. */
    public static String message() {
        String m = message;
        message = null;
        return m;
    }

    /**
     * Vrai une fois apres l'application d'un profil : l'editeur doit alors
     * relire config.json (sur le fil de rendu, pas depuis le fil reseau).
     */
    public static boolean consommerRechargement() {
        if (!aRecharger) return false;
        aRecharger = false;
        return true;
    }

    public static void rafraichir() {
        lancer(new Runnable() { public void run() { lireListe(); } });
    }

    /** Applique `nom` s'il existe, l'enregistre sinon. */
    public static void choisir(final String nom) {
        final boolean appliquer = existe(nom);
        lancer(new Runnable() {
            public void run() {
                String err = envoyer(appliquer ? "apply" : "save", nom);
                if (err != null) { message = err; return; }
                if (appliquer) aRecharger = true;
                message = appliquer ? "Profil « " + nom + " » applique."
                                    : "Disposition enregistree dans « " + nom + " ».";
                lireListe();
            }
        });
    }

    /** Ecrase `nom` avec la disposition actuelle. */
    public static void enregistrer(final String nom) {
        lancer(new Runnable() {
            public void run() {
                String err = envoyer("save", nom);
                message = err != null ? err : "Disposition enregistree dans « " + nom + " ».";
                lireListe();
            }
        });
    }

    private static void lancer(final Runnable r) {
        if (enCours) return;
        enCours = true;
        Thread t = new Thread(new Runnable() {
            public void run() {
                try { r.run(); } catch (Throwable e) { message = "Launcher injoignable."; }
                finally { enCours = false; }
            }
        }, "Oryven-profils-hud");
        t.setDaemon(true);
        t.start();
    }

    private static HttpURLConnection ouvrir(String chemin, String methode) throws Exception {
        String api = ModManager.localApi();
        String jeton = ModManager.localToken();
        if (api == null || api.length() == 0 || jeton == null || jeton.length() == 0) return null;
        HttpURLConnection c = (HttpURLConnection) new URL(api + chemin).openConnection();
        c.setRequestMethod(methode);
        c.setConnectTimeout(2000);
        c.setReadTimeout(4000);
        c.setInstanceFollowRedirects(false);
        c.setRequestProperty("X-EverGreen-Local", jeton);
        return c;
    }

    private static String lire(HttpURLConnection c) throws Exception {
        StringBuilder sb = new StringBuilder();
        BufferedReader r = new BufferedReader(new InputStreamReader(
            c.getResponseCode() < 400 ? c.getInputStream() : c.getErrorStream(), StandardCharsets.UTF_8));
        try {
            String l;
            while ((l = r.readLine()) != null && sb.length() < 65536) sb.append(l);
        } finally {
            r.close();
        }
        return sb.toString();
    }

    @SuppressWarnings("deprecation")
    private static void lireListe() {
        HttpURLConnection c = null;
        try {
            c = ouvrir("/v1/hud/profiles", "GET");
            if (c == null || c.getResponseCode() != 200) return;
            JsonObject o = new JsonParser().parse(lire(c)).getAsJsonObject();
            Set<String> s = new HashSet<String>();
            if (o.has("profiles") && o.get("profiles").isJsonArray()) {
                JsonArray a = o.getAsJsonArray("profiles");
                for (JsonElement e : a) if (e.isJsonPrimitive()) s.add(e.getAsString());
            }
            existants = s;
            actif = o.has("active") && o.get("active").isJsonPrimitive() ? o.get("active").getAsString() : null;
        } catch (Throwable ignored) {
            /* Liste illisible : on garde la precedente. */
        } finally {
            if (c != null) c.disconnect();
        }
    }

    @SuppressWarnings("deprecation")
    private static String envoyer(String action, String nom) {
        HttpURLConnection c = null;
        try {
            c = ouvrir("/v1/hud/profile", "POST");
            if (c == null) return "Launcher injoignable.";
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json");
            JsonObject corps = new JsonObject();
            corps.addProperty("action", action);
            corps.addProperty("name", nom);
            byte[] b = corps.toString().getBytes(StandardCharsets.UTF_8);
            OutputStream out = c.getOutputStream();
            try { out.write(b); } finally { out.close(); }
            int code = c.getResponseCode();
            if (code == 200) return null;
            try {
                JsonObject o = new JsonParser().parse(lire(c)).getAsJsonObject();
                if (o.has("error")) return "Profil : " + o.get("error").getAsString();
            } catch (Throwable ignored) { }
            return "Profil indisponible.";
        } catch (Throwable t) {
            return "Launcher injoignable.";
        } finally {
            if (c != null) c.disconnect();
        }
    }
}
