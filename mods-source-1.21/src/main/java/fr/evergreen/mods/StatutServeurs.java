package fr.evergreen.mods;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;

/**
 * Etat REEL des serveurs enregistres : en ligne, joueurs, latence, MOTD.
 *
 * Le jeu ne pingue rien lui-meme : il demande au launcher
 * (GET /v1/servers/status), qui interroge les serveurs de SA liste avec la
 * meme fonction que l'onglet Serveurs. Rien n'est invente : tant que la
 * reponse n'est pas arrivee, `etat()` rend null et l'ecran n'affiche aucun
 * point vert.
 *
 * Identique dans les deux arbres (Java 8, Gson 2.2.4 compris).
 */
public final class StatutServeurs {

    /** Ce que le launcher a mesure pour un serveur. */
    public static final class Etat {
        public final boolean enLigne;
        public final int joueurs, max, ping;
        public final String motd;
        /** L'icone du serveur, PNG en base64 (sans en-tete), ou "" s'il n'en a pas. */
        public final String icone;

        Etat(boolean enLigne, int joueurs, int max, int ping, String motd, String icone) {
            this.enLigne = enLigne; this.joueurs = joueurs; this.max = max;
            this.ping = ping; this.motd = motd; this.icone = icone;
        }
    }

    private static volatile Map<String, Etat> etats = Collections.emptyMap();
    private static volatile boolean enCours;
    private static volatile long dernier;
    private static final long DELAI_MS = 15000;

    private StatutServeurs() { }

    /** L'etat connu de `adresse`, ou null s'il n'a pas (encore) ete mesure. */
    public static Etat etat(String adresse) {
        return adresse == null ? null : etats.get(adresse);
    }

    /** Vrai tant qu'une mesure est en route. */
    public static boolean enCours() {
        return enCours;
    }

    /** Relance une mesure si la derniere a plus de quinze secondes. */
    public static void rafraichir(boolean force) {
        if (enCours) return;
        long t = System.currentTimeMillis();
        if (!force && dernier != 0 && t - dernier < DELAI_MS) return;
        final String api = ModManager.localApi();
        final String jeton = ModManager.localToken();
        if (api == null || api.length() == 0 || jeton == null || jeton.length() == 0) return;
        enCours = true;
        dernier = t;
        Thread fil = new Thread(new Runnable() {
            public void run() {
                try {
                    Map<String, Etat> m = lire(api, jeton);
                    if (m != null) etats = m;
                } finally {
                    enCours = false;
                }
            }
        }, "Oryven-statut-serveurs");
        fil.setDaemon(true);
        fil.start();
    }

    private static Map<String, Etat> lire(String api, String jeton) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(api + "/v1/servers/status").openConnection();
            c.setRequestMethod("GET");
            c.setConnectTimeout(2000);
            c.setReadTimeout(12000);
            c.setInstanceFollowRedirects(false);
            c.setRequestProperty("X-EverGreen-Local", jeton);
            if (c.getResponseCode() != 200) return null;
            StringBuilder sb = new StringBuilder();
            BufferedReader r = new BufferedReader(new InputStreamReader(c.getInputStream(), StandardCharsets.UTF_8));
            try {
                String l;
                while ((l = r.readLine()) != null && sb.length() < 1200000) sb.append(l);   // seize icones de 64 Ko au plus
            } finally {
                r.close();
            }
            @SuppressWarnings("deprecation")
            JsonObject o = new JsonParser().parse(sb.toString()).getAsJsonObject();
            if (!o.has("servers") || !o.get("servers").isJsonArray()) return null;
            JsonArray a = o.getAsJsonArray("servers");
            Map<String, Etat> m = new HashMap<String, Etat>();
            for (JsonElement e : a) {
                if (!e.isJsonObject()) continue;
                JsonObject s = e.getAsJsonObject();
                String adr = texte(s, "address");
                if (adr.length() == 0) continue;
                boolean en = s.has("online") && s.get("online").isJsonPrimitive() && s.get("online").getAsBoolean();
                m.put(adr, new Etat(en, entier(s, "players"), entier(s, "max"), entier(s, "ping"), texte(s, "motd"), texte(s, "icon")));
            }
            return m;
        } catch (Throwable t) {
            return null;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private static int entier(JsonObject o, String k) {
        try {
            return o.has(k) && !o.get(k).isJsonNull() ? o.get(k).getAsInt() : -1;
        } catch (RuntimeException e) {
            return -1;
        }
    }

    private static String texte(JsonObject o, String k) {
        try {
            return o.has(k) && !o.get(k).isJsonNull() ? o.get(k).getAsString() : "";
        } catch (RuntimeException e) {
            return "";
        }
    }
}
