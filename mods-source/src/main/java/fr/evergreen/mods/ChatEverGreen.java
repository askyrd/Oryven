package fr.evergreen.mods;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;

import java.io.IOException;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * Chat prive avec un ami, depuis le jeu.
 *
 * Meme principe que AmisEverGreen : le jeu n'a pas le jeton Minecraft, et ne
 * doit pas l'avoir. Il demande au launcher (API locale, /v1/social), qui
 * detient la session, applique la forme (core/Social.js) et relaie au serveur,
 * lequel applique les REGLES : amis acceptes, 500 caracteres, cadence.
 *
 * Rien ici ne decide de ce qui est permis : on n'affiche que ce que le serveur
 * accepte, avec ses motifs.
 *
 * Aucune methode de cette classe ne doit etre appelee depuis le fil de rendu :
 * un aller-retour de deux secondes y figerait l'image. Les variantes
 * asynchrones lancent un fil dedie et rappellent depuis CE fil — l'appelant
 * range le resultat dans un champ volatile, son prochain rendu l'affiche.
 */
public final class ChatEverGreen {

    private static final int TIMEOUT_MS = 4000;

    /** Longueur maximale d'un message, la meme que le serveur et le launcher. */
    public static final int TEXTE_MAX = 500;

    /** Un message d'un fil. */
    public static final class Message {
        public final String id;
        public final boolean moi;
        public final String texte;
        public final long at;

        Message(String id, boolean moi, String texte, long at) {
            this.id = id;
            this.moi = moi;
            this.texte = texte;
            this.at = at;
        }
    }

    /** Ce que rend une lecture : des messages, ou de quoi expliquer l'echec. */
    public static final class Fil {
        public final List<Message> messages;
        /** null si tout va bien. */
        public final String erreur;

        Fil(List<Message> messages, String erreur) {
            this.messages = messages;
            this.erreur = erreur;
        }
    }

    public interface Recepteur<T> {
        void recevoir(T resultat);
    }

    private ChatEverGreen() {
    }

    /** Lit le fil avec `uuidAmi` : les 50 derniers, ou ceux qui suivent `apresId`. */
    public static void lireFil(final String uuidAmi, final String apresId, final Recepteur<Fil> quandPret) {
        lancer(new Runnable() {
            public void run() {
                Fil f;
                try {
                    f = lireFilMaintenant(uuidAmi, apresId);
                } catch (Throwable e) {
                    f = new Fil(Collections.<Message>emptyList(), "Conversation indisponible.");
                    EverGreenModsEntrypoint.LOGGER.warn("Lecture du chat en echec : " + e);
                }
                quandPret.recevoir(f);
            }
        });
    }

    /** Envoie `texte` a `uuidAmi`. Le recepteur recoit null si c'est parti, sinon un message. */
    public static void envoyer(final String uuidAmi, final String texte, final Recepteur<String> quandPret) {
        lancer(new Runnable() {
            public void run() {
                String erreur;
                try {
                    erreur = envoyerMaintenant(uuidAmi, texte);
                } catch (Throwable e) {
                    erreur = "Message non envoye.";
                    EverGreenModsEntrypoint.LOGGER.warn("Envoi du chat en echec : " + e);
                }
                quandPret.recevoir(erreur);
            }
        });
    }

    private static void lancer(Runnable travail) {
        Thread t = new Thread(travail, "evergreen-chat");
        t.setDaemon(true);   // ne doit jamais retenir la fermeture du jeu
        t.start();
    }

    static Fil lireFilMaintenant(String uuidAmi, String apresId) {
        JsonObject corps = new JsonObject();
        corps.addProperty("op", "thread");
        corps.addProperty("with_uuid", uuidAmi);
        if (apresId != null && apresId.matches("[1-9][0-9]{0,17}")) corps.addProperty("after_id", apresId);

        JsonObject r = appeler(corps);
        if (r == null) return new Fil(Collections.<Message>emptyList(), "Launcher injoignable — lance le jeu depuis Oryven.");
        String erreur = erreurDe(r);
        if (erreur != null) return new Fil(Collections.<Message>emptyList(), erreur);

        List<Message> out = new ArrayList<Message>();
        JsonArray liste = r.has("messages") && r.get("messages").isJsonArray() ? r.getAsJsonArray("messages") : null;
        if (liste != null) {
            String ami = uuidAmi.replace("-", "").toLowerCase();
            for (int i = 0; i < liste.size(); i++) {
                try {
                    JsonObject m = liste.get(i).getAsJsonObject();
                    String de = m.get("from").getAsString().replace("-", "").toLowerCase();
                    out.add(new Message(m.get("id").getAsString(), !de.equals(ami),
                                        m.get("text").getAsString(),
                                        m.has("at") ? Long.parseLong(m.get("at").getAsString()) : 0L));
                } catch (RuntimeException ignoree) {
                    /* Un message mal forme ne doit pas cacher les autres. */
                }
            }
        }
        return new Fil(out, null);
    }

    static String envoyerMaintenant(String uuidAmi, String texte) {
        String t = texte == null ? "" : texte.trim();
        if (t.length() == 0) return "Message vide.";
        if (t.length() > TEXTE_MAX) return "Message trop long (" + TEXTE_MAX + " caracteres max).";

        JsonObject corps = new JsonObject();
        corps.addProperty("op", "send");
        corps.addProperty("to_uuid", uuidAmi);
        corps.addProperty("text", t);

        JsonObject r = appeler(corps);
        if (r == null) return "Launcher injoignable — lance le jeu depuis Oryven.";
        return erreurDe(r);
    }

    /** null si la reponse est un succes, sinon la phrase a montrer. */
    private static String erreurDe(JsonObject r) {
        if (r.has("ok") && r.get("ok").isJsonPrimitive() && r.get("ok").getAsBoolean()) return null;
        JsonElement m = r.get("message");
        if (m != null && m.isJsonPrimitive() && m.getAsString().length() > 0) return m.getAsString();
        JsonElement e = r.get("error");
        if (e != null && e.isJsonPrimitive()) {
            String code = e.getAsString();
            if ("pas_ami".equals(code)) return "Vous n'etes plus amis.";
            if ("trop_de_messages".equals(code)) return "Trop de messages : patiente un peu.";
            if ("compte_hors_ligne".equals(code)) return "Connecte-toi avec Microsoft dans le launcher.";
            return "Refuse (" + code + ").";
        }
        return "Refuse par le launcher.";
    }

    /** POST sur l'API locale. null si le launcher est injoignable ou refuse le jeton. */
    private static JsonObject appeler(JsonObject corps) {
        String api = ModManager.localApi();
        String jeton = ModManager.localToken();
        if (api.isEmpty() || jeton.isEmpty()) return null;

        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(api + "/v1/social").openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(TIMEOUT_MS);
            conn.setReadTimeout(TIMEOUT_MS);
            conn.setInstanceFollowRedirects(false);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            conn.setRequestProperty("X-EverGreen-Local", jeton);

            OutputStream os = conn.getOutputStream();
            try { os.write(corps.toString().getBytes(StandardCharsets.UTF_8)); }
            finally { os.close(); }

            if (conn.getResponseCode() != 200) return null;
            return new JsonParser().parse(lireBorne(conn.getInputStream())).getAsJsonObject();
        } catch (IOException e) {
            return null;
        } catch (RuntimeException e) {
            return null;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    /** Corps de reponse, plafonne : un launcher usurpe ne remplira pas la memoire du jeu. */
    static String lireBorne(java.io.InputStream in) throws IOException {
        try {
            java.io.Reader lecteur = new java.io.InputStreamReader(in, StandardCharsets.UTF_8);
            StringBuilder sb = new StringBuilder();
            char[] tampon = new char[4096];
            int n;
            while ((n = lecteur.read(tampon)) != -1) {
                if (sb.length() + n > (1 << 20)) throw new IOException("reponse trop longue");
                sb.append(tampon, 0, n);
            }
            return sb.toString();
        } finally {
            in.close();
        }
    }

    /* ------------------------------------------------------------------ */
    /* Mise en page                                                        */
    /* ------------------------------------------------------------------ */

    /** Coupe `texte` en lignes d'au plus `largeur` pixels (mots entiers si possible). */
    public static List<String> couper(String texte, int largeur) {
        List<String> lignes = new ArrayList<String>();
        for (String para : texte.split("\r?\n", -1)) {
            StringBuilder ligne = new StringBuilder();
            for (String mot : para.split(" ", -1)) {
                String essai = ligne.length() == 0 ? mot : ligne + " " + mot;
                if (fr.evergreen.mods.screen.Draw.width(essai) <= largeur) {
                    ligne.setLength(0);
                    ligne.append(essai);
                    continue;
                }
                if (ligne.length() > 0) lignes.add(ligne.toString());
                ligne.setLength(0);
                /* Un mot plus large que la ligne : on le tranche. */
                String reste = mot;
                while (fr.evergreen.mods.screen.Draw.width(reste) > largeur && reste.length() > 1) {
                    int n = reste.length();
                    while (n > 1 && fr.evergreen.mods.screen.Draw.width(reste.substring(0, n)) > largeur) n--;
                    lignes.add(reste.substring(0, n));
                    reste = reste.substring(n);
                }
                ligne.append(reste);
            }
            lignes.add(ligne.toString());
        }
        return lignes;
    }
}
