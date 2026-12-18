package fr.evergreen.mods;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import fr.evergreen.mods.compat.DrawContext;
import fr.evergreen.mods.screen.Draw;

import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ConcurrentLinkedQueue;

/**
 * Notifications du launcher, affichees en jeu comme des bandeaux de telephone.
 *
 * ------------------------------------------------------------------------
 * D'ou elles viennent
 * ------------------------------------------------------------------------
 *
 * Du launcher, qui est le seul a savoir (core/Notifications.js) : message
 * d'ami, demande d'ami, invitation de groupe, Coins recus, achat, licence.
 * Un fil dedie les releve (GET /v1/notifs) toutes les quelques secondes ; le
 * rendu ne fait que lire une file.
 *
 * Le jeu donne un REPERE (l'identifiant de la derniere notification qu'il
 * connait) et recoit ce qui est arrive depuis. A la premiere demande il n'a
 * pas de repere : il n'obtient rien d'ancien, seulement le repere courant. Une
 * annonce vieille de trois jours ne doit pas surgir a l'ouverture de la partie.
 *
 * ------------------------------------------------------------------------
 * Ce qui se voit
 * ------------------------------------------------------------------------
 *
 * Un bandeau arrondi qui descend du haut, reste quatre secondes et demie,
 * remonte. Un seul a la fois, les suivants attendent leur tour.
 *
 * Le temps d'affichage ne commence qu'au PREMIER DESSIN : une notification
 * arrivee pendant que le joueur est dans un menu (ou le HUD n'est pas dessine)
 * ne doit pas expirer sans avoir ete vue.
 */
public final class NotifsEverGreen {

    private static final int TIMEOUT_MS = 3000;
    private static final long PAUSE_MS = 3000;
    private static final int FILE_MAX = 8;

    private static final long ENTREE_MS = 260;
    private static final long TENUE_MS = 4500;
    private static final long SORTIE_MS = 260;

    private static final int L = 232;     // largeur du bandeau, repere du HUD
    private static final int H = 34;

    private static final class Toast {
        final String type;
        final String titre;
        final String note;
        final String ton;
        volatile long debut = 0;

        Toast(String type, String titre, String note, String ton) {
            this.type = type;
            this.titre = titre;
            this.note = note;
            this.ton = ton;
        }
    }

    private static final ConcurrentLinkedQueue<Toast> FILE = new ConcurrentLinkedQueue<Toast>();
    private static volatile boolean demarre = false;
    private static volatile String repere = "";

    private NotifsEverGreen() {
    }

    /** Appele a chaque image : lance le releve la premiere fois, puis dessine. */
    public static void rendre(DrawContext ctx, int largeurVue) {
        if (!demarre) demarrer();
        Toast t = FILE.peek();
        if (t == null) return;

        long maintenant = System.currentTimeMillis();
        if (t.debut == 0) t.debut = maintenant;
        long ecoule = maintenant - t.debut;
        if (ecoule >= ENTREE_MS + TENUE_MS + SORTIE_MS) {
            FILE.poll();
            return;
        }

        /* Glissement : descend pendant l'entree, remonte pendant la sortie. */
        float k;
        if (ecoule < ENTREE_MS) k = ecoule / (float) ENTREE_MS;
        else if (ecoule > ENTREE_MS + TENUE_MS) k = 1f - (ecoule - ENTREE_MS - TENUE_MS) / (float) SORTIE_MS;
        else k = 1f;
        k = k * k * (3f - 2f * k);    // adouci : l'oeil lit un ressort, pas un coulissement lineaire

        int x = (largeurVue - L) / 2;
        int y = Math.round(-H - 4 + (H + 4 + 8) * k);

        int accent = couleur(t);
        Draw.roundRect(ctx, x + 1, y + 2, L, H, 4, Draw.alpha(0xFF000000, 90));          // ombre
        Draw.roundRect(ctx, x, y, L, H, 4, Draw.alpha(Draw.BG2, 238));
        Draw.outline(ctx, x, y, L, H, Draw.alpha(Draw.LINE, 255));

        /* Pastille d'icone : carre colore, initiale du type. */
        Draw.roundRect(ctx, x + 6, y + 7, 20, 20, 3, Draw.alpha(accent, 60));
        Draw.outline(ctx, x + 6, y + 7, 20, 20, Draw.alpha(accent, 150));
        Draw.centered(ctx, initiale(t.type), x + 16, y + 13, accent);

        int tx = x + 32;
        int tw = L - 38;
        Draw.text(ctx, Draw.truncate(t.titre, tw), tx, y + 8, Draw.TEXT);
        if (t.note.length() > 0) Draw.text(ctx, Draw.truncate(t.note, tw), tx, y + 20, Draw.MUTED);
    }

    private static int couleur(Toast t) {
        if ("bad".equals(t.ton)) return Draw.ROUGE;
        if ("good".equals(t.ton)) return Draw.VERT;
        if ("message".equals(t.type)) return Draw.ACCENT_T;
        if ("ami".equals(t.type)) return Draw.VERT;
        if ("groupe".equals(t.type)) return Draw.VIOLET;
        if ("coins".equals(t.type) || "achat".equals(t.type) || "cadeau".equals(t.type)) return Draw.GOLD;
        if ("bannissement".equals(t.type)) return Draw.ROUGE;
        if ("licence".equals(t.type)) return Draw.CIEL;
        return Draw.TEXT2;
    }

    private static String initiale(String type) {
        if ("message".equals(type)) return "M";
        if ("ami".equals(type)) return "A";
        if ("groupe".equals(type)) return "G";
        if ("coins".equals(type) || "achat".equals(type)) return "$";
        if ("cadeau".equals(type)) return "+";
        if ("bannissement".equals(type)) return "!";
        if ("licence".equals(type)) return "L";
        return "i";
    }

    /* ------------------------------------------------------------------ */
    /* Releve                                                              */
    /* ------------------------------------------------------------------ */

    private static synchronized void demarrer() {
        if (demarre) return;
        demarre = true;
        Thread t = new Thread(new Runnable() {
            public void run() {
                while (true) {
                    try {
                        Thread.sleep(PAUSE_MS);
                        releverUneFois();
                    } catch (InterruptedException e) {
                        return;
                    } catch (Throwable e) {
                        /* Un releve rate n'est pas une raison de s'arreter :
                           le launcher peut redemarrer, le reseau local revenir. */
                    }
                }
            }
        }, "evergreen-notifs");
        t.setDaemon(true);
        t.start();
    }

    private static void releverUneFois() throws Exception {
        String api = ModManager.localApi();
        String jeton = ModManager.localToken();
        if (api.isEmpty() || jeton.isEmpty()) return;

        HttpURLConnection conn = (HttpURLConnection) new URL(
            api + "/v1/notifs?apres=" + (repere.matches("[0-9a-z]{1,40}") ? repere : "")).openConnection();
        try {
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(TIMEOUT_MS);
            conn.setReadTimeout(TIMEOUT_MS);
            conn.setInstanceFollowRedirects(false);
            conn.setRequestProperty("X-EverGreen-Local", jeton);
            if (conn.getResponseCode() != 200) return;

            JsonObject o = new JsonParser().parse(ChatEverGreen.lireBorne(conn.getInputStream())).getAsJsonObject();
            JsonArray liste = o.has("notifs") && o.get("notifs").isJsonArray() ? o.getAsJsonArray("notifs") : null;
            if (liste != null) {
                for (int i = 0; i < liste.size(); i++) {
                    try {
                        JsonObject n = liste.get(i).getAsJsonObject();
                        ajouter(texte(n, "type", 24), texte(n, "titre", 80), texte(n, "note", 140), texte(n, "ton", 8));
                    } catch (RuntimeException ignoree) {
                        /* Une entree illisible ne doit pas cacher les suivantes. */
                    }
                }
            }
            if (o.has("dernier") && o.get("dernier").isJsonPrimitive()) {
                String d = o.get("dernier").getAsString();
                if (d.matches("[0-9a-z]{1,40}")) repere = d;
            }
        } finally {
            conn.disconnect();
        }
    }

    private static String texte(JsonObject o, String cle, int max) {
        if (!o.has(cle) || !o.get(cle).isJsonPrimitive()) return "";
        String s = o.get(cle).getAsString().replaceAll("[\\p{Cntrl}]", " ").trim();
        return s.length() > max ? s.substring(0, max) : s;
    }

    private static void ajouter(String type, String titre, String note, String ton) {
        if (titre.length() == 0) return;
        FILE.add(new Toast(type, titre, note, ton));
        while (FILE.size() > FILE_MAX) FILE.poll();   // les plus anciennes d'abord : mieux vaut en perdre qu'accumuler
    }
}
