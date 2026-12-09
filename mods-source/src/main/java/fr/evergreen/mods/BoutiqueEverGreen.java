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
 * Boutique de cosmetiques, consultee et utilisee depuis le jeu.
 *
 * ------------------------------------------------------------------------
 * Pourquoi cela existe
 * ------------------------------------------------------------------------
 *
 * Acheter ou changer de cosmetique imposait de quitter la partie, d'ouvrir
 * le launcher, puis de revenir — sur un serveur de survie, c'est perdre sa
 * place pour changer de cape.
 *
 * ------------------------------------------------------------------------
 * Qui debite, et pourquoi ce n'est pas le jeu
 * ------------------------------------------------------------------------
 *
 * Le jeu DEMANDE, le launcher decide. C'est lui qui tient le solde, le
 * coffre et le catalogue, et c'est le meme code que celui du bouton
 * « Acheter » de l'onglet Boutique — pas une seconde implementation. Deux
 * chemins d'achat divergeraient un jour sur un prix ou sur une garde, et
 * c'est exactement le genre d'ecart qu'on ne remarque qu'apres coup.
 *
 * Le refus du launcher est transmis avec son message tel quel : « Il te
 * manque 120 Ory Coins » vaut mieux qu'un motif technique reformule ici.
 */
public final class BoutiqueEverGreen {

    private static final int TIMEOUT_MS = 3000;
    private static final int LECTURE_CATALOGUE_MS = 15000;

    private BoutiqueEverGreen() {
    }

    /** Une piece du catalogue. Java 8 : pas de record. */
    public static final class Piece {
        public final String id;
        public final String nom;
        public final int prix;
        public final String rarete;
        public final boolean possedee;
        public final boolean equipee;

        Piece(String id, String nom, int prix, String rarete,
              boolean possedee, boolean equipee) {
            this.id = id; this.nom = nom; this.prix = prix;
            this.rarete = rarete; this.possedee = possedee; this.equipee = equipee;
        }
    }

    /** Catalogue et solde, tels que le launcher les voit. */
    public static final class Etat {
        public final int coins;
        public final List<Piece> pieces;

        Etat(int coins, List<Piece> pieces) {
            this.coins = coins;
            this.pieces = pieces;
        }
    }

    /**
     * Lit le catalogue. Rend null si le launcher ne repond pas — l'ecran
     * affiche alors une indication, plutot qu'un catalogue vide qui ferait
     * croire a une boutique sans articles.
     */
    public static Etat etat() {
        String api = ModManager.localApi();
        String jeton = ModManager.localToken();
        if (api == null || api.length() == 0 || jeton == null || jeton.length() == 0) {
            return null;
        }

        try {
            /* Le launcher resynchronise les possessions ET lit le solde aupres
               du serveur avant de repondre : deux allers-retours sur Internet.
               Trois secondes n'y suffisaient pas, et l'ecran annoncait alors
               « launcher injoignable » a un launcher bien ouvert. */
            String corps = get(api + "/v1/shop", jeton, LECTURE_CATALOGUE_MS);
            if (corps == null) return null;

            JsonObject o = new JsonParser().parse(corps).getAsJsonObject();
            if (!o.has("ok") || !o.get("ok").getAsBoolean()) return null;

            int coins = o.has("coins") ? o.get("coins").getAsInt() : 0;

            List<Piece> pieces = new ArrayList<Piece>();
            if (o.has("items") && o.get("items").isJsonArray()) {
                JsonArray a = o.getAsJsonArray("items");
                for (int i = 0; i < a.size(); i++) {
                    JsonElement e = a.get(i);
                    if (!e.isJsonObject()) continue;
                    JsonObject p = e.getAsJsonObject();
                    pieces.add(new Piece(
                        p.has("id") ? p.get("id").getAsString() : "",
                        p.has("name") ? p.get("name").getAsString() : "",
                        p.has("price") ? p.get("price").getAsInt() : 0,
                        p.has("rarity") ? p.get("rarity").getAsString() : "",
                        p.has("owned") && p.get("owned").getAsBoolean(),
                        p.has("equipped") && p.get("equipped").getAsBoolean()));
                }
            }
            return new Etat(coins, pieces);

        } catch (IOException e) {
            return null;
        } catch (RuntimeException e) {
            EverGreenModsEntrypoint.LOGGER.warn("Catalogue de la boutique illisible.");
            return null;
        }
    }

    /**
     * Le solde seul, sans le catalogue.
     *
     * `etat()` rapporte trois cents pieces et fait resynchroniser les
     * possessions avec le relais : c'est le prix d'une boutique, pas celui
     * d'une pastille qu'on redessine a l'ouverture d'un menu.
     *
     * @return le solde, ou -1 si le launcher n'a rien dit — l'appelant garde
     *         alors le dernier chiffre qu'il connaissait, plutot que de
     *         montrer un zero qui se lirait comme un portefeuille vide.
     */
    public static int soldeDistant() {
        String api = ModManager.localApi();
        String jeton = ModManager.localToken();
        if (api == null || api.length() == 0 || jeton == null || jeton.length() == 0) {
            return -1;
        }

        try {
            String corps = get(api + "/v1/wallet", jeton);
            if (corps == null) return -1;

            JsonObject o = new JsonParser().parse(corps).getAsJsonObject();
            if (!o.has("ok") || !o.get("ok").getAsBoolean()) return -1;
            if (!o.has("coins")) return -1;
            return o.get("coins").getAsInt();

        } catch (IOException e) {
            return -1;
        } catch (RuntimeException e) {
            EverGreenModsEntrypoint.LOGGER.warn("Solde illisible.");
            return -1;
        }
    }

    /** Achete une piece. Rend null si tout va bien, sinon le message a montrer. */
    public static String acheter(String id) {
        return action("/v1/shop/buy", id, "Achat impossible.");
    }

    /** Equipe une piece deja possedee. Meme convention de retour. */
    public static String equiper(String id) {
        return action("/v1/shop/equip", id, "Equipement impossible.");
    }

    private static String action(String chemin, String id, String defaut) {
        String api = ModManager.localApi();
        String jeton = ModManager.localToken();
        if (api == null || api.length() == 0 || jeton == null || jeton.length() == 0) {
            return "Launcher injoignable.";
        }
        if (id == null || id.length() == 0) return "Aucune piece choisie.";

        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(api + chemin).openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(TIMEOUT_MS);
            conn.setReadTimeout(LECTURE_CATALOGUE_MS);   // un achat passe par le serveur : ne pas le croire perdu
            conn.setDoOutput(true);
            conn.setInstanceFollowRedirects(false);
            conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            conn.setRequestProperty("X-EverGreen-Local", jeton);

            OutputStream out = conn.getOutputStream();
            try {
                out.write(("{\"id\":\"" + echapper(id) + "\"}").getBytes(StandardCharsets.UTF_8));
            } finally {
                out.close();
            }

            int code = conn.getResponseCode();
            if (code == 200) return null;

            /* Le message du launcher est ecrit pour un joueur : on le montre
               tel quel plutot que de le remplacer par « erreur 400 ». */
            String message = messageErreur(conn);
            return message != null ? message : defaut;

        } catch (IOException e) {
            return "Launcher injoignable.";
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    /** Extrait le message lisible d'une reponse d'erreur, s'il y en a un. */
    private static String messageErreur(HttpURLConnection conn) {
        try {
            InputStream flux = conn.getErrorStream();
            if (flux == null) return null;
            String corps = lire(flux);
            JsonObject o = new JsonParser().parse(corps).getAsJsonObject();
            if (o.has("message") && !o.get("message").isJsonNull()) {
                return o.get("message").getAsString();
            }
            if (o.has("error")) return o.get("error").getAsString();
            return null;
        } catch (Exception e) {
            return null;
        }
    }

    /* ------------------------------------------------------------------ */

    private static String get(String url, String jeton) throws IOException {
        return get(url, jeton, TIMEOUT_MS);
    }

    private static String get(String url, String jeton, int lecture) throws IOException {
        HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
        try {
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(TIMEOUT_MS);
            conn.setReadTimeout(lecture);
            conn.setInstanceFollowRedirects(false);
            conn.setRequestProperty("X-EverGreen-Local", jeton);
            if (conn.getResponseCode() != 200) return null;
            return lire(conn.getInputStream());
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
