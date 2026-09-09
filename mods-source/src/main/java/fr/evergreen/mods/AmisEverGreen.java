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
import java.util.Collections;
import java.util.List;

/**
 * Liste d'amis, vue depuis le jeu.
 *
 * ------------------------------------------------------------------------
 * Pourquoi ca passe par le launcher
 * ------------------------------------------------------------------------
 *
 * Le relais exige le jeton MINECRAFT pour /friends/list — celui qui donne
 * acces au compte Microsoft entier. Le mod ne l'a pas, et ne doit pas
 * l'avoir : il n'est jamais ecrit dans un fichier (voir saveSecret dans
 * main.js), justement pour qu'un fichier vole ne donne pas le compte.
 *
 * Le launcher, lui, est authentifie. Il sert donc de relais : le jeu
 * demande a l'API locale, le launcher interroge le vrai relais avec son
 * jeton, et rend une liste reduite — pseudo et UUID, rien d'autre. Les
 * identifiants d'amitie, qui servent a accepter ou supprimer, ne
 * traversent pas : le jeu n'affiche qu'une liste.
 *
 * ------------------------------------------------------------------------
 * Et la presence
 * ------------------------------------------------------------------------
 *
 * Elle vient d'ailleurs : /v1/check sur le relais partage, que le mod sait
 * deja interroger pour le badge du TAB. Les deux sources sont distinctes a
 * dessein — savoir QUI sont mes amis demande mon identite, savoir qui est
 * en ligne n'est qu'une consultation.
 *
 * ------------------------------------------------------------------------
 * Threads
 * ------------------------------------------------------------------------
 *
 * Rien de tout cela ne doit toucher le fil de rendu : un aller-retour
 * reseau de deux secondes y figerait le jeu. Le chargement tourne donc sur
 * son propre fil, et l'ecran lit un resultat publie en une seule
 * affectation volatile.
 */
public final class AmisEverGreen {

    private static final int TIMEOUT_MS = 4000;

    /** Un ami, tel que l'ecran l'affiche. */
    public static final class Ami {
        public final String pseudo;
        public final String uuid;
        public final boolean enLigne;

        Ami(String pseudo, String uuid, boolean enLigne) {
            this.pseudo = pseudo;
            this.uuid = uuid;
            this.enLigne = enLigne;
        }
    }

    /** Ce que l'ecran affiche, publie d'un bloc. */
    public static final class Resultat {
        public final List<Ami> amis;
        public final int demandesRecues;
        /** null si tout va bien ; sinon, de quoi l'ecrire a l'ecran. */
        public final String erreur;

        Resultat(List<Ami> amis, int demandesRecues, String erreur) {
            this.amis = amis;
            this.demandesRecues = demandesRecues;
            this.erreur = erreur;
        }
    }

    private AmisEverGreen() {
    }

    /**
     * Charge la liste sur un fil dedie, puis appelle `quandPret`.
     *
     * Le rappel ne tourne PAS sur le fil de rendu : l'appelant doit se
     * contenter d'y ranger le resultat dans un champ volatile, et laisser
     * son prochain rendu l'afficher.
     */
    public static void charger(final Recepteur quandPret) {
        Thread t = new Thread(new Runnable() {
            public void run() {
                Resultat r;
                try {
                    r = chargerMaintenant();
                } catch (Throwable e) {
                    /* Throwable : une classe absente leve une Error, et
                       personne au-dessus de ce fil ne la rattraperait. */
                    r = new Resultat(Collections.<Ami>emptyList(), 0,
                                     "Liste indisponible.");
                    EverGreenModsEntrypoint.LOGGER.warn(
                        "Chargement des amis en echec : " + e);
                }
                quandPret.recevoir(r);
            }
        }, "evergreen-amis");
        t.setDaemon(true);   // ne doit jamais retenir la fermeture du jeu
        t.start();
    }

    public interface Recepteur {
        void recevoir(Resultat r);
    }

    private static Resultat chargerMaintenant() {
        String api = ModManager.localApi();
        String jeton = ModManager.localToken();
        if (api.isEmpty() || jeton.isEmpty()) {
            return new Resultat(Collections.<Ami>emptyList(), 0,
                "Launcher injoignable — lance le jeu depuis EverGreen.");
        }

        String corps;
        try {
            corps = getLocal(api + "/v1/friends", jeton);
        } catch (IOException e) {
            return new Resultat(Collections.<Ami>emptyList(), 0,
                "Launcher injoignable.");
        }
        if (corps == null) {
            return new Resultat(Collections.<Ami>emptyList(), 0,
                "Connecte-toi avec un compte Microsoft dans le launcher.");
        }

        List<String> pseudos = new ArrayList<String>();
        List<String> uuids = new ArrayList<String>();
        int recues = 0;
        try {
            JsonObject o = new JsonParser().parse(corps).getAsJsonObject();
            JsonArray liste = o.getAsJsonArray("friends");
            if (liste != null) {
                for (int i = 0; i < liste.size(); i++) {
                    JsonObject f = liste.get(i).getAsJsonObject();
                    pseudos.add(f.get("pseudo").getAsString());
                    uuids.add(f.get("uuid").getAsString());
                }
            }
            JsonArray att = o.getAsJsonArray("incoming");
            if (att != null) recues = att.size();
        } catch (RuntimeException e) {
            return new Resultat(Collections.<Ami>emptyList(), 0, "Reponse illisible.");
        }

        /* La presence est un PLUS : si elle echoue, on affiche la liste
           avec tout le monde hors ligne plutot que rien du tout. */
        List<String> enLigne = Collections.<String>emptyList();
        try {
            enLigne = presents(uuids);
        } catch (Throwable e) {
            EverGreenModsEntrypoint.LOGGER.warn("Presence des amis indisponible : " + e);
        }

        List<Ami> amis = new ArrayList<Ami>();
        for (int i = 0; i < pseudos.size(); i++) {
            amis.add(new Ami(pseudos.get(i), uuids.get(i),
                             enLigne.contains(uuids.get(i).toLowerCase())));
        }
        return new Resultat(amis, recues, null);
    }

    /** UUID presents, d'apres le relais partage. */
    private static List<String> presents(List<String> uuids) throws IOException {
        List<String> out = new ArrayList<String>();
        if (uuids.isEmpty()) return out;

        String api = ModManager.apiEndpoint();
        if (api == null || api.isEmpty()) return out;

        StringBuilder body = new StringBuilder("{\"uuids\":[");
        for (int i = 0; i < uuids.size(); i++) {
            if (i > 0) body.append(',');
            body.append('"').append(uuids.get(i).replace("\"", "")).append('"');
        }
        body.append("]}");

        String rep = postJson(api + "/v1/check", body.toString());
        if (rep == null) return out;

        try {
            JsonArray users = new JsonParser().parse(rep).getAsJsonObject()
                                              .getAsJsonArray("users");
            if (users != null) {
                for (int i = 0; i < users.size(); i++) {
                    out.add(users.get(i).getAsString().toLowerCase());
                }
            }
        } catch (RuntimeException ignored) {
            /* Reponse inattendue : personne en ligne plutot qu'un plantage. */
        }
        return out;
    }

    /* ------------------------------------------------------------------ */
    /* Transport                                                           */
    /* ------------------------------------------------------------------ */

    /** GET authentifie sur l'API locale. Rend null si le launcher refuse. */
    private static String getLocal(String url, String jeton) throws IOException {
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

    private static String postJson(String url, String corps) throws IOException {
        HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
        try {
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(TIMEOUT_MS);
            conn.setReadTimeout(TIMEOUT_MS);
            conn.setDoOutput(true);
            conn.setInstanceFollowRedirects(false);
            conn.setRequestProperty("content-type", "application/json; charset=utf-8");

            OutputStream out = conn.getOutputStream();
            try {
                out.write(corps.getBytes(StandardCharsets.UTF_8));
            } finally {
                out.close();
            }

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
}
