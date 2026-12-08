package fr.evergreen.mods;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;

import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * Equiper une piece deja possedee depuis le casier en jeu (1.21).
 *
 * Meme route que la boutique 1.8.9 (/v1/shop/equip) : le launcher verifie
 * que la piece est possedee, la pose, puis reecrit equipped.json — que le mod
 * relit de lui-meme. Le jeu n'achete rien ici : l'achat reste au launcher.
 */
public final class EquipementEverGreen {

    private EquipementEverGreen() { }

    /** Rend null si tout va bien, sinon le message a montrer au joueur. */
    public static String equiper(String id) {
        String api = ModManager.localApi();
        String jeton = ModManager.localToken();
        if (api == null || api.isEmpty() || jeton == null || jeton.isEmpty()) {
            return "Launcher injoignable.";
        }
        if (id == null || id.isEmpty() || id.length() > 80) return "Aucune piece choisie.";

        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(api + "/v1/shop/equip").openConnection();
            c.setRequestMethod("POST");
            c.setConnectTimeout(3000);
            c.setReadTimeout(5000);
            c.setDoOutput(true);
            c.setInstanceFollowRedirects(false);
            c.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            c.setRequestProperty("X-EverGreen-Local", jeton);

            JsonObject corps = new JsonObject();
            corps.addProperty("id", id);
            try (OutputStream out = c.getOutputStream()) {
                out.write(corps.toString().getBytes(StandardCharsets.UTF_8));
            }
            if (c.getResponseCode() == 200) return null;

            try (InputStream in = c.getErrorStream()) {
                if (in != null) {
                    byte[] b = in.readNBytes(8192);
                    JsonObject o = JsonParser.parseString(new String(b, StandardCharsets.UTF_8)).getAsJsonObject();
                    if (o.has("message") && !o.get("message").isJsonNull()) return o.get("message").getAsString();
                }
            } catch (Exception ignored) { }
            return "Equipement impossible.";
        } catch (Exception e) {
            return "Launcher injoignable.";
        } finally {
            if (c != null) c.disconnect();
        }
    }
}
