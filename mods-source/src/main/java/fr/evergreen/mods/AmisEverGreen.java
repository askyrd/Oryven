package fr.evergreen.mods;

import com.google.gson.JsonArray;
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
        /** Pseudos des demandes RECUES, pas seulement leur nombre.
         *
         *  L'ecran n'en affichait qu'un compte — « 2 demandes » — ce qui
         *  informe sans permettre d'agir : accepter obligeait a quitter la
         *  partie pour ouvrir le launcher. Les nommer permet de repondre
         *  d'ici, et le compte s'en deduit. */
        public final List<String> demandes;
        /** null si tout va bien ; sinon, de quoi l'ecrire a l'ecran. */
        public final String erreur;

        Resultat(List<Ami> amis, List<String> demandes, String erreur) {
            this.amis = amis;
            this.demandes = demandes;
            this.erreur = erreur;
        }

        public int demandesRecues() {
            return demandes == null ? 0 : demandes.size();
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
                    r = new Resultat(Collections.<Ami>emptyList(), Collections.<String>emptyList(),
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
            return new Resultat(Collections.<Ami>emptyList(), Collections.<String>emptyList(),
                "Launcher injoignable — lance le jeu depuis Oryven.");
        }

        String corps;
        try {
            corps = getLocal(api + "/v1/friends", jeton);
        } catch (IOException e) {
            return new Resultat(Collections.<Ami>emptyList(), Collections.<String>emptyList(),
                "Launcher injoignable.");
        }
        if (corps == null) {
            return new Resultat(Collections.<Ami>emptyList(), Collections.<String>emptyList(),
                "Connecte-toi avec un compte Microsoft dans le launcher.");
        }

        List<String> pseudos = new ArrayList<String>();
        List<String> uuids = new ArrayList<String>();
        List<String> demandes = new ArrayList<String>();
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
            if (att != null) {
                for (int i = 0; i < att.size(); i++) {
                    JsonObject d = att.get(i).getAsJsonObject();
                    if (d.has("pseudo")) demandes.add(d.get("pseudo").getAsString());
                }
            }
        } catch (RuntimeException e) {
            return new Resultat(Collections.<Ami>emptyList(), Collections.<String>emptyList(), "Reponse illisible.");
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
        return new Resultat(amis, demandes, null);
    }

    /** UUID presents, d'apres le relais partage. */
    private static List<String> presents(List<String> uuids) throws IOException {
        List<String> out = new ArrayList<String>();
        if (uuids.isEmpty()) return out;

        String api = ModManager.apiEndpoint();
        if (api == null || api.isEmpty()) return out;
        /* Meme garde que EverGreenPresence.start() : ce qui part d'ici, c'est
           la liste des amis du joueur. Une adresse refusee la-bas (http hors
           bouclage, hote deguise) ne doit pas la recevoir ici. */
        if (!AdresseLocale.estRelaisAcceptable(api)) return out;
        if (api.endsWith("/")) api = api.substring(0, api.length() - 1);

        /* Le relais ne lit que 100 identifiants par appel
           (Relais::PRESENCE_CHECK_MAX) et ignore le reste : avec plus de
           cent amis (le plafond est a 300), les suivants paraissaient
           toujours hors ligne. On decoupe. */
        for (int debut = 0; debut < uuids.size(); debut += 100) {
            int fin = Math.min(uuids.size(), debut + 100);
            StringBuilder body = new StringBuilder("{\"uuids\":[");
            for (int i = debut; i < fin; i++) {
                if (i > debut) body.append(',');
                body.append('"').append(uuids.get(i).replace("\"", "").replace("\\", "")).append('"');
            }
            body.append("]}");

            String rep = postJson(api + "/v1/check", body.toString());
            if (rep == null) continue;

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
        }
        return out;
    }

    /* ------------------------------------------------------------------ */
    /* Agir sur ses relations, sans quitter la partie                      */
    /* ------------------------------------------------------------------ */

    /**
     * Demande, reponse ou retrait — le launcher fait le travail.
     *
     * On nomme une PERSONNE, jamais un identifiant d'amitie : la liste
     * transmise au jeu n'en contient d'ailleurs pas, volontairement. Le
     * launcher retrouve l'identifiant dans sa propre liste, si bien qu'un
     * jeton local vole ne permet d'agir que sur les relations reelles du
     * joueur.
     *
     * Appels BLOQUANTS : a lancer depuis Fond.executer, jamais depuis le fil
     * de rendu — une requete qui traine y figerait l'image.
     *
     * @return null si tout va bien, sinon un message affichable
     */
    public static String demander(String pseudo) {
        return agir("/v1/friends/request", pseudo, null);
    }

    public static String repondre(String pseudo, String action) {
        return agir("/v1/friends/respond", pseudo, action);
    }

    public static String retirer(String pseudo) {
        return agir("/v1/friends/remove", pseudo, null);
    }

    private static String agir(String chemin, String pseudo, String action) {
        String api = ModManager.localApi();
        String jeton = ModManager.localToken();
        if (api.isEmpty() || jeton.isEmpty()) {
            return "Launcher injoignable — lance le jeu depuis Oryven.";
        }

        String nom = pseudo == null ? "" : pseudo.trim();
        if (!nom.matches("[A-Za-z0-9_]{3,16}")) {
            return "Pseudo invalide (3 a 16 lettres, chiffres ou _).";
        }

        StringBuilder corps = new StringBuilder();
        corps.append("{\"pseudo\":\"").append(nom).append("\"");
        if (action != null) corps.append(",\"action\":\"").append(action).append("\"");
        corps.append("}");

        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(api + chemin).openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(TIMEOUT_MS);
            conn.setReadTimeout(TIMEOUT_MS);
            conn.setInstanceFollowRedirects(false);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json");
            conn.setRequestProperty("X-EverGreen-Local", jeton);

            OutputStream os = conn.getOutputStream();
            try { os.write(corps.toString().getBytes(StandardCharsets.UTF_8)); }
            finally { os.close(); }

            int code = conn.getResponseCode();
            if (code == 200) return null;

            /* Le motif du launcher plutot qu'un code : « demande_en_attente »
               et « deja_ami » appellent des reactions differentes, et un
               « HTTP 400 » n'en appelle aucune. */
            String motif = motifDe(conn);
            return motif != null ? lisible(motif) : ("Refuse par le launcher (HTTP " + code + ").");
        } catch (IOException e) {
            return "Launcher injoignable.";
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static String motifDe(HttpURLConnection conn) {
        try {
            InputStream err = conn.getErrorStream();
            if (err == null) return null;
            JsonObject o = new JsonParser().parse(lire(err)).getAsJsonObject();
            return o.has("error") ? o.get("error").getAsString() : null;
        } catch (RuntimeException e) {
            return null;
        } catch (IOException e) {
            return null;
        }
    }

    /** Traduit les motifs du relais en phrases. */
    private static String lisible(String motif) {
        if ("joueur_introuvable".equals(motif))    return "Aucun joueur de ce nom.";
        if ("deja_ami".equals(motif))              return "Vous etes deja amis.";
        if ("demande_en_attente".equals(motif))    return "Une demande est deja en attente.";
        if ("soi_meme".equals(motif))              return "Difficile de s'ajouter soi-meme.";
        if ("bloque".equals(motif))                return "Cette personne t'a bloque.";
        if ("demande_introuvable".equals(motif))   return "Plus aucune demande de cette personne.";
        if ("relation_introuvable".equals(motif))  return "Cette personne n'est pas dans ta liste.";
        if ("aucune session Microsoft".equals(motif))
            return "Connecte-toi avec Microsoft dans le launcher.";
        if ("resolution_pseudo_indisponible".equals(motif))
            return "Impossible de retrouver ce joueur pour l'instant.";
        return motif;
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

    /* Meme plafond que la presence, et pour la meme raison : /v1/check part
       au relais distant, et un relais usurpe qui ne ferme jamais sa reponse
       remplissait la memoire du jeu. Voir EverGreenPresence.CORPS_MAX. */
    static String lire(InputStream in) throws IOException {
        try {
            return EverGreenPresence.readAll(in);
        } finally {
            in.close();
        }
    }
}
